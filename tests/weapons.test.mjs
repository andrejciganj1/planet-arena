import { test } from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/tuning.js";
import { createWorld as newWorld, stepWorld, spawnPoint } from "../src/sim/world.js";
import { fire, explode } from "../src/sim/weapons.js";
import { createEntity, standOn, hitCentre, hitSpheres, viewDir, NO_INPUT } from "../src/sim/entity.js";
import { surfaceInfo } from "../src/sim/collide.js";
import { add, sub, scale, norm, dist, dot, len, cross, projectOnPlane, anyPerpendicular } from "../src/sim/vec.js";
import { stepProjectiles } from "../src/sim/weapons.js";

const { TICK, ROCKET, PISTOL, PLAYER } = tuning;

// The solo world with a second player, "target", standing on the tiny planet to shoot at.
function createWorld(t) {
  const w = newWorld(t), { pos, up } = spawnPoint(w, "tiny", "target");
  standOn((w.entities.target = createEntity("target", "player", pos, up)), "tiny");
  return w;
}
// A world without pads, so a blast or a landing can't hit one by chance (pads have their own tests).
const padless = () => ({ ...createWorld(tuning), pads: [] });
// The target and the player moved to stand on chosen bodies at direction u.
function put(w, id, bodyId, u) {
  const b = w.system.byId[bodyId], e = w.entities[id];
  Object.assign(e, createEntity(e.id, e.kind, add(w.poses[bodyId].pos, scale(u, b.radius)), u));
  standOn(e, bodyId);
  return e;
}
const sunward = (w, id) => norm(sub(w.poses.sun.pos, w.poses[id].pos));
const run = (w, secs, inputs = {}, each = null) => {
  for (let i = 0; i < secs / TICK; i++) {
    stepWorld(w, typeof inputs === "function" ? inputs() : inputs, TICK);
    if (each && each()) return true;
  }
  return false;
};
// Hands e weapon w with n rounds and puts it in hand.
function arm(e, w, n = 15) {
  if (!e.weapons.includes(w)) e.weapons.push(w);
  e.ammo[w] = n;
  e.weapon = w;
}
// Keeps the far entity out of the way.
const park = (w, id) => put(w, id, "heavy", [0, -1, 0]);

test("a pistol bullet fired level on the mid planet falls with gravity", () => {
  const w = createWorld(tuning);
  park(w, "target");
  const p = put(w, "player", "mid", [0, 1, 0]);
  assert.equal(fire(w, p), true);
  const b = w.projectiles[0];
  const start = [...b.pos], v0 = [...b.vel], t0 = w.t;
  run(w, 0.1);
  const straight = add(start, scale(v0, w.t - t0));
  const drop = sub(b.pos, straight);
  assert.ok(dot(drop, [0, -1, 0]) > 0.02, `drop ${drop}`);
  assert.equal(b.kind, "pistol");
});

test("a rocket curves towards the planet it was fired across", () => {
  const w = createWorld(tuning);
  park(w, "target");
  const p = put(w, "player", "mid", [0, 1, 0]);
  arm(p, "rocket");
  fire(w, p);
  const r = w.projectiles[0];
  const start = [...r.pos], v0 = [...r.vel], t0 = w.t;
  run(w, 0.3);
  assert.equal(w.projectiles[0], r, "still flying");
  const straight = add(start, scale(v0, w.t - t0));
  assert.ok(dist(r.pos, w.poses.mid.pos) < dist(straight, w.poses.mid.pos) - 0.2);
});

test("a rocket that hits the ground explodes there", () => {
  const w = createWorld(tuning);
  park(w, "target");
  const p = put(w, "player", "mid", norm([1, 1, 0]));
  arm(p, "rocket");
  p.pitch = -Math.PI / 2;
  run(w, 0.1, { player: { ...NO_INPUT, fire: true } });
  const ex = w.events.find((e) => e.type === "explode");
  assert.ok(ex, "exploded");
  assert.ok(dist(ex.pos, p.pos) < 0.5 || dist(ex.pos, surfaceInfo(w.system.byId.mid, w.poses.mid, p.pos).point) < 0.5);
  assert.equal(w.projectiles.length, 0);
});

