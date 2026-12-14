/* Memories: photos, blurbs, bits and notes from a tour (#/memories, and a box on each day page).
 *   tours/{id}/memories/{memId}  { uid, name, kind, date, text, photos: [{ id, w, h, t }], at, updatedAt }
 *                                t = small square JPEG data URL for the grid
 *   tours/{id}/photos/{photoId}  { uid, data: Bytes }  the photo, shrunk on this device (which also drops its location)
 * Only people on the tour can read them, plus its viewers while "Memories" is ticked for them
 * (Live.memories, from opts in tourViews; the rules check it too). Never in share links, prints or backups.
 * They hang on the date, not the day, so deleting a date never deletes memories. */
(function () {
  const e = U.esc;
  const KINDS = [['blurb', 'Blurb'], ['bit', 'Bit'], ['note', 'Note']];
  const FILTERS = [['', 'All'], ['photo', 'Photos'], ['blurb', 'Blurbs'], ['bit', 'Bits'], ['note', 'Notes']];
  // photos: per tour. Everything in the app shares the free plan's 1 GiB, so this keeps tours and docs safe.
  const limits = { photos: 300, perPost: 10, text: 2000 };
  const SIDE = 1600, THUMB = 320, BYTES = 600000, PAGE = 30;
  const OK_THUMB = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
  const state = { tour: null, uid: null, unsub: null, posts: [], loaded: false, error: null, filter: '', shown: PAGE };
  // What's typed but not posted: 'new' (the tab), 'day' (a day's box), 'edit' (a post of mine).
  const drafts = {}, byDate = new Map();   // byDate: every day's box, so moving between days loses nothing
  const setDraft = (key, d) => { drafts[key] = d; if (key === 'day') byDate.set(d.date, d); };
  const forget = () => { Object.keys(drafts).forEach((k) => delete drafts[k]); byDate.clear(); };
  const full = { el: null, list: [], i: 0, urls: new Map(), x: null, back: null };
  const fs = () => Cloud.f.fs;
  const col = (tour, name) => fs().collection(Cloud.f.db, 'tours', tour, name);
  const ref = (tour, name, id) => fs().doc(Cloud.f.db, 'tours', tour, name, id);
  const signedIn = () => !!(window.Cloud && Cloud.state === 'signed-in' && Cloud.f);
  // The open tour's id, if its memories are mine to see: one I can edit, or one I'm viewing that lets viewers in.
  function here() {
    if (!signedIn()) return null;
    if (Live.viewing) return Live.kind === 'view' && Live.memories && Store.isShared() ? Live.viewing : null;
    return Store.tour().cloud ? Store.tour().id : null;
  }
  const usable = () => !!here();
  const newId = () => fs().doc(col(state.tour, 'memories')).id;

  /* ---------- Following the open tour ---------- */
  function start() {
    if (!usable()) return stop();
    const tour = here(), uid = Cloud.user.uid;
    if (state.unsub && state.tour === tour && state.uid === uid) return;
    const moved = state.tour !== tour || state.uid !== uid;
    stop();
    if (moved) forget();
    Object.assign(state, { tour, uid });
    const mine = state.unsub = fs().onSnapshot(col(tour, 'memories'), { includeMetadataChanges: true }, (snap) => {
      state.posts = snap.docs.map((d) => Object.assign(clean(d.data()), { id: d.id, waiting: d.metadata.hasPendingWrites }))
        .sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1));
      state.loaded = state.loaded || !snap.metadata.fromCache || !!snap.size || !navigator.onLine;
      state.error = null;
      paint();
    }, (err) => {
      if (state.unsub !== mine) return;
      Object.assign(state, { posts: [], error: Cloud.friendly(err), unsub: null, loaded: true });
      paint();
    });
  }
  function stop() {
    if (state.unsub) state.unsub();
    Object.assign(state, { tour: null, uid: null, unsub: null, posts: [], loaded: false, error: null, filter: '', shown: PAGE });
    closeFull();
  }
  // Called on every page change: let go as soon as they're not mine to see.
  function tidy() { if (state.tour && !usable()) { stop(); closeEdit(); } }
  function clean(d) {
    const str = (x) => (typeof x === 'string' ? x : '');
    return {
      uid: str(d.uid), name: str(d.name), text: str(d.text), date: /^\d{4}-\d\d-\d\d$/.test(d.date) ? d.date : U.today(), at: Number(d.at) || 0,
      kind: KINDS.some(([k]) => k === d.kind) ? d.kind : 'blurb',
      photos: (Array.isArray(d.photos) ? d.photos : []).filter((p) => p && typeof p.id === 'string' && p.id && OK_THUMB.test(p.t)).map((p) => ({ id: p.id, w: Number(p.w) || 1, h: Number(p.h) || 1, t: p.t })),
    };
  }

  /* ---------- Photos ---------- */
  const blobOf = (c, q) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('empty'))), 'image/jpeg', q));
  function canvas(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    draw(g);
    return c;
  }
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const W = img.naturalWidth, H = img.naturalHeight;
      let out = null, c = null;
      for (const side of [SIDE, 1200, 900]) {
        const k = Math.min(1, side / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
        c = canvas(w, h, (g) => g.drawImage(img, 0, 0, w, h));
        for (const q of [0.82, 0.7, 0.55]) { out = await blobOf(c, q); if (out.size <= BYTES) break; }
        if (out.size <= BYTES) break;
      }
      if (out.size > BYTES) throw new Error('too big');
      const s = Math.min(c.width, c.height);
      const sq = canvas(THUMB, THUMB, (g) => g.drawImage(c, (c.width - s) / 2, (c.height - s) / 2, s, s, 0, 0, THUMB, THUMB));
      let t = '';
      for (const q of [0.7, 0.5, 0.3, 0.1]) { t = sq.toDataURL('image/jpeg', q); if (t.length <= 24000) break; }
      return { w: c.width, h: c.height, t, bytes: new Uint8Array(await out.arrayBuffer()) };
    } finally { URL.revokeObjectURL(url); }
  }
  async function addPhotos(key, files) {
    const d = drafts[key];
    if (!d || d.busy) return;
    const used = state.posts.reduce((n, p) => n + (p.id === d.id ? 0 : p.photos.length), 0) + d.photos.length;
    const room = Math.max(0, limits.photos - used), spot = Math.max(0, limits.perPost - d.photos.length);
    const take = files.slice(0, Math.min(room, spot));
    const msgs = [];
    if (take.length < files.length) {
      msgs.push(room <= spot ? (room ? `This tour has room for ${room} more photo${room === 1 ? '' : 's'}, so some were left out.` : `This tour is at its limit of ${limits.photos} photos. Delete some to add more.`)
        : `One post holds ${limits.perPost} photos. Put the rest in another post.`);
    }
    d.busy = true; d.msg = take.length > 1 ? `Getting ${take.length} photos ready…` : take.length ? 'Getting your photo ready…' : ''; paintForm(key);
    let failed = 0;
    for (const f of take) {   // one at a time: phones run out of memory on several big photos at once
      try { d.photos.push(Object.assign({ id: newId() }, await shrink(f))); } catch (x) { console.warn('photo', x); failed++; }
      if (drafts[key] === d) paintForm(key);
    }
    if (failed) msgs.push(`Couldn't open ${failed === 1 ? 'one of those' : `${failed} of those`}. Try a JPG or PNG.`);
    d.busy = false; d.msg = msgs.join(' ');
    if (drafts[key] === d) paintForm(key);
  }

  /* ---------- Writing ---------- */
  // Nothing is awaited: with no signal Firestore keeps the writes, in order, and sends them later.
  function post(key) {
    const d = drafts[key];
    if (!d || d.busy || !usable()) return;
    if (!state.unsub) { d.msg = state.error || 'Memories aren\'t connected. Reload the page and try again.'; paintForm(key); return; }
    const text = d.text.trim();
    if (!text && !d.photos.length) { d.msg = 'Write something or add a photo first.'; paintForm(key); return; }
    const tour = state.tour, old = d.id ? state.posts.find((p) => p.id === d.id) : null;
    if (d.id && !old) { d.msg = 'This post was deleted.'; paintForm(key); return; }
    const photos = d.photos.map(({ id, w, h, t }) => ({ id, w, h, t }));
    const writes = d.photos.filter((p) => p.bytes).map((p) => fs().setDoc(ref(tour, 'photos', p.id), { uid: state.uid, data: fs().Bytes.fromUint8Array(p.bytes) }));
    const body = { kind: d.kind, date: d.date, text, photos, updatedAt: fs().serverTimestamp() };
    if (old) {
      writes.push(fs().updateDoc(ref(tour, 'memories', old.id), body));
      old.photos.filter((p) => !photos.some((x) => x.id === p.id)).forEach((p) => writes.push(fs().deleteDoc(ref(tour, 'photos', p.id))));
    } else {
      writes.push(fs().setDoc(ref(tour, 'memories', newId()), Object.assign(body, { uid: state.uid, name: String(Cloud.user.name || '').slice(0, 100), at: Date.now() })));
    }
    Promise.all(writes).catch((x) => {
      console.warn('memory', x);
      U.toast("That memory wasn't saved");
      const now = key === 'day' ? byDate.get(d.date) : drafts[key];
      if (state.tour !== tour || key === 'edit' || (now && (now.text || now.photos.length))) return;
      d.msg = Cloud.friendly(x);   // give it back
      if (key === 'day' && drafts.day !== now) { byDate.set(d.date, d); return; }
      setDraft(key, d);
      paintForm(key);
    });
    if (key === 'edit') { closeEdit(); return; }
    setDraft(key, blank(key === 'day' ? d.date : null));
    if (key === 'new') { state.filter = ''; paintFilters(); }
    paintForm(key);
    paint();
  }
  function remove(p) {
    if (!confirm(`Delete this ${p.photos.length ? 'post and its photos' : 'post'} for everyone? This can't be undone.`)) return;
    const tour = state.tour;
    Promise.all([fs().deleteDoc(ref(tour, 'memories', p.id)), ...p.photos.map((x) => fs().deleteDoc(ref(tour, 'photos', x.id)))])
      .catch((x) => U.toast(Cloud.friendly(x)));
  }
  // Before the tour itself goes (Cloud.deleteTourCloud): the rules look up who's on it.
  async function removeAll(tour) {
    const snap = await fs().getDocs(col(tour, 'memories'));
    for (const m of snap.docs) {
      await Promise.all(clean(m.data()).photos.map((p) => fs().deleteDoc(ref(tour, 'photos', p.id))));
      await fs().deleteDoc(m.ref);
    }
  }

  /* ---------- The form ---------- */
  // After midnight it's still last night's show.
  function tonight() {
    const t = U.today(), y = U.addDays(t, -1);
    return new Date().getHours() < 6 && Store.days().some((d) => d.date === y) ? y : t;
  }
  const blank = (date) => ({ id: null, text: '', kind: 'blurb', date: date || tonight(), photos: [], msg: '', busy: false });
  const place = (date) => Store.days().filter((d) => d.date === date).map((d) => d.city || d.venue.name).filter(Boolean).join(', ');
  function dates(pick) {
    const all = [...new Set([tonight(), U.today(), pick, ...Store.days().map((d) => d.date)])].sort().reverse();
    return all.map((x) => `<option value="${e(x)}" ${x === pick ? 'selected' : ''}>${x === U.today() ? 'Today' : e(U.fmtDate(x, { month: 'short', day: 'numeric' }))}${place(x) ? `, ${e(place(x))}` : ''}</option>`).join('');
  }
  const extras = (d) => `${d.photos.length ? `<div class="mem-pick">${d.photos.map((p, i) => `<div><img src="${e(p.t)}" alt="Photo ${i + 1}"><button class="x" type="button" data-mem="unpick" data-i="${i}" aria-label="Take out photo ${i + 1}" ${d.busy ? 'disabled' : ''}>×</button></div>`).join('')}</div>` : ''}
    <div class="small mem-msg" role="status">${e(d.msg)}</div>`;
  function form(key) {
    const d = drafts[key];
    return `<div class="mem-form" data-mem-form="${key}">
      <textarea data-mem-f="text" rows="${key === 'edit' ? 4 : 2}" maxlength="${limits.text}" aria-label="What happened" placeholder="What happened?">${e(d.text)}</textarea>
      <div data-mem-extras>${extras(d)}</div>
      <div class="mem-bar"><label class="btn btn-sm">Add photos<input type="file" accept="image/*" multiple data-mem-f="files" data-mem-key="${key}" hidden></label>
        <select data-mem-f="kind" aria-label="Kind">${KINDS.map(([k, l]) => `<option value="${k}" ${d.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${key === 'day' ? '' : `<select data-mem-f="date" aria-label="Day">${dates(d.date)}</select>`}
        <button class="btn btn-sm btn-primary" type="button" data-mem="post" ${d.busy ? 'disabled' : ''}>${key === 'edit' ? 'Save' : 'Post'}</button></div></div>`;
  }
  // Leaves the text box alone, except after posting, so typing is never interrupted.
  function paintForm(key) {
    const d = drafts[key];
    document.querySelectorAll(`[data-mem-form="${key}"]`).forEach((el) => {
      el.querySelector('[data-mem-extras]').innerHTML = extras(d);
      el.querySelector('[data-mem=post]').disabled = d.busy;
      const t = el.querySelector('textarea');
      if (t.value !== d.text) t.value = d.text;
      ['kind', 'date'].forEach((f) => { const s = el.querySelector(`[data-mem-f=${f}]`); if (s) s.value = d[f]; });
    });
  }

  let editor = null;
  function openEdit(p) {
    closeEdit();
    drafts.edit = { id: p.id, text: p.text, kind: p.kind, date: p.date, photos: p.photos.map((x) => Object.assign({}, x)), msg: '', busy: false };
    editor = document.createElement('div');
    editor.className = 'modal';
    editor.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-label="Edit memory"><div class="modal-h"><h2>Edit memory</h2><button class="x-close" data-mem="cancel-edit" aria-label="Close">×</button></div>${form('edit')}</div>`;
    document.body.appendChild(editor);
    document.body.classList.add('modal-open');
    listen(editor);
    editor.querySelector('textarea').focus();
  }
  function closeEdit() {
    if (!editor) return;
    editor.remove(); editor = null;
    delete drafts.edit;
    document.body.classList.remove('modal-open');
  }

  /* ---------- The feed ---------- */
  // Web addresses become links; everything else stays text.
  const words = (t) => t.split(/(https?:\/\/[^\s<>"']*[^\s<>"'.,!?;:)])/g).map((x, i) => (i % 2 ? `<a href="${e(x)}" target="_blank" rel="noopener noreferrer">${e(x)}</a>` : e(x))).join('');
  function when(p) {
    const d = new Date(p.at), day = U.ymd(d), late = d.getHours() < 6 && day === U.addDays(p.date, 1);
    return day === p.date || late ? U.fmtTime(`${U.pad(d.getHours())}:${U.pad(d.getMinutes())}`) : `Added ${U.fmtDate(day, { month: 'short', day: 'numeric' })}`;
  }
  function postHTML(p) {
    const t = Store.tour(), m = (t.members || {})[p.uid];
    const who = (m && m.name) || p.name || 'Someone', mine = p.uid === state.uid;
    return `<article class="mem-post" data-id="${e(p.id)}">
      ${p.photos.length ? `<div class="mem-grid">${p.photos.map((x, i) => `<button type="button" data-mem="open" data-i="${i}" aria-label="Open photo ${i + 1} from ${e(who)}"><img src="${e(x.t)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
      ${p.text ? `<div class="mem-text"><span class="tag">${KINDS.find(([k]) => k === p.kind)[1]}</span> ${words(p.text)}</div>` : ''}
      <div class="mem-by">${Profiles.avatar(p.uid, who, 'avatar-nav')}<span>${e(who)}, ${e(when(p))}${p.waiting ? ' · Waiting to upload' : ''}</span>
        <span class="mem-acts">${mine ? '<button class="btn btn-sm btn-ghost" data-mem="edit">Edit</button>' : ''}${mine || t.ownerUid === state.uid || Cloud.isAdmin() ? '<button class="btn btn-sm btn-ghost" data-mem="del">Delete</button>' : ''}</span></div></article>`;
  }
  const matching = (date) => state.posts.filter((p) => (date ? p.date === date : !state.filter || (state.filter === 'photo' ? p.photos.length : p.text && p.kind === state.filter)));
  function feed(date) {
    if (state.error) return `<div class="empty">${e(state.error)}</div>`;
    if (!state.loaded) return '<div class="small muted">Loading memories…</div>';
    const list = matching(date);
    if (date) return list.map(postHTML).join('');
    if (!list.length) return `<div class="empty">${state.posts.length ? 'Nothing here yet.' : 'No memories yet. Post the first one above.'}</div>`;
    let last = '';
    const more = list.length - state.shown;
    return list.slice(0, state.shown).map((p) => {
      const head = p.date === last ? '' : `<h2 class="mem-day">${e(U.fmtDate(p.date, { weekday: 'short', month: 'long', day: 'numeric' }))}${place(p.date) ? `, ${e(place(p.date))}` : ''}</h2>`;
      last = p.date;
      return head + postHTML(p);
    }).join('') + (more > 0 ? `<button class="btn" data-mem="more">Show ${Math.min(more, PAGE)} more</button>` : '');
  }
  const filters = () => FILTERS.map(([k, l]) => `<button type="button" class="btn btn-sm ${state.filter === k ? 'mem-on' : 'btn-ghost'}" data-mem="filter" data-f="${k}" aria-pressed="${state.filter === k}">${l}</button>`).join('');
  const paintFilters = () => { const el = document.querySelector('[data-mem-filters]'); if (el) el.innerHTML = filters(); };
  function paint() {
    document.querySelectorAll('[data-mem-feed]').forEach((el) => {
      const html = feed(el.dataset.memFeed);
      if (el.memHTML !== html) { el.innerHTML = html; el.memHTML = html; }
    });
  }

  function audience() {
    const v = Live.viewing ? null : Viewers.of(Store.tour().id);
    if (Live.viewing || (v && v.ready && v.opts.memories)) return 'People on this tour and its viewers can see these. Share links never show them.';
    return v && v.ready ? 'Only people on this tour can see these, not share links or viewers.' : 'Share links never show these.';
  }
  function page() {
    const head = `<section class="hero"><h1 class="hero-title-static">Memories</h1><div class="hero-sub">${e(Store.tour().name)}. <span data-mem-who>${audience()}</span></div></section>`;
    if (!window.Cloud || Cloud.state === 'off') return head + '<div class="empty">Accounts aren\'t set up on this copy of the app.</div>';
    if (Cloud.state !== 'signed-in') {
      return head + '<section class="card"><div class="card-h"><h2>Sign in to use Memories</h2></div><p class="muted">Photos and posts live in your account so everyone on the tour has them.</p><a class="btn btn-primary btn-sm" href="#/account">Sign in</a></section>';
    }
    if (!usable()) return head + '<div class="empty">Add a date to this tour first. Then you can post memories here.</div>';
    start();
    drafts.new = drafts.new || blank();
    return `${head}<section class="card">${form('new')}</section><div class="mem-filters" data-mem-filters>${filters()}</div><div data-mem-feed="">${feed('')}</div>`;
  }
  // The box on a day page. Blank when memories can't be used there (signed out, or a tour only on this device).
  function dayBox(day) {
    if (!usable()) return '';
    start();
    setDraft('day', byDate.get(day.date) || blank(day.date));
    return `${form('day')}<div data-mem-feed="${e(day.date)}">${feed(day.date)}</div>`;
  }

  /* ---------- Full screen ---------- */
  // Items: { id, tour, date, w, h, t, alt }, or any picture with its own blob, file name and extra buttons (js/showflyer.js).
  function openFull(list, i, cls) {
    closeFull();
    Object.assign(full, { list, i, el: document.createElement('div'), back: document.activeElement });
    full.el.className = `mem-full ${cls || ''}`;
    full.el.tabIndex = -1;
    ['role:dialog', 'aria-modal:true', 'aria-label:Photo'].forEach((a) => full.el.setAttribute(...a.split(':')));
    document.body.appendChild(full.el);
    document.body.classList.add('modal-open');
    listen(full.el);
    full.el.addEventListener('touchstart', (ev) => { full.x = ev.touches.length === 1 ? ev.touches[0].clientX : null; }, { passive: true });
    full.el.addEventListener('touchend', (ev) => {
      if (full.x == null) return;
      const dx = ev.changedTouches[0].clientX - full.x;
      full.x = null;
      if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
    });
    showFull();
    full.el.focus();
  }
  function closeFull() {
    if (!full.el) return;
    full.el.remove();
    full.urls.forEach((u) => URL.revokeObjectURL(u));
    full.urls.clear();
    if (full.back && full.back.isConnected) full.back.focus({ preventScroll: true });
    Object.assign(full, { el: null, list: [], i: 0 });
    document.body.classList.remove('modal-open');
  }
  const step = (n) => { const i = full.i + n; if (full.list[i]) { full.i = i; showFull(); } };
  async function showFull() {
    const el = full.el, n = full.i, p = full.list[n];
    el.innerHTML = `<div class="mem-full-bar"><span>${p.blob ? '' : `${n + 1} of ${full.list.length}`}</span>${p.extra || ''}<button class="btn btn-sm" data-mem="save" disabled>Save</button><button class="btn btn-sm" data-mem="close">Close</button></div>
      <img src="${e(p.t)}" alt="${e(p.alt)}" style="aspect-ratio:${p.w}/${p.h}"><p class="small" role="status"></p>
      ${n ? '<button class="mem-arrow is-prev" data-mem="prev" aria-label="Previous photo">‹</button>' : ''}${n < full.list.length - 1 ? '<button class="mem-arrow is-next" data-mem="next" aria-label="Next photo">›</button>' : ''}`;
    const still = () => full.el === el && full.i === n;
    if (p.blob && !full.urls.has(p.id)) full.urls.set(p.id, URL.createObjectURL(p.blob));
    try {
      if (!full.urls.has(p.id)) {
        const snap = await fs().getDoc(ref(p.tour, 'photos', p.id));
        if (full.el !== el) return;
        if (!snap.exists()) throw new Error('gone');
        full.urls.set(p.id, URL.createObjectURL(new Blob([snap.data().data.toUint8Array()], { type: 'image/jpeg' })));
      }
      if (!still()) return;
      const img = el.querySelector('img');
      img.src = full.urls.get(p.id);
      img.classList.add('is-full');
      el.querySelector('[data-mem=save]').disabled = false;
    } catch (x) {
      if (still()) el.querySelector('p').textContent = navigator.onLine ? "Couldn't load the full photo." : "The full photo isn't on this device. Try again when you have signal.";
    }
  }
  // Phones get the share sheet, which has Save Image; computers get a file.
  async function saveFull() {
    const p = full.list[full.i], url = full.urls.get(p.id);
    if (!url) return;
    const name = p.file || `rematch-${p.date}-${full.i + 1}.jpg`;
    const file = new File([await (await fetch(url)).blob()], name, { type: 'image/jpeg' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(() => {});
      return;
    }
    const a = document.createElement('a');
    a.href = url; a.download = name;
    a.click();
  }

  /* ---------- Events ---------- */
  function onClick(ev) {
    const b = ev.target.closest('[data-mem]');
    if (!b) return;
    const act = b.dataset.mem, f = b.closest('[data-mem-form]'), el = b.closest('.mem-post');
    const p = el && state.posts.find((x) => x.id === el.dataset.id);
    if (act === 'post') post(f.dataset.memForm);
    else if (act === 'unpick') { const d = drafts[f.dataset.memForm]; d.photos.splice(Number(b.dataset.i), 1); d.msg = ''; paintForm(f.dataset.memForm); }
    else if (act === 'filter') { state.filter = b.dataset.f; state.shown = PAGE; paintFilters(); paint(); }
    else if (act === 'more') { state.shown += PAGE; paint(); }
    else if (act === 'cancel-edit') closeEdit();
    else if (act === 'edit' && p) openEdit(p);
    else if (act === 'del' && p) remove(p);
    else if (act === 'open' && p) {
      const list = matching(el.closest('[data-mem-feed]').dataset.memFeed).flatMap((x) => x.photos.map((y) => Object.assign({ tour: state.tour, date: x.date, alt: x.text || 'Photo', post: x.id }, y)));
      openFull(list, list.findIndex((x) => x.id === p.photos[Number(b.dataset.i)].id));
    } else if (act === 'close') closeFull();
    else if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'save') saveFull();
  }
  function onField(ev) {
    const k = ev.target.dataset.memF;
    if (!k) return;
    // A file input says which form it's from: the page may have been redrawn while its picker was open (app.js puts it back).
    const key = ev.target.dataset.memKey || ev.target.closest('[data-mem-form]').dataset.memForm, d = drafts[key];
    if (k === 'files') {
      if (ev.type !== 'change') return;
      const files = [...ev.target.files];
      ev.target.value = '';
      if (files.length) addPhotos(key, files);
    } else d[k] = ev.target.value;
  }
  function listen(el) {
    el.addEventListener('click', onClick);
    el.addEventListener('input', onField);
    el.addEventListener('change', onField);
  }
  listen(document.getElementById('app'));
  document.addEventListener('keydown', (ev) => {
    if (full.el) {
      if (ev.key === 'Escape') closeFull();
      else if (ev.key === 'ArrowRight') step(1);
      else if (ev.key === 'ArrowLeft') step(-1);
    } else if (editor && ev.key === 'Escape') closeEdit();
  });
  window.addEventListener('hashchange', () => { closeFull(); closeEdit(); });
  window.addEventListener('viewers', () => document.querySelectorAll('[data-mem-who]').forEach((el) => { el.textContent = audience(); }));
  window.addEventListener('cloud', (ev) => {
    if (ev.detail.type === 'auth' && !signedIn()) { stop(); closeEdit(); forget(); }
  });

  window.Memories = { page, dayBox, usable, tidy, removeAll, limits, drafts, shrink, openFull, closeFull };
})();
