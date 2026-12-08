'use strict';
/**
 * 사보타주 — 화면.
 * 판정은 모두 서버(game.js)가 한다. 여기서는 rules.js 로 "놓을 수 있는 자리"를 미리 비춰 주고 누른 것을 보낸다.
 * 접속 · 재접속 · 초대 링크 · 열린 방 · 관전 · 채팅 · 소리는 대부호와 같은 짜임이다.
 */
(() => {
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const josa = (w, a, b) => { const c = String(w).charCodeAt(String(w).length - 1); return c >= 0xac00 && c <= 0xd7a3 ? ((c - 0xac00) % 28 ? a : b) : b; };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ─────────────────────────── 그림 ─────────────────────────── */

const art = n => `/art/${n}.webp?v=6`;
const FACE_HEX = { red: '#c0472e', blue: '#4a7fb5', green: '#7d8f52', yellow: '#d4a72c', purple: '#8a62ad', brown: '#8a6442', teal: '#3f8f93', pink: '#bf6f93', gray: '#8d8279', orange: '#c87c33' };
const FACES = Object.keys(FACE_HEX);                 // art/faces.webp 도 이 차례 — 다섯 칸 두 줄
const ROLE = { sab: '사보타주', dig: '금 캐는 난쟁이' };
const HOLD = '꾹 누르고 있는 동안만 보여요', ROLE_LINE = { sab: '굴이 금에 닿지 못하게 하라. 들키지 말고.', dig: '금까지 굴을 이어라. 곁에 배신자가 있다.' };
const TOOLS = ['pick', 'lamp', 'cart'];
const EMO = ['😀', '😠', '🤨', '😱', '👏', '🤫'];
const GOAL_NAME = ['위', '가운데', '아래'];

/** 얼굴 조각 — 그림은 한 장이고 칸만 옮긴다 */
function av(face, cls = '') {
  const i = Math.max(0, FACES.indexOf(face));
  return `<span class="av ${cls}" style="--fc:${FACE_HEX[face] || FACE_HEX.gray};background-position:${(i % 5) * 25}% ${Math.floor(i / 5) * 100}%"></span>`;
}
/** 굴 조각 — art/tiles.webp 한 판에서 열린 변 조합으로 고른다 */
function tile(shape, flip, dead) {
  const m = SR.edges({ shape, flip }).reduce((a, e, i) => a | (e ? 1 << i : 0), 0);
  return `<i class="tile" style="background-position:${(m / 15 * 100).toFixed(3)}% ${dead ? 100 : 0}%"></i>`;
}
const KIND = { break: '부수기', fix: '고치기', map: '지도', rock: '낙석' };
function cardPic(c, flip) {
  if (c.t === 'path') return `<span class="pic rock">${tile(c.shape, flip, c.dead)}</span>`;
  const im = c.t === 'break' ? [c.tools[0] + '_x'] : c.t === 'fix' ? c.tools : [c.t];
  return `<span class="pic ${im.length > 1 ? 'two' : ''}">${im.map(n => `<img src="${art(n)}" alt="" draggable="false">`).join('')}</span>`;
}
const cardName = c => (c.t === 'path' ? SR.cardName(c) : c.t === 'break' ? SR.TOOL_NAME[c.tools[0]] + ' 부수기'
  : c.t === 'fix' ? c.tools.map(t => SR.TOOL_NAME[t]).join(' · ') : KIND[c.t]);
/** 카드 한 장. 크기는 --w 하나로 */
function cardHTML(c, flip) {
  return `<span class="card c-${c.t}${c.dead ? ' c-dead' : ''}" title="${esc(SR.cardName(c))}">`
    + (c.t === 'path' ? '' : `<em class="rib">${KIND[c.t]}</em>`) + cardPic(c, flip)
    + `<b class="cn">${c.t === 'map' ? '목표 하나 엿보기' : c.t === 'rock' ? '굴 한 칸 무너뜨리기' : esc(cardName(c))}</b></span>`;
}
/** 누르고 있는 동안만 앞면이 되는 카드 — 떼면 다시 뒷면 */
const holdCard = front => `<span class="hold" data-hold><span class="hold-in"><i class="cback"></i><span class="hold-f">${front}</span></span></span>`;
/** 같은 역할이라도 사람마다 그림이 다르다. v 는 자리 번호 */
const roleArt = (r, v = 0) => { const n = r === 'sab' ? v % 5 : v % 7; return art('role_' + r + (n ? '_' + n : '')); };
const seatNo = id => (S ? Math.max(0, S.players.findIndex(p => p.id === id)) : 0);
const roleCard = (r, v = 0) => `<span class="card rolec r-${r}"><span class="pic"><img src="${roleArt(r, v)}" alt="" draggable="false"></span><b class="cn">${ROLE[r]}</b></span>`;
const goalFace = seen => `<span class="gback"></span>${seen ? '<span class="geye">봄</span>' : ''}`;
const goalOpen = c => `${tile(c.shape, c.flip, false)}<span class="gpit"></span><img class="gthing" src="${art(c.treasure ? 'gold' : 'coal')}" alt="">`;
const startFace = () => `${tile('cross', false, false)}<img class="gthing ladder" src="${art('ladder')}" alt="">`;

// 카드 모양 보기(/cards.html)에서도 쓴다
window.SAB_ART = { tile, cardHTML, roleCard, goalFace, goalOpen, startFace, av, FACES };
if (!document.getElementById('title')) return;

$('#helpRoles').innerHTML = ['dig', 'sab'].map(r => `<figure>${roleCard(r)}<figcaption>${ROLE_LINE[r]}</figcaption></figure>`).join('');
$('#helpCards').innerHTML = [
  [{ t: 'path', shape: 'tW', dead: false }, '길', '맞닿은 변이 맞아야 놓인다. 돌리기로 180° 돌린다.'],
  [{ t: 'path', shape: 'h', dead: true }, '막힌 길', '변에는 구멍이 있지만 지나갈 수 없다. 사보타주가 앞머리를 막는 카드.'],
  [{ t: 'break', tools: ['pick'] }, '부수기', '곡괭이 · 램프 · 수레 중 하나를 부순다. 앞에 부서진 도구가 하나라도 있으면 길을 못 놓는다.'],
  [{ t: 'fix', tools: ['lamp', 'cart'] }, '고치기', '나나 남의 부서진 도구를 고친다. 둘이 그려진 카드는 그중 하나만.'],
  [{ t: 'rock' }, '낙석', '놓인 길 하나를 무너뜨려 뺀다. 사다리와 목표는 못 뺀다.'],
  [{ t: 'map' }, '지도', '덮인 목표 하나를 나만 들춰 본다.'],
].map(([c, n, d]) => `<li>${cardHTML(c)}<div><b>${n}</b>${d}</div></li>`).join('');
$('#helpTable').innerHTML = '<tr><th>인원</th>' + Object.keys(SR.SETUP).map(n => `<td>${n}</td>`).join('') + '</tr>'
  + [['sab', '사보타주'], ['dig', '난쟁이'], ['hand', '손패']].map(([k, l]) => `<tr><th>${l}</th>` + Object.values(SR.SETUP).map(v => `<td>${v[k]}</td>`).join('') + '</tr>').join('');
setTimeout(() => ['tiles', 'rock_board', 'card_front', 'card_back', 'faces', 'role_dig', 'role_sab', 'win_dig', 'win_sab', 'gold', 'coal', 'seal', 'ladder', 'map', 'rock', 'pick', 'lamp', 'cart', 'pick_x', 'lamp_x', 'cart_x', 'sign', 'sign_on', 'win_none', 'finale', 'nug1', 'nug2', 'nug3', 'pouch', ...[1, 2, 3, 4, 5, 6].map(i => 'role_dig_' + i), ...[1, 2, 3, 4].map(i => 'role_sab_' + i)].forEach(n => { new Image().src = art(n); }), 500);

/* ─────────────────────────── 상태 ─────────────────────────── */

let ws = null, me = null, S = null, skew = 0;
let specId = null, specCtx = null, specRejoin = false;
const marks = new Map();                             // 나만 보는 의심 표시 { 자리: 1 수상 · 2 믿음 }
let sel = null;                                      // { id, flip }
let turnFlag = false, turnCallT = 0;                 // 내 차례인지(탭 제목) · 명패 내려오는 타이머
let lastN = 0;                                       // 연출까지 마친 기록 번호
const isSpec = () => !!S && S.role === 'spec';
const store = (() => { try { sessionStorage.setItem('sab._', '1'); return sessionStorage; } catch (_) { const m = {}; return { getItem: k => m[k] || null, setItem: (k, v) => { m[k] = v; }, removeItem: k => { delete m[k]; } }; } })();
const K = { code: 'sab.code', token: 'sab.token', seen: 'sab.seen' };
const ls = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} } };
window.__S = () => S;
let qaHold = false;
if (/^(localhost|127\.)/.test(location.hostname) && new URLSearchParams(location.search).has('qa')) window.__feed = m => { qaHold = true; handle(m); };
if (/^(localhost|127\.)/.test(location.hostname)) window.__send = o => connect(() => send(o));   // 개발자 테스트(dev.html)가 이 창의 연결로 명령을 보낸다

