// Dynamic Day/Night Atmosphere, Starry Sky, Pooled Rain/Snow/1%-Ice-Cube Precipitation,
// Night Fireflies, Water Splash Droplets, and Procedural Thunder/Chop/Splash Audio.

import * as THREE from "three";
import { getTerrainHeight } from "./terrain.js";

const RAIN_COUNT = 220;
const SNOW_COUNT = 200;
const ICE_COUNT = 55;
const FIREFLY_COUNT = 42;
const SPLASH_COUNT = 28;

let weatherAudioCtx = null;
function ensureWeatherAudio() {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!weatherAudioCtx) {
    try {
      weatherAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (weatherAudioCtx.state === "suspended") {
    weatherAudioCtx.resume().catch(() => {});
  }
  return weatherAudioCtx;
}

export function playThunderSound() {
  const ctx = ensureWeatherAudio();
  if (!ctx || ctx.state !== "running") return;
  try {
    const sr = ctx.sampleRate;
    const dur = 1.65;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.exp((-i / len) * 2.6);
      const raw = (Math.random() * 2 - 1) * env;
      lp = lp * 0.94 + raw * 0.06;
      ch[i] = lp * 2.8;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime);
  } catch {
    // ignore audio issues
  }
}

export function playSplashSound(intensity = 1.0) {
  const ctx = ensureWeatherAudio();
  if (!ctx || ctx.state !== "running") return;
  try {
    const sr = ctx.sampleRate;
    const dur = 0.24;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const u = i / len;
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-u * 6.0) * 0.65;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(920, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.11 * Math.min(1.4, intensity), ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime);
  } catch {
    // ignore
  }
}

export function playChopWoodSound() {
  const ctx = ensureWeatherAudio();
  if (!ctx || ctx.state !== "running") return;
  try {
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(165, t0);
    osc.frequency.exponentialRampToValueAtTime(58, t0 + 0.11);
    gain.gain.setValueAtTime(0.14, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.14);
  } catch {
    // ignore
  }
}

export function playTribeChime(freqs = [440, 554.37, 659.25]) {
  const ctx = ensureWeatherAudio();
  if (!ctx || ctx.state !== "running") return;
  try {
    freqs.forEach((f, idx) => {
      const t0 = ctx.currentTime + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(0.06, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.2);
    });
  } catch {
    // ignore
  }
}

