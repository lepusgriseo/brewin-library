// A book pulled off the shelf: its cover and details, where it is on the reading path (one tap to
// another status), how far through, your rating and a few lines, lending, and everything else
// about it to edit.

import { App, Modal, Notice } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { Book, authorLine, isLent, money, ownsPaper, placeLabel, toNumber } from "./books";
import { BookPatch, finish, gotBack, lend, logProgress, moveTo } from "./edits";
import { ROLE_LABEL, roleOf } from "./statuses";
import { C, button, chip, drawCover, progressBar, progressText, starInput } from "./ui";
import { howLong, niceDate, todayISO } from "./dates";
import { moreBtn } from "./bar";
import { FillModal } from "./fillModal";
import { cleanIsbn } from "./openLibrary";

export class BookModal extends Modal {
  constructor(app: App, private plugin: BrewinLibraryPlugin, private path: string) {
    super(app);
    this.modalEl.addClass(C("window"), C("book-window"));
  }

  onOpen(): void {
    this.draw();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async apply(patch: BookPatch, tick = false): Promise<void> {
    try {
      await this.plugin.store.update(this.path, patch);
      if (tick) await this.plugin.tickHabit();
    } catch (e) {
      new Notice(`Couldn't save: ${(e as Error).message}`);
    }
    this.draw();
  }

  private draw(): void {
    const b = this.plugin.store.book(this.path);
    const el = this.contentEl;
    el.empty();
    if (!b) {
      el.createDiv({ text: "This book's note has gone." });
      return;
    }
    const s = this.plugin.settings;
    const today = todayISO();
    this.titleEl.setText(b.title);

    const top = el.createDiv({ cls: C("book-top") });
    drawCover(top, b, this.plugin.store, C("book-cover"));
    const info = top.createDiv({ cls: C("book-info") });
    if (b.authors.length) info.createDiv({ cls: C("book-author"), text: authorLine(b) });
    const facts = [b.pages ? `${b.pages} pages` : "", b.published ? `published ${b.published}` : "", [b.physical ? "paper" : "", b.digital ? "e-book" : ""].filter(Boolean).join(" + ")].filter(Boolean);
    if (facts.length) info.createDiv({ cls: C("muted"), text: facts.join(" · ") });
    if (b.genres.length) {
      const g = info.createDiv({ cls: C("pills") });
      for (const x of b.genres) g.createSpan({ cls: C("pill"), text: x });
    }
    const where = [ownsPaper(b) && b.place ? placeLabel(b.place) : "", b.timesRead ? `read ${b.timesRead === 1 ? "once" : `${b.timesRead} times`}${b.yearsRead.length ? ` (${b.yearsRead.join(", ")})` : ""}` : ""].filter(Boolean);
    if (where.length) info.createDiv({ cls: C("muted"), text: where.join(" · ") });

    // The reading path: every status, the book's own one on.
    const path = el.createDiv({ cls: C("chips") });
    path.setAttr("role", "group");
    path.setAttr("aria-label", "Status");
    const current = (b.status ?? "").toLowerCase();
    for (const st of s.statuses) {
      const c = chip(path, st.name, st.name.toLowerCase() === current);
      c.setAttr("title", ROLE_LABEL[st.role]);
      c.addEventListener("click", () => {
        if (st.name.toLowerCase() === current) return;
        const p = moveTo(b, st.role, today, s.statuses);
        // A status with the same role as another (two "finished" words, say) is written as chosen.
        if (roleOf(st.name, s.statuses) === st.role) p.status = st.name;
        void this.apply(p, st.role === "read");
      });
    }
    if (b.status && !s.statuses.some((x) => x.name.toLowerCase() === current)) path.createSpan({ cls: C("muted"), text: `“${b.status}” isn't one of your statuses (settings).` });

    // The one thing to do next sits at the foot of the window.
    let act: (foot: HTMLElement) => void = () => undefined;
    if (b.role === "reading") act = this.drawProgress(el, b);
    else if (b.role === "unread" || b.role === "stopped") {
      act = (foot) => button(foot, b.role === "stopped" ? "Pick it up again" : "Start reading", { cta: true }).addEventListener("click", () => void this.apply(moveTo(b, "reading", today, s.statuses)));
    } else if (b.role === "want") {
      act = (foot) => button(foot, "Got it", { cta: true }).addEventListener("click", () => void this.apply(moveTo(b, "unread", today, s.statuses)));
    }

    // What you thought: stars and a few lines, once it's been read (or is being read).
    if (b.role === "read" || b.role === "reading" || b.role === "stopped" || b.timesRead) {
      const opinion = el.createDiv({ cls: C("section") });
      const head = opinion.createDiv({ cls: C("section-head") });
      head.createSpan({ text: "Your rating" });
      if (b.rating) head.createSpan({ cls: C("muted"), text: ` ${b.rating} of 5 · tap a full star again for a half` });
      starInput(opinion, b.rating, (v) => void this.apply({ rating: v }));
      const review = opinion.createEl("textarea", { cls: C("textarea"), attr: { rows: "3", placeholder: "A few lines: what stayed with you", "aria-label": "Review" } });
      review.value = b.review ?? "";
      review.addEventListener("change", () => void this.apply({ review: review.value.trim() || null }));
    }

    if (s.lendingOn && b.physical && b.role !== "want") this.drawLending(el, b);

    const dates = [b.started ? `started ${niceDate(b.started, today)}` : "", b.finished ? `finished ${niceDate(b.finished, today)}` : "", b.bought ? `bought ${niceDate(b.bought, today)}${b.price !== null ? ` for ${money(b.price, s.currency)}` : ""}` : b.price !== null ? `cost ${money(b.price, s.currency)}` : ""].filter(Boolean);
    if (dates.length) el.createDiv({ cls: [C("muted"), C("book-dates")], text: dates.join(" · ") });

    this.drawEdit(el, b);

    const foot = el.createDiv({ cls: C("foot") });
    const openNote = () => {
      this.close();
      void this.app.workspace.openLinkText(b.path, "", "tab");
    };
    moreBtn(foot, `More for ${b.title}`, () => [
      { title: "Open note", icon: "file-text", run: openNote },
      ...(s.lookupOn
        ? [{
            title: "Look up details",
            icon: "search",
            run: () => {
              this.close();
              new FillModal(this.app, this.plugin, [b.path]).open();
            },
          }]
        : []),
    ], C("foot-more"));
    act(foot);
    if (b.role === "read") button(foot, "Open note").addEventListener("click", openNote);
  }

  /** How far through, and what the foot of the window does with it. */
  private drawProgress(el: HTMLElement, b: Book): (foot: HTMLElement) => void {
    const s = this.plugin.settings;
    const today = todayISO();
    const box = el.createDiv({ cls: [C("section"), C("progress-box")] });
    box.createDiv({ cls: C("section-head"), text: progressText(b) });
    progressBar(box, b.role === "reading" ? (b.page !== null && b.pages ? (b.page / b.pages) * 100 : b.progress) : null);
    const row = box.createDiv({ cls: C("log-row") });
    const byPage = !!b.pages;
    row.createSpan({ text: byPage ? "On page" : "At" });
    const input = row.createEl("input", { cls: C("num-input"), attr: { type: "text", inputmode: "numeric", "aria-label": byPage ? "Page" : "Percent" } });
    input.value = String(byPage ? (b.page ?? "") : (b.progress ?? ""));
    row.createSpan({ text: byPage ? `of ${b.pages}` : "%" });
    const go = () => {
      const n = toNumber(input.value);
      if (n === null || n < 0) return void new Notice(byPage ? "A page number, please." : "A percentage, please.");
      void this.apply(logProgress(b, byPage ? { page: n } : { percent: n }, today, s.statuses), true);
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && go());
    if (!byPage) box.createDiv({ cls: C("muted"), text: "Add the page count under Details to log by page." });
    if (b.log.length) box.createDiv({ cls: C("muted"), text: `${b.log.length} day${b.log.length === 1 ? "" : "s"} logged, last ${niceDate(b.log.at(-1)!.date, today)}` });
    return (foot) => {
      button(foot, "Finished it").addEventListener("click", () => void this.apply(finish(b, today, s.statuses), true));
      button(foot, byPage ? "Save page" : "Save progress", { cta: true }).addEventListener("click", go);
    };
  }

  private drawLending(el: HTMLElement, b: Book): void {
    const box = el.createDiv({ cls: C("section") });
    if (isLent(b)) {
      const row = box.createDiv({ cls: C("lent-row") });
      row.createSpan({ text: `Lent to ${b.lentTo}${b.lentDate ? `, ${howLong(b.lentDate) === "today" ? "today" : `${howLong(b.lentDate)} ago`}` : ""}` });
      button(row, "Got it back", { icon: "corner-down-left" }).addEventListener("click", () => void this.apply(gotBack()));
      return;
    }
    const row = box.createDiv({ cls: C("lent-row") });
    const who = row.createEl("input", { cls: C("text-input"), attr: { type: "text", placeholder: "Lend to…", "aria-label": "Lend to", list: "brewin-library-borrowers" } });
    const dl = row.createEl("datalist", { attr: { id: "brewin-library-borrowers" } });
    const names = [...new Set(this.plugin.store.books().map((x) => x.lentTo).filter((x): x is string => !!x))];
    for (const n of names) dl.createEl("option").value = n;
    const go = () => who.value.trim() && void this.apply(lend(who.value, todayISO()));
    button(row, "Lend", { icon: "hand" }).addEventListener("click", go);
    who.addEventListener("keydown", (e) => e.key === "Enter" && go());
  }

  /** Everything else, to edit: closed until wanted. */
  private drawEdit(el: HTMLElement, b: Book): void {
    const s = this.plugin.settings;
    const det = el.createEl("details", { cls: C("details") });
    det.createEl("summary", { text: "Details" });
    const form = det.createDiv({ cls: C("form") });
    const field = (label: string, value: string, attrs: Record<string, string> = {}) => {
      const w = form.createEl("label", { cls: C("field") });
      w.createSpan({ cls: C("field-label"), text: label });
      const i = w.createEl("input", { cls: C("text-input"), attr: { type: "text", ...attrs } });
      i.value = value;
      return i;
    };
    const title = field("Title", b.title);
    const authors = field("Authors", b.authors.join(", "), { placeholder: "Comma between names" });
    const pages = field("Pages", b.pages ? String(b.pages) : "", { inputmode: "numeric" });
    const isbn = field("ISBN", b.isbn ?? "", { inputmode: "numeric" });
    const published = field("Published", b.published ?? "", { placeholder: "Year" });
    const genres = field("Genres", b.genres.join(", "), { placeholder: "Comma between them" });
    const cover = field("Cover", b.cover ?? "", { placeholder: "Web address or [[image]]" });
    const kinds = form.createDiv({ cls: C("field") });
    kinds.createSpan({ cls: C("field-label"), text: "Copies" });
    const kc = kinds.createDiv({ cls: C("chips") });
    let physical = b.physical === true;
    let digital = b.digital === true;
    const paperChip = chip(kc, "Paper", physical);
    const ebookChip = chip(kc, "E-book", digital);
    paperChip.addEventListener("click", () => {
      physical = !physical;
      paperChip.toggleClass("is-on", physical);
      paperChip.setAttr("aria-pressed", String(physical));
    });
    ebookChip.addEventListener("click", () => {
      digital = !digital;
      ebookChip.toggleClass("is-on", digital);
      ebookChip.setAttr("aria-pressed", String(digital));
    });
    const bought = field("Bought", b.bought ?? "", { placeholder: "YYYY-MM-DD" });
    bought.type = "date";
    const price = field(`Price (${s.currency})`, b.price !== null ? String(b.price) : "", { inputmode: "decimal" });
    const place = field("Place", b.place ?? "", { placeholder: "Room/Bookcase/Shelf", list: "brewin-library-places" });
    const dl = form.createEl("datalist", { attr: { id: "brewin-library-places" } });
    for (const p of [...new Set(this.plugin.store.books().map((x) => x.place).filter((x): x is string => !!x))].sort()) dl.createEl("option").value = p;
    const started = field("Started", b.started ?? "");
    started.type = "date";
    const finished = field("Finished", b.finished ?? "");
    finished.type = "date";

    for (const x of [title, authors, cover, place]) x.parentElement?.addClass(C("is-wide"));
    kinds.addClass(C("is-wide"));
    const save = button(det, "Save details", { cls: C("wide-btn") });
    save.addEventListener("click", () => void (async () => {
      const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
      const isbnClean = isbn.value.trim() ? cleanIsbn(isbn.value) ?? isbn.value.trim() : null;
      const n = toNumber(pages.value);
      const patch: BookPatch = {
        authors: list(authors.value),
        pages: n !== null && n > 0 ? Math.round(n) : null,
        isbn: isbnClean,
        published: published.value.trim() || null,
        genres: list(genres.value),
        cover: cover.value.trim() || null,
        physical,
        digital,
        bought: bought.value || null,
        price: toNumber(price.value),
        place: place.value.trim().replace(/^\/+|\/+$/g, "") || null,
        started: started.value || null,
        finished: finished.value || null,
      };
      // Only what changed is written, so untouched properties keep their exact form.
      const was: BookPatch = {
        authors: b.authors, pages: b.pages, isbn: b.isbn, published: b.published, genres: b.genres, cover: b.cover, physical: b.physical === true, digital: b.digital === true,
        bought: b.bought, price: b.price, place: b.place, started: b.started, finished: b.finished,
      };
      for (const k of Object.keys(patch) as (keyof BookPatch)[]) if (JSON.stringify(patch[k] ?? null) === JSON.stringify(was[k] ?? null)) delete patch[k];
      const newTitle = title.value.trim();
      if (newTitle && newTitle !== b.title) patch.title = newTitle;
      try {
        if (Object.keys(patch).length) await this.plugin.store.update(this.path, patch);
        const firstAuthor = (patch.authors ?? b.authors)[0];
        if (newTitle && (newTitle !== b.title || (patch.authors && firstAuthor !== b.authors[0]))) {
          this.path = await this.plugin.store.rename(this.path, firstAuthor ? `${newTitle} - ${firstAuthor}` : newTitle);
        }
        new Notice("Saved.");
      } catch (e) {
        new Notice(`Couldn't save: ${(e as Error).message}`);
      }
      this.draw();
    })());
  }
}
