import { test } from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/tuning.js";
import { createWorld, stepWorld } from "../src/sim/world.js";
import { createEntity, standOn, NO_INPUT } from "../src/sim/entity.js";
import { add, sub, scale, norm, projectOnPlane, dist } from "../src/sim/vec.js";
import { canSee, look } from "../src/sim/bot/senses.js";
import { pickWeapon, shootAt } from "../src/sim/bot/aim.js";
import { createBrain } from "../src/sim/bot/brain.js";

const { TICK, BOT, WEAPON_ORDER, ROCKET } = tuning;

// A world with no pads, pickups or flares in the way, and two players: a "bot" and a "foe".
function duel(body, botDir, foeDir) {
  const w = { ...createWorld({ ...tuning, FLARE: { ...tuning.FLARE, first: Infinity } }, { solo: false }), pads: [] };
  for (const pk of tuning.PICKUPS) w.pickups[pk.id] = { readyAt: Infinity };
  const put = (id, u) => {
    const b = w.system.byId[body], e = createEntity(id, "player", add(w.poses[body].pos, scale(u, b.radius)), u);
    standOn(e, body);
    return (w.entities[id] = e);
  };
  return { w, bot: put("bot", norm(botDir)), foe: put("foe", norm(foeDir)) };
}
const arm = (e, list = WEAPON_ORDER) => {
  e.weapons = [...list];
  for (const k of list) if (tuning.WEAPONS[k].ammo) e.ammo[k] = 99;
};

test("a body blocks sight", () => {
  const far = duel("mid", [0, 1, 0], [0, -1, 0]);
  assert.equal(canSee(far.w, far.bot, far.foe), false, "opposite sides of Mid");
  const near = duel("heavy", [0, 1, 0], [0.3, 1, 0]); // about 7 m apart on the big planet
  assert.equal(canSee(near.w, near.bot, near.foe), true);
  near.foe.alive = false;
  assert.equal(canSee(near.w, near.bot, near.foe), false, "nobody sees the dead");
});

test("no rocket inside its own splash", () => {
  const e = createEntity("e", "player", [0, 0, 0], [0, 1, 0]);
  arm(e);
  assert.notEqual(pickWeapon(e, 5), "rocket");
  assert.ok(5 >= ROCKET.splash, "the case that matters: inside splash + 2");
  assert.equal(pickWeapon(e, 20), "rocket");
  assert.equal(pickWeapon(e, 30), "railgun");
  arm(e, ["pistol", "shotgun"]);
  assert.equal(pickWeapon(e, 10), "shotgun");
  assert.equal(pickWeapon(e, 100), null, "out of every weapon's reach: none");
  arm(e, ["pistol", "rocket"]);
  e.ammo.rocket = 0;
  assert.equal(pickWeapon(e, 20), "pistol", "no ammo, no rocket");
});

// The foe runs side to side across the bot's view, about 10 m off on the heavy planet, flipping every 1.5 s;
// the bot holds the pistol and shoots with shootAt, the brain's own fighting hands.
function strafeRun(secs) {
  const { w, bot, foe } = duel("heavy", [0, 1, 0], [0.45, 1, 0]);
  const brain = createBrain("bot");
  arm(bot, ["pistol"]);
  let hits = 0;
  for (let i = 0; i < secs / TICK; i++) {
    look(w, bot, brain);
    const aim = shootAt(w, bot, foe, brain, TICK);
    const side = Math.floor((i * TICK) / 1.5) % 2 ? 1 : -1;
    stepWorld(w, { bot: { ...NO_INPUT, ...aim }, foe: { ...NO_INPUT, move: [side, 0] } }, TICK);
    hits += w.events.filter((ev) => ev.type === "hit" && ev.by === "bot").length;
    w.events = [];
    foe.health = 100;
  }
  return { hits, shots: bot.shots, bot, foe, w };
}

test("aim like a person: neither perfect nor useless", () => {
  const { hits, shots } = strafeRun(20);
  assert.ok(shots > 20, `${shots} shots`);
  const share = hits / shots;
  assert.ok(share >= 0.2 && share <= 0.85, `hit ${hits} of ${shots} (${(share * 100).toFixed(0)}%)`);
});

