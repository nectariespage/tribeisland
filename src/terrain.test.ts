import assert from "node:assert/strict";
import test from "node:test";
import {
  BRIDGE_CROSSINGS,
  CAVE_WORLD_POS,
  CHICKEN_COOP_FENCE,
  PLUNGE_POOL,
  VALLEY_CENTER,
  WATERFALL_TOP,
  clampPointToCoopEnclosure,
  getBridgeDeckAt,
  getRiverInfo,
  getTerrainHeight,
  getWalkSurfaceHeight,
  isInsideCaveInterior,
  isInsideCoopEnclosure,
} from "./terrain";

test("terrain forms a central valley surrounded by forest hills and a tall mountain", () => {
  const valleyH = getTerrainHeight(VALLEY_CENTER.x, VALLEY_CENTER.z);
  const caveFloorH = getTerrainHeight(CAVE_WORLD_POS.x, CAVE_WORLD_POS.z + 1.5);
  const eastHillH = getTerrainHeight(60, 12);
  const westRidgeH = getTerrainHeight(-68, 14);
  const mountainPeakH = getTerrainHeight(-18, -86);
  const waterfallLipH = getTerrainHeight(WATERFALL_TOP.x, WATERFALL_TOP.z);

  assert.ok(Math.abs(valleyH) < 0.25, `valley center height expected near 0, got ${valleyH}`);
  assert.ok(Math.abs(caveFloorH) < 0.35, `cave floor expected flat near 0, got ${caveFloorH}`);
  assert.ok(eastHillH > 9.0, `east forest hill should rise cleanly (>9m), got ${eastHillH}`);
  assert.ok(westRidgeH > 7.5, `west ridge should rise cleanly (>7.5m), got ${westRidgeH}`);
  assert.ok(mountainPeakH > 26.0, `north mountain summit should tower (>26m), got ${mountainPeakH}`);
  assert.ok(
    waterfallLipH > PLUNGE_POOL.waterY + 8.0,
    `waterfall top ledge (${waterfallLipH}) should sit high above plunge pool (${PLUNGE_POOL.waterY})`,
  );
});

test("river channel and plunge pool carve continuously below water surface and bridges span cleanly", () => {
  const plungeBedH = getTerrainHeight(PLUNGE_POOL.x, PLUNGE_POOL.z);
  const plungeInfo = getRiverInfo(PLUNGE_POOL.x, PLUNGE_POOL.z);
  assert.ok(plungeInfo.inPlungePool);
  assert.ok(plungeBedH < plungeInfo.waterY - 0.6, `plunge pool bed (${plungeBedH}) must sit below water (${plungeInfo.waterY})`);

  // Check bridge decks span right over the river above water surface
  for (const b of BRIDGE_CROSSINGS) {
    const deck = getBridgeDeckAt(b.x, b.z);
    assert.ok(deck, `bridge ${b.id} center must be walkable`);
    const riv = getRiverInfo(b.x, b.z);
    assert.ok(riv.dist < riv.halfWidth + 2.5, `bridge ${b.id} must cross near river channel`);
    assert.ok(deck.deckY > riv.waterY + 1.0, `bridge deck (${deck.deckY}) must clear river surface (${riv.waterY})`);
    assert.equal(getWalkSurfaceHeight(b.x, b.z), b.deckY);
  }
});

test("coop enclosure & cliff cave bounds keep chickens protected inside fence and cave walkable", () => {
  assert.ok(isInsideCoopEnclosure(-10.0, 18.0));
  assert.ok(!isInsideCoopEnclosure(45.0, 18.0));

  const [clampedX, clampedZ] = clampPointToCoopEnclosure(80, 80);
  assert.ok(isInsideCoopEnclosure(clampedX, clampedZ, 0.5));
  assert.ok(
    Math.hypot(clampedX - CHICKEN_COOP_FENCE.coopCenter.x, clampedZ - CHICKEN_COOP_FENCE.coopCenter.z) >= 2.5,
  );

  assert.ok(isInsideCaveInterior(CAVE_WORLD_POS.x, CAVE_WORLD_POS.z));
  assert.ok(!isInsideCaveInterior(0, 0));
});

import {
  FISHER_VILLAGE_POS,
  SEA_DOCK,
  SOUTH_VILLAGE_CENTER,
  getDockDeckAt,
  getShelterInfoAt,
  getWaterStateAt,
} from "./terrain";

test("southern village pad, river diversion, sea dock, water state, and shelter zones work cleanly", () => {
  const southH = getTerrainHeight(SOUTH_VILLAGE_CENTER.x, SOUTH_VILLAGE_CENTER.z);
  assert.ok(Math.abs(southH) < 0.35, `southern village pad expected near 0, got ${southH}`);

  const fisherH = getTerrainHeight(FISHER_VILLAGE_POS.x, FISHER_VILLAGE_POS.z);
  assert.ok(fisherH > 0.1 && fisherH < 1.0, `fisher village landing expected gentle ~0.52m, got ${fisherH}`);

  // River diversion passes right alongside the southern village at (-11.5, 62)
  const divInfo = getRiverInfo(-11.5, 62);
  assert.ok(divInfo.inDiversion, "diversion stream should reach the southern village side");
  const divWater = getWaterStateAt(-11.5, 62);
  assert.equal(divWater.inWater, true);
  assert.equal(divWater.kind, "diversion");

  // Sea dock stands cleanly above ocean water and returns dry walkable deck
  const dockHit = getDockDeckAt(SEA_DOCK.x, 160);
  assert.ok(dockHit, "sea dock should be walkable out over southern sea");
  assert.equal(getWalkSurfaceHeight(SEA_DOCK.x, 160), SEA_DOCK.deckY);
  assert.equal(getWaterStateAt(SEA_DOCK.x, 160).inWater, false);

  // Just off the side of the dock is swimmable ocean water
  const oceanSwim = getWaterStateAt(SEA_DOCK.x + 8, 166);
  assert.equal(oceanSwim.inWater, true);
  assert.equal(oceanSwim.kind, "ocean");

  // Shelter zones detect cabins, cave, southern houses, and open sky
  assert.equal(getShelterInfoAt(-24, -44).sheltered, true);
  assert.equal(getShelterInfoAt(-27, 57).sheltered, true);
  assert.equal(getShelterInfoAt(0, 8).sheltered, false);
});
