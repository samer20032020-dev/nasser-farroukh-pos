import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, DollarSign, Package, TrendingUp, Users } from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { getPresetRangeUtc } from '../../shared/dateUtils';
import { formatMoney } from '../../shared/formatters';
import { useAppStore } from '../store/useAppStore';

interface DashboardAnalytics {
  invoicesCount: number;
  salesTotal: number;
  costTotal: number;
  grossProfit: number;
  expensesTotal: number;
  damagedLossTotal: number;
  netIncome: number;
  paymentBreakdown: Array<{ name: string; value: number }>;
  totalReceivables: number;
  totalPayables: number;
  inventoryItemsCount: number;
  inventoryCostValue: number;
  inventoryRetailValue: number;
  dailySeries: Array<{ date: string; sales: number; profit: number }>;
  topParts: Array<{ part_name: string; qty_sold: number; revenue: number; profit: number }>;
}

const PIE_COLORS = ['#10b981', '#3b82f6', '#8b5cf6', '#f43f5e'];

export const DashboardScreen: React.FC = () => {
  const { settings } = useAppStore();
  const [preset, setPreset] = useState<'today' | 'week' | 'month'>('month');
  const [data, setData] = useState<DashboardAnalytics | null>(null);

  const loadAnalytics = useCallback(async () => {
    const range = getPresetRangeUtc(preset);
    const res = await getPosApi().invoke<DashboardAnalytics>(
      'analytics:dashboard',
      range.startIso,
      range.endIso
    );
    setData(res);
  }, [preset]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const fmt = (n: number) => formatMoney(n, settings.currency, settings.decimals, true);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-extrabold flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-amber-500" />
          لوحة التحكم والمؤشرات المالية
        </h1>
        <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden text-xs font-bold">
          {[
            { id: 'today' as const, label: 'اليوم' },
            { id: 'week' as const, label: 'آخر أسبوع' },
            { id: 'month' as const, label: 'آخر 30 يوم' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`px-3.5 py-2 ${
                preset === p.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>إجمالي المبيعات</span>
                <DollarSign className="w-4 h-4 text-amber-500" />
              </div>
              <div className="text-xl font-extrabold font-mono-num mt-1 text-amber-600">
                {fmt(data.salesTotal)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1 font-mono-num">
                {data.invoicesCount} فاتورة
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>صافي الدخل (بعد المصاريف)</span>
                <TrendingUp className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-xl font-extrabold font-mono-num mt-1 text-emerald-600">
                {fmt(data.netIncome)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1 font-mono-num">
                ربح إجمالي: {fmt(data.grossProfit)}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>قيمة المخزون (تكلفة)</span>
                <Package className="w-4 h-4 text-blue-500" />
              </div>
              <div className="text-xl font-extrabold font-mono-num mt-1 text-blue-600">
                {fmt(data.inventoryCostValue)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1 font-mono-num">
                {data.inventoryItemsCount} صنف بالمخزون
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>الذمم (لنا / علينا)</span>
                <Users className="w-4 h-4 text-rose-500" />
              </div>
              <div className="text-sm font-extrabold font-mono-num mt-1 text-emerald-600">
                لنا: {fmt(data.totalReceivables)}
              </div>
              <div className="text-sm font-extrabold font-mono-num text-rose-600">
                علينا: {fmt(data.totalPayables)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-sm mb-3">حركة المبيعات والأرباح اليومية</h3>
              <div className="h-72" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.dailySeries}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="sales" name="المبيعات" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="profit" name="الربح" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-sm mb-3">توزيع طرق الدفع</h3>
              <div className="h-72" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.paymentBreakdown.filter((x) => x.value > 0)}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={85}
                      label
                    >
                      {data.paymentBreakdown.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
            <h3 className="font-bold text-sm mb-3">أكثر القطع مبيعاً خلال الفترة</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-100 dark:bg-slate-800">
                  <tr>
                    <th className="p-2.5">القطعة</th>
                    <th className="p-2.5">الكمية المباعة</th>
                    <th className="p-2.5">الإيرادات</th>
                    <th className="p-2.5">صافي الربح</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.topParts.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-6 text-center text-slate-400">
                        لا توجد مبيعات في هذه الفترة
                      </td>
                    </tr>
                  ) : (
                    data.topParts.map((tp) => (
                      <tr key={tp.part_name}>
                        <td className="p-2.5 font-bold">{tp.part_name}</td>
                        <td className="p-2.5 font-mono-num">{tp.qty_sold}</td>
                        <td className="p-2.5 font-mono-num font-bold text-amber-600">{fmt(tp.revenue)}</td>
                        <td className="p-2.5 font-mono-num font-bold text-emerald-600">{fmt(tp.profit)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
