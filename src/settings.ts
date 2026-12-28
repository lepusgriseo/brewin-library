import { App, Notice, Platform, PluginSettingTab, SettingDefinition, SettingDefinitionItem, SettingDefinitionPage } from "obsidian";
import { CoversModal } from "./coversModal";
import { Defs, group, grouped, note, settingRow } from "./settingDefs";
import { DEFAULT_STATUSES, ROLES, ROLE_LABEL, Role, StatusDef, cleanStatuses } from "./statuses";
import type BrewinLibraryPlugin from "./main";

export type Look = "spines" | "covers";

export interface LibrarySettings {
  /** Where the book notes live (and its subfolders). */
  folder: string;
  /** The tag that marks a book. */
  bookTag: string;
  /** Where downloaded covers are saved; empty: Obsidian's attachment setting decides. */
  coverFolder: string;
  statuses: StatusDef[];
  /** Write authors as [[links]], as people notes. */
  linkAuthors: boolean;
  currency: string;
  /** Books to finish this year, by year. */
  goals: Record<string, number>;
  /** Brewin Inventory pairing: tag the paper books you own with `<prefix>/<category>`. Empty prefix: off. */
  inventoryPrefix: string;
  inventoryCategory: string;
  /** Look books up on Open Library when adding and filling in. */
  lookupOn: boolean;
  /** Save a looked-up cover into the vault, so it shows offline. */
  saveCovers: boolean;
  /** The Brewin Habits habit ticked when you log reading (by its name); empty: none. */
  habit: string;
  /** Lending: Lend and Got it back, and the Lent out shelf. */
  lendingOn: boolean;
  /** Weeks without a log before a book on Reading is asked about; 0: never. */
  stuckWeeks: number;
}

export const DEFAULT_SETTINGS: LibrarySettings = {
  folder: "Books",
  bookTag: "Book",
  coverFolder: "",
  statuses: DEFAULT_STATUSES,
  linkAuthors: true,
  currency: "£",
  goals: {},
  inventoryPrefix: "",
  inventoryCategory: "Books",
  lookupOn: true,
  saveCovers: true,
  habit: "Reading",
  lendingOn: true,
  stuckWeeks: 4,
};

/** Per-device choices kept in Obsidian's local storage, not in the synced settings. */
export const LOCAL = {
  look: "brewin-library-look",
  group: "brewin-library-group",
  sort: "brewin-library-sort",
  readerFile: "brewin-library-reader-file",
  notBooks: "brewin-library-not-books",
  readerApplied: "brewin-library-reader-applied",
  kept: "brewin-library-kept",
};

