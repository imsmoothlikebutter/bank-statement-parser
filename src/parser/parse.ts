import { toLines, type Line } from './lines';
import type { Bank, CheckResult, Page, ParsedStatement, Transaction, Word } from './types';
import {
  findStatementDate,
  hasSpacedShortYear,
  leadingDate,
  toIso,
  trailingAmounts,
  type DayMonth,
  type Money,
} from './values';

type ColumnName = 'out' | 'in' | 'amount' | 'balance';

interface Column {
  name: ColumnName;
  x0: number;
  x1: number;
}

interface Table {
  kind: 'account' | 'card';
  descriptionX: number;
  columns: Column[];
  /** Card statements print both posting and transaction dates, usually posting first. */
  transactionDateFirst: boolean;
}

interface Row {
  date: DayMonth;
  postingDate: DayMonth | null;
  description: string[];
  money: Money | null;
  cents: number;
}

const OPENING =
  /^(your |outstanding )?(balance (b\/?f|brought forward)|previous (statement )?balance|opening balance|(b\/f|brought forward)( balance)?)\b/i;
const CLOSING = /^(balance (c\/?f|carried forward)|(closing|ending) balance|(c\/f|carried forward))\b/i;
const TOTAL =
  /^(sub[ -]?total|grand total|total|(new|current|statement|outstanding|closing|ending) balance|balance (c\/?f|carried forward))\b/i;
const END = /end of (transaction|statement)/i;
const HEADER_WORDS =
  /^(description|particulars|details?|transactions?|trans|txn|post(ing|ed)?|value|date|amount|withdrawals?|deposits?|debits?|credits?|balance|of|in|sgd|s\$|\(?(sgd|s\$|\$)\)?|\/|-)$/i;

export function parseStatement(pages: Page[]): ParsedStatement {
  const lines = toLines(pages);
  const text = lines.map((l) => l.text).join(' ');
  const warnings: string[] = [];

  const bank = detectBank(text);
  if (!bank) warnings.push('This does not look like a UOB or Maybank statement, so check every row carefully.');

  let statementEnd = findStatementDate(text);
  const hasDate = !!statementEnd;
  if (!statementEnd) {
    const now = new Date();
    statementEnd = { day: now.getDate(), month: now.getMonth() + 1, year: now.getFullYear() };
    warnings.push('No statement date was found, so the year of each transaction is a guess.');
  }

  const reader = new Reader(lines);
  reader.run();
  const end = statementEnd;
  const transactions: Transaction[] = reader.rows
    .filter((row) => row.money)
    .map((row) => ({
      date: toIso(row.date, end),
      postingDate: row.postingDate && toIso(row.postingDate, end),
      description: row.description.join(' ').replace(/\s+/g, ' ').trim(),
      cents: row.cents,
    }));

  if (reader.guessedTable) warnings.push('The table headings were not recognised, so the columns are a guess.');
  const unread = [
    ...reader.unread,
    ...reader.rows.filter((row) => !row.money).map((row) => `${row.date.day}/${row.date.month} ${row.description.join(' ')}`),
  ];
  if (unread.length) {
    const more = unread.length > 5 ? ` and ${unread.length - 5} more` : '';
    warnings.push(`Lines that could not be read and were left out: ${unread.slice(0, 5).join('; ')}${more}.`);
  }

  return { bank, transactions, check: reader.check(), complete: !!bank && hasDate && !reader.guessedTable, warnings };
}

/** Transactions can mention the other bank ("PAYNOW ... MAYBANK"), so prefer the bank's own details. */
function detectBank(text: string): Bank | null {
  const uob = count(text, /uobgroup\.com|united overseas bank|uob\.com\.sg/gi) * 10 + count(text, /\buob\b/gi);
  const maybank =
    count(text, /maybank2u|maybank singapore|malayan banking|maybank\.com/gi) * 10 + count(text, /\bmaybank\b/gi);
  if (!uob && !maybank) return null;
  return uob >= maybank ? 'UOB' : 'Maybank';
}

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