const playerOf = id => (S ? S.players.find(p => p.id === id) : null);
const nameOf = id => { const p = playerOf(id); return p ? (p.id === me ? '나' : p.name.replace(/ \(봇\)$/, '')) : '누군가'; };
const subj = id => { if (id === me) return '내가'; const n = nameOf(id); return n + josa(n, '이', '가'); };
const myTurn = () => !!S && S.phase === 'playing' && S.step === 'play' && me != null && S.turn === me;
const selCard = () => (sel && S ? S.hand.find(c => c.id === sel.id) : null);

/* ─────────────────────────── 소리 ─────────────────────────── */

/* 삑삑거리는 합성음은 쓰지 않는다. 나무 · 걸쇠 · 종이 · 천 · 동전을 녹음한 소리(Kenney, CC0)를 빠르기와 세기를
   조금씩 바꿔 겹치고, 굴속처럼 짧게 울린다. 같은 소리가 두 번 똑같이 나지 않는다. */
let muted = ls.get('sab.mute') === '1', actx = null, dry = null, wet = null;
const bufs = {};
function ac() {
  if (muted) return null;
  try {
    if (!actx) {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      dry = actx.createGain(); dry.gain.value = .85; dry.connect(actx.destination);
      const n = Math.floor(actx.sampleRate * .7), ir = actx.createBuffer(2, n, actx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let k = 0; k < n; k++) { lp += (Math.random() * 2 - 1 - lp) * .22; d[k] = lp * Math.pow(1 - k / n, 4); } }
      const cv = actx.createConvolver(); cv.buffer = ir; wet = actx.createGain(); wet.gain.value = .5; wet.connect(cv).connect(actx.destination);
      for (const k of ['latch', 'cloth', 'page', 'knock', 'door_close', 'creak', 'coins', 'coins2', 'blade']) fetch(`/sound/${k}.mp3`).then(x => x.arrayBuffer()).then(b => actx.decodeAudioData(b)).then(b => { bufs[k] = b; }).catch(() => {});
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  } catch (_) { return null; }
}
/** 녹음 하나. rate 빠르기 · vol 세기 · at 몇 초 뒤 · len 여기까지만 · cave 울림 · dark 먹먹하게(Hz) */
function hit(name, { rate = 1, vol = .5, at = 0, len = 0, cave = .25, dark = 0 } = {}) {
  const c = ac(), b = bufs[name];
  if (!c || !b) return;
  const t = c.currentTime + at, src = c.createBufferSource(), g = c.createGain();
  src.buffer = b; src.playbackRate.value = rate * (.94 + Math.random() * .12);
  g.gain.setValueAtTime(vol * (.85 + Math.random() * .3), t);
  if (len) { g.gain.setValueAtTime(vol, t + len * .5); g.gain.linearRampToValueAtTime(0.0001, t + len); }
  let out = src;
  if (dark) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = dark; src.connect(f); out = f; }
  out.connect(g); g.connect(dry);
  if (cave) { const w = c.createGain(); w.gain.value = cave; g.connect(w).connect(wet); }
  src.start(t); if (len) src.stop(t + len + .02);
}
const sfx = {
  pop: () => hit('page', { rate: 1.7, vol: .3, len: .13, cave: .05 }),
  tap: () => hit('latch', { rate: 1.15, vol: .3, len: .12, cave: .08, dark: 3800 }),
  wood: () => hit('knock', { rate: .82, vol: .5, len: .22, cave: .3 }),
  turn: () => { hit('knock', { rate: 1.05, vol: .5, len: .16 }); hit('knock', { rate: 1.1, vol: .42, at: .15, len: .16 }); },
  dig: () => { hit('blade', { rate: .75, vol: .22, len: .16, dark: 3000 }); hit('knock', { rate: .6, vol: .6, at: .02 }); hit('cloth', { rate: .7, vol: .35, at: .07, dark: 1800 }); },
  cave: () => { hit('door_close', { rate: .55, vol: .8, cave: .6, dark: 1400 }); hit('cloth', { rate: .5, vol: .5, at: .1, dark: 1200 }); },
  smash: () => { hit('door_close', { rate: 1.35, vol: .6, len: .3 }); hit('creak', { rate: 1.9, vol: .35, at: .04, len: .2 }); hit('latch', { rate: .7, vol: .4, at: .09 }); },
  mend: () => [0, .17, .34].forEach((at, k) => hit('latch', { rate: [1.1, .9, 1.25][k], vol: .5, at, cave: .2 })),
  rock: () => { [0, .1, .21, .36, .5].forEach((at, k) => hit('door_close', { rate: .38 + k * .05, vol: .9 - k * .12, at, cave: .8, dark: 900 + k * 150 })); hit('cloth', { rate: .42, vol: .6, at: .3, dark: 900 }); },
  map: () => { hit('page', { rate: .85, vol: .5 }); hit('page', { rate: 1.1, vol: .3, at: .2 }); },
  toss: () => hit('cloth', { rate: 1.5, vol: .35, len: .25, cave: .08 }),
  gold: () => { hit('coins', { vol: .7, cave: .5 }); hit('coins2', { rate: .9, vol: .6, at: .3, cave: .5 }); hit('coins', { rate: 1.12, vol: .5, at: .55, cave: .5 }); },
  stone: () => { hit('knock', { rate: .42, vol: .9, cave: .7, dark: 1200 }); hit('knock', { rate: .5, vol: .4, at: .16, cave: .5, dark: 1000 }); },
  flip: () => hit('page', { rate: 1.3, vol: .4, len: .25, cave: .1 }),
  dark: () => { hit('door_close', { rate: .42, vol: .9, cave: .9, dark: 1000 }); hit('creak', { rate: .5, vol: .4, at: .35, cave: .8, dark: 1600 }); },
  coin: () => hit('coins2', { rate: 1.15, vol: .4, cave: .2 }),
};
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.disabled || b.closest('#hand, #dig, .seats, [data-hold]')) return;
  if (b.matches('.hang, .back, .btn.big')) sfx.wood(); else if (b.matches('.btn, .toggle, .seg button, .face-row button, .tabs button, .x, .chat-btn, .chat-x, .room-row, .reacts button, .kick')) sfx.tap();
}, true);
function syncMute() { $$('[data-mute]').forEach(b => { b.textContent = muted ? '🔇' : '🔊'; b.setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기'); }); }
$$('[data-mute]').forEach(b => { b.onclick = () => { muted = !muted; ls.set('sab.mute', muted ? '1' : '0'); syncMute(); ac(); }; });
syncMute();

/* ─────────────────────────── 접속 ─────────────────────────── */

let pingT = null, resting = false, wokeUp = false, restWhy = 0, leaving = false;
const hasSeat = () => !!(store.getItem(K.code) && store.getItem(K.token));
const dropSeat = () => { store.removeItem(K.code); store.removeItem(K.token); };
const send = obj => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };
const sendResume = () => send({ t: 'resume', code: store.getItem(K.code), token: store.getItem(K.token) });

function wake(e) {
  if (!resting) return;
  if (e.type === 'visibilitychange' && (document.hidden || restWhy === 4001)) return;
  resting = false;
  $('#toast').classList.remove('on');
  if (hasSeat()) { wokeUp = true; connect(sendResume); }
  else if (specCtx) rejoinSpec();
  else if (watching) watchRooms(true);
}
['pointerdown', 'keydown'].forEach(t => addEventListener(t, wake, true));
document.addEventListener('visibilitychange', wake);

function connect(onOpen) {
  if (ws && ws.readyState === 1) { onOpen && onOpen(); return; }
  if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; try { ws.close(); } catch (_) {} }
  const sock = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  sock.onopen = () => {
    if (sock !== ws) return;
    clearInterval(pingT);
    pingT = setInterval(() => send({ t: 'ping' }), 25_000);
    onOpen && onOpen();
  };
  sock.onmessage = e => {
    if (sock !== ws || qaHold) return;
    let m; try { m = JSON.parse(e.data); } catch (_) { return; }
    if (m.t === 'moved' || m.t === 'idle') {
      sock.why = m.t;
      sock.onclose({ code: m.t === 'moved' ? 4001 : 4000 });
      ws = null;
      try { sock.close(); } catch (_) {}
      return;
    }
    handle(m);
  };
  sock.onclose = e => {
    if (sock !== ws) return;
    clearInterval(pingT);
    const code = sock.why === 'moved' ? 4001 : sock.why === 'idle' ? 4000 : e.code;
    if (code === 4000 || code === 4001) {
      resting = true; restWhy = code;
      const t = $('#toast');
      t.textContent = code === 4000 ? '한동안 조작이 없어서 연결을 쉬고 있어요. 아무 곳이나 누르면 다시 붙어요.'
        : '다른 창에서 이 자리를 이어받았어요. 여기서 계속하려면 아무 곳이나 누르세요.';
      t.classList.add('on'); clearTimeout(toastT);
      return;
    }
    if (hasSeat()) { toast('연결이 끊겼어요. 다시 붙는 중…'); setTimeout(() => connect(sendResume), 1200); }
    else if (specCtx) { toast('연결이 끊겼어요. 다시 붙는 중…'); setTimeout(() => { if (specCtx && (!ws || ws.readyState > 1)) rejoinSpec(); }, 1200); }
    else if (watching) setTimeout(() => { if (watching && (!ws || ws.readyState > 1)) watchRooms(true); }, 3000);
    else show('title');
  };
}
function rejoinSpec() {
  if (!specCtx) return;
  specRejoin = true;
  connect(() => send({ t: 'join', code: specCtx.code, name: specCtx.name }));
}

function handle(m) {
  if (leaving) { if (m.t !== 'left' && m.t !== 'err') return; leaving = false; if (m.t === 'err') return; }
  switch (m.t) {
    case 'welcome':
      wokeUp = false; specRejoin = false;
      if (m.code !== chatRoom) { chatRoom = m.code; chatReset(); lastN = 0; S = null; marks.clear(); }
      history.replaceState(null, '', `?r=${m.code}`);
      if (m.role === 'spec') {
        me = null; specId = m.specId; specCtx = { code: m.code, name: myName() }; dropSeat();
        break;
      }
      me = m.you; specId = null; specCtx = null;
      store.setItem(K.code, m.code); store.setItem(K.token, m.token);
      if (m.seated) toast('자리가 났어요 — 이제 같이 해요');
      break;
    case 'state': {
      const prev = S;
      countGame(m);
      S = m;
      me = m.role === 'spec' ? null : (m.you != null ? m.you : me);
      if (m.now) skew = m.now - Date.now();
      render(prev);
      break;
    }
    case 'rooms': if (watching) renderRooms(m.list); break;
    case 'chat': addChat(m.spec ? `${m.name} (관전)` : m.name, m.text, m.from === (me != null ? me : specId)); break;
    case 'react': floatEmo(m.from, m.e); break;
    case 'peek': peekAt = m.goal; break;
    case 'ev': if (m.kind === 'joined' && m.by !== me) toast('누가 갱도로 들어왔어요'); break;
    case 'err':
      toast(m.fatal && wokeUp ? '오래 비워 둔 사이 방이 정리됐어요. 새로 열어 주세요.' : m.msg);
      if (m.fatal) { dropSeat(); specCtx = null; specId = null; S = null; show('title'); }
      else if (specRejoin) { specRejoin = false; specCtx = null; specId = null; show('title'); }
      wokeUp = false;
      break;
    case 'left':
      dropSeat(); specCtx = null; specId = null; S = null;
      history.replaceState(null, '', location.pathname);
      show('title');
      break;
  }
}

/* ─────────────────────────── 화면 ─────────────────────────── */

let screen = 'title', watching = false, toastT = null;
function show(id) {
  screen = id;
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  document.body.dataset.at = id;
  document.body.classList.toggle('in-game', id === 'game');
  if ((id === 'setup') !== watching) watchRooms(id === 'setup');
  if (id !== 'game' && turnFlag) { turnFlag = false; chatTitle(); }
  if (id !== 'game') { $('#ovl').hidden = true; $('#reveal').hidden = true; $('#logBox').hidden = true; }
  if (id === 'title' || id === 'setup') { chatRoom = null; chatReset(); $('#chatBtn').hidden = true; }
}
function watchRooms(on) {
  watching = on;
  if (on) connect(() => send({ t: 'rooms' })); else send({ t: 'unwatch' });
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), 2800);
}

