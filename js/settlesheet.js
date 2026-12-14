/* SettleSheet: the printable settlement (#/settlement/<dayId>, and /venue for the copy to hand over).
 * The venue copy never has expenses, the night total, card fees, merch net or the notes.
 * Numbers come from ShowDay.settle, the same as the Settlement card. Nothing here is stored or shared. */
(function () {
  const e = U.esc;
  const num = (x) => Number(x) || 0;
  const money = (n) => U.money(n);
  const minus = (n) => U.money(-n);
  const row = (label, val, cls = '') => `<div class="ss-row ${cls}"><span>${label}</span><span>${val}</span></div>`;
  const blank = (label) => `<div class="ss-row ss-key"><span>${label}</span><span class="ss-blank"></span></div>`;
  const part = (title, rows) => { const r = rows.filter(Boolean); return r.length ? `<section><h2>${title}</h2><div>${r.join('')}</div></section>` : ''; };

  function deal(st) {
    const g = num(st.guarantee) ? money(num(st.guarantee)) : '', p = num(st.pct) ? `${num(st.pct)}% of the door` : '';
    if (st.deal === 'door') return p && row('Door split', p);
    if (st.deal === 'versus') return (g || p) && row('Guarantee vs. door, whichever is higher', [g, p].filter(Boolean).join(' vs. '));
    return g && row('Guarantee / flat fee', g);
  }

  function sheet(day, venue) {
    const st = day.settlement, r = ShowDay.settle(day);
    const split = st.deal !== 'guarantee';                       // costs and % can be left over from another deal
    const sold = num(st.paid), comps = num(st.comps);
    const counted = !!r.gross;
    const door = [
      sold && row('Tickets sold', num(st.price) ? `${sold} × ${money(num(st.price))}` : sold),
      comps && row('Comps', comps),
      r.attendance && row('Attendance', `${r.attendance}${day.venue.capacity ? ` of ${e(day.venue.capacity)}` : ''}`),
      counted && row('Door gross', money(r.gross)),
      counted && split && r.costs && row('Less show costs', minus(r.costs)),
      counted && split && r.costs && row('Door after costs', money(r.net)),
      counted && split && num(st.pct) && row(`Our ${num(st.pct)}% of the door`, money(r.share)),
    ];
    const pay = [
      st.deal === 'versus' && r.payout && (!counted ? row('Guarantee (door not entered yet)', money(num(st.guarantee)))
        : r.versusDoorWon ? row('Door % is higher', money(r.share)) : row('Guarantee is higher', money(num(st.guarantee)))),
      num(st.bonus) && row('Bonus', money(num(st.bonus))),
      r.payout || counted ? row('Payout owed', money(r.payout), 'ss-key') : blank('Payout owed'),
      r.received != null ? row('Received', money(r.received), 'ss-key') : blank('Received'),
      r.diff != null && Math.abs(r.diff) >= 0.01 && row(r.diff < 0 ? 'Short by' : 'Over by', money(Math.abs(r.diff)), 'ss-key'),
    ];
    const cut = r.merchGross * num(st.merchCutPct) / 100, fees = num(st.merchFees);
    const gross = row('Merch gross', money(r.merchGross)), cutLabel = `Venue cut (${num(st.merchCutPct)}%)`;
    const merch = !r.merchGross ? [] : venue ? (cut ? [gross, row(cutLabel, money(cut))] : [])
      : [gross, cut && row(cutLabel, minus(cut)), fees && row('Card fees', minus(fees)), (cut || fees) && row('Merch net', money(r.merchNet))];
    const spent = day.expenses.filter((x) => num(x.amount));
    const ours = venue ? '' : `
      ${part('Expenses', spent.map((x) => row(`${e([x.category, x.description].filter(Boolean).join(': ') || 'Expense')}${x.paidBy ? `<small>Paid by ${e(x.paidBy)}</small>` : ''}`, money(num(x.amount)))).concat(spent.length > 1 && row('Total expenses', money(r.spent))))}
      ${r.night || r.received != null ? part('Night total', [row(`${r.received != null ? 'Received' : 'Expected payout'}${r.merchGross ? ' + merch net' : ''}${r.spent ? ' − expenses' : ''}`, money(r.night), 'ss-key')]) : ''}
      ${st.notes ? `<section><h2>Notes</h2><p>${e(st.notes)}</p></section>` : ''}`;
    return `<div class="sheets"><div class="rd-sheet ss-sheet">
      <div class="sp-head"><img src="assets/logo-rider.png" alt="${e(Store.settings().bandName || 'Rematch')}" class="rd-logo"><div class="ss-title"><h2>Settlement</h2>${venue ? 'Venue copy' : 'Band copy'}</div></div>
      <div class="ss-show"><strong>${e(U.fmtDateLong(day.date))}</strong>${[day.venue.name, day.city].filter(Boolean).map((x) => `<div>${e(x)}</div>`).join('')}</div>
      ${part('Deal', [deal(st)])}${part('Door', door)}${part('Payout', pay)}${part('Merch', merch)}${ours}
      <div class="ss-sign"><div>Band signature and date</div><div>Venue signature and date</div></div>
    </div></div>`;
  }

  function print(day, venue) {
    const link = `#/settlement/${e(day.id)}`;
    const tab = (href, label, on) => `<a class="btn btn-sm ${on ? 'ss-on' : 'btn-ghost'}" href="${href}" ${on ? 'aria-current="page"' : ''}>${label}</a>`;
    return `<div class="print-toolbar no-print"><a class="btn btn-ghost" href="#/day/${e(day.id)}">‹ Back</a>
      <span class="ss-tabs">${tab(link, 'Band copy', !venue)}${tab(link + '/venue', 'Venue copy', venue)}</span>
      <button class="btn btn-primary" data-act="do-print">Print or save as PDF</button></div>${sheet(day, venue)}`;
  }

  window.SettleSheet = { sheet, print };
})();
