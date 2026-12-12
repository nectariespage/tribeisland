// GeminIsland — Endless Sunlit Voxel World Engine.
// Features:
//  - Multi-biome voxel turf ground shader (clover meadow, sandy shore, misty moss, volcanic basalt w/ glowing magma cracks, snow frost, stone plaza, autumn grove, desert mesa) — 0 extra draw calls, 0 Z-fighting
//  - 6 distinct path styles (asphalt road, winding dirt trail, cobblestone lane, timber boardwalk, volcanic ember trail, stepping flagstones)
//  - Dynamic multi-scale 3D plot stake & construction scaffolding (tiny 1.4m up to colossal 22m+ volcano plots)
//  - Physical 3D GeminIsland Contributor Signboard + optional live API micro-badges
//  - Camera-tracking texel-snapped 4096^2 PCF golden-hour shadows + GTAO + UnrealBloom + ACESFilmic + SMAA

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { VillagerAgent, buildBatchedWorldProps, buildWorldPropMesh } from "./villagers.js";
import {
  RemotePlayerManager,
  buildCharacterAvatarRig,
  loadSavedAppearance,
  sanitizeAppearance,
} from "./character_system.js";
import {
  INTERIOR_ORIGIN,
  canEnterCreation,
  createInteriorAndTransitSystem,
} from "./interiors_and_transit.js";
import { INTERACTIVE_HIT_LAYER, createInteractiveController } from "./interactive_games.js";
import {
  Vox,
  buildCreationGroup,
  buildSplitDualVehicleGroups,
  buildVoxelMesh,
  getCreationFootprintRadius,
  getWorldVoxelSize,
  mergeVoxelMeshInstances,
} from "./vox.js";
import {
  computeProactiveTrafficControl,
  computeVehicleHullExtents,
  createVehiclePhysicsState,
  getBuildingTightBox,
  planVehicleTurnaround,
  pushPointOutOfVehicleOBB,
  stepVehicleTurnaround,
  stepWorldVehiclePhysicsPass,
} from "./vehicle_physics.js";

import {
  BRIDGE_CROSSINGS,
  CAVE_WORLD_POS,
  CHICKEN_COOP_FENCE,
  FISHER_VILLAGE_POS,
  ISLAND_HALF_EXTENT,
  PLUNGE_POOL,
  RIVER_WELL_POS,
  SEA_DOCK,
  SOUTH_VILLAGE_CENTER,
  VILLAGE_PALISADE_SEGMENTS,
  WATERFALL_TOP,
  WILD_SHELTER_POS,
  clampPointToCoopEnclosure,
  getBridgeDeckAt,
  getDockDeckAt,
  getIslandMargin,
  getRiverInfo,
  getShelterInfoAt,
  getTerrainHeight,
  getTerrainNormal,
  getWalkSurfaceHeight as getTerrainWalkSurface,
  getWaterStateAt,
  isInsideCaveInterior,
  isInsideCoopEnclosure,
} from "./terrain.js";
import { createChickadeeSystem } from "./chickadees.js";
import {
  createFencesAndPalisades,
  createForestTorchLightSystem,
  createWaterfallAndRiverSystem,
} from "./environment_details.js";
import {
  buildDynamicSkyDome,
  createWeatherAndSkyEffects,
  playChopWoodSound,
  playSplashSound,
  playThunderSound,
  playTribeChime,
} from "./weather_sky.js";
import {
  ALCHEMIST_POTIONS,
  MERCHANT_CATALOG,
  WEATHER_TYPES,
  applyWeatherTransition,
  assignDailyHunter,
  createWeatherState,
  detectAnimalKind,
  generateStaticName,
  getDayNightState,
  resolveFisherDayDelivery,
  resolveNightFeast,
  stepWeatherState,
} from "./world_rules.js";

const CITY_SIGN_POS = [2.5, -8.5];
const CITY_SIGN_YAW = -0.35;
const MAX_SHADER_ZONES = 28;

export { ISLAND_HALF_EXTENT };

export function getIslandInlandMargin(x, z) {
  return getIslandMargin(x, z);
}

export function clampPointToIsland(x, z, minInlandMargin = 3.0) {
  if (getIslandInlandMargin(x, z) >= minInlandMargin) return [x, z];
  const r = Math.hypot(x, z);
  if (r < 0.001) return [0, 0];
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    if (getIslandInlandMargin(x * mid, z * mid) >= minInlandMargin) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return [x * lo, z * lo];
}

export function getIslandGroundHeight(x, z) {
  return getTerrainHeight(x, z);
}

const BIOME_IDS = {
  meadow_clover: 1,
  sandy_shore: 2,
  misty_moss: 3,
  volcanic_basalt: 4,
  snow_frost: 5,
  stone_plaza: 6,
  autumn_grove: 7,
  desert_mesa: 8,
  forest_glade: 9,
};

function distToSeg2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const len2 = vx * vx + vz * vz;
  if (len2 < 0.001) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / len2));
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

export function estimatePreviewPlotRadius(promptText = "") {
  const s = String(promptText || "").trim();
  if (!s) return 3.3;
  if (
    /\b(volcano|stratovolcano|caldera|mountain|mt\.|everest|fuji|matterhorn|glacier|canyon|mesa|waterfall|cascade|cataract|niagara|castle|citadel|fortress|palace|cathedral|stadium|arena|colosseum|amphitheater|amphitheatre|pyramid|ziggurat|launch\s*pad|spaceport|world\s*tree|yggdrasil|colossus|kaiju|godzilla|skyscraper|megastructure)\b/i.test(
      s,
    )
  ) {
    return 9.8;
  }
  if (
    /\b(cliff|clocktower|tower|windmill|lighthouse|datacentre|datacenter|factory|quarry|mine|firehouse|station|barn|bridge|temple|pagoda|museum|library|hotel|ship|galleon|roller\s*coaster)\b/i.test(
      s,
    )
  ) {
    return 5.4;
  }
  if (
    /\b(tiny|miniature|micro|mailbox|letterbox|postbox|hydrant|mushroom|toadstool|flower\s*pot|bonsai|campfire|bonfire|lantern|birdhouse|gnome|acorn|pebble|teacup|hedgehog|hamster|kitten|bunny|frog)\b/i.test(
      s,
    ) &&
    !/\b(giant|huge|massive|colossal|large|house|castle|tower)\b/i.test(s)
  ) {
    return 1.45;
  }
  if (
    /\b(small|little|cart|bike|bicycle|scooter|skateboard|dog|puppy|cat|fox|duck|swan|boat|canoe|statue|fountain|bench|shrine|kiosk|stall|well)\b/i.test(
      s,
    )
  ) {
    return 2.25;
  }
  return 3.3;
}

function createAnimalNameSprite(nameStr) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 224;
  c.height = 44;
  const ctx = c.getContext("2d");
  ctx.font = "700 20px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
  const w = Math.min(214, Math.max(84, ctx.measureText(nameStr).width + 24));
  const x0 = (224 - w) * 0.5;
  const y0 = 4;
  const h = 34;
  const r = 9;
  ctx.beginPath();
  ctx.moveTo(x0 + r, y0);
  ctx.arcTo(x0 + w, y0, x0 + w, y0 + h, r);
  ctx.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
  ctx.arcTo(x0, y0 + h, x0, y0, r);
  ctx.arcTo(x0, y0, x0 + w, y0, r);
  ctx.closePath();
  ctx.fillStyle = "rgba(28, 38, 26, 0.8)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(255, 244, 210, 0.32)";
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff8e8";
  ctx.fillText(nameStr, 112, y0 + h * 0.5 + 1, w - 12);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sp = new THREE.Sprite(mat);
  sp.center.set(0.5, 0);
  sp.scale.set(1.35, 0.27, 1);
  sp.raycast = () => {};
  sp.userData.dispose = () => {
    tex.dispose();
    mat.dispose();
  };
  return sp;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function createContributorSignboard(maxAniso = 4) {
  const group = new THREE.Group();
  const s = 0.21;
  const v = new Vox(905);

  // Fieldstone & timber base with rustic cedar posts and shingled timber overhang
  v.box(-14, 0, -4, 14, 1, 4, "granite");
  v.box(-13, 1, -3, 13, 2, 3, "stone");
  for (const [cx, cz] of [[-13, -3], [12, -3], [-13, 2], [12, 2]]) {
    v.put(cx, 2, cz, "woodDark");
  }

  v.box(-12, 2, -1, -10, 20, 1, "woodDark");
  v.box(10, 2, -1, 12, 20, 1, "woodDark");

  v.box(-10, 5, -1, 10, 18, 1, "oak");
  v.box(-11, 4, -1, 11, 5, 1, "woodDark");
  v.box(-11, 18, -1, 11, 19, 1, "woodDark");

  v.box(-14, 19, -3, 14, 20, 3, "woodDark");
  v.box(-13, 20, -2, 13, 21, 2, "oak");
  v.box(-1, 21, -1, 1, 23, 1, "woodDark");
  v.box(-1, 22, 1, 1, 24, 3, "amber", 1.35);

  v.sphere(-14, 1.5, 2, 1.8, 1.2, 1.6, "leafDark");
  v.sphere(14, 1.5, 2, 1.8, 1.2, 1.6, "leaf");
  v.clear(-18, -3, -8, 18, 0, 8);

  group.add(buildVoxelMesh(v, { scale: s }));

  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 280;
  const ctx = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);

  const plaqueGeo = new THREE.PlaneGeometry(4.15, 2.52);
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.68,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const frontPlaque = new THREE.Mesh(plaqueGeo, plaqueMat);
  frontPlaque.position.set(0, 11.5 * s, 1.08 * s);
  group.add(frontPlaque);

  const backPlaque = new THREE.Mesh(plaqueGeo, plaqueMat);
  backPlaque.position.set(0, 11.5 * s, -1.08 * s);
  backPlaque.rotation.y = Math.PI;
  group.add(backPlaque);

  let renderedCount = -1;
  function updateCount(count) {
    const n = Math.max(0, Number(count) || 0);
    if (n === renderedCount) return;
    renderedCount = n;

    ctx.clearRect(0, 0, 512, 280);

    roundRectPath(ctx, 4, 4, 504, 272, 22);
    ctx.fillStyle = "#4d3119";
    ctx.fill();

    roundRectPath(ctx, 18, 18, 476, 244, 14);
    ctx.fillStyle = "#f4ead4";
    ctx.fill();

    roundRectPath(ctx, 28, 28, 456, 224, 10);
    ctx.strokeStyle = "#8f6234";
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.fillStyle = "#6f4a26";
    for (const [rx, ry] of [[42, 42], [470, 42], [42, 238], [470, 238]]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#5c3d22";
    ctx.font = "800 30px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("GEMINISLAND VALLEY", 256, 66);

    ctx.fillStyle = "#1c2418";
    ctx.font = "800 104px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
    ctx.fillText(String(n), 256, 148);

    ctx.fillStyle = "#2b6838";
    ctx.font = "800 28px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
    ctx.fillText(n === 1 ? "CARVED CREATION" : "CARVED CREATIONS", 256, 220);

    tex.needsUpdate = true;
  }

  let targetCount = 0;
  let animFrom = 0;
  let animElapsed = 0;
  let animDuration = 0.88;
  let animActive = false;

  function setTargetCount(nextCount, immediate = false) {
    const target = Math.max(0, Math.round(Number(nextCount) || 0));
    targetCount = target;
    if (immediate || renderedCount < 0 || Math.abs(target - renderedCount) <= 1) {
      animActive = false;
      updateCount(target);
      return;
    }
    animFrom = renderedCount;
    animElapsed = 0;
    animDuration = renderedCount === 0 ? 0.92 : 0.48;
    animActive = true;
  }

  function stepCount(dt, canStart = true) {
    if (!animActive || !canStart) return;
    animElapsed += dt;
    const p = Math.min(1, animElapsed / Math.max(0.1, animDuration));
    const eased = 1 - Math.pow(1 - p, 2.5);
    const cur = p >= 1 ? targetCount : Math.round(animFrom + (targetCount - animFrom) * eased);
    updateCount(cur);
    if (p >= 1) {
      animActive = false;
    }
  }

  updateCount(0);
  const sy = getTerrainHeight(CITY_SIGN_POS[0], CITY_SIGN_POS[1]);
  group.position.set(CITY_SIGN_POS[0], sy, CITY_SIGN_POS[1]);
  group.rotation.y = CITY_SIGN_YAW;
  group.userData.creationId = "__city_sign__";

  return { group, updateCount, setTargetCount, stepCount };
}

function buildPlotMarkerGroup() {
  const group = new THREE.Group();

  // Unit-radius ring (0.90..1.04) scaled dynamically by plot radius (1.45m tiny -> 9.8m colossal!)
  const ringGeo = new THREE.RingGeometry(0.9, 1.04, 64);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.122;
  group.add(ring);

  // 4 independent corner stakes repositioned dynamically to match plot footprint
  const singleStakeVox = new Vox(931);
  singleStakeVox.box(-1, 0, -1, 1, 5, 1, "woodDark");
  singleStakeVox.box(-1, 5, -1, 1, 6, 1, "gold", 0.45);
  const stakeProto = buildVoxelMesh(singleStakeVox, { scale: 0.24 });
  const stakeCorners = [];
  for (let i = 0; i < 4; i++) {
    const st = stakeProto.clone();
    group.add(st);
    stakeCorners.push(st);
  }

  // Construction scaffolding sub-group (scales with plot radius while queued/sculpting)
  const scaffoldGroup = new THREE.Group();
  const scafVox = new Vox(947);
  for (const [sx, sz] of [[-9, -9], [8, -9], [-9, 8], [8, 8]]) {
    scafVox.box(sx, 0, sz, sx + 2, 16, sz + 2, "wood");
  }
  scafVox.box(-9, 8, -9, 10, 9, -8, "hazard");
  scafVox.box(-9, 8, 9, 10, 9, 10, "hazard");
  scafVox.box(-9, 8, -9, -8, 9, 10, "hazard");
  scafVox.box(9, 8, -9, 10, 9, 10, "hazard");
  scafVox.box(-9, 15, -9, 10, 16, -8, "woodLight");
  scafVox.box(-9, 15, 9, 10, 16, 10, "woodLight");
  const scafFrame = buildVoxelMesh(scafVox, { scale: 0.22 });
  scaffoldGroup.add(scafFrame);

  const floatingCubes = [];
  const cubeCols = ["busYellow", "teal", "terracotta"];
  for (let i = 0; i < 3; i++) {
    const cv = new Vox(960 + i);
    cv.box(-2, -2, -2, 2, 2, 2, cubeCols[i], 0.35);
    const cm = buildVoxelMesh(cv, { scale: 0.2 });
    scaffoldGroup.add(cm);
    floatingCubes.push(cm);
  }
  scaffoldGroup.visible = false;
  group.add(scaffoldGroup);
  group.visible = false;

  let baseRadius = 3.3;
  function setPlotRadius(r) {
    baseRadius = Math.max(1.3, Math.min(12.5, Number(r) || 3.3));
    const corner = baseRadius * 0.7;
    const signs = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (let i = 0; i < 4; i++) {
      stakeCorners[i].position.set(signs[i][0] * corner, 0, signs[i][1] * corner);
      const stakeScale = Math.max(0.82, Math.min(1.55, 0.78 + baseRadius * 0.08));
      stakeCorners[i].scale.setScalar(stakeScale);
    }
    const scafScaleXZ = Math.max(0.55, Math.min(2.85, baseRadius / 2.75));
    const scafScaleY = Math.max(0.68, Math.min(2.1, 0.7 + baseRadius * 0.14));
    scafFrame.scale.set(scafScaleXZ, scafScaleY, scafScaleXZ);
  }
  setPlotRadius(3.3);

  return {
    group,
    ring,
    ringMat,
    scaffoldGroup,
    floatingCubes,
    setPlotRadius,
    getPlotRadius: () => baseRadius,
  };
}

const FEED_DOT_COLORS = {
  weather: "#f5b82e",
  surf: "#3ca7de",
  wind: "#4eb86e",
  time: "#d99b38",
  moon: "#9370cf",
  iss: "#3ec9bd",
};

function drawFeedBadgeCanvas(canvas, reading) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  roundRectPath(ctx, 6, 6, w - 12, h - 12, 54);
  ctx.fillStyle = "rgba(22, 28, 24, 0.88)";
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
  ctx.stroke();

  const dotCol = FEED_DOT_COLORS[reading.kind] || "#3fb963";
  ctx.fillStyle = dotCol;
  ctx.beginPath();
  ctx.arc(46, h / 2, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 40px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(String(reading.badge || "").slice(0, 20), 74, h / 2 + 2);
}

const ISLAND_GLSL_HELPERS = `
  float roundedBoxSdf(vec2 wp, float halfExtent, float corner) {
    float bx = halfExtent - corner;
    vec2 q = abs(wp) - vec2(bx);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
  }
  float islandCliffFactor(float theta) {
    return clamp(0.48 + 0.58 * sin(3.0 * theta - 0.4) + 0.34 * cos(5.0 * theta + 1.1), 0.0, 1.0);
  }
  float islandInlandMargin(vec2 wp) {
    float w1 = sin(wp.x * 0.036 + wp.y * 0.022) * 4.0 + cos(wp.y * 0.052 - wp.x * 0.017) * 3.1;
    float w2 = sin(wp.x * 0.11 - wp.y * 0.09) * 1.4;
    return -roundedBoxSdf(wp, 162.0, 34.0) + w1 + w2;
  }
`;

function buildEndlessGrassMaterial(uniforms) {
  const mat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.9,
    metalness: 0.0,
    dithering: true,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uFocusXZ = uniforms.uFocusXZ;
    shader.uniforms.uHorizonRange = uniforms.uHorizonRange;
    shader.uniforms.uZones = uniforms.uZones;
    shader.uniforms.uZoneCount = uniforms.uZoneCount;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;`,
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWorldNormal = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform vec2 uFocusXZ;
        uniform vec2 uHorizonRange;
        uniform vec4 uZones[${MAX_SHADER_ZONES}];
        uniform int uZoneCount;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        vec3 srgb2lin(float r, float g, float b) {
          return pow(vec3(r, g, b) / 255.0, vec3(2.2));
        }
        float mHash(vec2 p) {
          vec2 q = fract(p * vec2(123.34, 456.21));
          q += dot(q, q + 45.32);
          return fract(q.x * q.y);
        }
        float mNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mHash(i + vec2(0.0, 0.0)), mHash(i + vec2(1.0, 0.0)), u.x),
            mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        ${ISLAND_GLSL_HELPERS}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 wp = vWorldPos.xz;
        const float TILE = 0.85;
        vec2 tileCoord = wp / TILE;
        vec2 cell = floor(tileCoord);
        vec2 cellUv = fract(tileCoord);
        vec2 cellCenter = (cell + 0.5) * TILE;

        float tilePx = max(fwidth(tileCoord.x), fwidth(tileCoord.y));
        float tileDetail = 1.0 - smoothstep(0.06, 0.20, tilePx);

        vec3 turfDeep = srgb2lin(66.0, 126.0, 56.0);
        vec3 turfBase = srgb2lin(86.0, 148.0, 68.0);
        vec3 turfMid  = srgb2lin(104.0, 166.0, 76.0);
        vec3 turfSun  = srgb2lin(126.0, 184.0, 86.0);

        float meadowZone = mNoise(wp * 0.028);
        float subZone = mNoise(wp * 0.085 + vec2(19.4, -11.2));
        float cellH = mHash(cell);
        float cellH2 = mHash(cell + vec2(37.2, -91.7));
        vec2 terraceBlock = floor(cell * 0.25);
        float lawnCheck = mod(terraceBlock.x + terraceBlock.y, 2.0);

        vec3 grassCol = mix(turfDeep, turfBase, smoothstep(0.20, 0.68, meadowZone));
        grassCol = mix(grassCol, turfMid, smoothstep(0.42, 0.85, subZone) * 0.72);
        grassCol = mix(grassCol, turfSun, smoothstep(0.68, 0.96, meadowZone * 0.6 + subZone * 0.4) * 0.45);

        // Organic voxel-stepped ground biome zones
        float borderWarp = (mNoise(cellCenter * 0.15) - 0.5) * 4.2 + (mNoise(cellCenter * 0.37 + 11.3) - 0.5) * 1.8;
        float volcanicGlowMask = 0.0;

        for (int i = 0; i < ${MAX_SHADER_ZONES}; i++) {
          if (i >= uZoneCount) break;
          vec4 zn = uZones[i];
          float d = length(cellCenter - zn.xy) + borderWarp;
          float w = 1.0 - smoothstep(zn.z * 0.62, zn.z * 1.06, d);
          if (w > 0.01) {
            int bId = int(zn.w + 0.5);
            vec3 bCol = grassCol;
            if (bId == 1) {
              bCol = mix(srgb2lin(84.0, 152.0, 64.0), srgb2lin(114.0, 178.0, 78.0), subZone);
              if (cellH2 > 0.92) {
                bCol = cellH > 0.5 ? srgb2lin(249.0, 214.0, 92.0) : srgb2lin(242.0, 148.0, 184.0);
              }
            } else if (bId == 2) {
              bCol = mix(srgb2lin(224.0, 194.0, 134.0), srgb2lin(242.0, 221.0, 168.0), subZone);
              if (cellH2 > 0.93) bCol = srgb2lin(250.0, 243.0, 224.0);
            } else if (bId == 3) {
              bCol = mix(srgb2lin(56.0, 114.0, 58.0), srgb2lin(78.0, 138.0, 68.0), subZone);
              if (cellH2 > 0.86) bCol = srgb2lin(108.0, 118.0, 112.0);
            } else if (bId == 4) {
              bCol = mix(srgb2lin(42.0, 44.0, 52.0), srgb2lin(66.0, 64.0, 72.0), subZone);
            } else if (bId == 5) {
              bCol = mix(srgb2lin(222.0, 236.0, 248.0), srgb2lin(247.0, 251.0, 255.0), subZone);
            } else if (bId == 6) {
              bCol = mix(srgb2lin(116.0, 122.0, 126.0), srgb2lin(142.0, 146.0, 148.0), subZone);
            } else if (bId == 7) {
              bCol = mix(srgb2lin(182.0, 124.0, 56.0), srgb2lin(218.0, 158.0, 68.0), subZone);
              if (cellH2 > 0.82) bCol = srgb2lin(174.0, 78.0, 52.0);
              else if (cellH2 < 0.22) bCol = srgb2lin(116.0, 162.0, 72.0);
            } else if (bId == 8) {
              bCol = mix(srgb2lin(198.0, 114.0, 68.0), srgb2lin(224.0, 152.0, 96.0), subZone);
            } else if (bId == 9) {
              bCol = mix(srgb2lin(68.0, 130.0, 56.0), srgb2lin(96.0, 152.0, 68.0), subZone);
              if (cellH2 > 0.94) bCol = mix(bCol, srgb2lin(118.0, 146.0, 66.0), 0.55);
            }
            grassCol = mix(grassCol, bCol, w);
          }
        }

        // Steep cliff faces & mountain massif rock/snow bands
        float cliffSlope = 1.0 - smoothstep(0.46, 0.70, clamp(vWorldNormal.y, 0.0, 1.0));
        float cliffStrata = fract(vWorldPos.y * 0.85 + cellH * 0.22);
        vec3 mountainRock = mix(srgb2lin(104.0, 108.0, 116.0), srgb2lin(136.0, 138.0, 142.0), smoothstep(0.25, 0.8, cliffStrata));
        grassCol = mix(grassCol, mountainRock, clamp(cliffSlope * 1.15, 0.0, 1.0));

        float highRock = smoothstep(14.5, 22.0, vWorldPos.y);
        grassCol = mix(grassCol, mountainRock, highRock * 0.78);
        float snowCap = smoothstep(23.5, 28.5, vWorldPos.y + (subZone - 0.5) * 2.2) * smoothstep(0.68, 0.90, clamp(vWorldNormal.y, 0.0, 1.0));
        grassCol = mix(grassCol, srgb2lin(238.0, 245.0, 252.0), snowCap);

        // Island Coastline & Inland Riverbed Pebble/Moss Rim
        float coastTheta = length(cellCenter) > 1e-4 ? atan(cellCenter.y, cellCenter.x) : 0.0;
        float cliffAmt = islandCliffFactor(coastTheta);
        float coastM = islandInlandMargin(cellCenter) + borderWarp * 0.38;

        // Damp mossy pebble riverbed beneath the flowing stream & plunge pool
        if (coastM > 4.5 && vWorldPos.y < -0.18) {
          float bedBlend = smoothstep(-0.18, -0.75, vWorldPos.y);
          vec3 pebbleBed = mix(srgb2lin(82.0, 96.0, 82.0), srgb2lin(62.0, 74.0, 72.0), subZone);
          if (cellH2 > 0.78) pebbleBed = srgb2lin(110.0, 114.0, 110.0);
          grassCol = mix(grassCol, pebbleBed, bedBlend * 0.92);
        }

        float duneBlend = 1.0 - smoothstep(1.2, 5.6, coastM);
        vec3 duneGrass = mix(srgb2lin(138.0, 178.0, 82.0), srgb2lin(174.0, 192.0, 108.0), subZone);
        grassCol = mix(grassCol, duneGrass, duneBlend * 0.72);

        float shoreBlend = 1.0 - smoothstep(-1.2, 1.8, coastM);
        if (shoreBlend > 0.005) {
          vec3 drySand = mix(srgb2lin(234.0, 206.0, 146.0), srgb2lin(249.0, 232.0, 184.0), subZone);
          if (cellH2 > 0.92) drySand = srgb2lin(253.0, 247.0, 230.0);
          float wetBand = smoothstep(-0.26, -0.68, vWorldPos.y);
          vec3 wetSand = mix(srgb2lin(182.0, 150.0, 98.0), srgb2lin(146.0, 122.0, 82.0), cellH * 0.5);
          vec3 beachCol = mix(drySand, wetSand, wetBand);

          float strata = fract(vWorldPos.y * -1.8 + cellH * 0.25);
          vec3 cliffRock = mix(srgb2lin(168.0, 160.0, 144.0), srgb2lin(132.0, 126.0, 116.0), smoothstep(0.25, 0.85, strata));
          cliffRock = mix(cliffRock, srgb2lin(112.0, 108.0, 102.0), wetBand * 0.55);

          float rockMask = smoothstep(0.46, 0.78, cliffAmt + (subZone - 0.5) * 0.22);
          vec3 coastCol = mix(beachCol, cliffRock, rockMask);
          grassCol = mix(grassCol, coastCol, shoreBlend);
        }

        float blockTone = (floor(cellH * 4.0) / 3.0 - 0.5) * 0.075 + (lawnCheck - 0.5) * 0.028;
        grassCol *= 1.0 + blockTone * tileDetail;

        vec2 edgeDist = min(cellUv, 1.0 - cellUv);
        float minEdge = min(edgeDist.x, edgeDist.y);
        float seamW = max(0.042, tilePx * 1.35);
        float seam = smoothstep(0.0, seamW, minEdge);
        grassCol *= mix(1.0 - 0.085 * tileDetail, 1.0, seam);

        float topLip = (1.0 - smoothstep(0.0, 0.14, cellUv.y)) * seam;
        grassCol += grassCol * topLip * 0.045 * tileDetail;

        vec2 cloudUv = wp * 0.011 + vec2(uTime * 0.008, uTime * 0.0045);
        float cloud = mNoise(cloudUv) * 0.65 + mNoise(cloudUv * 2.0 + 3.7) * 0.35;
        grassCol *= mix(0.92, 1.05, smoothstep(0.32, 0.70, cloud));

        diffuseColor.rgb = grassCol;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (volcanicGlowMask > 0.01) {
          totalEmissiveRadiance += srgb2lin(255.0, 102.0, 28.0) * (volcanicGlowMask * 0.85);
        }`,
      );
  };
  mat.customProgramCacheKey = () => "geminisland-forest-valley-v10";
  return mat;
}

