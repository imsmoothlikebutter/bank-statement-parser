import type { PDFPageProxy } from 'pdfjs-dist';
import type { Page, Word } from './types';

/** Extract positioned words from a PDF page's text layer. */
export async function pageWords(page: PDFPageProxy): Promise<Page> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const words: Word[] = [];
  let afterSpace = false;
  for (const item of content.items) {
    if (!('str' in item)) continue;
    if (!item.str.trim()) {
      afterSpace ||= item.str.length > 0;
      continue;
    }
    const [a, b, c, d, e, f] = item.transform as number[];
    const [ma, mb, mc, md, me, mf] = viewport.transform as number[];
    const dirX = ma * a + mc * b;
    const dirY = mb * a + md * b;
    // Skip sideways text, such as form codes printed up the margin.
    if (Math.abs(dirY) > Math.abs(dirX)) continue;
    const x = ma * e + mc * f + me;
    const y = mb * e + md * f + mf;
    const h = Math.hypot(ma * c + mc * d, mb * c + md * d) || item.height;
    const perChar = item.width / item.str.length;
    for (const match of item.str.matchAll(/\S+/g)) {
      const x0 = x + match.index * perChar;
      words.push({
        text: match[0],
        x0,
        x1: x0 + match[0].length * perChar,
        y,
        h,
        spaceBefore: match.index > 0 || afterSpace,
      });
    }
    afterSpace = /\s$/.test(item.str);
  }
  return { words };
}
