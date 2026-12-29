/**
 * Made-up statements that imitate the table layouts of the supported banks.
 * All names, numbers and transactions are invented. Never add real statements here.
 */
import { PDFDocument, StandardFonts } from 'pdf-lib';

/** [x, text] for left aligned text, [x, text, 'r'] for text whose right edge is at x. */
type Cell = [x: number, text: string, align?: 'r'];
type Line = Cell[];

export async function makePdf(pages: Line[][]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = pdf.addPage([595, 842]);
    lines.forEach((line, i) => {
      for (const [x, text, align] of line) {
        const left = align === 'r' ? x - font.widthOfTextAtSize(text, 9) : x;
        page.drawText(text, { x: left, y: 790 - i * 14, size: 9, font });
      }
    });
  }
  return pdf.save();
}

const uobCardHeader: Line[] = [
  [[40, 'Post'], [85, 'Trans'], [130, 'Description of Transaction'], [555, 'Transaction Amount', 'r']],
  [[40, 'Date'], [85, 'Date'], [555, 'SGD', 'r']],
];

export const uobCard: Line[][] = [
  [
    [[40, 'United Overseas Bank Limited']],
    [[40, 'Credit Card(s) Statement']],
    [[40, 'Statement Date'], [200, '12 JAN 2026']],
    [[40, 'Due Date'], [200, '02 FEB 2026']],
    [],
    [[40, 'UOB EXAMPLE CARD']],
    [[40, '4000-0000-0000-0002 TAN EXAMPLE']],
    ...uobCardHeader,
    [[130, 'PREVIOUS BALANCE'], [555, '250.00', 'r']],
    [[40, '20 DEC'], [85, '20 DEC'], [130, 'PAYMT THRU E-BANK/HOMEB/CYBERB (EP99)'], [555, '250.00 CR', 'r']],
    [[40, '30 DEC'], [85, '28 DEC'], [130, 'EXAMPLE GROCER, SINGAPORE'], [555, '1,045.30', 'r']],
    [[130, 'Ref No. : 70000000000000000000001']],
    [[40, 'Please see the reverse side for important information']],
  ],
  [
    [[40, 'Page 2 of 2']],
    ...uobCardHeader,
    [[40, '03 JAN'], [85, '02 JAN'], [130, 'EXAMPLE CLOUD SAN FRANCISCO'], [555, '13.62', 'r']],
    [[130, 'USD 10.00']],
    [[130, 'Ref No. : 70000000000000000000002']],
    [[130, 'SUB TOTAL'], [555, '1,058.92', 'r']],
    [[130, 'TOTAL BALANCE FOR UOB EXAMPLE CARD'], [555, '1,058.92', 'r']],
    [[200, '---- End of Transaction Details ----']],
    [[130, 'Interest from 01 JAN is charged at 0.00']],
  ],
];

export const uobAccount: Line[][] = [
  [
    [[40, 'United Overseas Bank Limited']],
    [[40, 'Statement of Account'], [350, 'Period: 01 Dec 2025 to 31 Dec 2025']],
    [[40, 'Account Transaction Details']],
    [[40, 'Example Account 000-000-000-1']],
    [[40, 'Date'], [90, 'Description'], [390, 'Withdrawals', 'r'], [475, 'Deposits', 'r'], [555, 'Balance', 'r']],
    [[390, 'SGD', 'r'], [475, 'SGD', 'r'], [555, 'SGD', 'r']],
    [[40, '01 Dec'], [90, 'BALANCE B/F'], [555, '1,000.00', 'r']],
    [[40, '02 Dec'], [90, 'PAYNOW-FAST'], [390, '20.50', 'r'], [555, '979.50', 'r']],
    [[90, 'PIB0000000000000001']],
    [[90, 'MAYBANK EXAMPLE PERSON']],
    [[40, '24 Dec'], [90, 'Inward CR - GIRO'], [475, '3,000.00', 'r'], [555, '3,979.50', 'r']],
    [[90, 'EXAMPLE EMPLOYER PTE LTD']],
    [[40, '31 Dec'], [90, 'Interest Credit'], [475, '0.17', 'r'], [555, '3,979.67', 'r']],
    [[90, 'Total'], [390, '20.50', 'r'], [475, '3,000.17', 'r'], [555, '3,979.67', 'r']],
    [[200, '---- End of Transaction Details ----']],
  ],
];

