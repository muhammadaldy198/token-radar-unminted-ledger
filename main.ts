// The Unminted Ledger — token launch radar.
// Coverage rule (the point of this entry): every protocol that records no
// token appears on the board, none omitted. The house watchlist screen is
// applied at every TVL to split that set into a farmable lane and a
// set-aside lane; set-aside rows are priced separately at a residual
// fraction and never counted as farmable. Protocols that record a token
// are the peer set for pricing and are accounted for in the ledger.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

type P = {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
};

const here = dirname(fileURLToPath(import.meta.url));
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const inputPath = arg('--input') || (existsSync('/input/snapshot.json') ? '/input/snapshot.json' : join(here, 'snapshot.json'));
const outDir = arg('--output') || process.env.MAKEFUN_OUTPUT_DIR || '/output';
const snap = JSON.parse(readFileSync(inputPath, 'utf8'));
const protocols: P[] = snap.protocols;
const watchlist = new Set<string>(snap.watchlist);
const asOf = new Date(snap.as_of + 'T00:00:00Z').getTime();

// ---- lanes -------------------------------------------------------------
const SET_ASIDE_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const recordsNoToken = (p: P) => p.gecko_id === null && p.symbol === null;

// Reason a no-token protocol is set aside, mirroring the house watchlist
// screen but with no TVL floor; null means farmable.
function setAsideReason(p: P): string | null {
  if (p.category && SET_ASIDE_CATS.has(p.category)) return p.category;
  if (/\s(v\d+(\.\d+)?|\d+\.\d+)$/i.test(p.name)) return 'Version of a traded protocol';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'Wrapped or staked form';
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return 'Exchange product';
  return null;
}
// Residual fraction of model value kept for a set-aside row: the token, if
// any, already trades through a parent, an exchange, or an earlier version.
function residualFactor(reason: string): number {
  if (reason.startsWith('Version')) return 0.1;
  if (reason === 'CEX') return 0.03;
  return 0.02;
}

// ---- peer value model ---------------------------------------------------
// log10(mcap) = a + b*log10(tvl) + category offset (median residual,
// shrunk toward zero by n/(n+8)), fitted on protocols that record a token
// with a positive mcap. Two-fold held-out median miss is reported in meta.
const peers = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
  .sort((x, y) => (x.slug < y.slug ? -1 : 1));
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function fitModel(train: P[]) {
  const xs = train.map((p) => Math.log10(p.tvl_usd));
  const ys = train.map((p) => Math.log10(p.mcap_usd as number));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const a = my - b * mx;
  const resid = new Map<string, number[]>();
  for (const p of train) {
    const k = p.category || 'Uncategorised';
    if (!resid.has(k)) resid.set(k, []);
    resid.get(k)!.push(Math.log10(p.mcap_usd as number) - (a + b * Math.log10(p.tvl_usd)));
  }
  const offset = new Map<string, number>();
  for (const [k, v] of resid) offset.set(k, (v.length / (v.length + 8)) * median(v));
  return { a, b, offset };
}
const model = fitModel(peers);
function heldOutMiss(): number[] {
  const misses: number[] = [];
  for (let fold = 0; fold < 2; fold++) {
    const train = peers.filter((_, i) => i % 2 === fold);
    const test = peers.filter((_, i) => i % 2 !== fold);
    const m = fitModel(train);
    const errs = test.map((p) => Math.abs(m.a + m.b * Math.log10(p.tvl_usd) + (m.offset.get(p.category || 'Uncategorised') || 0) - Math.log10(p.mcap_usd as number)));
    misses.push(Math.round(10 ** median(errs) * 100) / 100);
  }
  return misses;
}
const ageYears = (p: P) => (p.listed_at ? Math.max(0, (asOf - new Date(p.listed_at + 'T00:00:00Z').getTime()) / 31557600000) : null);
// Small bounded terms: seven-day growth and years run with no token recorded.
function modelValue(p: P): number {
  const base = 10 ** (model.a + model.b * Math.log10(Math.max(p.tvl_usd, 1)) + (model.offset.get(p.category || 'Uncategorised') || 0));
  const growth = 1 + Math.max(-0.08, Math.min(0.08, (p.change_7d ?? 0) / 250));
  const age = ageYears(p);
  const ageTerm = age === null ? 1 : 1 + Math.max(-0.03, Math.min(0.06, (age - 1.5) * 0.02));
  return base * growth * ageTerm;
}

// Launch odds from the peers' record: share of the category that already
// records a token, shrunk toward the global share, eased down with age.
const globalTokenShare = protocols.filter((p) => !recordsNoToken(p)).length / protocols.length;
const catTotals = new Map<string, { n: number; tok: number }>();
for (const p of protocols) {
  const k = p.category || 'Uncategorised';
  const e = catTotals.get(k) || { n: 0, tok: 0 };
  e.n++; if (!recordsNoToken(p)) e.tok++;
  catTotals.set(k, e);
}
function launchOdds(p: P, reason: string | null): number {
  if (reason) return reason.startsWith('Version') ? 8 : 2;
  const e = catTotals.get(p.category || 'Uncategorised') || { n: 0, tok: 0 };
  const share = (e.tok + 10 * globalTokenShare) / (e.n + 10);
  const age = ageYears(p) ?? 1.5;
  const odds = share * 100 * (age < 1 ? 1.12 : age > 3 ? 0.78 : 1);
  return Math.round(Math.max(4, Math.min(82, odds)));
}

