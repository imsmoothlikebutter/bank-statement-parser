import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { parseStatement } from '../src/parser/parse';
import { pageWords } from '../src/parser/pdfWords';
import type { Page } from '../src/parser/types';
import { makePdf, maybankAccount, maybankCard, maybankCardOctober, uobAccount, uobCard } from './fixtures/statements';

async function parse(lines: Parameters<typeof makePdf>[0]) {
  const pdf = await getDocument({ data: await makePdf(lines), verbosity: 0 }).promise;
  const pages: Page[] = [];
  for (let n = 1; n <= pdf.numPages; n++) pages.push(await pageWords(await pdf.getPage(n)));
  return parseStatement(pages);
}

const rows = (result: Awaited<ReturnType<typeof parse>>) =>
  result.transactions.map((t) => [t.date, t.description, t.cents]);

describe('statement layouts', () => {
  it('reads a UOB card statement across pages and years', async () => {
    const result = await parse(uobCard);
    expect(result).toMatchObject({ bank: 'UOB', check: 'verified', warnings: [] });
    expect(rows(result)).toEqual([
      ['2025-12-20', 'PAYMT THRU E-BANK/HOMEB/CYBERB (EP99)', 25000],
      ['2025-12-28', 'EXAMPLE GROCER, SINGAPORE Ref No. : 70000000000000000000001', -104530],
      ['2026-01-02', 'EXAMPLE CLOUD SAN FRANCISCO USD 10.00 Ref No. : 70000000000000000000002', -1362],
    ]);
  });

  it('reads a UOB account statement', async () => {
    const result = await parse(uobAccount);
    expect(result).toMatchObject({ bank: 'UOB', check: 'verified', warnings: [] });
    expect(rows(result)).toEqual([
      ['2025-12-02', 'PAYNOW-FAST PIB0000000000000001 MAYBANK EXAMPLE PERSON', -2050],
      ['2025-12-24', 'Inward CR - GIRO EXAMPLE EMPLOYER PTE LTD', 300000],
      ['2025-12-31', 'Interest Credit', 17],
    ]);
  });

  it('reads a Maybank card statement', async () => {
    const result = await parse(maybankCard);
    expect(result).toMatchObject({ bank: 'Maybank', check: 'verified', warnings: [] });
    expect(rows(result)).toEqual([
      ['2025-12-21', 'EXAMPLE CAFE SINGAPORE', -1240],
      ['2026-01-05', 'PAYMENT RECEIVED - THANK YOU', 8800],
    ]);
  });

  it('reads October rows on a Maybank card statement', async () => {
    const result = await parse(maybankCardOctober);
    expect(result.check).toBe('verified');
    expect(result.transactions.map((t) => t.date)).toEqual(['2026-09-29', '2026-10-01', '2026-10-05', '2026-10-18']);
  });

  it('reads a Maybank account statement, including rows that share a date and balance', async () => {
    const result = await parse(maybankAccount);
    expect(result).toMatchObject({ bank: 'Maybank', check: 'verified', warnings: [] });
    expect(rows(result)).toEqual([
      ['2026-01-05', 'FAST TRANSFER FROM UOB EXAMPLE', 10000],
      ['2026-01-06', 'ATM WITHDRAWAL', -5000],
      ['2026-01-06', 'BILL PAYMENT', -2525],
    ]);
  });
});

describe('posting dates', () => {
  const posting = async (lines: typeof uobCard) => (await parse(lines)).transactions.map((t) => [t.date, t.postingDate]);

  it('keeps both dates on card statements', async () => {
    expect(await posting(uobCard)).toEqual([
      ['2025-12-20', '2025-12-20'],
      ['2025-12-28', '2025-12-30'],
      ['2026-01-02', '2026-01-03'],
    ]);
    expect(await posting(maybankCard)).toEqual([
      ['2025-12-21', '2025-12-22'],
      ['2026-01-05', '2026-01-05'],
    ]);
  });

  it('follows the headings when the transaction date comes first', async () => {
    const swapped = uobCard.map((lines) =>
      lines.map((line) => line.map((cell): typeof cell => (cell[1] === 'Post' ? [40, 'Trans'] : cell[1] === 'Trans' ? [85, 'Post'] : cell))),
    );
    expect((await posting(swapped))[1]).toEqual(['2025-12-30', '2025-12-28']);
  });

  it('has none on account statements', async () => {
    expect(await posting(uobAccount)).toEqual([['2025-12-02', null], ['2025-12-24', null], ['2025-12-31', null]]);
  });
});

describe('balance check', () => {
  const without = (pages: typeof uobCard, text: string) =>
    pages.map((lines) => lines.filter((line) => !line.some((cell) => cell[1].includes(text))));

  it('flags a card statement with a missing row', async () => {
    expect((await parse(without(uobCard, 'EXAMPLE GROCER'))).check).toBe('mismatch');
  });

  it('flags an account statement with a missing row', async () => {
    expect((await parse(without(uobAccount, 'Inward CR'))).check).toBe('mismatch');
  });

  it('does not claim success when there is no opening balance', async () => {
    expect((await parse(without(uobAccount, 'BALANCE B/F'))).check).toBe('unverified');
    expect((await parse(without(maybankCard, 'BALANCE'))).check).toBe('unverified');
  });

  it('checks each account in a combined statement', async () => {
    const result = await parse([...uobAccount, ...uobAccount]);
    expect(result.check).toBe('verified');
    expect(result.transactions).toHaveLength(6);
  });

  it('warns when the bank or the year is unknown', async () => {
    const result = await parse(without(without(uobAccount, 'United'), 'Period').map((p) => p.filter((l) => !l.some((c) => c[1].includes('MAYBANK')))));
    expect(result.bank).toBeNull();
    expect(result.warnings).toHaveLength(2);
  });
});
