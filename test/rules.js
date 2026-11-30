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

/* 시작 카드를 (0, 0) 으로 본 자리 */
const X = R.START.x, Y = R.START.y;
const K = (x, y) => R.key(X + x, Y + y);
const path = (shape, o) => Object.assign({ kind: 'path', shape, dead: false, flip: false, open: true }, o);
const card = (shape, dead) => ({ id: 'x', t: 'path', shape, dead: !!dead });
const can = (cells, c, x, y, f) => R.canPlace(cells, c, X + x, Y + y, !!f);

/* ── 놓기 ── */
{
  const cells = R.makeBoard(1);
  eq(cells.size, 4, '시작 1 + 목표 3');
  ok(can(cells, card('h'), 1, 0), '시작 카드 오른쪽에 가로 길');
  ok(can(cells, card('h'), -1, 0), '시작 카드 왼쪽으로도 뻗는다 (규칙서 — 사방으로)');
  ok(!can(cells, card('h'), 0, 0), '이미 찬 칸에는 못 놓는다');
  ok(!can(cells, card('h'), 3, 0), '떨어진 칸에는 못 놓는다');
  ok(!can(cells, card('h'), 1, -1), '시작 카드와 대각선은 붙은 게 아니다');
  ok(can(cells, card('v'), 0, -1), '시작 위에 세로 길');
  ok(!can(cells, card('h'), 0, -1), '시작의 열린 변에 막힌 변을 댈 수 없다');
  ok(can(cells, card('h', true), 1, 0), '막힌 길도 변이 맞으면 놓인다');
  ok(!can(cells, card('h'), 7, -2), '덮인 목표 옆이라도 시작과 안 이어지면 못 놓는다');

  // 규칙서 — "새로 놓는 길은 늘 시작 카드까지 끊기지 않고 이어져야 한다"
  const c4 = R.makeBoard(1);
  c4.set(K(1, 0), path('h', { dead: true }));
  ok(!can(c4, card('h'), 2, 0), '막힌 길 너머에는 못 놓는다');

  // 낙석으로 생긴 틈
  const c5 = R.makeBoard(1);
  c5.set(K(1, 0), path('h')); c5.set(K(3, 0), path('h'));
  ok(can(c5, card('h'), 2, 0), '낙석으로 빈 틈은 맞는 길로 메운다');
  ok(!can(c5, card('h'), 4, 0), '끊긴 너머에는 더 못 놓는다');

  // 규칙서 8쪽 그림 — 덮인 목표 바로 아래에 윗변이 막힌 길
  const c6 = R.makeBoard(1);
  for (let x = 1; x <= 6; x++) c6.set(K(x, 0), path('h'));
  ok(can(c6, card('v'), 7, 0) === false, '가로 길 끝에 세로 길은 안 맞는다');
  ok(can(c6, card('cNW'), 7, 0), '덮인 목표 쪽 변이 막혀 있어도 놓을 수 있다');
  ok(can(c6, card('h'), 7, 0), '덮인 목표 쪽 변이 열려 있어도 놓을 수 있다');
}

/* ── 길 잇기 · 목표 뒤집기 ── */
{
  const line = (treasure, n, last) => {
    const c = R.makeBoard(treasure);
    for (let x = 1; x <= n; x++) c.set(K(x, 0), path(x === n && last ? last : 'h'));
    return c;
  };
  const cells = line(1, 7);
  const d = R.reach(cells);
  eq(d.get(K(7, 0)), 7, '일곱 번째 칸까지 7장');
  eq(R.reachedGoals(cells).join(','), '1', '가운데 목표만 닿았다');
  eq(R.openGoals(cells).join(','), '1', '닿은 목표를 뒤집는다');
  ok(cells.get(K(8, 0)).open && cells.get(K(8, 0)).treasure, '보물이다');

  const c2 = line(1, 7); c2.set(K(7, 0), path('h', { dead: true }));
  eq(R.reachedGoals(c2).length, 0, '막힌 길로는 목표를 못 연다');
  const c3 = line(1, 6);
  eq(R.reachedGoals(c3).length, 0, '여섯 장으로는 안 닿는다');

  // 돌은 꺾임 — 이어진 길에 맞게 돌아간다
  for (let i = 0; i < 20; i++) {
    const c = line(0, 7);
    R.openGoals(c);
    const g = c.get(K(8, 0));
    ok(/^cN[EW]$/.test(g.shape), '돌은 꺾임이다');
    ok(R.openAt(g, 3), '돌의 길이 방금 놓은 길 쪽으로 열린다');
    eq(R.edges(g).reduce((a, v) => a + v, 0), 2, '돌은 변이 둘만 열려 있다');
  }
  const shapes = [0, 1, 2].map(i => R.makeBoard(0).get(R.key(R.GOALS[i].x, R.GOALS[i].y)).shape).sort().join();
  ok(shapes.startsWith('cN') && shapes.endsWith('cross'), '목표는 십자 하나와 꺾임 둘');

  // 덮인 목표를 지나 다른 목표에 닿은 것으로 치지 않는다
  for (let i = 0; i < 24; i++) {
  const c7 = line(2, 7);
  c7.set(K(8, 1), path('v'));
  const open = R.openGoals(c7);
  const mid = c7.get(K(8, 0));
  eq(open.includes(2), !!R.openAt(mid, 2), '뒤집힌 돌의 길이 아래로 났을 때만 다음 목표에 닿는다');
  }
}

