// Shared deterministic terrain, mountain, valley, cliff-cave, river, waterfall, bridge & enclosure geometry math.
// Imported identically by both the browser 3D world engine and the Node.js server world/audit logic.

export const ISLAND_HALF_EXTENT = 162;
export const ISLAND_CORNER = 34;

export const VALLEY_CENTER = Object.freeze({ x: -8, z: -2 });
export const SOUTH_VILLAGE_CENTER = Object.freeze({ x: -24, z: 62 });
export const RIVER_WELL_POS = Object.freeze({ x: 10.5, z: 29.5 });
export const FISHER_VILLAGE_POS = Object.freeze({ x: 42.0, z: 141.0 });
export const WILD_SHELTER_POS = Object.freeze({ x: -12.0, z: 36.0 });
export const CAVE_WORLD_POS = Object.freeze({ x: -24, z: -44 });
export const WATERFALL_TOP = Object.freeze({ x: 10, z: -49, y: 12.8 });
export const PLUNGE_POOL = Object.freeze({ x: 11, z: -35, radius: 6.8, waterY: -0.35 });

export const RIVER_WAYPOINTS = Object.freeze([
  [11, -35],
  [16, -18],
  [19, -2],
  [17, 15],
  [22, 36],
  [19, 62],
  [25, 92],
  [29, 124],
  [32, 164],
]);

// River diversion stream branching smoothly from the main river, passing the river well & flowing down past the second forest village
export const DIVERSION_WAYPOINTS = Object.freeze([
  [20.8, 30.5],
  [17.2, 33.4],
  [11.5, 36.2],
  [1.0, 42.0],
  [-8.5, 49.0],
  [-11.5, 62.0],
  [-8.0, 78.0],
  [4.0, 94.0],
  [14.5, 102.0],
  [27.25, 110.0],
]);

export const SEA_DOCK = Object.freeze({
  id: "sea-dock",
  x: 41.0,
  zStart: 145.5,
  zEnd: 171.5,
  halfWidth: 3.1,
  deckY: 0.72,
});

export const BRIDGE_CROSSINGS = Object.freeze([
  {
    id: "bridge-valley",
    x: 18.2,
    z: 4.5,
    yaw: 0.08,
    halfLen: 7.4,
    halfWidth: 2.35,
    deckY: 1.05,
  },
  {
    id: "bridge-south",
    x: 20.6,
    z: 48.0,
    yaw: -0.115,
    halfLen: 7.4,
    halfWidth: 2.35,
    deckY: 0.9,
  },
  {
    id: "bridge-diversion",
    x: -4.2,
    z: 45.8,
    yaw: -0.92,
    halfLen: 5.6,
    halfWidth: 2.05,
    deckY: 0.85,
  },
]);

export const CHICKEN_COOP_FENCE = Object.freeze({
  minX: -20.5,
  maxX: -6.5,
  minZ: 12.5,
  maxZ: 24.5,
  gateX: -13.5,
  gateZ: 12.5,
  gateHalfW: 1.4,
  coopCenter: { x: -15.6, z: 18.2 },
  coopHalfX: 3.1,
  coopHalfZ: 3.0,
});

export const VILLAGE_PALISADE_SEGMENTS = Object.freeze([
  // Western forest perimeter protection fence keeping wild boars out of hunter village
  { x0: -32, z0: -26, x1: -34, z1: 12 },
  // Southwestern guard fence
  { x0: -32, z0: 18, x1: -24, z1: 28 },
  // Southern guard fence beside smokehouse
  { x0: -6, z0: 27, x1: 10, z1: 24 },
]);

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function roundedBoxSdf(x, z, halfExtent = ISLAND_HALF_EXTENT, corner = ISLAND_CORNER) {
  const bx = halfExtent - corner;
  const qx = Math.abs(x) - bx;
  const qz = Math.abs(z) - bx;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qz, 0));
  const inside = Math.min(Math.max(qx, qz), 0);
  return out + inside - corner;
}

