/* Songs: the band's song catalog (bandSongs/{id}) and its page (#/songs).
 * One doc per song: { title, ownerUid, memberUids, createdAt, updatedAt }. memberUids = whoever
 * added it plus everyone on their tours (Cloud.bandUids), kept current by the adder's device.
 * Setlists store song titles as text, so renaming or removing a song never changes a setlist. */
(function () {
  const e = U.esc;
  const state = { uid: null, unsub: null, songs: [], loaded: false, error: null, msg: '', renaming: null, query: '' };
  const emit = () => window.dispatchEvent(new CustomEvent('songs'));
  const fs = () => Cloud.f.fs;
  const db = () => Cloud.f.db;
  const ref = (id) => fs().doc(db(), 'bandSongs', id);
  const key = (t) => Setlist.clean(t).toLowerCase();
  const signedIn = () => !!(window.Cloud && Cloud.state === 'signed-in' && Cloud.f);
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });

  function start() {
    if (!signedIn()) return stop();
    const uid = Cloud.user.uid;
    if (state.unsub && state.uid === uid) return;
    stop();
    state.uid = uid;
    state.unsub = fs().onSnapshot(
      fs().query(fs().collection(db(), 'bandSongs'), fs().where('memberUids', 'array-contains', uid)),
      (snap) => {
        state.songs = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())).filter((s) => typeof s.title === 'string').sort(byTitle);
        state.loaded = true;
        state.error = null;
        syncMembers();
        emit();
      },
      (err) => { state.error = Cloud.friendly(err); state.loaded = true; emit(); },
    );
  }
  function stop() {
    if (state.unsub) state.unsub();
    Object.assign(state, { uid: null, unsub: null, songs: [], loaded: false, error: null, renaming: null });
  }

  // Keep "who can read" on songs I added in step with my tours.
  function syncMembers() {
    if (!state.unsub || !Cloud.toursReady || !Cloud.toursReady()) return;
    const want = Cloud.bandUids();
    state.songs.filter((s) => s.ownerUid === state.uid).forEach((s) => {
      if ([...(s.memberUids || [])].sort().join() === want.join()) return;
      fs().updateDoc(ref(s.id), { memberUids: want }).catch((x) => console.warn('song members', x));
    });
  }

  const find = (title) => { const k = key(title); return k ? state.songs.find((s) => s.title.toLowerCase() === k) : undefined; };

  async function add(title) {
    const t = Setlist.clean(title);
    if (!t || !signedIn()) return null;
    start();
    const have = find(t);
    if (have) return have;
    const r = fs().doc(fs().collection(db(), 'bandSongs'));
    const now = fs().serverTimestamp();
    const song = { title: t, ownerUid: Cloud.user.uid, memberUids: Cloud.bandUids(), createdAt: now, updatedAt: now };
    // No optimistic insert here: Firestore's snapshot already includes the pending write, and
    // a local insert gets overwritten by a snapshot queued before this write (the list flickers).
    await fs().setDoc(r, song);
    return Object.assign({ id: r.id }, song);
  }

  async function rename(id, title) {
    const t = Setlist.clean(title);
    if (!t) throw new Error('Type a song name.');
    const other = find(t);
    if (other && other.id !== id) throw new Error('That song is already in the list.');
    await fs().updateDoc(ref(id), { title: t, updatedAt: fs().serverTimestamp() });
  }

  async function remove(id) {
    await fs().deleteDoc(ref(id));
  }

  /* ---------- Page ---------- */
  function rowHTML(s) {
    if (state.renaming === s.id) {
      return `<div class="song-row is-editing" data-id="${e(s.id)}">
        <input data-song-rename value="${e(s.title)}" maxlength="${Setlist.MAX}" aria-label="Song name">
        <span class="small muted">Enter to save · Esc to cancel</span>
      </div>`;
    }
    return `<div class="song-row" data-id="${e(s.id)}" data-key="${e(s.title.toLowerCase())}">
      <span class="song-title">${e(s.title)}</span>
      <button class="btn btn-sm btn-ghost" data-act="song-rename" data-id="${e(s.id)}">Rename</button>
      <button class="x" data-act="song-del" data-id="${e(s.id)}" aria-label="Remove ${e(s.title)}">×</button>
    </div>`;
  }

  function page() {
    const head = '<section class="hero"><h1 class="hero-title-static">Songs</h1><div class="hero-sub">The band\'s songs. Tap them to build a setlist on any show day. Shared with everyone on your tours.</div></section>' + SavedSets.tabs('songs');
    if (!window.Cloud || Cloud.state === 'off') return head + '<div class="empty">Accounts aren\'t set up on this copy of the app.</div>';
    if (Cloud.state !== 'signed-in') {
      return head + `<section class="card"><div class="card-h"><h2>Sign in to use Songs</h2></div>
        <p class="muted">Songs live in your account so the whole band has them on every device. You can still type songs into a setlist without signing in.</p>
        <a class="btn btn-primary btn-sm" href="#/account">Sign in</a></section>`;
    }
    start();
    if (state.error) return head + `<div class="empty">${e(state.error)}</div>`;
    const n = state.songs.length;
    return head + `<section class="card songs-page">
      <div class="card-h"><h2>Song list</h2><span class="small muted">${n} song${n === 1 ? '' : 's'}</span></div>
      <form data-form="song-add" class="song-add" autocomplete="off">
        <input name="title" placeholder="+ add a song…" maxlength="${Setlist.MAX}" aria-label="Add a song">
        <button class="btn btn-primary btn-sm">Add</button>
      </form>
      <div id="songs-msg" class="small songs-msg">${e(state.msg)}</div>
      ${n > 0 ? `<input data-songs-search type="search" placeholder="Search songs…" value="${e(state.query)}" aria-label="Search songs">` : ''}
      <div class="song-list">${state.loaded ? (n ? state.songs.map(rowHTML).join('') : '<p class="muted small">No songs yet. Add them here, or type them into a setlist.</p>') : '<p class="muted small">Loading songs…</p>'}</div>
    </section>`;
  }

  const onPage = () => !!document.querySelector('.songs-page');
  const show = (msg) => { state.msg = msg; const el = document.getElementById('songs-msg'); if (el) el.textContent = msg; };
  function filter() {
    const q = state.query.trim().toLowerCase();
    document.querySelectorAll('.song-row[data-key]').forEach((r) => { r.hidden = !!q && !r.dataset.key.includes(q); });
  }
  function redraw(focusAdd) {
    const app = document.getElementById('app');
    if (!onPage()) return;
    const box = app.querySelector('[data-form=song-add] [name=title]');
    const typed = box ? box.value : '';
    app.innerHTML = page();
    filter();
    const add = app.querySelector('[data-form=song-add] [name=title]');
    if (add) add.value = typed;          // keep what's being typed across a redraw
    const el = state.renaming ? app.querySelector('[data-song-rename]') : focusAdd ? add : null;
    if (el) { el.focus(); if (state.renaming) el.select(); }
  }

  const app = document.getElementById('app');
  app.addEventListener('submit', async (ev) => {
    const f = ev.target;
    if (f.dataset.form !== 'song-add') return;
    const input = f.querySelector('[name=title]');
    const t = Setlist.clean(input.value);
    if (!t) return;
    if (find(t)) { show(`"${find(t).title}" is already in the list.`); input.select(); return; }
    input.value = '';
    show('');
    try { await add(t); } catch (x) { show(Cloud.friendly(x)); }
  });
  app.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act^="song-"]');
    if (!b) return;
    const s = state.songs.find((x) => x.id === b.dataset.id);
    if (!s) return;
    if (b.dataset.act === 'song-rename') { state.renaming = s.id; show(''); redraw(); }
    else if (b.dataset.act === 'song-del') {
      if (!confirm(`Remove "${s.title}" from the song list? Setlists that already have it keep it.`)) return;
      remove(s.id).catch((x) => show(Cloud.friendly(x)));
    }
  });
  app.addEventListener('keydown', async (ev) => {
    const el = ev.target;
    if (!el.matches || !el.matches('[data-song-rename]')) return;
    if (ev.key === 'Escape') { ev.preventDefault(); state.renaming = null; show(''); redraw(); return; }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const id = state.renaming;
    try {
      await rename(id, el.value);
      state.renaming = null; show(''); redraw();
    } catch (x) { show(x.message && !x.code ? x.message : Cloud.friendly(x)); el.select(); }
  });
  app.addEventListener('input', (ev) => {
    if (ev.target.matches && ev.target.matches('[data-songs-search]')) { state.query = ev.target.value; filter(); }
  });
  window.addEventListener('songs', () => {
    if (!onPage()) return;
    const el = document.activeElement;
    // Don't redraw under someone typing a rename or a search; the add box keeps focus across redraws.
    if (el && (el.matches('[data-song-rename]') || el.matches('[data-songs-search]'))) return;
    redraw(el && el.matches('[data-form=song-add] [name=title]'));
  });
  window.addEventListener('cloud', (ev) => {
    const t = ev.detail.type;
    if (t === 'auth') { start(); emit(); }
    else if (t === 'tours-synced' || t === 'change') syncMembers();
  });

  window.Songs = {
    start, stop, page, find, add, rename, remove,
    get list() { return state.songs; },
    get ready() { return !!state.unsub && state.loaded; },
  };
})();
