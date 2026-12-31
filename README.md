# APEX GP — online multiplayer website

A browser motorcycle racing sim (real circuits, weather, Rookie/Pro physics) with online races.
This folder is a complete website: `index.html` (or `public/index.html`) is the game, `server.js` serves it and relays
riders' positions between players over WebSockets (`/ws`). No database, no accounts.

## Run it on your computer (2 minutes)

```bash
npm install
npm start
# open http://localhost:8080
```

Friends on the same Wi-Fi can join at `http://YOUR-PC-IP:8080`.

## Put it online (free options)

**Render.com (easiest)**
1. Push this folder to a GitHub repo.
2. Render → New → Web Service → pick the repo.
3. Build command: `npm install` · Start command: `npm start` · Instance: Free.
4. Open the `https://….onrender.com` URL it gives you. (Free instances sleep when idle — the first load takes ~30 s.)

**Railway / Fly.io / any Docker host** — the included `Dockerfile` works as-is (listens on `$PORT`, default 8080).

**Your own Linux server (e.g. AWS EC2)**
```bash
sudo apt install -y nodejs npm   # Node 18+
npm install && npm install -g pm2
pm2 start server.js --name apex-gp && pm2 save
```
Put nginx (or Caddy) in front for HTTPS. nginx needs WebSocket upgrade headers on `/ws`:
```
location / {
  proxy_pass http://127.0.0.1:8080;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
}
```

## Racing with friends
1. Open the site, type your name, pick a colour, press **Create race**.
2. Press **Copy invite** and send the link (it contains the room code) — or just share the 5-letter code.
3. Friends open the link (or type the code and press **Join**).
4. The host chooses circuit, weather and laps, then presses **Start race**. Everyone is placed on the grid,
   the five lights go out, and a live leaderboard shows positions and gaps.

Up to 16 riders per race. Riders pass through each other (no bike-to-bike collisions). If the host is on a
different circuit, joiners switch to it automatically.

## Notes
- The game loads three.js from cdn.jsdelivr.net, so players need internet access.
- Circuit layouts: f1-circuits by Tomislav Bacinger (MIT licence).
- Bike model: based on "SuperGP v1" by SuperBiker (https://sketchfab.com/3d-models/supergp-v1-7470a25431404034ab7521135eada178), CC BY 4.0, repainted and modified.
- Kart model: based on "Modular Go-kart" by Jungle Jim (https://sketchfab.com/3d-models/modular-go-kart-35ed6acb8016410d9b2a32d41ef2ca54), CC BY 4.0, recoloured and modified.
- Engine sounds are synthesised; players can load their own recordings in the menu.

## Peeche Mat Dekho (peeche.html)

Figures based on "Zombie Woman" and "Zombie Nurse" by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0, changed. Furniture and textures: Poly Haven, CC0. Voices: Kokoro TTS (Apache 2.0). Other new sounds are generated.
