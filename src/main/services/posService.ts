import { DatabaseManager } from '../database/db';
import { APP_CONFIG } from '../../shared/constants';
import { nowUtcIso } from '../../shared/dateUtils';
import { roundCurrency } from '../../shared/formatters';
import {
  Invoice,
  InvoiceItem,
  InvoiceWithItems,
  OpeningBalanceHistory,
  PaymentMethod,
} from '../../shared/types';

export interface CreateInvoiceItemInput {
  partId: number | null;
  partName: string;
  barcode?: string;
  oemNumber?: string;
  carInfo?: string;
  unit?: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  isUnlimited?: boolean;
}

export interface CreateInvoiceInput {
  customerId: number | null;
  customerName?: string;
  userId: number;
  userName: string;
  priceTier?: 'retail' | 'wholesale';
  items: CreateInvoiceItemInput[];
  invoiceDiscount?: number;
  paymentMethod: PaymentMethod;
  cashPaid?: number;
  cardPaid?: number;
  cliqPaid?: number;
  creditAmount?: number;
  notes?: string;
  createdAt?: string;
}

export interface InvoiceFilterOptions {
  postingStatus?: 'unposted' | 'posted' | 'returned' | 'all';
  startIso?: string;
  endIso?: string;
  search?: string;
  customerId?: number;
}

