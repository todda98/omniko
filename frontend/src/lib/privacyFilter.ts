/**
 * Local PII / Secret Redaction inlet filter.
 * Runs 100% client-side before sending prompts to external cloud APIs (opt-in).
 */

export interface RedactionResult {
  text: string;
  redactedCount: number;
  categories: string[];
}

const PATTERNS: Array<{ name: string; re: RegExp; placeholder: string }> = [
  { name: 'email', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, placeholder: '[REDACTED_EMAIL]' },
  { name: 'api_key', re: /\b(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,})\b/g, placeholder: '[REDACTED_KEY]' },
  { name: 'bearer', re: /Bearer\s+[A-Za-z0-9._-]{20,}/gi, placeholder: 'Bearer [REDACTED_TOKEN]' },
  { name: 'phone', re: /(?:\+\d{1,3}[\s-]?)?(?:\(?\d{3}\)?[\s-]?)\d{3}[\s-]?\d{4}\b/g, placeholder: '[REDACTED_PHONE]' },
];

export function redactPII(input: string): RedactionResult {
  let text = String(input || '');
  let redactedCount = 0;
  const categories: string[] = [];

  for (const p of PATTERNS) {
    const matches = text.match(p.re);
    if (matches && matches.length > 0) {
      redactedCount += matches.length;
      categories.push(p.name);
      text = text.replace(p.re, p.placeholder);
    }
  }

  return { text, redactedCount, categories };
}
