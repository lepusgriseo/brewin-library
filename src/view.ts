// The Library: a bookshelf of every book (standing as spines or face-out as covers, on shelves by
// status, place, genre, author or year), the books being read on top, and a Stats tab with the
// year's goal and what was read when.

import { ItemView, Platform, WorkspaceLeaf, debounce } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { Book, authorLine, matches, money, ownsPaper, percentOf, stars, unrated } from "./books";
import { GROUP_LABEL, GroupBy, SORT_LABEL, SortBy, shelves } from "./shelves";
import { paceText, yearSummary } from "./stats";
import { LOCAL, Look } from "./settings";
import { C, button, chip, drawCover, drawSpine, iconButton, progressBar, progressText, tappable } from "./ui";
import { BookModal } from "./bookModal";
import { AddBookModal } from "./addModal";
import { LogModal } from "./logModal";
import { ReaderModal, drawReaderNews } from "./readerModal";
import { FillModal } from "./fillModal";
import { MoreItem, addBtn, iconBtn, moreBtn, viewBar } from "./bar";
import { drawStuck } from "./stuck";
import { BulkKind, BulkModal } from "./bulkModal";
import { RateModal } from "./rateModal";
import { monthShort, niceDate, todayISO } from "./dates";

export const LIBRARY_VIEW = "brewin-library-view";

type Tab = "shelves" | "stats";

export class LibraryView extends ItemView {
  private tab: Tab = "shelves";
  private query = "";
  /** Picking books to change together; null when not. */
  private picked: Set<string> | null = null;
  private year = new Date().getFullYear();
  private unsub: (() => void) | null = null;
  private bodyEl!: HTMLElement;
  /** How the shelves are arranged: folded on a phone until asked for. */
  private arranging = !Platform.isPhone;
  private refresh = debounce(() => this.render(), 120, true);

  constructor(leaf: WorkspaceLeaf, private plugin: BrewinLibraryPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return LIBRARY_VIEW;
  }
  getDisplayText(): string {
    return "Library";
  }
  getIcon(): string {
    return "library";
  }

  private local<T extends string>(key: string, allowed: readonly T[], d: T): T {
    const v = this.app.loadLocalStorage(key) as unknown;
    return allowed.includes(v as T) ? (v as T) : d;
  }
  private get look(): Look {
    return this.local<Look>(LOCAL.look, ["spines", "covers"], "spines");
  }
  private get groupBy(): GroupBy {
    return this.local<GroupBy>(LOCAL.group, ["status", "place", "genre", "author", "year"], "status");
  }
  private get sortBy(): SortBy {
    return this.local<SortBy>(LOCAL.sort, ["author", "title", "recent", "rating"], "author");
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("brewin-library");
    this.unsub = this.plugin.store.onChange(() => this.refresh());
    // Notes edited by hand (or synced in) show up too.
    this.registerEvent(this.app.metadataCache.on("changed", (f) => this.plugin.store.inFolder(f.path) && this.refresh()));
    this.registerEvent(this.app.vault.on("delete", (f) => this.plugin.store.inFolder(f.path) && this.refresh()));
    this.registerEvent(this.app.vault.on("rename", (f, old) => (this.plugin.store.inFolder(f.path) || this.plugin.store.inFolder(old)) && this.refresh()));
    this.app.workspace.onLayoutReady(() => this.render());
    this.render();
  }

  async onClose(): Promise<void> {
    this.unsub?.();
  }

  render(): void {
    const root = this.contentEl;
    const scroll = root.scrollTop;
    root.empty();
    const books = this.plugin.store.books();
    this.drawHead(root);
    drawReaderNews(root, this.plugin);
    const tabs = root.createDiv({ cls: C("tabs") });
    tabs.setAttr("role", "tablist");
    for (const [t, label] of [["shelves", "Shelves"], ["stats", "Stats"]] as [Tab, string][]) {
      const b = tabs.createEl("button", { cls: [C("tab"), ...(this.tab === t ? ["is-active"] : [])], text: label });
      b.setAttr("role", "tab");
      b.setAttr("aria-selected", this.tab === t ? "true" : "false");
      b.addEventListener("click", () => {
        this.tab = t;
        this.render();
      });
    }
    this.bodyEl = root.createDiv({ cls: C("body") });
    if (this.tab === "shelves") this.drawShelves(this.bodyEl, books);
    else this.drawStats(this.bodyEl, books);
    root.scrollTop = scroll;
  }

