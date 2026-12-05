/* ScoreVault — live data client for the futballbackend public API (via same-origin /api proxy).
   All endpoints used are public GET (no auth). If the API is unreachable, the
   site silently keeps its mock data. */
const API = (() => {
  async function get(path, timeoutMs = 20000, retries = 2) {
    let lastErr;
    for (let a = 0; a <= retries; a++) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const r = await fetch('/api' + path, { signal: ctl.signal, headers: { 'Accept': 'application/json' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        return (j && typeof j === 'object' && 'data' in j) ? j.data : j;
      } catch (e) {
        lastErr = e;
        if (a < retries) await new Promise(r => setTimeout(r, 1200 * (a + 1)));
      } finally { clearTimeout(t); }
    }
    throw lastErr;
  }

  const num = v => { const n = parseFloat(v); return isFinite(n) ? n : 0; };

  /* pick 1X2 odds, preferring the house (SpeedBet) bookmaker */
  function pickOdds(odds, home, away) {
    const list = Array.isArray(odds) ? odds : [];
    const is12 = o => o.market === '1x2' || o.market === 'match_result';
    const sb = list.filter(o => o.bookmaker === 'SpeedBet' && is12(o));
    const pool = sb.length ? sb : list.filter(is12);
    const hn = (home || '').toLowerCase(), an = (away || '').toLowerCase();
    let h = 0, d = 0, a = 0;
    for (const o of pool) {
      const s = (o.selection || '').toLowerCase();
      if (s === hn) h = num(o.odd);
      else if (s === 'draw') d = num(o.odd);
      else if (s === an) a = num(o.odd);
    }
    return [h, d, a];
  }

  function fmtKickoff(ko) {
    const d = new Date(ko), now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const tom = new Date(now); tom.setDate(now.getDate() + 1);
    const isTom = d.toDateString() === tom.toDateString();
    let h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0'), ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return {
      time: h + ':' + m + ' ' + ap,
      day: sameDay ? 'Today' : (isTom ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }))
    };
  }

  /* backend {match, odds} -> site match shape */
  /* Match clock — one display rule for every sport, from kickoff wall-clock.
     The feed carries no live period/stoppage data, so phases use the standard
     fixed timeline (same convention as the admin-match scheduler):
     Football: 45 play / 15 break / 45 play / 30 extra time.
       0-44 wall  -> 1'-45' first half
       45-59      -> HT (the 15-min break: a match 53 mins after kickoff shows HT, not 53')
       60-104     -> 46'-90' second half
       105-134    -> 91'-120' extra time
       135+       -> 120+
     Basketball (NBA timing): Q1/Q2/HT/Q3/Q4/OT bands (12 play + breaks, 15 HT).
     Tennis / Table Tennis / Volleyball: no clock in the sport -> LIVE. */
  function matchClock(sport, kickoffAt) {
    if (!kickoffAt) return '';
    const w = Math.floor((Date.now() - new Date(kickoffAt).getTime()) / 60000);
    if (w < 0) return '';
    const s = String(sport || '').toLowerCase();
    if (s === 'tennis' || s === 'table tennis' || s === 'volleyball') return 'LIVE';
    if (s === 'basketball' || s === 'nba') {
      if (w < 14) return 'Q1';
      if (w < 29) return 'Q2';
      if (w < 44) return 'HT';
      if (w < 58) return 'Q3';
      if (w < 72) return 'Q4';
      return 'OT';
    }
    if (w < 45) return (w + 1) + '′';
    if (w < 60) return 'HT';
    if (w < 135) return (w - 14) + '′';
    return '120+';
  }
  function toMatch(item, opts = {}) {
    const m = item.match || item;
    const odds = pickOdds(item.odds, m.homeTeam, m.awayTeam);
    const _st = (m.status || '').toUpperCase();
    let isLive = _st === 'LIVE' || _st === 'HALF_TIME' || _st === 'SECOND_HALF' || opts.live; /* v125: 2nd half + half-time count as live — a match used to go dark after 45' */
    let time = '', day = 'Today', min = 0, isFT = false, clock = '';
    if (m.kickoffAt) {
      const elapsed = Math.floor((Date.now() - new Date(m.kickoffAt).getTime()) / 60000);
      /* stale-live safety net, per sport: football runs to 135 wall mins with
         extra time, basketball wall-clock routinely passes 120, and tennis /
         volleyball / table tennis have no fixed duration at all. */
      const sp = String(m.sport || '').toLowerCase();
      const ftAfter = (sp === 'basketball' || sp === 'nba') ? 150
        : (sp === 'tennis' || sp === 'table tennis' || sp === 'volleyball') ? Infinity
        : 140;
      if (isLive && elapsed > ftAfter) { isLive = false; isFT = true; }
      if (isLive) {
        min = Math.max(1, elapsed);
        clock = matchClock(m.sport, m.kickoffAt);
      } else if (!isFT) {
        const f = fmtKickoff(m.kickoffAt); time = f.time; day = f.day;
      }
    }
    return {
      id: m.id, externalId: m.externalId || '', league: m.league || 'Football', home: m.homeTeam, away: m.awayTeam,
      time, day, odds, hot: !!m.featured, best: false,
      markets: Array.isArray(item.odds) ? item.odds.length : 0,
      min, clock, ko: m.kickoffAt || '', hs: (m.scoreHome ?? 0), as: (m.scoreAway ?? 0), isLive, isFT,
      logoH: m.homeLogo || '', logoA: m.awayLogo || ''
    };
  }

  const F = '/public/football/matches';
  return {
    get, toMatch, matchClock,
    live: () => get(F + '/live'),
    upcoming: () => get(F + '/upcoming'),
    today: () => get(F + '/today'),
    featured: () => get(F + '/featured'),
    withOdds: () => get(F + '/with-odds'),
    results: (limit = 20) => get(F + '/results?limit=' + limit),
    matchOdds: id => get(F + '/' + id + '/odds'),
    matchDetail: id => get(F + '/' + id + '/detail'),
    livescore: () => get('/public/football/livescore/live'),
    standingsTop6: () => get('/public/football/standings/top6'),
    basketballLive: () => get('/public/basketball/matches/live'),
    basketballUpcoming: () => get('/public/basketball/matches/upcoming'),
  };
})();
