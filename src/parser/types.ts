/** A piece of text with its position on the page. y grows downwards; y is the text baseline. */
export interface Word {
  text: string;
  x0: number;
  x1: number;
  y: number;
  h: number;
  /** True if the PDF itself separated this word from the previous one with a space. */
  spaceBefore?: boolean;
}

export interface Page {
  words: Word[];
}

export type Bank = 'UOB' | 'Maybank';

export interface Transaction {
  /** Transaction date, YYYY-MM-DD */
  date: string;
  /** Date the bank recorded it, YYYY-MM-DD. Null if the statement prints only one date. */
  postingDate: string | null;
  description: string;
  /** Integer cents. Negative is money out, positive is money in. */
  cents: number;
}

/**
 * verified:   everything adds up to the balances printed on the statement
 * mismatch:   something does not add up, so rows may be missing or wrong
 * unverified: the statement had no balances we could check against
 */
export type CheckResult = 'verified' | 'mismatch' | 'unverified';

export interface ParsedStatement {
  bank: Bank | null;
  transactions: Transaction[];
  check: CheckResult;
  /** False if the bank, statement date or table headings were not found, e.g. because they are pictures. */
  complete: boolean;
  warnings: string[];
}
