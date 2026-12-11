/* Small helpers shared across the app. */
(function () {
  const pad = (n) => String(n).padStart(2, '0');

  const U = {
    pad,

    $(sel, root = document) { return root.querySelector(sel); },
    $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); },

    esc(s) {
      return String(s ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      }[c]));
    },

    uid() {
      return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    },

    // Dates are stored as "YYYY-MM-DD" strings and treated as local calendar days.
    parseDate(d) {
      const [y, m, dd] = String(d).split('-').map(Number);
      return new Date(y, (m || 1) - 1, dd || 1);
    },
    ymd(dt) { return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`; },
    today() { return U.ymd(new Date()); },
    addDays(d, n) { const x = U.parseDate(d); x.setDate(x.getDate() + n); return U.ymd(x); },
    fmtDate(d, opts) {
      if (!d) return '';
      return U.parseDate(d).toLocaleDateString(undefined, opts || { weekday: 'short', month: 'short', day: 'numeric' });
    },
    fmtDateLong(d) {
      return U.fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    },

    // "HH:MM" -> display string honoring the 12/24h setting.
    fmtTime(t) {
      if (!t) return '';
      if (Store.settings().clock === '24') return t;
      let [h, m] = t.split(':').map(Number);
      const ap = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return `${h}:${pad(m)} ${ap}`;
    },

    // Sort key for times; anything before 6 AM counts as "after midnight" of the show day.
    timeKey(t) {
      if (!t) return 99999;
      const [h, m] = t.split(':').map(Number);
      const mins = h * 60 + m;
      return mins < 360 ? mins + 1440 : mins;
    },

    money(n) {
      const s = Store.settings();
      const v = Number(n) || 0;
      return (v < 0 ? '-' : '') + (s.currency || '$') +
        Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },

    fmtDuration(sec) {
      const mins = Math.round(sec / 60);
      const h = Math.floor(mins / 60), m = mins % 60;
      return h ? `${h}h ${pad(m)}m` : `${m}m`;
    },
    fmtDistance(meters) {
      const units = Store.settings().units;
      if (units === 'km') return `${Math.round(meters / 1000).toLocaleString()} km`;
      return `${Math.round(meters / 1609.344).toLocaleString()} mi`;
    },

    getPath(obj, path) {
      return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
    },
    setPath(obj, path, value) {
      const keys = path.split('.');
      let o = obj;
      for (let i = 0; i < keys.length - 1; i++) {
        if (o[keys[i]] == null) o[keys[i]] = {};
        o = o[keys[i]];
      }
      o[keys[keys.length - 1]] = value;
    },

    debounce(fn, ms) {
      let t;
      return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
    },

    // action: optional { label, onClick } shown as a button (e.g. Undo); the toast stays 5s then.
    toast(msg, action) {
      const el = document.getElementById('toast');
      el.textContent = msg;               // also drops any earlier action button
      el.classList.toggle('has-action', !!action);
      const hide = () => el.classList.remove('show', 'has-action');
      if (action) {
        let done = false;
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = action.label;
        b.addEventListener('click', () => {
          if (done || !el.classList.contains('show')) return;   // once, and only while visible
          done = true;
          hide();
          action.onClick();
        });
        el.append(' ', b);
      }
      el.classList.add('show');
      clearTimeout(U._toastT);
      U._toastT = setTimeout(hide, action ? 5000 : 2200);
    },

    telHref(p) { return 'tel:' + String(p || '').replace(/[^\d+]/g, ''); },

    download(filename, text, type = 'application/json') {
      const blob = new Blob([text], { type });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    },

    // Identifies a drive between two coordinates so cached drive times go stale when stops move.
    routeKey(a, b) {
      if (!a || !b || a.lat == null || b.lat == null) return null;
      return [a.lat, a.lng, b.lat, b.lng].map((n) => (+n).toFixed(4)).join(',');
    },

    csvCell(v) {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    },
  };

  window.U = U;
})();
