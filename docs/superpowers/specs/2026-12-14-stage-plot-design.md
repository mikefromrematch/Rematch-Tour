# Stage plot editor: short design

Date: 2026-12-14. Status: approved by Mike ("Yes, build it") from a draggable sketch.

## Why

The stage plot is the last band document that can only be replaced as a file. It should change as easily as the rider and input list.

## Approaches

1. **Our own small SVG editor (picked).** About a dozen pieces, drag, label, turn, resize. No library, works offline.
2. A drawing library (Fabric, Konva): more power than needed, another download, not used anywhere else here.
3. AI reading the current plot: good at text, unreliable at positions. The uploaded file can be shown faintly behind the stage to trace instead.

## Design

- **Box** on Docs: Edit, Print or save as PDF, Show stage plot, venue link, uploaded file. Rename stays for the file.
- **Editor** is a full-screen layer on `document.body`, not in `#app`, so background redraws can't interrupt a drag. Leaving the page keeps the draft; the box then offers Continue editing or Discard.
- **Start** from a typical band, placed and labelled from the rider's Band & Crew lines ("Name - Role") when there are any, or from an empty stage. Crew are left off.
- **Pieces**: drums, guitar amp, bass amp, keys, mic, monitor, DI, power, laptop, rack, riser (always at the back), person, text. Light grid, Undo, copy, remove, arrows, keyboard.
- A tap picks the nearest piece within a finger's width, because pieces are small on a phone.
- **Print** at `#/stageplot/<docId>`: one landscape page. Audience at the bottom, so stage right is on the left of the page.

## Data

`bandDocs/{id}.content` for kind `stageplot`: `{ items: [{ id, k, t, x, y, r, s }], notes, at, by }` on a 1000 × 620 stage; `x`, `y` are centres, `r` degrees, `s` scale. At most 80 pieces. Nothing is stored until **Save**.

## Rules

`content` is allowed for `stageplot` too. **Publish before pushing the code.**

## Non-goals

A plot per show, exact measurements, AI reading.

## Test

`stageplot.test.mjs`, `docsedit.rules.test.mjs`, `stage_plot_test.py` (mouse and touch, two accounts, venue link, print), existing suites.
