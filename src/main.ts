import { MarkdownRenderChild, Notice, Platform, Plugin, WorkspaceLeaf } from "obsidian";
import { LIBRARY_VIEW, LibraryView } from "./view";
import { LOCAL, LibrarySettingTab, LibrarySettings, cleanSettings } from "./settings";
import { LibraryStore } from "./store";
import { AddBookModal } from "./addModal";
import { BookModal } from "./bookModal";
import { LogModal } from "./logModal";
import { FillModal } from "./fillModal";
import { RateModal } from "./rateModal";
import { CoversModal } from "./coversModal";
import { ReaderModal } from "./readerModal";
import { renderBlock } from "./block";
import { Book, percentOf } from "./books";
import { RangeSummary, YearSummary, rangeSummary, yearSummary } from "./stats";
import { todayISO } from "./dates";

interface HabitsApi {
  day?: (iso: string) => { path: string; title: string; value: number }[];
  checkIn?: (path: string) => Promise<void>;
}

export default class BrewinLibraryPlugin extends Plugin {
  settings!: LibrarySettings;
  store!: LibraryStore;

  /**
   * Read-only, for notes and other plugins: `app.plugins.plugins["brewin-library"].api`.
   * `range(from, to)` is what the weekly and monthly reviews read; `open(path)` shows a book.
   */
  readonly api = {
    version: 1,
    books: (): Book[] => this.store.books(),
    reading: (): { path: string; title: string; authors: string[]; percent: number | null }[] =>
      this.store.books().filter((b) => b.role === "reading").map((b) => ({ path: b.path, title: b.title, authors: b.authors, percent: percentOf(b) })),
    range: (from: string, to: string): RangeSummary => rangeSummary(this.store.books(), from, to, percentOf),
    year: (year: number = new Date().getFullYear()): YearSummary => yearSummary(this.store.books(), year, this.goal(year), todayISO()),
    open: (path?: string): Promise<void> => this.openView(path),
    /** Whether a note is one of the Library's books (Brewin Inventory asks, to offer Open in Library). */
    isBook: (path: string): boolean => this.store.inFolder(path) && this.store.books().some((b) => b.path === path),
  };

