/* ScoreVault data: match lists populate live from the backend (see bootLive in app.js). */
const CREST_COLORS = ['#1c5fbf','#E10600','#b31b1b','#7a3fb3','#c26a00','#0e7490','#d4a017','#a21caf','#1d4ed8','#2A2A2A'];
function crest(name){ let h=0; for(const c of name) h=(h*31+c.charCodeAt(0))>>>0;
  const col=CREST_COLORS[h%CREST_COLORS.length];
  const ini=name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
  return {col,ini}; }

const LEAGUES = [
  {id:'epl', name:'Premier League', country:'England'},
  {id:'sl', name:'Super League', country:'Switzerland'},
  {id:'yl', name:'Youth League', country:'Europe'},
  {id:'t1', name:'1. Lig', country:'Turkey'},
  {id:'fnl', name:'FNL', country:'Russia'},
  {id:'spl', name:'Stars League', country:'Qatar'},
  {id:'ch', name:'Chance Liga', country:'Czechia'},
  {id:'yk', name:'Ykkösliiga', country:'Finland'},
  {id:'ek', name:'Ekstraklasa', country:'Poland'},
  {id:'pg', name:'Persian Gulf Pro League', country:'Iran'},
  {id:'bl2', name:'2. Bundesliga', country:'Germany'},
  {id:'isl', name:'Iraq Stars League', country:'Iraq'},
  {id:'zpl', name:'Zain Premier League', country:'Kuwait'},
  {id:'l1', name:'Ligue 1', country:'France'},
  {id:'l2', name:'Ligue 2', country:'France'},
  {id:'er', name:'Eredivisie', country:'Netherlands'},
  {id:'ed', name:'Eerste Divisie', country:'Netherlands'},
  {id:'upl', name:'Uzbekistan Pro League', country:'Uzbekistan'},
  {id:'ukr', name:'Ukrainian Premier League', country:'Ukraine'},
  {id:'blr', name:'Belarusian Premier League', country:'Belarus'},
  {id:'j1', name:'J1 League', country:'Japan'},
  {id:'tpl', name:'Thai Premier League', country:'Thailand'},
];

const MATCHES = [];

const LIVE_MATCHES = [];

const PROMOS = [
  {id:'welcome', title:'100% Welcome Boost', grad:'linear-gradient(135deg,#a31226,#5c0715)', text:'Double your first deposit up to GH₵ 500. New players only.', cta:'Claim Bonus'},
  {id:'multi', title:'Up to 170% Multi-Bet Bonus', grad:'linear-gradient(135deg,#E10600,#5c0200)', text:'Bigger accumulators, bigger bonus — up to 170% extra on winning multis.', cta:'Bet Now'},
  {id:'lucky', title:'Lucky Numbers', grad:'linear-gradient(135deg,#5b1090,#24063d)', text:'Pick your lucky numbers and win big every few minutes.', cta:'Play Now'},
  {id:'cashback', title:'Casino Cashback', grad:'linear-gradient(135deg,#1c2f6b,#0b1030)', text:'Get up to 10% back on your weekly casino play.', cta:'Learn More'},
  {id:'motd', title:'Match of the Day', grad:'linear-gradient(135deg,#7a1010,#2b0606)', text:'Boosted odds on one hand-picked fixture, every single day.', cta:'View Match'},
  {id:'aviator', title:'Aviator Rains', grad:'linear-gradient(135deg,#a32400,#431000)', text:'Free bets raining in Aviator every hour. Just claim and fly.', cta:'Play Aviator'},
];

const WINNERS = [];

const GAMES = [
  {id:'aviator', name:'Aviator', img:'img/aviator.png', players:'12,408 playing'},
  {id:'mines', name:'Mines', img:'img/mines.png', players:'3,215 playing'},
  {id:'lucky-numbers', name:'Lucky Numbers', img:'img/lucky-numbers.png', players:'8,932 playing'},
  {id:'vfootball', name:'vFootball', img:'img/vfootball.png', players:'5,117 playing'},
  {id:'plinko', name:'Plinko', img:'img/plinko.png', players:'2,340 playing'},
  {id:'dice', name:'Dice', img:'img/dice.png', players:'1,874 playing'},
];

const SPORT_ICONS={
  'Football':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7l3 2.2-1.2 3.6h-3.6L9 9.2z" fill="currentColor" stroke="none"/><path d="M12 3v4M5.5 9.5l3.5 1M18.5 9.5l-3.5 1M7 17l2-2.5M17 17l-2-2.5"/></svg>',
  'Basketball':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M5.5 5.5c3 3 3 10 0 13M18.5 5.5c-3 3-3 10 0 13"/></svg>',
  'Tennis':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M6 4c4 4 4 12 0 16M18 4c-4 4-4 12 0 16"/></svg>',
  'Table Tennis':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="9" r="5"/><path d="M13 13l8 8M4 9h10"/></svg>',
  'Volleyball':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 3c-4 4-4 8 0 9 4 1 4 5 0 9M12 3c4 4 8 4 9 0M3 12c4 0 8 0 9-4"/></svg>',
  'Cricket':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3v10M4 5h4M4 13h4"/><circle cx="16" cy="16" r="4"/><path d="M14 14l4 4"/></svg>',
  'Ice Hockey':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 4l8 12M6 20h12"/><rect x="14" y="14" width="6" height="4" rx="1"/></svg>',
  'Handball':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M8 8l8 8M16 8l-8 8"/></svg>',
  'Rugby':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="12" cy="12" rx="9" ry="6" transform="rotate(-30 12 12)"/><path d="M8 10l8 4"/></svg>',
  'American Football':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="12" cy="12" rx="9" ry="6"/><path d="M10 9v6M14 9v6M10 12h4"/></svg>',
  'Baseball':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M7 5c2 3 2 11 0 14M17 5c-2 3-2 11 0 14"/></svg>',
  'MMA':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 11V7a2 2 0 0 1 4 0v4M7 11h4M7 11v6a2 2 0 0 0 4 0v-6"/><path d="M15 8l4 2-4 2"/></svg>'
};
const SPORTS_AZ = [
  {name:'Football', count: 1240},{name:'Basketball', count: 214},
  {name:'Tennis', count: 186},{name:'Table Tennis', count: 96},
  {name:'Volleyball', count: 74},{name:'Cricket', count: 58},
  {name:'Ice Hockey', count: 44},{name:'Handball', count: 39},
  {name:'Rugby', count: 22},{name:'American Football', count: 18},
  {name:'Baseball', count: 15},{name:'MMA', count: 12},
];

function leagueName(id){ const l=LEAGUES.find(x=>x.id===id); return l?l.name:id; }
function matchById(id){ return MATCHES.find(m=>m.id==id) || TOMORROW_MATCHES.find(m=>m.id==id) || LIVE_MATCHES.find(m=>m.id==id); }

const TOMORROW_MATCHES = [];