export function getIslandMargin(x, z) {
  const w1 = Math.sin(x * 0.036 + z * 0.022) * 4.0 + Math.cos(z * 0.052 - x * 0.017) * 3.1;
  const w2 = Math.sin(x * 0.11 - z * 0.09) * 1.4;
  return -roundedBoxSdf(x, z, ISLAND_HALF_EXTENT, ISLAND_CORNER) + w1 + w2;
}

function fbmHillNoise(x, z) {
  const n1 = Math.sin(x * 0.043 + 0.6) * Math.cos(z * 0.039 - 0.4);
  const n2 = Math.sin(x * 0.092 - z * 0.074 + 1.3) * 0.55;
  const n3 = Math.cos(x * 0.17 + z * 0.15) * 0.25;
  return n1 + n2 + n3;
}

function closestOnPolyline(x, z, waypoints) {
  let bestDist = Infinity;
  let closestX = waypoints[0][0];
  let closestZ = waypoints[0][1];
  let bestT = 0;
  let tanX = 0;
  let tanZ = 1;
  const segCount = waypoints.length - 1;
  for (let i = 0; i < segCount; i++) {
    const [ax, az] = waypoints[i];
    const [bx, bz] = waypoints[i + 1];
    const vx = bx - ax;
    const vz = bz - az;
    const lenSq = vx * vx + vz * vz;
    const u = lenSq > 1e-6 ? clamp(((x - ax) * vx + (z - az) * vz) / lenSq, 0, 1) : 0;
    const cx = ax + vx * u;
    const cz = az + vz * u;
    const d = Math.hypot(x - cx, z - cz);
    if (d < bestDist) {
      bestDist = d;
      closestX = cx;
      closestZ = cz;
      bestT = (i + u) / segCount;
      const len = Math.sqrt(lenSq) || 1;
      tanX = vx / len;
      tanZ = vz / len;
    }
  }
  return { bestDist, closestX, closestZ, bestT, tanX, tanZ };
}

/**
 * Computes closest point on the winding main river or diversion branch, normalized progress t in [0, 1],
 * local width, and stream water surface height.
 */
export function getRiverInfo(x, z) {
  const mainHit = closestOnPolyline(x, z, RIVER_WAYPOINTS);
  const divHit = closestOnPolyline(x, z, DIVERSION_WAYPOINTS);

  const poolDist = Math.hypot(x - PLUNGE_POOL.x, z - PLUNGE_POOL.z);
  const inPlungePool = poolDist <= PLUNGE_POOL.radius;
  const mainWidth = 3.55 + Math.sin(mainHit.bestT * Math.PI * 5.0) * 0.45 + smoothstep(0.65, 1.0, mainHit.bestT) * 2.2;
  const poolFactor = 1 - smoothstep(PLUNGE_POOL.radius * 0.55, PLUNGE_POOL.radius + 3.0, poolDist);
  const mainHalfWidth = Math.max(mainWidth, PLUNGE_POOL.radius * poolFactor);
  const mainEffDist = Math.min(mainHit.bestDist, poolDist);

  const divHalfWidth = 2.05 + Math.sin(divHit.bestT * Math.PI * 3.0) * 0.2;
  const divClearance = divHit.bestDist - divHalfWidth;
  const mainClearance = mainEffDist - mainHalfWidth;
  const useDiversion = divClearance < mainClearance;

  const bestT = useDiversion ? 0.34 + divHit.bestT * 0.42 : mainHit.bestT;
  const waterY = -0.35 - bestT * 0.48;
  const halfWidth = useDiversion ? divHalfWidth : mainHalfWidth;
  const effectiveDist = useDiversion ? divHit.bestDist : mainEffDist;

  return {
    dist: effectiveDist,
    channelDist: useDiversion ? divHit.bestDist : mainHit.bestDist,
    mainDist: mainHit.bestDist,
    diversionDist: divHit.bestDist,
    diversionHalfWidth: divHalfWidth,
    inDiversion: divHit.bestDist <= divHalfWidth,
    isDiversion: useDiversion,
    poolDist,
    halfWidth,
    t: bestT,
    waterY,
    tanX: useDiversion ? divHit.tanX : mainHit.tanX,
    tanZ: useDiversion ? divHit.tanZ : mainHit.tanZ,
    closestX: useDiversion ? divHit.closestX : mainHit.closestX,
    closestZ: useDiversion ? divHit.closestZ : mainHit.closestZ,
    inPlungePool,
    inRiver: effectiveDist <= halfWidth,
  };
}

