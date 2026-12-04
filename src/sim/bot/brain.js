// A bot's mind: it reads the world as a person at the screen could and answers with an input record, the
// only way it acts on the game, so it plays by exactly the rules everyone does. Choices (who to fight, where
// to go) are made every BOT.think s; looking, running and shooting every tick.
import { NO_INPUT, hitCentre } from "../entity.js";
import { hashRand } from "../weapons.js";
import { add, sub, scale, dist, dot, norm, cross, len, projectOnPlane } from "../vec.js";
import { look, seenAt, sightOf } from "./senses.js";
import { shootAt, pickWeapon } from "./aim.js";
import { lookToward, moveToward, headingTo } from "./control.js";
import { shadePoint, flareHeard, inReach, dangerAhead, rescue, nearestBody } from "./survive.js";
import { route, routeMove, routePoint, hopPolicy, airPolicy, avoidPads } from "./travel.js";
import { pickupPos, pickupReady, wouldTake } from "../pickups.js";
import { padPos } from "../pads.js";

// seen: who it has had in sight (senses.js); phase: where its aim's drift starts, its own for each bot;
// rand: its own dice. target: who it fights or hunts; goal: { kind, body, point } where it is going; route:
// how it gets to goal.body (travel.js); flight: { body, since } the body it is flying to.
export function createBrain(id) {
  const r = hashRand(`bot|${id}`);
  return { id, rand: r, phase: [2 * Math.PI * r(), 2 * Math.PI * r()], ...fresh() };
}

// Everything a life learns; a respawn starts it again.
const fresh = () => ({
  seen: {}, target: null, goal: null, danger: null, rescue: null, route: null, flight: null, waitSince: null,
  avoid: null, lock: -Infinity, nextThink: 0, nextRoute: 0, side: 1, nextSide: 0, last: NO_INPUT, at: -Infinity,
});

