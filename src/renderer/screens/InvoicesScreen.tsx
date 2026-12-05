import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, FileText, MessageCircle, Printer, Search } from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { formatTableDateTime, getPresetRangeUtc } from '../../shared/dateUtils';
import { formatMoney, normalizePhoneForWhatsApp } from '../../shared/formatters';
import { Customer, Invoice, InvoiceWithItems } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { InvoiceDetailsModal } from '../components/InvoiceDetailsModal';
import { buildThermalInvoiceHtml } from '../utils/printTemplates';

export const InvoicesScreen: React.FC = () => {
  const { settings } = useAppStore();
  const { showToast } = useToastStore();

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null);

  const rangeBounds = useMemo(() => {
    if (dateFilter === 'all') return null;
    return getPresetRangeUtc(dateFilter);
  }, [dateFilter]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 180);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    void getPosApi()
      .invoke<Customer[]>('customers:list')
      .then(setCustomers)
      .catch(() => {});
  }, []);

  const loadData = useCallback(async () => {
    const invData = await getPosApi().invoke<Invoice[]>('pos:list-invoices', {
      postingStatus: 'all',
      startIso: rangeBounds?.startIso,
      endIso: rangeBounds?.endIso,
      search: debouncedSearch,
    });
    setInvoices(invData);
  }, [rangeBounds?.startIso, rangeBounds?.endIso, debouncedSearch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const fmt = (n: number) => formatMoney(n, settings.currency, settings.decimals, true);

  const handleDirectPrint = async (e: React.MouseEvent, invoiceId: number) => {
    e.stopPropagation();
    try {
      const api = getPosApi();
      const details = await api.invoke<InvoiceWithItems | null>('pos:invoice-details', invoiceId);
      if (!details) return;
      const html = buildThermalInvoiceHtml(details, settings);
      const res = await api.invoke<{ printed?: boolean; canceled?: boolean } | void>('print:html', html);
      if (res && res.canceled) {
        showToast('تم إلغاء الطباعة', 'info');
      } else {
        showToast(`تم إرسال الفاتورة ${details.invoice_number} للطباعة`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الطباعة', 'error');
    }
  };

  const handleSendWhatsApp = async (e: React.MouseEvent, invoiceId: number) => {
    e.stopPropagation();
    try {
      const api = getPosApi();
      const details = await api.invoke<InvoiceWithItems | null>('pos:invoice-details', invoiceId);
      if (!details) return;
      const cust = customers.find((c) => c.id === details.customer_id);
      const phone = cust ? normalizePhoneForWhatsApp(cust.phone) : '';
      const lines = [
        `*${settings.storeName}*`,
        `فاتورة رقم: ${details.invoice_number}`,
        ...details.items.map((i) => `• ${i.part_name} × ${i.quantity} = ${fmt(i.total_price)}`),
        `الإجمالي: ${fmt(details.total_amount)}`,
        details.remaining_amount > 0 ? `المتبقي ذمة: ${fmt(details.remaining_amount)}` : 'مدفوعة بالكامل',
      ];
      const encoded = encodeURIComponent(lines.join('\n'));
      const url = phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
      await api.invoke('app:open-external', url);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر فتح واتساب', 'error');
    }
  };

  const paymentLabels: Record<string, string> = {
    cash: 'نقدي',
    card: 'بطاقة',
    cliq: 'CliQ',
    credit: 'ذمم',
    split: 'مقسم',
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold flex items-center gap-2">
            <FileText className="w-5 h-5 text-amber-500" />
            سجل الفواتير
          </h1>
          <p className="text-xs text-slate-500">
            تُحفظ هنا جميع الفواتير الصادرة تلقائياً — اختر أي فاتورة للمعاينة أو الطباعة أو الإرسال للعميل
          </p>
        </div>
        <div className="text-xs font-bold px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono-num">
          إجمالي الفواتير: {invoices.length}
        </div>
      </div>

      {/* Search & Date Filter */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center gap-2.5 text-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث برقم الفاتورة (INV-...) أو اسم العميل أو البائع..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>

        <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden font-bold">
          {[
            { id: 'all' as const, label: 'كل الفواتير' },
            { id: 'today' as const, label: 'اليوم' },
            { id: 'week' as const, label: 'أسبوع' },
            { id: 'month' as const, label: 'شهر' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setDateFilter(f.id)}
              className={`px-3 py-2 ${
                dateFilter === f.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <tr>
                <th className="p-3">رقم الفاتورة</th>
                <th className="p-3">التاريخ والوقت</th>
                <th className="p-3">العميل / الورشة</th>
                <th className="p-3">الموظف</th>
                <th className="p-3">الدفع</th>
                <th className="p-3">الإجمالي</th>
                <th className="p-3">الذمة</th>
                <th className="p-3">الحالة</th>
                <th className="p-3 text-center">طباعة / إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
                    لا توجد فواتير مطابقة للبحث
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => setSelectedInvoiceId(inv.id)}
                    className="cursor-pointer hover:bg-amber-50/50 dark:hover:bg-slate-800/50 transition"
                  >
                    <td className="p-3 font-mono-num font-bold text-amber-600 dark:text-amber-400">
                      {inv.invoice_number}
                    </td>
                    <td className="p-3 font-mono-num">{formatTableDateTime(inv.created_at)}</td>
                    <td className="p-3 font-bold">{inv.customer_name}</td>
                    <td className="p-3">{inv.user_name}</td>
                    <td className="p-3">{paymentLabels[inv.payment_method] || inv.payment_method}</td>
                    <td className="p-3 font-mono-num font-bold">{fmt(inv.total_amount)}</td>
                    <td className="p-3 font-mono-num text-rose-600">
                      {inv.remaining_amount > 0 ? fmt(inv.remaining_amount) : '—'}
                    </td>
                    <td className="p-3">
                      {inv.status === 'returned' ? (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">
                          مسترجعة
                        </span>
                      ) : inv.status === 'partial_return' ? (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold">
                          مرتجع جزئي
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold">
                          مكتملة
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => void handleDirectPrint(e, inv.id)}
                          className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1"
                          title="طباعة الفاتورة"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>طباعة</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => void handleSendWhatsApp(e, inv.id)}
                          className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                          title="إرسال عبر واتساب"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedInvoiceId(inv.id);
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          title="عرض التفاصيل"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <InvoiceDetailsModal
        invoiceId={selectedInvoiceId}
        onClose={() => setSelectedInvoiceId(null)}
        onReturned={() => void loadData()}
      />
    </div>
  );
};