test("splash damage falls off with distance and stops at the radius", () => {
  for (const d of [0.5, 2, 3.5, ROCKET.splash + 0.1]) {
    const w = createWorld(tuning);
    const e = w.entities.target;
    const at = sub(hitSpheres(e.pos, e.up)[0][0], scale(e.up, d)); // d below the body centre, the nearer sphere
    explode(w, at, "player");
    const want = d < ROCKET.splash ? ROCKET.damage * (1 - d / ROCKET.splash) : 0;
    assert.ok(Math.abs(PLAYER.health - e.health - want) < 1e-9, `d=${d}`);
    assert.equal(w.events.some((x) => x.type === "hit"), want > 0);
    if (want > 0) assert.equal(e.lastHitBy, "player");
  }
});

test("a rocket jump on the heavy planet lifts the player and lands them back", () => {
  const w = padless();
  park(w, "target");
  w.entities.target.pos = add(w.entities.target.pos, [0, 0, 0]);
  const p = put(w, "player", "heavy", norm([0, 1, 1]));
  arm(p, "rocket");
  p.pitch = -Math.PI / 2;
  let top = 0, left = false, shot = false;
  const once = () => (shot ? {} : ((shot = true), { player: { ...NO_INPUT, fire: true } }));
  const back = run(w, 10, once, () => {
    top = Math.max(top, surfaceInfo(w.system.byId.heavy, w.poses.heavy, p.pos).dist);
    if (!p.groundId) left = true;
    return left && p.groundId === "heavy";
  });
  assert.ok(top > 3, `top ${top}`);
  assert.ok(back && p.alive);
  assert.ok(p.health < PLAYER.health && p.health > 0);
});

// The strongest blast a real rocket delivers: bursting on the ground at the feet.
const blastUnder = (w, e, owner) => explode(w, e.pos, owner);

test("a rocket under the target on the tiny planet sends it into the sun", () => {
  for (const t of [0, 45, 90]) {
    const w = padless();
    // The blast alone: a flare in the fall could burn the target first, a hazard of its own (flares.test.mjs).
    w.tuning = { ...w.tuning, FLARE: { ...w.tuning.FLARE, first: Infinity } };
    run(w, t);
    put(w, "player", "mid", [0, 1, 0]);
    const d = put(w, "target", "tiny", sunward(w, "tiny"));
    blastUnder(w, d, "player");
    const died = run(w, 20, {}, () => w.events.some((e) => e.type === "death"));
    assert.ok(died, `t=${t}`);
    const { type, id, cause } = w.events.find((e) => e.type === "death");
    assert.deepEqual({ type, id, cause }, { type: "death", id: "target", cause: "sun" });
  }
});

test("the same blast on the heavy planet doesn't throw the target off", () => {
  const w = padless();
  const d = put(w, "target", "heavy", sunward(w, "heavy"));
  blastUnder(w, d, "player");
  assert.equal(d.groundId, null);
  const back = run(w, 5, {}, () => d.groundId === "heavy");
  assert.ok(back && d.alive);
});

test("thrown off the tiny planet, a full booster can bring you back", () => {
  for (const t of [0, 45, 90]) {
    const w = padless();
    run(w, t);
    park(w, "target");
    const p = put(w, "player", "tiny", sunward(w, "tiny"));
    blastUnder(w, p, "target");
    // Aim at the planet's centre and boost ahead.
    const aim = () => {
      const to = norm(sub(w.poses.tiny.pos, hitCentre(p)));
      const f = projectOnPlane(to, p.up);
      if (len(f) > 1e-6) p.forward = norm(f);
      p.pitch = Math.asin(Math.max(-1, Math.min(1, dot(to, p.up))));
      return { player: { ...NO_INPUT, boost: true, move: [0, 1] } };
    };
    const back = run(w, 20, aim, () => p.groundId === "tiny" || !p.alive);
    assert.ok(back && p.alive && p.groundId === "tiny", `t=${t}`);
  }
});

