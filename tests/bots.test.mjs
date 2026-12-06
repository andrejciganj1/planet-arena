import { test } from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/tuning.js";
import { createWorld, stepWorld, addPlayer, removePlayer, addBot } from "../src/sim/world.js";
import { explode } from "../src/sim/weapons.js";
import { hitCentre, createEntity, standOn } from "../src/sim/entity.js";
import { add, scale, norm, anyPerpendicular, dot, cross, projectOnPlane } from "../src/sim/vec.js";
import { snapshot } from "../src/net/protocol.js";
import { thinkBot, createBrain } from "../src/sim/bot/brain.js";
import { canSee } from "../src/sim/bot/senses.js";
import { flareAt } from "../src/sim/flares.js";
import { posesAt } from "../src/sim/system.js";
import { sub } from "../src/sim/vec.js";

const { TICK, COLOURS, BOT, WEAPON_ORDER, WEAPONS } = tuning;

const botIds = (w) => Object.keys(w.players).filter((id) => w.players[id].bot);

test("solo fills to 4 with 3 bots; fill 0 has none", () => {
  const w = createWorld(tuning, { fill: 4 });
  const bots = botIds(w);
  assert.equal(bots.length, 3);
  for (const id of bots) {
    assert.equal(w.entities[id].kind, "player");
    assert.ok(w.brains[id], `${id} has a brain`);
  }
  const plain = createWorld(tuning);
  assert.deepEqual(Object.keys(plain.players), ["player"]);
  assert.equal(plain.entities.dummy, undefined);
});

test("online: people take bots' places and give them back", () => {
  const w = createWorld(tuning, { solo: false, fill: 4 });
  const count = () => botIds(w).length;
  assert.equal(count(), 4);
  addPlayer(w, "p1", { name: "A", colour: COLOURS[1] });
  assert.equal(count(), 3);
  addPlayer(w, "p2", { name: "B", colour: COLOURS[2] });
  assert.equal(count(), 2);
  for (const id of ["p3", "p4", "p5"]) addPlayer(w, id, { name: id, colour: COLOURS[3] });
  assert.equal(count(), 0);
  removePlayer(w, "p5");
  removePlayer(w, "p4");
  assert.equal(count(), 1);
  assert.equal(Object.keys(w.players).length, 4);
});

test("the last bot added leaves first, with its score and brain", () => {
  const w = createWorld(tuning, { solo: false, fill: 4 });
  const before = botIds(w);
  const last = before.at(-1);
  addPlayer(w, "p1", { name: "A", colour: COLOURS[1] });
  assert.deepEqual(botIds(w), before.slice(0, -1));
  assert.equal(w.entities[last], undefined);
  assert.equal(w.scores[last], undefined);
  assert.equal(w.brains[last], undefined);
  // A bot that comes back is a new one: ids are never reused.
  removePlayer(w, "p1");
  const back = botIds(w).at(-1);
  assert.ok(!before.includes(back), `${back} is new`);
});

test("bot names are unique and never a person's", () => {
  const w = createWorld(tuning, { solo: false });
  addPlayer(w, "p1", { name: BOT.names[0], colour: COLOURS[1] });
  const fill = createWorld(tuning, { solo: false, fill: 4 });
  // Bots take colours from the end of the list, so a newcomer's usual first colour is free.
  addPlayer(fill, "p1", { name: BOT.names[0], colour: COLOURS[1] });
  const names = Object.values(fill.players).map((p) => p.name);
  assert.equal(new Set(names).size, names.length, names.join());
  // The bot that held the person's name before they joined is the one that left, or it was renamed: either
  // way no two players share it.
  assert.equal(names.filter((n) => n === BOT.names[0]).length, 1);
  const colours = Object.values(fill.players).map((p) => p.colour);
  assert.equal(new Set(colours).size, colours.length);
});

test("bots score like players: a kill on a bot counts", () => {
  const w = { ...createWorld(tuning, { solo: false, fill: 4 }), pads: [] };
  addPlayer(w, "p1", { name: "A", colour: COLOURS[1] });
  const id = botIds(w)[0], b = w.entities[id];
  b.health = 10;
  explode(w, add(hitCentre(b), [0.5, 0, 0]), "p1");
  stepWorld(w, {}, TICK);
  const death = w.events.find((x) => x.type === "death" && x.id === id);
  assert.ok(death, "the bot died");
  assert.equal(death.by, "p1");
  assert.equal(w.scores.p1.kills, 1);
  assert.equal(w.scores[id].deaths, 1);
});

