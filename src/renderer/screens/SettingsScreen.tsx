import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudDownload,
  Copy,
  Database,
  Download,
  FileDown,
  HardDriveUpload,
  KeyRound,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  Shield,
  Smartphone,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { getPosApi } from '../../shared/ipcClient';
import { formatFullDateTime } from '../../shared/dateUtils';
import {
  AuditLog,
  BackupEntry,
  LocalPortalStatus,
  ManagerSyncStatus,
  StoreSettings,
  User,
  UserPermissions,
  UserRole,
} from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useConfirmStore } from '../store/useConfirmStore';
import { useToastStore } from '../store/useToastStore';
import { useUpdateStore } from '../store/useUpdateStore';
import { useEscapeStack } from '../hooks/useEscapeStack';

export const SettingsScreen: React.FC = () => {
  const { settings, saveSettings, currentUser, setCurrentUser, appVersion, bootstrap } = useAppStore();
  const { confirm } = useConfirmStore();
  const { showToast } = useToastStore();
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  useEscapeStack('factory-reset-modal', resetModalOpen, () => setResetModalOpen(false));
  const {
    status: updateStatus,
    progress: updateProgress,
    progressStage,
    info: updateInfo,
    errorMessage: updateError,
    checkAndAutoDownload,
    applyAndRestart,
  } = useUpdateStore();

  const [form, setForm] = useState<StoreSettings>(settings);
  const [users, setUsers] = useState<User[]>([]);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // New user form
  const [newUserName, setNewUserName] = useState('');
  const [newUserPin, setNewUserPin] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('cashier');

  // Manager Phone Sync & Direct Local Portal state
  const [syncStatus, setSyncStatus] = useState<ManagerSyncStatus | null>(null);
  const [localPortal, setLocalPortal] = useState<LocalPortalStatus | null>(null);
  const [localQrDataUrl, setLocalQrDataUrl] = useState('');
  const [showAdvancedCloud, setShowAdvancedCloud] = useState(false);
  const [syncTokenInput, setSyncTokenInput] = useState('');
  const [syncPassInput, setSyncPassInput] = useState('');
  const [syncEmbedKey, setSyncEmbedKey] = useState(true);
  const [syncQrDataUrl, setSyncQrDataUrl] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const loadAll = useCallback(async () => {
    const api = getPosApi();
    const [uList, bList, aList, mSync, lPortal] = await Promise.all([
      api.invoke<User[]>('users:list'),
      api.invoke<BackupEntry[]>('backup:list'),
      api.invoke<AuditLog[]>('audit:list', 80),
      api.invoke<ManagerSyncStatus>('sync:status'),
      api.invoke<LocalPortalStatus>('local-portal:status'),
    ]);
    setUsers(uList);
    setBackups(bList);
    setAuditLogs(aList);
    setSyncStatus(mSync);
    setLocalPortal(lPortal);
    if (mSync) {
      setSyncPassInput((prev) => prev || mSync.passphrase || '');
      setSyncEmbedKey(mSync.embedKeyInLink);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const unsubSync = getPosApi().onSyncStatus((status) => {
      setSyncStatus(status);
    });
    return () => unsubSync();
  }, [loadAll]);

  useEffect(() => {
    if (!localPortal?.running || !localPortal.url) {
      setLocalQrDataUrl('');
      return;
    }
    QRCode.toDataURL(localPortal.url, { width: 180, margin: 1 })
      .then((url) => setLocalQrDataUrl(url))
      .catch(() => setLocalQrDataUrl(''));
  }, [localPortal?.running, localPortal?.url]);

  useEffect(() => {
    if (!syncStatus?.enabled || !syncStatus.portalUrl || !syncStatus.gistId) {
      setSyncQrDataUrl('');
      return;
    }
    QRCode.toDataURL(syncStatus.portalUrl, { width: 180, margin: 1 })
      .then((url) => setSyncQrDataUrl(url))
      .catch(() => setSyncQrDataUrl(''));
  }, [syncStatus?.enabled, syncStatus?.portalUrl, syncStatus?.gistId]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await saveSettings(form);
      showToast('تم حفظ الإعدادات بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات', 'error');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const isAdmin = newUserRole === 'admin';
    const permissions: UserPermissions = {
      pos: true,
      inventory: true,
      customers: true,
      suppliers: isAdmin || newUserRole === 'manager',
      installments: true,
      expenses: true,
      reports: isAdmin || newUserRole === 'manager',
      cash_settlement: isAdmin || newUserRole === 'manager',
      settings: isAdmin,
      delete_records: isAdmin,
      view_cost_profit: isAdmin || newUserRole === 'manager',
    };
    try {
      await getPosApi().invoke(
        'users:save',
        { name: newUserName, pin: newUserPin, role: newUserRole, permissions },
        currentUser.name
      );
      setNewUserName('');
      setNewUserPin('');
      await loadAll();
      showToast('تمت إضافة الموظف بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إضافة الموظف', 'error');
    }
  };

  const handleAutoBackupNow = async () => {
    try {
      await getPosApi().invoke('backup:create-auto');
      await loadAll();
      showToast('تم إنشاء نسخة احتياطية مضغوطة (.sqlite.gz) بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل النسخ الاحتياطي', 'error');
    }
  };

  const handleExportBackup = async () => {
    const res = await getPosApi().invoke<{ canceled: boolean }>('backup:export-manual');
    if (!res.canceled) {
      showToast('تم حفظ النسخة الاحتياطية بنجاح', 'success');
    }
  };

  const handleRestoreBackup = async (specificPath?: string) => {
    const ok = await confirm({
      title: 'استرجاع نسخة احتياطية',
      message:
        'سيتم فحص النسخة الاحتياطية بـ PRAGMA quick_check ثم استبدال قاعدة البيانات الحالية (مع حفظ نسخة أمان تلقائياً قبل الاسترجاع). هل تريد المتابعة؟',
      confirmText: 'استرجاع الآن',
      variant: 'warning',
    });
    if (!ok) return;

    try {
      const res = await getPosApi().invoke<{ canceled: boolean; restored?: boolean }>(
        'backup:restore-file',
        specificPath
      );
      if (!res.canceled && res.restored) {
        await bootstrap();
        await loadAll();
        showToast('تم استرجاع قاعدة البيانات بنجاح', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل استرجاع النسخة', 'error');
    }
  };

  const handleCheckUpdates = async () => {
    const cleanOwner = form.githubOwner.trim();
    const cleanRepo = form.githubRepo.trim();
    if (cleanOwner !== settings.githubOwner || cleanRepo !== settings.githubRepo) {
      await saveSettings({ githubOwner: cleanOwner, githubRepo: cleanRepo });
    }
    await checkAndAutoDownload(false);
  };

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-extrabold flex items-center gap-2">
        <SettingsIcon className="w-5 h-5 text-amber-500" />
        إعدادات النظام والنسخ الاحتياطي والتحديثات
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Store & Currency Settings */}
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs"
        >
          <h2 className="font-bold text-sm">بيانات المتجر والعملة والطباعة</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">اسم المتجر</label>
              <input
                type="text"
                value={form.storeName}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">رقم الهاتف</label>
              <input
                type="text"
                value={form.storePhone}
                onChange={(e) => setForm({ ...form, storePhone: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">العنوان</label>
              <input
                type="text"
                value={form.storeAddress}
                onChange={(e) => setForm({ ...form, storeAddress: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">الرقم الضريبي</label>
              <input
                type="text"
                value={form.taxNumber}
                onChange={(e) => setForm({ ...form, taxNumber: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-bold mb-1">العملة</label>
              <input
                type="text"
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">الخانات العشرية</label>
              <select
                value={form.decimals}
                onChange={(e) => setForm({ ...form, decimals: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
              >
                <option value={0}>0 (بدون كسور)</option>
                <option value={2}>2 (0.00)</option>
                <option value={3}>3 (0.000)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">عرض ورق الفاتورة</label>
              <select
                value={form.printerPaperWidth}
                onChange={(e) =>
                  setForm({ ...form, printerPaperWidth: e.target.value as '80mm' | '58mm' })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
              >
                <option value="80mm">80mm</option>
                <option value="58mm">58mm</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">اختصار فتح درج الكاش</label>
              <input
                type="text"
                value={form.cashDrawerShortcut}
                onChange={(e) => setForm({ ...form, cashDrawerShortcut: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div className="flex items-end gap-4 pb-2">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.silentPrint}
                  onChange={(e) => setForm({ ...form, silentPrint: e.target.checked })}
                  className="accent-amber-500"
                />
                <span>طباعة حرارية صامتة</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.autoBackupEnabled}
                  onChange={(e) => setForm({ ...form, autoBackupEnabled: e.target.checked })}
                  className="accent-amber-500"
                />
                <span>نسخ تلقائي 24س</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block font-bold mb-1">تذييل الفاتورة</label>
            <input
              type="text"
              value={form.receiptFooter}
              onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold flex items-center gap-1.5"
          >
            <Save className="w-4 h-4" />
            حفظ الإعدادات
          </button>
        </form>

        {/* Backup & Cloud Updates */}
        <div className="lg:col-span-6 space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
            <h2 className="font-bold text-sm flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-500" />
              النسخ الاحتياطي والاسترجاع الآمن
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleAutoBackupNow()}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                نسخة مضغوطة الآن (.sqlite.gz)
              </button>
              <button
                type="button"
                onClick={() => void handleExportBackup()}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                تصدير لفلاشة USB (.sqlite)
              </button>
              <button
                type="button"
                onClick={() => void handleRestoreBackup()}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold flex items-center gap-1.5"
              >
                <HardDriveUpload className="w-3.5 h-3.5" />
                استرجاع من ملف
              </button>
            </div>

            <div className="max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
              {backups.length === 0 ? (
                <div className="p-4 text-center text-slate-400">لا توجد نسخ احتياطية محفوظة بعد</div>
              ) : (
                backups.map((b) => (
                  <div key={b.filename} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-mono-num font-bold">{b.filename}</div>
                      <div className="text-[10px] text-slate-400 font-mono-num">
                        {formatFullDateTime(b.createdAt)} • {(b.sizeBytes / 1024).toFixed(1)} KB
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRestoreBackup(b.fullPath)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 font-bold"
                    >
                      استرجاع
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <CloudDownload className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-bold text-sm text-slate-900 dark:text-white">التحديث السحابي للنظام</h2>
                  <span className="text-[11px] text-slate-400 font-mono-num">الإصدار الحالي v{appVersion}</span>
                </div>
              </div>

              {updateStatus === 'ready' ? (
                <button
                  type="button"
                  onClick={() => void applyAndRestart()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1.5 shadow-sm transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>تحديث</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={updateStatus === 'checking' || updateStatus === 'downloading'}
                  onClick={() => void handleCheckUpdates()}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold flex items-center gap-1.5 disabled:opacity-50 transition"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      updateStatus === 'checking' || updateStatus === 'downloading' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>فحص التحديثات</span>
                </button>
              )}
            </div>

            {updateStatus === 'up_to_date' && (
              <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-semibold">
                البرنامج محدّث على آخر إصدار (v{appVersion}).
              </div>
            )}

            {updateStatus === 'error' && updateError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300">
                {updateError}
              </div>
            )}

            {updateStatus === 'downloading' && (
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-2">
                <div className="flex items-center justify-between font-bold text-blue-700 dark:text-blue-300">
                  <span>
                    {progressStage === 'verifying'
                      ? 'جاري التحقق من SHA-256 وفك الحزمة...'
                      : `جاري تنزيل التحديث v${updateInfo?.latestVersion || ''}...`}
                  </span>
                  <span className="font-mono-num">{updateProgress}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-blue-200 dark:bg-blue-900 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-200"
                    style={{ width: `${updateProgress}%` }}
                  />
                </div>
              </div>
            )}

            {updateStatus === 'ready' && updateInfo && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-emerald-800 dark:text-emerald-300">
                    إصدار v<span className="font-mono-num">{updateInfo.latestVersion}</span> جاهز للتطبيق
                  </div>
                  {updateInfo.bundleSize && (
                    <span className="text-[11px] font-mono-num px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200">
                      حجم الحزمة: {(updateInfo.bundleSize / 1024).toFixed(1)} KB
                    </span>
                  )}
                </div>
                {updateInfo.releaseNotes && (
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-line">
                    {updateInfo.releaseNotes}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void applyAndRestart()}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  تطبيق التحديث وإعادة التشغيل الآن
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Manager Phone Portal — Simple Zero-Token Options + Optional Cloud Sync */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-extrabold text-sm text-slate-900 dark:text-white">
                متابعة المحل من الهاتف (بضغطة زر — بدون أكواد أو إعدادات)
              </h2>
              <p className="text-[11px] text-slate-500">
                اختر الطريقة الأسرع لك لفتح المخزون والمبيعات وسجل الموظفين على الجوال فوراً.
              </p>
            </div>
          </div>
        </div>

        {/* Fast Zero-Token Methods */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Method 1: Instant Local Wi-Fi Direct Portal */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                  1. اتصال مباشر داخل المحل (QR فوري)
                </h3>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  localPortal?.running
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {localPortal?.running ? 'شغّال الآن' : 'متوقف'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              لا يحتاج إنترنت ولا توكن ولا حسابات: اضغط تشغيل وامسح الباركود بكاميرا جوالك على نفس شبكة الواي فاي لتشاهد كل شيء مباشرة.
            </p>

            <div className="flex flex-wrap gap-2">
              {localPortal?.running ? (
                <>
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={async () => {
                      const next = await getPosApi().invoke<LocalPortalStatus>('local-portal:stop');
                      setLocalPortal(next);
                      showToast('تم إيقاف البوابة المباشرة', 'info');
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
                  >
                    إيقاف البوابة المباشرة
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(localPortal.url);
                      showToast('تم نسخ رابط البوابة المباشرة', 'success');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 font-bold flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    نسخ الرابط
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={async () => {
                    try {
                      const next = await getPosApi().invoke<LocalPortalStatus>('local-portal:start');
                      setLocalPortal(next);
                      showToast('البوابة المباشرة جاهزة — امسح الباركود بجوالك الآن', 'success');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'تعذر تشغيل البوابة المباشرة', 'error');
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1.5 shadow-sm"
                >
                  <QrCode className="w-4 h-4" />
                  تشغيل البوابة المباشرة وإظهار الباركود
                </button>
              )}
            </div>

            {localPortal?.running && (
              <div className="pt-2 flex flex-wrap items-center gap-3">
                {localQrDataUrl && (
                  <img
                    src={localQrDataUrl}
                    alt="QR البوابة المباشرة"
                    className="w-32 h-32 rounded-xl bg-white p-1.5 border border-slate-200 shrink-0"
                  />
                )}
                <div className="space-y-1 min-w-0">
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    امسح هذا الكود أو افتح العنوان التالي على الجوال:
                  </div>
                  <div className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400 break-all">
                    {localPortal.url}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Method 2: One-Click Standalone File for WhatsApp Abroad */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                  2. إرسال متابعة اليوم للمدير بالواتساب (خارج البلد)
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                بضغطة زر واحدة بدون إنترنت على الكمبيوتر وبدون أي أكواد: ينشئ ملف متابعة تفاعلي واحد (فيه المخزون والمبيعات وسجل الموظفين) ترسله للمدير في واتساب ويفتحه على جواله فوراً.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={syncBusy}
                onClick={async () => {
                  try {
                    const res = await getPosApi().invoke<{ canceled: boolean; filePath?: string }>(
                      'local-portal:export-html'
                    );
                    if (!res.canceled) {
                      showToast('تم حفظ ملف متابعة المدير — يمكنك سحبه وإرساله في واتساب مباشرة', 'success');
                    }
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'تعذر حفظ ملف المتابعة', 'error');
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold flex items-center gap-1.5 shadow-sm"
              >
                <FileDown className="w-4 h-4" />
                حفظ ملف المتابعة للمدير (.html)
              </button>
            </div>
          </div>
        </div>

        {/* Method 3: Cloud Auto-Sync (Clean toggle + hidden advanced config) */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <div>
                <span className="font-extrabold text-xs text-slate-900 dark:text-white">
                  3. المزامنة السحابية التلقائية عبر الإنترنت (اختياري للمدير خارج البلد)
                </span>
                <span className="mr-2 text-[11px] text-slate-500">
                  {syncStatus?.lastSyncedAt
                    ? `• آخر مزامنة: ${formatFullDateTime(syncStatus.lastSyncedAt)}`
                    : ''}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {syncStatus?.enabled ? (
                <span
                  className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                    syncStatus.syncing
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : syncStatus.dirty
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  }`}
                >
                  {syncStatus.syncing
                    ? 'جاري الرفع...'
                    : syncStatus.dirty
                      ? 'بانتظار الإنترنت'
                      : 'مفعّلة ومحدّثة'}
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 font-bold text-[11px]">
                  متوقفة
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {syncStatus?.enabled ? (
              <>
                <button
                  type="button"
                  disabled={syncBusy || syncStatus.syncing}
                  onClick={async () => {
                    setSyncBusy(true);
                    try {
                      const updated = await getPosApi().invoke<ManagerSyncStatus>('sync:trigger-now', false);
                      setSyncStatus(updated);
                      showToast('تمت مزامنة أحدث بيانات اليوم والمخزون لهاتف المدير', 'success');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'تعذرت المزامنة حالياً', 'warning');
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncStatus.syncing ? 'animate-spin' : ''}`} />
                  مزامنة الآن
                </button>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={async () => {
                    const msg = encodeURIComponent(
                      `رابط متابعة ${settings.storeName} من الهاتف:\n${syncStatus.portalUrl}\n(افتح الرابط ثم اختر "إضافة إلى الشاشة الرئيسية" لتثبيته كتطبيق)`
                    );
                    await getPosApi().invoke('app:open-external', `https://wa.me/?text=${msg}`);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  إرسال الرابط واتساب
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(syncStatus.portalUrl);
                    showToast('تم نسخ رابط المدير', 'success');
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 font-bold flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  نسخ الرابط
                </button>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={async () => {
                    const updated = await getPosApi().invoke<ManagerSyncStatus>('sync:disable', currentUser?.name);
                    setSyncStatus(updated);
                    showToast('تم إيقاف المزامنة السحابية', 'info');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300"
                >
                  إيقاف
                </button>
              </>
            ) : syncStatus?.hasToken ? (
              <button
                type="button"
                disabled={syncBusy}
                onClick={async () => {
                  setSyncBusy(true);
                  try {
                    const updated = await getPosApi().invoke<ManagerSyncStatus>('sync:resume', currentUser?.name);
                    setSyncStatus(updated);
                    showToast('تم تفعيل ومزامنة السحابة فوراً', 'success');
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'تعذر تشغيل المزامنة', 'error');
                  } finally {
                    setSyncBusy(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Cloud className="w-3.5 h-3.5" />
                تشغيل المزامنة السحابية بضغطة واحدة
              </button>
            ) : (
              <span className="text-[11px] text-slate-500">
                غير مربوطة بالسحابة بعد — استخدم الخيار (1) أو (2) أعلاه بدون أي أكواد، أو اربطها لمرة واحدة من الإعدادات المتقدمة.
              </span>
            )}

            <button
              type="button"
              onClick={() => setShowAdvancedCloud((v) => !v)}
              className="mr-auto text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
            >
              {showAdvancedCloud ? 'إخفاء إعدادات الربط المتقدمة' : 'إعدادات الربط السحابي المتقدمة'}
            </button>
          </div>

          {syncStatus?.enabled && syncQrDataUrl && (
            <div className="pt-2 flex items-center gap-3">
              <img
                src={syncQrDataUrl}
                alt="QR السحابة"
                className="w-24 h-24 rounded-xl bg-white p-1 border border-slate-200"
              />
              <div className="text-[11px] text-slate-500 leading-relaxed">
                كود الدخول السريع لهاتف المدير من أي مكان في العالم عند تفعيل المزامنة السحابية.
              </div>
            </div>
          )}

          {showAdvancedCloud && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1 text-slate-600 dark:text-slate-300">
                    رمز الربط (GitHub Gist Token)
                  </label>
                  <input
                    type="password"
                    value={syncTokenInput}
                    onChange={(e) => setSyncTokenInput(e.target.value)}
                    placeholder={syncStatus?.hasToken ? 'محفوظ مسبقاً (اتركه فارغاً للإبقاء عليه)' : 'ghp_...'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1 text-slate-600 dark:text-slate-300">
                    كلمة سر التشفير (تولّد تلقائياً إن تُركت فارغة)
                  </label>
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={syncPassInput}
                      onChange={(e) => setSyncPassInput(e.target.value)}
                      placeholder="يُولّد تلقائياً"
                      className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                    />
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={syncEmbedKey}
                    onChange={(e) => setSyncEmbedKey(e.target.checked)}
                  />
                  فتح مباشر بدون مطالبة بكلمة سر على الهاتف
                </label>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={async () => {
                    setSyncBusy(true);
                    try {
                      const updated = await getPosApi().invoke<ManagerSyncStatus>('sync:setup', {
                        token: syncTokenInput || undefined,
                        passphrase: syncPassInput || undefined,
                        embedKeyInLink: syncEmbedKey,
                        actorName: currentUser?.name,
                      });
                      setSyncStatus(updated);
                      setSyncTokenInput('');
                      setSyncPassInput(updated.passphrase);
                      setShowAdvancedCloud(false);
                      showToast('تم حفظ وتفعيل المزامنة السحابية بنجاح', 'success');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'تعذر تفعيل المزامنة', 'error');
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  حفظ وتفعيل
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Users & Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <Users className="w-4 h-4 text-amber-500" />
            الموظفون ورموز الدخول (PIN)
          </h2>
          <form onSubmit={handleCreateUser} className="grid grid-cols-12 gap-2">
            <input
              type="text"
              required
              placeholder="اسم الموظف"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              className="col-span-5 px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <input
              type="text"
              required
              placeholder="كلمة السر / PIN"
              value={newUserPin}
              onChange={(e) => setNewUserPin(e.target.value)}
              className="col-span-3 px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
            />
            <select
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as UserRole)}
              className="col-span-2 px-2 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="cashier">كاشير</option>
              <option value="manager">مشرف</option>
              <option value="admin">مدير</option>
            </select>
            <button
              type="submit"
              className="col-span-2 rounded-xl bg-amber-500 text-slate-950 font-bold flex items-center justify-center"
            >
              <Plus className="w-4 h-4" />
            </button>
          </form>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {users.map((u) => (
              <div key={u.id} className="py-2 flex items-center justify-between">
                <div>
                  <span className="font-bold">{u.name}</span>
                  <span className="text-[11px] text-slate-400 mr-2">({u.role})</span>
                </div>
                <span className="font-mono-num px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                  PIN: {u.pin}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-500" />
            سجل الرقابة والتدقيق (Audit Log)
          </h2>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2 flex items-start justify-between gap-2">
                <div>
                  <span className="font-bold">{log.user_name}</span>{' '}
                  <span className="text-slate-500">— {log.details}</span>
                </div>
                <span className="font-mono-num text-[10px] text-slate-400 shrink-0">
                  {formatFullDateTime(log.created_at)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Admin Factory Reset / Clear Test Data */}
      {currentUser?.role === 'admin' && (
        <div className="bg-rose-50/70 dark:bg-rose-950/20 rounded-2xl border border-rose-200 dark:border-rose-900/70 p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-rose-800 dark:text-rose-300">
                تصفير بيانات التجارب (إعادة ضبط المصنع)
              </h3>
              <p className="text-rose-700/80 dark:text-rose-400/80 mt-0.5">
                يمسح جميع الفواتير والقطع والعملاء والموردين والنسخ الاحتياطية والحسابات ويعيد البرنامج إلى شاشة التسجيل لأول مرة.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setResetPassword('');
              setResetModalOpen(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold flex items-center gap-1.5 shadow-sm"
          >
            <RotateCcw className="w-4 h-4" />
            <span>تصفير النظام للبدء من الصفر</span>
          </button>
        </div>
      )}

      {/* Factory Reset Password Confirmation Modal */}
      {resetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-rose-600">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-bold text-sm">تأكيد تصفير النظام بالكامل</h3>
              </div>
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentUser) return;
                setResetting(true);
                try {
                  await getPosApi().invoke('system:factory-reset', currentUser.name, resetPassword);
                  setResetModalOpen(false);
                  setCurrentUser(null);
                  await bootstrap();
                  showToast('تم تصفير النظام بالكامل — يمكنك الآن التسجيل لأول مرة', 'success');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'فشل التصفير', 'error');
                } finally {
                  setResetting(false);
                }
              }}
              className="p-5 space-y-4 text-xs"
            >
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                سيتم حذف جميع البيانات التجريبية والعودة إلى شاشة <strong>التسجيل لأول مرة</strong>. أدخل كلمة سر المدير ({currentUser?.name}) للتأكيد:
              </p>
              <input
                type="password"
                required
                autoFocus
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="كلمة سر المدير الحالية"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
                >
                  {resetting ? 'جاري التصفير...' : 'تأكيد التصفير النهائي'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
