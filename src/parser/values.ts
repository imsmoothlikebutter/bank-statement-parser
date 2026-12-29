import type { Word } from './types';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';

export interface DayMonth {
  day: number;
  month: number;
  year?: number;
}

const fullYear = (text: string) => (text.length === 2 ? 2000 + Number(text) : Number(text));

function valid(date: DayMonth): DayMonth | null {
  const { day, month, year = 2024 } = date; // 2024 is a leap year, so 29 Feb is allowed
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCMonth() === month - 1 && check.getUTCDate() === day ? date : null;
}

// An optional leading letter covers codes some card statements print before the day.
const NAMED = new RegExp(
  `^[a-z]?(\\d{1,2})[ /.-]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:[ ,/.-]{0,2}(20\\d{2})|[/.'-]?(\\d{2}))?(?=\\s|$)`,
  'i',
);
const NAMED_SPACED_YY = new RegExp(
  `^(\\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec) (\\d{2})(?=\\s|$)(?! ${MONTH})`,
  'i',
);
const NUMERIC = /^(\d{1,2})[/-](\d{1,2})(?:[/-](20\d{2}|\d{2}))?(?=\s|$)/;

/** "02 Jan 24", which is ambiguous with "02 Jan" followed by "24 HOUR FITNESS". "20 DEC 20 DEC" is two dates. */
export const hasSpacedShortYear = (text: string) => NAMED_SPACED_YY.test(text);

/** Read a date at the start of `text`. Singapore statements are always day first. */
export function leadingDate(text: string, spacedShortYear = false): { date: DayMonth; words: number } | null {
  let match = spacedShortYear ? text.match(NAMED_SPACED_YY) : null;
  let date: DayMonth | null = null;
  if (match) {
    date = { day: +match[1], month: monthNumber(match[2]), year: fullYear(match[3]) };
  } else if ((match = text.match(NAMED))) {
    const year = match[3] ?? match[4];
    date = { day: +match[1], month: monthNumber(match[2]), year: year ? fullYear(year) : undefined };
  } else if ((match = text.match(NUMERIC))) {
    date = { day: +match[1], month: +match[2], year: match[3] ? fullYear(match[3]) : undefined };
  }
  if (!match || !date || !valid(date)) return null;
  return { date, words: match[0].split(' ').length };
}

const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

const FULL_DATE = `(?:\\d{1,2}[ /.-]?${MONTH}[ ,/.-]{0,2}20\\d{2}|\\d{1,2}[/-]\\d{1,2}[/-](?:20)?\\d{2})(?!\\d)`;
const DATE_CONTEXTS = [
  new RegExp(`period.{0,40}?${FULL_DATE}\\s*(?:to|-|–)\\s*(${FULL_DATE})`, 'i'),
  new RegExp(`statement\\s+date.{0,120}?(${FULL_DATE})`, 'i'),
  new RegExp(`as\\s+(?:at|of)\\s*:?\\s*(${FULL_DATE})`, 'i'),
  new RegExp(`${FULL_DATE}\\s*(?:to|-|–)\\s*(${FULL_DATE})`, 'i'),
  new RegExp(`(${FULL_DATE})`, 'i'),
];

/** The date the statement ends on, used to work out the year of "02 Jan" style dates. */
export function findStatementDate(text: string): Required<DayMonth> | null {
  for (const pattern of DATE_CONTEXTS) {
    const match = text.match(pattern);
    if (!match) continue;
    const found = match.find((part, i) => i > 0 && part && /\d/.test(part));
    const date = found && fullDate(found);
    if (date) return date;
  }
  return null;
}

function fullDate(text: string): Required<DayMonth> | null {
  const named = text.match(new RegExp(`(\\d{1,2})[ /.-]?${MONTH}[ ,/.-]{0,2}(20\\d{2})`, 'i'));
  const numeric = text.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  const date = named
    ? { day: +named[1], month: monthNumber(named[2]), year: +named[3] }
    : numeric && { day: +numeric[1], month: +numeric[2], year: fullYear(numeric[3]) };
  return date && valid(date) ? date : null;
}

const DAY = 86_400_000;
const utc = (d: Required<DayMonth>) => Date.UTC(d.year, d.month - 1, d.day);

export function toIso(date: DayMonth, statementEnd: Required<DayMonth>): string {
  let year = date.year;
  if (year === undefined) {
    year = statementEnd.year;
    // A December row on a January statement belongs to the previous year.
    if (utc({ ...date, year }) > utc(statementEnd) + 10 * DAY) year -= 1;
  }
  return `${year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

export interface Money {
  /** Always positive. */
  cents: number;
  sign: 'credit' | 'debit' | null;
  x0: number;
  x1: number;
  /** Position of the amount among the row's words. */
  index: number;
}

const AMOUNT = /^(\()?([+-])?(?:S?\$)?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(\))?(CR|DR|DB|\+|-)?$/i;
const SIGN = /^(CR|DR|DB|\+|-)$/i;

function readAmount(word: Word, index: number): Money | null {
  const match = word.text.match(AMOUNT);
  if (!match) return null;
  const [, open, prefix, whole, fraction, , suffix] = match;
  const mark = (suffix ?? prefix ?? (open ? '-' : '')).toUpperCase();
  return {
    cents: Number(whole.replace(/,/g, '')) * 100 + Number(fraction),
    sign: signOf(mark),
    x0: word.x0,
    x1: word.x1,
    index,
  };
}

const signOf = (mark: string): Money['sign'] =>
  mark === 'CR' || mark === '+' ? 'credit' : mark ? 'debit' : null;

/** Amounts at the end of a row, left to right. */
export function trailingAmounts(words: Word[]): Money[] {
  const amounts: Money[] = [];
  let i = words.length;
  while (i > 0) {
    let sign: Money['sign'] = null;
    let at = i - 1;
    if (SIGN.test(words[at].text) && at > 0) sign = signOf(words[at--].text.toUpperCase());
    const amount = readAmount(words[at], at);
    if (!amount) break;
    amounts.unshift({ ...amount, sign: sign ?? amount.sign });
    i = at;
  }
  return amounts;
}
