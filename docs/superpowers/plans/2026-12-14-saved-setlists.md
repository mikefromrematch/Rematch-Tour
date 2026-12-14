# Saved Setlists Implementation Plan

> Executed natively (superpowers:executing-plans), test-first, on branch `saved-setlists`.

**Goal:** Saved, shared setlists that can be dropped into any show.
**Spec:** `docs/superpowers/specs/2026-12-14-saved-setlists-design.md`

## Global constraints

- Classic script; `js/savedsets.js` after `songs.js` in `index.html` and in `SHELL`; cache to `rematch-tour-v21`.
- One setlist editor: `Views.setlistSection(x)` and the `sl-*` actions work on a show day or a saved set (`{ id, name, setlist, saved: true }`).
- Looking up other shows never calls `Store.day()`, which switches the current tour.

## Review focus

- Quick taps while earlier saves are still in flight: nothing lost, no flicker.
- A bandmate deletes the set you have open.
- Undo after leaving the editor, or from a show in another tour.
- A name typed into "Save this as a setlist" while the card redraws.
- Damaged data in a saved set must not break the page.

## Tasks

1. **Rules:** `bandSetlists` (test `savedsets.rules.test.mjs`).
2. **`SavedSets`** (`js/savedsets.js`): `start`, `stop`, `list`, `ready`, `find(id)`, `byName(name)`, `create(name, list)`, `save(set)`, `rename(set, name)`, `remove(id)`, `page(id)`; a `savedsets` event.
3. **Page and editor** (`js/savedsets.js`, `js/songs.js` tabs, `js/app.js` route and shared `sl-*` handlers).
4. **Show card:** use, save, and copy across tours (`js/views.js`, `js/app.js`). Test `savedsets_test.py` covers 2-4 with two accounts.
5. **Ship:** `index.html`, `sw.js`, docs, full suite, review.
