/* Show-day tools: advance checklist + advance email, settlement math, weather,
   receipt scanning and the guest list message. */
(function () {
  const e = U.esc;
  const money = (n) => U.money(n);
  const num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n; };

  /* ---------- Advance checklist ---------- */
  // key -> [label, question to ask the venue if it isn't done yet (or null)]
  const DEFAULT_CHECKLIST = [
    ['contract', 'Contract signed', null],
    ['deposit', 'Deposit received', null],
    ['times', 'Times confirmed (load in, doors, set, curfew)', null],
    ['parking', 'Parking & load-in door', 'Where should we park, and which door do we load in through?'],
    ['hospitality', 'Hospitality (meal, buyout, drink tickets)', 'Is there hospitality for us — a meal or buyout, drink tickets, water?'],
    ['backline', 'Backline (provided / shared)', 'What backline is provided or being shared on the bill?'],
    ['tech', 'Input list & stage plot sent', 'Who should we send our input list and stage plot to?'],
    ['merch', 'Merch spot, table & venue cut', 'Where do we set up merch, is there a table, and is there a venue cut?'],
    ['guestlist', 'Guest list (spots & who to send to)', 'How many guest list spots do we get, and who should we send names to?'],
    ['wifi', 'WiFi', "What's the WiFi network and password?"],
    ['settlement', 'Settlement (who & how we get paid)', 'Who do we settle with at the end of the night, and how will we be paid?'],
    ['tickets', 'Ticket link / show promoted', 'Can you send the ticket link so we can promote the show?'],
    ['lodging', 'Lodging booked', null],
  ];

  function defaultChecklist() {
    return DEFAULT_CHECKLIST.map(([key, label]) => ({ id: U.uid(), key, label, done: false }));
  }

  function checklistProgress(day) {
    const n = day.checklist.length;
    return n ? { done: day.checklist.filter((c) => c.done).length, total: n } : null;
  }

  // Best person to send the advance to: promoter/production/venue first.
  function advanceRecipients(day) {
    const withEmail = day.contacts.filter((c) => c.email);
    const rank = (c) => {
      const r = (c.role || '').toLowerCase();
      if (/promot|talent|buyer/.test(r)) return 0;
      if (/production|advance/.test(r)) return 1;
      if (/venue|manager|booking/.test(r)) return 2;
      return 3;
    };
    return withEmail.sort((a, b) => rank(a) - rank(b));
  }

  // opts.rider: put the show's rider in the message, in place of the link to the rider file.
  function advanceEmail(day, to, opts = {}) {
    const s = Store.settings();
    const band = s.bandName || 'the band';
    const v = day.venue;
    const when = U.fmtDate(day.date, { weekday: 'long', month: 'long', day: 'numeric' });
    const first = to && to.name ? to.name.trim().split(/\s+/)[0] : '';
    const us = day.sets.find((x) => x.us);
    const lines = [];
    const missing = [];
    const t = day.times;
    const add = (label, val, ask) => { if (val) lines.push(`• ${label}: ${val}`); else if (ask) missing.push(ask); };
    add('Load in', U.fmtTime(t.loadIn), 'What time is load in?');
    add('Sound check', U.fmtTime(t.soundcheck), null);
    add('Doors', U.fmtTime(t.doors), 'What time are doors?');
    if (us && us.start) lines.push(`• Our set: ${U.fmtTime(us.start)}${us.end ? ' – ' + U.fmtTime(us.end) : ''}`);
    else missing.push('What time is our set, and how long do we have?');
    const others = day.sets.filter((x) => !x.us && x.band);
    if (others.length) lines.push(`• Bill: ${[...day.sets].sort((a, b) => U.timeKey(a.start) - U.timeKey(b.start)).map((x) => `${x.band}${x.start ? ' ' + U.fmtTime(x.start) : ''}`).join(', ')}`);
    add('Curfew', U.fmtTime(t.curfew), 'Is there a curfew?');
    const rider = opts.rider && window.Rider ? Rider.text(day) : '';
    const docs = (window.Docs ? Docs.venueLinks() : []).filter((x) => !(rider && x.kind === 'rider'));
    const techLinked = docs.some((x) => x.kind === 'stageplot' || x.kind === 'inputlist');
    day.checklist.filter((c) => !c.done).forEach((c) => {
      const def = DEFAULT_CHECKLIST.find((d) => d[0] === c.key);
      if (def) { if (def[2] && !(def[0] === 'tech' && techLinked)) missing.push(def[2]); } // the links answer it
      else if (c.label) missing.push(c.label.replace(/\??$/, '?'));
    });
    if (!v.address) missing.unshift("What's the load-in address?");

    const subject = `Advance: ${band} @ ${v.name || day.city || 'your venue'} — ${U.fmtDate(day.date, { weekday: 'short', month: 'short', day: 'numeric' })}`;
    const body = [
      `Hi ${first || 'there'},`,
      '',
      `${band} here — advancing our show at ${v.name || 'your venue'}${day.city ? ` in ${day.city}` : ''} on ${when}.`,
      lines.length ? "Here's what we have. Please let us know if anything's off:" : '',
      ...lines,
      missing.length ? '' : null,
      missing.length ? 'A few questions:' : null,
      ...missing.map((q) => `• ${q}`),
      docs.length ? '' : null,
      docs.length ? `Our ${docs.map((x) => x.title.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1')}:` : null,
      ...docs.map((x) => `• ${x.title}: ${x.url}`),
      rider ? '' : null,
      rider ? 'Our rider:' : null,
      rider ? '' : null,
      rider || null,
      '',
      'Thanks — looking forward to it!',
      band,
    ].filter((x) => x !== null && x !== undefined).join('\n').replace(/\n{3,}/g, '\n\n');
    return { subject, body };
  }

  /* ---------- Settlement ---------- */
  const DEALS = [['guarantee', 'Guarantee / flat fee'], ['door', 'Door split'], ['versus', 'Guarantee vs. door %']];

  function settle(day) {
    const st = day.settlement;
    const gross = num(st.price) * num(st.paid);
    const costs = num(st.costs);
    const net = Math.max(0, gross - costs);
    const share = net * num(st.pct) / 100;
    let payout;
    if (st.deal === 'door') payout = share;
    else if (st.deal === 'versus') payout = Math.max(num(st.guarantee), share);
    else payout = num(st.guarantee);
    payout += num(st.bonus);
    const received = st.received === '' || st.received == null ? null : num(st.received);
    const merchGross = num(st.merchGross);
    const merchNet = merchGross - merchGross * num(st.merchCutPct) / 100 - num(st.merchFees);
    const spent = day.expenses.reduce((a, x) => a + (Number(x.amount) || 0), 0);
    const income = received != null ? received : payout;
    const hasDeal = !!(num(st.guarantee) || num(st.pct) || num(st.price) || num(st.paid) || received != null || merchGross);
    return {
      gross, costs, net, share, payout, received, merchGross, merchNet, spent,
      night: income + merchNet - spent, income, hasDeal,
      versusDoorWon: st.deal === 'versus' && share > num(st.guarantee),
      diff: received != null ? received - payout : null,
      attendance: num(st.paid) + num(st.comps),
    };
  }

  function settlementSummary(day) {
    const r = settle(day);
    const st = day.settlement;
    const row = (label, val, cls = '') => `<div class="st-row ${cls}"><span>${label}</span><strong>${val}</strong></div>`;
    const parts = [];
    if (num(st.price) || num(st.paid)) {
      parts.push(row(`Door gross <span class="muted small">(${num(st.paid)} × ${money(num(st.price))})</span>`, money(r.gross)));
      if (r.costs) parts.push(row('Less show costs', '−' + money(r.costs)));
      if (st.deal !== 'guarantee' && num(st.pct)) parts.push(row(`Our ${num(st.pct)}% of the door`, money(r.share)));
    }
    if (st.deal === 'versus') parts.push(row('Guarantee', money(num(st.guarantee)), r.versusDoorWon ? 'muted-row' : ''));
    if (num(st.bonus)) parts.push(row('Bonus', money(num(st.bonus))));
    parts.push(row(st.deal === 'versus' ? `Payout <span class="muted small">(${r.versusDoorWon ? 'door % beat the guarantee' : 'guarantee'})</span>` : 'Payout owed', money(r.payout), 'st-key'));
    if (r.received != null) {
      parts.push(row('Received', money(r.received), 'st-key'));
      if (Math.abs(r.diff) >= 0.01) parts.push(row(r.diff < 0 ? '⚠ Short by' : 'Over by', money(Math.abs(r.diff)), r.diff < 0 ? 'st-warn' : ''));
    }
    if (r.merchGross) parts.push(row(`Merch net <span class="muted small">(${money(r.merchGross)} gross${num(st.merchCutPct) ? `, ${num(st.merchCutPct)}% cut` : ''}${num(st.merchFees) ? ', fees' : ''})</span>`, money(r.merchNet)));
    if (r.spent) parts.push(row("Today's expenses", '−' + money(r.spent)));
    parts.push(row('Night total', money(r.night), 'st-total'));
    if (r.attendance) parts.push(`<div class="small muted">Attendance: ${r.attendance}${num(st.comps) ? ` (${num(st.comps)} comps)` : ''}${day.venue.capacity ? ` of ${e(day.venue.capacity)} cap` : ''}</div>`);
    return parts.join('');
  }

  function tourPnL(days) {
    const rows = days.filter((d) => d.type === 'show' || d.expenses.length).map((d) => ({ d, r: settle(d) }));
    const t = rows.reduce((a, { r }) => {
      a.income += r.income; a.merch += r.merchNet; a.spent += r.spent;
      if (r.received == null && r.payout) a.pending += r.payout;
      return a;
    }, { income: 0, merch: 0, spent: 0, pending: 0 });
    t.net = t.income + t.merch - t.spent;
    return { rows, totals: t };
  }

  /* ---------- Weather (Open-Meteo: free, no key) ---------- */
  const WMO = {
    0: ['☀️', 'Clear'], 1: ['🌤', 'Mostly clear'], 2: ['⛅️', 'Partly cloudy'], 3: ['☁️', 'Cloudy'],
    45: ['🌫', 'Fog'], 48: ['🌫', 'Freezing fog'], 51: ['🌦', 'Light drizzle'], 53: ['🌦', 'Drizzle'], 55: ['🌧', 'Heavy drizzle'],
    56: ['🌧', 'Freezing drizzle'], 57: ['🌧', 'Freezing drizzle'], 61: ['🌦', 'Light rain'], 63: ['🌧', 'Rain'], 65: ['🌧', 'Heavy rain'],
    66: ['🌧', 'Freezing rain'], 67: ['🌧', 'Freezing rain'], 71: ['🌨', 'Light snow'], 73: ['🌨', 'Snow'], 75: ['❄️', 'Heavy snow'],
    77: ['🌨', 'Snow grains'], 80: ['🌦', 'Showers'], 81: ['🌧', 'Showers'], 82: ['⛈', 'Heavy showers'], 85: ['🌨', 'Snow showers'],
    86: ['❄️', 'Heavy snow showers'], 95: ['⛈', 'Thunderstorms'], 96: ['⛈', 'Thunderstorms, hail'], 99: ['⛈', 'Severe storms, hail'],
  };
  const wx = (code) => WMO[code] || ['🌡', 'Weather'];
  const wxCache = {};

  function placeFor(day) {
    if (day.venue.lat != null) return { lat: day.venue.lat, lng: day.venue.lng };
    if (day.hotel.lat != null) return { lat: day.hotel.lat, lng: day.hotel.lng };
    if (day.cityGeo) return day.cityGeo;
    return null;
  }

  async function weather(day) {
    const p = placeFor(day);
    if (!p) return { status: 'noplace' };
    const today = U.today();
    if (day.date < today) return { status: 'past' };
    if (day.date > U.addDays(today, 15)) return { status: 'far', from: U.addDays(day.date, -15) };
    const metric = Store.settings().units === 'km';
    const key = `${(+p.lat).toFixed(2)},${(+p.lng).toFixed(2)},${day.date},${metric}`;
    const hit = wxCache[key];
    if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.data;
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    Object.entries({
      latitude: p.lat, longitude: p.lng, timezone: 'auto', start_date: day.date, end_date: day.date,
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,sunset',
      hourly: 'temperature_2m,precipitation_probability,weather_code',
      temperature_unit: metric ? 'celsius' : 'fahrenheit', wind_speed_unit: metric ? 'kmh' : 'mph',
    }).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url);
    if (!res.ok) throw new Error('weather ' + res.status);
    const j = await res.json();
    const data = {
      status: 'ok', unit: metric ? '°C' : '°F', wind: metric ? 'km/h' : 'mph',
      code: j.daily.weather_code[0], hi: j.daily.temperature_2m_max[0], lo: j.daily.temperature_2m_min[0],
      rain: j.daily.precipitation_probability_max[0], windMax: j.daily.wind_speed_10m_max[0],
      sunset: (j.daily.sunset[0] || '').slice(11, 16),
      hours: j.hourly.time.map((t, i) => ({ h: +t.slice(11, 13), temp: j.hourly.temperature_2m[i], rain: j.hourly.precipitation_probability[i], code: j.hourly.weather_code[i] })),
    };
    wxCache[key] = { at: Date.now(), data };
    return data;
  }

  function cachedWeather(day) {
    const p = placeFor(day);
    if (!p) return null;
    const metric = Store.settings().units === 'km';
    const hit = wxCache[`${(+p.lat).toFixed(2)},${(+p.lng).toFixed(2)},${day.date},${metric}`];
    return hit ? hit.data : null;
  }

  function weatherHTML(day, w) {
    if (!w) return '<div class="muted small">Loading forecast…</div>';
    if (w.status === 'noplace') return '<div class="muted small">Add the city or venue address to see the forecast.</div>';
    if (w.status === 'past') return '<div class="muted small">This date has passed.</div>';
    if (w.status === 'far') return `<div class="muted small">The forecast shows up about two weeks out (from ${e(U.fmtDate(w.from))}).</div>`;
    if (w.status === 'error') return '<div class="muted small">Couldn\'t load the forecast (no signal?).</div>';
    const [icon, text] = wx(w.code);
    const r = Math.round;
    const at = (label, time) => {
      if (!time) return '';
      const h = +time.slice(0, 2);
      const hr = w.hours.find((x) => x.h === h);
      if (!hr) return '';
      return `<div class="wx-at"><span class="muted small">${label} ${e(U.fmtTime(time))}</span><span>${wx(hr.code)[0]} ${r(hr.temp)}${w.unit}${hr.rain >= 20 ? ` · ${hr.rain}% ${[71, 73, 75, 77, 85, 86].includes(hr.code) ? 'snow' : 'rain'}` : ''}</span></div>`;
    };
    const us = day.sets.find((x) => x.us);
    return `<div class="wx-main"><span class="wx-icon">${icon}</span>
        <div><strong>${e(text)}</strong><div class="muted">High ${r(w.hi)}${w.unit} · Low ${r(w.lo)}${w.unit}</div>
        <div class="small muted">${w.rain != null ? `${w.rain}% chance of ${[71, 73, 75, 77, 85, 86].includes(w.code) ? 'snow' : 'rain'} · ` : ''}wind up to ${r(w.windMax)} ${w.wind}${w.sunset ? ` · sunset ${e(U.fmtTime(w.sunset))}` : ''}</div></div></div>
      <div class="wx-times">${at('Load in', day.times.loadIn)}${at('Doors', day.times.doors)}${us ? at('Our set', us.start) : ''}</div>`;
  }

  function weatherLine(day) {
    const w = cachedWeather(day);
    if (!w || w.status !== 'ok') return '';
    return `${wx(w.code)[1]}, high ${Math.round(w.hi)}${w.unit} / low ${Math.round(w.lo)}${w.unit}${w.rain != null ? `, ${w.rain}% chance of precipitation` : ''}`;
  }

  /* ---------- Receipts ---------- */
  function receiptPrompt(day, categories) {
    return [
      `This is a photo, screenshot or PDF of a receipt from a band on tour. Today is ${U.today()}; the tour day is ${day.date}.`,
      'Read it and return:',
      '- merchant: the store or business name.',
      '- total: the final amount actually paid (after tax, tip and discounts), as a number. If several totals appear, use the grand total.',
      '- date: YYYY-MM-DD if printed. time: 24-hour HH:MM if printed.',
      `- category: the best fit from exactly this list: ${categories.join(', ')}. Fuel/gas station pumps are Gas; restaurants, groceries and coffee are Food; hotels/motels are Lodging.`,
      '- description: a short note of what it was for (e.g. "Fuel 18.2 gal", "Band dinner", "Strings & picks"). Do not repeat the total.',
      'Only use what is on the receipt. Leave a field empty if it is not there.',
    ].join('\n');
  }

  function receiptSchema(S) {
    return S.object({
      properties: { merchant: S.string(), total: S.number(), date: S.string(), time: S.string(), category: S.string(), description: S.string() },
      optionalProperties: ['merchant', 'total', 'date', 'time', 'category', 'description'],
    });
  }

  async function readReceipt(file, day, categories) {
    const part = await Flyer.prepare(file);
    const j = await Flyer.ask(receiptPrompt(day, categories), receiptSchema, [part]);
    const cat = categories.find((c) => c.toLowerCase() === String(j.category || '').toLowerCase()) || (j.category ? 'Other' : '');
    const time = /^\d{1,2}:\d{2}/.test(j.time || '') ? `${U.pad(+j.time.split(':')[0])}:${j.time.split(':')[1].slice(0, 2)}` : '';
    const merchant = String(j.merchant || '').trim();
    const desc = String(j.description || '').trim();
    return {
      amount: typeof j.total === 'number' && j.total > 0 ? j.total.toFixed(2) : '',
      category: cat,
      time,
      date: /^\d{4}-\d{2}-\d{2}$/.test(j.date || '') ? j.date : '',
      description: [merchant, desc].filter(Boolean).join(' — '),
      merchant,
    };
  }

  /* ---------- Guest list ---------- */
  function guestCount(day) {
    return day.guests.reduce((a, g) => a + (g.name ? 1 + (Number(g.plus) || 0) : 0), 0);
  }

  function guestMessage(day) {
    const s = Store.settings();
    const names = day.guests.filter((g) => g.name.trim());
    const list = names.map((g, i) => `${i + 1}. ${g.name.trim()}${Number(g.plus) ? ` +${g.plus}` : ''}${g.note ? ` (${g.note})` : ''}`);
    const total = guestCount(day);
    const subject = `Guest list: ${s.bandName} — ${day.venue.name || day.city} ${U.fmtDate(day.date, { month: 'short', day: 'numeric' })}`;
    const body = [`${s.bandName} guest list for ${U.fmtDate(day.date, { weekday: 'long', month: 'long', day: 'numeric' })}${day.venue.name ? ` at ${day.venue.name}` : ''}:`, '', ...list, '', `Total: ${total}`, '', 'Thank you!', s.bandName].join('\n');
    return { subject, body, total };
  }

  window.ShowDay = {
    DEFAULT_CHECKLIST, defaultChecklist, checklistProgress, advanceRecipients, advanceEmail,
    DEALS, settle, settlementSummary, tourPnL,
    weather, hasPlace: (day) => !!placeFor(day), weatherHTML, weatherLine, cachedWeather,
    readReceipt, guestCount, guestMessage,
  };
})();
