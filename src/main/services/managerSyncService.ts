import { APP_CONFIG } from '../../shared/constants';
import { getPresetRangeUtc, nowUtcIso, toLocalDateString } from '../../shared/dateUtils';
import { formatUserError } from '../../shared/errorFormat';
import { roundCurrency } from '../../shared/formatters';
import { encryptSyncPayload, generateSyncPassphrase } from '../../shared/syncCrypto';
import {
  EncryptedSyncEnvelope,
  ManagerSyncSnapshot,
  ManagerSyncStatus,
} from '../../shared/types';
import { DatabaseManager } from '../database/db';
import * as financeService from './financeService';
import * as inventoryService from './inventoryService';
import * as posService from './posService';

const SYNC_FILENAME = 'nasser-farroukh-pos.enc';

const KEY_ENABLED = 'managerSyncEnabled';
const KEY_MODE = 'managerSyncMode';
const KEY_CHANNEL_ID = 'managerSyncChannelId';
const KEY_WRITE_SECRET = 'managerSyncWriteSecret';
const KEY_TOKEN = 'managerSyncToken';
const KEY_GIST_ID = 'managerSyncGistId';
const KEY_PASSPHRASE = 'managerSyncPassphrase';
const KEY_EMBED_KEY = 'managerSyncEmbedKey';
const KEY_PORTAL_URL = 'managerSyncCustomPortalUrl';
const KEY_DIRTY = 'managerSyncDirty';
const KEY_LAST_SYNCED = 'managerSyncLastSyncedAt';
const KEY_LAST_ERROR = 'managerSyncLastError';

function trySafeEncryptSecret(raw: string): string {
  if (!raw) return '';
  try {
    // Dynamically resolve electron only when running in Electron main process
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron') as typeof import('electron');
    if (electron?.safeStorage?.isEncryptionAvailable?.()) {
      const buf = electron.safeStorage.encryptString(raw);
      return `enc:${buf.toString('base64')}`;
    }
  } catch {
    // Fallback outside Electron (tests / CLI)
  }
  return `plain:${Buffer.from(raw, 'utf8').toString('base64')}`;
}

function trySafeDecryptSecret(stored: string | null): string {
  if (!stored) return '';
  if (stored.startsWith('enc:')) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const electron = require('electron') as typeof import('electron');
      if (electron?.safeStorage?.isEncryptionAvailable?.()) {
        return electron.safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
      }
    } catch {
      return '';
    }
  }
  if (stored.startsWith('plain:')) {
    try {
      return Buffer.from(stored.slice(6), 'base64').toString('utf8');
    } catch {
      return '';
    }
  }
  return stored;
}

