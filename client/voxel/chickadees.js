// Magical Colorful Chirping Chickadees: perch in pine canopies, coo/chirp all day with shimmering
// pastel song sparkles & gentle Web Audio harmonies, and swoop down to playfully tease hunters!

import * as THREE from "three";
import { Vox, buildVoxelMesh } from "./vox.js";
import { generateStaticName } from "./world_rules.js";

export const CHICKADEE_PALETTES = Object.freeze([
  { name: "Azure Chickadee", body: "#6fd2ff", wing: "#2e78d4", breast: "#fff4d6", crest: "#f8d45c", sparkle: 0x7ae2ff },
  { name: "Marigold Chickadee", body: "#ffd25a", wing: "#e87e2e", breast: "#fff7e2", crest: "#ff5c7a", sparkle: 0xffd86b },
  { name: "Amethyst Chickadee", body: "#c496ff", wing: "#7444c8", breast: "#fae8ff", crest: "#68f0d8", sparkle: 0xd1a8ff },
  { name: "Emerald Chickadee", body: "#62e098", wing: "#258e5a", breast: "#f2ffe6", crest: "#ffd859", sparkle: 0x7affb2 },
  { name: "Coral Chickadee", body: "#ff8c78", wing: "#d44658", breast: "#fff1ea", crest: "#ffd059", sparkle: 0xff9f8c },
  { name: "Turquoise Chickadee", body: "#52e4dc", wing: "#1d8c9e", breast: "#ecffff", crest: "#ff8fb8", sparkle: 0x6ef7ef },
  { name: "Blossom Chickadee", body: "#ff9ed0", wing: "#c84688", breast: "#fff2f8", crest: "#ffe070", sparkle: 0xffb0da },
  { name: "Saffron Chickadee", body: "#ffae48", wing: "#c84232", breast: "#fff4de", crest: "#72dcff", sparkle: 0xffbf5e },
]);

/**
 * Pure helper selecting the nearest hunter villager within tease range of a perch/bird position.
 */
export function selectTeaseTarget(birdPos, villagers = [], maxRange = 34) {
  if (!birdPos || !Array.isArray(villagers) || villagers.length === 0) return null;
  let best = null;
  let bestDist = maxRange;
  for (let i = 0; i < villagers.length; i++) {
    const v = villagers[i];
    if (!v || v.group?.visible === false) continue;
    const vx = Number(v.x);
    const vz = Number(v.z);
    if (!Number.isFinite(vx) || !Number.isFinite(vz)) continue;
    const d = Math.hypot(vx - birdPos.x, vz - birdPos.z);
    if (d < bestDist && (v.teaseCooldown ?? 0) <= 0) {
      bestDist = d;
      best = v;
    }
  }
  return best;
}