  private drawHead(root: HTMLElement): void {
    const bar = viewBar(root, "Library");
    moreBtn(bar, "More for the Library", () => {
      const out: MoreItem[] = [];
      const undo = this.plugin.store.undoLabel();
      if (undo) out.push({ title: `Undo ${undo}`, icon: "undo-2", run: () => void this.plugin.undo() });
      out.push({ title: "Log reading", icon: "bookmark-plus", run: () => this.plugin.logReading() });
      out.push({
        title: this.picked ? "Stop selecting" : "Select books",
        icon: "check-square",
        run: () => {
          this.picked = this.picked ? null : new Set();
          this.tab = "shelves";
          this.render();
        },
      });
      out.push({ title: "Rate your books", icon: "star", run: () => new RateModal(this.app, this.plugin).open() });
      if (this.plugin.settings.lookupOn) out.push({ title: "Fill in missing details", icon: "wand-2", run: () => new FillModal(this.app, this.plugin).open() });
      if (Platform.isDesktopApp) out.push({ title: "Update from e-reader", icon: "refresh-cw", run: () => new ReaderModal(this.app, this.plugin).open() });
      return out;
    });
    addBtn(bar, "Add a book", () => new AddBookModal(this.app, this.plugin).open());
  }

  // ── Shelves ───────────────────────────────────────────────────────────────

