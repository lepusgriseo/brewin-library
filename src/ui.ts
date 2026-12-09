// Small pieces every Library window draws: buttons, chips, something tappable that isn't a button,
// a book's spine and its cover (with a stand-in when there's no picture), and a progress bar.

import { setIcon } from "obsidian";
import { Book, authorLine, percentOf } from "./books";
import { spine } from "./shelves";
import type { LibraryStore } from "./store";

export const C = (s: string): string => `brewin-library-${s}`;

export function button(parent: HTMLElement, text: string, opts: { icon?: string; cta?: boolean; cls?: string; label?: string } = {}): HTMLButtonElement {
  const b = parent.createEl("button", { cls: [C("btn"), ...(opts.cta ? ["mod-cta"] : []), ...(opts.cls ? [opts.cls] : [])] });
  if (opts.icon) setIcon(b.createSpan({ cls: C("btn-icon") }), opts.icon);
  if (text) b.createSpan({ text });
  if (opts.label) b.setAttr("aria-label", opts.label);
  return b;
}

export function iconButton(parent: HTMLElement, icon: string, label: string, cls = ""): HTMLElement {
  const b = parent.createEl("button", { cls: ["clickable-icon", C("icon-btn"), ...(cls ? [cls] : [])] });
  b.setAttr("aria-label", label);
  setIcon(b, icon);
  return b;
}

export function chip(parent: HTMLElement, text: string, on: boolean, cls = ""): HTMLButtonElement {
  const b = parent.createEl("button", { cls: [C("chip"), ...(on ? ["is-on"] : []), ...(cls ? [cls] : [])], text });
  b.setAttr("aria-pressed", on ? "true" : "false");
  return b;
}

/** Makes a non-button element work like one: focusable, Enter and Space. */
export function tappable(el: HTMLElement, label: string, act: () => void): void {
  el.setAttr("role", "button");
  el.setAttr("tabindex", "0");
  el.setAttr("aria-label", label);
  el.addEventListener("click", act);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      act();
    }
  });
}

/** A progress bar with its number as text (never colour alone). */
export function progressBar(parent: HTMLElement, pct: number | null, label = true): HTMLElement {
  const wrap = parent.createDiv({ cls: C("progress") });
  const bar = wrap.createDiv({ cls: C("progress-track") });
  bar.setAttr("role", "progressbar");
  bar.setAttr("aria-valuemin", "0");
  bar.setAttr("aria-valuemax", "100");
  bar.setAttr("aria-valuenow", String(Math.round(pct ?? 0)));
  bar.createDiv({ cls: C("progress-fill") }).style.width = `${pct ?? 0}%`;
  if (label) wrap.createSpan({ cls: C("progress-num"), text: pct === null ? "–" : `${Math.round(pct)}%` });
  return wrap;
}

/** "How far" in words for a book being read: "p. 120 of 400 · 30%" or "45%". */
export function progressText(b: Book): string {
  const pct = percentOf(b);
  if (b.page !== null && b.pages) return `p. ${b.page} of ${b.pages} · ${Math.round(pct ?? 0)}%`;
  if (pct !== null) return `${Math.round(pct)}%`;
  return "not started";
}

/** A book standing on the shelf: its spine, thicker for more pages, its colour from its title. */
export function drawSpine(parent: HTMLElement, b: Book, opts: { min: number; max: number; lending: boolean }): HTMLElement {
  const s = spine(b, opts.min, opts.max);
  const slot = parent.createDiv({ cls: C("slot") });
  const el = slot.createDiv({ cls: [C("spine"), C(`hue-${s.colour}`), C(`bands-${s.bands}`)] });
  el.style.width = `${s.width}px`;
  el.style.height = `${s.height}%`;
  el.createDiv({ cls: C("spine-title"), text: b.title });
  if (b.authors.length) el.createDiv({ cls: C("spine-author"), text: surname(b.authors[0]) });
  const pct = b.role === "reading" ? percentOf(b) : null;
  if (pct !== null) el.createDiv({ cls: C("spine-mark") }).style.height = `${pct}%`;
  if (opts.lending && b.lentTo) el.createDiv({ cls: C("spine-flag"), text: "↗" });
  return el;
}

const surname = (a: string) => a.trim().split(/\s+/).pop() ?? a;

/** A book face-out: its cover, or a printed stand-in with the title when there's no picture. */
export function drawCover(parent: HTMLElement, b: Book, store: LibraryStore, cls = ""): HTMLElement {
  const el = parent.createDiv({ cls: [C("cover"), ...(cls ? [cls] : [])] });
  const src = store.coverSrc(b);
  const stand = () => {
    el.empty();
    const s = spine(b);
    el.addClass(C(`hue-${s.colour}`), C("cover-blank"));
    el.createDiv({ cls: C("cover-title"), text: b.title });
    if (b.authors.length) el.createDiv({ cls: C("cover-author"), text: authorLine(b) });
  };
  if (!src) stand();
  else {
    const img = el.createEl("img", { attr: { alt: `Cover of ${b.title}`, loading: "lazy", decoding: "async" } });
    img.addEventListener("error", stand, { once: true });
    img.src = src;
  }
  return el;
}

/** Pulled-out stars: 1–5, a second tap on a full star makes it a half. */
export function starInput(parent: HTMLElement, value: number | null, set: (v: number | null) => void): HTMLElement {
  const row = parent.createDiv({ cls: C("stars") });
  row.setAttr("role", "group");
  row.setAttr("aria-label", value ? `Rating: ${value} of 5` : "No rating");
  for (let i = 1; i <= 5; i++) {
    const full = value !== null && value >= i;
    const half = value !== null && !full && value >= i - 0.5;
    const b = row.createEl("button", { cls: [C("star"), ...(full ? ["is-full"] : half ? ["is-half"] : [])], text: half ? "⯪" : full ? "★" : "☆" });
    b.setAttr("aria-label", `${i} star${i === 1 ? "" : "s"}`);
    b.setAttr("aria-pressed", full || half ? "true" : "false");
    b.addEventListener("click", () => {
      if (value === i) set(i - 0.5);
      else if (value === i - 0.5 && i === 1) set(null);
      else set(i);
    });
  }
  return row;
}
