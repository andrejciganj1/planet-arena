# Bots: enemies that play like a person

## Why

Alone, the only thing to shoot is the Dummy: it stands on Tiny and takes hits. The owner wants real enemies,
solo and online, that play by the same rules as a person and hunt you across the system. A match with
friends that is short of people should still feel full.

## Goals (the owner's)

- **Same rules as a player.** A bot is a player whose input records come from code instead of the keyboard
  and mouse: the same health, weapons, ammo, jump, booster fuel, hook, pads, pickups and spawns, and it dies
  to everything a player dies to. It never moves, aims or fires except through the input record
  (`move`, `jump`, `boost`, `fire`, `hook`, `zoom`, `weapon`, `yawDelta`, `pitchDelta`).
- **Hunts across planets.** When its target is on another body, it goes there: walking, jumping, boosting,
  hooking and riding launch pads.
- **Free-for-all.** Bots fight everyone, each other included. They do not gang up on humans.
- **Fill up to 4.** Humans plus bots make 4. Solo is you and 3 bots; online with 2 people, 2 bots; with 4 or
  more people, none. A joining person takes a bot's place; a leaving person gets one back.
- **One level, a fair fight.** No difficulty choice yet. Tuned so a decent player wins some fights and loses
  some; the owner's playtest is the judge.
- **Both modes.** Solo runs the bots in the page; online, the server runs them, so everyone fights the same
  ones.
- **Scores count.** Bot kills and deaths go on the scoreboard like anyone's, with a name and a colour.
- **The Dummy goes.** Bots replace it, solo and online.

## How a bot plays (agreed with the owner)

In priority order:

1. **Survive.** Keep out of the sun. On the flare warning (not before: it reacts like a person hearing the
   alarm), get into shade, the same shade rule `sim/flares.js` uses.
2. **Hunt.** Pick a target, usually the nearest one it can reach, and travel to its body. Fire only with a
   clear line of sight (no shooting through bodies). A target that goes out of sight is chased to where it
   was last seen. With nobody seen, roam: likely spawn bodies, pickups.
3. **Gear up.** Take weapons, ammo and health on or near the way. Choose the weapon for the range: shotgun
   close, sniper or railgun far, rockets for splash, minigun and pistol between.
4. **Fight like a person.** A reaction delay before it notices and fires, a limited turn speed, aim
   wobble, imperfect leading of moving targets, and it keeps moving while it shoots.

## Travel

The hard part, and most of the work. The game already has what it needs: `predictLaunch` in `sim/pads.js`
flies a stand-in from a pad with the game's own physics and says which body it lands on. A bot:

- **Walks** to a point on a round, moving, spinning body by steering its view and `move`.
- **Rides pads:** picks a pad on its body whose launch currently lands on the target's body, or on a body
  nearer it, and runs onto it when the window is open (or waits near it when one is due).
- **Jumps and boosts** across when a body is close enough, after testing the move with the same physics
  (a stand-in flown forward, as the pad cue does).
- **Hooks** onto a body in reach to land, steady itself, or close distance, as players do.

Comet rides and other clever routes are welcome but not required.

## What a bot may know

What a person at the screen could know: every player's position while in line of sight (bodies block it),
the pickups, the pads and their cues, the clock and the flare warning once it sounds. Not: anyone behind a
body, or a flare before its warning.

## Constraints

- The project's (CLAUDE.md): plain ES modules, no bundler; every gameplay number in `src/tuning.js` (a new
  `BOT` block); orbits from the clock, fixed 1/60 s tick; brief comments that say why; no em dashes.
- Bot code imports nothing from three.js, the DOM or Node, since both the page and the server run it.
- The same match must play the same way for the same inputs: bot randomness comes from a seeded generator,
  never `Math.random`.
- Bots must not slow things down: the solo page still keeps real time (page check), and the server's tick
  stays cheap with 1 person and 3 bots (`tools/bench.mjs`).

## Non-goals

- Difficulty settings, teams, chat or taunts.
- Learned AI or anything trained.
- Destructible planets (still the owner's v2).

## Anti-goals (would make it a failure even if it works)

- Bots that cheat: perfect aim, firing through planets, knowing what is behind a body.
- Bots that visibly get stuck: running in place, circling a pad forever, standing still.
- Bots that keep dying to the sun, the void or flares, so they are no threat.
- All bots piling on the human.

## Left to the builder

- Bot names (invented, not real people's) and whether a bot is marked as one in the scoreboard or tag.
- How the brain is structured, how often it replans, and how travel picks between routes.
- Where the code lives, as long as the constraints hold.
- Whether the snapshot or protocol needs to change (bump `PROTOCOL` if it does).
- How a disconnected player who may still rejoin counts towards the 4.
- Tests: headless bot-only matches are the natural property tests: bots reach other bodies, land kills on
  each other, rarely die to the sun or void, mostly survive flares, never stay stuck for long. The exact
  thresholds are the builder's to set and tune.
