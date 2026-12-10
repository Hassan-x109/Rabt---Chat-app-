/**
 * Section 4.2 OTP leak check (outgoing):
 * Looks like an OTP when it contains a standalone 4-8 digit number
 * (not part of a longer number or hyphenated CNIC) AND either:
 *   - whole message is 20 characters or fewer, OR
 *   - contains otp, code, pin, verification, verify, or Urdu کوڈ
 */
const STANDALONE_4_TO_8_DIGIT = /(?<![\d-])\d{4,8}(?![\d-])/;
const SPACED_4_TO_8_DIGIT = /(?<![\d-])(?:\d\s+){3,7}\d(?![\d-])/;
const OTP_KEYWORD = /\b(?:otp|code|pin|verification|verify)\b|کوڈ|او\s*ٹی\s*پی|پن|ویریفیکیشن|تصدیقی/i;

function normalizeDigits(input: string): string {
  return input
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

export function looksLikeOtpLeak(text: string): boolean {
  if (!text) return false;
  const trimmed = normalizeDigits(text).trim();
  if (!trimmed) return false;

  const hasKeyword = OTP_KEYWORD.test(trimmed);
  if (hasKeyword && (STANDALONE_4_TO_8_DIGIT.test(trimmed) || SPACED_4_TO_8_DIGIT.test(trimmed))) {
    return true;
  }

  return trimmed.length <= 20 && STANDALONE_4_TO_8_DIGIT.test(trimmed);
}
