import type { Page, Word } from './types';
import { toLines, type Line } from './lines';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Words the parser relies on. OCR misreadings of these are corrected on lines that are not transactions. */
export const KEYWORDS = [
  'description', 'particulars', 'transaction', 'posting', 'amount', 'balance', 'withdrawal', 'withdrawals',
  'deposit', 'deposits', 'statement', 'previous', 'outstanding', 'opening', 'closing', 'brought', 'carried', 'forward',
];

const asDigits = (text: string) =>
  text.replace(/[OoQD]/g, '0').replace(/[Il|!]/g, '1').replace(/[Zz]/g, '2').replace(/[Ss]/g, '5').replace(/B/g, '8');
const asLetters = (text: string) =>
  text.toUpperCase().replace(/0|Q/g, 'O').replace(/5|\$/g, 'S').replace(/8/g, 'B').replace(/6/g, 'G').replace(/4/g, 'A').replace(/[1|!]/g, 'L');

function month(text: string): string | null {
  const letters = asLetters(text);
  if (MONTHS.includes(letters)) return letters;
  return letters === 'LAN' || letters === 'LUN' || letters === 'LUL' ? `J${letters.slice(1)}` : null;
}

/** "010CT," -> "01OCT". Returns null if the text cannot be a day and month. */
export function fixDate(text: string): { day: string; month: string } | null {
  const clean = text.replace(/^[^A-Za-z0-9|!]+|[^A-Za-z0-9|!]+$/g, '');
  const match = clean.match(/^(.{1,2}?)[ .-]?([A-Za-z0-9$|!]{3})$/);
  if (!match || !/^\d{1,2}$/.test(asDigits(match[1]))) return null;
  const name = month(match[2]);
  const day = asDigits(match[1]);
  return name && +day >= 1 && +day <= 31 ? { day, month: name } : null;
}

/** "1.045.30" -> "1,045.30", "12,40" -> "12.40", "l2.4O" -> "12.40" */
export function fixAmount(text: string): string {
  const match = text.match(/^([^\dA-Za-z(+-]*)([(+-]?)(?:S?\$)?([\dOoIl|S]{1,3}(?:[.,][\dOoIl|S]{3})*|[\dOoIl|S]+)[.,]([\dOoIl|S]{2})(\)?)(CR|DR)?[^\dA-Za-z)]*$/i);
  if (!match || !/\d/.test(match[3] + match[4])) return text;
  const [, , open, whole, fraction, close, sign = ''] = match;
  // A stray bracket on one side only is noise, not a negative amount.
  const brackets = open === '(' && close;
  return `${open === '(' && !brackets ? '' : open}${asDigits(whole).replace(/\./g, ',')}.${asDigits(fraction)}${brackets ? ')' : ''}${sign.toUpperCase()}`;
}

/** Same length with one or two wrong letters. Longer words may have more. */
function fixKeyword(text: string): string {
  const lower = text.toLowerCase().replace(/[^a-z0-9|!$]/g, '');
  if (lower.length < 6) return text;
  const allowed = lower.length >= 9 ? 2 : 1;
  const found = KEYWORDS.find(
    (word) => word.length === lower.length && [...word].filter((c, i) => c !== lower[i]).length <= allowed,
  );
  return found ? found.toUpperCase() : text;
}

/** Correct the usual OCR mistakes, but only where the position on the line says what the text must be. */
export function fixOcr(page: Page): Page {
  return { words: toLines([page]).flatMap(fixLine) };
}

function fixLine(line: Line): Word[] {
  // Specks and table borders come out as stray punctuation.
  const words = line.words.filter((w) => /[A-Za-z0-9]/.test(w.text) || /^[+-]$/.test(w.text)).map((w) => ({ ...w, spaceBefore: true }));

  let at = 0;
  for (let dates = 0; dates < 2 && at < words.length; dates++) {
    const whole = fixDate(words[at].text);
    const split = !whole && words[at + 1] && words[at].text.length <= 3 ? fixDate(`${words[at].text} ${words[at + 1].text}`) : null;
    if (whole) {
      words[at].text = `${whole.day}${whole.month}`;
      at += 1;
    } else if (split) {
      words[at].text = split.day;
      words[at + 1].text = split.month;
      at += 2;
    } else break;
  }

  const first = Math.max(at, words.length - 4);
  for (let i = words.length - 1; i >= first; i--) {
    const previous = words[i - 1];
    // "1,234 .56" and "1, 234.56" are one amount read as two words.
    if (
      i > first &&
      /^[\d,.]+$/.test(previous.text) &&
      (/^[.,]\d{2}(CR|DR)?$/i.test(words[i].text) || (/[.,]$/.test(previous.text) && /^\d[\d.,]*(CR|DR)?$/i.test(words[i].text))) &&
      words[i].x0 - previous.x1 < line.h
    ) {
      previous.text += words[i].text;
      previous.x1 = words[i].x1;
      words.splice(i, 1);
      continue;
    }
    words[i].text = fixAmount(words[i].text);
  }

  if (!at) for (const word of words) word.text = fixKeyword(word.text);
  return words;
}