/**
 * Deterministic heightfield for the entire voxel island:
 * - Level sheltered Central Hunter Valley around (-8, -2) at y ≈ 0
 * - Towering North Mountain (-18, -86) up to y ≈ 32m with steep south granite cliff face
 * - Recessed Cave Floor Pad around (-24, -44) so the Cliffside Bear Cave sits flush with an open mouth
 * - Waterfall cliff ledge & spring channel around (10, -49) -> plunge pool (11, -35)
 * - East Forest Hill (58, 12) up to y ≈ 13.5m & West Pine Ridge (-66, 12) up to y ≈ 10.5m
 * - Smoothly carved river channel flowing south into the sea
 */
export function getTerrainHeight(x, z) {
  const m = getIslandMargin(x, z);
  if (m <= -10) return -3.8;

  // 1. North Mountain massif (main peak + east waterfall ridge + west alpine shoulder)
  const dPeak = Math.hypot((x + 18) / 48, (z + 86) / 34);
  const mountainMain = Math.max(0, 1 - dPeak) ** 1.45 * 31.5;

  const dEastSpur = Math.hypot((x - 22) / 36, (z + 72) / 28);
  const mountainEast = Math.max(0, 1 - dEastSpur) ** 1.5 * 19.5;

  const dWestSpur = Math.hypot((x + 68) / 38, (z + 68) / 30);
  const mountainWest = Math.max(0, 1 - dWestSpur) ** 1.45 * 18.0;

  // Crisp rocky cliff escarpment facing south toward the valley (z around -42 .. -55)
  const cliffBandX = 1 - smoothstep(26, 52, Math.abs(x + 8));
  const cliffWallZ = smoothstep(-39.5, -52.0, z) * (1 - smoothstep(-92, -128, z));
  const cliffEscarpment = cliffBandX * cliffWallZ * 12.2;

  // Upper waterfall spring ledge shelf around (10, -49)
  const dWaterfallLedge = Math.hypot(x - WATERFALL_TOP.x, z - WATERFALL_TOP.z);
  const waterfallCliffBoost =
    Math.max(0, 1 - dWaterfallLedge / 15) ** 1.3 * 7.2 * smoothstep(-42, -48, z);

  // 2. East Forest Hill (right side of river) & West Pine Ridge (left of valley) & South Knoll
  const dEastHill = Math.hypot((x - 60) / 42, (z - 12) / 38);
  const eastHill = Math.max(0, 1 - dEastHill) ** 1.55 * 13.6;

  const dWestRidge = Math.hypot((x + 68) / 38, (z - 14) / 40);
  const westRidge = Math.max(0, 1 - dWestRidge) ** 1.5 * 10.8;

  const dSouthKnoll = Math.hypot((x + 42) / 34, (z - 76) / 28);
  const southKnoll = Math.max(0, 1 - dSouthKnoll) ** 1.55 * 6.8;

  // Gentle organic forest undulations away from the village pad
  const undulation = (fbmHillNoise(x, z) * 0.9 + 0.5) * 1.35;

  let h =
    Math.max(mountainMain, mountainEast, mountainWest) +
    cliffEscarpment * 0.45 +
    waterfallCliffBoost +
    eastHill +
    westRidge +
    southKnoll +
    undulation;

  // Add mountain ridge micro-detail at higher elevation
  if (h > 4) {
    h += Math.sin(x * 0.14) * Math.cos(z * 0.14) * 0.9 * smoothstep(4, 18, h);
  }

  // 3. Flatten sheltered Central Hunter Valley floor around (-8, -2) AND Southern Forest Village around (-24, 62)
  const dvx = (x - VALLEY_CENTER.x) / 30;
  const dvz = (z - VALLEY_CENTER.z) / 28;
  const valleyDist = Math.hypot(dvx, dvz);
  const valleyFlatten = 1 - smoothstep(0.62, 1.18, valleyDist);
  h *= 1 - valleyFlatten;

  const dsvx = (x - SOUTH_VILLAGE_CENTER.x) / 22;
  const dsvz = (z - SOUTH_VILLAGE_CENTER.z) / 21;
  const southVillageDist = Math.hypot(dsvx, dsvz);
  const southFlatten = 1 - smoothstep(0.55, 1.15, southVillageDist);
  h *= 1 - southFlatten;

  // Gently level coastal fisher village shelf around (42, 141) to y ≈ 0.52m so dock huts sit flush near water
  const dfx = (x - FISHER_VILLAGE_POS.x) / 18;
  const dfz = (z - FISHER_VILLAGE_POS.z) / 12;
  const fisherDist = Math.hypot(dfx, dfz);
  const fisherFlatten = 1 - smoothstep(0.5, 1.1, fisherDist);
  h = h * (1 - fisherFlatten) + 0.52 * fisherFlatten;

  // 4. Carve recessed flat floor threshold for the Cliffside Bear Cave (-24, -44)
  // so walk-in cave entrance & interior sit level with the valley floor while the cliff rises around & behind it!
  const caveDx = Math.abs(x - CAVE_WORLD_POS.x);
  const caveDzFront = smoothstep(-51.5, -47.5, z) * (1 - smoothstep(-35, -28, z));
  const caveFloorMask = (1 - smoothstep(6.2, 11.2, caveDx)) * caveDzFront;
  h *= 1 - caveFloorMask;

  // Carve upper spring trough just behind waterfall lip so water visibly feeds the cascade
  if (z < -48 && z > -70 && Math.abs(x - WATERFALL_TOP.x) < 4.5) {
    const lipMask = (1 - smoothstep(1.2, 4.5, Math.abs(x - WATERFALL_TOP.x))) * smoothstep(-70, -56, z);
    h = Math.min(h, WATERFALL_TOP.y + 0.25 - lipMask * 1.1);
  }

  // Prevent inland forest undulations from dipping below sea level outside the carved river channel
  h = Math.max(0.0, h);

  // 5. Carve continuous flowing river channel, diversion stream & plunge pool + gentle riverbanks
  const river = getRiverInfo(x, z);
  const bankReach = river.halfWidth + 5.8;
  if (river.dist < bankReach) {
    // Keep nearby banks grounded nicely above waterY so the river doesn't cut deep vertical canyons on hills
    const gentleBankCap = river.waterY + 1.85 + smoothstep(river.halfWidth, bankReach, river.dist) * 4.2;
    if (z > -37 && h > gentleBankCap) {
      const soften = 1 - smoothstep(river.halfWidth + 1.2, bankReach, river.dist);
      h = h * (1 - soften * 0.82) + gentleBankCap * (soften * 0.82);
    }

    const bedDepth = river.inPlungePool ? 1.55 : river.isDiversion ? 0.98 : 1.15;
    const carveMask = 1 - smoothstep(river.halfWidth * 0.58, river.halfWidth + 2.4, river.dist);
    const targetBedY = river.waterY - bedDepth;
    if (carveMask > 0.001) {
      h = h * (1 - carveMask) + targetBedY * carveMask;
    }
  }

  // 6. Island coastline drop-off to ocean bed (-3.8m)
  const coastBlend = smoothstep(-7.5, 5.5, m);
  h = -3.8 * (1 - coastBlend) + h * coastBlend;

  // Estuary opening where the river reaches the southern ocean
  if (z > 136 && Math.abs(x - 31.5) < 11) {
    const mouth = (1 - smoothstep(4.5, 11, Math.abs(x - 31.5))) * smoothstep(136, 152, z);
    h = h * (1 - mouth) + (-1.8) * mouth;
  }

  return Number.isFinite(h) ? h : 0;
}

