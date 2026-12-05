// Shared ESPN + Render helpers for ScoreVault API.
// No keys, no secrets: ESPN public scoreboard API + Render backend (read-only).
const LEAGUES = [
  'eng.1', 'eng.2', 'esp.1', 'esp.2', 'ita.1', 'ger.1', 'ger.2',
  'fra.1', 'fra.2', 'ned.1', 'por.1', 'sco.1', 'tur.1', 'rus.1',
  'aut.1', 'den.1', 'nor.1', 'swe.1', 'bel.1', 'sui.1', 'gre.1',
  'cze.1', 'bra.1', 'arg.1', 'mex.1', 'usa.1', 'chi.1', 'col.1',
  'ecu.1', 'per.1', 'par.1', 'uru.1', 'jpn.1', 'aus.1', 'ind.1',
  'ksa.1',
  'uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'uefa.nations',
  'fifa.world', 'conmebol.libertadores', 'conmebol.sudamericana',
  'concacaf.champions', 'afc.champions', 'fifa.friendly',
];
const FEATURED = new Set(['eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions']);
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const CORE = 'https://sports.core.api.espn.com/v2/sports/soccer';
const RENDER = 'https://sevenupbackend-v59c.onrender.com';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  'Accept': 'application/json',
};

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// Run async fn over items with a concurrency cap; failures become null.
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx]); } catch (e) { out[idx] = null; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

// --- in-memory cache (per instance) ---
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const e = cache.get(key);
  if (e && Date.now() - e.at < ttlMs) return e.data;
  const d = await fn();
  cache.set(key, { at: Date.now(), data: d });
  return d;
}

// espn externalId ("espn-<id>") -> {match, odds} from recent list fetches.
const espnIndex = new Map();

// --- Render ID map (externalId -> {uuid, match, odds}) ---
let renderCache = { at: 0, map: null };
async function getRenderMap() {
  if (renderCache.map && Date.now() - renderCache.at < 120000) return renderCache.map;
  const lists = await Promise.all(
    ['upcoming', 'live', 'today', 'results'].map((ep) =>
      fetchJson(`${RENDER}/api/public/football/matches/${ep}`, 8000))
  );
  const map = new Map();
  for (const l of lists) {
    if (!l || !Array.isArray(l.data)) continue;
    for (const item of l.data) {
      const m = item.match || item; // results items are flat, others are {match, odds}
      if (m && m.externalId) map.set(m.externalId, { uuid: m.id, match: m, odds: item.odds || [] });
    }
  }
  renderCache = { at: Date.now(), map };
  return map;
}

// --- odds ---
function americanToDecimal(v) {
  if (v == null) return null;
  const n = typeof v === 'string' ? parseInt(v.replace('+', ''), 10) : parseInt(v, 10);
  if (!n || isNaN(n)) return null;
  const d = n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
  return d.toFixed(2);
}

// DraftKings moneyline from an ESPN competition -> {home, draw, away} (decimal strings) or null
function dkOdds(comp) {
  const o = (comp.odds || [])[0];
  if (!o || !o.moneyline) return null;
  const pick = (side) => {
    const s = o.moneyline[side];
    if (!s) return null;
    const c = s.close || s.open;
    if (!c || c.odds == null) return null;
    return americanToDecimal(c.odds);
  };
  const h = pick('home'), d = pick('draw'), a = pick('away');
  if (!h && !d && !a) return null;
  return { home: h, draw: d, away: a };
}

