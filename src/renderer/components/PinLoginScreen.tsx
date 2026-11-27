import React, { useState } from 'react';
import { Car, Delete, KeyRound, LogIn, ShieldCheck } from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { User } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';

export const PinLoginScreen: React.FC = () => {
  const { settings, setCurrentUser, appVersion } = useAppStore();
  const { showToast } = useToastStore();
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (enteredPin = pin) => {
    if (!enteredPin.trim()) {
      showToast('الرجاء إدخال رمز الدخول (PIN)', 'warning');
      return;
    }
    setLoading(true);
    try {
      const api = getPosApi();
      const user = await api.invoke<User | null>('auth:login-pin', enteredPin);
      if (!user) {
        showToast('رمز الدخول غير صحيح أو الحساب غير مفعل', 'error');
        setPin('');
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

  const appendDigit = (d: string) => {
    if (pin.length >= 8) return;
    setPin((p) => p + d);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white/95 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-7">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3">
            <Car className="w-9 h-9 text-amber-500" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">{settings.storeName}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            نظام المبيعات والمخزون والحسابات — قطع غيار السيارات
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              أدخل رمز الدخول السريع (PIN)
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                className="w-full pr-10 pl-4 py-3 text-center text-2xl tracking-[0.5em] font-mono-num rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5" dir="ltr">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendDigit(digit)}
                className="py-3 rounded-xl text-lg font-bold font-mono-num bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-white transition"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin('')}
              className="py-3 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400"
            >
              مسح
            </button>
            <button
              type="button"
              onClick={() => appendDigit('0')}
              className="py-3 rounded-xl text-lg font-bold font-mono-num bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-white"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setPin((p) => p.slice(0, -1))}
              className="py-3 rounded-xl flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition"
          >
            <LogIn className="w-4 h-4" />
            {loading ? 'جاري التحقق...' : 'دخول للنظام'}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            افتراضي المدير: <span className="font-mono-num font-bold">1234</span> | كاشير:{' '}
            <span className="font-mono-num font-bold">0000</span>
          </span>
          <span className="font-mono-num">v{appVersion}</span>
        </div>
      </div>
    </div>
  );
};
