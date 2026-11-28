import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Clock,
  CloudDownload,
  FileSpreadsheet,
  FileText,
  KeyRound,
  LogOut,
  Moon,
  Package,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingCart,
  Sun,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import storeLogo from '../assets/store-logo.png';
import { NavTab, useAppStore } from '../store/useAppStore';
import { useUpdateStore } from '../store/useUpdateStore';
import { useToastStore } from '../store/useToastStore';
import { getPosApi } from '../../shared/ipcClient';
import { HeaderStockBeacon } from './HeaderStockBeacon';
import { ShiftModal } from './ShiftModal';

interface MainLayoutProps {
  children: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children }) => {
  const {
    currentUser,
    setCurrentUser,
    settings,
    activeTab,
    setActiveTab,
    activeShift,
    toggleTheme,
    appVersion,
  } = useAppStore();
  const { showToast } = useToastStore();
  const { status: updateStatus, progress: updateProgress, info: updateInfo, applyAndRestart } =
    useUpdateStore();
  const [shiftModalOpen, setShiftModalOpen] = useState(false);

  // Global cash drawer shortcut (default F12)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const targetShortcut = (settings.cashDrawerShortcut || 'F12').toUpperCase();
      if (e.key.toUpperCase() === targetShortcut) {
        e.preventDefault();
        getPosApi()
          .invoke('drawer:open')
          .then(() => showToast('تم إرسال أمر فتح درج الكاش', 'info'))
          .catch(() => showToast('تعذر فتح درج الكاش — تأكد من الطابعة الحرارية', 'warning'));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [settings.cashDrawerShortcut, showToast]);

  const perms = currentUser?.permissions;

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    visible: boolean;
  }> = [
    { id: 'pos', label: 'نقطة البيع', icon: ShoppingCart, visible: perms?.pos ?? true },
    { id: 'invoices', label: 'سجل الفواتير', icon: FileText, visible: perms?.pos ?? true },
    { id: 'inventory', label: 'المخزون والقطع', icon: Package, visible: perms?.inventory ?? true },
    { id: 'customers', label: 'العملاء والورش', icon: Users, visible: perms?.customers ?? true },
    { id: 'suppliers', label: 'الموردين', icon: Truck, visible: perms?.suppliers ?? true },
    { id: 'expenses', label: 'المصاريف والتوالف', icon: Receipt, visible: perms?.expenses ?? true },
    { id: 'reports', label: 'التقارير والترحيل', icon: FileSpreadsheet, visible: perms?.reports ?? true },
    { id: 'dashboard', label: 'لوحة التحكم', icon: BarChart3, visible: perms?.reports ?? true },
    { id: 'settings', label: 'الإعدادات', icon: Settings, visible: perms?.settings ?? true },
  ];

  return (
    <div className="h-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Header */}
      <header className="h-14 shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-slate-900 overflow-hidden shrink-0 shadow-sm border border-amber-500/30">
            <img src={storeLogo} alt="شعار ناصر فروخ" className="w-full h-full object-cover" />
          </div>
          <div className="min-w-0">
            <div className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
              {settings.storeName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <span>قطع غيار السيارات</span>
              <span className="font-mono-num">v{appVersion}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {updateStatus === 'downloading' && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-bold animate-pulse">
              <CloudDownload className="w-3.5 h-3.5" />
              <span className="font-mono-num">تحديث {updateProgress}%</span>
            </div>
          )}

          {updateStatus === 'ready' && updateInfo?.latestVersion && (
            <button
              type="button"
              onClick={() => void applyAndRestart()}
              title={`تطبيق التحديث الجديد v${updateInfo.latestVersion}`}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تحديث</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              getPosApi()
                .invoke('drawer:open')
                .then(() => showToast('تم إرسال أمر فتح درج الكاش', 'info'))
                .catch(() => showToast('تعذر فتح الدرج', 'warning'))
            }
            className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold border border-slate-200 dark:border-slate-700"
            title={`فتح درج الكاش (${settings.cashDrawerShortcut})`}
          >
            <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>الدرج</span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono-num bg-white dark:bg-slate-900 rounded border border-slate-300 dark:border-slate-600">
              {settings.cashDrawerShortcut}
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setShiftModalOpen(true)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
              activeShift
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-300'
                : 'bg-slate-100 border-slate-200 text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{activeShift ? `وردية: ${activeShift.user_name}` : 'فتح وردية'}</span>
          </button>

          <HeaderStockBeacon />

          <button
            type="button"
            onClick={() => void toggleTheme()}
            title="تبديل الوضع الليلي / النهاري"
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            {settings.theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

          <div className="flex items-center gap-2 text-xs">
            <span className="hidden sm:inline font-bold text-slate-700 dark:text-slate-200">
              {currentUser?.name}
            </span>
            <button
              type="button"
              onClick={() => setCurrentUser(null)}
              title="قفل الشاشة / تبديل المستخدم"
              className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Body: Sidebar + Main Content */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <aside className="w-56 shrink-0 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 p-3 flex flex-col gap-1 overflow-y-auto">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold transition ${
                    active
                      ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}

          <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 px-2 space-y-1">
            <div className="flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              <span>F2 بحث • F9 بيع • ESC إغلاق</span>
            </div>
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-y-auto p-4">{children}</main>
      </div>

      <ShiftModal isOpen={shiftModalOpen} onClose={() => setShiftModalOpen(false)} />
    </div>
  );
};
