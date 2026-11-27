import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, Edit3, Plus, Receipt, Truck, X } from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { formatTableDateTime } from '../../shared/dateUtils';
import { formatMoney } from '../../shared/formatters';
import { Supplier, SupplierInvoice } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { useEscapeStack } from '../hooks/useEscapeStack';

export const SuppliersScreen: React.FC = () => {
  const { settings, currentUser } = useAppStore();
  const { showToast } = useToastStore();

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | undefined>(undefined);

  const [supModalOpen, setSupModalOpen] = useState(false);
  const [supForm, setSupForm] = useState({
    id: undefined as number | undefined,
    name: '',
    phone: '',
    company: '',
    address: '',
    notes: '',
  });

  const [txModalSupplier, setTxModalSupplier] = useState<Supplier | null>(null);
  const [txType, setTxType] = useState<'purchase' | 'payment' | 'return'>('purchase');
  const [txRef, setTxRef] = useState('');
  const [txTotal, setTxTotal] = useState('');
  const [txPaid, setTxPaid] = useState('');
  const [txMethod, setTxMethod] = useState<'cash' | 'card' | 'cliq' | 'credit'>('cash');
  const [txNotes, setTxNotes] = useState('');

  useEscapeStack('supplier-form-modal', supModalOpen, () => setSupModalOpen(false));
  useEscapeStack('supplier-tx-modal', txModalSupplier !== null, () => setTxModalSupplier(null));

  const loadData = useCallback(async () => {
    const api = getPosApi();
    const [sList, invList] = await Promise.all([
      api.invoke<Supplier[]>('suppliers:list'),
      api.invoke<SupplierInvoice[]>('suppliers:invoices', selectedSupplierId),
    ]);
    setSuppliers(sList);
    setInvoices(invList);
  }, [selectedSupplierId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const fmt = (n: number) => formatMoney(n, settings.currency, settings.decimals, true);

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    try {
      await getPosApi().invoke('suppliers:save', supForm, currentUser.name);
      await loadData();
      showToast('تم حفظ بيانات المورد بنجاح', 'success');
      setSupModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل الحفظ', 'error');
    }
  };

  const handleSaveTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txModalSupplier || !currentUser) return;
    try {
      const total = Number(txTotal) || 0;
      const paid = txType === 'payment' ? total : Number(txPaid) || 0;
      await getPosApi().invoke('suppliers:transaction', {
        supplierId: txModalSupplier.id,
        referenceNumber: txRef,
        entryType: txType,
        totalAmount: total,
        paidAmount: paid,
        paymentMethod: txMethod,
        notes: txNotes,
        userName: currentUser.name,
      });
      await loadData();
      showToast('تم تسجيل حركة المورد بنجاح', 'success');
      setTxModalSupplier(null);
      setTxTotal('');
      setTxPaid('');
      setTxRef('');
      setTxNotes('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر التسجيل', 'error');
    }
  };

  const totalPayables = suppliers.reduce((s, x) => s + Math.max(0, x.balance), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold flex items-center gap-2">
            <Truck className="w-5 h-5 text-amber-500" />
            الموردين وشركات قطع الغيار
          </h1>
          <p className="text-xs text-slate-500">
            إجمالي المستحق للموردين:{' '}
            <span className="font-mono-num font-bold text-rose-600">{fmt(totalPayables)}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setSupForm({ id: undefined, name: '', phone: '', company: '', address: '', notes: '' });
            setSupModalOpen(true);
          }}
          className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          إضافة مورد
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-bold text-xs flex justify-between">
            <span>قائمة الموردين ({suppliers.length})</span>
            {selectedSupplierId && (
              <button
                type="button"
                onClick={() => setSelectedSupplierId(undefined)}
                className="text-amber-600 hover:underline"
              >
                عرض الكل
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
            {suppliers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">لا يوجد موردون مسجلون</div>
            ) : (
              suppliers.map((s) => (
                <div
                  key={s.id}
                  onClick={() => setSelectedSupplierId(s.id)}
                  className={`p-3.5 cursor-pointer transition flex items-center justify-between gap-2 ${
                    selectedSupplierId === s.id
                      ? 'bg-amber-50 dark:bg-amber-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div>
                    <div className="font-bold text-xs">{s.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {[s.company, s.phone].filter(Boolean).join(' • ') || '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-xs font-extrabold text-rose-600">
                      {fmt(s.balance)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTxModalSupplier(s);
                        setTxType('purchase');
                      }}
                      title="تسجيل فاتورة / دفعة"
                      className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSupForm({
                          id: s.id,
                          name: s.name,
                          phone: s.phone,
                          company: s.company,
                          address: s.address,
                          notes: s.notes,
                        });
                        setSupModalOpen(true);
                      }}
                      className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-bold text-xs flex items-center gap-2">
            <Receipt className="w-4 h-4 text-amber-500" />
            <span>سجل فواتير ودفعات الموردين</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-100 dark:bg-slate-800">
                <tr>
                  <th className="p-2.5">التاريخ</th>
                  <th className="p-2.5">المورد</th>
                  <th className="p-2.5">النوع</th>
                  <th className="p-2.5">المرجع</th>
                  <th className="p-2.5">الإجمالي</th>
                  <th className="p-2.5">المدفوع</th>
                  <th className="p-2.5">المتبقي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      لا توجد حركات مسجلة
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="p-2.5 font-mono-num">{formatTableDateTime(inv.created_at)}</td>
                      <td className="p-2.5 font-bold">{inv.supplier_name}</td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            inv.entry_type === 'purchase'
                              ? 'bg-blue-50 text-blue-700'
                              : inv.entry_type === 'payment'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {inv.entry_type === 'purchase'
                            ? 'فاتورة شراء'
                            : inv.entry_type === 'payment'
                              ? 'سداد دفعة'
                              : 'مرتجع'}
                        </span>
                      </td>
                      <td className="p-2.5 font-mono-num">{inv.reference_number || '—'}</td>
                      <td className="p-2.5 font-mono-num">{fmt(inv.total_amount)}</td>
                      <td className="p-2.5 font-mono-num text-emerald-600">{fmt(inv.paid_amount)}</td>
                      <td className="p-2.5 font-mono-num text-rose-600">{fmt(inv.remaining_amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Add/Edit Supplier Modal */}
      {supModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">{supForm.id ? 'تعديل المورد' : 'إضافة مورد جديد'}</h3>
              <button type="button" onClick={() => setSupModalOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSupplier} className="space-y-3">
              <div>
                <label className="block font-bold mb-1">اسم المورد *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={supForm.name}
                  onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">الشركة</label>
                  <input
                    type="text"
                    value={supForm.company}
                    onChange={(e) => setSupForm({ ...supForm, company: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الهاتف</label>
                  <input
                    type="text"
                    value={supForm.phone}
                    onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSupModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-500 text-slate-950 font-extrabold"
                >
                  حفظ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Transaction Modal */}
      {txModalSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">حركة مالية — {txModalSupplier.name}</h3>
              <button type="button" onClick={() => setTxModalSupplier(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTx} className="space-y-3">
              <div>
                <label className="block font-bold mb-1">نوع الحركة</label>
                <select
                  value={txType}
                  onChange={(e) => setTxType(e.target.value as 'purchase' | 'payment' | 'return')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="purchase">فاتورة شراء بضاعة</option>
                  <option value="payment">سداد دفعة من الرصيد</option>
                  <option value="return">مرتجع بضاعة للمورد</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">رقم الفاتورة / المرجع</label>
                  <input
                    type="text"
                    value={txRef}
                    onChange={(e) => setTxRef(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">المبلغ الإجمالي *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={txTotal}
                    onChange={(e) => setTxTotal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
              </div>
              {txType === 'purchase' && (
                <div>
                  <label className="block font-bold mb-1">المبلغ المدفوع نقداً/بنكياً الآن</label>
                  <input
                    type="number"
                    step="any"
                    value={txPaid}
                    onChange={(e) => setTxPaid(e.target.value)}
                    placeholder="0 للشراء الآجل بالكامل"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
              )}
              <div>
                <label className="block font-bold mb-1">طريقة الدفع</label>
                <select
                  value={txMethod}
                  onChange={(e) => setTxMethod(e.target.value as 'cash' | 'card' | 'cliq' | 'credit')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="cash">نقدي</option>
                  <option value="card">تحويل / بطاقة</option>
                  <option value="cliq">CliQ</option>
                  <option value="credit">آجل على الحساب</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTxModalSupplier(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold"
                >
                  تسجيل
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
