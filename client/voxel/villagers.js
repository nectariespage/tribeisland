// Articulated Primitive Hunter Villagers (Kids, Adults, Elders; Hunters, Woodcutters, Merchants,
// Alchemists, Preachers, Dock Fishers), Fights/Reconciliation, Helping Fallen Villagers, Tree Chop/Plant,
// and Rustic Woodland World Props.

import * as THREE from "three";
import {
  CHICKEN_COOP_FENCE,
  SEA_DOCK,
  VILLAGE_PALISADE_SEGMENTS,
  getBridgeDeckAt,
  getDockDeckAt,
  getIslandMargin,
  getRiverInfo,
  getWalkSurfaceHeight,
  getTerrainHeight,
} from "./terrain.js";
import { Vox, buildVoxelMesh, mergeVoxelMeshInstances } from "./vox.js";
import { generateStaticName, resolveRoleForSeed } from "./world_rules.js";

const SKIN_TONES = ["#f0c39b", "#e0ab7f", "#c6895e", "#945b3a", "#f2cfa8"];
const PANTS_COLORS = ["#5a402c", "#4b382a", "#664c34", "#3d4d38", "#584435"];
const HIDE_TUNICS = ["#8f5a34", "#6e4c32", "#4e6b42", "#9e6d40", "#7d4530", "#5d5040"];

function clampVillagerToIsland(x, z, minMargin = 2.2) {
  if (getDockDeckAt(x, z)) return [x, z];
  if (getIslandMargin(x, z) >= minMargin) return [x, z];
  const r = Math.hypot(x, z);
  if (r < 0.001) return [0, 0];
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    if (getIslandMargin(x * mid, z * mid) >= minMargin) lo = mid;
    else hi = mid;
  }
  return [x * lo, z * lo];
}

function pushOutsideSegment(x, z, ax, az, bx, bz, minClear) {
  const vx = bx - ax;
  const vz = bz - az;
  const l2 = vx * vx + vz * vz;
  const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2)) : 0;
  const cx = ax + vx * t;
  const cz = az + vz * t;
  const dx = x - cx;
  const dz = z - cz;
  const d = Math.hypot(dx, dz);
  if (d < minClear) {
    if (d > 1e-4) {
      return [cx + (dx / d) * minClear, cz + (dz / d) * minClear];
    }
    const len = Math.sqrt(l2) || 1;
    return [cx + (-vz / len) * minClear, cz + (vx / len) * minClear];
  }
  return [x, z];
}

function buildPrimitiveToolMesh(toolKind, s, seedOff = 0) {
  const tv = new Vox(510 + seedOff);
  if (toolKind === "stone_pickaxe") {
    tv.box(0, -1, 0, 0, 0, 7, "woodDark");
    tv.box(-3, 0, 6, 3, 0, 7, "granite");
    tv.put(-4, 0, 5, "stone");
    tv.put(4, 0, 5, "stone");
    tv.put(0, 0, 6, "leather");
  } else if (toolKind === "flint_spear") {
    tv.box(0, -5, 0, 0, 9, 0, "oak");
    tv.box(-1, 10, 0, 1, 12, 0, "stone");
    tv.put(0, 13, 0, "concrete");
    tv.put(0, 9, 1, "#d95338");
  } else if (toolKind === "forage_basket") {
    tv.box(-1, -4, -1, 2, -1, 2, "crate");
    tv.box(0, -1, 0, 1, 0, 1, "#4e8e44");
    tv.put(1, -1, 1, "#e25848");
  } else if (toolKind === "merchant_pack") {
    tv.box(-1, -3, -1, 2, 0, 2, "#c8963e");
    tv.put(0, 0, 0, "#f5d76e", 0.6);
    tv.put(1, 0, 1, "#d95338");
  } else if (toolKind === "potion_vial") {
    tv.box(0, -2, 0, 1, 1, 1, "#4ce8e0", 1.15);
    tv.put(0, 2, 0, "woodDark");
  } else if (toolKind === "prayer_staff" || toolKind === "elder_staff") {
    tv.box(0, -6, 0, 0, 9, 0, "woodDark");
    if (toolKind === "prayer_staff") {
      tv.box(-1, 9, 0, 1, 11, 0, "#f5d76e", 0.9);
      tv.put(0, 12, 0, "#fff2b2", 1.2);
    } else {
      tv.put(0, 9, 1, "oak");
    }
  } else if (toolKind === "fishing_rod") {
    tv.box(0, -2, 0, 0, 0, 11, "oak");
    tv.box(0, -4, 11, 0, 0, 11, "#d8e6f0");
    tv.put(0, -5, 11, "#50a8d8");
  } else if (toolKind === "none") {
    tv.put(0, 0, 0, "oak");
  } else {
    // "rock_axe"
    tv.box(0, -1, 0, 0, 0, 6, "woodDark");
    tv.box(0, -1, 5, 0, 2, 7, "granite");
    tv.box(0, 0, 7, 0, 2, 8, "stone");
    tv.put(0, 0, 5, "leather");
  }
  const mesh = buildVoxelMesh(tv, { scale: s * 0.92, depthLayer: 4, castShadow: true });
  return mesh;
}

function createVillagerBadgeSprite(nameStr, subtitleStr) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 68;
  const ctx = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.center.set(0.5, 0.0);
  sprite.raycast = () => {};

  let lastKey = "";
  function updateText(n, sub, highlightHex = null) {
    const key = `${n}|${sub}|${highlightHex || ""}`;
    if (key === lastKey) return;
    lastKey = key;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.font = "700 22px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
    const w1 = ctx.measureText(n).width;
    ctx.font = "600 16px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
    const w2 = ctx.measureText(sub).width;
    const boxW = Math.min(248, Math.max(110, Math.max(w1, w2) + 26));
    const boxH = 56;
    const x0 = (256 - boxW) * 0.5;
    const y0 = 6;
    const r = 10;

    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.arcTo(x0 + boxW, y0, x0 + boxW, y0 + boxH, r);
    ctx.arcTo(x0 + boxW, y0 + boxH, x0, y0 + boxH, r);
    ctx.arcTo(x0, y0 + boxH, x0, y0, r);
    ctx.arcTo(x0, y0, x0 + boxW, y0, r);
    ctx.closePath();
    ctx.fillStyle = highlightHex || "rgba(20, 28, 22, 0.84)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255, 240, 200, 0.35)";
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "700 21px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
    ctx.fillStyle = "#fff8eb";
    ctx.fillText(n, 128, y0 + 20, boxW - 14);

    ctx.font = "600 15px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
    ctx.fillStyle = "#d9c298";
    ctx.fillText(sub, 128, y0 + 41, boxW - 14);

    tex.needsUpdate = true;
    sprite.scale.set(1.55, 0.42, 1);
  }

  updateText(nameStr, subtitleStr);
  sprite.userData.updateText = updateText;
  sprite.userData.dispose = () => {
    tex.dispose();
    mat.dispose();
  };
  return sprite;
}