/* ─────────────────────────── 채팅 (전 게임 공통) ─────────────────────────── */

let chatUnread = 0, chatRoom = null, chatAway = 0, chatPeekT = 0;
const chatTitle0 = document.title;
function chatReset() { $('#chatLog').textContent = ''; $('#chat').hidden = true; chatUnread = 0; chatBadge(); chatPeekOff(); chatAway = 0; chatTitle(); }
function chatOpen(on) {
  $('#chat').hidden = !on;
  if (!on) return;
  chatUnread = 0; chatBadge(); chatPeekOff();
  $('#chatText').focus();
  const log = $('#chatLog'); log.scrollTop = log.scrollHeight;
}
/* 위로 올려 읽는 중이면 새 글이 와도 끌어내리지 않는다 */
function chatAtEnd(log) { return !log.clientHeight || log.scrollHeight - log.scrollTop - log.clientHeight < 48; }
function chatFollow(log, atEnd, mine) {
  let more = log.querySelector('.chat-more');
  if (atEnd || mine) { if (more) more.remove(); log.scrollTop = log.scrollHeight; return; }
  if (!more) { more = document.createElement('button'); more.type = 'button'; more.className = 'chat-more'; more.textContent = '↓ 새 메시지'; more.onclick = () => { log.scrollTop = log.scrollHeight; }; }
  log.appendChild(more);
  if (!log._w) { log._w = true; log.addEventListener('scroll', () => { const m = log.querySelector('.chat-more'); if (m && chatAtEnd(log)) m.remove(); }); }
}
function addChat(name, text, mine) {
  const log = $('#chatLog'), atEnd = chatAtEnd(log), d = document.createElement('p');
  d.className = 'chat-msg' + (mine ? ' mine' : '');
  d.innerHTML = `<b>${esc(name)}</b>${esc(text)}`;
  log.appendChild(d);
  while (log.children.length > 60) log.removeChild(log.firstChild);
  chatFollow(log, atEnd, mine);
  if (mine) return;
  if ($('#chat').hidden) { chatUnread++; chatBadge(); chatPeek(name, text); }
  if (document.hidden || !document.hasFocus()) { chatAway++; chatTitle(); }
}
function chatBadge() {
  for (const n of [$('#chatN'), $('#chatN2')]) { n.textContent = chatUnread > 99 ? '99+' : chatUnread; n.hidden = !chatUnread; }
}
function chatPeek(name, text) {
  const p = $('#chatPeek');
  p.innerHTML = `<b>${esc(name)}</b>${esc(text)}`;
  p.hidden = false; p.style.animation = 'none'; void p.offsetWidth; p.style.animation = '';
  clearTimeout(chatPeekT);
  chatPeekT = setTimeout(chatPeekOff, Math.min(6000, Math.max(3000, 1200 + 70 * text.length)));
}
function chatPeekOff() { clearTimeout(chatPeekT); $('#chatPeek').hidden = true; }
function chatTitle() { document.title = (chatAway ? `(${chatAway > 99 ? '99+' : chatAway}) ` : '') + (turnFlag ? '▶ 내 차례 · ' : '') + chatTitle0; }
function chatBack() { if (chatAway && !document.hidden && document.hasFocus()) { chatAway = 0; chatTitle(); } }
document.addEventListener('visibilitychange', chatBack);
addEventListener('focus', chatBack);
function syncChatVisible() {
  const humans = S ? S.players.filter(p => !p.bot).length + (S.specs ? S.specs.length : 0) : 0;
  $('#chatBtn').hidden = !S || screen === 'title' || screen === 'setup';
  $('#chatWho').textContent = humans > 1 ? `${humans}명` : '지금은 나 혼자 — 초대 링크로 불러 보세요';
}
$('#chatBtn').onclick = $('#bChatBar').onclick = () => chatOpen($('#chat').hidden);
$('#chatPeek').onclick = () => chatOpen(true);
$('#chatX').onclick = () => chatOpen(false);
$('#chatForm').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#chatText').value.trim();
  if (!text) return;
  send({ t: 'chat', text });
  $('#chatText').value = '';
});

/* ─────────────────────────── 그리기 ─────────────────────────── */

let gameAt = 0;
function countGame(m) {
  const nr = window.norara;
  if (!nr) return;
  nr.live(m.role !== 'spec' && m.phase === 'playing');
  if (m.role === 'spec' || m.hostId !== (m.you != null ? m.you : me)) return;
  const humans = m.players.filter(p => !p.bot).length;
  if (m.phase === 'playing' && (!S || S.phase === 'lobby')) { gameAt = Date.now(); nr.ev('start', { n: humans, rounds: m.rounds }); }
  else if (m.phase === 'over' && gameAt) { nr.ev('end', { n: humans, sec: Math.round((Date.now() - gameAt) / 1000) }); gameAt = 0; }
}

function render(prev) {
  if (!S) return;
  document.body.classList.toggle('spec', isSpec());
  if (S.phase === 'lobby') { lastN = 0; if (screen !== 'lobby') { digClear(); show('lobby'); } renderLobby(); }
  else if (S.phase === 'playing') { if (screen !== 'game') { digClear(); show('game'); } renderGame(prev); }
  else { if (screen !== 'over') { show('over'); if (prev && S.result && (S.result.winners || []).includes(me)) sfx.gold(); } renderOver(); }
  syncChatVisible();
}

/* ── 대기실 ── */

