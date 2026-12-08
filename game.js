'use strict';
/**
 * 사보타주 — 권위 서버.
 *
 * 방 · 역할 · 손패 · 판 · 행동 카드 · 봇 · 채팅 · 재접속 · 관전을 모두 여기서 쥔다.
 * Node(server.js)와 Cloudflare(worker.js)가 이 파일 하나를 똑같이 쓴다.
 * 손패와 역할은 그 사람에게만 내려간다. 덮인 목표 카드의 속은 아무에게도 안 보낸다.
 */
const R = require('./public/rules.js');

const MAX_PLAYERS = R.MAX_PLAYERS;      // 10
const MIN_PLAYERS = R.MIN_PLAYERS;      // 3
const MAX_SPECS = 10;
const ROUNDS = 3;
const TURN_LIMITS = [20000, 40000, 90000, 0];   // 0 = 무제한
const FAST = typeof process !== 'undefined' && !!process.env && process.env.SABOTEUR_FAST === '1';
const ROUND_END_MS = Number(process.env && process.env.SABOTEUR_ROUND_MS) || (FAST ? 30 : 9000);
const DC_GRACE = FAST ? 200 : 8000;
const LOBBY_GRACE = FAST ? 300 : 20_000;
const EMPTY_MS = FAST ? 10 : 900;               // 손패가 없어 그냥 넘기는 데 걸리는 시간
const LOG_MAX = 50;

const BOT_NAMES = ['삽자루', '등불이', '수레바퀴', '곡괭아', '턱수염', '돌가루', '갱도쥐', '막장이', '쇠뿔'];
const BOT_THINK = FAST ? [1, 3] : [1100, 2400];
const FACES = ['red', 'blue', 'green', 'yellow', 'purple', 'brown', 'teal', 'pink', 'gray', 'orange'];

/* ─────────────────────────── 유틸 ─────────────────────────── */

const pick = a => a[Math.floor(Math.random() * a.length)];
const rnd = (min, max) => min + Math.random() * (max - min);
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const token = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

/* ─────────────────────────── 방 ─────────────────────────── */

const rooms = new Map();

function makeCode() {
  const AB = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 200; i++) {
    const c = Array.from({ length: 4 }, () => pick(AB.split(''))).join('');
    if (!rooms.has(c)) return c;
  }
  return 'R' + Date.now().toString(36).slice(-3).toUpperCase();
}

function createRoom({ priv = false, spec = true } = {}) {
  const room = {
    code: makeCode(),
    madeAt: Date.now(),
    lastActive: Date.now(),
    cfg: { priv, spec, turnLimit: TURN_LIMITS[1], optGold: false },
    phase: 'lobby',
    step: null,
    hostId: null,
    players: [],
    specs: [],
    nextId: 1,
    nextSpec: 1,
    gameNo: 0,
    round: 0,
    order: [],
    cells: null,
    treasure: -1,
    spare: null,
    deck: [],
    tossed: 0,
    nuggets: [],
    turn: null,
    turnEndsAt: 0,
    lastCardBy: null,      // 마지막으로 길을 놓은 사람 — 금에 닿은 사람이 된다
    lastPlayBy: null,      // 마지막으로 카드를 낸 사람 — 다음 판은 그 왼쪽부터
    claims: [],            // 지도를 본 사람이 한 말
    startAt: null,
    log: [],
    logN: 0,
    result: null,
    roundEndsAt: 0,
    timers: { turn: null, bot: null, dc: null, step: null, host: null, empty: null },
  };
  rooms.set(room.code, room);
  return room;
}

const playerOf = (room, id) => room.players.find(p => p.id === id) || null;

function freeFace(room) {
  const used = new Set(room.players.map(p => p.face));
  return FACES.find(f => !used.has(f)) || 'gray';
}

function addPlayer(room, { name, bot }) {
  const p = {
    id: room.nextId++,
    name: clean(name, 12) || `난쟁이 ${room.players.length + 1}`,
    bot: !!bot,
    ws: null,
    token: bot ? null : token(),
    connected: !!bot,
    face: 'gray',
    role: null,
    hand: [],
    broken: [],
    nuggets: [],
    knows: {},
    said: {},
    bold: 0.5,
    suspect: 0,
    stood: false,
    lastChat: 0,
    lastReact: 0,
    leaveT: null,
  };
  room.players.push(p);
  if (!room.hostId) room.hostId = p.id;
  return p;
}

function pickHost(room) {
  const h = room.players.find(p => !p.bot && p.connected) || room.players.find(p => !p.bot) || room.players[0];
  room.hostId = h ? h.id : null;
}

/** 대기실에서 자리를 뺀다. 판 중에는 빼지 않고 봇이 이어받는다 */
function removePlayer(room, id) {
  const p = playerOf(room, id);
  if (!p) return;
  clearTimeout(p.leaveT);
  if (room.phase === 'lobby') {
    room.players = room.players.filter(x => x.id !== id);
  } else {
    p.stood = true;
    p.bot = true;
    p.ws = null;
    p.connected = true;
    p.name = p.name + ' (봇)';
  }
  if (room.hostId === id) pickHost(room);
  listChanged();
  seatSpecs(room);
}

/* ─────────────────────────── 관전자 ─────────────────────────── */

const specOf = (room, ws) => room.specs.find(s => s.ws === ws) || null;

function addSpec(room, ws, name) {
  const sp = { id: 'S' + room.nextSpec++, name: clean(name, 12) || `구경꾼 ${room.specs.length + 1}`, ws, lastChat: 0 };
  room.specs.push(sp);
  ws.roomCode = room.code;
  ws.specId = sp.id;
  send(ws, { t: 'welcome', role: 'spec', you: null, specId: sp.id, code: room.code });
  pushState(room);
  listChanged();
  return sp;
}