export function cleanSettings(raw: unknown): LibrarySettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof LibrarySettings, unknown>>;
  const str = (v: unknown, d: string) => (typeof v === "string" && v.trim() ? v.trim() : d);
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const D = DEFAULT_SETTINGS;
  const goals: Record<string, number> = {};
  if (r.goals && typeof r.goals === "object") {
    for (const [y, n] of Object.entries(r.goals as Record<string, unknown>)) {
      const v = typeof n === "number" ? Math.round(n) : Number(n);
      if (/^\d{4}$/.test(y) && Number.isFinite(v) && v > 0) goals[y] = Math.min(1000, v);
    }
  }
  return {
    folder: str(r.folder, D.folder),
    bookTag: str(r.bookTag, D.bookTag).replace(/^#/, ""),
    coverFolder: typeof r.coverFolder === "string" ? r.coverFolder.trim() : "",
    statuses: cleanStatuses(r.statuses ?? D.statuses),
    linkAuthors: bool(r.linkAuthors, D.linkAuthors),
    currency: typeof r.currency === "string" ? r.currency : D.currency,
    goals,
    inventoryPrefix: typeof r.inventoryPrefix === "string" ? r.inventoryPrefix.trim().replace(/^#/, "") : "",
    inventoryCategory: str(r.inventoryCategory, D.inventoryCategory),
    lookupOn: bool(r.lookupOn, D.lookupOn),
    saveCovers: bool(r.saveCovers, D.saveCovers),
    habit: typeof r.habit === "string" ? r.habit.trim() : D.habit,
    lendingOn: bool(r.lendingOn, D.lendingOn),
    stuckWeeks: typeof r.stuckWeeks === "number" && Number.isFinite(r.stuckWeeks) ? Math.max(0, Math.min(52, Math.round(r.stuckWeeks))) : D.stuckWeeks,
  };
}

export class LibrarySettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: BrewinLibraryPlugin) {
    super(app, plugin);
  }

  private async save(rerender = false): Promise<void> {
    await this.plugin.saveSettings();
    if (rerender) this.update();
  }

  private text(name: string, desc: string | undefined, get: () => string, set: (v: string) => void, placeholder = ""): SettingDefinition {
    return settingRow(name, desc, (row) =>
      row.addText((t) =>
        t.setPlaceholder(placeholder).setValue(get()).onChange(async (v) => {
          set(v);
          await this.save();
        }),
      ),
    );
  }

  private toggle(name: string, desc: string, get: () => boolean, set: (v: boolean) => void, rerender = false): SettingDefinition {
    return settingRow(name, desc, (row) =>
      row.addToggle((t) =>
        t.setValue(get()).onChange(async (v) => {
          set(v);
          await this.save(rerender);
        }),
      ),
    );
  }

  /** One status per row: its name, what it means, and up/down/remove. */
  private statusRows(): Defs {
    const s = this.plugin.settings;
    const rows: Defs = s.statuses.map((st, i) =>
      settingRow(st.name, ROLE_LABEL[st.role], (row) => {
        row.addText((t) =>
          t.setValue(st.name).onChange(async (v) => {
            const name = v.trim();
            if (!name || s.statuses.some((x, j) => j !== i && x.name.toLowerCase() === name.toLowerCase())) return;
            st.name = name;
            await this.save();
          }),
        );
        row.addDropdown((d) => {
          for (const r of ROLES) d.addOption(r, ROLE_LABEL[r]);
          d.setValue(st.role).onChange(async (v) => {
            const before = st.role;
            st.role = v as Role;
            // Every role needs at least one status, or the plugin has nowhere to put a book.
            if (!s.statuses.some((x) => x.role === before)) {
              st.role = before;
              d.setValue(before);
              new Notice(`At least one status must mean "${ROLE_LABEL[before]}".`);
              return;
            }
            await this.save(true);
          });
        });
        row.addExtraButton((b) =>
          b.setIcon("arrow-up").setTooltip("Move up").setDisabled(i === 0).onClick(async () => {
            [s.statuses[i - 1], s.statuses[i]] = [s.statuses[i], s.statuses[i - 1]];
            await this.save(true);
          }),
        );
        row.addExtraButton((b) =>
          b.setIcon("trash").setTooltip("Remove").onClick(async () => {
            if (s.statuses.filter((x) => x.role === st.role).length < 2) {
              new Notice(`This is the only status meaning "${ROLE_LABEL[st.role]}". Add another first.`);
              return;
            }
            s.statuses.splice(i, 1);
            await this.save(true);
          }),
        );
      }),
    );
    rows.push(
      settingRow("Add a status", "A new status; pick what it means, then rename it.", (row) =>
        row.addButton((b) =>
          b.setButtonText("Add").onClick(async () => {
            let name = "New status";
            for (let n = 2; s.statuses.some((x) => x.name.toLowerCase() === name.toLowerCase()); n++) name = `New status ${n}`;
            s.statuses.push({ name, role: "unread" });
            await this.save(true);
          }),
        ),
      ),
    );
    return rows;
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const s = this.plugin.settings;
    const page = (name: string, desc: string, items: Defs, displayValue?: () => string): SettingDefinitionPage => ({
      type: "page",
      name,
      desc,
      ...(displayValue ? { displayValue } : {}),
      items: grouped(items),
    });
    const year = String(new Date().getFullYear());
    const goalRow = (y: string, desc: string): SettingDefinition =>
      settingRow(`Goal for ${y}`, desc, (row) =>
        row.addText((t) => {
          t.inputEl.setAttr("inputmode", "numeric");
          t.setPlaceholder("0").setValue(s.goals[y] ? String(s.goals[y]) : "").onChange(async (v) => {
            const n = Math.round(Number(v));
            if (Number.isFinite(n) && n > 0) s.goals[y] = Math.min(1000, n);
            else delete s.goals[y];
            await this.save();
          });
        }),
      );

    const general = [
      page("📁 Where the books are", "The folder and tag that make a note a book.", [
        note("Each book is a note. The plugin reads its properties and writes them back when you change something here; nothing is kept anywhere else."),
        this.text("Books folder", "Where the book notes live, subfolders included. A note there is a book if it has the tag below, or an author and a status.", () => s.folder, (v) => (s.folder = v.trim() || DEFAULT_SETTINGS.folder), "Books"),
        this.text("Book tag", "The tag a new book note gets, and that marks a book.", () => s.bookTag, (v) => (s.bookTag = v.trim().replace(/^#/, "") || DEFAULT_SETTINGS.bookTag), "Book"),
        this.toggle("Authors as links", "Write authors as [[links]], so each author can have a note.", () => s.linkAuthors, (v) => (s.linkAuthors = v)),
        this.text("Currency symbol", "Put in front of prices.", () => s.currency, (v) => (s.currency = v), "£"),
      ], () => s.folder),
      page("🔖 Statuses", "The words in a book's status, and what each means.", [
        note("Rename them to the words you use. What each one means decides what happens: finishing a book moves it to the first Finished status, logging a page to the first Reading now status. A status written in a note that isn't listed here is treated as waiting to be read."),
        ...this.statusRows(),
      ], () => String(s.statuses.length)),
      page("🎯 Reading goal", "Books to finish this year.", [
        goalRow(year, "How many books you want to finish this year. 0: no goal."),
        ...(new Date().getMonth() === 11 ? [goalRow(String(Number(year) + 1), "Next year's, ready for January. 0: no goal.")] : []),
      ], () => (s.goals[year] ? String(s.goals[year]) : "None")),
    ];

    const features = [
      page("🔎 Look-up and covers", "Details and covers from Open Library.", [
        note("Open Library (openlibrary.org) is a free public catalogue. Only what you type (a title, an author or an ISBN) is sent, and only when you search."),
        this.toggle("Look books up", "Search Open Library when adding a book or filling in missing details.", () => s.lookupOn, (v) => (s.lookupOn = v), true),
        { ...this.toggle("Save covers in the vault", "Download a looked-up cover into the vault, so it shows offline. Off: the cover stays a web address.", () => s.saveCovers, (v) => (s.saveCovers = v), true), visible: () => s.lookupOn },
        { ...this.text("Cover folder", "Where saved covers go. Empty: where Obsidian puts attachments.", () => s.coverFolder, (v) => (s.coverFolder = v.trim()), "Books/Covers"), visible: () => s.lookupOn && s.saveCovers },
        settingRow("Save web covers", "Download every cover that is still a web address into the vault, so it shows offline.", (row) =>
          row.addButton((b) => b.setButtonText("Save covers").onClick(() => new CoversModal(this.app, this.plugin).open())),
        ),
      ], () => (s.lookupOn ? "On" : "Off")),
      page("📦 Brewin Inventory", "Your paper books among the things you own.", [
        note("The books already use Inventory's property names (bought date, bought price, place, lent to, lent date). With a tag prefix here, every paper book you own also gets an Inventory tag, so it shows in Brewin Inventory. Add the books folder to Inventory's folders for it to find them. Without Inventory installed, nothing else changes."),
        this.text("Inventory tag prefix", "Brewin Inventory's item tag (usually Inventory). Empty: books aren't tagged.", () => s.inventoryPrefix, (v) => (s.inventoryPrefix = v.trim().replace(/^#/, "")), "Inventory"),
        { ...this.text("Category", "The category your books go under there.", () => s.inventoryCategory, (v) => (s.inventoryCategory = v.trim() || "Books"), "Books"), visible: () => !!s.inventoryPrefix },
        settingRow("Tag the books now", "Adds the tag to every paper book you own and takes it off the rest. Only the tags change.", (row) =>
          row.addButton((b) =>
            b.setButtonText("Tag books").onClick(async () => {
              const n = await this.plugin.store.syncInventoryTags();
              new Notice(n ? `Updated the tags on ${n} book${n === 1 ? "" : "s"}.` : "Every book's tags were already right.");
            }),
          ),
        ),
      ], () => s.inventoryPrefix || "Off"),
      page("🔥 Brewin Habits", "Tick a reading habit when you log reading.", [
        this.text("Habit to tick", "The name of a Brewin Habits habit. Logging a page or finishing a book ticks it for today. Empty: none.", () => s.habit, (v) => (s.habit = v.trim()), "Reading"),
      ], () => s.habit || "Off"),
      ...(Platform.isDesktopApp
        ? [
            page("📖 E-reader", "Reading done in KOReader, from an export file.", [
                note("The kosync script writes what KOReader knows (how far, when, finished, rating, days read) to a JSON file. Point this at it, then use Update from e-reader. This is kept on this device only."),
                settingRow("Export file", "The full path of the JSON file.", (row) =>
                  row.addText((t) =>
                    t.setPlaceholder("/home/you/.cache/kosync/reading.json").setValue(this.plugin.readerFile()).onChange((v) => this.plugin.setReaderFile(v.trim())),
                  ),
                ),
              ], () => (this.plugin.readerFile() ? "Set" : "Not set")),
          ]
        : []),
      page("❓ Still reading?", "Ask about books left on Reading.", [
        settingRow("Weeks without a log", "A book on Reading with nothing logged for this long is asked about on its card: keep it, back to the unread shelf, or stopped. 0: never ask.", (row) =>
          row.addText((t) => {
            t.inputEl.setAttr("inputmode", "numeric");
            t.setValue(String(s.stuckWeeks)).onChange(async (v) => {
              const n = Math.round(Number(v));
              if (!v.trim() || !Number.isFinite(n) || n < 0) return;
              s.stuckWeeks = Math.min(52, n);
              await this.save();
            });
          }),
        ),
      ], () => (s.stuckWeeks ? `${s.stuckWeeks} weeks` : "Off")),
      page("🤝 Lending", "Lent to whom and since when.", [
        this.toggle("Lending", "Lend and Got it back on each book, and the Lent out shelf. Off, the properties stay in the notes.", () => s.lendingOn, (v) => (s.lendingOn = v), true),
      ], () => (s.lendingOn ? "On" : "Off")),
    ];
    return [group("General", general), group("Features", features)];
  }
}
