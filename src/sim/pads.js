// Jump pads: fixed directions on their bodies (nothing spins), launching whoever steps on them. Whether
// a launch reaches another body depends on where the bodies are, so each pad shows a cue computed by
// flying a stand-in from the pad's centre with the game's own physics. Real launches start from the
// centre too; only a cue refreshed a fraction of a second ago can differ, at the very edge of a window.
import { add, scale, dist, rotateFromTo } from "./vec.js";
import { posesAt } from "./system.js";
import { createEntity, standOn, stepEntity, unground, hitCentre, NO_INPUT } from "./entity.js";
import { surfaceInfo } from "./collide.js";
import { radiusAt } from "./shape.js";

// Where a pad sits: on the surface, out from the body's centre along its launch direction.
export function padPos(world, pad, poses) {
  return add(poses[pad.body].pos, scale(pad.dir, radiusAt(world.system.byId[pad.body], pad.dir)));
}

export function launch(world, e, pad) {
  unground(world, e);
  e.vel = add(world.poses[pad.body].vel, scale(pad.dir, pad.speed));
  e.padLockUntil = world.t + world.tuning.PAD.lockout;
  world.events.push({ type: "launch", id: e.id, padId: pad.id });
}

// Grounded entities whose feet are on a pad of the body they stand on get launched.
export function touchPads(world, e) {
  if (!e.groundId || world.t < e.padLockUntil) return;
  for (const pad of world.pads) {
    const at = padPos(world, pad, world.poses);
    if (pad.body === e.groundId && dist(e.pos, at) < world.tuning.PAD.touch) {
      // Launch from the pad's centre, exactly as the cue's stand-in does, so the cue holds for runners.
      const up = surfaceInfo(world.system.byId[pad.body], world.poses[pad.body], at).normal;
      e.forward = rotateFromTo(e.forward, e.up, up);
      Object.assign(e, { pos: at, up });
      launch(world, e, pad);
      return;
    }
  }
}

// Launches a stand-in from the pad at time t and flies it with no input on the future poses for `horizon` s,
// one tick per step of the generator, so the work can be spread over ticks. Returns { landsOn, path }:
// landsOn, the first other body it stands on, or null for the sun, the void, home or a timeout.
export function* flyLaunch(world, pad, t, horizon = world.tuning.PAD_CUE.predict) {
  const { TICK, PAD_CUE, PLAYER, VOID_RADIUS } = world.tuning;
  const sim = { tuning: world.tuning, system: world.system, t, poses: posesAt(world.system, t), events: [] };
  sim.prevPoses = sim.poses;
  const body = world.system.byId[pad.body];
  const at = padPos(sim, pad, sim.poses);
  const e = createEntity("cue", "cue", at, surfaceInfo(body, sim.poses[pad.body], at).normal);
  standOn(e, pad.body);
  launch(sim, e, pad);
  const sun = world.system.sun;
  const path = [[...e.pos]];
  const steps = Math.round(horizon / TICK);
  for (let i = 1; i <= steps; i++) {
    yield;
    sim.prevPoses = sim.poses;
    sim.t += TICK;
    sim.poses = posesAt(world.system, sim.t);
    stepEntity(sim, e, NO_INPUT, TICK);
    if (i % PAD_CUE.pathEvery === 0) path.push([...e.pos]);
    const c = hitCentre(e), toSun = dist(c, sim.poses[sun.id].pos);
    if (toSun < sun.radius + PLAYER.radius + 1e-6 || toSun > VOID_RADIUS) break;
    if (e.groundId) {
      path.push([...e.pos]);
      // Pads ignore comets: a comet window lasts a second or so, shorter than a cue stays fresh, so a cue
      // that promised one would mostly lie. Landing on a comet shows as no landing (red).
      const mine = e.groundId === pad.body || world.system.byId[e.groundId].kind === "comet";
      return { landsOn: mine ? null : e.groundId, path };
    }
  }
  path.push([...e.pos]);
  return { landsOn: null, path };
}

// The whole flight at once.
export function predictLaunch(world, pad, t, horizon) {
  const fly = flyLaunch(world, pad, t, horizon);
  for (;;) {
    const r = fly.next();
    if (r.done) return r.value;
  }
}

// One pad per tick at most, the stalest first, once its cue is PAD_CUE.refresh old: the predictions spread
// over ticks instead of all landing in one frame.
export function refreshCues(world) {
  const stale = stalest(world, world.pads, world.tuning.PAD_CUE.refresh);
  if (stale) world.cues[stale.id] = { ...predictLaunch(world, stale, world.t), at: world.t };
}

function stalest(world, pads, every) {
  let stale = null, oldest = -1;
  for (const pad of pads) {
    const cue = world.cues[pad.id];
    const age = cue ? world.t - cue.at : Infinity;
    if (age >= every && age > oldest) (stale = pad), (oldest = age);
  }
  return stale;
}

// A server draws no cues, but its bots read them: only the pads on bodies a bot stands on, each every
// BOT.cueEvery s, one flight at a time and BOT.cueSteps ticks of it per server tick, so no tick stalls on
// a long flight. A cue is stamped with the moment it flew from, so its age counts the time it took.
export function refreshBotCues(world) {
  const { BOT } = world.tuning;
  if (!world.botCue) {
    const bodies = new Set();
    for (const id of Object.keys(world.brains)) {
      const e = world.entities[id];
      if (e?.alive && e.groundId) bodies.add(e.groundId);
    }
    const pad = stalest(world, world.pads.filter((p) => bodies.has(p.body)), BOT.cueEvery);
    if (!pad) return;
    world.botCue = { pad, at: world.t, fly: flyLaunch(world, pad, world.t, BOT.predict) };
  }
  const { pad, at, fly } = world.botCue;
  for (let k = 0; k < BOT.cueSteps; k++) {
    const r = fly.next();
    if (!r.done) continue;
    world.cues[pad.id] = { ...r.value, at };
    world.botCue = null;
    return;
  }
}
