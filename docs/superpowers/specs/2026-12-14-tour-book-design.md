# Tour book: short design

Date: 2026-12-14. Status: approved by Mike ("Yes, build it").

## Why

One booklet for the band and crew instead of loose day sheets.

## Approaches

1. **A print page (picked)**, like day sheets and setlists; the phone or computer saves it as a PDF.
2. Making the PDF in the app: a large extra library for much the same result.

## Design

- `#/print-book`, opened from **Tour book** on the Dates page. Built fresh each time by `js/tourbook.js`; day sheets come from `DaySheet.sheet`.
- Sections, each with a tick: At a glance, Contacts, Lodging, Notes, Day sheets on; Confirmation numbers and Guest lists off. The cover is always there.
- Unticked things are left off the day sheets too, not just their own page.
- Settlement and expenses are never included.
- From / To dates narrow it; blank means no limit. A **From today** shortcut.
- The cover lists people from Settings ("Band / crew"), else the tour's members, by name only.
- Ticks are remembered on this device; dates are not.

## Non-goals

Maps, page numbers (browsers add their own), the book on shared links.

## Test

`tour_book_test.py`: ticks, privacy, range, PDF page count and text, phone width.
