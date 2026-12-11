# Setlist Breaks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (Mike chose Native for the setlist work). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Custom break lines (guitar swaps, tunings, pauses) in a show's setlist, on the card and the printed sheet.

**Architecture:** A third setlist item kind `{id, title, break: true}` handled in `js/setlist.js`; the card (`js/views.js` `setlistSection`, `js/app.js` actions) and the print view (`Views.setlistPrint`, `css/print.css`) render it.

**Tech Stack:** Classic script globals, no build step; Node vm unit tests and Playwright tests in the scratchpad.

**Spec:** `docs/superpowers/specs/2026-12-11-setlist-breaks-design.md`

## Global Constraints

- Break item shape exactly `{ id, title, break: true }`; default title `Break`; titles cleaned with `Setlist.clean` (≤ 120 chars); a blank label falls back to `Break`.
- Breaks never count as songs (numbers, count, dimming, `printSize`).
- Escape everything rendered.
- Bump `sw.js` CACHE to `rematch-tour-v17`.
- Up to 30 songs + 6 breaks print on one Letter page.

## Review Focus

1. Typing a break label while a catalog/cloud update re-renders the card: the typed label must survive (test in Task 2).
2. A break label with `<b>` or quotes renders escaped on the card and the print (tests in Tasks 2, 3).
3. Clearing a break label to blank leaves "Break", not an empty row (test in Task 1/2).
4. A typed song equal to a break's label doesn't dim catalog buttons or count as a song (test in Task 1).
5. Undo after removing a break puts it back in place (test in Task 2).

---

### Task 1: List operations

**Files:** Modify `js/setlist.js`; Test `scratchpad/setlist.test.mjs`

**Interfaces — Produces:**
- `Setlist.addBreak(list, label?) -> item` (title = clean(label) || 'Break')
- `Setlist.setLabel(list, id, label) -> boolean` (breaks only; blank → 'Break')
- `Setlist.isSong(x) -> boolean` (`!x.encore && !x.break`)
- `Setlist.breakLabels(days) -> string[]` (distinct break titles across days' setlists, most used first, max 20)
- `count`, `titles` ignore breaks; `copy` keeps `{title, break: true}`.

- [ ] Tests: addBreak default 'Break'; addBreak('  Drop  D ') → 'Drop D'; several breaks allowed; setLabel to '' → 'Break'; setLabel on a song id → false; count/titles ignore a break titled 'Big Closer'; copy keeps break with new id; breakLabels orders by use and dedupes case-insensitively.
- [ ] Run → FAIL. Implement. Run → PASS. Commit.

### Task 2: Card

**Files:** Modify `js/views.js` (break row `.sl-row.sl-break` with `input[data-sl-break=<id>]` + `list="dl-sl-breaks"`, ↑/↓/× by id; `+ Break` button `data-act=sl-break`; `<datalist id="dl-sl-breaks">` from `Setlist.breakLabels(Store.days())`; numbering via `isSong`), `js/app.js` (`sl-break` action adds and focuses the new label input with its text selected; label saved on `change` and Enter via `Setlist.setLabel` + `Store.save(true)`; `slKeep`/`slRestore` keep a focused break input's value and focus by id; undo toast text for breaks), `css/app.css`.
**Test:** `scratchpad/setlist_break_test.py`

- [ ] Tests: + Break adds row with input focused showing 'Break'; type 'Drop D' + Enter → saved in `Store.day().setlist`; numbers skip the break; count unchanged; ↑ moves the break; × then Undo restores it in place; label cleared → 'Break'; `<b>x</b>` label is shown as literal text (input value, no `b` element); typing a label then firing a `songs` event keeps the typed text and focus; a datalist option 'Drop D' appears on another show day; copy from another show carries the break; signed out works.
- [ ] Run → FAIL. Implement. Run → PASS, plus `setlist_card_test.py`, `review_fix_test.py`. Commit.

### Task 3: Print

**Files:** Modify `js/views.js` (`setlistPrint`: `<li class="sl-p-break">label</li>`), `css/print.css` (small italic, centered, dashes via ::before/::after).
**Test:** `scratchpad/setlist_print_test.py`

- [ ] Tests: 8-song set with 2 breaks → break text printed, not numbered, songs numbered 1–8; 30 songs + 6 breaks with long titles → one page.
- [ ] Run → FAIL. Implement. Run → PASS. Look at the PDF. Bump sw v17, update README line, commit.
