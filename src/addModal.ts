// Adding a book: type a title or an ISBN, pick the right one from Open Library (or skip the look-up
// and fill it in), say where it is on the reading path and whether it's paper or an e-book.

import { App, Modal, Notice, requestUrl } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { Candidate, cleanIsbn, editionUrl, parseSearch, searchUrl, withEdition } from "./openLibrary";
import { C, button, chip, tappable } from "./ui";
import { toNumber } from "./books";
import { statusFor } from "./statuses";
import { todayISO } from "./dates";
import { BookModal } from "./bookModal";

/** Searches Open Library; an ISBN also fetches that edition's own page count and cover. */
export async function lookUp(query: string): Promise<Candidate[]> {
  const res = await requestUrl({ url: searchUrl(query), throw: true });
  const isbn = cleanIsbn(query);
  let found = parseSearch(res.json, isbn);
  if (isbn && found[0]) {
    try {
      const ed = await requestUrl({ url: editionUrl(isbn), throw: false });
      if (ed.status === 200) found = [withEdition(found[0], ed.json), ...found.slice(1)];
    } catch {
      // The search answer is enough without it.
    }
  }
  return found;
}

export class AddBookModal extends Modal {
  private results: Candidate[] = [];
  private picked: Candidate | null = null;
  private manual = false;
  private busy = false;
  private query = "";

  constructor(app: App, private plugin: BrewinLibraryPlugin, initial = "") {
    super(app);
    this.query = initial;
    this.modalEl.addClass(C("window"), C("add-window"));
  }

  onOpen(): void {
    this.titleEl.setText("Add a book");
    if (!this.plugin.settings.lookupOn) this.manual = true;
    this.draw();
  }
  onClose(): void {
    this.contentEl.empty();
  }

  private draw(): void {
    const el = this.contentEl;
    el.empty();
    if (this.picked || this.manual) return this.drawForm(el);

    const bar = el.createDiv({ cls: C("toolbar") });
    const input = bar.createEl("input", { cls: C("search"), attr: { type: "text", placeholder: "Title, author or ISBN", "aria-label": "Title, author or ISBN", enterkeyhint: "search" } });
    input.value = this.query;
    const go = async () => {
      const q = input.value.trim();
      if (!q || this.busy) return;
      this.query = q;
      this.busy = true;
      status.setText("Looking it up on Open Library…");
      try {
        this.results = await lookUp(q);
        this.busy = false;
        this.draw();
      } catch {
        this.busy = false;
        status.setText("Couldn't reach Open Library. Check the connection, or fill it in yourself.");
      }
    };
    button(bar, "Search", { icon: "search", cta: true }).addEventListener("click", () => void go());
    input.addEventListener("keydown", (e) => e.key === "Enter" && void go());
    const status = el.createDiv({ cls: C("muted") });
    if (this.query && !this.results.length && !this.busy) status.setText("Nothing found. Try fewer words, or the ISBN from the back cover.");
    if (!this.query) status.setText("Only what you type here is sent to Open Library (openlibrary.org).");

    const list = el.createDiv({ cls: C("results") });
    for (const c of this.results) {
      const row = list.createDiv({ cls: C("row") });
      const cov = row.createDiv({ cls: [C("cover"), C("row-cover")] });
      if (c.coverUrl) cov.createEl("img", { attr: { src: c.coverUrl.replace("-L.jpg", "-S.jpg"), alt: "", loading: "lazy" } });
      const m = row.createDiv({ cls: C("row-main") });
      m.createDiv({ cls: C("row-title"), text: c.title });
      m.createDiv({ cls: C("muted"), text: [c.authors.join(", "), c.year ? String(c.year) : "", c.pages ? `${c.pages} pages` : ""].filter(Boolean).join(" · ") });
      tappable(row, `Pick ${c.title}`, () => {
        this.picked = c;
        this.draw();
      });
    }
    const foot = el.createDiv({ cls: C("foot") });
    button(foot, "Fill it in myself", { icon: "pencil" }).addEventListener("click", () => {
      this.manual = true;
      this.draw();
    });
    window.setTimeout(() => input.focus(), 50);
  }

