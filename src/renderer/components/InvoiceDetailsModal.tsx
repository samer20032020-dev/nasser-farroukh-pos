import React, { useEffect, useState } from 'react';
import { Printer, RotateCcw, X } from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { formatFullDateTime } from '../../shared/dateUtils';
import { formatMoney } from '../../shared/formatters';
import { InvoiceWithItems } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useConfirmStore } from '../store/useConfirmStore';
import { useToastStore } from '../store/useToastStore';
import { useEscapeStack } from '../hooks/useEscapeStack';
import { buildThermalInvoiceHtml } from '../utils/printTemplates';

interface InvoiceDetailsModalProps {
  invoiceId: number | null;
  onClose: () => void;
  onReturned?: () => void;
}

export const InvoiceDetailsModal: React.FC<InvoiceDetailsModalProps> = ({
  invoiceId,
  onClose,
  onReturned,
}) => {
  const { settings, currentUser, refreshLowStock } = useAppStore();
  const { confirm } = useConfirmStore();
  const { showToast } = useToastStore();
  const [invoice, setInvoice] = useState<InvoiceWithItems | null>(null);
  const [loading, setLoading] = useState(false);

  useEscapeStack('invoice-details-modal', invoiceId !== null, onClose);

  useEffect(() => {
    if (invoiceId === null) {
      setInvoice(null);
      return;
    }
    setLoading(true);
    getPosApi()
      .invoke<InvoiceWithItems | null>('pos:invoice-details', invoiceId)
      .then((data) => setInvoice(data))
      .catch((err) => showToast(err instanceof Error ? err.message : 'تعذر تحميل الفاتورة', 'error'))
      .finally(() => setLoading(false));
  }, [invoiceId, showToast]);

  if (invoiceId === null) return null;

  const canViewCost = currentUser?.permissions.view_cost_profit ?? false;
  const fmt = (n: number) => formatMoney(n, settings.currency, settings.decimals, true);

  const handlePrint = async () => {
    if (!invoice) return;
    try {
      const html = buildThermalInvoiceHtml(invoice, settings);
      const res = await getPosApi().invoke<{ printed?: boolean; canceled?: boolean } | void>('print:html', html);
      if (res && res.canceled) {
        showToast('تم إلغاء الطباعة', 'info');
      } else {
        showToast('تم إرسال الفاتورة للطباعة', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الطباعة', 'error');
    }
  };

  const handleReturn = async () => {
    if (!invoice || !currentUser) return;
    const ok = await confirm({
      title: 'تأكيد إرجاع الفاتورة',
      message: `هل أنت متأكد من إرجاع الفاتورة رقم ${invoice.invoice_number} بالكامل؟\nسيتم استرداد الكميات إلى المخزون وتعديل رصيد العميل إن وجد.`,
      confirmText: 'نعم، إرجاع الفاتورة',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      const updated = await getPosApi().invoke<InvoiceWithItems>(
        'pos:return-invoice',
        invoice.id,
        currentUser.name,
        'إرجاع من نافذة التفاصيل'
      );
      setInvoice(updated);
      await refreshLowStock();
      showToast(`تم إرجاع الفاتورة ${invoice.invoice_number} بنجاح`, 'success');
      onReturned?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل إرجاع الفاتورة', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="font-extrabold text-base text-slate-900 dark:text-white flex items-center gap-2">
              تفاصيل الفاتورة
              {invoice && (
                <span className="font-mono-num text-amber-600 dark:text-amber-400">
                  {invoice.invoice_number}
                </span>
              )}
            </h3>
            {invoice && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                {formatFullDateTime(invoice.created_at)} — البائع: {invoice.user_name} — العميل: {invoice.customer_name}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {loading || !invoice ? (
            <div className="py-12 text-center text-slate-500">جاري تحميل التفاصيل...</div>
          ) : (
            <div className="space-y-4">
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="p-2.5">القطعة / الصنف</th>
                      <th className="p-2.5">OEM / السيارة</th>
                      <th className="p-2.5 text-center">الكمية</th>
                      {canViewCost && <th className="p-2.5">تكلفة الوحدة</th>}
                      {canViewCost && <th className="p-2.5">إجمالي التكلفة</th>}
                      <th className="p-2.5">سعر البيع</th>
                      <th className="p-2.5">الخصم</th>
                      <th className="p-2.5">الإجمالي</th>
                      {canViewCost && <th className="p-2.5">صافي الربح</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {invoice.items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-2.5 font-bold text-slate-900 dark:text-white">
                          {item.part_name}
                          {item.barcode && (
                            <div className="text-[10px] font-mono-num text-slate-400">{item.barcode}</div>
                          )}
                        </td>
                        <td className="p-2.5 text-slate-600 dark:text-slate-300">
                          {item.oem_number && <div className="font-mono-num">{item.oem_number}</div>}
                          {item.car_info && <div className="text-[11px] text-slate-400">{item.car_info}</div>}
                        </td>
                        <td className="p-2.5 text-center font-mono-num font-bold">
                          {item.quantity} {item.unit}
                        </td>
                        {canViewCost && (
                          <td className="p-2.5 font-mono-num text-slate-600 dark:text-slate-300">
                            {fmt(item.cost_price)}
                          </td>
                        )}
                        {canViewCost && (
                          <td className="p-2.5 font-mono-num text-slate-600 dark:text-slate-300">
                            {fmt(item.total_cost)}
                          </td>
                        )}
                        <td className="p-2.5 font-mono-num">{fmt(item.unit_price)}</td>
                        <td className="p-2.5 font-mono-num text-rose-500">{fmt(item.discount_amount)}</td>
                        <td className="p-2.5 font-mono-num font-bold text-slate-900 dark:text-white">
                          {fmt(item.total_price)}
                        </td>
                        {canViewCost && (
                          <td className="p-2.5 font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                            {fmt(item.net_profit)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                <div>
                  <div className="text-slate-500">المجموع قبل الخصم</div>
                  <div className="font-mono-num font-bold text-sm mt-0.5">{fmt(invoice.subtotal)}</div>
                </div>
                <div>
                  <div className="text-slate-500">الخصم</div>
                  <div className="font-mono-num font-bold text-sm text-rose-500 mt-0.5">
                    {fmt(invoice.discount_amount)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">الصافي النهائي</div>
                  <div className="font-mono-num font-extrabold text-base text-amber-600 dark:text-amber-400 mt-0.5">
                    {fmt(invoice.total_amount)}
                  </div>
                </div>
                {canViewCost && (
                  <div>
                    <div className="text-slate-500">صافي ربح الفاتورة</div>
                    <div className="font-mono-num font-extrabold text-base text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {fmt(invoice.net_profit)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800">
          <div>
            {invoice && invoice.status !== 'returned' && (
              <button
                type="button"
                onClick={() => void handleReturn()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                إرجاع الفاتورة واسترداد المخزون
              </button>
            )}
            {invoice?.status === 'returned' && (
              <span className="px-3 py-1.5 rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 text-xs font-bold">
                فاتورة مسترجعة
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePrint()}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              طباعة الفاتورة
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