export function thinkBot(world, e, brain, dt) {
  const { BOT, TICK } = world.tuning;
  // Not asked last tick: it was dead (or just joined), so this is a new life.
  if (world.t - brain.at > 2 * TICK + 1e-9) Object.assign(brain, fresh());
  brain.at = world.t;
  look(world, e, brain);
  if (world.t >= brain.nextThink) {
    brain.nextThink = world.t + BOT.think;
    decide(world, e, brain);
    brain.danger = dangerAhead(world, e);
  }
  const heard = flareHeard(world);
  const foe = brain.target ? world.entities[brain.target] : null;
  const inSight = foe && foe.alive && sightOf(world, e, foe);
  let input = { ...NO_INPUT };
  if (!e.groundId) {
    // Just off a pad it chose: fly to where its cue said. A flight that runs too long is given up, route and
    // all, unless the hook has a body: that is the way down.
    // Launched (felt at once, even off a pad it touched for no more than a tick): off a pad it chose, it flies
    // to where the cue said; thrown by one unasked, it burns clear of it and lands on the nearest body.
    if (e.padLockUntil !== brain.lock) {
      brain.lock = e.padLockUntil;
      const pad = brain.route?.kind === "pad" ? null : nearestPad(world, e);
      brain.flight = pad
        ? { body: nearestBody(world, e, false).id, since: world.t, from: padPos(world, pad, world.poses) }
        : { body: brain.route.landsOn, since: world.t, cue: true };
    }
    // Any route is over once off the ground; down again, it plans afresh where it is.
    brain.route = null;
    brain.nextRoute = 0;
    if (brain.flight && world.t - brain.flight.since > BOT.flight && !e.hook) brain.flight = brain.route = null;
    // Drifting with no plan (thrown by a blast, say): head for the nearest body, landing clear of its pads.
    if (!brain.flight && e.airTime > BOT.drift) brain.flight = { body: nearestBody(world, e, false).id, since: world.t };
    // Falling into the sun or out of the system, or caught in the air by a flare: get to a body first, and
    // keep at it until down or hooked on, whatever the next look ahead says.
    if (brain.danger) brain.rescue = brain.danger;
    if (e.hook) brain.rescue = null;
    // A flight already under way is the quickest way down from a flare too.
    if (brain.rescue) input = { ...input, ...rescue(world, e, brain.rescue, dt) };
    else if (brain.flight) input = airPolicy(world, e, brain.flight.body, dt, brain.flight);
    else if (heard && inReach(world, e)) input = { ...input, ...rescue(world, e, "sun", dt) };
    else if (inSight) Object.assign(input, shootAt(world, e, foe, brain, dt));
    // Never let go of a caught body in mid-air, unless flying elsewhere (or thrown off a pad: see airPolicy).
    if (e.hook && (!brain.flight || brain.rescue)) input.hook = true;
  } else {
    brain.flight = brain.rescue = null;
    // A heard flare sends it to its body's night side, still fighting on the way and once there.
    const shade = heard && inReach(world, e) ? shadePoint(world, e) : null;
    if (shade) brain.goal = { kind: "shade", body: e.groundId, point: shade };
    const goal = brain.goal;
    if (!goal?.body || goal.body === e.groundId) brain.route = null;
    else if (world.t >= brain.nextRoute) {
      brain.route = route(world, e, goal.body);
      brain.nextRoute = world.t + BOT.replan;
    }
    // Waited BOT.patience s for a window that never came: that body is off its list for BOT.giveUp s.
    if (brain.route?.kind !== "wait") brain.waitSince = null;
    else if (brain.waitSince === null) brain.waitSince = world.t;
    else if (world.t - brain.waitSince > BOT.patience) {
      brain.avoid = { body: goal.body, until: world.t + BOT.giveUp };
      brain.route = brain.waitSince = null;
      brain.target = null;
      roam(world, e, brain, e.groundId); // a look round where it is first, rather than another wait
    }
    if (brain.route?.kind === "hop") {
      brain.flight = { body: brain.route.body, since: world.t };
      brain.route = null;
      brain.last = hopPolicy(world, e, brain.flight.body, true, dt);
      return brain.last;
    }
    // On its way: onto a pad, circling one for a window, or walking to the goal on this body.
    const travel = brain.route ? routeMove(world, e, brain.route, brain) : null;
    const point = travel ? routePoint(world, brain.route) : goal?.point;
    const there = !point || (shade && dist(e.pos, shade) <= BOT.shaded);
    const way = there ? null : headingTo(world, e, point);
    if (inSight) {
      Object.assign(input, shootAt(world, e, foe, brain, dt));
      // Dodging about only when the fight is the goal; going for shade or a pickup, it shoots on the way.
      const going = way ? moveToward(e, way) : [0, 0];
      input.move = travel ?? (goal?.kind === "hunt" ? fightMove(world, e, foe, brain) : going);
    } else if (way) {
      input.move = travel ?? moveToward(e, way);
      Object.assign(input, lookToward(e, way, BOT.turn * dt));
    }
    // Any pad but the one it chose is in the way.
    input.move = avoidPads(world, e, input.move, brain.route?.kind === "pad" ? brain.route.pad : null);
  }
  brain.last = input;
  return input;
}

// Who to fight: the nearest foe in sight, unless it is hurt and health is close by; else something useful
// close by; else the freshest foe it remembers, chased to where it was; with nobody, it roams.
function decide(world, e, brain) {
  const { BOT } = world.tuning;
  // A pickup it set off for is seen through while it is still there and still of use.
  const was = brain.goal?.kind === "pickup" && world.tuning.PICKUPS.find((pk) => pk.id === brain.goal.pickup);
  const gear = was && pickupReady(world, was) && wouldTake(world, e, was) ? was : pickupNear(world, e);
  const avoided = (body) => brain.avoid && world.t < brain.avoid.until && body === brain.avoid.body;
  let best = null, bestD = Infinity, recent = null;
  for (const [id, s] of Object.entries(brain.seen)) {
    const o = world.entities[id];
    if (!o || !o.alive) continue;
    if (s.last === world.t) {
      const d = dist(e.pos, o.pos);
      // Someone on a body it gave up reaching, and out of its weapons' reach, is no fight at all.
      if (avoided(s.body) && !pickWeapon(e, d, BOT)) continue;
      if (d < bestD) (best = id), (bestD = d);
    } else if (world.t - s.last <= BOT.memory && !avoided(s.body) && (!recent || s.last > brain.seen[recent].last)) recent = id;
  }
  if (gear && (gear === was || !best || (e.health < BOT.low && gear.kind === "health"))) {
    brain.target = best;
    brain.goal = { kind: "pickup", pickup: gear.id, body: gear.body, point: pickupPos(world, gear, world.poses) };
    return;
  }
  if (best) {
    const o = world.entities[best];
    brain.target = best;
    // Hunted on the body they stand on or are nearest (senses.js); on one it gave up reaching, fought from here.
    const body = brain.seen[best].body;
    brain.goal = { kind: "hunt", body: avoided(body) ? e.groundId : body, point: hitCentre(o) };
    return;
  }
  if (recent) {
    const s = brain.seen[recent], point = seenAt(world, s);
    // Got there and nobody is about: forget it and look round.
    if (dist(e.pos, point) > BOT.arrive) {
      brain.target = recent;
      brain.goal = { kind: "hunt", body: s.body, point };
      return;
    }
    delete brain.seen[recent];
  }
  brain.target = null;
  roam(world, e, brain);
}

