/* Accounts + cloud sync (Firebase Auth + Firestore).
 *
 * Signed out: everything works on this device only, as before.
 * Signed in: tours live in Firestore at tours/<tourId> (name, members, invites, live link)
 * with one document per day at tours/<tourId>/days/<dayId>. Each device keeps a full copy
 * (localStorage + Firestore's offline cache) and syncs both ways:
 *   - local edits are found by comparing each day against the version last synced
 *   - remote edits are applied unless this device has an unsent edit to the same day
 * Band members are invited by email; they join automatically the next time they sign in. */
(function () {
  const FLAG = 'rematch-account';
  const Cloud = {
    state: Live.configured() ? 'signed-out' : 'off', // off | signed-out | signed-in
    user: null,          // {uid, email, name, verified, provider}
    status: 'idle',      // idle | syncing | synced | offline | error
    error: null,
    f: null,
  };

  const ADMIN_EMAILS = (window.ADMIN_EMAILS || []).map((x) => String(x).toLowerCase());
  const isAdmin = () => Cloud.state === 'signed-in' && Cloud.user && Cloud.user.verified && ADMIN_EMAILS.includes(Cloud.user.email);
  const emit = (type, detail) => window.dispatchEvent(new CustomEvent('cloud', { detail: Object.assign({ type }, detail || {}) }));
  const isElectron = /Electron/i.test(navigator.userAgent);

  /* ---------- Hashing ---------- */
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined)
        .map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    }
    return JSON.stringify(v === undefined ? null : v);
  }
  function cloudDay(d) {
    const x = JSON.parse(JSON.stringify(d));
    delete x.route;      // cached drive time, worked out on each device
    delete x.updatedAt;
    return x;
  }
  const dayHash = (d) => Live.hash(stable(cloudDay(d)));
  const metaOf = (t) => ({ name: t.name || '', live: t.live ? { id: t.live.id, opts: t.live.opts || {} } : null });
  const metaHash = (t) => Live.hash(stable(metaOf(t)));

  /* ---------- Status ---------- */
  let pending = 0;
  function setStatus(s, err) {
    Cloud.status = s;
    Cloud.error = err || null;
    emit('status');
  }
  function refreshStatus() {
    if (Cloud.state !== 'signed-in') return;
    if (Cloud.status === 'error') return;
    if (!navigator.onLine) setStatus('offline');
    else setStatus(pending ? 'syncing' : 'synced');
  }
  function track(p) {
    pending++;
    refreshStatus();
    return p.then(() => { pending--; refreshStatus(); })
      .catch((e) => { pending--; console.error(e); setStatus('error', friendly(e)); });
  }
  window.addEventListener('online', refreshStatus);
  window.addEventListener('offline', refreshStatus);

  function friendly(e) {
    const code = (e && e.code) || '';
    const map = {
      'auth/invalid-credential': 'Wrong email or password.',
      'auth/wrong-password': 'Wrong email or password.',
      'auth/user-not-found': 'No account with that email. Create one instead.',
      'auth/invalid-email': "That email address doesn't look right.",
      'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
      'auth/weak-password': 'Use a password with at least 6 characters.',
      'auth/popup-closed-by-user': 'Sign-in window was closed before finishing.',
      'auth/cancelled-popup-request': 'Sign-in window was closed before finishing.',
      'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
      'auth/network-request-failed': 'No connection. Try again when you have signal.',
      'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
      'auth/unauthorized-domain': "Google sign-in isn't allowed on this web address yet.",
      'auth/operation-not-allowed': "That sign-in method isn't turned on in Firebase.",
      'permission-denied': "You don't have permission to change that.",
      'unavailable': 'No connection. Changes will sync when you have signal.',
    };
    return map[code] || (e && e.message ? e.message.replace(/^Firebase:\s*/, '') : 'Something went wrong.');
  }

  /* ---------- Auth ---------- */
  let booting = null;
  function boot() {
    if (!Live.configured()) return Promise.resolve();
    if (!booting) {
      booting = (async () => {
        const f = await Live.init();
        Cloud.f = f;
        f.authM.onAuthStateChanged(f.auth, (u) => onUser(u));
        await f.auth.authStateReady();
        onUser(f.auth.currentUser);
      })().catch((e) => { booting = null; console.error(e); setStatus('error', 'Could not connect to your account (no signal?).'); });
    }
    return booting;
  }

  function onUser(u) {
    if (!Cloud.f) return; // boot() calls this again once connected
    if (!u || u.isAnonymous) {
      if (Cloud.user) stopSync();
      Cloud.user = null;
      Cloud.state = 'signed-out';
      emit('auth');
      return;
    }
    const prev = Cloud.user && Cloud.user.uid;
    Cloud.user = {
      uid: u.uid,
      email: (u.email || '').toLowerCase(),
      name: u.displayName || (u.email || '').split('@')[0],
      verified: !!u.emailVerified,
      provider: (u.providerData[0] && u.providerData[0].providerId) || 'password',
    };
    Cloud.state = 'signed-in';
    try { localStorage.setItem(FLAG, '1'); } catch (e) { /* ignore */ }
    emit('auth');
    if (prev !== u.uid || !sync.tours) startSync();
  }

  async function signInGoogle() {
    await boot();
    const f = await Live.init();
    const { authM, auth } = f;
    const provider = new authM.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cur = auth.currentUser;
    try {
      if (cur && cur.isAnonymous) {
        // Keep the same account id, so live links made on this device stay editable.
        const res = await authM.linkWithPopup(cur, provider);
        onUser(res.user);
      } else {
        await authM.signInWithPopup(auth, provider);
      }
    } catch (e) {
      if (e.code === 'auth/credential-already-in-use') {
        await authM.signInWithCredential(auth, authM.GoogleAuthProvider.credentialFromError(e));
      } else throw e;
    }
  }

  async function signUpEmail(email, password, name) {
    await boot();
    const f = await Live.init();
    const { authM, auth } = f;
    const cur = auth.currentUser;
    let user;
    if (cur && cur.isAnonymous) {
      user = (await authM.linkWithCredential(cur, authM.EmailAuthProvider.credential(email, password))).user;
    } else {
      user = (await authM.createUserWithEmailAndPassword(auth, email, password)).user;
    }
    if (name) await authM.updateProfile(user, { displayName: name });
    try { await authM.sendEmailVerification(user); } catch (e) { /* not fatal */ }
    onUser(auth.currentUser);
  }

  async function signInEmail(email, password) {
    await boot();
    const f = await Live.init();
    await f.authM.signInWithEmailAndPassword(f.auth, email, password);
  }

  async function resetPassword(email) {
    await boot();
    const f = await Live.init();
    await f.authM.sendPasswordResetEmail(f.auth, email);
  }

  async function resendVerification() {
    await boot();
    const f = await Live.init();
    await f.authM.sendEmailVerification(f.auth.currentUser);
  }

  // After clicking the link in the verification email.
  async function refreshVerified() {
    await boot();
    const f = await Live.init();
    const u = f.auth.currentUser;
    if (!u) return false;
    await u.reload();
    await u.getIdToken(true);
    onUser(f.auth.currentUser);
    return f.auth.currentUser.emailVerified;
  }

  async function signOut() {
    await boot();
    const f = await Live.init();
    stopSync();
    // Tours stay in the account; take them off this device.
    Store.ownTours().filter((t) => t.cloud).map((t) => t.id).forEach((id) => Store.removeTourLocal(id));
    await f.authM.signOut(f.auth);
    try { localStorage.removeItem(FLAG); } catch (e) { /* ignore */ }
    setStatus('idle');
    emit('change', { tours: true });
  }

  /* ---------- Sync ---------- */
  const sync = { tours: null, invites: null, days: {}, admin: {}, toursLoaded: false };

  function startSync() {
    stopSync();
    const { fs, db } = Cloud.f;
    const u = Cloud.user;
    setStatus('syncing');
    sync.tours = fs.onSnapshot(
      fs.query(fs.collection(db, 'tours'), fs.where('memberUids', 'array-contains', u.uid)),
      { includeMetadataChanges: true },
      onToursSnap,
      (e) => setStatus('error', friendly(e)),
    );
    // Tours an admin opened (not a member of) keep syncing too.
    if (isAdmin()) Store.ownTours().filter((t) => t.admin).forEach((t) => watchAdminTour(t.id));
    if (u.email && u.verified) {
      sync.invites = fs.onSnapshot(
        fs.query(fs.collection(db, 'tours'), fs.where('invites', 'array-contains', u.email)),
        (snap) => snap.docs.forEach(acceptInvite),
        (e) => console.warn('invites', e),
      );
    }
  }

  function stopSync() {
    if (sync.tours) sync.tours();
    if (sync.invites) sync.invites();
    Object.values(sync.days).forEach((s) => s.unsub && s.unsub());
    Object.values(sync.admin).forEach((u) => u());
    sync.tours = null; sync.invites = null; sync.days = {}; sync.admin = {}; sync.toursLoaded = false;
  }

  function onToursSnap(snap) {
    const seen = new Set();
    let changed = false;
    snap.docs.forEach((doc) => {
      seen.add(doc.id);
      const data = doc.data();
      let t = Store.ownTour(doc.id);
      if (!t) {
        Store.addTourObject({ id: doc.id, name: data.name || 'Tour', days: [], cloud: true, syncHashes: {}, syncMeta: null });
        t = Store.ownTour(doc.id);
        changed = true;
      }
      if (!t.cloud) { t.cloud = true; t.syncHashes = t.syncHashes || {}; }
      if (t.admin) { t.admin = false; if (sync.admin[t.id]) { sync.admin[t.id](); delete sync.admin[t.id]; } }
      if (applyMeta(t, data)) changed = true;
      // Wait until the server has the tour before asking for its days (the rules check membership).
      if (!doc.metadata.hasPendingWrites) watchDays(t.id);
    });
    if (!snap.metadata.fromCache) {
      // Tours we had but no longer see: deleted by the owner, or we were removed.
      Store.ownTours().filter((t) => t.cloud && t.confirmed && !seen.has(t.id)).forEach((t) => {
        if (sync.days[t.id]) { sync.days[t.id].unsub(); delete sync.days[t.id]; }
        Store.removeTourLocal(t.id);
        U.toast(`"${t.name}" is no longer shared with you`);
        changed = true;
      });
      Store.ownTours().forEach((t) => { if (t.cloud && seen.has(t.id)) t.confirmed = true; });
      if (!sync.toursLoaded) {
        sync.toursLoaded = true;
        uploadLocalTours();
      }
      refreshStatus();
      emit('tours-synced'); // band docs keep their reader list in step with tour members
    }
    Store.saveQuiet();
    if (changed) emit('change', { tours: true });
  }

  function applyMeta(t, data) {
    const uid = Cloud.user.uid;
    const roster = JSON.stringify([t.ownerUid, t.members, t.invites]);
    t.ownerUid = data.ownerUid;
    t.members = data.members || {};
    t.invites = data.invites || [];
    t.role = (t.members[uid] && t.members[uid].role) || (t.admin ? 'admin' : 'editor');
    // Who's on the tour changed (invite sent or cancelled, someone joined or left): redraw Band & Crew.
    const rosterChanged = roster !== JSON.stringify([t.ownerUid, t.members, t.invites]);
    const remote = { name: data.name || '', live: data.live ? { id: data.live.id, opts: data.live.opts || {} } : null };
    const rh = Live.hash(stable(remote));
    const lh = metaHash(t);
    if (rh === lh) { t.syncMeta = rh; return rosterChanged; }
    const localChanged = lh !== t.syncMeta;
    if (localChanged && t.syncMeta) { schedulePush(); return rosterChanged; } // our unsent change wins
    t.name = remote.name;
    if (remote.live) {
      if (!t.live || t.live.id !== remote.live.id) t.live = { id: remote.live.id, opts: remote.live.opts, hash: null, syncedAt: null };
      else t.live.opts = remote.live.opts;
    } else delete t.live;
    t.syncMeta = rh;
    return true;
  }

  const retries = {};
  function watchDays(tourId) {
    if (sync.days[tourId]) return;
    const { fs, db } = Cloud.f;
    const st = { ready: false, unsub: null };
    sync.days[tourId] = st;
    st.unsub = fs.onSnapshot(fs.collection(db, 'tours', tourId, 'days'), (snap) => onDaysSnap(tourId, snap, st), (e) => {
      // A refused listener stops for good; start a fresh one shortly (e.g. tour was still being created).
      if (sync.days[tourId] === st) delete sync.days[tourId];
      const tries = (retries[tourId] = (retries[tourId] || 0) + 1);
      if (/permission-denied/.test(e.code || '')) {
        if (tries < 6) setTimeout(() => { if (Cloud.state === 'signed-in' && Store.ownTour(tourId)) watchDays(tourId); }, 1500 * tries);
      } else {
        setStatus('error', friendly(e));
        setTimeout(() => { if (Cloud.state === 'signed-in' && Store.ownTour(tourId)) watchDays(tourId); }, 5000);
      }
    });
  }

  function replaceInPlace(local, remote) {
    // Keep the same object so any screen showing this day keeps editing the right thing.
    const route = local.route;
    Object.keys(local).forEach((k) => { delete local[k]; });
    Object.assign(local, remote);
    if (route) local.route = route;
  }

  function reconcile(t, doc) {
    if ((t.deletedDayIds || []).includes(doc.id)) return false;
    const data = doc.data();
    let remote;
    try { remote = Store.normalizeDay(JSON.parse(data.data)); } catch (e) { return false; }
    remote.id = doc.id;
    remote.updatedAt = data.updatedAt || 0;
    const rh = dayHash(remote);
    const local = t.days.find((d) => d.id === doc.id);
    if (!local) { t.days.push(remote); t.syncHashes[doc.id] = rh; return true; }
    const lh = dayHash(local);
    if (lh === rh) { t.syncHashes[doc.id] = rh; return false; }
    const localChanged = lh !== t.syncHashes[doc.id];
    if (localChanged && t.syncHashes[doc.id]) { schedulePush(); return false; } // our unsent edit wins
    replaceInPlace(local, remote);
    t.syncHashes[doc.id] = rh;
    return true;
  }

  function onDaysSnap(tourId, snap, st) {
    const t = Store.ownTour(tourId);
    if (!t) return;
    retries[tourId] = 0;
    t.syncHashes = t.syncHashes || {};
    const changed = [];
    if (!st.ready) {
      const remoteIds = new Set();
      snap.docs.forEach((doc) => { remoteIds.add(doc.id); if (reconcile(t, doc)) changed.push(doc.id); });
      t.days.slice().forEach((d) => {
        if (remoteIds.has(d.id)) return;
        // Synced before and untouched here: someone deleted it. Otherwise it's new on this device.
        if (t.syncHashes[d.id] && dayHash(d) === t.syncHashes[d.id]) {
          t.days = t.days.filter((x) => x.id !== d.id);
          delete t.syncHashes[d.id];
          changed.push(d.id);
        }
      });
      st.ready = true;
      schedulePush(0);
    } else {
      snap.docChanges().forEach((ch) => {
        if (ch.type === 'removed') {
          const d = t.days.find((x) => x.id === ch.doc.id);
          if (d && dayHash(d) === t.syncHashes[d.id]) {
            t.days = t.days.filter((x) => x.id !== d.id);
            changed.push(d.id);
          }
          delete t.syncHashes[ch.doc.id];
          if (d) schedulePush();
        } else if (reconcile(t, ch.doc)) changed.push(ch.doc.id);
      });
    }
    Store.saveQuiet();
    if (changed.length) emit('change', { tourId, dayIds: changed });
  }

  let pushTimer = null;
  const uploading = new Set();
  function schedulePush(ms) {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushPass, ms == null ? 800 : ms);
  }

  function pushPass() {
    if (Cloud.state !== 'signed-in' || !Cloud.f) return;
    const { fs, db } = Cloud.f;
    const uid = Cloud.user.uid;
    let any = false;
    // While signed in, tours on this device that get dates are saved to the account too.
    if (sync.toursLoaded) {
      Store.ownTours().filter((t) => !t.cloud && !t.uploadBlocked && !uploading.has(t.id) && t.days.length).forEach((t) => {
        uploading.add(t.id);
        uploadTour(t).catch((e) => console.warn('upload', e)).finally(() => uploading.delete(t.id));
      });
    }
    Store.ownTours().filter((t) => t.cloud).forEach((t) => {
      const st = sync.days[t.id];
      if (!st || !st.ready) return;
      t.syncHashes = t.syncHashes || {};
      t.days.forEach((d) => {
        const h = dayHash(d);
        if (h === t.syncHashes[d.id]) return;
        d.updatedAt = Date.now();
        track(fs.setDoc(fs.doc(db, 'tours', t.id, 'days', d.id), { data: JSON.stringify(cloudDay(d)), updatedAt: d.updatedAt, by: uid }));
        t.syncHashes[d.id] = h;
        any = true;
      });
      (t.deletedDayIds || []).forEach((id) => {
        track(fs.deleteDoc(fs.doc(db, 'tours', t.id, 'days', id)));
        ShowFlyer.forget(t.id, id);
        delete t.syncHashes[id];
        any = true;
      });
      t.deletedDayIds = [];
      const mh = metaHash(t);
      if (mh !== t.syncMeta) {
        const m = metaOf(t);
        track(fs.updateDoc(fs.doc(db, 'tours', t.id), { name: m.name, live: m.live, updatedAt: fs.serverTimestamp() }));
        t.syncMeta = mh;
        any = true;
      }
    });
    if (any) Store.saveQuiet();
  }

  Store.onPersist(() => { if (Cloud.state === 'signed-in') schedulePush(); });

  /* ---------- Tours: upload, members, delete ---------- */
  async function uploadTour(t) {
    const { fs, db } = Cloud.f;
    const u = Cloud.user;
    const members = { [u.uid]: { role: 'owner', email: u.email, name: u.name } };
    const live = t.live ? { id: t.live.id, opts: t.live.opts || {} } : null;
    try {
      await fs.setDoc(fs.doc(db, 'tours', t.id), {
        name: t.name || 'Tour', ownerUid: u.uid, memberUids: [u.uid], members, invites: [], live,
        createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp(),
      });
    } catch (e) {
      // Same tour id already in someone else's account (e.g. imported from their backup).
      t.uploadBlocked = true;
      Store.saveQuiet();
      throw e;
    }
    Object.assign(t, { cloud: true, ownerUid: u.uid, members, invites: [], role: 'owner', syncHashes: {}, deletedDayIds: [], confirmed: true });
    t.syncMeta = metaHash(t);
    t.days.forEach((d) => {
      d.updatedAt = Date.now();
      track(fs.setDoc(fs.doc(db, 'tours', t.id, 'days', d.id), { data: JSON.stringify(cloudDay(d)), updatedAt: d.updatedAt, by: u.uid }));
      t.syncHashes[d.id] = dayHash(d);
    });
    // Let any band member update a live link this device already made.
    if (t.live) fs.updateDoc(fs.doc(db, 'liveTours', t.live.id), { tourId: t.id }).catch(() => {});
    Store.saveQuiet();
    emit('change', { tours: true });
  }

  async function uploadLocalTours() {
    const local = Store.ownTours().filter((t) => !t.cloud && !t.uploadBlocked && !uploading.has(t.id) && t.days.length);
    let n = 0;
    for (const t of local) {
      uploading.add(t.id);
      try { await uploadTour(t); n++; } catch (e) { console.warn('upload', t.name, e); }
      uploading.delete(t.id);
    }
    if (n) U.toast(`Saved ${n} tour${n === 1 ? '' : 's'} to your account`);
  }

  async function acceptInvite(doc) {
    const { fs } = Cloud.f;
    const u = Cloud.user;
    const data = doc.data();
    if ((data.memberUids || []).includes(u.uid)) return;
    try {
      await fs.updateDoc(doc.ref, {
        memberUids: fs.arrayUnion(u.uid),
        invites: fs.arrayRemove(u.email),
        [`members.${u.uid}`]: { role: 'editor', email: u.email, name: u.name },
      });
      U.toast(`You've joined "${data.name || 'a tour'}"`);
    } catch (e) { console.warn('accept invite', e); }
  }

  const tourRef = (t) => Cloud.f.fs.doc(Cloud.f.db, 'tours', t.id);

  // A tidy email for an invite, or an error saying why not.
  function checkInvite(t, email) {
    email = String(email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("That email address doesn't look right.");
    const already = Object.values(t.members || {}).some((m) => m.email === email);
    if (already) throw new Error('They are already on this tour.');
    if ((t.invites || []).includes(email)) throw new Error('They are already invited to this tour.');
    const v = window.Viewers && Viewers.of(t.id);
    if (v && (v.invites.includes(email) || Object.values(v.people).some((m) => String(m.email).toLowerCase() === email))) {
      throw new Error('They are already a viewer on this tour. Remove them first to change that.');
    }
    return email;
  }
  async function invite(t, email) {
    email = checkInvite(t, email);
    await Cloud.f.fs.updateDoc(tourRef(t), { invites: Cloud.f.fs.arrayUnion(email) });
  }
  // The rules let only the owner (or admin) change who's on a tour; editors can only invite.
  const managesMembers = (t) => t.role === 'owner' || isAdmin();

  // People on my other tours who aren't on this one or invited to it yet: [{ uid, name, email }].
  function knownPeople(t) {
    const viewers = (id) => (window.Viewers && Viewers.of(id)) || { uids: [], people: {}, invites: [] };
    const here = new Set([Cloud.user.uid, ...Object.keys(t.members || {}), ...viewers(t.id).uids]);
    const invited = new Set([...(t.invites || []), ...viewers(t.id).invites].map((x) => x.toLowerCase()));
    const found = new Map();
    Store.ownTours().filter((x) => x.cloud && !x.admin && x.id !== t.id).forEach((x) => {
      [...Object.entries(x.members || {}), ...Object.entries(viewers(x.id).people)].forEach(([uid, m]) => {
        const p = found.get(uid) || { uid, name: '', email: '' };
        found.set(uid, { uid, name: p.name || m.name || '', email: p.email || m.email || '' });
      });
    });
    return [...found.values()]
      .filter((p) => !here.has(p.uid) && (p.name || p.email) && !invited.has(p.email.toLowerCase()) && (p.email || managesMembers(t)))
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, undefined, { sensitivity: 'base' }));
  }
  // Resolves to 'added', or 'invited' when I can only invite.
  async function addPerson(t, uid) {
    const p = knownPeople(t).find((x) => x.uid === uid);
    if (!p) throw new Error('They are already on this tour.');
    if (!managesMembers(t)) { await invite(t, p.email); return 'invited'; }
    const { fs } = Cloud.f;
    await fs.updateDoc(tourRef(t), { memberUids: fs.arrayUnion(uid), [`members.${uid}`]: { role: 'editor', email: p.email, name: p.name } });
    return 'added';
  }
  async function cancelInvite(t, email) {
    await Cloud.f.fs.updateDoc(tourRef(t), { invites: Cloud.f.fs.arrayRemove(email) });
  }
  async function removeMember(t, uid) {
    const { fs } = Cloud.f;
    await fs.updateDoc(tourRef(t), { memberUids: fs.arrayRemove(uid), [`members.${uid}`]: fs.deleteField() });
  }
  async function leaveTour(t) {
    await removeMember(t, Cloud.user.uid);
    if (sync.days[t.id]) { sync.days[t.id].unsub(); delete sync.days[t.id]; }
    Store.removeTourLocal(t.id);
    emit('change', { tours: true });
  }
  async function deleteTourCloud(t) {
    const { fs, db } = Cloud.f;
    if (sync.days[t.id]) { sync.days[t.id].unsub(); delete sync.days[t.id]; }
    const days = await fs.getDocs(fs.collection(db, 'tours', t.id, 'days'));
    await Promise.all(days.docs.map((d) => fs.deleteDoc(d.ref)));
    await Promise.all([ShowFlyer.TOUR, ...days.docs].map((d) => ShowFlyer.forget(t.id, d.id)));
    await Memories.removeAll(t.id);
    if (t.live) await fs.deleteDoc(fs.doc(db, 'liveTours', t.live.id)).catch(() => {});
    await fs.deleteDoc(fs.doc(db, 'tourViews', t.id)).catch(() => {}); // before the tour: the rules check who's on it
    await fs.deleteDoc(tourRef(t));
    Store.removeTourLocal(t.id);
    emit('change', { tours: true });
  }

  /* ---------- Admin: see and edit every tour ---------- */
  function watchAdminTour(tourId) {
    if (sync.admin[tourId] || !Cloud.f) return;
    const { fs, db } = Cloud.f;
    sync.admin[tourId] = fs.onSnapshot(fs.doc(db, 'tours', tourId), (doc) => {
      const t = Store.ownTour(tourId);
      if (!t) return;
      if (!doc.exists()) {
        if (doc.metadata.fromCache) return;
        closeAdminTour(t);
        U.toast(`"${t.name}" was deleted by its owner`);
        return;
      }
      const changed = applyMeta(t, doc.data());
      if (!doc.metadata.hasPendingWrites) watchDays(tourId);
      Store.saveQuiet();
      if (changed) emit('change', { tours: true });
    }, (e) => setStatus('error', friendly(e)));
  }

  function listAllTours(onData, onError) {
    const { fs, db } = Cloud.f;
    return fs.onSnapshot(fs.collection(db, 'tours'), (snap) => {
      onData(snap.docs.map((d) => Object.assign({ id: d.id }, d.data())));
    }, onError);
  }

  function openAsAdmin(tourId, name) {
    let t = Store.ownTour(tourId);
    if (!t) {
      Store.addTourObject({ id: tourId, name: name || 'Tour', days: [], cloud: true, admin: true, syncHashes: {}, syncMeta: null });
      t = Store.ownTour(tourId);
    }
    if (t.admin) watchAdminTour(tourId);
    Store.setTour(tourId);
    return t;
  }

  function closeAdminTour(t) {
    if (sync.admin[t.id]) { sync.admin[t.id](); delete sync.admin[t.id]; }
    if (sync.days[t.id]) { sync.days[t.id].unsub(); delete sync.days[t.id]; }
    Store.removeTourLocal(t.id);
    emit('change', { tours: true });
  }

  // Everyone on any tour I'm on (not tours the admin merely opened): who can read band-wide
  // things I add (Band Docs, songs).
  function bandUids() {
    const s = new Set([Cloud.user.uid]);
    Store.ownTours().filter((t) => t.cloud && !t.admin && t.members).forEach((t) => Object.keys(t.members).forEach((u) => s.add(u)));
    return [...s].sort();
  }

  Object.assign(Cloud, {
    isAdmin, bandUids, listAllTours, openAsAdmin, closeAdminTour,
    isElectron,
    boot, signInGoogle, signUpEmail, signInEmail, resetPassword, resendVerification, refreshVerified, signOut,
    uploadTour, invite, checkInvite, knownPeople, addPerson, cancelInvite, removeMember, leaveTour, deleteTourCloud, friendly,
    syncNow: () => schedulePush(0),
    toursReady: () => sync.toursLoaded,
    daysReady: (id) => !!(sync.days[id] && sync.days[id].ready),
  });
  window.Cloud = Cloud;

  // Reconnect automatically if this device was signed in before.
  try { if (localStorage.getItem(FLAG)) boot(); } catch (e) { /* ignore */ }
})();
