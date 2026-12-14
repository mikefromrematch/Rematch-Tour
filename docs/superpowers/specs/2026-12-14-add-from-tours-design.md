# Add people from your other tours: short design

Date: 2026-12-14. Status: approved by Mike ("Yes, build it").

## Why

Re-inviting the same band by email on every tour is slow. The app already knows who they are.

## Approaches

1. **People from your own tours (picked).** Names and emails come from tours already on the device. No rules change.
2. A directory of everyone signed up. Sign-up is open to anyone, so a stranger could look people up. Needs new rules.

## Design

- **Tours → Band & Crew** gets **Add from your tours**: everyone on your other tours who isn't on this one or already invited, by name, each with **Add**. Hidden when there's nobody.
- **Owner (or admin):** Add puts them on as an editor right away.
- **Editor:** the rules don't let editors change members, so Add sends the normal invite to their known email. People with no email on record aren't listed for editors.
- Tours the admin only opened don't count as "your tours".
- Email invites stay for anyone new.

## Non-goals

Search, adding to several tours at once, roles, notifying the person.

## Plan

`Cloud.knownPeople(t)` and `Cloud.addPerson(t, uid)` in `js/cloud.js`; list in `Views.membersCard`; `add-member` action in `js/app.js`; sw v23; docs. Test: `add_people_test.py` (owner, editor, admin, outsider against the real rules).
