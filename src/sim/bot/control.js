// A bot's hands on the controls: turning the view and running, in the input record's own terms, so it moves
// exactly as a person's mouse and keys would move it.
import { sub, dot, cross, len, norm, projectOnPlane } from "../vec.js";
import { viewDir } from "../entity.js";

const MAX_PITCH = (89 * Math.PI) / 180;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Radians between e's view and dir.
export const aimError = (e, dir) => Math.acos(clamp(dot(viewDir(e), norm(dir)), -1, 1));

// The look input that turns e's view towards unit dir by at most maxTurn radians. stepEntity turns forward
// about up by -yawDelta and adds pitchDelta to the pitch.
export function lookToward(e, dir, maxTurn) {
  const flat = projectOnPlane(dir, e.up);
  const yaw = len(flat) > 1e-9 ? Math.atan2(dot(cross(e.forward, norm(flat)), e.up), dot(e.forward, norm(flat))) : 0;
  let yawDelta = -yaw;
  let pitchDelta = clamp(Math.asin(clamp(dot(dir, e.up), -1, 1)), -MAX_PITCH, MAX_PITCH) - e.pitch;
  const turn = Math.hypot(yawDelta * Math.cos(e.pitch), pitchDelta);
  if (turn > maxTurn) {
    const k = maxTurn / turn;
    yawDelta *= k;
    pitchDelta *= k;
  }
  return { yawDelta, pitchDelta };
}

// The move input that runs along dir (flattened onto the ground) whatever way e looks.
export function moveToward(e, dir) {
  const flat = projectOnPlane(dir, e.up);
  if (len(flat) < 1e-9) return [0, 0];
  const d = norm(flat), fwd = norm(projectOnPlane(e.forward, e.up)), rt = norm(cross(fwd, e.up));
  return [dot(d, rt), dot(d, fwd)];
}

// Along the surface of e's ground body towards point: the great circle's direction at e. Off the ground,
// or with point straight through the body, it falls back to the flat way there (or straight on).
export function headingTo(world, e, point) {
  if (e.groundId) {
    const c = world.poses[e.groundId].pos;
    const way = projectOnPlane(norm(sub(point, c)), norm(sub(e.pos, c)));
    if (len(way) > 1e-6) return norm(way);
  }
  const flat = projectOnPlane(sub(point, e.pos), e.up);
  return len(flat) > 1e-6 ? norm(flat) : e.forward;
}
