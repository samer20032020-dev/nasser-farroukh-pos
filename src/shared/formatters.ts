export function roundCurrency(value: number, decimals = 3): number {
  const factor = Math.pow(10, decimals);
  return Math.round((Number(value || 0) + Number.EPSILON) * factor) / factor;
}

export function formatMoney(
  value: number | null | undefined,
  currency = 'د.أ',
  decimals = 3,
  includeCurrency = true
): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return includeCurrency ? `${formatted} ${currency}` : formatted;
}

export function formatNumber(value: number | null | undefined, maxDecimals = 2): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function normalizePhoneForWhatsApp(phone: string, defaultCountryCode = '962'): string {
  const digits = phone.replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) return digits.slice(1);
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `${defaultCountryCode}${digits.slice(1)}`;
  return digits;
}
