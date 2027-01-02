// Small game relay that runs close to the players. It passes messages between people in the same room and keeps nothing.
import { DurableObject } from 'cloudflare:workers';
const SITES = new Set(['https://18-219-6-7.sslip.io', 'http://18.219.6.7']);
const PLACES = ['me', 'apac', 'apac-se', 'apac-ne', 'weur', 'eeur', 'afr', 'oc'], HOME = 'apac';
const MAX = 16, PER_SEC = 90;
export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname !== '/ws') return new Response('ok');
    if (!SITES.has(req.headers.get('Origin') || '')) return new Response('no', { status: 403 });
    if ((req.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('no', { status: 426 });
    const room = (u.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (room.length < 4) return new Response('no', { status: 400 });
    const at = PLACES.includes(u.searchParams.get('at')) ? u.searchParams.get('at') : HOME;
    return env.ROOM.get(env.ROOM.idFromName(at + ':' + room), { locationHint: at }).fetch(req);
  }
};
export class Room extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.P = new Map(); }
  async fetch(req) {
    const u = new URL(req.url), id = (u.searchParams.get('id') || '').replace(/[^a-z0-9]/g, '').slice(0, 16), k = (u.searchParams.get('k') || '').slice(0, 24);
    if (id.length < 8 || k.length < 8) return new Response('no', { status: 400 });
    const old = this.P.get(id);
    if (old && old.k !== k) return new Response('no', { status: 409 });
    if (!old && this.P.size >= MAX) return new Response('full', { status: 429 });
    if (old) { this.P.delete(id); try { old.ws.close(4001, 'replaced'); } catch {} }
    const [a, ws] = Object.values(new WebSocketPair()); ws.accept();
    const p = { ws, k, last: null, n: 0, at: 0, seen: Date.now() }; this.P.set(id, p);
    ws.send(JSON.stringify({ t: 'hello', id }));
    for (const [o, q] of this.P) if (o !== id && q.last) ws.send(JSON.stringify({ t: 'st', id: o, d: q.last }));
    const bye = () => { if (this.P.get(id) !== p) return; this.P.delete(id); this.all(id, JSON.stringify({ t: 'left', id })); };
    ws.addEventListener('message', e => {
      const now = Date.now(); if (now - p.at > 1000) { p.at = now; p.n = 0; }
      if (++p.n > PER_SEC * (now - p.seen < 5000 ? 2 : 1) || typeof e.data !== 'string' || e.data.length > 24576) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'pi') return ws.send('{"t":"po","w":' + (+m.w || 0) + '}');
      if (!m.d || typeof m.d !== 'object') return;
      if (m.t === 'to') { const o = this.P.get(String(m.id)); if (o && o !== p) try { o.ws.send(JSON.stringify({ t: 'to', id, d: m.d })); } catch {} }
      else if (m.t === 'st') { p.last = m.d; this.all(id, JSON.stringify({ t: 'st', id, d: m.d })); }
    });
    ws.addEventListener('close', bye); ws.addEventListener('error', bye);
    return new Response(null, { status: 101, webSocket: a });
  }
  all(from, s) { for (const [id, p] of this.P) if (id !== from) try { p.ws.send(s); } catch {} }
}
