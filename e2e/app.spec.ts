import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { makePdf, maybankCard, uobAccount, uobCard } from '../tests/fixtures/statements';

const pdf = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
const upload = (page: Page, ...files: ReturnType<typeof pdf>[]) =>
  page.locator('input[type=file]').setInputFiles(files);

const problems: string[] = [];

test.beforeEach(async ({ page, baseURL }) => {
  problems.length = 0;
  page.on('request', (r) => {
    if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(baseURL!)) problems.push(`external: ${r.url()}`);
    if (r.method() !== 'GET') problems.push(`${r.method()}: ${r.url()}`);
  });
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto('/');
});

test.afterEach(async ({ page }) => {
  expect(problems).toEqual([]);
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookies: document.cookie,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
  }));
  expect(stored).toEqual({ local: 0, session: 0, cookies: '', databases: 0, caches: 0 });
});

test('uploads statements, edits a row and downloads the CSV', async ({ page }) => {
  await upload(page, pdf('card.pdf', await makePdf(uobCard)), pdf('account.pdf', await makePdf(uobAccount)));
  await expect(page.getByText('Adds up to the statement balances')).toHaveCount(2);
  await expect(page.locator('tbody tr')).toHaveCount(6);

  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByLabel('Amount', { exact: true }).last().fill('0.18');
  await page.getByLabel('Description', { exact: true }).last().fill('=1+1');
  await page.locator('tbody button').first().click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('transactions.csv');
  const lines = (await readFile(await download.path(), 'utf8')).trimEnd().split('\r\n');
  expect(lines).toHaveLength(6);
  expect(lines[0]).toBe('\uFEFFDate,Description,Amount');
  expect(lines[5]).toBe("2025-12-31,'=1+1,0.18");

  await page.reload();
  await expect(page.locator('tbody tr')).toHaveCount(0);
});

test('opens a password protected PDF', async ({ page }) => {
  await upload(page, pdf('locked.pdf', await readFile('tests/fixtures/locked.pdf')));
  await page.getByLabel('PDF password').fill('wrong');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('That password did not work')).toBeVisible();
  await page.getByLabel('PDF password').fill('test1234');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
});

test('reports files that are not PDFs', async ({ page }) => {
  await upload(page, pdf('fake.pdf', Buffer.from('hello')));
  await expect(page.getByText('This file could not be read')).toBeVisible();
});

test('reads a scanned Maybank card statement with OCR', async ({ page, browser }) => {
  // Draw the statement as a picture so that the PDF has no text at all.
  const artist = await browser.newPage({ viewport: { width: 595, height: 842 }, deviceScaleFactor: 3 });
  await artist.setContent(
    `<body style="margin:0;background:#fff"><svg width="595" height="842" font-family="sans-serif" font-size="9">${maybankCard[0]
      .flatMap((line, i) =>
        line.map(([x, text, right]) => `<text x="${x}" y="${52 + i * 14}" ${right ? 'text-anchor="end"' : ''}>${text}</text>`),
      )
      .join('')}</svg>`,
  );
  const scan = await PDFDocument.create();
  const image = await scan.embedPng(await artist.screenshot());
  scan.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  await artist.close();

  await upload(page, pdf('scan.pdf', await scan.save()));
  await expect(page.getByText('Read with text recognition')).toBeVisible({ timeout: 80_000 });
  await expect(page.getByText('Adds up to the statement balances')).toBeVisible();
  await expect(page.getByLabel('Description', { exact: true }).first()).toHaveValue('EXAMPLE CAFE SINGAPORE');
  await expect(page.getByLabel('Amount', { exact: true })).toHaveCount(2);
  await expect(page.getByLabel('Amount', { exact: true }).first()).toHaveValue('-12.40');
  await expect(page.getByLabel('Date', { exact: true }).first()).toHaveValue('2025-12-21');
});