function removeSpec(room, ws) {
  const before = room.specs.length;
  room.specs = room.specs.filter(s => s.ws !== ws);
  return room.specs.length !== before;
}

/** 대기실에 자리가 나면 구경꾼을 앉힌다 */
function seatSpecs(room) {
  if (room.phase !== 'lobby') return;
  while (room.specs.length && room.players.length < MAX_PLAYERS) {
    const sp = room.specs.shift();
    const p = addPlayer(room, { name: sp.name });
    p.face = freeFace(room);
    if (sp.ws) { sp.ws.specId = null; attach(room, p, sp.ws, { seated: true }); }
  }
}

function dropRoom(room) {
  clearAll(room);
  clearTimeout(room.timers.host);
  for (const p of room.players) clearTimeout(p.leaveT);
  for (const sp of room.specs) if (sp.ws) send(sp.ws, { t: 'err', msg: '방이 닫혔어요.', fatal: true });
  rooms.delete(room.code);
  listChanged();
}

/* ─────────────────────────── 타이머 ─────────────────────────── */

function clearTurn(room) {
  clearTimeout(room.timers.turn); room.timers.turn = null;
  clearTimeout(room.timers.bot); room.timers.bot = null;
  clearTimeout(room.timers.dc); room.timers.dc = null;
  clearTimeout(room.timers.empty); room.timers.empty = null;
}
function clearAll(room) {
  clearTurn(room);
  clearTimeout(room.timers.step); room.timers.step = null;
}

/* ─────────────────────────── 판 ─────────────────────────── */

const seatIdx = (room, id) => room.order.indexOf(id);
const nextSeat = (room, id) => room.order[(seatIdx(room, id) + 1 + room.order.length) % room.order.length];
const actorOf = room => (room.phase === 'playing' && room.step === 'play' ? playerOf(room, room.turn) : null);

function pushLog(room, e) {
  room.log.push(Object.assign({ n: ++room.logN }, e));
  if (room.log.length > LOG_MAX) room.log.splice(0, room.log.length - LOG_MAX);
}

function startGame(room) {
  clearAll(room);
  room.phase = 'playing';
  room.gameNo++;
  room.round = 0;
  room.order = room.players.map(p => p.id);
  room.nuggets = R.shuffle(R.makeNuggets());
  for (const p of room.players) p.nuggets = [];
  room.startAt = pick(room.order);
  room.log = [];
  listChanged();
  startRound(room);
}

function startRound(room) {
  clearAll(room);
  room.round++;
  room.step = 'play';
  room.result = null;
  room.tossed = 0;
  room.lastCardBy = null;
  room.lastPlayBy = null;
  room.claims = [];

  // 역할 — 인원보다 한 장 많게 섞어 한 장씩. 남은 한 장은 판이 끝날 때까지 덮어 둔다
  const roles = R.shuffle(R.makeRoles(room.players.length));
  room.players.forEach((p, i) => {
    p.role = roles[i];
    p.hand = [];
    p.broken = [];
    p.knows = {};
    p.said = {};
    p.bold = (R.SETUP[room.players.length].sab === 1 ? 0.75 : 0.15) + Math.random() * (R.SETUP[room.players.length].sab === 1 ? 0.25 : 0.75);
    p.suspect = 0;
  });
  room.spare = roles[room.players.length];

  room.treasure = Math.floor(Math.random() * 3);
  room.cells = R.makeBoard(room.treasure);

  room.deck = R.shuffle(R.makeDeck());
  const hs = R.handSize(room.players.length);
  for (let i = 0; i < hs; i++) for (const p of room.players) p.hand.push(room.deck.pop());

  room.turn = room.startAt && seatIdx(room, room.startAt) >= 0 ? room.startAt : room.order[0];
  pushLog(room, { k: 'round', round: room.round });
  nudge(room);
}

/** 할 사람이 바뀔 때마다 — 제한 시간, 봇, 끊긴 사람 대신 두기를 다시 건다 */
function nudge(room) {
  clearTurn(room);
  const p = actorOf(room);
  if (!p) { pushState(room); return; }

  // 손패가 없으면 버릴 것도 없이 그냥 넘긴다 (규칙서)
  if (!p.hand.length) {
    if (checkRoundEnd(room)) return;              // 모두 빈손이면 여기서 끝난다 — 끝없이 돌지 않게
    room.turnEndsAt = 0;
    pushState(room);
    room.timers.empty = setTimeout(() => {
      if (actorOf(room) !== p || p.hand.length) return;
      pushLog(room, { k: 'skip', by: p.id });
      advance(room);
    }, EMPTY_MS);
    return;
  }

  const lim = room.devPause ? 0 : room.cfg.turnLimit;
  room.turnEndsAt = lim ? Date.now() + lim : 0;
  pushState(room);
  if (room.devPause) return;                     // 개발자 테스트 — 봇·시간 제한 멈춤

  if (p.bot) {
    room.timers.bot = setTimeout(() => { if (actorOf(room) === p) autoAct(room, p); }, rnd(BOT_THINK[0], BOT_THINK[1]));
  } else {
    if (lim) room.timers.turn = setTimeout(() => { if (actorOf(room) === p) autoAct(room, p, 'time'); }, lim + 400);
    if (!p.connected) room.timers.dc = setTimeout(() => { if (actorOf(room) === p && !p.connected) autoAct(room, p, 'gone'); }, DC_GRACE);
  }
}

/** 카드를 낸 뒤 — 한 장 뽑고 다음 사람에게 */
function finishTurn(room, p) {
  if (room.deck.length) p.hand.push(room.deck.pop());
  if (checkRoundEnd(room)) return;
  advance(room);
}

function advance(room) {
  room.turn = nextSeat(room, room.turn);
  nudge(room);
}