export function buildVillagerRig(villager, index = 0) {
  const root = new THREE.Group();
  const s = 0.14;
  const ageGroup = villager.ageGroup || "adult";
  const role = resolveRoleForSeed(villager);
  const skin = SKIN_TONES[index % SKIN_TONES.length];
  const pants = PANTS_COLORS[index % PANTS_COLORS.length];
  const tunic =
    role === "merchant"
      ? "#c26938"
      : role === "alchemist"
        ? "#3d5e73"
        : role === "preacher"
          ? "#724c78"
          : villager.shirtColor || HIDE_TUNICS[index % HIDE_TUNICS.length];
  const headband = villager.hatColor || "#c85d38";

  // 1. Fur-trimmed hide tunic torso
  const torsoVox = new Vox(101 + index);
  torsoVox.box(-2, 0, -1, 2, 5, 2, tunic);
  torsoVox.box(-2, 4, -1, 2, 5, 2, role === "preacher" ? "#f5e9c6" : "cream");
  torsoVox.box(-2, 0, -2, -1, 3, -1, role === "merchant" ? "#d4a64a" : "leather");
  torsoVox.put(0, 2, 2, role === "alchemist" ? "#4ce8e0" : "leather");
  torsoVox.put(1, 3, 2, "leather");
  const torso = buildVoxelMesh(torsoVox, { scale: s });
  torso.position.y = 4 * s;
  root.add(torso);

  // 2. Head + Age-specific Hair (silver for elders) + Role headwear
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 9.06 * s, 0);
  const headVox = new Vox(201 + index);
  headVox.box(-2, 0, -2, 2, 4, 2, skin);
  headVox.put(-1, 1.5, 2, "#181a20");
  headVox.put(1, 1.5, 2, "#181a20");
  const hairCol = ageGroup === "elder" ? "#d5d8de" : ageGroup === "kid" ? "#6b4728" : "#2f241c";
  headVox.box(-2, 3.4, -2, 2, 4.8, 2, hairCol);
  headVox.box(-2, 2.8, -2, 2, 3.5, 2, headband);
  if (ageGroup === "elder") {
    // Silver elder beard / fringe
    headVox.box(-1, -0.5, 2, 1, 0.8, 2, "#d8dce2");
  }
  if (role === "merchant") {
    headVox.box(-3, 4.0, -3, 3, 4.6, 3, "#c27d32");
    headVox.put(2, 5, 0, "#f5d76e");
  } else if (role === "alchemist") {
    headVox.box(-2, 4.2, -2, 2, 6, 2, "#3f4f85");
  } else if (role === "preacher") {
    headVox.box(-2, 4.2, -2, 2, 5.2, 2, "#f0dfa8");
  } else if (ageGroup !== "kid") {
    headVox.put(2, 4, -1, "#f2b838");
    headVox.put(2, 5, -1, "#df5246");
  }
  headPivot.add(buildVoxelMesh(headVox, { scale: s, depthLayer: 1 }));
  root.add(headPivot);

  // 3. Legs
  const makeLeg = (seedOff) => {
    const piv = new THREE.Group();
    const lv = new Vox(301 + index + seedOff);
    lv.box(-1, -4, -1, 1, 0, 1, pants);
    lv.box(-1, -4, 0, 1, -2, 2, "leather");
    piv.add(buildVoxelMesh(lv, { scale: s, depthLayer: 2, castShadow: false }));
    return piv;
  };
  const leftLeg = makeLeg(1);
  leftLeg.position.set(1.08 * s, 3.94 * s, 0);
  const rightLeg = makeLeg(2);
  rightLeg.position.set(-1.08 * s, 3.94 * s, 0);
  root.add(leftLeg, rightLeg);

  // 4. Arms + Role Tool
  const makeArm = (seedOff, x0, x1) => {
    const piv = new THREE.Group();
    const av = new Vox(401 + index + seedOff);
    av.box(x0, -2, -1, x1, 0, 1, tunic);
    av.box(x0, -4, -1, x1, -2, 1, skin);
    piv.add(buildVoxelMesh(av, { scale: s, depthLayer: 3, castShadow: false }));
    return piv;
  };
  const leftArm = makeArm(1, 0, 1);
  leftArm.position.set(2.08 * s, 8.6 * s, 0);

  const rightArm = makeArm(2, -1, 0);
  rightArm.position.set(-2.08 * s, 8.6 * s, 0);

  const rolesToTools = {
    woodcutter: "rock_axe",
    miner: "stone_pickaxe",
    hunter: "flint_spear",
    tracker: "rock_axe",
    gatherer: "forage_basket",
    merchant: "merchant_pack",
    alchemist: "potion_vial",
    preacher: "prayer_staff",
    fisher: "fishing_rod",
    elder_storyteller: "elder_staff",
    child: "none",
  };
  const toolKind = villager.tool || rolesToTools[role] || "rock_axe";
  if (toolKind !== "none") {
    const toolMesh = buildPrimitiveToolMesh(toolKind, s, index * 17);
    toolMesh.position.set(-0.5 * s, -3.5 * s, 0.8 * s);
    rightArm.add(toolMesh);
  }

  root.add(leftArm, rightArm);

  const displayName = villager.name || generateStaticName(villager.id, "villager");
  const rolePretty =
    ageGroup === "kid"
      ? "Child"
      : ageGroup === "elder"
        ? "Elder"
        : role.charAt(0).toUpperCase() + role.slice(1);
  const badgeSprite = createVillagerBadgeSprite(displayName, rolePretty);
  if (badgeSprite) {
    badgeSprite.position.set(0, 14.5 * s, 0);
    root.add(badgeSprite);
  }

  root.userData.dispose = () => {
    badgeSprite?.userData?.dispose?.();
    root.traverse((o) => {
      if (o.isMesh && o.geometry) o.geometry.dispose();
    });
  };

  return {
    root,
    headPivot,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    toolKind,
    badgeSprite,
    rolePretty,
    displayName,
  };
}

