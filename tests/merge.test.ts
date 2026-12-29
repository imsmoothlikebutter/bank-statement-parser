import { expect, it } from 'vitest';
import { mergeOcr } from '../src/parser/merge';

const word = (text: string, x0: number, x1: number, y: number) => ({ text, x0, x1, y, h: 9 });

it('prefers PDF text and fills only the gaps from OCR', () => {
  const text = { words: [word('01OCT', 40, 70, 100), word('12.40', 530, 555, 100)] };
  const ocr = { words: [word('010CT', 41, 69, 101), word('DATE', 40, 60, 86), word('BALANCE', 180, 220, 100)] };
  expect(mergeOcr(text, ocr).words.map((w) => w.text)).toEqual(['01OCT', '12.40', 'DATE', 'BALANCE']);
});
