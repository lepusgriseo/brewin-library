// Update from the e-reader: reads the KOReader export file (desktop only, it lives outside the
// vault), shows what it would change book by book, and writes the ones you keep ticked. Books on
// the reader that aren't in the Library can be added as e-books.

import { App, Modal, Notice, Platform } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { ReaderRecord, Sync, parseExport, plan } from "./kindle";
import { statusFor } from "./statuses";
import { C, button } from "./ui";
import { niceDate, todayISO } from "./dates";

/** The export file's text, read with Node on the desktop. */
function readFile(path: string): { text: string; modified: Date } {
  if (!Platform.isDesktopApp) throw new Error("The e-reader file can only be read on a computer.");
  const fs = require("fs") as typeof import("fs");
  const text = fs.readFileSync(path, "utf8");
  return { text, modified: fs.statSync(path).mtime };
}

export class ReaderModal extends Modal {
  private sync: Sync | null = null;
  private keep = new Set<string>();
  private exported = "";

  constructor(app: App, private plugin: BrewinLibraryPlugin) {
    super(app);
    this.modalEl.addClass(C("window"), C("reader-window"));
  }

  onOpen(): void {
    this.titleEl.setText("Update from e-reader");
    this.load();
  }
  onClose(): void {
    this.contentEl.empty();
  }

  private load(): void {
    const el = this.contentEl;
    el.empty();
    const file = this.plugin.readerFile();
    if (!file) return this.askForFile("Where is the export file? (kosync writes it; see the README.)");
    try {
      const { text, modified } = readFile(file);
      const { exported, records } = parseExport(JSON.parse(text));
      this.exported = exported ? exported.slice(0, 10) : modified.toISOString().slice(0, 10);
      this.sync = plan(records, this.plugin.store.books(), this.plugin.settings.statuses, todayISO());
      this.keep = new Set(this.sync.proposals.map((p) => p.book.path));
      this.draw();
    } catch (e) {
      this.askForFile(`Couldn't read ${file}: ${(e as Error).message}`);
    }
  }

  private askForFile(msg: string): void {
    const el = this.contentEl;
    el.empty();
    el.createDiv({ cls: C("muted"), text: msg });
    const row = el.createDiv({ cls: C("toolbar") });
    const input = row.createEl("input", { cls: C("search"), attr: { type: "text", placeholder: "/home/you/.cache/kosync/reading.json", "aria-label": "Export file" } });
    input.value = this.plugin.readerFile();
    button(row, "Read it", { cta: true }).addEventListener("click", () => {
      this.plugin.setReaderFile(input.value.trim());
      this.load();
    });
  }

  private draw(): void {
    const el = this.contentEl;
    el.empty();
    const s = this.sync!;
    el.createDiv({ cls: C("muted"), text: `From the export of ${niceDate(this.exported)}. ${s.upToDate ? `${s.upToDate} book${s.upToDate === 1 ? " is" : "s are"} already up to date.` : ""}` });
    if (!s.proposals.length) el.createDiv({ cls: C("empty"), text: "Nothing new to bring in." });
    const list = el.createDiv({ cls: C("results") });
    for (const p of s.proposals) {
      const row = list.createEl("label", { cls: [C("row"), C("check-row")] });
      const box = row.createEl("input", { attr: { type: "checkbox", "aria-label": `Update ${p.book.title}` } });
      box.checked = this.keep.has(p.book.path);
      box.addEventListener("change", () => (box.checked ? this.keep.add(p.book.path) : this.keep.delete(p.book.path)));
      const m = row.createDiv({ cls: C("row-main") });
      m.createDiv({ cls: C("row-title"), text: p.book.title });
      m.createDiv({ cls: C("muted"), text: p.changes.join(" · ") });
    }
    if (s.unmatched.length) this.drawUnmatched(el, s.unmatched);
    const foot = el.createDiv({ cls: C("foot") });
    button(foot, "Change file", { icon: "file" }).addEventListener("click", () => this.askForFile("The export file:"));
    if (s.proposals.length) {
      button(foot, `Update ${this.keep.size || ""}`.trim(), { cta: true, icon: "refresh-cw" }).addEventListener("click", () => void this.apply());
    }
  }

  private drawUnmatched(el: HTMLElement, recs: ReaderRecord[]): void {
    const det = el.createEl("details", { cls: C("details") });
    det.createEl("summary", { text: `On the reader, not in the Library (${recs.length})` });
    for (const r of recs.slice(0, 60)) {
      const row = det.createDiv({ cls: C("row") });
      const m = row.createDiv({ cls: C("row-main") });
      m.createDiv({ cls: C("row-title"), text: r.title });
      m.createDiv({ cls: C("muted"), text: [r.authors.join(", "), r.status === "complete" ? "finished" : r.percent !== null ? `${Math.round(r.percent)}%` : "", r.lastRead ? `last read ${niceDate(r.lastRead)}` : ""].filter(Boolean).join(" · ") });
      const add = button(row, "Add", { icon: "plus", label: `Add ${r.title} as an e-book` });
      add.addEventListener("click", () => void (async () => {
        add.setAttr("disabled", "true");
        try {
          const st = this.plugin.settings.statuses;
          await this.plugin.store.create({
            title: r.title,
            authors: r.authors,
            status: statusFor("unread", st),
            physical: false,
            digital: true,
          });
          new Notice(`Added ${r.title}. Its reading comes in with the next update.`);
          this.load();
        } catch (e) {
          add.removeAttribute("disabled");
          new Notice(`Couldn't add it: ${(e as Error).message}`);
        }
      })());
    }
  }

  private async apply(): Promise<void> {
    const chosen = this.sync!.proposals.filter((p) => this.keep.has(p.book.path));
    const n = await this.plugin.store.updateMany(chosen.map((p) => ({ path: p.book.path, patch: p.patch })), "the e-reader update");
    if (chosen.some((p) => p.record.days.some((d) => d.date === todayISO()) || p.record.lastRead === todayISO())) await this.plugin.tickHabit();
    new Notice(`Updated ${n} book${n === 1 ? "" : "s"} from the e-reader.`);
    this.close();
  }
}
