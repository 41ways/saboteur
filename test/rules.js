'use strict';
/** rules.js 판정 시험 — node test/rules.js */
const R = require('../public/rules.js');

let fails = 0;
function ok(cond, what) {
  if (cond) return;
  fails++;
  console.error('  ✗ ' + what);
}
function eq(a, b, what) { ok(a === b, `${what} — ${a} ≠ ${b}`); }

/* ── 구성 ── */
{
  const deck = R.makeDeck();
  eq(deck.length, 67, '더미는 길 40 + 행동 27');
  eq(deck.filter(c => c.t === 'path').length, 40, '길 카드 40장');
  eq(deck.filter(c => c.t === 'path' && !c.dead).length, 31, '통하는 길 31장');
  eq(deck.filter(c => c.t === 'path' && c.dead).length, 9, '막힌 길 9장');
  eq(deck.filter(c => c.t === 'break').length, 9, '부수기 9장');
  eq(deck.filter(c => c.t === 'fix').length, 9, '고치기 9장');
  eq(deck.filter(c => c.t === 'fix' && c.tools.length === 2).length, 3, '둘 중 고치기 3장');
  eq(deck.filter(c => c.t === 'map').length, 6, '지도 6장');
  eq(deck.filter(c => c.t === 'rock').length, 3, '낙석 3장');
  eq(new Set(deck.map(c => c.id)).size, 67, 'id 가 겹치지 않는다');

  const nug = R.makeNuggets();
  eq(nug.length, 28, '금 카드 28장');
  eq(nug.reduce((a, c) => a + c.v, 0), 44, '금 44');

  for (let n = R.MIN_PLAYERS; n <= R.MAX_PLAYERS; n++) {
    const roles = R.makeRoles(n);
    eq(roles.length, n + 1, `${n}인 역할 더미는 인원 + 1`);
    eq(roles.filter(r => r === 'sab').length, R.SETUP[n].sab, `${n}인 사보타주 수`);
    ok(R.handSize(n) >= 4 && R.handSize(n) <= 6, `${n}인 손패`);
  }
}

/* ── 변 · 뒤집기 ── */
{
  eq(R.edges({ shape: 'cNE', flip: false }).join(''), '1100', '꺾임 위-오른쪽');
  eq(R.edges({ shape: 'cNE', flip: true }).join(''), '0011', '180° 돌리면 아래-왼쪽');
  eq(R.edges({ shape: 'tW', flip: true }).join(''), '1011', 'T자를 돌리면 오른쪽이 막힌다');
  ok(R.symmetric('v') && R.symmetric('h') && R.symmetric('cross'), '곧은 길·십자는 돌려도 같다');
  ok(!R.symmetric('cNE') && !R.symmetric('tW') && !R.symmetric('sN'), '꺾임·T자·외길은 다르다');
}

/* ── 놓기 ── */
{
  const cells = R.makeBoard(1);
  eq(cells.size, 4, '시작 1 + 목표 3');

  const h = { id: 'x', t: 'path', shape: 'h', dead: false };
  ok(R.canPlace(cells, h, 1, 4, false), '시작 카드 오른쪽에 가로 길');
  ok(!R.canPlace(cells, h, 0, 4, false), '이미 찬 칸에는 못 놓는다');
  ok(!R.canPlace(cells, h, 3, 4, false), '떨어진 칸에는 못 놓는다');
  ok(!R.canPlace(cells, h, 1, 3, false), '가로 길은 시작 카드 위 칸에 변이 안 맞는다');
  ok(R.canPlace(cells, { id: 'y', t: 'path', shape: 'v', dead: false }, 0, 3, false), '시작 위에 세로 길');
  ok(!R.canPlace(cells, h, -1, 4, false), '판 밖은 안 된다');

  // 막힌 길도 변 맞추기는 같다
  const deadH = { id: 'z', t: 'path', shape: 'h', dead: true };
  ok(R.canPlace(cells, deadH, 1, 4, false), '막힌 가로 길도 변이 맞으면 놓인다');
  ok(!R.canPlace(cells, h, 7, 2, false), '덮인 목표 옆이라도 시작과 안 이어지면 못 놓는다');

  // 막힌 길 옆에는 붙일 수 있다 (변엔 구멍이 있다). 다만 그 너머로 길은 안 통한다
  const c4 = R.makeBoard(1);
  c4.set(R.key(1, 4), { kind: 'path', shape: 'h', dead: true, flip: false, open: true });
  ok(R.canPlace(c4, h, 2, 4, false), '막힌 길 너머에도 카드를 붙일 수는 있다');
  c4.set(R.key(2, 4), { kind: 'path', shape: 'h', dead: false, flip: false, open: true });
  ok(!R.canPlace(c4, h, 3, 4, false), '막힌 길 너머로는 더 뻗지 못한다 — 시작과 안 이어진다');
}

