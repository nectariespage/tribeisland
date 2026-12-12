// Pure deterministic world simulation rules for GeminIsland:
// - Static random names for every villager and animal
// - Automatic Day/Night cycle (solar/lunar colors, sky/fog, star/torch factors)
// - Dynamic Weather (clear, rain, snow, thunderstorm + exact 1% falling ice-cubes event in snow)
// - Single daily hunter + Nighttime feast odds (75% small animal, 10% massive deer, 15% nothing)
// - Sea dock fisher daytime deliveries (90% daytime food)
// - Social age groups (kid, adult, elder), reproduction, natural death, villager fights & helping up
// - Animal woodland reproduction, tree chopping/planting, and player interactions (Merchant/Alchemist/Preacher)

export function hashId(str) {
  const s = String(str || "geminisland");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

export function seededFloat(seedStr, salt = 0) {
  let x = (hashId(seedStr) ^ Math.imul((salt + 1) >>> 0, 2654435761)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 3266489917) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const VILLAGER_FIRST_NAMES = Object.freeze([
  "Alden", "Bram", "Cedar", "Dahlia", "Elowen", "Fenn", "Gideon", "Hazel",
  "Ivor", "Juniper", "Kestrel", "Lark", "Maren", "Nolan", "Oakhart", "Pippa",
  "Quillan", "Rowan", "Sorrel", "Tamsin", "Ulric", "Vesper", "Wren", "Yarrow",
  "Asa", "Briar", "Corin", "Delia", "Emrys", "Flora", "Garrick", "Hollis",
  "Iris", "Jonas", "Kael", "Linnea", "Milo", "Nadia", "Orin", "Petra",
]);

const VILLAGER_SURNAMES = Object.freeze([
  "Ashford", "Brook", "Crest", "Dale", "Elmwood", "Fallow", "Greenbough", "Hearth",
  "Ironwood", "Moss", "Northwind", "Oakley", "Pine", "Rivera", "Stone", "Thorne",
  "Vale", "Waters", "Wilder", "Wood", "Birch", "Cliff", "Fletcher", "Harbor",
]);

const ANIMAL_NAME_POOLS = Object.freeze({
  boar: [
    "Bramble", "Tusker", "Rumble", "Rooter", "Grunt", "Thistle", "Cinder", "Truffle",
    "Gruff", "Acorn", "Crag", "Snout", "Mossback", "Pebble", "Knuckle", "Briar",
  ],
  squirrel: [
    "Pipkin", "Nutkin", "Scamper", "Acorn", "Chestnut", "Flick", "Nibbles", "Rustle",
    "Twig", "Sprig", "Whisker", "Dart", "Hazelnut", "Brambletail", "Dapple", "Zippy",
  ],
  chicken: [
    "Clover", "Pebble", "Goldie", "Biscuit", "Pip", "Nugget", "Buttercup", "Speckle",
    "Feathers", "Marigold", "Dottie", "Sunny", "Waddles", "Maple", "Poppy", "Cinnamon",
  ],
  eagle: [
    "Talon", "Skyward", "Soarer", "Aerie", "Crest", "Tempest", "Zephyr", "Kestrel",
    "Gale", "Summit", "Osprey", "Cloudwing", "Horizon", "Sirocco", "Vanguard", "Fledge",
  ],
  seagull: [
    "Gulliver", "Salty", "Brine", "Drift", "Kelp", "Skimmer", "Tide", "Foam",
    "Beacon", "Harbor", "Buoy", "Reef", "Spindrift", "Pippin", "Breeze", "Cove",
  ],
  chickadee: [
    "Chirp", "Tee-Dee", "Lullaby", "Trill", "Songbird", "Dewdrop", "Pip-Pip", "Saffron",
    "Cobalt", "Berry", "Twinkle", "Echo", "Bellnote", "Whistle", "Flutter", "Fife",
  ],
  deer: [
    "Sylvan", "Mossantler", "Meadow", "Bambi", "Velvet", "Staghorn", "Fern", "Dawn",
    "Linden", "Starling", "Buckley", "Fawn", "Aspen", "Timber", "Glade", "Grace",
  ],
  bear: [
    "Ursus", "Kodiak", "Timberpaw", "Grizzle", "Bumble", "Honeyclaw", "Boulder", "Slumber",
  ],
  rabbit: [
    "Thumper", "Cotton", "Hopper", "Burdock", "Cloverfoot", "Dandelion", "Mopsy", "Sorrel",
  ],
  fox: [
    "Russet", "Slyfoot", "Amber", "Copper", "Vixen", "Spark", "Cinder", "Brush",
  ],
  fish: [
    "Silverfin", "Brooklet", "Splash", "Ripple", "Darter", "Trout", "Pebblescale", "Minnow",
  ],
  animal: [
    "Bracken", "Thorn", "Willow", "Clover", "Pebble", "Moss", "Fern", "River",
  ],
});

/**
 * Generates a deterministic, static random-sounding name for any villager or animal ID.
 * Calling this repeatedly with the same ID & kind always yields the exact same name.
 */
export function generateStaticName(id, kind = "villager") {
  const key = String(id || "entity");
  const k = String(kind || "villager").toLowerCase();
  if (k === "villager" || k === "human" || k === "person") {
    const fIdx = Math.floor(seededFloat(key, 11) * VILLAGER_FIRST_NAMES.length);
    const lIdx = Math.floor(seededFloat(key, 29) * VILLAGER_SURNAMES.length);
    return `${VILLAGER_FIRST_NAMES[fIdx]} ${VILLAGER_SURNAMES[lIdx]}`;
  }

  let poolKey = "animal";
  if (k.includes("boar")) poolKey = "boar";
  else if (k.includes("squirrel")) poolKey = "squirrel";
  else if (k.includes("chicken") || k.includes("hen") || k.includes("rooster")) poolKey = "chicken";
  else if (k.includes("eagle") || k.includes("hawk")) poolKey = "eagle";
  else if (k.includes("seagull") || k.includes("gull")) poolKey = "seagull";
  else if (k.includes("chickadee") || k.includes("songbird")) poolKey = "chickadee";
  else if (k.includes("deer") || k.includes("stag") || k.includes("elk")) poolKey = "deer";
  else if (k.includes("bear")) poolKey = "bear";
  else if (k.includes("rabbit") || k.includes("hare") || k.includes("bunny")) poolKey = "rabbit";
  else if (k.includes("fox")) poolKey = "fox";
  else if (k.includes("fish") || k.includes("salmon")) poolKey = "fish";

  const pool = ANIMAL_NAME_POOLS[poolKey] || ANIMAL_NAME_POOLS.animal;
  const idx = Math.floor(seededFloat(key, 17) * pool.length);
  const baseName = pool[idx];
  // Add gentle numeric or nature suffix only on deeper salts so names remain natural & distinct
  const suffixRoll = seededFloat(key, 43);
  if (suffixRoll > 0.72) {
    const tags = ["Jr.", "of the Woods", "Swift", "Bright", "Little", "Elder"];
    const tIdx = Math.floor(seededFloat(key, 61) * tags.length);
    if (tags[tIdx] === "Jr.") return `${baseName} Jr.`;
    if (tags[tIdx] === "of the Woods") return `${baseName} of the Woods`;
    return `${tags[tIdx]} ${baseName}`;
  }
  return baseName;
}

export function detectAnimalKind(text) {
  const s = String(text || "").toLowerCase();
  if (/\bboar\b/.test(s)) return "boar";
  if (/\bsquirrel\b/.test(s)) return "squirrel";
  if (/\bchicken|\bhen\b|\brooster/.test(s)) return "chicken";
  if (/\beagle\b/.test(s)) return "eagle";
  if (/\bseagull\b/.test(s)) return "seagull";
  if (/\bchickadee\b/.test(s)) return "chickadee";
  if (/\bdeer|\bstag|\bdoe|\bfawn/.test(s)) return "deer";
  if (/\bbear\b/.test(s)) return "bear";
  if (/\brabbit|\bhare|\bbunny/.test(s)) return "rabbit";
  if (/\bfox\b/.test(s)) return "fox";
  return "animal";
}

// ─── Day / Night Cycle ────────────────────────────────────────────────────────
export const DAY_CYCLE_SECONDS = 180; // 3 real minutes per full 24h game day
// Start at ~09:15 AM (timeOfDay = 0.385) so boot & initial frames are bright sunlit morning
export const DAY_START_OFFSET = 0.385;

function lerpNum(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerpHexColor(hexA, hexB, t) {
  const u = clamp01(t);
  const ar = (hexA >> 16) & 255;
  const ag = (hexA >> 8) & 255;
  const ab = hexA & 255;
  const br = (hexB >> 16) & 255;
  const bg = (hexB >> 8) & 255;
  const bb = hexB & 255;
  const r = Math.round(ar + (br - ar) * u);
  const g = Math.round(ag + (bg - ag) * u);
  const b = Math.round(ab + (bb - ab) * u);
  return (r << 16) | (g << 8) | b;
}

export function getDayNightState(simSeconds, cycleDurationSec = DAY_CYCLE_SECONDS) {
  const dur = Math.max(20, Number(cycleDurationSec) || DAY_CYCLE_SECONDS);
  const safeSec = Math.max(0, Number(simSeconds) || 0);
  const rawProgress = safeSec / dur + DAY_START_OFFSET;
  const dayNumber = Math.floor(rawProgress) + 1;
  const timeOfDay = rawProgress - Math.floor(rawProgress); // 0 = midnight, 0.25 = 6am, 0.5 = noon, 0.75 = 6pm

  const totalMinutes = Math.floor(timeOfDay * 24 * 60);
  const hour24 = Math.floor(totalMinutes / 60) % 24;
  const minute = totalMinutes % 60;
  const ampm = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const clockLabel = `${hour12}:${String(minute).padStart(2, "0")} ${ampm}`;

  // Sun angle: -PI/2 at midnight, 0 at 6am sunrise, +PI/2 at noon, +PI at 6pm sunset
  const sunAngle = (timeOfDay - 0.25) * Math.PI * 2;
  const sunSin = Math.sin(sunAngle); // +1 noon, 0 horizon, -1 midnight
  const sunCos = Math.cos(sunAngle);

  // Moonlight rises opposite the sun
  const isNight = sunSin < -0.05;
  const isDuskOrNight = sunSin < 0.18;

  let phase = "Day";
  if (timeOfDay < 0.2 || timeOfDay >= 0.84) phase = "Night";
  else if (timeOfDay < 0.3) phase = "Dawn";
  else if (timeOfDay >= 0.7 && timeOfDay < 0.84) phase = "Dusk";

  // Daylight weights
  const dayWeight = clamp01((sunSin + 0.14) / 0.42); // 0 at deep night, 1 in full day
  const goldenWeight = clamp01(1 - Math.abs(sunSin - 0.08) / 0.28) * clamp01((sunSin + 0.2) / 0.25);
  const nightWeight = 1 - dayWeight;

  // Directional light position & intensity (moon takes over gently at night for playable visibility)
  const dirY = isNight ? Math.max(18, -sunSin * 62) : Math.max(12, sunSin * 74);
  const dirX = isNight ? -sunCos * 48 : sunCos * 58;
  const dirZ = 34;

  const sunDayHex = 0xfff5dc;
  const sunGoldenHex = 0xffa652;
  const moonHex = 0x8bb6ff;
  const lightColorHex = isNight
    ? moonHex
    : lerpHexColor(sunGoldenHex, sunDayHex, clamp01((sunSin - 0.08) / 0.4));

  const sunIntensity = isNight
    ? lerpNum(0.32, 0.55, clamp01(-sunSin))
    : lerpNum(0.85, 2.05, dayWeight);

  const hemiSkyHex = lerpHexColor(
    0x1e2c52,
    lerpHexColor(0xffbfa0, 0xbfe7ff, 1 - goldenWeight * 0.65),
    dayWeight,
  );
  const hemiGroundHex = lerpHexColor(0x16241c, 0x709250, dayWeight);
  const hemiIntensity = lerpNum(0.55, 0.96, dayWeight);

  const fogHex = lerpHexColor(
    0x0e182e,
    lerpHexColor(0xebb398, 0xd9ecff, 1 - goldenWeight * 0.6),
    dayWeight,
  );
  const skyTopHex = lerpHexColor(
    0x060b1b,
    lerpHexColor(0x3a5d96, 0x4b9ae6, 1 - goldenWeight * 0.5),
    dayWeight,
  );
  const skyHorizonHex = lerpHexColor(
    0x162445,
    lerpHexColor(0xf59d70, 0xcaeaff, 1 - goldenWeight * 0.72),
    dayWeight,
  );

  const starAlpha = clamp01((-sunSin - 0.02) / 0.35);
  const torchGlowFactor = clamp01(1 - (sunSin + 0.05) / 0.32); // 1 at night/dusk, fades out in bright day

  return {
    dayNumber,
    timeOfDay,
    hour: hour24 + minute / 60,
    hour24,
    minute,
    clockLabel,
    phase,
    isNight,
    isDuskOrNight,
    dayWeight,
    nightWeight,
    goldenWeight,
    sunAngle,
    sunDir: [dirX, dirY, dirZ],
    lightColorHex,
    sunIntensity,
    hemiSkyHex,
    hemiGroundHex,
    hemiIntensity,
    fogHex,
    skyTopHex,
    skyHorizonHex,
    starAlpha,
    torchGlowFactor,
  };
}

// ─── Weather & 1% Snow Ice-Cube Event ─────────────────────────────────────────
export const WEATHER_TYPES = Object.freeze(["clear", "rain", "snow", "thunderstorm"]);
export const ICE_CUBE_SNOW_CHANCE = 0.01; // Exact 1% chance event when it snows

/**
 * Rolls the exact 1% probability event for falling ice cubes when snow begins or ticks.
 */
export function rollSnowIceCubeEvent(rng = Math.random) {
  return rng() < ICE_CUBE_SNOW_CHANCE;
}

export function createWeatherState(initialKind = "clear") {
  return {
    kind: WEATHER_TYPES.includes(initialKind) ? initialKind : "clear",
    nextChangeAt: 42,
    iceCubesActive: false,
    lightningFlash: 0,
    nextLightningAt: 999,
    totalIceEvents: 0,
    blessedClearUntil: 0,
  };
}

export function applyWeatherTransition(state, nextKind, simSeconds, rng = Math.random) {
  state.kind = WEATHER_TYPES.includes(nextKind) ? nextKind : "clear";
  state.nextChangeAt = simSeconds + 35 + rng() * 30;
  state.iceCubesActive = false;
  if (state.kind === "snow") {
    if (rollSnowIceCubeEvent(rng)) {
      state.iceCubesActive = true;
      state.totalIceEvents += 1;
    }
  }
  if (state.kind === "thunderstorm") {
    state.nextLightningAt = simSeconds + 2.5 + rng() * 4.5;
  } else {
    state.lightningFlash = 0;
  }
  return state;
}

export function stepWeatherState(state, simSeconds, dt, rng = Math.random) {
  state.lightningFlash = Math.max(0, state.lightningFlash - dt * 3.8);
  let thunderTriggered = false;

  if (simSeconds >= state.nextChangeAt) {
    if (state.blessedClearUntil > simSeconds) {
      applyWeatherTransition(state, "clear", simSeconds, rng);
    } else {
      const r = rng();
      let nextKind = "clear";
      if (r < 0.45) nextKind = "clear";
      else if (r < 0.67) nextKind = "rain";
      else if (r < 0.85) nextKind = "snow";
      else nextKind = "thunderstorm";
      applyWeatherTransition(state, nextKind, simSeconds, rng);
    }
  }

  if (state.kind === "thunderstorm" && simSeconds >= state.nextLightningAt) {
    state.lightningFlash = 1.0;
    state.nextLightningAt = simSeconds + 4.5 + rng() * 7.5;
    thunderTriggered = true;
  }

  return { thunderTriggered };
}

// ─── Single Daily Hunter & Nighttime Feast Odds ───────────────────────────────
/**
 * Exact nighttime feast distribution from the single daily hunter:
 * - 75% chance: smaller animal feast (squirrel / rabbit / wild fowl)
 * - 10% chance: massive deer feast
 * - 15% chance: nothing caught
 */
export function resolveNightFeast(rng = Math.random) {
  const r = rng();
  if (r < 0.75) {
    return {
      outcome: "small_animal",
      label: "Small Game Feast",
      detail: "The daily hunter brought back woodland game for the evening fire!",
      foodGain: 3,
      moraleBoost: 0.15,
    };
  }
  if (r < 0.85) {
    return {
      outcome: "massive_deer",
      label: "Massive Deer Feast",
      detail: "A legendary hunt! The tribe feasts on a massive stag tonight!",
      foodGain: 8,
      moraleBoost: 0.35,
    };
  }
  return {
    outcome: "nothing",
    label: "Empty Hunt Tonight",
    detail: "The woods stayed quiet today — the hunter returned empty-handed.",
    foodGain: 0,
    moraleBoost: -0.05,
  };
}

/**
 * Ensures at most ONE villager acts as the active daily hunter for a given dayNumber.
 */
export function assignDailyHunter(villagers, dayNumber) {
  if (!Array.isArray(villagers) || villagers.length === 0) return null;
  let existing = villagers.find((v) => v.isDailyHunter && v.hunterDay === dayNumber && !v.isDead && v.ageGroup !== "kid");
  if (existing) return existing;

  for (const v of villagers) {
    v.isDailyHunter = false;
  }

  const candidates = villagers.filter(
    (v) =>
      !v.isDead &&
      v.ageGroup === "adult" &&
      v.role !== "merchant" &&
      v.role !== "alchemist" &&
      v.role !== "preacher" &&
      v.role !== "fisher",
  );
  if (candidates.length === 0) return null;

  // Prefer dedicated hunters first, rotate cleanly by dayNumber
  const dedicated = candidates.filter((v) => v.role === "hunter");
  const pool = dedicated.length > 0 ? dedicated : candidates;
  const chosen = pool[(Math.max(1, dayNumber) - 1) % pool.length];
  chosen.isDailyHunter = true;
  chosen.hunterDay = dayNumber;
  return chosen;
}

// ─── Sea Dock Fishers Daytime Delivery (90% Chance) ───────────────────────────
export function resolveFisherDayDelivery(rng = Math.random) {
  if (rng() < 0.9) {
    return {
      delivered: true,
      foodGain: 2,
      detail: "Sea dock fishers hauled fresh catch up to the village!",
    };
  }
  return {
    delivered: false,
    foodGain: 0,
    detail: "Choppy tide kept the sea dock nets light this trip.",
  };
}

// ─── Player Shop, Potions & Prayer Catalogs ───────────────────────────────────
export const MERCHANT_CATALOG = Object.freeze([
  { id: "timber_bundle", name: "Seasoned Firewood", cost: 4, woodGain: 4, foodGain: 0, desc: "+4 Firewood for hearth & shelter" },
  { id: "smoked_rations", name: "Smoked Venison Pack", cost: 5, woodGain: 0, foodGain: 4, desc: "+4 Tribe Food reserves" },
  { id: "pine_saplings", name: "Pine Seed Pouch", cost: 3, saplingGain: 5, desc: "+5 Pine Saplings to plant in the woods" },
  { id: "hearth_lantern", name: "Warm Hearth Charm", cost: 8, warmthSec: 90, desc: "Keeps you cozy through rain & snow for 90s" },
]);

export const ALCHEMIST_POTIONS = Object.freeze([
  { id: "swift_stride", name: "Pinewind Tonic", cost: 4, buffKey: "swiftSec", durationSec: 45, desc: "Run & swim 40% faster for 45s" },
  { id: "otter_breath", name: "Sea-Otter Draught", cost: 4, buffKey: "swimSec", durationSec: 60, desc: "Swift, effortless swimming for 60s" },
  { id: "hunters_eye", name: "Stag-Blessing Elixir", cost: 6, buffKey: "luckSec", durationSec: 75, desc: "Boosts foraging & hunt feast fortune" },
  { id: "ember_phial", name: "Ember-Heart Phial", cost: 5, buffKey: "warmthSec", durationSec: 75, desc: "Protects from storm chill & falling ice" },
]);

export const VILLAGER_AGE_GROUPS = Object.freeze(["kid", "adult", "elder"]);
export const VILLAGER_ROLES = Object.freeze([
  "hunter",
  "woodcutter",
  "merchant",
  "alchemist",
  "preacher",
  "fisher",
  "gatherer",
  "elder_storyteller",
  "child",
]);

export function resolveRoleForSeed(v) {
  const roleHint = String(v?.role || "").toLowerCase();
  const titleHint = String(v?.title || v?.activity || "").toLowerCase();
  if (roleHint === "merchant" || /\bmerchant|trader|peddler\b/.test(titleHint)) return "merchant";
  if (roleHint === "alchemist" || /\balchemist|herbalist|brewer|apothecary\b/.test(titleHint)) return "alchemist";
  if (roleHint === "preacher" || /\bpreacher|shaman|priest|cleric|speaker\b/.test(titleHint)) return "preacher";
  if (roleHint === "fisher" || /\bfisher|angler|dock\b/.test(titleHint)) return "fisher";
  if (roleHint === "woodcutter" || /\bwoodcutter|lumber|logger|chopper\b/.test(titleHint)) return "woodcutter";
  if (roleHint === "hunter" || /\bhunt|tracker|scout|archer\b/.test(titleHint)) return "hunter";
  if (v?.ageGroup === "kid" || roleHint === "child") return "child";
  if (v?.ageGroup === "elder") return "elder_storyteller";
  return "gatherer";
}
