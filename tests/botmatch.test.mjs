import { test } from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/tuning.js";
import { createWorld, stepWorld } from "../src/sim/world.js";
import { sub, dist } from "../src/sim/vec.js";

const { TICK } = tuning;

// Five minutes of a server with nobody in it but 4 bots, three flares included: the whole game, played by
// bots alone, as one property test of how they play.
test("a bots-only match: they travel, fight, and rarely kill themselves", () => {
  const w = createWorld(tuning, { solo: false, fill: 4 });
  const ids = Object.keys(w.brains);
  const bodies = Object.fromEntries(ids.map((id) => [id, new Set()]));
  const deaths = [];
  const still = {}; // id -> { where, since }: where it is, as an offset from its body when it stands on one
  let longest = { secs: 0 };
  const launches = { planned: 0, unplanned: 0 }, lastLaunch = {}; // id -> { pad, at, n }: n launches running by that pad
  let chain = { n: 0 };
  const waiting = {}; // id -> since: circling a pad for a window
  let longestWait = { secs: 0 };
  for (let i = 0; i < 300 / TICK; i++) {
    stepWorld(w, {}, TICK);
    deaths.push(...w.events.filter((ev) => ev.type === "death"));
    for (const ev of w.events.filter((x) => x.type === "launch" && w.brains[x.id])) {
      const r = w.brains[ev.id].route;
      launches[r?.kind === "pad" && r.pad.id === ev.padId ? "planned" : "unplanned"]++;
      // Thrown again by the same pad soon after: a bounce.
      const l = lastLaunch[ev.id], n = l && l.pad === ev.padId && w.t - l.at < 4 ? l.n + 1 : 0;
      lastLaunch[ev.id] = { pad: ev.padId, at: w.t, n };
      if (n > chain.n) chain = { n, id: ev.id, pad: ev.padId, at: w.t };
    }
    w.events = [];
    for (const id of ids) {
      const waits = w.entities[id].alive && w.brains[id].route?.kind === "wait";
      if (!waits) delete waiting[id];
      else if (!(id in waiting)) waiting[id] = w.t;
      else if (w.t - waiting[id] > longestWait.secs) longestWait = { secs: w.t - waiting[id], id, at: w.t };
    }
    for (const id of ids) {
      const e = w.entities[id];
      if (!e.alive) {
        delete still[id];
        continue;
      }
      if (e.groundId) bodies[id].add(e.groundId);
      const where = { body: e.groundId, at: e.groundId ? sub(e.pos, w.poses[e.groundId].pos) : e.pos };
      const s = still[id];
      if (!s || s.where.body !== where.body || dist(s.where.at, where.at) > 3) still[id] = { where, since: w.t };
      else if (w.t - s.since > longest.secs) longest = { secs: w.t - s.since, id, body: e.groundId, at: w.t };
    }
  }
  const of = (cause) => deaths.filter((d) => d.cause === cause);
  const kills = deaths.filter((d) => d.by && d.by !== d.id).length;
  // Thrown into the sun or out of the system by someone is a kill; falling in unaided is a blunder.
  const blunders = deaths.filter((d) => (d.cause === "sun" || d.cause === "void") && (!d.by || d.by === d.id));
  const summary = `${deaths.length} deaths (${["damage", "sun", "void", "flare"].map((c) => `${c} ${of(c).length}`).join(", ")}), ${kills} kills`;
  for (const id of ids) assert.ok(bodies[id].size >= 2, `${id} only stood on ${[...bodies[id]]}; ${summary}`);
  assert.ok(kills >= 6, summary);
  assert.ok(blunders.length <= deaths.length / 4, `${blunders.length} fell in unaided; ${summary}`);
  assert.ok(of("flare").length <= 3, summary);
  assert.ok(longest.secs <= 15, `${longest.id} stood still ${longest.secs.toFixed(1)} s on ${longest.body} at ${longest.at?.toFixed(0)} s`);
  // Pads it didn't choose: a few (a blast, a slide on landing), never a loop on one pad.
  assert.ok(launches.unplanned <= launches.planned / 2, `${launches.unplanned} unplanned launches to ${launches.planned} planned`);
  assert.ok(chain.n <= 1, `${chain.id} thrown ${chain.n + 1} times running by ${chain.pad} by ${chain.at?.toFixed(0)} s`);
  // Waiting for a window gives up in time rather than circling on and on.
  assert.ok(longestWait.secs <= tuning.BOT.patience + 1, `${longestWait.id} waited ${longestWait.secs.toFixed(1)} s by ${longestWait.at?.toFixed(0)} s`);
});
