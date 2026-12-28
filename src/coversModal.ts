// Save web covers: every cover that is still a web address is downloaded into the vault, one a
// second, and the book's `cover` becomes a [[link]] to it. The whole run is one step to undo.

import { App, Modal, Notice } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { onTheWeb } from "./books";
import { C, button, progressBar } from "./ui";

export class CoversModal extends Modal {
  private stop = false;

  constructor(app: App, private plugin: BrewinLibraryPlugin) {
    super(app);
    this.modalEl.addClass(C("window"), C("covers-window"));
  }

  onOpen(): void {
    this.titleEl.setText("Save web covers");
    const el = this.contentEl;
    const n = onTheWeb(this.plugin.store.books()).length;
    if (!n) {
      el.createDiv({ cls: C("empty"), text: "Every cover is already in the vault." });
      return;
    }
    el.createDiv({
      text: `${n} cover${n === 1 ? " is a web address" : "s are web addresses"}. Download ${n === 1 ? "it" : "them"} into ${this.plugin.settings.coverFolder || "your attachments"}, one a second (about ${Math.ceil(n / 50)} minute${n > 50 ? "s" : ""})?`,
    });
    el.createDiv({ cls: C("muted"), text: "Undo puts the web addresses back; the downloaded pictures stay in the folder." });
    const foot = el.createDiv({ cls: C("foot") });
    button(foot, "Save covers", { cta: true, icon: "download" }).addEventListener("click", () => void this.run());
  }

  onClose(): void {
    this.stop = true;
    this.contentEl.empty();
  }

  private async run(): Promise<void> {
    const el = this.contentEl;
    const books = onTheWeb(this.plugin.store.books());
    const group = `covers ${Date.now()}`;
    let saved = 0;
    const failed: string[] = [];
    for (let i = 0; i < books.length && !this.stop; i++) {
      el.empty();
      el.createDiv({ cls: C("muted"), text: `${i + 1} of ${books.length}: ${books[i].title}` });
      progressBar(el, (i / books.length) * 100);
      button(el.createDiv({ cls: C("foot") }), "Stop", { icon: "square" }).addEventListener("click", () => (this.stop = true));
      const b = books[i];
      try {
        const link = await this.plugin.store.saveCover(b.cover!.trim(), b.title, b.path);
        await this.plugin.store.update(b.path, { cover: link }, "saving web covers", group);
        saved++;
      } catch (e) {
        console.error("Brewin Library: couldn't save the cover of", b.title, e);
        failed.push(b.title);
      }
      await new Promise((r) => window.setTimeout(r, 1000));
    }
    const done = `Saved ${saved} cover${saved === 1 ? "" : "s"}.${failed.length ? ` Couldn't fetch ${failed.length}.` : ""}`;
    new Notice(done);
    el.empty();
    el.createDiv({ cls: C("empty"), text: done });
    if (failed.length) el.createDiv({ cls: C("muted"), text: failed.join(", ") });
  }
}
