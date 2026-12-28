// Changes to a book, as patches of its properties: what starting, logging a page, finishing,
// lending or buying a book writes, and how a patch lands in the note's frontmatter (including the
// Brewin Inventory tag, kept on exactly the paper books you own). Pure.

import { Book, LogEntry, clampPct, get, tagsOf } from "./books";
import { Role, StatusDef, statusFor } from "./statuses";

/** A change to one book. `null` empties a property. */
export interface BookPatch {
  authors?: string[] | null;
  title?: string | null;
  status?: string | null;
  cover?: string | null;
  genres?: string[] | null;
  physical?: boolean | null;
  digital?: boolean | null;
  pages?: number | null;
  page?: number | null;
  progress?: number | null;
  started?: string | null;
  finished?: string | null;
  timesRead?: number | null;
  yearsRead?: number[] | null;
  rating?: number | null;
  review?: string | null;
  isbn?: string | null;
  published?: string | null;
  bought?: string | null;
  price?: number | null;
  place?: string | null;
  lentTo?: string | null;
  lentDate?: string | null;
  comments?: string | null;
  log?: LogEntry[] | null;
}

/** The property each patch field writes. */
export const FIELD: Record<keyof BookPatch, string> = {
  authors: "author", title: "title", status: "status", cover: "cover", genres: "genre", physical: "physical", digital: "digital",
  pages: "pages", page: "page", progress: "progress", started: "started", finished: "finished", timesRead: "read",
  yearsRead: "years read", rating: "rating", review: "review", isbn: "isbn", published: "published", bought: "bought date",
  price: "bought price", place: "place", lentTo: "lent to", lentDate: "lent date", comments: "comments", log: "log",
};

export interface WriteOptions {
  /** Write authors as [[links]]. */
  linkAuthors: boolean;
  /** The tag that marks a book (e.g. "Book"); a new book note gets it. */
  bookTag: string;
  /** Brewin Inventory's tag prefix and the category books go under; empty prefix: no Inventory tag. */
  inventoryPrefix: string;
  inventoryCategory: string;
  statuses: StatusDef[];
}

const asLink = (name: string) => (/^\[\[.*\]\]$/.test(name.trim()) ? name.trim() : `[[${name.trim()}]]`);

/** The value a field is written as. */
function written(k: keyof BookPatch, v: unknown, o: WriteOptions): unknown {
  if (k === "authors") return (v as string[]).map((a) => (o.linkAuthors ? asLink(a) : a));
  if (k === "yearsRead") return [...new Set(v as number[])].sort().map(String);
  if (k === "log") return logMap(v as LogEntry[]);
  return v;
}

/** A log as the map it's written as: date → page, or "45%" when only the percentage is known. */
export function logMap(entries: LogEntry[]): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) out[e.date] = e.page !== null ? e.page : `${e.percent ?? 0}%`;
  return out;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** Lays a patch over a note's frontmatter (in place), then puts the Inventory tag right. */
export function applyPatch(fm: Record<string, unknown>, patch: BookPatch, o: WriteOptions): void {
  for (const k of Object.keys(patch) as (keyof BookPatch)[]) {
    const field = FIELD[k];
    if (!field) continue;
    const v = patch[k];
    const existing = Object.keys(fm).find((x) => x.toLowerCase() === field);
    // A title is only kept in step where the note already has one; otherwise the note's name says it.
    if (k === "title" && existing === undefined) continue;
    // Emptying a property the note doesn't have would only add a blank key to it.
    if (isEmpty(v)) {
      if (existing !== undefined) fm[existing] = null;
      continue;
    }
    fm[existing ?? field] = written(k, v, o);
  }
  syncInventoryTag(fm, o);
}

