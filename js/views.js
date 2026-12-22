/* HTML for each screen. Inputs with data-bind="path" write straight into the current day. */
(function () {
  const e = U.esc;
  // Internal links: inside a live view they stay under #/live/<id>.
  const link = (path) => (window.Live && Live.viewing ? `#/${Live.kind}/${Live.viewing}${path}` : `#${path}`);

  const CATEGORIES = ['Gas', 'Food', 'Lodging', 'Tolls', 'Parking', 'Van / Repairs', 'Gear', 'Merch', 'Supplies', 'Other'];
  const ROLES = ['Promoter', 'Venue Manager', 'Production Manager', 'FOH Engineer', 'Monitor Engineer', 'Hospitality', 'Box Office', 'Merch', 'Security', 'Booking Agent', 'Tour Manager'];

  function datalists() {
    const members = Store.settings().members.split(',').map((x) => x.trim()).filter(Boolean);
    return `
      <datalist id="dl-cat">${CATEGORIES.map((c) => `<option value="${e(c)}">`).join('')}</datalist>
      <datalist id="dl-role">${ROLES.map((c) => `<option value="${e(c)}">`).join('')}</datalist>
      <datalist id="dl-members">${members.map((c) => `<option value="${e(c)}">`).join('')}</datalist>
      <datalist id="dl-band"><option value="${e(Store.settings().bandName)}"></datalist>`;
  }

  const field = (label, bind, val, attrs = '') => `
    <label class="fld"><span>${label}</span><input data-bind="${bind}" value="${e(val)}" ${attrs}></label>`;
  const timeField = (label, bind, val) => field(label, bind, val, 'type="time"');

  function dayRow(d, i, today) {
    const keyTimes = [];
    if (d.times.loadIn) keyTimes.push(`Load ${U.fmtTime(d.times.loadIn)}`);
    const us = d.sets.find((s) => s.us);
    if (us && us.start) keyTimes.push(`Set ${U.fmtTime(us.start)}`);
    if (d.times.curfew) keyTimes.push(`Curfew ${U.fmtTime(d.times.curfew)}`);
    const cl = d.checklist && d.checklist.length ? ShowDay.checklistProgress(d) : null;
    if (cl) keyTimes.push(`Advance ${cl.done}/${cl.total}${cl.done === cl.total ? ' ✓' : ''}`);
    const dt = U.parseDate(d.date);
    const cls = ['day-row', 'type-' + d.type, d.date === today ? 'is-today' : '', d.date < today ? 'is-past' : ''].join(' ');
    return `
      <a class="${cls}" href="${link('/day/' + d.id)}">
        <div class="dr-date">
          <span class="dow">${dt.toLocaleDateString(undefined, { weekday: 'short' })}</span>
          <span class="dnum">${dt.getDate()}</span>
          <span class="mon">${dt.toLocaleDateString(undefined, { month: 'short' })}</span>
        </div>
        <div class="dr-main">
          <div class="dr-city">${e(d.city) || '<span class="muted">City TBA</span>'}</div>
          <div class="dr-venue">${d.type === 'show' ? (e(d.venue.name) || '<span class="muted">Venue TBA</span>') : DaySheet.TYPE_LABEL[d.type]}</div>
          ${keyTimes.length ? `<div class="dr-times">${e(keyTimes.join(' · '))}</div>` : ''}
        </div>
        <div class="dr-side"><span class="badge badge-${d.type}">${d.type === 'show' ? 'Show' : d.type === 'travel' ? 'Travel' : 'Off'}</span><span class="dr-n">#${i + 1}</span></div>
      </a>`;
  }

  /* ---------- Overview ---------- */
  function overview() {
    const tour = Store.tour();
    const days = Store.days();
    const today = U.today();
    const shows = days.filter((d) => d.type === 'show').length;
    const spent = days.reduce((a, d) => a + d.expenses.reduce((b, x) => b + (Number(x.amount) || 0), 0), 0);
    const last = days.length ? days[days.length - 1].date : null;
    const nextDate = last ? U.addDays(last, 1) : today;
    const range = days.length ? `${U.fmtDate(days[0].date, { month: 'short', day: 'numeric' })} – ${U.fmtDate(last, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'No dates yet';

    const rows = days.map((d, i) => dayRow(d, i, today)).join('');

    return `
    ${!days.length && Viewers.list.length ? `<section class="card"><div class="card-h"><h2>Tours you can see</h2></div><div class="tour-list">${viewOnly()}</div></section>` : ''}
    <section class="hero">
      <div class="hero-row">${ShowFlyer.pic(ShowFlyer.TOUR)}<div class="hero-side">
      <div class="hero-top">
        <input class="hero-title" data-tbind="name" value="${e(tour.name)}" aria-label="Tour name">
        ${ShowFlyer.add(ShowFlyer.TOUR)}
        <button class="btn ${tour.live ? 'btn-live' : ''}" data-act="toggle-share">${tour.live ? '● Live link' : 'Share tour'}</button>
      </div>
      <div class="hero-sub">${e(range)}</div>
      </div></div>
      <div id="share-host"></div>
      <div class="stats">
        <div><strong>${days.length}</strong><span>Dates</span></div>
        <div><strong>${shows}</strong><span>Shows</span></div>
        <div><strong id="tour-miles">—</strong><span>${Store.settings().units === 'km' ? 'Km' : 'Miles'}</span></div>
        <div><strong>${U.money(spent)}</strong><span>Spent</span></div>
      </div>
    </section>

    ${AdvBoard.line()}

    <section class="card">
      <div class="card-h"><h2>Route</h2><span id="tour-route-note" class="muted small"></span></div>
      <div id="tourmap" class="map map-lg"></div>
    </section>

    <section class="card">
      <div class="card-h"><h2>Add Dates</h2>
        <label class="btn btn-sm">Import from flyer<input type="file" accept="image/*,application/pdf" data-act="flyer" hidden></label>
      </div>
      <div id="flyer-host"></div>
      <form class="add-day" data-form="add-day">
        <label class="fld"><span>Date</span><input type="date" name="date" value="${nextDate}" required></label>
        <label class="fld"><span>Through (optional)</span><input type="date" name="end"></label>
        <label class="fld"><span>Type</span>
          <select name="type"><option value="show">Show</option><option value="travel">Travel</option><option value="off">Day off</option></select></label>
        <label class="fld"><span>City</span><input name="city" placeholder="Chicago, IL"></label>
        <label class="fld"><span>Venue</span><input name="venue" placeholder="Start typing the venue…" data-suggest="newvenue" autocomplete="off"></label>
        <input type="hidden" name="vAddress"><input type="hidden" name="vLat"><input type="hidden" name="vLng"><input type="hidden" name="vCity">
        <div class="pick-note small muted" id="newvenue-note"></div>
        <button class="btn btn-primary" type="submit">Add</button>
      </form>
    </section>

    <section class="day-list">
      ${rows || '<div class="empty">Add your first date above. Each date gets its own day page with schedule, contacts, directions and expenses.</div>'}
    </section>
    ${days.length ? `<div class="row-actions"><a class="btn" href="#/print-book">Tour book</a><a class="btn" href="#/print-all">Print all day sheets</a></div>` : ''}`;
  }

  /* ---------- Day ---------- */
  function scheduleSection(day) {
    return `
      <div class="grid4">
        ${timeField('Load In', 'times.loadIn', day.times.loadIn)}
        ${timeField('Sound Check', 'times.soundcheck', day.times.soundcheck)}
        ${timeField('Doors', 'times.doors', day.times.doors)}
        ${timeField('Curfew', 'times.curfew', day.times.curfew)}
      </div>
      <div class="sub-h">Other items <span class="muted small">(lobby call, interview, dinner, bus call…)</span></div>
      <div class="list">
        ${day.schedule.map((s, i) => `
        <div class="lrow lrow-sched">
          <input type="time" data-bind="schedule.${i}.time" value="${e(s.time)}" aria-label="Time">
          <input data-bind="schedule.${i}.label" value="${e(s.label)}" placeholder="What's happening">
          <button class="x" data-act="del" data-list="schedule" data-i="${i}" aria-label="Remove">×</button>
        </div>`).join('')}
      </div>
      <button class="btn btn-sm" data-act="add" data-list="schedule">+ Add item</button>`;
  }

  function setsSection(day) {
    return `
      <div class="list">
        ${day.sets.map((s, i) => `
        <div class="lrow lrow-set ${s.us ? 'is-us' : ''}">
          <input data-bind="sets.${i}.band" value="${e(s.band)}" placeholder="Band" list="dl-band">
          <input type="time" data-bind="sets.${i}.start" value="${e(s.start)}" aria-label="Start">
          <input type="time" data-bind="sets.${i}.end" value="${e(s.end)}" aria-label="End">
          <label class="chk" title="This is us"><input type="checkbox" data-bind="sets.${i}.us" ${s.us ? 'checked' : ''}> Us</label>
          <button class="x" data-act="del" data-list="sets" data-i="${i}" aria-label="Remove">×</button>
        </div>`).join('')}
      </div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="add" data-list="sets">+ Add band</button>
        ${day.sets.some((s) => s.us) ? '' : `<button class="btn btn-sm" data-act="add-us">+ Add ${e(Store.settings().bandName)}</button>`}
      </div>`;
  }

  function contactsSection(day) {
    return `
      <div class="list">
        ${day.contacts.map((c, i) => `
        <div class="lrow lrow-contact">
          <input data-bind="contacts.${i}.role" value="${e(c.role)}" placeholder="Role" list="dl-role">
          <input data-bind="contacts.${i}.name" value="${e(c.name)}" placeholder="Name">
          <input type="tel" data-bind="contacts.${i}.phone" value="${e(c.phone)}" placeholder="Phone">
          <input type="email" data-bind="contacts.${i}.email" value="${e(c.email)}" placeholder="Email">
          <div class="quick">
            ${c.phone ? `<a class="btn btn-sm" href="${U.telHref(c.phone)}">Call</a><a class="btn btn-sm" href="sms:${e(c.phone.replace(/[^\d+]/g, ''))}">Text</a>` : ''}
            ${c.email ? `<a class="btn btn-sm" href="mailto:${e(c.email)}">Email</a>` : ''}
          </div>
          <button class="x" data-act="del" data-list="contacts" data-i="${i}" aria-label="Remove">×</button>
        </div>`).join('')}
      </div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="add" data-list="contacts">+ Add contact</button>
        ${Store.previousStop(day) || Store.days().some((d) => d.id !== day.id && d.contacts.length) ? '<button class="btn btn-sm" data-act="copy-contacts">Copy from previous day</button>' : ''}
      </div>`;
  }

  function expensesSection(day) {
    const total = day.expenses.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    const now = new Date();
    return `
      <div class="receipt-bar">
        <label class="btn btn-sm">📷 Scan receipt<input type="file" accept="image/*,application/pdf" data-act="receipt" hidden></label>
        <span class="small muted" id="receipt-status">Snap a receipt and it fills in the form below.</span>
      </div>
      <form class="exp-add" data-form="add-exp">
        <input type="time" name="time" value="${U.pad(now.getHours())}:${U.pad(now.getMinutes())}" aria-label="Time">
        <input name="category" placeholder="Category" list="dl-cat" required>
        <input name="description" placeholder="What for">
        <input name="amount" type="number" step="0.01" inputmode="decimal" placeholder="0.00" required aria-label="Amount">
        <input name="paidBy" placeholder="Paid by" list="dl-members">
        <button class="btn btn-primary btn-sm" type="submit">Add</button>
      </form>
      <div class="list">
        ${day.expenses.map((x, i) => `
        <div class="lrow lrow-exp">
          <input type="time" data-bind="expenses.${i}.time" value="${e(x.time)}" aria-label="Time">
          <input data-bind="expenses.${i}.category" value="${e(x.category)}" list="dl-cat" placeholder="Category">
          <input data-bind="expenses.${i}.description" value="${e(x.description)}" placeholder="What for">
          <input type="number" step="0.01" inputmode="decimal" data-bind="expenses.${i}.amount" value="${e(x.amount)}" aria-label="Amount">
          <input data-bind="expenses.${i}.paidBy" value="${e(x.paidBy)}" list="dl-members" placeholder="Paid by">
          <button class="x" data-act="del" data-list="expenses" data-i="${i}" aria-label="Remove">×</button>
        </div>`).join('')}
      </div>
      <div class="exp-total">Day total <strong id="exp-total">${U.money(total)}</strong></div>`;
  }

  /* ---------- Advance checklist ---------- */
  function checklistSection(day) {
    if (!day.checklist.length) {
      return `<p class="muted small">Track what's confirmed with the venue before the show, then send an advance email that asks about everything still open.</p>
        <div class="btn-row"><button class="btn btn-sm btn-primary" data-act="cl-default">Use standard checklist</button>
        <button class="btn btn-sm" data-act="cl-add">+ Add item</button></div><div id="advmail-host"></div>`;
    }
    const p = ShowDay.checklistProgress(day);
    return `
      <div class="cl-progress"><div class="bar"><span style="width:${Math.round(p.done / p.total * 100)}%"></span></div><span class="small"><strong>${p.done}</strong> of ${p.total} done</span></div>
      <div class="cl-list">
        ${day.checklist.map((c, i) => `
        <div class="cl-item ${c.done ? 'is-done' : ''}">
          <input type="checkbox" data-bind="checklist.${i}.done" ${c.done ? 'checked' : ''} aria-label="Done">
          <input class="cl-label" data-bind="checklist.${i}.label" value="${e(c.label)}" placeholder="Something to confirm">
          <button class="x" data-act="cl-del" data-i="${i}" aria-label="Remove">×</button>
        </div>`).join('')}
      </div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="cl-add">+ Add item</button>
        <button class="btn btn-sm btn-primary" data-act="adv-email">✉ Write advance email</button>
      </div>
      <div id="advmail-host"></div>`;
  }

  function advanceMailPanel(day, toIdx, rider) {
    const recips = ShowDay.advanceRecipients(day);
    const to = recips[toIdx || 0];
    const m = ShowDay.advanceEmail(day, to, { rider });
    return `<div class="mail-panel">
      <div class="grid2">
        <label class="fld"><span>To</span>${recips.length ? `<select data-act="adv-to">${recips.map((c, i) => `<option value="${i}" ${i === (toIdx || 0) ? 'selected' : ''}>${e(c.name || c.email)}${c.role ? ` (${e(c.role)})` : ''} — ${e(c.email)}</option>`).join('')}</select>` : '<input value="" placeholder="Add a contact with an email above" disabled>'}</label>
        <label class="fld"><span>Subject</span><input id="advmail-subject" value="${e(m.subject)}"></label>
      </div>
      ${Rider.of(day) ? `<label class="chk"><input type="checkbox" data-act="adv-rider" ${rider ? 'checked' : ''}> Include the rider</label>` : ''}
      <label class="fld"><span>Message</span><textarea id="advmail-body" rows="14">${e(m.body)}</textarea></label>
      <div class="btn-row">
        ${to ? `<button class="btn btn-sm btn-primary" data-act="adv-mail-open" data-to="${e(to.email)}">Open in Mail</button>` : ''}
        <button class="btn btn-sm" data-act="adv-mail-copy">Copy</button>
        ${navigator.share ? '<button class="btn btn-sm" data-act="adv-mail-share">Share…</button>' : ''}
        <button class="btn btn-sm btn-ghost" data-act="adv-mail-close">Close</button>
      </div>
      <p class="small muted">Questions come from the unticked checklist items and any missing times. ${window.Docs && Docs.venueLinks().length ? 'Links to your docs come from venue links turned on in <a href="#/docs">Docs</a>.' : 'Turn on venue links in <a href="#/docs">Docs</a> to include your rider, stage plot and input list.'} Edit anything before sending.</p>
    </div>`;
  }

  /* ---------- Guest list ---------- */
  function guestsSection(day) {
    const total = ShowDay.guestCount(day);
    const cap = Number(day.guestCap) || 0;
    return `
      <div class="guest-head">
        <label class="fld fld-inline"><span>Spots</span><input type="number" min="0" inputmode="numeric" data-bind="guestCap" value="${e(day.guestCap)}" placeholder="—"></label>
        <div class="guest-count ${cap && total > cap ? 'over' : ''}" id="guest-count"><strong>${total}</strong>${cap ? ` / ${cap}` : ''} on the list${cap && total > cap ? ' — over the limit' : ''}</div>
      </div>
      <div class="list">
        ${day.guests.map((g, i) => `
        <div class="lrow lrow-guest">
          <input data-bind="guests.${i}.name" value="${e(g.name)}" placeholder="Name">
          <select data-bind="guests.${i}.plus" aria-label="Plus ones">${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${Number(g.plus) === n ? 'selected' : ''}>${n ? '+' + n : 'no +1'}</option>`).join('')}</select>
          <input data-bind="guests.${i}.note" value="${e(g.note)}" placeholder="Note (photo pass, family…)">
          <button class="x" data-act="del" data-list="guests" data-i="${i}" aria-label="Remove">×</button>
        </div>`).join('')}
      </div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="add" data-list="guests">+ Add guest</button>
        ${day.guests.some((g) => g.name.trim()) ? '<button class="btn btn-sm btn-primary" data-act="guest-send">Send list to venue</button>' : ''}
      </div>
      <div id="guestmail-host"></div>`;
  }

  function guestMailPanel(day) {
    const m = ShowDay.guestMessage(day);
    const to = ShowDay.advanceRecipients(day)[0];
    return `<div class="mail-panel">
      <label class="fld"><span>Message</span><textarea id="guestmail-body" rows="${Math.min(16, 8 + day.guests.length)}">${e(m.body)}</textarea></label>
      <div class="btn-row">
        ${to ? `<button class="btn btn-sm btn-primary" data-act="guest-mail-open" data-to="${e(to.email)}" data-subject="${e(m.subject)}">Email ${e(to.name || to.email)}</button>` : ''}
        <button class="btn btn-sm" data-act="guest-mail-copy">Copy</button>
        ${navigator.share ? '<button class="btn btn-sm" data-act="guest-mail-share">Text / share…</button>' : ''}
        <button class="btn btn-sm btn-ghost" data-act="guest-mail-close">Close</button>
      </div>
    </div>`;
  }

  /* ---------- Settlement ---------- */
  function settlementSection(day) {
    const st = day.settlement;
    const m = (label, path, val, attrs = '') => field(label, path, val, `type="number" step="0.01" inputmode="decimal" ${attrs}`);
    return `
      <div class="grid2">
        <label class="fld"><span>Deal</span><select data-bind="settlement.deal">${ShowDay.DEALS.map(([k, l]) => `<option value="${k}" ${st.deal === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${st.deal !== 'door' ? m('Guarantee', 'settlement.guarantee', st.guarantee, 'placeholder="0.00"') : m('Bonus', 'settlement.bonus', st.bonus, 'placeholder="0.00"')}
      </div>
      ${st.deal !== 'guarantee' ? `<div class="grid2">
        ${m('Our % of the door', 'settlement.pct', st.pct, 'placeholder="70"')}
        ${m('Show costs deducted', 'settlement.costs', st.costs, 'placeholder="0.00"')}
      </div>` : ''}
      <div class="grid3">
        ${m('Ticket price', 'settlement.price', st.price)}
        ${field('Tickets sold', 'settlement.paid', st.paid, 'type="number" inputmode="numeric"')}
        ${field('Comps', 'settlement.comps', st.comps, 'type="number" inputmode="numeric"')}
      </div>
      <div class="sub-h">Merch</div>
      <div class="grid3">
        ${m('Merch gross', 'settlement.merchGross', st.merchGross)}
        ${m('Venue cut %', 'settlement.merchCutPct', st.merchCutPct)}
        ${m('Card fees', 'settlement.merchFees', st.merchFees)}
      </div>
      <div class="grid2">
        ${m('Amount received', 'settlement.received', st.received, 'placeholder="What they actually paid"')}
        ${st.deal !== 'door' ? m('Bonus', 'settlement.bonus', st.bonus) : ''}
      </div>
      <div class="st-summary" id="settle-summary">${ShowDay.settlementSummary(day)}</div>
      ${field('Settlement notes', 'settlement.notes', st.notes, 'placeholder="Who we settled with, cash/check/Venmo…"')}
      <div class="btn-row"><a class="btn btn-sm" href="#/settlement/${e(day.id)}">Print or save as PDF</a></div>`;
  }

  function travelSection(day) {
    const prev = Store.previousStop(day);
    const v = day.venue, h = day.hotel;
    const venuePt = v.lat != null ? v : (v.address ? { address: v.address } : null);
    const hotelPt = h.lat != null ? h : (h.address ? { address: h.address } : null);
    const links = (from, to, label) => {
      if (!to) return '';
      const L = Maps.directionLinks(from, to);
      return `<div class="dir-row"><span class="dir-label">${label}</span>
        <a class="btn btn-sm" target="_blank" rel="noopener" href="${e(L.google)}">Google</a>
        <a class="btn btn-sm" target="_blank" rel="noopener" href="${e(L.apple)}">Apple</a>
        ${L.waze ? `<a class="btn btn-sm" target="_blank" rel="noopener" href="${e(L.waze)}">Waze</a>` : ''}</div>`;
    };
    return `
      <div id="route-summary" class="route-summary">${routeSummaryHTML(day, prev)}</div>
      <div id="daymap" class="map"></div>
      <div class="dirs">
        ${links(prev, venuePt, prev ? `${e(prev.label || 'Previous stop')} → Venue` : 'To venue')}
        ${links(venuePt, hotelPt, 'Venue → Lodging')}
      </div>`;
  }

  function routeSummaryHTML(day, prev) {
    if (!prev) return day.venue.lat != null
      ? '<span class="muted">First stop of the tour.</span>'
      : '<span class="muted">First stop of the tour — pick the venue from the suggestions or add its address to see it on the map.</span>';
    if (day.venue.lat == null) return `<span class="muted">Coming from ${e(prev.label || 'previous stop')}. Add the venue address to get drive time.</span>`;
    const r = day.route && day.route.key === U.routeKey(prev, day.venue) ? day.route : null;
    if (r && r.distance) return `From <strong>${e(prev.label || 'previous stop')}</strong>: <strong>${U.fmtDistance(r.distance)}</strong> · about <strong>${U.fmtDuration(r.duration)}</strong> driving`;
    return `From <strong>${e(prev.label || 'previous stop')}</strong> · calculating drive…`;
  }

  function card(title, section, body, extra = '') {
    return `<section class="card" id="sec-${section}"><div class="card-h"><h2>${title}</h2>${extra}</div><div data-section="${section}">${body}</div></section>`;
  }

  // Setlist: songs as text in day.setlist; catalog buttons come from Songs (when signed in).
  function setlistCount(day) {
    const n = Setlist.count(day.setlist);
    return `<span class="small muted" id="sl-count">${n} song${n === 1 ? '' : 's'}</span>`;
  }
  // day: a show day, or a saved setlist ({ id, name, setlist, saved: true }).
  function setlistSection(day) {
    let n = 0;
    const rows = day.setlist.map((x, i) => {
      const moves = `
          <button class="sl-btn" data-act="sl-up" data-id="${e(x.id)}" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="sl-btn" data-act="sl-down" data-id="${e(x.id)}" aria-label="Move down" ${i === day.setlist.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="sl-btn x" data-act="sl-del" data-id="${e(x.id)}" aria-label="Remove">×</button>`;
      if (x.encore) return `<div class="sl-row sl-encore"><span class="sl-n"></span><span class="sl-enc">Encore</span>${moves}</div>`;
      if (x.break) {
        return `<div class="sl-row sl-break"><span class="sl-n">⏸</span><input class="sl-break-in" data-sl-break="${e(x.id)}" value="${e(x.title)}" list="dl-sl-breaks" maxlength="${Setlist.MAX}" aria-label="Break: guitar swap, tuning, pause…" autocomplete="off" enterkeyhint="done">${moves}</div>`;
      }
      n++;
      return `<div class="sl-row"><span class="sl-n">${n}</span><span class="sl-title">${e(x.title)}</span>${moves}</div>`;
    }).join('');
    const songs = window.Songs && Songs.ready ? Songs.list : [];
    const inSet = Setlist.titles(day.setlist);
    const signedOut = window.Cloud && Cloud.state !== 'off' && Cloud.state !== 'signed-in';
    const others = !day.saved && Store.ownTours().some((t) => t.days.some((d) => d.id !== day.id && d.type === 'show' && d.setlist.length));
    const sets = !day.saved && window.SavedSets && SavedSets.ready;
    return `
      <div class="sl-list">${rows || '<p class="muted small">No songs yet. Tap a song below or type one.</p>'}</div>
      <div class="sl-add">
        <input data-setlist-type placeholder="+ type a song…" maxlength="${Setlist.MAX}" aria-label="Add a song" autocomplete="off" enterkeyhint="done">
        <button class="btn btn-sm" data-act="sl-break" title="Guitar swap, tuning, pause">+ Break</button>
        ${Setlist.hasEncore(day.setlist) ? '' : '<button class="btn btn-sm" data-act="sl-encore">+ Encore</button>'}
      </div>
      <datalist id="dl-sl-breaks">${Setlist.breakLabels(Store.days()).map((t) => `<option value="${e(t)}">`).join('')}</datalist>
      ${songs.length ? `
        ${songs.length > 12 ? '<input type="search" data-setlist-search placeholder="Search songs…" aria-label="Search songs">' : ''}
        <div class="sl-cat">${songs.map((s) => `<button class="sl-song ${inSet.has(s.title.toLowerCase()) ? 'is-in' : ''}" data-act="sl-add" data-title="${e(s.title)}" data-key="${e(s.title.toLowerCase())}">${e(s.title)}</button>`).join('')}</div>` : ''}
      ${signedOut ? '<p class="small muted">Sign in to keep a song list you can tap to add.</p>' : ''}
      <div class="sl-foot">
        ${window.Cloud && Cloud.state === 'signed-in' ? '<a class="small" href="#/songs">Edit songs →</a>' : '<span></span>'}
        ${sets && SavedSets.list.length ? '<button class="btn btn-sm" data-act="sl-use">Use a saved setlist</button>' : ''}
        ${others ? '<button class="btn btn-sm btn-ghost" data-act="sl-copy">Copy from another show</button>' : ''}
        ${sets && day.setlist.length ? '<button class="btn btn-sm btn-ghost" data-act="sl-save">Save this as a setlist</button>' : ''}
      </div>
      <div id="sl-copy-host"></div>`;
  }

  function day(d) {
    const days = Store.days();
    const i = days.findIndex((x) => x.id === d.id);
    const prev = days[i - 1], next = days[i + 1];
    const v = d.venue, h = d.hotel;
    const tl = DaySheet.timeline(d);
    const isShow = d.type === 'show';
    // On shows these go in the right column, so the two come out about even; the left one is already
    // the short one on travel days. On phones css/app.css (.day-cards) puts every box in one order.
    const people = card('Day of Show Contacts', 'contacts', contactsSection(d)) + (isShow ? card('Guest List', 'guests', guestsSection(d)) : '');
    const spending = card('Expenses', 'expenses', expensesSection(d));

    return `
    ${datalists()}
    <div class="daynav">
      ${prev ? `<a class="btn btn-ghost" href="#/day/${prev.id}" aria-label="Previous day">‹ ${e(U.fmtDate(prev.date, { month: 'short', day: 'numeric' }))}</a>` : '<span></span>'}
      <div class="daynav-mid">
        <div class="daynav-n">Day ${i + 1} of ${days.length}</div>
        <div class="daynav-date">${e(U.fmtDate(d.date, { weekday: 'long', month: 'short', day: 'numeric' }))}</div>
      </div>
      ${next ? `<a class="btn btn-ghost" href="#/day/${next.id}" aria-label="Next day">${e(U.fmtDate(next.date, { month: 'short', day: 'numeric' }))} ›</a>` : '<span></span>'}
    </div>

    ${UpNext.bar(d)}
    <section class="day-hero type-${d.type}">
      ${ShowFlyer.pic(d)}
      <div class="day-hero-main">
        <h1 id="day-title">${e(d.city) || 'City TBA'}</h1>
        <div class="day-hero-venue" id="day-venue">${e(v.name)}</div>
      </div>
      <div class="day-hero-actions">
        <label class="btn" title="Pick screenshots (or a PDF) of the advance email">Scan advance email<input type="file" accept="image/*,application/pdf" multiple data-act="advance" hidden></label>
        ${ShowFlyer.add(d)}
        <a class="btn btn-primary" href="#/print/${d.id}">Print day sheet</a>
      </div>
    </section>
    <div id="advance-host"></div>

    <div class="day-grid day-cards">
      <div class="col">
        ${card('Running Order', 'timeline', timelineHTML(tl))}
        ${card('Schedule', 'schedule', scheduleSection(d))}
        ${isShow ? card('Set Times', 'sets', setsSection(d)) : ''}
        ${isShow ? card('Setlist', 'setlist', setlistSection(d), `<span class="sl-head">${setlistCount(d)}<a class="btn btn-sm" href="#/setlist/${d.id}">Print</a></span>`) : ''}
        ${isShow ? card('Advance', 'checklist', checklistSection(d), d.checklist.length ? `<span class="small muted">${ShowDay.checklistProgress(d).done}/${d.checklist.length}</span>` : '') : ''}
        ${isShow ? card('Rider', 'rider', Rider.section(d)) : ''}
        ${isShow ? '' : people + spending}
        ${isShow ? card('Settlement', 'settlement', settlementSection(d)) : ''}
        ${Memories.usable() ? card('Memories', 'memories', Memories.dayBox(d), '<a class="btn btn-sm" href="#/memories">See all</a>') : ''}
      </div>
      <div class="col">
        ${card('Show Info', 'info', `
          <div class="grid2">
            <label class="fld"><span>Date</span><input type="date" data-bind="date" value="${e(d.date)}"></label>
            <label class="fld"><span>Type</span><select data-bind="type">
              ${['show', 'travel', 'off'].map((t) => `<option value="${t}" ${d.type === t ? 'selected' : ''}>${DaySheet.TYPE_LABEL[t]}</option>`).join('')}</select></label>
          </div>
          ${field('City', 'city', d.city, 'placeholder="Chicago, IL"')}
          ${field(isShow ? 'Venue' : 'Destination', 'venue.name', v.name, 'data-suggest="venue" autocomplete="off" placeholder="Start typing — pick a match to fill the address"')}
          <div class="fld-with-btn">
            ${field('Address', 'venue.address', v.address, 'placeholder="Street, city, state"')}
            <button class="btn btn-sm" data-act="locate" data-what="venue">${v.lat != null ? 'Re-locate' : 'Find on map'}</button>
          </div>
          <div class="geo-status small muted" id="geo-venue">${v.lat != null ? '📍 On the map' : ''}</div>
          <div class="grid3">
            ${field('Venue phone', 'venue.phone', v.phone, 'type="tel"')}
            ${field('Capacity', 'venue.capacity', v.capacity)}
            ${field('Ages', 'venue.ages', v.ages, 'placeholder="21+ / All ages"')}
          </div>`)}
        <div id="venue-memory" class="no-print"></div>
        ${isShow ? people : ''}
        ${card('Weather', 'weather', '<div id="weather-box">' + ShowDay.weatherHTML(d, ShowDay.cachedWeather(d)) + '</div>')}
        ${card('Directions', 'travel', travelSection(d))}
        ${card('Lodging', 'hotel', `
          ${field('Hotel / Where we sleep', 'hotel.name', h.name, 'data-suggest="hotel" autocomplete="off" placeholder="Start typing — pick a match to fill the address"')}
          <div class="fld-with-btn">
            ${field('Address', 'hotel.address', h.address)}
            <button class="btn btn-sm" data-act="locate" data-what="hotel">${h.lat != null ? 'Re-locate' : 'Find on map'}</button>
          </div>
          <div class="geo-status small muted" id="geo-hotel">${h.lat != null ? '📍 On the map' : ''}</div>
          <div class="grid3">
            ${field('Phone', 'hotel.phone', h.phone, 'type="tel"')}
            ${field('Confirmation #', 'hotel.confirmation', h.confirmation)}
            ${timeField('Check-in', 'hotel.checkIn', h.checkIn)}
          </div>`)}
        ${card('Food', 'food', Food.section(d))}
        ${isShow ? spending : ''}
        ${card('Notes', 'notes', `<textarea data-bind="notes" rows="6" placeholder="Parking, load-in door, hospitality, guarantee / settlement, merch split, guest list, wifi…">${e(d.notes)}</textarea>`)}
      </div>
    </div>

    <div class="danger-zone">
      <button class="btn btn-danger btn-sm" data-act="delete-day">Delete this date</button>
    </div>`;
  }

  // "You've played here": earlier shows at this venue and what can be reused. Blank when there are none.
  // picks: { contacts, times, venue, notes } ticked by hand; notes start off.
  function venueMemory(d, picks) {
    if (Store.isShared()) return '';
    const hist = Venues.history(d, Store.ownTours());
    if (!hist.length) return '';
    const past = (x) => x.date < U.today();
    const played = hist.some((h) => past(h.day));
    const when = (x) => U.fmtDate(x.date, { month: 'short', day: 'numeric', year: 'numeric' });
    const money = (x) => {
      const r = ShowDay.settle(x);
      return [r.received != null || r.payout ? `Paid ${U.money(r.income)}` : '', r.merchGross ? `Merch net ${U.money(r.merchNet)}` : ''].filter(Boolean).join(' · ');
    };
    const { day: last, tour } = hist[0];
    const us = last.sets.find((s) => s.us);
    const times = [['Load-in', last.times.loadIn], ['Doors', last.times.doors], ['Set', us && us.start]]
      .filter((x) => x[1]).map(([l, t]) => `${l} ${U.fmtTime(t)}`.replace(/ /g, '\u00a0')).join(' · ');
    const list = Venues.offers(d, hist);
    const names = { 'times.loadIn': 'load-in', 'times.soundcheck': 'soundcheck', 'times.doors': 'doors', 'times.curfew': 'curfew', 'venue.phone': 'phone', 'venue.capacity': 'capacity', 'venue.ages': 'ages' };
    const label = (o) => {
      if (o.key === 'notes') return 'Notes';
      const what = o.items.map((i) => (o.key === 'contacts' ? i.name || i.role || i.phone || i.email
        : `${names[i.path]} ${o.key === 'times' ? U.fmtTime(i.value) : i.value}`)).join(', ');
      return `${{ contacts: 'Contacts', times: 'Times', venue: 'Venue details' }[o.key]}: ${what}`;
    };
    return card(played ? "You've played here" : 'Also at this venue', 'venuemem', `
      <div><strong>${past(last) ? 'Last' : 'Before this'}: ${e(when(last))}</strong> <span class="muted">· ${e(tour.name)}</span></div>
      ${times ? `<div>${e(times)}</div>` : ''}
      ${money(last) ? `<div>${e(money(last))}</div>` : ''}
      ${last.notes.trim() ? `<div class="vm-notes">${e(last.notes.trim())}</div>` : ''}
      ${list.length ? `<div class="sub-h vm-sub">Use again</div><div class="chk-list">${list.map((o) => `
        <label class="chk chk-row"><input type="checkbox" data-vm="${o.key}" ${(picks[o.key] ?? o.key !== 'notes') ? 'checked' : ''}>
          <span class="vm-what">${e(label(o))}${o.from !== last ? ` <span class="muted small">(from ${e(when(o.from))})</span>` : ''}</span></label>`).join('')}</div>` : ''}
      <div class="btn-row">
        ${list.length ? '<button class="btn btn-sm btn-primary" data-act="vm-bring">Bring these in</button>' : ''}
        <a class="btn btn-sm" href="#/day/${e(last.id)}">Open that day</a>
      </div>
      ${hist.length > 1 ? `<div class="vm-earlier small muted">Earlier: ${hist.slice(1, 4).map((h) => `<a href="#/day/${e(h.day.id)}">${e(when(h.day))}</a>${money(h.day) ? ' · ' + e(money(h.day)) : ''}`).join('<br>')}</div>` : ''}`,
      `<span class="small muted">${hist.length} ${hist.every((h) => past(h.day)) ? 'time' : 'show'}${hist.length === 1 ? '' : 's'}</span>`);
  }

  function timelineHTML(tl) {
    if (!tl.length) return '<div class="muted">Add times below and they\'ll line up here in order.</div>';
    return `<ol class="timeline">${tl.map((i) => `
      <li class="tl-${i.kind}">
        <span class="tl-time">${e(U.fmtTime(i.time)) || '—'}</span>
        <span class="tl-label">${i.kind.startsWith('set') ? '<span class="tag">SET</span>' : ''}${e(i.label)}${i.endText ? `<span class="muted">${e(i.endText)}</span>` : ''}</span>
      </li>`).join('')}</ol>`;
  }

  /* ---------- Expenses report ---------- */
  function pnlCard(days) {
    const { rows, totals: t } = ShowDay.tourPnL(days);
    const withMoney = rows.filter(({ r }) => r.hasDeal || r.spent);
    if (!withMoney.length) return '';
    const shows = withMoney.filter(({ r }) => r.hasDeal);
    return `<section class="card">
      <div class="card-h"><h2>Tour Profit &amp; Loss</h2>${t.pending ? `<span class="small muted">includes ${U.money(t.pending)} not yet received</span>` : ''}</div>
      <div class="stats pnl-stats">
        <div><strong>${U.money(t.income)}</strong><span>Show pay</span></div>
        <div><strong>${U.money(t.merch)}</strong><span>Merch net</span></div>
        <div><strong>−${U.money(t.spent)}</strong><span>Expenses</span></div>
        <div class="${t.net < 0 ? 'neg' : 'pos'}"><strong>${U.money(t.net)}</strong><span>Net</span></div>
      </div>
      ${shows.length ? `<div class="table-wrap"><table class="tbl">
        <thead><tr><th>Date</th><th>City</th><th class="amt">Pay</th><th class="amt">Merch</th><th class="amt">Expenses</th><th class="amt">Night</th></tr></thead>
        <tbody>${withMoney.map(({ d, r }) => `<tr>
          <td><a href="#/day/${d.id}">${e(U.fmtDate(d.date))}</a></td><td>${e(d.city)}</td>
          <td class="amt">${r.hasDeal ? U.money(r.income) + (r.received == null && r.payout ? ' <span class="muted small">owed</span>' : '') : '—'}</td>
          <td class="amt">${r.merchGross ? U.money(r.merchNet) : '—'}</td>
          <td class="amt">${r.spent ? '−' + U.money(r.spent) : '—'}</td>
          <td class="amt ${r.night < 0 ? 'neg' : ''}">${U.money(r.night)}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="small muted">Fill in Settlement on each show day to see income here.</p>'}
    </section>`;
  }

  function expenses() {
    const days = Store.days();
    const all = [];
    days.forEach((d) => d.expenses.forEach((x) => all.push({ ...x, day: d })));
    const total = all.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    const group = (key) => {
      const m = {};
      all.forEach((x) => { const k = (x[key] || '').trim() || '—'; m[k] = (m[k] || 0) + (Number(x.amount) || 0); });
      return Object.entries(m).sort((a, b) => b[1] - a[1]);
    };
    const bars = (rows) => rows.map(([k, v]) => `
      <div class="bar-row"><span class="bar-k">${e(k)}</span>
        <span class="bar"><span style="width:${total ? Math.max(2, (v / total) * 100) : 0}%"></span></span>
        <span class="bar-v">${U.money(v)}</span></div>`).join('');
    const showDays = days.filter((d) => d.expenses.length).length;

    return `
    <section class="hero">
      <h1 class="hero-title-static">Expenses</h1>
      <div class="hero-sub">${e(Store.tour().name)}</div>
      <div class="stats">
        <div><strong>${U.money(total)}</strong><span>Total</span></div>
        <div><strong>${all.length}</strong><span>Receipts</span></div>
        <div><strong>${U.money(showDays ? total / showDays : 0)}</strong><span>Avg / day</span></div>
      </div>
    </section>
    ${pnlCard(days)}
    ${all.length ? `
    <div class="day-grid">
      <section class="card"><div class="card-h"><h2>By Category</h2></div>${bars(group('category'))}</section>
      <section class="card"><div class="card-h"><h2>By Who Paid</h2></div>${bars(group('paidBy'))}</section>
    </div>
    <section class="card">
      <div class="card-h"><h2>All Expenses</h2><button class="btn btn-sm" data-act="export-csv">Export CSV</button></div>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>Date</th><th>Time</th><th>City</th><th>Category</th><th>Description</th><th>Paid by</th><th class="amt">Amount</th></tr></thead>
        <tbody>${all.map((x) => `<tr>
          <td><a href="#/day/${x.day.id}">${e(U.fmtDate(x.day.date))}</a></td><td>${e(U.fmtTime(x.time))}</td><td>${e(x.day.city)}</td>
          <td>${e(x.category)}</td><td>${e(x.description)}</td><td>${e(x.paidBy)}</td><td class="amt">${U.money(x.amount)}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr><td colspan="6">Total</td><td class="amt">${U.money(total)}</td></tr></tfoot>
      </table></div>
    </section>` : '<div class="empty">No expenses yet. Log them from each day page as you go — gas, food, tolls, whatever.</div>'}`;
  }

  /* ---------- Account ---------- */
  function membersCard(t) {
    if (!window.Cloud || Cloud.state === 'off') return '';
    if (Cloud.state !== 'signed-in') {
      return `<section class="card"><div class="card-h"><h2>Band &amp; Crew</h2></div>
        <p class="muted">Sign in to keep tours in your account and let the band edit them too.</p>
        <a class="btn btn-primary btn-sm" href="#/account">Sign in</a></section>`;
    }
    if (!t.cloud) {
      return `<section class="card"><div class="card-h"><h2>Band &amp; Crew</h2></div>
        <p class="muted">"${e(t.name)}" is only on this device. Save it to your account to invite the band.</p>
        ${t.uploadBlocked ? '' : `<button class="btn btn-primary btn-sm" data-act="cloud-upload" data-id="${t.id}">Save to account</button>`}</section>`;
    }
    const me = Cloud.user.uid;
    const owner = t.role === 'owner' || Cloud.isAdmin();
    const canInvite = owner || !!(t.members && t.members[me]); // editors can invite too (rules allow it)
    const known = canInvite ? Cloud.knownPeople(t) : [];
    const canView = canInvite && Viewers.canManage(t);
    const v = Viewers.of(t.id) || { uids: [], people: {}, invites: [] };
    const members = Object.entries(t.members || {}).sort((a, b) => (a[1].role === 'owner' ? -1 : 1) - (b[1].role === 'owner' ? -1 : 1));
    return `<section class="card" id="members-card">
      <div class="card-h"><h2>Band &amp; Crew</h2><span class="muted small">${e(t.name)}</span></div>
      <div class="member-list">
        ${members.map(([uid, m]) => `
        <div class="member">
          ${Profiles.avatar(uid, m.name || m.email)}
          <div class="member-main"><strong>${e(m.name || m.email)}</strong>${uid === me ? ' <span class="muted small">(you)</span>' : ''}<div class="small muted">${e(m.email)}</div></div>
          <span class="badge ${m.role === 'owner' ? 'badge-show' : 'badge-off'}">${m.role === 'owner' ? 'Owner' : 'Editor'}</span>
          ${owner && uid !== me ? `<button class="x" data-act="remove-member" data-uid="${e(uid)}" title="Remove">×</button>` : ''}
        </div>`).join('')}
        ${(t.invites || []).map((em) => `
        <div class="member is-invite">
          <div class="avatar">✉</div>
          <div class="member-main"><strong>${e(em)}</strong><div class="small muted">Invited · joins when they sign in with this email</div></div>
          <span class="badge badge-travel">Invited</span>
          ${canInvite ? `<button class="x" data-act="cancel-invite" data-email="${e(em)}" title="Cancel invite">×</button>` : ''}
        </div>`).join('')}
        ${v.uids.map((uid) => { const m = v.people[uid] || {}; return `
        <div class="member is-viewer">
          ${Profiles.avatar(uid, m.name || m.email)}
          <div class="member-main"><strong>${e(m.name || m.email || 'Viewer')}</strong>${m.name && m.email ? `<div class="small muted">${e(m.email)}</div>` : ''}</div>
          <span class="badge badge-off">Viewer</span>
          ${canView ? `<button class="x" data-act="remove-viewer" data-uid="${e(uid)}" title="Remove">×</button>` : ''}
        </div>`; }).join('')}
        ${v.invites.map((em) => `
        <div class="member is-invite">
          <div class="avatar">✉</div>
          <div class="member-main"><strong>${e(em)}</strong><div class="small muted">Invited to view · joins when they sign in with this email</div></div>
          <span class="badge badge-travel">Invited</span>
          ${canView ? `<button class="x" data-act="cancel-view-invite" data-email="${e(em)}" title="Cancel invite">×</button>` : ''}
        </div>`).join('')}
      </div>
      ${known.length ? `
      <div class="sub-h">Add from your tours</div>
      <div class="member-list">
        ${known.map((p) => `
        <div class="member is-known">
          ${Profiles.avatar(p.uid, p.name || p.email)}
          <div class="member-main"><strong>${e(p.name || p.email)}</strong>${p.name && p.email ? `<div class="small muted">${e(p.email)}</div>` : ''}</div>
          <button class="btn btn-sm" data-act="add-member" data-uid="${e(p.uid)}" aria-label="Add ${e(p.name || p.email)}${canView ? ' as an editor' : ''}">${canView ? 'Editor' : 'Add'}</button>
          ${canView ? `<button class="btn btn-sm" data-act="add-viewer" data-uid="${e(p.uid)}" aria-label="Add ${e(p.name || p.email)} as a viewer">Viewer</button>` : ''}
        </div>`).join('')}
      </div>
      <div class="sub-h">Someone new</div>` : ''}
      ${canInvite ? `
      <form class="inline-form" data-form="invite">
        <input name="email" type="email" placeholder="Bandmate's email" required autocomplete="off">
        ${canView ? '<select name="role" aria-label="What they can do"><option value="editor">Editor</option><option value="viewer">Viewer</option></select>' : ''}
        <button class="btn btn-primary btn-sm" type="submit">${canView ? 'Invite' : 'Invite to edit'}</button>
      </form>
      <div id="invite-note"></div>
      ${canView ? `
      <div class="sub-h view-h">Viewers can see</div>
      <p class="small muted">Dates, times, set times, show flyers, venues, directions and weather, plus what you tick. They can't change the tour, and never see settlement or the advance checklist.</p>
      <div class="chk-list">${LiveViews.optChecks('viewopt', v.opts)}</div>` : ''}
      <p class="small muted">${t.role === 'owner'
        ? `Editors can change everything in this tour and ${canView ? 'add people' : 'invite people'}. Only you can remove editors or delete the tour.`
        : `Any editor can ${canView ? 'add people' : 'invite people'}. Only the owner can remove editors or delete the tour.`}</p>`
      : ''}
    </section>`;
  }

  function inviteNote(email, role) {
    const url = Share.base();
    const msg = `You're invited to ${role === 'viewer' ? 'see' : 'help manage'} ${Store.settings().bandName}'s tour "${Store.tour().name}". Open ${url} → Account, and sign in with ${email} (Google or email). The tour shows up automatically.`;
    return `<div class="invite-note"><div class="small">Send them this so they know what to do:</div>
      <textarea readonly rows="3" id="invite-msg">${e(msg)}</textarea>
      <div class="btn-row"><button class="btn btn-sm" data-act="copy-invite">Copy message</button>
      ${navigator.share ? '<button class="btn btn-sm" data-act="share-invite">Share…</button>' : ''}</div></div>`;
  }

  function syncLine() {
    const st = Cloud.status;
    if (st === 'syncing') return '<span class="dot dot-amber"></span> Syncing…';
    if (st === 'offline') return '<span class="dot dot-amber"></span> Offline: changes are saved here and will sync when you have signal.';
    if (st === 'error') return `<span class="dot dot-red"></span> ${e(Cloud.error || 'Sync problem')}`;
    return '<span class="dot dot-green"></span> All changes synced.';
  }

  function account(mode) {
    if (!window.Cloud || Cloud.state === 'off') {
      return `<section class="hero"><h1 class="hero-title-static">Account</h1></section>
        <div class="empty">Accounts aren't set up on this copy of the app.</div>`;
    }
    if (Cloud.state === 'signed-in') {
      const u = Cloud.user;
      const tours = Store.ownTours().filter((t) => t.cloud);
      return `<section class="hero"><h1 class="hero-title-static">Account</h1></section>
      <section class="card">
        <div class="acct-head">
          ${Profiles.avatar(u.uid, u.name || u.email, 'avatar-xl')}
          <div><strong>${e(u.name)}</strong><div class="muted">${e(u.email)}</div>
            <div class="small muted">Signed in with ${u.provider === 'google.com' ? 'Google' : 'email'}</div></div>
        </div>
        <div id="photo-box">${Profiles.box()}</div>
        <div class="live-status small" id="cloud-status">${syncLine()}</div>
        ${!u.verified && u.provider !== 'google.com' ? `
        <div class="verify-box">
          <strong>Verify your email</strong>
          <div class="small muted">We sent a link to ${e(u.email)}. You need to verify before you can join tours you're invited to.</div>
          <div class="btn-row"><button class="btn btn-sm" data-act="verify-check">I've verified</button><button class="btn btn-sm" data-act="verify-resend">Resend email</button></div>
        </div>` : ''}
        <p class="small muted">${tours.length} tour${tours.length === 1 ? '' : 's'} in your account. They sync to every device you sign in on.</p>
        ${Cloud.isAdmin() ? '<p class="small cloud-yes">🛡 Admin: you can see and edit every tour in the app.</p>' : (window.ADMIN_EMAILS || []).includes(u.email) && !u.verified ? '<p class="small muted">Admin access turns on once this email is verified.</p>' : ''}
        <div class="btn-row"><a class="btn btn-sm" href="#/tours">Tours &amp; band</a>${Cloud.isAdmin() ? '<a class="btn btn-sm" href="#/admin">🛡 All tours</a>' : ''}<button class="btn btn-sm btn-danger" data-act="sign-out">Sign out</button></div>
      </section>`;
    }
    const signup = mode === 'signup';
    return `<section class="hero"><h1 class="hero-title-static">${signup ? 'Create account' : 'Sign in'}</h1>
      <div class="hero-sub">Keep your tours in your account, use them on every device, and let the band edit them.</div></section>
    <section class="card auth-card">
      ${Cloud.isElectron ? '' : `
      <button class="btn btn-google" data-act="google-signin"><span class="g">G</span> Continue with Google</button>
      <div class="or"><span>or use email</span></div>`}
      <form data-form="${signup ? 'signup' : 'signin'}" class="auth-form">
        ${signup ? '<label class="fld"><span>Your name</span><input name="name" autocomplete="name" placeholder="Mike" required></label>' : ''}
        <label class="fld"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
        <label class="fld"><span>Password</span><input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="6" required></label>
        <div class="auth-error small" id="auth-error"></div>
        <button class="btn btn-primary" type="submit">${signup ? 'Create account' : 'Sign in'}</button>
      </form>
      <div class="auth-links small">
        ${signup ? '<a href="#/account">Already have an account? Sign in</a>' : '<a href="#/account/signup">New here? Create an account</a> · <a href="#" data-act="reset-password">Forgot password?</a>'}
      </div>
      ${Cloud.isElectron ? '<p class="small muted">Google sign-in isn\'t available in the desktop app. Use email, or sign in with Google on the website.</p>' : ''}
      <p class="small muted">Tours already on this device are saved to your account when you sign in.</p>
      <p class="small muted">This app is for Rematch and our crew. The band's admin can see and edit all tours stored in it.</p>
    </section>`;
  }

  function admin(list, error) {
    const head = '<section class="hero"><h1 class="hero-title-static">All Tours</h1><div class="hero-sub">Admin view: every tour stored in the app, from every account.</div></section>';
    if (!window.Cloud || !Cloud.isAdmin()) return head + '<div class="empty">Only the admin account can see this.</div>';
    if (error) return head + `<div class="empty">${e(error)}</div>`;
    if (!list) return head + '<div class="empty">Loading…</div>';
    if (!list.length) return head + '<div class="empty">No tours stored yet.</div>';
    const me = Cloud.user.uid;
    const rows = [...list].sort((a, b) => ((b.updatedAt && b.updatedAt.toMillis && b.updatedAt.toMillis()) || 0) - ((a.updatedAt && a.updatedAt.toMillis && a.updatedAt.toMillis()) || 0)).map((t) => {
      const members = t.members || {};
      const owner = members[t.ownerUid] || {};
      const mine = (t.memberUids || []).includes(me);
      const open = !!Store.ownTour(t.id);
      const updated = t.updatedAt && t.updatedAt.toMillis ? LiveViews.ago(t.updatedAt.toMillis()) : '—';
      return `<div class="tour-item">
        <div><strong>${e(t.name)}</strong>
          <div class="small muted">Owner: ${e(owner.name || '')} ${owner.email ? '&lt;' + e(owner.email) + '&gt;' : ''}</div>
          <div class="small muted">${Object.keys(members).length} member${Object.keys(members).length === 1 ? '' : 's'}${(t.invites || []).length ? ` · ${t.invites.length} invited` : ''} · updated ${e(updated)}${t.live ? ' · live link on' : ''}</div></div>
        <div class="btn-row">
          ${mine ? '<span class="badge badge-show">Yours</span>' : ''}
          <button class="btn btn-sm ${open ? '' : 'btn-primary'}" data-act="admin-open" data-id="${e(t.id)}" data-name="${e(t.name)}">${open ? 'Go to tour' : 'Open'}</button>
        </div>
      </div>`;
    }).join('');
    return head + `<section class="card"><div class="card-h"><h2>${list.length} tour${list.length === 1 ? '' : 's'}</h2></div><div class="tour-list">${rows}</div>
      <p class="small muted">Opening a tour you're not on adds it to this device with full edit access. Use Close on the Tours screen to remove it from this device; that doesn't delete it.</p></section>`;
  }

  /* ---------- Tours / settings / backup ---------- */
  // Tours I'm a viewer on.
  function viewOnly(leave) {
    return Viewers.list.map((x) => `
        <div class="tour-item">
          <div><strong>${e(x.name)}</strong><div class="small muted">${x.dates} date${x.dates === 1 ? '' : 's'}${x.first ? ' · ' + e(U.fmtDate(x.first, { month: 'short', day: 'numeric', year: 'numeric' })) : ''}</div><div class="small cloud-yes">👁 View only${x.band ? ' · ' + e(x.band) : ''}</div></div>
          <div class="btn-row"><a class="btn btn-sm" href="#/view/${e(x.id)}">Open</a>
            ${leave ? `<button class="btn btn-sm btn-danger" data-act="view-leave" data-id="${e(x.id)}">Leave</button>` : ''}</div>
        </div>`).join('');
  }

  function tours() {
    const s = Store.settings();
    const cur = Store.tour();
    return `
    <section class="hero"><h1 class="hero-title-static">Tours &amp; Settings</h1>
      ${window.Cloud && Cloud.isAdmin() ? '<a class="btn btn-sm" href="#/admin">🛡 All tours (admin)</a>' : ''}</section>
    <section class="card">
      <div class="card-h"><h2>Tours</h2></div>
      <div class="tour-list">
        ${Store.tours().map((t) => {
          const signedIn = window.Cloud && Cloud.state === 'signed-in';
          const ownerInfo = t.members && t.ownerUid && t.members[t.ownerUid];
          const where = t.admin
            ? `🛡 Admin access · owned by ${ownerInfo ? (ownerInfo.name || ownerInfo.email) : 'another account'}`
            : t.cloud
            ? `☁ In your account · ${t.role === 'owner' ? 'Owner' : 'Editor'}${t.members ? ` · ${Object.keys(t.members).length} member${Object.keys(t.members).length === 1 ? '' : 's'}` : ''}`
            : (t.uploadBlocked ? 'On this device only (this tour is in someone else\'s account; ask them to invite you)' : 'On this device only');
          const first = t.days.length ? ' · ' + e(U.fmtDate([...t.days].sort((a, b) => a.date.localeCompare(b.date))[0].date, { month: 'short', day: 'numeric', year: 'numeric' })) : '';
          return `
        <div class="tour-item ${t.id === cur.id ? 'is-current' : ''}">
          <div><strong>${e(t.name)}</strong><div class="small muted">${t.days.length} dates${first}</div><div class="small ${t.cloud ? 'cloud-yes' : 'muted'}">${e(where)}</div></div>
          <div class="btn-row">
            ${t.id === cur.id ? '<span class="badge badge-show">Current</span>' : `<button class="btn btn-sm" data-act="switch-tour" data-id="${t.id}">Open</button>`}
            ${signedIn && !t.cloud && !t.uploadBlocked ? `<button class="btn btn-sm" data-act="cloud-upload" data-id="${t.id}">Save to account</button>` : ''}
            ${t.admin
              ? `<button class="btn btn-sm" data-act="admin-close" data-id="${t.id}">Close</button>`
              : t.cloud && t.role !== 'owner'
              ? `<button class="btn btn-sm btn-danger" data-act="leave-tour" data-id="${t.id}">Leave</button>`
              : `<button class="btn btn-sm btn-danger" data-act="delete-tour" data-id="${t.id}">Delete</button>`}
          </div>
        </div>`;
        }).join('')}
        ${viewOnly(true)}
      </div>
      <form class="inline-form" data-form="new-tour">
        <input name="name" placeholder="New tour name (e.g. Spring 2027 Midwest)" required>
        <button class="btn btn-primary btn-sm" type="submit">Create tour</button>
      </form>
    </section>

    ${membersCard(cur)}

    <section class="card">
      <div class="card-h"><h2>Settings</h2></div>
      <div class="grid2">
        <label class="fld"><span>Band name</span><input data-sbind="bandName" value="${e(s.bandName)}"></label>
        <label class="fld"><span>Band / crew (for "paid by")</span><input data-sbind="members" value="${e(s.members)}" placeholder="Mike, Sam, Jo"></label>
        <label class="fld"><span>Clock</span><select data-sbind="clock"><option value="12" ${s.clock === '12' ? 'selected' : ''}>12-hour (9:30 PM)</option><option value="24" ${s.clock === '24' ? 'selected' : ''}>24-hour (21:30)</option></select></label>
        <label class="fld"><span>Distance</span><select data-sbind="units"><option value="mi" ${s.units === 'mi' ? 'selected' : ''}>Miles</option><option value="km" ${s.units === 'km' ? 'selected' : ''}>Kilometers</option></select></label>
        <label class="fld"><span>Currency symbol</span><input data-sbind="currency" value="${e(s.currency)}" maxlength="4"></label>
        <label class="fld"><span>Share link address <span class="muted">(optional)</span></span><input data-sbind="shareBase" value="${e(s.shareBase)}" placeholder="tour.yourbandsite.com"></label>
      </div>
    </section>

    <section class="card">
      <div class="card-h"><h2>Backup &amp; Share</h2></div>
      <p class="muted">Tour data is saved on this device. Export a backup file to keep it safe or send it to the rest of the band, then import it on their phone.</p>
      <div class="btn-row">
        <button class="btn" data-act="export">Export backup</button>
        <label class="btn">Import (replace)<input type="file" accept=".json,application/json" data-act="import" data-mode="replace" hidden></label>
        <label class="btn">Import (merge tours)<input type="file" accept=".json,application/json" data-act="import" data-mode="merge" hidden></label>
      </div>
    </section>`;
  }

  /* ---------- Flyer import ---------- */
  const DOW_FULL = (d) => U.parseDate(d).toLocaleDateString(undefined, { weekday: 'short' });

  function flyerMeta(r) {
    const bits = [];
    if (r.weekdayMismatch) bits.push(`<span class="warn">⚠ Flyer says ${e(r.weekdayMismatch)}, but this date is a ${e(DOW_FULL(r.date))}. Check the date.</span>`);
    if (r.existing) bits.push(`<span class="muted">Already on the tour. Adding fills in its blanks instead of duplicating it.</span>`);
    if (r.notes) bits.push(`<span class="muted">Notes: ${e(r.notes)}</span>`);
    if (r.match) bits.push(`<label class="chk"><input type="checkbox" data-fl="useAddr" data-i="${r.i}" ${r.useAddr ? 'checked' : ''}> 📍 ${e(r.match.address)}</label>`);
    else if (r.looking) bits.push('<span class="muted small">Looking up venue address…</span>');
    return bits.join('');
  }

  function flyerPanel(f) {
    if (!f) return '';
    if (f.status === 'reading') {
      return `<div class="flyer-panel"><div class="flyer-reading">${f.preview ? `<img src="${f.preview}" alt="Flyer" class="flyer-thumb">` : ''}
        <div><strong>Reading flyer…</strong><div class="muted small">Pulling out dates, cities and venues. This takes a few seconds.</div></div></div></div>`;
    }
    if (f.status === 'error') {
      return `<div class="flyer-panel"><div class="flyer-error">${e(f.error)}</div>
        <div class="btn-row"><button class="btn btn-sm" data-act="flyer-cancel">Close</button></div></div>`;
    }
    const n = f.rows.filter((r) => r.include).length;
    return `<div class="flyer-panel">
      <div class="flyer-head">
        ${f.preview ? `<img src="${f.preview}" alt="Flyer" class="flyer-thumb">` : ''}
        <div><strong>Found ${f.rows.length} date${f.rows.length === 1 ? '' : 's'} on the flyer</strong>
          <div class="muted small">Check them over and fix anything it misread, then add them.</div>
          ${f.tourName ? `<label class="chk chk-row"><input type="checkbox" data-fl="rename" ${f.rename ? 'checked' : ''}> Name this tour "${e(f.tourName)}"</label>` : ''}
          ${f.canKeep ? `<label class="chk chk-row"><input type="checkbox" data-fl="keep" ${f.keep ? 'checked' : ''}> Keep this flyer on the ${f.rows.length === 1 ? "show's" : 'front'} page</label>` : ''}
        </div>
      </div>
      <div class="fl-list">
        ${f.rows.map((r) => `
        <div class="fl-row ${r.include ? '' : 'is-off'}" data-row="${r.i}">
          <input type="checkbox" data-fl="include" data-i="${r.i}" ${r.include ? 'checked' : ''} aria-label="Include">
          <div class="fl-date"><input type="date" data-fl="date" data-i="${r.i}" value="${e(r.date)}"><span class="fl-dow" id="fl-dow-${r.i}">${e(DOW_FULL(r.date))}</span></div>
          <input data-fl="city" data-i="${r.i}" value="${e(r.city)}" placeholder="City">
          <input data-fl="venue" data-i="${r.i}" value="${e(r.venue)}" placeholder="Venue">
          <div class="fl-meta" id="fl-meta-${r.i}">${flyerMeta(r)}</div>
        </div>`).join('') || '<div class="muted">No dates found on that image. Try a clearer photo or screenshot.</div>'}
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" data-act="flyer-add" ${n ? '' : 'disabled'}>Add ${n} date${n === 1 ? '' : 's'}</button>
        <button class="btn" data-act="flyer-cancel">Cancel</button>
      </div>
    </div>`;
  }

  /* ---------- Advance email scan ---------- */
  const ADV_GROUPS = [
    ['times', 'Times'], ['sets', 'Set times'], ['schedule', 'Other schedule items'], ['contacts', 'Day of show contacts'],
    ['venue', 'Venue'], ['hotel', 'Lodging'], ['notes', 'Notes'],
  ];

  function advRow(r) {
    const cb = `<input type="checkbox" data-adv="include" data-i="${r.i}" ${r.include ? 'checked' : ''} aria-label="Include">`;
    const inp = (k, v, attrs = '') => `<input data-adv="${k}" data-i="${r.i}" value="${e(v)}" ${attrs}>`;
    const tm = (k, v, label) => `<input type="time" data-adv="${k}" data-i="${r.i}" value="${e(v)}" aria-label="${label}">`;
    let body = '', meta = r.old || '';
    if (r.k === 'field') {
      body = `<span class="adv-lbl">${e(r.label)}</span>${r.kind === 'time' ? tm('value', r.value, r.label) : inp('value', r.value)}`;
      meta = r.old ? `Replaces ${e(r.kind === 'time' ? U.fmtTime(r.old) : r.old)}. Tick to replace it.` : '';
    } else if (r.k === 'set') {
      body = `${inp('band', r.band, 'placeholder="Band"')}${tm('start', r.start, 'Start')}${tm('end', r.end, 'End')}${r.us ? '<span class="adv-us">Us</span>' : ''}`;
      meta = r.old ? `Already listed at ${e(r.old)}. Tick to update.` : (r.match >= 0 ? 'Fills in times for a band already listed.' : '');
    } else if (r.k === 'schedule') {
      body = `${tm('time', r.time, 'Time')}${inp('label', r.label, 'placeholder="What\'s happening"')}`;
    } else if (r.k === 'contact') {
      body = `${inp('role', r.role, 'placeholder="Role"')}${inp('name', r.name, 'placeholder="Name"')}${inp('phone', r.phone, 'type="tel" placeholder="Phone"')}${inp('email', r.email, 'type="email" placeholder="Email"')}`;
      meta = r.old ? e(r.old) + '.' : '';
    } else if (r.k === 'note') {
      body = inp('text', r.text);
    }
    return `<div class="adv-row adv-${r.k} ${r.include ? '' : 'is-off'}" data-row="${r.i}">${cb}<div class="adv-body">${body}</div>${meta ? `<div class="adv-meta">${meta}</div>` : ''}</div>`;
  }

  function advancePanel(a, day) {
    if (!a) return '';
    const thumbs = (a.previews || []).slice(0, 4).map((p) => `<img src="${p}" alt="Email screenshot" class="flyer-thumb">`).join('');
    if (a.status === 'reading') {
      return `<div class="flyer-panel"><div class="flyer-reading"><div class="adv-thumbs">${thumbs}</div>
        <div><strong>Reading the email…</strong><div class="muted small">Pulling out times, set times, contacts and notes. This takes a few seconds.</div></div></div></div>`;
    }
    if (a.status === 'error') {
      return `<div class="flyer-panel"><div class="flyer-error">${e(a.error)}</div>
        <div class="btn-row"><button class="btn btn-sm" data-act="adv-cancel">Close</button></div></div>`;
    }
    const n = a.rows.filter((r) => r.include).length;
    const groups = ADV_GROUPS.map(([g, title]) => {
      const rs = a.rows.filter((r) => r.group === g);
      return rs.length ? `<div class="adv-group"><h3>${title}</h3>${rs.map(advRow).join('')}</div>` : '';
    }).join('');
    return `<div class="flyer-panel adv-panel">
      <div class="flyer-head">
        <div class="adv-thumbs">${thumbs}</div>
        <div><strong>${a.rows.length ? `Found ${a.rows.length} thing${a.rows.length === 1 ? '' : 's'} for this day` : 'Nothing new in that email'}</strong>
          <div class="muted small">${a.rows.length ? 'Check them over and fix anything it misread. Unticked items are skipped. Anything that would replace what you already have starts unticked.' : 'Everything it found is already on this day, or it couldn\'t read the screenshots. Try clearer or full-length screenshots.'}</div>
          ${a.emailDate ? `<div class="warn small">⚠ The email looks like it's for ${e(U.fmtDate(a.emailDate))}, but this page is ${e(U.fmtDate(day.date))}. Make sure you're on the right day.</div>` : ''}
        </div>
      </div>
      ${groups}
      <div class="btn-row">
        ${a.rows.length ? `<button class="btn btn-primary" data-act="adv-apply" ${n ? '' : 'disabled'}>Add ${n} to this day</button>` : ''}
        <button class="btn" data-act="adv-cancel">${a.rows.length ? 'Cancel' : 'Close'}</button>
      </div>
    </div>`;
  }

  /* ---------- Print ---------- */
  // Printed setlist: one page, big black-on-white type that steps down for longer sets.
  function setlistPrint(d) {
    const where = [d.venue && d.venue.name, d.city].filter(Boolean).join(', ');
    let n = 0;
    const rows = d.setlist.map((x) => {
      if (x.encore) return '<li class="sl-p-encore"><span>Encore</span></li>';
      if (x.break) return `<li class="sl-p-break">${e(x.title)}</li>`;
      n++;
      return `<li class="sl-p-song"><span class="sl-p-n">${n}</span><span class="sl-p-t">${e(x.title)}</span></li>`;
    }).join('');
    return `
    <div class="print-toolbar no-print">
      <a class="btn btn-ghost" href="${link('/day/' + d.id)}">‹ Back</a>
      <span class="small muted">${Setlist.count(d.setlist)} songs</span>
      <button class="btn btn-primary" data-act="sl-print">Print setlist</button>
    </div>
    <div class="sl-share-note no-print" hidden>Print screen didn't open? <button class="btn btn-sm btn-primary" data-act="sl-share">Share as PDF</button> then pick <strong>Print</strong>, or save it.</div>
    <div class="sheets"><div class="sl-sheet" data-sl-key="${e(d.id)}" data-sl-name="${e(`${Store.settings().bandName || 'Rematch'} setlist ${U.fmtDate(d.date, { month: 'short', day: 'numeric' })}.pdf`)}">
      <div class="sl-p-head">
        <img src="assets/logo-black.png" alt="${e(Store.settings().bandName || 'Rematch')}" class="sl-p-logo">
        <span>${e(U.fmtDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' }))}${where ? ' · ' + e(where) : ''}</span>
      </div>
      ${rows ? `<ol class="sl-p-list">${rows}</ol>` : '<p class="sl-p-empty">No songs in this setlist yet.</p>'}
    </div></div>`;
  }

  function print(daysToPrint, withExpenses) {
    return `
    <div class="print-toolbar no-print">
      <a class="btn btn-ghost" href="${daysToPrint.length === 1 ? link('/day/' + daysToPrint[0].id) : link('/')}">‹ Back</a>
      <label class="chk"><input type="checkbox" data-act="toggle-exp" ${withExpenses ? 'checked' : ''}> Include expenses &amp; settlement</label>
      <button class="btn btn-primary" data-act="do-print">Print${daysToPrint.length > 1 ? ` ${daysToPrint.length} sheets` : ''}</button>
    </div>
    <div class="sheets">${daysToPrint.map((d) => DaySheet.sheet(d, { expenses: withExpenses })).join('')}</div>`;
  }

  window.Views = {
    admin, account, membersCard, inviteNote, syncLine,
    flyerPanel, flyerMeta, advancePanel,
    link, dayRow, field, timeField, card, travelSection, timelineHTML,
    overview, day, expenses, tours, print, setlistPrint,
    setlistCount, venueMemory,
    sections: { schedule: scheduleSection, sets: setsSection, setlist: setlistSection, contacts: contactsSection, expenses: expensesSection, travel: travelSection, checklist: checklistSection, guests: guestsSection, settlement: settlementSection },
    advanceMailPanel, guestMailPanel, CATEGORIES,
    timelineHTML, routeSummaryHTML,
  };
})();
