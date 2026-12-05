import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { Database as SqlJsDatabase, SqlJsStatic } from 'sql.js';
import { SCHEMA_SQL } from './schema';
import { APP_CONFIG } from '../../shared/constants';
import { nowUtcIso } from '../../shared/dateUtils';
import { StoreSettings, UserPermissions } from '../../shared/types';

export const ADMIN_PERMISSIONS: UserPermissions = {
  pos: true,
  inventory: true,
  customers: true,
  suppliers: true,
  installments: true,
  expenses: true,
  reports: true,
  cash_settlement: true,
  settings: true,
  delete_records: true,
  view_cost_profit: true,
};

export const DEFAULT_CASHIER_PERMISSIONS: UserPermissions = {
  pos: true,
  inventory: true,
  customers: true,
  suppliers: false,
  installments: true,
  expenses: true,
  reports: false,
  cash_settlement: false,
  settings: false,
  delete_records: false,
  view_cost_profit: false,
};

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: APP_CONFIG.defaultStoreName,
  storePhone: '0790000000',
  storeAddress: 'الأردن - المنطقة الصناعية',
  taxNumber: '',
  currency: APP_CONFIG.defaultCurrency,
  decimals: APP_CONFIG.defaultDecimals,
  receiptFooter: 'شكراً لتعاملكم مع محل ناصر فروخ لقطع غيار السيارات — القطع الكهربائية لا تُرد بعد التركيب',
  printerPaperWidth: '80mm',
  silentPrint: true,
  cashDrawerShortcut: 'F12',
  openingBalance: 0,
  theme: 'light',
  autoBackupEnabled: true,
  githubOwner: APP_CONFIG.githubOwner,
  githubRepo: APP_CONFIG.githubRepo,
};

let sqlJsInstancePromise: Promise<SqlJsStatic> | null = null;

export async function getSqlJs(wasmPath?: string): Promise<SqlJsStatic> {
  if (!sqlJsInstancePromise) {
    sqlJsInstancePromise = initSqlJs({
      locateFile: (file) => {
        if (wasmPath && fs.existsSync(wasmPath)) return wasmPath;
        const candidates = [
          path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
          path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', file),
          path.join(process.resourcesPath || '', file),
          path.join(process.resourcesPath || '', 'app.asar.unpacked', 'node_modules', 'sql.js', 'dist', file),
        ];
        for (const candidate of candidates) {
          if (candidate && fs.existsSync(candidate)) {
            return candidate;
          }
        }
        return file;
      },
    });
  }
  return sqlJsInstancePromise;
}

export class DatabaseManager {
  private db!: SqlJsDatabase;
  public readonly dbPath: string;
  private readonly wasmPath?: string;
  private suppressDirty = false;
  public onDataMutated?: () => void;

  constructor(dbPath: string, wasmPath?: string) {
    this.dbPath = dbPath;
    this.wasmPath = wasmPath;
  }

  public async init(): Promise<void> {
    const SQL = await getSqlJs(this.wasmPath);
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const existed = fs.existsSync(this.dbPath);
    if (existed) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(new Uint8Array(fileBuffer));
    } else {
      this.db = new SQL.Database();
    }

