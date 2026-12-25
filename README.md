# Tow Truck Tycoon

![Tow Truck Tycoon](client/public/art/art5.webp)

Eight players. One city. Build the biggest towing empire. A Tiny Mana Studios game.

Drive a tow truck through Costa Brava, a fictional Southern California city. Take calls, hook up vehicles, get paid, then grow into a fleet with employees, contracts, yards and rivals. It plays on phones (portrait or landscape), desktop browsers and controllers. No install, no accounts, no pay-to-win.

## Run it

You need Node.js 22.13 or newer.

```bash
npm install
npm run dev          # the game at http://localhost:5173, full offline play
```

For multiplayer on your own machine, build once and start the server. It serves the game too:

```bash
npm run build && npm run build:server && npm start   # http://localhost:8080
```

Phones on the same Wi-Fi can open `http://<your computer's address>:8080`.

## Put it online

**Offline game only.** Upload the `dist` folder from `npm run build` to any static host. It uses relative paths, so a sub-folder is fine.

**With multiplayer.** Any host that runs a Docker container with a persistent disk will do. The `Dockerfile` runs the server and the game together on port 8080 and keeps rooms in `/data`. Players just open the address.

**Game and server on different hosts.** Build the client with the server's address:

```bash
VITE_SERVER_URL=wss://tow-server.example.com npm run build
```

| Server setting | Default | What it does |
|---|---|---|
| `PORT` | 8080 | Port to listen on |
| `DATABASE_FILE` | `tow.db` | SQLite file with saved rooms |
| `ALLOWED_ORIGINS` | anyone | Comma-separated sites allowed to connect |
| `MAX_ROOMS` | 24 | Cities running at once |
| `STATIC_DIR` | `dist` | Built client to serve |

## Controls

| | Touch | Keyboard | Controller |
|---|---|---|---|
| Steer | Slide pad or buttons | A D or arrows | Left stick |
| Gas, brake and reverse | Pedals | W S or arrows | RT, LT |
| Drift | Drift button | Space | B |
| Action (hook up, drop off, fuel) | Yellow button | E | A |
| Auto line-up | Button by the vehicle | F | RB |
| Accept the shown call | Tap Accept | Q | LB |
| Tablet, map | Top right, minimap | T, M | Back |
| Horn, beacons, camera | Right side | H, L, C | X, d-pad up, Y |
| Back on the road | Pause menu | R | D-pad down |

## Tests

```bash
npm run typecheck
npm test              # simulation rules and a live server, 26 tests
npm run build && CHROME=/path/to/chrome npm run test:browser   # plays the game in a real browser
```

More: [game design](GAME_DESIGN.md), [architecture](ARCHITECTURE.md), [roadmap and known gaps](ROADMAP.md), [test plan](TEST_PLAN.md), [assets](ASSET_MANIFEST.md).
