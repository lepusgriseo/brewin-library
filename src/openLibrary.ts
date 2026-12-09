// Looking a book up in Open Library (openlibrary.org, a free public catalogue): the addresses to ask,
// and its answers read into candidates to pick from. Only what's typed — a title, an author, an
// ISBN — is ever sent. Pure; the fetching is done by the caller.

const BASE = "https://openlibrary.org";
const COVERS = "https://covers.openlibrary.org";
const FIELDS = "key,title,subtitle,author_name,first_publish_year,number_of_pages_median,isbn,cover_i,subject,publisher";

export interface Candidate {
  key: string;
  title: string;
  authors: string[];
  year: number | null;
  pages: number | null;
  isbn: string | null;
  coverUrl: string | null;
  subjects: string[];
  publisher: string | null;
}

/** Digits (and a final X) only, when it's a valid ISBN-10 or ISBN-13; otherwise null. */
export function cleanIsbn(s: string): string | null {
  const d = s.replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{13}$/.test(d)) {
    const sum = [...d.slice(0, 12)].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
    return (10 - (sum % 10)) % 10 === Number(d[12]) ? d : null;
  }
  if (/^\d{9}[\dX]$/.test(d)) {
    const sum = [...d].reduce((a, c, i) => a + (c === "X" ? 10 : Number(c)) * (10 - i), 0);
    return sum % 11 === 0 ? d : null;
  }
  return null;
}

/** ISBN-10 → ISBN-13 (978 prefix), so a book is always kept with the longer one. */
export function toIsbn13(isbn: string): string {
  if (isbn.length === 13) return isbn;
  const core = "978" + isbn.slice(0, 9);
  const sum = [...core].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
  return core + ((10 - (sum % 10)) % 10);
}

/** The search address: an ISBN goes in as one, anything else as words. */
export function searchUrl(query: string, limit = 12): string {
  const isbn = cleanIsbn(query);
  const q = isbn ? `isbn=${isbn}` : `q=${encodeURIComponent(query.trim())}`;
  return `${BASE}/search.json?${q}&fields=${FIELDS}&limit=${limit}`;
}

/** The address of one edition, for its page count and publisher. */
export const editionUrl = (isbn: string): string => `${BASE}/isbn/${isbn}.json`;

export const coverById = (id: number, size: "S" | "M" | "L" = "L"): string => `${COVERS}/b/id/${id}-${size}.jpg`;
export const coverByIsbn = (isbn: string, size: "S" | "M" | "L" = "L"): string => `${COVERS}/b/isbn/${isbn}-${size}.jpg?default=false`;

type Doc = Record<string, unknown>;
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

/** Search results read into candidates. `isbn` is the one searched for, kept as the book's own. */
export function parseSearch(json: unknown, isbn: string | null = null): Candidate[] {
  const docs = json && typeof json === "object" && Array.isArray((json as Doc).docs) ? ((json as Doc).docs as Doc[]) : [];
  return docs
    .filter((d) => typeof d.title === "string")
    .map((d) => {
      const isbns = strs(d.isbn);
      const own = isbn ?? isbns.find((x) => x.length === 13 && x.startsWith("978")) ?? isbns.find((x) => cleanIsbn(x)) ?? null;
      const sub = typeof d.subtitle === "string" && d.subtitle.trim() ? d.subtitle.trim() : "";
      return {
        key: typeof d.key === "string" ? d.key : "",
        title: String(d.title).trim() + (sub && isbn ? `: ${sub}` : ""),
        authors: strs(d.author_name).slice(0, 4),
        year: num(d.first_publish_year),
        pages: num(d.number_of_pages_median),
        isbn: own ? toIsbn13(own) : null,
        coverUrl: typeof d.cover_i === "number" ? coverById(d.cover_i) : isbn ? coverByIsbn(isbn) : null,
        subjects: strs(d.subject).slice(0, 8),
        publisher: strs(d.publisher)[0] ?? null,
      };
    });
}

/** An edition's own details laid over a candidate: its page count, publisher and cover. */
export function withEdition(c: Candidate, json: unknown): Candidate {
  if (!json || typeof json !== "object") return c;
  const e = json as Doc;
  const covers = Array.isArray(e.covers) ? (e.covers as unknown[]).filter((x): x is number => typeof x === "number" && x > 0) : [];
  return {
    ...c,
    pages: num(e.number_of_pages) ?? c.pages,
    publisher: strs(e.publishers)[0] ?? c.publisher,
    coverUrl: covers.length ? coverById(covers[0]) : c.coverUrl,
  };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/^(the|a|an)\s+/, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** How well a candidate matches a book you already have (0–1): its title, then a shared surname. */
export function matchScore(c: Candidate, title: string, authors: string[]): number {
  const a = norm(c.title.split(":")[0]);
  const b = norm(title.split(":")[0]);
  if (!a || !b) return 0;
  let t = a === b ? 1 : a.startsWith(b) || b.startsWith(a) ? 0.8 : 0;
  if (!t) {
    const wa = new Set(a.split(" "));
    const wb = b.split(" ");
    const shared = wb.filter((w) => wa.has(w)).length;
    t = (0.6 * shared) / Math.max(wa.size, wb.length);
  }
  if (!authors.length || !c.authors.length) return t * 0.8;
  const surnames = (xs: string[]) => new Set(xs.map((x) => norm(x).split(" ").pop() ?? ""));
  const mine = surnames(authors);
  const agree = [...surnames(c.authors)].some((s) => s && mine.has(s));
  return agree ? t : t * 0.4;
}

/** The best candidate for a book, when it's clearly the one (else null: ask). */
export function bestMatch(cands: Candidate[], title: string, authors: string[]): Candidate | null {
  const scored = cands.map((c) => ({ c, s: matchScore(c, title, authors) })).sort((x, y) => y.s - x.s);
  return scored[0] && scored[0].s >= 0.8 ? scored[0].c : null;
}

/** "Moby Dick - Herman Melville": how a new book's note is named. */
export function noteName(title: string, authors: string[]): string {
  const t = title.trim();
  return authors.length ? `${t} - ${authors[0].trim()}` : t;
}