/** 보물에 닿았나 · 모두 손패가 비었나 */
function checkRoundEnd(room) {
  let gold = false;
  for (const g of R.openGoals(room.cells)) {
    const cell = R.cellAt(room.cells, R.GOALS[g].x, R.GOALS[g].y);
    pushLog(room, { k: 'goal', goal: g, treasure: !!cell.treasure, by: room.lastCardBy });
    // 한 말이 사실로 드러나면 의심이 풀리고, 거짓이면 크게 의심받는다
    for (const c of room.claims) if (c.goal === g) { const p = playerOf(room, c.by); if (p) bump(room, p, c.v === !!cell.treasure ? -1.5 : 4); }
    if (cell.treasure) gold = true;
  }
  if (gold) { endRound(room, 'dig'); return true; }
  if (!room.deck.length && room.players.every(p => !p.hand.length)) { endRound(room, 'sab'); return true; }
  return false;
}

/** 금 카드를 뽑는다. 더미가 모자라면 새로 섞어 보탠다 (규칙서엔 없는 대목) */
function drawNuggets(room, n) {
  if (room.nuggets.length < n) room.nuggets = room.nuggets.concat(R.shuffle(R.makeNuggets()));
  return room.nuggets.splice(0, n);
}

function endRound(room, who) {
  clearAll(room);
  room.step = 'roundEnd';

  const diggers = room.players.filter(p => p.role === 'dig');
  const sabs = room.players.filter(p => p.role === 'sab');
  const paid = {};

  if (who === 'dig') {
    // 금 받을 난쟁이 수만큼 뽑는다. 금에 닿은 사람부터 반시계로 한 장씩 고른다
    let take = diggers.map(p => p.id);
    if (room.cfg.optGold) take = diggers.filter(p => !p.broken.length).map(p => p.id);
    const pile = drawNuggets(room, take.length);
    const finder = room.lastCardBy;
    const got = R.dealDiggerGold(room.order, finder, take, pile);
    for (const id of Object.keys(got)) {
      const p = playerOf(room, Number(id));
      if (!p) continue;
      p.nuggets = p.nuggets.concat(got[id]);
      paid[p.id] = got[id].map(c => c.v);
    }
    // 아무도 못 받으면 뽑은 금은 더미로 되돌린다
    const handed = Object.values(got).reduce((a, g) => a + g.length, 0);
    if (handed < pile.length) room.nuggets = room.nuggets.concat(pile.slice(handed));
  } else if (sabs.length) {
    const worth = R.SAB_PAY[sabs.length] || 0;
    const left = room.nuggets.reduce((a, c) => a + c.v, 0);
    if (left < worth * sabs.length) room.nuggets = room.nuggets.concat(R.shuffle(R.makeNuggets()));
    for (const p of sabs) {
      let got = R.takeWorth(room.nuggets, worth);
      if (!got.length) { room.nuggets = room.nuggets.concat(R.shuffle(R.makeNuggets())); got = R.takeWorth(room.nuggets, worth); }
      p.nuggets = p.nuggets.concat(got);
      paid[p.id] = got.map(c => c.v);
    }
  }

  room.result = {
    who,
    round: room.round,
    treasure: room.treasure,
    spare: room.spare,
    finder: who === 'dig' ? room.lastCardBy : null,
    roles: room.players.map(p => ({ id: p.id, role: p.role })),
    paid,
    noSab: who === 'sab' && !sabs.length,
  };
  pushLog(room, { k: 'end', round: room.round, who, noSab: room.result.noSab });

  // 다음 판은 마지막 카드를 낸 사람의 왼쪽(다음 자리)부터
  room.startAt = nextSeat(room, room.lastPlayBy || room.turn);

  const last = room.round >= ROUNDS;
  room.roundEndsAt = Date.now() + ROUND_END_MS;
  pushState(room);
  room.timers.step = setTimeout(() => {
    room.timers.step = null;
    if (rooms.get(room.code) !== room) return;
    if (last) finishGame(room);
    else startRound(room);
  }, ROUND_END_MS);
}

function finishGame(room) {
  clearAll(room);
  room.phase = 'over';
  room.step = 'gameEnd';
  const tally = room.players.map(p => ({ id: p.id, gold: p.nuggets.reduce((a, c) => a + c.v, 0) }));
  const top = Math.max(...tally.map(t => t.gold));
  room.result = Object.assign({}, room.result, {
    tally: tally.sort((a, b) => b.gold - a.gold),
    winners: tally.filter(t => t.gold === top && top > 0).map(t => t.id),
  });
  pushState(room);
  listChanged();
}

/* ─────────────────────────── 의심 점수 (봇이 쓴다) ─────────────────────────── */

/** 눈에 보이는 수만으로 매긴다 — 숨긴 정보는 쓰지 않는다 */
function bump(room, p, d) {
  void room;
  p.suspect = Math.max(-4, Math.min(8, p.suspect + d));
}

/* ─────────────────────────── 수 ─────────────────────────── */

function playPath(room, p, cardId, x, y, flip) {
  if (p.broken.length) return send(p.ws, { t: 'err', msg: '도구가 부서져 길을 놓을 수 없어요.' });
  const i = p.hand.findIndex(c => c.id === cardId);
  if (i < 0) return;
  const card = p.hand[i];
  if (card.t !== 'path') return;
  if (!R.canPlace(room.cells, card, x, y, flip)) return send(p.ws, { t: 'err', msg: '그 자리엔 길이 맞지 않아요.' });

  const aim = [0, 1, 2];
  const before = R.survey(room.cells, aim);
  p.hand.splice(i, 1);
  room.cells.set(R.key(x, y), { kind: 'path', shape: card.shape, dead: card.dead, flip: !!flip, open: true });
  room.lastCardBy = room.lastPlayBy = p.id;
  const st = R.survey(room.cells, aim);

  const step = before.head - st.head;
  bump(room, p, card.dead ? 2 : step > 0 ? -0.8 : step < 0 ? 1.5 : 0.2);
  pushLog(room, { k: 'path', by: p.id, x, y, shape: card.shape, dead: card.dead, flip: !!flip });
  finishTurn(room, p);
}