function hashNum(str, salt) {
  let h = 2166136261;
  const s = str + ':' + salt;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Deterministic house odds, stable per event id (used ONLY when ESPN has no DraftKings line).
function fallbackOdds(eventId) {
  return {
    home: (1.70 + (hashNum(eventId, 'h') % 90) / 100).toFixed(2),
    draw: (3.00 + (hashNum(eventId, 'd') % 80) / 100).toFixed(2),
    away: (2.40 + (hashNum(eventId, 'a') % 180) / 100).toFixed(2),
  };
}

function mapEvent(ev, leagueName, slug, market) {
  const comp = ev.competitions && ev.competitions[0];
  if (!comp) return null;
  const home = comp.competitors.find((c) => c.homeAway === 'home');
  const away = comp.competitors.find((c) => c.homeAway === 'away');
  if (!home || !away) return null;
  if (/^tbd\b/i.test(home.team.displayName) || /^tbd\b/i.test(away.team.displayName)) return null;
  const state = (comp.status && comp.status.type && comp.status.type.state) || 'pre';
  const status = state === 'in' ? 'LIVE' : state === 'post' ? 'COMPLETED' : 'UPCOMING';
  const dk = dkOdds(comp);
  const fb = fallbackOdds(String(ev.id));
  const o = {
    home: (dk && dk.home) || fb.home,
    draw: (dk && dk.draw) || fb.draw,
    away: (dk && dk.away) || fb.away,
  };
  const bookmaker = dk ? 'ESPN' : 'ScoreVault';
  const match = {
    id: 'espn-' + ev.id,
    externalId: 'espn-' + ev.id,
    league: leagueName || slug,
    homeTeam: home.team.displayName,
    awayTeam: away.team.displayName,
    homeLogo: home.team.logo || '',
    awayLogo: away.team.logo || '',
    kickoffAt: ev.date,
    status,
    featured: FEATURED.has(slug),
    source: 'ESPN',
    sport: 'football',
    sportEnum: 'FOOTBALL',
    createdAt: new Date().toISOString(),
  };
  if (state !== 'pre') {
    match.scoreHome = parseInt(home.score, 10) || 0;
    match.scoreAway = parseInt(away.score, 10) || 0;
  }
  const odds = [
    { bookmaker, market, selection: match.homeTeam, odd: o.home },
    { bookmaker, market, selection: 'Draw', odd: o.draw },
    { bookmaker, market, selection: match.awayTeam, odd: o.away },
  ];
  return { match, odds, state };
}

// --- ESPN scoreboard fetching ---
function ymd(d) { return d.toISOString().slice(0, 10).replace(/-/g, ''); }
// Dates from startOffset..endOffset days relative to today (UTC), as YYYYMMDD.
function dayRange(startOffset, endOffset) {
  const out = [];
  const now = new Date();
  for (let i = startOffset; i <= endOffset; i++) {
    const d = new Date(now);
    d.setUTCDate(now.getUTCDate() + i);
    out.push(ymd(d));
  }
  return out;
}

async function fetchDay(slug, dateStr) {
  const d = await fetchJson(`${ESPN}/${slug}/scoreboard?dates=${dateStr}`, 5000);
  if (!d || !Array.isArray(d.events)) return null;
  const leagueName = (d.leagues && d.leagues[0] && d.leagues[0].name) || slug;
  return { leagueName, events: d.events };
}

// Fetch every league x every date, map events, filter by state. Returns [{match, odds, state}].
async function fetchMatches({ dates, states, market }) {
  const jobs = [];
  for (const slug of LEAGUES) for (const ds of dates) jobs.push({ slug, ds });
  const results = await pool(jobs, 25, async ({ slug, ds }) => {
    const r = await fetchDay(slug, ds);
    return r ? { slug, ...r } : null;
  });
  const items = [];
  const seen = new Set();
  for (const r of results) {
    if (!r) continue;
    for (const ev of r.events) {
      if (seen.has(ev.id)) continue;
      const m = mapEvent(ev, r.leagueName, r.slug, market);
      if (!m || !states.has(m.state)) continue;
      seen.add(ev.id);
      items.push(m);
    }
  }
  return items;
}

// Swap in Render's UUID as `id` when the match exists in Render's lists (bets need it),
// and index every item by externalId for the detail endpoint.
async function applyRenderIds(items) {
  let map;
  try { map = await getRenderMap(); } catch (e) { map = new Map(); }
  for (const it of items) {
    const hit = map.get(it.match.externalId);
    if (hit) it.match.id = hit.uuid;
    espnIndex.set(it.match.externalId, it);
  }
  return items;
}

// Resolve an ESPN numeric event id to {match, odds} via index -> Render map -> core sweep.
async function resolveEspnDetail(espnId) {
  const key = 'espn-' + espnId;
  const hit = espnIndex.get(key);
  if (hit) return hit;
  try {
    const map = await getRenderMap();
    const rm = map.get(key);
    if (rm) return { match: rm.match, odds: rm.odds || [] };
  } catch (e) { /* fall through */ }
  return sweepCore(espnId);
}
// NOTE: the core API resolves an event under ANY league path (the $ref reveals the
// true league), so one call is enough — no 47-league sweep needed.
async function sweepCore(espnId) {
  for (const slug of ['eng.1', 'esp.1', 'uefa.champions']) {
    const ev = await fetchJson(`${CORE}/leagues/${slug}/events/${espnId}`, 8000);
    if (!ev || !ev.date) continue;
    const ref = ev.$ref || '';
    const m = ref.match(/\/leagues\/([^/]+)\/events\//);
    const trueSlug = (m && m[1]) || slug;
    const ds = ymd(new Date(ev.date));
    const day = await fetchDay(trueSlug, ds);
    if (!day) return null;
    for (const e of day.events) {
      if (String(e.id) === String(espnId)) {
        const comp = e.competitions && e.competitions[0];
        const state = (comp && comp.status && comp.status.type && comp.status.type.state) || 'pre';
        const item = mapEvent(e, day.leagueName, trueSlug, state === 'in' ? 'match_result' : '1x2');
        if (item) { await applyRenderIds([item]); return item; }
      }
    }
    return null;
  }
  return null;
}

// Proxy a request through to Render unchanged (status + body).
async function proxyRender(req, res, path) {
  try {
    const r = await fetch(RENDER + path, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
    const text = await r.text();
    res.status(r.status);
    res.setHeader('Content-Type', 'application/json');
    res.send(text);
  } catch (e) {
    res.status(502).json({ success: false, error: 'Render unreachable' });
  }
}

function send(res, data, sMaxAge = 60) {
  res.setHeader('Cache-Control', `public, s-maxage=${sMaxAge}, stale-while-revalidate=60`);
  res.status(200).json({ success: true, data, timestamp: new Date().toISOString() });
}

module.exports = {
  LEAGUES, FEATURED, ESPN, RENDER,
  fetchJson, pool, cached, espnIndex, getRenderMap,
  fetchMatches, applyRenderIds, sweepCore, resolveEspnDetail, proxyRender, send,
  dayRange, dkOdds, fallbackOdds, mapEvent,
};