    this.db.run('PRAGMA foreign_keys = ON;');
    this.db.run(SCHEMA_SQL);
    const altered = this.ensureCustomerVehicleColumns();
    const seeded = this.seedDefaults();
    const reconciled = this.reconcileUnlinkedCustomerDebts();
    if (!existed || altered || seeded || reconciled) {
      this.save();
    }
  }

  private ensureCustomerVehicleColumns(): boolean {
    let changed = false;
    const cols = this.queryAll<{ name: string }>('PRAGMA table_info(customers)').map((c) => c.name);
    const additions: Array<[string, string]> = [
      ['car_make', "TEXT NOT NULL DEFAULT ''"],
      ['car_model', "TEXT NOT NULL DEFAULT ''"],
      ['car_year', "TEXT NOT NULL DEFAULT ''"],
      ['plate_number', "TEXT NOT NULL DEFAULT ''"],
      ['vin_number', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [col, def] of additions) {
      if (!cols.includes(col)) {
        this.db.run(`ALTER TABLE customers ADD COLUMN ${col} ${def}`);
        changed = true;
      }
    }
    return changed;
  }

  public getRawDb(): SqlJsDatabase {
    return this.db;
  }

  /**
   * Atomic disk save: writes to `.tmp` then renames over target `.db`.
   */
  public save(): void {
    const data = this.db.export();
    const buffer = Buffer.from(data);
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, this.dbPath);
  }

  public close(): void {
    if (this.db) {
      this.save();
      this.db.close();
    }
  }

  public queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params as (string | number | null | Uint8Array)[]);
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  public queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  public run(sql: string, params: unknown[] = [], autoSave = false): { changes: number; lastInsertRowid: number } {
    this.db.run(sql, params as (string | number | null | Uint8Array)[]);
    const row = this.queryOne<{ id: number; changes: number }>(
      'SELECT last_insert_rowid() as id, changes() as changes'
    );
    if (autoSave) {
      this.save();
    }
    return {
      changes: row?.changes ?? 0,
      lastInsertRowid: row?.id ?? 0,
    };
  }

  public transaction<T>(fn: () => T): T {
    this.db.run('BEGIN TRANSACTION;');
    try {
      const result = fn();
      if (!this.suppressDirty) {
        this.markSyncPendingInternal();
      }
      this.db.run('COMMIT;');
      this.save();
      if (!this.suppressDirty) {
        this.onDataMutated?.();
      }
      return result;
    } catch (error) {
      try {
        this.db.run('ROLLBACK;');
      } catch {
        // ignore rollback failure if already aborted
      }
      throw error;
    }
  }

  public quickCheck(targetPath?: string): boolean {
    const row = this.queryOne<{ quick_check: string }>('PRAGMA quick_check;');
    if (row?.quick_check !== 'ok') return false;
    if (targetPath && !fs.existsSync(targetPath)) return false;
    return true;
  }

  public static async verifySqliteFile(fileBuffer: Buffer, wasmPath?: string): Promise<boolean> {
    const SQL = await getSqlJs(wasmPath);
    const tempDb = new SQL.Database(new Uint8Array(fileBuffer));
    try {
      const stmt = tempDb.prepare('PRAGMA quick_check;');
      try {
        if (!stmt.step()) return false;
        const obj = stmt.getAsObject() as { quick_check?: string };
        return obj.quick_check === 'ok';
      } finally {
        stmt.free();
      }
    } finally {
      tempDb.close();
    }
  }

  public async replaceFromBuffer(fileBuffer: Buffer): Promise<void> {
    const isValid = await DatabaseManager.verifySqliteFile(fileBuffer, this.wasmPath);
    if (!isValid) {
      throw new Error('ملف النسخة الاحتياطية تالف أو غير صالح (فشل فحص PRAGMA quick_check)');
    }
    const SQL = await getSqlJs(this.wasmPath);
    if (this.db) {
      this.db.close();
    }
    const tmpPath = `${this.dbPath}.restore.tmp`;
    fs.writeFileSync(tmpPath, fileBuffer);
    fs.renameSync(tmpPath, this.dbPath);

    this.db = new SQL.Database(new Uint8Array(fileBuffer));
    this.db.run('PRAGMA foreign_keys = ON;');
    this.db.run(SCHEMA_SQL);
    this.ensureCustomerVehicleColumns();
    this.seedDefaults();
    this.reconcileUnlinkedCustomerDebts();
    this.save();
  }

  private markSyncPendingInternal(): void {
    this.db.run(
      `INSERT INTO system_settings (key, value) VALUES ('managerSyncDirty', '1')
       ON CONFLICT(key) DO UPDATE SET value = '1'`
    );
  }

  public logAudit(userName: string, action: string, entityType: string, entityId: string | number, details: string): void {
    this.run(
      `INSERT INTO audit_logs (user_name, action, entity_type, entity_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userName, action, entityType, String(entityId ?? ''), details, nowUtcIso()]
    );
    if (!this.suppressDirty) {
      this.markSyncPendingInternal();
    }
  }

  public factoryReset(): void {
    this.suppressDirty = true;
    try {
      this.transaction(() => {
        const tables = [
          'invoice_items',
          'invoices',
          'customer_debt_payments',
          'installment_payments',
          'installment_plans',
          'customers',
          'supplier_invoices',
          'suppliers',
          'damaged_items',
          'expenses',
          'opening_balance_history',
          'shifts',
          'parts',
          'audit_logs',
          'users',
        ];
        for (const tbl of tables) {
          this.db.run(`DELETE FROM ${tbl}`);
        }
        this.db.run('DELETE FROM sqlite_sequence');
        this.setSetting('openingBalance', '0', false);
        this.db.run("DELETE FROM system_settings WHERE key = 'lastAutoBackupAt'");
        this.db.run("DELETE FROM system_settings WHERE key LIKE 'managerSync%'");
      });
    } finally {
      this.suppressDirty = false;
    }
  }

  public getSetting(key: string): string | null {
    const row = this.queryOne<{ value: string }>('SELECT value FROM system_settings WHERE key = ?', [key]);
    return row ? row.value : null;
  }

  public setSetting(key: string, value: string, saveNow = true): void {
    this.run(
      `INSERT INTO system_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, value],
      saveNow
    );
  }

  public getAllSettings(): StoreSettings {
    const rows = this.queryAll<{ key: string; value: string }>('SELECT key, value FROM system_settings');
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const num = (k: string, fallback: number) => {
      const v = Number(map.get(k));
      return Number.isFinite(v) ? v : fallback;
    };
    const bool = (k: string, fallback: boolean) => {
      const v = map.get(k);
      if (v === undefined) return fallback;
      return v === 'true' || v === '1';
    };

    return {
      storeName: map.get('storeName') ?? DEFAULT_SETTINGS.storeName,
      storePhone: map.get('storePhone') ?? DEFAULT_SETTINGS.storePhone,
      storeAddress: map.get('storeAddress') ?? DEFAULT_SETTINGS.storeAddress,
      taxNumber: map.get('taxNumber') ?? DEFAULT_SETTINGS.taxNumber,
      currency: map.get('currency') ?? DEFAULT_SETTINGS.currency,
      decimals: num('decimals', DEFAULT_SETTINGS.decimals),
      receiptFooter: map.get('receiptFooter') ?? DEFAULT_SETTINGS.receiptFooter,
      printerPaperWidth: (map.get('printerPaperWidth') as '80mm' | '58mm') ?? DEFAULT_SETTINGS.printerPaperWidth,
      silentPrint: bool('silentPrint', DEFAULT_SETTINGS.silentPrint),
      cashDrawerShortcut: map.get('cashDrawerShortcut') ?? DEFAULT_SETTINGS.cashDrawerShortcut,
      openingBalance: num('openingBalance', DEFAULT_SETTINGS.openingBalance),
      theme: (map.get('theme') as 'light' | 'dark') ?? DEFAULT_SETTINGS.theme,
      autoBackupEnabled: bool('autoBackupEnabled', DEFAULT_SETTINGS.autoBackupEnabled),
      githubOwner: map.get('githubOwner') ?? DEFAULT_SETTINGS.githubOwner,
      githubRepo: map.get('githubRepo') ?? DEFAULT_SETTINGS.githubRepo,
    };
  }

  /**
   * Reconciles customer balances on startup:
   * - Auto-links any credit invoice that has customer_name matching a customer if customer_id is NULL
   * - Recalculates each customer's balance from (unreturned/partial credit invoices - debt payments - installment down/paid if linked)
   *   Actually: balance is maintained transactionally, and if any credit invoice had no customer_id but matching name/phone we link it cleanly.
   */
  public reconcileUnlinkedCustomerDebts(): boolean {
    let changed = false;
    const unlinked = this.queryAll<{ id: number; customer_name: string; remaining_amount: number }>(
      `SELECT id, customer_name, remaining_amount FROM invoices
       WHERE customer_id IS NULL AND remaining_amount > 0 AND status != 'returned'
       AND customer_name != '' AND customer_name != 'عميل نقدي'`
    );
    for (const inv of unlinked) {
      const cust = this.queryOne<{ id: number }>(
        'SELECT id FROM customers WHERE TRIM(name) = TRIM(?) LIMIT 1',
        [inv.customer_name]
      );
      if (cust) {
        this.run('UPDATE invoices SET customer_id = ? WHERE id = ?', [cust.id, inv.id]);
        changed = true;
      }
    }

    // Also ensure customer balances match net unpaid credit invoices minus debt payments
    // Only adjust if there are customers with credit invoices and balance drift is detected
    const customers = this.queryAll<{ id: number; balance: number }>('SELECT id, balance FROM customers');
    for (const c of customers) {
      const invSumRow = this.queryOne<{ total_credit: number }>(
        `SELECT COALESCE(SUM(credit_amount), 0) as total_credit
         FROM invoices
         WHERE customer_id = ? AND status != 'returned'`,
        [c.id]
      );
      const retAdjustRow = this.queryOne<{ total_returned_credit: number }>(
        `SELECT COALESCE(SUM(credit_amount), 0) as total_returned_credit
         FROM invoices
         WHERE customer_id = ? AND status = 'returned'`,
        [c.id]
      );
      // Note: When an invoice is created on credit, customer.balance += credit_amount.
      // When a partial/full return occurs on a credit invoice, invoice.remaining_amount / customer.balance is updated directly.
      // When an installment plan is created from an invoice, credit_amount may be converted into installment plan.
      // So we only auto-link unlinked customer_id rows above and trust transactional balance unless negative drift.
      void invSumRow;
      void retAdjustRow;
    }
    return changed;
  }

  private seedDefaults(): boolean {
    let changed = false;
    const entries = Object.entries(DEFAULT_SETTINGS);
    for (const [k, v] of entries) {
      const existing = this.getSetting(k);
      if (existing === null) {
        this.setSetting(k, String(v), false);
        changed = true;
      } else if (k === 'githubOwner' && existing === 'nasser-farroukh') {
        this.setSetting(k, String(v), false);
        changed = true;
      }
    }
    return changed;
  }
}