let lobbyIds = new Set();
function renderLobby() {
  const old = lobbyIds; lobbyIds = new Set(S.players.map(p => p.id));   // 새로 온 사람만 튀어나온다
  const host = S.hostId === me, n = S.players.length, mine = playerOf(me);
  $('#lCode').textContent = S.code;
  $('#lCount').textContent = `${n} / ${S.max}명` + (S.specs.length ? ` · 관전 ${S.specs.length}` : '');
  $('#lSpecNote').hidden = !isSpec();
  const su = SR.SETUP[n];
  $('#lRule').innerHTML = su
    ? `<b>${n}명</b> — 역할 카드 ${su.sab + su.dig}장(사보타주 <b class="bad">${su.sab}</b> · 난쟁이 <b>${su.dig}</b>)을 섞어 한 장씩, 한 장은 덮어 둔다<br><small>손패 ${su.hand}장 · 세 판</small>`
    : `<b>${S.min}명</b>부터 내려갈 수 있어요<br><small>빈 자리는 봇을 부르세요</small>`;
  $('#lPlayers').innerHTML = S.players.map(p => `<li class="seat-card${p.id === me ? ' mine' : ''}${old.has(p.id) ? '' : ' in'}">${av(p.face, 'big')}<span class="nm">${esc(p.name)}</span>
      <span class="badges">${p.id === S.hostId ? '<i class="badge host">방장</i>' : ''}${p.id === me ? '<i class="badge">나</i>' : ''}${p.bot ? '<i class="badge">봇</i>' : ''}${!p.bot && !p.connected ? '<i class="badge off">끊김</i>' : ''}</span>
      ${host && p.id !== me ? `<button class="kick" data-kick="${p.id}" aria-label="내보내기">✕</button>` : ''}</li>`).join('')
    + Array.from({ length: Math.max(0, Math.min(S.max, Math.max(5, n + 1)) - n) }, () => '<li class="seat-card empty">빈 자리</li>').join('');
  $('#lFaceBox').hidden = !mine;
  $('#faceRow').innerHTML = FACES.map(f => `<button data-face="${f}" class="${mine && mine.face === f ? 'on' : ''}"${S.players.some(p => p.id !== me && p.face === f) ? ' disabled' : ''}>${av(f)}</button>`).join('');
  $('#lHostBox').classList.toggle('hidden', !host);
  $('#lWait').classList.toggle('hidden', host);
  $$('#segTime button').forEach(b => b.classList.toggle('on', Number(b.dataset.ms) === S.cfg.turnLimit));
  for (const [id, v] of [['tGold', S.cfg.optGold], ['tPriv', S.cfg.priv], ['tSpec', S.cfg.spec]]) $('#' + id).setAttribute('aria-checked', String(!!v));
  $('#bBot').disabled = n >= S.max;
  $('#bStart').disabled = n < S.min;
}

/* ── 열린 방 ── */

function renderRooms(list) {
  $('#roomCount').textContent = list.length ? `${list.length}곳` : '';
  $('#roomEmpty').hidden = list.length > 0;
  $('#roomList').innerHTML = list.map(r => {
    const watch = r.state !== 'wait', off = r.priv || (watch && !r.spec);
    const label = r.state === 'wait' ? '기다리는 중' : (r.state === 'full' ? '가득 참' : `${r.round}판째`) + (r.spec && !r.priv ? ' · 관전' : '');
    return `<li><button class="room-row" ${r.priv ? '' : `data-code="${esc(r.code)}"`}${off ? ' disabled' : ''}>${av(r.face)}
      <span class="rr-main"><span class="rr-host">${esc(r.host || '이름 없음')}의 갱도</span><span class="rr-meta">${r.priv ? '비공개' : `<b>${esc(r.code)}</b>`} · ${r.n}/${r.max}명${r.watching ? ` · 관전 ${r.watching}` : ''}</span></span>
      <span class="rr-st ${esc(r.state)}">${label}</span></button></li>`;
  }).join('');
}

/* ── 판 ── */

function cellsOf(board) {
  const m = new Map();
  for (const c of board) m.set(SR.key(c.x, c.y), { kind: c.kind, shape: c.shape, dead: c.dead, flip: c.flip, goal: c.goal, treasure: c.treasure, open: c.kind === 'goal' ? !!c.open : true });
  return m;
}

function renderGame(prev) {
  const c0 = selCard();
  if (!c0) sel = null;
  const nowMine = myTurn();
  if (nowMine && !(prev && prev.phase === 'playing' && prev.turn === me && prev.step === 'play')) turnCall();
  $('#game').classList.toggle('myturn', nowMine);
  if (turnFlag !== nowMine) { turnFlag = nowMine; chatTitle(); }
  const fresh = (S.log || []).filter(e => e.n > lastN);
  const first = !lastN;
  if (S.log && S.log.length) lastN = S.log[S.log.length - 1].n;
  const from = {};                                    // 움직이기 전 자리를 먼저 재 둔다
  if (!first) for (const e of fresh) { const a = e.by != null && anchorOf(e.by); if (a) from[e.by] = a.getBoundingClientRect(); }

  $('#gRound').innerHTML = `<b>${S.round}</b> / ${S.rounds}판`;
  $('#gSpecN').hidden = !S.specs.length && !isSpec();
  $('#gSpecN').textContent = isSpec() ? '관전 중' : `관전 ${S.specs.length}`;
  if (fresh.some(e => e.k === 'round')) { marks.clear(); peekAt = null; }
  renderSeats(); renderMe(); renderDig(); renderHand(); renderPiles(); renderLog();
  if (!first) playFx(fresh, from);
  renderReveal();
  renderPeek();
  renderRoundEnd();
}

function turnLine() {
  const t = $('#turnLine');
  if (S.step !== 'play') { t.className = 'turnline'; t.textContent = ''; return; }
  const p = playerOf(S.turn), mine = S.turn === me;
  t.className = 'turnline' + (mine ? ' mine' : '');
  t.innerHTML = mine ? '<span class="tl-in">내 차례</span>'
    : `<span class="tl-in">${p ? av(p.face) : ''}<b>${esc(nameOf(S.turn))}</b> 차례${isSpec() ? '' : '<small>기다리는 중</small>'}</span>`;
}
/** 차례가 나한테 넘어오면 — 판 한가운데 명패가 한 번 내려오고, 노크 두 번(녹음) */
function turnCall() {
  sfx.turn();
  try { if (navigator.vibrate) navigator.vibrate(90); } catch (_) {}
  const el = $('#turnCall');
  el.hidden = false; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  clearTimeout(turnCallT); turnCallT = setTimeout(() => { el.hidden = true; el.classList.remove('go'); }, 1700);
}

/* ── 자리 ── */

function targetsOf() {
  const c = selCard(), out = {};
  if (!myTurn() || !c || (c.t !== 'break' && c.t !== 'fix')) return out;
  for (const p of S.players) {
    const tool = c.t === 'break' ? (p.id !== me && !p.broken.includes(c.tools[0]) && p.broken.length < 3 ? c.tools[0] : null) : c.tools.find(t => p.broken.includes(t));
    if (tool) out[p.id] = tool;
  }
  return out;
}
const toolSlots = p => `<span class="tools">${TOOLS.map(t => `<img class="${p.broken.includes(t) ? 'bad' : ''}" src="${art(p.broken.includes(t) ? t + '_x' : t)}" alt="" title="${SR.TOOL_NAME[t]}${p.broken.includes(t) ? ' 부서짐' : ''}" data-tool="${t}">`).join('')}</span>`;
function seatHTML(p, tg) {
  const c = selCard(), now = S.step === 'play' && S.turn === p.id;
  const cls = ['seat', now && 'now', p.broken.length && 'stuck', !p.bot && !p.connected && 'off', tg[p.id] && (c.t === 'fix' ? 'target heal' : 'target')].filter(Boolean).join(' ');
  return `<button class="${cls}" data-seat="${p.id}" ${tg[p.id] ? '' : 'tabindex="-1"'}>${av(p.face)}
    <span class="sid"><b class="nm">${esc(p.name.replace(/ \(봇\)$/, ''))}</b><span class="sub"><i class="hc"></i>${p.hand}${!p.bot && !p.connected ? ' · 끊김' : ''}</span>${toolSlots(p)}</span>${marks.get(p.id) ? `<i class="mark ${MARK[marks.get(p.id)][0]}">${MARK[marks.get(p.id)][1]}</i>` : ''}${now ? '<i class="tbar"><i></i></i>' : ''}</button>`;
}
function renderSeats() {
  const ids = S.order.length ? S.order : S.players.map(p => p.id);
  const i = ids.indexOf(me);
  const opp = (i < 0 ? ids : ids.slice(i + 1).concat(ids.slice(0, i))).map(playerOf).filter(Boolean);
  const tg = targetsOf(), wide = innerWidth > 900;
  const half = wide ? Math.ceil(opp.length / 2) : opp.length;
  const L = opp.slice(0, half), R = opp.slice(half);
  if (wide) L.reverse();                              // 내 왼쪽부터 시계 방향으로 올라가 오른쪽으로 내려온다
  $('#seatsL').innerHTML = L.map(p => seatHTML(p, tg)).join('');
  $('#seatsR').innerHTML = R.map(p => seatHTML(p, tg)).join('');
  $('.shaft').style.setProperty('--n', Math.max(L.length, R.length));
  turnLine();
}
function renderMe() {
  const p = playerOf(me), z = $('#meZone');
  $('#roleMini').hidden = !S.myRole;
  if (S.myRole && $('#roleMini').dataset.r !== S.myRole + S.round) { $('#roleMini').dataset.r = S.myRole + S.round; $('#roleMini').innerHTML = holdCard(roleCard(S.myRole, seatNo(me))) + '<em>꾹 눌러 보기</em>'; }
  z.hidden = !p; $('#reacts').hidden = !p;
  if (!p) return;
  const now = myTurn(), tg = targetsOf();
  z.className = `me seat${now ? ' now' : ''}${p.broken.length ? ' stuck' : ''}${tg[me] ? ' target heal' : ''}`;
  z.dataset.seat = me;
  z.innerHTML = `${av(p.face)}<span class="sid"><b class="nm">${esc(p.name)}</b><span class="sub"><i class="hc"></i>${p.hand}</span>${toolSlots(p)}</span>${now ? '<i class="tbar"><i></i></i>' : ''}`;
}
$('#reacts').innerHTML = EMO.map((e, i) => `<button data-e="${i}">${e}</button>`).join('');
$('#game').addEventListener('click', e => {
  const r = e.target.closest('[data-e]');
  if (r) { send({ t: 'react', e: Number(r.dataset.e) }); return; }
  const s = e.target.closest('[data-seat]');
  if (!s) return;
  const id = Number(s.dataset.seat), tool = targetsOf()[id];
  if (tool) return act({ target: id, tool });
  if (id !== me && !isSpec() && S.step === 'play' && !selCard()) { marks.set(id, ((marks.get(id) || 0) + 1) % 3); sfx.tap(); renderSeats(); }
});

