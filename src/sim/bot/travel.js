// Getting from body to body as a person does: by a pad whose cue shows it lands where it should go, by a
// jump and the booster across a short gap, and by the hook to land. Every move is first tried with the
// game's own physics (the pad cues, or a stand-in flown with the same hands), so it never gambles.
import { add, sub, scale, dist, dot, norm, cross, len, projectOnPlane, anyPerpendicular } from "../vec.js";
import { radiusAt } from "../shape.js";
import { posesAt } from "../system.js";
import { surfaceInfo, segmentHit } from "../collide.js";
import { stepEntity, hitCentre, NO_INPUT } from "../entity.js";
import { stepHook } from "../hook.js";
import { padPos } from "../pads.js";
import { lookToward, aimError, moveToward, headingTo } from "./control.js";

// m from a pad's centre that is clear of it: its touch radius and BOT.padClear more.
const clearOf = (world) => world.tuning.PAD.touch + world.tuning.BOT.padClear;

// Where to come down on bodyId from `eye`: its nearest point, moved off any pad there (and `far` m from
// `from`, a pad that just threw it), so a landing never throws it off again.
export function landingPoint(world, bodyId, eye, from = null, far = 0) {
  const body = world.system.byId[bodyId], c = world.poses[bodyId].pos;
  const s = surfaceInfo(body, world.poses[bodyId], eye);
  let point = s.point;
  const shift = (at, d) => {
    if (dist(point, at) >= d) return;
    let away = projectOnPlane(sub(point, at), norm(sub(at, c)));
    away = len(away) > 1e-6 ? norm(away) : anyPerpendicular(norm(sub(at, c)));
    const u = norm(sub(add(at, scale(away, d)), c));
    point = add(c, scale(u, radiusAt(body, u)));
  };
  if (from) shift(from, far);
  for (const pad of world.pads) if (pad.body === bodyId) shift(padPos(world, pad, world.poses), clearOf(world) + world.tuning.BOT.padClear);
  return { ...s, point, dist: dist(eye, point) };
}

// The move input bent away from every pad on e's body but `keep` (the one it means to take): inside
// clearOf a pad, the part of the move towards it is dropped and a push out added.
export function avoidPads(world, e, move, keep = null) {
  if (!e.groundId) return move;
  const fwd = norm(projectOnPlane(e.forward, e.up)), rt = norm(cross(fwd, e.up));
  let wish = add(scale(fwd, move[1]), scale(rt, move[0]));
  let bent = false;
  for (const pad of world.pads) {
    if (pad.body !== e.groundId || pad === keep) continue;
    const at = padPos(world, pad, world.poses), d = dist(e.pos, at);
    if (d >= clearOf(world)) continue;
    const to = headingTo(world, e, at), towards = dot(wish, to);
    if (towards > 0) wish = sub(wish, scale(to, towards));
    wish = sub(wish, scale(to, 2 * (1 - d / clearOf(world))));
    bent = true;
  }
  return bent ? moveToward(e, wish) : move;
}

// In the air, heading for bodyId: look at where it will land (landingPoint), burn towards it while closing
// slower than BOT.close m/s, and throw the hook once that point is in reach and nothing else is in the way.
// Lets go once down, or of any other body. `cue`: off a pad it chose, whose cue flew this with no input, so
// it doesn't burn. `from`: a pad that just threw it unasked; for its first BOT.kick s it burns level, away
// from that pad, or it would come straight down on it again, and it never hooks (the rope reels it back).
export function airPolicy(world, e, bodyId, dt, { from = null, cue = false } = {}) {
  const { BOT, HOOK, PLAYER } = world.tuning;
  if (from && e.airTime < BOT.kick) {
    const away = projectOnPlane(sub(e.pos, from), e.up);
    const dir = len(away) > 1e-6 ? norm(away) : anyPerpendicular(e.up);
    return { ...NO_INPUT, ...lookToward(e, dir, BOT.turn * dt), move: [0, 1], boost: true };
  }
  const eye = add(e.pos, scale(e.up, PLAYER.eye));
  const s = landingPoint(world, bodyId, eye, from, BOT.landAway);
  const dir = norm(sub(s.point, eye));
  const closing = dot(sub(e.vel, world.poses[bodyId].vel), dir);
  const clear = () => segmentHit(world.system, world.poses, eye, add(eye, scale(dir, HOOK.range)))?.id === bodyId;
  const aimed = aimError(e, dir) < BOT.hookCone && s.dist < HOOK.range && clear();
  // Hold a hook in flight or caught on the body; otherwise press afresh once lined up (a miss must be let go first).
  const held = e.hook ? e.hook.body === bodyId : !!e.hookShot;
  const hook = e.groundId || from ? false : held || (!e.hook && !e.hookShot && aimed && !e.hookHeld);
  const burn = !e.groundId && !cue && closing < BOT.close && !e.hook;
  return { ...NO_INPUT, ...lookToward(e, dir, BOT.turn * dt), move: burn ? [0, 1] : [0, 0], boost: burn, hook };
}

// A hop's hands: on the first tick, look its way and jump; then fly with airPolicy.
export function hopPolicy(world, e, bodyId, first, dt) {
  if (!first) return airPolicy(world, e, bodyId, dt);
  const { BOT, PLAYER } = world.tuning;
  const eye = add(e.pos, scale(e.up, PLAYER.eye));
  const dir = norm(sub(landingPoint(world, bodyId, eye).point, eye));
  return { ...NO_INPUT, ...lookToward(e, dir, BOT.turn * dt), jump: true };
}