  private drawForm(el: HTMLElement): void {
    const s = this.plugin.settings;
    const c = this.picked;
    const form = el.createDiv({ cls: C("form") });
    const field = (label: string, value: string, attrs: Record<string, string> = {}) => {
      const w = form.createEl("label", { cls: C("field") });
      w.createSpan({ cls: C("field-label"), text: label });
      const i = w.createEl("input", { cls: C("text-input"), attr: { type: "text", ...attrs } });
      i.value = value;
      return i;
    };
    const title = field("Title", c?.title ?? (cleanIsbn(this.query) ? "" : this.query));
    const authors = field("Authors", c?.authors.join(", ") ?? "", { placeholder: "Comma between names" });
    const pages = field("Pages", c?.pages ? String(c.pages) : "", { inputmode: "numeric" });
    const isbn = field("ISBN", c?.isbn ?? cleanIsbn(this.query) ?? "", { inputmode: "numeric" });
    const published = field("Published", c?.year ? String(c.year) : "", { placeholder: "Year" });
    const known = [...new Set(this.plugin.store.books().flatMap((b) => b.genres))].sort();
    const genres = field("Genres", "", { placeholder: known.length ? `e.g. ${known.slice(0, 3).join(", ")}` : "Comma between them", list: "brewin-library-genres" });
    const dl = form.createEl("datalist", { attr: { id: "brewin-library-genres" } });
    for (const g of known) dl.createEl("option").value = g;

    const stWrap = form.createDiv({ cls: C("field") });
    stWrap.createSpan({ cls: C("field-label"), text: "Status" });
    const stRow = stWrap.createDiv({ cls: C("chips") });
    let status = statusFor("unread", s.statuses);
    const stChips: HTMLButtonElement[] = [];
    for (const st of s.statuses) {
      const ch = chip(stRow, st.name, st.name === status);
      stChips.push(ch);
      ch.addEventListener("click", () => {
        status = st.name;
        stChips.forEach((x) => {
          const on = x === ch;
          x.toggleClass("is-on", on);
          x.setAttr("aria-pressed", String(on));
        });
        ownBox.toggleClass("is-hidden", !(physical && s.statuses.find((d) => d.name === status)?.role !== "want"));
      });
    }

    const kinds = form.createDiv({ cls: C("field") });
    kinds.createSpan({ cls: C("field-label"), text: "Copies" });
    const kc = kinds.createDiv({ cls: C("chips") });
    let physical = true;
    let digital = false;
    const paper = chip(kc, "Paper", physical);
    const ebook = chip(kc, "E-book", digital);
    paper.addEventListener("click", () => {
      physical = !physical;
      paper.toggleClass("is-on", physical);
      paper.setAttr("aria-pressed", String(physical));
      ownBox.toggleClass("is-hidden", !physical);
    });
    ebook.addEventListener("click", () => {
      digital = !digital;
      ebook.toggleClass("is-on", digital);
      ebook.setAttr("aria-pressed", String(digital));
    });

    // A paper book you own: the things Brewin Inventory keeps about anything you own.
    const ownBox = form.createDiv({ cls: C("own") });
    const ownField = (label: string, value: string, attrs: Record<string, string> = {}) => {
      const w = ownBox.createEl("label", { cls: C("field") });
      w.createSpan({ cls: C("field-label"), text: label });
      const i = w.createEl("input", { cls: C("text-input"), attr: { type: "text", ...attrs } });
      i.value = value;
      return i;
    };
    const bought = ownField("Bought", todayISO());
    bought.type = "date";
    const price = ownField(`Price (${s.currency})`, "", { inputmode: "decimal" });
    const place = ownField("Place", "", { placeholder: "Room/Bookcase/Shelf", list: "brewin-library-places-add" });
    const pl = ownBox.createEl("datalist", { attr: { id: "brewin-library-places-add" } });
    for (const p of [...new Set(this.plugin.store.books().map((x) => x.place).filter((x): x is string => !!x))].sort()) pl.createEl("option").value = p;

    for (const x of [title, authors, place]) x.parentElement?.addClass(C("is-wide"));
    stWrap.addClass(C("is-wide"));
    kinds.addClass(C("is-wide"));
    const foot = el.createDiv({ cls: C("foot") });
    if (s.lookupOn) {
      button(foot, "Back").addEventListener("click", () => {
        this.picked = null;
        this.manual = false;
        this.draw();
      });
    }
    const add = button(foot, "Add to the shelf", { cta: true });
    add.addEventListener("click", () => void (async () => {
      if (!title.value.trim()) return void new Notice("A book needs a title.");
      add.setAttr("disabled", "true");
      const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
      const role = s.statuses.find((d) => d.name === status)?.role;
      const owned = physical && role !== "want";
      try {
        const n = toNumber(pages.value);
        const path = await this.plugin.store.create({
          title: title.value.trim(),
          authors: list(authors.value),
          status,
          genres: list(genres.value),
          physical,
          digital,
          pages: n !== null && n > 0 ? Math.round(n) : null,
          isbn: cleanIsbn(isbn.value) ?? (isbn.value.trim() || null),
          published: published.value.trim() || null,
          bought: owned ? bought.value || null : null,
          price: owned ? toNumber(price.value) : null,
          place: owned ? place.value.trim().replace(/^\/+|\/+$/g, "") || null : null,
          cover: c?.coverUrl && !s.saveCovers ? c.coverUrl : null,
        });
        // The cover is fetched after the note exists, so a slow download never loses the book.
        if (c?.coverUrl && s.saveCovers) {
          try {
            const link = await this.plugin.store.saveCover(c.coverUrl, title.value.trim(), path);
            await this.plugin.store.update(path, { cover: link }, `add ${title.value.trim()}`);
          } catch {
            await this.plugin.store.update(path, { cover: c.coverUrl }, `add ${title.value.trim()}`);
          }
        }
        new Notice(`Added ${title.value.trim()}.`);
        this.close();
        new BookModal(this.app, this.plugin, path).open();
      } catch (e) {
        add.removeAttribute("disabled");
        new Notice(`Couldn't add it: ${(e as Error).message}`);
      }
    })());
  }
}
