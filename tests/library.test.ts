import { test } from "node:test";
import assert from "node:assert/strict";
import { bookFromFrontmatter, isBook, parseLog, percentOf, placeLabel, splitName, sortAuthor, matches, stars } from "../src/books";
import { DEFAULT_STATUSES, cleanStatuses, roleOf, statusFor } from "../src/statuses";
import { applyPatch, bulkPatch, finish, isStuck, logProgress, moveTo, startReading, syncInventoryTag, WriteOptions, lend, gotBack } from "../src/edits";
import { pagesByDay, rangeSummary, yearSummary, paceText, dayOfYear } from "../src/stats";
import { shelves, spine, sortBooks } from "../src/shelves";
import { UndoStack } from "../src/undo";

const S = DEFAULT_STATUSES;
const opts: WriteOptions = { linkAuthors: true, bookTag: "Book", inventoryPrefix: "Inventory", inventoryCategory: "Books", statuses: S };
const mk = (name: string, fm: Record<string, unknown>) => bookFromFrontmatter(`Books/${name}.md`, name, fm, S);

test("reads a book note as the vault writes it", () => {
  const b = mk("Moby Dick - Herman Melville", {
    author: ["[[Herman Melville]]"], status: "To Read", cover: "https://example.org/c.jpg", tags: ["Book"],
    genre: ["Fiction", "Classic Fiction"], physical: true, digital: false, read: "1", "years read": ["2024"], "bought price": "£12.99",
  });
  assert.equal(b.title, "Moby Dick");
  assert.deepEqual(b.authors, ["Herman Melville"]);
  assert.equal(b.role, "unread");
  assert.equal(b.timesRead, 1);
  assert.deepEqual(b.yearsRead, [2024]);
  assert.equal(b.price, 12.99);
  assert.equal(b.physical, true);
});

test("a title with its own dash keeps it unless the tail is the author", () => {
  assert.deepEqual(splitName("Medea and other Plays - Euripides", ["Euripides"]), { title: "Medea and other Plays", author: "Euripides" });
  assert.deepEqual(splitName("Star Wars - A New Hope", ["George Lucas"]), { title: "Star Wars - A New Hope", author: null });
  assert.equal(mk("The GCHQ Puzzle Book", { author: [], status: "To Read" }).title, "The GCHQ Puzzle Book");
});

test("isBook: the tag, a sub-tag, or author + status", () => {
  assert.ok(isBook({ tags: ["Book/Lent"] }, "Book"));
  assert.ok(isBook({ author: "x", status: "Read" }, "Book"));
  assert.ok(!isBook({ tags: ["Bookkeeping"] }, "Book"));
  assert.ok(!isBook({ status: "Read" }, "Book"));
});

test("statuses: custom names keep their roles, missing roles come back", () => {
  const s = cleanStatuses([{ name: "Shelf", role: "unread" }, { name: "Now", role: "reading" }, { name: "now", role: "read" }, { name: "", role: "read" }]);
  assert.equal(roleOf("shelf", s), "unread");
  assert.equal(statusFor("reading", s), "Now");
  assert.ok(s.some((x) => x.role === "read") && s.some((x) => x.role === "want") && s.some((x) => x.role === "stopped"));
  assert.equal(roleOf("Purchase", S), "unread", "an unknown word reads as unread");
});

test("progress: pages, percent, and the log", () => {
  const b = mk("Book - A B", { author: "A B", status: "Reading", pages: 400, log: { "2026-12-01": 40, "2026-12-03": "25%" } });
  assert.equal(b.log.length, 2);
  assert.equal(percentOf({ ...b, page: 100 }), 25);
  const p = logProgress(b, { page: 150 }, "2026-12-05", S);
  assert.equal(p.page, 150);
  assert.equal(p.log!.at(-1)!.page, 150);
  assert.equal(p.status, undefined, "already reading: status untouched");
  const unread = mk("U - A B", { author: "A B", status: "To Read" });
  const q = logProgress(unread, { percent: 12 }, "2026-12-05", S);
  assert.equal(q.status, "Reading");
  assert.equal(q.started, "2026-12-05");
  assert.equal(q.progress, 12);
  assert.deepEqual(parseLog({ "2026-01-02": "x", nope: 3, "2026-01-01": 5 }), [{ date: "2026-01-01", page: 5, percent: null }]);
});

test("finishing counts a read, its year and the last page", () => {
  const b = mk("F - A B", { author: "A B", status: "Reading", pages: 300, page: 280, read: 1, "years read": ["2023"], log: { "2026-12-01": 280 } });
  const p = finish(b, "2026-12-09", S, { rating: 4 });
  assert.equal(p.status, "Read");
  assert.equal(p.timesRead, 2);
  assert.deepEqual(p.yearsRead, [2023, 2026]);
  assert.equal(p.page, 300);
  assert.equal(p.rating, 4);
  assert.equal(p.log!.at(-1)!.page, 300);
  const again = startReading({ ...b, role: "read" }, "2027-01-01", S);
  assert.equal(again.page, 0);
  assert.equal(again.finished, null);
});

