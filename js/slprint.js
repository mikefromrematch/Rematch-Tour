/* The printed setlist (#/setlist/<dayId>): sized to fill exactly one Letter page, and printable
 * from phones. Phones whose print screen doesn't open (iPhone home-screen apps) get a one-page PDF
 * to share instead (js/printshare.js does the sharing), drawn from the same layout. */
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

  /* ---------- One-page PDF (drawn here, for the rules CSS adds with ::before and ::after) ---------- */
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
    return new Promise((ok, no) => c.toBlob(async (b) => (b ? ok([{ bytes: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height, pw: 612, ph: 792 }]) : no(new Error('no picture'))), 'image/jpeg', 0.9));
  }

  const name = () => { const s = sheet(); return (s && s.dataset.slName) || 'Setlist.pdf'; };
  const share = () => PrintShare.share(name(), picture, 'sl-share');
  const file = () => PrintShare.file(name(), picture);
  const print = () => PrintShare.print(name(), picture, 'sl-share');
  window.addEventListener('resize', U.debounce(zoom, 150));

  // After the page is drawn: size it, again once fonts are in, and get the PDF ready on phones.
  function ready() {
    fit();
    document.fonts.ready.then(() => { if (!sheet()) return; fit(); PrintShare.prepare(name(), picture); });
  }

  window.SetlistPrint = { ready, fit, print, share, file };
})();
