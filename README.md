# Rematch Tour

The tour manager for Rematch. You add dates and then run the tour one day at a time: schedule, set times, day-of-show contacts, directions between stops, expenses and a printable day sheet for each show.

It's a static web app with no build step and no account. It works on phones and laptops, and you can add it to your home screen so it runs like an app.

## What it does

- **Dates.** Add one date, or a date range in one go. Each date is marked as a show, travel or off day. Today's date is highlighted, past dates are dimmed, and the **Today** tab jumps straight to today's show.
- **Day page.** Each day has:
  - a running order built from load-in, sound check, doors, curfew, set times and anything else you add (lobby call, interview, dinner…)
  - set times for every band, with your own set highlighted
  - day-of-show contacts with one-tap call, text and email, and a button to copy them from the previous day
  - venue info: address, phone, capacity, ages
  - lodging: address, phone, confirmation number, check-in time
  - notes for parking, settlement, guest list and similar
- **Venue lookup.** Start typing a venue or hotel name and pick the right match from the list. That fills in the address and pins it on the map. If it isn't listed, type the address yourself.
- **Maps and directions.** The overview has a map of the whole route with total miles and drive time. Each day page has a map of the drive from the previous stop to the venue to the hotel, with the distance and time. Buttons open the drive in Google Maps, Apple Maps or Waze.
- **Expenses.** Log expenses as the day goes. The Expenses tab totals them by category and by who paid, and exports a CSV.
- **Day sheets.** Print one clean black-and-white sheet per show, or print every sheet for the tour at once. Expenses can be included or left off.
- **Backup and share.** Export the whole tour to a file and import it on another phone.

## Download the app

Mac and Windows installers are on the [Releases page](https://github.com/mikefromrematch/Rematch-Tour/releases).

- **Mac:** open the `.dmg` and drag **Rematch Tour** into Applications. Pick `arm64` for Apple Silicon (M1–M4) or `x64` for Intel Macs. The app isn't signed with an Apple certificate yet, so the first time you open it macOS may say it "can't be opened" or "is damaged". Open Terminal and run:
  `xattr -cr "/Applications/Rematch Tour.app"`
  Then open it normally.
- **Windows:** run the `.exe` installer. If SmartScreen says "Windows protected your PC", click **More info → Run anyway**.
- **iPhone / Android:** open the website in Safari or Chrome and choose **Add to Home Screen**. It installs like an app and works without signal.

The desktop app keeps its own data, separate from the browser. Move tours between them with **Tours → Export backup / Import**.

**Making a new release:** bump `version` in `desktop/package.json`, then push a matching tag, e.g. `git tag v1.0.1 && git push origin v1.0.1`. GitHub Actions builds both installers and puts them on a draft release. Open the draft and click **Publish**.

## Running it

**GitHub Pages (recommended).** In the repo, go to *Settings → Pages* and set *Source* to **GitHub Actions**. Every push to `main` then deploys automatically to `https://mikefromrematch.github.io/Rematch-Tour/`. Open that page on your phone and choose *Add to Home Screen*.

**Locally.** Run `python3 -m http.server` in this folder and open `http://localhost:8000`.

## Where data lives

Tour data is saved in the browser on each device (localStorage). Nothing is sent to a server. To share the tour with the band, use **Tours → Export backup** and import the file on the other phones. Export a backup now and then so you don't lose anything.

Maps use OpenStreetMap tiles. Venue and hotel suggestions come from Photon (komoot). Addresses are looked up with Nominatim and drive times come from the public OSRM router. All of these are free and need no API key, but they need a connection. Without signal, everything except the maps keeps working.

## Files

```
index.html          app shell
css/app.css         dark UI
css/print.css       day sheet layout and print styles
js/util.js          helpers (dates, times, money)
js/store.js         data model and storage
js/maps.js          maps, address lookup, routing, direction links
js/daysheet.js      running order and printable day sheet
js/views.js         screens
js/app.js           routing and event handling
sw.js               offline caching
desktop/            Mac/Windows app (Electron) that wraps the same web app
```
