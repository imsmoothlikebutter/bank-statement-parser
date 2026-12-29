import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { parseStatement } from './parser/parse';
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
  try {
    const pdf = await task.promise;
    const text = await textPages(pdf);
    const fromText = parseStatement(text);
    if (fromText.transactions.length) return { ...fromText, usedOcr: false, report: layoutReport(text, null) };

    // No usable text: the statement is a scan, or its text layer is scrambled.
    const ocr = await ocrPages(pdf, onProgress);
    const fromOcr = parseStatement(ocr.map(fixOcr));
    return {
      ...fromOcr,
      usedOcr: true,
      report: layoutReport(text, ocr),
      warnings: ['Read with text recognition (OCR), which can misread characters.', ...fromOcr.warnings],
    };
  } catch (error) {
    if (error instanceof pdfjs.PasswordException) {
      throw new PasswordNeeded(error.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    }
    throw error;
  } finally {
    await task.destroy();
  }
}

async function textPages(pdf: PDFDocumentProxy): Promise<Page[]> {
  const pages: Page[] = [];
  for (let n = 1; n <= pdf.numPages; n++) pages.push(await pageWords(await pdf.getPage(n)));
  return pages;
}

const OCR_SCALE = 300 / 72;

async function ocrPages(pdf: PDFDocumentProxy, onProgress?: (message: string) => void): Promise<Page[]> {
  const { createWorker, PSM } = await import('tesseract.js');
  onProgress?.('No readable text found. Starting text recognition…');
  const worker = await createWorker('eng', 1, {
    workerPath: `${vendor}tesseract/worker.min.js`,
    corePath: `${vendor}tesseract`,
    langPath: `${vendor}tesseract`,
    workerBlobURL: false,
    cacheMethod: 'none', // keep browser storage completely empty
  });
  const canvas = document.createElement('canvas');
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const pages: Page[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      onProgress?.(`Recognising text on page ${n} of ${pdf.numPages}…`);
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: OCR_SCALE });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
      pages.push({
        words: (data.blocks ?? [])
          .flatMap((block) => block.paragraphs)
          .flatMap((paragraph) => paragraph.lines)
          .flatMap((line) =>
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
      });
    }
    return pages;
  } finally {
    canvas.width = canvas.height = 0;
    await worker.terminate();
  }
}