test("snapshot marks bots", () => {
  const w = createWorld(tuning, { solo: false, fill: 4 });
  addPlayer(w, "p1", { name: "A", colour: COLOURS[1] });
  const snap = snapshot(w, { ack: 0, slack: 0, events: [] });
  assert.equal(botIds(w).length, 3);
  for (const id of botIds(w)) assert.equal(snap.players[id].bot, true);
  assert.equal(snap.players.p1.bot, undefined);
});

// An online world with no flares, pads or pickups, and no bots until a test adds them.
function arena() {
  const w = { ...createWorld({ ...tuning, FLARE: { ...tuning.FLARE, first: Infinity } }, { solo: false }), pads: [] };
  for (const pk of tuning.PICKUPS) w.pickups[pk.id] = { readyAt: Infinity };
  return w;
}
// e moved to stand on `body` where u points, everything held.
function put(w, e, body, u) {
  const b = w.system.byId[body], n = norm(u);
  Object.assign(e, createEntity(e.id, "player", add(w.poses[body].pos, scale(n, b.radius)), n), { shots: e.shots });
  standOn(e, body);
  e.weapons = [...WEAPON_ORDER];
  for (const k of WEAPON_ORDER) if (WEAPONS[k].ammo) e.ammo[k] = WEAPONS[k].ammo.max;
  return e;
}

test("two bots on one planet fight it out", () => {
  const w = arena();
  const a = put(w, addBot(w), "mid", [0, 1, 0]), b = put(w, addBot(w), "mid", [1, -0.3, 0.2]);
  let death = null;
  for (let i = 0; i < 30 / TICK && !death; i++) {
    stepWorld(w, {}, TICK);
    death = w.events.find((ev) => ev.type === "death");
    w.events = [];
  }
  assert.ok(death, "someone died within 30 s");
  assert.equal(death.cause, "damage");
  const killer = death.id === a.id ? b.id : a.id;
  assert.equal(death.by, killer);
  assert.equal(w.scores[killer].kills, 1);
});

test("a bot never fires at what it cannot see", () => {
  const w = { ...createWorld(tuning, { solo: false, fill: 4 }) };
  let shots = 0;
  for (let i = 0; i < 60 / TICK; i++) {
    const inputs = {};
    for (const [id, brain] of Object.entries(w.brains)) {
      const e = w.entities[id];
      if (!e.alive) continue;
      const input = (inputs[id] = thinkBot(w, e, brain, TICK));
      if (!input.fire) continue;
      const target = w.entities[brain.target];
      assert.ok(target && canSee(w, e, target), `${id} fired at ${brain.target} unseen at ${w.t.toFixed(2)}`);
      shots++;
    }
    stepWorld(w, inputs, TICK);
    w.events = [];
  }
  assert.ok(shots > 0, "they did fight");
});

test("a respawned bot starts with a clean brain", () => {
  const w = arena();
  const a = put(w, addBot(w), "heavy", [0, 1, 0]);
  put(w, addBot(w), "heavy", [0.3, 1, 0]);
  const brain = w.brains[a.id];
  for (let i = 0; i < 60; i++) stepWorld(w, {}, TICK);
  assert.ok(Object.keys(brain.seen).length > 0 && brain.target, "it saw and picked someone");
  a.health = 0;
  stepWorld(w, {}, TICK);
  while (!a.alive) stepWorld(w, {}, TICK);
  stepWorld(w, {}, TICK);
  const fresh = Object.values(brain.seen).every((s) => s.first > w.t - 2 * TICK);
  assert.ok(fresh, "nothing remembered from the last life");
});

// A pad-free online world with flares, at time t, and one bot.
function lone(t) {
  const w = { ...createWorld(tuning, { solo: false }), pads: [] };
  for (const pk of tuning.PICKUPS) w.pickups[pk.id] = { readyAt: Infinity };
  w.t = t;
  w.poses = w.prevPoses = posesAt(w.system, t);
  return { w, e: addBot(w) };
}
const sunward = (w, body) => norm(sub(w.poses.sun.pos, w.poses[body].pos));