test("fire honours the cooldown, and the weapon input switches weapons", () => {
  const w = createWorld(tuning);
  const p = w.entities.player;
  assert.equal(fire(w, p), true);
  assert.equal(fire(w, p), false);
  run(w, PISTOL.cooldown + TICK);
  assert.equal(fire(w, p), true);
  arm(p, "rocket");
  p.weapon = "pistol";
  stepWorld(w, { player: { ...NO_INPUT, weapon: "rocket" } }, TICK);
  assert.equal(p.weapon, "rocket");
  run(w, ROCKET.cooldown);
  fire(w, p);
  assert.equal(w.projectiles.at(-1).kind, "rocket");
  // A projectile carries the shooter's velocity: on a moving planet, the planet's.
  const r = w.projectiles.at(-1);
  assert.ok(Math.abs(len(sub(r.vel, w.poses.mid.vel)) - ROCKET.speed) < 0.5);
});

test("you start with the pistol in hand and the blade carried, and a key for a weapon you don't hold does nothing", () => {
  const w = padless(), p = w.entities.player;
  assert.deepEqual(p.weapons, ["pistol", "blade"]);
  assert.equal(p.weapon, "pistol");
  stepWorld(w, { player: { ...NO_INPUT, weapon: "rocket" } }, TICK);
  assert.equal(p.weapon, "pistol");
});

test("a held weapon spends one ammo per shot, and an empty one hands you the pistol", () => {
  const w = padless(), p = w.entities.player;
  arm(p, "rocket", 2);
  assert.equal(fire(w, p), true);
  assert.equal(p.ammo.rocket, 1);
  run(w, ROCKET.cooldown + TICK);
  assert.equal(fire(w, p), true);
  assert.equal(p.ammo.rocket, 0);
  assert.equal(p.weapon, "pistol");
  run(w, ROCKET.cooldown + TICK);
  assert.equal(fire(w, p), true);
  assert.equal(w.projectiles.at(-1).kind, "pistol");
});

test("the pistol never runs out", () => {
  const w = padless(), p = w.entities.player;
  for (let i = 0; i < 50; i++) {
    assert.equal(fire(w, p), true, `shot ${i}`);
    p.cooldown = 0;
  }
  assert.equal(p.ammo.pistol, undefined);
});

test("respawning gives the pistol and the blade only", () => {
  const w = padless(), p = w.entities.player;
  arm(p, "rocket");
  arm(p, "shotgun", 8);
  p.pos = add(w.poses.sun.pos, [0, w.system.byId.sun.radius - 1, 0]);
  p.groundId = null;
  run(w, PLAYER.respawn + 0.5);
  assert.ok(p.alive);
  assert.deepEqual(p.weapons, ["pistol", "blade"]);
  assert.deepEqual(p.ammo, {});
  assert.equal(p.weapon, "pistol");
});

// Shooter (player) and target held still in open space, far above the planets' plane, the shooter
// looking straight at the target from `range` m. Returns the world and a step that keeps them in place.
function range(rangeM, weapon, opts = {}) {
  const w = padless(), p = w.entities.player, d = w.entities.target;
  const eye = [0, 150, 0], dir = [1, 0, 0], up = [0, 1, 0];
  const place = () => {
    Object.assign(p, { pos: sub(eye, scale(up, PLAYER.eye)), vel: [0, 0, 0], up, forward: dir, pitch: 0, groundId: null, airTime: 0 });
    Object.assign(d, { pos: sub(add(eye, scale(dir, rangeM)), scale(up, PLAYER.hit.body.at)), vel: [0, 0, 0], up, groundId: null, airTime: 0 });
  };
  place();
  d.health = opts.health ?? 1e9;
  if (weapon !== "pistol") arm(p, weapon, 1e6);
  return { w, p, d, eye, dir, place };
}
const damageTo = (w, id) => w.events.filter((e) => e.type === "hit" && e.id === id).reduce((a, e) => a + e.damage, 0);

