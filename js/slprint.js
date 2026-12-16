/* The printed setlist (#/setlist/<dayId>): sized to fill exactly one Letter page, and printable
 * from phones. Phones whose print screen doesn't open (iPhone home-screen apps) get a one-page PDF
 * to share instead (Print, Save to Files, AirDrop), drawn from the same layout. */
(function () {
  const PX = 96;                        // CSS px per inch
  const PAGE = { w: 8.5 * PX, h: 11 * PX };
  const INNER = (11 - 2 * 0.45) * PX;   // the page less its 0.45in print margins (css/print.css @page)
  const MIN = 12, MAX = 80;             // song size in pt
  const SQUEEZE = 0.6;                  // a long title shrinks to this much of the others, then wraps
  const pt = (n) => n * PX / 72;

  const sheet = () => document.querySelector('.sl-sheet');

  // With everything at `size` pt, the list's height (long titles shrink on their own, then wrap).
  function apply(s, list, size) {
    list.querySelectorAll('.sl-p-song').forEach((li) => {
      const t = li.querySelector('.sl-p-t');
      li.style.fontSize = `${size}pt`;
      t.style.fontSize = ''; t.classList.remove('is-wrap');
      if (t.scrollWidth <= t.clientWidth + 0.5) return;
      const r = t.clientWidth / t.scrollWidth;
      if (r >= SQUEEZE) t.style.fontSize = `${size * r * 0.99}pt`;
      else { t.style.fontSize = `${size * SQUEEZE}pt`; t.classList.add('is-wrap'); }
    });
    return list.scrollHeight;
  }

  function fit() {
    const s = sheet(), list = s && s.querySelector('.sl-p-list');
    if (!list) return zoom();
    s.style.zoom = '';
    // Fixed numbers, not the sheet's own padding: this also runs just before printing, in print styles.
    const head = s.querySelector('.sl-p-head');
    const room = (INNER - head.offsetHeight - parseFloat(getComputedStyle(head).marginBottom)) * 0.97;
    let lo = MIN, hi = MAX;
    if (apply(s, list, lo) <= room) {
      while (hi - lo > 0.25) { const mid = (lo + hi) / 2; if (apply(s, list, mid) <= room) lo = mid; else hi = mid; }
    }
    apply(s, list, Math.floor(lo * 4) / 4);
    zoom();
  }
  // On screen the sheet is a real Letter page, shrunk to fit narrow windows.
  function zoom() {
    const s = sheet();
    if (!s) return;
    s.style.zoom = '';
    const room = s.parentElement.clientWidth;
    if (room && room < s.offsetWidth) s.style.zoom = String(room / s.offsetWidth);
  }

  /* ---------- One-page PDF ---------- */
  let made = null;   // { key, file }

  // Draws the laid-out sheet (logo, words, rules) onto a canvas, 200 dots per inch.
  async function picture() {
    await document.fonts.ready;
    const s = sheet();
    const was = s.style.zoom; s.style.zoom = '';
    const box = s.getBoundingClientRect(), k = 200 / PX;
    const c = document.createElement('canvas');
    c.width = Math.round(PAGE.w * k); c.height = Math.round(PAGE.h * k);
    const g = c.getContext('2d');
    g.scale(k, k);
    g.fillStyle = '#fff'; g.fillRect(0, 0, PAGE.w, PAGE.h);
    const at = (r) => ({ x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height });
    const rule = (x1, x2, y, w, color) => { g.fillStyle = color; g.fillRect(x1, y - w / 2, x2 - x1, w); };

    const logo = s.querySelector('.sl-p-logo');
    if (logo && logo.complete && logo.naturalWidth) { const r = at(logo.getBoundingClientRect()); g.drawImage(logo, r.x, r.y, r.w, r.h); }
    const head = s.querySelector('.sl-p-head');
    if (head) { const r = at(head.getBoundingClientRect()); const b = parseFloat(getComputedStyle(head).borderBottomWidth) || 0; rule(r.x, r.x + r.w, r.y + r.h - b / 2, b, '#111'); }

    function words(node) {
      const el = node.parentElement, cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') return;
      g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      g.fillStyle = cs.color;
      if ('letterSpacing' in g) g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      const up = cs.textTransform === 'uppercase';
      const re = /\S+/g; let m;
      while ((m = re.exec(node.data))) {
        const range = document.createRange();
        range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
        const rects = range.getClientRects();
        if (!rects.length) continue;
        const r = at(rects[0]), text = up ? m[0].toUpperCase() : m[0];
        const tm = g.measureText(text);
        const asc = tm.fontBoundingBoxAscent || parseFloat(cs.fontSize) * 0.8, desc = tm.fontBoundingBoxDescent || parseFloat(cs.fontSize) * 0.2;
        g.fillText(text, r.x, r.y + (r.h - asc - desc) / 2 + asc);
      }
    }
    const walk = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.data.trim()) words(n);

    // The rules and dashes CSS draws with ::before and ::after.
    s.querySelectorAll('.sl-p-encore').forEach((li) => {
      const r = at(li.getBoundingClientRect()), t = at(li.querySelector('span').getBoundingClientRect()), y = r.y + r.h / 2;
      rule(r.x, t.x - 12, y, 3, '#111'); rule(t.x + t.w + 12, r.x + r.w, y, 3, '#111');
    });
    s.querySelectorAll('.sl-p-break').forEach((li) => {
      const range = document.createRange(); range.selectNodeContents(li);
      const t = at(range.getBoundingClientRect()), cs = getComputedStyle(li);
      g.font = `normal ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; g.fillStyle = '#999';
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      const w = g.measureText('—').width, y = t.y + t.h * 0.72;
      g.fillText('—', t.x - 10 - w, y); g.fillText('—', t.x + t.w + 10, y);
    });
    s.style.zoom = was;
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok({ blob: b, w: c.width, h: c.height }) : no(new Error('no picture'))), 'image/jpeg', 0.9));
  }

  // A one-page Letter PDF holding one JPEG.
  async function pdf(jpg, w, h) {
    const img = new Uint8Array(await jpg.arrayBuffer());
    const enc = new TextEncoder(), parts = [], at = [];
    let len = 0;
    const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { at[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
    const draw = 'q 612 0 0 792 0 0 cm /Im0 Do Q';
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3, () => put('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'));
    obj(4, () => { put(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`); put(img); put('\nendstream'); });
    obj(5, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    const xref = len;
    put(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => `${String(at[n]).padStart(10, '0')} 00000 n \n`).join('')}`);
    put(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  async function file() {
    const s = sheet();
    const key = s && s.dataset.slKey + '|' + s.innerHTML.length;
    if (made && made.key === key) return made.file;
    const p = await picture();
    const f = new File([await pdf(p.blob, p.w, p.h)], s.dataset.slName || 'Setlist.pdf', { type: 'application/pdf' });
    made = { key, file: f };
    return f;
  }

  async function share() {
    let f;
    try { f = await file(); } catch (e) { U.toast("Couldn't make the PDF"); return; }
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: f.name.replace(/\.pdf$/, '') }); return; }
      catch (e) {
        if (e && e.name === 'AbortError') return;          // closed the share sheet
        if (e && e.name === 'NotAllowedError') { note(true); return; }   // took too long: the button works now
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  function note(on) { const n = document.querySelector('.sl-share-note'); if (n) n.hidden = !on; }
  const phone = () => matchMedia('(pointer: coarse)').matches;

  let opened = false;
  // Not measured again here: print styles can be on by now, and the page was sized for paper already.
  window.addEventListener('beforeprint', () => { opened = true; });
  window.addEventListener('resize', U.debounce(zoom, 150));

  // The Print button. iPhone home-screen apps can't print, so they share the PDF straight away;
  // other phones try printing and offer the PDF if their print screen didn't open.
  function print() {
    if (navigator.standalone === true) { share(); return; }
    opened = false; note(false);
    window.print();
    if (phone()) setTimeout(() => { if (!opened && sheet()) note(true); }, 1500);
  }

  // After the page is drawn: size it, again once fonts are in, and get the PDF ready on phones
  // (sharing has to start straight from the tap).
  function ready() {
    made = null;
    fit();
    document.fonts.ready.then(() => { if (!sheet()) return; fit(); if (phone()) file().catch(() => {}); });
  }

  window.SetlistPrint = { ready, fit, print, share, file };
})();
