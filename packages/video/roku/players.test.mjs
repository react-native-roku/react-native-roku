// Run with: node --test roku/*.test.mjs  (Node 24 or newer)
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { clearPlayers, playerCount, playerFor, registerPlayer } from "./players.ts";

beforeEach(clearPlayers);
const fake = () => ({ id: Math.random() });

test("finds a registered player by its tag", () => {
  const player = fake();
  registerPlayer(7, player);
  assert.equal(playerFor(7), player);
  assert.equal(playerFor(8), undefined);
  assert.equal(playerCount(), 1);
});

test("removing a player frees its tag", () => {
  const remove = registerPlayer(7, fake());
  remove();
  assert.equal(playerFor(7), undefined);
  assert.equal(playerCount(), 0);
});

test("an old player's removal does not remove the newer player that took its tag", () => {
  const first = fake();
  const second = fake();
  const removeFirst = registerPlayer(7, first);
  registerPlayer(7, second);
  removeFirst();
  assert.equal(playerFor(7), second);
});

test("removing twice is harmless", () => {
  const remove = registerPlayer(1, fake());
  remove();
  remove();
  assert.equal(playerCount(), 0);
});