/* ── 굴 ── */

const dig = { cells: new Map(), view: null, px: 0 };
function digClear() { dig.cells.clear(); dig.view = null; $('#dig').textContent = ''; }
function viewOf(cells) {
  const { x: sx, y: sy } = SR.START;
  let x0 = sx - 1, x1 = sx + 9, y0 = sy - 3, y1 = sy + 3;
  for (const [k, c] of cells) {
    const [x, y] = k.split(',').map(Number);
    if (c.kind === 'goal') continue;
    x0 = Math.min(x0, x - 1); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y - 1); y1 = Math.max(y1, y + 1);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(SR.COLS - 1, x1); y1 = Math.min(SR.ROWS - 1, y1);
  return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function layoutDig() {
  const wrap = $('#digWrap'), b = innerWidth > 900 ? 28 : 14;
  const v = dig.view;
  if (!v || !wrap.clientWidth) return;
  const px = dig.px = Math.max(18, Math.floor(Math.min((wrap.clientWidth - b * 2 - 4) / v.w, (wrap.clientHeight - b * 2 - 4) / v.h, 110)));
  const d = $('#dig');
  $('#digFrame').style.setProperty('--fb', b + 'px');
  d.style.setProperty('--px', px + 'px');
  d.style.setProperty('--x0', v.x0); d.style.setProperty('--y0', v.y0);
  d.style.width = v.w * px + 'px'; d.style.height = v.h * px + 'px';
}
new ResizeObserver(() => { if (screen === 'game') layoutDig(); }).observe($('#digWrap'));
addEventListener('resize', () => { if (screen === 'game' && S) { renderSeats(); layoutDig(); layoutHand(); } });

const claimChips = list => (list.length ? `<span class="claims">${list.map(q => { const p = playerOf(q.by); return `<i class="cl ${q.v ? 'g' : 's'}" title="${esc(nameOf(q.by))}: ${q.v ? '금' : '돌'}">${av(p ? p.face : 'gray')}<b>${q.v ? '금' : '돌'}</b></i>`; }).join('')}</span>` : '');

function renderDig() {
  const root = $('#dig'), cells = cellsOf(S.board || []), lit = SR.reach(cells);
  dig.view = viewOf(cells); layoutDig();
  const firstPaint = !dig.cells.size;
  // 사라진 칸 — 무너져 내린다
  for (const [k, n] of dig.cells) if (!cells.has(k)) { dig.cells.delete(k); n.el.classList.add('gone'); setTimeout(() => n.el.remove(), 700); }
  for (const [k, c] of cells) {
    const [x, y] = k.split(',').map(Number);
    const know = c.kind === 'goal' && !c.open && S.knows && S.knows[c.goal] != null;
    const said = c.kind === 'goal' && !c.open ? (S.claims || []).filter(q => q.goal === c.goal) : [];
    const sig = [c.kind, c.shape, c.flip, c.dead, c.open, c.treasure, know, said.map(q => q.by + '' + q.v)].join();
    let n = dig.cells.get(k);
    if (!n) {
      n = { el: document.createElement('div'), sig: '' };
      n.el.style.setProperty('--x', x); n.el.style.setProperty('--y', y);
      n.el.dataset.k = k; if (c.kind === 'goal') n.el.dataset.goal = c.goal;
      root.append(n.el); dig.cells.set(k, n);
      if (!firstPaint) n.fresh = true;
    }
    if (n.sig !== sig) {
      const flipped = n.sig && c.kind === 'goal' && c.open && !n.open;
      n.sig = sig; n.open = c.open;
      n.el.innerHTML = c.kind === 'start' ? startFace() : c.kind === 'goal' ? (c.open ? goalOpen(c) : goalFace(know) + claimChips(said)) : tile(c.shape, c.flip, c.dead);
      if (flipped) n.flip = true;
    }
    n.el.className = ['cell', c.kind, c.kind === 'goal' && (c.open ? 'open' : 'shut'), c.open && c.treasure && 'treasure', lit.has(k) ? 'lit' : 'dim', n.fresh && 'fresh', n.flip && 'flip', know && 'known'].filter(Boolean).join(' ');
  }
  drawSpots(cells, lit);
}

/** 고른 카드로 누를 수 있는 자리 */
function drawSpots(cells, lit) {
  $$('#dig .spot').forEach(n => n.remove());
  const c = selCard();
  if (!myTurn() || !c) return;
  const add = (x, y, cls, html, fn) => {
    const b = document.createElement('button');
    b.className = 'spot ' + cls; b.innerHTML = html;
    b.style.setProperty('--x', x); b.style.setProperty('--y', y);
    b.onclick = fn; $('#dig').append(b);
  };
  if (c.t === 'path') {
    if (playerOf(me).broken.length) return;
    const at = new Map();
    for (const s of SR.spots(cells, c, lit)) { const k = SR.key(s.x, s.y); (at.get(k) || at.set(k, []).get(k)).push(s); }
    for (const list of at.values()) {                 // 돌려야만 맞는 자리는 알아서 돌려 놓는다
      const s = list.find(v => !!v.flip === !!sel.flip) || list[0];
      add(s.x, s.y, 'sp-path', tile(c.shape, s.flip, c.dead), () => { send({ t: 'path', card: c.id, x: s.x, y: s.y, flip: !!s.flip }); sel = null; renderPick(); });
    }
  } else if (c.t === 'rock') {
    for (const [k, v] of cells) if (v.kind === 'path') { const [x, y] = k.split(',').map(Number); add(x, y, 'sp-rock', `<img src="${art('rock')}" alt="">`, () => act({ x, y })); }
  } else if (c.t === 'map') {
    for (const [k, v] of cells) if (v.kind === 'goal' && !v.open) { const [x, y] = k.split(',').map(Number); add(x, y, 'sp-map', `<img src="${art('map')}" alt="">`, () => act({ goal: v.goal })); }
  }
}
function act(extra) { const c = selCard(); if (!c) return; send(Object.assign({ t: 'act', card: c.id }, extra)); sel = null; renderPick(); }
/** 고른 카드만 바뀌었을 때 */
function renderPick() { renderSeats(); renderMe(); renderHand(); renderPiles(); const c = cellsOf(S.board || []); drawSpots(c, SR.reach(c)); }

/* ── 손패 ── */

let handIds = [];
function renderHand() {
  const mine = playerOf(me), box = $('#hand');
  const turn = myTurn(), cells = cellsOf(S.board || []);
  const usable = turn && mine ? new Set(SR.moves(cells, { id: me, hand: S.hand, broken: mine.broken }, S.players.map(p => ({ id: p.id, broken: p.broken }))).filter(m => m.k !== 'toss').map(m => m.card.id)) : null;
  const neu = new Set(S.hand.map(c => c.id).filter(id => !handIds.includes(id)));
  const spot = handSpots(S.hand.length);
  box.innerHTML = S.hand.map((c, i) => {
    const on = sel && sel.id === c.id;
    return `<button class="hcard${on ? ' on' : ''}${usable && !usable.has(c.id) ? ' weak' : ''}${!turn ? ' rest' : ''}${neu.has(c.id) ? ' new' : ''}" style="${spot[i]}" data-id="${c.id}">${cardHTML(c, on && sel.flip)}</button>`;
  }).join('');
  handIds = S.hand.map(c => c.id);
  const c = selCard(), h = $('#hint');
  document.querySelector('.ticker').classList.toggle('my', turn);
  h.textContent = isSpec() ? '역할과 손패는 보이지 않아요' : !turn ? '' : !S.hand.length ? '손패가 없어 그냥 넘어가요'
    : !c ? (mine.broken.length ? '도구가 부서져 길을 못 놓아요 — 행동 카드를 쓰거나 한 장 버리세요' : '낼 카드를 고르세요')
      : !usable.has(c.id) ? '지금은 쓸 데가 없는 카드 — 버릴 수는 있어요'
        : { path: '빛나는 자리를 누르세요', break: '도구를 부술 난쟁이를 누르세요', fix: '고쳐 줄 난쟁이를 누르세요', map: '들춰 볼 목표를 누르세요', rock: '무너뜨릴 길을 누르세요' }[c.t];
}
function layoutHand() { const b = [...$('#hand').children], s = handSpots(b.length); b.forEach((n, i) => { n.style.cssText = s[i]; }); }
/** 부채꼴 자리. 다 그린 뒤에 옮기면 그릴 때마다 미끄러지니 그리기 전에 정해 둔다 */
function handSpots(n) {
  const box = $('#hand');
  const w = parseFloat(getComputedStyle(box).getPropertyValue('--cw')) || 92;
  const step = Math.min(w + 6, (box.clientWidth - w - 8) / Math.max(1, n - 1));
  return Array.from({ length: n }, (_, i) => { const k = i - (n - 1) / 2; return `--dx:${k * step}px;--rot:${k * 2.6}deg;--dy:${k * k * 2.2}px`; });
}
$('#hand').addEventListener('click', e => {
  const b = e.target.closest('[data-id]');
  if (!b || !myTurn()) return;
  const c = S.hand.find(x => String(x.id) === b.dataset.id);
  if (!c) return;
  sel = sel && sel.id === c.id ? null : { id: c.id, flip: false };
  sfx.pop(); renderPick();
});
function renderPiles() {
  const c = selCard();
  $('#deckN').textContent = S.deck; $('#deckPile').classList.toggle('empty', !S.deck);
  $('#tossN').textContent = S.tossed || '';
  $('#bToss').disabled = !(myTurn() && c);
  $('#bFlip').hidden = !(myTurn() && c && c.t === 'path' && !SR.symmetric(c.shape));
}
$('#bToss').onclick = () => { const c = selCard(); if (!c || !myTurn()) return; send({ t: 'toss', card: c.id }); sel = null; renderPick(); };
$('#bFlip').onclick = () => { if (sel) { sel.flip = !sel.flip; sfx.flip(); renderPick(); } };

/* ── 꾹 눌러 보기 — 옆 사람에게 들키지 않게 (뱅과 같다) ── */
const holdOff = () => $$('.hold.open').forEach(n => n.classList.remove('open'));
document.addEventListener('pointerdown', e => {
  const h = e.target.closest('[data-hold]');
  if (!h || (e.pointerType === 'mouse' && e.button)) return;
  e.preventDefault(); holdOff(); h.classList.add('open'); sfx.flip();
});
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, holdOff);
document.addEventListener('pointerout', e => { const h = e.target.closest && e.target.closest('[data-hold]'); if (h && !(e.relatedTarget && h.contains(e.relatedTarget))) h.classList.remove('open'); });
addEventListener('blur', holdOff);
document.addEventListener('visibilitychange', holdOff);
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-hold]')) e.preventDefault(); });
document.addEventListener('keydown', e => { const h = document.activeElement && document.activeElement.querySelector && document.activeElement.querySelector('[data-hold]'); if (h && (e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); h.classList.add('open'); } });
document.addEventListener('keyup', holdOff);