export class VillagerAgent {
  constructor(data, index) {
    this.id = data.id;
    this.data = data;
    this.index = index;
    this.ageGroup = data.ageGroup || "adult";
    this.role = resolveRoleForSeed(data);
    this.name = data.name || generateStaticName(data.id, "villager");
    this.isDead = false;
    this.ageDays = this.ageGroup === "kid" ? 1 : this.ageGroup === "elder" ? 12 : 4;
    this.isDailyHunter = false;
    this.hunterDay = 0;

    this.rig = buildVillagerRig({ ...data, name: this.name, ageGroup: this.ageGroup, role: this.role }, index);
    this.group = this.rig.root;

    const qAngle = (index * 2.399963) % (Math.PI * 2);
    const qRadius = 1.35 + (index % 4) * 0.45;
    this.queueOffsetX = Math.cos(qAngle) * qRadius;
    this.queueOffsetZ = Math.sin(qAngle) * qRadius;

    this.x = (data.homeX ?? -8) + this.queueOffsetX;
    this.z = (data.homeZ ?? -2) + this.queueOffsetZ;
    this.yaw = qAngle;
    this.baseScale = this.ageGroup === "kid" ? 0.66 : this.ageGroup === "elder" ? 0.94 : 1.0;
    this.scale = this.baseScale;

    this.stopIndex = index % Math.max(1, (data.stops || []).length);
    this.state = data.usesTransit ? "WALK_TO_STOP" : "STROLL";
    this.timer = (index * 1.9) % 4.5;
    this.ridingVehicleId = null;
    this.boardedStopId = null;
    this.phase = index * 1.37;
    this.avoidSide = index % 2 === 0 ? 1 : -1;
    this.smoothDirX = Math.sin(this.yaw);
    this.smoothDirZ = Math.cos(this.yaw);
    this.stuckSec = 0;
    this.initialSanitized = false;

    // Social states: fighting, fallen (needs help up), reconciling, helping, chopping, planting
    this.socialState = "normal"; // "normal" | "fighting" | "fallen" | "reconciling" | "helping" | "chopping" | "planting"
    this.socialTimer = 0;
    this.socialPartner = null;
    this.fightCooldown = 14 + (index % 5) * 6;
    this.targetTreeId = null;
    this.chopSwingAcc = 0;
    this.fisherLastDayTrip = 0;

    // Chickadee tease timers
    this.teaseTimer = 0;
    this.teaseCooldown = 0;
    this.teaseBirdX = this.x;
    this.teaseBirdZ = this.z;

    this.group.position.set(this.x, getWalkSurfaceHeight(this.x, this.z), this.z);
    this.group.scale.setScalar(this.baseScale);
  }

  triggerBirdTease(birdX, birdZ, duration = 3.2) {
    if (this.socialState === "fallen" || this.socialState === "fighting") return;
    this.teaseTimer = Math.max(this.teaseTimer, duration);
    this.teaseBirdX = birdX;
    this.teaseBirdZ = birdZ;
    this.teaseCooldown = duration + 4.5;
  }

  helpUp(helperName = "You") {
    if (this.socialState !== "fallen") return false;
    this.socialState = "reconciling";
    this.socialTimer = 2.6;
    this.fightCooldown = 28;
    this.group.rotation.x = 0;
    this.rig.badgeSprite?.userData?.updateText?.(this.name, `Helped by ${helperName}`, "rgba(38, 92, 54, 0.88)");
    return true;
  }

  sanitizeTarget(rawX, rawZ) {
    let [tx, tz] = clampVillagerToIsland(rawX, rawZ, 2.5);
    if (getDockDeckAt(tx, tz)) return [tx, tz];
    for (let pass = 0; pass < 2; pass++) {
      if (!getBridgeDeckAt(tx, tz) && !getDockDeckAt(tx, tz)) {
        const riv = getRiverInfo(tx, tz);
        const clearRiv = riv.halfWidth + 1.15;
        if (riv.dist < clearRiv) {
          const dx = tx - riv.closestX;
          const dz = tz - riv.closestZ;
          const d = Math.hypot(dx, dz);
          if (d > 0.01) {
            tx = riv.closestX + (dx / d) * clearRiv;
            tz = riv.closestZ + (dz / d) * clearRiv;
          } else {
            tx = riv.closestX - riv.tanZ * clearRiv;
            tz = riv.closestZ + riv.tanX * clearRiv;
          }
        }
      }

      for (const pond of this.ponds || []) {
        const pr = (pond.radius || 6.4) + 1.15;
        const dx = tx - pond.x;
        const dz = tz - pond.z;
        const d = Math.hypot(dx, dz);
        if (d < pr) {
          const ang = d > 0.01 ? Math.atan2(dz, dx) : (this.index * 2.399) % (Math.PI * 2);
          tx = pond.x + Math.cos(ang) * pr;
          tz = pond.z + Math.sin(ang) * pr;
        }
      }
      for (const obs of this.obstacles || []) {
        const clearR = obs.r + 0.95;
        const dx = tx - obs.x;
        const dz = tz - obs.z;
        const d = Math.hypot(dx, dz);
        if (d < clearR) {
          const ang = d > 0.01 ? Math.atan2(dz, dx) : (this.index * 2.399) % (Math.PI * 2);
          tx = obs.x + Math.cos(ang) * clearR;
          tz = obs.z + Math.sin(ang) * clearR;
        }
      }
      [tx, tz] = clampVillagerToIsland(tx, tz, 2.5);
    }
    return [tx, tz];
  }

  updateFromServer(data) {
    this.data = data;
    if (data.name) this.name = data.name;
  }

