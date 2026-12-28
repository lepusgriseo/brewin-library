// Rate your books: the finished books with no rating, one at a time. Stars, a line if you like, then
// Next; Skip leaves a book as it was.

import { App, Modal, Notice } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { authorLine, unrated } from "./books";
import { BookPatch } from "./edits";
import { C, button, drawCover, starInput } from "./ui";

export class RateModal extends Modal {
  private queue: string[];
  private i = 0;
  private rated = 0;
  private rating: number | null = null;

  constructor(app: App, private plugin: BrewinLibraryPlugin) {
    super(app);
    this.modalEl.addClass(C("window"), C("rate-window"));
    this.queue = unrated(plugin.store.books()).map((b) => b.path);
  }

  onOpen(): void {
    this.titleEl.setText("Rate your books");
    this.draw();
  }
  onClose(): void {
    this.contentEl.empty();
  }

  private draw(review = ""): void {
    const el = this.contentEl;
    el.empty();
    const b = this.queue[this.i] ? this.plugin.store.book(this.queue[this.i]) : null;
    if (!b) {
      el.createDiv({ cls: C("empty"), text: this.queue.length ? `Done. Rated ${this.rated} book${this.rated === 1 ? "" : "s"}.` : "Every finished book has a rating." });
      button(el.createDiv({ cls: C("foot") }), "Close", { cta: true }).addEventListener("click", () => this.close());
      return;
    }
    el.createDiv({ cls: C("muted"), text: `${this.i + 1} of ${this.queue.length}` });
    const head = el.createDiv({ cls: C("row") });
    drawCover(head, b, this.plugin.store, C("row-cover"));
    const m = head.createDiv({ cls: C("row-main") });
    m.createDiv({ cls: C("row-title"), text: b.title });
    m.createDiv({ cls: C("muted"), text: authorLine(b) });
    let line: HTMLTextAreaElement | null = null;
    starInput(el, this.rating, (v) => {
      this.rating = v;
      this.draw(line?.value ?? "");
    });
    line = el.createEl("textarea", { cls: C("textarea"), attr: { rows: "2", placeholder: "A line, if you like: what stayed with you", "aria-label": "Review" } });
    line.value = review || (b.review ?? "");
    const foot = el.createDiv({ cls: C("foot") });
    button(foot, "Skip").addEventListener("click", () => this.next());
    button(foot, "Next", { cta: true }).addEventListener("click", () => void (async () => {
      const patch: BookPatch = {};
      if (this.rating !== null) patch.rating = this.rating;
      const text = line.value.trim();
      if (text && text !== b.review) patch.review = text;
      try {
        if (Object.keys(patch).length) {
          await this.plugin.store.update(b.path, patch);
          if (patch.rating) this.rated++;
        }
        this.next();
      } catch (e) {
        new Notice(`Couldn't save: ${(e as Error).message}`);
      }
    })());
  }

  private next(): void {
    this.i++;
    this.rating = null;
    this.draw();
  }
}