function playAction(room, p, msg) {
  const i = p.hand.findIndex(c => c.id === msg.card);
  if (i < 0) return;
  const card = p.hand[i];
  if (card.t === 'path') return;

  if (card.t === 'break') {
    const tool = card.tools[0];
    const target = playerOf(room, msg.target);
    if (!target || target.id === p.id) return send(p.ws, { t: 'err', msg: '남의 도구만 부술 수 있어요.' });
    if (target.broken.includes(tool)) return send(p.ws, { t: 'err', msg: '이미 부서져 있어요.' });
    if (target.broken.length >= 3) return;
    p.hand.splice(i, 1);
    target.broken.push(tool);
    bump(room, p, target.suspect >= 2 ? -0.4 : 1.2);
    pushLog(room, { k: 'break', by: p.id, target: target.id, tool });
  } else if (card.t === 'fix') {
    const target = playerOf(room, msg.target);
    const tool = card.tools.includes(msg.tool) ? msg.tool : card.tools.find(t => target && target.broken.includes(t));
    if (!target || !tool || !target.broken.includes(tool)) return send(p.ws, { t: 'err', msg: '고칠 도구가 없어요.' });
    p.hand.splice(i, 1);
    target.broken = target.broken.filter(t => t !== tool);
    bump(room, p, target.id === p.id ? 0 : target.suspect >= 2 ? 0.8 : -1);
    pushLog(room, { k: 'fix', by: p.id, target: target.id, tool });
  } else if (card.t === 'map') {
    const g = msg.goal | 0;
    const cell = g >= 0 && g < 3 ? R.cellAt(room.cells, R.GOALS[g].x, R.GOALS[g].y) : null;
    if (!cell || cell.open) return send(p.ws, { t: 'err', msg: '이미 뒤집힌 목표예요.' });
    p.hand.splice(i, 1);
    p.knows[g] = !!cell.treasure;
    send(p.ws, { t: 'peek', goal: g });           // 무엇인지는 knows 에 있다 — 눌러야 보인다
    pushLog(room, { k: 'map', by: p.id, goal: g });
    if (p.bot) { const v = R.botClaim(p, g, !!cell.treasure); if (v != null) say(room, p, g, v); }
  } else if (card.t === 'rock') {
    const cell = R.cellAt(room.cells, msg.x | 0, msg.y | 0);
    if (!cell || cell.kind !== 'path') return send(p.ws, { t: 'err', msg: '시작·목표 카드는 뺄 수 없어요.' });
    const live = R.reach(room.cells).has(R.key(msg.x | 0, msg.y | 0));
    p.hand.splice(i, 1);
    room.cells.delete(R.key(msg.x | 0, msg.y | 0));
    bump(room, p, live && !cell.dead ? 2 : (cell.dead ? -1 : 0.3));
    pushLog(room, { k: 'rock', by: p.id, x: msg.x | 0, y: msg.y | 0, dead: !!cell.dead });
  } else return;

  room.lastPlayBy = p.id;
  finishTurn(room, p);
}

/** 지도로 본 것을 말한다. 한 목표에 한 번, 거짓말도 된다 */
function say(room, p, goal, v) {
  if (room.step !== 'play' || p.knows[goal] == null || p.said[goal]) return false;
  p.said[goal] = true;
  room.claims.push({ by: p.id, goal, v: !!v });
  pushLog(room, { k: 'claim', by: p.id, goal, v: !!v });
  return true;
}

function toss(room, p, cardId) {
  const i = p.hand.findIndex(c => c.id === cardId);
  if (i < 0) return;
  p.hand.splice(i, 1);
  room.tossed++;
  pushLog(room, { k: 'toss', by: p.id });
  finishTurn(room, p);
}

/* ─────────────────────────── 봇 · 대신 두기 ─────────────────────────── */

function autoAct(room, p, why) {
  if (!p.hand.length) { pushLog(room, { k: 'skip', by: p.id }); return advance(room); }
  // 내가 지도로 본 것과 다른 말을 한 사람은 나만 아는 거짓말쟁이다
  const lied = id => room.claims.reduce((a, c) => a + (c.by === id && p.knows[c.goal] != null ? (p.knows[c.goal] === c.v ? -1 : 4) : 0), 0);
  const view = room.players.map(x => ({ id: x.id, broken: x.broken.slice(), suspect: x.suspect + lied(x.id) }));
  const me = { id: p.id, role: p.role, hand: p.hand, broken: p.broken.slice(), knows: p.knows, bold: p.bold };
  let m = null;
  try { m = R.botMove(room.cells, me, view, null, { claims: room.claims, order: room.order, deck: room.deck.length }); } catch (e) { console.error('botMove', e); }
  if (!m) return toss(room, p, p.hand[0].id);
  if (why) pushLog(room, { k: 'auto', by: p.id, why });
  switch (m.k) {
    case 'path': return playPath(room, p, m.card.id, m.x, m.y, m.flip);
    case 'break': return playAction(room, p, { card: m.card.id, target: m.target });
    case 'fix': return playAction(room, p, { card: m.card.id, target: m.target, tool: m.tool });
    case 'map': return playAction(room, p, { card: m.card.id, goal: m.goal });
    case 'rock': return playAction(room, p, { card: m.card.id, x: m.x, y: m.y });
    default: return toss(room, p, m.card.id);
  }
}

/* ─────────────────────────── 개발자 테스트 (로컬 server.js 에서만) ─────────────────────────── */
// public/dev.html 이 보내는 { t:'dev', op } 를 받아 방 상태를 바로 바꾼다 (사용자 요청 2026-12-08 "맵이랑 여러 가지 개발자 모드에서 테스트").
// Cloudflare(worker.js)에서는 setDev 를 부르지 않으니 그냥 무시된다.
let DEV = false;
function setDev(v) { DEV = !!v; }
let devN = 0;

