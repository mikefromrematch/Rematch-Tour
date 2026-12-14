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
- **Import from flyer.** In **Add Dates**, tap **Import from flyer** and pick a photo, screenshot or PDF of the tour flyer. AI (Google Gemini, through Firebase) reads the dates, cities and venues and shows them for you to check before anything is added. Dates already on the tour get their blanks filled in instead of being duplicated, and you're warned if a printed weekday doesn't match the date.
- **Scan an advance email.** On any day page, tap **Scan advance email** and pick one or more screenshots of the email (or a PDF of it). AI reads load-in, sound check, doors, curfew, set times for every band, other schedule items, day-of-show contacts, venue and hotel details, and notes like parking, WiFi, hospitality and guest list. You get a checklist to review and fix before anything is added. Anything that would overwrite what's already on the day starts unticked, contacts already on the day are filled in instead of duplicated, and you're warned if the email is for a different date. Use the same Firebase AI Logic setup as flyer import.
- **Venue lookup.** Start typing a venue or hotel name and pick the right match from the list. That fills in the address and pins it on the map. If it isn't listed, type the address yourself.
- **Advance checklist.** On each show day, start the standard checklist (contract, times, parking, hospitality, backline, merch, guest list, WiFi, settlement…) or add your own items. **Write advance email** drafts a message to the promoter listing what you have and asking about everything still unticked. Open it in Mail, copy it or share it.
- **Saved setlists.** Songs → Setlists: build a set once (main set, 30-minute opener) and drop it into any show, or save a show's set for next time. Each show gets its own copy. You can also copy from any show on any of your tours.
- **Profile pictures.** Add a photo on the Account page. People on your tours see it in Band & Crew; everyone else doesn't.
- **Venue memory.** Back at a venue you've played? The day shows your last visit (times, pay, merch, notes) and can bring the old contacts, times and venue details into the new day. It fills blanks only, and has Undo.
- **Setlist.** Each show day has its own setlist. Tap songs from the band's song list to add them, type new ones (they join the song list), move them up and down, add an encore divider, add **breaks** with your own wording (swap guitars, Drop D, talk) that print as small lines between songs, or copy the set from another show. **Print** gives one big black-on-white page for the stage floor. Manage the song list on the **Songs** page; it's shared with everyone on your tours.
- **Guest list.** Names, +1s and notes for each show, with the number of spots you get. Send the list to the venue by email or text in one tap. It's printed on the day sheet.
- **Settlement sheet.** Print the settlement or save it as a PDF from the Settlement box: a band copy with everything, and a venue copy without your expenses, night total or notes.
- **Settlement.** Enter the deal (guarantee, door split, or guarantee vs. door %), tickets, costs, merch and what you were actually paid. The app works out what you're owed, warns if you were paid short, and shows the night's total after expenses. The Expenses screen shows a tour profit and loss.
- **Weather.** The forecast for each show day (about two weeks out): high and low, chance of rain or snow, and the weather at load-in, doors and your set. Weather data is from Open-Meteo.
- **Receipt scanning.** In Expenses, tap **Scan receipt** and take a photo. AI fills in the amount, category, store and time for you to check before adding.
- **Maps and directions.** The overview has a map of the whole route with total miles and drive time. Each day page has a map of the drive from the previous stop to the venue to the hotel, with the distance and time. Buttons open the drive in Google Maps, Apple Maps or Waze.
- **Expenses.** Log expenses as the day goes. The Expenses tab totals them by category and by who paid, and exports a CSV.
- **Day sheets.** Print one clean black-and-white sheet per show, or print every sheet for the tour at once. Expenses can be included or left off.
- **Tour book.** On the Dates page: a cover, every date at a glance, contacts, lodging and the day sheets in one booklet to print or save as a PDF. Tick what goes in and pick the dates. Settlement and expenses are never included.
- **Rider.** Set up the band rider once on the Docs page (from a PDF, a photo or by typing). Every show gets it with the date, venue and times filled in, and can be changed for one night. Print it, save it as a PDF or add it to the advance email.
- **Input list.** Edit it as a table on the Docs page (typed in, or read from your PDF or photo), print it or send venues a link. Rider, input list and stage plot links always open the latest edited version.
- **Stage plot.** Drag drums, amps, mics and monitors around a stage on the Docs page, starting from your rider's lineup. Prints on one landscape page.
- **Live share link.** Tap **Share tour** to create a link for the band, crew, family, whoever. They get a read-only view of the dates, times, venues, directions and weather, and it updates as soon as you change something. You choose whether the setlist, contacts, notes, lodging, hotel confirmation numbers and expenses are included. **Stop sharing** turns the link off.
- **Accounts and band access.** Sign in with Google or email (email only in the desktop app). Your tours are stored in your account and sync to every device you sign in on. That includes offline edits, which upload when you're back online. On **Tours → Band & Crew**, invite bandmates by email as editors. They join automatically when they sign in with that email. People from your other tours are listed there too, so you can add them with one tap. Anyone on the tour can invite people; only the owner can remove people or delete the tour.
- **Admin account.** mike@rematchtheband.com (once its email is verified) can see and edit every tour in the app from **Tours → All tours (admin)**, including tours made by other accounts. To change the admin, edit `ADMIN_EMAILS` in `js/firebase-config.js` and `isAdmin()` in `firestore.rules`, then publish the rules.
- **Up next.** On the day of a show, the top of its page counts down to what's next, including when to leave for load in and when you're on.
- **Advance overview.** Every upcoming show and what's still not confirmed, soonest first, from the front page.
- **Flyers.** Add a picture or PDF of the tour flyer to the front page, and each show's flyer at the top of its page. Tap it for full screen, save or share. The band and viewers see it; share links don't.
- **Memories.** Post photos, blurbs, bits and notes from the tour on the Memories tab or any day's page. Everyone on the tour sees them. Viewers can see and add to them if you tick **Memories** for that tour. Share links never show them.
- **Viewers.** Add someone to a tour as a **Viewer** instead of an editor. They sign in and the tour is on their Tours page, with no link needed. They can't change the tour, and you tick what they see (setlist, contacts, notes, lodging, confirmation numbers, expenses, guest list, memories). They never see settlement or the advance checklist.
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

