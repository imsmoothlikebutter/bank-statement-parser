import type { Page } from './types';

/** Pages with less text than this are treated as pictures. Some scans carry a small text stamp. */
const PICTURE_WORDS = 10;
export const isPicture = (page: Page) => page.words.length < PICTURE_WORDS;

/** Keep the PDF's own text, which is exact, and add OCR words only where the PDF has no text. */
export function mergeOcr(text: Page, ocr: Page): Page {
  const extra = ocr.words.filter(
    (word) =>
      !text.words.some(
        (known) =>
          Math.abs(known.y - word.y) < Math.max(known.h, word.h) * 0.7 &&
          word.x0 < known.x1 + known.h * 0.5 &&
          word.x1 > known.x0 - known.h * 0.5,
      ),
  );
  return { words: [...text.words, ...extra] };
}
