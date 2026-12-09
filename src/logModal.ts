// Log reading: the page you're on now (or how far, as a percent), in as few taps as possible. With
// more than one book on the go, pick which first.

import { App, Modal, Notice } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { Book, authorLine, percentOf, toNumber } from "./books";
import { finish, logProgress } from "./edits";
import { C, button, drawCover, progressBar, progressText, tappable } from "./ui";
import { todayISO } from "./dates";

export class LogModal extends Modal {
  constructor(app: App, private plugin: BrewinLibraryPlugin, private path: string | null) {
    super(app);
    this.modalEl.addClass(C("window"), C("log-window"));
  }

  onOpen(): void {
    this.draw();
  }
  onClose(): void {
    this.contentEl.empty();
  }

  private draw(): void {
    const el = this.contentEl;
    el.empty();
    const books = this.plugin.store.books().filter((b) => b.role === "reading");
    const b = this.path ? this.plugin.store.book(this.path) : null;
    if (!b) {
      this.titleEl.setText("Which book?");
      if (!books.length) el.createDiv({ cls: C("muted"), text: "Nothing being read." });
      for (const x of books) {
        const row = el.createDiv({ cls: C("row") });
        drawCover(row, x, this.plugin.store, C("row-cover"));
        const m = row.createDiv({ cls: C("row-main") });
        m.createDiv({ cls: C("row-title"), text: x.title });
        m.createDiv({ cls: C("muted"), text: progressText(x) });
        tappable(row, `Log ${x.title}`, () => {
          this.path = x.path;
          this.draw();
        });
      }
      return;
    }
    this.drawBook(el, b);
  }

  private drawBook(el: HTMLElement, b: Book): void {
    const s = this.plugin.settings;
    this.titleEl.setText(b.title);
    if (b.authors.length) el.createDiv({ cls: C("muted"), text: authorLine(b) });
    progressBar(el, percentOf(b));
    const byPage = !!b.pages;
    const row = el.createDiv({ cls: C("log-row") });
    row.createSpan({ text: byPage ? "On page" : "At" });
    const input = row.createEl("input", { cls: C("num-input"), attr: { type: "text", inputmode: "numeric", "aria-label": byPage ? "Page" : "Percent" } });
    input.value = String(byPage ? (b.page ?? "") : (b.progress ?? ""));
    row.createSpan({ text: byPage ? `of ${b.pages}` : "%" });
    const quick = el.createDiv({ cls: C("chips") });
    for (const step of byPage ? [10, 25, 50] : [5, 10, 25]) {
      const c = quick.createEl("button", { cls: C("chip"), text: `+${step}${byPage ? "" : "%"}` });
      c.addEventListener("click", () => {
        const n = (toNumber(input.value) ?? 0) + step;
        input.value = String(byPage ? Math.min(n, b.pages!) : Math.min(100, n));
      });
    }
    const save = async (done: boolean) => {
      const today = todayISO();
      try {
        if (done) await this.plugin.store.update(b.path, finish(b, today, s.statuses));
        else {
          const n = toNumber(input.value);
          if (n === null || n < 0) return void new Notice(byPage ? "A page number, please." : "A percentage, please.");
          const atEnd = byPage ? n >= b.pages! : n >= 100;
          await this.plugin.store.update(b.path, atEnd ? finish(b, today, s.statuses) : logProgress(b, byPage ? { page: n } : { percent: n }, today, s.statuses));
          if (atEnd) new Notice(`Finished ${b.title}.`);
        }
        await this.plugin.tickHabit();
        this.close();
      } catch (e) {
        new Notice(`Couldn't save: ${(e as Error).message}`);
      }
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && void save(false));
    const foot = el.createDiv({ cls: C("foot") });
    button(foot, "Finished it", { icon: "check" }).addEventListener("click", () => void save(true));
    button(foot, "Save", { cta: true }).addEventListener("click", () => void save(false));
    window.setTimeout(() => input.focus(), 50);
  }
}
