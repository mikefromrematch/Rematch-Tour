/* Advance overview (#/advance): every upcoming show and what's still open, soonest first.
 * Reads and ticks the same checklists as the show pages. */
(function () {
  const e = U.esc;

  const missing = (d) => [
    !d.times.loadIn && 'Load in time',
    !d.times.doors && 'Doors time',
    !d.sets.some((s) => s.us && s.start) && 'Your set time',
    !d.venue.address && 'Venue address',
  ].filter(Boolean);

  function list(days, today) {
    const rows = days.filter((d) => d.type === 'show' && d.date >= today).sort((a, b) => a.date.localeCompare(b.date)).map((d) => {
      const left = Math.round((U.parseDate(d.date) - U.parseDate(today)) / 864e5);
      const p = ShowDay.checklistProgress(d);
      return {
        id: d.id, date: d.date, city: d.city, venue: d.venue.name,
        n: p ? p.done : 0, total: p ? p.total : 0, missing: missing(d),
        when: left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : `In ${left} days`, soon: left <= 7,
      };
    });
    const finished = (r) => r.total > 0 && r.n === r.total && !r.missing.length;
    return { open: rows.filter((r) => !finished(r)), done: rows.filter(finished) };
  }

  const name = (r) => r.venue || r.city || 'Venue TBA';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // The line on the front page.
  function line() {
    const { open, done } = list(Store.days(), U.today());
    if (!open.length && !done.length) return '';
    const r = open[0];
    const text = r
      ? `${plural(open.length, 'show')} still ${open.length === 1 ? 'has' : 'have'} things to confirm`
      : 'Every upcoming show is confirmed ✓';
    return `<a class="card ab-line ${r && r.soon ? 'is-soon' : ''}" href="#/advance">
      <span><strong>Advance</strong> ${text}${r ? `<span class="ab-line-next small muted">Next: ${e(name(r))} · ${r.when.toLowerCase()}</span>` : ''}</span><span class="ab-go" aria-hidden="true">›</span></a>`;
  }

  const progress = (r) => `<div class="cl-progress"><div class="bar"><span style="width:${r.total ? Math.round(r.n / r.total * 100) : 0}%"></span></div><span class="small"><strong>${r.n}</strong> of ${r.total} done</span></div>`;
  const left = (d) => d.checklist.filter((c) => !c.done);

  function row(r) {
    const d = Store.days().find((x) => x.id === r.id);
    return `<section class="card ab-show ${r.soon ? 'is-soon' : ''}" data-ab="${e(r.id)}">
      <div class="ab-h">
        <a class="ab-name" href="#/day/${e(r.id)}"><strong>${e(name(r))}</strong><span class="muted small">${e([U.fmtDate(r.date), r.venue && r.city].filter(Boolean).join(' · '))}</span></a>
        <span class="ab-when">${r.when}</span>
      </div>
      ${r.missing.length ? `<div class="ab-miss small"><strong>Not filled in:</strong> ${e(r.missing.join(', '))}</div>` : ''}
      ${r.total ? `<div data-ab-progress>${progress(r)}</div>
      <div class="ab-items">${left(d).map((c) => `<label class="ab-item"><input type="checkbox" data-ab-check="${e(r.id)}/${e(c.id)}"> <span>${e(c.label) || 'Untitled item'}</span></label>`).join('')}</div>`
      : '<p class="muted small">No checklist yet.</p>'}
      <div class="btn-row">
        ${r.total ? '' : `<button class="btn btn-sm btn-primary" data-act="ab-start" data-id="${e(r.id)}">Use standard checklist</button>`}
        <button class="btn btn-sm" data-act="ab-email" data-id="${e(r.id)}">✉ Write advance email</button>
        <a class="btn btn-sm" href="#/day/${e(r.id)}">Open show</a>
      </div>
    </section>`;
  }

  function page() {
    const { open, done } = list(Store.days(), U.today());
    return `
    <section class="hero"><h1 class="hero-title-static">Advance</h1><div class="hero-sub">${e(Store.tour().name)}${open.length ? ` · ${plural(open.length, 'show')} to finish` : ''}</div></section>
    ${!open.length && !done.length ? '<div class="empty">No upcoming shows. Add dates on the front page and they\'ll show up here.</div>' : ''}
    <div class="ab-list">${open.map(row).join('')}</div>
    ${done.length ? `<section class="card"><div class="card-h"><h2>Confirmed</h2></div><div class="ab-done">${done.map((r) => `<a href="#/day/${e(r.id)}"><span>✓ ${e(name(r))}</span><span class="muted small">${e(U.fmtDate(r.date))}</span></a>`).join('')}</div></section>` : ''}
    <div class="row-actions"><a class="btn" href="#/">All dates</a></div>`;
  }

  // Ticked items stay on screen, so a slip can be undone; they're gone next time the page is drawn.
  function tick(input) {
    const [dayId, itemId] = input.dataset.abCheck.split('/');
    const d = Store.days().find((x) => x.id === dayId);
    const item = d && d.checklist.find((c) => c.id === itemId);
    if (!item) return;
    item.done = input.checked;
    input.closest('.ab-item').classList.toggle('is-done', item.done);
    Store.save(true);
    const p = ShowDay.checklistProgress(d);
    input.closest('[data-ab]').querySelector('[data-ab-progress]').innerHTML = progress({ n: p.done, total: p.total });
  }

  window.AdvBoard = { list, line, page, tick };
})();
