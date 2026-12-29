import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type Page } from '@playwright/test';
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
  await expect(page.getByText('In 3250.18 · Out 1079.42 · Final amount (in − out) 2170.76')).toBeVisible();
  await page.locator('tbody button').first().click();
  await expect(page.getByText('In 3250.18 · Out 1065.80 · Final amount (in − out) 2184.38')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('transactions.csv');
  const lines = (await readFile(await download.path(), 'utf8')).trimEnd().split('\r\n');
  expect(lines).toHaveLength(6);
  expect(lines[0]).toBe('\uFEFFTransaction Date,Posting Date,Description,Amount');
  expect(lines[1]).toBe("31/12/2025,,'=1+1,0.18");

  await page.reload();
  await expect(page.locator('tbody tr')).toHaveCount(0);
});

test('shows the supported banks and cards', async ({ page }) => {
  const supported = page.getByRole('region', { name: 'Supported banks and cards' });
  for (const name of ['UOB', 'UOB One Credit Card', 'Maybank', 'Maybank XL Rewards Card']) {
    const image = supported.getByRole('img', { name, exact: true });
    await expect.poll(() => image.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await expect(page.getByText('bank account')).toHaveCount(0);
  await expect(supported.getByText('not affiliated with or endorsed by')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('sorts by date, newest first until changed', async ({ page }) => {
  await upload(page, pdf('card.pdf', await makePdf(uobCard)), pdf('account.pdf', await makePdf(uobAccount)));
  await expect(page.locator('tbody tr')).toHaveCount(6);
  const dates = () => page.getByLabel('Transaction date', { exact: true }).evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value));
  const ascending = ['02/12/2025', '20/12/2025', '24/12/2025', '28/12/2025', '31/12/2025', '02/01/2026'];
  const heading = page.getByRole('columnheader', { name: 'Transaction date' });

  await expect(heading).toHaveAttribute('aria-sort', 'descending');
  await expect(page.getByRole('columnheader').getByText('= fix a wrong date')).toHaveCount(2);
  expect(await dates()).toEqual(ascending.toReversed());

  await heading.getByRole('button').click();
  await expect(heading).toHaveAttribute('aria-sort', 'ascending');
  expect(await dates()).toEqual(ascending);

  // A corrected date moves its row, and the CSV matches the order on screen.
  await page.getByLabel('Transaction date', { exact: true }).first().fill('5/1/2026');
  await page.getByLabel('Transaction date', { exact: true }).first().blur();
  const expected = [...ascending.slice(1), '05/01/2026'];
  await expect.poll(dates).toEqual(expected);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  const lines = (await readFile(await download.path(), 'utf8')).trimEnd().split('\r\n');
  expect(lines.slice(1).map((l) => l.slice(0, 10))).toEqual(expected);
});

test.describe('dates in a US browser', () => {
  test.use({ locale: 'en-US' });

  test('are still DD/MM/YYYY and can be corrected', async ({ page }) => {
    await upload(page, pdf('card.pdf', await makePdf(uobCard)));
    const date = page.getByLabel('Transaction date', { exact: true }).first();
    const posting = page.getByLabel('Posting date', { exact: true }).first();
    await expect(date).toHaveValue('02/01/2026');
    await expect(posting).toHaveValue('03/01/2026');

    // The calendar button updates the cell.
    await page.getByLabel('Pick posting date').first().fill('2026-01-09');
    await expect(posting).toHaveValue('09/01/2026');

    // An impossible date is put back. Only the posting date may be empty.
    await date.fill('31/02/2026');
    await date.blur();
    await expect(date).toHaveValue('02/01/2026');
    await posting.fill('');
    await posting.blur();
    await expect(posting).toHaveValue('');

    await page.getByLabel('Pick transaction date').first().click();
    await expect(page.getByLabel('Pick transaction date').first()).toBeFocused();
  });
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

type Lines = (typeof uobCard)[number];

/** Draw statement lines as a picture, so that they contain no text. Matches the positions used by makePdf. */
async function picture(browser: Browser, lines: Lines, height = 842) {
  const artist = await browser.newPage({ viewport: { width: 595, height }, deviceScaleFactor: 3 });
  await artist.setContent(
    `<body style="margin:0;background:#fff"><svg width="595" height="${height}" font-family="sans-serif" font-size="9">${lines
      .flatMap((line, i) =>
        line.map(([x, text, right]) => `<text x="${x}" y="${52 + i * 14}" ${right ? 'text-anchor="end"' : ''}>${text}</text>`),
      )
      .join('')}</svg>`,
  );
  const image = await artist.screenshot();
  await artist.close();
  return image;
}

test('reads a statement whose headings are a picture but whose transactions are text', async ({ page, browser }) => {
  const lines = maybankCardOctober[0];
  const mixed = await PDFDocument.load(await makePdf([lines.map((line, i) => (i < 5 ? [] : line))]));
  const image = await mixed.embedPng(await picture(browser, lines.slice(0, 5), 113));
  mixed.getPage(0).drawImage(image, { x: 0, y: 842 - 113, width: 595, height: 113 });

  await upload(page, pdf('mixed.pdf', await mixed.save()));
  await expect(page.getByText('Maybank: 4 transactions')).toBeVisible({ timeout: 80_000 });
  await expect(page.getByText('Adds up to the statement balances')).toBeVisible();
  await expect(page.getByText('Parts of this file are pictures')).toBeVisible();
  await expect(page.getByText('were not recognised')).toHaveCount(0);
  await expect(page.getByText('is a guess')).toHaveCount(0);
  await expect(page.getByLabel('Transaction date', { exact: true }).first()).toHaveValue('18/10/2026');
});

test('reads a statement where only some pages are pictures', async ({ page, browser }) => {
  const mixed = await PDFDocument.load(await makePdf([uobCard[0]]));
  const image = await mixed.embedPng(await picture(browser, uobCard[1]));
  mixed.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });

  await upload(page, pdf('mixed.pdf', await mixed.save()));
  await expect(page.getByText('UOB: 3 transactions')).toBeVisible({ timeout: 80_000 });
  await expect(page.getByText('Adds up to the statement balances')).toBeVisible();
});

test('reads a scanned Maybank card statement with OCR', async ({ page, browser }) => {
  const scan = await PDFDocument.create();
  const image = await scan.embedPng(await picture(browser, maybankCardOctober[0]));
  scan.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });

  await upload(page, pdf('scan.pdf', await scan.save()));
  await expect(page.getByText('Read with text recognition')).toBeVisible({ timeout: 80_000 });
  await expect(page.getByText('Adds up to the statement balances')).toBeVisible();
  const values = (label: string) =>
    page.getByLabel(label, { exact: true }).evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value));
  expect(await values('Transaction date')).toEqual(['18/10/2026', '05/10/2026', '01/10/2026', '29/09/2026']);
  expect(await values('Posting date')).toEqual(['20/10/2026', '08/10/2026', '01/10/2026', '30/09/2026']);
  expect(await values('Amount')).toEqual(['-159.48', '-80.29', '432.10', '-1201.10']);
  expect((await values('Description'))[3]).toBe('EXAMPLE CAFE SINGAPORE');

  await page.getByText('Copy a layout report').click();
  await expect(page.getByLabel('Layout report')).toHaveValue(/PDF text: page 1 has 0 words[\s\S]*OUTSTANDING/);
  await expect(page.getByLabel('Layout report')).not.toHaveValue(/CAFE|1,?201/);
});
