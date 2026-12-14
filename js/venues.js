/* Venue memory: finds earlier shows at a day's venue and copies chosen details from them.
 * Works only from show days already in the app; nothing extra is stored. */
(function () {
  const NEAR_M = 500;                  // two pins closer than this can be the same venue
  const TIMES = ['loadIn', 'soundcheck', 'doors', 'curfew'];
  const DETAILS = ['phone', 'capacity', 'ages'];
  // The venue picker saves "Austin, Texas"; people type "Austin, TX".
  const STATES = {};
  ('al alabama|ak alaska|az arizona|ar arkansas|ca california|co colorado|ct connecticut|de delaware|dc district of columbia|fl florida|ga georgia|hi hawaii|id idaho|il illinois|in indiana|ia iowa|ks kansas|ky kentucky|la louisiana|me maine|md maryland|ma massachusetts|mi michigan|mn minnesota|ms mississippi|mo missouri|mt montana|ne nebraska|nv nevada|nh new hampshire|nj new jersey|nm new mexico|ny new york|nc north carolina|nd north dakota|oh ohio|ok oklahoma|or oregon|pa pennsylvania|ri rhode island|sc south carolina|sd south dakota|tn tennessee|tx texas|ut utah|vt vermont|va virginia|wa washington|wv west virginia|wi wisconsin|wy wyoming|'
    + 'ab alberta|bc british columbia|mb manitoba|nb new brunswick|nl newfoundland and labrador|ns nova scotia|on ontario|pe prince edward island|qc quebec|sk saskatchewan')
    .split('|').forEach((s) => { STATES[s.slice(0, 2)] = s.slice(3); });

  const str = (v) => String(v ?? '').trim();
  const plain = (s) => str(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/['’.]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  function venueKey(name) {
    const n = plain(name).replace(/^the /, '');
    return /^(venue )?(tba|tbd|tbc)$/.test(n) ? '' : n;
  }
  function sameName(a, b) {
    const x = venueKey(a), y = venueKey(b);
    if (!x || !y) return false;
    return x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
  }

  function sameCity(a, b) {
    const split = (c) => {
      const [town, region = ''] = str(c).split(',');
      const r = plain(region.replace(/\d+/g, ''));
      return [plain(town), STATES[r] || r];
    };
    const [t1, r1] = split(a), [t2, r2] = split(b);
    return !!t1 && t1 === t2 && (!r1 || !r2 || r1 === r2);
  }

  function metres(a, b) {
    const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function sameVenue(a, b) {
    if (!sameName(a.venue.name, b.venue.name)) return false;
    if (a.venue.lat != null && b.venue.lat != null) return metres(a.venue, b.venue) <= NEAR_M;
    return sameCity(a.city, b.city);
  }

  // Earlier shows at this day's venue, newest first. A show saved in two tours counts once.
  function history(day, tours) {
    if (day.type !== 'show' || !venueKey(day.venue.name)) return [];
    const byDate = new Map();
    tours.forEach((tour) => tour.days.forEach((d) => {
      if (d.type === 'show' && d.id !== day.id && d.date < day.date && !byDate.has(d.date) && sameVenue(day, d)) byDate.set(d.date, { day: d, tour });
    }));
    return [...byDate.values()].sort((a, b) => (a.day.date < b.day.date ? 1 : -1));
  }

  const phoneKey = (p) => { const n = str(p).replace(/\D/g, ''); return n.length >= 7 ? n.slice(-10) : ''; };
  function sameContact(a, b) {
    const eq = (x, y) => !!x && x === y;
    return eq(str(a.email).toLowerCase(), str(b.email).toLowerCase()) || eq(phoneKey(a.phone), phoneKey(b.phone)) || eq(plain(a.name), plain(b.name));
  }

  // What could be added to this day: each group comes from the latest show that has it.
  function offers(day, hist) {
    const out = [];
    const group = (key, has, pick) => {
      const h = hist.find((x) => has(x.day));
      const items = h ? pick(h.day) : [];
      if (items.length) out.push({ key, from: h.day, items });
    };
    const blanks = (root, keys) => (d) => keys.filter((k) => str(d[root][k]) && !str(day[root][k])).map((k) => ({ path: `${root}.${k}`, value: d[root][k] }));
    const real = (c) => str(c.name) || str(c.phone) || str(c.email);
    group('contacts', (d) => d.contacts.some(real), (d) => d.contacts.filter((c) => real(c) && !day.contacts.some((x) => sameContact(x, c))));
    group('times', (d) => TIMES.some((k) => str(d.times[k])), blanks('times', TIMES));
    group('venue', (d) => DETAILS.some((k) => str(d.venue[k])), blanks('venue', DETAILS));
    group('notes', (d) => str(d.notes), (d) => (str(day.notes).includes(str(d.notes)) ? [] : [str(d.notes)]));
    return out;
  }

  // Copies the chosen groups into the day and returns what undo() needs.
  function bring(day, list, keys) {
    const done = { fields: [], contacts: [], notes: null, count: 0 };
    list.filter((o) => keys.includes(o.key)).forEach((o) => {
      done.count += o.items.length;
      if (o.key === 'contacts') {
        o.items.forEach((c) => {
          const copy = { ...c, id: U.uid() };
          day.contacts.push(copy);
          done.contacts.push({ ...copy });
        });
      } else if (o.key === 'notes') {
        const before = day.notes;
        day.notes = str(before) ? `${before.trimEnd()}\n${o.items[0]}` : o.items[0];
        done.notes = { before, after: day.notes };
      } else {
        o.items.forEach(({ path, value }) => { done.fields.push({ path, value, before: U.getPath(day, path) }); U.setPath(day, path, value); });
      }
    });
    return done;
  }

  // Takes back what bring() added, except anything changed since.
  function undo(day, done) {
    done.fields.forEach((f) => { if (U.getPath(day, f.path) === f.value) U.setPath(day, f.path, f.before); });
    const unchanged = (c) => done.contacts.some((x) => x.id === c.id && ['role', 'name', 'phone', 'email'].every((k) => str(x[k]) === str(c[k])));
    day.contacts = day.contacts.filter((c) => !unchanged(c));
    if (done.notes && day.notes === done.notes.after) day.notes = done.notes.before;
  }

  window.Venues = { sameVenue, history, offers, bring, undo };
})();
