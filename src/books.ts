// A book is a note: its properties say who wrote it, where it is on the reading path (status,
// started, finished, the page you're on), what you thought of it, and, for a book you own, the same
// things Brewin Inventory keeps about anything you own (bought date, bought price, place, lent to).
// This module reads those properties as people actually write them into one shape. Pure.

import { Role, StatusDef, roleOf } from "./statuses";

export interface LogEntry {
  date: string;
  /** The page reached that day, or null when only a percentage is known. */
  page: number | null;
  /** Percent through the book (0–100), when the entry was written as "45%". */
  percent: number | null;
}

export interface Book {
  path: string;
  /** The note's name, e.g. "Moby Dick - Herman Melville". */
  name: string;
  title: string;
  authors: string[];
  status: string | null;
  role: Role;
  /** A web address, a `[[file]]` link or a vault path, as written. */
  cover: string | null;
  genres: string[];
  physical: boolean | null;
  digital: boolean | null;
  pages: number | null;
  page: number | null;
  /** Percent through, as written in `progress` (0–100). */
  progress: number | null;
  started: string | null;
  finished: string | null;
  /** How many times it has been read (`read`). */
  timesRead: number;
  /** The years it was read in (`years read`). */
  yearsRead: number[];
  /** 0.5 to 5 stars. */
  rating: number | null;
  review: string | null;
  isbn: string | null;
  published: string | null;
  // The properties Brewin Inventory uses for anything you own, under the same names.
  bought: string | null;
  price: number | null;
  place: string | null;
  lentTo: string | null;
  lentToRaw: string | null;
  lentDate: string | null;
  soldDate: string | null;
  active: boolean | null;
  comments: string | null;
  log: LogEntry[];
  tags: string[];
}

type FM = Record<string, unknown> | null | undefined;

export const get = (fm: FM, key: string): unknown => {
  if (!fm) return undefined;
  if (key in fm) return fm[key];
  const k = Object.keys(fm).find((x) => x.toLowerCase() === key);
  return k === undefined ? undefined : fm[k];
};

/** "£1,299.50", "16.99", 165 → a number; anything else → null. */
export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/[£$€,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** A date property as YYYY-MM-DD, or null. */
export function toISO(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(v.trim());
  return m ? m[1] : null;
}

/** Text as it should read: a [[link]] shows its target (or its alias). */
export function plain(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map(plain).filter(Boolean).join(", ") || null;
  if (typeof v === "object") return null;
  const s = String(v).trim();
  if (!s) return null;
  return s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, (_, t: string) => t.split("/").pop() as string);
}

/** One name from `[[Herman Melville]]`, `[[People/X|Shown]]` or plain text. */
const linkName = (s: string): string => {
  const m = /^\[\[([^\]|]*)(?:\|([^\]]*))?\]\]$/.exec(s.trim());
  if (!m) return s.trim();
  return (m[2] ?? m[1].split("/").pop() ?? "").trim();
};

/** A list property (or a single value, or "a, b") as plain strings. */
export function list(v: unknown): string[] {
  const raw: unknown[] = Array.isArray(v) ? v : typeof v === "string" ? (v.includes("[[") ? [v] : v.split(/\s*,\s*/)) : v === null || v === undefined ? [] : [v];
  return raw
    .filter((x): x is string | number => typeof x === "string" || typeof x === "number")
    .map((x) => linkName(String(x)))
    .filter(Boolean);
}

