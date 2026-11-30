/* 사보타주 — 화면.
   판정은 모두 서버(game.js)가 한다. 여기서는 rules.js 로 "놓을 수 있는 자리"를 미리 비춰 주고,
   누른 것을 소켓으로 보낸다. */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const el = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  };

  /* ─────────────── 상태 ─────────────── */

  let ws = null, wsTimer = null, pingTimer = null;
  let S = null;                       // 마지막으로 받은 판 상태
  let me = null;                      // 내 자리 번호
  let sel = null;                     // { card, flip }
  let watching = false;               // 열린 판 목록을 보고 있나
  let shownRound = 0, shownGame = 0;
  let lastBoardKeys = new Set();

  const store = {
    get(k) { try { return sessionStorage.getItem('sab.' + k); } catch (_) { return null; } },
    set(k, v) { try { sessionStorage.setItem('sab.' + k, v); } catch (_) {} },
    del(k) { try { sessionStorage.removeItem('sab.' + k); } catch (_) {} },
  };
  const nameStore = {
    get() { try { return localStorage.getItem('sab.name') || ''; } catch (_) { return ''; } },
    set(v) { try { localStorage.setItem('sab.name', v); } catch (_) {} },
  };

  const FACE_HEX = {
    red: '#c0472e', blue: '#4a7fb5', green: '#5f8f52', yellow: '#d4a72c',
    purple: '#8a62ad', brown: '#8a6442', teal: '#3f8f93', pink: '#bf6f93',
    gray: '#7d7269', orange: '#c87c33',
  };
  const TOOL_SYM = { pick: 'i-pick', lamp: 'i-lamp', cart: 'i-cart' };
  const REACTS = ['😀', '😠', '🤨', '😱', '👏', '🤫'];

  /* ─────────────── 화면 ─────────────── */

  function show(id) {
    $$('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  }
  let toastT = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(() => { t.hidden = true; }, 2600);
  }

  /* ─────────────── 소켓 ─────────────── */

  function wsURL() {
    const p = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${p}//${location.host}/ws`;
  }

  function connect() {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    ws = new WebSocket(wsURL());
    ws.onopen = () => {
      clearInterval(pingTimer);
      pingTimer = setInterval(() => sock({ t: 'ping' }), 25000);
      const code = store.get('code'), tok = store.get('token');
      if (code && tok) sock({ t: 'resume', code, token: tok });
      else if (watching) sock({ t: 'rooms' });
    };
    ws.onclose = () => {
      clearInterval(pingTimer);
      clearTimeout(wsTimer);
      wsTimer = setTimeout(connect, 1200);
    };
    ws.onerror = () => {};
    ws.onmessage = e => {
      let m;
      try { m = JSON.parse(e.data); } catch (_) { return; }
      recv(m);
    };
  }
  function sock(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  function recv(m) {
    switch (m.t) {
      case 'welcome':
        me = m.you;
        store.set('code', m.code);
        if (m.token) store.set('token', m.token);
        if (m.seated) toast('자리가 나서 앉았어요.');
        break;
      case 'state':
        S = m;
        if (m.you != null) me = m.you;
        render();
        break;
      case 'rooms':
        drawRooms(m.list);
        break;
      case 'chat':
        addChat(m);
        break;
      case 'react':
        flashReact(m);
        break;
      case 'peek':
        toast(`목표 ${'상중하'[m.goal]} — ${m.treasure ? '보물이다!' : '돌이다.'}`);
        break;
      case 'ev':
        if (m.kind === 'joined') { /* 들어옴 — 기록 줄로 충분 */ }
        break;
      case 'err':
        toast(m.msg);
        if (m.fatal) { store.del('code'); store.del('token'); S = null; me = null; show('setup'); askRooms(); }
        break;
      case 'left':
        store.del('code'); store.del('token');
        S = null; me = null; sel = null;
        show('setup'); askRooms();
        break;
      case 'moved':
        toast('다른 창에서 이어 붙었어요.');
        break;
      case 'idle':
        toast('한참 조용해서 잠깐 끊었어요. 아무 곳이나 누르면 다시 붙어요.');
        break;
    }
  }

  function askRooms() { watching = true; sock({ t: 'rooms' }); }
  function stopRooms() { watching = false; sock({ t: 'unwatch' }); }

  /* ─────────────── 열린 판 목록 ─────────────── */

  function drawRooms(list) {
    const ul = $('#roomList');
    ul.textContent = '';
    $('#roomCount').textContent = list.length ? `${list.length}개` : '';
    $('#roomEmpty').hidden = list.length > 0;
    for (const r of list) {
      const li = el('li');
      const chip = el('span', 'chip');
      chip.style.background = FACE_HEX[r.face] || FACE_HEX.gray;
      li.append(chip, el('span', 'nm', r.host || '누군가'));
      const what = r.state === 'playing' ? `${r.round}판 진행 중` : r.state === 'full' ? '가득 찼음' : '기다림';
      li.append(el('span', 'muted', ` ${r.n}/${r.max} · ${what}`));
      if (r.priv) {
        li.append(el('span', 'muted', ' 비공개'));
      } else {
        const b = el('button', 'btn sm', r.state === 'wait' ? '입장' : '구경');
        b.onclick = () => join(r.code);
        li.append(b);
      }
      ul.append(li);
    }
  }

  function myName() {
    const n = $('#gName').value.trim();
    if (n) nameStore.set(n);
    return n;
  }
  function join(code) {
    stopRooms();
    sock({ t: 'join', code, name: myName() });
  }

  /* ─────────────── 카드 그림 ─────────────── */

  const EDGE_PT = [[50, -2], [102, 50], [50, 102], [-2, 50]];

  /** 길 카드 하나 — 열린 변마다 굴을 그린다. 막힌 길은 변에서 들어와 벽에 막힌다 */
  function tunnelSVG(shape, flip, dead, inner) {
    const e = SR.edges({ shape, flip });
    let tun = '', cap = '';
    for (let i = 0; i < 4; i++) {
      if (!e[i]) continue;
      const [ex, ey] = EDGE_PT[i];
      if (dead) {
        const ix = 50 + (ex - 50) * 0.56, iy = 50 + (ey - 50) * 0.56;
        tun += `<line x1="${ex}" y1="${ey}" x2="${ix}" y2="${iy}"/>`;
        cap += (i === 1 || i === 3)
          ? `<rect class="wall" x="${ix - 3}" y="${iy - 17}" width="7" height="34"/>`
          : `<rect class="wall" x="${ix - 17}" y="${iy - 3}" width="34" height="7"/>`;
      } else {
        tun += `<line x1="${ex}" y1="${ey}" x2="50" y2="50"/>`;
      }
    }
    if (!dead) cap = '<circle class="hub" cx="50" cy="50" r="14"/>';
    return `<svg viewBox="0 0 100 100" class="tcard${dead ? ' dead' : ''}" aria-hidden="true">`
      + `<rect class="rock" x="0" y="0" width="100" height="100"/>`
      + `<g class="tun">${tun}</g>${cap}${inner || ''}</svg>`;
  }

  function startSVG() {
    return tunnelSVG('cross', false, false,
      '<g class="mark"><rect x="42" y="34" width="4" height="32"/><rect x="54" y="34" width="4" height="32"/>'
      + '<rect x="42" y="40" width="16" height="4"/><rect x="42" y="50" width="16" height="4"/><rect x="42" y="60" width="16" height="4"/></g>');
  }
  function goalSVG(c) {
    if (!c.open) {
      return `<svg viewBox="0 0 100 100" class="tcard" aria-hidden="true">`
        + `<rect class="rock" x="0" y="0" width="100" height="100"/>`
        + `<rect class="goalface" x="8" y="8" width="84" height="84"/>`
        + `<text class="q" x="50" y="68" text-anchor="middle">?</text></svg>`;
    }
    const icon = '<circle class="goalback" cx="50" cy="50" r="31"/>' + (c.treasure
      ? '<use href="#i-gold" x="23" y="23" width="54" height="54" class="ic-gold"/>'
      : '<use href="#i-stone" x="23" y="23" width="54" height="54" class="ic-stone"/>');
    return tunnelSVG('cross', false, false, icon);
  }

  function actionSVG(card) {
    if (card.t === 'break' || card.t === 'fix') {
      const n = card.tools.length;
      return `<svg viewBox="0 0 ${n * 64} 64" aria-hidden="true">`
        + card.tools.map((t, i) => `<use href="#${TOOL_SYM[t]}" x="${i * 64}" y="0" width="64" height="64"/>`).join('')
        + (card.t === 'break' ? `<path class="slash" d="M4 60L${n * 64 - 4} 4" />` : '')
        + '</svg>';
    }
    if (card.t === 'map') {
      return '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 12l16-6 20 6 16-6v46l-16 6-20-6-16 6z"/>'
        + '<path d="M22 6v46M42 12v46" stroke="#1b1512" stroke-width="3" fill="none"/></svg>';
    }
    return '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 50l10-22 9 10 8-18 11 16 10-6v20z"/>'
      + '<circle cx="20" cy="14" r="5"/><circle cx="40" cy="8" r="4"/><circle cx="52" cy="20" r="3"/></svg>';
  }

  // 카드 그림만 따로 꺼내 둔다 — /cards.html 에서 모양을 한눈에 보는 데 쓴다
  window.SAB_ART = { tunnelSVG, startSVG, goalSVG, actionSVG };

  /* ─────────────── 판 그리기 ─────────────── */

  function cellsOf(board) {
    const m = new Map();
    for (const c of board) {
      m.set(SR.key(c.x, c.y), {
        kind: c.kind, shape: c.shape, dead: c.dead, flip: c.flip,
        goal: c.goal, treasure: c.treasure,
        open: c.kind === 'goal' ? !!c.open : true,
      });
    }
    return m;
  }

  function drawBoard() {
    const wrap = $('#board');
    const cells = cellsOf(S.board || []);
    const lit = SR.reach(cells);
    const myTurn = S.turn === me && S.step === 'play';

    // 고른 카드에 따라 비출 자리
    let spots = new Set(), rocks = new Set(), goals = new Set();
    if (myTurn && sel) {
      const c = sel.card;
      if (c.t === 'path') {
        for (const s of SR.spots(cells, c)) if (!!s.flip === !!sel.flip) spots.add(SR.key(s.x, s.y));
      } else if (c.t === 'rock') {
        for (const [k, cc] of cells) if (cc.kind === 'path') rocks.add(k);
      } else if (c.t === 'map') {
        for (const [k, cc] of cells) if (cc.kind === 'goal' && !cc.open) goals.add(k);
      }
    }

    const keys = new Set();
    wrap.textContent = '';
    for (let y = 0; y < SR.ROWS; y++) {
      for (let x = 0; x < SR.COLS; x++) {
        const k = SR.key(x, y);
        const c = cells.get(k);
        const d = el('div', 'cell');
        d.dataset.x = x; d.dataset.y = y;
        if (!c) {
          d.classList.add('empty');
          if (spots.has(k)) { d.classList.add('spot'); d.onclick = () => place(x, y); }
        } else {
          keys.add(k);
          if (!lastBoardKeys.has(k)) d.classList.add('fresh');
          if (lit.has(k)) d.classList.add('lit');
          d.innerHTML = c.kind === 'start' ? startSVG()
            : c.kind === 'goal' ? goalSVG(c)
              : tunnelSVG(c.shape, c.flip, c.dead);
          if (rocks.has(k)) { d.classList.add('pick'); d.onclick = () => act({ x, y }); }
          if (goals.has(k)) { d.classList.add('goalpick'); d.onclick = () => act({ goal: c.goal }); }
        }
        wrap.append(d);
      }
    }
    lastBoardKeys = keys;
  }

  /* ─────────────── 사람들 ─────────────── */

  function drawPeople() {
    const ul = $('#peopleList');
    ul.textContent = '';
    const myTurn = S.turn === me && S.step === 'play';
    const c = sel && sel.card;
    for (const p of S.players) {
      const li = el('li');
      if (S.turn === p.id && S.step === 'play') li.classList.add('now');
      if (!p.connected && !p.bot) li.classList.add('off');
      const chip = el('span', 'chip');
      chip.style.background = FACE_HEX[p.face] || FACE_HEX.gray;
      li.append(chip, el('span', 'nm', p.name + (p.bot ? ' (봇)' : '')));
      if (p.role) {
        const t = el('span', 'role-tag ' + (p.role === 'sab' ? 'tag-sab' : 'tag-dig'), p.role === 'sab' ? '사보타주' : '난쟁이');
        li.append(t);
      }
      if (p.broken.length) {
        const tools = el('span', 'tools');
        tools.innerHTML = p.broken.map(t => `<svg viewBox="0 0 64 64"><use href="#${TOOL_SYM[t]}"/></svg>`).join('');
        li.append(tools);
      }
      li.append(el('span', 'cnt', String(p.hand)));

      if (myTurn && c && (c.t === 'break' || c.t === 'fix')) {
        let can = false, tool = null;
        if (c.t === 'break') {
          tool = c.tools[0];
          can = p.id !== me && !p.broken.includes(tool) && p.broken.length < 3;
        } else {
          tool = c.tools.find(t => p.broken.includes(t));
          can = !!tool;
        }
        if (can) {
          li.classList.add('target');
          if (c.t === 'fix') li.classList.add('heal');
          li.onclick = () => act({ target: p.id, tool });
        }
      }
      ul.append(li);
    }
  }

  /* ─────────────── 손패 ─────────────── */

  function drawHand() {
    const ul = $('#hand');
    ul.textContent = '';
    const myTurn = S.turn === me && S.step === 'play';
    const cells = cellsOf(S.board || []);
    const view = S.players.map(p => ({ id: p.id, broken: p.broken }));
    const mine = S.players.find(p => p.id === me);
    const myMoves = myTurn && mine
      ? SR.moves(cells, { id: me, hand: S.hand, broken: mine.broken }, view)
      : [];
    const usable = new Set(myMoves.filter(m => m.k !== 'toss').map(m => m.card.id));

    for (const card of S.hand) {
      const li = el('li');
      const b = el('button', 'card' + (card.t === 'path' ? '' : ' act c-' + card.t));
      b.innerHTML = (card.t === 'path' ? tunnelSVG(card.shape, sel && sel.card.id === card.id ? sel.flip : false, card.dead) : actionSVG(card))
        + `<span class="lab">${SR.cardName(card)}</span>`;
      if (sel && sel.card.id === card.id) b.classList.add('on');
      if (!myTurn) b.classList.add('no');
      else if (!usable.has(card.id)) b.classList.add('no');
      b.onclick = () => {
        if (!myTurn) return;
        if (sel && sel.card.id === card.id) { sel = null; render(); return; }
        sel = { card, flip: false };
        if (card.t === 'break' || card.t === 'fix' || card.t === 'path' || card.t === 'map' || card.t === 'rock') render();
      };
      li.append(b);
      ul.append(li);
    }

    const hint = $('#handHint');
    if (!myTurn) hint.textContent = S.step === 'play' ? '' : '';
    else if (!S.hand.length) hint.textContent = '손패가 없어요 — 그냥 넘어갑니다.';
    else if (!sel) hint.textContent = mine && mine.broken.length
      ? '도구가 부서져 길을 놓을 수 없어요. 행동 카드를 내거나 한 장 버려요.'
      : '낼 카드를 고르세요.';
    else {
      const c = sel.card;
      hint.textContent = c.t === 'path' ? '놓을 자리를 누르세요. R 로 180° 돌립니다.'
        : c.t === 'break' ? '도구를 부술 사람을 누르세요.'
          : c.t === 'fix' ? '고쳐 줄 사람을 누르세요.'
            : c.t === 'map' ? '들춰 볼 목표 카드를 누르세요.'
              : '빼낼 길 카드를 누르세요.';
    }

    $('#bFlip').disabled = !(sel && sel.card.t === 'path' && !SR.symmetric(sel.card.shape));
    $('#bToss').disabled = !(myTurn && sel);
    $('#bCancel').disabled = !sel;
  }

  /* ─────────────── 기록 · 이야기 ─────────────── */

  const nameOf = id => {
    const p = S && S.players.find(x => x.id === id);
    return p ? p.name : '누군가';
  };

  function logLine(e) {
    const who = nameOf(e.by);
    switch (e.k) {
      case 'round': return [`— ${e.round}판 시작 —`, null];
      case 'path': return [`${e.dead ? '막힌 길을' : '길을'} 놓았다 (${e.x + 1}, ${e.y + 1})`, who];
      case 'break': return [`${nameOf(e.target)}의 ${SR.TOOL_NAME[e.tool]}를 부쉈다`, who];
      case 'fix': return [`${e.target === e.by ? '자기' : nameOf(e.target)}의 ${SR.TOOL_NAME[e.tool]}를 고쳤다`, who];
      case 'map': return [`목표 ${'상중하'[e.goal]}을 들춰 봤다`, who];
      case 'rock': return [`낙석으로 (${e.x + 1}, ${e.y + 1})을 뺐다`, who];
      case 'toss': return ['한 장 버렸다', who];
      case 'skip': return ['손패가 없어 넘어갔다', who];
      case 'auto': return [e.why === 'time' ? '시간이 지나 대신 두었다' : '접속이 끊겨 대신 두었다', who];
      case 'goal': return [`목표 ${'상중하'[e.goal]}이 뒤집혔다 — ${e.treasure ? '보물!' : '돌'}`, null];
      case 'end': return [`${e.who === 'dig' ? '난쟁이가 이겼다' : e.noSab ? '사보타주가 없었다 — 금은 없다' : '사보타주가 이겼다'}`, null];
      default: return [null, null];
    }
  }

  function drawLog() {
    const ul = $('#logList');
    const atEnd = ul.scrollTop + ul.clientHeight >= ul.scrollHeight - 24;
    ul.textContent = '';
    for (const e of S.log || []) {
      const [txt, who] = logLine(e);
      if (!txt) continue;
      const li = el('li');
      if (who) li.append(el('b', 'who', who), document.createTextNode(' ' + txt));
      else li.textContent = txt;
      ul.append(li);
    }
    if (atEnd) ul.scrollTop = ul.scrollHeight;
  }

  function addChat(m) {
    const ul = $('#chatList');
    const li = el('li', m.spec ? 'spec' : '');
    li.append(el('b', 'nm', m.name), document.createTextNode(': ' + m.text));
    ul.append(li);
    while (ul.children.length > 120) ul.removeChild(ul.firstChild);
    ul.scrollTop = ul.scrollHeight;
  }

  function flashReact(m) {
    const li = $$('#peopleList li').find(n => n.querySelector('.nm') && n.querySelector('.nm').textContent.startsWith(nameOf(m.from)));
    const bub = el('span', 'bub', REACTS[m.e] || '•');
    (li || $('#peopleList')).append(bub);
    setTimeout(() => bub.remove(), 1800);
  }

  /* ─────────────── 수 보내기 ─────────────── */

  function place(x, y) {
    if (!sel || sel.card.t !== 'path') return;
    sock({ t: 'path', card: sel.card.id, x, y, flip: !!sel.flip });
    sel = null;
  }
  function act(extra) {
    if (!sel) return;
    sock(Object.assign({ t: 'act', card: sel.card.id }, extra));
    sel = null;
  }

  /* ─────────────── 결과 창 ─────────────── */

  function closeOver() { $('#over').hidden = true; }

  function showRoundEnd() {
    const r = S.result;
    if (!r) return;
    $('#overTitle').textContent = r.who === 'dig'
      ? `${r.round}판 — 난쟁이가 이겼다`
      : r.noSab ? `${r.round}판 — 사보타주가 없었다` : `${r.round}판 — 사보타주가 이겼다`;

    const body = el('div');
    body.append(el('p', 'muted', r.who === 'dig'
      ? `${nameOf(r.finder)}가 보물에 닿았다. 금은 난쟁이끼리 반시계로 나눈다.`
      : r.noSab ? '덮어 뒀던 한 장이 사보타주였다. 아무도 금을 받지 못한다.'
        : '보물까지 길이 닿지 않았다.'));
    for (const p of S.players) {
      const row = el('div', 'result-row');
      const chip = el('span', 'chip');
      chip.style.background = FACE_HEX[p.face] || FACE_HEX.gray;
      row.append(chip, el('span', 'nm', p.name));
      row.append(el('span', p.role === 'sab' ? 'tag-sab' : 'tag-dig', p.role === 'sab' ? '사보타주' : '난쟁이'));
      const got = (r.paid && r.paid[p.id]) || [];
      const sum = got.reduce((a, v) => a + v, 0);
      row.append(el('span', 'gold', sum ? `+${sum}금` : '—'));
      if (sum) row.classList.add('win');
      body.append(row);
    }
    body.append(el('p', 'muted', `덮어 뒀던 한 장은 ${r.spare === 'sab' ? '사보타주' : '난쟁이'}였다.`));
    $('#overBody').textContent = '';
    $('#overBody').append(body);
    const acts = $('#overActs');
    acts.textContent = '';
    const close = el('button', 'btn ghost', '판 보기');
    close.onclick = closeOver;
    acts.append(close);
    $('#over').hidden = false;
  }

  function showGameEnd() {
    const r = S.result;
    $('#overTitle').textContent = '끝 — 금 셈';
    const body = el('div');
    for (const t of (r.tally || [])) {
      const p = S.players.find(x => x.id === t.id);
      if (!p) continue;
      const row = el('div', 'result-row' + (r.winners.includes(t.id) ? ' win' : ''));
      const chip = el('span', 'chip');
      chip.style.background = FACE_HEX[p.face] || FACE_HEX.gray;
      row.append(chip, el('span', 'nm', p.name));
      row.append(el('span', 'gold', `${t.gold}금`));
      body.append(row);
    }
    if (r.winners && r.winners.length > 1) body.append(el('p', 'muted', '공동 1등이다.'));
    $('#overBody').textContent = '';
    $('#overBody').append(body);
    const acts = $('#overActs');
    acts.textContent = '';
    if (S.hostId === me) {
      const b = el('button', 'btn gold', '한 판 더');
      b.onclick = () => { sock({ t: 'again' }); closeOver(); };
      acts.append(b);
    } else acts.append(el('span', 'muted', '방장이 다시 열기를 기다립니다.'));
    const q = el('button', 'btn ghost', '나가기');
    q.onclick = () => sock({ t: 'leave' });
    acts.append(q);
    $('#over').hidden = false;
  }

  /* ─────────────── 대기실 ─────────────── */

  function drawLobby() {
    $('#lobbyCode').textContent = S.code;
    const isHost = S.hostId === me;
    const ul = $('#seatList');
    ul.textContent = '';
    for (const p of S.players) {
      const li = el('li');
      const chip = el('span', 'chip');
      chip.style.background = FACE_HEX[p.face] || FACE_HEX.gray;
      li.append(chip, el('span', 'nm', p.name + (p.bot ? ' (봇)' : '')));
      if (p.id === S.hostId) li.append(el('span', 'host', '방장'));
      if (isHost && p.id !== S.hostId) {
        const k = el('button', 'kick', '✕');
        k.title = '내보내기';
        k.onclick = () => sock({ t: 'kick', id: p.id });
        li.append(k);
      }
      ul.append(li);
    }
    $('#lobbyHint').textContent = S.players.length < S.min
      ? `${S.min}명부터 시작할 수 있어요 (지금 ${S.players.length}명). 빈 자리는 봇이 채웁니다.`
      : `${S.players.length}명 — 사보타주 ${SR.SETUP[S.players.length].sab}명, 손패 ${SR.SETUP[S.players.length].hand}장. 역할은 한 장 더 섞어 나눠요.`;

    const fr = $('#faceRow');
    fr.textContent = '';
    for (const f of Object.keys(FACE_HEX)) {
      const b = el('button');
      b.style.background = FACE_HEX[f];
      const mine = S.players.find(p => p.id === me);
      b.setAttribute('aria-pressed', String(!!mine && mine.face === f));
      b.disabled = S.players.some(p => p.id !== me && p.face === f);
      b.onclick = () => sock({ t: 'face', face: f });
      fr.append(b);
    }

    const tr = $('#timeRow');
    tr.textContent = '';
    for (const [ms, lab] of [[20000, '20초'], [40000, '40초'], [90000, '90초'], [0, '무제한']]) {
      const b = el('button', '', lab);
      b.setAttribute('aria-pressed', String(S.cfg.turnLimit === ms));
      b.disabled = !isHost;
      b.onclick = () => sock({ t: 'cfg', turnLimit: ms });
      tr.append(b);
    }

    $('#oGold').checked = !!S.cfg.optGold;
    $('#oPriv').checked = !!S.cfg.priv;
    $('#oSpec').checked = !!S.cfg.spec;
    $$('#lobby .check input').forEach(i => { i.disabled = !isHost; });

    $('#bBot').disabled = !isHost || S.players.length >= S.max;
    $('#bStart').disabled = !isHost || S.players.length < S.min;
    $('#specNote').textContent = S.specs.length ? `구경 ${S.specs.length}명 — ${S.specs.join(', ')}` : '';
  }

  /* ─────────────── 다시 그리기 ─────────────── */

  let clockTimer = null;

  function render() {
    if (!S) return;
    if (S.phase === 'lobby') {
      closeOver();
      show('lobby');
      drawLobby();
      shownRound = 0;
      lastBoardKeys = new Set();
      return;
    }

    show('game');
    $('#gameCode').textContent = S.code;
    $('#gameRound').textContent = `${S.round}/${S.rounds}판 · 더미 ${S.deck}`;
    const cur = S.players.find(p => p.id === S.turn);
    $('#turnName').textContent = S.step === 'play'
      ? (S.turn === me ? '내 차례' : cur ? `${cur.name} 차례` : '')
      : S.step === 'roundEnd' ? '판 끝' : '';

    const rc = $('#roleCard');
    if (S.myRole) {
      rc.className = 'role-card role-' + S.myRole;
      rc.innerHTML = S.myRole === 'sab'
        ? '<b>사보타주</b><br><span class="muted">길이 보물에 닿지 못하게. 들키지 않게.</span>'
        : '<b>금 캐는 난쟁이</b><br><span class="muted">보물까지 길을 이어라.</span>';
    } else {
      rc.className = 'role-card';
      rc.innerHTML = '<b>구경</b><br><span class="muted">역할은 보이지 않아요.</span>';
    }

    drawBoard();
    drawPeople();
    drawHand();
    drawLog();

    clearInterval(clockTimer);
    const ends = S.turnEndsAt;
    const skew = Date.now() - (S.now || Date.now());
    const tick = () => {
      const c = $('#clock');
      if (!ends || S.step !== 'play') { c.textContent = ''; c.classList.remove('hot'); return; }
      const left = Math.max(0, Math.ceil((ends + skew - Date.now()) / 1000));
      c.textContent = left + '초';
      c.classList.toggle('hot', left <= 7);
    };
    tick();
    if (ends) clockTimer = setInterval(tick, 500);

    if (S.step === 'roundEnd' && shownRound !== S.round) { shownRound = S.round; showRoundEnd(); }
    if (S.step === 'play') closeOver();
    if (S.phase === 'over' && shownGame !== S.gameNo) { shownGame = S.gameNo; showGameEnd(); }
    if (S.phase === 'playing' && window.norara) window.norara.live(true);
  }

  /* ─────────────── 단추 묶기 ─────────────── */

  function wire() {
    $('#gName').value = nameStore.get();
    $('#bBegin').onclick = () => { show('setup'); askRooms(); };
    $('#bBack').onclick = () => { stopRooms(); show('title'); };
    $('#bCreate').onclick = () => {
      stopRooms();
      sock({ t: 'create', name: myName(), priv: $('#gPriv').checked, spec: $('#gSpec').checked });
    };
    $('#bJoin').onclick = () => {
      const code = $('#gCode').value.trim().toUpperCase();
      if (code.length < 4) return toast('네 글자 코드를 넣어 주세요.');
      join(code);
    };
    $('#gCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('#bJoin').click(); });

    $('#bLeaveLobby').onclick = () => sock({ t: 'leave' });
    $('#bBot').onclick = () => sock({ t: 'addBot' });
    $('#bStart').onclick = () => { sock({ t: 'start' }); if (window.norara) window.norara.ev('start'); };
    $('#oGold').onchange = e => sock({ t: 'cfg', optGold: e.target.checked });
    $('#oPriv').onchange = e => sock({ t: 'cfg', priv: e.target.checked });
    $('#oSpec').onchange = e => sock({ t: 'cfg', spec: e.target.checked });

    $('#bLeave').onclick = () => { if (confirm('판에서 나갈까요? 자리는 봇이 이어받아요.')) sock({ t: 'leave' }); };
    $('#bFlip').onclick = () => { if (sel && sel.card.t === 'path') { sel.flip = !sel.flip; render(); } };
    $('#bToss').onclick = () => { if (sel) { sock({ t: 'toss', card: sel.card.id }); sel = null; } };
    $('#bCancel').onclick = () => { sel = null; render(); };

    $$('.side-tabs .tab').forEach(t => {
      t.onclick = () => {
        $$('.side-tabs .tab').forEach(x => x.classList.toggle('on', x === t));
        $$('.pane').forEach(p => p.classList.toggle('on', p.dataset.pane === t.dataset.tab));
      };
    });
    $('#chatForm').onsubmit = e => {
      e.preventDefault();
      const v = $('#chatInput').value.trim();
      if (!v) return;
      sock({ t: 'chat', text: v });
      $('#chatInput').value = '';
    };
    const rr = $('#reactRow');
    REACTS.forEach((r, i) => {
      const b = el('button', '', r);
      b.onclick = () => sock({ t: 'react', e: i });
      rr.append(b);
    });

    $$('[data-help]').forEach(b => { b.onclick = () => { $('#help').hidden = false; }; });
    $('[data-close-help]').onclick = () => { $('#help').hidden = true; };
    $('#help').onclick = e => { if (e.target.id === 'help') $('#help').hidden = true; };

    addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'r' || e.key === 'R') $('#bFlip').click();
      if (e.key === 'Escape') { sel = null; render(); }
    });
  }

  // 카드 모양 보기 페이지(/cards.html)에서는 그림만 꺼내 쓰고 판은 돌리지 않는다
  if (document.getElementById('title')) {
    wire();
    connect();
    // 세션에 남은 방이 있으면 바로 이어 붙는다. 없으면 타이틀
    if (!store.get('code')) show('title');
  }
})();
