import React from 'react';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';
import { useConfirmStore } from '../store/useConfirmStore';
import { useEscapeStack } from '../hooks/useEscapeStack';

export const ConfirmDialogModal: React.FC = () => {
  const { isOpen, options, respond } = useConfirmStore();
  useEscapeStack('confirm-dialog-modal', isOpen, () => respond(false));

  if (!isOpen || !options) return null;

  const isDanger = options.variant === 'danger';
  const isWarning = options.variant === 'warning';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {isDanger || isWarning ? (
              <AlertTriangle className={isDanger ? 'w-5 h-5 text-rose-500' : 'w-5 h-5 text-amber-500'} />
            ) : (
              <HelpCircle className="w-5 h-5 text-blue-500" />
            )}
            <h3 className="font-bold text-slate-900 dark:text-white text-base">{options.title}</h3>
          </div>
          <button
            type="button"
            onClick={() => respond(false)}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
          {options.message}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => respond(false)}
            className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            {options.cancelText || 'إلغاء'}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => respond(true)}
            className={`px-4 py-2 rounded-xl text-sm font-bold text-white shadow-sm ${
              isDanger
                ? 'bg-rose-600 hover:bg-rose-700'
                : isWarning
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {options.confirmText || 'تأكيد'}
          </button>
        </div>
      </div>
    </div>
  );
};
