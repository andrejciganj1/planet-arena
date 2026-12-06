# Energy Blade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every player, bots included, carries an energy blade as weapon 7: a close swing that hits anyone in a 2.5 m arc in front for 30 damage.

**Architecture:** A new weapon type `blade` in `src/sim/weapons.js`, judged instantly at the swing like the railgun (with the same lag compensation), started with by every entity. Bots choose it first inside its reach and never charge in. The client adds a hilt to `weapons.glb`, a glowing beam in the holder's colour, a swing pose in place of the kick, and three synthesised sounds.

**Tech Stack:** Plain ES modules, three@0.160.0, Node 22 `node:test`, Blender (headless) for the hilt, Web Audio synthesis.

**Spec:** `docs/superpowers/specs/2026-11-10-energy-blade-design.md`

## Global Constraints

- Every gameplay number in `src/tuning.js`; looks-only numbers in `LOOK`; sound numbers in `SOUND`.
- `src/sim/` imports nothing from three.js or the DOM; `src/net/` no DOM or Node-only APIs.
- When a property test fails, change the numbers, never the test's property.
- Own assets only. In game the weapon is the "Energy blade". No film names, hilt designs or sounds.
- Docs and comments: brief, explain why; no em dashes.
- Tests: `node --test 'tests/*.test.mjs'` (quoted glob).
- Commits: `git -c user.email=127835925+andrejciganj1@users.noreply.github.com commit`, message ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Branch `blade` (from `bots`). No push, merge or deploy.

## Review Focus

1. Online, a swing at a moving target must be judged where the swinger saw it (lag), or close fights feel broken. Test in Task 1.
2. The browser's cosmetic world must never hurt or shove anyone on a swing; only the server decides. Test in Task 1.
3. A respawn must give the blade back; a pistol shot then an instant switch and swing waits out the pistol's cooldown. Tests in Task 1.
4. A bot 3 m or more from its target must never pick the blade, and with the blade in hand at 2 m must not step closer. Tests in Task 3.
5. Code that loops over `WEAPON_ORDER` or reads `spec.speed`, `ammo`, kick or flash tables (bot aim, HUD, look check, gun pose, flash) must cope with a weapon that has no speed, ammo, kick or flash. Tests in Tasks 2 to 4; `look_check` in Task 6.

---

### Task 1: The swing (sim)