test("buying a wished-for book dates it", () => {
  const b = mk("W - A B", { author: "A B", status: "To Purchase" });
  assert.deepEqual(moveTo(b, "unread", "2026-12-09", S), { status: "To Read", bought: "2026-12-09" });
});

test("applyPatch writes Inventory's names and never adds blank keys", () => {
  const fm: Record<string, unknown> = { tags: ["Book"], status: "To Read", physical: true };
  applyPatch(fm, { price: 9.99, bought: "2026-12-01", place: "Living Room/Bookcase", lentTo: null, authors: ["Ann Lee"], yearsRead: [2025, 2024] }, opts);
  assert.equal(fm["bought price"], 9.99);
  assert.equal(fm["bought date"], "2026-12-01");
  assert.equal(fm.place, "Living Room/Bookcase");
  assert.ok(!("lent to" in fm));
  assert.deepEqual(fm.author, ["[[Ann Lee]]"]);
  assert.deepEqual(fm["years read"], ["2024", "2025"]);
  assert.deepEqual(fm.tags, ["Book", "Inventory/Books"], "a paper book you own joins Inventory");
  applyPatch(fm, { ...lend("Sam", "2026-12-02") }, opts);
  assert.equal(fm["lent to"], "Sam");
  applyPatch(fm, gotBack(), opts);
  assert.equal(fm["lent to"], null);
});

test("Inventory tag follows ownership both ways, and is off with no prefix", () => {
  const fm: Record<string, unknown> = { tags: ["Book", "Inventory/Books"], status: "To Purchase", physical: true };
  syncInventoryTag(fm, opts);
  assert.deepEqual(fm.tags, ["Book"], "not bought yet");
  const digital: Record<string, unknown> = { tags: ["Book"], status: "Read", physical: false };
  syncInventoryTag(digital, opts);
  assert.deepEqual(digital.tags, ["Book"]);
  const off: Record<string, unknown> = { tags: ["Book"], status: "Read", physical: true };
  syncInventoryTag(off, { ...opts, inventoryPrefix: "" });
  assert.deepEqual(off.tags, ["Book"]);
});

test("pages by day: gains, restarts, percentages", () => {
  const b = mk("P - A B", { author: "A B", pages: 200, log: { "2026-01-01": 20, "2026-01-02": 50, "2026-01-05": 10, "2026-01-06": "50%" } });
  assert.deepEqual([...pagesByDay(b)], [["2026-01-01", 20], ["2026-01-02", 30], ["2026-01-05", 10], ["2026-01-06", 90]]);
});

test("year summary: goal pace, months, undated reads", () => {
  const books = [
    mk("A - X Y", { author: "X Y", status: "Read", finished: "2026-02-10", started: "2026-02-01", pages: 300, rating: 4, genre: ["Fiction"] }),
    mk("B - X Y", { author: "X Y", status: "Read", "years read": ["2026"], pages: 100, rating: 5, genre: ["Fiction", "Poetry"] }),
    mk("C - X Y", { author: "X Y", status: "Read", finished: "2025-05-01" }),
  ];
  const s = yearSummary(books, 2026, 12, "2026-07-01");
  assert.equal(s.finished.length, 2);
  assert.equal(s.perMonth[1], 1);
  assert.equal(s.undated, 1);
  assert.equal(s.pagesFinished, 400);
  assert.equal(s.avgRating, 4.5);
  assert.equal(s.avgDays, 10);
  assert.equal(s.expected, 5);
  assert.equal(paceText(s), "3 behind");
  assert.equal(s.genres[0].name, "Fiction");
  assert.equal(dayOfYear("2026-01-01"), 1);
});

test("range summary for the review", () => {
  const books = [
    mk("A - X Y", { author: "X Y", status: "Read", finished: "2026-12-03", log: { "2026-12-01": 50, "2026-12-03": 120 }, pages: 120 }),
    mk("B - X Y", { author: "X Y", status: "Reading", started: "2026-12-04", pages: 200, page: 20, log: { "2026-12-04": 20 } }),
  ];
  const r = rangeSummary(books, "2026-12-02", "2026-12-08", percentOf);
  assert.equal(r.finished.length, 1);
  assert.equal(r.pages, 90);
  assert.equal(r.days, 2);
  assert.equal(r.reading[0].percent, 10);
});

