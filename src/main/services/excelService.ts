import ExcelJS from 'exceljs';
import { DatabaseManager } from '../database/db';
import { formatExcelDateTime } from '../../shared/dateUtils';
import {
  Customer,
  CustomerDebtPayment,
  DamagedItem,
  Expense,
  InstallmentPlan,
  Invoice,
  Part,
  Supplier,
  SupplierInvoice,
} from '../../shared/types';

interface InvoiceItemReportRow {
  invoice_number: string;
  created_at: string;
  customer_name: string;
  part_name: string;
  barcode: string;
  oem_number: string;
  car_info: string;
  quantity: number;
  returned_quantity: number;
  cost_price: number;
  unit_price: number;
  discount_amount: number;
  total_price: number;
  total_cost: number;
  net_profit: number;
  is_posted: number;
}

function styleRtlWorksheet(ws: ExcelJS.Worksheet, headers: string[]): void {
  ws.views = [{ rightToLeft: true }];
  const headerRow = ws.addRow(headers);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.alignment = { horizontal: 'center', vertical: 'middle' };
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' },
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
}

function autoFitColumns(ws: ExcelJS.Worksheet): void {
  ws.columns.forEach((column) => {
    let maxLength = 12;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      const val = cell.value ? String(cell.value) : '';
      maxLength = Math.max(maxLength, Math.min(45, val.length + 4));
    });
    column.width = maxLength;
  });
}

