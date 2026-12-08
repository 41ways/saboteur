'use strict';
/**
 * 사보타주 — Node 서버 (로컬 개발 · 시험용)
 *  - 정적 파일(public/) + WebSocket. 판은 game.js 가 쥐고 여기는 전달만 한다.
 *  - 실제 서비스는 Cloudflare(worker.js)에서 같은 game.js 로 돈다.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { rooms, handle, disconnect, sweepRooms, selfCheck, setDev } = require('./game');
setDev(process.env.SABOTEUR_DEV !== '0');   // 로컬 서버에서만 개발자 테스트(dev.html) 명령을 받는다

const PORT = process.env.PORT || 8821;
const PUBLIC = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.mp3': 'audio/mpeg',
};

const server = http.createServer((req, res) => {
  let file;
  try { file = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch (_) { res.writeHead(400).end('bad request'); return; }

  if (file === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }

  if (file === '/') file = '/index.html';
  // 개발자 테스트 페이지는 public 밖(tools/)에 둔다 — Cloudflare 에는 올라가지 않는다
  const full = file === '/dev.html' ? path.join(__dirname, 'tools', 'dev.html') : path.join(PUBLIC, path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
  if (!full.startsWith(PUBLIC) && file !== '/dev.html') { res.writeHead(403).end('forbidden'); return; }

  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('없는 페이지입니다'); return; }
    res.writeHead(200, {
      'content-type': MIME[path.extname(full)] || 'application/octet-stream',
      'cache-control': /\.(webp|woff2|png|mp3)$/.test(full) ? 'max-age=86400' : 'no-cache',
    });
    res.end(buf);
  });
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch (_) { return; }
    if (!msg || typeof msg.t !== 'string') return;
    if (msg.t === 'ping') return;
    try { handle(ws, msg); } catch (e) { console.error('handle error', e); }
  });
  ws.on('close', () => disconnect(ws));
});

setInterval(() => {
  wss.clients.forEach(ws => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    try { ws.ping(); } catch (_) {}
  });
  sweepRooms();
}, 30_000);

server.listen(PORT, () => {
  selfCheck();
  console.log(`사보타주 서버 → http://localhost:${PORT}`);
});