class Reader {
  rows: Row[] = [];
  /** Lines that look like transactions but whose date could not be read. */
  unread: string[] = [];
  guessedTable = false;
  private table: Table | null = null;
  private inTable = false;
  private dateX = 0;
  /** The last row, while following lines may still belong to it. */
  private open: { row: Row; page: number; y: number } | null = null;
  private ledger = new Ledger();
  private spacedShortYear: boolean;

  constructor(private lines: Line[]) {
    const dated = lines.filter((l) => leadingDate(l.text) && trailingAmounts(l.words).length);
    this.spacedShortYear = dated.length > 0 && dated.every((l) => hasSpacedShortYear(l.text));
  }

  run() {
    if (!this.lines.some((_, i) => findHeader(this.lines, i))) {
      this.table = guessTable(this.lines);
      this.inTable = this.guessedTable = !!this.table;
    }
    this.lines.forEach((line, i) => {
      const header = findHeader(this.lines, i);
      if (header) {
        this.table = header;
        this.inTable = true;
      } else if (line.words.every((w) => HEADER_WORDS.test(w.text))) {
        // the second line of a heading, e.g. "SGD SGD SGD"
      } else if (this.table && this.inTable) {
        this.readLine(line, this.table);
      }
    });
  }

  check(): CheckResult {
    return this.ledger.result();
  }

  private readLine(line: Line, table: Table) {
    if (END.test(line.text)) {
      this.inTable = false;
      this.open = null;
      return;
    }

    const dates: DayMonth[] = [];
    let start = 0;
    while (dates.length < 2) {
      const found = leadingDate(textFrom(line.words, start), this.spacedShortYear);
      if (!found) break;
      // A second date must sit left of the description, or it is part of the description.
      if (dates.length && line.words[start].x0 > table.descriptionX - line.h * 0.5) break;
      dates.push(found.date);
      start += found.words;
    }

    const cells = line.words.slice(start);
    const amounts = trailingAmounts(cells);
    const { money, column, balance } = assign(amounts, table);
    // Amounts outside the amount columns stay in the description, e.g. "USD 10.00".
    const body = cells.slice(0, (money ?? balance)?.index ?? cells.length);
    const label = body.map((w) => w.text).join(' ');

    if (OPENING.test(label) && amounts.length) {
      this.ledger.opening(signed(amounts[amounts.length - 1], table));
      this.open = null;
      return;
    }
    if ((!dates.length && TOTAL.test(label) && amounts.length) || CLOSING.test(label)) {
      if (amounts.length) this.ledger.total(signed(amounts[amounts.length - 1], table), table.kind);
      this.open = null;
      return;
    }

    if (dates.length) {
      // On account statements a second date is the value date, not a posting date.
      const both = table.kind === 'card' && dates.length === 2;
      const [date, postingDate] = !both ? [dates[0], null] : table.transactionDateFirst ? dates : dates.toReversed();
      const row: Row = { date, postingDate, description: [label], money: null, cents: 0 };
      this.rows.push(row);
      this.dateX = line.words[0].x0;
      this.open = { row, page: line.page, y: line.y };
      if (money) this.complete(row, money, column, balance, table);
      return;
    }

    const inDateColumn = Math.abs((line.words[0]?.x0 ?? Infinity) - this.dateX) < line.h;
    if (money && this.rows.length && inDateColumn && /^\W*\w{0,2}\d/.test(line.text)) {
      this.unread.push(line.text);
      this.open = null;
      return;
    }

    const open = this.open;
    const aligned = body.length > 0 && Math.abs(body[0].x0 - table.descriptionX) < line.h * 2.5;
    const below = open && (open.page !== line.page || line.y - open.y < line.h * 2.6);
    if (!open || !(aligned || (!body.length && !open.row.money)) || !below) {
      if (open && open.page === line.page) this.open = null;
      return;
    }

    if (money && open.row.money) {
      // Some statements print the date only once for several transactions on the same day.
      const { date, postingDate } = open.row;
      const row: Row = { date, postingDate, description: [label], money: null, cents: 0 };
      this.rows.push(row);
      this.complete(row, money, column, balance, table);
      this.open = { row, page: line.page, y: line.y };
      return;
    }
    open.row.description.push(label);
    if (money) this.complete(open.row, money, column, balance, table);
    open.page = line.page;
    open.y = line.y;
  }

