# Brewin Library

Track the books you read in Obsidian, on a bookshelf. Each book is a plain note, so it stays readable and editable by hand, in Bases and in Dataview.

## At a glance

- **A bookshelf.** Books stand as spines (thicker for more pages, a steady colour from the title) or face-out as covers, on wooden shelves. Shelves by status, place, genre, author or the year you read them; order by author, title, most recent or rating. Tap a book to pull it off the shelf.
- **What you're reading, first.** The books on the go sit at the top with their progress and a **Log** button: the page you're on (or a percent), +10/+25/+50, Finished it.
- **The reading path.** Your own statuses (rename them, add more), each with a meaning: want to get, waiting to be read, reading now, finished, stopped reading. Finishing a book records the date, one more read and the year.
- **What you thought.** Half-star ratings and a few lines.
- **Stats.** A yearly goal with how it's going, books finished per month, pages logged per month, genres, authors, average rating, days to finish, and the whole library in numbers.
- **Lending.** Lend to someone, see who has what and for how long, Got it back.
- **Look-up.** Add a book by title, author or ISBN from Open Library; fill in missing page counts, ISBNs, years and covers, one at a time or the clear matches by themselves. Covers can be saved into the vault so they show offline.
- **E-reader.** On a computer, bring in what KOReader knows (started, how far, finished, rating, the days you read) from an export file.
- **Brewin Inventory.** Books use Inventory's property names, and paper books you own can carry Inventory's tag so they show among your things.
- **Brewin Habits.** Logging reading can tick a habit (Reading) for the day.
- **Undo** for every change the plugin makes.

<details>
<summary><strong>A book's properties</strong></summary>

The plugin reads the notes in the books folder (subfolders too). A note there is a book if it has the book tag (`#Book` by default, or a sub-tag such as `#Book/Signed`), or an `author` and a `status`. The folder's own note (`Books/Books.md`) and anything named *Template* are never books.

| Property | What it holds |
| --- | --- |
| `author` | One or more names, plain or as `[[links]]` |
| `title` | Optional; otherwise taken from the note's name (`Moby Dick - Herman Melville` → *Moby Dick*) |
| `status` | One of your statuses (settings) |
| `cover` | A web address or an `[[image]]` in the vault |
| `genre` | A list |
| `physical`, `digital` | `true` / `false`: a paper copy, an e-book |
| `pages`, `isbn`, `published` | From the book itself or Open Library |
| `page`, `progress` | The page you're on; percent through when the page count isn't known |
| `log` | Days read: `2026-12-09: 120` (a page) or `2026-12-09: "45%"` |
| `started`, `finished` | Dates |
| `read`, `years read` | How many times it's been read, and in which years |
| `rating`, `review` | 0.5–5 stars; a few lines |
| `bought date`, `bought price`, `place` | As in Brewin Inventory: `place` is a path (`Lounge/Bookcase/Top`) or `[[Another item]]` it's inside |
| `lent to`, `lent date` | As in Brewin Inventory |

New book notes are named `Title - Author` and get only the properties above that have a value, plus the empty ones every book has (`bought date`, `started`, `finished`, …). Empty properties are never added to an existing note.

</details>

<details>
<summary><strong>Statuses</strong></summary>

The defaults are Reading, To Read, To Purchase, Read and Abandoned. Rename them to your own words in **Settings → Statuses**, add more, and say what each one means. The meaning decides what happens: logging a page moves a book to the first *reading now* status, finishing it to the first *finished* one, and Got it moves a *want to get* book to *waiting to be read* with today as its bought date. A status in a note that isn't in the list reads as *waiting to be read*.

</details>

<details>
<summary><strong>With Brewin Inventory</strong></summary>

Both plugins use the same names for the same things (`bought date`, `bought price`, `place`, `lent to`, `lent date`), so either can edit them. To see your paper books in Inventory:

1. In Brewin Library, **Settings → Brewin Inventory**, set the tag prefix to Inventory's (usually `Inventory`) and press **Tag books**. Every paper book you own gets `#Inventory/Books` (the category is a setting); wished-for, sold and e-books don't. The tag follows each book from then on.
2. In Brewin Inventory, **Settings → Where the items are → Also read these folders**, add the books folder. There, only notes with Inventory's tag count.

A book's card in Inventory then has a **Library** button. Neither plugin needs the other.

</details>

<details>
<summary><strong>E-reader (KOReader)</strong></summary>

Desktop only, because the file lives outside the vault. **Update from e-reader** reads a JSON file and shows what it would change, book by book, before writing anything. Books are matched by title, and by an author in common when both say. Reading more than 60 days old fills in the days read but doesn't move a book onto the Reading shelf. Books on the reader that aren't in the Library can be added as e-books.

The file's shape (the `kosync` script writes it; any tool can):

```json
{
  "version": 1,
  "exported": "2026-12-09T08:00:00",
  "books": [
    {
      "title": "Moby Dick",
      "authors": ["Herman Melville"],
      "percent": 45,
      "status": "reading",
      "first_read": "2026-11-20",
      "last_read": "2026-12-08",
      "finished": null,
      "read_minutes": 300,
      "rating": null,
      "highlights": 3,
      "days": [{ "date": "2026-11-20", "percent": 10 }, { "date": "2026-12-08", "percent": 45 }]
    }
  ]
}
```

`status` is `reading`, `complete` or `abandoned`; percentages are 0–100; `days` holds how far through at the end of each day read. The file's path is kept on each device, not in the synced settings.

</details>

<details>
<summary><strong>In notes and reviews</strong></summary>

A `brewin-library` code block in any note shows what's being read (with Log), this year's count against the goal and a button into the Library.

For scripts, `app.plugins.plugins["brewin-library"].api`:

- `range(from, to)`: books finished and started in a range of days, pages logged, days read, what's being read now (for weekly and monthly reviews);
- `year(year)`: the year's summary behind the Stats tab;
- `reading()`, `books()`, `open(path)`, `isBook(path)`.

</details>

## Commands

Open the Library · Add a book · Log reading · Show this book on the shelf · Fill in missing book details · Update from e-reader (desktop) · Undo the last change.

## Network use

Only when you search, or fill in details: the words or ISBN you typed go to [Open Library](https://openlibrary.org) (`openlibrary.org/search.json`, `openlibrary.org/isbn/…`), and a chosen cover is fetched from `covers.openlibrary.org`. Covers already set as web addresses are shown from those addresses. Turn look-up off in **Settings → Look-up and covers** and nothing goes online.

## Vault access

The plugin reads only the books folder (and its subfolders), writes only book notes and covers (into the cover folder, or where Obsidian puts attachments), and reads the e-reader file only when you ask, from the path you give.

## Installing

Install it from this repository with [BRAT](https://github.com/TfTHacker/obsidian42-brat), or copy `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/brewin-library/`, then turn on **Brewin Library** under **Settings → Community plugins**. Point **Settings → Where the books are** at the folder your book notes are in.

## Building

```
npm install
npm test
npm run build
```
