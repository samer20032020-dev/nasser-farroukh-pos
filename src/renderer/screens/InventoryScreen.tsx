import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Car,
  Edit3,
  Package,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CAR_MAKES, PART_CATEGORIES, PART_CONDITIONS, PART_UNITS } from '../../shared/constants';
import { getPosApi } from '../../shared/ipcClient';
import { formatMoney } from '../../shared/formatters';
import { Part, PartCondition } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useConfirmStore } from '../store/useConfirmStore';
import { useToastStore } from '../store/useToastStore';
import { useEscapeStack } from '../hooks/useEscapeStack';
import { buildBarcodeLabelHtml } from '../utils/printTemplates';

const EMPTY_FORM = {
  id: undefined as number | undefined,
  barcode: '',
  sku: '',
  oem_number: '',
  name: '',
  brand: '',
  category: PART_CATEGORIES[0] as string,
  car_make: CAR_MAKES[0] as string,
  car_model: '',
  year_range: '',
  condition: 'aftermarket' as PartCondition,
  unit: PART_UNITS[0] as string,
  shelf_location: '',
  cost_price: 0,
  retail_price: 0,
  wholesale_price: 0,
  quantity: 0,
  min_stock: 2,
  is_unlimited: false,
  notes: '',
};

export const InventoryScreen: React.FC = () => {
  const { settings, currentUser, refreshLowStock } = useAppStore();
  const { confirm } = useConfirmStore();
  const { showToast } = useToastStore();

  const [parts, setParts] = useState<Part[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('الكل');
  const [carMakeFilter, setCarMakeFilter] = useState('الكل');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [printPart, setPrintPart] = useState<Part | null>(null);
  const [printCopies, setPrintCopies] = useState(1);

  useEscapeStack('inventory-part-modal', modalOpen, () => setModalOpen(false));
  useEscapeStack('inventory-barcode-modal', printPart !== null, () => setPrintPart(null));

  const canViewCost = currentUser?.permissions.view_cost_profit ?? false;
  const canDelete = currentUser?.permissions.delete_records ?? false;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 180);
    return () => clearTimeout(t);
  }, [search]);

  const loadParts = useCallback(async () => {
    const data = await getPosApi().invoke<Part[]>('parts:list', {
      search: debouncedSearch,
      category: categoryFilter,
      carMake: carMakeFilter,
      lowStockOnly,
    });
    setParts(data);
  }, [debouncedSearch, categoryFilter, carMakeFilter, lowStockOnly]);

  useEffect(() => {
    void loadParts();
  }, [loadParts]);

  const fmt = (n: number) => formatMoney(n, settings.currency, settings.decimals, true);

  const openAddModal = () => {
    setForm({ ...EMPTY_FORM });
    setModalOpen(true);
  };

  const openEditModal = (part: Part) => {
    setForm({
      id: part.id,
      barcode: part.barcode,
      sku: part.sku,
      oem_number: part.oem_number,
      name: part.name,
      brand: part.brand,
      category: part.category,
      car_make: part.car_make,
      car_model: part.car_model,
      year_range: part.year_range,
      condition: part.condition,
      unit: part.unit,
      shelf_location: part.shelf_location,
      cost_price: part.cost_price,
      retail_price: part.retail_price,
      wholesale_price: part.wholesale_price,
      quantity: part.quantity,
      min_stock: part.min_stock,
      is_unlimited: Boolean(part.is_unlimited),
      notes: part.notes,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setSaving(true);
    try {
      await getPosApi().invoke('parts:save', form, currentUser.name);
      await Promise.all([loadParts(), refreshLowStock()]);
      showToast(form.id ? 'تم تحديث بيانات القطعة بنجاح' : 'تمت إضافة القطعة للمخزون', 'success');
      setModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل الحفظ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (part: Part) => {
    if (!currentUser) return;
    const ok = await confirm({
      title: 'حذف قطعة من المخزون',
      message: `هل تريد حذف/أرشفة القطعة "${part.name}"؟`,
      confirmText: 'حذف',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await getPosApi().invoke('parts:delete', part.id, currentUser.name);
      await Promise.all([loadParts(), refreshLowStock()]);
      showToast('تمت أرشفة القطعة بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الحذف', 'error');
    }
  };

  const handleAdjustStock = async (part: Part, delta: number) => {
    if (!currentUser) return;
    try {
      await getPosApi().invoke('parts:adjust-stock', part.id, delta, 'تعديل سريع من المخزون', currentUser.name);
      await Promise.all([loadParts(), refreshLowStock()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تعديل الرصيد', 'error');
    }
  };

  const handlePrintBarcode = async () => {
    if (!printPart) return;
    try {
      const html = buildBarcodeLabelHtml(printPart, settings, printCopies);
      const res = await getPosApi().invoke<{ printed?: boolean; canceled?: boolean } | void>('print:html', html);
      if (res && res.canceled) {
        showToast('تم إلغاء الطباعة', 'info');
      } else {
        showToast('تم إرسال ملصق الباركود للطباعة', 'success');
        setPrintPart(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشلت طباعة الملصق', 'error');
    }
  };

  const conditionLabel = (c: PartCondition) =>
    PART_CONDITIONS.find((x) => x.value === c)?.label ?? c;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-5 h-5 text-amber-500" />
            مخزون قطع غيار السيارات
          </h1>
          <p className="text-xs text-slate-500">
            إدارة القطع بأرقام OEM، الموديلات المتوافقة، مواقع الرفوف، وأسعار المفرق والجملة
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          إضافة قطعة جديدة
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث بالاسم، الباركود، OEM، السيارة، الموديل، أو الرف..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
        >
          <option value="الكل">كل التصنيفات</option>
          {PART_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={carMakeFilter}
          onChange={(e) => setCarMakeFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
        >
          <option value="الكل">كل السيارات</option>
          {CAR_MAKES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
            className="accent-amber-500"
          />
          <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
          <span>النواقص فقط</span>
        </label>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <tr>
                <th className="p-3">القطعة / الباركود</th>
                <th className="p-3">OEM / الشركة</th>
                <th className="p-3">السيارة المتوافقة</th>
                <th className="p-3">الحالة / الرف</th>
                {canViewCost && <th className="p-3">التكلفة</th>}
                <th className="p-3">المفرق</th>
                <th className="p-3">الجملة</th>
                <th className="p-3 text-center">الرصيد</th>
                <th className="p-3 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {parts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
                    لا توجد قطع مسجلة مطابقة للبحث
                  </td>
                </tr>
              ) : (
                parts.map((part) => {
                  const isLow = !part.is_unlimited && part.quantity <= Math.max(part.min_stock, 2);
                  return (
                    <tr key={part.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3">
                        <div className="font-bold text-slate-900 dark:text-white">{part.name}</div>
                        <div className="text-[11px] font-mono-num text-slate-400 flex items-center gap-1 mt-0.5">
                          <Barcode className="w-3 h-3" />
                          {part.barcode}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
                          {part.oem_number || '—'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {part.brand || part.category}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1 font-semibold">
                          <Car className="w-3.5 h-3.5 text-slate-400" />
                          <span>{part.car_make}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {[part.car_model, part.year_range].filter(Boolean).join(' • ') || '—'}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                          {conditionLabel(part.condition)}
                        </span>
                        {part.shelf_location && (
                          <div className="text-[11px] font-mono-num text-slate-400 mt-1">
                            رف: {part.shelf_location}
                          </div>
                        )}
                      </td>
                      {canViewCost && <td className="p-3 font-mono-num">{fmt(part.cost_price)}</td>}
                      <td className="p-3 font-mono-num font-bold text-amber-600 dark:text-amber-400">
                        {fmt(part.retail_price)}
                      </td>
                      <td className="p-3 font-mono-num text-blue-600 dark:text-blue-400">
                        {fmt(part.wholesale_price)}
                      </td>
                      <td className="p-3 text-center">
                        {part.is_unlimited ? (
                          <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 font-bold">
                            خدمة مفتوحة
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleAdjustStock(part, -1)}
                              className="w-5 h-5 rounded bg-slate-200 dark:bg-slate-700 font-bold"
                            >
                              -
                            </button>
                            <span
                              className={`min-w-[44px] px-2 py-0.5 rounded-lg font-mono-num font-bold ${
                                part.quantity <= 0
                                  ? 'bg-rose-100 text-rose-700'
                                  : isLow
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              }`}
                            >
                              {part.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleAdjustStock(part, 1)}
                              className="w-5 h-5 rounded bg-slate-200 dark:bg-slate-700 font-bold"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPrintPart(part);
                              setPrintCopies(1);
                            }}
                            title="طباعة ملصق باركود"
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(part)}
                            title="تعديل"
                            className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => void handleDelete(part)}
                              title="حذف"
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Part Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-base">
                {form.id ? 'تعديل بيانات القطعة' : 'إضافة قطعة غيار جديدة'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block font-bold mb-1">اسم القطعة *</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="مثال: طقم بريك أمامي كامري أصلي"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الباركود (اختياري للتوليد التلقائي)</label>
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    placeholder="يُولد تلقائياً إن تُرك فارغاً"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">رقم القطعة OEM</label>
                  <input
                    type="text"
                    value={form.oem_number}
                    onChange={(e) => setForm({ ...form, oem_number: e.target.value })}
                    placeholder="04465-33471"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الشركة المصنعة (Brand)</label>
                  <input
                    type="text"
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    placeholder="Toyota / Bosch / Denso / NGK"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">التصنيف</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {PART_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold mb-1">السيارة المتوافقة</label>
                  <select
                    value={form.car_make}
                    onChange={(e) => setForm({ ...form, car_make: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {CAR_MAKES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">الموديل</label>
                  <input
                    type="text"
                    value={form.car_model}
                    onChange={(e) => setForm({ ...form, car_model: e.target.value })}
                    placeholder="كامري / سوناتا / C200"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">سنوات الصنع</label>
                  <input
                    type="text"
                    value={form.year_range}
                    onChange={(e) => setForm({ ...form, year_range: e.target.value })}
                    placeholder="2018-2024"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الحالة / الجودة</label>
                  <select
                    value={form.condition}
                    onChange={(e) => setForm({ ...form, condition: e.target.value as PartCondition })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {PART_CONDITIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold mb-1">سعر التكلفة</label>
                  <input
                    type="number"
                    step="any"
                    value={form.cost_price}
                    onChange={(e) => setForm({ ...form, cost_price: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">سعر البيع (مفرق) *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={form.retail_price}
                    onChange={(e) => setForm({ ...form, retail_price: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">سعر الجملة (للورش)</label>
                  <input
                    type="number"
                    step="any"
                    value={form.wholesale_price}
                    onChange={(e) => setForm({ ...form, wholesale_price: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">موقع الرف / المستودع</label>
                  <input
                    type="text"
                    value={form.shelf_location}
                    onChange={(e) => setForm({ ...form, shelf_location: e.target.value })}
                    placeholder="A-14"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block font-bold mb-1">الوحدة</label>
                  <select
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {PART_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                {!form.is_unlimited && (
                  <>
                    <div>
                      <label className="block font-bold mb-1">الكمية الحالية</label>
                      <input
                        type="number"
                        step="any"
                        value={form.quantity}
                        onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) || 0 })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">حد تنبيه النواقص</label>
                      <input
                        type="number"
                        step="any"
                        value={form.min_stock}
                        onChange={(e) => setForm({ ...form, min_stock: Number(e.target.value) || 2 })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
                      />
                    </div>
                  </>
                )}
                <label className="flex items-center gap-2 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_unlimited}
                    onChange={(e) => setForm({ ...form, is_unlimited: e.target.checked })}
                    className="accent-amber-500"
                  />
                  <span className="font-bold">خدمة مفتوحة (بدون خصم كمية)</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ القطعة'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Barcode Print Modal */}
      {printPart && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm">طباعة ملصق باركود</h3>
              <button type="button" onClick={() => setPrintPart(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div className="font-bold text-slate-900 dark:text-white">{printPart.name}</div>
              <div className="font-mono-num">الباركود: {printPart.barcode}</div>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">عدد الملصقات</label>
              <input
                type="number"
                min={1}
                max={100}
                value={printCopies}
                onChange={(e) => setPrintCopies(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPrintPart(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void handlePrintBarcode()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                طباعة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
