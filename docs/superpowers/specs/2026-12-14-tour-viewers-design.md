# Viewers on tours: short design

Date: 2026-12-14. Status: approved by Mike ("Yes, build it").

## Why

Some people should see a tour by signing in, without a link and without being able to change it.

## Approaches

1. **Viewers get their own filtered copy (picked).** `tourViews/{tourId}`. What's unticked never reaches them.
2. Viewers read the real tour with editing off: they could get at settlement and expenses.

## Design

- **Data:** `tourViews/{tourId}` = `{ name, data, opts, made, viewerUids, viewers, invites, updatedAt }`. `data` is `Share.payload` (as on live links) as JSON, without `updatedAt` stamps and with days in a fixed order.
- **Viewers are never in `tours/*.members`**, so Band Docs, songs, saved setlists and photos (all shared through `Cloud.bandUids()`) stay away from them, including on old app versions.
- **`made` = the options `data` was built with.** The rules demand `made == opts`, so a device with outdated options can't put back something that was unticked.
- **Who manages:** anyone who can edit the tour adds and removes viewers and sets the options. Viewers can leave.
- **Joining:** people from your other tours are added straight away; others by email invite, joining when they sign in with that (verified) email.
- **Upkeep:** every editor's device refreshes the copy after tour changes, only when its own version changed and differs from what's stored, and only once the tour's dates have loaded.
- **Band & Crew:** Editor / Viewer buttons on known people, a role choice on the invite form, viewers listed with a badge, and **Viewers can see** ticks (setlist, contacts, notes, lodging on; confirmation numbers, expenses, guests off).
- **Viewer side:** `#/view/<tourId>/…` uses the live-link screens with Dates, Today, Tours and the account button. Listed on Tours as **View only**, and on the home page when they have no dates of their own.
- Deleting a tour deletes the copy.
- Without the new rules, the viewer controls stay hidden and everything else works.

## Non-goals

One-tap switch between roles, different ticks per viewer, notifications. Viewers of a tour can technically read each other's name and email.