/* ── 길 잇기 ── */
{
  const cells = R.makeBoard(1);
  const put = (x, y, shape, dead) => cells.set(R.key(x, y), { kind: 'path', shape, dead: !!dead, flip: false, open: true });

  for (let x = 1; x <= 7; x++) put(x, 4, 'h');
  const d = R.reach(cells);
  eq(d.get(R.key(7, 4)), 7, '일곱 번째 칸까지 7장');
  eq(d.get(R.key(8, 4)), 8, '가운데 목표에 닿는다');
  eq(R.reachedGoals(cells).join(','), '1', '가운데 목표만 닿았다');

  // 막힌 길은 지나가지 못한다
  const c2 = R.makeBoard(1);
  for (let x = 1; x <= 6; x++) c2.set(R.key(x, 4), { kind: 'path', shape: 'h', dead: false, flip: false, open: true });
  c2.set(R.key(7, 4), { kind: 'path', shape: 'h', dead: true, flip: false, open: true });
  ok(R.reach(c2).has(R.key(7, 4)), '막힌 길에는 닿는다');
  ok(!R.reach(c2).has(R.key(8, 4)), '막힌 길 너머로는 못 간다');
  eq(R.reachedGoals(c2).length, 0, '막힌 길로는 목표를 못 연다');

  // 7장이 안 되면 목표를 열지 못한다 (규칙서 — 최소 7장)
  const c3 = R.makeBoard(1);
  c3.set(R.key(8, 3), { kind: 'path', shape: 'v', dead: false, flip: false, open: true });
  eq(R.reachedGoals(c3).length, 0, '시작과 이어지지 않은 칸은 목표를 못 연다');
}

/* ── 자리 찾기 ── */
{
  const cells = R.makeBoard(1);
  const sp = R.spots(cells, { id: 'x', t: 'path', shape: 'cross', dead: false });
  // 시작 카드 둘레 세 칸뿐이다 (왼쪽은 판 밖). 목표 카드 옆에만 붙이는 섬은 안 된다
  eq(sp.length, 3, '십자는 시작 카드 둘레에만 놓인다');
  ok(!sp.some(s => s.x === 7 || s.x === 9), '목표 카드 옆에 섬을 짓지 못한다');
  ok(sp.every(s => !s.flip), '십자는 뒤집기를 내놓지 않는다');
  const sp2 = R.spots(cells, { id: 'y', t: 'path', shape: 'cNE', dead: false });
  ok(sp2.some(s => s.flip) && sp2.some(s => !s.flip), '꺾임은 두 방향 다 나온다');
}

