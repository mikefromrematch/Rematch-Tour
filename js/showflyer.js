/* The show's flyer, at the top of its day page: tours/{tourId}/flyers/{dayId},
 * and the whole tour's, at the top of the front page: tours/{tourId}/flyers/tour
 *   { uid, data: Bytes (JPEG, shrunk on this device), w, h, at }
 * The band adds, replaces and removes it; the tour's viewers see it. Never on share links or print.
 * Nothing about it is kept in the day itself, so syncing, shares and backups don't change.
 * (js/flyer.js is something else: reading dates off a flyer with AI.) */
(function () {
  const e = U.esc;
  const TOUR = { id: 'tour' };   // stands in for a day on the front page
  const state = { key: '', tour: null, day: null, date: '', last: null, unsub: null, ready: false, pic: null };   // pic: { blob, url, w, h, at }
  const busy = new Set();   // keys being added
  const fs = () => Cloud.f.fs;
  const ref = (tour, day) => fs().doc(Cloud.f.db, 'tours', tour, 'flyers', day);
  const signedIn = () => !!(window.Cloud && Cloud.state === 'signed-in' && Cloud.f);

  // The open tour, if its flyers are mine to see.
  function here() {
    if (!signedIn()) return null;
    if (Live.viewing) return Live.kind === 'view' && Store.isShared() ? { tour: Live.viewing, edit: false } : null;
    return Store.tour().cloud ? { tour: Store.tour().id, edit: true } : null;
  }
  const canAdd = () => { const h = here(); return !!h && h.edit; };

  function watch(d) {
    const h = here(), key = h ? [h.tour, d.id, Cloud.user.uid].join('/') : '';
    Object.assign(state, { date: d.date, last: d });
    if (key && key === state.key && state.unsub) return;
    leave();
    if (!h) return;
    Object.assign(state, { key, tour: h.tour, day: d.id });
    // Metadata changes too: with "no flyer" remembered from last time, the server agreeing is only that.
    const mine = state.unsub = fs().onSnapshot(ref(h.tour, d.id), { includeMetadataChanges: true }, (doc) => {
      if (state.unsub !== mine && state.key !== key) return;
      if (!doc.exists()) {
        if (doc.metadata.fromCache && navigator.onLine) return;
        show(null);
        return;
      }
      const x = doc.data();
      if (state.pic && state.pic.at === x.at) return;
      const blob = new Blob([x.data.toUint8Array()], { type: 'image/jpeg' });
      show({ blob, url: URL.createObjectURL(blob), w: Number(x.w) || 1, h: Number(x.h) || 1, at: x.at });
    }, (err) => {
      if (state.key !== key) return;
      console.info('flyer', err.code);
      leave();
      paint();
    });
  }
  function show(pic) {
    if (state.ready && !pic && !state.pic) return;
    closeFull();
    if (state.pic) URL.revokeObjectURL(state.pic.url);
    Object.assign(state, { pic, ready: true });
    paint();
  }
  function leave() {
    if (state.unsub) state.unsub();
    if (state.pic) URL.revokeObjectURL(state.pic.url);
    if (state.key) closeFull();
    Object.assign(state, { key: '', tour: null, day: null, unsub: null, ready: false, pic: null });
  }
  // Called on every page change with the day being opened, if any.
  const keep = (dayId) => { if (state.day && (state.day !== dayId || !here())) leave(); };

  /* ---------- On the page ---------- */
  const file = (label, cls) => `<label class="btn ${cls}">${label}<input type="file" accept="image/*,application/pdf" data-sf-file="${e(state.tour)}/${e(state.day)}" hidden></label>`;
  const what = () => (state.day === TOUR.id ? 'tour flyer' : 'show flyer');
  const picHTML = () => (state.pic ? `<button type="button" data-sf-act="open" aria-label="Open the ${what()}"><img src="${e(state.pic.url)}" alt="${what()}"></button>` : '');
  function addHTML() {
    if (!state.ready || state.pic || !canAdd()) return '';
    return busy.has(`${state.tour}/${state.day}`) ? '<button class="btn" disabled>Adding flyer…</button>' : file('Add flyer', '');
  }
  function paint() {
    document.querySelectorAll('[data-sf]').forEach((el) => { el.innerHTML = el.dataset.sf === 'pic' ? picHTML() : addHTML(); });
  }
  // Left empty until sign-in finishes; never on share links.
  const mayShow = () => !Live.viewing || Live.kind === 'view';
  // Two places in the top box: the picture, and the Add button.
  function pic(d) {
    if (d !== TOUR && d.type !== 'show') { leave(); return ''; }
    watch(d);
    return mayShow() ? `<div class="sf-pic" data-sf="pic">${picHTML()}</div>` : '';
  }
  const add = (d) => ((d === TOUR || d.type === 'show') && mayShow() ? `<span class="sf-add" data-sf="add">${addHTML()}</span>` : '');

  function closeFull() { if (document.querySelector('.mem-full.is-flyer')) Memories.closeFull(); }
  function open() {
    const p = state.pic;
    if (!p) return;
    Memories.openFull([{ id: 'flyer', blob: p.blob, t: p.url, w: p.w, h: p.h, alt: what(), file: `rematch-${state.date || 'tour'}-flyer.jpg`,
      extra: canAdd() ? `${file('Replace', 'btn-sm')}<button class="btn btn-sm btn-danger" data-sf-act="remove">Remove</button>` : '' }], 0, 'is-flyer');
  }

  /* ---------- Changing it ---------- */
  async function put(tour, day, f) {
    const key = `${tour}/${day}`;
    if (busy.has(key)) return false;
    busy.add(key); paint();
    let p;
    try {
      p = await Memories.shrink(f.type === 'application/pdf' ? await StagePlot.firstPage(f) : f);
    } catch (x) {
      console.warn('flyer', x);
      U.toast("Couldn't open that file. Try a JPG, PNG or PDF.");
      return false;
    } finally { busy.delete(key); paint(); }
    if (!signedIn()) return false;
    // Not awaited: with no signal it's sent later.
    fs().setDoc(ref(tour, day), { uid: Cloud.user.uid, data: fs().Bytes.fromUint8Array(p.bytes), w: p.w, h: p.h, at: Date.now() })
      .catch((x) => { console.warn('flyer', x); U.toast("The flyer wasn't saved"); });
    return true;
  }
  function remove() {
    if (!state.day || !confirm(`Remove the ${what()} for everyone?`)) return;
    fs().deleteDoc(ref(state.tour, state.day)).catch((x) => U.toast(Cloud.friendly(x)));
  }
  // From "add dates from a flyer". One that's already there stays.
  async function keepFrom(tour, d, f, isNew) {
    if (!isNew) {
      try {
        if ((await fs().getDoc(ref(tour, d.id))).exists()) { U.toast(`${d === TOUR ? 'This tour' : 'That show'} already has a flyer, so it was left alone`); return; }
      } catch (x) { U.toast("Couldn't keep the flyer. You can add it on the page itself."); return; }
    }
    await put(tour, d.id, f);
  }
  const forget = (tour, day) => fs().deleteDoc(ref(tour, day)).catch((x) => console.info('flyer', x.code));

  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-sf-act]');
    if (b) (b.dataset.sfAct === 'open' ? open : remove)();
  });
  document.addEventListener('change', (ev) => {
    const t = ev.target;
    if (!t.dataset || !t.dataset.sfFile || !t.files.length) return;
    const [tour, day] = t.dataset.sfFile.split('/'), f = t.files[0];
    t.value = '';
    put(tour, day, f);
  });
  window.addEventListener('cloud', (ev) => {
    if (ev.detail.type !== 'auth') return;
    if (signedIn() && state.last && document.querySelector('[data-sf]')) watch(state.last);
    else if (!signedIn()) leave();
    paint();
  });

  window.ShowFlyer = { TOUR, pic, add, keep, canAdd, keepFrom, forget };
})();
