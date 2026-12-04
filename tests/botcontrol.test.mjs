import { test } from "node:test";
import assert from "node:assert/strict";
import { TICK } from "../src/tuning.js";
import { createEntity, standOn, viewDir, right, NO_INPUT } from "../src/sim/entity.js";
import { add, sub, scale, norm, dist, dot, rotateAxis } from "../src/sim/vec.js";
import { lookToward, moveToward, headingTo, aimError } from "../src/sim/bot/control.js";
import { makeWorld } from "./helpers.mjs";

// One player standing on top of Mid, looking along its forward.
function onMid(t = 5) {
  const world = makeWorld(t), mid = world.system.byId.mid;
  const e = createEntity("bot", "player", add(world.poses.mid.pos, [0, mid.radius, 0]), [0, 1, 0]);
  standOn(e, "mid");
  world.entities.bot = e;
  return { world, e, mid };
}
const angle = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(norm(a), norm(b)))));

test("lookToward reaches a target within maxTurn and stops there", () => {
  const { world, e } = onMid();
  // 40 degrees to the right and 10 up.
  const side = rotateAxis(e.forward, e.up, (-40 * Math.PI) / 180);
  const dir = norm(add(scale(side, Math.cos((10 * Math.PI) / 180)), scale(e.up, Math.sin((10 * Math.PI) / 180))));
  assert.ok(dot(dir, right(e)) > 0, "the target is on the right");
  let was = viewDir(e);
  world.step(60, (x) => ({ ...NO_INPUT, ...lookToward(x, dir, 0.1) }), (x) => {
    const now = viewDir(x);
    assert.ok(angle(was, now) <= 0.1 + 1e-6, `turned ${angle(was, now)}`);
    was = now;
  });
  assert.ok(aimError(e, dir) < 1e-3, `aim error ${aimError(e, dir)}`);
});

test("moveToward runs the right way while looking elsewhere", () => {
  const { world, e } = onMid();
  const dir = rotateAxis(e.forward, e.up, Math.PI / 2); // 90 degrees off the view
  const rel = sub(e.pos, world.poses.mid.pos);
  world.step(30, (x) => ({ ...NO_INPUT, move: moveToward(x, dir) }));
  const moved = sub(sub(e.pos, world.poses.mid.pos), rel);
  assert.ok(dot(norm(moved), dir) > 0.95, `moved along ${dot(norm(moved), dir)}`);
  const [strafe, ahead] = moveToward(e, dir);
  assert.ok(Math.hypot(strafe, ahead) <= 1 + 1e-9);
});

test("headingTo walks a bot to the far side of Mid", () => {
  const { world, e, mid } = onMid();
  const far = [0, -mid.radius, 0]; // the antipode, as an offset from Mid's centre
  const target = () => add(world.poses.mid.pos, far);
  const limit = (Math.PI * mid.radius) / 9 + 2;
  let reached = null;
  for (let i = 0; i < limit / TICK && reached === null; i++) {
    world.step(1, (x) => ({ ...NO_INPUT, move: moveToward(x, headingTo(world, x, target())) }));
    if (dist(e.pos, target()) < 2) reached = (i + 1) * TICK;
  }
  assert.ok(reached !== null, `still ${dist(e.pos, target()).toFixed(1)} m away after ${limit.toFixed(1)} s`);
  assert.equal(e.groundId, "mid");
});
