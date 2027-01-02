// APEX GP — static site + multiplayer relay (WebSocket at /ws)
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8080;
const PUB = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;
const HIDDEN = new Set(['/server.js', '/package.json', '/package-lock.json', '/deploy.sh', '/Dockerfile']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.json': 'application/json', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (p === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
  if (p === '/') p = '/index.html';
  if (HIDDEN.has(p) || p.startsWith('/node_modules') || p.split('/').some(x => x.startsWith('.'))) { res.writeHead(404).end('Not found'); return; }
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
    res.writeHead(200, { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': p.startsWith('/assets/') && /[?&]v=/.test(req.url) ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 24 * 1024 });
const rooms = new Map();             // code -> Map(id -> ws)
let nextId = 1;
const MAX_PER_ROOM = 16, MAX_MSGS_PER_SEC = 70;

function leave(ws) {
  if (!ws.room) return;
  const r = rooms.get(ws.room);
  if (r) {
    r.delete(ws.id);
    const out = JSON.stringify({ t: 'left', id: ws.id });
    for (const o of r.values()) if (o.readyState === 1) o.send(out);
    if (!r.size) rooms.delete(ws.room);
  }
  ws.room = null;
}

// short-lived passes for the nearby relay. The real key stays on this server
const TURN = { id: process.env.TURN_KEY_ID || '', tok: process.env.TURN_KEY_API_TOKEN || '', per: new Map(), day: 0 };
setInterval(() => TURN.per.clear(), 36e5); setInterval(() => { TURN.day = 0; }, 864e5);
async function ice(ws) {
  if (!TURN.id || !TURN.tok || Date.now() - (ws.iceAt || 0) < 6e5) return;
  const n = (TURN.per.get(ws.ip) || 0) + 1; TURN.per.set(ws.ip, n);
  if (n > 12 || ++TURN.day > 250) return;
  ws.iceAt = Date.now();
  try {
    const r = await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/' + TURN.id + '/credentials/generate-ice-servers', { method: 'POST', headers: { Authorization: 'Bearer ' + TURN.tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 21600 }), signal: AbortSignal.timeout(5000) });
    if (!r.ok) { console.log('relay pass refused', r.status); return; }
    const j = await r.json(); if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'ice', s: j.iceServers }));
  } catch (e) { console.log('relay pass failed', e.name); }
}

// guessing room codes must be hopeless: few joins per address per minute
const joins = new Map(), MAX_JOINS_PER_MIN = 20, MAX_CONNS_PER_IP = 24;
const ipOf = req => { const a = req.socket.remoteAddress || '', local = a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
  return local && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',').pop().trim() : a; };
setInterval(() => joins.clear(), 60000);

wss.on('connection', (ws, req) => {
  // only pages of this site may talk to it
  try { const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) { ws.close(); return; } } catch { ws.close(); return; }
  ws.ip = ipOf(req);
  let same = 0; for (const o of wss.clients) if (o.ip === ws.ip) same++;
  if (same > MAX_CONNS_PER_IP) { ws.close(); return; }
  ws.id = 'p' + (nextId++).toString(36).padStart(4, '0');
  ws.room = null; ws.alive = true; ws.bucket = MAX_MSGS_PER_SEC; ws.sig = 120; ws.last = null;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', buf => {
    if (ws.bucket + ws.sig <= 0) return;               // simple flood guard
    let m; try { m = JSON.parse(buf); } catch { ws.bucket--; return; }
    if (!m || typeof m !== 'object') { ws.bucket--; return; }
    if (m.t === 'to') {                                // connection set-up between two riders: only the named one gets it, never the room
      if (--ws.sig < 0 || buf.length > 4200 || !ws.room || !m.d || typeof m.d !== 'object') return;
      const o = rooms.get(ws.room).get(String(m.id));
      if (o && o !== ws && o.readyState === 1) o.send(JSON.stringify({ t: 'to', id: ws.id, d: m.d }));
      return;
    }
    if (--ws.bucket < 0) return;
    if (m.t === 'join' && typeof m.room === 'string') {
      const code = m.room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) return;
      const n = (joins.get(ws.ip) || 0) + 1; joins.set(ws.ip, n);
      if (n > MAX_JOINS_PER_MIN) { ws.close(); return; }
      leave(ws);
      let r = rooms.get(code);
      if (!r) { r = new Map(); rooms.set(code, r); }
      // a player keeps the same name tag on both relays; only the one who made it can take it back
      const id = typeof m.id === 'string' && /^[a-z0-9]{10,16}$/.test(m.id) && typeof m.k === 'string' && m.k.length >= 10 ? m.id : '';
      if (id) { const o = r.get(id); if (!o) { ws.id = id; ws.k = m.k; } else if (o.k === m.k) { o.room = null; r.delete(id); o.close(); ws.id = id; ws.k = m.k; } }
      if (r.size >= MAX_PER_ROOM) { ws.send(JSON.stringify({ t: 'full' })); return; }
      r.set(ws.id, ws); ws.room = code;
      ws.send(JSON.stringify({ t: 'hello', id: ws.id }));
      for (const [id, o] of r) if (o !== ws && o.last) ws.send(JSON.stringify({ t: 'st', id, d: o.last }));
    } else if (m.t === 'ice' && ws.room && ws.room.startsWith('SC')) {
      ice(ws);
    } else if (m.t === 'stat' && ws.room && typeof m.s === 'string') {
      // connection health in plain numbers: no address, no name, no room code
      const n = Date.now(); if (n - (ws.statAt || 0) > 9000) { ws.statAt = n; console.log('stat ' + m.s.replace(/[^\w ./-]/g, '').slice(0, 90)); }
    } else if (m.t === 'st' && ws.room && m.d && typeof m.d === 'object') {
      ws.last = m.d;
      const out = JSON.stringify({ t: 'st', id: ws.id, d: m.d });
      for (const o of rooms.get(ws.room).values()) if (o !== ws && o.readyState === 1) o.send(out);
    }
  });
  ws.on('close', () => leave(ws));
});

setInterval(() => { for (const ws of wss.clients) { ws.bucket = MAX_MSGS_PER_SEC; ws.sig = 120; } }, 1000);
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
}, 15000);

server.listen(PORT, () => console.log(`APEX GP running on http://localhost:${PORT}`));