function buildIslandTerrainGeometry() {
  const size = 408;
  const half = size * 0.5;
  const fineSegs = 256;
  const macroSegs = 32;
  const sub = fineSegs / macroSegs; // 8 fine steps per macro cell
  const step = size / fineSegs;
  const gridStride = fineSegs + 1;

  // High-resolution mesh across the entire sculpted island landmass (valley, hills, mountain, cliff, river & shore);
  // deep offshore seabed far beyond the beaches remains coarse quads.
  const isFine = new Uint8Array(macroSegs * macroSegs);
  for (let mz = 0; mz < macroSegs; mz++) {
    for (let mx = 0; mx < macroSegs; mx++) {
      let fine = 0;
      for (let sz = 0; sz <= 2 && !fine; sz++) {
        const z = -half + (mz * sub + sz * (sub * 0.5)) * step;
        for (let sx = 0; sx <= 2; sx++) {
          const x = -half + (mx * sub + sx * (sub * 0.5)) * step;
          if (getIslandMargin(x, z) > -26.0) {
            fine = 1;
            break;
          }
        }
      }
      isFine[mz * macroSegs + mx] = fine;
    }
  }

  const vertMap = new Int32Array(gridStride * gridStride);
  vertMap.fill(-1);
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const getVert = (gx, gz) => {
    const key = gz * gridStride + gx;
    let idx = vertMap[key];
    if (idx !== -1) return idx;
    idx = positions.length / 3;
    vertMap[key] = idx;
    const x = -half + gx * step;
    const z = -half + gz * step;
    const y = getTerrainHeight(x, z);
    positions.push(x, y, z);
    uvs.push(gx / fineSegs, 1 - gz / fineSegs);
    const [nx, ny, nz] = getTerrainNormal(x, z);
    normals.push(nx, ny, nz);
    return idx;
  };

  for (let mz = 0; mz < macroSegs; mz++) {
    const gz0 = mz * sub;
    for (let mx = 0; mx < macroSegs; mx++) {
      const gx0 = mx * sub;
      if (isFine[mz * macroSegs + mx]) {
        for (let dz = 0; dz < sub; dz++) {
          const r0 = gz0 + dz;
          const r1 = r0 + 1;
          for (let dx = 0; dx < sub; dx++) {
            const c0 = gx0 + dx;
            const c1 = c0 + 1;
            const nw = getVert(c0, r0);
            const ne = getVert(c1, r0);
            const sw = getVert(c0, r1);
            const se = getVert(c1, r1);
            indices.push(nw, sw, ne, sw, se, ne);
          }
        }
      } else {
        const fineN = mz > 0 && isFine[(mz - 1) * macroSegs + mx] === 1;
        const fineS = mz + 1 < macroSegs && isFine[(mz + 1) * macroSegs + mx] === 1;
        const fineW = mx > 0 && isFine[mz * macroSegs + (mx - 1)] === 1;
        const fineE = mx + 1 < macroSegs && isFine[mz * macroSegs + (mx + 1)] === 1;
        if (!fineN && !fineS && !fineW && !fineE) {
          const nw = getVert(gx0, gz0);
          const ne = getVert(gx0 + sub, gz0);
          const sw = getVert(gx0, gz0 + sub);
          const se = getVert(gx0 + sub, gz0 + sub);
          indices.push(nw, sw, ne, sw, se, ne);
        } else {
          const center = getVert(gx0 + (sub >> 1), gz0 + (sub >> 1));
          if (fineN) {
            for (let i = 0; i < sub; i++) {
              indices.push(center, getVert(gx0 + i + 1, gz0), getVert(gx0 + i, gz0));
            }
          } else {
            indices.push(center, getVert(gx0 + sub, gz0), getVert(gx0, gz0));
          }
          if (fineW) {
            for (let i = 0; i < sub; i++) {
              indices.push(center, getVert(gx0, gz0 + i), getVert(gx0, gz0 + i + 1));
            }
          } else {
            indices.push(center, getVert(gx0, gz0), getVert(gx0, gz0 + sub));
          }
          if (fineS) {
            for (let i = 0; i < sub; i++) {
              indices.push(center, getVert(gx0 + i, gz0 + sub), getVert(gx0 + i + 1, gz0 + sub));
            }
          } else {
            indices.push(center, getVert(gx0, gz0 + sub), getVert(gx0 + sub, gz0 + sub));
          }
          if (fineE) {
            for (let i = 0; i < sub; i++) {
              indices.push(center, getVert(gx0 + sub, gz0 + i + 1), getVert(gx0 + sub, gz0 + i));
            }
          } else {
            indices.push(center, getVert(gx0 + sub, gz0 + sub), getVert(gx0 + sub, gz0));
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(
    positions.length / 3 <= 65535
      ? new THREE.Uint16BufferAttribute(indices, 1)
      : new THREE.Uint32BufferAttribute(indices, 1),
  );
  geo.computeBoundingSphere();
  return geo;
}

function buildIslandOceanMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: uniforms.uTime,
      uFocusXZ: uniforms.uFocusXZ,
      uNight: uniforms.uNight,
      uSunDir: { value: new THREE.Vector3(64, 118, 76).normalize() },
    },
    toneMapped: true,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec2 uFocusXZ;
      uniform float uNight;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;

      vec3 srgb2lin(float r, float g, float b) {
        return pow(vec3(r, g, b) / 255.0, vec3(2.2));
      }
      float oHash(vec2 p) {
        vec2 q = fract(p * vec2(127.1, 311.7));
        q += dot(q, q + 34.23);
        return fract(q.x * q.y);
      }
      float oNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(oHash(i), oHash(i + vec2(1.0, 0.0)), u.x),
          mix(oHash(i + vec2(0.0, 1.0)), oHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      ${ISLAND_GLSL_HELPERS}

      void main() {
        vec2 wp = vWorldPos.xz;
        float rawMargin = islandInlandMargin(wp);
        // Cull ocean strictly under the dry interior terrain to save GPU fillrate
        if (rawMargin > 3.5) discard;

        // Voxel-quantized ocean cell for charming blocky surf & caustic shimmer
        const float WTILE = 0.95;
        vec2 wCell = floor(wp / WTILE);
        vec2 wCenter = (wCell + 0.5) * WTILE;
        float cellRand = oHash(wCell);

        float coastM = islandInlandMargin(wCenter) + (oNoise(wCenter * 0.14) - 0.5) * 1.4;
        // Waterline occurs around coastM = -5.6m (where terrain reaches y = -0.56)
        float offshore = max(0.0, -coastM - 5.2);

        // Shallow turquoise lagoon -> sunlit aquamarine shelf -> deep cobalt sea
        vec3 cShallow = srgb2lin(66.0, 208.0, 212.0);
        vec3 cLagoon  = srgb2lin(38.0, 166.0, 204.0);
        vec3 cShelf   = srgb2lin(26.0, 122.0, 184.0);
        vec3 cDeep    = srgb2lin(19.0, 86.0, 152.0);

        vec3 waterCol = mix(cShallow, cLagoon, smoothstep(0.0, 9.5, offshore));
        waterCol = mix(waterCol, cShelf, smoothstep(8.0, 28.0, offshore));
        waterCol = mix(waterCol, cDeep, smoothstep(26.0, 82.0, offshore));

        // Blocky voxel water swell & shallow reef caustics
        float swell1 = oNoise(wCenter * 0.075 + vec2(uTime * 0.22, -uTime * 0.16));
        float swell2 = oNoise(wCenter * 0.16 + vec2(-uTime * 0.18, uTime * 0.24));
        float caustic = smoothstep(0.56, 0.84, swell1 * 0.55 + swell2 * 0.45);
        float shallowMask = 1.0 - smoothstep(2.0, 22.0, offshore);
        waterCol += srgb2lin(125.0, 240.0, 245.0) * (caustic * shallowMask * 0.18);
        waterCol *= 0.94 + 0.12 * smoothstep(0.25, 0.78, swell1);

        // Animated lapping shoreline surf & voxel seafoam bands
        float wavePhase1 = offshore * 0.72 - uTime * 2.15 + swell1 * 2.2;
        float waveBand1 = smoothstep(0.72, 0.96, sin(wavePhase1)) * (1.0 - smoothstep(1.5, 13.5, offshore));
        float shoreLip = 1.0 - smoothstep(0.0, 1.85, offshore);
        float foam = clamp(max(shoreLip * (0.78 + 0.22 * sin(uTime * 2.8 + cellRand * 6.2)), waveBand1 * 0.88), 0.0, 1.0);
        vec3 foamColor = mix(srgb2lin(246.0, 252.0, 255.0), srgb2lin(108.0, 134.0, 174.0), uNight * 0.85);
        waterCol = mix(waterCol, foamColor, foam);

        // Sunlit golden-hour ocean sparkles & dim moonlight shimmer at night
        float glintNoise = oNoise(wp * 0.42 + vec2(uTime * 0.65, -uTime * 0.48));
        float glint = smoothstep(0.86, 0.97, glintNoise * 0.7 + cellRand * 0.3) * (1.0 - shoreLip * 0.7);
        vec3 glintCol = mix(srgb2lin(255.0, 246.0, 214.0) * 0.34, srgb2lin(142.0, 176.0, 224.0) * 0.16, uNight);
        waterCol += glintCol * glint;

        // Dim surrounding ocean into moonlit midnight indigo at night
        vec3 nightOceanTint = mix(srgb2lin(20.0, 42.0, 74.0), srgb2lin(8.0, 18.0, 40.0), smoothstep(2.0, 42.0, offshore));
        waterCol = mix(waterCol, nightOceanTint + foamColor * (foam * 0.42), uNight * 0.82);

        // Seamless atmospheric blend into coastal horizon sky mist
        float distFocus = length(wp - uFocusXZ);
        float horizonMix = smoothstep(240.0, 680.0, distFocus);
        vec3 seaHorizon = mix(srgb2lin(188.0, 224.0, 245.0), srgb2lin(14.0, 23.0, 46.0), uNight * 0.92);
        waterCol = mix(waterCol, seaHorizon, horizonMix);

        gl_FragColor = vec4(waterCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function buildCoastalRockMesh(variant = 0) {
  const v = new Vox(940 + variant * 29);
  const cMain = variant % 2 === 0 ? "stone" : "limestone";
  const cDark = "concrete2";
  v.sphere(0, 1.4, 0, 3.4, 2.2, 2.9, cMain);
  v.sphere(2.4, 0.9, 1.3, 2.3, 1.6, 2.1, cDark);
  if (variant % 3 === 0) {
    v.sphere(-2.1, 1.0, -1.1, 2.0, 1.5, 1.9, "moss");
  }
  v.clear(-7, -4, -7, 7, -1, 7);
  return buildVoxelMesh(v, { scale: 0.32 });
}

const sharedRibbonMatCache = new Map();

function getSharedRibbonMaterial(polyOffset) {
  let mat = sharedRibbonMatCache.get(polyOffset);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: polyOffset,
      polygonOffsetUnits: polyOffset * 1.5,
    });
    sharedRibbonMatCache.set(polyOffset, mat);
  }
  return mat;
}

function buildRibbonSliceData(
  curve,
  sampleCount,
  halfWidth,
  yOffset,
  colorHex,
  roundCaps = true,
  sampleGroundY = getTerrainHeight,
) {
  const pts = curve.getSpacedPoints(sampleCount);
  const isClosed = Boolean(curve.closed);
  const ringCount = isClosed ? pts.length - 1 : pts.length;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < pts.length; i++) {
    const p = isClosed && i === pts.length - 1 ? pts[0] : pts[i];
    const prev = isClosed
      ? pts[(i - 1 + ringCount) % ringCount]
      : pts[Math.max(0, i - 1)];
    const next = isClosed
      ? pts[(i + 1) % ringCount]
      : pts[Math.min(pts.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const rx = -tz * halfWidth;
    const rz = tx * halfWidth;
    const yL = sampleGroundY(p.x - rx, p.z - rz) + yOffset;
    const yR = sampleGroundY(p.x + rx, p.z + rz) + yOffset;

    positions.push(p.x - rx, yL, p.z - rz);
    positions.push(p.x + rx, yR, p.z + rz);
    normals.push(0, 1, 0, 0, 1, 0);
    const v = i / Math.max(1, pts.length - 1);
    uvs.push(0, v, 1, v);

    if (i < pts.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 3, base, base + 3, base + 2);
    }
  }

  for (const side of [-1, 1]) {
    const sideBase = positions.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const p = isClosed && i === pts.length - 1 ? pts[0] : pts[i];
      const prev = isClosed
        ? pts[(i - 1 + ringCount) % ringCount]
        : pts[Math.max(0, i - 1)];
      const next = isClosed
        ? pts[(i + 1) % ringCount]
        : pts[Math.min(pts.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const nx = -tz * side;
      const nz = tx * side;
      const ex = p.x + nx * halfWidth;
      const ez = p.z + nz * halfWidth;
      const gy = sampleGroundY(ex, ez);

      positions.push(ex, gy + yOffset, ez);
      positions.push(ex, gy - 0.35, ez);
      normals.push(nx, 0.25, nz, nx, 0.25, nz);
      const v = i / Math.max(1, pts.length - 1);
      uvs.push(v, 1, v, 0);

      if (i < pts.length - 1) {
        const b = sideBase + i * 2;
        if (side === 1) {
          indices.push(b, b + 1, b + 3, b, b + 3, b + 2);
        } else {
          indices.push(b, b + 3, b + 1, b, b + 2, b + 3);
        }
      }
    }
  }

  if (!isClosed && roundCaps && pts.length >= 2) {
    const CAP_SEGS = 8;
    const appendCap = (centerPt, outTx, outTz) => {
      const lx = -outTz;
      const lz = outTx;
      const centerIdx = positions.length / 3;
      const cy = sampleGroundY(centerPt.x, centerPt.z);
      positions.push(centerPt.x, cy + yOffset, centerPt.z);
      normals.push(0, 1, 0);
      uvs.push(0.5, 0.5);

      const fanStart = positions.length / 3;
      for (let k = 0; k <= CAP_SEGS; k++) {
        const th = (k / CAP_SEGS) * Math.PI;
        const dx = -lx * Math.cos(th) + outTx * Math.sin(th);
        const dz = -lz * Math.cos(th) + outTz * Math.sin(th);
        const cx = centerPt.x + dx * halfWidth;
        const cz = centerPt.z + dz * halfWidth;
        positions.push(cx, sampleGroundY(cx, cz) + yOffset, cz);
        normals.push(0, 1, 0);
        uvs.push(0.5 + dx * 0.5, 0.5 + dz * 0.5);
      }
      for (let k = 0; k < CAP_SEGS; k++) {
        indices.push(centerIdx, fanStart + k + 1, fanStart + k);
      }

      const skirtStart = positions.length / 3;
      for (let k = 0; k <= CAP_SEGS; k++) {
        const th = (k / CAP_SEGS) * Math.PI;
        const dx = -lx * Math.cos(th) + outTx * Math.sin(th);
        const dz = -lz * Math.cos(th) + outTz * Math.sin(th);
        const ex = centerPt.x + dx * halfWidth;
        const ez = centerPt.z + dz * halfWidth;
        const ey = sampleGroundY(ex, ez);
        positions.push(ex, ey + yOffset, ez);
        positions.push(ex, ey - 0.35, ez);
        normals.push(dx, 0.25, dz, dx, 0.25, dz);
        uvs.push(k / CAP_SEGS, 1, k / CAP_SEGS, 0);
      }
      for (let k = 0; k < CAP_SEGS; k++) {
        const b = skirtStart + k * 2;
        indices.push(b, b + 2, b + 3, b, b + 3, b + 1);
      }
    };

    const sDx = pts[0].x - pts[1].x;
    const sDz = pts[0].z - pts[1].z;
    const sLen = Math.hypot(sDx, sDz) || 1;
    appendCap(pts[0], sDx / sLen, sDz / sLen);

    const last = pts.length - 1;
    const eDx = pts[last].x - pts[last - 1].x;
    const eDz = pts[last].z - pts[last - 1].z;
    const eLen = Math.hypot(eDx, eDz) || 1;
    appendCap(pts[last], eDx / eLen, eDz / eLen);
  }

  const col = new THREE.Color(colorHex);
  return {
    positions,
    normals,
    uvs,
    indices,
    r: col.r,
    g: col.g,
    b: col.b,
  };
}

function buildMergedRibbonMesh(slices, polyOffset = -1, receiveShadow = true) {
  if (!slices || slices.length === 0) return null;
  let totalVerts = 0;
  let totalIndices = 0;
  for (const s of slices) {
    totalVerts += s.positions.length / 3;
    totalIndices += s.indices.length;
  }
  if (totalVerts === 0 || totalIndices === 0) return null;

  const posOut = new Float32Array(totalVerts * 3);
  const normOut = new Float32Array(totalVerts * 3);
  const colOut = new Float32Array(totalVerts * 3);
  const uvOut = new Float32Array(totalVerts * 2);
  const idxOut =
    totalVerts <= 65535 ? new Uint16Array(totalIndices) : new Uint32Array(totalIndices);

  let vCur = 0;
  let iCur = 0;
  for (const s of slices) {
    const vCount = s.positions.length / 3;
    posOut.set(s.positions, vCur * 3);
    normOut.set(s.normals, vCur * 3);
    uvOut.set(s.uvs, vCur * 2);
    for (let v = 0; v < vCount; v++) {
      const o3 = (vCur + v) * 3;
      colOut[o3] = s.r;
      colOut[o3 + 1] = s.g;
      colOut[o3 + 2] = s.b;
    }
    for (let k = 0; k < s.indices.length; k++) {
      idxOut[iCur + k] = s.indices[k] + vCur;
    }
    vCur += vCount;
    iCur += s.indices.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(posOut, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normOut, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colOut, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvOut, 2));
  geo.setIndex(new THREE.BufferAttribute(idxOut, 1));
  geo.computeBoundingSphere();

  const mesh = new THREE.Mesh(geo, getSharedRibbonMaterial(polyOffset));
  mesh.receiveShadow = receiveShadow;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  mesh.userData.sharedMaterial = true;
  return mesh;
}

function buildMeadowTreeMesh(variant = 0) {
  const v = new Vox(700 + variant * 29);
  const palettes = [
    { trunk: "#52321b", dark: "#1e4b25", mid: "#2d6e35", light: "#418845" },
    { trunk: "#5b371e", dark: "#225329", mid: "#35783a", light: "#4a924b" },
    { trunk: "#482a16", dark: "#183e20", mid: "#24592c", light: "#36733b" },
    { trunk: "#633c22", dark: "#2a5729", mid: "#3f7e38", light: "#579846" },
  ];
  const pal = palettes[variant % palettes.length];
  // Sturdy conifer trunk dipping -2 voxels into sloped soil so trees never float on hills
  v.box(-1, -2, -1, 1, 1, 1, pal.trunk);
  v.box(0, -1, 0, 1, 14, 1, pal.trunk);
  // 4 layered pine needle bough tiers tapering cleanly to the crown spire
  const hBoost = variant % 2 === 0 ? 2 : 0;
  v.cone(0.5, 5, 13 + hBoost, 0.5, 5.2, 1.3, pal.dark);
  v.cone(0.5, 9, 17 + hBoost, 0.5, 4.3, 1.1, pal.mid);
  v.cone(0.5, 13, 21 + hBoost, 0.5, 3.2, 0.8, pal.light);
  v.cone(0.5, 17, 24 + hBoost, 0.5, 2.0, 0.3, pal.light);
  return buildVoxelMesh(v, { scale: 0.31 });
}

function buildMeadowBushMesh(variant = 0) {
  const v = new Vox(820 + variant * 23);
  if (variant % 3 === 2) {
    // Mossy woodland rock cluster on forest floor
    v.sphere(0, 1.2, 0, 3.0, 2.0, 2.7, "granite");
    v.sphere(1.4, 0.8, 1.1, 2.0, 1.4, 1.9, "stone");
    v.sphere(-0.4, 2.2, 0, 2.4, 0.9, 2.2, "#396e35");
  } else {
    // Woodland fern & wild berry bush
    const baseCol = variant % 2 === 0 ? "#2d6832" : "#3a7a3a";
    v.sphere(0, 1.4, 0, 3.2, 1.9, 3.0, baseCol);
    v.sphere(1.9, 1.1, 1.1, 2.2, 1.5, 2.0, "#4e8e48");
    v.sphere(-1.6, 1.1, -0.9, 2.0, 1.4, 2.1, "#245428");
    const accent = variant % 2 === 0 ? "#d94e43" : "#f2c14e";
    v.put(-1, 3, 1, accent);
    v.put(2, 2, 1, accent);
  }
  v.clear(-6, -4, -6, 6, -1, 6);
  return buildVoxelMesh(v, { scale: 0.25 });
}

function buildPineStumpMesh() {
  const v = new Vox(745);
  v.box(-1, -2, -1, 1, 2, 1, "#52321b");
  v.box(0, 2, 0, 1, 3, 1, "#c89b6e");
  return buildVoxelMesh(v, { scale: 0.31 });
}

function buildPineSaplingMesh() {
  const v = new Vox(759);
  v.box(0, -1, 0, 0, 3, 0, "#5c3920");
  v.cone(0, 2, 6, 0, 2.2, 0.4, "#35883e");
  return buildVoxelMesh(v, { scale: 0.28 });
}

function computeBlueprintSignature(bp) {
  if (!bp) return "";
  const opsSig = (bp.ops || []).map((o) => o.op).join(",");
  const partsSig = (bp.parts || [])
    .map((p) => `${p.name}:${p.kind}:${p.phase || 0}:${(p.pivot || []).join(",")}:${(p.ops || []).length}`)
    .join("|");
  return `${bp.category || ""}:${bp.scaleClass || ""}:${bp.interaction?.kind || ""}:${bp.stats?.voxels || 0}:${opsSig}#${partsSig}`;
}

function computeRouteBuildingDetour(posX, posZ, rightX, rightZ, baseLane, buildingEntities, selfEnt) {
  let extraOffset = 0;
  for (let i = 0; i < buildingEntities.length; i++) {
    const other = buildingEntities[i];
    if (other === selfEnt) continue;
    if (other.data.category !== "building" && other.data.behavior?.type !== "landmark") continue;
    const box = getBuildingTightBox(other, 0.78);
    const maxHalf = Math.max(box.halfX, box.halfZ);
    const clearPad = 0.88;
    const dx = other.x - posX;
    const dz = other.z - posZ;
    if (Math.abs(dx) > maxHalf + 4.2 || Math.abs(dz) > maxHalf + 4.2) continue;

    const candX = posX + rightX * (baseLane + extraOffset);
    const candZ = posZ + rightZ * (baseLane + extraOffset);
    const bYaw = other.yaw || 0;
    const bFx = Math.sin(bYaw);
    const bFz = Math.cos(bYaw);
    const bRx = -bFz;
    const bRz = bFx;
    const cdx = candX - other.x;
    const cdz = candZ - other.z;
    const lR = Math.abs(cdx * bRx + cdz * bRz) - box.halfX;
    const lF = Math.abs(cdx * bFx + cdz * bFz) - box.halfZ;
    const boxDist = lR > 0 && lF > 0 ? Math.hypot(lR, lF) : Math.max(lR, lF);
    if (boxDist >= clearPad) continue;

    const obsLat = dx * rightX + dz * rightZ;
    const pen = clearPad - boxDist;
    const pushRight = obsLat - baseLane <= 0;
    const needed = Math.max(-1.65, Math.min(1.65, extraOffset + (pushRight ? pen : -pen)));
    if (Math.abs(needed) > Math.abs(extraOffset)) {
      extraOffset = needed;
    }
  }
  return extraOffset;
}

class CreationSimEntity {
  constructor(creation, index = 0, onInteractiveEvent = null, creationsGroup = null) {
    this.id = creation.id;
    this.index = index;
    this.data = creation;
    this.onInteractiveEvent = onInteractiveEvent;
    this.blueprintSig = computeBlueprintSignature(creation.blueprint);
    this.secondaryVehicle = null;
    this.isCoopChicken =
      String(creation.id || "").startsWith("seed-coop-") ||
      /\b(chicken|hen|rooster)\b/i.test(creation.name || "");

    this.group = buildCreationGroup(creation.blueprint, {
      seed: 17 + index * 13,
      useWorldScale: true,
    });
    this.group.rotation.order = "YXZ";
    this.group.userData.creationId = this.id;

    this.x = creation.x;
    this.z = creation.z;
    this.y = getTerrainHeight(this.x, this.z) + 0.004;
    this.yaw = creation.yaw || 0;
    this.wheelAngle = 0;
    this.moveFactor = 0;
    this.spawnScale = creation.isSeed ? 1.0 : 0.05;

    const worldUnit = getWorldVoxelSize(creation.scaleClass);
    this.footprintRadius = getCreationFootprintRadius(
      creation.scaleClass,
      creation.blueprint?.stats?.footprintX ?? 14,
      creation.blueprint?.stats?.footprintZ ?? 14,
    );
    this.topY = Math.max(1.8, (creation.blueprint?.stats?.maxY || 14) * worldUnit);
    this.feedReading = null;
    this.feedBadgeText = "";
    this.feedCanvas = null;
    this.feedTex = null;
    this.feedMesh = null;

    this.routeCurve = null;
    this.routeSignature = "";
    this.routeClosed = true;
    this.routeDir = 1;
    this.routeLength = 1;
    this.routeDist = (index * 37.3) % 120;
    this.effectiveSpeed = null;
    this.deBunchedOnce = false;
    this.hasSteppedOnce = false;
    this.stopArcPositions = [];
    this.dwellingStop = null;
    this.dwellTimer = 0;
    this.lastStoppedId = null;
    this.currentLaneOffset = 1.12;
    this.buildingDetourOffset = 0;
    this.smoothVelX = Math.sin(this.yaw);
    this.smoothVelZ = Math.cos(this.yaw);
    this.yieldTimer = 0;
    this.doorX = this.x;
    this.doorZ = this.z;
    this.phys = createVehiclePhysicsState(index);
    const initHull = computeVehicleHullExtents(creation, worldUnit, false, false);
    this.phys.hw = initHull.hw;
    this.phys.hl = initHull.hl;
    this.phys.mass = initHull.mass;

    this.flightCurve = null;
    this.flightLength = 1;
    this.flightDist = (index * 19.3) % 60;
    this.bankRoll = 0;

    this.wanderIdx = 0;
    this.wanderPause = (index * 1.3) % 2.5;
    this.wanderStuckSec = 0;
    this.wanderCheckX = this.x;
    this.wanderCheckZ = this.z;
    this.wanderAvoidSide = index % 2 === 0 ? 1 : -1;
    this.wanderDirX = Math.sin(this.yaw);
    this.wanderDirZ = Math.cos(this.yaw);
    this.hopPhase = 0;

    this.orbitAngle = (index * 1.9) % (Math.PI * 2);
    this.interactive = null;
    this.staticRootFrozen = false;

    const aKind = detectAnimalKind(creation.name);
    this.isAnimal = creation.category === "animal" || aKind !== "animal";
    this.animalKind = aKind;
    this.staticName = this.isAnimal
      ? creation.staticName || generateStaticName(creation.id, aKind)
      : creation.name;
    this.nameBadge = null;
    if (this.isAnimal && this.staticName) {
      this.nameBadge = createAnimalNameSprite(this.staticName);
      if (this.nameBadge) {
        this.nameBadge.position.set(0, Math.min(3.4, this.topY + 0.55), 0);
        this.group.add(this.nameBadge);
      }
    }

    // Las Vegas Emoji Sphere eye-tracking & playful spin state
    this.eyeGazeX = 0;
    this.eyeGazeY = 0;
    this.eyeSpinFlourishTimer = 1.35;
    this.lastTrackedCarId = null;
    this.nextAutoSpinAt = 8.5 + (index % 4);

    this.rebuildBehavior(creation, creationsGroup);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.yaw;
    this.group.scale.setScalar(this.spawnScale);
  }

  unfreezeStaticRoot() {
    if (!this.staticRootFrozen) return;
    this.staticRootFrozen = false;
    if (this.group) {
      this.group.matrixAutoUpdate = true;
      for (const ch of this.group.children) {
        if (ch.isMesh) ch.matrixAutoUpdate = true;
      }
    }
  }

  createSecondaryVehicleState(secGroup) {
    secGroup.rotation.order = "YXZ";
    secGroup.userData.creationId = this.id;
    const secPhys = createVehiclePhysicsState(this.index + 31);
    const secHull = computeVehicleHullExtents(
      this.data,
      getWorldVoxelSize(this.data?.scaleClass),
      true,
      true,
    );
    secPhys.hw = secHull.hw;
    secPhys.hl = secHull.hl;
    secPhys.mass = secHull.mass;
    return {
      group: secGroup,
      x: this.data?.x || 0,
      y: 0.092,
      z: this.data?.z || 0,
      yaw: this.data?.yaw || 0,
      speed: 4.35,
      routeDist: 0,
      routeDir: -1,
      initializedDist: false,
      currentLaneOffset: 1.24,
      buildingDetourOffset: 0,
      wheelAngle: 0,
      moveFactor: 1,
      dwellingStop: null,
      dwellTimer: 0,
      lastStoppedId: null,
      phys: secPhys,
    };
  }

  triggerEyeSpinFlourish() {
    // Unused legacy hook retained as a harmless no-op
  }

  setLiveFeedReading(reading, maxAniso = 4) {
    this.feedReading = reading || null;
    if (!reading || !reading.badge) {
      if (this.feedMesh) this.feedMesh.visible = false;
      return;
    }
    if (!this.feedMesh) {
      this.unfreezeStaticRoot();
      this.feedCanvas = document.createElement("canvas");
      this.feedCanvas.width = 512;
      this.feedCanvas.height = 116;
      this.feedTex = new THREE.CanvasTexture(this.feedCanvas);
      this.feedTex.colorSpace = THREE.SRGBColorSpace;
      this.feedTex.anisotropy = Math.min(8, maxAniso);
      const geo = new THREE.PlaneGeometry(4.2, 0.95);
      const mat = new THREE.MeshBasicMaterial({
        map: this.feedTex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.feedMesh = new THREE.Mesh(geo, mat);
      this.feedMesh.position.set(0, this.topY + 1.15, 0);
      this.group.add(this.feedMesh);
    }
    this.feedMesh.visible = true;
    const key = `${reading.kind}:${reading.badge}`;
    if (key !== this.feedBadgeText) {
      this.feedBadgeText = key;
      drawFeedBadgeCanvas(this.feedCanvas, reading);
      this.feedTex.needsUpdate = true;
    }
  }

  rebuildBehavior(creation, creationsGroup = null) {
    this.unfreezeStaticRoot();
    const wasStationary = this.data?.behavior?.type === "landmark";
    this.data = creation;
    this.isCoopChicken =
      String(creation.id || "").startsWith("seed-coop-") ||
      /\b(chicken|hen|rooster)\b/i.test(creation.name || "");
    this.footprintRadius = getCreationFootprintRadius(
      creation.scaleClass,
      creation.blueprint?.stats?.footprintX ?? 14,
      creation.blueprint?.stats?.footprintZ ?? 14,
    );
    if (wasStationary && creation.behavior?.type === "landmark") {
      this.x = creation.x;
      this.z = creation.z;
      this.y = getTerrainHeight(this.x, this.z) + 0.004;
      this.yaw =
        typeof creation.behavior.facingYaw === "number"
          ? creation.behavior.facingYaw
          : creation.yaw || 0;
    }
    const nextSig = computeBlueprintSignature(creation.blueprint);
    let rebuiltGroup = false;
    if (creationsGroup && nextSig && nextSig !== this.blueprintSig) {
      rebuiltGroup = true;
      this.blueprintSig = nextSig;
      this.interactive?.dispose?.();
      this.interactive = null;
      if (this.feedMesh) {
        this.group.remove(this.feedMesh);
      }
      creationsGroup.remove(this.group);
      this.group.userData.dispose?.();
      this.group = buildCreationGroup(creation.blueprint, {
        seed: 17 + this.index * 13,
        useWorldScale: true,
      });
      this.group.rotation.order = "YXZ";
      this.group.userData.creationId = this.id;
      const worldUnit = getWorldVoxelSize(creation.scaleClass);
      this.topY = Math.max(1.8, (creation.blueprint?.stats?.maxY || 14) * worldUnit);
      if (this.feedMesh) {
        this.feedMesh.position.set(0, this.topY + 1.15, 0);
        this.group.add(this.feedMesh);
      }
      this.group.position.set(this.x, this.y, this.z);
      this.group.rotation.y = this.yaw;
      creationsGroup.add(this.group);
    }
    const desiredInteractionKind = creation.blueprint?.interaction?.kind || null;
    if (!this.interactive || rebuiltGroup || this.interactive.kind !== desiredInteractionKind) {
      this.interactive?.dispose?.();
      this.interactive = createInteractiveController(creation, this.group, (msg) => {
        this.onInteractiveEvent?.(this.data, msg);
      });
    }
    if (this.interactive?.extraRadius > 0) {
      this.footprintRadius = Math.max(this.footprintRadius, this.interactive.extraRadius);
    }
    const b = creation.behavior;
    const rebuildVoxUnit = getWorldVoxelSize(creation.scaleClass);
    const nextHull = computeVehicleHullExtents(creation, rebuildVoxUnit, false, this.isDualTransit);
    this.phys.hw = nextHull.hw;
    this.phys.hl = nextHull.hl;
    this.phys.mass = nextHull.mass;
    if (this.secondaryVehicle?.phys) {
      const secHull = computeVehicleHullExtents(creation, rebuildVoxUnit, true, true);
      this.secondaryVehicle.phys.hw = secHull.hw;
      this.secondaryVehicle.phys.hl = secHull.hl;
      this.secondaryVehicle.phys.mass = secHull.mass;
    }

    const hadRoute = Boolean(this.routeCurve);
    const isPingPong = b?.loopMode === "pingpong";
    const minRouteWps = isPingPong ? 2 : 3;
    if (b?.type === "vehicle_route" && Array.isArray(b.waypoints) && b.waypoints.length >= minRouteWps) {
      const nextRouteSig = JSON.stringify({
        loopMode: b.loopMode || "loop",
        waypoints: b.waypoints,
        stops: b.stops || [],
      });

      // Preserve active driving pose, routeDist, and any ongoing turnaround untouched if route geometry did not change!
      if (!hadRoute || nextRouteSig !== this.routeSignature) {
        this.routeSignature = nextRouteSig;
        const vecs = b.waypoints.map(([wx, wz]) => new THREE.Vector3(wx, 0, wz));
        this.routeClosed = !isPingPong;
        this.routeCurve = new THREE.CatmullRomCurve3(vecs, this.routeClosed, "centripetal", 0.5);
        this.routeLength = Math.max(4, this.routeCurve.getLength());

        const samples = 160;
        this.stopArcPositions = (b.stops || []).map((stop) => {
          let bestU = 0;
          let bestD = Infinity;
          for (let i = 0; i <= samples; i++) {
            const u = i / samples;
            const pt = this.routeCurve.getPointAt(u);
            const d = Math.hypot(pt.x - stop.x, pt.z - stop.z);
            if (d < bestD) {
              bestD = d;
              bestU = u;
            }
          }
          return { stop, distOnCurve: bestU * this.routeLength };
        });

        if (hadRoute) {
          // Grounded local re-projection onto updated nearby curve — NEVER teleport (x, z, yaw)!
          let bestU = 0;
          let bestD = Infinity;
          for (let s = 0; s <= 160; s++) {
            const u = s / 160;
            const pt = this.routeCurve.getPointAt(u);
            const d = Math.hypot(pt.x - this.x, pt.z - this.z);
            if (d < bestD) {
              bestD = d;
              bestU = u;
            }
          }
          const targetDist = this.routeClosed
            ? bestU * this.routeLength
            : Math.max(0.8, Math.min(this.routeLength - 0.8, bestU * this.routeLength));
          this.routeDist = targetDist;
          if (!this.routeClosed) {
            const tan = this.routeCurve.getTangentAt(bestU);
            const curFx = Math.sin(this.yaw);
            const curFz = Math.cos(this.yaw);
            this.routeDir = curFx * tan.x + curFz * tan.z >= 0 ? 1 : -1;
          }
          this.y = 0.092;
        } else {
          this.routeDist = this.routeClosed
            ? this.routeDist % this.routeLength
            : Math.max(0.8, Math.min(this.routeLength - 0.8, this.routeDist % this.routeLength));
          if (this.secondaryVehicle && !this.secondaryVehicle.initializedDist) {
            this.secondaryVehicle.routeDist = this.routeClosed
              ? (this.routeDist + this.routeLength * 0.5) % this.routeLength
              : Math.max(0.8, this.routeLength * 0.82);
            this.secondaryVehicle.routeDir = -1;
            this.secondaryVehicle.initializedDist = true;
          }
          this.syncVehiclePoseToRoute();
        }
      }
    } else {
      this.routeCurve = null;
      this.routeSignature = "";
      this.dwellingStop = null;
      this.phys.turnState = null;
      this.phys.pendingTurnAtEnd = null;
    }

    if (b?.type === "fly_circle" && Array.isArray(b.waypoints) && b.waypoints.length >= 3) {
      const defaultAlt = b.altitude || 14.0;
      const vecs = b.waypoints.map((wp) =>
        wp.length >= 3
          ? new THREE.Vector3(wp[0], wp[1], wp[2])
          : new THREE.Vector3(wp[0], defaultAlt, wp[1]),
      );
      this.flightCurve = new THREE.CatmullRomCurve3(vecs, true, "centripetal", 0.5);
      this.flightLength = Math.max(12, this.flightCurve.getLength());
      this.flightDist = this.flightDist % this.flightLength;
    } else {
      this.flightCurve = null;
    }
  }

  sanitizeWanderTarget(rawX, rawZ, selfPad, isGlide, ponds, allEntities) {
    let [tx, tz] = clampPointToIsland(rawX, rawZ, selfPad + 2.4);
    for (let pass = 0; pass < 2; pass++) {
      // Town signboard
      {
        const clearR = 2.95 + selfPad;
        const dx = tx - CITY_SIGN_POS[0];
        const dz = tz - CITY_SIGN_POS[1];
        const d = Math.hypot(dx, dz);
        if (d < clearR) {
          const ang = d > 0.01 ? Math.atan2(dz, dx) : (this.index * 2.399) % (Math.PI * 2);
          tx = CITY_SIGN_POS[0] + Math.cos(ang) * clearR;
          tz = CITY_SIGN_POS[1] + Math.sin(ang) * clearR;
        }
      }
      if (!isGlide) {
        for (const pond of ponds) {
          const pr = (pond.radius || 6.4) + selfPad * 0.6 + 1.05;
          const dx = tx - pond.x;
          const dz = tz - pond.z;
          const d = Math.hypot(dx, dz);
          if (d < pr) {
            const ang = d > 0.01 ? Math.atan2(dz, dx) : (this.index * 2.399) % (Math.PI * 2);
            tx = pond.x + Math.cos(ang) * pr;
            tz = pond.z + Math.sin(ang) * pr;
          }
        }
      }
      for (const other of allEntities) {
        if (other === this) continue;
        if (other.data.category !== "building" && other.data.behavior?.type !== "landmark") continue;
        const br = (other.footprintRadius || 3.4) * 0.76 + selfPad + 0.65;
        const dx = tx - other.x;
        const dz = tz - other.z;
        const d = Math.hypot(dx, dz);
        if (d < br) {
          const ang = d > 0.01 ? Math.atan2(dz, dx) : (this.index * 2.399) % (Math.PI * 2);
          tx = other.x + Math.cos(ang) * br;
          tz = other.z + Math.sin(ang) * br;
        }
      }
      [tx, tz] = clampPointToIsland(tx, tz, selfPad + 2.0);
    }
    return [tx, tz];
  }

  syncVehiclePoseToRoute() {
    if (!this.routeCurve) return;
    const syncUnit = (veh, baseLane) => {
      const u = this.routeClosed
        ? (((veh.routeDist % this.routeLength) + this.routeLength) % this.routeLength) /
          this.routeLength
        : Math.max(0.004, Math.min(0.996, veh.routeDist / this.routeLength));
      const pos = this.routeCurve.getPointAt(u);
      const tan = this.routeCurve.getTangentAt(u);
      const dirSign = this.routeClosed ? 1 : veh.routeDir || 1;
      const yaw = Math.atan2(tan.x * dirSign, tan.z * dirSign);
      const rightX = -Math.cos(yaw);
      const rightZ = Math.sin(yaw);
      veh.currentLaneOffset = baseLane;
      veh.x = pos.x + rightX * baseLane;
      veh.z = pos.z + rightZ * baseLane;
      veh.y = 0.092;
      veh.yaw = yaw;
      if (veh === this) {
        this.smoothVelX = Math.sin(yaw);
        this.smoothVelZ = Math.cos(yaw);
      }
      if (veh.phys) {
        veh.phys.turnState = null;
        veh.phys.pendingTurnAtEnd = null;
        veh.phys.currentSpeed = 0;
        veh.phys.frameStartX = veh.x;
        veh.phys.frameStartZ = veh.z;
        veh.phys.anchorX = veh.x;
        veh.phys.anchorZ = veh.z;
      }
    };
    syncUnit(this, this.isDualTransit ? 0.68 : 1.12);
    if (this.secondaryVehicle) {
      syncUnit(this.secondaryVehicle, 1.24);
    }
  }

  stepVehicleUnitKinematics(veh, isSecondary, dt, t, vehiclePeers, buildingPeers, ponds) {
    if (!this.routeCurve) return;
    this.hasSteppedOnce = true;

    const safeDt = Math.max(0.001, Math.min(0.05, dt || 0.016));
    const phys = veh.phys;
    const prevX = veh.x;
    const prevZ = veh.z;
    phys.frameStartX = prevX;
    phys.frameStartZ = prevZ;

    const unitId = isSecondary ? `${this.id}#sec` : this.id;
    const cruiseLane = isSecondary ? 1.24 : this.isDualTransit ? 0.68 : 1.12;
    const baseSpeed = isSecondary
      ? veh.speed || 4.35
      : this.effectiveSpeed || this.data?.behavior?.speed || 5.5;

    // 1. Active Smooth End-of-Route Turnaround (U-turn or 3-point K-turn — strictly <= 0.65 * baseSpeed!)
    if (phys.turnState) {
      const advice = computeProactiveTrafficControl({
        selfUnitId: unitId,
        x: veh.x,
        z: veh.z,
        yaw: veh.yaw,
        cruiseLane,
        hw: phys.hw,
        hl: phys.hl,
        speed: baseSpeed * 0.5,
        pullingOver: false,
        isSeed: Boolean(this.data?.isSeed),
        phys,
        vehicleEntities: vehiclePeers,
        buildingPeers,
        ponds,
        selfEnt: this,
        citySignPos: CITY_SIGN_POS,
        clampPointToIslandFn: clampPointToIsland,
        dt: safeDt,
      });
      const dtTurn = safeDt * Math.max(0.15, Math.min(1.0, advice.speedScale));
      const tp = stepVehicleTurnaround(phys.turnState, dtTurn);
      let nx = tp.x;
      let nz = tp.z;
      const maxTurnStep = baseSpeed * 0.68 * safeDt;
      const rawStep = Math.hypot(nx - prevX, nz - prevZ);
      if (rawStep > maxTurnStep && rawStep > 1e-6) {
        const s = maxTurnStep / rawStep;
        nx = prevX + (nx - prevX) * s;
        nz = prevZ + (nz - prevZ) * s;
      }
      veh.x = nx;
      veh.z = nz;
      veh.y = 0.092;
      let dTurnYaw = tp.yaw - veh.yaw;
      while (dTurnYaw > Math.PI) dTurnYaw -= Math.PI * 2;
      while (dTurnYaw < -Math.PI) dTurnYaw += Math.PI * 2;
      const maxTurnYawStep = safeDt * 2.45;
      veh.yaw += Math.max(-maxTurnYawStep, Math.min(maxTurnYawStep, dTurnYaw));
      const stepArc = Math.hypot(veh.x - prevX, veh.z - prevZ);
      phys.currentSpeed = stepArc / safeDt;
      veh.wheelAngle += (tp.gear * stepArc) / 0.62;
      veh.moveFactor = tp.speedFactor;
      phys.turnBankRoll = tp.steerRoll;

      if (veh === this) {
        this.smoothVelX = Math.sin(veh.yaw);
        this.smoothVelZ = Math.cos(veh.yaw);
      }

      if (tp.done && Math.abs(dTurnYaw) <= 0.18) {
        veh.routeDir = phys.turnState.nextDir;
        veh.routeDist = phys.turnState.nextRouteDist;
        veh.currentLaneOffset = phys.turnState.nextLaneOffset;
        veh.buildingDetourOffset = 0;
        phys.currentSpeed = Math.min(baseSpeed * 0.35, phys.currentSpeed);
        phys.turnBankRoll = 0;
        phys.turnState = null;
      }
      return;
    }

    phys.turnBankRoll *= Math.exp(-safeDt * 8.0);

    // 2. Scheduled Stop Dwell (stays facing arrival direction; launches turnaround AFTER dwell if at terminus!)
    if (veh.dwellingStop) {
      veh.dwellTimer -= safeDt;
      veh.moveFactor = 0;
      phys.currentSpeed = 0;
      phys.vx = 0;
      phys.vz = 0;
      if (veh === this) this.yieldTimer = 0;
      if (veh.dwellTimer <= 0) {
        veh.lastStoppedId = veh.dwellingStop.id;
        veh.dwellingStop = null;
        if (phys.pendingTurnAtEnd && !this.routeClosed) {
          const whichEnd = phys.pendingTurnAtEnd;
          phys.pendingTurnAtEnd = null;
          phys.turnState = planVehicleTurnaround({
            routeCurve: this.routeCurve,
            routeLength: this.routeLength,
            whichEnd,
            curX: veh.x,
            curZ: veh.z,
            curYaw: veh.yaw,
            curLaneOffset: veh.currentLaneOffset,
            targetReturnLane: cruiseLane,
            hw: phys.hw,
            hl: phys.hl,
            speed: baseSpeed,
            buildingPeers,
            ponds,
            selfEnt: this,
            citySignPos: CITY_SIGN_POS,
            clampPointToIslandFn: clampPointToIsland,
          });
          return;
        }
      } else {
        veh.y = 0.092;
        return;
      }
    }

    // 3. Position-Authoritative Pure-Pursuit Follower (NEVER speeds up above baseSpeed!)
    let targetLane = cruiseLane;
    let speedScale = 1.0;
    let pullingOver = false;

    for (let i = 0; i < this.stopArcPositions.length; i++) {
      const sp = this.stopArcPositions[i];
      let ahead = this.routeClosed
        ? sp.distOnCurve - veh.routeDist
        : (sp.distOnCurve - veh.routeDist) * veh.routeDir;
      if (this.routeClosed) {
        if (ahead < -this.routeLength * 0.5) ahead += this.routeLength;
        if (ahead > this.routeLength * 0.5) ahead -= this.routeLength;
      }

      if (Math.abs(ahead) > 5.0 && veh.lastStoppedId === sp.stop.id) {
        veh.lastStoppedId = null;
      }
      const worldDistToStop = Math.hypot(sp.stop.x - veh.x, sp.stop.z - veh.z);
      if (
        sp.stop.id !== veh.lastStoppedId &&
        ahead >= -0.6 &&
        ahead < 5.2 &&
        worldDistToStop < 7.5
      ) {
        pullingOver = true;
        speedScale = Math.min(speedScale, Math.max(0.22, ahead / 5.2));
        if (ahead <= 0.55 || worldDistToStop <= 1.65) {
          veh.routeDist = sp.distOnCurve;
          veh.dwellingStop = sp.stop;
          veh.dwellTimer = Math.min(2.2, sp.stop.dwellSec || 1.7);
          if (!this.routeClosed) {
            if (veh.routeDir > 0 && sp.distOnCurve >= this.routeLength - 2.8) {
              phys.pendingTurnAtEnd = "end";
            } else if (veh.routeDir < 0 && sp.distOnCurve <= 2.8) {
              phys.pendingTurnAtEnd = "start";
            }
          }
          veh.moveFactor = 0;
          phys.currentSpeed = 0;
          phys.vx = 0;
          phys.vz = 0;
          return;
        }
      }
    }

    if (pullingOver) {
      targetLane = 1.62;
    } else if (this.secondaryVehicle) {
      const sv = this.secondaryVehicle;
      const sameDir = this.routeClosed || sv.routeDir === this.routeDir;
      if (sameDir && Math.hypot(sv.x - this.x, sv.z - this.z) < 13.5) {
        targetLane = isSecondary ? 1.6 : 0.16;
      }
    }

    const advice = computeProactiveTrafficControl({
      selfUnitId: unitId,
      x: veh.x,
      z: veh.z,
      yaw: veh.yaw,
      cruiseLane,
      hw: phys.hw,
      hl: phys.hl,
      speed: baseSpeed,
      pullingOver,
      isSeed: Boolean(this.data?.isSeed),
      phys,
      vehicleEntities: vehiclePeers,
      buildingPeers,
      ponds,
      selfEnt: this,
      citySignPos: CITY_SIGN_POS,
      clampPointToIslandFn: clampPointToIsland,
      dt: safeDt,
    });

    speedScale = Math.max(0, Math.min(1.0, Math.min(speedScale, advice.speedScale)));
    targetLane = Math.max(-2.25, Math.min(2.65, targetLane + advice.extraLaneOffset));

    if (veh === this) {
      this.yieldTimer = advice.yielding
        ? this.yieldTimer + safeDt
        : Math.max(0, this.yieldTimer - safeDt * 2.0);
    }

    // Smoothly accelerate (<= 4.2 m/s²) and brake (<= 9.2 m/s²), strictly capped at baseSpeed!
    const desiredSpeed = baseSpeed * speedScale;
    const prevSpd = Number.isFinite(phys.currentSpeed) ? phys.currentSpeed : 0;
    if (desiredSpeed >= prevSpd) {
      phys.currentSpeed = Math.min(baseSpeed, Math.min(desiredSpeed, prevSpd + 4.2 * safeDt));
    } else {
      phys.currentSpeed = Math.max(0, Math.max(desiredSpeed, prevSpd - 9.2 * safeDt));
    }

    // Calm rate-limited lane change (<= 1.65 m/s lateral shift rate)
    const laneErr = targetLane - veh.currentLaneOffset;
    const maxLaneStep = 1.65 * safeDt;
    veh.currentLaneOffset += Math.max(-maxLaneStep, Math.min(maxLaneStep, laneErr * Math.min(1, safeDt * 4.2)));

    // Pure-pursuit carrot target 2.85m ahead along the route curve
    const endStopMargin = 0.75;
    const carrotLookAhead = 2.85;
    const dirSign = this.routeClosed ? 1 : veh.routeDir || 1;
    let carrotDist = veh.routeDist + dirSign * carrotLookAhead;
    let carrotAtTerminus = false;
    if (this.routeClosed) {
      carrotDist = (((carrotDist % this.routeLength) + this.routeLength) % this.routeLength);
    } else {
      if (dirSign > 0 && carrotDist >= this.routeLength - endStopMargin) {
        carrotDist = this.routeLength - endStopMargin;
        carrotAtTerminus = true;
      } else if (dirSign < 0 && carrotDist <= endStopMargin) {
        carrotDist = endStopMargin;
        carrotAtTerminus = true;
      } else {
        carrotDist = Math.max(endStopMargin, Math.min(this.routeLength - endStopMargin, carrotDist));
      }
    }

    const uCarrot = this.routeClosed
      ? carrotDist / this.routeLength
      : Math.max(0.002, Math.min(0.998, carrotDist / this.routeLength));
    const carrotPt = this.routeCurve.getPointAt(uCarrot);
    const carrotTan = this.routeCurve.getTangentAt(uCarrot);
    const carrotYaw = Math.atan2(carrotTan.x * dirSign, carrotTan.z * dirSign);
    const carrotRx = -Math.cos(carrotYaw);
    const carrotRz = Math.sin(carrotYaw);

    const detourTarget = computeRouteBuildingDetour(
      carrotPt.x,
      carrotPt.z,
      carrotRx,
      carrotRz,
      veh.currentLaneOffset,
      buildingPeers,
      this,
    );
    const detErr = detourTarget - veh.buildingDetourOffset;
    veh.buildingDetourOffset += Math.max(
      -maxLaneStep,
      Math.min(maxLaneStep, detErr * Math.min(1, safeDt * 4.2)),
    );
    const totalLane = Math.max(-3.0, Math.min(3.0, veh.currentLaneOffset + veh.buildingDetourOffset));

    const goalX = carrotPt.x + carrotRx * totalLane;
    const goalZ = carrotPt.z + carrotRz * totalLane;
    const gx = goalX - veh.x;
    const gz = goalZ - veh.z;
    const gDist = Math.hypot(gx, gz);

    // Smooth steering toward carrot goal (NEVER computed from post-collision rebound!)
    const desiredYaw = gDist > 0.22 ? Math.atan2(gx, gz) : carrotYaw;
    let dYaw = desiredYaw - veh.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const speedRatio = baseSpeed > 0.1 ? phys.currentSpeed / baseSpeed : 0;
    const maxYawStep = safeDt * 2.35 * (0.18 + 0.82 * speedRatio);
    veh.yaw += Math.max(-maxYawStep, Math.min(maxYawStep, dYaw * Math.min(1, safeDt * 6.5)));

    // Step world position strictly <= phys.currentSpeed * safeDt <= baseSpeed * safeDt
    const stepLen = gDist > 1e-4 ? Math.min(gDist, phys.currentSpeed * safeDt) : 0;
    if (stepLen > 1e-6 && gDist > 1e-4) {
      const hdgX = Math.sin(veh.yaw);
      const hdgZ = Math.cos(veh.yaw);
      const cUx = gx / gDist;
      const cUz = gz / gDist;
      let moveUx = hdgX * 0.65 + cUx * 0.35;
      let moveUz = hdgZ * 0.65 + cUz * 0.35;
      const mLen = Math.hypot(moveUx, moveUz) || 1;
      moveUx /= mLen;
      moveUz /= mLen;
      veh.x += moveUx * stepLen;
      veh.z += moveUz * stepLen;
    }
    veh.y = 0.092;

    if (veh === this) {
      this.smoothVelX = Math.sin(veh.yaw);
      this.smoothVelZ = Math.cos(veh.yaw);
    }

    veh.wheelAngle += stepLen / 0.62;
    veh.moveFactor = speedRatio;

    // Advance routeDist locally ONLY as (veh.x, veh.z) actually progresses past refPt (zero wind-up / slingshot!)
    const uRef = this.routeClosed
      ? (((veh.routeDist % this.routeLength) + this.routeLength) % this.routeLength) / this.routeLength
      : Math.max(0.002, Math.min(0.998, veh.routeDist / this.routeLength));
    const refPt = this.routeCurve.getPointAt(uRef);
    const refTan = this.routeCurve.getTangentAt(uRef);
    const refFx = refTan.x * dirSign;
    const refFz = refTan.z * dirSign;
    const alongRef = (veh.x - refPt.x) * refFx + (veh.z - refPt.z) * refFz;
    if (alongRef > 0) {
      const ds = Math.min(alongRef, baseSpeed * safeDt * 1.32);
      if (this.routeClosed) {
        veh.routeDist = (((veh.routeDist + ds) % this.routeLength) + this.routeLength) % this.routeLength;
      } else {
        veh.routeDist = Math.max(
          endStopMargin,
          Math.min(this.routeLength - endStopMargin, veh.routeDist + dirSign * ds),
        );
      }
    }

    // Check smooth arrival at open-route terminus
    let reachedTerminus = null;
    if (!this.routeClosed && carrotAtTerminus && gDist <= 0.6) {
      if (dirSign > 0) {
        veh.routeDist = this.routeLength - endStopMargin;
        reachedTerminus = "end";
      } else {
        veh.routeDist = endStopMargin;
        reachedTerminus = "start";
      }
    }

    if (reachedTerminus) {
      const termStop =
        reachedTerminus === "end"
          ? this.stopArcPositions.find((s) => s.distOnCurve >= this.routeLength - 3.0)
          : this.stopArcPositions.find((s) => s.distOnCurve <= 3.0);
      if (termStop && termStop.stop.id !== veh.lastStoppedId) {
        veh.dwellingStop = {
          ...termStop.stop,
          dwellSec: Math.min(2.0, termStop.stop.dwellSec || 1.5),
        };
        veh.dwellTimer = veh.dwellingStop.dwellSec || 1.5;
        veh.moveFactor = 0;
        phys.currentSpeed = 0;
        phys.pendingTurnAtEnd = reachedTerminus;
      } else {
        phys.turnState = planVehicleTurnaround({
          routeCurve: this.routeCurve,
          routeLength: this.routeLength,
          whichEnd: reachedTerminus,
          curX: veh.x,
          curZ: veh.z,
          curYaw: veh.yaw,
          curLaneOffset: totalLane,
          targetReturnLane: cruiseLane,
          hw: phys.hw,
          hl: phys.hl,
          speed: baseSpeed,
          buildingPeers,
          ponds,
          selfEnt: this,
          citySignPos: CITY_SIGN_POS,
          clampPointToIslandFn: clampPointToIsland,
        });
      }
    }
  }

  stepSecondaryVehicle(dt, t, buildingPeers, vehiclePeers, ponds, popEase) {
    const sv = this.secondaryVehicle;
    if (!sv || !this.routeCurve) return;
    this.stepVehicleUnitKinematics(sv, true, dt, t, vehiclePeers, buildingPeers, ponds);
    const secPitch =
      (sv.dwellingStop && !sv.phys?.turnState ? 0 : Math.sin(t * 13 + 1.4) * 0.007 * Math.abs(sv.moveFactor || 0)) +
      (sv.phys?.clashPitch || 0);
    const secRoll = (sv.phys?.turnBankRoll || 0) + (sv.phys?.clashRoll || 0);
    sv.group.position.set(sv.x, sv.y, sv.z);
    sv.group.rotation.set(secPitch, sv.yaw, secRoll);
    sv.group.scale.setScalar(popEase);
    sv.group.userData.animate?.(t, {
      wheelAngle: sv.wheelAngle,
      moveFactor: sv.moveFactor,
    });
  }

  step(dt, t, allEntities = [], ponds = [], camAz = 0.62, viewerPos = null, simCtx = null) {
    const b = this.data.behavior;
    const bType = b?.type;
    const isStationaryLandmark =
      bType !== "vehicle_route" &&
      bType !== "wander" &&
      bType !== "water_float" &&
      bType !== "fly_circle";

    if (isStationaryLandmark && this.staticRootFrozen) {
      const animFn = this.group.userData?.animate;
      const hasFeed = Boolean(this.feedMesh && this.feedMesh.visible);
      if (!this.interactive && !hasFeed && !animFn) {
        return;
      }
      if (this.feedReading?.kind === "wind" && typeof this.feedReading.value === "number") {
        this.moveFactor = Math.max(0.45, Math.min(2.1, this.feedReading.value / 15));
      } else {
        this.moveFactor = 1.0;
      }
      this.interactive?.step?.(dt, t, {
        viewerPos,
        entX: this.x,
        entZ: this.z,
        entYaw: this.yaw,
      });
      if (hasFeed) {
        this.feedMesh.position.y = this.topY + 1.15 + Math.sin(t * 2.1) * 0.05;
        const targetAz = viewerPos
          ? Math.atan2(viewerPos.x - this.x, viewerPos.z - this.z)
          : camAz;
        this.feedMesh.rotation.y = targetAz - this.yaw;
      }
      if (animFn) {
        const dxF = simCtx ? this.x - simCtx.focusX : 0;
        const dzF = simCtx ? this.z - simCtx.focusZ : 0;
        const farAway = simCtx && dxF * dxF + dzF * dzF > 95 * 95;
        if (!farAway || ((simCtx.frameTick + this.index) & 1) === 0) {
          animFn(t, { wheelAngle: 0, moveFactor: this.moveFactor });
        }
      }
      return;
    }

    if (this.spawnScale < 1.0) {
      this.spawnScale = Math.min(1.0, this.spawnScale + dt * 3.2);
    }

    const vehiclePeers = simCtx?.vehicles || allEntities;
    const buildingPeers = simCtx?.buildings || allEntities;
    this.moveFactor = 0;
    let pitchX = 0;
    let rollZ = 0;

    if (bType === "vehicle_route" && this.routeCurve) {
      this.stepVehicleUnitKinematics(this, false, dt, t, vehiclePeers, buildingPeers, ponds);
      const rightX = -Math.cos(this.yaw);
      const rightZ = Math.sin(this.yaw);
      this.doorX = this.x + rightX * 1.9 + Math.sin(this.yaw) * 0.9;
      this.doorZ = this.z + rightZ * 1.9 + Math.cos(this.yaw) * 0.9;
      pitchX =
        (this.dwellingStop && !this.phys?.turnState ? 0 : Math.sin(t * 14) * 0.008 * Math.abs(this.moveFactor || 0)) +
        (this.phys?.clashPitch || 0);
      rollZ = (this.phys?.turnBankRoll || 0) + (this.phys?.clashRoll || 0);
    } else if (b?.type === "wander") {
      const isGlide = b.style === "glide";
      const glideBaseY = b.hoverHeight || 1.9;
      const selfPad = Math.min(3.8, Math.max(0.65, (this.footprintRadius || 1.2) * 0.44));
      const rawTargets =
        b.targets && b.targets.length
          ? b.targets
          : [
              [b.homeX + 8, b.homeZ + 6],
              [b.homeX - 7, b.homeZ + 5],
              [b.homeX + 3, b.homeZ - 8],
            ];
      const baseGroundY = getTerrainHeight(this.x, this.z);
      if (this.wanderPause > 0) {
        this.wanderPause -= dt;
        this.y = baseGroundY + (isGlide ? glideBaseY + Math.sin(t * 2.2 + this.index) * 0.22 : 0);
        this.moveFactor = isGlide ? 0.5 : 0;
        this.wanderStuckSec = 0;
        this.wanderCheckX = this.x;
        this.wanderCheckZ = this.z;
      } else {
        const candRaw = rawTargets[this.wanderIdx % rawTargets.length];
        let [tgtX, tgtZ] = this.isCoopChicken
          ? clampPointToCoopEnclosure(candRaw[0], candRaw[1], 0.95)
          : this.sanitizeWanderTarget(
              candRaw[0],
              candRaw[1],
              selfPad,
              isGlide,
              ponds,
              buildingPeers,
            );
        if (!this.isCoopChicken && !isGlide) {
          // Keep wild forest creatures outside the fenced chicken coop & river channel
          if (
            tgtX > CHICKEN_COOP_FENCE.minX - 1.8 &&
            tgtX < CHICKEN_COOP_FENCE.maxX + 1.8 &&
            tgtZ > CHICKEN_COOP_FENCE.minZ - 1.8 &&
            tgtZ < CHICKEN_COOP_FENCE.maxZ + 1.8
          ) {
            tgtX = CHICKEN_COOP_FENCE.minX - 3.2;
          }
        }
        const dx = tgtX - this.x;
        const dz = tgtZ - this.z;
        const dist = Math.hypot(dx, dz);
        const reachTol = Math.max(0.75, selfPad * 0.42);
        if (dist < reachTol) {
          this.wanderIdx = (this.wanderIdx + 1) % rawTargets.length;
          this.wanderPause = isGlide ? 0.6 : 1.4 + (this.wanderIdx % 2) * 0.8;
          this.wanderStuckSec = 0;
          this.wanderCheckX = this.x;
          this.wanderCheckZ = this.z;
          this.y = baseGroundY + (isGlide ? glideBaseY + Math.sin(t * 2.2 + this.index) * 0.22 : 0);
        } else {
          const prevX = this.x;
          const prevZ = this.z;
          const ux = dx / dist;
          const uz = dz / dist;

          let steerX = ux;
          let steerZ = uz;
          const lookAhead = Math.min(dist, Math.max(5.5, selfPad * 2.2 + 3.6));

          const applyAvoidance = (obsX, obsZ, clearR) => {
            const ox = obsX - this.x;
            const oz = obsZ - this.z;
            const od = Math.hypot(ox, oz);
            if (od < 0.01 || od > lookAhead + clearR) return;
            const fwd = ox * ux + oz * uz;
            const lat = ox * -uz + oz * ux;
            const corridor = clearR + 1.35;
            if (fwd > -clearR * 0.35 && Math.abs(lat) < corridor) {
              if (Math.abs(lat) > 0.7 && od > clearR + 0.4) {
                this.wanderAvoidSide = lat > 0 ? -1 : 1;
              }
              const side = Math.abs(lat) > 0.95 ? (lat > 0 ? -1 : 1) : this.wanderAvoidSide;
              const urgency = Math.max(
                0,
                Math.min(
                  1.75,
                  ((corridor - Math.abs(lat)) / corridor) *
                    (1.3 - Math.max(0, od - clearR) / lookAhead),
                ),
              );
              const outUx = -ox / od;
              const outUz = -oz / od;
              steerX += -uz * side * urgency * 1.6 + outUx * urgency * 0.65;
              steerZ += ux * side * urgency * 1.6 + outUz * urgency * 0.65;
            }
          };

          if (!this.isCoopChicken) {
            applyAvoidance(CITY_SIGN_POS[0], CITY_SIGN_POS[1], 2.95 + selfPad);
            if (!isGlide) {
              applyAvoidance(PLUNGE_POOL.x, PLUNGE_POOL.z, PLUNGE_POOL.radius + selfPad + 1.2);
              for (const pond of ponds) {
                applyAvoidance(pond.x, pond.z, (pond.radius || 6.4) + selfPad * 0.6 + 0.85);
              }
            }
            for (const other of buildingPeers) {
              if (other === this) continue;
              if (other.data.category !== "building" && other.data.behavior?.type !== "landmark") continue;
              applyAvoidance(other.x, other.z, (other.footprintRadius || 3.6) + selfPad + 0.85);
            }
          }

          const steerLen = Math.hypot(steerX, steerZ) || 1;
          steerX /= steerLen;
          steerZ /= steerLen;

          const speed = b.speed || 2.4;
          const stepLen = Math.min(dist, speed * dt);
          this.x += steerX * stepLen;
          this.z += steerZ * stepLen;

          if (this.isCoopChicken) {
            const [cx, cz] = clampPointToCoopEnclosure(this.x, this.z, 0.95);
            this.x = cx;
            this.z = cz;
          } else {
            for (let pass = 0; pass < 2; pass++) {
              {
                const sr = 2.6 + selfPad;
                const sdx = this.x - CITY_SIGN_POS[0];
                const sdz = this.z - CITY_SIGN_POS[1];
                const sd = Math.hypot(sdx, sdz);
                if (sd < sr && sd > 0.01) {
                  this.x = CITY_SIGN_POS[0] + (sdx / sd) * sr;
                  this.z = CITY_SIGN_POS[1] + (sdz / sd) * sr;
                }
              }
              if (!isGlide) {
                // Enforce exclusion out of the protected chicken coop fence for wild forest animals
                const cf = CHICKEN_COOP_FENCE;
                const pad = 1.6;
                if (
                  this.x > cf.minX - pad &&
                  this.x < cf.maxX + pad &&
                  this.z > cf.minZ - pad &&
                  this.z < cf.maxZ + pad
                ) {
                  const dLeft = Math.abs(this.x - (cf.minX - pad));
                  const dRight = Math.abs(cf.maxX + pad - this.x);
                  const dTop = Math.abs(this.z - (cf.minZ - pad));
                  const dBot = Math.abs(cf.maxZ + pad - this.z);
                  const m = Math.min(dLeft, dRight, dTop, dBot);
                  if (m === dLeft) this.x = cf.minX - pad;
                  else if (m === dRight) this.x = cf.maxX + pad;
                  else if (m === dTop) this.z = cf.minZ - pad;
                  else this.z = cf.maxZ + pad;
                }
                const ri = getRiverInfo(this.x, this.z);
                if (ri.dist < ri.halfWidth + 1.4 && !getBridgeDeckAt(this.x, this.z)) {
                  const rx = this.x - ri.closestX;
                  const rz = this.z - ri.closestZ;
                  const rl = Math.hypot(rx, rz) || 1;
                  this.x = ri.closestX + (rx / rl) * (ri.halfWidth + 1.45);
                  this.z = ri.closestZ + (rz / rl) * (ri.halfWidth + 1.45);
                }
              }
              for (const other of buildingPeers) {
                if (other === this) continue;
                if (other.data.category !== "building" && other.data.behavior?.type !== "landmark") continue;
                const br = (other.footprintRadius || 3.6) + selfPad + 0.85;
                const bdx = this.x - other.x;
                const bdz = this.z - other.z;
                const bd = Math.hypot(bdx, bdz);
                if (bd < br && bd > 0.01) {
                  this.x = other.x + (bdx / bd) * br;
                  this.z = other.z + (bdz / bd) * br;
                }
              }
              const [ix, iz] = clampPointToIsland(this.x, this.z, selfPad + 2.0);
              this.x = ix;
              this.z = iz;
            }
          }

          const actualDx = this.x - prevX;
          const actualDz = this.z - prevZ;
          const actualMove = Math.hypot(actualDx, actualDz);
          const fwdProg = actualDx * steerX + actualDz * steerZ;
          const progressRatio =
            stepLen > 1e-4
              ? Math.max(0, Math.min(1, (fwdProg > -0.002 ? actualMove : 0) / stepLen))
              : 0;

          if (progressRatio < 0.32) {
            this.wanderStuckSec += dt;
            if (this.wanderStuckSec >= 0.55) {
              this.wanderStuckSec = 0;
              this.wanderAvoidSide *= -1;
              this.wanderIdx = (this.wanderIdx + 1) % rawTargets.length;
              this.wanderPause = 0.35;
            }
          } else {
            this.wanderStuckSec = Math.max(0, this.wanderStuckSec - dt * 1.5);
          }

          this.wheelAngle += actualMove / 0.45;
          this.moveFactor = isGlide ? 0.85 : Math.max(0.05, progressRatio);

          const dirBlend = Math.min(1, dt * 6.5);
          this.wanderDirX += (steerX - this.wanderDirX) * dirBlend;
          this.wanderDirZ += (steerZ - this.wanderDirZ) * dirBlend;
          const wdLen = Math.hypot(this.wanderDirX, this.wanderDirZ) || 1;
          this.wanderDirX /= wdLen;
          this.wanderDirZ /= wdLen;

          let dyaw = 0;
          if (progressRatio > 0.14 || isGlide) {
            const desiredYaw = Math.atan2(this.wanderDirX, this.wanderDirZ);
            dyaw = desiredYaw - this.yaw;
            while (dyaw > Math.PI) dyaw -= Math.PI * 2;
            while (dyaw < -Math.PI) dyaw += Math.PI * 2;
            const maxTurn = dt * 4.8;
            this.yaw += Math.max(-maxTurn, Math.min(maxTurn, dyaw * Math.min(1, dt * 6.2)));
          }

          const newGroundY = getTerrainHeight(this.x, this.z);
          if (isGlide) {
            this.y = newGroundY + glideBaseY + Math.sin(t * 2.5 + this.index) * 0.26;
            pitchX = 0.06;
            rollZ = Math.max(-0.22, Math.min(0.22, -dyaw * 0.35));
          } else if (b.style === "hop") {
            this.hopPhase = (this.hopPhase + dt * 3.4 * Math.max(0.15, progressRatio)) % 1;
            const u = this.hopPhase;
            this.y = newGroundY + 4 * 0.48 * u * (1 - u) * progressRatio;
            pitchX = (0.5 - u) * 0.22 * progressRatio;
          } else if (b.style === "trot") {
            this.y = newGroundY + Math.abs(Math.sin(t * 9.0)) * 0.1 * progressRatio;
            rollZ = Math.sin(t * 9.0) * 0.04 * progressRatio;
          } else {
            this.y = newGroundY + Math.abs(Math.sin(t * 6.5)) * 0.05 * progressRatio;
          }
        }
      }
    } else if (b?.type === "water_float") {
      this.orbitAngle += ((b.speed || 1.4) / Math.max(2.2, b.radius || 4.0)) * dt;
      const r = b.radius || 4.0;
      const nx = b.pondX + Math.cos(this.orbitAngle) * r;
      const nz = b.pondZ + Math.sin(this.orbitAngle) * r * 0.82;
      const dx = nx - this.x;
      const dz = nz - this.z;
      this.x = nx;
      this.z = nz;
      const ri = getRiverInfo(nx, nz);
      this.y = ri.waterY + 0.05 + Math.sin(t * 2.4 + this.orbitAngle) * 0.04;
      if (Math.hypot(dx, dz) > 0.0005) {
        this.yaw = Math.atan2(dx, dz);
      }
      rollZ = Math.sin(t * 2.1) * 0.05;
      pitchX = Math.cos(t * 1.8) * 0.035;
      this.moveFactor = 0.7;
    } else if (b?.type === "fly_circle") {
      if (this.flightCurve) {
        this.flightDist = (this.flightDist + (b.speed || 6.4) * dt) % this.flightLength;
        const u = (((this.flightDist % this.flightLength) + this.flightLength) % this.flightLength) / this.flightLength;
        const pos = this.flightCurve.getPointAt(u);
        const tan = this.flightCurve.getTangentAt(u);
        const tanAhead = this.flightCurve.getTangentAt((u + 0.022) % 1);

        this.x = pos.x;
        this.z = pos.z;
        const minClearY = getTerrainHeight(this.x, this.z) + 5.5;
        this.y = Math.max(minClearY, pos.y + Math.sin(t * 2.6 + this.index) * 0.36);
        this.yaw = Math.atan2(tan.x, tan.z);

        const yawAhead = Math.atan2(tanAhead.x, tanAhead.z);
        let dTurn = yawAhead - this.yaw;
        while (dTurn > Math.PI) dTurn -= Math.PI * 2;
        while (dTurn < -Math.PI) dTurn += Math.PI * 2;

        const targetBank = Math.max(-0.46, Math.min(0.46, -dTurn * 1.55));
        this.bankRoll += (targetBank - this.bankRoll) * Math.min(1, dt * 5.2);
        rollZ = this.bankRoll;
        pitchX = Math.max(-0.36, Math.min(0.36, -tan.y * 0.78));
        this.moveFactor = 1.0;
      } else {
        this.orbitAngle += ((b.speed || 5.6) / Math.max(10, b.radius || 24)) * dt;
        const r = b.radius || 24;
        const nx = b.centerX + Math.cos(this.orbitAngle) * r;
        const nz = b.centerZ + Math.sin(this.orbitAngle) * r * 0.86;
        const minClearY = getTerrainHeight(nx, nz) + 5.5;
        const ny = Math.max(minClearY, (b.altitude || 14.0) + Math.sin(this.orbitAngle * 2.0 + t * 0.6) * 2.1);
        const dx = nx - this.x;
        const dy = ny - this.y;
        const dz = nz - this.z;
        const hDist = Math.hypot(dx, dz);
        this.x = nx;
        this.z = nz;
        this.y = ny;
        if (hDist > 0.001) {
          this.yaw = Math.atan2(dx, dz);
          pitchX = Math.max(-0.32, Math.min(0.32, -Math.atan2(dy, hDist) * 0.75));
        }
        rollZ = -0.24;
        this.moveFactor = 1.0;
      }
    } else {
      this.y = getTerrainHeight(this.x, this.z) + 0.004;
      if (typeof b?.facingYaw === "number") {
        this.yaw = b.facingYaw;
      } else if (typeof this.data?.yaw === "number") {
        this.yaw = this.data.yaw;
      }
      if (this.feedReading?.kind === "wind" && typeof this.feedReading.value === "number") {
        this.moveFactor = Math.max(0.45, Math.min(2.1, this.feedReading.value / 15));
      } else {
        this.moveFactor = 1.0;
      }
    }

    this.interactive?.step?.(dt, t, {
      viewerPos,
      entX: this.x,
      entZ: this.z,
      entYaw: this.yaw,
    });
    const poseOff = this.interactive?.getPoseOffset?.(t) || null;
    const finalY = this.y + (poseOff?.liftY || 0);
    const finalRollZ = rollZ + (poseOff?.rollZ || 0);

    this.group.position.set(this.x, finalY, this.z);
    this.group.rotation.set(pitchX, this.yaw, finalRollZ);
    const popEase = this.spawnScale < 1 ? 1 - (1 - this.spawnScale) ** 3 : 1;
    this.group.scale.setScalar(popEase);

    if (
      isStationaryLandmark &&
      this.spawnScale >= 1.0 &&
      !this.interactive?.getPoseOffset &&
      !this.staticRootFrozen
    ) {
      this.group.updateMatrixWorld(true);
      this.group.matrixAutoUpdate = false;
      for (const ch of this.group.children) {
        if (ch.isMesh && ch !== this.feedMesh) {
          ch.matrixAutoUpdate = false;
        }
      }
      this.staticRootFrozen = true;
    }

    if (this.secondaryVehicle) {
      this.stepSecondaryVehicle(dt, t, buildingPeers, vehiclePeers, ponds, popEase);
    }

    if (this.nameBadge) {
      const dxB = simCtx ? this.x - simCtx.focusX : 0;
      const dzB = simCtx ? this.z - simCtx.focusZ : 0;
      this.nameBadge.visible = dxB * dxB + dzB * dzB < 26 * 26;
    }

    if (this.feedMesh && this.feedMesh.visible) {
      this.feedMesh.position.y = this.topY + 1.15 + Math.sin(t * 2.1) * 0.05;
      const targetAz = viewerPos
        ? Math.atan2(viewerPos.x - this.x, viewerPos.z - this.z)
        : camAz;
      this.feedMesh.rotation.y = targetAz - this.yaw;
    }

    this.group.userData.animate?.(t, {
      wheelAngle: this.wheelAngle,
      moveFactor: this.moveFactor,
    });
  }

  dispose(creationsGroup = null) {
    this.interactive?.dispose?.();
    this.interactive = null;
    if (this.nameBadge) {
      this.nameBadge.userData?.dispose?.();
      this.nameBadge = null;
    }
    if (this.feedMesh) {
      this.feedMesh.geometry.dispose();
      this.feedMesh.material.dispose();
      this.feedTex?.dispose();
    }
    if (this.secondaryVehicle) {
      if (creationsGroup) {
        creationsGroup.remove(this.secondaryVehicle.group);
      } else {
        this.secondaryVehicle.group.parent?.remove(this.secondaryVehicle.group);
      }
      this.secondaryVehicle.group.userData.dispose?.();
      this.secondaryVehicle = null;
    }
    this.group.userData.dispose?.();
  }
}

/**
 * Ensures vehicles sharing any road corridor (especially Sunnyvale School Bus + Sweet Swirl Ice Cream Van
 * on `path-main-loop`) start maximally spaced in world coordinates and run at clearly distinct speeds
 * so two buses/vans never cruise side-by-side at the same pace.
 */
function deBunchVehicleRoutes(creationEntities) {
  const vehicles = [];
  for (const ent of creationEntities.values()) {
    if (ent.data?.behavior?.type === "vehicle_route" && ent.routeCurve) {
      const samples = [];
      for (let i = 0; i < 32; i++) {
        samples.push(ent.routeCurve.getPointAt(i / 32));
      }
      vehicles.push({ ent, samples });
    }
  }
  if (vehicles.length < 2) return;

  const visited = new Set();
  const corridorFactors = [1.0, 0.86, 0.93];

  for (let i = 0; i < vehicles.length; i++) {
    if (visited.has(i)) continue;
    const cluster = [vehicles[i]];
    visited.add(i);

    for (let j = i + 1; j < vehicles.length; j++) {
      if (visited.has(j)) continue;
      let sharedCount = 0;
      for (const pa of vehicles[i].samples) {
        for (const pb of vehicles[j].samples) {
          if (Math.hypot(pa.x - pb.x, pa.z - pb.z) < 4.8) {
            sharedCount++;
            break;
          }
        }
      }
      if (sharedCount >= 8) {
        cluster.push(vehicles[j]);
        visited.add(j);
      }
    }

    if (cluster.length < 2) continue;
    cluster.sort((a, b) => {
      if (Boolean(a.ent.data.isSeed) !== Boolean(b.ent.data.isSeed)) {
        return a.ent.data.isSeed ? -1 : 1;
      }
      return a.ent.id.localeCompare(b.ent.id);
    });

    const anchor = cluster[0].ent;
    const u0 = anchor.routeClosed
      ? (((anchor.routeDist % anchor.routeLength) + anchor.routeLength) % anchor.routeLength) /
        anchor.routeLength
      : 0.16;
    if (!anchor.deBunchedOnce && !anchor.hasSteppedOnce && !anchor.routeClosed) {
      anchor.routeDist = anchor.routeLength * 0.16;
      anchor.routeDir = 1;
    }
    const anchorPos = anchor.routeCurve.getPointAt(u0);
    const anchorTan = anchor.routeCurve.getTangentAt(u0);

    for (let k = 0; k < cluster.length; k++) {
      const v = cluster[k].ent;
      if (!v.isDualTransit) {
        const authored = v.data?.behavior?.speed || 5.4;
        const factor = corridorFactors[k % corridorFactors.length];
        // NEVER speed up a vehicle above its authored cruise speed!
        v.effectiveSpeed = Math.max(3.6, Math.min(authored, authored * factor));
      }
      const canPlaceInitial = !v.deBunchedOnce && !v.hasSteppedOnce;
      if (k > 0 && canPlaceInitial) {
        if (v.routeClosed) {
          let bestU = 0;
          let bestD = Infinity;
          for (let s = 0; s < 64; s++) {
            const u = s / 64;
            const pt = v.routeCurve.getPointAt(u);
            const d = Math.hypot(pt.x - anchorPos.x, pt.z - anchorPos.z);
            if (d < bestD) {
              bestD = d;
              bestU = u;
            }
          }
          const vTan = v.routeCurve.getTangentAt(bestU);
          const dirSign = anchorTan.x * vTan.x + anchorTan.z * vTan.z >= 0 ? 1 : -1;
          const targetU = (((bestU + dirSign * (k / cluster.length)) % 1) + 1) % 1;
          v.routeDist = targetU * v.routeLength;
        } else {
          const frac = k % 2 === 1 ? 0.84 : 0.48;
          v.routeDist = v.routeLength * frac;
          v.routeDir = k % 2 === 1 ? -1 : 1;
        }
      }
      v.deBunchedOnce = true;
      if (canPlaceInitial) {
        v.syncVehiclePoseToRoute?.();
      }
    }
  }
}

export function createMeadowWorldEngine(canvas, callbacks = {}, options = {}) {
  const ogMode = Boolean(options.ogMode);
  const scene = new THREE.Scene();
  const skyBgColor = new THREE.Color(0xbfe1f7);
  scene.background = skyBgColor;
  scene.fog = new THREE.Fog(0xd9ecff, 115, 360);

  const w0 = Math.max(320, window.innerWidth);
  const h0 = Math.max(240, window.innerHeight);

  const probeCanvas = document.createElement("canvas");
  const probeGl =
    probeCanvas.getContext("webgl2", { powerPreference: "high-performance" }) ||
    probeCanvas.getContext("webgl", { powerPreference: "high-performance" });
  const probeDbg = probeGl?.getExtension?.("WEBGL_debug_renderer_info") || null;
  const probeGpuName =
    probeGl && probeDbg ? String(probeGl.getParameter(probeDbg.UNMASKED_RENDERER_WEBGL) || "") : "";
  const isSoftwareProbe = /swiftshader|llvmpipe|software|basic render/i.test(probeGpuName);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isSoftwareProbe,
    powerPreference: "high-performance",
    preserveDrawingBuffer: ogMode,
  });
  const gl = renderer.getContext();
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : probeGpuName;
  const isSoftwareGpu =
    isSoftwareProbe || /swiftshader|llvmpipe|software|basic render/i.test(gpuName);
  const isTouchDevice =
    !ogMode &&
    (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "") ||
      Boolean(window.matchMedia?.("(pointer: coarse)")?.matches && Math.min(w0, h0) < 1024));
  const isLowTierGpu =
    !ogMode &&
    (isSoftwareGpu ||
      isTouchDevice ||
      /Mali-G[357]|Adreno \(TM\) [2-6]|PowerVR|Intel\(R\) (HD|UHD) Graphics [456]/i.test(gpuName));
  const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 4;

  let activeMaxDpr = isSoftwareGpu ? 1 : isLowTierGpu ? 1.5 : w0 > 2560 && !ogMode ? 1.65 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activeMaxDpr));
  renderer.setSize(w0, h0, false);
  renderer.shadowMap.enabled = !isSoftwareGpu;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const BASE_FRUSTUM = 34;
  const aspect0 = w0 / h0;
  const camera = new THREE.OrthographicCamera(
    -BASE_FRUSTUM * aspect0,
    BASE_FRUSTUM * aspect0,
    BASE_FRUSTUM,
    -BASE_FRUSTUM,
    12,
    980,
  );
  const fpCamera = new THREE.PerspectiveCamera(aspect0 < 0.8 ? 72 : 62, aspect0, 0.14, 820);
  fpCamera.rotation.order = "YXZ";

  const composer = isSoftwareGpu || isLowTierGpu ? null : new EffectComposer(renderer);
  let usePostProcessing = Boolean(composer);
  let renderPass = null;
  let gtaoPass = null;
  let bloomPass = null;
  let smaaPass = null;
  if (composer) {
    renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);
    gtaoPass = new GTAOPass(scene, camera, w0, h0);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.blendIntensity = 0.44;
    gtaoPass.updateGtaoMaterial({
      radius: 0.22,
      distanceExponent: 1.4,
      thickness: 0.65,
      scale: 1.0,
      samples: 9,
      distanceFallOff: 1.0,
      screenSpaceRadius: true,
    });
    composer.addPass(gtaoPass);
    bloomPass = new UnrealBloomPass(new THREE.Vector2(w0, h0), 0.12, 0.25, 1.15);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    smaaPass = new SMAAPass(w0, h0);
    composer.addPass(smaaPass);
  }

  function syncComposerCamera(activeCam) {
    if (!usePostProcessing) return;
    if (renderPass) {
      renderPass.camera = activeCam;
    }
    if (gtaoPass) {
      gtaoPass.camera = activeCam;
      const isPersp = activeCam.isPerspectiveCamera ? 1 : 0;
      if (gtaoPass.gtaoMaterial.defines.PERSPECTIVE_CAMERA !== isPersp) {
        gtaoPass.gtaoMaterial.defines.PERSPECTIVE_CAMERA = isPersp;
        gtaoPass.gtaoMaterial.needsUpdate = true;
      }
      gtaoPass.gtaoMaterial.uniforms.cameraProjectionMatrix.value.copy(activeCam.projectionMatrix);
      gtaoPass.gtaoMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(
        activeCam.projectionMatrixInverse,
      );
      gtaoPass.pdMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(
        activeCam.projectionMatrixInverse,
      );
    }
  }

  // Sunlit Golden-Hour Directional Key Light with Camera-Tracking Texel-Snapped Shadows
  const SUN_OFFSET = new THREE.Vector3(64, 118, 76);
  const SHADOW_HALF = 86;
  const SHADOW_RES = isSoftwareGpu ? 1024 : isLowTierGpu ? 2048 : 4096;
  const sun = new THREE.DirectionalLight(0xfff3db, 2.25);
  sun.position.copy(SUN_OFFSET);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_RES, SHADOW_RES);
  sun.shadow.camera.left = -SHADOW_HALF;
  sun.shadow.camera.right = SHADOW_HALF;
  sun.shadow.camera.top = SHADOW_HALF;
  sun.shadow.camera.bottom = -SHADOW_HALF;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 360;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.028;
  sun.shadow.radius = 2.0;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(0xeef7ff, 0x6ea44c, 1.12);
  scene.add(hemi);

  const rim = new THREE.DirectionalLight(0xffe7c2, 0.35);
  rim.position.set(-85, 70, -90);
  scene.add(rim);

  // Sculpted 3D GeminIsland Plateau + Beaches/Cliffs + Sunlit Surrounding Ocean
  const grassUniforms = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uFocusXZ: { value: new THREE.Vector2(0, 0) },
    uHorizonRange: { value: new THREE.Vector2(145, 295) },
    uZones: { value: Array.from({ length: MAX_SHADER_ZONES }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uZoneCount: { value: 0 },
  };
  const groundGeo = buildIslandTerrainGeometry();
  const groundMesh = new THREE.Mesh(groundGeo, buildEndlessGrassMaterial(grassUniforms));
  groundMesh.receiveShadow = true;
  groundMesh.matrixAutoUpdate = false;
  groundMesh.updateMatrix();
  scene.add(groundMesh);

  const oceanGeo = new THREE.PlaneGeometry(4600, 4600, 1, 1);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMesh = new THREE.Mesh(oceanGeo, buildIslandOceanMaterial(grassUniforms));
  oceanMesh.position.set(0, -0.56, 0);
  oceanMesh.raycast = () => {};
  scene.add(oceanMesh);

  const skyDome = buildDynamicSkyDome(grassUniforms.uTime);
  scene.add(skyDome);

  const weatherFx = createWeatherAndSkyEffects(scene);
  const torchSystem = createForestTorchLightSystem(scene);

  const citySignboard = createContributorSignboard(maxAniso);
  citySignboard.group.position.set(
    CITY_SIGN_POS[0],
    getTerrainHeight(CITY_SIGN_POS[0], CITY_SIGN_POS[1]),
    CITY_SIGN_POS[1],
  );
  citySignboard.group.updateMatrixWorld(true);
  citySignboard.group.matrixAutoUpdate = false;
  scene.add(citySignboard.group);

  const waterfallSystem = createWaterfallAndRiverSystem(scene);
  const fenceSystem = createFencesAndPalisades(scene);

  // Deep surrounding pine forest groves + choppable/plantable trees + forest floor ferns/boulders + coastal rocks
  const perimeterTreesGroup = new THREE.Group();
  const harvestableTreesGroup = new THREE.Group();
  scene.add(perimeterTreesGroup, harvestableTreesGroup);
  const treeProtos = [
    buildMeadowTreeMesh(0),
    buildMeadowTreeMesh(1),
    buildMeadowTreeMesh(2),
    buildMeadowTreeMesh(3),
  ];
  const stumpProto = buildPineStumpMesh();
  const saplingProto = buildPineSaplingMesh();
  const bushProtos = [buildMeadowBushMesh(0), buildMeadowBushMesh(1), buildMeadowBushMesh(2)];
  const rockProtos = [buildCoastalRockMesh(0), buildCoastalRockMesh(1), buildCoastalRockMesh(2)];
  const perimeterScenery = [];
  const forestTrees = [];
  const treesById = new Map();
  let treesBatchDirty = true;

  for (let i = 0; i < 420; i++) {
    const u = (i + 0.5) / 420;
    const r = 21 + Math.sqrt(u) * 124;
    const ang = i * 2.399963 + 0.25;
    const tx = -4 + Math.cos(ang) * r;
    const tz = -2 + Math.sin(ang) * r;
    if (getIslandInlandMargin(tx, tz) < 7.0) continue;

    // Keep sheltered valley settlement center & southern forest houses clear
    const dValley = Math.hypot(tx + 8, tz + 2);
    if (dValley < 24.5) continue;
    if (Math.hypot(tx - SOUTH_VILLAGE_CENTER.x, tz - SOUTH_VILLAGE_CENTER.z) < 19.0) continue;
    if (Math.hypot(tx - RIVER_WELL_POS.x, tz - RIVER_WELL_POS.z) < 5.0) continue;
    if (Math.hypot(tx - WILD_SHELTER_POS.x, tz - WILD_SHELTER_POS.z) < 6.0) continue;
    if (Math.hypot(tx - FISHER_VILLAGE_POS.x, tz - FISHER_VILLAGE_POS.z) < 13.5) continue;
    if (Math.abs(tx - SEA_DOCK.x) < 6.0 && tz > SEA_DOCK.zStart - 6.0 && tz < SEA_DOCK.zEnd + 4.0) continue;

    // Keep Cliff Cave mouth & approach trail completely clear
    if (Math.abs(tx - CAVE_WORLD_POS.x) < 12.0 && tz > -55 && tz < -16) continue;

    // Keep Chicken Coop enclosure clear
    if (
      tx > CHICKEN_COOP_FENCE.minX - 3.5 &&
      tx < CHICKEN_COOP_FENCE.maxX + 3.5 &&
      tz > CHICKEN_COOP_FENCE.minZ - 3.5 &&
      tz < CHICKEN_COOP_FENCE.maxZ + 3.5
    ) {
      continue;
    }

    // Keep village palisade perimeter fences completely clear of trees
    let nearPalisade = false;
    for (const seg of VILLAGE_PALISADE_SEGMENTS) {
      const sdx = seg.x1 - seg.x0;
      const sdz = seg.z1 - seg.z0;
      const sLenSq = sdx * sdx + sdz * sdz || 1;
      const su = Math.max(0, Math.min(1, ((tx - seg.x0) * sdx + (tz - seg.z0) * sdz) / sLenSq));
      if (Math.hypot(tx - (seg.x0 + sdx * su), tz - (seg.z0 + sdz * su)) < 3.5) {
        nearPalisade = true;
        break;
      }
    }
    if (nearPalisade) continue;

    // Keep river channel, diversion stream, plunge pool, waterfall cascade & footbridges clear
    const ri = getRiverInfo(tx, tz);
    if (ri.dist < ri.halfWidth + 4.4) continue;
    if (Math.hypot(tx - WATERFALL_TOP.x, tz - WATERFALL_TOP.z) < 9.5) continue;
    let nearBridge = false;
    for (const br of BRIDGE_CROSSINGS) {
      if (Math.hypot(tx - br.x, tz - br.z) < 11.2) {
        nearBridge = true;
        break;
      }
    }
    if (nearBridge) continue;

    const groundY = getTerrainHeight(tx, tz);
    const [, normalY] = getTerrainNormal(tx, tz);
    // Avoid ultra-steep granite cliff faces and snowy alpine summit rocks
    if (normalY < 0.72 || groundY > 23.0 || groundY < -0.1) continue;

    const scale = 0.88 + ((i * 7) % 5) * 0.13;
    const perchY = groundY + scale * 4.55;
    const isNearValleyRim = dValley >= 22 && dValley <= 54 && groundY < 12.0;
    const perchPoint = isNearValleyRim
      ? {
          x: tx + Math.cos(i) * 0.85,
          y: perchY,
          z: tz + Math.sin(i) * 0.85,
          facingYaw: Math.atan2(-8 - tx, -2 - tz),
        }
      : null;

    if (r <= 104 && groundY < 15.5) {
      const treeId = `tree-${i}`;
      const tr = {
        id: treeId,
        x: tx,
        y: groundY,
        z: tz,
        rotY: (i * 1.7) % (Math.PI * 2),
        scale,
        variant: i % treeProtos.length,
        state: "standing",
        growTimer: 0,
        blocked: false,
        perchPoint,
      };
      forestTrees.push(tr);
      treesById.set(treeId, tr);
    } else {
      perimeterScenery.push({
        mesh: treeProtos[i % treeProtos.length],
        x: tx,
        y: groundY,
        z: tz,
        rotY: (i * 1.7) % (Math.PI * 2),
        scale,
        isTree: true,
        isCoastalRock: false,
        blocked: false,
        perchPoint,
      });
    }

    if (i % 2 === 0) {
      const bx = tx + Math.cos(ang * 7) * 2.5;
      const bz = tz + Math.sin(ang * 5) * 2.5;
      const bri = getRiverInfo(bx, bz);
      const [, bNormY] = getTerrainNormal(bx, bz);
      if (
        getIslandInlandMargin(bx, bz) >= 6.5 &&
        bri.dist >= bri.halfWidth + 2.5 &&
        bNormY >= 0.72
      ) {
        perimeterScenery.push({
          mesh: bushProtos[i % bushProtos.length],
          x: bx,
          y: getTerrainHeight(bx, bz),
          z: bz,
          rotY: (i * 2.3) % (Math.PI * 2),
          scale: 0.9 + (i % 3) * 0.15,
          isTree: false,
          isCoastalRock: false,
          blocked: false,
        });
      }
    }
  }
  for (let k = 0; k < 28; k++) {
    const ang = (k / 28) * Math.PI * 2 + ((k % 3) - 1) * 0.042;
    const shoreMargin = -3.3 + (k % 4) * 0.85;
    const [rx, rz] = clampPointToIsland(Math.cos(ang) * 260, Math.sin(ang) * 260, shoreMargin);
    const ry = getIslandGroundHeight(rx, rz) - 0.12;
    perimeterScenery.push({
      mesh: rockProtos[k % 3],
      x: rx,
      y: ry,
      z: rz,
      rotY: (k * 2.17) % (Math.PI * 2),
      scale: 0.88 + (k % 4) * 0.18,
      isTree: false,
      isCoastalRock: true,
      blocked: false,
    });
  }
  const initialPerimeterMesh = mergeVoxelMeshInstances(perimeterScenery, {
    depthLayer: 0,
    castShadow: true,
    receiveShadow: true,
  });
  if (initialPerimeterMesh) perimeterTreesGroup.add(initialPerimeterMesh);

  let cachedVillagers = [];
  const chickadeeSystem = createChickadeeSystem(scene, {
    perches: [],
    getVillagers: () => cachedVillagers,
    getTerrainHeight,
  });

  // Shared voxel prototypes for the 6 path styles
  const flagstoneProtos = [0, 1, 2].map((variant) => {
    const fv = new Vox(410 + variant * 17);
    const cMain = variant === 0 ? "limestone" : variant === 1 ? "path" : "cream";
    const cEdge = variant === 1 ? "path2" : "concrete";
    fv.box(-2, 0, -2, 2, 1, 2, cMain);
    fv.put(-2, 0, -2, cEdge);
    fv.put(1, 0, 1, cEdge);
    return buildVoxelMesh(fv, { scale: 0.21, castShadow: false, depthLayer: 1 });
  });

  const dirtPebbleProtos = [0, 1, 2].map((variant) => {
    const pv = new Vox(450 + variant * 13);
    pv.box(-1, 0, -1, 1, 1, 1, variant === 0 ? "stone" : variant === 1 ? "path2" : "moss");
    if (variant === 0) pv.put(1, 0, 0, "concrete2");
    return buildVoxelMesh(pv, { scale: 0.16, castShadow: false, depthLayer: 1 });
  });

  const cobbleProtos = [0, 1, 2].map((variant) => {
    const cv = new Vox(490 + variant * 19);
    const cA = variant === 0 ? "limestone" : variant === 1 ? "path" : "cream";
    const cB = variant === 0 ? "concrete" : variant === 1 ? "path2" : "stone";
    cv.box(-2, 0, -2, 0, 1, 0, cA);
    cv.box(1, 0, -1, 3, 1, 1, cB);
    cv.box(-1, 0, 1, 1, 1, 2, cB);
    return buildVoxelMesh(cv, { scale: 0.17, castShadow: false, depthLayer: 2 });
  });

  const boardwalkPlankProtos = [0, 1].map((variant) => {
    const bv = new Vox(530 + variant * 11);
    const plankCol = variant === 0 ? "oak" : "woodLight";
    bv.box(-4, 1, -1, 4, 2, 2, plankCol);
    bv.box(-4, 0, -1, -3, 1, 2, "woodDark");
    bv.box(3, 0, -1, 4, 1, 2, "woodDark");
    return buildVoxelMesh(bv, { scale: 0.19, castShadow: true, depthLayer: 2 });
  });

  const volcanicStepProtos = [0, 1].map((variant) => {
    const vv = new Vox(570 + variant * 17);
    vv.box(-2, 0, -2, 2, 1, 2, "basalt");
    vv.put(variant === 0 ? -2 : 1, 0, 0, "ash");
    vv.put(0, 0, variant === 0 ? 1 : -1, "lava", 1.15);
    return buildVoxelMesh(vv, { scale: 0.2, castShadow: false, depthLayer: 2 });
  });

  const cottageBorderProtos = [0, 1, 2].map((variant) => {
    const gv = new Vox(610 + variant * 15);
    const stoneCol = variant === 0 ? "limestone" : variant === 1 ? "path" : "stone";
    gv.box(-2, 0, -1, 1, 1, 1, stoneCol);
    gv.put(1, 0, 0, variant === 1 ? "cream" : "concrete");
    if (variant === 2) {
      gv.put(-1, 1, 0, "leaf");
      gv.put(0, 1, 0, "#f6d55c");
    }
    return buildVoxelMesh(gv, { scale: 0.16, castShadow: false, depthLayer: 1 });
  });

  const pathsGroup = new THREE.Group();
  const propsGroup = new THREE.Group();
  const creationsGroup = new THREE.Group();
  const villagersGroup = new THREE.Group();
  scene.add(pathsGroup, propsGroup, creationsGroup, villagersGroup);

  let localAppearance = loadSavedAppearance();
  const localAvatarRig = buildCharacterAvatarRig(localAppearance, {
    isLocalPlayer: true,
    castShadow: true,
  });
  localAvatarRig.root.visible = !ogMode;
  scene.add(localAvatarRig.root);
  let waveTimer = 0;

  const remotePlayers = new RemotePlayerManager();
  remotePlayers.group.visible = !ogMode;
  scene.add(remotePlayers.group);

  let interiorSystem = null;
  let activeInteractionTarget = null;
  let lastInteractionPromptKey = "";
  let hasWalkedOnce = false;
  let lastExitCamTarget = null;

  // Unit-radius Highlight Halo (scaled dynamically to match tiny vs colossal creation footprints!)
  const haloGeo = new THREE.RingGeometry(0.92, 1.06, 64);
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xfff7c2,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const selectionHalo = new THREE.Mesh(haloGeo, haloMat);
  selectionHalo.position.y = 0.122;
  selectionHalo.visible = false;
  scene.add(selectionHalo);

  const plotMarker = buildPlotMarkerGroup();
  scene.add(plotMarker.group);

  let spotState = { mode: "hidden", x: 16, z: 10 };
  let previewPlotRadius = 3.3;
  let liveFeedsById = {};

  const creationEntities = new Map();
  const villagerAgents = new Map();
  let currentWorld = null;
  let highlightedId = null;
  let ogSettledFrames = 0;

  const HOME_TX = -2;
  const HOME_TZ = -10;
  const HOME_AZ = 0.42;
  const HOME_EL = 0.56;
  const MIN_EL = 0.135;
  const MAX_EL = 1.24;

  function getHomeZoom() {
    const w = canvas.clientWidth || window.innerWidth || 1280;
    const h = Math.max(1, canvas.clientHeight || window.innerHeight || 800);
    return w / h < 0.78 ? 0.76 : 0.94;
  }

  function getBaseFpFov() {
    const w = canvas.clientWidth || window.innerWidth || 1280;
    const h = Math.max(1, canvas.clientHeight || window.innerHeight || 800);
    return w / h < 0.8 ? 72 : 62;
  }

  function smootherstep01(raw) {
    const u = Math.max(0, Math.min(1, raw));
    return u * u * u * (u * (u * 6 - 15) + 10);
  }

  function wrapPi(rad) {
    let a = rad;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function lowAngleTargetY(el) {
    return el < 0.32 ? (0.32 - el) * 14.0 : 0;
  }

  const prefersReducedMotion = Boolean(
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches,
  );
  const autostartParam =
    typeof location !== "undefined" &&
    new URLSearchParams(location.search).get("autostart") === "1";
  const runIntroOnBoot = !ogMode && !autostartParam && !prefersReducedMotion;
  const initialHomeZoom = getHomeZoom();

  const [initialSpawnX, initialSpawnZ] = clampPointToIsland(-3.5, 4.5, 4.0);
  const initialSpawnYaw = Math.atan2(-(WATERFALL_TOP.x - initialSpawnX), -(WATERFALL_TOP.z - initialSpawnZ));

  const introSweep = {
    active: runIntroOnBoot,
    elapsed: 0,
    holdSec: 0.55,
    panDurSec: 1.9,
    orbitDurSec: 3.7,
    walkDurSec: 2.05,
    fromTx: CITY_SIGN_POS[0],
    fromTy: 2.38,
    fromTz: CITY_SIGN_POS[1],
    fromZoom: 2.95,
    fromAz: HOME_AZ - 0.12,
    fromEl: 0.155,
    firedPan: false,
    firedOrbit: false,
    firedWalk: false,
    usingFpCam: false,
    walkX: initialSpawnX,
    walkZ: initialSpawnZ,
    walkYaw: initialSpawnYaw,
    walkPitch: 0.045,
  };

  const cam = {
    tx: runIntroOnBoot ? introSweep.fromTx : HOME_TX,
    ty: runIntroOnBoot ? introSweep.fromTy : 0,
    tz: runIntroOnBoot ? introSweep.fromTz : HOME_TZ,
    goalTx: HOME_TX,
    goalTy: 0,
    goalTz: HOME_TZ,
    zoom: runIntroOnBoot ? introSweep.fromZoom : initialHomeZoom,
    goalZoom: initialHomeZoom,
    az: runIntroOnBoot ? introSweep.fromAz : HOME_AZ,
    goalAz: HOME_AZ,
    el: runIntroOnBoot ? introSweep.fromEl : HOME_EL,
    goalEl: HOME_EL,
  };

  function cancelIntroSweep(requestedMode = null) {
    if (!introSweep.active) return;
    const wasFpSwoop = introSweep.usingFpCam;
    introSweep.active = false;
    introSweep.usingFpCam = false;
    fpCamera.fov = getBaseFpFov();
    fpCamera.near = 0.14;
    fpCamera.far = 820;
    fpCamera.updateProjectionMatrix();

    if (wasFpSwoop) {
      if (requestedMode === "pan" || requestedMode === "orbit") {
        skyDome.visible = false;
        syncComposerCamera(camera);
        cam.az = cam.goalAz = HOME_AZ;
        cam.el = cam.goalEl = HOME_EL;
        cam.tx = cam.goalTx = HOME_TX;
        cam.ty = cam.goalTy = 0;
        cam.tz = cam.goalTz = HOME_TZ;
        cam.zoom = cam.goalZoom = getHomeZoom();
      } else {
        const [rx, rz] = resolveWalkPosition(introSweep.walkX, introSweep.walkZ);
        fp.x = rx;
        fp.z = rz;
        const gY = getIslandGroundHeight(rx, rz);
        fp.feetY = gY;
        fp.y = gY + FP_EYE_HEIGHT;
        fp.yaw = fp.goalYaw = introSweep.walkYaw;
        fp.pitch = fp.goalPitch = introSweep.walkPitch;
        fp.vx = 0;
        fp.vz = 0;
        fp.jumpY = 0;
        fp.jumpVy = 0;
        fp.settleT = 1;
        fp.active = true;
        hasWalkedOnce = true;
        dragMode = "walk";
        localAvatarRig.setFirstPersonMode(true);
        skyDome.visible = true;
        skyDome.position.set(fp.x, 0, fp.z);
        fpCamera.position.set(fp.x, fp.y, fp.z);
        fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
        fpCamera.updateMatrixWorld();
        syncComposerCamera(fpCamera);
        canvas.style.cursor = idleCursor();
        callbacks.onDragModeChange?.("walk");
      }
      return;
    }

    cam.az = HOME_AZ + wrapPi(cam.az - HOME_AZ);
    cam.goalTx = cam.tx;
    cam.goalTy = lowAngleTargetY(cam.el);
    cam.goalTz = cam.tz;
    cam.goalZoom = cam.zoom;
    cam.goalAz = cam.az;
    cam.goalEl = cam.el;
  }

  const CLAMP_BOUND = 185;
  function clampTarget() {
    cam.goalTx = Math.max(-CLAMP_BOUND, Math.min(CLAMP_BOUND, cam.goalTx));
    cam.goalTz = Math.max(-CLAMP_BOUND, Math.min(CLAMP_BOUND, cam.goalTz));
  }

  function isClientSpotClear(x, z, candidateRadius = previewPlotRadius) {
    const rNew = Math.max(1.3, Number(candidateRadius) || 3.3);
    if (getIslandInlandMargin(x, z) < rNew + 2.2) return false;
    if (getTerrainNormal(x, z)[1] < 0.78) return false;
    if (Math.hypot(x - CITY_SIGN_POS[0], z - CITY_SIGN_POS[1]) < rNew + 2.2) return false;
    const ri = getRiverInfo(x, z);
    if (ri.dist < ri.halfWidth + rNew + 1.2) return false;
    if (isInsideCoopEnclosure(x, z, rNew + 1.5)) return false;
    if (isInsideCaveInterior(x, z)) return false;
    if (!currentWorld) return true;
    for (const c of currentWorld.creations || []) {
      if (c.category === "aircraft" || c.behavior?.type === "fly_circle") continue;
      if (c.category === "watercraft" || c.behavior?.type === "water_float") continue;
      const otherR = getCreationFootprintRadius(
        c.scaleClass,
        c.blueprint?.stats?.footprintX ?? 14,
        c.blueprint?.stats?.footprintZ ?? 14,
      );
      if (Math.hypot(x - c.x, z - c.z) < rNew + otherR + 0.85) return false;
    }
    for (const pr of currentWorld.props || []) {
      if (pr.kind === "pond" && Math.hypot(x - pr.x, z - pr.z) < (pr.radius || 6.5) + rNew + 0.9) {
        return false;
      }
    }
    for (const p of currentWorld.paths || []) {
      if (p.kind !== "road" || !p.points) continue;
      for (let i = 0; i < p.points.length; i++) {
        const a = p.points[i];
        const b = p.points[(i + 1) % p.points.length];
        if (!p.closed && i === p.points.length - 1) break;
        if (distToSeg2D(x, z, a[0], a[1], b[0], b[1]) < rNew + 2.15) return false;
      }
    }
    return true;
  }

  function snapToClearMeadowSpot(rawX, rawZ, candidateRadius = previewPlotRadius) {
    const rNew = Math.max(1.3, Number(candidateRadius) || 3.3);
    const [cx, cz] = clampPointToIsland(rawX, rawZ, rNew + 2.6);
    if (isClientSpotClear(cx, cz, candidateRadius)) {
      return [Number(cx.toFixed(1)), Number(cz.toFixed(1))];
    }
    const baseAng = Math.atan2(cz, cx);
    for (let r = 2.5; r <= 78; r += 2.6) {
      for (let k = 0; k < 20; k++) {
        const ang = baseAng + (k / 20) * Math.PI * 2;
        const tx = cx + Math.cos(ang) * r;
        const tz = cz + Math.sin(ang) * r;
        if (isClientSpotClear(tx, tz, candidateRadius)) {
          return [Number(tx.toFixed(1)), Number(tz.toFixed(1))];
        }
      }
    }
    return [Number(cx.toFixed(1)), Number(cz.toFixed(1))];
  }

  function setPreviewPrompt(promptText) {
    const nextR = estimatePreviewPlotRadius(promptText);
    previewPlotRadius = nextR;
    plotMarker.setPlotRadius(nextR);
    if (spotState.mode === "staked" || spotState.mode === "picking") {
      if (!isClientSpotClear(spotState.x, spotState.z, nextR)) {
        const [sx, sz] = snapToClearMeadowSpot(spotState.x, spotState.z, nextR);
        spotState.x = sx;
        spotState.z = sz;
        plotMarker.group.position.set(sx, getTerrainHeight(sx, sz), sz);
        callbacks.onAutoNudgeSpot?.(sx, sz);
      }
    }
  }

  let sceneListsDirty = true;
  let cachedAllEntities = [];
  let cachedVehicles = [];
  let cachedBuildings = [];
  let cachedInteractiveEntities = [];
  let cachedPonds = [];
  let cachedVillagerObstacles = [{ ent: null, x: CITY_SIGN_POS[0], z: CITY_SIGN_POS[1], r: 2.9 }];

  function markSceneListsDirty() {
    sceneListsDirty = true;
  }

  function rebuildSceneListsIfNeeded() {
    if (!sceneListsDirty) return;
    sceneListsDirty = false;
    cachedAllEntities = Array.from(creationEntities.values());
    cachedVehicles = [];
    cachedBuildings = [];
    cachedInteractiveEntities = [];
    cachedVillagerObstacles = [{ ent: null, x: CITY_SIGN_POS[0], z: CITY_SIGN_POS[1], r: 2.9 }];

    for (const ent of cachedAllEntities) {
      if (ent.interactive?.hitMeshes?.length) {
        cachedInteractiveEntities.push(ent);
      }
      if (ent.data.behavior?.type === "vehicle_route") {
        cachedVehicles.push(ent);
      } else if (ent.data.category === "building" || ent.data.behavior?.type === "landmark") {
        cachedBuildings.push(ent);
        cachedVillagerObstacles.push({
          ent,
          x: ent.x,
          z: ent.z,
          r: (ent.footprintRadius || 3.8) + 0.8,
        });
      }
    }

    cachedPonds = (currentWorld?.props || []).filter((p) => p.kind === "pond");
    cachedVillagers = Array.from(villagerAgents.values());
  }

  const raycaster = new THREE.Raycaster();
  const interactiveRaycaster = new THREE.Raycaster();
  interactiveRaycaster.layers.set(INTERACTIVE_HIT_LAYER);
  let hoveredInteractiveEnt = null;
  let pendingHover = null;
  const groundPlaneMath = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const tmpHit = new THREE.Vector3();

  function clearInteractiveHover() {
    pendingHover = null;
    if (hoveredInteractiveEnt) {
      hoveredInteractiveEnt.interactive?.setHovered?.(null);
      hoveredInteractiveEnt = null;
    }
  }

  function pickInteractiveAt(clientX, clientY) {
    if (fp.active && interiorSystem?.isInside?.()) return null;
    rebuildSceneListsIfNeeded();
    if (cachedInteractiveEntities.length === 0) return null;

    const hitTargets = [];
    for (const ent of cachedInteractiveEntities) {
      if (fp.active) {
        const maxD = 44 + (ent.footprintRadius || 4.0);
        const dx = ent.x - fp.x;
        const dz = ent.z - fp.z;
        if (dx * dx + dz * dz > maxD * maxD) continue;
      }
      for (const m of ent.interactive.hitMeshes) {
        hitTargets.push(m);
      }
    }
    if (hitTargets.length === 0) return null;

    const rect = canvas.getBoundingClientRect();
    const locked = fp.active && document.pointerLockElement === canvas;
    const ndcX = locked ? 0 : ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = locked ? 0 : -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    interactiveRaycaster.setFromCamera({ x: ndcX, y: ndcY }, fp.active ? fpCamera : camera);
    interactiveRaycaster.far = fp.active ? 42 : 620;
    const hits = interactiveRaycaster.intersectObjects(hitTargets, false);
    if (!hits.length) return null;
    const top = hits[0].object;
    const cid = top.userData?.creationId;
    const ent = cid ? creationEntities.get(cid) : null;
    if (!ent || !ent.interactive) return null;
    return {
      ent,
      action: top.userData?.interactiveAction || null,
      point: hits[0].point,
    };
  }

  const FP_EYE_HEIGHT = 1.65;
  const FP_MIN_PITCH = -1.32;
  const FP_MAX_PITCH = 1.18;
  const FP_MAX_RADIUS = 148;
  const initialSpawnFeetY = getIslandGroundHeight(initialSpawnX, initialSpawnZ);
  const fp = {
    active: false,
    x: initialSpawnX,
    y: initialSpawnFeetY + FP_EYE_HEIGHT,
    z: initialSpawnZ,
    localX: 0,
    localY: 0,
    localZ: 3.85,
    feetY: initialSpawnFeetY,
    horizSpeed: 0,
    sprinting: false,
    yaw: initialSpawnYaw,
    goalYaw: initialSpawnYaw,
    pitch: -0.02,
    goalPitch: -0.02,
    vx: 0,
    vz: 0,
    jumpY: 0,
    jumpVy: 0,
    bobPhase: 0,
    settleT: 1,
    isSwimming: false,
    wasInWater: false,
    swimSplashAcc: 0,
    buffs: {
      swiftSec: 0,
      swimSec: 0,
      luckSec: 0,
      warmthSec: 0,
    },
  };

  function screenToGround(clientX, clientY) {
    if (fp.active && interiorSystem?.isInside?.()) return null;
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    raycaster.setFromCamera({ x: ndcX, y: ndcY }, fp.active ? fpCamera : camera);
    if (fp.active && raycaster.ray.direction.y >= -0.015) {
      return null;
    }
    const terrainHits = raycaster.intersectObject(groundMesh, false);
    if (terrainHits.length > 0) {
      return [terrainHits[0].point.x, terrainHits[0].point.z];
    }
    if (raycaster.ray.intersectPlane(groundPlaneMath, tmpHit)) {
      return [tmpHit.x, tmpHit.z];
    }
    return null;
  }

  function getCitySignHoverItem() {
    const n =
      typeof currentWorld?.contributionCount === "number"
        ? currentWorld.contributionCount
        : (currentWorld?.creations || []).filter((c) => !c.isSeed && !c.isCompanion).length;
    const total = currentWorld?.creations?.length ?? 0;
    return {
      id: "__city_sign__",
      x: CITY_SIGN_POS[0],
      z: CITY_SIGN_POS[1],
      data: {
        id: "__city_sign__",
        name: "GeminIsland Sign",
        description: `Timber town signboard displaying ${n} ${n === 1 ? "contribution" : "contributions"} (${total} total builds on the island).`,
        behavior: {
          statusLine: `${n} ${n === 1 ? "contribution" : "contributions"} · ${total} creations`,
        },
      },
    };
  }

  function pickCreationAt(clientX, clientY) {
    if (fp.active && interiorSystem?.isInside?.()) return null;
    rebuildSceneListsIfNeeded();
    if (fp.active) {
      const rect = canvas.getBoundingClientRect();
      const locked = document.pointerLockElement === canvas;
      const ndcX = locked ? 0 : ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ndcY = locked ? 0 : -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera({ x: ndcX, y: ndcY }, fpCamera);

      const candidates = [];
      const sdx = CITY_SIGN_POS[0] - fp.x;
      const sdz = CITY_SIGN_POS[1] - fp.z;
      if (sdx * sdx + sdz * sdz <= 78 * 78) {
        candidates.push(citySignboard.group);
      }
      const camFwdX = -Math.sin(fp.yaw);
      const camFwdZ = -Math.cos(fp.yaw);
      for (const ent of cachedAllEntities) {
        const r = (ent.footprintRadius || 3.8) + 3.5;
        const maxD = 75 + r;
        const dx = ent.x - fp.x;
        const dz = ent.z - fp.z;
        const d2 = dx * dx + dz * dz;
        if (d2 <= maxD * maxD && (d2 <= r * r || dx * camFwdX + dz * camFwdZ > -r)) {
          candidates.push(ent.group);
        }
        if (ent.secondaryVehicle) {
          const sv = ent.secondaryVehicle;
          const svDx = sv.x - fp.x;
          const svDz = sv.z - fp.z;
          const svD2 = svDx * svDx + svDz * svDz;
          if (svD2 <= 80 * 80 && (svD2 <= 25 || svDx * camFwdX + svDz * camFwdZ > -5)) {
            candidates.push(sv.group);
          }
        }
      }
      if (candidates.length === 0) return null;

      const prevFar = raycaster.far;
      raycaster.far = 75;
      const hits = raycaster.intersectObjects(candidates, true);
      raycaster.far = prevFar;
      for (const hit of hits) {
        let cur = hit.object;
        while (cur) {
          const cid = cur.userData?.creationId;
          if (cid === "__city_sign__") return getCitySignHoverItem();
          if (cid && creationEntities.has(cid)) return creationEntities.get(cid);
          cur = cur.parent;
        }
      }
      return null;
    }

    const g = screenToGround(clientX, clientY);
    if (!g) return null;

    if (Math.hypot(g[0] - CITY_SIGN_POS[0], g[1] - CITY_SIGN_POS[1]) < 3.4) {
      return getCitySignHoverItem();
    }

    let best = null;
    let bestScore = Infinity;
    for (const ent of cachedAllEntities) {
      const hitRadius = Math.max(4.4, (ent.footprintRadius || 3.5) + 1.2);
      const d = Math.hypot(ent.x - g[0], ent.z - g[1]);
      if (d < hitRadius && d < bestScore) {
        bestScore = d;
        best = ent;
      }
    }
    return best;
  }

  function updateBiomeShaderUniforms(zones) {
    const list = Array.isArray(zones) ? zones.slice(0, MAX_SHADER_ZONES) : [];
    let count = 0;
    for (let i = 0; i < MAX_SHADER_ZONES; i++) {
      const vec = grassUniforms.uZones.value[i];
      const zItem = list[i];
      if (zItem && BIOME_IDS[zItem.biome]) {
        vec.set(
          Number(zItem.x) || 0,
          Number(zItem.z) || 0,
          Math.max(4.0, Number(zItem.radius) || 9.0),
          BIOME_IDS[zItem.biome],
        );
        count++;
      } else {
        vec.set(0, 0, 0, 0);
      }
    }
    grassUniforms.uZoneCount.value = count;
  }

  function disposeStaticBatchGroup(grp) {
    while (grp.children.length) {
      const ch = grp.children.pop();
      ch.traverse((o) => {
        if (o.userData?.sharedProto) return;
        if (o.isInstancedMesh) o.dispose();
        if (o.geometry && !o.userData?.sharedGeo) {
          o.geometry.dispose();
        }
      });
    }
  }

  let lastClearanceSig = "";
  let lastPerimeterVisMask = "1".repeat(perimeterScenery.length);

  function updatePerimeterTreeClearance(world) {
    const creations = world?.creations || [];
    const paths = world?.paths || [];
    let sig = `${creations.length}:${paths.length}`;
    for (let i = 0; i < creations.length; i++) {
      const c = creations[i];
      sig += `|${c.id}:${Math.round((c.x || 0) * 10)}:${Math.round((c.z || 0) * 10)}:${c.scaleClass || ""}`;
    }
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      const pts = p.points || [];
      const p0 = pts[0];
      const pN = pts[pts.length - 1];
      sig += `;${p.id}:${p.kind}:${pts.length}:${p0 ? `${p0[0]},${p0[1]}` : ""}:${pN ? `${pN[0]},${pN[1]}` : ""}`;
    }
    if (sig === lastClearanceSig) return;
    lastClearanceSig = sig;

    const sampledPaths = paths
      .filter((p) => Array.isArray(p.points) && p.points.length >= 2)
      .map((p) => {
        const vecs = p.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
        const curve = new THREE.CatmullRomCurve3(vecs, Boolean(p.closed), "centripetal", 0.5);
        const len = Math.max(3, curve.getLength());
        return {
          clearance: p.kind === "road" ? 3.8 : p.kind === "cottage_road" ? 2.75 : 2.35,
          pts: curve.getSpacedPoints(Math.min(120, Math.max(12, Math.round(len * 0.6)))),
        };
      });

    let visMask = "";
    const visibleEntries = [];
    for (const item of perimeterScenery) {
      let blocked = false;
      for (const c of creations) {
        if (c.category === "aircraft" || c.behavior?.type === "fly_circle") continue;
        const fr = getCreationFootprintRadius(
          c.scaleClass,
          c.blueprint?.stats?.footprintX ?? 14,
          c.blueprint?.stats?.footprintZ ?? 14,
        );
        if (Math.hypot(item.x - c.x, item.z - c.z) < fr + 3.0) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        for (const sp of sampledPaths) {
          for (let i = 0; i + 1 < sp.pts.length; i++) {
            const a = sp.pts[i];
            const b = sp.pts[i + 1];
            if (distToSeg2D(item.x, item.z, a.x, a.z, b.x, b.z) < sp.clearance) {
              blocked = true;
              break;
            }
          }
          if (blocked) break;
        }
      }
      item.blocked = blocked;
      visMask += blocked ? "0" : "1";
      if (!blocked) visibleEntries.push(item);
    }

    if (visMask !== lastPerimeterVisMask) {
      lastPerimeterVisMask = visMask;
      disposeStaticBatchGroup(perimeterTreesGroup);
      const merged = mergeVoxelMeshInstances(visibleEntries, {
        depthLayer: 0,
        castShadow: true,
        receiveShadow: true,
      });
      if (merged) perimeterTreesGroup.add(merged);
    }

    for (const tr of forestTrees) {
      let blocked = false;
      for (const c of creations) {
        if (c.category === "aircraft" || c.behavior?.type === "fly_circle") continue;
        const fr = getCreationFootprintRadius(
          c.scaleClass,
          c.blueprint?.stats?.footprintX ?? 14,
          c.blueprint?.stats?.footprintZ ?? 14,
        );
        if (Math.hypot(tr.x - c.x, tr.z - c.z) < fr + 3.0) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        for (const sp of sampledPaths) {
          for (let i = 0; i + 1 < sp.pts.length; i++) {
            const a = sp.pts[i];
            const b = sp.pts[i + 1];
            if (distToSeg2D(tr.x, tr.z, a.x, a.z, b.x, b.z) < sp.clearance) {
              blocked = true;
              break;
            }
          }
          if (blocked) break;
        }
      }
      if (tr.blocked !== blocked) {
        tr.blocked = blocked;
        treesBatchDirty = true;
      }
    }
  }

  const sharedDashGeo = new THREE.BoxGeometry(0.2, 0.026, 1.3);
  const sharedDashMat = new THREE.MeshBasicMaterial({
    color: "#f6eed8",
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -4,
  });
  const tmpDashMatrix = new THREE.Matrix4();
  const tmpDashPos = new THREE.Vector3();
  const tmpDashQuat = new THREE.Quaternion();
  const tmpDashScale = new THREE.Vector3(1, 1, 1);
  const dashAxisY = new THREE.Vector3(0, 1, 0);
  let lastPathsPropsSig = "";

  function rebuildPathsAndProps(world) {
    const allPaths = world.paths || [];
    const allProps = world.props || [];
    let sig = `${allPaths.length}:${allProps.length}`;
    for (let i = 0; i < allPaths.length; i++) {
      const p = allPaths[i];
      sig += `|${p.id}:${p.kind}:${p.closed ? 1 : 0}:`;
      const pts = p.points || [];
      for (let j = 0; j < pts.length; j++) {
        sig += `${pts[j][0]},${pts[j][1]};`;
      }
    }
    for (let i = 0; i < allProps.length; i++) {
      const pr = allProps[i];
      sig += `|${pr.id || pr.kind}:${pr.x}:${pr.z}:${pr.yaw || 0}:${pr.radius || 0}:${pr.variant || 0}`;
    }
    if (sig === lastPathsPropsSig) return;
    lastPathsPropsSig = sig;

    disposeStaticBatchGroup(pathsGroup);
    disposeStaticBatchGroup(propsGroup);

    const ribbonBuckets = new Map();
    const pushRibbon = (polyOffset, slice) => {
      let arr = ribbonBuckets.get(polyOffset);
      if (!arr) {
        arr = [];
        ribbonBuckets.set(polyOffset, arr);
      }
      arr.push(slice);
    };
    const dashTransforms = [];
    const pathVoxLayer1NoShadow = [];
    const pathVoxLayer2NoShadow = [];
    const pathVoxLayer2PlankShadow = [];

    const roadSamples = allPaths
      .filter((rp) => rp.kind === "road" && rp.points && rp.points.length >= 2)
      .map((rp, rIdx) => {
        const rVecs = rp.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
        const rCurve = new THREE.CatmullRomCurve3(rVecs, Boolean(rp.closed), "centripetal", 0.5);
        const rLen = Math.max(4, rCurve.getLength());
        return {
          id: rp.id,
          rank: rp.id === "path-main-loop" ? 0 : rp.closed ? 1 : 2 + rIdx,
          pts: rCurve.getSpacedPoints(Math.min(180, Math.max(28, Math.round(rLen * 1.5)))),
        };
      });

    const snapRoadTJunctionEnd = (endVec, selfId) => {
      let bestCp = null;
      let bestDist = Infinity;
      for (const rc of roadSamples) {
        if (rc.id === selfId) continue;
        for (let i = 0; i < rc.pts.length - 1; i++) {
          const a = rc.pts[i];
          const b = rc.pts[i + 1];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const l2 = dx * dx + dz * dz;
          const t =
            l2 > 1e-6
              ? Math.max(0, Math.min(1, ((endVec.x - a.x) * dx + (endVec.z - a.z) * dz) / l2))
              : 0;
          const cx = a.x + dx * t;
          const cz = a.z + dz * t;
          const d = Math.hypot(endVec.x - cx, endVec.z - cz);
          if (d < bestDist) {
            bestDist = d;
            bestCp = { x: cx, z: cz };
          }
        }
      }
      if (!bestCp || bestDist > 3.35) return null;
      return new THREE.Vector3(bestCp.x, 0, bestCp.z);
    };

    const nearOtherRoadCenter = (px, pz, selfId) => {
      for (const rc of roadSamples) {
        if (rc.id === selfId) continue;
        for (let i = 0; i < rc.pts.length; i++) {
          if (Math.hypot(px - rc.pts[i].x, pz - rc.pts[i].z) < 2.85) return true;
        }
      }
      return false;
    };

    for (let pIdx = 0; pIdx < allPaths.length; pIdx++) {
      const p = allPaths[pIdx];
      if (!p.points || p.points.length < 2) continue;
      const vecs = p.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
      let tJunctionStart = false;
      let tJunctionEnd = false;
      if (p.kind === "road" && !p.closed) {
        const extStart = snapRoadTJunctionEnd(vecs[0], p.id);
        if (extStart) {
          vecs[0] = extStart;
          tJunctionStart = true;
        }
        const extEnd = snapRoadTJunctionEnd(vecs[vecs.length - 1], p.id);
        if (extEnd) {
          vecs[vecs.length - 1] = extEnd;
          tJunctionEnd = true;
        }
      }
      const curve = new THREE.CatmullRomCurve3(vecs, Boolean(p.closed), "centripetal", 0.5);
      const len = Math.max(2.5, curve.getLength());
      const samples = Math.min(200, Math.max(28, Math.round(len * 1.45)));

      const sampleTrailGroundY = (px, pz) =>
        getBridgeDeckAt(px, pz) ? getTerrainHeight(px, pz) - 0.25 : getTerrainHeight(px, pz);

      if (p.kind === "road") {
        const isPrimaryRoad = p.id === "path-main-loop" || Boolean(p.closed);
        const asphaltY = isPrimaryRoad ? 0.091 : Math.max(0.084, 0.089 - Math.min(5, pIdx) * 0.001);
        const asphaltPoly = isPrimaryRoad ? -2.3 : -2.0;
        pushRibbon(-1, buildRibbonSliceData(curve, samples, 2.52, 0.052, "#dfd7c5", true, sampleTrailGroundY));
        pushRibbon(asphaltPoly, buildRibbonSliceData(curve, samples, 2.1, asphaltY, "#4b505c", true, sampleTrailGroundY));

        const dashCount = Math.floor(len / 3.4);
        for (let i = 0; i < dashCount; i++) {
          const u = (i + 0.5) / dashCount;
          const distFromStart = u * len;
          const distFromEnd = (1 - u) * len;
          if ((tJunctionStart && distFromStart < 2.8) || (tJunctionEnd && distFromEnd < 2.8)) {
            continue;
          }
          const pt = curve.getPointAt(u);
          if (!isPrimaryRoad && nearOtherRoadCenter(pt.x, pt.z, p.id)) continue;
          const tan = curve.getTangentAt(u);
          dashTransforms.push(pt.x, getTerrainHeight(pt.x, pt.z) + 0.106, pt.z, Math.atan2(tan.x, tan.z));
        }
      } else if (p.kind === "cottage_road") {
        const zBias = Math.min(28, pIdx) * 0.00022;
        pushRibbon(-1, buildRibbonSliceData(curve, samples, 1.24, 0.032 - zBias, "#c5b089", true, sampleTrailGroundY));
        pushRibbon(-2, buildRibbonSliceData(curve, samples, 0.90, 0.048 - zBias, "#e6d8b9", true, sampleTrailGroundY));
        pushRibbon(-2.5, buildRibbonSliceData(curve, samples, 0.24, 0.056 - zBias, "#bda67b", true, sampleTrailGroundY));

        const borderCount = Math.max(2, Math.floor(len / 2.2));
        for (let i = 1; i < borderCount; i++) {
          const u = i / borderCount;
          const pt = curve.getPointAt(u);
          const tan = curve.getTangentAt(u);
          const side = i % 2 === 0 ? 1 : -1;
          const nx = -tan.z * side;
          const nz = tan.x * side;
          const px = pt.x + nx * 1.14;
          const pz = pt.z + nz * 1.14;
          if (getBridgeDeckAt(px, pz) || getRiverInfo(px, pz).inRiver) continue;
          pathVoxLayer1NoShadow.push({
            mesh: cottageBorderProtos[i % cottageBorderProtos.length],
            x: px,
            y: getTerrainHeight(px, pz) - 0.11,
            z: pz,
            rotY: Math.atan2(tan.x, tan.z) + (((i * 3) % 5) - 2) * 0.12,
          });
        }
      } else if (p.kind === "dirt_trail") {
        const zBias = Math.min(28, pIdx) * 0.00022;
        pushRibbon(-1, buildRibbonSliceData(curve, samples, 0.98, 0.03 - zBias, "#bfa074", true, sampleTrailGroundY));
        pushRibbon(-2, buildRibbonSliceData(curve, samples, 0.68, 0.045 - zBias, "#9b7248", true, sampleTrailGroundY));

        const pebbleCount = Math.max(2, Math.floor(len / 2.8));
        for (let i = 1; i < pebbleCount; i++) {
          const u = i / pebbleCount;
          const pt = curve.getPointAt(u);
          const tan = curve.getTangentAt(u);
          const side = i % 2 === 0 ? 1 : -1;
          const nx = -tan.z * side;
          const nz = tan.x * side;
          const px = pt.x + nx * 0.88;
          const pz = pt.z + nz * 0.88;
          if (getBridgeDeckAt(px, pz) || getRiverInfo(px, pz).inRiver) continue;
          pathVoxLayer1NoShadow.push({
            mesh: dirtPebbleProtos[i % dirtPebbleProtos.length],
            x: px,
            y: getTerrainHeight(px, pz) - 0.115,
            z: pz,
            rotY: (i * 1.9) % (Math.PI * 2),
          });
        }
      } else if (p.kind === "cobblestone") {
        const zBias = Math.min(28, pIdx) * 0.00022;
        pushRibbon(-1, buildRibbonSliceData(curve, samples, 0.88, 0.036 - zBias, "#c4baa6", true, sampleTrailGroundY));
        const cobbleCount = Math.max(3, Math.floor(len / 0.95));
        for (let i = 0; i <= cobbleCount; i++) {
          const u = i / cobbleCount;
          const pt = curve.getPointAt(u);
          const tan = curve.getTangentAt(u);
          const side = ((i % 3) - 1) * 0.16;
          const nx = -tan.z * side;
          const nz = tan.x * side;
          const px = pt.x + nx;
          const pz = pt.z + nz;
          if (getBridgeDeckAt(px, pz) || getRiverInfo(px, pz).inRiver) continue;
          pathVoxLayer2NoShadow.push({
            mesh: cobbleProtos[i % cobbleProtos.length],
            x: px,
            y: getTerrainHeight(px, pz) - 0.115,
            z: pz,
            rotY: Math.atan2(tan.x, tan.z) + (((i * 5) % 7) - 3) * 0.14,
          });
        }
      } else if (p.kind === "boardwalk") {
        const zBias = Math.min(28, pIdx) * 0.00022;
        pushRibbon(-1, buildRibbonSliceData(curve, samples, 0.62, 0.032 - zBias, "#6b4b30", true, getTerrainHeight));
        const plankCount = Math.max(4, Math.floor(len / 0.78));
        for (let i = 0; i <= plankCount; i++) {
          const u = i / plankCount;
          const pt = curve.getPointAt(u);
          const tan = curve.getTangentAt(u);
          pathVoxLayer2PlankShadow.push({
            mesh: boardwalkPlankProtos[i % boardwalkPlankProtos.length],
            x: pt.x,
            y: getTerrainHeight(pt.x, pt.z) - 0.145,
            z: pt.z,
            rotY: Math.atan2(tan.x, tan.z),
          });
        }
      } else if (p.kind === "volcanic_trail") {
        const zBias = Math.min(28, pIdx) * 0.00022;
        pushRibbon(-1, buildRibbonSliceData(curve, samples, 0.92, 0.038 - zBias, "#2b2d36", true, getTerrainHeight));
        const stepCount = Math.max(3, Math.floor(len / 1.35));
        for (let i = 0; i <= stepCount; i++) {
          const u = i / stepCount;
          const pt = curve.getPointAt(u);
          const tan = curve.getTangentAt(u);
          pathVoxLayer2NoShadow.push({
            mesh: volcanicStepProtos[i % volcanicStepProtos.length],
            x: pt.x,
            y: getTerrainHeight(pt.x, pt.z) - 0.135,
            z: pt.z,
            rotY: Math.atan2(tan.x, tan.z) + (((i % 3) - 1) * 0.15),
          });
        }
      } else {
        const stoneCount = Math.max(2, Math.floor(len / 1.22));
        for (let i = 0; i <= stoneCount; i++) {
          const u = stoneCount === 0 ? 0.5 : i / stoneCount;
          const pt = curve.getPointAt(u);
          const tan = curve.getTangentAt(u);
          const sway = (i % 2 === 0 ? 1 : -1) * 0.1;
          const nx = -tan.z * sway;
          const nz = tan.x * sway;
          const px = pt.x + nx;
          const pz = pt.z + nz;
          if (getBridgeDeckAt(px, pz) || getRiverInfo(px, pz).inRiver) continue;
          pathVoxLayer1NoShadow.push({
            mesh: flagstoneProtos[i % flagstoneProtos.length],
            x: px,
            y: getTerrainHeight(px, pz) - 0.155,
            z: pz,
            rotY: Math.atan2(tan.x, tan.z) + (((i % 3) - 1) * 0.08),
            scaleX: 1.0 + (i % 2) * 0.1,
            scaleY: 1,
            scaleZ: 0.92 + ((i + 1) % 2) * 0.1,
          });
        }
      }
    }

    for (const [polyOffset, slices] of ribbonBuckets.entries()) {
      const mergedRibbon = buildMergedRibbonMesh(slices, polyOffset, true);
      if (mergedRibbon) pathsGroup.add(mergedRibbon);
    }

    const totalDashes = dashTransforms.length >> 2;
    if (totalDashes > 0) {
      const dashInstanced = new THREE.InstancedMesh(sharedDashGeo, sharedDashMat, totalDashes);
      for (let i = 0; i < totalDashes; i++) {
        const b4 = i * 4;
        tmpDashPos.set(dashTransforms[b4], dashTransforms[b4 + 1], dashTransforms[b4 + 2]);
        tmpDashQuat.setFromAxisAngle(dashAxisY, dashTransforms[b4 + 3]);
        tmpDashMatrix.compose(tmpDashPos, tmpDashQuat, tmpDashScale);
        dashInstanced.setMatrixAt(i, tmpDashMatrix);
      }
      dashInstanced.instanceMatrix.needsUpdate = true;
      dashInstanced.frustumCulled = false;
      dashInstanced.matrixAutoUpdate = false;
      dashInstanced.updateMatrix();
      dashInstanced.userData.sharedGeo = true;
      dashInstanced.userData.sharedMaterial = true;
      pathsGroup.add(dashInstanced);
    }

    const mergedPathL1 = mergeVoxelMeshInstances(pathVoxLayer1NoShadow, {
      depthLayer: 1,
      castShadow: false,
      receiveShadow: true,
    });
    if (mergedPathL1) pathsGroup.add(mergedPathL1);

    const mergedPathL2 = mergeVoxelMeshInstances(pathVoxLayer2NoShadow, {
      depthLayer: 2,
      castShadow: false,
      receiveShadow: true,
    });
    if (mergedPathL2) pathsGroup.add(mergedPathL2);

    const mergedPlanks = mergeVoxelMeshInstances(pathVoxLayer2PlankShadow, {
      depthLayer: 2,
      castShadow: true,
      receiveShadow: true,
    });
    if (mergedPlanks) pathsGroup.add(mergedPlanks);

    buildBatchedWorldProps(allProps, propsGroup);
    torchSystem.syncFromProps(allProps);
  }

  function frameActiveWorldForOg() {
    if (!currentWorld) return;
    const creations = currentWorld.creations || [];
    const userLandmarks = creations.filter((c) => !c.isSeed && c.behavior?.type === "landmark");
    const aspect = Math.max(0.5, window.innerWidth / Math.max(1, window.innerHeight));
    const blend = aspect < 0.75 ? 0.16 : aspect < 1.15 ? 0.26 : 0.38;
    let cx = 0;
    let cz = -3;
    if (userLandmarks.length > 0) {
      const latest = userLandmarks[userLandmarks.length - 1];
      cx = Math.max(-18, Math.min(18, latest.x * blend));
      cz = Math.max(-18, Math.min(18, latest.z * blend - 2));
    }
    const zoom = aspect < 0.75 ? 0.64 : aspect < 1.15 ? 0.82 : 0.94;
    introSweep.active = false;
    cam.tx = cam.goalTx = cx;
    cam.ty = cam.goalTy = 0;
    cam.tz = cam.goalTz = cz;
    cam.zoom = cam.goalZoom = zoom;
    cam.az = cam.goalAz = 0.64;
    cam.el = cam.goalEl = 0.64;
    highlightedId = null;
    for (const ent of creationEntities.values()) {
      ent.spawnScale = 1.0;
    }
  }

  function applyLiveFeeds(feedsMap) {
    liveFeedsById = feedsMap || {};
    for (const [id, ent] of creationEntities.entries()) {
      ent.setLiveFeedReading(liveFeedsById[id] || null, maxAniso);
    }
  }

  let worldSnapshotGen = 0;
  let isStreamingCreations = false;
  const pendingCreationSpecs = new Map();

  function instantiateCreationSpec(spec) {
    const { c, idx } = spec;
    if (creationEntities.has(c.id)) return creationEntities.get(c.id);
    const ent = new CreationSimEntity(
      c,
      idx,
      callbacks.onInteractiveEvent || null,
      creationsGroup,
    );
    if (ogMode) ent.spawnScale = 1.0;
    ent.setLiveFeedReading(liveFeedsById[c.id] || null, maxAniso);
    creationEntities.set(c.id, ent);
    creationsGroup.add(ent.group);
    markSceneListsDirty();
    return ent;
  }

  function ensureCreationBuilt(id) {
    if (!id || creationEntities.has(id)) return creationEntities.get(id) || null;
    const spec = pendingCreationSpecs.get(id);
    if (!spec) return null;
    pendingCreationSpecs.delete(id);
    const ent = instantiateCreationSpec(spec);
    if (ent.data.behavior?.type === "vehicle_route") {
      deBunchVehicleRoutes(creationEntities);
    }
    return ent;
  }

  const yieldToNextFrame = () =>
    typeof requestAnimationFrame === "function" &&
    typeof document !== "undefined" &&
    document.visibilityState === "visible"
      ? new Promise((resolve) => requestAnimationFrame(() => resolve()))
      : new Promise((resolve) => setTimeout(resolve, 0));

  async function streamRemainingCreations(gen) {
    isStreamingCreations = true;
    while (gen === worldSnapshotGen && pendingCreationSpecs.size > 0) {
      await yieldToNextFrame();
      if (gen !== worldSnapshotGen || pendingCreationSpecs.size === 0) break;
      const sliceStart = performance.now();
      let builtVehicle = false;
      for (const [id, spec] of pendingCreationSpecs) {
        pendingCreationSpecs.delete(id);
        const ent = instantiateCreationSpec(spec);
        if (ent.data.behavior?.type === "vehicle_route") builtVehicle = true;
        if (performance.now() - sliceStart >= 6.5) break;
      }
      if (builtVehicle) {
        deBunchVehicleRoutes(creationEntities);
      }
    }
    if (gen === worldSnapshotGen) {
      isStreamingCreations = false;
      deBunchVehicleRoutes(creationEntities);
      markSceneListsDirty();
      if (!ogMode && !hasWalkedOnce && !fp.active && !introSweep.firedWalk) {
        const [rx, rz] = resolveWalkPosition(fp.x, fp.z);
        fp.x = rx;
        fp.z = rz;
        fp.feetY = getTerrainWalkSurface(rx, rz);
        fp.y = fp.feetY + FP_EYE_HEIGHT;
        introSweep.walkX = rx;
        introSweep.walkZ = rz;
        const nextYaw = Math.atan2(-(WATERFALL_TOP.x - rx), -(WATERFALL_TOP.z - rz));
        introSweep.walkYaw = nextYaw;
        fp.yaw = fp.goalYaw = nextYaw;
      }
    }
  }

  function applyWorldSnapshot(world) {
    const myGen = ++worldSnapshotGen;
    pendingCreationSpecs.clear();
    isStreamingCreations = false;

    currentWorld = world;
    const contribCount =
      typeof world.contributionCount === "number"
        ? world.contributionCount
        : (world.creations || []).filter((c) => !c.isSeed && !c.isCompanion).length;
    citySignboard.setTargetCount(contribCount, ogMode || prefersReducedMotion);
    updateBiomeShaderUniforms(world.terrainZones || []);
    updatePerimeterTreeClearance(world);
    rebuildPathsAndProps(world);

    const seenIds = new Set();
    const newSpecs = [];
    world.creations.forEach((c, idx) => {
      seenIds.add(c.id);
      const existing = creationEntities.get(c.id);
      if (existing) {
        existing.onInteractiveEvent = callbacks.onInteractiveEvent || null;
        existing.rebuildBehavior(c, creationsGroup);
        existing.setLiveFeedReading(liveFeedsById[c.id] || null, maxAniso);
      } else {
        newSpecs.push({ c, idx });
      }
    });
    for (const [id, ent] of creationEntities.entries()) {
      if (!seenIds.has(id) && !String(id).startsWith("wild-baby-")) {
        creationsGroup.remove(ent.group);
        ent.dispose(creationsGroup);
        creationEntities.delete(id);
      }
    }

    if (ogMode || newSpecs.length <= 8) {
      for (const spec of newSpecs) {
        instantiateCreationSpec(spec);
      }
    } else {
      const refX = fp.active ? fp.x : cam.tx;
      const refZ = fp.active ? fp.z : cam.tz;
      newSpecs.sort((a, b) => {
        const pa = a.c.id === world.myCreationId || a.c.id === highlightedId ? 0 : 1;
        const pb = b.c.id === world.myCreationId || b.c.id === highlightedId ? 0 : 1;
        if (pa !== pb) return pa - pb;
        const va = a.c.behavior?.type === "vehicle_route" ? 0 : 1;
        const vb = b.c.behavior?.type === "vehicle_route" ? 0 : 1;
        if (va !== vb) return va - vb;
        const da = (a.c.x - refX) ** 2 + (a.c.z - refZ) ** 2;
        const db = (b.c.x - refX) ** 2 + (b.c.z - refZ) ** 2;
        return da - db;
      });

      const syncStart = performance.now();
      let cursor = 0;
      while (cursor < newSpecs.length) {
        const spec = newSpecs[cursor];
        const mustBuildNow =
          cursor < 4 ||
          spec.c.id === world.myCreationId ||
          spec.c.id === highlightedId ||
          spec.c.behavior?.type === "vehicle_route";
        if (!mustBuildNow && performance.now() - syncStart >= 6.5) {
          break;
        }
        instantiateCreationSpec(spec);
        cursor++;
      }

      if (cursor < newSpecs.length) {
        for (let i = cursor; i < newSpecs.length; i++) {
          pendingCreationSpecs.set(newSpecs[i].c.id, newSpecs[i]);
        }
        void streamRemainingCreations(myGen);
      }
    }

    deBunchVehicleRoutes(creationEntities);

    const seenVillagers = new Set();
    world.villagers.forEach((v, idx) => {
      seenVillagers.add(v.id);
      if (deadVillagerIds.has(v.id)) return;
      const existing = villagerAgents.get(v.id);
      if (existing) {
        existing.updateFromServer(v);
      } else {
        const agent = new VillagerAgent(v, idx);
        villagerAgents.set(v.id, agent);
        villagersGroup.add(agent.group);
      }
    });
    for (const [id, ag] of villagerAgents.entries()) {
      if (!seenVillagers.has(id) && !String(id).startsWith("tribe-child-")) {
        villagersGroup.remove(ag.group);
        ag.dispose();
        villagerAgents.delete(id);
      }
    }
    markSceneListsDirty();

    if (interiorSystem?.isInside?.()) {
      const curRoomId = interiorSystem.getCurrentRoomId();
      if (curRoomId && !seenIds.has(curRoomId)) {
        exitCurrentBuilding();
      }
    }
    if (interiorSystem?.isRiding?.()) {
      const rState = interiorSystem.getRidingState();
      const baseRideId = rState?.rideId ? String(rState.rideId).replace(/#(?:sec|tram)$/, "") : "";
      if (baseRideId && !seenIds.has(baseRideId)) {
        hopOffCurrentVehicle();
      }
    }
    if (!ogMode && !hasWalkedOnce && !fp.active) {
      const [rx, rz] = resolveWalkPosition(fp.x, fp.z);
      fp.x = rx;
      fp.z = rz;
      fp.feetY = getTerrainWalkSurface(rx, rz);
      fp.y = fp.feetY + FP_EYE_HEIGHT;
      introSweep.walkX = rx;
      introSweep.walkZ = rz;
      const nextYaw = Math.atan2(-(WATERFALL_TOP.x - rx), -(WATERFALL_TOP.z - rz));
      introSweep.walkYaw = nextYaw;
      fp.yaw = fp.goalYaw = nextYaw;
    }

    if (ogMode) {
      frameActiveWorldForOg();
      ogSettledFrames = 0;
    } else if (world.myCreationId && !highlightedId) {
      highlightedId = world.myCreationId;
    }
  }

  function setSpotPickerState(next) {
    const mode = next?.mode || "hidden";
    if (mode !== "hidden") {
      cancelIntroSweep("pan");
    }
    let nx = typeof next?.x === "number" ? next.x : spotState.x;
    let nz = typeof next?.z === "number" ? next.z : spotState.z;
    if (mode === "picking" && typeof next?.x !== "number") {
      const def = snapToClearMeadowSpot(cam.goalTx + 14, cam.goalTz + 8, previewPlotRadius);
      nx = def[0];
      nz = def[1];
    }
    spotState = { mode, x: nx, z: nz };

    const markerGroundY = getTerrainHeight(nx, nz);
    if (mode === "hidden") {
      plotMarker.group.visible = false;
      plotMarker.scaffoldGroup.visible = false;
      canvas.style.cursor = "grab";
    } else if (mode === "picking") {
      plotMarker.group.visible = true;
      plotMarker.scaffoldGroup.visible = false;
      plotMarker.ringMat.color.setHex(0xffffff);
      plotMarker.group.position.set(nx, markerGroundY, nz);
      canvas.style.cursor = "crosshair";
    } else if (mode === "staked") {
      plotMarker.group.visible = true;
      plotMarker.scaffoldGroup.visible = false;
      plotMarker.ringMat.color.setHex(0xffe57f);
      plotMarker.group.position.set(nx, markerGroundY, nz);
      canvas.style.cursor = "grab";
    } else if (mode === "building") {
      plotMarker.group.visible = true;
      plotMarker.scaffoldGroup.visible = true;
      plotMarker.ringMat.color.setHex(0xffe57f);
      plotMarker.group.position.set(nx, markerGroundY, nz);
      canvas.style.cursor = "grab";
    }
  }

  let dragMode = "pan";
  const pressedKeys = new Set();
  const fpJoystick = { right: 0, fwd: 0 };
  let fpTouchLook = null;
  let suppressPointerUnlockExit = false;
  let lastUnlockedFpMouse = null;

  function requestWalkPointerLock() {
    if (!fp.active || ogMode) return;
    if (typeof navigator !== "undefined" && navigator.webdriver) return;
    if (typeof document !== "undefined" && document.querySelector("dialog[open]")) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches) return;
    if (document.pointerLockElement === canvas) return;
    try {
      const maybePromise = canvas.requestPointerLock?.({ unadjustedMovement: true });
      if (maybePromise && typeof maybePromise.catch === "function") {
        maybePromise.catch(() => {
          try {
            const fallback = canvas.requestPointerLock?.();
            if (fallback && typeof fallback.catch === "function") {
              fallback.catch(() => {});
            }
          } catch {
            // Unclicked free-mouse look handles non-gesture entry seamlessly
          }
        });
      }
    } catch {
      try {
        const fallback = canvas.requestPointerLock?.();
        if (fallback && typeof fallback.catch === "function") {
          fallback.catch(() => {});
        }
      } catch {
        // Ignore unsupported environments
      }
    }
  }

  function releaseWalkPointerLock() {
    if (document.pointerLockElement === canvas) {
      suppressPointerUnlockExit = true;
      try {
        document.exitPointerLock();
      } catch {
        suppressPointerUnlockExit = false;
      }
      setTimeout(() => {
        suppressPointerUnlockExit = false;
      }, 120);
    }
  }

  function setJoystickInput(right, fwd) {
    const rx = Number.isFinite(right) ? right : 0;
    const fy = Number.isFinite(fwd) ? fwd : 0;
    const mag = Math.hypot(rx, fy);
    if (mag > 1) {
      fpJoystick.right = rx / mag;
      fpJoystick.fwd = fy / mag;
    } else {
      fpJoystick.right = rx;
      fpJoystick.fwd = fy;
    }
  }

  function idleCursor() {
    if (fp.active) return "crosshair";
    if (spotState.mode === "picking" || spotState.mode === "staked") return "crosshair";
    return "grab";
  }

  function isWalkableCaveEntity(ent) {
    if (!ent?.data) return false;
    if (ent.id === "seed-cliff-cave") return true;
    const name = ent.data.name || "";
    return /\b(cliff.*cave|bear.*cave|cavern)\b/i.test(name);
  }

  function resolveCaveCollision(ent, px, pz) {
    const yaw = ent.yaw || 0;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const dx = px - ent.x;
    const dz = pz - ent.z;
    const lx = dx * cosY - dz * sinY;
    const lz = dx * sinY + dz * cosY;

    // Outside broad cave shell
    if (Math.abs(lx) > 6.8 || Math.abs(lz) > 6.8) return [px, pz];
    // Inside hollow arched cavern tunnel (south entrance open up to z = +6.8)
    if (Math.abs(lx) <= 2.55 && lz >= -4.2 && lz <= 6.8) return [px, pz];

    // Push player onto nearest open passage or exterior rim
    let outLx = lx;
    let outLz = lz;
    if (lz >= -4.2 && Math.abs(lx) <= 4.4) {
      outLx = (lx >= 0 ? 1 : -1) * 2.55;
    } else if (lz < -4.2 && Math.abs(lx) <= 2.55) {
      outLz = -4.2;
    } else {
      const penX = 6.8 - Math.abs(lx);
      const penZ = 6.8 - Math.abs(lz);
      if (penX < penZ) outLx = (lx >= 0 ? 1 : -1) * 6.8;
      else outLz = (lz >= 0 ? 1 : -1) * 6.8;
    }
    return [ent.x + outLx * cosY + outLz * sinY, ent.z - outLx * sinY + outLz * cosY];
  }

  function getWalkSurfaceHeight(px, pz) {
    return getTerrainWalkSurface(px, pz);
  }

  function isWalkPointClear(x, z, extraMargin = 0) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (getIslandInlandMargin(x, z) < -24.0 + extraMargin) return false;
    if (Math.hypot(x - CITY_SIGN_POS[0], z - CITY_SIGN_POS[1]) < 1.85 + extraMargin) return false;
    const onDeck = Boolean(getBridgeDeckAt(x, z) || getDockDeckAt(x, z));
    if (!isInsideCaveInterior(x, z) && !onDeck && getTerrainNormal(x, z)[1] < 0.62) return false;
    for (const pr of currentWorld?.props || []) {
      if (pr.kind === "pond") {
        if (Math.hypot(x - pr.x, z - pr.z) < (pr.radius || 6.6) + 0.25 + extraMargin) return false;
      } else if (
        pr.kind === "bench" ||
        pr.kind === "log_bench" ||
        pr.kind === "lamp_post" ||
        pr.kind === "torch_post" ||
        pr.kind === "chopping_stump"
      ) {
        if (Math.hypot(x - pr.x, z - pr.z) < 0.48 + extraMargin) return false;
      }
    }
    for (const ent of creationEntities.values()) {
      if (ent.interactive?.allowWalkOver) continue;
      if (isWalkableCaveEntity(ent)) {
        const [cx, cz] = resolveCaveCollision(ent, x, z);
        if (Math.hypot(cx - x, cz - z) > 0.02) return false;
        continue;
      }
      if (ent.data.category === "building" || ent.data.behavior?.type === "landmark") {
        const box = getBuildingTightBox(ent, 0.8);
        const pushed = pushPointOutOfVehicleOBB(
          x,
          z,
          0.34 + extraMargin,
          ent.x,
          ent.z,
          ent.yaw || 0,
          box.halfX,
          box.halfZ,
        );
        if (pushed) return false;
      }
    }
    return true;
  }

  function resolveWalkPosition(rawX, rawZ) {
    let x = Number.isFinite(rawX) ? rawX : Number.isFinite(fp.x) ? fp.x : initialSpawnX;
    let z = Number.isFinite(rawZ) ? rawZ : Number.isFinite(fp.z) ? fp.z : initialSpawnZ;

    const pushOut = (ox, oz, minR) => {
      const dx = x - ox;
      const dz = z - oz;
      const d = Math.hypot(dx, dz);
      if (d < minR) {
        if (d > 1e-4) {
          x = ox + (dx / d) * minR;
          z = oz + (dz / d) * minR;
        } else {
          x = ox + minR;
        }
      }
    };

    const collideSegment = (ax, az, bx, bz, minClear) => {
      if (!Number.isFinite(ax) || !Number.isFinite(az) || !Number.isFinite(bx) || !Number.isFinite(bz)) return;
      const vx = bx - ax;
      const vz = bz - az;
      const l2 = vx * vx + vz * vz;
      const t = l2 > 1e-5 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2)) : 0;
      const cx = ax + t * vx;
      const cz = az + t * vz;
      const dx = x - cx;
      const dz = z - cz;
      const d = Math.hypot(dx, dz);
      if (d < minClear) {
        if (d > 1e-4) {
          x = cx + (dx / d) * minClear;
          z = cz + (dz / d) * minClear;
        } else {
          const nx = -(vz / Math.sqrt(l2 || 1));
          const nz = vx / Math.sqrt(l2 || 1);
          x = cx + nx * minClear;
          z = cz + nz * minClear;
        }
      }
    };

    for (let pass = 0; pass < 2; pass++) {
      pushOut(CITY_SIGN_POS[0], CITY_SIGN_POS[1], 1.85);
      for (const pr of currentWorld?.props || []) {
        if (pr.kind === "pond") {
          pushOut(pr.x, pr.z, (pr.radius || 6.6) + 0.25);
        } else if (
          pr.kind === "bench" ||
          pr.kind === "log_bench" ||
          pr.kind === "lamp_post" ||
          pr.kind === "torch_post" ||
          pr.kind === "chopping_stump"
        ) {
          pushOut(pr.x, pr.z, 0.48);
        }
      }
      for (const ent of creationEntities.values()) {
        if (ent.interactive?.allowWalkOver) continue;
        if (isWalkableCaveEntity(ent)) {
          [x, z] = resolveCaveCollision(ent, x, z);
        } else if (ent.data.category === "building" || ent.data.behavior?.type === "landmark") {
          const box = getBuildingTightBox(ent, 0.8);
          const pushedBld = pushPointOutOfVehicleOBB(
            x,
            z,
            0.34,
            ent.x,
            ent.z,
            ent.yaw || 0,
            box.halfX,
            box.halfZ,
          );
          if (pushedBld) {
            x = pushedBld[0];
            z = pushedBld[1];
          }
        }
      }

      // Chicken coop enclosure fence walls (leaving north gate open at gateX)
      const f = CHICKEN_COOP_FENCE;
      const inNorthGate = Math.abs(x - f.gateX) < f.gateHalfW - 0.35;
      if (!inNorthGate) {
        collideSegment(f.minX, f.minZ, f.gateX - f.gateHalfW, f.minZ, 0.55);
        collideSegment(f.gateX + f.gateHalfW, f.minZ, f.maxX, f.minZ, 0.55);
      }
      collideSegment(f.minX, f.maxZ, f.maxX, f.maxZ, 0.55);
      collideSegment(f.minX, f.minZ, f.minX, f.maxZ, 0.55);
      collideSegment(f.maxX, f.minZ, f.maxX, f.maxZ, 0.55);

      // Village timber palisade walls (note: terrain.js exports x0,z0,x1,z1)
      for (const seg of VILLAGE_PALISADE_SEGMENTS) {
        collideSegment(seg.x0 ?? seg.ax ?? 0, seg.z0 ?? seg.az ?? 0, seg.x1 ?? seg.bx ?? 0, seg.z1 ?? seg.bz ?? 0, 0.65);
      }

      // Gently block climbing sheer alpine cliffs outside the walkable Cliff Cave mouth
      if (!isInsideCaveInterior(x, z) && !getBridgeDeckAt(x, z) && !getDockDeckAt(x, z) && getTerrainNormal(x, z)[1] < 0.52) {
        const vx = -8 - x;
        const vz = -2 - z;
        const vl = Math.hypot(vx, vz) || 1;
        x += (vx / vl) * 0.75;
        z += (vz / vl) * 0.75;
      }

      for (const sc of perimeterScenery) {
        if ((sc.isTree || sc.isCoastalRock) && !sc.blocked) {
          pushOut(sc.x, sc.z, sc.isCoastalRock ? 0.85 : 0.52);
        }
      }
      for (const tr of forestTrees) {
        if (!tr.blocked && tr.state !== "sapling") {
          pushOut(tr.x, tr.z, tr.state === "standing" ? 0.52 : 0.42);
        }
      }
      [x, z] = clampPointToIsland(x, z, -24.0);
    }
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return [initialSpawnX, initialSpawnZ];
    }
    return [x, z];
  }

  {
    const [bootX, bootZ] = resolveWalkPosition(fp.x, fp.z);
    fp.x = bootX;
    fp.z = bootZ;
    fp.walkSurfaceY = getWalkSurfaceHeight(bootX, bootZ);
    fp.feetY = fp.walkSurfaceY;
    fp.y = fp.feetY + FP_EYE_HEIGHT;
    introSweep.walkX = bootX;
    introSweep.walkZ = bootZ;
    const bootYaw = Math.atan2(-(WATERFALL_TOP.x - bootX), -(WATERFALL_TOP.z - bootZ));
    introSweep.walkYaw = bootYaw;
    fp.yaw = fp.goalYaw = bootYaw;
  }

  interiorSystem = createInteriorAndTransitSystem({
    scene,
    getCreationEntities: () => creationEntities,
    getWorld: () => currentWorld,
    resolveExteriorWalkPosition: resolveWalkPosition,
  });

  function setLocalAppearance(nextAppearance) {
    localAppearance = sanitizeAppearance(nextAppearance);
    localAvatarRig.setAppearance(localAppearance);
    return { ...localAppearance };
  }

  function getLocalAppearance() {
    return { ...localAppearance };
  }

  function triggerLocalWave() {
    waveTimer = 1.85;
    callbacks.onLocalEmote?.("wave");
    return true;
  }

  function getLocalMultiplayerPose() {
    const room = interiorSystem.getCurrentRoomId();
    const rideState = interiorSystem.getRidingState();
    const seatPose = interiorSystem.isSitting() ? interiorSystem.getSeatPose() : null;
    const mode = fp.active ? "walk" : "aerial";

    if (room) {
      const lx = seatPose ? seatPose.x : fp.localX;
      const ly = seatPose ? seatPose.y : fp.localY;
      const lz = seatPose ? seatPose.z : fp.localZ;
      const anim = seatPose
        ? "sit"
        : fp.jumpY > 0.03
          ? "jump"
          : fp.horizSpeed > 5.8
            ? "run"
            : fp.horizSpeed > 0.35
              ? "walk"
              : waveTimer > 0
                ? "wave"
                : "idle";
      return {
        mode: "walk",
        x: lx,
        y: ly,
        z: lz,
        yaw: fp.yaw,
        pitch: fp.pitch,
        vx: seatPose ? 0 : fp.vx,
        vz: seatPose ? 0 : fp.vz,
        anim,
        ride: null,
        seat: 0,
        room,
      };
    }

    if (fp.active && rideState) {
      return {
        mode: "walk",
        x: fp.x,
        y: fp.feetY,
        z: fp.z,
        yaw: fp.yaw,
        pitch: fp.pitch,
        vx: 0,
        vz: 0,
        anim: "ride",
        ride: rideState.rideId,
        seat: rideState.seat,
        room: null,
      };
    }

    if (fp.active && seatPose) {
      const groundY = getIslandGroundHeight(seatPose.x, seatPose.z);
      return {
        mode: "walk",
        x: seatPose.x,
        y: groundY + seatPose.y,
        z: seatPose.z,
        yaw: fp.yaw,
        pitch: fp.pitch,
        vx: 0,
        vz: 0,
        anim: "sit",
        ride: null,
        seat: 0,
        room: null,
      };
    }

    if (fp.active) {
      const anim = fp.isSwimming
        ? "swim"
        : fp.jumpY > 0.03
          ? "jump"
          : fp.horizSpeed > 6.4
            ? "run"
            : fp.horizSpeed > 0.35
              ? "walk"
              : waveTimer > 0
                ? "wave"
                : "idle";
      return {
        mode: "walk",
        x: fp.x,
        y: fp.feetY,
        z: fp.z,
        yaw: fp.yaw,
        pitch: fp.pitch,
        vx: fp.vx,
        vz: fp.vz,
        anim,
        ride: null,
        seat: 0,
        room: null,
      };
    }

    return {
      mode,
      x: fp.x,
      y: getWalkSurfaceHeight(fp.x, fp.z, fp.feetY),
      z: fp.z,
      yaw: fp.yaw,
      pitch: 0,
      vx: 0,
      vz: 0,
      anim: waveTimer > 0 ? "wave" : "idle",
      ride: null,
      seat: 0,
      room: null,
    };
  }

  function syncMultiplayerWelcome(playersOrMsg) {
    const list = Array.isArray(playersOrMsg)
      ? playersOrMsg
      : Array.isArray(playersOrMsg?.players)
        ? playersOrMsg.players
        : [];
    remotePlayers.clear();
    for (const p of list) {
      remotePlayers.upsertPeer(p);
    }
  }

  function upsertRemotePlayer(player) {
    return remotePlayers.upsertPeer(player);
  }

  function updateRemotePlayerPose(poseMsg) {
    remotePlayers.updatePeerPose(poseMsg);
  }

  function updateRemotePlayerProfile(idOrMsg, name, appearance) {
    remotePlayers.updatePeerProfile(idOrMsg, name, appearance);
  }

  function triggerRemotePlayerEmote(idOrMsg, kind) {
    remotePlayers.triggerPeerEmote(idOrMsg, kind);
  }

  function removeRemotePlayer(idOrMsg) {
    remotePlayers.removePeer(idOrMsg);
  }

  function getRemotePlayerCount() {
    return remotePlayers.getPeerCount();
  }

  // ─── Tribe Economy, Harvestable Pine Woods, Day/Night & Weather Simulation ───
  let simTimeSeconds = 0;
  let timeOverrideOffset = 0;
  const weatherState = createWeatherState("clear");
  const deadVillagerIds = new Set();
  let spawnEntityCounter = 0;
  let nextAnimalBreedAt = 38;
  let nextVillagerLifeAt = 48;
  let nextAgingTickAt = 75;
  let prevWeatherKind = weatherState.kind;
  let prevIceActive = false;

  const tribeState = {
    coins: 12,
    wood: 14,
    food: 16,
    saplings: 4,
    lastFeastDay: 0,
    lastFeastLabel: "Waiting for evening hunt",
    lastFeastOutcome: null,
    dailyHunterName: null,
    lastFisherDeliveryDay: 0,
    lastFisherDetail: "Harbor fishers casting nets by the sea dock",
    births: 0,
    deaths: 0,
    animalBirths: 0,
    events: [
      { time: "9:15 AM", text: "Dawn breaks over the pine forest valley settlement." },
    ],
  };

  function pushTribeEvent(text, notifyToast = false) {
    if (!text) return;
    const dn = getDayNightState(simTimeSeconds + timeOverrideOffset);
    tribeState.events.unshift({ time: dn.clockLabel, text });
    if (tribeState.events.length > 8) tribeState.events.length = 8;
    if (notifyToast && !ogMode) {
      callbacks.onTribeEvent?.(text);
    }
  }

  function rebuildHarvestableTrees() {
    disposeStaticBatchGroup(harvestableTreesGroup);
    const entries = [];
    const activePerches = [];
    for (const tr of forestTrees) {
      if (tr.blocked) continue;
      const proto =
        tr.state === "standing"
          ? treeProtos[tr.variant]
          : tr.state === "stump"
            ? stumpProto
            : saplingProto;
      entries.push({
        mesh: proto,
        x: tr.x,
        y: tr.y,
        z: tr.z,
        rotY: tr.rotY,
        scale: tr.state === "standing" ? tr.scale : 1.0,
      });
      if (tr.state === "standing" && tr.perchPoint) {
        activePerches.push(tr.perchPoint);
      }
    }
    const merged = mergeVoxelMeshInstances(entries, {
      depthLayer: 0,
      castShadow: true,
      receiveShadow: true,
    });
    if (merged) harvestableTreesGroup.add(merged);
    for (const sc of perimeterScenery) {
      if (!sc.blocked && sc.perchPoint) activePerches.push(sc.perchPoint);
    }
    chickadeeSystem.setPerches(activePerches);
    treesBatchDirty = false;
  }

  const forestTreeCtrl = {
    getTreeById: (id) => treesById.get(id) || null,
    findNearestInteractTree(px, pz, maxDist = 4.2) {
      let best = null;
      let bestD = maxDist;
      for (const tr of forestTrees) {
        if (tr.blocked || tr.state === "sapling") continue;
        const d = Math.hypot(tr.x - px, tr.z - pz);
        if (d < bestD) {
          bestD = d;
          best = tr;
        }
      }
      return best;
    },
    pickVillagerWorkTarget(vx, vz) {
      let bestStump = null;
      let bestStumpD = 56;
      let bestStand = null;
      let bestStandD = 56;
      for (const tr of forestTrees) {
        if (tr.blocked) continue;
        const d = Math.hypot(tr.x - vx, tr.z - vz);
        if (tr.state === "stump" && d < bestStumpD) {
          bestStumpD = d;
          bestStump = tr;
        } else if (tr.state === "standing" && d < bestStandD) {
          bestStandD = d;
          bestStand = tr;
        }
      }
      return bestStump || bestStand;
    },
    fellTree(id, actorName = "Woodcutter") {
      const tr = treesById.get(id);
      if (!tr || tr.state !== "standing") return false;
      tr.state = "stump";
      tr.growTimer = 0;
      treesBatchDirty = true;
      tribeState.wood += 3;
      if (actorName === "You") {
        tribeState.coins += 2;
      }
      playChopWoodSound();
      pushTribeEvent(`${actorName} chopped a pine tree (+3 firewood).`, actorName === "You");
      return true;
    },
    plantSapling(id, actorName = "Woodcutter") {
      const tr = treesById.get(id);
      if (!tr || tr.state !== "stump") return false;
      tr.state = "sapling";
      tr.growTimer = 26;
      treesBatchDirty = true;
      if (actorName === "You") {
        if (tribeState.saplings > 0) tribeState.saplings -= 1;
        tribeState.coins += 2;
      }
      playTribeChime([392, 523.25]);
      pushTribeEvent(`${actorName} planted a pine sapling.`, actorName === "You");
      return true;
    },
    step(dt) {
      for (const tr of forestTrees) {
        if (tr.state === "sapling") {
          tr.growTimer -= dt;
          if (tr.growTimer <= 0) {
            tr.state = "standing";
            tr.growTimer = 0;
            treesBatchDirty = true;
          }
        }
      }
      if (treesBatchDirty) {
        rebuildHarvestableTrees();
      }
    },
  };

  rebuildHarvestableTrees();

  function helpVillagerAgent(v) {
    if (!v || v.socialState !== "fallen") return false;
    if (v.helpUp("You")) {
      tribeState.coins += 3;
      playTribeChime([440, 587.33, 659.25]);
      pushTribeEvent(`You helped ${v.name} back up (+3 coins)!`, true);
      return true;
    }
    return false;
  }

  function helpNearbyVillager() {
    const px = fp.active ? fp.x : cam.tx;
    const pz = fp.active ? fp.z : cam.tz;
    let best = null;
    let bestD = Infinity;
    for (const v of cachedVillagers) {
      if (!v.isDead && v.socialState === "fallen") {
        const d = Math.hypot(v.x - px, v.z - pz);
        if (d < bestD) {
          bestD = d;
          best = v;
        }
      }
    }
    if (!best) {
      pushTribeEvent("No fallen villager nearby right now.", true);
      return false;
    }
    return helpVillagerAgent(best);
  }

  function chopOrPlantNearbyTree() {
    const px = fp.active ? fp.x : cam.tx;
    const pz = fp.active ? fp.z : cam.tz;
    const tr = forestTreeCtrl.findNearestInteractTree(px, pz, 999);
    if (!tr) return false;
    if (tr.state === "standing") {
      return forestTreeCtrl.fellTree(tr.id, "You");
    }
    if (tr.state === "stump") {
      return forestTreeCtrl.plantSapling(tr.id, "You");
    }
    return false;
  }

  function buyMerchantItem(itemId) {
    const item = MERCHANT_CATALOG.find((m) => m.id === itemId);
    if (!item) return { ok: false, message: "Unknown item" };
    if (tribeState.coins < item.cost) {
      pushTribeEvent(`Need ${item.cost} coins for ${item.name}.`, true);
      return { ok: false, message: `Need ${item.cost} coins.` };
    }
    tribeState.coins -= item.cost;
    if (item.woodGain) tribeState.wood += item.woodGain;
    if (item.foodGain) tribeState.food += item.foodGain;
    if (item.saplingGain) tribeState.saplings += item.saplingGain;
    if (item.warmthSec) fp.buffs.warmthSec = Math.max(fp.buffs.warmthSec, item.warmthSec);
    playTribeChime([523.25, 659.25, 783.99]);
    pushTribeEvent(`Bought ${item.name} from the village merchant.`, true);
    return { ok: true, message: `Bought ${item.name}!` };
  }

  function brewAlchemistPotion(potionId) {
    const potion = ALCHEMIST_POTIONS.find((p) => p.id === potionId);
    if (!potion) return { ok: false, message: "Unknown potion" };
    if (tribeState.coins < potion.cost) {
      pushTribeEvent(`Need ${potion.cost} coins for ${potion.name}.`, true);
      return { ok: false, message: `Need ${potion.cost} coins.` };
    }
    tribeState.coins -= potion.cost;
    fp.buffs[potion.buffKey] = Math.max(fp.buffs[potion.buffKey] || 0, potion.durationSec);
    playTribeChime([493.88, 659.25, 880]);
    pushTribeEvent(`Drank ${potion.name} (${potion.durationSec}s active).`, true);
    return { ok: true, message: `Activated ${potion.name}!` };
  }

  function prayWithPreacher() {
    weatherState.blessedClearUntil = simTimeSeconds + 60;
    if (weatherState.kind !== "clear") {
      applyWeatherTransition(weatherState, "clear", simTimeSeconds);
      prevWeatherKind = "clear";
      prevIceActive = false;
    }
    fp.buffs.warmthSec = Math.max(fp.buffs.warmthSec, 45);
    tribeState.coins += 2;
    playTribeChime([392, 493.88, 587.33, 783.99]);
    pushTribeEvent("Joined the preacher in prayer — skies clear and warmth blesses the valley (+2 coins).", true);
    return { ok: true, message: "Skies cleared by valley blessing!" };
  }

  function forageOrHuntAction() {
    const px = fp.active ? fp.x : cam.tx;
    const pz = fp.active ? fp.z : cam.tz;
    const nearWater = getWaterStateAt(px, pz).inWater || Math.hypot(px - SEA_DOCK.x, pz - SEA_DOCK.zStart) < 32;
    if (nearWater) {
      tribeState.food += 2;
      tribeState.coins += 3;
      playSplashSound(0.8);
      pushTribeEvent("You netted fresh river/sea fish (+2 food, +3 coins).", true);
    } else {
      tribeState.food += 2;
      tribeState.wood += 1;
      tribeState.coins += 2;
      playTribeChime([440, 554.37]);
      pushTribeEvent("You gathered berries & kindling in the pine woods (+2 food, +1 wood, +2 coins).", true);
    }
    return true;
  }

  function spawnReproducedWoodlandAnimal() {
    if (creationEntities.size >= 52) return;
    const woodland = cachedAllEntities.filter(
      (e) =>
        e.isAnimal &&
        e.data?.behavior?.type === "wander" &&
        !e.isCoopChicken &&
        (e.animalKind === "boar" ||
          e.animalKind === "squirrel" ||
          e.animalKind === "deer" ||
          e.animalKind === "fox" ||
          e.animalKind === "rabbit"),
    );
    if (woodland.length < 2) return;
    const parent = woodland[spawnEntityCounter % woodland.length];
    spawnEntityCounter += 1;
    const babyId = `wild-baby-${spawnEntityCounter}`;
    const staticName = generateStaticName(babyId, parent.animalKind);
    const sx = parent.x + (Math.random() - 0.5) * 4;
    const sz = parent.z + (Math.random() - 0.5) * 4;
    const cloned = JSON.parse(JSON.stringify(parent.data));
    cloned.id = babyId;
    cloned.name = `Young ${parent.animalKind[0].toUpperCase()}${parent.animalKind.slice(1)}`;
    cloned.staticName = staticName;
    cloned.isSeed = false;
    cloned.isCompanion = true;
    cloned.x = sx;
    cloned.z = sz;
    if (cloned.behavior) {
      cloned.behavior.homeX = sx;
      cloned.behavior.homeZ = sz;
    }
    const ent = new CreationSimEntity(cloned, 200 + spawnEntityCounter, callbacks.onInteractiveEvent || null, creationsGroup);
    creationEntities.set(babyId, ent);
    creationsGroup.add(ent.group);
    markSceneListsDirty();
    tribeState.animalBirths += 1;
    pushTribeEvent(`New woodland life: ${staticName} (${parent.animalKind}) was born in the forest!`);
  }

  function spawnReproducedChildVillager() {
    const alive = cachedVillagers.filter((v) => !v.isDead);
    const adults = alive.filter((v) => v.ageGroup === "adult");
    if (alive.length >= 22 || adults.length < 2 || tribeState.food < 6) return;
    const pA = adults[spawnEntityCounter % adults.length];
    spawnEntityCounter += 1;
    const cid = `tribe-child-${spawnEntityCounter}`;
    const childName = generateStaticName(cid, "villager");
    const homeX = pA.data?.homeX ?? -8;
    const homeZ = pA.data?.homeZ ?? -2;
    const childSpec = {
      id: cid,
      name: childName,
      ageGroup: "kid",
      role: "child",
      homeX,
      homeZ,
      stops: pA.data?.stops || [
        [homeX, homeZ],
        [-8, -2],
        [-24, 62],
      ],
      shirt: ["#d97b4c", "#4c82d4", "#6b9e57", "#c9596b"][spawnEntityCounter % 4],
      pants: "#5e4633",
      hair: "#4d3523",
      skin: pA.data?.skin || "#f3caa8",
    };
    const agent = new VillagerAgent(childSpec, 100 + spawnEntityCounter);
    villagerAgents.set(cid, agent);
    villagersGroup.add(agent.group);
    markSceneListsDirty();
    tribeState.food = Math.max(0, tribeState.food - 2);
    tribeState.births += 1;
    pushTribeEvent(`${childName} was born into the settlement!`);
  }

  function advanceVillagerSocialLifecycle() {
    const alive = cachedVillagers.filter((v) => !v.isDead);
    const kids = alive.filter((v) => v.ageGroup === "kid");
    const adults = alive.filter((v) => v.ageGroup === "adult" && v.role === "gatherer");
    const elders = alive.filter((v) => v.ageGroup === "elder");

    if (elders.length >= 3 && alive.length >= 12) {
      const oldest = elders[0];
      oldest.isDead = true;
      oldest.group.visible = false;
      deadVillagerIds.add(oldest.id);
      tribeState.deaths += 1;
      pushTribeEvent(`Elder ${oldest.name} passed peacefully in the valley.`);
      return;
    }
    if (kids.length >= 3) {
      const k = kids[0];
      k.ageGroup = "adult";
      k.role = "gatherer";
      k.baseScale = 1.0;
      k.rig.rolePretty = "Gatherer";
      pushTribeEvent(`${k.name} came of age and joined the valley adults.`);
      return;
    }
    if (adults.length >= 3 && elders.length < 3) {
      const a = adults[0];
      a.ageGroup = "elder";
      a.role = "elder_storyteller";
      a.baseScale = 0.94;
      a.rig.rolePretty = "Elder Storyteller";
      pushTribeEvent(`${a.name} became a respected village elder.`);
    }
  }

  function getTribeState() {
    const dn = getDayNightState(simTimeSeconds + timeOverrideOffset);
    const shelter = getShelterInfoAt(fp.x, fp.z, interiorSystem.isInside());
    const alive = cachedVillagers.filter((v) => !v.isDead);
    const counts = { total: alive.length, kids: 0, adults: 0, elders: 0, fallen: 0 };
    for (const v of alive) {
      if (v.ageGroup === "kid") counts.kids += 1;
      else if (v.ageGroup === "elder") counts.elders += 1;
      else counts.adults += 1;
      if (v.socialState === "fallen") counts.fallen += 1;
    }
    const px = fp.active ? fp.x : cam.tx;
    const pz = fp.active ? fp.z : cam.tz;
    const nearTree = forestTreeCtrl.findNearestInteractTree(px, pz, 8.0);
    return {
      dayNumber: dn.dayNumber,
      clockLabel: dn.clockLabel,
      timePhase: dn.phase,
      isNight: dn.isNight,
      weather: weatherState.kind,
      iceCubesActive: weatherState.iceCubesActive,
      iceEventCount: weatherState.totalIceEvents,
      sheltered: shelter.sheltered,
      shelterLabel: shelter.label,
      swimming: fp.isSwimming,
      coins: tribeState.coins,
      wood: tribeState.wood,
      food: tribeState.food,
      saplings: tribeState.saplings,
      buffs: { ...fp.buffs },
      dailyHunterName: tribeState.dailyHunterName,
      lastFeastLabel: tribeState.lastFeastLabel,
      lastFisherDetail: tribeState.lastFisherDetail,
      population: counts,
      births: tribeState.births,
      deaths: tribeState.deaths,
      animalBirths: tribeState.animalBirths,
      nearbyTreeAction: nearTree
        ? nearTree.state === "standing"
          ? "chop"
          : "plant"
        : null,
      events: tribeState.events.slice(),
    };
  }

  function setWeather(kind, forceIceCubes = false) {
    applyWeatherTransition(weatherState, kind, simTimeSeconds);
    if (kind === "snow" && forceIceCubes) {
      weatherState.iceCubesActive = true;
      weatherState.totalIceEvents += 1;
    }
    prevWeatherKind = weatherState.kind;
    prevIceActive = weatherState.iceCubesActive;
    pushTribeEvent(
      weatherState.iceCubesActive
        ? "A rare snowstorm brings falling ice cubes!"
        : `Weather shifted to ${weatherState.kind}.`,
      true,
    );
    return { weather: weatherState.kind, iceCubesActive: weatherState.iceCubesActive };
  }

  function setTimeOfDay(hour24) {
    const h = Math.max(0, Math.min(23.99, Number(hour24) || 0));
    const targetFrac = h / 24;
    const cur = getDayNightState(simTimeSeconds + timeOverrideOffset);
    let deltaFrac = targetFrac - cur.timeOfDay;
    if (deltaFrac < 0) deltaFrac += 1;
    timeOverrideOffset += deltaFrac * 180;
    const nextDn = getDayNightState(simTimeSeconds + timeOverrideOffset);
    pushTribeEvent(`Clock turned to ${nextDn.clockLabel} (${nextDn.phase}).`, true);
    return nextDn;
  }

  function refreshInteractionTarget() {
    if (ogMode) {
      activeInteractionTarget = null;
      if (lastInteractionPromptKey !== "") {
        lastInteractionPromptKey = "";
        callbacks.onInteractionPromptChange?.(null);
      }
      return null;
    }

    const inside = interiorSystem.isInside();
    let target = interiorSystem.findBestInteractionTarget({
      fpActive: fp.active,
      localX: fp.localX,
      localY: fp.active && inside ? fp.y - INTERIOR_ORIGIN.y : FP_EYE_HEIGHT,
      localZ: fp.localZ,
      worldX: fp.x,
      worldY: fp.y,
      worldZ: fp.z,
      yaw: fp.yaw,
      pitch: fp.pitch,
    });

    if (!target && fp.active && !inside) {
      // 1. Fallen villager nearby -> Help up!
      let fallenV = null;
      let fallenD = 3.8;
      for (const v of cachedVillagers) {
        if (!v.isDead && v.socialState === "fallen") {
          const d = Math.hypot(v.x - fp.x, v.z - fp.z);
          if (d < fallenD) {
            fallenD = d;
            fallenV = v;
          }
        }
      }
      if (fallenV) {
        target = {
          kind: "help_villager",
          id: `help:${fallenV.id}`,
          label: `Help ${fallenV.name} up`,
          keyHint: "E",
          execute: () => ({ ok: helpVillagerAgent(fallenV) }),
        };
      }

      // 2. Merchant / Alchemist / Preacher / Elder villager nearby -> Open Tribe interaction!
      if (!target) {
        let talkV = null;
        let talkD = 3.8;
        for (const v of cachedVillagers) {
          if (
            !v.isDead &&
            (v.role === "merchant" || v.role === "alchemist" || v.role === "preacher" || v.role === "elder_storyteller")
          ) {
            const d = Math.hypot(v.x - fp.x, v.z - fp.z);
            if (d < talkD) {
              talkD = d;
              talkV = v;
            }
          }
        }
        if (talkV) {
          const verb =
            talkV.role === "merchant"
              ? "Trade with"
              : talkV.role === "alchemist"
                ? "Brew potions with"
                : talkV.role === "preacher"
                  ? "Pray with"
                  : "Speak with";
          target = {
            kind: "talk_villager",
            id: `talk:${talkV.id}`,
            label: `${verb} ${talkV.name}`,
            keyHint: "E",
            execute: () => {
              callbacks.onOpenTribeRole?.(talkV.role, talkV.name);
              return { ok: true };
            },
          };
        }
      }

      // 3. Stone River Well -> Draw spring water
      if (!target && Math.hypot(fp.x - RIVER_WELL_POS.x, fp.z - RIVER_WELL_POS.z) < 3.6) {
        target = {
          kind: "drink_well",
          id: "river-well",
          label: "Draw Spring Water at Well",
          keyHint: "E",
          execute: () => {
            fp.buffs.warmthSec = Math.max(fp.buffs.warmthSec, 35);
            playTribeChime([523.25, 659.25]);
            pushTribeEvent("Drew crisp mountain spring water from the river well (+Warmth).", true);
            return { ok: true };
          },
        };
      }

      // 4. Nearby Pine Tree or Stump -> Chop Firewood or Plant Sapling
      if (!target) {
        const tr = forestTreeCtrl.findNearestInteractTree(fp.x, fp.z, 3.4);
        if (tr) {
          target = {
            kind: tr.state === "standing" ? "chop_tree" : "plant_tree",
            id: tr.id,
            label: tr.state === "standing" ? "Chop Pine (+3 Firewood)" : "Plant Pine Sapling",
            keyHint: "E",
            execute: () => ({
              ok:
                tr.state === "standing"
                  ? forestTreeCtrl.fellTree(tr.id, "You")
                  : forestTreeCtrl.plantSapling(tr.id, "You"),
            }),
          };
        }
      }
    }

    activeInteractionTarget = target || null;

    const promptInfo = target
      ? {
          kind: target.kind,
          id: target.id,
          label: target.label,
          keyHint: target.keyHint || "E",
        }
      : null;
    const nextKey = promptInfo
      ? `${promptInfo.kind}|${promptInfo.id}|${promptInfo.label}|${promptInfo.keyHint}`
      : "";
    if (nextKey !== lastInteractionPromptKey) {
      lastInteractionPromptKey = nextKey;
      callbacks.onInteractionPromptChange?.(promptInfo);
    }
    return promptInfo;
  }

  function getActiveInteractionPrompt() {
    if (!activeInteractionTarget) return null;
    return {
      kind: activeInteractionTarget.kind,
      id: activeInteractionTarget.id,
      label: activeInteractionTarget.label,
      keyHint: activeInteractionTarget.keyHint || "E",
    };
  }

  function enterBuildingById(id) {
    if (!id) return false;
    const ent = ensureCreationBuilt(id);
    if (ent?.data && !canEnterCreation(ent.data)) return false;

    cancelIntroSweep("walk");
    if (interiorSystem.isRiding()) {
      hopOffCurrentVehicle();
    } else if (interiorSystem.isSitting() && !interiorSystem.isInside()) {
      const wake = interiorSystem.standUp();
      if (wake?.ok && wake.pose && !wake.pose.isInterior) {
        fp.x = wake.pose.x;
        fp.z = wake.pose.z;
      }
    }

    const res = interiorSystem.enterBuilding(id, {
      x: fp.x,
      z: fp.z,
      yaw: fp.yaw,
      pitch: fp.pitch,
    });
    if (!res?.ok || !res.spawnLocal) return false;

    clearInteractiveHover();
    callbacks.onHoverCreation?.(null, 0, 0, null);
    pointerGesture = null;
    activePointers.clear();
    fpTouchLook = null;

    fp.active = true;
    hasWalkedOnce = true;
    dragMode = "walk";
    fp.settleT = 1;
    fp.localX = res.spawnLocal.x;
    fp.localY = res.spawnLocal.y || 0;
    fp.localZ = res.spawnLocal.z;
    fp.yaw = fp.goalYaw = res.spawnLocal.yaw;
    fp.pitch = fp.goalPitch = res.spawnLocal.pitch;
    fp.vx = 0;
    fp.vz = 0;
    fp.jumpY = 0;
    fp.jumpVy = 0;
    fp.horizSpeed = 0;
    fp.sprinting = false;
    fp.y = INTERIOR_ORIGIN.y + fp.localY + FP_EYE_HEIGHT;

    localAvatarRig.setFirstPersonMode(true);
    skyDome.visible = true;
    skyDome.position.set(INTERIOR_ORIGIN.x, INTERIOR_ORIGIN.y - 12, INTERIOR_ORIGIN.z);
    sun.intensity = 0.28;
    hemi.intensity = 0.68;
    fpCamera.position.set(
      INTERIOR_ORIGIN.x + fp.localX,
      fp.y,
      INTERIOR_ORIGIN.z + fp.localZ,
    );
    fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
    fpCamera.updateMatrixWorld();
    syncComposerCamera(fpCamera);
    canvas.style.cursor = idleCursor();
    lastUnlockedFpMouse = null;
    callbacks.onDragModeChange?.("walk");
    callbacks.onInteriorChange?.({
      roomId: res.roomId,
      name: res.creation?.name || "",
    });
    refreshInteractionTarget();
    requestWalkPointerLock();
    return true;
  }

  function exitCurrentBuilding() {
    if (!interiorSystem.isInside()) return false;
    const res = interiorSystem.exitBuilding();
    if (!res?.ok || !res.exteriorPose) return false;

    clearInteractiveHover();
    fp.x = res.exteriorPose.x;
    fp.z = res.exteriorPose.z;
    fp.yaw = fp.goalYaw = res.exteriorPose.yaw;
    fp.pitch = fp.goalPitch = res.exteriorPose.pitch;
    fp.vx = 0;
    fp.vz = 0;
    fp.jumpY = 0;
    fp.jumpVy = 0;
    fp.horizSpeed = 0;
    fp.sprinting = false;
    fp.settleT = 1;
    const gY = getIslandGroundHeight(fp.x, fp.z);
    fp.feetY = gY;
    fp.y = gY + FP_EYE_HEIGHT;

    sun.intensity = 2.25;
    hemi.intensity = 1.12;
    if (fp.active) {
      skyDome.visible = true;
      skyDome.position.set(fp.x, 0, fp.z);
      fpCamera.position.set(fp.x, fp.y, fp.z);
      fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
      fpCamera.updateMatrixWorld();
    }
    callbacks.onInteriorChange?.(null);
    refreshInteractionTarget();
    return true;
  }

  function boardVehicleById(rideId, preferredSeat = 0) {
    if (!rideId) return false;
    const baseId = String(rideId).replace(/#(?:sec|tram)$/, "");
    ensureCreationBuilt(baseId);
    cancelIntroSweep("walk");

    const wasInside = interiorSystem.isInside();
    const res = interiorSystem.boardVehicle(rideId, preferredSeat);
    if (!res?.ok || !res.pose) return false;

    if (wasInside) {
      callbacks.onInteriorChange?.(null);
    }
    clearInteractiveHover();
    callbacks.onHoverCreation?.(null, 0, 0, null);
    pointerGesture = null;
    activePointers.clear();
    fpTouchLook = null;

    fp.active = true;
    hasWalkedOnce = true;
    dragMode = "walk";
    fp.settleT = 1;
    fp.x = res.pose.x;
    fp.z = res.pose.z;
    fp.feetY = res.pose.y;
    fp.y = res.pose.eyeY;
    fp.yaw = fp.goalYaw = res.pose.yaw;
    fp.pitch = fp.goalPitch = -0.03;
    fp.vx = 0;
    fp.vz = 0;
    fp.jumpY = 0;
    fp.jumpVy = 0;
    fp.horizSpeed = 0;
    fp.sprinting = false;

    localAvatarRig.setFirstPersonMode(true);
    sun.intensity = 2.25;
    hemi.intensity = 1.12;
    skyDome.visible = true;
    skyDome.position.set(fp.x, 0, fp.z);
    fpCamera.position.set(res.pose.eyeX, res.pose.eyeY, res.pose.eyeZ);
    fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
    fpCamera.updateMatrixWorld();
    syncComposerCamera(fpCamera);
    canvas.style.cursor = idleCursor();
    lastUnlockedFpMouse = null;

    callbacks.onDragModeChange?.("walk");
    refreshInteractionTarget();
    requestWalkPointerLock();
    return true;
  }

  function hopOffCurrentVehicle() {
    if (!interiorSystem.isRiding()) return false;
    const res = interiorSystem.hopOffVehicle();
    if (!res?.ok || !res.exteriorPose) return false;

    fp.x = res.exteriorPose.x;
    fp.z = res.exteriorPose.z;
    fp.yaw = fp.goalYaw = res.exteriorPose.yaw;
    fp.pitch = fp.goalPitch = res.exteriorPose.pitch;
    fp.vx = 0;
    fp.vz = 0;
    fp.jumpY = 0;
    fp.jumpVy = 0;
    fp.horizSpeed = 0;
    fp.sprinting = false;
    fp.settleT = 1;
    const gY = getIslandGroundHeight(fp.x, fp.z);
    fp.feetY = gY;
    fp.y = gY + FP_EYE_HEIGHT;

    if (fp.active) {
      fpCamera.position.set(fp.x, fp.y, fp.z);
      fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
      fpCamera.updateMatrixWorld();
    }
    refreshInteractionTarget();
    return true;
  }

  function triggerActiveInteraction() {
    if (!activeInteractionTarget) {
      refreshInteractionTarget();
    }
    const target = activeInteractionTarget;
    if (!target) return false;

    if (target.kind === "enter_building") {
      return enterBuildingById(target.id);
    }
    if (target.kind === "exit_building") {
      return exitCurrentBuilding();
    }
    if (target.kind === "board_vehicle") {
      return boardVehicleById(target.id);
    }
    if (target.kind === "hop_off") {
      return hopOffCurrentVehicle();
    }
    if (target.kind === "sit") {
      const res = target.execute?.();
      if (res?.ok && res.pose) {
        if (res.pose.isInterior) {
          fp.localX = res.pose.x;
          fp.localY = res.pose.y;
          fp.localZ = res.pose.z;
          fp.y = res.pose.worldEyeY;
        } else {
          fp.x = res.pose.x;
          fp.z = res.pose.z;
          const gY = getIslandGroundHeight(res.pose.x, res.pose.z);
          fp.feetY = gY + res.pose.y;
          fp.y = gY + res.pose.eyeY;
        }
        fp.yaw = fp.goalYaw = res.pose.yaw;
        fp.pitch = fp.goalPitch = -0.04;
        fp.vx = 0;
        fp.vz = 0;
        fp.jumpY = 0;
        fp.jumpVy = 0;
        fp.horizSpeed = 0;
      }
      refreshInteractionTarget();
      return Boolean(res?.ok);
    }
    if (target.kind === "stand_up") {
      const res = interiorSystem.standUp();
      if (res?.ok && res.pose) {
        if (res.pose.isInterior) {
          fp.localX = res.pose.x;
          fp.localY = 0;
          fp.localZ = res.pose.z;
          fp.y = INTERIOR_ORIGIN.y + FP_EYE_HEIGHT;
        } else {
          fp.x = res.pose.x;
          fp.z = res.pose.z;
          const gY = getWalkSurfaceHeight(res.pose.x, res.pose.z, fp.feetY);
          fp.walkSurfaceY = gY;
          fp.feetY = gY;
          fp.y = gY + FP_EYE_HEIGHT;
        }
        fp.vx = 0;
        fp.vz = 0;
        fp.jumpY = 0;
        fp.jumpVy = 0;
        fp.horizSpeed = 0;
      }
      refreshInteractionTarget();
      return Boolean(res?.ok);
    }
    if (target.kind === "interactive_creation") {
      const res = target.execute?.();
      if (res?.creation) {
        highlightedId = res.creation.id;
        if (res.message) {
          callbacks.onInteractiveEvent?.(res.creation, res.message);
        }
      }
      refreshInteractionTarget();
      return Boolean(res?.ok);
    }

    const res = target.execute?.();
    refreshInteractionTarget();
    return Boolean(res?.ok ?? true);
  }

  function placeFirstPersonNear(targetX, targetZ, preferredAz = cam.az, standOverride = null, topYHint = null) {
    let focusX = targetX;
    let focusZ = targetZ;
    let standDist = standOverride || 9.5;
    let initialPitch = -0.02;

    if (!standOverride) {
      for (const ent of creationEntities.values()) {
        if (ent.data.category === "building" || ent.data.behavior?.type === "landmark") {
          const fr = ent.footprintRadius || 3.4;
          if (Math.hypot(targetX - ent.x, targetZ - ent.z) < fr + 4.2) {
            focusX = ent.x;
            focusZ = ent.z;
            standDist = Math.max(8.5, fr + 5.4);
            initialPitch = Math.min(
              0.2,
              Math.max(0.01, ((ent.topY || 5) * 0.42 - FP_EYE_HEIGHT) / standDist),
            );
            break;
          }
        }
      }
    } else if (typeof topYHint === "number") {
      initialPitch = Math.min(0.22, Math.max(0.01, (topYHint * 0.42 - FP_EYE_HEIGHT) / standDist));
    }

    const angleOffsets = [0, 0.3, -0.3, 0.62, -0.62, 0.96, -0.96, 1.35, -1.35, 1.85, -1.85, Math.PI];
    const distSteps = [standDist, standDist + 3.6, standDist + 7.2];
    let chosen = null;

    outer: for (const d of distSteps) {
      for (const off of angleOffsets) {
        const a = preferredAz + off;
        const cx = focusX + Math.sin(a) * d;
        const cz = focusZ + Math.cos(a) * d;
        if (isWalkPointClear(cx, cz, 0.35)) {
          chosen = [cx, cz];
          break outer;
        }
      }
    }

    if (!chosen) {
      chosen = resolveWalkPosition(
        focusX + Math.sin(preferredAz) * standDist,
        focusZ + Math.cos(preferredAz) * standDist,
      );
    }

    fp.x = chosen[0];
    fp.z = chosen[1];
    const dx = focusX - fp.x;
    const dz = focusZ - fp.z;
    const lookYaw = Math.hypot(dx, dz) > 0.2 ? Math.atan2(-dx, -dz) : preferredAz;
    fp.yaw = fp.goalYaw = lookYaw;
    fp.pitch = fp.goalPitch = initialPitch;
    fp.vx = 0;
    fp.vz = 0;
    fp.jumpY = 0;
    fp.jumpVy = 0;
    fp.settleT = prefersReducedMotion ? 1 : 0;
    const gY = getWalkSurfaceHeight(fp.x, fp.z, 0);
    fp.walkSurfaceY = gY;
    fp.feetY = gY;
    fp.y = gY + (prefersReducedMotion ? FP_EYE_HEIGHT : FP_EYE_HEIGHT + 1.15);
  }

  function enterFirstPerson() {
    if (fp.active) return;
    cancelIntroSweep();
    pointerGesture = null;
    activePointers.clear();
    multiPrev = null;
    hadMultiTouch = false;
    fpJoystick.right = 0;
    fpJoystick.fwd = 0;
    fpTouchLook = null;

    const stayedAtStandingAvatar =
      (!hasWalkedOnce && Math.hypot(cam.goalTx - HOME_TX, cam.goalTz - HOME_TZ) < 2.5) ||
      (lastExitCamTarget &&
        Math.hypot(cam.goalTx - lastExitCamTarget.x, cam.goalTz - lastExitCamTarget.z) < 2.5);

    if (stayedAtStandingAvatar && isWalkPointClear(fp.x, fp.z, 0.1)) {
      const [rx, rz] = resolveWalkPosition(fp.x, fp.z, fp.feetY);
      fp.x = rx;
      fp.z = rz;
      fp.vx = 0;
      fp.vz = 0;
      fp.jumpY = 0;
      fp.jumpVy = 0;
      fp.pitch = fp.goalPitch = -0.02;
      fp.settleT = prefersReducedMotion ? 1 : 0;
      const gY = getWalkSurfaceHeight(fp.x, fp.z, fp.feetY);
      fp.walkSurfaceY = gY;
      fp.feetY = gY;
      fp.y = gY + (prefersReducedMotion ? FP_EYE_HEIGHT : FP_EYE_HEIGHT + 1.15);
    } else {
      placeFirstPersonNear(cam.tx, cam.tz, cam.az);
    }

    hasWalkedOnce = true;
    fp.active = true;
    localAvatarRig.setFirstPersonMode(true);
    sun.intensity = 2.25;
    hemi.intensity = 1.12;
    skyDome.visible = true;
    skyDome.position.set(fp.x, 0, fp.z);
    fpCamera.position.set(fp.x, fp.y, fp.z);
    fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
    fpCamera.updateMatrixWorld();
    syncComposerCamera(fpCamera);
    canvas.style.cursor = idleCursor();
    lastUnlockedFpMouse = null;
    clearInteractiveHover();
    callbacks.onHoverCreation?.(null, 0, 0, null);
    refreshInteractionTarget();
    requestWalkPointerLock();
  }

  function exitFirstPerson(toHome = false) {
    if (interiorSystem.isInside()) {
      exitCurrentBuilding();
    }
    if (interiorSystem.isRiding()) {
      hopOffCurrentVehicle();
    }
    if (interiorSystem.isSitting()) {
      const wake = interiorSystem.standUp();
      if (wake?.ok && wake.pose && !wake.pose.isInterior) {
        fp.x = wake.pose.x;
        fp.z = wake.pose.z;
      }
    }
    if (!fp.active) return;
    fp.active = false;
    fp.vx = 0;
    fp.vz = 0;
    fp.jumpY = 0;
    fp.jumpVy = 0;
    fp.horizSpeed = 0;
    fp.sprinting = false;
    fpJoystick.right = 0;
    fpJoystick.fwd = 0;
    fpTouchLook = null;
    lastUnlockedFpMouse = null;
    pointerGesture = null;
    activePointers.clear();
    pressedKeys.clear();
    releaseWalkPointerLock();
    localAvatarRig.setFirstPersonMode(false);
    sun.intensity = 2.25;
    hemi.intensity = 1.12;
    skyDome.visible = false;
    syncComposerCamera(camera);

    if (!toHome) {
      const aheadX = Math.max(-CLAMP_BOUND, Math.min(CLAMP_BOUND, fp.x - Math.sin(fp.yaw) * 6.5));
      const aheadZ = Math.max(-CLAMP_BOUND, Math.min(CLAMP_BOUND, fp.z - Math.cos(fp.yaw) * 6.5));
      lastExitCamTarget = { x: aheadX, z: aheadZ };
      cam.tx = cam.goalTx = aheadX;
      cam.tz = cam.goalTz = aheadZ;
      cam.az = cam.goalAz = fp.yaw;
      cam.el = prefersReducedMotion ? HOME_EL : 0.24;
      cam.goalEl = HOME_EL;
      cam.ty = lowAngleTargetY(cam.el);
      cam.goalTy = 0;
      cam.zoom = prefersReducedMotion ? getHomeZoom() : 1.52;
      cam.goalZoom = getHomeZoom();
    } else {
      lastExitCamTarget = { x: HOME_TX, z: HOME_TZ };
    }
    canvas.style.cursor = idleCursor();
    refreshInteractionTarget();
  }

  function setDragMode(mode) {
    const next = mode === "walk" ? "walk" : mode === "orbit" ? "orbit" : "pan";
    cancelIntroSweep(next);
    if (next === "walk") {
      dragMode = "walk";
      enterFirstPerson();
    } else {
      if (fp.active) {
        exitFirstPerson(false);
      }
      dragMode = next;
      if (!pointerGesture && activePointers.size === 0) {
        canvas.style.cursor = idleCursor();
      }
    }
    callbacks.onDragModeChange?.(dragMode);
  }

  function getDragMode() {
    return dragMode;
  }

  function panByPixels(dxPx, dyPx) {
    const vh = canvas.clientHeight || window.innerHeight;
    const worldPerPx = (2 * BASE_FRUSTUM) / (cam.zoom * vh);
    const right = dxPx * worldPerPx;
    const fwd = (dyPx * worldPerPx) / Math.max(0.28, Math.sin(cam.el));
    const cosA = Math.cos(cam.az);
    const sinA = Math.sin(cam.az);
    cam.goalTx += right * cosA + fwd * sinA;
    cam.goalTz += -right * sinA + fwd * cosA;
    clampTarget();
  }

  function zoomAt(factor, clientX, clientY) {
    const next = Math.min(3.4, Math.max(0.22, cam.goalZoom * factor));
    const p = screenToGround(clientX, clientY);
    if (p && Math.hypot(p[0] - cam.goalTx, p[1] - cam.goalTz) < 135) {
      const k = 1 - cam.goalZoom / next;
      cam.goalTx += (p[0] - cam.goalTx) * k;
      cam.goalTz += (p[1] - cam.goalTz) * k;
      clampTarget();
    }
    cam.goalZoom = next;
  }

  function applyOrbitDelta(dxPx, dyPx) {
    cam.goalAz -= dxPx * 0.0068;
    cam.goalEl = Math.max(MIN_EL, Math.min(MAX_EL, cam.goalEl + dyPx * 0.0054));
    cam.goalTy = lowAngleTargetY(cam.goalEl);
  }

  function recenterCamera() {
    cancelIntroSweep();
    if (interiorSystem.isInside()) {
      exitCurrentBuilding();
    }
    if (interiorSystem.isRiding()) {
      hopOffCurrentVehicle();
    }
    if (interiorSystem.isSitting()) {
      const wake = interiorSystem.standUp();
      if (wake?.ok && wake.pose && !wake.pose.isInterior) {
        fp.x = wake.pose.x;
        fp.z = wake.pose.z;
      }
    }
    if (fp.active) {
      exitFirstPerson(true);
    }
    cam.az = HOME_AZ + wrapPi(cam.az - HOME_AZ);
    cam.goalTx = HOME_TX;
    cam.goalTy = 0;
    cam.goalTz = HOME_TZ;
    cam.goalZoom = getHomeZoom();
    cam.goalAz = HOME_AZ;
    cam.goalEl = HOME_EL;
  }

  let lastTrackpadAt = 0;
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      cancelIntroSweep();
      if (fp.active) {
        if (e.ctrlKey || e.metaKey) {
          const baseFov = (canvas.clientWidth || 1280) / Math.max(1, canvas.clientHeight || 800) < 0.8 ? 72 : 62;
          fpCamera.fov = Math.max(42, Math.min(82, fpCamera.fov * Math.exp(e.deltaY * 0.0035)));
          fpCamera.updateProjectionMatrix();
          syncComposerCamera(fpCamera);
          if (Math.abs(fpCamera.fov - baseFov) < 0.4) fpCamera.fov = baseFov;
          return;
        }
        const nowFp = performance.now();
        const notchedFp =
          e.deltaMode !== 0 ||
          (e.deltaX === 0 && Math.abs(e.wheelDeltaY) >= 120 && e.wheelDeltaY % 120 === 0);
        if (notchedFp && nowFp - lastTrackpadAt > 400) {
          if (interiorSystem.isRiding()) return;
          if (interiorSystem.isSitting()) {
            const wake = interiorSystem.standUp();
            if (wake?.ok && wake.pose) {
              if (wake.pose.isInterior) {
                fp.localX = wake.pose.x;
                fp.localZ = wake.pose.z;
              } else {
                fp.x = wake.pose.x;
                fp.z = wake.pose.z;
              }
            }
          }
          const step = -Math.sign(e.deltaY) * 2.2;
          if (interiorSystem.isInside()) {
            const [nlx, nlz] = interiorSystem.resolveInteriorWalkPosition(
              fp.localX - Math.sin(fp.yaw) * step,
              fp.localZ - Math.cos(fp.yaw) * step,
            );
            fp.localX = nlx;
            fp.localZ = nlz;
            return;
          }
          const [nx, nz] = resolveWalkPosition(
            fp.x - Math.sin(fp.yaw) * step,
            fp.z - Math.cos(fp.yaw) * step,
          );
          fp.x = nx;
          fp.z = nz;
          return;
        }
        lastTrackpadAt = nowFp;
        fp.goalYaw -= e.deltaX * 0.0038;
        fp.goalPitch = Math.max(
          FP_MIN_PITCH,
          Math.min(FP_MAX_PITCH, fp.goalPitch - e.deltaY * 0.0032),
        );
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-e.deltaY * 0.0085), e.clientX, e.clientY);
        return;
      }
      if (e.shiftKey) {
        applyOrbitDelta(e.deltaX, e.deltaY);
        return;
      }
      const now = performance.now();
      const notched =
        e.deltaMode !== 0 ||
        (e.deltaX === 0 && Math.abs(e.wheelDeltaY) >= 120 && e.wheelDeltaY % 120 === 0);
      if (notched && now - lastTrackpadAt > 400) {
        zoomAt(Math.exp(-Math.sign(e.deltaY) * 0.16), e.clientX, e.clientY);
        return;
      }
      lastTrackpadAt = now;
      panByPixels(e.deltaX, e.deltaY);
    },
    { passive: false },
  );

  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement === canvas) {
      lastUnlockedFpMouse = null;
      clearInteractiveHover();
      callbacks.onHoverCreation?.(null, 0, 0, null);
      return;
    }
    lastUnlockedFpMouse = null;
    if (suppressPointerUnlockExit) {
      suppressPointerUnlockExit = false;
      return;
    }
    if (
      fp.active &&
      !document.querySelector("dialog[open]") &&
      document.visibilityState === "visible" &&
      document.hasFocus()
    ) {
      setDragMode("pan");
    }
  });

  canvas.addEventListener("pointerenter", () => {
    lastUnlockedFpMouse = null;
  });

  canvas.addEventListener("pointerleave", () => {
    lastUnlockedFpMouse = null;
  });

  document.addEventListener("mousemove", (e) => {
    if (!fp.active || document.pointerLockElement !== canvas) return;
    fp.goalYaw -= (e.movementX || 0) * 0.0026;
    fp.goalPitch = Math.max(
      FP_MIN_PITCH,
      Math.min(FP_MAX_PITCH, fp.goalPitch - (e.movementY || 0) * 0.0024),
    );
  });

  let pointerGesture = null;
  const activePointers = new Map();
  let multiPrev = null;
  let hadMultiTouch = false;

  function computeTwoPointerSample() {
    const iter = activePointers.values();
    const p1 = iter.next().value;
    const p2 = iter.next().value;
    if (!p1 || !p2) return null;
    const midX = (p1.x + p2.x) * 0.5;
    const midY = (p1.y + p2.y) * 0.5;
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    return { p1, p2, midX, midY, dist, angle };
  }

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  canvas.addEventListener("pointerdown", (e) => {
    chickadeeSystem.unlockAudio?.();
    cancelIntroSweep();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in tests may omit active capture handles
    }

    if (fp.active) {
      if (e.pointerType === "touch") {
        if (!fpTouchLook) {
          fpTouchLook = {
            id: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            moved: false,
          };
        }
        callbacks.onHoverCreation?.(null, e.clientX, e.clientY, null);
        return;
      }

      if (e.button === 0 && document.pointerLockElement !== canvas) {
        requestWalkPointerLock();
      }
      pointerGesture = {
        id: e.pointerId,
        kind: "fp_look",
        button: e.button,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
      };
      return;
    }

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, vx: 0, vy: 0 });

    if (activePointers.size >= 2) {
      hadMultiTouch = true;
      pointerGesture = null;
      multiPrev = computeTwoPointerSample();
      callbacks.onHoverCreation?.(null, e.clientX, e.clientY, null);
      return;
    }

    hadMultiTouch = false;
    multiPrev = null;
    const isOrbit = dragMode === "orbit" || e.button === 2 || e.button === 1 || e.altKey;
    pointerGesture = {
      id: e.pointerId,
      kind: isOrbit ? "orbit" : "pan",
      button: e.button,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
  });

  canvas.addEventListener("pointermove", (e) => {
    if (fp.active) {
      if (fpTouchLook && fpTouchLook.id === e.pointerId) {
        const dx = e.clientX - fpTouchLook.lastX;
        const dy = e.clientY - fpTouchLook.lastY;
        fpTouchLook.lastX = e.clientX;
        fpTouchLook.lastY = e.clientY;
        if (Math.hypot(e.clientX - fpTouchLook.startX, e.clientY - fpTouchLook.startY) > 4) {
          fpTouchLook.moved = true;
        }
        if (fpTouchLook.moved) {
          fp.goalYaw -= dx * 0.0092;
          fp.goalPitch = Math.max(
            FP_MIN_PITCH,
            Math.min(FP_MAX_PITCH, fp.goalPitch - dy * 0.0072),
          );
        }
        return;
      }

      // FPS mouse-look: when pointer-locked, document mousemove handles raw movementX/Y;
      // when unlocked (e.g., right after intro sweep before a click), free mouse motion looks around directly!
      if (document.pointerLockElement === canvas) {
        if (pointerGesture && pointerGesture.kind === "fp_look" && pointerGesture.id === e.pointerId) {
          if (Math.hypot(e.movementX || 0, e.movementY || 0) > 4) {
            pointerGesture.moved = true;
          }
        }
        return;
      }

      if (e.pointerType !== "touch" && !document.querySelector("dialog[open]")) {
        const now = performance.now();
        if (lastUnlockedFpMouse && now - lastUnlockedFpMouse.t < 240) {
          const dx = Math.max(-90, Math.min(90, e.clientX - lastUnlockedFpMouse.x));
          const dy = Math.max(-90, Math.min(90, e.clientY - lastUnlockedFpMouse.y));
          if (dx !== 0 || dy !== 0) {
            if (pointerGesture && pointerGesture.kind === "fp_look" && pointerGesture.id === e.pointerId) {
              if (Math.hypot(e.clientX - pointerGesture.startX, e.clientY - pointerGesture.startY) > 4) {
                pointerGesture.moved = true;
              }
            }
            callbacks.onHoverCreation?.(null, e.clientX, e.clientY, null);
            fp.goalYaw -= dx * 0.0034;
            fp.goalPitch = Math.max(
              FP_MIN_PITCH,
              Math.min(FP_MAX_PITCH, fp.goalPitch - dy * 0.0028),
            );
          }
        }
        lastUnlockedFpMouse = { x: e.clientX, y: e.clientY, t: now };
        canvas.style.cursor = idleCursor();
      }
      return;
    }

    if (activePointers.has(e.pointerId)) {
      const prevPtr = activePointers.get(e.pointerId);
      const stepX = e.clientX - prevPtr.x;
      const stepY = e.clientY - prevPtr.y;
      for (const [id, ptr] of activePointers.entries()) {
        if (id === e.pointerId) {
          ptr.x = e.clientX;
          ptr.y = e.clientY;
          ptr.vx = ptr.vx * 0.35 + stepX * 0.65;
          ptr.vy = ptr.vy * 0.35 + stepY * 0.65;
        } else {
          ptr.vx *= 0.88;
          ptr.vy *= 0.88;
        }
      }
    }

    // 2-finger mobile map gesture: pinch-zoom + 2-finger twist (azimuth) + 2-finger vertical drag (tilt) + midpoint pan
    if (activePointers.size >= 2) {
      pendingHover = null;
      const cur = computeTwoPointerSample();
      if (cur && multiPrev) {
        const dMidX = cur.midX - multiPrev.midX;
        const dMidY = cur.midY - multiPrev.midY;
        const { p1, p2 } = cur;

        const isParallelVerticalTilt =
          p1.vy * p2.vy > 0.25 &&
          Math.abs(p1.vy + p2.vy) > Math.abs(p1.vx + p2.vx) * 1.25 &&
          Math.abs(p1.vy - p2.vy) < Math.abs(p1.vy + p2.vy) * 0.65;

        if (isParallelVerticalTilt) {
          cam.goalEl = Math.max(MIN_EL, Math.min(MAX_EL, cam.goalEl + dMidY * 0.0085));
          cam.goalTy = lowAngleTargetY(cam.goalEl);
          panByPixels(-dMidX * 0.4, 0);
        } else {
          if (multiPrev.dist > 14 && cur.dist > 14) {
            const ratio = cur.dist / multiPrev.dist;
            if (Math.abs(ratio - 1) > 0.002) {
              zoomAt(ratio, cur.midX, cur.midY);
            }
          }
          if (multiPrev.dist > 24 && cur.dist > 24) {
            const dAngle = wrapPi(cur.angle - multiPrev.angle);
            cam.goalAz += dAngle;
          }
          panByPixels(-dMidX, -dMidY);
        }
      }
      multiPrev = cur;
      return;
    }

    if (spotState.mode === "picking" && !pointerGesture && activePointers.size === 0) {
      const g = screenToGround(e.clientX, e.clientY);
      if (g) {
        const snapped = snapToClearMeadowSpot(g[0], g[1], previewPlotRadius);
        spotState.x = snapped[0];
        spotState.z = snapped[1];
        plotMarker.group.position.set(snapped[0], getTerrainHeight(snapped[0], snapped[1]), snapped[1]);
      }
    }

    if (!pointerGesture) {
      if (spotState.mode === "picking") {
        clearInteractiveHover();
        callbacks.onHoverCreation?.(null, e.clientX, e.clientY, null);
        canvas.style.cursor = "crosshair";
        return;
      }
      pendingHover = { x: e.clientX, y: e.clientY };
      return;
    }

    if (pointerGesture.id !== e.pointerId) return;
    const dx = e.clientX - pointerGesture.lastX;
    const dy = e.clientY - pointerGesture.lastY;
    pointerGesture.lastX = e.clientX;
    pointerGesture.lastY = e.clientY;

    if (Math.hypot(e.clientX - pointerGesture.startX, e.clientY - pointerGesture.startY) > 4.5) {
      pointerGesture.moved = true;
      clearInteractiveHover();
    }

    if (!pointerGesture.moved) return;

    if (pointerGesture.kind === "orbit") {
      applyOrbitDelta(dx, dy);
      canvas.style.cursor = "grabbing";
    } else {
      panByPixels(-dx, -dy);
      canvas.style.cursor = "grabbing";
    }
  });

  function pickChickadeeAt(clientX, clientY) {
    if (!chickadeeSystem?.hitMeshes?.length || (fp.active && interiorSystem?.isInside?.())) return null;
    const rect = canvas.getBoundingClientRect();
    const locked = fp.active && document.pointerLockElement === canvas;
    const ndcX = locked ? 0 : ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = locked ? 0 : -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    raycaster.setFromCamera({ x: ndcX, y: ndcY }, fp.active ? fpCamera : camera);
    const hits = raycaster.intersectObjects(chickadeeSystem.hitMeshes, false);
    if (!hits.length) return null;
    const info = chickadeeSystem.getHoverInfo?.(hits[0].object);
    return info ? { info, point: hits[0].point } : null;
  }

  function processPendingHover() {
    if (!pendingHover) return;
    const { x, y } = pendingHover;
    pendingHover = null;
    if (pointerGesture?.moved || activePointers.size >= 2) return;
    if (fp.active && document.pointerLockElement === canvas) return;

    const birdHit = pickChickadeeAt(x, y);
    if (birdHit) {
      clearInteractiveHover();
      callbacks.onHoverCreation?.(birdHit.info, x, y, null);
      canvas.style.cursor = "pointer";
      return;
    }

    const iHit = pickInteractiveAt(x, y);
    if (iHit) {
      if (hoveredInteractiveEnt && hoveredInteractiveEnt !== iHit.ent) {
        hoveredInteractiveEnt.interactive?.setHovered?.(null);
      }
      hoveredInteractiveEnt = iHit.ent;
      hoveredInteractiveEnt.interactive?.setHovered?.(iHit.action);
      const reading = liveFeedsById[iHit.ent.id] || null;
      callbacks.onHoverCreation?.(iHit.ent.data, x, y, reading);
      canvas.style.cursor = "pointer";
      return;
    }

    if (hoveredInteractiveEnt) {
      hoveredInteractiveEnt.interactive?.setHovered?.(null);
      hoveredInteractiveEnt = null;
    }
    const hovered = pickCreationAt(x, y);
    const reading = hovered && hovered.id !== "__city_sign__" ? liveFeedsById[hovered.id] || null : null;
    callbacks.onHoverCreation?.(hovered ? hovered.data : null, x, y, reading);
    canvas.style.cursor = hovered ? "pointer" : idleCursor();
  }

  const handleFirstPersonTap = (clientX, clientY) => {
    const birdHit = pickChickadeeAt(clientX, clientY);
    if (birdHit) {
      chickadeeSystem.unlockAudio?.();
      chickadeeSystem.triggerChirpNear?.(birdHit.point);
      callbacks.onSelectCreation?.(birdHit.info, null);
      return;
    }
    const iHit = pickInteractiveAt(clientX, clientY);
    if (iHit) {
      highlightedId = iHit.ent.id;
      const msg = iHit.ent.interactive?.trigger?.(iHit.action);
      if (msg) {
        callbacks.onInteractiveEvent?.(iHit.ent.data, msg);
      } else {
        callbacks.onSelectCreation?.(iHit.ent.data, liveFeedsById[iHit.ent.id] || null);
      }
      return;
    }
    const picked = pickCreationAt(clientX, clientY);
    if (picked) {
      if (picked.id !== "__city_sign__") {
        highlightedId = picked.id;
      }
      picked.interactive?.onInspectFocus?.();
      callbacks.onSelectCreation?.(picked.data, liveFeedsById[picked.id] || null);
    }
  };

  const endGesture = (e) => {
    if (fp.active) {
      if (fpTouchLook && fpTouchLook.id === e.pointerId) {
        const wasTap = !fpTouchLook.moved && e.type === "pointerup";
        fpTouchLook = null;
        if (wasTap) handleFirstPersonTap(e.clientX, e.clientY);
        return;
      }
      if (pointerGesture && pointerGesture.id === e.pointerId) {
        const wasClickFp = !pointerGesture.moved && pointerGesture.button === 0 && e.type === "pointerup";
        pointerGesture = null;
        canvas.style.cursor = idleCursor();
        if (wasClickFp) {
          const locked = document.pointerLockElement === canvas;
          const tapX = locked ? (canvas.clientWidth || window.innerWidth) * 0.5 : e.clientX;
          const tapY = locked ? (canvas.clientHeight || window.innerHeight) * 0.5 : e.clientY;
          handleFirstPersonTap(tapX, tapY);
        }
      }
      return;
    }

    activePointers.delete(e.pointerId);

    if (activePointers.size >= 2) {
      multiPrev = computeTwoPointerSample();
      return;
    }

    if (activePointers.size === 1) {
      multiPrev = null;
      const [remId, remPos] = activePointers.entries().next().value;
      pointerGesture = {
        id: remId,
        kind: dragMode === "orbit" ? "orbit" : "pan",
        button: 0,
        startX: remPos.x,
        startY: remPos.y,
        lastX: remPos.x,
        lastY: remPos.y,
        moved: true,
      };
      return;
    }

    multiPrev = null;
    const finishedMulti = hadMultiTouch;
    hadMultiTouch = false;

    if (!pointerGesture || pointerGesture.id !== e.pointerId) {
      pointerGesture = null;
      canvas.style.cursor = idleCursor();
      return;
    }

    const wasClick = !finishedMulti && !pointerGesture.moved && pointerGesture.button === 0;
    pointerGesture = null;
    canvas.style.cursor = idleCursor();

    if (wasClick) {
      if (spotState.mode === "picking" || spotState.mode === "staked") {
        const pickedExisting = spotState.mode === "staked" ? pickCreationAt(e.clientX, e.clientY) : null;
        if (!pickedExisting) {
          const g = screenToGround(e.clientX, e.clientY);
          if (g) {
            const [sx, sz] = snapToClearMeadowSpot(g[0], g[1], previewPlotRadius);
            spotState.x = sx;
            spotState.z = sz;
            plotMarker.group.position.set(sx, getTerrainHeight(sx, sz), sz);
            callbacks.onPickGroundSpot?.(sx, sz);
          }
          return;
        }
      }

      if (spotState.mode === "hidden") {
        const birdHit = pickChickadeeAt(e.clientX, e.clientY);
        if (birdHit) {
          chickadeeSystem.unlockAudio?.();
          chickadeeSystem.triggerChirpNear?.(birdHit.point);
          callbacks.onSelectCreation?.(birdHit.info, null);
          return;
        }
        const iHit = pickInteractiveAt(e.clientX, e.clientY);
        if (iHit) {
          highlightedId = iHit.ent.id;
          if (
            Math.hypot(cam.goalTx - iHit.ent.x, cam.goalTz - iHit.ent.z) > 10.5 ||
            cam.goalZoom < 1.38
          ) {
            focusOn(iHit.ent.x, iHit.ent.z, Math.max(1.88, cam.goalZoom));
          }
          const msg = iHit.ent.interactive?.trigger?.(iHit.action);
          if (msg) {
            callbacks.onInteractiveEvent?.(iHit.ent.data, msg);
          } else {
            callbacks.onSelectCreation?.(iHit.ent.data, liveFeedsById[iHit.ent.id] || null);
          }
          return;
        }
      }

      const picked = pickCreationAt(e.clientX, e.clientY);
      if (picked) {
        if (picked.id !== "__city_sign__") {
          highlightedId = picked.id;
        }
        const scaleCls = picked.data?.scaleClass;
        let targetZoom =
          scaleCls === "colossal" ? 0.86 : scaleCls === "large" ? 1.28 : scaleCls === "tiny" ? 2.0 : 1.55;
        if (picked.interactive) {
          targetZoom = Math.max(1.88, targetZoom);
          picked.interactive.onInspectFocus?.();
        }
        focusOn(picked.x, picked.z, targetZoom);
        callbacks.onSelectCreation?.(picked.data, liveFeedsById[picked.id] || null);
      }
    }
  };
  canvas.addEventListener("pointerup", endGesture);
  canvas.addEventListener("pointercancel", endGesture);
  canvas.addEventListener("lostpointercapture", endGesture);
  canvas.addEventListener("pointerleave", clearInteractiveHover);

  const isKeyDown = (...tokens) => tokens.some((tk) => pressedKeys.has(tk));

  window.addEventListener("blur", () => {
    pressedKeys.clear();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") {
      pressedKeys.clear();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code) pressedKeys.delete(e.code);
    if (e.key) pressedKeys.delete(String(e.key).toLowerCase());
  });

  function isEditableOrDialogElement(el) {
    if (!el || typeof el !== "object") return false;
    if (el.isContentEditable) return true;
    const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (typeof el.closest === "function" && el.closest("dialog[open]")) return true;
    return false;
  }

  function isKeyboardBlockedByUi(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return true;
    if (isEditableOrDialogElement(e.target)) return true;
    if (isEditableOrDialogElement(document.activeElement)) return true;
    if (document.querySelector?.("dialog[open]")) return true;
    return false;
  }

  window.addEventListener("keydown", (e) => {
    if (isKeyboardBlockedByUi(e)) return;

    const lowerKey = e.key ? String(e.key).toLowerCase() : "";

    if (!e.repeat && (e.code === "KeyE" || lowerKey === "e")) {
      if (triggerActiveInteraction()) {
        e.preventDefault();
      }
      return;
    }

    if (
      !e.repeat &&
      ((fp.active && (e.code === "KeyQ" || lowerKey === "q")) ||
        e.code === "KeyG" ||
        lowerKey === "g")
    ) {
      e.preventDefault();
      triggerLocalWave();
      return;
    }

    if (fp.active) {
      if (e.code === "Space" && e.target?.matches?.("button, a")) return;

      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat && interiorSystem.isRiding()) {
          hopOffCurrentVehicle();
          return;
        }
        if (!e.repeat && interiorSystem.isSitting()) {
          const wake = interiorSystem.standUp();
          if (wake?.ok && wake.pose) {
            if (wake.pose.isInterior) {
              fp.localX = wake.pose.x;
              fp.localY = 0;
              fp.localZ = wake.pose.z;
            } else {
              fp.x = wake.pose.x;
              fp.z = wake.pose.z;
            }
          }
          refreshInteractionTarget();
          return;
        }
        if (fp.jumpY <= 0.002 || fp.isSwimming) {
          fp.jumpVy = fp.isSwimming ? 6.2 : 5.2;
        }
      }

      if (e.code) pressedKeys.add(e.code);
      if (lowerKey) pressedKeys.add(lowerKey);

      if (
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight"
      ) {
        e.preventDefault();
      }
      return;
    }

    if (
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown" ||
      lowerKey === "a" ||
      lowerKey === "d" ||
      lowerKey === "w" ||
      lowerKey === "s" ||
      lowerKey === "q" ||
      lowerKey === "e"
    ) {
      cancelIntroSweep();
    }
    const step = 7 / Math.max(0.5, cam.zoom);
    if (e.key === "ArrowLeft" || lowerKey === "a") cam.goalTx -= step;
    else if (e.key === "ArrowRight" || lowerKey === "d") cam.goalTx += step;
    else if (e.key === "ArrowUp" || lowerKey === "w") cam.goalTz -= step;
    else if (e.key === "ArrowDown" || lowerKey === "s") cam.goalTz += step;
    else if (lowerKey === "q") cam.goalAz -= 0.14;
    else if (lowerKey === "e") cam.goalAz += 0.14;
    clampTarget();
  });

  function focusOn(x, z, zoom = 1.45) {
    cancelIntroSweep();
    cam.goalTx = x;
    cam.goalTz = z;
    cam.goalZoom = zoom;
    clampTarget();
  }

  function setCameraPose({ tx, tz, zoom, az, el, ty, instant = true } = {}) {
    cancelIntroSweep();
    if (fp.active) exitFirstPerson(false);
    if (typeof tx === "number") cam.goalTx = tx;
    if (typeof tz === "number") cam.goalTz = tz;
    if (typeof zoom === "number") cam.goalZoom = Math.min(3.4, Math.max(0.22, zoom));
    if (typeof az === "number") cam.goalAz = az;
    if (typeof el === "number") cam.goalEl = Math.max(MIN_EL, Math.min(MAX_EL, el));
    cam.goalTy = typeof ty === "number" ? ty : lowAngleTargetY(cam.goalEl);
    clampTarget();
    if (instant) {
      cam.tx = cam.goalTx;
      cam.ty = cam.goalTy;
      cam.tz = cam.goalTz;
      cam.zoom = cam.goalZoom;
      cam.az = cam.goalAz;
      cam.el = cam.goalEl;
    }
  }

  function focusCreationById(id) {
    const ent = ensureCreationBuilt(id);
    if (!ent) return;
    highlightedId = id;
    ent.triggerEyeSpinFlourish?.();
    if (fp.active) {
      if (interiorSystem.isInside()) {
        exitCurrentBuilding();
      }
      if (interiorSystem.isRiding()) {
        hopOffCurrentVehicle();
      }
      if (interiorSystem.isSitting()) {
        interiorSystem.standUp();
      }
      const stand = Math.max(7.5, (ent.footprintRadius || 3.4) + 5.0);
      placeFirstPersonNear(ent.x, ent.z, fp.yaw, stand, ent.topY);
      refreshInteractionTarget();
      return;
    }
    const altOffset = ent.y > 1 ? ent.y / Math.max(0.35, Math.tan(cam.el)) : 0;
    const projX = ent.x - Math.sin(cam.az) * altOffset;
    const projZ = ent.z - Math.cos(cam.az) * altOffset;
    const scaleCls = ent.data?.scaleClass;
    let zoom =
      ent.y > 4
        ? 1.22
        : scaleCls === "colossal"
          ? 0.86
          : scaleCls === "large"
            ? 1.28
            : scaleCls === "tiny"
              ? 2.05
              : 1.62;
    if (ent.interactive) {
      zoom = Math.max(1.88, zoom);
      ent.interactive.onInspectFocus?.();
    }
    focusOn(projX, projZ, zoom);
  }

  function handleResize() {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activeMaxDpr));
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.left = -BASE_FRUSTUM * aspect;
    camera.right = BASE_FRUSTUM * aspect;
    camera.top = BASE_FRUSTUM;
    camera.bottom = -BASE_FRUSTUM;
    camera.updateProjectionMatrix();
    fpCamera.aspect = aspect;
    if (!introSweep.usingFpCam) {
      fpCamera.fov = aspect < 0.8 ? 72 : 62;
    }
    fpCamera.updateProjectionMatrix();
    if (composer && usePostProcessing) {
      composer.setSize(w, h);
      gtaoPass?.setSize(w, h);
      bloomPass?.setSize?.(w, h);
      smaaPass?.setSize(w, h);
      syncComposerCamera(fp.active || introSweep.usingFpCam ? fpCamera : camera);
    }
    if (ogMode && currentWorld) {
      frameActiveWorldForOg();
    }
  }
  window.addEventListener("resize", handleResize);

  const lightUp = new THREE.Vector3(0, 1, 0);
  const lightDir = SUN_OFFSET.clone().normalize();
  const lightRight = new THREE.Vector3().crossVectors(lightUp, lightDir).normalize();
  const lightOrthoUp = new THREE.Vector3().crossVectors(lightDir, lightRight).normalize();
  const tmpSunFocus = new THREE.Vector3();
  const tmpSunSnapped = new THREE.Vector3();

  function updateTexelSnappedSun(tx, tz) {
    const texelSize = (SHADOW_HALF * 2) / SHADOW_RES;
    tmpSunFocus.set(tx, 0, tz);
    const projR = Math.round(tmpSunFocus.dot(lightRight) / texelSize) * texelSize;
    const projU = Math.round(tmpSunFocus.dot(lightOrthoUp) / texelSize) * texelSize;
    const projD = tmpSunFocus.dot(lightDir);

    tmpSunSnapped
      .set(0, 0, 0)
      .addScaledVector(lightRight, projR)
      .addScaledVector(lightOrthoUp, projU)
      .addScaledVector(lightDir, projD);

    sun.target.position.copy(tmpSunSnapped);
    sun.position.copy(tmpSunSnapped).add(SUN_OFFSET);
    sun.target.updateMatrixWorld();
  }

  let lastNow = performance.now();
  let bootWaitElapsed = 0;
  let lastReportedAz = NaN;
  let lastReportedHome = null;
  let frameTick = 0;
  let govFrameCount = 0;
  let govFrameMsAccum = 0;
  const simCtx = {
    vehicles: cachedVehicles,
    buildings: cachedBuildings,
    focusX: 0,
    focusZ: 0,
    frameTick: 0,
  };

  function animate(now) {
    const scheduleNextFrame = () => {
      if (isSoftwareGpu) {
        setTimeout(() => requestAnimationFrame(animate), 65);
      } else {
        requestAnimationFrame(animate);
      }
    };
    if (!ogMode && document.visibilityState === "hidden") {
      lastNow = now;
      scheduleNextFrame();
      return;
    }

    const rawDeltaMs = now - lastNow;
    const dt = Math.min(0.05, Math.max(0.001, rawDeltaMs / 1000));
    lastNow = now;
    const t = now * 0.001;
    frameTick = (frameTick + 1) | 0;

    if (waveTimer > 0) {
      waveTimer = Math.max(0, waveTimer - dt);
    }
    if (pressedKeys.size > 0 && document.querySelector?.("dialog[open]")) {
      pressedKeys.clear();
    }

    // Dynamic quality governor: step down heavy post-FX / high-DPI on struggling laptops
    if (!ogMode && !isStreamingCreations && currentWorld && rawDeltaMs > 4 && rawDeltaMs < 240) {
      govFrameCount++;
      govFrameMsAccum += rawDeltaMs;
      if (govFrameCount >= 75) {
        const avgMs = govFrameMsAccum / govFrameCount;
        govFrameCount = 0;
        govFrameMsAccum = 0;
        if (usePostProcessing && avgMs > 26.5) {
          usePostProcessing = false;
        } else if (!usePostProcessing && activeMaxDpr > 1.25 && avgMs > 29.0) {
          activeMaxDpr = 1.25;
          handleResize();
        }
      }
    }

    grassUniforms.uTime.value = t;
    simTimeSeconds += dt;

    // Tick player potion buffs
    if (fp.buffs.swiftSec > 0) fp.buffs.swiftSec = Math.max(0, fp.buffs.swiftSec - dt);
    if (fp.buffs.swimSec > 0) fp.buffs.swimSec = Math.max(0, fp.buffs.swimSec - dt);
    if (fp.buffs.luckSec > 0) fp.buffs.luckSec = Math.max(0, fp.buffs.luckSec - dt);
    if (fp.buffs.warmthSec > 0) fp.buffs.warmthSec = Math.max(0, fp.buffs.warmthSec - dt);

    // Day/Night & Weather simulation
    const dayNight = getDayNightState(simTimeSeconds + timeOverrideOffset);
    const { thunderTriggered } = stepWeatherState(weatherState, simTimeSeconds, dt);
    if (thunderTriggered && !ogMode) {
      playThunderSound();
    }
    if (weatherState.kind !== prevWeatherKind || weatherState.iceCubesActive !== prevIceActive) {
      if (weatherState.iceCubesActive && !prevIceActive) {
        pushTribeEvent("Rare 1% snow event: ice cubes are falling from the sky! Seek shelter!", true);
      } else if (weatherState.kind !== prevWeatherKind) {
        if (weatherState.kind === "thunderstorm") {
          pushTribeEvent("A thunderstorm has rolled into the pine valley — cabins & caves offer shelter.", true);
        } else if (weatherState.kind === "snow") {
          pushTribeEvent("Snowflakes begin drifting over the pine ridge.", false);
        } else if (weatherState.kind === "rain") {
          pushTribeEvent("Gentle rain waters the pine forest.", false);
        } else {
          pushTribeEvent("The skies clear above the valley.", false);
        }
      }
      prevWeatherKind = weatherState.kind;
      prevIceActive = weatherState.iceCubesActive;
    }

    const stormDim =
      weatherState.kind === "thunderstorm"
        ? 0.55
        : weatherState.kind === "rain"
          ? 0.32
          : weatherState.kind === "snow"
            ? 0.2
            : 0;
    const preInside = interiorSystem.isInside();
    const shelterInfo = getShelterInfoAt(fp.x, fp.z, preInside);

    if (!preInside) {
      sun.color.setHex(dayNight.lightColorHex);
      sun.intensity = dayNight.sunIntensity * (1 - stormDim * 0.45) + weatherState.lightningFlash * 1.45;
      hemi.color.setHex(dayNight.hemiSkyHex);
      hemi.groundColor.setHex(dayNight.hemiGroundHex);
      hemi.intensity = dayNight.hemiIntensity * (1 - stormDim * 0.25) + weatherState.lightningFlash * 0.6;
    }
    skyBgColor.setHex(dayNight.fogHex);
    if (stormDim > 0) {
      skyBgColor.lerp(new THREE.Color(weatherState.kind === "snow" ? 0xcad6e2 : 0x5c6d7e), stormDim * 0.55);
    }
    if (scene.fog) {
      scene.fog.color.copy(skyBgColor);
      scene.fog.near = weatherState.kind === "clear" ? 115 : 58;
      scene.fog.far = weatherState.kind === "clear" ? 360 : 225;
    }
    if (skyDome?.material?.uniforms) {
      skyDome.material.uniforms.uSunDir.value
        .set(dayNight.sunDir[0], dayNight.sunDir[1], dayNight.sunDir[2])
        .normalize();
      skyDome.material.uniforms.uTopColor.value.setHex(dayNight.skyTopHex);
      skyDome.material.uniforms.uHorizonColor.value.setHex(dayNight.skyHorizonHex);
      skyDome.material.uniforms.uStarAlpha.value = dayNight.starAlpha;
      skyDome.material.uniforms.uStormDim.value = stormDim;
      skyDome.material.uniforms.uLightning.value = weatherState.lightningFlash;
    }

    citySignboard.stepCount(dt, !introSweep.active || introSweep.elapsed >= 0.24);
    grassUniforms.uNight.value = dayNight.nightWeight;
    waterfallSystem.step(dt, t, dayNight.nightWeight);
    if (!ogMode && !prefersReducedMotion) {
      chickadeeSystem.step(dt, t);
    }
    forestTreeCtrl.step(dt);

    // 1. Step all world entities (vehicles, contraptions, landmarks) & villagers FIRST
    // so passenger riding poses, doorway beacons, and remote peers lock onto exact frame-t transforms!
    const preFocusX = fp.active ? fp.x : cam.tx;
    const preFocusZ = fp.active ? fp.z : cam.tz;
    const preActiveAz = fp.active ? fp.yaw : cam.az;
    const preViewerPos = fp.active && !preInside ? fp : null;

    weatherFx.step({
      dt,
      t,
      focusX: preFocusX,
      focusZ: preFocusZ,
      weatherKind: weatherState.kind,
      iceCubesActive: weatherState.iceCubesActive,
      isNight: dayNight.isNight,
      torchGlowFactor: dayNight.torchGlowFactor,
      sheltered: shelterInfo.sheltered,
    });
    torchSystem.update(preFocusX, preFocusZ, t, dayNight.torchGlowFactor);

    rebuildSceneListsIfNeeded();
    simCtx.vehicles = cachedVehicles;
    simCtx.buildings = cachedBuildings;
    simCtx.focusX = preFocusX;
    simCtx.focusZ = preFocusZ;
    simCtx.frameTick = frameTick;
    simCtx.isNight = dayNight.isNight;
    simCtx.forestTrees = forestTreeCtrl;
    simCtx.onEvent = (msg) => pushTribeEvent(msg, false);

    // Daily Hunter Assignment (strictly 1 hunter/day), Night Feast (75%/10%/15%), Dock Fisher Haul (90%)
    const activeHunter = assignDailyHunter(cachedVillagers, dayNight.dayNumber);
    tribeState.dailyHunterName = activeHunter ? activeHunter.name : null;

    if (dayNight.isNight && tribeState.lastFeastDay < dayNight.dayNumber) {
      tribeState.lastFeastDay = dayNight.dayNumber;
      const feast = resolveNightFeast();
      tribeState.food += feast.foodGain;
      tribeState.lastFeastLabel = feast.label;
      tribeState.lastFeastOutcome = feast.outcome;
      pushTribeEvent(feast.detail, true);
    }
    if (!dayNight.isNight && dayNight.hour >= 10 && tribeState.lastFisherDeliveryDay < dayNight.dayNumber) {
      tribeState.lastFisherDeliveryDay = dayNight.dayNumber;
      const haul = resolveFisherDayDelivery();
      tribeState.food += haul.foodGain;
      tribeState.lastFisherDetail = haul.detail;
      pushTribeEvent(haul.detail, false);
    }
    if (!ogMode && simTimeSeconds >= nextAnimalBreedAt) {
      nextAnimalBreedAt = simTimeSeconds + 46;
      spawnReproducedWoodlandAnimal();
    }
    if (!ogMode && simTimeSeconds >= nextVillagerLifeAt) {
      nextVillagerLifeAt = simTimeSeconds + 56;
      spawnReproducedChildVillager();
    }
    if (!ogMode && simTimeSeconds >= nextAgingTickAt) {
      nextAgingTickAt = simTimeSeconds + 85;
      advanceVillagerSocialLifecycle();
    }

    for (let i = 0; i < cachedAllEntities.length; i++) {
      cachedAllEntities[i].step(
        dt,
        t,
        cachedAllEntities,
        cachedPonds,
        preActiveAz,
        preViewerPos,
        simCtx,
      );
    }

    // Global Solid-Body Vehicle Clash Solver & Self-Restoration Pass (before villagers & riding poses!)
    if (cachedVehicles.length > 0) {
      stepWorldVehiclePhysicsPass({
        dt,
        t,
        vehicleEntities: cachedVehicles,
        buildingEntities: cachedBuildings,
        pondProps: cachedPonds,
        allEntities: cachedAllEntities,
        citySignPos: CITY_SIGN_POS,
        clampPointToIslandFn: clampPointToIsland,
        onTrafficIncident: !ogMode ? callbacks.onTrafficIncident : null,
      });
    }

    for (let i = 1; i < cachedVillagerObstacles.length; i++) {
      const obs = cachedVillagerObstacles[i];
      if (obs.ent && !obs.ent.staticRootFrozen) {
        obs.x = obs.ent.x;
        obs.z = obs.ent.z;
      }
    }

    for (let i = 0; i < cachedVillagers.length; i++) {
      cachedVillagers[i].step(
        dt,
        t,
        cachedVehicles,
        cachedPonds,
        cachedVillagers,
        cachedVillagerObstacles,
        simCtx,
      );
    }

    // 2. Gather first-person movement inputs & step interiors/transit system
    let inFwd = 0;
    let inRight = 0;
    let sprint = false;
    if (fp.active) {
      inFwd = fpJoystick.fwd;
      inRight = fpJoystick.right;
      if (isKeyDown("KeyW", "w", "ArrowUp", "arrowup")) inFwd += 1;
      if (isKeyDown("KeyS", "s", "ArrowDown", "arrowdown")) inFwd -= 1;
      if (isKeyDown("KeyD", "d")) inRight += 1;
      if (isKeyDown("KeyA", "a")) inRight -= 1;
      sprint = isKeyDown("ShiftLeft", "ShiftRight", "shift");

      if (interiorSystem.isSitting()) {
        const wake = interiorSystem.handleMovementWake(
          Math.hypot(inFwd, inRight),
          fp.jumpY > 0.02 || fp.jumpVy > 0,
        );
        if (wake?.ok && wake.pose) {
          if (wake.pose.isInterior) {
            fp.localX = wake.pose.x;
            fp.localY = 0;
            fp.localZ = wake.pose.z;
          } else {
            fp.x = wake.pose.x;
            fp.z = wake.pose.z;
          }
        }
      }
    }

    if (!ogMode) {
      interiorSystem.step(
        dt,
        t,
        fp.active ? { inFwd, inRight, jumping: fp.jumpY > 0.02 } : null,
      );
    }

    const reportFpCameraChange = (txVal, tzVal) => {
      const azDeltaFromHome = wrapPi(fp.yaw - HOME_AZ);
      if (
        callbacks.onCameraChange &&
        (Number.isNaN(lastReportedAz) ||
          Math.abs(fp.yaw - lastReportedAz) > 0.004 ||
          lastReportedHome !== false)
      ) {
        lastReportedAz = fp.yaw;
        lastReportedHome = false;
        callbacks.onCameraChange({
          az: fp.yaw,
          el: fp.pitch,
          zoom: 1,
          tx: txVal,
          tz: tzVal,
          azDeltaFromHome,
          isHome: false,
          fpActive: true,
        });
      }
    };

    // 3. Update active camera (Walk / Ride / Interior / Seated / Aerial) & local embodied character
    if (fp.active) {
      const turnRate = 1.95;
      if (isKeyDown("ArrowLeft", "arrowleft")) {
        fp.goalYaw += turnRate * dt;
      }
      if (isKeyDown("ArrowRight", "arrowright")) {
        fp.goalYaw -= turnRate * dt;
      }
      if (isKeyDown("PageUp", "pageup")) {
        fp.goalPitch = Math.min(FP_MAX_PITCH, fp.goalPitch + 1.15 * dt);
      }
      if (isKeyDown("PageDown", "pagedown")) {
        fp.goalPitch = Math.max(FP_MIN_PITCH, fp.goalPitch - 1.15 * dt);
      }

      const lookDamp = 1 - Math.exp(-dt * 20);
      const rideState = interiorSystem.isRiding() ? interiorSystem.getRidingState() : null;
      const rPose = rideState
        ? interiorSystem.computePassengerPose(rideState.rideId, rideState.seat)
        : null;

      if (rideState && !rPose) {
        hopOffCurrentVehicle();
      }

      if (rPose) {
        if (rPose.deltaYaw) {
          fp.yaw += rPose.deltaYaw;
          fp.goalYaw += rPose.deltaYaw;
        }
        fp.yaw += (fp.goalYaw - fp.yaw) * lookDamp;
        fp.pitch += (fp.goalPitch - fp.pitch) * lookDamp;

        fp.x = rPose.x;
        fp.z = rPose.z;
        fp.feetY = rPose.y;
        fp.y = rPose.eyeY;
        fp.vx = 0;
        fp.vz = 0;
        fp.jumpY = 0;
        fp.jumpVy = 0;
        fp.horizSpeed = 0;
        fp.sprinting = false;

        fpCamera.position.set(rPose.eyeX, rPose.eyeY, rPose.eyeZ);
        fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
        fpCamera.updateMatrixWorld();

        skyDome.visible = true;
        skyDome.position.set(rPose.x, 0, rPose.z);
        oceanMesh.position.set(rPose.x, -0.56, rPose.z);
        grassUniforms.uFocusXZ.value.set(rPose.x, rPose.z);
        grassUniforms.uHorizonRange.value.set(96, 238);
        updateTexelSnappedSun(
          rPose.x - Math.sin(fp.yaw) * 18,
          rPose.z - Math.cos(fp.yaw) * 18,
        );
        reportFpCameraChange(rPose.x, rPose.z);

        localAvatarRig.root.visible = !ogMode;
        localAvatarRig.root.position.set(
          rPose.x,
          Math.min(rPose.y, rPose.eyeY - 1.24),
          rPose.z,
        );
        localAvatarRig.applyPose({
          dt,
          t,
          yaw: fp.yaw,
          pitch: fp.pitch,
          speed: 0,
          anim: "ride",
          jumpY: 0,
          waveTimer,
          isFirstPerson: true,
        });
      } else if (interiorSystem.isInside()) {
        fp.yaw += (fp.goalYaw - fp.yaw) * lookDamp;
        fp.pitch += (fp.goalPitch - fp.pitch) * lookDamp;

        sun.intensity = 0.28;
        hemi.intensity = 0.68;
        skyDome.visible = true;
        skyDome.position.set(INTERIOR_ORIGIN.x, INTERIOR_ORIGIN.y - 12, INTERIOR_ORIGIN.z);

        const sPose = interiorSystem.isSitting() ? interiorSystem.getSeatPose() : null;
        if (sPose) {
          fp.localX = sPose.x;
          fp.localY = sPose.y;
          fp.localZ = sPose.z;
          fp.vx = 0;
          fp.vz = 0;
          fp.jumpY = 0;
          fp.jumpVy = 0;
          fp.horizSpeed = 0;
          fp.sprinting = false;
          fp.y = sPose.worldEyeY;

          fpCamera.position.set(sPose.worldX, sPose.worldEyeY, sPose.worldZ);
          fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
          fpCamera.updateMatrixWorld();

          localAvatarRig.root.visible = !ogMode;
          localAvatarRig.root.position.set(
            sPose.worldX,
            Math.min(sPose.worldY, sPose.worldEyeY - 1.24),
            sPose.worldZ,
          );
          localAvatarRig.applyPose({
            dt,
            t,
            yaw: fp.yaw,
            pitch: fp.pitch,
            speed: 0,
            anim: "sit",
            jumpY: 0,
            waveTimer,
            isFirstPerson: true,
          });
        } else {
          const maxSpeed = sprint ? 6.8 : 4.6;
          const fwdX = -Math.sin(fp.yaw);
          const fwdZ = -Math.cos(fp.yaw);
          const rightX = Math.cos(fp.yaw);
          const rightZ = -Math.sin(fp.yaw);

          let wishVx = 0;
          let wishVz = 0;
          const inMag = Math.hypot(inFwd, inRight);
          if (inMag > 0.02) {
            const scale = Math.min(1, inMag) / inMag;
            const nf = inFwd * scale;
            const nr = inRight * scale;
            wishVx = (fwdX * nf + rightX * nr) * maxSpeed;
            wishVz = (fwdZ * nf + rightZ * nr) * maxSpeed;
          }

          const velDamp = 1 - Math.exp(-dt * 14);
          fp.vx += (wishVx - fp.vx) * velDamp;
          fp.vz += (wishVz - fp.vz) * velDamp;

          const prevLX = fp.localX;
          const prevLZ = fp.localZ;
          const [nx, nz] = interiorSystem.resolveInteriorWalkPosition(
            fp.localX + fp.vx * dt,
            fp.localZ + fp.vz * dt,
          );
          fp.localX = nx;
          fp.localZ = nz;

          if (fp.jumpY > 0 || fp.jumpVy > 0) {
            fp.jumpY += fp.jumpVy * dt;
            fp.jumpVy -= 15.5 * dt;
            if (fp.jumpY <= 0) {
              fp.jumpY = 0;
              fp.jumpVy = 0;
            }
          }

          const floorY = interiorSystem.getInteriorFloorHeight?.(fp.localX, fp.localZ) || 0;
          fp.localY = floorY + fp.jumpY;

          const horizSpeed = Math.hypot(fp.localX - prevLX, fp.localZ - prevLZ) / Math.max(0.001, dt);
          fp.horizSpeed = horizSpeed;
          fp.sprinting = sprint && horizSpeed > 5.4;

          const bobBlend = prefersReducedMotion || fp.jumpY > 0.02 ? 0 : Math.min(1, horizSpeed / 4.4);
          if (bobBlend > 0.02) {
            fp.bobPhase += dt * (7.0 + horizSpeed * 0.5);
          }
          const bobY = Math.sin(fp.bobPhase * 2) * 0.032 * bobBlend;
          const swayX = Math.cos(fp.bobPhase) * 0.014 * bobBlend;

          const worldX = INTERIOR_ORIGIN.x + fp.localX;
          const worldZ = INTERIOR_ORIGIN.z + fp.localZ;
          const worldFeetY = INTERIOR_ORIGIN.y + fp.localY;
          fp.y = worldFeetY + FP_EYE_HEIGHT + bobY;

          fpCamera.position.set(worldX + rightX * swayX, fp.y, worldZ + rightZ * swayX);
          fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
          fpCamera.updateMatrixWorld();

          const indoorAnim =
            fp.jumpY > 0.03
              ? "jump"
              : fp.sprinting
                ? "run"
                : horizSpeed > 0.35
                  ? "walk"
                  : waveTimer > 0
                    ? "wave"
                    : "idle";

          localAvatarRig.root.visible = !ogMode;
          localAvatarRig.root.position.set(worldX, worldFeetY, worldZ);
          localAvatarRig.applyPose({
            dt,
            t,
            yaw: fp.yaw,
            pitch: fp.pitch,
            speed: horizSpeed,
            anim: indoorAnim,
            jumpY: fp.jumpY,
            waveTimer,
            isFirstPerson: true,
          });
        }
        reportFpCameraChange(fp.x, fp.z);
      } else if (interiorSystem.isSitting()) {
        fp.yaw += (fp.goalYaw - fp.yaw) * lookDamp;
        fp.pitch += (fp.goalPitch - fp.pitch) * lookDamp;

        const sPose = interiorSystem.getSeatPose();
        const gY = getIslandGroundHeight(sPose.x, sPose.z);
        const seatWorldY = gY + sPose.y;
        const eyeWorldY = gY + sPose.eyeY;

        fp.x = sPose.x;
        fp.z = sPose.z;
        fp.feetY = seatWorldY;
        fp.y = eyeWorldY;
        fp.vx = 0;
        fp.vz = 0;
        fp.jumpY = 0;
        fp.jumpVy = 0;
        fp.horizSpeed = 0;
        fp.sprinting = false;

        fpCamera.position.set(sPose.x, eyeWorldY, sPose.z);
        fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
        fpCamera.updateMatrixWorld();

        skyDome.visible = true;
        skyDome.position.set(fp.x, 0, fp.z);
        oceanMesh.position.set(fp.x, -0.56, fp.z);
        grassUniforms.uFocusXZ.value.set(fp.x, fp.z);
        grassUniforms.uHorizonRange.value.set(96, 238);
        updateTexelSnappedSun(
          fp.x - Math.sin(fp.yaw) * 18,
          fp.z - Math.cos(fp.yaw) * 18,
        );
        reportFpCameraChange(fp.x, fp.z);

        localAvatarRig.root.visible = !ogMode;
        localAvatarRig.root.position.set(
          sPose.x,
          Math.min(seatWorldY, eyeWorldY - 1.24),
          sPose.z,
        );
        localAvatarRig.applyPose({
          dt,
          t,
          yaw: fp.yaw,
          pitch: fp.pitch,
          speed: 0,
          anim: "sit",
          jumpY: 0,
          waveTimer,
          isFirstPerson: true,
        });
      } else {
        fp.yaw += (fp.goalYaw - fp.yaw) * lookDamp;
        fp.pitch += (fp.goalPitch - fp.pitch) * lookDamp;

        const waterBefore = getWaterStateAt(fp.x, fp.z);
        const isSwimmingNow = Boolean(waterBefore.inWater && fp.jumpY < 0.45);
        const swiftMul = fp.buffs.swiftSec > 0 ? 1.38 : 1.0;
        const swimMul = isSwimmingNow ? (fp.buffs.swimSec > 0 ? 1.25 : 0.78) : 1.0;
        const maxSpeed = (sprint ? 9.6 : 5.8) * swiftMul * swimMul;
        const fwdX = -Math.sin(fp.yaw);
        const fwdZ = -Math.cos(fp.yaw);
        const rightX = Math.cos(fp.yaw);
        const rightZ = -Math.sin(fp.yaw);

        let wishVx = 0;
        let wishVz = 0;
        const inMag = Math.hypot(inFwd, inRight);
        if (inMag > 0.02) {
          const scale = Math.min(1, inMag) / inMag;
          const nf = inFwd * scale;
          const nr = inRight * scale;
          wishVx = (fwdX * nf + rightX * nr) * maxSpeed;
          wishVz = (fwdZ * nf + rightZ * nr) * maxSpeed;
        }

        const velDamp = 1 - Math.exp(-dt * (isSwimmingNow ? 8.5 : 14));
        fp.vx += (wishVx - fp.vx) * velDamp;
        fp.vz += (wishVz - fp.vz) * velDamp;

        const prevX = fp.x;
        const prevZ = fp.z;
        const [rx, rz] = resolveWalkPosition(fp.x + fp.vx * dt, fp.z + fp.vz * dt, fp.feetY);
        fp.x = rx;
        fp.z = rz;

        if (fp.jumpY > 0 || fp.jumpVy > 0) {
          fp.jumpY += fp.jumpVy * dt;
          fp.jumpVy -= 15.5 * dt;
          if (fp.jumpY <= 0) {
            fp.jumpY = 0;
            fp.jumpVy = 0;
          }
        }

        if (fp.settleT < 1) {
          fp.settleT = Math.min(1, fp.settleT + dt * 3.4);
        }
        const settleEase = 1 - (1 - fp.settleT) ** 3;
        const settleLift = (1 - settleEase) * 1.15;

        const horizSpeed = Math.hypot(fp.x - prevX, fp.z - prevZ) / Math.max(0.001, dt);
        fp.horizSpeed = horizSpeed;
        fp.sprinting = sprint && horizSpeed > 6.4;

        const waterNow = getWaterStateAt(fp.x, fp.z);
        fp.isSwimming = Boolean(waterNow.inWater && fp.jumpY < 0.45);
        if (fp.isSwimming && !fp.wasInWater) {
          weatherFx.emitSplash(fp.x, waterNow.surfaceY, fp.z, 12, 3.2);
          playSplashSound(1.1);
        } else if (fp.isSwimming) {
          fp.swimSplashAcc += dt * (horizSpeed > 0.35 ? 3.2 : 0.85);
          if (fp.swimSplashAcc >= 1) {
            fp.swimSplashAcc = 0;
            weatherFx.emitSplash(fp.x, waterNow.surfaceY, fp.z, horizSpeed > 0.35 ? 5 : 2, 1.8);
          }
        }
        fp.wasInWater = fp.isSwimming;

        const bobBlend = prefersReducedMotion || fp.jumpY > 0.02 || fp.isSwimming ? 0 : Math.min(1, horizSpeed / 4.8);
        if (bobBlend > 0.02) {
          fp.bobPhase += dt * (7.2 + horizSpeed * 0.52);
        }
        const bobY = fp.isSwimming ? Math.sin(t * 2.8) * 0.055 : Math.sin(fp.bobPhase * 2) * 0.036 * bobBlend;
        const swayX = Math.cos(fp.bobPhase) * 0.016 * bobBlend;

        const targetSurfaceY = fp.isSwimming
          ? waterNow.surfaceY - 0.62
          : getWalkSurfaceHeight(fp.x, fp.z, fp.feetY);
        if (!Number.isFinite(fp.walkSurfaceY)) {
          fp.walkSurfaceY = targetSurfaceY;
        } else {
          fp.walkSurfaceY += (targetSurfaceY - fp.walkSurfaceY) * (1 - Math.exp(-dt * 22));
        }
        const groundY = fp.walkSurfaceY;
        fp.feetY = groundY + fp.jumpY;
        fp.y = groundY + FP_EYE_HEIGHT + settleLift + fp.jumpY + bobY;
        fpCamera.position.set(fp.x + rightX * swayX, fp.y, fp.z + rightZ * swayX);
        fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
        fpCamera.updateMatrixWorld();

        skyDome.visible = true;
        skyDome.position.set(fp.x, 0, fp.z);
        oceanMesh.position.set(fp.x, -0.56, fp.z);
        grassUniforms.uFocusXZ.value.set(fp.x, fp.z);
        grassUniforms.uHorizonRange.value.set(96, 238);
        updateTexelSnappedSun(fp.x + fwdX * 18, fp.z + fwdZ * 18);
        reportFpCameraChange(fp.x, fp.z);

        const walkAnim = fp.isSwimming
          ? "swim"
          : fp.jumpY > 0.03
            ? "jump"
            : fp.sprinting
              ? "run"
              : horizSpeed > 0.35
                ? "walk"
                : waveTimer > 0
                  ? "wave"
                  : "idle";

        localAvatarRig.root.visible = !ogMode;
        localAvatarRig.root.position.set(fp.x, groundY + settleLift + fp.jumpY, fp.z);
        localAvatarRig.applyPose({
          dt,
          t,
          yaw: fp.yaw,
          pitch: fp.pitch,
          speed: horizSpeed,
          anim: walkAnim,
          jumpY: fp.jumpY,
          waveTimer,
          isFirstPerson: true,
        });
      }
    } else {
      let handledByFpSwoop = false;
      let swoopHideHead = false;
      if (introSweep.active) {
        if (currentWorld || bootWaitElapsed > 0.45) {
          introSweep.elapsed += dt;
        } else {
          bootWaitElapsed += dt;
        }
        const homeZ = getHomeZoom();
        const overviewZoom = homeZ * 0.88;
        cam.goalZoom = homeZ;

        const panStart = introSweep.holdSec;
        const orbitStart = panStart + introSweep.panDurSec;
        const walkStart = orbitStart + introSweep.orbitDurSec;

        if (introSweep.elapsed < panStart) {
          // Stage 0: Hold close on the GeminIsland Contributions Sign
          cam.tx = introSweep.fromTx;
          cam.ty = introSweep.fromTy;
          cam.tz = introSweep.fromTz;
          cam.zoom = introSweep.fromZoom;
          cam.az = introSweep.fromAz;
          cam.el = introSweep.fromEl;
        } else if (introSweep.elapsed < orbitStart) {
          // Stage 1: Click "Pan" button & pan/zoom out from the Sign to the SimCity aerial overview
          if (!introSweep.firedPan) {
            introSweep.firedPan = true;
            dragMode = "pan";
            callbacks.onIntroDemoStep?.("pan");
          }
          const e = smootherstep01((introSweep.elapsed - panStart) / introSweep.panDurSec);
          cam.tx = introSweep.fromTx + (HOME_TX - introSweep.fromTx) * e;
          cam.ty = introSweep.fromTy + (0 - introSweep.fromTy) * e;
          cam.tz = introSweep.fromTz + (HOME_TZ - introSweep.fromTz) * e;
          cam.zoom = introSweep.fromZoom + (overviewZoom - introSweep.fromZoom) * e;
          cam.az = introSweep.fromAz + (HOME_AZ - introSweep.fromAz) * e;
          cam.el = introSweep.fromEl + (HOME_EL - introSweep.fromEl) * e;
        } else if (introSweep.elapsed < walkStart) {
          // Stage 2: Click "Orbit" button & sweep a full 360° around the town
          if (!introSweep.firedOrbit) {
            introSweep.firedOrbit = true;
            dragMode = "orbit";
            callbacks.onIntroDemoStep?.("orbit");
          }
          const e = smootherstep01((introSweep.elapsed - orbitStart) / introSweep.orbitDurSec);
          cam.tx = HOME_TX;
          cam.ty = 0;
          cam.tz = HOME_TZ;
          cam.zoom = overviewZoom;
          cam.az = HOME_AZ + Math.PI * 2 * e;
          cam.el = HOME_EL - Math.sin(e * Math.PI) * 0.08;
        } else {
          // Stage 3: Click "Walk" button & swoop seamlessly into 1st-person street mode
          if (!introSweep.firedWalk) {
            introSweep.firedWalk = true;
            const [wx, wz] = resolveWalkPosition(introSweep.walkX, introSweep.walkZ);
            introSweep.walkX = wx;
            introSweep.walkZ = wz;
            fp.x = wx;
            fp.z = wz;
            introSweep.walkYaw = Math.atan2(-(WATERFALL_TOP.x - wx), -(WATERFALL_TOP.z - wz));
            fp.yaw = fp.goalYaw = introSweep.walkYaw;
            introSweep.walkPitch = 0.045;
            introSweep.usingFpCam = true;
            dragMode = "walk";
            callbacks.onIntroDemoStep?.("walk");
          }

          const rawW = (introSweep.elapsed - walkStart) / introSweep.walkDurSec;
          if (rawW < 1) {
            handledByFpSwoop = true;
            swoopHideHead = rawW > 0.78;
            const e = smootherstep01(rawW);
            const fov1 = getBaseFpFov();
            const lookDist1 = 14.0;
            const h0 = BASE_FRUSTUM / overviewZoom;
            const tanHalf1 = Math.tan(THREE.MathUtils.degToRad(fov1 * 0.5));
            const h1 = lookDist1 * tanHalf1;
            // Start at 5600m quasi-orthographic distance (<1% foreshortening across the island)
            // so switching from OrthographicCamera (end of Orbit) to PerspectiveCamera (start of Walk) has zero jump!
            const tanHalf0 = h0 / 5600;
            const curH = h0 * Math.pow(h1 / h0, e);
            const curTanHalf = tanHalf0 + (tanHalf1 - tanHalf0) * Math.pow(e, 1.35);
            const curFov = THREE.MathUtils.radToDeg(Math.atan(curTanHalf) * 2);
            const curDist = curH / curTanHalf;

            const wYaw = introSweep.walkYaw;
            const wPitch = introSweep.walkPitch;
            const fwd1X = -Math.sin(wYaw) * Math.cos(wPitch);
            const fwd1Y = Math.sin(wPitch);
            const fwd1Z = -Math.cos(wYaw) * Math.cos(wPitch);
            const walkGroundY = getIslandGroundHeight(introSweep.walkX, introSweep.walkZ);
            const t1X = introSweep.walkX + fwd1X * lookDist1;
            const t1Y = walkGroundY + FP_EYE_HEIGHT + fwd1Y * lookDist1;
            const t1Z = introSweep.walkZ + fwd1Z * lookDist1;

            const orbitEndAz = HOME_AZ + Math.PI * 2;
            const curTx = HOME_TX + (t1X - HOME_TX) * e;
            const curTy = t1Y * e;
            const curTz = HOME_TZ + (t1Z - HOME_TZ) * e;
            const curAz = orbitEndAz + wrapPi(wYaw - orbitEndAz) * e;
            const curEl = HOME_EL + (-wPitch - HOME_EL) * e;

            const px = curTx + Math.sin(curAz) * Math.cos(curEl) * curDist;
            const py = curTy + Math.sin(curEl) * curDist;
            const pz = curTz + Math.cos(curAz) * Math.cos(curEl) * curDist;

            skyDome.visible = true;
            skyDome.position.set(px, py, pz);
            fpCamera.fov = curFov;
            fpCamera.near = Math.max(0.14, Math.min(120, curDist * 0.25));
            fpCamera.far = Math.max(820, curDist + 950);
            fpCamera.position.set(px, py, pz);
            fpCamera.rotation.set(-curEl, curAz, 0);
            fpCamera.updateProjectionMatrix();
            fpCamera.updateMatrixWorld();
            syncComposerCamera(fpCamera);

            const groundFocusX = HOME_TX + (introSweep.walkX - HOME_TX) * e;
            const groundFocusZ = HOME_TZ + (introSweep.walkZ - HOME_TZ) * e;

            const azDeltaFromHome = wrapPi(curAz - HOME_AZ);
            if (
              callbacks.onCameraChange &&
              (Number.isNaN(lastReportedAz) || Math.abs(curAz - lastReportedAz) > 0.004)
            ) {
              lastReportedAz = curAz;
              lastReportedHome = false;
              callbacks.onCameraChange({
                az: curAz,
                el: -curEl,
                zoom: 1,
                tx: groundFocusX,
                tz: groundFocusZ,
                azDeltaFromHome,
                isHome: false,
                fpActive: false,
              });
            }

            oceanMesh.position.set(groundFocusX, -0.56, groundFocusZ);
            grassUniforms.uFocusXZ.value.set(groundFocusX, groundFocusZ);
            grassUniforms.uHorizonRange.value.set(
              145 + (96 - 145) * e,
              295 + (238 - 295) * e,
            );
            const sunGoalX = introSweep.walkX - Math.sin(wYaw) * 18;
            const sunGoalZ = introSweep.walkZ - Math.cos(wYaw) * 18;
            updateTexelSnappedSun(
              HOME_TX + (sunGoalX - HOME_TX) * e,
              HOME_TZ + (sunGoalZ - HOME_TZ) * e,
            );
          } else {
            handledByFpSwoop = true;
            introSweep.active = false;
            introSweep.usingFpCam = false;
            const [rx, rz] = resolveWalkPosition(introSweep.walkX, introSweep.walkZ);
            fp.x = rx;
            fp.z = rz;
            const gY = getIslandGroundHeight(rx, rz);
            fp.feetY = gY;
            fp.y = gY + FP_EYE_HEIGHT;
            fp.yaw = fp.goalYaw = introSweep.walkYaw;
            fp.pitch = fp.goalPitch = introSweep.walkPitch;
            fp.vx = 0;
            fp.vz = 0;
            fp.jumpY = 0;
            fp.jumpVy = 0;
            fp.horizSpeed = 0;
            fp.sprinting = false;
            fp.settleT = 1;
            fp.active = true;
            hasWalkedOnce = true;
            dragMode = "walk";

            cam.tx = cam.goalTx = HOME_TX;
            cam.ty = cam.goalTy = 0;
            cam.tz = cam.goalTz = HOME_TZ;
            cam.zoom = cam.goalZoom = homeZ;
            cam.az = cam.goalAz = HOME_AZ;
            cam.el = cam.goalEl = HOME_EL;

            skyDome.visible = true;
            skyDome.position.set(fp.x, 0, fp.z);
            fpCamera.fov = getBaseFpFov();
            fpCamera.near = 0.14;
            fpCamera.far = 820;
            fpCamera.position.set(fp.x, fp.y, fp.z);
            fpCamera.rotation.set(fp.pitch, fp.yaw, 0);
            fpCamera.updateProjectionMatrix();
            fpCamera.updateMatrixWorld();
            syncComposerCamera(fpCamera);
            canvas.style.cursor = idleCursor();
            callbacks.onDragModeChange?.("walk");

            oceanMesh.position.set(fp.x, -0.56, fp.z);
            grassUniforms.uFocusXZ.value.set(fp.x, fp.z);
            grassUniforms.uHorizonRange.value.set(96, 238);
            updateTexelSnappedSun(
              fp.x - Math.sin(fp.yaw) * 18,
              fp.z - Math.cos(fp.yaw) * 18,
            );

            localAvatarRig.root.visible = !ogMode;
            localAvatarRig.root.position.set(fp.x, gY, fp.z);
            localAvatarRig.applyPose({
              dt,
              t,
              yaw: fp.yaw,
              pitch: fp.pitch,
              speed: 0,
              anim: waveTimer > 0 ? "wave" : "idle",
              jumpY: 0,
              waveTimer,
              isFirstPerson: true,
            });
          }
        }
      } else {
        const damp = 1 - Math.exp(-dt * 11);
        cam.tx += (cam.goalTx - cam.tx) * damp;
        cam.ty += (cam.goalTy - cam.ty) * damp;
        cam.tz += (cam.goalTz - cam.tz) * damp;
        cam.zoom += (cam.goalZoom - cam.zoom) * damp;
        cam.az += (cam.goalAz - cam.az) * damp;
        cam.el += (cam.goalEl - cam.el) * damp;
      }

      if (!handledByFpSwoop) {
        skyDome.visible = false;
        const camDist = 240;
        const horiz = Math.cos(cam.el) * camDist;
        camera.position.set(
          cam.tx + Math.sin(cam.az) * horiz,
          cam.ty + Math.sin(cam.el) * camDist,
          cam.tz + Math.cos(cam.az) * horiz,
        );
        camera.lookAt(cam.tx, cam.ty, cam.tz);
        camera.zoom = cam.zoom;
        camera.updateProjectionMatrix();

        const azDeltaFromHome = wrapPi(cam.az - HOME_AZ);
        const isHome =
          !introSweep.active &&
          Math.abs(azDeltaFromHome) < 0.03 &&
          Math.abs(cam.el - HOME_EL) < 0.03 &&
          Math.abs(cam.zoom - getHomeZoom()) < 0.04 &&
          Math.hypot(cam.tx - HOME_TX, cam.tz - HOME_TZ) < 1.2;

        if (
          callbacks.onCameraChange &&
          (Number.isNaN(lastReportedAz) ||
            Math.abs(cam.az - lastReportedAz) > 0.004 ||
            isHome !== lastReportedHome)
        ) {
          lastReportedAz = cam.az;
          lastReportedHome = isHome;
          callbacks.onCameraChange({
            az: cam.az,
            el: cam.el,
            zoom: cam.zoom,
            tx: cam.tx,
            tz: cam.tz,
            azDeltaFromHome,
            isHome,
            fpActive: false,
          });
        }

        oceanMesh.position.set(cam.tx, -0.56, cam.tz);
        grassUniforms.uFocusXZ.value.set(cam.tx, cam.tz);
        const lowHorizonT = Math.max(0, Math.min(1, (cam.el - 0.14) / 0.24));
        const lowHorizonSmooth = lowHorizonT * lowHorizonT * (3 - 2 * lowHorizonT);
        grassUniforms.uHorizonRange.value.set(
          72 + (145 - 72) * lowHorizonSmooth,
          142 + (295 - 142) * lowHorizonSmooth,
        );
        updateTexelSnappedSun(cam.tx, cam.tz);
      }

      if (!fp.active) {
        const avatarGroundY = getIslandGroundHeight(fp.x, fp.z);
        fp.feetY = avatarGroundY;
        fp.horizSpeed = 0;
        fp.sprinting = false;
        localAvatarRig.root.visible = !ogMode;
        localAvatarRig.root.position.set(fp.x, avatarGroundY, fp.z);
        localAvatarRig.applyPose({
          dt,
          t,
          yaw: fp.yaw,
          pitch: 0,
          speed: 0,
          anim: waveTimer > 0 ? "wave" : "idle",
          jumpY: 0,
          waveTimer,
          isFirstPerson: swoopHideHead,
        });
      }
    }

    // 4. Step remote multiplayer peers & contextual [E] interaction scanner
    remotePlayers.group.visible = !ogMode;
    if (!ogMode) {
      remotePlayers.step(dt, t, {
        localRoomId: interiorSystem.getCurrentRoomId(),
        interiorOrigin: INTERIOR_ORIGIN,
        resolveRidePose: (rideId, seat) => interiorSystem.computePassengerPose(rideId, seat),
        getGroundHeight: getIslandGroundHeight,
      });
    }

    refreshInteractionTarget();

    processPendingHover();

    if (!ogMode && !interiorSystem.isInside() && highlightedId && creationEntities.has(highlightedId)) {
      const myEnt = creationEntities.get(highlightedId);
      const entGroundY = getTerrainHeight(myEnt.x, myEnt.z);
      if (myEnt.y <= entGroundY + 2.5) {
        selectionHalo.visible = true;
        selectionHalo.position.set(myEnt.x, entGroundY + 0.122, myEnt.z);
        const haloBase = Math.max(1.8, (myEnt.footprintRadius || 2.8) + 0.6);
        selectionHalo.scale.setScalar(haloBase * (1 + Math.sin(t * 2.5) * 0.035));
      } else {
        selectionHalo.visible = false;
      }
    } else {
      selectionHalo.visible = false;
    }

    if (plotMarker.group.visible) {
      const baseR = plotMarker.getPlotRadius();
      plotMarker.ring.scale.setScalar(baseR * (1 + Math.sin(t * 3.2) * 0.035));
      if (plotMarker.scaffoldGroup.visible) {
        const orbitR = Math.max(0.75, Math.min(3.4, baseR * 0.36));
        const orbitY = Math.max(1.0, Math.min(3.6, 0.9 + baseR * 0.22));
        plotMarker.floatingCubes.forEach((cube, idx) => {
          const ang = t * 2.2 + (idx * Math.PI * 2) / 3;
          cube.position.set(
            Math.cos(ang) * orbitR,
            orbitY + Math.sin(t * 3.8 + idx * 1.4) * 0.38,
            Math.sin(ang) * orbitR,
          );
          cube.rotation.y = t * 1.8 + idx;
          cube.rotation.x = Math.sin(t * 2.1 + idx) * 0.35;
        });
      }
    }

    if (usePostProcessing && composer) composer.render();
    else renderer.render(scene, fp.active || introSweep.usingFpCam ? fpCamera : camera);

    if (ogMode && currentWorld) {
      ogSettledFrames++;
      if (ogSettledFrames >= 6 && !window.__geminIslandOgReady) {
        window.__geminIslandOgReady = true;
      }
    }
    scheduleNextFrame();
  }

  // Pre-warm WebGL shaders for both perspective (walk/swoop) and orthographic cameras + GTAO variants once scene is populated
  try {
    const prevSkyVis = skyDome.visible;
    skyDome.visible = true;
    renderer.compile(scene, fpCamera);
    skyDome.visible = prevSkyVis;
    renderer.compile(scene, camera);
    if (gtaoPass && gtaoPass._fsQuad?._mesh) {
      const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      gtaoPass._fsQuad.material = gtaoPass.gtaoMaterial;
      syncComposerCamera(fpCamera);
      renderer.compile(gtaoPass._fsQuad._mesh, quadCam);
      syncComposerCamera(camera);
      renderer.compile(gtaoPass._fsQuad._mesh, quadCam);
    }
  } catch {
    // ignore shader pre-warm warnings on software WebGL contexts
  }

  requestAnimationFrame(animate);

  return {
    applyWorldSnapshot,
    applyLiveFeeds,
    setSpotPickerState,
    setPreviewPrompt,
    focusCreationById,
    focusOn,
    setCameraPose,
    recenterCamera,
    setDragMode,
    getDragMode,
    setJoystickInput,
    enterFirstPerson: () => setDragMode("walk"),
    exitFirstPerson: () => setDragMode("pan"),
    isFirstPerson: () => fp.active,
    releaseWalkPointerLock,
    setLocalAppearance,
    getLocalAppearance,
    triggerLocalWave,
    getLocalMultiplayerPose,
    syncMultiplayerWelcome,
    upsertRemotePlayer,
    updateRemotePlayerPose,
    updateRemotePlayerProfile,
    triggerRemotePlayerEmote,
    removeRemotePlayer,
    getRemotePlayerCount,
    triggerActiveInteraction,
    getActiveInteractionPrompt,
    enterBuildingById,
    exitCurrentBuilding,
    isInsideBuilding: () => interiorSystem.isInside(),
    getCurrentRoomId: () => interiorSystem.getCurrentRoomId(),
    boardVehicleById,
    hopOffCurrentVehicle,
    getRidingState: () => interiorSystem.getRidingState(),
    getCameraTarget: () =>
      fp.active ? { x: fp.x, z: fp.z, zoom: 1 } : { x: cam.tx, z: cam.tz, zoom: cam.zoom },
    getCameraState: () => ({
      tx: cam.tx,
      ty: cam.ty,
      tz: cam.tz,
      zoom: cam.zoom,
      az: cam.az,
      el: cam.el,
      dragMode,
      introActive: introSweep.active,
      fpActive: fp.active,
      fpX: fp.x,
      fpY: fp.y,
      fpZ: fp.z,
      fpYaw: fp.yaw,
      fpPitch: fp.pitch,
      joyRight: fpJoystick.right,
      joyFwd: fpJoystick.fwd,
      insideRoom: interiorSystem.getCurrentRoomId(),
      riding: interiorSystem.getRidingState(),
    }),
    getPlotRadius: () => plotMarker.getPlotRadius(),
    getTribeState,
    buyMerchantItem,
    brewAlchemistPotion,
    prayWithPreacher,
    chopOrPlantNearbyTree,
    helpNearbyVillager,
    forageOrHuntAction,
    setWeather,
    setTimeOfDay,
    setWalkPose: (x, z, yaw = null) => {
      cancelIntroSweep("walk");
      if (!fp.active) setDragMode("walk");
      const [rx, rz] = resolveWalkPosition(x, z);
      fp.x = rx;
      fp.z = rz;
      const w = getWaterStateAt(rx, rz);
      fp.isSwimming = Boolean(w.inWater);
      fp.walkSurfaceY = fp.isSwimming ? w.surfaceY - 0.62 : getWalkSurfaceHeight(rx, rz);
      fp.feetY = fp.walkSurfaceY;
      fp.y = fp.feetY + FP_EYE_HEIGHT;
      if (typeof yaw === "number") fp.yaw = fp.goalYaw = yaw;
      fp.vx = 0;
      fp.vz = 0;
      fp.jumpY = 0;
      fp.jumpVy = 0;
      return { x: fp.x, z: fp.z, swimming: fp.isSwimming };
    },
    isPointerActive: () =>
      Boolean(pointerGesture) ||
      Boolean(fpTouchLook) ||
      Math.hypot(fpJoystick.right, fpJoystick.fwd) > 0.01 ||
      activePointers.size > 0,
    getCreationEntity: (id) => ensureCreationBuilt(id),
    getPerfStats: () => {
      const summarize = (root) => {
        let meshes = 0;
        let shadowCasters = 0;
        let triangles = 0;
        let frozenMeshes = 0;
        root.traverse((o) => {
          if (!o.isMesh) return;
          meshes++;
          if (o.castShadow) shadowCasters++;
          if (o.matrixAutoUpdate === false) frozenMeshes++;
          const g = o.geometry;
          if (g) {
            const tri = g.index
              ? g.index.count / 3
              : (g.attributes.position?.count || 0) / 3;
            triangles += o.isInstancedMesh ? tri * (o.count || 1) : tri;
          }
        });
        return { meshes, shadowCasters, triangles: Math.round(triangles), frozenMeshes };
      };
      return {
        entityCount: creationEntities.size,
        pendingCreations: pendingCreationSpecs.size,
        isStreamingCreations,
        usePostProcessing,
        isLowTierGpu,
        isTouchDevice,
        activeMaxDpr,
        pixelRatio: renderer.getPixelRatio(),
        shadowRes: SHADOW_RES,
        render: { ...renderer.info.render },
        memory: { ...renderer.info.memory },
        sceneTotal: summarize(scene),
        ground: summarize(groundMesh),
        perimeterTrees: summarize(perimeterTreesGroup),
        paths: summarize(pathsGroup),
        props: summarize(propsGroup),
        creations: summarize(creationsGroup),
        villagers: summarize(villagersGroup),
        remotePlayers: summarize(remotePlayers.group),
      };
    },
  };
}
