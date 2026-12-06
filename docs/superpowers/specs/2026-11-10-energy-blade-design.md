# Energy blade: close combat

## Why

On a small planet or a moon everyone moves fast and aiming is hard, so gunfights there turn into missed
shots. The owner wants a way to win those fights by getting close instead: a glowing energy blade.

## Goals (the owner's)

- **Everyone carries it from the start**, as they carry the pistol. A death or a respawn never takes it away.
- **Used like the guns.** It is weapon 7: key 7 or the wheel draws it, and the left mouse button swings it.
- **3 or 4 hits to kill.** A duel, not a one-hit kill.
- **Just for hitting.** It does not block, deflect or knock back shots.

## Goals (my calls, approved with the summary)

- **Forgiving reach.** A swing hits anyone inside an arc in front of you, about 2.5 m deep, so you only need
  to face roughly towards them. No precise aim.
- **About 2 swings a second.** 4 hits is about 2 s of fighting.
- **No ammo**, like the pistol.
- **Bots use it under the same rules.**
- **Our own look and sound:** a glowing blade in the holder's player colour, a hum while it is drawn, a
  swing sound and a crackle on a hit.

## Non-goals

- Blocking or deflecting shots (the owner said no), parries, combos, a lunge or dash, charged swings.
- A pickup for it, or more than one kind of blade.
- Hitting asteroids, pads or pickups. (My call: a swing that set off a rock 2 m away would kill the
  swinger.)

## Anti-goals

- A copy of a film's weapon: no borrowed name, hilt design, colour scheme or sound. In game it is the
  "Energy blade".
- A blade so strong that guns stop mattering at close range, or so weak it is never worth drawing.
- Anything a bot does with it that a person couldn't (hitting through a body, hitting outside the arc).

## How it works

### The swing (sim)

A new entry in `WEAPONS` (every number in `src/tuning.js`), my starting values:

| | Value | Why |
|---|---|---|
| damage | 30 | 4 hits from 100 health, 3 on someone hurt |
| cooldown | 0.5 s | about 2 swings a second |
| reach | 2.5 m | from your eye to the nearest point of their hit spheres |
| arc | 60 degrees each side of where you look | "face roughly towards them" |
| push | 1 m/s | a light shove away from you, so a hit feels like it lands (same idea as the shotgun's push) |
| ammo | none | |

- `type: "blade"`, alongside `bullet`, `rocket` and `ray`. It goes last in `WEAPON_ORDER` (key 7).
- A swing is instant, like the railgun: at the moment of firing, everyone alive (not the swinger) whose
  hit spheres come within reach of the eye, inside the arc, with no body between the eye and them, takes
  the damage. Everyone in the arc is hit, not just the nearest. (My calls on the geometry: the arc is a full
  3D cone about the view direction, so you can hit someone above or below you mid-jump; the point measured
  is the nearest point of the target's hit spheres (`nearestSphere`), for both reach and angle; "body" means
  planets, moons and the sun, tested with `segmentHit` from the eye to that point; players don't block each
  other, and asteroids are ignored.)
- Switching follows the guns' rules: no draw time, and the one cooldown carries across a switch, so a
  pistol shot then a swing waits out the pistol's cooldown.
- The `hit` event gains the weapon kind, so the client can play the crackle for blade hits only.
- Each target is judged where the swinger saw them (the same lag compensation `rail` uses), so online a
  swing that looked like a hit is a hit.
- A cosmetic world (the browser's online copy) never hurts anyone, as for every other weapon. The server
  decides.
- Kills, assists to falls (`lastHitBy`), the kill feed and scores work as for any hit.
- New players and respawns start with `weapons: ["pistol", "blade"]`, holding the pistol. Running out of
  ammo still hands you the pistol.
- A swing raises the shot counter like any shot, so the existing sound and view code can see it.

### What you see and hear (client)

- **First person:** a hilt from `tools/blender/weapons.py` (added to `weapons.glb`, with a fallback box
  model like the other guns) and a glowing blade in your player colour. A swing sweeps it across the view
  in a short arc instead of the guns' kick. No muzzle flash.
- **Third person and other players:** the same blade in the gun hand, swinging on each of their swings.
- **Sound** (synthesised in `synth.js`, like the rest): a low hum loop while it is drawn (yours quietly in
  your head, others' where they stand), a swing whoosh, and a crackle when a swing hits. `sound_check`
  must still pass, with the hum steady as a loop.
- **HUD:** slot 7, named "Energy blade", no ammo count.

### Bots

- Bots carry it from the start like everyone.
- **They swing when a fight comes to them, and never charge in to use it (the owner's choice).** Their
  fighting distance (`BOT.keep`) and movement are unchanged.
- Inside its reach the blade is their first choice: it goes first in `BOT.prefer`, with a band of 0 to
  its reach, so beyond 2.5 m they pick their guns as now. (My call: otherwise the shotgun's band, which
  starts at 0, would always win and bots would never swing.)
- Their swing goes through the same input record (`weapon`, `fire`) and the same arc test. They swing only
  when their view is within the arc of the target, after their reaction time, as for guns.
- The bot match properties (`tests/botmatch.test.mjs`) must still hold.

### Online

- The weapon list in snapshots grows, so `PROTOCOL` goes to 9 and old pages are told to reload, as before.

## Constraints

Everything in `CLAUDE.md` holds: plain ES modules, every gameplay number in `src/tuning.js` and looks in
`LOOK`, `src/sim/` free of three.js and the DOM, own assets only, brief comments, no em dashes. Property tests
change their numbers, never their property.

## Where it gets built

On a new branch from `bots` (which is not merged yet), because bots must use the blade too. (My call.)

## Left to the builder

- The exact arc test and how the reach meets the hit spheres (the sim already has `nearestSphere`).
- The swing animation's shape and length, the blade's glow and size, the hilt's design (within "our own").
- How the hit crackle tells a blade hit from a gun hit (for example a weapon kind on the `hit` event).
- Fine tuning of the numbers above after a playtest; the owner judges the feel.
