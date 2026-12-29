// Copies PDF and OCR runtime files into public/vendor so the site never loads anything from a CDN.
import { cp, mkdir, rm } from 'node:fs/promises';

const out = new URL('../public/vendor/', import.meta.url);
const modules = new URL('../node_modules/', import.meta.url);
const copy = (from, to) => cp(new URL(from, modules), new URL(to, out), { recursive: true });

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await Promise.all([
  copy('pdfjs-dist/cmaps', 'pdfjs/cmaps'),
  copy('pdfjs-dist/standard_fonts', 'pdfjs/standard_fonts'),
  copy('pdfjs-dist/wasm', 'pdfjs/wasm'),
  copy('pdfjs-dist/iccs', 'pdfjs/iccs'),
  copy('tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js'),
  copy('tesseract.js/dist/worker.min.js.LICENSE.txt', 'tesseract/worker.min.js.LICENSE.txt'),
  copy('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'tesseract/eng.traineddata.gz'),
  ...['', '-simd', '-relaxedsimd'].map((variant) =>
    copy(`tesseract.js-core/tesseract-core${variant}-lstm.wasm.js`, `tesseract/tesseract-core${variant}-lstm.wasm.js`),
  ),
]);
