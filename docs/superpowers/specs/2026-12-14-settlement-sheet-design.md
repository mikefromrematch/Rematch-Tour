# Settlement sheet

**Why:** at the end of the night, make one sheet (paper or PDF) with the whole settlement on it.

**Approved by Mike, 2026-12-14**, from a mockup.

- **Print or save as PDF** in the Settlement card opens `#/settlement/<dayId>`: the **band copy**. `#/settlement/<dayId>/venue` is the **venue copy**. Links at the top switch. The copy's name is printed on the sheet.
- Both: logo, date, venue, deal, door math, payout owed, received, short or over, signature lines.
- Venue copy: merch gross and the venue's cut, only when they take one. **Never** expenses, night total, card fees, merch net or settlement notes.
- Band copy adds full merch, each expense with who paid, night total, notes.
- Empty parts are left off. Received (and the payout, when it can't be worked out yet) print as a blank line to write on.
- Numbers come from `ShowDay.settle`, so they always match the card. No received amount yet: the night total says it's expected.
- Not in share links or view-only tours: the route isn't reachable there, and their data has no settlement.
- Nothing new is stored; no rules change.

**Approaches:** one full sheet (shows the promoter the band's spending), tick boxes for each part (slow at 1 am, easy to get wrong), two fixed copies (picked).

**Left out:** itemised show costs, signing on the phone.