test("shelves by status: reading first, statuses in order; spines steady", () => {
  const books = [mk("A - X Y", { author: "X Y", status: "Read" }), mk("B - P Q", { author: "P Q", status: "To Read" }), mk("C - P Q", { author: "P Q", status: "Odd" })];
  const sh = shelves(books, "status", "author", S);
  assert.deepEqual(sh.map((x) => x.label), ["Reading", "To Read", "Read", "Odd"]);
  assert.deepEqual(spine(books[0]), spine(books[0]));
  const thin = spine({ ...books[0], pages: 80 });
  const thick = spine({ ...books[0], pages: 1100 });
  assert.ok(thick.width > thin.width);
  const byPlace = shelves([{ ...books[0], place: "Lounge/Shelf" }, { ...books[1], lentTo: "Sam" }], "place", "title", S);
  assert.deepEqual(byPlace.map((x) => x.label), ["Lounge › Shelf", "Lent out"]);
});

test("sorting, search, places and stars", () => {
  const a = mk("Z - Ursula K. Le Guin", { author: "Ursula K. Le Guin" });
  const b = mk("The A - Mary Shelley", { author: "Mary Shelley" });
  assert.equal(sortAuthor(a), "le guin");
  assert.deepEqual(sortBooks([b, a], "author").map((x) => x.title), ["Z", "The A"]);
  assert.deepEqual(sortBooks([a, b], "title").map((x) => x.title), ["The A", "Z"]);
  assert.ok(matches(b, "shelley the"));
  assert.equal(placeLabel("[[Box 03]]"), "in Box 03");
  assert.equal(placeLabel("Study/Bookcase/Top"), "Study › Bookcase › Top");
  assert.equal(stars(3.5), "★★★½");
});

test("finishing a book logged by percent ends its log at 100%", () => {
  const b = mk("Q - A B", { author: "A B", status: "Reading", progress: 30, log: { "2026-12-09": "30%" } });
  const p = finish(b, "2026-12-09", S);
  assert.deepEqual(p.log, [{ date: "2026-12-09", page: null, percent: 100 }]);
  assert.equal(p.progress, 100);
});

test("a title is only rewritten where the note has one", () => {
  const has: Record<string, unknown> = { title: "Old", tags: ["Book"] };
  applyPatch(has, { title: "New" }, opts);
  assert.equal(has.title, "New");
  const none: Record<string, unknown> = { tags: ["Book"] };
  applyPatch(none, { title: "New" }, opts);
  assert.ok(!("title" in none));
});

test("the first log of a part-read book keeps the earlier pages off today", () => {
  const b = mk("P - A B", { author: "A B", status: "Reading", pages: 400, page: 250 });
  const p = logProgress(b, { page: 270 }, "2026-12-09", S);
  assert.deepEqual(p.log, [{ date: "2026-12-08", page: 250, percent: null }, { date: "2026-12-09", page: 270, percent: null }]);
  assert.equal(pagesByDay({ ...b, log: p.log! }).get("2026-12-09"), 20);
  assert.equal(logProgress({ ...b, started: "2026-11-01" }, { page: 270 }, "2026-12-09", S).log![0].date, "2026-11-01");
  assert.equal(logProgress({ ...b, role: "read" }, { page: 30 }, "2026-12-09", S).log!.length, 1);
});

test("Still reading? after weeks with no log, snoozed by Keep", () => {
  const b = mk("R - A B", { author: "A B", status: "Reading", started: "2026-10-01" });
  assert.equal(isStuck(b, "2026-12-09", 4), true);
  assert.equal(isStuck(b, "2026-10-20", 4), false);
  assert.equal(isStuck(b, "2026-12-09", 4, "2026-12-01"), false);
  assert.equal(isStuck(b, "2026-12-09", 0), false);
  assert.equal(isStuck(mk("N - A B", { author: "A B", status: "Reading" }), "2026-12-09", 4), false);
  assert.equal(isStuck({ ...b, role: "read" }, "2026-12-09", 4), false);
});

test("bulk changes: only what differs, finished without a date, one undo step", () => {
  const b = mk("B - A B", { author: "A B", status: "To Read", place: "Study", genre: ["Fiction"] });
  assert.equal(bulkPatch(b, { kind: "place", place: "Study" }, "2026-12-09", S), null);
  assert.equal(bulkPatch(b, { kind: "genre", genre: "fiction" }, "2026-12-09", S), null);
  assert.deepEqual(bulkPatch(b, { kind: "genre", genre: "Classic" }, "2026-12-09", S), { genres: ["Fiction", "Classic"] });
  assert.deepEqual(bulkPatch(b, { kind: "status", status: "Read", role: "read" }, "2026-12-09", S), { status: "Read", timesRead: 1 });
  const u = new UndoStack();
  const e = (path: string) => ({ path, before: "a", after: "b", label: "x" });
  u.record(e("1"), 0, "g");
  u.record(e("2"), 60_000, "g");
  u.record(e("3"), 60_001);
  assert.equal(u.size, 2);
});