/** Whether the note, as its frontmatter now stands, is a paper book you own. */
export function ownsPaperFm(fm: Record<string, unknown>, statuses: StatusDef[]): boolean {
  const physical = get(fm, "physical");
  const status = get(fm, "status");
  const s = typeof status === "string" ? status.trim().toLowerCase() : "";
  const role: Role = statuses.find((d) => d.name.toLowerCase() === s)?.role ?? "unread";
  const sold = get(fm, "sold date");
  const active = get(fm, "active");
  return (physical === true || physical === "true") && role !== "want" && !sold && active !== false && active !== "false";
}

/**
 * The Brewin Inventory tag (`Inventory/Books`) on paper books you own and on nothing else, so they
 * show among your things there. Other Inventory tags a book was given by hand are left alone.
 */
export function syncInventoryTag(fm: Record<string, unknown>, o: WriteOptions): void {
  const prefix = o.inventoryPrefix.trim().replace(/^#/, "");
  if (!prefix) return;
  const tag = `${prefix}/${o.inventoryCategory.trim() || "Books"}`;
  const tags = tagsOf(fm);
  const has = tags.some((t) => t.toLowerCase() === tag.toLowerCase());
  const owned = ownsPaperFm(fm, o.statuses);
  if (owned === has) return;
  const key = Object.keys(fm).find((x) => x.toLowerCase() === "tags") ?? "tags";
  fm[key] = owned ? [...tags, tag] : tags.filter((t) => t.toLowerCase() !== tag.toLowerCase());
}

// ── Actions ─────────────────────────────────────────────────────────────────

const yearOf = (iso: string) => Number(iso.slice(0, 4));

/** Start (or start again): the reading status, today as started, back to page 0 on a re-read. */
export function startReading(b: Book, today: string, statuses: StatusDef[]): BookPatch {
  const p: BookPatch = { status: statusFor("reading", statuses), started: today };
  if (b.role === "read" || b.role === "stopped") {
    p.finished = null;
    if (b.page !== null) p.page = 0;
    if (b.progress !== null) p.progress = 0;
  }
  return p;
}

/** Where you are now, as a page (or a percent when the page count isn't known), logged for today. */
export function logProgress(b: Book, at: { page?: number; percent?: number }, today: string, statuses: StatusDef[]): BookPatch {
  const p: BookPatch = {};
  let entry: LogEntry;
  if (at.page !== undefined) {
    const page = Math.max(0, Math.round(b.pages ? Math.min(at.page, b.pages) : at.page));
    p.page = page;
    if (b.progress !== null && b.pages) p.progress = clampPct((page / b.pages) * 100);
    entry = { date: today, page, percent: null };
  } else {
    const pct = clampPct(at.percent ?? 0);
    if (b.pages) {
      const page = Math.round((pct / 100) * b.pages);
      p.page = page;
      entry = { date: today, page, percent: null };
    } else {
      p.progress = pct;
      entry = { date: today, page: null, percent: pct };
    }
  }
  p.log = [...baseline(b, entry, today), ...b.log.filter((e) => e.date !== today), entry];
  if (b.role !== "reading") Object.assign(p, startReading(b, today, statuses), { page: p.page, progress: p.progress });
  if (p.page === undefined) delete p.page;
  if (p.progress === undefined) delete p.progress;
  return p;
}

/**
 * Before a book's first log entry, where it already was: dated when it was started (or yesterday),
 * so the pages read before logging began don't count as read today.
 */
function baseline(b: Book, first: LogEntry, today: string): LogEntry[] {
  if (b.log.length || b.role === "read") return [];
  const date = b.started && b.started < today ? b.started : new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  if (b.page !== null && b.page > 0 && first.page !== null && b.page <= first.page) return [{ date, page: b.page, percent: null }];
  if (!b.pages && b.progress !== null && b.progress > 0 && first.percent !== null && b.progress <= first.percent) return [{ date, page: null, percent: b.progress }];
  return [];
}

/** Finished: the read status, today (or `on`), one more read, its year, and the last page. */
export function finish(b: Book, on: string, statuses: StatusDef[], extra: { rating?: number | null; review?: string | null } = {}): BookPatch {
  const p: BookPatch = {
    status: statusFor("read", statuses),
    finished: on,
    timesRead: b.timesRead + 1,
    yearsRead: [...b.yearsRead, yearOf(on)],
  };
  if (!b.started && b.role !== "read") p.started = b.log[0]?.date ?? null;
  if (p.started === null) delete p.started;
  if (b.page !== null && b.pages) p.page = b.pages;
  if (b.progress !== null) p.progress = 100;
  const last = b.log[b.log.length - 1];
  const end: LogEntry = b.pages ? { date: on, page: b.pages, percent: null } : { date: on, page: null, percent: 100 };
  const alreadyThere = !!last && last.date === on && (end.page !== null ? last.page === end.page : last.percent === 100);
  if (b.log.length && !alreadyThere) p.log = [...b.log.filter((e) => e.date !== on), end];
  if (extra.rating !== undefined) p.rating = extra.rating;
  if (extra.review !== undefined) p.review = extra.review;
  return p;
}

/** Moving a book into any status by role, with what that role means for its dates. */
export function moveTo(b: Book, role: Role, today: string, statuses: StatusDef[]): BookPatch {
  if (role === "reading") return startReading(b, today, statuses);
  if (role === "read") return finish(b, today, statuses);
  const p: BookPatch = { status: statusFor(role, statuses) };
  // Bought it: a wished-for book becomes one you own, bought today unless a date is already there.
  if (b.role === "want" && role === "unread" && !b.bought) p.bought = today;
  return p;
}

export const lend = (to: string, today: string): BookPatch => ({ lentTo: to.trim(), lentDate: today });
export const gotBack = (): BookPatch => ({ lentTo: null, lentDate: null });

/** A change made to several books at once. */
export type BulkChange = { kind: "place"; place: string } | { kind: "status"; status: string; role: Role } | { kind: "genre"; genre: string };

/**
 * What a bulk change writes to one book; null when it already has it. Books marked finished in bulk
 * get no date (they weren't read today), so they don't count towards this year.
 */
export function bulkPatch(b: Book, c: BulkChange, today: string, statuses: StatusDef[]): BookPatch | null {
  if (c.kind === "place") return b.place === c.place ? null : { place: c.place };
  if (c.kind === "genre") return b.genres.some((g) => g.toLowerCase() === c.genre.toLowerCase()) ? null : { genres: [...b.genres, c.genre] };
  if ((b.status ?? "").toLowerCase() === c.status.toLowerCase()) return null;
  if (c.role === "read") return { status: c.status, ...(b.timesRead ? {} : { timesRead: 1 }) };
  return { ...moveTo(b, c.role, today, statuses), status: c.status };
}

/**
 * Whether to ask "Still reading?": on the Reading shelf, nothing logged (or since it was started) for
 * `weeks` weeks, and not told to Keep within that time. A book with neither date is never asked about.
 */
export function isStuck(b: Book, today: string, weeks: number, keptOn: string | null = null): boolean {
  if (weeks <= 0 || b.role !== "reading") return false;
  const last = [b.log[b.log.length - 1]?.date, b.started, keptOn].filter((d): d is string => !!d).sort().pop();
  if (!last || (!b.log.length && !b.started)) return false;
  return (Date.parse(today) - Date.parse(last)) / 86400000 >= weeks * 7;
}

/** A label for the Undo button. */
export function changeLabel(title: string, keys: string[]): string {
  const k = new Set(keys);
  if (k.has("lentTo")) return `lending ${title}`;
  if (k.has("finished") && k.has("timesRead")) return `finishing ${title}`;
  if (k.has("log")) return `progress on ${title}`;
  if (k.has("status")) return `${title}'s status`;
  if (k.size === 1 && k.has("rating")) return `rating ${title}`;
  if (k.size === 1 && k.has("place")) return `move ${title}`;
  return `edit ${title}`;
}