/** 'cross' 'dead:v' 'break:pick' 'fix:pick,lamp' 'map' 'rock' → 카드 */
function devCard(spec) {
  const [a, b] = String(spec).split(':');
  const id = 'd' + devN++;
  if (R.SHAPES[a]) return { id, t: 'path', shape: a, dead: false };
  if (a === 'dead' && R.SHAPES[b]) return { id, t: 'path', shape: b, dead: true };
  if (a === 'break' && R.TOOLS.includes(b)) return { id, t: 'break', tools: [b] };
  if (a === 'fix') { const tl = String(b || '').split(',').filter(t => R.TOOLS.includes(t)); if (tl.length) return { id, t: 'fix', tools: tl }; }
  if (a === 'map' || a === 'rock') return { id, t: a, tools: [] };
  return null;
}

/** 시작점에서 아무 길이나 n 장 이어 붙인다 — 목표 바로 앞 칸까지만. toward 면 목표 쪽으로 곧게, 막힌 길 없이 */
function devGrow(room, n, toward) {
  const deck = R.makeDeck().filter(c => c.t === 'path' && (!toward || !c.dead));
  const edge = R.GOALS[0].x - 1;                                   // 이 열은 비워 둔다
  const score = o => o.x * 3 - Math.abs(o.y - R.START.y) + Math.random();
  for (let k = 0, tries = 0; k < n && tries < n * 40; tries++) {
    let best = null;
    for (let c = 0; c < (toward ? 12 : 1); c++) {
      const base = pick(deck);
      const card = Object.assign({}, base, { dead: base.dead || (!toward && Math.random() < 0.1) });
      for (const o of R.spots(room.cells, card)) {
        if (o.x >= edge) continue;
        const sc = toward ? score(o) : Math.random();
        if (!best || sc > best.sc) best = { o, card, sc };
      }
    }
    if (!best) continue;
    const { o, card } = best;
    room.cells.set(R.key(o.x, o.y), { kind: 'path', shape: card.shape, dead: card.dead, flip: !!o.flip, open: true });
    k++;
    if (toward && o.x === edge - 1 && o.y === R.START.y) break;    // 가운데 목표 두 칸 앞에 닿았다
  }
}

function devOp(room, me, m) {
  const who = m.id != null ? playerOf(room, m.id) : me;
  const playing = room.phase === 'playing' && room.cells;
  switch (m.op) {
    case 'pause':
      room.devPause = !!m.on;
      if (!room.devPause) nudge(room); else { clearTurn(room); room.turnEndsAt = 0; }
      break;
    case 'turn':
      if (!playing || !who) return;
      room.step = 'play'; room.turn = who.id; nudge(room); return;
    case 'hand': {
      if (!who) return;
      const cards = (m.cards || []).map(devCard).filter(Boolean);
      if (m.add) who.hand = who.hand.concat(cards); else who.hand = cards;
      break;
    }
    case 'role':
      if (!who || !['dig', 'sab'].includes(m.role)) return;
      who.role = m.role; break;
    case 'broken':
      if (!who) return;
      who.broken = (m.tools || []).filter(t => R.TOOLS.includes(t)); break;
    case 'board': {
      if (!playing) return;
      if (m.treasure != null) room.treasure = m.treasure | 0;
      room.cells = R.makeBoard(room.treasure);
      if (m.preset === 'near') devGrow(room, 14, true);
      if (m.preset === 'grow') devGrow(room, m.n | 0 || 10, false);
      if (m.preset === 'full') devGrow(room, 60, false);
      room.claims = [];
      break;
    }
    case 'grow':
      if (!playing) return;
      devGrow(room, m.n | 0 || 1, !!m.toward); break;
    case 'place': {
      if (!playing || !R.inBoard(m.x | 0, m.y | 0) || !R.SHAPES[m.shape]) return;
      const k = R.key(m.x | 0, m.y | 0), c = room.cells.get(k);
      if (c && c.kind !== 'path') return;
      room.cells.set(k, { kind: 'path', shape: m.shape, dead: !!m.dead, flip: !!m.flip, open: true });
      break;
    }
    case 'clear': {
      if (!playing) return;
      const c = room.cells.get(R.key(m.x | 0, m.y | 0));
      if (c && c.kind === 'path') room.cells.delete(R.key(m.x | 0, m.y | 0));
      break;
    }
    case 'reveal':
      if (!playing) return;
      for (const [, c] of room.cells) if (c.kind === 'goal' && (m.goal == null || c.goal === (m.goal | 0))) c.open = true;
      break;
    case 'knows':
      if (!who || !room.cells) return;
      for (const g of [0, 1, 2]) if (m.goal == null || g === (m.goal | 0)) who.knows[g] = g === room.treasure;
      break;
    case 'claim': {
      if (!playing || !who) return;
      const g = m.goal | 0, v = m.v === true;
      room.claims.push({ by: who.id, goal: g, v });
      who.said[g] = v;
      pushLog(room, { k: 'claim', by: who.id, goal: g, v });
      break;
    }
    case 'deck': {
      const n = Math.max(0, m.n | 0);
      while (room.deck.length < n) room.deck.push(...R.shuffle(R.makeDeck()).map(c => Object.assign(c, { id: c.id + '_' + devN++ })));
      room.deck.length = n;
      break;
    }
    case 'empty':
      if (!who) return;
      who.hand = []; room.deck = [];
      break;
    case 'round':
      if (!playing) return;
      room.round = Math.max(1, Math.min(ROUNDS, m.n | 0)); break;
    case 'end':
      if (!playing || room.step !== 'play') return;
      if (m.who === 'dig') { room.lastCardBy = room.lastCardBy || me.id; for (const [, c] of room.cells) if (c.kind === 'goal' && c.treasure) c.open = true; }
      endRound(room, m.who === 'dig' ? 'dig' : 'sab');
      if (room.devPause) clearTimeout(room.timers.step);
      return;
    case 'next':
      if (room.step !== 'roundEnd') return;
      clearTimeout(room.timers.step); room.timers.step = null;
      if (room.round >= ROUNDS) finishGame(room); else startRound(room);
      return;
    case 'finish':
      if (room.phase !== 'playing') return;
      for (const p of room.players) if (!p.nuggets.length) p.nuggets = drawNuggets(room, 1 + Math.floor(Math.random() * 3));
      finishGame(room);
      return;
    case 'log':
      pushLog(room, { k: 'auto', by: who ? who.id : me.id, why: 'time' }); break;
    default: return;
  }
  pushState(room);
}

