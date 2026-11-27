import React, { useState } from 'react';
import { Clock, Lock, Unlock, X } from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { formatFullDateTime } from '../../shared/dateUtils';
import { formatMoney } from '../../shared/formatters';
import { Shift } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { useEscapeStack } from '../hooks/useEscapeStack';

interface ShiftModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ShiftModal: React.FC<ShiftModalProps> = ({ isOpen, onClose }) => {
  const { activeShift, currentUser, settings, refreshActiveShift } = useAppStore();
  const { showToast } = useToastStore();
  const [cashInput, setCashInput] = useState(String(settings.openingBalance || 0));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEscapeStack('shift-modal', isOpen, onClose);

  if (!isOpen || !currentUser) return null;

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await getPosApi().invoke<Shift>(
        'shifts:open',
        currentUser.id,
        currentUser.name,
        Number(cashInput) || 0
      );
      await refreshActiveShift();
      showToast('تم فتح الوردية بنجاح', 'success');
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر فتح الوردية', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    setSaving(true);
    try {
      const closed = await getPosApi().invoke<Shift>(
        'shifts:close',
        activeShift.id,
        Number(cashInput) || 0,
        notes,
        currentUser.name
      );
      await refreshActiveShift();
      const variance = closed.variance ?? 0;
      showToast(
        `تم إغلاق الوردية. الفارق: ${formatMoney(variance, settings.currency, settings.decimals)}`,
        variance === 0 ? 'success' : 'warning'
      );
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إغلاق الوردية', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-amber-500" />
            <h3 className="font-bold text-slate-900 dark:text-white">
              {activeShift ? 'إغلاق الوردية الحالية' : 'فتح وردية جديدة'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={activeShift ? handleCloseShift : handleOpenShift} className="p-5 space-y-4">
          {activeShift && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">الموظف:</span>
                <span className="font-bold">{activeShift.user_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">وقت الفتح:</span>
                <span className="font-mono-num">{formatFullDateTime(activeShift.opened_at)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">المبلغ الافتتاحي:</span>
                <span className="font-mono-num font-bold">
                  {formatMoney(activeShift.opening_cash, settings.currency, settings.decimals)}
                </span>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              {activeShift ? 'الكاش الفعلي المعدود بالدرج' : 'المبلغ الافتتاحي عند بدء الوردية'}
            </label>
            <input
              type="number"
              step="any"
              autoFocus
              value={cashInput}
              onChange={(e) => setCashInput(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-num text-base font-bold"
            />
          </div>

          {activeShift && (
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                ملاحظات الإغلاق
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظة اختيارية..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`px-4 py-2 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 ${
                activeShift ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {activeShift ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              {saving ? 'جاري التنفيذ...' : activeShift ? 'إغلاق الوردية' : 'فتح الوردية'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
