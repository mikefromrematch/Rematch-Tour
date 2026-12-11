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

  // Printed song size in pt: big for a short set, shrinking with the song count so the whole
  // set fits one Letter page (about 580pt of lines once the header and encore rule are in).
  function printSize(n) {
    return Math.max(16, Math.min(60, Math.floor(580 / Math.max(1, n))));
  }

  window.Setlist = { MAX, clean, add, addEncore, hasEncore, move, remove, restore, count, titles, copy, printSize };
})();
