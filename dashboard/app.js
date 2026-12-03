'use strict';
/* The Unminted Ledger. Coverage first: the board holds every protocol that
   records no token (no gecko_id, no symbol in the sealed snapshot), split
   by the house watchlist screen at every TVL into farmable and set-aside.
   Set-aside rows keep a residual price and are never counted farmable.
   data.js tuples come from main.ts: [slug,name,category,lane,reason,
   watchlist,tvl,change7d,ageYears,chains,implied,odds]. */
const META = window.RADAR_META;
function decodeRows(tuples) {
  return tuples.map((t, i) => ({
    rank: i + 1, slug: t[0], name: t[1], category: t[2],
    lane: t[3] === 0 ? 'farmable' : 'set-aside', reason: t[4],
    watchlist: t[5] === 1, tvl: t[6], change: t[7], age: t[8],
    chains: t[9], implied: t[10], odds: t[11],
  }));
}
const ROWS = decodeRows(window.RADAR_ROWS);
const $ = (id) => document.getElementById(id);
const money = (n) => n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B'
  : n >= 1e6 ? '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M'
  : '$' + Math.round(n / 1e3) + 'k';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* Recomputed in the page, not asserted: lane counts, watchlist coverage,
   unique slugs, and implied value never rising as rank ascends. */
function integrityCheck(rows, meta) {
  const farm = rows.filter((r) => r.lane === 'farmable').length;
  const set = rows.length - farm;
  const watch = rows.filter((r) => r.watchlist).length;
  const unique = new Set(rows.map((r) => r.slug)).size;
  let sorted = true;
  for (let i = 1; i < rows.length; i++) if (rows[i].implied > rows[i - 1].implied) sorted = false;
  const ok = farm === meta.farmable && set === meta.setAside && watch === meta.watchlistTotal
    && unique === rows.length && sorted
    && farm + set + meta.tokenRecorded === meta.protocols;
  return { ok, farm, set, watch, unique, sorted };
}

/* Farm plan mirrors farmSteps() in main.ts: day, cost, time, transactions. */
function farmPlan(r) {
  const chain = r.chains.split('/')[0].split(' +')[0] || 'its main chain';
  if (r.lane === 'set-aside') return [
    'Day 0, $0, 10 min, 0 tx: verdict set aside (' + r.reason.toLowerCase() + ') — do not farm ' + r.name + ' for a launch; any token already trades through its parent or exchange.',
    'Day 0, $0, 5 min, 0 tx: verify the parent token and the ' + chain + ' contract from the protocol\u2019s own docs before depositing anything at all.',
    'If you use it anyway, cap exposure at $' + Math.min(500, Math.max(50, Math.round(r.tvl / 1e6))) + ' and treat yield, not an airdrop, as the only return; recheck weekly for 2 min.',
    'Exit rule: withdraw within 7 days if the parent token, bridge route, or staking receipt loses its peg or its audit status changes.',
  ];
  const stake = r.tvl >= 2.5e8 ? 1000 : r.tvl >= 5e7 ? 500 : r.tvl >= 1.5e7 ? 250 : 100;
  return [
    'Day 0, $0, 15 min, 0 tx: read ' + r.name + '\u2019s docs and points or season rules; confirm the official app and ' + chain + ' contracts, never a search-ad link.',
    'Day 0, about $2 gas, 10 min, 2 tx: bridge or buy $' + stake + ' of the deposit asset on ' + chain + ' and make a first small ' + r.category.toLowerCase() + ' deposit to test withdrawal.',
    'Day 1, $' + stake + ' at risk, 20 min, 2-4 tx: scale to the full $' + stake + ' position, use two distinct features (deposit plus swap, borrow, or vault), and screenshot balances.',
    'Weeks 1-8, $1-3 gas a week, 10 min a week, 1 tx a week: keep the position live, add a weekly transaction, and vote or claim test rewards if the app offers them.',
    'Monthly, $0, 10 min, 0 tx: recheck TVL and the implied value near ' + money(r.implied) + '; halve the position if TVL falls 30% or a token snapshot is announced without you.',
    'On any launch announcement, $5 gas budget, 30 min, 2 tx: check eligibility from the official claim page only, claim, and decide hold or sell against the board value.',
  ];
}

