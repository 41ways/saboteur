/**
 * 사보타주 — 카드 · 판 · 놓기 판정 · 봇.
 *
 * 서버(game.js)와 화면(app.js)이 이 파일 하나를 똑같이 쓴다.
 * 서버는 낸 수가 맞는지 판정하고, 화면은 "지금 놓을 수 있는 칸"을 미리 보여 주는 데 쓴다.
 * 규칙 출처와 구현에서 정한 것은 RULES.md 에 적어 두었다.
 *
 * 변 번호  0=위 1=오른쪽 2=아래 3=왼쪽
 * 길 카드  { id, t:'path', shape, dead }
 *   shape  'cross' 'tW'(왼쪽 없는 T) 'tN'(위 없는 T) 'v' 'h' 'cNE' 'cNW' 'sN' 'sW'
 *   dead   true 면 막힌 길 — 변엔 구멍이 있지만 안쪽에서 끊겨 지나갈 수 없다
 * 행동 카드 { id, t:'break'|'fix'|'map'|'rock', tools:['pick'|'lamp'|'cart', ...] }
 *
 * 판에 놓인 칸  { shape, dead, flip, kind:'start'|'goal'|'path', open:boolean }
 *   flip   180° 돌려 놓았다 (변이 2칸씩 밀린다)
 *   kind   'goal' 은 덮여 있는 동안 옆에 무엇을 놓든 상관없다 (막힌 변도 된다)
 */
