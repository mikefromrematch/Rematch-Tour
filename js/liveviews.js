/* Screens for live sharing: the owner's share panel and the read-only viewer. */
(function () {
  const e = U.esc;
  const link = (p) => Views.link(p);

  const OPT_LABELS = [
    ['setlist', 'Setlist'],
    ['contacts', 'Day-of-show contacts (names, phones, emails)'],
    ['notes', 'Notes'],
    ['lodging', 'Lodging'],
    ['confirmation', 'Hotel confirmation numbers'],
    ['expenses', 'Expenses'],
    ['guests', 'Guest list'],
  ];
  const DEFAULT_OPTS = { setlist: true, contacts: true, notes: true, lodging: true, confirmation: false, expenses: false, guests: false };

  // Viewers sign in, so they can post. Share links can't have this one.
  const VIEW_LABELS = [...OPT_LABELS, ['memories', 'Memories: see every post and photo, and add their own']];

  const optChecks = (attr, o) => (attr === 'viewopt' ? VIEW_LABELS : OPT_LABELS).map(([k, label]) => `
      <label class="chk chk-row"><input type="checkbox" data-${attr}="${k}" ${o[k] ? 'checked' : ''}> ${label}</label>`).join('');

  function opts(tour) {
    // A live link shows exactly what it sends: an option added since it was made is off until ticked.
    if (tour.live) return tour.live.opts || {};
    return Object.assign({}, DEFAULT_OPTS, Store.ownSettings().shareOpts || {});
  }

  function ago(ms) {
    if (!ms) return '—';
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
    return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function statusText(tour) {
    const st = Live.status;
    if (st.state === 'syncing') return '<span class="dot dot-amber"></span> Updating…';
    if (st.state === 'error' || st.state === 'offline') return `<span class="dot dot-red"></span> ${e(st.error)}`;
    return `<span class="dot dot-green"></span> Live · last updated ${e(ago(tour.live && tour.live.syncedAt))}. Changes you make upload automatically.`;
  }

  function sharePanel(tour) {
    if (!Live.configured()) {
      return `<section class="card share-panel">
        <div class="card-h"><h2>Share Tour</h2><button class="x-close" data-act="toggle-share" aria-label="Close">×</button></div>
        <p class="muted">Live links need a one-time Firebase setup. The steps are in the README. Once the Firebase settings are added to <code>js/firebase-config.js</code>, this panel lets you create a link.</p>
      </section>`;
    }
    const o = opts(tour);
    const checks = optChecks('liveopt', o);
    if (!tour.live) {
      return `<section class="card share-panel">
        <div class="card-h"><h2>Share Tour</h2><button class="x-close" data-act="toggle-share" aria-label="Close">×</button></div>
        <p class="muted">Create a live link for <strong>${e(tour.name)}</strong>. Anyone you send it to sees the dates, times, set times, venues, directions and weather, and the page updates as soon as you change something. They can't edit anything.</p>
        <div class="sub-h">Also include</div>
        <div class="chk-list">${checks}</div>
        <div class="btn-row"><button class="btn btn-primary" data-act="live-start">Create live link</button></div>
        <div class="small muted" id="live-status"></div>
      </section>`;
    }
    const url = Live.linkFor(tour);
    return `<section class="card share-panel is-live">
      <div class="card-h"><h2>Live Link</h2><button class="x-close" data-act="toggle-share" aria-label="Close">×</button></div>
      <div class="link-row">
        <input readonly value="${e(url)}" id="live-url" aria-label="Live link">
        <button class="btn btn-primary" data-act="live-copy">Copy</button>
        ${navigator.share ? '<button class="btn" data-act="live-native">Share…</button>' : ''}
      </div>
      <div class="live-status small" id="live-status">${statusText(tour)}</div>
      <div class="sub-h">Viewers can also see</div>
      <div class="chk-list">${checks}</div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="live-sync">Update now</button>
        <button class="btn btn-sm btn-danger" data-act="live-stop">Stop sharing</button>
      </div>
      <p class="small muted">Stop sharing turns this link off for everyone. If you share again later, it creates a new link.</p>
    </section>`;
  }

  /* ---------- Viewer ---------- */
  function banner(meta) {
    return `<div class="viewer-banner">
      <span class="live-pill"><span class="dot dot-green"></span>LIVE</span>
      <span>${e(Store.settings().bandName)} · view only</span>
      <span class="muted" id="viewer-updated">${meta && meta.updatedAt ? 'updated ' + e(ago(meta.updatedAt)) : ''}</span>
    </div>`;
  }

  function viewerOverview(meta) {
    const tour = Store.tour();
    const days = Store.days();
    const today = U.today();
    const shows = days.filter((d) => d.type === 'show').length;
    const range = days.length ? `${U.fmtDate(days[0].date, { month: 'short', day: 'numeric' })} – ${U.fmtDate(days[days.length - 1].date, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'No dates yet';
    return `
    ${banner(meta)}
    <section class="hero">
      <div class="hero-row">${ShowFlyer.pic(ShowFlyer.TOUR)}<div class="hero-side">
      <h1 class="hero-title-static">${e(tour.name)}</h1>
      <div class="hero-sub">${e(range)}</div>
      </div></div>
      <div class="stats">
        <div><strong>${days.length}</strong><span>Dates</span></div>
        <div><strong>${shows}</strong><span>Shows</span></div>
        <div><strong id="tour-miles">—</strong><span>${Store.settings().units === 'km' ? 'Km' : 'Miles'}</span></div>
      </div>
    </section>
    <section class="card">
      <div class="card-h"><h2>Route</h2><span id="tour-route-note" class="muted small"></span></div>
      <div id="tourmap" class="map map-lg"></div>
    </section>
    <section class="day-list">
      ${days.map((d, i) => Views.dayRow(d, i, today)).join('') || '<div class="empty">No dates yet.</div>'}
    </section>
    ${days.length ? `<div class="row-actions"><a class="btn" href="${link('/print-all')}">Print all day sheets</a></div>` : ''}`;
  }

  const info = (label, val) => (val ? `<div class="info-row"><span>${label}</span><div>${val}</div></div>` : '');

  function viewerDay(d, meta) {
    const days = Store.days();
    const i = days.findIndex((x) => x.id === d.id);
    const prev = days[i - 1], next = days[i + 1];
    const v = d.venue, h = d.hotel;
    const card = (title, body) => (body ? `<section class="card"><div class="card-h"><h2>${title}</h2></div>${body}</section>` : '');

    const sets = [...d.sets].sort((a, b) => U.timeKey(a.start) - U.timeKey(b.start));
    const setsBody = sets.length ? `<ol class="timeline">${sets.map((s) => `
      <li class="${s.us ? 'tl-set-us' : ''}"><span class="tl-time">${e(U.fmtTime(s.start)) || '—'}</span>
      <span class="tl-label">${e(s.band || 'TBA')}${s.end ? `<span class="muted">– ${e(U.fmtTime(s.end))}</span>` : ''}</span></li>`).join('')}</ol>` : '';

    let n = 0;
    const setlistBody = d.type === 'show' && d.setlist.length ? `<ol class="sl-view">${d.setlist.map((x) => (
      x.encore ? '<li class="sl-row sl-encore"><span class="sl-enc">Encore</span></li>'
        : x.break ? `<li class="sl-row sl-break"><span class="sl-n"></span><em>${e(x.title)}</em></li>`
          : `<li class="sl-row"><span class="sl-n">${++n}</span> <span class="sl-title">${e(x.title)}</span></li>`)).join('')}</ol>` : '';
    const weatherBody = d.date >= U.today() && ShowDay.hasPlace(d)
      ? `<div id="weather-box">${ShowDay.weatherHTML(d, ShowDay.cachedWeather(d))}</div>` : '';

    const contactsBody = d.contacts.length ? `<div class="list">${d.contacts.map((c) => `
      <div class="contact-card">
        <div><span class="muted small">${e(c.role)}</span><div><strong>${e(c.name)}</strong></div>
          <div class="small muted">${e([c.phone, c.email].filter(Boolean).join(' · '))}</div></div>
        <div class="quick">
          ${c.phone ? `<a class="btn btn-sm" href="${U.telHref(c.phone)}">Call</a><a class="btn btn-sm" href="sms:${e(c.phone.replace(/[^\d+]/g, ''))}">Text</a>` : ''}
          ${c.email ? `<a class="btn btn-sm" href="mailto:${e(c.email)}">Email</a>` : ''}
        </div>
      </div>`).join('')}</div>` : '';

    const venueBody = [
      info('Venue', e(v.name)),
      info('Address', e(v.address)),
      info('Phone', v.phone ? `<a href="${U.telHref(v.phone)}">${e(v.phone)}</a>` : ''),
      info('Capacity', e(v.capacity)),
      info('Ages', e(v.ages)),
    ].join('');

    const hotelBody = [
      info('Hotel', e(h.name)),
      info('Address', e(h.address)),
      info('Phone', h.phone ? `<a href="${U.telHref(h.phone)}">${e(h.phone)}</a>` : ''),
      info('Conf #', e(h.confirmation)),
      info('Check-in', e(U.fmtTime(h.checkIn))),
    ].join('');

    const total = d.expenses.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    const expBody = d.expenses.length ? `<table class="tbl">${d.expenses.map((x) => `
      <tr><td>${e(U.fmtTime(x.time))}</td><td>${e(x.category)}</td><td>${e(x.description)}</td><td>${e(x.paidBy)}</td><td class="amt">${U.money(x.amount)}</td></tr>`).join('')}
      <tfoot><tr><td colspan="4">Total</td><td class="amt">${U.money(total)}</td></tr></tfoot></table>` : '';

    const guests = d.guests.filter((g) => g.name.trim());
    const guestBody = guests.map((g) => `<div class="info-row"><div><strong>${e(g.name)}</strong>${Number(g.plus) ? ` +${e(g.plus)}` : ''}${g.note ? ` <span class="muted small">${e(g.note)}</span>` : ''}</div></div>`).join('');

    const hasPlace = v.lat != null || v.address || h.address || Store.previousStop(d);

    return `
    ${banner(meta)}
    <div class="daynav">
      ${prev ? `<a class="btn btn-ghost" href="${link('/day/' + prev.id)}">‹ ${e(U.fmtDate(prev.date, { month: 'short', day: 'numeric' }))}</a>` : `<a class="btn btn-ghost" href="${link('/')}">‹ All dates</a>`}
      <div class="daynav-mid">
        <div class="daynav-n">Day ${i + 1} of ${days.length}</div>
        <div class="daynav-date">${e(U.fmtDate(d.date, { weekday: 'long', month: 'short', day: 'numeric' }))}</div>
      </div>
      ${next ? `<a class="btn btn-ghost" href="${link('/day/' + next.id)}">${e(U.fmtDate(next.date, { month: 'short', day: 'numeric' }))} ›</a>` : '<span></span>'}
    </div>
    ${UpNext.bar(d)}
    <section class="day-hero type-${d.type}">
      ${ShowFlyer.pic(d)}
      <div class="day-hero-main">
        <h1>${e(d.city) || 'City TBA'}</h1>
        <div class="day-hero-venue">${d.type === 'show' ? e(v.name) : DaySheet.TYPE_LABEL[d.type]}</div>
      </div>
      <div class="day-hero-actions"><a class="btn btn-primary" href="${link('/print/' + d.id)}">Day sheet</a></div>
    </section>
    <div class="day-grid">
      <div class="col">
        ${card('Running Order', Views.timelineHTML(DaySheet.timeline(d)))}
        ${card('Set Times', setsBody)}
        ${card('Setlist', setlistBody)}
        ${card('Day of Show Contacts', contactsBody)}
        ${card('Guest List', guestBody)}
        ${card('Expenses', expBody)}
      </div>
      <div class="col">
        ${card('Venue', venueBody)}
        ${hasPlace ? `<section class="card"><div class="card-h"><h2>Directions</h2></div><div data-section="travel">${Views.travelSection(d)}</div></section>` : ''}
        ${card('Weather', weatherBody)}
        ${card('Lodging', hotelBody)}
        ${card('Notes', d.notes ? `<div class="notes-view">${e(d.notes)}</div>` : '')}
        ${Memories.usable() ? `<section class="card" id="sec-memories"><div class="card-h"><h2>Memories</h2><a class="btn btn-sm" href="${link('/memories')}">See all</a></div>${Memories.dayBox(d)}</section>` : ''}
      </div>
    </div>`;
  }

  function viewerMessage(title, body) {
    return `<div class="viewer-msg"><img src="assets/logo-white.png" alt="Rematch" class="viewer-logo"><h1>${title}</h1><p class="muted">${body}</p></div>`;
  }

  window.LiveViews = { optChecks, sharePanel, statusText, viewerOverview, viewerDay, viewerMessage, ago, DEFAULT_OPTS };
})();
