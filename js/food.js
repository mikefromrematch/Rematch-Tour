/* Food finder: the Food box on a day page. Buttons open Google or Apple Maps searches around the venue or
 * hotel (they have the opening hours), and the band's own favorite spots come back on every day near them.
 * Spots are kept in the day they were saved on, day.settlement.food: in there, and only once there is one,
 * because every version of the app strips settlement from share links and viewers' copies (like the rider). */
(function () {
  const NEAR_M = 24140;                // 15 miles: a favorite this close to the venue or hotel is shown
  const SAME_M = 150;                  // same name within this distance is the same spot
  const APP_KEY = 'rematch-food-app';  // google | apple, per device
  const FINDS = [['Open now', 'restaurants open now'], ['Late night', 'late night food'], ['Coffee', 'coffee'], ['Groceries', 'grocery store']];
  const e = U.esc;
  const str = (v) => String(v ?? '').trim();
  const pinned = (p) => !!p && p.lat != null && p.lng != null;
  let where = { dayId: '', at: 'venue' };

  const app = () => { try { return localStorage.getItem(APP_KEY) === 'apple' ? 'apple' : 'google'; } catch (x) { return 'google'; } };
  const setApp = (a) => { try { localStorage.setItem(APP_KEY, a); } catch (x) { /* private mode: this time only */ } };

  function metres(a, b) {
    const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Where to look: { text, lat, lng }, or null when the day has no place yet. The venue falls back to the city.
  function place(day, at) {
    const p = day[at], text = str(p.address) || [str(p.name), str(day.city)].filter(Boolean).join(', ');
    if (pinned(p)) return { text: str(p.address) || `${p.lat},${p.lng}`, lat: p.lat, lng: p.lng };
    if (at === 'hotel') return str(p.address) || str(p.name) ? { text } : null;
    if (str(p.address)) return { text };
    return str(day.city) ? { text: str(day.city), ...(day.cityGeo || {}) } : null;
  }
  const at = (day) => (where.dayId === day.id && where.at === 'hotel' && place(day, 'hotel') ? 'hotel' : 'venue');

  function searchLink(query, p, which) {
    if (which === 'google') return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${query} near ${p.text}`);
    return pinned(p) ? `https://maps.apple.com/?q=${encodeURIComponent(query)}&sll=${p.lat},${p.lng}&z=15`
      : 'https://maps.apple.com/?q=' + encodeURIComponent(`${query} near ${p.text}`);
  }

  const list = (day) => (Array.isArray(day.settlement.food) ? day.settlement.food : []);
  const put = (day, items) => { if (items.length) day.settlement.food = items; else delete day.settlement.food; };
  // The pins that say where a day is.
  const spotsOf = (day) => { const p = [day.venue, day.hotel].filter(pinned); return p.length ? p : [day.cityGeo].filter(pinned); };
  const same = (a, b) => str(a.name).toLowerCase() === str(b.name).toLowerCase()
    && (pinned(a) && pinned(b) ? metres(a, b) <= SAME_M : true);

  // Every saved spot near this day: [{ spot, metres | null, city, from: [{ day, spot }] }], nearest first.
  // A spot typed by hand has no pin, so it counts as being where its day was. Doubles are shown once.
  function favorites(day) {
    const here = spotsOf(day), from = place(day, at(day)), out = [];
    Store.ownTours().filter((t) => !t.admin || t.days.includes(day)).forEach((t) => t.days.forEach((d) => list(d).forEach((spot) => {
      const pins = pinned(spot) ? [spot] : spotsOf(d);
      if (d !== day && !pins.some((a) => here.some((b) => metres(a, b) <= NEAR_M))) return;
      const twin = out.find((x) => same(x.spot, spot));
      if (twin) { twin.from.push({ day: d, spot }); return; }
      out.push({ spot, city: d.city, metres: pinned(spot) && pinned(from) ? metres(from, spot) : null, from: [{ day: d, spot }] });
    })));
    return out.sort((a, b) => (a.metres ?? Infinity) - (b.metres ?? Infinity) || a.spot.name.localeCompare(b.spot.name));
  }

  function save(day, data) {
    const name = str(data.name);
    if (!name) return null;
    const note = str(data.note);
    const spot = { id: U.uid(), name, note, by: (window.Cloud && Cloud.user && Cloud.user.name) || '' };
    if (data.lat !== '' && data.lat != null) Object.assign(spot, { address: str(data.address), lat: +data.lat, lng: +data.lng });
    const old = favorites(day).find((x) => same(x.spot, spot));
    if (old) { // already a favorite: the note can be new, and one typed by hand can get its pin
      const pin = pinned(spot) && !pinned(old.spot) ? { address: spot.address, lat: spot.lat, lng: spot.lng } : null;
      old.from.forEach((x) => Object.assign(x.spot, note ? { note, by: spot.by } : {}, pin && !pinned(x.spot) ? pin : {}));
      return note || pin ? 'updated' : 'known';
    }
    put(day, [...list(day), spot]);
    return 'saved';
  }

  // Takes a favorite off every day it's saved on. Returns a function that puts it back.
  function remove(day, id) {
    const fav = favorites(day).find((x) => x.spot.id === id);
    if (!fav) return null;
    fav.from.forEach((x) => put(x.day, list(x.day).filter((s) => s.id !== x.spot.id)));
    return () => fav.from.forEach((x) => {
      // By id: the cloud may have swapped the day for a newer copy since.
      const d = Store.ownTours().flatMap((t) => t.days).find((y) => y.id === x.day.id);
      if (d && !list(d).some((s) => s.id === x.spot.id)) put(d, [...list(d), x.spot]);
    });
  }

  const away = (m) => {
    const km = Store.settings().units === 'km', n = m / (km ? 1000 : 1609.344);
    return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${km ? 'km' : 'mi'}`;
  };
  const toggle = (attr, value, label, on) => `<button type="button" class="btn btn-sm${on ? ' btn-primary' : ''}" ${attr}="${value}" aria-pressed="${on}">${label}</button>`;

  function nearHTML(day) {
    const w = at(day), p = place(day, w), which = app(), favs = favorites(day);
    const find = p ? `
      <div class="food-find">${FINDS.map(([label, q]) => `<a class="btn" target="_blank" rel="noopener" href="${e(searchLink(q, p, which))}">${label}</a>`).join('')}</div>
      <div class="food-opts">
        ${place(day, 'hotel') ? `<div class="food-opt" role="group" aria-label="Search near">${toggle('data-food-where', 'venue', day.type === 'show' ? 'Venue' : 'Destination', w === 'venue')}${toggle('data-food-where', 'hotel', 'Hotel', w === 'hotel')}</div>` : ''}
        <div class="food-opt" role="group" aria-label="Open in">${toggle('data-food-app', 'google', 'Google', which === 'google')}${toggle('data-food-app', 'apple', 'Apple', which === 'apple')}</div>
      </div>` : '<div class="muted">Add the city or venue to search around it.</div>';
    const row = ({ spot, metres: m, city }) => {
      const to = pinned(spot) ? spot : { address: [spot.name, city].filter(Boolean).join(', ') };
      return `<div class="food-fav">
        <div class="food-main"><strong>${e(spot.name)}</strong>${m != null ? ` <span class="muted small">${away(m)}</span>` : ''}
          ${spot.note ? `<div>${e(spot.note)}</div>` : ''}
          ${spot.address || spot.by ? `<div class="small muted">${e([spot.address, spot.by && `saved by ${spot.by}`].filter(Boolean).join(' · '))}</div>` : ''}</div>
        <a class="btn btn-sm" target="_blank" rel="noopener" href="${e(Maps.directionLinks(null, to)[which])}" aria-label="Directions to ${e(spot.name)}">Directions</a>
        <button class="x" data-act="food-del" data-id="${e(spot.id)}" aria-label="Remove ${e(spot.name)}" title="Remove">×</button>
      </div>`;
    };
    return `${find}<div class="sub-h">Band favorites near here</div>
      ${favs.length ? favs.map(row).join('') : '<div class="muted small">None yet. Save a good one and it shows up whenever you\'re back this way.</div>'}`;
  }

  function section(day) {
    return `<div id="food-near">${nearHTML(day)}</div>
      <form class="food-add" data-form="food" autocomplete="off">
        <input type="hidden" name="address"><input type="hidden" name="lat"><input type="hidden" name="lng">
        <label class="fld"><span>Save a spot</span><input name="name" data-suggest="food" maxlength="120" placeholder="Start typing the place…"></label>
        <label class="fld"><span>Note</span><input name="note" maxlength="200" placeholder="Open till 4, get the pierogies"></label>
        <button class="btn">Save spot</button>
      </form>`;
  }

  // Redraws everything but the form, so what's being typed stays.
  function draw(day) {
    const host = document.getElementById('food-near');
    if (!host || !day) return;
    const html = nearHTML(day);
    if (host.foodHTML !== html) { host.innerHTML = html; host.foodHTML = html; }
  }

  window.Food = { section, draw, favorites, save, remove, setApp, setWhere(day, w) { where = { dayId: day.id, at: w }; } };
})();
