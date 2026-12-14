# Profile pictures: short design

Date: 2026-12-14. Status: approved by Mike ("Yes, build it").

## Why

Let people put a face on their account, in place of the first-initial circle.

## Approaches

1. **A small profile record per person (picked).** `profiles/{uid}` holds a shrunken JPEG as text. Works on the free plan, syncs, and works offline. Needs one rules addition.
2. Google account photos: leaves out email sign-ins.
3. Inside each tour's member list: a copy per tour, and heavier tour syncs.
4. Cloud Storage: not on the free plan.

## Design

- **Account page:** **Add photo** (or **Change photo** / **Remove**). Picking an image shows a preview with **Save photo** / **Cancel**. Center-cropped to a 256 px square JPEG on the device; nothing is uploaded before Save.
- **Shown:** Account page, Band & Crew list, and a small circle in the top bar instead of the word "Account". No photo: the initial, as now.
- **Data:** `profiles/{uid}`: `{ photo, memberUids, updatedAt }`. `photo` is a `data:image/jpeg;base64,…` string, 60,000 characters at most. `memberUids` = that person plus everyone on their tours (`Cloud.bandUids()`), kept current by their own device, like Songs.
- **Who sees it:** people on a tour with you, and the admin. Never in live links or print.
- **Who changes it:** only you. The admin can also delete one.
- **Offline:** a saved photo shows at once and uploads when there's a connection.

## Non-goals

Adjusting the crop; photos next to "Paid by"; importing the Google photo; changing display names.

## Rollout

Rules first: Mike publishes `firestore.rules` in the console before the code is pushed.
