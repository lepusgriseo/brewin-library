import { test } from "node:test";
import assert from "node:assert/strict";
import { bestMatch, cleanIsbn, matchScore, noteName, parseSearch, searchUrl, toIsbn13, withEdition } from "../src/openLibrary";
import { hideKey, matchBook, parseExport, plan, propose, readToEnd } from "../src/kindle";
import { bookFromFrontmatter } from "../src/books";
import { DEFAULT_STATUSES } from "../src/statuses";

const S = DEFAULT_STATUSES;
const mk = (name: string, fm: Record<string, unknown>) => bookFromFrontmatter(`Books/${name}.md`, name, fm, S);

test("ISBNs: checked, hyphens dropped, 10 → 13", () => {
  assert.equal(cleanIsbn("978-0-14-119960-3"), "9780141199603");
  assert.equal(cleanIsbn("9780141199604"), null);
  assert.equal(cleanIsbn("0-306-40615-2"), "0306406152");
  assert.equal(toIsbn13("0306406152"), "9780306406157");
  assert.equal(cleanIsbn("moby dick"), null);
});

test("search addresses send only what was typed", () => {
  assert.match(searchUrl("978 0141199603"), /search\.json\?isbn=9780141199603&/);
  assert.match(searchUrl("moby dick"), /search\.json\?q=moby%20dick&/);
});

const answer = {
  docs: [
    { key: "/works/OL1W", title: "Moby Dick", author_name: ["Herman Melville"], first_publish_year: 1851, number_of_pages_median: 452, isbn: ["0788714058", "9781413518979"], cover_i: 42, subject: ["Whaling"], publisher: ["P"] },
    { key: "/works/OL2W", title: "Moby Dick Study Guide", author_name: ["Someone Else"] },
    { title: 7 },
  ],
};

test("search answers read into candidates", () => {
  const c = parseSearch(answer);
  assert.equal(c.length, 2);
  assert.equal(c[0].isbn, "9781413518979");
  assert.equal(c[0].coverUrl, "https://covers.openlibrary.org/b/id/42-L.jpg");
  assert.equal(c[0].pages, 452);
  assert.equal(c[1].coverUrl, null);
  const e = withEdition(c[0], { number_of_pages: 720, publishers: ["Penguin"], covers: [-1, 99] });
  assert.equal(e.pages, 720);
  assert.equal(e.coverUrl, "https://covers.openlibrary.org/b/id/99-L.jpg");
});

test("matching a lookup to a book you have", () => {
  const c = parseSearch(answer);
  assert.equal(matchScore(c[0], "Moby Dick", ["Herman Melville"]), 1);
  assert.ok(matchScore(c[1], "Moby Dick", ["Herman Melville"]) < 0.8);
  assert.equal(bestMatch(c, "The Moby Dick", ["H. Melville"])?.key, "/works/OL1W");
  assert.equal(bestMatch(c, "Ulysses", ["James Joyce"]), null);
  assert.equal(noteName("Moby Dick", ["Herman Melville"]), "Moby Dick - Herman Melville");
});

const exportFile = {
  version: 1,
  exported: "2026-12-09T08:00:00",
  books: [
    { title: "Prelude to Foundation", authors: ["Isaac Asimov"], percent: 45, status: "reading", first_read: "2026-11-20", last_read: "2026-12-08", read_minutes: 300, days: [{ date: "2026-11-20", percent: 10 }, { date: "2026-12-08", percent: 45 }] },
    { title: "Second Foundation", authors: ["Isaac Asimov"], percent: 100, status: "complete", first_read: "2026-10-01", finished: "2026-10-20", rating: 4 },
    { title: "Some Article", authors: [], percent: 3, status: null },
    { title: "" },
  ],
};

test("the reader's export file", () => {
  const { records, exported } = parseExport(exportFile);
  assert.equal(exported, "2026-12-09T08:00:00");
  assert.equal(records.length, 3);
  assert.equal(records[0].days.length, 2);
  assert.equal(records[1].status, "complete");
});