function buildChickadeeRig(palette, seed) {
  const root = new THREE.Group();
  const s = 0.145;

  // Plump songbird torso, bright breast, dark cap, white cheeks, tiny orange beak, jewel crest
  const bodyVox = new Vox(seed);
  bodyVox.box(-1, 0, -2, 1, 2, 2, palette.body);
  bodyVox.box(-1, 0, 1, 1, 1, 2, palette.breast);
  bodyVox.box(-1, 2, -1, 1, 4, 2, "#242833");
  // Signature snowy white chickadee cheeks + shiny eyes
  bodyVox.put(-1, 3, 1, "#ffffff");
  bodyVox.put(1, 3, 1, "#ffffff");
  bodyVox.put(-1, 3, 2, "#14161c");
  bodyVox.put(1, 3, 2, "#14161c");
  // Crest jewel tuft & warm orange beak
  bodyVox.put(0, 5, 0, palette.crest, 0.35);
  bodyVox.put(0, 2, 3, "#ff9b30");
  const bodyMesh = buildVoxelMesh(bodyVox, { scale: s, castShadow: true });
  root.add(bodyMesh);

  // Perky animated tail
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 1.2 * s, -2.0 * s);
  const tailVox = new Vox(seed + 11);
  tailVox.box(-1, 0, -3, 1, 0, 0, palette.wing);
  tailVox.put(0, 0, -4, palette.crest, 0.25);
  const tailMesh = buildVoxelMesh(tailVox, { scale: s, castShadow: false });
  tailPivot.add(tailMesh);
  root.add(tailPivot);

  // Articulated flapping left & right wings
  const leftWingPivot = new THREE.Group();
  leftWingPivot.position.set(1.5 * s, 1.8 * s, 0);
  const lwVox = new Vox(seed + 23);
  lwVox.box(0, 0, -2, 2, 0, 1, palette.wing);
  lwVox.put(2, 0, -1, palette.crest, 0.25);
  leftWingPivot.add(buildVoxelMesh(lwVox, { scale: s, castShadow: false }));
  root.add(leftWingPivot);

  const rightWingPivot = new THREE.Group();
  rightWingPivot.position.set(-1.5 * s, 1.8 * s, 0);
  const rwVox = new Vox(seed + 37);
  rwVox.box(-2, 0, -2, 0, 0, 1, palette.wing);
  rwVox.put(-2, 0, -1, palette.crest, 0.25);
  rightWingPivot.add(buildVoxelMesh(rwVox, { scale: s, castShadow: false }));
  root.add(rightWingPivot);

  return {
    root,
    bodyMesh,
    tailPivot,
    leftWingPivot,
    rightWingPivot,
  };
}

