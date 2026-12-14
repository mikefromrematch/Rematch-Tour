# Rider: short design

Date: 2026-12-14. Status: approved by Mike ("Yes, build it").

## Why

The band's rider is a one-page PDF that never says which show it's for, and changing it for one night means editing a file. Build it per show from one master copy.

## Approaches

1. **Print page + text in the advance email (picked).** The rider is short enough to go in the message.
2. A public web link per show: bigger build for a one-page document.

## Design

- **Band rider** (Docs page): one `bandRider/{id}` doc `{ data, ownerUid, memberUids, createdAt, updatedAt }`, `data` = JSON `{ sections: [{ id, title, text }] }`, one item per line of `text`. Shared like `bandSongs`; any reader can edit. If there are ever several, the latest saved wins.
- Set up by reading a PDF or photo with AI, or by typing. Either way it opens in the editor and nothing is stored until **Save**.
- **Rider card** on show days: shows the band rider with the show's date, place and times on top; empty details are left off. **Change for this show** gives the show its own copy; **Back to the band rider** removes it.
- A show's own copy is `day.settlement.rider`, only present once changed. In `settlement` because every version of the app already strips that from shared links and viewer copies; not a default field, because that would change every day's sync hash and let a stale phone overwrite newer data.
- If someone else saved while an editor was open, ask before replacing.
- `#/rider/<dayId>`: printable page laid out like the band's PDF, with its logo (`assets/logo-rider.png`).
- Advance email: a tick adds the rider as text and drops the Docs link to the rider file.

## Privacy

The contact's phone and email live only in the band's data. Never put them, or crew names, in this public repo.

## Non-goals

Public rider links, attaching the PDF to email, rider on shared links or in the tour book.

## Test

`rider.test.mjs`, `rider.rules.test.mjs`, `rider_test.py` (two accounts, AI mocked, phone, print, email), `rider_oldrules_test.py`.
