'use strict';
/**
 * 봇끼리 끝까지 — SABOTEUR_FAST=1 GAMES=30 node test/sim.js
 * 판이 멈추지 않는지, 카드가 새거나 겹치지 않는지, 금이 규칙대로 나가는지 본다.
 */
process.env.SABOTEUR_FAST = '1';
const R = require('../public/rules.js');
const G = require('../game.js');
const { createRoom, addPlayer, startGame } = G._test;

const GAMES = Number(process.env.GAMES || 30);
let fails = 0;
const bad = m => { fails++; console.error('  ✗ ' + m); };

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** 카드가 겹치거나 새지 않았나 */
function checkCards(room, where) {
  const ids = [];
  for (const c of room.deck) ids.push(c.id);
  for (const p of room.players) for (const c of p.hand) ids.push(c.id);
  if (new Set(ids).size !== ids.length) bad(`${where} — 같은 카드가 두 군데 있습니다`);
  let paths = 0;
  for (const c of room.cells.values()) if (c.kind === 'path') paths++;
  if (paths > 40) bad(`${where} — 판에 길 카드가 40장을 넘습니다 (${paths})`);
  if (ids.length + paths > 67) bad(`${where} — 카드가 늘었습니다 (${ids.length + paths})`);
  for (const p of room.players) {
    if (p.broken.length > 3) bad(`${where} — ${p.name} 앞에 부서진 도구가 3개를 넘습니다`);
    if (new Set(p.broken).size !== p.broken.length) bad(`${where} — ${p.name} 앞에 같은 도구가 둘`);
  }
}

/** 판에 놓인 카드들이 서로 변이 맞나 */
function checkBoard(room, where) {
  for (const [k, c] of room.cells) {
    const [x, y] = k.split(',').map(Number);
    for (let d = 0; d < 4; d++) {
      const nb = R.cellAt(room.cells, x + R.DIRS[d].dx, y + R.DIRS[d].dy);
      if (!nb) continue;
      if (c.kind === 'goal' || nb.kind === 'goal') continue;      // 목표 카드는 예외가 있다
      if (!!R.openAt(c, d) !== !!R.openAt(nb, R.opp(d))) {
        bad(`${where} — (${x},${y}) 와 이웃의 변이 안 맞습니다`);
        return;
      }
    }
  }
}

async function one(n) {
  const room = createRoom();
  for (let i = 0; i < n; i++) addPlayer(room, { name: '봇' + (i + 1), bot: true });
  startGame(room);

  const seen = { dig: 0, sab: 0 };
  let lastRound = 0;
  const t0 = Date.now();
  while (room.phase !== 'over') {
    if (Date.now() - t0 > 20000) { bad(`${n}인 판이 끝나지 않습니다 (판 ${room.round}, 더미 ${room.deck.length})`); G._test.endRound(room, 'sab'); return; }
    if (room.cells) { checkCards(room, `${n}인 판 ${room.round}`); checkBoard(room, `${n}인 판 ${room.round}`); }
    if (room.step === 'roundEnd' && room.round !== lastRound) {
      lastRound = room.round;
      const res = room.result;
      seen[res.who]++;
      // 역할 수가 규칙서와 맞나
      const sabs = room.players.filter(p => p.role === 'sab').length;
      const want = R.SETUP[n].sab;
      if (sabs + (res.spare === 'sab' ? 1 : 0) !== want) bad(`${n}인 사보타주 수가 ${sabs} (+남은 ${res.spare})`);
      // 금이 규칙대로 나갔나
      if (res.who === 'sab' && sabs) {
        for (const p of room.players.filter(x => x.role === 'sab')) {
          const g = (res.paid[p.id] || []).reduce((a, v) => a + v, 0);
          if (g !== R.SAB_PAY[sabs]) bad(`${n}인 사보타주 ${sabs}명인데 ${g}금 받았습니다 (${R.SAB_PAY[sabs]}금이어야)`);
        }
      }
      if (res.who === 'dig') {
        const cards = Object.values(res.paid).reduce((a, g) => a + g.length, 0);
        const digs = room.players.filter(p => p.role === 'dig').length;
        if (cards !== digs) bad(`${n}인 난쟁이 승리에 금 카드 ${cards}장 (난쟁이 ${digs}명이니 ${digs}장이어야)`);
        if (Object.keys(res.paid).some(id => res.paid[id].length !== 1)) bad('난쟁이마다 한 장이 아닙니다');
        const cell = R.cellAt(room.cells, R.GOALS[res.treasure].x, R.GOALS[res.treasure].y);
        if (!cell.open) bad('난쟁이가 이겼는데 보물이 안 뒤집혔습니다');
      }
    }
    await sleep(4);
  }
  if (room.round !== G.ROUNDS) bad(`${n}인 판이 ${room.round}판에서 끝났습니다 (${G.ROUNDS}판이어야)`);
  if (!room.result.tally) bad('마지막 순위가 없습니다');
  return seen;
}

(async () => {
  const tally = { dig: 0, sab: 0 }, by = {};
  const t0 = Date.now();
  for (let i = 0; i < GAMES; i++) {
    const n = R.MIN_PLAYERS + (i % (R.MAX_PLAYERS - R.MIN_PLAYERS + 1));
    const seen = await one(n);
    if (seen) { tally.dig += seen.dig; tally.sab += seen.sab; const b = by[n] = by[n] || [0, 0]; b[0] += seen.dig; b[1] += seen.sab; }
    for (const r of [...G.rooms.values()]) G.rooms.delete(r.code);
  }
  const all = tally.dig + tally.sab;
  console.log(`  ${GAMES}게임 ${all}판 — 난쟁이 ${tally.dig} · 사보타주 ${tally.sab} (${Math.round(Date.now() - t0)}ms)`);
  if (process.env.BY) console.log('  ' + Object.keys(by).map(n => `${n}인 ${Math.round(by[n][0] / (by[n][0] + by[n][1]) * 100)}%`).join(' · '));
  if (all && (tally.dig === 0 || tally.sab === 0)) bad('한쪽이 한 번도 못 이깁니다 — 봇이나 규칙이 치우쳤습니다');
  if (fails) { console.error(`\n${fails}곳이 어긋납니다`); process.exit(1); }
  console.log('  봇끼리 끝까지 — 이상 없습니다');
  process.exit(0);
})();
