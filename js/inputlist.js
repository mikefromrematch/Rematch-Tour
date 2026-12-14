/* InputList: the edited input list in the Docs page's Input list box, as a table. It's the `content`
 * of a bandDocs record (Docs saves it): JSON { rows: [{ id, ch, name, mic, stand, notes }], notes,
 * at, by }. The same record holds the uploaded file, if any, and the venue link, which opens the
 * table once there is one. Printed at #/inputlist/<docId>. */
(function () {
  const e = U.esc;
  const COLS = [
    { f: 'ch', label: 'Ch', max: 12 }, { f: 'name', label: 'Instrument', max: 120 }, { f: 'mic', label: 'Mic / DI', max: 120 },
    { f: 'stand', label: 'Stand', max: 120 }, { f: 'notes', label: 'Notes', max: 200 },
  ];
  const MAX = 40000;                   // firestore.rules: bandDocs content
  // draft: what's open in the editor, { key: doc id | 'new', base, rows, notes, note }.
  const state = { draft: null, reading: null, msg: '', show: {} };
  const str = (x) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');

  /* ---------- Content ---------- */
  // Usable rows only. A channel number alone isn't a row.
  function tidy(c) {
    const rows = (Array.isArray(c && c.rows) ? c.rows : []).filter((r) => r && typeof r === 'object').map((r) => {
      const out = { id: str(r.id) || U.uid() };
      COLS.forEach((k) => { out[k.f] = typeof r[k.f] === 'string' ? r[k.f].trim().slice(0, k.max) : ''; });
      return out;
    }).filter((r) => r.name || r.mic || r.stand || r.notes);
    return { rows, notes: typeof (c && c.notes) === 'string' ? c.notes.trim().slice(0, 2000) : '' };
  }
  function parse(content) {
    try {
      const c = JSON.parse(content);
      return Object.assign(tidy(c), { at: Number(c.at) || 0, by: str(c.by) });
    } catch (x) { return { rows: [], notes: '', at: 0, by: '' }; }
  }
  function fromAI(j) {
    const rows = (Array.isArray(j && j.rows) ? j.rows : []).filter((r) => r && typeof r === 'object')
      .map((r) => ({ ch: str(r.channel), name: str(r.instrument), mic: str(r.mic), stand: str(r.stand), notes: str(r.notes) }));
    const c = tidy({ rows, notes: str(j && j.notes) });
    c.rows.forEach((r, i) => { if (!r.ch) r.ch = nextCh(c.rows.slice(0, i)); });
    return c;
  }
  const plain = (rows) => rows.every((r, i) => r.ch === String(i + 1));
  function nextCh(rows) {
    if (!rows.length) return '1';
    const nums = (rows[rows.length - 1].ch.match(/\d+/g) || []).map(Number);
    return nums.length ? String(Math.max(...nums) + 1) : '';
  }
  // The instrument moves, the channel labels stay where they are.
  function move(rows, i, by) {
    const j = i + by;
    if (!rows[i] || !rows[j]) return rows;
    const out = rows.slice();
    [out[i], out[j]] = [Object.assign({}, rows[j], { ch: rows[i].ch }), Object.assign({}, rows[i], { ch: rows[j].ch })];
    return out;
  }
  function without(rows, i) {
    const out = rows.filter((r, n) => n !== i);
    return plain(rows) ? out.map((r, n) => Object.assign({}, r, { ch: String(n + 1) })) : out;
  }

  /* ---------- Records (kept by Docs) ---------- */
  const lists = () => Docs.list.filter((d) => d.kind === 'inputlist');
  // 'new' is the box before there's a record. If someone makes one meanwhile, it means that one.
  const find = (key) => (key === 'new' ? Docs.first('inputlist') : lists().find((d) => d.id === key)) || null;
  const content = (key) => { const d = find(key); return (d && d.content) || ''; };
  const keyOf = (key) => { const d = find(key); return d ? d.id : 'new'; };
  const isOpen = (key) => !!state.draft && keyOf(state.draft.key) === key;

  /* ---------- Reading a file ---------- */
  const PROMPT = [
    "This is a band's input list (channel list) for a venue's sound engineer.",
    'Return one row per channel, in the order printed.',
    'Rules:',
    '- channel: the channel number or label exactly as printed. Empty if there is none.',
    '- instrument: what is on that channel, word for word.',
    '- mic: the microphone or DI. stand: the mic stand. notes: anything else on that row.',
    '- Leave a field empty when it is not printed. Never guess a microphone or a stand, and never leave out a channel.',
    '- notes at the top level: text that applies to the whole list, such as monitors. Skip the band name, logo and contact details.',
  ].join('\n');
  const schema = (S) => S.object({ properties: {
    rows: S.array({ items: S.object({ properties: { channel: S.string(), instrument: S.string(), mic: S.string(), stand: S.string(), notes: S.string() } }) }),
    notes: S.string(),
  } });

  async function read(key, getFile) {
    const job = {};
    state.reading = job; state.msg = ''; redraw(true);
    let got = null, msg = '';
    try {
      got = fromAI(await Flyer.ask(PROMPT, schema, [await Flyer.prepare(await getFile())]));
      if (!got.rows.length) msg = "Couldn't find an input list in that file. Try another file, or type it in.";
    } catch (x) { msg = Flyer.friendly(x); }
    if (state.reading !== job) return; // cancelled, or another file picked
    state.reading = null;
    state.msg = msg;
    if (!msg) edit(key, got, 'Check this against your input list. Nothing is saved until you tap Save.');
    redraw(true);
  }

  /* ---------- Editing ---------- */
  function edit(key, c, note) {
    state.msg = '';
    state.draft = { key, base: content(key), note: note || '', rows: c.rows.map((r) => Object.assign({}, r)), notes: c.notes };
  }
  const blank = (rows) => ({ id: U.uid(), ch: nextCh(rows), name: '', mic: '', stand: '', notes: '' });

  function save() {
    const d = state.draft;
    const c = tidy(d);
    if (!c.rows.length) { state.msg = 'Add at least one channel first.'; return redraw(true); }
    const now = content(d.key);
    const data = JSON.stringify(Object.assign(c, { at: Math.max(Date.now(), parse(now).at + 1), by: Docs.myName() }));
    if (data.length > MAX) { state.msg = "That's too long to save. Shorten it a bit."; return redraw(true); }
    if (now !== d.base && !confirm('Someone else changed this input list while you were editing. Replace their version with yours?')) return undefined;
    state.msg = '';
    state.draft = null;
    // Not awaited: with no signal it's answered later, and the new version already shows.
    Docs.saveContent(find(d.key), 'inputlist', data).catch((x) => {
      if (!state.draft) state.draft = Object.assign(d, { base: content(d.key) });   // give the work back
      state.msg = Cloud.friendly(x);
      redraw(true);
      U.toast("The input list wasn't saved");
    });
    U.toast('Input list saved');
    return redraw(true);
  }

  /* ---------- Drawing ---------- */
  const btn = (act, label, cls = '', more = '') => `<button class="btn btn-sm ${cls}" data-il="${act}" ${more}>${label}</button>`;
  const msg = () => (state.msg ? `<p class="small warn" role="alert">${e(state.msg)}</p>` : '');
  const fileBtn = (label, cls) => `<label class="btn btn-sm ${cls}">${label}<input type="file" accept="application/pdf,image/*" hidden data-il-file></label>`;

  function editor() {
    const d = state.draft;
    return `<div class="il-edit">
      <p class="small muted">${e(d.note)}</p>
      <div class="il-labels small muted" aria-hidden="true">${COLS.map((k) => `<span>${k.label}</span>`).join('')}</div>
      ${d.rows.map((r, i) => `<div class="il-row">
        ${COLS.map((k) => `<input class="il-${k.f}" data-il-f="${k.f}" data-id="${e(r.id)}" value="${e(r[k.f])}" maxlength="${k.max}" placeholder="${k.label}" aria-label="${k.label}, row ${i + 1}">`).join('')}
        <span class="il-tools">
          <button class="sl-btn" data-il="up" data-id="${e(r.id)}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button>
          <button class="sl-btn" data-il="down" data-id="${e(r.id)}" aria-label="Move down" ${i < d.rows.length - 1 ? '' : 'disabled'}>↓</button>
          <button class="sl-btn x" data-il="del" data-id="${e(r.id)}" aria-label="Remove channel">×</button></span>
      </div>`).join('')}
      <div class="btn-row">${btn('add', '+ Add channel')}${state.reading ? '<span class="small muted">Reading the file…</span>' : fileBtn('Fill in from a file', 'btn-ghost')}</div>
      <label class="fld"><span>Notes for the whole list</span><textarea data-il-f="note" rows="2" maxlength="2000" placeholder="Monitors, in-ears, what you carry yourselves">${e(d.notes)}</textarea></label>
      ${msg()}
      <div class="btn-row">${btn('save', 'Save', 'btn-primary')}${btn('cancel', 'Cancel', 'btn-ghost')}${d.base ? btn('remove', 'Delete this list', 'btn-danger') : ''}</div>
    </div>`;
  }

  // Columns nobody filled in are left off.
  function table(c) {
    const cols = COLS.filter((k) => k.f === 'ch' || k.f === 'name' || c.rows.some((r) => r[k.f]));
    return `<table class="il-table"><thead><tr>${cols.map((k) => `<th class="il-${k.f}">${k.label}</th>`).join('')}</tr></thead>
      <tbody>${c.rows.map((r) => `<tr>${cols.map((k) => `<td class="il-${k.f}">${e(r[k.f])}</td>`).join('')}</tr>`).join('')}</tbody></table>
      ${c.notes ? `<p class="il-foot">${e(c.notes)}</p>` : ''}`;
  }

  // key: the record's id, or 'new'.
  function body(key) {
    if (isOpen(key)) return editor();
    if (state.reading) return '<p class="muted">Reading the input list…</p>';
    const d = find(key);
    const c = parse(content(key));
    if (c.rows.length) {
      const on = !!state.show[key];
      return `<div class="small muted">${Docs.updated(c)}</div>${msg()}
        <div class="btn-row">${btn('edit', 'Edit', 'btn-primary')}<a class="btn btn-sm" href="#/inputlist/${e(key)}">Print or save as PDF</a>${btn('show', on ? 'Hide list ▴' : 'Show list ▾', 'btn-ghost', `aria-expanded="${on}"`)}</div>
        <div class="il-prev" ${on ? '' : 'hidden'}>${table(c)}</div>`;
    }
    const hasFile = !!(d && d.file);
    return `<div class="small muted">${hasFile ? 'Turn your file into a list you can edit here.' : 'Make a list you can edit here, or upload a finished file.'}</div>${msg()}
      <div class="btn-row">${hasFile ? btn('read-file', 'Read it from the uploaded file', 'btn-primary') : fileBtn('Read it from a PDF or photo', 'btn-primary')}${btn('type', 'Type it in')}</div>`;
  }
  const host = (key) => `<div data-il-host="${e(key)}">${body(key)}</div>`;

  // Background redraws leave an open editor alone; force is for the editor's own buttons.
  function redraw(force) {
    showWaiting();
    document.querySelectorAll('[data-il-host]').forEach((el) => {
      if (!force && el.querySelector('.il-edit') && isOpen(el.dataset.ilHost)) return;
      const html = body(el.dataset.ilHost);
      if (el.ilHTML !== html) { el.innerHTML = html; el.ilHTML = html; }
    });
  }

  // The finished page, for printing (#/inputlist/<docId>) and for venues (Docs' public page).
  const sheet = (c) => `<div class="sheets"><div class="rd-sheet il-sheet">
      <img src="assets/logo-rider.png" alt="${e(Store.settings().bandName || 'Rematch')}" class="rd-logo"><hr>
      <h2>Input list</h2>${table(c)}
    </div></div>`;
  function print(id) {
    const c = parse(content(id));
    if (!c.rows.length) return '';
    return `<div class="print-toolbar no-print"><a class="btn btn-ghost" href="#/docs">‹ Back</a><span class="small muted">Input list</span>
      <button class="btn btn-primary" data-act="do-print">Print or save as PDF</button></div>${sheet(c)}`;
  }
  // Opened directly, before Docs has loaded (or with nothing there).
  const waiting = (id) => `<div data-il-wait="${e(id)}"><p><a class="btn btn-ghost" href="#/docs">‹ Back</a></p>
    <div class="empty">${Cloud.state !== 'signed-in' && Cloud.state !== 'loading' ? 'Sign in to see the input list.' : Docs.error ? e(Docs.error) : Docs.loaded ? 'That input list isn\'t there anymore.' : 'Loading the input list…'}</div></div>`;
  function showWaiting() {
    const el = document.querySelector('[data-il-wait]');
    if (el) app.innerHTML = print(el.dataset.ilWait) || waiting(el.dataset.ilWait);
  }

  /* ---------- Events ---------- */
  const app = document.getElementById('app');
  const okToDrop = () => !state.draft || confirm('You have an input list open with changes that aren\'t saved. Discard them?');
  app.addEventListener('input', (ev) => {
    const t = ev.target, d = state.draft;
    if (!t.dataset || !t.dataset.ilF || !d) return;
    if (t.dataset.ilF === 'note') { d.notes = t.value; return; }
    const r = d.rows.find((x) => x.id === t.dataset.id);
    if (r) r[t.dataset.ilF] = t.value;
  });
  app.addEventListener('change', (ev) => {
    const t = ev.target;
    if (!t.matches || !t.matches('[data-il-file]')) return;
    const file = t.files && t.files[0];
    const key = t.closest('[data-il-host]').dataset.ilHost;
    t.value = '';
    if (file && okToDrop()) read(key, () => file);
  });
  app.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-il]');
    if (!b) return;
    const act = b.dataset.il, d = state.draft, key = b.closest('[data-il-host]').dataset.ilHost;
    const i = d ? d.rows.findIndex((r) => r.id === b.dataset.id) : -1;
    let focus = null;
    if (/^(edit|type|read-file)$/.test(act) && !okToDrop()) return;
    if (act === 'show') state.show[key] = !state.show[key];
    else if (act === 'edit') edit(key, parse(content(key)));
    else if (act === 'type') { edit(key, { rows: [], notes: '' }); state.draft.rows = [blank([])]; focus = state.draft.rows[0].id; }
    else if (act === 'read-file') { const x = find(key); if (x) read(key, () => Docs.asFile(x)); return; }
    else if (!d) return;
    else if (act === 'save') { save(); return; }
    else if (act === 'cancel') { state.draft = null; state.reading = null; state.msg = ''; }
    else if (act === 'remove') {
      const x = find(d.key);
      if (!x || !confirm(`Delete this input list for everyone? ${x.file ? 'The uploaded file stays, and the venue link opens that instead.' : x.publicId ? 'Its venue link stops working.' : ''} This can't be undone.`)) return;
      Docs.removeContent(x).then(() => { state.draft = null; U.toast('Deleted'); redraw(true); })
        .catch((err) => { state.msg = Cloud.friendly(err); redraw(true); });
      return;
    } else if (act === 'add') { const r = blank(d.rows); d.rows.push(r); focus = r.id; }
    else if (i >= 0 && act === 'del') d.rows = without(d.rows, i);
    else if (i >= 0 && (act === 'up' || act === 'down')) d.rows = move(d.rows, i, act === 'up' ? -1 : 1);
    redraw(true);
    const el = focus && app.querySelector(`[data-il-f=name][data-id="${focus}"]`);
    if (el) el.focus();
  });
  window.addEventListener('docs', () => redraw());
  window.addEventListener('cloud', (ev) => {
    if (ev.detail.type === 'auth' && Cloud.state !== 'signed-in') { state.draft = null; state.reading = null; state.msg = ''; }
  });

  window.InputList = { tidy, parse, fromAI, move, without, nextCh, host, sheet, print, waiting };
})();
