# Saved setlists: short design

Date: 2026-12-14. Status: approved by Mike ("Yes, build it").

## Why

Build a set once (main set, 30-minute opener) and drop it into any show, instead of rebuilding it or hunting for the show that had it.

## Approaches

1. **A shared catalog next to the songs (picked).** `bandSetlists/{id}`. The whole band sees it on every device. Needs one rules addition.
2. On this device only: no rules, but the band wouldn't see them.
3. Template shows inside a tour: no rules, but they'd clutter tour dates and stay tied to one tour.

## Design

- **Songs page:** two tabs, **Songs** (`#/songs`) and **Setlists** (`#/setlists`). Setlists lists each saved set with its song count, plus **+ New setlist**.
- **Editor** (`#/setlists/<id>`): the name, then the same editor as a show's setlist (tap or type songs, breaks, encore, reorder, Undo). Saves as you go. **Delete setlist** asks first.
- **On a show's Setlist card:** **Use a saved setlist** copies one in (asks before replacing songs). **Save this as a setlist** stores the show's set under a name; an existing name asks before replacing.
- **Copies, not links.** Changing a show never changes the saved set, and the other way around.
- **Copy from another show** lists shows from all your tours, this tour first, and never switches the current tour.
- **Data:** `{ name, data, ownerUid, memberUids, createdAt, updatedAt }`; `data` is the list as JSON, 60,000 characters at most. `memberUids` is kept current by the person who made it, like Songs. Anyone who can see one can edit or delete it.
- **Two people editing one set at once:** the last change wins.

## Non-goals

Printing a saved set without a show; folders; linking shows to a saved set; per-tour docs (still being discussed).

## Rollout

Rules first: Mike publishes `firestore.rules` in his regular browser before the push.