**Files:**
- Modify: `src/tuning.js` (WEAPONS, WEAPON_ORDER and its comment)
- Modify: `src/sim/entity.js` (createEntity's starting weapons and the comment)
- Modify: `src/sim/weapons.js` (fire, a new `swing`, `hurt` gains a weapon kind)
- Test: `tests/weapons.test.mjs`, `tests/lag.test.mjs`

**Interfaces:**
- Produces: `WEAPONS.blade = { type: "blade", damage: 30, cooldown: 0.5, reach: 2.5, arc: 60, push: 1, spread: 0, ammo: null }` (arc in degrees each side of the view, like `spread`); `WEAPON_ORDER` ends with `"blade"`; `createEntity` gives `weapons: ["pistol", "blade"]`, `weapon: "pistol"`; every `hit` event carries `weapon` (the kind: `"blade"`, `"railgun"`, a projectile's `kind`, or `"rocket"`/`null` for blasts; only `"blade"` is relied on).
- A swing raises `e.shots` and sets `e.cooldown` like any shot.

- [ ] **Step 1: Write the failing tests** in `tests/weapons.test.mjs` (use the file's `createWorld`/`put`/`park` helpers; place the swinger `a` on Mid, facing `forward`, the target `b` at the stated distance from a's eye to b's nearest hit-sphere surface, alive, on the same body):

```js
test("everyone starts and respawns with the pistol in hand and the blade carried", ...)
  // createEntity(...).weapons deep-equals ["pistol", "blade"], weapon "pistol"; after a death and the respawn, the same.
test("a swing hits someone 2 m in front for 30 and shoves them away", ...)
  // b.health === 100 - 30; one hit event { id: b.id, by: a.id, damage: 30, weapon: "blade" };
  // b is ungrounded and its velocity has a component > 0.5 m/s along (b - a's eye).
test("a swing misses someone 3 m off, and someone 2 m away but 70 degrees to the side", ...)
test("a swing reaches someone 50 degrees to the side and someone 1.5 m above, mid-jump", ...)
test("one swing hits everyone in the arc", ...)            // two targets at 1.5 m and 2 m, both take 30
test("a swing doesn't hit through a body", ...)            // tiny body between eye and target (as the railgun test does)
test("a swing never hurts the swinger, a dead player, or an asteroid", ...)
  // a rock 2 m in front stays in world.asteroids; a dead target in reach takes nothing
test("four swings kill from full health, 0.5 s apart", ...)
  // fire every tick for 1.6 s: exactly 4 hits; b dead after the 4th, which lands at >= 1.5 s
test("switching from the pistol to the blade keeps the pistol's cooldown", ...)
  // fire the pistol, set weapon "blade" the same tick: fire returns false until 0.35 s have passed
test("a cosmetic world's swing hurts and shoves nobody", ...)  // world.cosmetic = true: health and vel unchanged
```

And in `tests/lag.test.mjs`, following the railgun test there:

```js
test("a swing where the swinger saw a moving target hits with the swinger's lag, and misses without it", ...)
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/weapons.test.mjs tests/lag.test.mjs`
Expected: the new tests FAIL (no `blade` in WEAPONS, weapons is `["pistol"]`); the old ones pass.

- [ ] **Step 3: Implement**

In `fire`, `spec.type === "blade"` calls `swing(world, e, eye, viewDir(e), spec, lag)` before the cooldown and shot count are set. `swing` is a module function in `weapons.js`; the test it applies to each alive entity `o !== e`, seen at `seenPose(world, o, lag)`:

```
for each hit sphere [c, r] of o (hitSpheres(s.pos, s.up)):
  d = dist(eye, c)
  in reach:  max(0, d - r) <= spec.reach
  in arc:    angle(dir, c - eye) - asin(min(1, r / d)) <= spec.arc in radians   (d <= r counts as in arc)
  clear:     segmentHit(system, poses, eye, nearest) is null, nearest = eye + (c - eye) * max(0, d - r) / d
o is hit when any sphere passes all three.
```

Each hit `o` gets `hurt(world, o, spec.damage, e.id, eye, "blade")` and, unless `world.cosmetic`, `unground(world, o)` then a push of `spec.push` m/s along `norm(nearestSphere(eye, o.pos, o.up).centre - eye)`. `hurt` gains a last parameter `weapon = null` that goes on its event; pass the kind from `rail` (`"railgun"`), `stepProjectiles` (`p.kind`) and `explode` (`"rocket"` for a rocket's id, else `null`). Asteroids are not tested.

Update the comments: the `createEntity` one ("the pistol only") and `WEAPON_ORDER`'s ("Keys 1 to 7").

- [ ] **Step 4: Run the whole suite**

Run: `node --test 'tests/*.test.mjs'`
Expected: all pass. Tests that asserted `weapons` deep-equals `["pistol"]`, or counted `WEAPON_ORDER` as 6, are updated to the new start (that is the rule changing, not a property); say which in the commit message.

- [ ] **Step 5: Commit**

```bash
git add src/tuning.js src/sim/entity.js src/sim/weapons.js tests/
git commit -m "Everyone carries an energy blade: a 2.5 m swing for 30"
```

### Task 2: Controls, HUD and protocol

**Files:**
- Modify: `src/client/input.js` (Digit7), `src/client/hud.js` (name, help text), `src/net/protocol.js` (PROTOCOL 9)
- Test: `tests/input.test.mjs`, `tests/hud.test.mjs`, `tests/protocol.test.mjs`

**Interfaces:**
- Consumes: `WEAPON_ORDER` ending in `"blade"`, `WEAPONS.blade.ammo === null` (Task 1).
- Produces: `export function weaponLabel(weapon, ammo, WEAPONS)` in `hud.js`, returning the name plus `" <rounds>"` for a weapon with ammo (the HUD's bottom line uses it).

- [ ] **Step 1: Write the failing tests**

```js
// input.test.mjs
test("7 picks the blade", ...)   // onKey("Digit7", true); the next input record has weapon "blade"
// hud.test.mjs
test("weaponLabel names the blade with no ammo count, and a gun with its rounds", ...)
  // weaponLabel("blade", {}, WEAPONS) === "Energy blade"; weaponLabel("shotgun", { shotgun: 8 }, WEAPONS) === "Shotgun 8"
// protocol.test.mjs: "PROTOCOL is 8" becomes "PROTOCOL is 9"; add to cleanInput's test that weapon "blade" is kept.
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/input.test.mjs tests/hud.test.mjs tests/protocol.test.mjs`
Expected: FAIL on Digit7, weaponLabel (not exported) and PROTOCOL.

- [ ] **Step 3: Implement** the key range `[1-7]`, `NAMES.blade = "Energy blade"`, `weaponLabel`, the help line "1 to 7 / wheel weapons", and `PROTOCOL = 9` with "(9: the energy blade)" in its comment.

- [ ] **Step 4: Run the whole suite**

Run: `node --test 'tests/*.test.mjs'`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/client/input.js src/client/hud.js src/net/protocol.js tests/
git commit -m "Key 7 draws the blade; the HUD names it; protocol 9"
```

### Task 3: Bots swing when a fight comes to them

**Files:**
- Modify: `src/tuning.js` (BOT.bands, BOT.prefer, the BOT comment)
- Modify: `src/sim/bot/aim.js` (pickWeapon, aimAt, shootAt)
- Test: `tests/botaim.test.mjs`, `tests/bots.test.mjs`

**Interfaces:**
- Consumes: `WEAPONS.blade` (Task 1).
- Produces: `BOT.bands.blade = [0, 2.5]` (its upper end equal to `WEAPONS.blade.reach`), `BOT.prefer` starting with `"blade"`.

- [ ] **Step 1: Write the failing tests**

```js
// botaim.test.mjs
test("inside the blade's reach a bot picks it over everything, beyond it never", ...)
  // arm with every weapon: pickWeapon(e, 2) === "blade"; pickWeapon(e, 3) === "shotgun"; with ["pistol", "blade"] only, pickWeapon(e, 4) === "pistol"
test("a bot swings at someone 2 m off within the arc, after its reaction time", ...)
  // shootAt: weapon "blade" asked for while holding the pistol; once held, fire true only after BOT.react s in sight
  // and with the target inside WEAPONS.blade.arc of its view (not BOT.fireCone)
// bots.test.mjs
test("a bot with the blade in hand doesn't step towards someone 2 m off", ...)
  // thinkBot's move, projected on the line to the target, is <= 0 (it holds or backs off, as BOT.keep says)
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/botaim.test.mjs tests/bots.test.mjs`
Expected: FAIL (no blade band).

- [ ] **Step 3: Implement**

`pickWeapon` skips a weapon by its `ammo` spec (`WEAPONS[w].ammo && !(e.ammo[w] > 0)`), not by the name `"pistol"`. `aimAt` treats a blade like the ray: no flight time, no lift. `shootAt` fires a blade when `aimError(e, dir) < WEAPONS.blade.arc` in radians (a person swings without lining up); guns keep `BOT.fireCone`. Add `blade` to the BOT comment's list of bands.

- [ ] **Step 4: Run the whole suite, the bot match included**

Run: `node --test 'tests/*.test.mjs'`
Expected: all pass, `botmatch.test.mjs` among them. If a match property fails, tune the numbers in `BOT`/`WEAPONS.blade`, never the property.

- [ ] **Step 5: Commit**

```bash
git add src/tuning.js src/sim/bot/aim.js tests/
git commit -m "Bots swing the blade when someone comes within reach"
```

### Task 4: How the blade looks

**Files:**
- Modify: `tools/blender/weapons.py` (GUNS["blade"], COLORS), regenerate `assets/models/weapons.glb`
- Modify: `src/tuning.js` (`LOOK.weapons.colors.blade`, a new `LOOK.weapons.blade`)
- Modify: `src/client/look/gunpose.js` (bladePose, viewGun), `src/client/look/weapons.js` (beam, paint, fallback hilt, no flash), `src/client/look/aliens.js` (swing and colour in a figure's hand), `src/client/render.js` (holder rotation, paint the view blade)
- Test: `tests/look.test.mjs`

**Interfaces:**
- Consumes: `WEAPON_ORDER` with `"blade"` (Task 1).
- Produces: `LOOK.weapons.blade = { length, radius, glow, rest: [pitch, yaw, roll], swing: { time, from: [pitch, yaw, roll], to: [pitch, yaw, roll] } }` (radians, s, m at first-person size; values the builder's); `export function bladePose(since, cfg = LOOK.weapons.blade)` returning `{ pitch, yaw, roll }`: `rest` before any swing or once `since >= swing.time`, else eased from `from` to `to`; `viewGun(weapon, since)` returns `{ pos, pitch, yaw, roll, scale }`, the blade's from `bladePose`, a gun's with yaw and roll 0 as now; the blade model's `userData.paint(colour)` sets its beam's colour.

- [ ] **Step 1: Write the failing tests** in `tests/look.test.mjs`

```js
test("the blade rests until a swing, sweeps from `from` to `to`, then rests again", ...)
  // bladePose(Infinity) and bladePose(swing.time) equal rest; bladePose(0) equals from; at time / 2 each angle lies between from and to
test("viewGun gives the blade its swing and a gun its kick, with no yaw or roll", ...)
  // viewGun("blade", 0) matches bladePose(0); viewGun("pistol", 0).yaw === 0 and roll === 0, pitch > 0 (the kick)
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/look.test.mjs`
Expected: FAIL (bladePose not exported).

- [ ] **Step 3: Implement**

- `weapons.py`: a hilt about 0.26 m long along -z, grip at the origin, our own design (ribbed grip, an emitter collar, an accent strip in `blade_accent`); `muzzle` at the emitter's front face, where the beam starts. Regenerate with `blender -b -P tools/blender/weapons.py -- --out assets/models/weapons.glb`.
- `weapons.js`: one `bladeBeam()` (a thin bright core and a wider additive glow, `LOOK.weapons.blade.length` along -z from the muzzle), attached to the blade in both `weaponModels()` (whose fallback hilt is a box) and `weaponSet()`, with `userData.paint(colour)`. `showFlash` shows nothing for a gun with no `LOOK.weapons.flash.size` entry.
- `render.js`: `holder.rotation.set(at.pitch, at.yaw, at.roll)`; paint the view blade with your player colour.
- `aliens.js` `styleFigure`: the blade in a hand turns by `bladePose(shot.since)` and is painted with the figure's colour.

- [ ] **Step 4: Run the suite and look**

Run: `node --test 'tests/*.test.mjs'`, then with the static server running, the look check with the pattern `'blade'`.
Expected: all pass; look check prints `OK` and its `fp-blade`, `fp-blade-fire` and `hold-blade` screenshots show the hilt, a glowing beam in the player's colour, and a swing. Read the screenshots.

- [ ] **Step 5: Commit**

```bash
git add tools/blender/weapons.py assets/models/weapons.glb src/ tests/look.test.mjs
git commit -m "The blade: a hilt, a beam in your colour, a swing in view and in hand"
```

### Task 5: How the blade sounds

**Files:**
- Modify: `src/client/synth.js` (RECIPES, LOOPS), `src/client/sounds.js` (SOUNDS, director), `src/tuning.js` (SOUND.humOwn)
- Test: `tests/sounds.test.mjs`

**Interfaces:**
- Consumes: `hit` events with `weapon` (Task 1), the shot counter.
- Produces: sounds `"blade"` (the swing whoosh, played from the shot counter by the existing gun-name rule), `"bladeHit"` (a crackle), `"bladeHum"` (a loop); `SOUND.humOwn` (gain of your own hum, 0.5 to start).

- [ ] **Step 1: Write the failing tests** in `tests/sounds.test.mjs`

```js
test("a swing whooshes once, and a blade hit crackles where the victim is", ...)
  // the shot count rising by one with weapon "blade" gives one "blade"; a hit event { weapon: "blade" } on another gives "bladeHit" at their position, as well as your "ding"
test("a drawn blade hums: yours in your head and quieter, another's where they stand; not when dead or put away", ...)
```

Update "the list of sounds is the one Task 3 makes recipes for" with the three new names.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/sounds.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement** the three recipes in the style of the others (whoosh: a short band-passed noise sweep; crackle: short bursts of bright noise over a falling tone; hum: a steady low tone with a slow shimmer, steady as a loop), `bladeHum` in `LOOPS`, and in the director: `bladeHit` on a blade hit event at the victim; the loop `blade:<id>` while alive with the blade in hand, `gain: SOUND.humOwn` on yours.

- [ ] **Step 4: Run the suite and the sound check**

Run: `node --test 'tests/*.test.mjs'`, then with the static server running, the sound check.
Expected: all pass; the sound check prints `OK` with the three new rows (audible, unclipped, short; the hum steady and stopping).

- [ ] **Step 5: Commit**

```bash
git add src/client/synth.js src/client/sounds.js src/tuning.js tests/sounds.test.mjs
git commit -m "The blade hums, whooshes and crackles on a hit"
```

### Task 6: Docs and whole-game checks

**Files:**
- Modify: `README.md`, `CLAUDE.md` (controls: "1 to 7 weapons (pistol, shotgun, rocket launcher, minigun, sniper rifle, railgun, energy blade)")

- [ ] **Step 1: Update the docs** wherever the controls or weapons are listed.
- [ ] **Step 2: Run every check** with both servers running: the suite; the page check; the net check; the full look check; the sound check; `node tools/bench.mjs`.
Expected: suite all pass; each check prints `OK`; the bench's 1 player and 3 bots mean stays under 1 ms.
- [ ] **Step 3: Commit**

```bash
git add README.md CLAUDE.md
git commit -m "Docs: weapon 7, the energy blade"
```
