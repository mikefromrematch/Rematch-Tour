/* Band Docs: rider, stage plot, input list, W-9 and any other files the band hands out.
 *
 * Files live in Firestore (Cloud Storage isn't on the free plan), split into chunks:
 *   bandDocs/{id}                     kind, title, file {name, mime, size, chunks, ver, enc?}, content, ownerUid,
 *                                     memberUids (who can read), publicId, updatedAt, updatedBy
 *   bandDocs/{id}/chunks/{ver}_{i}    { data: Bytes }
 *   publicDocs/{publicId}             { docId, by } lookup for venue links (get only, never list)
 *
 * An upload writes its chunks under a new version id first and only then points the metadata at
 * them, so nobody ever opens a half-uploaded file. Docs are shared with everyone on any of the
 * uploader's tours: the uploader's device keeps memberUids up to date.
 *
 * `content` (rider, input list and stage plot only) is the version edited in the app, as JSON with `at` (ms) and
 * `by`. Venue links open it if it's there, else the file. The input list's and stage plot's live here (InputList, StagePlot);
 * the rider's is a copy of the newest bandRider, so signed-out venues can read it (syncRider).
 *
 * The W-9 is encrypted in the browser before upload (PBKDF2-SHA256 → AES-GCM-256). Only the
 * ciphertext and {salt, iv, iter} are stored; the password and key never leave the device. */
