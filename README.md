# Brewin Library

Track the books you read in Obsidian, on a bookshelf. Each book is a plain note, so you can read and
edit it by hand, in Bases and in Dataview.

---

## At a glance

- [**A bookshelf**](#the-bookshelf): spines or covers on wooden shelves, grouped how you like.
- [**What you're reading**](#logging-your-reading), first, with a **Log** button.
- [**Your own statuses**](#statuses), from *want to get* to *finished*.
- **Ratings and reviews:** half stars and a few lines.
- [**Stats**](#stats): a yearly goal, books and pages by month, genres and authors.
- **Lending:** who has what, and for how long.
- [**Look-up**](#look-up): add a book by title, author or ISBN from Open Library.
- [**E-reader**](#e-reader): bring in what KOReader knows.
- [**Brewin Inventory and Brewin Habits**](#brewin-inventory-and-brewin-habits): paper books among your
  things, and reading that ticks a habit.
- **Undo** for every change the plugin makes, in the ⋯ at the top.

## Installing

Install it from this repository with [BRAT](https://github.com/TfTHacker/obsidian42-brat). Or copy
`main.js`, `manifest.json` and `styles.css` from the latest release into
`<vault>/.obsidian/plugins/brewin-library/`, then enable **Brewin Library** under *Settings → Community
plugins*.

## Getting started

1. Open it from the library icon in the ribbon.
2. If you already keep book notes, point *Settings → Where the books are* at their folder.
3. Run **Add a book** and search for one by title.
4. Press **Log** when you've read some of it.

---

## Features in more detail

Each section says what the feature is for. Open **More** for the details.

### The bookshelf

Books stand as spines or face-out as covers. Tap one to pull it off the shelf.
The button beside the search box changes how they stand, what each shelf is for and the order.

<details><summary>More</summary>

- Spines are thicker for more pages, and each title keeps its own colour.
- Shelves by status, place, genre, author or the year you read them.
- Order by author, title, most recent or rating.
- **Select books**, in the ⋯ at the top, picks several books to set their place or status, or add a genre, in one undo step. Books
  marked finished this way get no date.

</details>

### Logging your reading

The books on the go sit at the top. **Log** takes the page you're on or a percent, with +10, +25 and
+50 buttons and *Finished it*.

<details><summary>More</summary>

Finishing a book records the date and the year, and adds one to its times read. The first log of a
part-read book notes where it already was, so those pages don't count as read today.

A book on Reading with nothing logged for four weeks is asked about: *Still reading?* Keep it, put it
back, or stop. Set the number of weeks, or 0 to never ask, in the settings.

</details>

### Statuses

Reading, To Read, To Purchase, Read and Abandoned to start with. Rename them or add your own.

<details><summary>More</summary>

Each status has a meaning, and the meaning decides what happens:

- Logging a page moves a book to the first *reading now* status.
- Finishing it moves it to the first *finished* one.
- *Got it* moves a *want to get* book to *waiting to be read*, with today as its bought date.
- A status that isn't in your list reads as *waiting to be read*.

</details>

### Stats

A yearly goal and how it's going, books finished and pages logged per month, genres, authors, average
rating and days to finish. You can set next year's goal ahead of time, and **Rate your books** goes
through the finished books that have no rating.

### Look-up

Find a book on Open Library, or fill in the page counts, ISBNs, years and covers your books lack.

<details><summary>More</summary>

- *Fill in missing book details* goes one at a time, or does the clear matches by itself.
- Covers can be saved into the vault, so they show offline. **Save web covers** downloads the ones that
  are still web addresses; undo puts the addresses back (the pictures stay).

</details>

### E-reader

On a computer, **Update from e-reader** reads an export of your KOReader history and shows what it
would change, book by book, before writing anything.

<details><summary>More</summary>

- Books are matched by title, and by an author in common when both name one.
- Reading more than 60 days old fills in the days read, but doesn't move a book to Reading.
- Books that aren't in the Library can be added as e-books (as read, if read to the end), or marked
  *Not a book* and not shown again on that device.
- A book read to 99% or more with no finished mark is offered as finished, unticked.
- When the export is newer than your last update, the Library says so and offers **Update**.
- The file's path is kept on each device, not in the synced settings.

The export is a JSON file that any script can write:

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

`status` is `reading`, `complete` or `abandoned`. Percentages are 0–100. `days` holds how far through
you were at the end of each day.

</details>

### Brewin Inventory and Brewin Habits

It works on its own, and does more alongside its sibling plugins.

<details><summary>More</summary>

**[Brewin Inventory](https://github.com/lepusgriseo/brewin-inventory)** (1.3.0 or later) can show the
paper books you own among your things. Both plugins use the same property names, so either can edit
them.

1. In Brewin Library, *Settings → Brewin Inventory*: set the tag prefix to Inventory's (usually
   `Inventory`) and press **Tag books**. Paper books you own get `#Inventory/Books`. Wished-for, sold
   and e-books don't. The tag follows each book from then on.
2. In Brewin Inventory, *Settings → Where the items are → Also read these folders*: add the books
   folder.

**[Brewin Habits](https://github.com/lepusgriseo/brewin-habits):** logging reading can tick a habit for
the day.

</details>

---

## Settings

Where the books are · Statuses · Reading goal · Look-up and covers · Still reading? · Lending · E-reader · Brewin
Inventory · Brewin Habits

---

## Reference

### A book's properties

A note in the books folder is a book if it has the book tag (`#Book` by default), or an `author` and a
`status`.

<details><summary>More</summary>

| Property | Holds |
| --- | --- |
| `author` | one or more names, plain or as `[[links]]` |
| `title` | optional; otherwise taken from the note's name |
| `status` | one of your statuses |
| `cover` | a web address or an `[[image]]` in the vault |
| `genre` | a list |
| `physical`, `digital` | `true` / `false`: a paper copy, an e-book |
| `pages`, `isbn`, `published` | from the book or Open Library |
| `page`, `progress` | the page you're on, or percent through when the page count isn't known |
| `log` | days read: `2026-12-09: 120` (a page) or `2026-12-09: "45%"` |
| `started`, `finished` | dates |
| `read`, `years read` | times read, and in which years |
| `rating`, `review` | 0.5–5 stars; a few lines |
| `bought date`, `bought price`, `place` | `place` is a path (`Lounge/Bookcase/Top`) or `[[Another item]]` it's inside |
| `lent to`, `lent date` | who has it, and since when |

- Sub-tags such as `#Book/Signed` count. The folder's own note (`Books/Books.md`) and anything named
  *Template* don't.
- New notes are named `Title - Author`. Empty properties are never added to a note you already have.

</details>

### Commands

Open the Library · Add a book · Log reading · Show this book on the shelf · Fill in missing book
details · Rate your books · Save web covers into the vault · Update from e-reader (KOReader), on a
computer · Undo the last change

### For your own notes

A `brewin-library` code block in any note shows what you're reading, with Log, and this year's count.

<details><summary>More</summary>

For scripts, `app.plugins.plugins["brewin-library"].api`:

| Call | Gives |
| --- | --- |
| `range(from, to)` | books started and finished, pages logged, days read, what's being read now |
| `year(year)` | the summary behind the Stats tab |
| `reading()`, `books()` | the books on the go, every book |
| `open(path)`, `isBook(path)` | open a book's card, check a note |

</details>

### Network use

Only for look-up and covers. The words or ISBN you search go to
[Open Library](https://openlibrary.org), and covers come from `covers.openlibrary.org`. Covers set as web
addresses load from those addresses, and *Save web covers* downloads them from there when you ask. Turn look-up off in the settings to stop the searches. No
accounts, no telemetry.

### Vault access

It reads only the books folder, and writes only book notes and covers. The e-reader file is read only
when you ask, from the path you give.

### Building

```bash
npm install
npm test
npm run build
```

MIT licensed.
