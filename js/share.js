/* What goes into a shared tour, and where share links point. */
(function () {
  const DEFAULT_BASE = 'https://tm.rematchtheband.com/';

  // Drop empty values so links stay short; Store.setShared fills the blanks back in.
  function prune(v) {
    if (Array.isArray(v)) { const a = v.map(prune).filter((x) => x !== undefined); return a.length ? a : undefined; }
    if (v && typeof v === 'object') {
      const o = {};
      for (const [k, x] of Object.entries(v)) { const y = prune(x); if (y !== undefined) o[k] = y; }
      return Object.keys(o).length ? o : undefined;
    }
    if (v === '' || v === null || v === false) return undefined;
    return v;
  }

  function payload(tour, settings, opts) {
    const days = tour.days.map((d) => {
      const x = JSON.parse(JSON.stringify(d));
      delete x.route;
      ['schedule', 'sets', 'contacts', 'expenses'].forEach((k) => (x[k] || []).forEach((item) => { delete item.id; }));
      delete x.settlement;
      delete x.checklist;
      delete x.setlist;               // can change until doors; not for venue/crew links
      if (!opts.guests) { x.guests = []; x.guestCap = ''; }
      if (!opts.contacts) x.contacts = [];
      if (!opts.expenses) x.expenses = [];
      if (!opts.notes) x.notes = '';
      if (!opts.lodging) x.hotel = {};
      else if (!opts.confirmation) x.hotel.confirmation = '';
      return x;
    });
    return prune({
      v: 1,
      band: settings.bandName,
      clock: settings.clock,
      units: settings.units,
      currency: settings.currency,
      tour: { id: tour.id, name: tour.name, days },
    });
  }

  // Where share links point: the address set in Settings, else this site, else the GitHub Pages site.
  function base() {
    const custom = (Store.settings().shareBase || '').trim();
    if (custom) return /^https?:\/\//.test(custom) ? custom.replace(/\/?$/, '/') : 'https://' + custom.replace(/\/?$/, '/');
    if (/^https?:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname)) return location.origin + location.pathname;
    return DEFAULT_BASE;
  }

  window.Share = { base, payload };
})();