  private complete(row: Row, money: Money, column: ColumnName | null, balance: Money | null, table: Table) {
    row.money = money;
    row.cents = direction(money, column) * money.cents;
    if (table.kind === 'card') this.ledger.charge(row);
    else this.ledger.entry(row, balance && signed(balance, table));
  }
}

const textFrom = (words: Word[], start: number) => words.slice(start).map((w) => w.text).join(' ');

/** Money in is positive. Anything unmarked in a single amount column is money out. */
function direction(money: Money, column: ColumnName | null): 1 | -1 {
  if (column === 'in') return 1;
  if (column === 'out') return -1;
  return money.sign === 'credit' ? 1 : -1;
}

/** Card balances are amounts owed, so a credit is negative. Account balances are the opposite. */
function signed(money: Money, table: Table): number {
  const negative = table.kind === 'card' ? money.sign === 'credit' : money.sign === 'debit';
  return negative ? -money.cents : money.cents;
}

/** Work out which amounts on a row are the transaction and which is the running balance. */
function assign(amounts: Money[], table: Table) {
  const none = { money: null as Money | null, column: null as ColumnName | null, balance: null as Money | null };
  if (!amounts.length) return none;
  const last = amounts[amounts.length - 1];
  const lastColumn = nearest(last, table.columns);
  if (table.kind === 'account' && lastColumn?.name === 'balance') {
    if (amounts.length === 1) return { ...none, balance: last };
    const money = amounts[amounts.length - 2];
    const column = nearest(money, table.columns.filter((c) => c.name !== 'balance'));
    return { money, column: column?.name ?? null, balance: last };
  }
  if (!lastColumn) return none;
  return { money: last, column: lastColumn.name, balance: null };
}

/** Closest column, comparing left edges, right edges and centres as headings can be aligned any way. */
function nearest(money: Money, columns: Column[]): Column | null {
  let best: Column | null = null;
  let bestDistance = Infinity;
  for (const column of columns) {
    const distance = Math.min(
      Math.abs(money.x1 - column.x1),
      Math.abs(money.x0 - column.x0),
      Math.abs((money.x0 + money.x1 - column.x0 - column.x1) / 2),
    );
    if (distance < bestDistance) [best, bestDistance] = [column, distance];
  }
  // Too far left of the first column means this is part of the description.
  const first = Math.min(...columns.map((c) => c.x0));
  return best && money.x1 >= first - 15 ? best : null;
}

/** Card rows start with two dates and end with an amount, which is enough to place the columns without headings. */
function guessTable(lines: Line[]): Table | null {
  const found: { x: number; money: Money }[] = [];
  for (const line of lines) {
    const first = leadingDate(line.text);
    const second = first && leadingDate(textFrom(line.words, first.words));
    const money = trailingAmounts(line.words).at(-1);
    const description = second && line.words[first.words + second.words];
    if (description && money && description.x0 < money.x0) found.push({ x: description.x0, money });
  }
  if (found.length < 2) return null;
  const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];
  const x1 = middle(found.map((f) => f.money.x1));
  return {
    kind: 'card',
    descriptionX: middle(found.map((f) => f.x)),
    columns: [{ name: 'amount', x0: Math.min(...found.map((f) => f.money.x0)), x1 }],
    transactionDateFirst: false,
  };
}

