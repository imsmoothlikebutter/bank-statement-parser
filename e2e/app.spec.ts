import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { makePdf, maybankCardOctober, uobAccount, uobCard } from '../tests/fixtures/statements';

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

  await page.getByLabel('Amount', { exact: true }).nth(1).fill('0.18');
  await page.getByLabel('Description', { exact: true }).nth(1).fill('=1+1');
  await page.locator('tbody button').first().click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('transactions.csv');
  const lines = (await readFile(await download.path(), 'utf8')).trimEnd().split('\r\n');
  expect(lines).toHaveLength(6);
  expect(lines[0]).toBe('\uFEFFDate,Description,Amount');
  expect(lines[1]).toBe("2025-12-31,'=1+1,0.18");

  await page.reload();
  await expect(page.locator('tbody tr')).toHaveCount(0);
});

test('sorts by date, newest first until changed', async ({ page }) => {
  await upload(page, pdf('card.pdf', await makePdf(uobCard)), pdf('account.pdf', await makePdf(uobAccount)));
  await expect(page.locator('tbody tr')).toHaveCount(6);
  const dates = () => page.getByLabel('Date', { exact: true }).evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value));
  const ascending = ['2025-12-02', '2025-12-20', '2025-12-24', '2025-12-28', '2025-12-31', '2026-01-02'];
  const heading = page.getByRole('columnheader', { name: 'Date' });

  await expect(heading).toHaveAttribute('aria-sort', 'descending');
  expect(await dates()).toEqual(ascending.toReversed());

  await heading.getByRole('button').click();
  await expect(heading).toHaveAttribute('aria-sort', 'ascending');
  expect(await dates()).toEqual(ascending);

  // A corrected date moves its row, and the CSV matches the order on screen.
  await page.getByLabel('Date', { exact: true }).first().fill('2026-01-05');
  await page.getByLabel('Date', { exact: true }).first().blur();
  const expected = [...ascending.slice(1), '2026-01-05'];
  await expect.poll(dates).toEqual(expected);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  const lines = (await readFile(await download.path(), 'utf8')).trimEnd().split('\r\n');
  expect(lines.slice(1).map((l) => l.slice(0, 10))).toEqual(expected);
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
    `<body style="margin:0;background:#fff"><svg width="595" height="842" font-family="sans-serif" font-size="9">${maybankCardOctober[0]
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
  const values = (label: string) =>
    page.getByLabel(label, { exact: true }).evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value));
  expect(await values('Date')).toEqual(['2026-10-18', '2026-10-05', '2026-10-01', '2026-09-29']);
  expect(await values('Amount')).toEqual(['-159.48', '-80.29', '432.10', '-1201.10']);
  expect((await values('Description'))[3]).toBe('EXAMPLE CAFE SINGAPORE');

  await page.getByText('Copy a layout report').click();
  await expect(page.getByLabel('Layout report')).toHaveValue(/PDF text: page 1 has 0 words[\s\S]*OUTSTANDING/);
  await expect(page.getByLabel('Layout report')).not.toHaveValue(/CAFE|1,?201/);
});
