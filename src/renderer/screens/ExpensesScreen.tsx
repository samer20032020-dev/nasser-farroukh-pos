import React, { useCallback, useEffect, useState } from 'react';
import { PackageX, Plus, Receipt, Trash2 } from 'lucide-react';
import { EXPENSE_CATEGORIES } from '../../shared/constants';
import { getPosApi } from '../../shared/ipcClient';
import { formatTableDateTime } from '../../shared/dateUtils';
import { formatMoney } from '../../shared/formatters';
import { DamagedItem, Expense, Part, Supplier } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useConfirmStore } from '../store/useConfirmStore';
import { useToastStore } from '../store/useToastStore';
import { DecimalInput } from '../components/DecimalInput';

export const ExpensesScreen: React.FC = () => {
  const { settings, currentUser, refreshLowStock } = useAppStore();
  const { confirm } = useConfirmStore();
  const { showToast } = useToastStore();

  const [subTab, setSubTab] = useState<'expenses' | 'damaged'>('expenses');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [damaged, setDamaged] = useState<DamagedItem[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  // Expense form
  const [expCategory, setExpCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<'cash' | 'card' | 'cliq'>('cash');
  const [deductFromDrawer, setDeductFromDrawer] = useState(true);

  // Damaged form
  const [dmgPartId, setDmgPartId] = useState<string>('');
  const [dmgQty, setDmgQty] = useState('1');
  const [dmgAction, setDmgAction] = useState<'write_off' | 'return_to_supplier'>('write_off');
  const [dmgSupplierId, setDmgSupplierId] = useState<string>('');
  const [dmgReason, setDmgReason] = useState('');

  const loadData = useCallback(async () => {
    const api = getPosApi();
    const [eList, dList, pList, sList] = await Promise.all([
      api.invoke<Expense[]>('expenses:list'),
      api.invoke<DamagedItem[]>('damaged:list'),
      api.invoke<Part[]>('parts:list', {}),
      api.invoke<Supplier[]>('suppliers:list'),
    ]);
    setExpenses(eList);
    setDamaged(dList);
    setParts(pList.filter((p) => !p.is_unlimited));
    setSuppliers(sList);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const fmt = (n: number) => formatMoney(n, settings.currency, settings.decimals, true);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    try {
      await getPosApi().invoke('expenses:create', {
        category: expCategory,
        description: expDesc || expCategory,
        amount: Number(expAmount) || 0,
        paymentMethod: expMethod,
        deductFromDrawer,
        userName: currentUser.name,
      });
      setExpDesc('');
      setExpAmount('');
      await loadData();
      showToast('تم تسجيل المصروف بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل المصروف', 'error');
    }
  };

  const handleDeleteExpense = async (exp: Expense) => {
    if (!currentUser) return;
    const ok = await confirm({
      title: 'حذف مصروف',
      message: `هل تريد حذف المصروف "${exp.description}" بمبلغ ${fmt(exp.amount)}؟`,
      confirmText: 'حذف',
      variant: 'danger',
    });
    if (!ok) return;
    await getPosApi().invoke('expenses:delete', exp.id, currentUser.name);
    await loadData();
    showToast('تم حذف المصروف', 'success');
  };

  const handleCreateDamaged = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !dmgPartId) return;
    try {
      await getPosApi().invoke('damaged:create', {
        partId: Number(dmgPartId),
        quantity: Number(dmgQty) || 1,
        actionType: dmgAction,
        supplierId: dmgAction === 'return_to_supplier' && dmgSupplierId ? Number(dmgSupplierId) : null,
        reason: dmgReason || 'قطعة تالفة / معطوبة',
        userName: currentUser.name,
      });
      setDmgQty('1');
      setDmgReason('');
      await Promise.all([loadData(), refreshLowStock()]);
      showToast('تم تسجيل التالف وتحديث المخزون بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل التالف', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-extrabold flex items-center gap-2">
          <Receipt className="w-5 h-5 text-amber-500" />
          المصاريف اليومية وتوالف القطع
        </h1>
        <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden text-xs font-bold">
          <button
            type="button"
            onClick={() => setSubTab('expenses')}
            className={`px-4 py-2 ${
              subTab === 'expenses'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-white dark:bg-slate-900 text-slate-600'
            }`}
          >
            المصاريف اليومية
          </button>
          <button
            type="button"
            onClick={() => setSubTab('damaged')}
            className={`px-4 py-2 ${
              subTab === 'damaged'
                ? 'bg-rose-600 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-600'
            }`}
          >
            التوالف والمرتجعات للمورد
          </button>
        </div>
      </div>

      {subTab === 'expenses' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleCreateExpense}
            className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs h-fit"
          >
            <h3 className="font-bold text-sm">تسجيل مصروف جديد</h3>
            <div>
              <label className="block font-bold mb-1">التصنيف</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">البيان / الوصف *</label>
              <input
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="مثال: فاتورة كهرباء / توصيل طلبية..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold mb-1">المبلغ *</label>
                <DecimalInput
                  allowEmpty
                  required
                  minValue={0.01}
                  value={expAmount}
                  onChangeText={setExpAmount}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">طريقة الدفع</label>
                <select
                  value={expMethod}
                  onChange={(e) => setExpMethod(e.target.value as 'cash' | 'card' | 'cliq')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="cash">نقدي</option>
                  <option value="card">بطاقة</option>
                  <option value="cliq">CliQ</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={deductFromDrawer}
                onChange={(e) => setDeductFromDrawer(e.target.checked)}
                className="accent-amber-500"
              />
              <span>خصم المصروف من كاش الدرج عند الجرد</span>
            </label>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              إضافة المصروف
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-100 dark:bg-slate-800">
                <tr>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">التصنيف</th>
                  <th className="p-3">الوصف</th>
                  <th className="p-3">المبلغ</th>
                  <th className="p-3">الدرج</th>
                  <th className="p-3">الموظف</th>
                  <th className="p-3 text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      لا توجد مصاريف مسجلة
                    </td>
                  </tr>
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id}>
                      <td className="p-3 font-mono-num">{formatTableDateTime(exp.created_at)}</td>
                      <td className="p-3 font-semibold">{exp.category}</td>
                      <td className="p-3">{exp.description}</td>
                      <td className="p-3 font-mono-num font-bold text-rose-600">{fmt(exp.amount)}</td>
                      <td className="p-3">{exp.deduct_from_drawer ? 'يُخصم' : 'خارجي'}</td>
                      <td className="p-3">{exp.user_name}</td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => void handleDeleteExpense(exp)}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleCreateDamaged}
            className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs h-fit"
          >
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <PackageX className="w-4 h-4 text-rose-500" />
              تسجيل قطعة تالفة / مرتجع تالف
            </h3>
            <div>
              <label className="block font-bold mb-1">القطعة من المخزون *</label>
              <select
                required
                value={dmgPartId}
                onChange={(e) => setDmgPartId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">اختر قطعة...</option>
                {parts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (متوفر: {p.quantity})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold mb-1">الكمية *</label>
                <DecimalInput
                  allowEmpty
                  required
                  minValue={0.01}
                  defaultEmptyValue={1}
                  value={dmgQty}
                  onChangeText={setDmgQty}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">الإجراء</label>
                <select
                  value={dmgAction}
                  onChange={(e) => setDmgAction(e.target.value as 'write_off' | 'return_to_supplier')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="write_off">شطب خسارة على المحل</option>
                  <option value="return_to_supplier">إرجاع للمورد</option>
                </select>
              </div>
            </div>
            {dmgAction === 'return_to_supplier' && (
              <div>
                <label className="block font-bold mb-1">المورد المستلم</label>
                <select
                  value={dmgSupplierId}
                  onChange={(e) => setDmgSupplierId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="">اختر مورد...</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-bold mb-1">السبب *</label>
              <input
                type="text"
                required
                value={dmgReason}
                onChange={(e) => setDmgReason(e.target.value)}
                placeholder="مثال: كسر أثناء الشحن / عطل مصنعي"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              تسجيل التالف وخصم المخزون
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-100 dark:bg-slate-800">
                <tr>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">القطعة</th>
                  <th className="p-3">الكمية</th>
                  <th className="p-3">الخسارة</th>
                  <th className="p-3">الإجراء</th>
                  <th className="p-3">السبب</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {damaged.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400">
                      لا توجد توالف مسجلة
                    </td>
                  </tr>
                ) : (
                  damaged.map((d) => (
                    <tr key={d.id}>
                      <td className="p-3 font-mono-num">{formatTableDateTime(d.created_at)}</td>
                      <td className="p-3 font-bold">{d.part_name}</td>
                      <td className="p-3 font-mono-num">{d.quantity}</td>
                      <td className="p-3 font-mono-num font-bold text-rose-600">{fmt(d.total_loss)}</td>
                      <td className="p-3">
                        {d.action_type === 'write_off'
                          ? 'شطب خسارة'
                          : `إرجاع للمورد (${d.supplier_name || '—'})`}
                      </td>
                      <td className="p-3 text-slate-500">{d.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