export const maybankCard: Line[][] = [
  [
    [[40, 'Maybank Singapore Limited'], [350, 'www.maybank2u.com.sg']],
    [[40, 'STATEMENT OF ACCOUNT AS AT 15 JAN 2026']],
    [[40, 'PAYMENT DUE DATE 05 FEB 2026']],
    [],
    [[40, 'POSTING'], [100, 'TRANSACTION'], [180, 'DESCRIPTION OF TRANSACTION'], [555, 'TRANSACTION AMOUNT', 'r']],
    [[40, 'DATE'], [100, 'DATE'], [555, '(S$)', 'r']],
    [[180, 'OUTSTANDING BALANCE BROUGHT FORWARD'], [555, '88.00', 'r']],
    [[40, '22DEC'], [100, '21DEC'], [180, 'EXAMPLE CAFE SINGAPORE'], [555, '12.40', 'r']],
    [[40, '05JAN'], [100, '05JAN'], [180, 'PAYMENT RECEIVED - THANK YOU'], [555, '88.00CR', 'r']],
    [[180, 'TOTAL OUTSTANDING BALANCE'], [555, '12.40', 'r']],
  ],
];

export const maybankAccount: Line[][] = [
  [
    [[40, 'Maybank Singapore Limited'], [350, 'www.maybank2u.com.sg']],
    [[40, 'Statement Date : 31/01/2026']],
    [[40, 'Date'], [110, 'Transaction Description'], [390, 'Withdrawal', 'r'], [475, 'Deposit', 'r'], [555, 'Balance', 'r']],
    [[110, 'Balance Brought Forward'], [555, '500.00', 'r']],
    [[40, '05/01/2026'], [110, 'FAST TRANSFER'], [475, '100.00', 'r'], [555, '600.00', 'r']],
    [[110, 'FROM UOB EXAMPLE']],
    [[40, '06/01/2026'], [110, 'ATM WITHDRAWAL'], [390, '50.00', 'r']],
    [[110, 'BILL PAYMENT'], [390, '25.25', 'r'], [555, '524.75', 'r']],
    [[110, 'Balance Carried Forward'], [555, '524.75', 'r']],
  ],
];

/** October dates matter because OCR reads "01OCT" as "010CT". */
export const maybankCardOctober: Line[][] = [
  [
    [[40, 'Maybank Singapore Limited'], [350, 'www.maybank2u.com.sg']],
    [[40, 'STATEMENT OF ACCOUNT AS AT 25 OCT 2026']],
    [],
    [[40, 'POSTING'], [100, 'TRANSACTION'], [180, 'DESCRIPTION OF TRANSACTION'], [555, 'TRANSACTION AMOUNT', 'r']],
    [[40, 'DATE'], [100, 'DATE'], [555, '(S$)', 'r']],
    [[180, 'OUTSTANDING BALANCE BROUGHT FORWARD'], [555, '432.10', 'r']],
    [[40, '30SEP'], [100, '29SEP'], [180, 'EXAMPLE CAFE SINGAPORE'], [555, '1,201.10', 'r']],
    [[40, '01OCT'], [100, '01OCT'], [180, 'PAYMENT VIA GIRO'], [555, '432.10CR', 'r']],
    [[40, '08OCT'], [100, '05OCT'], [180, 'EXAMPLE MART SINGAPORE'], [555, '80.29', 'r']],
    [[40, '20OCT'], [100, '18OCT'], [180, 'EXAMPLE TRAVEL SINGAPORE'], [555, '159.48', 'r']],
    [[180, 'TOTAL OUTSTANDING BALANCE'], [555, '1,440.87', 'r']],
  ],
];