export interface SettlementSummary {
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

/**
 * Generates next sequential document number like `INV-2026-00001`.
 * Reads highest numeric suffix in the target year and verifies uniqueness via loop.
 * Never uses COUNT(*).
 */
export function generateNextDocumentNumber(
  db: DatabaseManager,
  table: 'invoices' | 'customer_debt_payments' | 'installment_plans',
  column: string,
  prefix: string,
  year: number = new Date().getFullYear()
): string {
  const yearPrefix = `${prefix}-${year}-`;
  const rows = db.queryAll<Record<string, string>>(
    `SELECT ${column} as doc_num FROM ${table} WHERE ${column} LIKE ?`,
    [`${yearPrefix}%`]
  );

  let maxSeq = 0;
  for (const row of rows) {
    const val = row.doc_num || '';
    if (!val.startsWith(yearPrefix)) continue;
    const suffix = val.slice(yearPrefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }

  let candidateSeq = maxSeq + 1;
  while (true) {
    const candidate = `${yearPrefix}${String(candidateSeq).padStart(5, '0')}`;
    const exists = db.queryOne<{ found: number }>(
      `SELECT 1 as found FROM ${table} WHERE ${column} = ? LIMIT 1`,
      [candidate]
    );
    if (!exists) {
      return candidate;
    }
    candidateSeq += 1;
  }
}

export function createInvoice(db: DatabaseManager, input: CreateInvoiceInput): InvoiceWithItems {
  if (!input.items || input.items.length === 0) {
    throw new Error('لا يمكن إصدار فاتورة فارغة بدون أصناف');
  }

  const settings = db.getAllSettings();
  const decimals = settings.decimals;

  return db.transaction(() => {
    const createdAt = input.createdAt || nowUtcIso();
    const docYear = new Date(createdAt).getFullYear() || new Date().getFullYear();
    const invoiceNumber = generateNextDocumentNumber(
      db,
      'invoices',
      'invoice_number',
      APP_CONFIG.invoicePrefix,
      docYear
    );

    let customerName = (input.customerName || 'عميل نقدي').trim() || 'عميل نقدي';
    if (input.customerId) {
      const cust = db.queryOne<{ id: number; name: string }>('SELECT id, name FROM customers WHERE id = ?', [
        input.customerId,
      ]);
      if (!cust) {
        throw new Error('العميل المحدد غير موجود');
      }
      customerName = cust.name;
    }

    let subtotal = 0;
    let totalCost = 0;
    const preparedItems: Array<{
      partId: number | null;
      partName: string;
      barcode: string;
      oemNumber: string;
      carInfo: string;
      unit: string;
      quantity: number;
      costPrice: number;
      unitPrice: number;
      discountAmount: number;
      totalPrice: number;
      totalCost: number;
      netProfit: number;
      isUnlimited: number;
    }> = [];

    for (const rawItem of input.items) {
      const qty = Number(rawItem.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(`الكمية غير صالحة للصنف: ${rawItem.partName}`);
      }

      let partName = rawItem.partName.trim();
      let barcode = rawItem.barcode || '';
      let oemNumber = rawItem.oemNumber || '';
      let carInfo = rawItem.carInfo || '';
      let unit = rawItem.unit || 'قطعة';
      let costPrice = 0;
      let isUnlimited = rawItem.isUnlimited ? 1 : 0;

      if (rawItem.partId !== null && rawItem.partId !== undefined) {
        const part = db.queryOne<{
          id: number;
          name: string;
          barcode: string;
          oem_number: string;
          car_make: string;
          car_model: string;
          year_range: string;
          unit: string;
          cost_price: number;
          quantity: number;
          is_unlimited: number;
        }>('SELECT * FROM parts WHERE id = ? AND is_active = 1', [rawItem.partId]);

        if (!part) {
          throw new Error(`القطعة غير موجودة في المخزون: ${partName}`);
        }

        isUnlimited = part.is_unlimited;
        if (!isUnlimited && part.quantity < qty) {
          throw new Error(`الكمية المتوفرة من "${part.name}" هي (${part.quantity}) فقط`);
        }

        partName = part.name;
        barcode = part.barcode;
        oemNumber = part.oem_number;
        carInfo = [part.car_make, part.car_model, part.year_range].filter(Boolean).join(' ').trim();
        unit = part.unit;
        costPrice = roundCurrency(part.cost_price, decimals);

        if (!isUnlimited) {
          db.run(
            'UPDATE parts SET quantity = quantity - ?, updated_at = ? WHERE id = ?',
            [qty, nowUtcIso(), part.id]
          );
        }
      }

      const unitPrice = roundCurrency(Math.max(0, Number(rawItem.unitPrice) || 0), decimals);
      const itemDiscount = roundCurrency(Math.max(0, Number(rawItem.discountAmount) || 0), decimals);
      const lineGross = roundCurrency(unitPrice * qty, decimals);
      const lineTotal = roundCurrency(Math.max(0, lineGross - itemDiscount), decimals);
      const lineCost = roundCurrency(costPrice * qty, decimals);
      const lineProfit = roundCurrency(lineTotal - lineCost, decimals);

      subtotal = roundCurrency(subtotal + lineTotal, decimals);
      totalCost = roundCurrency(totalCost + lineCost, decimals);

      preparedItems.push({
        partId: rawItem.partId,
        partName,
        barcode,
        oemNumber,
        carInfo,
        unit,
        quantity: qty,
        costPrice,
        unitPrice,
        discountAmount: itemDiscount,
        totalPrice: lineTotal,
        totalCost: lineCost,
        netProfit: lineProfit,
        isUnlimited,
      });
    }

    const invoiceDiscount = roundCurrency(Math.max(0, Number(input.invoiceDiscount) || 0), decimals);
    const totalAmount = roundCurrency(Math.max(0, subtotal - invoiceDiscount), decimals);

    // Distribute invoice-level discount proportionally across items if needed for accurate item profit
    if (invoiceDiscount > 0 && subtotal > 0) {
      let remainingDiscount = invoiceDiscount;
      for (let i = 0; i < preparedItems.length; i += 1) {
        const item = preparedItems[i];
        const share =
          i === preparedItems.length - 1
            ? remainingDiscount
            : roundCurrency((item.totalPrice / subtotal) * invoiceDiscount, decimals);
        remainingDiscount = roundCurrency(remainingDiscount - share, decimals);
        item.discountAmount = roundCurrency(item.discountAmount + share, decimals);
        item.totalPrice = roundCurrency(Math.max(0, item.totalPrice - share), decimals);
        item.netProfit = roundCurrency(item.totalPrice - item.totalCost, decimals);
      }
    }

    const netProfit = roundCurrency(totalAmount - totalCost, decimals);

    let cashPaid = 0;
    let cardPaid = 0;
    let cliqPaid = 0;
    let creditAmount = 0;

    if (input.paymentMethod === 'cash') {
      cashPaid = totalAmount;
    } else if (input.paymentMethod === 'card') {
      cardPaid = totalAmount;
    } else if (input.paymentMethod === 'cliq') {
      cliqPaid = totalAmount;
    } else if (input.paymentMethod === 'credit') {
      creditAmount = totalAmount;
    } else if (input.paymentMethod === 'split') {
      cashPaid = roundCurrency(Math.max(0, Number(input.cashPaid) || 0), decimals);
      cardPaid = roundCurrency(Math.max(0, Number(input.cardPaid) || 0), decimals);
      cliqPaid = roundCurrency(Math.max(0, Number(input.cliqPaid) || 0), decimals);
      const nonCreditSum = roundCurrency(cashPaid + cardPaid + cliqPaid, decimals);
      creditAmount =
        input.creditAmount !== undefined
          ? roundCurrency(Math.max(0, Number(input.creditAmount) || 0), decimals)
          : roundCurrency(Math.max(0, totalAmount - nonCreditSum), decimals);

      const splitSum = roundCurrency(nonCreditSum + creditAmount, decimals);
      if (Math.abs(splitSum - totalAmount) > Math.pow(10, -decimals) * 2) {
        throw new Error('مجموع الدفعات المقسمة لا يطابق إجمالي الفاتورة');
      }
    }

    if (creditAmount > 0 && !input.customerId) {
      throw new Error('يجب اختيار عميل لتسجيل مبلغ آجل / ذمة');
    }

    const paidAmount = roundCurrency(cashPaid + cardPaid + cliqPaid, decimals);
    const remainingAmount = creditAmount;

    const invRes = db.run(
      `INSERT INTO invoices (
        invoice_number, customer_id, customer_name, user_id, user_name, price_tier,
        subtotal, discount_amount, total_amount, total_cost, net_profit,
        paid_amount, remaining_amount, payment_method,
        cash_paid, card_paid, cliq_paid, credit_amount,
        status, is_posted, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', 0, ?, ?)`,
      [
        invoiceNumber,
        input.customerId,
        customerName,
        input.userId,
        input.userName,
        input.priceTier || 'retail',
        subtotal,
        invoiceDiscount,
        totalAmount,
        totalCost,
        netProfit,
        paidAmount,
        remainingAmount,
        input.paymentMethod,
        cashPaid,
        cardPaid,
        cliqPaid,
        creditAmount,
        input.notes || '',
        createdAt,
      ]
    );

    const invoiceId = invRes.lastInsertRowid;

    for (const item of preparedItems) {
      db.run(
        `INSERT INTO invoice_items (
          invoice_id, part_id, part_name, barcode, oem_number, car_info, unit,
          quantity, returned_quantity, cost_price, unit_price, discount_amount,
          total_price, total_cost, net_profit, is_unlimited
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          item.partId,
          item.partName,
          item.barcode,
          item.oemNumber,
          item.carInfo,
          item.unit,
          item.quantity,
          item.costPrice,
          item.unitPrice,
          item.discountAmount,
          item.totalPrice,
          item.totalCost,
          item.netProfit,
          item.isUnlimited,
        ]
      );
    }

    if (creditAmount > 0 && input.customerId) {
      db.run('UPDATE customers SET balance = balance + ? WHERE id = ?', [creditAmount, input.customerId]);
    }

    db.logAudit(
      input.userName,
      'create_invoice',
      'invoice',
      invoiceNumber,
      `فاتورة مبيعات بمبلغ ${totalAmount} (${input.paymentMethod})`
    );

    return getInvoiceDetails(db, invoiceId)!;
  });
}

export function returnInvoice(
  db: DatabaseManager,
  invoiceId: number,
  userName: string,
  reason = 'إرجاع فاتورة'
): InvoiceWithItems {
  const settings = db.getAllSettings();
  const decimals = settings.decimals;

  return db.transaction(() => {
    const invoice = db.queryOne<Invoice>('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
    if (!invoice) {
      throw new Error('الفاتورة غير موجودة');
    }
    if (invoice.status === 'returned') {
      throw new Error('تم إرجاع هذه الفاتورة مسبقاً');
    }

    const items = db.queryAll<InvoiceItem>('SELECT * FROM invoice_items WHERE invoice_id = ?', [invoiceId]);
    for (const item of items) {
      const returnableQty = item.quantity - item.returned_quantity;
      if (returnableQty <= 0) continue;

      if (item.part_id && !item.is_unlimited) {
        db.run('UPDATE parts SET quantity = quantity + ?, updated_at = ? WHERE id = ?', [
          returnableQty,
          nowUtcIso(),
          item.part_id,
        ]);
      }

      db.run('UPDATE invoice_items SET returned_quantity = quantity WHERE id = ?', [item.id]);
    }

    if (invoice.customer_id && invoice.remaining_amount > 0) {
      db.run('UPDATE customers SET balance = MAX(0, balance - ?) WHERE id = ?', [
        roundCurrency(invoice.remaining_amount, decimals),
        invoice.customer_id,
      ]);
    }

    const updatedNotes = [invoice.notes, `مرتجع (${userName}): ${reason}`].filter(Boolean).join(' | ');
    db.run(
      `UPDATE invoices SET status = 'returned', notes = ? WHERE id = ?`,
      [updatedNotes, invoiceId]
    );

    db.logAudit(
      userName,
      'return_invoice',
      'invoice',
      invoice.invoice_number,
      `إرجاع كامل الفاتورة بمبلغ ${invoice.total_amount}`
    );

    return getInvoiceDetails(db, invoiceId)!;
  });
}

export function returnInvoiceItem(
  db: DatabaseManager,
  invoiceId: number,
  itemId: number,
  returnQty: number,
  userName: string,
  reason = 'إرجاع جزئي لصنف'
): InvoiceWithItems {
  const settings = db.getAllSettings();
  const decimals = settings.decimals;

  return db.transaction(() => {
    const invoice = db.queryOne<Invoice>('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
    if (!invoice) throw new Error('الفاتورة غير موجودة');
    if (invoice.status === 'returned') throw new Error('تم إرجاع هذه الفاتورة بالكامل مسبقاً');

    const item = db.queryOne<InvoiceItem>(
      'SELECT * FROM invoice_items WHERE id = ? AND invoice_id = ?',
      [itemId, invoiceId]
    );
    if (!item) throw new Error('الصنف غير موجود في هذه الفاتورة');

    const remainingQty = roundCurrency(item.quantity - item.returned_quantity, 4);
    const qtyToReturn = roundCurrency(Number(returnQty) || 0, 4);
    if (qtyToReturn <= 0 || qtyToReturn > remainingQty) {
      throw new Error(`الكمية المتاحة للإرجاع من هذا الصنف هي ${remainingQty} فقط`);
    }

    // 1. Restore stock for physical parts
    if (item.part_id && !item.is_unlimited) {
      db.run('UPDATE parts SET quantity = quantity + ?, updated_at = ? WHERE id = ?', [
        qtyToReturn,
        nowUtcIso(),
        item.part_id,
      ]);
    }

    // 2. Mark returned quantity on the invoice item
    const newReturnedQty = roundCurrency(item.returned_quantity + qtyToReturn, 4);
    db.run('UPDATE invoice_items SET returned_quantity = ? WHERE id = ?', [newReturnedQty, item.id]);

    // 3. Check if all items in this invoice are now completely returned
    const updatedItems = db.queryAll<InvoiceItem>('SELECT * FROM invoice_items WHERE invoice_id = ?', [invoiceId]);
    const allReturned = updatedItems.every((it) => it.returned_quantity >= it.quantity - 0.0001);

    if (allReturned) {
      if (invoice.customer_id && invoice.remaining_amount > 0) {
        db.run('UPDATE customers SET balance = MAX(0, balance - ?) WHERE id = ?', [
          roundCurrency(invoice.remaining_amount, decimals),
          invoice.customer_id,
        ]);
      }
      const updatedNotes = [invoice.notes, `مرتجع كامل (${userName}): ${item.part_name} × ${qtyToReturn}`]
        .filter(Boolean)
        .join(' | ');
      db.run(
        `UPDATE invoices SET status = 'returned', total_amount = 0, total_cost = 0, net_profit = 0,
         paid_amount = 0, remaining_amount = 0, cash_paid = 0, card_paid = 0, cliq_paid = 0, credit_amount = 0,
         notes = ? WHERE id = ?`,
        [updatedNotes, invoiceId]
      );
      db.logAudit(
        userName,
        'partial_return_item',
        'invoice',
        invoice.invoice_number,
        `إرجاع آخر صنف (${item.part_name} × ${qtyToReturn}) واكتمال إرجاع الفاتورة`
      );
      return getInvoiceDetails(db, invoiceId)!;
    }

    // 4. Calculate proportional refund accounting for any invoice-level discount
    const lineUnitNet = item.quantity > 0 ? item.total_price / item.quantity : 0;
    const rawLineRefund = lineUnitNet * qtyToReturn;
    const invoiceDiscountFactor =
      invoice.subtotal > 0 ? Math.max(0, invoice.subtotal - invoice.discount_amount) / invoice.subtotal : 1;
    const refundAmount = Math.min(
      invoice.total_amount,
      roundCurrency(rawLineRefund * invoiceDiscountFactor, decimals)
    );
    const costPerUnit = item.quantity > 0 ? item.total_cost / item.quantity : item.cost_price;
    const costRefund = Math.min(invoice.total_cost, roundCurrency(costPerUnit * qtyToReturn, decimals));

    const newTotalAmount = Math.max(0, roundCurrency(invoice.total_amount - refundAmount, decimals));
    const newTotalCost = Math.max(0, roundCurrency(invoice.total_cost - costRefund, decimals));
    const newNetProfit = roundCurrency(newTotalAmount - newTotalCost, decimals);

    // 5. Reduce credit/remaining balance first, then cash, then CliQ, then card
    let leftToDeduct = refundAmount;
    let newRemaining = invoice.remaining_amount;
    let newCredit = invoice.credit_amount;
    let newCash = invoice.cash_paid;
    let newCliq = invoice.cliq_paid;
    let newCard = invoice.card_paid;

    const creditReduce = Math.min(leftToDeduct, newRemaining);
    if (creditReduce > 0) {
      newRemaining = roundCurrency(newRemaining - creditReduce, decimals);
      newCredit = Math.max(0, roundCurrency(newCredit - creditReduce, decimals));
      leftToDeduct = roundCurrency(leftToDeduct - creditReduce, decimals);
      if (invoice.customer_id) {
        db.run('UPDATE customers SET balance = MAX(0, balance - ?) WHERE id = ?', [
          creditReduce,
          invoice.customer_id,
        ]);
      }
    }

    const cashReduce = Math.min(leftToDeduct, newCash);
    if (cashReduce > 0) {
      newCash = roundCurrency(newCash - cashReduce, decimals);
      leftToDeduct = roundCurrency(leftToDeduct - cashReduce, decimals);
    }

    const cliqReduce = Math.min(leftToDeduct, newCliq);
    if (cliqReduce > 0) {
      newCliq = roundCurrency(newCliq - cliqReduce, decimals);
      leftToDeduct = roundCurrency(leftToDeduct - cliqReduce, decimals);
    }

    const cardReduce = Math.min(leftToDeduct, newCard);
    if (cardReduce > 0) {
      newCard = roundCurrency(newCard - cardReduce, decimals);
    }

    const newPaidAmount = roundCurrency(newCash + newCliq + newCard, decimals);
    const updatedNotes = [
      invoice.notes,
      `مرتجع جزئي (${userName}): ${item.part_name} × ${qtyToReturn} (${reason})`,
    ]
      .filter(Boolean)
      .join(' | ');

    db.run(
      `UPDATE invoices SET
        status = 'partial_return',
        total_amount = ?,
        total_cost = ?,
        net_profit = ?,
        paid_amount = ?,
        remaining_amount = ?,
        cash_paid = ?,
        card_paid = ?,
        cliq_paid = ?,
        credit_amount = ?,
        notes = ?
       WHERE id = ?`,
      [
        newTotalAmount,
        newTotalCost,
        newNetProfit,
        newPaidAmount,
        newRemaining,
        newCash,
        newCard,
        newCliq,
        newCredit,
        updatedNotes,
        invoiceId,
      ]
    );

    db.logAudit(
      userName,
      'partial_return_item',
      'invoice',
      invoice.invoice_number,
      `إرجاع جزئي: ${item.part_name} × ${qtyToReturn} بمبلغ ${refundAmount}`
    );

    return getInvoiceDetails(db, invoiceId)!;
  });
}

export function getInvoices(db: DatabaseManager, filters: InvoiceFilterOptions = {}): Invoice[] {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.postingStatus === 'unposted') {
    conditions.push("is_posted = 0 AND status != 'returned'");
  } else if (filters.postingStatus === 'posted') {
    conditions.push("is_posted = 1 AND status != 'returned'");
  } else if (filters.postingStatus === 'returned') {
    conditions.push("status = 'returned'");
  }

  if (filters.startIso) {
    conditions.push('created_at >= ?');
    params.push(filters.startIso);
  }
  if (filters.endIso) {
    conditions.push('created_at <= ?');
    params.push(filters.endIso);
  }
  if (filters.customerId) {
    conditions.push('customer_id = ?');
    params.push(filters.customerId);
  }
  if (filters.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    conditions.push('(invoice_number LIKE ? OR customer_name LIKE ? OR user_name LIKE ? OR notes LIKE ?)');
    params.push(q, q, q, q);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return db.queryAll<Invoice>(
    `SELECT * FROM invoices ${whereClause} ORDER BY created_at DESC, id DESC`,
    params
  );
}

export function getInvoiceDetails(db: DatabaseManager, invoiceId: number): InvoiceWithItems | null {
  const invoice = db.queryOne<Invoice>('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
  if (!invoice) return null;
  const items = db.queryAll<InvoiceItem>('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC', [
    invoiceId,
  ]);
  return { ...invoice, items };
}

export function getSettlementSummary(db: DatabaseManager): SettlementSummary {
  const settings = db.getAllSettings();
  const decimals = settings.decimals;

  const invAgg = db.queryOne<{
    cnt: number;
    sales_total: number;
    cost_total: number;
    profit_total: number;
    cash_sales: number;
    card_sales: number;
    cliq_sales: number;
    credit_sales: number;
  }>(
    `SELECT
      COUNT(*) as cnt,
      COALESCE(SUM(total_amount), 0) as sales_total,
      COALESCE(SUM(total_cost), 0) as cost_total,
      COALESCE(SUM(net_profit), 0) as profit_total,
      COALESCE(SUM(cash_paid), 0) as cash_sales,
      COALESCE(SUM(card_paid), 0) as card_sales,
      COALESCE(SUM(cliq_paid), 0) as cliq_sales,
      COALESCE(SUM(credit_amount), 0) as credit_sales
     FROM invoices
     WHERE is_posted = 0 AND status != 'returned'`
  );

  const itemsAgg = db.queryOne<{ qty_sum: number }>(
    `SELECT COALESCE(SUM(ii.quantity - ii.returned_quantity), 0) as qty_sum
     FROM invoice_items ii
     INNER JOIN invoices inv ON inv.id = ii.invoice_id
     WHERE inv.is_posted = 0 AND inv.status != 'returned'`
  );

  const debtAgg = db.queryOne<{ cash_debt: number }>(
    `SELECT COALESCE(SUM(amount), 0) as cash_debt
     FROM customer_debt_payments
     WHERE is_posted = 0 AND payment_method = 'cash'`
  );

  const expAgg = db.queryOne<{ cash_exp: number }>(
    `SELECT COALESCE(SUM(amount), 0) as cash_exp
     FROM expenses
     WHERE is_posted = 0 AND deduct_from_drawer = 1 AND payment_method = 'cash'`
  );

  const openingBalance = roundCurrency(settings.openingBalance, decimals);
  const unpostedCashSales = roundCurrency(invAgg?.cash_sales ?? 0, decimals);
  const unpostedDebtCashReceipts = roundCurrency(debtAgg?.cash_debt ?? 0, decimals);
  const unpostedCashExpenses = roundCurrency(expAgg?.cash_exp ?? 0, decimals);
  const autoCashReceipts = roundCurrency(
    unpostedCashSales + unpostedDebtCashReceipts - unpostedCashExpenses,
    decimals
  );
  const expectedDrawerCash = roundCurrency(openingBalance + autoCashReceipts, decimals);

  return {
    openingBalance,
    unpostedInvoicesCount: invAgg?.cnt ?? 0,
    unpostedItemsCount: itemsAgg?.qty_sum ?? 0,
    unpostedSalesTotal: roundCurrency(invAgg?.sales_total ?? 0, decimals),
    unpostedCostTotal: roundCurrency(invAgg?.cost_total ?? 0, decimals),
    unpostedProfitTotal: roundCurrency(invAgg?.profit_total ?? 0, decimals),
    unpostedCashSales,
    unpostedCardSales: roundCurrency(invAgg?.card_sales ?? 0, decimals),
    unpostedCliqSales: roundCurrency(invAgg?.cliq_sales ?? 0, decimals),
    unpostedCreditSales: roundCurrency(invAgg?.credit_sales ?? 0, decimals),
    unpostedDebtCashReceipts,
    unpostedCashExpenses,
    autoCashReceipts,
    expectedDrawerCash,
  };
}

export interface PostSettlementInput {
  openingBalance: number;
  cashReceipts: number;
  actualCountedCash: number | null;
  userName: string;
  reason?: string;
}

export function postCashSettlement(db: DatabaseManager, input: PostSettlementInput): OpeningBalanceHistory {
  const settings = db.getAllSettings();
  const decimals = settings.decimals;

  return db.transaction(() => {
    const prevBal = roundCurrency(input.openingBalance, decimals);
    const receipts = roundCurrency(input.cashReceipts, decimals);
    const newBal = roundCurrency(prevBal + receipts, decimals);
    const actual =
      input.actualCountedCash !== null && input.actualCountedCash !== undefined
        ? roundCurrency(input.actualCountedCash, decimals)
        : null;
    const variance = actual !== null ? roundCurrency(actual - newBal, decimals) : null;
    const now = nowUtcIso();

    db.run(
      `UPDATE invoices SET is_posted = 1, posted_at = ?, posted_by = ? WHERE is_posted = 0`,
      [now, input.userName]
    );
    db.run(`UPDATE customer_debt_payments SET is_posted = 1 WHERE is_posted = 0`);
    db.run(`UPDATE expenses SET is_posted = 1 WHERE is_posted = 0`);

    db.setSetting('openingBalance', String(newBal), false);

    const res = db.run(
      `INSERT INTO opening_balance_history (
        previous_balance, cash_receipts_added, new_balance,
        actual_counted_cash, variance, action_type, reason, user_name, created_at
      ) VALUES (?, ?, ?, ?, ?, 'settlement_post', ?, ?, ?)`,
      [
        prevBal,
        receipts,
        newBal,
        actual,
        variance,
        input.reason || 'ترحيل مقبوضات الصندوق وإغلاق الفترة',
        input.userName,
        now,
      ]
    );

    db.logAudit(
      input.userName,
      'post_settlement',
      'settlement',
      res.lastInsertRowid,
      `ترحيل الصندوق: السابق ${prevBal} + مقبوضات ${receipts} = الجديد ${newBal}`
    );

    return db.queryOne<OpeningBalanceHistory>('SELECT * FROM opening_balance_history WHERE id = ?', [
      res.lastInsertRowid,
    ])!;
  });
}

export function updateOpeningBalance(
  db: DatabaseManager,
  newBalance: number,
  actionType: 'manual_edit' | 'reset_zero',
  reason: string,
  userName: string
): OpeningBalanceHistory {
  const settings = db.getAllSettings();
  const decimals = settings.decimals;

  return db.transaction(() => {
    const prevBal = roundCurrency(settings.openingBalance, decimals);
    const nextBal = actionType === 'reset_zero' ? 0 : roundCurrency(newBalance, decimals);
    const now = nowUtcIso();

    db.setSetting('openingBalance', String(nextBal), false);

    const res = db.run(
      `INSERT INTO opening_balance_history (
        previous_balance, cash_receipts_added, new_balance,
        actual_counted_cash, variance, action_type, reason, user_name, created_at
      ) VALUES (?, 0, ?, NULL, NULL, ?, ?, ?, ?)`,
      [prevBal, nextBal, actionType, reason, userName, now]
    );

    db.logAudit(
      userName,
      actionType === 'reset_zero' ? 'reset_opening_balance' : 'edit_opening_balance',
      'opening_balance',
      res.lastInsertRowid,
      `${reason}: من ${prevBal} إلى ${nextBal}`
    );

    return db.queryOne<OpeningBalanceHistory>('SELECT * FROM opening_balance_history WHERE id = ?', [
      res.lastInsertRowid,
    ])!;
  });
}

export function getOpeningBalanceHistory(db: DatabaseManager): OpeningBalanceHistory[] {
  return db.queryAll<OpeningBalanceHistory>(
    'SELECT * FROM opening_balance_history ORDER BY created_at DESC, id DESC LIMIT 200'
  );
}
