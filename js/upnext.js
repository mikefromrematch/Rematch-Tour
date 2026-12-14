/* "Up next" on the page of the day that's happening: what's next and how long until then.
 * Worked out from the running order with the device's clock; nothing is stored. */
(function () {
  const e = U.esc;
  const MIN_DRIVE = 10 * 60;   // shorter hops don't get a leave time

  // Minutes since the day's own midnight, so it carries on after midnight like the running order.
  function minutes(day, now) {
    const days = Math.round((U.parseDate(U.ymd(now)) - U.parseDate(day.date)) / 864e5);
    return days * 1440 + now.getHours() * 60 + now.getMinutes();
  }
  function span(m) {
    const h = Math.floor(m / 60), r = m % 60;
    return [h && `${h} hr`, (r || !h) && `${r} min`].filter(Boolean).join(' ');
  }
  const clock = (m) => U.fmtTime(`${U.pad(Math.floor(m / 60) % 24)}:${U.pad(m % 60)}`);

  // { what, when, head, time, then, now, us } or null. opts: drive (seconds to the venue), viewer.
  function at(day, date, opts = {}) {
    const now = minutes(day, date);
    if (now < 0 || now >= 1440 + 360) return null;
    const items = DaySheet.timeline(day).filter((x) => x.time).map((x) => ({ ...x, at: U.timeKey(x.time) }));
    // Set ends aren't on the running order's items, so take them from the sets.
    const sets = day.sets.filter((s) => s.start).map((s) => {
      const from = U.timeKey(s.start);
      const after = items.filter((x) => x.at > from).map((x) => x.at);
      const to = s.end && U.timeKey(s.end) > from ? U.timeKey(s.end) : Math.min(from + 60, ...after);
      return { us: s.us, band: s.band || 'TBA', from, to, end: s.end };
    });
    const loadIn = day.times.loadIn && U.timeKey(day.times.loadIn);
    if (loadIn && !opts.viewer && opts.drive >= MIN_DRIVE) {
      const leave = Math.floor((loadIn - opts.drive / 60) / 5) * 5;
      if (leave > 0) items.push({ at: leave, kind: 'leave', label: 'Leave' });
    }
    items.sort((a, b) => a.at - b.at);
    const ours = (label) => (opts.viewer ? `${label} on` : "You're on");
    const then = (x) => (x ? `Then ${x.kind === 'set-us' && !opts.viewer ? 'your set' : x.label} ${clock(x.at)}` : '');
    const made = (r) => ({ now: '', us: false, ...r, head: `${r.what} ${r.when}` });

    const playing = sets.filter((s) => s.from <= now && now < s.to);
    const us = playing.find((s) => s.us);
    const next = items.filter((x) => x.at > now);
    if (us) return made({ what: ours(us.band), when: 'now', time: us.end ? `until ${U.fmtTime(us.end)}` : '', then: then(next[0]), us: true });
    const starting = items.find((x) => x.at === now && x.kind !== 'set');
    const x = starting || next[0];
    if (!x) return null;
    const other = playing.find((s) => !s.us);
    return made({
      what: x.kind === 'set-us' ? ours(x.label) : x.label,
      when: starting ? 'now' : `in ${span(x.at - now)}`,
      time: x.kind === 'leave' ? `by ${clock(x.at)} for load in · ${U.fmtDuration(opts.drive)} drive, no stops` : clock(x.at),
      then: then(next[starting ? 0 : 1]),
      now: other ? `On now: ${other.band}${other.end ? ` until ${U.fmtTime(other.end)}` : ''}` : '',
      us: x.kind === 'set-us',
    });
  }

  /* ---------- On the page ---------- */
  let shown = null;
  function driveTo(day) {
    const key = U.routeKey(Store.previousStop(day), day.venue);
    return key && day.route && day.route.key === key ? Number(day.route.duration) || 0 : 0;
  }
  function inner(day) {
    const viewer = !!Live.viewing;
    const r = at(day, new Date(), { viewer, drive: viewer ? 0 : driveTo(day) });
    if (!r) return '';
    const small = [r.now, r.then].filter(Boolean).join(' · ');
    return `<div class="un ${r.us ? 'is-us' : ''}">
      <div class="un-k">Up next</div>
      <div class="un-main"><span class="un-what">${e(r.what)}</span> <span class="un-when">${e(r.when)}</span></div>
      ${r.time ? `<div class="un-time">${e(r.time)}</div>` : ''}
      ${small ? `<div class="un-then small muted">${e(small)}</div>` : ''}
    </div>`;
  }
  function bar(day) { shown = day; return `<div id="up-next">${inner(day)}</div>`; }
  function refresh(day) {
    const el = document.getElementById('up-next');
    if (day) shown = day;
    if (!el || !shown) return;
    const html = inner(shown);
    if (el.dataset.was !== html) { el.innerHTML = html; el.dataset.was = html; }
  }
  setInterval(refresh, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

  window.UpNext = { at, bar, refresh };
})();
