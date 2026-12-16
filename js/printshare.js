/* Printing from phones. iPhone home-screen apps can't open the print screen, and some phones don't
 * either, so print pages there make a PDF of what would have printed and hand it to the share sheet
 * (Print, Save to Files, AirDrop), or download it.
 *
 * How the PDF is made: for a moment the page takes its print styles at paper width, everything on it
 * is noted down (boxes, borders, words, pictures), pages are broken where a printer would (never
 * through a line of text or a table row), and the page goes back as it was, all before the screen
 * redraws. Then each page is drawn onto a canvas and the canvases become one PDF. */
(function () {
  const PX = 96, DPI = 200;
  const PAPER = { letter: { w: 8.5, h: 11, m: 0.45 }, wide: { w: 11, h: 8.5, m: 0.4 } };   // css/print.css @page
  const stats = { words: 0, drawn: 0, cut: 0, pages: 0 };

  /* ---------- Print styles, at paper width ---------- */
  function fits(cond, w, h) {
    return cond.split(',').some((alt) => {
      let ok = true;
      alt.replace(/\((min|max)-(width|height)\s*:\s*([\d.]+)px\)/g, (_, mm, dim, n) => {
        const v = dim === 'width' ? w : h;
        if (mm === 'max' ? v > +n : v < +n) ok = false;
      });
      return ok;
    });
  }
  // Print rules on, screen-size rules as they'd be on paper. Returns the undo.
  function printStyles(w, h) {
    const undo = [];
    const visit = (rules) => {
      for (const r of rules) {
        if (!r.media || !r.cssRules) continue;
        const t = r.media.mediaText;
        const to = /\bprint\b/.test(t) ? 'all' : /\bscreen\b/.test(t) ? 'not all' : /width|height/.test(t) ? (fits(t, w, h) ? 'all' : 'not all') : null;
        if (to !== null && to !== t) { undo.push([r.media, t]); r.media.mediaText = to; }
        visit(r.cssRules);
      }
    };
    for (const s of document.styleSheets) { let rules = null; try { rules = s.cssRules; } catch (e) { /* other sites' sheets */ } if (rules) visit(rules); }
    return () => undo.reverse().forEach(([m, t]) => { m.mediaText = t; });
  }

  /* ---------- Noting down what's on the page ---------- */
  const SVG_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'paint-order', 'stroke-linejoin', 'stroke-linecap', 'stroke-dasharray', 'stroke-opacity', 'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'letter-spacing', 'display', 'visibility'];
  function svgSource(svg, r) {
    const copy = svg.cloneNode(true);
    const from = [svg, ...svg.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')];
    from.forEach((el, i) => {
      const cs = getComputedStyle(el);
      to[i].setAttribute('style', SVG_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'));
    });
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('width', r.width); copy.setAttribute('height', r.height);
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  }
  const alpha = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return c !== 'transparent'; const p = m[1].split(/[,\s/]+/).filter(Boolean); return p.length < 4 || parseFloat(p[3]) > 0; };
  const caseOf = (s, tt) => (tt === 'uppercase' ? s.toUpperCase() : tt === 'lowercase' ? s.toLowerCase() : tt === 'capitalize' ? s.replace(/(^|\s)(\S)/g, (a, b, c) => b + c.toUpperCase()) : s);

  function note(root) {
    const base = root.getBoundingClientRect();
    const box = (r) => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
    const ops = [], atoms = [], soft = [], breaks = [];
    const range = document.createRange();

    function text(node, cs) {
      const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const ls = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.height) atoms.push({ y: r.top - base.top, b: r.bottom - base.top });
      const re = /\S+/g; let m;
      while ((m = re.exec(node.data))) {
        range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
        const r = range.getClientRects()[0];
        if (!r || !r.width) continue;
        ops.push({ t: 'text', s: caseOf(m[0], cs.textTransform), ...box(r), font, color: cs.color, ls, size: parseFloat(cs.fontSize) });
      }
    }
    function walk(el) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const r = el.getBoundingClientRect(), b = box(r);
      if (cs.breakAfter === 'page' || cs.pageBreakAfter === 'always') breaks.push(b.y + b.h);
      if (cs.breakBefore === 'page' || cs.pageBreakBefore === 'always') breaks.push(b.y);
      const tag = el.tagName;
      if (/^(TR|IMG|LI|svg|HR|H[1-6])$/.test(tag)) atoms.push({ y: b.y, b: b.y + b.h, el: true });
      if (cs.breakInside === 'avoid' || cs.pageBreakInside === 'avoid') soft.push({ y: b.y, b: b.y + b.h });
      if (alpha(cs.backgroundColor)) ops.push({ t: 'fill', ...b, color: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) || 0 });
      for (const [side, x1, y1, x2, y2] of [['Top', 0, 0, 1, 0], ['Bottom', 0, 1, 1, 1], ['Left', 0, 0, 0, 1], ['Right', 1, 0, 1, 1]]) {
        const w = parseFloat(cs[`border${side}Width`]), st = cs[`border${side}Style`];
        if (!w || st === 'none' || st === 'hidden') continue;
        const inX = side === 'Left' ? w / 2 : side === 'Right' ? -w / 2 : 0, inY = side === 'Top' ? w / 2 : side === 'Bottom' ? -w / 2 : 0;
        ops.push({ t: 'line', x1: b.x + x1 * b.w + inX, y1: b.y + y1 * b.h + inY, x2: b.x + x2 * b.w + inX, y2: b.y + y2 * b.h + inY, y: b.y, h: b.h, w, color: cs[`border${side}Color`], dash: st === 'dashed' ? [w * 3, w * 2] : st === 'dotted' ? [w, w] : [] });
      }
      // List bullets and numbers (the ::marker a browser draws by itself).
      if (cs.display === 'list-item' && cs.listStyleType !== 'none' && cs.listStylePosition !== 'inside') {
        range.selectNodeContents(el);
        const first = [...range.getClientRects()].find((x) => x.width);
        if (first) {
          const list = el.parentElement, n = [...list.children].filter((x) => x.tagName === 'LI').indexOf(el) + (parseInt(list.getAttribute('start'), 10) || 1);
          const s = /decimal/.test(cs.listStyleType) ? `${n}.` : cs.listStyleType === 'circle' ? '◦' : cs.listStyleType === 'square' ? '▪' : '•';
          ops.push({ t: 'text', s, marker: true, x: b.x, y: first.top - base.top, w: 0, h: first.height, font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, color: cs.color, ls: '0px', size: parseFloat(cs.fontSize) });
        }
      }
      if (tag === 'IMG') { if (el.complete && el.naturalWidth) ops.push({ t: 'img', el, ...b }); return; }
      if (tag === 'svg') { ops.push({ t: 'svg', src: svgSource(el, r), ...b }); return; }
      for (const n of el.childNodes) {
        if (n.nodeType === 3) { if (n.data.trim()) text(n, cs); }
        else if (n.nodeType === 1) walk(n);
      }
    }
    walk(root);
    return { ops, atoms, soft, breaks, height: base.height };
  }

  /* ---------- Where the pages break ---------- */
  function paginate(d, pageH) {
    // A whole element can't be kept together if it's taller than half a page (a heading stretched by
    // a grid, say); its lines still are.
    d.atoms = d.atoms.filter((a) => !a.el || a.b - a.y < pageH / 2);
    // A forced break goes above anything it would run through.
    const clear = (y) => { for (let i = 0; i < 20; i++) { const hit = d.atoms.filter((a) => a.y < y - 0.5 && a.b > y + 0.5); if (!hit.length) break; y = Math.min(...hit.map((a) => a.y)); } return y; };
    const ends = [...new Set(d.breaks.map(clear).filter((y) => y > 1 && y < d.height - 1))].sort((a, b) => a - b);
    const chunks = []; let from = 0;
    for (const y of ends) { chunks.push([from, y]); from = y; }
    chunks.push([from, d.height]);
    const inside = (list, y) => list.some((a) => a.y < y - 0.5 && a.b > y + 0.5);
    const pages = [];
    for (const [a, b] of chunks) {
      let pos = a;
      while (b - pos > pageH + 0.5) {
        const limit = pos + pageH, low = pos + pageH * 0.25;
        const keep = d.soft.filter((s) => s.b - s.y < pageH * 0.9);
        const spots = [limit, ...d.atoms.flatMap((x) => [x.y, x.b]), ...keep.flatMap((x) => [x.y, x.b])].filter((y) => y > low && y <= limit).sort((x, y) => y - x);
        const cut = spots.find((y) => !inside(d.atoms, y) && !inside(keep, y)) || spots.find((y) => !inside(d.atoms, y)) || limit;
        pages.push([pos, cut]); pos = cut;
      }
      if (b - pos > 1 || !pages.length) pages.push([pos, b]);
    }
    return pages;
  }

  /* ---------- Drawing ---------- */
  const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

  async function draw(d, pages, paper) {
    const k = DPI / PX, W = paper.w * PX, H = paper.h * PX, M = paper.m * PX, pageH = H - 2 * M;
    await Promise.all(d.ops.filter((o) => o.t === 'svg').map(async (o) => { o.img = await load(o.src); }));
    Object.assign(stats, { words: d.ops.filter((o) => o.t === 'text').length, drawn: 0, cut: 0, cutAt: [], pages: pages.length });
    const out = [];
    for (const [top, bottom] of pages) {
      const c = document.createElement('canvas');
      c.width = Math.round(W * k); c.height = Math.round(H * k);
      const g = c.getContext('2d');
      g.scale(k, k);
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.save();
      g.beginPath(); g.rect(M - 2, M, W - 2 * M + 4, Math.min(pageH, bottom - top) + 0.5); g.clip();
      g.translate(M, M - top);
      for (const o of d.ops) {
        const y = o.y, b = o.y + o.h;
        if (b <= top || y >= bottom) continue;
        if (o.t === 'fill') {
          g.fillStyle = o.color;
          if (o.radius && g.roundRect) { g.beginPath(); g.roundRect(o.x, o.y, o.w, o.h, o.radius); g.fill(); } else g.fillRect(o.x, o.y, o.w, o.h);
        } else if (o.t === 'line') {
          g.strokeStyle = o.color; g.lineWidth = o.w; g.setLineDash(o.dash);
          g.beginPath(); g.moveTo(o.x1, o.y1); g.lineTo(o.x2, o.y2); g.stroke(); g.setLineDash([]);
        } else if (o.t === 'img' || o.t === 'svg') {
          const im = o.t === 'img' ? o.el : o.img;
          if (im) g.drawImage(im, o.x, o.y, o.w, o.h);
        } else if (o.t === 'text') {
          if (y < top - 2 || b > bottom + 2) {   // not this page's: a word only grazing the edge isn't cut
            if (Math.min(b, bottom) - Math.max(y, top) > 2) { stats.cut++; if (stats.cutAt.length < 6) stats.cutAt.push([o.s, Math.round(y), Math.round(top)]); }
            continue;
          }
          stats.drawn++;
          g.font = o.font; g.fillStyle = o.color;
          if ('letterSpacing' in g) g.letterSpacing = o.ls;
          const tm = g.measureText(o.s);
          const asc = tm.fontBoundingBoxAscent || o.size * 0.8, desc = tm.fontBoundingBoxDescent || o.size * 0.2;
          g.fillText(o.s, o.marker ? o.x - tm.width - o.size * 0.5 : o.x, o.y + (o.h - asc - desc) / 2 + asc);
        }
      }
      g.restore();
      out.push(await jpeg(c, paper));
    }
    return out;
  }
  const jpeg = (c, paper) => new Promise((ok, no) => c.toBlob(async (b) => {
    if (!b) { no(new Error('no picture')); return; }
    ok({ bytes: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height, pw: paper.w * 72, ph: paper.h * 72 });
  }, 'image/jpeg', 0.88));

  /* ---------- PDF ---------- */
  // pages: [{ bytes (JPEG), w, h (pixels), pw, ph (points) }]
  function pdf(pages) {
    const enc = new TextEncoder(), parts = [], at = [];
    let len = 0;
    const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { at[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
    const n = pages.length, pageObj = (i) => 3 + i * 3;
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>`));
    pages.forEach((p, i) => {
      const o = pageObj(i), draw = `q ${p.pw} 0 0 ${p.ph} 0 0 cm /Im0 Do Q`;
      obj(o, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.pw} ${p.ph}] /Resources << /XObject << /Im0 ${o + 1} 0 R >> >> /Contents ${o + 2} 0 R >>`));
      obj(o + 1, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`); put(p.bytes); put('\nendstream'); });
      obj(o + 2, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    });
    const total = 3 + n * 3, xref = len;
    put(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) put(`${String(at[i]).padStart(10, '0')} 00000 n \n`);
    put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  // The print page now showing, as PDF pages.
  async function pagesOf(root) {
    await document.fonts.ready;
    const paper = root.querySelector('.sp-sheet') ? PAPER.wide : PAPER.letter;
    const W = (paper.w - 2 * paper.m) * PX, pageH = (paper.h - 2 * paper.m) * PX;
    const html = document.documentElement, was = html.style.width, y = window.scrollY;
    const undo = printStyles(W, pageH);
    let d, pages;
    try {
      html.style.width = `${W}px`;
      d = note(root);
      pages = paginate(d, pageH);
    } finally {
      html.style.width = was; undo(); window.scrollTo(0, y);
    }
    return draw(d, pages, paper);
  }

  /* ---------- The Print button ---------- */
  let made = null;   // { key, file }
  const keyOf = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return `${s.length}:${h}`; };

  // make: async () => [pages] for pages(); falls back to this page's .sheets.
  async function file(name, make) {
    const root = document.querySelector('.sheets');
    const key = keyOf(name + (root ? root.innerHTML : ''));
    if (made && made.key === key) return made.file;
    const pages = make ? await make() : await pagesOf(root);
    const f = new File([pdf(pages)], name, { type: 'application/pdf' });
    made = { key, file: f };
    return f;
  }

  function showNote(on, act = 'print-share') {
    let n = document.querySelector(`.print-share-note[data-for="${act}"]`) || document.querySelector(act === 'sl-share' ? '.sl-share-note' : '.none');
    if (!n && on) {
      const bar = document.querySelector('.print-toolbar');
      if (!bar) return;
      n = document.createElement('div');
      n.className = 'print-share-note sl-share-note no-print'; n.dataset.for = act;
      n.innerHTML = `Print screen didn't open? <button class="btn btn-sm btn-primary" data-act="${act}">Share as PDF</button> then pick <strong>Print</strong>, or save it.`;
      bar.after(n);
    }
    if (n) n.hidden = !on;
  }

  async function share(name, make, act) {
    let f;
    try { f = await file(name, make); } catch (e) { console.warn('pdf', e); U.toast("Couldn't make the PDF"); return; }
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: name.replace(/\.pdf$/, '') }); return; }
      catch (e) {
        if (e && e.name === 'AbortError') return;                         // closed the share sheet
        if (e && e.name === 'NotAllowedError') { showNote(true, act); return; }   // took too long: the button works now
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  const phone = () => matchMedia('(pointer: coarse)').matches;
  let opened = false;
  window.addEventListener('beforeprint', () => { opened = true; });

  // iPhone home-screen apps can't print, so they share the PDF straight away; other phones try
  // printing and offer the PDF if their print screen didn't open.
  function print(name, make, act = 'print-share') {
    if (navigator.standalone === true) { share(name, make, act); return; }
    opened = false; showNote(false, act);
    window.print();
    if (phone()) setTimeout(() => { if (!opened && document.querySelector('.print-toolbar')) showNote(true, act); }, 1500);
  }

  // After a print page is drawn, on phones: get the PDF ready (sharing has to start straight from the tap).
  function prepare(name, make) {
    made = null;
    if (!phone()) return;
    document.fonts.ready.then(() => setTimeout(() => { if (document.querySelector('.print-toolbar')) file(name, make).catch(() => {}); }, 400));
  }

  window.PrintShare = { print, share, file, prepare, pdf, pagesOf, stats };
})();