export function buildPortalUrl(
  db: DatabaseManager,
  id: string,
  passphrase: string,
  embedKeyInLink: boolean,
  customPortalUrl: string,
  mode: 'relay' | 'gist' = 'gist'
): string {
  const settings = db.getAllSettings();
  const base = (
    customPortalUrl.trim() ||
    `https://${settings.githubOwner}.github.io/${settings.githubRepo}/`
  ).replace(/#.*$/, '');
  if (!id) return base;
  const params = new URLSearchParams();
  params.set(mode === 'relay' ? 'c' : 'g', id);
  if (embedKeyInLink && passphrase) {
    params.set('k', passphrase);
  }
  return `${base}#${params.toString()}`;
}

export function buildManagerSnapshot(db: DatabaseManager, appVersion: string): ManagerSyncSnapshot {
  const settings = db.getAllSettings();
  const decimals = settings.decimals;
  const todayBounds = getPresetRangeUtc('today');
  const monthBounds = getPresetRangeUtc('month');

  const todayAnalytics = financeService.getDashboardAnalytics(db, todayBounds.startIso, todayBounds.endIso);
  const monthAnalytics = financeService.getDashboardAnalytics(db, monthBounds.startIso, monthBounds.endIso);
  const settlement = posService.getSettlementSummary(db);

  const returnsRow = db.queryOne<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM invoices WHERE created_at >= ? AND created_at <= ? AND status = 'returned'`,
    [todayBounds.startIso, todayBounds.endIso]
  );

  const drawerExpRow = db.queryOne<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) as total FROM expenses
     WHERE created_at >= ? AND created_at <= ? AND deduct_from_drawer = 1 AND payment_method = 'cash'`,
    [todayBounds.startIso, todayBounds.endIso]
  );

  const debtReceiptsRow = db.queryOne<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) as total FROM customer_debt_payments
     WHERE created_at >= ? AND created_at <= ?`,
    [todayBounds.startIso, todayBounds.endIso]
  );

  const cashTotal = todayAnalytics.paymentBreakdown.find((p) => p.name === 'نقدي')?.value ?? 0;
  const cardTotal = todayAnalytics.paymentBreakdown.find((p) => p.name === 'بطاقة')?.value ?? 0;
  const cliqTotal = todayAnalytics.paymentBreakdown.find((p) => p.name === 'CliQ')?.value ?? 0;
  const creditTotal = todayAnalytics.paymentBreakdown.find((p) => p.name === 'ذمم/آجل')?.value ?? 0;

  const activeShift = financeService.getActiveShift(db);
  const shifts = financeService.listShifts(db).slice(0, 40);
  const parts = inventoryService.listParts(db);
  const rawInvoices = posService.getInvoices(db).slice(0, 250);

  // Fetch items for synced invoices in a single grouped pass
  const itemsByInvoice = new Map<
    number,
    Array<{
      part_name: string;
      oem_number: string;
      quantity: number;
      returned_quantity: number;
      unit_price: number;
      total_price: number;
    }>
  >();

  if (rawInvoices.length > 0) {
    const minId = rawInvoices[rawInvoices.length - 1].id;
    const itemRows = db.queryAll<{
      invoice_id: number;
      part_name: string;
      oem_number: string;
      quantity: number;
      returned_quantity: number;
      unit_price: number;
      total_price: number;
    }>(
      `SELECT invoice_id, part_name, oem_number, quantity, returned_quantity, unit_price, total_price
       FROM invoice_items WHERE invoice_id >= ? ORDER BY id ASC`,
      [minId]
    );
    for (const item of itemRows) {
      const arr = itemsByInvoice.get(item.invoice_id) || [];
      arr.push({
        part_name: item.part_name,
        oem_number: item.oem_number,
        quantity: item.quantity,
        returned_quantity: item.returned_quantity,
        unit_price: item.unit_price,
        total_price: item.total_price,
      });
      itemsByInvoice.set(item.invoice_id, arr);
    }
  }

  const invoices = rawInvoices.map((inv) => ({
    id: inv.id,
    invoice_number: inv.invoice_number,
    customer_name: inv.customer_name,
    user_name: inv.user_name,
    payment_method: inv.payment_method,
    status: inv.status,
    subtotal: inv.subtotal,
    discount_amount: inv.discount_amount,
    total_amount: inv.total_amount,
    net_profit: inv.net_profit,
    paid_amount: inv.paid_amount,
    remaining_amount: inv.remaining_amount,
    cash_paid: inv.cash_paid,
    card_paid: inv.card_paid,
    cliq_paid: inv.cliq_paid,
    credit_amount: inv.credit_amount,
    created_at: inv.created_at,
    items: itemsByInvoice.get(inv.id) || [],
  }));

  const auditLogs = financeService.listAuditLogs(db, 250);
  const customers = financeService.listCustomers(db).map((c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    customer_type: c.customer_type,
    car_info: c.car_info,
    balance: c.balance,
    credit_limit: c.credit_limit,
  }));
  const suppliers = financeService.listSuppliers(db).map((s) => ({
    id: s.id,
    name: s.name,
    phone: s.phone,
    company: s.company,
    balance: s.balance,
  }));
  const expenses = financeService.listExpenses(db).slice(0, 120);
  const damaged = financeService.listDamagedItems(db).slice(0, 60);

  return {
    version: 1,
    syncedAt: nowUtcIso(),
    store: {
      name: settings.storeName,
      phone: settings.storePhone,
      address: settings.storeAddress,
      currency: settings.currency,
      decimals,
      appVersion,
    },
    daySummary: {
      dateLabel: toLocalDateString(new Date()),
      invoicesCount: todayAnalytics.invoicesCount,
      returnsCount: returnsRow?.cnt ?? 0,
      salesTotal: todayAnalytics.salesTotal,
      costTotal: todayAnalytics.costTotal,
      netProfit: roundCurrency(todayAnalytics.grossProfit, decimals),
      cashSales: roundCurrency(cashTotal, decimals),
      cardSales: roundCurrency(cardTotal, decimals),
      cliqSales: roundCurrency(cliqTotal, decimals),
      creditSales: roundCurrency(creditTotal, decimals),
      expensesTotal: todayAnalytics.expensesTotal,
      drawerExpensesTotal: roundCurrency(drawerExpRow?.total ?? 0, decimals),
      debtReceiptsTotal: roundCurrency(debtReceiptsRow?.total ?? 0, decimals),
      openingBalance: settlement.openingBalance,
      expectedDrawerCash: settlement.expectedDrawerCash,
    },
    monthSummary: {
      invoicesCount: monthAnalytics.invoicesCount,
      salesTotal: monthAnalytics.salesTotal,
      netProfit: roundCurrency(monthAnalytics.grossProfit, decimals),
      expensesTotal: monthAnalytics.expensesTotal,
      damagedLossTotal: monthAnalytics.damagedLossTotal,
      totalReceivables: monthAnalytics.totalReceivables,
      totalPayables: monthAnalytics.totalPayables,
      inventoryCostValue: monthAnalytics.inventoryCostValue,
      inventoryRetailValue: monthAnalytics.inventoryRetailValue,
    },
    activeShift: activeShift
      ? {
          user_name: activeShift.user_name,
          opening_cash: activeShift.opening_cash,
          opened_at: activeShift.opened_at,
        }
      : null,
    shifts: shifts.map((s) => ({
      id: s.id,
      user_name: s.user_name,
      opening_cash: s.opening_cash,
      expected_cash: s.expected_cash,
      actual_cash: s.actual_cash,
      variance: s.variance,
      status: s.status,
      notes: s.notes,
      opened_at: s.opened_at,
      closed_at: s.closed_at,
    })),
    parts: parts.map((p) => ({
      id: p.id,
      name: p.name,
      barcode: p.barcode,
      oem_number: p.oem_number,
      brand: p.brand,
      category: p.category,
      car_make: p.car_make,
      car_model: p.car_model,
      year_range: p.year_range,
      condition: p.condition,
      unit: p.unit,
      shelf_location: p.shelf_location,
      cost_price: p.cost_price,
      retail_price: p.retail_price,
      wholesale_price: p.wholesale_price,
      quantity: p.quantity,
      min_stock: p.min_stock,
      is_unlimited: p.is_unlimited,
    })),
    invoices,
    auditLogs,
    customers,
    suppliers,
    expenses,
    damaged,
  };
}

async function gistApiRequest(
  method: 'POST' | 'PATCH',
  endpoint: string,
  token: string,
  body: Record<string, unknown>
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'nasser-farroukh-pos-sync',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // ignore invalid json
  }
  return { status: res.status, data };
}

export class ManagerSyncService {
  private readonly db: DatabaseManager;
  private readonly appVersion: string;
  private readonly onStatusChange?: (status: ManagerSyncStatus) => void;
  private timer: NodeJS.Timeout | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private inFlight: Promise<ManagerSyncStatus> | null = null;
  private isSyncingNow = false;

  constructor(
    db: DatabaseManager,
    appVersion: string,
    onStatusChange?: (status: ManagerSyncStatus) => void
  ) {
    this.db = db;
    this.appVersion = appVersion;
    this.onStatusChange = onStatusChange;
  }

  public getStatus(): ManagerSyncStatus {
    const enabled = this.db.getSetting(KEY_ENABLED) === 'true';
    const storedMode = this.db.getSetting(KEY_MODE);
    const token = trySafeDecryptSecret(this.db.getSetting(KEY_TOKEN));
    const gistId = (this.db.getSetting(KEY_GIST_ID) || '').trim();
    const channelId = (this.db.getSetting(KEY_CHANNEL_ID) || '').trim();
    const mode: 'relay' | 'gist' =
      storedMode === 'gist' || (!storedMode && Boolean(token && gistId)) ? 'gist' : 'relay';
    const passphrase = (this.db.getSetting(KEY_PASSPHRASE) || '').trim();
    const embedRaw = this.db.getSetting(KEY_EMBED_KEY);
    const embedKeyInLink = embedRaw === null ? true : embedRaw === 'true';
    const customPortalUrl = (this.db.getSetting(KEY_PORTAL_URL) || '').trim();
    const dirty = this.db.getSetting(KEY_DIRTY) === '1';
    const lastSyncedAt = this.db.getSetting(KEY_LAST_SYNCED) || null;
    const lastError = this.db.getSetting(KEY_LAST_ERROR) || null;

    const activeId = mode === 'relay' ? channelId : gistId;
    return {
      enabled,
      mode,
      hasToken: mode === 'relay' ? Boolean(channelId) : Boolean(token),
      channelId,
      gistId,
      passphrase,
      embedKeyInLink,
      customPortalUrl,
      portalUrl: buildPortalUrl(this.db, activeId, passphrase, embedKeyInLink, customPortalUrl, mode),
      dirty,
      lastSyncedAt,
      lastError,
      syncing: this.isSyncingNow,
    };
  }

  public async enableRelaySync(input: {
    passphrase?: string;
    embedKeyInLink?: boolean;
    actorName?: string;
  } = {}): Promise<ManagerSyncStatus> {
    const passphrase =
      (input.passphrase || '').trim() ||
      (this.db.getSetting(KEY_PASSPHRASE) || '').trim() ||
      generateSyncPassphrase();
    if (passphrase.length < 4) {
      throw new Error('كلمة سر التشفير يجب أن تكون 4 خانات على الأقل');
    }
    const embedKeyInLink = input.embedKeyInLink !== undefined ? input.embedKeyInLink : true;

    this.db.setSetting(KEY_MODE, 'relay', false);
    this.db.setSetting(KEY_PASSPHRASE, passphrase, false);
    this.db.setSetting(KEY_EMBED_KEY, embedKeyInLink ? 'true' : 'false', false);
    this.db.setSetting(KEY_ENABLED, 'true', false);
    this.db.setSetting(KEY_LAST_ERROR, '', false);
    this.db.save();

    const status = await this.syncNow({ silent: false, forceCreateIfMissing: true });
    if (input.actorName) {
      this.db.logAudit(
        input.actorName,
        'configure_manager_sync',
        'settings',
        'manager_sync',
        'تفعيل ربط هاتف المدير التلقائي'
      );
      this.db.save();
    }
    return status;
  }

  public async setupAndBind(input: {
    token?: string;
    passphrase?: string;
    embedKeyInLink?: boolean;
    customPortalUrl?: string;
    regenerateKey?: boolean;
    actorName?: string;
  }): Promise<ManagerSyncStatus> {
    const existingToken = trySafeDecryptSecret(this.db.getSetting(KEY_TOKEN));
    const cleanToken = (input.token || '').trim() || existingToken;

    let passphrase = (input.passphrase || '').trim();
    if (input.regenerateKey) {
      passphrase = generateSyncPassphrase();
    } else if (!passphrase) {
      passphrase = (this.db.getSetting(KEY_PASSPHRASE) || '').trim() || generateSyncPassphrase();
    }
    if (passphrase.length < 4) {
      throw new Error('كلمة سر التشفير يجب أن تكون 4 خانات على الأقل');
    }

    const embedKeyInLink = input.embedKeyInLink !== undefined ? input.embedKeyInLink : true;
    const customPortalUrl = (input.customPortalUrl || '').trim();

    if (!cleanToken) {
      this.db.setSetting(KEY_PORTAL_URL, customPortalUrl, false);
      return this.enableRelaySync({ passphrase, embedKeyInLink, actorName: input.actorName });
    }

    this.db.setSetting(KEY_MODE, 'gist', false);
    this.db.setSetting(KEY_TOKEN, trySafeEncryptSecret(cleanToken), false);
    this.db.setSetting(KEY_PASSPHRASE, passphrase, false);
    this.db.setSetting(KEY_EMBED_KEY, embedKeyInLink ? 'true' : 'false', false);
    this.db.setSetting(KEY_PORTAL_URL, customPortalUrl, false);
    this.db.setSetting(KEY_ENABLED, 'true', false);
    this.db.save();

    const status = await this.syncNow({ silent: false, forceCreateIfMissing: true });
    if (input.actorName) {
      this.db.logAudit(
        input.actorName,
        'configure_manager_sync',
        'settings',
        'manager_sync',
        'تفعيل وربط مزامنة هاتف المدير'
      );
      this.db.save();
    }
    return status;
  }

  public disableSync(actorName = 'النظام'): ManagerSyncStatus {
    this.db.setSetting(KEY_ENABLED, 'false', false);
    this.db.setSetting(KEY_LAST_ERROR, '', false);
    this.db.logAudit(actorName, 'disable_manager_sync', 'settings', 'manager_sync', 'إيقاف مزامنة هاتف المدير');
    this.db.save();
    const status = this.getStatus();
    this.onStatusChange?.(status);
    return status;
  }

  public async resumeSync(actorName = 'النظام'): Promise<ManagerSyncStatus> {
    const cur = this.getStatus();
    if (cur.mode === 'gist' && cur.hasToken) {
      this.db.setSetting(KEY_ENABLED, 'true', false);
      this.db.setSetting(KEY_LAST_ERROR, '', false);
      this.db.logAudit(actorName, 'enable_manager_sync', 'settings', 'manager_sync', 'إعادة تشغيل مزامنة هاتف المدير');
      this.db.save();
      return this.syncNow({ silent: false, forceCreateIfMissing: true });
    }
    return this.enableRelaySync({ actorName });
  }

  public async syncNow(options: {
    silent?: boolean;
    forceCreateIfMissing?: boolean;
  } = {}): Promise<ManagerSyncStatus> {
    if (this.inFlight) {
      return this.inFlight;
    }

    const run = (async () => {
      const enabled = this.db.getSetting(KEY_ENABLED) === 'true';
      const curStatus = this.getStatus();
      const token = trySafeDecryptSecret(this.db.getSetting(KEY_TOKEN));
      const gistId = (this.db.getSetting(KEY_GIST_ID) || '').trim();
      const channelId = (this.db.getSetting(KEY_CHANNEL_ID) || '').trim();
      const writeSecret = trySafeDecryptSecret(this.db.getSetting(KEY_WRITE_SECRET));
      const passphrase = (this.db.getSetting(KEY_PASSPHRASE) || '').trim();

      if (!enabled || !passphrase) {
        if (!options.silent) {
          throw new Error('مزامنة هاتف المدير متوقفة حالياً');
        }
        return this.getStatus();
      }

      if (curStatus.mode === 'gist' && (!token || (!gistId && !options.forceCreateIfMissing))) {
        if (!options.silent) {
          throw new Error('ينقص رمز الربط السحابي للمزامنة');
        }
        return this.getStatus();
      }

      if (curStatus.mode === 'relay' && (!channelId || !writeSecret) && !options.forceCreateIfMissing) {
        return this.getStatus();
      }

      this.isSyncingNow = true;
      this.onStatusChange?.(this.getStatus());

      try {
        const snapshot = buildManagerSnapshot(this.db, this.appVersion);
        const envelope: EncryptedSyncEnvelope = encryptSyncPayload(
          JSON.stringify(snapshot),
          passphrase,
          snapshot.syncedAt
        );
        const serializedEnvelope = JSON.stringify(envelope);

        if (curStatus.mode === 'relay') {
          const relayBase = APP_CONFIG.defaultSyncRelayUrl.replace(/\/+$/, '');
          let curId = channelId;
          let curSecret = writeSecret;

          if (curId && curSecret) {
            const putRes = await fetch(`${relayBase}/api/v1/channel/${encodeURIComponent(curId)}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'X-Write-Secret': curSecret,
              },
              body: serializedEnvelope,
              signal: AbortSignal.timeout(12_000),
            });
            if ((putRes.status === 404 || putRes.status === 401) && options.forceCreateIfMissing) {
              curId = '';
              curSecret = '';
            } else if (!putRes.ok) {
              throw new Error(`تعذر رفع التحديث (${putRes.status})`);
            }
          }

          if (!curId || !curSecret) {
            const createRes = await fetch(`${relayBase}/api/v1/channel`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: serializedEnvelope,
              signal: AbortSignal.timeout(12_000),
            });
            if (!createRes.ok) {
              throw new Error('تعذر إنشاء قناة المزامنة السحابية حالياً');
            }
            const created = (await createRes.json()) as { channelId?: string; writeSecret?: string };
            if (!created.channelId || !created.writeSecret) {
              throw new Error('استجابة غير مكتملة من خدمة المزامنة');
            }
            this.db.setSetting(KEY_CHANNEL_ID, created.channelId, false);
            this.db.setSetting(KEY_WRITE_SECRET, trySafeEncryptSecret(created.writeSecret), false);
          }
        } else {
          const filesPayload = {
            description: `Nasser Farroukh POS Encrypted Snapshot (${snapshot.store.name})`,
            files: {
              [SYNC_FILENAME]: {
                content: serializedEnvelope,
              },
            },
          };

          let createdOrUpdatedId = gistId;
          if (gistId) {
            const patchRes = await gistApiRequest('PATCH', `/gists/${gistId}`, token, filesPayload);
            if (patchRes.status === 404 && options.forceCreateIfMissing) {
              createdOrUpdatedId = '';
            } else if (patchRes.status === 401 || patchRes.status === 403) {
              throw new Error('رمز الربط السحابي لا يملك صلاحية Gist أو منتهي الصلاحية');
            } else if (patchRes.status < 200 || patchRes.status >= 300) {
              throw new Error(`تعذر رفع بيانات المزامنة (${patchRes.status})`);
            }
          }

          if (!createdOrUpdatedId) {
            const createRes = await gistApiRequest('POST', '/gists', token, {
              ...filesPayload,
              public: false,
            });
            if (createRes.status === 401 || createRes.status === 403) {
              throw new Error('رمز الربط السحابي لا يملك صلاحية إنشاء Gist — فعّل خيار gist في التوكن');
            }
            if (createRes.status < 200 || createRes.status >= 300 || !createRes.data.id) {
              throw new Error('تعذر إنشاء قناة المزامنة السحابية');
            }
            createdOrUpdatedId = String(createRes.data.id);
            this.db.setSetting(KEY_GIST_ID, createdOrUpdatedId, false);
          }
        }

        this.db.setSetting(KEY_DIRTY, '0', false);
        this.db.setSetting(KEY_LAST_SYNCED, snapshot.syncedAt, false);
        this.db.setSetting(KEY_LAST_ERROR, '', false);
        this.db.save();
        return this.getStatus();
      } catch (err) {
        const cleanMsg = formatUserError(err, 'تعذرت المزامنة حالياً — تحقق من اتصال الإنترنت');
        this.db.setSetting(KEY_LAST_ERROR, cleanMsg, false);
        this.db.save();
        if (!options.silent) {
          throw new Error(cleanMsg);
        }
        return this.getStatus();
      } finally {
        this.isSyncingNow = false;
        const latest = this.getStatus();
        this.onStatusChange?.(latest);
        this.inFlight = null;
      }
    })();

    this.inFlight = run;
    return run;
  }

  public notifyLocalMutation(): void {
    const enabled = this.db.getSetting(KEY_ENABLED) === 'true';
    if (!enabled) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    // Debounce 4s after each sale/adjustment so online stores sync almost immediately without spamming API
    this.debounceTimer = setTimeout(() => {
      void this.syncIfDirty();
    }, 4_000);
  }

  public async syncIfDirty(): Promise<void> {
    const status = this.getStatus();
    if (!status.enabled) return;
    const isReady =
      status.mode === 'relay'
        ? Boolean(status.channelId)
        : Boolean(status.hasToken && status.gistId);
    if (!isReady) return;
    const todayStr = toLocalDateString(new Date());
    const lastDayStr = status.lastSyncedAt ? toLocalDateString(status.lastSyncedAt) : '';
    if (status.dirty || lastDayStr !== todayStr) {
      await this.syncNow({ silent: true });
    }
  }

  public startScheduler(): void {
    if (this.timer) return;
    this.startupTimer = setTimeout(() => {
      void this.syncIfDirty();
    }, 8_000);
    this.timer = setInterval(() => {
      void this.syncIfDirty();
    }, 45_000);
  }

  public stopScheduler(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
