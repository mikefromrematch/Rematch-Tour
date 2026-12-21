/* Read an advance email (screenshots or PDF) and turn it into changes for one day.
   Uses the same Gemini setup as the flyer importer (Flyer.ask). Nothing is saved until
   the review panel's "Add to day" is pressed. */
(function () {
  const MAX_FILES = 8;

  function prompt(day) {
    const s = Store.settings();
    const where = [day.venue.name, day.city].filter(Boolean).join(', ');
    return [
      `These are screenshots (in order, they may overlap) or a PDF of an "advance" email for one show by the band "${s.bandName}".`,
      `The show is on ${day.date}${where ? ` at ${where}` : ''}. Today is ${U.today()}.`,
      'Pull out everything a tour manager needs for the day. Only use what is written; never guess or invent.',
      'Rules:',
      '- All times as 24-hour "HH:MM" (e.g. 4pm -> "16:00", 12:30am -> "00:30"). If a time is a range, use the start. Leave a time empty if it is TBD or not given.',
      '- loadIn: when the band loads in / arrives. soundcheck: our band\'s soundcheck (if each band is listed, use ours). doors: when doors open. curfew: hard out / venue curfew / music must end.',
      '- sets: every band\'s set with start and end time (end may be empty), including ours.',
      '- schedule: other timed items not already covered above (lobby call, other bands\' soundchecks, dinner, interview, meet & greet, changeovers, settlement, bus call…). Short labels.',
      '- contacts: day-of-show people with a role (e.g. Promoter, Production Manager, Talent Buyer, Sound Engineer, Hospitality, Box Office, Venue Manager, Tour Manager). Include the email sender if they give their details. Phone and email exactly as written. Skip our own band members.',
      '- venue / hotel fields: only if written in the email. Hotel check-in as a time.',
      '- notes: short facts worth knowing on the day, each with a topic: Parking, Load-in, Hospitality, Settlement, Guest list, WiFi, Merch, Backline, Showers, Ages/ID, Other. One fact per note, no times that are already captured above.',
      '- emailDate: the show date the email is about, as YYYY-MM-DD, if it says one (use the next upcoming occurrence if no year).',
    ].join('\n');
  }

  function schema(S) {
    const str = () => S.string();
    const obj = (props) => S.object({ properties: props, optionalProperties: Object.keys(props) });
    return obj({
      emailDate: str(),
      loadIn: str(), soundcheck: str(), doors: str(), curfew: str(),
      sets: S.array({ items: obj({ band: str(), start: str(), end: str() }) }),
      schedule: S.array({ items: obj({ time: str(), label: str() }) }),
      contacts: S.array({ items: obj({ role: str(), name: str(), phone: str(), email: str() }) }),
      venueName: str(), venueAddress: str(), venuePhone: str(), capacity: str(), ages: str(),
      hotelName: str(), hotelAddress: str(), hotelPhone: str(), hotelConfirmation: str(), hotelCheckIn: str(),
      notes: S.array({ items: obj({ topic: str(), text: str() }) }),
    });
  }

  async function read(files, day) {
    files = Array.from(files).slice(0, MAX_FILES);
    const parts = [];
    for (const f of files) parts.push(await Flyer.prepare(f));
    const json = await Flyer.ask(prompt(day), schema, parts);
    return { previews: parts.map((p) => p.preview).filter(Boolean), data: json || {} };
  }

  /* ---------- Turning the result into review rows ---------- */
  const t = (x) => String(x == null ? '' : x).trim();
  const norm = (x) => t(x).toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
  const digits = (x) => t(x).replace(/\D/g, '');
  // The AI is asked for "HH:MM" but doesn't always listen: also take 4pm, 4:30 P.M., 1600, 16.00,
  // 16h00, noon, ranges (the start; "7-8pm" borrows the pm). A bare "4" is too vague and is left out.
  function time(x) {
    const s = t(x).toLowerCase().replace(/\bnoon\b/g, '12:00pm').replace(/\bmidnight\b/g, '12:00am');
    const toks = [...s.matchAll(/(\d{1,4})(?:\s*[:.h]\s*(\d{2}))?\s*(?:([ap])\.?\s?m?\.?(?![a-z]))?/g)];
    if (!toks.length) return '';
    const [, num, mins, own] = toks[0];
    let h, m = null;
    if (mins != null) { h = +num; m = +mins; } else if (num.length >= 3) { h = +num.slice(0, -2); m = +num.slice(-2); } else h = +num;
    const ap = own || (toks[1] && toks[1][3]);
    if (m == null && !ap) return '';
    m = m || 0;
    if (ap) { if (h < 1 || h > 12) return ''; h = (h % 12) + (ap === 'p' ? 12 : 0); }
    if (h > 23 || m > 59) return '';
    return `${U.pad(h)}:${U.pad(m)}`;
  }
  const sameish = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

  const FIELDS = [
    // [group, path, label, source key, kind]
    ['times', 'times.loadIn', 'Load in', 'loadIn', 'time'],
    ['times', 'times.soundcheck', 'Sound check', 'soundcheck', 'time'],
    ['times', 'times.doors', 'Doors', 'doors', 'time'],
    ['times', 'times.curfew', 'Curfew', 'curfew', 'time'],
    ['venue', 'venue.name', 'Venue', 'venueName', 'text'],
    ['venue', 'venue.address', 'Address', 'venueAddress', 'text'],
    ['venue', 'venue.phone', 'Venue phone', 'venuePhone', 'text'],
    ['venue', 'venue.capacity', 'Capacity', 'capacity', 'text'],
    ['venue', 'venue.ages', 'Ages', 'ages', 'text'],
    ['hotel', 'hotel.name', 'Hotel', 'hotelName', 'text'],
    ['hotel', 'hotel.address', 'Hotel address', 'hotelAddress', 'text'],
    ['hotel', 'hotel.phone', 'Hotel phone', 'hotelPhone', 'text'],
    ['hotel', 'hotel.confirmation', 'Confirmation #', 'hotelConfirmation', 'text'],
    ['hotel', 'hotel.checkIn', 'Check-in', 'hotelCheckIn', 'time'],
  ];

  function review(day, data) {
    const rows = [];
    const push = (r) => { r.i = rows.length; rows.push(r); };
    const us = Store.settings().bandName;

    FIELDS.forEach(([group, path, label, key, kind]) => {
      const value = kind === 'time' ? time(data[key]) : t(data[key]);
      if (!value) return;
      const old = t(U.getPath ? U.getPath(day, path) : path.split('.').reduce((o, k) => (o || {})[k], day));
      if (old === value) return;
      push({ k: 'field', group, path, label, kind, value, old, include: !old });
    });

    (data.sets || []).forEach((s) => {
      const band = t(s.band); const start = time(s.start); const end = time(s.end);
      if (!band || (!start && !end)) return;
      const mi = day.sets.findIndex((x) => sameish(x.band, band));
      const m = day.sets[mi];
      if (m && m.start === start && (!end || m.end === end)) return;
      push({ k: 'set', group: 'sets', band, start, end, us: sameish(band, us), match: mi, include: !m || (!m.start && !m.end),
        old: m ? [m.start, m.end].filter(Boolean).map(U.fmtTime).join('–') : '' });
    });

    (data.schedule || []).forEach((s) => {
      const tm = time(s.time); const label = t(s.label);
      if (!label) return;
      if (day.schedule.some((x) => x.time === tm && sameish(x.label, label))) return;
      if (rows.some((r) => r.k === 'schedule' && r.time === tm && sameish(r.label, label))) return;
      push({ k: 'schedule', group: 'schedule', time: tm, label, include: true });
    });

    (data.contacts || []).forEach((c) => {
      const role = t(c.role), name = t(c.name), phone = t(c.phone), email = t(c.email).toLowerCase();
      if (!name && !phone && !email) return;
      const mi = day.contacts.findIndex((x) =>
        (phone && digits(x.phone).length >= 7 && digits(x.phone).slice(-7) === digits(phone).slice(-7)) ||
        (email && t(x.email).toLowerCase() === email) ||
        (name && sameish(x.name, name)));
      const m = day.contacts[mi];
      if (m) {
        const adds = ['role', 'name', 'phone', 'email'].filter((k) => !t(m[k]) && t({ role, name, phone, email }[k]));
        if (!adds.length) return;
        push({ k: 'contact', group: 'contacts', role, name, phone, email, match: mi, include: true, old: `Adds ${adds.join(' & ')} to ${t(m.name) || t(m.role) || 'an existing contact'}` });
      } else {
        push({ k: 'contact', group: 'contacts', role, name, phone, email, match: -1, include: true, old: '' });
      }
    });

    (data.notes || []).forEach((n) => {
      const topic = t(n.topic), text = t(n.text);
      if (!text) return;
      const line = topic && !/^other$/i.test(topic) ? `${topic}: ${text}` : text;
      if (day.notes.toLowerCase().includes(text.toLowerCase())) return;
      push({ k: 'note', group: 'notes', text: line, include: true });
    });

    const emailDate = /^\d{4}-\d{2}-\d{2}$/.test(t(data.emailDate)) ? t(data.emailDate) : '';
    return { rows, emailDate: emailDate && emailDate !== day.date ? emailDate : '' };
  }

  /* ---------- Saving the ticked rows into the day ---------- */
  function apply(day, rows) {
    const relocate = new Set();
    let n = 0;
    const setPath = (o, path, v) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
    rows.filter((r) => r.include).forEach((r) => {
      n++;
      if (r.k === 'field') {
        if (!t(r.value)) return;
        setPath(day, r.path, r.value);
        if (r.path === 'venue.address' || r.path === 'hotel.address') {
          const what = r.path.split('.')[0];
          day[what].lat = null; day[what].lng = null;
          relocate.add(what);
        }
      } else if (r.k === 'set') {
        const m = day.sets[r.match];
        if (m) { if (r.start) m.start = r.start; if (r.end) m.end = r.end; if (r.us) m.us = true; }
        else day.sets.push({ id: U.uid(), band: r.band, start: r.start, end: r.end, us: !!r.us && !day.sets.some((x) => x.us) });
      } else if (r.k === 'schedule') {
        day.schedule.push({ id: U.uid(), time: r.time, label: r.label });
      } else if (r.k === 'contact') {
        const m = day.contacts[r.match];
        if (m) ['role', 'name', 'phone', 'email'].forEach((k) => { if (!t(m[k]) && t(r[k])) m[k] = r[k]; });
        else day.contacts.push({ id: U.uid(), role: r.role, name: r.name, phone: r.phone, email: r.email });
      } else if (r.k === 'note') {
        day.notes = day.notes.trim() ? `${day.notes.trimEnd()}\n${r.text}` : r.text;
      }
    });
    return { count: n, relocate: [...relocate] };
  }

  function friendly(e) {
    return Flyer.friendly(e).replace(/flyer reader/g, 'email reader').replace(/flyer reads/g, 'email reads')
      .replace(/Flyer reading/g, 'Email scanning').replace(/of the flyer/g, 'of the email').replace(/the flyer/g, 'the email');
  }

  window.Advance = { read, review, apply, friendly, MAX_FILES };
})();
