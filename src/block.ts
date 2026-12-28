// The `brewin-library` code block, for a books hub note: what's being read (with Log), this year's
// count against the goal, and a button into the Library.

import type BrewinLibraryPlugin from "./main";
import { authorLine, percentOf } from "./books";
import { paceText, yearSummary } from "./stats";
import { C, button, drawCover, progressBar, progressText, tappable } from "./ui";
import { BookModal } from "./bookModal";
import { LogModal } from "./logModal";
import { drawReaderNews } from "./readerModal";
import { drawStuck } from "./stuck";
import { todayISO } from "./dates";

export function renderBlock(el: HTMLElement, plugin: BrewinLibraryPlugin): void {
  el.empty();
  const root = el.createDiv({ cls: [C("block"), "brewin-library"] });
  const books = plugin.store.books();
  const today = todayISO();
  const year = Number(today.slice(0, 4));
  const y = yearSummary(books, year, plugin.goal(year), today);

  const head = root.createDiv({ cls: C("block-head") });
  const facts = head.createDiv({ cls: C("block-facts") });
  facts.createDiv({ cls: C("row-title"), text: y.goal ? `${y.finished.length} of ${y.goal} books in ${year}` : `${y.finished.length} book${y.finished.length === 1 ? "" : "s"} finished in ${year}` });
  facts.createDiv({ cls: C("muted"), text: [paceText(y), `${books.length} in the library`, `${books.filter((b) => b.role === "unread").length} waiting`].filter(Boolean).join(" · ") });
  button(head, "Open the Library", { icon: "library" }).addEventListener("click", () => void plugin.openView());
  if (y.goal) progressBar(root, Math.min(100, (y.finished.length / y.goal) * 100));
  drawReaderNews(root, plugin);

  const reading = books.filter((b) => b.role === "reading");
  for (const b of reading) {
    const card = root.createDiv({ cls: C("now-card") });
    const cov = drawCover(card, b, plugin.store, C("now-cover"));
    tappable(cov, `Open ${b.title}`, () => new BookModal(plugin.app, plugin, b.path).open());
    const info = card.createDiv({ cls: C("now-info") });
    info.createDiv({ cls: C("now-title"), text: b.title });
    info.createDiv({ cls: C("now-author"), text: authorLine(b) });
    progressBar(info, percentOf(b), false);
    info.createDiv({ cls: C("now-where"), text: progressText(b) });
    button(card, "Log", { icon: "bookmark-plus", cls: C("now-log"), label: `Log reading in ${b.title}` }).addEventListener("click", () => new LogModal(plugin.app, plugin, b.path).open());
    drawStuck(card, b, plugin);
  }
  if (!reading.length) root.createDiv({ cls: C("muted"), text: "Nothing being read right now." });
}
