// The bookshelf: which shelf each book stands on (by status, place, genre, author or year read),
// the order along the shelf, and how each spine looks — thicker for more pages, a steady height and
// colour from the title, so a book looks the same every time you see it. Pure.

import { Book, placeLabel, sortAuthor, sortTitle } from "./books";
import { Role, StatusDef } from "./statuses";

export type GroupBy = "status" | "place" | "genre" | "author" | "year";
export type SortBy = "author" | "title" | "recent" | "rating";

export const GROUP_LABEL: Record<GroupBy, string> = { status: "Status", place: "Place", genre: "Genre", author: "Author", year: "Year read" };
export const SORT_LABEL: Record<SortBy, string> = { author: "Author", title: "Title", recent: "Recent", rating: "Rating" };

export interface Shelf {
  key: string;
  label: string;
  books: Book[];
  /** For a status shelf: its role, so the view can show progress on the reading one. */
  role?: Role;
}

const ROLE_ORDER: Role[] = ["reading", "unread", "want", "read", "stopped"];

/** A steady number from a string, so the same title always gets the same spine. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const SPINE_COLOURS = 8;

export interface Spine {
  /** px wide, from the page count. */
  width: number;
  /** % of the shelf's height. */
  height: number;
  /** 0 … SPINE_COLOURS-1, a theme colour. */
  colour: number;
  /** A little variety in the band at the top and bottom. */
  bands: 0 | 1 | 2;
}

/** Thicker for longer books (square root, so a 1,000-page book isn't four times a 250-page one). */
export function spine(b: Book, min = 26, max = 58): Spine {
  const h = hash(b.title + "|" + (b.authors[0] ?? ""));
  const pages = b.pages ?? 280 + (h % 160);
  const t = Math.min(1, Math.max(0, (Math.sqrt(pages) - 9) / (Math.sqrt(1200) - 9)));
  return {
    width: Math.round(min + t * (max - min)),
    height: 80 + ((h >>> 8) % 21),
    colour: (h >>> 4) % SPINE_COLOURS,
    bands: ((h >>> 12) % 3) as 0 | 1 | 2,
  };
}

export function sortBooks(books: Book[], by: SortBy): Book[] {
  const t = (b: Book) => sortTitle(b.title);
  const cmp: Record<SortBy, (a: Book, b: Book) => number> = {
    author: (a, b) => sortAuthor(a).localeCompare(sortAuthor(b)) || t(a).localeCompare(t(b)),
    title: (a, b) => t(a).localeCompare(t(b)),
    recent: (a, b) => lastTouched(b).localeCompare(lastTouched(a)) || t(a).localeCompare(t(b)),
    rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || t(a).localeCompare(t(b)),
  };
  return [...books].sort(cmp[by]);
}

/** The latest date anything happened to it: finished, last logged, started, bought. */
export function lastTouched(b: Book): string {
  return [b.finished, b.log[b.log.length - 1]?.date, b.started, b.bought].filter((x): x is string => !!x).sort().pop() ?? "";
}

/** Books arranged into shelves. Empty status shelves are kept for "reading" so there's somewhere to start. */
export function shelves(books: Book[], by: GroupBy, sort: SortBy, statuses: StatusDef[]): Shelf[] {
  const groups = new Map<string, Shelf>();
  const put = (key: string, label: string, b: Book, role?: Role) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label, books: [], ...(role ? { role } : {}) }));
    g.books.push(b);
  };
  for (const b of books) {
    if (by === "status") {
      const def = statuses.find((s) => s.name.toLowerCase() === (b.status ?? "").toLowerCase());
      if (def) put(def.name, def.name, b, def.role);
      else put(b.status ? `?${b.status}` : "?", b.status ?? "No status", b, "unread");
    } else if (by === "place") {
      const p = placeLabel(b.place);
      if (p) put(p, p, b);
      else if (b.lentTo) put("~lent", "Lent out", b);
      else if (b.physical !== true && b.digital === true) put("~digital", "E-books", b);
      else put("~none", "No place yet", b);
    } else if (by === "genre") {
      const g = b.genres[0];
      put(g ?? "~none", g ?? "No genre", b);
    } else if (by === "author") {
      const a = b.authors[0];
      put(a ?? "~none", a ?? "No author", b);
    } else {
      const ys = [...b.yearsRead, ...(b.finished ? [Number(b.finished.slice(0, 4))] : [])];
      const y = ys.length ? Math.max(...ys) : null;
      put(y ? String(y) : "~none", y ? String(y) : "Not read yet", b);
    }
  }
  const out = [...groups.values()];
  for (const g of out) g.books = sortBooks(g.books, sort);
  // Shelves with no value of their own ("No place yet", "Lent out") go last, in that order.
  const special = (g: Shelf) => (g.key.startsWith("~") || g.key.startsWith("?") ? 1 : 0);
  const rank = (g: Shelf): string => {
    if (by === "status") {
      const i = statuses.findIndex((s) => s.name === g.key);
      return i >= 0 ? `${ROLE_ORDER.indexOf(g.role!)}${String(i).padStart(3, "0")}` : g.key.toLowerCase();
    }
    if (by === "year" && !special(g)) return String(9999 - Number(g.key)).padStart(4, "0");
    return by === "author" && !special(g) ? sortAuthor({ authors: [g.key] } as Book) : g.key.toLowerCase();
  };
  out.sort((a, b) => special(a) - special(b) || rank(a).localeCompare(rank(b)));
  if (by === "status" && !out.some((g) => g.role === "reading")) {
    const def = statuses.find((s) => s.role === "reading");
    if (def) out.unshift({ key: def.name, label: def.name, books: [], role: "reading" });
  }
  return out;
}
