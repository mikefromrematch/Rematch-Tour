# Profile Pictures Implementation Plan

> Executed natively (superpowers:executing-plans), test-first, on branch `profile-photos`.

**Goal:** People can set a profile picture that their bandmates see.
**Spec:** `docs/superpowers/specs/2026-12-14-profile-photos-design.md`

## Global constraints

- Classic script; `js/profiles.js` goes in `index.html` after `songs.js` and in `SHELL`; cache to `rematch-tour-v20`.
- Rules are published before the push.
- Check the photo string's shape before putting it in the page, and escape it.

## Review focus

- Choosing a second picture while the first is still loading: the last one wins.
- Saving with no signal, or before the rules are published: say so, don't hang.
- Wide, tall, transparent and non-image files.
- A photo arriving while someone types in the invite box: the text stays.
- Signing out and in as someone else: no leftover picture or preview.

## Tasks

1. **Rules** (`firestore.rules`, test `profiles.rules.test.mjs`): `profiles/{uid}` read by `memberUids` and admin; create/update only by that person with the exact keys; delete by that person or admin.
2. **`Profiles`** (`js/profiles.js`): `start()`, `stop()`, `photo(uid)`, `avatar(uid, name, cls)`, `box()` (Account page controls), `pick(file)`, `save()`, `cancel()`, `remove()`; a `profiles` event.
3. **Screens** (`js/views.js`, `js/app.js`, `css/app.css`, test `profile_test.py`): avatars are filled in place on the event, never by redrawing the page.
4. **Ship:** `index.html`, `sw.js`, `CLAUDE.md`, `README.md`, full suite, review.