function findHeader(lines: Line[], i: number): Table | null {
  const line = lines[i];
  const find = (words: Word[], pattern: RegExp) => words.find((w) => pattern.test(w.text));
  const strong = /^(description|particulars)$/i;
  // Headings often wrap, so look at the lines directly above and below as well.
  const nearby = [lines[i - 1], line, lines[i + 1]].filter(
    (l): l is Line => !!l && l.page === line.page && Math.abs(l.y - line.y) < line.h * 2.2 && isLabel(l),
  );
  if (!nearby.includes(line)) return null;
  const words = nearby.flatMap((l) => l.words);
  const description = find(line.words, strong) ?? (find(words, strong) ? undefined : find(line.words, /^details$/i));
  if (!description) return null;

  const right = words.filter((w) => w.x0 > description.x1 + line.h * 2);
  const column = (name: ColumnName, pattern: RegExp): Column[] => {
    const word = find(right, pattern);
    return word ? [{ name, x0: word.x0, x1: word.x1 }] : [];
  };
  const out = column('out', /^(withdrawals?|debits?)$/i);
  const into = column('in', /^(deposits?|credits?)$/i);
  const balance = column('balance', /^balance$/i);
  const amount = out.length && into.length ? [] : column('amount', /^amount$/i);
  if (!amount.length && !(out.length && into.length)) return null;

  const left = words.filter((w) => w.x1 < description.x0 + 1).sort((a, b) => a.x0 - b.x0);
  const trans = find(left, /^(trans|transaction|txn)$/i);
  const post = find(left, /^post(ing|ed)?$/i);
  // "Transaction Description" is one heading, so start the column at its first word.
  let descriptionX = description.x0;
  const before = line.words[line.words.indexOf(description) - 1];
  if (before && /^transaction$/i.test(before.text) && description.x0 - before.x1 < line.h) descriptionX = before.x0;

  return {
    kind: amount.length && !balance.length ? 'card' : 'account',
    descriptionX,
    columns: [...out, ...into, ...amount, ...balance],
    transactionDateFirst: !!trans && !!post && trans.x0 < post.x0,
  };
}

/** Headings contain no amounts or leading dates and are short. */
const isLabel = (line: Line) =>
  line.words.length <= 16 && !leadingDate(line.text) && !trailingAmounts(line.words).length;

/** Checks rows against the balances printed on the statement, one section (account or card) at a time. */
class Ledger {
  private sections: { state: CheckResult }[] = [];
  private known = false;
  private balance = 0;
  private pending: Row[] = [];
  private touched = false;
  private missingOpening = false;

  private get section() {
    if (!this.sections.length) this.sections.push({ state: 'unverified' });
    return this.sections[this.sections.length - 1];
  }

  opening(cents: number) {
    // Balances are repeated at the top of continuation pages. Same balance, same section.
    if (this.known && !this.pending.length && cents === this.balance) return;
    if (this.touched) this.sections.push({ state: 'unverified' });
    this.touched = true;
    this.known = true;
    this.balance = cents;
    this.pending = [];
  }

  /** Account row. A printed balance also tells us for certain whether money went in or out. */
  entry(row: Row, printed: number | null) {
    this.touched = true;
    this.pending.push(row);
    if (printed === null) return;
    this.settle(printed);
  }

  private settle(printed: number) {
    if (this.known) {
      const change = printed - this.balance;
      if (this.pending.length === 1 && Math.abs(change) === this.pending[0].money!.cents) {
        this.pending[0].cents = change;
      }
      const sum = this.pending.reduce((total, row) => total + row.cents, 0);
      if (sum !== change) this.section.state = 'mismatch';
      else if (this.section.state !== 'mismatch') this.section.state = 'verified';
    } else {
      // Without an opening balance the first row has nothing to be checked against.
      this.missingOpening = true;
    }
    this.known = true;
    this.balance = printed;
    this.pending = [];
  }

  /** Card row. Checked when we reach the card's total. */
  charge(row: Row) {
    this.touched = true;
    this.balance -= row.cents;
    // Rows after a matching total are not covered by it.
    if (this.section.state === 'verified') this.section.state = 'unverified';
  }

  total(cents: number, kind: Table['kind']) {
    if (kind === 'account') {
      // Totals lines may end with a sum rather than a balance, so a match is only ever good news.
      if (this.pending.length && this.known) {
        const sum = this.pending.reduce((total, row) => total + row.cents, 0);
        if (this.balance + sum === cents) this.settle(cents);
      }
      return;
    }
    if (!this.touched) return;
    if (cents === this.balance) this.section.state = 'verified';
    else if (this.known && this.section.state !== 'verified') this.section.state = 'mismatch';
  }

  result(): CheckResult {
    const states = this.sections.map((s) => s.state);
    if (states.includes('mismatch')) return 'mismatch';
    if (!states.length || states.includes('unverified') || this.missingOpening || this.pending.length) {
      return 'unverified';
    }
    return 'verified';
  }
}
