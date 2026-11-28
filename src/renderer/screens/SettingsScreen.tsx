import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CloudDownload,
  Database,
  Download,
  HardDriveUpload,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { formatFullDateTime } from '../../shared/dateUtils';
import { AuditLog, BackupEntry, StoreSettings, User, UserPermissions, UserRole } from '../../shared/types';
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

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const loadAll = useCallback(async () => {
    const api = getPosApi();
    const [uList, bList, aList] = await Promise.all([
      api.invoke<User[]>('users:list'),
      api.invoke<BackupEntry[]>('backup:list'),
      api.invoke<AuditLog[]>('audit:list', 80),
    ]);
    setUsers(uList);
    setBackups(bList);
    setAuditLogs(aList);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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