export function getTerrainNormal(x, z) {
  const eps = 0.65;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export function getDockDeckAt(x, z) {
  if (
    Math.abs(x - SEA_DOCK.x) <= SEA_DOCK.halfWidth &&
    z >= SEA_DOCK.zStart &&
    z <= SEA_DOCK.zEnd
  ) {
    return { dock: SEA_DOCK, deckY: SEA_DOCK.deckY };
  }
  return null;
}

/**
 * Checks whether (x, z) lies on one of the walkable rustic timber bridges or sea dock.
 */
export function getBridgeDeckAt(x, z) {
  for (const b of BRIDGE_CROSSINGS) {
    const dx = x - b.x;
    const dz = z - b.z;
    const c = Math.cos(-b.yaw);
    const s = Math.sin(-b.yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) <= b.halfLen && Math.abs(lz) <= b.halfWidth) {
      return { bridge: b, lx, lz, deckY: b.deckY };
    }
  }
  return null;
}

export const OCEAN_WATER_Y = -0.56;

/**
 * Returns water state for player swimming, villagers, and splash effects.
 */
export function getWaterStateAt(x, z) {
  if (getBridgeDeckAt(x, z) || getDockDeckAt(x, z)) {
    return { inWater: false, surfaceY: OCEAN_WATER_Y, bedY: 0, depth: 0, kind: "dry" };
  }
  const groundY = getTerrainHeight(x, z);
  const ri = getRiverInfo(x, z);
  if (ri.inRiver && groundY < ri.waterY - 0.14) {
    return {
      inWater: true,
      surfaceY: ri.waterY,
      bedY: groundY,
      depth: ri.waterY - groundY,
      kind: ri.inPlungePool ? "pool" : ri.isDiversion ? "diversion" : "river",
    };
  }
  if (groundY < OCEAN_WATER_Y - 0.18) {
    return {
      inWater: true,
      surfaceY: OCEAN_WATER_Y,
      bedY: groundY,
      depth: OCEAN_WATER_Y - groundY,
      kind: "ocean",
    };
  }
  return { inWater: false, surfaceY: OCEAN_WATER_Y, bedY: groundY, depth: 0, kind: "dry" };
}