/* ── 자리 찾기 ── */
{
  const cells = R.makeBoard(1);
  const sp = R.spots(cells, card('cross'));
  eq(sp.length, 4, '십자는 시작 카드 둘레 네 칸에 놓인다');
  ok(sp.every(s => !s.flip), '십자는 뒤집기를 내놓지 않는다');
  const sp2 = R.spots(cells, card('cNE'));
  ok(sp2.some(s => s.flip) && sp2.some(s => !s.flip), '꺾임은 두 방향 다 나온다');
}

/* ── 지도로 본 것과 남의 말 ── */
{
  const cells = R.makeBoard(1), ps = [{ id: 1, suspect: 0 }, { id: 2, suspect: 5 }];
  eq(R.believe(cells, {}, [], ps).join(), '1,1,1', '아는 게 없으면 셋 다 같다');
  eq(R.believe(cells, { 1: true }, [], ps).join(), '0,1,0', '본 금은 그대로 믿는다');
  eq(R.believe(cells, { 0: false }, [], ps)[0], 0, '본 돌은 노리지 않는다');
  ok(R.believe(cells, {}, [{ by: 1, goal: 2, v: true }], ps)[2] > 1, '믿을 만한 말은 따른다');
  eq(R.believe(cells, {}, [{ by: 2, goal: 2, v: true }], ps)[2], 1, '수상한 사람 말은 흘려듣는다');
  eq(R.believe(cells, { 2: false }, [{ by: 1, goal: 2, v: true }], ps)[2], 0, '내 눈이 남의 말보다 먼저다');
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

  // 난쟁이 수만큼 뽑아 한 장씩 (현행 규칙서)
  const even = R.dealDiggerGold(order, 2, [1, 3, 4], pile.slice(0, 3));
  ok(Object.values(even).every(g => g.length === 1), '난쟁이마다 한 장씩');
  eq(even[1][0].v, 3, '사보타주가 금에 닿으면 그 오른쪽(반시계) 첫 난쟁이부터');

  eq(R.takeWorth([{ v: 3 }, { v: 2 }, { v: 2 }], 4).reduce((a, c) => a + c.v, 0), 4, '1금이 없어도 2금 둘로 4금을 맞춘다');
  eq(R.takeWorth([{ v: 3 }, { v: 3 }], 4).length, 0, '맞출 수 없으면 뽑지 않는다');
  const worth = R.takeWorth(R.makeNuggets(), 4);
  eq(worth.reduce((a, c) => a + c.v, 0), 4, '사보타주 하나는 4금');
  eq(R.takeWorth(R.makeNuggets(), 3).reduce((a, c) => a + c.v, 0), 3, '사보타주 둘·셋은 3금');
  eq(R.takeWorth(R.makeNuggets(), 2).reduce((a, c) => a + c.v, 0), 2, '사보타주 넷은 2금');
}

/* ── 봇 ── */
{
  const cells = R.makeBoard(1);
  for (let x = 1; x <= 4; x++) cells.set(K(x, 0), { kind: 'path', shape: 'h', dead: false, flip: false, open: true });
  const hand = [
    { id: 'h1', t: 'path', shape: 'h', dead: false },
    { id: 'h2', t: 'path', shape: 'h', dead: true },
  ];
  const players = [{ id: 1, broken: [], suspect: 0 }, { id: 2, broken: [], suspect: 0 }];
  const dig = R.botMove(cells, { id: 1, role: 'dig', hand, broken: [] }, players);
  ok(dig && dig.k === 'path' && !dig.card.dead, '난쟁이 봇은 통하는 길을 놓는다');
  const sab = R.botMove(cells, { id: 1, role: 'sab', hand, broken: [], bold: 1 }, players, () => 0.5);
  ok(sab && (sab.k !== 'path' || sab.card.dead), '사보타주 봇은 통하는 길을 선뜻 놓지 않는다');
}

if (fails) { console.error(`\n${fails}곳이 어긋납니다`); process.exit(1); }
console.log('  사보타주 규칙 — 다 맞습니다');