test("matching reader records: title, then a shared surname", () => {
  const books = [
    mk("Prelude to Foundation - Issac Asimov", { author: ["[[Isaac Asimov]]"], status: "To Read", pages: 400 }),
    mk("Second Foundation - Issac Asimov", { author: ["[[Isaac Asimov]]"], status: "To Read" }),
    mk("Foundation - Someone", { author: ["Someone"], status: "To Read" }),
  ];
  const { records } = parseExport(exportFile);
  assert.equal(matchBook(records[0], books)?.title, "Prelude to Foundation");
  assert.equal(matchBook({ ...records[0], title: "Foundation", authors: ["Isaac Asimov"] }, books), null, "an author that disagrees is not a match");
  const s = plan(records, books, S);
  assert.equal(s.proposals.length, 2);
  assert.equal(s.unmatched.length, 1);
  const prelude = s.proposals.find((p) => p.book.title === "Prelude to Foundation")!;
  assert.equal(prelude.patch.status, "Reading");
  assert.equal(prelude.patch.started, "2026-11-20");
  assert.equal(prelude.patch.page, 180);
  assert.equal(prelude.patch.log!.length, 2);
  assert.equal(prelude.patch.log![1].page, 180);
  const second = s.proposals.find((p) => p.book.title === "Second Foundation")!;
  assert.equal(second.patch.status, "Read");
  assert.equal(second.patch.finished, "2026-10-20");
  assert.equal(second.patch.started, "2026-10-01");
  assert.equal(second.patch.rating, 4);
  assert.equal(second.patch.digital, true);
});

test("old reading logs its days but doesn't move the book", () => {
  const b = mk("Prelude to Foundation - Isaac Asimov", { author: ["Isaac Asimov"], status: "To Read", digital: true });
  const { records } = parseExport(exportFile);
  const p = propose(b, records[0], S, "2027-06-01")!;
  assert.equal(p.patch.status, undefined);
  assert.equal(p.patch.log!.length, 2);
  assert.equal(propose(b, records[0], S, "2026-12-10")!.patch.status, "Reading");
});

test("nothing new: no proposal", () => {
  const b = mk("Second Foundation - Isaac Asimov", { author: ["Isaac Asimov"], status: "Read", finished: "2026-10-20", read: 1, "years read": ["2026"], rating: 4, digital: true });
  const { records } = parseExport(exportFile);
  assert.equal(propose(b, records[1], S), null);
});

test("read to the end with no finished mark: offered, not assumed", () => {
  const { records } = parseExport({ books: [{ title: "Dune", authors: ["Frank Herbert"], percent: 99.5, last_read: "2026-12-05", days: [{ date: "2026-12-05", percent: 99.5 }] }] });
  const b = mk("Dune - Frank Herbert", { author: "Frank Herbert", status: "Reading", pages: 400, digital: true });
  const p = propose(b, records[0], S, "2026-12-09")!;
  assert.equal(p.patch.status, undefined);
  assert.equal(p.finish!.on, "2026-12-05");
  assert.equal(p.finish!.patch.status, "Read");
  assert.equal(p.finish!.patch.finished, "2026-12-05");
  assert.equal(p.finish!.patch.page, 400);
  assert.equal(propose({ ...b, role: "read" }, records[0], S, "2026-12-09")!.finish, null);
});

test("Not a book hides a record; only a full read counts as read", () => {
  const { records } = parseExport({ books: [{ title: "An Article", percent: 100, last_read: "2026-12-05" }, { title: "Half", percent: 50 }] });
  const s = plan(records, [], S, "2026-12-09", new Set([hideKey(records[0])]));
  assert.deepEqual([s.unmatched.length, s.hidden], [1, 1]);
  assert.equal(readToEnd(records[0]), "2026-12-05");
  assert.equal(readToEnd(records[1]), null);
});
