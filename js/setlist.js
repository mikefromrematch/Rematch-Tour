/* Setlist: list operations for a show's setlist (day.setlist).
 * Items are { id, title } for a song or { id, encore: true } for the encore divider.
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

  const count = (list) => list.filter((x) => !x.encore).length;
  const titles = (list) => new Set(list.filter((x) => !x.encore).map((x) => x.title.toLowerCase()));
  const copy = (from) => (from || []).map((x) => (x.encore ? { id: U.uid(), encore: true } : { id: U.uid(), title: x.title }));

  // Printed song size in pt: big for a short set, stepping down so a long set still fits one page.
  function printSize(n) {
    if (n <= 8) return 60;
    if (n >= 25) return 28;
    return Math.round(60 - ((n - 8) * (60 - 28)) / (25 - 8));
  }

  window.Setlist = { MAX, clean, add, addEncore, hasEncore, move, remove, restore, count, titles, copy, printSize };
})();