**Live site:** https://tm.rematchtheband.com

**GitHub Pages (recommended).** In the repo, go to *Settings → Pages* and set *Source* to **GitHub Actions**. Every push to `main` then deploys automatically to `https://mikefromrematch.github.io/Rematch-Tour/`. Open that page on your phone and choose *Add to Home Screen*.

**Locally.** Run `python3 -m http.server` in this folder and open `http://localhost:8000`.

## Live share links (Firebase setup, one time)

Live links use a free Firebase project to hold the shared copy of each tour.

1. Go to https://console.firebase.google.com, click **Create a project**, name it `rematch-tour`. Turn Google Analytics off.
2. **Build → Firestore Database → Create database.** Choose a US location and start in **production mode**.
3. On the **Rules** tab, replace everything with the contents of [`firestore.rules`](firestore.rules) and click **Publish**.
4. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable → Save.**
5. **Authentication → Settings → Authorized domains → Add domain:** `mikefromrematch.github.io` (and your own domain if you set one up, e.g. `tour.yourbandsite.com`).
6. **Project settings** (gear icon) **→ Your apps → Web (`</>`)**. Register an app called `Rematch Tour` (no hosting) and copy the `firebaseConfig` values into [`js/firebase-config.js`](js/firebase-config.js).

How it works: the device that creates a link is the one that keeps it updated, because it signs in to Firebase anonymously and only that sign-in can change the link. Anyone with the link can view that one tour. Nobody can list or browse other links. If you manage the tour from a different device later, make a new link there.

### Flyer and email reading (Firebase AI Logic)

Flyer import and advance-email scanning use Firebase AI Logic with the free Gemini Developer API, enabled in the same Firebase project (**Build → AI Logic**). Flyers and email screenshots are sent to Google's Gemini to be read. The models it tries are listed at the top of `js/flyer.js`. If Google retires one, swap in the newer name.

## Using your own web address

To make links look like `tour.yourbandsite.com/#/live/…` instead of the github.io address:

1. In Shopify: **Settings → Domains → (your domain) → Domain settings → Edit DNS settings → Add custom record → CNAME**. Name `tour`, points to `mikefromrematch.github.io`.
2. In this repo: **Settings → Pages → Custom domain** → `tour.yourbandsite.com` → Save. Tick **Enforce HTTPS** once it's available, which can take up to an hour.
3. In the app: **Tours → Settings → Share link address** → `tour.yourbandsite.com`.
4. Add `tour.yourbandsite.com` to Firebase's authorized domains (step 5 above).

## Where data lives

Signed out, tour data is saved in the browser on each device (localStorage), and nothing is sent to a server unless you create a live share link. Signed in, tours are stored in Firebase (Firestore) under your account and shared only with the people you invite. See `firestore.rules` for exactly who can read and write what. To share the tour with the band, use **Tours → Export backup** and import the file on the other phones. Export a backup now and then so you don't lose anything.

Maps use OpenStreetMap tiles. Venue and hotel suggestions come from Photon (komoot). Addresses are looked up with Nominatim and drive times come from the public OSRM router. All of these are free and need no API key, but they need a connection. Without signal, everything except the maps keeps working.

## Files

```
index.html          app shell
css/app.css         dark UI
css/print.css       day sheet layout and print styles
js/util.js          helpers (dates, times, money)
js/store.js         data model and storage
js/share.js         what a shared tour includes, link address
js/live.js          live links via Firebase (publish + follow)
js/cloud.js         accounts, cloud sync, band invites
js/flyer.js         read tour dates from a flyer with Gemini
js/showday.js       advance checklist & email, settlement, weather, receipts, guest list
js/savedsets.js     saved setlists and their pages
js/viewers.js       view-only people on a tour
js/profiles.js      profile pictures
js/venues.js        venue memory: matching earlier shows, bringing details in
js/setlist.js       setlist list operations and print sizing
js/songs.js         band song list (Songs page)
js/liveviews.js     share panel and read-only viewer
js/firebase-config.js  Firebase project settings
js/maps.js          maps, address lookup, routing, direction links
js/daysheet.js      running order and printable day sheet
js/tourbook.js      the tour book
js/rider.js         the band rider and each show's copy
js/views.js         screens
js/app.js           routing and event handling
sw.js               offline caching
firestore.rules     Firebase security rules for live links
desktop/            Mac/Windows app (Electron) that wraps the same web app
```