export function buildDynamicSkyDome(uTimeUniform) {
  const geo = new THREE.SphereGeometry(460, 32, 20);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: uTimeUniform,
      uSunDir: { value: new THREE.Vector3(64, 118, 76).normalize() },
      uTopColor: { value: new THREE.Color(0x4b9ae6) },
      uHorizonColor: { value: new THREE.Color(0xcaeaff) },
      uStarAlpha: { value: 0.0 },
      uStormDim: { value: 0.0 },
      uLightning: { value: 0.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    toneMapped: true,
    vertexShader: `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform float uStarAlpha;
      uniform float uStormDim;
      uniform float uLightning;
      varying vec3 vLocalDir;

      float sHash(vec2 p) {
        vec2 q = fract(p * vec2(127.1, 311.7));
        q += dot(q, q + 34.23);
        return fract(q.x * q.y);
      }
      float sNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x),
          mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec3 dir = normalize(vLocalDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uTopColor, smoothstep(0.02, 0.72, h));

        // Sun / Moon disc glow
        float sunAmt = max(0.0, dot(dir, normalize(uSunDir)));
        vec3 discCol = mix(vec3(1.0, 0.92, 0.75), vec3(0.75, 0.85, 1.0), uStarAlpha);
        col += discCol * (pow(sunAmt, 14.0) * 0.18 + pow(sunAmt, 200.0) * 0.8) * (1.0 - uStormDim * 0.85) * smoothstep(0.0, 0.08, h);

        // Starry night field
        if (uStarAlpha > 0.02 && h > 0.06 && uStormDim < 0.75) {
          vec2 starGrid = floor(vec2(atan(dir.z, dir.x) * 48.0, h * 54.0));
          float sRand = sHash(starGrid);
          if (sRand > 0.968) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 3.2 + sRand * 80.0);
            col += vec3(0.95, 0.97, 1.0) * uStarAlpha * (1.0 - uStormDim) * twinkle * smoothstep(0.06, 0.25, h);
          }
        }

        // Clouds (fluffy white in day, slate overcast during storms)
        if (h > 0.05) {
          vec2 cuv = dir.xz / (h + 0.24) * 1.45 + vec2(uTime * 0.008, uTime * 0.004);
          float c1 = sNoise(cuv);
          float c2 = sNoise(cuv * 2.15 + vec2(7.3, -4.1));
          float cloudCover = mix(0.54, 0.28, uStormDim);
          float cloud = smoothstep(cloudCover, 0.82, c1 * 0.68 + c2 * 0.32);
          float cloudFade = smoothstep(0.05, 0.24, h);
          vec3 cloudCol = mix(
            mix(vec3(0.98, 0.98, 0.99), vec3(0.24, 0.28, 0.36), uStarAlpha * 0.78),
            vec3(0.24, 0.27, 0.34),
            uStormDim
          );
          col = mix(col, cloudCol, cloud * cloudFade * mix(0.46, 0.88, uStormDim));
        }

        col += vec3(0.76, 0.86, 1.0) * uLightning * 0.55;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.raycast = () => {};
  mesh.visible = false;
  return mesh;
}

export function createWeatherAndSkyEffects(scene) {
  const dummy = new THREE.Object3D();

  // 1. Pooled Rain Streaks
  const rainGeo = new THREE.BoxGeometry(0.045, 0.85, 0.045);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xaad8ff,
    transparent: true,
    opacity: 0.62,
  });
  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainInst.frustumCulled = false;
  rainInst.raycast = () => {};
  rainInst.visible = false;
  scene.add(rainInst);
  const rainData = Array.from({ length: RAIN_COUNT }, (_, i) => ({
    ox: ((i * 37) % 100) / 100 - 0.5,
    oz: ((i * 61) % 100) / 100 - 0.5,
    y: ((i * 19) % 100) / 100 * 24,
    speed: 24 + (i % 7) * 2.2,
  }));

  // 2. Pooled Snow Flakes
  const snowGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const snowMat = new THREE.MeshBasicMaterial({
    color: 0xf4f9ff,
    transparent: true,
    opacity: 0.88,
  });
  const snowInst = new THREE.InstancedMesh(snowGeo, snowMat, SNOW_COUNT);
  snowInst.frustumCulled = false;
  snowInst.raycast = () => {};
  snowInst.visible = false;
  scene.add(snowInst);
  const snowData = Array.from({ length: SNOW_COUNT }, (_, i) => ({
    ox: ((i * 43) % 100) / 100 - 0.5,
    oz: ((i * 71) % 100) / 100 - 0.5,
    y: ((i * 23) % 100) / 100 * 22,
    speed: 3.1 + (i % 5) * 0.45,
    phase: i * 0.7,
  }));

  // 3. Pooled Falling Ice Cubes (1% Snow Event!)
  const iceGeo = new THREE.BoxGeometry(0.62, 0.62, 0.62);
  const iceMat = new THREE.MeshStandardMaterial({
    color: 0xbef2ff,
    emissive: 0x3b86b8,
    emissiveIntensity: 0.25,
    roughness: 0.15,
    metalness: 0.05,
    transparent: true,
    opacity: 0.86,
  });
  const iceInst = new THREE.InstancedMesh(iceGeo, iceMat, ICE_COUNT);
  iceInst.frustumCulled = false;
  iceInst.raycast = () => {};
  iceInst.visible = false;
  scene.add(iceInst);
  const iceData = Array.from({ length: ICE_COUNT }, (_, i) => ({
    ox: ((i * 53) % 100) / 100 - 0.5,
    oz: ((i * 29) % 100) / 100 - 0.5,
    y: 4 + ((i * 31) % 100) / 100 * 24,
    speed: 13.5 + (i % 6) * 1.4,
    spin: i * 1.3,
  }));

  // 4. Night Fireflies in Pine Woods
  const flyGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  const flyMat = new THREE.MeshBasicMaterial({
    color: 0xe6ff70,
    transparent: true,
    opacity: 0.85,
  });
  const flyInst = new THREE.InstancedMesh(flyGeo, flyMat, FIREFLY_COUNT);
  flyInst.frustumCulled = false;
  flyInst.raycast = () => {};
  flyInst.visible = false;
  scene.add(flyInst);
  const flyData = Array.from({ length: FIREFLY_COUNT }, (_, i) => {
    const ang = i * 2.39996;
    const rad = 10 + (i % 9) * 8.5;
    const x = -8 + Math.cos(ang) * rad;
    const z = 14 + Math.sin(ang) * rad * 1.25;
    return {
      x,
      z,
      baseY: getTerrainHeight(x, z) + 1.1 + (i % 4) * 0.45,
      phase: i * 1.1,
    };
  });

  // 5. Water Splash Droplets (for Swimming & Water Entry)
  const splashGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  const splashMat = new THREE.MeshBasicMaterial({
    color: 0xe2f7ff,
    transparent: true,
    opacity: 0.85,
  });
  const splashInst = new THREE.InstancedMesh(splashGeo, splashMat, SPLASH_COUNT);
  splashInst.frustumCulled = false;
  splashInst.raycast = () => {};
  scene.add(splashInst);
  const splashData = Array.from({ length: SPLASH_COUNT }, () => ({
    active: false,
    x: 0,
    y: -99,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
  }));
  let splashCursor = 0;

  function emitSplash(x, y, z, count = 8, speed = 2.6) {
    for (let k = 0; k < count; k++) {
      const p = splashData[splashCursor];
      splashCursor = (splashCursor + 1) % SPLASH_COUNT;
      const ang = (k / count) * Math.PI * 2 + Math.random() * 0.5;
      const sp = speed * (0.55 + Math.random() * 0.65);
      p.active = true;
      p.x = x + Math.cos(ang) * 0.25;
      p.y = y + 0.08;
      p.z = z + Math.sin(ang) * 0.25;
      p.vx = Math.cos(ang) * sp;
      p.vy = 1.8 + Math.random() * 1.7;
      p.vz = Math.sin(ang) * sp;
      p.life = 0.55;
    }
  }

  function step({
    dt,
    t,
    focusX,
    focusZ,
    weatherKind,
    iceCubesActive,
    isNight,
    torchGlowFactor,
    sheltered,
  }) {
    const safeDt = Math.max(0.001, Math.min(0.05, dt || 0.016));
    const span = 52;

    // Rain & Thunderstorm Streaks
    const isRaining = weatherKind === "rain" || weatherKind === "thunderstorm";
    rainInst.visible = isRaining;
    if (isRaining) {
      const mul = weatherKind === "thunderstorm" ? 1.25 : 0.9;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const r = rainData[i];
        r.y -= r.speed * mul * safeDt;
        if (r.y < -1) r.y += 25;
        const wx = focusX + r.ox * span;
        const wz = focusZ + r.oz * span;
        dummy.position.set(wx, r.y, wz);
        dummy.rotation.set(0, 0, weatherKind === "thunderstorm" ? 0.18 : 0.08);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        rainInst.setMatrixAt(i, dummy.matrix);
      }
      rainInst.instanceMatrix.needsUpdate = true;
      rainMat.opacity = sheltered ? 0.35 : 0.62;
    }

    // Snow Flakes
    const isSnowing = weatherKind === "snow";
    snowInst.visible = isSnowing;
    if (isSnowing) {
      for (let i = 0; i < SNOW_COUNT; i++) {
        const s = snowData[i];
        s.y -= s.speed * safeDt;
        if (s.y < -0.5) s.y += 23;
        const wx = focusX + s.ox * span + Math.sin(t * 1.4 + s.phase) * 0.85;
        const wz = focusZ + s.oz * span + Math.cos(t * 1.1 + s.phase) * 0.85;
        dummy.position.set(wx, s.y, wz);
        dummy.rotation.set(t + s.phase, t * 0.7, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        snowInst.setMatrixAt(i, dummy.matrix);
      }
      snowInst.instanceMatrix.needsUpdate = true;
    }

    // 1% Chance Falling Ice Cubes in Snow
    const showIce = isSnowing && iceCubesActive;
    iceInst.visible = showIce;
    if (showIce) {
      for (let i = 0; i < ICE_COUNT; i++) {
        const c = iceData[i];
        c.y -= c.speed * safeDt;
        const wx = focusX + c.ox * 44;
        const wz = focusZ + c.oz * 44;
        const floorY = getTerrainHeight(wx, wz);
        if (c.y <= floorY + 0.25) {
          c.y = floorY + 22 + ((i * 7) % 10);
        }
        dummy.position.set(wx, c.y, wz);
        dummy.rotation.set(t * 2.2 + c.spin, t * 1.7 + c.spin, t * 1.3);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        iceInst.setMatrixAt(i, dummy.matrix);
      }
      iceInst.instanceMatrix.needsUpdate = true;
    }

    // Night Fireflies
    const showFlies = (isNight || torchGlowFactor > 0.35) && !isRaining;
    flyInst.visible = showFlies;
    if (showFlies) {
      for (let i = 0; i < FIREFLY_COUNT; i++) {
        const f = flyData[i];
        const fx = f.x + Math.sin(t * 0.8 + f.phase) * 1.6;
        const fz = f.z + Math.cos(t * 0.65 + f.phase) * 1.6;
        const fy = f.baseY + Math.sin(t * 1.9 + f.phase) * 0.55;
        const pulse = (0.45 + 0.55 * Math.sin(t * 4.5 + f.phase)) * Math.min(1, torchGlowFactor * 1.3);
        dummy.position.set(fx, fy, fz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(Math.max(0.05, pulse));
        dummy.updateMatrix();
        flyInst.setMatrixAt(i, dummy.matrix);
      }
      flyInst.instanceMatrix.needsUpdate = true;
    }

    // Water Splash Droplets
    let anySplash = false;
    for (let i = 0; i < SPLASH_COUNT; i++) {
      const p = splashData[i];
      if (!p.active) {
        dummy.position.set(0, -100, 0);
        dummy.scale.setScalar(0.001);
        dummy.updateMatrix();
        splashInst.setMatrixAt(i, dummy.matrix);
        continue;
      }
      anySplash = true;
      p.life -= safeDt;
      if (p.life <= 0) {
        p.active = false;
        dummy.position.set(0, -100, 0);
        dummy.scale.setScalar(0.001);
      } else {
        p.vy -= 9.8 * safeDt;
        p.x += p.vx * safeDt;
        p.y += p.vy * safeDt;
        p.z += p.vz * safeDt;
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(t * 4, t * 3, 0);
        dummy.scale.setScalar(Math.max(0.1, p.life * 1.8));
      }
      dummy.updateMatrix();
      splashInst.setMatrixAt(i, dummy.matrix);
    }
    splashInst.visible = anySplash;
    if (anySplash) {
      splashInst.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    emitSplash,
    step,
  };
}
