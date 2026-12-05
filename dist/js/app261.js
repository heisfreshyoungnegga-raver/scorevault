/* ScoreVault — router, renderers, betslip */
const $ = s => document.querySelector(s);
function toast(msg){ /* popups disabled */ }
function fmt(n){ return 'GH₵ '+Number(n).toLocaleString('en-GH',{minimumFractionDigits:2,maximumFractionDigits:2}); }

/* ---------- betslip ---------- */
let slip=[]; let mode='REAL'; let betType='multiple';
function toggleSlip(open){ $('#slipDrawer').classList.toggle('open',open); $('#overlay').classList.toggle('show',open); }
function setMode(m){ mode=m; $('#tabReal').classList.toggle('on',m==='REAL'); $('#tabSim').classList.toggle('on',m==='SIM'); }
function setBetType(t){ betType=t; document.querySelectorAll('#betTypes button').forEach(b=>b.classList.toggle('on',b.dataset.bt===t)); renderSlip(); }
function qStake(n){ const i=$('#stake'); i.value=(parseFloat(i.value)||0)+n; renderSlip(); }
function bonusPct(n){ if(n<3) return 0; return Math.min(5+(n-3)*5, 50); } /* 3=5%, 4=10% ... cap 50% */
function addSel(matchId, pick){
  const m = matchById(matchId); if(!m) return;
  const team = pick===0?m.home:(pick===2?m.away:'Draw');
  const ex = slip.findIndex(s=>s.id===m.id);
  if(ex>=0 && slip[ex].pickIdx===pick){ removeSel(m.id); return; }
  const sel = {id:m.id, league:leagueName(m.league), teams:m.home+' vs '+m.away, pick:team, pickIdx:pick, odd:m.odds[pick], time:(m.time||('In-Play '+(m.clock||m.min+"'")))};
  if(ex>=0) slip[ex]=sel; else slip.push(sel);
  document.querySelectorAll(`[data-odd="${m.id}-${pick}"]`).forEach(b=>b.classList.add('sel'));
  document.querySelectorAll(`[data-odd^="${m.id}-"]`).forEach(b=>{ if(!b.dataset.odd.endsWith('-'+pick)) b.classList.remove('sel'); });
  if(slip.length===1) setBetType('single'); else if(slip.length>1&&betType==='single') setBetType('multiple');
  renderSlip();
}
function removeSel(id){ slip=slip.filter(s=>String(s.id)!==String(id)); document.querySelectorAll(`[data-odd^="${id}-"]`).forEach(b=>b.classList.remove('sel')); if(slip.length===1) setBetType('single'); renderSlip(); syncMktSel(); }
function renderSlip(){
  const n=slip.length;
  const tot=n? slip.reduce((a,s)=>a*s.odd,1):1;
  /* floating button count */
  const sc=$('#slipCount');
  if(sc) sc.textContent=n;
  /* v117: the floating button always shows — even with an empty slip, when
     a tap opens the Load Code page (#/verify) instead of the drawer */
  const fab=$('#slipFab');
  if(fab) fab.style.display='';
  /* selections */
  const box=$('#selList');
  if(box){
    /* v113: selections show like the sheet's legs — football icon, pick +
       green odds, teams, then market/league/time (only the parts that exist,
       so a loaded code never shows a bare ' · ' line). */
    const mktLab=m=>({'CORRECT_SCORE':'Correct Score','1X2':'1X2','MATCH_RESULT':'1X2','OVER_UNDER':'Over / Under','BTTS':'Both Teams To Score'}[String(m||'').toUpperCase()]||String(m||'').replace(/_/g,' '));
    const ballSvg='<svg width="26" height="26" viewBox="0 0 24 24" style="flex:none;margin-top:2px"><circle cx="12" cy="12" r="10" fill="#fff" stroke="#141416" stroke-width="1.2"/><path d="M12 7.2l3.3 2.4-1.3 3.9h-4L8.7 9.6z" fill="#141416"/><path d="M12 7.2V3.6M15.3 9.6l3.9-1.6M14 13.5l2.5 3.9M10 13.5L7.5 17.4M8.7 9.6L4.8 8" stroke="#141416" stroke-width="1" fill="none" stroke-linecap="round"/></svg>';
    box.innerHTML = n? slip.map(s=>{
      const meta=[mktLab(s.market),s.league,s.time].map(x=>String(x||'').trim()).filter(Boolean).join(' · ');
      return `<div class="sel-item"><button class="rm" onclick="removeSel('${s.id}')" aria-label="Remove">✕</button><div style="display:flex;gap:10px"><div style="flex:none">${ballSvg}</div><div style="flex:1;min-width:0;padding-right:24px"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><span style="font-weight:800;font-size:14px;color:#141416">${esc(s.pick)}</span><b style="font-size:14px;color:#E10600;white-space:nowrap">@ ${s.odd.toFixed(2)}</b></div><div style="font-size:13px;font-weight:600;color:#1a1a1a;margin-top:2px">${esc(s.teams)}</div>${meta?`<div style="font-size:11.5px;color:#6f7280;margin-top:2px">${esc(meta)}</div>`:''}</div></div></div>`;
    }).join('') : '';
  }
  const ec=$('#emptyCode'); if(ec) ec.style.display=n?'none':'';
  /* stake + totals */
  const stake=parseFloat($('#stake').value)||0;
  const effOdds = (betType==='single'&&n)? slip.reduce((a,s)=>a+s.odd,0)/n : tot;
  const bp=bonusPct(n), bonus=n>=3? stake*tot*bp/100 : 0;
  $('#totOdds').textContent = (betType==='single'&&n? effOdds : tot).toFixed(2);
  const br=$('#bonusRow');
  if(br){ br.hidden = !(n>=3); if(n>=3){ $('#bonusPct').textContent='(+'+bp+'%)'; $('#bonusAmt').textContent=fmt(bonus); } }
  $('#potWin').textContent = fmt(stake*(betType==='single'&&n?effOdds:tot)+bonus);
  $('#placeBtn').disabled = !n || stake<=0;
}
/* Booking-code redeem, shared by the betslip loader + the Load Code page.
   Backend codes are the ONLY codes that survive across sessions: the Load
   Code page used to check only in-memory placedBets, so every admin-created
   code showed 'not recognised'. Redeem is public (POST /api/booking/redeem)
   but burns one redemption per call, so a code is redeemed at most once per
   page session (cached here). */
let _redeemedCache={};
async function redeemCode(code){
  const c=String(code||'').trim().toUpperCase();
  if(!c) return {ok:false,msg:'Enter a booking code'};
  if(_redeemedCache[c]) return _redeemedCache[c];
  let r;
  try{ r=await BAPI.call('/api/booking/redeem',{method:'POST',body:{code:c}}); }
  catch(e){ return {ok:false,msg:e.message||'Could not load code'}; }
  const d=(r&&r.data)||r||{};
  const sels=Array.isArray(d.enrichedSelections)?d.enrichedSelections:[];
  if(!sels.length) return {ok:false,msg:'Code '+c+' has no selections'};
  const res={ok:true,code:c,booking:d.booking||{},selections:sels,totalOdds:Number(d.currentTotalOdds||0)};
  _redeemedCache[c]=res;
  return res;
}
function slipFromRedeemed(res){
  return res.selections.map(s=>({
    id: s.fixture_id||s.matchId||'',
    league: s.league||'',
    teams: ((s.homeTeam&&s.awayTeam)?(s.homeTeam+' vs '+s.awayTeam):(s.match||'')),
    pick: String(s.pick||''),
    odd: Number(s.odds)||0,
    time: '',
    market: s.market||''
  })).filter(s=>s.id&&s.odd>0);
}
function loadRedeemedIntoSlip(res){
  const entries=slipFromRedeemed(res);
  if(!entries.length) return false;
  slip=entries;
  const st=document.getElementById('stake');
  if(st&&res.booking&&res.booking.stake!=null) st.value=res.booking.stake;
  document.querySelectorAll('[data-odd]').forEach(b=>b.classList.remove('sel'));
  renderSlip();
  return true;
}
function loadCode(){
  const c=($('#bookCode').value||'').trim().toUpperCase();
  if(!c) return toast('Enter a booking code');
  loadCodeAsync(c);
}
async function loadCodeAsync(c){
  const res=await redeemCode(c);
  if(!res.ok) return toast(res.msg);
  if(!loadRedeemedIntoSlip(res)) return toast('Code '+c+' has no usable selections');
  toast('Code '+c+' loaded — '+slip.length+' selection'+(slip.length===1?'':'s'));
}
let placedBets=[];
function clearSlip(){ slip=[]; document.querySelectorAll('[data-odd]').forEach(b=>b.classList.remove('sel')); $('#bookCode').value=''; renderSlip(); }
function shareCode(c){
  const done=()=>toast('Booking code '+c+' copied');
  if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(c).then(done).catch(()=>toast('Code: '+c)); }
  else toast('Code: '+c);
}
function bookBet(){
  if(!slip.length) return toast('Add selections first');
  const code='GB'+Math.random().toString(36).slice(2,8).toUpperCase();
  const stake=parseFloat($('#stake').value)||0;
  const tot=slip.reduce((a,s)=>a*s.odd,1);
  recentCodes.unshift(code); recentCodes=recentCodes.slice(0,5);
  toggleSlip(false);
  toast('Bet booked! Code '+code+' · Share it to load this slip');
}
let recentCodes=[];
function placeBet(){
  const code='GB'+Math.random().toString(36).slice(2,8).toUpperCase();
  const stake=parseFloat($('#stake').value)||0;
  const tot=slip.reduce((a,s)=>a*s.odd,1);
  placedBets.unshift({code, date:'Today '+new Date().toTimeString().slice(0,5), stake, odds:tot,
    legs:slip.map(s=>[s.teams, s.pick+' @ '+s.odd.toFixed(2)]), status:'open'});
  const win=$('#potWin').textContent;
  slip=[]; document.querySelectorAll('[data-odd]').forEach(b=>b.classList.remove('sel')); renderSlip(); toggleSlip(false);
  location.hash='#/open-bets';
  setTimeout(()=>toast('Bet placed! Booking code '+code+' · Potential '+win),300);
}
function addSelMarket(matchId,label,odd){
  const m=matchById(matchId); if(!m) return;
  const mi=slip.findIndex(s=>s.id===m.id);
  if(mi>=0 && slip[mi].pick===label){ removeSel(m.id); return; }
  const sel={id:m.id, league:leagueName(m.league), teams:m.home+' vs '+m.away, pick:label, odd, time:(m.time||('In-Play '+(m.clock||m.min+"'")))};
  if(mi>=0) slip[mi]=sel; else slip.push(sel);
  renderSlip(); syncMktSel();
}

function shortId(id){ const s=String(id); return s.length>10? s.slice(0,8)+'…' : s; }
function crestShield(name, big){
  const cls=big==='xl'?' xl':(big?' big':'');
  const {col, ini} = crest(name);
  return `<svg class="crest-svg${cls}" viewBox="0 0 48 52"><path d="M24 2l19 8.2V25c0 12.7-8.6 20.3-19 23.4C13.6 45.3 5 37.7 5 25V10.2z" fill="${col}" stroke="rgba(0,0,0,.3)" stroke-width="1.6"/><path d="M24 6.5l15 6.5v12c0 10-6.8 16-15 18.6-8.2-2.6-15-8.6-15-18.6V13z" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="1.2"/><text x="24" y="31" text-anchor="middle" fill="#fff" font-size="15" font-weight="900" font-family="Fredoka,Arial,sans-serif">${ini}</text></svg>`;
}
/* N5 team badges: a stored override wins over the feed logo wherever
   team crests render. window._teamBadges is {team: logoUrl}, loaded
   once at boot from GET /api/public/team-badges (loadTeamBadges) and
   refreshed after an SA badge save. */
function teamBadgeLogo(name){
  const m=window._teamBadges; if(!m) return '';
  if(m[name]) return m[name];
  const k=Object.keys(m).find(x=>x.toLowerCase()===String(name).toLowerCase());
  return k?m[k]:'';
}
async function loadTeamBadges(){
  try{
    const r=await BAPI.call('/api/public/team-badges');
    const d=(r&&r.data!==undefined)?r.data:r;
    if(d&&typeof d==='object'){ window._teamBadges=d; return true; }
  }catch(e){}
  return false;
}
function crestSVG(name, big, logo){
  const cls=big==='xl'?' xl':(big?' big':'');
  const ov=teamBadgeLogo(name); if(ov) logo=ov; /* stored override wins */
  if(logo&&/svgrepo\.com|\/soccer\.svg($|\?)/.test(logo)) logo=''; /* backend placeholder is not a real logo */
  if(!logo){ try{ logo=(typeof RND!=='undefined'&&RND.logoSrc)?RND.logoSrc(name):''; }catch(e){ logo=''; } }
  if(logo){ const safe=String(name).replace(/'/g,"\\'"); return `<img class="crest-svg${cls}" src="${logo}" alt="" loading="lazy" onerror="this.onerror=null;this.outerHTML=crestShield('${safe}','${big||''}')"/>`; }
  return crestShield(name, big);
}
/* ---------- shared components ---------- */
function oddBtn(m,i,dark){
  if(dark) return `<button class="odd-d" data-odd="${m.id}-${i}" onclick="event.stopPropagation();addSel('${m.id}',${i})">${m.odds[i].toFixed(2)}</button>`;
  return `<button class="odd" data-odd="${m.id}-${i}" onclick="event.stopPropagation();addSel('${m.id}',${i})"><span class="k">${['1','X','2'][i]}</span><span class="v">${m.odds[i].toFixed(2)}</span></button>`;
}
function oddVal(m,i){
  return `<button class="odd-v" data-odd="${m.id}-${i}" onclick="event.stopPropagation();addSel('${m.id}',${i})">${m.odds[i].toFixed(2)}</button>`;
}
function badges(m){
  return `${m.hot?'<span class="badge hot">HOT<i class="msr">&#xE80E;</i></span>':''}${m.best?'<span class="badge best">BEST ODDS<i class="msr">&#xEA3F;</i></span>':''}`;
}
function matchCard(m){
  return `<div class="mcard" onclick="location.hash='#/match/${m.id}'">
    <div class="mcard-badges">${badges(m)}<span class="league-link">${leagueName(m.league)}</span><span class="mtime" style="margin-left:auto">${m.time} | ${m.day||'Today'}</span></div>
    <div class="mcard-mid">
      ${crestSVG(m.home,false,m.logoH)}
      ${crestSVG(m.away,false,m.logoA)}
    </div>
    <div class="mcard-teams"><span>${m.home}</span><span class="x12">1X2</span><span style="text-align:right">${m.away}</span></div>
    <div class="odds3">${oddBtn(m,0)}${oddBtn(m,1)}${oddBtn(m,2)}</div>
  </div>`;
}
function liveRow(m, noLogo){
  const score = m.sport && m.sport!=='Football' ? `${m.hs} - ${m.as}` : `${m.hs}<br/>${m.as}`;
  const odds = m.odds[1]===0
    ? `<button class="odd-d" data-odd="${m.id}-0" onclick="event.stopPropagation();addSel('${m.id}',0)">${m.odds[0].toFixed(2)}</button><button class="odd-d" data-odd="${m.id}-2" onclick="event.stopPropagation();addSel('${m.id}',2)">${m.odds[2].toFixed(2)}</button>`
    : oddBtn(m,0,true)+oddBtn(m,1,true)+oddBtn(m,2,true);
  const teamLogo=(n,l)=>{ if(noLogo) return ''; const c=crestSVG(n,false,l||''); return `<span style="display:inline-flex;vertical-align:-4px;margin-right:6px">${c}</span>`; };
  return `<div class="lrow" onclick="location.hash='#/match/${m.id}'">
    <div class="lrow-meta"><span class="dot pulse"></span><span>${m.league}</span>${m.hot?'<span class="badge hot">HOT<i class="msr">&#xE80E;</i></span>':''}<span class="lrow-timer">${m.clock||(m.min>90?'90+':m.min+'&prime;')}</span></div>
    <div class="lrow-main">
      <div class="lrow-teams"><span>${teamLogo(m.home,m.logoH)}${m.home}</span><span>${teamLogo(m.away,m.logoA)}${m.away}</span></div>
      <div class="lrow-score">${score}</div>
      <div class="lrow-odds">${odds}</div>
    </div>
  </div>`;
}
function tagPill(m){
  const tags=[
    ['phot','🔥','hot'],
    ['pbest','🏆','best odds'],
    ['psuper','⚡','super'],
    ['ptop','⭐','top'],
    ['pboost','🚀','boosted']
  ];
  return tags[Math.floor(Math.random()*tags.length)];
}
function leagueRow(m, date){
  const tg=tagPill(m);
  return `<div class="lg-card" onclick="location.hash='#/match/${m.id}'">
    <span class="ptag2 ${tg[0]}">${tg[2]}<span class="pemo">${tg[1]}</span></span>
    <div class="lg-top">${date?`<span class="lg-date2">${date}</span>`:''}<span class="lg-league">${leagueName(m.league)}</span><span class="lg-time" style="margin-left:auto">${m.time}</span><span class="lg-chart" style="margin-left:0"><svg viewBox="0 0 24 24"><path d="M3 17l5-6 4 3 6-8"/><path d="M3 21h18"/></svg></span></div>
    <div class="lg-main">
      <div><div class="lg-teams">${m.home}<br/>${m.away}</div><div class="lg-count">+${m.markets} <b>›</b></div></div>
      <div class="lrow-odds">${oddVal(m,0)}${oddVal(m,1)}${oddVal(m,2)}</div>
    </div>
  </div>`;
}
function promoTiles(){
  const t=[['p1','Aviator'],['p2','Lucky Numbers'],['p3','vFootball'],['p4','Mines'],['p5','Plinko'],['p6','Dice']];
  return `<div class="promos">`+t.map((x,i)=>`<div class="promo ${x[0]}" onclick="toast('${x[1]} is coming soon')"><b>${x[1]}</b></div>`).join('')+`</div>`;
}
const ICO={
  trophy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="22" height="22"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H4a3 3 0 0 0 3 5M17 5h3a3 3 0 0 1-3 5M12 14v3M8 21h8M9 17h6"/></svg>',
  tv:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="22" height="22"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M9 21h6"/></svg>',
  code:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="22" height="22"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h7v7h-7z"/></svg>',
  plane:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="22" height="22"><path d="M2 12l20-8-8 20-3-8z"/><path d="M11 12l9-8"/></svg>',
  spark:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="22" height="22"><path d="M12 2l2 7h7l-5 5 2 8-6-5-6 5 2-8-5-5h7z"/></svg>',
  search:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="22" height="22"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>'
};
function quickLinks(){
  const q=[[ICO.trophy,'All Sports','#/sports'],[ICO.tv,'Live','#/live'],[ICO.code,'Load Code','#/verify'],[ICO.plane,'Aviator','toast:Aviator is coming soon'],[ICO.spark,'Virtuals','#/virtual'],[ICO.search,'Verify Bet','#/verify-bet']];
  return `<div class="qlinks">`+q.map(x=> x[2].indexOf('toast:')===0 ? `<a class="qlink" onclick="toast('${x[2].slice(6)}')">${x[0]}<span>${x[1]}</span></a>` : `<a class="qlink" href="${x[2]}">${x[0]}<span>${x[1]}</span></a>`).join('')+`</div>`;
}
function winners(){
  if(!WINNERS.length) return '';
  const tro='<i class="msr">&#xE71A;</i>';
  const cards=WINNERS.map(w=>`<div class="win-wrap"><div class="win"><span class="trophy">${tro}</span><div class="who">${w.who} won</div><div class="amt">${w.amt}</div><div class="in">${w.game}</div></div><div class="win-age">${w.age}</div></div>`).join('');
  return `<div class="win-row auto">${cards}${cards}</div>`;
}
function setNav(route){
  document.querySelectorAll('#topnav a').forEach(a=>a.classList.toggle('on',a.dataset.r===route));
  document.querySelectorAll('#mnav a').forEach(a=>a.classList.toggle('on',a.dataset.r===route));
}

/* ---------- pages ---------- */
function marketTabs(){
  return `<div class="mtabs-row"><div class="mtabs" style="border-top:none">${['1X2','O/U','DC','1st Half O/U','Handicap','Home C'].map((s,i)=>`<button class="mtab${i===0?' on':''}">${s}</button>`).join('')}</div>
  <div class="half-toggle"><button class="on">1st</button><button>2nd</button></div></div>`;
}
document.addEventListener('click',e=>{ const b=e.target.closest('.half-toggle button'); if(b){ b.parentElement.querySelectorAll('button').forEach(x=>x.classList.remove('on')); b.classList.add('on'); } });
const PZ_TROPHY='<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/></svg>';
const PZ_STAR='<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 8.2l7.1-.6z"/></svg>';
const PZ_ARROW='<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 4l-1.4 1.4L16.2 11H4v2h12.2l-5.6 5.6L12 20l8-8z"/></svg>';
const PZ_SLIDES=[
  {img:'img/prize-iphone.webp', eyebrow:PZ_TROPHY+' MEGA PRIZE DRAW', title:'WIN AN<br/><span>iPHONE 16</span>', sub:"Place a bet of GH₵ 20+ and you're in the draw. New winner every Sunday.", cta:'Bet Now '+PZ_ARROW, href:'#/sports'},
  {img:'img/prize-car.webp', eyebrow:PZ_TROPHY+' MEGA PRIZE DRAW', title:'WIN A<br/><span>BRAND NEW CAR</span>', sub:'Every bet is a ticket. The grand draw happens 31 Dec 2026.', cta:'Bet Now '+PZ_ARROW, href:'#/sports'},
  {img:'img/league-epl.webp', eyebrow:PZ_STAR+' TOP LEAGUE', title:'PREMIER<br/><span>LEAGUE</span>', sub:"The world's most-watched league. Every match, best odds.", cta:'View Matches '+PZ_ARROW, href:'#/sports/football'},
  {img:'img/league-laliga.webp', eyebrow:PZ_STAR+' TOP LEAGUE', title:'<span>LALIGA</span>', sub:"Spain's finest clubs battle under the lights.", cta:'View Matches '+PZ_ARROW, href:'#/sports/football'},
  {img:'img/league-bundesliga.webp', eyebrow:PZ_STAR+' TOP LEAGUE', title:'<span>BUNDESLIGA</span>', sub:'German football. Relentless pace, goals guaranteed.', cta:'View Matches '+PZ_ARROW, href:'#/sports/football'},
  {img:'img/league-seriea.webp', eyebrow:PZ_STAR+' TOP LEAGUE', title:'SERIE <span>A</span>', sub:'Italian tactical masterclasses every week.', cta:'View Matches '+PZ_ARROW, href:'#/sports/football'},
  {img:'img/league-ligue1.webp', eyebrow:PZ_STAR+' TOP LEAGUE', title:'LIGUE <span>1</span>', sub:"France's brightest talents on the biggest stage.", cta:'View Matches '+PZ_ARROW, href:'#/sports/football'},
  {img:'img/league-eredivisie.webp', eyebrow:PZ_STAR+' TOP LEAGUE', title:'<span>EREDIVISIE</span>', sub:'Dutch attacking football at its finest.', cta:'View Matches '+PZ_ARROW, href:'#/sports/football'},
];
function prizeHero(){
  const plain=s=>s.title.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
  const slides=PZ_SLIDES.map((s,i)=>`<a href="${s.href}" class="pz-slide${i===0?' on':''}" style="background-image:url('${s.img}')">
      <div class="pz-copy"><span class="pz-eyebrow">${s.eyebrow}</span>
      <div class="pz-title">${s.title}</div>
      <div class="pz-sub">${s.sub}</div></div>
      <span class="pz-cta">${s.cta}</span></a>`).join('');
  const dots=PZ_SLIDES.map((s,i)=>`<button class="${i===0?'on':''}" onclick="pzGo(${i})" aria-label="Show ${plain(s)}"></button>`).join('');
  return `<div class="prize-hero" id="prizeHero"><div class="pz-slides">${slides}</div><div class="pz-dots">${dots}</div>
  <div class="pz-count">ScoreVault</div></div>`;
}
let pzIdx=0, pzTimer=null;
const PZ_REDUCED=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function pzGo(i){
  pzIdx=i;
  document.querySelectorAll('.pz-slide').forEach((el,k)=>el.classList.toggle('on',k===i));
  document.querySelectorAll('.pz-dots button').forEach((el,k)=>el.classList.toggle('on',k===i));
  pzRestart();
}
function pzRestart(){ clearInterval(pzTimer); if(PZ_REDUCED) return; pzTimer=setInterval(()=>{ if(document.getElementById('prizeHero')) pzGo((pzIdx+1)%PZ_SLIDES.length); },5000); }
function pzSwipe(){
  const hero=document.getElementById('prizeHero'); if(!hero||hero.dataset.sw) return; hero.dataset.sw='1';
  let x0=null;
  hero.addEventListener('touchstart',e=>{x0=e.touches[0].clientX},{passive:true});
  hero.addEventListener('touchend',e=>{
    if(x0===null) return; const dx=e.changedTouches[0].clientX-x0; x0=null;
    if(Math.abs(dx)>40) pzGo((pzIdx+1)%PZ_SLIDES.length);
  },{passive:true});
}
if(!window._pzVis){ window._pzVis=true; document.addEventListener('visibilitychange',()=>{ if(document.hidden) clearInterval(pzTimer); else if(document.getElementById('prizeHero')) pzRestart(); }); }

/* ================= v170: dark mode + live mode (whole site) ================= */
let LIVE_MODE=false;
const THEME_MOON='<svg viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
const THEME_SUN='<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
function themeIsDark(){ try{ return localStorage.getItem('scorevault_theme')==='dark'; }catch(e){ return false; } }
function applyTheme(){
  const dark=themeIsDark();
  if(dark) document.body.classList.add('dark'); else document.body.classList.remove('dark');
  const b=document.getElementById('themeBtn');
  if(b){ b.innerHTML=dark?THEME_SUN:THEME_MOON; if(dark) b.classList.add('on'); else b.classList.remove('on'); b.setAttribute('aria-label',dark?'Light mode':'Dark mode'); }
  const st=document.getElementById('acctThemeState'); if(st){ if(dark) st.classList.add('on'); else st.classList.remove('on'); }
}
function toggleTheme(){ try{ localStorage.setItem('scorevault_theme',themeIsDark()?'light':'dark'); }catch(e){} applyTheme(); }
function liveModeOn(){ try{ return localStorage.getItem('scorevault_live')==='1'; }catch(e){ return false; } }
function applyLiveMode(){
  LIVE_MODE=liveModeOn();
  if(LIVE_MODE) document.body.classList.add('live-mode'); else document.body.classList.remove('live-mode');
  const b=document.getElementById('liveBtn'); if(b){ if(LIVE_MODE) b.classList.add('on'); else b.classList.remove('on'); }
  const st=document.getElementById('acctLiveState'); if(st){ if(LIVE_MODE) st.classList.add('on'); else st.classList.remove('on'); }
}
function toggleLiveMode(){
  try{ localStorage.setItem('scorevault_live',liveModeOn()?'0':'1'); }catch(e){}
  applyLiveMode();
  const h=(location.hash||'#/').slice(1).split('?')[0];
  if(h==='/'||h==='/live') render();
}
/* Live-mode home: in-play matches only. The live feed already refreshes
   every ~5s via the bootLive worker, so these rows stay fresh on their own. */
function liveHomeHtml(){
  const skel='<div class="md-skel"><i></i><i></i><i></i></div>';
  const liveRows=LIVE_MATCHES.filter(m=>!m.sport||m.sport==='Football');
  const n=LIVE_MATCHES.length;
  return `<div class="wrap"><div class="live-banner"><span class="dot pulse"></span><div><b>LIVE MODE</b><span>${n} in-play match${n===1?'':'es'} right now</span></div><button onclick="toggleLiveMode()">Show all</button></div></div>
  <div class="live"><div class="wrap">
      <div class="live-tabs"><span class="live-title">LIVE</span>
      ${['Football','Table Tennis','Tennis','Basketball','Volleyball'].map((s,i)=>`<button class="stab${i===0?' on':''}" onclick="filterLive('${s}',this)">${s}</button>`).join('')}</div>
      ${marketTabs()}
      <div class="live-cols"><span>1</span><span>X</span><span>2</span></div>
      <div id="liveRows">${!LIVE_DATA?skel:(liveRows.map(m=>liveRow(m,true)).join('')||'<div style="padding:20px;color:#9a9ba2;font-size:13px">No live matches right now.</div>')}</div>
  </div></div>`;
}


function pgHome(){
  if(LIVE_MODE) return liveHomeHtml();
  /* v140: featured games lead with featured (hot) matches first — admin
     games created as featured show here before the regular feed. */
  const feat=MATCHES.filter(m=>m.hot).concat(MATCHES.filter(m=>!m.hot)).slice(0,6);
  const today=MATCHES.slice(6,14), tomorrow=MATCHES.slice(14);
  const lgList = today.map(m=>leagueRow(m,m.day)).join('')+tomorrow.map(m=>leagueRow(m,m.day)).join('');
  const skel='<div class="md-skel"><i></i><i></i><i></i></div>';
  const liveRows=LIVE_MATCHES.filter(m=>!m.sport||m.sport==='Football');
  return `<div class="wrap">
    ${prizeHero()}${promoTiles()}${quickLinks()}
    ${featChips()}
    <div class="feat-row" id="featRow">${LIVE_DATA?(feat.map(matchCard).join('')||'<div style="padding:16px;color:#9a9ba2;font-size:13px">No featured matches right now.</div>'):skel}</div>
  </div>
  ${(!LIVE_DATA || LIVE_MATCHES.length>0) ? `<div class="live"><div class="wrap">
      <div class="live-tabs"><span class="live-title">LIVE</span>
      ${['Football','Table Tennis','Tennis','Basketball','Volleyball'].map((s,i)=>`<button class="stab${i===0?' on':''}" onclick="filterLive('${s}',this)">${s}</button>`).join('')}</div>
      ${marketTabs()}
      <div class="live-cols"><span>1</span><span>X</span><span>2</span></div>
      <div id="liveRows">${!LIVE_DATA?skel:(liveRows.map(m=>liveRow(m,true)).join('')||'<div style="padding:20px;color:#9a9ba2;font-size:13px">No live matches right now.</div>')}</div>
  </div></div>` : ''}
  <div class="wrap">
    <div class="lg-list-plain" id="leagueList">${LIVE_DATA?(lgList||'<div style="padding:20px;color:#9a9ba2;font-size:13px">No upcoming matches right now.</div>'):skel}</div>
    ${winners()}
  </div>`;
}
function scrollFeat(d){ const r=$('#featRow'); if(r) r.scrollBy({left:d*320,behavior:'smooth'}); }
function featChips(){
  const counts={};
  MATCHES.forEach(m=>{const l=leagueName(m.league); counts[l]=(counts[l]||0)+1});
  const top=Object.keys(counts).sort((a,b)=>counts[b]-counts[a]).slice(0,5);
  return `<div class="chips"><span class="chip on" onclick="filterFeat('__all',this)">Top Football</span>${top.map(l=>`<span class="chip" onclick="filterFeat('${jsEsc(l)}',this)">${l}</span>`).join('')}</div>`;
}
function filterFeat(league, el){
  document.querySelectorAll('.chips .chip').forEach(c=>c.classList.remove('on')); el.classList.add('on');
  const list=league==='__all'?MATCHES.slice(0,12):MATCHES.filter(m=>leagueName(m.league)===league);
  document.getElementById('featRow').innerHTML=list.slice(0,12).map(matchCard).join('')||'<div style="padding:16px;color:#9a9ba2;font-size:13px">No matches in this league right now.</div>';
}
function filterLive(sport,el){
  document.querySelectorAll('.stab').forEach(b=>b.classList.remove('on')); el.classList.add('on');
  const rows=LIVE_MATCHES.filter(m=>(m.sport||'Football')===sport);
  $('#liveRows').innerHTML = rows.length? rows.map(m=>liveRow(m,true)).join('') : '<div style="padding:20px;color:#9a9ba2;font-size:13px">No live matches in '+sport+' right now.</div>';
}
/* Background live refresh — NEVER full-render(): render() replaces #app
   AND scrolls to top, so every 5s worker tick yanked a slow scroller back
   to the black live section while they were reading the white upcoming
   list, over and over (the scroll loop). Update only the live rows in
   place, honouring the active sport tab. Returns false when there is no
   live container on the page (home with no live section). */
function refreshLiveRows(){
  const lr=document.getElementById('liveRows');
  if(!lr) return false;
  const tab=document.querySelector('.live-tabs .stab.on');
  const sport=tab?tab.textContent.trim():'Football';
  const rows=LIVE_MATCHES.filter(m=>(m.sport||'Football')===sport);
  lr.innerHTML = rows.length? rows.map(m=>liveRow(m,true)).join('') : '<div style="padding:20px;color:#9a9ba2;font-size:13px">No live matches in '+sport+' right now.</div>';
  return true;
}
function pgLive(){
  return `<div class="live-page"><div class="wrap">
    <div class="live-tabs"><span class="live-title">LIVE</span>
    ${['Football','Table Tennis','Tennis','Basketball','Volleyball'].map((s,i)=>`<button class="stab${i===0?' on':''}" onclick="filterLive('${s}',this)">${s}</button>`).join('')}</div>
    ${marketTabs()}
    <div class="live-cols"><span>1</span><span>X</span><span>2</span></div>
    <div id="liveRows">${!LIVE_DATA?'<div class="md-skel"><i></i><i></i><i></i></div>':(LIVE_MATCHES.filter(m=>!m.sport||m.sport==='Football').map(liveRow).join('')||'<div style="padding:20px;color:#9a9ba2;font-size:13px">No live matches right now.</div>')}</div>
  </div></div>`;
}
function pgSports(){
  return `<div class="wrap" style="padding-top:14px">
  <div class="search-bar"><input placeholder="Search sports, leagues, teams…" oninput="sportSearch(this.value)"/></div>
  <div class="card" style="padding:6px 14px" id="azList">${SPORTS_AZ.map(s=>`<a class="az-row" href="#/sports/football"><span class="sport-ico" style="color:var(--brand-dark)">${SPORT_ICONS[s.name]||''}</span> ${s.name}</a>`).join('')}</div></div>`;
}
function sportSearch(q){
  q=q.toLowerCase();
  document.querySelectorAll('#azList .az-row').forEach(r=>{ r.style.display = r.textContent.toLowerCase().includes(q)?'':'none'; });
}
function pgSportDetail(){
  const groups={};
  MATCHES.forEach(m=>{ const l=leagueName(m.league); (groups[l]=groups[l]||[]).push(m); });
  return `<div class="wrap" style="padding-top:14px">
  ${Object.keys(groups).map(l=>`<div class="lg-list-plain">${groups[l].map(leagueRow).join('')}</div>`).join('')}
  </div>`;
}
/* ================= MATCH DETAIL (rich) ================= */
function jsEsc(s){ return String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'"); }
function mdTab(t, el){
  document.querySelectorAll('.md-tabs button').forEach(b=>b.classList.remove('on'));
  el.classList.add('on');
  ['odds','lineups','events','stats','pred','h2h'].forEach(x=>{ const p=document.getElementById('md'+x[0].toUpperCase()+x.slice(1)); if(p) p.hidden = x!==t; });
}
function pgMatch(id){
  let m=matchById(id);
  if(!m){
    setTimeout(()=>mdFetchDirect(id),0);
    return `<div class="wrap"><div class="md-skel" style="margin-top:16px"><i></i><i></i><i></i></div></div>`;
  }
  const live = m.isLive || (m.min>0);
  const mid = live
    ? `<span class="md-live2"><i class="dot pulse"></i><b data-clock-ko="${m.ko||''}" data-clock-sport="${m.sport||''}">${m.clock||m.min+"'"}</b></span><div class="md-score2">${m.hs}<em>:</em>${m.as}</div>`
    : `<div class="md-vs2">VS</div><div class="md-ko2"><span>${m.time}</span><small>${m.day||''}</small></div>`;
  return `<div class="md spb">
    <div class="spb-crumb"><a class="crumb-back" href="#/sports/football" aria-label="Back">‹</a><div class="crumb-tx"><span class="crumb-league">${leagueName(m.league)}</span><span class="crumb-match">${m.home} vs ${m.away}</span></div></div>
    <div class="md-hero2"><div class="md-hero2-glow"></div><div class="md-hero2-sheen"></div>
      <div class="md-hero2-lg">${leagueName(m.league)}</div>
      <div class="md-hero2-teams">
        <div class="md-hero2-team">${crestSVG(m.home,'xl',m.logoH)}<b>${m.home}</b></div>
        <div class="md-hero2-mid">${mid}</div>
        <div class="md-hero2-team">${crestSVG(m.away,'xl',m.logoA)}<b>${m.away}</b></div>
      </div>
    </div>
    <div class="md-tabs spb-tabs"><button class="on" onclick="mdTab('odds',this)">Odds</button><button onclick="mdTab('lineups',this)">Lineups</button><button onclick="mdTab('events',this)">Events</button><button onclick="mdTab('stats',this)">Stats</button><button onclick="mdTab('pred',this)">Prediction</button><button onclick="mdTab('h2h',this)">H2H</button></div>
    <div id="mdOdds"><div id="mdOddsBody"><div class="md-skel"><i></i><i></i><i></i></div></div></div>
    <div id="mdLineups" hidden><div id="mdLineupsBody"></div></div>
    <div id="mdEvents" hidden><div id="mdEventsBody"></div></div>
    <div id="mdStats" hidden><div id="mdStatsBody"></div></div>
    <div id="mdPred" hidden><div id="mdPredBody"></div></div>
    <div id="mdH2h" hidden><div id="mdH2hBody"></div></div>
  </div>`;
}
function mktCard(title, inner, cat){
  return `<div class="spb-mkt" data-cat="${cat||'main'}"><button class="spb-mkt-h" onclick="this.parentElement.classList.toggle('closed')"><b>${title}</b><span class="spb-chev">›</span></button><div class="spb-mkt-b">${inner}</div></div>`;
}
function mktOddBtn(id, label, sub, odd){
  if(!(odd>0)) return '';
  return `<button class="spb-odd" data-mkt="${id}‖${label.replace(/"/g,'&quot;')}" onclick="addSelMarket('${id}','${jsEsc(label)}',${odd})"><span>${sub||label}</span><b>${Number(odd).toFixed(2)}</b></button>`;
}
function syncMktSel(){
  document.querySelectorAll('#mdOdds .spb-odd.sel').forEach(b=>b.classList.remove('sel'));
  slip.forEach(x=>{
    try{ const b=document.querySelector('#mdOdds .spb-odd[data-mkt="'+CSS.escape(x.id+'‖'+x.pick)+'"]'); if(b) b.classList.add('sel'); }catch(e){}
  });
}
const MKT_CATS=[['all','All'],['main','Main'],['goals','Goals'],['half','Half'],['specials','Specials']];
function mktCatTabs(){
  return `<div class="spb-cats">${MKT_CATS.map((c,i)=>`<button class="${i===0?'on':''}" onclick="mktCat('${c[0]}',this)">${c[1]}</button>`).join('')}</div>`;
}
function mktCat(cat, el){
  document.querySelectorAll('.spb-cats button').forEach(b=>b.classList.remove('on')); el.classList.add('on');
  document.querySelectorAll('#mdOdds .spb-mkt').forEach(mk=>{ mk.style.display=(cat==='all'||mk.dataset.cat===cat)?'':'none'; });
}
function sbOdd(list, sel){
  const o=(list||[]).find(x=>x.bookmaker==='SpeedBet'&&x.selection===sel)||(list||[]).find(x=>x.selection===sel);
  return o?parseFloat(o.odd):0;
}
let MD_DATA=null, MD_BM='SpeedBet';
function mdBookmaker(bm, el){
  MD_BM=bm;
  document.querySelectorAll('.bm-chip').forEach(c=>c.classList.remove('on'));
  if(el) el.classList.add('on');
  const m=matchById(MD_DATA?MD_DATA.id:''); if(m&&MD_DATA) renderMdOdds(m, MD_DATA);
}
function bmOdd(list, sel, bm){
  bm=bm||MD_BM;
  const o=(list||[]).find(x=>x.bookmaker===bm&&x.selection===sel)||(list||[]).find(x=>x.selection===sel);
  return o?parseFloat(o.odd):0;
}
function mdBmChips(all){
  const bms=[]; ['match_result','half_time','correct_score','asian_handicap'].forEach(k=>{
    ((all&&all[k])||[]).forEach(o=>{ if(o.bookmaker&&!bms.includes(o.bookmaker)) bms.push(o.bookmaker); });
  });
  const order=['SpeedBet','SportyBet','Betway','1xBet','BetKing'];
  bms.sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  if(!bms.includes(MD_BM)) MD_BM=bms[0]||'SpeedBet';
  if(!bms.length) return '';
  return `<div class="bm-row"><span class="bm-label">Bookmaker</span>${bms.map(b=>`<button class="bm-chip${b===MD_BM?' on':''}" onclick="mdBookmaker('${b}',this)">${b}</button>`).join('')}</div>`;
}
function renderMdOdds(m, all){
  const box=document.getElementById('mdOddsBody'); if(!box) return;
  const id=String(m.id);
  let html='';
  const mr=(all&&all.match_result)||[];
  const H=bmOdd(mr,m.home), D=bmOdd(mr,'Draw'), A=bmOdd(mr,m.away);
  const hh=H||m.odds[0], dd=D||m.odds[1], aa=A||m.odds[2];
  html+=mktCard('1X2 - Match Result', `<div class="spb-g3">`
    +mktOddBtn(id,m.home,'1',hh)+mktOddBtn(id,'Draw','X',dd)+mktOddBtn(id,m.away,'2',aa)+`</div>`,'main');
  /* double chance derived from 1X2 */
  if(hh>0&&dd>0&&aa>0){
    const dc=(x,y)=>Number((1/(1/x+1/y)*0.97).toFixed(2));
    html+=mktCard('Double Chance', `<div class="spb-g3">`
      +mktOddBtn(id,'1X (Home or Draw)','1X',dc(hh,dd))
      +mktOddBtn(id,'12 (Home or Away)','12',dc(hh,aa))
      +mktOddBtn(id,'X2 (Draw or Away)','X2',dc(dd,aa))+`</div>`,'main');
  }
  const ht=(all&&all.half_time)||[];
  const h1=bmOdd(ht,m.home), hd=bmOdd(ht,'Draw'), h2=bmOdd(ht,m.away);
  if(h1>0||hd>0||h2>0)
    html+=mktCard('Half Time Result', `<div class="spb-g3">`
      +mktOddBtn(id,'HT: '+m.home,'1',h1)+mktOddBtn(id,'HT: Draw','X',hd)+mktOddBtn(id,'HT: '+m.away,'2',h2)+`</div>`,'half');
  /* correct score — grouped home/draw/away */
  const cs=((all&&all.correct_score)||[]).filter(o=>o.bookmaker===MD_BM);
  if(cs.length){
    const grp={H:[],D:[],A:[]};
    cs.forEach(o=>{ const p=(o.selection||'').split('-'); const g=p.length===2?(+p[0]>+p[1]?'H':(+p[0]<+p[1]?'A':'D')):'D'; grp[g].push(o); });
    const csBtn=o=>mktOddBtn(id,'Correct Score '+o.selection,o.selection,parseFloat(o.odd));
    const sec=(t,arr)=>arr.length?`<div class="cs-sec"><span>${t}</span><div class="spb-g3">`+arr.sort((a,b)=>parseFloat(a.odd)-parseFloat(b.odd)).map(csBtn).join('')+`</div></div>`:'';
    html+=mktCard('Correct Score', sec(m.home+' wins',grp.H)+sec('Draws',grp.D)+sec(m.away+' wins',grp.A),'goals');
  }
  /* asian handicap — all lines, collapsible */
  const ah=(all&&all.asian_handicap)||[];
  if(ah.length){
    const lines={};
    ah.filter(o=>o.bookmaker===MD_BM).forEach(o=>{ const k=o.handicap||''; (lines[k]=lines[k]||[]).push(o); });
    const keys=Object.keys(lines).sort((a,b)=>parseFloat(a)-parseFloat(b));
    const showN=6, hid=keys.length>showN;
    const rows=keys.map((k,i)=>{
      const os=lines[k];
      const ho=os.find(o=>o.selection===m.home), ao=os.find(o=>o.selection===m.away);
      return `<div class="spb-g2${i>=showN?' ah-more':''}"${i>=showN?' hidden':''}>`
        +mktOddBtn(id,`AH ${m.home} (${k})`, m.home+' '+k, ho?parseFloat(ho.odd):0)
        +mktOddBtn(id,`AH ${m.away} (${k})`, m.away+' '+k, ao?parseFloat(ao.odd):0)+`</div>`;
    }).join('');
    html+=mktCard('Asian Handicap', rows+(hid?`<button class="show-more" onclick="document.querySelectorAll('#mdOdds .ah-more').forEach(e=>e.hidden=!e.hidden);this.textContent=this.textContent.includes('Show all')?'Show less':'Show all '+keys.length+' lines'">Show all ${keys.length} lines</button>`:''),'specials');
  }
  /* draftkings/espn moneyline */
  const espn=all&&all.espn&&all.espn.draftkings;
  if(espn){
    const am=v=>{ const n=parseFloat(v); return (n>0?'+':'')+v; };
    html+=mktCard('DraftKings Moneyline (US)', `<div class="spb-g3">`
      +`<div class="spb-odd static"><span>1 · ${m.home}</span><b>${am(espn.home)}</b></div>`
      +`<div class="spb-odd static"><span>X · Draw</span><b>${am(espn.draw)}</b></div>`
      +`<div class="spb-odd static"><span>2 · ${m.away}</span><b>${am(espn.away)}</b></div></div>`,'specials');
  }
  box.innerHTML=html;
  syncMktSel();
}
const MD_STAT_LABELS={possessionPct:'Possession',totalShots:'Shots',shotsOnTarget:'Shots on Target',wonCorners:'Corners',foulsCommitted:'Fouls',foulsSuffered:'Fouls Suffered',offsides:'Offsides',yellowCards:'Yellow Cards',redCards:'Red Cards',saves:'Saves',shotPct:'Shot Accuracy',passPct:'Pass Accuracy',totalPasses:'Passes',accuratePasses:'Accurate Passes',tacklesWon:'Tackles Won',totalTackles:'Tackles',tacklePct:'Tackle %',effectiveTackles:'Effective Tackles',duelsWon:'Duels Won',aerialDuelsWon:'Aerial Duels Won',interceptions:'Interceptions',blocks:'Blocked Shots',blockedShots:'Blocked Shots',clearances:'Clearances',totalClearance:'Clearances',effectiveClearance:'Effective Clearances',goalKicks:'Goal Kicks',throwIns:'Throw-ins',freeKicks:'Free Kicks',penaltiesAwarded:'Penalties Awarded',penaltyKickGoals:'Penalty Goals',totalGoals:'Goals Scored (Season)',goalsConceded:'Goals Conceded (Season)',goalAssists:'Assists (Season)',goalDifference:'Goal Difference (Season)'};
function renderMdLineups(m, rosters, keyEvents){
  /* map athlete id -> event badges (goal / cards / subs), LiveScore style */
  const badgeMap={};
  const addBadge=(aid,b)=>{ if(!aid) return; (badgeMap[String(aid)]=badgeMap[String(aid)]||[]).push(b); };
  (keyEvents||[]).forEach(e=>{
    const t=(e.type&&e.type.text)||'';
    const ps=e.participants||[];
    const aid0=ps[0]&&ps[0].athlete&&ps[0].athlete.id, aid1=ps[1]&&ps[1].athlete&&ps[1].athlete.id;
    if(t.indexOf('Goal')>=0||e.scoringPlay) addBadge(aid0,'goal');
    else if(t.indexOf('Yellow')>=0) addBadge(aid0,'yc');
    else if(t.indexOf('Red')>=0) addBadge(aid0,'rc');
    else if(t.indexOf('Substitution')>=0){ addBadge(aid0,'soff'); addBadge(aid1,'son'); }
  });
  const box=document.getElementById('mdLineupsBody'); if(!box) return;
  if(!rosters||!rosters.length){ box.innerHTML='<div class="md-empty">Lineups are not available for this match yet.</div>'; return; }
  const nm=p=>p.athlete?(p.athlete.shortName||p.athlete.displayName||''):'';
  const sideKey=p=>{ const a=String(p.position&&p.position.abbreviation||'').toUpperCase();
    if(a==='G'||a==='SUB') return 1; if(/(^|-)L/.test(a)||/^L[BMP]/.test(a)) return 0; if(/(^|-)R/.test(a)||/^R[BMP]/.test(a)) return 2; return 1; };
  /* formation pitch: full-pitch coordinates, home top, away bottom */
  const isGK=p=>/^GK?$/.test(String(p.position&&p.position.abbreviation||'').toUpperCase());
  const lum=hx=>{ const c=String(hx).replace('#',''); if(c.length<6) return 0; const r=parseInt(c.substr(0,2),16),g=parseInt(c.substr(2,2),16),b=parseInt(c.substr(4,2),16); return (0.299*r+0.587*g+0.114*b)/255; };
  const normCol=c=>String(c||'').replace('#','').toLowerCase();
  /* resolve two distinct team colours: alternateColor then defaults when primary clashes */
  const teamCols=(H,A)=>{
    let hc=normCol(H&&H.team&&H.team.color)||'1a56db';
    let ac=normCol(A&&A.team&&A.team.color)||'c81e1e';
    if(ac===hc){
      ac=normCol(A&&A.team&&A.team.alternateColor);
      if(!ac||ac===hc) ac = hc==='c81e1e' ? '1a56db' : 'c81e1e';
    }
    return ['#'+hc,'#'+ac];
  };
  const pitchTeam=(r,flip,tc)=>{
    const tn=r.team?(r.team.displayName||''):'';
    const fg=lum(tc)<0.55?'#ffffff':'#E10600';
    const starters=(r.roster||[]).filter(p=>p.starter);
    const gk=starters.filter(isGK);
    const out=starters.filter(p=>!isGK(p));
    const segs=String(r.formation||'').split('-').map(x=>parseInt(x,10)).filter(x=>x>0);
    const lines=[]; let idx=0;
    if(segs.length&&segs.reduce((a,b)=>a+b,0)===out.length){ segs.forEach(n=>{ lines.push(out.slice(idx,idx+n)); idx+=n; }); }
    else { const grp={D:[],M:[],F:[]}; out.forEach(p=>{ const a=String(p.position&&p.position.abbreviation||'M').toUpperCase(); grp['DMF'.includes(a[0])?a[0]:'M'].push(p); }); ['D','M','F'].forEach(k=>{ if(grp[k].length) lines.push(grp[k]); }); }
    const nL=lines.length;
    const yFor=li=>{ const t=nL===1?0.5:li/(nL-1); return flip? 82-t*24 : 18+t*24; };
    let dots='';
    const xFor=(i,n)=> n===1?50 : n===2 ? (i===0?33:67) : 14+(i*(72/(n-1)));
    const put=(p,x,y)=>{ const aid=p.athlete&&p.athlete.id;
      let bd=(badgeMap[String(aid)]||[]).slice();
      if(p.subbedOut&&bd.indexOf('soff')<0) bd.push('soff');
      if(p.subbedIn&&bd.indexOf('son')<0) bd.push('son');
      const bh=bd.length?`<span class="pbadges">${bd.map(b=>b==='goal'?'<span class="pbadge pgoal">⚽</span>':b==='yc'?'<span class="pbadge pyc"></span>':b==='rc'?'<span class="pbadge prc"></span>':b==='soff'?'<span class="pbadge psoff">▼</span>':'<span class="pbadge pson">▲</span>').join('')}</span>`:'';
      dots+=`<div class="pp" style="left:${x}%;top:${y}%"><span class="pp-n" style="background:${tc};border-color:${tc};color:${fg}">${p.jersey||''}${bh}</span><span class="pp-t">${nm(p)}</span></div>`; };
    if(gk[0]) put(gk[0],50,flip?89:8);
    lines.forEach((ln,li)=>{ const y=yFor(li); const s=[...ln].sort((a,b)=>sideKey(a)-sideKey(b));
      s.forEach((p,i)=>{ put(p,xFor(i,s.length),y); }); });
    return {tn, form:r.formation||'', dots, tc, fg};
  };
  const subs=r=>{ const s=(r.roster||[]).filter(p=>!p.starter); const tn=r.team?(r.team.displayName||''):'';
    return `<div class="lu-subs"><div class="lu-subh">${tn} — Substitutes</div>${s.map(p=>`<div class="lu-row"><span class="lu-num">${p.jersey||''}</span><span class="lu-name">${nm(p)}</span></div>`).join('')||'<div class="md-empty">None listed</div>'}</div>`; };
  const H=rosters[0], A=rosters[1];
  const [colH,colA]=teamCols(H,A);
  const ptH=H?pitchTeam(H,false,colH):null, ptA=A?pitchTeam(A,true,colA):null;
  const pill=(d,cls)=>d?`<div class="lu-pn ${cls}"><i style="background:${d.tc}"></i><b>${d.tn}</b><span>${d.form}</span></div>`:'';
  box.innerHTML=`<div class="pitch" aria-label="Formation">
      <svg class="pitch-lines" viewBox="0 0 100 140" preserveAspectRatio="none">
        <rect x="2" y="2" width="96" height="136" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width=".8"/>
        <line x1="2" y1="70" x2="98" y2="70" stroke="#fff" stroke-opacity=".55" stroke-width=".8"/>
        <circle cx="50" cy="70" r="11" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".8"/>
        <circle cx="50" cy="70" r=".9" fill="#fff" fill-opacity=".55"/>
        <rect x="30" y="2" width="40" height="15" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".8"/>
        <rect x="41" y="2" width="18" height="6" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".8"/>
        <rect x="30" y="123" width="40" height="15" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".8"/>
        <rect x="41" y="132" width="18" height="6" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".8"/>
      </svg>
      <div class="lu-pt">${pill(ptH,'top')}${pill(ptA,'bot')}${ptH?ptH.dots:''}${ptA?ptA.dots:''}</div>
    </div>
    <div class="lu-subs-wrap">${rosters.map(subs).join('')}</div>`;
}
const EV_ICON={'Goal':'<i class="msr ev-goal">&#xE719;</i>','Own Goal':'<i class="msr ev-goal">&#xE719;</i>','Penalty':'<i class="msr ev-goal">&#xEBA5;</i>','Yellow Card':'<i class="ev-card yc"></i>','Red Card':'<i class="ev-card rc"></i>','Substitution':'<i class="msr ev-sub">&#xE8D4;</i>'};
function renderMdEvents(m, keyEvents, homeId, awayId){
  const box=document.getElementById('mdEventsBody'); if(!box) return;
  if(!keyEvents||!keyEvents.length){ box.innerHTML='<div class="md-empty">Live events aren\'t available for this match yet.<br><span style="font-size:11.5px">Check back as the game progresses.</span></div>'; return; }
  const skip=t=>/delay|kickoff/i.test(t||'');
  keyEvents=keyEvents.filter(e=>!skip(e.type&&e.type.text));
  if(!keyEvents.length){ box.innerHTML='<div class="md-empty">No key events yet.<br><span style="font-size:11.5px">Check back as the game progresses.</span></div>'; return; }
  let hs=0, as=0;
  const rows=keyEvents.map(e=>{
    const t=(e.type&&e.type.text)||'';
    const min0=e.clock?e.clock.displayValue||'':'';
    const min=/’|'/.test(min0)?min0:(min0?min0+'’':'');
    const tid=e.team&&e.team.id;
    const isH=String(tid)===String(homeId), isA=String(tid)===String(awayId);
    const ps=(e.participants||[]).map(p=>p.athlete?(p.athlete.shortName||p.athlete.displayName||''):null).filter(Boolean);
    const isGoal=t.indexOf('Goal')>=0||e.scoringPlay;
    const isY=t.indexOf('Yellow')>=0, isR=t.indexOf('Red')>=0, isSub=t.indexOf('Substitution')>=0;
    let score='';
    if(isGoal){ if(isA)as++; else hs++; score=hs+' - '+as; }
    let icon, body;
    if(isGoal){ icon='<span class="evi">⚽</span>';
      body=`<div class="ev-pl"><b>${ps[0]||''}</b>${t.indexOf('Own')>=0?'<small>Own goal</small>':(t.indexOf('Penalty')>=0?'<small>Penalty</small>':'')}</div>`; }
    else if(isY){ icon='<span class="evi-yc"></span>'; body=`<div class="ev-pl"><b>${ps[0]||''}</b></div>`; }
    else if(isR){ icon='<span class="evi-rc"></span>'; body=`<div class="ev-pl"><b>${ps[0]||''}</b></div>`; }
    else if(isSub){ icon='<span class="evi-sub">⇄</span>';
      body=`<div class="ev-pl"><span class="ev-sub"><i class="up">▲</i><b>${ps[0]||''}</b></span><span class="ev-sub"><i class="dn">▼</i><b>${ps[1]||''}</b></span></div>`; }
    else { icon='<span class="evi">•</span>'; body=`<div class="ev-pl"><b>${e.shortText||t}</b></div>`; }
    const left=isH?`<div class="ev-side h">${body}${icon}</div>`:'<div class="ev-side h"></div>';
    const right=isA?`<div class="ev-side a">${icon}${body}</div>`:(isH?'<div class="ev-side a"></div>':`<div class="ev-side a">${icon}${body}</div>`);
    const mid=isGoal?`<div class="ev-mid">${score}</div>`:'<div class="ev-mid"></div>';
    return `<div class="evr"><span class="evm">${min}</span>${left}${mid}${right}</div>`;
  }).join('');
  box.innerHTML=`<div class="evc">${rows}</div>`;
}
function renderMdLeaders(leaders){
  if(!leaders||!leaders.length) return '';
  const entry=leaders[0];
  const cats=(entry&&entry.leaders)||[];
  const cards=cats.slice(0,3).map(c=>{
    const items=(c.leaders||[]).slice(0,2).map(l=>{
      const an=l.athlete?(l.athlete.shortName||l.athlete.displayName||''):'';
      return `<div class="ldr-row"><span>${an}</span><b>${l.displayValue||''}</b></div>`;
    }).join('');
    if(!items) return '';
    return `<div class="ldr-card"><span class="ldr-t">${c.displayName||''}</span>${items}</div>`;
  }).join('');
  if(!cards) return '';
  return `<div class="mkt2"><div class="mkt2-h">Top Performers</div><div class="ldr-wrap">${cards}</div></div>`;
}
function renderMdStats(teams){
  const box=document.getElementById('mdStatsBody'); if(!box) return;
  const ldr=(MD_LU&&MD_LU.data&&renderMdLeaders(MD_LU.data.leaders))||(MD_LU&&renderMdLeaders(MD_LU.leaders))||'';
  if(!teams||teams.length<2){ box.innerHTML=ldr||'<div class="md-empty">No stats available for this match yet.</div>'; return; }
  const val=(t,n)=>{ const s=t.statistics.find(x=>x.name===n); return s?parseFloat(s.displayValue)||0:0; };
  const [H,A]=teams;
  const avail=H.statistics.map(s=>s.name).filter(n=>MD_STAT_LABELS[n]&&(val(H,n)>0||val(A,n)>0));
  if(!avail.length){ box.innerHTML='<div class="md-empty">No stats available for this match yet.</div>'; return; }
  const rows=avail.map(key=>{
    const label=MD_STAT_LABELS[key];
    const h=val(H,key), a=val(A,key), tot=Math.abs(h)+Math.abs(a)||1, hp=Math.round(Math.abs(h)/tot*100);
    const pct=key==='possessionPct'||key==='shotPct'||key==='passPct';
    const f=v=>pct?(Math.round(v*10)/10)+'%':String(v).replace(/\.0$/,'');
    return `<div class="stat-row"><span class="stat-v">${f(h)}</span>
      <div class="stat-mid"><label>${label}</label><div class="stat-bar"><i style="width:${hp}%"></i></div></div>
      <span class="stat-v r">${f(a)}</span></div>`;
  }).join('');
  box.innerHTML=ldr+`<div class="mkt2"><div class="mkt2-h">Team Statistics</div><div style="padding:6px 14px 14px">${rows}</div></div>`;
}
function renderMdPred(m, det){
  const box=document.getElementById('mdPredBody'); if(!box) return;
  const p=det&&(det.prediction||det.data&&det.data.prediction);
  const d=p&&(p.data||p);
  if(!d||!d.win_probability){ box.innerHTML='<div class="md-empty">No prediction available for this match yet.</div>'; return; }
  const wp=d.win_probability, pct=x=>Math.round((x||0)*100);
  const conf=Math.round((d.confidence||0)*100);
  const ps=d.predicted_score||{};
  const csList=(d.correct_scores||[]).slice(0,6);
  const hp=pct(wp.home), dp=pct(wp.draw), ap=pct(wp.away);
  const ring=(v,c)=>{ const r=26, circ=2*Math.PI*r, off=circ*(1-v/100);
    return `<div class="pring"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="7"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${off}" transform="rotate(-90 32 32)"/></svg><b>${v}%</b></div>`; };
  box.innerHTML=`
  <div class="pred-hero">
    <div class="pred-orb"></div>
    <span class="pred-kicker">AI Prediction</span>
    <div class="pred-vs"><span>${m.home}</span><em>vs</em><span>${m.away}</span></div>
    <div class="pred-bigscore"><b>${ps.home??'-'}</b><i>:</i><b>${ps.away??'-'}</b></div>
    <span class="pred-sub">predicted score</span>
    <div class="pred-rings">
      <div class="pring-w">${ring(hp,'#F2C230')}<span>${m.home.split(' ').slice(-1)}</span><small>win</small></div>
      <div class="pring-w">${ring(dp,'#94a3b8')}<span>Draw</span><small>&nbsp;</small></div>
      <div class="pring-w">${ring(ap,'#f59e0b')}<span>${m.away.split(' ').slice(-1)}</span><small>win</small></div>
    </div>
    <div class="pred-conf2"><span>Confidence</span><div class="pred-conf2-bar"><i style="width:${conf}%"></i></div><b>${conf}%</b></div>
  </div>
  <div class="pred-grid">
    ${d.over_under_25?`<div class="pred-card"><small>Goals O/U 2.5</small><b>${d.over_under_25}</b></div>`:''}
    ${d.both_teams_to_score!==undefined?`<div class="pred-card"><small>Both teams to score</small><b>${d.both_teams_to_score?'YES':'NO'}</b></div>`:''}
    ${d.suggested_odds?`<div class="pred-card"><small>Value pick</small><b>${d.suggested_odds.home||d.suggested_odds.draw||d.suggested_odds.away||'-'}</b></div>`:''}
  </div>
  ${csList.length?`<div class="mkt2"><div class="mkt2-h">Likely scores</div><div style="padding:4px 14px 14px">
    <div class="pred-top-pick"><span class="pred-tp-k">AI top pick</span><b>${csList[0].score}</b><em>${Math.round((csList[0].prob||0)*100)}% probability</em></div>
    <div class="pred-cs-list">`+csList.slice(1).map(c=>{const pc=Math.round((c.prob||0)*100);return `<div class="pred-cs-row"><span class="pred-cs-sc">${c.score}</span><div class="pred-cs-bar"><i style="width:${pc*3}%"></i></div><b>${pc}%</b></div>`;}).join('')+`</div>
  </div></div>`:''}
  ${d.reasoning?`<div class="pred-why2"><p>${d.reasoning}</p></div>`:''}`;
}
function renderMdH2h(m, h2h, form, venue, lu){
  const box=document.getElementById('mdH2hBody'); if(!box) return;
  let html='';
  const data=lu&&((lu.data&&lu.data.data)||lu.data||lu);
  /* venue */
  const gv=data&&data.gameInfo&&data.gameInfo.venue;
  const vstr=gv?(gv.fullName+((gv.address&&(gv.address.city||gv.address.country))?' · '+[gv.address.city,gv.address.country].filter(Boolean).join(', '):'')):(typeof venue==='string'&&venue.trim()?venue:'');
  if(vstr) html+=`<div class="mkt2"><div class="mkt2-h">Venue</div><div class="venue-card"><span class="msym">stadium</span><div><b>${gv?gv.fullName:''}</b><p>${gv&&gv.address?[gv.address.city,gv.address.country].filter(Boolean).join(', '):vstr}</p></div></div></div>`;
  /* standings */
  try{
    const groups=data&&data.standings&&data.standings.groups;
    const entries=groups&&groups[0]&&groups[0].standings&&groups[0].standings.entries;
    if(entries&&entries.length){
      const gv2=v=>{ const s=(v.stats||[]).find(x=>x.abbreviation==='P'); return s?s.displayValue:'-'; };
      const gstat=(v,ab)=>{ const s=(v.stats||[]).find(x=>x.abbreviation===ab); return s?s.displayValue:'-'; };
      const hId=m.homeEspnId, aId=m.awayEspnId;
      const rows=entries.slice(0,10).map((e,i)=>{
        const tm=e.team, tn=typeof tm==='string'?tm:(tm&&tm.displayName||'');
        const eid=tm&&tm.id;
        const me=(eid&&(String(eid)===String(hId)||String(eid)===String(aId)))||(tn&&(tn.toLowerCase()===String(m.home).toLowerCase()||tn.toLowerCase()===String(m.away).toLowerCase()));
        return `<div class="st-row${me?' me':''}"><span class="st-pos">${i+1}</span><span class="st-team">${tn}</span><span class="st-n">${gstat(e,'GP')}</span><span class="st-n">${gstat(e,'W')}</span><span class="st-n">${gstat(e,'D')}</span><span class="st-n">${gstat(e,'L')}</span><span class="st-n">${gstat(e,'GD')}</span><span class="st-pts">${gv2(e)}</span></div>`;
      }).join('');
      html+=`<div class="mkt2"><div class="mkt2-h">${groups[0].header||'Standings'}</div><div class="st-head"><span></span><span></span><span>P</span><span>W</span><span>D</span><span>L</span><span>GD</span><span>Pts</span></div><div style="padding:0 14px 12px">${rows}</div></div>`;
    }
  }catch(e){}
  /* recent form from lastFiveGames */
  try{
    const lfg=data&&data.lastFiveGames;
    if(lfg&&lfg.length){
      const fg=lfg.map(g=>{
        const tn=g.team&&g.team.displayName||'';
        const evs=(g.events||[]).slice(0,5).map(ev=>{
          const res=ev.gameResult==='W'?'W':(ev.gameResult==='L'?'L':'D');
          return `<span class="fm ${res.toLowerCase()}" title="${ev.opponent&&ev.opponent.displayName||''} ${ev.score||''}">${res}</span>`;
        }).join('');
        return `<div class="fm-row"><b>${tn}</b><div class="fm-badges">${evs}</div></div>`;
      }).join('');
      html+=`<div class="mkt2"><div class="mkt2-h">Recent Form</div><div style="padding:6px 14px 14px">${fg}</div></div>`;
    }
  }catch(e){}
  const fh=(form&&form.data)||form;
  if(Array.isArray(fh)&&fh.length&&!html.includes('Recent Form')){
    html+=`<div class="mkt2"><div class="mkt2-h">Recent Form</div><div style="padding:6px 14px 14px">`+fh.slice(0,10).map(f=>{
      const mm=f.match||f;
      return `<div class="h2h-row"><span>${mm.homeTeam||''} ${mm.scoreHome??''} - ${mm.scoreAway??''} ${mm.awayTeam||''}</span><small>${mm.league||''}</small></div>`;
    }).join('')+`</div></div>`;
  }
  const hh=(h2h&&h2h.data)||h2h;
  if(hh&&(Array.isArray(hh)?hh.length:Object.keys(hh).length)){
    const rows=Array.isArray(hh)?hh.slice(0,8).map(x=>{const mm=x.match||x;return `<div class="h2h-row"><span>${mm.homeTeam||''} ${mm.scoreHome??''} - ${mm.scoreAway??''} ${mm.awayTeam||''}</span><small>${mm.league||''}</small></div>`;}).join(''):'<p style="color:var(--muted)">Past meetings data will appear here.</p>';
    html+=`<div class="mkt2"><div class="mkt2-h">Head to Head</div><div style="padding:6px 14px 14px">${rows}</div></div>`;
  }
  if(!html) html='<div class="md-empty">Head-to-head data is not available for this match yet.</div>';
  box.innerHTML=html;
}
async function mdFetchDirect(id){
  try{
    const d=await API.get('/public/football/matches/'+encodeURIComponent(id),15000);
    const raw=d&&(d.match||d);
    if(raw&&(raw.homeTeam||raw.home)){
      const mm=API.toMatch(raw.match?raw:{match:raw,odds:[]},{});
      if(!matchById(id)) MATCHES.push(mm);
      if(location.hash.includes(id)) render();
      return;
    }
  }catch(e){}
  const w=document.getElementById('view');
  if(w&&!matchById(id)) w.innerHTML=`<div class="wrap"><div class="card" style="margin-top:16px">Match not found. <a href="#/" style="color:var(--brand)">Back home</a></div></div>`;
}

/* ===== generated details package for matches with no data feed (admin-created games) =====
   Seeded by match id: stable per match, different across matches. Fills Lineups
   (formation pitch + subs), Events (when a score exists), Stats (season),
   and the H2H tab (venue, standings, recent form, past meetings). */
const MD_GEN={};
const MD_ESPN_KE={}; /* fallback keyEvents cache: one ESPN fetch per event, not one per render */
function mdSeed(str){ let h=2166136261; const s=String(str||'x'); for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return h>>>0; }
function mdRng(seed){ let a=seed>>>0; return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
const MD_FIRST=['Kwame','Kofi','Yaw','Ibrahim','Emmanuel','Samuel','Daniel','Michael','David','Joseph','Chidi','Emeka','Tunde','Segun','Adebayo','Lukas','Mateo','Ivan','Stefan','Marco','Lucas','Hugo','Felix','Jonas','Omar','Karim','Youssef','Andre','Pedro','Diego','Rafael','Bruno','Victor','Oscar','Frank','Peter','James','Brian','Kelvin','Dennis'];
const MD_LAST=['Mensah','Owusu','Boateng','Asante','Osei','Appiah','Darko','Frimpong','Acheampong','Yeboah','Okafor','Nwosu','Adeyemi','Ogunleye','Balogun','Eze','Müller','Novak','Kovac','Silva','Santos','Costa','Rossi','Bianchi','Dubois','Moreau','Haddad','Mansour','Diallo','Traore','Keita','Osei-Tutu','Kim','Tanaka','Garcia','Lopez','Mensah-Bonsu','Osei','Park','Novak','Fischer','Weber'];
const MD_FORMS=['4-3-3','4-4-2','4-2-3-1','3-5-2','5-3-2','3-4-3','4-1-4-1'];
const MD_POS={ '2':['LCB','RCB'], '3':['LCB','CB','RCB'], '4':['LB','LCB','RCB','RB'], '5':['LWB','LCB','CB','RCB','RWB'] };
const MD_MID={ '1':['CDM'], '2':['LCM','RCM'], '3':['LM','CM','RM'], '4':['LM','LCM','RCM','RM'], '5':['LM','CDM','CM','CAM','RM'] };
const MD_FWD={ '1':['ST'], '2':['LF','RF'], '3':['LW','ST','RW'] };
const MD_COLS=['0c7a40','1a56db','c81e1e','f59e0b','7c3aed','0ea5e9','e11d63','111827','b45309','0f766e'];
const MD_CITIES=[['Accra','Ghana'],['Kumasi','Ghana'],['Lagos','Nigeria'],['Abuja','Nigeria'],['Nairobi','Kenya'],['Cape Town','South Africa'],['Dakar','Senegal'],['Abidjan','Ivory Coast'],['Dar es Salaam','Tanzania'],['Kampala','Uganda'],['Lusaka','Zambia'],['Harare','Zimbabwe']];
const MD_CLUBS=['Ashanti Royals','Harbour City','Northern Stars','Capital United','Savanna FC','Coastal Rangers','Highland Athletic','Delta Warriors','Sahara Kings','Baobab FC','Victoria Falls FC','Equator City'];
function mdGenPackage(m){
  const id=String(m.id||m.home||'');
  if(MD_GEN[id]) return MD_GEN[id];
  const rnd=mdRng(mdSeed(id+'|'+(m.home||'')+'|'+(m.away||'')));
  const pick=arr=>arr[Math.floor(rnd()*arr.length)];
  const usedNames=new Set();
  const newName=()=>{ let n='', guard=0; do { n=pick(MD_FIRST)+' '+pick(MD_LAST); guard++; } while(usedNames.has(n)&&guard<60); usedNames.add(n); return n; };
  const shortOf=n=>{ const p=n.split(' '); return (p[0][0]||'')+'. '+p.slice(1).join(' '); };
  const colH=MD_COLS[Math.floor(rnd()*MD_COLS.length)];
  let colA=MD_COLS[Math.floor(rnd()*MD_COLS.length)]; if(colA===colH) colA=MD_COLS[(MD_COLS.indexOf(colH)+3)%MD_COLS.length];
  const mkTeam=(teamName, side, col)=>{
    const form=pick(MD_FORMS);
    const segs=form.split('-').map(Number);
    const posList=['GK', ...(MD_POS[String(segs[0])]||MD_POS['4']), ...(segs.length===4?[...MD_MID['2'],...MD_MID[String(segs[2])]]:(MD_MID[String(segs[1])]||MD_MID['3'])), ...(MD_FWD[String(segs[segs.length-1])]||MD_FWD['1'])];
    const nums=[1,2,3,4,5,6,7,8,9,10,11,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,30,31,33];
    const usedNums=new Set();
    const num=()=>{ let n; do { n=nums[Math.floor(rnd()*nums.length)]; } while(usedNums.has(n)); usedNums.add(n); return String(n); };
    const roster=posList.map((pos,i)=>{
      const nm=newName();
      return { athlete:{id:'gen-'+id+'-'+side+'-'+i, shortName:shortOf(nm), displayName:nm}, position:{abbreviation:pos}, jersey:pos==='GK'?'1':num(), starter:true };
    });
    const subPos=['GK','CB','RB','CM','CDM','CAM','LW','ST','RW'];
    for(let i=0;i<9;i++){
      const nm=newName();
      roster.push({ athlete:{id:'gen-'+id+'-'+side+'-s'+i, shortName:shortOf(nm), displayName:nm}, position:{abbreviation:subPos[i%subPos.length]}, jersey:num(), starter:false });
    }
    return { team:{displayName:teamName, color:col, alternateColor:'ffffff'}, formation:form, roster };
  };
  const homeRoster=mkTeam(m.home,'H',colH), awayRoster=mkTeam(m.away,'A',colA);
  const rosters=[homeRoster, awayRoster];
  /* events: only when the match has a score (live/finished) */
  const keyEvents=[];
  const hs=Number(m.hs||0), as=Number(m.as||0);
  if((m.isFT||m.isLive)&&(hs+as)>0){
    const scorers=r=>(r.roster||[]).filter(p=>p.starter&&['ST','LW','RW','LF','RF','CAM','CM'].includes(p.position.abbreviation));
    const evs=[];
    const goalMin=()=>Math.floor(rnd()*90)+1;
    for(let i=0;i<hs;i++) evs.push({side:'H',min:goalMin()});
    for(let i=0;i<as;i++) evs.push({side:'A',min:goalMin()});
    evs.sort((a,b)=>a.min-b.min);
    evs.forEach(g=>{
      const pool=scorers(g.side==='H'?homeRoster:awayRoster);
      const p=pool.length?pool[Math.floor(rnd()*pool.length)]:null;
      keyEvents.push({ type:{text:'Goal'}, scoringPlay:true, clock:{displayValue:String(g.min)}, team:{id:g.side}, participants:[{athlete:{id:p?p.athlete.id:'', shortName:p?p.athlete.shortName:''}}] });
    });
    const cards=Math.floor(rnd()*4)+1;
    for(let i=0;i<cards;i++){
      const side=rnd()<0.5?'H':'A';
      const pool=(side==='H'?homeRoster:awayRoster).roster.filter(p=>p.starter);
      const p=pool[Math.floor(rnd()*pool.length)];
      keyEvents.push({ type:{text:'Yellow Card'}, clock:{displayValue:String(Math.floor(rnd()*90)+1)}, team:{id:side}, participants:[{athlete:{id:p.athlete.id, shortName:p.athlete.shortName}}] });
    }
    keyEvents.sort((a,b)=>parseInt(a.clock.displayValue)-parseInt(b.clock.displayValue));
  }
  /* season stats */
  const season=()=>{ const g=18+Math.floor(rnd()*42), c=12+Math.floor(rnd()*40), a=Math.round(g*(0.55+rnd()*0.35));
    return [ {name:'totalGoals',displayValue:String(g)}, {name:'goalAssists',displayValue:String(a)}, {name:'goalsConceded',displayValue:String(c)}, {name:'goalDifference',displayValue:String(g-c)} ]; };
  const statsTeams=[ {statistics:season()}, {statistics:season()} ];
  /* standings: this match's two teams + league-mates */
  const others=MD_CLUBS.filter(c=>c!==m.home&&c!==m.away).sort(()=>rnd()-0.5).slice(0,8);
  const names=[m.home, m.away, ...others];
  const entries=names.map((tn,ix)=>{
    const played=10+Math.floor(rnd()*7), w=Math.floor(rnd()*(played-3)), d=Math.floor(rnd()*(played-w-1)), l=Math.max(0,played-w-d);
    const pts=3*w+d, gd=Math.floor(rnd()*36)-14;
    return { team:{displayName:tn, id:'gen-t'+ix}, _pts:pts, stats:[ {abbreviation:'GP',displayValue:String(played)}, {abbreviation:'W',displayValue:String(w)}, {abbreviation:'D',displayValue:String(d)}, {abbreviation:'L',displayValue:String(l)}, {abbreviation:'GD',displayValue:(gd>0?'+':'')+gd}, {abbreviation:'P',displayValue:String(pts)} ] };
  }).sort((a,b)=>b._pts-a._pts);
  /* recent form */
  const formFor=tn=>({ team:{displayName:tn}, events:Array.from({length:5},()=>{ const opp=pick(names.filter(x=>x!==tn)); const r=rnd(); const res=r<0.42?'W':(r<0.72?'D':'L'); const gf=res==='W'?1+Math.floor(rnd()*3):(res==='D'?Math.floor(rnd()*2):Math.floor(rnd()*2)); const ga=res==='W'?Math.floor(rnd()*gf):(res==='D'?gf:gf+1+Math.floor(rnd()*2)); return { gameResult:res, opponent:{displayName:opp}, score:gf+' - '+ga }; }) });
  /* venue */
  const city=pick(MD_CITIES);
  const base=(m.home||'Home').replace(/\s+(FC|United|City|Rovers|Wanderers|Athletic|Town)$/i,'');
  const venue={ fullName:base+' Stadium', address:{city:city[0], country:city[1]} };
  /* past meetings */
  const meetings=Array.from({length:3+Math.floor(rnd()*2)},()=>{ const swap=rnd()<0.5; return { homeTeam:swap?m.away:m.home, awayTeam:swap?m.home:m.away, scoreHome:Math.floor(rnd()*3.4), scoreAway:Math.floor(rnd()*3), league:m.league||'' }; });
  const lu={ gameInfo:{venue}, standings:{groups:[{header:(m.league||'League')+' Standings', standings:{entries}}]}, lastFiveGames:[formFor(m.home), formFor(m.away)], boxscore:{teams:statsTeams} };
  const pkg={ rosters, keyEvents, statsTeams, lu, meetings };
  MD_GEN[id]=pkg;
  return pkg;
}
function mdApplyGen(m){
  const pkg=mdGenPackage(m);
  MD_LU={ data: pkg.lu };
  renderMdLineups(m, pkg.rosters, pkg.keyEvents);
  if(pkg.keyEvents.length) renderMdEvents(m, pkg.keyEvents, 'H', 'A');
  const sb=document.getElementById('mdStatsBody');
  if(sb) renderMdStats(pkg.statsTeams);
  renderMdH2h(m, pkg.meetings, null, null, MD_LU);
}

const MD_CACHE={};
async function mdInit(id){
  const m=matchById(id); if(!m) return;
  const enc=encodeURIComponent(id), base='/public/football/matches/'+enc;
  /* cache: reuse recent data for instant render */
  const cached=MD_CACHE[id];
  const now=Date.now();
  /* odds: parallel fetch, short timeout, cache-first */
  const getCached=(key,fn)=>{
    const c=cached&&cached[key];
    if(c&&now-c.t<120000){ fn(c.d); return; }
    API.get(base+key,8000).then(d=>{ (MD_CACHE[id]=MD_CACHE[id]||{})[key]={d,t:now}; fn(d); }).catch(()=>fn(null));
  };
  getCached('/odds/all', all=>{
    MD_DATA=all||{id};
    const mm=matchById(id); if(mm) renderMdOdds(mm, MD_DATA);
    /* espn odds in parallel, non-blocking */
    getCached('/odds/espn', espn=>{ if(espn&&espn.draftkings){ MD_DATA.espn=espn; const mm2=matchById(id); if(mm2) renderMdOdds(mm2, MD_DATA); } });
  });
  getCached('/stats', st=>{
    const teams=st&&st.data&&st.data.boxscore?st.data.boxscore.teams:(st&&st.boxscore?st.boxscore.teams:null);
    if((!teams||teams.length<2)&&MD_GEN[id]) renderMdStats(MD_GEN[id].statsTeams);
    else renderMdStats(teams);
  });
  getCached('/detail', det=>{
    const mm=matchById(id); if(mm&&det) renderMdPred(mm,det);
    else { const b=document.getElementById('mdPredBody'); if(b&&!b.innerHTML) b.innerHTML='<div class="md-empty">No prediction available for this match yet.</div>'; }
  });
  /* h2h/form/venue: parallel, lazy */
  Promise.allSettled([API.get(base+'/h2h',8000).catch(()=>null),API.get(base+'/form',8000).catch(()=>null),API.get(base+'/venue',8000).catch(()=>null)])
    .then(r=>{ const hv=r[0].status==='fulfilled'?r[0].value:null; const hd=(hv&&hv.data)||hv; const hasH=hd&&(Array.isArray(hd)?hd.length:Object.keys(hd).length); renderMdH2h(m, hasH?hv:((MD_GEN[id]||{}).meetings||null), r[1].status==='fulfilled'?r[1].value:null, r[2].status==='fulfilled'?r[2].value:null, MD_LU); })
    .catch(()=>{});
  /* lineups payload: rosters, key events, leaders, venue, standings, form */
  API.get(base+'/lineups',10000).then(lu=>{
    MD_LU=lu;
    const data=lu&&((lu.data&&lu.data.data)||lu.data||lu);
    const rosters=data&&data.rosters;
    let ke=data&&data.keyEvents;
    renderMdLineups(m, rosters, ke);
    if(!rosters||!rosters.length){ mdApplyGen(m); return; }
    let homeId='', awayId='';
    try{
      const teams=data.boxscore.teams;
      teams.forEach(t=>{ if(t.homeAway==='home') homeId=t.team.id; if(t.homeAway==='away') awayId=t.team.id; });
    }catch(e){}
    m.homeEspnId=homeId; m.awayEspnId=awayId;
    const showEvents=k=>{ renderMdEvents(m, k, homeId, awayId); renderMdLineups(m, rosters, k); };
    if(ke&&ke.length){ showEvents(ke); }
    else {
      /* backend dropped the events — fetch straight from ESPN's public API
         (CORS-open). The old relative /espn/ path 404d: Vercel has no
         rewrite for it, so it hit static hosting. Cached per event so
         re-renders don't refetch. */
      renderMdEvents(m, null, homeId, awayId);
      try{
        const eid=String((m.externalId||m.id||'')).replace(/^espn-/i,'');
        const slug=data&&data.header&&data.header.league&&data.header.league.slug;
        if(/^\d+$/.test(eid)&&slug){
          if(MD_ESPN_KE[eid]){ showEvents(MD_ESPN_KE[eid]); }
          else{
            fetch('https://site.api.espn.com/apis/site/v2/sports/soccer/'+slug+'/summary?event='+eid)
              .then(r=>r.ok?r.json():null).then(j=>{
                const ek=j&&j.keyEvents;
                if(ek&&ek.length){ MD_ESPN_KE[eid]=ek; showEvents(ek); }
              }).catch(()=>{});
          }
        }
      }catch(e){}
    }
    const sb=document.getElementById('mdStatsBody');
    if(sb&&(sb.innerHTML.includes('md-empty')||!sb.innerHTML)){
      const teams=data&&data.boxscore&&data.boxscore.teams;
      if(teams) renderMdStats(teams);
    }
    renderMdH2h(m, (MD_GEN[id]||{}).meetings||null, null, null, MD_LU);
  }).catch(()=>{
    mdApplyGen(m);
  });
}
let MD_LU=null;

/* background image preloader: loads casino images after initial render, zero blocking */
const IMG_PRELOAD_QUEUE=[];
function bgPreloadImages(urls){
  urls.forEach(u=>{ if(!IMG_PRELOAD_QUEUE.includes(u)) IMG_PRELOAD_QUEUE.push(u); });
  if(window._bgPreloading) return;
  window._bgPreloading=true;
  const loadNext=()=>{
    if(!IMG_PRELOAD_QUEUE.length){ window._bgPreloading=false; return; }
    const url=IMG_PRELOAD_QUEUE.shift();
    const img=new Image();
    img.onload=img.onerror=()=>{ setTimeout(loadNext,50); };
    img.src=url;
  };
  /* start after page is interactive */
  if('requestIdleCallback' in window) requestIdleCallback(()=>loadNext(),{timeout:2000});
  else setTimeout(loadNext,1000);
}
const CASINO_CATS=['All Games','Popular','Crash','Quick','New','Card Games','Wheel','Slots','Dice','Numbers','Live Casino','Table','Lottery','Multiplayer','Virtuals','Drops and Wins','Exclusive','Sporty Games','Top Crash Games','Hidden Gems','Game of the Week','Top Wins Today'];
const CASINO_GAMES=[
{name:'Sporty Hero',img:'img/casino/sporty-hero.png',cat:'Crash',badge:['EXCLUSIVE','excl'],players:'810',art:'linear-gradient(135deg,#e11d48,#7c2d12)',icon:'\u26A1'},
{name:'Sporty Speed',img:'img/casino/sporty-speed.png',cat:'Crash',badge:['NEW','new'],players:'123',art:'linear-gradient(135deg,#0ea5e9,#1e3a8a)',icon:'\u1F3CE'},
{name:'Sporty Birds',img:'img/casino/sporty-birds.png',cat:'Quick',badge:null,players:'165',art:'linear-gradient(135deg,#f59e0b,#b45309)',icon:'\u1F426'},
{name:'Sporty Jet RAIN',img:'img/casino/sporty-jet-rain.png',cat:'Crash',badge:['NEW','new'],players:'1,170',art:'linear-gradient(135deg,#8b5cf6,#3b0764)',icon:'\u2708'},
{name:'Slingo Extreme',img:'img/casino/slingo-extreme.png',cat:'Slots',badge:['NEW','new'],players:'132',art:'linear-gradient(135deg,#F2C230,#E10600)',icon:'\u1F3B0'},
{name:'Sporty Kick',img:'img/casino/sporty-kick.png',cat:'Quick',badge:['NEW','new'],players:'235',art:'linear-gradient(135deg,#F2C230,#E10600)',icon:'\u26BD'},
{name:'Sporty Hero Instant',img:'img/casino/sporty-hero-instant.png',cat:'Crash',badge:null,players:'525',art:'linear-gradient(135deg,#ef4444,#7f1d1d)',icon:'\u1F9B8'},
{name:'Sporty 6',img:'img/casino/sporty-6.png',cat:'Lottery',badge:['EXCLUSIVE','excl'],players:'613',art:'linear-gradient(135deg,#f97316,#7c2d12)',icon:'\u2466'},
{name:'Sporty Fruit',img:'img/casino/sporty-fruit.png',cat:'Slots',badge:null,players:'632',art:'linear-gradient(135deg,#ec4899,#831843)',icon:'\u1F34E'},
{name:'Sporty Soccer',img:'img/casino/sporty-soccer.png',cat:'Virtuals',badge:null,players:'625',art:'linear-gradient(135deg,#F2C230,#E10600)',icon:'\u26BD'},
{name:'Sporty Woman',img:'img/casino/sporty-woman.png',cat:'Slots',badge:['NEW','new'],players:'180',art:'linear-gradient(135deg,#d946ef,#701a75)',icon:'\u1F478'},
{name:'Sporty Skills',img:'img/casino/sporty-skills.png',cat:'Quick',badge:['NEW','new'],players:'153',art:'linear-gradient(135deg,#06b6d4,#0c4a6e)',icon:'\u1F3AF'},








];
const TOP_WINS=[{user:'s***9',amt:'GHS 2,000.00',game:'Sporty Hero'},{user:'g***4',amt:'GHS 1,996.00',game:'Aviator'},{user:'p***a',amt:'GHS 1,700.00',game:'Sporty Jet RAIN'},{user:'k***2',amt:'GHS 2,582.00',game:'Mines'},{user:'m***7',amt:'GHS 1,450.00',game:'Sporty Kick'}];
function casinoPlay(name){
  const old=document.querySelector('.cas-pop'); if(old) old.remove();
  const ov=document.createElement('div');
  ov.className='cas-pop';
  ov.style.cssText='position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;padding:24px;color:#fff';
  ov.innerHTML=`<div style="background:#141416;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:30px 26px;max-width:320px;width:100%;display:flex;flex-direction:column;align-items:center;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.6)"><svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#f6d47c" stroke-width="1.6" style="margin-bottom:14px"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5" fill="#f6d47c" stroke="none"/><circle cx="15.5" cy="8.5" r="1.5" fill="#f6d47c" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="#f6d47c" stroke="none"/><circle cx="8.5" cy="15.5" r="1.5" fill="#f6d47c" stroke="none"/><circle cx="15.5" cy="15.5" r="1.5" fill="#f6d47c" stroke="none"/></svg><b style="font-size:18px;margin-bottom:6px">${name}</b><span style="font-size:13px;color:rgba(255,255,255,.6);margin-bottom:20px">Coming soon on ScoreVault</span><button onclick="this.closest('.cas-pop').remove()" style="background:#E10600;color:#fff;border:none;border-radius:8px;padding:12px 32px;font-size:14px;font-weight:800">Close</button></div>`;
  document.body.appendChild(ov);
}
function casinoTile(g){
  let art;
  if(g.img){
    art=`<img src="${g.img}" alt="${g.name}" loading="lazy" onerror="this.closest('.c-tile').remove()">`;
  } else {
    return '';
  }
  return `<div class="c-tile" data-cat="${g.cat}" data-name="${g.name.toLowerCase()}" onclick="casinoPlay('${g.name}')">
    <div class="c-art">${art}
    ${g.badge?`<span class="c-badge ${g.badge[1]}">${g.badge[0]}</span>`:''}
    <span class="c-players"><i></i>${g.players}</span></div>
    <div class="c-name">${g.name}</div></div>`;
}
function pgGames(){
  /* preload all casino images in background */
  setTimeout(()=>{ const urls=CASINO_GAMES.map(g=>g.img).filter(Boolean); bgPreloadImages(urls); },100);
  return `<style>
  .casino-page{background:#111111;min-height:100vh;color:#fff;margin:0;padding:0 0 90px}
  .casino-top{display:flex;align-items:center;gap:10px;padding:12px 14px;background:#E10600}
  .casino-title{font-size:17px;font-weight:800;color:#fff;flex:1}
  .casino-search{flex:1;max-width:220px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.15);border-radius:8px;padding:8px 12px;color:#fff;font-size:12px}
  .casino-search::placeholder{color:rgba(255,255,255,.5)}
  .wins-strip{background:linear-gradient(90deg,#2a1f08,#3d2c0a);border-top:1px solid rgba(251,191,36,.3);border-bottom:1px solid rgba(251,191,36,.3);padding:10px 0;overflow:hidden}
  .wins-strip-h{display:flex;align-items:center;gap:8px;padding:0 14px;margin-bottom:8px;font-size:13px;font-weight:800;color:#fbbf24}
  .wins-row{display:flex;gap:10px;overflow-x:auto;padding:0 14px;-webkit-overflow-scrolling:touch}
  .wins-row::-webkit-scrollbar{display:none}
  .win-card{flex:none;display:flex;align-items:center;gap:10px;background:rgba(0,0,0,.35);border:1px solid rgba(251,191,36,.25);border-radius:10px;padding:8px 12px}
  .win-card .w-trophy{font-size:20px}
  .win-card .w-info b{display:block;font-size:13px;color:#fbbf24;font-weight:800}
  .win-card .w-info span{font-size:10px;color:rgba(255,255,255,.6)}
  .win-card .w-play{background:#E10600;color:#fff;border:none;border-radius:6px;padding:6px 12px;font-size:11px;font-weight:800}
  
  
  
  
  
  .casino-main{flex:1;padding:12px;min-width:0}
  .casino-sec-h{font-size:15px;font-weight:800;color:#fff;margin:4px 2px 10px}
  .casino-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
  .c-tile{cursor:pointer}
  .c-art{position:relative;aspect-ratio:1/1;border-radius:10px;overflow:hidden;display:flex;align-items:center;justify-content:center}
  .c-art img{width:100%;height:100%;object-fit:cover;display:block}
.c-design{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;overflow:hidden}
.c-design::before{content:'';position:absolute;inset:0;background:radial-gradient(circle at 30% 20%,rgba(255,255,255,.25),transparent 50%),radial-gradient(circle at 70% 80%,rgba(0,0,0,.3),transparent 50%)}
.c-letter{font-size:52px;font-weight:900;color:rgba(255,255,255,.9);text-shadow:0 4px 12px rgba(0,0,0,.4);position:relative;z-index:1;line-height:1}
.c-gamename{font-size:11px;font-weight:800;color:#fff;text-transform:uppercase;letter-spacing:.08em;margin-top:6px;position:relative;z-index:1;text-shadow:0 2px 6px rgba(0,0,0,.5);padding:0 8px;text-align:center}
  .c-badge{position:absolute;top:6px;left:6px;font-size:8px;font-weight:800;letter-spacing:.06em;padding:3px 7px;border-radius:4px}
  .c-badge.excl{background:#fbbf24;color:#000}
  .c-badge.new{background:#ef4444;color:#fff}
  .c-badge.hot{background:#f97316;color:#fff}
  .c-players{position:absolute;top:6px;right:6px;display:flex;align-items:center;gap:4px;font-size:8.5px;font-weight:600;color:#fff;background:rgba(0,0,0,.45);padding:3px 7px;border-radius:999px}
  .c-players i{width:6px;height:6px;border-radius:50%;background:#F2C230}
  .c-name{font-size:10.5px;font-weight:600;color:#fff;margin-top:5px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  @media(max-width:480px){
    
    
    
    
    
    .casino-grid{grid-template-columns:repeat(3,1fr);gap:8px}
    .casino-main{padding:10px}
  }
  
  </style>
  <div class="casino-page">
    <div class="casino-top"><span class="casino-title">Casino</span><input class="casino-search" placeholder="Search for your favourite game" oninput="casinoSearch(this.value)"></div>

    <div class="casino-main"><div class="casino-sec-h" id="casinoSecH">All Games</div>
      <div class="casino-grid" id="casinoGrid">${CASINO_REAL.map(g=>casinoRealTile(g)).join('')}${CASINO_GAMES.map(g=>casinoTile(g)).join('')}</div></div></div>`;
}
function casinoFilter(cat,el){
  document.querySelectorAll('.casino-cats-m button').forEach(b=>b.classList.remove('on'));
  if(el) el.classList.add('on');
  const q=((document.querySelector('.casino-search')||{}).value||'').toLowerCase();
  document.querySelectorAll('.c-tile').forEach(t=>{
    t.style.display=((cat==='All Games'||t.dataset.cat===cat)&&t.dataset.name.includes(q))?'':'none';
  });
  const h=document.getElementById('casinoSecH'); if(h) h.textContent=cat;
}
function casinoSearch(q){
  q=q.toLowerCase();
  const active=document.querySelector('.casino-cats-m button.on');
  const cat=active?active.textContent.trim():'All Games';
  document.querySelectorAll('.c-tile').forEach(t=>{
    t.style.display=((cat==='All Games'||t.dataset.cat===cat)&&t.dataset.name.includes(q))?'':'none';
  });
}
function filterGamesLive(sport,el){
  document.querySelectorAll('.gstab').forEach(b=>b.classList.remove('on')); el.classList.add('on');
  const rows = sport==='All' ? LIVE_MATCHES : LIVE_MATCHES.filter(m=>(m.sport||'Football')===sport);
  $('#gamesLiveRows').innerHTML = rows.length? rows.map(m=>liveRow(m,true)).join('') : '<div style="padding:20px;color:#9a9ba2;font-size:13px">No live matches in '+sport+' right now.</div>';
}
function fmtClock(s){ s=Math.max(0,s|0); return String((s/60)|0).padStart(2,'0')+':'+String(s%60).padStart(2,'0'); }
let VT_LEFT=[];
function vtInit(){ VT_LEFT=[...document.querySelectorAll('[data-vt]')].map(el=>({el,left:+el.dataset.vt})); }
if(!window._vtTick){ window._vtTick=setInterval(()=>{ VT_LEFT.forEach(t=>{ t.left--; if(t.left<0) t.left=120+Math.floor(Math.random()*180); t.el.textContent=fmtClock(t.left); }); },1000); }
/* live detail clocks: the worker skips re-render on match pages, so refresh the
   hero clock in place every 30s from its kickoff + sport. */
if(!window._clockTick){ window._clockTick=setInterval(()=>{ document.querySelectorAll('[data-clock-ko]').forEach(el=>{ try{ const c=API.matchClock(el.dataset.clockSport, el.dataset.clockKo); if(c) el.textContent=c; }catch(e){} }); },30000); }
function spbFilter(cat,el){
  document.querySelectorAll('.spb-cat').forEach(b=>b.classList.remove('on')); el.classList.add('on');
  const q=((document.querySelector('.spb-search input')||{}).value||'').toLowerCase();
  document.querySelectorAll('.spb-tile').forEach(t=>{
    t.style.display=((cat==='All'||t.dataset.cat===cat)&&t.dataset.name.includes(q))?'':'none';
  });
}
function spbSearch(q){
  q=q.toLowerCase();
  const active=document.querySelector('.spb-cat.on');
  let cat=active?active.textContent.trim():'All';
  if(cat==='All Games')cat='All';
  document.querySelectorAll('.spb-tile').forEach(t=>{
    t.style.display=((cat==='All'||t.dataset.cat===cat)&&t.dataset.name.includes(q))?'':'none';
  });
}
function pgVirtual(){
  const games=[
    {name:'vFootball World Cup',cat:'Virtuals',img:'img/vfootball.png',badge:['HOT','hot'],players:'4,218',ends:167},
    {name:'vFootball Nations',cat:'Virtuals',img:'img/sportykick.png',badge:['NEW','new'],players:'2,940',ends:243},
    {name:'vHorse Racing',cat:'Virtuals',img:'img/vhorse-racing.png',badge:['HOT','hot'],players:'1,763',ends:85},
    {name:'vGreyhounds',cat:'Virtuals',img:'img/vgreyhounds.png',badge:['NEW','new'],players:'1,205',ends:132},
    {name:'Aviator',cat:'Casino',img:'img/aviator.png',badge:['HOT','hot'],players:'12,408'},
    {name:'Mines',cat:'Casino',img:'img/mines.png',badge:['NEW','new'],players:'3,215'},
    {name:'Lucky Numbers',cat:'Casino',img:'img/lucky-numbers.png',badge:['HOT','hot'],players:'8,932'},
    {name:'Plinko',cat:'Casino',img:'img/plinko.png',badge:null,players:'2,340'},
    {name:'Dice',cat:'Casino',img:'img/dice.png',badge:null,players:'1,874'},
    {name:'Goal',cat:'Casino',img:'img/goal.png',badge:['NEW','new'],players:'3,540'},
    {name:'Keno',cat:'Casino',img:'img/keno.png',badge:null,players:'1,120'},
    {name:'Mini Roulette',cat:'Casino',img:'img/roulette.png',badge:null,players:'2,670'},
  ];
  const art=g=> g.img
    ? `<div class="spb-art" style="background-image:url('${g.img}')"></div>`
    : `<div class="spb-art spb-cssart" style="background:${g.css}"><span>${g.emoji}</span></div>`;
  const tiles=games.map(g=>`
    <div class="spb-tile" data-cat="${g.cat}" data-name="${g.name.toLowerCase()}" onclick="toast('${g.name} is coming soon')">
      ${art(g)}
      ${g.badge?`<span class="spb-badge ${g.badge[1]}">${g.badge[0]}</span>`:''}

      ${g.ends?`<div class="spb-timer"><span>NEXT EVENT</span><b data-vt="${g.ends}">${fmtClock(g.ends)}</b></div>`:''}
      <div class="spb-name">${g.name}</div>
    </div>`).join('');
  const wins=WINNERS.length?WINNERS.slice(0,5).map(w=>`
    <div class="spb-win"><span class="spb-tro"><i class="msr">&#xE71A;</i></span>
      <div><b>${w.amt}</b><span>${w.who} · ${w.game.replace('in ','')}</span></div>
      <button onclick="event.stopPropagation();toast('Coming soon')">PLAY</button>
    </div>`).join(''):'';
  setTimeout(vtInit,50);
  return `<div class="spb-backdrop"><div class="spb-col">
    <aside class="spb-side">
      ${['All Games','Virtuals','Casino'].map((c,i)=>`<button class="spb-cat${i===0?' on':''}" onclick="spbFilter('${c==='All Games'?'All':c}',this)">${c}</button>`).join('')}
    </aside>
    <div class="spb-panel">
      <div class="spb-tw"><h3>Top Wins Today</h3><div class="spb-winrow">${wins}</div></div>
      <div class="spb-phead"><h2>Virtuals</h2>
        <label class="spb-search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input placeholder="Search for your favourite game" oninput="spbSearch(this.value)"/></label>
      </div>
      <div class="spb-grid">${tiles}</div>
    </div>
  </div></div>
  <div class="wrap"><div class="card" style="color:var(--muted);font-size:12.5px;margin:16px 0">Virtual games run around the clock — pick a game and play.</div></div>`;
}
function pgPromos(){
  return `<div class="wrap" style="padding-top:14px">
  ${PROMOS.map(p=>`<div class="promo-card" style="background:${p.grad}"><div class="pc-body"><h3>${p.title}</h3><p>${p.text}</p><a class="cta" href="#/promotions/${p.id}">Claim Bonus</a></div></div>`).join('')}
  <div class="card" style="color:var(--muted);font-size:12.5px">New here? See the welcome offer above. 18+ only. Terms apply.</div></div>`;
}
function pgPromoDetail(id){
  const p=PROMOS.find(x=>x.id===id)||PROMOS[0];
  return `<div class="wrap" style="padding-top:14px">
  <div class="promo-card" style="background:${p.grad};min-height:170px"><div class="pc-body"><h3>${p.title}</h3><p>${p.text}</p></div></div>
  <div class="card"><h3 style="margin-bottom:8px">How it works</h3><p style="font-size:13.5px;color:var(--muted)">1. Opt in on this page.<br/>2. Meet the qualifying action.<br/>3. The bonus lands in your wallet automatically.<br/><br/>18+ only. Terms apply.</p>
  <br/><button class="btn-red" onclick="toast('Opted in')">Opt In</button></div></div>`;
}
function pgMyMatches(){
  return `<div class="wrap"><div class="mm-head"><h1>MY MATCHES</h1><p>Sign in to see your bets</p></div>
  <div class="mm-panel"><p>Sign in to see the bets placed with your wallet.</p>
  <a href="#/login" class="btn-red mm-signin">Sign in</a></div>
  <div style="text-align:center;margin-top:14px"><a href="#/my-bets" class="mm-link">Open full bet history and betting controls</a></div></div>`;
}

const MICON={
sports_soccer:'<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.96 5.5l-2.5 2.5 1.5 4.5-4.5 1.5-2.5-2.5-4 1c.5 3 3 5.5 6 6l1-4 4.5-1.5 2.5 2.5c2-1.5 3.5-4 3.5-6.5 0-.5 0-1-.04-1.5z"/></svg>',
sports_basketball:'<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm.5 2.1c1.9.3 3.6 1.2 4.9 2.5l-4.9 4.9V4.1zm-1 0v7.4l-4.9-4.9c1.3-1.3 3-2.2 4.9-2.5zM4.1 11.5c.3-1.9 1.2-3.6 2.5-4.9l4.9 4.9H4.1zm0 1h7.4l-4.9 4.9c-1.3-1.3-2.2-3-2.5-4.9zm8.4 7.4c-1.9-.3-3.6-1.2-4.9-2.5l4.9-4.9v7.4zm1 0v-7.4l4.9 4.9c-1.3 1.3-3 2.2-4.9 2.5zm1.5-8.4l4.9-4.9c1.3 1.3 2.2 3 2.5 4.9H14z"/></svg>',
receipt_long:'<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M19 2H5c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8 8H7V8h4v2zm4 0h-2V8h2v2zm-8 4H7v-2h4v2zm4 0h-2v-2h2v2zm4 4H7v-2h8v2z"/></svg>',
schedule:'<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm4.2 14.2L11 13V7h1.5v5.2l4.5 2.7-.8 1.3z"/></svg>',
trophy:'<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/></svg>',
cancel:'<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12z"/></svg>',
payments:'<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M20 4H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z"/></svg>'
};

function showWinCelebration(amount, code){
  const ov=document.createElement('div');
  ov.className='win-ov';
  ov.innerHTML=`<style>
.win-ov{position:fixed;inset:0;z-index:999;background:rgba(10,10,15,.96);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;animation:winIn .45s cubic-bezier(.2,.9,.3,1.2);overflow-y:auto}
@keyframes winIn{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:scale(1)}}
.win-ov .win-x{position:absolute;top:12px;right:12px;background:rgba(255,255,255,.12);border:none;border-radius:50%;width:32px;height:32px;color:#fff;font-size:16px;display:flex;align-items:center;justify-content:center;z-index:2}
.win-badge{display:inline-flex;align-items:center;gap:6px;background:rgba(251,191,36,.14);border:1px solid rgba(251,191,36,.4);color:#fbbf24;font-size:10px;font-weight:800;letter-spacing:.14em;padding:6px 14px;border-radius:999px;margin-bottom:10px}
.win-title{font-size:34px;font-weight:900;color:#fff;letter-spacing:.03em;text-align:center;line-height:1.05}
.win-amt{font-size:26px;font-weight:800;color:#F2C230;margin:8px 0 2px;text-align:center}
.win-trophy{width:220px;height:220px;object-fit:contain;margin:10px 0 4px;cursor:pointer}
.win-vcode{color:rgba(255,255,255,.65);font-size:11.5px;margin:8px 0 16px;letter-spacing:.02em}
.win-vcode b{color:#F2C230;font-weight:700}
.win-btns{display:flex;gap:10px;width:100%;max-width:300px;position:relative;z-index:2}
.win-btns button{flex:1;padding:12px;border-radius:10px;font-size:13px;font-weight:800;border:none;cursor:pointer}
.win-details{background:rgba(255,255,255,.08);color:#F2C230;border:1.5px solid rgba(242,194,48,0.6)!important}
.win-showoff{background:linear-gradient(135deg,#F2C230,#F2C230);color:#E10600;box-shadow:0 4px 20px rgba(242,194,48,0.35)}
.win-logo{margin-top:20px;color:#fff;font-size:15px;font-weight:800;opacity:.85;letter-spacing:.06em}
.win-logo em{color:#F2C230;font-style:normal}
.win-copied{color:#F2C230;font-size:12.5px;font-weight:700;margin-top:12px;text-align:center}
@media(min-width:481px){
.win-title{font-size:52px}
.win-amt{font-size:38px}
.win-trophy{width:240px;height:240px}
.win-vcode{font-size:14px}
.win-btns button{padding:14px;font-size:15px}
.win-logo{font-size:20px}
}
</style>
<button class="win-x" onclick="this.parentElement.remove()">✕</button>
<div class="win-badge">★ WINNER ★</div>
<div class="win-title">YOU WON</div>
<div class="win-amt">${fmt(amount)}</div>
<img class="win-trophy" src="img/win-trophy.png" alt="Trophy"/>
<div class="win-vcode">Verify Code: <b>${code}GHRS</b></div>
<div class="win-btns"><button class="win-details" onclick="this.closest('.win-ov').remove()">Close</button><button class="win-showoff" onclick="shareWinShowOff('${code}',this)">Show Off</button></div>
<div class="win-copied" style="display:none"></div>
<div class="win-logo">Score <em>Vault</em></div>`;
  ov.addEventListener('click',function(e){var t=e.target; if(t===ov||(t.classList&&t.classList.contains('win-trophy'))) ov.remove();});
  document.body.appendChild(ov);
}
/* v239: trophy "Show Off" now gives a VISIBLE confirmation — the old
   shareCode() only copied + called dead toast(), so the user saw nothing. */
function shareWinShowOff(code, btn){
  const done=()=>{
    try{ if(btn){ btn.textContent='Copied!'; setTimeout(()=>{ try{ btn.textContent='Show Off'; }catch(e){} },2000); } }catch(e){}
    try{
      const ov=btn?btn.closest('.win-ov'):document.querySelector('.win-ov');
      const c=ov?ov.querySelector('.win-copied'):null;
      if(c){ c.textContent='Booking code '+code+' copied — share it to load this slip'; c.style.display='block'; }
    }catch(e){}
  };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(code).then(done).catch(()=>done()); }
    else done();
  }catch(e){ done(); }
}
/* v239: ticket "Share win" — re-show the winning trophy AND the
   "Bet Results In!" banner on top of it (banner z-index 1000 > trophy
   999). Called directly, never through the queue, so dismissing the
   banner can never re-fire the queued trophy. The win is marked shown
   so a later bets-page visit does not celebrate it a second time. */
function shareWinAgain(amount, code, betId){
  try{
    if(betId){
      const shown=new Set(JSON.parse(localStorage.getItem('scorevault_trophy_shown')||'[]'));
      shown.add(String(betId));
      localStorage.setItem('scorevault_trophy_shown', JSON.stringify(Array.from(shown)));
    }
  }catch(e){}
  showWinCelebration(amount, code);
  showWinNotif({title:'Bet Results In!', msg:"Congrats! 🎉 You've won "+fmtBal(amount)+" on your bet!, check your bet history to enjoy your winnings!", time:'Just now', href:'#/my-bets', aboveTrophy:true});
}
/* ---------- win notifications (v235) ----------
   iOS-style in-app banner, modelled on the notification screenshot Chuks
   sent: rounded frosted card at the top, app icon left, bold title,
   two-line message, small time label right. ScoreVault branding ONLY — our own
   logo mark + red palette, never SportyBet's logo/name/colours.
   Shown BEFORE the trophy: leg-win banners first (one per newly-WON game),
   then the bet-win banner, then the trophy once the queue drains.
   Each banner shows once per win/leg (localStorage seen sets). There is no
   push infrastructure in this web app — this is an in-app banner, not an
   OS push notification.
   v239: ticket "Share win" re-shows the trophy AND this banner on top of
   it (aboveTrophy) — the Share flow bypasses the queue, so it can never
   re-fire the queued trophy. */
const WIN_NOTIF_MS=2400;
function winNotifLogo(){
  return '<svg width="40" height="40" viewBox="0 0 44 44" aria-hidden="true"><defs><linearGradient id="lg7wn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2C230"/><stop offset="1" stop-color="#E10600"/></linearGradient></defs><rect x="2" y="2" width="40" height="40" rx="12" fill="url(#lg7wn)"/><text x="22" y="30" font-family="Arial Black, Arial, sans-serif" font-size="26" font-weight="900" fill="#fff" text-anchor="middle">S</text><circle cx="33.5" cy="11.5" r="3.2" fill="#f6d47c"/></svg>';
}
function showWinNotif(o){
  /* v236: frosted glass — translucent background + strong blur/saturate so the page shows through like an iOS notification (was .88 opaque white).
  /* o: {title, msg, time, href, durMs, onDone, aboveTrophy} — one banner at a time;
     the queue player is the only caller in the app. */
  try{ const old=document.querySelector('.win-notif'); if(old) old.remove(); }catch(e){}
  const el=document.createElement('div');
  el.className='win-notif';
  if(o.aboveTrophy){ try{ el.style.zIndex='1000'; }catch(e){} }
  el.innerHTML=`<style>
.win-notif{position:fixed;top:10px;left:50%;transform:translateX(-50%);width:min(92vw,400px);z-index:998;display:flex;gap:10px;align-items:flex-start;background:rgba(255,255,255,.55);backdrop-filter:blur(24px) saturate(180%);-webkit-backdrop-filter:blur(24px) saturate(180%);border:1px solid rgba(0,0,0,.07);border-radius:20px;padding:10px 12px;box-shadow:0 10px 30px rgba(0,0,0,.28);cursor:pointer;animation:winNotifIn .35s cubic-bezier(.2,.9,.3,1.15)}
@keyframes winNotifIn{from{opacity:0;transform:translate(-50%,-120%)}to{opacity:1;transform:translate(-50%,0)}}
.win-notif.out{animation:winNotifOut .25s ease-in forwards}
@keyframes winNotifOut{to{opacity:0;transform:translate(-50%,-120%)}}
body.dark .win-notif{background:rgba(28,28,30,.55);border-color:rgba(255,255,255,.12);box-shadow:0 10px 30px rgba(0,0,0,.6)}
.win-notif .wn-ico{flex:none;width:40px;height:40px;border-radius:10px;overflow:hidden}
.win-notif .wn-ico svg{display:block;width:40px;height:40px}
.win-notif .wn-body{flex:1;min-width:0;padding-top:1px}
.win-notif .wn-title{font-size:14px;font-weight:800;color:#141416;line-height:1.25}
body.dark .win-notif .wn-title{color:#f2f2f2}
.win-notif .wn-msg{font-size:13px;color:#3a3a3e;line-height:1.35;margin-top:1px;word-break:break-word}
body.dark .win-notif .wn-msg{color:#d5d5d8}
.win-notif .wn-side{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:4px;padding-top:1px}
.win-notif .wn-time{font-size:11px;color:#8e8e93;white-space:nowrap}
.win-notif .wn-x{width:20px;height:20px;border:none;border-radius:50%;background:rgba(0,0,0,.08);color:#6f7280;font-size:11px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
body.dark .win-notif .wn-x{background:rgba(255,255,255,.14);color:#c9c9ce}
</style>
<div class="wn-ico">${winNotifLogo()}</div>
<div class="wn-body"><div class="wn-title">${esc(o.title||'')}</div><div class="wn-msg">${esc(o.msg||'')}</div></div>
<div class="wn-side"><span class="wn-time">${esc(o.time||'Just now')}</span><button class="wn-x" aria-label="Dismiss">✕</button></div>`;
  let done=false;
  const finish=(go)=>{
    if(done) return; done=true;
    try{ clearTimeout(t); }catch(e){}
    try{ el.classList.add('out'); setTimeout(()=>{ try{ el.remove(); }catch(e){} },260); }catch(e){ try{ el.remove(); }catch(e2){} }
    if(go&&o.href){ try{ location.hash=o.href; }catch(e){} }
    try{ if(o.onDone) o.onDone(); }catch(e){}
  };
  const t=setTimeout(()=>finish(false), o.durMs||WIN_NOTIF_MS);
  el.addEventListener('click',function(e){
    if(e.target&&e.target.classList&&e.target.classList.contains('wn-x')){ e.stopPropagation(); finish(false); return; }
    finish(true);
  });
  document.body.appendChild(el);
  return el;
}
function playWinNotifQueue(items, onDone){
  const q=Array.isArray(items)?items.slice():[];
  const next=()=>{
    if(!q.length){ try{ if(onDone) onDone(); }catch(e){} return; }
    const it=q.shift();
    showWinNotif({title:it.title, msg:it.msg, time:it.time||'Just now', href:it.href||'#/my-bets', durMs:it.durMs||WIN_NOTIF_MS, onDone:next});
  };
  next();
}
function apiBetToTicket(b){
  const raw=String(b.status||'OPEN').toUpperCase();
  const status=raw==='WON'?'won':(raw==='LOST'?'lost':(raw==='CASHED_OUT'||raw==='CASHED'?'cashed':'open'));
  const when=b.placedAt||b.createdAt;
  const dateStr=when?new Date(when).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  const mktLabel=m=>({'CORRECT_SCORE':'Correct Score','1X2':'1X2','MATCH_RESULT':'1X2','OVER_UNDER':'Over / Under','BTTS':'Both Teams To Score'}[m]||String(m||'').replace(/_/g,' '));
  const legs=(b.selections||[]).map(s=>{
    const m=String(s.market||'').toUpperCase();
    const ft=(m==='CORRECT_SCORE'&&String(s.result||'').toUpperCase()==='WON')?String(s.selection||''):null;
    return [ (s.homeTeam||'')+' vs '+(s.awayTeam||''), String(s.selection||'')+' @ '+(s.oddsLocked||s.odds||''), mktLabel(m), ft, null, String(s.result||'').toUpperCase(), (s.matchId||s.match_id||s.fixture_id||'') ];
  });
  return { id:(b.id||null), code:(b.bookingCode||String(b.id||'').slice(0,8).toUpperCase()), date:dateStr, stake:b.stake||0, odds:Number(b.totalOdds||0), status:status, win:b.potentialReturn||0, coPayout:Number(b._coPayout||0), legs:legs };
}
/* Ticket detail leg kickoffs: each leg's date must be its game's kickoff,
   never the ticket's placed date. apiBetToTicket only carries the placed
   date (t.date), so the detail page patches each .gtd-leg-date after the
   matches are fetched. Legs the map can't resolve keep the placeholder here;
   pgTicketDetail's by-ID fallback (v136) then fetches those matches straight
   by matchId, so a leg only keeps the placeholder when its game is gone. */
function ticketPatchLegDates(dateEls, legs, sels, koMap){
  const fmtKo=k=>new Date(k).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  dateEls.forEach((el,i)=>{
    let ko='';
    const s=sels?sels[i]:null;
    if(s){
      const mid=s.matchId||s.match_id||s.fixture_id||'';
      if(mid&&koMap['id:'+String(mid)]) ko=koMap['id:'+String(mid)];
      if(!ko){
        const hn=String(s.homeTeam||'').toLowerCase(), an=String(s.awayTeam||'').toLowerCase();
        if(hn&&an&&koMap['teams:'+hn+'|'+an]) ko=koMap['teams:'+hn+'|'+an];
      }
    }
    if(!ko){
      const teams=(legs[i]&&legs[i][0])||'';
      const parts=String(teams).split(' vs ');
      if(parts.length>1){
        const hn=parts[0].trim().toLowerCase(), an=parts[1].trim().toLowerCase();
        if(koMap['teams:'+hn+'|'+an]) ko=koMap['teams:'+hn+'|'+an];
      }
    }
    if(ko) el.textContent=fmtKo(ko);
  });
}
function legOutcomeFromScore(pickRaw, market, h, a){
  if(h==null||a==null) return null;
  const m=String(market||'').toUpperCase().replace(/_/g,' ');
  if(m==='CORRECT SCORE'){
    const parts=String(pickRaw||'').trim().split('-');
    if(parts.length!==2) return null;
    const ph=parseInt(parts[0],10), pa=parseInt(parts[1],10);
    if(isNaN(ph)||isNaN(pa)) return null;
    return (ph===h&&pa===a)?'Won':'Lost';
  }
  if(m!=='1X2'&&m!=='MATCH RESULT') return null;
  let p=String(pickRaw||'').trim().toLowerCase();
  p=p==='1'?'home':p==='2'?'away':p==='x'?'draw':p;
  const res=h>a?'home':h<a?'away':'draw';
  if(p!=='home'&&p!=='away'&&p!=='draw') return null;
  return p===res?'Won':'Lost';
}
function pgTicketDetail(code){
  let t=placedBets.find(x=>x.code===code);
  let rawBet=null;
  if(!t && window._apiBets){ const b=window._apiBets.find(x=>x.id===code); if(b){ rawBet=b; t=apiBetToTicket(b); } }
  if(!t && BAPI.loggedIn && !window._apiBets){
    setTimeout(async()=>{
      try{ const bets=await BAPI.call('/api/bets'); window._apiBets=Array.isArray(bets)?bets:(bets.content||[]); }
      catch(e){ window._apiBets=[]; }
      if(location.hash==='#/ticket/'+code){ try{ render(); }catch(e){} }
    },50);
    return `<div class="gtd-page"><div style="padding:60px 20px;text-align:center;color:#1a1a1a"><p>Loading ticket...</p></div></div>`;
  }
  if(!t) return `<div class="gtd-page"><div style="padding:60px 20px;text-align:center;color:#1a1a1a"><p>Ticket not found.</p><a href="#/open-bets" style="color:#E10600;font-weight:700">Back to bets</a></div></div>`;
  const won=t.status==='won', lost=t.status==='lost', open=t.status==='open', cashed=t.status==='cashed';
  const settledDark=won||lost||cashed;
  const n=t.legs.length, btype=n>1?'Multiple':'Single';
  const ret=cashed&&t.coPayout>0?t.coPayout:(won&&t.win?t.win:(lost?0:t.stake*t.odds));
  const retLabel=won?'Total Win':cashed?'Cashed Out':lost?'Total Win':'Potential Win';
  const stLabel=won?'WON':lost?'LOST':cashed?'CASHED OUT':'RUNNING';
  const pillCls=won?'won':lost?'lost':cashed?'cashed':'run';
  const settled=t.legs.filter(l=>{ const r=String(l[5]||'').toUpperCase(); return r==='WON'||r==='LOST'||r==='VOID'; }).length;
  const settlePct=n?Math.round(settled/n*100):0;
  const _betId=(rawBet&&rawBet.id)||t.id||null;
  const checkSvg='<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="11" fill="#F2C230"/><path d="M10.2 15.4l-3.1-3.1 1.4-1.4 1.7 1.7 4.5-4.5 1.4 1.4z" fill="#fff"/></svg>';
  const crossSvg='<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="11" fill="#ff5a5a"/><path d="M9 9l6 6M15 9l-6 6" stroke="#14142b" stroke-width="2.4" stroke-linecap="round"/></svg>';
  const clockSvg='<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="11" fill="#3a3a5c"/><path d="M12 7v5l3.5 2" stroke="#8a8aa3" stroke-width="2" stroke-linecap="round" fill="none"/></svg>';
  const liveSvg='<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="10" fill="#fd002e"/><circle cx="12" cy="12" r="4" fill="#fff"/></svg>';
  const copySvg='<svg viewBox="0 0 24 24" width="16" height="16" fill="#6b7280"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11z"/></svg>';
  const troGreen='<svg viewBox="0 0 24 24" width="18" height="18" fill="#F2C230"><path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/></svg>';
  const shareSvg='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
  const shieldSvg='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/><path d="M9 12l2 2 4-4"/></svg>';
  const leg=(l,i)=>{
    const parts=l[1].split('@');
    let pick=(parts[0]||'').trim(); pick=pick==='1'?'Home':pick==='2'?'Away':pick==='X'?'Draw':pick;
    const odd=(parts[1]||'').trim();
    const market=l[2]||'1X2', score=l[3]||null, live=l[4]||null, legRes=String(l[5]||'').toUpperCase();
    const ended=!!score||legRes==='WON'||legRes==='LOST'||legRes==='VOID', isLive=!!live&&!ended;
    const teams=(l[0]||'').split(' vs ');
    const teamsHtml=teams.length>1?`${teams[0]} <span style="color:#9ca3af">v</span> ${teams[1]}`:l[0];
    const icon=legRes==='WON'?checkSvg:legRes==='LOST'?crossSvg:(ended?(won?checkSvg:lost?crossSvg:clockSvg):clockSvg);
    const pickMark=legRes==='WON'?'<i class="gtd-ok">\u2713</i>':legRes==='LOST'?'<i class="gtd-bad">\u2717</i>':(ended&&won?'<i class="gtd-ok">\u2713</i>':ended&&lost?'<i class="gtd-bad">\u2717</i>':'');
    const ftLine=(ended&&score!=null)?`<div class="gtd-ft">FT Score: <b>${score}</b></div>`:(isLive?`<div class="gtd-ft">Live: <b>${live}</b></div>`:'');
    if(settledDark){
      const mid=String(l[6]||'');
      const ocTxt=score!=null?score:'\u2014';
      const tro=legRes==='WON'?'<span class="gtd-dtro">'+MICON.trophy+'</span>':'';
      const ftLineD=(ended&&score!=null)?`<div class="gtd-ft">FT Score <b>${score}</b></div>`:(isLive?`<div class="gtd-ft">Live: <b>${live}</b></div>`:'');
      return `<div class="gtd-leg gtd-dleg">
        <div class="gtd-leg-ico">${icon}</div>
        <div class="gtd-leg-main">
          <div class="gtd-leg-date">—</div>
          <div class="gtd-leg-teams">${teamsHtml}</div>
          ${mid?`<a class="gtd-md" href="#/match/${mid}"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-5 4 4 6-7"/></svg> Match details</a>`:'<span class="gtd-md">Match details</span>'}
          ${ftLineD}
          <div class="gtd-pickbox gtd-dpick">${tro}
            <div class="gtd-pickrow"><span>Pick</span><b>${pick}@${odd}${pickMark}</b></div>
            <div class="gtd-pickrow"><span>Market</span><b>${market}</b></div>
            <div class="gtd-pickrow"><span>Outcome</span><b>${ocTxt}</b></div>
          </div>
        </div>
      </div>`;
    }
    return `<div class="gtd-leg">
      <div class="gtd-leg-ico">${icon}</div>
      <div class="gtd-leg-main">
        <div class="gtd-leg-date">—</div>
        <div class="gtd-leg-teams">${teamsHtml}</div>
        ${ftLine}
        <div class="gtd-pickbox">
          <div class="gtd-pickrow"><span class="gtd-chip"><b>${pick} <i>@${odd}</i></b>${pickMark}</span><span class="gtd-mkt">${market}</span></div>
        </div>
      </div>
    </div>`;
  };
  /* Patch leg dates to kickoffs once the matches arrive. The page already
     rendered with a placeholder on every leg; this only replaces a leg's
     date when its game's kickoff actually resolves, and never blocks the
     page (every fetch is caught, the whole patch is caught). */
  (function(){
    const _tkCode=code, _tkLegs=t.legs, _tkSels=rawBet?(rawBet.selections||rawBet.legs||[]):null;
    setTimeout(async()=>{
      try{
        if(location.hash!==('#/ticket/'+_tkCode)) return;
        if(open&&_betId){ gtdCashoutPreview(_betId); }
        const dates=document.querySelectorAll('.gtd-leg-date'); if(!dates.length) return;
        const koMap={};
        const liveMap={};
        const addKo=(raw,live)=>{ try{ const arr=Array.isArray(raw)?raw:((raw&&raw.content)||[]); arr.forEach(x=>{ let m=null; try{ m=API.toMatch(x,live?{live:true}:{}); }catch(e){ return; } if(!m||!m.ko) return; if(m.id!=null) koMap['id:'+String(m.id)]=m.ko; const hn=String(m.home||m.homeTeam||'').toLowerCase(), an=String(m.away||m.awayTeam||'').toLowerCase(); if(hn&&an) koMap['teams:'+hn+'|'+an]=m.ko; }); }catch(e){} };
        const liveRaw=await BAPI.call('/api/public/football/matches/live').catch(()=>null);
        const upcomingRaw=await BAPI.call('/api/public/football/matches/upcoming').catch(()=>null);
        const todayRaw=await BAPI.call('/api/public/football/matches/today').catch(()=>null);
        const resultsRaw=await BAPI.call('/api/public/football/matches/results').catch(()=>null);
        addKo(liveRaw,true); addKo(upcomingRaw,false); addKo(todayRaw,false); addKo(resultsRaw,false);
        /* v136: admin-created games (Random / SA Create) are NOT in the football
           feeds above, so their legs kept the ticket's placed date. Pull the
           admin feeds into the same kickoff map. */
        const adminUpRaw=await BAPI.call('/api/public/admin-matches/upcoming').catch(()=>null);
        const adminLiveRaw=await BAPI.call('/api/public/admin-matches/live').catch(()=>null);
        addKo(adminUpRaw,false); addKo(adminLiveRaw,true);
        ticketPatchLegDates(dates,_tkLegs,_tkSels,koMap);
        /* v136 by-ID fallback: a leg still showing the placeholder has a game
           in no list feed. Fetch its match straight by matchId (admin games
           first, then regular football) so the leg shows the real kickoff. */
        for(let _li=0;_li<dates.length;_li++){
          try{
            if(location.hash!==('#/ticket/'+_tkCode)) return;
            if(dates[_li].textContent!=='—') continue;
            const _s=_tkSels?_tkSels[_li]:null;
            const _mid=_s?(_s.matchId||_s.match_id||_s.fixture_id||''):''; 
            if(!_mid) continue;
            let _ko='';
            for(const _base of ['/api/public/admin-matches/','/api/public/football/matches/']){
              try{
                const _r=await BAPI.call(_base+encodeURIComponent(String(_mid))).catch(()=>null);
                if(!_r) continue;
                const _m=_r.match||_r.data||_r;
                if(_m&&(_m.kickoffAt||_m.ko)){ _ko=_m.kickoffAt||_m.ko; break; }
                if(_m&&_m.id) break;
              }catch(e){}
            }
            if(_ko) dates[_li].textContent=new Date(_ko).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
          }catch(e){}
        }
        const resMap={};
        const addRes=(raw)=>{ try{ const arr=Array.isArray(raw)?raw:((raw&&raw.content)||[]); arr.forEach(x=>{ const m=x.match||x; if(!m) return; if(String(m.status||'').toUpperCase()!=='FINISHED') return; if(m.scoreHome==null||m.scoreAway==null) return; const r={h:m.scoreHome,a:m.scoreAway}; if(m.id!=null) resMap['id:'+String(m.id)]=r; const hn=String(m.homeTeam||m.home||'').toLowerCase(), an=String(m.awayTeam||m.away||'').toLowerCase(); if(hn&&an) resMap['teams:'+hn+'|'+an]=r; }); }catch(e){} };
        addRes(liveRaw); addRes(upcomingRaw); addRes(todayRaw); addRes(resultsRaw); addRes(adminUpRaw); addRes(adminLiveRaw);
        const buildLive=(raw)=>{ try{ const arr=Array.isArray(raw)?raw:((raw&&raw.content)||[]); arr.forEach(x=>{ let m=null; try{ m=API.toMatch(x,{live:true}); }catch(e){ return; } if(!m||!m.isLive) return; const lv={h:m.hs,a:m.as,min:(m.clock||(m.min?m.min+"'":''))}; if(m.id!=null) liveMap['id:'+String(m.id)]=lv; const hn=String(m.home||m.homeTeam||'').toLowerCase(), an=String(m.away||m.awayTeam||'').toLowerCase(); if(hn&&an) liveMap['teams:'+hn+'|'+an]=lv; }); }catch(e){} };
        /* Live legs (v111): show a LIVE badge + minute + the live score inside
           the leg, and mark its Outcome 'Live'. Finished legs are never
           touched here — the FT patch above owns them. */
        const patchLive=()=>{
          document.querySelectorAll('.gtd-leg').forEach((legEl,i)=>{
            const l=_tkLegs[i]; if(!l) return;
            const legRes=String(l[5]||'').toUpperCase();
            if(legRes==='WON'||legRes==='LOST'||legRes==='VOID') return;
            const ft0=legEl.querySelector('.gtd-ft');
            if(ft0&&ft0.textContent.indexOf('FT Score')===0) return;
            let lv=null; const s=_tkSels?_tkSels[i]:null;
            if(s){ const mid=s.matchId||s.match_id||s.fixture_id||''; if(mid&&liveMap['id:'+String(mid)]) lv=liveMap['id:'+String(mid)]; if(!lv){ const hn=String(s.homeTeam||'').toLowerCase(), an=String(s.awayTeam||'').toLowerCase(); if(hn&&an&&liveMap['teams:'+hn+'|'+an]) lv=liveMap['teams:'+hn+'|'+an]; } }
            if(!lv){ const parts=String(l[0]||'').split(' vs '); if(parts.length>1){ const hn=parts[0].trim().toLowerCase(), an=parts[1].trim().toLowerCase(); if(liveMap['teams:'+hn+'|'+an]) lv=liveMap['teams:'+hn+'|'+an]; } }
            if(!lv) return;
            const main=legEl.querySelector('.gtd-leg-main'); if(!main) return;
            let ft=ft0;
            if(!ft){ ft=document.createElement('div'); ft.className='gtd-ft'; const pb=legEl.querySelector('.gtd-pickbox'); if(pb) main.insertBefore(ft,pb); else main.appendChild(ft); }
            ft.innerHTML='<span class="gtd-live"><i></i>LIVE'+(lv.min?' '+lv.min:'')+'</span> Score: <b>'+lv.h+'-'+lv.a+'</b>';
            const rows=legEl.querySelectorAll('.gtd-pickrow');
            if(rows.length>2){ const ob=rows[2].querySelector('b'); if(ob) ob.textContent='Live'; }
            const ico=legEl.querySelector('.gtd-leg-ico'); if(ico) ico.innerHTML=liveSvg;
          });
        };
        buildLive(liveRaw);
        document.querySelectorAll('.gtd-leg').forEach((legEl,i)=>{
          const l=_tkLegs[i]; if(!l) return;
          let r=null; const s=_tkSels?_tkSels[i]:null;
          if(s){ const mid=s.matchId||s.match_id||s.fixture_id||''; if(mid&&resMap['id:'+String(mid)]) r=resMap['id:'+String(mid)]; if(!r){ const hn=String(s.homeTeam||'').toLowerCase(), an=String(s.awayTeam||'').toLowerCase(); if(hn&&an&&resMap['teams:'+hn+'|'+an]) r=resMap['teams:'+hn+'|'+an]; } }
          if(!r){ const parts=String(l[0]||'').split(' vs '); if(parts.length>1){ const hn=parts[0].trim().toLowerCase(), an=parts[1].trim().toLowerCase(); if(resMap['teams:'+hn+'|'+an]) r=resMap['teams:'+hn+'|'+an]; } }
          if(!r) return;
          const pickTok=String(l[1]||'').split('@')[0].trim();
          let oc=legOutcomeFromScore(pickTok, l[2], r.h, r.a);
          if(!oc&&won) oc='Won';
          if(!oc) return;
          const main=legEl.querySelector('.gtd-leg-main'); if(!main) return;
          let ft=legEl.querySelector('.gtd-ft');
          if(!ft){ ft=document.createElement('div'); ft.className='gtd-ft'; const pb=legEl.querySelector('.gtd-pickbox'); if(pb) main.insertBefore(ft,pb); else main.appendChild(ft); }
          ft.innerHTML='FT Score: <b>'+r.h+'-'+r.a+'</b>';
          const rows=legEl.querySelectorAll('.gtd-pickrow');
          if(rows.length>2){ const ob=rows[2].querySelector('b'); if(ob) ob.textContent=r.h+'-'+r.a; }
          const ico=legEl.querySelector('.gtd-leg-ico'); if(ico) ico.innerHTML=oc==='Won'?checkSvg:crossSvg;
          const row0=rows.length?rows[0]:null;
          if(row0&&!row0.innerHTML.includes('gtd-ok')&&!row0.innerHTML.includes('gtd-bad')){ const pb0=row0.querySelector('b'); if(pb0) pb0.innerHTML+=oc==='Won'?'<i class="gtd-ok">✓</i>':'<i class="gtd-bad">✗</i>'; }
        });
        patchLive();
        /* keep the live scores fresh while the ticket stays open */
        const _liveTimer=setInterval(()=>{ try{ if(location.hash!==('#/ticket/'+_tkCode)){ clearInterval(_liveTimer); return; } BAPI.call('/api/public/football/matches/live').catch(()=>null).then(r=>{ if(!r) return; if(location.hash!==('#/ticket/'+_tkCode)){ clearInterval(_liveTimer); return; } buildLive(r); patchLive(); }); }catch(e){} },30000);
      }catch(e){}
    },50);
  })();
  return `<div class="gtd-page${settledDark?' gtd-dark':''}">
  <style>
  .gtd-page{background:var(--bg);min-height:100vh;margin:0;padding:0 0 90px;color:#1a1a1a;overflow-x:hidden;max-width:100vw;box-sizing:border-box}.gtd-page *{box-sizing:border-box;max-width:100%}
  .gtd-card{background:#fff;border-radius:14px;margin:12px;box-shadow:0 2px 12px rgba(0,0,0,.08);overflow:hidden;display:flex;flex-direction:column}
  .gtd-back{display:flex;align-items:center;gap:6px;padding:14px 12px 6px;font-size:15px;font-weight:600;color:#1a1a1a;text-decoration:none;flex:none}
  .gtd-back svg{width:20px;height:20px;fill:#1a1a1a;flex:none}
  .gtd-sum{padding:8px 12px 2px}
  .gtd-row1{display:flex;justify-content:space-between;align-items:center;font-size:10px;color:#6b7280}
  .gtd-row2{display:flex;justify-content:space-between;align-items:center;margin-top:4px}
  .gtd-btype{font-size:20px;font-weight:800;color:#1a1a1a}
  .gtd-pill{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.04em;padding:5px 10px;border-radius:99px}
  .gtd-pill i{width:7px;height:7px;border-radius:50%;background:currentColor}
  .gtd-pill.run{background:#fef3c7;color:#b45309}
  .gtd-pill.run i{animation:gtdDotPulse 1.2s infinite}
  .gtd-pill.won{background:#161616;color:#E10600}
  .gtd-pill.lost{background:#fee2e2;color:#dc2626}
  .gtd-pill.cashed{background:#161616;color:#E10600}
  .gtd-ret{display:flex;justify-content:space-between;align-items:center;margin-top:4px}
  .gtd-ret span{font-size:13px;color:#6b7280}
  .gtd-ret b{font-size:26px;font-weight:800;color:#141416}
  .gtd-settled{display:flex;justify-content:flex-end;font-size:12px;color:#6b7280;margin-top:6px}
  .gtd-prog{height:6px;background:#e5e7eb;border-radius:99px;margin-top:4px;overflow:hidden}
  .gtd-prog i{display:block;height:100%;background:#E10600;border-radius:99px}
  .gtd-meta{display:flex;gap:8px;padding:0 12px 8px;border-bottom:1px solid #f0f0f0}
  .gtd-meta .gtd-box{flex:1;background:#f4f4f6;border-radius:10px;padding:10px 12px}
  .gtd-meta .gtd-box span{display:block;font-size:11px;color:#6b7280}
  .gtd-meta .gtd-box b{display:block;font-size:16px;font-weight:800;color:#1a1a1a;margin-top:2px}
  .gtd-trophy{display:flex;flex:none}.gtd-trophy svg{width:34px;height:34px;color:#d4a017}
  .gtd-congrats{display:flex;align-items:center;gap:8px;background:linear-gradient(100deg,#161616 0%,#161616 55%,#161616 100%);padding:8px 10px;border-top:1px solid #1F1F1F;border-bottom:1px solid #1F1F1F}
  .gtd-clogo{width:32px;height:32px;border-radius:50%;background:#E10600;display:flex;align-items:center;justify-content:center;flex:none;font-size:16px;font-weight:900;color:#fff;font-style:normal}
  .gtd-ctext{flex:1;min-width:0}
  .gtd-ctext b{display:block;font-size:12px;font-weight:800;color:#E10600;line-height:1.25}
  .gtd-showoff{flex:none;background:#E10600;color:#fff;border:none;border-radius:6px;padding:8px 14px;font-size:11px;font-weight:700}
  .gtd-vcode{display:flex;align-items:center;justify-content:center;gap:6px;background:#f8faf8;padding:8px;font-size:11px;color:#6b7280;border-top:1px solid #f0f0f0;border-bottom:1px solid #f0f0f0;flex-wrap:wrap}
  .gtd-vcode b{color:#E10600;font-weight:600}
  .gtd-vcode button{background:none;border:none;padding:4px;display:flex}
  .gtd-vcode button svg{width:14px;height:14px;fill:#6b7280}
  .gtd-legs{padding:0}
  .gtd-leg{display:flex;gap:8px;padding:12px;border-bottom:1px solid #f0f0f0}
  .gtd-leg-ico{flex:none;padding-top:2px}
  .gtd-leg-ico svg{width:22px;height:22px;flex:none}
  .gtd-leg-main{flex:1;min-width:0}
  .gtd-leg-date{font-size:11px;color:#6b7280}
  .gtd-leg-teams{font-size:14px;font-weight:700;color:#1a1a1a;margin-top:2px}
  .gtd-ft{font-size:11px;color:#6b7280;margin-top:4px}
  .gtd-ft b{color:#1a1a1a;font-weight:700}
  .gtd-live{display:inline-flex;align-items:center;gap:4px;color:#fd002e;font-weight:800}
  .gtd-live i{width:7px;height:7px;border-radius:50%;background:#fd002e;animation:gtdPulse 1.2s infinite}
  @keyframes gtdPulse{0%{box-shadow:0 0 0 0 rgba(253,0,46,.45)}70%{box-shadow:0 0 0 6px rgba(253,0,46,0)}100%{box-shadow:0 0 0 0 rgba(253,0,46,0)}}
  @keyframes gtdDotPulse{0%{box-shadow:0 0 0 0 rgba(245,158,11,.45)}70%{box-shadow:0 0 0 6px rgba(245,158,11,0)}100%{box-shadow:0 0 0 0 rgba(245,158,11,0)}}
  .gtd-pickbox{background:#f4f4f6;border-radius:8px;margin-top:6px;padding:8px 10px}
  .gtd-pickrow{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}
  .gtd-chip{display:inline-flex;align-items:center;background:#e9e9ee;border-radius:6px;padding:4px 8px}
  .gtd-chip b{font-size:13px;font-weight:800;color:#1a1a1a}
  .gtd-chip i{font-style:normal;color:#E10600}
  .gtd-mkt{font-size:13px;color:#6b7280}
  .gtd-ok{color:#E10600;font-style:normal;font-weight:800;margin-left:4px;font-size:13px}
  .gtd-bad{color:#ff5a5a;font-style:normal;font-weight:800;margin-left:4px;font-size:13px}
  .gtd-lostmsg{display:flex;align-items:center;gap:8px;background:#fef2f2;padding:10px 12px}
  .gtd-lostmsg b{font-size:14px;color:#ff5a5a}
  .gtd-lostmsg span{font-size:11px;color:#6b7280}
  .gtd-cashout{display:block;width:calc(100% - 24px);margin:12px 12px 12px;padding:14px;border:none;border-radius:12px;background:#f5b301;color:#1a1a1a;font-size:16px;font-weight:800}
  .gtd-cashout:disabled{opacity:.6}
  .gtd-casherr{text-align:center;font-size:12px;color:#dc2626;padding:10px 12px 0}
  body.dark .gtd-dark{background:#121212;color:#e2e8f0}
  body.dark .gtd-dark .gtd-card{background:#1e1e1e}
  body.dark .gtd-dark .gtd-back{color:#e8e8e8}
  body.dark .gtd-dark .gtd-back svg{fill:#e8e8e8}
  body.dark .gtd-dark .gtd-dsum{padding:8px 12px 12px}
  body.dark .gtd-dark .gtd-row1{color:#94a3b8}
  body.dark .gtd-dark .gtd-btype{color:#fff}
  body.dark .gtd-dark .gtd-dstat{display:inline-flex;align-items:center;gap:6px;font-size:15px;font-weight:800}
  body.dark .gtd-dark .gtd-dstat.won{color:#F2C230}
  body.dark .gtd-dark .gtd-dstat.lost{color:#ff5a5a}
  body.dark .gtd-dark .gtd-dstat.cashed{color:#F2C230}
  body.dark .gtd-dark .gtd-ret span{color:#94a3b8}
  body.dark .gtd-dark .gtd-ret b{color:#F2C230}
  body.dark .gtd-dark .gtd-drows{border-top:1px solid #1e1e1e;margin-top:10px}
  body.dark .gtd-dark .gtd-drow{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #1e1e1e;font-size:14px}
  body.dark .gtd-dark .gtd-drow span{color:#94a3b8}
  body.dark .gtd-dark .gtd-drow b{color:#fff;font-weight:700}
  body.dark .gtd-dark .gtd-dacts{display:flex;gap:10px;margin-top:14px}
  body.dark .gtd-dark .gtd-share{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;background:#F2C230;color:#0d0d0f;border:none;border-radius:10px;padding:13px;font-size:15px;font-weight:800}
  body.dark .gtd-dark .gtd-verify{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;background:transparent;color:#fff;border:1px solid #334155;border-radius:10px;padding:13px;font-size:15px;font-weight:700}
  body.dark .gtd-dark .gtd-vcode{background:transparent;border-top:1px solid #1e1e1e;border-bottom:1px solid #1e1e1e;color:#94a3b8}
  body.dark .gtd-dark .gtd-vcode b{color:#F2C230}
  body.dark .gtd-dark .gtd-vcode button svg{fill:#94a3b8}
  body.dark .gtd-dark .gtd-leg{border-bottom:1px solid #1e1e1e}
  body.dark .gtd-dark .gtd-leg-date{color:#94a3b8}
  body.dark .gtd-dark .gtd-leg-teams{color:#fff}
  body.dark .gtd-dark .gtd-md{display:inline-flex;align-items:center;gap:4px;color:#F2C230;font-size:12px;font-weight:700;margin-top:4px;text-decoration:none}
  body.dark .gtd-dark .gtd-ft{color:#94a3b8}
  body.dark .gtd-dark .gtd-ft b{color:#fff}
  body.dark .gtd-dark .gtd-dpick{position:relative;background:#1e1e1e;overflow:hidden}
  body.dark .gtd-dark .gtd-dpick .gtd-pickrow span{color:#94a3b8;font-size:13px}
  body.dark .gtd-dark .gtd-dpick .gtd-pickrow b{color:#fff;font-size:13px;font-weight:700}
  body.dark .gtd-dark .gtd-dpick .gtd-ok{color:#F2C230}
  body.dark .gtd-dark .gtd-dpick .gtd-bad{color:#ff5a5a}
  body.dark .gtd-dark .gtd-dtro{position:absolute;right:8px;top:50%;transform:translateY(-50%);pointer-events:none}
  body.dark .gtd-dark .gtd-dtro svg{width:64px;height:64px;fill:#F2C230;opacity:.16}
  .gtd-dark{color:#141416}
  .gtd-dark .gtd-dsum{padding:8px 12px 12px}
  .gtd-dark .gtd-row1{color:#6f7280}
  .gtd-dark .gtd-btype{color:#141416}
  .gtd-dark .gtd-dstat{display:inline-flex;align-items:center;gap:6px;font-size:15px;font-weight:800}
  .gtd-dark .gtd-dstat.won{color:#E10600}
  .gtd-dark .gtd-dstat.lost{color:#dc2626}
  .gtd-dark .gtd-dstat.cashed{color:#E10600}
  .gtd-dark .gtd-ret span{color:#6f7280}
  .gtd-dark .gtd-ret b{color:#E10600}
  .gtd-dark .gtd-drows{border-top:1px solid #e8e8ec;margin-top:10px}
  .gtd-dark .gtd-drow{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #e8e8ec;font-size:14px}
  .gtd-dark .gtd-drow span{color:#6f7280}
  .gtd-dark .gtd-drow b{color:#141416;font-weight:700}
  .gtd-dark .gtd-dacts{display:flex;gap:10px;margin-top:14px}
  .gtd-dark .gtd-share{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;background:#F2C230;color:#fff;border:none;border-radius:10px;padding:13px;font-size:15px;font-weight:800}
  .gtd-dark .gtd-verify{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;background:transparent;color:#141416;border:1px solid #E10600;border-radius:10px;padding:13px;font-size:15px;font-weight:700}
  .gtd-dark .gtd-vcode{background:transparent;border-top:1px solid #e8e8ec;border-bottom:1px solid #e8e8ec;color:#6f7280}
  .gtd-dark .gtd-vcode b{color:#E10600}
  .gtd-dark .gtd-vcode button svg{fill:#6f7280}
  .gtd-dark .gtd-leg{border-bottom:1px solid #e8e8ec}
  .gtd-dark .gtd-leg-date{color:#6f7280}
  .gtd-dark .gtd-leg-teams{color:#141416}
  .gtd-dark .gtd-md{display:inline-flex;align-items:center;gap:4px;color:#E10600;font-size:12px;font-weight:700;margin-top:4px;text-decoration:none}
  .gtd-dark .gtd-ft{color:#6f7280}
  .gtd-dark .gtd-ft b{color:#141416}
  .gtd-dark .gtd-dpick{position:relative;background:#161616;overflow:hidden}
  .gtd-dark .gtd-dpick .gtd-pickrow span{color:#6f7280;font-size:13px}
  .gtd-dark .gtd-dpick .gtd-pickrow b{color:#141416;font-size:13px;font-weight:700}
  .gtd-dark .gtd-dpick .gtd-ok{color:#E10600}
  .gtd-dark .gtd-dpick .gtd-bad{color:#dc2626}
  .gtd-dark .gtd-dtro{position:absolute;right:8px;top:50%;transform:translateY(-50%);pointer-events:none}
  .gtd-dark .gtd-dtro svg{width:64px;height:64px;fill:#F2C230;opacity:.16}
  @media(max-width:480px){
  .gtd-page{display:flex;flex-direction:column;height:calc(100vh - env(safe-area-inset-top, 0px) - 60px);min-height:calc(100vh - env(safe-area-inset-top, 0px) - 60px);max-height:calc(100vh - env(safe-area-inset-top, 0px) - 60px);overflow:hidden;padding:0 0 90px}
  .gtd-legs{flex:1;overflow-y:auto;min-height:0;-webkit-overflow-scrolling:touch}
  .gtd-card{flex:1;min-height:0}
  .gtd-back,.gtd-sum,.gtd-meta,.gtd-vcode,.gtd-dsum,#gtdCashout{flex:none}
  }
  </style>
  <a class="gtd-back" href="#/open-bets"><svg viewBox="0 0 24 24"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20z"/></svg>My bets</a>
  <div class="gtd-card">
  ${settledDark?`<div class="gtd-dsum">
    <div class="gtd-row1"><span>Ticket ID: ${t.code}</span><span>${t.date}</span></div>
    <div class="gtd-row2"><span class="gtd-btype">${btype}</span><span class="gtd-dstat ${won?'won':lost?'lost':'cashed'}">${won?troGreen+'Won':lost?'Lost':'Cashed Out'}</span></div>
    <div class="gtd-ret"><span>${retLabel}</span><b>${fmt(ret)}</b></div>
    <div class="gtd-drows">
      <div class="gtd-drow"><span>Total Stake</span><b>${Number(t.stake).toLocaleString('en-GH',{minimumFractionDigits:2,maximumFractionDigits:2})}</b></div>
      <div class="gtd-drow"><span>Total Odds</span><b>${t.odds.toFixed(2)}</b></div>
    </div>
    <div class="gtd-dacts">
      ${won||cashed?`<button class="gtd-share" onclick="shareWinAgain(${ret},'${t.code}','${String(_betId||'').replace(/'/g,'')}')">${shareSvg} ${won?'Share win':'Share'}</button>`:''}
      <button class="gtd-verify" onclick="location.hash='#/verify'">${shieldSvg} Verify</button>
    </div>
    <div class="gtd-vcode"><span>Verify Code:</span><b>${t.code}GHRS</b><button onclick="navigator.clipboard&&navigator.clipboard.writeText('${t.code}GHRS');toast('Code copied')">${copySvg}</button></div>
  </div>`:`<div class="gtd-sum">
    <div class="gtd-row1"><span>Ticket ID: ${t.code}</span><span>${t.date}</span></div>
    <div class="gtd-row2"><span class="gtd-btype">${btype}</span><span class="gtd-pill ${pillCls}"><i></i>${stLabel}</span></div>
    <div class="gtd-ret"><span>${retLabel}</span><b>${fmt(ret)}</b></div>
    <div class="gtd-settled"><span>${settled}/${n} settled</span></div>
    <div class="gtd-prog"><i style="width:${settlePct}%"></i></div>
  </div>`}
  ${open?`<div class="gtd-meta">
    <div class="gtd-box"><span>Total Stake</span><b>${Number(t.stake).toLocaleString('en-GH',{minimumFractionDigits:2,maximumFractionDigits:2})}</b></div>
    <div class="gtd-box"><span>Total Odds</span><b>${t.odds.toFixed(2)}</b></div>
  </div>`:''}
  <div class="gtd-legs">${t.legs.map(leg).join('')}</div>
  <div id="gtdCashout"></div>
  ${open?`<div class="gtd-vcode"><span>Verification Code:</span><b>${t.code}GHRS</b><button onclick="navigator.clipboard&&navigator.clipboard.writeText('${t.code}GHRS');toast('Code copied')">${copySvg}</button></div>`:''}
  </div>
  </div>`;
}

/* Ticket cashout (v167): the backend has a real cashout API
   (GET /api/bets/{id}/cashout/preview, POST .../cashout/full) but the
   frontend only ever showed a 'coming soon' toast. The ticket detail page
   previews on open tickets and shows a real gold Cash out button with the
   previewed amount; tapping it confirms, posts the full cashout, marks the
   cached bet CASHED_OUT and re-renders. toast() is a disabled stub, so a
   failed cashout shows a visible red line instead of a toast. */
async function gtdCashoutPreview(betId){
  try{
    const r=await BAPI.call('/api/bets/'+encodeURIComponent(String(betId))+'/cashout/preview?pct=100');
    const box=document.getElementById('gtdCashout'); if(!box) return;
    if(!r||String(r.status||'').toUpperCase()!=='AVAILABLE') return;
    const val=Number(r.estimatedPayout||0); if(!(val>0)) return;
    box.innerHTML='<button class="gtd-cashout" onclick="gtdCashoutFull(\''+String(betId).replace(/'/g,'')+'\',this)">Cash out '+fmt(val)+'</button>';
  }catch(e){}
}
async function gtdCashoutFull(betId,btn){
  if(!betId) return false;
  let val=''; try{ val=btn?String(btn.textContent||'').replace(/cash out/i,'').trim():''; }catch(e){}
  if(typeof window.confirm==='function'&&!window.confirm('Cash out now'+(val?' for '+val:'')+'?')) return false;
  if(btn){ btn.disabled=true; btn.textContent='Cashing out\u2026'; }
  try{
    const r=await BAPI.call('/api/bets/'+encodeURIComponent(String(betId))+'/cashout/full',{method:'POST'});
    const payout=Number((r&&r.payout)||0);
    try{
      if(window._apiBets){ const b=window._apiBets.find(x=>String(x.id)===String(betId)); if(b){ b.status='CASHED_OUT'; b._coPayout=payout; } }
      const pb=placedBets.find(x=>String(x.id)===String(betId)); if(pb){ pb.status='cashed'; pb.coPayout=payout; }
    }catch(e){}
    try{ refreshBalance(); }catch(e){}
    toast(payout>0?('Cashed out '+fmt(payout)):'Cashed out');
    try{ render(); }catch(e){}
    return true;
  }catch(e){
    if(btn){ btn.disabled=false; btn.textContent='Cash out'; }
    try{ const box=document.getElementById('gtdCashout'); if(box) box.innerHTML='<div class="gtd-casherr">Cash out failed \u2014 try again</div>'; setTimeout(()=>{ try{ gtdCashoutPreview(betId); }catch(e2){} },1500); }catch(e2){}
    return false;
  }
}

/* Card cashout (v168): the My Bets card button used to toast 'Cashout coming
   soon'. It now previews like the ticket page. tkcCashoutPreviewAll fills
   each open card's button with its real previewed amount once the list is in
   the DOM (and drops the button when cashout is unavailable, so no dead
   button ever shows). Tapping it confirms with the shown amount, posts the
   full cashout through the shared gtdCashoutFull, then lands on the ticket
   so the CASHED OUT state is visible. A tap without a preview yet fetches
   one first; if that says unavailable, it just opens the ticket. */
async function tkcCashoutPreviewAll(){
  try{
    const btns=document.querySelectorAll('[data-co-bet]');
    if(!btns||!btns.length) return;
    const seen={};
    for(const btn of btns){
      try{
        const id=btn.getAttribute('data-co-bet'); if(!id||seen[id]) continue; seen[id]=1;
        const r=await BAPI.call('/api/bets/'+encodeURIComponent(String(id))+'/cashout/preview?pct=100');
        if(!r||String(r.status||'').toUpperCase()!=='AVAILABLE'||!(Number(r.estimatedPayout||0)>0)){ btn.remove(); continue; }
        btn.innerHTML=MICON.payments+'Cash Out '+fmt(Number(r.estimatedPayout));
        btn._coVal=Number(r.estimatedPayout);
      }catch(e){ try{ btn.remove(); }catch(e2){} }
    }
  }catch(e){}
}
async function tkcCashout(betId,btn){
  if(!betId) return;
  if(btn&&btn._coVal){ if(await gtdCashoutFull(betId,btn)){ location.hash='#/ticket/'+betId; } return; }
  if(btn){ btn.disabled=true; btn.textContent='Checking\u2026'; }
  try{
    const r=await BAPI.call('/api/bets/'+encodeURIComponent(String(betId))+'/cashout/preview?pct=100');
    if(!r||String(r.status||'').toUpperCase()!=='AVAILABLE'||!(Number(r.estimatedPayout||0)>0)){
      if(btn){ btn.disabled=false; btn.innerHTML=MICON.payments+'Cash Out'; }
      location.hash='#/ticket/'+betId;
      return;
    }
    if(btn){ btn.disabled=false; btn.innerHTML=MICON.payments+'Cash Out '+fmt(Number(r.estimatedPayout)); btn._coVal=Number(r.estimatedPayout); }
    if(await gtdCashoutFull(betId,btn)){ location.hash='#/ticket/'+betId; }
  }catch(e){
    if(btn){ btn.disabled=false; btn.innerHTML=MICON.payments+'Cash Out'; }
    location.hash='#/ticket/'+betId;
  }
}

function pgVerify(){
  return `<div class="wrap" style="padding-top:14px;min-height:74vh">
  <div class="card"><div class="field"><label>Booking code</label><input id="vcode" placeholder="Enter booking code"/></div>
  <button class="btn-red" onclick="verifyGo()">Load Code</button><div id="vout" style="margin-top:12px"></div></div></div>`;
}
function verifyGo(){
  const c=($('#vcode').value||'').trim().toUpperCase();
  if(!c) return toast('Enter a code first');
  const t=placedBets.find(x=>x.code===c);
  const out=$('#vout');
  if(t){ out.innerHTML = `<div class="ticket"><div class="th"><span>${t.code}</span><span class="status ${t.status}">${t.status.toUpperCase()}</span></div>${t.legs.map(l=>`<div style="font-size:13px;padding:3px 0">${l[0]} — <b>${l[1]}</b></div>`).join('')}<div style="margin-top:8px;font-size:13px">Stake <b>${fmt(t.stake)}</b> · Odds <b>${t.odds.toFixed(2)}</b></div></div>`; return; }
  out.innerHTML='<div style="color:var(--muted);font-size:13.5px">Checking the server for '+c+'…</div>';
  verifyGoServer(c);
}
async function verifyGoServer(c){
  const out=$('#vout');
  const res=await redeemCode(c);
  if(!res.ok){ out.innerHTML=`<div style="color:var(--red);font-size:13.5px">${esc(res.msg)}</div>`; return; }
  const legs=res.selections.map(s=>{
    const teams=((s.homeTeam&&s.awayTeam)?(s.homeTeam+' vs '+s.awayTeam):(s.match||''));
    return `<div style="font-size:13px;padding:3px 0">${teams} — <b>${s.pick} @ ${Number(s.odds).toFixed(2)}</b></div>`;
  }).join('');
  const stake=(res.booking&&res.booking.stake!=null)?res.booking.stake:'';
  const odds=res.totalOdds||res.selections.reduce((a,s)=>a*(Number(s.odds)||1),1);
  out.innerHTML=`<div class="ticket"><div class="th"><span>${c}</span><span class="status open">ACTIVE</span></div>${legs}<div style="margin-top:8px;font-size:13px">Stake <b>${stake!==''?fmt(stake):'—'}</b> · Odds <b>${Number(odds).toFixed(2)}</b></div></div>`;
  /* v112: 3s after the games show, add them to the stake section and pop the
     betslip open so the user can stake right away. Fully automatic — no
     button (v113 removed it). Guarded:
     only fires if this code is still the one shown (a newer load or leaving
     the page cancels it). */
  setTimeout(()=>{
    try{
      const outEl=document.getElementById('vout');
      if(!outEl||outEl.innerHTML.indexOf('>'+c+'<')<0) return;
      if(!loadRedeemedIntoSlip(res)) return;
      location.hash='#/';
      toggleSlip(true);
      toast('Code '+c+' loaded — '+slip.length+' selection'+(slip.length===1?'':'s'));
    }catch(e){}
  },3000);
}
async function verifyLoadSlip(c){
  const res=await redeemCode(c);
  if(!res.ok) return toast(res.msg);
  if(!loadRedeemedIntoSlip(res)) return toast('Code '+c+' has no usable selections');
  location.hash='#/'; toggleSlip(true);
  toast('Code '+c+' loaded — '+slip.length+' selection'+(slip.length===1?'':'s'));
}
function pgVerifyBet(){
  return `<div class="wrap" style="padding-top:14px;min-height:74vh">
  <div class="card"><div class="field"><label>Ticket / booking code</label><input id="vbcode" placeholder="Enter booking code"/></div>
  <button class="btn-dark" onclick="verifyBetCode()">Verify</button><div id="vbres" style="margin-top:12px"></div></div></div>`;
}
function verifyBetCode(){
  const c=($('#vbcode').value||'').trim().toUpperCase();
  const t=placedBets.find(x=>x.code===c);
  $('#vbres').innerHTML = t
    ? `<div class="card" style="border:1.5px solid #F2C230;background:#161616;margin:0"><b style="color:#E10600"><i class="msr">&#xE86C;</i> Ticket ${c} is VALID</b><div style="font-size:13px;color:var(--muted);margin-top:4px">Status: ${t.status.toUpperCase()} · Stake ${fmt(t.stake)} · Odds ${t.odds}</div></div>`
    : (c?`<div class="card" style="border:1.5px solid var(--red);background:#fdf0f2;margin:0"><b style="color:var(--red)"><i class="msr">&#xE5C9;</i> Ticket not found</b></div>`:`<div style="color:var(--muted);font-size:13px">Enter a code first.</div>`);
}
const EYE_SVG='<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG='<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/><line x1="3" y1="3" x2="21" y2="21"/></svg>';
function authShell(active, inner){
  var tabR = active==='register' ? 'on' : '';
  var tabL = active==='login' ? 'on' : '';
  var html = '<div class="spb-auth">';
  html += '<div class="spb-abar"><div class="spb-abar-in">';
  html += '<span class="spb-alogo"><span class="logo-word">Score <em>Vault</em></span></span>';
  html += '</div></div>';
  html += '<div class="spb-abody"><div class="spb-acard">';
  html += '<div class="spb-tabs"><a href="#/register" class="'+tabR+'">Register</a><a href="#/login" class="'+tabL+'">Login</a></div>';
  html += '<div class="spb-aform">'+inner+'</div>';
  html += '</div></div></div>';
  return html;
}
function openRegModal(){ 
  const m=document.getElementById('regModal'); 
  const b=document.getElementById('regBody');
  if(b && typeof regStepHTML!=='undefined'){ try{ b.innerHTML=regStepHTML(); }catch(e){} }
  m.style.display='flex'; 
}
function closeRegModal(){ document.getElementById('regModal').style.display='none'; }
function pgLogin(){
  return authShell('login',
    '<div class="spb-field"><input id="liPhone" type="email" placeholder="Email Address" oninput="authLoginCheck()"/></div>'
    + '<div class="spb-field"><input id="liPass" type="password" placeholder="Password" oninput="authLoginCheck()"/><span class="spb-eye" title="Show password" onclick="togglePw(\'liPass\',this)">'+EYE_SVG+'</span></div>'
    + '<div class="spb-checks"><label><input type="checkbox" checked/> Remember me</label><a class="spb-forgot" href="#/forgot-password">Forgot Password?</a></div>'
    + '<button id="liBtn" class="spb-btn" disabled onclick="doLogin()">Login</button>'
    + '<div id="liErr" style="display:none;color:var(--red);font-size:12.5px;text-align:center;line-height:1.55;margin-top:10px"></div>'
    + '<div class="spb-terms">By logging in, you agree to our <a href="#/terms">Terms &amp; Conditions</a>.</div>');
}
function authLoginCheck(){
  const v=(document.getElementById('liPhone').value||'').trim();
  document.getElementById('liBtn').disabled = !(/\S+@\S+\.\S+/.test(v) && (document.getElementById('liPass').value||'').length>0);
  loginErr('');
}
function doLogin(){ location.hash='#/account'; }
let regStep=1, regPhone='', regOtp='';
function pgRegister(fresh){
  /* v164: bootLive re-renders the page when the feeds land — a fresh
     regInitForm() here would wipe a half-filled form (and the referral
     code with it). Only init on first entry; on re-render keep the
     in-progress form and step, just pick up a referral code if one
     arrived in the URL. */
  if(fresh||!regForm){ regStep=1; regInitForm(); }
  else { const ref=refFromUrl()||storedRef(); if(ref && (!regForm.referral || regRefFromLink)){ regForm.referral=ref; regRefFromLink=true; } }
  return authShell('register', `<div id="regBody">${regStepHTML2()}</div><div class="spb-terms" style="margin-top:14px">Your information is protected with secure account controls.</div>`);
}
function regStepsBar(){
  const s=(n,label)=>`<div class="spb-step ${n<regStep?'done':n===regStep?'now':''}"><div class="spb-dot">${n<regStep?'<i class="msr">&#xE5CA;</i>':n}</div><span>${label}</span></div>`;
  const l=n=>`<div class="spb-line ${n<regStep?'done':''}"></div>`;
  return `<div class="spb-steps">${s(1,'Account Info')}${l(2)}${s(2,'OTP Verification')}${l(3)}${s(3,'Personal Info')}</div>`;
}
function regStepHTML(){
  if(regStep===1) return `${regStepsBar()}
  <div class="spb-rule">Your password must be at least 6 characters long.</div>
  <div class="spb-field has-prefix"><span class="spb-prefix">+233</span><input id="rgPhone" inputmode="numeric" placeholder="Mobile Number" oninput="regCheck1()"/></div>
  <div class="spb-field"><input id="rgPass" type="password" placeholder="Set Password (at least 6 characters)" oninput="regCheck1()"/><span class="spb-eye" onclick="togglePw('rgPass',this)">${EYE_SVG}</span></div>
  <button id="rgBtn1" class="spb-btn" disabled onclick="regToStep2()">Create New Account</button>
  <div class="spb-terms">By creating an account, you agree to our <a href="#/terms">Terms &amp; Conditions</a> and confirm that you are at least 18 years old and all information given is true.</div>`;
  if(regStep===2) return `${regStepsBar()}
  <div class="spb-rule">Enter the 6-digit code sent to <b>+233 ${regPhone}</b></div>
  <div class="spb-demo-code">Your verification code is <b>${regOtp.slice(0,3)} ${regOtp.slice(3)}</b></div>
  <div class="spb-otp">${[0,1,2,3,4,5].map(i=>`<input id="otp${i}" inputmode="numeric" maxlength="1" autocomplete="off" oninput="otpNext(${i},this)" onkeydown="otpBack(${i},event,this)"/>`).join('')}</div>
  <button class="spb-btn" onclick="regVerifyOtp()">Verify</button>
  <div class="spb-terms"><a href="javascript:void(0)" onclick="regToStep2()">Resend code</a></div>`;
  if(regStep===3) return `${regStepsBar()}
  <div class="spb-field"><input id="rgFirst" placeholder="First Name" oninput="regCheck3()"/></div>
  <div class="spb-field"><input id="rgLast" placeholder="Last Name" oninput="regCheck3()"/></div>
  <div class="spb-field"><input id="rgDob" type="date" oninput="regCheck3()" style="padding-right:14px"/></div>
  <button id="rgBtn3" class="spb-btn" disabled onclick="regFinish()">Complete Registration</button>`;
  const first=(document.getElementById('rgFirst')||{value:'Player'}).value||'Player';
  return `<div style="text-align:center;padding:16px 0 8px">
  <div style="width:64px;height:64px;border-radius:50%;background:#F2C230;color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto 16px"><i class="msr" style="font-size:32px">&#xE5CA;</i></div>
  <h2 style="margin:0 0 8px;font-size:20px">Account created!</h2>
  <p style="color:#666;font-size:14px;margin:0 0 22px">Welcome to ScoreVault, ${first}. Your account is ready.</p>
  <button class="spb-btn" onclick="afterAuthGo('#/account')">Start Betting</button></div>`;
}
let regCountry='';
function regDial(){ return regCountry==='NG'?'+234':'+233'; }
function regNatNum(){ const d=(regPhone||'').replace(/\D/g,''); return regCountry==='NG' ? '0'+d.slice(-10) : '0'+d.slice(-9); }
function regCountrySel(sel){
  regCountry=sel.value||'';
  const px=document.getElementById('rgPrefix'); if(px) px.textContent=regCountry==='NG'?'+234':'+233';
  if(document.getElementById('rgBtnNew')) regCheckNew(); else regCheck1();
}
let regForm=null;
let regRefFromLink=false;
/* v164: a referral code survives the journey — read it from the URL
   (?ref= in the search or the hash, also ?referral= / ?code=), and keep
   it in localStorage so it still fills even if the link's hash is lost
   on the way (in-app browser, homepage first, login first). */
function refFromUrl(){
  try{
    const q=(location.search||'')+'&'+(location.hash.split('?')[1]||'');
    const p=new URLSearchParams(q);
    return (p.get('ref')||p.get('referral')||p.get('code')||'').trim().toUpperCase();
  }catch(e){ return ''; }
}
/* N7a: admin-invite token from the register link (#/register?invite=...). */
function inviteFromUrl(){
  try{
    const q=(location.search||'')+'&'+(location.hash.split('?')[1]||'');
    const p=new URLSearchParams(q);
    return (p.get('invite')||'').trim();
  }catch(e){ return ''; }
}
function saveRefFromUrl(){
  try{ const r=refFromUrl(); if(r) localStorage.setItem('scorevault_ref',r); }catch(e){}
}
function storedRef(){
  try{ return (localStorage.getItem('scorevault_ref')||'').trim().toUpperCase(); }catch(e){ return ''; }
}
function regInitForm(){
  regForm={email:'',password:'',confirm:'',firstName:'',lastName:'',phone:'',country:'GH',referral:''};
  regRefFromLink=false;
  const ref=refFromUrl()||storedRef();
  if(ref){ regForm.referral=ref; regRefFromLink=true; }
  regCountry='GH';
}
/* Email handling (register + login): typed capitals are converted to
   lowercase and surrounding spaces trimmed before anything is sent or
   validated. Names are trimmed only (never lowercased); passwords are
   never altered — they are case-sensitive. */
function normEmail(v){ return String(v == null ? '' : v).trim().toLowerCase(); }
function validEmail(v){ return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail(v)); }
function regSet(k,v){ if(regForm){ regForm[k]=(k==='email'?normEmail(v):v); if(k==='referral') regRefFromLink=false; } regValidate(); }
/* Unlock a link-applied referral code so the user can type a different one:
   clears the saved code and drops ?ref= from the URL so the next render
   does not re-apply it. */
function regUnlockRef(){
  try{ localStorage.removeItem('scorevault_ref'); }catch(e){}
  regRefFromLink=false;
  if(regForm) regForm.referral='';
  try{
    if(location.hash.indexOf('?ref=')!==-1||location.hash.indexOf('?referral=')!==-1||location.hash.indexOf('?code=')!==-1) location.hash='#/register';
    else render();
  }catch(e){ render(); }
}

function regPwStrong(){ const p=(regForm&&regForm.password)||''; return p.length>=8 && /[A-Za-z]/.test(p) && /[0-9]/.test(p); }
function regNotice(msg){
  const n=document.getElementById('rgNotice');
  if(n){ n.textContent=msg||''; n.style.display=msg?'block':'none'; }
}
function regValidate(){
  if(!regForm) return;
  if(regStep===1){
    const b=document.getElementById('rgBtn1'); if(!b) return;
    const ok=/.+@.+\..+/.test(regForm.email) && regPwStrong() && regForm.password===regForm.confirm;
    b.disabled=!ok;
    const hint=document.getElementById('rgPwHint');
    if(hint){
      if(!regForm.password){ hint.textContent='Use 8+ characters with letters and numbers.'; hint.style.color='#9a9ba2'; }
      else if(!regPwStrong()){ hint.textContent='Too weak — needs 8+ characters, letters and a number.'; hint.style.color='#c81e2b'; }
      else { hint.textContent='Strong password.'; hint.style.color='#E10600'; }
    }
  } else if(regStep===2){
    const b=document.getElementById('rgBtn2'); if(!b) return;
    const t=document.getElementById('rgTerms');
    /* v141: referral code is compulsory — no code, no account. */
    const ok=regForm.firstName.trim() && regForm.lastName.trim() && regForm.phone.replace(/\D/g,'').length>=9 && regForm.country && (regForm.referral||'').trim() && t && t.checked;
    b.disabled=!ok;
  }
}
function regStepsBar2(){
  const s=(n,label)=>'<div class="spb-step '+(n<regStep?'done':n===regStep?'now':'')+'"><div class="spb-dot">'+(n<regStep?'\u2713':n)+'</div><span>'+label+'</span></div>';
  const l='<div class="spb-line '+(regStep>1?'done':'')+'"></div>';
  return '<div class="spb-steps">'+s(1,'Account')+l+s(2,'Profile')+'</div>';
}
function regStepHTML2(){
  const f=regForm||{};
  if(regStep===1) return regStepsBar2()
  +'<div class="spb-rule">Create your account.</div>'
  +'<div class="spb-field"><input id="rgEmail" type="email" placeholder="Email Address" value="'+esc(f.email||'')+'" oninput="regSet(\'email\',this.value)"/></div>'
  +'<div class="spb-field"><input id="rgPass" type="password" placeholder="Password" value="'+esc(f.password||'')+'" oninput="regSet(\'password\',this.value)"/><span class="spb-eye" onclick="togglePw(\'rgPass\',this)">'+EYE_SVG+'</span></div>'
  +'<div id="rgPwHint" style="font-size:12px;color:#9a9ba2;margin:-4px 2px 10px">Use 8+ characters with letters and numbers.</div>'
  +'<div class="spb-field"><input id="rgPass2" type="password" placeholder="Confirm Password" value="'+esc(f.confirm||'')+'" oninput="regSet(\'confirm\',this.value)"/><span class="spb-eye" onclick="togglePw(\'rgPass2\',this)">'+EYE_SVG+'</span></div>'
  +'<div id="rgNotice" class="rg-notice" style="display:none"></div>'
  +'<button id="rgBtn1" class="spb-btn" disabled onclick="regGoStep2()">Continue</button>';
  const countries=[['GH','Ghana'],['NG','Nigeria']];
  return regStepsBar2()
  +'<div class="spb-rule">Complete your profile.</div>'
  +'<div style="display:flex;gap:10px"><div class="spb-field" style="flex:1"><input id="rgFirst" placeholder="First Name" value="'+esc(f.firstName||'')+'" oninput="regSet(\'firstName\',this.value)"/></div>'
  +'<div class="spb-field" style="flex:1"><input id="rgLast" placeholder="Last Name" value="'+esc(f.lastName||'')+'" oninput="regSet(\'lastName\',this.value)"/></div></div>'
  +'<div class="spb-field"><input id="rgPhone" type="tel" placeholder="Phone Number (+233 24 000 0000)" value="'+esc(f.phone||'')+'" oninput="regSet(\'phone\',this.value)"/></div>'
  +'<div class="spb-field"><select id="rgCountry" onchange="regSet(\'country\',this.value)">'+countries.map(c=>'<option value="'+c[0]+'"'+(f.country===c[0]?' selected':'')+'>'+c[1]+'</option>').join('')+'</select></div>'
  +'<div class="spb-field"><input id="rgRef" placeholder="Referral Code (required)" value="'+esc(f.referral||'')+'"'+(regRefFromLink?' readonly':'')+' oninput="regSet(\'referral\',this.value)"/></div>'
  +(regRefFromLink&&f.referral?'<div style="font-size:12px;color:#E10600;margin:-4px 2px 10px">✓ Applied from your referral link · <a href="javascript:void(0)" onclick="regUnlockRef()" style="color:#E10600;text-decoration:underline">Use a different code</a></div>':'')
  +'<label class="rg-terms"><input type="checkbox" id="rgTerms" onchange="regValidate()"/><span>I agree to the <a href="#/terms">terms and conditions</a> and confirm I am at least 18 years old.</span></label>'
  +'<div id="rgNotice" class="rg-notice" style="display:none"></div>'
  +'<button id="rgBtn2" class="spb-btn" disabled onclick="doRegisterNew()">Create Account</button>'
  +'<div class="spb-terms"><a href="javascript:void(0)" onclick="regGoStep1()">Back to account details</a></div>';
}
function regGoStep2(){
  if(!regForm) return;
  if(!/.+@.+\..+/.test(regForm.email)) return regNotice('Enter a valid email address.');
  if(!regPwStrong()) return regNotice('Password needs 8+ characters with letters and a number.');
  if(regForm.password!==regForm.confirm) return regNotice('Passwords do not match.');
  regNotice('');
  regStep=2; document.getElementById('regBody').innerHTML=regStepHTML2(); regValidate();
}
function regGoStep1(){
  regStep=1; document.getElementById('regBody').innerHTML=regStepHTML2(); regValidate();
}
async function doRegisterNew(){
  const f=regForm||{};
  const btn=document.getElementById('rgBtn2'); btn.disabled=true; btn.textContent='Creating account...';
  try{
    const body={ email:normEmail(f.email), password:f.password, firstName:(f.firstName||'').trim(), lastName:(f.lastName||'').trim(), phone:(f.phone||'').trim(), country:f.country||'GH' };
    /* v141: referral code is compulsory — always send it (uppercased, as
       the backend matches codes case-insensitively). A missing or invalid
       code is rejected by the backend and shown via regNotice. */
    const ref=(f.referral||'').trim().toUpperCase(); if(!ref) return regNotice('Enter your referral code to create an account.');
    body.ref=ref;
    const invTok2=inviteFromUrl(); if(invTok2) body.inviteToken=invTok2;
    const data=await BAPI.call('/api/auth/register',{method:'POST',body});
    BAPI.setSession(data.accessToken, data.user);
    try{ localStorage.removeItem('scorevault_ref'); }catch(e){} regForm=null;
    toast('Account created — welcome to ScoreVault!');
    refreshBalance();
    location.hash = staffDash(data.user.role) || '#/';
  }catch(e){
    regNotice(e.message||'Registration failed.');
    btn.disabled=false; btn.textContent='Create Account';
  }
}
function regCheck1(){
  const p=(document.getElementById('rgPhone').value||'').replace(/\D/g,'');
  document.getElementById('rgBtn1').disabled = !(p.length>=9 && (document.getElementById('rgPass').value||'').length>=6 && regCountry);
}
function regToStep2(){
  regPhone=(document.getElementById('rgPhone').value||'').replace(/\D/g,'');
  regOtp=String(Math.floor(100000+Math.random()*900000));
  regStep=2; document.getElementById('regBody').innerHTML=regStepHTML();
  setTimeout(()=>document.getElementById('otp0').focus(),50);
}
function otpNext(i,el){
  el.value=el.value.replace(/\D/g,'').slice(0,1);
  if(el.value && i<5) document.getElementById('otp'+(i+1)).focus();
  if(i===5 && el.value) regVerifyOtp();
}
function otpBack(i,e,el){
  if(e.key==='Backspace' && !el.value && i>0) document.getElementById('otp'+(i-1)).focus();
}
function regVerifyOtp(){
  const code=[0,1,2,3,4,5].map(i=>document.getElementById('otp'+i).value).join('');
  if(code===regOtp){ regStep=3; document.getElementById('regBody').innerHTML=regStepHTML(); }
  else document.querySelector('.spb-otp').style.animation='none',document.querySelectorAll('.spb-otp input').forEach(x=>{x.value='';x.style.borderColor='var(--red)'}),document.getElementById('otp0').focus();
}
function regCheck3(){
  const ok=(document.getElementById('rgFirst').value||'').trim() && (document.getElementById('rgLast').value||'').trim() && document.getElementById('rgDob').value;
  document.getElementById('rgBtn3').disabled=!ok;
}
function regFinish(){ regStep=4; document.getElementById('regBody').innerHTML=regStepHTML(); }
function pgForgot(){
  return authShell('login', `
  <div class="spb-rule">Enter your mobile number and we'll send you a reset code.</div>
  <div class="spb-field has-prefix"><span class="spb-prefix">+233</span><input id="fpPhone" inputmode="numeric" placeholder="Mobile Number" oninput="document.getElementById('fpBtn').disabled=(this.value.replace(/\\D/g,'').length<9)"/></div>
  <button id="fpBtn" class="spb-btn" disabled onclick="fpSent()">Send Reset Code</button>
  <div id="fpDone"></div>
  <div class="spb-terms"><a href="#/login">Back to Login</a></div>`);
}
function fpSent(){
  document.getElementById('fpDone').innerHTML=`<div class="spb-demo-code" style="margin:16px 0 0">Reset code sent to your email.</div>`;
}

function pickCountry(el,cur){
  el.parentElement.querySelectorAll('.cpill').forEach(b=>b.classList.remove('on')); el.classList.add('on');
  $('#walletNote').textContent = cur==='GHS' ? 'Your wallet, deposits, withdrawals and stakes will all be in GHS (GH₵).' : 'Your wallet, deposits, withdrawals and stakes will all be in NGN (₦).';
}
function togglePw(id,el){ const i=document.getElementById(id); if(!i) return; const show=i.type==='password'; i.type=show?'text':'password'; if(el){ el.innerHTML=show?EYE_OFF_SVG:EYE_SVG; el.title=show?'Hide password':'Show password'; } }
function pwStrength(v){
  let s=0; if(v.length>=8)s++; if(/[A-Z]/.test(v)&&/[a-z]/.test(v))s++; if(/\d/.test(v))s++; if(/[^A-Za-z0-9]/.test(v))s++;
  const pct=[0,25,50,75,100][s]; const lbl=['Password strength','Weak','Fair','Good','Strong'][s];
  const col=['#eee','var(--red)','orange','var(--green-dark)','var(--green)'][s];
  $('#pwBar').style.width=pct+'%'; $('#pwBar').style.background=col; $('#pwLbl').textContent=lbl;
}
function pgForgot(){
  return `<div class="wrap" style="max-width:440px;padding-top:14px">
  <div class="card auth-card"><div class="field"><label>Email address</label><input id="fpEmail" type="email" placeholder="you@example.com"/></div>
  <button id="fpBtn" class="btn-red" onclick="fpSend()">Send Reset Link</button>
  <div id="fpMsg" style="margin-top:10px;font-size:13px"></div></div></div>`;
}
async function fpSend(){
  const em=(document.getElementById('fpEmail').value||'').trim();
  if(!/\S+@\S+\.\S+/.test(em)){ toast('Enter a valid email address.'); return; }
  const btn=document.getElementById('fpBtn'); btn.disabled=true; btn.textContent='Sending…';
  try{
    await BAPI.call('/api/auth/request-password-reset',{method:'POST',body:{email:em}});
    document.getElementById('fpMsg').innerHTML='<span style="color:#E10600">If that email is registered, a reset link is on its way.</span>';
  }catch(e){ toast(e.message||'Could not send reset link.'); }
  btn.disabled=false; btn.textContent='Send Reset Link';
}

function toggleBal(){ const b=document.getElementById('acctBal'); const h=b.dataset.hid==='1'; b.dataset.hid=h?'0':'1'; b.textContent=h?fmtBal(Number(localStorage.getItem('scorevault_bal')||0)):balSym()+' ••••'; }
function pgAccount(){
  const ic={
    trophy:'<svg viewBox="0 0 24 24"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H4a3 3 0 0 0 3 5M17 5h3a3 3 0 0 1-3 5M12 14v4M8 21h8"/></svg>',
    wallet:'<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M16 13h.01M3 7l2-3h14l2 3"/></svg>',
    user:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6"/></svg>',
    headset:'<svg viewBox="0 0 24 24"><path d="M4 13a8 8 0 0 1 16 0"/><rect x="3" y="13" width="4" height="7" rx="2"/><rect x="17" y="13" width="4" height="7" rx="2"/></svg>',
    heart:'<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z"/></svg>',
    hist:'<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 3"/></svg>',
    moon:'<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>',
    out:'<svg viewBox="0 0 24 24"><path d="M14 4H6v16h8"/><path d="M10 12h11M18 8l3 4-3 4"/></svg>',
    gear:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2z"/></svg>',
    eye:'<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
    ticket:'<svg viewBox="0 0 24 24"><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v2M14 11v2M14 16v2"/></svg>',
    gift:'<svg viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="4"/><path d="M5 12v8h14v-8M12 8v12M12 8S8 8 6 6a2 2 0 0 1 3-2c1 1 3 4 3 4zm0 0s4 0 6-2a2 2 0 0 0-3-2c-1 1-3 4-3 4z"/></svg>',
    dep:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
    wd:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>'
  };
  const quick=[['#/my-bets','ticket','Sports Bet History'],['#/transactions','hist','Transaction Records'],['#/promotions','gift','Gifts & Rewards']];
  const rows=[
    ['#/my-matches','trophy','My Matches',''],
    ['#/wallet','wallet','My Wallet',''],
    ['#/profile','user','My Account','Country & email'],
    ['#/help','headset','Customer Service','Online 24/7'],
    ['#/promotions','heart','Promotions',''],
    ['#/transactions','hist','Transaction History',''],
    ['toast:Demo: appearance settings are disabled in this clone','moon','Appearance','Light'],
    ['toast:Demo: nothing to log out of','out','Log Out',''],
  ];
  const row=r=> r[0].indexOf('toast:')===0
    ? `<div class="arow" onclick="toast('${r[0].slice(6)}')"><span class="aico">${ic[r[1]]}</span><span class="alab${r[2]==='Log Out'?' bold':''}">${r[2]}</span>${r[3]?`<span class="asub">${r[3]}</span>`:''}<span class="arr">›</span></div>`
    : `<a class="arow" href="${r[0]}"><span class="aico">${ic[r[1]]}</span><span class="alab${r[2]==='Log Out'?' bold':''}">${r[2]}</span>${r[3]?`<span class="asub">${r[3]}</span>`:''}<span class="arr">›</span></a>`;
  return `<div class="acct-hero"><div class="wrap" style="max-width:600px">
    <div class="acct-top"><span class="acct-ava">${ic.user}</span>
      <div><div class="acct-name">ScoreVault Member <span>›</span></div><div class="acct-sub">Account · GH Ghana</div></div>
      <button class="acct-gear" onclick="toast('Demo: settings are disabled in this clone')">${ic.gear}</button>
    </div>
    <div class="acct-bal"><span>Total Balance</span><div class="acct-amt"><b id="acctBal" data-hid="0">…</b><button onclick="toggleBal()">${ic.eye}</button></div></div>
    <div class="acct-btns">
      <a href="#/deposit" class="acct-dep">${ic.dep} Deposit</a>
      <a href="#/withdraw" class="acct-wd">${ic.wd} Withdraw</a>
    </div>
    <div class="acct-quick">${quick.map(q=>`<a href="${q[0]}"><span>${ic[q[1]]}</span>${q[2]}</a>`).join('')}</div>
  </div></div>
  <div class="acct-menu"><div class="wrap" style="max-width:600px">${rows.map(row).join('')}</div></div>`;
}
function pgProfile(){
  return `<div class="wrap" style="max-width:560px;padding-top:14px">
  <div class="card"><div class="field"><label>Full name</label><input value="Demo User"/></div>
  <div class="field"><label>Email</label><input value="you@example.com"/></div>
  <div class="field"><label>Phone</label><input value="+233 50 000 0000"/></div>
  <button class="btn-red" onclick="toast('Demo: profile is read-only in this clone')">Save Changes</button></div></div>`;
}
function pgDeposit(){
  if(!requireLogin()) return '';
  const u=BAPI.user||{};
  setTimeout(depBoot,60);
  const mIco='<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>';
  const bolt='<svg viewBox="0 0 24 24"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg>';
  const lock='<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
  const _cc=String(u.country||'').toUpperCase();
  const isNG=_cc==='NG'||_cc.includes('NIGERIA');
  const depDef=isNG?10000:100;
  const depCheckoutCard=isNG?'':`  <div class="card dep-card">
    <div class="dep-methodline">${mIco}<span><b>${isNG?'Card / Bank transfer / USSD':'Mobile Money'}</b><small>${isNG?'via Global Market Pay (Flutterwave)':'via AkwaPay'}</small></span><em>${isNG?'Secure checkout':bolt+'Instant'}</em></div>
    <div class="dep-alab">Amount <span id="depMinLab" style="color:var(--muted);font-weight:400">· Minimum ${isNG?'₦10,000':'GH₵ 50'}</span></div>
    <div class="dep-amtbox"><span>${isNG?'₦':'GH₵'}</span><input id="depAmt" type="number" value="${depDef}" min="${isNG?10000:20}" inputmode="decimal" oninput="depCalc()"/></div>
    <div class="dep-alab" id="depNetLab">Network</div>
    <div class="dep-nets" id="depNets">
      <button class="dep-net on" data-net="MTN" onclick="depNetSel('MTN',this)"><img class="net-logo" src="img/net-mtn.png" alt="MTN"/><b>MTN MoMo</b></button>
      <button class="dep-net" data-net="TELECEL" onclick="depNetSel('TELECEL',this)"><img class="net-logo" src="img/net-telecel.png" alt="Telecel"/><b>Telecel Cash</b></button>
      <button class="dep-net" data-net="AIRTELTIGO" onclick="depNetSel('AIRTELTIGO',this)"><img class="net-logo" src="img/net-airteltigo.png" alt="AirtelTigo"/><b>AirtelTigo</b></button>
    </div>
    <div class="dep-alab" id="depPhoneLab">MoMo number <small>— receives the prompt</small></div>
    <div class="field" id="depPhoneWrap" style="margin-bottom:0"><input id="depPhone" inputmode="numeric" placeholder="05X XXX XXXX" value="${u.phone||''}"/></div>
    <button id="depBtn" class="btn-red dep-go" onclick="depInit()">Deposit</button>
    <div id="depStatus"></div>
  </div>`;
  return `<div class="wrap" style="max-width:600px;padding-top:14px">
  <div class="dep-head"><b>Top up wallet</b><span class="dep-bal-chip">Balance: <b id="depBal">…</b></span></div>
${depCheckoutCard}<div id="depManualNg"></div></div>`;
}
/* ---------- Deposits maintenance mode (v161) — a super admin can pause ALL
   deposits for their branch from the Gateways tab. The deposit page shows
   this card instead of the form (balance still shows above it); the Ghana
   deposit inits also refuse to start server-side (400). */
function depRenderMaintenance(){
  const html='<div style="text-align:center;padding:20px 8px 16px">'
    +'<span style="display:inline-flex;width:52px;height:52px;border-radius:16px;background:#fdf3e3;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:26px;height:26px;fill:#8a5a00"><path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/></svg></span>'
    +'<b style="display:block;font-size:16px;margin-top:12px">Deposits under maintenance</b></div>';
  const card=document.querySelector('.dep-card');
  if(card) card.innerHTML=html;
  else { const ng=document.getElementById('depManualNg'); if(ng) ng.innerHTML='<div class="card dep-card" style="margin-top:12px">'+html+'</div>'; }
}
/* v217: no referral code, no deposit. The user must set a code in Account
   first (one-time). Only blocks when hasReferral is explicitly false — an
   undefined flag (stale user data) fails open. */
function depRenderReferralRequired(){
  const html='<div style="text-align:center;padding:20px 8px 16px">'
    +'<span style="display:inline-flex;width:52px;height:52px;border-radius:16px;background:#161616;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:26px;height:26px;fill:#E10600"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5"/></svg></span>'
    +'<b style="display:block;font-size:16px;margin-top:12px">Referral code required</b>'
    +'<p style="font-size:13.5px;color:#6f7280;margin-top:6px;line-height:1.5">You need a referral code before you can deposit.<br/>Set it once in your Account, then come back here.</p>'
    +'<a href="#/account" style="display:inline-block;margin-top:12px;background:#E10600;color:#fff;border-radius:10px;padding:12px 20px;font-size:14px;font-weight:800;text-decoration:none">Set referral code</a></div>';
  const card=document.querySelector('.dep-card');
  if(card) card.innerHTML=html;
  else { const ng=document.getElementById('depManualNg'); if(ng) ng.innerHTML='<div class="card dep-card" style="margin-top:12px">'+html+'</div>'; }
}
function depBoot(){
  depCalc();
  const _cc=String((BAPI.user||{}).country||'').toUpperCase();
  const _isNG=_cc==='NG'||_cc.includes('NIGERIA');
  if(!window._branchGw) window._branchGw={ghGateway:'CEDILINK',ngGateway:'GMP'};
  BAPI.call('/api/wallet/deposit/gateway').then(g=>{
    const d=g.data||g; if(!d) return;
    if(d.depositsEnabled===false){ depRenderMaintenance(); return; }
    if((BAPI.user||{}).role==='USER' && (BAPI.user||{}).hasReferral===false){ depRenderReferralRequired(); return; }
    window._branchGw={ghGateway:(d.ghGateway||'CEDILINK'),ngGateway:(d.ngGateway||'GMP')};
    if(d.withdrawalGate) window._branchGate=d.withdrawalGate;
    if(d.limits) window._branchLimits=d.limits;
    if(!_isNG){ const ml=document.getElementById('depMinLab'); if(ml) ml.textContent='· Minimum GH₵ '+effDepMin(); const ai=document.getElementById('depAmt'); if(ai) ai.min=effDepMin(); }
    if(_isNG && window._branchGw.ngGateway==='FLUTTERWAVE') depRenderFlutterwaveNg();
    else if(_isNG && d.ngManualBank) depRenderManualNg(d.ngManualBank);
    else if(_isNG){ const box=document.getElementById('depManualNg'); if(box) box.innerHTML='<div class="card dep-card" style="margin-top:12px"><div class="dep-pending"><b>Manual bank deposit is not set up for your branch yet.</b><p>Ask your super admin to set the branch bank details, then this page will show them here.</p></div></div>'; }
    if(!_isNG && d.ghManualMomo) depRenderManualMomoGh(d.ghManualMomo);
    const ml=document.querySelector('.dep-methodline'); if(!ml) return;
    const bEl=ml.querySelector('b'), sEl=ml.querySelector('small');
    if(_isNG){ if(sEl) sEl.textContent=window._branchGw.ngGateway==='MANUAL'?'via manual bank transfer':window._branchGw.ngGateway==='KORAPAY'?'via Korapay':window._branchGw.ngGateway==='FLUTTERWAVE'?'via Flutterwave (v3 + v4)':'via Global Market Pay (Flutterwave)'; }
    else if(window._branchGw.ghGateway==='CEDILINK'){ if(sEl) sEl.textContent='via CediLink'; depRenderCediLinkGh(); }
    else if(window._branchGw.ghGateway==='DUOSEND'){ if(sEl) sEl.textContent='via DuoSend'; depRenderDuoSendGh(); }
    else { if(sEl) sEl.textContent='via AkwaPay'; }
  }).catch(()=>{ const _cc2=String((BAPI.user||{}).country||'').toUpperCase(); if(_cc2==='NG'||_cc2.includes('NIGERIA')){ const box=document.getElementById('depManualNg'); if(box) box.innerHTML='<div class="card dep-card" style="margin-top:12px"><div class="dep-pending"><b>Could not load deposit options.</b><p>Please go back and open the deposit page again.</p></div></div>'; } });
  if(_isNG){ ['depNetLab','depNets','depPhoneLab','depPhoneWrap'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; }); }
  BAPI.call('/api/wallet').then(w=>{ const e=document.getElementById('depBal'); if(e) e.textContent=fmtCur((w.data||w).balance,_isNG?'NGN':'GHS'); }).catch(()=>{});
}
/* ---------- Nigeria manual bank deposit (SA-set details + ImgBB proof) ---------- */
/* Shown ONLY to Nigerian users, ONLY when their branch super admin has set all
   three manual bank details. Checkout gateways (GMP/Korapay) are REMOVED for
   Nigerian users: the manual bank transfer below is the only NG deposit method.
   Proof: the image is uploaded to ImgBB and only the returned link is sent to
   the backend with the submission (POST /api/wallet/bank-deposits). The
   submission sits PENDING in the super-admin Bank deposits queue until an
   SA approves it — nothing is credited on submit. All user messages go to
   the visible #depManualStatus div, never toast (toast is a disabled stub). */
const IMGBB_API_KEY_PLACEHOLDER = 'aa0a8dbbd996d40926f28a24b4fdc55c';
function depRenderManualNg(bank){
  const box=document.getElementById('depManualNg'); if(!box) return;
  if(!bank || !bank.bankName || !bank.accountNumber || !bank.accountName){ box.innerHTML=''; return; }
  window._ngManualBank=bank;
  box.innerHTML='<div class="card dep-card" style="margin-top:12px">'
    +'<div class="dep-methodline"><span><b>Manual bank transfer</b><small>Transfer to your branch account, then submit proof below</small></span></div>'
    +'<div style="font-size:13.5px;line-height:1.7;margin:8px 0 12px">Bank: <b>'+esc(bank.bankName)+'</b><br/>Account number: <b>'+esc(bank.accountNumber)+'</b><br/>Account name: <b>'+esc(bank.accountName)+'</b></div>'
    +'<div class="dep-alab">Amount <span style="color:var(--muted);font-weight:400">· Minimum ₦10,000</span></div>'
    +'<div class="dep-amtbox"><span>₦</span><input id="depManAmt" type="number" value="'+((window._branchLimits&&window._branchLimits.ngMinDeposit)||10000)+'" min="'+((window._branchLimits&&window._branchLimits.ngMinDeposit)||10000)+'" inputmode="decimal"/></div>'
    +'<div class="field" style="margin:10px 0 0"><label>Transfer reference</label><input id="depManRef" placeholder="e.g. 1234567890"/></div>'
    +'<div class="field" style="margin:10px 0 0"><label>Sender account name</label><input id="depManSender" placeholder="Name on the sending account"/></div>'
    +'<div class="field" style="margin:10px 0 0"><label>Proof of transfer (photo/screenshot)</label><input id="depManProof" type="file" accept="image/*"/></div>'
    +'<button id="depManBtn" class="btn-red dep-go" onclick="depSubmitManualNg()">Submit manual deposit</button>'
    +'<div id="depManualStatus"></div></div>';
}
/* ---------- Nigeria Flutterwave deposit (v3 + v4 combined) ---------- */
/* Shown ONLY to Nigerian users, ONLY when their branch super admin has set
   the Nigeria gateway to FLUTTERWAVE. Uses the platform Flutterwave account
   (v3 secret key + v4 client id/secret, env-configured on Railway).
   Methods, v3 + v4 combined: bank transfer (v4), USSD (v4), card (v3 hosted),
   Opay (v4). Settlement is webhook-driven for every method; the frontend polls
   the wallet balance to spot the credit. All user messages go to #depFwStatus,
   never toast (toast is a disabled stub). */
function depRenderFlutterwaveNg(){
  const box=document.getElementById('depManualNg'); if(!box) return;
  const m=effDepMin();
  box.innerHTML='<div class="card dep-card" style="margin-top:12px">'
    +'<div class="dep-methodline"><span><b>Flutterwave</b><small>Bank transfer, USSD, card & Opay — v3 + v4</small></span></div>'
    +'<div class="dep-alab">Amount <span style="color:var(--muted);font-weight:400">· Minimum ₦'+m.toLocaleString('en-US')+'</span></div>'
    +'<div class="dep-amtbox"><span>₦</span><input id="depFwAmt" type="number" value="'+m+'" min="'+m+'" inputmode="decimal"/></div>'
    +'<div class="dep-alab">Pay with</div>'
    +'<div class="dep-nets" id="depFwMethods">'
    +'<button class="dep-net on" data-m="bank" onclick="depFwPick(\'bank\',this)"><b>Bank transfer</b></button>'
    +'<button class="dep-net" data-m="ussd" onclick="depFwPick(\'ussd\',this)"><b>USSD</b></button>'
    +'<button class="dep-net" data-m="card" onclick="depFwPick(\'card\',this)"><b>Card</b></button>'
    +'<button class="dep-net" data-m="opay" onclick="depFwPick(\'opay\',this)"><b>Opay</b></button>'
    +'</div>'
    +'<div id="depFwBankWrap" style="display:none;margin-top:10px"><div class="dep-alab">Your bank (USSD)</div><div class="field" style="margin-bottom:0"><select id="depFwBank"><option value="">Loading banks…</option></select></div></div>'
    +'<button id="depFwBtn" class="btn-red dep-go" onclick="depFwGo()">Continue</button>'
    +'<div id="depFwStatus"></div>'
    +'</div>';
  window._depFwMethod='bank';
}
function depFwPick(m,el){
  window._depFwMethod=m;
  document.querySelectorAll('#depFwMethods .dep-net').forEach(c=>c.classList.remove('on'));
  if(el) el.classList.add('on');
  const bw=document.getElementById('depFwBankWrap');
  if(bw) bw.style.display=(m==='ussd')?'':'none';
  if(m==='ussd') depFwLoadBanks();
}
async function depFwLoadBanks(){
  const sel=document.getElementById('depFwBank'); if(!sel) return;
  if(sel.options.length>1 && sel.options[0].value!=='') return;
  try{
    const r=await BAPI.call('/api/wallet/deposit/flutterwave/v4/ng-ussd/banks');
    const d=r.data||r; const arr=Array.isArray(d)?d:(Array.isArray(d.data)?d.data:[]);
    if(!arr.length) throw new Error('No banks returned.');
    sel.innerHTML='<option value="">Select your bank</option>'+arr.map(b=>'<option value="'+esc(String(b.code||b.id||''))+'">'+esc(String(b.name||b.code||''))+'</option>').join('');
  }catch(e){
    sel.innerHTML='<option value="">Could not load banks — try again</option>';
  }
}
async function depFwGo(){
  const amt=parseFloat(document.getElementById('depFwAmt')?.value)||0;
  const st=document.getElementById('depFwStatus'); const btn=document.getElementById('depFwBtn');
  const m=effDepMin();
  if(amt<m){ if(st) st.innerHTML='<div class="dep-pending"><b>Minimum deposit is ₦'+m.toLocaleString('en-US')+'.</b><p>Please enter ₦'+m.toLocaleString('en-US')+' or more.</p></div>'; return; }
  const method=window._depFwMethod||'bank';
  if(btn){ btn.disabled=true; btn.textContent='Starting…'; }
  if(st) st.innerHTML='<div class="dep-pending"><b>Starting payment…</b></div>';
  try{
    let before=0; try{ const w=await BAPI.call('/api/wallet'); before=parseFloat((w.data||w).balance)||0; }catch(e){}
    window._depFwBefore=before;
    if(method==='bank'){
      const r=await BAPI.call('/api/wallet/deposit/flutterwave/v4/ng-bank/init/bank-transfer',{method:'POST',body:{amount:amt}});
      const d=r.data||r;
      if(!d.accountNumber) throw new Error('No transfer account returned. Please try again.');
      if(st) st.innerHTML='<div style="margin-top:14px;padding-top:14px;border-top:1px solid #e8e8ec;text-align:left">'
        +'<div style="font-size:15px;font-weight:800;margin-bottom:4px">Transfer '+fmtCur(d.amount||amt,'NGN')+'</div>'
        +'<div style="font-size:12.5px;color:var(--muted);margin-bottom:12px">to this Flutterwave account — send the exact amount</div>'
        +'<div style="background:#f7f8f7;border:1px solid #e8e8ec;border-radius:12px;padding:12px 14px">'
        +'<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0"><span style="color:var(--muted);font-size:13px">Bank</span><b style="font-size:13.5px">'+esc(d.bankName||'')+'</b></div>'
        +'<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #ececec"><span style="color:var(--muted);font-size:13px">Account number</span><span style="display:flex;gap:8px;align-items:center"><b id="depFwAccNo" style="font-size:17px;letter-spacing:1px">'+esc(d.accountNumber)+'</b><button onclick="depFwCopyAcc(this)" style="font-size:12px;font-weight:700;padding:6px 12px;border-radius:8px;border:1px solid var(--line);background:#fff">Copy</button></span></div>'
        +'<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-top:1px solid #ececec"><span style="color:var(--muted);font-size:13px">Amount</span><b style="font-size:13.5px">'+fmtCur(d.amount||amt,'NGN')+'</b></div>'
        +(d.expiresAt?'<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-top:1px solid #ececec"><span style="color:var(--muted);font-size:13px">Expires</span><b style="font-size:13.5px">'+esc(fmtFwExp(d.expiresAt))+'</b></div>':'')
        +'</div>'
        +'<p style="font-size:12.5px;color:var(--muted);margin:12px 0 4px">'+esc(d.note||'Transfer the exact amount shown')+'. Your wallet credits automatically once Flutterwave confirms it.</p>'
        +'<p style="font-size:12px;color:var(--muted)">Reference: '+esc(d.reference||'')+'</p></div>';
      depFwPollBal();
    } else if(method==='ussd'){
      const bankCode=document.getElementById('depFwBank')?.value||'';
      if(!bankCode) throw new Error('Select your bank first.');
      const r=await BAPI.call('/api/wallet/deposit/flutterwave/v4/ng-ussd/init',{method:'POST',body:{amount:amt,bankCode}});
      const d=r.data||r;
      if(st) st.innerHTML='<div class="dep-ok"><b>Complete the USSD payment</b><p style="font-size:13.5px;line-height:1.7;margin:8px 0">'+esc(d.note||'Dial your bank\'s USSD code to complete payment')+'</p><p style="font-size:12.5px">Reference: <b>'+esc(d.reference||'')+'</b></p><p style="font-size:12.5px;color:var(--muted)">Your wallet credits automatically once the payment completes.</p></div>';
      depFwPollBal();
    } else if(method==='card'){
      const r=await BAPI.call('/api/wallet/deposit/flutterwave/ng-hosted/init',{method:'POST',body:{amount:amt,method:'card'}});
      const d=r.data||r; const url=d.redirectUrl||d.link;
      if(!url) throw new Error('No checkout link returned. Please try again.');
      if(st) st.innerHTML='<div class="dep-pending"><b>Almost there</b><p>Complete your <b>'+fmtCur(amt,'NGN')+'</b> card payment on the secure Flutterwave page:</p><a class="btn-red" style="text-align:center;display:block" href="'+esc(url)+'" target="_blank" rel="noopener">Open Secure Checkout</a><p style="font-size:12.5px;color:var(--muted);margin-top:10px">Your wallet credits automatically once the payment completes. Reference: <b>'+esc(d.reference||'')+'</b></p></div>';
      try{ window.open(url,'_blank','noopener'); }catch(e){}
      depFwPollBal();
    } else if(method==='opay'){
      const r=await BAPI.call('/api/wallet/deposit/flutterwave/v4/ng-opay/init',{method:'POST',body:{amount:amt}});
      const d=r.data||r; const url=d.redirectUrl||d.redirect_url;
      if(!url) throw new Error('No Opay link returned. Please try again.');
      if(st) st.innerHTML='<div class="dep-pending"><b>Almost there</b><p>Complete your <b>'+fmtCur(amt,'NGN')+'</b> Opay payment:</p><a class="btn-red" style="text-align:center;display:block" href="'+esc(url)+'" target="_blank" rel="noopener">Open Opay Checkout</a><p style="font-size:12.5px;color:var(--muted);margin-top:10px">Your wallet credits automatically once the payment completes. Reference: <b>'+esc(d.reference||'')+'</b></p></div>';
      try{ window.open(url,'_blank','noopener'); }catch(e){}
      depFwPollBal();
    }
  }catch(e){
    if(st) st.innerHTML='<div class="dep-pending"><b>Payment failed to start.</b><p>'+esc(e.message||'Please try again.')+'</p></div>';
  }finally{
    if(btn){ btn.disabled=false; btn.textContent='Continue'; }
  }
}
function fmtFwExp(v){
  try{ const d=new Date(v); if(isNaN(d.getTime())) return String(v);
    return d.toLocaleString('en-GB',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  }catch(e){ return String(v); }
}
function depFwCopyAcc(btn){
  const el=document.getElementById('depFwAccNo'); if(!el) return;
  const txt=el.textContent||'';
  const done=()=>{ if(btn){ const t=btn.textContent; btn.textContent='Copied!'; setTimeout(()=>btn.textContent=t,1200); } };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(txt).then(done).catch(()=>done()); }
    else done();
  }catch(e){ done(); }
}
function depFwPollBal(){
  const before=window._depFwBefore||0; const st=document.getElementById('depFwStatus');
  let n=0; clearInterval(window._depFwTimer);
  window._depFwTimer=setInterval(async()=>{
    n++;
    try{
      const w=await BAPI.call('/api/wallet'); const bal=parseFloat((w.data||w).balance)||0;
      if(bal>before){
        clearInterval(window._depFwTimer);
        if(st) st.innerHTML='<div class="dep-ok"><b>Deposit successful</b><p>'+fmtCur(bal-before,'NGN')+' added to your wallet.</p><a href="#/wallet" class="btn-red" style="text-align:center;display:block">Back to Wallet</a></div>';
        const db=document.getElementById('depBal'); if(db) db.textContent=fmtCur(bal,'NGN');
        return;
      }
    }catch(e){}
    if(n>=22){ clearInterval(window._depFwTimer); }
  },8000);
}

async function depUploadProofImgBB(file){
  if(!IMGBB_API_KEY_PLACEHOLDER || IMGBB_API_KEY_PLACEHOLDER==='IMGBB_API_KEY_PLACEHOLDER'){
    throw new Error('Proof upload is not set up yet — no ImgBB key is configured. Ask your super admin to set it up, then try again.');
  }
  const fd=new FormData(); fd.append('image',file);
  const r=await fetch('https://api.imgbb.com/1/upload?key='+encodeURIComponent(IMGBB_API_KEY_PLACEHOLDER),{method:'POST',body:fd});
  const j=await r.json().catch(()=>null);
  const url=j && j.data && j.data.url;
  if(!url) throw new Error('Proof upload failed. Please try a smaller photo and submit again.');
  return url;
}
async function depUploadProof(file){
  /* v214: proof uploads go to Cloudinary when the site owner has set it
     (cloud name + unsigned upload preset, from GET /api/public/cloudinary);
     until then they fall back to ImgBB so nothing breaks. Cached for the
     session; cleared when the owner saves or removes Cloudinary. */
  try{
    if(!window._cloudinaryCfg){
      const r=await BAPI.call('/api/public/cloudinary');
      window._cloudinaryCfg=(r.data??r);
    }
  }catch(e){ window._cloudinaryCfg=null; }
  const cfg=window._cloudinaryCfg;
  if(cfg && cfg.configured && cfg.cloudName && cfg.uploadPreset){
    const fd=new FormData(); fd.append('file',file); fd.append('upload_preset',cfg.uploadPreset);
    const r=await fetch('https://api.cloudinary.com/v1_1/'+encodeURIComponent(cfg.cloudName)+'/image/upload',{method:'POST',body:fd});
    const j=await r.json().catch(()=>null);
    const url=j && j.secure_url;
    if(!url) throw new Error('Proof upload failed. Please try a smaller photo and submit again.');
    return url;
  }
  return depUploadProofImgBB(file);
}
async function depSubmitManualNg(){
  await loadBranchLimits();
  const st=document.getElementById('depManualStatus'); if(!st) return;
  const amt=parseFloat(document.getElementById('depManAmt')?.value)||0;
  const ref=(document.getElementById('depManRef')?.value||'').trim();
  const sender=(document.getElementById('depManSender')?.value||'').trim();
  const file=document.getElementById('depManProof')?.files?.[0];
  const _m=effDepMin(); if(amt<_m){ st.innerHTML='<div class="dep-pending"><b>Minimum manual deposit is ₦'+_m.toLocaleString('en-US')+'.</b></div>'; return; }
  if(!ref){ st.innerHTML='<div class="dep-pending"><b>Enter the transfer reference from your bank app.</b></div>'; return; }
  if(!file){ st.innerHTML='<div class="dep-pending"><b>Attach a photo or screenshot of the transfer.</b></div>'; return; }
  const btn=document.getElementById('depManBtn'); if(btn){ btn.disabled=true; btn.textContent='Uploading proof…'; }
  try{
    st.innerHTML='<div class="dep-pending"><b>Uploading your proof…</b><p>Please wait, do not close this page.</p></div>';
    const proofUrl=await depUploadProof(file);
    if(btn) btn.textContent='Submitting…';
    const r=await BAPI.call('/api/wallet/bank-deposits',{method:'POST',body:{transferReference:ref,ngnAmountSent:amt,expectedNgnCredit:amt,senderAccountName:sender||undefined,screenshotUrl:proofUrl,userNote:'Manual NG bank deposit'}});
    if(!r || (r.error && !r.data)) throw new Error((r && r.error) || 'Submission failed.');
    st.innerHTML='<div class="dep-ok"><b>Manual deposit submitted.</b><p>Your proof was sent. It will be credited only after your super admin approves it in the Bank deposits queue.</p></div>';
    const f=document.getElementById('depManProof'); if(f) f.value='';
  }catch(e){
    st.innerHTML='<div class="dep-pending"><b>Could not submit.</b><p>'+esc(e.message||'Please try again.')+'</p></div>';
  }finally{ if(btn){ btn.disabled=false; btn.textContent='Submit manual deposit'; } }
}
/* ---------- Ghana manual MoMo deposit (v179, HolyStar-style) ---------- */
/* Shown ONLY to Ghanaian users, ONLY when their branch super admin has set
   all three manual MoMo details (merchant ID, merchant name, account name).
   It is an EXTRA option next to the gateway checkout — the gateway card
   above stays as it is. Player pays via *170# MoMoPay & Pay Bill to the
   branch merchant ID, then submits the 11-digit Transaction ID + receipt
   photo (ImgBB, same as the NG manual bank proof). The submission sits
   PENDING in the super-admin Manual MoMo queue until an SA approves it —
   nothing is credited on submit. All user messages go to #depMomoStatus,
   never toast (toast is a disabled stub). */
function depRenderManualMomoGh(momo){
  const box=document.getElementById('depManualNg'); if(!box) return;
  if(!momo || !momo.merchantId || !momo.merchantName || !momo.accountName){ box.innerHTML=''; return; }
  window._ghManualMomo=momo;
  const _m=Math.max(100,effDepMin());
  box.innerHTML='<div class="card dep-card" style="margin-top:12px">'
    +'<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">'
    +'<span style="flex:none;width:44px;height:44px;border-radius:13px;background:#161616;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:22px;height:22px;fill:#E10600"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg></span>'
    +'<div style="flex:1;min-width:0"><b style="font-size:16px">Manual MoMo</b><div style="font-size:12.5px;color:var(--muted);margin-top:1px">Pay via *170# MoMoPay, then submit your proof below</div></div>'
    +'<span style="flex:none;background:#161616;color:#E10600;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">MTN</span></div>'
    +'<div style="background:var(--tile);border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:12px">'
    +'<div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><span style="color:var(--muted);font-size:12px">Merchant ID</span><span style="display:flex;gap:8px;align-items:center"><b id="depMomoMerchantId" style="font-size:19px;letter-spacing:1px">'+esc(momo.merchantId)+'</b><button onclick="depMomoCopyId(this)" style="font-size:12px;font-weight:700;padding:6px 12px;border-radius:8px;border:1px solid var(--line);background:var(--card)">Copy</button></span></div>'
    +'<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding-top:8px;margin-top:8px;border-top:1px solid var(--line)"><span style="color:var(--muted);font-size:12px">Merchant name</span><span style="display:flex;gap:6px;align-items:center"><b style="font-size:14px">'+esc(momo.merchantName)+'</b><span style="background:#161616;color:#E10600;font-size:10px;font-weight:800;padding:3px 8px;border-radius:999px">VERIFIED</span></span></div>'
    +'<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding-top:8px;margin-top:8px;border-top:1px solid var(--line)"><span style="color:var(--muted);font-size:12px">Account name</span><b style="font-size:14px">'+esc(momo.accountName)+'</b></div></div>'
    +'<div style="margin-bottom:12px">'
    +'<div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:8px"><span style="flex:none;width:22px;height:22px;border-radius:50%;background:#E10600;color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center">1</span><span style="font-size:13.5px;line-height:1.5">Dial <b>*170#</b> and select <b>MoMoPay &amp; Pay Bill</b></span></div>'
    +'<div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:8px"><span style="flex:none;width:22px;height:22px;border-radius:50%;background:#E10600;color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center">2</span><span style="font-size:13.5px;line-height:1.5">Choose MoMoPay and enter Merchant ID <b>'+esc(momo.merchantId)+'</b></span></div>'
    +'<div style="display:flex;gap:10px;align-items:flex-start"><span style="flex:none;width:22px;height:22px;border-radius:50%;background:#E10600;color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center">3</span><span style="font-size:13.5px;line-height:1.5">Enter the amount, confirm with your MoMo PIN, then enter the Transaction ID and attach your receipt below</span></div></div>'
    +'<div class="dep-alab">Amount <span style="color:var(--muted);font-weight:400">· Minimum GH₵ '+_m+'</span></div>'
    +'<div class="dep-amtbox"><span>GH₵</span><input id="depMomoAmt" type="number" value="'+_m+'" min="'+_m+'" inputmode="decimal"/></div>'
    +'<div class="field" style="margin:10px 0 0"><label>Transaction ID (11 numbers)</label><input id="depMomoTx" inputmode="numeric" placeholder="e.g. 12345678901"/></div>'
    +'<div class="field" style="margin:10px 0 0"><label>Sender MoMo name</label><input id="depMomoSender" placeholder="Name on the sending MoMo account"/></div>'
    +'<div class="field" style="margin:10px 0 0"><label>Payment receipt (photo/screenshot)</label><input id="depMomoProof" type="file" accept="image/*" style="display:none" onchange="depMomoProofPicked(this)"/><label for="depMomoProof" style="display:flex;align-items:center;gap:10px;padding:12px;border:1.5px dashed var(--line);border-radius:12px;cursor:pointer"><svg viewBox="0 0 24 24" style="width:20px;height:20px;fill:var(--muted);flex:none"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg><span style="flex:1;min-width:0"><b id="depMomoProofName" style="font-size:13.5px;display:block">Tap to attach your receipt</b><span style="font-size:12px;color:var(--muted)">Photo or screenshot of the MoMo payment</span></span></label></div>'
    +'<button id="depMomoBtn" class="btn-red dep-go" onclick="depSubmitManualMomoGh()">Submit manual deposit</button>'
    +'<div style="font-size:12px;color:var(--muted);text-align:center;margin-top:8px">Credited after your super admin approves it.</div>'
    +'<div id="depMomoStatus"></div></div>';
}
function depMomoCopyId(btn){
  const el=document.getElementById('depMomoMerchantId'); if(!el) return;
  const txt=el.textContent||'';
  const done=()=>{ if(btn){ const t=btn.textContent; btn.textContent='Copied!'; setTimeout(()=>btn.textContent=t,1200); } };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(txt).then(done).catch(()=>done()); }
    else done();
  }catch(e){ done(); }
}
function depMomoProofPicked(input){
  const n=document.getElementById('depMomoProofName');
  if(n) n.textContent=(input.files&&input.files[0])?input.files[0].name:'Tap to attach your receipt';
}
async function depSubmitManualMomoGh(){
  await loadBranchLimits();
  const st=document.getElementById('depMomoStatus'); if(!st) return;
  const amt=parseFloat(document.getElementById('depMomoAmt')?.value)||0;
  const tx=(document.getElementById('depMomoTx')?.value||'').trim();
  const sender=(document.getElementById('depMomoSender')?.value||'').trim();
  const file=document.getElementById('depMomoProof')?.files?.[0];
  const _m=Math.max(100,effDepMin()); if(amt<_m){ st.innerHTML='<div class="dep-pending"><b>Minimum manual MoMo deposit is GH₵ '+_m+'.</b></div>'; return; }
  if(!/^\d{11}$/.test(tx)){ st.innerHTML='<div class="dep-pending"><b>Transaction ID must be 11 numbers.</b></div>'; return; }
  if(!file){ st.innerHTML='<div class="dep-pending"><b>Attach a photo or screenshot of the payment receipt.</b></div>'; return; }
  const btn=document.getElementById('depMomoBtn'); if(btn){ btn.disabled=true; btn.textContent='Uploading proof…'; }
  try{
    st.innerHTML='<div class="dep-pending"><b>Uploading your proof…</b><p>Please wait, do not close this page.</p></div>';
    const proofUrl=await depUploadProof(file);
    if(btn) btn.textContent='Submitting…';
    const r=await BAPI.call('/api/wallet/momo-deposits',{method:'POST',body:{transactionId:tx,ghsAmountSent:amt,expectedGhsCredit:amt,senderName:sender||undefined,screenshotUrl:proofUrl,userNote:'Manual GH MoMo deposit'}});
    if(!r || (r.error && !r.data)) throw new Error((r && r.error) || 'Submission failed.');
    st.innerHTML='<div class="dep-ok"><b>Manual deposit submitted.</b><p>Your proof was sent. It will be credited only after your super admin approves it in the Manual MoMo queue.</p></div>';
    const f=document.getElementById('depMomoProof'); if(f) f.value=''; const pn=document.getElementById('depMomoProofName'); if(pn) pn.textContent='Tap to attach your receipt';
  }catch(e){
    st.innerHTML='<div class="dep-pending"><b>Could not submit.</b><p>'+esc(e.message||'Please try again.')+'</p></div>';
  }finally{ if(btn){ btn.disabled=false; btn.textContent='Submit manual deposit'; } }
}
function depCalc(){
  const b=document.getElementById('depBtn'); if(b) b.textContent='Deposit';
}
function depNetSel(net,el){
  DEP_NET=net;
  document.querySelectorAll('#depNets .dep-net').forEach(c=>c.classList.remove('on'));
  if(el) el.classList.add('on');
}
async function depInitKorapay(){
  await loadBranchLimits();
  const amt=parseFloat(document.getElementById('depAmt').value)||0;
  const btn=document.getElementById('depBtn'), st=document.getElementById('depStatus');
  const _m=effDepMin(); if(amt<_m){ if(st) st.innerHTML='<div class="dep-pending"><b>Minimum deposit is ₦'+_m.toLocaleString('en-US')+'.</b><p>Please enter ₦'+_m.toLocaleString('en-US')+' or more.</p></div>'; return; }
  const u=BAPI.user||{};
  btn.disabled=true; btn.textContent='Opening checkout…';
  try{
    const r=await BAPI.call('/api/wallet/deposit/korapay/checkout/init',{method:'POST',body:{amount:amt,email:u.email||'',method:'checkout'}});
    const d=r.data||r; const ref=d.reference, url=d.checkoutUrl||d.checkout_url;
    if(!ref||!url) throw new Error('No checkout returned. Please try again.');
    st.innerHTML=`<div class="dep-pending"><b>Almost there</b><p>Complete your <b>${fmtCur(amt,'NGN')}</b> payment on the secure checkout page:</p><a class="btn-red" style="text-align:center;display:block" href="${url}" target="_blank" rel="noopener">Open Secure Checkout</a><div style="font-size:12px;color:var(--muted);margin-top:10px">Waiting for payment…</div></div>`;
    try{ window.open(url,'_blank','noopener'); }catch(e){}
    depPollKorapay(ref,0,amt);
  }catch(e){
    if(st) st.innerHTML='<div class="dep-pending"><b>Payment failed to start.</b><p>'+esc(e.message||'Please try again.')+'</p></div>';
    btn.disabled=false; btn.textContent='Deposit';
  }
}
async function depPollKorapay(ref,n,amt){
  const st=document.getElementById('depStatus'); if(!st) return;
  if(n>40){ st.innerHTML=`<div class="dep-pending"><b>Timed out waiting.</b><p>If you completed the payment, it will reflect in your wallet shortly.</p><a href="#/wallet" class="btn-red" style="text-align:center;display:block">Go to Wallet</a></div>`; return; }
  await new Promise(r=>setTimeout(r,3000));
  if(!document.getElementById('depStatus')) return;
  try{
    const r=await BAPI.call('/api/wallet/deposit/korapay/checkout/verify',{method:'POST',body:{reference:ref}});
    const d=r.data||r; const s=String(d.status||'').toLowerCase();
    if(d.credited===true||s==='success'){
      refreshBalance();
      st.innerHTML=`<div class="dep-ok"><div style="width:56px;height:56px;border-radius:50%;background:#F2C230;color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto 12px"><i class="msr" style="font-size:28px">&#xE5CA;</i></div><h3 style="margin:0 0 6px">Deposit successful</h3><p style="color:var(--muted);font-size:13.5px;margin:0 0 16px">${fmtCur(amt,'NGN')} added to your wallet.</p><a href="#/wallet" class="btn-red" style="text-align:center;display:block">Back to Wallet</a></div>`;
      return;
    }
    if(s==='failed'||s==='declined'||s==='decline'||s==='cancelled'||s==='canceled'){
      st.innerHTML=`<div class="dep-pending"><b>Payment failed or was cancelled.</b><p>No money left your account.</p><button class="btn-red" onclick="depInit()">Try Again</button></div>`;
      return;
    }
  }catch(e){}
  depPollKorapay(ref,n+1,amt);
}
async function depInitNG(){
  await loadBranchLimits();
  const box=document.getElementById('depManualNg'); if(box) box.innerHTML='<div class="card dep-card" style="margin-top:12px"><div class="dep-pending"><b>Checkout deposits are closed for Nigeria.</b><p>Use the manual bank transfer below.</p></div></div>'; return;
  const amt=parseFloat(document.getElementById('depAmt').value)||0;
  const btn=document.getElementById('depBtn'), st=document.getElementById('depStatus');
  const _m=effDepMin(); if(amt<_m){ if(st) st.innerHTML='<div class="dep-pending"><b>Minimum deposit is ₦'+_m.toLocaleString('en-US')+'.</b><p>Please enter ₦'+_m.toLocaleString('en-US')+' or more.</p></div>'; return; }
  const u=BAPI.user||{};
  const name=((u.firstName||'')+' '+(u.lastName||'')).trim()||u.email||'ScoreVault User';
  btn.disabled=true; btn.textContent='Opening checkout…';
  try{
    const r=await BAPI.call('/api/wallet/deposit/gmp/ng/init',{method:'POST',body:{amount:amt,customerName:name}});
    const d=r.data||r; const txRef=d.txRef, url=d.checkoutUrl||d.checkout_url;
    if(!txRef||!url) throw new Error('No checkout returned. Please try again.');
    st.innerHTML=`<div class="dep-pending"><b>Almost there</b><p>Complete your <b>${fmtCur(amt,'NGN')}</b> payment on the secure checkout page (card, bank transfer or USSD):</p><a class="btn-red" style="text-align:center;display:block" href="${url}" target="_blank" rel="noopener">Open Secure Checkout</a><div style="font-size:12px;color:var(--muted);margin-top:10px">Waiting for payment…</div></div>`;
    try{ window.open(url,'_blank','noopener'); }catch(e){}
    depPollNG(txRef,0,amt);
  }catch(e){
    if(st) st.innerHTML='<div class="dep-pending"><b>Payment failed to start.</b><p>'+esc(e.message||'Please try again.')+'</p></div>';
    btn.disabled=false; btn.textContent='Deposit';
  }
}
async function depPollNG(txRef,n,amt){
  const st=document.getElementById('depStatus'); if(!st) return;
  if(n>40){ st.innerHTML=`<div class="dep-pending"><b>Timed out waiting.</b><p>If you completed the payment, it will reflect in your wallet shortly.</p><a href="#/wallet" class="btn-red" style="text-align:center;display:block">Go to Wallet</a></div>`; return; }
  await new Promise(r=>setTimeout(r,3000));
  if(!document.getElementById('depStatus')) return;
  try{
    const r=await BAPI.call('/api/wallet/deposit/gmp/ng/verify?txRef='+encodeURIComponent(txRef));
    const d=r.data||r; const s=String(d.status||'').toLowerCase();
    if(d.settled===true||s==='success'||s==='successful'){
      refreshBalance();
      st.innerHTML=`<div class="dep-ok"><div style="width:56px;height:56px;border-radius:50%;background:#F2C230;color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto 12px"><i class="msr" style="font-size:28px">&#xE5CA;</i></div><h3 style="margin:0 0 6px">Deposit successful</h3><p style="color:var(--muted);font-size:13.5px;margin:0 0 16px">${fmtCur(amt,'NGN')} added to your wallet.</p><a href="#/wallet" class="btn-red" style="text-align:center;display:block">Back to Wallet</a></div>`;
      return;
    }
    if(s==='failed'||s==='declined'||s==='decline'||s==='cancelled'||s==='canceled'){
      st.innerHTML=`<div class="dep-pending"><b>Payment failed or was cancelled.</b><p>No money left your account.</p><button class="btn-red" onclick="depInit()">Try Again</button></div>`;
      return;
    }
  }catch(e){}
  depPollNG(txRef,n+1,amt);
}
/* ---------- slip FAB helper ----------
   The deposit polls hide the slip FAB while a payment is waiting. */
function apFab(show){ const f=document.getElementById('slipFab'); if(f) f.style.display=show?'':'none'; }

/* Confirmation lock — while a payment is pending the user
   stays on the confirmation screen (no nav, no dismiss); on success the
   lock shows the result and the page exits to the wallet automatically. */
function zpLockShow(html){
  zpLog('lock: SHOW confirmation screen locked');
  let o=document.getElementById('zpLock');
  if(!o){ o=document.createElement('div'); o.id='zpLock'; o.style.cssText='position:fixed;inset:0;z-index:10000;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:20px;'; document.body.appendChild(o); }
  o.innerHTML='<div style="width:100%;max-width:340px;text-align:center">'+html+'</div>';
}
function zpLockHide(){ zpLog('lock: HIDE confirmation screen released'); const o=document.getElementById('zpLock'); if(o) o.remove(); }
/* ---------- Ghana CediLink deposit (v215) ----------
   CediLink direct MoMo prompt: the backend sends the
   prompt during init and the page polls our own status endpoint.
     1. POST /api/wallet/deposit/cedilink/init {amount, phone} -> our
        backend creates a CediLink payment intent + sends the MoMo prompt,
        returns {reference, intentId, status, accountName, total, fee}.
        Fee = 2% on top of the amount; the wallet is credited the FULL
        requested amount.
     2. GET /api/wallet/deposit/cedilink/status?ref=...&intentId=... ->
        {credited, status: success|failed|pending} — polled every 0.25s
        for up to 5 min. */
function cdLog(){ try{ console.log.apply(console, ['[CediLink]'].concat([].slice.call(arguments))); }catch(e){} }
function depRenderCediLinkGh(){
  cdLog('form: CediLink deposit form rendered, gateway=CediLink, min='+effDepMin());
  ['depNetLab','depNets'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display='none'; });
  const ml=document.querySelector('.dep-methodline small'); if(ml) ml.textContent='via CediLink';
  const pl=document.getElementById('depPhoneLab'); if(pl) pl.innerHTML='MoMo number <small>— approval goes straight to this number</small>';
  const btn=document.getElementById('depBtn'); if(btn){ btn.textContent='Deposit'; btn.setAttribute('onclick','depInitCediLink()'); }
}
async function depInitCediLink(confirmed){
  const amt=Number(document.getElementById('depAmt')?.value||0);
  let phone=(document.getElementById('depPhone')?.value||'').trim().replace(/\D/g,'');
  if(phone.startsWith('233')&&phone.length===12) phone='0'+phone.slice(3);
  const st=document.getElementById('depStatus');
  const btn=document.getElementById('depBtn');
  const min=effDepMin();
  if(!(amt>0)||amt<min){ cdLog('init: STOPPED amount '+amt+' below minimum '+min); if(st) st.innerHTML='<div class="dep-pending"><b>Enter an amount of at least GH\u20b5 '+min+'.</b></div>'; return; }
  if(phone.length!==10){ cdLog('init: STOPPED phone not 10 digits, digits='+phone.length+' phone='+zpMask(phone)); if(st) st.innerHTML='<div class="dep-pending"><b>Enter your MoMo number.</b><p>The approval goes straight to this number.</p></div>'; return; }
  /* Pre-payment confirm (mirrors the AkwaPay confirm): CediLink charges
     2% on top, so show amount + fee + total before any prompt is sent. */
  if(!confirmed){
    const fee=Math.round(amt*0.02*100)/100, total=Math.round((amt+fee)*100)/100;
    cdLog('init: confirm amount='+amt+' fee='+fee+' total='+total+' phone='+zpMask(phone));
    if(st) st.innerHTML='<div class="dep-pending"><b>You\'re paying '+fmtGHS(total)+'.</b><p>'+fmtGHS(amt)+' deposit + '+fmtGHS(fee)+' CediLink fee (2%). The MoMo prompt goes to '+esc(phone)+'.</p><button class="btn-red" style="margin-top:8px" onclick="depInitCediLink(true)">Confirm &amp; send prompt</button></div>';
    return;
  }
  if(btn){ btn.disabled=true; btn.textContent='Starting payment…'; }
  if(st){ st.innerHTML=zpSendingHTML(amt); }
  cdLog('init: START gateway=CediLink amount='+amt+' phone='+zpMask(phone)+' min='+min);
  cdLog('init: POST /api/wallet/deposit/cedilink/init body=', {amount:amt, phone:zpMask(phone)});
  try{
    const r=await BAPI.call('/api/wallet/deposit/cedilink/init',{method:'POST',body:{amount:amt,phone}});
    const d=r.data||r;
    const ref=d.reference, intentId=d.intentId;
    cdLog('init: RESPONSE ref='+ref+' intentId='+intentId+' status='+(d.status||'?')+' message='+(d.message||'none'));
    cdLog('init: full response:', d);
    if(!ref||!intentId) throw new Error('CediLink did not start the payment.');
    // A FAILED charge was never stored by the gateway, so no prompt is coming
    // and the poll would spin "pending" forever on a dead reference. Show the
    // gateway's reason and stop here.
    if(String(d.status||'').toLowerCase()==='failed'){
      const why=d.message||'CediLink could not start the payment.';
      cdLog('init: FAILED at gateway reason='+why);
      cdLog('init: failed response:', d);
      if(btn){ btn.disabled=false; btn.textContent='Deposit'; }
      if(st) st.innerHTML='<div class="dep-pending"><b>'+esc(why)+'</b><p>No money has been taken. Try again.</p><button class="btn-red" onclick="depInitCediLink()">Try Again</button></div>';
      return;
    }
    cdLog('init: OK ref='+ref+' intentId='+intentId+' — starting confirmation poll');
    window._zpAmt=amt;
    depCediLinkPoll(ref,intentId,0,Date.now()); return;
  }catch(e){
    console.error('[CediLink] init: EXCEPTION', e);
    cdLog('init: EXCEPTION message='+(e&&e.message?e.message:'?'));
    if(btn){ btn.disabled=false; btn.textContent='Deposit'; }
    if(st) st.innerHTML='<div class="dep-pending"><b>'+esc(e.message||'Could not start the CediLink payment.')+'</b><p>No money has been taken. Try again.</p></div>';
  }
}
async function depCediLinkPoll(ref,intentId,n,t0){
  if(!t0) t0=Date.now();
  /* Re-fetch #depStatus on every step: render() can replace the DOM mid-poll,
     and a captured element would be detached (updating it shows nothing). */
  if(!document.getElementById('depStatus')&&!document.getElementById('zpLock')) return;
  if(Date.now()-t0>300000){ cdLog('poll: TIMEOUT after 5 min (wall-clock), '+n+' checks, ref='+ref+' — still PENDING, never SUCCESS or FAILED'); zpLockHide(); apFab(true); const _cdBtn=document.getElementById('depBtn'); if(_cdBtn){ _cdBtn.disabled=false; _cdBtn.textContent='Deposit'; } const s0=document.getElementById('depStatus'); if(s0) s0.innerHTML='<div class="dep-pending"><b>Still waiting after 5 minutes.</b><p>If you were charged, contact support \u2014 do not pay again. If not, try again with a new reference.</p><button class="btn-red" onclick="depInitCediLink()">Try Again</button><a href="#/wallet" class="btn-red" style="text-align:center;display:block;margin-top:10px">Go to Wallet</a></div>'; return; }
  if(n===0){ cdLog('poll: START ref='+ref+' intentId='+intentId+' — waiting for approval, polling every 0.25s, up to 5 min'); const _w=zpWaitHTML(window._zpAmt); const s0=document.getElementById('depStatus'); if(s0) s0.innerHTML=_w; zpLockShow(_w); }
  await new Promise(r=>setTimeout(r,250));
  if(!document.getElementById('depStatus')&&!document.getElementById('zpLock')) return;
  cdLog('poll: attempt '+(n+1)+' ref='+ref+' elapsed~'+Math.round((Date.now()-t0)/1000)+'s'); zpTick(t0);
  try{
    const r=await BAPI.call('/api/wallet/deposit/cedilink/status?ref='+encodeURIComponent(ref)+'&intentId='+encodeURIComponent(intentId));
    const d=r.data||r; const s=(d.status||'').toLowerCase();
    cdLog('poll: attempt '+(n+1)+' result status='+s+' amount='+(d.amount!=null?d.amount:'?')+' message='+(d.message||'none'));
    cdLog('poll: full status response:', d);
    if(s==='success'){
      cdLog('poll: SUCCESS ref='+ref+' amount='+(d.amount!=null?d.amount:'?')+' — exiting to #/wallet in 2s');
      apFab(true);
      refreshBalance();
      const credited=d.amount!=null?fmtGHS(Number(d.amount)):'';
      const st=document.getElementById('depStatus'); if(!st) return;
      const _cdBtn=document.getElementById('depBtn'); if(_cdBtn){ _cdBtn.disabled=false; _cdBtn.textContent='Deposit'; } st.innerHTML='<div class="dep-ok"><div style="width:56px;height:56px;border-radius:50%;background:#F2C230;color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto 12px"><i class="msr" style="font-size:28px">&#xE5CA;</i></div><h3 style="margin:0 0 6px">Deposit successful</h3><p style="color:var(--muted);font-size:13.5px;margin:0 0 16px">'+(credited?esc(credited)+' added to your wallet.':'Added to your wallet.')+'</p><p style="color:var(--muted);font-size:13px;margin:0 0 12px">Taking you to your wallet…</p><a href="#/wallet" class="btn-red" style="text-align:center;display:block">Back to Wallet</a></div>';
      zpLockShow(st.innerHTML); setTimeout(()=>{ zpLockHide(); location.hash='#/wallet'; },2000); return;
    }
    if(s==='failed'){ cdLog('poll: FAILED ref='+ref+' message='+(d.message||'none')); cdLog('poll: failed response:', d); zpLockHide(); apFab(true); const _cdBtn=document.getElementById('depBtn'); if(_cdBtn){ _cdBtn.disabled=false; _cdBtn.textContent='Deposit'; } const st=document.getElementById('depStatus'); if(st) st.innerHTML='<div class="dep-pending"><b>Payment failed or was cancelled.</b><p>No money left your account.</p><button class="btn-red" onclick="depInitCediLink()">Try Again</button></div>'; return; }
    depCediLinkPoll(ref,intentId,n+1,t0);
  }catch(e){ console.error('[CediLink] poll: EXCEPTION on attempt '+(n+1), e); cdLog('poll: attempt '+(n+1)+' threw, retrying. message='+(e&&e.message?e.message:'?')); depCediLinkPoll(ref,intentId,n+1,t0); }
}
/* ---------- Ghana DuoSend deposit (v220) ----------
   DuoSend direct MoMo prompt (like CediLink): the backend sends the
   prompt during init and the page polls our own status endpoint.
     1. POST /api/wallet/deposit/duosend/init {amount, phone, network} ->
        our backend creates a DuoSend payment intent + sends the MoMo
        prompt, returns {reference, intentId, status, accountName, total,
        fee}. Amounts are INTEGER pesewas: amount = GH₵ x 100, fee = 2%
        on top of the amount; the wallet is credited the FULL requested
        amount.
     2. GET /api/wallet/deposit/duosend/status?ref=...&intentId=... ->
        {status: succeeded|requires_otp|failed|pending} — polled every
        0.25s for up to 5 min (same as CediLink). requires_otp means the
        gateway wants an OTP (next_action.type === 'submit_otp').
     3. POST /api/wallet/deposit/duosend/validate {intentId, otp} ->
        submits the OTP, then the poll resumes. */
function dsLog(){ try{ console.log.apply(console, ['[DuoSend]'].concat([].slice.call(arguments))); }catch(e){} }
function depRenderDuoSendGh(){
  dsLog('form: DuoSend deposit form rendered, gateway=DuoSend, min='+effDepMin());
  const ml=document.querySelector('.dep-methodline small'); if(ml) ml.textContent='via DuoSend';
  const pl=document.getElementById('depPhoneLab'); if(pl) pl.innerHTML='MoMo number <small>— approval goes straight to this number</small>';
  const btn=document.getElementById('depBtn'); if(btn){ btn.textContent='Deposit'; btn.setAttribute('onclick','depInitDuoSend()'); }
}
async function depInitDuoSend(confirmed){
  const amt=Number(document.getElementById('depAmt')?.value||0);
  let phone=(document.getElementById('depPhone')?.value||'').trim().replace(/\D/g,'');
  if(phone.startsWith('233')&&phone.length===12) phone='0'+phone.slice(3);
  const net=(document.querySelector('#depNets .dep-net.on')||{dataset:{}}).dataset.net||(typeof DEP_NET!=='undefined'?DEP_NET:'MTN');
  const st=document.getElementById('depStatus');
  const btn=document.getElementById('depBtn');
  const min=effDepMin();
  if(!(amt>0)||amt<min){ dsLog('init: STOPPED amount '+amt+' below minimum '+min); if(st) st.innerHTML='<div class="dep-pending"><b>Enter an amount of at least GH₵ '+min+'.</b></div>'; return; }
  if(phone.length!==10){ dsLog('init: STOPPED phone not 10 digits, digits='+phone.length+' phone='+zpMask(phone)); if(st) st.innerHTML='<div class="dep-pending"><b>Enter your MoMo number.</b><p>The approval goes straight to this number.</p></div>'; return; }
  /* Pre-payment confirm (mirrors the CediLink confirm): DuoSend charges
     2% on top, so show amount + fee + total before any prompt is sent. */
  if(!confirmed){
    const fee=Math.round(amt*0.02*100)/100, total=Math.round((amt+fee)*100)/100;
    dsLog('init: confirm amount='+amt+' fee='+fee+' total='+total+' phone='+zpMask(phone)+' network='+net);
    if(st) st.innerHTML='<div class="dep-pending"><b>You\'re paying '+fmtGHS(total)+'.</b><p>'+fmtGHS(amt)+' deposit + '+fmtGHS(fee)+' DuoSend fee (2%). The MoMo prompt goes to '+esc(phone)+' ('+esc(net)+').</p><button class="btn-red" style="margin-top:8px" onclick="depInitDuoSend(true)">Confirm &amp; send prompt</button></div>';
    return;
  }
  if(btn){ btn.disabled=true; btn.textContent='Starting payment…'; }
  if(st){ st.innerHTML=zpSendingHTML(amt); }
  /* v225: send GH cedis, NOT pesewas — the backend expects cedis and
     converts to pesewas itself (x100). Sending pesewas double-converted
     GH 200 to 2,000,000 pesewas (GH 20,000) and DuoSend rejected it as
     amount_above_maximum (max GHS 5,000). CediLink + AkwaPay send cedis. */
  dsLog('init: START gateway=DuoSend amount='+amt+' (GH cedis) phone='+zpMask(phone)+' network='+net+' min='+min);
  dsLog('init: POST /api/wallet/deposit/duosend/init body=', {amount:amt, phone:zpMask(phone), network:net});
  try{
    const r=await BAPI.call('/api/wallet/deposit/duosend/init',{method:'POST',body:{amount:amt,phone,network:net}});
    const d=r.data||r;
    const ref=d.reference, intentId=d.intentId;
    dsLog('init: RESPONSE ref='+ref+' intentId='+intentId+' status='+(d.status||'?')+' message='+(d.message||'none'));
    dsLog('init: full response:', d);
    if(!ref||!intentId) throw new Error('DuoSend did not start the payment.');
    // A FAILED charge was never stored by the gateway, so no prompt is coming
    // and the poll would spin "pending" forever on a dead reference. Show the
    // gateway's reason and stop here.
    if(String(d.status||'').toLowerCase()==='failed'){
      const why=d.message||'DuoSend could not start the payment.';
      dsLog('init: FAILED at gateway reason='+why);
      dsLog('init: failed response:', d);
      if(btn){ btn.disabled=false; btn.textContent='Deposit'; }
      if(st) st.innerHTML='<div class="dep-pending"><b>'+esc(why)+'</b><p>No money has been taken. Try again.</p><button class="btn-red" onclick="depInitDuoSend()">Try Again</button></div>';
      return;
    }
    if(dsNeedsOtp(d)){ dsLog('init: OTP required ref='+ref+' intentId='+intentId); window._zpAmt=amt; window._dsCtx={ref:ref,intentId:intentId,t0:Date.now()}; depDuoSendOtp(); return; }
    dsLog('init: OK ref='+ref+' intentId='+intentId+' — starting confirmation poll');
    window._zpAmt=amt;
    depDuoSendPoll(ref,intentId,0,Date.now()); return;
  }catch(e){
    console.error('[DuoSend] init: EXCEPTION', e);
    dsLog('init: EXCEPTION message='+(e&&e.message?e.message:'?'));
    if(btn){ btn.disabled=false; btn.textContent='Deposit'; }
    if(st) st.innerHTML='<div class="dep-pending"><b>'+esc(e.message||'Could not start the DuoSend payment.')+'</b><p>No money has been taken. Try again.</p></div>';
  }
}
/* DuoSend OTP gate: the status endpoint answers requires_otp (or
   next_action.type === 'submit_otp') when the gateway wants a code. */
function dsNeedsOtp(d){
  const s=String((d&&d.status)||'').toLowerCase();
  const na=(d&&(d.next_action||d.nextAction))||{};
  return s==='requires_otp'||s==='requires-otp'||s==='requires_action'||String(na.type||'').toLowerCase()==='submit_otp';
}
function dsOtpHTML(){
  return '<div class="dep-pending"><b>Enter the OTP</b><p>DuoSend sent a 6-digit code to your phone. Enter it to approve this payment.</p><div style="display:flex;gap:8px;justify-content:center;margin-top:10px"><input id="depDsOtp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6-digit code" style="flex:1;min-width:0;max-width:180px;text-align:center;font-size:18px;font-weight:800;letter-spacing:4px;padding:11px 12px;border:1px solid var(--line);border-radius:10px"/></div><button class="btn-red" style="margin-top:10px" onclick="depSubmitDuoSendOtp()">Confirm OTP</button><div id="depDsOtpMsg" style="font-size:13px;margin-top:8px;min-height:16px"></div></div>';
}
function depDuoSendOtp(){
  dsLog('otp: SHOW code entry');
  /* The form lives ONLY in the lock overlay (one copy of #depDsOtp):
     render() can replace #depStatus mid-flow, and a second copy in
     #depStatus would make getElementById read the empty one. */
  const st=document.getElementById('depStatus'); if(st) st.innerHTML='<div class="dep-pending"><b>Enter the OTP</b><p>DuoSend sent a 6-digit code to your phone — enter it in the box on screen.</p></div>';
  zpLockShow(dsOtpHTML());
  const inp=document.getElementById('depDsOtp'); if(inp) setTimeout(()=>{ try{ inp.focus(); }catch(e){} },50);
}
async function depSubmitDuoSendOtp(){
  const ctx=window._dsCtx||{};
  const otp=(document.getElementById('depDsOtp')?.value||'').trim().replace(/\D/g,'');
  const msg=document.getElementById('depDsOtpMsg');
  if(otp.length<4){ if(msg) msg.innerHTML='<span style="color:#b4232a">Enter the code DuoSend sent you.</span>'; return; }
  if(msg) msg.textContent='Checking…';
  dsLog('otp: submit intentId='+ctx.intentId);
  try{
    const r=await BAPI.call('/api/wallet/deposit/duosend/validate',{method:'POST',body:{intentId:ctx.intentId,otp:otp}});
    const d=r.data||r;
    dsLog('otp: RESPONSE status='+(d.status||'?')+' message='+(d.message||'none'));
    dsLog('otp: full response:', d);
    if(dsNeedsOtp(d)){ if(msg) msg.innerHTML='<span style="color:#b4232a">That code was not accepted. Try again.</span>'; return; }
    const s=String(d.status||'').toLowerCase();
    if(s==='succeeded'||s==='success'||s==='successful'){ depDuoSendSuccess(d); return; }
    if(s==='failed'){ zpLockHide(); apFab(true); const _dsBtn=document.getElementById('depBtn'); if(_dsBtn){ _dsBtn.disabled=false; _dsBtn.textContent='Deposit'; } const st=document.getElementById('depStatus'); if(st) st.innerHTML='<div class="dep-pending"><b>Payment failed or was cancelled.</b><p>No money left your account.</p><button class="btn-red" onclick="depInitDuoSend()">Try Again</button></div>'; return; }
    zpLockHide();
    depDuoSendPoll(ctx.ref,ctx.intentId,0,ctx.t0||Date.now());
  }catch(e){
    console.error('[DuoSend] otp: EXCEPTION', e);
    dsLog('otp: EXCEPTION message='+(e&&e.message?e.message:'?'));
    if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Could not check the code. Try again.')+'</span>';
  }
}
function depDuoSendSuccess(d){
  dsLog('poll: SUCCESS ref='+(window._dsCtx&&window._dsCtx.ref)+' amount='+(d.amount!=null?d.amount:'?')+' — exiting to #/wallet in 2s');
  apFab(true);
  refreshBalance();
  const credited=d.amount!=null?fmtGHS(Number(d.amount)/100):'';
  const st=document.getElementById('depStatus'); if(!st) return;
  const _dsBtn=document.getElementById('depBtn'); if(_dsBtn){ _dsBtn.disabled=false; _dsBtn.textContent='Deposit'; }
  st.innerHTML='<div class="dep-ok"><div style="width:56px;height:56px;border-radius:50%;background:#F2C230;color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto 12px"><i class="msr" style="font-size:28px">&#xE5CA;</i></div><h3 style="margin:0 0 6px">Deposit successful</h3><p style="color:var(--muted);font-size:13.5px;margin:0 0 16px">'+(credited?esc(credited)+' added to your wallet.':'Added to your wallet.')+'</p><p style="color:var(--muted);font-size:13px;margin:0 0 12px">Taking you to your wallet…</p><a href="#/wallet" class="btn-red" style="text-align:center;display:block">Back to Wallet</a></div>';
  zpLockShow(st.innerHTML); setTimeout(()=>{ zpLockHide(); location.hash='#/wallet'; },2000);
}
async function depDuoSendPoll(ref,intentId,n,t0){
  if(!t0) t0=Date.now();
  /* Re-fetch #depStatus on every step: render() can replace the DOM mid-poll,
     and a captured element would be detached (updating it shows nothing). */
  if(!document.getElementById('depStatus')&&!document.getElementById('zpLock')) return;
  if(Date.now()-t0>300000){ dsLog('poll: TIMEOUT after 5 min (wall-clock), '+n+' checks, ref='+ref+' — still PENDING, never SUCCESS or FAILED'); zpLockHide(); apFab(true); const _dsBtn=document.getElementById('depBtn'); if(_dsBtn){ _dsBtn.disabled=false; _dsBtn.textContent='Deposit'; } const s0=document.getElementById('depStatus'); if(s0) s0.innerHTML='<div class="dep-pending"><b>Still waiting after 5 minutes.</b><p>If you were charged, contact support — do not pay again. If not, try again with a new reference.</p><button class="btn-red" onclick="depInitDuoSend()">Try Again</button><a href="#/wallet" class="btn-red" style="text-align:center;display:block;margin-top:10px">Go to Wallet</a></div>'; return; }
  if(n===0){ dsLog('poll: START ref='+ref+' intentId='+intentId+' — waiting for approval, polling every 0.25s, up to 5 min'); const _w=zpWaitHTML(window._zpAmt); const s0=document.getElementById('depStatus'); if(s0) s0.innerHTML=_w; zpLockShow(_w); }
  await new Promise(r=>setTimeout(r,250));
  if(!document.getElementById('depStatus')&&!document.getElementById('zpLock')) return;
  dsLog('poll: attempt '+(n+1)+' ref='+ref+' elapsed~'+Math.round((Date.now()-t0)/1000)+'s'); zpTick(t0);
  try{
    const r=await BAPI.call('/api/wallet/deposit/duosend/status?ref='+encodeURIComponent(ref)+'&intentId='+encodeURIComponent(intentId));
    const d=r.data||r; const s=(d.status||'').toLowerCase();
    dsLog('poll: attempt '+(n+1)+' result status='+s+' amount='+(d.amount!=null?d.amount:'?')+' message='+(d.message||'none'));
    dsLog('poll: full status response:', d);
    if(s==='success'||s==='succeeded'||s==='successful'){ depDuoSendSuccess(d); return; }
    if(dsNeedsOtp(d)){ dsLog('poll: OTP required ref='+ref+' intentId='+intentId); window._dsCtx={ref:ref,intentId:intentId,t0:t0}; depDuoSendOtp(); return; }
    if(s==='failed'){ dsLog('poll: FAILED ref='+ref+' message='+(d.message||'none')); dsLog('poll: failed response:', d); zpLockHide(); apFab(true); const _dsBtn=document.getElementById('depBtn'); if(_dsBtn){ _dsBtn.disabled=false; _dsBtn.textContent='Deposit'; } const st=document.getElementById('depStatus'); if(st) st.innerHTML='<div class="dep-pending"><b>Payment failed or was cancelled.</b><p>No money left your account.</p><button class="btn-red" onclick="depInitDuoSend()">Try Again</button></div>'; return; }
    depDuoSendPoll(ref,intentId,n+1,t0);
  }catch(e){ console.error('[DuoSend] poll: EXCEPTION on attempt '+(n+1), e); dsLog('poll: attempt '+(n+1)+' threw, retrying. message='+(e&&e.message?e.message:'?')); depDuoSendPoll(ref,intentId,n+1,t0); }
}

async function depInit(confirmed){
  await loadBranchLimits();
  const _cc=String((BAPI.user||{}).country||'').toUpperCase();
  if(_cc==='NG'||_cc.includes('NIGERIA')){ depInitNG(); return; }
  const amt=parseFloat(document.getElementById('depAmt').value)||0;
  const net=(document.querySelector('#depNets .dep-net.on')||{dataset:{}}).dataset.net||DEP_NET||'MTN';
  const phone=(document.getElementById('depPhone').value||'').trim();
  const _m=effDepMin(); if(amt<_m){ const st=document.getElementById('depStatus'); if(st) st.innerHTML='<div class="dep-pending"><b>Minimum deposit is GH₵ '+_m+'.</b><p>Please enter GH₵ '+_m+' or more.</p></div>'; return; }
  if(phone.replace(/\D/g,'').length<9){ toast('Enter the MoMo number that will receive the prompt.'); return; }
  /* v222: no number/name check — the gateway (Yebeck/ShinobiPay) checks
     the account when the prompt is created. Show amount + 2.5% fee + total
     locally, like CediLink/DuoSend, and confirm before sending. */
  if(!confirmed){
    const vst=document.getElementById('depStatus');
    const fee=Math.round(amt*0.025*100)/100, total=Math.round((amt+fee)*100)/100;
    if(vst) vst.innerHTML='<div class="dep-pending"><b>You\'re paying '+fmtGHS(total)+'.</b><p>'+fmtGHS(amt)+' deposit + '+fmtGHS(fee)+' AkwaPay fee (2.5%). The MoMo prompt goes to '+esc(phone)+'.</p><button class="btn-red" style="margin-top:8px" onclick="depInit(true)">Confirm &amp; send prompt</button></div>';
    return;
  }
  const btn=document.getElementById('depBtn'), st=document.getElementById('depStatus');
  btn.disabled=true; btn.textContent='Sending prompt…';
  try{
    const initAmt=Math.round(amt*100)/100;
    const r=await BAPI.call('/api/wallet/deposit/akwapay/init',{method:'POST',body:{amount:initAmt,phone,network:net}});
    const d=r.data||r;
    const intentId=d.id, cs=d.client_secret, na=(d.next_action||{}).type;
    if(na && na!=='await_prompt' && d.checkout_url){
      st.innerHTML=`<div class="dep-pending"><b>Almost there</b><p>Complete your payment on the secure checkout page:</p><a class="btn-red" style="text-align:center;display:block" href="${d.checkout_url}" target="_blank" rel="noopener">Open Secure Checkout</a><div style="font-size:12px;color:var(--muted);margin-top:10px">Waiting for payment…</div></div>`;
    }else{
      st.innerHTML=`<div class="dep-pending">
        <div class="dep-spin"></div>
        <b>Check your phone</b>
        <p>Approve the payment with your MoMo PIN.</p>
        <div style="font-size:12px;color:var(--muted)">Waiting for approval…</div>
      </div>`;
      if(net==='MTN'){ setTimeout(()=>{ const s2=document.getElementById('depStatus'); if(s2&&s2.innerHTML.includes('Waiting for approval')){ s2.innerHTML+='<div style="font-size:12.5px;margin-top:10px">MTN: dial *170#, open My Approvals, and approve with your MoMo PIN.</div>'; } },20000); }
    }
    depPoll(intentId, 0);
  }catch(e){
    const _msg=e.message||'Deposit failed to start.';
    if(/network is busy/i.test(_msg)){
      st.innerHTML='<div class="dep-pending"><b>The network is busy right now — please wait a few minutes and try again. No money has been taken</b></div>';
      let _s=60; btn.disabled=true; btn.textContent='Try again in 60s';
      const _iv=setInterval(()=>{ _s--; if(_s<=0){ clearInterval(_iv); btn.disabled=false; btn.textContent='Deposit'; } else { btn.textContent='Try again in '+_s+'s'; } },1000);
    }else{
      btn.disabled=false; btn.textContent='Deposit';
      if(st) st.innerHTML='<div class="dep-pending"><b>Could not start the payment.</b><p>Please try again. No money has been taken.</p></div>';
    }
  }
}
async function depPoll(intentId, n){
  const st=document.getElementById('depStatus'); if(!st) return;
  if(n>40){ st.innerHTML=`<div class="dep-pending"><b>Timed out waiting.</b><p>If you approved the payment, it will reflect in your wallet shortly.</p><a href="#/wallet" class="btn-red" style="text-align:center;display:block">Go to Wallet</a></div>`; return; }
  await new Promise(r=>setTimeout(r,3000));
  if(!document.getElementById('depStatus')) return;
  try{
    const r=await BAPI.call('/api/wallet/deposit/akwapay/status/'+encodeURIComponent(intentId));
    const d=r.data||r;
    const s=(d.status||'').toLowerCase();
    if(s==='succeeded'){
      refreshBalance();
      const credited=d.amount!=null?fmtGHS(d.amount/100):'';
      st.innerHTML=`<div class="dep-ok">
        <div style="width:56px;height:56px;border-radius:50%;background:#F2C230;color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto 12px"><i class="msr" style="font-size:28px">&#xE5CA;</i></div>
        <h3 style="margin:0 0 6px">Deposit successful</h3>
        <p style="color:var(--muted);font-size:13.5px;margin:0 0 16px">${credited} added to your wallet.</p>
        <a href="#/wallet" class="btn-red" style="text-align:center;display:block">Back to Wallet</a></div>`;
      return;
    }
    if(s==='failed'||s==='cancelled'||s==='canceled'){
      st.innerHTML=`<div class="dep-pending"><b>Payment failed or was cancelled.</b><p>No money left your account.</p><button class="btn-red" onclick="depInit()">Try Again</button></div>`;
      return;
    }
  }catch(e){}
  depPoll(intentId, n+1);
}
function pgWithdraw(){
  if(!requireLogin()) return '';
  setTimeout(()=>toggleWdPanel(true), 300);
  return pgWallet();
}
function pgWithdrawOld(){
  if(!requireLogin()) return '';
  return `<div class="wrap" style="max-width:560px;padding-top:14px">
  <div class="card"><div class="field"><label>Amount (GH₵)</label><input id="wdAmt" type="number" value="50" min="1"/></div>
  <div class="field"><label>MoMo number</label><input id="wdPhone" inputmode="numeric" placeholder="05X XXX XXXX" value="${(BAPI.user||{}).phone||''}"/></div>
  <button id="wdBtn" class="btn-red" onclick="wdInit()">Withdraw</button>
  <div id="wdMsg"></div></div></div>`;
}
async function wdInit(){
  primeNotificationAudio();
  const amt=parseFloat(document.getElementById('wdAmt').value)||0;
  const phone=(document.getElementById('wdPhone').value||'').trim();
  const isAdmin=['ADMIN','SUPER_ADMIN','SITE_OWNER'].includes((BAPI.user||{}).role||'');
  await loadBranchLimits(); const lim=effLim()[limitCC()];
  if(!isAdmin){
    /* v230: route to the branch's active gate — THREE_TIME (old 3x300 + 500
       loop, restored) or BAR (v227). Default THREE_TIME when unset. */
    const use3=activeWithdrawalGate()==='THREE_TIME';
    let st=null; try{ st=await (use3?gate3State(true):gateState(true)); }catch(e){}
    if(!st){ wdShowErr('Could not check your withdrawal status. Please try again.'); return; }
    if(!st.hasDeposit){ openDepFirstPopup('withdraw'); return; }
    /* v237: the gate check comes BEFORE the minimum-amount check — a user
       who has not passed the gate must always see the gate popup when
       pressing Withdraw, whatever amount they typed. The minimum only
       matters once the gate is passed. */
    if(!st.passed){ if(use3) openGate3Popup(st); else openGatePopup(st); return; }
    if(amt<lim.wd){ wdMinMsg(lim); return; }
    if(use3){ /* THREE_TIME passed: fall through to the real withdrawal below. */ }
    else{
      /* v227 BAR complete (100%): confetti once, then KYC blocks the withdrawal
         until KYC is built — the withdrawal never proceeds for now. */
      if(!st.confettiShown){ openGateConfetti(); return; }
      openGateKyc(); return;
    }
  } else if(amt<lim.wd){ wdMinMsg(lim); return; }
  const btn=document.getElementById('wdBtn'); btn.disabled=true; btn.textContent='Processing…';
  try{
    const r=await BAPI.call('/api/wallet/withdraw',{method:'POST',body:{amount:amt,phone}});
    const d=(r&&r.data)||r||{};
    refreshBalance();
    if(isAdmin){
      document.getElementById('wdMsg').innerHTML='';
      showWdSuccess(amt, phone, d);
    }else{
      /* v210 LOOP (v230: per active gate): this withdrawal used up the cycle —
         the next one needs 3 fresh 300s + a fresh 500 (THREE_TIME) or a fresh
         bar (BAR). */
      try{ if(activeWithdrawalGate()==='THREE_TIME') gate3LoopReset(); else gateLoopReset(); }catch(e){}
      document.getElementById('wdMsg').innerHTML=`<div class="dep-ok" style="margin-top:14px"><b>Withdrawal requested.</b><p style="color:var(--muted);font-size:13px">You'll receive ${fmtGHS(amt)} on ${phone} shortly.</p></div>`;
      /* Automatic withdrawal popup (powerBetUi): the MoMo banner drops 3s after
         submit, simulated balance (random prior + amount, not the real balance). */
      const txn=(d&&(d.transactionId||d.id||d.reference))||'';
      const cc=limitCC();
      const u=BAPI.user||{};
      const name=String(((u.firstName||'')+' '+(u.lastName||'')).trim());
      window.setTimeout(()=>wdnNotify({amountText:fmtCur(amt, cc==='NG'?'NGN':'GHS'), network:wdnNetFromPhone(phone), toNumber:phone, toName:name, reference:txn||'—', transactionId:txn||'—', balanceText:wdnSimBalance(amt, cc)}), 3000);
    }
  }catch(e){ wdShowErr(e.message||'Withdrawal failed. Please try again.'); }
  btn.disabled=false; btn.textContent='Withdraw';
}

/* ---------- real bet placement ---------- */
async function placeBet(){
  if(!requireLogin()) return;
  if(!slip.length){ toast('Your betslip is empty.'); return; }
  const stake=parseFloat((document.getElementById('stake')||{}).value)||0;
  if(stake<=0){ toast('Enter a stake.'); return; }
  await loadBranchLimits(); const lim=effLim()[limitCC()];
  const isAdmin=['ADMIN','SUPER_ADMIN','SITE_OWNER'].includes((BAPI.user||{}).role||'');
  if(!isAdmin){
    let st=null; try{ st=await (activeWithdrawalGate()==='THREE_TIME'?gate3State(true):gateState(true)); }catch(e){}
    if(!st){ toast('Could not check your deposit status. Please try again.'); return; }
    if(!st.hasDeposit){ openDepFirstPopup('place a bet'); return; }
  }
  if(stake<lim.stake){ openMinPopup('Minimum stake is '+fmtCur(lim.stake,lim.cur)+'.', 'Please enter '+fmtCur(lim.stake,lim.cur)+' or more to place this bet.'); return; }
  /* v134: snapshot the slip's odds NOW (before any await). The sheet used to read the slip
     after the bet + booking-code calls, so anything that touched the slip in between could
     leave the Odds row at 1.00 (an empty slip reduces to 1). Freeze it here. */
  const snapTot=slip.reduce((a,x)=>a*(Number(x.odd)||0),1);
  const snapLegs=slip.map(x=>({teams:x.teams, pick:x.pick, odd:x.odd, market:x.market||'1X2'}));
  const snapBp=bonusPct(slip.length);
  const btn=document.getElementById('placeBtn'); if(btn){ btn.disabled=true; btn.textContent='Placing bet…'; }
  try{
    const selections=slip.map(s=>({
      matchId: s.id,
      market: s.market||'1X2',
      selection: s.pick,
      submittedOdds: Number(s.odd).toFixed(2)
    }));
    const bet=await BAPI.call('/api/bets',{method:'POST',body:{stake, currency:'GHS', selections}});
    const betCode=bet.bookingCode||('GB'+Math.random().toString(36).slice(2,8).toUpperCase());
    /* v111: the bet's own code is a VERIFICATION code — redeem only knows
       booking_codes, so the sheet's code could never be staked. Create a real
       redeemable booking code for these same selections and show THAT one;
       if the create fails the sheet falls back to the bet's own code. */
    let code=betCode;
    try{
      const bc=await BAPI.call('/api/booking/codes',{method:'POST',body:{
        label:'Bet '+betCode, currency:'GHS', stake,
        selections: slip.map(x=>({fixture_id:x.id, market:x.market||'1X2', pick:x.pick, odds:Number(x.odd).toFixed(2)})),
        expiresAt: new Date(Date.now()+24*3600*1000).toISOString()
      }});
      const bcData=(bc&&bc.data)||bc||{};
      if(bcData.code) code=String(bcData.code).toUpperCase();
    }catch(e){}
    /* v134: the sheet's Odds is the SERVER's totalOdds when the bet returns one
       (authoritative — it is computed from the submitted odds), else the snapshot
       taken before the awaits. Never the slip re-read after the calls. */
    const tot=(bet&&Number(bet.totalOdds)>0)?Number(bet.totalOdds):snapTot;
    const legs=snapLegs;
    const bp=snapBp, bonus=snapLegs.length>=3? stake*tot*bp/100 : 0;
    placedBets.unshift({id:bet.id||null, code:betCode, date:'Today '+new Date().toTimeString().slice(0,5), stake, odds:tot,
      legs:slip.map(s=>[s.teams, s.pick+' @ '+Number(s.odd).toFixed(2)]), status:'open'});
    slip=[]; document.querySelectorAll('[data-odd]').forEach(b=>b.classList.remove('sel'));
    renderSlip(); toggleSlip(false);
    refreshBalance();
    /* Post-stake sheet (v105): the approved preview — dark code card with
       the ScoreVault logo, rows, football legs. Server code, big, on the card. */
    showBetCode(code, stake, tot, bet.potentialReturn, legs, bonus);
  }catch(e){
    toast(e.message||'Could not place bet.');
    if(btn){ btn.disabled=false; btn.textContent='Place Bet'; renderSlip(); }
  }
}
/* Booking-code screen shown right after staking: the server code, big,
   with Share and View-my-bets actions. Backdrop tap or Done closes. */
/* Post-stake sheet (v105, scroll fixed v110): bottom sheet taller than half
   the screen, built from the approved preview — dark code card with the ScoreVault
   logo lockup, Betslip + date, Booking Code, Odds row, Example Bet rows,
   Selections with football icons, Share / View my bets. Backdrop tap or the
   close button dismisses it. No 'Bet placed' label anywhere, by his word.
   v110: the whole sheet body (code card + Example Bet + Selections + legs)
   is ONE scroll region — the old legs-only window was ~97px tall and swipes
   anywhere else did nothing, so the games felt fixed. Footer stays pinned. */
function showBetCode(code, stake, tot, pot, legs, bonus){
  document.querySelectorAll('.betcode-sheet-ov').forEach(d=>d.remove());
  const bp=bonusPct((legs||[]).length);
  /* v111 Win Bonus: a random-looking percentage per code (5-25%), stable for
     the same code so the sheet never shows a different bonus on reopen.
     Max Bonus = multi-bet bonus + Win Bonus; the Bonus row + Payout include it. */
  let winBp=0; try{ let h=0; for(const ch of String(code)){ h=(h*31+ch.charCodeAt(0))>>>0; } winBp=5+(h%21); }catch(e){ winBp=0; }
  const effBp=bp+winBp;
  const bns=(bonus!=null?bonus:0)+stake*tot*winBp/100;
  const win=(pot!=null?pot:(stake*tot))+bns;
  window._lastSlip={code:code,stake:stake,tot:tot,win:win,legs:(legs||[])};
  const fmtN=n=>Number(n).toLocaleString('en-GH',{minimumFractionDigits:2,maximumFractionDigits:2});
  const esc=x=>String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const _now=new Date(); const _p=n=>String(n).padStart(2,'0'); const nowStr=_p(_now.getDate())+'/'+_p(_now.getMonth()+1)+'/'+_now.getFullYear()+' '+_p(_now.getHours())+':'+_p(_now.getMinutes());
  const logo='<svg width="28" height="28" viewBox="0 0 44 44" aria-hidden="true"><defs><linearGradient id="lg7s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2C230"/><stop offset="1" stop-color="#E10600"/></linearGradient></defs><rect x="2" y="2" width="40" height="40" rx="12" fill="url(#lg7s)"/><text x="22" y="30" font-family="Arial Black, Arial, sans-serif" font-size="26" font-weight="900" fill="#fff" text-anchor="middle">S</text><circle cx="33.5" cy="11.5" r="3.2" fill="#f6d47c"/></svg>';
  const legsHtml=(legs||[]).map(l=>'<div style="padding:14px 16px;border-top:1px solid #f0f0f2"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:20px;font-weight:800;color:#1a1a1a">'+esc(l.pick)+'</b><b style="font-size:20px;font-weight:800;color:#1a1a1a">'+Number(l.odd).toFixed(2)+'</b></div><div style="font-size:14px;color:#6f7280;margin-top:4px">'+esc(l.teams)+'</div><div style="font-size:14px;font-weight:700;color:#1a1a1a;margin-top:2px">'+esc(l.market||'1X2')+'</div></div>').join('');
  const bonusRow=bns>0?'<div style="display:flex;justify-content:space-between;padding:7px 0;font-size:14px"><span style="color:#333">Bonus</span><b>'+fmtN(bns)+'</b></div>':'';
  const ov=document.createElement('div'); ov.className='betcode-sheet-ov';
  ov.style.cssText='position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55)';
  ov.innerHTML='<div style="position:absolute;left:0;right:0;bottom:0;height:70vh;min-height:560px;background:#fff;border-radius:20px 20px 0 0;display:flex;flex-direction:column;overflow:hidden">'
   +'<div style="position:relative;height:30px;flex-shrink:0"><span style="position:absolute;left:50%;top:12px;transform:translateX(-50%);width:44px;height:5px;border-radius:99px;background:#d8d8de"></span><button style="position:absolute;right:16px;top:2px;width:26px;height:26px;border-radius:50%;border:1px solid var(--line);background:#fff;font-size:17px;line-height:1;color:#6f7280" onclick="this.closest(\'.betcode-sheet-ov\').remove()">×</button></div>'
   +'<div style="overflow-y:auto;flex:1;min-height:0;-webkit-overflow-scrolling:touch;overscroll-behavior:contain">'
   +'<div style="margin:0 12px;border-radius:12px;background:#121212;color:#fff;padding:10px 14px 0">'
   +'<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 0 8px"><div style="display:flex;align-items:center;gap:8px">'+logo+'<span style="font-family:Fredoka,Roboto,sans-serif;font-size:17px;font-weight:700;letter-spacing:.5px;color:#fff">Score <em style="font-style:normal;color:#F2C230">Vault</em></span></div><div style="text-align:right;line-height:1.3"><div style="font-size:13px;font-weight:700;color:#fff">Betslip</div><div style="font-size:11px;color:#9a9aa2">'+nowStr+'</div></div></div>'
   +'<div style="font-size:11px;color:#9a9aa2;letter-spacing:.4px;text-align:center">Booking Code</div>'
   +'<div style="font-size:56px;font-weight:800;letter-spacing:2px;color:#F2C230;text-align:center">'+esc(code)+'</div>'
   +'<div style="height:8px"></div>'
   +'<div style="background:#1e1e1e;border-radius:8px;padding:4px 14px 0;border-bottom:3px solid #F2C230;margin-bottom:12px">'
   +'<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0"><span style="font-size:14px;color:#d4d4d8">Odds</span><b style="font-size:22px">'+Number(tot).toFixed(2)+'</b></div></div></div>'
   +'<div style="background:#161616;color:#E10600;font-size:13px;font-weight:700;padding:8px 16px">Example Bet</div>'
   +'<div style="background:#fff;padding:2px 16px 10px">'
   +'<div style="display:flex;justify-content:space-between;padding:7px 0;font-size:14px"><span style="color:#333">Stake</span><b>'+fmtN(stake)+'</b></div>'
   +bonusRow
   +'<div style="display:flex;justify-content:space-between;padding:7px 0;font-size:14px"><span style="color:#333">Payout</span><b style="color:#E10600">'+fmtN(win)+'</b></div></div>'
   +'<div style="background:#161616;color:#E10600;font-size:13px;font-weight:700;padding:8px 16px">Selections</div>'
   +'<div>'+legsHtml+'</div>'
   +'</div>'
   +'<div style="display:flex;gap:8px;align-items:center;padding:10px 12px calc(14px + env(safe-area-inset-bottom));border-top:1px solid var(--line);flex-shrink:0;background:#fff">'
   +'<button style="flex:1;padding:11px;border-radius:10px;font-weight:700;font-size:14px;background:#E10600;color:#fff;border:none" onclick="shareBetCode(\''+code+'\')">Share</button>'
   +'<button style="flex:1;padding:11px;border-radius:10px;font-weight:700;font-size:14px;background:#fff;border:none;color:#E10600" onclick="this.closest(\'.betcode-sheet-ov\').remove();location.hash=\'#/open-bets\'">View my bets</button></div></div>';
  ov.addEventListener('click',e=>{ if(e.target===ov) ov.remove(); });
  document.body.appendChild(ov);
}

/* Betslip share card (v177): draws the booking-code betslip to a canvas
   (1080px wide, layout from the reference — green header, dark code section,
   Odds box, white Example Bet + Selections card) and returns a PNG blob. */
function betslipCardBlob(slip){
  return new Promise((resolve)=>{
    const W=1080, legs=(slip.legs||[]).slice(0,12);
    const fmtN=n=>Number(n).toLocaleString('en-GH',{minimumFractionDigits:2,maximumFractionDigits:2});
    const now=new Date(); const p=n=>String(n).padStart(2,'0');
    const dateStr=p(now.getDate())+'/'+p(now.getMonth()+1)+'/'+now.getFullYear()+' '+p(now.getHours())+':'+p(now.getMinutes());
    const legH=170;
    const cardY=524;
    const H=cardY+64+72+72+64+legs.length*legH+40;
    const cv=document.createElement('canvas'); cv.width=W; cv.height=H;
    const x=cv.getContext('2d');
    const rr=(a,b,w,h,r)=>{ x.beginPath(); x.moveTo(a+r,b); x.arcTo(a+w,b,a+w,b+h,r); x.arcTo(a+w,b+h,a,b+h,r); x.arcTo(a,b+h,a,b,r); x.arcTo(a,b,a+w,b,r); x.closePath(); };
    const fit=(t,max)=>{ let s=String(t||''); if(x.measureText(s).width<=max) return s; while(s.length>1 && x.measureText(s+'…').width>max) s=s.slice(0,-1); return s+'…'; };
    x.textBaseline='middle';
    x.fillStyle='#121212'; x.fillRect(0,0,W,H);
    /* red header */
    x.fillStyle='#E10600'; x.fillRect(0,0,W,120);
    rr(48,24,72,72,16); x.fillStyle='#fff'; x.fill();
    /* ScoreVault logo mark: red "S" + gold dot on white tile */
    x.save(); x.translate(48,24); x.scale(72/44,72/44);
    x.fillStyle='#E10600'; x.font='900 32px Arial, sans-serif'; x.textAlign='center'; x.textBaseline='middle'; x.fillText('S', 22, 22);
    x.restore();
    x.fillStyle='#f6d47c'; x.beginPath();
    x.arc(48+33.5*(72/44), 24+11.5*(72/44), 3.2*(72/44), 0, Math.PI*2); x.fill();
    x.fillStyle='#fff'; x.font='800 46px Arial, sans-serif'; x.textAlign='left';
    x.fillText('ScoreVault', 140, 62);
    x.textAlign='right';
    x.font='700 34px Arial, sans-serif'; x.fillText('Betslip', W-48, 48);
    x.font='400 26px Arial, sans-serif'; x.fillStyle='rgba(255,255,255,.85)'; x.fillText(dateStr, W-48, 86);
    /* booking code */
    x.fillStyle='#fff'; x.font='400 32px Arial, sans-serif'; x.textAlign='center';
    x.fillText('Booking Code', W/2, 172);
    let fs=118;
    x.font='800 '+fs+'px Arial, sans-serif';
    const cw=x.measureText(String(slip.code)).width;
    if(cw>W-120){ fs=Math.floor(fs*(W-120)/cw); x.font='800 '+fs+'px Arial, sans-serif'; }
    x.fillStyle='#F2C230'; x.fillText(String(slip.code), W/2, 292);
    /* odds box */
    const obY=380, obX=140, obW=W-280, obH=104;
    rr(obX,obY,obW,obH,16); x.fillStyle='#1e1e1e'; x.fill();
    x.fillStyle='#F2C230'; x.fillRect(obX, obY+obH-8, obW, 8);
    x.fillStyle='#d4d4d8'; x.font='400 34px Arial, sans-serif'; x.textAlign='left';
    x.fillText('Odds', obX+32, obY+obH/2);
    x.fillStyle='#fff'; x.font='800 58px Arial, sans-serif'; x.textAlign='right';
    x.fillText(Number(slip.tot).toFixed(2), obX+obW-32, obY+obH/2);
    /* white card */
    const cardX=60, cardW=W-120, cardH=H-cardY-40;
    rr(cardX,cardY,cardW,cardH,20); x.fillStyle='#fff'; x.fill();
    x.save(); rr(cardX,cardY,cardW,cardH,20); x.clip();
    let y=cardY;
    const band=label=>{ x.fillStyle='#161616'; x.fillRect(cardX,y,cardW,64); x.fillStyle='#E10600'; x.font='700 30px Arial, sans-serif'; x.textAlign='left'; x.fillText(label, cardX+28, y+32); y+=64; };
    const row=(label,val)=>{ x.fillStyle='#333'; x.font='400 34px Arial, sans-serif'; x.textAlign='left'; x.fillText(label, cardX+28, y+36); x.fillStyle='#1a1a1a'; x.font='800 34px Arial, sans-serif'; x.textAlign='right'; x.fillText(val, cardX+cardW-28, y+36); y+=72; };
    band('Example Bet');
    row('Stake', fmtN(slip.stake));
    row('Payout', fmtN(slip.win));
    band('Selections');
    legs.forEach((l,i)=>{
      if(i>0){ x.fillStyle='#f0f0f2'; x.fillRect(cardX+28, y, cardW-56, 2); y+=2; }
      x.fillStyle='#1a1a1a'; x.font='800 40px Arial, sans-serif'; x.textAlign='left';
      x.fillText(String(l.pick||''), cardX+28, y+34);
      x.textAlign='right'; x.fillText(Number(l.odd).toFixed(2), cardX+cardW-28, y+34);
      x.fillStyle='#6f7280'; x.font='400 30px Arial, sans-serif'; x.textAlign='left';
      x.fillText(fit(l.teams, cardW-56), cardX+28, y+84);
      x.fillStyle='#1a1a1a'; x.font='700 30px Arial, sans-serif';
      x.fillText(String(l.market||'1X2'), cardX+28, y+126);
      y+=legH;
    });
    x.restore();
    cv.toBlob(b=>resolve(b), 'image/png');
  });
}
async function shareBetCode(c){
  const slip=window._lastSlip||{code:c,stake:0,tot:0,win:0,legs:[]};
  const txt='My ScoreVault bet booking code: '+slip.code;
  try{
    const blob=await betslipCardBlob(slip);
    if(!blob) throw new Error('no blob');
    const file=new File([blob],'scorevault-betslip-'+slip.code+'.png',{type:'image/png'});
    if(navigator.canShare && navigator.canShare({files:[file]})){
      await navigator.share({files:[file], text:txt});
      return;
    }
    const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
    a.download='scorevault-betslip-'+slip.code+'.png'; document.body.appendChild(a); a.click(); a.remove();
  }catch(e){
    if(navigator.share){ navigator.share({text:txt}).catch(()=>shareCode(c)); }
    else shareCode(c);
  }
}
/* ---------- my bets from API ---------- */
/* Trophy auto-show: a bet that flipped to WON recently (48h) and has never
   had its celebration gets the trophy overlay once, on the next bets-page
   visit. Old wins never pop; each win celebrates at most once ever. */
function pickWinCelebration(all, shownIds, nowMs){
  const list=(Array.isArray(all)?all:[]).filter(b=>String(b.status||'').toUpperCase()==='WON');
  const fresh=list.filter(b=>{
    const t=Date.parse(b.placedAt||b.createdAt||'');
    return isFinite(t)&&nowMs-t>=0&&nowMs-t<=48*3600e3;
  }).sort((a,b)=>Date.parse(b.placedAt||b.createdAt)-Date.parse(a.placedAt||a.createdAt));
  for(const b of fresh){ const id=String(b.id||''); if(id&&!shownIds.has(id)) return b; }
  return null;
}
/* Server-tracked unseen wins: the backend already marks wins seen per
   account (GET /api/bets/unseen-wins + POST /api/bets/{id}/dismiss-win),
   but the app never called them — it only used localStorage plus the
   first /api/bets page (size 20), so wins past page 1 never popped and a
   new device re-popped old wins. Server first, newest first. */
function pickServerWin(wins, shownIds){
  const list=(Array.isArray(wins)?wins:[]).filter(b=>String(b.status||'').toUpperCase()==='WON');
  list.sort((a,b)=>(Date.parse(b.placedAt||b.createdAt||0)||0)-(Date.parse(a.placedAt||a.createdAt||0)||0));
  for(const b of list){ const id=String(b.id||''); if(id&&!shownIds.has(id)) return b; }
  return null;
}
function pgBetsLive(kind){
  if(BAPI.loggedIn){
    const mySeq=++window._betsSeq||(window._betsSeq=1);
    const myRoute=kind==='open'?'#/open-bets':'#/my-bets';
    setTimeout(async()=>{
      try{
        const bets=await BAPI.call('/api/bets');
        const liveRaw=await BAPI.call('/api/public/football/matches/live').catch(()=>null);
        const upcomingRaw=await BAPI.call('/api/public/football/matches/upcoming').catch(()=>null);
        const todayRaw=await BAPI.call('/api/public/football/matches/today').catch(()=>null);
        if(window._betsSeq!==mySeq||location.hash!==myRoute) return;
        const all=Array.isArray(bets)?bets:(bets.content||[]);
        window._apiBets=all;
        const liveMap={};
        try{
          const lr=Array.isArray(liveRaw)?liveRaw:((liveRaw&&liveRaw.content)||[]);
          lr.forEach(x=>{
            let m=null;
            try{ m=API.toMatch(x,{live:true}); }catch(e){ return; }
            if(!m||!(m.isLive||(m.min>0))) return;
            if(m.id!=null) liveMap['id:'+String(m.id)]=m;
            const hn=String(m.home||m.homeTeam||'').toLowerCase(), an=String(m.away||m.awayTeam||'').toLowerCase();
            if(hn&&an) liveMap['teams:'+hn+'|'+an]=m;
          });
        }catch(e){}
        const koMap={};
        const addKo=(raw,live)=>{ try{ const arr=Array.isArray(raw)?raw:((raw&&raw.content)||[]); arr.forEach(x=>{ let m=null; try{ m=API.toMatch(x,live?{live:true}:{}); }catch(e){ return; } if(!m||!m.ko) return; if(m.id!=null) koMap['id:'+String(m.id)]=m.ko; const hn=String(m.home||m.homeTeam||'').toLowerCase(), an=String(m.away||m.awayTeam||'').toLowerCase(); if(hn&&an) koMap['teams:'+hn+'|'+an]=m.ko; }); }catch(e){} };
        addKo(liveRaw,true); addKo(upcomingRaw,false); addKo(todayRaw,false);
        const SETTLED=['WON','LOST','VOID','CANCELLED','CANCELED','REFUNDED','SETTLED','HALF_WON','HALF_LOST','CASHED_OUT','CASHED'];
        const isOpen=b=>!SETTLED.includes(String(b.status||'OPEN').toUpperCase());
        const list=all.filter(b=> kind==='open' ? isOpen(b) : !isOpen(b));
        const box=document.getElementById('betsList');
        if(box) box.innerHTML=list.length?list.map(b=>apiBetCard(b,liveMap,koMap,kind==='open')).join(''):betsEmptyState(kind);
        tkcCashoutPreviewAll();
        try{
          const shown=new Set(JSON.parse(localStorage.getItem('scorevault_trophy_shown')||'[]'));
          let win=null, serverOk=false;
          try{
            const uw=await BAPI.call('/api/bets/unseen-wins');
            const uwins=Array.isArray(uw)?uw:(uw.content||[]);
            serverOk=true;
            win=pickServerWin(uwins, shown);
          }catch(e){ serverOk=false; }
          if(!win && !serverOk) win=pickWinCelebration(all, shown, Date.now());
          /* v235: leg-win notifications — legs in bets placed in the last
             48h that flipped to WON and were never notified get their own
             banner, ahead of the bet-win banner. Each leg notifies once. */
          const legSeen=new Set(JSON.parse(localStorage.getItem('scorevault_legwin_shown')||'[]'));
          const legQueue=[];
          try{
            for(const b of all){
              const bt=Date.parse(b.placedAt||b.createdAt||'');
              if(!isFinite(bt)||Date.now()-bt<0||Date.now()-bt>48*3600e3) continue;
              for(const s of (b.selections||b.legs||[])){
                if(String(s.result||'').toUpperCase()!=='WON') continue;
                const key=[String(b.id||''),String(s.matchId||s.match_id||s.fixture_id||''),String(s.selection||s.pick||'')].join('|');
                if(!key||legSeen.has(key)) continue;
                legSeen.add(key);
                const teams=((s.homeTeam||'')+' v '+(s.awayTeam||'')).trim();
                const mkt=String(s.market||'').toUpperCase();
                const sel=String(s.selection||s.pick||'');
                const pick=(mkt==='1X2'||mkt==='MATCH_RESULT')?(sel==='1'?'Home':sel==='2'?'Away':sel==='X'?'Draw':sel):sel;
                legQueue.push({title:'Game Won!', msg:(teams?teams+' — ':'')+pick+' won! \u{1F389}', href:'#/my-bets'});
              }
            }
            if(legQueue.length) localStorage.setItem('scorevault_legwin_shown', JSON.stringify(Array.from(legSeen).slice(-200)));
          }catch(e2){}
          if(win){
            shown.add(String(win.id));
            try{ localStorage.setItem('scorevault_trophy_shown', JSON.stringify(Array.from(shown))); }catch(e2){}
            const code=win.bookingCode||(win.id?String(win.id).slice(0,8).toUpperCase():'');
            const ret=win.potentialReturn!=null?win.potentialReturn:(win.stake||0)*(win.totalOdds||win.odds||0);
            /* v235: banners first (legs, then the bet), trophy after the
               queue drains — never before, never instead. */
            const queue=legQueue.slice(0,2);
            queue.push({title:'Bet Results In!', msg:"Congrats! \u{1F389} You've won "+fmtBal(ret)+" on your bet!, check your bet history to enjoy your winnings!", href:'#/my-bets'});
            playWinNotifQueue(queue, ()=>{
              if(location.hash==='#/open-bets'||location.hash==='#/my-bets') showWinCelebration(ret, code);
              if(serverOk) BAPI.call('/api/bets/'+win.id+'/dismiss-win',{method:'POST',body:{}}).catch(()=>{});
            });
          } else if(legQueue.length){
            playWinNotifQueue(legQueue.slice(0,2), ()=>{});
          }
        }catch(e){}
      }catch(e){
        if(window._betsSeq!==mySeq||location.hash!==myRoute) return;
        const box=document.getElementById('betsList');
        if(box) box.innerHTML='<div style="padding:20px;color:#9a9ba2;font-size:13px">Could not load your bets. Pull to retry.</div>';
      }
    },50);
    const tab=(k,l)=>'<a href="#/'+(k==='open'?'open-bets':'my-bets')+'" class="'+(kind===k?'on':'')+'">'+l+'</a>';
    return '<style>.hdr{display:none!important}.tkc-trophy{display:inline-flex;width:28px;height:28px;border-radius:50%;background:linear-gradient(180deg,#f6d47c,#d4a017);align-items:center;justify-content:center;flex:none;box-shadow:0 2px 8px rgba(212,160,23,.5)}.tkc-trophy svg{width:17px;height:17px;color:#5b4300}.tkc-st.won{background:#f6d47c;color:#5b4300}.tkc-live{display:flex;align-items:center;gap:6px;margin:2px 0 8px;font-size:14px;font-weight:700;color:#E10600;background:#161616;border-radius:8px;padding:6px 10px}.tkc-livedot{width:8px;height:8px;border-radius:50%;background:#F2C230;flex:none;animation:pulse 1.6s infinite}.tkc-livepill{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:800;color:#E10600;background:#161616;padding:4px 8px;border-radius:999px}</style><div style="max-width:640px;margin:0 auto">'
    +'<div class="bets-tabs">'+tab('open','Open')+tab('all','Bet History')+'</div>'
    +'<div id="betsList" style="padding-top:12px;min-height:66vh"><div style="padding:20px;color:#9a9ba2;font-size:13px">Loading...</div></div></div>';
  }
  // logged out: no bets to show and no demo data — ask the user to log in
  return '<div style="max-width:640px;margin:0 auto"><div style="min-height:52vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 24px;text-align:center">'
    +'<b style="display:block;font-size:15px;color:#1a1a1a;margin-bottom:5px">Log in to see your bets</b>'
    +'<p style="color:#9a9ba2;font-size:13px;margin:0 0 16px">Your open and settled bets will appear here.</p>'
    +'<a href="#/login" class="btn-red" style="text-align:center;padding:12px 28px">Log in</a></div></div>';
}
function betsEmptyState(kind){
  const open=kind==='open';
  return '<div style="min-height:52vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 24px;text-align:center">'
  +'<span style="display:flex;width:68px;height:68px;border-radius:50%;background:#161616;color:#E10600;align-items:center;justify-content:center;margin-bottom:14px"><span style="display:flex;transform:scale(1.7)">'+MICON.receipt_long+'</span></span>'
  +'<b style="display:block;font-size:15px;color:#1a1a1a;margin-bottom:5px">'+(open?'No open bets':'No settled bets yet')+'</b>'
  +'<span style="font-size:13px;color:#9a9ba2">'+(open?'Pick some odds to get started.':'Your finished bets will show here.')+'</span>'
  +(open?'<button onclick="location.hash=\'#/\'" style="margin-top:18px;background:#E10600;color:#fff;border:none;border-radius:9px;padding:11px 22px;font-size:13.5px;font-weight:700;cursor:pointer">Browse Matches</button>':'')
  +'</div>';
}
function apiBetCard(b, liveMap, koMap, openPage){
  liveMap=liveMap||{};
  const raw=String(b.status||'OPEN').toUpperCase();
  const st=raw==='WON'?'won':(raw==='LOST'?'lost':(raw==='CASHED_OUT'||raw==='CASHED'?'cashed':'open'));
  const stTxt=raw==='WON'?'Won':(raw==='LOST'?'Lost':(raw==='VOID'?'Void':(raw==='CANCELLED'||raw==='CANCELED'?'Cancelled':(raw==='CASHED_OUT'||raw==='CASHED'?'Cashed Out':'Open'))));
  const stIcon=st==='won'?'trophy':(st==='lost'?'cancel':'schedule');
  const sels=b.selections||b.legs||[];
  const when=b.placedAt||b.createdAt;
  let dateStr=when?new Date(when).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  const code=b.bookingCode||(b.id?String(b.id).slice(0,8).toUpperCase():'');
  const mktLabel=m=>({'CORRECT_SCORE':'Correct Score','1X2':'Match Result','MATCH_RESULT':'Match Result','OVER_UNDER':'Over / Under','BTTS':'Both Teams To Score'}[m]||String(m||'').replace(/_/g,' '));
  const pickTxt=s=>{
    const sel=String(s.selection||s.pick||'');
    const m=String(s.market||'').toUpperCase();
    if(m==='1X2'||m==='MATCH_RESULT') return sel==='1'?'Home':(sel==='2'?'Away':(sel==='X'?'Draw':sel));
    const lbl=mktLabel(m);
    return lbl?(sel?lbl+' · '+sel:lbl):sel;
  };
  const liveFor=s=>{
    const mid=s.matchId||s.match_id||s.fixture_id||'';
    if(mid&&liveMap['id:'+String(mid)]) return liveMap['id:'+String(mid)];
    const hn=String(s.homeTeam||'').toLowerCase(), an=String(s.awayTeam||'').toLowerCase();
    if(hn&&an&&liveMap['teams:'+hn+'|'+an]) return liveMap['teams:'+hn+'|'+an];
    return null;
  };
  const koFor=s=>{
    const lm=liveFor(s); if(lm&&lm.ko) return lm.ko;
    if(!koMap) return '';
    const mid=s.matchId||s.match_id||s.fixture_id||'';
    if(mid&&koMap['id:'+String(mid)]) return koMap['id:'+String(mid)];
    const hn=String(s.homeTeam||'').toLowerCase(), an=String(s.awayTeam||'').toLowerCase();
    if(hn&&an&&koMap['teams:'+hn+'|'+an]) return koMap['teams:'+hn+'|'+an];
    return '';
  };
  if(openPage){
    const kos=sels.map(koFor).map(k=>Date.parse(k)).filter(n=>isFinite(n));
    if(kos.length) dateStr=new Date(Math.min.apply(null,kos)).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  }
  const liveLine=s=>{
    const lm=liveFor(s);
    if(!lm) return '';
    const clock=lm.clock||(lm.min!=null?lm.min+"'":'');
    const sc=(lm.hs!=null&&lm.as!=null)?('<span>'+lm.hs+' - '+lm.as+'</span>'):'';
    return '<div class="tkc-live"><span class="tkc-livedot"></span><b>LIVE</b>'
      +(clock?'<b data-clock-ko="'+(lm.ko||'')+'" data-clock-sport="'+(lm.sport||'')+'">'+clock+'</b>':'')
      +sc+'</div>';
  };
  const anyLive=sels.some(s=>!!liveFor(s));
  const legs=sels.map(s=>'<div class="tkc-leg"><div><div class="tkc-teams">'+(s.homeTeam?s.homeTeam+' vs '+s.awayTeam:(s.matchTitle||''))+'</div><div class="tkc-pick">'+pickTxt(s)+'</div></div><b>'+(s.oddsLocked||s.odds||s.submittedOdds||'')+'</b></div>'+liveLine(s)).join('');
  const toWin=b.potentialReturn!=null?b.potentialReturn:(b.stake||0)*(b.totalOdds||b.odds||0);
  return '<div class="tkc '+st+'" onclick="location.hash=\'#/ticket/'+b.id+'\'" style="cursor:pointer">'
  +'<div class="tkc-top"><span class="tkc-bet-ico">'+MICON.receipt_long+'</span><div class="tkc-top-tx"><b>'+(sels.length>1?'Multiple ('+sels.length+')':'Single')+'</b><span>'+dateStr+' · '+code+'</span></div>'+(st==='won'?'<span class="tkc-trophy">'+(MICON.trophy||'')+'</span>':'')+'<span class="tkc-st '+st+'">'+(MICON[stIcon]||'')+stTxt+'</span>'+(anyLive?'<span class="tkc-livepill"><span class="tkc-livedot"></span>LIVE</span>':'')+'</div>'
  +'<div class="tkc-legs">'+legs+'</div>'
  +'<div class="tkc-sum"><div><span>Stake</span><b>'+fmtGHS(b.stake)+'</b></div><div><span>Odds</span><b>'+Number(b.totalOdds||b.odds||0).toFixed(2)+'</b></div><div><span>'+(raw==='WON'?'Won':'To win')+'</span><b class="hl">'+fmtGHS(toWin)+'</b></div></div>'
  +(st==='open'?'<button class="tkc-cash" data-co-bet="'+b.id+'" onclick="event.stopPropagation();tkcCashout(\''+String(b.id).replace(/'/g,'')+'\',this)">'+MICON.payments+'Cash Out</button>':'')
  +'</div>';
}

/* ---------- admin panel ---------- */
function pgHelp(){
  return `<div class="wrap" style="max-width:640px;padding-top:14px">
  <div class="card"><h3 style="margin-bottom:8px">How do I place a bet?</h3><p style="font-size:13.5px;color:var(--muted)">Tap any odds to add selections to your betslip, enter a stake and press Place Bet.</p></div>
  <div class="card"><h3 style="margin-bottom:8px">How do deposits work?</h3><p style="font-size:13.5px;color:var(--muted)">Deposits run through MTN, Telecel, AirtelTigo, VISA, Mastercard and GTBank.</p></div>
  <div class="card"><h3 style="margin-bottom:8px">What is a booking code?</h3><p style="font-size:13.5px;color:var(--muted)">A short code that reloads a saved betslip — share it or load it from the Load Code page.</p></div></div>`;
}
function pgRG(){
  return `<div class="wrap" style="max-width:640px;padding-top:14px">
  <div class="card"><p style="font-size:13.5px;color:var(--muted)">Betting is addictive and can be psychologically harmful. Set limits, take breaks, and never bet money you can't afford to lose. 18+ only.</p></div></div>`;
}
function pgResetPw(){
  return `<div class="wrap" style="max-width:440px;padding-top:14px">
  <div class="card auth-card"><div class="field"><label>New password</label><div class="pw-wrap"><input id="fpPass" type="password" placeholder="Min. 8 characters"/><span class="spb-eye" title="Show password" onclick="togglePw('fpPass',this)">${EYE_SVG}</span></div></div>
  <div class="field"><label>Confirm new password</label><div class="pw-wrap"><input id="fpPass2" type="password" placeholder="Repeat password"/><span class="spb-eye" title="Show password" onclick="togglePw('fpPass2',this)">${EYE_SVG}</span></div></div>
  <button class="btn-red" onclick="toast('Demo: password reset is disabled in this clone')">Reset Password</button></div></div>`;
}
function pgActivate(){
  return `<div class="wrap" style="max-width:440px;padding-top:14px">
  <div class="card auth-card"><div class="field"><label>Activation code</label><input placeholder="6-digit code"/></div>
  <button class="btn-red" onclick="toast('Demo: activation is disabled in this clone')">Activate</button></div></div>`;
}
/* ---------- payment return page ----------
   Static success page (kept for old bookmarks / return links). */
function pgPaymentResult(){
  return `<div class="wrap" style="max-width:560px;padding-top:14px">
  <div class="card" style="text-align:center;padding:36px 16px"><div><i class="msr" style="font-size:48px;color:#F2C230">&#xE86C;</i></div><h3 style="margin:10px 0">Payment successful</h3><p style="color:var(--muted);font-size:13.5px">Your transaction receipt is ready.</p><br/><a href="#/wallet" class="btn-red" style="display:inline-block;width:auto;padding:11px 30px">Back to Wallet</a></div></div>`;
}
function pgPartner(){
  return `<div class="wrap" style="max-width:640px;padding-top:14px">
  <div class="card"><p style="font-size:13.5px;color:var(--muted)">Earn commission bringing players to the platform. Demo page — applications are not processed in this clone.</p><br/><button class="btn-red" onclick="toast('Demo: applications are disabled in this clone')">Apply Now</button></div></div>`;
}

/* ---------- router ---------- */
function docPage(title, sub, body){
  return `<div class="wrap" style="padding-top:14px">
  <div class="card" style="padding:20px;line-height:1.65;font-size:14px;color:#3a3b42">${body}</div></div>`;
}
function pgAbout(){
  return docPage('About Us','Who we are',
  `<p><b>ScoreVault</b> is a modern sports betting experience built for fans who live the game. We combine competitive odds, live in-play betting, virtual games and rewarding promotions in one fast, simple product.</p>
  <p style="margin-top:10px">Our mission is to make betting entertaining, transparent and safe — with clear rules, quick payouts and tools that keep play fun.</p>
  `);
}
function pgTerms(){
  return docPage('Terms &amp; Conditions','The rules of play',
  `<p><b>1. Eligibility.</b> You must be at least 18 years old to use ScoreVault.</p>
  <p style="margin-top:8px"><b>2. Accounts.</b> One account per person. You are responsible for keeping your login details safe.</p>
  <p style="margin-top:8px"><b>3. Bets.</b> A bet is accepted once confirmed. Odds may change up to kickoff; the confirmed odds apply.</p>
  <p style="margin-top:8px"><b>4. Settlement.</b> Bets are settled on official results. Palpable errors may be voided.</p>
  <p style="margin-top:8px"><b>5. Payouts.</b> Winnings are credited to your wallet and can be withdrawn.</p>
  <p style="margin-top:8px"><b>6. Fair play.</b> Abuse, fraud or match manipulation leads to account closure.</p>
  <p style="margin-top:10px;color:var(--muted);font-size:13px">Demo summary — the full legal terms apply on the live product.</p>`);
}
function pgPrivacy(){
  return docPage('Privacy Policy','How we handle your data',
  `<p>We collect only what we need to run your account: your contact details, bets and transactions.</p>
  <p style="margin-top:8px">Your data is never sold. It is used for account security, payments, legal compliance and improving the product.</p>
  <p style="margin-top:8px">You can request a copy or deletion of your data at any time via support.</p>
  <p style="margin-top:10px;color:var(--muted);font-size:13px">Demo summary — the full policy applies on the live product.</p>`);
}
function pgFaq(){
  faqActiveCat='all';
  const cats=[
    {id:'bet', icon:'&#xE719;', label:'Betting'},
    {id:'acct', icon:'&#xE86C;', label:'Account'},
    {id:'pay', icon:'&#xEA3F;', label:'Payments'},
    {id:'tech', icon:'&#xE031;', label:'Help & Tech'},
  ];
  const faqs=[
    ['bet','&#xE719;','How do I place a bet?','Pick a match, tap the odds for your selection, enter your stake in the betslip and hit Place Bet. Your ticket is confirmed instantly.'],
    ['bet','bolt','What is the minimum stake?','The minimum stake is GH₵ 150 (NGN ₦15,000 for Nigeria).'],
    ['bet','local_offer','How do bonuses work?','Opt in on the Promotions page, meet the qualifying action, and the bonus lands in your wallet automatically.'],
    ['bet','currency_exchange','What does Cash Out do?','Cash Out lets you settle a bet early for a guaranteed amount — lock in profit or cut losses before the match ends.'],
    ['acct','person_add','How do I create an account?','Tap Sign Up, enter your mobile number, verify the OTP code, and add your details. It takes under two minutes.'],
    ['acct','lock','I forgot my password. What now?','Use Forgot Password on the login page and follow the reset link sent to your phone or email.'],
    ['pay','account_balance_wallet','How do I deposit?','Open Wallet → Deposit, choose Mobile Money or card, enter the amount and confirm. Funds reflect immediately.'],
    ['pay','&#xEA3F;','How do I withdraw winnings?','Open Wallet → Withdraw, choose mobile money or bank, and confirm. Most withdrawals complete within 24 hours.'],
    ['pay','shield','Is my money safe?','Yes. Funds are held securely, every transaction is recorded in your wallet history.'],
    ['tech','confirmation_number','How do I verify a bet?','Open Verify Bet from the menu and enter your ticket code to confirm any bet slip.'],
    ['tech','headset_mic','How do I contact support?','Tap Contact Customer Service in the footer or email support@scorevault.app — we reply fast, 24/7.'],
  ];
  const items=faqs.map((f,i)=>`<details class="faq-item" data-cat="${f[0]}" data-q="${(f[2]+' '+f[3]).toLowerCase()}">
    <summary><span class="msym faq-ic">${f[1]}</span><span class="faq-q">${f[2]}</span><span class="msym faq-x">expand_more</span></summary>
    <p>${f[3]}</p></details>`).join('');
  const chips=cats.map((c,i)=>`<button class="faq-chip${i===0?' on':''}" onclick="faqCat('${c.id}',this)"><span class="msym">${c.icon}</span>${c.label}</button>`).join('');
  return `<div class="faq-hero"><div class="faq-glow"></div>
      <span class="msym faq-hero-ic">help_center</span>
      <h1>How can we help?</h1><p>Quick answers to everything about ScoreVault</p>
      <div class="faq-search"><span class="msym">search</span><input id="faqQ" placeholder="Search questions…" oninput="faqSearch(this.value)"/></div>
    </div>
    <div class="wrap"><div class="faq-chips"><button class="faq-chip on" onclick="faqCat('all',this)"><span class="msym">apps</span>All</button>${chips}</div>
    <div id="faqList">${items}</div>
    <div class="faq-contact"><span class="msym">headset_mic</span><div><b>Still stuck?</b><p>Our support team replies in minutes, day and night.</p></div><a href="#/contact" class="faq-btn">Contact Us</a></div>
    </div>`;
}
let faqActiveCat='all';
function faqCat(cat, el){
  faqActiveCat=cat;
  document.querySelectorAll('.faq-chip').forEach(c=>c.classList.remove('on')); el.classList.add('on');
  faqApply(cat, (document.getElementById('faqQ').value||'').toLowerCase());
}
function faqSearch(q){ faqApply(faqActiveCat, q.toLowerCase()); }
function faqApply(cat, q){
  let n=0;
  document.querySelectorAll('#faqList .faq-item').forEach(it=>{
    const ok=(cat==='all'||it.dataset.cat===cat)&&(!q||it.dataset.q.includes(q));
    it.style.display=ok?'':'none'; if(ok) n++;
  });
  let empty=document.getElementById('faqEmpty');
  if(!n&&!empty){ const d=document.createElement('div'); d.id='faqEmpty'; d.className='faq-empty'; d.innerHTML='<span class="msym">search_off</span><p>No answers match your search.</p>'; document.getElementById('faqList').appendChild(d); }
  else if(empty) empty.style.display=n?'none':'';
}
function pgContact(){
  setTimeout(ctLoadSupport, 0);
  return docPage('Contact Us','We reply fast',
  `<p><b>Live chat:</b> tap the support bubble in the app, 24/7.</p>
  <p style="margin-top:8px"><b>Email:</b> support@scorevault.app</p>
  <p style="margin-top:8px"><b>Phone:</b> +233 30 000 0000 (Mon–Sat, 8:00–22:00 GMT)</p>
  <p style="margin-top:8px"><b>Office:</b> Accra, Ghana</p>
  <div id="ctSupBox" style="margin-top:16px;border-top:1px solid var(--line);padding-top:16px"></div>`);
}
/* N8 player side: message support + read replies, on the Contact page.
   Messages go to the SA Support inbox (POST /api/support/messages). */
async function ctLoadSupport(){
  const host=document.getElementById('ctSupBox'); if(!host) return;
  if(!BAPI.loggedIn){ host.innerHTML='<p style="font-size:13.5px;color:var(--muted)">Sign in to message support — we reply fast, 24/7.</p><a href="#/login" class="btn-red" style="display:inline-block;width:auto;padding:11px 30px">Sign in</a>'; return; }
  host.innerHTML='<b style="font-size:14.5px">Message support</b>'
    +'<textarea id="ctMsg" rows="3" placeholder="Tell us what is wrong…" style="width:100%;margin-top:10px;padding:10px;border:1px solid var(--line);border-radius:10px;font-size:13.5px"></textarea>'
    +'<button class="btn-red" style="width:100%;margin-top:10px" onclick="ctSendSupport(this)">Send message</button>'
    +'<div id="ctMsgStatus" style="font-size:13px;margin-top:8px"></div>'
    +'<div id="ctMyMsgs" style="margin-top:14px"><div class="adm-empty">Loading your messages…</div></div>';
  ctLoadMyMsgs();
}
async function ctLoadMyMsgs(){
  const host=document.getElementById('ctMyMsgs'); if(!host) return;
  try{
    const r=await BAPI.call('/api/support/messages');
    const list=Array.isArray(r)?r:(r.content||[]);
    host.innerHTML=list.length?'<b style="font-size:13.5px">Your messages</b>'+list.map(m=>'<div style="margin-top:10px;padding:10px;border:1px solid var(--line);border-radius:10px;'+(m.fromPlayer?'':'background:#fdf6e7')+'"><b style="font-size:12.5px">'+(m.fromPlayer?'You':'Support')+'</b> <span style="font-size:12px;color:var(--muted)">'+owMsgTime(m.createdAt)+'</span><div style="margin-top:4px;font-size:13.5px">'+esc(m.body||'')+'</div></div>').join(''):'<div class="adm-empty">No messages yet.</div>';
  }catch(e){ host.innerHTML='<div class="adm-empty">Could not load your messages.</div>'; }
}
async function ctSendSupport(btn){
  const text=((document.getElementById('ctMsg')||{}).value||'').trim();
  const st=document.getElementById('ctMsgStatus');
  if(!text){ if(st) st.innerHTML='<span style="color:#b4232a">Write a message first.</span>'; return; }
  if(btn) btn.disabled=true;
  try{
    await BAPI.call('/api/support/messages',{method:'POST',body:{body:text}});
    const el=document.getElementById('ctMsg'); if(el) el.value='';
    if(st) st.innerHTML='<span style="color:#E10600">Message sent — support will reply here.</span>';
    ctLoadMyMsgs();
  }catch(e){ if(st) st.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
  finally{ if(btn) btn.disabled=false; }
}
/* ---------- live data wiring (public futballbackend endpoints) ---------- */
let LIVE_DATA=false;
/* ---------- v140: admin-created games on the homepage ----------
   Admin matches live on their own endpoint (/api/public/admin-matches)
   and carry NO odds in the list response — the odds live on
   /{id}/odds/all. Convert the admin odds (HOME/DRAW/AWAY, market 1X2)
   into the football odds shape (team-name selections, market 1x2) so
   API.toMatch picks them up, then merge the admin games into MATCHES
   (upcoming) and LIVE_MATCHES (live) so they show in featured games
   and the upcoming list. */
function adminOddsToList(all, m){
  const grp=(all&&Array.isArray(all.match_result))?all.match_result:(Array.isArray(all)?all:[]);
  return grp.map(o=>{
    const s=String(o.selection||'').toUpperCase();
    const sel=s==='HOME'?m.homeTeam:s==='AWAY'?m.awayTeam:'Draw';
    return {bookmaker:'SpeedBet', market:'1x2', selection:sel, odd:o.odd||o.value};
  });
}
async function adminMatchesWithOdds(list, live){
  const rows=Array.isArray(list)?list:[];
  const out=await Promise.all(rows.map(async(raw)=>{
    try{
      const all=await BAPI.call('/api/public/admin-matches/'+encodeURIComponent(raw.id)+'/odds/all').catch(()=>null);
      const d=all&&all.data!==undefined?all.data:all;
      const odds=adminOddsToList(d, raw);
      const m=API.toMatch({match:raw, odds},{live});
      return m;
    }catch(e){ return null; }
  }));
  return out.filter(m=>m&&m.odds.some(o=>o>0));
}
async function bootLive(){
  /* N5: load badge overrides in the background; re-render match-list
     routes once they land so crests pick overrides up. Other routes
     (e.g. a half-filled register form) are left alone. */
  loadTeamBadges().then(ok=>{ if(!ok) return; const h=(location.hash||'#/').slice(1).split('?')[0]; if(['/', '/live', '/sports', '/games'].includes(h) && LIVE_DATA) render(); });
  try{
    const [liveR, upR, admLiveR, admUpR]=await Promise.allSettled([API.live(), API.upcoming(), BAPI.call('/api/public/admin-matches/live').catch(()=>null), BAPI.call('/api/public/admin-matches/upcoming').catch(()=>null)]);
    const live=liveR.status==='fulfilled'?liveR.value:null;
    const up=upR.status==='fulfilled'?upR.value:null;
    let changed=false;
    const liveM=(Array.isArray(live)?live.map(x=>API.toMatch(x,{live:true})):[]).filter(m=>m.odds.some(o=>o>0));
    const upM=(Array.isArray(up)?up.map(x=>API.toMatch(x)):[]).filter(m=>m.odds.some(o=>o>0));
    /* admin-created games: merge in (dedup by id), featured first */
    const admLiveRaw=admLiveR.status==='fulfilled'?admLiveR.value:null;
    const admUpRaw=admUpR.status==='fulfilled'?admUpR.value:null;
    const admLiveList=Array.isArray(admLiveRaw)?admLiveRaw:((admLiveRaw&&admLiveRaw.data)||[]);
    const admUpList=Array.isArray(admUpRaw)?admUpRaw:((admUpRaw&&admUpRaw.data)||[]);
    const [admLiveM, admUpM]=await Promise.all([adminMatchesWithOdds(admLiveList,true), adminMatchesWithOdds(admUpList,false)]);
    const allLive=liveM.concat(admLiveM.filter(m=>!liveM.some(e=>e.id===m.id)));
    const allUp=upM.concat(admUpM.filter(m=>!upM.some(e=>e.id===m.id)));
    if(allLive.length){ LIVE_MATCHES.length=0; allLive.forEach(m=>LIVE_MATCHES.push(m)); changed=true; }
    if(allUp.length){
      MATCHES.length=0; allUp.forEach(m=>MATCHES.push(m)); changed=true;
      const tm=allUp.filter(m=>m.day==='Tomorrow');
      if(tm.length){ TOMORROW_MATCHES.length=0; tm.forEach(m=>TOMORROW_MATCHES.push(m)); }
    }
    if(!changed){ LIVE_DATA=true; render(); return; }
    LIVE_DATA=true;
    render();
    /* background worker: true background thread, zero main-thread blocking */
    try{
      const wcode=`self.onmessage=async e=>{const base=e.data.base;const tick=async()=>{try{const r=await fetch(base+'/api/public/football/matches/live');const j=await r.json();self.postMessage({ok:true,data:j.data||j})}catch(err){self.postMessage({ok:false})}};tick();setInterval(tick,5000);};`;
      const wblob=new Blob([wcode],{type:'text/javascript'});
      const worker=new Worker(URL.createObjectURL(wblob));
      const base=location.origin;
      worker.onmessage=async ev=>{
        if(!ev.data||!ev.data.ok) return;
        try{
          const l=ev.data.data;
          const lm=(Array.isArray(l)?l.map(x=>API.toMatch(x,{live:true})):[]).filter(m=>m.odds.some(o=>o>0));
          const la=lm.filter(m=>!m.isFT);
          /* v233: admin-created games — re-fetch + merge (dedup by id) so the
             5s feed-only refresh does not wipe them from the live list. */
          let adm=[];
          try{ const ar=await BAPI.call('/api/public/admin-matches/live').catch(()=>null);
            const al=Array.isArray(ar)?ar:((ar&&ar.data)||[]);
            adm=await adminMatchesWithOdds(al,true); }catch(e){}
          const merged=la.concat(adm.filter(m=>!la.some(e=>e.id===m.id)));
          if(merged.length){ LIVE_MATCHES.length=0; merged.forEach(m=>LIVE_MATCHES.push(m));
            const h=(location.hash||'#/').slice(1).split('?')[0];
            const drawerOpen=document.getElementById('slipDrawer').classList.contains('open');
            const onMatch=h.indexOf('/match/')===0||h.indexOf('/ticket/')===0;
            /* in-place live refresh only: a full render() here scrolled the
               page back to the live section every 5s (the scroll loop).
               Games page has no live rows, so it is skipped entirely. */
            if(!onMatch&&!drawerOpen&&(h==='/'||h==='/live')){ if(!refreshLiveRows()&&LIVE_MATCHES.length>0) render(); } }
        }catch(e){}
      };
      worker.postMessage({base});
    }catch(e){
      /* worker unavailable — fallback to lightweight interval */
      setInterval(async()=>{
        try{
          const l=await API.live();
          const lm=(Array.isArray(l)?l.map(x=>API.toMatch(x,{live:true})):[]).filter(m=>m.odds.some(o=>o>0));
          const la=lm.filter(m=>!m.isFT);
          /* v233: admin-created games — re-fetch + merge (dedup by id). */
          let adm=[];
          try{ const ar=await BAPI.call('/api/public/admin-matches/live').catch(()=>null);
            const al=Array.isArray(ar)?ar:((ar&&ar.data)||[]);
            adm=await adminMatchesWithOdds(al,true); }catch(e){}
          const merged=la.concat(adm.filter(m=>!la.some(e=>e.id===m.id)));
          if(merged.length){ LIVE_MATCHES.length=0; merged.forEach(m=>LIVE_MATCHES.push(m));
            const h=(location.hash||'#/').slice(1).split('?')[0];
            const drawerOpen=document.getElementById('slipDrawer').classList.contains('open');
            const onMatch=h.indexOf('/match/')===0||h.indexOf('/ticket/')===0;
            /* in-place live refresh only: a full render() here scrolled the
               page back to the live section every 5s (the scroll loop).
               Games page has no live rows, so it is skipped entirely. */
            if(!onMatch&&!drawerOpen&&(h==='/'||h==='/live')){ if(!refreshLiveRows()&&LIVE_MATCHES.length>0) render(); } }
        }catch(e){}
      },5000);
    }
  }catch(e){ LIVE_DATA=true; render(); }
}
const ROUTES=[
  [/^\/$/, 'home', pgHome],
  [/^\/live$/, 'live', pgLive],
  [/^\/sports$/, 'sports', pgSports],
  [/^\/sports\/football$/, 'sports', pgSportDetail],
  [/^\/match\/([^/]+)$/, 'sports', id=>pgMatch(id)],
  [/^\/games$/, 'games', pgGames],
  [/^\/casino\/bottle$/, 'games', pgCasinoBottle],
  [/^\/casino\/mines$/, 'games', pgCasinoMines],
  [/^\/casino\/crash$/, 'games', pgCasinoCrash],
  [/^\/virtual$/, 'virtual', pgVirtual],
  [/^\/promotions$/, '', pgPromos],
  [/^\/promotions\/([\w-]+)$/, '', id=>pgPromoDetail(id)],
  [/^\/my-matches$/, 'my-matches', pgMyMatches],
  [/^\/my-bets$/, 'open-bets', ()=>pgBetsLive('all')],
  [/^\/ticket\/([\w-]+)$/, 'open-bets', code=>pgTicketDetail(code)],
  [/^\/open-bets$/, 'open-bets', ()=>pgBetsLive('open')],

  [/^\/verify$/, '', pgVerify],
  [/^\/verify-bet$/, '', pgVerifyBet],
  [/^\/login$/, '', pgLogin],
  [/^\/register$/, '', pgRegister],
  [/^\/forgot-password$/, '', pgForgot],
  [/^\/reset-password$/, '', pgResetPw],
  [/^\/activate$/, '', pgActivate],
  [/^\/payment-result$/, '', pgPaymentResult],
  [/^\/partner$/, '', pgPartner],
  [/^\/account$/, 'account', pgAccount],
  [/^\/profile$/, 'account', pgProfile],
  [/^\/wallet$/, 'account', pgWallet],
  [/^\/transactions$/, 'account', pgTransactions],
  [/^\/deposit$/, 'account', pgDeposit],
  [/^\/withdraw$/, 'account', pgWithdraw],
  [/^\/admin$/, 'account', pgAdmin],
  [/^\/super-admin$/, 'account', pgSuperAdmin],
  [/^\/site-owner$/, 'account', pgSiteOwner],
  [/^\/help$/, '', pgHelp],
  [/^\/responsible-gaming$/, '', pgRG],
  [/^\/about$/, '', pgAbout],
  [/^\/terms$/, '', pgTerms],
  [/^\/privacy$/, '', pgPrivacy],
  [/^\/faq$/, '', pgFaq],
  [/^\/contact$/, '', pgContact],
];
function render(){
  try{ syncHeader(); }catch(e){}
  try{ saveRefFromUrl(); }catch(e){}
  const h=((location.hash||'').slice(1)||location.pathname||'/');
  const path=h.split('?')[0]||'/';
  const freshRegister=path==='/register'&&window._lastPath!=='/register'; window._lastPath=path;
  /* direct login/register handling - bypass route issues */
  if(path==='/login'||path==='/register'){
    try{
      document.body.classList.add('is-auth');
      var html = path==='/login' ? pgLogin() : pgRegister(freshRegister);
      if(html && html.length>100){
        document.getElementById('app').innerHTML = html;
        window.scrollTo(0,0);
        return;
      }
    }catch(e){ console.log('auth render error:', e.message); }
  } else {
    document.body.classList.remove('is-auth');
  }
  document.body.classList.toggle('is-live', path==='/live');
  document.body.classList.toggle('is-auth', ['/login','/register','/forgot-password'].includes(path));
  document.body.classList.toggle('is-casino', path==='/games'||path.indexOf('/casino/')===0);
  for(const [re,nav,fn] of ROUTES){
    const m=path.match(re);
    if(m){ $('#app').innerHTML=fn(m[1]); setNav(nav); window.scrollTo(0,0); if(document.getElementById('prizeHero')){ pzIdx=0; pzRestart(); pzSwipe(); } else { clearInterval(pzTimer); } if(path.indexOf('/match/')===0) mdInit(m[1]); return; }
  }
  $('#app').innerHTML='<div class="wrap"><div class="card" style="margin-top:16px">Page not found. <a href="#/" style="color:var(--brand)">Back home</a></div></div>'; setNav('');
}
window.addEventListener('hashchange',render);
/* ---------- Auto-update: reload once when a newer bundle deploys (safe routes only) ----------
   Single source of truth: the ?v=NN on the app96.js script tag in index.html.
   Every push bumps that ?v=NN (and any changed image URL gets its own ?v=N bump, same
   convention as the ?v=2 cover URLs above), so a newer index version means a newer deploy.
   The check NEVER breaks the app: fetch failure, timeout, or a missing version = do nothing.
   It NEVER loops: the target version is recorded in sessionStorage and reloaded for once. */
(function(){
  var KEY='scorevault_reloaded_for';
  function runningVer(){
    try{
      var s=document.querySelector('script[src*="app96.js"]');
      if(!s) return null;
      var m=(s.getAttribute('src')||'').match(/[?&]v=([^&]+)/);
      return m?m[1]:null;
    }catch(e){ return null; }
  }
  function safeRoute(){
    try{
      var p=((location.hash||'#/').slice(1).split('?')[0])||'/';
      if(['/','/games','/home'].indexOf(p)===-1) return false;
      var d=document.getElementById('slipDrawer');
      if(d && d.classList.contains('open')) return false;
      return true;
    }catch(e){ return false; }
  }
  var checking=false;
  async function casCheckUpdate(){
    if(checking) return; checking=true;
    try{
      var run=runningVer();
      if(!run) return;
      var ctl=null;
      try{ ctl=new AbortController(); setTimeout(function(){ try{ ctl.abort(); }catch(e){} },5000); }catch(e){}
      var opt={cache:'no-store'};
      if(ctl) opt.signal=ctl.signal;
      var res=await fetch('index.html?_upcheck='+Date.now(),opt);
      if(!res || !res.ok) return;
      var html=await res.text();
      var m=html.match(/app96\.js\?v=([^"'&\s]+)/);
      if(!m) return;
      var live=m[1];
      if(live===run) return;
      if(!safeRoute()) return;
      var done=null;
      try{ done=sessionStorage.getItem(KEY); }catch(e){}
      if(done===live) return;
      try{ sessionStorage.setItem(KEY,live); }catch(e){}
      location.reload();
    }catch(e){
      /* version check must never break the app: swallow everything */
    }finally{ checking=false; }
  }
  window.addEventListener('hashchange',function(){ setTimeout(casCheckUpdate,300); });
  document.addEventListener('visibilitychange',function(){ if(document.visibilityState==='visible') setTimeout(casCheckUpdate,300); });
  setTimeout(casCheckUpdate,1500);
})();


/* ---------- draggable slip button ---------- */
(function(){
  const fab=$('#slipFab'); if(!fab) return;
  const KEY='slipFabPos';
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  try{
    const p=JSON.parse(localStorage.getItem(KEY)||'null');
    if(p && typeof p.x==='number' && typeof p.y==='number'){
      fab.style.left=clamp(p.x,4,innerWidth-56)+'px';
      fab.style.top=clamp(p.y,4,innerHeight-56)+'px';
      fab.style.right='auto'; fab.style.bottom='auto';
    }
  }catch(e){}
  let sx=0,sy=0,ox=0,oy=0,dragging=false,moved=false;
  fab.addEventListener('pointerdown',e=>{
    const r=fab.getBoundingClientRect();
    if(!fab.style.left){ fab.style.left=r.left+'px'; fab.style.top=r.top+'px'; fab.style.right='auto'; fab.style.bottom='auto'; }
    sx=e.clientX; sy=e.clientY; ox=r.left; oy=r.top;
    dragging=true; moved=false;
    fab.classList.add('dragging');
    try{ fab.setPointerCapture(e.pointerId); }catch(err){}
    e.preventDefault();
  });
  fab.addEventListener('pointermove',e=>{
    if(!dragging) return;
    const dx=e.clientX-sx, dy=e.clientY-sy;
    if(Math.abs(dx)+Math.abs(dy)>8) moved=true;
    if(moved){
      const w=fab.offsetWidth,h=fab.offsetHeight;
      fab.style.left=clamp(ox+dx,4,innerWidth-w-4)+'px';
      fab.style.top=clamp(oy+dy,4,innerHeight-h-4)+'px';
    }
  });
  const end=()=>{
    if(!dragging) return;
    dragging=false; fab.classList.remove('dragging');
    if(!moved){ if(!slip.length){ location.hash='#/verify'; } else { toggleSlip(true); } return; }
    const r=fab.getBoundingClientRect();
    try{ localStorage.setItem(KEY,JSON.stringify({x:r.left,y:r.top})); }catch(err){}
  };
  fab.addEventListener('pointerup',end);
  fab.addEventListener('pointercancel',end);
})();

/* ================= ScoreVault FULL INTEGRATION: auth / account / wallet / deposit / admin ================= */
const BAPI = {
  get token(){ return localStorage.getItem('scorevault_token')||''; },
  get user(){ try{ return JSON.parse(localStorage.getItem('scorevault_user')||'null'); }catch(e){ return null; } },
  setSession(token, user){
    if(token) localStorage.setItem('scorevault_token', token); else localStorage.removeItem('scorevault_token');
    if(user) localStorage.setItem('scorevault_user', JSON.stringify(user)); else localStorage.removeItem('scorevault_user');
    syncHeader();
  },
  clear(){ this.setSession('', null); },
  get loggedIn(){ return !!this.token; },
  async call(path, opts){
    opts = opts||{};
    const headers = {'Content-Type':'application/json'};
    if(this.token) headers['Authorization'] = 'Bearer '+this.token;
    let res, json=null;
    /* v228: a slow/hung fetch used to never settle, so the login button
       stayed on "Logging in…" and the commission card stayed on
       "Loading…" forever (Render cold start + slow dashboard loads).
       25s cap: fail fast with a clear message instead of hanging. */
    const _ctl = (typeof AbortController!=='undefined') ? new AbortController() : null;
    const _to = _ctl ? setTimeout(()=>{ try{ _ctl.abort(); }catch(e){} }, 25000) : null;
    try{
      res = await fetch(path, {method: opts.method||'GET', headers, body: opts.body?JSON.stringify(opts.body):undefined, signal: _ctl?_ctl.signal:undefined});
      const txt = await res.text();
      try{ json = JSON.parse(txt); }catch(e){}
    }catch(e){
      if(_ctl && _ctl.signal && _ctl.signal.aborted) throw new Error('Request timed out. Please try again.');
      throw new Error('Network error. Please check your connection.');
    }finally{ if(_to) clearTimeout(_to); }
    if(json && json.success===false) throw new Error(json.message||'Request failed.');
    if(!res.ok) throw new Error((json&&json.message)||('Request failed ('+res.status+').'));
    /* Unwrapped endpoints (manual matches, auto matches) return the raw
       body with no .data envelope — return the body itself instead of
       undefined, or every such caller reads a phantom failure. */
    return json ? (json.data!==undefined ? json.data : json) : null;
  }
};
$('#searchBtn').onclick=()=>toast('Demo search — try the Sports A–Z page');
try{ applyTheme(); }catch(e){}
/* v184: live mode resets to show-all on every page load — clear the stored flag at boot so a phone can never get stuck on the live-only home. The toggle still works inside a session. */
try{ localStorage.setItem('scorevault_live','0'); }catch(e){}
try{ applyLiveMode(); }catch(e){}
try{ const _tb=document.getElementById('themeBtn'); if(_tb) _tb.onclick=function(){ toggleTheme(); }; const _lb=document.getElementById('liveBtn'); if(_lb) _lb.onclick=function(){ toggleLiveMode(); }; }catch(e){}
try{ renderSlip(); }catch(e){}
try{ render(); }catch(e){}
try{ bootLive(); }catch(e){}
try{ saMsgPollStart(); }catch(e){}
try{ syncHeader(); }catch(e){}
setTimeout(()=>{ try{ bootExtraSports(); }catch(e){} }, 4000);

function fmtGHS(n){ return 'GH₵ '+Number(n||0).toLocaleString('en-GH',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function balSym(){ const cc=String((BAPI.user||{}).country||'').toUpperCase(); return (cc==='NG'||cc.includes('NIGERIA'))?'₦':'GH₵'; }
function fmtBal(n){ const cc=String((BAPI.user||{}).country||'').toUpperCase(); return fmtCur(n,(cc==='NG'||cc.includes('NIGERIA'))?'NGN':'GHS'); }

/* ---------- header auth state ---------- */
function syncHeader(){
  const hr = document.querySelector('.hdr-right');
  if(!hr) return;
  const u = BAPI.user;
  if(u && BAPI.token){
    const bal = localStorage.getItem('scorevault_bal');
    hr.innerHTML = `<a class="hdr-bal" href="#/wallet" title="My Wallet">${fmtBal(bal||0)}</a>
      <a class="hdr-acc" href="#/account" title="My Account"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg></a>`;
  } else {
    hr.innerHTML = `<button class="hdr-search" id="searchBtn" aria-label="Search"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></button>
      <a class="btn-login" href="#/login">Login</a>
      <a class="btn-signup" href="#/register">Sign Up</a>`;
    const sb=document.getElementById('searchBtn'); if(sb) sb.onclick=()=>toast('Demo search — try the Sports A–Z page');
  }
  refreshBalance();
}
async function refreshBalance(){
  if(!BAPI.loggedIn) return;
  try{
    const w = await BAPI.call('/api/wallet');
    localStorage.setItem('scorevault_bal', w.balance);
    const hb=document.querySelector('.hdr-bal'); if(hb) hb.textContent=fmtBal(w.balance);
    const ab=document.getElementById('acctBal'); if(ab) ab.textContent=fmtBal(w.balance);
    const wb=document.getElementById('walletBal'); if(wb) wb.textContent=fmtBal(w.balance);
  }catch(e){}
}
function requireLogin(){
  if(!BAPI.loggedIn){ location.hash='#/login'; toast('Please log in first.'); return false; }
  return true;
}

/* ---------- login ---------- */
/* v232: visible login error line. toast() is a disabled stub, so a failed
   login showed nothing on screen — the error now renders inline under the
   Login button. loginErr('') clears it (typing, or a fresh attempt). */
function loginErr(msg){
  const el=document.getElementById('liErr'); if(!el) return;
  if(msg){ el.textContent=msg; el.style.display=''; }
  else { el.textContent=''; el.style.display='none'; }
}
function staffDash(role){ return role==='ADMIN' ? '#/admin' : role==='SUPER_ADMIN' ? '#/super-admin' : role==='SITE_OWNER' ? '#/site-owner' : null; }
function afterAuthGo(fallback){ location.hash = staffDash((BAPI.user||{}).role) || fallback; }
async function doLogin(){
  const idEl=document.getElementById('liPhone'), pwEl=document.getElementById('liPass');
  const btn=document.getElementById('liBtn');
  const identifier=normEmail(idEl.value), password=pwEl.value||'';
  if(!identifier||!password) return;
  if(!validEmail(identifier)){ loginErr('Enter a valid email address.'); return; }
  loginErr('');
  btn.disabled=true; btn.textContent='Logging in…';
  try{
    const data=await BAPI.call('/api/auth/login',{method:'POST',body:{email:identifier,password}});
    BAPI.setSession(data.accessToken, data.user);
    toast('Welcome back, '+(data.user.firstName||'player')+'!');
    location.hash = staffDash(data.user.role) || '#/';
  }catch(e){
    const m=e.message||'';
    loginErr((m==='Invalid credentials'||m==='Request failed (401)'||m.includes('401'))?'Invalid email or password. Please try again.':(m||'Login failed.'));
    btn.disabled=false; btn.textContent='Login';
  }
}
// header quick-login (auth shell top bar)
async function doHeaderLogin(){
  const wrap=document.querySelector('.spb-hlogin'); if(!wrap) return;
  const [idEl,pwEl]=wrap.querySelectorAll('input');
  const identifier=normEmail(idEl.value), password=pwEl.value||'';
  if(!identifier||!password){ toast('Enter your mobile number and password.'); return; }
  try{
    const data=await BAPI.call('/api/auth/login',{method:'POST',body:{email:identifier,password}});
    BAPI.setSession(data.accessToken, data.user);
    toast('Welcome back!');
    location.hash = staffDash(data.user.role) || '#/';
  }catch(e){ const m=e.message||''; toast((m==='Invalid credentials'||m==='Request failed (401)'||m.includes('401'))?'Invalid email or password. Please try again.':(m||'Login failed.')); }
}

/* ---------- register (SportyBet 3-step, real OTP) ---------- */
let regEmail='';
async function regToStep2(){
  const phone=(document.getElementById('rgPhone').value||'').replace(/\D/g,'');
  const pass=document.getElementById('rgPass').value||'';
  if(phone.length<9||pass.length<6) return;
  regPhone=phone; window._regPass=pass;
  const btn=document.getElementById('rgBtn1'); btn.disabled=true; btn.textContent='Sending code…';
  try{
    await BAPI.call('/api/auth/otp/send',{method:'POST',body:{phone:regNatNum()}});
    regStep=2; document.getElementById('regBody').innerHTML=regStepHTML();
    setTimeout(()=>document.getElementById('otp0').focus(),50);
  }catch(e){
    toast(e.message||'Could not send code.');
    btn.disabled=false; btn.textContent='Create New Account';
  }
}
async function regVerifyOtp(){
  const code=[0,1,2,3,4,5].map(i=>document.getElementById('otp'+i).value).join('');
  if(code.length<6) return;
  try{
    await BAPI.call('/api/auth/otp/verify',{method:'POST',body:{phone:regNatNum(),code}});
    regStep=3; document.getElementById('regBody').innerHTML=regStepHTML();
  }catch(e){
    toast(e.message||'Incorrect code.');
    document.querySelectorAll('.spb-otp input').forEach(x=>{x.value='';x.style.borderColor='var(--red)'});
    document.getElementById('otp0').focus();
  }
}
function regStepHTML(){
  if(regStep===1) return `${regStepsBar()}
  ${inviteFromUrl()?'<div class="spb-rule" style="background:#fdf6e7;border:1px solid #f0dfae;border-radius:10px;padding:10px 12px">You are registering with an admin invite — your account will be created as an administrator.</div>':''}
  <div class="spb-rule">Your password must be at least 6 characters long.</div>
  <div class="spb-field"><select id="rgCountry" onchange="regCountrySel(this)"><option value="">Select your country</option><option value="GH"${regCountry==='GH'?' selected':''}>Ghana</option><option value="NG"${regCountry==='NG'?' selected':''}>Nigeria</option></select></div>
  <div class="spb-field has-prefix"><span class="spb-prefix" id="rgPrefix">${regCountry==='NG'?'+234':'+233'}</span><input id="rgPhone" inputmode="numeric" placeholder="Mobile Number" oninput="regCheck1()"/></div>
  <div class="spb-field"><input id="rgPass" type="password" placeholder="Set Password (at least 6 characters)" oninput="regCheck1()"/><span class="spb-eye" onclick="togglePw('rgPass',this)">${EYE_SVG}</span></div>
  <button id="rgBtn1" class="spb-btn" disabled onclick="regToStep2()">Create New Account</button>
  <div class="spb-terms">By creating an account, you agree to our <a href="#/terms">Terms &amp; Conditions</a> and confirm that you are at least 18 years old and all information given is true.</div>`;
  if(regStep===2) return `${regStepsBar()}
  <div class="spb-rule">Enter the 6-digit code sent to <b>${regDial()} ${regNatNum().slice(1)}</b></div>
  <div class="spb-otp">${[0,1,2,3,4,5].map(i=>`<input id="otp${i}" inputmode="numeric" maxlength="1" autocomplete="off" oninput="otpNext(${i},this)" onkeydown="otpBack(${i},event,this)"/>`).join('')}</div>
  <button class="spb-btn" onclick="regVerifyOtp()">Verify</button>
  <div class="spb-terms"><a href="javascript:void(0)" onclick="regToStep2()">Resend code</a></div>`;
  if(regStep===3) return `${regStepsBar()}
  <div class="spb-rule">Almost done — tell us who you are.</div>
  <div class="spb-field"><input id="rgFirst" placeholder="First Name" oninput="regCheck3()"/></div>
  <div class="spb-field"><input id="rgLast" placeholder="Last Name" oninput="regCheck3()"/></div>
  <div class="spb-field"><input id="rgEmail" type="email" placeholder="Email Address" oninput="regCheck3()"/></div>
  <div class="spb-field"><input id="rgDob" type="date" oninput="regCheck3()" style="padding-right:14px"/></div>
  <button id="rgBtn3" class="spb-btn" disabled onclick="regFinish()">Complete Registration</button>`;
  const first=(document.getElementById('rgFirst')||{value:'Player'}).value||'Player';
  return `<div style="text-align:center;padding:16px 0 8px">
  <div style="width:64px;height:64px;border-radius:50%;background:#F2C230;color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto 16px"><i class="msr" style="font-size:32px">&#xE5CA;</i></div>
  <h2 style="margin:0 0 8px;font-size:20px">Account created!</h2>
  <p style="color:#666;font-size:14px;margin:0 0 22px">Welcome to ScoreVault, ${first}. <b style="color:#E10600">GH₵ 100.00</b> welcome bonus has been credited to your wallet.</p>
  <button class="spb-btn" onclick="afterAuthGo('#/')">Start Betting</button></div>`;
}
function regCheck3(){
  const ok=(document.getElementById('rgFirst').value||'').trim() && (document.getElementById('rgLast').value||'').trim()
    && /.+@.+\..+/.test(document.getElementById('rgEmail').value||'') && document.getElementById('rgDob').value;
  document.getElementById('rgBtn3').disabled=!ok;
}
async function regFinish(){
  const first=(document.getElementById('rgFirst').value||'').trim();
  const last=(document.getElementById('rgLast').value||'').trim();
  const email=normEmail(document.getElementById('rgEmail').value);
  const btn=document.getElementById('rgBtn3'); btn.disabled=true; btn.textContent='Creating account…';
  try{
    const invTok=inviteFromUrl();
    const data=await BAPI.call('/api/auth/register',{method:'POST',body:{
      email, password:window._regPass, firstName:first, lastName:last,
      phone:regNatNum(), country:regCountry||'GH',
      ...(invTok?{inviteToken:invTok}:{})
    }});
    BAPI.setSession(data.accessToken, data.user);
    regStep=4; document.getElementById('regBody').innerHTML=regStepHTML();
    refreshBalance();
  }catch(e){
    toast(e.message||'Registration failed.');
    btn.disabled=false; btn.textContent='Complete Registration';
  }
}
function doLogout(){
  BAPI.clear();
  toast('Logged out.');
  location.hash='#/';
}

/* ---------- account / wallet / transactions (real data) ---------- */
function pgAccount(){
  if(!requireLogin()) return '';
  const u=BAPI.user||{};
  const ic={
    wallet:'<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M16 13h.01M3 7l2-3h14l2 3"/></svg>',
    user:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6"/></svg>',
    headset:'<svg viewBox="0 0 24 24"><path d="M4 13a8 8 0 0 1 16 0"/><rect x="3" y="13" width="4" height="7" rx="2"/><rect x="17" y="13" width="4" height="7" rx="2"/></svg>',
    heart:'<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z"/></svg>',
    hist:'<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 3"/></svg>',
    out:'<svg viewBox="0 0 24 24"><path d="M14 4H6v16h8"/><path d="M10 12h11M18 8l3 4-3 4"/></svg>',
    gear:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/></svg>',
    eye:'<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>',
    ticket:'<svg viewBox="0 0 24 24"><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v2M14 11v2M14 16v2"/></svg>',
    gift:'<svg viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="4"/><path d="M5 12v8h14v-8M12 8v12M12 8S8 8 6 6a2 2 0 0 1 3-2c1 1 3 4 3 4zm0 0s4 0 6-2a2 2 0 0 0-3-2c-1 1-3 4-3 4z"/></svg>',
    dep:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
    wd:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>',
    shield:'<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>'
  };
  const name=((u.firstName||'')+' '+(u.lastName||'')).trim()||'ScoreVault Member';
  const rows=[
    ['#/my-bets','ticket','My Bets','Open & settled'],
    ['#/wallet','wallet','My Wallet','Balance & history'],
    ['#/profile','user','Profile',(u.phone||u.email||'')],
    ['#/transactions','hist','Transaction History',''],
    ['#/promotions','gift','Promotions',''],
    ['#/help','headset','Customer Service','Online 24/7'],
  ];
  if(u.role==='SITE_OWNER') rows.splice(1,0,['#/site-owner','shield','Site Owner Panel','Whole platform']);
  else if(u.role==='SUPER_ADMIN') rows.splice(1,0,['#/super-admin','shield','Super Admin Panel','Your branch']);
  else if(u.role==='ADMIN') rows.splice(1,0,['#/admin','shield','Admin Panel','Manage platform']);
  rows.push(['js:doLogout()','out','Log Out','']);
  const row=r=> r[0].indexOf('js:')===0
    ? `<div class="arow" onclick="${r[0].slice(3)}"><span class="aico">${ic[r[1]]}</span><span class="alab${r[2]==='Log Out'?' bold':''}">${r[2]}</span>${r[3]?`<span class="asub">${r[3]}</span>`:''}<span class="arr">›</span></div>`
    : `<a class="arow" href="${r[0]}"><span class="aico">${ic[r[1]]}</span><span class="alab">${r[2]}</span>${r[3]?`<span class="asub">${r[3]}</span>`:''}<span class="arr">›</span></a>`;
  setTimeout(refreshBalance,50); setTimeout(accLoadReferral,50);
  return `<style>.hdr{display:none!important}.acct-hero{padding-top:calc(env(safe-area-inset-top) + 26px)!important}</style><div class="acct-hero"><div class="wrap" style="max-width:600px">
    <div class="acct-top"><span class="acct-ava">${ic.user}</span>
      <div><div class="acct-name">${name} <span>›</span></div><div class="acct-sub">${u.phone||''} · ${u.role||'USER'}</div></div>
      <button class="acct-gear" onclick="location.hash='#/profile'">${ic.gear}</button>
    </div>
    <div class="acct-bal"><span>Total Balance</span><div class="acct-amt"><b id="acctBal">…</b><button onclick="toggleBal()">${ic.eye}</button></div></div>
    <div class="acct-btns">
      <a href="#/deposit" class="acct-dep">${ic.dep} Deposit</a>
      <a href="#/withdraw" class="acct-wd">${ic.wd} Withdraw</a>
    </div>
  </div></div>
  <div class="wrap" style="max-width:600px"><div id="accRefCard" style="margin:12px 12px 0"></div></div>
  <div class="acct-menu"><div class="wrap" style="max-width:600px">${rows.map(row).join('')}</div></div>
  <div class="acct-menu"><div class="wrap" style="max-width:600px">
    <div class="arow" onclick="toggleTheme()"><span class="aico"><svg viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg></span><span class="alab">Dark mode</span><span class="asub">Whole site</span><span class="asw${themeIsDark()?' on':''}" id="acctThemeState"><i></i></span></div>
    <div class="arow" onclick="toggleLiveMode()"><span class="aico"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/></svg></span><span class="alab">Live mode</span><span class="asub">In-play matches only</span><span class="asw${liveModeOn()?' on':''}" id="acctLiveState"><i></i></span></div>
  </div></div>
  <div class="wrap" style="max-width:600px"><div id="installCard" style="margin:16px 12px 24px">${installCardHTML()}</div></div>`;
}
/* v217: one-time referral-code set (Account page). A general user types an
   SA/admin referral code once and joins that SA. After that the card shows
   the code + the SA, and the input is gone for good. */
async function accLoadReferral(){
  const box=document.getElementById('accRefCard'); if(!box) return;
  const u=BAPI.user||{};
  if(u.role && u.role!=='USER'){ box.innerHTML=''; return; }
  let st=null;
  try{ const r=await BAPI.call('/api/users/me/referral'); st=r.data||r; }catch(e){ st=null; }
  const has=(st&&st.hasReferral)||u.hasReferral===true;
  const code=st&&st.referralCode?st.referralCode:'';
  const admin=st&&st.adminName?st.adminName:'';
  const defTab=has?'my':'set';
  box.innerHTML='<div style="background:#fff;border:1px solid #e8e8ec;border-radius:14px;overflow:hidden">'
    +'<div style="display:flex;border-bottom:1px solid #e8e8ec">'
    +'<button onclick="refTab(\'set\')" data-reftab="set" style="flex:1;padding:11px 8px;border:none;background:'+(defTab==='set'?'#E10600':'#fff')+';color:'+(defTab==='set'?'#fff':'#6f7280')+';font-size:13px;font-weight:800;cursor:pointer">Set Code</button>'
    +'<button onclick="refTab(\'my\')" data-reftab="my" style="flex:1;padding:11px 8px;border:none;background:'+(defTab==='my'?'#E10600':'#fff')+';color:'+(defTab==='my'?'#fff':'#6f7280')+';font-size:13px;font-weight:800;cursor:pointer">My Code</button>'
    +'</div>'
    +'<div id="refTab-set" style="padding:14px;'+(defTab==='set'?'':'display:none')+'">'
    +(has
      ?'<div style="font-size:13px;color:#6f7280">Your referral code is already set and cannot be changed.</div>'
      :'<div style="font-size:12.5px;color:#6f7280;margin-bottom:10px">Enter the code your super admin gave you. You can only set it once, and you need it before you can deposit.</div>'
      +'<div style="display:flex;gap:8px"><input id="accRefInput" placeholder="e.g. PBLVEG9F" style="flex:1;min-width:0;border:1px solid #d8dce3;border-radius:10px;padding:11px 12px;font-size:15px;font-weight:700;letter-spacing:2px;text-transform:uppercase" maxlength="8"/>'
      +'<button onclick="accSaveReferral()" style="flex:none;background:#E10600;color:#fff;border:none;border-radius:10px;padding:11px 16px;font-size:14px;font-weight:800;cursor:pointer">Save</button></div>'
      +'<div id="accRefMsg" style="font-size:12.5px;margin-top:8px;min-height:16px"></div>')
    +'</div>'
    +'<div id="refTab-my" style="padding:14px;'+(defTab==='my'?'':'display:none')+'">'
    +(has
      ?'<b style="font-size:13px;color:#E10600">Referral code set \u2713</b>'
      +(code?'<div style="font-size:22px;font-weight:900;letter-spacing:3px;color:#E10600;margin-top:4px">'+esc(code)+'</div>':'')
      +(admin?'<div style="font-size:12.5px;color:#4a5a50;margin-top:2px">You are under '+esc(admin)+'</div>':'')
      +'<div style="font-size:12px;color:#6f7280;margin-top:4px">You can deposit. Your referral code cannot be changed.</div>'
      :'<div style="font-size:13px;color:#6f7280">You haven\'t set a referral code yet. Go to the Set Code tab and enter the code your super admin gave you.</div>')
    +'</div></div>';
}
/* v219: referral-card tab switcher (Set Code / My Code). */
function refTab(tab){
  const s=document.getElementById('refTab-set');
  const m=document.getElementById('refTab-my');
  if(s) s.style.display=(tab==='set'?'':'none');
  if(m) m.style.display=(tab==='my'?'':'none');
  document.querySelectorAll('[data-reftab]').forEach(b=>{
    const on=b.dataset.reftab===tab;
    b.style.background=on?'#E10600':'#fff';
    b.style.color=on?'#fff':'#6f7280';
  });
}
async function accSaveReferral(){
  const inp=document.getElementById('accRefInput'); const msg=document.getElementById('accRefMsg');
  const code=(inp?inp.value:'').trim().toUpperCase();
  if(!code){ if(msg){ msg.style.color='#fd002e'; msg.textContent='Enter a referral code.'; } return; }
  if(msg){ msg.style.color='#6f7280'; msg.textContent='Saving\u2026'; }
  try{
    const r=await BAPI.call('/api/users/me/referral',{method:'POST',body:{referralCode:code}});
    const d=r.data||r;
    if(d&&d.user){ try{ BAPI.setSession(BAPI.token, d.user); }catch(e){ if(BAPI.user) BAPI.user.hasReferral=true; } }
    else if(BAPI.user) BAPI.user.hasReferral=true;
    accLoadReferral();
  }catch(e){
    const m=(e&&e.message)||'Could not save the code. Check it and try again.';
    if(msg){ msg.style.color='#fd002e'; msg.textContent=m; }
  }
}
function isInstalledPWA(){
  return !!window._installAccepted
    || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    || window.navigator.standalone === true;
}
function installCardHTML(){
  if(isInstalledPWA()){
    return `<div style="background:linear-gradient(135deg,#E10600,#E10600);border-radius:16px;padding:16px;display:flex;gap:12px;align-items:center;color:#fff;box-shadow:0 6px 18px rgba(225,6,0,0.35)">
      <img src="/icons/icon-192.png" alt="" style="width:52px;height:52px;border-radius:14px;flex:none"/>
      <div style="flex:1;min-width:0"><b style="display:block;font-size:15px">ScoreVault installed</b>
      <span style="font-size:12px;opacity:.85">You're running the app from your home screen.</span></div>
      <span style="font-size:22px;color:#ffd34d">✓</span></div>`;
  }
  return `<div style="background:linear-gradient(135deg,#E10600,#E10600);border-radius:16px;padding:16px;color:#fff;box-shadow:0 6px 18px rgba(225,6,0,0.35)">
    <div style="display:flex;gap:12px;align-items:center">
      <img src="/icons/icon-192.png" alt="" style="width:52px;height:52px;border-radius:14px;flex:none"/>
      <div style="flex:1;min-width:0"><b style="display:block;font-size:15px">Install ScoreVault</b>
      <span style="font-size:12px;opacity:.85">One tap on your home screen. Faster, fullscreen, always ready.</span></div>
    </div>
    <button onclick="installApp()" style="width:100%;margin-top:12px;background:#ffd34d;color:#E10600;border:none;border-radius:10px;padding:12px;font-size:14px;font-weight:800;cursor:pointer">Install App</button>
    <div id="installHow" hidden style="margin-top:12px;background:rgba(0,0,0,.22);border-radius:10px;padding:12px;font-size:12.5px;line-height:1.6">
      <b style="color:#ffd34d">How to install</b><br/>
      iPhone (Safari): tap <b>Share</b> at the bottom, then <b>Add to Home Screen</b>.<br/>
      Android (Chrome): tap the <b>menu</b> at the top right, then <b>Add to Home Screen</b> or <b>Install app</b>.<br/>
      The green 7 icon will appear on your home screen like any other app.
    </div></div>`;
}
// Gateway console logging: every step of the deposit flow logs
// to the browser console so a failed deposit can be traced from the phone.
// Phone is masked (first 3 + last 3); no keys are ever logged.
function zpLog(){ try{ console.log.apply(console, ['[Gateway]'].concat([].slice.call(arguments))); }catch(e){} }
function zpMask(ph){ ph=String(ph||''); return ph.length>=7 ? ph.slice(0,3)+'\u2022\u2022\u2022\u2022'+ph.slice(-3) : '\u2022\u2022\u2022'; }
function zpTick(t0){ const el=Math.max(0,Math.round((Date.now()-t0)/1000)); const mm=String(Math.floor(el/60)).padStart(2,'0'), ss=String(el%60).padStart(2,'0'); const pct=Math.min(100,el/300*100); document.querySelectorAll('.zp-timer').forEach(e=>{ e.textContent=mm+':'+ss+' elapsed \u00b7 up to 5 minutes'; }); document.querySelectorAll('.zp-bar').forEach(e=>{ e.style.width=pct+'%'; }); }
function zpSendingHTML(amt){ const a=(amt!=null&&amt>0)?fmtGHS(Number(amt)):''; return '<div class="dep-pending">'
    +'<div class="zp-anim"><div class="zp-ring"></div><div class="zp-ring zp-ring2"></div>'
    +'<div class="zp-phone"><div class="zp-phone-screen">'+(a?'<div class="zp-amt">'+esc(a)+'</div>':'<div class="zp-amt">MoMo</div>')+'<div class="zp-sub">Sending the prompt<br>to your phone</div>'
    +'</div></div></div>'
    +'<b>Sending the prompt…</b><p>The MoMo prompt is on its way to your phone.</p>'
    +'<div class="zp-timer">This usually takes a few seconds</div>'
    +'</div>'; }
function zpWaitHTML(amt){ const a=(amt!=null&&amt>0)?fmtGHS(Number(amt)):''; return '<div class="dep-pending">'+'<div class="zp-anim"><div class="zp-ring"></div><div class="zp-ring zp-ring2"></div>'+'<div class="zp-phone"><div class="zp-phone-screen">'+(a?'<div class="zp-amt">'+esc(a)+'</div>':'<div class="zp-amt">MoMo</div>')+'<div class="zp-sub">Approve with your<br>MoMo PIN</div>'+'</div></div></div>'+'<b>Check your phone</b><p>Approve the payment with your MoMo PIN.</p>'+'<div class="zp-progress"><div class="zp-bar"></div></div>'+'<div class="zp-timer">00:00 elapsed \u00b7 up to 5 minutes</div>'+'<div class="zp-steps"><span class="zp-step done"><span class="zp-dot"></span>Prompt sent</span><span class="zp-step active"><span class="zp-dot"></span>Waiting for approval</span><span class="zp-step"><span class="zp-dot"></span>Credited</span></div>'+'</div>'; }
window.addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); window._installPrompt=e; zpLog('install prompt ready'); });
async function installApp(){
  const p = window._installPrompt;
  if(p){
    try{ await p.prompt(); const ch = await p.userChoice; window._installPrompt = null; if(ch && ch.outcome === 'accepted') window._installAccepted = true; }
    catch(e){}
    const slot = document.getElementById('installCard'); if(slot) slot.innerHTML = installCardHTML();
    return;
  }
  const how = document.getElementById('installHow'); if(how) how.hidden = !how.hidden;
}
function pgProfile(){
  if(!requireLogin()) return '';
  setTimeout(pfBoot,60);
  const u=BAPI.user||{};
  const name=((u.firstName||'')+' '+(u.lastName||'')).trim();
  const initials=(name?name.split(/\s+/).map(x=>x[0]).join('').slice(0,2):(u.email||'7U').slice(0,2)).toUpperCase();
  const role=String(u.role||'USER').replace(/_/g,' ');
  const drow=(l,v)=>'<div class="pf-row"><span>'+l+'</span><b>'+v+'</b></div>';
  return '<div class="wrap" style="max-width:560px;padding-top:14px">'
  +'<div class="pf-hero"><div class="pf-ava">'+initials+'</div><div class="pf-hinfo"><b>'+(name||'ScoreVault Member')+'</b><span>'+(u.email||'')+'</span><div class="pf-pills"><em class="pf-role">'+role+'</em><em class="pf-active">\u25CF Active</em></div></div></div>'
  +'<div class="pf-sec">Account details</div>'
  +'<div class="card pf-card">'
  + drow('Full name', name||'Not set')
  + drow('Email address', u.email||'—')
  + drow('Phone number', u.phone||'Not set')
  + drow('Country', u.country==='NG'?'Nigeria':u.country==='GH'?'Ghana':(u.country||'Not set'))
  + drow('Currency', '<span id="pfCur">...</span>')
  + drow('Wallet balance', '<span id="pfBal">...</span>')
  + drow('Account ID', u.id?String(u.id).slice(0,8).toUpperCase():'—')
  + drow('Account type', role)
  +'</div>'
  +'<div class="pf-sec">Country</div>'
  +'<div class="card"><div class="field"><label>Your country</label><select id="pfCountry"><option value="GH"'+(u.country==='GH'?' selected':'')+'>Ghana</option><option value="NG"'+(u.country==='NG'?' selected':'')+'>Nigeria</option></select></div>'
  +'<div style="font-size:12px;color:#9a9ba2;margin-bottom:10px">Your country is set on your account. You can change it here any time.</div>'
  +'<button class="btn-red" onclick="saveCountry()">Save Country</button></div>'
  +'<div class="pf-sec">Edit name</div>'
  +'<div class="card"><div class="field"><label>First name</label><input id="pfFirst" value="'+(u.firstName||'')+'"/></div>'
  +'<div class="field"><label>Last name</label><input id="pfLast" value="'+(u.lastName||'')+'"/></div>'
  +'<button class="btn-red" onclick="saveProfile()">Save Changes</button></div></div>';
}
async function saveCountry(){
  const sel=document.getElementById('pfCountry');
  const c=sel?sel.value:'';
  if(!c){ toast('Pick a country.'); return; }
  try{
    const u=await BAPI.call('/api/users/me',{method:'PATCH',body:{country:c}});
    const cur=BAPI.user||{}; BAPI.setSession(BAPI.token, Object.assign(cur,{country:(u&&u.country)||c}));
    toast('Country updated.');
    render();
  }catch(e){ toast(e.message||'Could not update country.'); }
}
async function pfBoot(){
  try{
    const me=await BAPI.call('/api/users/me');
    const d=me.data||me; const usr=d.user||{}, wal=d.wallet||{};
    if(usr&&usr.id){ const cur=BAPI.user||{}; BAPI.setSession(BAPI.token, Object.assign({},cur,usr)); }
    const c=document.getElementById('pfCur'); if(c) c.textContent=wal.currency||'GHS';
    const b=document.getElementById('pfBal'); if(b) b.textContent=fmtCur(wal.balance||0, wal.currency||'GHS');
  }catch(e){}
}
async function saveProfile(){
  const first=document.getElementById('pfFirst').value.trim(), last=document.getElementById('pfLast').value.trim();
  if(!first||!last){ toast('Enter your first and last name.'); return; }
  try{
    const u=await BAPI.call('/api/users/me',{method:'PATCH',body:{firstName:first,lastName:last}});
    const cur=BAPI.user||{}; BAPI.setSession(BAPI.token, Object.assign(cur,{firstName:u.firstName,lastName:u.lastName}));
    toast('Profile updated.');
  }catch(e){ toast(e.message||'Could not save.'); }
}
function pgWallet(){
  if(!requireLogin()) return '';
  setTimeout(walletBoot,60);
  const eye='<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOff='<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10 6.2A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.6 6.6A16.6 16.6 0 0 0 2 12s3.5 6 10 6c1.5 0 2.9-.3 4.1-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  const dn='<svg viewBox="0 0 24 24"><path d="M12 4v12m0 0l-5-5m5 5l5-5"/><path d="M4 20h16"/></svg>';
  const up='<svg viewBox="0 0 24 24"><path d="M12 20V8m0 0l-5 5m5-5l5 5"/><path d="M4 4h16"/></svg>';
  return `<div class="wrap" style="max-width:560px;padding-top:14px">
  <div class="wal-hero">
    <div class="wal-top"><span>Total Balance</span><button class="wal-eye" id="walEyeBtn" onclick="walEye()" aria-label="Toggle balance">${eye}</button></div>
    <div class="wal-amt"><b id="walletBal">…</b></div>
    <div class="wal-actions">
      <a href="#/deposit" class="wal-dep">${dn}Deposit</a>
      <button class="wal-wd" onclick="toggleWdPanel()">${up}Withdraw</button>
    </div>
  </div>
  <div class="wal-panel" id="wdPanel" hidden>
    <div class="wal-panel-h"><b>Withdraw to MoMo</b><button onclick="toggleWdPanel(false)" aria-label="Close">✕</button></div>
    <div class="field"><label>Amount (GH₵)</label><input id="wdAmt" type="number" min="1" inputmode="decimal" placeholder="0.00"/></div>
    <div class="field" style="margin-bottom:0"><label>MoMo number</label><input id="wdPhone" inputmode="numeric" placeholder="05X XXX XXXX"/></div>
    <button id="wdBtn" class="btn-red" style="width:100%;margin-top:12px" onclick="wdInit()">Withdraw</button>
    <div id="wdMsg"></div>
    <div class="wal-note">Withdrawals are processed to your mobile money wallet.</div>
  </div>

  <div class="wal-sec-h"><b>Recent activity</b><a href="#/transactions">View all ›</a></div>
  <div class="wal-filters" id="walFilters">
    <button class="chip on" onclick="renderWalTx('all',this)">All</button>
    <button class="chip" onclick="renderWalTx('in',this)">Money in</button>
    <button class="chip" onclick="renderWalTx('out',this)">Money out</button>
  </div>
  <div class="card wal-tx" id="walletTx"><div class="wal-loading">Loading…</div></div>
  </div>`;
}
function fmtCompact(n){
  n=Number(n||0); const a=Math.abs(n);
  if(a>=1e6) return (n/1e6).toFixed(2)+'M';
  if(a>=1e3) return (n/1e3).toFixed(1)+'K';
  return String(Math.round(n));
}
let WAL_TXS=[], WAL_HIDE=false, WAL_BAL=0;
function walEye(){
  WAL_HIDE=!WAL_HIDE;
  const b=document.getElementById('walletBal');
  if(b) b.textContent=WAL_HIDE?balSym()+' ••••':fmtBal(WAL_BAL);
  const btn=document.getElementById('walEyeBtn');
  if(btn) btn.style.opacity=WAL_HIDE?'.55':'1';
}
async function walletBoot(){
  try{
    const w=await BAPI.call('/api/wallet');
    WAL_BAL=Number((w.data||w).balance||0);
    const el=document.getElementById('walletBal'); if(el) el.textContent=fmtBal(WAL_BAL);
    try{ localStorage.setItem('scorevault_bal', WAL_BAL); }catch(e){}
    try{ if(typeof refreshBalance==='function') refreshBalance(); }catch(e){}
  }catch(e){}
  try{
    const tx=await BAPI.call('/api/wallet/transactions?size=50');
    WAL_TXS=(tx.content||tx.data||tx||[]);
    const c=document.getElementById('walCount'); if(c) c.textContent=String(WAL_TXS.length);
    renderWalTx('all');
  }catch(e){
    const box=document.getElementById('walletTx');
    if(box) box.innerHTML='<div class="wal-loading">Could not load transactions.</div>';
  }
}
function txRow2(t){
  const amt=Number(t.amount||0);
  const kind=String(t.kind||'').toUpperCase();
  const dnIco='<svg viewBox="0 0 24 24"><path d="M12 4v12m0 0l-5-5m5 5l5-5"/><path d="M4 20h16"/></svg>';
  const upIco='<svg viewBox="0 0 24 24"><path d="M12 20V8m0 0l-5 5m5-5l5 5"/><path d="M4 4h16"/></svg>';
  const winIco='<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a3 3 0 0 0 3 5M17 6h3a3 3 0 0 1-3 5"/></svg>';
  const betIco='<svg viewBox="0 0 24 24"><path d="M4 8h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8z"/><path d="M4 8l2-4h12l2 4M9 12h6"/></svg>';
  let cls='tin', label='Transaction', icon=dnIco;
  if(kind==='DEPOSIT'||kind==='ADMIN_CREDIT'||kind==='ADJUSTMENT'){ cls='tin'; label=kind==='DEPOSIT'?'Deposit · MoMo':kind==='ADMIN_CREDIT'?'Admin credit':'Adjustment'; icon=dnIco; }
  else if(kind==='WITHDRAW'){ cls='tout'; label='Withdrawal'; icon=upIco; }
  else if(kind==='BET_WIN'||kind==='PAYOUT'||kind==='WELCOME_BONUS'||kind==='REFERRAL_COMMISSION'){ cls='twin'; label=kind==='BET_WIN'?'Winnings':kind==='PAYOUT'?'Payout':kind==='WELCOME_BONUS'?'Welcome bonus':'Referral bonus'; icon=winIco; }
  else if(kind==='BET_STAKE'||kind==='BET_CASHOUT_FULL'||kind==='BET_CASHOUT_PARTIAL'){ cls='tbet'; label=kind==='BET_STAKE'?'Bet placed':kind==='BET_CASHOUT_FULL'?'Cashout':'Partial cashout'; icon=betIco; }
  else if(kind){ label=kind.charAt(0)+kind.slice(1).toLowerCase().replace(/_/g,' '); }
  const md=t.metadata||{};
  let ctx='';
  if(kind==='BET_STAKE'&&md.selections) ctx=md.selections+' selection'+(Number(md.selections)>1?'s':'')+(md.totalOdds?' · @'+Number(md.totalOdds).toFixed(2):'');
  else if(kind==='WITHDRAW') ctx='Mobile Money';
  else if(kind==='DEPOSIT') ctx='MoMo deposit';
  else if(kind==='BET_WIN') ctx='Bet winnings';
  const st=String(t.status||'').toUpperCase();
  const pill=st&&st!=='COMPLETED'?'<em class="tx-pill '+(st==='FAILED'?'fail':'pend')+'">'+st+'</em>':'';
  const when=t.createdAt?new Date(t.createdAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  const sign=amt>=0?'+':'\u2212';
  return '<div class="txn"><div class="tx-ico '+cls+'">'+icon+'</div><div style="flex:1;min-width:0"><div>'+label+pill+'</div><small>'+(ctx?ctx+' · ':'')+when+'</small></div><div style="text-align:right;flex:none"><span class="'+(amt>=0?'pos':'neg')+'" style="font-variant-numeric:tabular-nums;white-space:nowrap">'+sign+fmtGHS(Math.abs(amt))+'</span>'+(t.balanceAfter!=null?'<span class="tx-bal">Bal '+fmtGHS(t.balanceAfter)+'</span>':'')+'</div></div>';
}
function renderWalTx(f, btn){
  if(btn){ document.querySelectorAll('#walFilters .chip').forEach(c=>c.classList.remove('on')); btn.classList.add('on'); }
  const box=document.getElementById('walletTx'); if(!box) return;
  let list=WAL_TXS;
  if(f==='in') list=list.filter(t=>Number(t.amount||0)>=0);
  if(f==='out') list=list.filter(t=>Number(t.amount||0)<0);
  box.innerHTML=list.length?list.slice(0,12).map(txRow2).join(''):'<div class="wal-loading">No transactions yet.</div>';
}
function toggleWdPanel(force){
  const p=document.getElementById('wdPanel'); if(!p) return;
  const show=typeof force==='boolean'?force:p.hidden;
  p.hidden=!show;
  if(show) p.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function txRow(t){
  const amt=Number(t.amount||0);
  const label={DEPOSIT:'Deposit · MoMo',WITHDRAW:'Withdrawal',BET_STAKE:'Bet placed',BET_WIN:'Winnings',WELCOME_BONUS:'Welcome bonus 🎉',REFERRAL_COMMISSION:'Referral bonus',ADJUSTMENT:'Adjustment',ADMIN_CREDIT:'Admin credit',BET_CASHOUT_FULL:'Cashout',BET_CASHOUT_PARTIAL:'Partial cashout',PAYOUT:'Payout'}[t.kind]||t.kind||'Transaction';
  const when=t.createdAt?new Date(t.createdAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  return `<div class="txn"><div>${label}<small>${when}</small></div><div class="${amt>=0?'pos':'neg'}">${amt>=0?'+':'−'}${fmtGHS(Math.abs(amt)).slice(0)}</div></div>`;
}
function pgTransactions(){
  if(!requireLogin()) return '';
  setTimeout(async()=>{
    try{
      const tx=await BAPI.call('/api/wallet/transactions?size=50');
      window._txAll=(tx.content||tx||[]);
      txRender('all');
    }catch(e){ const box=document.getElementById('txList'); if(box) box.innerHTML='<div class="card" style="padding:20px 14px;color:#9a9ba2;font-size:13px;text-align:center">Could not load transactions.</div>'; }
  },50);
  return '<div class="wrap" style="max-width:560px;padding-top:14px">'
  +'<div class="chips" id="txChips" style="margin-bottom:10px"><span class="chip on" onclick="txFilter(\'all\',this)">All</span><span class="chip" onclick="txFilter(\'in\',this)">Money In</span><span class="chip" onclick="txFilter(\'out\',this)">Money Out</span></div>'
  +'<div id="txSum"></div>'
  +'<div id="txList"><div class="card" style="padding:6px 14px"><div style="padding:14px;color:#9a9ba2;font-size:13px">Loading...</div></div></div></div>';
}
function txFilter(f,el){
  document.querySelectorAll('#txChips .chip').forEach(c=>c.classList.remove('on'));
  if(el) el.classList.add('on');
  txRender(f);
}
function txRender(f){
  const all=window._txAll||[];
  let list=all;
  if(f==='in') list=all.filter(t=>Number(t.amount||0)>=0);
  if(f==='out') list=all.filter(t=>Number(t.amount||0)<0);
  const sumEl=document.getElementById('txSum');
  if(sumEl){
    const tin=all.filter(t=>Number(t.amount||0)>=0).reduce((a,t)=>a+Number(t.amount||0),0);
    const tout=all.filter(t=>Number(t.amount||0)<0).reduce((a,t)=>a+Math.abs(Number(t.amount||0)),0);
    sumEl.innerHTML='<div class="tx-sum"><div class="in"><span>Money in</span><b>'+fmtGHS(tin)+'</b></div><div class="out"><span>Money out</span><b>'+fmtGHS(tout)+'</b></div></div>';
  }
  const box=document.getElementById('txList'); if(!box) return;
  if(!list.length){ box.innerHTML='<div class="card" style="padding:20px 14px;color:#9a9ba2;font-size:13px;text-align:center">No transactions yet.</div>'; return; }
  const dayLbl=d=>{
    const now=new Date(), y=new Date(now); y.setDate(now.getDate()-1);
    const same=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();
    return same(d,now)?'Today':same(d,y)?'Yesterday':d.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  };
  let html='', lastLbl=null;
  list.forEach((t,i)=>{
    const lbl=t.createdAt?dayLbl(new Date(t.createdAt)):'';
    const next=list[i+1];
    const nlbl=next&&next.createdAt?dayLbl(new Date(next.createdAt)):'';
    if(lbl!==lastLbl){ html+='<div class="tx-group">'+lbl+'</div><div class="card" style="padding:6px 14px;margin-bottom:4px">'; lastLbl=lbl; }
    html+=txRow2(t);
    if(nlbl!==lbl) html+='</div>';
  });
  box.innerHTML=html;
}

/* ---------- deposit via ShinobiPay (direct MoMo prompt) ---------- */
/* ---------- admin panel ---------- */
/* ---------- site-owner panel ---------- */
function pgSiteOwner(){
  const u=BAPI.user||{};
  if(!BAPI.loggedIn){ location.hash='#/login'; return ''; }
  if(u.role!=='SITE_OWNER'){ location.hash='#/'; return ''; }
  setTimeout(loadOwner,0);
  return `<div class="wrap" style="max-width:760px;padding-top:14px">
    <div class="adm-head">
      <div class="adm-ava"><svg viewBox="0 0 24 24" style="width:26px;height:26px;stroke:#f6d47c;fill:none;stroke-width:2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg></div>
      <div style="flex:1;min-width:0"><b>Site Owner Panel</b><span class="adm-role gold">SITE_OWNER</span><div class="adm-mail">${esc(u.email||'')}</div></div>
    </div>
    <div id="ownerMsg" style="font-size:13px;min-height:18px;margin:10px 2px"></div>
    <div id="ownerBody"><div class="adm-empty">Loading…</div></div>
  </div>`;
}
function ownerMsg(html){ const m=document.getElementById('ownerMsg'); if(m) m.innerHTML=html; }
async function loadOwner(){
  const body=document.getElementById('ownerBody'); if(!body) return;
  try{
    const d=await BAPI.call('/api/site-owner/dashboard');
    const rev=d.revenue||{};
    const branches=Array.isArray(d.branches)?d.branches:[];
    const stat=(label,val,sub)=>'<div class="card dash-stat"><b>'+val+'</b><small>'+label+'</small>'+(sub?'<span>'+sub+'</span>':'')+'</div>';
    const badge=(st)=> st==='ACTIVE'?'<span class="adm-role" style="background:#161616;color:#E10600">ACTIVE</span>':'<span class="adm-role" style="background:#fdecea;color:#b4232a">'+esc(st||'')+'</span>';
    const brow=(b)=>'<div class="sa-row" style="align-items:flex-start"><div style="flex:1;min-width:0"><b style="font-size:13.5px">'+esc(b.email||'')+'</b><div style="font-size:12px;color:var(--muted)">'+(b.commissionRate??'—')+'% commission · '+b.adminCount+' admins · '+b.userCount+' users</div><div id="owner-sa-'+b.id+'" style="margin-top:6px"></div></div><div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">'+badge(b.status)+'<button class="sad-btn ghost sm" onclick="ownerSaDetail(\''+b.id+'\')">Admins</button><button class="sad-btn ghost sm" onclick="ownerSaRate(\''+b.id+'\')">Rate</button>'+(b.status==='ACTIVE'?'<button class="sad-btn ghost sm" onclick="ownerSaToggle(\''+b.id+'\',false)">Deactivate</button>':'<button class="sad-btn ghost sm" onclick="ownerSaToggle(\''+b.id+'\',true)">Activate</button>')+'</div></div>';
    body.innerHTML=
      '<style>#owTabBar::-webkit-scrollbar{display:none}</style><div id="owTabBar" style="display:flex;gap:8px;flex-wrap:nowrap;overflow-x:auto;margin-bottom:12px;-webkit-overflow-scrolling:touch;scrollbar-width:none">'
      +'<button class="sad-btn solid sm" style="flex-shrink:0" id="owTabBtn-overview" onclick="ownerTab(\'overview\')">Overview</button>'
      +'<button class="sad-btn ghost sm" style="flex-shrink:0" id="owTabBtn-sas" onclick="ownerTab(\'sas\')">Super admins</button>'
      +'<button class="sad-btn ghost sm" style="flex-shrink:0" id="owTabBtn-admins" onclick="ownerTab(\'admins\')">Admins</button>'
      +'<button class="sad-btn ghost sm" style="flex-shrink:0" id="owTabBtn-users" onclick="ownerTab(\'users\')">Users</button>'
      +'<button class="sad-btn ghost sm" style="flex-shrink:0" id="owTabBtn-setup" onclick="ownerTab(\'setup\')">Gateways &amp; setup</button>'
      +'<button class="sad-btn ghost sm" style="flex-shrink:0" id="owTabBtn-payouts" onclick="ownerTab(\'payouts\')">Payouts</button>'
      +'<button class="sad-btn ghost sm" style="flex-shrink:0" id="owTabBtn-messages" onclick="ownerTab(\'messages\')">Messages</button>'
      +'</div>'
      +'<div id="owPane-overview">'
      +'<div class="adm-sec"><b>Platform overview</b></div>'
      +'<div class="dash-grid">'
      +stat('Total users',(d.totalUsers??0).toLocaleString(),'registered accounts')
      +stat('Admins',(d.totalAdmins??0).toLocaleString(),'across all branches')
      +stat('Super admins',(d.totalSuperAdmins??0).toLocaleString(),'branches on the platform')
      +stat('Deposits all-time',fmtGHS(rev.depositsAllTime||0),'all branches · GHS')
      +'</div>'
      +'<div id="owStats"><div class="adm-empty">Loading money stats…</div></div>'
      +'</div>'
      +'<div id="owPane-sas" style="display:none">'
      +'<div class="adm-sec"><b>Super admins — full data</b> <span style="font-size:11px;color:var(--muted)">— every branch, its money, its people</span></div>'
      +'<div class="adm-sec"><b>Add super admin</b></div>'
      +'<div class="card" style="padding:14px;margin-bottom:12px">'
      +'<div class="field" style="margin:0 0 8px"><label>Full name</label><input id="owName" placeholder="Kwame Mensah"/></div>'
      +'<div class="field" style="margin:0 0 8px"><label>Email</label><input id="owEmail" placeholder="name@example.com"/></div>'
      +'<div class="field" style="margin:0 0 8px"><label>Password</label><div class="pw-wrap"><input id="owPass" type="password" placeholder="Set a password"/><span class="spb-eye" title="Show password" onclick="togglePw(\'owPass\',this)">'+EYE_SVG+'</span></div></div>'
      +'<div class="field" style="margin:0 0 8px"><label>Commission rate %</label><input id="owRate" type="number" placeholder="e.g. 10"/></div>'
      +'<button class="sad-btn solid" style="width:100%" onclick="ownerCreateSa()">Create super admin</button>'
      +'<div id="owMsg" style="font-size:13px;margin-top:8px"></div></div>'
      +'<div id="owSaFilter" class="card" style="padding:12px 14px;margin-bottom:12px;display:flex;flex-direction:column;gap:8px"><input id="owSaSearch" placeholder="Search name or email…" oninput="ownerRenderSas()" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"/><select id="owSaSort" onchange="ownerRenderSas()" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="today">Sort: today\'s deposits</option><option value="users">Sort: most users</option><option value="alltime">Sort: all-time deposits</option><option value="name">Sort: name A–Z</option></select></div>'
      +'<div id="owSas"><div class="adm-empty">Loading…</div></div>'
      +'</div>'
      +'<div id="owPane-admins" style="display:none">'
      +'<div class="adm-sec"><b>Admins — full data</b> <span style="font-size:11px;color:var(--muted)">— and which super admin each one belongs to</span></div>'
      +'<div id="owAdminFilter" class="card" style="padding:12px 14px;margin-bottom:12px;display:flex;flex-direction:column;gap:8px"><input id="owAdminSearch" placeholder="Search name or email…" oninput="ownerRenderAdmins()" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"/><select id="owAdminSa" onchange="ownerRenderAdmins()" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="">All super admins</option><option value="__direct__">Owner-direct only</option></select><select id="owAdminSort" onchange="ownerRenderAdmins()" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="today">Sort: today\'s deposits</option><option value="users">Sort: most users</option><option value="name">Sort: name A–Z</option></select></div>'
      +'<div id="owAdmins"><div class="adm-empty">Loading…</div></div>'
      +'</div>'
      +'<div id="owPane-users" style="display:none">'
      +'<div class="adm-sec"><b>Users — everyone on the platform</b> <span style="font-size:11px;color:var(--muted)">— all branches, every role</span></div>'
      +'<div id="owUserFilter" class="card" style="padding:12px 14px;margin-bottom:12px;display:flex;flex-direction:column;gap:8px"><input id="owUserSearch" placeholder="Search name or email…" oninput="ownerUsersSearch()" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"/><select id="owUserRole" onchange="ownerUsersSearch()" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="">All roles</option><option value="USER">Players</option><option value="ADMIN">Admins</option><option value="SUPER_ADMIN">Super admins</option><option value="SITE_OWNER">Site owners</option></select></div>'
      +'<div id="owUserCount" style="font-size:12.5px;color:var(--muted);margin-bottom:8px"></div>'
      +'<div id="owUsers"><div class="adm-empty">Loading…</div></div>'
      +'<button id="owUsersMore" class="sad-btn ghost" style="width:100%;margin-top:6px;display:none" onclick="ownerUsersMore()">Load more</button>'
      +'</div>'
      +'<div id="owPane-setup" style="display:none">'
      +'<div class="adm-sec"><b>Cloudinary — proof uploads</b> <span style="font-size:11px;color:var(--muted)">— where deposit proof screenshots are saved</span></div>'
      +'<div id="owCloudinary"><div class="adm-empty">Loading…</div></div>'
      +'<div class="adm-sec"><b>Platform gateway keys</b> <span style="font-size:11px;color:var(--muted)">— the general keys for the whole platform</span></div>'
      +'<div id="owPlatformKeys"><div class="adm-empty">Loading…</div></div>'
      +'<div class="adm-sec"><b>Platform default gateway</b> <span style="font-size:11px;color:var(--muted)">— the gateway branches fall back to when they have no setting of their own</span></div>'
      +'<div id="owPlatformDefault"><div class="adm-empty">Loading…</div></div>'
      +'<div class="adm-sec"><b>Gateway requests</b> <span style="font-size:11px;color:var(--muted)">— super admins decide, you set</span></div>'
      +'<div id="owGwReq"><div class="adm-empty">Loading…</div></div>'
      +'<div class="adm-sec"><b>Branch gateways</b> <span style="font-size:11px;color:var(--muted)">— set a branch directly (supersedes any pending request)</span></div>'
      +'<div id="owGwBranches"><div class="adm-empty">Loading…</div></div>'
      +'</div>'
      +'<div id="owPane-payouts" style="display:none">'
      +'<div class="adm-sec"><b>Commission payouts</b> <span style="font-size:11px;color:var(--muted)">— pay super admins what they are owed</span></div>'
      +'<div id="owPayoutSummary"><div class="adm-empty">Loading…</div></div>'
      +'<div id="owPayoutAuto"><div class="adm-empty">Loading…</div></div>'
      +'<div class="adm-sec"><b>Payout requests</b></div>'
      +'<div id="owPayoutFilters" style="display:flex;gap:8px;flex-wrap:nowrap;overflow-x:auto;margin-bottom:12px;scrollbar-width:none"></div>'
      +'<div id="owPayouts"><div class="adm-empty">Loading…</div></div>'
      +'<div id="owPayoutResult" style="font-size:13px;margin-top:8px"></div>'
      +'</div>'
      +'<div id="owPane-messages" style="display:none">'
      +'<div class="adm-sec"><b>Messages to super admins</b> <span style="font-size:11px;color:var(--muted)">- broadcast to every super admin, they can reply</span></div>'
      +'<div id="owMsgPane"><div class="adm-empty">Loading...</div></div>'
      +'</div>';
  }catch(e){ body.innerHTML='<div class="adm-empty">'+esc(e.message||'Failed to load')+'</div>'; return; }
  ownerTab(window._owTab||'overview');
  ownerLoadGw(); ownerLoadStats(); ownerLoadSas(); ownerLoadAdmins(); ownerLoadUsers(true); ownerLoadPayouts(); ownerMessagesLoad();
}
/* Platform (general) keys — set by the site owner in the
   app, no server access needed. Used when a branch has NOT set its own
   key. Stored encrypted in the DB; only set/unset + last4 are ever shown. */
/* v241: backend-moved notice now lists ONLY the webhook URL(s) for the
   gateway(s) actually ACTIVE for this super admin (or the platform
   defaults for the owner) — never the all-four list. MANUAL / GMP /
   KORAPAY have no webhook URL, so nothing is listed for them; with no
   webhook-able gateway the banner shows the text only. */
function backendMovedNotice(codes){
  var WH={'CEDILINK':['CediLink','https://scorevault-api.vercel.app/api/webhooks/cedilink'],'DUOSEND':['DuoSend','https://scorevault-api.vercel.app/api/webhooks/duosend'],'AKWAPAY':['AkwaPay','https://scorevault-api.vercel.app/api/webhooks/akwapay'],'FLUTTERWAVE':['Flutterwave','https://scorevault-api.vercel.app/api/webhooks/flutterwave']};
  var seen={}, rows=[];
  (codes||[]).forEach(function(c){ var w=WH[String(c||'').toUpperCase()]; if(w&&!seen[w[0]]){ seen[w[0]]=1; rows.push(w[0]+' \u2014 '+w[1]); } });
  return '<div style="background:#fdf3e3;border:1px solid #f0dfae;border-radius:12px;padding:12px 14px;margin-bottom:12px">'
    +'<b style="color:#8a5a00">Backend moved \u2014 update your webhook URL</b>'
    +'<div style="font-size:12.5px;color:#5b4a1f;margin-top:4px">Our backend is now at https://scorevault-api.vercel.app. If you use your own gateway keys, update the webhook URL on your provider dashboard to the new address, or deposits will stop coming in.</div>'
    +(rows.length?'<div style="font-size:12.5px;margin-top:8px;color:#5b4a1f">New webhook URL'+(rows.length>1?'s':'')+':<br/>'+rows.join('<br/>')+'</div>':'')
    +'</div>';
}
async function ownerLoadPlatformKeys(){
  const el=document.getElementById('owPlatformKeys'); if(!el) return;
  let cd={secretKeySet:false,secretKeyLast4:null,webhookSecretSet:false};
  let ds={secretKeySet:false,secretKeyLast4:null,webhookSecretSet:false};
  try{ const r=await BAPI.call('/api/site-owner/gateway/platform-keys'); const d=r.data??r; cd=(d.cediLinkKeys||cd); ds=(d.duoSendKeys||ds); }catch(e){}
  let pd={ghGateway:'CEDILINK',ngGateway:'GMP'};
  try{ const r2=await BAPI.call('/api/site-owner/gateway/platform-default'); const dd=r2.data??r2; pd={ghGateway:dd.ghGateway||'CEDILINK',ngGateway:dd.ngGateway||'GMP'}; }catch(e){}
  el.innerHTML=backendMovedNotice([(pd.ghGateway==='GMP'?'AKWAPAY':pd.ghGateway),pd.ngGateway])+'<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<div style="display:flex;gap:10px;align-items:center"><div style="flex:none;width:36px;height:36px;border-radius:10px;background:#161616;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#E10600" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg></div><div style="flex:1;min-width:0"><b style="font-size:14px">CediLink</b> <span id="owCdKeyChip" style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:'+(cd.secretKeySet?'#161616;color:#E10600':'#fff7e0;color:#8a6d00')+'">'+(cd.secretKeySet?('Keys saved ····'+esc(cd.secretKeyLast4||'')):'No keys saved')+'</span><div style="font-size:12.5px;color:var(--muted);margin-top:2px">The general CediLink keys for the whole platform — used when a branch has not set its own.</div></div></div>'
    +'<div style="margin-top:10px"><div style="font-size:12px;color:var(--muted);margin-bottom:4px">Webhook URL</div><div style="display:flex;gap:8px"><input id="owCdWebhookUrl" readonly value="https://scorevault-api.vercel.app/api/webhooks/cedilink" style="flex:1;min-width:0;padding:10px;border:1px solid var(--line);border-radius:10px;background:#f4f4f6" /><button class="sad-btn ghost sm" style="flex:none" onclick="ownerCopyPlatformCediLinkWebhookUrl()">Copy</button></div></div>'
    +'<div style="margin-top:10px;position:relative"><input id="owCdSecretKey" type="password" autocomplete="off" placeholder="CediLink secret key (sk_…)" style="width:100%;box-sizing:border-box;padding:10px 44px 10px 10px;border:1px solid var(--line);border-radius:10px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'owCdSecretKey\',this)">'+EYE_SVG+'</span></div>'
    +'<div style="margin-top:10px;position:relative"><input id="owCdWebhookSecret" type="password" autocomplete="off" placeholder="CediLink webhook secret" style="width:100%;box-sizing:border-box;padding:10px 44px 10px 10px;border:1px solid var(--line);border-radius:10px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'owCdWebhookSecret\',this)">'+EYE_SVG+'</span></div>'
    +'<div style="display:flex;gap:8px;margin-top:10px"><button class="sad-btn solid sm" style="flex:1" onclick="ownerSavePlatformCediLinkKeys()">Save platform keys</button><button class="sad-btn ghost sm" style="flex:1" onclick="ownerRemovePlatformCediLinkKeys()">Use env key</button></div>'
    +'<div id="owCdKeysMsg" style="font-size:12.5px;margin-top:8px;color:var(--muted)"></div></div>'
    +'<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<div style="display:flex;gap:10px;align-items:center"><div style="flex:none;width:36px;height:36px;border-radius:10px;background:#161616;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#E10600" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg></div><div style="flex:1;min-width:0"><b style="font-size:14px">DuoSend</b> <span id="owDsKeyChip" style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:'+(ds.secretKeySet?'#161616;color:#E10600':'#fff7e0;color:#8a6d00')+'">'+(ds.secretKeySet?('Keys saved ····'+esc(ds.secretKeyLast4||'')):'No keys saved')+'</span><div style="font-size:12.5px;color:var(--muted);margin-top:2px">The general DuoSend keys for the whole platform — used when a branch has not set its own.</div></div></div>'
    +'<div style="margin-top:10px"><div style="font-size:12px;color:var(--muted);margin-bottom:4px">Webhook URL</div><div style="display:flex;gap:8px"><input id="owDsWebhookUrl" readonly value="https://scorevault-api.vercel.app/api/webhooks/duosend" style="flex:1;min-width:0;padding:10px;border:1px solid var(--line);border-radius:10px;background:#f4f4f6" /><button class="sad-btn ghost sm" style="flex:none" onclick="ownerCopyPlatformDuoSendWebhookUrl()">Copy</button></div></div>'
    +'<div style="margin-top:10px;position:relative"><input id="owDsSecretKey" type="password" autocomplete="off" placeholder="DuoSend secret key (sk_…)" style="width:100%;box-sizing:border-box;padding:10px 44px 10px 10px;border:1px solid var(--line);border-radius:10px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'owDsSecretKey\',this)">'+EYE_SVG+'</span></div>'
    +'<div style="margin-top:10px;position:relative"><input id="owDsWebhookSecret" type="password" autocomplete="off" placeholder="DuoSend webhook secret" style="width:100%;box-sizing:border-box;padding:10px 44px 10px 10px;border:1px solid var(--line);border-radius:10px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'owDsWebhookSecret\',this)">'+EYE_SVG+'</span></div>'
    +'<div style="display:flex;gap:8px;margin-top:10px"><button class="sad-btn solid sm" style="flex:1" onclick="ownerSavePlatformDuoSendKeys()">Save platform keys</button><button class="sad-btn ghost sm" style="flex:1" onclick="ownerRemovePlatformDuoSendKeys()">Use env key</button></div>'
    +'<div id="owDsKeysMsg" style="font-size:12.5px;margin-top:8px;color:var(--muted)"></div></div>';
}
/* ---------- Platform (general) CediLink keys (v215) ----------
   Same pattern as the platform DuoSend keys (v220): the site owner sets
   the general CediLink secret key + webhook secret from the app, no server
   access needed. Used when a branch has NOT set its own. */
async function ownerSavePlatformCediLinkKeys(){
  const k=document.getElementById('owCdSecretKey'); const w=document.getElementById('owCdWebhookSecret'); const msg=document.getElementById('owCdKeysMsg');
  const secretKey=(k?.value||'').trim(), webhookSecret=(w?.value||'').trim();
  if(!secretKey&&!webhookSecret){ if(msg) msg.innerHTML='<span style="color:#b4232a">Paste your CediLink secret key and webhook secret first.</span>'; return; }
  if(msg) msg.textContent='Saving…';
  try{ await BAPI.call('/api/site-owner/gateway/platform-keys/cedilink',{method:'PUT',body:{secretKey,webhookSecret}}); if(k) k.value=''; if(w) w.value=''; await ownerLoadPlatformKeys(); const m2=document.getElementById('owCdKeysMsg'); if(m2) m2.innerHTML='<span style="color:#E10600">Platform CediLink keys saved.</span>'; }
  catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Save failed.')+'</span>'; }
}
async function ownerRemovePlatformCediLinkKeys(){
  const msg=document.getElementById('owCdKeysMsg');
  if(!window.confirm('Remove the platform CediLink keys and go back to the env keys?')) return;
  if(msg) msg.textContent='Removing…';
  try{ await BAPI.call('/api/site-owner/gateway/platform-keys/cedilink',{method:'PUT',body:{clear:true}}); await ownerLoadPlatformKeys(); const m2=document.getElementById('owCdKeysMsg'); if(m2) m2.innerHTML='<span style="color:#E10600">Platform keys removed — deposits now use the env keys.</span>'; }
  catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Remove failed.')+'</span>'; }
}
function ownerCopyPlatformCediLinkWebhookUrl(){
  const inp=document.getElementById('owCdWebhookUrl'); const msg=document.getElementById('owCdKeysMsg');
  if(!inp) return;
  const done=()=>{ if(msg) msg.innerHTML='<span style="color:#E10600">Webhook URL copied.</span>'; };
  if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(inp.value).then(done).catch(()=>{ inp.select(); document.execCommand('copy'); done(); }); }
  else { inp.select(); document.execCommand('copy'); done(); }
}
/* ---------- Platform (general) DuoSend keys (v220) ----------
   Same pattern as the platform CediLink keys (v215): the site owner sets
   the general DuoSend secret key + webhook secret from the app, no server
   access needed. Used when a branch has NOT set its own. */
async function ownerSavePlatformDuoSendKeys(){
  const k=document.getElementById('owDsSecretKey'); const w=document.getElementById('owDsWebhookSecret'); const msg=document.getElementById('owDsKeysMsg');
  const secretKey=(k?.value||'').trim(), webhookSecret=(w?.value||'').trim();
  if(!secretKey&&!webhookSecret){ if(msg) msg.innerHTML='<span style="color:#b4232a">Paste your DuoSend secret key and webhook secret first.</span>'; return; }
  if(msg) msg.textContent='Saving…';
  try{ await BAPI.call('/api/site-owner/gateway/platform-keys/duosend',{method:'PUT',body:{secretKey,webhookSecret}}); if(k) k.value=''; if(w) w.value=''; await ownerLoadPlatformKeys(); const m2=document.getElementById('owDsKeysMsg'); if(m2) m2.innerHTML='<span style="color:#E10600">Platform DuoSend keys saved.</span>'; }
  catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Save failed.')+'</span>'; }
}
async function ownerRemovePlatformDuoSendKeys(){
  const msg=document.getElementById('owDsKeysMsg');
  if(!window.confirm('Remove the platform DuoSend keys and go back to the env keys?')) return;
  if(msg) msg.textContent='Removing…';
  try{ await BAPI.call('/api/site-owner/gateway/platform-keys/duosend',{method:'PUT',body:{clear:true}}); await ownerLoadPlatformKeys(); const m2=document.getElementById('owDsKeysMsg'); if(m2) m2.innerHTML='<span style="color:#E10600">Platform keys removed — deposits now use the env keys.</span>'; }
  catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Remove failed.')+'</span>'; }
}
function ownerCopyPlatformDuoSendWebhookUrl(){
  const inp=document.getElementById('owDsWebhookUrl'); const msg=document.getElementById('owDsKeysMsg');
  if(!inp) return;
  const done=()=>{ if(msg) msg.innerHTML='<span style="color:#E10600">Webhook URL copied.</span>'; };
  if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(inp.value).then(done).catch(()=>{ inp.select(); document.execCommand('copy'); done(); }); }
  else { inp.select(); document.execCommand('copy'); done(); }
}
/* v214: Cloudinary proof-upload settings, set by the site owner.
   Cloud name + UNSIGNED upload preset (create it in the Cloudinary
   dashboard: Settings -> Upload -> Upload presets -> Add upload preset,
   Signing mode: Unsigned). Proof screenshots (NG manual bank, GH manual
   MoMo, message images) upload straight to Cloudinary once this is set;
   until then they fall back to ImgBB. Neither value is a secret. */
async function ownerLoadCloudinary(){
  const el=document.getElementById('owCloudinary'); if(!el) return;
  let cfg={configured:false,cloudName:null,uploadPreset:null};
  try{ const r=await BAPI.call('/api/site-owner/cloudinary'); const d=r.data??r; cfg=d; }catch(e){}
  el.innerHTML='<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<div style="display:flex;gap:10px;align-items:center"><div style="flex:none;width:36px;height:36px;border-radius:10px;background:#161616;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#E10600" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg></div><div style="flex:1;min-width:0"><b style="font-size:14px">Cloudinary</b> <span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:'+(cfg.configured?'#161616;color:#E10600':'#fff7e0;color:#8a6d00')+'">'+(cfg.configured?'Configured':'Not set')+'</span><div style="font-size:12.5px;color:var(--muted);margin-top:2px">'+(cfg.configured?('Proof screenshots upload to Cloudinary ('+esc(cfg.cloudName||'')+').'):'Proof screenshots fall back to ImgBB until you set Cloudinary.')+'</div></div></div>'
    +'<div class="field" style="margin:10px 0 8px"><label>Cloud name</label><input id="owCloudName" placeholder="e.g. dabc123" value="'+esc(cfg.cloudName||'')+'"/></div>'
    +'<div class="field" style="margin:0 0 8px"><label>Unsigned upload preset</label><input id="owCloudPreset" placeholder="e.g. scorevault_proofs" value="'+esc(cfg.uploadPreset||'')+'"/></div>'
    +'<div style="font-size:12px;color:var(--muted);margin-bottom:10px">In your Cloudinary dashboard: Settings &rarr; Upload &rarr; Upload presets &rarr; Add upload preset, Signing mode: <b>Unsigned</b>. Paste the cloud name and preset name here.</div>'
    +'<div style="display:flex;gap:8px"><button class="sad-btn solid sm" style="flex:1" onclick="ownerSaveCloudinary()">Save Cloudinary</button>'+(cfg.configured?'<button class="sad-btn ghost sm" style="flex:1" onclick="ownerClearCloudinary()">Remove</button>':'')+'</div>'
    +'<div id="owCloudMsg" style="font-size:12.5px;margin-top:8px;color:var(--muted)"></div></div>';
}
async function ownerSaveCloudinary(){
  const msg=document.getElementById('owCloudMsg');
  const cn=document.getElementById('owCloudName')?.value?.trim()||'';
  const up=document.getElementById('owCloudPreset')?.value?.trim()||'';
  if(!cn||!up){ if(msg) msg.innerHTML='<span style="color:#b4232a">Enter both the cloud name and the upload preset.</span>'; return; }
  try{
    await BAPI.call('/api/site-owner/cloudinary',{method:'PUT',body:{cloudName:cn,uploadPreset:up}});
    window._cloudinaryCfg=null;
    await ownerLoadCloudinary();
    const m2=document.getElementById('owCloudMsg'); if(m2) m2.innerHTML='<span style="color:#E10600">Cloudinary saved — proof uploads now go to Cloudinary.</span>';
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function ownerClearCloudinary(){
  const msg=document.getElementById('owCloudMsg');
  try{
    await BAPI.call('/api/site-owner/cloudinary',{method:'PUT',body:{clear:true}});
    window._cloudinaryCfg=null;
    await ownerLoadCloudinary();
    const m2=document.getElementById('owCloudMsg'); if(m2) m2.innerHTML='<span style="color:#E10600">Cloudinary removed — proof uploads fall back to ImgBB.</span>';
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
/* Platform default gateway (v216) — set by the site owner in the app.
   Branches with no setting of their own fall back to this. Branches with
   their own setting, and an SA's own toggle, are untouched. */
async function ownerLoadPlatformDefault(){
  const el=document.getElementById('owPlatformDefault'); if(!el) return;
  let d={ghGateway:'CEDILINK',ngGateway:'GMP'};
  try{ const r=await BAPI.call('/api/site-owner/gateway/platform-default'); const dd=r.data??r; d={ghGateway:dd.ghGateway||'CEDILINK',ngGateway:dd.ngGateway||'GMP'}; }catch(e){}
  const gwName=(v)=> v==='AKWAPAY'?'AkwaPay':v==='CEDILINK'?'CediLink':v==='DUOSEND'?'DuoSend':v==='GMP'?'Global Market Pay':v==='KORAPAY'?'Korapay':v==='FLUTTERWAVE'?'Flutterwave (v3 + v4)':(v||'—');
  el.innerHTML='<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<div style="display:flex;gap:10px;align-items:center"><div style="flex:none;width:36px;height:36px;border-radius:10px;background:#161616;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#E10600" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l7 3v6c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V5l7-3z"/><path d="M9 12l2 2 4-4"/></svg></div><div style="flex:1;min-width:0"><b style="font-size:14px">Default gateway</b> <span style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:#161616;color:#E10600">GH: '+gwName(d.ghGateway)+' · NG: '+gwName(d.ngGateway)+'</span><div style="font-size:12.5px;color:var(--muted);margin-top:2px">Branches with no setting of their own use this. Branches with their own setting, and an SA\'s own toggle, are untouched.</div></div></div>'
    +'<div class="field" style="margin:10px 0 8px"><label>Ghana default</label><select id="owDefGh" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="AKWAPAY">AkwaPay</option><option value="CEDILINK">CediLink</option><option value="DUOSEND">DuoSend</option><option value="GMP">Global Market Pay</option></select></div>'
    +'<div class="field" style="margin:0 0 8px"><label>Nigeria default</label><select id="owDefNg" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="GMP">Global Market Pay</option><option value="KORAPAY">Korapay</option><option value="FLUTTERWAVE">Flutterwave (v3 + v4)</option></select></div>'
    +'<div style="display:flex;gap:8px"><button class="sad-btn solid sm" style="flex:1" onclick="ownerSavePlatformDefault()">Save default gateway</button></div>'
    +'<div id="owDefMsg" style="font-size:12.5px;margin-top:8px;color:var(--muted)"></div></div>';
  const g=document.getElementById('owDefGh'); if(g) g.value=d.ghGateway;
  const n=document.getElementById('owDefNg'); if(n) n.value=d.ngGateway;
}
async function ownerSavePlatformDefault(){
  const gh=document.getElementById('owDefGh')?.value, ng=document.getElementById('owDefNg')?.value;
  try{
    await BAPI.call('/api/site-owner/gateway/platform-default',{method:'PUT',body:{ghGateway:gh,ngGateway:ng}});
    await ownerLoadGw();
    ownerMsg('<span style="color:#E10600">Default gateway saved — branches without their own setting now use it.</span>');
  }catch(e){ const msg=document.getElementById('owDefMsg'); if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function ownerLoadGw(){
  ownerLoadPlatformKeys(); ownerLoadCloudinary(); await ownerLoadPlatformDefault();
  const reqEl=document.getElementById('owGwReq'), brEl=document.getElementById('owGwBranches');
  const gwName=(v)=> v==='AKWAPAY'?'AkwaPay':v==='CEDILINK'?'CediLink':v==='DUOSEND'?'DuoSend':v==='GMP'?'Global Market Pay':v==='KORAPAY'?'Korapay':v==='FLUTTERWAVE'?'Flutterwave (v3 + v4)':(v||'—');
  try{
    const r=await BAPI.call('/api/site-owner/gateway/requests?status=PENDING');
    const reqs=Array.isArray(r)?r:((r.data||r)||[]);
    if(reqEl) reqEl.innerHTML=reqs.length?reqs.map(q=>{ const em=String(q.superAdminEmail||q.superAdminId||'?'); const pill='background:#161616;border:1px solid #161616;border-radius:999px;padding:3px 9px;font-size:12px;font-weight:700'; return '<div class="card" style="padding:14px;margin-bottom:12px"><div style="display:flex;gap:12px;align-items:center"><span style="flex:none;width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#E10600,#F2C230);color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800">'+esc(em.trim()[0].toUpperCase())+'</span><div style="flex:1;min-width:0"><b style="font-size:13.5px">'+esc(em)+'</b><div style="margin-top:4px"><span style="'+pill+'">GH: '+gwName(q.ghGateway)+'</span> <span style="'+pill+'">NG: '+gwName(q.ngGateway)+'</span></div></div></div><div style="display:flex;gap:8px;margin-top:12px"><button class="sad-btn solid sm" style="flex:1" onclick="ownerGwApprove(\''+q.id+'\')">Approve — set live</button><button class="sad-btn ghost sm" style="flex:1" onclick="ownerGwReject(\''+q.id+'\')">Reject</button></div></div>'; }).join(''):'<div class="adm-empty">No pending gateway requests.</div>';
  }catch(e){ if(reqEl) reqEl.innerHTML='<div class="adm-empty">Could not load requests.</div>'; }
  try{
    const b=await BAPI.call('/api/site-owner/gateway/branches');
    const branches=Array.isArray(b)?b:((b.data||b)||[]);
    if(brEl) brEl.innerHTML=branches.length?branches.map(br=>{ const em=String(br.superAdminEmail||''); const pill='background:#161616;border:1px solid #161616;border-radius:999px;padding:3px 9px;font-size:12px;font-weight:700'; return '<div class="card" style="padding:14px;margin-bottom:12px"><div style="display:flex;gap:12px;align-items:center"><span style="flex:none;width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#141416,#3a3a40);color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800">'+esc((em.trim()[0]||'?').toUpperCase())+'</span><div style="flex:1;min-width:0"><b style="font-size:13.5px">'+esc(em)+'</b><div style="margin-top:4px"><span style="'+pill+'">GH: '+gwName(br.ghGateway)+'</span> <span style="'+pill+'">NG: '+gwName(br.ngGateway)+'</span>'+(br.isBranchDefault?' <span style="font-size:12px;color:var(--muted)">(platform default)</span>':'')+'</div></div></div><div style="display:flex;flex-direction:column;gap:8px;margin-top:12px"><select id="owGh-'+br.superAdminId+'" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="AKWAPAY">Ghana: AkwaPay</option><option value="CEDILINK">Ghana: CediLink</option><option value="DUOSEND">Ghana: DuoSend</option></select><select id="owNg-'+br.superAdminId+'" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="GMP">Nigeria: Global Market Pay</option><option value="KORAPAY">Nigeria: Korapay</option><option value="FLUTTERWAVE">Nigeria: Flutterwave (v3 + v4)</option></select><button class="sad-btn solid" style="width:100%" onclick="ownerGwSet(\''+br.superAdminId+'\')">Set gateways</button></div></div>'; }).join(''):'<div class="adm-empty">No super admins yet.</div>';
    branches.forEach(br=>{ const g=document.getElementById('owGh-'+br.superAdminId); if(g) g.value=(br.ghGateway==='GMP'?'AKWAPAY':(br.ghGateway||'CEDILINK')); const n=document.getElementById('owNg-'+br.superAdminId); if(n) n.value=br.ngGateway||'GMP'; });
  }catch(e){ if(brEl) brEl.innerHTML='<div class="adm-empty">Could not load branches.</div>'; }
}
async function ownerGwApprove(id){
  try{ await BAPI.call('/api/site-owner/gateway/requests/'+id+'/approve',{method:'POST'}); ownerMsg('<span style="color:#E10600">Gateway request approved — the branch gateways are now live.</span>'); ownerLoadGw(); }catch(e){ ownerMsg('<span style="color:#b4232a">'+esc(e.message||'Approve failed.')+'</span>'); }
}
async function ownerGwReject(id){
  try{ await BAPI.call('/api/site-owner/gateway/requests/'+id+'/reject',{method:'POST'}); ownerMsg('<span style="color:#E10600">Gateway request rejected — the branch keeps its current gateways.</span>'); ownerLoadGw(); }catch(e){ ownerMsg('<span style="color:#b4232a">'+esc(e.message||'Reject failed.')+'</span>'); }
}
async function ownerGwSet(saId){
  const gh=document.getElementById('owGh-'+saId)?.value, ng=document.getElementById('owNg-'+saId)?.value;
  try{ await BAPI.call('/api/site-owner/gateway/branches/'+saId,{method:'PUT',body:{ghGateway:gh,ngGateway:ng}}); ownerMsg('<span style="color:#E10600">Branch gateways set.</span>'); ownerLoadGw(); }catch(e){ ownerMsg('<span style="color:#b4232a">'+esc(e.message||'Set failed.')+'</span>'); }
}
async function ownerCreateSa(){
  const name=document.getElementById('owName').value.trim();
  const email=document.getElementById('owEmail').value.trim();
  const pass=document.getElementById('owPass').value;
  const rate=parseFloat(document.getElementById('owRate').value);
  const msg=document.getElementById('owMsg');
  if(!name||!email||!pass){ msg.innerHTML='<span style="color:#b4232a">Name, email, and password are required.</span>'; return; }
  if(!isFinite(rate)||rate<0||rate>100){ msg.innerHTML='<span style="color:#b4232a">Commission rate must be between 0% and 100%.</span>'; return; }
  const parts=name.split(/\s+/);
  try{
    await BAPI.call('/api/site-owner/super-admins',{method:'POST',body:{email,password:pass,firstName:parts[0],lastName:parts.slice(1).join(' '),commissionRate:rate}});
    document.getElementById('owName').value='';document.getElementById('owEmail').value='';document.getElementById('owPass').value='';document.getElementById('owRate').value='';
    await loadOwner();
    const msg2=document.getElementById('owMsg');
    if(msg2) msg2.innerHTML='<span style="color:#E10600">Super admin created with commission rate '+rate+'%.</span>';
  }catch(e){ msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function ownerSaDetail(id){
  const host=document.getElementById('owner-sa-'+id); if(!host) return;
  if(host.innerHTML){ host.innerHTML=''; return; }
  host.innerHTML='<div style="font-size:12px;color:var(--muted)">Loading…</div>';
  try{
    const d=await BAPI.call('/api/site-owner/super-admins/'+id);
    const admins=Array.isArray(d.admins)?d.admins:[];
    host.innerHTML=admins.length
      ? admins.map(a=>'<div style="font-size:12.5px;padding:5px 0;border-top:1px solid var(--line)">'+esc(a.email||'')+' <span style="color:var(--muted)">· '+(a.status||'')+'</span></div>').join('')
      : '<div style="font-size:12px;color:var(--muted)">No admins in this branch yet.</div>';
  }catch(e){ host.innerHTML='<div style="font-size:12px;color:#b4232a">'+esc(e.message||'Failed')+'</div>'; }
}
async function ownerSaRate(id){
  const rate=window.prompt('Commission rate (%)');
  if(rate===null||rate.trim()==='') return;
  const r=parseFloat(rate);
  if(!isFinite(r)||r<0||r>100){ ownerMsg('<span style="color:#b4232a">Rate must be 0–100.</span>'); return; }
  try{ await BAPI.call('/api/site-owner/super-admins/'+id+'/commission-rate',{method:'PATCH',body:{commissionRate:r}}); ownerMsg('<span style="color:#E10600">Commission rate set to '+r+'%.</span>'); await loadOwner(); }
  catch(e){ ownerMsg('<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'); }
}
async function ownerSaToggle(id, activate){
  if(!window.confirm((activate?'Activate':'Deactivate')+' this super admin?')) return;
  try{
    await BAPI.call('/api/site-owner/super-admins/'+id+(activate?'/activate':'/deactivate'),{method:'PATCH'});
    ownerMsg('<span style="color:#E10600">Super admin '+(activate?'activated':'deactivated')+'.</span>'); await loadOwner();
  }catch(e){ ownerMsg('<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'); }
}
/* ---------- site-owner stats tabs (overview / super admins / admins) ---------- */
function ownerTab(name){
  window._owTab=name;
  ['overview','sas','admins','users','setup','payouts','messages'].forEach(t=>{
    const p=document.getElementById('owPane-'+t); if(p) p.style.display=(t===name)?'':'none';
    const b=document.getElementById('owTabBtn-'+t); if(b){ b.classList.toggle('ghost', t!==name); b.classList.toggle('solid', t===name); }
  });
}
function owBadge(st){ return st==='ACTIVE'?'<span class="adm-role" style="background:#161616;color:#E10600">ACTIVE</span>':'<span class="adm-role" style="background:#fdecea;color:#b4232a">'+esc(st||'')+'</span>'; }
function owMoney(m){
  if(!m) return '—';
  const parts=Object.keys(m).filter(c=>Number(m[c])!==0).map(c=>fmtCur(m[c],c));
  return parts.length?parts.join(' · '):'—';
}
function owMoneyLine(label,m){ return '<div style="font-size:12.5px"><span style="color:var(--muted)">'+label+':</span> <b>'+owMoney(m)+'</b></div>'; }
function owName(u){ const n=((u.firstName||'')+' '+(u.lastName||'')).trim(); return n||u.email||''; }
function owDate(s){ return s?String(s).slice(0,10):'—'; }
function owSortVal(m){ if(!m) return 0; return Object.keys(m).reduce((a,c)=>a+Number(m[c]||0),0); }
async function ownerLoadStats(){
  const el=document.getElementById('owStats'); if(!el) return;
  try{
    const s=await BAPI.call('/api/site-owner/stats/overview');
    const daily=(Array.isArray(s.daily)?s.daily.slice(-14).reverse():[]).filter(r=>{ const a=r.amounts||{}; return Object.keys(a).some(c=>Number(a[c])>0); });
    const drow=(r)=>{
      const a=r.amounts||{};
      const parts=Object.keys(a).filter(c=>Number(a[c])>0).sort((x,y)=>(x==='GHS'?0:x==='NGN'?1:2)-(y==='GHS'?0:y==='NGN'?1:2)).map(c=>fmtCur(a[c],c));
      return '<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--line);font-size:12.5px"><span>'+esc(r.date)+'</span><b>'+parts.join(' · ')+'</b></div>';
    };
    el.innerHTML=
      '<div class="adm-sec"><b>Money — deposits in (gross, per currency)</b> <span style="font-size:11px;color:var(--muted)">— GH₵ and ₦ are never added together</span></div>'
      +'<div class="dash-grid">'
      +'<div class="card dash-stat"><b>'+owMoney(s.depositsToday)+'</b><small>Today</small><span>UTC day · deposits</span></div>'
      +'<div class="card dash-stat"><b>'+owMoney(s.depositsYesterday)+'</b><small>Yesterday</small><span>UTC day · deposits</span></div>'
      +'<div class="card dash-stat"><b>'+owMoney(s.depositsLast7Days)+'</b><small>Last 7 days</small><span>deposits</span></div>'
      +'<div class="card dash-stat"><b>'+owMoney(s.depositsLast30Days)+'</b><small>Last 30 days</small><span>deposits</span></div>'
      +'<div class="card dash-stat"><b>'+owMoney(s.depositsAllTime)+'</b><small>All-time deposits</small><span>'+(s.depositCount??0)+' deposits</span></div>'
      +'<div class="card dash-stat"><b>'+owMoney(s.withdrawalsAllTime)+'</b><small>All-time withdrawals</small><span>'+(s.withdrawalCount??0)+' withdrawals</span></div>'
      +'<div class="card dash-stat"><b>'+fmtCur(s.commissionOwedGhs||0,'GHS')+'</b><small>Commission owed</small><span>unpaid affiliate balances</span></div>'
      +'<div class="card dash-stat"><b>'+fmtCur(s.commissionPaidOutLifetimeGhs||0,'GHS')+'</b><small>Commission paid out</small><span>lifetime</span></div>'
      +'</div>'
      +'<div class="adm-sec"><b>Money per day — only days with deposits</b></div>'
      +'<div class="card" style="padding:4px 14px;margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;font-size:11px;color:var(--muted);font-weight:700"><span>Date</span><span>Deposits</span></div>'+(daily.length?daily.map(drow).join(''):'<div class="adm-empty">No deposits in the last 14 days.</div>')+'</div>'
      +'<div class="adm-sec"><b>Platform people</b></div>'
      +'<div class="card" style="padding:12px 14px;margin-bottom:12px;font-size:13px">'
      +'<div>'+(s.activeUsers??0)+' active users of '+(s.totalUsers??0)+' registered · '+(s.activeAdmins??0)+' active admins of '+(s.totalAdmins??0)+' · '+(s.activeSuperAdmins??0)+' active super admins of '+(s.totalSuperAdmins??0)+'</div>'
      +'<div style="margin-top:6px;color:var(--muted);font-size:12.5px">'+(s.ownerDirectAdmins??0)+' admin(s) report directly to you (no super admin) · '+(s.pendingGatewayRequests??0)+' pending gateway request(s)</div>'
      +((s.biggestBranchByUsers && s.biggestBranchByUsers.userCount>0)?'<div style="margin-top:6px">Biggest branch by users: <b>'+esc(s.biggestBranchByUsers.email)+'</b> ('+s.biggestBranchByUsers.userCount+' users)</div>':'<div style="margin-top:6px;color:var(--muted);font-size:12.5px">No users in any branch yet.</div>')
      +((s.biggestBranchByDeposits && s.biggestBranchByDeposits.depositCount>0)?'<div>Most deposits: <b>'+esc(s.biggestBranchByDeposits.email)+'</b> ('+s.biggestBranchByDeposits.depositCount+' deposits)</div>':'<div style="color:var(--muted);font-size:12.5px">No deposits in any branch yet.</div>')
      +(s.newestSuperAdmin?'<div style="color:var(--muted);font-size:12.5px;margin-top:6px">Newest super admin: '+esc(s.newestSuperAdmin.email)+' ('+owDate(s.newestSuperAdmin.createdAt)+')</div>':'')
      +(s.newestAdmin?'<div style="color:var(--muted);font-size:12.5px">Newest admin: '+esc(s.newestAdmin.email)+' ('+owDate(s.newestAdmin.createdAt)+')</div>':'')
      +'</div>';
  }catch(e){ el.innerHTML='<div class="adm-empty">Could not load money stats.</div>'; }
}
async function ownerLoadSas(){
  const el=document.getElementById('owSas'); if(!el) return;
  try{
    const r=await BAPI.call('/api/site-owner/stats/super-admins');
    window._owSas=Array.isArray(r)?r:((r.data||r)||[]);
    ownerRenderSas();
  }catch(e){ el.innerHTML='<div class="adm-empty">Could not load super admins.</div>'; }
}
function ownerRenderSas(){
  const el=document.getElementById('owSas'); if(!el||!window._owSas) return;
  const q=(document.getElementById('owSaSearch')?.value||'').toLowerCase();
  const sort=document.getElementById('owSaSort')?.value||'today';
  let rows=window._owSas.filter(s=>!q||(owName(s)+' '+(s.email||'')).toLowerCase().includes(q));
  if(sort==='users') rows.sort((a,b)=>(b.userCount||0)-(a.userCount||0));
  else if(sort==='alltime') rows.sort((a,b)=>owSortVal(b.depositsAllTime)-owSortVal(a.depositsAllTime));
  else if(sort==='name') rows.sort((a,b)=>owName(a).localeCompare(owName(b)));
  else rows.sort((a,b)=>owSortVal(b.depositsToday)-owSortVal(a.depositsToday));
  el.innerHTML=rows.length?rows.map(ownerSaCard).join(''):'<div class="adm-empty">No super admins match.</div>';
}
function ownerSaCard(s){
  const admins=Array.isArray(s.admins)?s.admins:[];
  const nm=owName(s);
  const init=nm.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('')||'?';
  const moneyRow=(label,m)=>'<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--line);font-size:13px"><span style="color:var(--muted)">'+label+'</span><b>'+owMoney(m)+'</b></div>';
  return '<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<div id="owSaHead-'+s.id+'" onclick="ownerSaExpand(\''+s.id+'\')" style="display:flex;gap:12px;align-items:center;cursor:pointer">'
    +'<span style="flex:none;width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,#E10600,#F2C230);color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:800">'+esc(init)+'</span>'
    +'<div style="flex:1;min-width:0"><b style="font-size:15px">'+esc(nm)+'</b><div style="margin-top:3px"><span style="background:#161616;color:#E10600;font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px">'+(s.commissionRate??'—')+'% commission</span></div></div>'
    +'<span id="owSaChev-'+s.id+'" style="flex:none;width:28px;height:28px;border-radius:50%;background:#f4f4f6;display:flex;align-items:center;justify-content:center;font-size:14px;color:var(--muted)">▾</span></div>'
    +'<div id="owSaDet-'+s.id+'" style="display:none">'
    +'<div style="display:flex;gap:8px;margin-top:14px"><button id="owSaTabBtn-'+s.id+'-details" onclick="ownerSaSubTab(\''+s.id+'\',\'details\')" style="flex:1;padding:9px;border:none;border-radius:999px;background:#E10600;color:#fff;font-size:12.5px;font-weight:700">Details</button><button id="owSaTabBtn-'+s.id+'-admins" onclick="ownerSaSubTab(\''+s.id+'\',\'admins\')" style="flex:1;padding:9px;border:none;border-radius:999px;background:#f4f4f6;color:#6f7280;font-size:12.5px;font-weight:700">Admins ('+admins.length+')</button><button id="owSaTabBtn-'+s.id+'-payouts" onclick="ownerSaSubTab(\''+s.id+'\',\'payouts\')" style="flex:1;padding:9px;border:none;border-radius:999px;background:#f4f4f6;color:#6f7280;font-size:12.5px;font-weight:700">Payouts</button></div>'
    +'<div id="owSaDetMain-'+s.id+'">'
    +'<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">'
    +'<div style="font-size:11px;letter-spacing:.06em;color:var(--muted);font-weight:700">CONTACT</div>'
    +'<div style="font-size:13.5px;margin-top:4px">'+esc(s.email||'')+'</div>'
    +'<div style="font-size:12.5px;color:var(--muted)">'+[s.phone,s.country].filter(Boolean).map(esc).join(' · ')+((s.phone||s.country)?' · ':'')+'Joined '+owDate(s.createdAt)+'</div>'
    +'<div style="margin-top:6px">'+owBadge(s.status)+'</div></div>'
    +'<div style="display:flex;gap:8px;margin-top:14px"><button class="sad-btn ghost sm" style="flex:1" onclick="event.stopPropagation();ownerSaRate(\''+s.id+'\')">Rate</button>'+(s.status==='ACTIVE'?'<button class="sad-btn ghost sm" style="flex:1" onclick="event.stopPropagation();ownerSaToggle(\''+s.id+'\',false)">Deactivate</button>':'<button class="sad-btn ghost sm" style="flex:1" onclick="event.stopPropagation();ownerSaToggle(\''+s.id+'\',true)">Activate</button>')+'</div>'
    +'<div style="margin-top:14px;background:#161616;border:1px solid #161616;border-radius:12px;padding:12px 14px;display:flex;gap:12px">'
    +'<div style="flex:1"><div style="font-size:11px;color:var(--muted);font-weight:700">COMMISSION BALANCE</div><b style="font-size:17px;color:#E10600">'+fmtCur(s.commissionBalanceGhs||0,'GHS')+'</b></div>'
    +'<div style="flex:1;border-left:1px solid #161616;padding-left:12px"><div style="font-size:11px;color:var(--muted);font-weight:700">LIFETIME EARNED</div><b style="font-size:17px">'+fmtCur(s.commissionEarnedLifetimeGhs||0,'GHS')+'</b></div></div>'
    +'<div style="margin-top:12px;display:flex;background:#f7f7f9;border-radius:12px;overflow:hidden">'
    +'<div style="flex:1;text-align:center;padding:10px 4px"><b style="font-size:16px">'+s.adminCount+'</b><div style="font-size:11px;color:var(--muted)">Admins · '+(s.activeAdminCount??0)+' active</div></div>'
    +'<div style="flex:1;text-align:center;padding:10px 4px;border-left:1px solid var(--line)"><b style="font-size:16px">'+s.userCount+'</b><div style="font-size:11px;color:var(--muted)">Users</div></div>'
    +'<div style="flex:1;text-align:center;padding:10px 4px;border-left:1px solid var(--line)"><b style="font-size:16px">'+(s.depositCount??0)+'</b><div style="font-size:11px;color:var(--muted)">Deposits</div></div></div>'
    +'<div style="margin-top:14px"><div style="font-size:11px;letter-spacing:.06em;color:var(--muted);font-weight:700">MONEY</div>'
    +moneyRow('Today',s.depositsToday)+moneyRow('Last 30 days',s.depositsLast30Days)+moneyRow('All-time deposits',s.depositsAllTime)+moneyRow('All-time withdrawals',s.withdrawalsAllTime)+'</div>'
    +'</div>'
    +'<div id="owSaDetAdmins-'+s.id+'" style="display:none;margin-top:14px"><div style="font-size:11px;letter-spacing:.06em;color:var(--muted);font-weight:700;margin-bottom:6px">ADMINS IN THIS BRANCH ('+admins.length+')</div>'
    +(admins.length?admins.map(a=>'<div style="display:flex;align-items:center;gap:8px;padding:10px;background:#f7f7f9;border-radius:10px;margin-bottom:6px"><span style="flex:none;width:28px;height:28px;border-radius:50%;background:#161616;color:#E10600;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800">'+esc((owName(a)||a.email||'?').trim()[0].toUpperCase())+'</span><span style="flex:1;min-width:0"><b style="font-size:13.5px">'+esc(owName(a))+'</b><div style="font-size:12.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(a.email||'')+'</div></span><span style="font-size:11px;color:var(--muted)">'+esc(a.status||'')+'</span></div>').join('')+'<button class="sad-btn solid" style="width:100%;margin-top:6px" onclick="ownerSaViewAdmins(\''+s.id+'\')">View in Admins tab →</button>':'<div style="font-size:13px;color:var(--muted)">No admins yet.</div>')+'</div>'
    +'<div id="owSaDetPayouts-'+s.id+'" style="display:none;margin-top:14px"><div id="owSaPayoutBody-'+s.id+'"><div class="adm-empty">Loading…</div></div></div>'
    +'</div>'
    +'</div>';
}
function ownerSaExpand(id){
  const d=document.getElementById('owSaDet-'+id); if(!d) return;
  const open=d.style.display!=='none';
  d.style.display=open?'none':'';
  const c=document.getElementById('owSaChev-'+id); if(c) c.textContent=open?'▾':'▴';
}
function ownerSaSubTab(id,tab){
  const main=document.getElementById('owSaDetMain-'+id);
  const adm=document.getElementById('owSaDetAdmins-'+id);
  const pay=document.getElementById('owSaDetPayouts-'+id);
  const bD=document.getElementById('owSaTabBtn-'+id+'-details');
  const bA=document.getElementById('owSaTabBtn-'+id+'-admins');
  const bP=document.getElementById('owSaTabBtn-'+id+'-payouts');
  if(!main||!adm||!pay) return;
  main.style.display=tab==='details'?'':'none';
  adm.style.display=tab==='admins'?'':'none';
  pay.style.display=tab==='payouts'?'':'none';
  if(bD){ bD.style.background=tab==='details'?'#E10600':'var(--tile)'; bD.style.color=tab==='details'?'#fff':'var(--muted)'; }
  if(bA){ bA.style.background=tab==='admins'?'#E10600':'var(--tile)'; bA.style.color=tab==='admins'?'#fff':'var(--muted)'; }
  if(bP){ bP.style.background=tab==='payouts'?'#E10600':'var(--tile)'; bP.style.color=tab==='payouts'?'#fff':'var(--muted)'; }
  if(tab==='payouts') ownerSaPayoutLoad(id);
}
async function ownerSaPayoutLoad(id){
  const body=document.getElementById('owSaPayoutBody-'+id); if(!body) return;
  body.innerHTML='<div class="adm-empty">Loading…</div>';
  try{
    const r=await BAPI.call('/api/site-owner/commission/super-admins/'+id+'/payout-detail?days=30');
    const d=(r&&r.data!==undefined)?r.data:r;
    const cur=d.currency||'GHS';
    const reqs=Array.isArray(d.requests)?d.requests:[];
    const open=reqs.filter(x=>x.status==='PENDING'||x.status==='APPROVED');
    const row=(l,v)=>'<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line);font-size:13.5px"><span style="color:var(--muted)">'+l+'</span><b>'+v+'</b></div>';
    const recRow=x=>'<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:15px">'+fmtCur(x.amount,cur)+'</b>'+owPayoutPill(x.status)+'</div><div style="font-size:12.5px;color:var(--muted)">Requested '+String(x.createdAt||'').slice(0,10)+(x.status==='PAID'&&x.updatedAt?' · Paid '+String(x.updatedAt).slice(0,10):'')+'</div>'+(x.reason?'<div style="font-size:12.5px;color:#b4232a">Reason: '+esc(x.reason)+'</div>':'')+'</div>';
    const reqRow=x=>{
      const btns=[];
      if(x.status==='PENDING'){ btns.push('<button class="sad-btn solid sm" style="flex:1" onclick="ownerSaPayoutAct(\''+id+'\',\''+x.id+'\',\'approve\')">Approve</button>'); btns.push('<button class="sad-btn ghost sm" style="flex:1" onclick="ownerSaPayoutAct(\''+id+'\',\''+x.id+'\',\'reject\')">Reject</button>'); }
      if(x.status==='APPROVED'){ btns.push('<button class="sad-btn solid sm" style="flex:1" onclick="ownerSaPayoutAct(\''+id+'\',\''+x.id+'\',\'mark-paid\')">Mark paid</button>'); }
      return '<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:15px">'+fmtCur(x.amount,cur)+'</b>'+owPayoutPill(x.status)+'</div><div style="font-size:12.5px;color:var(--muted)">Requested '+String(x.createdAt||'').slice(0,10)+(x.status==='PAID'&&x.updatedAt?' · Paid '+String(x.updatedAt).slice(0,10):'')+'</div>'+(x.reason?'<div style="font-size:12.5px;color:#b4232a">Reason: '+esc(x.reason)+'</div>':'')+(btns.length?'<div style="display:flex;gap:8px;margin-top:8px">'+btns.join('')+'</div>':'')+'</div>';
    };
    body.innerHTML=
      '<div style="background:#161616;border:1px solid #161616;border-radius:12px;padding:12px 14px;display:flex;gap:12px">'
      +'<div style="flex:1"><div style="font-size:11px;color:var(--muted);font-weight:700">COMMISSION OWED NOW</div><b style="font-size:17px;color:#E10600">'+fmtCur(d.balance,cur)+'</b></div>'
      +'<div style="flex:1;border-left:1px solid #161616;padding-left:12px"><div style="font-size:11px;color:var(--muted);font-weight:700">LIFETIME EARNED</div><b style="font-size:17px">'+fmtCur(d.lifetimeEarned,cur)+'</b></div></div>'
      +'<div style="margin-top:12px;display:flex;background:#f7f7f9;border-radius:12px;padding:10px 12px;justify-content:space-between;font-size:13px"><span style="color:var(--muted)">Lifetime paid</span><b>'+fmtCur(d.lifetimePaid,cur)+'</b><span style="color:var(--muted)">Rate</span><b>'+(d.commissionRate!=null?d.commissionRate+'%':'—')+'</b></div>'
      +'<div style="margin-top:14px"><div style="font-size:11px;letter-spacing:.06em;color:var(--muted);font-weight:700">COMMISSION PER DAY — ONLY DAYS WITH COMMISSION</div>'
      +(Array.isArray(d.daily)&&d.daily.length?d.daily.map(x=>row(x.date,fmtCur(x.earned,cur))).join(''):'<div style="font-size:13px;color:var(--muted);padding:8px 0">No commission days yet.</div>')+'</div>'
      +'<div style="margin-top:14px"><div style="font-size:11px;letter-spacing:.06em;color:var(--muted);font-weight:700;margin-bottom:2px">PAYOUT REQUESTS ('+open.length+')</div>'
      +(open.length?open.map(reqRow).join(''):'<div style="font-size:13px;color:var(--muted)">No open requests.</div>')+'</div>'
      +'<div style="margin-top:14px"><div style="font-size:11px;letter-spacing:.06em;color:var(--muted);font-weight:700;margin-bottom:2px">PAYOUT RECORDS ('+reqs.length+')</div>'
      +(reqs.length?reqs.map(recRow).join(''):'<div style="font-size:13px;color:var(--muted)">No payout records yet.</div>')+'</div>';
  }catch(e){ body.innerHTML='<div class="adm-empty">Could not load payout detail.</div>'; }
}
async function ownerSaPayoutAct(saId,reqId,action){
  const ok=await ownerPayoutAction(reqId,action);
  if(ok) ownerSaPayoutLoad(saId);
}
function ownerSaViewAdmins(id){
  ownerTab('admins');
  ownerRenderAdmins();
  const sel=document.getElementById('owAdminSa');
  if(sel){ sel.value=id; ownerRenderAdmins(); }
  window.scrollTo(0,0);
}
function owPayoutPill(st){
  const m={PENDING:['#b7791f','#fdf6e7'],REQUESTED:['#b7791f','#fdf6e7'],APPROVED:['#1d4ed8','#e8eefe'],PAID:['#E10600','#161616'],REJECTED:['#b4232a','#fdecea']}[st]||['#6f7280','#f4f4f6'];
  return '<span style="background:'+m[1]+';color:'+m[0]+';font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px">'+esc(st||'')+'</span>';
}
/* ---------- site-owner Users tab (v143) — every account on the platform ---------- */
async function ownerLoadUsers(reset){
  const el=document.getElementById('owUsers'); if(!el) return;
  if(reset){ window._owUsers=[]; window._owUsersPage=0; window._owUsersLast=false; window._owUsersQ=''; window._owUsersRole=''; }
  const q=(document.getElementById('owUserSearch')?.value||'').trim();
  const role=document.getElementById('owUserRole')?.value||'';
  const page=window._owUsersPage||0;
  if(reset) el.innerHTML='<div class="adm-empty">Loading…</div>';
  try{
    const params=new URLSearchParams({page:String(page),size:'20'});
    if(q) params.set('search',q);
    if(role) params.set('role',role);
    const r=await BAPI.call('/api/site-owner/users?'+params.toString());
    const pg=r.data??r;
    const rows=Array.isArray(pg.content)?pg.content:(Array.isArray(pg)?pg:[]);
    const total=pg.totalElements??rows.length;
    if(reset) window._owUsers=[];
    window._owUsers=(window._owUsers||[]).concat(rows);
    window._owUsersLast=pg.last??(rows.length<20);
    window._owUsersQ=q; window._owUsersRole=role;
    ownerRenderUsers(total);
  }catch(e){ if(reset) el.innerHTML='<div class="adm-empty">Could not load users.</div>'; }
}
function ownerUsersSearch(){
  clearTimeout(window._owUsersT);
  window._owUsersT=setTimeout(()=>{ window._owUsersPage=0; ownerLoadUsers(true); },350);
}
function ownerUsersMore(){
  window._owUsersPage=(window._owUsersPage||0)+1;
  ownerLoadUsers(false);
}
function ownerRenderUsers(total){
  const el=document.getElementById('owUsers'); if(!el) return;
  const rows=window._owUsers||[];
  const cnt=document.getElementById('owUserCount');
  if(cnt) cnt.textContent=(total??rows.length).toLocaleString()+' user'+((total??rows.length)===1?'':'s');
  const more=document.getElementById('owUsersMore');
  if(more) more.style.display=window._owUsersLast?'none':'';
  if(!rows.length){ el.innerHTML='<div class="adm-empty">No users match.</div>'; return; }
  const roleBadge=(r)=>{
    if(r==='SUPER_ADMIN') return '<span class="adm-role" style="background:#161616;color:#E10600">SUPER ADMIN</span>';
    if(r==='ADMIN') return '<span class="adm-role" style="background:#eef3ff;color:#2b4acb">ADMIN</span>';
    if(r==='SITE_OWNER') return '<span class="adm-role" style="background:#fdf3e3;color:#8a5a00">OWNER</span>';
    return '<span class="adm-role" style="background:#f4f4f6;color:#6f7280">PLAYER</span>';
  };
  el.innerHTML=rows.map(u=>{
    const nm=owName(u);
    const init=(nm.trim()[0]||'?').toUpperCase();
    return '<div class="card" style="padding:12px 14px;margin-bottom:8px">'
      +'<div onclick="ownerUserDetail(\''+u.id+'\')" style="display:flex;gap:10px;align-items:center;cursor:pointer">'
      +'<span style="flex:none;width:36px;height:36px;border-radius:50%;background:#161616;color:#E10600;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800">'+esc(init)+'</span>'
      +'<div style="flex:1;min-width:0"><b style="font-size:13.5px">'+esc(nm)+'</b><div style="font-size:12.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(u.email||'')+'</div></div>'
      +'<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end;flex:none">'+roleBadge(u.role)+owBadge(u.status)+'</div>'
      +'</div>'
      +'<div id="owUserDet-'+u.id+'" style="display:none"></div>'
      +'</div>';
  }).join('');
}
async function ownerUserDetailLoad(id, msg){
  const det=document.getElementById('owUserDet-'+id); if(!det) return;
  det.innerHTML='<div class="adm-empty">Loading…</div>';
  try{
    const u=await BAPI.call('/api/site-owner/users/'+id);
    const d=u.data??u;
    const w=d.wallet||{};
    const cur=w.currency||'GHS';
    const row=(l,v)=>'<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--line);font-size:12.5px"><span style="color:var(--muted)">'+l+'</span><b>'+v+'</b></div>';
    det.innerHTML='<div style="margin-top:10px">'
      +row('Phone',esc(d.phone||'—'))
      +row('Country',esc(d.country||'—'))
      +row('Email verified',d.emailVerified?'<span style="color:#E10600">Yes</span>':'No')
      +row('Joined',esc(owDate(d.createdAt)))
      +row('Wallet balance',fmtCur(w.balance||0,cur))
      +row('Total deposited',fmtCur(w.totalDeposited||0,cur))
      +row('Total withdrawn',fmtCur(w.totalWithdrawn||0,cur))
      +row('Transactions',String(w.totalTransactions??0))
      +'<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">'
      +'<div style="font-size:13px;font-weight:700;margin-bottom:8px">Adjust balance</div>'
      +'<div style="display:flex;gap:8px">'
      +'<input id="owAdjAmt-'+id+'" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="Amount" style="flex:1;min-width:0;padding:10px;border:1px solid var(--line);border-radius:10px" />'
      +'<input id="owAdjReason-'+id+'" type="text" placeholder="Reason (optional)" style="flex:1;min-width:0;padding:10px;border:1px solid var(--line);border-radius:10px" />'
      +'</div>'
      +'<div style="display:flex;gap:8px;margin-top:8px">'
      +'<button class="btn-red" style="flex:1" onclick="ownerUserAdjust(\''+id+'\',\'credit\',\''+cur+'\')">Credit '+cur+'</button>'
      +'<button style="flex:1;padding:12px 14px;border-radius:12px;border:1px solid #b4232a;background:#fff;color:#b4232a;font-size:13px" onclick="ownerUserAdjust(\''+id+'\',\'debit\',\''+cur+'\')">Debit '+cur+'</button>'
      +'</div>'
      +'<div id="owAdjMsg-'+id+'" style="font-size:12.5px;margin-top:8px;color:var(--muted)">'+(msg||'')+'</div>'
      +'</div></div>';
  }catch(e){ det.innerHTML='<div class="adm-empty">Could not load this user.</div>'; }
}
async function ownerUserDetail(id){
  const det=document.getElementById('owUserDet-'+id); if(!det) return;
  if(det.style.display!=='none'){ det.style.display='none'; det.innerHTML=''; return; }
  det.style.display='';
  ownerUserDetailLoad(id);
}
/* Site-owner credit / debit (v158). Uses the site-owner wallet endpoints
   (POST /api/site-owner/users/{id}/add-funds|debit-funds). Credit records
   a DEPOSIT (commission attributed like a real deposit); debit records an
   ADJUSTMENT and can never push the balance below zero (backend 422
   Insufficient balance). */
async function ownerUserAdjust(id, kind, cur){
  const amtEl=document.getElementById('owAdjAmt-'+id);
  const reasonEl=document.getElementById('owAdjReason-'+id);
  const msgEl=document.getElementById('owAdjMsg-'+id);
  const n=parseFloat(amtEl?.value||'');
  if(!isFinite(n)||n<=0){ if(msgEl) msgEl.innerHTML='<span style="color:#b4232a">Enter an amount above 0.</span>'; return; }
  const reason=(reasonEl?.value||'').trim()||'Site owner adjustment';
  const label=(kind==='credit'?'Credit ':'Debit ')+fmtCur(n,cur)+(kind==='credit'?' to':" from")+" this user's wallet?";
  if(!window.confirm(label)) return;
  if(msgEl) msgEl.textContent='Working…';
  try{
    const ep=kind==='credit'?'add-funds':'debit-funds';
    await BAPI.call('/api/site-owner/users/'+id+'/'+ep,{method:'POST',body:{amount:n,currency:cur,reason}});
    await ownerUserDetailLoad(id,'<span style="color:#E10600">'+(kind==='credit'?'Credited ':'Debited ')+esc(fmtCur(n,cur))+'.</span>');
  }catch(e){
    if(msgEl) msgEl.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed.')+'</span>';
  }
}
async function ownerLoadPayouts(){
  const sumEl=document.getElementById('owPayoutSummary'), autoEl=document.getElementById('owPayoutAuto');
  try{
    const s=await BAPI.call('/api/site-owner/commission/payout-summary');
    const d=(s&&s.data!==undefined)?s.data:s;
    window._owAutoSettle=!!d.autoSettleDaily;
    if(sumEl) sumEl.innerHTML='<div class="dash-grid">'
      +'<div class="card dash-stat"><b>'+fmtCur(d.totalOwed||0,'GHS')+'</b><small>Total owed</small><span>all super admins</span></div>'
      +'<div class="card dash-stat"><b>'+(d.pendingRequests??0)+'</b><small>Pending requests</small><span>awaiting your decision</span></div>'
      +'<div class="card dash-stat"><b>'+(d.approvedAwaitingPayment??0)+'</b><small>Approved, unpaid</small><span>send + mark paid</span></div>'
      +'<div class="card dash-stat"><b>'+fmtCur(d.paidLifetime||0,'GHS')+'</b><small>Paid out lifetime</small><span>all super admins</span></div></div>';
  }catch(e){ if(sumEl) sumEl.innerHTML='<div class="adm-empty">Could not load payout summary.</div>'; }
  if(autoEl) autoEl.innerHTML='<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<div style="display:flex;gap:12px;align-items:center"><div style="flex:1;min-width:0"><b style="font-size:14px">Automatic daily payout</b><div style="font-size:12.5px;color:var(--muted);margin-top:2px">When ON, every super admin balance is paid + cleared at 00:30 UTC daily (before the 01:00 affiliate sweep). Only enable it if super admins are paid through an automatic channel outside this system — otherwise pay via requests below.</div></div>'
    +'<button id="owAutoBtn" class="sad-btn '+(window._owAutoSettle?'solid':'ghost')+' sm" style="flex:none" onclick="ownerPayoutAutoToggle()">'+(window._owAutoSettle?'ON':'OFF')+'</button></div>'
    +'<button class="sad-btn solid" style="width:100%;margin-top:12px" onclick="ownerPayoutPayAll()">Pay all super admins now</button>'
    +'<div style="font-size:12px;color:var(--muted);margin-top:6px">Pays every current balance in one run. Super admins with an open request are skipped — their money goes through that request.</div></div>';
  try{
    const r=await BAPI.call('/api/site-owner/commission/payout-requests?status=ALL');
    window._owPayouts=Array.isArray(r)?r:((r.data||r)||[]);
    if(!window._owPayoutFilter) window._owPayoutFilter='ALL';
    ownerRenderPayouts();
  }catch(e){ const el=document.getElementById('owPayouts'); if(el) el.innerHTML='<div class="adm-empty">Could not load payout requests.</div>'; }
}
function ownerRenderPayouts(){
  const fEl=document.getElementById('owPayoutFilters'), el=document.getElementById('owPayouts');
  const f=window._owPayoutFilter||'ALL';
  if(fEl) fEl.innerHTML=['ALL','PENDING','APPROVED','PAID','REJECTED'].map(st=>'<button onclick="ownerPayoutFilter(\''+st+'\')" style="flex:none;padding:9px 14px;border:none;border-radius:999px;font-size:12.5px;font-weight:700;background:'+(f===st?'#E10600':'var(--tile)')+';color:'+(f===st?'#fff':'var(--muted)')+'">'+(st==='ALL'?'All':st[0]+st.slice(1).toLowerCase())+'</button>').join('');
  if(!el||!window._owPayouts) return;
  const rows=window._owPayouts.filter(r=>f==='ALL'||r.status===f);
  el.innerHTML=rows.length?rows.map(r=>{
    const em=String(r.superAdminEmail||'?');
    const btns=[];
    if(r.status==='PENDING'){ btns.push('<button class="sad-btn solid sm" style="flex:1" onclick="ownerPayoutAction(\''+r.id+'\',\'approve\')">Approve</button>'); btns.push('<button class="sad-btn ghost sm" style="flex:1" onclick="ownerPayoutAction(\''+r.id+'\',\'reject\')">Reject</button>'); }
    if(r.status==='APPROVED'){ btns.push('<button class="sad-btn solid sm" style="flex:1" onclick="ownerPayoutAction(\''+r.id+'\',\'mark-paid\')">Mark paid</button>'); }
    return '<div class="card" style="padding:14px;margin-bottom:12px"><div style="display:flex;gap:12px;align-items:center"><span style="flex:none;width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#E10600,#F2C230);color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800">'+esc(em.trim()[0].toUpperCase())+'</span><div style="flex:1;min-width:0"><b style="font-size:13.5px">'+esc(r.superAdminName||em)+'</b><div style="font-size:12.5px;color:var(--muted)">'+esc(em)+' · '+owDate(r.createdAt)+(r.status==='PAID'?' · Paid '+owDate(r.updatedAt):'')+'</div></div><div style="text-align:right;flex:none"><b style="font-size:17px;color:#E10600">'+fmtCur(r.amount,'GHS')+'</b><div style="margin-top:3px">'+owPayoutPill(r.status)+'</div></div></div>'
      +(r.reason?'<div style="font-size:12.5px;color:#b4232a;margin-top:8px">Reason: '+esc(r.reason)+'</div>':'')
      +(btns.length?'<div style="display:flex;gap:8px;margin-top:12px">'+btns.join('')+'</div>':'')+'</div>';
  }).join(''):'<div class="adm-empty">No payout requests in this filter.</div>';
}
function ownerPayoutFilter(st){ window._owPayoutFilter=st; ownerRenderPayouts(); }
async function ownerPayoutAction(id,action){
  try{
    if(action==='mark-paid' && !window.confirm('Confirm you have sent this payment? This clears the super admin\'s commission balance.')) return;
    let body=undefined;
    if(action==='reject'){ const reason=window.prompt('Reason for rejection (optional)'); if(reason===null) return; body={reason}; }
    await BAPI.call('/api/site-owner/commission/payout-requests/'+id+'/'+action,{method:'POST',body});
    await ownerLoadPayouts();
    return true;
  }catch(e){ const el=document.getElementById('owPayoutResult'); if(el) el.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; return false; }
}
async function ownerPayoutPayAll(){
  if(!window.confirm('Pay all super admins their current commission now? This marks every balance as paid. Super admins with an open request are skipped.')) return;
  try{
    const r=await BAPI.call('/api/site-owner/commission/payout-requests/pay-all',{method:'POST'});
    const d=(r&&r.data!==undefined)?r.data:r;
    const el=document.getElementById('owPayoutResult');
    if(el) el.innerHTML='<span style="color:#E10600">Paid '+d.paidCount+' super admin(s) — '+fmtCur(d.totalPaid,'GHS')+(d.skippedPendingCount?' · '+d.skippedPendingCount+' skipped (open request)':'')+'.</span>';
    await ownerLoadPayouts();
  }catch(e){ const el=document.getElementById('owPayoutResult'); if(el) el.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function ownerPayoutAutoToggle(){
  const next=!window._owAutoSettle;
  try{
    await BAPI.call('/api/site-owner/commission/payout-settings',{method:'PUT',body:{autoSettleDaily:next}});
    window._owAutoSettle=next;
    await ownerLoadPayouts();
  }catch(e){ const el=document.getElementById('owPayoutResult'); if(el) el.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function ownerLoadAdmins(){
  const el=document.getElementById('owAdmins'); if(!el) return;
  try{
    const r=await BAPI.call('/api/site-owner/stats/admins');
    window._owAdmins=Array.isArray(r)?r:((r.data||r)||[]);
    ownerRenderAdmins();
  }catch(e){ el.innerHTML='<div class="adm-empty">Could not load admins.</div>'; }
}
function ownerRenderAdmins(){
  const el=document.getElementById('owAdmins'); if(!el||!window._owAdmins) return;
  const sel=document.getElementById('owAdminSa');
  if(sel && sel.options.length<=2 && Array.isArray(window._owSas)){
    window._owSas.forEach(s=>{
      const o=document.createElement('option'); o.value=s.id; o.textContent=s.email||''; sel.appendChild(o);
    });
  }
  const q=(document.getElementById('owAdminSearch')?.value||'').toLowerCase();
  const saF=sel?.value||'';
  const sort=document.getElementById('owAdminSort')?.value||'today';
  let rows=window._owAdmins.filter(a=>{
    if(q && !(owName(a)+' '+(a.email||'')).toLowerCase().includes(q)) return false;
    if(saF==='__direct__') return !a.superAdminId;
    if(saF) return String(a.superAdminId)===saF;
    return true;
  });
  if(sort==='users') rows.sort((a,b)=>(b.userCount||0)-(a.userCount||0));
  else if(sort==='name') rows.sort((a,b)=>owName(a).localeCompare(owName(b)));
  else rows.sort((a,b)=>owSortVal(b.depositsToday)-owSortVal(a.depositsToday));
  el.innerHTML=rows.length?rows.map(ownerAdminCard).join(''):'<div class="adm-empty">No admins match.</div>';
}
function ownerAdminCard(a){
  const nm=owName(a);
  const init=nm.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('')||'?';
  const moneyRow=(label,m)=>'<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--line);font-size:13px"><span style="color:var(--muted)">'+label+'</span><b>'+owMoney(m)+'</b></div>';
  const belongs=a.superAdminId
    ? '<div style="background:#161616;border:1px solid #161616;border-radius:12px;padding:10px 12px"><div style="font-size:11px;color:var(--muted);font-weight:700">BELONGS TO SUPER ADMIN</div><b style="font-size:13.5px">'+esc(a.superAdminName||'')+'</b><div style="font-size:12.5px;color:var(--muted)">'+esc(a.superAdminEmail||'')+'</div></div>'
    : '<div style="background:#fdf6e7;border:1px solid #f0dfae;border-radius:12px;padding:10px 12px"><b style="color:#b7791f;font-size:13.5px">Owner-direct — no super admin</b><div style="font-size:12.5px;color:var(--muted)">Reports directly to you</div></div>';
  return '<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<div style="display:flex;gap:12px;align-items:center">'
    +'<span style="flex:none;width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,#141416,#3a3a40);color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:800">'+esc(init)+'</span>'
    +'<div style="flex:1;min-width:0"><b style="font-size:15px">'+esc(nm)+'</b> '+owBadge(a.status)+'<div style="font-size:12.5px;color:var(--muted)">'+esc(a.email||'')+(a.phone?' · '+esc(a.phone):'')+(a.country?' · '+esc(a.country):'')+'</div><div style="font-size:12px;color:var(--muted)">Joined '+owDate(a.createdAt)+'</div></div></div>'
    +'<div style="margin-top:12px">'+belongs+'</div>'
    +'<div style="margin-top:12px;background:#161616;border:1px solid #161616;border-radius:12px;padding:12px 14px">'
    +'<div style="font-size:12.5px"><span style="color:var(--muted)">Commission rate:</span> <b>'+(a.commissionRate!=null?a.commissionRate+'% (referral link)':'No referral link yet')+'</b></div>'
    +'<div style="display:flex;gap:12px;margin-top:8px">'
    +'<div style="flex:1"><div style="font-size:11px;color:var(--muted);font-weight:700">BALANCE</div><b style="font-size:16px;color:#E10600">'+fmtCur(a.commissionBalanceGhs||0,'GHS')+'</b></div>'
    +'<div style="flex:1;border-left:1px solid #161616;padding-left:12px"><div style="font-size:11px;color:var(--muted);font-weight:700">LIFETIME EARNED</div><b style="font-size:16px">'+fmtCur(a.commissionEarnedLifetimeGhs||0,'GHS')+'</b></div></div></div>'
    +'<div style="margin-top:12px;display:flex;background:#f7f7f9;border-radius:12px;overflow:hidden">'
    +'<div style="flex:1;text-align:center;padding:10px 4px"><b style="font-size:16px">'+a.userCount+'</b><div style="font-size:11px;color:var(--muted)">Referred users</div></div>'
    +'<div style="flex:1;text-align:center;padding:10px 4px;border-left:1px solid var(--line)"><b style="font-size:16px">'+(a.depositCount??0)+'</b><div style="font-size:11px;color:var(--muted)">Deposits</div></div></div>'
    +'<div style="margin-top:14px"><div style="font-size:11px;letter-spacing:.06em;color:var(--muted);font-weight:700">MONEY</div>'
    +moneyRow('Today',a.depositsToday)+moneyRow('Last 30 days',a.depositsLast30Days)+moneyRow('All-time deposits',a.depositsAllTime)+moneyRow('All-time withdrawals',a.withdrawalsAllTime)+'</div>'
    +'</div>';
}

/* ---------- super-admin panel ---------- */
function esc(s){ return String(s==null?'':s).replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function fmtCur(n, cur){
  cur=String(cur||'GHS').toUpperCase();
  const sym=cur==='NGN'?'₦':cur==='USD'?'$':'GH₵';
  return sym+' '+Number(n||0).toLocaleString('en-GH',{minimumFractionDigits:2,maximumFractionDigits:2});
}
function curOf(row){
  return row.currency||row.commissionCurrency||row.currencyCode||((row.country==='NG'||row.country==='NIGERIA')?'NGN':'GHS');
}
const SA_PAGES=[
  {id:'dashboard',label:'Dashboard',group:'Overview',icon:'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>'},
  {id:'messages',label:'Messages',group:'Overview',icon:'<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/></svg>'},
  {id:'support',label:'Support',group:'Overview',icon:'<svg viewBox="0 0 24 24"><path d="M4 13a8 8 0 0 1 16 0"/><rect x="3" y="13" width="4" height="7" rx="2"/><rect x="17" y="13" width="4" height="7" rx="2"/></svg>'},
  {id:'admins',label:'Administrators',group:'Management',icon:'<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.7c2.8.3 5.5 2 5.5 5.3"/></svg>'},
  {id:'users',label:'Users',group:'Management',icon:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>'},
  {id:'games',label:'Games',group:'Management',icon:'<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a3 3 0 0 0 3 5M17 6h3a3 3 0 0 1-3 5"/></svg>'},
  {id:'random',label:'Random',group:'Management',icon:'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.3"/><circle cx="15.5" cy="8.5" r="1.3"/><circle cx="8.5" cy="15.5" r="1.3"/><circle cx="15.5" cy="15.5" r="1.3"/></svg>'},
  {id:'codes',label:'Booking codes',group:'Management',icon:'<svg viewBox="0 0 24 24"><path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9-9-9z"/><circle cx="8" cy="8" r="1.5"/></svg>'},
  {id:'create',label:'Create',group:'Management',icon:'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>'},
  {id:'badges',label:'Badges',group:'Management',icon:'<svg viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5l8-3z"/><path d="M12 8v5M12 16.5v.01"/></svg>'},
  {id:'transactions',label:'Transactions',group:'Finance',icon:'<svg viewBox="0 0 24 24"><path d="M4 7h13l-3-3M20 17H7l3 3"/></svg>'},
  {id:'binance',label:'Binance deposits',group:'Finance',icon:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9.5l3-2.5 3 2.5M9 14.5l3 2.5 3-2.5"/></svg>'},
  {id:'bank-deposits',label:'Bank deposits',group:'Finance',icon:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/></svg>'},
  {id:'manual-momo',label:'Manual MoMo',group:'Finance',icon:'<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>'},
  {id:'simple-deposits',label:'Simple deposits',group:'Finance',icon:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/></svg>'},
  {id:'user-deposits',label:'User deposits',group:'Finance',icon:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>'},
  {id:'affiliate-withdrawals',label:'Affiliate withdrawals',group:'Finance',icon:'<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>'},
  {id:'payout-requests',label:'Payout requests',group:'Finance',icon:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 12.5l2 2 4-4.5"/></svg>'},
  {id:'my-payout',label:'My payout',group:'Finance',icon:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9.5l3-2.5 3 2.5M9 14.5l3 2.5 3-2.5"/></svg>'},
  {id:'give-bonus',label:'Give bonus',group:'Finance',icon:'<svg viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="4"/><path d="M5 12v8h14v-8M12 8v12M12 8S8 8 6 6a2 2 0 0 1 3-2c1 1 3 4 3 4zm0 0s4 0 6-2a2 2 0 0 0-3-2c-1 1-3 4-3 4z"/></svg>'},
  {id:'bets',label:'Bets',group:'Finance',icon:'<svg viewBox="0 0 24 24"><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v2M14 11v2M14 16v2"/></svg>'},
  {id:'withdrawals',label:'Wallet withdrawals',group:'Finance',icon:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/></svg>'},
  {id:'commission-analytics',label:'Commission analytics',group:'Analytics',icon:'<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/></svg>'},
  {id:'daily-detail',label:'Daily detail',group:'Analytics',icon:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>'},
  {id:'upgrade-chats',label:'Upgrade chats',group:'Admin tools',icon:'<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/></svg>'},
  {id:'audit-log',label:'Audit log',group:'Admin tools',icon:'<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 9h6M9 13h6M9 17h4"/></svg>'},
  {id:'gateways',label:'Gateways',group:'Admin tools',icon:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/></svg>'},
  {id:'withdrawal-gate',label:'Withdrawal gate',group:'Admin tools',icon:'<svg viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5l8-3z"/><path d="M9 12l2 2 4-4"/></svg>'},
  {id:'settings',label:'Settings',group:'Admin tools',icon:'<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>'},
  {id:'guide',label:'How to use',group:'Admin tools',icon:'<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4a3 3 0 0 1 6 0M9 11h6M9 15h6"/></svg>'},
];
window.saRefreshTab=function(){
  const root=document.getElementById('saBody'); if(!root) return;
  const cur=window._saCurrent||'dashboard';
  const host=root.querySelector('[data-sapage="'+cur+'"]');
  if(host) host.remove();
  saPage(cur);
};
function pgSuperAdmin(){
  const u=BAPI.user||{};
  if(!BAPI.loggedIn){ location.hash='#/login'; return ''; }
  if(u.role!=='SUPER_ADMIN'){ location.hash='#/'; return ''; }
  let nav='';
  SA_PAGES.forEach(p=>{
    nav+=`<button class="adm-tab sa-tab${p.id==='dashboard'?' on':''}" data-sa="${p.id}" onclick="saPage('${p.id}',this)">${p.icon}${p.label}</button>`;
  });
  setTimeout(()=>{ saPage('dashboard'); setTimeout(()=>{ saPage('admins',null,true); setTimeout(()=>saPage('users',null,true), 900); }, 1600); },0);
  return `<div class="wrap" style="max-width:760px;padding-top:14px">
    <div class="adm-head">
      <div class="adm-ava"><svg viewBox="0 0 24 24" style="width:26px;height:26px;stroke:#f6d47c;fill:none;stroke-width:2"><path d="M12 2l8 3v6c0 5-3.5 9.3-8 11-4.5-1.7-8-6-8-11V5z"/><path d="M9 12l2 2 4-4"/></svg></div>
      <div style="flex:1;min-width:0"><b>Super Admin Panel</b><span class="adm-role gold">SUPER_ADMIN</span><div class="adm-mail">${esc(u.email||'')}</div></div>
    </div>
    <div style="display:flex;gap:8px;align-items:flex-start"><div class="adm-tabs sa-tabs" id="saTabs" style="flex:1;min-width:0">${nav}</div><button class="sad-btn ghost sm" style="flex:none;margin-top:2px" onclick="saRefreshTab()">↻ Refresh</button></div>
    <div id="saBody" style="margin-top:14px"><div class="adm-empty">Loading…</div></div>
  </div>`;
}
/* ---------- super-admin: Games (manual create + own games list) ---------- */
/* Admin live controls for one own game. Status steps follow the backend's
   allowed vocabulary exactly (schema-part2.sql + MATCH_STATUSES in the
   routers): UPCOMING → LIVE → FINISHED, with CANCELLED / POSTPONED as
   terminal states. There is no SCHEDULED, HALF_TIME or SECOND_HALF status
   — the backend and the DB CHECK reject them — so the row offers only:
   Go Live on UPCOMING rows, Finish + score box on LIVE rows, and Settle
   on FINISHED rows that have no settledAt yet. Score edits are only
   offered on live games. Finish needs a second tap to confirm, because
   finishing settles bets. */
/* Staff API base for the shared game-row controls and builders below.
   The SA panel dispatches with '/api/super-admin', the ADMIN panel with
   '/api/admin' (the default here). saGameRow embeds the base that was
   current when the row was rendered into each button, so switching panels
   cannot retarget an already-rendered row. */
let _staffApiBase='/api/admin';
function saGameScoreBox(m, base){
  const apiBase=base||_staffApiBase;
  const id=m.id||'';
  const h=(m.scoreHome!=null)?m.scoreHome:'', a=(m.scoreAway!=null)?m.scoreAway:'', mn=(m.minutePlayed!=null)?m.minutePlayed:'';
  return '<span style="display:inline-flex;gap:4px;align-items:center"><input id="saGSH-'+id+'" type="number" min="0" value="'+h+'" style="width:52px;padding:7px;border:1px solid var(--line);border-radius:8px" placeholder="Home"/><span>\u2013</span><input id="saGSA-'+id+'" type="number" min="0" value="'+a+'" style="width:52px;padding:7px;border:1px solid var(--line);border-radius:8px" placeholder="Away"/><input id="saGMin-'+id+'" type="number" min="0" value="'+mn+'" style="width:58px;padding:7px;border:1px solid var(--line);border-radius:8px" placeholder="Min"/><button class="sad-btn ghost sm" onclick="saGameScore(\''+id+'\',this,\''+apiBase+'\')">Update score</button></span>';
}
function saGameRow(m, base){
  const apiBase=base||_staffApiBase;
  const id=m.id||'';
  const ko=m.kickoffAt?new Date(m.kickoffAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'\u2014';
  const sc=(m.scoreHome!=null&&m.scoreAway!=null)?(' \u00b7 '+m.scoreHome+'-'+m.scoreAway):'';
  const mn=(m.minutePlayed!=null)?(' \u00b7 '+m.minutePlayed+"'"):'';
  const st=String(m.status||'').toUpperCase();
  const btn=(label,fn,style)=>'<button class="sad-btn '+(style||'ghost')+' sm" onclick="'+fn+'">'+label+'</button>';
  /* N3 match lifecycle: Edit / Lock / Postpone / Delete alongside the
     R1 Go Live / Finish / Settle flow. Edit covers names + league any
     time, kickoff only while UPCOMING (server enforces). Lock is
     upcoming-only (server enforces). Delete is refused server-side
     when settled bets reference the match. */
  const lockLbl=m.bettingLocked?'Unlock':'Lock';
  const lockBtn=btn(lockLbl,"saGameLock('"+id+"',"+(m.bettingLocked?'false':'true')+",this,'"+apiBase+"')");
  const editBtn=btn('Edit',"saGameEdit('"+id+"','"+apiBase+"')");
  const postBtn=btn('Postpone',"saGamePostpone('"+id+"',this,'"+apiBase+"')");
  const delBtn=btn('Delete',"saGameDelete('"+id+"',this,'"+apiBase+"')");
  const lockTag=m.bettingLocked?' <span style="font-size:11px;font-weight:700;color:#b7791f;background:#fdf6e7;padding:2px 8px;border-radius:999px">Locked</span>':'';
  let ctrls='';
  if(st==='UPCOMING'||st==='SCHEDULED') ctrls=btn('Go Live',"saGameStatus('"+id+"','LIVE',this,'"+apiBase+"')",'solid')+' '+editBtn+' '+lockBtn+' '+postBtn+' '+delBtn;
  else if(st==='LIVE') ctrls=btn('Finish',"saGameFinish('"+id+"',this,'"+apiBase+"')")+' '+saGameScoreBox(m,apiBase)+' '+postBtn;
  else if(st==='POSTPONED') ctrls=btn('Go Live',"saGameStatus('"+id+"','LIVE',this,'"+apiBase+"')",'solid')+' '+editBtn+' '+delBtn;
  else if(st==='CANCELLED') ctrls=delBtn;
  else if(st==='FINISHED'&&!m.settledAt) ctrls=btn('Settle',"saGameSettle('"+id+"',this,'"+apiBase+"')",'solid');
  else if(st==='FINISHED') ctrls='<span style="font-size:12.5px;color:var(--muted)">Settled'+(m.settledAt?' \u00b7 '+new Date(m.settledAt).toLocaleDateString('en-GB',{day:'numeric',month:'short'}):'')+'</span>';
  return '<div class="adm-user"><div class="adm-uinfo"><b>'+esc((m.homeTeam||m.home||'')+' vs '+(m.awayTeam||m.away||''))+lockTag+'</b><small>'+esc(m.league||'')+' \u00b7 '+ko+' \u00b7 '+esc(m.status||'')+sc+mn+'</small></div>'+(ctrls?'<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center">'+ctrls+'</div>':'')+'<div id="saGMsg-'+id+'" style="font-size:12.5px;margin-top:6px"></div></div>';
}
function saGameFind(id){
  for(const l of [window._saGamesList, window._admMyGamesList]){
    const m=(l||[]).find(x=>String(x.id)===String(id));
    if(m) return m;
  }
  return null;
}
async function saGameEdit(id, base){
  const apiBase=base||_staffApiBase;
  const m=saGameFind(id)||{};
  const msg=document.getElementById('saGMsg-'+id);
  const home=window.prompt('Home team', m.homeTeam||m.home||'');
  if(home===null) return;
  const away=window.prompt('Away team', m.awayTeam||m.away||'');
  if(away===null) return;
  const league=window.prompt('League', m.league||'');
  if(league===null) return;
  let ko=null;
  if(String(m.status||'').toUpperCase()==='UPCOMING'){
    const cur=m.kickoffAt?new Date(m.kickoffAt).toISOString().slice(0,16):'';
    ko=window.prompt('Kickoff (YYYY-MM-DDTHH:MM, blank keeps current)', cur);
    if(ko===null) return;
  }
  const body={};
  if(home.trim()) body.homeTeam=home.trim();
  if(away.trim()) body.awayTeam=away.trim();
  if(league.trim()) body.league=league.trim();
  if(ko&&ko.trim()) body.kickoffAt=new Date(ko.trim()).toISOString();
  try{
    await BAPI.call(apiBase+'/matches/'+id,{method:'PATCH',body});
    refreshGamesViews();
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function saGameLock(id, locked, btn, base){
  const apiBase=base||_staffApiBase;
  const msg=document.getElementById('saGMsg-'+id);
  if(btn) btn.disabled=true;
  try{
    await BAPI.call(apiBase+'/matches/'+id+'/lock',{method:'POST',body:{locked:!!locked}});
    refreshGamesViews();
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; if(btn) btn.disabled=false; }
}
async function saGamePostpone(id, btn, base){
  const apiBase=base||_staffApiBase;
  const msg=document.getElementById('saGMsg-'+id);
  if(!window.confirm('Postpone this match?')) return;
  if(btn) btn.disabled=true;
  try{
    await BAPI.call(apiBase+'/matches/'+id+'/postpone',{method:'POST'});
    refreshGamesViews();
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; if(btn) btn.disabled=false; }
}
async function saGameDelete(id, btn, base){
  const apiBase=base||_staffApiBase;
  const msg=document.getElementById('saGMsg-'+id);
  if(!window.confirm('Delete this match permanently? Matches with settled bets cannot be deleted.')) return;
  if(btn) btn.disabled=true;
  try{
    await BAPI.call(apiBase+'/matches/'+id+'/delete',{method:'POST'});
    refreshGamesViews();
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; if(btn) btn.disabled=false; }
}
async function saGameStatus(id,target,btn,base){
  const apiBase=base||_staffApiBase;
  const msg=document.getElementById('saGMsg-'+id);
  if(btn) btn.disabled=true;
  try{
    await BAPI.call(apiBase+'/matches/'+id+'/status',{method:'PATCH',body:{status:target}});
    refreshGamesViews();
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; if(btn) btn.disabled=false; }
}
async function saGameScore(id,btn,base){
  const apiBase=base||_staffApiBase;
  const msg=document.getElementById('saGMsg-'+id);
  const h=parseInt((document.getElementById('saGSH-'+id)||{}).value,10), a=parseInt((document.getElementById('saGSA-'+id)||{}).value,10);
  const mnRaw=(document.getElementById('saGMin-'+id)||{}).value;
  if(isNaN(h)||h<0||isNaN(a)||a<0){ if(msg) msg.innerHTML='<span style="color:#b4232a">Enter both scores (0 or more).</span>'; return; }
  const body={scoreHome:h,scoreAway:a};
  if(mnRaw!==''&&mnRaw!=null){ const mn=parseInt(mnRaw,10); if(!isNaN(mn)&&mn>=0) body.minutePlayed=mn; }
  if(btn) btn.disabled=true;
  try{
    await BAPI.call(apiBase+'/matches/'+id+'/score',{method:'PATCH',body:body});
    refreshGamesViews();
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; if(btn) btn.disabled=false; }
}
function saGameFinish(id,btn,base){
  if(btn.dataset.armed!=='1'){ btn.dataset.armed='1'; btn.textContent='Confirm finish?'; return; }
  saGameStatus(id,'FINISHED',btn,base);
}
function saGamesMatchFilter(m,f,q){
  const st=String(m.status||'').toUpperCase();
  if(f==='upcoming'&&(st!=='SCHEDULED'&&st!=='UPCOMING')) return false;
  if(f==='live'&&st!=='LIVE') return false;
  if(f==='finished'&&st!=='FINISHED') return false;
  if(f==='unsettled'&&!(st==='FINISHED'&&!m.settledAt)) return false;
  if(q){ q=String(q).toLowerCase(); const hay=((m.homeTeam||m.home||'')+' '+(m.awayTeam||m.away||'')).toLowerCase(); if(hay.indexOf(q)<0) return false; }
  return true;
}
function saGamesRender(){
  const list=window._saGamesList||[];
  const f=window._saGamesFilter||'all', q=(window._saGamesQuery||'').toLowerCase();
  const host=document.getElementById('saGamesRows');
  if(!host) return;
  const rows=list.filter(m=>saGamesMatchFilter(m,f,q)).map(m=>saGameRow(m,'/api/super-admin')).join('');
  host.innerHTML=rows||'<div class="adm-empty">No games match this filter.</div>';
  document.querySelectorAll('[data-sagfilter]').forEach(b=>{
    if(b.dataset.sagfilter===f){ b.classList.remove('ghost'); b.classList.add('solid'); }
    else { b.classList.remove('solid'); b.classList.add('ghost'); }
  });
}
function saGamesFilterSet(f){ window._saGamesFilter=f; saGamesRender(); }
async function saGameSettle(id,btn,base){
  const apiBase=base||_staffApiBase;
  const msg=document.getElementById('saGMsg-'+id);
  if(btn.dataset.armed!=='1'){ btn.dataset.armed='1'; btn.textContent='Confirm settle?'; return; }
  if(btn) btn.disabled=true;
  try{
    const r=await BAPI.call(apiBase+'/matches/'+id+'/settle',{method:'POST'});
    const d=(r&&r.data)||r||{};
    const s=d.settled||d||{};
    if(msg) msg.innerHTML='<span style="color:#E10600">Settled: '+(s.won||0)+' won, '+(s.lost||0)+' lost, '+(s.void||0)+' voided.</span>';
    refreshGamesViews();
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; if(btn) btn.disabled=false; }
}
function refreshGamesViews(){
  const saHost=document.querySelector('[data-sapage="games"]');
  if(saHost) saGames(saHost);
  if(document.getElementById('admMyGamesRows')) adminTab('mygames');
}
function admMyGamesRender(){
  const list=window._admMyGamesList||[];
  const f=window._admMyGamesFilter||'all', q=(window._admMyGamesQuery||'').toLowerCase();
  const host=document.getElementById('admMyGamesRows');
  if(!host) return;
  const rows=list.filter(m=>saGamesMatchFilter(m,f,q)).map(m=>saGameRow(m,'/api/admin')).join('');
  host.innerHTML=rows||'<div class="adm-empty">No games match this filter.</div>';
  document.querySelectorAll('[data-admgfilter]').forEach(b=>{
    if(b.dataset.admgfilter===f){ b.classList.remove('ghost'); b.classList.add('solid'); }
    else { b.classList.remove('solid'); b.classList.add('ghost'); }
  });
}
function admMyGamesFilterSet(f){ window._admMyGamesFilter=f; admMyGamesRender(); }
async function saGames(box){
  box.innerHTML='<div class="adm-empty">Loading…</div>';
  try{
    const r=await BAPI.call('/api/super-admin/matches?page=0&size=100');
    const list=Array.isArray(r)?r:(r.content||[]);
    window._saGamesList=list;
    if(!window._saGamesFilter) window._saGamesFilter='all';
    const cnt=(f)=>list.filter(m=>saGamesMatchFilter(m,f,'')).length;
    const chip=(f,label)=>'<button class="sad-btn ghost sm" data-sagfilter="'+f+'" onclick="saGamesFilterSet(\''+f+'\')">'+label+' ('+cnt(f)+')</button>';
    box.innerHTML='<div class="adm-note"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>Create a scheduled game here. For games that play themselves out to a set score, use the Random tab. To run a created game yourself, use Go Live, Update score and Finish on its row, then Settle once it is finished.</div>'
    +'<div class="card" style="padding:14px;margin-bottom:12px"><b style="font-size:14.5px">Create a game</b>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px">'
    +'<div class="field" style="margin:0"><label>Home team</label><input id="saGHome"/></div>'
    +'<div class="field" style="margin:0"><label>Away team</label><input id="saGAway"/></div>'
    +'<div class="field" style="margin:0"><label>League</label><input id="saGLeague" placeholder="e.g. Ghana Premier League"/></div>'
    +'<div class="field" style="margin:0"><label>Kickoff</label><input id="saGKo" type="datetime-local"/></div>'
    +'</div>'
    +'<label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13px"><input id="saGFeat" type="checkbox" checked/> Feature this game</label>'
    +'<button class="btn-red" style="width:100%;margin-top:12px" onclick="saGamesCreate()">Create game</button>'
    +'<div id="saGMsg" style="margin-top:8px;font-size:13px"></div></div>'
    +'<div class="card" style="padding:14px"><b style="font-size:14.5px">My games</b>'
    +'<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">'+chip('all','All')+chip('upcoming','Upcoming')+chip('live','Live')+chip('finished','Finished')+chip('unsettled','Unsettled')+'</div>'
    +'<input id="saGamesSearch" placeholder="Search teams…" value="'+esc(window._saGamesQuery||'')+'" oninput="window._saGamesQuery=this.value;saGamesRender()" style="width:100%;margin-top:8px;padding:9px 10px;border:1px solid #e8e8ec;border-radius:8px;font-size:13.5px"/>'
    +'<div id="saGamesRows" style="margin-top:8px"></div></div>';
    saGamesRender();
  }catch(e){ box.innerHTML='<div class="adm-empty">Could not load: '+esc(e.message||'error')+'</div>'; }
}
async function saGamesCreate(){
  const home=document.getElementById('saGHome').value.trim(), away=document.getElementById('saGAway').value.trim();
  const league=document.getElementById('saGLeague').value.trim(), ko=document.getElementById('saGKo').value;
  const msg=document.getElementById('saGMsg');
  if(!home||!away){ msg.innerHTML='<span style="color:#b4232a">Enter both teams.</span>'; return; }
  if(!ko){ msg.innerHTML='<span style="color:#b4232a">Choose a kickoff date and time.</span>'; return; }
  msg.innerHTML='Creating…';
  try{
    const r=await BAPI.call('/api/super-admin/matches',{method:'POST',body:{homeTeam:home,awayTeam:away,league,sport:'football',kickoffAt:new Date(ko).toISOString(),featured:document.getElementById('saGFeat').checked}});
    const d=(r&&r.data)||r||{};
    if(d.id){ msg.innerHTML='<span style="color:#E10600">Game created.</span>'; refreshGamesViews(); }
    else msg.innerHTML='<span style="color:#b4232a">Could not create the game.</span>';
  }catch(e){ msg.innerHTML='<span style="color:#b4232a">Failed: '+esc(e.message||'error')+'</span>'; }
}
/* Admin twin of saGamesCreate (R8): the admin mygames tab has the same
   create form, wired to POST /api/admin/matches. The created game lands
   UPCOMING and is controllable from the same tab via saGameRow. */
async function admGamesCreate(){
  const home=document.getElementById('admGHome').value.trim(), away=document.getElementById('admGAway').value.trim();
  const league=document.getElementById('admGLeague').value.trim(), ko=document.getElementById('admGKo').value;
  const msg=document.getElementById('admGMsg');
  if(!home||!away){ msg.innerHTML='<span style="color:#b4232a">Enter both teams.</span>'; return; }
  if(!ko){ msg.innerHTML='<span style="color:#b4232a">Choose a kickoff date and time.</span>'; return; }
  msg.innerHTML='Creating…';
  try{
    const r=await BAPI.call('/api/admin/matches',{method:'POST',body:{homeTeam:home,awayTeam:away,league,sport:'football',kickoffAt:new Date(ko).toISOString(),featured:document.getElementById('admGFeat').checked}});
    const d=(r&&r.data)||r||{};
    if(d.id){ msg.innerHTML='<span style="color:#E10600">Game created.</span>'; adminTab('mygames'); }
    else msg.innerHTML='<span style="color:#b4232a">Could not create the game.</span>';
  }catch(e){ msg.innerHTML='<span style="color:#b4232a">Failed: '+esc(e.message||'error')+'</span>'; }
}
async function saPage(page, el, preload){
  if(!preload){
    document.querySelectorAll('#saTabs .adm-tab').forEach(b=>b.classList.remove('on'));
    if(el) el.classList.add('on'); else { const b=document.querySelector(`#saTabs [data-sa="${page}"]`); if(b) b.classList.add('on'); }
    window._saCurrent=page;
  }
  const root=document.getElementById('saBody'); if(!root) return;
  root.querySelectorAll(':scope > :not([data-sapage])').forEach(d=>d.remove());
  let host=root.querySelector('[data-sapage="'+page+'"]');
  if(host){ if(!preload) root.querySelectorAll(':scope > [data-sapage]').forEach(d=>{ d.style.display = d===host? '' : 'none'; }); return; }
  host=document.createElement('div'); host.setAttribute('data-sapage',page);
  if(preload) host.style.display='none';
  host.innerHTML='<div class="adm-empty">Loading…</div>';
  root.appendChild(host);
  if(!preload) root.querySelectorAll(':scope > [data-sapage]').forEach(d=>{ if(d!==host) d.style.display='none'; });
  const box=host;
  try{
    if(page==='dashboard') await saDashboard(box);
    else if(page==='admins') await saAdmins(box);
    else if(page==='users') await saUsers(box);
    else if(page==='games') await saGames(box);
    else if(page==='random'){ _staffApiBase='/api/super-admin'; RND.apiBase='/api/super-admin'; box.innerHTML=RND.html(); RND.bind(); }
    else if(page==='codes'){ _staffApiBase='/api/super-admin'; CODE.apiBase='/api/super-admin'; await CODE.load(box); }
    else if(page==='create'){ _staffApiBase='/api/super-admin'; CREATE.apiBase='/api/super-admin'; await CREATE.load(box); }
    else if(page==='transactions') await saTransactions(box);
    else if(page==='binance') await saDepositQueue(box,{title:'Binance deposits',cur:'GHS',field:'creditedGhsAmount',
      list:p=>'/api/super-admin/binance-deposits'+(p?'/pending':'')+'?page=0&size=50',
      approve:id=>'/api/super-admin/binance-deposits/'+id+'/approve', reject:id=>'/api/super-admin/binance-deposits/'+id+'/reject',
      prefill:r=>String(r.expectedGhsAmount||r.amount||''),
      titleRow:r=>fmtCur(r.expectedGhsAmount||r.amount,'GHS'),
      detailRows:r=>'<div style="font-size:13px;margin-top:6px">Crypto: '+(r.cryptoAmount||'—')+' '+(r.coin||'')+' ('+(r.network||'—')+')</div>'});
    else if(page==='bank-deposits') await saDepositQueue(box,{title:'Bank deposits',cur:'NGN',field:'creditedNgnAmount',
      list:p=>'/api/super-admin/bank-deposits'+(p?'/pending':'')+'?page=0&size=50&sort=createdAt,desc',
      approve:id=>'/api/super-admin/bank-deposits/'+id+'/approve', reject:id=>'/api/super-admin/bank-deposits/'+id+'/reject',
      detail:id=>'/api/super-admin/bank-deposits/'+id,
      prefill:r=>String(r.ngnAmountSent||r.amount||''),
      titleRow:r=>fmtCur(r.ngnAmountSent||r.ghsAmountSent||r.amount,'NGN'),
      detailRows:r=>'<div style="font-size:13px;margin-top:6px">Ref: '+esc(r.transferReference||r.reference||'—')+'<br/>Sender: '+esc(r.senderAccountName||r.senderName||'—')+(r.userNote?'<br/>Note: '+esc(r.userNote):'')+'</div>'});
    else if(page==='manual-momo') await saDepositQueue(box,{title:'Manual MoMo deposits',cur:'GHS',field:'creditedGhsAmount',
      list:p=>'/api/super-admin/manual-momo-deposits'+(p?'/pending':'')+'?page=0&size=50',
      approve:id=>'/api/super-admin/manual-momo-deposits/'+id+'/approve', reject:id=>'/api/super-admin/manual-momo-deposits/'+id+'/reject',
      detail:id=>'/api/super-admin/manual-momo-deposits/'+id,
      prefill:r=>String(r.ghsAmountSent||r.amount||''),
      titleRow:r=>fmtCur(r.ghsAmountSent||r.amount,'GHS'),
      detailRows:r=>'<div style="font-size:13px;margin-top:6px">Transaction ID: '+esc(r.transactionId||r.reference||'—')+'<br/>Sender: '+esc(r.senderName||'—')+(r.userNote?'<br/>Note: '+esc(r.userNote):'')+'</div>'});
    else if(page==='simple-deposits') await saDepositQueue(box,{title:'Simple deposits',cur:'GHS',field:'creditedAmount',
      list:p=>'/api/super-admin/simple-deposits'+(p?'/pending':'')+'?page=0&size=50',
      approve:id=>'/api/super-admin/simple-deposits/'+id+'/approve', reject:id=>'/api/super-admin/simple-deposits/'+id+'/reject',
      prefill:r=>String(r.amount||''),
      titleRow:r=>fmtCur(r.amount,'GHS'),
      detailRows:r=>'<div style="font-size:13px;margin-top:6px">Phone: '+esc(r.phoneNumber||'—')+' · '+esc(r.network||'—')+(r.purpose?'<br/>'+esc(r.purpose):'')+'</div>'});
    else if(page==='user-deposits') await saUserDeposits(box);
    else if(page==='affiliate-withdrawals') await saAffiliateWd(box);
    else if(page==='payout-requests') await saPayoutReq(box);
    else if(page==='my-payout') await saMyPayout(box);
    else if(page==='withdrawals') await saWalletWd(box);
    else if(page==='commission-analytics') await saCommission(box);
    else if(page==='daily-detail') await saDailyDetail(box);
    else if(page==='upgrade-chats') await saChats(box);
    else if(page==='messages') await saMessages(box);
    else if(page==='support') await saSupport(box);
    else if(page==='give-bonus') await saGiveBonus(box);
    else if(page==='bets') await saBets(box);
    else if(page==='badges') await saBadges(box);
    else if(page==='audit-log') await saAudit(box);
    else if(page==='gateways') await saGateways(box);
    else if(page==='withdrawal-gate') await saWithdrawalGate(box);
    else if(page==='settings') await saBranchSettings(box);
    else if(page==='guide') saGuide(box);
    else box.innerHTML='<div class="adm-empty">Coming soon.</div>';
  }catch(e){ box.innerHTML='<div class="adm-empty">Could not load: '+esc(e.message||'error')+'</div>'; }
}
async function saBranchSettings(box){
  box.innerHTML='<div class="adm-empty">Loading…</div>';
  let d=null; try{ const r=await BAPI.call('/api/super-admin/gateway/branch-settings'); d=r.data||r; }catch(e){ box.innerHTML='<div class="adm-empty">Could not load settings.</div>'; return; }
  /* R4: GET /gateway/branch-settings returns the flat limits object
     (defaults merged) — there is no `effective` wrapper. */
  const eff=d||{};
  const inp=(id,label,val)=>'<div class="field" style="flex:1;margin:0"><label>'+label+'</label><input id="'+id+'" type="number" min="1" inputmode="decimal" value="'+(val==null?'':val)+'"/></div>';
  box.innerHTML='<div class="adm-sec"><b>Branch settings</b></div>'
  +'<div class="card" style="padding:14px;margin-bottom:12px">'
  +'<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px">Limits for every user on your branch. They go live the moment you save.</p>'
  +'<div style="font-size:13px;font-weight:800;margin:2px 0 6px">Minimum deposit</div><div style="display:flex;gap:8px">'+inp('bsGhDep','Ghana (GH₵)',eff.ghMinDeposit)+inp('bsNgDep','Nigeria (₦)',eff.ngMinDeposit)+'</div>'
  +'<div style="font-size:13px;font-weight:800;margin:12px 0 6px">Minimum stake</div><div style="display:flex;gap:8px">'+inp('bsGhStake','Ghana (GH₵)',eff.ghMinStake)+inp('bsNgStake','Nigeria (₦)',eff.ngMinStake)+'</div>'
  +'<div style="font-size:13px;font-weight:800;margin:12px 0 6px">Minimum withdrawal</div><div style="display:flex;gap:8px">'+inp('bsGhWd','Ghana (GH₵)',eff.ghMinWithdrawal)+inp('bsNgWd','Nigeria (₦)',eff.ngMinWithdrawal)+'</div>'
  +'<div style="font-size:12px;color:var(--muted);margin-top:10px">Blank keeps the saved value. Where nothing is saved, the platform default applies.</div>'
  +'<div style="display:flex;gap:8px;margin-top:12px"><button class="sad-btn solid" style="flex:1" onclick="saSaveBranchSettings()">Save settings</button><button class="sad-btn ghost" onclick="saResetBranchSettings(this)">Reset to defaults</button></div>'
  +'<div id="bsMsg" style="font-size:13px;margin-top:10px"></div></div>'
  +'<div class="card" style="padding:14px;margin-bottom:12px">'
  +'<b style="font-size:14.5px">Site-wide commission default</b>'
  +'<p style="font-size:12.5px;color:var(--muted);margin:6px 0 10px">The referral commission % paid on branch deposits when an admin has no per-admin rate of their own. Per-admin rates (Administrators tab) always win over this default.</p>'
  +'<div style="display:flex;gap:8px;align-items:center"><div class="field" style="flex:1;margin:0"><label>Default commission %</label><input id="bsCommDef" type="number" min="0" max="100" step="0.01" value="'+(eff.commissionRateDefault==null?'':eff.commissionRateDefault)+'"/></div><button class="sad-btn solid" onclick="saSaveCommissionDefault()">Save rate</button></div>'
  +'<div id="bsCommMsg" style="font-size:13px;margin-top:10px"></div></div>';
}
async function saSaveCommissionDefault(){
  const msg=document.getElementById('bsCommMsg');
  const el=document.getElementById('bsCommDef');
  const rate=el?Number(el.value):NaN;
  if(!isFinite(rate)||rate<0||rate>100){ if(msg) msg.innerHTML='<span style="color:#b4232a">Rate must be 0–100.</span>'; return; }
  try{ await BAPI.call('/api/super-admin/gateway/commission-default',{method:'PUT',body:{rate}}); if(msg) msg.innerHTML='<span style="color:#E10600">Default commission saved: '+rate+'%.</span>'; }
  catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Could not save.')+'</span>'; }
}
async function saSaveBranchSettings(){
  const msg=document.getElementById('bsMsg');
  const v=id=>{ const el=document.getElementById(id); const t=(el?.value||'').trim(); return t==='' ? null : Number(t); };
  const body={ghMinDeposit:v('bsGhDep'),ngMinDeposit:v('bsNgDep'),ghMinStake:v('bsGhStake'),ngMinStake:v('bsNgStake'),ghMinWithdrawal:v('bsGhWd'),ngMinWithdrawal:v('bsNgWd')};
  try{ const r=await BAPI.call('/api/super-admin/gateway/branch-settings',{method:'PUT',body}); if(msg) msg.innerHTML='<div class="dep-pending"><b>'+esc(r.message||'Saved.')+'</b></div>'; const box=document.querySelector('[data-sapage="settings"]'); if(box) setTimeout(()=>saBranchSettings(box),600); }
  catch(e){ if(msg) msg.innerHTML='<div class="dep-pending"><b>'+esc(e.message||'Could not save.')+'</b></div>'; }
}
async function saResetBranchSettings(btn){
  if(!btn.dataset.armed){ btn.dataset.armed='1'; const old=btn.textContent; btn.textContent='Tap again to reset'; setTimeout(()=>{ delete btn.dataset.armed; btn.textContent=old; },3000); return; }
  const msg=document.getElementById('bsMsg');
  try{ const r=await BAPI.call('/api/super-admin/gateway/branch-settings',{method:'PUT',body:{clear:true}}); if(msg) msg.innerHTML='<div class="dep-pending"><b>'+esc(r.message||'Reset.')+'</b></div>'; const box=document.querySelector('[data-sapage="settings"]'); if(box) setTimeout(()=>saBranchSettings(box),600); }
  catch(e){ if(msg) msg.innerHTML='<div class="dep-pending"><b>'+esc(e.message||'Could not reset.')+'</b></div>'; }
}
function saPayoutPill(st){
  const m={REQUESTED:['#b7791f','#fdf6e7'],APPROVED:['#1d4ed8','#e8eefe'],PAID:['#E10600','#161616'],REJECTED:['#b4232a','#fdecea']}[st]||['#6f7280','#f4f4f6'];
  return '<span style="background:'+m[1]+';color:'+m[0]+';font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px">'+esc(st||'')+'</span>';
}
async function saMyPayout(box){
  window._saMyPayoutBox=box;
  box.innerHTML='<div class="adm-empty">Loading…</div>';
  try{
    const [b,l]=await Promise.all([
      BAPI.call('/api/super-admin/commission/payout-requests/balance').catch(()=>null),
      BAPI.call('/api/super-admin/commission/payout-requests').catch(()=>null),
    ]);
    const bal=(b&&b.data!==undefined)?b.data:b;
    const reqs=Array.isArray(l)?l:((l&&l.data!==undefined)?l.data:[]);
    const amount=Number(bal&&bal.balance!=null?bal.balance:0);
    const rate=bal&&bal.commissionRate!=null?bal.commissionRate:'—';
    const pending=!!(bal&&bal.hasPendingRequest);
    let cta='';
    if(pending) cta='<div style="background:#fdf6e7;border:1px solid #f0dfae;border-radius:12px;padding:12px 14px;font-size:13.5px"><b style="color:#b7791f">Request pending</b><div style="color:var(--muted);font-size:12.5px">Waiting for the site owner to approve and pay it. You can request again once it is resolved.</div></div>';
    else if(amount>0) cta='<button class="sad-btn solid" style="width:100%" onclick="saRequestMyPayout()">Request payout — '+fmtCur(amount,'GHS')+'</button>';
    else cta='<button class="sad-btn ghost" style="width:100%" disabled>No commission to request yet</button>';
    box.innerHTML='<div class="adm-sec"><b>My commission payout</b> <span style="font-size:11px;color:var(--muted)">— request what the site owner owes you</span></div>'
      +'<div class="card" style="padding:14px;margin-bottom:12px">'
      +'<div style="font-size:11px;letter-spacing:.06em;color:var(--muted);font-weight:700">YOUR COMMISSION BALANCE</div>'
      +'<b style="font-size:26px;color:#E10600">'+fmtCur(amount,'GHS')+'</b>'
      +'<div style="font-size:12.5px;color:var(--muted)">Your rate: <b style="color:inherit">'+rate+'%</b> of your branch deposits · Lifetime earned: <b style="color:inherit">'+fmtCur(bal&&bal.totalEarnedLifetime!=null?bal.totalEarnedLifetime:0,'GHS')+'</b> · Paid out: <b style="color:inherit">'+fmtCur(bal&&bal.totalPaidOutLifetime!=null?bal.totalPaidOutLifetime:0,'GHS')+'</b></div>'
      +'<div style="margin-top:12px">'+cta+'</div>'
      +'<div id="saMyPayoutMsg" style="font-size:13px;margin-top:8px"></div></div>'
      +'<div class="adm-sec"><b>My payout requests</b></div>'
      +(reqs.length?reqs.map(r=>'<div class="card" style="padding:14px;margin-bottom:12px"><div style="display:flex;gap:12px;align-items:center"><div style="flex:1;min-width:0"><b style="font-size:17px">'+fmtCur(r.amount,'GHS')+'</b><div style="font-size:12.5px;color:var(--muted)">Requested '+String(r.createdAt||'').slice(0,10)+(r.status==='PAID'&&r.updatedAt?' · Paid '+String(r.updatedAt).slice(0,10):'')+'</div></div>'+saPayoutPill(r.status)+'</div>'
        +(r.reason?'<div style="font-size:12.5px;color:#b4232a;margin-top:8px">Reason: '+esc(r.reason)+'</div>':'')+'</div>').join(''):'<div class="adm-empty">No payout requests yet.</div>');
  }catch(e){ box.innerHTML='<div class="adm-empty">Could not load payout info.</div>'; }
}
async function saRequestMyPayout(){
  const box=window._saMyPayoutBox;
  const msg=box?box.querySelector('#saMyPayoutMsg'):null;
  try{
    const bal=await BAPI.call('/api/super-admin/commission/payout-requests/balance');
    const d=(bal&&bal.data!==undefined)?bal.data:bal;
    if(!window.confirm('Request payout of '+fmtCur(d.balance,'GHS')+' from the site owner?')) return;
    await BAPI.call('/api/super-admin/commission/payout-requests',{method:'POST'});
    if(box) await saMyPayout(box);
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function saGateways(box){
  box.innerHTML='<div class="adm-empty">Loading…</div>';
  try{
    const g=await BAPI.call('/api/super-admin/gateway');
    const d=g.data||g; const a=d.active||{}; const p=d.pendingRequest; const gk=d.ghanaKeys||{}; const cdk=d.cediLinkKeys||{}; const dsk=d.duoSendKeys||{}; const depOn=d.depositsEnabled!==false;
    const gwName=(v)=> v==='AKWAPAY'?'AkwaPay':v==='CEDILINK'?'CediLink':v==='DUOSEND'?'DuoSend':v==='MANUAL'?'Manual bank transfer':v==='GMP'?'Global Market Pay':v==='KORAPAY'?'Korapay':v==='FLUTTERWAVE'?'Flutterwave (v3 + v4)':(v||'—');
    const mb=a.ngManualBank||{};
    const mbSet=!!(mb.bankName&&mb.accountNumber&&mb.accountName);
    const mm=a.ghManualMomo||{};
    const mmEnabled=a.ghManualMomoEnabled!==false;
    const mmSet=!!(mm.merchantId&&mm.merchantName&&mm.accountName);
    const ghGw=(a.ghGateway==='GMP'?'AKWAPAY':a.ghGateway);
    const ghDesc=ghGw==='CEDILINK'?'MoMo via CediLink':ghGw==='DUOSEND'?'MoMo via DuoSend':ghGw==='GMP'?'Flutterwave checkout':'MoMo prompt';
    const ngDesc=a.ngGateway==='MANUAL'?'Manual bank transfer':a.ngGateway==='KORAPAY'?'Korapay checkout':a.ngGateway==='FLUTTERWAVE'?'Bank · USSD · Card · Opay':'Flutterwave checkout';
    const gwTile=(cc,name,desc)=>'<div style="flex:1;min-width:0;background:var(--tile);border-radius:14px;padding:12px"><div style="font-size:11px;font-weight:800;letter-spacing:.08em;color:var(--muted)">'+cc+'</div><b style="font-size:15px;display:block;margin-top:5px;line-height:1.25">'+esc(name)+'</b><div style="font-size:12px;color:var(--muted);margin-top:3px">'+esc(desc)+'</div><span style="display:inline-block;margin-top:9px;background:#161616;color:#E10600;font-size:11px;font-weight:800;padding:3px 9px;border-radius:999px"><span class="dot pulse" style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#F2C230;margin-right:5px;vertical-align:1px"></span>LIVE</span></div>';
    const chip=(txt,ok)=>'<span style="display:inline-block;font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;background:'+(ok?'#161616;color:#E10600':'#fdf3e3;color:#8a5a00')+'">'+txt+'</span>';
    const ghChip=ghGw==='CEDILINK'
      ?(cdk.secretKeySet?chip('CediLink key: yours ····'+esc(cdk.secretKeyLast4||''),true):chip('CediLink key: platform',true))
      :ghGw==='DUOSEND'
      ?(dsk.secretKeySet?chip('DuoSend key: yours ····'+esc(dsk.secretKeyLast4||''),true):chip('DuoSend key: platform',true))
      :(gk.secretKeySet?chip('Ghana keys: yours ····'+esc(gk.secretKeyLast4||''),true):chip('Ghana keys: platform',true));
    const ghWhMissing=ghGw==='CEDILINK'?(cdk.secretKeySet&&!cdk.webhookSecretSet):ghGw==='DUOSEND'?(dsk.secretKeySet&&!dsk.webhookSecretSet):(gk.secretKeySet&&!gk.webhookSecretSet);
    box.innerHTML=backendMovedNotice([ghGw,a.ngGateway])+'<div class="adm-sec"><b>Deposits</b></div>'
      +'<div class="card" style="padding:0;margin-bottom:12px;overflow:hidden;border-radius:18px;box-shadow:0 6px 20px rgba(225,6,0,0.1)">'
      +'<div style="padding:16px;display:flex;align-items:center;gap:12px;background:linear-gradient(180deg,var(--tile),var(--card))">'
      +'<span style="flex:none;width:46px;height:46px;border-radius:14px;background:'+(depOn?'#161616':'#fdf3e3')+';display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:22px;height:22px;fill:'+(depOn?'#E10600':'#8a5a00')+'"><path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/></svg></span>'
      +'<div style="flex:1;min-width:0"><b style="font-size:16px">Deposits</b><div style="font-size:12.5px;color:var(--muted);margin-top:2px">'+(depOn?'On for your branch':'Paused — your users see maintenance mode')+'</div></div>'
      +(depOn?'<span style="flex:none;background:#161616;color:#E10600;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px"><span class="dot pulse" style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#F2C230;margin-right:5px;vertical-align:1px"></span>ON</span>':'<span style="flex:none;background:#fdf3e3;color:#8a5a00;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">PAUSED</span>')
      +'</div>'
      +'<div style="padding:0 16px 16px">'
      +'<div style="display:flex;background:var(--tile);border-radius:999px;padding:4px;gap:4px" role="group" aria-label="Deposits on or off">'
      +'<button id="saDepTog-ON" onclick="saDepositsToggle(true)" aria-pressed="'+(depOn?'true':'false')+'" style="flex:1;min-height:44px;padding:12px 4px;border:none;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;transition:background .18s,color .18s;background:'+(depOn?'#E10600':'transparent')+';color:'+(depOn?'#fff':'var(--muted)')+'">On</button>'
      +'<button id="saDepTog-OFF" onclick="saDepositsToggle(false)" aria-pressed="'+(!depOn?'true':'false')+'" style="flex:1;min-height:44px;padding:12px 4px;border:none;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;transition:background .18s,color .18s;background:'+(!depOn?'#8a5a00':'transparent')+';color:'+(!depOn?'#fff':'var(--muted)')+'">Off</button>'
      +'</div>'
      +'<div id="saDepTogMsg" style="font-size:13px;margin-top:10px;color:var(--muted)">'+(depOn?'Deposits are on for your branch.':'Deposits paused — your users see maintenance mode on the deposit page.')+'</div>'
      +'</div>'
      +'</div>'
      +'<div class="adm-sec"><b>Payment gateways — your branch</b></div>'
      +'<div style="border-radius:18px;overflow:hidden;margin-bottom:12px;box-shadow:0 10px 28px rgba(225,6,0,0.2)">'
      +'<div style="background:linear-gradient(135deg,#E10600,#E10600);padding:16px;display:flex;align-items:center;gap:11px">'
      +'<span class="dot pulse" style="flex:none;width:11px;height:11px;border-radius:50%;background:#F2C230;box-shadow:0 0 0 4px rgba(242,194,48,0.25)"></span>'
      +'<div style="flex:1;min-width:0"><b style="color:#fff;font-size:15.5px">Your branch is live</b><div style="color:rgba(255,255,255,.78);font-size:12px;margin-top:2px">Changes apply instantly to every user on your branch</div></div>'
      +'</div>'
      +'<div style="background:var(--card);padding:14px;display:flex;gap:10px">'
      +gwTile('GHANA',gwName(ghGw),ghDesc)
      +gwTile('NIGERIA',gwName(a.ngGateway),ngDesc)
      +'</div>'
      +'<div style="background:var(--card);padding:0 14px 14px;display:flex;flex-wrap:wrap;gap:6px">'
      +ghChip
      +(ghWhMissing?chip('Webhook secret missing',false):'')
      +(mbSet?chip('Nigeria bank: '+esc(mb.bankName)+' · '+esc(mb.accountNumber),true):chip('Nigeria bank: not set',false))
      +(mmSet?chip('Manual MoMo: '+esc(mm.merchantName)+' · '+esc(mm.merchantId),true):chip('Manual MoMo: not set',false))
      +'</div>'
      +(p?'<div style="background:#fff7e0;border-top:1px solid #f6d47c;padding:12px 14px;font-size:13px">Pending request with the site owner — Ghana: <b>'+gwName(p.ghGateway)+'</b>, Nigeria: <b>'+gwName(p.ngGateway)+'</b>. If the owner approves it, it will overwrite what you set here.</div>':'')
      +'</div>'
      +'<div class="adm-sec"><b>Ghana gateway</b></div>'
      +'<div class="card" style="padding:0;margin-bottom:12px;overflow:hidden;border-radius:18px;box-shadow:0 6px 20px rgba(225,6,0,0.1)">'
      +'<div style="padding:16px;display:flex;align-items:center;gap:12px;background:linear-gradient(180deg,var(--tile),var(--card))">'
      +'<span style="flex:none;width:46px;height:46px;border-radius:14px;background:#161616;display:flex;align-items:center;justify-content:center">'+'<svg viewBox="0 0 24 24" style="width:22px;height:22px;fill:#E10600"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>'+'</span>'
      +'<div style="flex:1;min-width:0"><b style="font-size:16px">'+esc(gwName(ghGw))+'</b><div style="font-size:12.5px;color:var(--muted);margin-top:2px">'+esc(ghDesc)+'</div></div>'
      +'<span style="flex:none;background:#161616;color:#E10600;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px"><span class="dot pulse" style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#F2C230;margin-right:5px;vertical-align:1px"></span>LIVE</span>'
      +'</div>'
      +'<div style="padding:0 16px 16px">'
      +'<div style="display:flex;background:var(--tile);border-radius:999px;padding:4px;gap:4px" role="group" aria-label="Ghana deposit gateway">'
      +'<button id="saGwTog-AKWAPAY" onclick="saGwToggle(\'AKWAPAY\')" aria-pressed="'+(ghGw==='AKWAPAY'?'true':'false')+'" style="flex:1;min-height:44px;padding:12px 4px;border:none;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;transition:background .18s,color .18s;background:'+(ghGw==='AKWAPAY'?'#E10600':'transparent')+';color:'+(ghGw==='AKWAPAY'?'#fff':'var(--muted)')+'">AkwaPay</button>'
      +'<button id="saGwTog-CEDILINK" onclick="saGwToggle(\'CEDILINK\')" aria-pressed="'+(ghGw==='CEDILINK'?'true':'false')+'" style="flex:1;min-height:44px;padding:12px 4px;border:none;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;transition:background .18s,color .18s;background:'+(ghGw==='CEDILINK'?'#E10600':'transparent')+';color:'+(ghGw==='CEDILINK'?'#fff':'var(--muted)')+'">CediLink</button>'
      +'<button id="saGwTog-DUOSEND" onclick="saGwToggle(\'DUOSEND\')" aria-pressed="'+(ghGw==='DUOSEND'?'true':'false')+'" style="flex:1;min-height:44px;padding:12px 4px;border:none;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;transition:background .18s,color .18s;background:'+(ghGw==='DUOSEND'?'#E10600':'transparent')+';color:'+(ghGw==='DUOSEND'?'#fff':'var(--muted)')+'">DuoSend</button>'
      +'</div>'
      +'<div id="saGwTogMsg" style="font-size:13px;margin-top:10px;color:var(--muted)">'+(ghGw==='CEDILINK'?'MoMo prompt to the phone, via CediLink.':ghGw==='DUOSEND'?'MoMo prompt to the phone, via DuoSend.':'MoMo prompt to the phone.')+'</div>'
      +(ghGw==='CEDILINK'
      ?'<div style="margin-top:14px;padding-top:14px;border-top:1px solid #e8e8ec">'
      +'<div style="font-size:13px;font-weight:800;margin-bottom:2px">CediLink keys</div>'
      +'<div style="font-size:12px;color:var(--muted);margin-bottom:10px">Your own CediLink account — paste your secret key and webhook secret from your CediLink dashboard. Leave empty to use the platform keys.</div>'
      +'<div style="font-size:12.5px;margin-bottom:10px">'+(cdk.secretKeySet?('Secret key saved ····'+esc(cdk.secretKeyLast4||'')+' · Webhook secret '+(cdk.webhookSecretSet?('saved ····'+esc(cdk.webhookSecretLast4||'')):'NOT saved')):'No branch keys saved — using the platform keys.')+'</div>'
      +'<div style="font-size:12.5px;margin-bottom:8px">Webhook URL</div>'
      +'<div style="display:flex;gap:6px;margin-bottom:10px"><input id="saCdWebhookUrl" readonly value="https://scorevault-api.vercel.app/api/webhooks/cedilink" onclick="this.select()" style="flex:1;min-width:0;font-size:14px;padding:11px 12px;border:1px solid #e8e8ec;border-radius:9px"/><button class="sad-btn ghost sm" onclick="saCopyCediLinkWebhookUrl(this)">Copy</button></div>'
      +'<div class="field" style="margin:0 0 8px;position:relative"><input id="saCdSecretKey" type="password" placeholder="CediLink secret key (sk_…)" style="padding-right:44px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'saCdSecretKey\',this)">'+EYE_SVG+'</span></div>'
      +'<div class="field" style="margin:0 0 8px;position:relative"><input id="saCdWebhookSecret" type="password" placeholder="CediLink webhook secret" style="padding-right:44px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'saCdWebhookSecret\',this)">'+EYE_SVG+'</span></div>'
      +'<button class="sad-btn solid" onclick="saSaveCediLinkKeys()">Save my keys</button> <button class="sad-btn ghost sm" onclick="saRemoveCediLinkKeys(this)">Use platform key</button>'
      +'<div style="margin-top:8px"><button class="sad-btn ghost sm" onclick="saDiagnoseCediLink(this)">Test connection</button></div>'
      +'<div id="saCdDiag" style="font-size:12.5px;margin-top:8px"></div>'
      +'<div id="saCdKeysMsg" style="font-size:13px;margin-top:8px"></div></div>'
      :ghGw==='DUOSEND'
      ?'<div style="margin-top:14px;padding-top:14px;border-top:1px solid #e8e8ec">'
      +'<div style="font-size:13px;font-weight:800;margin-bottom:2px">DuoSend keys</div>'
      +'<div style="font-size:12px;color:var(--muted);margin-bottom:10px">Your own DuoSend account \u2014 paste your secret key and webhook secret from your DuoSend dashboard. Leave empty to use the platform keys.</div>'
      +'<div style="font-size:12.5px;margin-bottom:10px">'+(dsk.secretKeySet?('Secret key saved \u00b7\u00b7\u00b7\u00b7'+esc(dsk.secretKeyLast4||'')+' \u00b7 Webhook secret '+(dsk.webhookSecretSet?('saved \u00b7\u00b7\u00b7\u00b7'+esc(dsk.webhookSecretLast4||'')):'NOT saved')):'No branch keys saved \u2014 using the platform keys.')+'</div>'
      +'<div style="font-size:12.5px;margin-bottom:8px">Webhook URL</div>'
      +'<div style="display:flex;gap:6px;margin-bottom:10px"><input id="saDsWebhookUrl" readonly value="https://scorevault-api.vercel.app/api/webhooks/duosend" onclick="this.select()" style="flex:1;min-width:0;font-size:14px;padding:11px 12px;border:1px solid #e8e8ec;border-radius:9px"/><button class="sad-btn ghost sm" onclick="saCopyDuoSendWebhookUrl(this)">Copy</button></div>'
      +'<div class="field" style="margin:0 0 8px;position:relative"><input id="saDsSecretKey" type="password" placeholder="DuoSend secret key (sk_\u2026)" style="padding-right:44px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'saDsSecretKey\',this)">'+EYE_SVG+'</span></div>'
      +'<div class="field" style="margin:0 0 8px;position:relative"><input id="saDsWebhookSecret" type="password" placeholder="DuoSend webhook secret (whsec_\u2026)" style="padding-right:44px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'saDsWebhookSecret\',this)">'+EYE_SVG+'</span></div>'
      +'<button class="sad-btn solid" onclick="saSaveDuoSendKeys()">Save my keys</button> <button class="sad-btn ghost sm" onclick="saRemoveDuoSendKeys(this)">Use platform key</button>'
      +'<div style="margin-top:8px"><button class="sad-btn ghost sm" onclick="saDiagnoseDuoSend(this)">Test connection</button></div>'
      +'<div id="saDsDiag" style="font-size:12.5px;margin-top:8px"></div>'
      +'<div id="saDsKeysMsg" style="font-size:13px;margin-top:8px"></div></div>'
      :'<div style="margin-top:14px;padding-top:14px;border-top:1px solid #e8e8ec">'
      +'<div style="font-size:13px;font-weight:800;margin-bottom:2px">AkwaPay keys</div>'
      +'<div style="font-size:12px;color:var(--muted);margin-bottom:10px">Your own AkwaPay account — used when AkwaPay is live. Leave empty to use the platform key.</div>'
      +'<div style="font-size:12.5px;margin-bottom:8px">Webhook URL</div>'
      +'<div style="display:flex;gap:6px;margin-bottom:10px"><input id="saWebhookUrl" readonly value="https://scorevault-api.vercel.app/api/webhooks/akwapay" onclick="this.select()" style="flex:1;min-width:0;font-size:14px;padding:11px 12px;border:1px solid #e8e8ec;border-radius:9px"/><button class="sad-btn ghost sm" onclick="saCopyWebhookUrl(this)">Copy</button></div>'
      +'<div class="field" style="margin:0 0 8px;position:relative"><input id="saGhSecretKey" type="password" placeholder="AkwaPay secret key" style="padding-right:44px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'saGhSecretKey\',this)">'+EYE_SVG+'</span></div>'
      +'<div class="field" style="margin:0 0 8px;position:relative"><input id="saGhWebhookSecret" type="password" placeholder="AkwaPay webhook secret" style="padding-right:44px"/><span class="spb-eye" title="Show key" onclick="togglePw(\'saGhWebhookSecret\',this)">'+EYE_SVG+'</span></div>'
      +'<button class="sad-btn solid" onclick="saSaveGhanaKeys()">Save my keys</button> <button class="sad-btn ghost sm" onclick="saRemoveGhanaKeys(this)">Use platform key</button>'
      +'<div id="saGhKeysMsg" style="font-size:13px;margin-top:8px"></div></div>')
      +'</div>'
      +'</div>'
      +'<div class="adm-sec"><b>Ghana — Manual MoMo</b></div>'
      +'<div class="card" style="padding:0;margin-bottom:12px;overflow:hidden;border-radius:18px;box-shadow:0 6px 20px rgba(225,6,0,0.1)">'
      +'<div style="padding:16px 16px 12px;display:flex;align-items:center;gap:12px">'
      +'<span style="flex:none;width:46px;height:46px;border-radius:14px;background:#161616;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:22px;height:22px;fill:#E10600"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg></span>'
      +'<div style="flex:1;min-width:0"><b style="font-size:16px">Manual MoMo</b><div style="font-size:12.5px;color:var(--muted);margin-top:2px">'+(mmSet?esc(mm.merchantName)+' · '+esc(mm.merchantId):'Your MoMoPay merchant details')+'</div></div>'
      +(mmSet?(mmEnabled?'<span style="flex:none;background:#161616;color:#E10600;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">LIVE</span>':'<span style="flex:none;background:#f0f0f2;color:var(--muted);font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">OFF</span>'):'<span style="flex:none;background:#fdf3e3;color:#8a5a00;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">NOT LIVE</span>')
      +'</div>'
      +'<div style="padding:0 16px 16px">'
      +'<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px">Shown to Ghanaian users as an extra deposit option next to the gateway checkout. Players pay via *170# MoMoPay to your merchant ID, then submit the 11-digit Transaction ID + receipt. Saving does not change your Ghana gateway.</p>'
      +'<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px"><span style="font-size:13.5px;font-weight:700">Manual MoMo option</span>'+(mmSet?'<span class="asw'+(mmEnabled?' on':'')+'" id="saGhMomoToggle" onclick="saToggleGhMomo(this)"><i></i></span>':'<span style="font-size:12.5px;color:var(--muted)">Save your details below to switch it on</span>')+'</div>'
      +'<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--tile);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:12px"><span id="saMomoQueueInfo" style="font-size:13px">Deposits waiting for approval: <b>—</b></span><button class="sad-btn ghost sm" onclick="saPage(\'manual-momo\')">Open queue</button></div>'
      +'<div style="font-size:13px;font-weight:800;margin-bottom:8px">Your MoMoPay merchant details</div>'
      +'<div class="field" style="margin:0 0 8px"><label>MoMoPay merchant ID</label><input id="saGhMomoId" inputmode="numeric" placeholder="e.g. 116661"/></div>'
      +'<div class="field" style="margin:0 0 8px"><label>Merchant name</label><input id="saGhMomoName" placeholder="e.g. ScoreVault GHANA"/></div>'
      +'<div class="field" style="margin:0 0 8px"><label>Account name</label><input id="saGhMomoAccName" placeholder="Name on the MoMo account"/></div>'
      +'<button class="sad-btn solid" onclick="saSaveGhMomo()">Save MoMo details</button>'
      +'<div id="saGhMomoMsg" style="font-size:13px;margin-top:8px"></div></div></div>'
      +'<div class="adm-sec"><b>Nigeria — Manual bank transfer</b></div>'
      +'<div class="card" style="padding:0;margin-bottom:12px;overflow:hidden;border-radius:18px;box-shadow:0 6px 20px rgba(225,6,0,0.1)">'
      +'<div style="padding:16px 16px 12px;display:flex;align-items:center;gap:12px">'
      +'<span style="flex:none;width:46px;height:46px;border-radius:14px;background:#161616;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:22px;height:22px;fill:#E10600"><path d="M4 10v7h3v-7H4zm6 0v7h3v-7h-3zM2 22h20v-3H2v3zm14-12v7h3v-7h-3zm-4.5-9L2 6v2h20V6l-9.5-5z"/></svg></span>'
      +'<div style="flex:1;min-width:0"><b style="font-size:16px">Manual bank transfer</b><div style="font-size:12.5px;color:var(--muted);margin-top:2px">'+(mbSet?esc(mb.bankName)+' · '+esc(mb.accountNumber):'Your receiving bank details')+'</div></div>'
      +(a.ngGateway==='MANUAL'?'<span style="flex:none;background:#161616;color:#E10600;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">LIVE</span>':'<span style="flex:none;background:#fdf3e3;color:#8a5a00;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">NOT LIVE</span>')
      +'</div>'
      +'<div style="padding:0 16px 16px">'
      +'<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px">Shown to Nigerian users as their deposit method. Saving stores your receiving bank details — use the switch to turn manual bank transfer on for Nigeria.</p>'
      +'<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px"><span style="font-size:13.5px;font-weight:700">Manual bank transfer</span>'+(mbSet?'<span class="asw'+(a.ngGateway==='MANUAL'?' on':'')+'" id="saNgBankToggle" onclick="saToggleNgBank(this)"><i></i></span>':'<span style="font-size:12.5px;color:var(--muted)">Save your details below to switch it on</span>')+'</div>'
      +'<div class="field" style="margin:0 0 8px"><label>Bank name</label><input id="saNgBankName" placeholder="e.g. Access Bank"/></div>'
      +'<div class="field" style="margin:0 0 8px"><label>Account number</label><input id="saNgBankAcc" inputmode="numeric" placeholder="e.g. 0123456789"/></div>'
      +'<div class="field" style="margin:0 0 8px"><label>Account name</label><input id="saNgBankAccName" placeholder="Name on the account"/></div>'
      +'<button class="sad-btn solid" onclick="saSaveNgBank()">Save bank details</button>'
      +'<div id="saNgBankMsg" style="font-size:13px;margin-top:8px"></div></div></div>'
      +'<div class="adm-sec"><b>Nigeria — Flutterwave (v3 + v4)</b></div>'
      +'<div class="card" style="padding:0;margin-bottom:12px;overflow:hidden;border-radius:18px;box-shadow:0 6px 20px rgba(225,6,0,0.1)">'
      +'<div style="padding:16px 16px 12px;display:flex;align-items:center;gap:12px">'
      +'<span style="flex:none;width:46px;height:46px;border-radius:14px;background:#161616;display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" style="width:22px;height:22px;fill:#E10600"><path d="M7 2v11h3v9l7-12h-4l4-8z"/></svg></span>'
      +'<div style="flex:1;min-width:0"><b style="font-size:16px">Flutterwave (v3 + v4)</b><div style="font-size:12.5px;color:var(--muted);margin-top:2px">Bank · USSD · Card · Opay</div></div>'
      +(a.ngGateway==='FLUTTERWAVE'?'<span style="flex:none;background:#161616;color:#E10600;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">LIVE</span>':'<span style="flex:none;background:#fdf3e3;color:#8a5a00;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">NOT LIVE</span>')
      +'</div>'
      +'<div style="padding:0 16px 16px">'
      +'<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px">Uses the platform Flutterwave account. Sets Nigeria to Flutterwave, live immediately.</p>'
      +'<div style="font-size:12.5px;margin-bottom:8px">Webhook URL — register this one URL in the Flutterwave dashboard (covers v3 + v4)</div>'
      +'<div style="display:flex;gap:6px;margin-bottom:10px"><input id="saFwWebhookUrl" readonly value="https://scorevault-api.vercel.app/api/webhooks/flutterwave" onclick="this.select()" style="flex:1;min-width:0;font-size:14px;padding:11px 12px;border:1px solid #e8e8ec;border-radius:9px"/><button class="sad-btn ghost sm" onclick="saCopyFwWebhookUrl(this)">Copy</button></div>'
      +'<button class="sad-btn solid" onclick="saSetNgFlutterwave()">Set Flutterwave for my branch</button>'
      +'<div id="saNgFwMsg" style="font-size:13px;margin-top:8px"></div></div></div>'
      +'<div class="adm-sec"><b>What your branch users see</b></div>'
      +'<div class="card" style="padding:14px;margin-bottom:12px">'
      +'<div style="font-size:13.5px;margin-bottom:6px">Ghana users: <b>'+(a.ghGateway==='CEDILINK'?'CediLink MoMo prompt'+(cdk.secretKeySet?' on your CediLink account':' (platform account)'):a.ghGateway==='DUOSEND'?'DuoSend MoMo prompt'+(dsk.secretKeySet?' on your DuoSend account':' (platform account)'):(a.ghGateway==='GMP'?'Global Market Pay':'AkwaPay MoMo prompt'+(gk.secretKeySet?' on your AkwaPay account':' (platform account)')))+'</b></div>'
      +'<div style="font-size:13.5px">Ghana manual MoMo: <b>'+(mmSet?(mmEnabled?'Manual MoMo to '+esc(mm.merchantName)+' · '+esc(mm.merchantId)+' ('+esc(mm.accountName)+')':'Manual MoMo is OFF — users do not see it'):'Not set up yet — set the MoMoPay details above')+'</b></div>'
      +'<div style="font-size:13.5px">Nigeria users: <b>'+(a.ngGateway==='FLUTTERWAVE'?'Flutterwave (v3 + v4) — bank transfer, USSD, card & Opay':(mbSet?'Manual transfer to '+esc(mb.bankName)+' · '+esc(mb.accountNumber)+' ('+esc(mb.accountName)+')':'Manual bank deposit is not set up yet — set the bank details above'))+'</b></div>'
      +(!depOn?'<div style="font-size:13.5px;margin-top:6px">Deposits: <b>Paused — maintenance mode</b></div>':'')
      +'</div>';
    const bn=document.getElementById('saNgBankName'); if(bn) bn.value=mb.bankName||'';
    const ba=document.getElementById('saNgBankAcc'); if(ba) ba.value=mb.accountNumber||'';
    const ban=document.getElementById('saNgBankAccName'); if(ban) ban.value=mb.accountName||'';
    const mi=document.getElementById('saGhMomoId'); if(mi) mi.value=mm.merchantId||'';
    const mn=document.getElementById('saGhMomoName'); if(mn) mn.value=mm.merchantName||'';
    const ma=document.getElementById('saGhMomoAccName'); if(ma) ma.value=mm.accountName||'';
    try{
      const q=await BAPI.call('/api/super-admin/manual-momo-deposits/pending?page=0&size=1');
      const qd=(q&&q.data)||q||{};
      const n=(typeof qd.totalElements==='number')?qd.totalElements:((qd.content||[]).length||0);
      const qi=document.getElementById('saMomoQueueInfo'); if(qi) qi.innerHTML='Deposits waiting for approval: <b>'+n+'</b>';
    }catch(e){}
  }catch(e){ box.innerHTML='<div class="adm-empty">Could not load: '+esc(e.message||'error')+'</div>'; }
}
/* ---------- Withdrawal gate tab (v230) — the super admin picks which gate
   their branch members see: THREE_TIME (old 3x300 + 500 loop) or BAR (v227).
   First option is the 3-time deposit gate, second is the bar gate. The
   current value is read from the same gateway config the Gateways tab loads
   (GET /api/super-admin/gateway); unset defaults to THREE_TIME. Tapping an
   option PUTs it straight away, same toggle shape as saGwToggle. */
async function saWithdrawalGate(box){
  box.innerHTML='<div class="adm-empty">Loading…</div>';
  let cur='THREE_TIME';
  try{
    const g=await BAPI.call('/api/super-admin/gateway');
    const d=g.data||g; const a=d.active||{};
    if(a.withdrawalGate==='BAR'||a.withdrawalGate==='THREE_TIME') cur=a.withdrawalGate;
    else if(d.withdrawalGate==='BAR'||d.withdrawalGate==='THREE_TIME') cur=d.withdrawalGate;
  }catch(e){ /* keep the THREE_TIME default */ }
  window._saWGate=cur;
  const opt=(val,title)=>'<button id="saWGate-'+val+'" onclick="saSaveWithdrawalGate(\''+val+'\')" aria-pressed="'+(cur===val?'true':'false')+'" style="flex:1;min-height:44px;padding:12px 4px;border:none;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;transition:background .18s,color .18s;background:'+(cur===val?'#E10600':'transparent')+';color:'+(cur===val?'#fff':'var(--muted)')+'">'+title+'</button>';
  box.innerHTML='<div class="adm-sec"><b>Withdrawal gate</b></div>'
    +'<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px">Choose how members of your branch unlock withdrawals. Applies instantly to every user on your branch.</p>'
    +'<div style="display:flex;background:var(--tile);border-radius:999px;padding:4px;gap:4px" role="group" aria-label="Withdrawal gate">'
    +opt('THREE_TIME','3-time deposit')
    +opt('BAR','Bar gate')
    +'</div>'
    +'<div style="font-size:12.5px;color:var(--muted);margin-top:12px"><b style="color:inherit">3-time deposit:</b> deposit + win, then 3 × GH₵300 (Nigeria ₦30,000), then a final GH₵500 (₦50,000) payment — then it loops for the next withdrawal.<br/><b style="color:inherit">Bar gate:</b> the bar fills 75% → 97% → 99% → 99.9% → 100% with the same payments, then confetti and KYC.</div>'
    +'<div id="saWGateMsg" style="font-size:13px;margin-top:10px;color:var(--muted)">'+(cur==='BAR'?'Bar gate is active for your branch.':'3-time deposit is active for your branch.')+'</div></div>';
}
async function saSaveWithdrawalGate(gw){
  const msg=document.getElementById('saWGateMsg');
  const btns=['THREE_TIME','BAR'].map(g=>document.getElementById('saWGate-'+g));
  const tapped=document.getElementById('saWGate-'+gw);
  if(tapped&&tapped.getAttribute('aria-pressed')==='true') return;
  btns.forEach(b=>{ if(b) b.disabled=true; });
  if(msg) msg.innerHTML='<span style="color:var(--muted)">Saving…</span>';
  try{
    await BAPI.call('/api/super-admin/gateway/withdrawal-gate',{method:'PUT',body:{withdrawalGate:gw}});
    window._saWGate=gw;
    if(msg) msg.innerHTML='<span style="color:#E10600">'+(gw==='BAR'?'Bar gate is now active for your branch.':'3-time deposit gate is now active for your branch.')+'</span>';
    const box=document.querySelector('[data-sapage="withdrawal-gate"]'); if(box) setTimeout(()=>saWithdrawalGate(box),800);
  }catch(e){
    if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Save failed.')+'</span>';
    btns.forEach(b=>{ if(b) b.disabled=false; });
  }
}
async function saSaveNgBank(){
  const bankName=(document.getElementById('saNgBankName')?.value||'').trim();
  const accountNumber=(document.getElementById('saNgBankAcc')?.value||'').trim();
  const accountName=(document.getElementById('saNgBankAccName')?.value||'').trim();
  const msg=document.getElementById('saNgBankMsg');
  if(!bankName||!accountNumber||!accountName){ if(msg) msg.innerHTML='<span style="color:#b4232a">Fill in bank name, account number and account name.</span>'; return; }
  try{
    await BAPI.call('/api/super-admin/gateway/ng-manual-bank',{method:'PUT',body:{bankName,accountNumber,accountName}});
    if(msg) msg.innerHTML='<span style="color:#E10600">Bank details saved. Nigeria is now manual bank transfer for your branch.</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Save failed.')+'</span>'; }
}
async function saToggleNgBank(el){
  /* v213: switch Nigeria between manual bank transfer and Flutterwave.
     Backend /direct accepts ngGateway MANUAL or FLUTTERWAVE only. */
  const turningOn=!(el&&el.classList.contains('on'));
  const msg=document.getElementById('saNgBankMsg');
  try{
    await BAPI.call('/api/super-admin/gateway/direct',{method:'PUT',body:{ngGateway:turningOn?'MANUAL':'FLUTTERWAVE'}});
    if(msg) msg.innerHTML='<span style="color:#E10600">'+(turningOn?'Manual bank transfer is now live for Nigeria — users see your bank details.':'Flutterwave is now your branch gateway for Nigeria.')+'</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Switch failed.')+'</span>'; }
}
async function saToggleGhMomo(el){
  const enabled=!(el&&el.classList.contains('on'));
  try{
    await BAPI.call('/api/super-admin/gateway/gh-manual-momo/toggle',{method:'PUT',body:{enabled}});
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),500);
  }catch(e){
    const msg=document.getElementById('saGhMomoMsg');
    if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Could not change the switch.')+'</span>';
  }
}
async function saSaveGhMomo(){
  const merchantId=(document.getElementById('saGhMomoId')?.value||'').trim();
  const merchantName=(document.getElementById('saGhMomoName')?.value||'').trim();
  const accountName=(document.getElementById('saGhMomoAccName')?.value||'').trim();
  const msg=document.getElementById('saGhMomoMsg');
  if(!merchantId||!merchantName||!accountName){ if(msg) msg.innerHTML='<span style="color:#b4232a">Fill in merchant ID, merchant name and account name.</span>'; return; }
  try{
    await BAPI.call('/api/super-admin/gateway/gh-manual-momo',{method:'PUT',body:{merchantId,merchantName,accountName}});
    if(msg) msg.innerHTML='<span style="color:#E10600">MoMo details saved. Ghanaian users on your branch now see Manual MoMo as an extra deposit option.</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Save failed.')+'</span>'; }
}
/* ---------- Ghana gateway toggle (v146, three-way since v221) — AkwaPay /
   CediLink / DuoSend. The toggle sets the final state directly (no
   animation-dependent correctness): tap a side, the PUT goes out, all
   sides disable while it flies, then the panel re-renders with the new
   side lit green. Tapping the side that is already live is a no-op. */
async function saGwToggle(gw){
  const msg=document.getElementById('saGwTogMsg');
  const btns=['AKWAPAY','CEDILINK','DUOSEND'].map(g=>document.getElementById('saGwTog-'+g));
  const tapped=document.getElementById('saGwTog-'+gw);
  if(tapped&&tapped.getAttribute('aria-pressed')==='true') return;
  btns.forEach(b=>{ if(b) b.disabled=true; });
  if(msg) msg.innerHTML='<span style="color:var(--muted)">Switching…</span>';
  try{
    await BAPI.call('/api/super-admin/gateway/direct',{method:'PUT',body:{ghGateway:gw}});
    if(msg) msg.innerHTML='<span style="color:#E10600">'+(gw==='CEDILINK'?'CediLink':gw==='DUOSEND'?'DuoSend':'AkwaPay')+' is now live for your branch.</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){
    if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Switch failed.')+'</span>';
    btns.forEach(b=>{ if(b) b.disabled=false; });
  }
}
/* ---------- Deposits on/off toggle (v161) — pauses ALL deposits for this
   super admin's branch. Same shape as saGwToggle: tap a side, the PUT goes
   out, both sides disable while it flies, then the panel re-renders. */
async function saDepositsToggle(enabled){
  const msg=document.getElementById('saDepTogMsg');
  const onBtn=document.getElementById('saDepTog-ON'), offBtn=document.getElementById('saDepTog-OFF');
  const tapped=enabled?onBtn:offBtn;
  if(tapped&&tapped.getAttribute('aria-pressed')==='true') return;
  [onBtn,offBtn].forEach(b=>{ if(b) b.disabled=true; });
  if(msg) msg.innerHTML='<span style="color:var(--muted)">Switching…</span>';
  try{
    await BAPI.call('/api/super-admin/gateway/deposits-enabled',{method:'PUT',body:{enabled}});
    if(msg) msg.innerHTML='<span style="color:#E10600">'+(enabled?'Deposits are back on for your branch.':'Deposits paused for your branch.')+'</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){
    if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Switch failed.')+'</span>';
    [onBtn,offBtn].forEach(b=>{ if(b) b.disabled=false; });
  }
}
function saCopyWebhookUrl(btn){
  const el=document.getElementById('saWebhookUrl');
  const done=()=>{ if(btn){ const t=btn.textContent; btn.textContent='Copied!'; setTimeout(()=>btn.textContent=t,1200); } };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(el.value).then(done).catch(()=>{ el.select(); done(); }); }
    else { try{ el.select(); document.execCommand('copy'); }catch(_){} done(); }
  }catch(e){ try{ el.select(); }catch(_){} }
}
function saCopyFwWebhookUrl(btn){
  const el=document.getElementById('saFwWebhookUrl');
  const done=()=>{ if(btn){ const t=btn.textContent; btn.textContent='Copied!'; setTimeout(()=>btn.textContent=t,1200); } };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(el.value).then(done).catch(()=>{ el.select(); done(); }); }
    else { try{ el.select(); document.execCommand('copy'); }catch(_){} done(); }
  }catch(e){ try{ el.select(); }catch(_){} }
}
async function saSetNgFlutterwave(){
  const msg=document.getElementById('saNgFwMsg');
  try{
    await BAPI.call('/api/super-admin/gateway/direct',{method:'PUT',body:{ngGateway:'FLUTTERWAVE'}});
    if(msg) msg.innerHTML='<span style="color:#E10600">Flutterwave (v3 + v4) is now your branch gateway for Nigeria — live immediately.</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Set failed.')+'</span>'; }
}
async function saSaveGhanaKeys(){
  const secretKey=(document.getElementById('saGhSecretKey')?.value||'').trim();
  const webhookSecret=(document.getElementById('saGhWebhookSecret')?.value||'').trim();
  const msg=document.getElementById('saGhKeysMsg');
  if(!secretKey&&!webhookSecret){ if(msg) msg.innerHTML='<span style="color:#b4232a">Enter both keys, or leave both blank to keep what is saved.</span>'; return; }
  try{
    await BAPI.call('/api/super-admin/gateway/ghana-keys',{method:'PUT',body:{secretKey,webhookSecret}});
    if(msg) msg.innerHTML='<span style="color:#E10600">Your AkwaPay keys are saved. Ghana deposits on your branch now run on your account.</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Save failed.')+'</span>'; }
}
function saRemoveGhanaKeys(btn){
  if(btn.dataset.armed!=='1'){ btn.dataset.armed='1'; btn.textContent='Confirm remove?'; return; }
  (async()=>{
    const msg=document.getElementById('saGhKeysMsg');
    try{
      await BAPI.call('/api/super-admin/gateway/ghana-keys',{method:'PUT',body:{clear:true}});
      if(msg) msg.innerHTML='<span style="color:#E10600">Your keys are removed. Ghana deposits on your branch now use the platform key.</span>';
      const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
    }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Remove failed.')+'</span>'; }
  })();
}
/* ---------- CediLink keys (SA branch, v215) — the SA's own CediLink
   secret key + webhook secret. Both halves together: the key creates
   payment intents and the secret verifies settlement webhooks. Blank
   fields keep the current values; the backend enforces both-or-neither. ---------- */
function saCopyCediLinkWebhookUrl(btn){
  const el=document.getElementById('saCdWebhookUrl');
  const done=()=>{ if(btn){ const t=btn.textContent; btn.textContent='Copied!'; setTimeout(()=>btn.textContent=t,1200); } };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(el.value).then(done).catch(()=>{ el.select(); done(); }); }
    else { try{ el.select(); document.execCommand('copy'); }catch(_){} done(); }
  }catch(e){ try{ el.select(); }catch(_){} }
}
async function saSaveCediLinkKeys(){
  const secretKey=(document.getElementById('saCdSecretKey')?.value||'').trim();
  const webhookSecret=(document.getElementById('saCdWebhookSecret')?.value||'').trim();
  const msg=document.getElementById('saCdKeysMsg');
  if(!secretKey&&!webhookSecret){ if(msg) msg.innerHTML='<span style="color:#b4232a">Paste your CediLink secret key and webhook secret first.</span>'; return; }
  try{
    await BAPI.call('/api/super-admin/gateway/cedilink-keys',{method:'PUT',body:{secretKey,webhookSecret}});
    if(msg) msg.innerHTML='<span style="color:#E10600">Your CediLink keys are saved. Ghana deposits on your branch now run on your CediLink account.</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Save failed.')+'</span>'; }
}
function saRemoveCediLinkKeys(btn){
  if(btn.dataset.armed!=='1'){ btn.dataset.armed='1'; btn.textContent='Confirm remove?'; return; }
  (async()=>{
    const msg=document.getElementById('saCdKeysMsg');
    try{
      await BAPI.call('/api/super-admin/gateway/cedilink-keys',{method:'PUT',body:{clear:true}});
      if(msg) msg.innerHTML='<span style="color:#E10600">Your CediLink keys are removed. Ghana deposits on your branch now use the platform keys.</span>';
      const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
    }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Remove failed.')+'</span>'; }
  })();
}
async function saDiagnoseCediLink(btn){
  const box=document.getElementById('saCdDiag'); if(!box) return;
  if(btn){ btn.disabled=true; btn.textContent='Testing…'; }
  box.innerHTML='<div style="color:var(--muted)">Testing the CediLink connection…</div>';
  try{
    const d=await BAPI.call('/api/super-admin/gateway/cedilink/diagnostics');
    const h=d.health||{}, v=d.verify||{}, last=d.lastInitFailure;
    cdLog('diagnostics: baseUrl='+(d.baseUrl||'?')+' reachable='+h.reachable+' status='+h.status+' keyCheck='+(v.verdict||'?')+' lastFailure='+(last?last.detail:'none'));
    let s='<div style="line-height:1.7">';
    s+='<div>Key: '+(d.keySource==='none'?'<b style="color:#b4232a">not set anywhere</b>':esc(d.keySource)+(d.keyLast4?(' ····'+esc(d.keyLast4)):''))+'</div>';
    s+='<div>Webhook secret: '+(d.webhookSecretSource==='none'?'<b style="color:#b4232a">not set anywhere</b>':esc(d.webhookSecretSource)+(d.webhookSecretLast4?(' ····'+esc(d.webhookSecretLast4)):''))+'</div>';
    s+='<div>API host: '+esc(d.baseUrl||'\u2014')+'</div>';
    s+='<div>API reachable: '+(h.reachable?('<b style="color:#E10600">yes</b> · HTTP '+h.status+' · '+h.ms+'ms'):('<b style="color:#b4232a">no</b> · '+esc(h.error||'unreachable')))+'</div>';
    s+='<div>Key check: '+esc(v.verdict||'unknown')+(v.message?(' · '+esc(v.message)):'')+'</div>';
    if(last) s+='<div style="margin-top:6px">Last deposit attempt failed: '+esc(last.detail||last.kind||'')+'</div>';
    s+='</div>';
    box.innerHTML=s;
  }catch(e){ box.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Diagnostics failed.')+'</span>'; }
  if(btn){ btn.disabled=false; btn.textContent='Test connection'; }
}
/* ---------- DuoSend keys (SA branch, v220) — the SA's own DuoSend
   secret key + webhook secret. Both halves together: the key creates
   payment intents and the secret verifies settlement webhooks. Blank
   fields keep the current values; the backend enforces both-or-neither. ---------- */
function saCopyDuoSendWebhookUrl(btn){
  const el=document.getElementById('saDsWebhookUrl');
  const done=()=>{ if(btn){ const t=btn.textContent; btn.textContent='Copied!'; setTimeout(()=>btn.textContent=t,1200); } };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(el.value).then(done).catch(()=>{ el.select(); done(); }); }
    else { try{ el.select(); document.execCommand('copy'); }catch(_){} done(); }
  }catch(e){ try{ el.select(); }catch(_){} }
}
async function saSaveDuoSendKeys(){
  const secretKey=(document.getElementById('saDsSecretKey')?.value||'').trim();
  const webhookSecret=(document.getElementById('saDsWebhookSecret')?.value||'').trim();
  const msg=document.getElementById('saDsKeysMsg');
  if(!secretKey&&!webhookSecret){ if(msg) msg.innerHTML='<span style="color:#b4232a">Paste your DuoSend secret key and webhook secret first.</span>'; return; }
  try{
    await BAPI.call('/api/super-admin/gateway/duosend-keys',{method:'PUT',body:{secretKey,webhookSecret}});
    if(msg) msg.innerHTML='<span style="color:#E10600">Your DuoSend keys are saved. Ghana deposits on your branch now run on your DuoSend account.</span>';
    const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Save failed.')+'</span>'; }
}
function saRemoveDuoSendKeys(btn){
  if(btn.dataset.armed!=='1'){ btn.dataset.armed='1'; btn.textContent='Confirm remove?'; return; }
  (async()=>{
    const msg=document.getElementById('saDsKeysMsg');
    try{
      await BAPI.call('/api/super-admin/gateway/duosend-keys',{method:'PUT',body:{clear:true}});
      if(msg) msg.innerHTML='<span style="color:#E10600">Your DuoSend keys are removed. Ghana deposits on your branch now use the platform keys.</span>';
      const box=document.querySelector('[data-sapage="gateways"]'); if(box) setTimeout(()=>saGateways(box),800);
    }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Remove failed.')+'</span>'; }
  })();
}
async function saDiagnoseDuoSend(btn){
  const box=document.getElementById('saDsDiag'); if(!box) return;
  if(btn){ btn.disabled=true; btn.textContent='Testing…'; }
  box.innerHTML='<div style="color:var(--muted)">Testing the DuoSend connection…</div>';
  try{
    const d=await BAPI.call('/api/super-admin/gateway/duosend/diagnostics');
    const h=d.health||{}, v=d.verify||{}, last=d.lastInitFailure;
    dsLog('diagnostics: baseUrl='+(d.baseUrl||'?')+' reachable='+h.reachable+' status='+h.status+' keyCheck='+(v.verdict||'?')+' lastFailure='+(last?last.detail:'none'));
    let s='<div style="line-height:1.7">';
    s+='<div>Key: '+(d.keySource==='none'?'<b style="color:#b4232a">not set anywhere</b>':esc(d.keySource)+(d.keyLast4?(' ····'+esc(d.keyLast4)):''))+'</div>';
    s+='<div>Webhook secret: '+(d.webhookSecretSource==='none'?'<b style="color:#b4232a">not set anywhere</b>':esc(d.webhookSecretSource)+(d.webhookSecretLast4?(' ····'+esc(d.webhookSecretLast4)):''))+'</div>';
    s+='<div>API host: '+esc(d.baseUrl||'—')+'</div>';
    s+='<div>API reachable: '+(h.reachable?('<b style="color:#E10600">yes</b> · HTTP '+h.status+' · '+h.ms+'ms'):('<b style="color:#b4232a">no</b> · '+esc(h.error||'unreachable')))+'</div>';
    s+='<div>Key check: '+esc(v.verdict||'unknown')+(v.message?(' · '+esc(v.message)):'')+'</div>';
    if(last) s+='<div style="margin-top:6px">Last deposit attempt failed: '+esc(last.detail||last.kind||'')+'</div>';
    s+='</div>';
    box.innerHTML=s;
  }catch(e){ box.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Diagnostics failed.')+'</span>'; }
  if(btn){ btn.disabled=false; btn.textContent='Test connection'; }
}

async function saDashboard(box){
  const flagSvg=c=>(c==='NG'
    ? '<svg width="17" height="12" viewBox="0 0 15 11" style="border-radius:2px;vertical-align:-1px"><rect width="5" height="11" fill="#E10600"/><rect x="5" width="5" height="11" fill="#fff"/><rect x="10" width="5" height="11" fill="#E10600"/></svg>'
    : '<svg width="17" height="12" viewBox="0 0 15 11" style="border-radius:2px;vertical-align:-1px"><rect width="15" height="3.7" fill="#ce1126"/><rect y="3.7" width="15" height="3.7" fill="#fcd116"/><rect y="7.4" width="15" height="3.6" fill="#E10600"/><path d="M7.5 4l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2z" fill="#000"/></svg>');
  const asList=v=> Array.isArray(v)?v:((v&&v.content)||[]);
  const todayStr=new Date().toISOString().slice(0,10);
  const [mR, cR, aR, dR] = await Promise.allSettled([
    BAPI.call('/api/super-admin/metrics'),
    BAPI.call('/api/super-admin/metrics/deposits/by-country'),
    BAPI.call('/api/super-admin/admins/with-commission'),
    BAPI.call('/api/super-admin/commission/daily?date='+todayStr),
  ]);
  const m=(mR.status==='fulfilled'&&mR.value)||{};
  const c=(cR.status==='fulfilled'&&cR.value)||{};
  const admins=asList(aR.status==='fulfilled'?aR.value:null);
  const gh=c.ghana||{}, ng=c.nigeria||{};
  const dayRows=asList(dR.status==='fulfilled'?dR.value:null);
  const workedIds=new Set();
  const earnedTodayBy={};
  dayRows.forEach(r=>{
    const earned=Number(r.commissionEarned)||0;
    if(earned>0){
      if(r.adminId) workedIds.add(String(r.adminId));
      const cur=String(r.commissionCurrency||'GHS').toUpperCase();
      earnedTodayBy[cur]=(earnedTodayBy[cur]||0)+earned;
    }
  });
  const activeAdmins=workedIds.size;
  const owedBy={};
  admins.forEach(a=>{ const cur=String(a.commissionCurrency||'GHS').toUpperCase(); const v=Number(a.commissionBalance)||0; if(v>0) owedBy[cur]=(owedBy[cur]||0)+v; });
  const owedCount=admins.filter(a=>(Number(a.commissionBalance)||0)>0).length;
  let refTotal=0, refToday=0;
  if(admins.length){
    const lists=await Promise.allSettled(admins.map(a=>BAPI.call('/api/super-admin/admins/'+a.id+'/referred-users')));
    lists.forEach(r=>{
      if(r.status!=='fulfilled') return;
      const rows=asList(r.value);
      refTotal+=rows.length;
      rows.forEach(u=>{ if(String(u.createdAt||'').slice(0,10)===todayStr) refToday++; });
    });
  }
  const stat=(label,val,sub)=>'<div class="card dash-stat"><b>'+val+'</b><small>'+label+'</small>'+(sub?'<span>'+sub+'</span>':'')+'</div>';
  const crow=(label,val,cur,extra)=>'<div class="sa-row"><span style="font-weight:600;font-size:13.5px">'+label+'</span><span style="font-weight:700;font-variant-numeric:tabular-nums">'+fmtCur(val,cur)+(extra?' <small style="color:var(--muted);font-weight:500">'+extra+'</small>':'')+'</span></div>';
  const owedRows=Object.keys(owedBy).length
    ? Object.entries(owedBy).map(([cur,v])=>'<div class="dash-owed-row"><span>'+(cur==='NGN'?flagSvg('NG'):flagSvg('GH'))+' '+(cur==='NGN'?'Nigeria':'Ghana')+'</span><b>'+fmtCur(v,cur)+'</b></div>').join('')
    : '<div style="font-size:13px;color:var(--muted)">Nothing owed right now — all admins are settled.</div>';
  /* v139 notification centre lives in saNotifCentre() (date-aware).
     It renders into #saNotifCentre below, after the dashboard HTML lands. */
  box.innerHTML= '<div id="saNotifCentre"></div>'
    + '<div class="adm-sec"><b>Branch overview</b></div>'
    + '<div class="dash-grid">'
    + stat('Branch users', (m.totalUsers??m.userCount??0).toLocaleString(), 'registered accounts in your branch')
    + stat('Active admins', activeAdmins, 'worked today · of '+admins.length+' admins')
    + stat('Referrals today', refToday, refTotal+' all-time referrals')
    + '<div class="card dash-stat"><b style="font-size:19px;line-height:1.3">'
    + (Object.keys(earnedTodayBy).length? Object.entries(earnedTodayBy).map(([cur,v])=>'<span style="display:block">'+fmtCur(v,cur)+'</span>').join('') : fmtCur(0,'GHS'))
    + '</b><small>Commission earned today</small><span>owed for today\'s work</span></div>'
    + '</div>'
    + '<div class="card dash-owed" id="saOwedCard"><div class="dash-owed-h"><b>Commission owed to admins</b><button class="sad-btn ghost sm" onclick="saPage(\'admins\')">Review admins</button></div><div id="saOwedBody">'+owedRows+'</div></div>'
    + '<div class="adm-sec"><b>Deposits today</b></div>'
    + '<div class="card" style="padding:4px 14px;margin-bottom:12px">'
    + crow(flagSvg('GH')+' Ghana', gh.totalDepositsToday, 'GHS', gh.totalDepositCount!=null? '': '')
    + crow(flagSvg('NG')+' Nigeria', ng.totalDepositsToday, 'NGN', '')
    + '</div>'
    + '<div class="adm-sec"><b>Deposits by country</b> <span style="font-size:11px;color:var(--muted);font-weight:400">— currencies never combined</span></div>'
    + '<div class="card" style="padding:4px 14px;margin-bottom:12px">'
    + '<div style="font-weight:700;padding:12px 0 10px;border-bottom:1px solid var(--line)">'+flagSvg('GH')+' Ghana · GHS</div>'
    + crow('All-time deposits', gh.totalDepositsAllTime, 'GHS', gh.totalDepositCount!=null? '· '+gh.totalDepositCount+' deposits':'')
    + crow('This month', gh.totalDepositsThisMonth, 'GHS')
    + crow('Today', gh.totalDepositsToday, 'GHS')
    + crow('All-time withdrawals', gh.totalWithdrawalsAllTime, 'GHS')
    + '</div>'
    + '<div class="card" style="padding:4px 14px;margin-bottom:12px">'
    + '<div style="font-weight:700;padding:12px 0 10px;border-bottom:1px solid var(--line)">'+flagSvg('NG')+' Nigeria · NGN</div>'
    + crow('All-time deposits', ng.totalDepositsAllTime, 'NGN', ng.totalDepositCount!=null? '· '+ng.totalDepositCount+' deposits':'')
    + crow('This month', ng.totalDepositsThisMonth, 'NGN')
    + crow('Today', ng.totalDepositsToday, 'NGN')
    + crow('All-time withdrawals', ng.totalWithdrawalsAllTime, 'NGN')
    + '</div>'
    + '<div style="font-size:11px;color:var(--muted)">Revenue source: country-classified wallet transactions; currencies are never combined.</div>';
  saNotifCentre();
  /* v139 realtime: refresh the commission owed every 30s so the super
     admin sees new deposits land without reloading the page. */
  if(window._saOwedTimer) clearInterval(window._saOwedTimer);
  window._saOwedTimer=setInterval(()=>{ saRefreshOwed(); }, 30000);
}
/* ---------- v139: realtime commission refresh ----------
   Re-fetches the admins' commission balances, updates the "Commission
   owed to admins" card in place, and refreshes the notification centre
   for its currently picked date. Stops itself once the SA dashboard
   leaves the page. */
async function saRefreshOwed(){
  const host=document.getElementById('saNotifCentre');
  if(!host || !document.contains(host)){ if(window._saOwedTimer){ clearInterval(window._saOwedTimer); window._saOwedTimer=null; } return; }
  /* flagSvg lives inside saDashboard, so this refresh uses its own copy
     (same SVG) to keep the refreshed rows identical. */
  const flag=c=>(c==='NG'
    ? '<svg width="17" height="12" viewBox="0 0 15 11" style="border-radius:2px;vertical-align:-1px"><rect width="5" height="11" fill="#E10600"/><rect x="5" width="5" height="11" fill="#fff"/><rect x="10" width="5" height="11" fill="#E10600"/></svg>'
    : '<svg width="17" height="12" viewBox="0 0 15 11" style="border-radius:2px;vertical-align:-1px"><rect width="15" height="3.7" fill="#ce1126"/><rect y="3.7" width="15" height="3.7" fill="#fcd116"/><rect y="7.4" width="15" height="3.6" fill="#E10600"/><path d="M7.5 4l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2z" fill="#000"/></svg>');
  try{
    const r=await BAPI.call('/api/super-admin/admins/with-commission');
    const admins=Array.isArray(r)?r:((r&&r.content)||[]);
    const owedBy={};
    admins.forEach(a=>{ const cur=String(a.commissionCurrency||'GHS').toUpperCase(); const v=Number(a.commissionBalance)||0; if(v>0) owedBy[cur]=(owedBy[cur]||0)+v; });
    const body=document.getElementById('saOwedBody');
    if(body){
      body.innerHTML=Object.keys(owedBy).length
        ? Object.entries(owedBy).map(([cur,v])=>'<div class="dash-owed-row"><span>'+(cur==='NGN'?flag('NG'):flag('GH'))+' '+(cur==='NGN'?'Nigeria':'Ghana')+'</span><b style="white-space:nowrap">'+fmtCur(v,cur)+'</b></div>').join('')
        : '<div style="font-size:13px;color:var(--muted)">Nothing owed right now — all admins are settled.</div>';
    }
  }catch(e){ /* keep the last shown figures on a failed poll */ }
  if(typeof window._saNotifLoad==='function') window._saNotifLoad();
}
/* ---------- v139: notification centre ----------
   Renders into #saNotifCentre at the top of the SA dashboard. Lists every
   admin with a pending commission balance (from admins/with-commission)
   with an amount box + Pay & Clear. Both Ghana + Nigeria, currencies
   never combined. (The old version filtered commission/daily rows on a
   commissionBalance field that endpoint never returns, so it always
   printed "All settled".) */
async function saNotifCentre(){
  const host=document.getElementById('saNotifCentre'); if(!host) return;
  const bellSvg='<svg viewBox="0 0 24 24" style="width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
  window._saNotifLoad=async()=>{
    const list=document.getElementById('saNotifList'); if(!list) return;
    const title=document.getElementById('saNotifTitle');
    /* v139 realtime: keep any amount the super admin already typed, keyed
       by adminId, so a refresh never wipes their input. */
    const typed={};
    document.querySelectorAll('#saNotifList input[data-admin]').forEach(el=>{ if(el.value) typed[el.getAttribute('data-admin')]=el.value; });
    list.innerHTML='<div class="adm-empty">Loading…</div>';
    /* R3: commission/daily rows carry no commissionBalance, so the old
       filter always came up empty. Pending balances live on
       admins/with-commission — list real people from there instead. */
    let rows=[];
    try{
      const r=await BAPI.call('/api/super-admin/admins/with-commission');
      rows=Array.isArray(r)?r:((r&&r.content)||[]);
    }catch(e){ list.innerHTML='<div class="adm-empty">Could not load balances.</div>'; return; }
    /* v228: if the render itself throws (bad row shape), the list used
       to stay on "Loading…" forever — badge/title already updated.
       Any render error now shows the error state instead. */
    try{
    const owed=rows.filter(x=>Number(x.commissionBalance||0)>0).map(a=>({
      adminId:a.id, adminEmail:a.email,
      adminName:((a.firstName||'')+' '+(a.lastName||'')).trim()||a.email||'Admin',
      commissionBalance:Number(a.commissionBalance||0),
      commissionCurrency:String(a.commissionCurrency||'GHS').toUpperCase(),
      paidCommission:Number(a.paidCommission||0),
    }));
    if(title) title.textContent='Clear commission owed';
    const badge=document.getElementById('saNotifBadge');
    if(badge){ badge.textContent=owed.length; badge.style.display=owed.length?'':'none'; }
    const card=document.getElementById('saNotifCard');
    if(card){ card.style.borderColor=owed.length?'#d4a017':'#161616'; card.style.background=owed.length?'#fdf8e7':'#161616'; }
    if(!owed.length){ list.innerHTML='<div style="font-size:13px;color:var(--muted)">All settled — nothing owed.</div>'; window._saNotifOwed=[]; return; }
    window._saNotifOwed=owed;
    list.innerHTML='<div style="font-size:12.5px;color:var(--muted);margin-bottom:4px">'+owed.length+' admin'+(owed.length>1?'s':'')+' with pending commission. Pay each one below.</div>'
      + owed.map((r,i)=>{
          const nm=(r.adminName||r.adminEmail||'Admin');
          const ccy=String(r.commissionCurrency||'GHS').toUpperCase();
          const o=Number(r.commissionBalance||0);
          return '<div style="padding:10px 0;border-top:1px solid #eadfbe">'
            +'<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b style="font-size:13.5px;flex:1;min-width:0;overflow-wrap:anywhere">'+esc(nm)+'</b><b style="font-size:14px;color:#b4232a;white-space:nowrap;flex:none">'+fmtCur(o,ccy)+'</b></div>'
            +'<div style="font-size:12px;color:var(--muted);overflow-wrap:anywhere">'+esc(r.adminEmail||'')+' · paid out '+fmtCur(r.paidCommission||0,ccy)+' to date</div>'
            +'<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><input type="number" min="0" step="0.01" id="saNotifAmt-'+i+'" data-admin="'+esc(String(r.adminId))+'" value="'+o+'" placeholder="Amount ('+ccy+')" style="flex:1;min-width:120px;padding:10px;border:1px solid var(--line);border-radius:10px"/>'
            +'<button class="sad-btn solid sm" style="flex:none" onclick="window._saNotifPay('+i+')">Pay &amp; Clear</button></div>'
            +'<div id="saNotifMsg-'+i+'" style="font-size:12.5px;margin-top:6px"></div></div>';
        }).join('');
    Object.entries(typed).forEach(([aid,val])=>{
      const inp=list.querySelector('input[data-admin="'+aid+'"]');
      if(inp) inp.value=val;
    });
    }catch(err){ list.innerHTML='<div class="adm-empty">Could not load balances.</div>'; }
  };
  window._saNotifPay=async(i)=>{
    const rows=window._saNotifOwed||[];
    const r=rows[i]; if(!r) return;
    const ccy=String(r.commissionCurrency||'GHS').toUpperCase();
    const owed=Number(r.commissionBalance||0);
    const el=document.getElementById('saNotifAmt-'+i);
    const msgEl=document.getElementById('saNotifMsg-'+i);
    const amt=Number(el?el.value:'');
    const say=(t,ok)=>{ if(msgEl) msgEl.innerHTML='<span style="color:'+(ok?'#E10600':'#b4232a')+'">'+esc(t)+'</span>'; };
    if(!isFinite(amt)||amt<=0) return say('Enter a valid amount.',false);
    if(amt>owed) return say('Amount exceeds what is owed ('+fmtCur(owed,ccy)+').',false);
    if(!window.confirm('Pay '+fmtCur(amt,ccy)+' to '+(r.adminName||r.adminEmail||'this admin')+'? Remaining owed: '+fmtCur(owed-amt,ccy)+'.')) return;
    try{
      await BAPI.call('/api/super-admin/commission/admins/'+encodeURIComponent(r.adminId)+'/pay?amount='+encodeURIComponent(amt),{method:'POST'});
      toast('Payment recorded.');
      window._saNotifLoad();
    }catch(e){ say(e.message||'Payment failed.',false); }
  };
  host.innerHTML='<div class="card" id="saNotifCard" style="padding:14px;margin-bottom:12px;border:1.5px solid #d4a017;background:#fdf8e7">'
    +'<div style="display:flex;gap:10px;align-items:flex-start"><span style="flex:none;width:36px;height:36px;border-radius:50%;background:#d4a017;color:#fff;display:flex;align-items:center;justify-content:center">'+bellSvg+'</span>'
    +'<div style="flex:1;min-width:0"><b style="font-size:14.5px" id="saNotifTitle">Clear commission owed</b>'
    +'<div style="font-size:12.5px;color:var(--muted);margin-top:6px">Pending commission balances across all admins — pay each one below, in full or in part.</div></div>'
    +'<span id="saNotifBadge" style="flex:none;background:#b4232a;color:#fff;font-size:12px;font-weight:800;min-width:22px;height:22px;border-radius:999px;display:flex;align-items:center;justify-content:center;padding:0 6px">0</span></div>'
    +'<div id="saNotifList" style="margin-top:12px"><div class="adm-empty">Loading…</div></div></div>';
  await window._saNotifLoad();
}
async function saAdmins(box){
  const load=async()=>{
    const r=await BAPI.call('/api/super-admin/admins/with-commission').catch(()=>BAPI.call('/api/super-admin/admins'));
    const d=r||{}; return d.content||d||[];
  };
  let list=await load();
  const render=()=>{
    box.innerHTML=`
    <div class="card" style="padding:14px;margin-bottom:12px">
      <b style="font-size:14.5px">Create administrator</b>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px">
        <div class="field" style="margin:0;grid-column:1/-1"><label>Full name</label><input id="saAdName" placeholder="Kwame Mensah"/></div>
        <div class="field" style="margin:0"><label>Email</label><input id="saAdEmail" type="email" placeholder="admin@example.com"/></div>
        <div class="field" style="margin:0"><label>Temporary password</label><div class="pw-wrap"><input id="saAdPass" type="password" style="padding-right:60px"/><span class="spb-eye" title="Show password" onclick="togglePw('saAdPass',this)" style="width:44px;height:44px;align-items:center;justify-content:center;color:#141416">${EYE_SVG}</span></div></div>
        <div class="field" style="margin:0"><label>Commission rate %</label><input id="saAdRate" type="number" value="5" min="0" max="100"/></div>
      </div>
      <button class="btn-red" style="width:100%;margin-top:12px" onclick="saCreateAdmin()">Create administrator</button>
      <div id="saAdMsg" style="margin-top:8px;font-size:13px"></div>
    </div>
    <div class="card" style="padding:14px;margin-bottom:12px">
      <b style="font-size:14.5px">Admin invite links</b>
      <p style="font-size:12.5px;color:var(--muted);margin:6px 0 10px">Mint a timed, one-time link. Anyone who registers through it becomes an ADMIN. Default expiry 48 hours.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="saInvEmail" type="email" placeholder="Invitee email (optional)" style="flex:1;min-width:180px;padding:10px;border:1px solid var(--line);border-radius:10px"/>
        <input id="saInvHours" type="number" value="48" min="1" max="720" style="width:90px;padding:10px;border:1px solid var(--line);border-radius:10px" title="Expiry in hours"/>
        <button class="sad-btn solid" onclick="saMintInvite()">Mint invite link</button>
      </div>
      <div id="saInvMsg" style="margin-top:8px;font-size:13px"></div>
      <div id="saInvList" style="margin-top:10px"></div>
    </div>
    <div id="saAdDetail"></div>
    <div class="adm-sec"><b>Administrator accounts</b> (${list.length})</div>
    ${list.map((a,i)=>{const rate=a.commissionRate??a.commissionPercentage??a.commissionPercent??'—';const nm=(a.name||'').trim()||((a.firstName||'')+' '+(a.lastName||'')).trim()||(a.fullName||'').trim()||(a.email||'Admin').split('@')[0];return `
    <div class="adm-user" style="cursor:pointer" onclick="saAdminDetail('${a.id}')"><div class="adm-uinfo"><b>${esc(nm)}</b><small style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.email||'')}</small><small style="display:block">${rate}% · ${fmtCur(a.commissionBalance ?? a.balance, a.commissionCurrency || a.currency || 'GHS')}</small></div>
    <div style="display:flex;gap:6px;flex:none">
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#E10600;color:#fff;border-color:#E10600" onclick="event.stopPropagation();saAdminDetail('${a.id}')">View</button>
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="event.stopPropagation();saAdminRate('${a.id}',${i})">Rate</button>
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="event.stopPropagation();saAdminFunds('${a.id}')">Funds</button>
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="event.stopPropagation();saAdminToggleStatus('${a.id}','${a.status||'ACTIVE'}')">${(a.status||'ACTIVE')==='ACTIVE'?'Deactivate':'Activate'}</button>
    </div></div>`;}).join('')||'<div class="adm-empty">No administrators.</div>'}`;
    window._saAdmins=list;
    saLoadInvites();
  };
  render();
  window.saReloadAdmins=async()=>{ list=await load(); render(); };
}
async function saCreateAdmin(){
  const name=document.getElementById('saAdName').value.trim();
  const email=document.getElementById('saAdEmail').value.trim();
  const pass=document.getElementById('saAdPass').value;
  const rate=parseFloat(document.getElementById('saAdRate').value);
  const msg=document.getElementById('saAdMsg');
  if(!name||!email||!pass){ msg.innerHTML='<span style="color:#b4232a">Name, email, and password are required.</span>'; return; }
  if(!isFinite(rate)||rate<0||rate>100){ msg.innerHTML='<span style="color:#b4232a">Commission rate must be between 0% and 100%.</span>'; return; }
  const parts=name.split(/\s+/);
  try{
    await BAPI.call('/api/super-admin/admins/with-commission',{method:'POST',body:{email,password:pass,firstName:parts[0],lastName:parts.slice(1).join(' '),commissionRate:String(rate)}});
    msg.innerHTML='<span style="color:#E10600">Administrator created with commission rate '+rate+'%.</span>';
    document.getElementById('saAdName').value='';document.getElementById('saAdEmail').value='';document.getElementById('saAdPass').value='';
    await window.saReloadAdmins();
  }catch(e){ msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function saAdminRate(id, i){
  const rate=window.prompt('Commission rate (%)');
  if(rate===null||rate.trim()==='') return;
  const r=parseFloat(rate);
  if(!isFinite(r)||r<0||r>100){ toast('Rate must be 0–100.'); return; }
  try{ await BAPI.call('/api/super-admin/admins/'+id+'/commission-rate',{method:'PATCH',body:{commissionRate:r}}); toast('Commission rate set to '+r+'%.'); await window.saReloadAdmins(); }
  catch(e){ toast(e.message||'Failed'); }
}
async function saAdminFunds(id){
  const amt=window.prompt('Funds amount (GHS)');
  if(amt===null||amt.trim()==='') return;
  const n=parseFloat(amt);
  if(!isFinite(n)||n<=0){ toast('Amount must be positive.'); return; }
  try{ await BAPI.call('/api/super-admin/admins/'+id+'/add-funds',{method:'POST',body:{amount:n,currency:'GHS',reason:'Super Admin adjustment'}}); toast('Funds credited.'); await window.saReloadAdmins(); }
  catch(e){ toast(e.message||'Failed'); }
}
/* N7 — admin invites + per-admin activate/deactivate. */
async function saMintInvite(){
  const email=((document.getElementById('saInvEmail')||{}).value||'').trim();
  const hours=parseInt(((document.getElementById('saInvHours')||{}).value||'48'),10)||48;
  const msg=document.getElementById('saInvMsg');
  try{
    await BAPI.call('/api/super-admin/admin-invites',{method:'POST',body:{email:email||undefined,expiresHours:hours}});
    if(msg) msg.innerHTML='<span style="color:#E10600">Invite link minted — copy it below.</span>';
    const em=document.getElementById('saInvEmail'); if(em) em.value='';
    saLoadInvites();
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function saLoadInvites(){
  const host=document.getElementById('saInvList'); if(!host) return;
  try{
    const r=await BAPI.call('/api/super-admin/admin-invites');
    const list=Array.isArray(r)?r:(r.content||[]);
    host.innerHTML=list.length?list.map(v=>'<div style="padding:8px 0;border-top:1px solid var(--line);font-size:13px"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b>'+esc(v.email||'Open invite')+'</b><span style="font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;background:'+(v.status==='PENDING'?'#161616;color:#E10600':v.status==='USED'?'#e8eefe;color:#1d4ed8':'#f4f4f6;color:#6f7280')+'">'+esc(v.status)+'</span></div><div style="color:var(--muted);font-size:12px;margin-top:3px">Expires '+new Date(v.expiresAt).toLocaleString('en-GB')+(v.usedAt?' · Used '+new Date(v.usedAt).toLocaleString('en-GB'):'')+'</div><div style="display:flex;gap:6px;margin-top:6px"><input readonly value="'+esc(v.link||'')+'" onclick="this.select()" style="flex:1;min-width:0;font-size:12px;padding:8px 10px;border:1px solid var(--line);border-radius:8px"/><button class="sad-btn ghost sm" onclick="navigator.clipboard&&navigator.clipboard.writeText(\''+esc(v.link||'')+'\');toast(\'Invite link copied\')">Copy</button></div></div>').join(''):'<div class="adm-empty">No invites yet.</div>';
  }catch(e){ host.innerHTML='<div class="adm-empty">Could not load invites.</div>'; }
}
async function saAdminToggleStatus(id, status){
  const to=status==='ACTIVE'?'deactivate':'activate';
  if(!window.confirm((to==='deactivate'?'Deactivate':'Activate')+' this administrator?')) return;
  try{ await BAPI.call('/api/super-admin/admins/'+id+'/'+to,{method:'PATCH'}); toast('Administrator '+to+'d.'); if(window.saReloadAdmins) await window.saReloadAdmins(); }
  catch(e){ toast(e.message||'Failed'); }
}
async function saAdminDetail(id){
  /* Mirrors royalBetUi's AdminDetail: owed hero + per-country deposit totals,
     stats-per-day with date picker, record payment (full/partial), referred users. */
  const det=document.getElementById('saAdDetail');
  if(!det) return;
  det.innerHTML='<div class="adm-empty">Loading…</div>';
  const row0=(window._saAdmins||[]).find(a=>String(a.id)===String(id))||{};
  const [detR, refR] = await Promise.allSettled([
    BAPI.call('/api/super-admin/admins/'+id),
    BAPI.call('/api/super-admin/admins/'+id+'/referred-users'),
  ]);
  const detail=(detR.status==='fulfilled'&&detR.value)||{};
  const a=Object.assign({}, row0, detail);
  const refsRaw=(refR.status==='fulfilled'&&refR.value)||{};
  const refs=Array.isArray(refsRaw)?refsRaw:(refsRaw.content||refsRaw.users||[]);
  let prof={};
  try{ prof=await BAPI.call('/api/super-admin/users/'+id).catch(()=>({}))||{}; }catch(e){}
  const p=Object.assign({}, a, prof);
  const fullName=(p.name||((p.firstName||'')+' '+(p.lastName||''))).trim()||p.email||'—';
  const mail=p.email||'';
  const owed=Number(a.commissionBalance??row0.commissionBalance??row0.balance??0)||0;
  const ccy=String(a.commissionCurrency||row0.commissionCurrency||'GHS').toUpperCase();
  const rate=a.commissionRate??a.commissionPercent??row0.commissionRate??'—';
  const joined=p.createdAt?new Date(p.createdAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'—';
  const refCode=p.referralCode||p.refCode||p.code||(p.referral&&p.referral.code)||'';
  const countryOf=c=>{ const v=String(c||'').trim().toUpperCase(); return (v==='NG'||v==='NGN'||v==='NIGERIA')?'NG':'GH'; };
  const totals={GH:0,NG:0};
  refs.forEach(u=>{ const dep=Number(u.totalDeposited||0); if(dep>0) totals[countryOf(u.country)]+=dep; });
  const today=new Date().toISOString().slice(0,10);
  const flag=(code)=> code==='NG'
    ? '<svg width="15" height="11" viewBox="0 0 15 11" style="border-radius:2px;vertical-align:-1px"><rect width="5" height="11" fill="#E10600"/><rect x="5" width="5" height="11" fill="#fff"/><rect x="10" width="5" height="11" fill="#E10600"/></svg>'
    : '<svg width="15" height="11" viewBox="0 0 15 11" style="border-radius:2px;vertical-align:-1px"><rect width="15" height="3.7" fill="#ce1126"/><rect y="3.7" width="15" height="3.7" fill="#fcd116"/><rect y="7.4" width="15" height="3.6" fill="#E10600"/><path d="M7.5 4l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2z" fill="#000"/></svg>';
  const info=(k,v,extra)=> (v===undefined||v===null||v==='') ? '' : '<div class="sad-row"><span>'+k+'</span><b>'+esc(String(v))+'</b>'+(extra||'')+'</div>';
  const rateNum=parseFloat(String(rate));
  const ghComm=isFinite(rateNum)?totals.GH*rateNum/100:0;
  const ngComm=isFinite(rateNum)?totals.NG*rateNum/100:0;
  const ngToPayGhs=ngComm*7.2/1000;
  det.innerHTML=
    '<div style="margin-bottom:12px">'
    + '<button class="sad-back" onclick="document.getElementById(\'saAdDetail\').innerHTML=\'\'">← All admins</button>'
    + '<div class="sad-head"><div style="flex:1;min-width:0"><b>'+esc(fullName)+'</b><small>'+esc(mail)+' · '+rate+'% commission</small></div>'
    + (owed>0? '<span class="sad-badge unpaid">Owes '+fmtCur(owed,ccy)+'</span>' : '<span class="sad-badge paid">✓ Fully paid</span>')
    + '</div></div>'
    + '<div class="sad-owed"><div class="sad-owed-main"><small>COMMISSION OWED</small><strong>'+fmtCur(owed,ccy)+'</strong><span>'+(ccy==='NGN'?'Nigerian naira':'Ghana cedis')+'</span></div>'
    + '<div class="sad-owed-side">'
    + '<div><small>'+flag('GH')+' Ghana deposits</small><b>'+fmtCur(totals.GH,'GHS')+'</b></div>'
    + '<div><small>'+flag('NG')+' Nigeria deposits</small><b>'+fmtCur(totals.NG,'NGN')+'</b></div>'
    + '<div><small>Rate</small><b>'+rate+'%</b></div>'
    + '</div></div>'
  + ((ghComm>0||ngComm>0)? '<div class="card sad-panel"><div class="sad-panel-h"><b>Commission split</b></div><div style="display:flex;gap:16px;flex-wrap:wrap">'
  + (ghComm>0? '<div><small style="font-size:11px;color:var(--muted);font-weight:600;display:block">GHANA COMMISSION</small><b style="font-size:14.5px">'+fmtCur(ghComm,'GHS')+'</b></div>':'')
  + (ngComm>0? '<div><small style="font-size:11px;color:var(--muted);font-weight:600;display:block">NIGERIA COMMISSION OWED</small><b style="font-size:14.5px">'+fmtCur(ngComm,'NGN')+'</b><small style="font-size:11px;color:var(--muted);display:block">≈ '+fmtCur(ngToPayGhs,'GHS')+' to pay · ₦1,000 = GH₵7.20</small></div>':'')
  + '</div></div>' : '')
    + '<div class="card pf-card sad-card">'
    + info('Admin ID', shortId(p.id||id))
    + info('Phone', p.phone||p.phoneNumber)
    + info('Country', p.country==='GH'?'Ghana':(p.country==='NG'?'Nigeria':p.country))
    + info('Wallet balance', fmtCur(p.balance??p.walletBalance, p.currency||ccy))
    + info('Joined', joined)
    + (refCode? info('Referral code', refCode, '<button class="sad-copy" onclick="navigator.clipboard&&navigator.clipboard.writeText(\''+esc(refCode)+'\');toast(\'Referral code copied\')">Copy</button>'):'')
    + info('Referred users', refs.length)
    + '</div>'
    + '<div class="card sad-panel"><div class="sad-panel-h"><b>Stats per day</b><input type="date" id="saAdDay" class="sad-date" value="'+today+'" max="'+today+'"/></div>'
    + '<div id="saAdDayBody"><div class="adm-empty">Loading day…</div></div></div>'
    + '<div class="card sad-panel"><div class="sad-panel-h"><b>Record payment</b>'
    + (owed>0? '<button class="sad-btn solid sm" id="saAdPayFull">Mark full '+fmtCur(owed,ccy)+' as paid</button>':'')
    + '</div>'
    + '<div class="sad-pay"><div><small>PARTIAL PAYMENT</small><p>Enter the amount actually paid — it is deducted from the commission owed.</p></div>'
    + '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">'+[25,50,75].map(pct=>'<button class="sad-btn ghost sm" data-pct="'+pct+'"'+(owed<=0?' disabled':'')+'>'+pct+'%</button>').join('')+'</div>'
    + '<div class="sad-pay-row"><input type="number" min="0" step="0.01" id="saAdPayAmt" placeholder="Amount ('+ccy+')" '+(owed<=0?'disabled':'')+'/><button class="sad-btn ghost sm" id="saAdPayPart" '+(owed<=0?'disabled':'')+'>Record payment</button></div>'
    + '<div id="saAdPayHint" class="sad-pay-hint"></div><div id="saAdPayMsg" class="sad-pay-msg"></div></div></div>'
    + '<div class="card sad-panel"><div class="sad-panel-h"><b>Referral deposits · all users</b><span class="sad-count">'+refs.length+'</span></div>'
    + '<div id="saAdRefs">'
    + (refs.length? refs.map((u,ri)=>'<div class="sad-refrow" data-uid="'+esc(String(u.userId||u.id||''))+'" data-idx="'+ri+'" style="cursor:pointer" title="Tap to view deposits"><div class="sad-refava">'+esc((u.email||u.name||'?')[0].toUpperCase())+'</div><div class="sad-refmain"><b>'+esc(u.email||u.name||'—')+'</b><small>'+flag(countryOf(u.country))+' '+esc(u.country||'')+((u.joinedAt||u.createdAt)?' · joined '+new Date(u.joinedAt||u.createdAt).toLocaleDateString('en-GB'):'')+'</small></div><div class="sad-refamt"><b>'+fmtCur(u.totalDeposited||0, countryOf(u.country)==='NG'?'NGN':'GHS')+'</b><small>deposits'+(u.depositCount?' · '+u.depositCount+'×':'')+'</small></div></div><div id="saAdHist-'+ri+'" style="display:none"></div>').join('') : '<div class="adm-empty">No referred users yet.</div>')
    + '</div></div>';
  det.scrollIntoView({behavior:'smooth',block:'nearest'});
  /* stats per day */
  const loadDay=async()=>{
    const dayEl=document.getElementById('saAdDay');
    const body=document.getElementById('saAdDayBody');
    if(!dayEl||!body) return;
    const day=dayEl.value||today;
    body.innerHTML='<div class="adm-empty">Loading day…</div>';
    try{
      const r=await BAPI.call('/api/super-admin/commission/daily?date='+encodeURIComponent(day)+'&adminId='+encodeURIComponent(id));
      const rows=Array.isArray(r)?r:(r&&r.content)||[];
      const ds=rows.find(x=>String(x.adminId||x.admin||'')===String(id))||rows[0];
      if(!ds){ body.innerHTML='<div class="adm-empty">No activity on this day.</div>'; return; }
      const dc=String(ds.commissionCurrency||ccy).toUpperCase();
      const friendly=new Date(day+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
      body.innerHTML='<div class="sad-daystats">'
        +'<div><small>DATE</small><b>'+friendly+'</b></div>'
        +'<div><small>DEPOSITS</small><b>'+fmtCur(ds.totalDeposits||0,dc)+'</b><span>'+(ds.depositCount??0)+' transactions</span></div>'
        +'<div><small>COMMISSION EARNED</small><b>'+fmtCur(ds.commissionEarned||0,dc)+'</b></div>'
        +'</div>';
    }catch(e){ body.innerHTML='<div class="adm-empty">Could not load this day.</div>'; }
  };
  const dayEl=document.getElementById('saAdDay');
  if(dayEl) dayEl.addEventListener('change', loadDay);
  loadDay();
  /* record payment */
  const msg=(t,ok)=>{ const m=document.getElementById('saAdPayMsg'); if(m) m.innerHTML='<span style="color:'+(ok?'#E10600':'#b4232a')+'">'+esc(t)+'</span>'; };
  const doPay=async(amount)=>{
    const full=amount===null;
    const amt=full?owed:Number(amount);
    if(!full&&(!isFinite(amt)||amt<=0)) return msg('Enter a valid payment amount.',false);
    if(!full&&amt>owed) return msg('Amount exceeds commission owed ('+fmtCur(owed,ccy)+').',false);
    if(!window.confirm(full? 'Mark the full '+fmtCur(owed,ccy)+' as paid for '+mail+'?' : 'Record a payment of '+fmtCur(amt,ccy)+' for '+mail+'? Remaining owed: '+fmtCur(owed-amt,ccy)+'.')) return;
    try{
      await BAPI.call('/api/super-admin/commission/admins/'+encodeURIComponent(id)+'/pay?amount='+encodeURIComponent(amt), {method:'POST'});
      toast(full?'Full commission marked as paid.':'Payment recorded.');
      if(window.saReloadAdmins) await window.saReloadAdmins();
      saAdminDetail(id);
    }catch(e){ msg(e.message||'Payment failed',false); }
  };
  const payFull=document.getElementById('saAdPayFull');
  if(payFull) payFull.addEventListener('click', ()=>doPay(null));
  const payPart=document.getElementById('saAdPayPart');
  if(payPart) payPart.addEventListener('click', ()=>{ const el=document.getElementById('saAdPayAmt'); doPay(el?el.value:''); });
  const amtEl=document.getElementById('saAdPayAmt');
  if(amtEl) amtEl.addEventListener('input', ()=>{
    const hint=document.getElementById('saAdPayHint');
    const v=Number(amtEl.value);
    hint.innerHTML=(amtEl.value&&isFinite(v)&&v>0&&v<=owed)? 'Remaining after this payment: <b>'+fmtCur(owed-v,ccy)+'</b>' : '';
  });
  document.querySelectorAll('#saAdDetail [data-pct]').forEach(btn=>btn.addEventListener('click', ()=>{
    const el=document.getElementById('saAdPayAmt'); if(!el||el.disabled) return;
    el.value=String(Math.round(owed*Number(btn.dataset.pct))/100);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }));
  /* referred-user deposit history (RoyalBet: expandable per-user deposits) */
  const depCache={};
  document.querySelectorAll('#saAdRefs .sad-refrow').forEach(row=>{
    row.addEventListener('click', async ()=>{
      const uid=row.dataset?row.dataset.uid:'';
      const cont=document.getElementById('saAdHist-'+(row.dataset?row.dataset.idx:''));
      if(!cont) return;
      if(cont.style.display!=='none'){ cont.style.display='none'; return; }
      if(depCache[uid]){ cont.innerHTML=depCache[uid]; cont.style.display='block'; return; }
      if(!uid){ cont.innerHTML='<div class="adm-empty">No user id for this row.</div>'; cont.style.display='block'; return; }
      cont.innerHTML='<div class="adm-empty">Loading deposits…</div>'; cont.style.display='block';
      try{
        const r=await BAPI.call('/api/super-admin/users/'+encodeURIComponent(uid)+'/deposits?page=0&size=50');
        const rows=Array.isArray(r)?r:(r&&r.content)||[];
        if(!rows.length){ depCache[uid]='<div class="adm-empty">No deposits found.</div>'; }
        else{
          depCache[uid]=rows.map(d=>{
            const dt=d.createdAt?new Date(d.createdAt):null;
            const ds=(dt&&!isNaN(dt))?dt.toLocaleDateString('en-GB'):'—';
            const st=String(d.status||'');
            const col=st.toUpperCase()==='COMPLETED'?'#E10600':'var(--muted)';
            return '<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid #f0f2f0;font-size:13px"><span>'+esc(ds)+'</span><b>'+esc(fmtCur(d.amount, d.currency||'GHS'))+'</b><span style="color:'+col+'">'+esc(st)+'</span></div>';
          }).join('');
        }
        cont.innerHTML=depCache[uid];
      }catch(e){ cont.innerHTML='<div class="adm-empty">Could not load deposits.</div>'; }
    });
  });
}

async function saUsers(box){
  let q='';
  const load=async()=>{
    const r=await BAPI.call('/api/super-admin/users?page=0&size=50'+(q?'&search='+encodeURIComponent(q):''));
    const d=r||{}; return d.content||d||[];
  };
  let list=await load();
  const render=()=>{
    box.innerHTML=`
    <div class="card" style="padding:14px;margin-bottom:12px">
      <div style="display:flex;gap:8px"><input id="saUq" placeholder="Search by name or email" value="${esc(q)}" style="flex:1;padding:10px;border:1px solid var(--line);border-radius:10px" onkeydown="if(event.key==='Enter')saUserSearch()"/>
      <button class="btn-red" onclick="saUserSearch()">Search</button></div>
    </div>
    <div class="adm-sec"><b>User accounts</b> (${list.length})</div>
    <div id="saUDetail"></div>
    ${list.map(a=>{const prot=a.role==='SUPER_ADMIN';return `
    <div class="adm-user"><div class="adm-uinfo"><b>${esc(a.email||'')}</b><small>${esc((a.firstName||'')+' '+(a.lastName||''))} · ${esc(a.country||'')} · ${esc(a.role||'')} · ${esc(a.status||'')}</small></div>
    <div style="display:flex;gap:6px;flex:none">
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="saUserDetail('${a.id}')">Detail</button>
      ${prot?'<button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#f5f5f5;color:#999" title="Super Admin accounts cannot be toggled">Protected</button>'
        :`<button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="saUserToggle('${a.id}')">Toggle</button>`}
    </div></div>`;}).join('')||'<div class="adm-empty">No users.</div>'}`;
    window._saUsers=list;
  };
  render();
  window.saUserSearch=async()=>{ q=document.getElementById('saUq').value.trim(); list=await load(); render(); };
  window.saUserToggle=async(id)=>{
    try{ await BAPI.call('/api/v1/super-admin/users/'+id+'/toggle-status',{method:'PATCH'}); toast('Status updated.'); list=await load(); render(); }
    catch(e){ toast(e.message||'Failed'); }
  };
  window.saUserDetail=async(id)=>{
    const det=document.getElementById('saUDetail');
    det.innerHTML='<div class="adm-empty">Loading…</div>';
    try{
      const pr=await BAPI.call('/api/super-admin/users/'+id).catch(()=>({}));
      const prof=pr||{};
      const cur=(prof.country==='NG'||prof.country==='NIGERIA')?'NGN':'GHS';
      const mail=prof.email||'';
      let utab='deposits';
      const loadHist=async()=>{
        const out=document.getElementById('saUH');
        out.innerHTML='<div class="adm-empty">Loading…</div>';
        try{
          let rows=[];
          if(utab==='deposits'){
            const r=await BAPI.call('/api/super-admin/users/'+id+'/deposits?page=0&size=50').catch(()=>null);
            const d=r||{}; rows=d.content||d||[];
            out.innerHTML=rows.map(x=>'<div class="adm-user"><div class="adm-uinfo"><b>'+fmtCur(x.amount,x.currency||cur)+'</b><small>'+esc(x.status||'')+' · '+(x.createdAt?new Date(x.createdAt).toLocaleDateString('en-GB'):'')+(x.network?' · '+esc(x.network):'')+'</small></div></div>').join('')||'<div class="adm-empty">No deposits.</div>';
          }else if(utab==='withdrawals'){
            let r=await BAPI.call('/api/super-admin/users/'+id+'/withdrawals?page=0&size=50').catch(()=>null);
            let d=r||{}; rows=d.content||d||[];
            if(!rows.length){
              const all=await BAPI.call('/api/wallet/withdrawals/admin/all?page=0&size=100').catch(()=>null);
              const ad=all||{}; const al=ad.content||ad||[];
              rows=al.filter(x=>String(x.email||x.userEmail||'').toLowerCase()===String(mail).toLowerCase());
            }
            out.innerHTML=rows.map(x=>'<div class="adm-user"><div class="adm-uinfo"><b>'+fmtCur(x.amount,x.currency||cur)+'</b><small>'+esc(x.status||x.state||'')+' · '+(x.createdAt?new Date(x.createdAt).toLocaleDateString('en-GB'):'')+'</small></div></div>').join('')||'<div class="adm-empty">No withdrawals.</div>';
          }else{
            const r=await BAPI.call('/api/super-admin/users/'+id+'/bets?page=0&size=50').catch(()=>null);
            const d=r||{}; rows=d.content||d||[];
            out.innerHTML=rows.map(x=>'<div class="adm-user"><div class="adm-uinfo"><b>'+fmtCur(x.stake||x.amount,x.currency||cur)+'</b><small>'+esc(x.status||'')+(x.potentialWin?' · Win '+fmtCur(x.potentialWin,x.currency||cur):'')+' · '+(x.createdAt?new Date(x.createdAt).toLocaleDateString('en-GB'):'')+'</small></div></div>').join('')||'<div class="adm-empty">No bets.</div>';
          }
        }catch(e){ out.innerHTML='<div class="adm-empty">Could not load.</div>'; }
      };
      window._saUTab=(t)=>{ utab=t; renderTabs(); loadHist(); };
      const renderTabs=()=>{
        document.querySelectorAll('#saUTabs button').forEach((b,i)=>{
          const t=['deposits','withdrawals','stakes'][i];
          const on=t===utab;
          b.style.cssText='flex:1;padding:10px;border-radius:10px;font-weight:600;font-size:13px;border:1px solid '+(on?'#E10600':'var(--line)')+';background:'+(on?'#161616':'#fff')+';color:'+(on?'#E10600':'inherit');
        });
      };
      det.innerHTML='<div class="card" style="padding:14px;margin-bottom:12px">'
        +'<div style="display:flex;align-items:center;gap:10px">'
        +'<div style="width:42px;height:42px;border-radius:50%;background:var(--brand);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:17px;flex:none">'+esc((prof.firstName||mail||'?')[0].toUpperCase())+'</div>'
        +'<div style="flex:1;min-width:0"><b style="font-size:14.5px">'+esc(mail||id)+'</b><div style="font-size:12px;color:var(--muted)">'+esc((prof.firstName||'')+' '+(prof.lastName||''))+' · '+esc(prof.country||'')+' · '+esc(prof.role||'')+'</div></div>'
        +'<span class="adm-st">'+esc(prof.status||'')+'</span></div>'
        +'<div style="display:flex;gap:8px;margin:12px 0">'
        +'<button class="btn-red" style="flex:1" onclick="saUserFunds(\''+id+'\',\''+cur+'\')">Credit '+cur+'</button>'
        +'<button style="flex:1;padding:12px 14px;border-radius:12px;border:1px solid #b4232a;background:#fff;color:#b4232a;font-size:13px" onclick="saUserDebit(\''+id+'\',\''+cur+'\')">Debit '+cur+'</button>'
        +'<button style="padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:#fff;font-size:13px" onclick="document.getElementById(\'saUDetail\').innerHTML=\'\'">Close</button></div>'
        +'<div style="display:flex;gap:8px;margin:0 0 12px;align-items:center">'
        +'<select id="saURoleSel" style="flex:1;padding:11px 10px;border:1px solid var(--line);border-radius:10px;font-size:13px"><option value="USER"'+(prof.role==='USER'?' selected':'')+'>USER</option><option value="ADMIN"'+(prof.role==='ADMIN'?' selected':'')+'>ADMIN</option></select>'
        +'<button style="padding:11px 14px;border-radius:10px;border:1px solid var(--line);background:#fff;font-size:13px" onclick="saUserRole(\''+id+'\')">Save role</button>'
        +'<button style="padding:11px 14px;border-radius:10px;border:1px solid #b4232a;background:#fff;color:#b4232a;font-size:13px" onclick="saUserDelete(\''+id+'\',\''+esc(mail)+'\')">Delete user</button></div>'
        +'<div id="saUTabs" style="display:flex;gap:8px;margin-bottom:10px">'
        +'<button onclick="window._saUTab(\'deposits\')">Deposits</button>'
        +'<button onclick="window._saUTab(\'withdrawals\')">Withdrawals</button>'
        +'<button onclick="window._saUTab(\'stakes\')">Stakes</button></div>'
        +'<div id="saUH"></div></div>';
      renderTabs(); loadHist();
      det.scrollIntoView({behavior:'smooth',block:'nearest'});
    }catch(e){ det.innerHTML='<div class="adm-empty">Failed: '+esc(e.message)+'</div>'; }
  };
  window.saUserFunds=async(id,cur)=>{
    const amt=window.prompt('Funds amount ('+cur+')');
    if(amt===null||amt.trim()==='') return;
    const n=parseFloat(amt);
    if(!isFinite(n)||n<=0){ toast('Amount must be positive.'); return; }
    if(!window.confirm('Credit '+fmtCur(n,cur)+' to this user\'s wallet?')) return;
    try{ await BAPI.call('/api/super-admin/users/'+id+'/add-funds',{method:'POST',body:{amount:n,currency:cur,reason:'Super Admin adjustment'}}); toast('Funds credited.'); }
    catch(e){ toast(e.message||'Failed'); }
  };
  window.saUserDebit=async(id,cur)=>{
    const amt=window.prompt('Debit amount ('+cur+')');
    if(amt===null||amt.trim()==='') return;
    const n=parseFloat(amt);
    if(!isFinite(n)||n<=0){ toast('Amount must be positive.'); return; }
    if(!window.confirm('Debit '+fmtCur(n,cur)+' from this user\'s wallet?')) return;
    try{ await BAPI.call('/api/super-admin/users/'+id+'/debit-funds',{method:'POST',body:{amount:n,currency:cur,reason:'Super Admin adjustment'}}); toast('Funds debited.'); }
    catch(e){ toast(e.message||'Failed'); }
  };
  /* N1 — role change (USER <-> ADMIN only; promoting to SUPER_ADMIN is
     owner-only, the server rejects it) and permanent delete. */
  window.saUserRole=async(id)=>{
    const sel=document.getElementById('saURoleSel');
    const role=sel?sel.value:'';
    if(role!=='USER'&&role!=='ADMIN'){ toast('Pick USER or ADMIN.'); return; }
    if(!window.confirm('Change this account\'s role to '+role+'?')) return;
    try{ await BAPI.call('/api/super-admin/users/'+id+'/role',{method:'POST',body:{role}}); toast('Role set to '+role+'.'); list=await load(); render(); document.getElementById('saUDetail').innerHTML=''; }
    catch(e){ toast(e.message||'Failed'); }
  };
  window.saUserDelete=async(id,mail)=>{
    if(!window.confirm('Permanently delete '+(mail||'this account')+'? This removes the account, its bets, ledger, deposits, commissions and invites, and cannot be undone.')) return;
    if(!window.confirm('Are you sure? This cannot be undone.')) return;
    try{ await BAPI.call('/api/super-admin/users/'+id+'/delete',{method:'POST'}); toast('Account deleted.'); list=await load(); render(); document.getElementById('saUDetail').innerHTML=''; }
    catch(e){ toast(e.message||'Failed'); }
  };
}
/* ---------- Phase-2 SA tabs: Give bonus (N4), Bets (N6), Badges (N5), Support (N8) ---------- */
async function saGiveBonus(box){
  box.innerHTML=`<div class="adm-sec"><b>Give bonus</b></div>
  <div class="card" style="padding:14px;margin-bottom:12px">
    <p style="font-size:12.5px;color:var(--muted);margin:0 0 12px">Credits real balances with a <b>Bonus</b> ledger row. "All active players" credits every ACTIVE player whose wallet holds the chosen currency.</p>
    <div style="display:flex;gap:14px;margin-bottom:12px;font-size:13.5px">
      <label style="display:flex;gap:6px;align-items:center"><input type="radio" name="saBonScope" value="all" checked onchange="saBonScopeChange()"/> All active players</label>
      <label style="display:flex;gap:6px;align-items:center"><input type="radio" name="saBonScope" value="one" onchange="saBonScopeChange()"/> One account</label>
    </div>
    <div id="saBonOne" style="display:none;margin-bottom:12px">
      <div style="display:flex;gap:8px"><input id="saBonQ" placeholder="Search by name or email" style="flex:1;padding:10px;border:1px solid var(--line);border-radius:10px"/><button class="sad-btn ghost" onclick="saBonSearch()">Search</button></div>
      <select id="saBonUser" style="width:100%;margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:10px"><option value="">Pick an account…</option></select>
    </div>
    <div style="display:flex;gap:8px">
      <div class="field" style="flex:1;margin:0"><label>Amount</label><input id="saBonAmt" type="number" min="0" step="0.01" placeholder="e.g. 50"/></div>
      <div class="field" style="margin:0"><label>Currency</label><select id="saBonCur" style="padding:10px;border:1px solid var(--line);border-radius:10px"><option value="GHS">GHS</option><option value="NGN">NGN</option></select></div>
    </div>
    <div class="field" style="margin:10px 0 0"><label>Note (optional)</label><input id="saBonNote" placeholder="e.g. Weekend bonus" maxlength="200"/></div>
    <button class="btn-red" style="width:100%;margin-top:12px" onclick="saBonSubmit(this)">Give bonus</button>
    <div id="saBonConfirm"></div>
    <div id="saBonMsg" style="margin-top:8px;font-size:13px"></div>
  </div>`;
}
function saBonScopeChange(){
  const one=(document.querySelector('input[name="saBonScope"]:checked')||{}).value==='one';
  const el=document.getElementById('saBonOne'); if(el) el.style.display=one?'':'none';
  const c=document.getElementById('saBonConfirm'); if(c) c.innerHTML='';
}
async function saBonSearch(){
  const q=((document.getElementById('saBonQ')||{}).value||'').trim();
  const sel=document.getElementById('saBonUser'); if(!sel) return;
  sel.innerHTML='<option value="">Searching…</option>';
  try{
    const r=await BAPI.call('/api/super-admin/users?page=0&size=20'+(q?'&search='+encodeURIComponent(q):''));
    const list=Array.isArray(r)?r:(r.content||[]);
    sel.innerHTML=list.length?'<option value="">Pick an account…</option>'+list.map(u=>'<option value="'+u.id+'">'+esc(u.email||'')+' · '+esc(((u.firstName||'')+' '+(u.lastName||'')).trim())+'</option>').join(''):'<option value="">No accounts found.</option>';
  }catch(e){ sel.innerHTML='<option value="">Search failed.</option>'; }
}
async function saBonSend(body, msg){
  try{
    const r=await BAPI.call('/api/super-admin/bonus',{method:'POST',body});
    const d=(r&&r.data!==undefined)?r.data:r;
    if(msg) msg.innerHTML='<span style="color:#E10600">Bonus given — '+d.credited+' account'+(d.credited===1?'':'s')+' credited '+fmtCur(d.amount,d.currency)+(d.failed?' · '+d.failed+' failed':'')+'.</span>';
  }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
}
async function saBonSubmit(btn){
  const msg=document.getElementById('saBonMsg');
  const conf=document.getElementById('saBonConfirm');
  const amt=parseFloat((document.getElementById('saBonAmt')||{}).value);
  const cur=(document.getElementById('saBonCur')||{}).value||'GHS';
  const note=((document.getElementById('saBonNote')||{}).value||'').trim();
  const scope=(document.querySelector('input[name="saBonScope"]:checked')||{}).value||'all';
  if(!isFinite(amt)||amt<=0){ if(msg) msg.innerHTML='<span style="color:#b4232a">Enter a valid amount.</span>'; return; }
  if(scope==='one'){
    const uid=(document.getElementById('saBonUser')||{}).value;
    if(!uid){ if(msg) msg.innerHTML='<span style="color:#b4232a">Pick an account first.</span>'; return; }
    if(!window.confirm('Credit '+fmtCur(amt,cur)+' to this account?')) return;
    await saBonSend({scope:'one',userId:uid,amount:amt,currency:cur,note}, msg);
  }else{
    if(conf) conf.innerHTML='<div style="background:#fdf6e7;border:1px solid #f0dfae;border-radius:12px;padding:12px 14px;margin-top:12px;font-size:13.5px"><b style="color:#b7791f">Credit EVERY active player '+fmtCur(amt,cur)+'?</b><div style="color:var(--muted);font-size:12.5px;margin:4px 0 10px">This touches every active player wallet holding '+cur+'. It cannot be undone.</div><button class="sad-btn solid" onclick="saBonConfirmAll(this)">Yes, credit everyone</button> <button class="sad-btn ghost sm" onclick="document.getElementById(\'saBonConfirm\').innerHTML=\'\'">Cancel</button></div>';
  }
}
async function saBonConfirmAll(btn){
  const amt=parseFloat((document.getElementById('saBonAmt')||{}).value);
  const cur=(document.getElementById('saBonCur')||{}).value||'GHS';
  const note=((document.getElementById('saBonNote')||{}).value||'').trim();
  if(btn) btn.disabled=true;
  await saBonSend({scope:'all',amount:amt,currency:cur,note}, document.getElementById('saBonMsg'));
  const conf=document.getElementById('saBonConfirm'); if(conf) conf.innerHTML='';
}
async function saBets(box){
  box.innerHTML=`<div class="adm-sec"><b>Bets</b></div>
  <div class="card" style="padding:14px;margin-bottom:12px">
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <select id="saBetStatus" style="padding:10px;border:1px solid var(--line);border-radius:10px"><option value="">All statuses</option><option>OPEN</option><option>WON</option><option>LOST</option><option>VOID</option><option>CASHED_OUT</option></select>
      <input id="saBetQ" placeholder="Search email, booking code or bet id" style="flex:1;min-width:180px;padding:10px;border:1px solid var(--line);border-radius:10px"/>
      <button class="btn-red" onclick="saBetsLoad()">Search</button>
    </div>
  </div>
  <div id="saBetsRows"><div class="adm-empty">Loading…</div></div>`;
  window.saBetsLoad=async()=>{
    const host=document.getElementById('saBetsRows'); if(!host) return;
    const st=(document.getElementById('saBetStatus')||{}).value||'';
    const q=((document.getElementById('saBetQ')||{}).value||'').trim();
    host.innerHTML='<div class="adm-empty">Loading…</div>';
    try{
      const params=new URLSearchParams({page:'0',size:'50'});
      if(st) params.set('status',st);
      if(q) params.set('search',q);
      const r=await BAPI.call('/api/super-admin/bets?'+params.toString());
      const list=Array.isArray(r)?r:(r.content||[]);
      host.innerHTML=list.length?list.map(b=>{
        const legs=(b.selections||b.legs||[]).map(s=>esc((s.homeTeam||'')+' vs '+(s.awayTeam||''))+' · '+esc(s.selection||s.pick||'')+' @ '+Number(s.odds||0).toFixed(2)).join('<br/>');
        const voidBtn=b.status==='OPEN'?'<button class="sad-btn ghost sm" style="color:#b4232a;border-color:#b4232a" onclick="saBetVoid(\''+b.id+'\',this)">Void</button>':'';
        return '<div class="adm-user"><div class="adm-uinfo"><b>'+fmtCur(b.stake,b.currency||'GHS')+' @ '+Number(b.totalOdds||b.odds||0).toFixed(2)+' · '+esc(b.status||'')+'</b><small>'+esc(b.userEmail||'')+' · '+(b.bookingCode?esc(b.bookingCode)+' · ':'')+(b.placedAt?new Date(b.placedAt).toLocaleString('en-GB'):'')+'</small><div style="font-size:12.5px;margin-top:4px">'+legs+'</div></div><div style="display:flex;gap:6px;flex:none">'+voidBtn+'</div><div id="saBetMsg-'+b.id+'" style="font-size:12.5px;margin-top:6px"></div></div>';
      }).join(''):'<div class="adm-empty">No bets match.</div>';
    }catch(e){ host.innerHTML='<div class="adm-empty">Could not load: '+esc(e.message||'error')+'</div>'; }
  };
  window.saBetVoid=async(id,btn)=>{
    if(!window.confirm('Void this bet? The stake will be refunded to the player.')) return;
    const msg=document.getElementById('saBetMsg-'+id);
    if(btn) btn.disabled=true;
    try{ await BAPI.call('/api/super-admin/bets/'+id+'/void',{method:'POST'}); toast('Bet voided — stake refunded.'); window.saBetsLoad(); }
    catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; if(btn) btn.disabled=false; }
  };
  await window.saBetsLoad();
}
async function saBadges(box){
  box.innerHTML=`<div class="adm-sec"><b>Team badges</b></div>
  <div class="card" style="padding:14px;margin-bottom:12px">
    <b style="font-size:14.5px">Add / override a badge</b>
    <p style="font-size:12.5px;color:var(--muted);margin:6px 0 10px">Paste a badge image URL for any team. The override wins over the feed logo everywhere that team's crest renders.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <input id="saBdTeam" placeholder="Team name (exact, e.g. Chelsea)" style="flex:1;min-width:160px;padding:10px;border:1px solid var(--line);border-radius:10px"/>
      <input id="saBdLogo" placeholder="https://… badge image URL" style="flex:2;min-width:220px;padding:10px;border:1px solid var(--line);border-radius:10px"/>
      <button class="sad-btn solid" onclick="saBadgeSaveNew()">Save badge</button>
    </div>
    <div id="saBdMsg" style="margin-top:8px;font-size:13px"></div>
  </div>
  <div id="saBdRows"><div class="adm-empty">Loading…</div></div>`;
  window.saBadgesLoad=async()=>{
    const host=document.getElementById('saBdRows'); if(!host) return;
    host.innerHTML='<div class="adm-empty">Loading…</div>';
    try{
      const r=await BAPI.call('/api/super-admin/team-badges');
      const list=Array.isArray(r)?r:(r.content||[]);
      window._saBadges=list;
      host.innerHTML=list.length?list.map((t,i)=>{
        const prev=t.logo?'<img src="'+esc(t.logo)+'" style="width:34px;height:34px;object-fit:contain;border-radius:8px;background:#f4f4f6" onerror="this.style.display=\'none\'"/>':'<span style="color:var(--muted);font-size:12px">No badge</span>';
        return '<div class="adm-user"><div class="adm-uinfo" style="display:flex;gap:10px;align-items:center">'+prev+'<div><b>'+esc(t.team)+'</b><small>'+(t.override?'Custom badge live':'No override')+(t.matches?' · '+t.matches+' match'+(t.matches===1?'':'es')+' on the board':'')+'</small></div></div>'
        +'<div style="display:flex;gap:6px;flex:none;flex-wrap:wrap"><input id="saBdIn-'+i+'" placeholder="Badge image URL" value="'+esc(t.logo||'')+'" style="width:220px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font-size:12.5px"/><button class="sad-btn ghost sm" onclick="saBadgeSave('+i+')">Save</button>'
        +(t.override?'<button class="sad-btn ghost sm" onclick="saBadgeClear('+i+')">Remove</button>':'')+'</div></div>';
      }).join(''):'<div class="adm-empty">No teams on the board yet.</div>';
    }catch(e){ host.innerHTML='<div class="adm-empty">Could not load: '+esc(e.message||'error')+'</div>'; }
  };
  window.saBadgePost=async(team,logo,msg)=>{
    try{ await BAPI.call('/api/super-admin/team-badges',{method:'POST',body:{team,logo}}); await loadTeamBadges(); if(msg) msg.innerHTML='<span style="color:#E10600">Badge saved for '+esc(team)+'.</span>'; window.saBadgesLoad(); }
    catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; }
  };
  window.saBadgeSaveNew=async()=>{
    const team=((document.getElementById('saBdTeam')||{}).value||'').trim();
    const logo=((document.getElementById('saBdLogo')||{}).value||'').trim();
    const msg=document.getElementById('saBdMsg');
    if(!team||!logo){ if(msg) msg.innerHTML='<span style="color:#b4232a">Enter a team and a badge URL.</span>'; return; }
    await saBadgePost(team, logo, msg);
    const te=document.getElementById('saBdTeam'); if(te) te.value='';
    const lo=document.getElementById('saBdLogo'); if(lo) lo.value='';
  };
  window.saBadgeSave=async(i)=>{
    const t=(window._saBadges||[])[i]; if(!t) return;
    const logo=((document.getElementById('saBdIn-'+i)||{}).value||'').trim();
    await saBadgePost(t.team, logo, document.getElementById('saBdMsg'));
  };
  window.saBadgeClear=async(i)=>{
    const t=(window._saBadges||[])[i]; if(!t) return;
    if(!window.confirm('Remove the badge override for '+t.team+'?')) return;
    try{ await BAPI.call('/api/super-admin/team-badges',{method:'POST',body:{team:t.team,logo:''}}); await loadTeamBadges(); toast('Badge removed.'); window.saBadgesLoad(); }
    catch(e){ toast(e.message||'Failed'); }
  };
  await window.saBadgesLoad();
}
async function saSupport(box){
  box.innerHTML='<div class="adm-empty">Loading…</div>';
  let list=[];
  try{ const r=await BAPI.call('/api/super-admin/support'); list=Array.isArray(r)?r:(r.content||[]); }
  catch(e){ box.innerHTML='<div class="adm-empty">Could not load support threads.</div>'; return; }
  window._saSupList=list;
  const render=()=>{
    const unread=list.reduce((a,t)=>a+(Number(t.unreadCount)||0),0);
    box.innerHTML='<div class="adm-sec"><b>Player support</b> ('+list.length+')'+(unread?' <span style="color:#b4232a">&middot; '+unread+' unread</span>':'')+'</div><div id="saSupThread"></div>'
      +(list.map((t,i)=>'<div class="adm-user" data-supidx="'+i+'" style="'+(t.unreadCount?'border-color:#b4232a;background:#fdf2f2':'')+'"><div class="adm-uinfo"><b>'+(t.unreadCount?'&#9679; ':'')+esc(t.playerName||t.playerEmail||'Player')+'</b><small>'+esc(t.playerEmail||'')+' &middot; '+owMsgTime(t.lastAt)+'</small><div style="font-size:13px;margin-top:4px">'+(t.lastMessage?esc(String(t.lastMessage).slice(0,120)):'')+'</div></div><button style="flex:none;font-size:12px;padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="window._saSupOpen('+i+')">Open</button></div>').join('')||'<div class="adm-empty">No player messages yet.</div>');
  };
  window._saSupOpen=async(i)=>{
    const t=(window._saSupList||[])[i]; if(!t) return;
    let d=null; try{ d=await BAPI.call('/api/super-admin/support/'+t.userId); }catch(e){}
    const det=d||{}; const msgs=Array.isArray(det.messages)?det.messages:[];
    const host=document.getElementById('saSupThread'); if(!host) return;
    host.innerHTML='<div class="card" style="padding:14px;margin-bottom:12px">'
      +'<b>'+esc(det.playerName||t.playerEmail||'Player')+'</b> <span style="font-size:12px;color:var(--muted)">'+esc(det.playerEmail||'')+'</span>'
      +'<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:10px">'
      +(msgs.map(m=>'<div style="margin-bottom:10px;padding:10px;border:1px solid var(--line);border-radius:10px;'+(m.fromPlayer?'':'background:#fdf6e7')+'"><b style="font-size:12.5px">'+(m.fromPlayer?esc(det.playerName||det.playerEmail||'Player'):'Support')+'</b> <span style="font-size:12px;color:var(--muted)">'+owMsgTime(m.createdAt)+'</span><div style="margin-top:4px">'+esc(m.body||'')+'</div></div>').join('')||'<div class="adm-empty">No messages yet.</div>')
      +'</div>'
      +'<textarea id="saSupReply" rows="3" placeholder="Write your reply…" style="width:100%;margin-top:10px;padding:10px;border:1px solid var(--line);border-radius:10px;font-size:13.5px"></textarea>'
      +'<button class="sad-btn solid" style="width:100%;margin-top:10px" onclick="window._saSupSend(this,'+i+')">Send reply</button>'
      +'<div id="saSupMsg" style="font-size:13px;margin-top:8px"></div></div>';
    t.unreadCount=0;
    const row=box.querySelector('[data-supidx="'+i+'"]');
    if(row){ row.style.borderColor=''; row.style.background=''; const b=row.querySelector('b'); if(b) b.innerHTML=esc(t.playerName||t.playerEmail||'Player'); }
    host.scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  window._saSupSend=async(btn,i)=>{
    const t=(window._saSupList||[])[i]; if(!t) return;
    const msg=document.getElementById('saSupMsg');
    const text=((document.getElementById('saSupReply')||{}).value||'').trim();
    if(!text){ if(msg) msg.innerHTML='<span style="color:#b4232a">Write a reply first.</span>'; return; }
    if(btn) btn.disabled=true;
    try{
      await BAPI.call('/api/super-admin/support',{method:'POST',body:{userId:t.userId,body:text}});
      window._saSupOpen(i);
    }catch(e){ if(msg) msg.innerHTML='<span style="color:#b4232a">'+esc(e.message||'Failed')+'</span>'; if(btn) btn.disabled=false; }
  };
  render();
}
function saGuide(box){
  const rows=SA_PAGES.filter(p=>p.id!=='guide').map(p=>`<div class="adm-user"><div class="adm-uinfo"><b>${p.label}</b><small style="color:var(--muted)">${p.group}</small></div></div>`).join('');
  box.innerHTML=`<div class="adm-note"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>Super-admin control centre — full platform management.</div>`+rows;
}
async function saTransactions(box){
  const r=await BAPI.call('/api/super-admin/transactions?page=0&size=50');
  const d=r||{}; const list=d.content||d||[];
  box.innerHTML=`<div class="adm-sec"><b>Transaction ledger</b> (${list.length})</div>`+
    (list.map(t=>{const mail=t.userEmail||t.email||t.username||t.userId||'';return `<div class="adm-user"><div class="adm-uinfo"><b>${fmtCur(t.amount,t.currency)}</b><small>${mail?esc(mail)+' · ':''}${esc(t.kind||'')} · ${esc(t.status||'')} · ${t.createdAt?new Date(t.createdAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''}</small></div></div>`;}).join('')||'<div class="adm-empty">No transactions.</div>');
}
async function saDepositQueue(box, cfg){
  let pending=true;
  const load=async()=>{
    const r=await BAPI.call(cfg.list(pending));
    const d=r||{}; return d.content||d||[];
  };
  let list=await load();
  const render=()=>{
    box.innerHTML=`
    <div class="card" style="padding:14px;margin-bottom:12px">
      <div style="display:flex;gap:8px;align-items:center"><b style="font-size:14.5px;flex:1">${cfg.title}</b>
      <button style="font-size:12px;padding:8px 14px;border-radius:10px;border:1px solid ${pending?'#E10600':'var(--line)'};background:${pending?'#161616':'#fff'};color:${pending?'#E10600':'inherit'}" onclick="window._saDqToggle(true)">Pending</button>
      <button style="font-size:12px;padding:8px 14px;border-radius:10px;border:1px solid ${!pending?'#E10600':'var(--line)'};background:${!pending?'#161616':'#fff'};color:${!pending?'#E10600':'inherit'}" onclick="window._saDqToggle(false)">All</button></div>
    </div>
    <div id="saDqDetail"></div>
    ${list.map((r,i)=>{const st=String(r.status||'').toUpperCase();return `
    <div class="adm-user"><div class="adm-uinfo"><b>${cfg.titleRow(r)}</b><small>${esc(r.userEmail||r.email||'')} · <span class="adm-st">${esc(r.status||'')}</span></small></div>
    <div style="display:flex;gap:6px;flex:none">
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="window._saDqDetail(${i})">Details</button>
      ${pending&&st==='PENDING'?`<button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#E10600;color:#fff" onclick="window._saDqApprove(${i})">Approve</button>
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#b4232a;color:#fff" onclick="window._saDqReject(${i})">Reject</button>`:''}
    </div></div>`;}).join('')||`<div class="adm-empty">${pending?'Queue clear.':'No deposits.'}</div>`}`;
    window._saDqList=list;
  };
  window._saDqToggle=async(p)=>{ pending=p; list=await load(); render(); };
  window._saDqDetail=async(i)=>{
    let r=window._saDqList[i]; const det=document.getElementById('saDqDetail');
    let proof=r.screenshotUrl||r.proofUrl||r.receiptUrl||'';
    /* List responses strip the screenshot (see backend: list maps with
       includeScreenshot=false), so for queues with a single-deposit detail
       endpoint (bank deposits) fetch it here — otherwise the SA approving a
       manual deposit would never see the ImgBB proof. Other queues have no
       cfg.detail and behave exactly as before. */
    if(!proof && cfg.detail){ try{ const s=await BAPI.call(cfg.detail(r.id)); const d=s.data||s; if(d && d.screenshotUrl){ proof=d.screenshotUrl; r=Object.assign({},r,{screenshotUrl:proof}); } }catch(e){} }
    det.innerHTML=`<div class="card" style="padding:14px;margin-bottom:12px">
      <b>${cfg.titleRow(r)}</b><div style="font-size:12px;color:var(--muted);margin:6px 0">${esc(r.userEmail||r.email||'')}<br/>${r.createdAt?new Date(r.createdAt).toLocaleString('en-GB'):''}</div>
      ${cfg.detailRows?cfg.detailRows(r):''}
      ${proof?`<a href="${proof}" target="_blank"><img src="${proof}" style="max-width:100%;border-radius:10px;margin-top:8px" alt="proof"/></a>`:''}
      <div style="display:flex;gap:8px;margin-top:10px">
        ${String(r.status||'').toUpperCase()==='PENDING'?`<button class="btn-red" style="flex:1;background:#E10600" onclick="window._saDqApprove(${i})">Approve & credit</button>
        <button class="btn-red" style="flex:1" onclick="window._saDqReject(${i})">Reject</button>`:''}
        <button style="padding:12px;border-radius:12px;border:1px solid var(--line);background:#fff" onclick="document.getElementById('saDqDetail').innerHTML=''">Close</button>
      </div></div>`;
  };
  window._saDqApprove=async(i)=>{
    const r=window._saDqList[i];
    const amt=window.prompt('Verified '+cfg.cur+' wallet credit', cfg.prefill(r));
    if(amt===null) return;
    const n=parseFloat(amt);
    if(!isFinite(n)||n<=0){ toast('Amount must be positive.'); return; }
    const note=window.prompt('Admin note (optional)')||'';
    if(!window.confirm('Approve and credit '+fmtCur(n,cfg.cur)+'?')) return;
    try{ await BAPI.call(cfg.approve(r.id),{method:'POST',body:{[cfg.field]:n,adminNote:note}}); toast('Deposit approved.'); list=await load(); render(); document.getElementById('saDqDetail').innerHTML=''; }
    catch(e){ toast(e.message||'Failed'); }
  };
  window._saDqReject=async(i)=>{
    const r=window._saDqList[i];
    const reason=window.prompt('Rejection reason (required)');
    if(reason===null) return;
    if(!reason.trim()){ toast('A reason is required.'); return; }
    if(!window.confirm('Reject this deposit?')) return;
    try{ await BAPI.call(cfg.reject(r.id),{method:'POST',body:{adminNote:reason.trim()}}); toast('Deposit rejected.'); list=await load(); render(); document.getElementById('saDqDetail').innerHTML=''; }
    catch(e){ toast(e.message||'Failed'); }
  };
  render();
}
async function saUserDeposits(box){
  box.innerHTML=`<div class="card" style="padding:14px;margin-bottom:12px">
    <div style="display:flex;gap:8px"><input id="saUdId" placeholder="User ID" style="flex:1;padding:10px;border:1px solid var(--line);border-radius:10px"/>
    <button class="btn-red" onclick="saUdLoad()">Load</button></div></div><div id="saUdOut"></div>`;
  window.saUdLoad=async()=>{
    const id=document.getElementById('saUdId').value.trim();
    if(!id){ toast('Enter a user ID.'); return; }
    const out=document.getElementById('saUdOut'); out.innerHTML='<div class="adm-empty">Loading…</div>';
    try{
      const r=await BAPI.call('/api/super-admin/users/'+id+'/deposits?page=0&size=50');
      const d=r||{}; const list=d.content||d||[];
      out.innerHTML=list.map(t=>`<div class="adm-user"><div class="adm-uinfo"><b>${fmtCur(t.amount,t.currency)}</b><small>${esc(t.status||'')} · ${t.createdAt?new Date(t.createdAt).toLocaleDateString('en-GB'):''}</small></div></div>`).join('')||'<div class="adm-empty">No deposits.</div>';
    }catch(e){ out.innerHTML='<div class="adm-empty">Failed: '+esc(e.message)+'</div>'; }
  };
}
async function saAffiliateWd(box){
  const load=async()=>{ const r=await BAPI.call('/api/super-admin/affiliate-withdrawals?page=0&size=100'); const d=r||{}; return d.content||d||[]; };
  let list=await load();
  const render=()=>{
    box.innerHTML=`<div class="adm-sec"><b>Affiliate withdrawal queue</b> (${list.length})</div>`+
    (list.map((r,i)=>{const cur=curOf(r);return `
    <div class="adm-user"><div class="adm-uinfo"><b>${fmtCur(r.amount,cur)}</b><small>${esc(r.email||r.userEmail||'—')} · <span class="adm-st">${esc(r.status||'PENDING')}</span> · ${r.createdAt?new Date(r.createdAt).toLocaleDateString('en-GB'):''}</small></div>
    <div style="display:flex;gap:6px;flex:none">
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#E10600;color:#fff" onclick="saAwProcess('${r.id}')">Process</button>
      <button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#b4232a;color:#fff" onclick="saAwReject('${r.id}')">Reject</button>
    </div></div>`;}).join('')||'<div class="adm-empty">Queue clear.</div>');
  };
  render();
  window.saAwProcess=async(id)=>{ try{ await BAPI.call('/api/super-admin/affiliate-withdrawals/'+id+'/process',{method:'POST'}); toast('Processed.'); list=await load(); render(); }catch(e){ toast(e.message||'Failed'); } };
  window.saAwReject=async(id)=>{ const reason=window.prompt('Rejection reason')||'Rejected by Super Admin'; try{ await BAPI.call('/api/super-admin/affiliate-withdrawals/'+id+'/reject',{method:'POST',body:{reason}}); toast('Rejected.'); list=await load(); render(); }catch(e){ toast(e.message||'Failed'); } };
}
async function saPayoutReq(box){
  const load=async()=>{ const r=await BAPI.call('/api/super-admin/payout-requests'); return Array.isArray(r)?r:(r.content||r||[]); };
  let list=await load();
  const render=()=>{
    box.innerHTML=`<div class="adm-sec"><b>Payout requests</b> (${list.length})</div>`+
    (list.map(r=>{const cur=curOf(r);const st=String(r.status||'PENDING').toUpperCase();return `
    <div class="adm-user"><div class="adm-uinfo"><b>${fmtCur(r.amount,cur)}</b><small>${esc(r.email||r.userEmail||'—')} · <span class="adm-st">${esc(r.status||'PENDING')}</span></small></div>
    <div style="display:flex;gap:6px;flex:none">
      ${st==='PENDING'?`<button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#E10600;color:#fff" onclick="saPrAct('${r.id}','approve')">Approve</button>`:''}
      ${st==='APPROVED'?`<button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="saPrAct('${r.id}','mark-paid')">Mark paid</button>`:''}
      ${st==='PENDING'?`<button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#b4232a;color:#fff" onclick="saPrAct('${r.id}','reject')">Reject</button>`:''}
    </div></div>`;}).join('')||'<div class="adm-empty">No requests.</div>');
  };
  render();
  window.saPrAct=async(id,act)=>{
    try{
      if(act==='reject'){ const reason=window.prompt('Rejection reason')||'Rejected by Super Admin'; await BAPI.call('/api/super-admin/payout-requests/'+id+'/reject',{method:'POST',body:{reason}}); }
      else await BAPI.call('/api/super-admin/payout-requests/'+id+'/'+act,{method:'POST'});
      toast('Done.'); list=await load(); render();
    }catch(e){ toast(e.message||'Failed'); }
  };
}
async function saWalletWd(box){
  var tab='pending';
  var load=async function(){ var r=await BAPI.call('/api/wallet/withdrawals/admin/all?page=0&size=100'); var d=r||{}; var l=d.content||d||[]; return l.sort(function(a,b){return new Date(b.createdAt||0)-new Date(a.createdAt||0);}); };
  var list=await load();
  var P=['PENDING','REQUESTED','PROCESSING','PENDING_APPROVAL','AWAITING_APPROVAL','SUBMITTED'];
  var S=['APPROVED','AWAITING_SETTLEMENT','READY_TO_SETTLE'];
  var render=function(){
    var rows=list.filter(function(r){ var st=String(r.status||r.state||'').toUpperCase(); if(tab==='pending')return P.indexOf(st)>=0; if(tab==='settlement')return S.indexOf(st)>=0; return P.indexOf(st)<0&&S.indexOf(st)<0; });
    var html='<div style="display:flex;gap:8px;margin-bottom:12px">';
    ['pending','settlement','history'].forEach(function(t){ html+='<button style="flex:1;padding:10px;border-radius:10px;border:1px solid '+(tab===t?'#E10600':'var(--line)')+';background:'+(tab===t?'#161616':'#fff')+';font-weight:600" onclick="window._saWwTab(\''+t+'\')">'+t+'</button>'; });
    html+='</div>';
    rows.forEach(function(r){
      var cur=curOf(r); var st=String(r.status||r.state||'').toUpperCase();
      html+='<div class="adm-user"><div class="adm-uinfo"><b>'+fmtCur(r.amount,cur)+'</b><small>'+esc(r.email||r.userEmail||'')+' · '+esc(st)+'</small></div><div style="display:flex;gap:6px;flex:none">';
      if(tab==='pending'){ html+='<button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#E10600;color:#fff" onclick="saWwAct(\''+r.id+'\',\'approve\')">Approve</button><button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#b4232a;color:#fff" onclick="saWwAct(\''+r.id+'\',\'reject\')">Reject</button>'; }
      if(tab==='settlement'){ html+='<button style="font-size:12px;padding:8px 12px;border-radius:10px;border:none;background:#E10600;color:#fff" onclick="saWwAct(\''+r.id+'\',\'settle\')">Settle</button><button style="font-size:12px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="saWwAct(\''+r.id+'\',\'markfailed\')">Mark failed</button>'; }
      html+='</div></div>';
    });
    if(!rows.length) html+='<div class="adm-empty">Nothing here.</div>';
    box.innerHTML=html;
  };
  window._saWwTab=function(t){ tab=t; render(); };
  window.saWwAct=async function(id,act){
    var base=(act==='approve'||act==='reject')?'/api/wallet/withdrawals/admin/':'/api/wallet/withdrawals/super-admin/';
    var path=act==='markfailed'?'mark-failed':act;
    var note=window.prompt('Note (optional)')||'';
    try{ await BAPI.call(base+id+'/'+path,{method:'POST',body:{note:note}}); toast('Done.'); list=await load(); render(); }
    catch(e){ toast(e.message||'Failed'); }
  };
  render();
}
async function saCommission(box){
  let range='daily', tab='country';
  const today=new Date().toISOString().slice(0,10);
  const flagSvg=c=>(String(c||'').toUpperCase().includes('NIGERIA')||c==='NG'
    ? '<svg width="15" height="11" viewBox="0 0 15 11" style="border-radius:2px;vertical-align:-1px"><rect width="5" height="11" fill="#E10600"/><rect x="5" width="5" height="11" fill="#fff"/><rect x="10" width="5" height="11" fill="#E10600"/></svg>'
    : '<svg width="15" height="11" viewBox="0 0 15 11" style="border-radius:2px;vertical-align:-1px"><rect width="15" height="3.7" fill="#ce1126"/><rect y="3.7" width="15" height="3.7" fill="#fcd116"/><rect y="7.4" width="15" height="3.6" fill="#E10600"/><path d="M7.5 4l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2z" fill="#000"/></svg>');
  /* R2: the backend returns {days, report:[{date, ghana:{total,count},
     nigeria:{total,count}}], byAdmin:[{adminId, adminEmail, adminName,
     commissionRate, amount, currency, count}]} — read those shapes,
     not commissionByAdmin / commissionByPeriod / depositsByPeriod. */
  const load=async()=>{
    const days=range==='daily'?1:range==='weekly'?84:365;
    const r=await BAPI.call('/api/super-admin/commission/country-report/daily?days='+days).catch(()=>null);
    const d=r||{};
    return {report:d.report||[], byAdmin:d.byAdmin||[], days:d.days||days};
  };
  let data=await load();
  let settleCard='', settleBusy=false;
  const countries=()=>{
    const grp={};
    (data.report||[]).forEach(p=>{
      [['Ghana',p.ghana,'GHS'],['Nigeria',p.nigeria,'NGN']].forEach(([name,slot,cur])=>{
        if(!slot) return;
        const k=name+'|'+cur;
        if(!grp[k]) grp[k]={country:name,currency:cur,amount:0,count:0};
        grp[k].amount+=Number(slot.total||0); grp[k].count+=Number(slot.count||0);
      });
    });
    return Object.values(grp).filter(g=>g.count>0||g.amount>0);
  };
  const render=()=>{
    const grps=countries();
    const rangeRow = tab!=='settle'
      ? `<div class="comm-range">${['daily','weekly','monthly'].map(t=>`<button class="${range===t?'on':''}" onclick="window._saCrRange('${t}')">${t[0].toUpperCase()+t.slice(1)}</button>`).join('')}</div>`
      : '';
    let body='';
    if(tab==='country'){
      body = grps.length
        ? grps.map(g=>`<div class="adm-user"><div class="adm-uinfo"><b>${flagSvg(g.country)} ${esc(g.country||'—')}</b><small>${g.count} records</small></div><div style="font-weight:800;flex:none">${fmtCur(g.amount,g.currency)}</div></div>`).join('')
        : '<div class="adm-empty">No commission recorded for this range yet.</div>';
    } else if(tab==='admin'){
      body = (data.byAdmin||[]).length
        ? (data.byAdmin||[]).slice(0,30).map(a=>`<div class="adm-user"><div class="adm-uinfo"><b>${esc(a.adminName||a.adminEmail||a.email||'—')}</b><small>${esc(a.adminEmail||'')}${a.commissionRate!=null?' · Rate: '+a.commissionRate+'%':''} · ${a.count||0} entries</small></div><div style="font-weight:700;flex:none">${fmtCur(a.amount||a.commissionTotal,a.currency)}</div></div>`).join('')
        : '<div class="adm-empty">No admin commission for this range yet.</div>';
    }
    box.innerHTML=`
    <button class="sad-btn solid" style="width:100%;margin-bottom:10px"${settleBusy?' disabled':''} onclick="window._saSettleAll()">Settle All Commission</button>
    ${settleCard}
    <div class="comm-tabs">
      <button class="${tab==='country'?'on':''}" onclick="window._saCommTab('country')">By country</button>
      <button class="${tab==='admin'?'on':''}" onclick="window._saCommTab('admin')">By admin${(data.byAdmin||[]).length?' · '+(data.byAdmin||[]).length:''}</button>
    </div>
    ${rangeRow}
    <div class="comm-body">${body}</div>`;
  };
  window._saCommTab=(t)=>{ tab=t; render(); };
  window._saCrRange=async(t)=>{ range=t; data=await load(); render(); };
  /* R2: preview returns {lines:[{adminId, adminEmail, adminName, amount,
     currency, count}], total, count}; POST returns {settled:[{adminId,
     amount, currency, commissionsPaid}], total}. Totals are per currency
     — currencies are never combined into one number. */
  const _saSettleLines=(lines)=>{
    if(!lines||!lines.length) return '';
    const byCur={};
    lines.forEach(l=>{ const c=String(l.currency||'GHS').toUpperCase(); byCur[c]=(byCur[c]||0)+Number(l.amount||0); });
    const admins=new Set(lines.map(l=>l.adminId)).size;
    const entries=lines.reduce((a,l)=>a+Number(l.count||0),0);
    return Object.entries(byCur).map(([c,v])=>'<div style="font-size:14px;margin-top:4px">'+fmtCur(v,c)+' · '+admins+' admin'+(admins>1?'s':'')+' · '+entries+' entries</div>').join('')
      + '<div style="margin-top:8px">'+lines.slice(0,10).map(l=>'<div style="font-size:12.5px;color:var(--muted)">'+esc(l.adminName||l.adminEmail||'Admin')+' — '+fmtCur(l.amount,l.currency)+' ('+l.count+' entries)</div>').join('')+(lines.length>10?'<div style="font-size:12.5px;color:var(--muted)">…and '+(lines.length-10)+' more</div>':'')+'</div>';
  };
  window._saSettleAll=async()=>{
    if(settleBusy) return; settleBusy=true;
    settleCard='<div class="card" style="padding:12px;margin-bottom:10px">Checking unpaid commission…</div>'; render();
    try{
      const p=await BAPI.call('/api/super-admin/commission/settle-all/preview');
      const lines=_saSettleLines(p.lines||[]);
      if(!lines){
        settleCard='<div class="card" style="padding:12px;margin-bottom:10px">Nothing to settle — all commission is settled.<div style="display:flex;gap:8px;margin-top:10px"><button class="sad-btn ghost" style="flex:1" onclick="window._saSettleAllCancel()">Cancel</button></div></div>';
      }else{
        settleCard='<div class="card" style="padding:12px;margin-bottom:10px"><b>Settle all unpaid commission?</b>'+lines+'<div style="font-size:13px;color:var(--muted);margin-top:8px">This settles everything, no matter the date range shown. It cannot be undone.</div><div style="display:flex;gap:8px;margin-top:10px"><button class="sad-btn solid" style="flex:1" onclick="window._saSettleAllConfirm()">Settle all</button><button class="sad-btn ghost" style="flex:1" onclick="window._saSettleAllCancel()">Cancel</button></div></div>';
      }
    }catch(e){
      settleCard='<div class="card" style="padding:12px;margin-bottom:10px">Could not check unpaid commission.<div style="font-size:13px;color:var(--muted);margin-top:4px">'+esc(e.message||'Failed')+'</div><div style="display:flex;gap:8px;margin-top:10px"><button class="sad-btn ghost" style="flex:1" onclick="window._saSettleAllCancel()">Cancel</button></div></div>';
    }
    settleBusy=false; render();
  };
  window._saSettleAllConfirm=async()=>{
    if(settleBusy) return; settleBusy=true; render();
    try{
      const r=await BAPI.call('/api/super-admin/commission/settle-all',{method:'POST'});
      const settled=Array.isArray(r.settled)?r.settled:[];
      const byCur={};
      settled.forEach(s=>{ const c=String(s.currency||'GHS').toUpperCase(); byCur[c]=(byCur[c]||0)+Number(s.amount||0); });
      const lines=settled.length
        ? Object.entries(byCur).map(([c,v])=>'<div style="font-size:14px;margin-top:4px">'+fmtCur(v,c)+'</div>').join('')
          +'<div style="font-size:13px;color:var(--muted);margin-top:4px">'+settled.length+' admin'+(settled.length>1?'s':'')+' settled · '+settled.reduce((a,s)=>a+Number(s.commissionsPaid||0),0)+' commission entries marked PAID.</div>'
        : '';
      settleCard='<div class="card" style="padding:12px;margin-bottom:10px"><b>Settled.</b>'+(lines||'<div style="font-size:14px;margin-top:4px">No commission was outstanding.</div>')+'</div>';
      data = await load(); render();
    }catch(e){
      settleCard='<div class="card" style="padding:12px;margin-bottom:10px"><b>Could not settle.</b><div style="font-size:13px;color:var(--muted);margin-top:4px">'+esc(e.message||'Failed')+'</div><div style="display:flex;gap:8px;margin-top:10px"><button class="sad-btn ghost" style="flex:1" onclick="window._saSettleAllCancel()">Cancel</button></div></div>';
    }
    settleBusy=false; render();
  };
  window._saSettleAllCancel=()=>{ settleCard=''; settleBusy=false; render(); };
  render();
}
/* ---------- v138: super-admin Daily detail page (page-wise) ----------
   Previous-day view. Date picker (defaults to yesterday). For the picked
   date it shows every admin's day — deposit count, total deposits,
   commission earned — and tapping an admin expands the depositors for
   that day (who deposited, how much, how many times) via
   GET /api/super-admin/commission/daily/{adminId}/depositors. */
async function saDailyDetail(box){
  const today=new Date().toISOString().slice(0,10);
  const yest=new Date(Date.now()-86400000).toISOString().slice(0,10);
  let day=yest;
  const load=async()=>{
    const r=await BAPI.call('/api/super-admin/commission/daily?date='+encodeURIComponent(day)).catch(()=>null);
    return Array.isArray(r)?r:((r&&r.content)||[]);
  };
  window._saDdLoad=async()=>{
    const body=document.getElementById('saDdBody'); if(!body) return;
    body.innerHTML='<div class="adm-empty">Loading day…</div>';
    let rows=[];
    try{ rows=await load(); }catch(e){ body.innerHTML='<div class="adm-empty">Could not load this day.</div>'; return; }
    if(!rows.length){ body.innerHTML='<div class="adm-empty">No activity on this day.</div>'; return; }
    const byCur={};
    rows.forEach(r=>{
      const c=String(r.commissionCurrency||'GHS').toUpperCase();
      if(!byCur[c]) byCur[c]={dep:0,cnt:0,com:0};
      byCur[c].dep+=Number(r.totalDeposits||0);
      byCur[c].cnt+=Number(r.depositCount||0);
      byCur[c].com+=Number(r.commissionEarned||0);
    });
    const friendly=new Date(day+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
    const sumHtml=Object.entries(byCur).map(([c,v])=>'<div class="sad-daystats" style="margin-bottom:8px"><div><small>'+c+' · '+friendly+'</small><b>'+fmtCur(v.dep,c)+'</b><span>'+v.cnt+' deposits</span></div><div><small>COMMISSION</small><b>'+fmtCur(v.com,c)+'</b></div></div>').join('');
    body.innerHTML=sumHtml
      + rows.map((r,i)=>{
          const nm=(r.adminName||r.adminEmail||'Admin');
          const ccy=String(r.commissionCurrency||'GHS').toUpperCase();
          return '<div class="adm-user" style="cursor:pointer" onclick="window._saDdDeps('+i+')">'
            +'<div class="adm-uinfo"><b>'+esc(nm)+'</b><small>'+esc(r.adminEmail||'')+' · '+(r.commissionPercent??'—')+'%</small><small>'+(r.depositCount??0)+' deposits · '+fmtCur(r.totalDeposits||0,ccy)+' · commission '+fmtCur(r.commissionEarned||0,ccy)+'</small></div>'
            +'<div style="flex:none;color:#b9c4bd"><svg viewBox="0 0 24 24" style="width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2"><path d="M9 6l6 6-6 6"/></svg></div></div>'
            +'<div id="saDdDeps-'+i+'" style="display:none"></div>';
        }).join('');
    window._saDdRows=rows;
  };
  window._saDdDeps=async(i)=>{
    const rows=window._saDdRows||[];
    const r=rows[i]; if(!r) return;
    const cont=document.getElementById('saDdDeps-'+i); if(!cont) return;
    if(cont.style.display!=='none'){ cont.style.display='none'; return; }
    cont.innerHTML='<div class="adm-empty">Loading depositors…</div>'; cont.style.display='block';
    try{
      const d=await BAPI.call('/api/super-admin/commission/daily/'+encodeURIComponent(r.adminId)+'/depositors?date='+encodeURIComponent(day));
      const list=Array.isArray(d)?d:((d&&d.content)||[]);
      if(!list.length){ cont.innerHTML='<div class="adm-empty">No depositors on this day.</div>'; return; }
      /* Depositors arrive one row per commission (per deposit) with
         name / depositAmount — aggregate per depositor for the list. */
      const agg={};
      list.forEach(u=>{
        const k=String(u.userId||u.email||'');
        if(!agg[k]) agg[k]={name:u.name||u.email||'—', email:u.email||'', currency:String(u.commissionCurrency||r.commissionCurrency||'GHS').toUpperCase(), count:0, total:0};
        agg[k].count+=1; agg[k].total+=Number(u.depositAmount||0);
      });
      const people=Object.values(agg);
      cont.innerHTML='<div style="padding:4px 0 10px"><div style="font-size:11px;color:var(--muted);font-weight:700;margin-bottom:6px">WHO DEPOSITED</div>'
        + people.map(u=>{
            return '<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid #f0f2f0;font-size:13px"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(u.name)+'<br/><small style="color:var(--muted)">'+esc(u.email||'')+' · '+u.count+'×</small></span><b style="flex:none;white-space:nowrap">'+fmtCur(u.total,u.currency)+'</b></div>';
          }).join('')+'</div>';
    }catch(e){ cont.innerHTML='<div class="adm-empty">Could not load depositors.</div>'; }
  };
  box.innerHTML='<div class="adm-sec"><b>Daily detail</b> <span style="font-size:11px;color:var(--muted);font-weight:400">— pick a day, see every admin</span></div>'
    +'<div class="card" style="padding:14px;margin-bottom:12px"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input type="date" id="saDdDate" class="sad-date" style="flex:1;min-width:140px" value="'+day+'" max="'+today+'"/><button class="sad-btn solid sm" style="flex:none" onclick="window._saDdLoad()">View day</button></div>'
    +'<div id="saDdBody" style="margin-top:12px"><div class="adm-empty">Loading day…</div></div></div>';
  const dateEl=document.getElementById('saDdDate');
  if(dateEl) dateEl.addEventListener('change', ()=>{ day=dateEl.value||yest; window._saDdLoad(); });
  await window._saDdLoad();
}
/* ================= v197: owner <-> super admin messaging =================
   Owner (SITE_OWNER) broadcasts to ALL super admins; super admins reply.
   Message types: TEXT, IMAGE, FILE, LINK, VOICE. Images go to ImgBB via
   depUploadProofImgBB (same as manual-MoMo proofs); files + voice notes are
   base64 data URLs (max 3MB, backend rejects bigger). Instant = a 5s poll:
   SAs get a red badge on the Messages tab + a popup + a beep when a new
   broadcast lands; the owner sees new replies + read counts the same way.
   (No push when the app is closed — unread badge on next open.) */
const OWMSG_MAX_FILE=3*1024*1024;
function owMsgTime(s){ try{ return new Date(s).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}); }catch(e){ return ''; } }
function owMsgTypeLabel(t){ return {TEXT:'Text',IMAGE:'Image',FILE:'File',LINK:'Link',VOICE:'Voice note'}[t]||t; }
function owMsgBodyHtml(m){
  const t=m.msgType||'TEXT';
  let h='';
  if(m.body) h+='<div style="font-size:14px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere">'+esc(m.body)+'</div>';
  if(t==='IMAGE'&&m.attachmentUrl) h+='<img src="'+esc(m.attachmentUrl)+'" style="max-width:100%;border-radius:10px;margin-top:8px" alt="Image"/>';
  if(t==='FILE'&&m.attachmentUrl) h+='<div style="margin-top:8px"><a href="'+esc(m.attachmentUrl)+'" download="'+esc(m.attachmentName||'file')+'" style="color:var(--brand);font-weight:700;font-size:13.5px">Download '+esc(m.attachmentName||'file')+'</a></div>';
  if(t==='LINK'&&m.linkUrl) h+='<div style="margin-top:8px"><a href="'+esc(m.linkUrl)+'" target="_blank" rel="noopener" style="color:var(--brand);font-weight:700;font-size:13.5px;overflow-wrap:anywhere">'+esc(m.linkUrl)+'</a></div>';
  if(t==='VOICE'&&m.attachmentUrl) h+='<audio controls preload="metadata" src="'+esc(m.attachmentUrl)+'" style="width:100%;margin-top:8px"></audio>';
  return h;
}
function owMsgFileToDataUrl(file){ return new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=()=>rej(new Error('Could not read that file.')); r.readAsDataURL(file); }); }
function owMsgBeep(){
  try{
    const ctx=wdnGetAudioCtx(); if(!ctx) return;
    if(ctx.state!=='running') ctx.resume().catch(()=>undefined);
    const t0=ctx.currentTime;
    [880,1174].forEach((f,i)=>{ const o=ctx.createOscillator(), g=ctx.createGain(); o.frequency.value=f; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(0.0001,t0+i*0.18); g.gain.exponentialRampToValueAtTime(0.12,t0+i*0.18+0.02); g.gain.exponentialRampToValueAtTime(0.0001,t0+i*0.18+0.16); o.start(t0+i*0.18); o.stop(t0+i*0.18+0.18); });
  }catch(e){}
}
/* ---- Composer (owner broadcast + SA reply share this) ---- */
window._owMsgC={};
function owMsgComposerHtml(p){
  window._owMsgC[p]={type:'TEXT',attachmentUrl:null,attachmentName:null,voiceUrl:null,recorder:null,chunks:[]};
  return '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">'
    +['TEXT','IMAGE','FILE','LINK','VOICE'].map(t=>'<button class="sad-btn sm '+(t==='TEXT'?'solid':'ghost')+'" id="'+p+'MsgType-'+t+'" onclick="owMsgSetType(\''+p+'\',\''+t+'\')">'+(t==='VOICE'?'Voice note':t.charAt(0)+t.slice(1).toLowerCase())+'</button>').join('')
    +'</div>'
    +'<textarea id="'+p+'MsgText" placeholder="Write a message..." style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px;min-height:70px;resize:vertical"></textarea>'
    +'<div id="'+p+'MsgImgRow" style="display:none;margin-top:8px"><input type="file" id="'+p+'MsgImg" accept="image/*" style="width:100%"/><div style="font-size:12px;color:var(--muted);margin-top:4px">Photo uploads to ImgBB, same as deposit proofs.</div></div>'
    +'<div id="'+p+'MsgFileRow" style="display:none;margin-top:8px"><input type="file" id="'+p+'MsgFile" style="width:100%"/><div style="font-size:12px;color:var(--muted);margin-top:4px">Max 3MB.</div></div>'
    +'<div id="'+p+'MsgLinkRow" style="display:none;margin-top:8px"><input id="'+p+'MsgLink" placeholder="https://..." style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line);border-radius:10px"/></div>'
    +'<div id="'+p+'MsgVoiceRow" style="display:none;margin-top:8px"><button class="sad-btn ghost sm" id="'+p+'MsgVoiceBtn" onclick="owMsgVoiceToggle(\''+p+'\')">Record voice note</button><span id="'+p+'MsgVoiceState" style="font-size:12.5px;color:var(--muted);margin-left:8px"></span></div>'
    +'<div id="'+p+'MsgStatus" style="font-size:13px;margin-top:8px"></div>';
}
function owMsgSetType(p,t){
  const st=window._owMsgC[p]; if(!st) return; st.type=t;
  ['TEXT','IMAGE','FILE','LINK','VOICE'].forEach(x=>{ const b=document.getElementById(p+'MsgType-'+x); if(b){ b.classList.toggle('solid',x===t); b.classList.toggle('ghost',x!==t); } });
  const show=(id,on)=>{ const el=document.getElementById(id); if(el) el.style.display=on?'':'none'; };
  show(p+'MsgImgRow',t==='IMAGE'); show(p+'MsgFileRow',t==='FILE'); show(p+'MsgLinkRow',t==='LINK'); show(p+'MsgVoiceRow',t==='VOICE');
}
async function owMsgVoiceToggle(p){
  const st=window._owMsgC[p]; if(!st) return;
  const btn=document.getElementById(p+'MsgVoiceBtn'); const lab=document.getElementById(p+'MsgVoiceState');
  try{
    if(st.recorder && st.recorder.state==='recording'){
      st.recorder.stop(); if(btn) btn.textContent='Record voice note'; if(lab) lab.textContent='Saving...'; return;
    }
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Voice recording is not supported in this browser.');
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    const rec=new MediaRecorder(stream); st.recorder=rec; st.chunks=[];
    rec.ondataavailable=e=>{ if(e.data&&e.data.size) st.chunks.push(e.data); };
    rec.onstop=async()=>{ stream.getTracks().forEach(t=>t.stop()); const blob=new Blob(st.chunks,{type:rec.mimeType||'audio/webm'}); if(blob.size>OWMSG_MAX_FILE){ if(lab) lab.textContent='Voice note too long - keep it under 3MB.'; st.voiceUrl=null; return; } st.voiceUrl=await owMsgFileToDataUrl(blob); if(lab) lab.textContent='Voice note ready ('+Math.round(blob.size/1024)+'KB).'; };
    rec.start(); if(btn) btn.textContent='Stop recording'; if(lab) lab.textContent='Recording... tap Stop when done.';
  }catch(e){ if(lab) lab.textContent=e.message||'Could not start recording.'; }
}
async function owMsgRead(p){
  const st=window._owMsgC[p]; if(!st) throw new Error('Composer not ready.');
  const body=(document.getElementById(p+'MsgText')?.value||'').trim();
  const t=st.type;
  let attachmentUrl=null, attachmentName=null, linkUrl=null;
  if(t==='IMAGE'){
    const f=document.getElementById(p+'MsgImg')?.files?.[0];
    if(!f && !body) throw new Error('Add a photo or write a message.');
    if(f) attachmentUrl=await depUploadProof(f);
    attachmentName=f?f.name:null;
  }else if(t==='FILE'){
    const f=document.getElementById(p+'MsgFile')?.files?.[0];
    if(!f && !body) throw new Error('Pick a file or write a message.');
    if(f){ if(f.size>OWMSG_MAX_FILE) throw new Error('File is too big - max 3MB.'); attachmentUrl=await owMsgFileToDataUrl(f); attachmentName=f.name; }
  }else if(t==='LINK'){
    linkUrl=(document.getElementById(p+'MsgLink')?.value||'').trim();
    if(!linkUrl && !body) throw new Error('Paste a link or write a message.');
    if(linkUrl && !/^https?:\/\//i.test(linkUrl)) throw new Error('Link must start with http:// or https://.');
  }else if(t==='VOICE'){
    if(!st.voiceUrl && !body) throw new Error('Record a voice note or write a message.');
    attachmentUrl=st.voiceUrl; attachmentName='voice-note.webm';
  }
  if(!body && !attachmentUrl && !linkUrl) throw new Error('Write a message first.');
  return {body:body||null, msgType:t, attachmentUrl, attachmentName, linkUrl};
}
function owMsgResetComposer(p){
  const st=window._owMsgC[p]; if(st){ st.type='TEXT'; st.attachmentUrl=null; st.attachmentName=null; st.voiceUrl=null; st.recorder=null; st.chunks=[]; }
  const tx=document.getElementById(p+'MsgText'); if(tx) tx.value='';
  ['Img','File','Link'].forEach(k=>{ const el=document.getElementById(p+'Msg'+k); if(el) el.value=''; });
  const lab=document.getElementById(p+'MsgVoiceState'); if(lab) lab.textContent='';
  const btn=document.getElementById(p+'MsgVoiceBtn'); if(btn) btn.textContent='Record voice note';
  owMsgSetType(p,'TEXT');
}
/* ---- Owner side ---- */
async function ownerMessagesLoad(){
  const host=document.getElementById('owMsgPane'); if(!host) return;
  host.innerHTML='<div class="card" style="padding:14px;margin-bottom:12px">'
    +'<b style="font-size:14.5px">Send a message to all super admins</b>'
    +'<div style="margin-top:10px">'+owMsgComposerHtml('ow')+'</div>'
    +'<button class="sad-btn solid" style="width:100%;margin-top:10px" onclick="ownerMsgSend(this)">Send to all super admins</button>'
    +'</div>'
    +'<div id="owMsgList"><div class="adm-empty">Loading...</div></div>';
  await ownerMsgListLoad();
  ownerMsgPollStart();
}
async function ownerMsgListLoad(){
  const list=document.getElementById('owMsgList'); if(!list) return;
  let msgs=[];
  try{ const r=await BAPI.call('/api/site-owner/messages'); msgs=Array.isArray(r)?r:(r.content||r||[]); }
  catch(e){ list.innerHTML='<div class="adm-empty">Could not load messages.</div>'; return; }
  window._owMsgList=msgs;
  if(!msgs.length){ list.innerHTML='<div class="adm-empty">No messages yet - send the first one above.</div>'; return; }
  list.innerHTML=msgs.map((m,i)=>{
    const read=(m.readCount??0)+' of '+(m.totalSuperAdmins??0)+' super admins read';
    return '<div class="card" style="padding:14px;margin-bottom:12px">'
      +'<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b style="font-size:13.5px">You -&gt; all super admins</b><span style="font-size:12px;color:var(--muted);flex:none">'+owMsgTime(m.createdAt)+'</span></div>'
      +'<div style="margin-top:8px">'+owMsgBodyHtml(m)+'</div>'
      +'<div style="font-size:12.5px;color:var(--muted);margin-top:8px">'+read+' &middot; '+(m.replyCount??0)+' repl'+((m.replyCount??0)===1?'y':'ies')+'</div>'
      +'<div style="display:flex;gap:8px;margin-top:10px"><button class="sad-btn ghost sm" onclick="ownerMsgOpen('+i+')">View replies</button></div>'
      +'<div id="owMsgThread-'+i+'"></div>'
      +'</div>';
  }).join('');
}
async function ownerMsgOpen(i){
  const m=(window._owMsgList||[])[i]; if(!m) return;
  const t=document.getElementById('owMsgThread-'+i); if(!t) return;
  t.innerHTML='<div class="adm-empty">Loading...</div>';
  let d=null;
  try{ d=await BAPI.call('/api/site-owner/messages/'+m.id); }catch(e){ t.innerHTML='<div class="adm-empty">Could not load replies.</div>'; return; }
  const det=d||{}; const replies=Array.isArray(det.replies)?det.replies:[]; const readBy=Array.isArray(det.readBy)?det.readBy:[];
  t.innerHTML='<div style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px">'
    +(readBy.length?'<div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">Read by: '+readBy.map(r=>esc(r.superAdminName||r.superAdminEmail||'-')).join(', ')+'</div>':'<div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">No one has read this yet.</div>')
    +(replies.map(r=>'<div style="margin-bottom:10px;padding:10px;border:1px solid var(--line);border-radius:10px"><b style="font-size:12.5px">'+esc(r.senderName||r.senderEmail||'Super admin')+'</b> <span style="font-size:12px;color:var(--muted)">'+owMsgTime(r.createdAt)+'</span><div style="margin-top:4px">'+owMsgBodyHtml(r)+'</div></div>').join('')||'<div class="adm-empty">No replies yet.</div>')
    +'</div>';
}
async function ownerMsgSend(btn){
  const stEl=document.getElementById('owMsgStatus');
  const say=(t,ok)=>{ if(stEl) stEl.innerHTML='<span style="color:'+(ok?'#E10600':'#b4232a')+'">'+esc(t)+'</span>'; };
  let payload; try{ payload=await owMsgRead('ow'); }catch(e){ return say(e.message||'Could not send.',false); }
  if(btn) btn.disabled=true;
  try{
    await BAPI.call('/api/site-owner/messages',{method:'POST',body:payload});
    owMsgResetComposer('ow'); say('Sent to all super admins.',true); await ownerMsgListLoad();
  }catch(e){ say(e.message||'Send failed.',false); }
  finally{ if(btn) btn.disabled=false; }
}
function ownerMsgPollStart(){
  if(window._owMsgPoll) return;
  window._owMsgPoll=setInterval(async()=>{
    if(window._owTab!=='messages') return;
    let threadOpen=false;
    document.querySelectorAll('[id^="owMsgThread-"]').forEach(el=>{ if(el.innerHTML.trim()) threadOpen=true; });
    if(threadOpen) return;
    try{ await ownerMsgListLoad(); }catch(e){}
  },5000);
}
/* ---- Super admin side ---- */
async function saMessages(box){
  const load=async()=>{ const r=await BAPI.call('/api/super-admin/messages'); return Array.isArray(r)?r:(r.content||r||[]); };
  let list=[];
  try{ list=await load(); }catch(e){ box.innerHTML='<div class="adm-empty">Could not load messages.</div>'; return; }
  window._saMsgList=list;
  const render=()=>{
    const unread=list.filter(m=>m.unread).length;
    box.innerHTML='<div class="adm-sec"><b>Messages from the site owner</b> ('+list.length+')'+(unread?' <span style="color:#b4232a">&middot; '+unread+' unread</span>':'')+'</div><div id="saMsgThread"></div>'
      +(list.map((m,i)=>'<div class="adm-user" style="'+(m.unread?'border-color:#b4232a;background:#fdf2f2':'')+'"><div class="adm-uinfo"><b>'+(m.unread?'&#9679; ':'')+'Site owner</b><small>'+owMsgTime(m.createdAt)+' &middot; '+(m.replyCount??0)+' repl'+((m.replyCount??0)===1?'y':'ies')+'</small><div style="font-size:13px;margin-top:4px">'+(m.body?esc(String(m.body).slice(0,120))+(String(m.body).length>120?'...':''):owMsgTypeLabel(m.msgType))+'</div></div><button style="flex:none;font-size:12px;padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="window._saMsgOpen('+i+')">Open</button></div>').join('')||'<div class="adm-empty">No messages from the site owner yet.</div>');
    window._saMsgList=list;
  };
  window._saMsgOpen=async(i)=>{
    const m=(window._saMsgList||[])[i]; if(!m) return;
    try{ await BAPI.call('/api/super-admin/messages/'+m.id+'/read',{method:'POST'}); }catch(e){}
    m.unread=false;
    if(window._saMsgUnread>0) window._saMsgUnread-=1;
    saMsgBadgeUpdate();
    let d=null; try{ d=await BAPI.call('/api/super-admin/messages/'+m.id); }catch(e){}
    const det=d||{}; const msg=det.message||m; const replies=Array.isArray(det.replies)?det.replies:[];
    const t=document.getElementById('saMsgThread'); if(!t) return;
    t.innerHTML='<div class="card" style="padding:14px;margin-bottom:12px">'
      +'<b>Site owner</b> <span style="font-size:12px;color:var(--muted)">'+owMsgTime(msg.createdAt)+'</span>'
      +'<div style="margin-top:8px">'+owMsgBodyHtml(msg)+'</div>'
      +'<div style="border-top:1px solid var(--line);margin-top:12px;padding-top:10px">'
      +(replies.map(r=>'<div style="margin-bottom:10px;padding:10px;border:1px solid var(--line);border-radius:10px"><b style="font-size:12.5px">'+esc(r.senderName||r.senderEmail||'Super admin')+'</b> <span style="font-size:12px;color:var(--muted)">'+owMsgTime(r.createdAt)+'</span><div style="margin-top:4px">'+owMsgBodyHtml(r)+'</div></div>').join('')||'<div class="adm-empty">No replies yet.</div>')
      +'</div>'
      +'<div style="margin-top:10px">'+owMsgComposerHtml('sa')+'</div>'
      +'<button class="sad-btn solid" style="width:100%;margin-top:10px" onclick="window._saMsgSend(this,'+i+')">Send reply</button>'
      +'</div>';
    window._saMsgOpenId=m.id; window._saMsgOpenIdx=i;
  };
  window._saMsgSend=async(btn,i)=>{
    const m=(window._saMsgList||[])[i]; if(!m) return;
    const stEl=document.getElementById('saMsgStatus');
    const say=(t,ok)=>{ if(stEl) stEl.innerHTML='<span style="color:'+(ok?'#E10600':'#b4232a')+'">'+esc(t)+'</span>'; };
    let payload; try{ payload=await owMsgRead('sa'); }catch(e){ return say(e.message||'Could not send.',false); }
    if(btn) btn.disabled=true;
    try{
      await BAPI.call('/api/super-admin/messages/'+m.id+'/replies',{method:'POST',body:payload});
      owMsgResetComposer('sa'); say('Reply sent.',true);
      window._saMsgOpen(i);
    }catch(e){ say(e.message||'Send failed.',false); }
    finally{ if(btn) btn.disabled=false; }
  };
  window._saMsgRefresh=async()=>{ try{ list=await load(); }catch(e){ return; } window._saMsgList=list; render(); };
  render();
  saMsgPollStart();
}
function saMsgBadgeUpdate(){
  const btn=document.querySelector('#saTabs [data-sa="messages"]'); if(!btn) return;
  let b=btn.querySelector('.sa-msg-badge');
  const n=window._saMsgUnread||0;
  if(!b){ b=document.createElement('span'); b.className='sa-msg-badge'; b.style.cssText='background:#b4232a;color:#fff;font-size:11px;font-weight:800;min-width:18px;height:18px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;padding:0 5px;margin-left:6px'; btn.appendChild(b); }
  b.textContent=n; b.style.display=n?'':'none';
}
async function saMsgPollTick(){
  const u=BAPI.user||{}; if(u.role!=='SUPER_ADMIN') return;
  let n=0;
  try{ const r=await BAPI.call('/api/super-admin/messages/unread-count'); n=Number((r&&r.unreadCount)||0); }catch(e){ return; }
  const prev=window._saMsgUnread||0;
  window._saMsgUnread=n; saMsgBadgeUpdate();
  if(n>prev){
    owMsgBeep();
    saMsgPopup(n);
    if(window._saCurrent==='messages' && typeof window._saMsgRefresh==='function'){
      const th=document.getElementById('saMsgThread');
      if(!th || !th.innerHTML.trim()) window._saMsgRefresh();
    }
  }
}
function saMsgPollStart(){
  if(window._saMsgPoll) return;
  saMsgPollTick();
  window._saMsgPoll=setInterval(saMsgPollTick,5000);
}
function saMsgPopup(n){
  closeGatePopup();
  const ov=document.createElement('div'); ov.id='gateOverlay'; ov.className='gpop-overlay';
  ov.innerHTML='<div class="gpop-card">'
    +'<button class="gpop-x" onclick="closeGatePopup()" aria-label="Close">\u2715</button>'
    +'<div class="gpop-eyebrow">New message</div>'
    +'<h3>Message to all super admins</h3>'
    +'<p>'+(n===1?'You have 1 unread message.':'You have '+n+' unread messages.')+'</p>'
    +'<button class="gpop-cta" onclick="closeGatePopup();saMsgGotoInbox()">View messages</button>'
    +'</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) closeGatePopup(); });
  document.body.appendChild(ov);
}
function saMsgGotoInbox(){
  const root=document.getElementById('saBody'); if(!root) return;
  const host=root.querySelector('[data-sapage="messages"]'); if(host) host.remove();
  saPage('messages');
}

async function saChats(box){
  const load=async()=>{ const r=await BAPI.call('/api/super-admin/upgrade-chats'); return Array.isArray(r)?r:(r.content||r||[]); };
  let list=await load(); let sel=null, msgs=[];
  const render=()=>{
    box.innerHTML=`<div class="adm-sec"><b>Upgrade chats</b> (${list.length})</div><div id="saChThread"></div>`+
    list.map((c,i)=>`<div class="adm-user"><div class="adm-uinfo"><b>${esc(c.subject||'Chat')}</b><small>${esc(c.status||'')} · ${c.createdAt?new Date(c.createdAt).toLocaleDateString('en-GB'):''}</small></div>
    <button style="flex:none;font-size:12px;padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="window._saChOpen(${i})">Open</button></div>`).join('');
    window._saChList=list;
  };
  window._saChOpen=async(i)=>{
    sel=window._saChList[i];
    const r=await BAPI.call('/api/super-admin/upgrade-chats/'+sel.id+'/messages');
    msgs=Array.isArray(r)?r:(r.content||r||[]);
    const t=document.getElementById('saChThread');
    t.innerHTML=`<div class="card" style="padding:14px;margin-bottom:12px">
      <b>${esc(sel.subject||'Conversation')}</b>
      <div style="max-height:220px;overflow:auto;margin:10px 0">${msgs.map(m=>`<div style="margin-bottom:8px"><b style="font-size:12px">${esc(m.senderName||m.senderRole||'—')}</b><div style="font-size:13.5px">${esc(m.content||'')}</div></div>`).join('')||'<div class="adm-empty">No messages.</div>'}</div>
      <div style="display:flex;gap:8px"><input id="saChDraft" placeholder="Write a reply…" style="flex:1;padding:10px;border:1px solid var(--line);border-radius:10px"/>
      <button class="btn-red" onclick="window._saChSend()">Send</button></div>
      <button style="margin-top:8px;font-size:12px;padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="window._saChRate()">Set commission rate</button>
    </div>`;
  };
  window._saChSend=async()=>{
    const txt=document.getElementById('saChDraft').value.trim(); if(!txt||!sel) return;
    try{ await BAPI.call('/api/super-admin/upgrade-chats/'+sel.id+'/messages',{method:'POST',body:{content:txt}}); window._saChOpen(window._saChList.indexOf(sel)); }
    catch(e){ toast(e.message||'Failed'); }
  };
  window._saChRate=async()=>{
    const rate=window.prompt('Commission rate (%)'); if(rate===null||!sel) return;
    try{ await BAPI.call('/api/super-admin/upgrade-chats/'+sel.id+'/set-commission',{method:'POST',body:{commissionRate:Number(rate)}}); toast('Rate saved.'); }
    catch(e){ toast(e.message||'Failed'); }
  };
  render();
}
async function saAudit(box){
  const r=await BAPI.call('/api/super-admin/audit-log?page=0&size=50');
  const d=r||{}; const list=d.content||d||[];
  box.innerHTML=`<div class="adm-sec"><b>Audit log</b> (${list.length})</div>`+
    (list.map(a=>`<div class="adm-user"><div class="adm-uinfo"><b>${esc(a.action||'—')}</b><small>${esc(a.actor||'')} · ${esc(a.resource||'')} · ${esc(a.ipAddress||'')} · ${a.createdAt?new Date(a.createdAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''}</small></div></div>`).join('')||'<div class="adm-empty">No audit records.</div>');
}
function pgAdmin(){
  const u=BAPI.user||{};
  if(!BAPI.loggedIn){ location.hash='#/login'; return ''; }
  if(u.role==='SUPER_ADMIN'){ location.hash='#/super-admin'; return ''; }
  if(u.role!=='ADMIN'){ location.hash='#/'; return ''; }
  const shield='<svg viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5-3.5 9.3-8 11-4.5-1.7-8-6-8-11V5z"/><path d="M9 12l2 2 4-4"/></svg>';
  const tIco={
    overview:'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
    users:'<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.7c2.8.3 5.5 2 5.5 5.3"/></svg>',
    deposits:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/></svg>',
    matches:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
    random:'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.4"/><circle cx="15.5" cy="15.5" r="1.4"/><circle cx="15.5" cy="8.5" r="1.4"/><circle cx="8.5" cy="15.5" r="1.4"/></svg>',
    codes:'<svg viewBox="0 0 24 24"><path d="M4 8h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8z"/><path d="M4 8l2-4h12l2 4M9 12h6"/></svg>',
    affiliate:'<svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5"/></svg>',
    wd:'<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/></svg>',
    guide:'<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4a3 3 0 0 1 6 0M9 11h6M9 15h6"/></svg>',
    lock:'<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>'
  };
  setTimeout(()=>adminTab('overview'),50);
  return `<div class="wrap" style="max-width:720px;padding-top:14px">
  <div class="adm-head">
    <div class="adm-ava">${shield}</div>
    <div style="flex:1;min-width:0"><b>Admin Panel</b><span class="adm-role">${u.role||'ADMIN'}</span><div class="adm-mail">${u.email||''}</div></div>
  </div>
  <div class="adm-tabs" id="adminTabs">
    <button class="adm-tab on" onclick="adminTab('overview',this)">${tIco.overview}Overview</button>
    <button class="adm-tab" onclick="adminTab('matches',this)">${tIco.matches}Matches</button>
    <button class="adm-tab" onclick="adminTab('mygames',this)">${tIco.matches}My games</button>
    <button class="adm-tab" onclick="adminTab('random',this)">${tIco.random}Random</button>
    <button class="adm-tab" onclick="adminTab('codes',this)">${tIco.codes}Codes</button>
    <button class="adm-tab" onclick="adminTab('affiliate',this)">${tIco.affiliate}Affiliate</button>
    <button class="adm-tab" onclick="adminTab('daily-detail',this)"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Daily detail</button>
    <button class="adm-tab" onclick="adminTab('users',this)">${tIco.users}Users</button>
    <button class="adm-tab" onclick="adminTab('deposits',this)">${tIco.deposits}Deposits</button>
    <button class="adm-tab" onclick="adminTab('withdrawals',this)">${tIco.wd}Withdrawals</button>
    <button class="adm-tab" onclick="adminTab('guide',this)">${tIco.guide}Guide</button>
  </div>
  <div id="adminBody"><div class="adm-empty">Loading…</div></div></div>`;
}
const RND={
  fixtures:[], busy:false,
  homes:["Leipzig Calcio","Dublin Kings","Glasgow Inter","Malmo Athletic","Amman Rovers","Kobenhavn Tigers","Bremen Titans","Almaty Lions","Bucuresti Rovers","Odesa Stars","Dublin FC","Doha Kings","Krakow Real","Tunis Blaze","Tunis Sportiva","Rabat Calcio","Nairobi Eagles","Oslo Athletic","Thessaloniki Eagles","Glasgow Storm","Warszawa Olympique","Napoli Lions","Zagreb Eagles","Beirut Rovers","Istanbul Olympique","Leipzig City","Praha Warriors","Madrid FC","Oslo Sportiva","Thessaloniki Titans","Lusaka Real","Lviv SC","Porto Sportiva","Torino Real","Riyadh Sporting","Muscat Sharks","Athenas Kings","Glasgow Titans","Baku Sporting","Lisboa Wanderers","Milano Sporting","Istanbul Eagles","Rabat FC","Napoli Force","Dortmund Falcons","Napoli Athletic","Zurich Kings","Madrid Calcio"],
  aways:["Rotterdam Athletic","Zagreb Calcio","Dublin Blaze","Tunis City","Tbilisi Real","Athenas Dynamo","Bucuresti Calcio","Rabat Wolves","Torino Sportiva","Tashkent Stars","Porto Athletic","Muscat Storm","Riyadh Kings","Beirut Tigers","Valencia Kings","Stuttgart Wanderers","Marseille Wanderers","Valencia Lokomotiv","Glasgow Sporting","Stuttgart Athletic","Oslo Blaze","Sofia Olympique","Beirut Stars","Alger Inter","Abidjan Dynamo","Lyon Storm","Rabat Sportiva","Glasgow Eagles","Sevilla Titans","Wien United","Krakow Thunder","Porto Olympique","Oslo Calcio","Leipzig Olympique","Rabat Sharks","Stuttgart Thunder","Eindhoven Warriors","Napoli Sporting","Kampala City","Eindhoven Tigers","Abidjan Calcio","Beirut SC","Bergen Lokomotiv","Abidjan Falcons","Bergen Falcons","Doha Lokomotiv","Marseille Storm","Tashkent Tigers"],
  leagues:["Regional Premier","County Championship","Northern Counties League","Southern Counties League","National League North","National League South","Metropolitan League","Coastal Premier League"],
  html(){
    const tmr=new Date(Date.now()+864e5).toISOString().slice(0,10);
    return `<div class="adm-note"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>Generate fictional lower-division fixtures, create them as featured games, then build booking codes.</div>
    <div class="card" style="padding:14px;margin-bottom:12px">
      <b style="font-size:14.5px">Generate random games</b>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px">
        <div class="field" style="margin:0"><label>Games (1–30)</label><input id="rndN" type="number" value="3" min="1" max="30"/></div>
        <div class="field" style="margin:0"><label>League</label><select id="rndLeague">${this.leagues.map(l=>`<option>${l}</option>`).join('')}</select></div>
        <div class="field" style="margin:0"><label>Start date</label><input id="rndDate" type="date" value="${tmr}"/></div>
        <div class="field" style="margin:0"><label>Start time</label><input id="rndTime" type="time" value="18:00"/></div>
        <div class="field" style="margin:0"><label>Home score</label><input id="rndHs" type="number" value="1" min="0"/></div>
        <div class="field" style="margin:0"><label>Away score</label><input id="rndAs" type="number" value="0" min="0"/></div>
      </div>
      <button class="btn-red" style="width:100%;margin-top:12px" onclick="RND.gen()">Generate games</button>
      <div id="rndMsg" style="margin-top:8px;font-size:13px"></div>
    </div>
    <div id="rndList"></div><div id="rndCodes"></div>`;
  },
  bind(){},
  logoSrc(team){
    let i = this.homes.indexOf(team);
    if(i>=0) return 'img/logos/h'+String(i+1).padStart(2,'0')+'.webp';
    i = this.aways.indexOf(team);
    if(i>=0) return 'img/logos/a'+String(i+1).padStart(2,'0')+'.webp';
    return '';
  },
  logo(team, side){
    const arr = side==='h' ? this.homes : this.aways;
    const i = arr.indexOf(team);
    if(i<0) return '';
    const n = String(i+1).padStart(2,'0');
    return '<img src="img/logos/'+side+n+'.webp" style="width:34px;height:34px;border-radius:50%;object-fit:cover;flex:none" alt=""/>';
  },
  gen(){
    const n=Math.max(1,Math.min(30,parseInt(document.getElementById('rndN').value)||3));
    const league=document.getElementById('rndLeague').value;
    const dt=document.getElementById('rndDate').value, tm=document.getElementById('rndTime').value;
    const hs=Math.max(0,parseInt(document.getElementById('rndHs').value)||0);
    const as=Math.max(0,parseInt(document.getElementById('rndAs').value)||0);
    const start=new Date(dt+'T'+tm);
    const msg=document.getElementById('rndMsg');
    if(isNaN(start)||start<=new Date()){ msg.innerHTML='<span style="color:#b4232a">Choose a future start date and time.</span>'; return; }
    const sh=[...this.homes].sort(()=>Math.random()-.5), sa=[...this.aways].sort(()=>Math.random()-.5);
    this.fixtures=[];
    for(let i=0;i<n&&i<sh.length;i++){
      const ko=new Date(start.getTime()+i*5*6e4);
      this.fixtures.push({home:sh[i],away:sa[i],league,ko:ko.toISOString(),hs,as,odd:(1.55+((i*0.37)%2.35)+Math.random()*0.35).toFixed(2),id:null,code:null});
    }
    msg.innerHTML='<span style="color:#E10600">'+n+' fixtures prepared. Review them, then create the games.</span>';
    this.renderList();
  },
  renderList(){
    const box=document.getElementById('rndList'); if(!box) return;
    box.innerHTML=`<div class="card" style="padding:14px;margin-bottom:12px">
      <b style="font-size:14.5px">Review and create</b><div style="font-size:12px;color:var(--muted);margin:4px 0 10px">${this.fixtures.length} fixtures · kickoffs staggered by 5 min</div>
      ${this.fixtures.map((f,i)=>`
      <div class="adm-user">
        <div class="adm-uinfo"><div style=\"display:flex;align-items:center;gap:8px;flex-wrap:wrap\"><span style=\"display:flex;align-items:center;gap:6px\">${RND.logo(f.home,'h')}<b>${f.home}</b></span><span style=\"color:#999\">vs</span><span style=\"display:flex;align-items:center;gap:6px\">${RND.logo(f.away,'a')}<b>${f.away}</b></span></div><small>${f.league} · ${new Date(f.ko).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</small>
        ${f.code?`<small style="color:#E10600;font-weight:700">Code: ${f.code}</small>`:''}</div>
        <div style="display:flex;gap:6px;align-items:center;flex:none">
          <input type="number" min="0" value="${f.hs}" onchange="RND.fixtures[${i}].hs=Math.max(0,parseInt(this.value)||0)" style="width:52px;padding:8px;border:1px solid var(--line);border-radius:9px"/>
          <span style="color:#999">–</span>
          <input type="number" min="0" value="${f.as}" onchange="RND.fixtures[${i}].as=Math.max(0,parseInt(this.value)||0)" style="width:52px;padding:8px;border:1px solid var(--line);border-radius:9px"/>
          ${f.id?'<span class="adm-pill on">Created</span>':'<span class="adm-pill role">Ready</span>'}
        </div>
      </div>`).join('')}
      <button class="btn-red" id="rndCreate" style="width:100%;margin-top:6px" onclick="RND.create()" ${this.fixtures.every(f=>f.id)?'disabled style="opacity:.5;width:100%;margin-top:6px"':''}>Create and feature games</button>
    </div>
    <div id="rndCodePanel">${this.fixtures.some(f=>f.id)?this.codePanel():''}</div>`;
  },
  async create(){
    if(!this.fixtures.length){ toast('Generate and review games first.'); return; }
    this.busy=true; const btn=document.getElementById('rndCreate'); if(btn){btn.disabled=true;btn.textContent='Creating…';}
    for(let i=0;i<this.fixtures.length;i++){
      const f=this.fixtures[i]; if(f.id) continue;
      try{
        const r=await BAPI.call((this.apiBase||_staffApiBase)+'/matches/auto',{method:'POST',body:{homeTeam:f.home,awayTeam:f.away,league:f.league,sport:'football',featured:true,kickoffAt:f.ko,finalScoreHome:f.hs,finalScoreAway:f.as}});
        const d=r.data||r; f.id=d.id||d.matchId;
      }catch(e){ toast('Failed: '+f.home+' vs '+f.away); }
    }
    this.busy=false; this.renderList();
    toast(this.fixtures.filter(f=>f.id).length+' games created and featured.');
  },
  codePanel(){
    return `<div class="card" style="padding:14px;margin-bottom:12px">
      <b style="font-size:14.5px">Create booking codes</b>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px">
        <div class="field" style="margin:0"><label>Code label</label><input id="rndLabel" value="Random games booking code"/></div>
        <div class="field" style="margin:0"><label>Market</label><select id="rndMarket" onchange="RND.mkt()"><option value="1X2">Home/Away/Draw</option><option value="OVER_UNDER">Over/Under</option><option value="BTTS">Both teams to score</option><option value="CORRECT_SCORE">Correct Score</option></select></div>
      </div>
      <div class="field" id="rndPickW" style="margin-top:9px"><label>Pick (applies to all)</label><select id="rndPick"><option>Home Win</option><option>Draw</option><option>Away Win</option></select></div>
      ${this.fixtures.filter(f=>f.id).map((f,i)=>`
      <div class="adm-user"><div class="adm-uinfo"><b>${f.home} vs ${f.away}</b><small>Odds per game</small></div>
      <span class="rndCsW" style="display:none;align-items:center;gap:4px;flex:none"><input id="rndCsH_${f.id}" type="number" min="0" value="${f.hs}" style="width:52px;padding:8px;border:1px solid var(--line);border-radius:9px"/><span style="color:#999">–</span><input id="rndCsA_${f.id}" type="number" min="0" value="${f.as}" style="width:52px;padding:8px;border:1px solid var(--line);border-radius:9px"/></span>
      <input type="number" step="0.01" min="1.10" value="${f.odd}" onchange="RND.setOdd('${f.id}',this.value)" style="width:76px;padding:8px;border:1px solid var(--line);border-radius:9px;flex:none"/></div>`).join('')}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
        <button class="btn-red" onclick="RND.mkCode(false)">One code for all</button>
        <button class="btn-red" onclick="RND.mkCode(true)" style="background:#E10600">Individual codes</button>
      </div>
      <div id="rndCodeOut" style="margin-top:10px"></div>
    </div>`;
  },
  mkt(){
    const m=document.getElementById('rndMarket').value, w=document.getElementById('rndPickW');
    document.querySelectorAll('.rndCsW').forEach(s=>{ s.style.display = m==='CORRECT_SCORE' ? 'flex' : 'none'; });
    if(m==='CORRECT_SCORE'){ w.innerHTML='<label>Enter each game\'s score below (defaults to its set score)</label>'; }
    else if(m==='OVER_UNDER'){ w.innerHTML='<label>Pick (applies to all)</label><select id="rndPick"><option>Over</option><option>Under</option></select>'; }
    else if(m==='BTTS'){ w.innerHTML='<label>Pick (applies to all)</label><select id="rndPick"><option>Yes</option><option>No</option></select>'; }
    else{ w.innerHTML='<label>Pick (applies to all)</label><select id="rndPick"><option>Home Win</option><option>Draw</option><option>Away Win</option></select>'; }
  },
  setOdd(id,v){ const f=this.fixtures.find(x=>x.id===id); if(f) f.odd=v; },
  async mkCode(indiv){
    const games=this.fixtures.filter(f=>f.id);
    if(!games.length){ toast('Create the games before generating a booking code.'); return; }
    const label=(document.getElementById('rndLabel').value||'Random games').trim();
    const market=document.getElementById('rndMarket').value;
    const pickEl=document.getElementById('rndPick');
    const pick=pickEl?pickEl.value:'Home Win';
    for(const g of games){ const o=parseFloat(g.odd); if(!isFinite(o)||o<1.10){ toast('Enter valid odds of at least 1.10 for every game.'); return; } }
    if(market==='CORRECT_SCORE'){
      for(const g of games){ const he=document.getElementById('rndCsH_'+g.id), ae=document.getElementById('rndCsA_'+g.id);
        const hg=he?parseInt(he.value):NaN, ag=ae?parseInt(ae.value):NaN;
        if(!isFinite(hg)||hg<0||!isFinite(ag)||ag<0){ toast('Enter a valid score (0 or more) for every game.'); return; } }
      const bad=games.filter(g=>{ const he=document.getElementById('rndCsH_'+g.id), ae=document.getElementById('rndCsA_'+g.id);
        return he&&ae&&(parseInt(he.value)!==g.hs||parseInt(ae.value)!==g.as); });
      if(bad.length) toast('Note: '+bad.length+' leg(s) differ from their games\' set scores — those legs cannot win.');
    }
    const out=document.getElementById('rndCodeOut'); out.innerHTML='<div class="adm-empty">Generating…</div>';
    const mkSel=g=>{
      const s={fixture_id:g.id,match:g.home+' vs '+g.away,market,odds:parseFloat(g.odd),result:null,pick};
      if(market==='CORRECT_SCORE'){ const he=document.getElementById('rndCsH_'+g.id), ae=document.getElementById('rndCsA_'+g.id);
        const hg=he?parseInt(he.value):g.hs, ag=ae?parseInt(ae.value):g.as;
        s.pick=hg+'-'+ag; s.home_goals=hg; s.away_goals=ag; }
      return s;
    };
    try{
      if(!indiv){
        const notCreated=this.fixtures.filter(f=>!f.id);
        const r=await BAPI.call((this.apiBase||_staffApiBase)+'/booking-codes',{method:'POST',body:{kind:market,label,stake:10,currency:'GHS',selections:games.map(mkSel),expiresAt:new Date(Date.now()+864e5).toISOString()}});
        const d=r.data||r; const code=d.code||d.bookingCode||d.value||'';
        /* v123: prove the code covers every game. The saved code comes back
           with its selections — check each game's fixture_id is in it, and
           say so plainly. A code that silently drops a game is worse than
           no code at all. */
        const hasSels=Array.isArray(d.selections);
        const gotIds=new Set((hasSels?d.selections:[]).map(x=>String((x&&x.fixture_id)||(x&&x.fixtureId)||'')));
        const missing=hasSels?games.filter(g=>!gotIds.has(String(g.id))):[];
        const covered=hasSels?(games.length-missing.length):games.length;
        const teamsList=games.map(g=>esc(g.home)+' vs '+esc(g.away)).join(', ');
        out.innerHTML=`<div class="adm-refcard"><div class="adm-ref-top"><b>COMBINED BOOKING CODE</b></div><div class="adm-ref-url">${code}</div><div style="font-size:12.5px;color:var(--muted);margin-top:6px">${covered} of ${games.length} game${games.length===1?'':'s'} in this code${hasSels?' (checked)':''}: ${teamsList}</div>${missing.length?`<div style="font-size:12.5px;color:#b4232a;margin-top:6px;font-weight:700">Not in this code: ${missing.map(g=>esc(g.home)+' vs '+esc(g.away)).join(', ')} — create Individual codes for those games.</div>`:''}${notCreated.length?`<div style="font-size:12.5px;color:#b4232a;margin-top:6px">${notCreated.length} fixture${notCreated.length===1?'':'s'} not created yet, so not in this code — create the games first.</div>`:''}<button class="adm-ref-copy" onclick="navigator.clipboard.writeText('${code}').then(()=>toast('Copied'))">Copy code</button></div>`;
      } else {
        let html='';
        for(const g of games){
          const r=await BAPI.call((this.apiBase||_staffApiBase)+'/booking-codes',{method:'POST',body:{kind:market,label:label+' — '+g.home+' vs '+g.away,stake:10,currency:'GHS',selections:[mkSel(g)],expiresAt:new Date(Date.now()+864e5).toISOString()}});
          const d=r.data||r; const code=d.code||d.bookingCode||d.value||'';
          g.code=code;
          html+=`<div class="adm-user"><div class="adm-uinfo"><b>${g.home} vs ${g.away}</b><small style="font-weight:700;color:#E10600">${code}</small></div><button class="adm-act" style="flex:none" onclick="navigator.clipboard.writeText('${code}').then(()=>toast('Copied'))"><button style="font-size:12px;padding:8px 13px;border-radius:10px;border:1px solid var(--line);background:#fff">Copy</button></button></div>`;
        }
        out.innerHTML=html; this.renderList();
      }
    }catch(e){ out.innerHTML='<div class="adm-empty">Failed: '+(e.message||'error')+'</div>'; }
  }
};
const CODE={
  matches:[], codes:[], sel:[], btype:'MIXED',
  async load(box){
    this.box=box;
    try{
      const [cm, am] = await Promise.allSettled([
        BAPI.call((this.apiBase||_staffApiBase)+'/booking-codes?page=0&size=20'),
        BAPI.call((this.apiBase||_staffApiBase)+'/matches?page=0&size=100'),
      ]);
      let cl=cm.status==='fulfilled'?(cm.value||[]):[];
      this.codes=Array.isArray(cl)?cl:(cl.content||[]);
      let ml=am.status==='fulfilled'?(am.value||[]):[];
      ml=Array.isArray(ml)?ml:(ml.content||[]);
      try{
        const pu=await BAPI.call('/api/public/football/matches/upcoming');
        const pl=pu.data||pu||[];
        const seen=new Set(ml.map(m=>String(m.id)));
        (Array.isArray(pl)?pl:[]).forEach(x=>{const m=x.match||x; if(m&&m.id&&!seen.has(String(m.id))){ml.push(m);} });
      }catch(e){}
      this.matches=ml; this.sel=[]; this.render(box);
    }catch(e){ box.innerHTML='<div class="adm-empty">Could not load: '+e.message+'</div>'; }
  },
  pool(){
    const act=this.matches.filter(m=>['UPCOMING','SCHEDULED','LIVE','IN_PLAY','IN_PROGRESS'].includes(String(m.status||'UPCOMING').toUpperCase()));
    const added=new Set(this.sel.map(s=>String(s.id)));
    let p=act.filter(m=>!added.has(String(m.id)));
    if(this.btype==='ADMIN_ONLY') p=p.filter(m=>{const s=String(m.source||'');return s.includes('ADMIN')||m.adminCreated;});
    if(this.btype==='STANDARD') p=p.filter(m=>{const s=String(m.source||'');return !s.includes('ADMIN');});
    return p;
  },
  /* Container this builder renders into — the admin panel (#adminBody)
     or the super-admin panel (the tab host load() was given). */
  host(){ return this.box||document.getElementById('adminBody'); },
  render(box){
    const pool=this.pool();
    box.innerHTML=`
    <div class="card" style="padding:14px;margin-bottom:12px">
      <b style="font-size:14.5px">Selection setup</b><div style="font-size:12px;color:var(--muted);margin:4px 0 10px">Choose a match, configure its market and pick, then add it.</div>
      <div class="field"><label>Booking type</label><select id="cdType" onchange="CODE.btype=this.value;CODE.render(CODE.host())">
        <option value="MIXED"${this.btype==='MIXED'?' selected':''}>Mixed — any matches</option>
        <option value="ADMIN_ONLY"${this.btype==='ADMIN_ONLY'?' selected':''}>Admin only — admin-created games</option>
        <option value="STANDARD"${this.btype==='STANDARD'?' selected':''}>Standard — public fixtures</option>
      </select></div>
      <div class="field"><label>Match</label><select id="cdMatch">${pool.map(m=>`<option value="${m.id}">${(m.homeTeam||m.home)+' vs '+(m.awayTeam||m.away)}</option>`).join('')||'<option value="">No matches available</option>'}</select></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px">
        <div class="field" style="margin:0"><label>Market</label><select id="cdMarket" onchange="CODE.mkt()"><option value="1X2">Home/Away/Draw</option><option value="WIN_ONLY">Win only</option><option value="OVER_UNDER">Over/Under</option><option value="BTTS">Both teams to score</option><option value="CORRECT_SCORE">Correct Score</option></select></div>
        <div class="field" style="margin:0"><label>Odds</label><input id="cdOdds" type="number" step="0.01" value="2.00"/></div>
      </div>
      <div class="field" id="cdPickW" style="margin-top:9px"><label>Pick</label><select id="cdPick"><option>Home Win</option><option>Draw</option><option>Away Win</option></select></div>
      <button class="btn-red" style="width:100%;margin-top:4px" onclick="CODE.add()">Add selection</button>
    </div>
    <div class="card" style="padding:14px;margin-bottom:12px">
      <b style="font-size:14.5px">Current setup</b><div style="font-size:12px;color:var(--muted);margin:4px 0 10px">${this.sel.length} selection(s)</div>
      <div id="cdSel">${this.sel.map((x,i)=>`<div class="adm-user"><div class="adm-uinfo"><b>${x.match}</b><small>${x.market} · ${x.pick} @ ${x.odds}</small></div><button style="flex:none;font-size:12px;padding:8px 13px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="CODE.rm(${i})">Remove</button></div>`).join('')||'<div class="adm-empty">No selections yet.</div>'}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:10px">
        <div class="field" style="margin:0"><label>Label</label><input id="cdLabel" placeholder="Weekend Big 4"/></div>
        <div class="field" style="margin:0"><label>Stake (GH₵)</label><input id="cdStake" type="number" value="10" min="1"/></div>
        <div class="field" style="margin:0"><label>Expires (hours)</label><input id="cdExp" type="number" value="24" min="1"/></div>
        <div class="field" style="margin:0"><label>Currency</label><input id="cdCur" value="GHS"/></div>
      </div>
      <button class="btn-red" style="width:100%;margin-top:12px" onclick="CODE.gen()">Generate code</button>
      <div id="cdOut" style="margin-top:10px"></div>
    </div>
    <div class="adm-sec"><b>Recent codes</b></div>
    ${this.codes.slice(0,10).map(c=>`<div class="adm-user"><div class="adm-uinfo"><b style="font-family:monospace">${c.code||'—'}</b><small>${c.label||''} · ${c.kind||''} · ${c.status||''}</small></div><button style="flex:none;font-size:12px;padding:8px 13px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="navigator.clipboard.writeText('${c.code||''}').then(()=>toast('Copied'))">Copy</button></div>`).join('')||'<div class="adm-empty">No codes yet.</div>'}`;
  },
  mkt(){
    const m=document.getElementById('cdMarket').value, w=document.getElementById('cdPickW');
    if(m==='CORRECT_SCORE') w.innerHTML='<label>Score</label><div style="display:flex;gap:8px;align-items:center"><input id="cdHg" type="number" value="1" min="0" max="20" style="flex:1;padding:10px;border:1px solid var(--line);border-radius:10px"/><span>–</span><input id="cdAg" type="number" value="0" min="0" max="20" style="flex:1;padding:10px;border:1px solid var(--line);border-radius:10px"/></div>';
    else if(m==='OVER_UNDER') w.innerHTML='<label>Pick</label><select id="cdPick"><option>Over</option><option>Under</option></select>';
    else if(m==='BTTS') w.innerHTML='<label>Pick</label><select id="cdPick"><option>Yes</option><option>No</option></select>';
    else w.innerHTML='<label>Pick</label><select id="cdPick"><option>Home Win</option><option>Draw</option><option>Away Win</option></select>';
  },
  add(){
    const id=document.getElementById('cdMatch').value;
    if(!id){ toast('No match selected.'); return; }
    const m=this.pool().find(x=>String(x.id)===String(id)); if(!m) return;
    const market=document.getElementById('cdMarket').value;
    const odds=parseFloat(document.getElementById('cdOdds').value);
    if(!isFinite(odds)||odds<1.10){ toast('Odds must be at least 1.10.'); return; }
    let pick='';
    if(market==='CORRECT_SCORE'){
      const hg=parseInt(document.getElementById('cdHg').value), ag=parseInt(document.getElementById('cdAg').value);
      if(!Number.isInteger(hg)||!Number.isInteger(ag)||hg<0||ag<0||hg>20||ag>20){ toast('Enter valid scores (0–20).'); return; }
      pick=hg+'-'+ag;
    } else pick=document.getElementById('cdPick').value;
    const match=(m.homeTeam||m.home)+' vs '+(m.awayTeam||m.away);
    const s={id:m.id,match,market,odds,pick,_source:m.source};
    if(market==='CORRECT_SCORE'){ const [hg,ag]=pick.split('-').map(Number); s.home_goals=hg; s.away_goals=ag; }
    this.sel.push(s);
    this.render(this.host());
    toast('Selection added.');
  },
  rm(i){ this.sel.splice(i,1); this.render(this.host()); },
  async gen(){
    const label=(document.getElementById('cdLabel').value||'').trim();
    if(!label){ toast('A label is required.'); return; }
    if(!this.sel.length){ toast('Add at least one selection.'); return; }
    const stake=parseFloat(document.getElementById('cdStake').value);
    if(!isFinite(stake)||stake<1){ toast('Stake must be at least 1.'); return; }
    const hrs=parseInt(document.getElementById('cdExp').value);
    if(!Number.isInteger(hrs)||hrs<1){ toast('Expiry must be at least 1 hour.'); return; }
    const cur=(document.getElementById('cdCur').value||'GHS').toUpperCase();
    const kind=this.sel.length>1?'MULTIPLE':this.sel[0].market;
    const out=document.getElementById('cdOut'); out.innerHTML='<div class="adm-empty">Generating…</div>';
    try{
      const r=await BAPI.call((this.apiBase||_staffApiBase)+'/booking-codes',{method:'POST',body:{kind,label,stake,currency:cur,selections:this.sel.map(x=>({fixture_id:x.id,match:x.match,market:x.market,odds:x.odds,result:null,pick:x.pick,home_goals:x.home_goals,away_goals:x.away_goals,_source:x._source})),expiresAt:new Date(Date.now()+hrs*36e5).toISOString()}});
      const d=r.data||r; const code=d.code||d.bookingCode||d.value||'';
      out.innerHTML=`<div class="adm-refcard"><div class="adm-ref-top"><b>BOOKING CODE</b></div><div class="adm-ref-url">${code}</div><button class="adm-ref-copy" onclick="navigator.clipboard.writeText('${code}').then(()=>toast('Copied'))">Copy code</button></div>`;
      this.sel=[];
      const cm=await BAPI.call((this.apiBase||_staffApiBase)+'/booking-codes?page=0&size=20');
      let cl=cm.data||cm; this.codes=Array.isArray(cl)?cl:(cl.content||[]);
      this.render(this.host());
      document.getElementById('cdOut').innerHTML=`<div class="adm-refcard"><div class="adm-ref-top"><b>BOOKING CODE</b></div><div class="adm-ref-url">${code}</div><button class="adm-ref-copy" onclick="navigator.clipboard.writeText('${code}').then(()=>toast('Copied'))">Copy code</button></div>`;
    }catch(e){ out.innerHTML='<div class="adm-empty">Failed: '+(e.message||'error')+'</div>'; }
  }
};
/* ---------- super-admin: Create (unified booking-code creation) ----------
   One screen: add games (own scheduled games or a brand-new game with a
   set result) → build the slip → preview exactly what users will see →
   publish code(s) → verify they are live and redeemable.
   Guards that the old split flow lacked:
   - A leg whose pick contradicts its game's SET result can never be
     published (one bad leg loses the whole slip). Over/Under always
     carries a .5 line ("Over 2.5") — a bare "Over" can never win, it
     only voids at settlement. "Win only" is not offered — settlement
     has no such market, so it always voids.
   - Kickoffs are parsed and shown as Ghana time (Africa/Accra = UTC,
     no DST), so a midnight pick means midnight Ghana time on any phone.
     Past kickoffs are rejected; kickoffs under 30 min away warn.
   - Expiry must run past the last kickoff in the slip, or the code
     would die before its games play.
   - Verification never calls redeem (that would burn a redemption) —
     it checks the code record plus each game's live status instead. */
function crParseGhana(lt){
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(lt||'');
  if(!m) return null;
  const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]));
  return isNaN(d.getTime())?null:d;
}
function crFmtGhana(iso){
  const d=new Date(iso);
  if(isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB',{timeZone:'Africa/Accra',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' Ghana time';
}
/* Pure pick-vs-set-result check. Returns true (pick wins), false (pick
   loses) or null (cannot tell — unknown result or unrecognised pick).
   Mirrors SettlementEngine exactly: 1X2 by comparison, BTTS by both
   scoring, Correct Score by exact "h-a", Over/Under by total vs line. */
function crCheckPick(market, pick, hs, as){
  if(hs==null||as==null||hs<0||as<0) return null;
  if(market==='1X2'){
    if(pick==='Home Win') return hs>as;
    if(pick==='Draw') return hs===as;
    if(pick==='Away Win') return hs<as;
    return null;
  }
  if(market==='BTTS'){
    const both=hs>0&&as>0;
    if(pick==='Yes') return both;
    if(pick==='No') return !both;
    return null;
  }
  if(market==='CORRECT_SCORE'){
    return String(pick||'')===hs+'-'+as;
  }
  if(market==='OVER_UNDER'){
    const m=/^(over|under)\s+(\d+(?:\.\d+)?)/i.exec(String(pick||'').trim());
    if(!m) return null;
    const line=parseFloat(m[2]), total=hs+as;
    return m[1].toLowerCase()==='over' ? total>line : total<line;
  }
  return null;
}
const CREATE={
  pool:[], legs:[], lastCodes:[], lastLegs:[], msg:'',
  async load(box){
    this.box=box;
    box.innerHTML=`<div class="adm-note"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>Create games and booking codes in one place — with a slip preview and a check that no leg contradicts its game's set result.</div>
    <div class="card" style="padding:14px;margin-bottom:12px"><b style="font-size:14.5px">1 · Add games</b>
      <div class="field" style="margin-top:10px"><label>From my scheduled games or public fixtures</label><select id="crPool"><option value="">Loading games…</option></select></div>
      <button class="btn-red" style="width:100%;margin-top:4px" onclick="CREATE.addPool()">Add game to slip</button>
      <div style="font-size:12px;color:var(--muted);margin:12px 0 6px">Or create a brand-new game with a set result:</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px">
        <div class="field" style="margin:0"><label>Home team</label><input id="crHome"/></div>
        <div class="field" style="margin:0"><label>Away team</label><input id="crAway"/></div>
        <div class="field" style="margin:0"><label>League</label><input id="crLeague" placeholder="e.g. Ghana Premier League"/></div>
        <div class="field" style="margin:0"><label>Kickoff (Ghana time)</label><input id="crKo" type="datetime-local"/></div>
        <div class="field" style="margin:0"><label>Set result — home goals</label><input id="crHs" type="number" value="1" min="0" max="20"/></div>
        <div class="field" style="margin:0"><label>Set result — away goals</label><input id="crAs" type="number" value="0" min="0" max="20"/></div>
      </div>
      <label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13px"><input id="crFeat" type="checkbox" checked/> Feature this game</label>
      <button class="btn-red" style="width:100%;margin-top:10px" onclick="CREATE.newGame()">Create game &amp; add to slip</button>
      <div id="crGameMsg" style="margin-top:8px;font-size:13px"></div>
    </div>
    <div class="card" style="padding:14px;margin-bottom:12px"><b style="font-size:14.5px">2 · Slip legs</b><div id="crLegs" style="margin-top:10px"><div class="adm-empty">No games added yet.</div></div></div>
    <div class="card" style="padding:14px;margin-bottom:12px"><b style="font-size:14.5px">3 · Code details</b>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:10px">
        <div class="field" style="margin:0"><label>Label</label><input id="crLabel" placeholder="Midnight games"/></div>
        <div class="field" style="margin:0"><label>Stake</label><input id="crStake" type="number" value="10" min="1"/></div>
        <div class="field" style="margin:0"><label>Currency</label><select id="crCur"><option value="GHS">GHS — Ghana cedi</option><option value="NGN">NGN — Nigerian naira</option></select></div>
        <div class="field" style="margin:0"><label>Expires (hours from now)</label><input id="crExp" type="number" value="24" min="1"/></div>
      </div>
      <div id="crDetailMsg" style="margin-top:8px;font-size:13px"></div>
    </div>
    <div class="card" style="padding:14px;margin-bottom:12px"><b style="font-size:14.5px">4 · Preview — exactly what users will see</b><div id="crPreview" style="margin-top:10px"><div class="adm-empty">Add a game to preview the slip.</div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
        <button class="btn-red" id="crPubOne" onclick="CREATE.publish(false)">One code for all</button>
        <button class="btn-red" id="crPubEach" onclick="CREATE.publish(true)" style="background:#E10600">Individual codes</button>
      </div>
      <div id="crOut" style="margin-top:10px"></div>
    </div>`;
    try{
      const [am, pu] = await Promise.allSettled([
        BAPI.call((this.apiBase||_staffApiBase)+'/matches?page=0&size=100'),
        BAPI.call('/api/public/football/matches/upcoming'),
      ]);
      let ml = am.status==='fulfilled' ? (am.value||[]) : [];
      ml = Array.isArray(ml) ? ml : (ml.content||[]);
      let pl = pu.status==='fulfilled' ? (pu.value||[]) : [];
      pl = Array.isArray(pl) ? pl : (pl.data||pl.content||[]);
      const seen = new Set();
      const pool = [];
      ml.forEach(m=>{ const id=String(m.id); if(id && !seen.has(id)){ seen.add(id); pool.push({id:m.id,home:m.homeTeam||m.home||'',away:m.awayTeam||m.away||'',league:m.league||'',ko:m.kickoffAt||'',status:m.status||'',source:m.source||'',adminCreated:!!m.adminCreated,hs:null,as:null,scoreKnown:false}); } });
      pl.forEach(x=>{ const m=x.match||x; if(!m||!m.id) return; const id=String(m.id); if(seen.has(id)) return; seen.add(id); pool.push({id:m.id,home:m.homeTeam||m.home||'',away:m.awayTeam||m.away||'',league:m.league||'',ko:m.kickoffAt||'',status:m.status||'',source:m.source||'',adminCreated:false,hs:null,as:null,scoreKnown:false}); });
      this.pool = pool.filter(g=>['UPCOMING','SCHEDULED'].includes(String(g.status||'UPCOMING').toUpperCase()));
      this.renderPool();
    }catch(e){
      const sel=document.getElementById('crPool'); if(sel) sel.innerHTML='<option value="">Could not load games</option>';
    }
    this.renderLegs(); this.refreshPreview();
  },
  renderPool(){
    const sel=document.getElementById('crPool'); if(!sel) return;
    const added=new Set(this.legs.map(l=>String(l.id)));
    const avail=this.pool.filter(g=>!added.has(String(g.id)));
    sel.innerHTML = avail.length
      ? avail.map(g=>`<option value="${g.id}">${esc(g.home+' vs '+g.away)} · ${esc(g.league||'')} · ${crFmtGhana(g.ko)}${g.adminCreated?' · my game':''}</option>`).join('')
      : '<option value="">No upcoming games available</option>';
  },
  gameLabel(g){ return esc(g.home+' vs '+g.away); },
  async addPool(){
    const sel=document.getElementById('crPool'); const id=sel?sel.value:'';
    if(!id){ this.gameMsg('<span style="color:#b4232a">No game selected.</span>'); return; }
    const g=this.pool.find(x=>String(x.id)===String(id)); if(!g) return;
    if(this.legs.some(l=>String(l.id)===String(id))){ this.gameMsg('<span style="color:#b4232a">That game is already on the slip.</span>'); return; }
    const leg={id:g.id,home:g.home,away:g.away,league:g.league,ko:g.ko,hs:g.hs,as:g.as,scoreKnown:g.scoreKnown,market:'1X2',pick:'Home Win',line:'2.5',dir:'Over',odds:'2.00',csH:1,csA:0};
    this.legs.push(leg); this.renderPool(); this.renderLegs(); this.refreshPreview();
    // Best-effort: learn the planned result for admin-created games so the
    // pick check can run. Public fixtures and manual games have none.
    if((g.adminCreated || String(g.source||'').includes('ADMIN')) && !g.scoreKnown){
      try{
        const sch=await BAPI.call((this.apiBase||_staffApiBase)+'/matches/auto/'+g.id);
        const evs=(sch&&sch.dbEvents)||[];
        const goals=evs.filter(e=>e.type==='GOAL');
        if(goals.length){
          const last=goals[goals.length-1].scoreAfter||'0:0';
          const parts=String(last).split(':');
          leg.hs=parseInt(parts[0])||0; leg.as=parseInt(parts[1])||0;
        } else if(evs.length){ leg.hs=0; leg.as=0; }
        leg.scoreKnown = goals.length>0 || evs.length>0;
        g.hs=leg.hs; g.as=leg.as; g.scoreKnown=leg.scoreKnown;
        this.renderLegs(); this.refreshPreview();
      }catch(e){ /* no schedule — result stays unknown, check stays neutral */ }
    }
  },
  gameMsg(html){ const el=document.getElementById('crGameMsg'); if(el) el.innerHTML=html; },
  async newGame(){
    const home=(document.getElementById('crHome').value||'').trim();
    const away=(document.getElementById('crAway').value||'').trim();
    const league=(document.getElementById('crLeague').value||'').trim();
    const koRaw=document.getElementById('crKo').value||'';
    const hs=Math.max(0,parseInt(document.getElementById('crHs').value)||0);
    const as=Math.max(0,parseInt(document.getElementById('crAs').value)||0);
    if(!home||!away){ this.gameMsg('<span style="color:#b4232a">Enter both teams.</span>'); return; }
    if(!koRaw){ this.gameMsg('<span style="color:#b4232a">Choose a kickoff date and time.</span>'); return; }
    const ko=crParseGhana(koRaw);
    if(!ko){ this.gameMsg('<span style="color:#b4232a">That kickoff time is not valid.</span>'); return; }
    const now=new Date();
    if(ko<=now){ this.gameMsg('<span style="color:#b4232a">Kickoff must be in the future — a past kickoff finishes almost at once and every stake on it is graded against a game that never played.</span>'); return; }
    if(ko.getTime()-now.getTime()<30*60*1000) this.gameMsg('<span style="color:#b4232a">Warning: kickoff is under 30 minutes away — users may not have time to see and stake. The game is still created below.</span>');
    else this.gameMsg('Creating…');
    try{
      const r=await BAPI.call((this.apiBase||_staffApiBase)+'/matches/auto',{method:'POST',body:{homeTeam:home,awayTeam:away,league,sport:'football',featured:!!document.getElementById('crFeat').checked,kickoffAt:ko.toISOString(),finalScoreHome:hs,finalScoreAway:as}});
      const d=r.data||r; const id=d.id||d.matchId;
      if(!id){ this.gameMsg('<span style="color:#b4232a">Could not create the game.</span>'); return; }
      const g={id,home,away,league,ko:ko.toISOString(),status:'SCHEDULED',source:'ADMIN',adminCreated:true,hs,as,scoreKnown:true};
      this.pool.unshift(g);
      this.legs.push({id,home,away,league,ko:g.ko,hs,as,scoreKnown:true,market:'1X2',pick:'Home Win',line:'2.5',dir:'Over',odds:'2.00',csH:hs,csA:as});
      this.renderPool(); this.renderLegs(); this.refreshPreview();
      this.gameMsg('<span style="color:#E10600">Game created ('+crFmtGhana(g.ko)+', set result '+hs+'-'+as+') and added to the slip.</span>');
    }catch(e){ this.gameMsg('<span style="color:#b4232a">Failed: '+esc(e.message||'error')+'</span>'); }
  },
  pickControl(leg,i){
    if(leg.market==='1X2') return `<select onchange="CREATE.setLeg(${i},'pick',this.value)"><option${leg.pick==='Home Win'?' selected':''}>Home Win</option><option${leg.pick==='Draw'?' selected':''}>Draw</option><option${leg.pick==='Away Win'?' selected':''}>Away Win</option></select>`;
    if(leg.market==='BTTS') return `<select onchange="CREATE.setLeg(${i},'pick',this.value)"><option${leg.pick==='Yes'?' selected':''}>Yes</option><option${leg.pick==='No'?' selected':''}>No</option></select>`;
    if(leg.market==='OVER_UNDER') return `<div style="display:flex;gap:6px"><select onchange="CREATE.setLeg(${i},'dir',this.value)"><option${leg.dir==='Over'?' selected':''}>Over</option><option${leg.dir==='Under'?' selected':''}>Under</option></select><select onchange="CREATE.setLeg(${i},'line',this.value)">${['0.5','1.5','2.5','3.5','4.5','5.5'].map(l=>`<option${leg.line===l?' selected':''}>${l}</option>`).join('')}</select></div>`;
    if(leg.market==='CORRECT_SCORE'){
      if(leg.scoreKnown) return `<span style="font-size:13px;font-weight:700">${leg.hs}-${leg.as} <small style="color:var(--muted);font-weight:400">(set result)</small></span>`;
      return `<div style="display:flex;gap:6px;align-items:center"><input type="number" min="0" max="20" value="${leg.csH}" onchange="CREATE.setLeg(${i},'csH',this.value)" style="width:56px;padding:8px;border:1px solid var(--line);border-radius:9px"/><span>–</span><input type="number" min="0" max="20" value="${leg.csA}" onchange="CREATE.setLeg(${i},'csA',this.value)" style="width:56px;padding:8px;border:1px solid var(--line);border-radius:9px"/></div>`;
    }
    return '';
  },
  legPick(leg){
    if(leg.market==='OVER_UNDER') return leg.dir+' '+leg.line;
    if(leg.market==='CORRECT_SCORE') return leg.scoreKnown ? (leg.hs+'-'+leg.as) : (leg.csH+'-'+leg.csA);
    return leg.pick;
  },
  checkLeg(leg){
    if(!leg.scoreKnown) return {state:'unknown',text:'Set result unknown — cannot check this leg'};
    const ok=crCheckPick(leg.market,this.legPick(leg),leg.hs,leg.as);
    if(ok===true) return {state:'ok',text:'Pick matches the set result '+leg.hs+'-'+leg.as};
    if(ok===false) return {state:'bad',text:'Pick contradicts the set result '+leg.hs+'-'+leg.as+' — this leg would lose'};
    return {state:'unknown',text:'Set result unknown — cannot check this leg'};
  },
  setLeg(i,field,val){
    const leg=this.legs[i]; if(!leg) return;
    if(field==='market'){
      leg.market=val;
      if(val==='1X2') leg.pick='Home Win';
      if(val==='BTTS') leg.pick='Yes';
      if(val==='OVER_UNDER'){ leg.dir='Over'; leg.line='2.5'; }
      if(val==='CORRECT_SCORE' && leg.scoreKnown){ leg.csH=leg.hs; leg.csA=leg.as; }
      this.renderLegs();
    } else if(field==='csH'||field==='csA'){ leg[field]=Math.max(0,parseInt(val)||0); }
    else if(field==='odds'){ leg.odds=val; }
    else leg[field]=val;
    this.refreshPreview();
  },
  rmLeg(i){ this.legs.splice(i,1); this.renderPool(); this.renderLegs(); this.refreshPreview(); },
  renderLegs(){
    const box=document.getElementById('crLegs'); if(!box) return;
    if(!this.legs.length){ box.innerHTML='<div class="adm-empty">No games added yet.</div>'; return; }
    box.innerHTML=this.legs.map((leg,i)=>{
      const chk=this.checkLeg(leg);
      const badge = chk.state==='ok' ? '<span style="color:#E10600;font-weight:700;font-size:12px">✓ '+esc(chk.text)+'</span>'
        : chk.state==='bad' ? '<span style="color:#b4232a;font-weight:700;font-size:12px">✗ '+esc(chk.text)+'</span>'
        : '<span style="color:#999;font-size:12px">? '+esc(chk.text)+'</span>';
      return `<div class="adm-user"><div class="adm-uinfo"><b>${esc(leg.home+' vs '+leg.away)}</b><small>${esc(leg.league||'')} · ${crFmtGhana(leg.ko)}</small><div style="margin-top:4px">${badge}</div></div>
      <div style="display:flex;flex-direction:column;gap:6px;flex:none">
        <select onchange="CREATE.setLeg(${i},'market',this.value)"><option value="1X2"${leg.market==='1X2'?' selected':''}>Home/Away/Draw</option><option value="OVER_UNDER"${leg.market==='OVER_UNDER'?' selected':''}>Over/Under</option><option value="BTTS"${leg.market==='BTTS'?' selected':''}>Both teams to score</option><option value="CORRECT_SCORE"${leg.market==='CORRECT_SCORE'?' selected':''}>Correct Score</option></select>
        ${this.pickControl(leg,i)}
        <input type="number" step="0.01" min="1.10" value="${leg.odds}" onchange="CREATE.setLeg(${i},'odds',this.value)" style="width:100%;padding:8px;border:1px solid var(--line);border-radius:9px" placeholder="Odds"/>
        <button style="font-size:12px;padding:8px 13px;border-radius:10px;border:1px solid var(--line);background:#fff" onclick="CREATE.rmLeg(${i})">Remove</button>
      </div></div>`;
    }).join('');
  },
  validate(){
    const errs=[], warns=[];
    if(!this.legs.length) errs.push('Add at least one game to the slip.');
    this.legs.forEach((leg,i)=>{
      const o=parseFloat(leg.odds);
      if(!isFinite(o)||o<1.10) errs.push('Leg '+(i+1)+' ('+leg.home+' vs '+leg.away+'): odds must be at least 1.10.');
      const chk=this.checkLeg(leg);
      if(chk.state==='bad') errs.push('Leg '+(i+1)+' ('+leg.home+' vs '+leg.away+'): '+chk.text+'. Change the pick or remove the leg.');
      const ko=new Date(leg.ko);
      if(isNaN(ko.getTime())||ko<=new Date()) errs.push('Leg '+(i+1)+' ('+leg.home+' vs '+leg.away+'): kickoff is not in the future.');
      else if(ko.getTime()-Date.now()<30*60*1000) warns.push('Leg '+(i+1)+' kicks off in under 30 minutes — users may not have time to stake.');
    });
    const label=(document.getElementById('crLabel').value||'').trim();
    if(!label) errs.push('A label is required.');
    const stake=parseFloat(document.getElementById('crStake').value);
    if(!isFinite(stake)||stake<1) errs.push('Stake must be at least 1.');
    const hrs=parseInt(document.getElementById('crExp').value);
    if(!Number.isInteger(hrs)||hrs<1) errs.push('Expiry must be at least 1 hour.');
    let latestKo=null;
    this.legs.forEach(leg=>{ const ko=new Date(leg.ko); if(!isNaN(ko.getTime()) && (!latestKo||ko>latestKo)) latestKo=ko; });
    const expAt = (Number.isInteger(hrs)&&hrs>=1) ? new Date(Date.now()+hrs*36e5) : null;
    if(expAt && latestKo && expAt<=latestKo) errs.push('The code would expire before the last game kicks off ('+crFmtGhana(latestKo.toISOString())+'). Extend the expiry.');
    else if(expAt && latestKo && expAt.getTime()<latestKo.getTime()+2*36e5) warns.push('Expiry is under 2 hours after the last kickoff — users staking late may find the code expired.');
    return {errs, warns, label, stake, hrs, expAt, latestKo};
  },
  refreshPreview(){
    const box=document.getElementById('crPreview'); if(!box) return;
    const v=this.validate();
    const detail=document.getElementById('crDetailMsg');
    if(detail) detail.innerHTML = (v.errs.map(e=>'<div style="color:#b4232a">✗ '+esc(e)+'</div>').join('') + v.warns.map(w=>'<div style="color:#8a6d00">⚠ '+esc(w)+'</div>').join('')) || '';
    if(!this.legs.length){ box.innerHTML='<div class="adm-empty">Add a game to preview the slip.</div>'; return; }
    let total=1; this.legs.forEach(leg=>{ const o=parseFloat(leg.odds); if(isFinite(o)) total*=o; });
    const payout=(isFinite(v.stake)?v.stake:0)*total;
    const cur=(document.getElementById('crCur')||{}).value||'GHS';
    box.innerHTML=`<div style="border:1px solid var(--line);border-radius:12px;padding:12px">
      <div style="font-size:12px;color:var(--muted)">This is what users will see when they redeem the code:</div>
      ${this.legs.map((leg,i)=>{
        const chk=this.checkLeg(leg);
        const mark = chk.state==='ok' ? '<span style="color:#E10600;font-weight:700">✓</span>' : chk.state==='bad' ? '<span style="color:#b4232a;font-weight:700">✗ would lose</span>' : '<span style="color:#999">? unchecked</span>';
        return `<div class="adm-user"><div class="adm-uinfo"><b>${esc(leg.home+' vs '+leg.away)}</b><small>${esc(leg.league||'')} · ${crFmtGhana(leg.ko)}</small><small>${esc(leg.market)} · ${esc(this.legPick(leg))} @ ${leg.odds} · ${mark}</small></div></div>`;
      }).join('')}
      <div style="display:flex;justify-content:space-between;font-size:13.5px;margin-top:8px"><span>Total odds</span><b>${total.toFixed(2)}</b></div>
      <div style="display:flex;justify-content:space-between;font-size:13.5px"><span>Stake</span><b>${esc(cur)} ${(isFinite(v.stake)?v.stake:0)}</b></div>
      <div style="display:flex;justify-content:space-between;font-size:13.5px"><span>Potential payout</span><b>${esc(cur)} ${payout.toFixed(2)}</b></div>
      <div style="font-size:12px;color:var(--muted);margin-top:6px">Expires: ${v.expAt?crFmtGhana(v.expAt.toISOString()):'—'} · ${esc(v.label||'(no label)')}</div>
      <div style="font-size:12px;color:#999;margin-top:4px">Admin check only — set results are never shown to users.</div>
    </div>`;
    const bad=v.errs.length>0;
    ['crPubOne','crPubEach'].forEach(id=>{ const b=document.getElementById(id); if(b){ b.disabled=bad; b.style.opacity=bad?'0.5':'1'; } });
  },
  legSelections(leg){
    const s={fixture_id:leg.id,match:leg.home+' vs '+leg.away,market:leg.market,odds:parseFloat(leg.odds),result:null,pick:this.legPick(leg)};
    if(leg.market==='CORRECT_SCORE'){ const hg=leg.scoreKnown?leg.hs:leg.csH, ag=leg.scoreKnown?leg.as:leg.csA; s.home_goals=hg; s.away_goals=ag; }
    return s;
  },
  async publish(indiv){
    const v=this.validate();
    if(v.errs.length){ this.refreshPreview(); const out=document.getElementById('crOut'); if(out) out.innerHTML='<div class="adm-empty">Fix the problems above before publishing.</div>'; return; }
    const cur=(document.getElementById('crCur').value||'GHS').toUpperCase();
    const kind=this.legs.length>1?'MULTIPLE':this.legs[0].market;
    const out=document.getElementById('crOut'); out.innerHTML='<div class="adm-empty">Publishing…</div>';
    this.lastLegs=this.legs.map(l=>({id:l.id,home:l.home,away:l.away}));
    try{
      if(!indiv){
        const r=await BAPI.call((this.apiBase||_staffApiBase)+'/booking-codes',{method:'POST',body:{kind,label:v.label,stake:v.stake,currency:cur,selections:this.legs.map(l=>this.legSelections(l)),expiresAt:v.expAt.toISOString()}});
        const d=r.data||r; const code=d.code||d.bookingCode||d.value||'';
        this.lastCodes=[code];
        out.innerHTML=this.codeCard(code,v.label);
      } else {
        let html='';
        this.lastCodes=[];
        for(const leg of this.legs){
          const r=await BAPI.call((this.apiBase||_staffApiBase)+'/booking-codes',{method:'POST',body:{kind:leg.market,label:v.label+' — '+leg.home+' vs '+leg.away,stake:v.stake,currency:cur,selections:[this.legSelections(leg)],expiresAt:v.expAt.toISOString()}});
          const d=r.data||r; const code=d.code||d.bookingCode||d.value||'';
          this.lastCodes.push(code);
          html+=this.codeCard(code,v.label+' — '+leg.home+' vs '+leg.away);
        }
        out.innerHTML=html;
      }
    }catch(e){ out.innerHTML='<div class="adm-empty">Failed: '+esc(e.message||'error')+'</div>'; }
  },
  codeCard(code,label){
    const safe=esc(code).replace(/'/g,"\\'");
    return `<div class="adm-refcard"><div class="adm-ref-top"><b>BOOKING CODE</b><span style="font-size:12px;color:var(--muted)">${esc(label||'')}</span></div><div class="adm-ref-url">${esc(code)}</div>
    <div style="display:flex;gap:8px"><button class="adm-ref-copy" onclick="navigator.clipboard.writeText('${safe}').then(()=>{const m=document.getElementById('crOutMsg'); if(m) m.innerHTML='Copied.';})">Copy code</button>
    <button class="adm-ref-copy" onclick="CREATE.share('${safe}','${esc(label||'').replace(/'/g,"\\'")}')">Share</button>
    <button class="adm-ref-copy" onclick="CREATE.verify()">Verify live status</button></div>
    <div id="crOutMsg" style="margin-top:8px;font-size:13px"></div><div id="crVerify" style="margin-top:8px;font-size:13px"></div></div>`;
  },
  async share(code,label){
    const text='Booking code: '+code+(label?' — '+label:'');
    try{
      if(navigator.share){ await navigator.share({title:'Booking code',text}); const m=document.getElementById('crOutMsg'); if(m) m.innerHTML='Shared.'; return; }
    }catch(e){ /* user cancelled share sheet — fall through to copy */ }
    try{ await navigator.clipboard.writeText(code); const m=document.getElementById('crOutMsg'); if(m) m.innerHTML='Copied (share is not available on this device).'; }
    catch(e){ const m=document.getElementById('crOutMsg'); if(m) m.innerHTML='Copy it manually: '+esc(code); }
  },
  async verify(){
    const box=document.getElementById('crVerify'); if(!box) return;
    if(!this.lastCodes.length){ box.innerHTML='<div class="adm-empty">Publish a code first.</div>'; return; }
    box.innerHTML='<div class="adm-empty">Checking…</div>';
    try{
      const cm=await BAPI.call((this.apiBase||_staffApiBase)+'/booking-codes?page=0&size=20');
      const cl=Array.isArray(cm)?cm:(cm.content||[]);
      const am=await BAPI.call((this.apiBase||_staffApiBase)+'/matches?page=0&size=100');
      const ml=Array.isArray(am)?am:(am.content||[]);
      const byId=new Map(ml.map(m=>[String(m.id),m]));
      const now=new Date();
      const lines=this.lastCodes.map(code=>{
        const c=cl.find(x=>x.code===code);
        if(!c) return '<div>Code <b>'+esc(code)+'</b>: not in the recent list — it may still be listed on the next page. Check the Booking codes tab.</div>';
        const probs=[];
        if(c.status!=='active') probs.push('code status is '+esc(c.status));
        if(c.expiresAt && new Date(c.expiresAt)<=now) probs.push('code already expired');
        const legs=this.lastLegs.map(l=>{
          const m=byId.get(String(l.id));
          if(!m) return esc(l.home+' vs '+l.away)+': status unknown (not in my games)';
          const st=String(m.status||'').toUpperCase();
          if(!['UPCOMING','SCHEDULED'].includes(st)) probs.push(esc(l.home+' vs '+l.away)+' is '+st);
          return esc(l.home+' vs '+l.away)+': '+st;
        });
        if(!probs.length) return '<div><b style="color:#E10600">✓ '+esc(code)+' is live and redeemable.</b><br/><small>'+legs.join('<br/>')+'</small></div>';
        return '<div><b style="color:#b4232a">✗ '+esc(code)+' has problems:</b><br/><small>'+probs.map(esc).join('<br/>')+'<br/>'+legs.join('<br/>')+'</small></div>';
      });
      box.innerHTML=lines.join('<div style="height:8px"></div>');
    }catch(e){ box.innerHTML='<div class="adm-empty">Could not verify: '+esc(e.message||'error')+'</div>'; }
  }
};

/* ---------- v138: admin (affiliate) Daily detail page ----------
   Own previous-day view. Date picker (defaults to yesterday). For the
   picked date it shows the deposit count, total deposits, commission
   earned, and who deposited (each referred user + their amount).
   Uses the existing GET /api/admin/affiliate/commission/daily-summary. */
async function affDailyDetail(box){
  const today=new Date().toISOString().slice(0,10);
  const yest=new Date(Date.now()-86400000).toISOString().slice(0,10);
  let day=yest;
  window._affDdLoad=async()=>{
    const body=document.getElementById('affDdBody'); if(!body) return;
    body.innerHTML='<div class="adm-empty">Loading day…</div>';
    let d={};
    try{
      const r=await BAPI.call('/api/admin/affiliate/commission/daily-summary?date='+encodeURIComponent(day));
      d=(r&&r.data)||r||{};
    }catch(e){ body.innerHTML='<div class="adm-empty">Could not load this day.</div>'; return; }
    const friendly=new Date(day+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
    const users=Array.isArray(d.depositsByUser)?d.depositsByUser:[];
    /* R6c: totals are per currency; deposits and commission are summed
       per currency from depositsByUser / totals — never combined. */
    const depByCur={};
    users.forEach(u=>{ const c=String(u.currency||'GHS').toUpperCase(); if(!depByCur[c]) depByCur[c]={total:0,count:0}; depByCur[c].total+=Number(u.depositTotal||0); depByCur[c].count+=Number(u.depositCount||0); });
    const comByCur={};
    (Array.isArray(d.totals)?d.totals:[]).forEach(t=>{ const c=String(t.currency||'GHS').toUpperCase(); comByCur[c]={total:Number(t.commissionEarned||0),count:Number(t.count||0)}; });
    const curs=Array.from(new Set([...Object.keys(depByCur),...Object.keys(comByCur)]));
    const statsHtml=(curs.length?curs:['GHS']).map(ccy=>{
      const dep=depByCur[ccy]||{total:0,count:0}, com=comByCur[ccy]||{total:0};
      return '<div class="sad-daystats" style="margin-bottom:10px">'
        +'<div><small>DATE · '+ccy+'</small><b>'+friendly+'</b></div>'
        +'<div><small>DEPOSITS</small><b>'+fmtCur(dep.total,ccy)+'</b><span>'+dep.count+' transactions</span></div>'
        +'<div><small>COMMISSION</small><b>'+fmtCur(com.total,ccy)+'</b></div>'
        +'</div>';
    }).join('');
    body.innerHTML=statsHtml
      +'<div style="font-size:11px;color:var(--muted);font-weight:700;margin-bottom:6px">WHO DEPOSITED</div>'
      +(users.length? users.map(u=>{
          const nm=((u.firstName||'')+' '+(u.lastName||'')).trim()||u.email||'—';
          const ccy=String(u.currency||'GHS').toUpperCase();
          return '<div style="display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid var(--line);font-size:13px"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+esc(nm)+'<br/><small style="color:var(--muted)">'+esc(u.email||'')+' · '+(u.depositCount??0)+'×</small></span><b style="flex:none">'+fmtCur(u.depositTotal||0,ccy)+'</b></div>';
        }).join('') : '<div class="adm-empty">No deposits on this day.</div>');
  };
  box.innerHTML='<div class="adm-sec"><b>Daily detail</b> <span style="font-size:11px;color:var(--muted);font-weight:400">— your day, pick a date</span></div>'
    +'<div class="card" style="padding:14px;margin-bottom:12px"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input type="date" id="affDdDate" class="sad-date" style="flex:1;min-width:140px" value="'+day+'" max="'+today+'"/><button class="sad-btn solid sm" style="flex:none" onclick="window._affDdLoad()">View day</button></div>'
    +'<div id="affDdBody" style="margin-top:12px"><div class="adm-empty">Loading day…</div></div></div>';
  const dateEl=document.getElementById('affDdDate');
  if(dateEl) dateEl.addEventListener('change', ()=>{ day=dateEl.value||yest; window._affDdLoad(); });
  await window._affDdLoad();
}
/* v234: in-flight guard for the Overview referral backfill — without it two
   concurrent Overview renders (auto-load + a tap, or a re-render) could both
   see an empty list and mint two links in the same millisecond. */
let _affBackfillBusy=false;
async function adminTab(tab, el){
  if(el){ document.querySelectorAll('#adminTabs .adm-tab').forEach(c=>c.classList.remove('on')); el.classList.add('on'); }
  const box=document.getElementById('adminBody'); if(!box) return;
  box.innerHTML='<div class="adm-empty">Loading…</div>';
  const esc=s=>String(s==null?'':s).replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const lockCard=(what)=>`<div class="adm-lock"><svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><b>Super admin only</b><p>${what} is restricted to super administrators.</p></div>`;
  const stat=(bg,fg,icon,label,val)=>`<div class="adm-stat"><div class="ic" style="background:${bg}"><svg viewBox="0 0 24 24" style="stroke:${fg}">${icon}</svg></div><small>${label}</small><b>${val??'—'}</b></div>`;
  const uIco='<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>';
  const wIco='<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/>';
  const tIco='<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a3 3 0 0 0 3 5M17 6h3a3 3 0 0 1-3 5"/>';
  const cIco='<path d="M12 2v20M17 6.5c0-2-2.2-3-5-3s-5 1-5 3 2 2.6 5 3.2 5 1.4 5 3.8-2.2 3-5 3-5-1-5-3"/>';
  try{
    if(tab==='overview'){
        // Scoped metrics for this admin's own referred users, then the full
        // affiliate dashboard from dedicated endpoints
        const [mR, stR, lkR, ruR, dsR, poR] = await Promise.allSettled([
          BAPI.call('/api/admin/metrics'),
          BAPI.call('/api/admin/affiliate/stats'),
          BAPI.call('/api/admin/affiliate/links'),
          BAPI.call('/api/admin/affiliate/referred-users'),
          BAPI.call('/api/admin/affiliate/commission/daily-summary'),
          BAPI.call('/api/admin/affiliate/payout-requests?page=0&size=5'),
        ]);
        const md=(mR.status==='fulfilled'?(mR.value.data||mR.value):{})||{};
        const st=(stR.status==='fulfilled'?(stR.value.data||stR.value):{})||{};
        let links=lkR.status==='fulfilled'?(lkR.value.data||lkR.value):[];
        if(!Array.isArray(links)) links=links.content||[];
        // v234: backfill ONLY when the links GET actually succeeded AND the
        // admin has no usable (active, unexpired) link — and only one
        // backfill may run at a time. The old code fired whenever the list
        // looked empty, INCLUDING when the GET itself had failed (flaky
        // connection / Render cold start — Promise.allSettled leaves links
        // as []) or when a second concurrent Overview render was in flight,
        // and each such visit minted a brand-new random code — that is how
        // the referral code "changed randomly". The ensureExisting flag
        // makes the POST idempotent server-side too: it returns the existing
        // active link instead of minting.
        const _hasUsable=links.some(l=>l&&l.active&&(!l.expiresAt||new Date(l.expiresAt)>new Date()));
        if(lkR.status==='fulfilled'&&!_hasUsable&&!_affBackfillBusy){
          _affBackfillBusy=true;
          try{
            await BAPI.call('/api/admin/affiliate/links',{method:'POST',body:{label:'Admin referral link',ensureExisting:true}});
            const lkR2=await BAPI.call('/api/admin/affiliate/links');
            links=(lkR2.data||lkR2)||[];
            if(!Array.isArray(links)) links=links.content||[];
          }catch(e){}finally{ _affBackfillBusy=false; }
        }
        let users=ruR.status==='fulfilled'?(ruR.value.data||ruR.value):[];
        if(!Array.isArray(users)) users=users.content||[];
        const ds=(dsR.status==='fulfilled'?(dsR.value.data||dsR.value):{})||{};
        let payouts=poR.status==='fulfilled'?(poR.value.data||poR.value):{};
        payouts=payouts.content||[];
        // v234: id tie-break — two links minted in the same millisecond used
        // to sort arbitrarily, so the displayed code flipped between loads.
        const sortedLinks=[...links].sort((a,b)=>(new Date(b.createdAt||0)-new Date(a.createdAt||0))||String(b.id||'').localeCompare(String(a.id||'')));
        const prim=sortedLinks.find(l=>l.active);
        const refUrl=prim?refLink(prim.code): '';
        const linkSvg='<svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5"/></svg>';
        const copySvg='<svg viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
        AFF_USERS=users;
        box.innerHTML=`
        <div class="adm-stats">
          ${stat('#eef2ff','#3730a3',uIco,'Total Users',md.totalUsers)}
          ${stat('#161616','#E10600',tIco,'Active Bets',md.activeBets)}
          ${stat('#161616','#E10600',wIco,'Total Deposits',fmtGHS(md.totalDeposits))}
          ${stat('#fdf3d7','#a37c12',cIco,'Total Wagered',fmtGHS(md.totalWagered))}
        </div>
        ${prim?`<div style="background:linear-gradient(135deg,#E10600,#E10600);border-radius:16px;padding:18px;color:#fff;margin-bottom:12px;box-shadow:0 6px 18px rgba(225,6,0,0.35)">
          <div style="font-size:12px;font-weight:800;letter-spacing:2px;opacity:.85">YOUR REFERRAL CODE</div>
          <div style="font-size:36px;font-weight:900;letter-spacing:6px;margin:6px 0 2px">${esc(prim.code)}</div>
          <div style="font-size:12.5px;opacity:.85">Give this code to your players \u2014 they enter it once in Account. You earn ${st.commissionRate!=null?st.commissionRate+'%':'a commission'} on their deposits.</div>
          <button onclick="copyRefLink('${esc(prim.code)}',this)" style="margin-top:12px;background:#ffd34d;color:#E10600;border:none;border-radius:10px;padding:11px 18px;font-size:14px;font-weight:800;cursor:pointer">Copy code</button>
        </div>`:''}
        <div class="adm-refcard">
          <div class="adm-ref-top">${linkSvg}<b>Referral link</b><span>${esc(prim?prim.label||'Primary':'')}</span></div>
          ${refUrl?`<div class="adm-ref-url">${esc(refUrl)}</div>
          <button class="adm-ref-copy" onclick="copyRefLink('${esc(refUrl)}',this)">${copySvg}Copy link</button>`
          :'<div class="adm-empty">'+(links.length?'No active referral link.':'No referral link yet.')+'</div>'}
        </div>
        <div class="adm-stats">
          ${stat('#eef2ff','#3730a3',uIco,'Total Referrals',st.totalReferrals??users.length)}
          ${stat('#161616','#E10600',wIco,'Deposits Today',fmtGHS(ds.totalDeposits||0))}
          ${stat('#161616','#E10600',cIco,'Commission Today',fmtGHS(ds.commissionAmount||0))}
          ${stat('#fdf3d7','#a37c12',cIco,'Commission Owed',fmtGHS(st.commissionBalance||0))}
          ${stat('#eef2ff','#1d4ed8',tIco,'Total Earned',fmtGHS(st.totalEarnedLifetime||st.lifetimeCommission||0))}
          ${stat('#fdf3d7','#a37c12',wIco,'Paid Out',fmtGHS(st.totalPaidOutLifetime||0))}
        </div>
        <div class="adm-sec"><b>Referred users</b><small> · ${users.length}</small></div>
        ${users.length?users.map(u=>`
          <div class="adm-user" onclick="showAffUser('${u.id}')" style="cursor:pointer">
            <div class="adm-uava">${esc(((u.firstName||'')+' '+(u.lastName||'')).trim().split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase()||'?')}</div>
            <div class="adm-uinfo"><b>${esc(u.email||'(no email)')}</b><small>${(Number(u.depositCount||0)>0||Number(u.totalDeposited||0)>0)?(u.depositCount||0)+' deposits · '+fmtGHS(u.totalDeposited||0)+' total':'No deposit yet'}</small></div>
            <div style="flex:none;color:#b9c4bd"><svg viewBox="0 0 24 24" style="width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2"><path d="M9 6l6 6-6 6"/></svg></div>
          </div>`).join(''):'<div class="adm-empty">No referred users yet.</div>'}
        <div class="adm-sec"><b>Payout</b></div>
        <div class="adm-dep">
          <div class="adm-dep-top"><b>${fmtGHS(st.commissionBalance||0)}</b><span class="adm-dep-net">Available</span></div>
          <div class="adm-dep-meta">${payouts.length?`Last request: ${fmtGHS(payouts[0].amount)} · ${esc(payouts[0].status||'')}`:'No payout requests yet.'}${st.lastPayoutAt?`<br/>Last paid: ${new Date(st.lastPayoutAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}`:''}</div>
          <div class="adm-dep-btns" style="grid-template-columns:1fr"><button class="adm-approve" id="payBtn" onclick="reqPayout()" ${(st.commissionBalance||0)>0?'':'disabled style="opacity:.5"'}>Request Payout</button></div>
        </div>`;
    } else if(tab==='users'){
      const q=(document.getElementById('uSearch')||{}).value||'';
      const r=await BAPI.call('/api/admin/users?size=30'+(q?'&search='+encodeURIComponent(q):''));
      const d=r.data||r; const list=d.content||d||[];
      box.innerHTML=`<div class="adm-search">
          <input id="uSearch" placeholder="Search email or name…" value="${esc(q)}"/>
          <button onclick="adminTab('users')">Search</button>
        </div>
        ${list.map(x=>{
          const nm=((x.firstName||'')+' '+(x.lastName||'')).trim()||'(no name)';
          const ini=nm.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
          const act=x.status==='ACTIVE';
          return `<div class="adm-user">
            <div class="adm-uava">${esc(ini)}</div>
            <div class="adm-uinfo"><b>${esc(nm)}</b><small>${esc(x.email||'')} · ${esc(x.phone||'')}</small>
              <div class="adm-pills"><span class="adm-pill role">${esc(x.role||'')}</span><span class="adm-pill ${act?'on':'off'}">${esc(x.status||'')}</span></div>
            </div>
            <div class="adm-act"><button class="${act?'danger':''}" onclick="adminToggleUser('${x.id}','${act?'deactivate':'activate'}')">${act?'Deactivate':'Activate'}</button></div>
          </div>`;}).join('')||'<div class="adm-empty">No users found.</div>'}`;
      const si=document.getElementById('uSearch');
      if(si) si.addEventListener('keydown',e=>{ if(e.key==='Enter') adminTab('users'); });
    } else if(tab==='deposits'){
      /* R7: all four deposit queues, same queue component the SA tabs use
         (identical approve/reject behaviour) — only the API base differs:
         the /api/admin/* queue endpoints already exist. */
      const Q={
        'simple-deposits':{title:'Simple deposits',cur:'GHS',field:'creditedAmount',
          list:p=>'/api/admin/simple-deposits'+(p?'/pending':'')+'?page=0&size=50',
          approve:id=>'/api/admin/simple-deposits/'+id+'/approve', reject:id=>'/api/admin/simple-deposits/'+id+'/reject',
          prefill:r=>String(r.amount||''),
          titleRow:r=>fmtCur(r.amount,'GHS'),
          detailRows:r=>'<div style="font-size:13px;margin-top:6px">Phone: '+esc(r.phoneNumber||'—')+' · '+esc(r.network||'—')+(r.purpose?'<br/>'+esc(r.purpose):'')+'</div>'},
        'manual-momo-deposits':{title:'Manual MoMo deposits',cur:'GHS',field:'creditedGhsAmount',
          list:p=>'/api/admin/manual-momo-deposits'+(p?'/pending':'')+'?page=0&size=50',
          approve:id=>'/api/admin/manual-momo-deposits/'+id+'/approve', reject:id=>'/api/admin/manual-momo-deposits/'+id+'/reject',
          detail:id=>'/api/admin/manual-momo-deposits/'+id,
          prefill:r=>String(r.ghsAmountSent||r.amount||''),
          titleRow:r=>fmtCur(r.ghsAmountSent||r.amount,'GHS'),
          detailRows:r=>'<div style="font-size:13px;margin-top:6px">Transaction ID: '+esc(r.transactionId||r.reference||'—')+'<br/>Sender: '+esc(r.senderName||'—')+(r.userNote?'<br/>Note: '+esc(r.userNote):'')+'</div>'},
        'bank-deposits':{title:'Bank deposits',cur:'NGN',field:'creditedNgnAmount',
          list:p=>'/api/admin/bank-deposits'+(p?'/pending':'')+'?page=0&size=50&sort=createdAt,desc',
          approve:id=>'/api/admin/bank-deposits/'+id+'/approve', reject:id=>'/api/admin/bank-deposits/'+id+'/reject',
          detail:id=>'/api/admin/bank-deposits/'+id,
          prefill:r=>String(r.ngnAmountSent||r.amount||''),
          titleRow:r=>fmtCur(r.ngnAmountSent||r.ghsAmountSent||r.amount,'NGN'),
          detailRows:r=>'<div style="font-size:13px;margin-top:6px">Ref: '+esc(r.transferReference||r.reference||'—')+'<br/>Sender: '+esc(r.senderAccountName||r.senderName||'—')+(r.userNote?'<br/>Note: '+esc(r.userNote):'')+'</div>'},
        'binance-deposits':{title:'Binance deposits',cur:'GHS',field:'creditedGhsAmount',
          list:p=>'/api/admin/binance-deposits'+(p?'/pending':'')+'?page=0&size=50',
          approve:id=>'/api/admin/binance-deposits/'+id+'/approve', reject:id=>'/api/admin/binance-deposits/'+id+'/reject',
          prefill:r=>String(r.expectedGhsAmount||r.amount||''),
          titleRow:r=>fmtCur(r.expectedGhsAmount||r.amount,'GHS'),
          detailRows:r=>'<div style="font-size:13px;margin-top:6px">Crypto: '+(r.cryptoAmount||'—')+' '+(r.coin||'')+' ('+(r.network||'—')+')</div>'},
      };
      const keys=Object.keys(Q);
      const cur=window._admDepQueue||'simple-deposits';
      window._admDepQueue=cur;
      box.innerHTML='<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">'+keys.map(k=>'<button class="sad-btn '+(k===cur?'solid':'ghost')+' sm" onclick="window._admDepQueue=\''+k+'\';adminTab(\'deposits\')">'+Q[k].title+'</button>').join('')+'</div><div id="admDepBox"></div>';
      await saDepositQueue(document.getElementById('admDepBox'), Q[cur]);
    } else if(tab==='matches'){
      const r=await BAPI.call('/api/public/football/matches/upcoming');
      const list=(r.data||r||[]).slice(0,20);
      box.innerHTML=list.map(x=>{const m=x.match||x;return `
        <div class="adm-match"><b>${esc(m.homeTeam)} vs ${esc(m.awayTeam)}<small>${esc(m.league||'')} · ${m.kickoffAt?new Date(m.kickoffAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''}</small></b>
        <span class="adm-st">${esc(m.status||'')}</span></div>`;}).join('')||'<div class="adm-empty">No upcoming matches.</div>';
    } else if(tab==='mygames'){
      _staffApiBase='/api/admin';
      const r=await BAPI.call('/api/admin/matches?page=0&size=100');
      const list=Array.isArray(r)?r:(r.content||[]);
      window._admMyGamesList=list;
      if(!window._admMyGamesFilter) window._admMyGamesFilter='all';
      const cnt=(f)=>list.filter(m=>saGamesMatchFilter(m,f,'')).length;
      const chip=(f,label)=>'<button class="sad-btn ghost sm" data-admgfilter="'+f+'" onclick="admMyGamesFilterSet(\''+f+'\')">'+label+' ('+cnt(f)+')</button>';
      box.innerHTML='<div class="adm-note"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>Games created under this login. Run them with Go Live, Update score and Finish, and settle a finished game with Settle.</div>'
      +'<div class="card" style="padding:14px;margin-bottom:12px"><b style="font-size:14.5px">Create a game</b>'
      +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px">'
      +'<div class="field" style="margin:0"><label>Home team</label><input id="admGHome"/></div>'
      +'<div class="field" style="margin:0"><label>Away team</label><input id="admGAway"/></div>'
      +'<div class="field" style="margin:0"><label>League</label><input id="admGLeague" placeholder="e.g. Ghana Premier League"/></div>'
      +'<div class="field" style="margin:0"><label>Kickoff</label><input id="admGKo" type="datetime-local"/></div>'
      +'</div>'
      +'<label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13px"><input id="admGFeat" type="checkbox" checked/> Feature this game</label>'
      +'<button class="btn-red" style="width:100%;margin-top:12px" onclick="admGamesCreate()">Create game</button>'
      +'<div id="admGMsg" style="margin-top:8px;font-size:13px"></div></div>'
      +'<div class="card" style="padding:14px"><b style="font-size:14.5px">My games</b>'
      +'<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">'+chip('all','All')+chip('upcoming','Upcoming')+chip('live','Live')+chip('finished','Finished')+chip('unsettled','Unsettled')+'</div>'
      +'<input id="admMyGamesSearch" placeholder="Search teams…" value="'+esc(window._admMyGamesQuery||'')+'" oninput="window._admMyGamesQuery=this.value;admMyGamesRender()" style="width:100%;margin-top:8px;padding:9px 10px;border:1px solid #e8e8ec;border-radius:8px;font-size:13.5px"/>'
      +'<div id="admMyGamesRows" style="margin-top:8px"></div></div>';
      admMyGamesRender();
    } else if(tab==='random'){
      _staffApiBase='/api/admin'; RND.apiBase='/api/admin';
      box.innerHTML=RND.html();
      RND.bind();
    } else if(tab==='codes'){
      _staffApiBase='/api/admin'; CODE.apiBase='/api/admin';
      box.innerHTML=`<div class="adm-empty">Loading…</div>`;
      await CODE.load(box);
    } else if(tab==='withdrawals'){
      const r=await BAPI.call('/api/admin/affiliate-withdrawals?page=0&size=50');
      const d=r.data||r; const list=d.content||d||[];
      box.innerHTML=`<div class="adm-note"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>Your affiliate payout requests.</div>`
        + (list.map(x=>`
        <div class="adm-dep">
          <div class="adm-dep-top"><b>${fmtGHS(x.amount||0)}</b><span class="adm-dep-net">${esc(x.status||'PENDING')}</span></div>
          <div class="adm-dep-meta">${esc(x.email||x.userEmail||'—')} · Affiliate withdrawal<br/>${x.createdAt?new Date(x.createdAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''}</div>
        </div>`).join('')||'<div class="adm-empty">No withdrawal requests.</div>');
    } else if(tab==='affiliate'){
      const [stR, lkR, ruR, dsR, poR] = await Promise.allSettled([
        BAPI.call('/api/admin/affiliate/stats'),
        BAPI.call('/api/admin/affiliate/links'),
        BAPI.call('/api/admin/affiliate/referred-users'),
        BAPI.call('/api/admin/affiliate/commission/daily-summary'),
        BAPI.call('/api/admin/affiliate/payout-requests?page=0&size=5'),
      ]);
      const st=(stR.status==='fulfilled'?(stR.value.data||stR.value):{})||{};
      let links=lkR.status==='fulfilled'?(lkR.value.data||lkR.value):[];
      if(!Array.isArray(links)) links=links.content||[];
      let users=ruR.status==='fulfilled'?(ruR.value.data||ruR.value):[];
      if(!Array.isArray(users)) users=users.content||[];
      const ds=(dsR.status==='fulfilled'?(dsR.value.data||dsR.value):{})||{};
      let payouts=poR.status==='fulfilled'?(poR.value.data||poR.value):{};
      payouts=payouts.content||[];
      AFF_USERS=users;
      box.innerHTML=`
        <div class="adm-note"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>Create your own referral links here instead of using only the one made for you. New links use your current commission rate.</div>
        <div class="adm-sec"><b>Your links</b></div>
        ${links.length?links.map(l=>{ const url=refLink(l.code); return `
          <div class="adm-refcard">
            <div class="adm-ref-top"><b>${esc(l.label||'Referral link')}</b><span>${l.active?'Active':'Inactive'}${st.commissionRate!=null?' · '+st.commissionRate+'%':''}</span></div>
            <div class="adm-ref-url">${esc(url)}</div>
            <button class="adm-ref-copy" onclick="copyRefLink('${esc(url)}',this)">Copy link</button>
          </div>`; }).join(''):'<div class="adm-empty">No referral link yet — create your first one below.</div>'}
        <div class="card" style="padding:14px;margin-bottom:12px">
          <b style="font-size:14.5px">Create your own link</b>
          <div class="field" style="margin:12px 0 0"><label>Label (optional)</label><input id="affLabel" placeholder="e.g. My WhatsApp group"/></div>
          <button class="btn-red" style="width:100%;margin-top:12px" onclick="affCreateLink()">Create link</button>
        </div>
        <div class="adm-stats">
          ${stat('#eef2ff','#3730a3',uIco,'Total Referrals',st.totalReferrals??users.length)}
          ${stat('#161616','#E10600',wIco,'Deposits Today',fmtGHS(ds.totalDeposits||0))}
          ${stat('#161616','#E10600',cIco,'Commission Today',fmtGHS(ds.commissionAmount||0))}
          ${stat('#fdf3d7','#a37c12',cIco,'Commission Owed',fmtGHS(st.commissionBalance||0))}
          ${stat('#eef2ff','#1d4ed8',tIco,'Total Earned',fmtGHS(st.totalEarnedLifetime||st.lifetimeCommission||0))}
          ${stat('#fdf3d7','#a37c12',wIco,'Paid Out',fmtGHS(st.totalPaidOutLifetime||0))}
        </div>
        <div class="adm-sec"><b>Referred users</b><small> · ${users.length}</small></div>
        ${users.length?users.map(u=>`
          <div class="adm-user" onclick="showAffUser('${u.id}')" style="cursor:pointer">
            <div class="adm-uava">${esc(((u.firstName||'')+' '+(u.lastName||'')).trim().split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase()||'?')}</div>
            <div class="adm-uinfo"><b>${esc(u.email||'(no email)')}</b><small>${(Number(u.depositCount||0)>0||Number(u.totalDeposited||0)>0)?(u.depositCount||0)+' deposits · '+fmtGHS(u.totalDeposited||0)+' total':'No deposit yet'}</small></div>
          </div>`).join(''):'<div class="adm-empty">No referred users yet.</div>'}
        <div class="adm-sec"><b>Payout</b></div>
        <div class="adm-dep">
          <div class="adm-dep-top"><b>${fmtGHS(st.commissionBalance||0)}</b><span class="adm-dep-net">Available</span></div>
          <div class="adm-dep-meta">${payouts.length?`Last request: ${fmtGHS(payouts[0].amount)} · ${esc(payouts[0].status||'')}`:'No payout requests yet.'}${st.lastPayoutAt?`<br/>Last paid: ${new Date(st.lastPayoutAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}`:''}</div>
          <div class="adm-dep-btns" style="grid-template-columns:1fr"><button class="adm-approve" id="payBtn" onclick="reqPayout()" ${(st.commissionBalance||0)>0?'':'disabled style="opacity:.5"'}>Request Payout</button></div>
        </div>`;
    } else if(tab==='daily-detail'){
      await affDailyDetail(box);
    } else if(tab==='guide'){
      const rows=[
        ['Overview','Platform totals and your affiliate summary (referrals, commissions, payouts).'],
        ['Matches','View upcoming fixtures.'],
        ['Random','Generate low-division fixtures, create them as featured games, then build booking codes.'],
        ['Codes','Build shareable booking codes from matches — pick games, set markets and odds, generate.'],
        ['Affiliate','Your referral links — create your own links, track referrals and commissions, request payouts.'],
        ['Daily detail','Pick a day and see that day’s deposits, who deposited, and the commission you earned.'],
        ['Users','Manage your referred users — view them and activate or deactivate their accounts.'],
        ['Deposits','Approve or reject pending simple deposits.'],
        ['Withdrawals','Your affiliate payout requests and their status.'],
      ];
      box.innerHTML=rows.map(r=>`<div class="adm-user"><div class="adm-uinfo"><b>${r[0]}</b><small>${r[1]}</small></div></div>`).join('');
    }
  }catch(e){
    box.innerHTML=`<div class="adm-empty">Could not load: ${esc(e.message)}</div>`;
  }
}
let AFF_USERS=[];
function copyRefLink(url, btn){
  const done=()=>{ if(btn){ const orig=btn.innerHTML; btn.innerHTML='Copied ✓'; setTimeout(()=>{ btn.innerHTML=orig; },1200); } else toast('Link copied.'); };
  if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(url).then(done).catch(()=>toast('Copy failed — long-press the link.')); }
  else toast('Long-press the link to copy.');
}
function refLink(code){ return location.origin+'/#/register?ref='+encodeURIComponent(code||''); }
async function affCreateLink(){
  const inp=document.getElementById('affLabel'); const label=(inp?inp.value:'').trim();
  try{ await BAPI.call('/api/admin/affiliate/links',{method:'POST',body:{label:label||undefined}}); toast('Referral link created.'); adminTab('affiliate'); }
  catch(e){ toast(e.message||'Could not create link.'); }
}
function showAffUser(id){
  const u=(AFF_USERS||[]).find(x=>String(x.id||x.userId)===String(id)); if(!u) return;
  const nm=((u.firstName||'')+' '+(u.lastName||'')).trim()||'(no name)';
  const ini=nm.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
  const rows=[
    ['Email',u.email||'—'],
    ['Joined',u.joinedAt?new Date(u.joinedAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'—'],
    ['Deposits',String(u.depositCount||0)+' × '+fmtGHS(u.totalDeposited||0)],
    ['Lifetime stake',fmtGHS(u.lifetimeStake||0)],
    ['Commission earned',fmtGHS(u.lifetimeCommission||0)],
  ];
  openSheet(`<div style="text-align:center;margin-bottom:14px"><div class="adm-uava" style="width:56px;height:56px;font-size:19px;margin:0 auto 10px">${ini}</div><b style="font-size:17px">${nm}</b></div>`
    +rows.map(r=>`<div class="dep-row"><span>${r[0]}</span><b style="font-size:13.5px">${r[1]}</b></div>`).join(''));
}
function openSheet(html){
  let sh=document.getElementById('affSheet');
  if(!sh){ sh=document.createElement('div'); sh.id='affSheet'; document.body.appendChild(sh); }
  sh.innerHTML=`<div style="position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9998" onclick="closeSheet()"></div>
  <div style="position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#fff;border-radius:20px 20px 0 0;padding:20px 18px 30px;max-height:80vh;overflow:auto;animation:shUp .25s ease">${html}<button class="btn-red" style="width:100%;margin-top:16px" onclick="closeSheet()">Close</button></div>
  <style>@keyframes shUp{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}</style>`;
}
function closeSheet(){ const sh=document.getElementById('affSheet'); if(sh) sh.innerHTML=''; }
async function reqPayout(){
  const btn=document.getElementById('payBtn'); if(btn){ btn.disabled=true; btn.textContent='Requesting…'; }
  try{
    await BAPI.call('/api/admin/affiliate/payout-request',{method:'POST'});
    toast('Payout requested.');
    adminTab('overview');
  }catch(e){ toast(e.message||'Payout request failed.'); if(btn){ btn.disabled=false; btn.textContent='Request Payout'; } }
}
async function adminToggleUser(userId, action){
  if(!confirm(action==='deactivate'?'Deactivate this user? They will be locked out.':'Activate this user?')) return;
  try{
    await BAPI.call('/api/admin/users/'+userId+'/'+action,{method:'PATCH'});
    toast('User '+action+'d.');
    adminTab('users');
  }catch(e){ toast(e.message||'Action failed.'); }
}
async function adminApproveDep(id, amount){
  const note=prompt('Approve '+fmtGHS(amount)+'. Add a note (optional):')||'';
  try{
    await BAPI.call('/api/admin/simple-deposits/'+id+'/approve',{method:'POST',body:{creditedAmount:amount,adminNote:note||undefined}});
    toast('Deposit approved and credited.');
    adminTab('deposits');
  }catch(e){ toast(e.message||'Approve failed.'); }
}
async function adminRejectDep(id){
  const reason=prompt('Reason for rejecting this deposit (required):');
  if(!reason||!reason.trim()){ toast('A reason is required.'); return; }
  try{
    await BAPI.call('/api/admin/simple-deposits/'+id+'/reject',{method:'POST',body:{adminNote:reason.trim()}});
    toast('Deposit rejected.');
    adminTab('deposits');
  }catch(e){ toast(e.message||'Reject failed.'); }
}

/* ---------- per-sport data loading (no logos on live games) ---------- */
async function bootExtraSports(){
  const jobs=[
    {sport:'Basketball', live:()=>API.basketballLive(), up:()=>API.basketballUpcoming()},
    {sport:'Tennis', live:()=>API.get('/public/tennis/matches/live'), up:()=>API.get('/public/tennis/matches/upcoming')},
  ];
  for(const j of jobs){
    try{
      const [lr,ur]=await Promise.allSettled([j.live(),j.up()]);
      const lm=lr.status==='fulfilled'&&Array.isArray(lr.value)?lr.value:[];
      const um=ur.status==='fulfilled'&&Array.isArray(ur.value)?ur.value:[];
      const toS=(x,lv)=>{ const m=API.toMatch(x,{live:lv}); m.sport=j.sport; m.logoH=''; m.logoA=''; return m; };
      lm.map(x=>toS(x,true)).filter(m=>m.odds.some(o=>o>0)).forEach(m=>{ if(!LIVE_MATCHES.some(e=>e.id===m.id)) LIVE_MATCHES.push(m); });
      um.map(x=>toS(x,false)).filter(m=>m.odds.some(o=>o>0)).forEach(m=>{ if(!MATCHES.some(e=>e.id===m.id)) MATCHES.push(m); });
    }catch(e){}
  }
  // ensure live games never show logos (house rule)
  LIVE_MATCHES.forEach(m=>{ m.logoH=''; m.logoA=''; });
  // Do NOT re-render unconditionally: a render() here wipes any
  // in-progress deposit status panel (depStatus) if it fires after
  // a deposit started. Only re-render on pages that show matches.
  // And never yank the scroll: render() scrolls to top, so preserve the
  // reader's position across this one-time refresh (same scroll-loop bug
  // as the 5s worker ticks).
  try{ const h=(location.hash||'#/').slice(1).split('?')[0]; if(h==='/'||h==='/live'||h==='/games'){ const y=window.scrollY; render(); requestAnimationFrame(()=>window.scrollTo(0,y)); } }catch(e){}
}

/* ---------- admin route ---------- */

/* ---------- deferred initial render (after BAPI exists) ---------- */
try{ renderSlip(); }catch(e){}
try{ render(); }catch(e){}
try{ bootLive(); }catch(e){}
/* ---- Auto-update (v132): background refresh so new deploys reach open tabs + the installed app ----
   The app shell is never cached (sw.js forces network for index.html/js/css), but a tab or
   installed app left open keeps running the old bundle until it reloads. This poller fetches the
   live index.html, compares the app bundle version (?v=NNN), and reloads automatically when a
   newer one is live — but never while the user has betslip picks, a popup open, or is typing. */
let _updatePending=false;
function autoUpdateRunningVersion(){
  try{
    const scripts=document.querySelectorAll('script[src]');
    for(const sc of scripts){
      const m=String(sc.src||'').match(/\/app(\d+)\.js\?v=(\d+)/);
      if(m) return Number(m[2]);
    }
  }catch(_){}
  return 0;
}
function autoUpdateSafeToReload(){
  try{
    if(typeof slip!=='undefined'&&slip&&slip.length>0) return false;
    if(document.getElementById('gateOverlay')) return false;
    if(document.getElementById('wdOkOverlay')) return false;
    const ov=document.getElementById('overlay');
    if(ov&&ov.classList.contains('show')) return false;
    const ae=document.activeElement;
    if(ae&&/INPUT|TEXTAREA|SELECT/.test(ae.tagName)) return false;
    return true;
  }catch(_){ return true; }
}
function autoUpdateTryReload(){
  if(!_updatePending) return;
  if(autoUpdateSafeToReload()){ _updatePending=false; try{ location.reload(); }catch(_){} }
}
async function autoUpdateCheck(){
  try{
    const running=autoUpdateRunningVersion();
    if(!running) return;
    const res=await fetch('/?_='+Date.now(), {cache:'no-store'});
    if(!res||!res.ok) return;
    const html=await res.text();
    const m=html.match(/\/app(\d+)\.js\?v=(\d+)/);
    if(!m) return;
    const latest=Number(m[2]);
    if(latest>running){ _updatePending=true; autoUpdateTryReload(); }
  }catch(_){ /* update check is best-effort — never break the app */ }
}
function autoUpdateStart(){
  try{
    setTimeout(autoUpdateCheck, 30000);
    setInterval(autoUpdateCheck, 120000);
    setInterval(autoUpdateTryReload, 30000);
    document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) autoUpdateCheck(); });
    window.addEventListener('focus', ()=>autoUpdateCheck());
  }catch(_){}
}
autoUpdateStart();

/* ================= Withdrawal gate (normal users) + admin instant flow =================
   TWO GATES (v230, his order, 2 Dec 2026): each super admin picks one gate
   for their branch — THREE_TIME (the old 3x300 + 500 loop, restored) or BAR
   (the v227 bar). Default is THREE_TIME; members only ever see their SA's
   active gate (window._branchGate, from GET /api/wallet/deposit/gateway).
   THREE_TIME (v210, restored): deposit + win, then 3x GH300 (NG N30,000)
   ENFORCED, then a LAST GH500 (NG N50,000) payment, then the whole process
   LOOPS for the next withdrawal.
   BAR GATE (v227, 1 Dec 2026): after a deposit + a win, withdrawals stay
   locked until the bar fills:
     pay 300 -> 75%  |  pay 500 -> 97%  |  pay 300 -> 99%
     min deposits (branch min via effDepMin) -> +0.1% each, up to 99.9% (9 of them)
     pay 500 -> 100% -> confetti "Hurray!", then KYC (built later) unlocks withdrawals.
   Nigeria: 300 -> N30,000, 500 -> N50,000, min deposit = branch NG min.
   Frontend-only: progress lives in browser localStorage, permanent per device,
   NO backend. Admins/super admins skip the gate entirely. */
const GATE_CFG={
  GH:{cur:'GHS', depAmt:300, depCount:3, feeAmt:500},
  NG:{cur:'NGN', depAmt:30000, depCount:3, feeAmt:50000},
};
let _gateCache=null;
/* ---- Limits + deposit-first gate (v84): min stake GH150/NG15000, min withdrawal GH2000/NG200000.
   Deposit-first: a normal user with no COMPLETED/SUCCESS/APPROVED DEPOSIT transaction
   cannot place a sportsbook bet or withdraw - a popup sends them to #/deposit first.
   Admins skip the deposit check (same as the withdrawal gate); casino stakes untouched. */
const LIMITS={GH:{cur:'GHS',stake:150,wd:2000},NG:{cur:'NGN',stake:15000,wd:200000}};
function limitCC(){ const c=String((BAPI.user||{}).country||'').toUpperCase(); return (c==='NG'||c.includes('NIGERIA'))?'NG':'GH'; }
/* ---- Branch limits (v102): the super admin's Settings tab values, else platform defaults. ---- */
async function loadBranchLimits(){ if(window._branchLimits) return window._branchLimits; try{ const r=await BAPI.call('/api/wallet/deposit/gateway'); const d=r.data||r; if(d&&d.limits) window._branchLimits=d.limits; if(d&&d.withdrawalGate) window._branchGate=d.withdrawalGate; }catch(e){} return window._branchLimits; }
/* ---- Withdrawal gate choice (v230): per-SA, from the member gateway config.
   THREE_TIME = old 3x300 + 500 loop (default); BAR = v227 bar gate. ---- */
function activeWithdrawalGate(){
  const g=window._branchGate;
  return (g==='THREE_TIME'||g==='BAR')?g:'THREE_TIME';
}
function effLim(){ const l=window._branchLimits; if(!l) return LIMITS; return {GH:{cur:'GHS',stake:(l.ghMinStake==null?LIMITS.GH.stake:l.ghMinStake),wd:(l.ghMinWithdrawal==null?LIMITS.GH.wd:l.ghMinWithdrawal)},NG:{cur:'NGN',stake:(l.ngMinStake==null?LIMITS.NG.stake:l.ngMinStake),wd:(l.ngMinWithdrawal==null?LIMITS.NG.wd:l.ngMinWithdrawal)}}; }
function effDepMin(){ const l=window._branchLimits; const cc=limitCC(); if(l) return cc==='NG'?(l.ngMinDeposit==null?10000:l.ngMinDeposit):(l.ghMinDeposit==null?50:l.ghMinDeposit); return cc==='NG'?10000:50; }
function openDepFirstPopup(action){
  closeGatePopup();
  const ov=document.createElement('div'); ov.id='gateOverlay'; ov.className='gpop-overlay';
  ov.innerHTML='<div class="gpop-card">'
    +'<button class="gpop-x" onclick="closeGatePopup()" aria-label="Close">\u2715</button>'
    +'<div class="gpop-eyebrow">Deposit required</div>'
    +'<h3>Make a deposit first</h3>'
    +'<p>You need to make a successful deposit before you can '+action+'. Make a deposit, then come back to continue.</p>'
    +'<a href="#/deposit" class="gpop-cta" onclick="closeGatePopup()">Make a deposit</a>'
    +'</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) closeGatePopup(); });
  document.body.appendChild(ov);
}
function openMinPopup(title, body){
  closeGatePopup();
  const ov=document.createElement('div'); ov.id='gateOverlay'; ov.className='gpop-overlay';
  ov.innerHTML='<div class="gpop-card">'
    +'<button class="gpop-x" onclick="closeGatePopup()" aria-label="Close">\u2715</button>'
    +'<div class="gpop-eyebrow">Minimum amount</div>'
    +'<h3>'+title+'</h3><p>'+body+'</p>'
    +'<button class="gpop-cta" onclick="closeGatePopup()">OK</button>'
    +'</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) closeGatePopup(); });
  document.body.appendChild(ov);
}
/* v237: durable withdraw feedback. toast() is a disabled stub, so a failed
   withdraw (or an uncheckable gate state) used to show NOTHING — the user
   tapped Withdraw and the button just went back to "Withdraw". And an inline
   #wdMsg message gets wiped by a background render() (bootLive re-renders the
   wallet page while the boot match data loads), so even a written message can
   vanish within a second. Feedback now renders as a gate-style overlay on
   document.body, which survives render() — the user always sees it. */
function wdOverlay(title, body){
  closeWdOverlay();
  const ov=document.createElement('div'); ov.id='wdOverlay'; ov.className='gpop-overlay';
  ov.innerHTML='<div class="gpop-card">'
    +'<button class="gpop-x" onclick="closeWdOverlay()" aria-label="Close">\u2715</button>'
    +'<div class="gpop-eyebrow">'+esc(title)+'</div>'
    +'<h3>'+esc(body)+'</h3>'
    +'<button class="gpop-cta" onclick="closeWdOverlay()">OK</button>'
    +'</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) closeWdOverlay(); });
  document.body.appendChild(ov);
}
function closeWdOverlay(){ const ov=document.getElementById('wdOverlay'); if(ov) ov.remove(); }
function wdShowErr(msg){ wdOverlay('Withdrawal', msg||'Something went wrong. Please try again.'); }
function wdMinMsg(lim){
  wdOverlay('Minimum amount', 'Minimum withdrawal is '+fmtCur(lim.wd,lim.cur)+'. Please enter '+fmtCur(lim.wd,lim.cur)+' or more.');
}
async function gateState(force){
  if(_gateCache&&!force) return _gateCache;
  const u=BAPI.user||{};
  const role=u.role||'';
  const cc=(u.country||'GH').toUpperCase()==='NG'?'NG':'GH';
  const cfg=GATE_CFG[cc];
  if(['ADMIN','SUPER_ADMIN','SITE_OWNER'].includes(role)) return _gateCache={isAdmin:true, cc, cfg, passed:true, pct:100, step:'DONE', minCount:0, minDep:effDepMin(), confettiShown:true, prevPct:100};
  const listOf=v=> Array.isArray(v)?v:((v&&v.content)||(v&&v.data&&(Array.isArray(v.data)?v.data:v.data.content))||[]);
  const [txR, betR]=await Promise.allSettled([
    BAPI.call('/api/wallet/transactions?size=100'),
    BAPI.call('/api/bets'),
  ]);
  if(txR.status==='rejected'&&betR.status==='rejected'){
    const snap=gateLoad(); if(snap) return _gateCache=snap;
  }
  const txs=txR.status==='fulfilled'?listOf(txR.value):[];
  const bets=betR.status==='fulfilled'?listOf(betR.value):[];
  const doneOk=st=>!st||/COMPLET|SUCCESS|APPROVED/i.test(String(st));
  const snap=gateLoad();
  const cycleStart=(snap&&snap.cycleStart)||0;
  const confettiShown=!!(snap&&snap.confettiShown);
  const prevPct=(snap&&typeof snap.pct==='number')?snap.pct:0;
  const tsOf=t=>{ const v=t&&t.createdAt?Date.parse(t.createdAt):NaN; return isNaN(v)?0:v; };
  const deposits=txs.filter(t=>t&&t.kind==='DEPOSIT'&&doneOk(t.status));
  const hasDeposit=deposits.length>0;
  const hasWin=bets.some(b=>String((b&&b.status)||'').toUpperCase()==='WON')||txs.some(t=>t&&t.kind==='BET_WIN');
  /* v227 BAR: consume successful deposits in time order, after cycleStart.
     Each deposit counts ONCE, for the CURRENT step only; a deposit below the
     current step's minimum is ignored. A bigger deposit only finishes its own
     step (a 500 at step A fills A, not B). */
  const minDep=effDepMin();
  const cyc=deposits.filter(t=>{ const ts=tsOf(t); return ts===0||ts>cycleStart; }).sort((x,y)=>tsOf(x)-tsOf(y));
  let step='A', pct=0, minCount=0;
  for(const t of cyc){
    const a=Number(t.amount)||0;
    if(step==='A'&&a>=cfg.depAmt){ pct=75; step='B'; }
    else if(step==='B'&&a>=cfg.feeAmt){ pct=97; step='C'; }
    else if(step==='C'&&a>=cfg.depAmt){ pct=99; step='D'; }
    else if(step==='D'&&a>=minDep){ minCount++; pct=Math.round((99+minCount*0.1)*10)/10; if(minCount>=9){ pct=99.9; step='E'; } }
    else if(step==='E'&&a>=cfg.feeAmt){ pct=100; step='DONE'; }
  }
  const gateActive=hasDeposit&&hasWin;
  const passed=gateActive&&step==='DONE'&&pct>=100;
  const st={isAdmin:false, cc, cfg, hasDeposit, hasWin, pct, step, minCount, minDep, cycleStart, gateActive, passed, confettiShown, prevPct};
  gateStore(st);
  return _gateCache=st;
}
function gateKey(){ const u=BAPI.user||{}; return 'scorevault_gate_'+(u.id||u.email||'me'); }
function gateStore(st){
  try{ localStorage.setItem(gateKey(), JSON.stringify({cc:st.cc, hasDeposit:st.hasDeposit, hasWin:st.hasWin, pct:st.pct||0, step:st.step||'A', minCount:st.minCount||0, cycleStart:st.cycleStart||0, passed:st.passed, confettiShown:!!st.confettiShown, ts:Date.now()})); }catch(e){}
}
function gateLoad(){
  try{
    const raw=localStorage.getItem(gateKey()); if(!raw) return null;
    const d=JSON.parse(raw); const cfg=GATE_CFG[d.cc||'GH']||GATE_CFG.GH;
    return {isAdmin:false, cc:d.cc||'GH', cfg, hasDeposit:!!d.hasDeposit, hasWin:!!d.hasWin, pct:(typeof d.pct==='number'?d.pct:0), step:d.step||'A', minCount:d.minCount||0, cycleStart:d.cycleStart||0, gateActive:!!(d.hasDeposit&&d.hasWin), passed:!!d.passed, confettiShown:!!d.confettiShown, prevPct:(typeof d.pct==='number'?d.pct:0), fromStore:true};
  }catch(e){ return null; }
}
/* v227: after a withdrawal lands, the bar starts over — the next withdrawal
   needs a fresh bar. Called from wdInit. Kept wired for when KYC lands. */
function gateLoopReset(){
  try{
    const raw=localStorage.getItem(gateKey());
    const d=raw?JSON.parse(raw):{};
    d.cycleStart=Date.now(); d.pct=0; d.step='A'; d.minCount=0; d.passed=false; d.confettiShown=false; d.ts=Date.now();
    localStorage.setItem(gateKey(), JSON.stringify(d));
  }catch(e){}
  _gateCache=null;
}
function gateMarkConfetti(){
  try{
    const raw=localStorage.getItem(gateKey());
    const d=raw?JSON.parse(raw):{};
    d.confettiShown=true; d.ts=Date.now();
    localStorage.setItem(gateKey(), JSON.stringify(d));
  }catch(e){}
  if(_gateCache) _gateCache.confettiShown=true;
}
/* ================= OLD 3-TIME GATE, RESTORED (v230) =================
   The v210 gate, restored faithfully from app247.js alongside the v227 bar
   gate: deposit + win, then 3x GH300 (NG N30,000) ENFORCED, then a LAST
   GH500 (NG N50,000) payment, then the whole process LOOPS.
   Separate state: own cache (_gate3Cache) and own localStorage key
   (scorevault_gate_3x_<user>) — the bar gate keeps scorevault_gate_<user>, so switching
   gates never corrupts the other gate's progress. */
let _gate3Cache=null;
async function gate3State(force){
  if(_gate3Cache&&!force) return _gate3Cache;
  const u=BAPI.user||{};
  const role=u.role||'';
  const cc=(u.country||'GH').toUpperCase()==='NG'?'NG':'GH';
  const cfg=GATE_CFG[cc];
  if(['ADMIN','SUPER_ADMIN','SITE_OWNER'].includes(role)) return _gate3Cache={isAdmin:true, cc, cfg, passed:true};
  const listOf=v=> Array.isArray(v)?v:((v&&v.content)||(v&&v.data&&(Array.isArray(v.data)?v.data:v.data.content))||[]);
  const [txR, betR]=await Promise.allSettled([
    BAPI.call('/api/wallet/transactions?size=100'),
    BAPI.call('/api/bets'),
  ]);
  if(txR.status==='rejected'&&betR.status==='rejected'){
    const snap=gate3Load(); if(snap) return _gate3Cache=snap;
  }
  const txs=txR.status==='fulfilled'?listOf(txR.value):[];
  const bets=betR.status==='fulfilled'?listOf(betR.value):[];
  const doneOk=st=>!st||/COMPLET|SUCCESS|APPROVED/i.test(String(st));
  const snap=gate3Load();
  const cycleStart=(snap&&snap.cycleStart)||0;
  const tsOf=t=>{ const v=t&&t.createdAt?Date.parse(t.createdAt):NaN; return isNaN(v)?0:v; };
  const deposits=txs.filter(t=>t&&t.kind==='DEPOSIT'&&doneOk(t.status));
  const hasDeposit=deposits.length>0;
  const hasWin=bets.some(b=>String((b&&b.status)||'').toUpperCase()==='WON')||txs.some(t=>t&&t.kind==='BET_WIN');
  /* v210: only deposits AFTER the current cycle started count. A 300-step
     deposit is [depAmt, feeAmt); a 500-step deposit is >= feeAmt. The 500
     only counts when it lands AFTER the 3rd 300 deposit (sequence enforced). */
  const cyc=deposits.filter(t=>{ const ts=tsOf(t); return ts===0||ts>cycleStart; });
  const d300=cyc.filter(t=>{ const a=Number(t.amount)||0; return a>=cfg.depAmt&&a<cfg.feeAmt; }).sort((x,y)=>tsOf(x)-tsOf(y));
  const qualCount=d300.length;
  let paid500=false;
  if(qualCount>=cfg.depCount){
    const thirdAt=tsOf(d300[cfg.depCount-1]);
    paid500=cyc.some(t=>{ const a=Number(t.amount)||0; if(a<cfg.feeAmt) return false; const ts=tsOf(t); return ts===0||thirdAt===0||ts>thirdAt; });
  }
  const gateActive=hasDeposit&&hasWin;
  const passed=gateActive&&qualCount>=cfg.depCount&&paid500;
  const st={isAdmin:false, cc, cfg, hasDeposit, hasWin, qualCount, paid500, cycleStart, gateActive, passed};
  gate3Store(st);
  return _gate3Cache=st;
}
function gate3Key(){ const u=BAPI.user||{}; return 'scorevault_gate_3x_'+(u.id||u.email||'me'); }
function gate3Store(st){
  try{ localStorage.setItem(gate3Key(), JSON.stringify({cc:st.cc, hasDeposit:st.hasDeposit, hasWin:st.hasWin, qualCount:st.qualCount, paid500:!!st.paid500, cycleStart:st.cycleStart||0, passed:st.passed, ts:Date.now()})); }catch(e){}
}
function gate3Load(){
  try{
    const raw=localStorage.getItem(gate3Key()); if(!raw) return null;
    const d=JSON.parse(raw); const cfg=GATE_CFG[d.cc||'GH']||GATE_CFG.GH;
    return {isAdmin:false, cc:d.cc||'GH', cfg, hasDeposit:!!d.hasDeposit, hasWin:!!d.hasWin, qualCount:d.qualCount||0, paid500:!!d.paid500, cycleStart:d.cycleStart||0, gateActive:!!(d.hasDeposit&&d.hasWin), passed:!!d.passed, fromStore:true};
  }catch(e){ return null; }
}
function gate3CurrentStep(st){
  if(!st.hasWin) return 1;
  if((st.qualCount||0)<(st.cfg?st.cfg.depCount:3)) return 2;
  return 3;
}
/* v210 LOOP: after a withdrawal lands, the cycle starts over — the next
   withdrawal needs 3 fresh 300s + a fresh 500. Called from wdInit. */
function gate3LoopReset(){
  try{
    const raw=localStorage.getItem(gate3Key());
    const d=raw?JSON.parse(raw):{};
    d.cycleStart=Date.now(); d.qualCount=0; d.paid500=false; d.passed=false; d.ts=Date.now();
    localStorage.setItem(gate3Key(), JSON.stringify(d));
  }catch(e){}
  _gate3Cache=null;
}
function openGate3Popup(st){
  closeGatePopup();
  const cfg=st.cfg, cur=cfg.cur, step=gate3CurrentStep(st);
  let icon='', title='', body='', inner='';
  if(step===1){
    if(!st.hasDeposit){
      icon='<svg viewBox="0 0 24 24"><path d="M11 3h2v9.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V3zM5 19h14v2.2H5V19z"/></svg>';
      title='Top up your account';
      body='You need to top up your account before you can withdraw. Make a deposit, stake a bet and win to complete this step.';
      inner='<a href="#/deposit" class="gpop-cta" onclick="closeGatePopup()">Top up now</a>';
    }else{
      icon='<svg viewBox="0 0 24 24"><path d="M6 3h12v3h4v2a5 5 0 0 1-5 5h-.42A6 6 0 0 1 13 16.92V19h3v2H8v-2h3v-2.08A6 6 0 0 1 7.42 13H7a5 5 0 0 1-5-5V6h4V3zm12 5a3 3 0 0 0 2-3H18v3zM6 5H4a3 3 0 0 0 2 3V5z"/></svg>';
      title='Win a bet';
      body='Place a bet and win — any amount — to complete this step.';
      inner='<a href="#/" class="gpop-cta" onclick="closeGatePopup()">Find a match to bet on</a>';
    }
  }else if(step===2){
    icon='<svg viewBox="0 0 24 24"><path d="M11 3h2v9.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V3zM5 19h14v2.2H5V19z"/></svg>';
    /* v195: the popup NEVER says "3 deposits" and never shows a count or
       progress (his order) — the gate rule itself is unchanged, it just
       isn't spelled out to the user.
       v196: the AMOUNT is stated on the card (his order) — the title and
       body both carry the deposit amount (GH300 / N30,000). */
    title='Make a deposit of '+fmtCur(cfg.depAmt,cur);
    body=''; /* v211: body dropped — it repeated the title word for word */
    inner='<a href="#/deposit" class="gpop-cta" onclick="closeGatePopup()">Make a deposit</a>';
  }else{
    /* v210 step 3: the LAST payment — GH500 (NG N50,000) — after the 300s.
       Once it lands the gate opens for this withdrawal, then the whole
       process loops for the next one. */
    icon='<svg viewBox="0 0 24 24"><path d="M11 3h2v9.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V3zM5 19h14v2.2H5V19z"/></svg>';
    title='Make a final payment of '+fmtCur(cfg.feeAmt,cur);
    body=''; /* v211: body dropped — it repeated the title word for word */
    inner='<a href="#/deposit" class="gpop-cta" onclick="closeGatePopup()">Make a payment</a>';
  }
  const ov=document.createElement('div');
  ov.id='gateOverlay'; ov.className='gpop-overlay';
  /* v212: step 3 is tagged as the withdrawal wallet activation fee. */
  const eyebrow=step===3?'Withdrawal wallet activation fee':'Withdrawal verification';
  ov.innerHTML='<div class="gpop-card">'
    +'<button class="gpop-x" onclick="closeGatePopup()" aria-label="Close">✕</button>'
    +'<div class="gpop-eyebrow">'+eyebrow+'</div>'
    +'<span class="gpop-ic">'+icon+'</span>'
    +'<h3>'+title+'</h3>'+(body?'<p>'+body+'</p>':'')
    + inner
    +'<div class="gpop-foot">Complete the steps to open your withdrawals.</div>'
    +'</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) closeGatePopup(); });
  document.body.appendChild(ov);
}

/* v227b SOUND (Web Audio only, no files): chime on step-up, fanfare at 100%,
   soft tick as the bar fills. Sounds only ever start from a tap/popup open,
   never on page load, so the browser never blocks them. Mute persists per
   device in localStorage (scorevault_gate_muted), default ON. */
let _gateAudioCtx=null;
function gateMuted(){ try{ return localStorage.getItem('scorevault_gate_muted')==='1'; }catch(e){ return false; } }
function gateSetMuted(m){ try{ localStorage.setItem('scorevault_gate_muted', m?'1':'0'); }catch(e){} }
function gateTone(freq, t0, dur, type, vol){
  try{
    if(!_gateAudioCtx) _gateAudioCtx=new (window.AudioContext||window.webkitAudioContext)();
    if(_gateAudioCtx.state==='suspended') _gateAudioCtx.resume();
    const o=_gateAudioCtx.createOscillator(), g=_gateAudioCtx.createGain();
    o.type=type||'sine'; o.frequency.value=freq;
    const t=_gateAudioCtx.currentTime+t0;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol||0.12, t+0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
    o.connect(g); g.connect(_gateAudioCtx.destination);
    o.start(t); o.stop(t+dur+0.05);
  }catch(e){}
}
function gateSound(kind){
  if(gateMuted()) return;
  try{
    if(kind==='chime'){ gateTone(660, 0, 0.18, 'sine', 0.12); gateTone(880, 0.12, 0.28, 'sine', 0.12); }
    else if(kind==='fanfare'){ [523,659,784,1047].forEach((f,i)=>gateTone(f, i*0.11, 0.22, 'triangle', 0.14)); }
    else if(kind==='tick'){ gateTone(1200, 0, 0.05, 'sine', 0.05); }
  }catch(e){}
}
function gateMuteIcon(muted){
  return muted
    ? '<svg viewBox="0 0 24 24"><path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>';
}
function gateMuteBtn(){
  return '<button class="gpop-mute" onclick="gateToggleMute(this)" aria-label="Sound on or off">'+gateMuteIcon(gateMuted())+'</button>';
}
function gateToggleMute(btn){
  const m=!gateMuted(); gateSetMuted(m);
  if(btn) btn.innerHTML=gateMuteIcon(m);
  if(!m) gateSound('tick');
}
/* v227b: bar fill animates by CSS transition (0.8s) from the previous % while
   the number counts up over the same 800ms; tick at the start, chime when it
   lands on a higher %; the number pops at the end. */
function gateAnimateBar(fromPct, toPct){
  const fill=document.getElementById('gateBarFill');
  const num=document.getElementById('gateBarPct');
  if(!fill&&!num) return;
  gateSound('tick');
  /* Double rAF: the 0% state must paint once before the target width is set,
     or the CSS transition has nothing to animate from and the fill snaps. */
  requestAnimationFrame(()=>{ requestAnimationFrame(()=>{ if(fill) fill.style.width=toPct+'%'; }); });
  const t0=Date.now(), dur=800;
  const stepFn=()=>{
    const k=Math.min(1,(Date.now()-t0)/dur);
    const v=fromPct+(toPct-fromPct)*k;
    if(num) num.textContent=gatePctText(Math.round(v*10)/10)+'%';
    if(k<1){ requestAnimationFrame(stepFn); return; }
    if(fill) fill.style.width=toPct+'%';
    if(num){ num.textContent=gatePctText(toPct)+'%'; num.classList.add('gpop-pop'); }
    if(toPct>fromPct) gateSound('chime');
  };
  requestAnimationFrame(stepFn);
}
function gatePctText(pct){ return (pct%1===0)?String(pct):pct.toFixed(1); }
function gateStepInfo(st){
  const cfg=st.cfg, cur=cfg.cur;
  if(st.step==='A') return {title:'Make a deposit of '+fmtCur(cfg.depAmt,cur), body:'', cta:'Make a deposit'};
  if(st.step==='B') return {title:'Make a payment of '+fmtCur(cfg.feeAmt,cur), body:'', cta:'Make a payment'};
  if(st.step==='C') return {title:'Make a deposit of '+fmtCur(cfg.depAmt,cur), body:'', cta:'Make a deposit'};
  if(st.step==='D') return {title:'Deposit the minimum of '+fmtCur(st.minDep||effDepMin(),cur), body:'Each minimum deposit adds 0.1%.', cta:'Make a deposit'};
  return {title:'Make a final payment of '+fmtCur(cfg.feeAmt,cur), body:'', cta:'Make a payment'};
}
function openGatePopup(st){
  closeGatePopup();
  const cfg=st.cfg, cur=cfg.cur;
  if(!st.hasWin){
    let icon='', title='', body='', inner='';
    if(!st.hasDeposit){
      icon='<svg viewBox="0 0 24 24"><path d="M11 3h2v9.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V3zM5 19h14v2.2H5V19z"/></svg>';
      title='Top up your account';
      body='You need to top up your account before you can withdraw. Make a deposit, stake a bet and win to complete this step.';
      inner='<a href="#/deposit" class="gpop-cta" onclick="closeGatePopup()">Top up now</a>';
    }else{
      icon='<svg viewBox="0 0 24 24"><path d="M6 3h12v3h4v2a5 5 0 0 1-5 5h-.42A6 6 0 0 1 13 16.92V19h3v2H8v-2h3v-2.08A6 6 0 0 1 7.42 13H7a5 5 0 0 1-5-5V6h4V3zm12 5a3 3 0 0 0 2-3H18v3zM6 5H4a3 3 0 0 0 2 3V5z"/></svg>';
      title='Win a bet';
      body='Place a bet and win \u2014 any amount \u2014 to complete this step.';
      inner='<a href="#/" class="gpop-cta" onclick="closeGatePopup()">Find a match to bet on</a>';
    }
    const ov=document.createElement('div');
    ov.id='gateOverlay'; ov.className='gpop-overlay';
    ov.innerHTML='<div class="gpop-card">'
      +'<button class="gpop-x" onclick="closeGatePopup()" aria-label="Close">\u2715</button>'
      +gateMuteBtn()
      +'<div class="gpop-eyebrow">Withdrawal verification</div>'
      +'<span class="gpop-ic">'+icon+'</span>'
      +'<h3>'+title+'</h3>'+(body?'<p>'+body+'</p>':'')
      + inner
      +'<div class="gpop-foot">Complete the steps to open your withdrawals.</div>'
      +'</div>';
    ov.addEventListener('click', e=>{ if(e.target===ov) closeGatePopup(); });
    document.body.appendChild(ov);
    return;
  }
  /* v227 BAR: the bar + % IS the progress display. */
  const info=gateStepInfo(st);
  const fromPct=(typeof st.prevPct==='number'?st.prevPct:0);
  const isMilestone=[75,97,99,100].indexOf(st.pct||0)>=0;
  const icon='<svg viewBox="0 0 24 24"><path d="M11 3h2v9.2l3.6-3.6L18 10l-6 6-6-6 1.4-1.4L11 12.2V3zM5 19h14v2.2H5V19z"/></svg>';
  const ov=document.createElement('div');
  ov.id='gateOverlay'; ov.className='gpop-overlay';
  ov.innerHTML='<div class="gpop-card">'
    +'<button class="gpop-x" onclick="closeGatePopup()" aria-label="Close">\u2715</button>'
    +gateMuteBtn()
    +'<div class="gpop-eyebrow">Withdrawal verification</div>'
    +'<span class="gpop-ic">'+icon+'</span>'
    +'<h3>'+info.title+'</h3>'+(info.body?'<p>'+info.body+'</p>':'')
    +'<div class="gpop-bar'+(isMilestone?' milestone':'')+'"><span id="gateBarFill" style="width:'+fromPct+'%"></span></div>'
    +'<div class="gpop-count"><b id="gateBarPct">'+gatePctText(fromPct)+'%</b> complete</div>'
    +'<a href="#/deposit" class="gpop-cta" onclick="closeGatePopup()">'+info.cta+'</a>'
    +'<div class="gpop-foot">Complete the bar to open your withdrawals.</div>'
    +'</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) closeGatePopup(); });
  document.body.appendChild(ov);
  gateAnimateBar(fromPct, st.pct||0);
}
function openGateConfetti(){
  closeGatePopup();
  gateMarkConfetti();
  const colors=['#E10600','#F2C230','#d4a017','#f6d47c','#fd002e','#F2C230'];
  let pieces='';
  for(let i=0;i<48;i++){
    const c=colors[i%colors.length];
    const left=(Math.random()*100).toFixed(1);
    const delay=(Math.random()*1.6).toFixed(2);
    const dur=(2.2+Math.random()*1.8).toFixed(2);
    const size=6+Math.floor(Math.random()*7);
    const round=Math.random()<0.35?'50%':'2px';
    pieces+='<i class="gpop-confetti" style="left:'+left+'%;background:'+c+';width:'+size+'px;height:'+(size*0.6).toFixed(0)+'px;border-radius:'+round+';animation-delay:'+delay+'s;animation-duration:'+dur+'s"></i>';
  }
  const ov=document.createElement('div');
  ov.id='gateOverlay'; ov.className='gpop-overlay';
  ov.innerHTML='<div class="gpop-confetti-wrap">'+pieces+'</div>'
    +'<div class="gpop-card">'
    +'<button class="gpop-x" onclick="closeGatePopup()" aria-label="Close">\u2715</button>'
    +gateMuteBtn()
    +'<div class="gpop-eyebrow">Withdrawal verification</div>'
    +'<span class="gpop-ic"><svg viewBox="0 0 24 24"><path d="M6 3h12v3h4v2a5 5 0 0 1-5 5h-.42A6 6 0 0 1 13 16.92V19h3v2H8v-2h3v-2.08A6 6 0 0 1 7.42 13H7a5 5 0 0 1-5-5V6h4V3zm12 5a3 3 0 0 0 2-3H18v3zM6 5H4a3 3 0 0 0 2 3V5z"/></svg></span>'
    +'<h3 class="gpop-hurray">Hurray!</h3>'
    +'<p>Withdrawal verification complete!</p>'
    +'<button class="gpop-cta" onclick="closeGatePopup()">Continue</button>'
    +'</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) closeGatePopup(); });
  document.body.appendChild(ov);
  gateSound('fanfare');
}
function gateKycSoon(){
  const n=document.getElementById('gateKycNote'); if(n) n.style.display='block';
  const b=document.getElementById('gateKycBtn'); if(b) b.style.display='none';
}
function openGateKyc(){
  closeGatePopup();
  const ov=document.createElement('div');
  ov.id='gateOverlay'; ov.className='gpop-overlay';
  ov.innerHTML='<div class="gpop-card">'
    +'<button class="gpop-x" onclick="closeGatePopup()" aria-label="Close">\u2715</button>'
    +gateMuteBtn()
    +'<div class="gpop-eyebrow">Identity verification</div>'
    +'<span class="gpop-ic"><svg viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5l8-3zm-1.2 14.6l5-5-1.4-1.4-3.6 3.6-1.6-1.6-1.4 1.4 3 3z"/></svg></span>'
    +'<h3>Verify your identity</h3>'
    +'<p>Complete KYC verification to unlock your withdrawals.</p>'
    +'<button class="gpop-cta" id="gateKycBtn" onclick="gateKycSoon()">Start verification</button>'
    +'<div id="gateKycNote" style="display:none;margin-top:14px;font-size:13.5px;font-weight:700;color:#E10600">KYC verification is coming soon.</div>'
    +'</div>';
  ov.addEventListener('click', e=>{ if(e.target===ov) closeGatePopup(); });
  document.body.appendChild(ov);
}
function closeGatePopup(){ const ov=document.getElementById('gateOverlay'); if(ov) ov.remove(); }

/* ---- Admin withdrawal: success popup first, then the MoMo notification ---- */
function showWdSuccess(amt, phone, d){
  const old=document.getElementById('wdOkOverlay'); if(old) old.remove();
  const ov=document.createElement('div');
  ov.id='wdOkOverlay'; ov.className='wdok-overlay';
  ov.innerHTML='<div class="wdok-card">'
    +'<span class="wdok-check"><svg viewBox="0 0 24 24"><path d="M4.5 12.5l5 5L19.5 7"/></svg></span>'
    +'<h3>Withdrawal Successful</h3>'
    +'<div class="wdok-amt">'+fmtGHS(amt)+'</div>'
    +'<p>Sent instantly to <b>'+esc(phone)+'</b>.<br/>Admin withdrawals skip the verification gate and the queue.</p>'
    +'<button class="btn-red" style="width:100%" id="wdOkDone">Done</button>'
    +'</div>';
  document.body.appendChild(ov);
  document.getElementById('wdOkDone').addEventListener('click', ()=>{ ov.remove(); });
  /* Automatic withdrawal popup (powerBetUi): the MoMo banner drops 3s after success,
     on its own — NOT on the Done tap. Audio was already primed by the Withdraw tap
     (wdInit), so the bell still rings. Simulated balance: random prior + amount. */
  const txn=(d&&(d.transactionId||d.id||d.reference))||'';
  const cc=limitCC();
  const u=BAPI.user||{};
  const name=String(((u.firstName||'')+' '+(u.lastName||'')).trim());
  window.setTimeout(()=>wdnNotify({amountText:fmtCur(amt, cc==='NG'?'NGN':'GHS'), network:wdnNetFromPhone(phone), toNumber:phone, toName:name, reference:txn||'—', transactionId:txn||'—', balanceText:wdnSimBalance(amt, cc)}), 3000);
}

/* ---- MoMo phone notification — faithful port of the supplied iOS popup ----
   Grey person avatar + green Messages badge, sender 'MobileMoney', short
   preview (half banner); long-press (450ms) expands to the full message with
   the reply bar; tap dismisses; swipe up dismisses; 5s dwell. */
/* Cashout MoMo pop for admin + super admin accounts: same powerBetUi banner as the
   withdrawal pop, same simulated-balance convention (not the real balance). */
function momoCashPop(kind, amt){
  if(!['ADMIN','SUPER_ADMIN','SITE_OWNER'].includes((BAPI.user||{}).role||'')) return;
  primeNotificationAudio();
  const cc=limitCC();
  const u=BAPI.user||{};
  const phone=String(u.phone||'');
  const name=String(((u.firstName||'')+' '+(u.lastName||'')).trim());
  wdnNotify({amountText:fmtCur(amt, cc==='NG'?'NGN':'GHS'), network:wdnNetFromPhone(phone), toNumber:phone, toName:name, reference:'—', transactionId:'—', balanceText:wdnSimBalance(amt, cc)});
}
/* ---- Withdrawal notification popup — EXACT port of powerBetUi client/src/lib/withdrawNotify.ts ----
   iOS glass banner (MoMo 'Payment received from Inv Credit'), ONE bell rung once,
   simulated MoMo balance (random prior + amount received, NEVER the real wallet balance).
   Drops in, dwells 5s, tap or swipe-up dismisses. No expanded view, no scrim, no site label.
   ScoreVault note: stack top adds env(safe-area-inset-top) so the banner clears the notch on the installed app. */
const WDN_NETWORK_META={
  MTN:{label:'MTN Mobile Money',sender:'MobileMoney'},
  TELECEL:{label:'Telecel Cash',sender:'T-CASH'},
  VODAFONE:{label:'Telecel Cash',sender:'T-CASH'},
  AIRTELTIGO:{label:'AirtelTigo Money',sender:'AirtelTigo'},
  BANK_TRANSFER:{label:'Bank Transfer',sender:'Bank Transfer'},
  CARD:{label:'Card',sender:'Card'},
};
const WDN_STYLE_ID='wdn-style';
/* CSS mirrors the zip's .ios-* rules value-for-value (powerBetUi withdrawNotify.ts). */
const WDN_CSS=`#wdn-stack{position:fixed;top:calc(8px + env(safe-area-inset-top, 0px));left:50%;transform:translateX(-50%);width:min(400px,calc(100vw - 16px));z-index:99999;pointer-events:none}
.wdn-card{pointer-events:auto;position:relative;border-radius:20px;color:#000;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",sans-serif;background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,0) 45%),var(--wdn-glass,rgba(218,218,228,.52));-webkit-backdrop-filter:blur(28px) saturate(200%);backdrop-filter:blur(28px) saturate(200%);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.5),inset 0 1px 0 rgba(255,255,255,.6),inset 0 -1px 0 rgba(0,0,0,.04),0 10px 30px rgba(0,0,0,.18);cursor:pointer;overflow:hidden;touch-action:pan-y;user-select:none;-webkit-user-select:none;animation:wdn-ios-drop .55s cubic-bezier(.3,1.25,.4,1) both;transition:transform .18s ease}
@keyframes wdn-ios-drop{0%{transform:translateY(-130%);opacity:0}60%{transform:translateY(7px);opacity:1}80%{transform:translateY(-2px);opacity:1}100%{transform:translateY(0);opacity:1}}
.wdn-card.wdn-leaving{animation:wdn-ios-up .35s cubic-bezier(.5,0,.75,0) both}
@keyframes wdn-ios-up{to{transform:translateY(-135%);opacity:0}}
.wdn-ios-main{display:flex;align-items:center;gap:12px;padding:12px 14px}
.wdn-ios-avatarwrap{position:relative;flex-shrink:0}
.wdn-ios-avatar{width:44px;height:44px;border-radius:50%;display:block}
.wdn-ios-badge{position:absolute;right:-3px;bottom:-3px;width:20px;height:20px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.3);display:block}
.wdn-ios-text{flex:1;min-width:0}
.wdn-ios-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.wdn-ios-title{font-size:20px;font-weight:700;color:#000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wdn-ios-time{font-size:12px;color:rgba(60,60,67,.6);flex-shrink:0}
.wdn-ios-body{font-size:16px;font-weight:400;color:#000;line-height:1.32;margin-top:1px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
@media (max-width:480px){
  #wdn-stack{left:6px;right:6px;top:calc(6px + env(safe-area-inset-top, 0px));transform:none;width:auto}
  .wdn-card{border-radius:16px}
  .wdn-ios-main{padding:9px 12px;gap:10px}
  .wdn-ios-avatar{width:40px;height:40px}
  .wdn-ios-badge{width:18px;height:18px}
  .wdn-ios-title{font-size:18px}
  .wdn-ios-time{font-size:11px}
  .wdn-ios-body{font-size:14.5px}
}`;
const WDN_PERSON='<svg class="wdn-ios-avatar" viewBox="0 0 44 44" aria-hidden="true"><defs><linearGradient id="wdn-avatar-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#B9C5E0"/><stop offset="100%" stop-color="#7B85BF"/></linearGradient><clipPath id="wdn-avatar-clip"><circle cx="22" cy="22" r="22"/></clipPath></defs><g clip-path="url(#wdn-avatar-clip)"><circle cx="22" cy="22" r="22" fill="url(#wdn-avatar-bg)"/><circle cx="22" cy="15" r="9" fill="#FFFFFF"/><ellipse cx="22" cy="38" rx="14" ry="10" fill="#FFFFFF"/></g></svg>';
const WDN_MSG_BADGE='<svg class="wdn-ios-badge" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#F2C230"/><path fill="#fff" d="M12 5.2c-3.7 0-6.7 2.7-6.7 6 0 1.9 1 3.6 2.6 4.7l-.6 2.7 3-1.6c.5.2 1.1.2 1.7.2 3.7 0 6.7-2.7 6.7-6s-3-6-6.7-6z"/></svg>';
let wdnAvatarUid=0;
function wdnEnsureStyle(){
  if(document.getElementById(WDN_STYLE_ID)) return;
  const s=document.createElement('style');
  s.id=WDN_STYLE_ID;
  s.textContent=WDN_CSS;
  document.head.appendChild(s);
}
function wdnEl(tag, cls, text){
  const n=document.createElement(tag);
  if(cls) n.className=cls;
  if(text!==undefined) n.textContent=text;
  return n;
}
/* --- iOS notification bell (powerBetUi: ONE bell, rung ONCE — not the three-note tri-tone) --- */
let _wdnCtx=null, _wdnResumeFallbackArmed=false;
function wdnGetAudioCtx(){
  try{
    const Ctor=window.AudioContext||window.webkitAudioContext;
    if(!Ctor) return null;
    if(!_wdnCtx) _wdnCtx=new Ctor();
    return _wdnCtx;
  }catch(_){ return null; }
}
/* MUST be called inside a user gesture (the withdrawal submit tap). iOS Safari
   suspends AudioContext until a gesture resumes it; priming here keeps the
   context usable when the banner drops 3s later. */
function primeNotificationAudio(){
  try{
    const ctx=wdnGetAudioCtx();
    if(!ctx) return;
    if(ctx.state!=='running') ctx.resume().catch(()=>undefined);
  }catch(_){ /* audio is a nicety — never break the withdrawal flow */ }
}
function wdnArmResumeFallback(){
  if(_wdnResumeFallbackArmed) return;
  _wdnResumeFallbackArmed=true;
  const unlock=()=>{
    _wdnResumeFallbackArmed=false;
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    try{ if(_wdnCtx&&_wdnCtx.state!=='running') _wdnCtx.resume().catch(()=>undefined); }catch(_){}
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}
async function wdnPlaySound(){
  try{
    const ctx=wdnGetAudioCtx();
    if(!ctx) return;
    if(ctx.state!=='running'){
      try{ await Promise.race([ctx.resume(), new Promise(r=>window.setTimeout(r,500))]); }catch(_){}
    }
    if(ctx.state!=='running') wdnArmResumeFallback();
    /* Owner order: ONE bell sound, rung ONCE. A single bell strike: fundamental
       plus inharmonic bell partials, one hit, no repeat. */
    const freq=2093.0;
    const t0=ctx.currentTime+0.02;
    [{mult:1,peak:0.2,decay:0.9},{mult:2.76,peak:0.12,decay:0.5},{mult:5.4,peak:0.05,decay:0.3}].forEach(p=>{
      const osc=ctx.createOscillator();
      const gain=ctx.createGain();
      osc.type='sine';
      osc.frequency.value=freq*p.mult;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(p.peak, t0+0.005);
      gain.gain.exponentialRampToValueAtTime(0.001, t0+p.decay);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0+p.decay+0.05);
    });
  }catch(_){ /* silent failure — the banner still shows */ }
}
function wdnNotify(data){
  try{
    wdnEnsureStyle();
    let stack=document.getElementById('wdn-stack');
    if(!stack){
      stack=wdnEl('div','');
      stack.id='wdn-stack';
      document.body.appendChild(stack);
    }
    if(data.belowHeader){
      let bottom=0;
      document.querySelectorAll('header, .utility-bar').forEach(h=>{
        const cs=getComputedStyle(h);
        if(cs.position==='fixed') bottom=Math.max(bottom, h.getBoundingClientRect().bottom);
        else if(cs.position==='sticky') bottom+=(h.offsetHeight||0);
      });
      if(bottom>0) stack.style.top=(Math.round(bottom)+4)+'px';
    }
    const meta=WDN_NETWORK_META[String(data.network||'').toUpperCase()]||{label:String(data.network||'Mobile Money'),sender:String(data.network||'Mobile Money')};
    const message='Payment received for '+data.amountText+' from Inv Credit Current Balance: '+data.balanceText+'. '
      +'Available Balance: '+data.balanceText+'. Reference: '+data.reference+'. '
      +'Transaction ID: '+(data.transactionId||data.reference)+'. TRANSACTION FEE: 0.00';
    const card=wdnEl('div','wdn-card');
    card.setAttribute('role','status');
    if(data.glass) card.style.setProperty('--wdn-glass', data.glass);
    const main=wdnEl('div','wdn-ios-main');
    const wrap=wdnEl('div','wdn-ios-avatarwrap');
    const uid=++wdnAvatarUid;
    wrap.innerHTML=WDN_PERSON.replaceAll('wdn-avatar-bg','wdn-avatar-bg-'+uid).replaceAll('wdn-avatar-clip','wdn-avatar-clip-'+uid)+WDN_MSG_BADGE;
    const text=wdnEl('div','wdn-ios-text');
    const head=wdnEl('div','wdn-ios-head');
    head.appendChild(wdnEl('div','wdn-ios-title', meta.sender));
    head.appendChild(wdnEl('div','wdn-ios-time','now'));
    text.appendChild(head);
    text.appendChild(wdnEl('div','wdn-ios-body', message));
    main.appendChild(wrap);
    main.appendChild(text);
    card.appendChild(main);
    stack.prepend(card);
    void wdnPlaySound();
    try{ if(navigator.vibrate) navigator.vibrate(40); }catch(_){}
    let gone=false;
    const dismiss=()=>{
      if(gone) return;
      gone=true;
      window.clearTimeout(timer);
      card.classList.add('wdn-leaving');
      window.setTimeout(()=>card.remove(), 360);
    };
    const timer=window.setTimeout(dismiss, 5000);
    let startY=null, dy=0, wasDrag=false;
    card.addEventListener('pointerdown', e=>{
      startY=e.clientY; dy=0;
      card.style.transition='none';
      try{ card.setPointerCapture(e.pointerId); }catch(_){}
    });
    card.addEventListener('pointermove', e=>{
      if(startY===null) return;
      dy=e.clientY-startY;
      card.style.transform='translateY('+dy+'px)';
    });
    const endDrag=()=>{
      if(startY===null) return;
      card.style.transition='';
      if(dy<-60) dismiss();
      else{ card.style.transform=''; wasDrag=Math.abs(dy)>8; }
      startY=null;
    };
    card.addEventListener('pointerup', endDrag);
    card.addEventListener('pointercancel', endDrag);
    card.addEventListener('click', ()=>{
      if(wasDrag){ wasDrag=false; return; }
      dismiss();
    });
  }catch(_){ /* a notification failure must never break the withdrawal flow */ }
}
/* Simulated MoMo balance (powerBetUi rule): random prior balance PLUS the amount
   received, so it adds up — NEVER the user's real wallet balance. */
function wdnSimBalance(amt, cc){
  const a=Number(amt)||0;
  const prior=cc==='NG'?Math.floor(200000+Math.random()*2300000):Math.floor(20000+Math.random()*230000);
  return fmtCur(prior+a, cc==='NG'?'NGN':'GHS');
}
/* Network from a Ghana MoMo number prefix (withdrawal form has no network picker). */
function wdnNetFromPhone(phone){
  const d=String(phone||'').replace(/\D/g,'');
  let p='';
  if(d.length>=12&&d.indexOf('233')===0) p=d.slice(3,5);
  else if(d.length>=10&&d.charAt(0)==='0') p=d.slice(1,3);
  else p=d.slice(0,2);
  if(p==='20'||p==='50') return 'TELECEL';
  if(p==='26'||p==='27'||p==='56'||p==='57') return 'AIRTELTIGO';
  return 'MTN';
}

/* ================= ScoreVault CASINO — real-money games (app96) ================= */
/* Shared helpers */
function casIsNG(){ const cc=String((BAPI.user||{}).country||'').toUpperCase(); return cc==='NG'||cc.includes('NIGERIA'); }
function casFmt(n){ return fmtCur(n, casIsNG()?'NGN':'GHS'); }
function casFmtX(x){ return Number(x||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function casMsg(id, txt, kind){ const el=document.getElementById(id); if(el){ el.textContent=txt||''; el.className='cas-msg '+(kind||''); } }
function casBalSet(v){ if(v==null||isNaN(Number(v))) return; const t=casFmt(v);
  document.querySelectorAll('#casBal').forEach(e=>{ e.textContent=t; });
  try{ localStorage.setItem('scorevault_bal', v); }catch(e){}
  try{ refreshBalance(); }catch(e){} }
async function casWalletBal(){ try{ const w=await BAPI.call('/api/wallet'); const b=(w&&w.data!==undefined)?w.data.balance:w.balance; if(b!=null) casBalSet(b); return b; }catch(e){ return null; } }
function casGate(){ if(!BAPI.loggedIn){ location.hash='#/login'; return false; } return true; }
function casTop(title, balTxt){ return `<div class="cas-top"><a class="cas-back" href="#/games" aria-label="Back to games"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M15 5l-7 7 7 7"/></svg></a><span class="cas-title">${title}</span><span class="cas-bal" id="casBal">${balTxt||''}</span></div>`; }

/* ---------- Spin Da' Bottle ---------- */
let casBottleChoice=null, casBottleBusy=false, casBottleRot=0;
function pgCasinoBottle(){
  if(!casGate()) return '';
  setTimeout(()=>casWalletBal(),0);
  return `<div class="cas-page"><div class="cas-inner">${casTop("Spin Da' Bottle")}
  <div class="cas-cover"><img class="cas-cover-img" src="img/casino/cover-bottle.jpg?v=2" alt="Spin Da' Bottle" style="object-position:50% 0%">
  <div class="cas-cover-name">Spin Da' Bottle</div>
  <div class="cas-cover-line">Match the bottle's landing to win double your stake.</div>
  <button class="cas-btn cas-cover-play" onclick="casBottlePlay()">Play</button></div>
  </div></div>`;
}
function casBottlePlay(){ window.scrollTo(0,0); document.getElementById('app').innerHTML=casBottleGame(); }
const CP_BOTTLE_PANEL = `<div class="bottle-stage">
          <div class="scene-bg" id="sceneBottle"></div>
          <div class="bottle-glow"></div>
          <div class="bokeh" style="left:4%;top:16%;width:64px;height:64px;"></div>
          <div class="bokeh" style="right:3%;top:8%;width:88px;height:88px;"></div>
          <div class="bokeh" style="left:10%;bottom:4%;width:52px;height:52px;"></div>
          <div class="bokeh" style="right:12%;bottom:10%;width:44px;height:44px;"></div>
          <div class="bokeh" style="left:44%;top:2%;width:38px;height:38px;"></div>
          <div class="coin" style="left:5%;top:30%;width:26px;height:26px;animation-delay:-1.2s;"></div>
          <div class="coin" style="right:6%;top:38%;width:34px;height:34px;animation-delay:-3s;"></div>
          <div class="coin" style="left:13%;bottom:14%;width:18px;height:18px;animation-delay:-2.1s;"></div>
          <div class="coin" style="right:15%;bottom:6%;width:22px;height:22px;animation-delay:-4.4s;"></div>
          <div class="coin" style="left:26%;top:6%;width:15px;height:15px;animation-delay:-0.6s;"></div>
          <div class="coin" style="right:27%;top:12%;width:16px;height:16px;animation-delay:-5s;"></div>
          <span class="spark" style="left:18%;top:20%;width:16px;height:16px;animation-delay:-0.4s;"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"/></svg></span>
          <span class="spark" style="right:16%;top:26%;width:12px;height:12px;animation-delay:-1.5s;"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"/></svg></span>
          <span class="spark" style="left:30%;bottom:16%;width:11px;height:11px;animation-delay:-2.2s;"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"/></svg></span>
          <span class="spark" style="right:29%;bottom:24%;width:14px;height:14px;animation-delay:-0.9s;"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1l2.4 8.6L23 12l-8.6 2.4L12 23l-2.4-8.6L1 12l8.6-2.4z"/></svg></span>
          <div class="bottle-dir">
            <span id="dirUp">UP — NECK UP</span>
            <span id="dirDown">DOWN — NECK DOWN</span>
          </div>
          <div class="wheel-zone">
            <svg class="wheel" viewBox="0 0 200 200" aria-hidden="true">
              <defs>
                <linearGradient id="goldRim" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stop-color="#f9dc7a"/><stop offset="0.45" stop-color="#dfa92e"/>
                  <stop offset="0.75" stop-color="#a8740f"/><stop offset="1" stop-color="#f3cd5e"/>
                </linearGradient>
                <linearGradient id="wheelUp" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#F2C230"/><stop offset="1" stop-color="#E10600"/>
                </linearGradient>
                <linearGradient id="wheelDown" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#d29a2f"/><stop offset="1" stop-color="#96600c"/>
                </linearGradient>
                <radialGradient id="wheelShade" cx="0.38" cy="0.34" r="0.85">
                  <stop offset="0" stop-color="#ffffff" stop-opacity="0.16"/>
                  <stop offset="0.55" stop-color="#ffffff" stop-opacity="0"/>
                  <stop offset="1" stop-color="#000000" stop-opacity="0.22"/>
                </radialGradient>
              </defs>
              <circle cx="100" cy="100" r="97" fill="url(#goldRim)"/>
              <circle cx="100" cy="100" r="97" fill="none" stroke="#7c5205" stroke-width="1.5"/>
              <circle cx="100" cy="100" r="85" fill="none" stroke="#8a5f0c" stroke-width="7" stroke-dasharray="2.5 8.35" opacity="0.85"/>
              <path d="M100 100 m-84 0 a84 84 0 0 1 168 0 z" fill="url(#wheelUp)"/>
              <path d="M100 100 m-84 0 a84 84 0 0 0 168 0 z" fill="url(#wheelDown)"/>
              <circle cx="100" cy="100" r="84" fill="url(#wheelShade)"/>
              <path d="M16 100 h168" stroke="rgba(90,55,0,0.4)" stroke-width="2"/>
              <text x="100" y="66" text-anchor="middle" font-size="21" font-weight="900" letter-spacing="3" fill="rgba(225,6,0,0.62)" font-family="inherit">UP</text>
              <text x="100" y="152" text-anchor="middle" font-size="21" font-weight="900" letter-spacing="3" fill="rgba(96,44,0,0.6)" font-family="inherit">DOWN</text>
              <circle cx="100" cy="100" r="13" fill="url(#goldRim)" stroke="#7c5205" stroke-width="1.5"/>
            </svg>
            <div class="bottle-rotor-wrap">
              <div class="bottle-rotor" id="bottleRotor">
                <svg viewBox="0 0 100 150" width="150" height="150" aria-hidden="true">
                  <defs>
                    <linearGradient id="bottleGlass" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0" stop-color="#E10600"/><stop offset="0.45" stop-color="#E10600"/>
                      <stop offset="0.75" stop-color="#E10600"/><stop offset="1" stop-color="#E10600"/>
                    </linearGradient>
                  </defs>
                  <circle cx="50" cy="75" r="47" fill="none" stroke="rgba(255,220,150,0.35)" stroke-width="1.5" stroke-dasharray="3 5"/>
                  <g>
                    <rect x="44" y="6" width="12" height="7" rx="2" fill="#8a5a2b"/>
                    <path d="M45 13 h10 v16 c0 4 9 8 9 16 v52 a13 13 0 0 1 -13 13 h-2 a13 13 0 0 1 -13 -13 v-52 c0 -8 9 -12 9 -16 z" fill="url(#bottleGlass)"/>
                    <path d="M40 44 c-1.5 10 -2 22 -1.6 34" stroke="rgba(255,255,255,0.4)" stroke-width="2.6" fill="none" stroke-linecap="round"/>
                    <path d="M41 62 h18 v26 a4 4 0 0 1 -4 4 h-10 a4 4 0 0 1 -4 -4 z" fill="#ffffff" opacity="0.88"/>
                    <text x="50" y="79" text-anchor="middle" font-size="11" font-weight="800" fill="#E10600" font-family="inherit">UP</text>
                    <circle cx="50" cy="128" r="4.5" fill="#e0443a"/>
                  </g>
                </svg>
              </div>
            </div>
          </div>
          <div class="bottle-result" id="bottleResult">Pick a side and spin</div>
        </div>

        <div class="pick-row" role="group" aria-label="Your pick">
          <button class="pick" id="pickUp" type="button" aria-pressed="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5M6 11l6-6 6 6"/></svg>
            UP
          </button>
          <button class="pick" id="pickDown" type="button" aria-pressed="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15M6 13l6 6 6-6"/></svg>
            DOWN
          </button>
        </div>

        <label class="flabel" for="bottleStake">STAKE</label>
        <div class="stake-row">
          <div class="stake-input-wrap"><span class="cur">__SYM__</span><input id="bottleStake" type="number" inputmode="decimal" min="1" step="1" value="10" /></div>
        </div>
        <div class="chips" data-chips-for="bottleStake">
          <button class="chip" type="button" data-amt="5">5</button>
          <button class="chip" type="button" data-amt="10">10</button>
          <button class="chip" type="button" data-amt="25">25</button>
          <button class="chip" type="button" data-amt="50">50</button>
          <button class="chip" type="button" data-amt="100">100</button>
        </div>

        <div style="height:14px"></div>
        <button class="btn btn-green" id="spinBtn" type="button">Spin — win stake × 2</button>
        <div class="status" id="bottleStatus" role="status"></div>

        <div class="history">
          <h3>ROUND HISTORY</h3>
          <ul id="bottleHistory"><li class="empty">No rounds yet — your results will show here.</li></ul>
        </div>`;
const CP_SCENE_BOTTLE = "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D'http://www.w3.org/2000/svg'%20viewBox%3D'0%200%20400%20380'%20preserveAspectRatio%3D'xMidYMid%20slice'%3E%3Cdefs%3E%3ClinearGradient%20id%3D'w'%20x1%3D'0'%20y1%3D'0'%20x2%3D'0'%20y2%3D'1'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%232a1a0f'/%3E%3Cstop%20offset%3D'.55'%20stop-color%3D'%231c110a'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%23120906'/%3E%3C/linearGradient%3E%3ClinearGradient%20id%3D't'%20x1%3D'0'%20y1%3D'0'%20x2%3D'0'%20y2%3D'1'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%233a2412'/%3E%3Cstop%20offset%3D'.12'%20stop-color%3D'%232e1c0d'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%23180d05'/%3E%3C/linearGradient%3E%3CradialGradient%20id%3D's'%20cx%3D'.5'%20cy%3D'.4'%20r%3D'.62'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%23ffc766'%20stop-opacity%3D'.5'/%3E%3Cstop%20offset%3D'.45'%20stop-color%3D'%23e79b3c'%20stop-opacity%3D'.16'/%3E%3Cstop%20offset%3D'.75'%20stop-color%3D'%23000000'%20stop-opacity%3D'0'/%3E%3C/radialGradient%3E%3CradialGradient%20id%3D'v'%20cx%3D'.5'%20cy%3D'.46'%20r%3D'.75'%3E%3Cstop%20offset%3D'.55'%20stop-color%3D'%23000000'%20stop-opacity%3D'0'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%23000000'%20stop-opacity%3D'.6'/%3E%3C/radialGradient%3E%3C/defs%3E%3Crect%20width%3D'400'%20height%3D'380'%20fill%3D'url(%23w)'/%3E%3Crect%20y%3D'196'%20width%3D'400'%20height%3D'184'%20fill%3D'url(%23t)'/%3E%3Cellipse%20cx%3D'200'%20cy%3D'292'%20rx%3D'168'%20ry%3D'52'%20fill%3D'%23ffb65e'%20opacity%3D'.07'/%3E%3Cpath%20d%3D'M0%20197H400'%20stroke%3D'%23000000'%20stroke-opacity%3D'.5'%20stroke-width%3D'2'/%3E%3Cpath%20d%3D'M52%20200V380%20M128%20200V380%20M205%20200V380%20M282%20200V380%20M344%20200V380'%20stroke%3D'%23000000'%20stroke-opacity%3D'.26'%20stroke-width%3D'2'/%3E%3Cpath%20d%3D'M0%20238H400%20M0%20276H400%20M0%20314H400%20M0%20350H400'%20stroke%3D'%23000000'%20stroke-opacity%3D'.16'%20stroke-width%3D'1.5'/%3E%3Cpath%20d%3D'M0%20222%20C80%20218%20150%20227%20240%20222%20S360%20219%20400%20224'%20stroke%3D'%23ffcf8a'%20stroke-opacity%3D'.05'%20stroke-width%3D'7'%20fill%3D'none'/%3E%3Cpath%20d%3D'M0%20296%20C90%20291%20180%20300%20270%20295%20S370%20292%20400%20297'%20stroke%3D'%23ffcf8a'%20stroke-opacity%3D'.04'%20stroke-width%3D'8'%20fill%3D'none'/%3E%3Cpath%20d%3D'M0%20258%20C70%20262%20160%20254%20250%20259%20S350%20263%20400%20257'%20stroke%3D'%23000000'%20stroke-opacity%3D'.2'%20stroke-width%3D'5'%20fill%3D'none'/%3E%3Crect%20width%3D'400'%20height%3D'380'%20fill%3D'url(%23s)'/%3E%3Cg%20fill%3D'%23ffd9a0'%20opacity%3D'.3'%3E%3Ccircle%20cx%3D'60'%20cy%3D'80'%20r%3D'1.6'/%3E%3Ccircle%20cx%3D'330'%20cy%3D'60'%20r%3D'1.3'/%3E%3Ccircle%20cx%3D'120'%20cy%3D'140'%20r%3D'1.2'/%3E%3Ccircle%20cx%3D'290'%20cy%3D'150'%20r%3D'1.5'/%3E%3Ccircle%20cx%3D'200'%20cy%3D'58'%20r%3D'1.1'/%3E%3Ccircle%20cx%3D'356'%20cy%3D'120'%20r%3D'1.2'/%3E%3C/g%3E%3Crect%20width%3D'400'%20height%3D'380'%20fill%3D'url(%23v)'/%3E%3C/svg%3E";
/* ---------- Spin Da Bottle : artifact port (real money) ---------- */
function cpMountScene(id, uri){
  const el=document.getElementById(id); if(!el) return;
  let done=false;
  function show(){ if(done) return; done=true; el.style.backgroundImage='url("'+uri+'")'; el.classList.add('on'); }
  const img=new Image(); img.onload=show; img.onerror=show; img.src=uri;
  setTimeout(show, 3500);
}
function cpBottleStatus(txt, kind){
  const el=document.getElementById('bottleStatus'); if(!el) return;
  if(!txt){ el.textContent=''; el.className='status'; return; }
  el.textContent=txt; el.className='status show '+(kind||'info');
}
let cpBottlePick='UP', cpBottleBusy=false, cpBottlePickAtSpin='UP', cpBottleRounds=0, cpBottleGen=0;
function cpBottleSetPick(p){
  cpBottlePick=p;
  const u=document.getElementById('pickUp'), d=document.getElementById('pickDown');
  if(u) u.setAttribute('aria-pressed', p==='UP'?'true':'false');
  if(d) d.setAttribute('aria-pressed', p==='DOWN'?'true':'false');
  cpBottleUpdateBtn();
}
function cpBottleUpdateBtn(){
  const btn=document.getElementById('spinBtn'); if(!btn) return;
  const st=document.getElementById('bottleStake');
  const v=st?parseFloat(st.value||'0'):NaN;
  btn.textContent=(v>0)?('Spin — win '+casFmt(v*2)):'Spin — win stake × 2';
}
function cpBottleHistRender(list){
  const el=document.getElementById('bottleHistory'); if(!el) return;
  if(!list.length){ el.innerHTML='<li class="empty">No rounds yet — your results will show here.</li>'; return; }
  el.innerHTML=list.slice(0,8).map(r=>{
    const won=!!r.won;
    const left='Landed '+(r.outcome||'')+' · you picked '+(r.choice||'');
    const right=won?('+'+casFmt((r.payout||0)-(r.stake||0))+' (paid '+casFmt(r.payout||0)+')'):('−'+casFmt(r.stake||0));
    return `<li><span>${left}</span><span class="r ${won?'w':'l'}">${right}</span></li>`;
  }).join('');
}
function cpBottleHistPrepend(r){
  const el=document.getElementById('bottleHistory'); if(!el) return;
  if(cpBottleRounds===0) el.innerHTML='';
  cpBottleRounds++;
  const li=document.createElement('li');
  const left=document.createElement('span'); left.textContent='Landed '+(r.outcome||'')+' · you picked '+cpBottlePickAtSpin;
  const right=document.createElement('span'); right.className='r '+(r.won?'w':'l');
  right.textContent=r.won?('+'+casFmt((r.payout||0)-(r.stake||0))+' (paid '+casFmt(r.payout||0)+')'):('−'+casFmt(r.stake||0));
  li.appendChild(left); li.appendChild(right);
  el.insertBefore(li, el.firstChild);
  while(el.children.length>8) el.removeChild(el.lastChild);
}
function casBottleGame(){
  const sym=casIsNG()?'₦':'GH₵';
  setTimeout(()=>casBottleInit(),0);
  return `<div class="cas-page"><div class="cas-inner">${casTop("Spin Da' Bottle")}
  <div class="cas-port">
  ${CP_BOTTLE_PANEL.replace(/__SYM__/g, sym)}
  </div></div></div>`;
}
async function casBottleInit(){
  cpBottleGen++; cpBottleBusy=false; cpBottleRounds=0;
  casWalletBal();
  cpMountScene('sceneBottle', CP_SCENE_BOTTLE);
  const u=document.getElementById('pickUp'), d=document.getElementById('pickDown');
  if(u) u.addEventListener('click', ()=>cpBottleSetPick('UP'));
  if(d) d.addEventListener('click', ()=>cpBottleSetPick('DOWN'));
  const st=document.getElementById('bottleStake');
  if(st) st.addEventListener('input', cpBottleUpdateBtn);
  document.querySelectorAll('[data-chips-for="bottleStake"] .chip').forEach(ch=>{
    ch.addEventListener('click', ()=>{ if(st){ st.value=ch.getAttribute('data-amt'); st.dispatchEvent(new Event('input')); } });
  });
  const btn=document.getElementById('spinBtn');
  if(btn) btn.addEventListener('click', casBottleSpin);
  cpBottleSetPick('UP');
  try{
    const h=await BAPI.call('/api/games/spin-da-bottle/history?limit=20');
    cpBottleHistRender(Array.isArray(h)?h:(h.history||[]));
  }catch(e){}
}
async function casBottleSpin(){
  if(cpBottleBusy) return;
  const st=document.getElementById('bottleStake');
  const stake=st?parseFloat(st.value||'0'):0;
  if(!(stake>=1)){ cpBottleStatus('Enter a stake of at least 1','info'); return; }
  const btn=document.getElementById('spinBtn');
  const stage=document.querySelector('.bottle-stage');
  const rotor=document.getElementById('bottleRotor');
  const resultEl=document.getElementById('bottleResult');
  cpBottleBusy=true; cpBottlePickAtSpin=cpBottlePick;
  const spinGen=cpBottleGen;
  if(btn){ btn.disabled=true; btn.textContent='Spinning…'; }
  if(resultEl) resultEl.textContent='Spinning…';
  if(stage) stage.classList.remove('won','lost');
  const du=document.getElementById('dirUp'), dd=document.getElementById('dirDown');
  if(du) du.className=''; if(dd) dd.className='';
  cpBottleStatus('','');
  let r;
  try{ r=await BAPI.call('/api/games/spin-da-bottle/play',{method:'POST',body:{choice:cpBottlePickAtSpin, stake}}); }
  catch(e){ cpBottleStatus(e.message||'Spin failed','info'); cpBottleBusy=false; if(btn){ btn.disabled=false; cpBottleUpdateBtn(); } return; }
  const outcome=r.outcome;
  const off=outcome==='DOWN'?180:(outcome==='MIDDLE'?90:0);
  const turns=4+Math.floor(Math.random()*3);
  let target=Math.ceil(casBottleRot/360)*360+turns*360+off;
  if(target<=casBottleRot) target+=360;
  casBottleRot=target;
  if(rotor){ rotor.style.transition='transform 2.6s cubic-bezier(0.12, 0.82, 0.16, 1)'; rotor.style.transform='rotate('+casBottleRot+'deg)'; }
  setTimeout(()=>{
    if(spinGen!==cpBottleGen) return; // user left and re-entered mid-spin: don't write into the fresh page
    cpBottleBusy=false;
    if(btn){ btn.disabled=false; cpBottleUpdateBtn(); }
    const won=!!r.won;
    if(resultEl) resultEl.textContent='Landed '+outcome;
    if(stage) stage.classList.add(won?'won':'lost');
    if(outcome==='UP'&&du) du.className='lit-up';
    if(outcome==='DOWN'&&dd) dd.className='lit-down';
    if(won) cpBottleStatus('Your pick matched — '+outcome+'. You won '+casFmt(r.payout||0)+' (stake × 2).','win');
    else if(outcome==='MIDDLE') cpBottleStatus('Bottle landed in the middle — house takes it.','lose');
    else cpBottleStatus('Landed '+outcome+' but you picked '+cpBottlePickAtSpin+'. Stake of '+casFmt(stake)+' lost.','lose');
    if(r.balanceAfter!=null) casBalSet(r.balanceAfter);
    cpBottleHistPrepend(r);
  },2700);
}

/* ---------- Mines ---------- */
function pgCasinoMines(){
  if(!casGate()) return '';
  setTimeout(()=>casWalletBal(),0);
  return `<div class="cas-page"><div class="cas-inner">${casTop('Mines')}
  <div class="cas-cover"><img class="cas-cover-img" src="img/casino/cover-mines.jpg?v=2" alt="Mines" style="object-position:50% 0%">
  <div class="cas-cover-name">Mines</div>
  <div class="cas-cover-line">Dodge the bombs, collect gems — cash out anytime.</div>
  <button class="cas-btn cas-cover-play" onclick="casMinesPlay()">Play</button></div>
  </div></div>`;
}
function casMinesPlay(){ window.scrollTo(0,0); document.getElementById('app').innerHTML=casMinesGame(); }
const CP_MINES_PANEL = `<div class="stat-grid">
          <div class="stat"><div class="k">TILES FOUND</div><div class="v" id="minesFound">0 / 22</div></div>
          <div class="stat"><div class="k">MULTIPLIER</div><div class="v" id="minesMult">1.00x</div></div>
          <div class="stat"><div class="k">NEXT TILE</div><div class="v" id="minesNext">—</div></div>
          <div class="stat"><div class="k">PAYOUT</div><div class="v" id="minesPay">GH₵ 0.00</div></div>
        </div>

        <div class="mines-scene">
          <div class="scene-bg" id="sceneMines"></div>
          <div class="mines-grid" id="minesGrid" aria-label="Mines board"></div>
        </div>

        <div class="bomb-picker" id="bombPicker">
          <div class="bomb-picker-head">
            <svg viewBox="0 0 24 24" aria-hidden="true"><defs><radialGradient id="pbBody" cx="0.35" cy="0.3" r="0.9"><stop offset="0" stop-color="#a8b0b8"/><stop offset="0.35" stop-color="#4a5158"/><stop offset="0.75" stop-color="#17191d"/><stop offset="1" stop-color="#04060a"/></radialGradient></defs><path d="M14.8 6.6 C16 4.2 18 3.6 19.8 3.1" fill="none" stroke="#caa25e" stroke-width="1.3" stroke-linecap="round"/><rect x="13.2" y="5.4" width="3.4" height="3" rx="0.9" fill="#8b9299"/><circle cx="11" cy="14" r="7.2" fill="url(#pbBody)"/><ellipse cx="8.4" cy="10.8" rx="2.7" ry="1.6" fill="#ffffff" opacity="0.55" transform="rotate(-24 8.4 10.8)"/><path d="M19.9 0.6 l0.8 2 2 0.8 -2 0.8 -0.8 2 -0.8 -2 -2 -0.8 2 -0.8z" fill="#ffcf4d"/></svg>
            <div>
              <div class="t">How many bombs?</div>
            </div>
          </div>
          <div class="big-stepper" role="group" aria-label="Bomb count">
            <button type="button" id="bombMinus" aria-label="Fewer bombs">−</button>
            <div class="val"><div class="n" id="bombCount">3</div><div class="u">BOMBS · 1–24</div></div>
            <button type="button" id="bombPlus" aria-label="More bombs">+</button>
          </div>
          <div class="bchips" id="bombChips" role="group" aria-label="Quick bomb counts">
            <button class="bchip" type="button" data-bombs="1">1</button>
            <button class="bchip on" type="button" data-bombs="3">3</button>
            <button class="bchip" type="button" data-bombs="5">5</button>
            <button class="bchip" type="button" data-bombs="10">10</button>
            <button class="bchip" type="button" data-bombs="15">15</button>
            <button class="bchip" type="button" data-bombs="20">20</button>
            <button class="bchip" type="button" data-bombs="24">24</button>
          </div>
          <div class="odds-row" aria-label="Multipliers for this bomb count">
            <div class="odd"><div class="ok">1ST GEM</div><div class="ov" id="oddFirst">—</div></div>
            <div class="odd"><div class="ok" id="oddMidK">11 GEMS</div><div class="ov" id="oddMid">—</div></div>
            <div class="odd"><div class="ok">FULL CLEAR</div><div class="ov" id="oddClear">—</div></div>
          </div>
        </div>

        <div class="mines-stake">
          <label class="flabel" for="minesStake">STAKE</label>
          <div class="stake-row">
            <div class="stake-input-wrap"><span class="cur">__SYM__</span><input id="minesStake" type="number" inputmode="decimal" min="1" step="1" value="10" /></div>
          </div>
          <div class="chips" data-chips-for="minesStake">
            <button class="chip" type="button" data-amt="5">5</button>
            <button class="chip" type="button" data-amt="10">10</button>
            <button class="chip" type="button" data-amt="25">25</button>
            <button class="chip" type="button" data-amt="50">50</button>
            <button class="chip" type="button" data-amt="100">100</button>
          </div>
        </div>

        <div style="height:12px"></div>
        <button class="btn btn-green" id="minesAction" type="button">Start Round</button>
        <div class="status" id="minesStatus" role="status"></div>

        <div class="history">
          <h3>ROUND HISTORY</h3>
          <ul id="minesHistory"><li class="empty">No rounds yet — your results will show here.</li></ul>
        </div>`;
const CP_SCENE_MINES = "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D'http://www.w3.org/2000/svg'%20viewBox%3D'0%200%20400%20520'%20preserveAspectRatio%3D'xMidYMid%20slice'%3E%3Cdefs%3E%3ClinearGradient%20id%3D'b'%20x1%3D'0'%20y1%3D'0'%20x2%3D'0'%20y2%3D'1'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%230d1510'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%2305080a'/%3E%3C/linearGradient%3E%3CradialGradient%20id%3D'g'%20cx%3D'.5'%20cy%3D'.1'%20r%3D'.85'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%2378e6aa'%20stop-opacity%3D'.2'/%3E%3Cstop%20offset%3D'.55'%20stop-color%3D'%2378e6aa'%20stop-opacity%3D'.05'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%2378e6aa'%20stop-opacity%3D'0'/%3E%3C/radialGradient%3E%3CradialGradient%20id%3D'd'%20cx%3D'.5'%20cy%3D'.5'%20r%3D'.5'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%23000000'%20stop-opacity%3D'.42'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%23000000'%20stop-opacity%3D'0'/%3E%3C/radialGradient%3E%3CradialGradient%20id%3D'v'%20cx%3D'.5'%20cy%3D'.44'%20r%3D'.78'%3E%3Cstop%20offset%3D'.58'%20stop-color%3D'%23000000'%20stop-opacity%3D'0'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%23000000'%20stop-opacity%3D'.52'/%3E%3C/radialGradient%3E%3C/defs%3E%3Crect%20width%3D'400'%20height%3D'520'%20fill%3D'url(%23b)'/%3E%3Cellipse%20cx%3D'60'%20cy%3D'430'%20rx%3D'95'%20ry%3D'62'%20fill%3D'url(%23d)'/%3E%3Cellipse%20cx%3D'352'%20cy%3D'118'%20rx%3D'82'%20ry%3D'92'%20fill%3D'url(%23d)'/%3E%3Cellipse%20cx%3D'322'%20cy%3D'462'%20rx%3D'112'%20ry%3D'72'%20fill%3D'url(%23d)'/%3E%3Cellipse%20cx%3D'42'%20cy%3D'92'%20rx%3D'72'%20ry%3D'52'%20fill%3D'url(%23d)'/%3E%3Cellipse%20cx%3D'205'%20cy%3D'300'%20rx%3D'130'%20ry%3D'90'%20fill%3D'url(%23d)'%20opacity%3D'.55'/%3E%3Cpath%20d%3D'M30%20196%20l17%2025%20l-8%2022%20M362%20296%20l-13%2020%20l9%2019%20M196%20478%20l11%2018%20M84%2060%20l14%2015%20l-5%2016'%20stroke%3D'%23000000'%20stroke-opacity%3D'.35'%20stroke-width%3D'1.5'%20fill%3D'none'/%3E%3Crect%20width%3D'400'%20height%3D'520'%20fill%3D'url(%23g)'/%3E%3Crect%20x%3D'7'%20y%3D'7'%20width%3D'386'%20height%3D'506'%20fill%3D'none'%20stroke%3D'%23b08d57'%20stroke-opacity%3D'.3'%20stroke-width%3D'2'/%3E%3Crect%20x%3D'13'%20y%3D'13'%20width%3D'374'%20height%3D'494'%20fill%3D'none'%20stroke%3D'%23b08d57'%20stroke-opacity%3D'.12'%20stroke-width%3D'1'/%3E%3Cg%20fill%3D'%23c8a25f'%20opacity%3D'.42'%3E%3Ccircle%20cx%3D'21'%20cy%3D'21'%20r%3D'3'/%3E%3Ccircle%20cx%3D'379'%20cy%3D'21'%20r%3D'3'/%3E%3Ccircle%20cx%3D'21'%20cy%3D'499'%20r%3D'3'/%3E%3Ccircle%20cx%3D'379'%20cy%3D'499'%20r%3D'3'/%3E%3C/g%3E%3Crect%20width%3D'400'%20height%3D'520'%20fill%3D'url(%23v)'/%3E%3C/svg%3E";
/* ---------- Mines : artifact port (real money) ---------- */
const cpMines={ TOTAL:25, EDGE:0.97, bombs:3, active:false, found:0, stake:10, roundId:null, srvMult:1, srvPot:0, tiles:[], bombSet:{}, rounds:0, busy:false };
const cpGemSVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 7h20l9 11-19 24L5 18z" fill="#F2C230"/><path d="M5 18h38L24 42z" fill="#F2C230"/><path d="M14 7h20l5 11H9z" fill="#1F1F1F"/><path d="M9 18h30L24 42z" fill="#F2C230" opacity="0.55"/><path d="M24 7l-5 11 5 24 5-24z" fill="#161616" opacity="0.5"/><path d="M14 7L9 18l10 0z" fill="#F2C230" opacity="0.8"/><path d="M34 7l5 11-10 0z" fill="#F2C230" opacity="0.65"/><path d="M37.5 2.5l1.1 2.9 2.9 1.1-2.9 1.1-1.1 2.9-1.1-2.9-2.9-1.1 2.9-1.1z" fill="#ffffff"/><path d="M10 26l0.8 2.1 2.1 0.8-2.1 0.8-0.8 2.1-0.8-2.1-2.1-0.8 2.1-0.8z" fill="#161616" opacity="0.9"/></svg>`;
const cpBombSVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><radialGradient id="mbBody" cx="0.35" cy="0.3" r="0.85"><stop offset="0" stop-color="#a8b0b8"/><stop offset="0.28" stop-color="#59616a"/><stop offset="0.58" stop-color="#26292f"/><stop offset="0.85" stop-color="#0e1013"/><stop offset="1" stop-color="#04060a"/></radialGradient><linearGradient id="mbMetal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c7ccd1"/><stop offset="0.5" stop-color="#6d747c"/><stop offset="1" stop-color="#33373c"/></linearGradient><radialGradient id="mbGlow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff3b0"/><stop offset="0.35" stop-color="#ffcf4d" stop-opacity="0.9"/><stop offset="0.7" stop-color="#ff7a26" stop-opacity="0.45"/><stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/></radialGradient><radialGradient id="mbSpec" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs><ellipse cx="23" cy="42.5" rx="11.5" ry="3" fill="#000000" opacity="0.45"/><path d="M29.5 13.5 C32 8.5 36 7.5 39.5 6.5" fill="none" stroke="#caa25e" stroke-width="2.3" stroke-linecap="round"/><path d="M29.5 13.5 C32 8.5 36 7.5 39.5 6.5" fill="none" stroke="#7a5a24" stroke-width="0.8" stroke-linecap="round" opacity="0.7"/><rect x="25.8" y="11.8" width="6.4" height="5.6" rx="1.6" fill="url(#mbMetal)" stroke="#101216" stroke-width="0.7"/><circle cx="23" cy="27.5" r="13.5" fill="url(#mbBody)"/><path d="M33.5 36.5 A13.5 13.5 0 0 1 36.2 25" fill="none" stroke="#ffb37a" stroke-width="1.6" stroke-linecap="round" opacity="0.5"/><ellipse cx="17.2" cy="20.4" rx="5.2" ry="3.1" fill="url(#mbSpec)" transform="rotate(-24 17.2 20.4)"/><circle cx="15.4" cy="18.6" r="1.5" fill="#ffffff" opacity="0.9"/><g class="spark-g"><circle cx="40.5" cy="5.8" r="6.5" fill="url(#mbGlow)"/><path d="M40.5 0.8 l1.3 3.4 3.4 1.3 -3.4 1.3 -1.3 3.4 -1.3 -3.4 -3.4 -1.3 3.4 -1.3z" fill="#ffe066"/><circle cx="40.5" cy="5.5" r="1.4" fill="#fff8d6"/></g></svg>`;
function cpMinesStatus(txt, kind){
  const el=document.getElementById('minesStatus'); if(!el) return;
  if(!txt){ el.textContent=''; el.className='status'; return; }
  el.textContent=txt; el.className='status show '+(kind||'info');
}
function cpMinesMultFor(n){
  if(n<=0) return 1;
  let m=1;
  for(let i=0;i<n;i++) m*=(cpMines.TOTAL-i)/(cpMines.TOTAL-cpMines.bombs-i);
  return m*cpMines.EDGE;
}
function cpMinesFmtMult(v){
  if(v>=1000) return v.toLocaleString('en-US',{maximumFractionDigits:0})+'x';
  if(v>=100) return v.toFixed(1)+'x';
  return v.toFixed(2)+'x';
}
function cpMinesUpdateImpact(){
  const safe=cpMines.TOTAL-cpMines.bombs;
  const first=cpMinesMultFor(1), max=cpMinesMultFor(safe), midN=Math.max(1,Math.floor(safe/2));
  const f=document.getElementById('oddFirst'), k=document.getElementById('oddMidK'), m=document.getElementById('oddMid'), c=document.getElementById('oddClear');
  if(f) f.textContent=cpMinesFmtMult(first);
  if(k) k.textContent=midN+(midN===1?' GEM':' GEMS');
  if(m) m.textContent=cpMinesFmtMult(cpMinesMultFor(midN));
  if(c) c.textContent=cpMinesFmtMult(max);
}
function cpMinesStats(){
  const safe=cpMines.TOTAL-cpMines.bombs;
  const f=document.getElementById('minesFound'), m=document.getElementById('minesMult'), n=document.getElementById('minesNext'), p=document.getElementById('minesPay');
  if(f) f.textContent=cpMines.found+' / '+safe;
  if(m) m.textContent=(cpMines.active?cpMines.srvMult:(cpMines.found>0?cpMinesMultFor(cpMines.found):1)).toFixed(2)+'x';
  if(n) n.textContent=(cpMines.active&&cpMines.found<safe)?cpMinesMultFor(cpMines.found+1).toFixed(2)+'x':'—';
  if(p) p.textContent=cpMines.active?casFmt(cpMines.srvPot):casFmt(0);
  const btn=document.getElementById('minesAction');
  if(btn){
    if(cpMines.active){ btn.textContent=cpMines.found>0?('Cash Out '+casFmt(cpMines.srvPot)):'Cash Out (pick a tile first)'; btn.disabled=cpMines.found===0; }
    else { btn.textContent='Start Round'; btn.disabled=false; }
    btn.className='btn btn-green';
  }
  cpMinesUpdateImpact();
}
function cpMinesBuildGrid(){
  const grid=document.getElementById('minesGrid'); if(!grid) return;
  grid.innerHTML=''; cpMines.tiles=[];
  for(let i=0;i<cpMines.TOTAL;i++){
    const b=document.createElement('button');
    b.type='button'; b.className='tile'; b.disabled=true;
    b.setAttribute('aria-label','Tile '+(i+1));
    b.addEventListener('click', ()=>cpMinesReveal(i));
    grid.appendChild(b); cpMines.tiles.push(b);
  }
}
function cpMinesSetBombs(n){
  cpMines.bombs=Math.max(1,Math.min(24,n));
  const c=document.getElementById('bombCount'); if(c) c.textContent=cpMines.bombs;
  document.querySelectorAll('.bchip').forEach(ch=>ch.classList.toggle('on', parseInt(ch.getAttribute('data-bombs'),10)===cpMines.bombs));
  if(!cpMines.active){ cpMines.found=0; cpMinesStats(); }
}
function cpMinesSetPickerEnabled(on){
  const mn=document.getElementById('bombMinus'), pl=document.getElementById('bombPlus');
  if(mn) mn.disabled=!on; if(pl) pl.disabled=!on;
  document.querySelectorAll('.bchip').forEach(ch=>{ ch.disabled=!on; });
  const pk=document.getElementById('bombPicker'); if(pk) pk.classList.toggle('off', !on);
}
function cpMinesEndRound(){
  cpMines.active=false;
  cpMinesSetPickerEnabled(true);
  const st=document.getElementById('minesStake'); if(st) st.disabled=false;
  cpMinesStats();
}
function cpMinesRevealAllBombs(hitIdx){
  cpMines.tiles.forEach((t,i)=>{
    t.disabled=true;
    if(cpMines.bombSet[i]){ t.innerHTML=cpBombSVG; t.className='tile reveal '+(i===hitIdx?'bomb-hit':'bomb-shown'); t.style.color=i===hitIdx?'var(--red)':'var(--muted)'; }
    else if(!t.classList.contains('safe')){ t.className='tile untouched-dim'; }
  });
}
function cpMinesHistAdd(text, won, amountText){
  const el=document.getElementById('minesHistory'); if(!el) return;
  if(cpMines.rounds===0) el.innerHTML='';
  cpMines.rounds++;
  const li=document.createElement('li');
  const left=document.createElement('span'); left.textContent=text;
  const right=document.createElement('span'); right.className='r '+(won?'w':'l'); right.textContent=amountText;
  li.appendChild(left); li.appendChild(right);
  el.insertBefore(li, el.firstChild);
  while(el.children.length>8) el.removeChild(el.lastChild);
}
function cpMinesHistRender(list){
  const el=document.getElementById('minesHistory'); if(!el) return;
  if(!list.length) return;
  const rows=list.slice(0,8).map(it=>{
    const bombs=it.bombCount!=null?it.bombCount:(it.bombs!=null?it.bombs:cpMines.bombs);
    const gems=it.diamondsFound!=null?it.diamondsFound:(it.gemsFound!=null?it.gemsFound:(it.gems||0));
    const res=String(it.result||it.outcome||'').toUpperCase();
    const stake=Number(it.stake||0), payout=Number(it.payout||0);
    const won=it.won!=null?!!it.won:(payout>stake);
    let text;
    if(res.indexOf('AUTO_WIN')>=0||res==='CLEAR'||res==='CLEARED'||res==='WIN') text=bombs+' bombs · board cleared';
    else if(res.indexOf('CASH')>=0) text=bombs+' bombs · cashed at '+gems+' gems';
    else text=bombs+' bombs · '+gems+' gems found';
    const amt=won?('+'+casFmt(payout-stake)+' (paid '+casFmt(payout)+')'):('−'+casFmt(stake));
    return `<li><span>${text}</span><span class="r ${won?'w':'l'}">${amt}</span></li>`;
  }).join('');
  if(rows) el.innerHTML=rows;
}
function casMinesGame(){
  const sym=casIsNG()?'₦':'GH₵';
  setTimeout(()=>casMinesInit(),0);
  return `<div class="cas-page"><div class="cas-inner">${casTop('Mines')}
  <div class="cas-port">
  ${CP_MINES_PANEL.replace(/__SYM__/g, sym)}
  </div></div></div>`;
}
async function casMinesInit(){
  // fresh page state: never resume a half-finished round from a previous visit
  cpMines.active=false; cpMines.found=0; cpMines.roundId=null; cpMines.srvMult=1; cpMines.srvPot=0;
  cpMines.bombSet={}; cpMines.busy=false; cpMines.rounds=0;
  casWalletBal();
  cpMountScene('sceneMines', CP_SCENE_MINES);
  cpMinesBuildGrid();
  const mn=document.getElementById('bombMinus'), pl=document.getElementById('bombPlus');
  if(mn) mn.addEventListener('click', ()=>{ if(!cpMines.active) cpMinesSetBombs(cpMines.bombs-1); });
  if(pl) pl.addEventListener('click', ()=>{ if(!cpMines.active) cpMinesSetBombs(cpMines.bombs+1); });
  document.querySelectorAll('.bchip').forEach(ch=>ch.addEventListener('click', ()=>{ if(!cpMines.active) cpMinesSetBombs(parseInt(ch.getAttribute('data-bombs'),10)); }));
  const st=document.getElementById('minesStake');
  if(st) st.addEventListener('input', cpMinesUpdateImpact);
  document.querySelectorAll('[data-chips-for="minesStake"] .chip').forEach(ch=>ch.addEventListener('click', ()=>{ if(st){ st.value=ch.getAttribute('data-amt'); st.dispatchEvent(new Event('input')); } }));
  const btn=document.getElementById('minesAction');
  if(btn) btn.addEventListener('click', cpMinesAction);
  cpMinesSetBombs(3);
  try{
    const h=await BAPI.call('/api/games/mines/history?limit=20');
    cpMinesHistRender(Array.isArray(h)?h:(h.history||[]));
  }catch(e){}
}
async function cpMinesAction(){
  if(!cpMines.active){ await cpMinesStart(); return; }
  if(cpMines.found===0) return;
  await cpMinesCashout();
}
async function cpMinesStart(){
  const st=document.getElementById('minesStake');
  const v=st?parseFloat(st.value||'0'):0;
  if(!(v>=1)){ cpMinesStatus('Enter a stake of at least 1','info'); return; }
  cpMines.stake=v;
  let r;
  try{ r=await BAPI.call('/api/games/mines/start',{method:'POST',body:{stake:v, bombCount:cpMines.bombs}}); }
  catch(e){ cpMinesStatus(e.message||'Could not start round','info'); return; }
  cpMines.roundId=r.roundId; cpMines.found=0; cpMines.active=true; cpMines.bombSet={};
  cpMines.srvMult=Number(r.multiplier||1); cpMines.srvPot=Number(r.potentialPayout||v);
  if(r.walletBalance!=null) casBalSet(r.walletBalance);
  cpMinesBuildGrid();
  cpMines.tiles.forEach(t=>{ t.disabled=false; });
  cpMinesSetPickerEnabled(false);
  if(st) st.disabled=true;
  cpMinesStatus('Round live — '+cpMines.bombs+' bombs hidden. Tap tiles to reveal gems, cash out any time.','info');
  cpMinesStats();
}
async function cpMinesReveal(idx){
  if(!cpMines.active||cpMines.busy) return;
  const t=cpMines.tiles[idx]; if(!t||t.disabled) return;
  cpMines.busy=true;
  let r;
  try{ r=await BAPI.call('/api/games/mines/reveal',{method:'POST',body:{roundId:cpMines.roundId, tileIdx:idx}}); }
  catch(e){ cpMinesStatus(e.message||'Reveal failed','info'); cpMines.busy=false; return; }
  cpMines.busy=false;
  if(r.result==='SAFE'){
    t.innerHTML=cpGemSVG; t.className='tile safe reveal'; t.disabled=true;
    cpMines.found=Number(r.diamondsFound!=null?r.diamondsFound:cpMines.found+1);
    cpMines.srvMult=Number(r.multiplier||cpMines.srvMult); cpMines.srvPot=Number(r.potentialPayout||cpMines.srvPot);
    cpMinesStats();
  } else if(r.result==='BOMB'){
    cpMines.bombSet={}; (r.bombPositions||[]).forEach(b=>{ cpMines.bombSet[b]=true; });
    cpMines.bombSet[idx]=true; // the tile just hit is a bomb by definition, even if a server omits it
    cpMinesRevealAllBombs(idx);
    const grid=document.getElementById('minesGrid');
    const sceneEl=grid?grid.parentNode:null;
    if(sceneEl){ sceneEl.classList.remove('scene-shake'); void sceneEl.offsetWidth; sceneEl.classList.add('scene-shake'); setTimeout(()=>sceneEl.classList.remove('scene-shake'),500); }
    if(r.newBalance!=null) casBalSet(r.newBalance);
    cpMinesStatus('Boom — that tile was a bomb. Stake of '+casFmt(cpMines.stake)+' lost after '+cpMines.found+' safe tile'+(cpMines.found===1?'':'s')+'.','lose');
    cpMinesHistAdd(cpMines.bombs+' bombs · '+cpMines.found+' gems found', false, '−'+casFmt(cpMines.stake));
    cpMinesEndRound();
  } else if(r.result==='AUTO_WIN'){
    cpMines.found=cpMines.TOTAL-cpMines.bombs;
    const payout=Number(r.payout||0), m=Number(r.multiplier||cpMinesMultFor(cpMines.found));
    cpMines.tiles.forEach(x=>{ x.disabled=true; });
    if(r.newBalance!=null) casBalSet(r.newBalance);
    cpMinesStatus('Board cleared — every safe tile found. Auto-win at the max multiplier '+m.toFixed(2)+'x: paid '+casFmt(payout)+'.','win');
    cpMinesHistAdd(cpMines.bombs+' bombs · board cleared', true, '+'+casFmt(payout-cpMines.stake)+' (paid '+casFmt(payout)+')');
    cpMinesEndRound();
  }
}
async function cpMinesCashout(){
  if(!cpMines.active||cpMines.busy) return;
  cpMines.busy=true;
  let r;
  try{ r=await BAPI.call('/api/games/mines/cashout',{method:'POST',body:{roundId:cpMines.roundId}}); }
  catch(e){ cpMinesStatus(e.message||'Cash out failed','info'); cpMines.busy=false; return; }
  cpMines.busy=false;
  const m=Number(r.multiplier!=null?r.multiplier:cpMinesMultFor(cpMines.found));
  const payout=Number(r.payout||0);
  cpMines.tiles.forEach((t,i)=>{
    t.disabled=true;
    if((r.bombPositions||[]).indexOf(i)>=0){ t.innerHTML=cpBombSVG; t.className='tile bomb-shown'; t.style.color='var(--muted)'; }
  });
  if(r.newBalance!=null) casBalSet(r.newBalance);
  cpMinesStatus('Cashed out at '+m.toFixed(2)+'x after '+cpMines.found+' gem'+(cpMines.found===1?'':'s')+' — paid '+casFmt(payout)+'.','win');
  momoCashPop('Cashout', payout);
  cpMinesHistAdd(cpMines.bombs+' bombs · cashed at '+cpMines.found+' gems', true, '+'+casFmt(payout-cpMines.stake)+' (paid '+casFmt(payout)+')');
  cpMinesEndRound();
}

/* ---------- Car Crash (shared Aviator rounds) ---------- */
const CP_CRASH_PANEL = `<div class="crash-stage" id="crashStage">
          <div class="scene-bg" id="sceneCrash"></div>
          <div class="crash-top">
            <div>
              <div class="crash-mult" id="crashMult">1.00x</div>
              <div class="crash-phase" id="crashPhase"><span class="dot"></span><span id="crashPhaseText">WAITING — PLACE YOUR BET</span></div>
            </div>
            <div class="waitbar" id="waitBar">
              <div class="track"><div class="fill" id="waitFill"></div></div>
              <div class="secs" id="waitSecs">6.0s</div>
            </div>
          </div>
          <div class="road-zone" id="roadZone">
            <div class="skyline" id="skyline"></div>
            <div id="scenery"></div>
            <div id="traffic"></div>
            <svg class="start-flag" viewBox="0 0 22 30" aria-hidden="true">
              <rect x="2" y="2" width="2.5" height="27" fill="#8b9296"/>
              <g><rect x="4.5" y="2" width="15" height="10" fill="#222"/><rect x="4.5" y="2" width="5" height="5" fill="#fff"/><rect x="9.5" y="7" width="5" height="5" fill="#fff"/><rect x="14.5" y="2" width="5" height="5" fill="#fff"/></g>
            </svg>
            <div class="road"><div class="road-dashes" id="roadDashes"></div></div>
            <div id="bumps"></div>
            <div class="barrier" id="barrier"><div class="barrier-board"></div><div class="barrier-posts"><i></i><i></i></div></div>
            <div class="car-shadow" id="carShadow"></div>
            <div class="car-wrap" id="carWrap">
              <div class="speedlines" id="speedLines"><i></i><i></i><i></i></div>
              <div id="carHolder">
              <svg viewBox="0 0 170 80" aria-hidden="true">
                <defs>
                  <linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stop-color="#F2C230"/><stop offset="0.45" stop-color="#F2C230"/>
                    <stop offset="1" stop-color="#E10600"/>
                  </linearGradient>
                  <linearGradient id="carGlass" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stop-color="#bfe6f7"/><stop offset="1" stop-color="#5e93b5"/>
                  </linearGradient>
                </defs>
                <g id="smoke" opacity="0">
                  <circle cx="8" cy="52" r="4.5" fill="#c3cbc3"/>
                  <circle cx="1" cy="47" r="6.5" fill="#d5dbd5"/>
                </g>
                <!-- rear spoiler -->
                <rect x="10" y="29" width="20" height="4" rx="2" fill="#E10600"/>
                <path d="M14 33 l3 5.5 M26 33 l-1.5 5.5" stroke="#E10600" stroke-width="3"/>
                <!-- body : nose points RIGHT -->
                <path d="M14 56 L18 42 Q20 36.5 31 35 L49 32 L66 15.5 Q71 11 80 11 L104 11 Q112 11 118 17 L131 29.5 L148 32.5 Q158 34.5 158 44 L158 56 Q158 60 153 60 L145 60 A17.5 17.5 0 0 0 110 60 L56 60 A17.5 17.5 0 0 0 21 60 L18 60 Q14 60 14 56 Z" fill="url(#carBody)"/>
                <path d="M70 16.5 L82 16.5 L82 28.5 L54 28.5 Z" fill="url(#carGlass)"/>
                <path d="M87 16.5 L102 16.5 Q108 16.5 112.5 20.5 L122 28.5 L87 28.5 Z" fill="url(#carGlass)"/>
                <path d="M22 44 Q70 38 150 42" stroke="rgba(255,255,255,0.35)" stroke-width="2.4" fill="none"/>
                <rect x="18" y="47" width="138" height="3.6" fill="#E10600" opacity="0.65"/>
                <path d="M96 31 L96 59" stroke="#E10600" stroke-width="1.6" opacity="0.55"/>
                <rect x="100" y="40" width="9" height="3" rx="1.5" fill="#E10600"/>
                <rect x="146" y="37" width="9" height="5" rx="2.4" fill="#ffe066"/>
                <rect x="15.5" y="37" width="6" height="5" rx="2.2" fill="#ff5b47"/>
                <rect x="4" y="54" width="11" height="4.6" rx="2" fill="#565d60"/>
                <g id="wheelF">
                  <circle cx="127.5" cy="60" r="14.5" fill="#14161a"/>
                  <circle cx="127.5" cy="60" r="8" fill="#9aa79d"/>
                  <path d="M127.5 52.5 V67.5 M120 60 H135 M122.2 54.8 L132.8 65.2 M132.8 54.8 L122.2 65.2" stroke="#454c46" stroke-width="2.1"/>
                  <circle cx="127.5" cy="60" r="2.6" fill="#2c332d"/>
                </g>
                <g id="wheelR">
                  <circle cx="38.5" cy="60" r="14.5" fill="#14161a"/>
                  <circle cx="38.5" cy="60" r="8" fill="#9aa79d"/>
                  <path d="M38.5 52.5 V67.5 M31 60 H46 M33.2 54.8 L43.8 65.2 M43.8 54.8 L33.2 65.2" stroke="#454c46" stroke-width="2.1"/>
                  <circle cx="38.5" cy="60" r="2.6" fill="#2c332d"/>
                </g>
              </svg>
              </div>
            </div>
            <div id="debris"></div>
            <div class="crash-flash" id="crashFlash"></div>
            <div class="crash-msg" id="crashMsg"></div>
          </div>
        </div>

        <div class="mybet" id="myBet"></div>

        <div style="height:12px"></div>
        <label class="flabel" for="crashStake">STAKE</label>
        <div class="stake-row">
          <div class="stake-input-wrap"><span class="cur">__SYM__</span><input id="crashStake" type="number" inputmode="decimal" min="1" step="1" value="10" /></div>
        </div>
        <div class="chips" data-chips-for="crashStake">
          <button class="chip" type="button" data-amt="5">5</button>
          <button class="chip" type="button" data-amt="10">10</button>
          <button class="chip" type="button" data-amt="25">25</button>
          <button class="chip" type="button" data-amt="50">50</button>
          <button class="chip" type="button" data-amt="100">100</button>
        </div>

        <div style="height:12px"></div>
        <div class="auto-console" id="autoConsole">
          <div class="auto-head">
            <div>
              <div class="auto-title">AUTO CASH OUT</div>
              <div class="auto-note" id="autoNote">Off — you cash out by hand.</div>
            </div>
            <button class="switch" id="autoToggle" type="button" role="switch" aria-checked="false" aria-label="Auto cash out">
              <span class="switch-knob"></span>
            </button>
          </div>
          <div class="auto-body" id="autoBody">
            <div class="auto-body-in">
              <div class="auto-stepper" role="group" aria-label="Auto cash out target">
                <button type="button" id="autoMinus" aria-label="Lower target">−</button>
                <div class="auto-val"><span class="n" id="autoVal">2.00</span><span class="x">x</span></div>
                <button type="button" id="autoPlus" aria-label="Raise target">+</button>
              </div>
              <div class="auto-presets" id="autoChips" role="group" aria-label="Quick targets">
                <button class="chip" type="button" data-auto="1.5">1.50x</button>
                <button class="chip" type="button" data-auto="2">2.00x</button>
                <button class="chip" type="button" data-auto="3">3.00x</button>
                <button class="chip" type="button" data-auto="5">5.00x</button>
                <button class="chip" type="button" data-auto="10">10.00x</button>
              </div>
            </div>
          </div>
        </div>

        <div style="height:14px"></div>
        <button class="btn btn-green" id="crashAction" type="button">Place Bet</button>
        <div class="status" id="crashStatus" role="status"></div>

        <div class="history">
          <h3>RECENT CRASH POINTS</h3>
          <div class="crash-history" id="crashHistory"><span class="none">No rounds finished yet.</span></div>
        </div>`;
const CP_SCENE_CRASH = "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D'http://www.w3.org/2000/svg'%20viewBox%3D'0%200%20430%20300'%20preserveAspectRatio%3D'xMidYMid%20slice'%3E%3Cdefs%3E%3ClinearGradient%20id%3D'sky'%20x1%3D'0'%20y1%3D'0'%20x2%3D'0'%20y2%3D'1'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%231f2739'/%3E%3Cstop%20offset%3D'.42'%20stop-color%3D'%2338303c'/%3E%3Cstop%20offset%3D'.68'%20stop-color%3D'%235c4128'/%3E%3Cstop%20offset%3D'.85'%20stop-color%3D'%237a5636'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%236b4a2c'/%3E%3C/linearGradient%3E%3CradialGradient%20id%3D'sun'%20cx%3D'.3'%20cy%3D'.76'%20r%3D'.55'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%23ffb45e'%20stop-opacity%3D'.5'/%3E%3Cstop%20offset%3D'.7'%20stop-color%3D'%23ffb45e'%20stop-opacity%3D'0'/%3E%3C/radialGradient%3E%3CradialGradient%20id%3D'pool'%20cx%3D'.5'%20cy%3D'.5'%20r%3D'.5'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%23ffd68f'%20stop-opacity%3D'.17'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%23ffd68f'%20stop-opacity%3D'0'/%3E%3C/radialGradient%3E%3CradialGradient%20id%3D'halo'%20cx%3D'.5'%20cy%3D'.5'%20r%3D'.5'%3E%3Cstop%20offset%3D'0'%20stop-color%3D'%23f2ead2'%20stop-opacity%3D'.5'/%3E%3Cstop%20offset%3D'1'%20stop-color%3D'%23f2ead2'%20stop-opacity%3D'0'/%3E%3C/radialGradient%3E%3C/defs%3E%3Crect%20width%3D'430'%20height%3D'300'%20fill%3D'url(%23sky)'/%3E%3Crect%20width%3D'430'%20height%3D'300'%20fill%3D'url(%23sun)'/%3E%3Cg%20fill%3D'%23ffffff'%20opacity%3D'.32'%3E%3Ccircle%20cx%3D'40'%20cy%3D'30'%20r%3D'1.1'/%3E%3Ccircle%20cx%3D'122'%20cy%3D'17'%20r%3D'.9'/%3E%3Ccircle%20cx%3D'248'%20cy%3D'25'%20r%3D'1'/%3E%3Ccircle%20cx%3D'312'%20cy%3D'46'%20r%3D'.8'/%3E%3Ccircle%20cx%3D'82'%20cy%3D'54'%20r%3D'.8'/%3E%3Ccircle%20cx%3D'196'%20cy%3D'38'%20r%3D'.7'/%3E%3C/g%3E%3Ccircle%20cx%3D'384'%20cy%3D'38'%20r%3D'26'%20fill%3D'url(%23halo)'/%3E%3Ccircle%20cx%3D'384'%20cy%3D'38'%20r%3D'11.5'%20fill%3D'%23e9e2cd'%20opacity%3D'.92'/%3E%3Ccircle%20cx%3D'380'%20cy%3D'35'%20r%3D'2.4'%20fill%3D'%23cfc5a8'%20opacity%3D'.6'/%3E%3Cpath%20d%3D'M0%20214%20L58%20214%20L69%20190%20L148%20190%20L160%20214%20L238%20214%20L250%20198%20L328%20198%20L340%20214%20L430%20214%20L430%20300%20L0%20300%20Z'%20fill%3D'%23241a12'%20opacity%3D'.85'/%3E%3Crect%20y%3D'208'%20width%3D'430'%20height%3D'3'%20fill%3D'%23ffb45e'%20opacity%3D'.22'/%3E%3Cpath%20d%3D'M0%20240%20L88%20240%20L102%20220%20L208%20220%20L222%20240%20L430%20240%20L430%20300%20L0%20300%20Z'%20fill%3D'%23150e08'/%3E%3Cellipse%20cx%3D'142'%20cy%3D'272'%20rx%3D'172'%20ry%3D'21'%20fill%3D'url(%23pool)'/%3E%3Crect%20y%3D'262'%20width%3D'430'%20height%3D'38'%20fill%3D'%2320180f'/%3E%3Cg%20fill%3D'%23ffe9bb'%20opacity%3D'.06'%3E%3Ccircle%20cx%3D'36'%20cy%3D'276'%20r%3D'1.6'/%3E%3Ccircle%20cx%3D'128'%20cy%3D'286'%20r%3D'1.3'/%3E%3Ccircle%20cx%3D'238'%20cy%3D'272'%20r%3D'1.5'/%3E%3Ccircle%20cx%3D'330'%20cy%3D'288'%20r%3D'1.2'/%3E%3Ccircle%20cx%3D'398'%20cy%3D'278'%20r%3D'1.4'/%3E%3C/g%3E%3Cg%20fill%3D'%23000000'%20opacity%3D'.28'%3E%3Ccircle%20cx%3D'86'%20cy%3D'282'%20r%3D'1.7'/%3E%3Ccircle%20cx%3D'196'%20cy%3D'290'%20r%3D'1.4'/%3E%3Ccircle%20cx%3D'292'%20cy%3D'280'%20r%3D'1.6'/%3E%3Ccircle%20cx%3D'356'%20cy%3D'292'%20r%3D'1.3'/%3E%3C/g%3E%3C/svg%3E";
/* ---------- Car Crash : artifact port (shared Aviator rounds) ---------- */
const cpCrash={ gen:0, hash:null, phase:'WAITING', mult:1, anchorMult:1, anchorT:0, bet:null, betAmt:0, betLive:false, cashedAt:0, autoOn:false, autoVal:2, busy:false, histCount:0, lastNow:0, scrollX:0, wheelDeg:0, carY:0, suspV:0, carRot:0, bumps:[], nextBumpAt:0, traffic:[], nextTrafficAt:0, lamps:[], nextLampAt:0, barrierShown:false, impacted:false, crashPoint:1, lastCar:-1 };
const cpCrashDrag={ down:false, startX:0, startL:0 };
let cpSmoke=null, cpWheelF=null, cpWheelR=null;
const cpSMOKE = '<g id="smoke" opacity="0"><circle cx="9" cy="52" r="4.5" fill="#c9d1c9"/><circle cx="2" cy="47" r="6.5" fill="#dde3dd"/></g>';
const cpGLASS_DEF = '<linearGradient id="carGlass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfeaf7"/><stop offset="1" stop-color="#5e93b5"/></linearGradient>';
const cpCARS = [
          { /* stunt coupe — emerald */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F2C230"/><stop offset="0.45" stop-color="#E10600"/><stop offset="1" stop-color="#E10600"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<rect x="9" y="26.5" width="21" height="4" rx="2" fill="#E10600"/><path d="M13.5 30.5 l2.5 4.5 M25.5 30.5 l-1.5 4.5" stroke="#E10600" stroke-width="3"/>'
              + '<path d="M13 56 L15 42 Q16 36 27 34.5 L45 30.5 L64 13 Q70 8 80 8 L100 8 Q110 8 117 15 L128 27 L148 30.5 Q159 32.5 159.5 43 L159.5 55 Q159.5 60 154 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L16.5 60 Q13 60 13 56 Z" fill="url(#carBody)"/>'
              + '<path d="M86 14.5 L100 14.5 Q106 14.5 111 19.5 L120 27.5 L86 27.5 Z" fill="url(#carGlass)"/>'
              + '<path d="M57 27.5 L69 14.5 L82 14.5 L82 27.5 Z" fill="url(#carGlass)"/>'
              + '<path d="M20 42 Q70 36 150 40" stroke="rgba(255,255,255,0.32)" stroke-width="2.4" fill="none"/>'
              + '<rect x="18" y="47" width="138" height="3.4" fill="#E10600" opacity="0.6"/>'
              + '<path d="M94 29 L94 59" stroke="#E10600" stroke-width="1.6" opacity="0.5"/>'
              + '<rect x="99" y="39" width="9" height="3" rx="1.5" fill="#E10600"/>'
              + '<rect x="147" y="36" width="10" height="5.4" rx="2.6" fill="#ffe9a8"/>'
              + '<rect x="13.5" y="36" width="6" height="5" rx="2.2" fill="#ff5142"/>'
              + '<rect x="3" y="53" width="11" height="4.6" rx="2" fill="#565d60"/>'
          },
          { /* muscle car — deep crimson, long hood */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cf4453"/><stop offset="0.45" stop-color="#8e1f2f"/><stop offset="1" stop-color="#571019"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<rect x="9" y="34" width="15" height="3.6" rx="1.8" fill="#3d0a10"/>'
              + '<path d="M13 56 L14 41 Q15 35.5 25 34 L43 31.5 L60 14 Q65 9 74 9 L94 9 Q102 9 107 15 L114 26 L149 28.5 Q160 29.5 160 42 L160 55 Q160 60 155 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L16.5 60 Q13 60 13 56 Z" fill="url(#carBody)"/>'
              + '<rect x="120" y="23.5" width="22" height="5" rx="2.4" fill="rgba(0,0,0,0.35)"/>'
              + '<path d="M80 15 L93 15 Q99 15 103 20 L109 26 L80 26 Z" fill="url(#carGlass)"/>'
              + '<path d="M58 26 L68 15 L76 15 L76 26 Z" fill="url(#carGlass)"/>'
              + '<rect x="16" y="43" width="141" height="2.6" fill="rgba(255,255,255,0.5)"/>'
              + '<path d="M92 28 L92 59" stroke="rgba(0,0,0,0.3)" stroke-width="1.6"/>'
              + '<rect x="97" y="37" width="9" height="3" rx="1.5" fill="#2c060b"/>'
              + '<rect x="149" y="35" width="10" height="5.4" rx="2.6" fill="#ffe9a8"/>'
              + '<rect x="13.5" y="35" width="6" height="5" rx="2.2" fill="#ff5142"/>'
              + '<rect x="3" y="53" width="11" height="4.6" rx="2" fill="#565d60"/>'
          },
          { /* dune buggy — sand amber, open cage */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dcb04a"/><stop offset="0.5" stop-color="#a1711f"/><stop offset="1" stop-color="#6e4c10"/></linearGradient></defs>' + cpSMOKE
              + '<rect x="8" y="36.5" width="13" height="10" rx="2.2" fill="#3a3f42"/><path d="M10.5 40 h8 M10.5 43.5 h8" stroke="#222527" stroke-width="1.6"/>'
              + '<path d="M14 56 L16 46 Q17 41 27 40.5 L148 38 Q158 38 158.5 47 L158.5 55 Q158.5 60 153.5 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L17 60 Q14 60 14 56 Z" fill="url(#carBody)"/>'
              + '<path d="M50 38 L60 15 L98 15 L110 38" fill="none" stroke="#4a3408" stroke-width="4.6" stroke-linecap="round"/>'
              + '<rect x="66" y="26" width="12" height="12" rx="2.5" fill="#3a2c10"/>'
              + '<circle cx="98" cy="30" r="4.6" fill="none" stroke="#2c2c2c" stroke-width="2.2"/>'
              + '<path d="M24 47 H146" stroke="rgba(0,0,0,0.25)" stroke-width="2.2"/>'
              + '<rect x="152" y="45" width="11" height="5" rx="2" fill="#33383b"/>'
              + '<circle cx="150" cy="41" r="4.2" fill="#ffe9a8"/>'
              + '<rect x="14" y="41" width="5.4" height="4.6" rx="2" fill="#ff5142"/>'
              + '<rect x="2" y="50" width="10" height="4.4" rx="2" fill="#565d60"/>'
          },
          { /* pickup — steel blue, bed trails at the left */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b97c4"/><stop offset="0.5" stop-color="#2b5a86"/><stop offset="1" stop-color="#1b3c5c"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<path d="M13 56 L13 37 L63 37 L65 17 Q66 11 73 11 L94 11 Q101 11 106 17 L115 28 L148 31 Q159 33 159 44 L159 55 Q159 60 154 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L16.5 60 Q13 60 13 56 Z" fill="url(#carBody)"/>'
              + '<rect x="16.5" y="39.5" width="44" height="6.5" fill="rgba(0,0,0,0.28)"/>'
              + '<path d="M27 37 v8.5 M38 37 v8.5 M49 37 v8.5" stroke="rgba(0,0,0,0.3)" stroke-width="2"/>'
              + '<path d="M72 17.5 L92 17.5 Q98 17.5 102 22 L108.5 28 L72 28 Z" fill="url(#carGlass)"/>'
              + '<rect x="16" y="47" width="140" height="3" fill="rgba(0,0,0,0.28)"/>'
              + '<path d="M96 29 L96 59" stroke="rgba(0,0,0,0.3)" stroke-width="1.6"/>'
              + '<rect x="148" y="36" width="10" height="5.4" rx="2.6" fill="#ffe9a8"/>'
              + '<rect x="13" y="40" width="6" height="5" rx="2.2" fill="#ff5142"/>'
              + '<rect x="3" y="53" width="11" height="4.6" rx="2" fill="#565d60"/>'
          },
          { /* lowrider — deep plum, whitewalls, rear fin at the left */
            ww: true,
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a5fb0"/><stop offset="0.5" stop-color="#5b2a6e"/><stop offset="1" stop-color="#3c1a4a"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<path d="M13 40.5 L6.5 33.5 L14.5 34.5 Z" fill="#2c1138"/>'
              + '<path d="M12 56 L13 42.5 Q14 37 25 35.5 L47 32.5 L67 16 Q72 11.5 81 11.5 L99 11.5 Q107 11.5 113 18 L125 28.5 L150 31 Q160 32.5 160 43.5 L160 55 Q160 60 155 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L15.5 60 Q12 60 12 56 Z" fill="url(#carBody)"/>'
              + '<path d="M84 17.5 L98 17.5 Q104 17.5 108.5 22 L116 28.5 L84 28.5 Z" fill="url(#carGlass)"/>'
              + '<path d="M60 28.5 L71 17.5 L80 17.5 L80 28.5 Z" fill="url(#carGlass)"/>'
              + '<rect x="15" y="42" width="142" height="2.2" fill="rgba(255,255,255,0.55)"/>'
              + '<path d="M92 29 L92 59" stroke="rgba(0,0,0,0.3)" stroke-width="1.6"/>'
              + '<rect x="149" y="36" width="10" height="5.4" rx="2.6" fill="#ffe9a8"/>'
              + '<rect x="12.5" y="36" width="6" height="5" rx="2.2" fill="#ff5142"/>'
              + '<rect x="3" y="53" width="11" height="4.6" rx="2" fill="#565d60"/>'
          },
          { /* taxi — amber sedan, roof sign, checker stripe */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c230"/><stop offset="0.5" stop-color="#cf9712"/><stop offset="1" stop-color="#8f6508"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<path d="M13 56 L15 42 Q16 36 27 34.5 L45 30.5 L64 13 Q70 8 80 8 L100 8 Q110 8 117 15 L128 27 L148 30.5 Q159 32.5 159.5 43 L159.5 55 Q159.5 60 154 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L16.5 60 Q13 60 13 56 Z" fill="url(#carBody)"/>'
              + '<path d="M86 14.5 L100 14.5 Q106 14.5 111 19.5 L120 27.5 L86 27.5 Z" fill="url(#carGlass)"/>'
              + '<path d="M57 27.5 L69 14.5 L82 14.5 L82 27.5 Z" fill="url(#carGlass)"/>'
              + '<rect x="75" y="1.8" width="21" height="6.4" rx="2.4" fill="#fff3c4" stroke="#8f6508" stroke-width="1"/>'
              + '<path d="M18 44 h138" stroke="#1c1c1c" stroke-width="4" stroke-dasharray="6 6" opacity="0.8"/>'
              + '<path d="M94 29 L94 59" stroke="rgba(0,0,0,0.28)" stroke-width="1.6"/>'
              + '<rect x="99" y="39" width="9" height="3" rx="1.5" fill="#5c4303"/>'
              + '<rect x="147" y="36" width="10" height="5.4" rx="2.6" fill="#fff6cf"/>'
              + '<rect x="13.5" y="36" width="6" height="5" rx="2.2" fill="#ff5142"/>'
              + '<rect x="3" y="53" width="11" height="4.6" rx="2" fill="#565d60"/>'
          },
          { /* convertible — sunset orange, open cockpit */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0813a"/><stop offset="0.5" stop-color="#c2500f"/><stop offset="1" stop-color="#7e2f06"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<path d="M13 56 L15 43 Q16 37 27 35.8 L150 33 Q159 34 159.5 44 L159.5 55 Q159.5 60 154 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L16.5 60 Q13 60 13 56 Z" fill="url(#carBody)"/>'
              + '<path d="M52 33.5 L62 22.5 L104 22.5 L116 33.5 Z" fill="#2b1408"/>'
              + '<rect x="65" y="24.5" width="10" height="8" rx="3" fill="#5a2c10"/>'
              + '<rect x="87" y="24.5" width="10" height="8" rx="3" fill="#5a2c10"/>'
              + '<path d="M103 22.5 L118 33.5 L109.5 33.5 L99.5 23.5 Z" fill="url(#carGlass)" opacity="0.92"/>'
              + '<path d="M56 33.5 L60.5 22.5" stroke="#3a1c07" stroke-width="3.2" stroke-linecap="round"/>'
              + '<rect x="18" y="46" width="138" height="3" fill="rgba(255,255,255,0.4)"/>'
              + '<rect x="147" y="37" width="10" height="5" rx="2.5" fill="#fff0bf"/>'
              + '<rect x="13.5" y="37" width="6" height="5" rx="2.2" fill="#ff5142"/>'
              + '<rect x="3" y="53" width="11" height="4.6" rx="2" fill="#565d60"/>'
          },
          { /* minivan — teal, tall and boxy */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fa8a0"/><stop offset="0.5" stop-color="#22706e"/><stop offset="1" stop-color="#14494b"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<path d="M13 56 L13 37 L15 27 Q17 20 27 18.5 L52 15.5 L64 8 Q68 5.5 76 5.5 L104 5.5 Q112 5.5 117 12 L128 24 L149 27 Q159 29 159.5 40 L159.5 55 Q159.5 60 154 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L16.5 60 Q13 60 13 56 Z" fill="url(#carBody)"/>'
              + '<path d="M84 12 L102 12 Q108 12 112.5 17 L121 24.5 L84 24.5 Z" fill="url(#carGlass)"/>'
              + '<rect x="29" y="17" width="16" height="9.5" rx="2" fill="url(#carGlass)"/>'
              + '<rect x="49" y="15" width="15" height="10.5" rx="2" fill="url(#carGlass)"/>'
              + '<rect x="67" y="13.5" width="13" height="11" rx="2" fill="url(#carGlass)"/>'
              + '<path d="M72 26 L72 58" stroke="rgba(0,0,0,0.3)" stroke-width="1.8"/>'
              + '<rect x="17" y="46" width="139" height="2.8" fill="rgba(0,0,0,0.25)"/>'
              + '<rect x="148" y="35" width="10" height="5.4" rx="2.6" fill="#ffe9a8"/>'
              + '<rect x="13" y="33" width="5.6" height="6" rx="2" fill="#ff5142"/>'
              + '<rect x="3" y="53" width="11" height="4.6" rx="2" fill="#565d60"/>'
          },
          { /* supercar — electric blue wedge, rear wing */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#57b6ff"/><stop offset="0.5" stop-color="#1663c7"/><stop offset="1" stop-color="#0a2f66"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<rect x="7" y="26.5" width="19" height="3.6" rx="1.8" fill="#081c3a"/><path d="M11 30.1 l2.5 6.5 M22 30.1 l-1 6.5" stroke="#081c3a" stroke-width="3"/>'
              + '<path d="M13 56 L16 45 Q18 40 30 38.5 L58 32.5 L84 16 Q92 11 104 12 L122 15 Q130 17 136 24 L150 30 Q160 33 160 43 L160 55 Q160 60 155 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L16.5 60 Q13 60 13 56 Z" fill="url(#carBody)"/>'
              + '<path d="M70 29 L90 17.5 Q96 14.5 104 15.5 L114 17 Q121 18.5 126 23 L131 27.5 Z" fill="url(#carGlass)"/>'
              + '<path d="M96 34.5 L119 36.5 L112.5 46.5 L94 44.5 Z" fill="rgba(0,0,0,0.35)"/>'
              + '<path d="M20 41 Q80 34 148 39" stroke="rgba(255,255,255,0.35)" stroke-width="2.2" fill="none"/>'
              + '<rect x="147.5" y="36.5" width="11" height="3.8" rx="1.9" fill="#dff2ff"/>'
              + '<rect x="13.5" y="37" width="6" height="4.6" rx="2.2" fill="#ff5142"/>'
              + '<rect x="3" y="53" width="11" height="4.6" rx="2" fill="#3a3f42"/>'
          },
          { /* classic bug — mint dome, chrome bumpers */
            svg: '<defs><linearGradient id="carBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F2C230"/><stop offset="0.5" stop-color="#F2C230"/><stop offset="1" stop-color="#E10600"/></linearGradient>' + cpGLASS_DEF + '</defs>' + cpSMOKE
              + '<path d="M14 56 L16 44 Q17 36 28 33 Q34 18 52 12 Q66 7.5 82 7.5 Q98 7.5 112 12 Q128 18 134 31 L148 34 Q159 36.5 159.5 45 L159.5 55 Q159.5 60 154 60 L146 60 A17.5 17.5 0 0 0 109 60 L57 60 A17.5 17.5 0 0 0 20 60 L17 60 Q14 60 14 56 Z" fill="url(#carBody)"/>'
              + '<path d="M55 27 Q61 12.5 82 12.5 Q103 12.5 109 27 Z" fill="url(#carGlass)"/>'
              + '<path d="M82 12.5 L82 27" stroke="rgba(0,0,0,0.25)" stroke-width="1.6"/>'
              + '<path d="M20 46 A17.5 17.5 0 0 1 54 42 M110 42 A17.5 17.5 0 0 1 145 45" stroke="#e8e3cf" stroke-width="2.6" fill="none" opacity="0.85"/>'
              + '<rect x="24" y="48" width="128" height="2.6" fill="rgba(0,0,0,0.22)"/>'
              + '<circle cx="150" cy="40" r="4.4" fill="#ffedb0" stroke="#c9c2a8" stroke-width="1.2"/>'
              + '<rect x="14" y="38" width="5" height="4.4" rx="2" fill="#ff5142"/>'
              + '<rect x="151" y="52" width="9.5" height="3.6" rx="1.8" fill="#c9ccd1"/>'
              + '<rect x="4.5" y="52" width="9.5" height="3.6" rx="1.8" fill="#c9ccd1"/>'
              + '<rect x="3" y="53" width="10" height="4.4" rx="2" fill="#565d60"/>'
          }
        ];
function cpWheelSVG(id, cx, ww) {
          return '<g id="' + id + '"><circle cx="' + cx + '" cy="60" r="14.5" fill="#14161a"/>'
            + '<circle cx="' + cx + '" cy="60" r="8.4" fill="' + (ww ? "#e9e3d3" : "#8f9a90") + '"/>'
            + '<path d="M' + cx + ' 52.5 V67.5 M' + (cx - 7.5) + ' 60 H' + (cx + 7.5) + ' M' + (cx - 5.3) + ' 54.7 L' + (cx + 5.3) + ' 65.3 M' + (cx + 5.3) + ' 54.7 L' + (cx - 5.3) + ' 65.3" stroke="#454c46" stroke-width="2.1" fill="none"/>'
            + '<circle cx="' + cx + '" cy="60" r="2.6" fill="#2c332d"/></g>';
        }
const cpBUMP_SVG = '<svg viewBox="0 0 96 14" width="96" height="14" aria-hidden="true">'
          + '<defs><linearGradient id="bumpTop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b4f54"/><stop offset="1" stop-color="#232527"/></linearGradient></defs>'
          + '<path d="M0 14 L0 12.6 C22 12.6 28 1.2 48 1.2 C68 1.2 74 12.6 96 12.6 L96 14 Z" fill="url(#bumpTop)"/>'
          + '<path d="M4 12.4 C24 12.2 30 2.4 48 2.4 C66 2.4 72 12.2 92 12.4" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.4"/>'
          + '<path d="M40 3.6 L48 8.8 L56 3.6" fill="none" stroke="rgba(232,185,60,0.55)" stroke-width="1.6"/>'
          + '</svg>';
const cpBUMP_W = 96, cpBUMP_H = 13;
const cpTRAFFIC_COLORS = ["#5a6a75", "#7a5a4a", "#4a5a6e", "#6e6250", "#546e5a", "#71585f"];
function cpTrafficSVG(color) {
          return '<svg viewBox="0 0 120 44" width="86" height="32" aria-hidden="true">'
            + '<path d="M6 32 L9 22 Q11 17 19 16 L34 14 L46 6 Q50 3.5 57 3.5 L72 3.5 Q78 3.5 82 8 L89 14 L106 16 Q114 17 114 25 L114 31 Q114 34 110 34 L103 34 A11 11 0 0 0 81 34 L45 34 A11 11 0 0 0 23 34 L10 34 Q6 34 6 32 Z" fill="' + color + '"/>'
            + '<path d="M50 8.5 L58 8.5 L58 14 L40 14 Z" fill="#1d2733" opacity="0.85"/>'
            + '<path d="M62 8.5 L71 8.5 Q75 8.5 78 11 L83 14 L62 14 Z" fill="#1d2733" opacity="0.85"/>'
            + '<circle cx="34" cy="34" r="7.5" fill="#101216"/><circle cx="34" cy="34" r="3.4" fill="#7d838a"/>'
            + '<circle cx="92" cy="34" r="7.5" fill="#101216"/><circle cx="92" cy="34" r="3.4" fill="#7d838a"/>'
            + '<rect x="106" y="20" width="6" height="3" rx="1.5" fill="#ffe9a8" opacity="0.9"/>'
            + '<rect x="6.5" y="20" width="4" height="3" rx="1.4" fill="#ff5142" opacity="0.9"/>'
            + '</svg>';
        }
const cpLAMP_SVG = '<svg viewBox="0 0 30 96" width="30" height="96" aria-hidden="true">'
          + '<rect x="13" y="14" width="3.4" height="82" fill="#22201d"/>'
          + '<path d="M14.5 15 Q14.5 6 22 6 L26.5 6" fill="none" stroke="#22201d" stroke-width="3.4"/>'
          + '<circle cx="27" cy="8.5" r="6.5" fill="#ffd68f" opacity="0.22"/>'
          + '<circle cx="27" cy="8.5" r="3" fill="#ffd68f"/>'
          + '</svg>';
function cpCrashZoneW(){ const z=document.getElementById('roadZone'); return (z&&z.clientWidth)||360; }
function cpCrashCarLeftPx(){ return cpCrashZoneW()*0.09; }
function cpCrashNoseX(){ return cpCrashCarLeftPx()+152; }
function cpCrashPickCar(){
  let i=Math.floor(Math.random()*cpCARS.length);
  if(cpCARS.length>1&&i===cpCrash.lastCar) i=(i+1)%cpCARS.length;
  cpCrash.lastCar=i;
  const v=cpCARS[i];
  const h=document.getElementById('carHolder');
  if(h){ h.innerHTML='<svg viewBox="0 0 170 80" aria-hidden="true">'+v.svg+cpWheelSVG('wheelR',38.5,v.ww)+cpWheelSVG('wheelF',127.5,v.ww)+'</svg>'; h.style.visibility='visible'; h.style.opacity='1'; }
  cpSmoke=document.getElementById('smoke');
  cpWheelF=document.getElementById('wheelF');
  cpWheelR=document.getElementById('wheelR');
}
function cpCrashUpdateShadow(offY){
  const sh=document.getElementById('carShadow'); if(!sh) return;
  const h=Math.max(0,-offY);
  sh.style.left=(cpCrashCarLeftPx()+7)+'px';
  sh.style.opacity=Math.max(0.16,0.52-h*0.005).toFixed(2);
  sh.style.transform='scaleX('+Math.max(0.72,1-h*0.0016).toFixed(2)+')';
}
function cpCrashBumpHeightAt(worldX){
  let h=0;
  for(let i=0;i<cpCrash.bumps.length;i++){
    const local=worldX-cpCrash.bumps[i].x;
    if(local>0&&local<cpBUMP_W){ const v=cpBUMP_H*(1-Math.cos(2*Math.PI*local/cpBUMP_W))/2; if(v>h) h=v; }
  }
  return h;
}
function cpCrashAutoTarget(){ return cpCrash.autoOn?Math.min(cpCrash.autoVal,50):0; }
function cpCrashRefreshAutoUI(){
  const tgl=document.getElementById('autoToggle'), note=document.getElementById('autoNote'), val=document.getElementById('autoVal'), con=document.getElementById('autoConsole');
  if(tgl) tgl.setAttribute('aria-checked', cpCrash.autoOn?'true':'false');
  if(con) con.classList.toggle('armed', cpCrash.autoOn);
  if(val) val.textContent=cpCrash.autoVal.toFixed(2);
  document.querySelectorAll('#autoChips .chip').forEach(c=>c.classList.toggle('on', Math.abs(parseFloat(c.getAttribute('data-auto'))-cpCrash.autoVal)<0.001));
  if(note){
    if(cpCrash.autoOn){ note.textContent='Armed — fires the moment the car reaches '+cpCrash.autoVal.toFixed(2)+'x.'; note.classList.add('armed'); }
    else { note.textContent='Off — you cash out by hand.'; note.classList.remove('armed'); }
  }
}
function cpCrashSetAutoVal(v){ cpCrash.autoVal=Math.max(1.1,Math.min(50,Math.round(v*100)/100)); cpCrashRefreshAutoUI(); }
function cpCrashAutoStep(dir){ const v=cpCrash.autoVal; const s=v>=10?1:v>=5?0.5:v>=2?0.25:0.1; cpCrashSetAutoVal(v+dir*s); }
function cpCrashStatus(txt, kind){
  const el=document.getElementById('crashStatus'); if(!el) return;
  if(!txt){ el.textContent=''; el.className='status'; return; }
  el.textContent=txt; el.className='status show '+(kind||'info');
}
function cpCrashSetPhaseUI(){
  const ph=document.getElementById('crashPhase'), txt=document.getElementById('crashPhaseText'), wb=document.getElementById('waitBar');
  if(cpCrash.phase==='WAITING'){ if(ph) ph.className='crash-phase'; if(txt) txt.textContent='WAITING — PLACE YOUR BET'; if(wb) wb.style.display='block'; }
  else if(cpCrash.phase==='RUNNING'){ if(ph) ph.className='crash-phase live'; if(txt) txt.textContent='RUNNING'; if(wb) wb.style.display='none'; }
  else { if(ph) ph.className='crash-phase dead'; if(txt) txt.textContent='CRASHED'; if(wb) wb.style.display='none'; }
  if(cpCrash.phase!=='CRASHED'){ const m=document.getElementById('crashMsg'); if(m) m.classList.remove('show'); }
}
function cpCrashRefreshAction(){
  const btn=document.getElementById('crashAction'); if(!btn) return;
  if(cpCrash.phase==='WAITING'){
    if(cpCrash.betLive){ btn.className='btn btn-ghost'; btn.innerHTML=''; btn.textContent='Bet placed '+casFmt(cpCrash.betAmt); btn.disabled=true; }
    else { btn.className='btn btn-green'; btn.innerHTML=''; btn.textContent='Place Bet'; btn.disabled=false; }
  } else if(cpCrash.phase==='RUNNING'){
    if(cpCrash.betLive){
      const t=cpCrashAutoTarget();
      btn.className='btn btn-green btn-cashout'; btn.innerHTML='';
      const main=document.createElement('span'); main.className='co-main'; main.textContent='CASH OUT '+casFmt(cpCrash.betAmt*Math.min(cpCrash.mult,50));
      const sub=document.createElement('span'); sub.className='co-sub';
      sub.textContent=t>0?('Auto at '+t.toFixed(2)+'x — or tap to take '+Math.min(cpCrash.mult,50).toFixed(2)+'x now'):('Tap now — the car is at '+Math.min(cpCrash.mult,50).toFixed(2)+'x');
      btn.appendChild(main); btn.appendChild(sub); btn.disabled=false;
    } else if(cpCrash.cashedAt>0){ btn.className='btn btn-ghost'; btn.innerHTML=''; btn.textContent='Cashed out at '+cpCrash.cashedAt.toFixed(2)+'x'; btn.disabled=true; }
    else { btn.className='btn btn-ghost'; btn.innerHTML=''; btn.textContent='No bet this round — watch it run'; btn.disabled=true; }
  } else {
    btn.className='btn btn-ghost'; btn.innerHTML='';
    btn.textContent='Crashed at '+cpCrash.crashPoint.toFixed(2)+'x — next round soon'; btn.disabled=true;
  }
}
function cpCrashRefreshMyBet(){
  const el=document.getElementById('myBet'); if(!el) return;
  if((cpCrash.betAmt>0&&cpCrash.phase!=='WAITING')||cpCrash.betLive){
    el.classList.add('show');
    if(cpCrash.cashedAt>0){ el.innerHTML="Your bet: <span class='amt'>"+casFmt(cpCrash.betAmt)+"</span> — cashed out at "+cpCrash.cashedAt.toFixed(2)+"x for <span class='amt'>"+casFmt(cpCrash.betAmt*cpCrash.cashedAt)+"</span>"; }
    else if(cpCrash.betLive){
      const live=cpCrash.phase==='RUNNING'?" · live value <span class='amt'>"+casFmt(cpCrash.betAmt*Math.min(cpCrash.mult,50))+"</span>":"";
      el.innerHTML="Your bet: <span class='amt'>"+casFmt(cpCrash.betAmt)+"</span>"+live;
    } else { el.innerHTML="Your bet: <span class='amt'>"+casFmt(cpCrash.betAmt)+"</span> — lost in the crash"; }
  } else { el.classList.remove('show'); el.innerHTML=''; }
}
function cpCrashClearBumps(){ cpCrash.bumps.forEach(r=>{ if(r.el.parentNode) r.el.parentNode.removeChild(r.el); }); cpCrash.bumps=[]; }
function cpCrashHideBarrier(){
  const b=document.getElementById('barrier'); if(!b) return;
  cpCrash.barrierShown=false;
  b.style.transition='none'; b.style.opacity='0'; b.style.left=(cpCrashZoneW()+30)+'px';
}
function cpCrashNewRound(now){
  cpCrash.phase='WAITING';
  cpCrash.mult=1;
  cpCrash.carY=0; cpCrash.suspV=0; cpCrash.carRot=0;
  cpCrash.impacted=false;
  cpCrashClearBumps();
  cpCrashHideBarrier();
  const de=document.getElementById('debris'); if(de) de.innerHTML='';
  const stage=document.getElementById('crashStage'); if(stage) stage.classList.remove('shake');
  const fl=document.getElementById('crashFlash'); if(fl) fl.style.opacity='0';
  const me=document.getElementById('crashMult'); if(me){ me.textContent='1.00x'; me.className='crash-mult'; }
  const cm=document.getElementById('crashMsg'); if(cm){ cm.classList.remove('show'); cm.textContent=''; }
  cpCrashPickCar();
  const cw=document.getElementById('carWrap');
  if(cw){ cw.style.opacity='1'; cw.style.visibility='visible'; cw.classList.remove('wrecked'); cw.style.transform='translateY(0px)'; }
  if(cpSmoke) cpSmoke.style.opacity='0';
  cpCrashUpdateShadow(0);
  const sl=document.getElementById('speedLines'); if(sl) sl.style.opacity='0';
  cpCrashStatus('','');
  cpCrashSetPhaseUI(); cpCrashRefreshAction(); cpCrashRefreshMyBet();
}
function cpCrashStartRun(now){
  cpCrash.phase='RUNNING';
  cpCrash.nextBumpAt=now+900;
  cpCrash.nextLampAt=now+400;
  if(cpSmoke) cpSmoke.style.opacity='0.45';
  cpCrashSetPhaseUI(); cpCrashRefreshAction(); cpCrashRefreshMyBet();
}
async function cpCrashDoCashOut(atMult, isAuto){
  if(!cpCrash.bet||cpCrash.bet.cashed||cpCrash.phase!=='RUNNING'||cpCrash.busy) return;
  cpCrash.busy=true;
  let r;
  try{ r=await BAPI.call('/api/games/aviator/cashout',{method:'POST',body:{roundId:cpCrash.bet.roundId, cashoutAt:atMult}}); }
  catch(e){ cpCrashStatus(e.message||'Cash out failed','info'); cpCrash.busy=false; return; }
  cpCrash.busy=false;
  cpCrash.bet.cashed=true; cpCrash.betLive=false;
  cpCrash.cashedAt=Number(r.multiplier!=null?r.multiplier:atMult);
  if(r.walletBalance!=null) casBalSet(r.walletBalance);
  const payout=Number(r.payout||0);
  const me=document.getElementById('crashMult'); if(me) me.className='crash-mult cashed';
  cpCrashStatus(isAuto?('Auto cash out hit at '+cpCrash.cashedAt.toFixed(2)+'x — paid '+casFmt(payout)+'. Now watch where it crashes.'):('Cashed out at '+cpCrash.cashedAt.toFixed(2)+'x — paid '+casFmt(payout)+'. Now watch where it crashes.'),'win');
  momoCashPop('Cashout', payout);
  cpCrashRefreshAction(); cpCrashRefreshMyBet();
}
function cpCrashSpawnDebris(x, y){
  const colors=['#d42a30','#e8b93c','#9aa79d','#565d60','#e8e4da'];
  const de=document.getElementById('debris'); if(!de) return;
  for(let i=0;i<8;i++){
    const p=document.createElement('span'); p.className='debris-p';
    const sz=4+Math.random()*6;
    p.style.width=sz+'px'; p.style.height=sz+'px'; p.style.left=x+'px'; p.style.top=y+'px'; p.style.background=colors[i%colors.length];
    p.style.setProperty('--dx',(26+Math.random()*84)+'px');
    p.style.setProperty('--dy',(-(16+Math.random()*62))+'px');
    p.style.setProperty('--rot',(Math.random()*300-150)+'deg');
    de.appendChild(p);
  }
}
function cpCrashSpawnDust(x, y){
  const de=document.getElementById('debris'); if(!de) return;
  [34,52,70].forEach((sz,i)=>{
    const p=document.createElement('span'); p.className='dust-p';
    p.style.width=sz+'px'; p.style.height=sz+'px'; p.style.left=(x-sz/2+i*14)+'px'; p.style.top=(y-sz/2)+'px'; p.style.animationDelay=(i*0.07)+'s';
    de.appendChild(p);
  });
}
function cpCrashImpact(){
  if(cpCrash.impacted) return;
  cpCrash.impacted=true;
  const stage=document.getElementById('crashStage'); if(stage) stage.classList.add('shake');
  const fl=document.getElementById('crashFlash');
  if(fl){ fl.style.transition='opacity 0.08s ease'; fl.style.opacity='1'; setTimeout(()=>{ fl.style.transition='opacity 0.7s ease'; fl.style.opacity='0'; },110); }
  const cw=document.getElementById('carWrap');
  if(cw){ cw.classList.add('wrecked'); cw.style.transform='translateY('+(cpCrash.carY+3)+'px) rotate(-7deg) scaleX(0.93)'; }
  if(cpSmoke) cpSmoke.style.opacity='0.95';
  setTimeout(()=>{ if(cpSmoke) cpSmoke.style.opacity='0.3'; },600);
  const sl=document.getElementById('speedLines'); if(sl) sl.style.opacity='0';
  cpCrashSpawnDebris(cpCrashNoseX()-6,148);
  cpCrashSpawnDust(cpCrashNoseX()-22,160);
}
function cpCrashDoCrash(cp){
  cpCrash.phase='CRASHED';
  cpCrash.crashPoint=cp;
  cpCrash.mult=cp;
  const me=document.getElementById('crashMult');
  if(me){ me.textContent=cp.toFixed(2)+'x'; me.className='crash-mult crashed'; }
  const cm=document.getElementById('crashMsg');
  if(cm){ cm.textContent='CRASHED AT '+cp.toFixed(2)+'x'; cm.classList.add('show'); }
  const bar=document.getElementById('barrier');
  if(bar){
    if(!cpCrash.barrierShown){
      cpCrash.barrierShown=true;
      bar.style.transition='none'; bar.style.left=(cpCrashNoseX()+120)+'px'; bar.style.opacity='1';
    }
    void bar.offsetWidth;
    bar.style.transition='left 0.13s ease-in';
    bar.style.left=(cpCrashNoseX()-16)+'px';
    setTimeout(cpCrashImpact,130);
  }
  if(cpCrash.betLive){
    cpCrash.betLive=false;
    cpCrashStatus('The car smashed into the barrier at '+cp.toFixed(2)+'x before you cashed out — stake of '+casFmt(cpCrash.betAmt)+' lost.','lose');
    casWalletBal();
  } else if(cpCrash.cashedAt>0){
    cpCrashStatus('Crashed at '+cp.toFixed(2)+'x — good thing you cashed out at '+cpCrash.cashedAt.toFixed(2)+'x.','win');
  }
  const hist=document.getElementById('crashHistory');
  if(hist){
    if(cpCrash.histCount===0) hist.innerHTML='';
    cpCrash.histCount++;
    const chip=document.createElement('span');
    chip.className='hchip '+(cp>=2?'hi':'lo');
    chip.textContent=cp.toFixed(2)+'x';
    hist.insertBefore(chip, hist.firstChild);
    while(hist.children.length>10) hist.removeChild(hist.lastChild);
    if(hist.scrollTo) hist.scrollTo({left:0, behavior:'smooth'});
  }
  cpCrashSetPhaseUI(); cpCrashRefreshAction(); cpCrashRefreshMyBet();
}
function cpCrashFrame(gen, now){
  if(gen!==cpCrash.gen) return;
  if(!document.getElementById('crashStage')) return;
  const dt=Math.min(50, now-cpCrash.lastNow);
  cpCrash.lastNow=now;
  const dtS=dt/1000;
  const trafficEl=document.getElementById('traffic');
  if(now>=cpCrash.nextTrafficAt){
    cpCrash.nextTrafficAt=now+3400+Math.random()*3200;
    if(cpCrash.traffic.length<2&&trafficEl){
      const tel=document.createElement('div');
      tel.className='traffic-car';
      tel.innerHTML=cpTrafficSVG(cpTRAFFIC_COLORS[Math.floor(Math.random()*cpTRAFFIC_COLORS.length)]);
      const tx=cpCrashZoneW()+40;
      tel.style.left=tx+'px';
      trafficEl.appendChild(tel);
      cpCrash.traffic.push({el:tel, x:tx});
    }
  }
  const tMove=(cpCrash.phase==='RUNNING'?(150+Math.min(cpCrash.mult,50)*60)*0.35+12:20)*dtS;
  for(let tci=cpCrash.traffic.length-1;tci>=0;tci--){
    const tc=cpCrash.traffic[tci];
    tc.x-=tMove;
    if(tc.x<-110){ if(tc.el.parentNode) tc.el.parentNode.removeChild(tc.el); cpCrash.traffic.splice(tci,1); continue; }
    tc.el.style.left=tc.x+'px';
  }
  if(cpCrash.phase==='WAITING'){
    const cm=document.getElementById('crashMsg'); if(cm) cm.classList.remove('show');
  } else if(cpCrash.phase==='RUNNING'){
    const cm=document.getElementById('crashMsg'); if(cm) cm.classList.remove('show');
    const interp=cpCrash.anchorMult*Math.exp(0.00006*Math.max(0, Date.now()-cpCrash.anchorT));
    cpCrash.mult=Math.min(interp,50);
    const shown=Math.min(cpCrash.mult,50);
    const me=document.getElementById('crashMult'); if(me) me.textContent=shown.toFixed(2)+'x';
    const speed=150+shown*60;
    const dx=speed*dt/1000;
    cpCrash.scrollX+=dx;
    const dashes=document.getElementById('roadDashes'); if(dashes) dashes.style.backgroundPositionX=(-cpCrash.scrollX)+'px';
    const sky=document.getElementById('skyline'); if(sky) sky.style.backgroundPositionX=(-cpCrash.scrollX*0.3)+'px';
    cpCrash.wheelDeg+=dx*0.55;
    if(cpWheelF) cpWheelF.setAttribute('transform','rotate('+cpCrash.wheelDeg+' 127.5 60)');
    if(cpWheelR) cpWheelR.setAttribute('transform','rotate('+cpCrash.wheelDeg+' 38.5 60)');
    const bumpsEl=document.getElementById('bumps');
    if(now>=cpCrash.nextBumpAt){
      cpCrash.nextBumpAt=now+1250+Math.random()*750;
      if(cpCrash.bumps.length<3&&bumpsEl){
        const bel=document.createElement('div'); bel.className='bump'; bel.innerHTML=cpBUMP_SVG;
        const bx=cpCrashZoneW()+30; bel.style.left=bx+'px'; bumpsEl.appendChild(bel);
        cpCrash.bumps.push({el:bel, x:bx});
      }
    }
    for(let bi=cpCrash.bumps.length-1;bi>=0;bi--){
      const bp=cpCrash.bumps[bi]; bp.x-=dx;
      if(bp.x<-120){ if(bp.el.parentNode) bp.el.parentNode.removeChild(bp.el); cpCrash.bumps.splice(bi,1); continue; }
      bp.el.style.left=bp.x+'px';
    }
    const sceneryEl=document.getElementById('scenery');
    if(now>=cpCrash.nextLampAt){
      cpCrash.nextLampAt=now+2400+Math.random()*1600;
      if(cpCrash.lamps.length<3&&sceneryEl){
        const lel=document.createElement('div'); lel.className='lamp'; lel.innerHTML=cpLAMP_SVG;
        const lx=cpCrashZoneW()+40; lel.style.left=lx+'px'; sceneryEl.appendChild(lel);
        cpCrash.lamps.push({el:lel, x:lx});
      }
    }
    for(let lpi=cpCrash.lamps.length-1;lpi>=0;lpi--){
      const lp=cpCrash.lamps[lpi]; lp.x-=dx;
      if(lp.x<-60){ if(lp.el.parentNode) lp.el.parentNode.removeChild(lp.el); cpCrash.lamps.splice(lpi,1); continue; }
      lp.el.style.left=lp.x+'px';
    }
    const fwx=cpCrashCarLeftPx()+114, rwx=cpCrashCarLeftPx()+34;
    const hF=cpCrashBumpHeightAt(fwx), hR=cpCrashBumpHeightAt(rwx);
    const groundY=-(hF+hR)/2;
    cpCrash.suspV+=((groundY-cpCrash.carY)*190-cpCrash.suspV*13.5)*dtS;
    cpCrash.carY+=cpCrash.suspV*dtS;
    const targetRot=(hF>0.4||hR>0.4||Math.abs(cpCrash.carY-groundY)>1.5)?Math.max(-13,Math.min(9,-Math.atan2(hF-hR,80)*57.3)):Math.sin(now/140)*0.6;
    cpCrash.carRot+=(targetRot-cpCrash.carRot)*0.22;
    const bob=Math.sin(now/115)*0.5;
    const cw=document.getElementById('carWrap');
    if(cw) cw.style.transform='translateY('+(cpCrash.carY+bob).toFixed(1)+'px) rotate('+cpCrash.carRot.toFixed(2)+'deg)';
    cpCrashUpdateShadow(cpCrash.carY);
    const sl=document.getElementById('speedLines'); if(sl) sl.style.opacity=shown>1.12?Math.min(0.85,(shown-1)*0.55):0;
    const at=cpCrashAutoTarget();
    if(cpCrash.betLive&&at>1&&shown>=at) cpCrashDoCashOut(Math.min(cpCrash.mult,50), true);
    else if(cpCrash.betLive){ cpCrashRefreshAction(); cpCrashRefreshMyBet(); }
  }
  requestAnimationFrame(n=>cpCrashFrame(gen, n));
}
async function cpCrashOnCurrent(gen){
  if(gen!==cpCrash.gen) return;
  if(!document.getElementById('crashStage')) return;
  let r;
  try{ r=await BAPI.call('/api/games/aviator/current'); }catch(e){ return; }
  if(!r||gen!==cpCrash.gen||!document.getElementById('crashStage')) return;
  const now=performance.now();
  if(r.hash&&r.hash!==cpCrash.hash){
    cpCrash.hash=r.hash;
    cpCrash.bet=null; cpCrash.betAmt=0; cpCrash.betLive=false; cpCrash.cashedAt=0;
    cpCrashNewRound(now);
  }
  if(r.state==='WAITING'){
    if(cpCrash.phase==='CRASHED') cpCrashNewRound(now);
    else if(cpCrash.phase!=='WAITING'){ cpCrash.phase='WAITING'; cpCrashSetPhaseUI(); cpCrashRefreshAction(); cpCrashRefreshMyBet(); }
    const fill=document.getElementById('waitFill'), secs=document.getElementById('waitSecs');
    if(r.countdownSecondsRemaining!=null){
      const left=Number(r.countdownSecondsRemaining);
      if(fill) fill.style.width=(Math.max(0,Math.min(100,left/6*100)))+'%';
      if(secs) secs.textContent=left.toFixed(1)+'s';
    }
    const me=document.getElementById('crashMult'); if(me){ me.textContent='1.00x'; me.className='crash-mult'; }
  } else if(r.state==='RUNNING'){
    if(r.multiplier!=null){ cpCrash.anchorMult=Number(r.multiplier); cpCrash.anchorT=Date.now(); cpCrash.mult=Math.min(cpCrash.anchorMult,50); }
    if(cpCrash.phase!=='RUNNING') cpCrashStartRun(now);
  } else if(r.state==='CRASHED'){
    const cpv=r.crashPoint!=null?Math.min(Number(r.crashPoint),50):null;
    if(cpv!=null&&cpCrash.phase!=='CRASHED') cpCrashDoCrash(cpv);
    else if(cpv!=null){ const me=document.getElementById('crashMult'); if(me){ me.textContent=cpv.toFixed(2)+'x'; me.className='crash-mult crashed'; } }
  }
}
async function cpCrashActionClick(){
  if(cpCrash.phase==='WAITING'){
    if(cpCrash.betLive) return;
    const st=document.getElementById('crashStake');
    const stake=st?parseFloat(st.value||'0'):0;
    if(!(stake>=1)){ cpCrashStatus('Enter a stake of at least 1','info'); return; }
    if(cpCrash.busy) return;
    cpCrash.busy=true;
    let r;
    try{ r=await BAPI.call('/api/games/aviator/play',{method:'POST',body:{stake}}); }
    catch(e){ cpCrashStatus(e.message||'Bet failed','info'); cpCrash.busy=false; return; }
    cpCrash.busy=false;
    const rid=(r&&r.id)||(r&&r.roundId);
    if(!rid){ cpCrashStatus('Bet failed — no round id returned','info'); return; }
    cpCrash.bet={roundId:rid, stake:stake, cashed:false};
    cpCrash.betAmt=stake; cpCrash.betLive=true; cpCrash.cashedAt=0;
    const t=cpCrashAutoTarget();
    cpCrashStatus('Bet placed: '+casFmt(stake)+'.'+(t>0?(' Auto cash out armed at '+t.toFixed(2)+'x.'):(' Cash out before the car crashes.')),'info');
    casWalletBal();
    cpCrashRefreshAction(); cpCrashRefreshMyBet();
  } else if(cpCrash.phase==='RUNNING'&&cpCrash.betLive){
    cpCrashDoCashOut(Math.min(cpCrash.mult,50), false);
  }
}
function pgCasinoCrash(){
  if(!casGate()) return '';
  cpCrash.gen=(cpCrash.gen||0)+1;
  setTimeout(()=>casWalletBal(),0);
  return `<div class="cas-page"><div class="cas-inner">${casTop('Car Crash')}
  <div class="cas-cover"><img class="cas-cover-img" src="img/casino/cover-crash.jpg?v=2" alt="Car Crash" style="object-position:50% 0%">
  <div class="cas-cover-name">Car Crash</div>
  <div class="cas-cover-line">Cash out before the car crashes.</div>
  <button class="cas-btn cas-cover-play" onclick="casCrashPlay()">Play</button></div>
  </div></div>`;
}
function casCrashPlay(){ window.scrollTo(0,0); document.getElementById('app').innerHTML=casCrashGame(); }

function casCrashGame(){
  cpCrash.gen=(cpCrash.gen||0)+1;
  const gen=cpCrash.gen;
  setTimeout(()=>casCrashInit(gen),0);
  return `<div class="cas-page"><div class="cas-inner">${casTop('Car Crash')}
  <div class="cas-port">
  ${CP_CRASH_PANEL.replace(/__SYM__/g, casIsNG()?'₦':'GH₵')}
  </div></div></div>`;
}
async function casCrashInit(gen){
  casWalletBal();
  cpMountScene('sceneCrash', CP_SCENE_CRASH);
  const tgl=document.getElementById('autoToggle');
  if(tgl) tgl.addEventListener('click', ()=>{ cpCrash.autoOn=!cpCrash.autoOn; cpCrashRefreshAutoUI(); });
  const mn=document.getElementById('autoMinus'), pl=document.getElementById('autoPlus');
  if(mn) mn.addEventListener('click', ()=>cpCrashAutoStep(-1));
  if(pl) pl.addEventListener('click', ()=>cpCrashAutoStep(1));
  document.querySelectorAll('#autoChips .chip').forEach(ch=>ch.addEventListener('click', ()=>{ cpCrash.autoOn=true; cpCrashSetAutoVal(parseFloat(ch.getAttribute('data-auto'))); }));
  const st=document.getElementById('crashStake');
  document.querySelectorAll('[data-chips-for="crashStake"] .chip').forEach(ch=>ch.addEventListener('click', ()=>{ if(st){ st.value=ch.getAttribute('data-amt'); } }));
  const btn=document.getElementById('crashAction');
  if(btn) btn.addEventListener('click', cpCrashActionClick);
  const hist=document.getElementById('crashHistory');
  if(hist){
    hist.addEventListener('pointerdown', e=>{ if(e.pointerType!=='mouse') return; cpCrashDrag.down=true; cpCrashDrag.startX=e.clientX; cpCrashDrag.startL=hist.scrollLeft; });
    hist.addEventListener('pointermove', e=>{ if(!cpCrashDrag.down) return; const dx=e.clientX-cpCrashDrag.startX; if(Math.abs(dx)>3) hist.classList.add('dragging'); hist.scrollLeft=cpCrashDrag.startL-dx; });
    ['pointerup','pointercancel','pointerleave'].forEach(ev=>hist.addEventListener(ev, ()=>{ cpCrashDrag.down=false; hist.classList.remove('dragging'); }));
  }
  cpCrashRefreshAutoUI();
  cpCrashNewRound(performance.now());
  cpCrash.lastNow=performance.now();
  cpCrash.nextTrafficAt=performance.now()+500;
  requestAnimationFrame(n=>cpCrashFrame(gen, n));
  const poll=async()=>{
    if(gen!==cpCrash.gen) return;
    if(!document.getElementById('crashStage')) return;
    await cpCrashOnCurrent(gen);
    if(gen===cpCrash.gen&&document.getElementById('crashStage')) setTimeout(poll,1000);
  };
  poll();
  try{
    const h=await BAPI.call('/api/games/aviator/history?limit=15');
    const list=Array.isArray(h)?h:[];
    const cps=list.map(x=>{ const cp=x&&x.result?x.result.crashPoint:(x&&x.crashPoint); return cp; }).filter(v=>v!=null).slice(0,10);
    if(hist&&cps.length){
      hist.innerHTML=cps.map(cp=>`<span class="hchip ${Number(cp)>=2?'hi':'lo'}">${casFmtX(Math.min(Number(cp),50))}x</span>`).join('');
      cpCrash.histCount=cps.length;
    }
  }catch(e){}
}

/* ---------- Games lobby: real tiles ---------- */
const CASINO_REAL=[
 {name:"Spin Da' Bottle", route:'#/casino/bottle', cat:'Wheel', img:'img/casino/cover-bottle.jpg?v=2', art:'linear-gradient(135deg,#E10600,#E10600)', pos:'50% 90%'},
 {name:'Mines', route:'#/casino/mines', cat:'Quick', img:'img/casino/cover-mines.jpg?v=2', art:'linear-gradient(135deg,#0f766e,#042f2e)', pos:'50% 50%'},
 {name:'Car Crash', route:'#/casino/crash', cat:'Crash', img:'img/casino/cover-crash.jpg?v=2', art:'linear-gradient(135deg,#b45309,#3b0764)', pos:'50% 10%'}
];
function casinoRealTile(g){
  return `<a class="cas-real" href="${g.route}"><div class="c-tile" data-cat="${g.cat||'All Games'}" data-name="${g.name.toLowerCase()}">
    <div class="c-art" style="background:${g.art}"><img src="${g.img}" alt="${g.name}" style="object-position:${g.pos}" onerror="this.style.display='none'"><span class="c-players"><i></i>LIVE</span></div>
    <div class="c-name">${g.name}</div></div></a>`;
}