/* ─────────────────────────── 통신 ─────────────────────────── */

function send(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (_) {}
  }
}

/** 판을 내려보낼 꼴로. 덮인 목표의 속은 넣지 않는다 */
function boardFor(room) {
  if (!room.cells) return [];
  const out = [];
  for (const [k, c] of room.cells) {
    const [x, y] = k.split(',').map(Number);
    const hide = R.covered(c);                          // 덮인 목표는 모양만 봐도 금인지 안다
    const e = { x, y, kind: c.kind, shape: hide ? null : c.shape, dead: !!c.dead, flip: !hide && !!c.flip };
    if (c.kind === 'goal') {
      e.goal = c.goal;
      e.open = !!c.open;
      if (c.open) e.treasure = !!c.treasure;       // 뒤집히기 전엔 보내지 않는다
    }
    out.push(e);
  }
  return out;
}

/** 금은 게임이 끝날 때까지 비밀이다 — 남의 몫은 장수만 보낸다 (사보타주 몫은 규칙에 정해져 있다) */
function resultFor(room, me) {
  const r = room.result;
  if (!r || room.phase === 'over') return r;
  const paid = {}, cards = {};
  for (const id of Object.keys(r.paid)) {
    cards[id] = r.paid[id].length;
    if (r.who === 'sab' || (me && me.id === Number(id))) paid[id] = r.paid[id];
  }
  return Object.assign({}, r, { paid, cards });
}

function stateFor(room, me) {
  const over = room.phase === 'over' || room.step === 'roundEnd';
  return {
    t: 'state',
    code: room.code,
    phase: room.phase,
    step: room.step,
    hostId: room.hostId,
    cfg: room.cfg,
    min: MIN_PLAYERS,
    max: MAX_PLAYERS,
    rounds: ROUNDS,
    round: room.round,
    gameNo: room.gameNo,
    turn: room.turn,
    turnEndsAt: room.turnEndsAt,
    roundEndsAt: room.step === 'roundEnd' ? room.roundEndsAt : 0,
    now: Date.now(),
    you: me ? me.id : null,
    role: me ? 'player' : 'spec',
    myRole: me ? me.role : null,
    hand: me ? me.hand.slice() : [],
    knows: me ? me.knows : {},
    myGold: me && room.phase === 'over' ? me.nuggets.map(c => c.v) : null,
    board: boardFor(room),
    deck: room.deck.length,
    tossed: room.tossed,
    specs: room.specs.map(s => s.name),
    order: room.order,
    log: room.log,
    result: resultFor(room, me),
    claims: room.claims,
    said: me ? me.said : {},
    players: room.players.map(p => ({
      id: p.id, name: p.name, bot: p.bot, connected: p.connected, face: p.face,
      hand: p.hand.length, broken: p.broken.slice(), stood: p.stood,
      gold: room.phase === 'over' ? p.nuggets.reduce((a, c) => a + c.v, 0) : null,
      role: over && room.result ? p.role : (me && me.id === p.id ? p.role : null),
    })),
  };
}

function pushState(room) {
  for (const p of room.players) if (!p.bot) send(p.ws, stateFor(room, p));
  if (room.specs.length) {
    const view = stateFor(room, null);
    for (const sp of room.specs) send(sp.ws, view);
  }
}
function broadcast(room, obj) {
  for (const p of room.players) if (!p.bot) send(p.ws, obj);
  for (const sp of room.specs) send(sp.ws, obj);
}
const ev = (room, obj) => broadcast(room, Object.assign({ t: 'ev' }, obj));

/* ─────────────────────────── 열린 방 목록 ─────────────────────────── */

const watchers = new Set();
let listT = null;

function listChanged() {
  if (listT || !watchers.size) return;
  listT = setTimeout(() => { listT = null; pushList(); }, 300);
}

function roomList() {
  const rs = [];
  for (const r of rooms.values()) {
    if (!r.players.some(p => !p.bot && p.connected)) continue;
    const state = r.phase !== 'lobby' ? 'playing' : r.players.length >= MAX_PLAYERS ? 'full' : 'wait';
    rs.push({ r, state });
  }
  const open = x => (x.state === 'wait' && !x.r.cfg.priv ? 0 : 1);
  rs.sort((a, b) => open(a) - open(b) || b.r.madeAt - a.r.madeAt);
  const list = rs.slice(0, 20).map(({ r, state }) => {
    const host = playerOf(r, r.hostId);
    const e = { host: host ? host.name : '', face: host ? host.face : 'gray', n: r.players.length, max: MAX_PLAYERS, state, spec: r.cfg.spec, watching: r.specs.length, round: r.round };
    if (r.cfg.priv) { e.priv = true; return e; }
    return Object.assign({ code: r.code }, e);
  });
  return { t: 'rooms', list };
}

function pushList() {
  if (!watchers.size) return;
  const text = JSON.stringify(roomList());
  for (const ws of watchers) {
    if (ws.readyState !== 1) { watchers.delete(ws); continue; }
    try { ws.send(text); } catch (_) { watchers.delete(ws); }
  }
}

/* ─────────────────────────── 메시지 처리 ─────────────────────────── */

