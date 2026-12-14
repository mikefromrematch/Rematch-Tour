/* View-only people on a tour: tourViews/{tourId}
 *   { name, data, opts, made, viewerUids, viewers: {uid: {name, email}}, invites, updatedAt }
 * data is a filtered copy of the tour (Share.payload, as on live links), so what isn't ticked never
 * reaches viewers. They are never in the tour's members, which keeps Band Docs, songs, saved
 * setlists and photos away from them.
 * opts.memories isn't in data: it lets viewers see and add to the tour's Memories (js/memories.js).
 * made = the options data was built with. The rules refuse data built with outdated options.
 *
 * Two sides: people who can edit a tour look after its copy; viewers follow the copies they're on. */
(function () {
  const DEFAULT_OPTS = { setlist: true, contacts: true, notes: true, lodging: true, confirmation: false, expenses: false, guests: false, memories: false };
  const state = { uid: null, mine: null, invites: null, list: [] };
  const managed = new Map();           // tourId -> { unsub, ready, exists, opts, uids, people, invites, data }
  const refused = new Map();           // tourId -> when the server last said no
  const emit = () => window.dispatchEvent(new CustomEvent('viewers'));
  const fs = () => Cloud.f.fs;
  const ref = (id) => fs().doc(Cloud.f.db, 'tourViews', id);
  const signedIn = () => !!(window.Cloud && Cloud.state === 'signed-in' && Cloud.f);
  const stamp = () => fs().serverTimestamp();

  /* ---------- Looking after the copy ---------- */
  // The same tour has to come out the same on every editor's device.
  function payload(t, opts) {
    const p = Share.payload(t, Store.ownSettings(), opts);
    if (p.tour.days) {
      p.tour.days.forEach((d) => { delete d.updatedAt; });
      p.tour.days.sort((a, b) => (a.date + a.id < b.date + b.id ? -1 : 1));
    }
    return p;
  }
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }
  const sameTour = (data, p) => { try { return stable(JSON.parse(data).tour) === stable(p.tour); } catch (e) { return false; } };
  const copyOf = (t, opts) => ({ name: t.name || 'Tour', data: JSON.stringify(payload(t, opts)), made: opts, updatedAt: stamp() });

  function watch(t) {
    if (managed.has(t.id) || Date.now() - (refused.get(t.id) || 0) < 60000) return;
    const v = { unsub: null, ready: false, exists: false, opts: Object.assign({}, DEFAULT_OPTS), uids: [], people: {}, invites: [], data: '' };
    managed.set(t.id, v);
    // Metadata changes too: with "no viewers yet" remembered from last time, the server agreeing is only that.
    v.unsub = fs().onSnapshot(ref(t.id), { includeMetadataChanges: true }, (doc) => {
      if (managed.get(t.id) !== v) return;
      if (!doc.exists() && doc.metadata.fromCache) return;
      const d = doc.exists() ? doc.data() : {};
      const before = stable([v.ready, v.opts, v.uids, v.people, v.invites]);
      Object.assign(v, { ready: true, exists: doc.exists(), opts: d.opts || Object.assign({}, DEFAULT_OPTS), uids: d.viewerUids || [], people: d.viewers || {}, invites: d.invites || [], data: d.data || '' });
      if (before === stable([v.ready, v.opts, v.uids, v.people, v.invites])) return;
      emit();
      pushSoon();                      // the ticks may have changed on another device
    }, (e) => {
      if (managed.get(t.id) !== v) return;
      managed.delete(t.id);
      refused.set(t.id, Date.now());
      console.info('viewers', t.id, e.code);
      emit();
    });
  }
  function watchAll() {
    if (!signedIn()) return;
    // Once the server has the tour (the rules check who's on it).
    const tours = Store.ownTours().filter((t) => t.cloud && (t.confirmed || (t.admin && t.ownerUid)));
    const ids = new Set(tours.map((t) => t.id));
    managed.forEach((v, id) => { if (!ids.has(id)) { if (v.unsub) v.unsub(); managed.delete(id); } });
    tours.forEach(watch);
  }

  // Refresh copies whose tour changed on this device or arrived from another one.
  function push() {
    if (!signedIn()) return;
    let kept = false;
    Store.ownTours().forEach((t) => {
      const v = managed.get(t.id);
      if (!v || !v.ready || !v.exists || !(v.uids.length || v.invites.length) || !Cloud.daysReady(t.id)) return;
      const p = payload(t, v.opts);
      const h = Live.hash(stable(p.tour));
      if (h === t.viewHash) return;
      t.viewHash = h;
      kept = true;
      if (sameTour(v.data, p)) return; // another device got there first
      fs().updateDoc(ref(t.id), copyOf(t, v.opts)).catch((e) => { t.viewHash = null; console.warn('viewer copy', e); });
    });
    if (kept) Store.saveQuiet();
  }
  const pushSoon = U.debounce(push, 1500);

  const of = (id) => managed.get(id) || null;
  const canManage = (t) => { const v = of(t.id); return !!(v && v.ready && Cloud.daysReady(t.id)); };

  // Every change to who's on it or what's ticked sends a fresh copy along.
  function write(t, extra, opts) {
    const v = of(t.id);
    if (!canManage(t)) return Promise.reject(new Error('Still loading this tour. Try again in a moment.'));
    const o = opts || v.opts;
    const base = Object.assign(copyOf(t, o), opts || !v.exists ? { opts: o } : {});
    if (v.exists) return fs().updateDoc(ref(t.id), Object.assign(base, extra.uid ? { viewerUids: fs().arrayUnion(extra.uid), [`viewers.${extra.uid}`]: extra.who } : {}, extra.invite ? { invites: fs().arrayUnion(extra.invite) } : {}));
    return fs().setDoc(ref(t.id), Object.assign(base, {
      viewerUids: extra.uid ? fs().arrayUnion(extra.uid) : fs().arrayRemove(''),
      viewers: extra.uid ? { [extra.uid]: extra.who } : {},
      invites: extra.invite ? fs().arrayUnion(extra.invite) : fs().arrayRemove(''),
    }), { merge: true });
  }
  const add = (t, p) => write(t, { uid: p.uid, who: { name: p.name || '', email: p.email || '' } });
  async function invite(t, email) {
    email = Cloud.checkInvite(t, email);
    await write(t, { invite: email });
  }
  function setOpts(t, opts) {
    const v = of(t.id);
    const before = v.opts;
    v.opts = opts;
    return write(t, {}, opts).catch((e) => { v.opts = before; emit(); throw e; });
  }
  const remove = (id, uid) => fs().updateDoc(ref(id), { viewerUids: fs().arrayRemove(uid), [`viewers.${uid}`]: fs().deleteField() });
  const cancelInvite = (id, email) => fs().updateDoc(ref(id), { invites: fs().arrayRemove(email) });

  /* ---------- Being a viewer ---------- */
  function start() {
    if (!signedIn()) return stop();
    const u = Cloud.user;
    const all = fs().collection(Cloud.f.db, 'tourViews');
    if (state.uid !== u.uid) stop();
    state.uid = u.uid;
    if (!state.mine) {
      state.mine = fs().onSnapshot(fs().query(all, fs().where('viewerUids', 'array-contains', u.uid)), (snap) => {
        const before = JSON.stringify(state.list);
        state.list = snap.docs.map((d) => {
          let p = null;
          try { p = JSON.parse(d.data().data); } catch (e) { /* listed without details */ }
          const dates = ((p && p.tour && p.tour.days) || []).map((x) => x.date).sort();
          return { id: d.id, name: d.data().name || 'Tour', band: (p && p.band) || '', dates: dates.length, first: dates[0] || '' };
        }).sort((a, b) => a.name.localeCompare(b.name));
        if (before !== JSON.stringify(state.list)) emit();
      }, (e) => console.info('viewing', e.code));
    }
    if (!state.invites && u.email && u.verified) {
      state.invites = fs().onSnapshot(fs().query(all, fs().where('invites', 'array-contains', u.email)),
        (snap) => snap.docs.forEach(accept), (e) => console.info('view invites', e.code));
    }
  }
  function accept(doc) {
    const u = Cloud.user;
    if ((doc.data().viewerUids || []).includes(u.uid)) return;
    fs().updateDoc(doc.ref, { viewerUids: fs().arrayUnion(u.uid), invites: fs().arrayRemove(u.email), [`viewers.${u.uid}`]: { name: u.name, email: u.email } })
      .then(() => U.toast(`You can now see "${doc.data().name}". It's on your Tours page.`))
      .catch((e) => console.warn('accept view invite', e));
  }
  function stop() {
    if (state.mine) state.mine();
    if (state.invites) state.invites();
    managed.forEach((v) => { if (v.unsub) v.unsub(); });
    managed.clear();
    refused.clear();
    Object.assign(state, { uid: null, mine: null, invites: null, list: [] });
  }

  // Follow one tour I can view. onData(null) = no longer shared with me.
  async function follow(id, onData, onError) {
    await Cloud.boot();
    if (!Cloud.f) throw new Error('offline');
    if (Cloud.state !== 'signed-in') { onError({ code: 'signed-out' }); return () => {}; }
    return fs().onSnapshot(ref(id), (doc) => {
      if (!doc.exists()) { if (doc.metadata.fromCache) onError({ code: 'offline' }); else onData(null); return; }
      const d = doc.data({ serverTimestamps: 'estimate' });
      try { onData({ payload: JSON.parse(d.data), updatedAt: d.updatedAt ? d.updatedAt.toMillis() : null, memories: !!d.opts && d.opts.memories === true }); }
      catch (e) { onError(e); }
    }, (e) => { if (/permission-denied/.test(e.code || '')) onData(null); else onError(e); });
  }

  window.addEventListener('cloud', (ev) => {
    const t = ev.detail.type;
    if (t === 'auth') { start(); emit(); }
    else if (t === 'tours-synced' || t === 'change') { watchAll(); pushSoon(); }
  });
  Store.onPersist(() => { if (signedIn()) pushSoon(); });

  window.Viewers = {
    DEFAULT_OPTS, of, canManage, add, invite, setOpts, remove, cancelInvite, follow,
    leave: (id) => remove(id, Cloud.user.uid),
    // Tours I can also edit are already in my own list.
    get list() { return state.list.filter((x) => !Store.ownTour(x.id)); },
  };
})();