  step(dt, t, activeVehicles = [], ponds = [], allVillagers = [], obstacles = [], simCtx = null) {
    if (this.isDead) {
      this.group.visible = false;
      return;
    }
    this.ponds = ponds;
    this.allVillagers = allVillagers;
    this.obstacles = obstacles;
    if (!this.initialSanitized && obstacles.length > 0) {
      const [sx, sz] = this.sanitizeTarget(this.x, this.z);
      this.x = sx;
      this.z = sz;
      this.initialSanitized = true;
    }

    if (this.teaseCooldown > 0) this.teaseCooldown = Math.max(0, this.teaseCooldown - dt);
    if (this.fightCooldown > 0) this.fightCooldown = Math.max(0, this.fightCooldown - dt);

    // Update badge visibility & role label
    if (this.rig.badgeSprite && simCtx?.focusX !== undefined) {
      const dCam = Math.hypot(this.x - simCtx.focusX, this.z - simCtx.focusZ);
      this.rig.badgeSprite.visible = dCam < 34;
    }

    // 1. Fallen villager waiting on ground to be helped up!
    if (this.socialState === "fallen") {
      this.socialTimer -= dt;
      const surfY = getWalkSurfaceHeight(this.x, this.z);
      this.group.position.set(this.x, surfY + 0.14, this.z);
      this.group.rotation.set(-Math.PI * 0.44, this.yaw, 0);
      this.group.scale.setScalar(this.baseScale);
      this.rig.leftArm.rotation.x = -2.2 + Math.sin(t * 5.2) * 0.25;
      this.rig.rightArm.rotation.x = -1.6 + Math.cos(t * 4.5) * 0.2;
      this.rig.badgeSprite?.userData?.updateText?.(this.name, "Fallen — Needs Help!", "rgba(156, 46, 38, 0.9)");
      if (this.socialTimer <= 0) {
        this.helpUp("Self");
      }
      return;
    }
    this.group.rotation.x = 0;

    // 2. Fighting / Scuffling state -> knocks one down -> get over it & reconcile
    if (this.socialState === "fighting") {
      this.socialTimer -= dt;
      const partner = this.socialPartner;
      if (!partner || partner.isDead || partner.socialState !== "fighting") {
        this.socialState = "reconciling";
        this.socialTimer = 2.4;
      } else {
        const dx = partner.x - this.x;
        const dz = partner.z - this.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.35) {
          this.walkToward(partner.x, partner.z, 2.4, dt, false);
        } else {
          this.yaw = Math.atan2(dx, dz);
          this.rig.leftArm.rotation.x = -1.4 + Math.sin(t * 15 + this.phase) * 0.85;
          this.rig.rightArm.rotation.x = -1.4 - Math.sin(t * 15 + this.phase) * 0.85;
          this.rig.leftLeg.rotation.x = Math.sin(t * 9) * 0.25;
          this.rig.rightLeg.rotation.x = -Math.sin(t * 9) * 0.25;
        }
        this.rig.badgeSprite?.userData?.updateText?.(this.name, "Quarreling!", "rgba(176, 86, 28, 0.9)");
        if (this.socialTimer <= 0) {
          // One villager gets knocked down, the other gets over it quickly
          if (this.index % 2 === partner.index % 2 ? this.id > partner.id : this.index % 2 === 1) {
            this.socialState = "fallen";
            this.socialTimer = 18;
            partner.socialState = "reconciling";
            partner.socialTimer = 3.0;
            simCtx?.onEvent?.(`${partner.name} & ${this.name} had a scuffle — ${this.name} needs helping up!`);
          } else {
            this.socialState = "reconciling";
            this.socialTimer = 3.0;
          }
          this.socialPartner = null;
          this.fightCooldown = 36;
        }
      }
      const surfY = getWalkSurfaceHeight(this.x, this.z);
      this.group.position.set(this.x, surfY, this.z);
      this.group.rotation.y = this.yaw;
      this.group.scale.setScalar(this.baseScale);
      return;
    }

    // 3. Reconciling after a scuffle ("got over it")
    if (this.socialState === "reconciling") {
      this.socialTimer -= dt;
      this.rig.leftArm.rotation.x = -2.0 + Math.sin(t * 8) * 0.3;
      this.rig.rightArm.rotation.x = -0.35;
      this.rig.headPivot.rotation.y = Math.sin(t * 4) * 0.22;
      this.rig.badgeSprite?.userData?.updateText?.(this.name, "Made Peace", "rgba(44, 102, 68, 0.88)");
      if (this.socialTimer <= 0) {
        this.socialState = "normal";
        this.rig.badgeSprite?.userData?.updateText?.(this.name, this.rig.rolePretty);
      }
      const surfY = getWalkSurfaceHeight(this.x, this.z);
      this.group.position.set(this.x, surfY, this.z);
      this.group.rotation.y = this.yaw;
      this.group.scale.setScalar(this.baseScale);
      return;
    }

    // 4. Helping a fallen villager back up!
    if (this.socialState === "helping") {
      const target = this.socialPartner;
      if (!target || target.socialState !== "fallen" || target.isDead) {
        this.socialState = "normal";
        this.socialPartner = null;
      } else {
        const res = this.walkToward(target.x, target.z, 2.75, dt, false);
        const stride = res.moveRatio > 0.08 ? Math.sin(t * 8.2 + this.phase) * 0.58 : 0;
        this.rig.leftLeg.rotation.x = stride;
        this.rig.rightLeg.rotation.x = -stride;
        this.rig.leftArm.rotation.x = -0.6;
        this.rig.rightArm.rotation.x = -0.6;
        this.rig.badgeSprite?.userData?.updateText?.(this.name, `Helping ${target.name}`, "rgba(44, 102, 68, 0.88)");
        if (res.arrived || Math.hypot(target.x - this.x, target.z - this.z) < 1.35) {
          target.helpUp(this.name);
          simCtx?.onEvent?.(`${this.name} helped ${target.name} back up!`);
          this.socialState = "reconciling";
          this.socialTimer = 1.6;
          this.socialPartner = null;
        }
        const surfY = getWalkSurfaceHeight(this.x, this.z);
        this.group.position.set(this.x, surfY, this.z);
        this.group.rotation.y = this.yaw;
        this.group.scale.setScalar(this.baseScale);
        return;
      }
    }

    // Scan for a fallen villager nearby to help up (if adult & normal)
    if (this.socialState === "normal" && this.ageGroup !== "kid") {
      const fallenPeer = allVillagers.find(
        (v) => v !== this && !v.isDead && v.socialState === "fallen" && Math.hypot(v.x - this.x, v.z - this.z) < 22,
      );
      if (fallenPeer) {
        this.socialState = "helping";
        this.socialPartner = fallenPeer;
      } else if (this.fightCooldown <= 0 && this.ageGroup === "adult" && this.role !== "preacher" && !this.isDailyHunter) {
        const brawlPeer = allVillagers.find(
          (v) =>
            v !== this &&
            !v.isDead &&
            v.ageGroup === "adult" &&
            v.socialState === "normal" &&
            v.fightCooldown <= 0 &&
            v.role !== "preacher" &&
            !v.isDailyHunter &&
            Math.hypot(v.x - this.x, v.z - this.z) < 4.5,
        );
        if (brawlPeer && Math.random() < dt * 0.25) {
          this.socialState = "fighting";
          this.socialTimer = 4.2;
          this.socialPartner = brawlPeer;
          brawlPeer.socialState = "fighting";
          brawlPeer.socialTimer = 4.2;
          brawlPeer.socialPartner = this;
        }
      }
    }

