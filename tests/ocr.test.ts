import { describe, expect, it } from 'vitest';
import { fixAmount, fixDate, fixOcr } from '../src/parser/ocrFix';
import { parseStatement } from '../src/parser/parse';
import { layoutReport } from '../src/parser/report';
import type { Page } from '../src/parser/types';

type Row = [x: number, text: string][];

const page = (rows: Row[]): Page => ({
  words: rows.flatMap((row, i) =>
    row.map(([x, text]) => ({ text, x0: x, x1: x + text.length * 5, y: 20 + i * 14, h: 9, spaceBefore: true })),
  ),
});

const heading: Row = [[40, 'POSTING'], [100, 'TRANSACTION'], [180, 'DESCRlPTI0N'], [510, 'AM0UNT']];
const opening: Row = [[180, 'BALANCE'], [230, 'BR0UGHT'], [280, 'FORWARD'], [520, '10.00']];
const body: Row[] = [
  [[40, '010CT,'], [100, 'O1OCT'], [180, 'SECRETSHOP'], [515, '1.045.30']],
  [[40, 'I2'], [55, '0cT'], [100, '110CT'], [180, 'PRIVATEPERSON'], [520, '2O,50']],
];
const closing: Row = [[180, 'TOTAL'], [230, 'OUTSTANDING'], [290, 'BALANCE'], [510, '1,075.80']];
const statement: Row[] = [[[40, 'MAYBANK'], [100, 'AS'], [120, 'AT'], [140, '25'], [155, 'OCT'], [175, '2026']], heading, opening, ...body, closing];

const parse = (rows: Row[]) => parseStatement([fixOcr(page(rows))]);

describe('OCR corrections', () => {
  it.each([
    ['010CT', '01OCT'],
    ['O10cT.', '01OCT'],
    ['l55EP', '15SEP'],
    ['26AU6', '26AUG'],
    ['3JUN', '3JUN'],
  ])('reads the date %s as %s', (text, expected) => {
    const date = fixDate(text);
    expect(date && date.day + date.month).toBe(expected);
  });

  it.each(['GRAB', '990CT', 'SHOP', '1800', 'TOKYO'])('does not see a date in %s', (text) => {
    expect(fixDate(text)).toBeNull();
  });

  it.each([
    ['1.045.30', '1,045.30'],
    ['12,40', '12.40'],
    ['l2.4O', '12.40'],
    ['167.05)', '167.05'],
    ['(5.00)', '(5.00)'],
    ['88.00cr', '88.00CR'],
    ['1,234', '1,234'],
    ['EXAMPLE.CO', 'EXAMPLE.CO'],
  ])('reads the amount %s as %s', (text, expected) => {
    expect(fixAmount(text)).toBe(expected);
  });

  it('reads a misrecognised statement', () => {
    const result = parse(statement);
    expect(result).toMatchObject({ bank: 'Maybank', check: 'verified', warnings: [] });
    expect(result.transactions).toEqual([
      { date: '2026-10-01', postingDate: '2026-10-01', description: 'SECRETSHOP', cents: -104530 },
      { date: '2026-10-11', postingDate: '2026-10-12', description: 'PRIVATEPERSON', cents: -2050 },
    ]);
  });

  it('works out the columns when the headings are unreadable', () => {
    const result = parse(statement.filter((row) => row !== heading));
    expect(result.transactions).toHaveLength(2);
    expect(result.check).toBe('verified');
    expect(result.warnings).toEqual([expect.stringContaining('headings were not recognised')]);
  });

  it('says which lines it could not read', () => {
    const result = parse([...statement.slice(0, 4), [[40, '2#0?T'], [180, 'LOSTSHOP'], [520, '20.50']], closing]);
    expect(result.check).toBe('mismatch');
    expect(result.warnings).toEqual([expect.stringContaining('LOSTSHOP')]);
  });
});

it('keeps private details out of the layout report', () => {
  const report = layoutReport([], [page(statement)]);
  expect(report).not.toMatch(/SECRET|PRIVATE|045|75\.80|2026/);
  expect(report).toContain('180:X 515:9.999.99');
  expect(report).toContain('100:TRANSACTION');
});
