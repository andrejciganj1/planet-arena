// Staying alive: shade from a flare once its warning is heard, and not falling into the sun or out of the
// system. What it knows of a fall is what a person would judge from how they are moving.
import { add, sub, scale, dist, norm } from "../vec.js";
import { posesAt } from "../system.js";
import { shapedGravity } from "../gravity.js";
import { surfaceInfo } from "../collide.js";
import { radiusAt } from "../shape.js";
import { flareAt } from "../flares.js";
import { hitCentre } from "../entity.js";
import { lookToward, aimError } from "./control.js";
import { landingPoint } from "./travel.js";

const sunPos = (world) => world.poses[world.system.sun.id].pos;

// The point of e's ground body facing straight away from the sun, or null in the air.
export function shadePoint(world, e) {
  if (!e.groundId) return null;
  const body = world.system.byId[e.groundId], c = world.poses[e.groundId].pos;
  const away = norm(sub(c, sunPos(world)));
  return add(c, scale(away, radiusAt(body, away)));
}

// The warning has been heard (BOT.react s into it, as a person takes in an alarm) or the burn is on.
export function flareHeard(world) {
  const f = flareAt(world.t, world.tuning.FLARE);
  return f.phase === "burn" || (f.phase === "warn" && world.t - f.warnAt >= world.tuning.BOT.react);
}

// Close enough to the sun for a burn to reach e at all, day side or night (the line sweeps).
export const inReach = (world, e) => dist(hitCentre(e), sunPos(world)) < world.tuning.FLARE.reach;

// Flying on with no input for BOT.lookahead s: into the sun ("sun"), out of the system ("void"), or onto a
// body (null). Coarse steps: a person's judgement, not the game's.
export function dangerAhead(world, e) {
  if (e.groundId) return null;
  const { BOT, VOID_RADIUS, PLAYER } = world.tuning, sun = world.system.sun, dt = BOT.judgeStep;
  let p = hitCentre(e), v = [...e.vel];
  for (let t = dt; t <= BOT.lookahead + 1e-9; t += dt) {
    const poses = posesAt(world.system, world.t + t);
    v = add(v, scale(shapedGravity(world.system, poses, p).acc, dt));
    p = add(p, scale(v, dt));
    const d = dist(p, poses[sun.id].pos);
    if (d < sun.radius + PLAYER.radius) return "sun";
    if (d > VOID_RADIUS) return "void";
    for (const b of world.system.bodies) {
      if (b.kind !== "sun" && surfaceInfo(b, poses[b.id], p).dist < PLAYER.radius) return null;
    }
  }
  return null;
}

// The nearest body to e (the sun aside, and comets unless `comets`) and the point of it nearest e's eye.
export function nearestBody(world, e, comets = true) {
  const eye = add(e.pos, scale(e.up, world.tuning.PLAYER.eye));
  let best = null;
  for (const b of world.system.bodies) {
    if (b.kind === "sun" || (!comets && b.kind === "comet")) continue;
    const s = surfaceInfo(b, world.poses[b.id], eye);
    if (!best || s.dist < best.dist) best = { ...s, id: b.id };
  }
  return best;
}

// In the air and in trouble: with a body near enough to hook, look at its nearest point, burn towards it
// and throw the hook once in line; with none, burn straight away from the danger (out from the sun, or back
// in towards it from the edge of the system).
export function rescue(world, e, danger, dt) {
  const { BOT, HOOK, PLAYER } = world.tuning;
  const eye = add(e.pos, scale(e.up, PLAYER.eye)), near = nearestBody(world, e);
  if (e.hook || near.dist < HOOK.range * BOT.reach) {
    const dir = norm(sub(landingPoint(world, near.id, eye).point, eye)); // clear of its pads
    const aimed = aimError(e, dir) < BOT.hookCone && near.dist < HOOK.range;
    // Hold a hook in flight or caught; otherwise press afresh once lined up (a miss must be let go first).
    const hook = e.hook || e.hookShot ? true : aimed && !e.hookHeld;
    return { ...lookToward(e, dir, BOT.turn * dt), move: [0, 1], boost: !e.hook, hook };
  }
  const out = norm(sub(eye, sunPos(world)));
  const dir = danger === "void" ? scale(out, -1) : out;
  return { ...lookToward(e, dir, BOT.turn * dt), move: [0, 1], boost: aimError(e, dir) < BOT.burnCone, hook: false };
}