    // 5. Chickadee teasing reaction
    if (this.teaseTimer > 0) {
      this.teaseTimer = Math.max(0, this.teaseTimer - dt);
      const bdx = this.teaseBirdX - this.x;
      const bdz = this.teaseBirdZ - this.z;
      if (Math.hypot(bdx, bdz) > 0.1) {
        const targetYaw = Math.atan2(bdx, bdz);
        let diff = targetYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += Math.max(-dt * 6, Math.min(dt * 6, diff));
      }
      this.rig.leftLeg.rotation.x *= 0.85;
      this.rig.rightLeg.rotation.x *= 0.85;
      this.rig.headPivot.rotation.x = -0.38;
      this.rig.headPivot.rotation.y = Math.sin(t * 5.2 + this.phase) * 0.25;
      this.rig.leftArm.rotation.x = -2.4 + Math.sin(t * 11.5) * 0.35;
      this.rig.rightArm.rotation.x = -0.25;
      const surfY = getWalkSurfaceHeight(this.x, this.z);
      this.group.position.set(this.x, surfY, this.z);
      this.group.rotation.y = this.yaw;
      this.group.scale.setScalar(this.baseScale);
      return;
    }

    this.rig.headPivot.rotation.x *= 0.82;

    // 6. Role-driven AI: Woodcutter tree chopping/planting, Single Daily Hunter, Night Campfire Gathering, Dock Fishers
    let roleSubtitle = this.rig.rolePretty;
    let movingSpeed = 0;

    if (this.role === "woodcutter" && simCtx?.forestTrees && this.ageGroup === "adult") {
      const trees = simCtx.forestTrees;
      if (!this.targetTreeId) {
        const nextJob = trees.pickVillagerWorkTarget?.(this.x, this.z);
        if (nextJob) {
          this.targetTreeId = nextJob.id;
          this.socialState = nextJob.state === "standing" ? "chopping" : "planting";
        }
      }
      if (this.targetTreeId) {
        const tr = trees.getTreeById?.(this.targetTreeId);
        if (!tr) {
          this.targetTreeId = null;
          this.socialState = "normal";
        } else {
          const dist = Math.hypot(tr.x - this.x, tr.z - this.z);
          if (dist > 1.75) {
            const res = this.walkToward(tr.x, tr.z, 2.3, dt, false);
            movingSpeed = res.arrived ? 0 : res.moveRatio;
            roleSubtitle = tr.state === "standing" ? "Heading to Chop Pine" : "Heading to Plant Pine";
          } else {
            this.yaw = Math.atan2(tr.x - this.x, tr.z - this.z);
            this.rig.leftLeg.rotation.x *= 0.8;
            this.rig.rightLeg.rotation.x *= 0.8;
            if (tr.state === "standing" && this.socialState === "chopping") {
              this.rig.rightArm.rotation.x = -1.1 + Math.sin(t * 9.5) * 0.85;
              this.rig.leftArm.rotation.x = -0.7 + Math.sin(t * 9.5) * 0.4;
              roleSubtitle = "Chopping Firewood";
              this.chopSwingAcc += dt;
              if (this.chopSwingAcc >= 3.2) {
                this.chopSwingAcc = 0;
                trees.fellTree?.(tr.id, this.name);
                this.targetTreeId = null;
                this.socialState = "normal";
              }
            } else if (tr.state === "stump") {
              this.rig.rightArm.rotation.x = -0.9 + Math.sin(t * 5) * 0.25;
              this.rig.leftArm.rotation.x = -0.9 + Math.cos(t * 5) * 0.25;
              roleSubtitle = "Planting Pine Sapling";
              this.chopSwingAcc += dt;
              if (this.chopSwingAcc >= 2.0) {
                this.chopSwingAcc = 0;
                trees.plantSapling?.(tr.id, this.name);
                this.targetTreeId = null;
                this.socialState = "normal";
              }
            } else {
              this.targetTreeId = null;
              this.socialState = "normal";
            }
            this.rig.badgeSprite?.userData?.updateText?.(this.name, roleSubtitle);
            const surfY = getWalkSurfaceHeight(this.x, this.z);
            this.group.position.set(this.x, surfY, this.z);
            this.group.rotation.y = this.yaw;
            this.group.scale.setScalar(this.baseScale);
            return;
          }
        }
      }
    }

    const isNight = Boolean(simCtx?.isNight);
    if (this.isDailyHunter && !isNight) {
      // Single daily hunter patrols deep pine woods!
      roleSubtitle = "Daily Hunter (Tracking)";
      const huntPoints = [
        [-45, -24],
        [44, -20],
        [48, 22],
        [-48, 38],
      ];
      const pt = huntPoints[(this.stopIndex + this.hunterDay) % huntPoints.length];
      const res = this.walkToward(pt[0], pt[1], 2.45, dt, false);
      movingSpeed = res.arrived ? 0 : res.moveRatio;
      if (res.arrived) {
        this.timer -= dt;
        if (this.timer <= 0) {
          this.stopIndex = (this.stopIndex + 1) % huntPoints.length;
          this.timer = 2.4;
        }
      }
    } else if (this.role === "fisher") {
      // Dock fishers fish on the sea dock & haul catches to village during daytime
      const dockSpots = isNight
        ? [[37, 141], [46, 141]]
        : [
            [SEA_DOCK.x, 168],
            [SEA_DOCK.x + (this.index % 2 === 0 ? -1.2 : 1.2), 158],
            [39, 142],
            [-3, -1],
          ];
      roleSubtitle = isNight ? "Dock Fisher (Resting)" : "Dock Fisher (Catching)";
      const pt = dockSpots[this.stopIndex % dockSpots.length];
      const res = this.walkToward(pt[0], pt[1], 2.35, dt, false);
      movingSpeed = res.arrived ? 0 : res.moveRatio;
      if (res.arrived) {
        this.timer -= dt;
        if (this.timer <= 0) {
          this.stopIndex = (this.stopIndex + 1) % dockSpots.length;
          this.timer = 3.0;
        }
      }
    } else if (isNight && Math.hypot(this.x + 4, this.z + 3) < 42) {
      // Evening campfire gathering in north valley (or southern hearth if closer)
      const hearthX = this.z > 32 ? -24 : -4;
      const hearthZ = this.z > 32 ? 61 : -3;
      const gx = hearthX + this.queueOffsetX * 1.45;
      const gz = hearthZ + this.queueOffsetZ * 1.45;
      const res = this.walkToward(gx, gz, 2.0, dt, false);
      movingSpeed = res.arrived ? 0 : res.moveRatio;
      roleSubtitle = this.isDailyHunter ? "Hunter at Feast" : `${this.rig.rolePretty} (Campfire)`;
    } else {
      const stops =
        this.data.stops && this.data.stops.length >= 2
          ? this.data.stops
          : [
              [this.x, this.z],
              [-8, -2],
            ];
      const target = stops[this.stopIndex % stops.length];
      const tx = target[0] + this.queueOffsetX * 0.75;
      const tz = target[1] + this.queueOffsetZ * 0.75;
      const res = this.walkToward(tx, tz, this.ageGroup === "elder" ? 1.55 : this.ageGroup === "kid" ? 2.45 : 2.05, dt, false);
      movingSpeed = res.arrived ? 0 : 0.9 * res.moveRatio;
      if (res.arrived) {
        this.timer -= dt;
        this.rig.headPivot.rotation.y = Math.sin(t * 1.7 + this.phase) * 0.32;
        if (this.timer <= 0) {
          this.stopIndex = (this.stopIndex + 1) % stops.length;
          this.timer = 2.6 + (this.index % 4) * 1.1;
        }
      }
    }

