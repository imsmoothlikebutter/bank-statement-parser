import { useRef, useState, type DragEvent } from 'react';
import { formatCents, formatDate, parseCents, parseDate, toCsv } from './parser/csv';
import type { CheckResult, Transaction } from './parser/types';
import { PasswordNeeded, readStatement, type ReadResult } from './readStatement';

interface Statement {
  id: number;
  file: File;
  status: 'reading' | 'password' | 'done' | 'failed';
  message: string;
  result?: ReadResult;
}

interface Row extends Transaction {
  id: number;
  statementId: number;
}

const CHECKS: Record<CheckResult, string> = {
  verified: 'Adds up to the statement balances',
  mismatch: 'Does not add up to the statement balances. Rows may be missing or wrong.',
  unverified: 'Could not be checked against statement balances. Please compare with the original.',
};

let nextId = 1;

/** Rows on the same day keep their statement order, reversed when newest is first. */
function sortByDate(rows: Row[], newestFirst: boolean): Row[] {
  const sorted = rows.toSorted((a, b) => a.date.localeCompare(b.date));
  return newestFirst ? sorted.reverse() : sorted;
}

export function App() {
  // Statement data lives only in these two variables and disappears when the page closes.
  const [statements, setStatements] = useState<Statement[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [newestFirst, setNewestFirst] = useState(true);
  const [dragging, setDragging] = useState(false);
  // Statements removed while still being read must not add rows afterwards.
  const live = useRef(new Set<number>());

  const update = (id: number, change: Partial<Statement>) =>
    setStatements((all) => all.map((s) => (s.id === id ? { ...s, ...change } : s)));

  async function read(id: number, file: File, password?: string) {
    update(id, { status: 'reading', message: 'Reading…' });
    try {
      const result = await readStatement(file, { password, onProgress: (message) => update(id, { message }) });
      if (!live.current.has(id)) return;
      const found = result.transactions.length;
      if (!found) {
        update(id, { status: 'failed', message: 'No transactions were found in this file.', result });
        return;
      }
      update(id, { status: 'done', message: `${found} transaction${found === 1 ? '' : 's'}`, result });
      setRows((all) => [...all, ...result.transactions.map((t) => ({ ...t, id: nextId++, statementId: id }))]);
    } catch (error) {
      if (error instanceof PasswordNeeded) {
        update(id, {
          status: 'password',
          message: error.wrong ? 'That password did not work. Try again.' : 'Enter the PDF password to open this file.',
        });
      } else {
        update(id, { status: 'failed', message: 'This file could not be read. Is it a PDF statement?' });
      }
    }
  }

  async function add(files: Iterable<File>) {
    const added = [...files].map((file): Statement => ({ id: nextId++, file, status: 'reading', message: 'Waiting…' }));
    added.forEach((s) => live.current.add(s.id));
    setStatements((all) => [...all, ...added]);
    for (const s of added) if (live.current.has(s.id)) await read(s.id, s.file);
  }

  function remove(id: number) {
    live.current.delete(id);
    setStatements((all) => all.filter((s) => s.id !== id));
    setRows((all) => all.filter((r) => r.statementId !== id));
  }

  function clear() {
    live.current.clear();
    setStatements([]);
    setRows([]);
  }

  const edit = (id: number, change: Partial<Transaction>) =>
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...change } : r)));

  const sorted = sortByDate(rows, newestFirst);

  function download() {
    // The BOM makes Excel read the file as UTF-8.
    const url = URL.createObjectURL(new Blob(['\uFEFF' + toCsv(sorted)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'transactions.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void add(event.dataTransfer.files);
  }

  const moneyIn = rows.reduce((sum, r) => sum + Math.max(r.cents, 0), 0);
  const moneyOut = rows.reduce((sum, r) => sum + Math.min(r.cents, 0), 0);

  return (
    <main>
      <header>
        <h1>Bank statement to CSV</h1>
        <p>For UOB and Maybank Singapore card statements.</p>
      </header>

      <Supported />

      <label
        className={dragging ? 'drop dragging' : 'drop'}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        <input
          type="file"
          accept="application/pdf,.pdf"
          multiple
          onChange={(e) => {
            void add(e.target.files ?? []);
            e.target.value = '';
          }}
        />
        <strong>Choose PDF statements</strong>
        <span>or drop them here</span>
      </label>
      <p className="privacy">
        Your statements are read on this device. They are never uploaded or saved, and closing this page erases
        everything.
      </p>

      {statements.length > 0 && (
        <ul className="statements" aria-label="Statements">
          {statements.map((s) => (
            <li key={s.id}>
              <div className="statement-head">
                <span className="filename">{s.file.name}</span>
                <button type="button" onClick={() => remove(s.id)} aria-label={`Remove ${s.file.name}`}>
                  Remove
                </button>
              </div>
              <p role="status" className={s.status === 'failed' ? 'bad' : undefined}>
                {s.result?.bank && `${s.result.bank}: `}
                {s.message}
              </p>
              {s.status === 'password' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void read(s.id, s.file, String(new FormData(e.currentTarget).get('password')));
                  }}
                >
                  <input name="password" type="password" aria-label="PDF password" autoComplete="off" required autoFocus />
                  <button type="submit">Open</button>
                </form>
              )}
              {s.result && s.status === 'done' && <p className={`check ${s.result.check}`}>{CHECKS[s.result.check]}</p>}
              {s.result?.warnings.map((w) => (
                <p key={w} className="check unverified">
                  {w}
                </p>
              ))}
              {s.result && (s.result.usedOcr || s.result.check !== 'verified') && <Report text={s.result.report} />}
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && (
        <section aria-label="Transactions">
          <div className="toolbar">
            <p>
              <span>{rows.length} transactions</span> · <span>In {formatCents(moneyIn)}</span> ·{' '}
              <span>Out {formatCents(-moneyOut)}</span> ·{' '}
              <strong>Final amount (in − out) {formatCents(moneyIn + moneyOut)}</strong>
            </p>
            <button type="button" onClick={clear}>
              Clear all
            </button>
            <button type="button" className="primary" onClick={download}>
              Download CSV
            </button>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th aria-sort={newestFirst ? 'descending' : 'ascending'}>
                    <button
                      type="button"
                      className="sort"
                      title={newestFirst ? 'Newest first. Click for oldest first.' : 'Oldest first. Click for newest first.'}
                      onClick={() => setNewestFirst(!newestFirst)}
                    >
                      Transaction date <span aria-hidden="true">{newestFirst ? '↓' : '↑'}</span>
                    </button>
                    <DateHint />
                  </th>
                  <th>
                    Posting date
                    <DateHint />
                  </th>
                  <th>Description</th>
                  <th className="amount">Amount (SGD)</th>
                  <th>
                    <span className="hidden">Delete</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <DateCell
                        key={row.date}
                        label="Transaction date"
                        value={row.date}
                        onSave={(date) => date && edit(row.id, { date })}
                      />
                    </td>
                    <td>
                      <DateCell
                        key={row.postingDate}
                        label="Posting date"
                        value={row.postingDate}
                        optional
                        onSave={(postingDate) => edit(row.id, { postingDate })}
                      />
                    </td>
                    <td className="description">
                      <input
                        aria-label="Description"
                        title={row.description}
                        value={row.description}
                        onChange={(e) => edit(row.id, { description: e.target.value })}
                      />
                    </td>
                    <td className="amount">
                      <input
                        key={row.cents}
                        aria-label="Amount"
                        inputMode="decimal"
                        defaultValue={formatCents(row.cents)}
                        onBlur={(e) => {
                          const cents = parseCents(e.target.value);
                          e.target.value = formatCents(cents ?? row.cents);
                          if (cents !== null) edit(row.id, { cents });
                        }}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        aria-label={`Delete ${row.description}`}
                        onClick={() => setRows((all) => all.filter((r) => r.id !== row.id))}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="privacy">Money out is negative. Posting date is blank if the statement prints only one date. Click
            any cell to correct it before downloading. The CSV uses the order shown here.</p>
        </section>
      )}
    </main>
  );
}

interface DateCellProps {
  label: string;
  value: string | null;
  optional?: boolean;
  onSave: (date: string | null) => void;
}

/** Browsers show their own date fields in the visitor's local format, so DD/MM/YYYY needs a text field. */
function DateCell({ label, value, optional, onSave }: DateCellProps) {
  const [text, setText] = useState(formatDate(value));
  const picker = useRef<HTMLInputElement>(null);

  // Saved on leaving the cell, so the row does not move while the date is being changed.
  function save() {
    const date = parseDate(text);
    const accepted = date || (optional && !text.trim()) ? date : value;
    setText(formatDate(accepted));
    if (accepted !== value) onSave(accepted);
  }

  return (
    <div className="date" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && save()}>
      <input
        aria-label={label}
        inputMode="numeric"
        placeholder={optional ? '' : 'DD/MM/YYYY'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <span className="picker">
        <CalendarIcon size={16} />
        <input
          ref={picker}
          type="date"
          tabIndex={-1}
          aria-label={`Pick ${label.toLowerCase()}`}
          value={parseDate(text) ?? ''}
          onChange={(e) => e.target.value && setText(formatDate(e.target.value))}
          onClick={() => {
            try {
              picker.current?.showPicker();
            } catch {
              // Older browsers open the picker by themselves.
            }
          }}
        />
      </span>
    </div>
  );
}

function CalendarIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path d="M2 3.5h12v10.5H2zM2 6h12M5 1.5v3M11 1.5v3" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Explains the calendar button in every date cell. */
function DateHint() {
  return (
    <span className="hint">
      <CalendarIcon size={12} />{' '}
      = fix a wrong date
    </span>
  );
}

const BANKS = [
  { bank: 'UOB', logo: 'uob-logo.svg', card: 'One Credit Card', image: 'uob-one-card.webp' },
  { bank: 'Maybank', logo: 'maybank-logo.svg', card: 'XL Rewards Card', image: 'maybank-xl-rewards-card.webp' },
];

/** Images are served with the page, never from the banks' sites, so visits stay private. */
function Supported() {
  return (
    <section className="supported" aria-label="Supported banks and cards">
      <ul>
        {BANKS.map(({ bank, logo, card, image }) => (
          <li key={bank}>
            <img className="card" src={`./brands/${image}`} alt={`${bank} ${card}`} />
            <div>
              <img className="logo" src={`./brands/${logo}`} alt={bank} />
              <p>{card}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="privacy">
        This is an independent tool. It is not affiliated with or endorsed by UOB or Maybank. Logos and card images belong
        to their owners.
      </p>
    </section>
  );
}

/** Lets a person describe a misread statement without sharing it. Nothing is sent from here. */
function Report({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <details>
      <summary>Something wrong? Copy a layout report</summary>
      <p className="privacy">
        This shows only where things are on the page. Digits are replaced with 9, and names and descriptions with X. Check
        it before sharing it. It is not sent anywhere.
      </p>
      <textarea readOnly value={text} rows={8} aria-label="Layout report" onFocus={(e) => e.target.select()} />
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(text).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {copied ? 'Copied' : 'Copy report'}
      </button>
    </details>
  );
}
