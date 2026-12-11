# Plan: Band Docs page

**Goal:** one place for the band's standard documents, easy to download or share from a phone: **Rider, Stage plot, Input list, W-9**, plus "Other" (logo pack, press photo, hospitality rider…).

## Requirements (from Mike)

- A dedicated **Docs** page (new top-nav tab; check the nav still fits at 390px).
- Slots: Rider, Stage plot, Input list, W-9, plus any number of Other docs.
- Upload a PDF or image. Then preview, download, or **Share…** (Web Share API with the file where supported).
- Replacing a file keeps a single current version and shows "updated <date> by <name>".
- **The W-9 must be password protected to download or access.** Without the password, nobody can open it (not band members, not someone with the link, not the Firebase admin).
- Shareable links for venues (rider / stage plot / input list) that open without login and can be turned off.
- "Write advance email" (`ShowDay.advanceEmail`) should include links to the rider, stage plot and input list when those links are on.

## Decisions / defaults

- **Who sees the docs:** shared automatically with everyone on any of the uploader's tours. Mike hasn't confirmed this; it's the proposed default, so confirm with him.
- Requires being signed in (cloud). Signed out, show a "Sign in to use Docs" card.
- Works offline once loaded (Firestore persistent cache).

## Storage (free plan: no Cloud Storage)

Firestore, chunked:

```
bandDocs/{docId}
  kind: 'rider' | 'stageplot' | 'inputlist' | 'w9' | 'other'
  title, fileName, mime, size, chunks (count), sha (optional)
  ownerUid, memberUids: [...]      // who can read (owner + everyone on owner's tours)
  updatedAt, updatedBy: {uid, name}
  publicId: string | null          // set when the venue link is on
  encrypted: bool, enc: {salt, iv, iter, algo}   // W-9 only
bandDocs/{docId}/chunks/{i}   { data: base64 string (≤ ~700 KB) }
```

- Limit to about 10 MB per file. Write chunks first, then the metadata (so readers never see a half-uploaded file); delete old chunks after a replace.
- Keep `memberUids` current: on sync, the owner's device sets it to owner + all `memberUids` of tours they're in (only the owner/admin may write it).
- Public link: route `#/doc/<publicId>` opens a minimal download page (no login). Use a separate `publicDocs/{publicId}` → `{docId}` lookup, or a `publicId` field with `allow get` when `resource.data.publicId != null`. Never allow `list`.

## W-9 password protection (client-side encryption)

- Encrypt in the browser **before upload** with the WebCrypto API: PBKDF2-SHA256 (about 600,000 iterations, random 16-byte salt) gives an AES-GCM-256 key, with a random 12-byte IV. Store only the ciphertext chunks and `{salt, iv, iter}`. **Never store the password or the key.**
- Opening or downloading asks for the password and decrypts locally; a wrong password fails at the AES-GCM tag check, so show "Wrong password".
- Because the ciphertext can be downloaded by anyone with a link, require a strong password (at least 10 characters) and say so. Explain that a forgotten password can't be recovered: re-upload the W-9 with a new one.
- A W-9 link can be on (still needs the password). Suggest sending the password separately (text or call).
- Consider not keeping the decrypted file anywhere after download (revoke object URLs).

## Firestore rules (add to `firestore.rules`, then publish in the console)

- `bandDocs/{id}`: read if `request.auth.uid in resource.data.memberUids` or admin, or a single `get` when public; create/update by owner (or admin) with keys validated; delete by owner.
- `bandDocs/{id}/chunks/{i}`: read if parent readable (use `get()` on the parent); write if parent owner/admin, with `data is string && data.size() < 1000000`.
- Re-test with throwaway accounts (stranger can't read or list; band member can read; public link only by exact id; W-9 ciphertext unreadable without the password).

## UI sketch

- Docs page: a card per slot (icon, title, file name, size, updated by/when) with **Upload / Replace**, **Preview**, **Download**, **Share…**, a **Venue link** toggle with Copy, and **Delete**.
- W-9 card: 🔒 badge; upload asks for and confirms a password; preview/download asks for it.
- The day page's advance email gets the links.
- Print: none needed.

## Also open (not part of this feature)

- Restrict the Firebase API key in Google Cloud to the needed APIs (no referrer restriction, because of Electron).
- ~~App Check for AI Logic~~: wired up with reCAPTCHA Enterprise (Fraud Defense) and registered in Firebase App Check.
- ~~Let editors invite people~~: done (editors can add and cancel invites; removing people stays with the owner).
