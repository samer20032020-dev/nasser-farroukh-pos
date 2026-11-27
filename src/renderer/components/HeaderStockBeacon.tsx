import React, { useState } from 'react';
import { Bell, Copy, MessageCircle, PackageMinus, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { useEscapeStack } from '../hooks/useEscapeStack';
import { getPosApi } from '../../shared/ipcClient';

export const HeaderStockBeacon: React.FC = () => {
  const { lowStockParts, settings, setActiveTab } = useAppStore();
  const { showToast } = useToastStore();
  const [isOpen, setIsOpen] = useState(false);

  useEscapeStack('stock-beacon-popover', isOpen, () => setIsOpen(false));

  const finiteLowStock = lowStockParts.filter((p) => !p.is_unlimited);
  const count = finiteLowStock.length;

  const buildOrderMessage = () => {
    const lines = [
      `السلام عليكم، طلبية نواقص قطع غيار - ${settings.storeName}:`,
      '-------------------------',
      ...finiteLowStock.map((p, idx) => {
        const car = [p.car_make, p.car_model, p.year_range].filter(Boolean).join(' ');
        const oem = p.oem_number ? ` [OEM: ${p.oem_number}]` : '';
        return `${idx + 1}. ${p.name}${oem}${car ? ` (${car})` : ''} — المتبقي: ${p.quantity} ${p.unit}`;
      }),
    ];
    return lines.join('\n');
  };

  const handleCopyForWhatsApp = async () => {
    if (count === 0) return;
    const text = buildOrderMessage();
    try {
      await navigator.clipboard.writeText(text);
      showToast('تم نسخ قائمة الطلبية للمورد بنجاح — جاهزة للصق في واتساب', 'success');
    } catch {
      showToast('تعذر النسخ للحافظة', 'error');
    }
  };

  const handleOpenWhatsApp = async () => {
    if (count === 0) return;
    const text = encodeURIComponent(buildOrderMessage());
    const api = getPosApi();
    await api.invoke('app:open-external', `https://wa.me/?text=${text}`);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        title="منارة النواقص (الأصناف التي وصل رصيدها إلى 2 فأقل)"
        className={`relative p-2 rounded-xl border transition ${
          count > 0
            ? 'bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
            : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
        }`}
      >
        <Bell className={`w-5 h-5 ${count > 0 ? 'animate-pulse' : ''}`} />
        {count > 0 && (
          <span className="absolute -top-1.5 -left-1.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold font-mono-num flex items-center justify-center shadow">
            {count}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute left-0 mt-2 w-96 max-w-[92vw] z-50 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2">
              <PackageMinus className="w-4 h-4 text-amber-500" />
              <span className="font-bold text-sm text-slate-900 dark:text-white">
                منارة النواقص ({count})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {count === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                المخزون ممتاز — لا توجد قطع وصلت لحد النواقص (2 فأقل)
              </div>
            ) : (
              finiteLowStock.map((part) => (
                <div key={part.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 dark:text-slate-100 truncate">{part.name}</div>
                    <div className="text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {[part.car_make, part.car_model, part.oem_number ? `OEM: ${part.oem_number}` : '']
                        .filter(Boolean)
                        .join(' • ')}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-lg font-mono-num font-bold ${
                      part.quantity <= 0
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {part.quantity} {part.unit}
                  </span>
                </div>
              ))
            )}
          </div>

          {count > 0 && (
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyForWhatsApp()}
                className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                نسخ الطلبية للمورد
              </button>
              <button
                type="button"
                onClick={() => void handleOpenWhatsApp()}
                className="py-2 px-3 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-bold flex items-center gap-1.5"
                title="فتح واتساب مباشرة"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                واتساب
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setActiveTab('inventory');
                }}
                className="py-2 px-3 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                المخزون
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