  async onload(): Promise<void> {
    this.settings = cleanSettings(await this.loadData());
    this.store = new LibraryStore(this.app, () => this.settings);
    this.registerEvent(this.app.metadataCache.on("changed", (f) => this.store.cacheChanged(f.path)));
    this.registerEvent(this.app.vault.on("rename", (_f, old) => this.store.cacheChanged(old)));
    this.registerEvent(this.app.vault.on("delete", (f) => this.store.cacheChanged(f.path)));

    this.registerView(LIBRARY_VIEW, (leaf: WorkspaceLeaf) => new LibraryView(leaf, this));
    this.addRibbonIcon("library", "Library", () => void this.openView());
    this.addCommand({ id: "open", name: "Open the Library", callback: () => void this.openView() });
    this.addCommand({ id: "add", name: "Add a book", callback: () => new AddBookModal(this.app, this).open() });
    this.addCommand({ id: "log", name: "Log reading", callback: () => this.logReading() });
    this.addCommand({
      id: "this-book",
      name: "Show this book on the shelf",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f || !this.api.isBook(f.path)) return false;
        if (!checking) new BookModal(this.app, this, f.path).open();
        return true;
      },
    });
    this.addCommand({ id: "fill", name: "Fill in missing book details", callback: () => new FillModal(this.app, this).open() });
    this.addCommand({ id: "rate", name: "Rate your books", callback: () => new RateModal(this.app, this).open() });
    this.addCommand({ id: "covers", name: "Save web covers into the vault", callback: () => new CoversModal(this.app, this).open() });
    if (Platform.isDesktopApp) {
      this.addCommand({ id: "reader", name: "Update from e-reader (KOReader)", callback: () => new ReaderModal(this.app, this).open() });
    }
    this.addCommand({
      id: "undo",
      name: "Undo the last change",
      checkCallback: (checking) => {
        if (!this.store.undoLabel()) return false;
        if (!checking) void this.undo();
        return true;
      },
    });
    this.registerMarkdownCodeBlockProcessor("brewin-library", (_src, el, ctx) => {
      const child = new MarkdownRenderChild(el);
      ctx.addChild(child);
      const draw = () => renderBlock(el, this);
      draw();
      child.register(this.store.onChange(draw));
    });
    this.addSettingTab(new LibrarySettingTab(this.app, this));
  }

  goal(year: number): number {
    return this.settings.goals[String(year)] ?? 0;
  }

  async setGoal(year: number, n: number): Promise<void> {
    if (n > 0) this.settings.goals[String(year)] = Math.min(1000, Math.round(n));
    else delete this.settings.goals[String(year)];
    await this.saveSettings();
  }

  /** Per-device: the e-reader export file's path. */
  readerFile(): string {
    const v = this.app.loadLocalStorage(LOCAL.readerFile) as unknown;
    return typeof v === "string" ? v : "";
  }
  setReaderFile(path: string): void {
    this.app.saveLocalStorage(LOCAL.readerFile, path || null);
  }

  /** Per-device: when the export last applied here was written. */
  readerApplied(): number {
    const v = this.app.loadLocalStorage(LOCAL.readerApplied) as unknown;
    return typeof v === "number" ? v : 0;
  }
  setReaderApplied(at: number): void {
    this.app.saveLocalStorage(LOCAL.readerApplied, at);
  }

  /** Per-device: e-reader records marked "Not a book". */
  notBooks(): string[] {
    const v = this.app.loadLocalStorage(LOCAL.notBooks) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  }
  setNotBooks(keys: string[]): void {
    this.app.saveLocalStorage(LOCAL.notBooks, keys.length ? keys : null);
  }

  /** Per-device: the day each book was last answered "Keep". */
  kept(): Record<string, string> {
    const v = this.app.loadLocalStorage(LOCAL.kept) as unknown;
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  }
  keep(path: string): void {
    this.app.saveLocalStorage(LOCAL.kept, { ...this.kept(), [path]: todayISO() });
    this.store.notify();
  }

  /** Log reading: straight to the book when one is being read, else pick. */
  logReading(): void {
    const reading = this.store.books().filter((b) => b.role === "reading");
    if (reading.length === 1) new LogModal(this.app, this, reading[0].path).open();
    else if (reading.length) new LogModal(this.app, this, null).open();
    else {
      new Notice("Nothing on the Reading shelf. Pick a book to start.");
      void this.openView();
    }
  }

  /** Ticks the reading habit in Brewin Habits for today, if it's there and not ticked yet. */
  async tickHabit(): Promise<void> {
    const name = this.settings.habit.trim().toLowerCase();
    if (!name) return;
    const plugins = (this.app as unknown as { plugins?: { plugins?: Record<string, { api?: HabitsApi }> } }).plugins?.plugins;
    const api = plugins?.["brewin-habits"]?.api;
    if (!api?.day || !api.checkIn) return;
    try {
      const row = api.day(todayISO()).find((r) => r.title.trim().toLowerCase() === name);
      if (row && !(row.value > 0)) await api.checkIn(row.path);
    } catch (e) {
      console.error("Brewin Library: couldn't tick the habit", e);
    }
  }

  async undo(): Promise<void> {
    const r = await this.store.undoLast();
    if (!r) return void new Notice("Nothing to undo.");
    if (!r.done) new Notice(`Couldn't undo ${r.label}: ${r.skipped.join(", ")}.`);
    else new Notice(r.skipped.length ? `Undid ${r.label}, but left ${r.skipped.join(", ")}.` : `Undid ${r.label}.`);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.store.notify();
  }

  /** The Library in a main-area tab; with `path`, that book pulled off the shelf. */
  async openView(path?: string): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(LIBRARY_VIEW)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: LIBRARY_VIEW, active: true });
    }
    void workspace.revealLeaf(leaf);
    if (path) new BookModal(this.app, this, path).open();
  }
}