/* ── 시간 ── */

setInterval(() => {
  if (!S || screen !== 'game' || S.step !== 'play') return;
  const left = S.turnEndsAt ? Math.max(0, S.turnEndsAt - (Date.now() + skew)) : 0;
  $$('.tbar').forEach(b => {
    b.hidden = !S.turnEndsAt;
    b.firstChild.style.width = (S.cfg.turnLimit ? Math.min(100, left / S.cfg.turnLimit * 100) : 0) + '%';
    b.classList.toggle('hot', left < 7000);
  });
}, 250);

/* ── 기록 ── */

function logText(e) {
  const w = e.by != null ? `<b>${esc(subj(e.by))}</b> ` : '';
  const t = e.target != null ? esc(e.target === e.by ? '제' : nameOf(e.target) + (e.target === me ? '' : '의')) : '';
  const tool = e.tool ? SR.TOOL_NAME[e.tool] + josa(SR.TOOL_NAME[e.tool], '을', '를') : '';
  switch (e.k) {
    case 'round': return `${e.round}판 시작`;
    case 'path': return w + (e.dead ? '막힌 길을 놓았다' : '길을 놓았다');
    case 'break': return `${w}${e.target === me ? '내' : t} ${tool} 부쉈다`;
    case 'fix': return `${w}${e.target === me && e.by !== me ? '내' : t} ${tool} 고쳤다`;
    case 'map': return `${w}${GOAL_NAME[e.goal]} 목표를 엿봤다`;
    case 'claim': return `${w}말했다 — ${GOAL_NAME[e.goal]} 목표는 ${e.v ? '금' : '돌'}`;
    case 'rock': return `${w}굴을 무너뜨렸다`;
    case 'toss': return `${w}한 장 버렸다`;
    case 'skip': return `${w}손패가 없어 넘어갔다`;
    case 'auto': return w + (e.why === 'time' ? '시간이 다 돼 알아서 두었다' : '자리를 비워 알아서 두었다');
    case 'goal': return `${GOAL_NAME[e.goal]} 목표가 뒤집혔다 — ${e.treasure ? '금이다!' : '돌이다'}`;
    case 'end': return e.who === 'dig' ? '난쟁이가 이겼다' : e.noSab ? '사보타주가 없었다 — 금은 없다' : '사보타주가 이겼다';
  }
  return '';
}
function renderLog() {
  const log = S.log || [];
  $('#logList').innerHTML = log.map(e => `<li class="k-${e.k}">${logText(e)}</li>`).reverse().join('');
  const last = [...log].reverse().find(e => e.k !== 'round');
  $('#ticker').innerHTML = last ? logText(last) : '';
}

/* ─────────────────────────── 연출 ─────────────────────────── */

const anchorOf = id => { const s = document.querySelector(`#game [data-seat="${id}"] .av`); return s; };
const cellRect = k => { const n = dig.cells.get(k); return n && n.el.getBoundingClientRect(); };

