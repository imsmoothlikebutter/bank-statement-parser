import { describe, expect, it } from 'vitest';
import { formatCents, formatDate, parseCents, parseDate, toCsv } from '../src/parser/csv';
import { findStatementDate, leadingDate, toIso } from '../src/parser/values';

describe('dates', () => {
  it.each([
    ['02 Jan LUNCH', { day: 2, month: 1 }, 2],
    ['02JAN LUNCH', { day: 2, month: 1 }, 1],
    ['02 Jan 2026 LUNCH', { day: 2, month: 1, year: 2026 }, 3],
    ['02-Jan-26 LUNCH', { day: 2, month: 1, year: 2026 }, 1],
    ['03/04 LUNCH', { day: 3, month: 4 }, 1],
    ['03/04/26 LUNCH', { day: 3, month: 4, year: 2026 }, 1],
    ['02 Jan 24 HOUR FITNESS', { day: 2, month: 1 }, 2],
  ])('reads %s', (text, date, words) => {
    expect(leadingDate(text)).toEqual({ date: expect.objectContaining(date), words });
  });

  it.each(['31 Feb X', '04/13 X', '1234 X', '10 Marina Blvd'])('rejects or limits %s', (text) => {
    // "10 Marina" must not be read as 10 March
    expect(leadingDate(text)).toBeNull();
  });

  it('finds the statement end date', () => {
    expect(findStatementDate('Period: 01 Dec 2025 to 31 Dec 2025')).toEqual({ day: 31, month: 12, year: 2025 });
    expect(findStatementDate('Due 02 FEB 2026 Statement Date 12 JAN 2026')).toEqual({ day: 12, month: 1, year: 2026 });
    expect(findStatementDate('AS AT 15 JAN 2026')).toEqual({ day: 15, month: 1, year: 2026 });
    expect(findStatementDate('nothing here')).toBeNull();
  });

  it('puts December rows of a January statement in the previous year', () => {
    const end = { day: 12, month: 1, year: 2026 };
    expect(toIso({ day: 28, month: 12 }, end)).toBe('2025-12-28');
    expect(toIso({ day: 3, month: 1 }, end)).toBe('2026-01-03');
  });
});

describe('csv', () => {
  it('quotes text and neutralises spreadsheet formulas', () => {
    const csv = toCsv([
      { date: '2026-01-02', postingDate: '2026-01-04', description: 'A, "B"', cents: -5 },
      { date: '2026-01-03', postingDate: null, description: '=HYPERLINK("x")', cents: 123456 },
    ]);
    expect(csv).toBe(
      'Transaction Date,Posting Date,Description,Amount\r\n02/01/2026,04/01/2026,"A, ""B""",-0.05\r\n03/01/2026,,"\'=HYPERLINK(""x"")",1234.56\r\n',
    );
  });

  it('reads typed dates day first', () => {
    expect(formatDate('2026-01-05')).toBe('05/01/2026');
    expect(formatDate(null)).toBe('');
    expect(parseDate('05/01/2026')).toBe('2026-01-05');
    expect(parseDate(' 5-1-26 ')).toBe('2026-01-05');
    for (const wrong of ['31/02/2026', '01/13/2026', '2026-01-05', '5/1', 'x']) expect(parseDate(wrong)).toBeNull();
  });

  it('round-trips typed amounts', () => {
    expect(parseCents('-1,234.5')).toBe(-123450);
    expect(parseCents('12')).toBe(1200);
    expect(parseCents('abc')).toBeNull();
    expect(formatCents(-7)).toBe('-0.07');
  });
});
