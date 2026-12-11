/* Builds the combined running order and the printable day sheet. */
(function () {
  const FIXED = [
    ['loadIn', 'Load In'],
    ['soundcheck', 'Sound Check'],
    ['doors', 'Doors'],
    ['curfew', 'Curfew'],
  ];

  // One sorted list of everything happening today.
  function timeline(day) {
    const items = [];
    FIXED.forEach(([k, label]) => { if (day.times[k]) items.push({ time: day.times[k], label, kind: k }); });
    day.schedule.forEach((s) => { if (s.time || s.label) items.push({ time: s.time, label: s.label || 'Untitled', kind: 'custom' }); });
    day.sets.forEach((s) => {
      if (!s.start && !s.band) return;
      const end = s.end ? ` – ${U.fmtTime(s.end)}` : '';
      items.push({ time: s.start, label: s.band || 'TBA', kind: s.us ? 'set-us' : 'set', endText: end });
    });
    return items.sort((a, b) => U.timeKey(a.time) - U.timeKey(b.time));
  }

  function setLength(s) {
    if (!s.start || !s.end) return '';
    let m = U.timeKey(s.end) - U.timeKey(s.start);
    if (m <= 0) return '';
    return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}` : `${m} min`;
  }

  const TYPE_LABEL = { show: 'Show Day', travel: 'Travel Day', off: 'Day Off' };

  function sheet(day, opts = {}) {
    const e = U.esc;
    const s = Store.settings();
    const tour = Store.tour();
    const days = Store.days();
    const n = days.findIndex((d) => d.id === day.id) + 1;
    const tl = timeline(day);
    const v = day.venue, h = day.hotel;
    const prev = Store.previousStop(day);
    const total = day.expenses.reduce((a, x) => a + (Number(x.amount) || 0), 0);

    const block = (title, body) => body ? `<section class="ds-block"><h3>${title}</h3>${body}</section>` : '';
    const lines = (arr) => arr.filter(Boolean).map((x) => `<div>${x}</div>`).join('');

    const venueBody = (v.name || v.address || v.phone || v.capacity || v.ages) ? lines([
      v.name && `<strong>${e(v.name)}</strong>`,
      v.address && e(v.address),
      v.phone && `Phone: ${e(v.phone)}`,
      [v.capacity && `Cap: ${e(v.capacity)}`, v.ages && `Ages: ${e(v.ages)}`].filter(Boolean).join(' · '),
    ]) : '';

    const hotelBody = (h.name || h.address) ? lines([
      h.name && `<strong>${e(h.name)}</strong>`,
      h.address && e(h.address),
      h.phone && `Phone: ${e(h.phone)}`,
      h.confirmation && `Conf #: ${e(h.confirmation)}`,
      h.checkIn && `Check-in: ${e(U.fmtTime(h.checkIn))}`,
    ]) : '';

    let travelBody = '';
    if (prev && v.lat != null) {
      const r = day.route && day.route.key === U.routeKey(prev, v) ? day.route : null;
      travelBody = lines([
        `From <strong>${e(prev.label || 'previous stop')}</strong>${prev.day ? ` (${e(U.fmtDate(prev.day.date))})` : ''}`,
        r && r.distance ? `${U.fmtDistance(r.distance)} · approx. ${U.fmtDuration(r.duration)} drive` : '',
      ]);
    }

    const tlBody = tl.length ? `<table class="ds-table ds-tl">${tl.map((i) => `
      <tr class="${i.kind.startsWith('set') ? 'is-set' : ''} ${i.kind === 'set-us' ? 'is-us' : ''} ${['loadIn', 'curfew'].includes(i.kind) ? 'is-key' : ''}">
        <td class="t">${e(U.fmtTime(i.time)) || '—'}</td>
        <td>${i.kind.startsWith('set') ? '<span class="tag">SET</span> ' : ''}${e(i.label)}${i.endText ? `<span class="muted">${e(i.endText)}</span>` : ''}</td>
      </tr>`).join('')}</table>` : '';

    const contactsBody = day.contacts.length ? `<table class="ds-table">${day.contacts.map((c) => `
      <tr><td class="role">${e(c.role)}</td><td><strong>${e(c.name)}</strong></td><td>${e(c.phone)}</td><td class="email">${e(c.email)}</td></tr>`).join('')}</table>` : '';

    const setsBody = day.sets.length ? `<table class="ds-table">${[...day.sets].sort((a, b) => U.timeKey(a.start) - U.timeKey(b.start)).map((x) => `
      <tr class="${x.us ? 'is-us' : ''}"><td class="t">${e(U.fmtTime(x.start))}${x.end ? ' – ' + e(U.fmtTime(x.end)) : ''}</td><td><strong>${e(x.band)}</strong></td><td class="muted">${e(setLength(x))}</td></tr>`).join('')}</table>` : '';

    const expBody = opts.expenses && day.expenses.length ? `<table class="ds-table">${day.expenses.map((x) => `
      <tr><td>${e(x.category)}</td><td>${e(x.description)}</td><td>${e(x.paidBy)}</td><td class="amt">${U.money(x.amount)}</td></tr>`).join('')}
      <tr class="total"><td colspan="3">Total</td><td class="amt">${U.money(total)}</td></tr></table>` : '';

    return `
    <article class="daysheet">
      <header class="ds-head">
        <img src="assets/logo-black.png" alt="${e(s.bandName)}" class="ds-logo">
        <div class="ds-title">
          <div class="ds-tour">${e(tour.name)}${n ? ` · Day ${n} of ${days.length}` : ''}</div>
          <h1>${e(U.fmtDateLong(day.date))}</h1>
          <h2>${e(day.city || '')}${day.city && v.name ? ' — ' : ''}${e(v.name || '')}</h2>
          <div class="ds-type">${TYPE_LABEL[day.type] || ''}</div>
        </div>
      </header>
      <div class="ds-grid">
        <div class="ds-col">
          ${block('Schedule', tlBody)}
          ${block('Set Times', setsBody)}
          ${block('Notes', day.notes ? `<div class="ds-notes">${e(day.notes)}</div>` : '')}
          ${block(`Guest List${day.guests && day.guests.length ? ` (${ShowDay.guestCount(day)}${day.guestCap ? ' / ' + e(day.guestCap) : ''})` : ''}`, (day.guests || []).filter((g) => g.name.trim()).length
            ? `<table class="ds-table">${day.guests.filter((g) => g.name.trim()).map((g) => `<tr><td><strong>${e(g.name)}</strong>${Number(g.plus) ? ` +${e(g.plus)}` : ''}</td><td class="muted">${e(g.note)}</td></tr>`).join('')}</table>` : '')}
        </div>
        <div class="ds-col">
          ${block('Venue', venueBody)}
          ${block('Weather', ShowDay.weatherLine(day) ? `<div>${e(ShowDay.weatherLine(day))}</div>` : '')}
          ${block('Travel', travelBody)}
          ${block('Lodging', hotelBody)}
        </div>
      </div>
      ${block('Day of Show Contacts', contactsBody)}
      ${block('Expenses', expBody)}
      ${opts.expenses && day.settlement && ShowDay.settle(day).hasDeal ? block('Settlement', `<div class="ds-settle">${ShowDay.settlementSummary(day)}</div>`) : ''}
      <footer class="ds-foot">${e(s.bandName)} · printed ${e(new Date().toLocaleString())}</footer>
    </article>`;
  }

  window.DaySheet = { timeline, sheet, setLength, FIXED, TYPE_LABEL };
})();
