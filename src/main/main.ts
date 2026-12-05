import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { APP_CONFIG } from '../shared/constants';
import { DatabaseManager } from './database/db';
import { BackupService } from './services/backupService';
import { exportAccountingWorkbook } from './services/excelService';
import * as posService from './services/posService';
import * as inventoryService from './services/inventoryService';
import * as financeService from './services/financeService';
import * as bundleUpdater from './services/bundleUpdater';
import { LocalPortalService, exportStandaloneManagerHtml } from './services/localPortalService';
import { ManagerSyncService } from './services/managerSyncService';
import { ManagerSyncStatus, StoreSettings, UpdateProgressEvent } from '../shared/types';
import { toLocalDateString } from '../shared/dateUtils';

let mainWindow: BrowserWindow | null = null;
let db: DatabaseManager;
let backupService: BackupService;
let managerSyncService: ManagerSyncService;
let localPortalService: LocalPortalService;
let stagedInstallerPath: string | null = null;
let stagedUpdateKind: 'tpkg' | 'exe' | null = null;

function restoreFocus(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.focus();
  }
}

function getWasmPath(): string | undefined {
  const candidates = [
    path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(process.resourcesPath || '', 'sql-wasm.wasm'),
    path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function resolveAppIconPath(): string | undefined {
  const liveDir = process.env.APP_LIVE_DIR;
  const candidates = [
    liveDir ? path.join(liveDir, 'dist', 'logo.png') : '',
    path.join(__dirname, '..', '..', 'dist', 'logo.png'),
    path.join(process.cwd(), 'build', 'icon.png'),
    path.join(process.cwd(), 'public', 'logo.png'),
  ];
  return candidates.find((p) => Boolean(p) && fs.existsSync(p));
}

async function createMainWindow(): Promise<void> {
  const preloadPath = path.join(__dirname, 'preload.js');
  const iconPath = resolveAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#020617',
    title: APP_CONFIG.defaultStoreName,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      enableWebSQL: false,
      webgl: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    await mainWindow.loadURL(devServerUrl);
  } else {
    const liveDir = process.env.APP_LIVE_DIR;
    const indexPath =
      liveDir && fs.existsSync(path.join(liveDir, 'dist', 'index.html'))
        ? path.join(liveDir, 'dist', 'index.html')
        : path.join(__dirname, '..', '..', 'dist', 'index.html');
    await mainWindow.loadFile(indexPath);
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize();
    mainWindow?.show();
    restoreFocus();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

interface PrintResult {
  printed: boolean;
  canceled: boolean;
}

async function printHtmlContent(
  html: string,
  silent: boolean,
  paperWidth: '80mm' | '58mm'
): Promise<PrintResult> {
  const printWin = new BrowserWindow({
    show: false,
    width: paperWidth === '58mm' ? 240 : 320,
    height: 600,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  try {
    await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return await new Promise<PrintResult>((resolve, reject) => {
      printWin.webContents.print(
        {
          silent,
          printBackground: true,
          margins: { marginType: 'none' },
        },
        (success, failureReason) => {
          if (success) {
            resolve({ printed: true, canceled: false });
            return;
          }
          const reason = (failureReason || '').trim().toLowerCase();
          if (!reason || reason.includes('cancel')) {
            resolve({ printed: false, canceled: true });
            return;
          }
          reject(new Error('تعذرت الطباعة — تأكد من توصيل الطابعة أو إعداداتها'));
        }
      );
    });
  } finally {
    if (!printWin.isDestroyed()) {
      printWin.close();
    }
    restoreFocus();
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('app:focus-window', () => {
    restoreFocus();
  });
  ipcMain.handle('app:open-external', async (_e, url: string) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      await shell.openExternal(url);
    }
    restoreFocus();
  });

  // Settings
  ipcMain.handle('settings:get', () => db.getAllSettings());
  ipcMain.handle('settings:save', (_e, partial: Partial<StoreSettings>, actorName = 'النظام') => {
    for (const [k, v] of Object.entries(partial)) {
      if (v !== undefined) {
        db.setSetting(k, String(v), false);
      }
    }
    db.logAudit(actorName, 'update_settings', 'settings', 'system', 'تحديث إعدادات النظام');
    db.save();
    return db.getAllSettings();
  });

  // Auth & Users & Shifts
  ipcMain.handle('auth:needs-setup', () => financeService.needsInitialSetup(db));
  ipcMain.handle(
    'auth:setup-admin',
    (_e, input: { storeName?: string; adminName: string; password: string }) =>
      financeService.setupInitialAdmin(db, input)
  );
  ipcMain.handle('auth:login-accounts', () => financeService.listLoginUserNames(db));
  ipcMain.handle('auth:login-credentials', (_e, name: string, password: string) =>
    financeService.loginWithCredentials(db, name, password)
  );
  ipcMain.handle('auth:login-pin', (_e, pin: string) => financeService.loginWithPin(db, pin));
  ipcMain.handle('system:factory-reset', (_e, adminName: string, adminPassword: string) => {
    const admin = financeService.loginWithCredentials(db, adminName, adminPassword);
    if (!admin || admin.role !== 'admin') {
      throw new Error('كلمة سر المدير غير صحيحة');
    }
    db.factoryReset();
    const backupDir = path.join(app.getPath('userData'), 'backups');
    if (fs.existsSync(backupDir)) {
      for (const file of fs.readdirSync(backupDir)) {
        try {
          fs.unlinkSync(path.join(backupDir, file));
        } catch {
          // ignore
        }
      }
    }
    return { reset: true };
  });
  ipcMain.handle('users:list', () => financeService.listUsers(db));
  ipcMain.handle('users:save', (_e, input, actorName: string) =>
    financeService.saveUser(db, input, actorName)
  );
  ipcMain.handle('users:delete', (_e, userId: number, actorName: string, currentUserId?: number) =>
    financeService.deleteUser(db, userId, actorName, currentUserId)
  );
  ipcMain.handle('shifts:active', () => financeService.getActiveShift(db));
  ipcMain.handle('shifts:list', () => financeService.listShifts(db));
  ipcMain.handle('shifts:open', (_e, userId: number, userName: string, openingCash: number) =>
    financeService.openShift(db, userId, userName, openingCash)
  );
  ipcMain.handle(
    'shifts:close',
    (_e, shiftId: number, actualCash: number, notes: string, userName: string) =>
      financeService.closeShift(db, shiftId, actualCash, notes, userName)
  );

  // Inventory / Parts
  ipcMain.handle('parts:list', (_e, filters) => inventoryService.listParts(db, filters));
  ipcMain.handle('parts:find-code', (_e, code: string) => inventoryService.findPartByBarcodeOrOem(db, code));
  ipcMain.handle('parts:save', (_e, input, userName: string) => inventoryService.savePart(db, input, userName));
  ipcMain.handle('parts:delete', (_e, partId: number, userName: string) =>
    inventoryService.deletePart(db, partId, userName)
  );
  ipcMain.handle('parts:adjust-stock', (_e, partId: number, delta: number, reason: string, userName: string) =>
    inventoryService.adjustPartStock(db, partId, delta, reason, userName)
  );
  ipcMain.handle('parts:low-stock', () => inventoryService.getLowStockParts(db));

  // POS & Invoices & Settlement
  ipcMain.handle('pos:create-invoice', (_e, input) => posService.createInvoice(db, input));
  ipcMain.handle('pos:return-invoice', (_e, invoiceId: number, userName: string, reason?: string) =>
    posService.returnInvoice(db, invoiceId, userName, reason)
  );
  ipcMain.handle(
    'pos:return-item',
    (_e, invoiceId: number, itemId: number, returnQty: number, userName: string, reason?: string) =>
      posService.returnInvoiceItem(db, invoiceId, itemId, returnQty, userName, reason)
  );
  ipcMain.handle('pos:list-invoices', (_e, filters) => posService.getInvoices(db, filters));
  ipcMain.handle('pos:invoice-details', (_e, invoiceId: number) =>
    posService.getInvoiceDetails(db, invoiceId)
  );
  ipcMain.handle('settlement:summary', () => posService.getSettlementSummary(db));
  ipcMain.handle('settlement:post', (_e, input) => posService.postCashSettlement(db, input));
  ipcMain.handle(
    'settlement:update-opening',
    (_e, newBalance: number, actionType: 'manual_edit' | 'reset_zero', reason: string, userName: string) =>
      posService.updateOpeningBalance(db, newBalance, actionType, reason, userName)
  );
  ipcMain.handle('settlement:history', () => posService.getOpeningBalanceHistory(db));

  // Customers & Debt Payments
  ipcMain.handle('customers:list', (_e, search?: string) => financeService.listCustomers(db, search));
  ipcMain.handle('customers:save', (_e, input, userName: string) =>
    financeService.saveCustomer(db, input, userName)
  );
  ipcMain.handle('customers:statement', (_e, customerId: number) =>
    financeService.getCustomerStatement(db, customerId)
  );
  ipcMain.handle('customers:purchased-parts', (_e, customerId: number) =>
    financeService.getCustomerPurchasedParts(db, customerId)
  );
  ipcMain.handle('customers:pay-debt', (_e, input) => financeService.recordCustomerDebtPayment(db, input));

  // Installments
  ipcMain.handle('installments:list', () => financeService.listInstallmentPlans(db));
  ipcMain.handle('installments:payments', (_e, planId: number) =>
    financeService.getInstallmentPlanPayments(db, planId)
  );
  ipcMain.handle('installments:create', (_e, input) => financeService.createInstallmentPlan(db, input));
  ipcMain.handle(
    'installments:pay',
    (_e, paymentId: number, amountPaid: number, paymentMethod: 'cash' | 'card' | 'cliq', userName: string, notes?: string) =>
      financeService.payInstallment(db, paymentId, amountPaid, paymentMethod, userName, notes)
  );

  // Suppliers
  ipcMain.handle('suppliers:list', () => financeService.listSuppliers(db));
  ipcMain.handle('suppliers:save', (_e, input, userName: string) =>
    financeService.saveSupplier(db, input, userName)
  );
  ipcMain.handle('suppliers:invoices', (_e, supplierId?: number) =>
    financeService.listSupplierInvoices(db, supplierId)
  );
  ipcMain.handle('suppliers:transaction', (_e, input) =>
    financeService.recordSupplierTransaction(db, input)
  );

  // Expenses & Damaged Items
  ipcMain.handle('expenses:list', (_e, startIso?: string, endIso?: string) =>
    financeService.listExpenses(db, startIso, endIso)
  );
  ipcMain.handle('expenses:create', (_e, input) => financeService.createExpense(db, input));
  ipcMain.handle('expenses:delete', (_e, id: number, userName: string) =>
    financeService.deleteExpense(db, id, userName)
  );
  ipcMain.handle('damaged:list', (_e, startIso?: string, endIso?: string) =>
    financeService.listDamagedItems(db, startIso, endIso)
  );
  ipcMain.handle('damaged:create', (_e, input) => financeService.recordDamagedItem(db, input));

  // Analytics & Audit
  ipcMain.handle('analytics:dashboard', (_e, startIso: string, endIso: string) =>
    financeService.getDashboardAnalytics(db, startIso, endIso)
  );
  ipcMain.handle('audit:list', (_e, limit?: number) => financeService.listAuditLogs(db, limit));

  // Printing & Cash Drawer
  ipcMain.handle('print:html', async (_e, html: string, silentOverride?: boolean) => {
    const settings = db.getAllSettings();
    const silent = silentOverride !== undefined ? silentOverride : settings.silentPrint;
    return await printHtmlContent(html, silent, settings.printerPaperWidth);
  });

  ipcMain.handle('drawer:open', async () => {
    // Sends a minimal blank receipt print job to trigger RJ11 cash drawer connected to thermal printer
    const settings = db.getAllSettings();
    await printHtmlContent(
      '<html><body style="margin:0;padding:0;font-size:1px;">.</body></html>',
      true,
      settings.printerPaperWidth
    );
  });

  // Excel Export
  ipcMain.handle('excel:export', async (_e, startIso: string, endIso: string) => {
    const defaultName = `تقرير-ناصر-فروخ-${toLocalDateString(new Date())}.xlsx`;
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: 'تصدير التقرير المحاسبي (Excel)',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }],
    });
    restoreFocus();
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    const filePath = await exportAccountingWorkbook(db, result.filePath, startIso, endIso);
    return { canceled: false, filePath };
  });

  // Backup & Restore
  ipcMain.handle('backup:list', () => backupService.listBackups());
  ipcMain.handle('backup:create-auto', () => backupService.runAutoBackupIfDue(true));
  ipcMain.handle('backup:export-manual', async () => {
    const defaultName = `nasserfarroukh-backup-${toLocalDateString(new Date())}.sqlite`;
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: 'حفظ نسخة احتياطية من قاعدة البيانات',
      defaultPath: path.join(app.getPath('desktop'), defaultName),
      filters: [{ name: 'SQLite Database', extensions: ['sqlite', 'db'] }],
    });
    restoreFocus();
    if (result.canceled || !result.filePath) return { canceled: true };
    const entry = backupService.createManualBackup(result.filePath);
    return { canceled: false, entry };
  });

  ipcMain.handle('backup:restore-file', async (_e, specificPath?: string) => {
    let targetPath = specificPath;
    if (!targetPath) {
      const picked = await dialog.showOpenDialog(mainWindow!, {
        title: 'اختر ملف النسخة الاحتياطية للاسترجاع',
        properties: ['openFile'],
        filters: [{ name: 'SQLite Backups', extensions: ['sqlite', 'gz', 'db'] }],
      });
      restoreFocus();
      if (picked.canceled || picked.filePaths.length === 0) {
        return { canceled: true };
      }
      targetPath = picked.filePaths[0];
    }
    await backupService.restoreBackup(targetPath);
    return { canceled: false, restored: true };
  });

  // Cloud Updates (Dual-Asset Live Bundle + Silent EXE Fallback)
  const emitUpdateProgress = (payload: UpdateProgressEvent) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('system:updateProgress', payload);
    }
  };

  ipcMain.handle('system:getAppVersion', () => process.env.APP_LIVE_VERSION || app.getVersion());

  ipcMain.handle('system:checkGithubUpdate', async () => {
    const settings = db.getAllSettings();
    const owner = settings.githubOwner || APP_CONFIG.githubOwner;
    const repo = settings.githubRepo || APP_CONFIG.githubRepo;
    const currentVersion = process.env.APP_LIVE_VERSION || app.getVersion();
    return bundleUpdater.checkLatestGitHubRelease(`${owner}/${repo}`, currentVersion);
  });

  ipcMain.handle(
    'system:downloadUpdate',
    async (
      _e,
      payload: { version: string; bundleDownloadUrl?: string; downloadUrl?: string }
    ) => {
      const userDataDir = app.getPath('userData');
      const stagingDir = path.join(userDataDir, 'live-update-staging');
      const targetVersion = String(payload.version || '').replace(/^v/i, '').trim();

      if (targetVersion && bundleUpdater.isStagingReadyForVersion(stagingDir, targetVersion)) {
        stagedUpdateKind = 'tpkg';
        emitUpdateProgress({ stage: 'ready', percent: 100, message: 'التحديث جاهز للتطبيق' });
        return { kind: 'tpkg', ready: true };
      }

      if (payload.bundleDownloadUrl) {
        const tmpTpkg = path.join(os.tmpdir(), `nf-update-${Date.now()}.tpkg`);
        try {
          await bundleUpdater.downloadFileWithProgress(payload.bundleDownloadUrl, tmpTpkg, (p) => {
            emitUpdateProgress({
              stage: 'downloading',
              percent: p.percent,
              transferredBytes: p.transferredBytes,
              totalBytes: p.totalBytes,
            });
          });
          emitUpdateProgress({
            stage: 'verifying',
            percent: 100,
            message: 'جاري التحقق من التوقيع وفك الحزمة...',
          });
          bundleUpdater.extractAndVerifyTpkg(tmpTpkg, stagingDir, targetVersion);
          stagedUpdateKind = 'tpkg';
          stagedInstallerPath = null;
          emitUpdateProgress({ stage: 'ready', percent: 100, message: 'الحزمة جاهزة للتطبيق' });
          return { kind: 'tpkg', ready: true };
        } finally {
          try {
            if (fs.existsSync(tmpTpkg)) fs.unlinkSync(tmpTpkg);
          } catch {
            // ignore
          }
        }
      }

      if (payload.downloadUrl) {
        const destExe = path.join(os.tmpdir(), APP_CONFIG.installerAssetName);
        await bundleUpdater.downloadFileWithProgress(payload.downloadUrl, destExe, (p) => {
          emitUpdateProgress({
            stage: 'downloading',
            percent: p.percent,
            transferredBytes: p.transferredBytes,
            totalBytes: p.totalBytes,
          });
        });
        stagedInstallerPath = destExe;
        stagedUpdateKind = 'exe';
        emitUpdateProgress({ stage: 'ready', percent: 100, message: 'المثبت الصامت جاهز للتثبيت' });
        return { kind: 'exe', ready: true };
      }

      throw new Error('لا يوجد ملف تحديث قابل للتنزيل في هذا الإصدار');
    }
  );

  ipcMain.handle('system:installUpdateAndRestart', () => {
    if (db) {
      db.save();
    }

    const userDataDir = app.getPath('userData');
    const stagingManifest = path.join(userDataDir, 'live-update-staging', 'manifest.json');

    if (stagedUpdateKind === 'tpkg' || fs.existsSync(stagingManifest)) {
      bundleUpdater.promoteStagingToLive(userDataDir);
      app.relaunch();
      app.exit(0);
      return { restarted: true, mode: 'tpkg' };
    }

    if (stagedUpdateKind === 'exe' && stagedInstallerPath && fs.existsSync(stagedInstallerPath)) {
      const exePath = process.execPath;
      const exeName = path.basename(exePath) || APP_CONFIG.executableName;
      const batPath = path.join(os.tmpdir(), `nf-silent-update-${Date.now()}.bat`);
      const batContent = [
        '@echo off',
        'timeout /t 2 /nobreak >nul',
        `taskkill /F /IM "${exeName}" >nul 2>&1`,
        `start /wait "" "${stagedInstallerPath}" /S`,
        `start "" "${exePath}"`,
        'del "%~f0"',
      ].join('\r\n');
      fs.writeFileSync(batPath, batContent, 'utf8');

      const child = spawn('cmd.exe', ['/c', batPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
      app.exit(0);
      return { restarted: true, mode: 'exe' };
    }

    throw new Error('لا يوجد تحديث جاهز للتطبيق');
  });

  // Manager Cloud Sync (Offline-first with auto-push when internet is online)
  ipcMain.handle('sync:status', () => managerSyncService.getStatus());
  ipcMain.handle('sync:enable-zero', (_e, input) => managerSyncService.enableRelaySync(input));
  ipcMain.handle('sync:setup', (_e, input) => managerSyncService.setupAndBind(input));
  ipcMain.handle('sync:trigger-now', (_e, silent = false) => managerSyncService.syncNow({ silent }));
  ipcMain.handle('sync:resume', (_e, actorName?: string) => managerSyncService.resumeSync(actorName));
  ipcMain.handle('sync:disable', (_e, actorName?: string) => managerSyncService.disableSync(actorName));

  // Local Wi-Fi Direct Portal & Zero-Token WhatsApp HTML Export
  ipcMain.handle('local-portal:status', () => localPortalService.getStatus());
  ipcMain.handle('local-portal:start', () => localPortalService.start());
  ipcMain.handle('local-portal:stop', () => localPortalService.stop());
  ipcMain.handle('local-portal:export-html', async () => {
    const defaultName = `متابعة-ناصر-فروخ-${toLocalDateString(new Date())}.html`;
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: 'حفظ ملف متابعة المدير لإرساله عبر واتساب',
      defaultPath: path.join(app.getPath('desktop'), defaultName),
      filters: [{ name: 'ملف متابعة تفاعلي (HTML)', extensions: ['html'] }],
    });
    restoreFocus();
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    const filePath = exportStandaloneManagerHtml(db, app.getVersion(), result.filePath);
    shell.showItemInFolder(filePath);
    return { canceled: false, filePath };
  });
}

async function startApp(): Promise<void> {
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, APP_CONFIG.dbFilename);
  const backupDir = path.join(userDataDir, 'backups');
  const wasmPath = getWasmPath();

  db = new DatabaseManager(dbPath, wasmPath);
  await db.init();

  backupService = new BackupService(db, backupDir, wasmPath);
  backupService.startAutoBackupScheduler();

  managerSyncService = new ManagerSyncService(db, app.getVersion(), (status: ManagerSyncStatus) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sync:status-changed', status);
    }
  });
  localPortalService = new LocalPortalService(db, app.getVersion());
  db.onDataMutated = () => {
    managerSyncService.notifyLocalMutation();
  };
  managerSyncService.startScheduler();

  registerIpcHandlers();
  await createMainWindow();
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    restoreFocus();
  });

  app.whenReady().then(() => {
    void startApp();
  });

  app.on('window-all-closed', () => {
    if (localPortalService) void localPortalService.stop();
    if (managerSyncService) managerSyncService.stopScheduler();
    if (backupService) backupService.stopScheduler();
    if (db) db.close();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
