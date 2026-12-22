# Rematch Tour: notes for Claude

A tour manager for the band **Rematch**: tour dates, a page per day (schedule, set times, contacts, lodging, directions, expenses, guest list, advance checklist, settlement, weather), printable day sheets, live share links, accounts with band invites, and a Mac/Windows desktop app. It's for the band's own use.

- Live site: https://tm.rematchtheband.com (GitHub Pages from `main`, custom domain; github.io redirects there)
- Owner: Mike, GitHub `mikefromrematch`. Admin account in the app: `mike@rematchtheband.com`.

## Stack and layout

A static web app with **no build step and no npm for the web app**. Plain classic `<script>` files share globals (not ES modules), so it also runs from `file://` inside Electron. The script order in `index.html` matters.

| File | What it is |
|---|---|
| `js/util.js` | `U`: dates as `YYYY-MM-DD` strings (local, never `Date` math across time zones), times as `HH:MM`, money, escaping (`U.esc`), hashing helpers |
| `js/store.js` | `Store`: all data in `localStorage['rematch-tour-v1']`. `blankDay()`/`normalizeDay()` define the day shape: **add new fields there**. `Store.save()` debounces; `onPersist` listeners drive cloud and live-link sync. A shared/viewer overlay (`setShared`) is read-only |
| `js/share.js` | What a shared tour includes (`Share.payload`). Strips settlement and checklist; guests are opt-in, setlists are a checkbox (on for new links; links made before it stay off until ticked). Weather on a shared link is fetched by the viewer, not stored |
| `js/firebase-config.js` | Firebase web config (public by design; see Security) and `ADMIN_EMAILS` |
| `js/live.js` | `Live`: Firebase init (SDK 12.6.0 loaded with dynamic `import()` from gstatic, persistent Firestore cache), anonymous auth for links, live share links (`liveTours/{id}`) |
| `js/cloud.js` | `Cloud`: accounts (Google + email/password; email only in Electron), two-way sync of tours (`tours/{id}` + `tours/{id}/days/{dayId}` with day JSON in `data`), invites, one-tap adding of people from your other tours (`knownPeople`/`addPerson`: anyone on the tour adds them straight on as an editor), admin "All tours" |
| `js/docs.js` | `Docs`: Band Docs page (`#/docs`) and public venue-link page (`#/doc/<publicId>`). Files chunked into `bandDocs/{id}/chunks/{ver}_{i}` (Bytes, ≤900 KB each, 10 MB max); W-9 encrypted client-side (PBKDF2-SHA256 600k → AES-GCM-256). `memberUids` = uploader + everyone on their tours, kept current by the uploader's device. `Docs.venueLinks()` feeds the advance email. `content` (rider, input list and stage plot only, never W-9) = the version edited in the app, which venue links open instead of the file; the rider's is a copy of the newest `bandRider` kept current by `syncRider()` (only ever with a higher `at`) |
| `js/setlist.js` | `Setlist`: list operations on `day.setlist` (`[{id, title}]` songs as text, `{id, encore: true}` divider), `printSize(n)` for the one-page print |
| `js/printshare.js` | `PrintShare`: printing from phones for every print page (`do-print` buttons; the file name comes from `pdfName()` in `app.js`). iPhone home-screen apps share a PDF straight away; other phones try `window.print()` and offer the PDF if no `beforeprint` came within 1.5 s. The PDF: print styles switched on at paper width (media rules toggled, `html` width set), boxes, borders, words, pictures and SVGs noted down, pages broken between lines and table rows (forced breaks honoured), page put back, all in one go; then drawn page by page onto canvases (200 dpi JPEG) into a hand-made PDF. CSS `::before`/`::after` content isn't drawn (list bullets are) |
| `js/slprint.js` | `SetlistPrint`: the printed setlist page. The sheet is a real Letter page on screen (zoomed down on phones); `fit()` sizes the songs to fill it from fixed page numbers (never re-measure in `beforeprint`: print styles may be on), long titles shrink on their own and then wrap. Its own painter draws the PDF page (for the encore and break rules CSS draws), then `PrintShare` shares it. `Setlist.printSize` is no longer used for printing |
| `js/songs.js` | `Songs`: band song catalog in `bandSongs/{id}` (`title, ownerUid, memberUids`; memberUids kept current like Band Docs via `Cloud.bandUids()`) and the Songs page (`#/songs`). The Setlist card (show days) taps these; print at `#/setlist/<dayId>` |
| `js/savedsets.js` | `SavedSets`: saved setlists in `bandSetlists/{id}` (`name`, `data` = list as JSON, `memberUids` like Songs) and their pages (`#/setlists`, `#/setlists/<id>`, a tab on Songs). A set `{ id, name, setlist, saved: true }` uses the same editor as a show day: in `app.js`, `slOn()` is whichever is open. Shows get copies, never links |
| `js/viewers.js` | `Viewers`: view-only people. `tourViews/{tourId}` holds a filtered copy (`Share.payload`) plus `viewerUids`/`viewers`/`invites`, `opts` (what's ticked) and `made` (the opts `data` was built with; rules require `made == opts`). **Never put viewers in `tours/*.members`**: that list shares docs, songs, setlists and photos. Editors' devices refresh the copy; viewers open `#/view/<tourId>` (same screens as live links, `Live.kind === 'view'`) |
| `js/profiles.js` | `Profiles`: profile pictures in `profiles/{uid}` (`photo` = 256 px JPEG data URL ≤60,000 chars, `memberUids` kept current like Songs). `Profiles.avatar(uid, name, cls)` renders any avatar; they're filled in place on updates, never by redrawing the page. Set on the Account page |
| `js/memories.js` | `Memories`: photos, blurbs, bits and notes per tour (`#/memories`, and a box on day pages) in `tours/{id}/memories` (posts, with small thumbnails inside) and `tours/{id}/photos` (the photos, shrunk on the device). Keyed by **date**, not day id. Tour members, plus the tour's viewers while **Memories** is ticked for them (`opts.memories` in `tourViews`, off by default; `Live.memories` on their screens; the rules check it). **Never** in share links, print or backups. `limits.photos` (300 per tour) protects the free plan's 1 GiB, which tours and docs share |
| `js/showflyer.js` | `ShowFlyer`: the show's flyer at the top of its day page, in `tours/{id}/flyers/{dayId}` (one shrunk JPEG per show), and the whole tour's on the front page, in `flyers/tour`. The band changes it, viewers always see it, share links and print never do. Not referenced from the day. Uses `Memories.shrink` and its full-screen view. Not `js/flyer.js`, which reads dates off flyers |
| `js/rider.js` | `Rider`: the band rider in `bandRider/{id}` (`data` = JSON sections, `memberUids` like Songs; newest wins), set up in the Docs page's Rider box by AI scan or typing, always through its editor. Shows use it with their own date, place and times on top; a changed show keeps a copy in `day.settlement.rider` (in `settlement` so every app version strips it from shares; **never make it a default field**, that changes every day's sync hash). Print at `#/rider/<dayId>`, or `#/rider/band` with no show on it; `ShowDay.advanceEmail(day, to, { rider })` puts it in the email. Never commit the band's contact details |
| `js/inputlist.js` | `InputList`: the edited input list in the Docs page's Input list box (table, AI scan, print at `#/inputlist/<docId>`). Stored as `content` on its `bandDocs` record by `Docs.saveContent` |
| `js/stageplot.js` | `StagePlot`: the drag-and-drop stage plot in the Docs page's Stage plot box (SVG, 1000 × 620 units, audience at the bottom). Same storage as the input list. The editor is a layer on `<body>`, outside `#app`, so redraws can't interrupt a drag. Starts from the rider's Band & Crew lines. pdf.js (jsDelivr) loads only for tracing an uploaded PDF. Print at `#/stageplot/<docId>` (landscape, `@page wide`) |
| `js/settlesheet.js` | `SettleSheet`: printable settlement at `#/settlement/<dayId>` (band copy) and `/venue` (venue copy: **never** expenses, night total, card fees, merch net or notes). Numbers from `ShowDay.settle`; not reachable from shared tours |
| `js/venues.js` | `Venues`: venue memory. Finds earlier shows at a day's venue across `Store.ownTours()` (names match **and** pins within 500 m, else same city) and copies chosen details in, with undo. Nothing extra is stored. Card: `Views.venueMemory` in `#venue-memory`. Don't use `Store.day()` for lookups: it switches the current tour |
| `js/flyer.js` | `Flyer`: Gemini via Firebase AI Logic. `Flyer.ask(prompt, schemaFn, parts)` and `Flyer.prepare(file)` are the shared AI helpers. Models in `MODELS` (strong first, then a fast fallback with a timeout) |
| `js/advance.js` | Scan an advance email (screenshots or PDF), then a review panel, then apply to the day |
| `js/showday.js` | `ShowDay`: advance checklist + advance email, settlement math, tour P&L, weather (Open-Meteo, no key), receipt scanning, guest list message |
| `js/maps.js` | Leaflet + OSM tiles, Nominatim geocoding, Photon autocomplete, OSRM routes, Google/Apple/Waze links |
| `js/daysheet.js` | Running order + printable day sheet HTML |
| `js/upnext.js` | `UpNext`: the Up next bar on the page of the day that's happening (band, viewers and live links). `UpNext.at(day, now, opts)` is the pure part; uses the device's clock and time zone, redraws every 10 s, stores nothing. "Leave by" is load in minus the drive from the previous stop, band only (`day.route` isn't shared) |
| `js/advboard.js` | `AdvBoard`: the Advance overview at `#/advance` and its line on the front page: upcoming shows with open checklist items or missing basics, soonest first. Ticks the shows' own checklists. Not reachable from shared tours |
| `js/tourbook.js` | `TourBook`: printable booklet at `#/print-book` (cover, at a glance, contacts, lodging, day sheets). Works on trimmed copies of days, so unticked things are off the day sheets too. Never settlement or expenses |
| `js/views.js`, `js/liveviews.js` | HTML string renderers (escape everything with `e()`) |
| `js/app.js` | Hash router + event delegation. Day inputs use `data-bind="path"` and write straight into the day object. `rerenderSection(name)` re-renders one card and keeps focus |
| `sw.js` | Offline cache. **Bump `CACHE` (`rematch-tour-vN`) and add new JS files to `SHELL`** when shipping. Installs fetch with `cache: 'reload'` (Pages allows 10-minute-old copies); the page reloads itself if just opened, else shows a Refresh bar (end of `app.js`) |
| `desktop/` | Electron wrapper. Since 1.7 it **loads https://tm.rematchtheband.com** (so web pushes reach the desktop app and App Check works); the copy made by `scripts/copy-web.js` is only a fallback for a first launch with no connection. `preload.js` moves data from the old file:// app once (flag `moved-to-site.json` in userData). `RT_USER_DATA` / `RT_SITE` env vars point tests at a throwaway profile / another site. Bump `version` in `desktop/package.json` only when `main.js`/`preload.js` change |
| `firestore.rules` | Security rules. **Publishing is manual** in the Firebase console (Firestore → Rules); keep this file and the console in sync |

## Firebase (project `rematch-tour-d8c2a`, free Spark plan, no billing)

- Auth: Email/Password, Google, and Anonymous (anonymous is used for live links when signed out).
- Authorized domains include `tm.rematchtheband.com` and `mikefromrematch.github.io`.
- Firestore: `tours`, `tours/*/days`, `tours/*/flyers` (show flyers; members write, viewers get), `tours/*/memories` and `tours/*/photos` (Memories: people change only their own posts, the tour's owner can delete any; viewers are let in by `tourViews` `opts.memories`), `liveTours`, `bandDocs`, `bandDocs/*/chunks`, `publicDocs` (venue-link lookup, get only), `bandSongs` (song catalog; any reader can rename or delete), `bandSetlists` (saved setlists; any reader can edit or delete), `bandRider` (the band rider; any reader can edit), `tourViews` (filtered tour copies for viewers; tour editors manage them), `profiles` (profile pictures; only that person can change theirs). Rules: members only; any member can invite or add one person at a time as an editor, only the owner removes members; invites need a verified email; admin (verified `mike@rematchtheband.com`) can read and edit everything but can't delete others' tours or change the owner.
- AI Logic: Gemini Developer API (free). **App Check is enforced for AI Logic (since 2026-12-16; Firebase would have forced it on 2027-01-21); replay protection off.** The web app runs App Check with reCAPTCHA Enterprise, now called Fraud Defense (key "Rematch Tour web" in the project's Cloud console; Firebase no longer accepts classic v3 keys; free up to 10k assessments/month; `RECAPTCHA_SITE_KEY` in `js/firebase-config.js`, started in `Live.init`; AI calls wait on `Live.appCheckReady()`). On localhost it uses a debug token (register it in Firebase console → App Check). The desktop app gets tokens too, because it loads the real site (only its offline file:// fallback can't). Enforce App Check only for AI Logic, **never for Firestore or Auth** (that would break Electron and live links).
- **Cloud Storage is not available on Spark**, so files must live in Firestore (chunked) or the plan has to change.

## Security

- The Firebase `apiKey` is public by design (GitHub secret scanning flags it). Protection comes from the rules. Open TODO: restrict the key in Google Cloud to the APIs the app uses (don't add referrer restrictions, because that breaks Electron).
- Never commit secrets. The repo is **public**.

## Testing (how it's been done)

- There's no test suite. Serve the folder (`python3 -m http.server`) and drive it with Playwright. Block service workers in tests (`service_workers='block'`), or the SW fetches Firebase itself and bypasses route mocks.
- Fake Firebase modules: serve stand-ins for `https://www.gstatic.com/firebasejs/12.6.0/firebase-*.js` (app/auth/firestore/ai) via route interception. Mock `api.open-meteo.com`, `photon.komoot.io` and `nominatim` too.
- Real-Firebase tests: use origins `https://rematch-tour-d8c2a.web.app` / `.firebaseapp.com` (empty Hosting 404 pages) so the user's real localStorage on tm.rematchtheband.com is never touched. Load the app JS from `https://cdn.jsdelivr.net/gh/mikefromrematch/Rematch-Tour@<commit>/js/…`. Create throwaway test accounts only with Mike's OK, and delete them after.
- Rules + multi-user tests without touching production: run the Firebase emulators (Auth 9099, Firestore 8080) with `firestore.rules`, and route-intercept `firebase-firestore.js` / `firebase-auth.js` with a shim module that re-exports the real SDK (`…?real`) and calls `connectFirestoreEmulator` / `connectAuthEmulator`. Needs Java 21+ and Node for `firebase-tools`.
- Check the phone layout at about 390px wide, and the print layout (`emulate_media('print')` → PDF). The empty `@page` margin boxes in `css/print.css` are what keep the browser's date, title, link and page number off the paper: `page.pdf()` never shows those, only a real `window.print()` does (Chrome with `--kiosk-printing`).

## Conventions

- Mobile-first; dark UI; accent blue `--accent`; headings in Oswald.
- AI or imported data always goes through a **review step** before it's saved.
- Changes from the cloud apply in place (same day object) so open inputs stay bound; don't re-render while the user is typing (`cloudRerender`).
- Commits end with the Co-Authored-By line. Deploys: pushing to `main` deploys Pages (separate build and deploy jobs; that fixed the "No artifacts named github-pages" failures); desktop builds run via the "Build desktop apps" workflow (`workflow_dispatch`) and the installers show up as run artifacts.

## Planned next

Band Docs (`docs/plans/band-docs.md`) is built. Remaining open items are listed at the end of that plan.
