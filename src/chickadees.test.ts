import assert from "node:assert/strict";
import test from "node:test";
import { CHICKADEE_PALETTES, selectTeaseTarget } from "../client/voxel/chickadees.js";

test("chickadee palettes stay colorful and distinct", () => {
  assert.ok(CHICKADEE_PALETTES.length >= 6);
  const names = new Set(CHICKADEE_PALETTES.map((p) => p.name));
  assert.equal(names.size, CHICKADEE_PALETTES.length);
  for (const p of CHICKADEE_PALETTES) {
    assert.match(p.body, /^#[0-9a-f]{6}$/i);
    assert.match(p.wing, /^#[0-9a-f]{6}$/i);
    assert.match(p.crest, /^#[0-9a-f]{6}$/i);
  }
});

test("selectTeaseTarget picks nearest available villager without active cooldown", () => {
  const villagers = [
    { id: "v1", x: 5, z: 5, teaseCooldown: 3.0 },
    { id: "v2", x: 10, z: 0, teaseCooldown: 0 },
    { id: "v3", x: 18, z: 0, teaseCooldown: 0 },
    { id: "v4", x: 1, z: 0, teaseCooldown: 0, group: { visible: false } },
  ];

  const chosen = selectTeaseTarget({ x: 0, z: 0 }, villagers, 34);
  assert.equal(chosen?.id, "v2");

  const noneInRange = selectTeaseTarget({ x: 0, z: 0 }, villagers, 6);
  assert.equal(noneInRange, null);
});
