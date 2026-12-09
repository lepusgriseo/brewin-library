// Reading over time: books finished in a year against the goal, by month, pages read from the
// progress logs, genres and ratings; and the same for any range of days, for the weekly review. Pure.

import { Book, LogEntry } from "./books";

/** The page an entry stands for, using the book's page count for a percentage. */
export function pageAt(e: LogEntry, pages: number | null): number | null {
  if (e.page !== null) return e.page;
  if (e.percent !== null && pages) return Math.round((e.percent / 100) * pages);
  return null;
}

/**
 * Pages read per day from a book's log: each entry's gain over the one before. A drop means it was
 * started again, so it counts from page 0. The first entry counts from 0 too.
 */
export function pagesByDay(b: Book): Map<string, number> {
  const out = new Map<string, number>();
  let prev = 0;
  for (const e of b.log) {
    const p = pageAt(e, b.pages);
    if (p === null) continue;
    const gain = p >= prev ? p - prev : p;
    if (gain > 0) out.set(e.date, (out.get(e.date) ?? 0) + gain);
    prev = p;
  }
  return out;
}

/** The dates a book was read on: its log days. */
export const daysRead = (b: Book): string[] => b.log.map((e) => e.date);

/** Whether it was finished in this year: its finished date, or the year listed in `years read`. */
export function finishedInYear(b: Book, year: number): boolean {
  if (b.finished && Number(b.finished.slice(0, 4)) === year) return true;
  return b.yearsRead.includes(year);
}

export interface YearSummary {
  year: number;
  finished: Book[];
  goal: number;
  /** How many the goal expects by `today` (the whole goal for a past year). */
  expected: number;
  /** Books finished per month, Jan–Dec, for those with a finished date. */
  perMonth: number[];
  /** Finished that year with no date: only `years read` says so. */
  undated: number;
  /** Pages of the books finished. */
  pagesFinished: number;
  /** Pages logged, per month. */
  pagesPerMonth: number[];
  pagesLogged: number;
  genres: { name: string; count: number }[];
  authors: { name: string; count: number }[];
  avgRating: number | null;
  rated: number;
  /** Average days from started to finished, where both are known. */
  avgDays: number | null;
  readingDays: number;
}

export function yearSummary(books: Book[], year: number, goal: number, today: string): YearSummary {
  const finished = books.filter((b) => finishedInYear(b, year)).sort((a, b) => (a.finished ?? "").localeCompare(b.finished ?? "") || a.title.localeCompare(b.title));
  const perMonth = Array(12).fill(0) as number[];
  let undated = 0;
  for (const b of finished) {
    if (b.finished && Number(b.finished.slice(0, 4)) === year) perMonth[Number(b.finished.slice(5, 7)) - 1]++;
    else undated++;
  }
  const pagesPerMonth = Array(12).fill(0) as number[];
  const days = new Set<string>();
  for (const b of books) {
    for (const [d, n] of pagesByDay(b)) {
      if (Number(d.slice(0, 4)) !== year) continue;
      pagesPerMonth[Number(d.slice(5, 7)) - 1] += n;
    }
    for (const d of daysRead(b)) if (Number(d.slice(0, 4)) === year) days.add(d);
  }
  const count = (names: string[]) => {
    const m = new Map<string, number>();
    for (const n of names) m.set(n, (m.get(n) ?? 0) + 1);
    return [...m].map(([name, c]) => ({ name, count: c })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  };
  const rated = finished.filter((b) => b.rating !== null);
  const spans = finished
    .filter((b) => b.started && b.finished && b.finished >= b.started)
    .map((b) => (Date.parse(b.finished!) - Date.parse(b.started!)) / 86400000 + 1);
  const ty = Number(today.slice(0, 4));
  const frac = year < ty ? 1 : year > ty ? 0 : dayOfYear(today) / daysInYear(year);
  return {
    year,
    finished,
    goal,
    expected: Math.floor(goal * frac),
    perMonth,
    undated,
    pagesFinished: finished.reduce((s, b) => s + (b.pages ?? 0), 0),
    pagesPerMonth,
    pagesLogged: pagesPerMonth.reduce((a, b) => a + b, 0),
    genres: count(finished.flatMap((b) => b.genres)),
    authors: count(finished.flatMap((b) => b.authors)),
    avgRating: rated.length ? Math.round((rated.reduce((s, b) => s + b.rating!, 0) / rated.length) * 10) / 10 : null,
    rated: rated.length,
    avgDays: spans.length ? Math.round(spans.reduce((a, b) => a + b, 0) / spans.length) : null,
    readingDays: days.size,
  };
}

export function dayOfYear(iso: string): number {
  const y = Number(iso.slice(0, 4));
  return Math.round((Date.UTC(y, Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) - Date.UTC(y, 0, 1)) / 86400000) + 1;
}
const daysInYear = (y: number) => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);

/** "3 ahead", "on track", "2 behind" for the goal so far. */
export function paceText(s: YearSummary): string {
  if (!s.goal) return "";
  const d = s.finished.length - s.expected;
  if (s.finished.length >= s.goal) return "goal reached";
  if (d === 0) return "on track";
  return d > 0 ? `${d} ahead` : `${-d} behind`;
}

export interface RangeSummary {
  from: string;
  to: string;
  /** Finished in the range (by finished date). */
  finished: { path: string; title: string; authors: string[]; rating: number | null; finished: string }[];
  started: { path: string; title: string }[];
  pages: number;
  days: number;
  /** What's being read now, with how far through. */
  reading: { path: string; title: string; percent: number | null }[];
}

/** One range of days (inclusive), for the weekly and monthly reviews. */
export function rangeSummary(books: Book[], from: string, to: string, percent: (b: Book) => number | null): RangeSummary {
  const inRange = (d: string | null) => !!d && d >= from && d <= to;
  let pages = 0;
  const days = new Set<string>();
  for (const b of books) {
    for (const [d, n] of pagesByDay(b)) if (inRange(d)) pages += n;
    for (const d of daysRead(b)) if (inRange(d)) days.add(d);
  }
  return {
    from,
    to,
    finished: books
      .filter((b) => inRange(b.finished))
      .sort((a, b) => a.finished!.localeCompare(b.finished!))
      .map((b) => ({ path: b.path, title: b.title, authors: b.authors, rating: b.rating, finished: b.finished! })),
    started: books.filter((b) => inRange(b.started)).map((b) => ({ path: b.path, title: b.title })),
    pages,
    days: days.size,
    reading: books.filter((b) => b.role === "reading").map((b) => ({ path: b.path, title: b.title, percent: percent(b) })),
  };
}
