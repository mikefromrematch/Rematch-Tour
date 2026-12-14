/* Saved setlists: bandSetlists/{id} and their pages (#/setlists, #/setlists/<id>).
 * One doc per set: { name, data, ownerUid, memberUids, createdAt, updatedAt }; data is the list as
 * JSON, in the same shape as day.setlist. Shows get copies, never links.
 * In memory a set looks enough like a show day ({ id, setlist }) for the setlist card's editor to
 * work on it; `saved: true` tells them apart. */
(function () {
  const e = U.esc;
  const state = { uid: null, unsub: null, docs: new Map(), sets: [], loaded: false, error: null };
  const pending = new Map();           // set id -> local saves the server hasn't answered yet
  const emit = (gone) => window.dispatchEvent(new CustomEvent('savedsets', { detail: { gone: gone || [] } }));
  const fs = () => Cloud.f.fs;
  const ref = (id) => fs().doc(Cloud.f.db, 'bandSetlists', id);
  const signedIn = () => !!(window.Cloud && Cloud.state === 'signed-in' && Cloud.f);
  const stamp = () => fs().serverTimestamp();

  // Keep whatever is usable from stored data.
  function parse(data) {
    let list;
    try { list = JSON.parse(data); } catch (x) { list = null; }
    return (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object').map((x) => {
      const id = typeof x.id === 'string' && x.id ? x.id : U.uid();
      if (x.encore) return { id, encore: true };
      const title = Setlist.clean(x.title);
      return x.break ? { id, title: title || Setlist.BREAK, break: true } : title ? { id, title } : null;
    }).filter(Boolean);
  }

  function start() {
    if (!signedIn()) return stop();
    const uid = Cloud.user.uid;
    if (state.unsub && state.uid === uid) return;
    stop();
    state.uid = uid;
    state.unsub = fs().onSnapshot(
      fs().query(fs().collection(Cloud.f.db, 'bandSetlists'), fs().where('memberUids', 'array-contains', uid)),
      (snap) => {
        state.docs = new Map(snap.docs.map((d) => [d.id, d.data()]));
        state.loaded = true;
        state.error = null;
        syncMembers();
        apply();
      },
      (err) => { state.error = Cloud.friendly(err); state.loaded = true; emit(); },   // keeps unsub, so drawing the page doesn't retry forever
    );
  }
  function stop() {
    if (state.unsub) state.unsub();
    pending.clear();
    Object.assign(state, { uid: null, unsub: null, docs: new Map(), sets: [], loaded: false, error: null });
  }

  // Bring the sets in line with the server. A set with saves still on their way is left alone, so
  // an older answer can't undo newer taps; it catches up when the last save is answered.
  function apply() {
    const have = new Map(state.sets.map((s) => [s.id, s]));
    const gone = state.sets.filter((s) => !state.docs.has(s.id) && !pending.has(s.id)).map((s) => s.id);
    state.docs.forEach((d, id) => {
      if (pending.has(id)) return;
      const s = have.get(id) || { id, saved: true };
      const json = String(d.data || '');
      if (s.json !== json) { s.setlist = parse(json); s.json = json; }
      s.name = Setlist.clean(d.name) || 'Setlist';
      have.set(id, s);
    });
    gone.forEach((id) => have.delete(id));
    state.sets = [...have.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    emit(gone);
  }

  // Keep "who can see it" on sets I made in step with my tours.
  function syncMembers() {
    if (!state.unsub || !Cloud.toursReady()) return;
    const want = Cloud.bandUids();
    state.docs.forEach((d, id) => {
      if (d.ownerUid !== state.uid || [...(d.memberUids || [])].sort().join() === want.join()) return;
      fs().updateDoc(ref(id), { memberUids: want }).catch((x) => console.warn('setlist members', x));
    });
  }

  function send(id, write) {
    const uid = state.uid;
    pending.set(id, (pending.get(id) || 0) + 1);
    let failed = null;
    write.catch((x) => {
      failed = x;
      const s = find(id);
      if (s) s.json = null;            // show what the server still has
    }).then(() => {
      if (state.uid !== uid) return;
      const n = pending.get(id) - 1;
      if (n > 0) pending.set(id, n);
      else { pending.delete(id); apply(); }
      if (failed) U.toast(Cloud.friendly(failed));   // last, so it isn't hidden by "was deleted"
    });
  }

  const find = (id) => state.sets.find((s) => s.id === id);
  const byName = (name) => { const k = Setlist.clean(name).toLowerCase(); return state.sets.find((s) => s.name.toLowerCase() === k); };

  function create(name, list) {
    const n = Setlist.clean(name);
    if (!n || !signedIn()) return null;
    start();
    const r = fs().doc(fs().collection(Cloud.f.db, 'bandSetlists'));
    const s = { id: r.id, saved: true, name: n, setlist: Setlist.copy(list) };
    state.sets.push(s);
    send(s.id, fs().setDoc(r, { name: n, data: JSON.stringify(s.setlist), ownerUid: state.uid, memberUids: Cloud.bandUids(), createdAt: stamp(), updatedAt: stamp() }));
    return s;
  }
  function save(s) { if (find(s.id)) send(s.id, fs().updateDoc(ref(s.id), { data: JSON.stringify(s.setlist), updatedAt: stamp() })); }
  function rename(s, name) {
    const n = Setlist.clean(name);
    if (!n || n === s.name) return;
    s.name = n;
    send(s.id, fs().updateDoc(ref(s.id), { name: n, updatedAt: stamp() }));
  }
  function remove(id) { return fs().deleteDoc(ref(id)); }

  /* ---------- Pages ---------- */
  const tabs = (on) => `<div class="tabs"><a href="#/songs" class="${on === 'songs' ? 'active' : ''}">Songs</a><a href="#/setlists" class="${on === 'sets' ? 'active' : ''}">Setlists</a></div>`;
  const howMany = (s) => { const n = Setlist.count(s.setlist); return `${n} song${n === 1 ? '' : 's'}`; };

  function page(id) {
    const head = `<section class="hero"><h1 class="hero-title-static">Setlists</h1><div class="hero-sub">Build a set once, then use it on any show day. Shared with everyone on your tours.</div></section>${tabs('sets')}`;
    if (!window.Cloud || Cloud.state === 'off') return head + '<div class="empty">Accounts aren\'t set up on this copy of the app.</div>';
    if (Cloud.state !== 'signed-in') {
      return head + `<section class="card"><div class="card-h"><h2>Sign in to save setlists</h2></div>
        <p class="muted">Saved setlists live in your account so the whole band has them. You can still build a setlist on any show day without signing in.</p>
        <a class="btn btn-primary btn-sm" href="#/account">Sign in</a></section>`;
    }
    start();
    const s = id && find(id);
    if (s) {
      return `${tabs('sets')}<a class="small set-back" href="#/setlists">‹ All setlists</a>
        <section class="card">
          <label class="fld set-name"><span>Setlist name</span><input data-set-name value="${e(s.name)}" maxlength="${Setlist.MAX}" autocomplete="off" enterkeyhint="done"></label>
          <div class="card-h"><h2>Songs</h2>${Views.setlistCount(s)}</div>
          <div data-section="setlist">${Views.sections.setlist(s)}</div>
        </section>
        <p class="small muted">Saves as you go. Shows that already used this setlist keep their own copy.</p>
        <div class="danger-zone"><button class="btn btn-danger btn-sm" data-act="set-del" data-id="${e(s.id)}">Delete setlist</button></div>`;
    }
    if (state.error) return head + `<div class="empty">${e(state.error)}</div>`;
    if (!state.loaded) return head + '<div class="empty">Loading setlists…</div>';
    if (id) return head + '<div class="empty">That setlist isn\'t here anymore. <a href="#/setlists">See all setlists</a></div>';
    return head + `<section class="card">
      <div class="card-h"><h2>Saved setlists</h2><span class="small muted">${state.sets.length}</span></div>
      <form data-form="set-new" class="song-add" autocomplete="off">
        <input name="name" placeholder="Name a new setlist…" maxlength="${Setlist.MAX}" aria-label="New setlist name" required>
        <button class="btn btn-primary btn-sm">+ New setlist</button>
      </form>
      <div class="set-list">${state.sets.map((x) => `<a class="set-row" href="#/setlists/${e(x.id)}"><span class="song-title">${e(x.name)}</span><span class="small muted">${howMany(x)}</span><span class="muted">›</span></a>`).join('')
        || '<p class="muted small">No saved setlists yet. Make one here, or save one from a show\'s Setlist card.</p>'}</div>
    </section>`;
  }

  window.addEventListener('cloud', (ev) => {
    const t = ev.detail.type;
    if (t === 'auth') { start(); emit(); }
    else if (t === 'tours-synced' || t === 'change') syncMembers();
  });

  window.SavedSets = {
    start, stop, find, byName, create, save, rename, remove, page, tabs, howMany,
    get list() { return state.sets; },
    get ready() { return signedIn() && !!state.unsub && state.loaded && !state.error; },
  };
})();
