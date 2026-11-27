import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  History,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { formatFullDateTime, formatTableDateTime, getPresetRangeUtc, toLocalDateString } from '../../shared/dateUtils';
import { formatMoney, roundCurrency } from '../../shared/formatters';
import { Invoice, OpeningBalanceHistory } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useConfirmStore } from '../store/useConfirmStore';
import { useToastStore } from '../store/useToastStore';
import { useEscapeStack } from '../hooks/useEscapeStack';
import { InvoiceDetailsModal } from '../components/InvoiceDetailsModal';

interface SettlementSummary {
  openingBalance: number;
  unpostedInvoicesCount: number;
  unpostedItemsCount: number;
  unpostedSalesTotal: number;
  unpostedCostTotal: number;
  unpostedProfitTotal: number;
  unpostedCashSales: number;
  unpostedCardSales: number;
  unpostedCliqSales: number;
  unpostedCreditSales: number;
  unpostedDebtCashReceipts: number;
  unpostedCashExpenses: number;
  autoCashReceipts: number;
  expectedDrawerCash: number;
}

export const ReportsScreen: React.FC = () => {
  const { settings, currentUser, refreshSettings } = useAppStore();
  const { confirm } = useConfirmStore();
  const { showToast } = useToastStore();

  const [summary, setSummary] = useState<SettlementSummary | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);

  // Cash settlement inputs
  const [openingInput, setOpeningInput] = useState<string>('0');
  const [receiptsInput, setReceiptsInput] = useState<string>('0');
  const [receiptsManuallyEdited, setReceiptsManuallyEdited] = useState(false);
  const [actualCashInput, setActualCashInput] = useState<string>('');
  const [posting, setPosting] = useState(false);

  // History modal
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyList, setHistoryList] = useState<OpeningBalanceHistory[]>([]);

  // Filters
  const [postingFilter, setPostingFilter] = useState<'unposted' | 'posted' | 'returned' | 'all'>('unposted');
  const [datePreset, setDatePreset] = useState<'today' | '48h' | 'week' | 'month' | 'custom'>('today');
  const [customStart, setCustomStart] = useState(toLocalDateString(new Date()));
  const [customEnd, setCustomEnd] = useState(toLocalDateString(new Date()));
  const [search, setSearch] = useState('');

  // Selected invoice modal
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null);

  useEscapeStack('opening-balance-history-modal', historyOpen, () => setHistoryOpen(false));

  const canSettlement = currentUser?.permissions.cash_settlement ?? false;
  const canViewCost = currentUser?.permissions.view_cost_profit ?? false;

  const fmt = useCallback(
    (n: number) => formatMoney(n, settings.currency, settings.decimals, true),
    [settings.currency, settings.decimals]
  );

  const rangeBounds = useMemo(() => {
    return getPresetRangeUtc(datePreset, customStart, customEnd);
  }, [datePreset, customStart, customEnd]);

  const loadData = useCallback(async () => {
    const api = getPosApi();
    const [sumData, invData] = await Promise.all([
      api.invoke<SettlementSummary>('settlement:summary'),
      api.invoke<Invoice[]>('pos:list-invoices', {
        postingStatus: postingFilter,
        startIso: postingFilter === 'unposted' ? undefined : rangeBounds.startIso,
        endIso: postingFilter === 'unposted' ? undefined : rangeBounds.endIso,
        search,
      }),
    ]);
    setSummary(sumData);
    setInvoices(invData);
    setOpeningInput(String(sumData.openingBalance));
    if (!receiptsManuallyEdited) {
      setReceiptsInput(String(sumData.autoCashReceipts));
    }
  }, [postingFilter, rangeBounds.startIso, rangeBounds.endIso, search, receiptsManuallyEdited]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openingVal = Number(openingInput) || 0;
  const receiptsVal = Number(receiptsInput) || 0;
  const expectedDrawer = roundCurrency(openingVal + receiptsVal, settings.decimals);
  const actualVal = actualCashInput.trim() === '' ? null : Number(actualCashInput) || 0;
  const variance = actualVal !== null ? roundCurrency(actualVal - expectedDrawer, settings.decimals) : null;

  const handleOpeningBlurOrSave = async () => {
    if (!currentUser || !summary) return;
    if (Math.abs(openingVal - summary.openingBalance) < 0.0001) return;
    try {
      await getPosApi().invoke(
        'settlement:update-opening',
        openingVal,
        'manual_edit',
        'تعديل يدوي للرصيد الافتتاحي',
        currentUser.name
      );
      await Promise.all([loadData(), refreshSettings()]);
      showToast('تم حفظ الرصيد الافتتاحي في السجل', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تعديل الرصيد', 'error');
    }
  };

  const handleResetOpeningZero = async () => {
    if (!currentUser) return;
    const ok = await confirm({
      title: 'تصفير الرصيد الافتتاحي',
      message: 'هل تريد تصفير الرصيد الافتتاحي (الصبح) إلى 0 وتسجيل ذلك في السجل؟',
      confirmText: 'تصفير (0)',
      variant: 'warning',
    });
    if (!ok) return;
    await getPosApi().invoke(
      'settlement:update-opening',
      0,
      'reset_zero',
      'تصفير الرصيد الافتتاحي يدوياً',
      currentUser.name
    );
    await Promise.all([loadData(), refreshSettings()]);
    showToast('تم تصفير الرصيد الافتتاحي إلى 0', 'success');
  };

  const handleOpenHistory = async () => {
    const rows = await getPosApi().invoke<OpeningBalanceHistory[]>('settlement:history');
    setHistoryList(rows);
    setHistoryOpen(true);
  };

  const handlePostSettlement = async () => {
    if (!currentUser || !canSettlement) return;
    const ok = await confirm({
      title: 'تأكيد ترحيل الصندوق وإغلاق الفترة',
      message: `سيتم جمع الرصيد الافتتاحي (${fmt(openingVal)}) + مقبوضات اليوم (${fmt(
        receiptsVal
      )}) = الرصيد الافتتاحي الجديد (${fmt(
        expectedDrawer
      )}).\n\nوسيتم ترحيل كافة العمليات غير المرحلة إلى الأرشيف وتصفير مقبوضات اليوم للعمليات الجديدة.`,
      confirmText: 'ترحيل الآن',
      variant: 'primary',
    });
    if (!ok) return;

    setPosting(true);
    try {
      await getPosApi().invoke('settlement:post', {
        openingBalance: openingVal,
        cashReceipts: receiptsVal,
        actualCountedCash: actualVal,
        userName: currentUser.name,
      });
      setReceiptsManuallyEdited(false);
      setActualCashInput('');
      await Promise.all([loadData(), refreshSettings()]);
      showToast(`تم الترحيل بنجاح — الرصيد الافتتاحي الجديد: ${fmt(expectedDrawer)}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل الترحيل', 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const res = await getPosApi().invoke<{ canceled: boolean; filePath?: string }>(
        'excel:export',
        rangeBounds.startIso,
        rangeBounds.endIso
      );
      if (!res.canceled && res.filePath) {
        showToast('تم تصدير التقرير المحاسبي (7 أوراق Excel) بنجاح', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل تصدير Excel', 'error');
    }
  };

  // Summary totals of currently displayed table (persists even after posting when viewing posted/all)
  const tableTotals = useMemo(() => {
    const active = invoices.filter((i) => i.status !== 'returned');
    return {
      count: active.length,
      subtotal: roundCurrency(active.reduce((s, i) => s + i.subtotal, 0), settings.decimals),
      discount: roundCurrency(active.reduce((s, i) => s + i.discount_amount, 0), settings.decimals),
      total: roundCurrency(active.reduce((s, i) => s + i.total_amount, 0), settings.decimals),
      cost: roundCurrency(active.reduce((s, i) => s + i.total_cost, 0), settings.decimals),
      profit: roundCurrency(active.reduce((s, i) => s + i.net_profit, 0), settings.decimals),
      cash: roundCurrency(active.reduce((s, i) => s + i.cash_paid, 0), settings.decimals),
    };
  }, [invoices, settings.decimals]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold flex items-center gap-2">
            <Calculator className="w-5 h-5 text-amber-500" />
            التقارير المالية وجرد وترحيل الصندوق
          </h1>
          <p className="text-xs text-slate-500">
            مراقبة المبيعات غير المرحلة، مطابقة كاش الدرج التراكمي، وتصدير التقارير المحاسبية
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleExportExcel()}
          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"
        >
          <FileSpreadsheet className="w-4 h-4" />
          تصدير Excel محاسبي (7 أوراق)
        </button>
      </div>

      {/* Cumulative Cash Settlement Calculator */}
      {canSettlement && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-sm flex items-center gap-2">
              <Archive className="w-4 h-4 text-amber-500" />
              حاسبة جرد الصندوق التراكمية
            </h2>
            {summary && (
              <span className="text-xs px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 font-bold">
                فواتير غير مرحلة: <span className="font-mono-num">{summary.unpostedInvoicesCount}</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            {/* Opening Balance with History & Reset(0) */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-700 dark:text-slate-200">
                  الرصيد الافتتاحي (الصبح)
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleOpenHistory()}
                    className="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 text-[10px] font-bold flex items-center gap-1"
                  >
                    <History className="w-3 h-3" />
                    سجل
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResetOpeningZero()}
                    className="px-2 py-0.5 rounded bg-rose-100 hover:bg-rose-200 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-bold"
                  >
                    تصفير (0)
                  </button>
                </div>
              </div>
              <input
                type="number"
                step="any"
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                onBlur={() => void handleOpeningBlurOrSave()}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono-num text-sm font-extrabold"
              />
            </div>

            {/* Today's Cash Receipts */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-700 dark:text-slate-200">
                  + مقبوضات اليوم النقدية
                </label>
                {receiptsManuallyEdited && (
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptsManuallyEdited(false);
                      if (summary) setReceiptsInput(String(summary.autoCashReceipts));
                    }}
                    className="text-[10px] text-blue-600 flex items-center gap-0.5 font-bold"
                  >
                    <RotateCcw className="w-3 h-3" /> تلقائي
                  </button>
                )}
              </div>
              <input
                type="number"
                step="any"
                value={receiptsInput}
                onChange={(e) => {
                  setReceiptsManuallyEdited(true);
                  setReceiptsInput(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono-num text-sm font-extrabold text-emerald-600"
              />
              {summary && (
                <div className="text-[10px] text-slate-400 font-mono-num">
                  مبيعات: {fmt(summary.unpostedCashSales)} | ذمم: {fmt(summary.unpostedDebtCashReceipts)} | مصاريف: -{fmt(summary.unpostedCashExpenses)}
                </div>
              )}
            </div>

            {/* Expected Cash in Drawer */}
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1.5">
              <div className="font-bold text-amber-800 dark:text-amber-300">= الكاش المفترض بالدرج</div>
              <div className="text-xl font-extrabold font-mono-num text-amber-700 dark:text-amber-400 py-1">
                {fmt(expectedDrawer)}
              </div>
              <div className="text-[10px] text-amber-700/80 dark:text-amber-300/80">
                سيصبح الرصيد الافتتاحي الجديد بعد الترحيل
              </div>
            </div>

            {/* Actual Counted Cash + Post Button */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <label className="block font-bold text-slate-700 dark:text-slate-200">
                الكاش الفعلي بعد العد بالدرج
              </label>
              <input
                type="number"
                step="any"
                placeholder="أدخل المبلغ المعدود..."
                value={actualCashInput}
                onChange={(e) => setActualCashInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono-num text-sm font-bold"
              />
              {variance !== null && (
                <div
                  className={`text-[11px] font-bold font-mono-num ${
                    Math.abs(variance) < 0.001
                      ? 'text-emerald-600'
                      : variance > 0
                        ? 'text-blue-600'
                        : 'text-rose-600'
                  }`}
                >
                  {Math.abs(variance) < 0.001
                    ? '✓ متطابق تماماً'
                    : variance > 0
                      ? `فائض: +${fmt(variance)}`
                      : `عجز: ${fmt(variance)}`}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={posting}
              onClick={() => void handlePostSettlement()}
              className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs flex items-center gap-2 shadow-md shadow-amber-500/20"
            >
              <CheckCircle2 className="w-4 h-4" />
              {posting ? 'جاري الترحيل...' : 'ترحيل الصندوق وإغلاق الفترة'}
            </button>
          </div>
        </div>
      )}

      {/* Persistent Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">عدد الفواتير المعروضة</div>
          <div className="text-lg font-extrabold font-mono-num mt-1">{tableTotals.count}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">إجمالي المبيعات</div>
          <div className="text-lg font-extrabold font-mono-num text-amber-600 mt-1">
            {fmt(tableTotals.total)}
          </div>
        </div>
        {canViewCost && (
          <>
            <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">إجمالي التكلفة</div>
              <div className="text-lg font-extrabold font-mono-num text-slate-700 dark:text-slate-200 mt-1">
                {fmt(tableTotals.cost)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">صافي الربح</div>
              <div className="text-lg font-extrabold font-mono-num text-emerald-600 mt-1">
                {fmt(tableTotals.profit)}
              </div>
            </div>
          </>
        )}
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">المحصل نقداً</div>
          <div className="text-lg font-extrabold font-mono-num text-blue-600 mt-1">
            {fmt(tableTotals.cash)}
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center gap-2.5 text-xs">
        <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden font-bold">
          {[
            { id: 'unposted' as const, label: 'غير مرحل' },
            { id: 'posted' as const, label: 'مرحّل ومغلق' },
            { id: 'returned' as const, label: 'مسترجعة' },
            { id: 'all' as const, label: 'الكل' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setPostingFilter(f.id)}
              className={`px-3 py-2 ${
                postingFilter === f.id
                  ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden font-semibold">
          {[
            { id: 'today' as const, label: 'اليوم' },
            { id: '48h' as const, label: '48 ساعة' },
            { id: 'week' as const, label: 'أسبوع' },
            { id: 'month' as const, label: 'شهر' },
            { id: 'custom' as const, label: 'فترة مخصصة' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDatePreset(p.id)}
              className={`px-2.5 py-2 ${
                datePreset === p.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {datePreset === 'custom' && (
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
            />
            <span>إلى</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
            />
          </div>
        )}

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث برقم الفاتورة أو العميل..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>
      </div>

      {/* Interactive Operations Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-100 dark:bg-slate-800">
              <tr>
                <th className="p-3">رقم الفاتورة</th>
                <th className="p-3">التاريخ والوقت</th>
                <th className="p-3">العميل</th>
                <th className="p-3">البائع</th>
                <th className="p-3">الدفع</th>
                {canViewCost && <th className="p-3">التكلفة</th>}
                <th className="p-3">الخصم</th>
                <th className="p-3">الإجمالي</th>
                {canViewCost && <th className="p-3">صافي الربح</th>}
                <th className="p-3">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-slate-400">
                    لا توجد عمليات مطابقة للفلاتر المحددة
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => setSelectedInvoiceId(inv.id)}
                    className="cursor-pointer hover:bg-amber-50/50 dark:hover:bg-slate-800/60 transition"
                  >
                    <td className="p-3 font-mono-num font-bold text-amber-600 dark:text-amber-400">
                      {inv.invoice_number}
                    </td>
                    <td className="p-3 font-mono-num">{formatTableDateTime(inv.created_at)}</td>
                    <td className="p-3 font-bold">{inv.customer_name}</td>
                    <td className="p-3">{inv.user_name}</td>
                    <td className="p-3">{inv.payment_method}</td>
                    {canViewCost && <td className="p-3 font-mono-num">{fmt(inv.total_cost)}</td>}
                    <td className="p-3 font-mono-num text-rose-500">{fmt(inv.discount_amount)}</td>
                    <td className="p-3 font-mono-num font-bold">{fmt(inv.total_amount)}</td>
                    {canViewCost && (
                      <td className="p-3 font-mono-num font-bold text-emerald-600">
                        {fmt(inv.net_profit)}
                      </td>
                    )}
                    <td className="p-3">
                      {inv.status === 'returned' ? (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">
                          مسترجعة
                        </span>
                      ) : inv.is_posted ? (
                        <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold">
                          مرحّل
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-700 font-bold">
                          غير مرحل
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {invoices.length > 0 && (
              <tfoot className="bg-slate-100 dark:bg-slate-800 font-extrabold border-t-2 border-slate-300 dark:border-slate-700">
                <tr>
                  <td className="p-3" colSpan={5}>
                    الإجمالي المتراكم ({tableTotals.count} فاتورة فعالة)
                  </td>
                  {canViewCost && <td className="p-3 font-mono-num">{fmt(tableTotals.cost)}</td>}
                  <td className="p-3 font-mono-num text-rose-600">{fmt(tableTotals.discount)}</td>
                  <td className="p-3 font-mono-num text-amber-600">{fmt(tableTotals.total)}</td>
                  {canViewCost && (
                    <td className="p-3 font-mono-num text-emerald-600">{fmt(tableTotals.profit)}</td>
                  )}
                  <td className="p-3" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Opening Balance History Modal */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <History className="w-4 h-4 text-amber-500" />
                سجل حركات الرصيد الافتتاحي (الصبح) والترحيلات
              </h3>
              <button type="button" onClick={() => setHistoryOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-100 dark:bg-slate-800">
                  <tr>
                    <th className="p-2.5">التاريخ والوقت</th>
                    <th className="p-2.5">المستخدم</th>
                    <th className="p-2.5">السابق</th>
                    <th className="p-2.5">مقبوضات مضافة</th>
                    <th className="p-2.5">الرصيد الجديد</th>
                    <th className="p-2.5">السبب / الحركة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {historyList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        لا توجد حركات مسجلة بعد
                      </td>
                    </tr>
                  ) : (
                    historyList.map((h) => (
                      <tr key={h.id}>
                        <td className="p-2.5 font-mono-num">{formatFullDateTime(h.created_at)}</td>
                        <td className="p-2.5 font-bold">{h.user_name}</td>
                        <td className="p-2.5 font-mono-num">{fmt(h.previous_balance)}</td>
                        <td className="p-2.5 font-mono-num text-emerald-600">
                          +{fmt(h.cash_receipts_added)}
                        </td>
                        <td className="p-2.5 font-mono-num font-extrabold text-amber-600">
                          {fmt(h.new_balance)}
                        </td>
                        <td className="p-2.5 text-slate-600 dark:text-slate-300">{h.reason}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <InvoiceDetailsModal
        invoiceId={selectedInvoiceId}
        onClose={() => setSelectedInvoiceId(null)}
        onReturned={() => void loadData()}
      />
    </div>
  );
};