const state = { lane: 'all', cat: 'all', sort: 'value', q: '', shown: 25, sel: null };
function visibleRows() {
  let v = ROWS.filter((r) =>
    (state.lane === 'all' || (state.lane === 'watchlist' ? r.watchlist : r.lane === state.lane)) &&
    (state.cat === 'all' || r.category === state.cat) &&
    r.name.toLowerCase().includes(state.q));
  const key = { value: 'implied', tvl: 'tvl', odds: 'odds' }[state.sort];
  if (key) v = [...v].sort((a, b) => b[key] - a[key]);
  else v = [...v].sort((a, b) => (b.change ?? -999) - (a.change ?? -999));
  return v;
}
function lanePill(r) {
  return r.lane === 'farmable'
    ? '<span class="pill farm">Farmable</span>' + (r.watchlist ? '<span class="pill watch">Watchlist</span>' : '')
    : '<span class="pill set">Set aside</span>';
}
function renderBoard() {
  const v = visibleRows();
  const titles = { all: 'Board — every protocol that records no token', farmable: 'Farmable lane',
    'set-aside': 'Set-aside lane, priced separately', watchlist: 'House watchlist, covered in full' };
  $('board-title').textContent = titles[state.lane];
  $('board-count').textContent = v.length + ' rows shown of ' + ROWS.length + ' on the board';
  const max = Math.max(...v.map((r) => r.implied), 1);
  $('rows').innerHTML = v.slice(0, state.shown).map((r) => {
    const ch = r.change === null ? '—' : (r.change > 0 ? '+' : '') + r.change.toFixed(1) + '%';
    const cls = r.change === null ? '' : r.change >= 0 ? 'up' : 'down';
    return '<tr data-slug="' + esc(r.slug) + '"' + (state.sel === r.slug ? ' class="sel"' : '') + '>'
      + '<td class="rank">' + r.rank + '</td>'
      + '<td><span class="pname">' + esc(r.name) + '</span><span class="psub">' + esc(r.category) + ' · ' + esc(r.chains) + '</span></td>'
      + '<td>' + lanePill(r) + '</td>'
      + '<td class="num">' + money(r.tvl) + '</td>'
      + '<td class="num ' + cls + '">' + ch + '</td>'
      + '<td class="num">' + money(r.implied) + '<span class="bar"><i style="width:' + Math.max(2, 100 * r.implied / max) + '%"></i></span></td>'
      + '<td class="num">' + r.odds + '%</td></tr>';
  }).join('');
  $('more').style.display = v.length > state.shown ? '' : 'none';
  document.querySelectorAll('#lanes button').forEach((b) => b.classList.toggle('on', b.dataset.lane === state.lane));
}
function renderDetail(r) {
  state.sel = r.slug;
  const verdict = r.lane === 'farmable'
    ? 'Farmable: records no token and passes the house screen (not a bridge, staked form, exchange product, or version of a traded protocol).'
    : 'Set aside: ' + r.reason + '. Priced at a residual fraction of model value, kept on the board so coverage has no gaps, never counted farmable.';
  $('detail').innerHTML =
    '<span class="kicker">DETAIL · RANK #' + r.rank + ' OF ' + ROWS.length + '</span>'
    + '<h2>' + esc(r.name) + '</h2><p class="cat">' + esc(r.category) + ' · ' + esc(r.chains) + '</p>'
    + '<p>' + lanePill(r) + '</p>'
    + '<div class="facts">'
    + '<div><span class="l">Implied value</span><span class="v">' + money(r.implied) + '</span></div>'
    + '<div><span class="l">Launch odds</span><span class="v">' + r.odds + '%</span></div>'
    + '<div><span class="l">TVL</span><span class="v">' + money(r.tvl) + '</span></div>'
    + '<div><span class="l">7-day change</span><span class="v">' + (r.change === null ? 'unreported' : r.change.toFixed(1) + '%') + '</span></div>'
    + '<div><span class="l">Years tracked</span><span class="v">' + (r.age === null ? 'unreported' : r.age.toFixed(1)) + '</span></div>'
    + '<div><span class="l">Watchlist</span><span class="v">' + (r.watchlist ? 'yes, covered' : 'not on house list') + '</span></div>'
    + '</div>'
    + '<h3>Verdict</h3><p class="verdict' + (r.lane === 'set-aside' ? ' set' : '') + '">' + esc(verdict) + '</p>'
    + '<h3>Farm plan — day, cost, time, tx</h3><ol>'
    + farmPlan(r).map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>';
}
function renderMethod() {
  $('method').innerHTML = '<h2>Method, in the open</h2><div class="cols">'
    + '<div><p><b>Coverage.</b> The snapshot holds ' + META.protocols + ' protocols. '
    + META.tokenRecorded + ' record a token and are accounted for as the peer set. The other '
    + META.board + ' record no token and <b>all ' + META.board + ' are on this board</b> — the house watchlist screen '
    + '(bridge, canonical bridge, liquid staking/restaking, restaked BTC, CEX, wrapped/staked names, version names, exchange products) '
    + 'applied at every TVL splits them into ' + META.farmable + ' farmable and ' + META.setAside + ' set aside. '
    + 'Watchlist coverage ' + META.watchlistCovered + '/' + META.watchlistTotal + ', checked by <code>integrityCheck()</code> on this page.</p></div>'
    + '<div><p><b>Value.</b> Fitted on the ' + META.peers + ' peers that record a token with a positive mcap: '
    + '<code>log10(mcap) = a + ' + META.slope + '·log10(TVL) + category offset</code>, offset shrunk by n/(n+8), '
    + 'plus bounded terms for 7-day growth (±8%) and years tracked. Two-fold held-out median miss '
    + '×' + META.heldOut[0] + ' and ×' + META.heldOut[1] + '. Set-aside rows keep only a residual fraction '
    + '(2–10% by reason), so a bridge or exchange product can never outrank a farmable protocol on size alone.</p></div>'
    + '<div><p><b>Odds and farm plans.</b> Launch odds come from the peers\u2019 record — the share of each category '
    + 'that already records a token, shrunk toward the global share and eased with age. Every row carries a costed plan '
    + 'from <code>farmPlan()</code>: day, dollars at risk, minutes, and transactions, with a set-aside verdict instead of '
    + 'a farming pitch where the screen says so.</p></div></div>';
}
function init() {
  $('asof').textContent = 'SEALED SNAPSHOT · ' + META.asOf + ' · FLOOR ' + money(META.floor);
  $('standfirst').innerHTML = META.board + ' protocols record no token. <b>None is omitted.</b> '
    + META.farmable + ' are farmable; ' + META.setAside + ' are set aside and priced separately; '
    + 'the ' + META.tokenRecorded + ' that record a token price the board as peers.';
  $('ledger').innerHTML =
    '<div><span class="n">' + META.protocols + '</span><span class="l">Protocols in snapshot</span></div>'
    + '<div class="farm"><span class="n">' + META.farmable + '</span><span class="l">Farmable lane</span></div>'
    + '<div class="set"><span class="n">' + META.setAside + '</span><span class="l">Set aside, priced</span></div>'
    + '<div><span class="n">' + META.tokenRecorded + '</span><span class="l">Record a token (peers)</span></div>'
    + '<div class="watch"><span class="n">' + META.watchlistCovered + '/' + META.watchlistTotal + '</span><span class="l">Watchlist covered</span></div>';
  const chk = integrityCheck(ROWS, META);
  $('integrity').textContent = (chk.ok ? '✓ integrityCheck: ' : '✗ integrityCheck FAILED: ')
    + chk.farm + ' farmable + ' + chk.set + ' set aside + ' + META.tokenRecorded + ' token-recorded = ' + META.protocols
    + ' · watchlist ' + chk.watch + '/' + META.watchlistTotal + ' · ' + chk.unique + ' unique slugs · values sorted by rank';
  const cats = [...new Set(ROWS.map((r) => r.category))].sort();
  $('cat').innerHTML = '<option value="all">All categories</option>' + cats.map((c) => '<option>' + esc(c) + '</option>').join('');
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get('lane')) state.lane = hash.get('lane');
  renderBoard();
  const wanted = ROWS.find((r) => r.slug === hash.get('detail'))
    || visibleRows()[0] || ROWS[0];
  renderDetail(wanted);
  renderBoard();
  renderMethod();
  $('lanes').addEventListener('click', (e) => {
    if (!e.target.dataset.lane) return;
    state.lane = e.target.dataset.lane; state.shown = 25; renderBoard();
  });
  $('cat').addEventListener('change', (e) => { state.cat = e.target.value; state.shown = 25; renderBoard(); });
  $('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
  $('q').addEventListener('input', (e) => { state.q = e.target.value.toLowerCase(); state.shown = 25; renderBoard(); });
  $('more').addEventListener('click', () => { state.shown += 50; renderBoard(); });
  $('rows').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    renderDetail(ROWS.find((r) => r.slug === tr.dataset.slug));
    renderBoard();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
    e.preventDefault();
    $('q').focus();
  }
});
init();