/** 그림 하나를 a 에서 b 로 날린다 */
function fly(html, a, b, { size = 70, dur = 480, spin = 0, end = 1, arc = 40, stay = 0 } = {}) {
  if (!a || !b || REDUCED) return Promise.resolve();
  const n = document.createElement('div');
  n.className = 'flyer'; n.innerHTML = html;
  n.style.width = size + 'px';
  document.body.append(n);
  const p = r => [r.left + r.width / 2 - size / 2, r.top + r.height / 2 - n.offsetHeight / 2];
  const [x0, y0] = p(a), [x1, y1] = p(b), T = (x, y, s, r) => `translate(${x}px,${y}px) scale(${s}) rotate(${r}deg)`;
  const an = n.animate([
    { transform: T(x0, y0, .5, -spin), opacity: .2 },
    { transform: T((x0 + x1) / 2, (y0 + y1) / 2 - arc, 1.12, -spin / 2), opacity: 1, offset: .5 },
    { transform: T(x1, y1, end, 0), opacity: 1 },
  ], { duration: dur, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
  return new Promise(r => { an.onfinish = () => { r(); setTimeout(() => n.remove(), stay); }; setTimeout(r, dur + 80); setTimeout(() => n.remove(), dur + stay + 400); });
}
function shake(node, big) { if (node && !REDUCED) node.animate([0, -1, 1, -.7, .6, -.3, 0].map(v => ({ transform: `translate(${v * (big ? 9 : 5)}px, ${v * (big ? -5 : 2)}px)` })), { duration: big ? 560 : 360 }); }
let bannerT = 0;
function banner(html, cls = '', ms = 1700) {
  const b = $('#banner');
  b.className = 'banner ' + cls; b.innerHTML = html; b.hidden = false;
  b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
  clearTimeout(bannerT);
  bannerT = setTimeout(() => { b.hidden = true; }, ms);
}
function floatEmo(id, e) {
  const a = anchorOf(id);
  if (!a || screen !== 'game') return;
  const r = a.getBoundingClientRect(), n = document.createElement('div');
  n.className = 'float-emo'; n.textContent = EMO[e] || '';
  n.style.left = r.left + r.width / 2 + 'px'; n.style.top = r.top + 'px';
  document.body.append(n); setTimeout(() => n.remove(), 1800);
}

function playFx(list, from) {
  for (const e of list) {
    const a = from[e.by];
    if (e.k === 'path') {
      const k = SR.key(e.x, e.y), n = dig.cells.get(k), r = cellRect(k);
      if (!n) continue;
      n.fresh = true;
      const go = () => { n.el.classList.remove('coming'); n.el.classList.add('fresh'); (e.dead ? sfx.cave : sfx.dig)(); dust.burst(cellRect(k) || r, e.dead ? 26 : 14, false); setTimeout(() => { n.fresh = false; n.el.classList.remove('fresh'); }, 700); };
      if (a && !REDUCED) { n.el.classList.add('coming'); fly(`<span class="slab">${n.el.innerHTML}</span>`, a, r, { size: dig.px, dur: 420 }).then(go); } else go();
    } else if (e.k === 'break') {
      const t = anchorOf(e.target), img = document.querySelector(`#game [data-seat="${e.target}"] [data-tool="${e.tool}"]`);
      fly(`<img src="${art(e.tool + '_x')}" alt="">`, a, t && t.getBoundingClientRect(), { size: 92, spin: 220, stay: 260 }).then(() => {
        sfx.smash(); shake(t && t.closest('.seat')); if (t) dust.burst(t.getBoundingClientRect(), 16, false);
        if (img) img.animate([{ transform: 'scale(2.4)' }, { transform: 'scale(1)' }], { duration: 320 });
        if (e.target === me) banner(`<img src="${art(e.tool + '_x')}" alt=""><span>${esc(subj(e.by))} 내 ${SR.TOOL_NAME[e.tool]}${josa(SR.TOOL_NAME[e.tool], '을', '를')} 부쉈다</span>`, 'bad');
      });
    } else if (e.k === 'fix') {
      const t = anchorOf(e.target);
      fly(`<img src="${art(e.tool)}" alt="">`, a, t && t.getBoundingClientRect(), { size: 80, spin: -120, stay: 200 }).then(() => { sfx.mend(); if (t) dust.burst(t.getBoundingClientRect(), 14, true); });
    } else if (e.k === 'map') {
      const k = SR.key(SR.GOALS[e.goal].x, SR.GOALS[e.goal].y);
      fly(`<img src="${art('map')}" alt="">`, a, cellRect(k), { size: 76, spin: 30, stay: 420 }); sfx.map();
    } else if (e.k === 'claim') {
      setTimeout(() => sayBubble(e.by, `${GOAL_NAME[e.goal]} 목표는 <b class="${e.v ? 'g' : 's'}">${e.v ? '금' : '돌'}</b>이야`), 500);
    } else if (e.k === 'rock') {
      const d = $('#digFrame').getBoundingClientRect(), s = dig.px, x = d.left + (e.x - dig.view.x0) * s + (innerWidth > 900 ? 28 : 14), y = d.top + (e.y - dig.view.y0) * s + (innerWidth > 900 ? 28 : 14);
      const r = { left: x, top: y, width: s, height: s };
      fly(`<img src="${art('rock')}" alt="">`, { left: x, top: y - 320, width: s, height: s }, r, { size: s * 1.5, dur: 320, arc: 0, stay: 240 }).then(() => { sfx.rock(); shake($('#digFrame'), true); dust.burst(r, 44, false); });
    } else if (e.k === 'toss') {
      fly('<i class="cback"></i>', a, $('#bToss').getBoundingClientRect(), { size: 44, spin: 40, dur: 380 }); sfx.toss();
    } else if (e.k === 'goal') {
      const k = SR.key(SR.GOALS[e.goal].x, SR.GOALS[e.goal].y), n = dig.cells.get(k);
      setTimeout(() => {
        if (n) { n.el.classList.add('flip'); setTimeout(() => { n.flip = false; n.el.classList.remove('flip'); }, 900); }
        sfx.flip();
        setTimeout(() => {
          const r = cellRect(k);
          if (e.treasure) { sfx.gold(); if (r) dust.burst(r, 90, true); banner(`<img src="${art('gold')}" alt=""><b>금이다!</b>`, 'gold', 2200); }
          else { sfx.stone(); if (r) dust.burst(r, 20, false); banner(`<img src="${art('coal')}" alt=""><b>돌이다…</b>`, 'stone'); }
        }, 350);
      }, 520);
    } else if (e.k === 'end' && e.who === 'sab' && !e.noSab) setTimeout(sfx.dark, 300);
  }
}

/* ── 지도 — 본 것은 눌러야 보이고, 뭐라고 말할지는 내 마음이다 ── */

let peekAt = null;
function renderPeek() {
  const b = $('#peekBox'), g = peekAt;
  if (g == null || !S || S.step !== 'play' || !S.knows || S.knows[g] == null) { peekAt = null; b.hidden = true; b.dataset.k = ''; return; }
  const mine = (S.claims || []).find(c => c.by === me && c.goal === g), key = [S.round, g, S.knows[g], mine ? mine.v : ''].join();
  b.hidden = false;
  if (b.dataset.k === key) return;                    // 누르고 있는 동안 다시 그리면 손에서 놓친다
  b.dataset.k = key;
  const t = S.knows[g];
  b.innerHTML = `<button class="x" data-say="x" aria-label="닫기">✕</button><p class="pk-t">${GOAL_NAME[g]} 목표</p>
    <div class="pk-card">${holdCard(`<span class="pk-f ${t ? 'gold' : ''}"><img src="${art(t ? 'gold' : 'coal')}" alt=""><b>${t ? '금' : '돌'}</b></span>`)}</div>
    <p class="pk-h">${HOLD}</p>
    ${mine ? `<p class="pk-said">모두에게 <b>${mine.v ? '금' : '돌'}</b>이라고 말했어요</p>` : `<p class="pk-q">뭐라고 말할까 <small>거짓말해도 된다</small></p>
    <div class="pk-acts"><button class="btn" data-say="1">금이더라</button><button class="btn" data-say="0">돌이더라</button><button class="btn ghost" data-say="x">말 안 한다</button></div>`}`;
}
$('#peekBox').addEventListener('click', e => {
  const b = e.target.closest('[data-say]');
  if (!b) return;
  if (b.dataset.say !== 'x') send({ t: 'say', goal: peekAt, v: b.dataset.say === '1' });
  peekAt = null; renderPeek();
});
$('#dig').addEventListener('click', e => { const n = e.target.closest('.cell.known'); if (n) { peekAt = Number(n.dataset.goal); renderPeek(); } });
function sayBubble(id, html) {
  const a = anchorOf(id), seat = a && a.closest('.seat');
  if (!seat) return;
  const r = seat.getBoundingClientRect(), n = document.createElement('div'), right = r.left > innerWidth / 2;
  n.className = 'saying' + (innerWidth <= 900 ? ' down' : right ? ' right' : ''); n.innerHTML = html;
  document.body.append(n);
  const w = n.offsetWidth;
  if (innerWidth <= 900) { n.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px'; n.style.top = r.bottom + 4 + 'px'; }
  else { n.style.left = (right ? r.left - w - 10 : r.right + 10) + 'px'; n.style.top = r.top + r.height / 2 - 22 + 'px'; }
  setTimeout(() => n.remove(), 3600);
}

/* ── 나만 보는 표시 — 자리를 누르면 의심 → 믿음 → 없음 ── */
const MARK = [null, ['sus', '수상'], ['ok', '믿음']];

/* ── 역할 공개 ── */

function renderReveal() {
  if (!S.myRole || S.step !== 'play') return;
  const key = `${S.code}-${S.gameNo}-${S.round}`;
  if (store.getItem(K.seen) === key) return;
  store.setItem(K.seen, key);
  const r = $('#reveal'), sab = SR.SETUP[S.players.length] ? SR.SETUP[S.players.length].sab : 0;
  r.innerHTML = `<p class="rv-top">${S.round}판</p><p class="rv-name">나는 누구인가</p>
    <div class="rv-card">${holdCard(roleCard(S.myRole, seatNo(me)) + `<span class="rv-line">${ROLE_LINE[S.myRole]}</span>`)}</div>
    <p class="rv-hold">카드를 꾹 누르고 있으면 내 역할이 보여요<small>떼면 다시 뒷면 — 옆 사람에게 들키지 않게</small></p>
    <button class="btn gold big" id="rvOk">확인했다</button>
    <p class="rv-foot">역할 ${S.players.length + 1}장 중 사보타주는 ${sab}장, 한 장은 덮여 있다</p>`;
  r.hidden = false;
  $('#rvOk').onclick = () => { r.hidden = true; };
}

/* ── 판 끝 ── */

const nuggets = vs => vs.map(v => `<i class="nug n${v}"><img src="${art('nug' + v)}" alt=""><b>${v}</b></i>`).join('');
let ovlT = 0;
function renderRoundEnd() {
  const o = $('#ovl');
  if (S.step !== 'roundEnd' || !S.result) { o.hidden = true; o.dataset.k = ''; clearTimeout(ovlT); ovlT = 0; return; }
  const key = `${S.gameNo}-${S.round}`;
  if (o.dataset.k === key) return;
  o.dataset.k = key;
  $('#reveal').hidden = true; sel = null;
  const R = S.result, dw = R.who === 'dig';
  const show1 = () => {
    if (!S || S.step !== 'roundEnd') return;
    const rows = S.players.slice().sort((a, b) => (a.role === b.role ? 0 : (a.role === 'dig') === dw ? -1 : 1));
    o.className = 'overlay ' + (dw ? 'w-dig' : R.noSab ? 'w-none' : 'w-sab');
    o.innerHTML = `<div class="ov-scene"></div><div class="ov-in"><p class="ov-k">${S.round}판</p>
      <h3>${dw ? '난쟁이 승리' : R.noSab ? '사보타주는 없었다' : '사보타주 승리'}</h3>
      <p class="ov-sub">${dw ? `<b>${esc(subj(R.finder))}</b> 금에 닿았다` : R.noSab ? '덮어 둔 한 장이 사보타주였다. 금은 아무도 못 받는다' : '금까지 굴이 닿지 않았다'}</p>
      <ul class="ov-list${rows.length > 7 ? ' many' : ''}">${rows.map((p, i) => `<li class="${p.role}${p.id === me ? ' mine' : ''}" style="--i:${i}"><span class="ovw"><span class="ovc"><i class="cback"></i>${roleCard(p.role, seatNo(p.id))}</span>${av(p.face)}</span><b class="nm">${esc(nameOf(p.id))}</b><span class="nugs">${R.paid && R.paid[p.id] ? nuggets(R.paid[p.id]) : '<i class="nug back"><i class="cback"></i></i>'.repeat((R.cards && R.cards[p.id]) || 0)}${R.cards && R.cards[p.id] ? '' : '<em>—</em>'}</span></li>`).join('')}</ul>
      ${dw ? '<p class="ov-note">금은 세 판이 끝날 때까지 비밀 — 내 것만 보인다</p>' : ''}<p class="ov-foot">덮어 둔 한 장 — <b class="${R.spare}">${ROLE[R.spare]}</b> · ${S.round >= S.rounds ? '곧 금을 셈해요' : `곧 ${S.round + 1}판`}</p><button class="btn sm" id="ovX">굴 보기</button></div>`;
    o.hidden = false;
    $('#ovX').onclick = () => { o.hidden = true; };
    rows.forEach((p, i) => { if (R.cards && R.cards[p.id]) setTimeout(() => sfx.coin(0), 900 + i * 130); });
  };
  clearTimeout(ovlT);
  ovlT = setTimeout(show1, dw && lastN ? 2600 : 900);   // 금이 나오는 장면을 먼저 보여 준다
}

/* ── 끝 ── */

function renderOver() {
  const R = S.result || {}, win = R.winners || [];
  $('#oTitle').textContent = !win.length ? '아무도 금을 못 캤다' : win.length > 1 ? `${win.map(nameOf).join(' · ')} 공동 우승` : win[0] === me ? '내가 가장 많이 캤다' : `${subj(win[0])} 가장 많이 캤다`;
  const max = Math.max(1, ...(R.tally || []).map(t => t.gold));
  $('#oFinal').innerHTML = (R.tally || []).map((t, i, all) => {
    const p = playerOf(t.id);
    if (!p) return '';
    const no = all.findIndex(x => x.gold === t.gold) + 1;
    return `<li class="${win.includes(t.id) ? 'win' : ''}${t.id === me ? ' mine' : ''}" style="--i:${i}"><span class="no">${no}</span>${av(p.face)}<span class="fn"><b>${esc(nameOf(t.id))}</b><i class="fbar"><i style="width:${t.gold / max * 100}%"></i></i></span><span class="res"><img src="${art('pouch')}" alt="">${t.gold}</span></li>`;
  }).join('');
  const host = S.hostId === me;
  $('#bAgain').hidden = !host; $('#oWait').hidden = host;
}

/* ─────────────────────────── 먼지와 불티 ─────────────────────────── */

const dust = (() => {
  const cv = $('#dust'), g = cv.getContext('2d');
  let W = 0, H = 0, ps = [], amb = [];
  const fit = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; amb = Array.from({ length: REDUCED ? 0 : Math.min(38, W / 34 | 0) }, () => ({ x: Math.random() * W, y: Math.random() * H, v: .12 + Math.random() * .4, s: .6 + Math.random() * 1.5, p: Math.random() * 6.3 })); };
  fit(); addEventListener('resize', fit);
  let t = 0;
  (function loop() {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    g.clearRect(0, 0, W, H); t += .016;
    for (const a of amb) {
      a.y -= a.v; a.x += Math.sin(t + a.p) * .25;
      if (a.y < -4) { a.y = H + 4; a.x = Math.random() * W; }
      g.fillStyle = `rgba(255,190,96,${.16 + .3 * Math.abs(Math.sin(t * 1.3 + a.p))})`;
      g.fillRect(a.x, a.y, a.s, a.s);
    }
    for (const p of ps) {
      p.l -= .02; p.x += p.vx; p.y += p.vy; p.vy += p.gold ? .16 : .09; p.vx *= .97; p.r += p.w;
      g.save(); g.globalAlpha = Math.max(0, Math.min(1, p.l * 1.6)); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c;
      g.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * .8); g.restore();
    }
    ps = ps.filter(p => p.l > 0);
  })();
  return {
    burst(r, n, gold) {
      if (REDUCED || !r) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, v = (gold ? 2 : 1) + Math.random() * (gold ? 6 : 3.4);
        ps.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (gold ? 3 : 1), l: .7 + Math.random() * .6, s: 1.5 + Math.random() * (gold ? 6 : 4), r: a, w: (Math.random() - .5) * .3, gold,
          c: gold ? ['#ffe9a0', '#f2b63e', '#c98520', '#fff6d2'][i & 3] : ['#7a6450', '#5a4838', '#8f7658', '#3f3228'][i & 3] });
      }
    },
  };
})();

