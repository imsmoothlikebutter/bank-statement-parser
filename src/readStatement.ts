import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Worker } from 'tesseract.js';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { parseStatement } from './parser/parse';
import { isPicture, mergeOcr } from './parser/merge';
import { fixOcr } from './parser/ocrFix';
import { pageWords } from './parser/pdfWords';
import { layoutReport } from './parser/report';
import type { Page, ParsedStatement } from './parser/types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const vendor = new URL(`${import.meta.env.BASE_URL}vendor/`, document.baseURI).href;

export class PasswordNeeded extends Error {
  constructor(readonly wrong: boolean) {
    super('This PDF is password protected.');
  }
}

export interface ReadOptions {
  password?: string;
  onProgress?: (message: string) => void;
}

export interface ReadResult extends ParsedStatement {
  usedOcr: boolean;
  /** Masked description of the layout, for reporting a problem. */
  report: string;
}

/** Read a statement entirely in this browser. The file is never uploaded or saved. */
export async function readStatement(file: File, { password, onProgress }: ReadOptions = {}): Promise<ReadResult> {
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    password,
    cMapUrl: `${vendor}pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${vendor}pdfjs/standard_fonts/`,
    wasmUrl: `${vendor}pdfjs/wasm/`,
    iccUrl: `${vendor}pdfjs/iccs/`,
  });
  const ocr = new Ocr(onProgress);
  try {
    const pdf = await task.promise;
    const text = await textPages(pdf);
    const best = await readPages(text, (index) => ocr.read(pdf, index));
    const used = ocr.pages.some(Boolean);
    return {
      ...best.parsed,
      usedOcr: used,
      report: layoutReport(text, Array.from(text, (_, i) => ocr.pages[i] ?? null)),
      warnings: [
        ...(used
          ? [
              best.pictures
                ? 'Read with text recognition (OCR), which can misread characters.'
                : 'Parts of this file are pictures. Those parts were read with text recognition (OCR), which can misread characters.',
            ]
          : []),
        ...best.parsed.warnings,
      ],
    };
  } catch (error) {
    if (error instanceof pdfjs.PasswordException) {
      throw new PasswordNeeded(error.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    }
    throw error;
  } finally {
    await ocr.close();
    await task.destroy();
  }
}

/**
 * Use the PDF's own text wherever possible, as it is exact, and OCR for whatever is a picture:
 * whole pages, only the headings, or the entire file.
 */
async function readPages(text: Page[], ocr: (index: number) => Promise<Page>) {
  const pages = [...text];
  for (const [i, page] of text.entries()) if (isPicture(page)) pages[i] = mergeOcr(page, await ocr(i));
  const pictures = text.every(isPicture);
  let parsed = parseStatement(pages);

  // Transactions are text but the headings or statement date are not. Page 1 is usually enough to fix that.
  const partial = parsed.transactions.length > 0 && !parsed.complete;
  for (const [i, page] of partial ? text.entries() : []) {
    if (parsed.complete && parsed.check === 'verified') break;
    if (isPicture(page)) continue;
    pages[i] = mergeOcr(page, await ocr(i));
    const next = parseStatement(pages);
    if (next.transactions.length >= parsed.transactions.length) parsed = next;
    else pages[i] = page;
  }
  if (parsed.transactions.length) return { parsed, pictures };

  // The text is missing or scrambled, so ignore it completely.
  const all: Page[] = [];
  for (const i of text.keys()) all.push(await ocr(i));
  return { parsed: parseStatement(all), pictures: true };
}

async function textPages(pdf: PDFDocumentProxy): Promise<Page[]> {
  const pages: Page[] = [];
  for (let n = 1; n <= pdf.numPages; n++) pages.push(await pageWords(await pdf.getPage(n)));
  return pages;
}

const OCR_SCALE = 300 / 72;

/** Starts the OCR engine only when a page needs it, and reads each page at most once. */
class Ocr {
  /** What was recognised, before corrections. */
  pages: Page[] = [];
  private worker?: Worker;
  private canvas = document.createElement('canvas');

  constructor(private onProgress?: (message: string) => void) {}

  async read(pdf: PDFDocumentProxy, index: number): Promise<Page> {
    this.pages[index] ??= await this.recognise(pdf, index + 1);
    return fixOcr(this.pages[index]);
  }

  async close() {
    this.canvas.width = this.canvas.height = 0;
    await this.worker?.terminate();
  }

  private async start(): Promise<Worker> {
    this.onProgress?.('Some text is a picture. Starting text recognition…');
    const { createWorker, PSM } = await import('tesseract.js');
    const worker = await createWorker('eng', 1, {
      workerPath: `${vendor}tesseract/worker.min.js`,
      corePath: `${vendor}tesseract`,
      langPath: `${vendor}tesseract`,
      workerBlobURL: false,
      cacheMethod: 'none', // keep browser storage completely empty
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    return worker;
  }

  private async recognise(pdf: PDFDocumentProxy, number: number): Promise<Page> {
    this.worker ??= await this.start();
    this.onProgress?.(`Recognising text on page ${number} of ${pdf.numPages}…`);
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: OCR_SCALE });
    this.canvas.width = Math.ceil(viewport.width);
    this.canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas: this.canvas, viewport }).promise;
    const { data } = await this.worker.recognize(this.canvas, {}, { blocks: true, text: false });
    const lines = (data.blocks ?? []).flatMap((block) => block.paragraphs).flatMap((paragraph) => paragraph.lines);
    return {
      words: lines.flatMap((line) =>
        line.words.map((word) => ({
          text: word.text,
          x0: word.bbox.x0 / OCR_SCALE,
          x1: word.bbox.x1 / OCR_SCALE,
          // Every word on a recognised line shares its baseline.
          y: (line.baseline.y0 + line.baseline.y1) / 2 / OCR_SCALE,
          h: (line.bbox.y1 - line.bbox.y0) / OCR_SCALE,
          spaceBefore: true,
        })),
      ),
    };
  }
}
