/* Live share links via Firebase (Firestore + anonymous sign-in).
 *
 * The device that creates a link owns it and pushes every change; anyone with the link
 * gets a read-only view that updates in real time. Data lives in Firestore at
 * liveTours/<random id> as { owner, name, data (JSON string), updatedAt }.
 * Security rules (firestore.rules) only let the owning device write, and nobody can list links. */
(function () {
  const SDK = 'https://www.gstatic.com/firebasejs/12.6.0/';
  const COLL = 'liveTours';
  let fb = null;
  let fbLoading = null;

  const status = { state: 'idle', at: null, error: null };

  function configured() {
    const c = window.FIREBASE_CONFIG;
    return !!(c && c.apiKey && c.projectId);
  }

  function init() {
    if (fb) return Promise.resolve(fb);
    if (!configured()) return Promise.reject(new Error('not-configured'));
    if (!fbLoading) {
      fbLoading = Promise.all([
        import(SDK + 'firebase-app.js'),
        import(SDK + 'firebase-firestore.js'),
        import(SDK + 'firebase-auth.js'),
      ]).then(([appM, fs, authM]) => {
        const app = appM.initializeApp(window.FIREBASE_CONFIG);
        let db;
        // Keep a copy of synced tours on the device so the app works (and queues edits) with no signal.
        try { db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }); }
        catch (e) { db = fs.getFirestore(app); }
        fb = { app, fs, authM, db, auth: authM.getAuth(app) };
        appCheck(app); // not awaited: App Check only guards the AI features
        return fb;
      }).catch((e) => { fbLoading = null; throw e; });
    }
    return fbLoading;
  }

  // App Check (reCAPTCHA Enterprise, now "Fraud Defense") proves AI requests come from this site. Firebase enforces it for
  // AI Logic from 2027-01-21. The desktop app (1.7+) loads the site, so it works there too; only the
  // bundled file:// fallback (first launch with no connection) can't, since reCAPTCHA needs the domain.
  // On localhost the SDK uses a debug token instead: it prints one to the console, which must be
  // added in Firebase console → App Check → Apps → Manage debug tokens.
  let appCheckReady = null;
  function appCheck(app) {
    const key = window.RECAPTCHA_SITE_KEY;
    if (!key || location.protocol === 'file:') return null;
    if (!appCheckReady) {
      if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
      appCheckReady = import(SDK + 'firebase-app-check.js')
        .then((m) => m.initializeAppCheck(app, { provider: new m.ReCaptchaEnterpriseProvider(key), isTokenAutoRefreshEnabled: true }))
        .catch((e) => { console.warn('App Check', e); return null; });
    }
    return appCheckReady;
  }

  async function user() {
    const f = await init();
    await f.auth.authStateReady();
    if (f.auth.currentUser) return f.auth.currentUser;
    return (await f.authM.signInAnonymously(f.auth)).user;
  }

  function newId() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(22));
    return Array.from(bytes, (b) => chars[b % chars.length]).join('');
  }

  function hash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36) + ':' + str.length;
  }

  function dataFor(tour) {
    return JSON.stringify(Share.payload(tour, Store.ownSettings(), tour.live.opts));
  }

  function setStatus(state, error) {
    status.state = state;
    status.error = error || null;
    if (state === 'synced') status.at = Date.now();
    window.dispatchEvent(new CustomEvent('live-status'));
  }

  function linkFor(tour) {
    return tour.live ? Share.base() + '#/live/' + tour.live.id : null;
  }

  function friendlyError(e) {
    const code = (e && (e.code || e.message)) || '';
    if (code === 'not-configured') return 'Live sharing isn\'t set up yet (Firebase settings missing).';
    if (/permission-denied/.test(code)) return 'This link was made on another device or account, so it can\'t be updated from here. Sign in to the account that has this tour, or make a new link.';
    if (/admin-restricted|operation-not-allowed/.test(code)) return 'Anonymous sign-in is turned off in Firebase. Turn it on under Authentication → Sign-in method.';
    if (/unavailable|network|Failed to fetch|offline/i.test(code)) return 'No connection — changes will upload when you\'re back online.';
    return 'Couldn\'t update the live link (' + code + ').';
  }

  async function write(tour, data, create) {
    const u = await user();
    const f = await init();
    const ref = f.fs.doc(f.db, COLL, tour.live.id);
    const fields = { name: tour.name || 'Tour', data, updatedAt: f.fs.serverTimestamp() };
    if (create) {
      // Tours kept in an account record which tour they belong to, so any editor can update the link.
      await f.fs.setDoc(ref, Object.assign({ owner: u.uid }, tour.cloud ? { tourId: tour.id } : {}, fields));
    } else {
      try { await f.fs.updateDoc(ref, fields); }
      catch (e) {
        if (!/not-found/.test(e.code || '')) throw e;
        await f.fs.setDoc(ref, Object.assign({ owner: u.uid }, tour.cloud ? { tourId: tour.id } : {}, fields));
      }
    }
    tour.live.hash = hash(data);
    tour.live.syncedAt = Date.now();
  }

  async function start(tour, opts) {
    setStatus('syncing');
    tour.live = { id: newId(), opts: Object.assign({}, opts), hash: null, syncedAt: null };
    try {
      await write(tour, dataFor(tour), true);
      Store.save(true);
      setStatus('synced');
      return linkFor(tour);
    } catch (e) {
      delete tour.live;
      setStatus('error', friendlyError(e));
      throw e;
    }
  }

  async function stop(tour) {
    if (!tour.live) return;
    const id = tour.live.id;
    try {
      const f = await init();
      await user();
      await f.fs.deleteDoc(f.fs.doc(f.db, COLL, id));
    } catch (e) { /* if it can't be deleted (offline/other device) we still stop updating it */ }
    delete tour.live;
    Store.save(true);
    setStatus('idle');
  }

  // Push any tours whose shared content changed since the last upload.
  let syncing = false, again = false;
  async function syncAll() {
    if (syncing) { again = true; return; }
    const tours = Store.ownTours().filter((t) => t.live);
    if (!tours.length) return;
    syncing = true;
    let changed = false;
    try {
      for (const t of tours) {
        const data = dataFor(t);
        if (hash(data) === t.live.hash) continue;
        setStatus('syncing');
        await write(t, data);
        changed = true;
      }
      if (changed) Store.save(true);
      setStatus('synced');
    } catch (e) {
      setStatus(/unavailable|network|fetch|offline/i.test(e.code || e.message || '') ? 'offline' : 'error', friendlyError(e));
    } finally {
      syncing = false;
      if (again) { again = false; scheduleSync(); }
    }
  }
  const scheduleSync = U.debounce(syncAll, 2500);

  // Viewer side: follow a live tour.
  async function subscribe(id, onData, onError) {
    const f = await init();
    return f.fs.onSnapshot(f.fs.doc(f.db, COLL, id), (snap) => {
      if (!snap.exists()) { onData(null); return; }
      const d = snap.data();
      try {
        onData({ payload: JSON.parse(d.data), updatedAt: d.updatedAt ? d.updatedAt.toMillis() : null });
      } catch (e) { onError(e); }
    }, onError);
  }

  const Live = {
    sdk: SDK,
    appCheckReady: () => appCheckReady || Promise.resolve(null),
    init,
    hash,
    viewing: null,      // id of the tour being viewed (viewer mode), else null
    kind: 'live',       // 'live' = a live link, 'view' = a tour I'm a viewer on
    memories: false,    // viewing a tour that lets its viewers into Memories
    status,
    configured, start, stop, subscribe, linkFor, friendlyError,
    syncNow: syncAll,
  };
  window.Live = Live;

  Store.onPersist(() => { if (Store.ownTours().some((t) => t.live)) scheduleSync(); });
  window.addEventListener('online', () => { if (Store.ownTours().some((t) => t.live)) syncAll(); });
  // Catch up on anything edited while offline last time.
  setTimeout(() => { if (Store.ownTours().some((t) => t.live)) syncAll(); }, 1500);
})();