// The pad nearest e: the one that just threw it.
function nearestPad(world, e) {
  let best = null, bestD = Infinity;
  for (const pad of world.pads) {
    const d = dist(e.pos, padPos(world, pad, world.poses));
    if (d < bestD) (best = pad), (bestD = d);
  }
  return best;
}

// The nearest ready pickup on e's body that would help it, within BOT.detour along the surface; health first
// when it is hurt (under BOT.low).
function pickupNear(world, e) {
  const { BOT, PICKUPS } = world.tuning;
  if (!e.groundId) return null;
  const c = world.poses[e.groundId].pos, r = world.system.byId[e.groundId].radius;
  let best = null, bestD = Infinity;
  for (const pk of PICKUPS) {
    if (pk.body !== e.groundId || !pickupReady(world, pk) || !wouldTake(world, e, pk)) continue;
    const at = pickupPos(world, pk, world.poses);
    const along = r * Math.acos(Math.min(1, Math.max(-1, dot(norm(sub(e.pos, c)), norm(sub(at, c))))));
    const d = along - (e.health < BOT.low && pk.kind === "health" ? BOT.detour : 0);
    if (along <= BOT.detour && d < bestD) (best = pk), (bestD = d);
  }
  return best;
}

// With nobody about: a random spot on a random body of SPAWN_BODIES (where people spawn), or on `here`, for
// BOT.roam s once there, or until it gets to it.
function roam(world, e, brain, here = null) {
  const { BOT, SPAWN_BODIES } = world.tuning;
  const g = brain.goal;
  if (g?.kind === "roam" && !here) {
    g.point = add(world.poses[g.body].pos, g.rel);
    if (e.groundId !== g.body) g.until = world.t + BOT.roam;
    if (world.t < g.until && dist(e.pos, g.point) > BOT.arrive) return;
  }
  const r = brain.rand, from = SPAWN_BODIES.filter((b) => !brain.avoid || world.t >= brain.avoid.until || b !== brain.avoid.body);
  const body = here ?? from[Math.floor(r() * from.length)];
  const z = 2 * r() - 1, a = 2 * Math.PI * r(), s = Math.sqrt(1 - z * z);
  const rel = scale([s * Math.cos(a), z, s * Math.sin(a)], world.system.byId[body].radius);
  brain.goal = { kind: "roam", body, rel, point: add(world.poses[body].pos, rel), until: world.t + BOT.roam };
}

// Moving while fighting: side to side, flipping now and then, closing in when the weapon wants it closer
// and backing off when too close.
function fightMove(world, e, foe, brain) {
  const { BOT } = world.tuning;
  if (world.t >= brain.nextSide) {
    brain.side = -brain.side;
    brain.nextSide = world.t + BOT.strafe[0] + (BOT.strafe[1] - BOT.strafe[0]) * brain.rand();
  }
  const to = projectOnPlane(sub(foe.pos, e.pos), e.up);
  if (len(to) < 1e-6) return [brain.side, 0];
  const ahead = norm(to), across = norm(cross(ahead, e.up)), d = len(to);
  const [near, far] = BOT.bands[pickWeapon(e, d, BOT) ?? "pistol"];
  const close = d > Math.min(far, BOT.keep[1]) ? 1 : d < Math.max(near, BOT.keep[0]) ? -1 : 0;
  return moveToward(e, add(scale(across, brain.side), scale(ahead, close)));
}
