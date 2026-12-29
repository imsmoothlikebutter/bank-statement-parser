import { toLines } from './lines';
import { fixDate, KEYWORDS } from './ocrFix';
import type { Page } from './types';

const SAFE = new RegExp(
  `^(${KEYWORDS.join('|')}|date|trans|post|posted|details?|debits?|credits?|total|sub|subtotal|sub-total|new|current|due|payment|minimum|period|page|of|to|as|at|on|in|end|b/f|c/f|sgd|s\\$|\\(s\\$\\)|\\(sgd\\)|cr|dr|usd|account|card|limit|maybank|uob|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)[:.,]?$`,
  'i',
);

/**
 * Describe a statement's layout without its contents, so a person can share it when something is misread.
 * Every digit becomes 9 and every word that is not standard statement wording becomes X.
 */
export function layoutReport(text: Page[], ocr: (Page | null)[]): string {
  const parts = [describe('PDF text', text)];
  if (ocr.some(Boolean)) parts.push(describe('OCR', ocr));
  return parts.join('\n\n');
}

function describe(title: string, pages: (Page | null)[]): string {
  const lines = toLines(pages.map((page) => page ?? { words: [] }));
  const out = [`${title}: ${pages.map((p, i) => p ? `page ${i + 1} has ${p.words.length} words` : `page ${i + 1} not needed`).join(', ') || 'no pages'}`];
  let page = -1;
  let last = '';
  let repeats = 0;
  const flush = () => {
    if (repeats) out.push(`  (${repeats} more like this)`);
    repeats = 0;
  };
  for (const line of lines) {
    if (line.page !== page) {
      flush();
      page = line.page;
      last = '';
      out.push(`-- page ${page + 1}`);
    }
    const shape = line.words.map((w) => mask(w.text)).join(' ');
    // Compare without amounts' lengths so that ordinary rows collapse into one.
    const kind = shape.replace(/[9,]+/g, '9').replace(/X( X)+/g, 'X');
    if (kind === last) {
      repeats++;
      continue;
    }
    flush();
    last = kind;
    out.push(line.words.map((w) => `${Math.round(w.x0)}:${mask(w.text)}`).join(' '));
  }
  flush();
  return out.join('\n');
}

export function mask(word: string): string {
  if (SAFE.test(word)) return word;
  const digits = word.replace(/\d/g, '9');
  // Keep how a date was misread ("010CT"), as that is what needs fixing. The day is masked.
  if (fixDate(word)) return `${digits.slice(0, -3)}${word.slice(-3)}`;
  return digits.replace(/\p{L}[\p{L}\p{M}]*/gu, (letters) => (/^(CR|DR)$/i.test(letters) ? letters : 'X')).replace(/[^\x20-\x7e]/g, '?');
}
