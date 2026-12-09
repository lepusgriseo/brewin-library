// Dates as the vault writes them (YYYY-MM-DD, local time). Pure.

const pad = (n: number) => String(n).padStart(2, "0");

export const isoOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayISO = (): string => isoOf(new Date());

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthShort = (i: number): string => MONTHS[i] ?? "";

/** "9 Dec 2026", or "9 Dec" in the current year. */
export function niceDate(iso: string | null, today = todayISO()): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const base = `${d} ${MONTHS[m - 1]}`;
  return String(y) === today.slice(0, 4) ? base : `${base} ${y}`;
}

/** Whole days from a to b. */
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** "today", "3 days", "2 weeks", "4 months", "1 year". */
export function howLong(since: string, today = todayISO()): string {
  const d = Math.max(0, daysBetween(since, today));
  if (d === 0) return "today";
  if (d < 14) return `${d} day${d === 1 ? "" : "s"}`;
  if (d < 60) return `${Math.floor(d / 7)} weeks`;
  if (d < 730) return `${Math.floor(d / 30.44)} months`;
  return `${Math.floor(d / 365.25)} years`;
}
