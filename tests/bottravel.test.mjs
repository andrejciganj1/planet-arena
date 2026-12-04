import { test } from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/tuning.js";
import { createWorld, stepWorld, addBot } from "../src/sim/world.js";
import { createEntity, standOn } from "../src/sim/entity.js";
import { add, sub, scale, norm } from "../src/sim/vec.js";
import { posesAt } from "../src/sim/system.js";
import { tryHop, hopPolicy } from "../src/sim/bot/travel.js";

const { TICK, WEAPON_ORDER, WEAPONS } = tuning;

// An online world at t with no flares or pickups (travel alone), pads in place, and no bots yet.
function world(t) {
  const w = createWorld({ ...tuning, FLARE: { ...tuning.FLARE, first: Infinity } }, { solo: false });
  for (const pk of tuning.PICKUPS) w.pickups[pk.id] = { readyAt: Infinity };
  w.t = t;
  w.poses = w.prevPoses = posesAt(w.system, t);
  return w;
}
function put(w, e, body, u) {
  const b = w.system.byId[body], n = norm(u);
  Object.assign(e, createEntity(e.id, "player", add(w.poses[body].pos, scale(n, b.radius)), n), { shots: e.shots });
  standOn(e, body);
  return e;
}

// Tiny's pads land on Mid around 10, 35 and 60 s in (tools: predictLaunch over time).
test("a bot gets from Tiny to Mid, launching only from pads it chose", () => {
  const w = world(5);
  const bot = put(w, addBot(w), "tiny", [0, 1, 0]);
  const foe = put(w, (w.entities.foe = createEntity("foe", "player", [0, 0, 0], [0, 1, 0])), "mid", [0, 1, 0]);
  foe.health = Infinity; // a target to hunt, not to kill
  const brain = w.brains[bot.id];
  brain.seen.foe = { first: w.t, last: w.t, body: "mid", rel: sub(foe.pos, w.poses.mid.pos) };
  let arrived = null;
  for (let i = 0; i < 90 / TICK && arrived === null; i++) {
    stepWorld(w, {}, TICK);
    for (const ev of w.events) {
      assert.notEqual(ev.type === "death" && ev.id, bot.id, `the bot died (${ev.cause}) at ${w.t.toFixed(1)}`);
      if (ev.type === "launch" && ev.id === bot.id) {
        const r = brain.route;
        assert.ok(r?.kind === "pad" && r.pad.id === ev.padId, `launched by ${ev.padId} while ${r?.kind} ${r?.pad?.id}`);
      }
    }
    w.events = [];
    if (bot.groundId === "mid") arrived = w.t;
  }
  assert.ok(arrived !== null, `still on ${bot.groundId} after 90 s`);
});

test("tryHop is honest: a hop it approves lands where it said", () => {
  const w = world(30);
  w.pads = [];
  const toMoon = norm(sub(w.poses.moon.pos, w.poses.heavy.pos));
  const bot = put(w, addBot(w), "heavy", toMoon);
  delete w.brains[bot.id]; // driven by hand below, with the brain's own flying
  assert.equal(tryHop(w, bot, "moon"), true, "a hop to the moon over the 12 m gap");
  let landed = null;
  for (let i = 0; i < tuning.BOT.hop.predict / TICK && !landed; i++) {
    stepWorld(w, { [bot.id]: hopPolicy(w, bot, "moon", i === 0, TICK) }, TICK);
    if (i > 0 && bot.groundId) landed = bot.groundId;
  }
  assert.equal(landed, "moon");
});

test("a bot-world refreshes only its bots' pads", () => {
  const w = world(5);
  put(w, addBot(w), "tiny", [0, 1, 0]);
  for (let i = 0; i < 2 / TICK; i++) stepWorld(w, {}, TICK);
  const ids = Object.keys(w.cues);
  assert.ok(ids.length > 0, "some cues");
  for (const id of ids) assert.equal(w.pads.find((p) => p.id === id).body, "tiny", id);
});
