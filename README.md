# bank-statement-parser

A web page that turns UOB and Maybank Singapore card statements (PDF) into a CSV with
`Transaction Date, Posting Date, Description, Amount`. Dates are DD/MM/YYYY and
money out is negative.

**Use it here: https://imsmoothlikebutter.github.io/bank-statement-parser/**

## Supported cards

| <img src="public/brands/uob-logo.svg" alt="UOB" height="32"> | <img src="public/brands/maybank-logo.svg" alt="Maybank" height="32"> |
| :---: | :---: |
| <img src="public/brands/uob-one-card.webp" alt="UOB One Credit Card" width="130"> | <img src="public/brands/maybank-xl-rewards-card.webp" alt="Maybank XL Rewards Card" width="130"> |
| One Credit Card | XL Rewards Card |

This is an independent tool. It is not affiliated with or endorsed by UOB or Maybank. Logos and card images belong to
their owners.

## Privacy

Statements are read in the visitor's browser. There is no server, and nothing is uploaded, logged or saved: the data
is held in memory and is gone when the page is closed or refreshed. The page's content security policy only lets it
contact the site it was loaded from, and all PDF and OCR files are hosted with it. The browser tests check that no
outside requests are made and that browser storage stays empty.

The only copy that remains is the CSV a visitor chooses to download.

## How it works

1. PDF.js extracts the text and its position. Pages or headings that are pictures are read with
   Tesseract OCR, also in the browser, and combined with the text.
   `src/parser/ocrFix.ts` corrects common misreadings, such as `010CT` for `01OCT`.
2. `src/parser` finds the table by its headings, then reads the dated rows and any description lines below them.
3. Rows are checked against the balances printed on the statement, and the page says whether they add up.

Rows are sorted by transaction date. The posting date is blank when a statement prints only one date.

## Known limits

- The layouts were built from public descriptions and tested only on made-up statements, not real ones. Bank
  account statements can also be read, but are not advertised on the page. The Maybank account layout is unconfirmed.
- If a statement is misread, **Copy a layout report** under its name gives a description with every digit and name
  masked, which can be shared to fix the parser. It is never sent automatically.
- OCR can misread characters. The balance check catches wrong amounts, but not wrong dates or descriptions.

## Development

Needs Node 22 or later.

```sh
npm install
npm run dev     # local site
npm test        # parser tests
npm run e2e     # browser tests against the production build
```

**Never commit real statements.** Test layouts belong in `tests/fixtures/statements.ts` with invented data. Other PDF
and CSV files are ignored by git.

## Deployment

Pushing to `main` tests the site and deploys it to GitHub Pages. This needs a one-time setting: **Settings → Pages →
Source → GitHub Actions**.
