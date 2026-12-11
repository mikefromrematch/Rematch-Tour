# Setlist Builder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Setlist card on each show day (tap songs from a shared band catalog, reorder, encore, print one big page) and a Songs page to manage the catalog.

**Architecture:** Setlists are a new day field (`setlist`), so they ride the existing day sync. Pure list operations live in a new `js/setlist.js` (unit-tested in Node). The catalog is a new Firestore collection `bandSongs`, one doc per song, readable by `memberUids` exactly like `bandDocs`; `js/songs.js` owns its listener, writes and the `#/songs` page.

**Tech Stack:** Plain classic `<script>` globals, no build step; Firebase JS SDK 12.6.0 via `Cloud.f`; Firebase emulators + `@firebase/rules-unit-testing` for rules; Playwright (Python venv) for browser tests.

**Spec:** `docs/superpowers/specs/2026-12-11-setlist-builder-design.md`

## Global Constraints

- No build step, no npm for the web app; new files are classic scripts added to `index.html` (before `app.js`) and to `SHELL` in `sw.js`; bump `CACHE` in `sw.js`.
- Escape everything rendered with `U.esc` / `e()`.
- Setlist items store the song **title as text**: `{ id, title }` or `{ id, encore: true }`. Never a catalog id.
- Song titles: string, 1–120 characters, trimmed. Duplicate check is case-insensitive.
- `bandSongs/{id}` fields exactly: `title, ownerUid, memberUids, createdAt, updatedAt`; `memberUids` ≤ 300 and contains `ownerUid`.
- Rules are published by hand in the Firebase console (project `rematch-tour-d8c2a`, owner account in `/u/1/`) **before** pushing code that writes `bandSongs`. Keep `firestore.rules` identical to the console.
- `Share.payload` strips `setlist`. `#/songs` and `#/setlist/<id>` are hidden in the live-link viewer.
- Setlist card only on show days, placed right after Set Times. Search box appears when the catalog has more than 12 songs.
- Print: one page, black on white, Oswald, numbered, encore as a rule with "ENCORE"; font steps from ~60pt (short set) to ~28pt (25+ songs); any set up to 30 songs fits one Letter page.
- Tests live in the scratchpad (`/private/tmp/claude-501/s/434427337627/scratchpad`), never in the repo, and never touch production Firebase or real accounts.
- Commits: `git -c user.name=mikefromrematch -c user.email=miketfn@gmail.com commit`, message ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Don't push until Task 7.

## Review Focus

