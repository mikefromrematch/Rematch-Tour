/* Setlist: list operations for a show's setlist (day.setlist).
 * Items are { id, title } for a song, { id, encore: true } for the encore divider, or
 * { id, title, break: true } for a break (guitar swap, tuning, pause). Breaks keep a title so
 * an older cached app shows them as a song with that name instead of failing.
 * Songs are stored as text, so renaming or removing a catalog song never changes a setlist. */
(function () {
  const MAX = 120;

  function clean(title) {
    return String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX).trim();
  }

  function add(list, title) {
    const t = clean(title);
    if (!t) return null;
    const item = { id: U.uid(), title: t };
    list.push(item);
    return item;
  }

  const hasEncore = (list) => list.some((x) => x.encore);

  function addEncore(list) {
    if (hasEncore(list)) return null;
    const item = { id: U.uid(), encore: true };
    list.push(item);
    return item;
  }

  function move(list, index, dir) {
    const j = index + dir;
    if (index < 0 || index >= list.length || j < 0 || j >= list.length) return false;
    [list[index], list[j]] = [list[j], list[index]];
    return true;
  }

  function remove(list, id) {
    const index = list.findIndex((x) => x.id === id);
    if (index < 0) return null;
    const [item] = list.splice(index, 1);
    return { item, index };
  }

  function restore(list, removed) {
    list.splice(Math.min(removed.index, list.length), 0, removed.item);
  }

  const BREAK = 'Break';
  const isSong = (x) => !!x && !x.encore && !x.break;

  function addBreak(list, label) {
    const item = { id: U.uid(), title: clean(label) || BREAK, break: true };
    list.push(item);
    return item;
  }

  function setLabel(list, id, label) {
    const x = list.find((y) => y.id === id && y.break);
    if (!x) return false;
    x.title = clean(label) || BREAK;
    return true;
  }

  // Break labels used on these days, most used first (for suggestions).
  function breakLabels(days) {
    const n = new Map();
    (days || []).forEach((d) => (d && Array.isArray(d.setlist) ? d.setlist : []).forEach((x) => {
      const t = x && x.break ? clean(x.title) : '';
      if (!t || t === BREAK) return;
      const k = t.toLowerCase();
      const have = n.get(k) || { t, c: 0 };
      have.c++;
      n.set(k, have);
    }));
    return [...n.values()].sort((a, b) => b.c - a.c).slice(0, 20).map((x) => x.t);
  }

  const count = (list) => list.filter(isSong).length;
  const titles = (list) => new Set(list.filter(isSong).map((x) => String(x.title || '').toLowerCase()));
  const copy = (from) => (from || []).map((x) => (x.encore ? { id: U.uid(), encore: true }
    : x.break ? { id: U.uid(), title: x.title, break: true } : { id: U.uid(), title: x.title }));

  // Printed song size in pt: big for a short set, shrinking with the song count so the whole
  // (Not used for printing any more: js/slprint.js measures the real page.) Kept for old callers;
  // set fits one Letter page (about 580pt of lines once the header and encore rule are in;
  // each break line takes about 25pt of that).
  function printSize(n, breaks = 0) {
    return Math.max(14, Math.min(60, Math.floor((580 - 25 * breaks) / Math.max(1, n))));
  }

  window.Setlist = { MAX, BREAK, clean, add, addEncore, hasEncore, addBreak, setLabel, isSong, breakLabels, move, remove, restore, count, titles, copy, printSize };
})();
