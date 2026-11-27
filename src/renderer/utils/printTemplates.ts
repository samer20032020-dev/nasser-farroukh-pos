import JsBarcode from 'jsbarcode';
import { formatFullDateTime } from '../../shared/dateUtils';
import { formatMoney } from '../../shared/formatters';
import { Customer, CustomerDebtPayment, InvoiceWithItems, Part, StoreSettings } from '../../shared/types';

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildThermalInvoiceHtml(invoice: InvoiceWithItems, settings: StoreSettings): string {
  const widthCss = settings.printerPaperWidth === '58mm' ? '54mm' : '74mm';
  const fmt = (n: number) => formatMoney(n, settings.currency, settings.decimals, false);

  const itemsRows = invoice.items
    .map(
      (item) => `
      <tr>
        <td style="padding:3px 0;text-align:right;">
          <div style="font-weight:700;">${escapeHtml(item.part_name)}</div>
          ${item.oem_number ? `<div style="font-size:10px;color:#444;font-family:monospace;">OEM: ${escapeHtml(item.oem_number)}</div>` : ''}
        </td>
        <td style="padding:3px 4px;text-align:center;font-family:monospace;">${item.quantity}</td>
        <td style="padding:3px 4px;text-align:center;font-family:monospace;">${fmt(item.unit_price)}</td>
        <td style="padding:3px 0;text-align:left;font-family:monospace;font-weight:700;">${fmt(item.total_price)}</td>
      </tr>`
    )
    .join('');

  const payLabels: Record<string, string> = {
    cash: 'نقدي',
    card: 'بطاقة',
    cliq: 'CliQ',
    credit: 'ذمم / آجل',
    split: 'دفع مقسم',
  };

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>
  @page { margin: 0; }
  body {
    width: ${widthCss};
    margin: 0 auto;
    padding: 6px;
    font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
    font-size: 12px;
    color: #000;
    direction: rtl;
  }
  .mono { font-family: Consolas, monospace; direction: ltr; unicode-bidi: isolate; }
  .line { border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th { border-bottom: 1px solid #000; padding: 3px 0; text-align: right; }
</style>
</head>
<body>
  <div style="text-align:center;">
    <div style="font-size:15px;font-weight:800;">${escapeHtml(settings.storeName)}</div>
    ${settings.storeAddress ? `<div style="font-size:11px;">${escapeHtml(settings.storeAddress)}</div>` : ''}
    ${settings.storePhone ? `<div style="font-size:11px;" class="mono">${escapeHtml(settings.storePhone)}</div>` : ''}
    ${settings.taxNumber ? `<div style="font-size:10px;">الرقم الضريبي: <span class="mono">${escapeHtml(settings.taxNumber)}</span></div>` : ''}
  </div>
  <div class="line"></div>
  <div style="font-size:11px;display:flex;justify-content:space-between;">
    <span>رقم الفاتورة:</span>
    <span class="mono" style="font-weight:700;">${escapeHtml(invoice.invoice_number)}</span>
  </div>
  <div style="font-size:11px;display:flex;justify-content:space-between;">
    <span>التاريخ:</span>
    <span class="mono">${escapeHtml(formatFullDateTime(invoice.created_at))}</span>
  </div>
  <div style="font-size:11px;display:flex;justify-content:space-between;">
    <span>العميل:</span>
    <span>${escapeHtml(invoice.customer_name)}</span>
  </div>
  <div style="font-size:11px;display:flex;justify-content:space-between;">
    <span>البائع:</span>
    <span>${escapeHtml(invoice.user_name)}</span>
  </div>
  <div class="line"></div>
  <table>
    <thead>
      <tr>
        <th>الصنف</th>
        <th style="text-align:center;">كمية</th>
        <th style="text-align:center;">سعر</th>
        <th style="text-align:left;">إجمالي</th>
      </tr>
    </thead>
    <tbody>
      ${itemsRows}
    </tbody>
  </table>
  <div class="line"></div>
  <div style="font-size:12px;">
    <div style="display:flex;justify-content:space-between;">
      <span>المجموع:</span>
      <span class="mono">${fmt(invoice.subtotal)} ${escapeHtml(settings.currency)}</span>
    </div>
    ${
      invoice.discount_amount > 0
        ? `<div style="display:flex;justify-content:space-between;">
             <span>الخصم:</span>
             <span class="mono">-${fmt(invoice.discount_amount)} ${escapeHtml(settings.currency)}</span>
           </div>`
        : ''
    }
    <div style="display:flex;justify-content:space-between;font-size:14px;font-weight:800;margin-top:3px;">
      <span>الصافي المطلوب:</span>
      <span class="mono">${fmt(invoice.total_amount)} ${escapeHtml(settings.currency)}</span>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:11px;margin-top:3px;">
      <span>طريقة الدفع:</span>
      <span>${payLabels[invoice.payment_method] || invoice.payment_method}</span>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:11px;">
      <span>المدفوع:</span>
      <span class="mono">${fmt(invoice.paid_amount)} ${escapeHtml(settings.currency)}</span>
    </div>
    ${
      invoice.remaining_amount > 0
        ? `<div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;">
             <span>المتبقي (ذمة):</span>
             <span class="mono">${fmt(invoice.remaining_amount)} ${escapeHtml(settings.currency)}</span>
           </div>`
        : ''
    }
  </div>
  <div class="line"></div>
  <div style="text-align:center;font-size:10px;line-height:1.4;">
    ${escapeHtml(settings.receiptFooter)}
  </div>
</body>
</html>`;
}

export function buildBarcodeLabelHtml(part: Part, settings: StoreSettings, copies = 1): string {
  const svgDoc = document.implementation.createDocument('http://www.w3.org/2000/svg', 'svg', null);
  const svgEl = svgDoc.documentElement;
  JsBarcode(svgEl, part.barcode, {
    format: 'CODE128',
    width: 1.6,
    height: 38,
    displayValue: true,
    fontSize: 11,
    margin: 2,
  });
  const svgMarkup = new XMLSerializer().serializeToString(svgEl);
  const priceText = formatMoney(part.retail_price, settings.currency, settings.decimals, true);
  const carLine = [part.car_make, part.car_model, part.year_range].filter(Boolean).join(' ');

  const labels = Array.from({ length: Math.max(1, copies) })
    .map(
      () => `
      <div class="label">
        <div class="store">${escapeHtml(settings.storeName)}</div>
        <div class="name">${escapeHtml(part.name)}</div>
        <div class="meta">
          ${part.oem_number ? `<span>OEM: ${escapeHtml(part.oem_number)}</span>` : ''}
          ${carLine ? `<span>${escapeHtml(carLine)}</span>` : ''}
        </div>
        <div class="barcode">${svgMarkup}</div>
        <div class="footer">
          <span class="shelf">${part.shelf_location ? `رف: ${escapeHtml(part.shelf_location)}` : ''}</span>
          <span class="price">${escapeHtml(priceText)}</span>
        </div>
      </div>`
    )
    .join('');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>
  @page { margin: 0; }
  body { margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #000; }
  .label {
    width: 50mm;
    min-height: 28mm;
    padding: 2mm;
    box-sizing: border-box;
    page-break-after: always;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    text-align: center;
  }
  .store { font-size: 8px; font-weight: 700; }
  .name { font-size: 10px; font-weight: 800; line-height: 1.2; margin: 1px 0; }
  .meta { font-size: 8px; color: #222; display: flex; justify-content: center; gap: 6px; }
  .barcode svg { max-width: 100%; height: auto; }
  .footer { display: flex; justify-content: space-between; font-size: 9px; font-weight: 800; padding: 0 2px; }
  .price { font-family: Consolas, monospace; direction: ltr; }
</style>
</head>
<body>${labels}</body>
</html>`;
}

export function buildDebtReceiptHtml(
  payment: CustomerDebtPayment,
  customer: Customer,
  settings: StoreSettings
): string {
  const widthCss = settings.printerPaperWidth === '58mm' ? '54mm' : '74mm';
  const amountStr = formatMoney(payment.amount, settings.currency, settings.decimals, true);
  const balanceStr = formatMoney(customer.balance, settings.currency, settings.decimals, true);

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<style>
  @page { margin: 0; }
  body { width: ${widthCss}; margin: 0 auto; padding: 8px; font-family: 'Segoe UI', Tahoma, Arial, sans-serif; font-size: 12px; direction: rtl; }
  .mono { font-family: Consolas, monospace; direction: ltr; unicode-bidi: isolate; }
  .line { border-top: 1px dashed #000; margin: 6px 0; }
</style>
</head>
<body>
  <div style="text-align:center;">
    <div style="font-size:15px;font-weight:800;">${escapeHtml(settings.storeName)}</div>
    <div style="font-size:13px;font-weight:700;margin-top:2px;">سند قبض ذمم</div>
  </div>
  <div class="line"></div>
  <div style="display:flex;justify-content:space-between;"><span>رقم السند:</span><span class="mono">${escapeHtml(payment.receipt_number)}</span></div>
  <div style="display:flex;justify-content:space-between;"><span>التاريخ:</span><span class="mono">${escapeHtml(formatFullDateTime(payment.created_at))}</span></div>
  <div style="display:flex;justify-content:space-between;"><span>العميل:</span><span>${escapeHtml(customer.name)}</span></div>
  <div style="display:flex;justify-content:space-between;font-weight:800;font-size:14px;margin-top:4px;"><span>المبلغ المقبوض:</span><span class="mono">${escapeHtml(amountStr)}</span></div>
  <div style="display:flex;justify-content:space-between;"><span>الرصيد المتبقي:</span><span class="mono">${escapeHtml(balanceStr)}</span></div>
  <div class="line"></div>
  <div style="text-align:center;font-size:10px;">المستلم: ${escapeHtml(payment.user_name)}</div>
</body>
</html>`;
}
