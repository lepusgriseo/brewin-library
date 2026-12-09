// Filling in what books are missing (page count, ISBN, year, cover) from Open Library, one book at a
// time: the likely match is shown, you say yes, skip, or pick another. "Fill clear matches" goes
// through the rest by itself, a second apart, taking only the ones that are plainly right.
// Nothing already in a note is overwritten.

import { App, Modal, Notice } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { Book, authorLine } from "./books";
import { BookPatch } from "./edits";
import { Candidate, bestMatch, matchScore } from "./openLibrary";
import { lookUp } from "./addModal";
import { C, button, drawCover, tappable } from "./ui";

const missing = (b: Book): string[] => [!b.pages ? "pages" : "", !b.isbn ? "ISBN" : "", !b.cover ? "cover" : "", !b.published ? "year" : ""].filter(Boolean);

export class FillModal extends Modal {
  private queue: string[];
  private i = 0;
  private found: Candidate[] | null = null;
  private stop = false;
  private auto = false;
  private filled = 0;

  constructor(app: App, private plugin: BrewinLibraryPlugin, paths?: string[]) {
    super(app);
    this.modalEl.addClass(C("window"), C("fill-window"));
    this.queue =
      paths ??
      plugin.store
        .books()
        .filter((b) => missing(b).some((m) => m === "pages" || m === "cover"))
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((b) => b.path);
  }

  onOpen(): void {
    this.titleEl.setText("Fill in missing details");
    void this.step();
  }
  onClose(): void {
    this.stop = true;
    this.contentEl.empty();
  }

  private get book(): Book | null {
    const p = this.queue[this.i];
    return p ? this.plugin.store.book(p) : null;
  }

  /** What a candidate adds to a book: only the properties it doesn't have yet. */
  private async patchFor(b: Book, c: Candidate): Promise<BookPatch> {
    const p: BookPatch = {};
    if (!b.pages && c.pages) p.pages = c.pages;
    if (!b.isbn && c.isbn) p.isbn = c.isbn;
    if (!b.published && c.year) p.published = String(c.year);
    if (!b.cover && c.coverUrl) {
      if (this.plugin.settings.saveCovers) {
        try {
          p.cover = await this.plugin.store.saveCover(c.coverUrl, b.title, b.path);
        } catch {
          // No picture at that address after all; leave the cover empty.
        }
      } else p.cover = c.coverUrl;
    }
    return p;
  }

  private async use(c: Candidate): Promise<void> {
    const b = this.book;
    if (!b) return;
    const p = await this.patchFor(b, c);
    if (Object.keys(p).length) {
      await this.plugin.store.update(b.path, p, `details for ${b.title}`);
      this.filled++;
    }
    this.next();
  }

  private next(): void {
    this.i++;
    this.found = null;
    void this.step();
  }

  private async step(): Promise<void> {
    if (this.stop) return;
    const b = this.book;
    if (!b) return this.done();
    this.draw(b, true);
    try {
      this.found = await lookUp(`${b.title} ${b.authors[0] ?? ""}`.trim());
    } catch {
      this.auto = false;
      this.found = [];
      new Notice("Couldn't reach Open Library.");
    }
    if (this.stop) return;
    if (this.auto) {
      const best = bestMatch(this.found, b.title, b.authors);
      await sleep(1000);
      if (this.stop) return;
      if (best) return this.use(best);
      return this.next();
    }
    this.draw(b, false);
  }

  private done(): void {
    const el = this.contentEl;
    el.empty();
    el.createDiv({ cls: C("empty"), text: this.queue.length ? `Done. Filled in ${this.filled} book${this.filled === 1 ? "" : "s"}.` : "Every book already has its page count and cover." });
    const foot = el.createDiv({ cls: C("foot") });
    button(foot, "Close", { cta: true }).addEventListener("click", () => this.close());
  }

  private draw(b: Book, loading: boolean): void {
    const el = this.contentEl;
    el.empty();
    el.createDiv({ cls: C("muted"), text: `${this.i + 1} of ${this.queue.length}${this.filled ? ` · ${this.filled} filled in` : ""}` });
    const head = el.createDiv({ cls: C("row") });
    drawCover(head, b, this.plugin.store, C("row-cover"));
    const m = head.createDiv({ cls: C("row-main") });
    m.createDiv({ cls: C("row-title"), text: b.title });
    m.createDiv({ cls: C("muted"), text: `${authorLine(b)} · missing ${missing(b).join(", ") || "nothing"}` });

    if (loading || this.auto) {
      el.createDiv({ cls: C("muted"), text: this.auto ? "Filling clear matches… (Stop to choose yourself)" : "Looking it up…" });
    } else if (!this.found?.length) {
      el.createDiv({ cls: C("muted"), text: "Nothing found on Open Library." });
    } else {
      const best = bestMatch(this.found, b.title, b.authors);
      const list = el.createDiv({ cls: C("results") });
      const ranked = [...this.found].sort((x, y) => matchScore(y, b.title, b.authors) - matchScore(x, b.title, b.authors)).slice(0, 6);
      for (const c of ranked) {
        const row = list.createDiv({ cls: [C("row"), ...(c === best ? [C("is-best")] : [])] });
        const cov = row.createDiv({ cls: [C("cover"), C("row-cover")] });
        if (c.coverUrl) cov.createEl("img", { attr: { src: c.coverUrl.replace("-L.jpg", "-S.jpg"), alt: "", loading: "lazy" } });
        const mm = row.createDiv({ cls: C("row-main") });
        mm.createDiv({ cls: C("row-title"), text: c.title + (c === best ? "  ✓ likely" : "") });
        mm.createDiv({ cls: C("muted"), text: [c.authors.join(", "), c.year ? String(c.year) : "", c.pages ? `${c.pages} pages` : "no page count", c.isbn ?? ""].filter(Boolean).join(" · ") });
        tappable(row, `Use ${c.title}`, () => void this.use(c));
      }
    }
    const foot = el.createDiv({ cls: C("foot") });
    if (this.auto) {
      button(foot, "Stop", { icon: "square" }).addEventListener("click", () => {
        this.auto = false;
        if (this.found) this.draw(b, false);
      });
      return;
    }
    button(foot, "Skip", { icon: "skip-forward" }).addEventListener("click", () => this.next());
    if (this.queue.length - this.i > 1) {
      button(foot, "Fill clear matches", { icon: "wand-2", label: "Fill the rest where the match is clear, one a second" }).addEventListener("click", () => {
        this.auto = true;
        const best = this.found ? bestMatch(this.found, b.title, b.authors) : null;
        if (best) void this.use(best);
        else this.next();
      });
    }
  }
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