  private drawShelves(body: HTMLElement, all: Book[]): void {
    const reading = all.filter((b) => b.role === "reading");
    // What's being read comes first: one tap to log a page.
    if (reading.length) {
      const now = body.createDiv({ cls: C("now") });
      for (const b of reading.sort((a, c) => (c.log.at(-1)?.date ?? c.started ?? "").localeCompare(a.log.at(-1)?.date ?? a.started ?? ""))) {
        const card = now.createDiv({ cls: C("now-card") });
        const cov = drawCover(card, b, this.plugin.store, C("now-cover"));
        tappable(cov, `Open ${b.title}`, () => new BookModal(this.app, this.plugin, b.path).open());
        const info = card.createDiv({ cls: C("now-info") });
        info.createDiv({ cls: C("now-title"), text: b.title });
        info.createDiv({ cls: C("now-author"), text: authorLine(b) });
        progressBar(info, percentOf(b), false);
        info.createDiv({ cls: C("now-where"), text: progressText(b) + (b.log.length ? ` · last read ${niceDate(b.log.at(-1)!.date)}` : b.started ? ` · since ${niceDate(b.started)}` : "") });
        const log = button(card, "Log", { icon: "bookmark-plus", cls: C("now-log"), label: `Log reading in ${b.title}` });
        log.addEventListener("click", () => new LogModal(this.app, this.plugin, b.path).open());
        drawStuck(card, b, this.plugin);
      }
    }

    const bar = body.createDiv({ cls: C("toolbar") });
    const search = bar.createEl("input", { cls: C("search"), attr: { type: "text", placeholder: "Find a book, author, genre, place…", "aria-label": "Find a book" } });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.drawShelfList(list, all);
    });
    const arrange = iconBtn(bar, "sliders-horizontal", "Arrange the shelves", () => {
      this.arranging = !this.arranging;
      this.render();
    });
    arrange.setAttr("aria-expanded", String(this.arranging));
    const controls = body.createDiv({ cls: [C("controls"), ...(this.arranging ? [] : ["is-hidden"])] });
    const looks = controls.createDiv({ cls: C("seg") });
    looks.setAttr("role", "group");
    looks.setAttr("aria-label", "How books stand");
    for (const [l, label] of [["spines", "Spines"], ["covers", "Covers"]] as [Look, string][]) {
      const b = chip(looks, label, this.look === l);
      b.addEventListener("click", () => {
        this.app.saveLocalStorage(LOCAL.look, l);
        this.render();
      });
    }
    const sel = <T extends string>(label: string, value: T, opts: Record<T, string>, key: string) => {
      const wrap = controls.createEl("label", { cls: C("select-wrap") });
      wrap.createSpan({ cls: C("select-label"), text: label });
      const el = wrap.createEl("select", { cls: ["dropdown", C("select")] });
      for (const [k, v] of Object.entries(opts) as [T, string][]) {
        const o = el.createEl("option", { text: v });
        o.value = k;
      }
      el.value = value;
      el.addEventListener("change", () => {
        this.app.saveLocalStorage(key, el.value);
        this.render();
      });
    };
    sel("Shelves by", this.groupBy, GROUP_LABEL, LOCAL.group);
    sel("Order", this.sortBy, SORT_LABEL, LOCAL.sort);
    if (this.picked) this.drawPickBar(body);

    const list = body.createDiv({ cls: C("shelves") });
    this.drawShelfList(list, all);
  }

  /** What to do with the picked books. */
  private drawPickBar(body: HTMLElement): void {
    const bar = body.createDiv({ cls: C("pick-bar") });
    bar.createSpan({ cls: C("pick-count") });
    for (const [kind, label] of [["place", "Place"], ["status", "Status"], ["genre", "Genre"]] as [BulkKind, string][]) {
      button(bar, label, { cls: C("pick-act") }).addEventListener("click", () => {
        if (!this.picked?.size) return;
        new BulkModal(this.app, this.plugin, kind, [...this.picked], () => {
          this.picked = null;
          this.render();
        }).open();
      });
    }
    button(bar, "Cancel").addEventListener("click", () => {
      this.picked = null;
      this.render();
    });
    this.countPicked(bar);
  }

  private countPicked(bar: HTMLElement | null): void {
    if (!bar || !this.picked) return;
    const n = this.picked.size;
    bar.querySelector(`.${C("pick-count")}`)?.setText(n ? `${n} selected` : "Tap books to select them");
    bar.querySelectorAll(`.${C("pick-act")}`).forEach((b) => b.toggleAttribute("disabled", !n));
  }

  private togglePick(path: string): void {
    if (!this.picked) return;
    const on = !this.picked.has(path);
    if (on) this.picked.add(path);
    else this.picked.delete(path);
    this.bodyEl.querySelectorAll<HTMLElement>("[data-path]").forEach((el) => {
      if (el.dataset.path !== path) return;
      el.toggleClass("is-picked", on);
      el.setAttr("aria-pressed", String(on));
    });
    this.countPicked(this.bodyEl.querySelector<HTMLElement>(`.${C("pick-bar")}`));
  }

  private drawShelfList(list: HTMLElement, all: Book[]): void {
    list.empty();
    const s = this.plugin.settings;
    const books = all.filter((b) => matches(b, this.query));
    if (!all.length) {
      const e = list.createDiv({ cls: C("empty") });
      e.createDiv({ text: `No books yet in ${this.plugin.store.folder}.` });
      e.createDiv({ cls: C("muted"), text: "Add one, or point the books folder (in settings) at where your book notes are." });
      return;
    }
    if (!books.length) {
      list.createDiv({ cls: C("empty"), text: `Nothing matches “${this.query}”.` });
      return;
    }
    const phone = activeDocument.body.hasClass("is-phone");
    const look = this.look;
    for (const shelf of shelves(books, this.groupBy, this.sortBy, s.statuses)) {
      if (shelf.label === "Lent out" && !s.lendingOn) continue;
      const sec = list.createEl("details", { cls: C("shelf") });
      // Long shelves of finished or wished-for books start closed; everything else open.
      sec.open = !(this.groupBy === "status" && (shelf.role === "read" || shelf.role === "stopped" || shelf.role === "want") && shelf.books.length > 24 && !this.query);
      const sum = sec.createEl("summary", { cls: C("shelf-head") });
      sum.createSpan({ cls: C("shelf-name"), text: shelf.label });
      sum.createSpan({ cls: C("shelf-count"), text: String(shelf.books.length) });
      const wood = sec.createDiv({ cls: [C("wood"), look === "covers" ? C("wood-covers") : C("wood-spines")] });
      if (!shelf.books.length) {
        wood.createDiv({ cls: C("shelf-empty"), text: shelf.role === "reading" ? "Nothing being read. Open a book and tap Start reading." : "Empty." });
        continue;
      }
      const draw = () => {
        for (const b of shelf.books) {
          const label = `${b.title}${b.authors.length ? `, ${authorLine(b)}` : ""}${b.role === "reading" ? `, ${progressText(b)}` : ""}${b.rating ? `, ${b.rating} stars` : ""}${s.lendingOn && b.lentTo ? `, lent to ${b.lentTo}` : ""}`;
          let el: HTMLElement;
          if (look === "spines") el = drawSpine(wood, b, { min: phone ? 44 : 26, max: phone ? 64 : 58, lending: s.lendingOn });
          else {
            const slot = wood.createDiv({ cls: C("face") });
            el = drawCover(slot, b, this.plugin.store);
            if (b.role === "reading") progressBar(slot, percentOf(b), false);
            if (b.rating) slot.createDiv({ cls: C("face-stars"), text: stars(b.rating) });
            if (s.lendingOn && b.lentTo) slot.createDiv({ cls: C("face-lent"), text: `Lent to ${b.lentTo}` });
          }
          el.setAttr("title", label);
          el.dataset.path = b.path;
          if (this.picked) {
            el.toggleClass("is-picked", this.picked.has(b.path));
            el.setAttr("aria-pressed", String(this.picked.has(b.path)));
            tappable(el, label, () => this.togglePick(b.path));
          } else tappable(el, label, () => new BookModal(this.app, this.plugin, b.path).open());
        }
      };
      // A closed shelf draws its books only when opened.
      if (sec.open) draw();
      else sec.addEventListener("toggle", () => sec.open && !wood.childElementCount && draw());
    }
  }

  // ── Stats ─────────────────────────────────────────────────────────────────

  private drawStats(body: HTMLElement, books: Book[]): void {
    const s = this.plugin.settings;
    const today = todayISO();
    const goal = this.plugin.goal(this.year);
    const y = yearSummary(books, this.year, goal, today);

    const nav = body.createDiv({ cls: C("year-nav") });
    iconButton(nav, "chevron-left", "Previous year").addEventListener("click", () => {
      this.year--;
      this.render();
    });
    nav.createDiv({ cls: C("year"), text: String(this.year) });
    const next = iconButton(nav, "chevron-right", "Next year");
    const lastYear = new Date().getFullYear() + 1; // one ahead, to set its goal
    next.toggleClass("is-disabled", this.year >= lastYear);
    next.addEventListener("click", () => {
      if (this.year >= lastYear) return;
      this.year++;
      this.render();
    });

    // The goal: the headline number, how it's going, and where to change it.
    const hero = body.createDiv({ cls: [C("card"), C("goal")] });
    const big = hero.createDiv({ cls: C("goal-big") });
    big.createSpan({ cls: C("goal-num"), text: String(y.finished.length) });
    big.createSpan({ cls: C("goal-of"), text: goal ? ` of ${goal} books` : ` book${y.finished.length === 1 ? "" : "s"} finished` });
    if (goal) {
      progressBar(hero, Math.min(100, (y.finished.length / goal) * 100));
      hero.createDiv({ cls: C("muted"), text: `${paceText(y)}${this.year === Number(today.slice(0, 4)) && y.finished.length < goal ? ` · ${y.expected} expected by now` : ""}` });
    }
    else if (this.year >= Number(today.slice(0, 4))) hero.createDiv({ cls: C("muted"), text: `No goal for ${this.year} yet.` });
    const set = hero.createDiv({ cls: C("goal-set") });
    set.createSpan({ text: "Goal" });
    const input = set.createEl("input", { cls: C("goal-input"), attr: { type: "text", inputmode: "numeric", placeholder: "–", "aria-label": `Books to finish in ${this.year}` } });
    input.value = goal ? String(goal) : "";
    input.addEventListener("change", () => {
      const n = Math.round(Number(input.value));
      void this.plugin.setGoal(this.year, Number.isFinite(n) ? n : 0);
    });

    // Facts as tiles: the numbers, each with its words.
    const tiles = body.createDiv({ cls: C("tiles") });
    const tile = (n: string, label: string) => {
      const t = tiles.createDiv({ cls: C("tile") });
      t.createDiv({ cls: C("tile-num"), text: n });
      t.createDiv({ cls: C("tile-label"), text: label });
    };
    tile(y.pagesFinished ? y.pagesFinished.toLocaleString("en-GB") : "–", "pages in finished books");
    tile(y.pagesLogged ? y.pagesLogged.toLocaleString("en-GB") : "–", "pages logged");
    tile(y.readingDays ? String(y.readingDays) : "–", "days with reading");
    tile(y.avgRating !== null ? `${y.avgRating}★` : "–", y.rated ? `average of ${y.rated} rated` : "average rating");
    tile(y.avgDays !== null ? String(y.avgDays) : "–", "days to finish, on average");

    const waiting = unrated(books).length;
    if (waiting) {
      const bar = body.createDiv({ cls: C("news") });
      bar.createSpan({ text: `${waiting} finished book${waiting === 1 ? " has" : "s have"} no rating.` });
      button(bar, "Rate your books", { icon: "star" }).addEventListener("click", () => new RateModal(this.app, this.plugin).open());
    }

    this.barChart(body, `Books finished in ${this.year}`, y.perMonth, (n) => `${n} book${n === 1 ? "" : "s"}`, y.undated ? `${y.undated} more finished in ${this.year} without a date.` : "");
    this.barChart(body, `Pages logged in ${this.year}`, y.pagesPerMonth, (n) => `${n.toLocaleString("en-GB")} pages`, y.pagesLogged ? "" : "Pages come from what you log while reading.");

    if (y.genres.length) this.topList(body, "Genres", y.genres.slice(0, 8));
    if (y.authors.length > 1) this.topList(body, "Authors", y.authors.slice(0, 5));

    const fin = body.createDiv({ cls: C("card") });
    fin.createDiv({ cls: C("card-head"), text: `Finished in ${this.year}` });
    if (!y.finished.length) fin.createDiv({ cls: C("muted"), text: "Nothing yet." });
    for (const b of [...y.finished].reverse()) {
      const row = fin.createDiv({ cls: C("row") });
      tappable(row, `Open ${b.title}`, () => new BookModal(this.app, this.plugin, b.path).open());
      const t = row.createDiv({ cls: C("row-main") });
      t.createDiv({ cls: C("row-title"), text: b.title });
      t.createDiv({ cls: C("muted"), text: [authorLine(b), b.finished && b.finished.startsWith(String(this.year)) ? niceDate(b.finished, today) : ""].filter(Boolean).join(" · ") });
      if (b.rating) row.createDiv({ cls: C("row-stars"), text: stars(b.rating) });
    }

    // The whole library, any year.
    const all = body.createDiv({ cls: C("card") });
    all.createDiv({ cls: C("card-head"), text: "The whole library" });
    const t2 = all.createDiv({ cls: C("tiles") });
    const tile2 = (n: string, label: string) => {
      const t = t2.createDiv({ cls: C("tile") });
      t.createDiv({ cls: C("tile-num"), text: n });
      t.createDiv({ cls: C("tile-label"), text: label });
    };
    const spent = books.reduce((a, b) => a + (b.price ?? 0), 0);
    tile2(String(books.filter(ownsPaper).length), "paper books owned");
    tile2(String(books.filter((b) => b.digital === true).length), "e-books");
    tile2(String(books.filter((b) => b.role === "unread").length), "waiting to be read");
    tile2(String(books.filter((b) => b.role === "read").length), "read");
    if (s.lendingOn) tile2(String(books.filter((b) => b.lentTo).length), "lent out");
    if (spent) tile2(money(Math.round(spent), s.currency), `spent on ${books.filter((b) => b.price !== null).length} priced`);
  }

  /** One series as columns: the bars in the accent colour, the busiest month labelled, each bar's number on hover, and the table under it. */
  private barChart(parent: HTMLElement, title: string, values: number[], say: (n: number) => string, footnote: string): void {
    const card = parent.createDiv({ cls: C("card") });
    card.createDiv({ cls: C("card-head"), text: title });
    const max = Math.max(...values);
    if (!max) {
      card.createDiv({ cls: C("muted"), text: footnote || "Nothing yet." });
      return;
    }
    const chart = card.createDiv({ cls: C("chart") });
    chart.setAttr("role", "img");
    chart.setAttr("aria-label", `${title}: ${values.map((v, i) => `${monthShort(i)} ${v}`).join(", ")}`);
    const peak = values.indexOf(max);
    values.forEach((v, i) => {
      const col = chart.createDiv({ cls: C("col") });
      col.setAttr("title", `${monthShort(i)}: ${say(v)}`);
      const plot = col.createDiv({ cls: C("col-plot") });
      const bar = plot.createDiv({ cls: C("col-bar") });
      if (i === peak) bar.createDiv({ cls: C("col-value"), text: v.toLocaleString("en-GB") });
      bar.style.height = v ? `max(3px, ${(v / max) * 100}%)` : "0";
      col.createDiv({ cls: C("col-label"), text: monthShort(i).slice(0, 1) });
    });
    if (footnote) card.createDiv({ cls: C("muted"), text: footnote });
    const det = card.createEl("details", { cls: C("as-table") });
    det.createEl("summary", { text: "As a table" });
    const table = det.createEl("table");
    for (let i = 0; i < 12; i++) {
      if (!values[i]) continue;
      const tr = table.createEl("tr");
      tr.createEl("td", { text: monthShort(i) });
      tr.createEl("td", { text: say(values[i]) });
    }
  }

  private topList(parent: HTMLElement, title: string, rows: { name: string; count: number }[]): void {
    const card = parent.createDiv({ cls: C("card") });
    card.createDiv({ cls: C("card-head"), text: title });
    const max = rows[0]?.count ?? 1;
    for (const r of rows) {
      const row = card.createDiv({ cls: C("hbar") });
      row.createDiv({ cls: C("hbar-name"), text: r.name });
      const track = row.createDiv({ cls: C("hbar-track") });
      track.createDiv({ cls: C("hbar-fill") }).style.width = `${(r.count / max) * 100}%`;
      row.createDiv({ cls: C("hbar-num"), text: String(r.count) });
    }
  }
}