export function createChickadeeSystem(scene, opts = {}) {
  const getVillagers = opts.getVillagers || (() => []);
  const getTerrainHeight = opts.getTerrainHeight || (() => 0);

  const group = new THREE.Group();
  scene.add(group);

  let perches = Array.isArray(opts.perches) && opts.perches.length > 0
    ? opts.perches.slice()
    : [
        { x: -16, y: 4.8, z: -12 },
        { x: -2, y: 4.6, z: -18 },
        { x: 6, y: 5.0, z: -10 },
        { x: -24, y: 5.2, z: 6 },
        { x: 4, y: 4.9, z: 16 },
        { x: -12, y: 5.1, z: -26 },
        { x: 10, y: 5.4, z: -26 },
        { x: 28, y: 6.2, z: -8 },
      ];

  const sparklesGroup = new THREE.Group();
  group.add(sparklesGroup);
  const sharedSparkleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);

  // Subtle Web Audio harmonic bird chirp/coo unlocked cleanly on user interaction
  let audioCtx = null;
  let lastSoundAt = 0;

  function unlockAudio() {
    if (typeof window === "undefined") return null;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) {
      try {
        audioCtx = new Ctor();
      } catch {
        return null;
      }
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playChickadeeSong(isTease = false, force = false) {
    const nowSec = performance.now() * 0.001;
    if (!force && nowSec - lastSoundAt < 4.5) return;
    const ctx = unlockAudio();
    if (!ctx || ctx.state !== "running") return;
    lastSoundAt = nowSec;
    try {
      const notes = isTease
        ? [1760, 2093, 1975, 2349]
        : [1568, 1318, 1318];
      notes.forEach((freq, idx) => {
        const t0 = ctx.currentTime + idx * 0.095;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t0);
        osc.frequency.exponentialRampToValueAtTime(freq * (idx === 0 ? 1.04 : 0.94), t0 + 0.08);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(force ? 0.032 : 0.015, t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.12);
      });
    } catch {
      // Ignore Web Audio edge errors
    }
  }

  const birds = [];
  const hitMeshes = [];

  for (let i = 0; i < CHICKADEE_PALETTES.length; i++) {
    const pal = CHICKADEE_PALETTES[i];
    const perchIdx = i % perches.length;
    const p0 = perches[perchIdx];
    const rig = buildChickadeeRig(pal, 2100 + i * 31);
    rig.root.position.set(p0.x, p0.y, p0.z);
    rig.root.userData.chickadeeIndex = i;
    rig.root.traverse((o) => {
      if (o.isMesh) {
        o.userData.chickadeeIndex = i;
        hitMeshes.push(o);
      }
    });
    group.add(rig.root);

    // 3 twinkling song/magic sparkles per chickadee
    const sparkleMat = new THREE.MeshBasicMaterial({
      color: pal.sparkle,
      transparent: true,
      opacity: 0.85,
    });
    const motes = [];
    for (let m = 0; m < 3; m++) {
      const mm = new THREE.Mesh(sharedSparkleGeo, sparkleMat);
      mm.visible = false;
      sparklesGroup.add(mm);
      motes.push({
        mesh: mm,
        life: 0,
        maxLife: 1.1,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }

    const staticName = generateStaticName(`chickadee-${i}`, "chickadee");
    birds.push({
      id: `chickadee-${i}`,
      staticName,
      palette: pal,
      rig,
      perchIdx,
      state: i < 2 ? "SWOOP_TEASE" : "PERCHED",
      stateTimer: 1.2 + (i * 0.9) % 4.2,
      chirpCooldown: 0.4 + (i * 0.5) % 2.1,
      x: p0.x,
      y: p0.y,
      z: p0.z,
      yaw: (i * 1.4) % (Math.PI * 2),
      fromX: p0.x,
      fromY: p0.y,
      fromZ: p0.z,
      toX: p0.x,
      toY: p0.y,
      toZ: p0.z,
      flightT: 0,
      flightDur: 1.4,
      targetVillager: null,
      teaseAngle: i * 0.9,
      motes,
      moteCursor: 0,
      phase: i * 1.73,
    });
  }

  function spawnSparkleMote(bird, speedMul = 1) {
    const mote = bird.motes[bird.moteCursor % bird.motes.length];
    bird.moteCursor++;
    const a = (bird.moteCursor * 2.399 + bird.phase) % (Math.PI * 2);
    mote.x = bird.x + Math.cos(a) * 0.25;
    mote.y = bird.y + 0.35;
    mote.z = bird.z + Math.sin(a) * 0.25;
    mote.vx = Math.cos(a) * 0.45 * speedMul;
    mote.vy = (0.95 + (bird.moteCursor % 3) * 0.22) * speedMul;
    mote.vz = Math.sin(a) * 0.45 * speedMul;
    mote.life = 0;
    mote.maxLife = 0.95;
    mote.mesh.visible = true;
  }

  function setPerches(nextPerches) {
    if (!Array.isArray(nextPerches) || nextPerches.length === 0) return;
    perches = nextPerches.slice();
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      b.perchIdx = (i * 7) % perches.length;
      const p = perches[b.perchIdx];
      b.toX = p.x;
      b.toY = p.y;
      b.toZ = p.z;
      if (b.state === "PERCHED") {
        b.x = p.x;
        b.y = p.y;
        b.z = p.z;
      }
    }
  }

  function getHoverInfo(obj) {
    const idx = obj?.userData?.chickadeeIndex;
    if (typeof idx !== "number" || !birds[idx]) return null;
    const b = birds[idx];
    return {
      id: b.id,
      name: `${b.staticName} (${b.palette.name})`,
      statusLine:
        b.state === "SWOOP_TEASE"
          ? "Chirping & playfully teasing a hunter!"
          : "Singing & cooing in the pine canopy",
    };
  }

  function triggerChirpNear(point) {
    if (!point) return null;
    let best = birds[0];
    let bestD = Infinity;
    for (const b of birds) {
      const d = Math.hypot(b.x - point.x, b.z - point.z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best) {
      spawnSparkleMote(best, 1.3);
      spawnSparkleMote(best, 1.45);
      playChickadeeSong(true, true);
      if (best.state === "PERCHED") {
        const villagers = getVillagers();
        const v = selectTeaseTarget({ x: best.x, z: best.z }, villagers, 42);
        if (v) {
          best.state = "SWOOP_TEASE";
          best.targetVillager = v;
          best.stateTimer = 3.8;
          v.triggerBirdTease?.(best.x, best.z, 3.8);
        }
      }
    }
    return best ? best.palette.name : null;
  }

  function step(dt, t) {
    const villagers = getVillagers();
    const safeDt = Math.max(0.001, Math.min(0.05, dt || 0.016));

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      b.stateTimer -= safeDt;
      b.chirpCooldown -= safeDt;

      if (b.chirpCooldown <= 0) {
        spawnSparkleMote(b, b.state === "SWOOP_TEASE" ? 1.25 : 0.9);
        b.chirpCooldown = b.state === "SWOOP_TEASE" ? 0.36 : 0.85 + ((i * 0.37) % 1.1);
        if (b.state === "SWOOP_TEASE") {
          playChickadeeSong(true, false);
        } else if (i === 0) {
          playChickadeeSong(false, false);
        }
      }

      let wingFlapAmp = 0.12;
      let wingFlapFreq = 5.0;

      if (b.state === "PERCHED") {
        const perch = perches[b.perchIdx % perches.length];
        b.x = perch.x;
        b.z = perch.z;
        b.y = perch.y + Math.abs(Math.sin(t * 4.2 + b.phase)) * 0.08;
        b.yaw = perch.facingYaw ?? Math.sin(t * 1.3 + b.phase) * 0.7;
        b.rig.tailPivot.rotation.x = 0.25 + Math.sin(t * 6.5 + b.phase) * 0.22;
        wingFlapAmp = Math.sin(t * 2.4 + b.phase) > 0.7 ? 0.55 : 0.06;
        wingFlapFreq = 16.0;

        if (b.stateTimer <= 0) {
          const target = selectTeaseTarget({ x: b.x, z: b.z }, villagers, 34);
          if (target && (i % 2 === 0 || b.moteCursor % 2 === 1)) {
            b.state = "SWOOP_TEASE";
            b.targetVillager = target;
            b.stateTimer = 4.2;
            b.teaseAngle = Math.atan2(b.z - target.z, b.x - target.x);
            target.triggerBirdTease?.(b.x, b.z, 4.2);
          } else {
            // Hop to another colorful pine canopy perch
            const nextIdx = (b.perchIdx + 3 + (i % 5)) % perches.length;
            const np = perches[nextIdx];
            b.perchIdx = nextIdx;
            b.fromX = b.x;
            b.fromY = b.y;
            b.fromZ = b.z;
            b.toX = np.x;
            b.toY = np.y;
            b.toZ = np.z;
            b.flightT = 0;
            b.flightDur = Math.max(0.9, Math.min(2.4, Math.hypot(np.x - b.x, np.z - b.z) / 9.5));
            b.state = "HOP_TREE";
          }
        }
      } else if (b.state === "HOP_TREE") {
        b.flightT += safeDt / Math.max(0.25, b.flightDur);
        const u = Math.min(1, b.flightT);
        const arch = Math.sin(u * Math.PI) * 2.4;
        const nx = b.fromX + (b.toX - b.fromX) * u;
        const nz = b.fromZ + (b.toZ - b.fromZ) * u;
        const ny = b.fromY + (b.toY - b.fromY) * u + arch;
        const dx = nx - b.x;
        const dz = nz - b.z;
        if (Math.hypot(dx, dz) > 0.002) b.yaw = Math.atan2(dx, dz);
        b.x = nx;
        b.y = ny;
        b.z = nz;
        wingFlapAmp = 0.85;
        wingFlapFreq = 22.0;

        if (u >= 1) {
          b.state = "PERCHED";
          b.stateTimer = 3.2 + (i * 0.7) % 3.4;
        }
      } else if (b.state === "SWOOP_TEASE") {
        if (!b.targetVillager || b.stateTimer <= 0) {
          const perch = perches[b.perchIdx % perches.length];
          b.fromX = b.x;
          b.fromY = b.y;
          b.fromZ = b.z;
          b.toX = perch.x;
          b.toY = perch.y;
          b.toZ = perch.z;
          b.flightT = 0;
          b.flightDur = Math.max(0.9, Math.min(2.2, Math.hypot(perch.x - b.x, perch.z - b.z) / 10.5));
          b.state = "RETURN_PERCH";
          b.targetVillager = null;
        } else {
          const tv = b.targetVillager;
          b.teaseAngle += safeDt * 3.1;
          const vGround = getTerrainHeight(tv.x, tv.z);
          const orbitR = 1.15 + Math.sin(t * 3.2 + b.phase) * 0.35;
          const goalX = tv.x + Math.cos(b.teaseAngle) * orbitR;
          const goalZ = tv.z + Math.sin(b.teaseAngle) * orbitR;
          const goalY = vGround + 2.05 + Math.sin(t * 5.2 + b.phase) * 0.28;

          const lerpF = 1 - Math.exp(-safeDt * 4.8);
          const nx = b.x + (goalX - b.x) * lerpF;
          const ny = b.y + (goalY - b.y) * lerpF;
          const nz = b.z + (goalZ - b.z) * lerpF;
          const dx = nx - b.x;
          const dz = nz - b.z;
          if (Math.hypot(dx, dz) > 0.002) b.yaw = Math.atan2(dx, dz);
          b.x = nx;
          b.y = ny;
          b.z = nz;
          tv.triggerBirdTease?.(b.x, b.z, 0.4);
          wingFlapAmp = 0.92;
          wingFlapFreq = 26.0;
        }
      } else if (b.state === "RETURN_PERCH") {
        b.flightT += safeDt / Math.max(0.25, b.flightDur);
        const u = Math.min(1, b.flightT);
        const arch = Math.sin(u * Math.PI) * 2.1;
        const nx = b.fromX + (b.toX - b.fromX) * u;
        const nz = b.fromZ + (b.toZ - b.fromZ) * u;
        const ny = b.fromY + (b.toY - b.fromY) * u + arch;
        const dx = nx - b.x;
        const dz = nz - b.z;
        if (Math.hypot(dx, dz) > 0.002) b.yaw = Math.atan2(dx, dz);
        b.x = nx;
        b.y = ny;
        b.z = nz;
        wingFlapAmp = 0.85;
        wingFlapFreq = 22.0;

        if (u >= 1) {
          b.state = "PERCHED";
          b.stateTimer = 4.2 + (i * 0.8) % 3.5;
        }
      }

      const flap = Math.sin(t * wingFlapFreq + b.phase) * wingFlapAmp;
      b.rig.leftWingPivot.rotation.z = flap;
      b.rig.rightWingPivot.rotation.z = -flap;
      b.rig.root.position.set(b.x, b.y, b.z);
      b.rig.root.rotation.set(b.state === "PERCHED" ? 0 : 0.14, b.yaw, 0);

      for (const m of b.motes) {
        if (!m.mesh.visible) continue;
        m.life += safeDt;
        if (m.life >= m.maxLife) {
          m.mesh.visible = false;
          continue;
        }
        m.x += m.vx * safeDt;
        m.y += m.vy * safeDt;
        m.z += m.vz * safeDt;
        const p = m.life / m.maxLife;
        const sc = Math.max(0.05, 1.0 - p);
        m.mesh.position.set(m.x, m.y, m.z);
        m.mesh.rotation.y = t * 3.5 + p * 3.0;
        m.mesh.scale.setScalar(sc);
      }
    }
  }

  return {
    group,
    hitMeshes,
    birds,
    setPerches,
    step,
    triggerChirpNear,
    getHoverInfo,
    unlockAudio,
  };
}
