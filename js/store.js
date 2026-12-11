/* Data layer. Everything lives in localStorage on this device; use Tours > Backup to move it. */
(function () {
  const KEY = 'rematch-tour-v1';

  const DEFAULT_SETTINGS = {
    bandName: 'Rematch',
    clock: '12',        // '12' | '24'
    units: 'mi',        // 'mi' | 'km'
    currency: '$',
    members: '',        // comma-separated, used for "paid by"
    shareBase: '',      // web address share links point to (e.g. tour.yourband.com); blank = this site
  };

  function blankTour(name) {
    return { id: U.uid(), name: name || 'New Tour', days: [], createdAt: Date.now() };
  }

  function blankDay(date, type) {
    return {
      id: U.uid(),
      date,
      type: type || 'show',          // show | travel | off
      city: '',
      cityGeo: null,                 // {lat,lng} of the city itself, used until the venue is pinned
      venue: { name: '', address: '', phone: '', capacity: '', ages: '', lat: null, lng: null },
      times: { loadIn: '', soundcheck: '', doors: '', curfew: '' },
      schedule: [],                  // [{id, time, label}]
      sets: [],                      // [{id, band, start, end, us}]
      contacts: [],                  // [{id, role, name, phone, email}]
      hotel: { name: '', address: '', phone: '', confirmation: '', checkIn: '', lat: null, lng: null },
      expenses: [],                  // [{id, time, category, description, amount, paidBy}]
      notes: '',
      checklist: [],                 // advance checklist [{id, key?, label, done}]
      guests: [],                    // guest list [{id, name, plus, note}]
      setlist: [],                   // [{id, title}] songs as text, or {id, encore: true}
      guestCap: '',
      settlement: blankSettlement(),
      route: null,                   // cached {key, fromLabel, distance, duration}
    };
  }

  function blankSettlement() {
    return {
      deal: 'guarantee',             // guarantee | door | versus
      guarantee: '', pct: '', price: '', paid: '', comps: '', costs: '', bonus: '', received: '',
      merchGross: '', merchCutPct: '', merchFees: '', notes: '',
    };
  }

  function normalizeDay(d) {
    const base = blankDay(d.date, d.type);
    const out = Object.assign(base, d);
    out.venue = Object.assign(blankDay().venue, d.venue || {});
    out.hotel = Object.assign(blankDay().hotel, d.hotel || {});
    out.times = Object.assign(blankDay().times, d.times || {});
    ['schedule', 'sets', 'contacts', 'expenses', 'checklist', 'guests', 'setlist'].forEach((k) => { if (!Array.isArray(out[k])) out[k] = []; });
    out.settlement = Object.assign(blankSettlement(), d.settlement || {});
    if (out.guestCap == null) out.guestCap = '';
    return out;
  }

  function normalize(s) {
    if (!s || !Array.isArray(s.tours)) s = { tours: [] };
    s.settings = Object.assign({}, DEFAULT_SETTINGS, s.settings || {});
    s.tours.forEach((t) => { t.days = (t.days || []).map(normalizeDay); });
    if (!s.tours.length) s.tours.push(blankTour('Rematch Tour'));
    if (!s.tours.find((t) => t.id === s.currentTourId)) s.currentTourId = s.tours[0].id;
    return s;
  }

  function load() {
    try { return normalize(JSON.parse(localStorage.getItem(KEY))); }
    catch (e) { return normalize(null); }
  }

  let state = load();
  // A tour someone shared with us, viewed read-only. Never written into `state`.
  let shared = null;

  const listeners = [];
  const persist = () => {
    if (shared) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { U.toast('Could not save — storage full?'); return; }
    listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  };
  const persistSoon = U.debounce(persist, 250);

  const Store = {
    blankDay,

    save(now) { now ? persist() : persistSoon(); },
    flush() { persist(); },

    settings() { return shared ? shared.settings : state.settings; },
    ownSettings() { return state.settings; },
    ownTours() { return state.tours; },
    onPersist(fn) { listeners.push(fn); },
    tours() { return state.tours; },
    tour() { return shared ? shared.tour : state.tours.find((t) => t.id === state.currentTourId); },
    setTour(id) { state.currentTourId = id; persist(); },

    addTour(name) {
      const t = blankTour(name);
      state.tours.push(t);
      state.currentTourId = t.id;
      persist();
      return t;
    },
    deleteTour(id) {
      state.tours = state.tours.filter((t) => t.id !== id);
      state = normalize(state);
      persist();
    },

    days() {
      return [...Store.tour().days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    },
    day(id) {
      if (shared) return shared.tour.days.find((x) => x.id === id) || null;
      for (const t of state.tours) {
        const d = t.days.find((x) => x.id === id);
        if (d) { if (t.id !== state.currentTourId) state.currentTourId = t.id; return d; }
      }
      return null;
    },
    addDay(date, type) {
      const d = blankDay(date, type);
      Store.tour().days.push(d);
      persist();
      return d;
    },
    deleteDay(id) {
      const t = Store.tour();
      t.days = t.days.filter((d) => d.id !== id);
      // Remember deletions in account tours so they reach the cloud even if made offline.
      if (t.cloud) { t.deletedDayIds = (t.deletedDayIds || []).concat(id); }
      persist();
    },
    // The stop before this day (last place we slept or played), for directions.
    previousStop(day) {
      const days = Store.days();
      const i = days.findIndex((d) => d.id === day.id);
      for (let j = i - 1; j >= 0; j--) {
        const p = days[j];
        if (p.hotel.lat != null) return { lat: p.hotel.lat, lng: p.hotel.lng, label: p.hotel.name || p.hotel.address, address: p.hotel.address, day: p };
        if (p.venue.lat != null) return { lat: p.venue.lat, lng: p.venue.lng, label: (p.venue.name || p.city), address: p.venue.address, day: p };
        if (p.cityGeo) return { lat: p.cityGeo.lat, lng: p.cityGeo.lng, label: p.city, address: p.city, day: p };
      }
      return null;
    },

    /* ---------- Shared (read-only) tours ---------- */
    isShared() { return !!shared; },
    shared() { return shared; },
    setShared(payload) {
      const tour = { id: payload.tour.id || U.uid(), name: payload.tour.name || 'Tour', days: (payload.tour.days || []).map(normalizeDay) };
      shared = {
        at: payload.at || null,
        tour,
        settings: Object.assign({}, DEFAULT_SETTINGS, { bandName: payload.band || DEFAULT_SETTINGS.bandName, clock: payload.clock || '12', units: payload.units || 'mi', currency: payload.currency || '$' }),
      };
    },
    clearShared() { shared = null; },
    // Copy the shared tour into this device's own tours.
    saveSharedCopy() {
      if (!shared) return null;
      const tour = JSON.parse(JSON.stringify(shared.tour));
      const existing = state.tours.findIndex((t) => t.id === tour.id);
      if (existing >= 0) state.tours[existing] = tour; else state.tours.push(tour);
      state.currentTourId = tour.id;
      shared = null;
      persist();
      return tour;
    },
    hasTour(id) { return state.tours.some((t) => t.id === id); },
    ownTour(id) { return state.tours.find((t) => t.id === id) || null; },
    normalizeDay,

    /* ---------- Used by cloud sync ---------- */
    addTourObject(t) {
      t.days = (t.days || []).map(normalizeDay);
      // Drop the untouched starter tour once real tours arrive.
      state.tours = state.tours.filter((x) => !(x.days.length === 0 && !x.cloud && /^(rematch tour|new tour)$/i.test(x.name) && !x.live));
      state.tours.push(t);
      if (!state.tours.find((x) => x.id === state.currentTourId)) state.currentTourId = t.id;
      persist();
      return t;
    },
    removeTourLocal(id) {
      state.tours = state.tours.filter((t) => t.id !== id);
      state = normalize(state);
      persist();
    },
    // Save without notifying listeners (used after applying changes that came from the cloud).
    saveQuiet() {
      if (shared) return;
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
    },

    exportJSON() { return JSON.stringify({ app: 'rematch-tour', version: 1, exportedAt: new Date().toISOString(), ...state }, null, 2); },
    importJSON(text, mode) {
      const incoming = normalize(JSON.parse(text));
      if (mode === 'merge') {
        incoming.tours.forEach((t) => {
          const i = state.tours.findIndex((x) => x.id === t.id);
          if (i >= 0) state.tours[i] = t; else state.tours.push(t);
        });
      } else {
        state = incoming;
      }
      state = normalize(state);
      persist();
    },
  };

  window.Store = Store;
  window.addEventListener('beforeunload', persist);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
})();