test("the railgun hits instantly along a straight line", () => {
  const { w, p } = range(60, "railgun");
  stepWorld(w, { player: { ...NO_INPUT, fire: true } }, TICK);
  assert.equal(damageTo(w, "target"), tuning.WEAPONS.railgun.damage);
  // The shooter drifts and turns a hair during the tick, so the eye and view are taken after it.
  const eye = add(p.pos, scale(p.up, PLAYER.eye)), dir = viewDir(p);
  const beam = w.events.find((e) => e.type === "beam");
  assert.ok(beam && dist(beam.from, eye) < 1e-9, "beam from the eye");
  // The beam ends on the view line, at the target's hit sphere and the shot margin.
  const off = sub(beam.to, eye), along = dot(off, dir);
  // Off the line by nothing; along it, at the target's near side (its up turns a little in the tick).
  const near = 60 - PLAYER.hit.body.r - tuning.SHOT.margin;
  assert.ok(len(sub(off, scale(dir, along))) < 1e-6 && Math.abs(along - near) < 0.1, JSON.stringify(beam.to));
  assert.equal(w.projectiles.length, 0);
});

test("a shot that passes within SHOT.margin of a hit sphere still hits; farther off, it misses", () => {
  for (const weapon of ["railgun", "pistol"]) {
    for (const [off, hits] of [[0.1, true], [0.3, false]]) {
      const { w, d, place } = range(10, weapon);
      // Beside the body sphere, level with its centre; the head sphere is well clear of the line either way.
      const hold = () => (place(), (d.pos = add(d.pos, [0, 0, PLAYER.hit.body.r + off])));
      hold();
      stepWorld(w, { player: { ...NO_INPUT, fire: true } }, TICK);
      for (let i = 0; i < 20; i++) hold(), stepWorld(w, {}, TICK);
      assert.equal(damageTo(w, "target") > 0, hits, `${weapon}, ${off} m beyond the sphere`);
    }
  }
  assert.ok(tuning.SHOT.margin > 0.1 && tuning.SHOT.margin < 0.3, "the cases above bracket the margin");
});

test("the beam event carries its owner and the burn event its position", () => {
  // The burn half is in asteroids.test.mjs. Sounds tell your own beam (sounded from your shot count) from
  // another's by its owner.
  const { w } = range(60, "railgun");
  stepWorld(w, { player: { ...NO_INPUT, fire: true } }, TICK);
  assert.deepEqual(w.events.filter((e) => e.type === "beam").map((e) => e.owner), ["player"]);
});

test("shotgun pellets push the target, not the shooter, and vanish beyond 35 m", () => {
  const shot = range(3, "shotgun"), twin = range(3, "shotgun");
  stepWorld(shot.w, { player: { ...NO_INPUT, fire: true } }, TICK);
  stepWorld(twin.w, {}, TICK);
  for (let i = 0; i < 10; i++) [shot, twin].forEach((x) => stepWorld(x.w, {}, TICK));
  assert.ok(damageTo(shot.w, "target") > 0);
  assert.ok(dot(sub(shot.d.vel, twin.d.vel), shot.dir) > 1, "target pushed along the shot");
  assert.ok(dist(shot.p.vel, twin.p.vel) < 1e-9, "shooter not pushed");
  const far = range(40, "shotgun");
  far.w.events.length = 0;
  for (let i = 0; i < 60; i++) {
    stepWorld(far.w, i === 0 ? { player: { ...NO_INPUT, fire: true } } : {}, TICK);
    far.place();
  }
  assert.equal(damageTo(far.w, "target"), 0);
});

