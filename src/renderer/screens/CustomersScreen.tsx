import React, { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  Building2,
  Edit3,
  FileText,
  Plus,
  Printer,
  Search,
  User,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { getPosApi } from '../../shared/ipcClient';
import { formatTableDateTime } from '../../shared/dateUtils';
import { formatMoney } from '../../shared/formatters';
import { Customer, CustomerDebtPayment, CustomerType, Invoice } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { useEscapeStack } from '../hooks/useEscapeStack';
import { buildDebtReceiptHtml } from '../utils/printTemplates';

const EMPTY_CUSTOMER = {
  id: undefined as number | undefined,
  name: '',
  phone: '',
  customer_type: 'retail' as CustomerType,
  car_info: '',
  address: '',
  credit_limit: 0,
  notes: '',
};

export const CustomersScreen: React.FC = () => {
  const { settings, currentUser } = useAppStore();
  const { showToast } = useToastStore();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_CUSTOMER);

  const [statementData, setStatementData] = useState<{
    customer: Customer;
    invoices: Invoice[];
    payments: CustomerDebtPayment[];
  } | null>(null);

  const [payModalCustomer, setPayModalCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'card' | 'cliq'>('cash');
  const [payNotes, setPayNotes] = useState('');

  useEscapeStack('customer-form-modal', modalOpen, () => setModalOpen(false));
  useEscapeStack('customer-statement-modal', statementData !== null, () => setStatementData(null));
  useEscapeStack('customer-pay-modal', payModalCustomer !== null, () => setPayModalCustomer(null));

  const loadCustomers = useCallback(async () => {
    const data = await getPosApi().invoke<Customer[]>('customers:list', search);
    setCustomers(data);
  }, [search]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const fmt = (n: number) => formatMoney(n, settings.currency, settings.decimals, true);

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    try {
      await getPosApi().invoke('customers:save', form, currentUser.name);
      await loadCustomers();
      showToast(form.id ? 'تم تحديث بيانات العميل' : 'تمت إضافة العميل بنجاح', 'success');
      setModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الحفظ', 'error');
    }
  };

  const openStatement = async (customerId: number) => {
    try {
      const data = await getPosApi().invoke<{
        customer: Customer;
        invoices: Invoice[];
        payments: CustomerDebtPayment[];
      }>('customers:statement', customerId);
      setStatementData(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر جلب كشف الحساب', 'error');
    }
  };

  const handlePayDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalCustomer || !currentUser) return;
    try {
      const receipt = await getPosApi().invoke<CustomerDebtPayment>('customers:pay-debt', {
        customerId: payModalCustomer.id,
        amount: Number(payAmount) || 0,
        paymentMethod: payMethod,
        notes: payNotes || 'سند قبض ذمم',
        userId: currentUser.id,
        userName: currentUser.name,
      });

      const updatedCustList = await getPosApi().invoke<Customer[]>('customers:list', search);
      setCustomers(updatedCustList);
      const updatedCustomer =
        updatedCustList.find((c) => c.id === payModalCustomer.id) || payModalCustomer;

      showToast(`تم تسجيل سند القبض ${receipt.receipt_number} بنجاح`, 'success');
      await getPosApi()
        .invoke('print:html', buildDebtReceiptHtml(receipt, updatedCustomer, settings))
        .catch(() => {});

      setPayModalCustomer(null);
      setPayAmount('');
      setPayNotes('');
      if (statementData && statementData.customer.id === payModalCustomer.id) {
        void openStatement(payModalCustomer.id);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل تسجيل السداد', 'error');
    }
  };

  const totalDebt = customers.reduce((s, c) => s + Math.max(0, c.balance), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold flex items-center gap-2">
            <Users className="w-5 h-5 text-amber-500" />
            العملاء والورش والذمم المالية
          </h1>
          <p className="text-xs text-slate-500">
            إجمالي الذمم المستحقة للمحل:{' '}
            <span className="font-mono-num font-bold text-rose-600 dark:text-rose-400">
              {fmt(totalDebt)}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm({ ...EMPTY_CUSTOMER });
            setModalOpen(true);
          }}
          className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          إضافة عميل / ورشة
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث باسم العميل، الهاتف، أو السيارة..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <tr>
                <th className="p-3">الاسم</th>
                <th className="p-3">الفئة</th>
                <th className="p-3">الهاتف</th>
                <th className="p-3">السيارة / الملاحظات</th>
                <th className="p-3">الرصيد (الذمة)</th>
                <th className="p-3 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    لا يوجد عملاء مسجلون بعد
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-3 font-bold text-slate-900 dark:text-white">{c.name}</td>
                    <td className="p-3">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                        {c.customer_type === 'workshop' ? (
                          <>
                            <Wrench className="w-3 h-3 text-amber-500" /> ورشة / ميكانيكي
                          </>
                        ) : c.customer_type === 'company' ? (
                          <>
                            <Building2 className="w-3 h-3 text-blue-500" /> شركة
                          </>
                        ) : (
                          <>
                            <User className="w-3 h-3 text-slate-500" /> فرد
                          </>
                        )}
                      </span>
                    </td>
                    <td className="p-3 font-mono-num">{c.phone || '—'}</td>
                    <td className="p-3 text-slate-500">{c.car_info || c.address || '—'}</td>
                    <td className="p-3 font-mono-num font-extrabold">
                      <span
                        className={
                          c.balance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'
                        }
                      >
                        {fmt(c.balance)}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openStatement(c.id)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          كشف حساب
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPayModalCustomer(c);
                            setPayAmount(c.balance > 0 ? String(c.balance) : '');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                        >
                          <Banknote className="w-3.5 h-3.5" />
                          سند قبض
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setForm({
                              id: c.id,
                              name: c.name,
                              phone: c.phone,
                              customer_type: c.customer_type,
                              car_info: c.car_info,
                              address: c.address,
                              credit_limit: c.credit_limit,
                              notes: c.notes,
                            });
                            setModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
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

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-sm">{form.id ? 'تعديل العميل' : 'إضافة عميل / ورشة جديدة'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">الاسم *</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">النوع</label>
                  <select
                    value={form.customer_type}
                    onChange={(e) => setForm({ ...form, customer_type: e.target.value as CustomerType })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="retail">عميل فرد</option>
                    <option value="workshop">ورشة / ميكانيكي</option>
                    <option value="company">شركة / أسطول</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">رقم الهاتف</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">السيارة / التخصص</label>
                  <input
                    type="text"
                    value={form.car_info}
                    onChange={(e) => setForm({ ...form, car_info: e.target.value })}
                    placeholder="مثال: كيا سيراتو 2019 أو كراج أبو أحمد"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">العنوان</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">سقف الذمة</label>
                  <input
                    type="number"
                    step="any"
                    value={form.credit_limit}
                    onChange={(e) => setForm({ ...form, credit_limit: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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

      {/* Debt Payment Modal */}
      {payModalCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">سند قبض ذمم — {payModalCustomer.name}</h3>
              <button type="button" onClick={() => setPayModalCustomer(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs flex justify-between">
              <span>الرصيد المستحق حالياً:</span>
              <span className="font-mono-num font-bold text-rose-600">
                {fmt(payModalCustomer.balance)}
              </span>
            </div>
            <form onSubmit={handlePayDebt} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">المبلغ المقبوض</label>
                <input
                  type="number"
                  step="any"
                  required
                  autoFocus
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num text-base font-bold"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">طريقة الدفع</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as 'cash' | 'card' | 'cliq')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="cash">نقدي (يُضاف لصندوق اليوم)</option>
                  <option value="card">بطاقة بنكية</option>
                  <option value="cliq">CliQ</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">ملاحظات</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="دفعة من الحساب..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayModalCustomer(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  قبض وطباعة السند
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Statement Modal */}
      {statementData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="font-bold text-base">كشف حساب: {statementData.customer.name}</h3>
                <p className="text-xs text-slate-500">
                  الرصيد المتبقي:{' '}
                  <span className="font-mono-num font-bold text-rose-600">
                    {fmt(statementData.customer.balance)}
                  </span>
                </p>
              </div>
              <button type="button" onClick={() => setStatementData(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <h4 className="font-bold mb-2">الفواتير ({statementData.invoices.length})</h4>
                <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                  <table className="w-full text-right">
                    <thead className="bg-slate-100 dark:bg-slate-800">
                      <tr>
                        <th className="p-2">الفاتورة</th>
                        <th className="p-2">التاريخ</th>
                        <th className="p-2">الإجمالي</th>
                        <th className="p-2">ذمة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {statementData.invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="p-2 font-mono-num font-bold">{inv.invoice_number}</td>
                          <td className="p-2 font-mono-num">{formatTableDateTime(inv.created_at)}</td>
                          <td className="p-2 font-mono-num">{fmt(inv.total_amount)}</td>
                          <td className="p-2 font-mono-num text-rose-600">{fmt(inv.credit_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="font-bold mb-2">سندات القبض ({statementData.payments.length})</h4>
                <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                  <table className="w-full text-right">
                    <thead className="bg-slate-100 dark:bg-slate-800">
                      <tr>
                        <th className="p-2">السند</th>
                        <th className="p-2">التاريخ</th>
                        <th className="p-2">المبلغ</th>
                        <th className="p-2">الطريقة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {statementData.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="p-2 font-mono-num font-bold">{p.receipt_number}</td>
                          <td className="p-2 font-mono-num">{formatTableDateTime(p.created_at)}</td>
                          <td className="p-2 font-mono-num text-emerald-600 font-bold">
                            {fmt(p.amount)}
                          </td>
                          <td className="p-2">{p.payment_method}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
