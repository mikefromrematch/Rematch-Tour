# Setlist builder: design

Date: 2026-12-11. Status: approved and built (see docs/superpowers/plans/2026-12-11-setlist-builder.md). Print size ended up as floor(580/n) pt, 16–60, so 30 songs fit one page.

## Why

Rematch's set changes from show to show, and often on the day. Today there's nowhere in the app to build the set: it lives in someone's notes app or on a hand-written sheet. The goal is a setlist you can build, tweak and print on the fly, right on the show's day page, by tapping songs from a saved band catalog instead of typing them every night.

## Goals

- Each show day has its own setlist, saved with that day and synced to everyone on the tour like the rest of the day.
- Building a set is quick on a phone: tap a song to add it, reorder, remove, mark where the encore starts.
- A band song catalog on its own page (`#/songs`, "Songs" in the top nav): add, rename and remove songs. Everyone on your tours sees the same catalog.
- Print the setlist on the fly: one page, big, black on white, readable on a stage floor.

## Non-goals

- Song lengths and set-time math. The band knows what fits (Mike's call).
- Keys, tempos, notes per song, lyrics or charts.
- Song stats ("most played") and reusing a past setlist as a template. Possible later.
- The advance dashboard: a separate project, brainstormed after this one.

## Anti-goals

- Fiddly on a phone backstage: small targets, drag-only reordering, or several taps to add one song.
- A setlist that's lost or overwritten by a sync while someone's editing it.
- A catalog that has to be set up before the setlist works: typing a new song into a setlist must always work.

## Approaches considered

- **A. A saved band catalog in its own Firestore collection, shared like Band Docs (picked).** Songs can be added, renamed and removed directly, and every show day shows the same buttons. Needs a small rules addition published in the console.
- **B. Catalog built from past setlists.** No new storage or rules, but songs only appear after being played once, and the list can't be tidied.
- **C. Catalog stored inside each tour.** Rejected: every new tour would start with no songs.

Mike picked A, with the catalog on its own page.

## What Mike decided

- The setlist is part of **Today**: each show's day page has a Setlist card, and the Today tab already jumps to that day.
- Each show has its own setlist.
- Songs are stored, and you tap them to add them.
- No song lengths.
- The catalog gets its own page.

## Design

### Setlist card (day page, show days only)

Placed right after the Set Times card. Hidden on off/travel days, like Set Times.

```
SETLIST                         7 songs   Print
 1  Opener Song          ↑ ↓ ×
 2  Second Song          ↑ ↓ ×
 ── encore ──                   ×
 3  Big Closer           ↑ ↓ ×
[ + type a song…      ]  + Encore
[ search songs… ]
[Opener Song] [Second Song] [Big Closer]
[Slow One] [New Single] [Cover Song]    Edit songs →
```

- **Add:** tap a catalog button; the song goes to the end of the set. Songs already in the set are dimmed but still tappable (a song can be added twice).
- **Type:** the "type a song" box adds on Enter. If the name isn't in the catalog (case-insensitive match), it's also added to the catalog when signed in. Signed out, it's added to the set only.
- **Reorder:** ↑ / ↓ buttons, big enough for thumbs. The encore divider moves with ↑/↓ like a song.
- **Remove:** × removes immediately, with an Undo toast (the app's toast).
- **Encore:** "+ Encore" adds one divider at the end; the button hides while a divider exists. × removes it.
- **Search:** filters the catalog buttons; shown once the catalog has more than about 12 songs.
- **Count:** the card header shows the song count (dividers not counted).
- **Edit songs →** links to `#/songs`.
- **Copy from another show** (small link under the list): pick a show day on this tour that has a setlist, and its list replaces this one after a confirm. My call, because building the same set from scratch every night is the slow part; cut it if you'd rather not have it.

### Day data

New day field in `blankDay()` / `normalizeDay()`:

```
setlist: [{ id, title }]        // a song
         [{ id, encore: true }]  // the encore divider
```

The setlist stores the song's **title as text**, not a link to the catalog song. So renaming or removing a catalog song never changes setlists already built, and a setlist works signed out or with songs that aren't in the catalog. Day sync, offline storage and live-share overlay need nothing new beyond the field.

Live share links: `Share.payload` strips `setlist`, like the checklist (my call: links go to venues and crew, and a setlist can change until doors). Easy to make it an opt-in later.

### Songs page (`#/songs`)

New nav link "Songs" between Docs and Tours. Signed out, it says to sign in, like Docs.

```
SONGS                                  24 songs
[ + add a song…                 ]
[ search… ]
Big Closer                       Rename  ×
Cover Song                       Rename  ×
...
```

- Sorted A–Z. Add with the box (duplicates by case-insensitive name are refused with a short message). Rename in place. × removes after a confirm; setlists keep their text.
- Hidden in the live-link viewer, like Docs.

### Catalog storage (Firestore)

Collection `bandSongs/{songId}`, one document per song, modeled on `bandDocs`:

```
{ title, ownerUid, memberUids, createdAt, updatedAt }
```

- `memberUids` = the person who added it plus everyone on their tours. The adder's device keeps it current, reusing the Docs approach (`bandUids()` / `syncMembers()`); share that helper instead of copying it.
- The app listens with `where('memberUids', 'array-contains', uid)`, with the persistent cache, so the catalog shows offline after the first load.

Rules (published by hand in the console before the code is pushed):

- get/list: a signed-in user in `memberUids`, or admin.
- create: signed in, `ownerUid == uid`, owner in `memberUids`, `title` a string 1–120 chars, keys limited to the fields above, `memberUids` ≤ 300.
- update: anyone in `memberUids` may change `title` and `updatedAt`; the owner (or admin) may also change `memberUids`; `ownerUid` never changes.
- delete: anyone in `memberUids` (my call: it's a song name, not a document, and the band shares one list). Admin too.
- Keep `firestore.rules` and the console in sync; add the collection to the header comment and CLAUDE.md.

### Printed setlist

"Print" on the card opens `#/setlist/<dayId>` in print mode (same pattern as `#/print/<dayId>`), with a toolbar (Print, Back) hidden when printing.

- One page, black on white, Oswald, song titles as large as fit: the font size steps down with the song count so the whole set fits one page (about 60pt for a short set down to about 28pt for 25+ songs).
- Header line: date and venue/city, small. Songs numbered. The encore divider prints as a rule with "ENCORE".
- Print styles go in `css/print.css`.

### Files touched

- `js/store.js`: `setlist` field.
- `js/songs.js` (new): catalog listener, add/rename/remove, songs page. Add to `index.html` and `sw.js` SHELL.
- `js/docs.js`: lift `bandUids()` into a shared spot both use.
- `js/views.js`: Setlist card, setlist print view.
- `js/app.js`: routes `songs` and `setlist`, card actions, viewer exclusions.
- `js/share.js`: strip `setlist`.
- `css/app.css`, `css/print.css`, `index.html` (nav link), `firestore.rules`, `sw.js` (bump CACHE), `CLAUDE.md`, `README.md`.

### Testing

- Rules: emulator tests for `bandSongs` (member read, outsider denied, create shape, member rename, owner-only memberUids change, delete).
- Browser (emulators + Playwright, as done for Band Docs): add from catalog, type a new song (lands in catalog), reorder, encore, remove + undo, copy from another show, two users on one tour see the same catalog and the same setlist, offline reload keeps both, signed-out typing works.
- Phone layout at 390px; print to PDF with 8 and 30 songs to check it stays one page.

## Left to the builder

- Exact styling of buttons and the dimmed state, within the existing dark UI.
- How the encore divider renders on screen.
- The font-size steps for print, as long as any set up to ~30 songs fits one page.
