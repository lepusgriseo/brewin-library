// Update from the e-reader: reads the KOReader export file (desktop only, it lives outside the
// vault), shows what it would change book by book, and writes the ones you keep ticked. Books on
// the reader that aren't in the Library can be added as e-books.

import { App, Modal, Notice, Platform } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { ReaderRecord, Sync, hideKey, parseExport, plan, readToEnd } from "./kindle";
import { statusFor } from "./statuses";
import { C, button } from "./ui";
import { niceDate, todayISO } from "./dates";

/** Node's file functions, on a computer only. */
function nodeFs(): typeof import("fs") {
  if (!Platform.isDesktopApp) throw new Error("The e-reader file can only be read on a computer.");
  return require("fs") as typeof import("fs");
}

/** The export file's text, read with Node on the desktop. */
function readFile(path: string): { text: string; modified: Date } {
  const fs = nodeFs();
  const text = fs.readFileSync(path, "utf8");
  return { text, modified: fs.statSync(path).mtime };
}

const newsCache = new Map<string, { key: string; count: number }>();

/**
 * How many books the export file has something for, when it has been written since the last update
 * applied on this device; 0 when there's nothing new, no file, or not on a computer.
 */
export function readerNews(plugin: BrewinLibraryPlugin): number {
  const file = plugin.readerFile();
  if (!file || !Platform.isDesktopApp) return 0;
  try {
    const fs = nodeFs();
    const at = fs.statSync(file).mtimeMs;
    if (at <= plugin.readerApplied()) return 0;
    const books = plugin.store.books();
    const key = `${at}|${JSON.stringify(books.map((b) => [b.path, b.role, b.page, b.progress, b.log.length]))}`;
    const hit = newsCache.get(file);
    if (hit?.key === key) return hit.count;
    const { records } = parseExport(JSON.parse(fs.readFileSync(file, "utf8")));
    const count = plan(records, books, plugin.settings.statuses, todayISO()).proposals.length;
    newsCache.set(file, { key, count });
    return count;
  } catch {
    return 0;
  }
}

/** The news line with its Update button, when there is any. */
export function drawReaderNews(parent: HTMLElement, plugin: BrewinLibraryPlugin): void {
  const n = readerNews(plugin);
  if (!n) return;
  const bar = parent.createDiv({ cls: C("news") });
  bar.createSpan({ text: `${n} book${n === 1 ? " has" : "s have"} reading from the e-reader.` });
  button(bar, "Update", { icon: "refresh-cw", label: "Update from the e-reader" }).addEventListener("click", () => new ReaderModal(plugin.app, plugin).open());
}

export class ReaderModal extends Modal {
  private sync: Sync | null = null;
  private keep = new Set<string>();
  private exported = "";
  private modified = 0;
  /** Books ticked as finished (never ticked to begin with). */
  private done = new Set<string>();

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
      this.modified = Math.ceil(modified.getTime());
      const { exported, records } = parseExport(JSON.parse(text));
      this.exported = exported ? exported.slice(0, 10) : modified.toISOString().slice(0, 10);
      this.sync = plan(records, this.plugin.store.books(), this.plugin.settings.statuses, todayISO(), new Set(this.plugin.notBooks()));
      this.keep = new Set(this.sync.proposals.filter((p) => p.changes.length).map((p) => p.book.path));
      this.done = new Set();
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
    let update: HTMLButtonElement | null = null;
    const count = () => this.sync!.proposals.filter((p) => this.keep.has(p.book.path) || this.done.has(p.book.path)).length;
    const relabel = () => update?.querySelector("span:last-child")?.setText(`Update ${count() || ""}`.trim());
    for (const p of s.proposals) {
      const item = list.createDiv();
      const row = item.createEl("label", { cls: [C("row"), C("check-row")] });
      const box = row.createEl("input", { attr: { type: "checkbox", "aria-label": `Update ${p.book.title}` } });
      box.checked = this.keep.has(p.book.path);
      box.addEventListener("change", () => {
        if (box.checked) this.keep.add(p.book.path);
        else this.keep.delete(p.book.path);
        relabel();
      });
      if (!p.changes.length) box.disabled = true;
      const m = row.createDiv({ cls: C("row-main") });
      m.createDiv({ cls: C("row-title"), text: p.book.title });
      m.createDiv({ cls: C("muted"), text: p.changes.join(" · ") || "nothing else new" });
      if (p.finish) {
        const ask = item.createEl("label", { cls: [C("row"), C("check-row"), C("finish-row")] });
        const fin = ask.createEl("input", { attr: { type: "checkbox", "aria-label": `Mark ${p.book.title} finished` } });
        fin.checked = this.done.has(p.book.path);
        fin.addEventListener("change", () => {
          if (fin.checked) this.done.add(p.book.path);
          else this.done.delete(p.book.path);
          relabel();
        });
        ask.createDiv({ cls: C("row-main"), text: `Finished? Mark it read, ${niceDate(p.finish.on)}` });
      }
    }
    if (s.unmatched.length) this.drawUnmatched(el, s.unmatched);
    if (s.hidden) {
      const line = el.createDiv({ cls: C("toolbar") });
      line.createSpan({ cls: C("muted"), text: `${s.hidden} hidden as not a book.` });
      button(line, "Show again", { icon: "eye" }).addEventListener("click", () => {
        this.plugin.setNotBooks([]);
        this.load();
      });
    }
    const foot = el.createDiv({ cls: C("foot") });
    button(foot, "Change file", { icon: "file" }).addEventListener("click", () => this.askForFile("The export file:"));
    if (s.proposals.length) {
      update = button(foot, `Update ${count() || ""}`.trim(), { cta: true, icon: "refresh-cw" });
      update.addEventListener("click", () => void this.apply());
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
          const finished = readToEnd(r);
          await this.plugin.store.create({
            title: r.title,
            authors: r.authors,
            status: statusFor(finished ? "read" : "unread", st),
            finished,
            physical: false,
            digital: true,
          });
          new Notice(finished ? `Added ${r.title} as read.` : `Added ${r.title}. Its reading comes in with the next update.`);
          this.load();
        } catch (e) {
          add.removeAttribute("disabled");
          new Notice(`Couldn't add it: ${(e as Error).message}`);
        }
      })());
      button(row, "Not a book", { icon: "eye-off", label: `Hide ${r.title}: not a book` }).addEventListener("click", () => {
        this.plugin.setNotBooks([...new Set([...this.plugin.notBooks(), hideKey(r)])]);
        this.sync!.unmatched = this.sync!.unmatched.filter((x) => x !== r);
        this.sync!.hidden++;
        this.draw();
        this.contentEl.querySelector("details")?.setAttribute("open", "");
      });
    }
  }

  private async apply(): Promise<void> {
    const chosen = this.sync!.proposals.filter((p) => this.keep.has(p.book.path) || this.done.has(p.book.path));
    this.plugin.setReaderApplied(this.modified);
    const n = await this.plugin.store.updateMany(chosen.map((p) => ({ path: p.book.path, patch: p.finish && this.done.has(p.book.path) ? p.finish.patch : p.patch })), "the e-reader update");
    if (chosen.some((p) => p.record.days.some((d) => d.date === todayISO()) || p.record.lastRead === todayISO())) await this.plugin.tickHabit();
    new Notice(`Updated ${n} book${n === 1 ? "" : "s"} from the e-reader.`);
    this.close();
  }
}