1. **Sync while editing:** another device's setlist change arrives while you're mid-reorder; the card must re-render through `cloudRerender` without losing focus in the type box (test in Task 7: B edits, A's typed text survives).
2. **Signed out / Cloud off:** the card still works (type to add, reorder, print) with no catalog and no errors in the console (test in Task 5).
3. **Odd titles:** `<b>`, quotes, emoji and 120-char titles render escaped on the card, Songs page and print (tests in Tasks 3, 5, 6).
4. **Duplicates and whitespace:** "  big closer " typed when "Big Closer" exists adds "Big Closer" to the set and creates no new catalog song (test in Task 3 and 5).
5. **Catalog delete/rename after use:** a setlist keeps its old text when the catalog song is renamed or removed (test in Task 7).

---

### Task 1: `bandSongs` rules

**Files:**
- Modify: `firestore.rules` (header comment; new `match /bandSongs/{songId}` block after `publicDocs`)
- Test: `scratchpad/fb/songs.rules.test.mjs` (same harness style as `fb/rules.test.mjs`: contexts a, b, c, anon, none, admin, fakeAdmin)

**Interfaces:**
- Produces: the rules contract Task 3 writes against: create `{title, ownerUid: me, memberUids: [me, …], createdAt, updatedAt}`; member updates only `title`, `updatedAt`; owner/admin may also update `memberUids`; any member or admin deletes.

- [ ] **Step 1: Write the failing tests.** `S = (db, id) => doc(db, 'bandSongs', id)`, `song = (o) => ({ title: 'Big Closer', ownerUid: 'A', memberUids: ['A','B'], createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...o })`. Cases:
  - succeeds: A creates `s1`; B gets `s1`; B lists `where('memberUids','array-contains','B')`; B renames `s1` (`{title:'New', updatedAt}`); A sets memberUids `['A','B','C']`; admin gets and renames; B deletes `s2` (created by A); admin deletes `s3`.
  - fails: C gets `s1`; anon / none get `s1`; C lists by `'C'` sees nothing it shouldn't (query `array-contains 'A'` fails for C); C creates with `ownerUid:'A'`; create with `memberUids` not containing owner; create with `title:''`; title of 121 chars; extra key `x:1`; `memberUids` of 301; B changes `memberUids`; B changes `ownerUid`; B sets `title: 5`; fakeAdmin gets `s1`; C deletes `s1`.
- [ ] **Step 2: Run, expect the "succeeds" cases to FAIL** (catch-all denies). With emulators up (`cd scratchpad/fb && PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH npx firebase emulators:start --only auth,firestore --project rematch-tour-d8c2a` in the background): `node songs.rules.test.mjs /Users/michaelstranczek/CODE/Rematch-Tour/firestore.rules`.
- [ ] **Step 3: Add the rules block**, reusing `signedIn()` / `isAdmin()`; `validSong(d)` = `keys().hasOnly([...])`, title string 1–120, memberUids list ≤ 300 containing ownerUid.
- [ ] **Step 4: Run songs tests and the old `rules.test.mjs`; expect all pass** (old suite still 75/75).
- [ ] **Step 5: Commit** `firestore.rules` ("bandSongs rules").

### Task 2: `Setlist` list operations

**Files:**
- Create: `js/setlist.js` → `window.Setlist`
- Test: `scratchpad/setlist.test.mjs` (loads `js/util.js` then `js/setlist.js` into a `vm` context with `window = globalThis`, asserts with `node:assert`)

**Interfaces:**
- Consumes: `U.uid()` for ids.
- Produces (all mutate `list` in place and return what's stated):
  - `Setlist.clean(title: string) -> string` (trim, collapse spaces, cut to 120)
  - `Setlist.add(list, title) -> item | null` (null for empty after clean)
  - `Setlist.addEncore(list) -> item | null` (null if one exists)
  - `Setlist.hasEncore(list) -> boolean`
  - `Setlist.move(list, index, dir: -1|1) -> boolean` (false at the ends)
  - `Setlist.remove(list, id) -> { item, index } | null`
  - `Setlist.restore(list, { item, index }) -> void`
  - `Setlist.count(list) -> number` (songs only)
  - `Setlist.titles(list) -> Set<string>` (lowercased, for dimming)
  - `Setlist.copy(from) -> array` (new ids, same titles/encore)
  - `Setlist.printSize(n: number) -> number` (pt)

- [ ] **Step 1: Write failing tests:** `clean('  Big   Closer ') === 'Big Closer'`; `clean('x'.repeat(130)).length === 120`; `add(l,'  ')===null`; add twice same title → 2 items; `addEncore` second call null; `move(l,0,-1)===false`, `move(l,0,1)` swaps; `remove` then `restore` gives the original order; `count` ignores the divider; `titles` has `'big closer'`; `copy` ids all differ from source; `printSize(5)===60`, `printSize(30)===28`, `printSize` non-increasing for 1..40.
- [ ] **Step 2: Run** `node scratchpad/setlist.test.mjs`; expect FAIL (module missing).
- [ ] **Step 3: Implement `js/setlist.js`.** `printSize`: 60 up to 8 songs, then linear down to 28 at 25, floor 28 (tune in Task 6 so 30 fits).
- [ ] **Step 4: Run; expect PASS.**
- [ ] **Step 5: Commit** `js/setlist.js`.

### Task 3: Song catalog + Songs page

**Files:**
- Create: `js/songs.js` → `window.Songs`
- Modify: `js/cloud.js` (add `Cloud.bandUids()`), `js/docs.js` (use `Cloud.bandUids()`, delete its local copy), `index.html` (script tags for `setlist.js`, `songs.js` before `app.js`; nav link `<a href="#/songs" data-nav="songs">Songs</a>` between Docs and Tours), `js/app.js` (route `songs`; add `'songs'` to the viewer-excluded views and to the cloud rerender list; `window.addEventListener('songs', …)` rerenders when `ctx.view==='songs'`, and calls `rerenderSection('setlist')` when on a day), `css/app.css`.
- Test: `scratchpad/songs_test.py` (emulators + shims, `ui_test_lib.signed_in(..., path='#/songs')`)

**Interfaces:**
- Consumes: `Cloud.f.fs`, `Cloud.f.db`, `Cloud.user`, `Cloud.toursReady()`, `Cloud.friendly(err)`, `Setlist.clean`.
- Produces:
  - `Cloud.bandUids() -> string[]` (sorted; me + members of my own non-admin cloud tours; same logic as the old Docs helper)
  - `Songs.start()` / `Songs.stop()`; event `window` `'songs'` on any change
  - `Songs.list -> [{id, title, ownerUid, memberUids}]` sorted A–Z (`localeCompare`, case-insensitive)
  - `Songs.ready -> boolean` (signed in and first snapshot arrived)
  - `Songs.find(title) -> song | undefined` (case-insensitive on cleaned title)
  - `Songs.add(title) -> Promise<song|null>` (cleans; returns the existing song on a duplicate without writing; null when signed out)
  - `Songs.rename(id, title) -> Promise<void>` (rejects with message "That song is already in the list" on duplicate)
  - `Songs.remove(id) -> Promise<void>`
  - `Songs.page() -> string` (signed-out and Cloud-off states copy Docs' wording, with "Songs")
  - Member sync: same as Docs `syncMembers()` but for songs I own, on `'tours-synced'` / `'change'`.

- [ ] **Step 1: Write failing browser tests:** sign in as A (owner of tour band1 with member B), open `#/songs`: add "Big Closer" → row appears; add "  big closer " → message, still 1 row; add `<b>x</b>` → shows literally; rename to "Closer" → row text; × + confirm → gone; B signed in sees A's songs; C (not on the tour) sees none; nav shows "Songs"; signed out shows the sign-in card; no console errors.
- [ ] **Step 2: Run** `./pw/bin/python -I songs_test.py`; expect FAIL.
- [ ] **Step 3: Implement** `Cloud.bandUids`, refactor Docs to use it, then `js/songs.js` (listener mirrors `Docs.start`: `query(collection(db,'bandSongs'), where('memberUids','array-contains',uid))`), the page (add box, search box, rows with Rename / ×; Rename swaps the row to an input, Enter saves, Esc cancels; × uses `confirm()`), routes and nav.
- [ ] **Step 4: Run songs test and the Band Docs test (`ui_test.py`); expect both pass** (Docs regression after the `bandUids` move).
- [ ] **Step 5: Commit** ("Songs catalog page").

### Task 4: Day field and share stripping

**Files:**
- Modify: `js/store.js` (`blankDay`: `setlist: []`; `normalizeDay`: add `'setlist'` to the array keys), `js/share.js` (`delete x.setlist;` next to `delete x.checklist`)
- Test: add to `scratchpad/setlist.test.mjs`: load `store.js`, `share.js` in the vm with a stub `localStorage`

**Interfaces:**
- Produces: every day has `day.setlist` (array).

- [ ] **Step 1: Failing tests:** `Store.normalizeDay({date:'2026-12-12'}).setlist` deep-equals `[]`; normalizing `{setlist:'x'}` gives `[]`; `Share.payload(tour, settings, {})` day has no `setlist` key.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** the two edits (export `normalizeDay` from Store if it isn't already).
- [ ] **Step 4: Run; expect PASS.**
- [ ] **Step 5: Commit.**

### Task 5: Setlist card

**Files:**
- Modify: `js/views.js` (`setlistSection(day)`; `card('Setlist','setlist', …, header extra = "<n> songs" + Print link)` after Set Times for show days; add `setlist` to `Views.sections`), `js/app.js` (actions below; a `keydown` Enter handler on `[data-setlist-type]`; `input` handler on `[data-setlist-search]` that filters buttons in place without re-rendering), `css/app.css`.
- Test: `scratchpad/setlist_card_test.py` (signed out, plain `python3 -m http.server`, Firebase modules mocked as "off" like the Band Docs signed-out case) and a signed-in part using emulators.

**Interfaces:**
- Consumes: `Setlist.*`, `Songs.list`, `Songs.ready`, `Songs.add`, `Store.save(true)`, `rerenderSection('setlist')`, `U.toast`.
- Produces: `data-act` values `sl-add` (data-title), `sl-up` / `sl-down` (data-i), `sl-del` (data-id), `sl-encore`, `sl-undo`, `sl-copy` (opens a select of this tour's other show days with a non-empty setlist), `sl-copy-go` (data-day; `confirm()` when this setlist isn't empty, then `d.setlist = Setlist.copy(src.setlist)`).
- Undo: `sl-del` keeps the last removal in `ctx.slUndo = {dayId, removed}` and shows a toast with an Undo button; extend `U.toast(msg, action?)` with an optional `{label, act}` that renders a button `data-act`. Toast time 5s when it has an action.

- [ ] **Step 1: Failing tests** (signed out, a show day): card exists after Set Times and not on an off day; type "Opener" + Enter → row 1 "Opener", input cleared and still focused; add "Closer"; `+ Encore` → divider, button hidden; ↓ on row 1 swaps; × on "Opener" → gone, Undo → back in the same place; header shows "2 songs"; title `<b>x</b>` shows literally; reload → setlist persists; no catalog buttons and no console errors. Signed in (emulators, A with "Big Closer" in catalog): button "Big Closer" visible; tap → added and button gets the dimmed class; typing a new title creates the catalog song (it appears on `#/songs`); typing "  big closer " creates no catalog song; 13 songs → search box appears and filters; copy from another show replaces after confirm.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** the card and actions. Rows: number, title (text, not an input), ↑ ↓ × buttons at least 40px; "Edit songs →" link to `#/songs`. When typing a title, add to the set first, then `Songs.add(title)` in the background (ignore its failure, `console.warn`).
- [ ] **Step 4: Run; expect PASS. Screenshot at 390px wide** and check targets don't wrap or overflow.
- [ ] **Step 5: Commit** ("Setlist card").

### Task 6: Printed setlist

**Files:**
- Modify: `js/views.js` (`Views.setlistPrint(day) -> string`: toolbar `no-print` with ‹ Back to the day and Print `data-act="do-print"`; sheet with small header date + venue name/city, numbered songs, encore rule), `js/app.js` (route `setlist/<id>`: `print-mode` body class like `print`, viewer-excluded, unknown id → back to `/`), `css/print.css` (`.setlist-sheet`; song font from inline `style="font-size:${Setlist.printSize(n)}pt"`; `@page` margins 0.5in; no page break inside the list).
- Test: `scratchpad/setlist_print_test.py`

**Interfaces:**
- Consumes: `Setlist.printSize`, `Setlist.count`.

- [ ] **Step 1: Failing tests:** Print link on the card goes to `#/setlist/<id>`; `emulate_media('print')` + `page.pdf(format='Letter')` with 8 songs → 1 page and text contains "ENCORE"; with 30 songs (long 40-char titles) → 1 page; toolbar text absent from the PDF; `<b>x</b>` printed literally.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement**; tune `printSize` (and its unit test) until 30 long titles fit one page.
- [ ] **Step 4: Run print test and `setlist.test.mjs`; expect PASS. Look at the 8- and 30-song PDFs as images.**
- [ ] **Step 5: Commit** ("Print setlist").

### Task 7: Two-user check, docs, ship

**Files:**
- Modify: `sw.js` (bump `CACHE` to `rematch-tour-v15`; add `js/setlist.js`, `js/songs.js` to `SHELL`), `CLAUDE.md` (table rows for `setlist.js` / `songs.js`; `bandSongs` in the Firestore list), `README.md` (Setlist + Songs in the feature list), `docs/superpowers/specs/2026-12-11-setlist-builder-design.md` (Status: built).
- Test: `scratchpad/setlist_sync_test.py`

- [ ] **Step 1: Write the two-user test:** A and B on band1. A builds a setlist on a show day; B sees it within 10s; B reorders while A has text typed in the type box → A's card updates and the typed text survives; A renames the catalog song "Big Closer" → "Closer" and the setlist row still says "Big Closer"; A deletes a catalog song → setlist unchanged; offline (`context.set_offline(True)`) reload for A shows both catalog buttons and setlist.
- [ ] **Step 2: Run; fix anything that fails (systematic-debugging), then re-run Tasks 1–6 tests; all pass.**
- [ ] **Step 3: Docs + sw.js edits; commit** ("Setlist builder: sw v15, docs").
- [ ] **Step 4: Mike publishes the rules.** Show the `bandSongs` block, open the Firebase console (Firestore → Rules) in the built-in browser, help paste and publish; wait for his "published".
- [ ] **Step 5: Push to `main`** (with Mike's OK), confirm the Pages run succeeds, open https://tm.rematchtheband.com/#/songs signed in and check it loads with no console errors.
