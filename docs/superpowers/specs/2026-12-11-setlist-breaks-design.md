# Setlist breaks: short design

Date: 2026-12-11. Status: approved by Mike ("lets build it") and built. Printed breaks are 14pt bold italic; the print size reserves about 25pt per break (min song size 14pt).

## Why

Sets have gaps: guitar swaps, retunes (Drop D), a pause to talk. The band wants them marked on the setlist card and on the printed sheet, in their own words.

## Approaches

Only one sensible way: a third kind of setlist item next to songs and the encore divider. Alternatives considered and dropped:

- A note attached to a song ("after this: Drop D"): can't stand on its own between songs, and is harder to move.
- A fixed list of break types: Mike asked for customizable.

## Design

- **Data:** `{ id, title, break: true }` in `day.setlist`. It stores `title` on purpose, so phones on an older cached app show a break as a song with that name instead of crashing.
- **Card:** a **+ Break** button next to + Encore, which adds a break at the end. The row shows an editable label (default "Break"). Enter or leaving the box saves it, and suggestions come from break labels used on any day. Breaks move with ↑/↓ and come out with × (Undo works); there's no limit on how many you add. Text typed in a break label survives re-renders, the same way the type box does.
- **Counts:** song numbers, the "N songs" count, the dimmed catalog buttons and the print size all ignore breaks.
- **Copy from another show** copies breaks too.
- **Print:** a small italic centered line `— drop d —` with no number. Any set of up to 30 songs plus 6 breaks fits one Letter page.
- **Live links:** unchanged (the whole setlist is stripped).

## Non-goals

- Durations, or break types with icons.
- Breaks in the Songs catalog.

## Left to the builder

- Exact styling of the break row and the print line.
