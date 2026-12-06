// How a bot aims and shoots: at what it can see, after a person's reaction time, turning no faster than a
// hand on a mouse, with a slow drift in its aim and an imperfect lead on a moving target.
import { add, sub, scale, dist, norm, cross, len, anyPerpendicular } from "../vec.js";
import { gravityAt } from "../gravity.js";
import { hitCentre, worldVel } from "../entity.js";
import { sightOf } from "./senses.js";
import { lookToward, aimError } from "./control.js";
import { ROCKET, WEAPONS, BOT as DEFAULT_BOT } from "../../tuning.js";

// The weapon for a target d m off: the first preferred one e holds with ammo whose band takes d, or null
// when none reaches (a person wouldn't waste the shots). A rocket closer than its splash and BOT.rocketMargin
// would blow the shooter up too.
export function pickWeapon(e, d, BOT = DEFAULT_BOT) {
  const { bands, prefer } = BOT;
  for (const w of prefer) {
    if (!e.weapons.includes(w) || (WEAPONS[w].ammo && !(e.ammo[w] > 0))) continue;
    if (w === "rocket" && d < ROCKET.splash + BOT.rocketMargin) continue;
    if (d >= bands[w][0] && d <= bands[w][1]) return w;
  }
  return null;
}

// Where to point to hit foe with `weapon`: the part of it in sight, led by BOT.lead of how it moves against
// e over the flight time and lifted against the fall, plus e's slow drift. A ray or a blade has no flight.
export function aimAt(world, e, foe, brain, weapon = e.weapon) {
  const { PLAYER, WEAPONS, BOT } = world.tuning;
  const eye = add(e.pos, scale(e.up, PLAYER.eye));
  const at = sightOf(world, e, foe) ?? hitCentre(foe);
  const spec = WEAPONS[weapon], fly = spec.speed ? dist(eye, at) / spec.speed : 0;
  let point = add(at, scale(sub(worldVel(world, foe), worldVel(world, e)), fly * BOT.lead));
  if (fly > 0) point = sub(point, scale(gravityAt(world.system, world.poses, scale(add(eye, at), 0.5)), 0.5 * fly * fly));
  const dir = norm(sub(point, eye));
  let u = cross(dir, e.up);
  u = len(u) > 1e-6 ? norm(u) : anyPerpendicular(dir);
  // The drift is about the same size on the target near or far, as a person's would be, but a close target
  // moves across the view too fast to hold, so up close it is capped as an angle.
  const size = Math.min(BOT.wobbleMax, BOT.wobble / Math.max(1, dist(eye, at)));
  const v = cross(u, dir), w = 2 * Math.PI * BOT.wobbleRate * world.t;
  const a = size * Math.sin(w + brain.phase[0]), b = size * Math.sin(1.37 * w + brain.phase[1]);
  return norm(add(dir, add(scale(u, a), scale(v, b))));
}

// The look, weapon and trigger to fight foe this tick. It fires only at someone in sight for BOT.react s,
// with its view within BOT.fireCone of its aim and the right weapon already in hand. A blade swings once
// the foe is anywhere in its arc, as a person's would, without lining up.
export function shootAt(world, e, foe, brain, dt) {
  const { PLAYER, BOT, WEAPONS } = world.tuning;
  const eye = add(e.pos, scale(e.up, PLAYER.eye));
  const at = sightOf(world, e, foe), seen = brain.seen[foe.id];
  const weapon = pickWeapon(e, dist(eye, at ?? hitCentre(foe)), BOT);
  const dir = aimAt(world, e, foe, brain, weapon ?? e.weapon);
  const ready = !!at && !!seen && world.t - seen.first >= BOT.react - 1e-9;
  return {
    ...lookToward(e, dir, BOT.turn * dt),
    weapon: weapon && weapon !== e.weapon ? weapon : null,
    fire: ready && weapon === e.weapon && aimError(e, dir) < (WEAPONS[weapon].type === "blade" ? (WEAPONS[weapon].arc * Math.PI) / 180 : BOT.fireCone),
  };
}