    this.rig.badgeSprite?.userData?.updateText?.(this.name, roleSubtitle);

    this.resolveCollisions(dt);

    const stride = movingSpeed > 0.08 ? Math.sin(t * 8.2 + this.phase) * 0.58 * movingSpeed : 0;
    const bounce = movingSpeed > 0.08 ? Math.abs(Math.sin(t * 8.2 + this.phase)) * 0.08 * movingSpeed : 0;
    this.rig.leftLeg.rotation.x = stride;
    this.rig.rightLeg.rotation.x = -stride;
    this.rig.leftArm.rotation.x = -stride * 0.78;
    const toolIdleLift = this.rig.toolKind === "flint_spear" ? -0.35 : this.rig.toolKind === "fishing_rod" ? -0.55 : -0.45;
    this.rig.rightArm.rotation.x = toolIdleLift + stride * 0.35;
    if (movingSpeed > 0.08) {
      this.rig.headPivot.rotation.y *= 0.85;
    }

    const surfY = getWalkSurfaceHeight(this.x, this.z);
    this.group.position.set(this.x, surfY + bounce, this.z);
    this.group.rotation.y = this.yaw;
    this.group.scale.setScalar(this.baseScale);
  }

  walkToward(rawTx, rawTz, speed, dt, isBoarding = false) {
    const [tx, tz] = isBoarding ? [rawTx, rawTz] : this.sanitizeTarget(rawTx, rawTz);
    const dx = tx - this.x;
    const dz = tz - this.z;
    const dist = Math.hypot(dx, dz);
    const arriveTol = isBoarding ? 0.45 : 0.78;
    if (dist < arriveTol) {
      this.stuckSec = 0;
      return { arrived: true, moveRatio: 0 };
    }

    const goalUx = dx / dist;
    const goalUz = dz / dist;
    let steerX = goalUx;
    let steerZ = goalUz;

    if (!isBoarding && this.allVillagers) {
      for (const other of this.allVillagers) {
        if (other === this || !other.group.visible || other.isDead) continue;
        const vx = this.x - other.x;
        const vz = this.z - other.z;
        const d = Math.hypot(vx, vz);
        if (d < 2.6 && d > 0.0001) {
          const ux = vx / d;
          const uz = vz / d;
          const prox = (2.6 - d) / 2.6;
          const repel = prox * prox * 1.25;
          steerX += ux * repel - uz * prox * 0.75;
          steerZ += uz * repel + ux * prox * 0.75;
        }
      }
    }

    if (!isBoarding && this.obstacles) {
      for (const obs of this.obstacles) {
        const vx = this.x - obs.x;
        const vz = this.z - obs.z;
        const d = Math.hypot(vx, vz);
        const avoidR = obs.r + 1.35;
        if (d < avoidR && d > 0.001) {
          const ux = vx / d;
          const uz = vz / d;
          const prox = (avoidR - d) / avoidR;
          const t1x = -uz;
          const t1z = ux;
          const dot = t1x * goalUx + t1z * goalUz;
          if (Math.abs(dot) > 0.38 && d > obs.r + 0.35) {
            this.avoidSide = dot >= 0 ? 1 : -1;
          }
          const sign = Math.abs(dot) > 0.55 ? (dot >= 0 ? 1 : -1) : this.avoidSide;
          steerX += ux * prox * 1.2 + t1x * sign * prox * 1.5;
          steerZ += uz * prox * 1.2 + t1z * sign * prox * 1.5;
        }
      }
    }

    const sLen = Math.hypot(steerX, steerZ) || 1;
    steerX /= sLen;
    steerZ /= sLen;

    const prevX = this.x;
    const prevZ = this.z;
    const stepLen = Math.min(dist, speed * dt);
    this.x += steerX * stepLen;
    this.z += steerZ * stepLen;

    this.resolveCollisions(dt, isBoarding);

    const actualDx = this.x - prevX;
    const actualDz = this.z - prevZ;
    const actualMove = Math.hypot(actualDx, actualDz);
    const fwdProgress = actualDx * steerX + actualDz * steerZ;
    const moveRatio =
      stepLen > 1e-4 ? Math.max(0, Math.min(1, Math.max(0, fwdProgress > -0.002 ? actualMove : 0) / stepLen)) : 0;

    const blend = Math.min(1, dt * 7.5);
    this.smoothDirX += (steerX - this.smoothDirX) * blend;
    this.smoothDirZ += (steerZ - this.smoothDirZ) * blend;
    const smLen = Math.hypot(this.smoothDirX, this.smoothDirZ) || 1;
    this.smoothDirX /= smLen;
    this.smoothDirZ /= smLen;

    if (moveRatio > 0.12) {
      const targetYaw = Math.atan2(this.smoothDirX, this.smoothDirZ);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = dt * 5.2;
      this.yaw += Math.max(-maxTurn, Math.min(maxTurn, diff * Math.min(1, dt * 6.5)));
    }

    if (!isBoarding) {
      if (moveRatio < 0.25) {
        this.stuckSec += dt;
        if (this.stuckSec >= 0.85) {
          this.stuckSec = 0;
          this.avoidSide *= -1;
          return { arrived: true, moveRatio: 0 };
        }
      } else {
        this.stuckSec = Math.max(0, this.stuckSec - dt * 1.5);
      }
    }

    const reached = Math.hypot(tx - this.x, tz - this.z) <= arriveTol;
    if (reached) this.stuckSec = 0;
    return { arrived: reached, moveRatio };
  }

  resolveCollisions(dt, isBoarding = false) {
    const [ix, iz] = clampVillagerToIsland(this.x, this.z, 2.2);
    this.x = ix;
    this.z = iz;

    if (!getBridgeDeckAt(this.x, this.z) && !getDockDeckAt(this.x, this.z)) {
      const riv = getRiverInfo(this.x, this.z);
      const clearRiv = riv.halfWidth + 0.85;
      if (riv.dist < clearRiv) {
        const dx = this.x - riv.closestX;
        const dz = this.z - riv.closestZ;
        const d = Math.hypot(dx, dz);
        if (d > 0.01) {
          this.x = riv.closestX + (dx / d) * clearRiv;
          this.z = riv.closestZ + (dz / d) * clearRiv;
        } else {
          this.x = riv.closestX - riv.tanZ * clearRiv;
          this.z = riv.closestZ + riv.tanX * clearRiv;
        }
      }
    }

    const cf = CHICKEN_COOP_FENCE;
    if (
      this.x > cf.minX - 0.65 &&
      this.x < cf.maxX + 0.65 &&
      this.z > cf.minZ - 0.65 &&
      this.z < cf.maxZ + 0.65
    ) {
      const dLeft = Math.abs(this.x - (cf.minX - 0.75));
      const dRight = Math.abs(cf.maxX + 0.75 - this.x);
      const dTop = Math.abs(this.z - (cf.minZ - 0.75));
      const dBot = Math.abs(cf.maxZ + 0.75 - this.z);
      const m = Math.min(dLeft, dRight, dTop, dBot);
      if (m === dLeft) this.x = cf.minX - 0.75;
      else if (m === dRight) this.x = cf.maxX + 0.75;
      else if (m === dTop) this.z = cf.minZ - 0.75;
      else this.z = cf.maxZ + 0.75;
    }
    for (const seg of VILLAGE_PALISADE_SEGMENTS) {
      [this.x, this.z] = pushOutsideSegment(this.x, this.z, seg.x0, seg.z0, seg.x1, seg.z1, 0.9);
    }

    for (const pond of this.ponds || []) {
      const pr = (pond.radius || 6.4) + 0.9;
      const pdx = this.x - pond.x;
      const pdz = this.z - pond.z;
      const pd = Math.hypot(pdx, pdz);
      if (pd < pr && pd > 0.001) {
        this.x = pond.x + (pdx / pd) * pr;
        this.z = pond.z + (pdz / pd) * pr;
      }
    }

    if (!isBoarding && this.obstacles) {
      for (const obs of this.obstacles) {
        const odx = this.x - obs.x;
        const odz = this.z - obs.z;
        const od = Math.hypot(odx, odz);
        if (od < obs.r && od > 0.001) {
          this.x = obs.x + (odx / od) * obs.r;
          this.z = obs.z + (odz / od) * obs.r;
        }
      }
    }

    if (!isBoarding && this.allVillagers) {
      const minSep = 1.35;
      for (const other of this.allVillagers) {
        if (other === this || !other.group.visible || other.isDead) continue;
        let dx = this.x - other.x;
        let dz = this.z - other.z;
        let d = Math.hypot(dx, dz);
        if (d < minSep) {
          if (d < 0.001) {
            const ang = (this.index * 2.399) % (Math.PI * 2);
            dx = Math.cos(ang);
            dz = Math.sin(ang);
            d = 1;
          }
          const push = Math.min((minSep - d) * 0.55, dt * 4.5 + 0.08);
          this.x += (dx / d) * push;
          this.z += (dz / d) * push;
        }
      }
    }
  }

  dispose() {
    this.rig.root.userData.dispose?.();
  }
}

