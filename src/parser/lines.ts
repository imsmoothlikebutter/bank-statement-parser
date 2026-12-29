import type { Page, Word } from './types';

export interface Line {
  page: number;
  y: number;
  h: number;
  words: Word[];
  text: string;
}

/** Rebuild visual lines from positioned words. */
export function toLines(pages: Page[]): Line[] {
  return pages.flatMap((page, index) => pageLines(page.words, index));
}

function pageLines(words: Word[], page: number): Line[] {
  const sorted = words.filter((w) => w.text.trim()).sort((a, b) => a.y - b.y);
  const groups: Word[][] = [];
  let y = -Infinity;
  for (const word of sorted) {
    const group = groups[groups.length - 1];
    if (group && word.y - y <= Math.min(word.h, group[0].h) * 0.45) {
      group.push(word);
    } else {
      groups.push([word]);
      y = word.y;
    }
  }
  return groups.map((group) => {
    const joined = joinFragments(group.sort((a, b) => a.x0 - b.x0));
    return {
      page,
      y: group[0].y,
      h: Math.max(...group.map((w) => w.h)),
      words: joined,
      text: joined.map((w) => w.text).join(' '),
    };
  });
}

/** PDFs sometimes draw one word in several pieces, e.g. "1,234" then ".56". */
function joinFragments(words: Word[]): Word[] {
  const out: Word[] = [];
  for (const word of words) {
    const prev = out[out.length - 1];
    const gap = prev ? word.x0 - prev.x1 : Infinity;
    if (prev && !word.spaceBefore && gap < word.h * 0.1 && gap > -word.h * 0.3) {
      prev.text += word.text;
      prev.x1 = word.x1;
    } else {
      out.push({ ...word });
    }
  }
  return out;
}
