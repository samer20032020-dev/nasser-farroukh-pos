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

/**
 * Normalizes digits from Arabic-Indic (٠-٩), Eastern Arabic (۰-۹),
 * and any decimal separator (., ،, ٫) into a clean ASCII decimal string.
 */
export function normalizeDecimalText(raw: string, integerOnly = false): string {
  let out = '';
  let hasDot = false;
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) {
      out += String(code - 0x0660);
    } else if (code >= 0x06f0 && code <= 0x06f9) {
      out += String(code - 0x06f0);
    } else if (code >= 48 && code <= 57) {
      out += ch;
    } else if (!integerOnly && (ch === '.' || ch === ',' || ch === '،' || ch === '٫') && !hasDot) {
      hasDot = true;
      out += '.';
    }
  }
  // Collapse redundant leading zeros ("05" -> "5") while keeping "0" and "0."
  if (out.length > 1 && out[0] === '0' && out[1] !== '.') {
    out = out.replace(/^0+(?=\d)/, '');
  }
  return out;
}