/** A file property as written, kept whole: `[[x.jpg]]`, `![[x.jpg]]`, a path or a URL. Lists use their first. */
export function fileRef(v: unknown): string | null {
  const first: unknown = Array.isArray(v) ? (v as unknown[])[0] : v;
  if (typeof first !== "string") return null;
  const s = first.trim().replace(/^!(?=\[\[)/, "");
  return s || null;
}

/** What a file property points at: a vault link target or a web address. */
export function refTarget(ref: string): { kind: "link"; path: string } | { kind: "url"; url: string } | null {
  const s = ref.trim();
  if (/^https?:\/\//i.test(s)) return { kind: "url", url: s };
  const m = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(s);
  const path = (m ? m[1] : s).trim();
  return path ? { kind: "link", path } : null;
}

const toBool = (v: unknown): boolean | null => (v === true || v === "true" ? true : v === false || v === "false" ? false : null);

export const tagsOf = (fm: FM): string[] => {
  const t = get(fm, "tags");
  const l = Array.isArray(t) ? t : typeof t === "string" ? t.split(/[,\s]+/) : [];
  return l.filter((x): x is string => typeof x === "string").map((x) => x.replace(/^#/, "").trim()).filter(Boolean);
};

/** A note in the books folder is a book if it has the tag (or a sub-tag), or an author and a status. */
export function isBook(fm: FM, tag: string): boolean {
  if (!fm) return false;
  const t = tag.toLowerCase();
  if (tagsOf(fm).some((x) => x.toLowerCase() === t || x.toLowerCase().startsWith(t + "/"))) return true;
  return get(fm, "author") !== undefined && get(fm, "status") !== undefined;
}

/** `log:` as written — a map of date → page (`120`) or percent (`"45%"`) — oldest first. */
export function parseLog(v: unknown): LogEntry[] {
  if (!v || typeof v !== "object" || Array.isArray(v)) return [];
  const out: LogEntry[] = [];
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    const date = toISO(k);
    if (!date) continue;
    if (typeof raw === "string" && /%\s*$/.test(raw)) {
      const n = toNumber(raw.replace(/%\s*$/, ""));
      if (n !== null) out.push({ date, page: null, percent: clampPct(n) });
      continue;
    }
    const n = toNumber(raw);
    if (n !== null && n >= 0) out.push({ date, page: Math.round(n), percent: null });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const clampPct = (n: number): number => Math.max(0, Math.min(100, Math.round(n * 10) / 10));

/** "Moby Dick - Herman Melville" → title and author, when the note's name is written that way. */
export function splitName(name: string, authors: string[]): { title: string; author: string | null } {
  const i = name.lastIndexOf(" - ");
  if (i <= 0) return { title: name.trim(), author: null };
  const tail = name.slice(i + 3).trim();
  const head = name.slice(0, i).trim();
  // Only split off what looks like the author: one of the listed authors, or (with none listed) a name.
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const last = (x: string) => norm(x.trim().split(/\s+/).pop() ?? "");
  const same = (a: string) => norm(a) === norm(tail) || norm(a).includes(norm(tail)) || norm(tail).includes(norm(a)) || (last(a).length > 2 && last(a) === last(tail));
  if (authors.length ? authors.some(same) : /^[A-Z][\w.'’ -]*$/.test(tail)) {
    return { title: head, author: tail };
  }
  return { title: name.trim(), author: null };
}

export function bookFromFrontmatter(path: string, name: string, fm: FM, statuses: StatusDef[]): Book {
  const authors = list(get(fm, "author") ?? get(fm, "authors"));
  const split = splitName(name, authors);
  const titleProp = plain(get(fm, "title"));
  const status = plain(get(fm, "status"));
  const rating = toNumber(get(fm, "rating"));
  const years = (Array.isArray(get(fm, "years read")) ? (get(fm, "years read") as unknown[]) : [get(fm, "years read")])
    .map((y) => toNumber(y))
    .filter((y): y is number => y !== null && y > 1000 && y < 3000)
    .map(Math.round);
  const pages = toNumber(get(fm, "pages"));
  const page = toNumber(get(fm, "page"));
  const progress = toNumber(typeof get(fm, "progress") === "string" ? String(get(fm, "progress")).replace(/%\s*$/, "") : get(fm, "progress"));
  const times = toNumber(get(fm, "read"));
  return {
    path,
    name,
    title: titleProp ?? split.title,
    authors: authors.length ? authors : split.author ? [split.author] : [],
    status,
    role: roleOf(status, statuses),
    cover: fileRef(get(fm, "cover")),
    genres: list(get(fm, "genre") ?? get(fm, "genres")),
    physical: toBool(get(fm, "physical")),
    digital: toBool(get(fm, "digital")),
    pages: pages !== null && pages > 0 ? Math.round(pages) : null,
    page: page !== null && page >= 0 ? Math.round(page) : null,
    progress: progress !== null ? clampPct(progress) : null,
    started: toISO(get(fm, "started")),
    finished: toISO(get(fm, "finished")),
    timesRead: times !== null && times > 0 ? Math.round(times) : 0,
    yearsRead: [...new Set(years)].sort(),
    rating: rating !== null && rating > 0 ? Math.min(5, Math.round(rating * 2) / 2) : null,
    review: plain(get(fm, "review")),
    isbn: plain(get(fm, "isbn")),
    published: plain(get(fm, "published")),
    bought: toISO(get(fm, "bought date")),
    price: toNumber(get(fm, "bought price")),
    place: plain(get(fm, "place")),
    lentTo: plain(get(fm, "lent to")),
    lentToRaw: fileRef(get(fm, "lent to")),
    lentDate: toISO(get(fm, "lent date")),
    soldDate: toISO(get(fm, "sold date")),
    active: toBool(get(fm, "active")),
    comments: plain(get(fm, "comments")),
    log: parseLog(get(fm, "log")),
    tags: tagsOf(fm),
  };
}

/** How far through, 0–100, or null when nothing says. A finished book is 100. */
export function percentOf(b: Book): number | null {
  if (b.role === "read") return 100;
  if (b.page !== null && b.pages) return clampPct((b.page / b.pages) * 100);
  return b.progress;
}

/** Whether you have it in your hands: a paper copy, not on the wish list, not sold or given away. */
export const ownsPaper = (b: Book): boolean => b.physical === true && b.role !== "want" && !b.soldDate && b.active !== false;

/** Lent out and not back yet. */
export const isLent = (b: Book): boolean => !!b.lentTo;

/** Where it is, as Brewin Inventory shows it: `Living Room/Bookcase` → "Living Room › Bookcase", `[[Box 3]]` → "in Box 3". */
export function placeLabel(raw: string | null): string {
  if (!raw) return "";
  const s = raw.trim();
  const m = /^\[\[([^\]|]*)(?:\|([^\]]*))?\]\]$/.exec(s);
  if (m) return `in ${(m[2] ?? m[1].split("/").pop() ?? "").trim()}`;
  return s.split("/").map((p) => p.trim()).filter(Boolean).join(" › ");
}

/** Books whose cover is still a web address. */
export const onTheWeb = (books: Book[]): Book[] => books.filter((b) => !!b.cover && refTarget(b.cover)?.kind === "url");

/** Finished books still waiting for a rating, by title. */
export const unrated = (books: Book[]): Book[] => books.filter((b) => b.role === "read" && b.rating === null).sort((a, b) => sortTitle(a.title).localeCompare(sortTitle(b.title)));

export const authorLine = (b: Book): string => b.authors.join(", ");

/** The surname a shelf sorts by: the last word of the first author ("Le Guin" kept whole). */
export function sortAuthor(b: Book): string {
  const a = b.authors[0] ?? "";
  const words = a.replace(/\(.*?\)/g, "").trim().split(/\s+/);
  if (words.length < 2) return a.toLowerCase();
  const particles = new Set(["le", "de", "la", "van", "von", "du", "da", "di"]);
  const i = words.length >= 3 && particles.has(words[words.length - 2].toLowerCase()) ? words.length - 2 : words.length - 1;
  return words.slice(i).join(" ").toLowerCase();
}

/** A title without a leading "The", "A" or "An", for sorting. */
export const sortTitle = (t: string): string => t.toLowerCase().replace(/^(the|a|an)\s+/, "");

/** Every word of the query somewhere in the book's title, authors, genres, status, place, lent to or ISBN. */
export function matches(b: Book, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [b.title, ...b.authors, ...b.genres, b.status, placeLabel(b.place), b.lentTo, b.isbn, b.review, b.published]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function money(n: number, currency: string): string {
  const whole = Math.abs(n) >= 1000 || Number.isInteger(n);
  const s = Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
  return `${n < 0 ? "−" : ""}${currency}${s}`;
}

/** "★★★½" for 3.5. */
export function stars(r: number | null): string {
  if (r === null) return "";
  const full = Math.floor(r);
  return "★".repeat(full) + (r - full >= 0.5 ? "½" : "");
}
