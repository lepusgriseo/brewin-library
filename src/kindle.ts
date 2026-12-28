// Reading done on an e-reader running KOReader, from the export file the kosync script writes (or
// any file in the same shape): which book each record is, and what it changes — started, how far,
// finished, given up, a rating, and a log of days read. Pure.

import { Book, LogEntry, clampPct } from "./books";
import { BookPatch, finish } from "./edits";
import { StatusDef, statusFor } from "./statuses";

export interface ReaderDay {
  date: string;
  /** Percent through at the end of that day. */
  percent: number;
}

/** One book in the export file. Percentages are 0–100, dates YYYY-MM-DD. */
export interface ReaderRecord {
  title: string;
  authors: string[];
  /** 0–100. */
  percent: number | null;
  status: "reading" | "complete" | "abandoned" | null;
  firstRead: string | null;
  lastRead: string | null;
  finished: string | null;
  minutes: number;
  rating: number | null;
  highlights: number;
  days: ReaderDay[];
}

const iso = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The export file read into records; anything unreadable is skipped. */
export function parseExport(json: unknown): { exported: string | null; records: ReaderRecord[] } {
  const o = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const books = Array.isArray(o.books) ? (o.books as Record<string, unknown>[]) : [];
  const records: ReaderRecord[] = [];
  for (const b of books) {
    if (!b || typeof b !== "object" || typeof b.title !== "string" || !b.title.trim()) continue;
    const st = typeof b.status === "string" ? b.status.toLowerCase() : "";
    const pct = n(b.percent);
    const authors = Array.isArray(b.authors) ? b.authors.filter((x): x is string => typeof x === "string") : typeof b.authors === "string" ? b.authors.split(/\n|;|\s&\s/) : [];
    records.push({
      title: b.title.trim(),
      authors: authors.map((a) => a.trim()).filter(Boolean),
      percent: pct === null ? null : clampPct(pct),
      status: st === "complete" || st === "finished" ? "complete" : st === "abandoned" ? "abandoned" : st === "reading" ? "reading" : null,
      firstRead: iso(b.first_read),
      lastRead: iso(b.last_read),
      finished: iso(b.finished),
      minutes: Math.max(0, Math.round(n(b.read_minutes) ?? 0)),
      rating: n(b.rating) && n(b.rating)! > 0 ? Math.min(5, Math.round(n(b.rating)!)) : null,
      highlights: Math.max(0, Math.round(n(b.highlights) ?? 0)),
      days: (Array.isArray(b.days) ? (b.days as Record<string, unknown>[]) : [])
        .map((d) => ({ date: iso(d?.date), percent: n(d?.percent) }))
        .filter((d): d is ReaderDay => !!d.date && d.percent !== null)
        .map((d) => ({ date: d.date, percent: clampPct(d.percent) }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    });
  }
  return { exported: typeof o.exported === "string" ? o.exported : null, records };
}

export const normTitle = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .split(/:| - | — /)[0]
    .replace(/^(the|a|an)\s+/, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const surnames = (xs: string[]) =>
  new Set(
    xs
      .flatMap((x) => (x.includes(",") ? [x.split(",")[0]] : [x]))
      .map((x) => normTitle(x).split(" ").pop() ?? "")
      .filter((x) => x.length > 1),
  );

/** Which book a record is: the same title (or one starting the other) and, when both say, an author in common. */
export function matchBook(rec: ReaderRecord, books: Book[]): Book | null {
  const t = normTitle(rec.title);
  if (!t) return null;
  const theirs = surnames(rec.authors);
  const scored: { b: Book; s: number }[] = [];
  for (const b of books) {
    const mine = normTitle(b.title);
    if (!mine) continue;
    const exact = mine === t;
    const near = !exact && (mine.startsWith(t + " ") || t.startsWith(mine + " ")) && Math.min(mine.length, t.length) >= 6;
    if (!exact && !near) continue;
    const ours = surnames(b.authors);
    const agree = theirs.size && ours.size ? [...theirs].some((s) => ours.has(s)) : null;
    if (agree === false) continue;
    scored.push({ b, s: (exact ? 2 : 1) + (agree ? 1 : 0) });
  }
  scored.sort((a, b) => b.s - a.s);
  if (!scored.length || (scored[1] && scored[1].s === scored[0].s)) return null;
  return scored[0].b;
}

export interface Proposal {
  book: Book;
  record: ReaderRecord;
  patch: BookPatch;
  /** What it changes, in words. */
  changes: string[];
  /** Read (nearly) to the end but never marked finished on the reader: what finishing would write instead. Offered, never assumed. */
  finish: { on: string; patch: BookPatch } | null;
}

/** From this percent a book with no finished mark is offered as finished. */
export const NEARLY_DONE = 99;

/** What a record changes about its book, or null when the note already says it all. */
/** Reading this long ago (days) doesn't move a book onto the Reading shelf; its days are still logged. */
export const STALE_DAYS = 60;

export function propose(book: Book, rec: ReaderRecord, statuses: StatusDef[], today: string | null = null): Proposal | null {
  const patch: BookPatch = {};
  const changes: string[] = [];
  const role = book.role;

  // Days read, merged into the log (the reader's own figure wins for a day it has).
  const have = new Map(book.log.map((e) => [e.date, e]));
  let addedDays = 0;
  for (const d of rec.days) {
    const entry: LogEntry = book.pages ? { date: d.date, page: Math.round((d.percent / 100) * book.pages), percent: null } : { date: d.date, page: null, percent: d.percent };
    const old = have.get(d.date);
    if (old && (old.page === entry.page && old.percent === entry.percent)) continue;
    if (!old) addedDays++;
    have.set(d.date, entry);
  }
  const log = [...have.values()].sort((a, b) => a.date.localeCompare(b.date));

  if (rec.status === "complete") {
    const on = rec.finished ?? rec.lastRead;
    if (role !== "read" && on) {
      Object.assign(patch, finish({ ...book, log }, on, statuses));
      if (!book.started && rec.firstRead) patch.started = rec.firstRead;
      changes.push(`finished ${on}`);
    } else if (role === "read" && !book.finished && on) {
      patch.finished = on;
      const y = Number(on.slice(0, 4));
      if (!book.yearsRead.includes(y)) patch.yearsRead = [...book.yearsRead, y];
      if (!book.timesRead) patch.timesRead = 1;
      changes.push(`finished date ${on}`);
    }
  } else if (rec.status === "abandoned") {
    if (role !== "stopped" && role !== "read") {
      patch.status = statusFor("stopped", statuses);
      changes.push("stopped reading");
    }
  } else if (rec.percent !== null && rec.percent > 0 && (role === "reading" || !stale(rec.lastRead, today))) {
    if (role !== "reading" && role !== "read") {
      patch.status = statusFor("reading", statuses);
      if (rec.firstRead) patch.started = rec.firstRead;
      changes.push(`started${rec.firstRead ? ` ${rec.firstRead}` : ""}`);
    } else if (role === "reading" && !book.started && rec.firstRead) {
      patch.started = rec.firstRead;
      changes.push(`started ${rec.firstRead}`);
    }
    if (role !== "read") {
      if (book.pages) {
        const page = Math.round((rec.percent / 100) * book.pages);
        if (page !== book.page) {
          patch.page = page;
          changes.push(`page ${page} of ${book.pages}`);
        }
      } else if (rec.percent !== book.progress) {
        patch.progress = rec.percent;
        changes.push(`${Math.round(rec.percent)}%`);
      }
    }
  }
  const logChanged = log.length !== book.log.length || log.some((e, i) => e.page !== book.log[i].page || e.percent !== book.log[i].percent);
  if (logChanged && !patch.log) patch.log = log;
  if (addedDays) changes.push(`${addedDays} day${addedDays === 1 ? "" : "s"} read`);
  if (rec.rating && book.rating === null) {
    patch.rating = rec.rating;
    changes.push(`${rec.rating}★`);
  }
  if (book.digital !== true) {
    patch.digital = true;
    if (changes.length) changes.push("e-book");
  }
  let offer: Proposal["finish"] = null;
  const on = rec.lastRead;
  if ((rec.status === null || rec.status === "reading") && (rec.percent ?? 0) >= NEARLY_DONE && role !== "read" && on) {
    const done: BookPatch = { ...patch, ...finish({ ...book, log }, on, statuses) };
    delete done.progress;
    if (book.pages) done.page = book.pages;
    else done.progress = 100;
    if (!book.started && rec.firstRead) done.started = rec.firstRead;
    done.log ??= patch.log;
    if (done.log === undefined) delete done.log;
    offer = { on, patch: done };
  }
  if (!changes.length && !offer) return null;
  return { book, record: rec, patch, changes, finish: offer };
}

const stale = (lastRead: string | null, today: string | null): boolean =>
  !!today && (!lastRead || (Date.parse(today) - Date.parse(lastRead)) / 86400000 > STALE_DAYS);

export interface Sync {
  proposals: Proposal[];
  /** On the reader but not found among the books. */
  unmatched: ReaderRecord[];
  /** Matched, nothing new. */
  upToDate: number;
  /** Records marked "Not a book". */
  hidden: number;
}

/** How a record is remembered as "Not a book". */
export const hideKey = (rec: ReaderRecord): string => rec.title.trim().toLowerCase();

/** Whether a record was read to the end: such a book is added as Read, with when. */
export const readToEnd = (rec: ReaderRecord): string | null => (rec.status === "complete" || (rec.percent ?? 0) >= 100 ? (rec.finished ?? rec.lastRead) : null);

export function plan(records: ReaderRecord[], books: Book[], statuses: StatusDef[], today: string | null = null, notBooks: ReadonlySet<string> = new Set()): Sync {
  const proposals: Proposal[] = [];
  const unmatched: ReaderRecord[] = [];
  let upToDate = 0;
  let hidden = 0;
  const taken = new Set<string>();
  for (const rec of records) {
    const b = matchBook(rec, books);
    if (!b) {
      if (notBooks.has(hideKey(rec))) hidden++;
      else if (rec.percent || rec.status || rec.minutes >= 5) unmatched.push(rec);
      continue;
    }
    if (taken.has(b.path)) continue;
    taken.add(b.path);
    const p = propose(b, rec, statuses, today);
    if (p) proposals.push(p);
    else upToDate++;
  }
  unmatched.sort((a, b) => (b.lastRead ?? "").localeCompare(a.lastRead ?? "") || a.title.localeCompare(b.title));
  return { proposals, unmatched, upToDate, hidden };
}
