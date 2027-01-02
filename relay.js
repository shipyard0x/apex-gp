// One connection for the games, made of two: a relay close to the players, and our own server as the backup.
// Both carry the same messages, every copy is numbered, and only the first one to arrive counts.
(() => {
  const NEAR = 'wss://game-relay.maaza6111.workers.dev', rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), v => 'abcdefghijkmnpqrstuvwxyz23456789'[v & 31]).join('');
  window.GameSocket = class {
    constructor(home) {
      this.home = home; this.readyState = 0; this.id = rnd(12); this.k = rnd(16); this.room = ''; this.n = 0; this.said = false; this.seen = new Map(); this.P = new Map();
      this.near = ''; this.rtt = 0; this.tries = 0; this.lastHome = 0; this.nearRx = -1e9;
      this.a = this.sock(home, 0); this.tm = setInterval(() => this.tick(), 2000);
    }
    sock(url, near) {
      let w; try { w = new WebSocket(url); } catch { return null; }
      w.onopen = () => { if (this.dead) return w.close(); if (near) { this.tries = 0; this.ping(); } else { if (this.room) this.join(w); if (this.readyState === 0) { this.readyState = 1; this.onopen && this.onopen(); } } };
      w.onmessage = e => { if (!this.dead) this.got(e.data, near, w); };
      w.onclose = () => { if (this.dead || (near ? this.b : this.a) !== w) return; if (near) this.b = null; else this.a = null;
        for (const [id, p] of this.P) if (near ? p.b : p.a) this.gone(id, near);
        if (!this.a && !this.up()) { if (this.room && this.said && (this.h = (this.h || 0) + 1) < 3) setTimeout(() => { if (!this.dead && !this.a) this.a = this.sock(this.home, 0); }, 900); else this.end(); }
        else if (!near) setTimeout(() => { if (!this.dead && !this.a) this.a = this.sock(this.home, 0); }, 1500); };
      return w;
    }
    up() { return !!this.b && this.b.readyState === 1; }
    join(w) { w.send(JSON.stringify({ t: 'join', room: this.room, id: this.id, k: this.k })); }
    dial() { if (!NEAR || this.b || !this.room || this.tries > 5) return; this.tries++; this.b = this.sock(NEAR + '/ws?room=' + this.room + '&id=' + this.id + '&k=' + this.k, 1); }
    ping() { if (this.up()) this.b.send('{"t":"pi","w":' + Math.round(performance.now()) + '}'); }
    tick() { if (this.dead) return; this.dial(); this.ping(); if (this.seen.size > 64) this.seen.clear(); }
    // is everyone reachable through the near relay right now
    isNear() { if (!this.up()) return false; if (!this.P.size) return false; for (const p of this.P.values()) if (!p.b || performance.now() - p.bx > 1500) return false; return true; }
    send(s) {
      let m; try { m = JSON.parse(s); } catch { return; }
      if (m.t === 'join') { this.room = String(m.room).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); this.said = false; if (this.a && this.a.readyState === 1) this.join(this.a); this.dial(); return; }
      const ra = this.a && this.a.readyState === 1;
      if (m.t !== 'st' && m.t !== 'to') { if (ra) this.a.send(s); return; }
      m.d._ = ++this.n; s = JSON.stringify(m);
      const now = performance.now(), ok = this.isNear();
      // one road at full speed, the other only now and then, so a weak phone line is not filled with copies
      let far = this.P.size > 0; for (const p of this.P.values()) if (p.b) far = false;
      if (this.up() && (!far || !ra || m.t === 'to' || now - (this.lastNear || 0) > 700)) { this.lastNear = now; this.b.send(s); }
      if (ra && (!ok || m.t === 'to' || now - this.lastHome > 700)) { this.lastHome = now; this.a.send(s); }
    }
    got(data, near, w) {
      let m; try { m = JSON.parse(data); } catch { return; }
      if (m.t === 'po') { const r = performance.now() - m.w; this.rtt = this.rtt ? this.rtt + (r - this.rtt) * .3 : r; return; }
      if (m.t === 'hello') { if (!near) this.h = 0; if (m.id !== this.id) { if (!near) { this.noNear = 1; } } if (!this.said) { this.said = true; this.out({ t: 'hello', id: m.id }); } return; }
      if (m.t === 'left') return this.gone(String(m.id), near);
      if (m.t === 'st' || m.t === 'to') {
        const id = String(m.id), p = this.P.get(id) || {}; this.P.set(id, p); if (near) { p.b = 1; p.bx = performance.now(); } else p.a = 1;
        const q = m.d && m.d._; if (q > 0) { let S = this.seen.get(id); if (!S) this.seen.set(id, S = new Set()); if (S.has(q)) return; S.add(q); if (S.size > 400) { let k = 200; for (const x of S) { S.delete(x); if (!--k) break; } } delete m.d._; }
      }
      this.out(m);
    }
    gone(id, near) { const p = this.P.get(id); if (!p) return; if (near) p.b = 0; else p.a = 0; if (p.a || p.b) return; this.P.delete(id); setTimeout(() => { if (!this.dead && !this.P.has(id)) { this.seen.delete(id); this.out({ t: 'left', id }); } }, 1200); }
    out(m) { this.onmessage && this.onmessage({ data: JSON.stringify(m) }); }
    end() { if (this.dead) return; this.kill(); this.onclose && this.onclose({}); }
    kill() { this.dead = true; this.readyState = 3; clearInterval(this.tm); for (const w of [this.a, this.b]) try { w && w.close(); } catch {} }
    close() { if (this.dead) return; this.kill(); const f = this.onclose; if (f) setTimeout(() => f({}), 0); }
  };
})();