test("a 600 m/s sniper bullet still hits a small target and doesn't pass through a planet's edge", () => {
  const { w, place } = range(100, "sniper");
  for (let i = 0; i < 30; i++) {
    stepWorld(w, i === 0 ? { player: { ...NO_INPUT, fire: true } } : {}, TICK);
    place();
  }
  assert.equal(damageTo(w, "target"), tuning.WEAPONS.sniper.damage);
  // A bullet along a chord 0.3 m inside the tiny planet's surface.
  const w2 = padless(), tiny = w2.system.byId.tiny, c = w2.poses.tiny.pos;
  const side = anyPerpendicular([0, 1, 0]), h = tiny.radius - 0.3;
  const start = add(add(c, scale([0, 1, 0], h)), scale(side, -40));
  w2.projectiles.push({ kind: "sniper", owner: "player", age: 1, pos: start, vel: add(scale(side, 600), w2.poses.tiny.vel) });
  for (let i = 0; i < 12; i++) stepProjectiles(w2, TICK);
  assert.equal(w2.projectiles.length, 0, "stopped by the planet");
});

test("the same seed fires the same spread", () => {
  const a = range(25, "minigun"), b = range(25, "minigun");
  for (let i = 0; i < 20; i++) {
    for (const x of [a, b]) {
      x.p.cooldown = 0;
      fire(x.w, x.p);
    }
  }
  assert.deepEqual(a.w.projectiles.map((q) => q.vel), b.w.projectiles.map((q) => q.vel));
  assert.ok(new Set(a.w.projectiles.map((q) => q.vel.join())).size > 1, "spread varies");
});

test("spread depends only on who fires and which shot: the world's random numbers don't change it", () => {
  const a = range(25, "minigun"), b = range(25, "minigun");
  for (let i = 0; i < 20; i++) {
    for (const x of [a, b]) {
      x.p.cooldown = 0;
      if (x === b) for (let k = 0; k < 7; k++) b.w.rand();
      fire(x.w, x.p);
    }
  }
  assert.deepEqual(a.w.projectiles.map((q) => q.vel), b.w.projectiles.map((q) => q.vel));
  assert.deepEqual(a.w.projectiles.map((q) => q.id), Array.from({ length: 20 }, (_, i) => `player.${i}.0`));
  assert.ok(new Set(a.w.projectiles.map((q) => q.vel.join())).size > 1, "spread varies");
});

test("shotgun pellets of one shot share the shot number and differ by pellet", () => {
  const { w, p } = range(25, "shotgun");
  fire(w, p);
  assert.deepEqual(w.projectiles.map((q) => q.id), Array.from({ length: 10 }, (_, k) => `player.0.${k}`));
  assert.equal(p.shots, 1);
});

test("no weapon is simply better: shotgun, minigun and a long gun each win at some range", () => {
  const dps = (weapon, m) => {
    const { w, place } = range(m, weapon);
    for (let i = 0; i < 10 / TICK; i++) {
      stepWorld(w, { player: { ...NO_INPUT, fire: true } }, TICK);
      place();
    }
    return damageTo(w, "target") / 10;
  };
  const best = (m) => {
    const table = Object.fromEntries(["pistol", "shotgun", "minigun", "sniper", "railgun"].map((k) => [k, dps(k, m)]));
    return [Object.entries(table).sort((x, y) => y[1] - x[1])[0][0], table];
  };
  const [at5, t5] = best(5), [at25, t25] = best(25), [at80, t80] = best(80);
  assert.equal(at5, "shotgun", JSON.stringify(t5));
  assert.equal(at25, "minigun", JSON.stringify(t25));
  assert.ok(at80 === "railgun" || at80 === "sniper", JSON.stringify(t80));
});

// A standing target 20 m ahead of the shooter, its feet `h` below the shooter's level line (so the line
// meets it `h` m above its feet). Gravity is too weak over 20 m to bend the bullet visibly.
function level(weapon, h) {
  const { w, p, d, eye, dir, up } = (() => { const r = range(20, weapon); return { ...r, up: [0, 1, 0] }; })();
  d.pos = sub(add(eye, scale(dir, 20)), scale(up, h));
  return { w, p, d };
}
test("a shot at the head hits: 1.6 m up, where today's sphere misses", () => {
  assert.ok(1.6 - PLAYER.radius * 2 > 0.1, "1.6 m is above the old sphere");
  for (const weapon of ["railgun", "pistol"]) {
    const { w, p } = level(weapon, 1.6);
    assert.ok(fire(w, p), weapon);
    if (weapon === "pistol") for (let i = 0; i < 20; i++) stepProjectiles(w, TICK);
    assert.ok(w.events.some((e) => e.type === "hit" && e.id === "target"), `${weapon} hit the head`);
  }
});