/* ── 할 수 있는 수 ── */
{
  const cells = R.makeBoard(1);
  const hand = [
    { id: 'h1', t: 'path', shape: 'h', dead: false },
    { id: 'h2', t: 'break', tools: ['pick'] },
    { id: 'h3', t: 'fix', tools: ['pick'] },
    { id: 'h4', t: 'map' },
    { id: 'h5', t: 'rock' },
  ];
  const me = { id: 1, hand, broken: [] };
  const players = [{ id: 1, broken: [] }, { id: 2, broken: ['pick'] }, { id: 3, broken: [] }];
  const ms = R.moves(cells, me, players);
  ok(ms.some(m => m.k === 'path'), '길을 놓을 수 있다');
  ok(ms.some(m => m.k === 'break' && m.target === 2) === false, '이미 곡괭이가 부서진 사람은 또 못 부순다');
  ok(ms.some(m => m.k === 'break' && m.target === 3), '성한 사람의 곡괭이는 부순다');
  ok(!ms.some(m => m.k === 'break' && m.target === 1), '자기 도구는 안 부순다');
  eq(ms.filter(m => m.k === 'fix').length, 1, '부서진 곡괭이가 있는 사람에게만 고치기');
  eq(ms.filter(m => m.k === 'map').length, 3, '지도는 목표 셋 중 하나');
  eq(ms.filter(m => m.k === 'rock').length, 0, '판에 길 카드가 없으면 낙석을 쓸 데가 없다');
  eq(ms.filter(m => m.k === 'toss').length, 5, '어떤 카드든 버릴 수 있다');

  const stuck = R.moves(cells, { id: 1, hand, broken: ['lamp'] }, players);
  ok(!stuck.some(m => m.k === 'path'), '도구가 부서지면 길을 못 놓는다');
  ok(stuck.some(m => m.k === 'break'), '도구가 부서져도 행동 카드는 낸다');
}

/* ── 금 나누기 ── */
{
  const pile = [{ id: 'a', v: 3 }, { id: 'b', v: 2 }, { id: 'c', v: 1 }, { id: 'd', v: 1 }, { id: 'e', v: 1 }];
  const order = [1, 2, 3, 4, 5];
  const got = R.dealDiggerGold(order, 3, [1, 3, 4], pile);
  eq(Object.keys(got).length, 3, '난쟁이 셋이 받는다');
  eq(Object.values(got).reduce((a, g) => a + g.length, 0), 5, '뽑은 다섯 장을 다 나눈다');
  eq(got[3][0].v, 3, '보물에 닿은 사람이 가장 큰 것을 고른다');
  // 반시계 — 3 다음은 2(사보타주, 건너뛴다) → 1 → 5(건너뛴다) → 4
  eq(got[1].length, 2, '반시계로 돌며 사보타주는 건너뛴다');

  const worth = R.takeWorth(R.makeNuggets(), 4);
  eq(worth.reduce((a, c) => a + c.v, 0), 4, '사보타주 하나는 4금');
  eq(R.takeWorth(R.makeNuggets(), 3).reduce((a, c) => a + c.v, 0), 3, '사보타주 둘·셋은 3금');
  eq(R.takeWorth(R.makeNuggets(), 2).reduce((a, c) => a + c.v, 0), 2, '사보타주 넷은 2금');
}

/* ── 봇 ── */
{
  const cells = R.makeBoard(1);
  for (let x = 1; x <= 4; x++) cells.set(R.key(x, 4), { kind: 'path', shape: 'h', dead: false, flip: false, open: true });
  const hand = [
    { id: 'h1', t: 'path', shape: 'h', dead: false },
    { id: 'h2', t: 'path', shape: 'h', dead: true },
  ];
  const players = [{ id: 1, broken: [], suspect: 0 }, { id: 2, broken: [], suspect: 0 }];
  const dig = R.botMove(cells, { id: 1, role: 'dig', hand, broken: [] }, players);
  ok(dig && dig.k === 'path' && !dig.card.dead, '난쟁이 봇은 통하는 길을 놓는다');
  const sab = R.botMove(cells, { id: 1, role: 'sab', hand, broken: [] }, players);
  ok(sab && (sab.k !== 'path' || sab.card.dead), '사보타주 봇은 통하는 길을 선뜻 놓지 않는다');
}

if (fails) { console.error(`\n${fails}곳이 어긋납니다`); process.exit(1); }
console.log('  사보타주 규칙 — 다 맞습니다');
