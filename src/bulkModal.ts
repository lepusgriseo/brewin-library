// Change the books picked on the shelf, all at once: where they are, their status, or a genre to
// add. One step to undo.

import { App, Modal, Notice } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { BulkChange, bulkPatch } from "./edits";
import { C, button, chip } from "./ui";
import { todayISO } from "./dates";

export type BulkKind = BulkChange["kind"];

const TITLE: Record<BulkKind, string> = { place: "Set the place", status: "Set the status", genre: "Add a genre" };

export class BulkModal extends Modal {
  constructor(app: App, private plugin: BrewinLibraryPlugin, private kind: BulkKind, private paths: string[], private done: () => void) {
    super(app);
    this.modalEl.addClass(C("window"), C("bulk-window"));
  }

  onOpen(): void {
    const el = this.contentEl;
    const s = this.plugin.settings;
    this.titleEl.setText(`${TITLE[this.kind]} of ${this.paths.length} book${this.paths.length === 1 ? "" : "s"}`);
    if (this.kind === "status") {
      const row = el.createDiv({ cls: C("chips") });
      for (const st of s.statuses) {
        chip(row, st.name, false).addEventListener("click", () => void this.apply({ kind: "status", status: st.name, role: st.role }));
      }
      el.createDiv({ cls: C("muted"), text: "Books marked finished here get no date, so they don't count towards this year." });
      return;
    }
    const kind = this.kind;
    const books = this.plugin.store.books();
    const known = [...new Set(kind === "place" ? books.map((b) => b.place).filter((x): x is string => !!x) : books.flatMap((b) => b.genres))].sort();
    const row = el.createDiv({ cls: C("toolbar") });
    const id = "brewin-library-bulk-list";
    const input = row.createEl("input", { cls: C("search"), attr: { type: "text", list: id, placeholder: kind === "place" ? "Room/Bookcase/Shelf" : "Genre", "aria-label": TITLE[kind] } });
    const list = row.createEl("datalist", { attr: { id } });
    for (const k of known) list.createEl("option").value = k;
    const go = () => {
      const v = input.value.trim().replace(/^\/+|\/+$/g, "");
      if (!v) return;
      void this.apply(kind === "place" ? { kind, place: v } : { kind: "genre", genre: v });
    };
    button(row, "Save", { cta: true }).addEventListener("click", go);
    input.addEventListener("keydown", (e) => e.key === "Enter" && go());
    window.setTimeout(() => input.focus(), 50);
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async apply(change: BulkChange): Promise<void> {
    const today = todayISO();
    const changes = this.paths.flatMap((path) => {
      const b = this.plugin.store.book(path);
      const patch = b ? bulkPatch(b, change, today, this.plugin.settings.statuses) : null;
      return patch ? [{ path, patch }] : [];
    });
    this.close();
    const n = await this.plugin.store.updateMany(changes, `the change to ${changes.length} books`);
    new Notice(n ? `Changed ${n} book${n === 1 ? "" : "s"}.` : "Nothing to change.");
    this.done();
  }
}
