// The books, read from the notes in the books folder through Obsidian's metadata cache, and changes
// written back with processFrontMatter. The cache lags a write by a moment, so what was just written
// is kept here and laid over the cache until the cache reports that note changed.

import { App, TFile, normalizePath, requestUrl } from "obsidian";
import { Book, bookFromFrontmatter, isBook, refTarget, tagsOf } from "./books";
import { BookPatch, WriteOptions, applyPatch, changeLabel, syncInventoryTag } from "./edits";
import { StatusDef } from "./statuses";
import { notesIn } from "./notesIn";
import { yaml } from "./yaml";
import { UndoStack, stepLabel, undoAction } from "./undo";

export interface StoreSettings {
  folder: string;
  bookTag: string;
  statuses: StatusDef[];
  linkAuthors: boolean;
  inventoryPrefix: string;
  inventoryCategory: string;
  coverFolder: string;
}

/** What a new book is made from. */
export interface NewBook {
  title: string;
  authors: string[];
  status: string;
  cover?: string | null;
  genres?: string[];
  physical?: boolean;
  digital?: boolean;
  pages?: number | null;
  isbn?: string | null;
  published?: string | null;
  bought?: string | null;
  price?: number | null;
  place?: string | null;
  /** When it was finished: the book arrives read once, with that date. */
  finished?: string | null;
}

/** Characters a file name can't have, on any platform Obsidian runs on. */
export const safeName = (s: string): string => s.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim();

export class LibraryStore {
  private written = new Map<string, Record<string, unknown>>();
  private listeners = new Set<() => void>();
  readonly undo = new UndoStack();

  constructor(private app: App, private settings: () => StoreSettings) {}

  get folder(): string {
    return normalizePath(this.settings().folder.trim() || "Books");
  }

  get options(): WriteOptions {
    const s = this.settings();
    return { linkAuthors: s.linkAuthors, bookTag: s.bookTag, inventoryPrefix: s.inventoryPrefix, inventoryCategory: s.inventoryCategory, statuses: s.statuses };
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  notify(): void {
    for (const fn of this.listeners) fn();
  }

  /** The cache has caught up with a note: stop laying the written copy over it. */
  cacheChanged(path: string): void {
    this.written.delete(path);
  }

  inFolder(path: string): boolean {
    return path.startsWith(this.folder + "/");
  }

  /** The folder's own note (Books/Books.md) is its hub, never a book; nor is a template. */
  private skip(f: TFile): boolean {
    if (/template/i.test(f.basename)) return true;
    return f.basename === this.folder.split("/").pop() && f.parent?.path === this.folder;
  }

  private fm(f: TFile): Record<string, unknown> | undefined {
    return this.written.get(f.path) ?? this.app.metadataCache.getFileCache(f)?.frontmatter;
  }

  books(): Book[] {
    const s = this.settings();
    const out: Book[] = [];
    for (const f of notesIn(this.app, this.folder)) {
      if (this.skip(f)) continue;
      const fm = this.fm(f);
      if (!isBook(fm, s.bookTag)) continue;
      out.push(bookFromFrontmatter(f.path, f.basename, fm, s.statuses));
    }
    return out;
  }

  book(path: string): Book | null {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) return null;
    return bookFromFrontmatter(f.path, f.basename, this.fm(f), this.settings().statuses);
  }

  /** A cover property as something an <img> can show: a vault file's resource address, or the web address. */
  coverSrc(b: Book): string | null {
    if (!b.cover) return null;
    const t = refTarget(b.cover);
    if (!t) return null;
    if (t.kind === "url") return t.url;
    const file = this.app.metadataCache.getFirstLinkpathDest(t.path, b.path) ?? this.app.vault.getAbstractFileByPath(normalizePath(t.path));
    return file instanceof TFile ? this.app.vault.getResourcePath(file) : null;
  }

