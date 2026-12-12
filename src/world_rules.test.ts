import assert from "node:assert/strict";
import test from "node:test";
import {
  ICE_CUBE_SNOW_CHANCE,
  assignDailyHunter,
  createWeatherState,
  detectAnimalKind,
  generateStaticName,
  getDayNightState,
  resolveFisherDayDelivery,
  resolveNightFeast,
  rollSnowIceCubeEvent,
  applyWeatherTransition,
} from "../client/voxel/world_rules.js";

test("generateStaticName yields static deterministic names for villagers and animals", () => {
  const vA = generateStaticName("villager-north-1", "villager");
  const vB = generateStaticName("villager-north-1", "villager");
  const vC = generateStaticName("villager-north-2", "villager");
  assert.equal(vA, vB);
  assert.notEqual(vA, vC);
  assert.ok(vA.includes(" "), "villager should have first and surname");

  const boar1 = generateStaticName("seed-wild-boar-1", detectAnimalKind("Wild Tusker Boar"));
  const boar2 = generateStaticName("seed-wild-boar-1", "boar");
  const chick = generateStaticName("seed-coop-chicken-1", "chicken");
  assert.equal(boar1, boar2);
  assert.ok(boar1.length >= 3);
  assert.ok(chick.length >= 3);
});

test("getDayNightState transitions cleanly from sunlit day to starry night with torch glow", () => {
  const morning = getDayNightState(0, 180);
  assert.equal(morning.isNight, false);
  assert.ok(morning.sunIntensity > 1.0);
  assert.ok(morning.starAlpha < 0.05);

  // Advance half a cycle (~90s on a 180s cycle) into deep night
  const night = getDayNightState(90, 180);
  assert.equal(night.isNight, true);
  assert.ok(night.starAlpha > 0.5);
  assert.ok(night.torchGlowFactor > 0.7);
});

test("snow weather rolls falling ice cubes with exact 1% probability", () => {
  assert.equal(ICE_CUBE_SNOW_CHANCE, 0.01);
  assert.equal(rollSnowIceCubeEvent(() => 0.0099), true);
  assert.equal(rollSnowIceCubeEvent(() => 0.01), false);
  assert.equal(rollSnowIceCubeEvent(() => 0.5), false);

  const w1 = createWeatherState("clear");
  applyWeatherTransition(w1, "snow", 10, () => 0.004);
  assert.equal(w1.kind, "snow");
  assert.equal(w1.iceCubesActive, true);

  const w2 = createWeatherState("clear");
  applyWeatherTransition(w2, "snow", 10, () => 0.25);
  assert.equal(w2.kind, "snow");
  assert.equal(w2.iceCubesActive, false);
});

test("single daily hunter cap and exact nighttime feast probability distribution (75% / 10% / 15%)", () => {
  const villagers: Array<{
    id: string;
    role: string;
    ageGroup: string;
    isDead: boolean;
    isDailyHunter?: boolean;
    hunterDay?: number;
  }> = [
    { id: "v1", role: "hunter", ageGroup: "adult", isDead: false },
    { id: "v2", role: "hunter", ageGroup: "adult", isDead: false },
    { id: "v3", role: "merchant", ageGroup: "adult", isDead: false },
    { id: "v4", role: "child", ageGroup: "kid", isDead: false },
  ];

  const chosenDay1 = assignDailyHunter(villagers, 1);
  assert.ok(chosenDay1);
  const activeCount1 = villagers.filter((v) => v.isDailyHunter).length;
  assert.equal(activeCount1, 1, "at most 1 hunter may go out per day");

  const small = resolveNightFeast(() => 0.749);
  const deer = resolveNightFeast(() => 0.849);
  const nothing = resolveNightFeast(() => 0.85);
  assert.equal(small.outcome, "small_animal");
  assert.equal(deer.outcome, "massive_deer");
  assert.equal(nothing.outcome, "nothing");
});

test("sea dock fishers bring food 90% of the time during daytime", () => {
  const yes = resolveFisherDayDelivery(() => 0.899);
  const no = resolveFisherDayDelivery(() => 0.901);
  assert.equal(yes.delivered, true);
  assert.ok(yes.foodGain > 0);
  assert.equal(no.delivered, false);
  assert.equal(no.foodGain, 0);
});