/**
 * Ground/walkable height used by characters, hunters, and wildlife:
 * returns bridge/dock deck height when standing on a timber bridge/pier, otherwise terrain height.
 */
export function getWalkSurfaceHeight(x, z) {
  const onBridge = getBridgeDeckAt(x, z);
  if (onBridge) return onBridge.deckY;
  const onDock = getDockDeckAt(x, z);
  if (onDock) return onDock.deckY;
  const ground = getTerrainHeight(x, z);
  const river = getRiverInfo(x, z);
  if (river.inRiver && ground < river.waterY - 0.35) {
    return Math.max(ground, river.waterY - 0.35);
  }
  return ground;
}

/**
 * Sheltered zones: Cliff Cave, Hunter Valley cabins/storehouse, Wilderness Timber Shelter,
 * Southern Forest houses, and Sea Dock Fisher Huts.
 */
export const SHELTER_ZONES = Object.freeze([
  { id: "cave-shelter", label: "Cliff Bear Cave", x: -24, z: -44, radius: 5.8 },
  { id: "wild-shelter", label: "Trail Timber Shelter", x: -12.0, z: 36.0, radius: 5.2 },
  { id: "north-cabin-a", label: "Chief Hunter Lodge", x: -16, z: -13, radius: 5.4 },
  { id: "north-cabin-b", label: "Timber Smokehouse", x: 1.5, z: -14, radius: 5.0 },
  { id: "north-cabin-c", label: "Fletcher Hut", x: -21, z: 4, radius: 4.8 },
  { id: "south-cabin-1", label: "Deepwood Cabin", x: -27, z: 57, radius: 5.2 },
  { id: "south-cabin-2", label: "Brookside House", x: -21, z: 71, radius: 5.2 },
  { id: "south-shelter", label: "Southern Forest Shelter", x: -33, z: 65, radius: 5.0 },
  { id: "fisher-hut-1", label: "Harbor Fisher Hut", x: 36.8, z: 140.5, radius: 4.8 },
  { id: "fisher-hut-2", label: "Saltwater Smokehouse", x: 48, z: 141, radius: 4.8 },
]);

