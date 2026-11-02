// A bot's mind: it reads the world as a person at the screen could and answers with an input record, the
// only way it acts on the game, so it plays by exactly the rules everyone does. Choices (who to fight, where
// to go) are made every BOT.think s; looking, running and shooting every tick.
import { NO_INPUT, hitCentre } from "../entity.js";
import { hashRand } from "../weapons.js";
import { add, sub, scale, dist, norm, cross, len, projectOnPlane } from "../vec.js";
import { look, seenAt, sightOf } from "./senses.js";
import { shootAt, pickWeapon } from "./aim.js";
import { lookToward, moveToward, headingTo } from "./control.js";
import { shadePoint, flareHeard, inReach, dangerAhead, rescue } from "./survive.js";

// seen: who it has had in sight (senses.js); phase: where its aim's drift starts, its own for each bot;
// rand: its own dice. target: who it fights or hunts; goal: { kind, body, point } where it is going.
export function createBrain(id) {
  const r = hashRand(`bot|${id}`);
  return { id, rand: r, phase: [2 * Math.PI * r(), 2 * Math.PI * r()], ...fresh() };
}

// Everything a life learns; a respawn starts it again.
const fresh = () => ({ seen: {}, target: null, goal: null, danger: null, nextThink: 0, side: 1, nextSide: 0, last: NO_INPUT, at: -Infinity });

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
  let input = { ...NO_INPUT };
  // Falling into the sun or out of the system, or caught in the air by a flare: get to a body first.
  if (!e.groundId && (brain.danger || (heard && inReach(world, e)))) input = { ...input, ...rescue(world, e, dt) };
  else {
    // A heard flare sends it to its body's night side, still fighting on the way and once there.
    const shade = heard && inReach(world, e) ? shadePoint(world, e) : null;
    if (shade) brain.goal = { kind: "shade", body: e.groundId, point: shade };
    const foe = brain.target ? world.entities[brain.target] : null;
    const inSight = foe && foe.alive && sightOf(world, e, foe);
    const way = brain.goal?.point && (!shade || dist(e.pos, shade) > BOT.shaded) ? headingTo(world, e, brain.goal.point) : null;
    if (inSight) {
      Object.assign(input, shootAt(world, e, foe, brain, dt));
      input.move = shade ? (way ? moveToward(e, way) : [0, 0]) : fightMove(world, e, foe, brain);
    } else if (way) {
      input.move = moveToward(e, way);
      Object.assign(input, lookToward(e, way, BOT.turn * dt));
    }
  }
  brain.last = input;
  return input;
}

// Who to fight: the nearest foe in sight, else the freshest one it remembers, chased to where it was; with
// nobody, it roams its body.
function decide(world, e, brain) {
  const { BOT } = world.tuning;
  let best = null, bestD = Infinity, recent = null;
  for (const [id, s] of Object.entries(brain.seen)) {
    const o = world.entities[id];
    if (!o || !o.alive) continue;
    if (s.last === world.t) {
      const d = dist(e.pos, o.pos);
      if (d < bestD) (best = id), (bestD = d);
    } else if (world.t - s.last <= BOT.memory && (!recent || s.last > brain.seen[recent].last)) recent = id;
  }
  if (best) {
    brain.target = best;
    brain.goal = { kind: "hunt", body: world.entities[best].groundId, point: hitCentre(world.entities[best]) };
    return;
  }
  if (recent) {
    const s = brain.seen[recent], point = seenAt(world, s);
    // Got there and nobody is about: forget it and look round.
    if (dist(e.pos, point) > 2) {
      brain.target = recent;
      brain.goal = { kind: "hunt", body: s.body, point };
      return;
    }
    delete brain.seen[recent];
  }
  brain.target = null;
  roam(world, e, brain);
}

// A new spot on its body every BOT.roam s, or when it gets there.
function roam(world, e, brain) {
  const { BOT } = world.tuning;
  const g = brain.goal;
  if (g?.kind === "roam" && world.t < g.until && dist(e.pos, add(world.poses[g.body].pos, g.rel)) > 2) {
    g.point = add(world.poses[g.body].pos, g.rel);
    return;
  }
  const body = e.groundId;
  if (!body) return void (brain.goal = null);
  const r = brain.rand, z = 2 * r() - 1, a = 2 * Math.PI * r(), s = Math.sqrt(1 - z * z);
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
  const [near, far] = BOT.bands[pickWeapon(e, d, BOT)];
  const close = d > Math.min(far, BOT.keep[1]) ? 1 : d < Math.max(near, BOT.keep[0]) ? -1 : 0;
  return moveToward(e, add(scale(across, brain.side), scale(ahead, close)));
}
