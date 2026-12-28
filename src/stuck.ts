// "Still reading?" on a book left on Reading with nothing logged for a while: keep it, put it back,
// or stop. Keeping is remembered on this device only; the note isn't touched.

import { Notice } from "obsidian";
import type BrewinLibraryPlugin from "./main";
import { Book } from "./books";
import { isStuck, moveTo } from "./edits";
import { statusFor } from "./statuses";
import { todayISO } from "./dates";
import { C, button } from "./ui";

export function drawStuck(parent: HTMLElement, b: Book, plugin: BrewinLibraryPlugin): void {
  const s = plugin.settings;
  const today = todayISO();
  if (!isStuck(b, today, s.stuckWeeks, plugin.kept()[b.path] ?? null)) return;
  const row = parent.createDiv({ cls: C("stuck") });
  row.createSpan({ text: "Still reading?" });
  const move = async (role: "unread" | "stopped") => {
    try {
      await plugin.store.update(b.path, moveTo(b, role, today, s.statuses));
    } catch (e) {
      new Notice(`Couldn't save: ${(e as Error).message}`);
    }
  };
  button(row, "Keep", { label: `Keep reading ${b.title}` }).addEventListener("click", () => plugin.keep(b.path));
  button(row, `Back to ${statusFor("unread", s.statuses)}`).addEventListener("click", () => void move("unread"));
  button(row, statusFor("stopped", s.statuses)).addEventListener("click", () => void move("stopped"));
}