const propProtoCache = new Map();
let sharedPondWaterMat = null;

function getSharedPondWaterMaterial() {
  if (!sharedPondWaterMat) {
    sharedPondWaterMat = new THREE.MeshStandardMaterial({
      color: "#4daee0",
      roughness: 0.18,
      metalness: 0.08,
      emissive: new THREE.Color("#1a5b7d"),
      emissiveIntensity: 0.16,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }
  return sharedPondWaterMat;
}

function getPondPropProtos(radius) {
  const r = radius || 6.4;
  const ps = 0.32;
  const s = 0.2;
  const gr = Math.round(r / ps);
  const cacheKey = `pond:${gr}`;
  let cached = propProtoCache.get(cacheKey);
  if (!cached) {
    const pondVox = new Vox(77);
    const rimTones = ["stone", "granite", "concrete2", "leafDark"];
    for (let x = -gr - 3; x <= gr + 3; x++) {
      for (let z = -gr - 3; z <= gr + 3; z++) {
        const d = Math.hypot(x, z);
        if (d >= gr - 0.8 && d <= gr + 2.4) {
          const h = Math.abs((x * 13 + z * 29) % 7);
          const col = d > gr + 1.3 && h < 3 ? "leafDark" : rimTones[h % 3];
          pondVox.put(x, 0, z, col);
          if (d >= gr - 0.2 && d <= gr + 1.1 && h % 3 !== 0) {
            pondVox.put(x, 1, z, col);
          }
        }
      }
    }
    const rimMesh = buildVoxelMesh(pondVox, { scale: ps });

    const padVox = new Vox(79);
    const pads = [
      [-r * 0.38, -r * 0.24, true],
      [r * 0.34, r * 0.28, false],
      [-r * 0.14, r * 0.44, true],
      [r * 0.4, -r * 0.18, false],
    ];
    for (const [lx, lz, hasFlower] of pads) {
      const gx = Math.round(lx / s);
      const gz = Math.round(lz / s);
      padVox.cylinderAxis("y", gx, gz, 1, 2, 2.4, "leaf");
      if (hasFlower) {
        padVox.box(gx - 1, 2, gz, gx + 1, 3, gz + 1, "#f598b6");
        padVox.put(gx, 3, gz, "yellow");
      }
    }
    const padMesh = buildVoxelMesh(padVox, { scale: s, castShadow: false });
    const waterR = Math.max(1.2, (gr - 0.85) * ps);
    cached = { rimMesh, padMesh, waterR };
    propProtoCache.set(cacheKey, cached);
  }
  return cached;
}

function getStandardPropProtoMesh(prop) {
  const s = 0.2;
  // Torch / camp-fire-post prop (and legacy lamp_post mapped to rustic wooden torch post)
  if (prop.kind === "lamp_post" || prop.kind === "torch_post") {
    let m = propProtoCache.get("torch_post");
    if (!m) {
      const v = new Vox(61);
      v.box(-1, 0, -1, 2, 1, 2, "stone");
      v.box(0, 1, 0, 1, 11, 1, "woodDark");
      v.box(-1, 10, 0, 2, 11, 1, "oak");
      v.box(0, 11, 0, 1, 13, 1, "amber", 1.55);
      v.put(0, 14, 0, "#ffd868", 1.7);
      m = buildVoxelMesh(v, { scale: s });
      propProtoCache.set("torch_post", m);
    }
    return m;
  }
  // Wooden chopping log bench (replaces iron city park bench)
  if (prop.kind === "bench" || prop.kind === "log_bench") {
    let m = propProtoCache.get("log_bench");
    if (!m) {
      const v = new Vox(71);
      v.box(-4, 0, -1, -3, 2, 2, "stone");
      v.box(3, 0, -1, 4, 2, 2, "stone");
      v.box(-5, 2, -1, 5, 4, 2, "woodDark");
      v.box(-4, 3, 0, 4, 4, 1, "wood");
      m = buildVoxelMesh(v, { scale: s });
      propProtoCache.set("log_bench", m);
    }
    return m;
  }
  if (prop.kind === "signpost") {
    let m = propProtoCache.get("signpost");
    if (!m) {
      const v = new Vox(81);
      v.box(0, 0, 0, 1, 10, 1, "woodDark");
      v.box(-3, 7, 0, 4, 9, 1, "woodLight");
      v.box(-1, 5, 0, 5, 6, 1, "oak");
      m = buildVoxelMesh(v, { scale: s });
      propProtoCache.set("signpost", m);
    }
    return m;
  }
  if (prop.kind === "chopping_stump") {
    let m = propProtoCache.get("chopping_stump");
    if (!m) {
      const v = new Vox(87);
      v.cylinderAxis("y", 0, 0, 0, 4, 2.5, "woodDark");
      v.cylinderAxis("y", 0, 0, 4, 5, 2.1, "woodLight");
      // Rock axe embedded cleanly in stump
      v.box(0, 5, -1, 1, 8, 1, "granite");
      v.box(0, 7, 1, 1, 9, 5, "oak");
      m = buildVoxelMesh(v, { scale: s });
      propProtoCache.set("chopping_stump", m);
    }
    return m;
  }
  const rawSeed = Math.abs(Math.round((prop.x || 1) * 13 + (prop.z || 1) * 29)) + 91;
  const variant = rawSeed % 8;
  const key = `flower:${variant}`;
  let m = propProtoCache.get(key);
  if (!m) {
    const v = new Vox(91 + variant * 17);
    const blossoms = ["#f6d55c", "#f2a460", "#fcfaf5", "#86c864"];
    const b1 = blossoms[variant % blossoms.length];
    const b2 = blossoms[(variant + 1) % blossoms.length];
    v.sphere(0, 1.1, 0, 2.6, 1.4, 2.3, "leafDark");
    v.sphere(2.1, 0.9, 1.1, 1.9, 1.2, 1.8, "leaf");
    v.sphere(-1.8, 0.8, 0.9, 1.6, 1.1, 1.6, "leafDark");
    v.clear(-6, -4, -6, 6, 0, 6);
    v.put(-1, 2, 0, b1);
    v.put(0, 2, 1, b1);
    v.put(2, 2, 1, b2);
    v.put(-2, 1, 1, b2);
    m = buildVoxelMesh(v, { scale: 0.22 });
    propProtoCache.set(key, m);
  }
  return m;
}

/**
 * Batch all static terrain-grounded WorldProps into minimal GPU draw calls.
 */
export function buildBatchedWorldProps(props, targetGroup) {
  const shadowEntries = [];
  const noShadowEntries = [];

  for (const prop of props || []) {
    const px = prop.x || 0;
    const pz = prop.z || 0;
    const py = getTerrainHeight(px, pz);
    const rotY = prop.yaw || 0;
    if (prop.kind === "pond") {
      const { rimMesh, padMesh, waterR } = getPondPropProtos(prop.radius);
      shadowEntries.push({ mesh: rimMesh, x: px, y: py, z: pz, rotY });
      noShadowEntries.push({ mesh: padMesh, x: px, y: py + 0.05, z: pz, rotY });

      const waterGeo = new THREE.CylinderGeometry(waterR, waterR, 0.2, 32);
      const water = new THREE.Mesh(waterGeo, getSharedPondWaterMaterial());
      water.position.set(px, py + 0.11, pz);
      water.rotation.y = rotY;
      water.receiveShadow = true;
      water.matrixAutoUpdate = false;
      water.updateMatrix();
      water.userData.sharedMaterial = true;
      targetGroup.add(water);
    } else {
      const protoMesh = getStandardPropProtoMesh(prop);
      const casts =
        prop.kind === "lamp_post" ||
        prop.kind === "torch_post" ||
        prop.kind === "bench" ||
        prop.kind === "log_bench" ||
        prop.kind === "signpost" ||
        prop.kind === "chopping_stump";
      if (casts) {
        shadowEntries.push({ mesh: protoMesh, x: px, y: py, z: pz, rotY });
      } else {
        noShadowEntries.push({ mesh: protoMesh, x: px, y: py, z: pz, rotY });
      }
    }
  }

  const mergedShadow = mergeVoxelMeshInstances(shadowEntries, {
    depthLayer: 0,
    castShadow: true,
    receiveShadow: true,
  });
  if (mergedShadow) targetGroup.add(mergedShadow);

  const mergedNoShadow = mergeVoxelMeshInstances(noShadowEntries, {
    depthLayer: 0,
    castShadow: false,
    receiveShadow: true,
  });
  if (mergedNoShadow) targetGroup.add(mergedNoShadow);
}

export function buildWorldPropMesh(prop) {
  const group = new THREE.Group();
  const py = getTerrainHeight(prop.x || 0, prop.z || 0);
  if (prop.kind === "pond") {
    const { rimMesh, padMesh, waterR } = getPondPropProtos(prop.radius);
    const rim = rimMesh.clone();
    rim.userData.sharedProto = true;
    group.add(rim);

    const waterGeo = new THREE.CylinderGeometry(waterR, waterR, 0.2, 32);
    const water = new THREE.Mesh(waterGeo, getSharedPondWaterMaterial());
    water.position.y = 0.11;
    water.receiveShadow = true;
    water.userData.sharedMaterial = true;
    group.add(water);

    const pad = padMesh.clone();
    pad.position.y = 0.05;
    pad.userData.sharedProto = true;
    group.add(pad);
  } else {
    const proto = getStandardPropProtoMesh(prop).clone();
    proto.userData.sharedProto = true;
    group.add(proto);
  }

  group.position.set(prop.x, py, prop.z);
  group.rotation.y = prop.yaw || 0;
  return group;
}
