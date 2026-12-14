/* Profile pictures: profiles/{uid} = { photo, memberUids, updatedAt }, one per person.
 * photo is a small square JPEG as a data: URL. memberUids = that person plus everyone on their
 * tours (Cloud.bandUids), kept current by their own device. Avatars on the page are filled in
 * place when photos arrive, so nothing anyone is typing gets redrawn. */
(function () {
  const e = U.esc;
  const SIDE = 256;
  const MAX = 60000;                   // same limit as firestore.rules
  const OK = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
  const blank = () => ({ uid: null, unsub: null, people: {}, draft: null, busy: false, msg: '' });
  const state = blank();
  let picking = 0;                     // the latest chosen file wins
  const fs = () => Cloud.f.fs;
  const ref = (uid) => fs().doc(Cloud.f.db, 'profiles', uid);
  const signedIn = () => !!(window.Cloud && Cloud.state === 'signed-in' && Cloud.f);

  function start() {
    if (!signedIn()) return stop();
    const uid = Cloud.user.uid;
    if (state.uid === uid && state.unsub) return;
    stop();
    state.uid = uid;
    const all = fs().collection(Cloud.f.db, 'profiles');
    state.unsub = fs().onSnapshot(
      // The admin opens tours they aren't on, so they get everyone's.
      Cloud.isAdmin() ? all : fs().query(all, fs().where('memberUids', 'array-contains', uid)),
      (snap) => {
        state.people = {};
        snap.docs.forEach((d) => { state.people[d.id] = d.data(); });
        syncMembers();
        paint();
      },
      (err) => { console.warn('profiles', err); state.unsub = null; },   // initials still work
    );
  }
  function stop() {
    if (state.unsub) state.unsub();
    picking++;
    Object.assign(state, blank());
    paint();
  }

  // Keep "who can see it" on my photo in step with my tours.
  function syncMembers() {
    const mine = state.people[state.uid];
    if (!state.unsub || !mine || !Cloud.toursReady()) return;
    const want = Cloud.bandUids();
    if ([...(mine.memberUids || [])].sort().join() === want.join()) return;
    fs().updateDoc(ref(state.uid), { memberUids: want }).catch((x) => console.warn('profile members', x));
  }

  function photo(uid) {
    const p = state.people[uid] && state.people[uid].photo;
    return typeof p === 'string' && p.length <= MAX && OK.test(p) ? p : '';
  }
  function face(src, name) {
    return src ? `<img src="${e(src)}" alt="">` : e((String(name || '').trim()[0] || '?').toUpperCase());
  }
  function avatar(uid, name, cls = '') {
    return `<div class="avatar ${cls}" data-avatar="${e(uid)}" data-name="${e(name)}">${face(photo(uid), name)}</div>`;
  }

  /* ---------- Account page ---------- */
  function box() {
    if (state.draft) {
      return `<div class="photo-draft"><div class="avatar avatar-xl"><img src="${e(state.draft)}" alt="Preview"></div>
        <div class="btn-row"><button class="btn btn-sm btn-primary" data-act="photo-save" ${state.busy ? 'disabled' : ''}>Save photo</button>
        <button class="btn btn-sm" data-act="photo-cancel" ${state.busy ? 'disabled' : ''}>Cancel</button></div></div>${note()}`;
    }
    const has = !!photo(state.uid);
    return `<div class="btn-row"><label class="btn btn-sm">${has ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" data-act="photo-pick" hidden></label>
      ${has ? '<button class="btn btn-sm btn-ghost" data-act="photo-remove">Remove photo</button>' : ''}</div>
      <p class="small muted">Only people on your tours can see your photo.</p>${note()}`;
  }
  const note = () => `<div class="small photo-msg" role="status">${e(state.msg)}</div>`;

  function paint() {
    document.querySelectorAll('[data-avatar]').forEach((el) => {
      const html = face(photo(el.dataset.avatar), el.dataset.name);
      if (el.innerHTML !== html) el.innerHTML = html;
    });
    const host = document.getElementById('photo-box');
    if (host && signedIn()) host.innerHTML = box();
  }

  // Center square, shrunk to a small JPEG.
  function toSquare(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      const fail = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't open that picture. Try a JPG or PNG.")); };
      img.onerror = fail;
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight, s = Math.min(w, h);
        if (!s) { fail(); return; }
        const c = document.createElement('canvas');
        c.width = c.height = SIDE;
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, SIDE, SIDE);
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, SIDE, SIDE);
        URL.revokeObjectURL(url);
        for (const q of [0.85, 0.7, 0.5, 0.3]) {
          const out = c.toDataURL('image/jpeg', q);
          if (out.length <= MAX && OK.test(out)) { resolve(out); return; }
        }
        reject(new Error("Couldn't shrink that picture. Try another one."));
      };
      img.src = url;
    });
  }

  async function pick(file) {
    const n = ++picking;
    state.msg = '';
    try {
      const out = await toSquare(file);
      if (n === picking) state.draft = out;
    } catch (x) { if (n === picking) state.msg = x.message; }
    if (n === picking) paint();
  }

  // Firestore shows a change on this device at once but only answers when it reaches the server,
  // so with no signal stop waiting after a few seconds; it uploads later.
  async function send(write, done) {
    const uid = state.uid;
    state.busy = true; state.msg = ''; paint();
    try {
      const late = await Promise.race([write().then(() => false), new Promise((r) => { setTimeout(r, 6000, true); })]);
      if (state.uid !== uid) return;
      state.draft = null;
      U.toast(late ? `${done}. It will upload when you're back online.` : done);
    } catch (x) {
      if (state.uid === uid) state.msg = Cloud.friendly(x);
    }
    if (state.uid === uid) { state.busy = false; paint(); }
  }
  function save() {
    if (!state.draft || state.busy || !signedIn()) return null;
    const draft = state.draft;
    start();                           // reconnects if it dropped, which also clears the state
    state.draft = draft;
    const data = { photo: draft, memberUids: Cloud.bandUids(), updatedAt: fs().serverTimestamp() };
    return send(() => fs().setDoc(ref(state.uid), data), 'Photo saved');
  }
  function remove() {
    if (state.busy || !signedIn() || !state.uid) return null;
    return send(() => fs().deleteDoc(ref(state.uid)), 'Photo removed');
  }
  function cancel() { picking++; state.draft = null; state.msg = ''; paint(); }

  window.addEventListener('cloud', (ev) => {
    const t = ev.detail.type;
    if (t === 'auth') start();
    else if (t === 'tours-synced' || t === 'change') syncMembers();
  });

  window.Profiles = { start, stop, photo, avatar, box, pick, save, remove, cancel };
})();