test("a shot just over the helmet and the shot margin misses", () => {
  const { w, p } = level("railgun", PLAYER.hit.head.at + PLAYER.hit.head.r + tuning.SHOT.margin + 0.05);
  fire(w, p);
  assert.ok(!w.events.some((e) => e.type === "hit"));
});

test("a blast is measured to the nearer sphere", () => {
  const w = padless(), e = w.entities.target;
  const [head] = hitSpheres(e.pos, e.up)[1];
  const at = add(head, scale(e.up, 1.0));
  assert.ok(dist(at, hitSpheres(e.pos, e.up)[0][0]) > 1.8, "1.85 m from the body centre");
  explode(w, at, "player");
  const dmg = PLAYER.health - e.health;
  assert.ok(Math.abs(dmg - ROCKET.damage * (1 - 1.0 / ROCKET.splash)) < 1e-9, `${dmg}`);
});

// The energy blade. The gap is from the swinger's eye to the nearest surface of the target's hit spheres.
const BLADE = tuning.WEAPONS.blade;
const eyeOf = (e) => add(e.pos, scale(e.up, PLAYER.eye));
const gap = (from, e) => Math.min(...hitSpheres(e.pos, e.up).map(([c, r]) => dist(from, c) - r));
// dir turned by `deg` degrees about up.
const turned = (dir, up, deg) => { const a = (deg * Math.PI) / 180; return add(scale(dir, Math.cos(a)), scale(cross(up, dir), Math.sin(a))); };
// The target's body sphere centre put at `at`, still and upright, in range()'s open space.
const standAt = (d, at) => Object.assign(d, { pos: sub(at, [0, PLAYER.hit.body.at, 0]), vel: [0, 0, 0], up: [0, 1, 0] });

test("a swing hits someone 2 m in front for 30 and shoves them away", () => {
  const w = padless(), mid = w.system.byId.mid;
  park(w, "target");
  const p = put(w, "player", "mid", [0, 1, 0]);
  const d = put(w, "target", "mid", norm(add([0, 1, 0], scale(p.forward, 2.2 / mid.radius))));
  p.weapon = "blade";
  assert.ok(gap(eyeOf(p), d) > 1.8 && gap(eyeOf(p), d) < BLADE.reach, `${gap(eyeOf(p), d)}`);
  const away = norm(sub(hitSpheres(d.pos, d.up)[0][0], eyeOf(p)));
  w.events.length = 0;
  assert.ok(fire(w, p));
  assert.equal(d.health, PLAYER.health - 30);
  assert.deepEqual(w.events.filter((e) => e.type === "hit").map(({ id, by, damage, weapon }) => ({ id, by, damage, weapon })),
    [{ id: "target", by: "player", damage: 30, weapon: "blade" }]);
  assert.equal(d.groundId, null);
  assert.ok(dot(sub(d.vel, w.poses.mid.vel), away) > 0.5, "shoved away from the swinger");
  assert.equal(p.health, PLAYER.health);
});

test("a swing misses someone 3 m off, and someone 2 m away but 80 degrees to the side", () => {
  const far = range(3.5, "blade");
  assert.ok(gap(far.eye, far.d) > 2.9);
  fire(far.w, far.p);
  assert.equal(damageTo(far.w, "target"), 0);
  const side = range(2, "blade");
  standAt(side.d, add(side.eye, scale(turned(side.dir, [0, 1, 0], 80), 2)));
  fire(side.w, side.p);
  assert.equal(damageTo(side.w, "target"), 0);
});

