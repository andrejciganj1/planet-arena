// A bot's mind: it reads the world as a person at the screen could and answers with an input record, the
// only way it acts on the game, so it plays by exactly the rules everyone does.
import { NO_INPUT } from "../entity.js";
import { hashRand } from "../weapons.js";

// seen: who it has had in sight (senses.js); phase: where its aim's drift starts, its own for each bot.
export function createBrain(id) {
  const r = hashRand(`bot|${id}`);
  return { id, seen: {}, phase: [2 * Math.PI * r(), 2 * Math.PI * r()] };
}

export function thinkBot(world, e, brain, dt) {
  return NO_INPUT;
}