// ---- farm plans ----------------------------------------------------------
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
function farmSteps(p: P, reason: string | null, value: number): string[] {
  const chain = p.chains[0] || 'its main chain';
  if (reason) {
    return [
      `Day 0, $0, 10 min, 0 tx: verdict set aside (${reason.toLowerCase()}) — do not farm ${p.name} for a launch; any token already trades through its parent or exchange.`,
      `Day 0, $0, 5 min, 0 tx: verify the parent token and the ${chain} contract from the protocol's own docs before depositing anything at all.`,
      `If you use it anyway, cap exposure at ${money(Math.min(500, Math.max(50, p.tvl_usd / 1e6)))} and treat yield, not an airdrop, as the only return; recheck weekly for 2 min.`,
      `Exit rule: withdraw within 7 days if the parent token, bridge route, or staking receipt loses its peg or its audit status changes.`,
    ];
  }
  const stake = p.tvl_usd >= 2.5e8 ? 1000 : p.tvl_usd >= 5e7 ? 500 : p.tvl_usd >= 1.5e7 ? 250 : 100;
  const cat = (p.category || 'protocol').toLowerCase();
  return [
    `Day 0, $0, 15 min, 0 tx: read ${p.name}'s docs and points or season rules; confirm the official app and ${chain} contracts, never a search-ad link.`,
    `Day 0, about $2 gas, 10 min, 2 tx: bridge or buy ${money(stake)} of the deposit asset on ${chain} and make a first small ${cat} deposit to test withdrawal.`,
    `Day 1, ${money(stake)} at risk, 20 min, 2-4 tx: scale to the full ${money(stake)} position, use two distinct features (deposit plus swap, borrow, or vault), and screenshot balances.`,
    `Weeks 1-8, $1-3 gas a week, 10 min a week, 1 tx a week: keep the position live, add a weekly transaction, and vote or claim test rewards if the app offers them.`,
    `Monthly, $0, 10 min, 0 tx: recheck TVL and the implied value near ${money(value)}; halve the position if TVL falls 30% or a token snapshot is announced without you.`,
    `On any launch announcement, $5 gas budget, 30 min, 2 tx: check eligibility from the official claim page only, claim, and decide hold or sell against the board value.`,
  ];
}

// ---- board ---------------------------------------------------------------
type Row = ReturnType<typeof buildRow>;
function buildRow(p: P) {
  const reason = setAsideReason(p);
  const raw = modelValue(p);
  const value = Math.max(1000, Math.round(reason ? raw * residualFactor(reason) : raw));
  return {
    slug: p.slug, name: p.name, category: p.category || 'Uncategorised',
    lane: reason ? 'set-aside' : 'farmable', reason: reason || '',
    watchlist: watchlist.has(p.slug), tvl_usd: p.tvl_usd,
    change_7d: p.change_7d, age_years: ageYears(p) === null ? null : Math.round((ageYears(p) as number) * 10) / 10,
    chains: p.chains, implied_value_usd: value, odds_pct: launchOdds(p, reason),
    farm_steps: farmSteps(p, reason, value),
  };
}
const rows = protocols.filter(recordsNoToken).map(buildRow)
  .sort((x, y) => y.implied_value_usd - x.implied_value_usd || (x.slug < y.slug ? -1 : 1))
  .map((r, i) => ({ rank: i + 1, ...r }));
const farmable = rows.filter((r) => r.lane === 'farmable');
const setAside = rows.filter((r) => r.lane === 'set-aside');
const tokenRecorded = protocols.length - rows.length;
const covered = rows.filter((r) => r.watchlist).length;
if (covered !== watchlist.size) throw new Error(`watchlist coverage ${covered}/${watchlist.size}`);
const noTokenTotal = protocols.filter(recordsNoToken).length;
if (rows.length !== noTokenTotal) throw new Error(`coverage gap: board ${rows.length} of ${noTokenTotal} no-token protocols`);
if (farmable.length + setAside.length + tokenRecorded !== protocols.length) throw new Error('ledger does not sum to snapshot');

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), JSON.stringify({
  title: 'The Unminted Ledger', as_of: snap.as_of, floor_usd: snap.floor_usd,
  ledger: { protocols: protocols.length, board_rows: rows.length, farmable: farmable.length, set_aside: setAside.length, token_recorded: tokenRecorded, watchlist_covered: covered, watchlist_total: watchlist.size },
  rows,
}, null, 1));

// Compact dashboard data: tuples decoded by dashboard/app.js decodeRows().
// [slug,name,category,lane,reason,watchlist,tvl,change7d,ageYears,chains,implied,odds]
const tuples = rows.map((r) => [r.slug, r.name, r.category, r.lane === 'farmable' ? 0 : 1, r.reason,
  r.watchlist ? 1 : 0, r.tvl_usd, r.change_7d === null ? null : Math.round(r.change_7d * 10) / 10,
  r.age_years, r.chains.slice(0, 3).join('/') + (r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''),
  r.implied_value_usd, r.odds_pct]);
const meta = {
  asOf: snap.as_of, floor: snap.floor_usd, protocols: protocols.length,
  board: rows.length, farmable: farmable.length, setAside: setAside.length,
  tokenRecorded, watchlistCovered: covered, watchlistTotal: watchlist.size,
  peers: peers.length, slope: Math.round(model.b * 100) / 100, heldOut: heldOutMiss(),
};
mkdirSync(join(outDir, 'dashboard'), { recursive: true });
cpSync(join(here, 'dashboard'), join(outDir, 'dashboard'), { recursive: true });
writeFileSync(join(outDir, 'dashboard', 'data.js'),
  `window.RADAR_META=${JSON.stringify(meta)};\nwindow.RADAR_ROWS=${JSON.stringify(tuples)};\n`);
cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: 65536 }));
console.log(`board ${rows.length} = farmable ${farmable.length} + set-aside ${setAside.length}; token-recorded ${tokenRecorded}; watchlist ${covered}/${watchlist.size}`);
