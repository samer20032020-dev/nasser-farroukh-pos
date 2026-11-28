import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Delete, Eye, EyeOff, Grid3X3, LogIn, User as UserIcon } from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { User, UserRole } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import storeLogo from '../assets/store-logo.png';

export const PinLoginScreen: React.FC = () => {
  const { settings, needsSetup, setNeedsSetup, setCurrentUser, refreshSettings, appVersion } =
    useAppStore();
  const { showToast } = useToastStore();

  // Normal login state (Name + Password)
  const [loginName, setLoginName] = useState('');
  const [pin, setPin] = useState('');
  const [accounts, setAccounts] = useState<Array<{ id: number; name: string; role: UserRole }>>([]);
  const [showPin, setShowPin] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [loading, setLoading] = useState(false);

  // First-time setup state
  const [storeName, setStoreName] = useState(settings.storeName);
  const [adminName, setAdminName] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const nameInputRef = useRef<HTMLInputElement>(null);
  const passInputRef = useRef<HTMLInputElement>(null);
  const adminNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setStoreName(settings.storeName);
  }, [settings.storeName]);

  useEffect(() => {
    if (needsSetup) {
      adminNameRef.current?.focus();
      return;
    }
    getPosApi()
      .invoke<Array<{ id: number; name: string; role: UserRole }>>('auth:login-accounts')
      .then((list) => {
        setAccounts(list);
        if (list.length === 1 && !loginName) {
          setLoginName(list[0].name);
          passInputRef.current?.focus();
        } else {
          nameInputRef.current?.focus();
        }
      })
      .catch(() => {
        nameInputRef.current?.focus();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsSetup]);

  const handleLoginSubmit = async () => {
    if (!loginName.trim()) {
      showToast('الرجاء إدخال اسم المستخدم', 'warning');
      nameInputRef.current?.focus();
      return;
    }
    if (!pin.trim()) {
      showToast('الرجاء إدخال كلمة السر', 'warning');
      passInputRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      const api = getPosApi();
      const user = await api.invoke<User | null>('auth:login-credentials', loginName.trim(), pin);
      if (!user) {
        showToast('اسم المستخدم أو كلمة السر غير صحيحة', 'error');
        setPin('');
        passInputRef.current?.focus();
      } else {
        setCurrentUser(user);
        showToast(`أهلاً بك، ${user.name}`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل الدخول', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleFirstSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminName.trim()) {
      showToast('الرجاء إدخال اسمك', 'warning');
      adminNameRef.current?.focus();
      return;
    }
    if (setupPassword.trim().length < 4) {
      showToast('كلمة السر يجب أن تكون 4 خانات على الأقل', 'warning');
      return;
    }
    if (setupPassword.trim() !== confirmPassword.trim()) {
      showToast('كلمتا السر غير متطابقتين', 'error');
      return;
    }

    setLoading(true);
    try {
      const api = getPosApi();
      const user = await api.invoke<User>('auth:setup-admin', {
        storeName: storeName.trim(),
        adminName: adminName.trim(),
        password: setupPassword.trim(),
      });
      await refreshSettings();
      setNeedsSetup(false);
      setCurrentUser(user);
      showToast(`تم إعداد المتجر وتسجيل الدخول باسم ${user.name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إنشاء الحساب', 'error');
    } finally {
      setLoading(false);
    }
  };

  const appendDigit = (d: string) => {
    if (pin.length >= 32) return;
    setPin((p) => p + d);
    passInputRef.current?.focus();
  };

  return (
    <div className="relative min-h-screen w-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-white to-slate-200 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 p-4 select-none overflow-hidden">
      {/* Soft ambient background glow */}
      <div className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full bg-amber-400/10 dark:bg-amber-500/10 blur-[110px]" />

      {/* Minimalist Centered Card */}
      <div className="relative z-10 w-full max-w-[390px] rounded-3xl bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-[0_20px_60px_-15px_rgba(15,23,42,0.12)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)] p-8">
        {/* Clean Brand Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-20 h-20 rounded-2xl bg-slate-900 overflow-hidden shadow-lg border border-amber-500/30 mb-4">
            <img src={storeLogo} alt="شعار ناصر فروخ" className="w-full h-full object-cover" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {needsSetup ? 'التسجيل لأول مرة' : settings.storeName}
          </h1>
          <p className="text-xs text-slate-400 dark:text-slate-400 mt-1">
            {needsSetup ? 'أنشئ حساب المدير الخاص بك للبدء' : 'نظام المبيعات والمخزون'}
          </p>
        </div>

        {needsSetup ? (
          <form onSubmit={(e) => void handleFirstSetupSubmit(e)} className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                اسم المتجر
              </label>
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="اسم المتجر"
                className="w-full py-2.5 px-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-slate-900 dark:focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                الاسم الخاص (المدير) *
              </label>
              <input
                ref={adminNameRef}
                type="text"
                required
                autoFocus
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                placeholder="مثال: ناصر فروخ"
                className="w-full py-2.5 px-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-slate-900 dark:focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                كلمة السر الخاصة *
              </label>
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  required
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="4 خانات على الأقل (أرقام أو حروف)"
                  className="w-full py-2.5 px-3.5 pl-10 rounded-xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-mono-num focus:outline-none focus:border-slate-900 dark:focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                تأكيد كلمة السر *
              </label>
              <input
                type={showPin ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="أعد كتابة كلمة السر"
                className="w-full py-2.5 px-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-mono-num focus:outline-none focus:border-slate-900 dark:focus:border-amber-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-slate-900/15 active:scale-[0.99] disabled:opacity-60 transition"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{loading ? 'جاري الحفظ...' : 'تسجيل وبدء الاستخدام'}</span>
            </button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleLoginSubmit();
            }}
            className="space-y-3"
          >
            {/* Username Field */}
            <div className="relative">
              <UserIcon className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={nameInputRef}
                type="text"
                list="nf-login-users"
                value={loginName}
                onChange={(e) => setLoginName(e.target.value)}
                placeholder="اسم المستخدم"
                className="w-full py-3 pr-10 pl-4 text-sm font-semibold rounded-2xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-slate-900 dark:focus:border-amber-500 transition"
              />
              {accounts.length > 0 && (
                <datalist id="nf-login-users">
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.name} />
                  ))}
                </datalist>
              )}
            </div>

            {/* Password Field */}
            <div className="relative">
              <input
                ref={passInputRef}
                type={showPin ? 'text' : 'password'}
                maxLength={32}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="كلمة السر / رمز الدخول"
                className="w-full py-3.5 px-11 text-center text-base font-mono-num font-bold tracking-[0.2em] rounded-2xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-sans placeholder:text-sm focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-slate-900 dark:focus:border-amber-500 transition"
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
                title={showPin ? 'إخفاء' : 'إظهار'}
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {showKeypad && (
              <div className="grid grid-cols-3 gap-2 pt-1" dir="ltr">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => appendDigit(digit)}
                    className="py-2.5 rounded-xl text-base font-bold font-mono-num bg-slate-100/80 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 active:scale-95 transition"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPin('');
                    passInputRef.current?.focus();
                  }}
                  className="py-2.5 rounded-xl text-xs font-bold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 active:scale-95 transition"
                >
                  مسح
                </button>
                <button
                  type="button"
                  onClick={() => appendDigit('0')}
                  className="py-2.5 rounded-xl text-base font-bold font-mono-num bg-slate-100/80 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 active:scale-95 transition"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPin((p) => p.slice(0, -1));
                    passInputRef.current?.focus();
                  }}
                  className="py-2.5 rounded-xl flex items-center justify-center bg-slate-100/80 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 active:scale-95 transition"
                >
                  <Delete className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-slate-900/15 dark:shadow-amber-500/15 active:scale-[0.99] disabled:opacity-60 transition"
            >
              <LogIn className="w-4 h-4" />
              <span>{loading ? 'جاري الدخول...' : 'دخول'}</span>
            </button>
          </form>
        )}

        <div className="mt-5 flex items-center justify-between text-[11px] text-slate-400">
          {!needsSetup ? (
            <button
              type="button"
              onClick={() => {
                setShowKeypad((v) => !v);
                passInputRef.current?.focus();
              }}
              className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition"
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              <span>{showKeypad ? 'إخفاء الأرقام' : 'لوحة أرقام'}</span>
            </button>
          ) : (
            <span />
          )}
          <span className="font-mono-num">v{appVersion}</span>
        </div>
      </div>
    </div>
  );
};
