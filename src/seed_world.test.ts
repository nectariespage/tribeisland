import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildSeedWorld } from "./seed_world";
import { isInsideCoopEnclosure } from "./terrain";
import { WorldStore } from "./world_store";

const FORBIDDEN_MODERN_RE =
  /\b(bus|car|truck|cybertruck|ufo|jet|rocket|datacentre|datacenter|nuclear|power\s*plant|tractor|botanical|parliament|googleplex|tesla|vegas|sphere|halfpipe|skate|robot|cybernetic|spaceship|laser)\b/i;

test("buildSeedWorld contains only the natural forest hunter settlement and wildlife", () => {
  const world = buildSeedWorld();
  assert.ok(world.creations.length >= 16);
  assert.ok(world.creations.some((c) => c.id === "seed-cliff-cave"));
  assert.ok(world.creations.some((c) => c.id === "seed-chicken-coop"));
  assert.ok(world.creations.some((c) => c.id === "seed-valley-campfire"));
  assert.ok(world.creations.some((c) => c.id.includes("boar")));
  assert.ok(world.creations.some((c) => c.id.includes("squirrel")));
  assert.ok(world.creations.some((c) => c.id.includes("eagle")));
  assert.ok(world.creations.some((c) => c.id.includes("seagull")));

  for (const c of world.creations) {
    const text = `${c.name} ${c.description}`;
    assert.ok(!FORBIDDEN_MODERN_RE.test(text), `forbidden keyword found in "${c.id}": ${text}`);
    assert.ok(c.blueprint.stats.voxels > 10, `${c.id} must have valid voxels`);
  }

  for (const p of world.paths) {
    assert.notEqual(p.kind, "road", `forest world must not contain asphalt road "${p.id}"`);
  }
  for (const pr of world.props) {
    assert.notEqual(pr.kind, "bus_stop", `forest world must not contain bus_stop "${pr.id}"`);
  }
});

test("WorldStore preserves chicken coop containment and produces clean audit with zero legacy objects", () => {
  const tmpFile = path.join(os.tmpdir(), `geminisland-test-${Date.now()}.json`);
  try {
    const store = new WorldStore({
      getEnv: () => ({}),
      onBroadcast: () => {},
      persistPath: tmpFile,
    });
    const snap = store.getWorldSnapshot("", "");
    const audit = store.getWorldAuditReport();

    assert.equal(audit.blueprintConflicts, 0, "all seed blueprints must have zero part conflicts");
    assert.equal(audit.pathCrossings, 0, "seed forest trails must have zero crossings");
    assert.ok(!snap.paths.some((p) => p.kind === "road"), "no asphalt road should be injected");

    const coopChickens = snap.creations.filter((c) => c.id.startsWith("seed-coop-") && c.category === "creature");
    assert.equal(coopChickens.length, 3);
    for (const ch of coopChickens) {
      assert.ok(isInsideCoopEnclosure(ch.x, ch.z, 0.5), `${ch.id} spawned outside fenced coop (${ch.x}, ${ch.z})`);
      if (ch.behavior.type === "wander") {
        for (const [tx, tz] of ch.behavior.targets ?? []) {
          assert.ok(isInsideCoopEnclosure(tx, tz, 0.5), `${ch.id} wander target (${tx}, ${tz}) escaped coop fence`);
        }
      }
    }

    const boars = snap.creations.filter((c) => c.id.includes("boar"));
    assert.equal(boars.length, 2);
    for (const b of boars) {
      assert.ok(!isInsideCoopEnclosure(b.x, b.z, -5), `boar ${b.id} must remain outside village/coop`);
    }
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