export function getShelterInfoAt(x, z, isInsideRoom = false) {
  if (isInsideRoom) {
    return { sheltered: true, label: "Indoors", id: "interior-room" };
  }
  if (isInsideCaveInterior(x, z)) {
    return { sheltered: true, label: "Cliff Bear Cave", id: "cave-shelter" };
  }
  for (const s of SHELTER_ZONES) {
    if (Math.hypot(x - s.x, z - s.z) <= s.radius) {
      return { sheltered: true, label: s.label, id: s.id };
    }
  }
  return { sheltered: false, label: "Open Sky", id: null };
}

/**
 * Checks whether (x, z) lies inside the protected chicken coop enclosure (excluding the coop hut itself).
 */
export function isInsideCoopEnclosure(x, z, margin = 0.85) {
  return (
    x >= CHICKEN_COOP_FENCE.minX + margin &&
    x <= CHICKEN_COOP_FENCE.maxX - margin &&
    z >= CHICKEN_COOP_FENCE.minZ + margin &&
    z <= CHICKEN_COOP_FENCE.maxZ - margin
  );
}

export function clampPointToCoopEnclosure(x, z, margin = 0.95) {
  let cx = clamp(x, CHICKEN_COOP_FENCE.minX + margin, CHICKEN_COOP_FENCE.maxX - margin);
  let cz = clamp(z, CHICKEN_COOP_FENCE.minZ + margin, CHICKEN_COOP_FENCE.maxZ - margin);
  // Keep chickens outside the solid wooden coop box inside the pen
  const hx0 = CHICKEN_COOP_FENCE.coopCenter.x - CHICKEN_COOP_FENCE.coopHalfX - 0.7;
  const hx1 = CHICKEN_COOP_FENCE.coopCenter.x + CHICKEN_COOP_FENCE.coopHalfX + 0.7;
  const hz0 = CHICKEN_COOP_FENCE.coopCenter.z - CHICKEN_COOP_FENCE.coopHalfZ - 0.7;
  const hz1 = CHICKEN_COOP_FENCE.coopCenter.z + CHICKEN_COOP_FENCE.coopHalfZ + 0.7;
  if (cx > hx0 && cx < hx1 && cz > hz0 && cz < hz1) {
    // Nudge into the sunny open yard to the east side of the coop
    cx = hx1 + 0.6;
  }
  return [Number(cx.toFixed(2)), Number(cz.toFixed(2))];
}

/**
 * Checks whether (x, z) lies inside the hollow walkable Cliff Cave interior corridor.
 */
export function isInsideCaveInterior(x, z) {
  return (
    Math.abs(x - CAVE_WORLD_POS.x) <= 2.9 &&
    z >= CAVE_WORLD_POS.z - 5.2 &&
    z <= CAVE_WORLD_POS.z + 5.6
  );
}
