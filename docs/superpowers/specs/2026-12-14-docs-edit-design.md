# Editing inside the Docs boxes: short design

Date: 2026-12-14. Status: approved by Mike ("Yes, build it").

## Why

Two rider boxes (the band rider card and the uploaded file) is one too many, and the other documents can only be replaced, not changed.

## Approaches

1. **Rider and input list edited in their boxes, stage plot later (picked).** Each box gets the editing that suits it.
2. Everything at once, including a drag-and-drop stage plot: holds up the rest for the biggest piece.
3. Rename and replace only: doesn't let anyone change what a document says.

## Design

- **Rider box**: the band rider's Edit, Print or save as PDF and Show rider, then the venue link, then the uploaded file. The separate card goes away. `bandRider` stays the original that shows use.
- **Input list box**: a table (channel, instrument, mic/DI, stand, notes, plus general notes), typed in or read by AI from the uploaded file or another one. Review first; nothing is stored until **Save**. Print at `#/inputlist/<docId>`.
- **Stage plot and other docs**: Rename, Replace. **W-9**: Replace only. It never gets an edited version (rules enforce that).
- **Venue links** open the edited version if there is one, else the file. Same link either way, so links already sent keep working. Turning a link on for an edited version needs no uploaded file.

## Data

- `bandDocs/{id}.content`: JSON string, `rider` and `inputlist` only, ≤40,000 characters, always with `at` (ms) and `by` (a name, never an email).
  - Input list: `{ rows: [{ id, ch, name, mic, stand, notes }], notes, at, by }`. This is the original.
  - Rider: `{ sections, at, by }`, a copy of the newest `bandRider`, because signed-out venues can only read a doc whose link is on. Saving the rider writes it; any member's device also brings it up to date, but only with something newer (`at` always goes up), so devices can't undo each other.
- `updatedAt` on the doc keeps meaning "the file changed"; the edited version has its own `at`.
- Deleting the file of a doc with an edited version removes only the file; the link keeps working.

## Rules

`content` joins the allowed `bandDocs` fields, and members may change it. **Publish before pushing the code.**

## Non-goals

Drawing a stage plot, filling in a W-9, per-show input lists.

## Test

`docsedit.rules.test.mjs`. `inputlist.test.mjs` (reading and tidying). `docs_edit_test.py` (two accounts and a signed-out venue, AI mocked, phone, print). Existing suites.
