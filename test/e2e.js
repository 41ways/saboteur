'use strict';
/**
 * 소켓으로 끝까지 한 판 — 서버를 띄워 놓고 돌린다.
 *
 *   SABOTEUR_FAST=1 PORT=8899 node server.js &
 *   PORT=8899 node test/e2e.js
 *   URL=wss://saboteur.41ways.workers.dev/ws node test/e2e.js
 *
 * 사람 자리 하나를 소켓으로 붙여 rules.js 의 봇으로 두게 하고, 나머지는 서버 봇이 채운다.
 * 판이 끝까지 굴러가고 마지막 셈이 오는지만 본다.
 */
const WebSocket = require('ws');
const R = require('../public/rules.js');

const PORT = process.env.PORT || 8821;
const URL = process.env.URL || `ws://localhost:${PORT}/ws`;
const BOTS = Number(process.env.BOTS == null ? 3 : process.env.BOTS);
const LIMIT = Number(process.env.LIMIT || 120000);

let me = null, S = null, done = false;
let moves = 0;
const t0 = Date.now();

function die(msg) {
  console.error('  ✗ ' + msg);
  process.exit(1);
}
function bye(msg) {
  console.log('  ' + msg);
  process.exit(0);
}

const ws = new WebSocket(URL);
const send = o => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };

const timer = setTimeout(() => die(`${LIMIT}ms 안에 끝나지 않았습니다 (판 ${S && S.round}, 더미 ${S && S.deck})`), LIMIT);
setInterval(() => send({ t: 'ping' }), 20000).unref();

ws.on('open', () => send({ t: 'create', name: '시험이' }));
ws.on('error', e => die('소켓이 열리지 않습니다 — ' + e.message));
ws.on('close', () => { if (!done) die('소켓이 끊겼습니다'); });

ws.on('message', raw => {
  let m;
  try { m = JSON.parse(raw); } catch (_) { return; }
  if (m.t === 'err') { if (m.fatal) die(m.msg); else console.error('    (' + m.msg + ')'); return; }
  if (m.t === 'welcome') { me = m.you; return; }
  if (m.t !== 'state') return;
  S = m;

  if (S.phase === 'lobby') {
    if (S.hostId !== me) return;
    if (S.players.length < BOTS + 1) return send({ t: 'addBot' });
    return send({ t: 'start' });
  }

  if (S.phase === 'over') {
    done = true;
    clearTimeout(timer);
    const r = S.result;
    if (!r || !r.tally) die('마지막 셈이 오지 않았습니다');
    if (S.round !== S.rounds) die(`${S.round}판에서 끝났습니다 (${S.rounds}판이어야)`);
    const gold = r.tally.reduce((a, t) => a + t.gold, 0);
    const line = r.tally.map(t => {
      const p = S.players.find(x => x.id === t.id);
      return `${p ? p.name : t.id} ${t.gold}금`;
    }).join(' · ');
    bye(`${S.rounds}판 끝 — ${line} (내가 둔 수 ${moves}, ${Date.now() - t0}ms)`);
  }

  if (S.step !== 'play' || S.turn !== me) return;
  const mine = S.players.find(p => p.id === me);
  if (!mine) return;
  if (!S.hand.length) return;                       // 손패가 없으면 서버가 알아서 넘긴다

  const cells = new Map();
  for (const c of S.board) {
    cells.set(R.key(c.x, c.y), {
      kind: c.kind, shape: c.shape, dead: c.dead, flip: c.flip,
      goal: c.goal, treasure: c.treasure, open: c.kind === 'goal' ? !!c.open : true,
    });
  }
  const view = S.players.map(p => ({ id: p.id, broken: p.broken, suspect: 0 }));
  const mv = R.botMove(cells, { id: me, role: S.myRole, hand: S.hand, broken: mine.broken, knows: S.knows }, view);
  moves++;
  if (!mv) return send({ t: 'toss', card: S.hand[0].id });
  switch (mv.k) {
    case 'path': return send({ t: 'path', card: mv.card.id, x: mv.x, y: mv.y, flip: mv.flip });
    case 'break': return send({ t: 'act', card: mv.card.id, target: mv.target });
    case 'fix': return send({ t: 'act', card: mv.card.id, target: mv.target, tool: mv.tool });
    case 'map': return send({ t: 'act', card: mv.card.id, goal: mv.goal });
    case 'rock': return send({ t: 'act', card: mv.card.id, x: mv.x, y: mv.y });
    default: return send({ t: 'toss', card: mv.card.id });
  }
});
