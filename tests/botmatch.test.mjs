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
  for (let i = 0; i < 300 / TICK; i++) {
    stepWorld(w, {}, TICK);
    deaths.push(...w.events.filter((ev) => ev.type === "death"));
    w.events = [];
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
});