test("it waits BOT.react before firing at someone who just came into view", () => {
  const { w, bot, foe } = duel("heavy", [0, 1, 0], [0.3, 1, 0]);
  const brain = createBrain("bot");
  arm(bot, ["pistol"]);
  // Already looking the foe's way, so the reaction, not the turn, holds the shot.
  bot.forward = norm(projectOnPlane(sub(foe.pos, bot.pos), bot.up));
  let firstShot = null;
  for (let i = 0; i < 1 / TICK && firstShot === null; i++) {
    look(w, bot, brain);
    const aim = shootAt(w, bot, foe, brain, TICK);
    if (aim.fire) firstShot = i * TICK;
    stepWorld(w, { bot: { ...NO_INPUT, ...aim } }, TICK);
  }
  assert.ok(firstShot !== null, "it fired within a second");
  assert.ok(firstShot >= BOT.react - 1e-9, `fired after ${firstShot.toFixed(2)} s`);
});

test("it doesn't shoot at someone out of its weapons' reach", () => {
  const { w, bot, foe } = duel("heavy", [0, 1, 0], [0.3, 1, 0]);
  const brain = createBrain("bot");
  arm(bot, ["pistol"]);
  // 100 m straight overhead, in open space: in sight, beyond the pistol.
  foe.pos = add(bot.pos, scale(bot.up, 100));
  foe.groundId = null;
  assert.ok(canSee(w, bot, foe), "in sight");
  for (let i = 0; i < 2 / TICK; i++) {
    look(w, bot, brain);
    const aim = shootAt(w, bot, foe, brain, TICK);
    assert.equal(aim.fire, false, `fired at ${(i * TICK).toFixed(2)} s`);
    bot.forward = norm(projectOnPlane(bot.forward, bot.up));
    Object.assign(bot, { pitch: Math.min(1.55, bot.pitch + aim.pitchDelta) }); // as if it turned to look
    w.t += TICK;
  }
});

test("inside the blade's reach a bot picks it over everything, beyond it never", () => {
  const e = createEntity("e", "player", [0, 0, 0], [0, 1, 0]);
  arm(e);
  assert.equal(pickWeapon(e, 2), "blade");
  assert.equal(pickWeapon(e, 3), "shotgun");
  assert.equal(BOT.bands.blade[1], tuning.WEAPONS.blade.reach, "its band ends at its reach");
  arm(e, ["pistol", "blade"]);
  assert.equal(pickWeapon(e, 4), "pistol");
  assert.equal(pickWeapon(e, 1), "blade");
});

test("a bot swings at someone 2 m off within the arc, after its reaction time", () => {
  const R = tuning.BODIES.find((b) => b.id === "heavy").radius;
  const { w, bot, foe } = duel("heavy", [0, 1, 0], [2 / R, 1, 0]);
  const brain = createBrain("bot");
  arm(bot, ["pistol", "blade"]);
  bot.weapon = "pistol";
  foe.health = 1e9;
  // Held where it stands on the moving planet.
  const rel = sub(foe.pos, w.poses.heavy.pos), hold = { up: [...foe.up], groundId: foe.groundId };
  let asked = false, first = null;
  for (let i = 0; i < 1.5 / TICK; i++) {
    look(w, bot, brain);
    const aim = shootAt(w, bot, foe, brain, TICK);
    if (aim.weapon === "blade") asked = true;
    w.events = [];
    const shots = bot.shots;
    stepWorld(w, { bot: { ...NO_INPUT, ...aim } }, TICK);
    if (bot.shots > shots) {
      assert.equal(bot.weapon, "blade");
      // It swings once the foe is in the arc, so every swing lands.
      assert.ok(w.events.some((ev) => ev.type === "hit" && ev.by === "bot" && ev.weapon === "blade"), `swing at ${i} missed`);
      first ??= i * TICK;
    }
    Object.assign(foe, { ...hold, pos: add(w.poses.heavy.pos, rel), vel: [0, 0, 0] }); // shoves undone
  }
  assert.ok(asked, "asked for the blade while holding the pistol");
  assert.ok(first !== null, "swung within 1.5 s");
  assert.ok(first >= BOT.react - 1e-9, `swung after ${first.toFixed(2)} s`);
});
