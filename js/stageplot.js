/* StagePlot: the stage plot drawn in the app, from the Docs page's Stage plot box. It's the `content`
 * of a bandDocs record, like InputList: JSON { items: [{ id, k, t, x, y, r, s }], notes, at, by } on a
 * 1000 x 620 stage seen from above, audience at the bottom. x, y = centre, r = degrees, s = scale.
 *
 * The editor is a layer on <body>, not inside #app, so background redraws can't interrupt a drag.
 * Leaving the page hides it and keeps the draft. Printed at #/stageplot/<docId>. */
(function () {
  const e = U.esc;
  const W = 1000, H = 620, GRID = 10, MAX_ITEMS = 80, MAX = 40000;
  const S = 'stroke="#222" stroke-width="2"';
  const box = (w, h, fill = '#fff', more = '') => `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="4" fill="${fill}" ${S} ${more}/>`;
  const dot = (x, y, r, fill = '#fff') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${S}/>`;
  const line = (d) => `<path d="${d}" fill="none" ${S} stroke-linecap="round"/>`;
  // w, h: the space a piece takes. The audience side is down.
  const KINDS = {
    drums: { name: 'Drums', w: 180, h: 140, draw: () => dot(-62, -44, 26, '#eee') + dot(66, -40, 28, '#eee') + dot(-72, 8, 17, '#eee') + dot(0, 24, 34) + dot(-24, -18, 20) + dot(24, -18, 20) + dot(60, 22, 25) + dot(-42, 34, 18, '#ddd') + dot(0, -54, 13, '#bbb') },
    amp: { name: 'Guitar amp', w: 90, h: 44, draw: () => box(90, 44, '#ddd') + line('M-45 10H45') + dot(-20, -6, 7) + dot(20, -6, 7) },
    bassamp: { name: 'Bass amp', w: 104, h: 56, draw: () => box(104, 56, '#bbb') + line('M-52 16H52') + dot(-26, -6, 12) + dot(26, -6, 12) },
    pedals: { name: 'Pedalboard', w: 100, h: 44, draw: () => box(100, 44, '#ddd') + [-34, -11, 12, 35].map((x) => `<rect x="${x - 9}" y="-14" width="18" height="28" rx="2" fill="#fff" ${S}/>` + dot(x, 6, 3, '#222')).join('') },
    keys: { name: 'Keys', w: 140, h: 42, draw: () => box(140, 42) + line('M-70 -2H70' + Array.from({ length: 13 }, (_, i) => `M${-60 + i * 10} -21V-2`).join('')) },
    mic: { name: 'Mic', w: 36, h: 40, draw: () => line('M0 -2V18M-12 18H12') + dot(0, -8, 10, '#222') },
    monitor: { name: 'Monitor', w: 70, h: 36, draw: () => `<path d="M-35 18L-24 -18H24L35 18Z" fill="#ddd" ${S}/>` + line('M-29 4H29') },
    di: { name: 'DI', w: 40, h: 28, draw: () => box(40, 28, '#222') + '<text class="sp-in" y="6" fill="#fff">DI</text>' },
    power: { name: 'Power', w: 40, h: 32, draw: () => box(40, 32) + '<path d="M4 -12L-9 3H-1L-4 12L9 -3H1Z" fill="#222"/>' },
    laptop: { name: 'Laptop', w: 64, h: 44, draw: () => box(64, 44) + `<rect x="-24" y="-16" width="48" height="22" fill="#ddd" ${S}/>` + line('M-14 14H14') },
    rack: { name: 'Rack', w: 60, h: 56, draw: () => box(60, 56, '#ddd') + line('M-30 -12H30M-30 4H30M-30 18H30') },
    riser: { name: 'Riser', w: 260, h: 190, draw: () => box(260, 190, '#f4f4f4', 'stroke-dasharray="10 6"') },
    person: { name: 'Person', w: 64, h: 44, draw: () => `<ellipse rx="32" ry="15" fill="#ddd" ${S}/>` + dot(0, -2, 13) },
    text: { name: 'Text', w: 90, h: 26, draw: () => '' },
  };
  // draft: { key: doc id | 'new', base, start, items, notes, sel, undo: [], labelled }
  const state = { draft: null, msg: '', show: false, el: null, drag: null, trace: null };
  const str = (x) => (typeof x === 'string' ? x : '');
  const num = (x, d, lo, hi) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);

  /* ---------- Content ---------- */
  function tidy(c) {
    const seen = new Set();
    const items = (Array.isArray(c && c.items) ? c.items : []).filter((o) => o && typeof o === 'object').map((o) => {
      let id = str(o.id);
      if (!id || seen.has(id)) id = U.uid();
      seen.add(id);
      return {
        id, k: Object.prototype.hasOwnProperty.call(KINDS, o.k) ? o.k : 'text', t: str(o.t).trim().slice(0, 40),
        x: num(o.x, W / 2, 0, W), y: num(o.y, H / 2, 0, H), r: ((num(o.r, 0, -1e6, 1e6) % 360) + 360) % 360, s: num(o.s, 1, 0.5, 2.5),
      };
    }).filter((o) => o.k !== 'text' || o.t).slice(0, MAX_ITEMS);
    return { items, notes: str(c && c.notes).trim().slice(0, 600) };
  }
  function parse(content) {
    try {
      const c = JSON.parse(content);
      return Object.assign(tidy(c), { at: Number(c.at) || 0, by: str(c.by) });
    } catch (x) { return { items: [], notes: '', at: 0, by: '' }; }
  }

  /* ---------- Starting layout ---------- */
  const ROLES = [['drums', /drum|percuss/i], ['bass', /bass/i], ['keys', /key|synth|piano|organ/i], ['guitar', /guitar/i],
    ['horns', /sax|trumpet|trombone|horn|violin|fiddle|cello|flute|\bdj\b/i], ['vocals', /voc|sing/i]];
  const CREW = /\b(tm|techs?|manager|merch\w*|driver|foh|engineer|photo\w*|video\w*|sound|lights?|crew|security|roadie)\b/i;
  const ROLE_NAME = { drums: 'Drums', bass: 'Bass', keys: 'Keys', guitar: 'Guitar', vocals: 'Vocals' };
  // "Name - Role" lines (the rider's Band & Crew) to players. Crew and anything unclear is left out.
  function lineup(lines) {
    const full = [];
    lines.forEach((l) => {
      const m = /^(.+?)(?:\s+[-–—]\s+|:\s+)(.+)$/.exec(l);
      if (!m || CREW.test(m[2])) return;
      const role = ROLES.find(([, re]) => re.test(m[2]));
      if (role) full.push({ name: m[1].trim(), role: role[0], sings: /voc|sing/i.test(m[2]), what: m[2].trim() });
    });
    const short = (n) => n.split(/\s+/)[0];
    return full.slice(0, 8).map((p) => Object.assign(p, { name: full.filter((q) => short(q.name) === short(p.name)).length > 1 ? p.name.slice(0, 20) : short(p.name) }));
  }
  function riderLineup() {
    const r = Rider.published();
    if (!r) return [];
    return lineup(Rider.parse(r.content).sections.filter((s) => /band|crew|personnel|members|line-?up/i.test(s.title)).flatMap((s) => Rider.lines(s.text)));
  }
  // Singer in the middle, the rest outwards from there, amps behind them, drums at the back.
  function starter(players) {
    const all = players.length ? players : ['vocals', 'guitar', 'guitar', 'bass', 'drums'].map((role) => ({ name: '', role, sings: role === 'vocals' }));
    const out = [];
    const put = (k, t, x, y) => out.push({ id: U.uid(), k, t, x: Math.round(x / GRID) * GRID, y, r: 0, s: 1 });
    const label = (p) => { const r = ROLE_NAME[p.role] || (p.what || '').slice(0, 16); return p.name ? (r ? `${p.name} (${r})` : p.name) : r; };
    const drummers = all.filter((p) => p.role === 'drums');
    const order = ['vocals', 'guitar', 'bass', 'keys', 'horns'];
    const front = all.filter((p) => p.role !== 'drums').sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
    if (drummers.length) put('riser', '', 500, 120);
    drummers.forEach((p, i) => put('drums', label(p), 500 + i * 240, 110));
    // Each side spreads out to fill its half, so an odd number doesn't leave one side empty.
    const gaps = { '-1': Math.floor(front.length / 2), 1: Math.floor((front.length - 1) / 2) };
    const gap = (n) => (n === 1 ? 260 : Math.min(190, 420 / n));
    const amps = new Set();
    front.forEach((p, i) => {
      const side = i % 2 ? -1 : 1;
      const x = 500 + side * (i ? Math.ceil(i / 2) * gap(gaps[side]) : 0);
      put('person', label(p), x, p.role === 'keys' ? 340 : 370);
      if (p.role === 'keys') put('keys', '', x, 430);
      else if (p.sings || p.role === 'vocals' || p.role === 'horns') put('mic', '', x, 460);
      put('monitor', '', x, 540);
      if (p.role !== 'guitar' && p.role !== 'bass') return;
      let ax = Math.abs(x - 500) < 190 ? 500 + (i ? side : -1) * 190 : x;
      ax = Math.round(ax / GRID) * GRID;
      while (amps.has(ax) && ax > 60 && ax < 940) ax += ax < 500 ? -110 : 110;
      amps.add(ax);
      put(p.role === 'bass' ? 'bassamp' : 'amp', KINDS[p.role === 'bass' ? 'bassamp' : 'amp'].name, ax, 220);
      put('power', '', ax, 160);
    });
    return out;
  }

  /* ---------- Drawing ---------- */
  function wrap(t) {
    const out = [];
    str(t).split(/\s+/).filter(Boolean).forEach((w) => {
      const last = out[out.length - 1];
      if (last && (last + ' ' + w).length <= 14) out[out.length - 1] = last + ' ' + w;
      else out.push(w);
    });
    return out.length > 3 ? out.slice(0, 2).concat(out.slice(2).join(' ')) : out;
  }
  const size = (o) => (o.k === 'text' ? { w: Math.max(40, ...wrap(o.t).map((l) => l.length * 10)), h: Math.max(1, wrap(o.t).length) * 22 } : KINDS[o.k]);
  // Half of the space it takes up once turned.
  function half(o) {
    const { w, h } = size(o), a = o.r * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    return { x: (w * c + h * s) / 2 * o.s, y: (w * s + h * c) / 2 * o.s };
  }
  const byDepth = (items) => items.filter((o) => o.k === 'riser').concat(items.filter((o) => o.k !== 'riser'));
  function piece(o, sel) {
    // A mic with no label of its own says "Mic".
    const ls = wrap(o.t || (o.k === 'mic' ? 'Mic' : '')), hf = half(o), isText = o.k === 'text';
    const tspans = (first) => ls.map((l, i) => `<tspan x="0" dy="${i ? '1.1em' : first}">${e(l)}</tspan>`).join('');
    // Under the piece, or over it at the front edge of the stage.
    const above = o.y + hf.y + ls.length * 19 > H;
    const label = !ls.length ? '' : isText
      ? `<g transform="rotate(${o.r}) scale(${o.s})"><text class="sp-lbl sp-text" y="${6 - (ls.length - 1) * 10}">${tspans(0)}</text></g>`
      : above ? `<text class="sp-lbl" y="${-hf.y - 8 - (ls.length - 1) * 19}">${tspans(0)}</text>` : `<text class="sp-lbl" y="${hf.y + 3}">${tspans('1em')}</text>`;
    return `<g data-sp-id="${e(o.id)}" transform="translate(${o.x} ${o.y})"><g transform="rotate(${o.r}) scale(${o.s})">${KINDS[o.k].draw()}</g>${label}
      ${sel ? `<rect class="sp-sel" x="${-hf.x - 6}" y="${-hf.y - 6}" width="${hf.x * 2 + 12}" height="${hf.y * 2 + 12}" rx="6"/>` : ''}</g>`;
  }
  function inner(items, sel, trace) {
    return `<rect x="0" y="0" width="${W}" height="${H}" fill="#fff" ${S}/>
      ${trace ? `<image href="${e(trace)}" x="0" y="0" width="${W}" height="${H}" opacity=".3"/>` : ''}
      ${byDepth(items).map((o) => piece(o, o.id === sel)).join('')}
      <text class="sp-side" x="0" y="${H + 30}" text-anchor="start">Stage right</text><text class="sp-side" x="${W / 2}" y="${H + 30}" text-anchor="middle">Audience</text><text class="sp-side" x="${W}" y="${H + 30}" text-anchor="end">Stage left</text>`;
  }
  const VIEW = `viewBox="-6 -6 ${W + 12} ${H + 50}"`;
  const svg = (items) => `<svg class="sp-svg" ${VIEW} role="img" aria-label="Stage plot: ${e(items.filter((o) => o.t).map((o) => o.t).join(', '))}">${inner(items)}</svg>`;

  // The piece at a point: the top one there, else the nearest within reach. A riser only if nothing else.
  function hit(items, x, y, reach) {
    const far = (o) => {
      const { w, h } = size(o), a = -o.r * Math.PI / 180, dx = x - o.x, dy = y - o.y;
      const lx = (dx * Math.cos(a) - dy * Math.sin(a)) / o.s, ly = (dx * Math.sin(a) + dy * Math.cos(a)) / o.s;
      return Math.hypot(Math.max(0, Math.abs(lx) - w / 2), Math.max(0, Math.abs(ly) - h / 2)) * o.s;
    };
    const pick = (list) => list.reduce((best, o) => { const d = far(o); return d <= reach && (!best || d <= best.d) ? { d, id: o.id } : best; }, null);
    const got = pick(items.filter((o) => o.k !== 'riser')) || pick(items.filter((o) => o.k === 'riser'));
    return got ? got.id : null;
  }

  /* ---------- Records (kept by Docs) ---------- */
  const plots = () => Docs.list.filter((d) => d.kind === 'stageplot');
  // 'new' is the box before there's a record. If someone makes one meanwhile, it means that one.
  const find = (key) => (key === 'new' ? Docs.first('stageplot') : plots().find((d) => d.id === key)) || null;
  const content = (key) => { const d = find(key); return (d && d.content) || ''; };
  const keyOf = (key) => { const d = find(key); return d ? d.id : 'new'; };

  /* ---------- Editor ---------- */
  const snap = (d) => JSON.stringify([d.items, d.notes]);
  const dirty = () => !!state.draft && snap(state.draft) !== state.draft.start;
  const chosen = () => state.draft && state.draft.items.find((o) => o.id === state.draft.sel);
  function open(key, c, isNew) {
    state.msg = '';
    state.draft = { key, base: content(key), items: c.items.map((o) => Object.assign({}, o)), notes: c.notes || '', sel: null, undo: [], labelled: null };
    state.draft.start = isNew ? '' : snap(state.draft);
    show();
  }
  const tool = (act, label, aria, cls = '') => `<button class="btn btn-sm ${cls}" data-sp="${act}" ${aria ? `aria-label="${aria}"` : ''}>${label}</button>`;
  function show() {
    hide();
    const d = state.draft, f = find(d.key);
    const el = state.el = document.createElement('div');
    el.className = 'sp-full';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Stage plot editor');
    el.innerHTML = `<div class="sp-bar">${tool('cancel', 'Cancel', '', 'btn-ghost')}<h2>Stage plot</h2>${tool('undo', 'Undo')}${tool('save', 'Save', '', 'btn-primary')}</div>
      <p class="small warn sp-msg" role="alert" hidden></p>
      <div class="sp-add">${Object.entries(KINDS).map(([k, v]) => `<button class="btn btn-sm" data-sp-add="${k}">+ ${v.name}</button>`).join('')}</div>
      <svg class="sp-svg sp-stage" ${VIEW} tabindex="0" role="application" aria-label="Stage. Enter picks the next piece, arrows move it, Delete removes it."></svg>
      <div class="sp-tools">
        <input data-sp-f="label" maxlength="40" aria-label="Label" placeholder="Tap a piece to change it">
        ${tool('turn', 'Turn')}${tool('smaller', '−', 'Smaller')}${tool('bigger', '+', 'Bigger')}${tool('left', '←', 'Move left')}${tool('right', '→', 'Move right')}${tool('up', '↑', 'Move up')}${tool('down', '↓', 'Move down')}${tool('copy', 'Copy')}${tool('remove', 'Remove', '', 'btn-danger')}
      </div>
      <label class="fld"><span>Notes under the plot</span><textarea data-sp-f="notes" rows="2" maxlength="600" placeholder="What you carry yourselves, monitor mixes, power">${e(d.notes)}</textarea></label>
      <div class="btn-row">${f && f.file && !f.file.enc ? tool('trace', 'Trace my uploaded file', '', 'btn-ghost') : ''}${tool('clear', 'Clear the stage', '', 'btn-ghost')}${d.base ? tool('delete', 'Delete this plot', '', 'btn-danger') : ''}</div>`;
    document.body.appendChild(el);
    document.body.classList.add('modal-open');
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    el.addEventListener('keydown', onKey);
    const s = el.querySelector('.sp-stage');
    s.addEventListener('pointerdown', onDown);
    s.addEventListener('pointermove', onMove);
    ['pointerup', 'pointercancel'].forEach((t) => s.addEventListener(t, onUp));
    draw();
  }
  function hide() {
    if (state.el) { state.el.remove(); document.body.classList.remove('modal-open'); }
    if (state.trace) URL.revokeObjectURL(state.trace);
    state.el = null; state.drag = null; state.trace = null;
  }
  function draw() {
    const d = state.draft, el = state.el;
    if (!d || !el) return;
    el.querySelector('.sp-stage').innerHTML = inner(d.items, d.sel, state.trace);
    const o = chosen(), input = el.querySelector('[data-sp-f=label]');
    if (document.activeElement !== input || !o || o.t.trim() !== input.value.trim()) input.value = o ? o.t : '';
    input.disabled = !o;
    input.placeholder = o ? `Label for this ${KINDS[o.k].name.toLowerCase().replace(/^di$/, 'DI')} (optional)` : 'Tap a piece to change it';
    el.querySelectorAll('.sp-tools [data-sp]').forEach((b) => { b.disabled = !o; });
    el.querySelector('[data-sp=undo]').disabled = !d.undo.length;
    const t = el.querySelector('[data-sp=trace]');
    if (t) t.textContent = state.trace ? 'Hide my uploaded file' : 'Trace my uploaded file';
    const m = el.querySelector('.sp-msg');
    m.textContent = state.msg; m.hidden = !state.msg;
  }
  function remember() {
    const d = state.draft;
    d.undo.push(JSON.stringify(d.items));
    if (d.undo.length > 60) d.undo.shift();
    d.labelled = null;
  }
  const place = (o, x, y) => { o.x = num(Math.round(x / GRID) * GRID, o.x, 0, W); o.y = num(Math.round(y / GRID) * GRID, o.y, 0, H); };
  // Next to, not on top of, a piece that's already there.
  function drop(o) {
    const d = state.draft;
    if (d.items.length >= MAX_ITEMS) { U.toast(`That's the most pieces a plot can have (${MAX_ITEMS}).`); return; }
    for (let i = 0; i < 20 && d.items.some((x) => x.k !== 'riser' && Math.abs(x.x - o.x) < 70 && Math.abs(x.y - o.y) < 40); i++) place(o, (o.x + 80) % W, o.x + 80 >= W ? (o.y + 60) % H : o.y);
    remember();
    d.items.push(o);
    d.sel = o.id;
  }
  function remove() {
    const d = state.draft;
    if (!chosen()) return;
    remember();
    d.items = d.items.filter((o) => o.id !== d.sel);
    d.sel = null;
  }
  function undo() {
    const d = state.draft;
    if (d.undo.length) d.items = JSON.parse(d.undo.pop());
    d.labelled = null;
  }

  // Pointer to stage units. Fingers get more reach than a mouse.
  function point(ev) {
    const m = ev.currentTarget.getScreenCTM();
    return { x: (ev.clientX - m.e) / m.a, y: (ev.clientY - m.f) / m.d, reach: (ev.pointerType === 'mouse' ? 4 : 22) / m.a };
  }
  function onDown(ev) {
    if (state.drag || ev.button > 0) return;
    const d = state.draft, p = point(ev);
    // The chosen piece keeps the finger when it's in reach, so small neighbours don't steal it.
    const cur = chosen();
    d.sel = cur && hit([cur], p.x, p.y, p.reach) ? cur.id : hit(byDepth(d.items), p.x, p.y, p.reach);
    d.labelled = null;
    const o = chosen();
    if (o) {
      state.drag = { pid: ev.pointerId, dx: o.x - p.x, dy: o.y - p.y, moved: false };
      ev.currentTarget.setPointerCapture(ev.pointerId);
    }
    if (document.activeElement && document.activeElement.matches('input, textarea')) document.activeElement.blur();
    draw();
  }
  function onMove(ev) {
    const g = state.drag, o = chosen();
    if (!g || g.pid !== ev.pointerId || !o) return;
    const p = point(ev), x = o.x, y = o.y;
    const before = g.moved ? null : JSON.stringify(state.draft.items);
    place(o, p.x + g.dx, p.y + g.dy);
    if (o.x === x && o.y === y) return;
    if (!g.moved) { g.moved = true; state.draft.undo.push(before); }
    const el = [...ev.currentTarget.querySelectorAll('[data-sp-id]')].find((n) => n.dataset.spId === o.id);
    if (el) el.setAttribute('transform', `translate(${o.x} ${o.y})`);
  }
  function onUp(ev) {
    if (!state.drag || state.drag.pid !== ev.pointerId) return;
    state.drag = null;
    draw();
  }

  function onInput(ev) {
    const d = state.draft, f = ev.target.dataset.spF, o = chosen();
    if (f === 'notes') d.notes = ev.target.value;
    else if (f === 'label' && o) {
      if (d.labelled !== o.id) { remember(); d.labelled = o.id; }
      o.t = ev.target.value;
      draw();
    }
  }
  const STEP = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  function nudge(dir) {
    const o = chosen();
    if (!o) return;
    remember();
    place(o, o.x + STEP[dir][0] * GRID, o.y + STEP[dir][1] * GRID);
  }
  function onKey(ev) {
    if (ev.target.matches('input, textarea, button')) return;
    const d = state.draft, k = ev.key;
    if ((ev.metaKey || ev.ctrlKey) && k.toLowerCase() === 'z') undo();
    else if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    else if (/^Arrow/.test(k)) nudge(k.slice(5).toLowerCase());
    else if (k === 'Delete' || k === 'Backspace') remove();
    else if (k === 'Enter' && d.items.length) d.sel = d.items[(d.items.findIndex((o) => o.id === d.sel) + 1) % d.items.length].id;
    else return;
    ev.preventDefault();
    draw();
  }
  function onClick(ev) {
    const add = ev.target.closest('[data-sp-add]'), b = ev.target.closest('[data-sp]'), o = chosen();
    if (add) drop({ id: U.uid(), k: add.dataset.spAdd, t: ['riser', 'mic', 'monitor', 'di', 'power'].includes(add.dataset.spAdd) ? '' : KINDS[add.dataset.spAdd].name, x: 500, y: 310, r: 0, s: 1 });
    else if (!b) return;
    else {
      const act = b.dataset.sp;
      if (act === 'save') { save(); return; }
      if (act === 'cancel') { if (!dirty() || confirm('Discard your changes to the stage plot?')) close(); return; }
      if (act === 'delete') { removePlot(); return; }
      if (act === 'trace') { trace(); return; }
      if (act === 'undo') undo();
      else if (act === 'clear') { if (state.draft.items.length) { remember(); state.draft.items = []; state.draft.sel = null; } }
      else if (!o) return;
      else if (STEP[act]) nudge(act);
      else if (act === 'remove') remove();
      else if (act === 'copy') { const c = Object.assign({}, o, { id: U.uid() }); drop(c); }
      else {
        remember();
        if (act === 'turn') o.r = (o.r + 45) % 360;
        else o.s = Math.round(num(o.s + (act === 'bigger' ? 0.1 : -0.1), 1, 0.5, 2.5) * 10) / 10;
      }
    }
    draw();
  }
  function close() {
    state.draft = null; state.msg = '';
    hide();
    redraw();
  }

  // The uploaded file, faint, behind the stage. Only ever on this screen, never saved.
  async function trace() {
    if (state.trace) { URL.revokeObjectURL(state.trace); state.trace = null; draw(); return; }
    const d = state.draft, el = state.el, b = el.querySelector('[data-sp=trace]');
    b.disabled = true; b.textContent = 'Opening your file…';
    let url = null;
    try {
      const file = await Docs.asFile(find(d.key));
      url = URL.createObjectURL(file.type === 'application/pdf' ? await firstPage(file) : file);
      const img = new Image(); img.src = url; await img.decode();   // some phone photos don't open in every browser
    } catch (x) {
      console.warn('trace', x);
      if (url) URL.revokeObjectURL(url);
      url = null;
      U.toast("Couldn't show that file here.");
    }
    if (state.el !== el) { if (url) URL.revokeObjectURL(url); return; }
    state.trace = url;
    b.disabled = false;
    draw();
  }
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/';
  async function firstPage(file) {
    const lib = await import(PDFJS + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
    const pdf = await lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    try {
      const page = await pdf.getPage(1), v1 = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1400 / Math.max(v1.width, v1.height) });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width; canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      return await new Promise((ok, no) => canvas.toBlob((x) => (x ? ok(x) : no(new Error('empty page'))), 'image/png'));
    } finally { pdf.destroy(); }
  }

  function save() {
    const d = state.draft;
    const c = tidy(d);
    if (!c.items.length) { state.msg = 'Put at least one piece on the stage first.'; return draw(); }
    const now = content(d.key);
    const data = JSON.stringify(Object.assign(c, { at: Math.max(Date.now(), parse(now).at + 1), by: Docs.myName() }));
    if (data.length > MAX) { state.msg = "That's too big to save. Remove a few pieces."; return draw(); }
    if (now !== d.base && !confirm('Someone else changed the stage plot while you were editing. Replace their version with yours?')) return undefined;
    // Not awaited: with no signal it's answered later, and the new version already shows.
    Docs.saveContent(find(d.key), 'stageplot', data).catch((x) => {
      if (!state.draft) { state.draft = Object.assign(d, { base: content(d.key), start: '' }); state.msg = Cloud.friendly(x); redraw(); }   // give the work back
      U.toast("The stage plot wasn't saved");
    });
    U.toast('Stage plot saved');
    return close();
  }
  function removePlot() {
    const x = find(state.draft.key);
    if (!x || !confirm(`Delete this stage plot for everyone? ${x.file ? 'The uploaded file stays, and the venue link opens that instead.' : x.publicId ? 'Its venue link stops working.' : ''} This can't be undone.`)) return;
    Docs.removeContent(x).then(() => { U.toast('Deleted'); close(); }).catch((err) => { state.msg = Cloud.friendly(err); draw(); });
  }

  /* ---------- The box on Docs ---------- */
  const btn = (act, label, cls = '', more = '') => `<button class="btn btn-sm ${cls}" data-sp="${act}" ${more}>${label}</button>`;
  function body(key) {
    if (state.draft && keyOf(state.draft.key) === key) {
      return `<div class="small">You have changes that aren't saved.</div>${state.msg ? `<p class="small warn" role="alert">${e(state.msg)}</p>` : ''}
        <div class="btn-row">${btn('resume', 'Continue editing', 'btn-primary')}${btn('discard', 'Discard', 'btn-ghost')}</div>`;
    }
    const c = parse(content(key));
    if (c.items.length) {
      return `<div class="small muted">${Docs.updated(c)}</div>
        <div class="btn-row">${btn('edit', 'Edit', 'btn-primary')}<a class="btn btn-sm" href="#/stageplot/${e(key)}">Print or save as PDF</a>${btn('show', state.show ? 'Hide stage plot ▴' : 'Show stage plot ▾', 'btn-ghost', `aria-expanded="${state.show}"`)}</div>
        <div class="sp-prev" ${state.show ? '' : 'hidden'}>${svg(c.items)}${c.notes ? `<p class="il-foot small">${e(c.notes)}</p>` : ''}</div>`;
    }
    return `<div class="small muted">Draw one here by dragging pieces around, or upload a finished file.</div>
      <div class="btn-row">${btn('start', riderLineup().length ? 'Start with your lineup' : 'Start with a typical band', 'btn-primary')}${btn('empty', 'Start empty')}</div>`;
  }
  const host = (key) => `<div data-sp-host="${e(key)}">${body(key)}</div>`;
  function redraw() {
    showWaiting();
    document.querySelectorAll('[data-sp-host]').forEach((el) => {
      const html = body(el.dataset.spHost);
      if (el.spHTML !== html) { el.innerHTML = html; el.spHTML = html; }
    });
  }

  // The finished page, for printing (#/stageplot/<docId>) and for venues (Docs' public page).
  const sheet = (c) => `<div class="sheets"><div class="rd-sheet sp-sheet">
      <div class="sp-head"><img src="assets/logo-rider.png" alt="${e(Store.settings().bandName || 'Rematch')}" class="rd-logo"><h2>Stage plot</h2></div>
      ${svg(c.items)}${c.notes ? `<p class="il-foot">${e(c.notes)}</p>` : ''}
    </div></div>`;
  function print(id) {
    const c = parse(content(id));
    if (!c.items.length) return '';
    return `<div class="print-toolbar no-print"><a class="btn btn-ghost" href="#/docs">‹ Back</a><span class="small muted">Stage plot</span>
      <button class="btn btn-primary" data-act="do-print">Print or save as PDF</button></div>${sheet(c)}`;
  }
  // Opened directly, before Docs has loaded (or with nothing there).
  const waiting = (id) => `<div data-sp-wait="${e(id)}"><p><a class="btn btn-ghost" href="#/docs">‹ Back</a></p>
    <div class="empty">${Cloud.state !== 'signed-in' && Cloud.state !== 'loading' ? 'Sign in to see the stage plot.' : Docs.error ? e(Docs.error) : Docs.loaded ? 'That stage plot isn\'t there anymore.' : 'Loading the stage plot…'}</div></div>`;
  function showWaiting() {
    const el = document.querySelector('[data-sp-wait]');
    if (el) app.innerHTML = print(el.dataset.spWait) || waiting(el.dataset.spWait);
  }

  const app = document.getElementById('app');
  app.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-sp]');
    if (!b) return;
    const act = b.dataset.sp, key = b.closest('[data-sp-host]').dataset.spHost;
    if (act === 'show') { state.show = !state.show; redraw(); }
    else if (act === 'resume') show();
    else if (act === 'discard') { if (confirm('Discard your changes to the stage plot?')) close(); }
    else if (act === 'edit') open(key, parse(content(key)));
    else if (act === 'start') open(key, { items: starter(riderLineup()) }, true);
    else if (act === 'empty') open(key, { items: [] });
  });
  window.addEventListener('docs', redraw);
  window.addEventListener('rider', redraw);
  window.addEventListener('cloud', (ev) => {
    if (ev.detail.type === 'auth' && Cloud.state !== 'signed-in' && state.draft) close();
  });

  window.StagePlot = {firstPage, 
    tidy, parse, lineup, starter, wrap, hit, svg, host, sheet, print, waiting, hide,
    get draft() { return state.draft; },
  };
})();
