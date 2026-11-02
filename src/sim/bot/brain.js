// A bot's mind: it reads the world as a person at the screen could and answers with an input record, the
// only way it acts on the game, so it plays by exactly the rules everyone does.
import { NO_INPUT } from "../entity.js";

export function createBrain(id) {
  return { id };
}

export function thinkBot(world, e, brain, dt) {
  return NO_INPUT;
}
