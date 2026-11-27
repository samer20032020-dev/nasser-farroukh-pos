import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Delete,
  Eye,
  EyeOff,
  Gauge,
  Layers,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { formatFullDateTime } from '../../shared/dateUtils';
import { User } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';

export const PinLoginScreen: React.FC = () => {
  const { settings, setCurrentUser, appVersion } = useAppStore();
  const { showToast } = useToastStore();
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [nowText, setNowText] = useState(() => formatFullDateTime(new Date()));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const timer = setInterval(() => {
      setNowText(formatFullDateTime(new Date()));
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const handleSubmit = async (enteredPin = pin) => {
    if (!enteredPin.trim()) {
      showToast('الرجاء إدخال رمز الوصول (PIN)', 'warning');
      inputRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      const api = getPosApi();
      const user = await api.invoke<User | null>('auth:login-pin', enteredPin);
      if (!user) {
        showToast('رمز الوصول غير صحيح أو الحساب غير مفعل', 'error');
        setPin('');
        inputRef.current?.focus();
      } else {
        setCurrentUser(user);
        showToast(`مرحباً بك، ${user.name}`, 'success');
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
    <div className="relative min-h-screen w-full flex items-center justify-center bg-[#070b12] text-slate-100 overflow-hidden p-4 select-none">
      {/* Subtle Automotive Ambient Glow & Technical Grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.28) 1px, transparent 0)',
          backgroundSize: '28px 28px',
        }}
      />
      <div className="pointer-events-none absolute -top-32 -right-32 w-[460px] h-[460px] rounded-full bg-amber-500/10 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 -left-32 w-[480px] h-[480px] rounded-full bg-sky-500/10 blur-[130px]" />

      {/* Main Split Automotive Card */}
      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 rounded-[28px] overflow-hidden border border-slate-800/90 bg-slate-900/80 backdrop-blur-xl shadow-[0_30px_90px_-20px_rgba(0,0,0,0.85)]">
        {/* Right Panel: Luxury Auto Brand Showcase */}
        <div className="md:col-span-6 relative flex flex-col justify-between p-8 bg-gradient-to-br from-[#101726] via-[#0b101b] to-[#06090f] border-b md:border-b-0 md:border-l border-slate-800/80 overflow-hidden">
          {/* Decorative Metallic Car Silhouette & Tachometer Ring */}
          <svg
            viewBox="0 0 420 220"
            className="pointer-events-none absolute bottom-10 left-1/2 -translate-x-1/2 w-[115%] opacity-[0.09] text-amber-400"
            fill="none"
          >
            <path
              d="M28 156 C55 154, 72 132, 118 112 C156 95, 224 88, 286 105 C325 116, 362 128, 392 146 L396 164 L24 164 Z"
              stroke="currentColor"
              strokeWidth="2.5"
            />
            <circle cx="110" cy="166" r="24" stroke="currentColor" strokeWidth="3" />
            <circle cx="110" cy="166" r="10" stroke="currentColor" strokeWidth="2" />
            <circle cx="322" cy="166" r="24" stroke="currentColor" strokeWidth="3" />
            <circle cx="322" cy="166" r="10" stroke="currentColor" strokeWidth="2" />
            <path d="M135 112 L182 88 L266 90 L306 113" stroke="currentColor" strokeWidth="2" />
          </svg>

          {/* Brand Header */}
          <div className="relative z-10 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-400 text-[11px] font-bold tracking-wide">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AUTO PARTS ENTERPRISE POS</span>
            </div>

            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 p-[1px] shadow-lg shadow-amber-500/20 shrink-0">
                <div className="w-full h-full rounded-[15px] bg-[#0c121e] flex items-center justify-center">
                  <Gauge className="w-7 h-7 text-amber-400" />
                </div>
              </div>
              <div>
                <h1 className="text-2xl font-black tracking-tight text-white leading-snug">
                  {settings.storeName}
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  منظومة المبيعات والمخزون والحسابات المعتمدة
                </p>
              </div>
            </div>
          </div>

          {/* Sleek Feature Highlights */}
          <div className="relative z-10 my-8 space-y-3">
            {[
              {
                icon: Layers,
                title: 'إدارة دقيقة لقطع الغيار وOEM',
                desc: 'بحث فوري بالباركود، رقم القطعة، السيارة والموديل',
              },
              {
                icon: ShieldCheck,
                title: 'رقابة مالية وجرد صندوق تراكمي',
                desc: 'حفظ ذري محلي ونسخ احتياطي تلقائي مضغوط',
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="flex items-start gap-3 p-3 rounded-2xl bg-slate-900/60 border border-slate-800/80"
                >
                  <div className="w-8 h-8 rounded-xl bg-slate-800/90 border border-slate-700/70 flex items-center justify-center shrink-0 mt-0.5">
                    <Icon className="w-4 h-4 text-amber-400" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-100">{feat.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{feat.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Clock & Version */}
          <div className="relative z-10 pt-4 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-mono-num">{nowText}</span>
            <span className="px-2.5 py-0.5 rounded-full bg-slate-800/90 border border-slate-700 font-mono-num text-slate-300">
              v{appVersion}
            </span>
          </div>
        </div>

        {/* Left Panel: Clean PIN Access Terminal */}
        <div className="md:col-span-6 p-8 flex flex-col justify-center bg-[#0d1320]">
          <div className="mb-6">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-bold mb-1">
              <Lock className="w-3.5 h-3.5" />
              <span>بوابة الموظفين</span>
            </div>
            <h2 className="text-xl font-extrabold text-white">تسجيل الدخول للنظام</h2>
            <p className="text-xs text-slate-400 mt-1">
              أدخل رمز PIN الخاص بك عبر لوحة المفاتيح أو الأزرار
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmit();
            }}
            className="space-y-5"
          >
            {/* Sleek PIN Input + Visual Dots */}
            <div className="space-y-2.5">
              <div className="relative">
                <input
                  ref={inputRef}
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoFocus
                  maxLength={8}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="w-full py-3.5 px-12 text-center text-2xl font-mono-num font-bold tracking-[0.45em] rounded-2xl bg-slate-950/80 border border-slate-700/80 text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/25 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-200 transition"
                  title={showPin ? 'إخفاء الرمز' : 'إظهار الرمز'}
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Dynamic PIN progress indicators */}
              <div className="flex items-center justify-center gap-2 h-2" dir="ltr">
                {[0, 1, 2, 3].map((idx) => (
                  <span
                    key={idx}
                    className={`h-1.5 rounded-full transition-all duration-200 ${
                      idx < pin.length
                        ? 'w-6 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]'
                        : 'w-2 bg-slate-700'
                    }`}
                  />
                ))}
                {pin.length > 4 &&
                  Array.from({ length: pin.length - 4 }).map((_, i) => (
                    <span
                      key={`extra-${i}`}
                      className="h-1.5 w-6 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)] transition-all"
                    />
                  ))}
              </div>
            </div>

            {/* Tactile Dark Metallic Keypad */}
            <div className="grid grid-cols-3 gap-2.5" dir="ltr">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => appendDigit(digit)}
                  className="py-3 rounded-xl text-lg font-bold font-mono-num bg-slate-800/55 hover:bg-slate-700/75 active:scale-95 border border-slate-700/60 text-slate-100 transition"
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
                className="py-3 rounded-xl text-xs font-bold bg-rose-500/10 hover:bg-rose-500/20 active:scale-95 border border-rose-500/25 text-rose-400 flex items-center justify-center gap-1 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                مسح
              </button>
              <button
                type="button"
                onClick={() => appendDigit('0')}
                className="py-3 rounded-xl text-lg font-bold font-mono-num bg-slate-800/55 hover:bg-slate-700/75 active:scale-95 border border-slate-700/60 text-slate-100 transition"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => {
                  setPin((p) => p.slice(0, -1));
                  inputRef.current?.focus();
                }}
                className="py-3 rounded-xl flex items-center justify-center bg-slate-800/55 hover:bg-slate-700/75 active:scale-95 border border-slate-700/60 text-slate-300 transition"
                title="تراجع"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:brightness-105 active:scale-[0.99] disabled:opacity-60 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition"
            >
              <span>{loading ? 'جاري التحقق من الصلاحيات...' : 'دخول إلى النظام'}</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-5 pt-3.5 border-t border-slate-800/80 flex items-center justify-center gap-4 text-[11px] text-slate-500">
            <span>
              المدير: <span className="font-mono-num text-slate-300 font-bold">1234</span>
            </span>
            <span className="text-slate-700">•</span>
            <span>
              الكاشير: <span className="font-mono-num text-slate-300 font-bold">0000</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