(function (root) {
  'use strict';

  /* ─────────────────────────── 판 크기 ─────────────────────────── */

  const COLS = 17;
  const ROWS = 13;
  const START = { x: 4, y: 6 };             // 길은 사방으로 얼마든지 뻗어도 된다 — 왼쪽·위아래로 넉넉히 둔다
  const GOALS = [4, 6, 8].map(y => ({ x: START.x + 8, y }));
  const MIN_PATH = 7;                      // 규칙서 — 끊기지 않은 길 최소 7장

  const DIRS = [{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }];
  const opp = d => (d + 2) % 4;
  const key = (x, y) => x + ',' + y;
  const inBoard = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS;

  /* ─────────────────────────── 카드 ─────────────────────────── */

  const TOOLS = ['pick', 'lamp', 'cart'];
  const TOOL_NAME = { pick: '곡괭이', lamp: '램프', cart: '수레' };

  /** 모양마다 열린 변 */
  const SHAPES = {
    cross: [1, 1, 1, 1],
    tW: [1, 1, 1, 0],     // 왼쪽만 막힌 T
    tN: [0, 1, 1, 1],     // 위만 막힌 T
    v: [1, 0, 1, 0],
    h: [0, 1, 0, 1],
    cNE: [1, 1, 0, 0],
    cNW: [1, 0, 0, 1],
    sN: [1, 0, 0, 0],     // 외길 — 막힌 길로만 있다
    sW: [0, 0, 0, 1],
  };

  /** 통하는 길 31장 · 막힌 길 9장 (RULES.md 의 표) */
  const PATH_COUNTS = [
    ['cross', 5, 1], ['tW', 5, 1], ['tN', 5, 1],
    ['v', 4, 1], ['h', 3, 1], ['cNE', 4, 1], ['cNW', 5, 1],
    ['sN', 0, 1], ['sW', 0, 1],
  ];

  /** 행동 카드 27장 */
  const ACTION_COUNTS = [
    ['break', ['pick'], 3], ['break', ['lamp'], 3], ['break', ['cart'], 3],
    ['fix', ['pick'], 2], ['fix', ['lamp'], 2], ['fix', ['cart'], 2],
    ['fix', ['lamp', 'cart'], 1], ['fix', ['pick', 'lamp'], 1], ['fix', ['cart', 'pick'], 1],
    ['map', [], 6], ['rock', [], 3],
  ];

  /** 금 조각 28장 — 1금 16 · 2금 8 · 3금 4 */
  const NUGGET_COUNTS = [[1, 16], [2, 8], [3, 4]];

  /** 인원별 사보타주 · 난쟁이 · 손패 (규칙서) */
  const SETUP = {
    3: { sab: 1, dig: 3, hand: 6 },
    4: { sab: 1, dig: 4, hand: 6 },
    5: { sab: 2, dig: 4, hand: 6 },
    6: { sab: 2, dig: 5, hand: 5 },
    7: { sab: 3, dig: 5, hand: 5 },
    8: { sab: 3, dig: 6, hand: 4 },
    9: { sab: 3, dig: 7, hand: 4 },
    10: { sab: 4, dig: 7, hand: 4 },
  };

  /** 사보타주가 이겼을 때 한 명이 받는 금 값 */
  const SAB_PAY = { 1: 4, 2: 3, 3: 3, 4: 2 };

  const MIN_PLAYERS = 3;
  const MAX_PLAYERS = 10;

  /* ─────────────────────────── 더미 ─────────────────────────── */

  function shuffle(a, rng) {
    const r = rng || Math.random;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** 길 40장 + 행동 27장 = 67장. id 는 'p12' 'a3' 처럼 붙는다 */
  function makeDeck() {
    const deck = [];
    let n = 0;
    for (const [shape, live, dead] of PATH_COUNTS) {
      for (let i = 0; i < live; i++) deck.push({ id: 'p' + n++, t: 'path', shape, dead: false });
      for (let i = 0; i < dead; i++) deck.push({ id: 'p' + n++, t: 'path', shape, dead: true });
    }
    let m = 0;
    for (const [t, tools, count] of ACTION_COUNTS) {
      for (let i = 0; i < count; i++) deck.push({ id: 'a' + m++, t, tools: tools.slice() });
    }
    return deck;
  }

  function makeNuggets() {
    const out = [];
    let n = 0;
    for (const [v, count] of NUGGET_COUNTS) for (let i = 0; i < count; i++) out.push({ id: 'g' + n++, v });
    return out;
  }

  /** 인원보다 한 장 많은 역할 더미. 한 장은 판이 끝날 때까지 덮어 둔다 */
  function makeRoles(n) {
    const s = SETUP[n];
    if (!s) throw new Error(`${n}인은 할 수 없습니다 (3~10인)`);
    const roles = [];
    for (let i = 0; i < s.sab; i++) roles.push('sab');
    for (let i = 0; i < s.dig; i++) roles.push('dig');
    return roles;                                   // 길이 = n + 1
  }

  const handSize = n => (SETUP[n] || SETUP[10]).hand;

  /* ─────────────────────────── 칸 ─────────────────────────── */

  /** 놓인 카드의 열린 변 — flip 이면 2칸 밀린다 */
  function edges(cell) {
    const e = SHAPES[cell.shape];
    if (!e) return [0, 0, 0, 0];
    return cell.flip ? [e[2], e[3], e[0], e[1]] : e.slice();
  }

  /** 180° 돌려도 모양이 같은가 — 화면에서 뒤집기 단추를 숨기는 데 쓴다 */
  function symmetric(shape) {
    const e = SHAPES[shape];
    return !!e && e[0] === e[2] && e[1] === e[3];
  }

  const covered = cell => !!cell && cell.kind === 'goal' && !cell.open;

  /** 그 변으로 길이 나 있나. 덮인 목표 카드에는 어느 쪽에서든 닿을 수 있다 */
  function openAt(cell, d) {
    if (!cell) return null;
    return covered(cell) || !!edges(cell)[d];
  }

  /** 이 칸을 지나갈 수 있나 — 막힌 길과 아직 덮인 목표는 못 지나간다 */
  const conducts = cell => !!cell && !cell.dead && !covered(cell);

  /* ─────────────────────────── 판 ─────────────────────────── */

  /**
   * 새 판 — 시작 카드와 덮인 목표 카드 셋. treasure 는 보물이 있는 목표의 번호(0~2).
   * 보물은 십자, 돌 둘은 꺾임(왼쪽·오른쪽 하나씩)이다. 실물 카드가 그렇다.
   */
  function makeBoard(treasure, rng) {
    const cells = new Map();
    cells.set(key(START.x, START.y), { kind: 'start', shape: 'cross', dead: false, flip: false, open: true });
    const stones = shuffle(['cNE', 'cNW'], rng);
    GOALS.forEach((g, i) => {
      cells.set(key(g.x, g.y), {
        kind: 'goal', goal: i, shape: i === treasure ? 'cross' : stones.pop(), dead: false, flip: false,
        open: false, treasure: i === treasure,
      });
    });
    return cells;
  }

  const cellAt = (cells, x, y) => cells.get(key(x, y)) || null;

  /**
   * 그 칸에 그 카드를 놓을 수 있나.
   *  - 판 안의 빈 칸
   *  - 맞닿은 변은 둘 다 열려 있거나 둘 다 막혀 있다. 덮인 목표 카드 옆은 무엇이든 된다
   *    (규칙서 8쪽 그림 — 덮인 목표 바로 아래에 윗변이 막힌 길을 놓았다)
   *  - 놓은 카드가 시작 카드까지 **끊기지 않고** 이어져야 한다. 막힌 길 너머로는 못 놓는다
   */
  function canPlace(cells, card, x, y, flip, dist) {
    if (!inBoard(x, y) || cells.has(key(x, y))) return false;
    const mine = edges({ shape: card.shape, flip: !!flip });
    let linked = false;
    for (let d = 0; d < 4; d++) {
      const nk = key(x + DIRS[d].dx, y + DIRS[d].dy);
      const nb = cells.get(nk) || null;
      if (!nb || covered(nb)) continue;
      const a = !!mine[d], b = !!openAt(nb, opp(d));
      if (a !== b) return false;
      if (a && conducts(nb) && (dist || (dist = reach(cells))).has(nk)) linked = true;
    }
    return linked;
  }

  /** 지금 이 카드를 놓을 수 있는 자리 모두 — [{x, y, flip}] */
  function spots(cells, card, dist) {
    const out = [];
    dist = dist || reach(cells);
    const flips = symmetric(card.shape) ? [false] : [false, true];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        for (const f of flips) if (canPlace(cells, card, x, y, f, dist)) out.push({ x, y, flip: f });
      }
    }
    return out;
  }

  /**
   * 시작 카드에서 길이 닿는 칸들.
   *   reach  닿은 칸 (막힌 길도 닿은 것으로 센다)
   *   dist   시작 카드로부터 몇 장째인가 (시작 = 0)
   * 막힌 길에서는 더 뻗어 나가지 않는다.
   */
  function reach(cells) {
    const dist = new Map();
    const q = [[START.x, START.y]];
    dist.set(key(START.x, START.y), 0);
    while (q.length) {
      const [x, y] = q.shift();
      const here = cellAt(cells, x, y);
      const k0 = dist.get(key(x, y));
      if (!conducts(here)) continue;                  // 막힌 길 — 닿기만 하고 통과는 못 한다
      for (let d = 0; d < 4; d++) {
        if (!openAt(here, d)) continue;
        const nx = x + DIRS[d].dx, ny = y + DIRS[d].dy;
        const nb = cellAt(cells, nx, ny);
        if (!nb || !openAt(nb, opp(d))) continue;
        const nk = key(nx, ny);
        if (dist.has(nk)) continue;
        dist.set(nk, k0 + 1);
        q.push([nx, ny]);
      }
    }
    return dist;
  }

  /** 끊기지 않은 길이 닿은 목표 번호들 (길이 최소 7장 조건까지 본다) */
  function reachedGoals(cells, dist) {
    dist = dist || reach(cells);
    const out = [];
    GOALS.forEach((g, i) => {
      const d = dist.get(key(g.x, g.y));
      if (d != null && d >= MIN_PATH) out.push(i);
    });
    return out;
  }

  /**
   * 길이 닿은 덮인 목표를 모두 뒤집는다. 돌은 이어진 길에 맞게 돌려 놓는다.
   * 뒤집힌 돌을 지나 또 다른 목표에 닿을 수도 있으니 더 없을 때까지 본다.
   * 돌아오는 것 — 이번에 뒤집힌 목표 번호들
   */
  function openGoals(cells) {
    const done = [];
    for (;;) {
      const dist = reach(cells);
      const hit = reachedGoals(cells, dist).filter(g => covered(cellAt(cells, GOALS[g].x, GOALS[g].y)));
      if (!hit.length) return done;
      for (const g of hit) {
        const { x, y } = GOALS[g], c = cellAt(cells, x, y);
        let best = false, bs = -1;
        for (const flip of symmetric(c.shape) ? [false] : [false, true]) {
          const e = edges({ shape: c.shape, flip });
          let n = 0;
          for (let d = 0; d < 4; d++) {
            const nk = key(x + DIRS[d].dx, y + DIRS[d].dy), nb = cells.get(nk);
            if (!nb || covered(nb)) continue;
            const b = !!openAt(nb, opp(d));
            if (!!e[d] === b) n++;
            if (e[d] && b && conducts(nb) && dist.has(nk)) n += 10;       // 방금 이어진 길이 먼저다
          }
          if (n > bs) { bs = n; best = flip; }
        }
        c.flip = best; c.open = true;
        done.push(g);
      }
    }
  }

  /** 길이 뻗어 나갈 수 있는 변 — 봇과 화면이 "앞머리"를 볼 때 쓴다 */
  function frontier(cells, dist) {
    dist = dist || reach(cells);
    const out = [];
    for (const [k, d] of dist) {
      const [x, y] = k.split(',').map(Number);
      const here = cellAt(cells, x, y);
      if (!conducts(here)) continue;
      for (let dd = 0; dd < 4; dd++) {
        if (!openAt(here, dd)) continue;
        const nx = x + DIRS[dd].dx, ny = y + DIRS[dd].dy;
        if (!inBoard(nx, ny) || cells.has(key(nx, ny))) continue;
        out.push({ x: nx, y: ny, from: { x, y }, d: dd, dist: d + 1 });
      }
    }
    return out;
  }



  /* ─────────────────────────── 손패에서 할 수 있는 수 ─────────────────────────── */

  /**
   * me 가 지금 낼 수 있는 수 모두.
   *   players  [{ id, broken:['pick', ...] }]
   * 돌아오는 수
   *   { k:'path', card, x, y, flip }
   *   { k:'break', card, target, tool }
   *   { k:'fix',  card, target, tool }
   *   { k:'map',  card, goal }
   *   { k:'rock', card, x, y }
   *   { k:'toss', card }
   */
  function moves(cells, me, players) {
    const out = [];
    const blocked = me.broken.length > 0;
    const dist = blocked ? null : reach(cells);
    for (const card of me.hand) {
      if (card.t === 'path') {
        if (!blocked) for (const s of spots(cells, card, dist)) out.push({ k: 'path', card, x: s.x, y: s.y, flip: s.flip });
      } else if (card.t === 'break') {
        const tool = card.tools[0];
        for (const p of players) {
          if (p.id === me.id) continue;                            // 자기 도구는 안 부순다
          if (p.broken.includes(tool) || p.broken.length >= 3) continue;
          out.push({ k: 'break', card, target: p.id, tool });
        }
      } else if (card.t === 'fix') {
        for (const p of players) {
          for (const tool of card.tools) if (p.broken.includes(tool)) out.push({ k: 'fix', card, target: p.id, tool });
        }
      } else if (card.t === 'map') {
        for (let i = 0; i < GOALS.length; i++) {
          const c = cellAt(cells, GOALS[i].x, GOALS[i].y);
          if (c && !c.open) out.push({ k: 'map', card, goal: i });
        }
      } else if (card.t === 'rock') {
        for (const [k, c] of cells) {
          if (c.kind !== 'path') continue;
          const [x, y] = k.split(',').map(Number);
          out.push({ k: 'rock', card, x, y });
        }
      }
      out.push({ k: 'toss', card });
    }
    return out;
  }

  /* ─────────────────────────── 금 나누기 ─────────────────────────── */

  /** 더미에서 값이 꼭 want 가 되게, 되도록 적은 장수로 뽑는다. 맞출 수 없으면 아무것도 뽑지 않는다 */
  function takeWorth(pile, want) {
    const n = v => pile.filter(c => c.v === v).length;
    let best = null;
    for (let a = 0; a <= Math.min(n(3), want / 3); a++) {
      for (let b = 0; b <= Math.min(n(2), (want - a * 3) / 2); b++) {
        const c = want - a * 3 - b * 2;
        if (c <= n(1) && (!best || a + b + c < best[0] + best[1] + best[2])) best = [a, b, c];
      }
    }
    const got = [];
    if (best) [3, 2, 1].forEach((v, i) => { for (let k = 0; k < best[i]; k++) got.push(pile.splice(pile.findIndex(c => c.v === v), 1)[0]); });
    return got;
  }

  /**
   * 난쟁이가 이겼을 때 — 보물에 닿은 사람부터 반시계로 돌며 한 장씩 고른다.
   *   order  시계 방향 자리 순서의 id 들
   *   finder 보물에 닿은 사람 id
   *   diggers 금을 받을 사람 id 들 (고르는 규칙을 켜면 도구가 성한 난쟁이만)
   *   pile   뽑아 둔 금 카드 (값 큰 것부터 고른다고 본다)
   * 돌아오는 것 { id: [카드, ...] }
   */
  function dealDiggerGold(order, finder, diggers, pile) {
    const out = {};
    for (const id of diggers) out[id] = [];
    if (!diggers.length) return out;
    const ring = order.slice();
    // 보물에 닿은 사람 자리부터 반시계로 돈다. 그 사람이 사보타주였으면 그냥 건너뛰어진다
    let at = ring.indexOf(finder);
    if (at < 0) at = ring.findIndex(id => diggers.indexOf(id) >= 0);
    if (at < 0) return out;
    const left = pile.slice().sort((a, b) => b.v - a.v);
    while (left.length) {
      const id = ring[((at % ring.length) + ring.length) % ring.length];
      if (diggers.includes(id)) out[id].push(left.shift());
      at -= 1;                                      // 반시계
      if (at <= -ring.length) at += ring.length;
    }
    return out;
  }

  /* ─────────────────────────── 봇 ─────────────────────────── */

  /** 칸 객체는 고치지 않으니 얕은 복사로 충분 */
  const clone = cells => new Map(cells);

  /** 수를 두어 본 판 */
  function after(cells, m) {
    const c = clone(cells);
    if (m.k === 'path') {
      c.set(key(m.x, m.y), { kind: 'path', shape: m.card.shape, dead: m.card.dead, flip: !!m.flip, open: true });
    } else if (m.k === 'rock') {
      c.delete(key(m.x, m.y));
    }
    return c;
  }

  /**
   * 판을 재 본다.
   *   head   노리는 목표에 닿기까지 길 카드를 몇 장 더 놓아야 하나 (닿을 수 없으면 99)
   *          — 바둑판 거리가 아니라 빈 칸을 실제로 지나가 본 값이다.
   *            그래서 옆으로만 퍼지는 수는 이 값이 줄지 않고, 앞머리를 덮으면 늘어난다.
   *   front  길이 더 뻗어 나갈 수 있는 빈 칸 수
   *   hit    끊기지 않은 길이 닿은 목표 번호들
   *   alive  아직 닿을 수 있는 목표가 있나
   */
  function survey(cells, aim) {
    const dist = reach(cells);
    const front = frontier(cells, dist);
    const hit = reachedGoals(cells, dist);
    let need = aim.some(g => hit.includes(g)) ? 0 : 99;

    if (need) {
      const seen = new Set();
      const q = [];
      for (const f of front) {
        const k = key(f.x, f.y);
        if (seen.has(k)) continue;
        seen.add(k);
        q.push([f.x, f.y, 1]);
      }
      while (q.length) {
        const [x, y, d] = q.shift();
        if (d >= need) continue;
        for (const dd of DIRS) {
          const nx = x + dd.dx, ny = y + dd.dy;
          if (!inBoard(nx, ny)) continue;
          const nb = cellAt(cells, nx, ny);
          if (nb) {
            // 덮여 있는 목표 카드에 닿으면 — 여기까지 d 장이면 된다
            if (nb.kind === 'goal' && !nb.open && aim.indexOf(nb.goal) >= 0) need = Math.min(need, d);
            continue;                                // 이미 놓인 카드는 지나가지 않는다
          }
          const k = key(nx, ny);
          if (seen.has(k)) continue;
          seen.add(k);
          q.push([nx, ny, d + 1]);
        }
      }
    }
    return { head: need, front: front.length, hit, alive: need < 99 };
  }

  /**
   * 목표마다 금일 것 같은 정도 [위, 가운데, 아래].
   * 내가 지도로 본 것은 그대로 믿고, 남의 말은 그 사람을 믿는 만큼만 친다.
   *   claims  [{ by, goal, v }]   지도를 본 사람이 한 말 (거짓말일 수 있다)
   */
  function believe(cells, known, claims, players) {
    const w = GOALS.map((g, i) => {
      const c = cellAt(cells, g.x, g.y);
      return covered(c) ? (known[i] === false ? 0 : 1) : 0;
    });
    const sure = w.findIndex((v, i) => v && known[i] === true);
    if (sure >= 0) return w.map((v, i) => (i === sure ? 1 : 0));
    for (const c of claims || []) {
      const p = players.find(x => x.id === c.by);
      const t = Math.max(0, Math.min(1, 0.8 - ((p && p.suspect) || 0) * 0.22));
      w[c.goal] *= c.v ? 1 + 3 * t : 1 - 0.8 * t;
    }
    return w;
  }

  /**
   * 봇의 수 고르기. 수를 하나씩 두어 보고 판이 어떻게 바뀌는지로 점수를 낸다.
   *   me       { id, role, hand, broken, knows, bold }  bold 는 사보타주가 얼마나 대놓고 막나 (0~1)
   *   players  [{ id, broken, suspect }]  suspect 는 이 봇이 보는 의심 점수
   *   ctx      { claims, deck }
   */
  function botMove(cells, me, players, rng, ctx) {
    const r = rng || Math.random;
    ctx = ctx || {};
    const all = moves(cells, me, players);
    if (!all.length) return null;
    const sab = me.role === 'sab', known = me.knows || {};
    const w = believe(cells, known, ctx.claims, players), top = Math.max(...w);
    let aim = [0, 1, 2].filter(i => w[i] > 0 && w[i] >= top * 0.6);
    if (!aim.length) aim = [1];
    const now = survey(cells, aim);
    const bold = me.bold == null ? 0.5 : me.bold;
    // 사보타주는 금이 멀 때는 얌전한 척한다
    const hide = sab && now.head >= 4 && r() > bold + (8 - Math.min(8, now.head)) * 0.12;

    const boardScore = m => {
      const st = survey(after(cells, m), aim);
      const gain = Math.max(-6, Math.min(6, now.head - st.head));
      const shutIn = now.front - st.front;
      const opened = st.hit.filter(g => !now.hit.includes(g));
      const cutOff = !st.alive && now.alive;
      if (sab) {
        if (opened.some(g => w[g] > 0)) return -40;
        if (hide) return m.card && m.card.dead ? -4 : 6 - Math.abs(gain) * 3 + (gain > 0 ? -gain * 2 : 1);
        return 8 - gain * 10 + shutIn * 4 + (cutOff ? 40 : 0) + (m.card && m.card.dead && shutIn > 0 && now.head <= 4 ? 8 : 0);
      }
      if (m.k === 'path' && m.card.dead) return -20 - Math.max(0, shutIn) * 4;   // 제 발등을 찍는 짓
      let s = gain * 14 + (12 - Math.min(12, st.head)) - Math.max(0, shutIn) * 4 + st.front * 0.4 - (cutOff ? 40 : 0);
      if (st.alive && !now.alive) s += 40;                      // 끊긴 길을 되살린다
      for (const g of opened) s += known[g] === true ? 60 : 20 + 10 * w[g];
      return s;
    };

    const ring = ctx.order || [], at = ring.indexOf(me.id);
    const next = id => at >= 0 && ring[(at + 1) % ring.length] === id;      // 바로 다음 차례

    const score = m => {
      const p = players.find(x => x.id === m.target) || {};
      const susp = (p.suspect || 0) + (r() * 2.4 - 1.2);        // 봇마다 조금씩 다르게 읽는다
      switch (m.k) {
        case 'path': return boardScore(m) + r() * 2;
        case 'rock': {
          const s = boardScore(m);
          return sab ? (hide ? -2 : s + 2) : (s > 12 ? s : -3);   // 난쟁이는 길이 뚫릴 때만 낙석을 쓴다
        }
        case 'break':
          if (sab) return hide ? (p.suspect >= 2 ? 5 : -1) : 13 - susp * 2 - (p.broken && p.broken.length ? 7 : 0) + (next(m.target) ? 3 : 0) + (now.head <= 3 ? 4 : 0) - r() * 3;
          return susp >= 2.4 ? 5 + susp * 3 - (p.broken && p.broken.length ? 8 : 0) : -0.5;
        case 'fix':
          if (m.target === me.id) return (sab ? 11 : 17) - (me.broken.length > 1 ? 4 : 0);
          return sab ? (hide ? 4 : 1) - susp - r() * 2 : 11 - susp * 4 - (p.broken && p.broken.length > 1 ? 4 : 0) - r() * 2;
        case 'map': {
          if (known[m.goal] != null || Object.values(known).includes(true) || w.filter(v => v > 0).length < 2) return -5;
          return (sab ? 8 : 10) + w[m.goal] + r();
        }
        default: {                                              // 버리기
          const c = m.card;
          let s = -1 + r();
          if (c.t === 'path') s += c.dead ? (sab ? -2 : 3) : (sab ? 4 : -1);
          else if (c.t === 'break') s += sab ? -2 : 1.5;
          else if (c.t === 'rock') s += sab ? -3 : 0;
          else if (c.t === 'fix') s += sab ? 1.5 : -1;
          else s += 1;
          return s;
        }
      }
    };

    let best = all[0], bs = -Infinity;
    for (const m of all) { const s = score(m); if (s > bs) { bs = s; best = m; } }
    return best;
  }

  /** 지도를 본 봇이 뭐라고 말할까. true 금 · false 돌 · null 입을 닫는다 */
  function botClaim(me, goal, treasure, rng) {
    const x = (rng || Math.random)();
    if (me.role !== 'sab') return x < 0.92 ? treasure : null;
    return x < 0.6 ? !treasure : x < 0.82 ? treasure : null;      // 사보타주는 가끔 참말도 섞는다
  }

  /* ─────────────────────────── 이름 ─────────────────────────── */

  const SHAPE_NAME = {
    cross: '십자', tW: 'T자', tN: 'T자', v: '곧은 길', h: '곧은 길',
    cNE: '꺾임', cNW: '꺾임', sN: '외길', sW: '외길',
  };

  function cardName(c) {
    if (!c) return '';
    if (c.t === 'path') return (c.dead ? '막힌 ' : '') + SHAPE_NAME[c.shape];
    if (c.t === 'break') return TOOL_NAME[c.tools[0]] + ' 부수기';
    if (c.t === 'fix') return c.tools.map(t => TOOL_NAME[t]).join('·') + ' 고치기';
    if (c.t === 'map') return '지도';
    if (c.t === 'rock') return '낙석';
    return '';
  }

  const R = {
    COLS, ROWS, START, GOALS, MIN_PATH, DIRS, TOOLS, TOOL_NAME, SHAPES, SHAPE_NAME,
    SETUP, SAB_PAY, MIN_PLAYERS, MAX_PLAYERS, PATH_COUNTS, ACTION_COUNTS, NUGGET_COUNTS,
    key, opp, inBoard, shuffle, makeDeck, makeNuggets, makeRoles, handSize, covered, openGoals, believe, botClaim,
    edges, symmetric, openAt, conducts, makeBoard, cellAt, canPlace, spots,
    reach, reachedGoals, frontier,
    moves, takeWorth, dealDiggerGold, survey, botMove, cardName,
  };

  if (typeof module === 'object' && module.exports) module.exports = R;
  else root.SR = R;
})(typeof globalThis !== 'undefined' ? globalThis : this);