(function () {
  const SLOTS = [
    { kind: 'rider', title: 'Rider', icon: '📄', venue: true, edit: true },
    { kind: 'stageplot', title: 'Stage plot', icon: '🎛', venue: true, edit: true },
    { kind: 'inputlist', title: 'Input list', icon: '🎚', venue: true, edit: true },
    { kind: 'w9', title: 'W-9', icon: '🔒', secret: true },
  ];
  const slot = (kind) => SLOTS.find((s) => s.kind === kind) || { kind: 'other', title: 'Other', icon: '📎' };
  const MAX = 10 * 1024 * 1024;
  const CHUNK = 900 * 1024;           // under Firestore's 1 MiB document limit
  const ITER = 600000;
  const MIN_PW = 10;
  const e = U.esc;

  const state = {
    uid: null, unsub: null, docs: [], loaded: false, error: null,
    uploads: [],                       // [{key, name, done, total}]
    pub: null,                         // public page: {pid, status, doc, error}
  };
  const plain = new Map();             // docId -> {ver, blob}: opened files (not the W-9) for this session
  const tried = new Map();             // syncRider: docId -> at, so a refused write isn't repeated for ever
  let hadRider = false;                // is there a band rider, as last drawn?
  const emit = () => window.dispatchEvent(new CustomEvent('docs'));

  /* ---------- Helpers ---------- */
  function rid(n) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    return Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => chars[b % chars.length]).join('');
  }
  function fmtSize(n) {
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    return Math.max(1, Math.round(n / 1024)) + ' KB';
  }
  function fmtWhen(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function mimeOf(file) {
    if (file.type) return file.type;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    return { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic' }[ext] || '';
  }
  const b64 = (u8) => btoa(String.fromCharCode(...u8));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const canShareFiles = () => {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })); }
    catch (x) { return false; }
  };
  const fs = () => Cloud.f.fs;
  const db = () => Cloud.f.db;
  const docRef = (id) => fs().doc(db(), 'bandDocs', id);

  /* ---------- W-9 encryption ---------- */
  async function deriveKey(password, salt, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(bytes, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, ITER);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
    return { bytes: ct, enc: { algo: 'PBKDF2-SHA256/AES-GCM-256', salt: b64(salt), iv: b64(iv), iter: ITER } };
  }
  async function decrypt(bytes, enc, password) {
    const key = await deriveKey(password, unb64(enc.salt), enc.iter);
    try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(enc.iv) }, key, bytes)); }
    catch (x) { throw new Error('Wrong password.'); }
  }

  /* ---------- Sync ---------- */
  function start() {
    if (!window.Cloud || Cloud.state !== 'signed-in' || !Cloud.f) return stop();
    const uid = Cloud.user.uid;
    if (state.unsub && state.uid === uid) return;
    stop();
    state.uid = uid;
    state.unsub = fs().onSnapshot(
      fs().query(fs().collection(db(), 'bandDocs'), fs().where('memberUids', 'array-contains', uid)),
      (snap) => {
        state.docs = snap.docs.map((d) => {
          const x = d.data({ serverTimestamps: 'estimate' });
          return Object.assign({ id: d.id }, x, { updatedMs: x.updatedAt && x.updatedAt.toMillis ? x.updatedAt.toMillis() : 0 });
        });
        state.loaded = true;
        state.error = null;
        syncMembers();
        syncRider();
        emit();
      },
      (err) => { state.error = Cloud.friendly(err); state.loaded = true; emit(); },
    );
  }
  function stop() {
    if (state.unsub) state.unsub();
    Object.assign(state, { uid: null, unsub: null, docs: [], loaded: false, error: null });
    plain.clear();
    tried.clear();
    hadRider = false;
  }

  // Keep "who can read" on my docs in step with my tours.
  function syncMembers() {
    if (!state.unsub || !Cloud.toursReady || !Cloud.toursReady()) return;
    const want = Cloud.bandUids();
    state.docs.filter((d) => d.ownerUid === state.uid).forEach((d) => {
      const have = [...(d.memberUids || [])].sort();
      if (have.join() === want.join()) return;
      fs().updateDoc(docRef(d.id), { memberUids: want }).catch((x) => console.warn('doc members', x));
    });
  }

  const parse = (d) => { try { return JSON.parse(d.content) || {}; } catch (x) { return {}; } };
  const myName = () => { const u = Cloud.user; return u.name || String(u.email || '').split('@')[0]; }; // never the email: venue links can read this
  const updated = (c) => (c.at && Number.isFinite(c.at) ? `Updated ${e(fmtWhen(c.at))}${c.by ? ` by ${e(c.by)}` : ''}` : 'Updated just now');
  // The record a box edits: the newest one of its kind.
  const byNew = (a, b) => b.updatedMs - a.updatedMs;
  const first = (kind) => state.docs.filter((d) => d.kind === kind).sort(byNew)[0] || null;
  const edited = (d, kind) => (kind === 'rider' ? !!Rider.published() : !!(d && d.content));

  // Rider records follow the band rider, whoever saved it and with whichever version of the app.
  // Only ever with something newer, so two devices can't keep undoing each other.
  function syncRider() {
    const r = Rider.published();
    if (!r || !state.unsub) return;
    state.docs.filter((d) => d.kind === 'rider').forEach((d) => {
      if ((Number(parse(d).at) || 0) >= r.at || tried.get(d.id) === r.at) return;
      tried.set(d.id, r.at);
      fs().updateDoc(docRef(d.id), { content: r.content }).catch((x) => console.warn('rider link', x));
    });
  }
  window.addEventListener('rider', () => {
    syncRider();
    if (hadRider !== !!Rider.published()) { hadRider = !hadRider; emit(); }   // the box gains its venue link
  });

  window.addEventListener('cloud', (ev) => {
    const t = ev.detail.type;
    if (t === 'auth') { start(); emit(); }
    else if (t === 'tours-synced' || t === 'change') syncMembers();
  });

  /* ---------- Upload / delete / venue link ---------- */
  function progress() {
    const el = document.getElementById('doc-uploads');
    if (el) el.innerHTML = uploadsHTML();
  }

  function record(kind, title) {
    const now = fs().serverTimestamp();
    return {
      kind, title: title || slot(kind).title, ownerUid: Cloud.user.uid, memberUids: Cloud.bandUids(), file: null, publicId: null,
      createdAt: now, updatedAt: now, updatedBy: { uid: Cloud.user.uid, name: myName() },
    };
  }
  const newRef = () => fs().doc(fs().collection(db(), 'bandDocs'));

  // The edited version. updatedAt stays the file's: the content has its own `at`.
  const saveContent = (d, kind, content) => (d ? fs().updateDoc(docRef(d.id), { content })
    : fs().setDoc(newRef(), Object.assign(record(kind), { content })));
  async function removeContent(d) {
    const b = fs().writeBatch(db());
    const off = d.publicId && !d.file;   // nothing left for the link to open
    b.update(docRef(d.id), Object.assign({ content: fs().deleteField() }, off ? { publicId: null } : {}));
    if (off) b.delete(fs().doc(db(), 'publicDocs', d.publicId));
    await b.commit();
  }
  // Just the uploaded file; the edited version and the link stay.
  async function removeFile(d) {
    const old = d.file;
    await fs().updateDoc(docRef(d.id), { file: null });
    plain.delete(d.id);
    for (let i = 0; i < old.chunks; i++) fs().deleteDoc(fs().doc(docRef(d.id), 'chunks', `${old.ver}_${i}`)).catch(() => {});
  }

  async function upload({ kind, docId, file, title, password }) {
    const mime = mimeOf(file);
    if (!(mime === 'application/pdf' || mime.startsWith('image/'))) throw new Error('Use a PDF or an image (JPG, PNG…).');
    if (file.size > MAX) throw new Error(`That file is ${fmtSize(file.size)}. The limit is 10 MB.`);
    if (kind === 'w9' && (!password || password.length < MIN_PW)) throw new Error(`Use a password with at least ${MIN_PW} characters.`);
    const { Bytes, serverTimestamp } = fs();
    const u = Cloud.user;
    const job = { key: rid(6), name: file.name, done: 0, total: 1 };
    state.uploads.push(job); progress();
    try {
      let bytes = new Uint8Array(await file.arrayBuffer());
      let enc = null;
      if (kind === 'w9') ({ bytes, enc } = await encrypt(bytes, password));
      const ver = rid(10);
      const n = Math.max(1, Math.ceil(bytes.length / CHUNK));
      job.total = n + 1; progress();
      const by = { uid: u.uid, name: myName() };
      let d = docId && state.docs.find((x) => x.id === docId);
      let ref;
      if (d) ref = docRef(d.id);
      else {
        // A new slot: create the (empty) record first so the rules can check who may add chunks.
        ref = newRef();
        await fs().setDoc(ref, record(kind, title));
      }
      await Promise.all(Array.from({ length: n }, (_, i) =>
        fs().setDoc(fs().doc(ref, 'chunks', `${ver}_${i}`), { data: Bytes.fromUint8Array(bytes.subarray(i * CHUNK, (i + 1) * CHUNK)) })
          .then(() => { job.done++; progress(); })));
      const meta = { name: file.name, mime, size: file.size, chunks: n, ver };
      if (enc) meta.enc = enc;
      const fields = { file: meta, updatedAt: serverTimestamp(), updatedBy: by };
      if (title && d && title !== d.title) fields.title = title;
      await fs().updateDoc(ref, fields);
      plain.delete(ref.id);
      // Remove the version this one replaced.
      const old = d && d.file;
      if (old && old.ver !== ver) {
        for (let i = 0; i < old.chunks; i++) fs().deleteDoc(fs().doc(ref, 'chunks', `${old.ver}_${i}`)).catch(() => {});
      }
      return ref.id;
    } finally {
      state.uploads = state.uploads.filter((x) => x !== job); progress();
    }
  }

  async function remove(d) {
    const { getDocs, collection, deleteDoc, writeBatch, doc } = fs();
    const ref = docRef(d.id);
    const chunks = await getDocs(collection(ref, 'chunks'));
    await Promise.all(chunks.docs.map((c) => deleteDoc(c.ref)));
    const b = writeBatch(db());
    if (d.publicId) b.delete(doc(db(), 'publicDocs', d.publicId));
    b.delete(ref);
    await b.commit();
    plain.delete(d.id);
  }

  // d is null for an edited rider with no record yet: turning its link on makes one.
  async function setPublic(d, on, kind) {
    const { writeBatch, doc, serverTimestamp } = fs();
    const b = writeBatch(db());
    if (!d) {
      const r = kind === 'rider' && Rider.published();
      if (!on || !r) return;
      const ref = newRef(), pid = rid(22);
      b.set(ref, Object.assign(record(kind), { content: r.content, publicId: pid }));
      b.set(doc(db(), 'publicDocs', pid), { docId: ref.id, by: Cloud.user.uid, createdAt: serverTimestamp() });
      await b.commit();
      return;
    }
    if (d.publicId) b.delete(doc(db(), 'publicDocs', d.publicId));
    if (on) {
      const pid = rid(22);
      b.update(docRef(d.id), { publicId: pid });
      b.set(doc(db(), 'publicDocs', pid), { docId: d.id, by: Cloud.user.uid, createdAt: serverTimestamp() });
    } else b.update(docRef(d.id), { publicId: null });
    await b.commit();
  }

  const publicLink = (d) => (d.publicId ? Share.base() + '#/doc/' + d.publicId : null);

  // Venue links that are on (for the advance email): newest of each venue slot.
  function venueLinks() {
    return SLOTS.filter((s) => s.venue).map((s) => {
      const d = state.docs.filter((x) => x.kind === s.kind && (x.file || x.content) && x.publicId).sort((a, b) => b.updatedMs - a.updatedMs)[0];
      return d ? { kind: s.kind, title: s.title, url: publicLink(d) } : null;
    }).filter(Boolean);
  }

  /* ---------- Reading files ---------- */
  async function fetchBytes(id, f) {
    const f0 = await Live.init();
    const parts = await Promise.all(Array.from({ length: f.chunks }, async (_, i) => {
      const s = await f0.fs.getDoc(f0.fs.doc(f0.db, 'bandDocs', id, 'chunks', `${f.ver}_${i}`));
      if (!s.exists()) throw new Error('Part of this file is missing. Try again in a minute, or upload it again.');
      return s.data().data.toUint8Array();
    }));
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let at = 0;
    parts.forEach((p) => { out.set(p, at); at += p.length; });
    return out;
  }

  async function load(d, password) {
    const f = d.file;
    if (!f) throw new Error('No file yet.');
    if (!f.enc) {
      const c = plain.get(d.id);
      if (c && c.ver === f.ver) return c.blob;
    }
    let bytes = await fetchBytes(d.id, f);
    if (f.enc) bytes = await decrypt(bytes, f.enc, password);
    const blob = new Blob([bytes], { type: f.mime });
    if (!f.enc) plain.set(d.id, { ver: f.ver, blob });
    return blob;
  }

  // An uploaded file, for the AI readers.
  const asFile = async (d) => new File([await load(d)], d.file.name, { type: d.file.mime });

  function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  async function shareBlob(blob, name, title) {
    const file = new File([blob], name, { type: blob.type });
    await navigator.share({ files: [file], title });
  }

  /* ---------- Viewer / password modal ---------- */
  const modal = { el: null, d: null, url: null, blob: null, after: null, busy: false };

  function closeModal() {
    if (modal.url) URL.revokeObjectURL(modal.url);
    if (modal.el) modal.el.remove();
    Object.assign(modal, { el: null, d: null, url: null, blob: null, after: null, busy: false });
    document.body.classList.remove('modal-open');
  }

  function showModal(html) {
    if (!modal.el) {
      modal.el = document.createElement('div');
      modal.el.className = 'modal';
      modal.el.addEventListener('click', onModalClick);
      modal.el.addEventListener('submit', onModalSubmit);
      document.body.appendChild(modal.el);
      document.body.classList.add('modal-open');
    }
    modal.el.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true">${html}</div>`;
    const f = modal.el.querySelector('input:not([type=hidden])');
    if (f) f.focus();
  }

  const modalHead = (title, sub) => `<div class="modal-h"><div><h2>${e(title)}</h2>${sub ? `<div class="small muted">${sub}</div>` : ''}</div><button class="x-close" data-m="close" aria-label="Close">×</button></div>`;

  function askPassword(d, after, err) {
    modal.d = d; modal.after = after;
    showModal(`${modalHead(d.title, e(d.file.name))}
      <form data-m="pw" class="auth-form">
        <p class="small muted">🔒 This file is encrypted. Enter the password to open it.</p>
        <label class="fld"><span>Password</span><input name="pw" type="password" autocomplete="current-password" required></label>
        <div class="auth-error small" id="doc-pw-err">${err ? e(err) : ''}</div>
        <button class="btn btn-primary" type="submit">Unlock</button>
      </form>`);
  }

  function loadingModal(d) {
    showModal(`${modalHead(d.title, e(d.file.name))}<div class="doc-loading">Loading…</div>`);
  }

  function viewerModal() {
    const d = modal.d, blob = modal.blob;
    if (modal.url) URL.revokeObjectURL(modal.url);
    modal.url = URL.createObjectURL(blob);
    const isImg = blob.type.startsWith('image/');
    const isPdf = blob.type === 'application/pdf';
    // Phones don't show PDFs inside a page (Android: not at all, iOS: first page only).
    const embedPdf = isPdf && navigator.pdfViewerEnabled !== false && !matchMedia('(pointer: coarse)').matches;
    showModal(`${modalHead(d.title, `${e(d.file.name)} · ${fmtSize(d.file.size)}`)}
      <div class="doc-preview">${isImg ? `<img src="${modal.url}" alt="${e(d.title)}">`
        : embedPdf ? `<iframe src="${modal.url}" title="${e(d.title)}"></iframe>`
        : isPdf ? `<div class="doc-loading">📄 PDF ready${d.file.enc ? ' (unlocked)' : ''}.<br>Open it, download it, or share it below.</div>`
        : '<div class="doc-loading">No preview for this file type.</div>'}</div>
      <div class="btn-row">
        <button class="btn btn-primary btn-sm" data-m="download">Download</button>
        ${canShareFiles() ? '<button class="btn btn-sm" data-m="share">Share…</button>' : ''}
        ${!window.Cloud || !Cloud.isElectron ? `<a class="btn btn-sm" href="${modal.url}" target="_blank" rel="noopener">Open in new tab</a>` : ''}
        <button class="btn btn-sm btn-ghost" data-m="close">Close</button>
      </div>
      ${d.file.enc ? '<p class="small muted">Decrypted on this device only. Closing this removes the unlocked copy.</p>' : ''}`);
  }

  // action: 'open' | 'download' | 'share'
  async function act(d, action, password) {
    if (!d.file) return;
    if (d.file.enc && !password) return askPassword(d, action);
    modal.d = d;
    if (action === 'open' || d.file.enc) loadingModal(d);
    else U.toast(action === 'share' ? 'Getting the file ready…' : 'Downloading…');
    let blob;
    try { blob = await load(d, password); }
    catch (err) {
      if (d.file.enc && /Wrong password/.test(err.message)) return askPassword(d, action, err.message);
      if (modal.el) showModal(`${modalHead(d.title)}<div class="doc-loading">${e(friendly(err))}</div>`);
      else U.toast(friendly(err));
      return;
    }
    if (modal.d !== d && modal.el) return; // closed or switched meanwhile
    modal.blob = blob;
    if (action === 'download') { saveBlob(blob, d.file.name); if (modal.el) viewerModal(); return; }
    if (action === 'share') {
      try { await shareBlob(blob, d.file.name, d.title); if (!d.file.enc) return; }
      catch (err) {
        if (err && err.name === 'AbortError') { if (!d.file.enc) return; }
        // Took too long for the browser to count it as a tap: show it with a Share button instead.
      }
    }
    viewerModal();
  }

  function friendly(err) {
    if (err && err.code) return Cloud.friendly(err);
    return (err && err.message) || 'Something went wrong.';
  }

  function onModalClick(ev) {
    if (ev.target === modal.el) return closeModal();
    const b = ev.target.closest('[data-m]');
    if (!b || b.tagName === 'FORM') return;
    const m = b.dataset.m;
    if (m === 'close') closeModal();
    else if (m === 'download' && modal.blob) saveBlob(modal.blob, modal.d.file.name);
    else if (m === 'share' && modal.blob) shareBlob(modal.blob, modal.d.file.name, modal.d.title).catch(() => {});
  }

  async function onModalSubmit(ev) {
    ev.preventDefault();
    const f = ev.target;
    if (f.dataset.m === 'pw') {
      const pw = f.elements.pw.value;
      if (!pw) return;
      f.querySelector('button[type=submit]').disabled = true;
      const errEl = document.getElementById('doc-pw-err');
      if (errEl) errEl.textContent = 'Unlocking…';
      act(modal.d, modal.after || 'open', pw);
    } else if (f.dataset.m === 'rename') {
      const title = f.elements.title.value.trim(), d = modal.d;
      if (!title) { document.getElementById('doc-up-err').textContent = 'Give it a name.'; return; }
      closeModal();
      if (title !== d.title) fs().updateDoc(docRef(d.id), { title }).then(() => U.toast('Renamed')).catch((err) => U.toast(friendly(err)));
    } else if (f.dataset.m === 'upload') {
      const p = modal.pending;
      const data = Object.fromEntries(new FormData(f).entries());
      const err = document.getElementById('doc-up-err');
      if (p.kind === 'w9') {
        if ((data.pw || '').length < MIN_PW) { err.textContent = `Use at least ${MIN_PW} characters.`; return; }
        if (data.pw !== data.pw2) { err.textContent = "The passwords don't match."; return; }
      }
      const title = (data.title || '').trim();
      if (p.kind === 'other' && !title) { err.textContent = 'Give it a name.'; return; }
      closeModal();
      doUpload({ kind: p.kind, docId: p.docId, file: p.file, title: p.kind === 'other' ? title : '', password: data.pw });
    }
  }

  function uploadModal(p) {
    modal.pending = p;
    const w9 = p.kind === 'w9';
    const base = p.file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    showModal(`${modalHead(p.replacing ? `Replace ${p.title}` : (p.kind === 'other' ? 'Add a doc' : `Upload ${p.title}`), `${e(p.file.name)} · ${fmtSize(p.file.size)}`)}
      <form data-m="upload" class="auth-form">
        ${p.kind === 'other' ? `<label class="fld"><span>Name</span><input name="title" value="${e(p.title || base)}" placeholder="Hospitality rider, logo pack…" maxlength="80" required></label>` : ''}
        ${w9 ? `
        <p class="small">🔒 The W-9 is encrypted on this device before it's uploaded. Nobody can open it without the password: not band members, not someone with a link, not the app's admin.</p>
        <label class="fld"><span>Password (at least ${MIN_PW} characters)</span><input name="pw" type="password" autocomplete="new-password" minlength="${MIN_PW}" required></label>
        <label class="fld"><span>Password again</span><input name="pw2" type="password" autocomplete="new-password" minlength="${MIN_PW}" required></label>
        <p class="small warn">A forgotten password can't be recovered. If that happens, upload the W-9 again with a new one.</p>` : ''}
        <div class="auth-error small" id="doc-up-err"></div>
        <button class="btn btn-primary" type="submit">${w9 ? 'Encrypt and upload' : 'Upload'}</button>
      </form>`);
  }

  function renameModal(d) {
    showModal(`${modalHead(`Rename ${d.title}`)}
      <form data-m="rename" class="auth-form">
        <label class="fld"><span>Name</span><input name="title" value="${e(d.title)}" maxlength="80"></label>
        <div class="auth-error small" id="doc-up-err"></div>
        <button class="btn btn-primary" type="submit">Save</button>
      </form>`);
    modal.d = d;
  }

  function doUpload(p) {
    upload(p).then(() => U.toast(p.docId ? 'Replaced' : 'Uploaded')).catch((err) => U.toast(friendly(err)));
  }

  /* ---------- Page ---------- */
  function uploadsHTML() {
    return state.uploads.map((j) => `<div class="doc-up"><span>Uploading ${e(j.name)}…</span>
      <div class="bar"><span style="width:${Math.round(j.done / j.total * 100)}%"></span></div></div>`).join('');
  }

  // extra: a second record of the same kind (two people uploaded one). For a rider it's only a file and its link.
  function cardHTML(s, d, extra) {
    const f = d && d.file;
    const id = d ? e(d.id) : '';
    const owner = d && d.ownerUid === state.uid; // rules: only the uploader deletes (not even admin)
    const fileInput = (label, cls = '') => `<label class="btn btn-sm ${cls}">${label}<input type="file" accept="application/pdf,image/*" hidden
      data-doc-file data-kind="${s.kind}" data-id="${id}" data-title="${e(d ? d.title : s.title)}"></label>`;
    const title = d ? d.title : s.title;
    const isEdited = s.edit && edited(d, s.kind);
    const fileHTML = () => `<div class="small muted doc-file">${s.edit ? 'Uploaded file: ' : ''}${e(f.name)} · ${fmtSize(f.size)}</div>
        <div class="small muted">${s.edit ? 'Uploaded' : 'Updated'} ${e(fmtWhen(d.updatedMs))}${d.updatedBy && d.updatedBy.name ? ` by ${e(d.updatedBy.name)}` : ''}</div>
        <div class="btn-row">
          <button class="btn btn-sm ${s.edit ? '' : 'btn-primary'}" data-doc="open" data-id="${id}">${f.enc ? '🔒 Open' : 'Open'}</button>
          <button class="btn btn-sm" data-doc="download" data-id="${id}">Download</button>
          ${canShareFiles() ? `<button class="btn btn-sm" data-doc="share" data-id="${id}">Share…</button>` : ''}
          ${s.secret || ['rider', 'inputlist'].includes(s.kind) ? '' : `<button class="btn btn-sm" data-doc="rename" data-id="${id}">Rename</button>`}
          ${fileInput('Replace')}
          ${owner ? `<button class="btn btn-sm btn-danger" data-doc="delete" data-id="${id}">Delete</button>` : ''}
        </div>`;
    const linkHTML = () => {
      const link = d && publicLink(d);
      return `<div class="doc-link">
          <label class="chk"><input type="checkbox" data-doc-public data-kind="${s.kind}" data-id="${id}" ${link ? 'checked' : ''}> Venue link <span class="muted small">(opens without signing in)</span></label>
          ${link ? `<div class="link-row"><input readonly value="${e(link)}" id="doc-link-${id}" aria-label="Venue link">
            <button class="btn btn-sm" data-doc="copy-link" data-id="${id}">Copy</button>
            ${navigator.share ? `<button class="btn btn-sm" data-doc="share-link" data-id="${id}">Share…</button>` : ''}</div>
            ${s.edit ? `<div class="small muted">Opens the ${isEdited ? 'edited version' : 'uploaded file'}.</div>` : ''}
            ${f && f.enc ? '<div class="small warn">The link still needs the password. Send the password separately (text or call).</div>' : ''}` : ''}
        </div>`;
    };
    let body;
    if (s.edit) {
      const id0 = d ? d.id : 'new';
      const top = extra && (s.kind === 'rider' || !d.content) ? '' : s.kind === 'rider' ? Rider.bandHost() : s.kind === 'inputlist' ? InputList.host(id0) : StagePlot.host(id0);
      const file = `<div class="doc-upl">${f ? fileHTML() : `<div class="btn-row">${fileInput('Upload a finished file', 'btn-ghost')}</div>`}</div>`;
      const link = f || isEdited ? linkHTML() : '';
      body = top + (isEdited ? link + file : file + link);
    } else if (f) body = fileHTML() + linkHTML();
    else {
      body = d ? '<div class="small muted">Uploading…</div>'
        : `<div class="small muted">${s.secret ? 'Not uploaded yet. It will be password protected.' : 'Not uploaded yet.'}</div>
           <div class="btn-row">${fileInput('Upload PDF or image', 'btn-primary')}</div>`;
    }
    return `<section class="card doc-card ${s.secret ? 'is-secret' : ''} ${s.kind === 'rider' && !extra ? 'rd-band' : ''}">
      <div class="doc-head"><div class="doc-icon">${s.icon}</div><h2>${e(title)}</h2>${s.secret ? '<span class="badge badge-travel">Password</span>' : ''}</div>
      ${body}</section>`;
  }

  function page() {
    const head = '<section class="hero"><h1 class="hero-title-static">Docs</h1><div class="hero-sub">Rider, stage plot, input list, W-9 and anything else you send venues. Shared with everyone on your tours.</div></section>';
    if (!window.Cloud || Cloud.state === 'off') return head + '<div class="empty">Accounts aren\'t set up on this copy of the app.</div>';
    if (Cloud.state !== 'signed-in') {
      return head + `<section class="card"><div class="card-h"><h2>Sign in to use Docs</h2></div>
        <p class="muted">Docs live in your account so the whole band has them on every device.</p>
        <a class="btn btn-primary btn-sm" href="#/account">Sign in</a></section>`;
    }
    start();
    if (state.error) return head + `<div class="empty">${e(state.error)}</div>`;
    if (!state.loaded) return head + '<div class="empty">Loading docs…</div>';
    const cards = [];
    SLOTS.forEach((s) => {
      const mine = state.docs.filter((d) => d.kind === s.kind).sort(byNew);
      if (!mine.length) cards.push(cardHTML(s, null));
      else mine.filter((d, i) => !i || !s.edit || d.file || d.content).forEach((d, i) => cards.push(cardHTML(s, d, i > 0)));
    });
    state.docs.filter((d) => !SLOTS.some((s) => s.kind === d.kind)).sort((a, b) => a.title.localeCompare(b.title))
      .forEach((d) => cards.push(cardHTML(slot('other'), d)));
    return head + `<div id="doc-uploads">${uploadsHTML()}</div>
      <div class="doc-grid">${cards.join('')}</div>
      <section class="card doc-add">
        <div class="card-h"><h2>Other docs</h2></div>
        <p class="small muted">Hospitality rider, logo pack, press photo… PDF or image, up to 10 MB.</p>
        <div class="btn-row"><label class="btn btn-sm btn-primary">+ Add a doc<input type="file" accept="application/pdf,image/*" hidden data-doc-file data-kind="other" data-id="" data-title=""></label></div>
      </section>
      <p class="small muted">Everyone on any of your tours can see these docs; band members who join later see them the next time you open the app. Venue links open without signing in, so only turn them on for files you'd hand a venue.</p>`;
  }

  /* ---------- Public page (#/doc/<publicId>) ---------- */
  // The edited version as a page, or '' if there's none to show.
  function sheetOf(d) {
    if (!d.content) return '';
    if (d.kind === 'rider') { const { sections } = Rider.parse(d.content); return sections.length ? Rider.sheet(sections) : ''; }
    if (d.kind === 'stageplot') { const c = StagePlot.parse(d.content); return c.items.length ? StagePlot.sheet(c) : ''; }
    const c = InputList.parse(d.content);
    return d.kind === 'inputlist' && c.rows.length ? InputList.sheet(c) : '';
  }
  function publicHTML() {
    const p = state.pub;
    const wrap = (inner) => `<div class="pubdoc"><img src="assets/logo-white.png" alt="Rematch" class="viewer-logo">${inner}</div>`;
    if (!p || p.status === 'loading') return wrap('<p class="muted">Loading…</p>');
    if (p.status === 'gone') return wrap('<h1>Link turned off</h1><p class="muted">This file isn\'t being shared anymore. Ask the band for a new link.</p>');
    if (p.status === 'error') return wrap(`<h1>Can't load the file</h1><p class="muted">${e(p.error || 'Check your connection and try again.')}</p>`);
    const d = p.doc, f = d.file;
    const page = sheetOf(d);
    if (page) {
      const c = parse(d);
      return `<div class="print-toolbar no-print"><span class="small muted">${e(d.title)}${c.at ? ` · Updated ${e(fmtWhen(c.at))}` : ''}</span>
        <button class="btn btn-primary" data-act="do-print">Print or save as PDF</button></div>${page}`;
    }
    return wrap(`<section class="card pubdoc-card">
      <div class="doc-head"><div class="doc-icon">${slot(d.kind).icon}</div><h2>${e(d.title)}</h2></div>
      <div class="small muted doc-file">${e(f.name)} · ${fmtSize(f.size)}</div>
      ${d.updatedMs ? `<div class="small muted">Updated ${e(fmtWhen(d.updatedMs))}</div>` : ''}
      ${f.enc ? '<p class="small">🔒 Password protected. The band will send you the password.</p>' : ''}
      <div class="btn-row">
        <button class="btn btn-primary" data-pub="open">${f.enc ? 'Enter password' : 'View'}</button>
        ${f.enc ? '' : '<button class="btn" data-pub="download">Download</button>'}
        ${!f.enc && canShareFiles() ? '<button class="btn" data-pub="share">Share…</button>' : ''}
      </div></section>`);
  }

  function renderPublic() {
    const el = document.getElementById('pubdoc');
    if (el) el.innerHTML = publicHTML();
  }

  async function openPublic(pid) {
    if (state.pub && state.pub.pid === pid && state.pub.status === 'ready') return renderPublic();
    state.pub = { pid, status: 'loading' };
    renderPublic();
    try {
      const f = await Live.init();
      const look = await f.fs.getDoc(f.fs.doc(f.db, 'publicDocs', pid));
      if (!look.exists()) { state.pub.status = 'gone'; return renderPublic(); }
      const snap = await f.fs.getDoc(f.fs.doc(f.db, 'bandDocs', look.data().docId));
      const x = snap.exists() ? snap.data() : null;
      if (!x || x.publicId !== pid || !(x.file || sheetOf(x))) { state.pub.status = 'gone'; return renderPublic(); }
      state.pub.doc = Object.assign({ id: snap.id }, x, { updatedMs: x.updatedAt && x.updatedAt.toMillis ? x.updatedAt.toMillis() : 0 });
      state.pub.status = 'ready';
    } catch (err) {
      state.pub.status = /permission/.test((err && err.code) || '') ? 'gone' : 'error';
      state.pub.error = err && err.code === 'unavailable' ? 'No connection. Try again when you have signal.' : null;
    }
    renderPublic();
  }

  function publicPage(pid) {
    setTimeout(() => openPublic(pid));
    return '<div id="pubdoc"></div>';
  }

  /* ---------- Events (#app) ---------- */
  const app = document.getElementById('app');
  const find = (id) => state.docs.find((d) => d.id === id);

  app.addEventListener('click', (ev) => {
    const pb = ev.target.closest('[data-pub]');
    if (pb && state.pub && state.pub.doc) { act(state.pub.doc, pb.dataset.pub); return; }
    const b = ev.target.closest('[data-doc]');
    if (!b) return;
    const d = find(b.dataset.id);
    if (!d) return;
    const a = b.dataset.doc;
    if (a === 'rename') { renameModal(d); return; }
    if (a === 'delete' && (d.content || (d === first('rider') && edited(d, 'rider')))) {
      if (confirm(`Delete the uploaded file "${d.file.name}" for everyone? The edited version${d.publicId ? ' and its venue link stay' : ' stays'}. This can't be undone.`)) {
        removeFile(d).then(() => U.toast('Deleted')).catch((err) => U.toast(friendly(err)));
      }
      return;
    }
    if (a === 'open' || a === 'download' || a === 'share') act(d, a);
    else if (a === 'delete') {
      if (confirm(`Delete "${d.title}" for everyone? ${d.publicId ? 'Its venue link stops working. ' : ''}This can't be undone.`)) {
        remove(d).then(() => U.toast('Deleted')).catch((err) => U.toast(friendly(err)));
      }
    } else if (a === 'copy-link') {
      const url = publicLink(d);
      navigator.clipboard.writeText(url).then(() => U.toast('Link copied'), () => {
        const el = document.getElementById('doc-link-' + d.id);
        if (el) { el.select(); document.execCommand('copy'); U.toast('Link copied'); }
      });
    } else if (a === 'share-link') {
      navigator.share({ title: `${Store.settings().bandName} ${d.title}`, url: publicLink(d) }).catch(() => {});
    }
  });

  app.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.hasAttribute('data-doc-public')) {
      const d = find(t.dataset.id) || null;
      if (!d && t.dataset.id) return;
      t.disabled = true;
      setPublic(d, t.checked, t.dataset.kind).then(() => U.toast(t.checked ? 'Venue link on' : 'Venue link off'))
        .catch((err) => { t.checked = !t.checked; t.disabled = false; U.toast(friendly(err)); });
      return;
    }
    if (!t.hasAttribute('data-doc-file')) return;
    const file = t.files && t.files[0];
    t.value = '';
    if (!file) return;
    const kind = t.dataset.kind, docId = t.dataset.id || null, title = t.dataset.title;
    const d = docId && find(docId);
    if (kind === 'w9' || (kind === 'other' && !docId)) return uploadModal({ kind, docId, file, title, replacing: !!d });
    if (d && d.file && !confirm(`Replace "${d.title}" (${d.file.name}) with ${file.name}? The old file is removed for everyone.${edited(d, kind) ? ' The edited version isn\'t changed, and the venue link keeps opening that.' : ''}`)) return;
    doUpload({ kind, docId, file, title: kind === 'other' ? title : '' });
  });

  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && modal.el) closeModal(); });

  window.Docs = {
    SLOTS, page, publicPage, venueLinks, start, closeModal, first, myName, updated, asFile, saveContent, removeContent,
    get list() { return state.docs; },
    get loaded() { return state.loaded; },
    get error() { return state.error; },
  };
})();
