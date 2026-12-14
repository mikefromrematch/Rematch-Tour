/* Tour book (#/print-book): cover, at a glance, contacts, lodging and day sheets in one printable
 * booklet. Built fresh from the tour each time. Settlement and expenses are never in it. */
(function () {
  const e = U.esc;
  const SECTIONS = [
    ['glance', 'At a glance'], ['contacts', 'Contacts'], ['lodging', 'Lodging'], ['confirmation', 'Hotel confirmation numbers'],
    ['notes', 'Notes'], ['guests', 'Guest lists'], ['sheets', 'Day sheets'],
  ];
  const DEFAULTS = { glance: true, contacts: true, lodging: true, confirmation: false, notes: true, guests: false, sheets: true };
  let range = { tour: null, from: '', to: '' };

  const opts = () => Object.assign({}, DEFAULTS, Store.ownSettings().tourBook || {});
  function setOpt(key, on) {
    Store.ownSettings().tourBook = Object.assign(opts(), { [key]: on });
    Store.save(true);
  }
  function dates() {
    if (range.tour !== Store.tour().id) range = { tour: Store.tour().id, from: '', to: '' };
    return range;
  }
  function setRange(from, to) { Object.assign(dates(), { from, to }); }
  function days() {
    const r = dates();
    return Store.days().filter((d) => (!r.from || d.date >= r.from) && (!r.to || d.date <= r.to));
  }

  // A copy of the day without what's unticked, so the day sheets leave it out too.
  function trimmed(d, o) {
    const x = Object.assign({}, d, { hotel: Object.assign({}, d.hotel) });
    if (!o.contacts) x.contacts = [];
    if (!o.notes) x.notes = '';
    if (!o.guests) { x.guests = []; x.guestCap = ''; }
    if (!o.lodging) Object.assign(x.hotel, { name: '', address: '', phone: '', checkIn: '', confirmation: '' });
    if (!o.confirmation) x.hotel.confirmation = '';
    return x;
  }

  const short = (d) => U.fmtDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' });
  const place = (d) => [d.city, d.type === 'show' ? d.venue.name : DaySheet.TYPE_LABEL[d.type]].filter(Boolean).join(' · ');
  const page = (cls, title, body) => `<section class="tb-page ${cls}"><h2 class="tb-h">${title}</h2>${body}</section>`;

  function people() {
    const typed = (Store.settings().members || '').split(',').map((x) => x.trim()).filter(Boolean);
    return typed.length ? typed : Object.values(Store.tour().members || {}).map((m) => m.name).filter(Boolean);
  }

  function cover(list) {
    const year = { month: 'long', day: 'numeric', year: 'numeric' };
    const a = list[0].date, b = list[list.length - 1].date;
    const shows = list.filter((d) => d.type === 'show').length;
    const who = people();
    return `<section class="tb-page tb-cover">
      <img src="assets/logo-black.png" alt="${e(Store.settings().bandName)}" class="tb-logo">
      <h1>${e(Store.tour().name)}</h1>
      <div class="tb-dates">${e(U.fmtDate(a, year))}${a === b ? '' : ` – ${e(U.fmtDate(b, year))}`}</div>
      <div class="tb-count">${list.length} date${list.length === 1 ? '' : 's'} · ${shows} show${shows === 1 ? '' : 's'}</div>
      ${who.length ? `<div class="tb-who">${who.map(e).join(' · ')}</div>` : ''}
      <div class="tb-made">Printed ${e(U.fmtDate(U.today(), year))}</div>
    </section>`;
  }

  function drive(d) {
    const key = U.routeKey(Store.previousStop(d), d.venue);
    const r = key && d.route && d.route.key === key ? d.route : null;
    return r && r.distance ? `${U.fmtDistance(r.distance)}, ${U.fmtDuration(r.duration)}` : '';
  }
  function glance(list) {
    return page('tb-glance', 'At a Glance', `<table class="ds-table"><thead><tr><th>Date</th><th>Where</th><th>Load in</th><th>Doors</th><th>Our set</th><th>Drive</th></tr></thead><tbody>${list.map((d) => {
      const us = d.sets.find((s) => s.us);
      return `<tr><td class="t">${e(short(d))}</td><td><strong>${e(d.city || 'City TBA')}</strong><div class="muted">${d.type === 'show' ? e(d.venue.name || 'Venue TBA') : DaySheet.TYPE_LABEL[d.type]}</div></td>
        <td>${e(U.fmtTime(d.times.loadIn))}</td><td>${e(U.fmtTime(d.times.doors))}</td><td>${us ? e(U.fmtTime(us.start)) : ''}</td><td>${e(drive(d))}</td></tr>`;
    }).join('')}</tbody></table>`);
  }

  function contacts(list) {
    const has = list.filter((d) => d.contacts.some((c) => c.name || c.phone || c.email));
    return has.length ? page('tb-contacts', 'Contacts', has.map((d) => `<div class="tb-group"><h3>${e(short(d))} <span>${e(place(d))}</span></h3>
      <table class="ds-table">${d.contacts.map((c) => `<tr><td class="role">${e(c.role)}</td><td><strong>${e(c.name)}</strong></td><td>${e(c.phone)}</td><td class="email">${e(c.email)}</td></tr>`).join('')}</table></div>`).join('')) : '';
  }

  function lodging(list) {
    const has = list.filter((d) => d.hotel.name || d.hotel.address);
    return has.length ? page('tb-lodging', 'Lodging', has.map((d) => {
      const h = d.hotel;
      const line = [h.phone, h.checkIn && `Check-in ${U.fmtTime(h.checkIn)}`, h.confirmation && `Conf # ${h.confirmation}`].filter(Boolean).join(' · ');
      return `<div class="tb-group"><h3>${e(short(d))} <span>${e(d.city)}</span></h3><div><strong>${e(h.name)}</strong></div><div>${e(h.address)}</div>${line ? `<div class="muted">${e(line)}</div>` : ''}</div>`;
    }).join('')) : '';
  }

  function book() {
    const o = opts();
    const list = days().map((d) => trimmed(d, o));
    if (!list.length) return '<div class="empty">There are no dates in that range.</div>';
    return [
      cover(list),
      o.glance ? glance(list) : '',
      o.contacts ? contacts(list) : '',
      o.lodging ? lodging(list) : '',
      o.sheets ? list.map((d) => DaySheet.sheet(d)).join('') : '',
    ].join('');
  }

  function screen() {
    const o = opts();
    const r = dates();
    return `
    <div class="print-toolbar tb-bar no-print">
      <a class="btn btn-ghost" href="#/">‹ Back</a>
      <button class="btn btn-primary" data-act="do-print">Print or save as PDF</button>
      <div class="tb-tools">
        <div class="tb-ticks">${SECTIONS.map(([k, label]) => `<label class="chk"><input type="checkbox" data-book="${k}" ${o[k] ? 'checked' : ''}> ${label}</label>`).join('')}</div>
        <div class="tb-range">
          <label class="fld"><span>From</span><input type="date" data-book-date="from" value="${e(r.from)}"></label>
          <label class="fld"><span>To</span><input type="date" data-book-date="to" value="${e(r.to)}"></label>
          <button class="btn btn-sm" data-act="book-today">From today</button>
          <button class="btn btn-sm" data-act="book-all">All dates</button>
        </div>
      </div>
    </div>
    <div class="sheets" id="tour-book"></div>`;
  }

  // Redraw the pages only, so the date boxes keep their place.
  function draw() {
    const host = document.getElementById('tour-book');
    if (!host) return;
    host.innerHTML = book();
    const r = dates();
    document.querySelectorAll('[data-book-date]').forEach((x) => { if (x !== document.activeElement) x.value = r[x.dataset.bookDate]; });
    const print = document.querySelector('.print-toolbar [data-act=do-print]');
    if (print) print.disabled = !days().length;
  }

  window.TourBook = { screen, draw, days, dates, setOpt, setRange };
})();
