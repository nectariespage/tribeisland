// Environmental 3D Details: Animated Mountain Cliff Waterfall, Plunge Pool & Flowing River,
// Walkable Timber & Rope Footbridges, Continuous Chicken Coop Protection Fence, and Village Palisades.

import * as THREE from "three";
import {
  BRIDGE_CROSSINGS,
  CHICKEN_COOP_FENCE,
  DIVERSION_WAYPOINTS,
  PLUNGE_POOL,
  RIVER_WAYPOINTS,
  SEA_DOCK,
  VILLAGE_PALISADE_SEGMENTS,
  WATERFALL_TOP,
  getRiverInfo,
  getTerrainHeight,
} from "./terrain.js";
import { Vox, buildVoxelMesh, mergeVoxelMeshInstances } from "./vox.js";

function buildFlowingWaterMaterial(uTimeUniform, uNightUniform, mode = "river") {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: uTimeUniform,
      uNight: uNightUniform,
    },
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uNight;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float wHash(vec2 p) {
        vec2 q = fract(p * vec2(127.1, 311.7));
        q += dot(q, q + 34.23);
        return fract(q.x * q.y);
      }
      float wNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
          mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        ${
          mode === "waterfall"
            ? `
          float dropU = vUv.y;
          float speedY = uTime * 2.85;
          float s1 = wNoise(vec2(vUv.x * 9.0, vUv.y * 5.5 + speedY));
          float s2 = wNoise(vec2(vUv.x * 18.0 + 3.1, vUv.y * 10.5 + speedY * 1.45));
          float streak = smoothstep(0.45, 0.85, s1 * 0.55 + s2 * 0.45);
          float crestFoam = 1.0 - smoothstep(0.0, 0.14, 1.0 - dropU);
          float splashFoam = 1.0 - smoothstep(0.0, 0.24, dropU);
          vec3 deepCyan = vec3(0.18, 0.62, 0.82);
          vec3 brightAqua = vec3(0.42, 0.86, 0.94);
          vec3 whiteFoam = vec3(0.95, 0.99, 1.0);
          vec3 col = mix(deepCyan, brightAqua, streak * 0.78);
          float foamMask = clamp(streak * 0.55 + crestFoam * 0.85 + splashFoam * 0.92, 0.0, 1.0);
          col = mix(col, whiteFoam, foamMask * 0.76);
          col = mix(col, vec3(0.08, 0.16, 0.28) + whiteFoam * (foamMask * 0.18), uNight * 0.78);
          float sideFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
          gl_FragColor = vec4(col, mix(0.68, 0.94, foamMask) * sideFade);
        `
            : mode === "pool"
              ? `
          float r = length(vUv - 0.5) * 2.0;
          float ripples = sin(r * 22.0 - uTime * 4.4) * 0.5 + 0.5;
          float n = wNoise(vWorldPos.xz * 0.55 + vec2(uTime * 0.25, -uTime * 0.3));
          vec3 baseCol = mix(vec3(0.14, 0.56, 0.78), vec3(0.32, 0.80, 0.88), n * 0.65 + (1.0 - r) * 0.35);
          float innerFoam = smoothstep(0.68, 0.98, ripples) * (1.0 - smoothstep(0.15, 0.72, r));
          float edgeFoam = smoothstep(0.82, 0.96, r) * (0.45 + 0.35 * n);
          vec3 col = mix(baseCol, vec3(0.93, 0.98, 1.0), clamp(innerFoam * 0.75 + edgeFoam * 0.4, 0.0, 1.0));
          col = mix(col, vec3(0.06, 0.14, 0.24) + vec3(0.24, 0.34, 0.45) * innerFoam, uNight * 0.80);
          float alpha = (1.0 - smoothstep(0.90, 1.0, r)) * 0.9;
          gl_FragColor = vec4(col, alpha);
        `
              : `
          float flow = uTime * 1.45;
          float n1 = wNoise(vec2(vUv.x * 5.0, vUv.y * 18.0 - flow));
          float n2 = wNoise(vec2(vUv.x * 11.0 + 4.3, vUv.y * 32.0 - flow * 1.35));
          float sparkle = smoothstep(0.76, 0.94, n1 * 0.55 + n2 * 0.45);
          float bankDist = abs(vUv.x - 0.5) * 2.0;
          float bankFoam = smoothstep(0.66, 0.92, bankDist + (n2 - 0.5) * 0.22);
          vec3 shallowWater = vec3(0.24, 0.76, 0.82);
          vec3 midWater = vec3(0.14, 0.57, 0.78);
          vec3 col = mix(midWater, shallowWater, bankDist * 0.68 + n1 * 0.22);
          col = mix(col, vec3(0.92, 0.98, 1.0), bankFoam * 0.42 + sparkle * 0.52);
          col = mix(col, vec3(0.05, 0.12, 0.22) + vec3(0.18, 0.28, 0.40) * (sparkle * 0.6 + bankFoam * 0.25), uNight * 0.82);
          float alpha = (1.0 - smoothstep(0.84, 1.0, bankDist)) * 0.88;
          gl_FragColor = vec4(col, alpha);
        `
        }
      }
    `,
  });
}

function buildRiverRibbonGeometry(waypoints = RIVER_WAYPOINTS, segs = 110, widthMul = 1.14, isDiversion = false) {
  const vecs = waypoints.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vecs, false, "centripetal", 0.5);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const pt = curve.getPointAt(u);
    const tan = curve.getTangentAt(u);
    const len = Math.hypot(tan.x, tan.z) || 1;
    const nx = -tan.z / len;
    const nz = tan.x / len;
    const info = getRiverInfo(pt.x, pt.z);
    let hw = isDiversion ? 2.05 * widthMul : info.halfWidth * widthMul;
    if (isDiversion && u < 0.08) {
      hw *= 0.55 + 0.45 * (u / 0.08);
    }
    const wy = info.waterY - (isDiversion && u < 0.06 ? 0.015 : 0);

    positions.push(pt.x - nx * hw, wy, pt.z - nz * hw);
    positions.push(pt.x + nx * hw, wy, pt.z + nz * hw);
    uvs.push(0, u * 4.5, 1, u * 4.5);

    if (i < segs) {
      const b = i * 2;
      indices.push(b, b + 1, b + 3, b, b + 3, b + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWaterfallCurtainGeometry() {
  const rows = 20;
  const cols = 6;
  const positions = [];
  const uvs = [];
  const indices = [];

  const topX = WATERFALL_TOP.x;
  const topZ = WATERFALL_TOP.z + 1.2;
  const topY = WATERFALL_TOP.y + 0.15;
  const botX = PLUNGE_POOL.x;
  const botZ = PLUNGE_POOL.z - 2.3;
  const botY = PLUNGE_POOL.waterY - 0.1;

  for (let r = 0; r <= rows; r++) {
    const v = r / rows; // 0 = top, 1 = plunge base
    const curveDrop = Math.pow(v, 1.38);
    const y = topY + (botY - topY) * curveDrop;
    const forwardZ = topZ + (botZ - topZ) * Math.sin(v * Math.PI * 0.52);
    const centerX = topX + (botX - topX) * v;
    const halfW = 2.6 + v * 1.1;

    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const lx = (u - 0.5) * 2 * halfW;
      const archZ = Math.cos((u - 0.5) * Math.PI) * 0.55;
      positions.push(centerX + lx, y, forwardZ + archZ);
      uvs.push(u, 1 - v);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRusticFootbridgeMesh(bridge) {
  const grp = new THREE.Group();
  const s = 0.25;
  const v = new Vox(1400 + Math.round(bridge.z * 7));

  const hx = Math.round(bridge.halfLen / s); // ~29
  const hz = Math.round(bridge.halfWidth / s); // ~9
  const deckVy = 0;

  // Heavy side stringer logs
  v.box(-hx, deckVy - 2, -hz + 1, hx, deckVy - 1, -hz + 2, "woodDark");
  v.box(-hx, deckVy - 2, hz - 2, hx, deckVy - 1, hz - 1, "woodDark");

  // Bank support abutments dipping deep into soil/riverbanks
  v.box(-hx - 1, -9, -hz, -hx + 2, deckVy - 2, hz, "stone");
  v.box(hx - 2, -9, -hz, hx + 1, deckVy - 2, hz, "stone");

  // Timber deck planks with rustic plank grain alternation
  for (let px = -hx; px <= hx; px += 2) {
    const col = Math.abs(px) % 4 === 0 ? "wood" : "oak";
    v.box(px, deckVy - 1, -hz, px + 1, deckVy, hz, col);
  }

  // Timber posts & rope/wood handrails along both edges
  for (let px = -hx + 1; px <= hx - 1; px += 7) {
    v.box(px, deckVy, -hz, px + 1, deckVy + 4, -hz + 1, "woodDark");
    v.box(px, deckVy, hz - 1, px + 1, deckVy + 4, hz, "woodDark");
  }
  v.box(-hx + 1, deckVy + 3, -hz, hx - 1, deckVy + 4, -hz + 1, "woodLight");
  v.box(-hx + 1, deckVy + 3, hz - 1, hx - 1, deckVy + 4, hz, "woodLight");

  const mesh = buildVoxelMesh(v, { scale: s, castShadow: true, receiveShadow: true });
  grp.add(mesh);
  grp.position.set(bridge.x, bridge.deckY, bridge.z);
  grp.rotation.y = bridge.yaw || 0;
  return grp;
}

function buildWaterfallFramingRocks() {
  const specs = [
    { x: WATERFALL_TOP.x - 4.4, z: WATERFALL_TOP.z + 2.5, y: WATERFALL_TOP.y - 2.2, scale: 1.35, moss: true },
    { x: WATERFALL_TOP.x + 4.4, z: WATERFALL_TOP.z + 2.5, y: WATERFALL_TOP.y - 2.4, scale: 1.4, moss: true },
    { x: PLUNGE_POOL.x - 5.2, z: PLUNGE_POOL.z - 5.2, y: -0.6, scale: 1.5, moss: true },
    { x: PLUNGE_POOL.x + 5.8, z: PLUNGE_POOL.z - 4.8, y: -0.7, scale: 1.45, moss: true },
    { x: PLUNGE_POOL.x - 6.4, z: PLUNGE_POOL.z + 1.4, y: -0.4, scale: 1.15, moss: false },
    { x: PLUNGE_POOL.x + 6.5, z: PLUNGE_POOL.z + 2.0, y: -0.5, scale: 1.2, moss: true },
  ];
  const rockVoxA = new Vox(3201);
  rockVoxA.sphere(0, 2, 0, 4.2, 3.2, 3.8, "granite");
  rockVoxA.sphere(1.5, 2.8, 0.5, 2.5, 1.8, 2.2, "stone");
  rockVoxA.clear(-6, -3, -6, 6, -1, 6);
  const protoPlain = buildVoxelMesh(rockVoxA, { scale: 0.36 });

  const rockVoxB = new Vox(3209);
  rockVoxB.sphere(0, 2, 0, 4.0, 3.2, 3.8, "granite");
  rockVoxB.sphere(0, 3.6, 0, 3.0, 1.4, 2.8, "leafDark");
  rockVoxB.clear(-6, -3, -6, 6, -1, 6);
  const protoMoss = buildVoxelMesh(rockVoxB, { scale: 0.36 });

  return mergeVoxelMeshInstances(
    specs.map((sp, i) => ({
      mesh: sp.moss ? protoMoss : protoPlain,
      x: sp.x,
      y: sp.y,
      z: sp.z,
      rotY: i * 1.1,
      scale: sp.scale,
    })),
    { castShadow: true, receiveShadow: true },
  );
}

function buildSeaDockMesh(dock) {
  const grp = new THREE.Group();
  const s = 0.25;
  const v = new Vox(1488);
  const lenZ = dock.zEnd - dock.zStart;
  const halfZ = Math.round((lenZ * 0.5) / s); // ~52 voxels
  const halfX = Math.round(dock.halfWidth / s); // ~12 voxels

  // Timber deck planks + weathered side beams
  for (let pz = -halfZ; pz <= halfZ; pz += 2) {
    const col = Math.abs(pz) % 4 === 0 ? "wood" : "oak";
    v.box(-halfX, -1, pz, halfX, 0, pz + 1, col);
  }
  v.box(-halfX, -2, -halfZ, -halfX + 1, -1, halfZ, "woodDark");
  v.box(halfX - 1, -2, -halfZ, halfX, -1, halfZ, "woodDark");

  // Pilings sinking deep into sea bed
  for (let pz = -halfZ + 2; pz <= halfZ - 2; pz += 14) {
    v.box(-halfX, -19, pz - 1, -halfX + 2, 3, pz + 1, "woodDark");
    v.box(halfX - 2, -19, pz - 1, halfX, 3, pz + 1, "woodDark");
  }
  // Pier end mooring bollards & glowing harbor lanterns
  v.box(-halfX, 3, halfZ - 3, -halfX + 2, 10, halfZ - 1, "woodDark");
  v.box(halfX - 2, 3, halfZ - 3, halfX, 10, halfZ - 1, "woodDark");
  v.box(-halfX, 10, halfZ - 3, -halfX + 2, 12, halfZ - 1, "amber", 1.6);
  v.box(halfX - 2, 10, halfZ - 3, halfX, 12, halfZ - 1, "amber", 1.6);
  // Rope & fish crate near dock edge
  v.box(-halfX + 3, 0, halfZ - 9, -halfX + 7, 3, halfZ - 5, "woodLight");
  v.box(halfX - 6, 0, 8, halfX - 3, 2, 11, "oak");

  const mesh = buildVoxelMesh(v, { scale: s, castShadow: true, receiveShadow: true });
  grp.add(mesh);
  grp.position.set(dock.x, dock.deckY, (dock.zStart + dock.zEnd) * 0.5);
  return grp;
}

export function createWaterfallAndRiverSystem(scene) {
  const group = new THREE.Group();
  scene.add(group);

  const uTime = { value: 0 };
  const uNight = { value: 0 };

  // 1. Main River Ribbon, Diversion Stream & Plunge Pool
  const riverMat = buildFlowingWaterMaterial(uTime, uNight, "river");
  const riverMesh = new THREE.Mesh(buildRiverRibbonGeometry(RIVER_WAYPOINTS, 110, 1.14, false), riverMat);
  riverMesh.renderOrder = 1;
  riverMesh.raycast = () => {};
  group.add(riverMesh);

  const diversionMesh = new THREE.Mesh(buildRiverRibbonGeometry(DIVERSION_WAYPOINTS, 76, 1.14, true), riverMat);
  diversionMesh.renderOrder = 1;
  diversionMesh.raycast = () => {};
  group.add(diversionMesh);

  const poolGeo = new THREE.CircleGeometry(PLUNGE_POOL.radius * 1.08, 36);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = buildFlowingWaterMaterial(uTime, uNight, "pool");
  const poolMesh = new THREE.Mesh(poolGeo, poolMat);
  poolMesh.position.set(PLUNGE_POOL.x, PLUNGE_POOL.waterY + 0.02, PLUNGE_POOL.z);
  poolMesh.renderOrder = 1;
  poolMesh.raycast = () => {};
  group.add(poolMesh);

  // 2. Mountain Cliff Waterfall Curtain
  const fallMat = buildFlowingWaterMaterial(uTime, uNight, "waterfall");
  const fallMesh = new THREE.Mesh(buildWaterfallCurtainGeometry(), fallMat);
  fallMesh.renderOrder = 2;
  fallMesh.raycast = () => {};
  group.add(fallMesh);

  // Framing mossy boulders around waterfall lip & plunge pool
  const rocksMesh = buildWaterfallFramingRocks();
  if (rocksMesh) group.add(rocksMesh);

  // 3. Rising Mist Voxel Puffs at the Waterfall Base
  const mistGeo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0xf4fcff,
    transparent: true,
    opacity: 0.58,
  });
  const mistPuffs = [];
  for (let i = 0; i < 16; i++) {
    const mesh = new THREE.Mesh(mistGeo, mistMat);
    mesh.raycast = () => {};
    group.add(mesh);
    mistPuffs.push({
      mesh,
      phase: (i / 16) * Math.PI * 2,
      life: i / 16,
      angle: i * 1.618,
    });
  }

  // 4. Rustic Timber Footbridges & Southern Sea Dock Pier
  for (const bridge of BRIDGE_CROSSINGS) {
    group.add(buildRusticFootbridgeMesh(bridge));
  }
  group.add(buildSeaDockMesh(SEA_DOCK));

  function step(dt, t, nightWeight = 0) {
    uTime.value = t;
    uNight.value = nightWeight;
    mistMat.opacity = 0.58 - nightWeight * 0.34;
    const safeDt = Math.max(0.001, Math.min(0.05, dt || 0.016));
    for (let i = 0; i < mistPuffs.length; i++) {
      const m = mistPuffs[i];
      m.life = (m.life + safeDt * 0.55) % 1;
      const spread = 1.4 + m.life * 2.6;
      const mx = PLUNGE_POOL.x + Math.cos(m.angle + t * 0.4) * spread;
      const mz = PLUNGE_POOL.z - 2.2 + Math.sin(m.angle) * (spread * 0.7);
      const my = PLUNGE_POOL.waterY + 0.15 + m.life * 2.4;
      const sc = Math.sin(m.life * Math.PI) * 1.45;
      m.mesh.position.set(mx, my, mz);
      m.mesh.scale.setScalar(Math.max(0.05, sc));
      m.mesh.rotation.y = t * 0.8 + m.phase;
    }
  }

  return { group, step };
}

/**
 * Pooled flickering warm PointLights + subtle glow halos for forest torches, hearth campfire, and harbor lanterns.
 * Re-targets the 5 closest lights to the active camera each frame so night scenes glow richly at constant cost.
 */
export function createForestTorchLightSystem(scene) {
  const MAX_POOL = 5;
  const pool = [];
  for (let i = 0; i < MAX_POOL; i++) {
    const light = new THREE.PointLight(0xffa448, 0, 28, 1.35);
    light.castShadow = false;
    scene.add(light);
    pool.push(light);
  }

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffd068,
    transparent: true,
    opacity: 0.92,
  });
  const flameGeo = new THREE.BoxGeometry(0.32, 0.42, 0.32);
  const flameGroup = new THREE.Group();
  scene.add(flameGroup);

  let anchors = [];
  let flameMeshes = [];

  function syncFromProps(props = []) {
    anchors = [
      { x: -4, y: 1.4, z: -3, boost: 1.4 }, // Valley campfire
      { x: -24, y: 1.5, z: -44, boost: 1.1 }, // Cliff cave
      { x: -12, y: 1.2, z: 36, boost: 0.9 }, // Trail shelter
      { x: SEA_DOCK.x - 2.6, y: SEA_DOCK.deckY + 2.6, z: SEA_DOCK.zEnd - 0.6, boost: 1.0 },
      { x: SEA_DOCK.x + 2.6, y: SEA_DOCK.deckY + 2.6, z: SEA_DOCK.zEnd - 0.6, boost: 1.0 },
    ];
    for (const p of props) {
      if (p.kind === "torch_post" || p.kind === "lamp_post") {
        const y = getTerrainHeight(p.x || 0, p.z || 0) + 2.75;
        anchors.push({ x: p.x || 0, y, z: p.z || 0, boost: 1.0 });
      }
    }

    while (flameMeshes.length < anchors.length) {
      const m = new THREE.Mesh(flameGeo, flameMat);
      m.raycast = () => {};
      flameGroup.add(m);
      flameMeshes.push(m);
    }
    for (let i = 0; i < flameMeshes.length; i++) {
      const m = flameMeshes[i];
      if (i < anchors.length) {
        m.visible = true;
        m.position.set(anchors[i].x, anchors[i].y, anchors[i].z);
      } else {
        m.visible = false;
      }
    }
  }

  function update(focusX, focusZ, t, torchGlowFactor) {
    const activeFactor = Math.max(0.12, torchGlowFactor);
    flameMat.opacity = Math.min(1, 0.4 + torchGlowFactor * 0.6);
    for (let i = 0; i < anchors.length; i++) {
      const m = flameMeshes[i];
      if (m && m.visible) {
        const flick = 0.85 + Math.sin(t * 9.5 + i * 2.1) * 0.18;
        const sc = (0.55 + torchGlowFactor * 0.7) * flick;
        m.scale.set(sc, sc * 1.25, sc);
      }
    }

    // Pick 5 closest anchors to focus point without reallocating
    const scored = anchors
      .map((a, idx) => ({
        a,
        idx,
        d2: (a.x - focusX) * (a.x - focusX) + (a.z - focusZ) * (a.z - focusZ),
      }))
      .sort((p, q) => p.d2 - q.d2);

    for (let i = 0; i < MAX_POOL; i++) {
      const light = pool[i];
      const entry = scored[i];
      if (!entry) {
        light.intensity = 0;
        continue;
      }
      const flick = 0.9 + Math.sin(t * 10.2 + entry.idx * 1.7) * 0.14;
      light.position.set(entry.a.x, entry.a.y + 0.3, entry.a.z);
      light.intensity = activeFactor * 3.1 * entry.a.boost * flick;
    }
  }

  return { syncFromProps, update };
}

export function createFencesAndPalisades(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // Sharpened Fence Post Prototype & Double Horizontal Rail Prototype
  const postVox = new Vox(4101);
  postVox.box(-1, 0, -1, 1, 8, 1, "woodDark");
  postVox.put(0, 9, 0, "wood");
  const postProto = buildVoxelMesh(postVox, { scale: 0.16 });

  const tallPostVox = new Vox(4105);
  tallPostVox.box(-1, 0, -1, 1, 11, 1, "woodDark");
  tallPostVox.box(-1, 10, -1, 1, 12, 1, "oak");
  const tallPostProto = buildVoxelMesh(tallPostVox, { scale: 0.18 });

  const railVox = new Vox(4111);
  railVox.box(-4, 2, -1, 4, 3, 0, "oak");
  railVox.box(-4, 5, -1, 4, 6, 0, "wood");
  const railProto = buildVoxelMesh(railVox, { scale: 0.16 });

  const palisadeVox = new Vox(4121);
  palisadeVox.box(-2, 0, -1, 0, 12, 1, "woodDark");
  palisadeVox.box(1, 0, -1, 2, 11, 1, "oak");
  palisadeVox.put(-1, 13, 0, "wood");
  palisadeVox.put(1, 12, 0, "woodLight");
  const palisadeProto = buildVoxelMesh(palisadeVox, { scale: 0.18 });

  const entries = [];
  const addFenceSpan = (x0, z0, x1, z1, isPalisade = false, skipGate = false) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return;
    const yaw = Math.atan2(dx, dz);
    const step = isPalisade ? 0.92 : 1.35;
    const count = Math.max(1, Math.round(len / step));

    for (let i = 0; i <= count; i++) {
      const u = i / count;
      const px = x0 + dx * u;
      const pz = z0 + dz * u;
      if (skipGate && Math.hypot(px - CHICKEN_COOP_FENCE.gateX, pz - CHICKEN_COOP_FENCE.gateZ) < CHICKEN_COOP_FENCE.gateHalfW - 0.1) {
        continue;
      }
      const py = getTerrainHeight(px, pz) - 0.08;
      const nearGatePost =
        skipGate &&
        Math.abs(Math.hypot(px - CHICKEN_COOP_FENCE.gateX, pz - CHICKEN_COOP_FENCE.gateZ) - CHICKEN_COOP_FENCE.gateHalfW) < 0.85;

      entries.push({
        mesh: isPalisade ? palisadeProto : nearGatePost ? tallPostProto : postProto,
        x: px,
        y: py,
        z: pz,
        rotY: isPalisade ? yaw + Math.PI * 0.5 : yaw,
        scale: 1,
      });

      if (!isPalisade && i < count) {
        const mx = x0 + dx * ((i + 0.5) / count);
        const mz = z0 + dz * ((i + 0.5) / count);
        if (skipGate && Math.hypot(mx - CHICKEN_COOP_FENCE.gateX, mz - CHICKEN_COOP_FENCE.gateZ) < CHICKEN_COOP_FENCE.gateHalfW) {
          continue;
        }
        entries.push({
          mesh: railProto,
          x: mx,
          y: getTerrainHeight(mx, mz) - 0.05,
          z: mz,
          rotY: yaw + Math.PI * 0.5,
          scale: 1,
        });
      }
    }
  };

  // Continuous Wooden Protection Fence around the Chicken Coop (open gate on the north valley trail side)
  const cf = CHICKEN_COOP_FENCE;
  addFenceSpan(cf.minX, cf.minZ, cf.maxX, cf.minZ, false, true);
  addFenceSpan(cf.maxX, cf.minZ, cf.maxX, cf.maxZ, false, false);
  addFenceSpan(cf.maxX, cf.maxZ, cf.minX, cf.maxZ, false, false);
  addFenceSpan(cf.minX, cf.maxZ, cf.minX, cf.minZ, false, false);

  // Heavy Tribal Palisade Defenses on the outer forest edges of the hunter camp
  for (const seg of VILLAGE_PALISADE_SEGMENTS) {
    addFenceSpan(seg.x0, seg.z0, seg.x1, seg.z1, true, false);
  }

  const merged = mergeVoxelMeshInstances(entries, {
    castShadow: true,
    receiveShadow: true,
  });
  if (merged) group.add(merged);

  return { group };
}
