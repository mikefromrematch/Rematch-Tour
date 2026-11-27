/* Router + event handling. */
(function () {
  const app = document.getElementById('app');
  const ctx = { view: null, day: null, printExp: false, printIds: [] };

  const BLANKS = {
    schedule: () => ({ id: U.uid(), time: '', label: '' }),
    sets: () => ({ id: U.uid(), band: '', start: '', end: '', us: false }),
    contacts: () => ({ id: U.uid(), role: '', name: '', phone: '', email: '' }),
  };

  /* ---------- Routing ---------- */
  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    const view = parts[0] || 'overview';
    const id = parts[1];
    const sameDay = view === 'day' && ctx.view === 'day' && ctx.day && ctx.day.id === id;
    const scroll = window.scrollY;

    Store.flush();
    ctx.view = view;
    ctx.day = null;
    document.body.classList.toggle('print-mode', view === 'print' || view === 'print-all');
    U.$$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (view === 'day' ? 'overview' : view)));

    if (view === 'today') return goToday();

    if (view === 'day') {
      const d = Store.day(id);
      if (!d) { location.replace('#/'); return; }
      ctx.day = d;
      app.innerHTML = Views.day(d);
      mountDayMap(d);
    } else if (view === 'expenses') {
      app.innerHTML = Views.expenses();
    } else if (view === 'tours') {
      app.innerHTML = Views.tours();
    } else if (view === 'print' || view === 'print-all') {
      let days;
      if (view === 'print') { const d = Store.day(id); days = d ? [d] : []; }
      else days = Store.days();
      if (!days.length) { location.replace('#/'); return; }
      ctx.printIds = days.map((d) => d.id);
      renderPrint();
      fillMissingRoutes(days);
    } else {
      ctx.view = 'overview';
      app.innerHTML = Views.overview();
      mountTourMap();
    }
    window.scrollTo(0, sameDay ? scroll : 0);
  }

  function goToday() {
    const days = Store.days();
    const t = U.today();
    const d = days.find((x) => x.date === t) || days.find((x) => x.date > t);
    if (d) location.replace('#/day/' + d.id);
    else { U.toast(days.length ? 'No dates today or coming up' : 'Add some dates first'); location.replace('#/'); }
  }

  function renderPrint() {
    const days = ctx.printIds.map((id) => Store.day(id)).filter(Boolean);
    app.innerHTML = Views.print(days, ctx.printExp);
  }

  /* ---------- Maps ---------- */
  function mountTourMap() {
    const el = document.getElementById('tourmap');
    if (!el) return;
    Maps.tourMap(el, Store.days(), (sum) => {
      const note = document.getElementById('tour-route-note');
      const miles = document.getElementById('tour-miles');
      if (!note) return;
      if (!sum) note.textContent = 'Add venue addresses to see the route.';
      else if (sum.error) note.textContent = `${sum.stops} stops · couldn't load drive route`;
      else {
        note.textContent = `${sum.stops} stops · ~${U.fmtDuration(sum.duration)} of driving`;
        miles.textContent = U.fmtDistance(sum.distance).replace(/ (mi|km)$/, '');
      }
    });
  }

  function mountDayMap(d) {
    const el = document.getElementById('daymap');
    if (!el) return;
    const prev = Store.previousStop(d);
    Maps.dayMap(el, d, prev, (r) => {
      if (ctx.day !== d) return;
      const key = U.routeKey(prev, d.venue);
      if (r && !r.error && key) {
        const leg = r.legs[0];
        d.route = { key, fromLabel: prev.label, distance: leg.distance, duration: leg.duration };
        Store.save();
      }
      const box = document.getElementById('route-summary');
      if (!box) return;
      let html = Views.routeSummaryHTML(d, prev);
      if (r && r.error && key) html = `From <strong>${U.esc(prev.label || 'previous stop')}</strong> · couldn't get drive time (no signal?)`;
      if (r && !r.error && d.venue.lat != null && d.hotel.lat != null) {
        const leg = r.legs[r.legs.length - 1];
        html += `<div class="small muted">Venue → lodging: ${U.fmtDistance(leg.distance)} · ${U.fmtDuration(leg.duration)}</div>`;
      }
      box.innerHTML = html;
    });
  }

  // Make sure printed sheets have drive times even for days nobody opened.
  async function fillMissingRoutes(days) {
    let changed = false;
    for (const d of days) {
      const prev = Store.previousStop(d);
      const key = U.routeKey(prev, d.venue);
      if (!key || (d.route && d.route.key === key)) continue;
      try {
        const r = await Maps.route([prev, d.venue]);
        d.route = { key, fromLabel: prev.label, distance: r.distance, duration: r.duration };
        changed = true;
      } catch (e) { /* offline — print without */ }
    }
    if (changed && ctx.view.startsWith('print')) { Store.save(true); renderPrint(); }
  }

  async function locate(what, quiet) {
    const d = ctx.day;
    if (!d) return;
    const obj = d[what];
    const status = document.getElementById('geo-' + what);
    const queries = [];
    if (obj.address) { queries.push(obj.address); if (d.city && !obj.address.includes(d.city.split(',')[0])) queries.push(`${obj.address}, ${d.city}`); }
    if (obj.name && d.city) queries.push(`${obj.name}, ${d.city}`);
    if (!obj.address && !obj.name && d.city && what === 'venue') queries.push(d.city);
    if (!queries.length) { if (!quiet) U.toast('Add an address first'); return; }
    if (status) status.textContent = 'Looking it up…';
    try {
      let r = null;
      for (const q of queries) { r = await Maps.geocode(q); if (r) break; }
      if (!r) { if (status) status.textContent = "Couldn't find that address — try adding the city and state."; return; }
      obj.lat = r.lat; obj.lng = r.lng;
      Store.save(true);
      if (ctx.day !== d) return;
      if (status) status.textContent = '📍 ' + r.display;
      U.$$(`[data-act="locate"][data-what="${what}"]`).forEach((b) => { b.textContent = 'Re-locate'; });
      rerenderSection('travel');
      mountDayMap(d);
    } catch (e) {
      if (status) status.textContent = "Couldn't look that up — no signal?";
    }
  }

  // Geocode new dates in the background so they land on the tour map.
  async function geocodeNewDays(days) {
    for (const d of days) {
      const q = d.venue.name && d.city ? `${d.venue.name}, ${d.city}` : d.city;
      if (!q) continue;
      try {
        let r = await Maps.geocode(q);
        if (!r && d.venue.name && d.city) r = await Maps.geocode(d.city);
        if (r && d.venue.lat == null) { d.venue.lat = r.lat; d.venue.lng = r.lng; }
      } catch (e) { return; }
    }
    Store.save(true);
    if (ctx.view === 'overview') { const y = window.scrollY; app.innerHTML = Views.overview(); mountTourMap(); window.scrollTo(0, y); }
  }

  /* ---------- Partial re-render (keeps focus) ---------- */
  function rerenderSection(name) {
    const host = app.querySelector(`[data-section="${name}"]`);
    if (!host || !ctx.day || !Views.sections[name]) return;
    const active = document.activeElement;
    const bind = active && active.dataset ? active.dataset.bind : null;
    host.innerHTML = Views.sections[name](ctx.day);
    if (name === 'travel') mountDayMap(ctx.day);
    if (bind) { const el = host.querySelector(`[data-bind="${bind}"]`); if (el) el.focus(); }
  }

  function liveUpdate(path) {
    const d = ctx.day;
    if (/^(times|schedule|sets)\b/.test(path)) {
      const host = app.querySelector('[data-section="timeline"]');
      if (host) host.innerHTML = Views.timelineHTML(DaySheet.timeline(d));
    }
    if (path.startsWith('expenses')) {
      const t = document.getElementById('exp-total');
      if (t) t.textContent = U.money(d.expenses.reduce((a, x) => a + (Number(x.amount) || 0), 0));
    }
    if (path === 'city') document.getElementById('day-title').textContent = d.city || 'City TBA';
    if (path === 'venue.name') document.getElementById('day-venue').textContent = d.venue.name;
  }

  /* ---------- Events ---------- */
  function writeBind(t) {
    const val = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.bind && ctx.day) { U.setPath(ctx.day, t.dataset.bind, val); Store.save(); liveUpdate(t.dataset.bind); return true; }
    if (t.dataset.tbind) { Store.tour()[t.dataset.tbind] = val; Store.save(); }
    if (t.dataset.sbind) { Store.settings()[t.dataset.sbind] = val; Store.save(); }
    return false;
  }

  app.addEventListener('input', (ev) => writeBind(ev.target));

  app.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.dataset.act === 'import') return handleImport(t);
    if (t.dataset.act === 'toggle-exp') { ctx.printExp = t.checked; renderPrint(); return; }
    const isDay = writeBind(t);
    if (!isDay) return;
    const p = t.dataset.bind;
    const d = ctx.day;
    if (p === 'date' || p === 'type') { Store.save(true); route(); return; }
    if (p === 'venue.address' || p === 'hotel.address') {
      const what = p.split('.')[0];
      d[what].lat = null; d[what].lng = null;
      Store.save(true);
      if (d[what].address.trim()) locate(what, true);
      else { rerenderSection('travel'); }
    }
    if (/^sets\.\d+\.us$/.test(p)) setTimeout(() => rerenderSection('sets'));
    if (/^contacts\.\d+\.(phone|email)$/.test(p)) setTimeout(() => rerenderSection('contacts'));
  });

  app.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const data = Object.fromEntries(new FormData(f).entries());
    const kind = f.dataset.form;

    if (kind === 'add-day') {
      if (!data.date) return;
      let end = data.end && data.end > data.date ? data.end : data.date;
      const existing = new Set(Store.days().map((d) => d.date));
      const created = [];
      for (let dt = data.date, n = 0; dt <= end && n < 120; dt = U.addDays(dt, 1), n++) {
        if (end !== data.date && existing.has(dt)) continue;
        const d = Store.addDay(dt, data.type);
        d.city = data.city.trim();
        d.venue.name = data.venue.trim();
        created.push(d);
      }
      Store.save(true);
      U.toast(created.length === 1 ? `Added ${U.fmtDate(created[0].date)}` : `Added ${created.length} dates`);
      route();
      geocodeNewDays(created.filter((d) => d.city));
      return;
    }

    if (kind === 'add-exp' && ctx.day) {
      ctx.day.expenses.push({
        id: U.uid(), time: data.time, category: data.category.trim(), description: data.description.trim(),
        amount: data.amount, paidBy: data.paidBy.trim(),
      });
      Store.save(true);
      rerenderSection('expenses');
      const cat = app.querySelector('[data-form="add-exp"] [name="category"]');
      if (cat) cat.focus();
      U.toast('Expense added');
      return;
    }

    if (kind === 'new-tour') {
      Store.addTour(data.name.trim());
      U.toast('Tour created');
      location.hash = '#/';
      route();
    }
  });

  app.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b || b.tagName === 'INPUT') return;
    const act = b.dataset.act;
    const d = ctx.day;

    switch (act) {
      case 'add': {
        const list = b.dataset.list;
        d[list].push(BLANKS[list]());
        Store.save(true);
        rerenderSection(list);
        const rows = app.querySelectorAll(`[data-section="${list}"] .lrow`);
        const first = rows.length && rows[rows.length - 1].querySelector('input');
        if (first) first.focus();
        break;
      }
      case 'add-us':
        d.sets.push({ ...BLANKS.sets(), band: Store.settings().bandName, us: true });
        Store.save(true); rerenderSection('sets');
        break;
      case 'del': {
        const list = b.dataset.list;
        d[list].splice(+b.dataset.i, 1);
        Store.save(true);
        rerenderSection(list);
        liveUpdate(list);
        break;
      }
      case 'copy-contacts': {
        const days = Store.days();
        const i = days.findIndex((x) => x.id === d.id);
        const src = [...days.slice(0, i)].reverse().find((x) => x.contacts.length) || days.find((x) => x.id !== d.id && x.contacts.length);
        if (!src) { U.toast('No other day has contacts yet'); break; }
        src.contacts.forEach((c) => d.contacts.push({ ...c, id: U.uid() }));
        Store.save(true); rerenderSection('contacts');
        U.toast(`Copied ${src.contacts.length} from ${U.fmtDate(src.date)}`);
        break;
      }
      case 'locate': locate(b.dataset.what); break;
      case 'delete-day':
        if (confirm(`Delete ${U.fmtDate(d.date)}${d.city ? ' — ' + d.city : ''}? This can't be undone.`)) {
          Store.deleteDay(d.id); location.hash = '#/';
        }
        break;
      case 'do-print': window.print(); break;
      case 'switch-tour': Store.setTour(b.dataset.id); location.hash = '#/'; break;
      case 'delete-tour': {
        const t = Store.tours().find((x) => x.id === b.dataset.id);
        if (t && confirm(`Delete the tour "${t.name}" and all ${t.days.length} dates? Export a backup first if unsure.`)) {
          Store.deleteTour(t.id); route();
        }
        break;
      }
      case 'export':
        U.download(`rematch-tour-backup-${U.today()}.json`, Store.exportJSON());
        break;
      case 'export-csv': {
        const rows = [['Date', 'Time', 'City', 'Venue', 'Category', 'Description', 'Paid by', 'Amount']];
        Store.days().forEach((x) => x.expenses.forEach((e) => rows.push([x.date, e.time, x.city, x.venue.name, e.category, e.description, e.paidBy, (Number(e.amount) || 0).toFixed(2)])));
        U.download(`${Store.tour().name.replace(/[^\w-]+/g, '-')}-expenses.csv`, rows.map((r) => r.map(U.csvCell).join(',')).join('\n'), 'text/csv');
        break;
      }
    }
  });

  function handleImport(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const mode = input.dataset.mode;
    if (mode === 'replace' && !confirm('Replace everything on this device with the backup?')) { input.value = ''; return; }
    file.text().then((txt) => {
      try { Store.importJSON(txt, mode); U.toast('Backup imported'); route(); }
      catch (e) { U.toast("That file isn't a valid backup"); }
    });
  }

  window.addEventListener('hashchange', route);
  window.addEventListener('afterprint', () => {});
  route();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
