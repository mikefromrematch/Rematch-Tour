# Venue Memory Implementation Plan

> Executed natively (superpowers:executing-plans), test-first, on branch `venue-memory`.

**Goal:** Show days at a venue the band has played before get a card with what happened last time and a one-tap way to reuse it.

**Architecture:** `js/venues.js` (`Venues`) is pure logic over day objects: matching, history, what can be brought in, bring-in, undo. `js/views.js` renders the card; `js/app.js` refreshes it and handles the buttons. No new stored fields, cloud data or rules.

**Spec:** `docs/superpowers/specs/2026-12-14-venue-memory-design.md`

## Global constraints

- Classic script, no build step; new file goes in `index.html` (before `views.js`) and `SHELL`; cache to `rematch-tour-v19`.
- History reads `Store.ownTours()` and never calls `Store.day()`, which changes the current tour.
- Escape everything with `e()`. Nothing in live links, viewer or print.

## Review focus

- "Austin, TX" against "Austin, Texas" (what the venue picker saves): same city. "Portland, OR" against "Portland, ME": not.
- Placeholder venue names ("TBA") never match each other.
- The same show in two tours (a saved copy) counts once.
- Earlier show that hasn't happened yet: the title must not say "You've played here".
- Tapping "Bring these in" straight after typing in a field: the card must not redraw under the tap.

## Task 1: matching and history (`js/venues.js`, test `venues.test.mjs`)

- `Venues.sameVenue(a, b) -> boolean` for two days.
- `Venues.history(day, tours) -> [{ day, tour }]`, newest first, show days with `date < day.date`, one per date.

## Task 2: bring in and undo (same files)

- `Venues.offers(day, history) -> [{ key, from, items }]`, keys in order `contacts`, `times`, `venue`, `notes`; only groups with something new. Field items are `{ path, value }`; contact items are contact objects; the notes item is a string.
- `Venues.bring(day, offers, keys) -> { fields, contacts, notes, count }` (the undo record).
- `Venues.undo(day, record)`: reverts only what is unchanged since.

## Task 3: the card (`js/views.js`, `js/app.js`, `css/app.css`, test `venue_card_test.py`)

- `Views.venueMemory(day, picks) -> html` ('' when no history or viewing a shared tour), in `#venue-memory` after Show Info.
- `app.js`: `refreshVenueMemory()` after changes, place picks and lookups; actions `vm-bring`; checkbox `data-vm`; Undo through `U.toast`.
- Updates the page in place, so text typed elsewhere on the day survives.

## Task 4: ship

- `index.html`, `sw.js`, `CLAUDE.md`, `README.md`; full suite; review of the whole branch.
