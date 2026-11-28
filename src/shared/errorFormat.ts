const HAS_ARABIC_REGEX = /[\u0600-\u06FF]/;
const IPC_PREFIX_REGEX = /^(?:Error\s+invoking\s+remote\s+method\s+'[^']+'\s*:\s*)+/i;
const JS_ERROR_PREFIX_REGEX = /^(?:(?:TypeError|RangeError|ReferenceError|SyntaxError|Error)\s*:\s*)+/i;

function extractRawMessage(err: unknown): string {
  if (typeof err === 'string') return err.trim();
  if (err instanceof Error) return (err.message || '').trim();
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message?: unknown }).message ?? '').trim();
  }
  return '';
}

export function stripTechnicalErrorWrappers(raw: string): string {
  let msg = raw.trim();
  // Remove multi-line stack traces if present
  const firstLine = msg.split(/\r?\n/)[0]?.trim() || msg;
  msg = firstLine;
  for (let i = 0; i < 4; i++) {
    const next = msg
      .replace(IPC_PREFIX_REGEX, '')
      .replace(JS_ERROR_PREFIX_REGEX, '')
      .trim();
    if (next === msg) break;
    msg = next;
  }
  return msg;
}

export function isPrintCanceledMessage(rawOrCleaned: unknown): boolean {
  const msg = stripTechnicalErrorWrappers(extractRawMessage(rawOrCleaned)).toLowerCase();
  return msg.includes('print job canceled') || msg === 'canceled' || msg === 'cancelled';
}

export function formatUserError(
  err: unknown,
  fallback = 'تعذر إتمام العملية، يرجى المحاولة مرة أخرى'
): string {
  const raw = extractRawMessage(err);
  if (!raw) return fallback;

  const cleaned = stripTechnicalErrorWrappers(raw);
  if (!cleaned) return fallback;

  const lower = cleaned.toLowerCase();

  if (lower.includes('print job canceled') || lower === 'canceled' || lower === 'cancelled') {
    return 'تم إلغاء الطباعة';
  }
  if (
    lower.includes('no default printer') ||
    lower.includes('invalid printer') ||
    lower.includes('printer')
  ) {
    return 'لم يتم العثور على طابعة جاهزة — تأكد من توصيل الطابعة';
  }
  if (lower.includes('failed to print') || lower.includes('print failed')) {
    return 'تعذرت الطباعة — تأكد من جاهزية الطابعة';
  }
  if (lower.includes('enoent') || lower.includes('no such file')) {
    return 'الملف المطلوب غير موجود';
  }
  if (lower.includes('eperm') || lower.includes('ebusy') || lower.includes('eacces')) {
    return 'الملف قيد الاستخدام حالياً أو تعذر الوصول إليه';
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return 'تعذر الاتصال بالإنترنت، يرجى المحاولة لاحقاً';
  }
  if (lower.includes('sqlite') || lower.includes('unique constraint') || lower.includes('constraint failed')) {
    return 'البيانات المدخلة مسجلة مسبقاً أو غير صالحة';
  }

  // If the remaining message contains Arabic text, it came from our Arabic validation/handlers.
  if (HAS_ARABIC_REGEX.test(cleaned)) {
    return cleaned;
  }

  // Never display raw English system codes or stack messages to the user.
  return fallback;
}
