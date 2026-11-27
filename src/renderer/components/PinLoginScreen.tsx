import React, { useEffect, useRef, useState } from 'react';
import { Car, Delete, Eye, EyeOff, Grid3X3, LogIn } from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { User } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';

export const PinLoginScreen: React.FC = () => {
  const { settings, setCurrentUser, appVersion } = useAppStore();
  const { showToast } = useToastStore();
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = async (enteredPin = pin) => {
    if (!enteredPin.trim()) {
      showToast('الرجاء إدخال رمز الدخول', 'warning');
      inputRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      const api = getPosApi();
      const user = await api.invoke<User | null>('auth:login-pin', enteredPin);
      if (!user) {
        showToast('رمز الدخول غير صحيح', 'error');
        setPin('');
        inputRef.current?.focus();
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
    inputRef.current?.focus();
  };

  return (
    <div className="relative min-h-screen w-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-white to-slate-200 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 p-4 select-none overflow-hidden">
      {/* Soft ambient background glow */}
      <div className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full bg-amber-400/10 dark:bg-amber-500/10 blur-[110px]" />

      {/* Minimalist Centered Card */}
      <div className="relative z-10 w-full max-w-[380px] rounded-3xl bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-[0_20px_60px_-15px_rgba(15,23,42,0.12)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)] p-8">
        {/* Clean Brand Header */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-14 h-14 rounded-2xl bg-slate-900 dark:bg-amber-500 text-amber-400 dark:text-slate-950 flex items-center justify-center shadow-md mb-4">
            <Car className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {settings.storeName}
          </h1>
          <p className="text-xs text-slate-400 dark:text-slate-400 mt-1">
            نظام المبيعات والمخزون
          </p>
        </div>

        {/* Minimal PIN Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
          className="space-y-4"
        >
          <div className="relative">
            <input
              ref={inputRef}
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="رمز الدخول"
              className="w-full py-3.5 px-11 text-center text-lg font-mono-num font-bold tracking-[0.4em] rounded-2xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-sans placeholder:text-sm focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-slate-900 dark:focus:border-amber-500 transition"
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

          {/* Optional Minimal Touch Keypad */}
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
                  inputRef.current?.focus();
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
                  inputRef.current?.focus();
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

        <div className="mt-5 flex items-center justify-between text-[11px] text-slate-400">
          <button
            type="button"
            onClick={() => {
              setShowKeypad((v) => !v);
              inputRef.current?.focus();
            }}
            className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition"
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>{showKeypad ? 'إخفاء الأرقام' : 'لوحة أرقام'}</span>
          </button>
          <span className="font-mono-num">v{appVersion}</span>
        </div>
      </div>

      {/* Subtle footer hint */}
      <div className="relative z-10 mt-5 text-[11px] text-slate-400 dark:text-slate-500 font-mono-num">
        المدير 1234 • الكاشير 0000
      </div>
    </div>
  );
};