test("a swing reaches someone 50 degrees to the side, and someone 1.5 m above, mid-jump", () => {
  const side = range(2, "blade");
  standAt(side.d, add(side.eye, scale(turned(side.dir, [0, 1, 0], 50), 2)));
  fire(side.w, side.p);
  assert.equal(damageTo(side.w, "target"), BLADE.damage);
  const above = range(2, "blade");
  standAt(above.d, add(above.eye, add(scale(above.dir, 1), [0, 1.5, 0])));
  fire(above.w, above.p);
  assert.equal(damageTo(above.w, "target"), BLADE.damage);
});

test("one swing hits everyone in the arc", () => {
  const { w, p, d, eye, dir } = range(1.9, "blade");
  const o = (w.entities.other = createEntity("other", "player", [0, 0, 0], [0, 1, 0]));
  standAt(o, add(eye, scale(turned(dir, [0, 1, 0], -20), 2.4)));
  d.health = o.health = PLAYER.health;
  fire(w, p);
  assert.equal(d.health, PLAYER.health - BLADE.damage);
  assert.equal(o.health, PLAYER.health - BLADE.damage);
});

test("a swing doesn't hit through a body", () => {
  for (const between of [true, false]) {
    const { w, p, eye, dir } = range(2.2, "blade");
    if (between) {
      // A pebble of a moon between eye and target. fire() alone doesn't move the bodies on.
      const pebble = { id: "pebble", radius: 0.6 }; // big enough to hide the head too
      w.system = { ...w.system, bodies: [...w.system.bodies, pebble], byId: { ...w.system.byId, pebble } };
      w.poses = { ...w.poses, pebble: { pos: add(eye, scale(dir, 1)), vel: [0, 0, 0] } };
    }
    fire(w, p);
    assert.equal(damageTo(w, "target"), between ? 0 : BLADE.damage, between ? "behind the pebble" : "in the open");
  }
});

test("a swing never hurts the swinger, a dead player, or an asteroid", () => {
  const { w, p, d, eye, dir } = range(2, "blade");
  d.alive = false;
  const rock = { id: "rock", pos: add(eye, scale(dir, 1.5)), vel: [0, 0, 0] };
  w.asteroids = [rock];
  w.events.length = 0;
  assert.ok(fire(w, p));
  assert.equal(p.health, PLAYER.health);
  assert.deepEqual(w.events.filter((e) => e.type === "hit" || e.type === "explode"), []);
  assert.deepEqual(w.asteroids, [rock]);
});

test("four swings kill from full health, 0.5 s apart", () => {
  const { w, d, place } = range(2.2, "blade", { health: PLAYER.health });
  const at = [];
  for (let i = 0; i < 1.6 / TICK; i++) {
    const before = d.health;
    stepWorld(w, { player: { ...NO_INPUT, fire: true } }, TICK);
    if (d.health < before) at.push(w.t);
    if (d.alive) place();
  }
  assert.equal(at.length, 4, JSON.stringify(at));
  assert.ok(!d.alive, "dead after the fourth");
  assert.ok(at[3] - at[0] >= 3 * BLADE.cooldown - 1e-9, JSON.stringify(at));
});

test("switching from the pistol to the blade keeps the pistol's cooldown", () => {
  const { w, p } = range(2.2, "pistol");
  assert.ok(fire(w, p));
  p.weapon = "blade";
  assert.equal(fire(w, p), false);
  run(w, PISTOL.cooldown - 2 * TICK);
  assert.equal(fire(w, p), false, "still cooling");
  run(w, 3 * TICK);
  assert.equal(fire(w, p), true);
});

test("a cosmetic world's swing hurts and shoves nobody", () => {
  const { w, p, d } = range(2, "blade");
  w.cosmetic = true;
  w.selfId = "player";
  const health = d.health, vel = [...d.vel];
  assert.ok(fire(w, p), "the swing still happens, for its look and sound");
  assert.equal(d.health, health);
  assert.deepEqual(d.vel, vel);
});
