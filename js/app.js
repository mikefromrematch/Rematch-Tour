/* Router + event handling. */
(function () {
  const app = document.getElementById('app');
  const ctx = { view: null, day: null, printExp: false, printIds: [] };

  const BLANKS = {
    schedule: () => ({ id: U.uid(), time: '', label: '' }),
    sets: () => ({ id: U.uid(), band: '', start: '', end: '', us: false }),
    contacts: () => ({ id: U.uid(), role: '', name: '', phone: '', email: '' }),
    guests: () => ({ id: U.uid(), name: '', plus: 0, note: '' }),
  };

  /* ---------- Live viewer state ---------- */
  const viewer = { id: null, unsub: null, meta: null, error: null, raw: null };

  // kind: 'live' = a live link, 'view' = a tour I'm signed in to view (js/viewers.js).
  function enterViewer(id, kind) {
    if (viewer.id === id && Live.kind === kind) return;
    exitViewer();
    viewer.id = id;
    Live.viewing = id;
    Live.kind = kind;
    const mine = kind === 'view';
    document.body.classList.add('viewer');
    document.body.classList.toggle('viewer-in', mine);
    // Show the last copy we saw right away (also covers no signal).
    // Not for signed-in viewing: access can be taken away, and Firestore keeps its own copy offline.
    try {
      const c = mine ? null : JSON.parse(localStorage.getItem('rematch-live:' + id));
      if (c && c.payload) { Store.setShared(c.payload); viewer.raw = JSON.stringify(c.payload); viewer.meta = { updatedAt: c.updatedAt }; }
    } catch (e) { /* ignore */ }
    if (!Live.configured()) { viewer.error = 'not-configured'; return; }
    // The tour changed: wait if they're typing (a memory). Losing access doesn't wait.
    const rerender = (now) => {
      if (viewer.id !== id) return;
      if (now !== true && typing()) { ctx.pendingView = true; return; }
      ctx.keepScroll = true; route();
    };
    (mine ? Viewers.follow : Live.subscribe)(id, (res) => {
      if (viewer.id !== id) return;
      if (!res) {
        viewer.error = 'gone';
        Live.memories = false;
        Store.clearShared();
        try { localStorage.removeItem('rematch-live:' + id); } catch (e) { /* ignore */ }
        return rerender(true);
      }
      viewer.error = null;
      viewer.meta = { updatedAt: res.updatedAt };
      const raw = JSON.stringify(res.payload);
      if (!mine) try { localStorage.setItem('rematch-live:' + id, JSON.stringify({ payload: res.payload, updatedAt: res.updatedAt })); } catch (e) { /* ignore */ }
      const mem = mine && !!res.memories, memChanged = mem !== Live.memories;
      Live.memories = mem;
      if (raw === viewer.raw && Store.isShared() && !memChanged) {
        const el = document.getElementById('viewer-updated');
        if (el) el.textContent = 'updated ' + LiveViews.ago(res.updatedAt);
        return;
      }
      viewer.raw = raw;
      Store.setShared(res.payload);
      rerender(memChanged);
    }, (err) => {
      if (viewer.id !== id || Store.isShared()) return;
      viewer.error = err && err.code === 'signed-out' ? 'signed-out' : 'offline';
      rerender();
    }).then((unsub) => { if (viewer.id === id && Live.kind === kind) viewer.unsub = unsub; else unsub(); })
      .catch(() => { if (!Store.isShared()) { viewer.error = 'offline'; rerender(); } });
  }

  function exitViewer() {
    if (!viewer.id) return;
    if (viewer.unsub) viewer.unsub();
    Object.assign(viewer, { id: null, unsub: null, meta: null, error: null, raw: null });
    Live.viewing = null;
    Live.memories = false;
    Store.clearShared();
    document.body.classList.remove('viewer', 'viewer-in');
  }

  function setNavLinks() {
    U.$('.brand').setAttribute('href', Views.link('/'));
    U.$('[data-nav="overview"]').setAttribute('href', Views.link('/'));
    U.$('[data-nav="today"]').setAttribute('href', Views.link('/today'));
    U.$('[data-nav="memories"]').setAttribute('href', Views.link('/memories'));
    document.body.classList.toggle('viewer-mem', Live.memories);
  }

  /* ---------- Routing ---------- */
  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    let view, id;
    if ((parts[0] === 'live' || parts[0] === 'view') && parts[1]) {
      enterViewer(parts[1], parts[0]);
      view = parts[2] || 'overview';
      id = parts[3];
    } else {
      exitViewer();
      view = parts[0] || 'overview';
      id = parts[1];
    }
    const inViewer = !!Live.viewing;
    if (inViewer && (view === 'expenses' || view === 'tours' || view === 'account' || view === 'admin' || view === 'docs' || view === 'doc' || (view === 'memories' && !Live.memories) || view === 'songs' || view === 'setlists' || view === 'setlist' || view === 'rider' || view === 'inputlist' || view === 'stageplot' || view === 'settlement' || view === 'advance' || view === 'print-book')) view = 'overview';
    document.body.classList.toggle('public-doc', view === 'doc');
    if (view !== 'docs' && view !== 'doc') Docs.closeModal();
    if (view !== 'docs') StagePlot.hide();
    if (view !== 'admin' && ctx.adminUnsub) { ctx.adminUnsub(); ctx.adminUnsub = null; ctx.adminList = null; }
    const keep = ctx.keepScroll || (view === 'day' && ctx.view === 'day' && ctx.day && ctx.day.id === id);
    ctx.keepScroll = false;
    const scroll = window.scrollY;

    Store.flush();
    Suggest.close();
    ctx.view = view;
    ctx.day = null;
    ctx.saved = null;
    ctx.pendingView = false;
    ShowFlyer.keep(view === 'day' ? id : view === 'overview' ? ShowFlyer.TOUR.id : null);
    Memories.tidy();
    setNavLinks();
    document.body.classList.toggle('print-mode', view.startsWith('print') || view === 'setlist' || view === 'rider' || view === 'inputlist' || view === 'stageplot' || view === 'settlement');
    navActive(view === 'day' || view === 'advance' ? 'overview' : view === 'setlists' ? 'songs' : view);

    if (inViewer && !Store.isShared()) {
      const msgs = {
        gone: Live.kind === 'view'
          ? ['Not available', 'This tour is no longer shared with you. <a href="#/tours">See your tours</a>']
          : ['Link turned off', 'This tour is no longer being shared. Ask the band for a new link.'],
        'signed-out': ['Sign in to see this tour', '<a class="btn btn-primary" href="#/account">Sign in</a>'],
        'not-configured': ['Not set up yet', "Live sharing isn't set up on this site yet."],
        offline: ["Can't load the tour", 'Check your connection and try again.'],
      };
      const [t, b] = msgs[viewer.error] || ['Loading tour…', 'One moment.'];
      app.innerHTML = LiveViews.viewerMessage(t, b);
      return;
    }

    if (view === 'today') return goToday();

    if (view === 'day') {
      const d = Store.day(id);
      if (!d) { location.replace(Views.link('/')); return; }
      ctx.day = d;
      if (d.date === (todayDay() || {}).date) navActive('today');
      app.innerHTML = inViewer ? LiveViews.viewerDay(d, viewer.meta) : Views.day(d);
      drawVenueMemory();
      renderSlPanel();
      if (ctx.advance && ctx.advance.dayId !== d.id) ctx.advance = null;
      if (ctx.toolsDay !== d.id) { ctx.advMailOpen = false; ctx.advRider = false; ctx.guestMailOpen = false; ctx.toolsDay = d.id; }
      if (!inViewer && ctx.advance) renderAdvance();
      mountDayMap(d);
      mountWeather(d);
      if (!inViewer) { if (ctx.advMailOpen) renderAdvMail(); if (ctx.guestMailOpen) renderGuestMail(); }
    } else if (view === 'expenses') {
      app.innerHTML = Views.expenses();
    } else if (view === 'advance') {
      app.innerHTML = AdvBoard.page();
    } else if (view === 'docs') {
      if (window.Cloud && Cloud.state !== 'off') Cloud.boot();
      app.innerHTML = Docs.page();
    } else if (view === 'memories') {
      if (window.Cloud && Cloud.state !== 'off') Cloud.boot();
      app.innerHTML = Memories.page();
    } else if (view === 'songs') {
      if (window.Cloud && Cloud.state !== 'off') Cloud.boot();
      app.innerHTML = Songs.page();
    } else if (view === 'setlists') {
      if (window.Cloud && Cloud.state !== 'off') Cloud.boot();
      ctx.saved = (id && SavedSets.find(id)) || null;
      ctx.savedId = id || null;
      app.innerHTML = SavedSets.page(id);
    } else if (view === 'doc' && id) {
      app.innerHTML = Docs.publicPage(id);
    } else if (view === 'tours') {
      app.innerHTML = Views.tours();
    } else if (view === 'admin') {
      app.innerHTML = Views.admin(ctx.adminList, ctx.adminError);
      startAdminList();
    } else if (view === 'account') {
      if (window.Cloud && Cloud.state !== 'off') Cloud.boot();
      app.innerHTML = Views.account(id);
    } else if (view === 'setlist') {
      const d = Store.day(id);
      if (!d) { location.replace(Views.link('/')); return; }
      ctx.day = d;
      app.innerHTML = Views.setlistPrint(d);
      SetlistPrint.ready();
    } else if (view === 'settlement') {
      const d = Store.day(id);
      if (!d || d.type !== 'show') { location.replace(d ? `#/day/${d.id}` : Views.link('/')); return; }
      app.innerHTML = SettleSheet.print(d, parts[2] === 'venue');
    } else if (view === 'rider') {
      const d = id === 'band' ? null : Store.day(id);
      if (!d && id !== 'band') { location.replace(Views.link('/')); return; }
      if (window.Cloud && Cloud.state !== 'off') Cloud.boot();
      Rider.start();
      app.innerHTML = Rider.print(d) || Rider.waiting(d);
    } else if ((view === 'inputlist' || view === 'stageplot') && id) {
      const M = view === 'inputlist' ? InputList : StagePlot;
      if (window.Cloud && Cloud.state !== 'off') Cloud.boot();
      app.innerHTML = M.print(id) || M.waiting(id);
    } else if (view === 'print-book') {
      if (!Store.days().length) { location.replace('#/'); return; }
      app.innerHTML = TourBook.screen();
      TourBook.draw();
      fillMissingRoutes(Store.days());
    } else if (view === 'print' || view === 'print-all') {
      let days;
      if (view === 'print') { const d = Store.day(id); days = d ? [d] : []; }
      else days = Store.days();
      if (!days.length) { location.replace(Views.link('/')); return; }
      ctx.printIds = days.map((d) => d.id);
      renderPrint();
      fillMissingRoutes(days);
    } else {
      ctx.view = 'overview';
      if (inViewer) {
        app.innerHTML = LiveViews.viewerOverview(viewer.meta);
      } else {
        app.innerHTML = Views.overview();
        if (ctx.shareOpen) renderSharePanel();
        if (ctx.flyer) renderFlyer();
      }
      mountTourMap();
    }
    window.scrollTo(0, keep ? scroll : 0);
  }

  function navActive(name) {
    U.$$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
    // On phones the menu slides sideways: keep the open page's item in sight.
    const nav = U.$('.mainnav'), on = U.$('.mainnav .active');
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft += on.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - on.offsetWidth) / 2;
  }

  // The day the Today link opens: today's, else the next one coming up.
  function todayDay() {
    const days = Store.days();
    const t = U.today();
    return days.find((x) => x.date === t) || days.find((x) => x.date > t);
  }
  function goToday() {
    const days = Store.days();
    const d = todayDay();
    if (d) location.replace(Views.link('/day/' + d.id));
    else { U.toast(days.length ? 'No dates today or coming up' : 'Add some dates first'); location.replace(Views.link('/')); }
  }

  /* ---------- Admin ---------- */
  function startAdminList() {
    if (ctx.adminUnsub || !window.Cloud || !Cloud.isAdmin() || !Cloud.f) return;
    ctx.adminUnsub = Cloud.listAllTours((list) => {
      ctx.adminList = list; ctx.adminError = null;
      if (ctx.view === 'admin') { const y = window.scrollY; app.innerHTML = Views.admin(list); window.scrollTo(0, y); }
    }, (e) => {
      ctx.adminError = Cloud.friendly(e); ctx.adminUnsub = null;
      if (ctx.view === 'admin') app.innerHTML = Views.admin(null, ctx.adminError);
    });
  }

  /* ---------- Accounts ---------- */
  function authBusy(on) {
    U.$$('.auth-card button, .auth-card input', app).forEach((el) => { el.disabled = on; });
    const err = document.getElementById('auth-error');
    if (err && on) err.textContent = '';
  }
  function authFail(e) {
    authBusy(false);
    const err = document.getElementById('auth-error');
    const msg = Cloud.friendly(e);
    if (err) err.textContent = msg; else U.toast(msg);
  }
  function afterSignIn() {
    U.toast('Signed in');
    if (location.hash.startsWith('#/account')) location.hash = '#/account';
    route();
  }

  function setAccountNav() {
    const a = document.getElementById('nav-account');
    if (!a) return;
    const on = window.Cloud && Cloud.state === 'signed-in';
    if (on) { a.innerHTML = Profiles.avatar(Cloud.user.uid, Cloud.user.name || Cloud.user.email, 'avatar-nav'); a.setAttribute('aria-label', 'Account'); }
    else { a.textContent = 'Sign in'; a.removeAttribute('aria-label'); }
    a.hidden = !window.Cloud || Cloud.state === 'off';
    a.classList.toggle('is-signed-in', !!on);
  }

  // Re-render when the cloud changes something, but never while someone is typing.
  function typing() {
    const el = document.activeElement;
    return !!el && app.contains(el) && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  }
  function cloudRerender() {
    if (typing()) { ctx.pendingRemote = true; return; }
    ctx.pendingRemote = false;
    if (Live.viewing) return;
    ctx.keepScroll = true;
    route();
  }
  app.addEventListener('focusout', () => {
    setTimeout(() => {
      if (typing()) return;
      if (ctx.pendingView && Live.viewing) { ctx.keepScroll = true; route(); } else if (ctx.pendingRemote) cloudRerender();
    }, 250);
  });

  window.addEventListener('cloud', (ev) => {
    const d = ev.detail;
    if (d.type === 'auth') {
      setAccountNav();
      // Signed in or out while looking at a tour I can view: start over.
      if (Live.viewing && Live.kind === 'view' && (viewer.error === 'signed-out') === (Cloud.state === 'signed-in')) { exitViewer(); route(); return; }
      // A day page opened before sign-in finished: its flyer and Memories box need an account.
      if (['account', 'tours', 'admin', 'docs', 'memories', 'songs', 'setlists', 'day'].includes(ctx.view)) cloudRerender();
    } else if (d.type === 'change') {
      if (ctx.view === 'day' && ctx.day && d.dayIds && d.tourId && !d.dayIds.includes(ctx.day.id) && !d.tours) {
        // Another day changed; only the prev/next labels could differ. Skip the re-render.
        return;
      }
      cloudRerender();
    } else if (d.type === 'status') {
      const el = document.getElementById('cloud-status');
      if (el) el.innerHTML = Views.syncLine();
    }
  });

  window.addEventListener('viewers', () => { if (ctx.view === 'tours' || (ctx.view === 'overview' && !Live.viewing && !Store.days().length)) cloudRerender(); });
  window.addEventListener('docs', () => { if (ctx.view === 'docs') cloudRerender(); });
  window.addEventListener('songs', () => { if ((ctx.view === 'day' && ctx.day) || ctx.saved) rerenderSection('setlist'); });
  window.addEventListener('savedsets', (ev) => {
    if (ctx.view === 'day' && ctx.day) { rerenderSection('setlist'); return; }
    if (ctx.view !== 'setlists') return;
    if (ctx.saved) {
      if (ev.detail.gone.includes(ctx.saved.id)) { U.toast(`"${ctx.saved.name}" was deleted`); location.hash = '#/setlists'; return; }
      rerenderSection('setlist');
      const name = app.querySelector('[data-set-name]');
      if (name && name !== document.activeElement) name.value = ctx.saved.name;
    } else cloudRerender();
  });

  /* ---------- Flyer import ---------- */
  function renderFlyer() {
    const host = document.getElementById('flyer-host');
    if (host) host.innerHTML = Views.flyerPanel(ctx.flyer);
  }

  function flyerExisting(date) {
    return Store.days().find((d) => d.date === date) || null;
  }

  function refreshFlyerRow(i) {
    const f = ctx.flyer;
    const r = f && f.rows[i];
    if (!r) return;
    const meta = document.getElementById('fl-meta-' + i);
    if (meta) meta.innerHTML = Views.flyerMeta(r);
    const dow = document.getElementById('fl-dow-' + i);
    if (dow) dow.textContent = U.parseDate(r.date).toLocaleDateString(undefined, { weekday: 'short' });
    const row = app.querySelector(`.fl-row[data-row="${i}"]`);
    if (row) row.classList.toggle('is-off', !r.include);
    const btn = app.querySelector('[data-act="flyer-add"]');
    if (btn) {
      const n = f.rows.filter((x) => x.include).length;
      btn.textContent = `Add ${n} date${n === 1 ? '' : 's'}`;
      btn.disabled = !n;
    }
  }

  const norm = (x) => String(x || '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
  async function lookupFlyerVenues(f, rows = f.rows, quiet = false) {
    for (const r of rows) {
      if (ctx.flyer !== f) return;
      if (!r.venue || !r.city) continue;
      if (!quiet) { r.looking = true; refreshFlyerRow(r.i); }
      try {
        const results = await Maps.searchPlaces(`${r.venue}, ${r.city}`, null);
        const want = norm(r.venue);
        const hit = results.find((x) => { const n = norm(x.name); return n && want && (n.includes(want.slice(0, 6)) || want.includes(n.slice(0, 6))); });
        if (hit && hit.hasStreet) { r.match = { address: hit.address, lat: hit.lat, lng: hit.lng }; r.useAddr = true; }
      } catch (e) { /* offline: skip */ }
      r.looking = false;
      if (ctx.flyer === f) refreshFlyerRow(r.i);
    }
  }

  async function startFlyer(file) {
    const f = { status: 'reading', preview: null, rows: [] };
    ctx.flyer = f;
    if (file.type.startsWith('image/')) f.preview = URL.createObjectURL(file);
    renderFlyer();
    try {
      const res = await Flyer.read(file);
      if (ctx.flyer !== f) return;
      if (f.preview && f.preview.startsWith('blob:')) URL.revokeObjectURL(f.preview);
      f.preview = res.preview;
      f.status = 'review';
      f.tourName = res.tourName;
      const t = Store.tour();
      f.rename = !!res.tourName && (!t.days.length || /^(rematch tour|new tour|tour)$/i.test(t.name.trim()));
      f.file = file;
      f.canKeep = f.keep = !!res.shows.length && ShowFlyer.canAdd();
      f.rows = res.shows.map((sh, i) => {
        const existing = !!flyerExisting(sh.date);
        return { ...sh, i, existing, include: true, match: null, useAddr: false, looking: false };
      });
      renderFlyer();
      lookupFlyerVenues(f);
    } catch (e) {
      if (ctx.flyer !== f) return;
      f.status = 'error';
      f.error = Flyer.friendly(e);
      renderFlyer();
    }
  }

  function addFlyerDates() {
    const f = ctx.flyer;
    if (!f) return;
    const touched = [];
    let added = 0, updated = 0;
    f.rows.filter((r) => r.include && r.date).forEach((r) => {
      let d = flyerExisting(r.date);
      if (d) updated++;
      else { d = Store.addDay(r.date, 'show'); added++; }
      if (!d.city && r.city) d.city = r.city;
      if (!d.venue.name && r.venue) d.venue.name = r.venue;
      if (r.notes && !d.notes.includes(r.notes)) d.notes = d.notes ? `${d.notes}\n${r.notes}` : r.notes;
      if (r.useAddr && r.match && d.venue.lat == null) {
        d.venue.address = r.match.address;
        d.venue.lat = r.match.lat;
        d.venue.lng = r.match.lng;
      }
      touched.push(d);
    });
    if (f.rename && f.tourName) Store.tour().name = f.tourName;
    Store.save(true);
    ctx.flyer = null;
    U.toast([added && `Added ${added} date${added === 1 ? '' : 's'}`, updated && `filled in ${updated}`].filter(Boolean).join(', ') || 'Nothing added');
    route();
    geocodeCities(touched.filter((d) => d.city && d.venue.lat == null));
    // One date: that show's flyer. Several: the tour's.
    if (f.keep && f.rows.length > 1 && touched.length) ShowFlyer.keepFrom(Store.tour().id, ShowFlyer.TOUR, f.file);
    else if (f.keep && touched.length && touched[0].type === 'show') ShowFlyer.keepFrom(Store.tour().id, touched[0], f.file, !!added);
  }

  /* ---------- Show-day tools ---------- */
  function refreshChecklistBadge() {
    const card = document.getElementById('sec-checklist');
    if (!card || !ctx.day) return;
    const h = card.querySelector('.card-h');
    let badge = h.querySelector('.small');
    const p = ShowDay.checklistProgress(ctx.day);
    if (!p) { if (badge) badge.remove(); return; }
    if (!badge) { badge = document.createElement('span'); badge.className = 'small muted'; h.appendChild(badge); }
    badge.textContent = `${p.done}/${p.total}`;
  }

  function renderAdvMail() {
    const host = document.getElementById('advmail-host');
    if (host) host.innerHTML = ctx.advMailOpen && ctx.day ? Views.advanceMailPanel(ctx.day, ctx.advTo || 0, ctx.advRider) : '';
    const body = document.getElementById('advmail-body');
    ctx.advText = body ? body.value : '';
    if (ctx.advMailOpen && host) host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  // Putting the rider in (or taking it out) rewrites the message, so ask if it's been edited.
  function setAdvRider(on) {
    const body = document.getElementById('advmail-body');
    if (body && body.value !== ctx.advText && !confirm('This rewrites the message, so your changes to it will be lost. Go ahead?')) return false;
    ctx.advRider = on;
    ctx.advMailOpen = true;
    renderAdvMail();
    return true;
  }
  function renderGuestMail() {
    const host = document.getElementById('guestmail-host');
    if (host) host.innerHTML = ctx.guestMailOpen && ctx.day ? Views.guestMailPanel(ctx.day) : '';
  }
  function copyFrom(id) {
    const el = document.getElementById(id);
    if (!el) return;
    navigator.clipboard.writeText(el.value).then(() => U.toast('Copied'), () => { el.select(); document.execCommand('copy'); U.toast('Copied'); });
  }
  function shareFrom(id, title) {
    const el = document.getElementById(id);
    if (el && navigator.share) navigator.share(Object.assign({ text: el.value }, title ? { title } : {})).catch(() => {});
  }

  async function mountWeather(d) {
    const box = document.getElementById('weather-box');
    if (!box) return;
    let w;
    try { w = await ShowDay.weather(d); } catch (e) { w = { status: 'error' }; }
    if (ctx.day !== d) return;
    const el = document.getElementById('weather-box');
    if (el) el.innerHTML = ShowDay.weatherHTML(d, w);
  }

  async function scanReceipt(file) {
    const d = ctx.day;
    const status = document.getElementById('receipt-status');
    if (status) { status.className = 'small'; status.textContent = 'Reading receipt…'; }
    try {
      const r = await ShowDay.readReceipt(file, d, Views.CATEGORIES);
      if (ctx.day !== d) return;
      const f = app.querySelector('[data-form="add-exp"]');
      if (!f) return;
      const set = (name, v) => { if (v) f.elements[name].value = v; };
      set('amount', r.amount); set('category', r.category); set('description', r.description); set('time', r.time);
      const st = document.getElementById('receipt-status');
      const bits = [];
      if (!r.amount) bits.push("couldn't find the total");
      if (r.date && r.date !== d.date) bits.push(`receipt is dated ${U.fmtDate(r.date)}`);
      if (st) {
        st.className = bits.length ? 'small warn' : 'small cloud-yes';
        st.textContent = (r.merchant ? `Filled in from ${r.merchant}. ` : 'Filled in. ') + (bits.length ? `Check it: ${bits.join(', ')}. ` : '') + 'Check it, then tap Add.';
      }
      (f.elements.amount.value ? f.elements.paidBy : f.elements.amount).focus();
    } catch (e) {
      const st = document.getElementById('receipt-status');
      if (st) { st.className = 'small warn'; st.textContent = Flyer.friendly(e).replace(/flyer/gi, 'receipt'); }
    }
  }

  /* ---------- Advance email scan (day page) ---------- */
  function renderAdvance() {
    const host = document.getElementById('advance-host');
    if (host) host.innerHTML = ctx.day ? Views.advancePanel(ctx.advance, ctx.day) : '';
  }

  function refreshAdvanceButton() {
    const a = ctx.advance;
    const btn = app.querySelector('[data-act="adv-apply"]');
    if (!a || !btn) return;
    const n = a.rows.filter((r) => r.include).length;
    btn.textContent = `Add ${n} to this day`;
    btn.disabled = !n;
  }

  async function startAdvance(files) {
    const d = ctx.day;
    if (!d || !files.length) return;
    if (files.length > Advance.MAX_FILES) U.toast(`Using the first ${Advance.MAX_FILES} screenshots`);
    const a = { status: 'reading', dayId: d.id, previews: [], rows: [] };
    a.previews = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, 4).map((f) => URL.createObjectURL(f));
    ctx.advance = a;
    renderAdvance();
    const host = document.getElementById('advance-host');
    if (host) host.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      const res = await Advance.read(files, d);
      if (ctx.advance !== a) return;
      a.previews.forEach((u) => URL.revokeObjectURL(u));
      a.previews = res.previews;
      const rv = Advance.review(d, res.data);
      a.rows = rv.rows;
      a.emailDate = rv.emailDate;
      a.status = 'review';
    } catch (e) {
      if (ctx.advance !== a) return;
      a.status = 'error';
      a.error = Advance.friendly(e);
    }
    if (ctx.day && ctx.day.id === a.dayId) renderAdvance();
  }

  function applyAdvance() {
    const a = ctx.advance, d = ctx.day;
    if (!a || !d || d.id !== a.dayId) return;
    const res = Advance.apply(d, a.rows);
    Store.save(true);
    ctx.advance = null;
    ctx.keepScroll = true;
    route();
    U.toast(`Added ${res.count} item${res.count === 1 ? '' : 's'} from the email`);
    res.relocate.forEach((what) => locate(what, true));
  }

  /* ---------- Share panel (owner) ---------- */
  function renderSharePanel() {
    const host = document.getElementById('share-host');
    if (host) host.innerHTML = ctx.shareOpen ? LiveViews.sharePanel(Store.tour()) : '';
  }

  function readOpts() {
    const o = Object.assign({}, LiveViews.DEFAULT_OPTS);
    U.$$('[data-liveopt]', app).forEach((c) => { o[c.dataset.liveopt] = c.checked; });
    return o;
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      const el = document.getElementById('live-url');
      if (el) { el.select(); try { return document.execCommand('copy'); } catch (x) { return false; } }
      return false;
    }
  }

  window.addEventListener('live-status', () => {
    const el = document.getElementById('live-status');
    if (!el || Live.viewing) return;
    const tour = Store.tour();
    if (tour.live) el.innerHTML = LiveViews.statusText(tour);
    else el.textContent = Live.status.state === 'syncing' ? 'Creating link…' : (Live.status.error || '');
  });

  // The file name for this print page's PDF (phones that can't print share one).
  function pdfName() {
    const band = Store.settings().bandName || 'Rematch', parts = location.hash.replace(/^#\/?/, '').split('/');
    const when = (id) => { const d = id && Store.day(id); return d ? ' ' + U.fmtDate(d.date, { month: 'short', day: 'numeric' }) : ''; };
    const bar = document.querySelector('.print-toolbar .muted');
    const what = {
      print: () => `day sheet${when(parts[1])}`, 'print-all': () => 'day sheets', 'print-book': () => 'tour book',
      settlement: () => `settlement${when(parts[1])}${parts[2] === 'venue' ? ' (venue copy)' : ''}`,
      rider: () => `rider${parts[1] === 'band' ? '' : when(parts[1])}`, inputlist: () => 'input list', stageplot: () => 'stage plot',
      doc: () => (bar ? bar.textContent.split(' · ')[0] : 'document'),
    }[ctx.view];
    return `${band} ${what ? what() : 'printout'}.pdf`.replace(/[\\/:*?"<>|]+/g, '-');
  }

  function renderPrint() {
    if (ctx.view === 'print-book') { TourBook.draw(); return; }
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
        UpNext.refresh(d);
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

  // Pin new dates to their city in the background so they show on the tour map.
  // The venue itself is only pinned when someone picks a suggestion or enters an address.
  async function geocodeCities(days) {
    let changed = false;
    for (const d of days) {
      if (!d.city || d.cityGeo) continue;
      try {
        const r = await Maps.geocode(d.city);
        if (r) { d.cityGeo = { lat: r.lat, lng: r.lng }; changed = true; }
      } catch (e) { break; }
    }
    if (!changed) return;
    Store.save(true);
    if (ctx.view === 'overview') { const y = window.scrollY; app.innerHTML = Views.overview(); mountTourMap(); window.scrollTo(0, y); }
    else if (ctx.view === 'day' && ctx.day && days.includes(ctx.day)) { rerenderSection('travel'); }
  }

  /* ---------- Place suggestions (venue / hotel) ---------- */
  const Suggest = {
    input: null, box: null, items: [], idx: -1, seq: 0,

    context(input) {
      const kind = input.dataset.suggest;
      if (kind === 'newvenue') {
        const city = input.form.elements.city.value.trim();
        return { kind, city, bias: null };
      }
      const d = ctx.day;
      const bias = d.cityGeo || (d.venue.lat != null ? d.venue : null) || Store.previousStop(d);
      return { kind, city: d.city, bias };
    },

    search: U.debounce(async (input) => {
      const q = input.value.trim();
      if (q.length < 3 || document.activeElement !== input) { Suggest.close(); return; }
      const { city, bias } = Suggest.context(input);
      const query = city && !q.toLowerCase().includes(city.split(',')[0].toLowerCase()) ? `${q}, ${city}` : q;
      const seq = ++Suggest.seq;
      let results = [];
      try {
        results = await Maps.searchPlaces(query, bias);
        // If the city made the search too narrow, try the name alone.
        if (!results.length && query !== q) results = await Maps.searchPlaces(q, bias);
      } catch (e) {
        if (seq === Suggest.seq) Suggest.show(input, [], `Can't search right now (no signal?). ${input.dataset.suggest === 'food' ? 'You can still save the name.' : 'Type the address below.'}`);
        return;
      }
      if (seq !== Suggest.seq || document.activeElement !== input) return;
      const food = input.dataset.suggest === 'food';
      Suggest.show(input, results, food ? (results.length ? 'Not in the list? Just save the name.' : 'No matches. You can still save the name.')
        : results.length ? 'Not in the list? Just type the address below.' : 'No matches. Type the address below.');
    }, 300),

    show(input, items, note) {
      Suggest.close();
      Suggest.input = input;
      Suggest.items = items;
      Suggest.idx = -1;
      const box = document.createElement('div');
      box.className = 'suggest';
      box.setAttribute('role', 'listbox');
      box.innerHTML = items.map((r, i) => `
        <button type="button" class="sug" data-i="${i}" role="option">
          <div><span class="sug-name">${U.esc(r.name)}</span>${r.kind ? `<span class="sug-kind">${U.esc(r.kind)}</span>` : ''}</div>
          <div class="sug-addr">${U.esc(r.address || r.city)}</div>
        </button>`).join('') + `<div class="sug-note">${U.esc(note)}</div>`;
      // mousedown so the pick lands before the input loses focus
      box.addEventListener('mousedown', (ev) => {
        const b = ev.target.closest('.sug');
        ev.preventDefault();
        if (b) Suggest.pick(+b.dataset.i);
      });
      input.closest('.fld').appendChild(box);
      Suggest.box = box;
    },

    move(dir) {
      if (!Suggest.box || !Suggest.items.length) return;
      Suggest.idx = (Suggest.idx + dir + Suggest.items.length) % Suggest.items.length;
      U.$$('.sug', Suggest.box).forEach((b, i) => b.classList.toggle('on', i === Suggest.idx));
    },

    close() {
      Suggest.seq++;
      if (Suggest.box) Suggest.box.remove();
      Suggest.box = null; Suggest.items = []; Suggest.idx = -1;
    },

    pick(i) {
      const r = Suggest.items[i];
      const input = Suggest.input;
      if (!r || !input) return;
      Suggest.close();
      const kind = input.dataset.suggest;
      const address = r.hasStreet ? r.address : (r.address || r.city);

      if (kind === 'food') {
        const f = input.form.elements;
        input.value = r.name;
        f.address.value = address; f.lat.value = r.lat; f.lng.value = r.lng;
        return;
      }

      if (kind === 'newvenue') {
        const f = input.form.elements;
        input.value = r.name;
        f.vAddress.value = address; f.vLat.value = r.lat; f.vLng.value = r.lng; f.vCity.value = r.city;
        if (!f.city.value.trim() && r.city) f.city.value = r.city;
        document.getElementById('newvenue-note').textContent = '📍 ' + address;
        return;
      }

      const d = ctx.day;
      const obj = d[kind];
      obj.name = r.name;
      obj.address = address;
      obj.lat = r.lat; obj.lng = r.lng;
      const setVal = (bind, v) => { const el = app.querySelector(`[data-bind="${bind}"]`); if (el) el.value = v; };
      setVal(`${kind}.name`, obj.name);
      setVal(`${kind}.address`, obj.address);
      if (!d.city && r.city) { d.city = r.city; setVal('city', d.city); liveUpdate('city'); }
      if (kind === 'venue') liveUpdate('venue.name');
      Store.save(true);
      const status = document.getElementById('geo-' + kind);
      if (status) status.textContent = '📍 On the map' + (r.hasStreet ? '' : ' — no street address listed, add it if you have it');
      U.$$(`[data-act="locate"][data-what="${kind}"]`).forEach((b) => { b.textContent = 'Re-locate'; });
      rerenderSection('travel');
    },
  };

  app.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.matches && ev.target.matches('[data-sl-break]')) {
      ev.preventDefault();
      slSaveLabel(ev.target);
      ev.target.blur();
      return;
    }
    if (ev.key === 'Enter' && ev.target.matches && ev.target.matches('[data-set-name]')) { ev.preventDefault(); ev.target.blur(); return; }
    if (ev.key === 'Enter' && ev.target.matches && ev.target.matches('[data-setlist-type]')) {
      ev.preventDefault();
      const t = ev.target.value;
      if (!Setlist.clean(t)) return;
      ev.target.value = '';
      slAddTitle(t);
      return;
    }
    if (!Suggest.box || ev.target !== Suggest.input) return;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); Suggest.move(1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); Suggest.move(-1); }
    else if (ev.key === 'Enter' && Suggest.idx >= 0) { ev.preventDefault(); Suggest.pick(Suggest.idx); }
    else if (ev.key === 'Escape') { Suggest.close(); }
  });
  app.addEventListener('focusout', (ev) => {
    if (ev.target === Suggest.input) setTimeout(() => { if (document.activeElement !== Suggest.input) Suggest.close(); }, 150);
  });

  /* ---------- Setlist card ---------- */
  // What's typed in the setlist card survives a re-render (own edits, catalog or cloud updates).
  // What the setlist editor is working on: the show on screen, or a saved setlist.
  const slOn = () => ctx.saved || ctx.day;
  const slSave = (x) => { if (x.saved) SavedSets.save(x); else Store.save(true); };
  // By id, without Store.day(), which would switch the current tour.
  const anyDay = (id) => Store.ownTours().flatMap((t) => t.days).find((x) => x.id === id);

  function slKeep(host) {
    const type = host.querySelector('[data-setlist-type]');
    const search = host.querySelector('[data-setlist-search]');
    const a = document.activeElement;
    let focus = null, brk = null;
    if (a && host.contains(a)) {
      if (a.matches('[data-sl-break]')) brk = { id: a.dataset.slBreak, value: a.value, start: a.selectionStart, end: a.selectionEnd };
      else focus = a.matches('[data-setlist-search]') ? 'search' : a.matches('[data-setlist-type]') ? 'type' : a.closest('[data-form=sl-save]') ? 'save' : null;
    }
    return { type: type ? type.value : '', search: search ? search.value : '', focus, brk };
  }
  function slRestore(host, k) {
    const type = host.querySelector('[data-setlist-type]');
    const search = host.querySelector('[data-setlist-search]');
    if (type) type.value = k.type;
    if (search) { search.value = k.search; slFilter(); }
    if (k.brk) {
      const b = U.$$('[data-sl-break]', host).find((x) => x.dataset.slBreak === k.brk.id);
      if (b) { b.value = k.brk.value; b.focus(); try { b.setSelectionRange(k.brk.start, k.brk.end); } catch (x) { /* ignore */ } }
    }
    const count = document.getElementById('sl-count');
    if (count) count.outerHTML = Views.setlistCount(slOn());
    renderSlPanel();
    const el = k.focus === 'search' ? search : k.focus === 'type' ? type : k.focus === 'save' ? host.querySelector('[data-form=sl-save] input') : null;
    if (el) el.focus();
  }
  function slFilter() {
    const s = app.querySelector('[data-setlist-search]');
    const q = s ? s.value.trim().toLowerCase() : '';
    U.$$('.sl-song', app).forEach((b) => { b.hidden = !!q && !b.dataset.key.includes(q); });
  }
  function slChanged() { slSave(slOn()); rerenderSection('setlist'); }
  function slAddTitle(title) {
    const d = slOn();
    if (!d) return;
    const known = window.Songs && Songs.find(title);
    const item = Setlist.add(d.setlist, known ? known.title : title);
    if (!item) return;
    if (!known && window.Songs && Songs.ready) Songs.add(item.title).catch((x) => console.warn('song add', x));
    slChanged();
  }
  // The panel under a show's setlist: copy from a show, use a saved setlist, or save this one.
  function renderSlPanel() {
    const host = document.getElementById('sl-copy-host');
    if (!host || !ctx.day) return;
    const p = ctx.slPanel && ctx.slPanel.dayId === ctx.day.id ? ctx.slPanel : null;
    if (!p) { host.innerHTML = ''; return; }
    const cancel = '<button type="button" class="btn btn-sm btn-ghost" data-act="sl-panel-close">Cancel</button>';
    if (p.kind === 'save') {
      host.innerHTML = `<form class="sl-copy" data-form="sl-save" autocomplete="off">
        <input name="name" value="${U.esc(p.name)}" placeholder="Name this setlist…" maxlength="${Setlist.MAX}" aria-label="Setlist name" required enterkeyhint="done">
        <button class="btn btn-sm btn-primary">Save</button>${cancel}</form>`;
      return;
    }
    if (p.kind === 'use') {
      host.innerHTML = `<div class="sl-copy"><div class="small muted">Use a saved setlist:</div>
        ${SavedSets.list.map((x) => `<button class="btn btn-sm" data-act="sl-use-go" data-id="${U.esc(x.id)}">${U.esc(x.name)} (${Setlist.count(x.setlist)})</button>`).join('')}${cancel}</div>`;
      return;
    }
    const now = Store.tour();
    const tours = [now, ...Store.ownTours().filter((t) => t !== now)].map((t) => ({
      t, days: t.days.filter((x) => x.id !== ctx.day.id && x.type === 'show' && x.setlist.length).sort((a, b) => (a.date < b.date ? 1 : -1)),
    })).filter((x) => x.days.length);
    host.innerHTML = `<div class="sl-copy"><div class="small muted">Copy the setlist from:</div>
      <div class="sl-shows">${tours.map(({ t, days }) => `${tours.length > 1 || t !== now ? `<div class="small muted">${U.esc(t.name)}</div>` : ''}${days.map((x) => `<button class="btn btn-sm" data-act="sl-copy-go" data-day="${U.esc(x.id)}">${U.esc(U.fmtDate(x.date, Object.assign({ month: 'short', day: 'numeric' }, t === now ? { weekday: 'short' } : { year: 'numeric' })))}${x.city ? ' · ' + U.esc(x.city) : ''} (${Setlist.count(x.setlist)})</button>`).join('')}`).join('')}</div>${cancel}</div>`;
  }
  function slPanel(kind) {
    ctx.slPanel = kind ? { dayId: ctx.day.id, kind, name: '' } : null;
    renderSlPanel();
    const input = app.querySelector('[data-form=sl-save] input');
    if (input) input.focus();
  }
  function slReplace(list, from) {
    const d = ctx.day;
    if (d.setlist.length && !confirm(`Replace this setlist with ${from}?`)) return;
    d.setlist = Setlist.copy(list);
    ctx.slPanel = null;
    slChanged();
  }
  function slSaveAs(name) {
    const have = SavedSets.byName(name);
    if (have) {
      if (!confirm(`Replace the saved setlist "${have.name}" with this one?`)) return;
      have.setlist = Setlist.copy(ctx.day.setlist);
      SavedSets.save(have);
    } else if (!SavedSets.create(name, ctx.day.setlist)) return;
    ctx.slPanel = null;
    renderSlPanel();
    U.toast(`Saved "${Setlist.clean(have ? have.name : name)}". Find it under Songs → Setlists.`);
  }
  function slSaveLabel(input) {
    const d = slOn();
    if (!d) return;
    if (Setlist.setLabel(d.setlist, input.dataset.slBreak, input.value)) {
      input.value = d.setlist.find((x) => x.id === input.dataset.slBreak).title;
      slSave(d);
    }
  }
  function slUndo(from, removed) {
    const x = from.saved ? SavedSets.find(from.id) : anyDay(from.id);
    if (!x) return;
    Setlist.restore(x.setlist, removed);
    slSave(x);
    if (slOn() && slOn().id === x.id) rerenderSection('setlist');
  }

  /* ---------- Partial re-render (keeps focus) ---------- */
  function rerenderSection(name) {
    const host = app.querySelector(`[data-section="${name}"]`);
    const on = name === 'setlist' ? slOn() : ctx.day;
    if (!host || !on || !Views.sections[name]) return;
    const active = document.activeElement;
    const bind = active && active.dataset ? active.dataset.bind : null;
    const keep = name === 'setlist' ? slKeep(host) : null;
    host.innerHTML = Views.sections[name](on);
    if (keep) slRestore(host, keep);
    if (name === 'travel') mountDayMap(ctx.day);
    if (name === 'checklist' && ctx.advMailOpen) renderAdvMail();
    if (name === 'expenses') { const el = document.getElementById('settle-summary'); if (el) el.innerHTML = ShowDay.settlementSummary(ctx.day); }
    if (name === 'guests' && ctx.guestMailOpen) renderGuestMail();
    if (bind) { const el = host.querySelector(`[data-bind="${bind}"]`); if (el) el.focus(); }
    refreshVenueMemory();
  }

  /* ---------- Venue memory ---------- */
  const vmPicks = () => {
    if (!ctx.vm || ctx.vm.dayId !== ctx.day.id) ctx.vm = { dayId: ctx.day.id, picks: {} };
    return ctx.vm.picks;
  };
  // Waits a moment, so a tap on the card that caused this change lands before the card redraws.
  const refreshVenueMemory = U.debounce(drawVenueMemory, 400);
  function drawVenueMemory() {
    if (ctx.view === 'day') Food.draw(ctx.day); // a new pin moves what's near
    const host = document.getElementById('venue-memory');
    if (!host || !ctx.day) return;
    const html = Views.venueMemory(ctx.day, vmPicks());
    if (host.vmHTML !== html) { host.innerHTML = html; host.vmHTML = html; }
  }
  // Show changed day details without redrawing the page, so text typed elsewhere stays.
  function vmShow(day) {
    Store.save(true);
    if (!ctx.day || ctx.day.id !== day.id) return;
    ['times.loadIn', 'times.soundcheck', 'times.doors', 'times.curfew', 'venue.phone', 'venue.capacity', 'venue.ages', 'notes'].forEach((path) => {
      const el = app.querySelector(`[data-bind="${path}"]`);
      if (el && el.value !== U.getPath(day, path)) el.value = U.getPath(day, path);
    });
    liveUpdate('times');
    rerenderSection('contacts');
    drawVenueMemory();
  }
  function vmBring() {
    const d = ctx.day;
    const picks = vmPicks();
    const list = Venues.offers(d, Venues.history(d, Store.ownTours()));
    const done = Venues.bring(d, list, list.map((o) => o.key).filter((k) => picks[k] ?? k !== 'notes'));
    if (!done.count) { U.toast('Tick something to bring in'); return; }
    vmShow(d);
    U.toast(`Brought in ${done.count} item${done.count === 1 ? '' : 's'}`, { label: 'Undo', onClick: () => vmUndo(d.id, done) });
  }
  function vmUndo(dayId, done) {
    const day = anyDay(dayId);
    if (!day) return;
    Venues.undo(day, done);
    vmShow(day);
  }

  function liveUpdate(path) {
    const d = ctx.day;
    if (/^(times|schedule|sets)\b/.test(path)) {
      const host = app.querySelector('[data-section="timeline"]');
      if (host) host.innerHTML = Views.timelineHTML(DaySheet.timeline(d));
      UpNext.refresh(d);
    }
    if (path.startsWith('expenses')) {
      const t = document.getElementById('exp-total');
      if (t) t.textContent = U.money(d.expenses.reduce((a, x) => a + (Number(x.amount) || 0), 0));
    }
    if (path.startsWith('settlement') || path.startsWith('expenses')) {
      const el = document.getElementById('settle-summary');
      if (el) el.innerHTML = ShowDay.settlementSummary(d);
    }
    if (path.startsWith('guests') || path === 'guestCap') {
      const el = document.getElementById('guest-count');
      if (el) {
        const total = ShowDay.guestCount(d), cap = Number(d.guestCap) || 0;
        el.className = 'guest-count' + (cap && total > cap ? ' over' : '');
        el.innerHTML = `<strong>${total}</strong>${cap ? ` / ${cap}` : ''} on the list${cap && total > cap ? ' — over the limit' : ''}`;
      }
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

  app.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.matches('[data-setlist-search]')) { slFilter(); return; }
    if (t.matches('[data-setlist-type]') || t.matches('[data-sl-break]') || t.matches('[data-set-name]')) return;
    if (t.closest('[data-form=sl-save]')) { if (ctx.slPanel) ctx.slPanel.name = t.value; return; }
    if (t.dataset.adv && ctx.advance && t.type !== 'checkbox') {
      const r = ctx.advance.rows[+t.dataset.i];
      if (r) r[t.dataset.adv] = t.value;
      return;
    }
    if (t.dataset.fl && ctx.flyer && t.type !== 'checkbox') {
      const r = ctx.flyer.rows[+t.dataset.i];
      if (r && (t.dataset.fl === 'city' || t.dataset.fl === 'venue')) r[t.dataset.fl] = t.value;
      return;
    }
    writeBind(t);
    if (t.dataset.suggest) {
      if (t.dataset.suggest === 'food') ['address', 'lat', 'lng'].forEach((k) => { t.form.elements[k].value = ''; }); // a changed name isn't the place that was picked
      if (t.dataset.suggest === 'newvenue') {
        // Typing again means the earlier pick no longer applies.
        ['vAddress', 'vLat', 'vLng', 'vCity'].forEach((n) => { t.form.elements[n].value = ''; });
        document.getElementById('newvenue-note').textContent = '';
      }
      Suggest.search(t);
    }
  });

  // The page can redraw while a file picker or the camera is open (a bandmate's change arrives).
  // The file then lands on an input that's no longer on the page, so put it back long enough
  // for its change event to reach the handlers.
  const watched = new WeakSet();
  let openPicker = null;               // keeps the input alive while its picker is open
  app.addEventListener('click', (ev) => {
    const t = ev.target;
    if (!t.matches || !t.matches('input[type=file]')) return;
    openPicker = { input: t, hash: location.hash };
    if (watched.has(t)) return;
    watched.add(t);
    t.addEventListener('change', () => {
      if (t.isConnected || !openPicker || openPicker.input !== t || openPicker.hash !== location.hash) return;
      t.hidden = true;
      app.append(t);
      t.dispatchEvent(new Event('change', { bubbles: true }));
      t.remove();
    });
  });

  app.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.matches && t.matches('[data-sl-break]')) { slSaveLabel(t); return; }
    if (t.matches && t.matches('[data-set-name]')) { if (ctx.saved) { SavedSets.rename(ctx.saved, t.value); t.value = ctx.saved.name; } return; }
    if (t.dataset.vm) { if (ctx.day) vmPicks()[t.dataset.vm] = t.checked; return; }
    if (t.dataset.abCheck) { AdvBoard.tick(t); return; }
    if (t.dataset.act === 'import') return handleImport(t);
    if (t.dataset.book) { TourBook.setOpt(t.dataset.book, t.checked); TourBook.draw(); return; }
    if (t.dataset.bookDate) { TourBook.setRange(...['from', 'to'].map((k) => app.querySelector(`[data-book-date=${k}]`).value)); TourBook.draw(); return; }
    if (t.dataset.act === 'toggle-exp') { ctx.printExp = t.checked; renderPrint(); return; }
    if (t.dataset.act === 'advance') {
      const files = Array.from(t.files || []);
      t.value = '';
      if (files.length) startAdvance(files);
      return;
    }
    if (t.dataset.adv && ctx.advance) {
      const r = ctx.advance.rows[+t.dataset.i];
      if (!r) return;
      if (t.type === 'checkbox') {
        r.include = t.checked;
        const row = app.querySelector(`.adv-row[data-row="${r.i}"]`);
        if (row) row.classList.toggle('is-off', !r.include);
        refreshAdvanceButton();
      } else r[t.dataset.adv] = t.value;
      return;
    }
    if (t.dataset.act === 'receipt') {
      const file = t.files && t.files[0];
      t.value = '';
      if (file) scanReceipt(file);
      return;
    }
    if (t.dataset.act === 'photo-pick') {
      const file = t.files && t.files[0];
      t.value = '';
      if (file) Profiles.pick(file);
      return;
    }
    if (t.dataset.act === 'adv-rider') { if (!setAdvRider(t.checked)) t.checked = !t.checked; return; }
    if (t.dataset.act === 'adv-to') { ctx.advTo = +t.value; renderAdvMail(); return; }
    if (t.dataset.act === 'flyer') {
      const file = t.files && t.files[0];
      t.value = '';
      if (file) startFlyer(file);
      return;
    }
    if (t.dataset.fl && ctx.flyer) {
      const k = t.dataset.fl;
      if (k === 'rename' || k === 'keep') { ctx.flyer[k] = t.checked; return; }
      const r = ctx.flyer.rows[+t.dataset.i];
      if (!r) return;
      if (k === 'include' || k === 'useAddr') r[k] = t.checked;
      else if (k === 'date') { r.date = t.value; r.existing = !!flyerExisting(r.date); r.weekdayMismatch = ''; }
      else if (k === 'city' || k === 'venue') {
        r[k] = t.value;
        r.match = null; r.useAddr = false;
        // Wait a moment so a click that caused this blur (e.g. on "Add") lands before the row changes size.
        const f = ctx.flyer;
        setTimeout(() => lookupFlyerVenues(f, [r], true), 700);
      }
      refreshFlyerRow(r.i);
      return;
    }
    if (t.dataset.liveopt) {
      const o = readOpts();
      Store.ownSettings().shareOpts = o;
      const tour = Store.tour();
      if (tour.live) { tour.live.opts = o; U.toast('Updating live link…'); }
      Store.save(true);
      return;
    }
    if (t.dataset.viewopt) {
      const o = {};
      U.$$('[data-viewopt]', app).forEach((c) => { o[c.dataset.viewopt] = c.checked; });
      Viewers.setOpts(Store.tour(), o).then(() => U.toast('Updated what viewers see')).catch((x) => U.toast(x.code ? Cloud.friendly(x) : x.message));
      return;
    }
    const isDay = writeBind(t);
    if (!isDay) return;
    const p = t.dataset.bind;
    const d = ctx.day;
    refreshVenueMemory();
    if (p === 'date' || p === 'type') { Store.save(true); route(); return; }
    if (p === 'venue.address' || p === 'hotel.address') {
      const what = p.split('.')[0];
      d[what].lat = null; d[what].lng = null;
      Store.save(true);
      if (d[what].address.trim()) locate(what, true);
      else { rerenderSection('travel'); }
    }
    if (p === 'city') {
      d.cityGeo = null;
      Store.save(true);
      geocodeCities([d]);
    }
    if (/^checklist\.\d+\.done$/.test(p)) setTimeout(() => { rerenderSection('checklist'); refreshChecklistBadge(); });
    if (p === 'settlement.deal') setTimeout(() => rerenderSection('settlement'));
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
        if (data.vLat) {
          d.venue.address = data.vAddress;
          d.venue.lat = +data.vLat;
          d.venue.lng = +data.vLng;
        }
        created.push(d);
      }
      Store.save(true);
      U.toast(created.length === 1 ? `Added ${U.fmtDate(created[0].date)}` : `Added ${created.length} dates`);
      route();
      geocodeCities(created.filter((d) => d.city && d.venue.lat == null));
      return;
    }

    if (kind === 'sl-save' && ctx.day) { if (Setlist.clean(data.name)) slSaveAs(data.name); return; }
    if (kind === 'set-new') {
      const made = SavedSets.create(data.name, []);
      if (made) location.hash = '#/setlists/' + made.id;
      return;
    }

    if (kind === 'food' && ctx.day) {
      const how = Food.save(ctx.day, data);
      if (!how) { U.toast('Type the name of the place first'); return; }
      Store.save(true);
      f.reset();
      ['address', 'lat', 'lng'].forEach((k) => { f.elements[k].value = ''; }); // reset() leaves hidden inputs alone
      Suggest.close();
      Food.draw(ctx.day);
      U.toast({ saved: 'Spot saved', updated: 'Spot updated', known: 'Already in your favorites' }[how]);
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
      const t = Store.addTour(data.name.trim());
      U.toast('Tour created');
      if (window.Cloud && Cloud.state === 'signed-in') Cloud.uploadTour(t).catch((e) => console.warn(e));
      location.hash = '#/';
      route();
    }

    if (kind === 'signin' || kind === 'signup') {
      authBusy(true);
      const p = kind === 'signin'
        ? Cloud.signInEmail(data.email.trim(), data.password)
        : Cloud.signUpEmail(data.email.trim(), data.password, (data.name || '').trim());
      p.then(afterSignIn).catch(authFail);
      return;
    }

    if (kind === 'invite') {
      const t = Store.tour();
      const email = data.email.trim().toLowerCase();
      const role = data.role === 'viewer' ? 'viewer' : 'editor';
      (role === 'viewer' ? Viewers : Cloud).invite(t, email).then(() => {
        U.toast('Invited');
        const note = document.getElementById('invite-note');
        if (note) note.innerHTML = Views.inviteNote(email, role);
        f.reset();
      }).catch((e) => U.toast(e.code ? Cloud.friendly(e) : e.message));
    }
  });

  app.addEventListener('click', (ev) => {
    const pick = ev.target.closest('[data-food-where], [data-food-app]');
    if (pick && ctx.day) {
      const on = pick.dataset.foodApp ? 'food-app' : 'food-where', value = pick.dataset.foodApp || pick.dataset.foodWhere;
      if (pick.dataset.foodApp) Food.setApp(value); else Food.setWhere(ctx.day, value);
      Food.draw(ctx.day);
      const now = app.querySelector(`[data-${on}="${value}"]`);
      if (now) now.focus();
      return;
    }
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
      case 'vm-bring': vmBring(); break;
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
      case 'do-print': PrintShare.print(pdfName()); break;
      case 'print-share': PrintShare.share(pdfName()); break;
      case 'sl-print': SetlistPrint.print(); break;
      case 'sl-share': SetlistPrint.share(); break;
      case 'book-today': TourBook.setRange(U.today(), ''); TourBook.draw(); break;
      case 'book-all': TourBook.setRange('', ''); TourBook.draw(); break;
      case 'sl-add': slAddTitle(b.dataset.title); break;
      case 'sl-up': case 'sl-down': {
        // By id, not position: the list may have changed underneath (a deferred cloud update).
        const list = slOn().setlist;
        if (Setlist.move(list, list.findIndex((x) => x.id === b.dataset.id), act === 'sl-up' ? -1 : 1)) slChanged();
        break;
      }
      case 'sl-encore': if (Setlist.addEncore(slOn().setlist)) slChanged(); break;
      case 'sl-break': {
        const item = Setlist.addBreak(slOn().setlist);
        slChanged();
        const input = U.$$('[data-sl-break]', app).find((x) => x.dataset.slBreak === item.id);
        if (input) { input.focus(); input.select(); }
        break;
      }
      case 'sl-del': {
        const from = { id: slOn().id, saved: !!slOn().saved };
        const gone = Setlist.remove(slOn().setlist, b.dataset.id);
        if (!gone) break;
        slChanged();
        U.toast(gone.item.encore ? 'Encore divider taken out' : gone.item.break ? `Took out the break "${gone.item.title}"` : `Took out "${gone.item.title}"`, { label: 'Undo', onClick: () => slUndo(from, gone) });
        break;
      }
      case 'sl-copy': slPanel('copy'); break;
      case 'sl-use': slPanel('use'); break;
      case 'sl-save': slPanel('save'); break;
      case 'sl-panel-close': slPanel(null); break;
      case 'sl-copy-go': {
        const src = anyDay(b.dataset.day);
        if (src) slReplace(src.setlist, `the one from ${U.fmtDate(src.date)}${src.city ? ' (' + src.city + ')' : ''}`);
        break;
      }
      case 'sl-use-go': {
        const set = SavedSets.find(b.dataset.id);
        if (set) slReplace(set.setlist, `"${set.name}"`);
        break;
      }
      case 'set-del': {
        const set = SavedSets.find(b.dataset.id);
        if (!set || !confirm(`Delete the saved setlist "${set.name}" for everyone? Shows that used it keep their copy.`)) break;
        location.hash = '#/setlists';
        SavedSets.remove(set.id).then(() => U.toast('Setlist deleted'), (x) => U.toast(Cloud.friendly(x)));
        break;
      }
      case 'flyer-cancel': ctx.flyer = null; renderFlyer(); break;
      case 'cl-default':
        d.checklist = ShowDay.defaultChecklist();
        Store.save(true); rerenderSection('checklist'); refreshChecklistBadge();
        break;
      case 'cl-add': {
        d.checklist.push({ id: U.uid(), label: '', done: false });
        Store.save(true); rerenderSection('checklist'); refreshChecklistBadge();
        const items = app.querySelectorAll('[data-section="checklist"] .cl-label');
        if (items.length) items[items.length - 1].focus();
        break;
      }
      case 'cl-del':
        d.checklist.splice(+b.dataset.i, 1);
        Store.save(true); rerenderSection('checklist'); refreshChecklistBadge();
        break;
      case 'adv-email': ctx.advTo = 0; ctx.advMailOpen = true; renderAdvMail(); break;
      case 'rider-email': setAdvRider(true); break;
      case 'ab-start': {
        const x = Store.days().find((y) => y.id === b.dataset.id);
        if (!x) break;
        x.checklist = ShowDay.defaultChecklist();
        Store.save(true); ctx.keepScroll = true; route();
        break;
      }
      case 'ab-email':
        // Opens the show with its email ready.
        ctx.toolsDay = b.dataset.id; ctx.advTo = 0; ctx.advMailOpen = true; ctx.advRider = false; ctx.guestMailOpen = false;
        location.hash = `#/day/${b.dataset.id}`;
        break;
      case 'adv-mail-close': ctx.advMailOpen = false; renderAdvMail(); break;
      case 'adv-mail-open': {
        const subj = (document.getElementById('advmail-subject') || {}).value || '';
        const body = (document.getElementById('advmail-body') || {}).value || '';
        location.href = `mailto:${encodeURIComponent(b.dataset.to)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`;
        break;
      }
      case 'adv-mail-copy': copyFrom('advmail-body'); break;
      case 'adv-mail-share': shareFrom('advmail-body', (document.getElementById('advmail-subject') || {}).value); break;
      case 'guest-send': ctx.guestMailOpen = true; renderGuestMail(); break;
      case 'guest-mail-close': ctx.guestMailOpen = false; renderGuestMail(); break;
      case 'guest-mail-open': {
        const body = (document.getElementById('guestmail-body') || {}).value || '';
        location.href = `mailto:${encodeURIComponent(b.dataset.to)}?subject=${encodeURIComponent(b.dataset.subject)}&body=${encodeURIComponent(body)}`;
        break;
      }
      case 'guest-mail-copy': copyFrom('guestmail-body'); break;
      case 'guest-mail-share': shareFrom('guestmail-body'); break;
      case 'adv-cancel': ctx.advance = null; renderAdvance(); break;
      case 'adv-apply': applyAdvance(); break;
      case 'flyer-add': addFlyerDates(); break;
      case 'toggle-share':
        ctx.shareOpen = !ctx.shareOpen;
        renderSharePanel();
        break;
      case 'live-start': {
        const tour = Store.tour();
        const o = readOpts();
        Store.ownSettings().shareOpts = o;
        b.disabled = true;
        Live.start(tour, o).then(() => {
          U.toast('Live link created');
          ctx.keepScroll = true;
          route();
        }).catch(() => { b.disabled = false; });
        break;
      }
      case 'live-copy':
        copyText(Live.linkFor(Store.tour())).then((ok) => U.toast(ok ? 'Link copied' : 'Select the link and copy it'));
        break;
      case 'live-native': {
        const tour = Store.tour();
        navigator.share({ title: `${Store.settings().bandName} — ${tour.name}`, text: `${Store.settings().bandName} tour dates`, url: Live.linkFor(tour) }).catch(() => {});
        break;
      }
      case 'live-sync': Live.syncNow(); break;
      case 'live-stop':
        if (confirm('Stop sharing? The link will stop working for everyone you sent it to.')) {
          Live.stop(Store.tour()).then(() => { U.toast('Sharing stopped'); ctx.keepScroll = true; route(); });
        }
        break;
      case 'switch-tour': Store.setTour(b.dataset.id); location.hash = '#/'; break;
      case 'delete-tour': {
        const t = Store.tours().find((x) => x.id === b.dataset.id);
        if (!t) break;
        if (t.cloud) {
          const others = Object.keys(t.members || {}).length - 1 + ((Viewers.of(t.id) || { uids: [] }).uids.length);
          if (confirm(`Delete "${t.name}" and all ${t.days.length} dates from your account${others > 0 ? ` and for the ${others} other ${others === 1 ? 'person' : 'people'} on it` : ''}? This can't be undone. Export a backup first if unsure.`)) {
            Cloud.deleteTourCloud(t).then(() => { U.toast('Tour deleted'); route(); }).catch((e) => U.toast(Cloud.friendly(e)));
          }
        } else if (confirm(`Delete the tour "${t.name}" and all ${t.days.length} dates? Export a backup first if unsure.`)) {
          Store.deleteTour(t.id); route();
        }
        break;
      }
      case 'admin-open':
        Cloud.openAsAdmin(b.dataset.id, b.dataset.name);
        location.hash = '#/';
        break;
      case 'admin-close': {
        const t = Store.tours().find((x) => x.id === b.dataset.id);
        if (t) { Cloud.closeAdminTour(t); U.toast('Closed on this device (the tour is unchanged)'); route(); }
        break;
      }
      case 'leave-tour': {
        const t = Store.tours().find((x) => x.id === b.dataset.id);
        if (t && confirm(`Leave "${t.name}"? It will be removed from your devices. Anyone on the tour can invite you again.`)) {
          Cloud.leaveTour(t).then(() => { U.toast('You left the tour'); route(); }).catch((e) => U.toast(Cloud.friendly(e)));
        }
        break;
      }
      case 'cloud-upload': {
        const t = Store.tours().find((x) => x.id === b.dataset.id);
        if (!t) break;
        b.disabled = true;
        Cloud.uploadTour(t).then(() => { U.toast('Saved to your account'); ctx.keepScroll = true; route(); })
          .catch((e) => { b.disabled = false; U.toast(/permission/.test(e.code || '') ? "This tour is already in someone else's account. Ask them to invite you." : Cloud.friendly(e)); ctx.keepScroll = true; route(); });
        break;
      }
      case 'food-del': {
        const back = Food.remove(d, b.dataset.id);
        if (!back) break;
        Store.save(true);
        Food.draw(d);
        U.toast('Spot removed', { label: 'Undo', onClick: () => { back(); Store.save(true); if (ctx.view === 'day') Food.draw(ctx.day); } });
        break;
      }
      case 'add-member': {
        const t = Store.tour();
        const p = Cloud.knownPeople(t).find((x) => x.uid === b.dataset.uid);
        if (!p) break;
        const who = p.name || p.email;
        b.disabled = true;
        Cloud.addPerson(t, p.uid)
          .then(() => U.toast(`${who} is on "${t.name}"`))
          .catch((x) => { b.disabled = false; U.toast(x.code ? Cloud.friendly(x) : x.message); });
        break;
      }
      case 'add-viewer': {
        const t = Store.tour();
        const p = Cloud.knownPeople(t).find((x) => x.uid === b.dataset.uid);
        if (!p) break;
        b.disabled = true;
        Viewers.add(t, p).then(() => U.toast(`${p.name || p.email} can now see "${t.name}"`))
          .catch((x) => { b.disabled = false; U.toast(x.code ? Cloud.friendly(x) : x.message); });
        break;
      }
      case 'remove-viewer': {
        const t = Store.tour();
        const m = (Viewers.of(t.id) || { people: {} }).people[b.dataset.uid] || {};
        if (confirm(`Remove ${m.name || m.email || 'this viewer'} from "${t.name}"? They won't be able to see it anymore.`)) {
          Viewers.remove(t.id, b.dataset.uid).then(() => U.toast('Removed')).catch((x) => U.toast(Cloud.friendly(x)));
        }
        break;
      }
      case 'cancel-view-invite':
        Viewers.cancelInvite(Store.tour().id, b.dataset.email).then(() => U.toast('Invite cancelled')).catch((x) => U.toast(Cloud.friendly(x)));
        break;
      case 'view-leave': {
        const x = Viewers.list.find((y) => y.id === b.dataset.id);
        if (x && confirm(`Leave "${x.name}"? You won't see it anymore unless someone adds you again.`)) {
          Viewers.leave(x.id).then(() => U.toast('You left the tour')).catch((y) => U.toast(Cloud.friendly(y)));
        }
        break;
      }
      case 'remove-member': {
        const t = Store.tour();
        const m = (t.members || {})[b.dataset.uid];
        if (m && confirm(`Remove ${m.name || m.email} from "${t.name}"? They'll lose access right away.`)) {
          Cloud.removeMember(t, b.dataset.uid).then(() => U.toast('Removed')).catch((e) => U.toast(Cloud.friendly(e)));
        }
        break;
      }
      case 'cancel-invite':
        Cloud.cancelInvite(Store.tour(), b.dataset.email).then(() => U.toast('Invite cancelled')).catch((e) => U.toast(Cloud.friendly(e)));
        break;
      case 'copy-invite': {
        const el = document.getElementById('invite-msg');
        if (el) { el.select(); navigator.clipboard.writeText(el.value).then(() => U.toast('Copied'), () => { document.execCommand('copy'); U.toast('Copied'); }); }
        break;
      }
      case 'share-invite': {
        const el = document.getElementById('invite-msg');
        if (el) navigator.share({ text: el.value }).catch(() => {});
        break;
      }
      case 'google-signin':
        authBusy(true);
        Cloud.signInGoogle().then(afterSignIn).catch(authFail);
        break;
      case 'reset-password': {
        ev.preventDefault();
        const em = (app.querySelector('[name=email]') || {}).value || prompt('Email for your account:');
        if (!em) break;
        Cloud.resetPassword(em.trim()).then(() => U.toast('Password reset email sent')).catch(authFail);
        break;
      }
      case 'verify-resend':
        Cloud.resendVerification().then(() => U.toast('Verification email sent')).catch((e) => U.toast(Cloud.friendly(e)));
        break;
      case 'verify-check':
        Cloud.refreshVerified().then((ok) => { U.toast(ok ? 'Email verified' : 'Not verified yet: click the link in the email first'); route(); });
        break;
      case 'photo-save': Profiles.save(); break;
      case 'photo-cancel': Profiles.cancel(); break;
      case 'photo-remove': if (confirm('Remove your photo?')) Profiles.remove(); break;
      case 'sign-out':
        if (confirm('Sign out? Tours in your account will be removed from this device (they stay in your account). Tours only on this device stay here.')) {
          Cloud.signOut().then(() => { U.toast('Signed out'); location.hash = '#/'; route(); });
        }
        break;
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
  setAccountNav();
  window.addEventListener('afterprint', () => {});
  route();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    // A new version takes over in the background. Just opened and untouched: switch to it right
    // away. Otherwise offer it, so nothing half-typed is lost.
    const sw = navigator.serviceWorker;
    const opened = Date.now();
    let touched = false;
    let had = !!sw.controller;           // false on a first visit, when there's nothing to update
    ['pointerdown', 'keydown', 'input'].forEach((t) => window.addEventListener(t, () => { touched = true; }, { capture: true, once: true }));
    const switchOver = () => { Store.flush(); location.reload(); };
    sw.addEventListener('controllerchange', () => {
      if (!had) { had = true; return; }
      if (!touched && Date.now() - opened < 15000) { switchOver(); return; }
      if (document.getElementById('update-bar')) return;
      const bar = document.createElement('div');
      bar.id = 'update-bar';
      bar.className = 'no-print';
      bar.setAttribute('role', 'status');
      bar.innerHTML = '<span>A new version is ready.</span><button type="button" class="btn btn-sm btn-primary">Refresh</button>';
      bar.querySelector('button').addEventListener('click', switchOver);
      document.body.append(bar);
    });
    sw.register('sw.js').then((reg) => {
      // An app left open (or reopened from the home screen) doesn't reload, so look when it comes back.
      let looked = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || Date.now() - looked < 10 * 60000) return;
        looked = Date.now();
        reg.update().catch(() => {});
      });
    }).catch(() => {});
  }
})();
