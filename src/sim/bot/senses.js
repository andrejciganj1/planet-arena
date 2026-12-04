// What a bot can know of other players: only who is in plain sight, as a person at the screen would. Bodies
// block the view; asteroids and players don't.
import { add, sub, scale, dist } from "../vec.js";
import { segmentHit } from "../collide.js";
import { hitSpheres } from "../entity.js";
import { nearestBody } from "./survive.js";

const eyeOf = (world, e) => add(e.pos, scale(e.up, world.tuning.PLAYER.eye));

// The point of `other` e can see, its body first, else its head over a horizon, or null.
export function sightOf(world, e, other) {
  if (!other.alive || other === e) return null;
  const eye = eyeOf(world, e);
  for (const [c] of hitSpheres(other.pos, other.up)) {
    if (dist(eye, c) > world.tuning.BOT.sight) return null;
    if (!segmentHit(world.system, world.poses, eye, c)) return c;
  }
  return null;
}

export const canSee = (world, e, other) => sightOf(world, e, other) !== null;

// Notes who e sees now in brain.seen: { first, last, body, rel }, `first` when this sighting began (losing
// sight starts a new one); where it was as an offset from the body it stood on or was nearest, since the
// body moves on.
export function look(world, e, brain) {
  const t = world.t;
  for (const o of Object.values(world.entities)) {
    if (o === e || o.kind !== "player") continue;
    const at = sightOf(world, e, o);
    if (!at) continue;
    const s = brain.seen[o.id];
    const fresh = !s || t - s.last > 2 * world.tuning.TICK + 1e-9;
    // In the air or on a comet (which carries them off), the body nearest them: where to look for them next.
    const ground = o.groundId && world.system.byId[o.groundId].kind !== "comet" ? o.groundId : null;
    const body = ground ?? nearestBody(world, o, false).id;
    brain.seen[o.id] = { first: fresh ? t : s.first, last: t, body, rel: sub(at, world.poses[body].pos) };
  }
}

// Where a sighting was, now.
export const seenAt = (world, s) => add(world.poses[s.body].pos, s.rel);