test("a bot on Hot's day side gets into shade before the burn", () => {
  const f = flareAt(100);
  const { w, e } = lone(f.warnAt - 1);
  put(w, e, "hot", sunward(w, "hot"));
  e.weapons = ["pistol"];
  while (w.t < f.endAt + TICK) stepWorld(w, {}, TICK);
  assert.ok(e.alive, "alive");
  assert.ok(e.health >= tuning.PLAYER.health - 25, `health ${e.health.toFixed(1)}`);
});

test("a bot never walks into a flare it hasn't heard", () => {
  const f = flareAt(100);
  const { w, e } = lone(f.warnAt - 1.5);
  put(w, e, "hot", sunward(w, "hot"));
  while (w.t < f.warnAt - TICK) {
    stepWorld(w, {}, TICK);
    assert.notEqual(w.brains[e.id].goal?.kind, "shade", `at ${(w.t - f.warnAt).toFixed(2)} s`);
  }
});

test("a bot falling from Hot towards the sun saves itself", () => {
  const { w, e } = lone(10);
  const toSun = sunward(w, "hot"), hot = w.system.byId.hot;
  // 6 m up at 8 m/s sunwards: left alone, it is in the sun within 2 s.
  Object.assign(e, createEntity(e.id, "player", add(w.poses.hot.pos, scale(toSun, hot.radius + 6)), scale(toSun, -1)));
  e.vel = add(w.poses.hot.vel, scale(toSun, 8));
  for (let i = 0; i < 10 / TICK; i++) stepWorld(w, {}, TICK);
  assert.ok(e.alive && !w.events.some((ev) => ev.type === "death"), "alive");
});

// A bot about 8 m from pickup `id` on its body, with only that pickup (and `also`) ready.
function nearPickup(id, also = []) {
  const w = arena(), pk = tuning.PICKUPS.find((p) => p.id === id);
  for (const k of [id, ...also]) delete w.pickups[k];
  const e = put(w, addBot(w), pk.body, add(pk.dir, scale(anyPerpendicular(pk.dir), 0.8)));
  e.weapons = ["pistol"];
  e.ammo = {};
  return { w, e, pk };
}
const runFor = (w, secs, until = () => false) => {
  for (let i = 0; i < secs / TICK; i++) {
    stepWorld(w, {}, TICK);
    w.events = [];
    if (until()) return true;
  }
  return false;
};

test("a bot with the pistol only takes a weapon on its body", () => {
  const { w, e } = nearPickup("mid-minigun");
  assert.ok(runFor(w, 10, () => e.weapons.includes("minigun")), "it took the minigun");
});

test("a hurt bot goes for health", () => {
  const { w, e } = nearPickup("mid-health");
  e.health = 30;
  assert.ok(runFor(w, 10, () => e.health > 30), "it healed");
});

test("a bot walks past a pickup it can't use", () => {
  const { w, e } = nearPickup("mid-health");
  runFor(w, 5, () => {
    assert.notEqual(w.brains[e.id].goal?.kind, "pickup");
    return false;
  });
  assert.equal(e.health, tuning.PLAYER.health);
});

test("a bot with the blade in hand doesn't step towards someone 2 m off", () => {
  const w = arena(), R = w.system.byId.mid.radius;
  const bot = put(w, addBot(w), "mid", [0, 1, 0]);
  const foe = put(w, addPlayer(w, "p", { name: "P", colour: COLOURS[1] }), "mid", [2 / R, 1, 0]);
  bot.weapon = "blade";
  const brain = createBrain(bot.id);
  let moved = 0;
  for (let i = 0; i < 30; i++) {
    const { move } = thinkBot(w, bot, brain, TICK);
    const fwd = norm(projectOnPlane(bot.forward, bot.up)), rt = norm(cross(fwd, bot.up));
    const way = add(scale(rt, move[0]), scale(fwd, move[1]));
    assert.ok(dot(way, norm(projectOnPlane(sub(foe.pos, bot.pos), bot.up))) <= 1e-9, `stepped closer at tick ${i}`);
    moved += Math.hypot(...move);
    w.t += TICK;
  }
  assert.equal(brain.target, foe.id, "it is fighting them");
  assert.ok(moved > 0, "it moves, side to side or away");
});