export async function exportAccountingWorkbook(
  db: DatabaseManager,
  outputPath: string,
  startIso: string,
  endIso: string
): Promise<string> {
  const settings = db.getAllSettings();
  const numFmt = settings.decimals > 0 ? `#,##0.${'0'.repeat(settings.decimals)}` : '#,##0';
  const wb = new ExcelJS.Workbook();
  wb.creator = settings.storeName;
  wb.created = new Date();

  // Sheet 1: ملخص الأرباح وبنود المبيعات
  const wsSummary = wb.addWorksheet('ملخص الأرباح وبنود المبيعات');
  wsSummary.views = [{ rightToLeft: true }];

  const itemRows = db.queryAll<InvoiceItemReportRow>(
    `SELECT
      inv.invoice_number, inv.created_at, inv.customer_name, inv.is_posted,
      ii.part_name, ii.barcode, ii.oem_number, ii.car_info,
      ii.quantity, ii.returned_quantity, ii.cost_price, ii.unit_price,
      ii.discount_amount, ii.total_price, ii.total_cost, ii.net_profit
     FROM invoice_items ii
     INNER JOIN invoices inv ON inv.id = ii.invoice_id
     WHERE inv.created_at >= ? AND inv.created_at <= ? AND inv.status != 'returned'
     ORDER BY inv.created_at DESC, ii.id ASC`,
    [startIso, endIso]
  );

  const totalSales = itemRows.reduce((s, r) => s + r.total_price, 0);
  const totalCost = itemRows.reduce((s, r) => s + r.total_cost, 0);
  const totalProfit = itemRows.reduce((s, r) => s + r.net_profit, 0);

  const expensesRows = db.queryAll<Expense>(
    'SELECT * FROM expenses WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC',
    [startIso, endIso]
  );
  const totalExpenses = expensesRows.reduce((s, e) => s + e.amount, 0);

  const damagedRows = db.queryAll<DamagedItem>(
    'SELECT * FROM damaged_items WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC',
    [startIso, endIso]
  );
  const totalDamagedWriteOff = damagedRows
    .filter((d) => d.action_type === 'write_off')
    .reduce((s, d) => s + d.total_loss, 0);

  wsSummary.addRow([`${settings.storeName} - التقرير المحاسبي الشامل`]).font = { bold: true, size: 14 };
  wsSummary.addRow([`الفترة من: ${formatExcelDateTime(startIso)}`, `إلى: ${formatExcelDateTime(endIso)}`]);
  wsSummary.addRow(['إجمالي المبيعات', totalSales, 'إجمالي التكلفة', totalCost, 'إجمالي الربح', totalProfit]);
  wsSummary.addRow([
    'إجمالي المصاريف',
    totalExpenses,
    'خسائر التوالف',
    totalDamagedWriteOff,
    'صافي الدخل النهائي',
    totalProfit - totalExpenses - totalDamagedWriteOff,
  ]);
  wsSummary.addRow([]);

  styleRtlWorksheet(wsSummary, [
    'رقم الفاتورة',
    'التاريخ والوقت',
    'العميل',
    'اسم القطعة',
    'الباركود',
    'رقم OEM',
    'السيارة',
    'الكمية',
    'تكلفة الوحدة',
    'سعر البيع',
    'الخصم',
    'إجمالي البيع',
    'إجمالي التكلفة',
    'صافي الربح',
    'حالة الترحيل',
  ]);
  for (const r of itemRows) {
    const row = wsSummary.addRow([
      r.invoice_number,
      formatExcelDateTime(r.created_at),
      r.customer_name,
      r.part_name,
      r.barcode,
      r.oem_number,
      r.car_info,
      r.quantity - r.returned_quantity,
      r.cost_price,
      r.unit_price,
      r.discount_amount,
      r.total_price,
      r.total_cost,
      r.net_profit,
      r.is_posted ? 'مرحّل' : 'غير مرحل',
    ]);
    [9, 10, 11, 12, 13, 14].forEach((idx) => {
      row.getCell(idx).numFmt = numFmt;
    });
  }
  autoFitColumns(wsSummary);

  // Sheet 2: الفواتير
  const wsInvoices = wb.addWorksheet('الفواتير');
  styleRtlWorksheet(wsInvoices, [
    'رقم الفاتورة',
    'التاريخ والوقت',
    'العميل',
    'الموظف',
    'الفئة',
    'المجموع الفرعي',
    'الخصم',
    'الإجمالي',
    'التكلفة',
    'صافي الربح',
    'نقدي',
    'بطاقة',
    'CliQ',
    'ذمم/آجل',
    'الحالة',
    'الترحيل',
  ]);
  const invoices = db.queryAll<Invoice>(
    'SELECT * FROM invoices WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC',
    [startIso, endIso]
  );
  for (const inv of invoices) {
    const row = wsInvoices.addRow([
      inv.invoice_number,
      formatExcelDateTime(inv.created_at),
      inv.customer_name,
      inv.user_name,
      inv.price_tier === 'wholesale' ? 'جملة' : 'مفرق',
      inv.subtotal,
      inv.discount_amount,
      inv.total_amount,
      inv.total_cost,
      inv.net_profit,
      inv.cash_paid,
      inv.card_paid,
      inv.cliq_paid,
      inv.credit_amount,
      inv.status === 'returned' ? 'مسترجعة' : 'مكتملة',
      inv.is_posted ? 'مرحّل' : 'غير مرحل',
    ]);
    [6, 7, 8, 9, 10, 11, 12, 13, 14].forEach((idx) => {
      row.getCell(idx).numFmt = numFmt;
    });
  }
  autoFitColumns(wsInvoices);

  // Sheet 3: مخزون قطع الغيار
  const wsParts = wb.addWorksheet('مخزون قطع الغيار');
  styleRtlWorksheet(wsParts, [
    'الباركود',
    'رقم OEM',
    'اسم القطعة',
    'الشركة المصنعة',
    'التصنيف',
    'السيارة',
    'الموديل',
    'السنوات',
    'الحالة',
    'موقع الرف',
    'سعر التكلفة',
    'سعر المفرق',
    'سعر الجملة',
    'الكمية المتوفرة',
    'قيمة المخزون (تكلفة)',
  ]);
  const parts = db.queryAll<Part>('SELECT * FROM parts WHERE is_active = 1 ORDER BY name ASC');
  for (const p of parts) {
    const row = wsParts.addRow([
      p.barcode,
      p.oem_number,
      p.name,
      p.brand,
      p.category,
      p.car_make,
      p.car_model,
      p.year_range,
      p.condition,
      p.shelf_location,
      p.cost_price,
      p.retail_price,
      p.wholesale_price,
      p.is_unlimited ? 'خدمة مفتوحة' : p.quantity,
      p.is_unlimited ? 0 : p.cost_price * p.quantity,
    ]);
    [11, 12, 13, 15].forEach((idx) => {
      row.getCell(idx).numFmt = numFmt;
    });
  }
  autoFitColumns(wsParts);

  // Sheet 4: العملاء والذمم وسندات القبض
  const wsCustomers = wb.addWorksheet('العملاء وسندات القبض');
  styleRtlWorksheet(wsCustomers, [
    'اسم العميل / الورشة',
    'النوع',
    'الهاتف',
    'السيارة / الملاحظة',
    'الرصيد المستحق (الذمة)',
    'سقف الائتمان',
  ]);
  const customers = db.queryAll<Customer>('SELECT * FROM customers ORDER BY balance DESC, name ASC');
  for (const c of customers) {
    const row = wsCustomers.addRow([
      c.name,
      c.customer_type === 'workshop' ? 'ورشة/ميكانيكي' : c.customer_type === 'company' ? 'شركة' : 'فرد',
      c.phone,
      c.car_info,
      c.balance,
      c.credit_limit,
    ]);
    [5, 6].forEach((idx) => (row.getCell(idx).numFmt = numFmt));
  }
  wsCustomers.addRow([]);
  wsCustomers.addRow(['سندات القبض خلال الفترة']).font = { bold: true };
  styleRtlWorksheet(wsCustomers, ['رقم السند', 'التاريخ', 'العميل', 'المبلغ', 'طريقة الدفع', 'الموظف', 'ملاحظات']);
  const debtPayments = db.queryAll<CustomerDebtPayment>(
    `SELECT p.*, c.name as customer_name FROM customer_debt_payments p
     INNER JOIN customers c ON c.id = p.customer_id
     WHERE p.created_at >= ? AND p.created_at <= ? ORDER BY p.created_at DESC`,
    [startIso, endIso]
  );
  for (const dp of debtPayments) {
    const row = wsCustomers.addRow([
      dp.receipt_number,
      formatExcelDateTime(dp.created_at),
      dp.customer_name || '',
      dp.amount,
      dp.payment_method,
      dp.user_name,
      dp.notes,
    ]);
    row.getCell(4).numFmt = numFmt;
  }
  autoFitColumns(wsCustomers);

  // Sheet 5: المصاريف والتوالف
  const wsExpenses = wb.addWorksheet('المصاريف والتوالف');
  styleRtlWorksheet(wsExpenses, ['النوع', 'التصنيف / الإجراء', 'التفاصيل', 'التاريخ', 'المبلغ / الخسارة', 'الموظف']);
  for (const e of expensesRows) {
    const row = wsExpenses.addRow([
      'مصروف',
      e.category,
      e.description,
      formatExcelDateTime(e.created_at),
      e.amount,
      e.user_name,
    ]);
    row.getCell(5).numFmt = numFmt;
  }
  for (const d of damagedRows) {
    const row = wsExpenses.addRow([
      'تالف',
      d.action_type === 'write_off' ? 'شطب خسارة' : `إرجاع للمورد (${d.supplier_name})`,
      `${d.part_name} × ${d.quantity} — ${d.reason}`,
      formatExcelDateTime(d.created_at),
      d.total_loss,
      d.user_name,
    ]);
    row.getCell(5).numFmt = numFmt;
  }
  autoFitColumns(wsExpenses);

  // Sheet 6: الأقساط الشهرية
  const wsInstallments = wb.addWorksheet('الأقساط الشهرية');
  styleRtlWorksheet(wsInstallments, [
    'رقم العقد',
    'العميل',
    'الكفيل',
    'هاتف الكفيل',
    'الإجمالي',
    'الدفعة الأولى',
    'المبلغ المقسط',
    'المدفوع',
    'المتبقي',
    'الأشهر',
    'الحالة',
  ]);
  const plans = db.queryAll<InstallmentPlan>('SELECT * FROM installment_plans ORDER BY created_at DESC');
  for (const pl of plans) {
    const row = wsInstallments.addRow([
      pl.plan_number,
      pl.customer_name,
      pl.guarantor_name,
      pl.guarantor_phone,
      pl.total_amount,
      pl.down_payment,
      pl.financed_amount,
      pl.paid_amount,
      pl.remaining_amount,
      pl.months_count,
      pl.status === 'completed' ? 'مسدد بالكامل' : 'نشط',
    ]);
    [5, 6, 7, 8, 9].forEach((idx) => (row.getCell(idx).numFmt = numFmt));
  }
  autoFitColumns(wsInstallments);

  // Sheet 7: الموردين وفواتير الشراء
  const wsSuppliers = wb.addWorksheet('الموردين والمشتريات');
  styleRtlWorksheet(wsSuppliers, ['اسم المورد', 'الشركة', 'الهاتف', 'الرصيد المستحق للمورد']);
  const suppliers = db.queryAll<Supplier>('SELECT * FROM suppliers ORDER BY balance DESC, name ASC');
  for (const s of suppliers) {
    const row = wsSuppliers.addRow([s.name, s.company, s.phone, s.balance]);
    row.getCell(4).numFmt = numFmt;
  }
  wsSuppliers.addRow([]);
  styleRtlWorksheet(wsSuppliers, [
    'التاريخ',
    'المورد',
    'المرجع',
    'نوع الحركة',
    'الإجمالي',
    'المدفوع',
    'المتبقي',
    'ملاحظات',
  ]);
  const supInvoices = db.queryAll<SupplierInvoice>(
    `SELECT si.*, s.name as supplier_name FROM supplier_invoices si
     INNER JOIN suppliers s ON s.id = si.supplier_id
     WHERE si.created_at >= ? AND si.created_at <= ? ORDER BY si.created_at DESC`,
    [startIso, endIso]
  );
  for (const si of supInvoices) {
    const row = wsSuppliers.addRow([
      formatExcelDateTime(si.created_at),
      si.supplier_name || '',
      si.reference_number,
      si.entry_type === 'purchase' ? 'فاتورة شراء' : si.entry_type === 'payment' ? 'سداد دفعة' : 'مرتجع لمورد',
      si.total_amount,
      si.paid_amount,
      si.remaining_amount,
      si.notes,
    ]);
    [5, 6, 7].forEach((idx) => (row.getCell(idx).numFmt = numFmt));
  }
  autoFitColumns(wsSuppliers);

  await wb.xlsx.writeFile(outputPath);
  return outputPath;
}
