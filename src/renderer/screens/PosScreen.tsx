import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Car,
  CheckCircle2,
  CreditCard,
  History,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { PART_CATEGORIES } from '../../shared/constants';
import { formatTableDateTime } from '../../shared/dateUtils';
import { getPosApi } from '../../shared/ipcClient';
import { formatMoney, normalizePhoneForWhatsApp, roundCurrency } from '../../shared/formatters';
import {
  Customer,
  CustomerPurchasedPart,
  InvoiceWithItems,
  Part,
  PaymentMethod,
} from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { useEscapeStack } from '../hooks/useEscapeStack';
import { buildThermalInvoiceHtml } from '../utils/printTemplates';

interface CartItem {
  key: string;
  partId: number | null;
  partName: string;
  barcode: string;
  oemNumber: string;
  carInfo: string;
  unit: string;
  quantity: number;
  maxStock: number | null;
  unitPrice: number;
  discountAmount: number;
  isUnlimited: boolean;
}

export const PosScreen: React.FC = () => {
  const { settings, currentUser, refreshLowStock, setHasUnsavedWork } = useAppStore();
  const { showToast } = useToastStore();

  const [parts, setParts] = useState<Part[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [showAllParts, setShowAllParts] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('الكل');
  const [priceTier, setPriceTier] = useState<'retail' | 'wholesale'>('retail');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [invoiceDiscount, setInvoiceDiscount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashPaid, setCashPaid] = useState<string>('0');
  const [cardPaid, setCardPaid] = useState<string>('0');
  const [cliqPaid, setCliqPaid] = useState<string>('0');
  const [creditAmount, setCreditAmount] = useState<string>('0');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastInvoice, setLastInvoice] = useState<InvoiceWithItems | null>(null);
  const [printAfterSale, setPrintAfterSale] = useState(false);

  // Free-form service modal state
  const [customServiceName, setCustomServiceName] = useState('');
  const [customServicePrice, setCustomServicePrice] = useState('');
  const [showCustomService, setShowCustomService] = useState(false);

  // Selected customer vehicle & purchased parts history
  const [customerParts, setCustomerParts] = useState<CustomerPurchasedPart[]>([]);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);

  useEscapeStack('pos-customer-history-modal', historyModalOpen, () => setHistoryModalOpen(false));

  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  useEffect(() => {
    if (!selectedCustomerId) {
      setCustomerParts([]);
      return;
    }
    getPosApi()
      .invoke<CustomerPurchasedPart[]>('customers:purchased-parts', selectedCustomerId)
      .then((rows) => setCustomerParts(rows))
      .catch(() => setCustomerParts([]));
  }, [selectedCustomerId, lastInvoice]);

  const loadData = useCallback(async () => {
    const api = getPosApi();
    const [partsData, custData] = await Promise.all([
      api.invoke<Part[]>('parts:list', {}),
      api.invoke<Customer[]>('customers:list'),
    ]);
    setParts(partsData);
    setCustomers(custData);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    setHasUnsavedWork(cart.length > 0);
    return () => setHasUnsavedWork(false);
  }, [cart.length, setHasUnsavedWork]);

  const fmt = useCallback(
    (n: number) => formatMoney(n, settings.currency, settings.decimals, true),
    [settings.currency, settings.decimals]
  );

  const addPartToCart = useCallback(
    (part: Part) => {
      const unitPrice = priceTier === 'wholesale' && part.wholesale_price > 0 ? part.wholesale_price : part.retail_price;
      const carInfo = [part.car_make, part.car_model, part.year_range].filter(Boolean).join(' ').trim();

      setCart((prev) => {
        if (!part.is_unlimited) {
          const existing = prev.find((c) => c.partId === part.id);
          if (existing) {
            if (existing.quantity + 1 > part.quantity) {
              showToast(`الكمية المتوفرة من "${part.name}" هي (${part.quantity}) فقط`, 'warning');
              return prev;
            }
            return prev.map((c) =>
              c.partId === part.id ? { ...c, quantity: c.quantity + 1 } : c
            );
          }
          if (part.quantity <= 0) {
            showToast(`نفذت كمية "${part.name}" من المخزون`, 'error');
            return prev;
          }
        }

        return [
          ...prev,
          {
            key: part.is_unlimited ? `unlim-${part.id}-${Date.now()}` : `part-${part.id}`,
            partId: part.id,
            partName: part.name,
            barcode: part.barcode,
            oemNumber: part.oem_number,
            carInfo,
            unit: part.unit,
            quantity: 1,
            maxStock: part.is_unlimited ? null : part.quantity,
            unitPrice,
            discountAmount: 0,
            isUnlimited: Boolean(part.is_unlimited),
          },
        ];
      });
    },
    [priceTier, showToast]
  );

  // Switch cart prices when tier toggles
  const handleTierChange = (tier: 'retail' | 'wholesale') => {
    setPriceTier(tier);
    setCart((prev) =>
      prev.map((item) => {
        if (!item.partId) return item;
        const found = parts.find((p) => p.id === item.partId);
        if (!found) return item;
        const nextPrice =
          tier === 'wholesale' && found.wholesale_price > 0 ? found.wholesale_price : found.retail_price;
        return { ...item, unitPrice: nextPrice };
      })
    );
  };

  const handleBarcodeOrSearchEnter = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = search.trim();
    if (!code) return;

    const exact = await getPosApi().invoke<Part | null>('parts:find-code', code);
    if (exact) {
      addPartToCart(exact);
      setSearch('');
      return;
    }

    if (filteredParts.length === 1) {
      addPartToCart(filteredParts[0]);
      setSearch('');
    }
  };

  const filteredParts = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return parts.filter((p) => {
      if (selectedCategory !== 'الكل' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.oem_number.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.car_make.toLowerCase().includes(q) ||
        p.car_model.toLowerCase().includes(q) ||
        p.shelf_location.toLowerCase().includes(q)
      );
    });
  }, [parts, deferredSearch, selectedCategory]);

  const POS_RENDER_CAP = 120;
  const visibleParts = useMemo(() => {
    if (showAllParts || filteredParts.length <= POS_RENDER_CAP) {
      return filteredParts;
    }
    return filteredParts.slice(0, POS_RENDER_CAP);
  }, [filteredParts, showAllParts]);

  const subtotal = useMemo(() => {
    return roundCurrency(
      cart.reduce((sum, item) => sum + Math.max(0, item.unitPrice * item.quantity - item.discountAmount), 0),
      settings.decimals
    );
  }, [cart, settings.decimals]);

  const totalAmount = useMemo(() => {
    return roundCurrency(Math.max(0, subtotal - (Number(invoiceDiscount) || 0)), settings.decimals);
  }, [subtotal, invoiceDiscount, settings.decimals]);

  // Keep split amounts synced when payment method changes
  useEffect(() => {
    if (paymentMethod === 'split') {
      setCashPaid(String(totalAmount));
      setCardPaid('0');
      setCliqPaid('0');
      setCreditAmount('0');
    }
  }, [paymentMethod, totalAmount]);

  const handleCompleteSale = useCallback(async () => {
    if (cart.length === 0) {
      showToast('السلة فارغة — أضف قطعاً لإصدار الفاتورة', 'warning');
      return;
    }
    if (!currentUser) return;

    const isCreditUsed =
      paymentMethod === 'credit' || (paymentMethod === 'split' && (Number(creditAmount) || 0) > 0);
    if (isCreditUsed && !selectedCustomerId) {
      showToast('يجب اختيار العميل / الورشة عند البيع الآجل (ذمم)', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const api = getPosApi();
      const created = await api.invoke<InvoiceWithItems>('pos:create-invoice', {
        customerId: selectedCustomerId,
        userId: currentUser.id,
        userName: currentUser.name,
        priceTier,
        items: cart.map((c) => ({
          partId: c.partId,
          partName: c.partName,
          barcode: c.barcode,
          oemNumber: c.oemNumber,
          carInfo: c.carInfo,
          unit: c.unit,
          quantity: c.quantity,
          unitPrice: c.unitPrice,
          discountAmount: c.discountAmount,
          isUnlimited: c.isUnlimited,
        })),
        invoiceDiscount: Number(invoiceDiscount) || 0,
        paymentMethod,
        cashPaid: Number(cashPaid) || 0,
        cardPaid: Number(cardPaid) || 0,
        cliqPaid: Number(cliqPaid) || 0,
        creditAmount: Number(creditAmount) || 0,
        notes,
      });

      setLastInvoice(created);
      setCart([]);
      setInvoiceDiscount(0);
      setNotes('');
      setPaymentMethod('cash');
      await Promise.all([loadData(), refreshLowStock()]);
      showToast(`تم حفظ الفاتورة ${created.invoice_number} في سجل الفواتير`, 'success');

      if (printAfterSale) {
        const html = buildThermalInvoiceHtml(created, settings);
        await api.invoke('print:html', html).catch(() => {
          showToast('تم حفظ الفاتورة لكن تعذر الطباعة التلقائية', 'warning');
        });
      }
      searchInputRef.current?.focus();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشل إصدار الفاتورة', 'error');
    } finally {
      setSubmitting(false);
    }
  }, [
    cart,
    currentUser,
    paymentMethod,
    creditAmount,
    selectedCustomerId,
    priceTier,
    invoiceDiscount,
    cashPaid,
    cardPaid,
    cliqPaid,
    notes,
    loadData,
    refreshLowStock,
    showToast,
    printAfterSale,
    settings,
  ]);

  // Keyboard shortcuts F2 / F9
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F9') {
        e.preventDefault();
        void handleCompleteSale();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCompleteSale]);

  const handleAddCustomService = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customServiceName.trim()) return;
    const price = Number(customServicePrice) || 0;
    setCart((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}`,
        partId: null,
        partName: customServiceName.trim(),
        barcode: '',
        oemNumber: '',
        carInfo: 'خدمة / بند مفتوح',
        unit: 'خدمة',
        quantity: 1,
        maxStock: null,
        unitPrice: price,
        discountAmount: 0,
        isUnlimited: true,
      },
    ]);
    setCustomServiceName('');
    setCustomServicePrice('');
    setShowCustomService(false);
  };

  const handleSendLastInvoiceWhatsApp = async () => {
    if (!lastInvoice) return;
    const cust = customers.find((c) => c.id === lastInvoice.customer_id);
    const phone = cust ? normalizePhoneForWhatsApp(cust.phone) : '';
    const lines = [
      `*${settings.storeName}*`,
      `فاتورة رقم: ${lastInvoice.invoice_number}`,
      ...lastInvoice.items.map(
        (i) => `• ${i.part_name} × ${i.quantity} = ${fmt(i.total_price)}`
      ),
      `الإجمالي: ${fmt(lastInvoice.total_amount)}`,
      lastInvoice.remaining_amount > 0 ? `المتبقي ذمة: ${fmt(lastInvoice.remaining_amount)}` : 'مدفوعة بالكامل',
    ];
    const encoded = encodeURIComponent(lines.join('\n'));
    const url = phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
    await getPosApi().invoke('app:open-external', url);
  };

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
      {/* Right Column (7 cols): Catalog Search & Parts Grid */}
      <div className="lg:col-span-7 flex flex-col gap-3 min-h-0">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => void handleBarcodeOrSearchEnter(e)}
                placeholder="امسح الباركود أو ابحث برقم OEM / اسم القطعة / السيارة (F2)..."
                className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden text-xs font-bold">
              <button
                type="button"
                onClick={() => handleTierChange('retail')}
                className={`px-3 py-2 ${
                  priceTier === 'retail'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                سعر مفرق
              </button>
              <button
                type="button"
                onClick={() => handleTierChange('wholesale')}
                className={`px-3 py-2 ${
                  priceTier === 'wholesale'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                جملة للورش
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowCustomService((v) => !v)}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Wrench className="w-3.5 h-3.5 text-amber-400" />
              خدمة / بند مفتوح
            </button>
          </div>

          {showCustomService && (
            <form
              onSubmit={handleAddCustomService}
              className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800"
            >
              <input
                type="text"
                placeholder="وصف الخدمة (مثلاً: أجرة تركيب / توصيل / فحص كمبيوتر)"
                value={customServiceName}
                onChange={(e) => setCustomServiceName(e.target.value)}
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <input
                type="number"
                step="any"
                placeholder="السعر"
                value={customServicePrice}
                onChange={(e) => setCustomServicePrice(e.target.value)}
                className="w-28 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono-num"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
              >
                إضافة للسلة
              </button>
            </form>
          )}

          {/* Category filter pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {['الكل', ...PART_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  selectedCategory === cat
                    ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Parts Grid */}
        <div className="flex-1 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 content-start pr-0.5">
          {visibleParts.length === 0 ? (
            <div className="col-span-full bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
              لا توجد قطع مطابقة للبحث. يمكنك إضافة القطع من قسم "المخزون والقطع".
            </div>
          ) : (
            <>
              {visibleParts.map((part) => {
              const displayPrice =
                priceTier === 'wholesale' && part.wholesale_price > 0
                  ? part.wholesale_price
                  : part.retail_price;
              const outOfStock = !part.is_unlimited && part.quantity <= 0;
              const lowStock = !part.is_unlimited && part.quantity > 0 && part.quantity <= 2;

              return (
                <button
                  key={part.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => addPartToCart(part)}
                  className={`text-right p-3 rounded-2xl border transition flex flex-col justify-between gap-2 ${
                    outOfStock
                      ? 'opacity-50 bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 cursor-not-allowed'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-amber-500 hover:shadow-md'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <span className="font-bold text-xs text-slate-900 dark:text-white line-clamp-2">
                        {part.name}
                      </span>
                      {part.shelf_location && (
                        <span className="shrink-0 text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                          {part.shelf_location}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1 truncate">
                      <Car className="w-3 h-3 shrink-0" />
                      <span>
                        {[part.car_make, part.car_model, part.year_range].filter(Boolean).join(' ')}
                      </span>
                    </div>
                    {part.oem_number && (
                      <div className="text-[10px] font-mono-num text-slate-400 mt-0.5 truncate">
                        OEM: {part.oem_number}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-mono-num font-extrabold text-xs text-amber-600 dark:text-amber-400">
                      {fmt(displayPrice)}
                    </span>
                    <span
                      className={`text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded ${
                        part.is_unlimited
                          ? 'bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300'
                          : outOfStock
                            ? 'bg-rose-100 text-rose-700'
                            : lowStock
                              ? 'bg-amber-100 text-amber-700'
                              : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      }`}
                    >
                      {part.is_unlimited ? 'مفتوح' : `${part.quantity} ${part.unit}`}
                    </span>
                  </div>
                </button>
              );
            })}
              {filteredParts.length > visibleParts.length && (
                <div className="col-span-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/70 text-xs text-slate-500">
                  <span>
                    يتم عرض أول {visibleParts.length} قطعة من أصل {filteredParts.length} لتسريع الجهاز
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllParts(true)}
                    className="font-bold text-amber-600 hover:underline"
                  >
                    عرض الكل
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Left Column (5 cols): Active Cart & Checkout */}
      <div className="lg:col-span-5 flex flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden min-h-0">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <ShoppingBag className="w-4 h-4 text-amber-500" />
            <span>سلة المبيعات ({cart.length})</span>
          </div>
          <div className="flex items-center gap-2">
            {lastInvoice && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    void getPosApi()
                      .invoke<{ printed?: boolean; canceled?: boolean } | void>(
                        'print:html',
                        buildThermalInvoiceHtml(lastInvoice, settings)
                      )
                      .then((res) => {
                        if (res && res.canceled) {
                          showToast('تم إلغاء الطباعة', 'info');
                        } else {
                          showToast('تم إرسال الفاتورة للطباعة', 'success');
                        }
                      })
                      .catch(() => showToast('تعذرت الطباعة — تأكد من الطابعة', 'warning'));
                  }}
                  className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold flex items-center gap-1"
                  title="إعادة طباعة آخر فاتورة"
                >
                  <Printer className="w-3.5 h-3.5" />
                  آخر فاتورة
                </button>
                <button
                  type="button"
                  onClick={() => void handleSendLastInvoiceWhatsApp()}
                  className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold flex items-center gap-1"
                  title="إرسال آخر فاتورة عبر واتساب"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs text-rose-500 hover:underline font-semibold"
              >
                تفريغ
              </button>
            )}
          </div>
        </div>

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 p-3 space-y-2">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 text-sm py-10">
              <ShoppingBag className="w-10 h-10 mb-2 opacity-30" />
              <span>اختر قطعاً أو امسح الباركود للبدء</span>
            </div>
          ) : (
            cart.map((item) => (
              <div key={item.key} className="pt-2 first:pt-0 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                      {item.partName}
                    </div>
                    {item.carInfo && (
                      <div className="text-[11px] text-slate-400 truncate">{item.carInfo}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setCart((prev) => prev.filter((c) => c.key !== item.key))}
                    className="text-rose-500 hover:text-rose-600 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-12 gap-1.5 items-center text-xs">
                  <div className="col-span-4 flex items-center border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((c) =>
                            c.key === item.key && c.quantity > 1
                              ? { ...c, quantity: c.quantity - 1 }
                              : c
                          )
                        )
                      }
                      className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={item.quantity}
                      onChange={(e) => {
                        const val = Math.max(0.01, Number(e.target.value) || 1);
                        if (item.maxStock !== null && val > item.maxStock) {
                          showToast(`المتوفر: ${item.maxStock}`, 'warning');
                          return;
                        }
                        setCart((prev) =>
                          prev.map((c) => (c.key === item.key ? { ...c, quantity: val } : c))
                        );
                      }}
                      className="w-full text-center font-mono-num font-bold bg-transparent focus:outline-none text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((c) => {
                            if (c.key !== item.key) return c;
                            if (c.maxStock !== null && c.quantity + 1 > c.maxStock) {
                              showToast(`المتوفر: ${c.maxStock}`, 'warning');
                              return c;
                            }
                            return { ...c, quantity: c.quantity + 1 };
                          })
                        )
                      }
                      className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="col-span-3">
                    <input
                      type="number"
                      step="any"
                      value={item.unitPrice}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setCart((prev) =>
                          prev.map((c) => (c.key === item.key ? { ...c, unitPrice: val } : c))
                        );
                      }}
                      title="سعر الوحدة"
                      className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num text-xs text-center"
                    />
                  </div>

                  <div className="col-span-2">
                    <input
                      type="number"
                      step="any"
                      value={item.discountAmount}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setCart((prev) =>
                          prev.map((c) => (c.key === item.key ? { ...c, discountAmount: val } : c))
                        );
                      }}
                      title="خصم الصنف"
                      placeholder="خصم"
                      className="w-full px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono-num text-xs text-center text-rose-500"
                    />
                  </div>

                  <div className="col-span-3 text-left font-mono-num font-bold text-slate-900 dark:text-white">
                    {fmt(Math.max(0, item.unitPrice * item.quantity - item.discountAmount))}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Checkout Footer */}
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">العميل / الورشة</label>
              <div className="relative">
                <UserPlus className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                <select
                  value={selectedCustomerId ?? ''}
                  onChange={(e) => setSelectedCustomerId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full pr-8 pl-2 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="">عميل نقدي (مباشر)</option>
                  {customers.map((c) => {
                    const carLabel = [c.car_make, c.car_model, c.car_year].filter(Boolean).join(' ') || c.car_info;
                    return (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {carLabel ? ` — ${carLabel}` : ''}
                        {c.balance > 0 ? ` (ذمة: ${fmt(c.balance)})` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">خصم على الفاتورة</label>
              <input
                type="number"
                step="any"
                value={invoiceDiscount}
                onChange={(e) => setInvoiceDiscount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-num text-xs"
              />
            </div>
          </div>

          {selectedCustomer && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/70 text-[11px]">
              <div className="min-w-0 space-y-0.5">
                <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 truncate">
                  <Car className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="truncate">
                    {[selectedCustomer.car_make, selectedCustomer.car_model, selectedCustomer.car_year]
                      .filter(Boolean)
                      .join(' ') ||
                      selectedCustomer.car_info ||
                      'لا توجد سيارة مسجلة'}
                  </span>
                </div>
                {(selectedCustomer.plate_number || selectedCustomer.vin_number) && (
                  <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                    {selectedCustomer.plate_number ? `لوحة: ${selectedCustomer.plate_number}` : ''}
                    {selectedCustomer.plate_number && selectedCustomer.vin_number ? ' • ' : ''}
                    {selectedCustomer.vin_number ? `VIN: ${selectedCustomer.vin_number}` : ''}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(true)}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 text-white font-bold flex items-center gap-1"
              >
                <History className="w-3.5 h-3.5" />
                <span>سجل القطع ({customerParts.length})</span>
              </button>
            </div>
          )}

          {/* Payment Method */}
          <div className="grid grid-cols-5 gap-1.5 text-[11px] font-bold">
            {[
              { id: 'cash' as PaymentMethod, label: 'نقدي', icon: Banknote },
              { id: 'card' as PaymentMethod, label: 'بطاقة', icon: CreditCard },
              { id: 'cliq' as PaymentMethod, label: 'CliQ', icon: Smartphone },
              { id: 'credit' as PaymentMethod, label: 'ذمم', icon: UserPlus },
              { id: 'split' as PaymentMethod, label: 'مقسم', icon: Plus },
            ].map((pm) => {
              const Icon = pm.icon;
              const active = paymentMethod === pm.id;
              return (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`py-2 px-1 rounded-xl border flex flex-col items-center gap-0.5 transition ${
                    active
                      ? 'bg-amber-500 border-amber-500 text-slate-950'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{pm.label}</span>
                </button>
              );
            })}
          </div>

          {paymentMethod === 'split' && (
            <div className="grid grid-cols-4 gap-1.5 text-[11px]">
              <div>
                <span className="text-slate-500 block">نقدي</span>
                <input
                  type="number"
                  step="any"
                  value={cashPaid}
                  onChange={(e) => setCashPaid(e.target.value)}
                  className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-num"
                />
              </div>
              <div>
                <span className="text-slate-500 block">بطاقة</span>
                <input
                  type="number"
                  step="any"
                  value={cardPaid}
                  onChange={(e) => setCardPaid(e.target.value)}
                  className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-num"
                />
              </div>
              <div>
                <span className="text-slate-500 block">CliQ</span>
                <input
                  type="number"
                  step="any"
                  value={cliqPaid}
                  onChange={(e) => setCliqPaid(e.target.value)}
                  className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-num"
                />
              </div>
              <div>
                <span className="text-slate-500 block">ذمم</span>
                <input
                  type="number"
                  step="any"
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-num"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <div>
              <div className="text-xs text-slate-500">الإجمالي المطلوب</div>
              <div className="text-xl font-extrabold font-mono-num text-amber-600 dark:text-amber-400">
                {fmt(totalAmount)}
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={printAfterSale}
                onChange={(e) => setPrintAfterSale(e.target.checked)}
                className="rounded accent-amber-500"
              />
              <span>طباعة تلقائية</span>
            </label>
          </div>

          <button
            type="button"
            disabled={submitting || cart.length === 0}
            onClick={() => void handleCompleteSale()}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
          >
            <CheckCircle2 className="w-5 h-5" />
            {submitting ? 'جاري الحفظ...' : 'إتمام البيع وإصدار الفاتورة (F9)'}
          </button>
        </div>
      </div>

      {/* Customer Purchased Parts History Modal */}
      {historyModalOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4">
          <div className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <History className="w-4 h-4 text-amber-500" />
                  سجل القطع المشتراة سابقاً — {selectedCustomer.name}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                  {[
                    selectedCustomer.car_make,
                    selectedCustomer.car_model,
                    selectedCustomer.car_year,
                    selectedCustomer.plate_number ? `لوحة: ${selectedCustomer.plate_number}` : '',
                    selectedCustomer.vin_number ? `VIN: ${selectedCustomer.vin_number}` : '',
                  ]
                    .filter(Boolean)
                    .join(' • ') || 'لا توجد بيانات سيارة مسجلة'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {customerParts.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  لم يشترِ هذا العميل أي قطع من قبل
                </div>
              ) : (
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th className="p-2.5">التاريخ</th>
                      <th className="p-2.5">القطعة</th>
                      <th className="p-2.5">OEM / الباركود</th>
                      <th className="p-2.5 text-center">الكمية</th>
                      <th className="p-2.5">السعر السابق</th>
                      <th className="p-2.5 text-center">إعادة طلب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {customerParts.map((cp, idx) => {
                      const livePart = cp.part_id ? parts.find((p) => p.id === cp.part_id) : undefined;
                      const canAdd = livePart
                        ? livePart.is_unlimited === 1 || livePart.quantity > 0
                        : Boolean(cp.is_unlimited);
                      return (
                        <tr key={`${cp.invoice_id}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-2.5 font-mono-num text-slate-500">
                            <div>{formatTableDateTime(cp.created_at)}</div>
                            <div className="text-[10px]">{cp.invoice_number}</div>
                          </td>
                          <td className="p-2.5 font-bold">{cp.part_name}</td>
                          <td className="p-2.5 font-mono-num text-slate-500">
                            {cp.oem_number || cp.barcode || '—'}
                          </td>
                          <td className="p-2.5 text-center font-mono-num font-bold">
                            {cp.quantity} {cp.unit}
                          </td>
                          <td className="p-2.5 font-mono-num">{fmt(cp.unit_price)}</td>
                          <td className="p-2.5 text-center">
                            {livePart ? (
                              <button
                                type="button"
                                disabled={!canAdd}
                                onClick={() => {
                                  addPartToCart(livePart);
                                  showToast(`تمت إضافة "${livePart.name}" للسلة`, 'success');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-slate-950 font-bold"
                              >
                                {canAdd ? '+ للسلة' : 'نفذت'}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">غير متاح</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
