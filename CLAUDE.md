# Planet Arena

A physics arena shooter across a small solar system, in the browser. Spec:
`docs/superpowers/specs/2026-10-25-planet-arena-design.md`.

- Run: `python3 -I tools/serve.py 8100`, open `http://localhost:8100`.
- Tests: `node --test 'tests/*.test.mjs'` (Node 22; the glob is quoted so Node expands it).
- Online server: `node server/server.js` (port 8787; `cd server && npm install` once). Open
  `http://localhost:8100/?server=ws://localhost:8787`.
- Page check (server running): `NODE_PATH=$(dirname $(find ~/.npm/_npx -maxdepth 3 -path '*node_modules/playwright' | head -1)) node tools/page_check.cjs "http://localhost:8100/?debug" shots/start.png`
  prints `OK` when the page has no errors and the clock keeps real time. `?view=x,y,z,tx,ty,tz` fixes a free
  camera for screenshots; `?debug` exposes `window.game = { world, audio, renderer }`; `?debug&at=T` stands the
  match clock still at T s (solo); `?debug&nosky` skips painting the sky; `?debug&quality=N` holds quality
  level N (0 lowest), and `window.game.renderer.stats()` gives the level, draw calls and triangles. `?bots=N` (0 to 3)
  sets how many bots join solo (by default they fill the match to 4).
- Two-browser check (both servers running): `NODE_PATH=$(dirname $(find ~/.npm/_npx -maxdepth 3 -path '*node_modules/playwright' | head -1)) node tools/net_check.cjs "http://localhost:8100/?server=ws://localhost:8787&debug" shots`
  prints `OK` when two players see each other and two bots filling the match, and both clocks keep real time.
- Sound check (static server running): `NODE_PATH=$(dirname $(find ~/.npm/_npx -maxdepth 3 -path '*node_modules/playwright' | head -1)) node tools/sound_check.cjs "http://localhost:8100/sounds.html"`
  prints each sound's level and length and `OK` when all are audible, unclipped and short (loops steady).
  `http://localhost:8100/sounds.html` plays each sound by hand.
- Look check (static server running): `NODE_PATH=$(dirname $(find ~/.npm/_npx -maxdepth 3 -path '*node_modules/playwright' | head -1)) node tools/look_check.cjs "http://localhost:8100/" shots/look ['view pattern']`
  screenshots every view with the clock still, measures night contrast, times each quality level at 1080p (2x screen),
  runs a 4x CPU-throttled game (must drop a level within 10 s and stay) and sums asset bytes; prints `OK`.
  The pattern (a regex on view names, e.g. `'pickup|belt'`, or `throttled`) takes only those parts.
- Models: `blender -b -P tools/blender/alien.py -- --body 0.4 0.4 --head 1.25 0.55 --out assets/models/alien.glb`,
  `blender -b -P tools/blender/weapons.py -- --out assets/models/weapons.glb`,
  `blender -b -P tools/blender/props.py -- --out assets/models/props.glb` (deterministic; `--body`/`--head` are
  `PLAYER.hit`). Planets, sun and sky are painted by shaders at load, no image files.
- Controls: click to capture the mouse; mouse look, WASD move, space jump (held in the air: booster),
  left mouse fire, right mouse hook (held), 1 to 7 weapons (pistol, shotgun, rocket launcher, minigun, sniper
  rifle, railgun, energy blade), wheel cycles held weapons, Shift zooms the sniper rifle, V third person, O shows or hides orbit lines, P pad cues, M sound on or off, H the hit sound.

## Constraints

- Desktop browser from a link, no install; keyboard and mouse.
- Plain ES modules, three@0.187.0 from the import map in `index.html`; no bundler, no npm dependencies in
  the page. The server in `server/` may use `ws`. Local checks may use Playwright through `npx`.
- Every gameplay number lives in `src/tuning.js`. When a property test fails, change the numbers, never
  the test's property.
- `src/sim/` imports nothing from three.js or the DOM, so a server can run the same code later.
  `src/client/` draws the world and turns keyboard and mouse into input records.
- `src/net/` is shared by the browser and the server: no three.js, no DOM, no Node-only APIs.
- Orbits are scripted from the match clock, never simulated. Fixed tick 1/60 s.
- Stylised and rich, Freelancer-like; own assets only. Looks-only numbers live in `LOOK` in `src/tuning.js`.
- Docs and comments: brief, explain why; no em dashes.
