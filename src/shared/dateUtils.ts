/**
 * Unified local date & time utilities.
 * All timestamps in SQLite are stored in UTC ISO format (e.g. 2026-11-28T01:19:34.000Z).
 * Never slice date strings with .substring(); always parse and format using local timezone.
 */

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function nowUtcIso(): string {
  return new Date().toISOString();
}

/**
 * Safely parses UTC ISO strings, SQLite `YYYY-MM-DD HH:MM:SS` UTC strings,
 * or Date objects into a local JS Date instance.
 */
export function parseUtcDate(input: string | Date | number | null | undefined): Date | null {
  if (input === null || input === undefined || input === '') return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const trimmed = input.trim();
  if (!trimmed) return null;

  // Date-only string YYYY-MM-DD -> treat as local calendar date midnight
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, day] = trimmed.split('-').map(Number);
    const d = new Date(y, m - 1, day, 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // SQLite CURRENT_TIMESTAMP format: "YYYY-MM-DD HH:MM:SS" (UTC without Z)
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    const iso = trimmed.replace(' ', 'T') + 'Z';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // ISO string without timezone offset -> assume UTC
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    const d = new Date(trimmed + 'Z');
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats date/time for tables: `MM-DD hh:mm ص/م` using English digits.
 */
export function formatTableDateTime(input: string | Date | number | null | undefined): string {
  const d = parseUtcDate(input);
  if (!d) return '—';
  const month = pad2(d.getMonth() + 1);
  const day = pad2(d.getDate());
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? 'م' : 'ص';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minutes = pad2(d.getMinutes());
  return `${month}-${day} ${pad2(hours12)}:${minutes} ${period}`;
}

/**
 * Formats full date/time for receipts & detail modals: `YYYY-MM-DD hh:mm ص/م`
 */
export function formatFullDateTime(input: string | Date | number | null | undefined): string {
  const d = parseUtcDate(input);
  if (!d) return '—';
  const year = d.getFullYear();
  const month = pad2(d.getMonth() + 1);
  const day = pad2(d.getDate());
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? 'م' : 'ص';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minutes = pad2(d.getMinutes());
  return `${year}-${month}-${day} ${pad2(hours12)}:${minutes} ${period}`;
}

/**
 * Formats date/time for Excel exports: `YYYY-MM-DD HH:MM:SS` in local timezone.
 */
export function formatExcelDateTime(input: string | Date | number | null | undefined): string {
  const d = parseUtcDate(input);
  if (!d) return '';
  const year = d.getFullYear();
  const month = pad2(d.getMonth() + 1);
  const day = pad2(d.getDate());
  const hours = pad2(d.getHours());
  const minutes = pad2(d.getMinutes());
  const seconds = pad2(d.getSeconds());
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

/**
 * Returns local calendar date string `YYYY-MM-DD` for date filters (unaffected by UTC midnight shift).
 */
export function toLocalDateString(input: string | Date | number = new Date()): string {
  const d = parseUtcDate(input);
  if (!d) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Given a local `YYYY-MM-DD` string, returns UTC ISO start and end bounds
 * corresponding to local 00:00:00.000 and 23:59:59.999.
 */
export function getLocalDayBoundsUtc(localDateStr: string): { startIso: string; endIso: string } {
  const parts = localDateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    const now = new Date();
    const fallbackStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const fallbackEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { startIso: fallbackStart.toISOString(), endIso: fallbackEnd.toISOString() };
  }
  const [y, m, d] = parts;
  const start = new Date(y, m - 1, d, 0, 0, 0, 0);
  const end = new Date(y, m - 1, d, 23, 59, 59, 999);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/**
 * Returns UTC ISO bounds for preset report ranges relative to local time.
 */
export function getPresetRangeUtc(
  preset: 'today' | '48h' | 'week' | 'month' | 'custom',
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): { startIso: string; endIso: string; startDateLocal: string; endDateLocal: string } {
  const todayLocal = toLocalDateString(now);

  if (preset === 'today') {
    const bounds = getLocalDayBoundsUtc(todayLocal);
    return { ...bounds, startDateLocal: todayLocal, endDateLocal: todayLocal };
  }

  if (preset === '48h') {
    const start = new Date(now.getTime() - 48 * 60 * 60 * 1000);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      startDateLocal: toLocalDateString(start),
      endDateLocal: todayLocal,
    };
  }

  if (preset === 'week') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      startDateLocal: toLocalDateString(start),
      endDateLocal: todayLocal,
    };
  }

  if (preset === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      startDateLocal: toLocalDateString(start),
      endDateLocal: todayLocal,
    };
  }

  const sLocal = customStart || todayLocal;
  const eLocal = customEnd || sLocal;
  const sBounds = getLocalDayBoundsUtc(sLocal);
  const eBounds = getLocalDayBoundsUtc(eLocal);
  return {
    startIso: sBounds.startIso,
    endIso: eBounds.endIso,
    startDateLocal: sLocal,
    endDateLocal: eLocal,
  };
}

/**
 * Adds months to a local YYYY-MM-DD date string safely (clamping end-of-month).
 */
export function addMonthsToLocalDate(localDateStr: string, months: number): string {
  const [y, m, d] = localDateStr.split('-').map(Number);
  const target = new Date(y, (m - 1) + months, 1);
  const maxDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d || 1, maxDay));
  return toLocalDateString(target);
}