function attach(room, p, ws, { seated = false } = {}) {
  clearTimeout(p.leaveT);
  watchers.delete(ws);
  p.ws = ws; p.connected = true; p.bot = false;
  const host = playerOf(room, room.hostId);
  if (!host || (!host.connected && host !== p)) room.hostId = p.id;
  ws.roomCode = room.code; ws.playerId = p.id; ws.specId = null;
  send(ws, Object.assign({ t: 'welcome', role: 'player', you: p.id, token: p.token, code: room.code }, seated ? { seated: true } : {}));
  if (actorOf(room) === p) { clearTimeout(room.timers.dc); room.timers.dc = null; }
  pushState(room);
  listChanged();
}

function detach(ws) {
  const room = rooms.get(ws.roomCode);
  if (room && ws.specId != null) {
    if (removeSpec(room, ws)) { pushState(room); listChanged(); }
  } else if (room) {
    const p = playerOf(room, ws.playerId);
    if (p && p.ws === ws) {
      if (room.phase === 'lobby') {
        removePlayer(room, p.id);
        if (!room.players.some(x => !x.bot)) dropRoom(room);
        else pushState(room);
      } else disconnect(ws);
    }
  }
  ws.roomCode = null; ws.playerId = null; ws.specId = null;
}

function chatText(room, who, msg, extra) {
  const text = clean(msg.text, 200);
  if (!text) return;
  const now = Date.now();
  if (now - (who.lastChat || 0) < 400) return;
  who.lastChat = now;
  broadcast(room, Object.assign({ t: 'chat', from: who.id, name: who.name, text }, extra || {}));
}

const REACTS = 6;

function handle(ws, msg) {
  if ((msg.t === 'create' || msg.t === 'join' || msg.t === 'resume') && ws.roomCode) detach(ws);
  switch (msg.t) {
    case 'rooms':
      if (!ws.roomCode) { watchers.add(ws); send(ws, roomList()); }
      return;
    case 'unwatch':
      watchers.delete(ws);
      return;
    case 'create': {
      const r = createRoom({ priv: msg.priv === true, spec: msg.spec !== false });
      const p = addPlayer(r, { name: clean(msg.name, 12) || '난쟁이 1' });
      p.face = freeFace(r);
      attach(r, p, ws);
      return;
    }
    case 'join': {
      const code = clean(msg.code, 8).toUpperCase();
      const r = rooms.get(code);
      if (!r) return send(ws, { t: 'err', msg: '그런 방이 없어요. 코드를 확인해 주세요.' });
      if (r.phase !== 'lobby' || r.players.length >= MAX_PLAYERS) {
        if (!r.cfg.spec) {
          return send(ws, { t: 'err', msg: (r.phase !== 'lobby' ? '이미 시작한 방이에요.' : '방이 가득 찼어요.') + ' 구경을 허용하지 않는 방이에요.' });
        }
        if (r.specs.length >= MAX_SPECS) return send(ws, { t: 'err', msg: '구경 자리가 가득 찼어요.' });
        addSpec(r, ws, clean(msg.name, 12));
        return;
      }
      const p = addPlayer(r, { name: clean(msg.name, 12) || `난쟁이 ${r.players.length + 1}` });
      p.face = freeFace(r);
      attach(r, p, ws);
      ev(r, { kind: 'joined', by: p.id });
      return;
    }
    case 'resume': {
      const r = rooms.get(clean(msg.code, 8).toUpperCase());
      if (!r) return send(ws, { t: 'err', msg: '방이 사라졌어요.', fatal: true });
      const p = r.players.find(x => x.token && x.token === msg.token && !x.bot);
      if (!p) return send(ws, { t: 'err', msg: '자리를 찾을 수 없어요.', fatal: true });
      if (p.ws && p.ws !== ws) { send(p.ws, { t: 'moved' }); try { p.ws.close(4001, 'moved'); } catch (_) {} }
      attach(r, p, ws);
      return;
    }
  }

  const room = rooms.get(ws.roomCode);
  if (!room) return;
  if (ws.specId != null) return handleSpec(room, ws, msg);
  const me = playerOf(room, ws.playerId);
  if (!me || me.ws !== ws) return;
  const isHost = room.hostId === me.id;
  room.lastActive = Date.now();

  switch (msg.t) {
    case 'cfg': {
      if (!isHost || room.phase === 'playing') return;
      const c = room.cfg;
      if (TURN_LIMITS.includes(msg.turnLimit)) c.turnLimit = msg.turnLimit;
      if (typeof msg.optGold === 'boolean') c.optGold = msg.optGold;
      if (typeof msg.priv === 'boolean' && msg.priv !== c.priv) { c.priv = msg.priv; listChanged(); }
      if (typeof msg.spec === 'boolean' && msg.spec !== c.spec) { c.spec = msg.spec; listChanged(); }
      pushState(room);
      break;
    }
    case 'face': {
      if (room.phase === 'playing' || !FACES.includes(msg.face)) return;
      if (room.players.some(p => p !== me && p.face === msg.face)) return;
      me.face = msg.face;
      pushState(room);
      break;
    }
    case 'name': {
      if (room.phase === 'playing') return;
      const n = clean(msg.name, 12);
      if (!n) return;
      me.name = n;
      pushState(room); listChanged();
      break;
    }
    case 'addBot': {
      if (!isHost || room.phase === 'playing') return;
      if (room.players.length >= MAX_PLAYERS) return send(ws, { t: 'err', msg: '자리가 없어요.' });
      const used = new Set(room.players.map(p => p.name));
      const b = addPlayer(room, { name: BOT_NAMES.find(n => !used.has(n)) || `봇 ${room.players.length + 1}`, bot: true });
      b.face = freeFace(room);
      pushState(room); listChanged();
      break;
    }
    case 'kick': {
      if (!isHost || room.phase === 'playing') return;
      const target = playerOf(room, msg.id);
      if (!target || target.id === room.hostId) return;
      if (target.ws) send(target.ws, { t: 'err', msg: '방장이 내보냈어요.', fatal: true });
      removePlayer(room, target.id);
      pushState(room);
      break;
    }
    case 'start': {
      if (!isHost || room.phase === 'playing') return;
      if (room.players.length < MIN_PLAYERS) {
        return send(ws, { t: 'err', msg: `${MIN_PLAYERS}명은 있어야 시작할 수 있어요. 봇을 불러 보세요.` });
      }
      startGame(room);
      break;
    }

    case 'path':
      if (actorOf(room) !== me) return;
      playPath(room, me, msg.card, msg.x | 0, msg.y | 0, !!msg.flip);
      break;
    case 'act':
      if (actorOf(room) !== me) return;
      playAction(room, me, msg);
      break;
    case 'toss':
      if (actorOf(room) !== me) return;
      toss(room, me, msg.card);
      break;
    case 'dev':
      if (DEV) devOp(room, me, msg);
      break;

    case 'say':
      if (say(room, me, msg.goal | 0, msg.v === true)) pushState(room);
      break;

    case 'chat': chatText(room, me, msg); break;
    case 'react': {
      const e = msg.e | 0;
      const now = Date.now();
      if (e < 0 || e >= REACTS || now - me.lastReact < 700) return;
      me.lastReact = now;
      broadcast(room, { t: 'react', from: me.id, e });
      break;
    }
    case 'again': {
      if (!isHost || room.phase !== 'over') return;
      clearAll(room);
      room.phase = 'lobby';
      room.step = null;
      room.cells = null;
      room.result = null;
      room.log = [];
      room.deck = [];
      room.players = room.players.filter(p => !p.stood);
      for (const p of room.players) { p.hand = []; p.broken = []; p.role = null; p.knows = {}; p.said = {}; p.nuggets = []; p.suspect = 0; }
      for (const p of room.players) if (!p.bot && !p.connected) armLeave(room, p);
      if (!playerOf(room, room.hostId)) pickHost(room);
      seatSpecs(room);
      pushState(room);
      listChanged();
      break;
    }
    case 'leave':
      removePlayer(room, me.id);
      ws.roomCode = null; ws.playerId = null;
      send(ws, { t: 'left' });
      if (!room.players.some(x => !x.bot)) { if (room.phase === 'lobby') dropRoom(room); }
      else pushState(room);
      break;
  }
}