/* ─────────────────────────── 단추 ─────────────────────────── */

const myName = () => { const n = $('#gName').value.trim(); if (n) ls.set('name', n); return n; };
$('#bBegin').onclick = () => { ac(); show('setup'); };
$('#bBack').onclick = () => show('title');
$('#bCreate').onclick = () => { ac(); connect(() => send({ t: 'create', name: myName(), priv: $('#gPriv').checked, spec: $('#gSpec').checked })); };
const doJoin = () => {
  const code = $('#gCode').value.trim().toUpperCase();
  if (code.length < 4) return toast('네 글자 코드를 넣어 주세요');
  ac(); connect(() => send({ t: 'join', code, name: myName() }));
};
$('#bJoin').onclick = doJoin;
$('#gCode').onkeydown = e => { if (e.key === 'Enter') doJoin(); };
$('#gName').onkeydown = e => { if (e.key === 'Enter') $('#bCreate').click(); };
$('#roomList').addEventListener('click', e => { const b = e.target.closest('.room-row'); if (b && !b.disabled && b.dataset.code) { $('#gCode').value = b.dataset.code; doJoin(); } });
$('#bCopy').onclick = async () => {
  const url = `${location.origin}${location.pathname}?r=${S.code}`;
  try { await navigator.clipboard.writeText(url); toast('초대 링크를 복사했어요'); } catch (_) { toast(url); }
};
$('#lPlayers').addEventListener('click', e => { const k = e.target.closest('[data-kick]'); if (k) send({ t: 'kick', id: Number(k.dataset.kick) }); });
$('#faceRow').addEventListener('click', e => { const b = e.target.closest('[data-face]'); if (b && !b.disabled) { send({ t: 'face', face: b.dataset.face }); } });
$$('#segTime button').forEach(b => { b.onclick = () => send({ t: 'cfg', turnLimit: Number(b.dataset.ms) }); });
$('#tGold').onclick = () => send({ t: 'cfg', optGold: !S.cfg.optGold });
$('#tPriv').onclick = () => send({ t: 'cfg', priv: !S.cfg.priv });
$('#tSpec').onclick = () => send({ t: 'cfg', spec: !S.cfg.spec });
$('#bBot').onclick = () => { send({ t: 'addBot' }); };
$('#bStart').onclick = () => { ac(); send({ t: 'start' }); };
$('#bAgain').onclick = () => send({ t: 'again' });

const leave = () => {
  const code = store.getItem(K.code), token = store.getItem(K.token);
  dropSeat(); specCtx = null; specId = null; specRejoin = false; resting = false; wokeUp = false;
  $('#toast').classList.remove('on');
  if (ws && ws.readyState === 1) send({ t: 'leave' });
  else if (code && token) { leaving = true; connect(() => { send({ t: 'resume', code, token }); send({ t: 'leave' }); }); }
  history.replaceState(null, '', location.pathname);
  S = null; show('title');
};
$('#bLeave1').onclick = $('#bLeave3').onclick = leave;
$('#bLeave2').onclick = () => { if (isSpec() || confirm('정말 나갈까요? 내 자리는 봇이 이어받아요.')) leave(); };

const help = on => $('#help').classList.toggle('hidden', !on);
$$('[data-help]').forEach(b => { b.onclick = () => help(true); });
$('#bHelpX').onclick = () => help(false);
$('#help').onclick = e => { if (e.target.id === 'help') help(false); };
$$('#helpTabs button').forEach(b => { b.onclick = () => { $$('#helpTabs button').forEach(x => x.classList.toggle('on', x === b)); $$('.tabpage').forEach(p => p.classList.toggle('on', p.dataset.page === b.dataset.tab)); }; });
$('#bLog').onclick = () => { $('#logBox').hidden = !$('#logBox').hidden; };
$('#logX').onclick = () => { $('#logBox').hidden = true; };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { help(false); $('#logBox').hidden = true; $('#reveal').hidden = true; if (!$('#chat').hidden) chatOpen(false); if (sel && screen === 'game') { sel = null; renderPick(); } }
  if (e.target.tagName === 'INPUT') return;
  if ((e.key === 'r' || e.key === 'R' || e.key === 'ㄱ') && !$('#bFlip').hidden && screen === 'game' && !e.metaKey && !e.ctrlKey) $('#bFlip').click();
});

/* ─────────────────────────── 시작 ─────────────────────────── */

$('#gName').value = ls.get('name') || '';
const invited = new URLSearchParams(location.search).get('r');
if (invited) $('#gCode').value = invited.toUpperCase().slice(0, 4);
if (hasSeat()) connect(sendResume); else show(invited ? 'setup' : 'title');
})();
