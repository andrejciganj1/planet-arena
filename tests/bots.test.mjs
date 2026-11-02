import { test } from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/tuning.js";
import { createWorld, stepWorld, addPlayer, removePlayer } from "../src/sim/world.js";
import { explode } from "../src/sim/weapons.js";
import { hitCentre } from "../src/sim/entity.js";
import { add } from "../src/sim/vec.js";
import { snapshot } from "../src/net/protocol.js";

const { TICK, COLOURS, BOT } = tuning;

const botIds = (w) => Object.keys(w.players).filter((id) => w.players[id].bot);

test("solo fills to 4 with 3 bots; fill 0 has none", () => {
  const w = createWorld(tuning, { fill: 4 });
  const bots = botIds(w);
  assert.equal(bots.length, 3);
  for (const id of bots) {
    assert.equal(w.entities[id].kind, "player");
    assert.ok(w.brains[id], `${id} has a brain`);
  }
  const plain = createWorld(tuning);
  assert.deepEqual(Object.keys(plain.players), ["player"]);
  assert.equal(plain.entities.dummy, undefined);
});

test("online: people take bots' places and give them back", () => {
  const w = createWorld(tuning, { solo: false, fill: 4 });
  const count = () => botIds(w).length;
  assert.equal(count(), 4);
  addPlayer(w, "p1", { name: "A", colour: COLOURS[1] });
  assert.equal(count(), 3);
  addPlayer(w, "p2", { name: "B", colour: COLOURS[2] });
  assert.equal(count(), 2);
  for (const id of ["p3", "p4", "p5"]) addPlayer(w, id, { name: id, colour: COLOURS[3] });
  assert.equal(count(), 0);
  removePlayer(w, "p5");
  removePlayer(w, "p4");
  assert.equal(count(), 1);
  assert.equal(Object.keys(w.players).length, 4);
});

test("the last bot added leaves first, with its score and brain", () => {
  const w = createWorld(tuning, { solo: false, fill: 4 });
  const before = botIds(w);
  const last = before.at(-1);
  addPlayer(w, "p1", { name: "A", colour: COLOURS[1] });
  assert.deepEqual(botIds(w), before.slice(0, -1));
  assert.equal(w.entities[last], undefined);
  assert.equal(w.scores[last], undefined);
  assert.equal(w.brains[last], undefined);
  // A bot that comes back is a new one: ids are never reused.
  removePlayer(w, "p1");
  const back = botIds(w).at(-1);
  assert.ok(!before.includes(back), `${back} is new`);
});

test("bot names are unique and never a person's", () => {
  const w = createWorld(tuning, { solo: false });
  addPlayer(w, "p1", { name: BOT.names[0], colour: COLOURS[1] });
  const fill = createWorld(tuning, { solo: false, fill: 4 });
  // Bots take colours from the end of the list, so a newcomer's usual first colour is free.
  addPlayer(fill, "p1", { name: BOT.names[0], colour: COLOURS[1] });
  const names = Object.values(fill.players).map((p) => p.name);
  assert.equal(new Set(names).size, names.length, names.join());
  // The bot that held the person's name before they joined is the one that left, or it was renamed: either
  // way no two players share it.
  assert.equal(names.filter((n) => n === BOT.names[0]).length, 1);
  const colours = Object.values(fill.players).map((p) => p.colour);
  assert.equal(new Set(colours).size, colours.length);
});

test("bots score like players: a kill on a bot counts", () => {
  const w = { ...createWorld(tuning, { solo: false, fill: 4 }), pads: [] };
  addPlayer(w, "p1", { name: "A", colour: COLOURS[1] });
  const id = botIds(w)[0], b = w.entities[id];
  b.health = 10;
  explode(w, add(hitCentre(b), [0.5, 0, 0]), "p1");
  stepWorld(w, {}, TICK);
  const death = w.events.find((x) => x.type === "death" && x.id === id);
  assert.ok(death, "the bot died");
  assert.equal(death.by, "p1");
  assert.equal(w.scores.p1.kills, 1);
  assert.equal(w.scores[id].deaths, 1);
});

test("snapshot marks bots", () => {
  const w = createWorld(tuning, { solo: false, fill: 4 });
  addPlayer(w, "p1", { name: "A", colour: COLOURS[1] });
  const snap = snapshot(w, { ack: 0, slack: 0, events: [] });
  assert.equal(botIds(w).length, 3);
  for (const id of botIds(w)) assert.equal(snap.players[id].bot, true);
  assert.equal(snap.players.p1.bot, undefined);
});
