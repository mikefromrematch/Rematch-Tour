# Venue memory: short design

Date: 2026-12-14. Status: waiting for Mike's approval. Mike picked the approach ("From past shows").

## Why

When the band goes back to a venue, the old contacts, load-in details and pay are already in the app, but on an old day nobody opens. Show them on the new day and make them quick to reuse.

## Approaches

1. **From past shows (picked).** Look through show days already in the app. Works at once with existing data; no new storage, sync or rules. It only knows tours on this device or account, and deleting a tour deletes its memory.
2. **Venue pages.** A shared `venues` collection with lasting notes. A bigger build, new rules to publish, and more to keep up. Can come later and reuse the matching below.

## Design

**Where:** a "You've played here" card on show days, directly under Show Info. No match, no card. It appears or updates when the venue, address, city or date changes, without disturbing typing.

```
YOU'VE PLAYED HERE                      2 times
Last: Fri, Mar 14, 2026 · Spring Tour
Load-in 4:00 · Doors 7:00 · Set 9:15
Paid $600 · Merch net $412
"Load in through the alley"
[x] Contacts (Sam, Jo)
[x] Load-in, soundcheck, doors, curfew
[x] Venue phone, capacity, ages
[ ] Notes
[ Bring these in ]   [ Open that day ]
Earlier: Oct 2, 2025 · $400
```

**Which days count:** show days dated before this one, in all the user's own and shared-with-them tours (`Store.ownTours()`), not just the current tour.

**Same venue** means the names match *and* the places agree:
- Names: ignore case, punctuation and a leading "The"; one name may contain the other ("Mohawk" / "The Mohawk Austin").
- Places: if both are pinned on the map, within about 500 m. Otherwise the same city. If neither can be compared, no match.
- So two House of Blues in different cities never match, and neither do neighboring bars with different names.

**What's offered:** each group (contacts, times, venue details, notes) comes from the most recent matching show that has it. If that isn't the last show, the row says which date. Groups with nothing new to add are hidden.

**Bring these in:**
- Times and venue details fill blank fields only.
- Contacts are added unless already there (same email, phone or name).
- Notes are off by default because they often hold one-night details; they're added below existing notes, not over them.
- A toast says what was added, with Undo. Undo leaves alone anything edited since.

**Money:** view only, never copied. "Paid" is the amount received, or the calculated payout when that's blank; hidden when there's no deal info. Past show details never appear in live links, the read-only viewer or print. Anything brought in becomes normal day data and follows the usual sharing options.

**Open that day** goes to the old day, which also switches to its tour, as opening any day does today.

## Non-goals

- Lasting venue notes, ratings, or a venue list page.
- Copying deals, set times, guest lists, setlists or lodging.
- Looking up other bands' history.

## Left to the builder

- Code: a new `js/venues.js` (`Venues`: matching, history, bring-in, undo) with rendering in `js/views.js`; add it to `index.html` and `SHELL`, and bump the cache.
- Exact styling; how many earlier shows to list (about 3).

## Must be tested

Name and place matching, including unpinned venues; matches across tours; looking up history never changes the current tour; blanks-only filling; no duplicate contacts; Undo after an edit; nothing in live links, viewer or print; odd text shown literally; 390 px layout.
