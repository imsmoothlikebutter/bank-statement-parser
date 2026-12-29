import type { Transaction } from './types';

export function toCsv(transactions: Transaction[]): string {
  const rows = transactions.map((t) => [formatDate(t.date), formatDate(t.postingDate), safeText(t.description), formatCents(t.cents)]);
  return [['Transaction Date', 'Posting Date', 'Description', 'Amount'], ...rows].map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';
}

/** 2026-01-05 -> 05/01/2026 */
export const formatDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');

/** Parse a day-first date that a person types, such as 5/1/2026. Returns null if it is not a real date. */
export function parseDate(text: string): string | null {
  const match = text.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/);
  if (!match) return null;
  const [day, month] = [match[1].padStart(2, '0'), match[2].padStart(2, '0')];
  const iso = `${match[3].padStart(4, '20')}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Parse what a person types into an amount cell. Returns null if it is not a valid amount. */
export function parseCents(text: string): number | null {
  const match = text.trim().replace(/,/g, '').match(/^([+-])?\$?(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return match[1] === '-' && cents ? -cents : cents;
}

/** Spreadsheets run cells starting with these characters as formulas. */
const safeText = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

const quote = (cell: string) => (/[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell);