  /** Changes one book's properties, then tells the views. Returns the note's path. */
  async update(path: string, patch: BookPatch, label?: string, group?: string): Promise<string> {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) throw new Error(`No note at ${path}`);
    const before = await this.app.vault.read(f);
    let after: Record<string, unknown> = {};
    await this.app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => {
      applyPatch(fm, patch, this.options);
      after = { ...fm };
    });
    const title = this.book(path)?.title ?? f.basename;
    this.undo.record({ path, before, after: await this.app.vault.read(f), label: label ?? changeLabel(title, Object.keys(patch)) }, Date.now(), group);
    this.written.set(path, after);
    this.notify();
    return path;
  }

  /** Several books at once (an e-reader update): one step to undo. */
  async updateMany(changes: { path: string; patch: BookPatch }[], label: string): Promise<number> {
    let n = 0;
    const group = `${label} ${Date.now()}`;
    for (const c of changes) {
      try {
        await this.update(c.path, c.patch, label, group);
        n++;
      } catch (e) {
        console.error("Brewin Library: couldn't update", c.path, e);
      }
    }
    return n;
  }

  /** Renames a book's note to "Title - Author" after its title or author changed. Links follow. */
  async rename(path: string, name: string): Promise<string> {
    const f = this.app.vault.getAbstractFileByPath(path);
    const clean = safeName(name);
    if (!(f instanceof TFile) || !clean || clean === f.basename) return path;
    const target = normalizePath(`${f.parent?.path ?? this.folder}/${clean}.md`);
    if (this.app.vault.getAbstractFileByPath(target)) throw new Error(`There's already a note called ${clean}.`);
    const text = await this.app.vault.read(f);
    await this.app.fileManager.renameFile(f, target);
    this.undo.record({ path: target, fromPath: path, before: text, after: text, label: `rename ${f.basename}` }, Date.now());
    this.written.delete(path);
    this.notify();
    return target;
  }

  /** Puts the Inventory tag right on every book. Returns how many notes changed. */
  async syncInventoryTags(): Promise<number> {
    let n = 0;
    const o = this.options;
    for (const b of this.books()) {
      const f = this.app.vault.getAbstractFileByPath(b.path);
      if (!(f instanceof TFile)) continue;
      const fm = { ...(this.fm(f) ?? {}) };
      const tagsBefore = tagsOf(fm).join("|");
      syncInventoryTag(fm, o);
      if (tagsOf(fm).join("|") === tagsBefore) continue;
      await this.update(b.path, {}, "the Inventory tags");
      n++;
    }
    return n;
  }

  /** A new book note, named "Title - Author", with the properties the other books have, in their order. */
  async create(nb: NewBook): Promise<string> {
    const s = this.settings();
    const name = safeName(nb.authors.length ? `${nb.title} - ${nb.authors[0]}` : nb.title);
    if (!name) throw new Error("A book needs a title.");
    const path = normalizePath(`${this.folder}/${name}.md`);
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error(`There's already a note called ${name}.`);
    if (!this.app.vault.getAbstractFileByPath(this.folder)) await this.app.vault.createFolder(this.folder);
    const hub = this.folder.split("/").pop()!;
    const fm: Record<string, unknown> = {};
    if (this.app.vault.getAbstractFileByPath(`${this.folder}/${hub}.md`)) fm.up = `[[${hub}]]`;
    fm.author = [];
    fm.status = nb.status;
    fm.cover = null;
    fm.tags = [s.bookTag];
    fm["bought date"] = null;
    fm["bought price"] = null;
    fm.started = null;
    fm.finished = null;
    fm.genre = [];
    fm.physical = nb.physical ?? false;
    fm.digital = nb.digital ?? false;
    applyPatch(
      fm,
      {
        authors: nb.authors,
        cover: nb.cover ?? null,
        genres: nb.genres ?? [],
        pages: nb.pages ?? null,
        isbn: nb.isbn ?? null,
        published: nb.published ?? null,
        bought: nb.bought ?? null,
        price: nb.price ?? null,
        place: nb.place ?? null,
        ...(nb.finished ? { finished: nb.finished, timesRead: 1, yearsRead: [Number(nb.finished.slice(0, 4))] } : {}),
      },
      this.options,
    );
    fm.created = new Date().toISOString().slice(0, 10);
    // An empty list reads better as `genre:` than `genre: []`.
    for (const k of Object.keys(fm)) if (Array.isArray(fm[k]) && !(fm[k] as unknown[]).length) fm[k] = null;
    const text = `---\n${yaml(fm)}---\n`;
    const file = await this.app.vault.create(path, text);
    this.undo.record({ path: file.path, before: null, after: text, label: `add ${nb.title}` }, Date.now());
    this.written.set(file.path, fm);
    this.notify();
    return file.path;
  }

  /** Downloads a cover into the vault and returns the [[link]] to it. */
  async saveCover(url: string, name: string, notePath: string): Promise<string> {
    const res = await requestUrl({ url, throw: true });
    const type = res.headers["content-type"] ?? res.headers["Content-Type"] ?? "";
    const ext = /png/.test(type) ? "png" : /webp/.test(type) ? "webp" : "jpg";
    // An error page is not a cover, whatever its size.
    if (res.arrayBuffer.byteLength < 200 || /text|json|xml/.test(type)) throw new Error("No cover there.");
    const file = `${safeName(name).slice(0, 120)}.${ext}`;
    const dir = this.settings().coverFolder.trim();
    let target: string;
    if (dir) {
      const d = normalizePath(dir);
      if (!this.app.vault.getAbstractFileByPath(d)) await this.app.vault.createFolder(d);
      target = normalizePath(`${d}/${file}`);
      for (let i = 2; this.app.vault.getAbstractFileByPath(target); i++) target = normalizePath(`${d}/${safeName(name).slice(0, 120)} ${i}.${ext}`);
    } else {
      target = await this.app.fileManager.getAvailablePathForAttachment(file, notePath);
    }
    const created = await this.app.vault.createBinary(target, res.arrayBuffer);
    return `[[${created.name}]]`;
  }

  /** What the Undo button would undo, or null. */
  undoLabel(): string | null {
    const s = this.undo.peek();
    return s ? stepLabel(s) : null;
  }

  /** Undoes the last step; a note edited by hand since is left as it is. */
  async undoLast(): Promise<{ label: string; done: number; skipped: string[] } | null> {
    const step = this.undo.pop();
    if (!step) return null;
    const skipped: string[] = [];
    let done = 0;
    for (const e of [...step.entries].reverse()) {
      const f = this.app.vault.getAbstractFileByPath(e.path);
      const current = f instanceof TFile ? await this.app.vault.read(f) : null;
      const act = undoAction(e, current);
      if (act.kind === "skip" || !(f instanceof TFile)) {
        skipped.push(`${e.path.split("/").pop()!.replace(/\.md$/, "")} (${act.kind === "skip" ? act.why : "it's gone"})`);
        continue;
      }
      this.written.delete(e.path);
      done++;
      if (act.kind === "trash") {
        await this.app.fileManager.trashFile(f);
        continue;
      }
      if (act.text !== current) await this.app.vault.modify(f, act.text);
      if (act.renameTo && !this.app.vault.getAbstractFileByPath(act.renameTo)) await this.app.fileManager.renameFile(f, act.renameTo);
    }
    this.notify();
    return { label: stepLabel(step), done, skipped };
  }
}