function handleSpec(room, ws, msg) {
  const sp = specOf(room, ws);
  if (!sp) return;
  if (msg.t === 'chat') chatText(room, sp, msg, { spec: true });
  else if (msg.t === 'leave') {
    removeSpec(room, ws);
    ws.roomCode = null; ws.playerId = null; ws.specId = null;
    send(ws, { t: 'left' });
    pushState(room);
    listChanged();
  }
}

function armLeave(room, p) {
  clearTimeout(p.leaveT);
  p.leaveT = setTimeout(() => {
    if (p.connected || room.phase !== 'lobby' || rooms.get(room.code) !== room) return;
    removePlayer(room, p.id);
    if (!room.players.some(x => !x.bot)) dropRoom(room);
    else pushState(room);
  }, LOBBY_GRACE);
}

function disconnect(ws, { keepSeat = false } = {}) {
  watchers.delete(ws);
  const room = rooms.get(ws.roomCode);
  if (!room) return;
  if (ws.specId != null) {
    if (removeSpec(room, ws)) { pushState(room); listChanged(); }
    return;
  }
  const p = playerOf(room, ws.playerId);
  if (!p || p.ws !== ws) return;
  p.connected = false; p.ws = null;
  listChanged();
  room.lastActive = Date.now();

  if (room.hostId === p.id) {
    clearTimeout(room.timers.host);
    room.timers.host = setTimeout(() => {
      const h = playerOf(room, room.hostId);
      if (h && h.connected) return;
      const next = room.players.find(x => !x.bot && x.connected);
      if (next) { room.hostId = next.id; pushState(room); }
    }, LOBBY_GRACE);
  }

  if (room.phase === 'lobby') {
    clearTimeout(p.leaveT);
    if (!keepSeat) armLeave(room, p);
  } else if (actorOf(room) === p) {
    clearTimeout(room.timers.dc);
    room.timers.dc = setTimeout(() => { if (actorOf(room) === p && !p.connected) autoAct(room, p, 'gone'); }, DC_GRACE);
  }
  pushState(room);
}

/** 사람이 다 떠난 방을 치운다. 통신 쪽이 30초마다 부른다 */
function sweepRooms(now = Date.now()) {
  for (const room of [...rooms.values()]) {
    const humans = room.players.filter(p => !p.bot && p.connected).length;
    const seated = room.phase !== 'over' && room.players.some(p => !p.bot && !p.stood);
    if (humans === 0 && now - room.lastActive > (seated ? 10 * 60_000 : 90_000)) dropRoom(room);
  }
}

function selfCheck() {
  const deck = R.makeDeck();
  if (deck.length !== 67) throw new Error('더미가 67장이 아닙니다');
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    const roles = R.makeRoles(n);
    if (roles.length !== n + 1) throw new Error(`${n}인 역할 더미가 어긋납니다`);
    if (R.handSize(n) * n > deck.length) throw new Error(`${n}인 손패를 나눌 수 없습니다`);
  }
  console.log(`  사보타주 ${MIN_PLAYERS}~${MAX_PLAYERS}인 · ${ROUNDS}판`);
}

module.exports = {
  rooms, handle, disconnect, sweepRooms, selfCheck, setDev, MAX_PLAYERS, MIN_PLAYERS, MAX_SPECS, ROUNDS,
  _test: { createRoom, addPlayer, startGame, startRound, autoAct, actorOf, stateFor, playPath, playAction, toss, endRound },
};