// Flies a copy of e through a hop to bodyId for BOT.hop.predict s on the bodies' future poses, with the
// same hands the real hop will use. True when it ends standing on bodyId.
export function tryHop(world, e, bodyId) {
  const { TICK, BOT, PLAYER, VOID_RADIUS } = world.tuning;
  const sim = { tuning: world.tuning, system: world.system, pads: world.pads, t: world.t, poses: world.poses, prevPoses: world.poses, events: [] };
  const c = { ...e, pos: [...e.pos], vel: [...e.vel], up: [...e.up], forward: [...e.forward], hook: null, hookShot: null, hookHeld: false, hookArmed: false };
  const sun = world.system.sun;
  for (let i = 0; i < BOT.hop.predict / TICK; i++) {
    const input = hopPolicy(sim, c, bodyId, i === 0, TICK);
    sim.prevPoses = sim.poses;
    sim.t += TICK;
    sim.poses = posesAt(world.system, sim.t);
    stepEntity(sim, c, input, TICK);
    stepHook(sim, c, !!input.hook, TICK);
    const d = dist(hitCentre(c), sim.poses[sun.id].pos);
    if (d < sun.radius + PLAYER.radius || d > VOID_RADIUS) return false;
    if (i > 0 && c.groundId) return c.groundId === bodyId;
  }
  return false;
}

// Bodies by their surfaces' gap from `here`'s, for hops.
const gap = (world, a, b) => dist(world.poses[a].pos, world.poses[b].pos) - world.system.byId[a].radius - world.system.byId[b].radius;
// A step towards `goal`: the goal itself, or a body other than a comet (which would carry it off) at most
// BOT.step of `here`'s distance from it, centre to centre.
function nearer(world, x, here, goal) {
  if (x === goal) return true;
  if (world.system.byId[x].kind === "comet") return false;
  const to = (id) => dist(world.poses[id].pos, world.poses[goal].pos);
  return to(x) < world.tuning.BOT.step * to(here);
}

// The way from e's body towards goalBody, chosen afresh every BOT.replan s:
// { kind: "walk" } on it already; { kind: "hop", body } over a gap a stand-in crossed; { kind: "pad", pad,
// landsOn } onto a pad whose fresh cue lands on the goal or a body nearer it; else { kind: "wait", pad }
// beside the pad that points most its way, for a window. A body with no pads (a moon) is a dead end: any
// body with pads within a hop is the way out, and until one is, { kind: "stuck", point } is the spot on it
// facing the goal, the best place to hop from.
export function route(world, e, goalBody) {
  const { BOT } = world.tuning;
  const here = e.groundId;
  if (here === goalBody) return { kind: "walk" };
  const mine = world.pads.filter((p) => p.body === here);
  const out = (id) => world.system.byId[id].kind !== "comet" && world.pads.some((p) => p.body === id);
  for (const b of world.system.bodies) {
    if (b.kind === "sun" || b.id === here || gap(world, here, b.id) > BOT.hop.range) continue;
    if (!nearer(world, b.id, here, goalBody) && !(!mine.length && out(b.id))) continue;
    if (tryHop(world, e, b.id)) return { kind: "hop", body: b.id };
  }
  let best = null;
  for (const pad of mine) {
    const cue = world.cues[pad.id];
    if (!cue || world.t - cue.at > BOT.cueAge || !cue.landsOn || !nearer(world, cue.landsOn, here, goalBody)) continue;
    // The goal itself beats a step nearer; then the closer pad.
    const score = (cue.landsOn === goalBody ? 0 : 1000) + dist(e.pos, padPos(world, pad, world.poses));
    if (!best || score < best.score) best = { kind: "pad", pad, landsOn: cue.landsOn, score };
  }
  if (best) return best;
  if (!mine.length) {
    const c = world.poses[here].pos, towards = norm(sub(world.poses[goalBody].pos, c));
    return { kind: "stuck", body: here, rel: scale(towards, world.system.byId[here].radius) };
  }
  const towards = norm(sub(world.poses[goalBody].pos, world.poses[here].pos));
  const pad = mine.reduce((a, p) => (dot(p.dir, towards) > dot(a.dir, towards) ? p : a));
  return { kind: "wait", pad };
}

// Where a route on the ground leads: its pad, or the stuck spot.
export function routePoint(world, r) {
  if (r.kind === "pad" || r.kind === "wait") return padPos(world, r.pad, world.poses);
  if (r.kind === "stuck") return add(world.poses[r.body].pos, r.rel);
  return null;
}

// The move for a route on the ground: onto the pad, or round the waiting spot BOT.wait m from the pad (or
// from the stuck spot), never within reach of a pad: a waiting bot is never still, it circles.
export function routeMove(world, e, r, brain) {
  const { BOT } = world.tuning;
  const at = routePoint(world, r);
  if (!at) return null;
  if (r.kind === "pad") return moveToward(e, headingTo(world, e, at));
  const d = dist(e.pos, at), to = headingTo(world, e, at), across = scale(cross(to, e.up), brain.side);
  const keep = d < Math.max(BOT.wait - BOT.waitBand, clearOf(world)) ? -1 : d > BOT.wait + BOT.waitBand ? 1 : 0;
  return moveToward(e, add(across, scale(to, keep)));
}
