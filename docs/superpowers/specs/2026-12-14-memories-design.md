# Memories

**Why:** one place for the pictures, blurbs, bits and notes from a tour.

**Approved by Mike, 2026-12-14**, from a mockup.

- **Memories tab** (`#/memories`, after Today): add box, filters (All, Photos, Blurbs, Bits, Notes), then posts grouped by day, newest first. **A Memories box on every day page** with that day's posts and a quick add.
- A post is text, photos (up to 10), or both, with a kind (blurb, bit, note) and a date. Before 6 AM the default date is last night's show. Web links in the text are tappable.
- Photos open full screen: swipe, arrows, save.
- Seen only by people on the tour (`memberUids`, and the admin). Never in share links, view-only tours, print or backups.
- People change or delete their own posts; the tour's owner can delete anyone's.
- No video files. 300 photos per tour, counted on the device.

**Storage.** `tours/{id}/memories/{memId}`: `{ uid, name, kind, date, text, photos: [{ id, w, h, t }], at, updatedAt }`, `t` = 320 px square JPEG data URL. Full photos (1600 px long side, ≤ 600 KB, made on the device, which also drops the GPS location) in `tours/{id}/photos/{photoId}`: `{ uid, data: Bytes }`. Photos are written before the post, so nobody sees a post without its pictures; with no signal everything waits in Firestore's own queue.

Posts hang on the **date**, not the day, so deleting a date never deletes memories.

**Approaches:** inside the day JSON (would hit the size limit and change every day's sync), Cloud Storage (needs a paid plan), own records under the tour (picked: access follows the tour with no extra lists).

**Rules:** new `memories` and `photos` under `tours/{id}`. Publish before pushing.

## Later the same day: viewers

Viewers can see and add to a tour's memories when **Memories** is ticked under "Viewers can see" (off by default, per tour).
It's `opts.memories` on the tour's `tourViews` copy, which only editors can change. Viewers change and delete only their own posts.
The rules look it up on every read and write, so unticking it or removing someone takes effect right away. Share links never get it.
