# Show flyer on the day page

**Why:** the band wants the show's flyer on hand on the Today page, to look at, save and post.

**Approved:** one flyer per show, at the top of its day page next to the city and venue. Editors add (image, or a PDF's first page), replace and remove it. The band and the tour's viewers see it, always. Share links don't. Not on printed day sheets. Adding dates from a flyer for a single show offers to keep it on that date.

## How

- `tours/{tourId}/flyers/{dayId}`: `{ uid, data: Bytes, w, h, at }`. Same id as the day, so it follows a show that changes date. Shrunk on the device like Memories photos (1600 px, 600 KB at most). Doesn't count toward the 300 photos.
- Nothing is added to the day itself, so sync hashes, shares, backups and older app versions aren't affected.
- `js/showflyer.js` (`ShowFlyer`) listens to the open show's flyer only. The full-screen view is the one in Memories.
- Rules: get for members and viewers; write and delete for members. No listing.
- Deleting a date or a tour deletes its flyers.

## Approaches considered

1. **Its own record per show (picked):** small, loads only when the show is opened.
2. A picture inside the day's data: simplest, but every change to a day would send it again, and share links would carry it.
3. A memory with a "flyer" type: no new rule, but viewers would only see it with Memories ticked.

## Tour flyer

The front page has one too, stored the same way as `flyers/tour` (the same rule covers it). Adding dates from a flyer with several of them offers to keep it there.
