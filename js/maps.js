/* Maps, geocoding and drive routing.
 * Map tiles + geocoding: OpenStreetMap / Nominatim. Driving routes: OSRM public server.
 * All free, no API key. If offline, the app still works — maps just show a placeholder. */
(function () {
  const geoCache = {};
  const routeCache = {};
  let lastGeocode = 0;

  async function geocode(query) {
    query = (query || '').trim();
    if (!query) return null;
    if (geoCache[query]) return geoCache[query];
    // Nominatim asks for max 1 request/second.
    const wait = Math.max(0, 1100 - (Date.now() - lastGeocode));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastGeocode = Date.now();
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(query);
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    if (!res.ok) throw new Error('Geocoding failed');
    const data = await res.json();
    if (!data.length) return null;
    const out = { lat: +data[0].lat, lng: +data[0].lon, display: data[0].display_name };
    geoCache[query] = out;
    return out;
  }

  /* Place search for as-you-type suggestions (venues, hotels).
   * Uses Photon (komoot), which is built for search-as-you-type; Nominatim's policy forbids that. */
  const searchCache = {};
  const PRETTY = {
    music_venue: 'Music venue', nightclub: 'Nightclub', bar: 'Bar', pub: 'Pub', theatre: 'Theatre',
    arts_centre: 'Arts centre', events_venue: 'Event venue', community_centre: 'Community centre',
    concert_hall: 'Concert hall', stadium: 'Stadium', hotel: 'Hotel', motel: 'Motel', hostel: 'Hostel',
    guest_house: 'Guest house', restaurant: 'Restaurant', cafe: 'Café', brewery: 'Brewery',
  };

  function formatPlace(f) {
    const p = f.properties || {};
    const [lng, lat] = f.geometry.coordinates;
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const town = p.city || p.town || p.village || p.locality || p.district || p.county || '';
    const cityState = [town, p.state].filter(Boolean).join(', ');
    const tail = [cityState + (p.postcode ? ' ' + p.postcode : ''), p.countrycode && p.countrycode !== 'US' ? p.country : '']
      .map((s) => s.trim()).filter(Boolean).join(', ');
    const address = [street, tail].filter(Boolean).join(', ');
    const value = p.osm_value || '';
    return {
      name: p.name || street || town,
      address,
      hasStreet: !!street,
      city: cityState,
      kind: PRETTY[value] || (value && value !== 'yes' ? value.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : ''),
      lat, lng,
    };
  }

  async function searchPlaces(query, bias) {
    query = (query || '').trim();
    if (query.length < 3) return [];
    const key = query + '|' + (bias ? `${(+bias.lat).toFixed(2)},${(+bias.lng).toFixed(2)}` : '');
    if (searchCache[key]) return searchCache[key];
    const url = new URL('https://photon.komoot.io/api/');
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '7');
    url.searchParams.set('lang', 'en');
    if (bias && bias.lat != null) { url.searchParams.set('lat', bias.lat); url.searchParams.set('lon', bias.lng); }
    const res = await fetch(url);
    if (!res.ok) throw new Error('Search failed');
    const data = await res.json();
    const seen = new Set();
    const out = (data.features || []).map(formatPlace).filter((r) => {
      const k = r.name + '|' + r.address;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 6);
    searchCache[key] = out;
    return out;
  }

  // points: [{lat,lng}, ...] -> {distance (m), duration (s), coords [[lat,lng]...], legs:[{distance,duration}]}
  async function route(points) {
    const pts = points.filter((p) => p && p.lat != null);
    if (pts.length < 2) return null;
    const key = pts.map((p) => `${(+p.lng).toFixed(5)},${(+p.lat).toFixed(5)}`).join(';');
    if (routeCache[key]) return routeCache[key];
    const url = `https://router.project-osrm.org/route/v1/driving/${key}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Routing failed');
    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes.length) throw new Error('No route');
    const r = data.routes[0];
    const out = {
      distance: r.distance,
      duration: r.duration,
      coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      legs: r.legs.map((l) => ({ distance: l.distance, duration: l.duration })),
    };
    routeCache[key] = out;
    return out;
  }

  function pointStr(p) {
    if (!p) return '';
    if (p.lat != null) return `${p.lat},${p.lng}`;
    return p.address || '';
  }

  // Links to hand off turn-by-turn navigation to the phone's map apps.
  function directionLinks(from, to) {
    const o = pointStr(from), d = pointStr(to);
    const g = new URL('https://www.google.com/maps/dir/');
    g.searchParams.set('api', '1');
    if (o) g.searchParams.set('origin', o);
    g.searchParams.set('destination', d);
    g.searchParams.set('travelmode', 'driving');
    const a = new URL('https://maps.apple.com/');
    if (o) a.searchParams.set('saddr', o);
    a.searchParams.set('daddr', d);
    a.searchParams.set('dirflg', 'd');
    let waze = null;
    if (to && to.lat != null) waze = `https://waze.com/ul?ll=${to.lat},${to.lng}&navigate=yes`;
    return { google: g.toString(), apple: a.toString(), waze };
  }

  function haveLeaflet() { return typeof window.L !== 'undefined'; }

  function makeMap(el) {
    if (!haveLeaflet()) {
      el.innerHTML = '<div class="map-off">Map unavailable offline. Directions buttons still work once you have signal.</div>';
      return null;
    }
    const map = L.map(el, { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    return map;
  }

  function pin(map, p, label, cls) {
    const icon = L.divIcon({
      className: 'pin-wrap',
      html: `<div class="pin ${cls || ''}">${U.esc(label)}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    return L.marker([p.lat, p.lng], { icon }).addTo(map);
  }

  function fit(map, latlngs) {
    if (!latlngs.length) { map.setView([39.5, -96], 4); return; }
    if (latlngs.length === 1) { map.setView(latlngs[0], 13); return; }
    map.fitBounds(L.latLngBounds(latlngs), { padding: [30, 30] });
  }

  // Overview map: every stop on the tour, in order, with the driving line.
  async function tourMap(el, days, onSummary) {
    const map = makeMap(el);
    const stops = [];
    days.forEach((d) => {
      if (d.venue.lat != null) stops.push({ lat: d.venue.lat, lng: d.venue.lng, day: d, kind: 'venue' });
      else if (d.hotel.lat != null) stops.push({ lat: d.hotel.lat, lng: d.hotel.lng, day: d, kind: 'hotel' });
      else if (d.cityGeo) stops.push({ lat: d.cityGeo.lat, lng: d.cityGeo.lng, day: d, kind: 'city' });
    });
    if (!map) return;
    const latlngs = stops.map((s) => [s.lat, s.lng]);
    stops.forEach((s, i) => {
      const m = pin(map, s, i + 1, s.day.type === 'show' ? '' : 'pin-alt');
      m.bindPopup(`<strong>${U.esc(U.fmtDate(s.day.date))}</strong><br>${U.esc(s.day.venue.name || s.day.city || '')}<br><a href="#/day/${s.day.id}">Open day</a>`);
    });
    fit(map, latlngs);
    if (stops.length < 2) { onSummary && onSummary(null); return; }
    const straight = L.polyline(latlngs, { color: '#2f7de1', weight: 3, dashArray: '6 8', opacity: 0.8 }).addTo(map);
    try {
      // OSRM demo server caps waypoints; chunk long tours.
      const chunks = [];
      for (let i = 0; i < stops.length - 1; i += 24) chunks.push(stops.slice(i, i + 25));
      let distance = 0, duration = 0; const coords = [];
      for (const c of chunks) {
        const r = await route(c);
        distance += r.distance; duration += r.duration; coords.push(...r.coords);
      }
      map.removeLayer(straight);
      L.polyline(coords, { color: '#2f7de1', weight: 4, opacity: 0.9 }).addTo(map);
      onSummary && onSummary({ distance, duration, stops: stops.length });
    } catch (e) {
      onSummary && onSummary({ error: true, stops: stops.length });
    }
  }

  // Day map: previous stop -> venue -> hotel.
  async function dayMap(el, day, prev, onRoute) {
    const map = makeMap(el);
    const pts = [];
    if (prev) pts.push({ ...prev, tag: 'A', cls: 'pin-alt', title: 'Previous stop: ' + (prev.label || '') });
    if (day.venue.lat != null) pts.push({ lat: day.venue.lat, lng: day.venue.lng, tag: '★', cls: '', title: day.venue.name || 'Venue' });
    if (day.hotel.lat != null) pts.push({ lat: day.hotel.lat, lng: day.hotel.lng, tag: 'H', cls: 'pin-hotel', title: day.hotel.name || 'Hotel' });
    if (map) {
      pts.forEach((p) => pin(map, p, p.tag, p.cls).bindPopup(U.esc(p.title)));
      fit(map, pts.map((p) => [p.lat, p.lng]));
    }
    if (pts.length < 2) { onRoute && onRoute(null); return; }
    try {
      const r = await route(pts);
      if (map) L.polyline(r.coords, { color: '#2f7de1', weight: 4, opacity: 0.9 }).addTo(map);
      onRoute && onRoute(r, pts);
    } catch (e) {
      if (map) L.polyline(pts.map((p) => [p.lat, p.lng]), { color: '#2f7de1', weight: 3, dashArray: '6 8' }).addTo(map);
      onRoute && onRoute({ error: true }, pts);
    }
  }

  window.Maps = { geocode, searchPlaces, route, directionLinks, tourMap, dayMap };
})();
