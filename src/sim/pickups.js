// Pickups: health, weapons, ammo and extra booster fuel at fixed spots on the bodies. Players take one by
// standing on it, but only when it helps them, so a full player leaves it for someone who needs it.
import { add, scale, dist } from "./vec.js";
import { radiusAt } from "./shape.js";

export function pickupPos(world, pickup, poses) {
  return add(poses[pickup.body].pos, scale(pickup.dir, radiusAt(world.system.byId[pickup.body], pickup.dir)));
}

export const pickupReady = (world, pickup) => world.t >= (world.pickups[pickup.id]?.readyAt ?? 0);

// Whether pk would help e: what standing on it does (take), asked without taking it, so a bot can tell.
export function wouldTake(world, e, pk) {
  const { BOOST, PLAYER, PICKUP, WEAPONS } = world.tuning;
  const ammo = pk.weapon && WEAPONS[pk.weapon].ammo;
  switch (pk.kind) {
    case "health":
      return e.health < PLAYER.health;
    case "fuel":
      return e.fuel < BOOST.fuel * PICKUP.fuelMax;
    case "weapon":
      return !e.weapons.includes(pk.weapon) || (e.ammo[pk.weapon] || 0) < ammo.max;
    case "ammo":
      return (e.ammo[pk.weapon] || 0) < ammo.max;
  }
  return false;
}

// Applies the pickup to e if it helps; returns whether it did.
function take(world, e, pk) {
  if (!wouldTake(world, e, pk)) return false;
  const { PICKUP, BOOST, PLAYER, WEAPONS } = world.tuning;
  const ammo = pk.weapon && WEAPONS[pk.weapon].ammo;
  const add = (n) => (e.ammo[pk.weapon] = Math.min(ammo.max, (e.ammo[pk.weapon] || 0) + n));
  switch (pk.kind) {
    case "health":
      e.health = Math.min(PLAYER.health, e.health + PICKUP.health);
      break;
    case "fuel":
      e.fuel = BOOST.fuel * PICKUP.fuelMax;
      break;
    case "weapon":
      if (!e.weapons.includes(pk.weapon)) {
        e.weapons.push(pk.weapon);
        e.weapon = pk.weapon; // a new weapon goes straight into your hand
      }
      add(ammo.pickup);
      break;
    case "ammo":
      add(ammo.box);
      break;
  }
  return true;
}

export function stepPickups(world) {
  const { PICKUP, PICKUPS } = world.tuning;
  for (const pk of PICKUPS) {
    if (!pickupReady(world, pk)) continue;
    const at = pickupPos(world, pk, world.poses);
    for (const e of Object.values(world.entities)) {
      if (e.kind !== "player" || !e.alive || dist(e.pos, at) >= PICKUP.touch) continue;
      if (!take(world, e, pk)) continue;
      world.pickups[pk.id] = { readyAt: world.t + PICKUP.respawn[pk.kind] };
      world.events.push({ type: "pickup", id: e.id, pickupId: pk.id });
      break;
    }
  }
}
