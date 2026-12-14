/* Rider: one band rider (bandRider/{id}, on the Docs page) that every show uses, with the show's own
 * date, place and times on top. Doc: { data, ownerUid, memberUids, createdAt, updatedAt }; data is
 * JSON { sections: [{ id, title, text }] }, one item per line of text. memberUids works like Songs.
 * A show that needs something different keeps its own copy in day.settlement.rider. It's in there,
 * and only once it's been changed, on purpose: every version of the app strips settlement from
 * shared links and viewer copies, and a new default day field would change every day's sync hash. */
/* Once edited, a copy also goes on the Docs rider record (Docs.syncRider), for its venue link. */
(function () {
  const e = U.esc;
  const TITLES = ['Band & Crew', 'Parking', 'Hospitality', 'Merchandise', 'Contact'];
  const MAX = 40000;
  // draft: what's open in the editor, { key: 'band' | day id, base, sections, note }.
  const state = { uid: null, unsub: null, docs: [], loaded: false, error: null, draft: null, reading: null, msg: '', show: false };
  const fs = () => Cloud.f.fs;
  const ref = (id) => fs().doc(Cloud.f.db, 'bandRider', id);
  const signedIn = () => !!(window.Cloud && Cloud.state === 'signed-in' && Cloud.f);
  const str = (x) => (typeof x === 'string' ? x : '');

  /* ---------- Content ---------- */
  const lines = (text) => str(text).split('\n').map((l) => l.replace(/^\s*(?:[•●▪◦·]\s*|[-–*]\s+)/, '').trim()).filter(Boolean);
  // Usable sections only: no empty ones, nothing malformed.
  function tidy(list) {
    return (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object')
      .map((x) => ({ id: str(x.id) || U.uid(), title: str(x.title).trim().slice(0, 80), text: lines(x.text).join('\n') }))
      .filter((x) => x.text);
  }
  const fromAI = (j) => tidy((Array.isArray(j && j.sections) ? j.sections : []).filter(Boolean)
    .map((s) => ({ title: s.title, text: (Array.isArray(s.lines) ? s.lines : []).filter((l) => typeof l === 'string').join('\n') })));
  function parse(data) {
    try { const x = JSON.parse(data); return { sections: tidy(x.sections), madeAt: Number(x.at) || 0, by: str(x.by) }; }
    catch (x) { return { sections: [], madeAt: 0, by: '' }; }
  }

  const master = () => state.docs[0] || null;
  const ownRaw = (day) => (day.settlement && day.settlement.rider) || null;
  // What a show's venue gets: its own copy, else the band rider, else null.
  function of(day) {
    const own = tidy((ownRaw(day) || {}).sections);
    if (own.length) return { own: true, sections: own };
    const m = master();
    return m && m.sections.length ? { own: false, sections: m.sections } : null;
  }

  // What the Docs rider record should hold, for its venue link. `at` only goes up: it's in the data,
  // or for a save from an older version of the app, when the server got it.
  function published() {
    const m = master();
    if (!m || !m.sections.length) return null;
    const at = m.madeAt || m.at;
    const content = JSON.stringify({ sections: m.sections, at, by: m.by });
    return Number.isFinite(at) && content.length <= MAX ? { at, content } : null;
  }

  function head(day) {
    const us = day.sets.find((s) => s.us);
    const len = us ? DaySheet.setLength(us) : '';
    return [
      U.fmtDateLong(day.date),
      [day.venue.name, day.city].filter(Boolean).join(', '),
      [
        day.times.loadIn && `Load in ${U.fmtTime(day.times.loadIn)}`,
        day.times.doors && `Doors ${U.fmtTime(day.times.doors)}`,
        us && us.start && `Set ${U.fmtTime(us.start)}${len ? ` (${len})` : ''}`,
      ].filter(Boolean).join(' · '),
    ].filter(Boolean);
  }

  // Plain text for the advance email.
  function text(day) {
    const r = of(day);
    return r ? r.sections.map((s) => [s.title.toUpperCase(), ...lines(s.text).map((l) => `• ${l}`)].filter(Boolean).join('\n')).join('\n\n') : '';
  }

  /* ---------- Cloud ---------- */
  function start() {
    if (!signedIn()) return stop();
    const uid = Cloud.user.uid;
    if (state.unsub && state.uid === uid) return;
    stop();
    state.uid = uid;
    const ms = (x) => (x && x.toMillis ? x.toMillis() : Infinity);   // not answered yet: newest
    state.unsub = fs().onSnapshot(
      fs().query(fs().collection(Cloud.f.db, 'bandRider'), fs().where('memberUids', 'array-contains', uid)),
      (snap) => {
        state.docs = snap.docs.map((d) => { const x = d.data(); return Object.assign({}, x, { id: d.id, at: ms(x.updatedAt) }, parse(x.data)); })
          .sort((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : b.at - a.at));
        state.loaded = true;
        state.error = null;
        syncMembers();
        redraw();
        window.dispatchEvent(new CustomEvent('rider'));
      },
      (err) => { state.error = Cloud.friendly(err); state.loaded = true; redraw(); },   // keeps unsub, so drawing doesn't retry forever
    );
  }
  function stop() {
    if (state.unsub) state.unsub();
    Object.assign(state, { uid: null, unsub: null, docs: [], loaded: false, error: null });
  }
  function syncMembers() {
    if (!state.unsub || !Cloud.toursReady()) return;
    const want = Cloud.bandUids();
    state.docs.filter((d) => d.ownerUid === state.uid).forEach((d) => {
      if ([...(d.memberUids || [])].sort().join() === want.join()) return;
      fs().updateDoc(ref(d.id), { memberUids: want }).catch((x) => console.warn('rider members', x));
    });
  }

  /* ---------- Reading a file ---------- */
  const PROMPT = [
    "This is a band's rider: what the band asks a venue to provide.",
    'Split it into its sections, in the order printed.',
    'Rules:',
    '- title: the section heading exactly as printed.',
    '- lines: each item in that section, word for word, without its bullet. Never reword, add, merge or leave out an item.',
    '- Who to contact (name, email, phone) is a section too. Use the title "Contact" if it has no heading.',
    '- Skip the band name or logo, page numbers, and a date or venue for one particular show.',
  ].join('\n');
  const schema = (S) => S.object({ properties: { sections: S.array({ items: S.object({ properties: { title: S.string(), lines: S.array({ items: S.string() }) } }) }) } });

  async function read(getFile) {
    const job = {};
    state.reading = job; state.msg = ''; redraw(true);
    let got = [], msg = '';
    try {
      got = fromAI(await Flyer.ask(PROMPT, schema, [await Flyer.prepare(await getFile())]));
      if (!got.length) msg = "Couldn't find a rider in that file. Try another file, or type it in.";
    } catch (x) { msg = Flyer.friendly(x); }
    if (state.reading !== job) return; // cancelled, or another file picked
    state.reading = null;
    state.msg = msg;
    if (!msg) edit('band', got, 'Check this against your rider. Nothing is saved until you tap Save.');
    redraw(true);
  }

  /* ---------- Editing ---------- */
  const findDay = (id) => Store.ownTours().flatMap((t) => t.days).find((d) => d.id === id);
  const saved = (key) => {
    if (key === 'band') return master() ? master().data : '';
    const d = findDay(key);
    return d && ownRaw(d) ? JSON.stringify(ownRaw(d)) : '';
  };
  function edit(key, sections, note) {
    state.msg = '';
    state.draft = { key, base: saved(key), note: note || '', sections: sections.map((s) => ({ id: U.uid(), title: s.title, text: s.text })) };
  }

  function save() {
    const d = state.draft;
    const sections = tidy(d.sections);
    const m0 = d.key === 'band' && master();
    const data = JSON.stringify(d.key === 'band' ? { sections, at: Math.max(Date.now(), m0 ? (m0.madeAt || 0) + 1 : 0), by: signedIn() ? Docs.myName() : '' } : { sections });
    if (!sections.length) { state.msg = 'Add at least one line first.'; return redraw(true); }
    if (data.length > MAX) { state.msg = "That's too long to save. Shorten it a bit."; return redraw(true); }
    if (saved(d.key) !== d.base && !confirm('Someone else changed this rider while you were editing. Replace their version with yours?')) return undefined;
    state.msg = '';
    if (d.key === 'band') {
      if (!signedIn()) { state.msg = 'Sign in first.'; return redraw(true); }
      const now = fs().serverTimestamp();
      const m = master();
      // Not awaited: with no signal it's answered later, and the new version already shows.
      (m ? fs().updateDoc(ref(m.id), { data, updatedAt: now })
        : fs().setDoc(fs().doc(fs().collection(Cloud.f.db, 'bandRider')), { data, ownerUid: Cloud.user.uid, memberUids: Cloud.bandUids(), createdAt: now, updatedAt: now })
      ).catch((x) => {
        if (!state.draft) state.draft = Object.assign(d, { base: saved('band') });   // give the work back
        state.msg = Cloud.friendly(x);
        redraw(true);
        U.toast("The rider wasn't saved");
      });
    } else {
      const day = findDay(d.key);
      if (!day) { state.msg = 'This date was deleted.'; return redraw(true); }
      day.settlement.rider = { sections };
      Store.save(true);
    }
    state.draft = null;
    U.toast('Rider saved');
    return redraw(true);
  }

  /* ---------- Drawing ---------- */
  const btn = (act, label, cls = '', more = '') => `<button class="btn btn-sm ${cls}" data-rider="${act}" ${more}>${label}</button>`;
  const msg = () => (state.msg ? `<p class="small warn" role="alert">${e(state.msg)}</p>` : '');
  const preview = (sections) => `<div class="rd-prev">${sections.map((s) => `<div class="rd-prev-s"><h3>${e(s.title)}</h3><ul>${lines(s.text).map((l) => `<li>${e(l)}</li>`).join('')}</ul></div>`).join('')}</div>`;

  function editor() {
    const d = state.draft;
    return `<div class="rd-edit">
      <p class="small muted">${d.note ? e(d.note) + ' ' : ''}One item per line. Empty sections are left out.</p>
      ${d.sections.map((s, i) => `<div class="rd-edit-s">
        <div class="rd-edit-h"><input data-rider-f="title" data-id="${s.id}" value="${e(s.title)}" maxlength="80" placeholder="Section name" aria-label="Section name">
          <button class="sl-btn" data-rider="up" data-id="${s.id}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button>
          <button class="sl-btn" data-rider="down" data-id="${s.id}" aria-label="Move down" ${i < d.sections.length - 1 ? '' : 'disabled'}>↓</button>
          <button class="sl-btn x" data-rider="del" data-id="${s.id}" aria-label="Remove section">×</button></div>
        <textarea data-rider-f="text" data-id="${s.id}" rows="${Math.max(2, s.text.split('\n').length + 1)}" aria-label="Items, one per line">${e(s.text)}</textarea>
      </div>`).join('')}
      ${msg()}
      <div class="btn-row">${btn('add', '+ Add section')}${d.key !== 'band' ? '' : state.reading ? '<span class="small muted">Reading the file…</span>' : fileBtn('Fill in from a file', 'btn-ghost')}</div>
      <div class="btn-row">${btn('save', 'Save', 'btn-primary')}${btn('cancel', 'Cancel', 'btn-ghost')}</div>
    </div>`;
  }
  const fileBtn = (label, cls) => `<label class="btn btn-sm ${cls}">${label}<input type="file" accept="application/pdf,image/*" hidden data-rider-file></label>`;

  function bandBody() {
    if (state.draft && state.draft.key === 'band') return editor();
    if (state.reading) return '<p class="muted">Reading the rider…</p>';
    if (state.error) return `<p class="small muted">${e(state.error)}</p>`;
    if (!state.loaded) return '<p class="small muted">Loading the rider…</p>';
    const m = master();
    if (m && m.sections.length) {
      return `<div class="small muted">${Docs.updated({ at: m.madeAt || m.at, by: m.by })}</div>${msg()}
        <div class="btn-row">${btn('edit-band', 'Edit', 'btn-primary')}<a class="btn btn-sm" href="#/rider/band">Print or save as PDF</a>${btn('show', state.show ? 'Hide rider ▴' : 'Show rider ▾', 'btn-ghost', `aria-expanded="${state.show}"`)}</div>
        <div ${state.show ? '' : 'hidden'}>${preview(m.sections)}</div>`;
    }
    const f = Docs.first('rider');
    return `<p class="small muted">Set it up once and every show gets its own copy, with the date, venue and times filled in.</p>${msg()}
      <div class="btn-row">${f && f.file ? btn('read-file', 'Read it from the uploaded file', 'btn-primary') : fileBtn('Read it from a PDF or photo', 'btn-primary')}${btn('type', 'Type it in')}</div>`;
  }
  // Inside the Docs page's Rider box.
  function bandHost() {
    start();
    return `<div data-rider-host="band">${bandBody()}</div>`;
  }

  function dayBody(day) {
    if (state.draft && state.draft.key === day.id) return editor();
    const r = of(day);
    if (!r) {
      if (!signedIn()) return '<p class="small muted">Sign in to set up a rider that fills in each show\'s details.</p><div class="btn-row"><a class="btn btn-sm" href="#/account">Sign in</a></div>';
      if (state.error) return `<p class="small muted">${e(state.error)}</p>`;
      if (!state.loaded) return '<p class="small muted">Loading the rider…</p>';
      return '<p class="small muted">Set up the band rider once, and every show gets its own copy with the date, venue and times filled in.</p><div class="btn-row"><a class="btn btn-sm btn-primary" href="#/docs">Set up the band rider</a></div>';
    }
    return `<div class="rd-top"><span class="small muted">${r.own ? 'Changed for this show' : 'Using the band rider'}</span>
        <span class="btn-row">${btn('edit-day', r.own ? 'Edit' : 'Change for this show', '', `data-id="${e(day.id)}"`)}${r.own && master() ? btn('reset', 'Back to the band rider', 'btn-ghost', `data-id="${e(day.id)}"`) : ''}</span></div>
      <div class="rd-head">${head(day).map((l) => `<div>${e(l)}</div>`).join('')}</div>
      ${preview(r.sections)}
      <div class="btn-row"><a class="btn btn-sm" href="#/rider/${e(day.id)}">Print or save as PDF</a><button class="btn btn-sm" data-act="rider-email">Add to advance email</button></div>`;
  }
  function section(day) {
    start();
    return `<div data-rider-host="${e(day.id)}">${dayBody(day)}</div>`;
  }

  // Background redraws leave an open editor alone; force is for the editor's own buttons.
  function redraw(force) {
    showWaiting();
    document.querySelectorAll('[data-rider-host]').forEach((host) => {
      const key = host.dataset.riderHost;
      if (!force && host.querySelector('.rd-edit') && state.draft && state.draft.key === key) return;
      const day = key === 'band' ? null : findDay(key);
      if (key !== 'band' && !day) return;
      const html = day ? dayBody(day) : bandBody();
      if (host.riderHTML !== html) { host.innerHTML = html; host.riderHTML = html; }
    });
  }

  // The printed page, laid out like the band's own PDF: #/rider/<dayId> for a show, or
  // #/rider/band (day = null) for the general one with no show on it.
  const back = (day) => (day ? `#/day/${e(day.id)}` : '#/docs');
  function print(day) {
    const m = master();
    const r = day ? of(day) : m && m.sections.length ? { own: false, sections: m.sections } : null;
    if (!r) return '';
    return `
    <div class="print-toolbar no-print">
      <a class="btn btn-ghost" href="${back(day)}">‹ Back</a>
      <span class="small muted">${r.own ? 'Changed for this show' : 'Band rider'}</span>
      <button class="btn btn-primary" data-act="do-print">Print or save as PDF</button>
    </div>${sheet(r.sections, day)}`;
  }
  // The page itself, also what a venue link opens (Docs' public page, with no day).
  function sheet(sections, day) {
    const isContact = (s) => /^contacts?$/i.test(s.title);
    const line = (l) => e(l).replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => `<a href="mailto:${m}">${m}</a>`);
    const h = day ? head(day) : [];
    return `<div class="sheets"><div class="rd-sheet">
      <img src="assets/logo-rider.png" alt="${e(Store.settings().bandName || 'Rematch')}" class="rd-logo">
      <hr>
      ${day ? `<div class="rd-show"><strong>${e(h[0])}</strong>${h.slice(1).map((l) => `<div>${e(l)}</div>`).join('')}</div>` : ''}
      ${sections.map((s) => (isContact(s)
        ? `<section class="rd-contact"><h2>${e(s.title)}</h2><hr>${lines(s.text).map((l) => `<div>${line(l)}</div>`).join('')}</section>`
        : `<section><h2>${e(s.title)}</h2><ul>${lines(s.text).map((l) => `<li>${line(l)}</li>`).join('')}</ul></section>`)).join('')}
    </div></div>`;
  }

  // The print page opened directly, before the rider has loaded (or with none set up).
  const waiting = (day) => `<div data-rider-wait="${day ? e(day.id) : 'band'}"><p><a class="btn btn-ghost" href="${back(day)}">‹ Back</a></p>
    <div class="empty">${!signedIn() && Cloud.state !== 'loading' ? 'Sign in to see the rider.' : state.error ? e(state.error) : state.loaded ? 'The band rider isn\'t set up yet.' : 'Loading the rider…'}</div></div>`;
  function showWaiting() {
    const el = document.querySelector('[data-rider-wait]');
    if (!el) return;
    const band = el.dataset.riderWait === 'band';
    const day = band ? null : findDay(el.dataset.riderWait);
    if (band || day) app.innerHTML = print(day) || waiting(day);
  }

  /* ---------- Events ---------- */
  const app = document.getElementById('app');
  app.addEventListener('input', (ev) => {
    const t = ev.target;
    if (!t.dataset || !t.dataset.riderF || !state.draft) return;
    const s = state.draft.sections.find((x) => x.id === t.dataset.id);
    if (s) s[t.dataset.riderF] = t.value;
  });
  app.addEventListener('change', (ev) => {
    const t = ev.target;
    if (!t.matches || !t.matches('[data-rider-file]')) return;
    const file = t.files && t.files[0];
    t.value = '';
    if (file && (!state.draft || confirm('You have another rider open with changes that aren\'t saved. Discard them?'))) read(() => file);
  });
  app.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-rider]');
    if (!b) return;
    const act = b.dataset.rider, d = state.draft;
    const i = d ? d.sections.findIndex((x) => x.id === b.dataset.id) : -1;
    let focus = null;
    if (/^(edit-band|edit-day|type|read-file)$/.test(act) && d && !confirm('You have another rider open with changes that aren\'t saved. Discard them?')) return;
    if (act === 'edit-band') edit('band', master().sections);
    else if (act === 'show') state.show = !state.show;
    else if (act === 'read-file') { const f = Docs.first('rider'); if (f && f.file) read(() => Docs.asFile(f)); return; }
    else if (act === 'type') edit('band', TITLES.map((title) => ({ title, text: '' })));
    else if (act === 'edit-day') { const day = findDay(b.dataset.id); if (day && of(day)) edit(day.id, of(day).sections); }
    else if (act === 'reset') {
      const day = findDay(b.dataset.id);
      if (!day || !confirm("Go back to the band rider? This show's changes will be removed.")) return;
      delete day.settlement.rider;
      Store.save(true);
    } else if (!d) return;
    else if (act === 'save') { save(); return; }
    else if (act === 'cancel') { state.draft = null; state.reading = null; state.msg = ''; }
    else if (act === 'add') { const s = { id: U.uid(), title: '', text: '' }; d.sections.push(s); focus = s.id; }
    else if (i >= 0 && act === 'del') d.sections.splice(i, 1);
    else if (i >= 0 && (act === 'up' || act === 'down')) {
      const j = i + (act === 'up' ? -1 : 1);
      if (d.sections[j]) [d.sections[i], d.sections[j]] = [d.sections[j], d.sections[i]];
    }
    redraw(true);
    const el = focus && app.querySelector(`[data-rider-f=title][data-id="${focus}"]`);
    if (el) el.focus();
  });
  // Date, venue and times edited elsewhere on the page. Waits, so a tap in this card lands first.
  const later = U.debounce(() => redraw(), 400);
  app.addEventListener('change', later);
  app.addEventListener('click', later);
  window.addEventListener('cloud', (ev) => {
    const t = ev.detail.type;
    if (t === 'auth') { if (!signedIn()) state.draft = null; start(); redraw(); }
    else if (t === 'tours-synced' || t === 'change') syncMembers();
  });

  window.Rider = { start, lines, tidy, fromAI, of, head, text, parse, published, bandHost, section, sheet, print, waiting };
})();
