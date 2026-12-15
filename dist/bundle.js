// src/main.ts
import * as THREE4 from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// src/platform.ts
var STORAGE_KEY = "retro_mini_drive_records_v1";
var DEFAULT_RECORD = {
  bestDistance: 0,
  bestTimeSec: null,
  clears: 0
};
var memFallback = /* @__PURE__ */ new Map();
function readLocalFallback() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return sanitizeRecord(JSON.parse(raw));
    }
  } catch {
  }
  const mem = memFallback.get(STORAGE_KEY);
  return sanitizeRecord(mem);
}
function writeLocalFallback(record) {
  memFallback.set(STORAGE_KEY, record);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
  }
}
function sanitizeRecord(raw) {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_RECORD };
  }
  const obj = raw;
  const bestDistance = typeof obj.bestDistance === "number" && Number.isFinite(obj.bestDistance) && obj.bestDistance >= 0 ? Math.floor(obj.bestDistance) : 0;
  const bestTimeSec = typeof obj.bestTimeSec === "number" && Number.isFinite(obj.bestTimeSec) && obj.bestTimeSec > 0 ? Math.round(obj.bestTimeSec * 10) / 10 : null;
  const clears = typeof obj.clears === "number" && Number.isFinite(obj.clears) && obj.clears >= 0 ? Math.floor(obj.clears) : 0;
  return { bestDistance, bestTimeSec, clears };
}
async function loadRecords() {
  const storage = window.pillowfort?.storage;
  if (!storage) {
    return readLocalFallback();
  }
  try {
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 500));
    const raw = await Promise.race([storage.get(STORAGE_KEY, null), timeout]);
    if (raw) {
      return sanitizeRecord(raw);
    }
  } catch {
  }
  return { ...DEFAULT_RECORD };
}
async function saveRecords(record) {
  const clean = sanitizeRecord(record);
  const storage = window.pillowfort?.storage;
  if (!storage) {
    writeLocalFallback(clean);
    return;
  }
  try {
    await storage.set(STORAGE_KEY, clean);
  } catch {
    writeLocalFallback(clean);
  }
}

// src/audio.ts
var SFX_FILES = {
  click: "assets/audio/sfx_click.wav",
  crash: "assets/audio/sfx_crash.wav",
  turbo: "assets/audio/sfx_turbo.wav",
  weather: "assets/audio/sfx_weather.wav",
  low_fuel: "assets/audio/sfx_low_fuel.wav",
  goal: "assets/audio/sfx_goal.wav",
  gameover: "assets/audio/sfx_gameover.wav"
};
var RetroAudio = class {
  ctx = null;
  masterGain = null;
  bgmGain = null;
  sfxGain = null;
  engineGain = null;
  engineOsc = null;
  engineSubOsc = null;
  bgmBuffer = null;
  bgmSource = null;
  sfxBuffers = /* @__PURE__ */ new Map();
  unlocked = false;
  loadingStarted = false;
  muted = false;
  bgmWanted = false;
  isMuted() {
    return this.muted;
  }
  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);
      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.36;
      this.bgmGain.connect(this.masterGain);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.72;
      this.sfxGain.connect(this.masterGain);
      this.setupEngineSynth();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {
      });
    }
    this.unlocked = true;
    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.preloadAll();
    }
    if (this.bgmWanted && !this.bgmSource && this.bgmBuffer) {
      this.startBgmLoop();
    }
  }
  setupEngineSynth() {
    if (!this.ctx || !this.masterGain) return;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    filter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = "sawtooth";
    this.engineOsc.frequency.value = 58;
    this.engineOsc.connect(filter);
    this.engineOsc.start();
    this.engineSubOsc = this.ctx.createOscillator();
    this.engineSubOsc.type = "triangle";
    this.engineSubOsc.frequency.value = 29;
    this.engineSubOsc.connect(filter);
    this.engineSubOsc.start();
  }
  async preloadAll() {
    if (!this.ctx) return;
    const decode = async (url) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        return await this.ctx.decodeAudioData(arr);
      } catch {
        return null;
      }
    };
    const bgmPromise = decode("assets/audio/bgm_chiptune.mp3").then((buf) => {
      this.bgmBuffer = buf;
      if (buf && this.bgmWanted && !this.bgmSource && this.unlocked) {
        this.startBgmLoop();
      }
    });
    const sfxPromises = Object.keys(SFX_FILES).map(async (name) => {
      const buf = await decode(SFX_FILES[name]);
      if (buf) this.sfxBuffers.set(name, buf);
    });
    await Promise.all([bgmPromise, ...sfxPromises]);
  }
  startBgmLoop() {
    if (!this.ctx || !this.bgmBuffer || !this.bgmGain) return;
    this.stopBgmLoop();
    const src = this.ctx.createBufferSource();
    src.buffer = this.bgmBuffer;
    src.loop = true;
    src.connect(this.bgmGain);
    src.start(0);
    this.bgmSource = src;
  }
  stopBgmLoop() {
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
        this.bgmSource.disconnect();
      } catch {
      }
      this.bgmSource = null;
    }
  }
  setBgmPlaying(playing) {
    this.bgmWanted = playing;
    if (playing) {
      if (this.unlocked && this.bgmBuffer && !this.bgmSource) {
        this.startBgmLoop();
      }
    } else {
      this.stopBgmLoop();
    }
  }
  updateEngine(speedRatio, turbo, active) {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSubOsc) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const baseFreq = 52 + speedRatio * 58 + (turbo ? 28 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.06);
    const vol = turbo ? 0.085 : 0.052;
    this.engineGain.gain.setTargetAtTime(vol, now, 0.08);
  }
  playSfx(name, volume = 1) {
    if (this.muted || !this.unlocked || !this.ctx || !this.sfxGain) return;
    const buf = this.sfxBuffers.get(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.sfxGain);
    src.start(0);
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }
};

// src/cabinet.ts
import * as THREE2 from "three";

// src/track.ts
import * as THREE from "three";
var COURSE_WIDTH_SCALE = 1.2;
var BELT_WIDTH = 7.4 * COURSE_WIDTH_SCALE;
var BELT_PLANE_LEN = 84;
var BELT_CENTER_Z = -30;
var BELT_LOOP_LENGTH = 120;
var LANE_HALF_WIDTH = 0.92 * COURSE_WIDTH_SCALE;
var OFF_LANE_GRACE = 0.08 * COURSE_WIDTH_SCALE;
function wrapTrackS(s) {
  const m = s % BELT_LOOP_LENGTH;
  return m < 0 ? m + BELT_LOOP_LENGTH : m;
}
function sampleTrack(s) {
  const wrapped = wrapTrackS(s);
  const t = wrapped / BELT_LOOP_LENGTH * Math.PI * 2;
  const centerX = (0.66 * Math.sin(t * 2) + 0.3 * Math.sin(t * 3)) * COURSE_WIDTH_SCALE;
  const splitWave = Math.abs(Math.sin(t * 2));
  const sep = 1.48 * COURSE_WIDTH_SCALE * Math.pow(splitWave, 0.68);
  return {
    centerX,
    sep,
    leftCenter: centerX - sep,
    rightCenter: centerX + sep,
    isIntersection: sep < LANE_HALF_WIDTH * 0.85
  };
}
function evaluateLaneStatus(s, x) {
  const sample = sampleTrack(s);
  const dLeft = Math.abs(x - sample.leftCenter);
  const dRight = Math.abs(x - sample.rightCenter);
  const nearestLane = dLeft <= dRight ? 0 : 1;
  const minDist = Math.min(dLeft, dRight);
  const allowedHalf = LANE_HALF_WIDTH + OFF_LANE_GRACE;
  const distOutside = Math.max(0, minDist - allowedHalf);
  return {
    onLane: distOutside <= 0,
    nearestLane,
    distOutside,
    isIntersection: sample.isIntersection
  };
}
function createBeltTextures() {
  const width = 512;
  const height = 2048;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext("2d");
  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rctx = roughCanvas.getContext("2d");
  ctx.fillStyle = "#20241e";
  ctx.fillRect(0, 0, width, height);
  rctx.fillStyle = "#d8d8d8";
  rctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(255, 248, 225, 0.032)";
  for (let y = 0; y < height; y += 4) {
    ctx.fillRect(0, y, width, 1);
  }
  ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
  for (let x = 0; x < width; x += 6) {
    ctx.fillRect(x, 0, 2, height);
  }
  const xToPx = (wx) => (wx / BELT_WIDTH + 0.5) * width;
  const wToPx = (w) => w / BELT_WIDTH * width;
  const laneHalfPx = wToPx(LANE_HALF_WIDTH);
  const borderPadPx = wToPx(0.08 * COURSE_WIDTH_SCALE);
  ctx.fillStyle = "#141712";
  for (let py = 0; py < height; py++) {
    const s = (height - 1 - py) / height * BELT_LOOP_LENGTH;
    const sample = sampleTrack(s);
    const lx = xToPx(sample.leftCenter);
    const rx = xToPx(sample.rightCenter);
    ctx.fillRect(lx - laneHalfPx - borderPadPx, py, (laneHalfPx + borderPadPx) * 2, 1.5);
    ctx.fillRect(rx - laneHalfPx - borderPadPx, py, (laneHalfPx + borderPadPx) * 2, 1.5);
  }
  for (let py = 0; py < height; py++) {
    const s = (height - 1 - py) / height * BELT_LOOP_LENGTH;
    const sample = sampleTrack(s);
    const lx = xToPx(sample.leftCenter);
    const rx = xToPx(sample.rightCenter);
    const toneShift = Math.sin(py / height * Math.PI * 32) * 4 + Math.cos(py / height * Math.PI * 10) * 3;
    const r = Math.round(224 + toneShift);
    const g = Math.round(216 + toneShift);
    const b = Math.round(192 + toneShift * 0.8);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(lx - laneHalfPx, py, laneHalfPx * 2, 1.5);
    ctx.fillRect(rx - laneHalfPx, py, laneHalfPx * 2, 1.5);
    rctx.fillStyle = "#b4b4b4";
    rctx.fillRect(lx - laneHalfPx, py, laneHalfPx * 2, 1.5);
    rctx.fillRect(rx - laneHalfPx, py, laneHalfPx * 2, 1.5);
  }
  for (let py = 0; py < height; py += 2) {
    const s = (height - 1 - py) / height * BELT_LOOP_LENGTH;
    const sample = sampleTrack(s);
    const centers = sample.isIntersection ? [sample.centerX] : [sample.leftCenter, sample.rightCenter];
    for (const cx of centers) {
      const px = xToPx(cx);
      ctx.fillStyle = "rgba(72, 65, 52, 0.14)";
      ctx.fillRect(px - laneHalfPx * 0.42, py, laneHalfPx * 0.84, 2);
      ctx.fillStyle = "rgba(48, 42, 34, 0.08)";
      ctx.fillRect(px - laneHalfPx * 0.18, py, laneHalfPx * 0.36, 2);
    }
  }
  const intersectionPositions = [0, 30, 60, 90];
  for (const isecS of intersectionPositions) {
    const py = height - 1 - isecS / BELT_LOOP_LENGTH * height;
    const sample = sampleTrack(isecS);
    const cx = xToPx(sample.centerX);
    ctx.save();
    ctx.translate(cx, py);
    ctx.strokeStyle = "rgba(182, 74, 38, 0.42)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(24, 0);
    ctx.lineTo(0, 28);
    ctx.lineTo(-24, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = "rgba(182, 74, 38, 0.48)";
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.lineTo(-7, -7);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(7, -7);
    ctx.lineTo(7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const stripStep = 7.5;
  for (let s = 3.75; s < BELT_LOOP_LENGTH; s += stripStep) {
    const sample = sampleTrack(s);
    const py = height - 1 - s / BELT_LOOP_LENGTH * height;
    const stripW = wToPx(0.76 * COURSE_WIDTH_SCALE);
    const stripH = 10;
    const lanesToMark = sample.isIntersection ? [sample.centerX] : [sample.leftCenter, sample.rightCenter];
    for (const laneX of lanesToMark) {
      const px = xToPx(laneX);
      ctx.fillStyle = "#3a3832";
      ctx.fillRect(px - stripW / 2 - 2, py - stripH / 2 - 2, stripW + 4, stripH + 4);
      const grad = ctx.createLinearGradient(px - stripW / 2, py, px + stripW / 2, py);
      grad.addColorStop(0, "#9fa6ab");
      grad.addColorStop(0.45, "#e2e6e9");
      grad.addColorStop(1, "#8c9398");
      ctx.fillStyle = grad;
      ctx.fillRect(px - stripW / 2, py - stripH / 2, stripW, stripH);
      rctx.fillStyle = "#383838";
      rctx.fillRect(px - stripW / 2, py - stripH / 2, stripW, stripH);
    }
  }
  ctx.fillStyle = "rgba(30, 26, 18, 0.05)";
  for (let y = 0; y < height; y += 3) {
    ctx.fillRect(0, y, width, 1);
  }
  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.ClampToEdgeWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.repeat.set(1, BELT_PLANE_LEN / BELT_LOOP_LENGTH);
  colorMap.anisotropy = 8;
  colorMap.needsUpdate = true;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, BELT_PLANE_LEN / BELT_LOOP_LENGTH);
  roughnessMap.anisotropy = 8;
  roughnessMap.needsUpdate = true;
  return { colorMap, roughnessMap };
}

// src/cabinet.ts
function buildCabinet(enamelTex, steeringWheelScene) {
  const group = new THREE2.Group();
  group.name = "RetroCabinet";
  enamelTex.wrapS = THREE2.RepeatWrapping;
  enamelTex.wrapT = THREE2.RepeatWrapping;
  enamelTex.repeat.set(2, 2);
  const orangeEnamelMat = new THREE2.MeshStandardMaterial({
    color: 16747563,
    roughness: 0.24,
    metalness: 0.18,
    bumpMap: enamelTex,
    bumpScale: 0.03
  });
  const yellowEnamelMat = new THREE2.MeshStandardMaterial({
    color: 16766804,
    roughness: 0.22,
    metalness: 0.12,
    bumpMap: enamelTex,
    bumpScale: 0.02
  });
  const chromeMat = new THREE2.MeshStandardMaterial({
    color: 15265266,
    roughness: 0.12,
    metalness: 0.92
  });
  const darkCasingMat = new THREE2.MeshStandardMaterial({
    color: 2495755,
    roughness: 0.72,
    metalness: 0.15
  });
  const dashDeck = new THREE2.Mesh(new THREE2.BoxGeometry(26, 2.2, 7.6), orangeEnamelMat);
  dashDeck.position.set(0, 1.65, 10.1);
  dashDeck.rotation.x = 0.22;
  dashDeck.receiveShadow = true;
  group.add(dashDeck);
  const dashPlate = new THREE2.Mesh(new THREE2.BoxGeometry(24, 0.24, 5.4), yellowEnamelMat);
  dashPlate.position.set(0, 2.84, 9.75);
  dashPlate.rotation.x = 0.22;
  group.add(dashPlate);
  const dashChromeLip = new THREE2.Mesh(new THREE2.BoxGeometry(26, 0.28, 0.42), chromeMat);
  dashChromeLip.position.set(0, 2.25, 6.55);
  group.add(dashChromeLip);
  const frontHousing = new THREE2.Mesh(new THREE2.BoxGeometry(26, 2.1, 0.55), darkCasingMat);
  frontHousing.position.set(0, 1.05, 6.52);
  group.add(frontHousing);
  const rodSlotFrame = new THREE2.Mesh(new THREE2.BoxGeometry(BELT_WIDTH + 0.2, 0.34, 0.24), chromeMat);
  rodSlotFrame.position.set(0, 0.46, 6.24);
  group.add(rodSlotFrame);
  const rodSlotRecess = new THREE2.Mesh(new THREE2.BoxGeometry(BELT_WIDTH - 0.2, 0.2, 0.28), darkCasingMat);
  rodSlotRecess.position.set(0, 0.46, 6.21);
  group.add(rodSlotRecess);
  for (const sx of [-6, 6]) {
    for (let i = 0; i < 4; i++) {
      const slot = new THREE2.Mesh(new THREE2.BoxGeometry(1.9, 0.08, 0.16), darkCasingMat);
      slot.position.set(sx, 2.78 + i * 0.11, 8.2 + i * 0.48);
      slot.rotation.x = 0.22;
      group.add(slot);
    }
  }
  const turboLampMat = new THREE2.MeshStandardMaterial({
    color: 16738842,
    emissive: 16734720,
    emissiveIntensity: 0.25,
    roughness: 0.2
  });
  const fuelLampMat = new THREE2.MeshStandardMaterial({
    color: 16722714,
    emissive: 16719360,
    emissiveIntensity: 0.15,
    roughness: 0.2
  });
  const weatherLampMat = new THREE2.MeshStandardMaterial({
    color: 16764996,
    emissive: 16760866,
    emissiveIntensity: 1.4,
    roughness: 0.2
  });
  const makeLamp = (x, z, mat) => {
    const bezel = new THREE2.Mesh(new THREE2.CylinderGeometry(0.32, 0.36, 0.2, 16), chromeMat);
    bezel.position.set(x, 2.95, z);
    bezel.rotation.x = 0.22;
    group.add(bezel);
    const bulb = new THREE2.Mesh(new THREE2.SphereGeometry(0.24, 14, 10), mat);
    bulb.position.set(x, 3.06, z - 0.02);
    group.add(bulb);
  };
  makeLamp(-3.4, 8.25, weatherLampMat);
  makeLamp(3.4, 8.25, turboLampMat);
  makeLamp(4.5, 8.45, fuelLampMat);
  const column = new THREE2.Mesh(new THREE2.CylinderGeometry(0.22, 0.26, 1.4, 16), chromeMat);
  column.position.set(0, 2.95, 8.65);
  column.rotation.x = 0.65;
  group.add(column);
  const steeringPivot = new THREE2.Group();
  steeringPivot.position.set(0, 3.35, 9.15);
  steeringPivot.rotation.x = 0.65;
  group.add(steeringPivot);
  const wheel = steeringWheelScene.clone();
  wheel.scale.setScalar(1.26);
  wheel.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  steeringPivot.add(wheel);
  const rivetGeo = new THREE2.SphereGeometry(0.09, 8, 6);
  for (const rx of [-7.6, -5, 5, 7.6]) {
    const rivet = new THREE2.Mesh(rivetGeo, chromeMat);
    rivet.position.set(rx, 2.4, 6.62);
    group.add(rivet);
  }
  return {
    group,
    steeringPivot,
    turboLampMat,
    fuelLampMat,
    weatherLampMat,
    setSteering(angleRad) {
      wheel.rotation.y = -angleRad;
    },
    setTurboLamp(active) {
      turboLampMat.emissiveIntensity = active ? 3.2 : 0.25;
    },
    setFuelWarning(low, timeSec) {
      if (!low) {
        fuelLampMat.emissiveIntensity = 0.15;
      } else {
        fuelLampMat.emissiveIntensity = Math.sin(timeSec * 14) > 0 ? 3.5 : 0.3;
      }
    },
    setWeatherLamp(colorHex) {
      weatherLampMat.color.setHex(colorHex);
      weatherLampMat.emissive.setHex(colorHex);
      weatherLampMat.emissiveIntensity = 1.6;
    }
  };
}

// src/world.ts
import * as THREE3 from "three";
var ROAD_HALF_WIDTH = BELT_WIDTH * 0.5;
var CAR_Z = -0.2;
var UP_AXIS = new THREE3.Vector3(0, 1, 0);
var KyotoDioramaWorld = class {
  group = new THREE3.Group();
  playerGroup = new THREE3.Group();
  beltColorTex;
  beltRoughTex;
  roadMat;
  models;
  scenery = [];
  goalArch;
  // Electro-mechanical pivoting steel rod connecting cabinet front housing to the car
  rodShaft;
  rodCollar;
  rodAnchor = new THREE3.Vector3();
  rodAttach = new THREE3.Vector3();
  rodDir = new THREE3.Vector3();
  rodMid = new THREE3.Vector3();
  // Car visual feedback references
  carMaterials = [];
  carBaseEmissives = [];
  turboFlameL;
  turboFlameR;
  carHeadlight;
  // Off-lane sparks
  sparks = [];
  sparkPositions;
  sparkPoints;
  // Weather lights & particles
  hemiLight;
  dirLight;
  interiorLight;
  rainPoints;
  rainPositions;
  sceneRef;
  currentWeather = "sunny";
  targetFogColor = new THREE3.Color(2759184);
  targetFogDensity = 0.012;
  targetHemiSky = new THREE3.Color(16773332);
  targetHemiGround = new THREE3.Color(5912352);
  targetHemiInt = 1.65;
  targetDirColor = new THREE3.Color(16769448);
  targetDirInt = 2.6;
  targetInteriorColor = new THREE3.Color(16763256);
  targetInteriorInt = 16;
  constructor(scene, models) {
    this.sceneRef = scene;
    this.models = models;
    this.hemiLight = new THREE3.HemisphereLight(16773332, 5912352, 1.65);
    scene.add(this.hemiLight);
    this.dirLight = new THREE3.DirectionalLight(16769448, 2.6);
    this.dirLight.position.set(7, 16, 8);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 48;
    this.dirLight.shadow.camera.left = -16;
    this.dirLight.shadow.camera.right = 16;
    this.dirLight.shadow.camera.top = 26;
    this.dirLight.shadow.camera.bottom = -14;
    this.dirLight.shadow.bias = -5e-4;
    scene.add(this.dirLight);
    this.interiorLight = new THREE3.PointLight(16763256, 18, 38, 1.4);
    this.interiorLight.position.set(0, 6.2, -2.5);
    scene.add(this.interiorLight);
    scene.fog = new THREE3.FogExp2(14074780, 0.018);
    const { colorMap, roughnessMap } = createBeltTextures();
    this.beltColorTex = colorMap;
    this.beltRoughTex = roughnessMap;
    this.roadMat = new THREE3.MeshStandardMaterial({
      map: this.beltColorTex,
      roughnessMap: this.beltRoughTex,
      roughness: 0.88,
      metalness: 0.08
    });
    const roadMesh = new THREE3.Mesh(
      new THREE3.PlaneGeometry(BELT_WIDTH, BELT_PLANE_LEN),
      this.roadMat
    );
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(0, 0, BELT_CENTER_Z);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);
    const groundMat = new THREE3.MeshStandardMaterial({
      color: 4937280,
      roughness: 0.9,
      metalness: 0.02
    });
    const groundMesh = new THREE3.Mesh(new THREE3.PlaneGeometry(180, 180), groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(0, -0.04, -40);
    groundMesh.receiveShadow = true;
    this.group.add(groundMesh);
    const curbMat = new THREE3.MeshStandardMaterial({
      color: 10262670,
      roughness: 0.8,
      metalness: 0.04
    });
    const curbWidth = 1.1;
    const curbX = ROAD_HALF_WIDTH + curbWidth * 0.5;
    for (const sx of [-curbX, curbX]) {
      const curb = new THREE3.Mesh(new THREE3.BoxGeometry(curbWidth, 0.22, BELT_PLANE_LEN), curbMat);
      curb.position.set(sx, 0.11, BELT_CENTER_Z);
      curb.receiveShadow = true;
      this.group.add(curb);
    }
    const carClone = models.car.clone();
    carClone.scale.setScalar(0.95);
    carClone.traverse((c) => {
      const mesh = c;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
          for (const m of mesh.material) {
            if (m.isMeshStandardMaterial) {
              const sm = m;
              this.carMaterials.push(sm);
              this.carBaseEmissives.push(sm.emissive.clone());
            }
          }
        } else if (mesh.material) {
          mesh.material = mesh.material.clone();
          if (mesh.material.isMeshStandardMaterial) {
            const sm = mesh.material;
            this.carMaterials.push(sm);
            this.carBaseEmissives.push(sm.emissive.clone());
          }
        }
      }
    });
    this.playerGroup.add(carClone);
    const bracketMat = new THREE3.MeshStandardMaterial({
      color: 6054763,
      roughness: 0.34,
      metalness: 0.78
    });
    const rearBracket = new THREE3.Mesh(new THREE3.BoxGeometry(0.36, 0.24, 0.32), bracketMat);
    rearBracket.position.set(0, 0.44, 0.88);
    rearBracket.castShadow = true;
    this.playerGroup.add(rearBracket);
    const rivetPin = new THREE3.Mesh(new THREE3.CylinderGeometry(0.08, 0.08, 0.28, 12), bracketMat);
    rivetPin.position.set(0, 0.48, 0.92);
    this.playerGroup.add(rivetPin);
    const rodMat = new THREE3.MeshStandardMaterial({
      color: 11910854,
      roughness: 0.28,
      metalness: 0.78
    });
    this.rodShaft = new THREE3.Mesh(new THREE3.CylinderGeometry(0.115, 0.125, 1, 16), rodMat);
    this.rodShaft.castShadow = true;
    this.rodShaft.receiveShadow = true;
    this.group.add(this.rodShaft);
    const collarMat = new THREE3.MeshStandardMaterial({
      color: 4541266,
      roughness: 0.42,
      metalness: 0.72
    });
    this.rodCollar = new THREE3.Mesh(new THREE3.CylinderGeometry(0.19, 0.21, 0.36, 16), collarMat);
    this.group.add(this.rodCollar);
    const flameGeo = new THREE3.ConeGeometry(0.13, 0.65, 10);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE3.MeshBasicMaterial({
      color: 16754726,
      transparent: true,
      opacity: 0.9
    });
    this.turboFlameL = new THREE3.Mesh(flameGeo, flameMat);
    this.turboFlameL.position.set(-0.32, 0.24, 1.42);
    this.turboFlameL.visible = false;
    this.playerGroup.add(this.turboFlameL);
    this.turboFlameR = new THREE3.Mesh(flameGeo, flameMat);
    this.turboFlameR.position.set(0.32, 0.24, 1.42);
    this.turboFlameR.visible = false;
    this.playerGroup.add(this.turboFlameR);
    this.carHeadlight = new THREE3.SpotLight(16773312, 14, 22, Math.PI / 4.2, 0.55, 1.3);
    this.carHeadlight.position.set(0, 0.8, -0.9);
    this.carHeadlight.target.position.set(0, 0, -10);
    this.playerGroup.add(this.carHeadlight);
    this.playerGroup.add(this.carHeadlight.target);
    this.playerGroup.position.set(0, 0, CAR_Z);
    this.group.add(this.playerGroup);
    this.updateMechanicalRod(0, 0);
    const sparkCount = 40;
    this.sparkPositions = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      this.sparks.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
      this.sparkPositions[i * 3 + 1] = -10;
    }
    const sparkGeo = new THREE3.BufferGeometry();
    sparkGeo.setAttribute("position", new THREE3.BufferAttribute(this.sparkPositions, 3));
    const sparkMat = new THREE3.PointsMaterial({
      color: 16758835,
      size: 0.28,
      transparent: true,
      opacity: 0.95,
      blending: THREE3.AdditiveBlending,
      depthWrite: false
    });
    this.sparkPoints = new THREE3.Points(sparkGeo, sparkMat);
    this.group.add(this.sparkPoints);
    this.populateScenery();
    this.goalArch = this.buildGoalArch();
    this.goalArch.visible = false;
    this.group.add(this.goalArch);
    const rainCount = 420;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 30;
      this.rainPositions[i * 3 + 1] = Math.random() * 9;
      this.rainPositions[i * 3 + 2] = -48 + Math.random() * 58;
    }
    const rainGeo = new THREE3.BufferGeometry();
    rainGeo.setAttribute("position", new THREE3.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE3.PointsMaterial({
      color: 12183039,
      size: 0.16,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    this.rainPoints = new THREE3.Points(rainGeo, rainMat);
    this.group.add(this.rainPoints);
    scene.add(this.group);
    this.setWeather("sunny", true);
    this.syncBeltOffset(0);
  }
  syncBeltOffset(beltDist) {
    const zMax = BELT_CENTER_Z + BELT_PLANE_LEN * 0.5;
    const rawOffset = (beltDist - (zMax - CAR_Z)) / BELT_LOOP_LENGTH;
    const wrapped = (rawOffset % 1 + 1) % 1;
    this.beltColorTex.offset.y = wrapped;
    this.beltRoughTex.offset.y = wrapped;
  }
  updateMechanicalRod(playerX, carY) {
    this.rodAnchor.set(playerX * 0.24, 0.44, 6.26);
    this.rodAttach.set(playerX, 0.44 + carY, CAR_Z + 0.9);
    this.rodDir.subVectors(this.rodAttach, this.rodAnchor);
    const length = this.rodDir.length();
    if (length < 0.01) return;
    this.rodMid.addVectors(this.rodAnchor, this.rodAttach).multiplyScalar(0.5);
    this.rodDir.divideScalar(length);
    this.rodShaft.position.copy(this.rodMid);
    this.rodShaft.scale.set(1, length, 1);
    this.rodShaft.quaternion.setFromUnitVectors(UP_AXIS, this.rodDir);
    this.rodCollar.position.copy(this.rodAnchor);
    this.rodCollar.quaternion.setFromUnitVectors(UP_AXIS, this.rodDir);
  }
  populateScenery() {
    const zStart = -64;
    const zEnd = 8;
    const step = 4.5;
    let idx = 0;
    const addProp = (obj, x, z, castShadow) => {
      obj.position.set(x, 0, z);
      obj.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = castShadow;
          c.receiveShadow = true;
        }
      });
      this.group.add(obj);
      this.scenery.push({ mesh: obj, z });
    };
    for (let z = zStart; z < zEnd; z += step) {
      for (const side of [-1, 1]) {
        const mod = (idx + (side > 0 ? 2 : 0)) % 4;
        if (mod === 0) {
          const obj = this.models.townHouse.clone();
          obj.scale.setScalar(idx % 3 === 0 ? 0.96 : 0.9);
          addProp(obj, side * (ROAD_HALF_WIDTH + 2.95), z, true);
        } else if (mod === 1) {
          const obj = this.models.streetTree.clone();
          obj.scale.setScalar(0.95);
          addProp(obj, side * (ROAD_HALF_WIDTH + 2.3), z, true);
        } else if (mod === 2) {
          const obj = this.models.townShop.clone();
          obj.scale.setScalar(0.92);
          addProp(obj, side * (ROAD_HALF_WIDTH + 2.95), z, true);
        } else {
          const obj = this.models.streetLamp.clone();
          obj.scale.setScalar(0.95);
          addProp(obj, side * (ROAD_HALF_WIDTH + 1.15), z, true);
        }
        if (idx % 2 === 0) {
          const outerZ = z + step * 0.5;
          const outerMod = (idx / 2 + (side > 0 ? 1 : 0)) % 3;
          if (outerMod === 0) {
            const obj = this.models.townHouse.clone();
            obj.scale.setScalar(0.94);
            addProp(obj, side * (ROAD_HALF_WIDTH + 7.9), outerZ, false);
          } else if (outerMod === 1) {
            const obj = this.models.streetTree.clone();
            obj.scale.setScalar(1.05);
            addProp(obj, side * (ROAD_HALF_WIDTH + 7.2), outerZ, false);
          } else {
            const obj = this.models.townShop.clone();
            obj.scale.setScalar(0.92);
            addProp(obj, side * (ROAD_HALF_WIDTH + 8.1), outerZ, false);
          }
        }
      }
      idx++;
    }
  }
  buildGoalArch() {
    const g = new THREE3.Group();
    const postMat = new THREE3.MeshStandardMaterial({ color: 15087138, roughness: 0.35 });
    const goldMat = new THREE3.MeshStandardMaterial({
      color: 16766287,
      emissive: 16757504,
      emissiveIntensity: 1.3,
      roughness: 0.25,
      metalness: 0.5
    });
    const whiteMat = new THREE3.MeshStandardMaterial({ color: 16775138, roughness: 0.4 });
    const blackMat = new THREE3.MeshStandardMaterial({ color: 1972244, roughness: 0.5 });
    const pillarX = ROAD_HALF_WIDTH + 0.5;
    for (const sx of [-pillarX, pillarX]) {
      const pillar = new THREE3.Mesh(new THREE3.CylinderGeometry(0.26, 0.3, 4.6, 14), postMat);
      pillar.position.set(sx, 2.3, 0);
      g.add(pillar);
    }
    const tileCount = 10;
    const tileW = (pillarX * 2 + 0.2) / tileCount;
    for (let i = 0; i < tileCount; i++) {
      const tile = new THREE3.Mesh(
        new THREE3.BoxGeometry(tileW, 0.72, 0.35),
        i % 2 === 0 ? whiteMat : blackMat
      );
      tile.position.set(-((tileCount - 1) * 0.5) * tileW + i * tileW, 4.15, 0);
      g.add(tile);
    }
    const topCap = new THREE3.Mesh(new THREE3.BoxGeometry(pillarX * 2 + 0.8, 0.26, 0.5), goldMat);
    topCap.position.set(0, 4.62, 0);
    g.add(topCap);
    return g;
  }
  setWeather(weather, immediate = false) {
    this.currentWeather = weather;
    if (weather === "sunny") {
      this.targetFogColor.setHex(14074780);
      this.targetFogDensity = 0.018;
      this.targetHemiSky.setHex(16773590);
      this.targetHemiGround.setHex(6175264);
      this.targetHemiInt = 1.75;
      this.targetDirColor.setHex(16769448);
      this.targetDirInt = 2.65;
      this.targetInteriorColor.setHex(16763256);
      this.targetInteriorInt = 18;
      this.roadMat.roughness = 0.88;
    } else if (weather === "rain") {
      this.targetFogColor.setHex(4875128);
      this.targetFogDensity = 0.025;
      this.targetHemiSky.setHex(10405606);
      this.targetHemiGround.setHex(2635074);
      this.targetHemiInt = 1.4;
      this.targetDirColor.setHex(11786229);
      this.targetDirInt = 1.65;
      this.targetInteriorColor.setHex(10078975);
      this.targetInteriorInt = 14;
      this.roadMat.roughness = 0.35;
    } else {
      this.targetFogColor.setHex(9194034);
      this.targetFogDensity = 0.021;
      this.targetHemiSky.setHex(16751964);
      this.targetHemiGround.setHex(3939352);
      this.targetHemiInt = 1.35;
      this.targetDirColor.setHex(16742456);
      this.targetDirInt = 2.1;
      this.targetInteriorColor.setHex(16751690);
      this.targetInteriorInt = 22;
      this.roadMat.roughness = 0.74;
    }
    if (immediate) {
      const fog = this.sceneRef.fog;
      fog.color.copy(this.targetFogColor);
      fog.density = this.targetFogDensity;
      if (this.sceneRef.background instanceof THREE3.Color) {
        this.sceneRef.background.copy(this.targetFogColor);
      }
      this.hemiLight.color.copy(this.targetHemiSky);
      this.hemiLight.groundColor.copy(this.targetHemiGround);
      this.hemiLight.intensity = this.targetHemiInt;
      this.dirLight.color.copy(this.targetDirColor);
      this.dirLight.intensity = this.targetDirInt;
      this.interiorLight.color.copy(this.targetInteriorColor);
      this.interiorLight.intensity = this.targetInteriorInt;
    }
  }
  reset() {
    this.goalArch.visible = false;
    this.playerGroup.position.set(0, 0, CAR_Z);
    this.playerGroup.rotation.set(0, 0, 0);
    this.playerGroup.visible = true;
    this.updateMechanicalRod(0, 0);
    this.syncBeltOffset(0);
    for (let i = 0; i < this.carMaterials.length; i++) {
      this.carMaterials[i].emissive.copy(this.carBaseEmissives[i]);
    }
    for (let i = 0; i < this.sparks.length; i++) {
      this.sparks[i].life = 0;
      this.sparkPositions[i * 3 + 1] = -10;
    }
    this.sparkPoints.geometry.attributes.position.needsUpdate = true;
    this.setWeather("sunny", true);
  }
  update(dt, worldSpeed, beltDist, distance, goalDistance, playerX, steerInput, turboActive, isOffLane, elapsedTime) {
    const moveZ = worldSpeed * dt;
    this.syncBeltOffset(beltDist);
    for (const item of this.scenery) {
      item.z += moveZ;
      if (item.z > 5.4) {
        item.z -= 72;
      }
      item.mesh.position.z = item.z;
    }
    const distToGoal = goalDistance - distance;
    if (distToGoal < 42) {
      this.goalArch.visible = true;
      this.goalArch.position.z = CAR_Z - distToGoal * 0.85;
    } else {
      this.goalArch.visible = false;
    }
    this.playerGroup.position.x = playerX;
    const rodYawBias = -playerX * 0.045;
    this.playerGroup.rotation.y = THREE3.MathUtils.lerp(
      this.playerGroup.rotation.y,
      -steerInput * 0.22 + rodYawBias,
      Math.min(1, dt * 12)
    );
    const rattleZ = isOffLane ? Math.sin(elapsedTime * 52) * 0.09 : 0;
    this.playerGroup.rotation.z = THREE3.MathUtils.lerp(
      this.playerGroup.rotation.z,
      -steerInput * 0.08 + rattleZ,
      Math.min(1, dt * 14)
    );
    const baseVib = worldSpeed > 1 ? Math.sin(beltDist * 2.2) * (turboActive ? 0.032 : 0.015) : 0;
    const offLaneBounce = isOffLane ? Math.abs(Math.sin(elapsedTime * 42)) * 0.075 : 0;
    const carY = baseVib + offLaneBounce;
    this.playerGroup.position.y = carY;
    this.updateMechanicalRod(playerX, carY);
    const flashAmount = isOffLane ? Math.sin(elapsedTime * 28) > 0 ? 0.65 : 0.15 : 0;
    for (let i = 0; i < this.carMaterials.length; i++) {
      const base = this.carBaseEmissives[i];
      this.carMaterials[i].emissive.setRGB(
        Math.min(1, base.r + flashAmount),
        base.g * (1 - flashAmount * 0.5),
        base.b * (1 - flashAmount * 0.5)
      );
    }
    let sparksDirty = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      if (sp.life > 0) {
        sp.life -= dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += (sp.vz + worldSpeed * 0.35) * dt;
        sp.vy -= 11 * dt;
        if (sp.life <= 0 || sp.y < 0.02) {
          sp.life = 0;
          this.sparkPositions[i * 3 + 1] = -10;
        } else {
          this.sparkPositions[i * 3] = sp.x;
          this.sparkPositions[i * 3 + 1] = sp.y;
          this.sparkPositions[i * 3 + 2] = sp.z;
        }
        sparksDirty = true;
      } else if (isOffLane && Math.random() < dt * 24) {
        sp.life = 0.22 + Math.random() * 0.24;
        sp.x = playerX + (Math.random() - 0.5) * 0.9;
        sp.y = 0.12 + Math.random() * 0.15;
        sp.z = CAR_Z + (Math.random() - 0.5) * 1.1;
        sp.vx = (Math.random() - 0.5) * 4.2;
        sp.vy = 2 + Math.random() * 2.8;
        sp.vz = 1.2 + Math.random() * 2.6;
        this.sparkPositions[i * 3] = sp.x;
        this.sparkPositions[i * 3 + 1] = sp.y;
        this.sparkPositions[i * 3 + 2] = sp.z;
        sparksDirty = true;
      }
    }
    if (sparksDirty) {
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;
    }
    this.turboFlameL.visible = turboActive;
    this.turboFlameR.visible = turboActive;
    if (turboActive) {
      const flicker = 0.8 + Math.random() * 0.55;
      this.turboFlameL.scale.set(1, 1, flicker);
      this.turboFlameR.scale.set(1, 1, flicker);
    }
    this.carHeadlight.intensity = this.currentWeather === "dusk" ? 28 : this.currentWeather === "rain" ? 20 : 10;
    const lerpRate = Math.min(1, dt * 1.8);
    const fog = this.sceneRef.fog;
    fog.color.lerp(this.targetFogColor, lerpRate);
    fog.density = THREE3.MathUtils.lerp(fog.density, this.targetFogDensity, lerpRate);
    if (this.sceneRef.background instanceof THREE3.Color) {
      this.sceneRef.background.copy(fog.color);
    }
    this.hemiLight.color.lerp(this.targetHemiSky, lerpRate);
    this.hemiLight.groundColor.lerp(this.targetHemiGround, lerpRate);
    this.hemiLight.intensity = THREE3.MathUtils.lerp(this.hemiLight.intensity, this.targetHemiInt, lerpRate);
    this.dirLight.color.lerp(this.targetDirColor, lerpRate);
    this.dirLight.intensity = THREE3.MathUtils.lerp(this.dirLight.intensity, this.targetDirInt, lerpRate);
    this.interiorLight.color.lerp(this.targetInteriorColor, lerpRate);
    this.interiorLight.intensity = THREE3.MathUtils.lerp(
      this.interiorLight.intensity,
      this.targetInteriorInt,
      lerpRate
    );
    const rainMat = this.rainPoints.material;
    const targetRainAlpha = this.currentWeather === "rain" ? 0.65 : 0;
    rainMat.opacity = THREE3.MathUtils.lerp(rainMat.opacity, targetRainAlpha, Math.min(1, dt * 3));
    if (rainMat.opacity > 0.02) {
      const pos = this.rainPositions;
      for (let i = 0; i < pos.length; i += 3) {
        pos[i + 1] -= dt * 16;
        pos[i + 2] += moveZ * 0.45;
        if (pos[i + 1] < 0) {
          pos[i + 1] = 8 + Math.random() * 1.5;
          pos[i + 2] = -48 + Math.random() * 58;
        }
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
};

// src/hud.ts
var WEATHER_LABELS = {
  sunny: "\u6674\u308C",
  rain: "\u96E8",
  dusk: "\u5915\u66AE\u308C"
};
var RetroHud = class {
  elDistrict = document.getElementById("hud-district");
  elWeather = document.getElementById("hud-weather");
  elWeatherDot = document.getElementById("hud-weather-dot");
  elProgressFill = document.getElementById("hud-progress-fill");
  elDistance = document.getElementById("hud-distance");
  elNeedle = document.getElementById("hud-needle");
  elSpeed = document.getElementById("hud-speed");
  elTime = document.getElementById("hud-time");
  elFuelPct = document.getElementById("hud-fuel-pct");
  elFuelFill = document.getElementById("hud-fuel-fill");
  elHealthPct = document.getElementById("hud-health-pct");
  elHealthFill = document.getElementById("hud-health-fill");
  elWeatherBanner = document.getElementById("weather-banner");
  elOffLaneWarning = document.getElementById("offlane-warning");
  elDamageVignette = document.getElementById("damage-vignette");
  elUiLayer = document.getElementById("ui-layer");
  elOverlayTitle = document.getElementById("overlay-title");
  elOverlayResult = document.getElementById("overlay-result");
  elTitleBestDist = document.getElementById("title-best-dist");
  elResultBadge = document.getElementById("result-badge");
  elResultTitle = document.getElementById("result-title");
  elResultDesc = document.getElementById("result-desc");
  elResDist = document.getElementById("res-dist");
  elResFuel = document.getElementById("res-fuel");
  elResTime = document.getElementById("res-time");
  elResultBestDist = document.getElementById("result-best-dist");
  btnStart = document.getElementById("btn-start");
  btnRetry = document.getElementById("btn-retry");
  btnMute = document.getElementById("btn-mute");
  btnLeft = document.getElementById("btn-left");
  btnRight = document.getElementById("btn-right");
  btnTurbo = document.getElementById("btn-turbo");
  weatherToastTimer = null;
  leftPressed = false;
  rightPressed = false;
  constructor(callbacks) {
    const isCoarse = window.matchMedia?.("(pointer: coarse)").matches;
    if (isCoarse) {
      const steerHint = document.getElementById("title-steer-hint");
      const turboHint = document.getElementById("title-turbo-hint");
      const btnTurboHint = document.getElementById("turbo-hint");
      if (steerHint) steerHint.textContent = "\u25C0 \u25B6 \u30DC\u30BF\u30F3 / \u30C9\u30E9\u30C3\u30B0\u64CD\u4F5C";
      if (turboHint) turboHint.textContent = "\u30BF\u30FC\u30DC\u30DC\u30BF\u30F3\u9577\u62BC\u3057\uFF08\u71C3\u6599\u6D88\u8CBB\uFF09";
      if (btnTurboHint) btnTurboHint.textContent = "\u9577\u62BC\u3057\u3067\u52A0\u901F";
    }
    this.btnStart.addEventListener("click", () => callbacks.onStart());
    this.btnRetry.addEventListener("click", () => callbacks.onRetry());
    this.btnMute.addEventListener("click", () => callbacks.onToggleMute());
    const syncTouchSteer = () => {
      const dir = (this.rightPressed ? 1 : 0) - (this.leftPressed ? 1 : 0);
      this.btnLeft.classList.toggle("active", this.leftPressed);
      this.btnRight.classList.toggle("active", this.rightPressed);
      callbacks.onTouchSteer(dir);
    };
    const bindHold = (el, onChange) => {
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        el.setPointerCapture?.(e.pointerId);
        onChange(true);
      });
      const release = (e) => {
        e.preventDefault();
        onChange(false);
      };
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
      el.addEventListener("lostpointercapture", () => onChange(false));
    };
    bindHold(this.btnLeft, (down) => {
      this.leftPressed = down;
      syncTouchSteer();
    });
    bindHold(this.btnRight, (down) => {
      this.rightPressed = down;
      syncTouchSteer();
    });
    bindHold(this.btnTurbo, (down) => {
      callbacks.onTouchTurbo(down);
    });
  }
  showWeatherBanner(weather) {
    const label = WEATHER_LABELS[weather];
    this.elWeatherBanner.textContent = `\u5929\u5019\u5909\u5316\uFF1A${label}`;
    this.elWeatherBanner.classList.add("show");
    if (this.weatherToastTimer !== null) {
      window.clearTimeout(this.weatherToastTimer);
    }
    this.weatherToastTimer = window.setTimeout(() => {
      this.elWeatherBanner.classList.remove("show");
      this.weatherToastTimer = null;
    }, 2400);
  }
  sync(state) {
    this.elDistrict.textContent = state.district;
    this.elWeather.textContent = WEATHER_LABELS[state.weather];
    this.elWeatherDot.className = `lamp-dot ${state.weather}`;
    const pct = Math.min(100, Math.max(0, state.distance / state.goalDistance * 100));
    this.elProgressFill.style.width = `${pct.toFixed(1)}%`;
    this.elDistance.textContent = `${Math.floor(state.distance)} / ${state.goalDistance}m`;
    const speedRatio = Math.min(1, Math.max(0, state.speedKmh / 120));
    const deg = -72 + speedRatio * 144;
    this.elNeedle.style.transform = `translateX(-50%) rotate(${deg.toFixed(1)}deg)`;
    this.elSpeed.textContent = `${Math.round(state.speedKmh)}`;
    this.elTime.textContent = state.timeRemaining.toFixed(1);
    this.elTime.classList.toggle("warn", state.timeRemaining <= 12 && state.screen === "playing");
    const fuelClamped = Math.max(0, Math.min(100, state.fuel));
    this.elFuelPct.textContent = `${Math.ceil(fuelClamped)}%`;
    this.elFuelFill.style.width = `${fuelClamped.toFixed(1)}%`;
    this.elFuelFill.classList.toggle("low", fuelClamped <= 22);
    const healthClamped = Math.max(0, Math.min(state.maxHealth, state.health));
    const healthPct = healthClamped / state.maxHealth * 100;
    this.elHealthPct.textContent = `${Math.ceil(healthPct)}%`;
    this.elHealthFill.style.width = `${healthPct.toFixed(1)}%`;
    this.elHealthFill.classList.toggle("low", healthPct <= 30 || state.offLane);
    const showDamage = state.offLane && state.screen === "playing";
    this.elOffLaneWarning.classList.toggle("show", showDamage);
    this.elDamageVignette.classList.toggle("active", showDamage);
    this.btnTurbo.classList.toggle("active", state.turboActive);
    this.btnMute.textContent = state.muted ? "\u97F3OFF" : "\u97F3ON";
    this.elTitleBestDist.textContent = `\u6700\u9577\u8D70\u884C\u8DDD\u96E2\uFF1A${state.bestDistance.toLocaleString()}m`;
    this.elResultBestDist.textContent = `\u6700\u9577\u8D70\u884C\u8DDD\u96E2\uFF1A${state.bestDistance.toLocaleString()}m`;
    this.elUiLayer.classList.toggle("hidden", state.screen !== "playing");
    this.elOverlayTitle.classList.toggle("hidden", state.screen !== "title");
    this.elOverlayResult.classList.toggle("hidden", state.screen !== "gameover");
    if (state.screen === "gameover") {
      if (state.endReason === "goal") {
        this.elResultBadge.textContent = "\u30C9\u30E9\u30A4\u30D6\u5B8C\u8D70\uFF01";
        this.elResultTitle.textContent = "\u76EE\u7684\u5730\u5230\u7740\uFF01";
        this.elResultDesc.textContent = "\u898B\u4E8B\u306A\u30CF\u30F3\u30C9\u30EB\u3055\u3070\u304D\u3067\u8857\u306E\u76EE\u7684\u5730\u306B\u5230\u7740\u3057\u307E\u3057\u305F\uFF01";
      } else if (state.endReason === "damage") {
        this.elResultBadge.textContent = "\u30B2\u30FC\u30E0\u30AA\u30FC\u30D0\u30FC";
        this.elResultTitle.textContent = "\u30B3\u30FC\u30B9\u30A2\u30A6\u30C8\u5927\u7834\uFF01";
        this.elResultDesc.textContent = "\u8ECA\u7DDA\u3092\u306F\u307F\u51FA\u3057\u3059\u304E\u3066\u8ECA\u304C\u6545\u969C\u3057\u3066\u3057\u307E\u3044\u307E\u3057\u305F\u3002";
      } else if (state.endReason === "fuel") {
        this.elResultBadge.textContent = "\u30B2\u30FC\u30E0\u30AA\u30FC\u30D0\u30FC";
        this.elResultTitle.textContent = "\u30AC\u30B9\u6B20\uFF01";
        this.elResultDesc.textContent = "\u30BF\u30FC\u30DC\u3092\u4F7F\u3044\u3059\u304E\u3066\u71C3\u6599\u304C\u7A7A\u306B\u306A\u3063\u3066\u3057\u307E\u3044\u307E\u3057\u305F\u3002";
      } else {
        this.elResultBadge.textContent = "\u30B2\u30FC\u30E0\u30AA\u30FC\u30D0\u30FC";
        this.elResultTitle.textContent = "\u30BF\u30A4\u30E0\u30A2\u30C3\u30D7\uFF01";
        this.elResultDesc.textContent = "\u5236\u9650\u6642\u9593\u5185\u306B\u76EE\u7684\u5730\u3078\u5230\u7740\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002";
      }
      this.elResDist.textContent = `${Math.floor(state.distance).toLocaleString()}m`;
      this.elResFuel.textContent = `${Math.ceil(fuelClamped)}%`;
      this.elResTime.textContent = `${state.timeRemaining.toFixed(1)}s`;
    }
  }
};

// src/main.ts
var GOAL_DISTANCE = 1200;
var TIME_LIMIT = 65;
var MAX_HEALTH = 100;
var BASE_SPEED = 20;
var TURBO_SPEED = 35;
var OFF_LANE_DAMAGE_PER_SEC = 26;
var NORMAL_FUEL_BURN = 0.65;
var TURBO_FUEL_BURN = 7.8;
var DISTRICTS = [
  { from: 0, name: "\u5546\u5E97\u8857\u901A\u308A" },
  { from: 320, name: "\u99C5\u524D\u5927\u901A\u308A" },
  { from: 660, name: "\u4F4F\u5B85\u8857\u30B3\u30FC\u30B9" },
  { from: 960, name: "\u4E2D\u592E\u30B4\u30FC\u30EB\u524D" }
];
var WEATHER_LAMP_COLORS = {
  sunny: 16764996,
  rain: 5030911,
  dusk: 16739888
};
async function main() {
  const container = document.getElementById("game-container");
  const canvas = document.getElementById("game-canvas");
  const renderer = new THREE4.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE4.SRGBColorSpace;
  renderer.toneMapping = THREE4.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE4.PCFShadowMap;
  const scene = new THREE4.Scene();
  scene.background = new THREE4.Color(14074780);
  const camera = new THREE4.PerspectiveCamera(44, 16 / 9, 0.5, 120);
  const baseCamPos = new THREE4.Vector3(0, 12.8, 18.6);
  const baseCamLook = new THREE4.Vector3(0, 1.2, -1.6);
  const handleResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.fov = camera.aspect < 1.05 ? 56 : 44;
    camera.updateProjectionMatrix();
  };
  handleResize();
  window.addEventListener("resize", handleResize);
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
  });
  const texLoader = new THREE4.TextureLoader();
  const gltfLoader = new GLTFLoader();
  const loadTex = (url, isColor) => new Promise((resolve, reject) => {
    texLoader.load(
      url,
      (t) => {
        if (isColor) t.colorSpace = THREE4.SRGBColorSpace;
        resolve(t);
      },
      void 0,
      reject
    );
  });
  const loadGlb = (url) => new Promise((resolve, reject) => {
    gltfLoader.load(url, (g) => resolve(g.scene), void 0, reject);
  });
  const [enamelTex, car, steeringWheel, townHouse, townShop, streetTree, streetLamp] = await Promise.all([
    loadTex("assets/textures/cabinet_enamel.png", true),
    loadGlb("assets/models/retro_car.glb"),
    loadGlb("assets/models/steering_wheel.glb"),
    loadGlb("assets/models/town_house.glb"),
    loadGlb("assets/models/town_shop.glb"),
    loadGlb("assets/models/street_tree.glb"),
    loadGlb("assets/models/street_lamp.glb")
  ]);
  const models = {
    car,
    steeringWheel,
    townHouse,
    townShop,
    streetTree,
    streetLamp
  };
  const cabinet = buildCabinet(enamelTex, models.steeringWheel);
  scene.add(cabinet.group);
  const world = new KyotoDioramaWorld(scene, models);
  const audio = new RetroAudio();
  let records = { bestDistance: 0, bestTimeSec: null, clears: 0 };
  void loadRecords().then((r) => {
    records = r;
    state.bestDistance = r.bestDistance;
  });
  let screen = "title";
  let paused = false;
  let distance = 0;
  let demoDistance = 12;
  let timeRemaining = TIME_LIMIT;
  let fuel = 100;
  let health = MAX_HEALTH;
  let offLane = false;
  let nearestLane = 0;
  let currentSpeed = BASE_SPEED;
  let playerX = 0;
  let steerVisual = 0;
  let weather = "sunny";
  let nextWeatherIn = 14.5;
  let endReason = "none";
  let shakeTimer = 0;
  let lowFuelBeepTimer = 0;
  let damageSfxTimer = 0;
  let wasTurboActive = false;
  let elapsedSimTime = 0;
  const keys = /* @__PURE__ */ new Set();
  let touchSteer = 0;
  let touchTurbo = false;
  let pointerDragSteer = 0;
  let draggingCanvas = false;
  let dragStartX = 0;
  const state = {
    screen,
    score: 0,
    lives: 1,
    health: MAX_HEALTH,
    maxHealth: MAX_HEALTH,
    offLane: false,
    distance,
    goalDistance: GOAL_DISTANCE,
    timeRemaining,
    fuel,
    speedKmh: 0,
    turboActive: false,
    weather,
    district: DISTRICTS[0].name,
    endReason,
    bestDistance: records.bestDistance,
    muted: false,
    player: { x: 0, lane: 0, steer: 0 }
  };
  function getDistrict(dist) {
    let name = DISTRICTS[0].name;
    for (const d of DISTRICTS) {
      if (dist >= d.from) name = d.name;
    }
    return name;
  }
  function applyWeather(next, announce) {
    weather = next;
    world.setWeather(next, !announce);
    cabinet.setWeatherLamp(WEATHER_LAMP_COLORS[next]);
    if (announce) {
      audio.playSfx("weather", 0.85);
      hud.showWeatherBanner(next);
    }
  }
  function syncSnapshot() {
    state.screen = screen;
    state.score = Math.floor(distance);
    state.lives = endReason === "none" ? 1 : 0;
    state.health = Math.max(0, Math.round(health * 10) / 10);
    state.maxHealth = MAX_HEALTH;
    state.offLane = offLane && screen === "playing";
    state.distance = Math.round(distance * 10) / 10;
    state.timeRemaining = Math.max(0, Math.round(timeRemaining * 10) / 10);
    state.fuel = Math.max(0, Math.round(fuel * 10) / 10);
    state.speedKmh = screen === "playing" ? Math.round(currentSpeed * 3) : 0;
    state.turboActive = wasTurboActive && screen === "playing";
    state.weather = weather;
    state.district = getDistrict(distance);
    state.endReason = endReason;
    state.bestDistance = records.bestDistance;
    state.muted = audio.isMuted();
    state.player.x = Math.round(playerX * 100) / 100;
    state.player.lane = nearestLane;
    state.player.steer = Math.round(steerVisual * 100) / 100;
  }
  function startGame() {
    audio.unlock();
    audio.playSfx("click", 0.9);
    audio.setBgmPlaying(true);
    screen = "playing";
    paused = false;
    distance = 0;
    timeRemaining = TIME_LIMIT;
    fuel = 100;
    health = MAX_HEALTH;
    offLane = false;
    nearestLane = 0;
    currentSpeed = BASE_SPEED;
    playerX = 0;
    steerVisual = 0;
    endReason = "none";
    shakeTimer = 0;
    lowFuelBeepTimer = 0;
    damageSfxTimer = 0;
    wasTurboActive = false;
    nextWeatherIn = 13 + Math.random() * 5;
    world.reset();
    applyWeather("sunny", false);
    syncSnapshot();
    hud.sync(state);
  }
  function finishGame(reason) {
    if (screen === "gameover") return;
    screen = "gameover";
    endReason = reason;
    offLane = false;
    wasTurboActive = false;
    audio.setBgmPlaying(false);
    audio.updateEngine(0, false, false);
    if (reason === "goal") {
      audio.playSfx("goal", 1);
      records.clears += 1;
      const runTime = Math.round((TIME_LIMIT - timeRemaining) * 10) / 10;
      if (records.bestTimeSec === null || runTime < records.bestTimeSec) {
        records.bestTimeSec = runTime;
      }
    } else {
      audio.playSfx("gameover", 0.95);
    }
    const finalDistance = Math.floor(distance);
    if (finalDistance > records.bestDistance) {
      records.bestDistance = finalDistance;
    }
    void saveRecords(records);
    syncSnapshot();
    hud.sync(state);
  }
  const hud = new RetroHud({
    onStart: () => startGame(),
    onRetry: () => startGame(),
    onToggleMute: () => {
      audio.unlock();
      audio.toggleMute();
      syncSnapshot();
      hud.sync(state);
    },
    onTouchSteer: (dir) => {
      touchSteer = dir;
    },
    onTouchTurbo: (active) => {
      touchTurbo = active;
    }
  });
  window.addEventListener("keydown", (e) => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);
    if ((e.code === "Enter" || e.code === "Space") && screen === "title") {
      startGame();
    } else if (e.code === "KeyR" && screen === "gameover") {
      startGame();
    }
  });
  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });
  canvas.addEventListener("pointerdown", (e) => {
    if (screen !== "playing") return;
    draggingCanvas = true;
    dragStartX = e.clientX;
    pointerDragSteer = 0;
  });
  window.addEventListener("pointermove", (e) => {
    if (!draggingCanvas || screen !== "playing") return;
    const dx = e.clientX - dragStartX;
    pointerDragSteer = THREE4.MathUtils.clamp(dx / 55, -1, 1);
  });
  window.addEventListener("pointerup", () => {
    draggingCanvas = false;
    pointerDragSteer = 0;
  });
  function readGamepad() {
    const pads = navigator.getGamepads?.();
    if (!pads) return { steer: 0, turbo: false };
    for (const p of pads) {
      if (!p) continue;
      let steer = Math.abs(p.axes[0] || 0) > 0.18 ? p.axes[0] : 0;
      if (p.buttons[14]?.pressed) steer = -1;
      if (p.buttons[15]?.pressed) steer = 1;
      const turbo = Boolean(p.buttons[0]?.pressed || p.buttons[7]?.pressed || p.buttons[1]?.pressed);
      return { steer, turbo };
    }
    return { steer: 0, turbo: false };
  }
  function stepSimulation(dt) {
    elapsedSimTime += dt;
    if (screen !== "playing") {
      const idleSpeed = 10.5;
      demoDistance += idleSpeed * dt;
      const track = sampleTrack(demoDistance);
      const useRightLane = Math.floor(demoDistance / 30) % 2 === 1;
      const targetX = useRightLane ? track.rightCenter : track.leftCenter;
      const prevX = playerX;
      playerX = THREE4.MathUtils.lerp(playerX, targetX, Math.min(1, dt * 6));
      const demoSteer = THREE4.MathUtils.clamp((playerX - prevX) / Math.max(dt * 4, 0.01), -0.8, 0.8);
      cabinet.setSteering(demoSteer * 0.9);
      cabinet.setTurboLamp(false);
      cabinet.setFuelWarning(false, elapsedSimTime);
      world.update(
        dt,
        idleSpeed,
        demoDistance,
        0,
        GOAL_DISTANCE,
        playerX,
        demoSteer,
        false,
        false,
        elapsedSimTime
      );
      syncSnapshot();
      hud.sync(state);
      return;
    }
    const gp = readGamepad();
    const keySteer = (keys.has("ArrowRight") || keys.has("KeyD") ? 1 : 0) - (keys.has("ArrowLeft") || keys.has("KeyA") ? 1 : 0);
    const steerInput = THREE4.MathUtils.clamp(
      keySteer !== 0 ? keySteer : touchSteer !== 0 ? touchSteer : Math.abs(pointerDragSteer) > 0.05 ? pointerDragSteer : gp.steer,
      -1,
      1
    );
    const turboPressed = keys.has("Space") || keys.has("ArrowUp") || keys.has("KeyW") || touchTurbo || gp.turbo;
    const turboActive = turboPressed && fuel > 0;
    if (turboActive && !wasTurboActive) {
      audio.playSfx("turbo", 0.8);
    }
    wasTurboActive = turboActive;
    const baseSteerSpeed = weather === "rain" ? 8.2 : 9.4;
    const steerSpeed = turboActive ? baseSteerSpeed * 1.15 : baseSteerSpeed;
    playerX = THREE4.MathUtils.clamp(
      playerX + steerInput * steerSpeed * dt,
      -ROAD_HALF_WIDTH + 0.48,
      ROAD_HALF_WIDTH - 0.48
    );
    steerVisual = THREE4.MathUtils.lerp(steerVisual, steerInput, Math.min(1, dt * 12));
    cabinet.setSteering(steerVisual * 1.15);
    cabinet.setTurboLamp(turboActive);
    const laneEval = evaluateLaneStatus(distance, playerX);
    offLane = !laneEval.onLane;
    nearestLane = laneEval.nearestLane;
    const rawTargetSpeed = turboActive ? TURBO_SPEED : BASE_SPEED;
    const targetSpeed = offLane ? rawTargetSpeed * 0.78 : rawTargetSpeed;
    const accelRate = currentSpeed < targetSpeed ? 2.8 : 4.5;
    currentSpeed = THREE4.MathUtils.lerp(currentSpeed, targetSpeed, Math.min(1, dt * accelRate));
    const deltaDist = currentSpeed * dt;
    distance += deltaDist;
    timeRemaining -= dt;
    const burnRate = turboActive ? TURBO_FUEL_BURN : NORMAL_FUEL_BURN;
    fuel = Math.max(0, fuel - burnRate * dt);
    if (offLane) {
      health = Math.max(0, health - OFF_LANE_DAMAGE_PER_SEC * dt);
      shakeTimer = Math.max(shakeTimer, 0.14);
      damageSfxTimer -= dt;
      if (damageSfxTimer <= 0) {
        audio.playSfx("crash", 0.78);
        navigator.vibrate?.(18);
        damageSfxTimer = 0.36;
      }
    } else {
      damageSfxTimer = Math.min(damageSfxTimer, 0.05);
    }
    const isLowFuel = fuel <= 22 && fuel > 0;
    cabinet.setFuelWarning(isLowFuel || offLane, elapsedSimTime);
    if (isLowFuel) {
      lowFuelBeepTimer -= dt;
      if (lowFuelBeepTimer <= 0) {
        audio.playSfx("low_fuel", 0.65);
        lowFuelBeepTimer = 1.15;
      }
    }
    nextWeatherIn -= dt;
    if (nextWeatherIn <= 0) {
      const options = ["sunny", "rain", "dusk"].filter(
        (w) => w !== weather
      );
      const next = options[Math.floor(Math.random() * options.length)];
      applyWeather(next, true);
      nextWeatherIn = 14 + Math.random() * 6;
    }
    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);
    world.update(
      dt,
      currentSpeed,
      distance,
      distance,
      GOAL_DISTANCE,
      playerX,
      steerVisual,
      turboActive,
      offLane,
      elapsedSimTime
    );
    const speedRatio = THREE4.MathUtils.clamp((currentSpeed - 8) / (TURBO_SPEED - 8), 0, 1);
    audio.updateEngine(speedRatio, turboActive, true);
    if (health <= 0) {
      health = 0;
      finishGame("damage");
      return;
    }
    if (distance >= GOAL_DISTANCE) {
      distance = GOAL_DISTANCE;
      finishGame("goal");
      return;
    }
    if (fuel <= 0) {
      fuel = 0;
      finishGame("fuel");
      return;
    }
    if (timeRemaining <= 0) {
      timeRemaining = 0;
      finishGame("time");
      return;
    }
    syncSnapshot();
    hud.sync(state);
  }
  window.game = {
    state,
    sim(seconds) {
      const fixedDt = 1 / 60;
      const steps = Math.max(1, Math.round(seconds / fixedDt));
      for (let i = 0; i < steps; i++) {
        stepSimulation(fixedDt);
      }
      renderer.render(scene, camera);
    },
    pause() {
      paused = true;
      audio.updateEngine(0, false, false);
    },
    resume() {
      paused = false;
    },
    start() {
      startGame();
    },
    setWeather(w) {
      applyWeather(w, true);
      syncSnapshot();
      hud.sync(state);
    },
    setFuel(f) {
      fuel = Math.max(0, Math.min(100, f));
      syncSnapshot();
      hud.sync(state);
    },
    setHealth(h) {
      health = Math.max(0, Math.min(MAX_HEALTH, h));
      syncSnapshot();
      hud.sync(state);
    },
    setDistance(d) {
      distance = Math.max(0, Math.min(GOAL_DISTANCE, d));
      syncSnapshot();
      hud.sync(state);
    },
    setPlayerX(x) {
      playerX = THREE4.MathUtils.clamp(x, -ROAD_HALF_WIDTH + 0.48, ROAD_HALF_WIDTH - 0.48);
      syncSnapshot();
      hud.sync(state);
    }
  };
  syncSnapshot();
  hud.sync(state);
  const timer = new THREE4.Timer();
  function animate(time) {
    requestAnimationFrame(animate);
    timer.update(time);
    const dt = Math.min(timer.getDelta(), 0.05);
    if (!paused) {
      stepSimulation(dt);
    }
    camera.position.copy(baseCamPos);
    if (shakeTimer > 0) {
      const mag = shakeTimer * 0.55;
      camera.position.x += (Math.random() - 0.5) * mag;
      camera.position.y += (Math.random() - 0.5) * mag;
    }
    camera.lookAt(baseCamLook);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}
main().catch((err) => {
  console.error("Failed to initialize Retro Mini Drive:", err);
});
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL21haW4udHMiLCAiLi4vc3JjL3BsYXRmb3JtLnRzIiwgIi4uL3NyYy9hdWRpby50cyIsICIuLi9zcmMvY2FiaW5ldC50cyIsICIuLi9zcmMvdHJhY2sudHMiLCAiLi4vc3JjL3dvcmxkLnRzIiwgIi4uL3NyYy9odWQudHMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbImltcG9ydCAqIGFzIFRIUkVFIGZyb20gJ3RocmVlJztcbmltcG9ydCB7IEdMVEZMb2FkZXIgfSBmcm9tICd0aHJlZS9hZGRvbnMvbG9hZGVycy9HTFRGTG9hZGVyLmpzJztcbmltcG9ydCB0eXBlIHsgRW5kUmVhc29uLCBHYW1lU3RhdGVTbmFwc2hvdCwgU2F2ZVJlY29yZCwgU2NyZWVuU3RhdGUsIFdlYXRoZXJUeXBlIH0gZnJvbSAnLi90eXBlcyc7XG5pbXBvcnQgeyBsb2FkUmVjb3Jkcywgc2F2ZVJlY29yZHMgfSBmcm9tICcuL3BsYXRmb3JtJztcbmltcG9ydCB7IFJldHJvQXVkaW8gfSBmcm9tICcuL2F1ZGlvJztcbmltcG9ydCB7IGJ1aWxkQ2FiaW5ldCwgdHlwZSBDYWJpbmV0UmlnIH0gZnJvbSAnLi9jYWJpbmV0JztcbmltcG9ydCB7IEt5b3RvRGlvcmFtYVdvcmxkLCBST0FEX0hBTEZfV0lEVEgsIHR5cGUgTG9hZGVkTW9kZWxzIH0gZnJvbSAnLi93b3JsZCc7XG5pbXBvcnQgeyBldmFsdWF0ZUxhbmVTdGF0dXMsIHNhbXBsZVRyYWNrIH0gZnJvbSAnLi90cmFjayc7XG5pbXBvcnQgeyBSZXRyb0h1ZCB9IGZyb20gJy4vaHVkJztcblxuY29uc3QgR09BTF9ESVNUQU5DRSA9IDEyMDA7XG5jb25zdCBUSU1FX0xJTUlUID0gNjUuMDtcbmNvbnN0IE1BWF9IRUFMVEggPSAxMDA7XG5jb25zdCBCQVNFX1NQRUVEID0gMjAuMDsgLy8gbS9zICh+NjAga20vaCBkaXNwbGF5KVxuY29uc3QgVFVSQk9fU1BFRUQgPSAzNS4wOyAvLyBtL3MgKH4xMDUga20vaCBkaXNwbGF5KVxuY29uc3QgT0ZGX0xBTkVfREFNQUdFX1BFUl9TRUMgPSAyNjsgLy8gSFAvc2VjIHdoZW4gb3V0c2lkZSB0aGUgMiBsYW5lc1xuY29uc3QgTk9STUFMX0ZVRUxfQlVSTiA9IDAuNjU7IC8vICUgcGVyIHNlY29uZFxuY29uc3QgVFVSQk9fRlVFTF9CVVJOID0gNy44OyAvLyAlIHBlciBzZWNvbmRcblxuY29uc3QgRElTVFJJQ1RTOiBBcnJheTx7IGZyb206IG51bWJlcjsgbmFtZTogc3RyaW5nIH0+ID0gW1xuICB7IGZyb206IDAsIG5hbWU6ICdcdTU1NDZcdTVFOTdcdTg4NTdcdTkwMUFcdTMwOEEnIH0sXG4gIHsgZnJvbTogMzIwLCBuYW1lOiAnXHU5OUM1XHU1MjREXHU1OTI3XHU5MDFBXHUzMDhBJyB9LFxuICB7IGZyb206IDY2MCwgbmFtZTogJ1x1NEY0Rlx1NUI4NVx1ODg1N1x1MzBCM1x1MzBGQ1x1MzBCOScgfSxcbiAgeyBmcm9tOiA5NjAsIG5hbWU6ICdcdTRFMkRcdTU5MkVcdTMwQjRcdTMwRkNcdTMwRUJcdTUyNEQnIH0sXG5dO1xuXG5jb25zdCBXRUFUSEVSX0xBTVBfQ09MT1JTOiBSZWNvcmQ8V2VhdGhlclR5cGUsIG51bWJlcj4gPSB7XG4gIHN1bm55OiAweGZmZDA0NCxcbiAgcmFpbjogMHg0Y2MzZmYsXG4gIGR1c2s6IDB4ZmY2ZTMwLFxufTtcblxuYXN5bmMgZnVuY3Rpb24gbWFpbigpOiBQcm9taXNlPHZvaWQ+IHtcbiAgY29uc3QgY29udGFpbmVyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dhbWUtY29udGFpbmVyJykhO1xuICBjb25zdCBjYW52YXMgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZ2FtZS1jYW52YXMnKSBhcyBIVE1MQ2FudmFzRWxlbWVudDtcblxuICAvLyBSZW5kZXJlclxuICBjb25zdCByZW5kZXJlciA9IG5ldyBUSFJFRS5XZWJHTFJlbmRlcmVyKHsgY2FudmFzLCBhbnRpYWxpYXM6IHRydWUsIHBvd2VyUHJlZmVyZW5jZTogJ2hpZ2gtcGVyZm9ybWFuY2UnIH0pO1xuICByZW5kZXJlci5zZXRQaXhlbFJhdGlvKE1hdGgubWluKHdpbmRvdy5kZXZpY2VQaXhlbFJhdGlvIHx8IDEsIDIpKTtcbiAgcmVuZGVyZXIub3V0cHV0Q29sb3JTcGFjZSA9IFRIUkVFLlNSR0JDb2xvclNwYWNlO1xuICByZW5kZXJlci50b25lTWFwcGluZyA9IFRIUkVFLkFDRVNGaWxtaWNUb25lTWFwcGluZztcbiAgcmVuZGVyZXIudG9uZU1hcHBpbmdFeHBvc3VyZSA9IDEuMTI7XG4gIHJlbmRlcmVyLnNoYWRvd01hcC5lbmFibGVkID0gdHJ1ZTtcbiAgcmVuZGVyZXIuc2hhZG93TWFwLnR5cGUgPSBUSFJFRS5QQ0ZTaGFkb3dNYXA7XG5cbiAgY29uc3Qgc2NlbmUgPSBuZXcgVEhSRUUuU2NlbmUoKTtcbiAgc2NlbmUuYmFja2dyb3VuZCA9IG5ldyBUSFJFRS5Db2xvcigweGQ2YzM5Yyk7XG5cbiAgLy8gRml4ZWQgb3ZlcmhlYWQvYW5nbGVkLWRvd24gY2FiaW5ldCBwZXJzcGVjdGl2ZSBjYW1lcmFcbiAgY29uc3QgY2FtZXJhID0gbmV3IFRIUkVFLlBlcnNwZWN0aXZlQ2FtZXJhKDQ0LCAxNiAvIDksIDAuNSwgMTIwKTtcbiAgY29uc3QgYmFzZUNhbVBvcyA9IG5ldyBUSFJFRS5WZWN0b3IzKDAsIDEyLjgsIDE4LjYpO1xuICBjb25zdCBiYXNlQ2FtTG9vayA9IG5ldyBUSFJFRS5WZWN0b3IzKDAsIDEuMiwgLTEuNik7XG5cbiAgY29uc3QgaGFuZGxlUmVzaXplID0gKCkgPT4ge1xuICAgIGNvbnN0IHcgPSBjb250YWluZXIuY2xpZW50V2lkdGggfHwgd2luZG93LmlubmVyV2lkdGg7XG4gICAgY29uc3QgaCA9IGNvbnRhaW5lci5jbGllbnRIZWlnaHQgfHwgd2luZG93LmlubmVySGVpZ2h0O1xuICAgIHJlbmRlcmVyLnNldFNpemUodywgaCwgZmFsc2UpO1xuICAgIGNhbWVyYS5hc3BlY3QgPSB3IC8gTWF0aC5tYXgoaCwgMSk7XG4gICAgY2FtZXJhLmZvdiA9IGNhbWVyYS5hc3BlY3QgPCAxLjA1ID8gNTYgOiA0NDtcbiAgICBjYW1lcmEudXBkYXRlUHJvamVjdGlvbk1hdHJpeCgpO1xuICB9O1xuICBoYW5kbGVSZXNpemUoKTtcbiAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3Jlc2l6ZScsIGhhbmRsZVJlc2l6ZSk7XG5cbiAgY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3dlYmdsY29udGV4dGxvc3QnLCAoZSkgPT4ge1xuICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgfSk7XG5cbiAgLy8gTG9hZCBjYWJpbmV0IGVuYW1lbCB0ZXh0dXJlIGFuZCBHTEIgbW9kZWxzIGluIHBhcmFsbGVsIChubyBvYnN0YWNsZXMpXG4gIGNvbnN0IHRleExvYWRlciA9IG5ldyBUSFJFRS5UZXh0dXJlTG9hZGVyKCk7XG4gIGNvbnN0IGdsdGZMb2FkZXIgPSBuZXcgR0xURkxvYWRlcigpO1xuXG4gIGNvbnN0IGxvYWRUZXggPSAodXJsOiBzdHJpbmcsIGlzQ29sb3I6IGJvb2xlYW4pOiBQcm9taXNlPFRIUkVFLlRleHR1cmU+ID0+XG4gICAgbmV3IFByb21pc2UoKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuICAgICAgdGV4TG9hZGVyLmxvYWQoXG4gICAgICAgIHVybCxcbiAgICAgICAgKHQpID0+IHtcbiAgICAgICAgICBpZiAoaXNDb2xvcikgdC5jb2xvclNwYWNlID0gVEhSRUUuU1JHQkNvbG9yU3BhY2U7XG4gICAgICAgICAgcmVzb2x2ZSh0KTtcbiAgICAgICAgfSxcbiAgICAgICAgdW5kZWZpbmVkLFxuICAgICAgICByZWplY3RcbiAgICAgICk7XG4gICAgfSk7XG5cbiAgY29uc3QgbG9hZEdsYiA9ICh1cmw6IHN0cmluZyk6IFByb21pc2U8VEhSRUUuT2JqZWN0M0Q+ID0+XG4gICAgbmV3IFByb21pc2UoKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuICAgICAgZ2x0ZkxvYWRlci5sb2FkKHVybCwgKGcpID0+IHJlc29sdmUoZy5zY2VuZSksIHVuZGVmaW5lZCwgcmVqZWN0KTtcbiAgICB9KTtcblxuICBjb25zdCBbZW5hbWVsVGV4LCBjYXIsIHN0ZWVyaW5nV2hlZWwsIHRvd25Ib3VzZSwgdG93blNob3AsIHN0cmVldFRyZWUsIHN0cmVldExhbXBdID0gYXdhaXQgUHJvbWlzZS5hbGwoW1xuICAgIGxvYWRUZXgoJ2Fzc2V0cy90ZXh0dXJlcy9jYWJpbmV0X2VuYW1lbC5wbmcnLCB0cnVlKSxcbiAgICBsb2FkR2xiKCdhc3NldHMvbW9kZWxzL3JldHJvX2Nhci5nbGInKSxcbiAgICBsb2FkR2xiKCdhc3NldHMvbW9kZWxzL3N0ZWVyaW5nX3doZWVsLmdsYicpLFxuICAgIGxvYWRHbGIoJ2Fzc2V0cy9tb2RlbHMvdG93bl9ob3VzZS5nbGInKSxcbiAgICBsb2FkR2xiKCdhc3NldHMvbW9kZWxzL3Rvd25fc2hvcC5nbGInKSxcbiAgICBsb2FkR2xiKCdhc3NldHMvbW9kZWxzL3N0cmVldF90cmVlLmdsYicpLFxuICAgIGxvYWRHbGIoJ2Fzc2V0cy9tb2RlbHMvc3RyZWV0X2xhbXAuZ2xiJyksXG4gIF0pO1xuXG4gIGNvbnN0IG1vZGVsczogTG9hZGVkTW9kZWxzID0ge1xuICAgIGNhcixcbiAgICBzdGVlcmluZ1doZWVsLFxuICAgIHRvd25Ib3VzZSxcbiAgICB0b3duU2hvcCxcbiAgICBzdHJlZXRUcmVlLFxuICAgIHN0cmVldExhbXAsXG4gIH07XG5cbiAgY29uc3QgY2FiaW5ldDogQ2FiaW5ldFJpZyA9IGJ1aWxkQ2FiaW5ldChlbmFtZWxUZXgsIG1vZGVscy5zdGVlcmluZ1doZWVsKTtcbiAgc2NlbmUuYWRkKGNhYmluZXQuZ3JvdXApO1xuXG4gIGNvbnN0IHdvcmxkID0gbmV3IEt5b3RvRGlvcmFtYVdvcmxkKHNjZW5lLCBtb2RlbHMpO1xuICBjb25zdCBhdWRpbyA9IG5ldyBSZXRyb0F1ZGlvKCk7XG5cbiAgLy8gUGVyc2lzdGVudCByZWNvcmQgaHlkcmF0aW9uIChub24tYmxvY2tpbmcpXG4gIGxldCByZWNvcmRzOiBTYXZlUmVjb3JkID0geyBiZXN0RGlzdGFuY2U6IDAsIGJlc3RUaW1lU2VjOiBudWxsLCBjbGVhcnM6IDAgfTtcbiAgdm9pZCBsb2FkUmVjb3JkcygpLnRoZW4oKHIpID0+IHtcbiAgICByZWNvcmRzID0gcjtcbiAgICBzdGF0ZS5iZXN0RGlzdGFuY2UgPSByLmJlc3REaXN0YW5jZTtcbiAgfSk7XG5cbiAgLy8gU2ltdWxhdGlvbiBzdGF0ZVxuICBsZXQgc2NyZWVuOiBTY3JlZW5TdGF0ZSA9ICd0aXRsZSc7XG4gIGxldCBwYXVzZWQgPSBmYWxzZTtcbiAgbGV0IGRpc3RhbmNlID0gMDtcbiAgbGV0IGRlbW9EaXN0YW5jZSA9IDEyO1xuICBsZXQgdGltZVJlbWFpbmluZyA9IFRJTUVfTElNSVQ7XG4gIGxldCBmdWVsID0gMTAwO1xuICBsZXQgaGVhbHRoID0gTUFYX0hFQUxUSDtcbiAgbGV0IG9mZkxhbmUgPSBmYWxzZTtcbiAgbGV0IG5lYXJlc3RMYW5lOiAwIHwgMSA9IDA7XG4gIGxldCBjdXJyZW50U3BlZWQgPSBCQVNFX1NQRUVEO1xuICBsZXQgcGxheWVyWCA9IDA7XG4gIGxldCBzdGVlclZpc3VhbCA9IDA7XG4gIGxldCB3ZWF0aGVyOiBXZWF0aGVyVHlwZSA9ICdzdW5ueSc7XG4gIGxldCBuZXh0V2VhdGhlckluID0gMTQuNTtcbiAgbGV0IGVuZFJlYXNvbjogRW5kUmVhc29uID0gJ25vbmUnO1xuICBsZXQgc2hha2VUaW1lciA9IDA7XG4gIGxldCBsb3dGdWVsQmVlcFRpbWVyID0gMDtcbiAgbGV0IGRhbWFnZVNmeFRpbWVyID0gMDtcbiAgbGV0IHdhc1R1cmJvQWN0aXZlID0gZmFsc2U7XG4gIGxldCBlbGFwc2VkU2ltVGltZSA9IDA7XG5cbiAgLy8gSW5wdXQgc3RhdGVcbiAgY29uc3Qga2V5cyA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuICBsZXQgdG91Y2hTdGVlciA9IDA7XG4gIGxldCB0b3VjaFR1cmJvID0gZmFsc2U7XG4gIGxldCBwb2ludGVyRHJhZ1N0ZWVyID0gMDtcbiAgbGV0IGRyYWdnaW5nQ2FudmFzID0gZmFsc2U7XG4gIGxldCBkcmFnU3RhcnRYID0gMDtcblxuICBjb25zdCBzdGF0ZTogR2FtZVN0YXRlU25hcHNob3QgPSB7XG4gICAgc2NyZWVuLFxuICAgIHNjb3JlOiAwLFxuICAgIGxpdmVzOiAxLFxuICAgIGhlYWx0aDogTUFYX0hFQUxUSCxcbiAgICBtYXhIZWFsdGg6IE1BWF9IRUFMVEgsXG4gICAgb2ZmTGFuZTogZmFsc2UsXG4gICAgZGlzdGFuY2UsXG4gICAgZ29hbERpc3RhbmNlOiBHT0FMX0RJU1RBTkNFLFxuICAgIHRpbWVSZW1haW5pbmcsXG4gICAgZnVlbCxcbiAgICBzcGVlZEttaDogMCxcbiAgICB0dXJib0FjdGl2ZTogZmFsc2UsXG4gICAgd2VhdGhlcixcbiAgICBkaXN0cmljdDogRElTVFJJQ1RTWzBdLm5hbWUsXG4gICAgZW5kUmVhc29uLFxuICAgIGJlc3REaXN0YW5jZTogcmVjb3Jkcy5iZXN0RGlzdGFuY2UsXG4gICAgbXV0ZWQ6IGZhbHNlLFxuICAgIHBsYXllcjogeyB4OiAwLCBsYW5lOiAwLCBzdGVlcjogMCB9LFxuICB9O1xuXG4gIGZ1bmN0aW9uIGdldERpc3RyaWN0KGRpc3Q6IG51bWJlcik6IHN0cmluZyB7XG4gICAgbGV0IG5hbWUgPSBESVNUUklDVFNbMF0ubmFtZTtcbiAgICBmb3IgKGNvbnN0IGQgb2YgRElTVFJJQ1RTKSB7XG4gICAgICBpZiAoZGlzdCA+PSBkLmZyb20pIG5hbWUgPSBkLm5hbWU7XG4gICAgfVxuICAgIHJldHVybiBuYW1lO1xuICB9XG5cbiAgZnVuY3Rpb24gYXBwbHlXZWF0aGVyKG5leHQ6IFdlYXRoZXJUeXBlLCBhbm5vdW5jZTogYm9vbGVhbik6IHZvaWQge1xuICAgIHdlYXRoZXIgPSBuZXh0O1xuICAgIHdvcmxkLnNldFdlYXRoZXIobmV4dCwgIWFubm91bmNlKTtcbiAgICBjYWJpbmV0LnNldFdlYXRoZXJMYW1wKFdFQVRIRVJfTEFNUF9DT0xPUlNbbmV4dF0pO1xuICAgIGlmIChhbm5vdW5jZSkge1xuICAgICAgYXVkaW8ucGxheVNmeCgnd2VhdGhlcicsIDAuODUpO1xuICAgICAgaHVkLnNob3dXZWF0aGVyQmFubmVyKG5leHQpO1xuICAgIH1cbiAgfVxuXG4gIGZ1bmN0aW9uIHN5bmNTbmFwc2hvdCgpOiB2b2lkIHtcbiAgICBzdGF0ZS5zY3JlZW4gPSBzY3JlZW47XG4gICAgc3RhdGUuc2NvcmUgPSBNYXRoLmZsb29yKGRpc3RhbmNlKTtcbiAgICBzdGF0ZS5saXZlcyA9IGVuZFJlYXNvbiA9PT0gJ25vbmUnID8gMSA6IDA7XG4gICAgc3RhdGUuaGVhbHRoID0gTWF0aC5tYXgoMCwgTWF0aC5yb3VuZChoZWFsdGggKiAxMCkgLyAxMCk7XG4gICAgc3RhdGUubWF4SGVhbHRoID0gTUFYX0hFQUxUSDtcbiAgICBzdGF0ZS5vZmZMYW5lID0gb2ZmTGFuZSAmJiBzY3JlZW4gPT09ICdwbGF5aW5nJztcbiAgICBzdGF0ZS5kaXN0YW5jZSA9IE1hdGgucm91bmQoZGlzdGFuY2UgKiAxMCkgLyAxMDtcbiAgICBzdGF0ZS50aW1lUmVtYWluaW5nID0gTWF0aC5tYXgoMCwgTWF0aC5yb3VuZCh0aW1lUmVtYWluaW5nICogMTApIC8gMTApO1xuICAgIHN0YXRlLmZ1ZWwgPSBNYXRoLm1heCgwLCBNYXRoLnJvdW5kKGZ1ZWwgKiAxMCkgLyAxMCk7XG4gICAgc3RhdGUuc3BlZWRLbWggPSBzY3JlZW4gPT09ICdwbGF5aW5nJyA/IE1hdGgucm91bmQoY3VycmVudFNwZWVkICogMy4wKSA6IDA7XG4gICAgc3RhdGUudHVyYm9BY3RpdmUgPSB3YXNUdXJib0FjdGl2ZSAmJiBzY3JlZW4gPT09ICdwbGF5aW5nJztcbiAgICBzdGF0ZS53ZWF0aGVyID0gd2VhdGhlcjtcbiAgICBzdGF0ZS5kaXN0cmljdCA9IGdldERpc3RyaWN0KGRpc3RhbmNlKTtcbiAgICBzdGF0ZS5lbmRSZWFzb24gPSBlbmRSZWFzb247XG4gICAgc3RhdGUuYmVzdERpc3RhbmNlID0gcmVjb3Jkcy5iZXN0RGlzdGFuY2U7XG4gICAgc3RhdGUubXV0ZWQgPSBhdWRpby5pc011dGVkKCk7XG4gICAgc3RhdGUucGxheWVyLnggPSBNYXRoLnJvdW5kKHBsYXllclggKiAxMDApIC8gMTAwO1xuICAgIHN0YXRlLnBsYXllci5sYW5lID0gbmVhcmVzdExhbmU7XG4gICAgc3RhdGUucGxheWVyLnN0ZWVyID0gTWF0aC5yb3VuZChzdGVlclZpc3VhbCAqIDEwMCkgLyAxMDA7XG4gIH1cblxuICBmdW5jdGlvbiBzdGFydEdhbWUoKTogdm9pZCB7XG4gICAgYXVkaW8udW5sb2NrKCk7XG4gICAgYXVkaW8ucGxheVNmeCgnY2xpY2snLCAwLjkpO1xuICAgIGF1ZGlvLnNldEJnbVBsYXlpbmcodHJ1ZSk7XG5cbiAgICBzY3JlZW4gPSAncGxheWluZyc7XG4gICAgcGF1c2VkID0gZmFsc2U7XG4gICAgZGlzdGFuY2UgPSAwO1xuICAgIHRpbWVSZW1haW5pbmcgPSBUSU1FX0xJTUlUO1xuICAgIGZ1ZWwgPSAxMDA7XG4gICAgaGVhbHRoID0gTUFYX0hFQUxUSDtcbiAgICBvZmZMYW5lID0gZmFsc2U7XG4gICAgbmVhcmVzdExhbmUgPSAwO1xuICAgIGN1cnJlbnRTcGVlZCA9IEJBU0VfU1BFRUQ7XG4gICAgcGxheWVyWCA9IDA7XG4gICAgc3RlZXJWaXN1YWwgPSAwO1xuICAgIGVuZFJlYXNvbiA9ICdub25lJztcbiAgICBzaGFrZVRpbWVyID0gMDtcbiAgICBsb3dGdWVsQmVlcFRpbWVyID0gMDtcbiAgICBkYW1hZ2VTZnhUaW1lciA9IDA7XG4gICAgd2FzVHVyYm9BY3RpdmUgPSBmYWxzZTtcbiAgICBuZXh0V2VhdGhlckluID0gMTMgKyBNYXRoLnJhbmRvbSgpICogNTtcblxuICAgIHdvcmxkLnJlc2V0KCk7XG4gICAgYXBwbHlXZWF0aGVyKCdzdW5ueScsIGZhbHNlKTtcbiAgICBzeW5jU25hcHNob3QoKTtcbiAgICBodWQuc3luYyhzdGF0ZSk7XG4gIH1cblxuICBmdW5jdGlvbiBmaW5pc2hHYW1lKHJlYXNvbjogRW5kUmVhc29uKTogdm9pZCB7XG4gICAgaWYgKHNjcmVlbiA9PT0gJ2dhbWVvdmVyJykgcmV0dXJuO1xuICAgIHNjcmVlbiA9ICdnYW1lb3Zlcic7XG4gICAgZW5kUmVhc29uID0gcmVhc29uO1xuICAgIG9mZkxhbmUgPSBmYWxzZTtcbiAgICB3YXNUdXJib0FjdGl2ZSA9IGZhbHNlO1xuICAgIGF1ZGlvLnNldEJnbVBsYXlpbmcoZmFsc2UpO1xuICAgIGF1ZGlvLnVwZGF0ZUVuZ2luZSgwLCBmYWxzZSwgZmFsc2UpO1xuXG4gICAgaWYgKHJlYXNvbiA9PT0gJ2dvYWwnKSB7XG4gICAgICBhdWRpby5wbGF5U2Z4KCdnb2FsJywgMS4wKTtcbiAgICAgIHJlY29yZHMuY2xlYXJzICs9IDE7XG4gICAgICBjb25zdCBydW5UaW1lID0gTWF0aC5yb3VuZCgoVElNRV9MSU1JVCAtIHRpbWVSZW1haW5pbmcpICogMTApIC8gMTA7XG4gICAgICBpZiAocmVjb3Jkcy5iZXN0VGltZVNlYyA9PT0gbnVsbCB8fCBydW5UaW1lIDwgcmVjb3Jkcy5iZXN0VGltZVNlYykge1xuICAgICAgICByZWNvcmRzLmJlc3RUaW1lU2VjID0gcnVuVGltZTtcbiAgICAgIH1cbiAgICB9IGVsc2Uge1xuICAgICAgYXVkaW8ucGxheVNmeCgnZ2FtZW92ZXInLCAwLjk1KTtcbiAgICB9XG5cbiAgICBjb25zdCBmaW5hbERpc3RhbmNlID0gTWF0aC5mbG9vcihkaXN0YW5jZSk7XG4gICAgaWYgKGZpbmFsRGlzdGFuY2UgPiByZWNvcmRzLmJlc3REaXN0YW5jZSkge1xuICAgICAgcmVjb3Jkcy5iZXN0RGlzdGFuY2UgPSBmaW5hbERpc3RhbmNlO1xuICAgIH1cbiAgICB2b2lkIHNhdmVSZWNvcmRzKHJlY29yZHMpO1xuXG4gICAgc3luY1NuYXBzaG90KCk7XG4gICAgaHVkLnN5bmMoc3RhdGUpO1xuICB9XG5cbiAgY29uc3QgaHVkID0gbmV3IFJldHJvSHVkKHtcbiAgICBvblN0YXJ0OiAoKSA9PiBzdGFydEdhbWUoKSxcbiAgICBvblJldHJ5OiAoKSA9PiBzdGFydEdhbWUoKSxcbiAgICBvblRvZ2dsZU11dGU6ICgpID0+IHtcbiAgICAgIGF1ZGlvLnVubG9jaygpO1xuICAgICAgYXVkaW8udG9nZ2xlTXV0ZSgpO1xuICAgICAgc3luY1NuYXBzaG90KCk7XG4gICAgICBodWQuc3luYyhzdGF0ZSk7XG4gICAgfSxcbiAgICBvblRvdWNoU3RlZXI6IChkaXIpID0+IHtcbiAgICAgIHRvdWNoU3RlZXIgPSBkaXI7XG4gICAgfSxcbiAgICBvblRvdWNoVHVyYm86IChhY3RpdmUpID0+IHtcbiAgICAgIHRvdWNoVHVyYm8gPSBhY3RpdmU7XG4gICAgfSxcbiAgfSk7XG5cbiAgLy8gS2V5Ym9hcmQgY29udHJvbHNcbiAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCAoZSkgPT4ge1xuICAgIGlmIChbJ0Fycm93TGVmdCcsICdBcnJvd1JpZ2h0JywgJ0Fycm93VXAnLCAnQXJyb3dEb3duJywgJ1NwYWNlJ10uaW5jbHVkZXMoZS5jb2RlKSkge1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgIH1cbiAgICBrZXlzLmFkZChlLmNvZGUpO1xuICAgIGlmICgoZS5jb2RlID09PSAnRW50ZXInIHx8IGUuY29kZSA9PT0gJ1NwYWNlJykgJiYgc2NyZWVuID09PSAndGl0bGUnKSB7XG4gICAgICBzdGFydEdhbWUoKTtcbiAgICB9IGVsc2UgaWYgKGUuY29kZSA9PT0gJ0tleVInICYmIHNjcmVlbiA9PT0gJ2dhbWVvdmVyJykge1xuICAgICAgc3RhcnRHYW1lKCk7XG4gICAgfVxuICB9KTtcblxuICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigna2V5dXAnLCAoZSkgPT4ge1xuICAgIGtleXMuZGVsZXRlKGUuY29kZSk7XG4gIH0pO1xuXG4gIC8vIERpcmVjdCBjYW52YXMgcG9pbnRlci1kcmFnIHN0ZWVyaW5nIGZvciBpbnR1aXRpdmUgdG91Y2gvbW91c2UgY29udHJvbFxuICBjYW52YXMuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmRvd24nLCAoZSkgPT4ge1xuICAgIGlmIChzY3JlZW4gIT09ICdwbGF5aW5nJykgcmV0dXJuO1xuICAgIGRyYWdnaW5nQ2FudmFzID0gdHJ1ZTtcbiAgICBkcmFnU3RhcnRYID0gZS5jbGllbnRYO1xuICAgIHBvaW50ZXJEcmFnU3RlZXIgPSAwO1xuICB9KTtcblxuICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcm1vdmUnLCAoZSkgPT4ge1xuICAgIGlmICghZHJhZ2dpbmdDYW52YXMgfHwgc2NyZWVuICE9PSAncGxheWluZycpIHJldHVybjtcbiAgICBjb25zdCBkeCA9IGUuY2xpZW50WCAtIGRyYWdTdGFydFg7XG4gICAgcG9pbnRlckRyYWdTdGVlciA9IFRIUkVFLk1hdGhVdGlscy5jbGFtcChkeCAvIDU1LCAtMSwgMSk7XG4gIH0pO1xuXG4gIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVydXAnLCAoKSA9PiB7XG4gICAgZHJhZ2dpbmdDYW52YXMgPSBmYWxzZTtcbiAgICBwb2ludGVyRHJhZ1N0ZWVyID0gMDtcbiAgfSk7XG5cbiAgLy8gUG9sbCBoYXJkd2FyZSBnYW1lcGFkIGlmIGNvbm5lY3RlZFxuICBmdW5jdGlvbiByZWFkR2FtZXBhZCgpOiB7IHN0ZWVyOiBudW1iZXI7IHR1cmJvOiBib29sZWFuIH0ge1xuICAgIGNvbnN0IHBhZHMgPSBuYXZpZ2F0b3IuZ2V0R2FtZXBhZHM/LigpO1xuICAgIGlmICghcGFkcykgcmV0dXJuIHsgc3RlZXI6IDAsIHR1cmJvOiBmYWxzZSB9O1xuICAgIGZvciAoY29uc3QgcCBvZiBwYWRzKSB7XG4gICAgICBpZiAoIXApIGNvbnRpbnVlO1xuICAgICAgbGV0IHN0ZWVyID0gTWF0aC5hYnMocC5heGVzWzBdIHx8IDApID4gMC4xOCA/IHAuYXhlc1swXSA6IDA7XG4gICAgICBpZiAocC5idXR0b25zWzE0XT8ucHJlc3NlZCkgc3RlZXIgPSAtMTtcbiAgICAgIGlmIChwLmJ1dHRvbnNbMTVdPy5wcmVzc2VkKSBzdGVlciA9IDE7XG4gICAgICBjb25zdCB0dXJibyA9IEJvb2xlYW4ocC5idXR0b25zWzBdPy5wcmVzc2VkIHx8IHAuYnV0dG9uc1s3XT8ucHJlc3NlZCB8fCBwLmJ1dHRvbnNbMV0/LnByZXNzZWQpO1xuICAgICAgcmV0dXJuIHsgc3RlZXIsIHR1cmJvIH07XG4gICAgfVxuICAgIHJldHVybiB7IHN0ZWVyOiAwLCB0dXJibzogZmFsc2UgfTtcbiAgfVxuXG4gIGZ1bmN0aW9uIHN0ZXBTaW11bGF0aW9uKGR0OiBudW1iZXIpOiB2b2lkIHtcbiAgICBlbGFwc2VkU2ltVGltZSArPSBkdDtcblxuICAgIGlmIChzY3JlZW4gIT09ICdwbGF5aW5nJykge1xuICAgICAgLy8gQXR0cmFjdCBtb2RlOiBzbW9vdGhseSBmb2xsb3cgdGhlIHdpbmRpbmcgMi1sYW5lIGJlbHQsIHN3aXRjaGluZyBsYW5lcyBhdCBpbnRlcnNlY3Rpb25zIVxuICAgICAgY29uc3QgaWRsZVNwZWVkID0gMTAuNTtcbiAgICAgIGRlbW9EaXN0YW5jZSArPSBpZGxlU3BlZWQgKiBkdDtcbiAgICAgIGNvbnN0IHRyYWNrID0gc2FtcGxlVHJhY2soZGVtb0Rpc3RhbmNlKTtcbiAgICAgIGNvbnN0IHVzZVJpZ2h0TGFuZSA9IE1hdGguZmxvb3IoZGVtb0Rpc3RhbmNlIC8gMzApICUgMiA9PT0gMTtcbiAgICAgIGNvbnN0IHRhcmdldFggPSB1c2VSaWdodExhbmUgPyB0cmFjay5yaWdodENlbnRlciA6IHRyYWNrLmxlZnRDZW50ZXI7XG4gICAgICBjb25zdCBwcmV2WCA9IHBsYXllclg7XG4gICAgICBwbGF5ZXJYID0gVEhSRUUuTWF0aFV0aWxzLmxlcnAocGxheWVyWCwgdGFyZ2V0WCwgTWF0aC5taW4oMSwgZHQgKiA2KSk7XG4gICAgICBjb25zdCBkZW1vU3RlZXIgPSBUSFJFRS5NYXRoVXRpbHMuY2xhbXAoKHBsYXllclggLSBwcmV2WCkgLyBNYXRoLm1heChkdCAqIDQsIDAuMDEpLCAtMC44LCAwLjgpO1xuICAgICAgY2FiaW5ldC5zZXRTdGVlcmluZyhkZW1vU3RlZXIgKiAwLjkpO1xuICAgICAgY2FiaW5ldC5zZXRUdXJib0xhbXAoZmFsc2UpO1xuICAgICAgY2FiaW5ldC5zZXRGdWVsV2FybmluZyhmYWxzZSwgZWxhcHNlZFNpbVRpbWUpO1xuICAgICAgd29ybGQudXBkYXRlKFxuICAgICAgICBkdCxcbiAgICAgICAgaWRsZVNwZWVkLFxuICAgICAgICBkZW1vRGlzdGFuY2UsXG4gICAgICAgIDAsXG4gICAgICAgIEdPQUxfRElTVEFOQ0UsXG4gICAgICAgIHBsYXllclgsXG4gICAgICAgIGRlbW9TdGVlcixcbiAgICAgICAgZmFsc2UsXG4gICAgICAgIGZhbHNlLFxuICAgICAgICBlbGFwc2VkU2ltVGltZVxuICAgICAgKTtcbiAgICAgIHN5bmNTbmFwc2hvdCgpO1xuICAgICAgaHVkLnN5bmMoc3RhdGUpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIEdhdGhlciBzdGVlcmluZyAmIHR1cmJvIGlucHV0c1xuICAgIGNvbnN0IGdwID0gcmVhZEdhbWVwYWQoKTtcbiAgICBjb25zdCBrZXlTdGVlciA9XG4gICAgICAoa2V5cy5oYXMoJ0Fycm93UmlnaHQnKSB8fCBrZXlzLmhhcygnS2V5RCcpID8gMSA6IDApIC1cbiAgICAgIChrZXlzLmhhcygnQXJyb3dMZWZ0JykgfHwga2V5cy5oYXMoJ0tleUEnKSA/IDEgOiAwKTtcbiAgICBjb25zdCBzdGVlcklucHV0ID0gVEhSRUUuTWF0aFV0aWxzLmNsYW1wKFxuICAgICAga2V5U3RlZXIgIT09IDBcbiAgICAgICAgPyBrZXlTdGVlclxuICAgICAgICA6IHRvdWNoU3RlZXIgIT09IDBcbiAgICAgICAgPyB0b3VjaFN0ZWVyXG4gICAgICAgIDogTWF0aC5hYnMocG9pbnRlckRyYWdTdGVlcikgPiAwLjA1XG4gICAgICAgID8gcG9pbnRlckRyYWdTdGVlclxuICAgICAgICA6IGdwLnN0ZWVyLFxuICAgICAgLTEsXG4gICAgICAxXG4gICAgKTtcblxuICAgIGNvbnN0IHR1cmJvUHJlc3NlZCA9XG4gICAgICBrZXlzLmhhcygnU3BhY2UnKSB8fCBrZXlzLmhhcygnQXJyb3dVcCcpIHx8IGtleXMuaGFzKCdLZXlXJykgfHwgdG91Y2hUdXJibyB8fCBncC50dXJibztcbiAgICBjb25zdCB0dXJib0FjdGl2ZSA9IHR1cmJvUHJlc3NlZCAmJiBmdWVsID4gMDtcblxuICAgIGlmICh0dXJib0FjdGl2ZSAmJiAhd2FzVHVyYm9BY3RpdmUpIHtcbiAgICAgIGF1ZGlvLnBsYXlTZngoJ3R1cmJvJywgMC44KTtcbiAgICB9XG4gICAgd2FzVHVyYm9BY3RpdmUgPSB0dXJib0FjdGl2ZTtcblxuICAgIC8vIFJlc3BvbnNpdmUgc3RlZXJpbmcgdHVuZWQgdG8gdHJhY2sgdGhlIHdpbmRpbmcgMi1sYW5lIGN1cnZlcyBjbGVhbmx5XG4gICAgY29uc3QgYmFzZVN0ZWVyU3BlZWQgPSB3ZWF0aGVyID09PSAncmFpbicgPyA4LjIgOiA5LjQ7XG4gICAgY29uc3Qgc3RlZXJTcGVlZCA9IHR1cmJvQWN0aXZlID8gYmFzZVN0ZWVyU3BlZWQgKiAxLjE1IDogYmFzZVN0ZWVyU3BlZWQ7XG4gICAgcGxheWVyWCA9IFRIUkVFLk1hdGhVdGlscy5jbGFtcChcbiAgICAgIHBsYXllclggKyBzdGVlcklucHV0ICogc3RlZXJTcGVlZCAqIGR0LFxuICAgICAgLVJPQURfSEFMRl9XSURUSCArIDAuNDgsXG4gICAgICBST0FEX0hBTEZfV0lEVEggLSAwLjQ4XG4gICAgKTtcbiAgICBzdGVlclZpc3VhbCA9IFRIUkVFLk1hdGhVdGlscy5sZXJwKHN0ZWVyVmlzdWFsLCBzdGVlcklucHV0LCBNYXRoLm1pbigxLCBkdCAqIDEyKSk7XG4gICAgY2FiaW5ldC5zZXRTdGVlcmluZyhzdGVlclZpc3VhbCAqIDEuMTUpO1xuICAgIGNhYmluZXQuc2V0VHVyYm9MYW1wKHR1cmJvQWN0aXZlKTtcblxuICAgIC8vIEV2YWx1YXRlIHdoZXRoZXIgdGhlIGNhciBpcyBpbnNpZGUgZWl0aGVyIG9mIHRoZSAyIHZhbGlkIGxhbmVzXG4gICAgY29uc3QgbGFuZUV2YWwgPSBldmFsdWF0ZUxhbmVTdGF0dXMoZGlzdGFuY2UsIHBsYXllclgpO1xuICAgIG9mZkxhbmUgPSAhbGFuZUV2YWwub25MYW5lO1xuICAgIG5lYXJlc3RMYW5lID0gbGFuZUV2YWwubmVhcmVzdExhbmU7XG5cbiAgICAvLyBTcGVlZCAmIGFjY2VsZXJhdGlvbiAob2ZmLWxhbmUgZHJhZ3Mgc3BlZWQgc2xpZ2h0bHkgc28gZ29pbmcgb2ZmLXRyYWNrIGZlZWxzIHRhY3RpbGUpXG4gICAgY29uc3QgcmF3VGFyZ2V0U3BlZWQgPSB0dXJib0FjdGl2ZSA/IFRVUkJPX1NQRUVEIDogQkFTRV9TUEVFRDtcbiAgICBjb25zdCB0YXJnZXRTcGVlZCA9IG9mZkxhbmUgPyByYXdUYXJnZXRTcGVlZCAqIDAuNzggOiByYXdUYXJnZXRTcGVlZDtcbiAgICBjb25zdCBhY2NlbFJhdGUgPSBjdXJyZW50U3BlZWQgPCB0YXJnZXRTcGVlZCA/IDIuOCA6IDQuNTtcbiAgICBjdXJyZW50U3BlZWQgPSBUSFJFRS5NYXRoVXRpbHMubGVycChjdXJyZW50U3BlZWQsIHRhcmdldFNwZWVkLCBNYXRoLm1pbigxLCBkdCAqIGFjY2VsUmF0ZSkpO1xuXG4gICAgLy8gRGlzdGFuY2UsIHRpbWVyLCBhbmQgZnVlbCBjb25zdW1wdGlvblxuICAgIGNvbnN0IGRlbHRhRGlzdCA9IGN1cnJlbnRTcGVlZCAqIGR0O1xuICAgIGRpc3RhbmNlICs9IGRlbHRhRGlzdDtcbiAgICB0aW1lUmVtYWluaW5nIC09IGR0O1xuXG4gICAgY29uc3QgYnVyblJhdGUgPSB0dXJib0FjdGl2ZSA/IFRVUkJPX0ZVRUxfQlVSTiA6IE5PUk1BTF9GVUVMX0JVUk47XG4gICAgZnVlbCA9IE1hdGgubWF4KDAsIGZ1ZWwgLSBidXJuUmF0ZSAqIGR0KTtcblxuICAgIC8vIE9mZi1sYW5lIGR1cmFiaWxpdHkgZGFtYWdlICYgYXVkaW92aXN1YWwgd2FybmluZ1xuICAgIGlmIChvZmZMYW5lKSB7XG4gICAgICBoZWFsdGggPSBNYXRoLm1heCgwLCBoZWFsdGggLSBPRkZfTEFORV9EQU1BR0VfUEVSX1NFQyAqIGR0KTtcbiAgICAgIHNoYWtlVGltZXIgPSBNYXRoLm1heChzaGFrZVRpbWVyLCAwLjE0KTtcbiAgICAgIGRhbWFnZVNmeFRpbWVyIC09IGR0O1xuICAgICAgaWYgKGRhbWFnZVNmeFRpbWVyIDw9IDApIHtcbiAgICAgICAgYXVkaW8ucGxheVNmeCgnY3Jhc2gnLCAwLjc4KTtcbiAgICAgICAgbmF2aWdhdG9yLnZpYnJhdGU/LigxOCk7XG4gICAgICAgIGRhbWFnZVNmeFRpbWVyID0gMC4zNjtcbiAgICAgIH1cbiAgICB9IGVsc2Uge1xuICAgICAgZGFtYWdlU2Z4VGltZXIgPSBNYXRoLm1pbihkYW1hZ2VTZnhUaW1lciwgMC4wNSk7XG4gICAgfVxuXG4gICAgLy8gTG93IGZ1ZWwgb3IgY3JpdGljYWwgaGVhbHRoIHdhcm5pbmcgbGFtcFxuICAgIGNvbnN0IGlzTG93RnVlbCA9IGZ1ZWwgPD0gMjIgJiYgZnVlbCA+IDA7XG4gICAgY2FiaW5ldC5zZXRGdWVsV2FybmluZyhpc0xvd0Z1ZWwgfHwgb2ZmTGFuZSwgZWxhcHNlZFNpbVRpbWUpO1xuICAgIGlmIChpc0xvd0Z1ZWwpIHtcbiAgICAgIGxvd0Z1ZWxCZWVwVGltZXIgLT0gZHQ7XG4gICAgICBpZiAobG93RnVlbEJlZXBUaW1lciA8PSAwKSB7XG4gICAgICAgIGF1ZGlvLnBsYXlTZngoJ2xvd19mdWVsJywgMC42NSk7XG4gICAgICAgIGxvd0Z1ZWxCZWVwVGltZXIgPSAxLjE1O1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIER5bmFtaWMgcmFuZG9tIHdlYXRoZXIgY3ljbGVcbiAgICBuZXh0V2VhdGhlckluIC09IGR0O1xuICAgIGlmIChuZXh0V2VhdGhlckluIDw9IDApIHtcbiAgICAgIGNvbnN0IG9wdGlvbnM6IFdlYXRoZXJUeXBlW10gPSAoWydzdW5ueScsICdyYWluJywgJ2R1c2snXSBhcyBXZWF0aGVyVHlwZVtdKS5maWx0ZXIoXG4gICAgICAgICh3KSA9PiB3ICE9PSB3ZWF0aGVyXG4gICAgICApO1xuICAgICAgY29uc3QgbmV4dCA9IG9wdGlvbnNbTWF0aC5mbG9vcihNYXRoLnJhbmRvbSgpICogb3B0aW9ucy5sZW5ndGgpXTtcbiAgICAgIGFwcGx5V2VhdGhlcihuZXh0LCB0cnVlKTtcbiAgICAgIG5leHRXZWF0aGVySW4gPSAxNCArIE1hdGgucmFuZG9tKCkgKiA2O1xuICAgIH1cblxuICAgIC8vIFRpbWVyc1xuICAgIGlmIChzaGFrZVRpbWVyID4gMCkgc2hha2VUaW1lciA9IE1hdGgubWF4KDAsIHNoYWtlVGltZXIgLSBkdCk7XG5cbiAgICAvLyBVcGRhdGUgZGlvcmFtYSB3b3JsZCAobm8gb2JzdGFjbGVzKVxuICAgIHdvcmxkLnVwZGF0ZShcbiAgICAgIGR0LFxuICAgICAgY3VycmVudFNwZWVkLFxuICAgICAgZGlzdGFuY2UsXG4gICAgICBkaXN0YW5jZSxcbiAgICAgIEdPQUxfRElTVEFOQ0UsXG4gICAgICBwbGF5ZXJYLFxuICAgICAgc3RlZXJWaXN1YWwsXG4gICAgICB0dXJib0FjdGl2ZSxcbiAgICAgIG9mZkxhbmUsXG4gICAgICBlbGFwc2VkU2ltVGltZVxuICAgICk7XG5cbiAgICAvLyBVcGRhdGUgZW5naW5lIGF1ZGlvIHBpdGNoXG4gICAgY29uc3Qgc3BlZWRSYXRpbyA9IFRIUkVFLk1hdGhVdGlscy5jbGFtcCgoY3VycmVudFNwZWVkIC0gOCkgLyAoVFVSQk9fU1BFRUQgLSA4KSwgMCwgMSk7XG4gICAgYXVkaW8udXBkYXRlRW5naW5lKHNwZWVkUmF0aW8sIHR1cmJvQWN0aXZlLCB0cnVlKTtcblxuICAgIC8vIENoZWNrIHdpbiAvIGxvc3MgY29uZGl0aW9uc1xuICAgIGlmIChoZWFsdGggPD0gMCkge1xuICAgICAgaGVhbHRoID0gMDtcbiAgICAgIGZpbmlzaEdhbWUoJ2RhbWFnZScpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBpZiAoZGlzdGFuY2UgPj0gR09BTF9ESVNUQU5DRSkge1xuICAgICAgZGlzdGFuY2UgPSBHT0FMX0RJU1RBTkNFO1xuICAgICAgZmluaXNoR2FtZSgnZ29hbCcpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBpZiAoZnVlbCA8PSAwKSB7XG4gICAgICBmdWVsID0gMDtcbiAgICAgIGZpbmlzaEdhbWUoJ2Z1ZWwnKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgaWYgKHRpbWVSZW1haW5pbmcgPD0gMCkge1xuICAgICAgdGltZVJlbWFpbmluZyA9IDA7XG4gICAgICBmaW5pc2hHYW1lKCd0aW1lJyk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgc3luY1NuYXBzaG90KCk7XG4gICAgaHVkLnN5bmMoc3RhdGUpO1xuICB9XG5cbiAgLy8gRXhwb3NlIGRldGVybWluaXN0aWMgcGxheXRlc3QgLyBkZWJ1ZyBoYW5kbGUgb24gd2luZG93LmdhbWVcbiAgd2luZG93LmdhbWUgPSB7XG4gICAgc3RhdGUsXG4gICAgc2ltKHNlY29uZHM6IG51bWJlcikge1xuICAgICAgY29uc3QgZml4ZWREdCA9IDEgLyA2MDtcbiAgICAgIGNvbnN0IHN0ZXBzID0gTWF0aC5tYXgoMSwgTWF0aC5yb3VuZChzZWNvbmRzIC8gZml4ZWREdCkpO1xuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBzdGVwczsgaSsrKSB7XG4gICAgICAgIHN0ZXBTaW11bGF0aW9uKGZpeGVkRHQpO1xuICAgICAgfVxuICAgICAgcmVuZGVyZXIucmVuZGVyKHNjZW5lLCBjYW1lcmEpO1xuICAgIH0sXG4gICAgcGF1c2UoKSB7XG4gICAgICBwYXVzZWQgPSB0cnVlO1xuICAgICAgYXVkaW8udXBkYXRlRW5naW5lKDAsIGZhbHNlLCBmYWxzZSk7XG4gICAgfSxcbiAgICByZXN1bWUoKSB7XG4gICAgICBwYXVzZWQgPSBmYWxzZTtcbiAgICB9LFxuICAgIHN0YXJ0KCkge1xuICAgICAgc3RhcnRHYW1lKCk7XG4gICAgfSxcbiAgICBzZXRXZWF0aGVyKHc6IFdlYXRoZXJUeXBlKSB7XG4gICAgICBhcHBseVdlYXRoZXIodywgdHJ1ZSk7XG4gICAgICBzeW5jU25hcHNob3QoKTtcbiAgICAgIGh1ZC5zeW5jKHN0YXRlKTtcbiAgICB9LFxuICAgIHNldEZ1ZWwoZjogbnVtYmVyKSB7XG4gICAgICBmdWVsID0gTWF0aC5tYXgoMCwgTWF0aC5taW4oMTAwLCBmKSk7XG4gICAgICBzeW5jU25hcHNob3QoKTtcbiAgICAgIGh1ZC5zeW5jKHN0YXRlKTtcbiAgICB9LFxuICAgIHNldEhlYWx0aChoOiBudW1iZXIpIHtcbiAgICAgIGhlYWx0aCA9IE1hdGgubWF4KDAsIE1hdGgubWluKE1BWF9IRUFMVEgsIGgpKTtcbiAgICAgIHN5bmNTbmFwc2hvdCgpO1xuICAgICAgaHVkLnN5bmMoc3RhdGUpO1xuICAgIH0sXG4gICAgc2V0RGlzdGFuY2UoZDogbnVtYmVyKSB7XG4gICAgICBkaXN0YW5jZSA9IE1hdGgubWF4KDAsIE1hdGgubWluKEdPQUxfRElTVEFOQ0UsIGQpKTtcbiAgICAgIHN5bmNTbmFwc2hvdCgpO1xuICAgICAgaHVkLnN5bmMoc3RhdGUpO1xuICAgIH0sXG4gICAgc2V0UGxheWVyWCh4OiBudW1iZXIpIHtcbiAgICAgIHBsYXllclggPSBUSFJFRS5NYXRoVXRpbHMuY2xhbXAoeCwgLVJPQURfSEFMRl9XSURUSCArIDAuNDgsIFJPQURfSEFMRl9XSURUSCAtIDAuNDgpO1xuICAgICAgc3luY1NuYXBzaG90KCk7XG4gICAgICBodWQuc3luYyhzdGF0ZSk7XG4gICAgfSxcbiAgfTtcblxuICAvLyBJbml0aWFsIEhVRCBzeW5jXG4gIHN5bmNTbmFwc2hvdCgpO1xuICBodWQuc3luYyhzdGF0ZSk7XG5cbiAgLy8gTWFpbiBhbmltYXRpb24gbG9vcCB3aXRoIFRIUkVFLlRpbWVyXG4gIGNvbnN0IHRpbWVyID0gbmV3IFRIUkVFLlRpbWVyKCk7XG4gIGZ1bmN0aW9uIGFuaW1hdGUodGltZT86IG51bWJlcik6IHZvaWQge1xuICAgIHJlcXVlc3RBbmltYXRpb25GcmFtZShhbmltYXRlKTtcbiAgICB0aW1lci51cGRhdGUodGltZSk7XG4gICAgY29uc3QgZHQgPSBNYXRoLm1pbih0aW1lci5nZXREZWx0YSgpLCAwLjA1KTtcblxuICAgIGlmICghcGF1c2VkKSB7XG4gICAgICBzdGVwU2ltdWxhdGlvbihkdCk7XG4gICAgfVxuXG4gICAgLy8gQ2FtZXJhIGZyYW1pbmcgKyBtZWNoYW5pY2FsIGNhYmluZXQgc2hha2Ugb24gb2ZmLWxhbmUgcnVtYmxlXG4gICAgY2FtZXJhLnBvc2l0aW9uLmNvcHkoYmFzZUNhbVBvcyk7XG4gICAgaWYgKHNoYWtlVGltZXIgPiAwKSB7XG4gICAgICBjb25zdCBtYWcgPSBzaGFrZVRpbWVyICogMC41NTtcbiAgICAgIGNhbWVyYS5wb3NpdGlvbi54ICs9IChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIG1hZztcbiAgICAgIGNhbWVyYS5wb3NpdGlvbi55ICs9IChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIG1hZztcbiAgICB9XG4gICAgY2FtZXJhLmxvb2tBdChiYXNlQ2FtTG9vayk7XG4gICAgcmVuZGVyZXIucmVuZGVyKHNjZW5lLCBjYW1lcmEpO1xuICB9XG5cbiAgcmVxdWVzdEFuaW1hdGlvbkZyYW1lKGFuaW1hdGUpO1xufVxuXG5tYWluKCkuY2F0Y2goKGVycikgPT4ge1xuICBjb25zb2xlLmVycm9yKCdGYWlsZWQgdG8gaW5pdGlhbGl6ZSBSZXRybyBNaW5pIERyaXZlOicsIGVycik7XG59KTtcbiIsICJpbXBvcnQgdHlwZSB7IFNhdmVSZWNvcmQgfSBmcm9tICcuL3R5cGVzJztcblxuY29uc3QgU1RPUkFHRV9LRVkgPSAncmV0cm9fbWluaV9kcml2ZV9yZWNvcmRzX3YxJztcblxuY29uc3QgREVGQVVMVF9SRUNPUkQ6IFNhdmVSZWNvcmQgPSB7XG4gIGJlc3REaXN0YW5jZTogMCxcbiAgYmVzdFRpbWVTZWM6IG51bGwsXG4gIGNsZWFyczogMCxcbn07XG5cbmNvbnN0IG1lbUZhbGxiYWNrID0gbmV3IE1hcDxzdHJpbmcsIHVua25vd24+KCk7XG5cbmZ1bmN0aW9uIHJlYWRMb2NhbEZhbGxiYWNrKCk6IFNhdmVSZWNvcmQge1xuICB0cnkge1xuICAgIGNvbnN0IHJhdyA9IHdpbmRvdy5sb2NhbFN0b3JhZ2UuZ2V0SXRlbShTVE9SQUdFX0tFWSk7XG4gICAgaWYgKHJhdykge1xuICAgICAgcmV0dXJuIHNhbml0aXplUmVjb3JkKEpTT04ucGFyc2UocmF3KSk7XG4gICAgfVxuICB9IGNhdGNoIHtcbiAgICAvLyBTYW5kYm94ZWQgaWZyYW1lOiB1c2UgbWVtb3J5IGZhbGxiYWNrXG4gIH1cbiAgY29uc3QgbWVtID0gbWVtRmFsbGJhY2suZ2V0KFNUT1JBR0VfS0VZKTtcbiAgcmV0dXJuIHNhbml0aXplUmVjb3JkKG1lbSk7XG59XG5cbmZ1bmN0aW9uIHdyaXRlTG9jYWxGYWxsYmFjayhyZWNvcmQ6IFNhdmVSZWNvcmQpOiB2b2lkIHtcbiAgbWVtRmFsbGJhY2suc2V0KFNUT1JBR0VfS0VZLCByZWNvcmQpO1xuICB0cnkge1xuICAgIHdpbmRvdy5sb2NhbFN0b3JhZ2Uuc2V0SXRlbShTVE9SQUdFX0tFWSwgSlNPTi5zdHJpbmdpZnkocmVjb3JkKSk7XG4gIH0gY2F0Y2gge1xuICAgIC8vIFNhbmRib3hlZCBpZnJhbWU6IG1lbW9yeSBmYWxsYmFjayBhbHJlYWR5IHVwZGF0ZWRcbiAgfVxufVxuXG5mdW5jdGlvbiBzYW5pdGl6ZVJlY29yZChyYXc6IHVua25vd24pOiBTYXZlUmVjb3JkIHtcbiAgaWYgKCFyYXcgfHwgdHlwZW9mIHJhdyAhPT0gJ29iamVjdCcpIHtcbiAgICByZXR1cm4geyAuLi5ERUZBVUxUX1JFQ09SRCB9O1xuICB9XG4gIGNvbnN0IG9iaiA9IHJhdyBhcyBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPjtcbiAgY29uc3QgYmVzdERpc3RhbmNlID1cbiAgICB0eXBlb2Ygb2JqLmJlc3REaXN0YW5jZSA9PT0gJ251bWJlcicgJiYgTnVtYmVyLmlzRmluaXRlKG9iai5iZXN0RGlzdGFuY2UpICYmIG9iai5iZXN0RGlzdGFuY2UgPj0gMFxuICAgICAgPyBNYXRoLmZsb29yKG9iai5iZXN0RGlzdGFuY2UpXG4gICAgICA6IDA7XG4gIGNvbnN0IGJlc3RUaW1lU2VjID1cbiAgICB0eXBlb2Ygb2JqLmJlc3RUaW1lU2VjID09PSAnbnVtYmVyJyAmJiBOdW1iZXIuaXNGaW5pdGUob2JqLmJlc3RUaW1lU2VjKSAmJiBvYmouYmVzdFRpbWVTZWMgPiAwXG4gICAgICA/IE1hdGgucm91bmQob2JqLmJlc3RUaW1lU2VjICogMTApIC8gMTBcbiAgICAgIDogbnVsbDtcbiAgY29uc3QgY2xlYXJzID1cbiAgICB0eXBlb2Ygb2JqLmNsZWFycyA9PT0gJ251bWJlcicgJiYgTnVtYmVyLmlzRmluaXRlKG9iai5jbGVhcnMpICYmIG9iai5jbGVhcnMgPj0gMFxuICAgICAgPyBNYXRoLmZsb29yKG9iai5jbGVhcnMpXG4gICAgICA6IDA7XG4gIHJldHVybiB7IGJlc3REaXN0YW5jZSwgYmVzdFRpbWVTZWMsIGNsZWFycyB9O1xufVxuXG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gbG9hZFJlY29yZHMoKTogUHJvbWlzZTxTYXZlUmVjb3JkPiB7XG4gIGNvbnN0IHN0b3JhZ2UgPSB3aW5kb3cucGlsbG93Zm9ydD8uc3RvcmFnZTtcbiAgaWYgKCFzdG9yYWdlKSB7XG4gICAgcmV0dXJuIHJlYWRMb2NhbEZhbGxiYWNrKCk7XG4gIH1cbiAgdHJ5IHtcbiAgICBjb25zdCB0aW1lb3V0ID0gbmV3IFByb21pc2U8bnVsbD4oKHJlc29sdmUpID0+IHNldFRpbWVvdXQoKCkgPT4gcmVzb2x2ZShudWxsKSwgNTAwKSk7XG4gICAgY29uc3QgcmF3ID0gYXdhaXQgUHJvbWlzZS5yYWNlKFtzdG9yYWdlLmdldChTVE9SQUdFX0tFWSwgbnVsbCksIHRpbWVvdXRdKTtcbiAgICBpZiAocmF3KSB7XG4gICAgICByZXR1cm4gc2FuaXRpemVSZWNvcmQocmF3KTtcbiAgICB9XG4gIH0gY2F0Y2gge1xuICAgIC8vIElnbm9yZSBzdG9yYWdlIGVycm9ycyBhbmQgcmV0dXJuIGRlZmF1bHRzXG4gIH1cbiAgcmV0dXJuIHsgLi4uREVGQVVMVF9SRUNPUkQgfTtcbn1cblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHNhdmVSZWNvcmRzKHJlY29yZDogU2F2ZVJlY29yZCk6IFByb21pc2U8dm9pZD4ge1xuICBjb25zdCBjbGVhbiA9IHNhbml0aXplUmVjb3JkKHJlY29yZCk7XG4gIGNvbnN0IHN0b3JhZ2UgPSB3aW5kb3cucGlsbG93Zm9ydD8uc3RvcmFnZTtcbiAgaWYgKCFzdG9yYWdlKSB7XG4gICAgd3JpdGVMb2NhbEZhbGxiYWNrKGNsZWFuKTtcbiAgICByZXR1cm47XG4gIH1cbiAgdHJ5IHtcbiAgICBhd2FpdCBzdG9yYWdlLnNldChTVE9SQUdFX0tFWSwgY2xlYW4pO1xuICB9IGNhdGNoIHtcbiAgICB3cml0ZUxvY2FsRmFsbGJhY2soY2xlYW4pO1xuICB9XG59XG4iLCAiZXhwb3J0IHR5cGUgU2Z4TmFtZSA9XG4gIHwgJ2NsaWNrJ1xuICB8ICdjcmFzaCdcbiAgfCAndHVyYm8nXG4gIHwgJ3dlYXRoZXInXG4gIHwgJ2xvd19mdWVsJ1xuICB8ICdnb2FsJ1xuICB8ICdnYW1lb3Zlcic7XG5cbmNvbnN0IFNGWF9GSUxFUzogUmVjb3JkPFNmeE5hbWUsIHN0cmluZz4gPSB7XG4gIGNsaWNrOiAnYXNzZXRzL2F1ZGlvL3NmeF9jbGljay53YXYnLFxuICBjcmFzaDogJ2Fzc2V0cy9hdWRpby9zZnhfY3Jhc2gud2F2JyxcbiAgdHVyYm86ICdhc3NldHMvYXVkaW8vc2Z4X3R1cmJvLndhdicsXG4gIHdlYXRoZXI6ICdhc3NldHMvYXVkaW8vc2Z4X3dlYXRoZXIud2F2JyxcbiAgbG93X2Z1ZWw6ICdhc3NldHMvYXVkaW8vc2Z4X2xvd19mdWVsLndhdicsXG4gIGdvYWw6ICdhc3NldHMvYXVkaW8vc2Z4X2dvYWwud2F2JyxcbiAgZ2FtZW92ZXI6ICdhc3NldHMvYXVkaW8vc2Z4X2dhbWVvdmVyLndhdicsXG59O1xuXG5leHBvcnQgY2xhc3MgUmV0cm9BdWRpbyB7XG4gIHByaXZhdGUgY3R4OiBBdWRpb0NvbnRleHQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBtYXN0ZXJHYWluOiBHYWluTm9kZSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGJnbUdhaW46IEdhaW5Ob2RlIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgc2Z4R2FpbjogR2Fpbk5vZGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBlbmdpbmVHYWluOiBHYWluTm9kZSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGVuZ2luZU9zYzogT3NjaWxsYXRvck5vZGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBlbmdpbmVTdWJPc2M6IE9zY2lsbGF0b3JOb2RlIHwgbnVsbCA9IG51bGw7XG5cbiAgcHJpdmF0ZSBiZ21CdWZmZXI6IEF1ZGlvQnVmZmVyIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYmdtU291cmNlOiBBdWRpb0J1ZmZlclNvdXJjZU5vZGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBzZnhCdWZmZXJzID0gbmV3IE1hcDxTZnhOYW1lLCBBdWRpb0J1ZmZlcj4oKTtcblxuICBwcml2YXRlIHVubG9ja2VkID0gZmFsc2U7XG4gIHByaXZhdGUgbG9hZGluZ1N0YXJ0ZWQgPSBmYWxzZTtcbiAgcHJpdmF0ZSBtdXRlZCA9IGZhbHNlO1xuICBwcml2YXRlIGJnbVdhbnRlZCA9IGZhbHNlO1xuXG4gIHB1YmxpYyBpc011dGVkKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLm11dGVkO1xuICB9XG5cbiAgcHVibGljIHVubG9jaygpOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMuY3R4KSB7XG4gICAgICBjb25zdCBBdWRpb0N0eCA9IHdpbmRvdy5BdWRpb0NvbnRleHQgfHwgKHdpbmRvdyBhcyB1bmtub3duIGFzIHsgd2Via2l0QXVkaW9Db250ZXh0OiB0eXBlb2YgQXVkaW9Db250ZXh0IH0pLndlYmtpdEF1ZGlvQ29udGV4dDtcbiAgICAgIGlmICghQXVkaW9DdHgpIHJldHVybjtcbiAgICAgIHRoaXMuY3R4ID0gbmV3IEF1ZGlvQ3R4KCk7XG5cbiAgICAgIHRoaXMubWFzdGVyR2FpbiA9IHRoaXMuY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICAgIHRoaXMubWFzdGVyR2Fpbi5nYWluLnZhbHVlID0gdGhpcy5tdXRlZCA/IDAgOiAwLjg1O1xuICAgICAgdGhpcy5tYXN0ZXJHYWluLmNvbm5lY3QodGhpcy5jdHguZGVzdGluYXRpb24pO1xuXG4gICAgICB0aGlzLmJnbUdhaW4gPSB0aGlzLmN0eC5jcmVhdGVHYWluKCk7XG4gICAgICB0aGlzLmJnbUdhaW4uZ2Fpbi52YWx1ZSA9IDAuMzY7XG4gICAgICB0aGlzLmJnbUdhaW4uY29ubmVjdCh0aGlzLm1hc3RlckdhaW4pO1xuXG4gICAgICB0aGlzLnNmeEdhaW4gPSB0aGlzLmN0eC5jcmVhdGVHYWluKCk7XG4gICAgICB0aGlzLnNmeEdhaW4uZ2Fpbi52YWx1ZSA9IDAuNzI7XG4gICAgICB0aGlzLnNmeEdhaW4uY29ubmVjdCh0aGlzLm1hc3RlckdhaW4pO1xuXG4gICAgICB0aGlzLnNldHVwRW5naW5lU3ludGgoKTtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5jdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICB0aGlzLmN0eC5yZXN1bWUoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuICAgIHRoaXMudW5sb2NrZWQgPSB0cnVlO1xuXG4gICAgaWYgKCF0aGlzLmxvYWRpbmdTdGFydGVkKSB7XG4gICAgICB0aGlzLmxvYWRpbmdTdGFydGVkID0gdHJ1ZTtcbiAgICAgIHZvaWQgdGhpcy5wcmVsb2FkQWxsKCk7XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuYmdtV2FudGVkICYmICF0aGlzLmJnbVNvdXJjZSAmJiB0aGlzLmJnbUJ1ZmZlcikge1xuICAgICAgdGhpcy5zdGFydEJnbUxvb3AoKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHNldHVwRW5naW5lU3ludGgoKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmN0eCB8fCAhdGhpcy5tYXN0ZXJHYWluKSByZXR1cm47XG4gICAgdGhpcy5lbmdpbmVHYWluID0gdGhpcy5jdHguY3JlYXRlR2FpbigpO1xuICAgIHRoaXMuZW5naW5lR2Fpbi5nYWluLnZhbHVlID0gMC4wO1xuXG4gICAgY29uc3QgZmlsdGVyID0gdGhpcy5jdHguY3JlYXRlQmlxdWFkRmlsdGVyKCk7XG4gICAgZmlsdGVyLnR5cGUgPSAnbG93cGFzcyc7XG4gICAgZmlsdGVyLmZyZXF1ZW5jeS52YWx1ZSA9IDQyMDtcbiAgICBmaWx0ZXIuY29ubmVjdCh0aGlzLmVuZ2luZUdhaW4pO1xuICAgIHRoaXMuZW5naW5lR2Fpbi5jb25uZWN0KHRoaXMubWFzdGVyR2Fpbik7XG5cbiAgICB0aGlzLmVuZ2luZU9zYyA9IHRoaXMuY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICB0aGlzLmVuZ2luZU9zYy50eXBlID0gJ3Nhd3Rvb3RoJztcbiAgICB0aGlzLmVuZ2luZU9zYy5mcmVxdWVuY3kudmFsdWUgPSA1ODtcbiAgICB0aGlzLmVuZ2luZU9zYy5jb25uZWN0KGZpbHRlcik7XG4gICAgdGhpcy5lbmdpbmVPc2Muc3RhcnQoKTtcblxuICAgIHRoaXMuZW5naW5lU3ViT3NjID0gdGhpcy5jdHguY3JlYXRlT3NjaWxsYXRvcigpO1xuICAgIHRoaXMuZW5naW5lU3ViT3NjLnR5cGUgPSAndHJpYW5nbGUnO1xuICAgIHRoaXMuZW5naW5lU3ViT3NjLmZyZXF1ZW5jeS52YWx1ZSA9IDI5O1xuICAgIHRoaXMuZW5naW5lU3ViT3NjLmNvbm5lY3QoZmlsdGVyKTtcbiAgICB0aGlzLmVuZ2luZVN1Yk9zYy5zdGFydCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBhc3luYyBwcmVsb2FkQWxsKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGlmICghdGhpcy5jdHgpIHJldHVybjtcbiAgICBjb25zdCBkZWNvZGUgPSBhc3luYyAodXJsOiBzdHJpbmcpOiBQcm9taXNlPEF1ZGlvQnVmZmVyIHwgbnVsbD4gPT4ge1xuICAgICAgdHJ5IHtcbiAgICAgICAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2godXJsKTtcbiAgICAgICAgaWYgKCFyZXMub2spIHJldHVybiBudWxsO1xuICAgICAgICBjb25zdCBhcnIgPSBhd2FpdCByZXMuYXJyYXlCdWZmZXIoKTtcbiAgICAgICAgcmV0dXJuIGF3YWl0IHRoaXMuY3R4IS5kZWNvZGVBdWRpb0RhdGEoYXJyKTtcbiAgICAgIH0gY2F0Y2gge1xuICAgICAgICByZXR1cm4gbnVsbDtcbiAgICAgIH1cbiAgICB9O1xuXG4gICAgY29uc3QgYmdtUHJvbWlzZSA9IGRlY29kZSgnYXNzZXRzL2F1ZGlvL2JnbV9jaGlwdHVuZS5tcDMnKS50aGVuKChidWYpID0+IHtcbiAgICAgIHRoaXMuYmdtQnVmZmVyID0gYnVmO1xuICAgICAgaWYgKGJ1ZiAmJiB0aGlzLmJnbVdhbnRlZCAmJiAhdGhpcy5iZ21Tb3VyY2UgJiYgdGhpcy51bmxvY2tlZCkge1xuICAgICAgICB0aGlzLnN0YXJ0QmdtTG9vcCgpO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgY29uc3Qgc2Z4UHJvbWlzZXMgPSAoT2JqZWN0LmtleXMoU0ZYX0ZJTEVTKSBhcyBTZnhOYW1lW10pLm1hcChhc3luYyAobmFtZSkgPT4ge1xuICAgICAgY29uc3QgYnVmID0gYXdhaXQgZGVjb2RlKFNGWF9GSUxFU1tuYW1lXSk7XG4gICAgICBpZiAoYnVmKSB0aGlzLnNmeEJ1ZmZlcnMuc2V0KG5hbWUsIGJ1Zik7XG4gICAgfSk7XG5cbiAgICBhd2FpdCBQcm9taXNlLmFsbChbYmdtUHJvbWlzZSwgLi4uc2Z4UHJvbWlzZXNdKTtcbiAgfVxuXG4gIHByaXZhdGUgc3RhcnRCZ21Mb29wKCk6IHZvaWQge1xuICAgIGlmICghdGhpcy5jdHggfHwgIXRoaXMuYmdtQnVmZmVyIHx8ICF0aGlzLmJnbUdhaW4pIHJldHVybjtcbiAgICB0aGlzLnN0b3BCZ21Mb29wKCk7XG4gICAgY29uc3Qgc3JjID0gdGhpcy5jdHguY3JlYXRlQnVmZmVyU291cmNlKCk7XG4gICAgc3JjLmJ1ZmZlciA9IHRoaXMuYmdtQnVmZmVyO1xuICAgIHNyYy5sb29wID0gdHJ1ZTtcbiAgICBzcmMuY29ubmVjdCh0aGlzLmJnbUdhaW4pO1xuICAgIHNyYy5zdGFydCgwKTtcbiAgICB0aGlzLmJnbVNvdXJjZSA9IHNyYztcbiAgfVxuXG4gIHByaXZhdGUgc3RvcEJnbUxvb3AoKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuYmdtU291cmNlKSB7XG4gICAgICB0cnkge1xuICAgICAgICB0aGlzLmJnbVNvdXJjZS5zdG9wKCk7XG4gICAgICAgIHRoaXMuYmdtU291cmNlLmRpc2Nvbm5lY3QoKTtcbiAgICAgIH0gY2F0Y2gge1xuICAgICAgICAvLyBJZ25vcmUgYWxyZWFkeSBzdG9wcGVkXG4gICAgICB9XG4gICAgICB0aGlzLmJnbVNvdXJjZSA9IG51bGw7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHNldEJnbVBsYXlpbmcocGxheWluZzogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMuYmdtV2FudGVkID0gcGxheWluZztcbiAgICBpZiAocGxheWluZykge1xuICAgICAgaWYgKHRoaXMudW5sb2NrZWQgJiYgdGhpcy5iZ21CdWZmZXIgJiYgIXRoaXMuYmdtU291cmNlKSB7XG4gICAgICAgIHRoaXMuc3RhcnRCZ21Mb29wKCk7XG4gICAgICB9XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMuc3RvcEJnbUxvb3AoKTtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgdXBkYXRlRW5naW5lKHNwZWVkUmF0aW86IG51bWJlciwgdHVyYm86IGJvb2xlYW4sIGFjdGl2ZTogYm9vbGVhbik6IHZvaWQge1xuICAgIGlmICghdGhpcy5jdHggfHwgIXRoaXMuZW5naW5lR2FpbiB8fCAhdGhpcy5lbmdpbmVPc2MgfHwgIXRoaXMuZW5naW5lU3ViT3NjKSByZXR1cm47XG4gICAgY29uc3Qgbm93ID0gdGhpcy5jdHguY3VycmVudFRpbWU7XG4gICAgaWYgKCFhY3RpdmUgfHwgdGhpcy5tdXRlZCkge1xuICAgICAgdGhpcy5lbmdpbmVHYWluLmdhaW4uc2V0VGFyZ2V0QXRUaW1lKDAsIG5vdywgMC4wOCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIGNvbnN0IGJhc2VGcmVxID0gNTIgKyBzcGVlZFJhdGlvICogNTggKyAodHVyYm8gPyAyOCA6IDApO1xuICAgIHRoaXMuZW5naW5lT3NjLmZyZXF1ZW5jeS5zZXRUYXJnZXRBdFRpbWUoYmFzZUZyZXEsIG5vdywgMC4wNik7XG4gICAgdGhpcy5lbmdpbmVTdWJPc2MuZnJlcXVlbmN5LnNldFRhcmdldEF0VGltZShiYXNlRnJlcSAqIDAuNSwgbm93LCAwLjA2KTtcbiAgICBjb25zdCB2b2wgPSB0dXJibyA/IDAuMDg1IDogMC4wNTI7XG4gICAgdGhpcy5lbmdpbmVHYWluLmdhaW4uc2V0VGFyZ2V0QXRUaW1lKHZvbCwgbm93LCAwLjA4KTtcbiAgfVxuXG4gIHB1YmxpYyBwbGF5U2Z4KG5hbWU6IFNmeE5hbWUsIHZvbHVtZSA9IDEuMCk6IHZvaWQge1xuICAgIGlmICh0aGlzLm11dGVkIHx8ICF0aGlzLnVubG9ja2VkIHx8ICF0aGlzLmN0eCB8fCAhdGhpcy5zZnhHYWluKSByZXR1cm47XG4gICAgY29uc3QgYnVmID0gdGhpcy5zZnhCdWZmZXJzLmdldChuYW1lKTtcbiAgICBpZiAoIWJ1ZikgcmV0dXJuO1xuICAgIGNvbnN0IHNyYyA9IHRoaXMuY3R4LmNyZWF0ZUJ1ZmZlclNvdXJjZSgpO1xuICAgIHNyYy5idWZmZXIgPSBidWY7XG4gICAgY29uc3QgZyA9IHRoaXMuY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICBnLmdhaW4udmFsdWUgPSB2b2x1bWU7XG4gICAgc3JjLmNvbm5lY3QoZyk7XG4gICAgZy5jb25uZWN0KHRoaXMuc2Z4R2Fpbik7XG4gICAgc3JjLnN0YXJ0KDApO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZU11dGUoKTogYm9vbGVhbiB7XG4gICAgdGhpcy5tdXRlZCA9ICF0aGlzLm11dGVkO1xuICAgIGlmICh0aGlzLm1hc3RlckdhaW4gJiYgdGhpcy5jdHgpIHtcbiAgICAgIHRoaXMubWFzdGVyR2Fpbi5nYWluLnNldFRhcmdldEF0VGltZSh0aGlzLm11dGVkID8gMCA6IDAuODUsIHRoaXMuY3R4LmN1cnJlbnRUaW1lLCAwLjAzKTtcbiAgICB9XG4gICAgcmV0dXJuIHRoaXMubXV0ZWQ7XG4gIH1cbn1cbiIsICJpbXBvcnQgKiBhcyBUSFJFRSBmcm9tICd0aHJlZSc7XG5pbXBvcnQgeyBCRUxUX1dJRFRIIH0gZnJvbSAnLi90cmFjayc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgQ2FiaW5ldFJpZyB7XG4gIGdyb3VwOiBUSFJFRS5Hcm91cDtcbiAgc3RlZXJpbmdQaXZvdDogVEhSRUUuR3JvdXA7XG4gIHR1cmJvTGFtcE1hdDogVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWw7XG4gIGZ1ZWxMYW1wTWF0OiBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbDtcbiAgd2VhdGhlckxhbXBNYXQ6IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsO1xuICBzZXRTdGVlcmluZyhhbmdsZVJhZDogbnVtYmVyKTogdm9pZDtcbiAgc2V0VHVyYm9MYW1wKGFjdGl2ZTogYm9vbGVhbik6IHZvaWQ7XG4gIHNldEZ1ZWxXYXJuaW5nKGxvdzogYm9vbGVhbiwgdGltZVNlYzogbnVtYmVyKTogdm9pZDtcbiAgc2V0V2VhdGhlckxhbXAoY29sb3JIZXg6IG51bWJlcik6IHZvaWQ7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBidWlsZENhYmluZXQoXG4gIGVuYW1lbFRleDogVEhSRUUuVGV4dHVyZSxcbiAgc3RlZXJpbmdXaGVlbFNjZW5lOiBUSFJFRS5PYmplY3QzRFxuKTogQ2FiaW5ldFJpZyB7XG4gIGNvbnN0IGdyb3VwID0gbmV3IFRIUkVFLkdyb3VwKCk7XG4gIGdyb3VwLm5hbWUgPSAnUmV0cm9DYWJpbmV0JztcblxuICBlbmFtZWxUZXgud3JhcFMgPSBUSFJFRS5SZXBlYXRXcmFwcGluZztcbiAgZW5hbWVsVGV4LndyYXBUID0gVEhSRUUuUmVwZWF0V3JhcHBpbmc7XG4gIGVuYW1lbFRleC5yZXBlYXQuc2V0KDIsIDIpO1xuXG4gIC8vIFdhcm0gMTk1OCBicmlnaHQgdGFuZ2VyaW5lLW9yYW5nZSBlbmFtZWxlZCBzdGVlbFxuICBjb25zdCBvcmFuZ2VFbmFtZWxNYXQgPSBuZXcgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwoe1xuICAgIGNvbG9yOiAweGZmOGMyYixcbiAgICByb3VnaG5lc3M6IDAuMjQsXG4gICAgbWV0YWxuZXNzOiAwLjE4LFxuICAgIGJ1bXBNYXA6IGVuYW1lbFRleCxcbiAgICBidW1wU2NhbGU6IDAuMDMsXG4gIH0pO1xuXG4gIC8vIFdhcm0gY3VzdGFyZCB5ZWxsb3cgY2FiaW5ldCB0cmltICYgZGFzaGJvYXJkIHBsYXRlXG4gIGNvbnN0IHllbGxvd0VuYW1lbE1hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7XG4gICAgY29sb3I6IDB4ZmZkNzU0LFxuICAgIHJvdWdobmVzczogMC4yMixcbiAgICBtZXRhbG5lc3M6IDAuMTIsXG4gICAgYnVtcE1hcDogZW5hbWVsVGV4LFxuICAgIGJ1bXBTY2FsZTogMC4wMixcbiAgfSk7XG5cbiAgLy8gUG9saXNoZWQgY2hyb21lIHJhaWxzICYgYmV6ZWxzXG4gIGNvbnN0IGNocm9tZU1hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7XG4gICAgY29sb3I6IDB4ZThlZGYyLFxuICAgIHJvdWdobmVzczogMC4xMixcbiAgICBtZXRhbG5lc3M6IDAuOTIsXG4gIH0pO1xuXG4gIC8vIERhcmsgaW50ZXJpb3IgZGlvcmFtYSBjYXNpbmdcbiAgY29uc3QgZGFya0Nhc2luZ01hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7XG4gICAgY29sb3I6IDB4MjYxNTBiLFxuICAgIHJvdWdobmVzczogMC43MixcbiAgICBtZXRhbG5lc3M6IDAuMTUsXG4gIH0pO1xuXG4gIC8vIExvd2VyIHBoeXNpY2FsIGNhYmluZXQgZGFzaGJvYXJkIGNvbnNvbGUgKGZvcmVncm91bmQgaGFuZGxlIHBhbmVsIG9ubHkpXG4gIGNvbnN0IGRhc2hEZWNrID0gbmV3IFRIUkVFLk1lc2gobmV3IFRIUkVFLkJveEdlb21ldHJ5KDI2LjAsIDIuMiwgNy42KSwgb3JhbmdlRW5hbWVsTWF0KTtcbiAgZGFzaERlY2sucG9zaXRpb24uc2V0KDAsIDEuNjUsIDEwLjEpO1xuICBkYXNoRGVjay5yb3RhdGlvbi54ID0gMC4yMjtcbiAgZGFzaERlY2sucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gIGdyb3VwLmFkZChkYXNoRGVjayk7XG5cbiAgLy8gWWVsbG93IGdsb3NzeSBpbnNldCBmYWNlcGxhdGUgb24gdGhlIGRhc2hib2FyZFxuICBjb25zdCBkYXNoUGxhdGUgPSBuZXcgVEhSRUUuTWVzaChuZXcgVEhSRUUuQm94R2VvbWV0cnkoMjQuMCwgMC4yNCwgNS40KSwgeWVsbG93RW5hbWVsTWF0KTtcbiAgZGFzaFBsYXRlLnBvc2l0aW9uLnNldCgwLCAyLjg0LCA5Ljc1KTtcbiAgZGFzaFBsYXRlLnJvdGF0aW9uLnggPSAwLjIyO1xuICBncm91cC5hZGQoZGFzaFBsYXRlKTtcblxuICAvLyBDaHJvbWUgbGlwIHNlcGFyYXRpbmcgdGhlIHJvYWQgdmlldyBmcm9tIHRoZSBkYXNoYm9hcmQgZGVja1xuICBjb25zdCBkYXNoQ2hyb21lTGlwID0gbmV3IFRIUkVFLk1lc2gobmV3IFRIUkVFLkJveEdlb21ldHJ5KDI2LjAsIDAuMjgsIDAuNDIpLCBjaHJvbWVNYXQpO1xuICBkYXNoQ2hyb21lTGlwLnBvc2l0aW9uLnNldCgwLCAyLjI1LCA2LjU1KTtcbiAgZ3JvdXAuYWRkKGRhc2hDaHJvbWVMaXApO1xuXG4gIC8vIERhcmsgaW5uZXIgZnJvbnQgaG91c2luZyAmIG1lY2hhbmljYWwgcm9kIHNsb3QgYmVuZWF0aCB0aGUgZGFzaGJvYXJkIGxpcFxuICBjb25zdCBmcm9udEhvdXNpbmcgPSBuZXcgVEhSRUUuTWVzaChuZXcgVEhSRUUuQm94R2VvbWV0cnkoMjYuMCwgMi4xLCAwLjU1KSwgZGFya0Nhc2luZ01hdCk7XG4gIGZyb250SG91c2luZy5wb3NpdGlvbi5zZXQoMCwgMS4wNSwgNi41Mik7XG4gIGdyb3VwLmFkZChmcm9udEhvdXNpbmcpO1xuXG4gIGNvbnN0IHJvZFNsb3RGcmFtZSA9IG5ldyBUSFJFRS5NZXNoKG5ldyBUSFJFRS5Cb3hHZW9tZXRyeShCRUxUX1dJRFRIICsgMC4yLCAwLjM0LCAwLjI0KSwgY2hyb21lTWF0KTtcbiAgcm9kU2xvdEZyYW1lLnBvc2l0aW9uLnNldCgwLCAwLjQ2LCA2LjI0KTtcbiAgZ3JvdXAuYWRkKHJvZFNsb3RGcmFtZSk7XG5cbiAgY29uc3Qgcm9kU2xvdFJlY2VzcyA9IG5ldyBUSFJFRS5NZXNoKG5ldyBUSFJFRS5Cb3hHZW9tZXRyeShCRUxUX1dJRFRIIC0gMC4yLCAwLjIwLCAwLjI4KSwgZGFya0Nhc2luZ01hdCk7XG4gIHJvZFNsb3RSZWNlc3MucG9zaXRpb24uc2V0KDAsIDAuNDYsIDYuMjEpO1xuICBncm91cC5hZGQocm9kU2xvdFJlY2Vzcyk7XG5cbiAgLy8gRGFyayByZWNlc3NlZCBzcGVha2VyIHZlbnRzIG9uIGxlZnQgYW5kIHJpZ2h0IG9mIGRhc2hib2FyZCAoc2l0dGluZyBjbGVhbmx5IGF0b3AgZGFzaFBsYXRlKVxuICBmb3IgKGNvbnN0IHN4IG9mIFstNi4wLCA2LjBdKSB7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCA0OyBpKyspIHtcbiAgICAgIGNvbnN0IHNsb3QgPSBuZXcgVEhSRUUuTWVzaChuZXcgVEhSRUUuQm94R2VvbWV0cnkoMS45LCAwLjA4LCAwLjE2KSwgZGFya0Nhc2luZ01hdCk7XG4gICAgICBzbG90LnBvc2l0aW9uLnNldChzeCwgMi43OCArIGkgKiAwLjExLCA4LjIgKyBpICogMC40OCk7XG4gICAgICBzbG90LnJvdGF0aW9uLnggPSAwLjIyO1xuICAgICAgZ3JvdXAuYWRkKHNsb3QpO1xuICAgIH1cbiAgfVxuXG4gIC8vIFBoeXNpY2FsIGluZGljYXRvciBsYW1wcyBtb3VudGVkIG9uIHRoZSAzRCBkYXNoYm9hcmRcbiAgY29uc3QgdHVyYm9MYW1wTWF0ID0gbmV3IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsKHtcbiAgICBjb2xvcjogMHhmZjZhMWEsXG4gICAgZW1pc3NpdmU6IDB4ZmY1YTAwLFxuICAgIGVtaXNzaXZlSW50ZW5zaXR5OiAwLjI1LFxuICAgIHJvdWdobmVzczogMC4yLFxuICB9KTtcbiAgY29uc3QgZnVlbExhbXBNYXQgPSBuZXcgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwoe1xuICAgIGNvbG9yOiAweGZmMmIxYSxcbiAgICBlbWlzc2l2ZTogMHhmZjFlMDAsXG4gICAgZW1pc3NpdmVJbnRlbnNpdHk6IDAuMTUsXG4gICAgcm91Z2huZXNzOiAwLjIsXG4gIH0pO1xuICBjb25zdCB3ZWF0aGVyTGFtcE1hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7XG4gICAgY29sb3I6IDB4ZmZkMDQ0LFxuICAgIGVtaXNzaXZlOiAweGZmYzAyMixcbiAgICBlbWlzc2l2ZUludGVuc2l0eTogMS40LFxuICAgIHJvdWdobmVzczogMC4yLFxuICB9KTtcblxuICBjb25zdCBtYWtlTGFtcCA9ICh4OiBudW1iZXIsIHo6IG51bWJlciwgbWF0OiBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCkgPT4ge1xuICAgIGNvbnN0IGJlemVsID0gbmV3IFRIUkVFLk1lc2gobmV3IFRIUkVFLkN5bGluZGVyR2VvbWV0cnkoMC4zMiwgMC4zNiwgMC4yMCwgMTYpLCBjaHJvbWVNYXQpO1xuICAgIGJlemVsLnBvc2l0aW9uLnNldCh4LCAyLjk1LCB6KTtcbiAgICBiZXplbC5yb3RhdGlvbi54ID0gMC4yMjtcbiAgICBncm91cC5hZGQoYmV6ZWwpO1xuXG4gICAgY29uc3QgYnVsYiA9IG5ldyBUSFJFRS5NZXNoKG5ldyBUSFJFRS5TcGhlcmVHZW9tZXRyeSgwLjI0LCAxNCwgMTApLCBtYXQpO1xuICAgIGJ1bGIucG9zaXRpb24uc2V0KHgsIDMuMDYsIHogLSAwLjAyKTtcbiAgICBncm91cC5hZGQoYnVsYik7XG4gIH07XG5cbiAgbWFrZUxhbXAoLTMuNCwgOC4yNSwgd2VhdGhlckxhbXBNYXQpO1xuICBtYWtlTGFtcCgzLjQsIDguMjUsIHR1cmJvTGFtcE1hdCk7XG4gIG1ha2VMYW1wKDQuNSwgOC40NSwgZnVlbExhbXBNYXQpO1xuXG4gIC8vIE1lY2hhbmljYWwgc3RlZXJpbmcgY29sdW1uICYgcm90YXRpbmcgM0Qgc3RlZXJpbmcgd2hlZWwgY2xlYXJseSB2aXNpYmxlIG9uIHRoZSBkYXNoYm9hcmQhXG4gIGNvbnN0IGNvbHVtbiA9IG5ldyBUSFJFRS5NZXNoKG5ldyBUSFJFRS5DeWxpbmRlckdlb21ldHJ5KDAuMjIsIDAuMjYsIDEuNCwgMTYpLCBjaHJvbWVNYXQpO1xuICBjb2x1bW4ucG9zaXRpb24uc2V0KDAsIDIuOTUsIDguNjUpO1xuICBjb2x1bW4ucm90YXRpb24ueCA9IDAuNjU7XG4gIGdyb3VwLmFkZChjb2x1bW4pO1xuXG4gIGNvbnN0IHN0ZWVyaW5nUGl2b3QgPSBuZXcgVEhSRUUuR3JvdXAoKTtcbiAgc3RlZXJpbmdQaXZvdC5wb3NpdGlvbi5zZXQoMCwgMy4zNSwgOS4xNSk7XG4gIHN0ZWVyaW5nUGl2b3Qucm90YXRpb24ueCA9IDAuNjU7XG4gIGdyb3VwLmFkZChzdGVlcmluZ1Bpdm90KTtcblxuICBjb25zdCB3aGVlbCA9IHN0ZWVyaW5nV2hlZWxTY2VuZS5jbG9uZSgpO1xuICB3aGVlbC5zY2FsZS5zZXRTY2FsYXIoMS4yNik7XG4gIHdoZWVsLnRyYXZlcnNlKChjKSA9PiB7XG4gICAgaWYgKChjIGFzIFRIUkVFLk1lc2gpLmlzTWVzaCkge1xuICAgICAgYy5jYXN0U2hhZG93ID0gdHJ1ZTtcbiAgICAgIGMucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gICAgfVxuICB9KTtcbiAgc3RlZXJpbmdQaXZvdC5hZGQod2hlZWwpO1xuXG4gIC8vIFN1YnRsZSBjaHJvbWUgcml2ZXRzIGFsb25nIHRoZSBkYXNoYm9hcmQgYmV6ZWxcbiAgY29uc3Qgcml2ZXRHZW8gPSBuZXcgVEhSRUUuU3BoZXJlR2VvbWV0cnkoMC4wOSwgOCwgNik7XG4gIGZvciAoY29uc3Qgcnggb2YgWy03LjYsIC01LjAsIDUuMCwgNy42XSkge1xuICAgIGNvbnN0IHJpdmV0ID0gbmV3IFRIUkVFLk1lc2gocml2ZXRHZW8sIGNocm9tZU1hdCk7XG4gICAgcml2ZXQucG9zaXRpb24uc2V0KHJ4LCAyLjQwLCA2LjYyKTtcbiAgICBncm91cC5hZGQocml2ZXQpO1xuICB9XG5cbiAgcmV0dXJuIHtcbiAgICBncm91cCxcbiAgICBzdGVlcmluZ1Bpdm90LFxuICAgIHR1cmJvTGFtcE1hdCxcbiAgICBmdWVsTGFtcE1hdCxcbiAgICB3ZWF0aGVyTGFtcE1hdCxcbiAgICBzZXRTdGVlcmluZyhhbmdsZVJhZDogbnVtYmVyKSB7XG4gICAgICAvLyBzdGVlcmluZ193aGVlbC5nbGIgbGllcyBpbiBsb2NhbCBYWiwgc28gcm90YXRpbmcgd2hlZWwgYXJvdW5kIGxvY2FsIFkgc3BpbnMgdGhlIHdoZWVsIVxuICAgICAgd2hlZWwucm90YXRpb24ueSA9IC1hbmdsZVJhZDtcbiAgICB9LFxuICAgIHNldFR1cmJvTGFtcChhY3RpdmU6IGJvb2xlYW4pIHtcbiAgICAgIHR1cmJvTGFtcE1hdC5lbWlzc2l2ZUludGVuc2l0eSA9IGFjdGl2ZSA/IDMuMiA6IDAuMjU7XG4gICAgfSxcbiAgICBzZXRGdWVsV2FybmluZyhsb3c6IGJvb2xlYW4sIHRpbWVTZWM6IG51bWJlcikge1xuICAgICAgaWYgKCFsb3cpIHtcbiAgICAgICAgZnVlbExhbXBNYXQuZW1pc3NpdmVJbnRlbnNpdHkgPSAwLjE1O1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgZnVlbExhbXBNYXQuZW1pc3NpdmVJbnRlbnNpdHkgPSBNYXRoLnNpbih0aW1lU2VjICogMTQpID4gMCA/IDMuNSA6IDAuMztcbiAgICAgIH1cbiAgICB9LFxuICAgIHNldFdlYXRoZXJMYW1wKGNvbG9ySGV4OiBudW1iZXIpIHtcbiAgICAgIHdlYXRoZXJMYW1wTWF0LmNvbG9yLnNldEhleChjb2xvckhleCk7XG4gICAgICB3ZWF0aGVyTGFtcE1hdC5lbWlzc2l2ZS5zZXRIZXgoY29sb3JIZXgpO1xuICAgICAgd2VhdGhlckxhbXBNYXQuZW1pc3NpdmVJbnRlbnNpdHkgPSAxLjY7XG4gICAgfSxcbiAgfTtcbn1cbiIsICJpbXBvcnQgKiBhcyBUSFJFRSBmcm9tICd0aHJlZSc7XG5cbmV4cG9ydCBjb25zdCBDT1VSU0VfV0lEVEhfU0NBTEUgPSAxLjI7XG5leHBvcnQgY29uc3QgQkVMVF9XSURUSCA9IDcuNCAqIENPVVJTRV9XSURUSF9TQ0FMRTtcbmV4cG9ydCBjb25zdCBCRUxUX1BMQU5FX0xFTiA9IDg0O1xuZXhwb3J0IGNvbnN0IEJFTFRfQ0VOVEVSX1ogPSAtMzA7XG5leHBvcnQgY29uc3QgQkVMVF9MT09QX0xFTkdUSCA9IDEyMDtcbmV4cG9ydCBjb25zdCBMQU5FX0hBTEZfV0lEVEggPSAwLjkyICogQ09VUlNFX1dJRFRIX1NDQUxFO1xuZXhwb3J0IGNvbnN0IE9GRl9MQU5FX0dSQUNFID0gMC4wOCAqIENPVVJTRV9XSURUSF9TQ0FMRTtcblxuZXhwb3J0IGludGVyZmFjZSBUcmFja1NhbXBsZSB7XG4gIGNlbnRlclg6IG51bWJlcjtcbiAgc2VwOiBudW1iZXI7XG4gIGxlZnRDZW50ZXI6IG51bWJlcjtcbiAgcmlnaHRDZW50ZXI6IG51bWJlcjtcbiAgaXNJbnRlcnNlY3Rpb246IGJvb2xlYW47XG59XG5cbmV4cG9ydCBmdW5jdGlvbiB3cmFwVHJhY2tTKHM6IG51bWJlcik6IG51bWJlciB7XG4gIGNvbnN0IG0gPSBzICUgQkVMVF9MT09QX0xFTkdUSDtcbiAgcmV0dXJuIG0gPCAwID8gbSArIEJFTFRfTE9PUF9MRU5HVEggOiBtO1xufVxuXG4vKipcbiAqIERldGVybWluaXN0aWMgcGVyaW9kaWMgMi1sYW5lIHdpbmRpbmcgY291cnNlIHdpdGggc21vb3RoIG1lcmdlL2Nyb3NzIGludGVyc2VjdGlvbnMuXG4gKiBBdCBzID0gMCwgY2VudGVyWCA9IDAgYW5kIHNlcCA9IDAgc28gdGhlIHBsYXllciBzdGFydHMgc2FmZWx5IG9uIHRoZSBtZXJnZWQgYmVsdC5cbiAqL1xuZXhwb3J0IGZ1bmN0aW9uIHNhbXBsZVRyYWNrKHM6IG51bWJlcik6IFRyYWNrU2FtcGxlIHtcbiAgY29uc3Qgd3JhcHBlZCA9IHdyYXBUcmFja1Mocyk7XG4gIGNvbnN0IHQgPSAod3JhcHBlZCAvIEJFTFRfTE9PUF9MRU5HVEgpICogTWF0aC5QSSAqIDI7XG5cbiAgLy8gR2VudGxlIG9yZ2FuaWMgUy1jdXJ2ZXMgYWNyb3NzIHRoZSBiZWx0XG4gIGNvbnN0IGNlbnRlclggPSAoMC42NiAqIE1hdGguc2luKHQgKiAyKSArIDAuMzAgKiBNYXRoLnNpbih0ICogMykpICogQ09VUlNFX1dJRFRIX1NDQUxFO1xuXG4gIC8vIFR3byBkaXN0aW5jdCBsYW5lcyB0aGF0IGNvbnZlcmdlL2ludGVyc2VjdCA0IHRpbWVzIHBlciAxMjBtIGxvb3AgKGV2ZXJ5IDMwbSlcbiAgY29uc3Qgc3BsaXRXYXZlID0gTWF0aC5hYnMoTWF0aC5zaW4odCAqIDIpKTtcbiAgY29uc3Qgc2VwID0gMS40OCAqIENPVVJTRV9XSURUSF9TQ0FMRSAqIE1hdGgucG93KHNwbGl0V2F2ZSwgMC42OCk7XG5cbiAgcmV0dXJuIHtcbiAgICBjZW50ZXJYLFxuICAgIHNlcCxcbiAgICBsZWZ0Q2VudGVyOiBjZW50ZXJYIC0gc2VwLFxuICAgIHJpZ2h0Q2VudGVyOiBjZW50ZXJYICsgc2VwLFxuICAgIGlzSW50ZXJzZWN0aW9uOiBzZXAgPCBMQU5FX0hBTEZfV0lEVEggKiAwLjg1LFxuICB9O1xufVxuXG4vKipcbiAqIFJldHVybnMgd2hldGhlciBhIGNhciBhdCBsYXRlcmFsIHBvc2l0aW9uIGB4YCAod29ybGQgWCkgaXMgd2l0aGluIGVpdGhlciB2YWxpZCBsYW5lXG4gKiBhdCB0cmFjayBkaXN0YW5jZSBgc2AuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBldmFsdWF0ZUxhbmVTdGF0dXMoXG4gIHM6IG51bWJlcixcbiAgeDogbnVtYmVyXG4pOiB7IG9uTGFuZTogYm9vbGVhbjsgbmVhcmVzdExhbmU6IDAgfCAxOyBkaXN0T3V0c2lkZTogbnVtYmVyOyBpc0ludGVyc2VjdGlvbjogYm9vbGVhbiB9IHtcbiAgY29uc3Qgc2FtcGxlID0gc2FtcGxlVHJhY2socyk7XG4gIGNvbnN0IGRMZWZ0ID0gTWF0aC5hYnMoeCAtIHNhbXBsZS5sZWZ0Q2VudGVyKTtcbiAgY29uc3QgZFJpZ2h0ID0gTWF0aC5hYnMoeCAtIHNhbXBsZS5yaWdodENlbnRlcik7XG4gIGNvbnN0IG5lYXJlc3RMYW5lOiAwIHwgMSA9IGRMZWZ0IDw9IGRSaWdodCA/IDAgOiAxO1xuICBjb25zdCBtaW5EaXN0ID0gTWF0aC5taW4oZExlZnQsIGRSaWdodCk7XG4gIGNvbnN0IGFsbG93ZWRIYWxmID0gTEFORV9IQUxGX1dJRFRIICsgT0ZGX0xBTkVfR1JBQ0U7XG4gIGNvbnN0IGRpc3RPdXRzaWRlID0gTWF0aC5tYXgoMCwgbWluRGlzdCAtIGFsbG93ZWRIYWxmKTtcbiAgcmV0dXJuIHtcbiAgICBvbkxhbmU6IGRpc3RPdXRzaWRlIDw9IDAsXG4gICAgbmVhcmVzdExhbmUsXG4gICAgZGlzdE91dHNpZGUsXG4gICAgaXNJbnRlcnNlY3Rpb246IHNhbXBsZS5pc0ludGVyc2VjdGlvbixcbiAgfTtcbn1cblxuLyoqXG4gKiBQcm9jZWR1cmFsbHkgcmVuZGVycyBhIGhpZ2gtcmVzb2x1dGlvbiwgc2VhbWxlc3NseSB0aWxlYWJsZSBlbGVjdHJvLW1lY2hhbmljYWwgYmVsdFxuICogdGV4dHVyZSBtYXRjaGluZyBgc2FtcGxlVHJhY2socylgIHRvIHRoZSBleGFjdCBwaXhlbCwgc3R5bGVkIGFmdGVyIHRoZSAxOTU4IG1pbmlhdHVyZVxuICogZHJpdmluZyBjYWJpbmV0IChkYXJrIGNoYXJjb2FsLW9saXZlIGNsb3RoIGJlbHQgd2l0aCB0d28gYWdlZCBjcmVhbSB3aW5kaW5nIGxhbmVzLFxuICogY3Jvc3NvdmVyIGp1bmN0aW9ucywgdGlyZSB3ZWFyLCBhbmQgbWV0YWxsaWMgY29udGFjdCBzdHJpcHMpLlxuICovXG5leHBvcnQgZnVuY3Rpb24gY3JlYXRlQmVsdFRleHR1cmVzKCk6IHtcbiAgY29sb3JNYXA6IFRIUkVFLkNhbnZhc1RleHR1cmU7XG4gIHJvdWdobmVzc01hcDogVEhSRUUuQ2FudmFzVGV4dHVyZTtcbn0ge1xuICBjb25zdCB3aWR0aCA9IDUxMjtcbiAgY29uc3QgaGVpZ2h0ID0gMjA0ODtcblxuICBjb25zdCBjb2xvckNhbnZhcyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpO1xuICBjb2xvckNhbnZhcy53aWR0aCA9IHdpZHRoO1xuICBjb2xvckNhbnZhcy5oZWlnaHQgPSBoZWlnaHQ7XG4gIGNvbnN0IGN0eCA9IGNvbG9yQ2FudmFzLmdldENvbnRleHQoJzJkJykhO1xuXG4gIGNvbnN0IHJvdWdoQ2FudmFzID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnY2FudmFzJyk7XG4gIHJvdWdoQ2FudmFzLndpZHRoID0gd2lkdGg7XG4gIHJvdWdoQ2FudmFzLmhlaWdodCA9IGhlaWdodDtcbiAgY29uc3QgcmN0eCA9IHJvdWdoQ2FudmFzLmdldENvbnRleHQoJzJkJykhO1xuXG4gIC8vIDEuIEJhc2UgZGFyayBydWJiZXIvY2xvdGggZWxlY3Ryby1tZWNoYW5pY2FsIGJlbHRcbiAgY3R4LmZpbGxTdHlsZSA9ICcjMjAyNDFlJztcbiAgY3R4LmZpbGxSZWN0KDAsIDAsIHdpZHRoLCBoZWlnaHQpO1xuXG4gIHJjdHguZmlsbFN0eWxlID0gJyNkOGQ4ZDgnOyAvLyBtYXR0ZSBjbG90aCBiZWx0XG4gIHJjdHguZmlsbFJlY3QoMCwgMCwgd2lkdGgsIGhlaWdodCk7XG5cbiAgLy8gU3VidGxlIHdvdmVuIGNvbnZleW9yIGJlbHQgZ3JhaW4gKHRpbGVhYmxlIHZlcnRpY2FsbHkpXG4gIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNTUsIDI0OCwgMjI1LCAwLjAzMiknO1xuICBmb3IgKGxldCB5ID0gMDsgeSA8IGhlaWdodDsgeSArPSA0KSB7XG4gICAgY3R4LmZpbGxSZWN0KDAsIHksIHdpZHRoLCAxKTtcbiAgfVxuICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMCwgMCwgMCwgMC4xNCknO1xuICBmb3IgKGxldCB4ID0gMDsgeCA8IHdpZHRoOyB4ICs9IDYpIHtcbiAgICBjdHguZmlsbFJlY3QoeCwgMCwgMiwgaGVpZ2h0KTtcbiAgfVxuXG4gIC8vIEhlbHBlcjogbWFwIHdvcmxkIFggaW4gWy1CRUxUX1dJRFRILzIsICtCRUxUX1dJRFRILzJdIHRvIGNhbnZhcyBYXG4gIGNvbnN0IHhUb1B4ID0gKHd4OiBudW1iZXIpID0+ICgod3ggLyBCRUxUX1dJRFRIKSArIDAuNSkgKiB3aWR0aDtcbiAgY29uc3Qgd1RvUHggPSAodzogbnVtYmVyKSA9PiAodyAvIEJFTFRfV0lEVEgpICogd2lkdGg7XG5cbiAgLy8gMi4gRHJhdyB0aGUgdHdvIHdpbmRpbmcgY3JlYW0gbGFuZXMgcm93LWJ5LXJvdyBzbyBjYW52YXMgWSBtYXBzIDE6MSB3aXRoIHNhbXBsZVRyYWNrKHMpXG4gIC8vIFJlbWVtYmVyOiBDYW52YXNUZXh0dXJlIGhhcyBmbGlwWSA9IHRydWUsIHNvIHZfdGV4ID0gMCBpcyBib3R0b20gKHkgPSBoZWlnaHQgLSAxKVxuICAvLyBhbmQgdl90ZXggPSAxIGlzIHRvcCAoeSA9IDApLiBUaHVzIHMgPSAoKGhlaWdodCAtIDEgLSBweSkgLyBoZWlnaHQpICogQkVMVF9MT09QX0xFTkdUSC5cbiAgY29uc3QgbGFuZUhhbGZQeCA9IHdUb1B4KExBTkVfSEFMRl9XSURUSCk7XG4gIGNvbnN0IGJvcmRlclBhZFB4ID0gd1RvUHgoMC4wOCAqIENPVVJTRV9XSURUSF9TQ0FMRSk7XG5cbiAgLy8gUGFzcyBBOiBTb2Z0IGRhcmstYnJvd24gcGFpbnRlZCBib3JkZXIgYXJvdW5kIGJvdGggbGFuZXMgZm9yIGNyaXNwIHNpbGhvdWV0dGVcbiAgY3R4LmZpbGxTdHlsZSA9ICcjMTQxNzEyJztcbiAgZm9yIChsZXQgcHkgPSAwOyBweSA8IGhlaWdodDsgcHkrKykge1xuICAgIGNvbnN0IHMgPSAoKGhlaWdodCAtIDEgLSBweSkgLyBoZWlnaHQpICogQkVMVF9MT09QX0xFTkdUSDtcbiAgICBjb25zdCBzYW1wbGUgPSBzYW1wbGVUcmFjayhzKTtcbiAgICBjb25zdCBseCA9IHhUb1B4KHNhbXBsZS5sZWZ0Q2VudGVyKTtcbiAgICBjb25zdCByeCA9IHhUb1B4KHNhbXBsZS5yaWdodENlbnRlcik7XG4gICAgY3R4LmZpbGxSZWN0KGx4IC0gbGFuZUhhbGZQeCAtIGJvcmRlclBhZFB4LCBweSwgKGxhbmVIYWxmUHggKyBib3JkZXJQYWRQeCkgKiAyLCAxLjUpO1xuICAgIGN0eC5maWxsUmVjdChyeCAtIGxhbmVIYWxmUHggLSBib3JkZXJQYWRQeCwgcHksIChsYW5lSGFsZlB4ICsgYm9yZGVyUGFkUHgpICogMiwgMS41KTtcbiAgfVxuXG4gIC8vIFBhc3MgQjogQWdlZCB3YXJtIGNyZWFtL2l2b3J5IHRyYWNrIHN1cmZhY2UgKGxpa2UgdmludGFnZSAxOTU4IGNhbnZhcyBiZWx0ISlcbiAgZm9yIChsZXQgcHkgPSAwOyBweSA8IGhlaWdodDsgcHkrKykge1xuICAgIGNvbnN0IHMgPSAoKGhlaWdodCAtIDEgLSBweSkgLyBoZWlnaHQpICogQkVMVF9MT09QX0xFTkdUSDtcbiAgICBjb25zdCBzYW1wbGUgPSBzYW1wbGVUcmFjayhzKTtcbiAgICBjb25zdCBseCA9IHhUb1B4KHNhbXBsZS5sZWZ0Q2VudGVyKTtcbiAgICBjb25zdCByeCA9IHhUb1B4KHNhbXBsZS5yaWdodENlbnRlcik7XG5cbiAgICAvLyBTdWJ0bGUgcGVyaW9kaWMgY2FudmFzIGNsb3RoIHRvbmUgdmFyaWF0aW9uXG4gICAgY29uc3QgdG9uZVNoaWZ0ID0gTWF0aC5zaW4oKHB5IC8gaGVpZ2h0KSAqIE1hdGguUEkgKiAzMikgKiA0ICsgTWF0aC5jb3MoKHB5IC8gaGVpZ2h0KSAqIE1hdGguUEkgKiAxMCkgKiAzO1xuICAgIGNvbnN0IHIgPSBNYXRoLnJvdW5kKDIyNCArIHRvbmVTaGlmdCk7XG4gICAgY29uc3QgZyA9IE1hdGgucm91bmQoMjE2ICsgdG9uZVNoaWZ0KTtcbiAgICBjb25zdCBiID0gTWF0aC5yb3VuZCgxOTIgKyB0b25lU2hpZnQgKiAwLjgpO1xuICAgIGN0eC5maWxsU3R5bGUgPSBgcmdiKCR7cn0sJHtnfSwke2J9KWA7XG5cbiAgICBjdHguZmlsbFJlY3QobHggLSBsYW5lSGFsZlB4LCBweSwgbGFuZUhhbGZQeCAqIDIsIDEuNSk7XG4gICAgY3R4LmZpbGxSZWN0KHJ4IC0gbGFuZUhhbGZQeCwgcHksIGxhbmVIYWxmUHggKiAyLCAxLjUpO1xuXG4gICAgLy8gUm91Z2huZXNzIG1hcDogc2xpZ2h0bHkgc21vb3RoZXIgcGFpbnRlZCBsYW5lIHRoYW4gZGFyayBiZWx0XG4gICAgcmN0eC5maWxsU3R5bGUgPSAnI2I0YjRiNCc7XG4gICAgcmN0eC5maWxsUmVjdChseCAtIGxhbmVIYWxmUHgsIHB5LCBsYW5lSGFsZlB4ICogMiwgMS41KTtcbiAgICByY3R4LmZpbGxSZWN0KHJ4IC0gbGFuZUhhbGZQeCwgcHksIGxhbmVIYWxmUHggKiAyLCAxLjUpO1xuICB9XG5cbiAgLy8gUGFzcyBDOiBTdWJ0bGUgdmludGFnZSB0aXJlLXdlYXIgc3RyZWFrIGRvd24gdGhlIG1pZGRsZSBvZiBlYWNoIGxhbmUgKyB3YXJtIGVkZ2UgdmlnbmV0dGVcbiAgZm9yIChsZXQgcHkgPSAwOyBweSA8IGhlaWdodDsgcHkgKz0gMikge1xuICAgIGNvbnN0IHMgPSAoKGhlaWdodCAtIDEgLSBweSkgLyBoZWlnaHQpICogQkVMVF9MT09QX0xFTkdUSDtcbiAgICBjb25zdCBzYW1wbGUgPSBzYW1wbGVUcmFjayhzKTtcbiAgICBjb25zdCBjZW50ZXJzID0gc2FtcGxlLmlzSW50ZXJzZWN0aW9uID8gW3NhbXBsZS5jZW50ZXJYXSA6IFtzYW1wbGUubGVmdENlbnRlciwgc2FtcGxlLnJpZ2h0Q2VudGVyXTtcbiAgICBmb3IgKGNvbnN0IGN4IG9mIGNlbnRlcnMpIHtcbiAgICAgIGNvbnN0IHB4ID0geFRvUHgoY3gpO1xuICAgICAgLy8gU29mdCBjZW50ZXIgd2VhciBzbXVkZ2UgKGF1dGhlbnRpYyB0b3ktY2FyIHJ1YmJlciB0cmFpbCEpXG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoNzIsIDY1LCA1MiwgMC4xNCknO1xuICAgICAgY3R4LmZpbGxSZWN0KHB4IC0gbGFuZUhhbGZQeCAqIDAuNDIsIHB5LCBsYW5lSGFsZlB4ICogMC44NCwgMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoNDgsIDQyLCAzNCwgMC4wOCknO1xuICAgICAgY3R4LmZpbGxSZWN0KHB4IC0gbGFuZUhhbGZQeCAqIDAuMTgsIHB5LCBsYW5lSGFsZlB4ICogMC4zNiwgMik7XG4gICAgfVxuICB9XG5cbiAgLy8gUGFzcyBEOiBTdWJ0bGUgaW50ZXJzZWN0aW9uL2Nyb3Nzb3ZlciBjaGV2cm9uIG1hcmtlcnMgd2hlcmUgdGhlIDIgbGFuZXMgbWVldCAoZXZlcnkgMzBtKVxuICBjb25zdCBpbnRlcnNlY3Rpb25Qb3NpdGlvbnMgPSBbMCwgMzAsIDYwLCA5MF07XG4gIGZvciAoY29uc3QgaXNlY1Mgb2YgaW50ZXJzZWN0aW9uUG9zaXRpb25zKSB7XG4gICAgY29uc3QgcHkgPSBoZWlnaHQgLSAxIC0gKGlzZWNTIC8gQkVMVF9MT09QX0xFTkdUSCkgKiBoZWlnaHQ7XG4gICAgY29uc3Qgc2FtcGxlID0gc2FtcGxlVHJhY2soaXNlY1MpO1xuICAgIGNvbnN0IGN4ID0geFRvUHgoc2FtcGxlLmNlbnRlclgpO1xuXG4gICAgLy8gU3VidGxlIHJldHJvIHZlcm1pbGlvbi1vY2hyZSBLeW90byBsYW5lLWNoYW5nZSBkaWFtb25kIGd1aWRlXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHgudHJhbnNsYXRlKGN4LCBweSk7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMTgyLCA3NCwgMzgsIDAuNDIpJztcbiAgICBjdHgubGluZVdpZHRoID0gNDtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4Lm1vdmVUbygwLCAtMjgpO1xuICAgIGN0eC5saW5lVG8oMjQsIDApO1xuICAgIGN0eC5saW5lVG8oMCwgMjgpO1xuICAgIGN0eC5saW5lVG8oLTI0LCAwKTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gU21hbGwgbGF0ZXJhbCB0cmFuc2ZlciBhcnJvd3MgaW5zaWRlIHRoZSBkaWFtb25kXG4gICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDE4MiwgNzQsIDM4LCAwLjQ4KSc7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oLTE2LCAwKTtcbiAgICBjdHgubGluZVRvKC03LCAtNyk7XG4gICAgY3R4LmxpbmVUbygtNywgNyk7XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4Lm1vdmVUbygxNiwgMCk7XG4gICAgY3R4LmxpbmVUbyg3LCAtNyk7XG4gICAgY3R4LmxpbmVUbyg3LCA3KTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgLy8gUGFzcyBFOiBJY29uaWMgMTk1OCBtZXRhbGxpYyBzZW5zb3IgY29udGFjdCBzdHJpcHMgYWNyb3NzIHRoZSBsYW5lcyAobGlrZSByZWZlcmVuY2UgaW1hZ2UhKVxuICBjb25zdCBzdHJpcFN0ZXAgPSA3LjU7IC8vIDE2IHN0cmlwcyBldmVubHkgc3BhY2VkIGFyb3VuZCB0aGUgMTIwbSBiZWx0XG4gIGZvciAobGV0IHMgPSAzLjc1OyBzIDwgQkVMVF9MT09QX0xFTkdUSDsgcyArPSBzdHJpcFN0ZXApIHtcbiAgICBjb25zdCBzYW1wbGUgPSBzYW1wbGVUcmFjayhzKTtcbiAgICBjb25zdCBweSA9IGhlaWdodCAtIDEgLSAocyAvIEJFTFRfTE9PUF9MRU5HVEgpICogaGVpZ2h0O1xuICAgIGNvbnN0IHN0cmlwVyA9IHdUb1B4KDAuNzYgKiBDT1VSU0VfV0lEVEhfU0NBTEUpO1xuICAgIGNvbnN0IHN0cmlwSCA9IDEwO1xuXG4gICAgY29uc3QgbGFuZXNUb01hcmsgPSBzYW1wbGUuaXNJbnRlcnNlY3Rpb25cbiAgICAgID8gW3NhbXBsZS5jZW50ZXJYXVxuICAgICAgOiBbc2FtcGxlLmxlZnRDZW50ZXIsIHNhbXBsZS5yaWdodENlbnRlcl07XG5cbiAgICBmb3IgKGNvbnN0IGxhbmVYIG9mIGxhbmVzVG9NYXJrKSB7XG4gICAgICBjb25zdCBweCA9IHhUb1B4KGxhbmVYKTtcbiAgICAgIC8vIFJlY2Vzc2VkIGRhcmsgb3V0bGluZVxuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjM2EzODMyJztcbiAgICAgIGN0eC5maWxsUmVjdChweCAtIHN0cmlwVyAvIDIgLSAyLCBweSAtIHN0cmlwSCAvIDIgLSAyLCBzdHJpcFcgKyA0LCBzdHJpcEggKyA0KTtcbiAgICAgIC8vIEJydXNoZWQgbWV0YWxsaWMgc2lsdmVyLXRpbiBiYXJcbiAgICAgIGNvbnN0IGdyYWQgPSBjdHguY3JlYXRlTGluZWFyR3JhZGllbnQocHggLSBzdHJpcFcgLyAyLCBweSwgcHggKyBzdHJpcFcgLyAyLCBweSk7XG4gICAgICBncmFkLmFkZENvbG9yU3RvcCgwLCAnIzlmYTZhYicpO1xuICAgICAgZ3JhZC5hZGRDb2xvclN0b3AoMC40NSwgJyNlMmU2ZTknKTtcbiAgICAgIGdyYWQuYWRkQ29sb3JTdG9wKDEsICcjOGM5Mzk4Jyk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gZ3JhZDtcbiAgICAgIGN0eC5maWxsUmVjdChweCAtIHN0cmlwVyAvIDIsIHB5IC0gc3RyaXBIIC8gMiwgc3RyaXBXLCBzdHJpcEgpO1xuXG4gICAgICAvLyBTaGlueSBsb3cgcm91Z2huZXNzIG9uIHRoZSBtZXRhbCBzdHJpcHNcbiAgICAgIHJjdHguZmlsbFN0eWxlID0gJyMzODM4MzgnO1xuICAgICAgcmN0eC5maWxsUmVjdChweCAtIHN0cmlwVyAvIDIsIHB5IC0gc3RyaXBIIC8gMiwgc3RyaXBXLCBzdHJpcEgpO1xuICAgIH1cbiAgfVxuXG4gIC8vIFBhc3MgRjogRmluZSB3b3ZlbiBsaW5lbiBub2lzZSBhY3Jvc3MgZW50aXJlIGJlbHQgc28gaXQgZmVlbHMgdGFjdGlsZSB1cCBjbG9zZVxuICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMzAsIDI2LCAxOCwgMC4wNSknO1xuICBmb3IgKGxldCB5ID0gMDsgeSA8IGhlaWdodDsgeSArPSAzKSB7XG4gICAgY3R4LmZpbGxSZWN0KDAsIHksIHdpZHRoLCAxKTtcbiAgfVxuXG4gIGNvbnN0IGNvbG9yTWFwID0gbmV3IFRIUkVFLkNhbnZhc1RleHR1cmUoY29sb3JDYW52YXMpO1xuICBjb2xvck1hcC5jb2xvclNwYWNlID0gVEhSRUUuU1JHQkNvbG9yU3BhY2U7XG4gIGNvbG9yTWFwLndyYXBTID0gVEhSRUUuQ2xhbXBUb0VkZ2VXcmFwcGluZztcbiAgY29sb3JNYXAud3JhcFQgPSBUSFJFRS5SZXBlYXRXcmFwcGluZztcbiAgY29sb3JNYXAucmVwZWF0LnNldCgxLCBCRUxUX1BMQU5FX0xFTiAvIEJFTFRfTE9PUF9MRU5HVEgpO1xuICBjb2xvck1hcC5hbmlzb3Ryb3B5ID0gODtcbiAgY29sb3JNYXAubmVlZHNVcGRhdGUgPSB0cnVlO1xuXG4gIGNvbnN0IHJvdWdobmVzc01hcCA9IG5ldyBUSFJFRS5DYW52YXNUZXh0dXJlKHJvdWdoQ2FudmFzKTtcbiAgcm91Z2huZXNzTWFwLndyYXBTID0gVEhSRUUuQ2xhbXBUb0VkZ2VXcmFwcGluZztcbiAgcm91Z2huZXNzTWFwLndyYXBUID0gVEhSRUUuUmVwZWF0V3JhcHBpbmc7XG4gIHJvdWdobmVzc01hcC5yZXBlYXQuc2V0KDEsIEJFTFRfUExBTkVfTEVOIC8gQkVMVF9MT09QX0xFTkdUSCk7XG4gIHJvdWdobmVzc01hcC5hbmlzb3Ryb3B5ID0gODtcbiAgcm91Z2huZXNzTWFwLm5lZWRzVXBkYXRlID0gdHJ1ZTtcblxuICByZXR1cm4geyBjb2xvck1hcCwgcm91Z2huZXNzTWFwIH07XG59XG4iLCAiaW1wb3J0ICogYXMgVEhSRUUgZnJvbSAndGhyZWUnO1xuaW1wb3J0IHR5cGUgeyBXZWF0aGVyVHlwZSB9IGZyb20gJy4vdHlwZXMnO1xuaW1wb3J0IHtcbiAgQkVMVF9DRU5URVJfWixcbiAgQkVMVF9MT09QX0xFTkdUSCxcbiAgQkVMVF9QTEFORV9MRU4sXG4gIEJFTFRfV0lEVEgsXG4gIGNyZWF0ZUJlbHRUZXh0dXJlcyxcbn0gZnJvbSAnLi90cmFjayc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgTG9hZGVkTW9kZWxzIHtcbiAgY2FyOiBUSFJFRS5PYmplY3QzRDtcbiAgc3RlZXJpbmdXaGVlbDogVEhSRUUuT2JqZWN0M0Q7XG4gIHRvd25Ib3VzZTogVEhSRUUuT2JqZWN0M0Q7XG4gIHRvd25TaG9wOiBUSFJFRS5PYmplY3QzRDtcbiAgc3RyZWV0VHJlZTogVEhSRUUuT2JqZWN0M0Q7XG4gIHN0cmVldExhbXA6IFRIUkVFLk9iamVjdDNEO1xufVxuXG5pbnRlcmZhY2UgU2NlbmVyeUl0ZW0ge1xuICBtZXNoOiBUSFJFRS5PYmplY3QzRDtcbiAgejogbnVtYmVyO1xufVxuXG5pbnRlcmZhY2UgU3BhcmtQYXJ0aWNsZSB7XG4gIHg6IG51bWJlcjtcbiAgeTogbnVtYmVyO1xuICB6OiBudW1iZXI7XG4gIHZ4OiBudW1iZXI7XG4gIHZ5OiBudW1iZXI7XG4gIHZ6OiBudW1iZXI7XG4gIGxpZmU6IG51bWJlcjtcbn1cblxuZXhwb3J0IGNvbnN0IFJPQURfSEFMRl9XSURUSCA9IEJFTFRfV0lEVEggKiAwLjU7XG5leHBvcnQgY29uc3QgQ0FSX1ogPSAtMC4yO1xuXG5jb25zdCBVUF9BWElTID0gbmV3IFRIUkVFLlZlY3RvcjMoMCwgMSwgMCk7XG5cbmV4cG9ydCBjbGFzcyBLeW90b0Rpb3JhbWFXb3JsZCB7XG4gIHB1YmxpYyByZWFkb25seSBncm91cCA9IG5ldyBUSFJFRS5Hcm91cCgpO1xuICBwdWJsaWMgcmVhZG9ubHkgcGxheWVyR3JvdXAgPSBuZXcgVEhSRUUuR3JvdXAoKTtcblxuICBwcml2YXRlIHJlYWRvbmx5IGJlbHRDb2xvclRleDogVEhSRUUuQ2FudmFzVGV4dHVyZTtcbiAgcHJpdmF0ZSByZWFkb25seSBiZWx0Um91Z2hUZXg6IFRIUkVFLkNhbnZhc1RleHR1cmU7XG4gIHByaXZhdGUgcmVhZG9ubHkgcm9hZE1hdDogVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWw7XG4gIHByaXZhdGUgcmVhZG9ubHkgbW9kZWxzOiBMb2FkZWRNb2RlbHM7XG5cbiAgcHJpdmF0ZSByZWFkb25seSBzY2VuZXJ5OiBTY2VuZXJ5SXRlbVtdID0gW107XG4gIHByaXZhdGUgcmVhZG9ubHkgZ29hbEFyY2g6IFRIUkVFLkdyb3VwO1xuXG4gIC8vIEVsZWN0cm8tbWVjaGFuaWNhbCBwaXZvdGluZyBzdGVlbCByb2QgY29ubmVjdGluZyBjYWJpbmV0IGZyb250IGhvdXNpbmcgdG8gdGhlIGNhclxuICBwcml2YXRlIHJlYWRvbmx5IHJvZFNoYWZ0OiBUSFJFRS5NZXNoO1xuICBwcml2YXRlIHJlYWRvbmx5IHJvZENvbGxhcjogVEhSRUUuTWVzaDtcbiAgcHJpdmF0ZSByZWFkb25seSByb2RBbmNob3IgPSBuZXcgVEhSRUUuVmVjdG9yMygpO1xuICBwcml2YXRlIHJlYWRvbmx5IHJvZEF0dGFjaCA9IG5ldyBUSFJFRS5WZWN0b3IzKCk7XG4gIHByaXZhdGUgcmVhZG9ubHkgcm9kRGlyID0gbmV3IFRIUkVFLlZlY3RvcjMoKTtcbiAgcHJpdmF0ZSByZWFkb25seSByb2RNaWQgPSBuZXcgVEhSRUUuVmVjdG9yMygpO1xuXG4gIC8vIENhciB2aXN1YWwgZmVlZGJhY2sgcmVmZXJlbmNlc1xuICBwcml2YXRlIHJlYWRvbmx5IGNhck1hdGVyaWFsczogVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWxbXSA9IFtdO1xuICBwcml2YXRlIHJlYWRvbmx5IGNhckJhc2VFbWlzc2l2ZXM6IFRIUkVFLkNvbG9yW10gPSBbXTtcbiAgcHJpdmF0ZSByZWFkb25seSB0dXJib0ZsYW1lTDogVEhSRUUuTWVzaDtcbiAgcHJpdmF0ZSByZWFkb25seSB0dXJib0ZsYW1lUjogVEhSRUUuTWVzaDtcbiAgcHJpdmF0ZSByZWFkb25seSBjYXJIZWFkbGlnaHQ6IFRIUkVFLlNwb3RMaWdodDtcblxuICAvLyBPZmYtbGFuZSBzcGFya3NcbiAgcHJpdmF0ZSByZWFkb25seSBzcGFya3M6IFNwYXJrUGFydGljbGVbXSA9IFtdO1xuICBwcml2YXRlIHJlYWRvbmx5IHNwYXJrUG9zaXRpb25zOiBGbG9hdDMyQXJyYXk7XG4gIHByaXZhdGUgcmVhZG9ubHkgc3BhcmtQb2ludHM6IFRIUkVFLlBvaW50cztcblxuICAvLyBXZWF0aGVyIGxpZ2h0cyAmIHBhcnRpY2xlc1xuICBwcml2YXRlIHJlYWRvbmx5IGhlbWlMaWdodDogVEhSRUUuSGVtaXNwaGVyZUxpZ2h0O1xuICBwcml2YXRlIHJlYWRvbmx5IGRpckxpZ2h0OiBUSFJFRS5EaXJlY3Rpb25hbExpZ2h0O1xuICBwcml2YXRlIHJlYWRvbmx5IGludGVyaW9yTGlnaHQ6IFRIUkVFLlBvaW50TGlnaHQ7XG4gIHByaXZhdGUgcmVhZG9ubHkgcmFpblBvaW50czogVEhSRUUuUG9pbnRzO1xuICBwcml2YXRlIHJlYWRvbmx5IHJhaW5Qb3NpdGlvbnM6IEZsb2F0MzJBcnJheTtcbiAgcHJpdmF0ZSByZWFkb25seSBzY2VuZVJlZjogVEhSRUUuU2NlbmU7XG5cbiAgcHJpdmF0ZSBjdXJyZW50V2VhdGhlcjogV2VhdGhlclR5cGUgPSAnc3VubnknO1xuICBwcml2YXRlIHRhcmdldEZvZ0NvbG9yID0gbmV3IFRIUkVFLkNvbG9yKDB4MmExYTEwKTtcbiAgcHJpdmF0ZSB0YXJnZXRGb2dEZW5zaXR5ID0gMC4wMTI7XG4gIHByaXZhdGUgdGFyZ2V0SGVtaVNreSA9IG5ldyBUSFJFRS5Db2xvcigweGZmZjBkNCk7XG4gIHByaXZhdGUgdGFyZ2V0SGVtaUdyb3VuZCA9IG5ldyBUSFJFRS5Db2xvcigweDVhMzcyMCk7XG4gIHByaXZhdGUgdGFyZ2V0SGVtaUludCA9IDEuNjU7XG4gIHByaXZhdGUgdGFyZ2V0RGlyQ29sb3IgPSBuZXcgVEhSRUUuQ29sb3IoMHhmZmUxYTgpO1xuICBwcml2YXRlIHRhcmdldERpckludCA9IDIuNjtcbiAgcHJpdmF0ZSB0YXJnZXRJbnRlcmlvckNvbG9yID0gbmV3IFRIUkVFLkNvbG9yKDB4ZmZjOTc4KTtcbiAgcHJpdmF0ZSB0YXJnZXRJbnRlcmlvckludCA9IDE2O1xuXG4gIGNvbnN0cnVjdG9yKHNjZW5lOiBUSFJFRS5TY2VuZSwgbW9kZWxzOiBMb2FkZWRNb2RlbHMpIHtcbiAgICB0aGlzLnNjZW5lUmVmID0gc2NlbmU7XG4gICAgdGhpcy5tb2RlbHMgPSBtb2RlbHM7XG5cbiAgICAvLyAxLiBMaWdodGluZyBpbnNpZGUgdGhlIGlsbHVtaW5hdGVkIGVsZWN0cm8tbWVjaGFuaWNhbCBjYWJpbmV0XG4gICAgdGhpcy5oZW1pTGlnaHQgPSBuZXcgVEhSRUUuSGVtaXNwaGVyZUxpZ2h0KDB4ZmZmMGQ0LCAweDVhMzcyMCwgMS42NSk7XG4gICAgc2NlbmUuYWRkKHRoaXMuaGVtaUxpZ2h0KTtcblxuICAgIHRoaXMuZGlyTGlnaHQgPSBuZXcgVEhSRUUuRGlyZWN0aW9uYWxMaWdodCgweGZmZTFhOCwgMi42KTtcbiAgICB0aGlzLmRpckxpZ2h0LnBvc2l0aW9uLnNldCg3LCAxNiwgOCk7XG4gICAgdGhpcy5kaXJMaWdodC5jYXN0U2hhZG93ID0gdHJ1ZTtcbiAgICB0aGlzLmRpckxpZ2h0LnNoYWRvdy5tYXBTaXplLnNldCgxMDI0LCAxMDI0KTtcbiAgICB0aGlzLmRpckxpZ2h0LnNoYWRvdy5jYW1lcmEubmVhciA9IDI7XG4gICAgdGhpcy5kaXJMaWdodC5zaGFkb3cuY2FtZXJhLmZhciA9IDQ4O1xuICAgIHRoaXMuZGlyTGlnaHQuc2hhZG93LmNhbWVyYS5sZWZ0ID0gLTE2O1xuICAgIHRoaXMuZGlyTGlnaHQuc2hhZG93LmNhbWVyYS5yaWdodCA9IDE2O1xuICAgIHRoaXMuZGlyTGlnaHQuc2hhZG93LmNhbWVyYS50b3AgPSAyNjtcbiAgICB0aGlzLmRpckxpZ2h0LnNoYWRvdy5jYW1lcmEuYm90dG9tID0gLTE0O1xuICAgIHRoaXMuZGlyTGlnaHQuc2hhZG93LmJpYXMgPSAtMC4wMDA1O1xuICAgIHNjZW5lLmFkZCh0aGlzLmRpckxpZ2h0KTtcblxuICAgIC8vIFdhcm0gaW5jYW5kZXNjZW50IG92ZXJoZWFkIGdsb3cgaWxsdW1pbmF0aW5nIHRoZSByb2FkXG4gICAgdGhpcy5pbnRlcmlvckxpZ2h0ID0gbmV3IFRIUkVFLlBvaW50TGlnaHQoMHhmZmM5NzgsIDE4LCAzOCwgMS40KTtcbiAgICB0aGlzLmludGVyaW9yTGlnaHQucG9zaXRpb24uc2V0KDAsIDYuMiwgLTIuNSk7XG4gICAgc2NlbmUuYWRkKHRoaXMuaW50ZXJpb3JMaWdodCk7XG5cbiAgICBzY2VuZS5mb2cgPSBuZXcgVEhSRUUuRm9nRXhwMigweGQ2YzM5YywgMC4wMTgpO1xuXG4gICAgLy8gMi4gV2luZGluZyAyLUxhbmUgU2Nyb2xsaW5nIEVsZWN0cm8tTWVjaGFuaWNhbCBCZWx0ICYgRGlvcmFtYSBHcm91bmRcbiAgICBjb25zdCB7IGNvbG9yTWFwLCByb3VnaG5lc3NNYXAgfSA9IGNyZWF0ZUJlbHRUZXh0dXJlcygpO1xuICAgIHRoaXMuYmVsdENvbG9yVGV4ID0gY29sb3JNYXA7XG4gICAgdGhpcy5iZWx0Um91Z2hUZXggPSByb3VnaG5lc3NNYXA7XG5cbiAgICB0aGlzLnJvYWRNYXQgPSBuZXcgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwoe1xuICAgICAgbWFwOiB0aGlzLmJlbHRDb2xvclRleCxcbiAgICAgIHJvdWdobmVzc01hcDogdGhpcy5iZWx0Um91Z2hUZXgsXG4gICAgICByb3VnaG5lc3M6IDAuODgsXG4gICAgICBtZXRhbG5lc3M6IDAuMDgsXG4gICAgfSk7XG4gICAgY29uc3Qgcm9hZE1lc2ggPSBuZXcgVEhSRUUuTWVzaChcbiAgICAgIG5ldyBUSFJFRS5QbGFuZUdlb21ldHJ5KEJFTFRfV0lEVEgsIEJFTFRfUExBTkVfTEVOKSxcbiAgICAgIHRoaXMucm9hZE1hdFxuICAgICk7XG4gICAgcm9hZE1lc2gucm90YXRpb24ueCA9IC1NYXRoLlBJIC8gMjtcbiAgICByb2FkTWVzaC5wb3NpdGlvbi5zZXQoMCwgMCwgQkVMVF9DRU5URVJfWik7XG4gICAgcm9hZE1lc2gucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gICAgdGhpcy5ncm91cC5hZGQocm9hZE1lc2gpO1xuXG4gICAgLy8gRXhwYW5zaXZlIHRvd24gZ3JvdW5kIHBsYW5lIHN0cmV0Y2hpbmcgc21vb3RobHkgdG8gdGhlIHNpZGVzIGFuZCBkaXN0YW50IGhvcml6b25cbiAgICBjb25zdCBncm91bmRNYXQgPSBuZXcgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwoe1xuICAgICAgY29sb3I6IDB4NGI1NjQwLFxuICAgICAgcm91Z2huZXNzOiAwLjkwLFxuICAgICAgbWV0YWxuZXNzOiAwLjAyLFxuICAgIH0pO1xuICAgIGNvbnN0IGdyb3VuZE1lc2ggPSBuZXcgVEhSRUUuTWVzaChuZXcgVEhSRUUuUGxhbmVHZW9tZXRyeSgxODAsIDE4MCksIGdyb3VuZE1hdCk7XG4gICAgZ3JvdW5kTWVzaC5yb3RhdGlvbi54ID0gLU1hdGguUEkgLyAyO1xuICAgIGdyb3VuZE1lc2gucG9zaXRpb24uc2V0KDAsIC0wLjA0LCAtNDApO1xuICAgIGdyb3VuZE1lc2gucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gICAgdGhpcy5ncm91cC5hZGQoZ3JvdW5kTWVzaCk7XG5cbiAgICAvLyBSYWlzZWQgY29uY3JldGUgdG93biBzaWRld2Fsa3MvY3VyYnMgZnJhbWluZyB0aGUgc2Nyb2xsaW5nIGJlbHQgZWRnZXNcbiAgICBjb25zdCBjdXJiTWF0ID0gbmV3IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsKHtcbiAgICAgIGNvbG9yOiAweDljOTg4ZSxcbiAgICAgIHJvdWdobmVzczogMC44MCxcbiAgICAgIG1ldGFsbmVzczogMC4wNCxcbiAgICB9KTtcbiAgICBjb25zdCBjdXJiV2lkdGggPSAxLjE7XG4gICAgY29uc3QgY3VyYlggPSBST0FEX0hBTEZfV0lEVEggKyBjdXJiV2lkdGggKiAwLjU7XG4gICAgZm9yIChjb25zdCBzeCBvZiBbLWN1cmJYLCBjdXJiWF0pIHtcbiAgICAgIGNvbnN0IGN1cmIgPSBuZXcgVEhSRUUuTWVzaChuZXcgVEhSRUUuQm94R2VvbWV0cnkoY3VyYldpZHRoLCAwLjIyLCBCRUxUX1BMQU5FX0xFTiksIGN1cmJNYXQpO1xuICAgICAgY3VyYi5wb3NpdGlvbi5zZXQoc3gsIDAuMTEsIEJFTFRfQ0VOVEVSX1opO1xuICAgICAgY3VyYi5yZWNlaXZlU2hhZG93ID0gdHJ1ZTtcbiAgICAgIHRoaXMuZ3JvdXAuYWRkKGN1cmIpO1xuICAgIH1cblxuICAgIC8vIDMuIFBsYXllciAxOTUwcyBNaW5pYXR1cmUgQ2FyICsgUmVhciBNZWNoYW5pY2FsIENsYW1wICsgSGVhZGxpZ2h0c1xuICAgIGNvbnN0IGNhckNsb25lID0gbW9kZWxzLmNhci5jbG9uZSgpO1xuICAgIGNhckNsb25lLnNjYWxlLnNldFNjYWxhcigwLjk1KTtcbiAgICBjYXJDbG9uZS50cmF2ZXJzZSgoYykgPT4ge1xuICAgICAgY29uc3QgbWVzaCA9IGMgYXMgVEhSRUUuTWVzaDtcbiAgICAgIGlmIChtZXNoLmlzTWVzaCkge1xuICAgICAgICBtZXNoLmNhc3RTaGFkb3cgPSB0cnVlO1xuICAgICAgICBtZXNoLnJlY2VpdmVTaGFkb3cgPSB0cnVlO1xuICAgICAgICAvLyBDbG9uZSBtYXRlcmlhbHMgc28gZGFtYWdlIGZsYXNoIG9ubHkgYWZmZWN0cyB0aGUgcGxheWVyIGNhclxuICAgICAgICBpZiAoQXJyYXkuaXNBcnJheShtZXNoLm1hdGVyaWFsKSkge1xuICAgICAgICAgIG1lc2gubWF0ZXJpYWwgPSBtZXNoLm1hdGVyaWFsLm1hcCgobSkgPT4gbS5jbG9uZSgpKTtcbiAgICAgICAgICBmb3IgKGNvbnN0IG0gb2YgbWVzaC5tYXRlcmlhbCkge1xuICAgICAgICAgICAgaWYgKChtIGFzIFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsKS5pc01lc2hTdGFuZGFyZE1hdGVyaWFsKSB7XG4gICAgICAgICAgICAgIGNvbnN0IHNtID0gbSBhcyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbDtcbiAgICAgICAgICAgICAgdGhpcy5jYXJNYXRlcmlhbHMucHVzaChzbSk7XG4gICAgICAgICAgICAgIHRoaXMuY2FyQmFzZUVtaXNzaXZlcy5wdXNoKHNtLmVtaXNzaXZlLmNsb25lKCkpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgIH1cbiAgICAgICAgfSBlbHNlIGlmIChtZXNoLm1hdGVyaWFsKSB7XG4gICAgICAgICAgbWVzaC5tYXRlcmlhbCA9IG1lc2gubWF0ZXJpYWwuY2xvbmUoKTtcbiAgICAgICAgICBpZiAoKG1lc2gubWF0ZXJpYWwgYXMgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwpLmlzTWVzaFN0YW5kYXJkTWF0ZXJpYWwpIHtcbiAgICAgICAgICAgIGNvbnN0IHNtID0gbWVzaC5tYXRlcmlhbCBhcyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbDtcbiAgICAgICAgICAgIHRoaXMuY2FyTWF0ZXJpYWxzLnB1c2goc20pO1xuICAgICAgICAgICAgdGhpcy5jYXJCYXNlRW1pc3NpdmVzLnB1c2goc20uZW1pc3NpdmUuY2xvbmUoKSk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgfSk7XG4gICAgdGhpcy5wbGF5ZXJHcm91cC5hZGQoY2FyQ2xvbmUpO1xuXG4gICAgLy8gTWV0YWxsaWMgcmVhciBtb3VudGluZyBicmFja2V0L3lva2Ugb24gdGhlIG1pbmlhdHVyZSBjYXIncyByZWFyIHRydW5rXG4gICAgY29uc3QgYnJhY2tldE1hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7XG4gICAgICBjb2xvcjogMHg1YzYzNmIsXG4gICAgICByb3VnaG5lc3M6IDAuMzQsXG4gICAgICBtZXRhbG5lc3M6IDAuNzgsXG4gICAgfSk7XG4gICAgY29uc3QgcmVhckJyYWNrZXQgPSBuZXcgVEhSRUUuTWVzaChuZXcgVEhSRUUuQm94R2VvbWV0cnkoMC4zNiwgMC4yNCwgMC4zMiksIGJyYWNrZXRNYXQpO1xuICAgIHJlYXJCcmFja2V0LnBvc2l0aW9uLnNldCgwLCAwLjQ0LCAwLjg4KTtcbiAgICByZWFyQnJhY2tldC5jYXN0U2hhZG93ID0gdHJ1ZTtcbiAgICB0aGlzLnBsYXllckdyb3VwLmFkZChyZWFyQnJhY2tldCk7XG5cbiAgICBjb25zdCByaXZldFBpbiA9IG5ldyBUSFJFRS5NZXNoKG5ldyBUSFJFRS5DeWxpbmRlckdlb21ldHJ5KDAuMDgsIDAuMDgsIDAuMjgsIDEyKSwgYnJhY2tldE1hdCk7XG4gICAgcml2ZXRQaW4ucG9zaXRpb24uc2V0KDAsIDAuNDgsIDAuOTIpO1xuICAgIHRoaXMucGxheWVyR3JvdXAuYWRkKHJpdmV0UGluKTtcblxuICAgIC8vIEVsZWN0cm8tbWVjaGFuaWNhbCBzdGVlbCBndWlkZSByb2QgZXh0ZW5kaW5nIGZyb20gZnJvbnQgY2FiaW5ldCBob3VzaW5nIHRvIHJlYXIgb2YgY2FyXG4gICAgY29uc3Qgcm9kTWF0ID0gbmV3IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsKHtcbiAgICAgIGNvbG9yOiAweGI1YmVjNixcbiAgICAgIHJvdWdobmVzczogMC4yOCxcbiAgICAgIG1ldGFsbmVzczogMC43OCxcbiAgICB9KTtcbiAgICB0aGlzLnJvZFNoYWZ0ID0gbmV3IFRIUkVFLk1lc2gobmV3IFRIUkVFLkN5bGluZGVyR2VvbWV0cnkoMC4xMTUsIDAuMTI1LCAxLCAxNiksIHJvZE1hdCk7XG4gICAgdGhpcy5yb2RTaGFmdC5jYXN0U2hhZG93ID0gdHJ1ZTtcbiAgICB0aGlzLnJvZFNoYWZ0LnJlY2VpdmVTaGFkb3cgPSB0cnVlO1xuICAgIHRoaXMuZ3JvdXAuYWRkKHRoaXMucm9kU2hhZnQpO1xuXG4gICAgY29uc3QgY29sbGFyTWF0ID0gbmV3IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsKHtcbiAgICAgIGNvbG9yOiAweDQ1NGI1MixcbiAgICAgIHJvdWdobmVzczogMC40MixcbiAgICAgIG1ldGFsbmVzczogMC43MixcbiAgICB9KTtcbiAgICB0aGlzLnJvZENvbGxhciA9IG5ldyBUSFJFRS5NZXNoKG5ldyBUSFJFRS5DeWxpbmRlckdlb21ldHJ5KDAuMTksIDAuMjEsIDAuMzYsIDE2KSwgY29sbGFyTWF0KTtcbiAgICB0aGlzLmdyb3VwLmFkZCh0aGlzLnJvZENvbGxhcik7XG5cbiAgICAvLyBUdXJibyBleGhhdXN0IGZsYW1lIGNvbmVzXG4gICAgY29uc3QgZmxhbWVHZW8gPSBuZXcgVEhSRUUuQ29uZUdlb21ldHJ5KDAuMTMsIDAuNjUsIDEwKTtcbiAgICBmbGFtZUdlby5yb3RhdGVYKE1hdGguUEkgLyAyKTtcbiAgICBjb25zdCBmbGFtZU1hdCA9IG5ldyBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbCh7XG4gICAgICBjb2xvcjogMHhmZmE4MjYsXG4gICAgICB0cmFuc3BhcmVudDogdHJ1ZSxcbiAgICAgIG9wYWNpdHk6IDAuOSxcbiAgICB9KTtcbiAgICB0aGlzLnR1cmJvRmxhbWVMID0gbmV3IFRIUkVFLk1lc2goZmxhbWVHZW8sIGZsYW1lTWF0KTtcbiAgICB0aGlzLnR1cmJvRmxhbWVMLnBvc2l0aW9uLnNldCgtMC4zMiwgMC4yNCwgMS40Mik7XG4gICAgdGhpcy50dXJib0ZsYW1lTC52aXNpYmxlID0gZmFsc2U7XG4gICAgdGhpcy5wbGF5ZXJHcm91cC5hZGQodGhpcy50dXJib0ZsYW1lTCk7XG5cbiAgICB0aGlzLnR1cmJvRmxhbWVSID0gbmV3IFRIUkVFLk1lc2goZmxhbWVHZW8sIGZsYW1lTWF0KTtcbiAgICB0aGlzLnR1cmJvRmxhbWVSLnBvc2l0aW9uLnNldCgwLjMyLCAwLjI0LCAxLjQyKTtcbiAgICB0aGlzLnR1cmJvRmxhbWVSLnZpc2libGUgPSBmYWxzZTtcbiAgICB0aGlzLnBsYXllckdyb3VwLmFkZCh0aGlzLnR1cmJvRmxhbWVSKTtcblxuICAgIC8vIEZvcndhcmQgaGVhZGxpZ2h0IGJlYW0gaWxsdW1pbmF0aW5nIHRoZSBkaW9yYW1hIGJlbHQgYWhlYWRcbiAgICB0aGlzLmNhckhlYWRsaWdodCA9IG5ldyBUSFJFRS5TcG90TGlnaHQoMHhmZmYwYzAsIDE0LCAyMiwgTWF0aC5QSSAvIDQuMiwgMC41NSwgMS4zKTtcbiAgICB0aGlzLmNhckhlYWRsaWdodC5wb3NpdGlvbi5zZXQoMCwgMC44LCAtMC45KTtcbiAgICB0aGlzLmNhckhlYWRsaWdodC50YXJnZXQucG9zaXRpb24uc2V0KDAsIDAsIC0xMCk7XG4gICAgdGhpcy5wbGF5ZXJHcm91cC5hZGQodGhpcy5jYXJIZWFkbGlnaHQpO1xuICAgIHRoaXMucGxheWVyR3JvdXAuYWRkKHRoaXMuY2FySGVhZGxpZ2h0LnRhcmdldCk7XG5cbiAgICB0aGlzLnBsYXllckdyb3VwLnBvc2l0aW9uLnNldCgwLCAwLCBDQVJfWik7XG4gICAgdGhpcy5ncm91cC5hZGQodGhpcy5wbGF5ZXJHcm91cCk7XG4gICAgdGhpcy51cGRhdGVNZWNoYW5pY2FsUm9kKDAsIDApO1xuXG4gICAgLy8gNC4gT2ZmLWxhbmUgRGFtYWdlIFNwYXJrcyBQYXJ0aWNsZSBQb29sXG4gICAgY29uc3Qgc3BhcmtDb3VudCA9IDQwO1xuICAgIHRoaXMuc3BhcmtQb3NpdGlvbnMgPSBuZXcgRmxvYXQzMkFycmF5KHNwYXJrQ291bnQgKiAzKTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IHNwYXJrQ291bnQ7IGkrKykge1xuICAgICAgdGhpcy5zcGFya3MucHVzaCh7IHg6IDAsIHk6IC0xMCwgejogMCwgdng6IDAsIHZ5OiAwLCB2ejogMCwgbGlmZTogMCB9KTtcbiAgICAgIHRoaXMuc3BhcmtQb3NpdGlvbnNbaSAqIDMgKyAxXSA9IC0xMDtcbiAgICB9XG4gICAgY29uc3Qgc3BhcmtHZW8gPSBuZXcgVEhSRUUuQnVmZmVyR2VvbWV0cnkoKTtcbiAgICBzcGFya0dlby5zZXRBdHRyaWJ1dGUoJ3Bvc2l0aW9uJywgbmV3IFRIUkVFLkJ1ZmZlckF0dHJpYnV0ZSh0aGlzLnNwYXJrUG9zaXRpb25zLCAzKSk7XG4gICAgY29uc3Qgc3BhcmtNYXQgPSBuZXcgVEhSRUUuUG9pbnRzTWF0ZXJpYWwoe1xuICAgICAgY29sb3I6IDB4ZmZiODMzLFxuICAgICAgc2l6ZTogMC4yOCxcbiAgICAgIHRyYW5zcGFyZW50OiB0cnVlLFxuICAgICAgb3BhY2l0eTogMC45NSxcbiAgICAgIGJsZW5kaW5nOiBUSFJFRS5BZGRpdGl2ZUJsZW5kaW5nLFxuICAgICAgZGVwdGhXcml0ZTogZmFsc2UsXG4gICAgfSk7XG4gICAgdGhpcy5zcGFya1BvaW50cyA9IG5ldyBUSFJFRS5Qb2ludHMoc3BhcmtHZW8sIHNwYXJrTWF0KTtcbiAgICB0aGlzLmdyb3VwLmFkZCh0aGlzLnNwYXJrUG9pbnRzKTtcblxuICAgIC8vIDUuIFBvcHVsYXRlIEt5b3RvIERpb3JhbWEgU2NlbmVyeSBvbiBib3RoIHNpZGVzIG9mIHRoZSBiZWx0XG4gICAgdGhpcy5wb3B1bGF0ZVNjZW5lcnkoKTtcblxuICAgIC8vIDYuIEdvYWwgQXJjaCAoaGlkZGVuIHVudGlsIGFwcHJvYWNoaW5nIGRlc3RpbmF0aW9uKVxuICAgIHRoaXMuZ29hbEFyY2ggPSB0aGlzLmJ1aWxkR29hbEFyY2goKTtcbiAgICB0aGlzLmdvYWxBcmNoLnZpc2libGUgPSBmYWxzZTtcbiAgICB0aGlzLmdyb3VwLmFkZCh0aGlzLmdvYWxBcmNoKTtcblxuICAgIC8vIDcuIDNEIFJhaW4gUGFydGljbGUgU3lzdGVtIGFjcm9zcyB0aGUgb3BlbiB0b3duIHZpZXdcbiAgICBjb25zdCByYWluQ291bnQgPSA0MjA7XG4gICAgdGhpcy5yYWluUG9zaXRpb25zID0gbmV3IEZsb2F0MzJBcnJheShyYWluQ291bnQgKiAzKTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IHJhaW5Db3VudDsgaSsrKSB7XG4gICAgICB0aGlzLnJhaW5Qb3NpdGlvbnNbaSAqIDNdID0gKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMzA7XG4gICAgICB0aGlzLnJhaW5Qb3NpdGlvbnNbaSAqIDMgKyAxXSA9IE1hdGgucmFuZG9tKCkgKiA5O1xuICAgICAgdGhpcy5yYWluUG9zaXRpb25zW2kgKiAzICsgMl0gPSAtNDggKyBNYXRoLnJhbmRvbSgpICogNTg7XG4gICAgfVxuICAgIGNvbnN0IHJhaW5HZW8gPSBuZXcgVEhSRUUuQnVmZmVyR2VvbWV0cnkoKTtcbiAgICByYWluR2VvLnNldEF0dHJpYnV0ZSgncG9zaXRpb24nLCBuZXcgVEhSRUUuQnVmZmVyQXR0cmlidXRlKHRoaXMucmFpblBvc2l0aW9ucywgMykpO1xuICAgIGNvbnN0IHJhaW5NYXQgPSBuZXcgVEhSRUUuUG9pbnRzTWF0ZXJpYWwoe1xuICAgICAgY29sb3I6IDB4YjllNWZmLFxuICAgICAgc2l6ZTogMC4xNixcbiAgICAgIHRyYW5zcGFyZW50OiB0cnVlLFxuICAgICAgb3BhY2l0eTogMC4wLFxuICAgICAgZGVwdGhXcml0ZTogZmFsc2UsXG4gICAgfSk7XG4gICAgdGhpcy5yYWluUG9pbnRzID0gbmV3IFRIUkVFLlBvaW50cyhyYWluR2VvLCByYWluTWF0KTtcbiAgICB0aGlzLmdyb3VwLmFkZCh0aGlzLnJhaW5Qb2ludHMpO1xuXG4gICAgc2NlbmUuYWRkKHRoaXMuZ3JvdXApO1xuICAgIHRoaXMuc2V0V2VhdGhlcignc3VubnknLCB0cnVlKTtcbiAgICB0aGlzLnN5bmNCZWx0T2Zmc2V0KDApO1xuICB9XG5cbiAgcHJpdmF0ZSBzeW5jQmVsdE9mZnNldChiZWx0RGlzdDogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3Qgek1heCA9IEJFTFRfQ0VOVEVSX1ogKyBCRUxUX1BMQU5FX0xFTiAqIDAuNTtcbiAgICBjb25zdCByYXdPZmZzZXQgPSAoYmVsdERpc3QgLSAoek1heCAtIENBUl9aKSkgLyBCRUxUX0xPT1BfTEVOR1RIO1xuICAgIGNvbnN0IHdyYXBwZWQgPSAoKHJhd09mZnNldCAlIDEpICsgMSkgJSAxO1xuICAgIHRoaXMuYmVsdENvbG9yVGV4Lm9mZnNldC55ID0gd3JhcHBlZDtcbiAgICB0aGlzLmJlbHRSb3VnaFRleC5vZmZzZXQueSA9IHdyYXBwZWQ7XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZU1lY2hhbmljYWxSb2QocGxheWVyWDogbnVtYmVyLCBjYXJZOiBudW1iZXIpOiB2b2lkIHtcbiAgICAvLyBBbmNob3Igc2xpZGVzIHNsaWdodGx5ICYgcGl2b3RzIG5hdHVyYWxseSBpbnNpZGUgdGhlIGZyb250IGhvdXNpbmcgc2xvdCBiZW5lYXRoIHRoZSBjaHJvbWUgbGlwXG4gICAgdGhpcy5yb2RBbmNob3Iuc2V0KHBsYXllclggKiAwLjI0LCAwLjQ0LCA2LjI2KTtcbiAgICB0aGlzLnJvZEF0dGFjaC5zZXQocGxheWVyWCwgMC40NCArIGNhclksIENBUl9aICsgMC45MCk7XG5cbiAgICB0aGlzLnJvZERpci5zdWJWZWN0b3JzKHRoaXMucm9kQXR0YWNoLCB0aGlzLnJvZEFuY2hvcik7XG4gICAgY29uc3QgbGVuZ3RoID0gdGhpcy5yb2REaXIubGVuZ3RoKCk7XG4gICAgaWYgKGxlbmd0aCA8IDAuMDEpIHJldHVybjtcblxuICAgIHRoaXMucm9kTWlkLmFkZFZlY3RvcnModGhpcy5yb2RBbmNob3IsIHRoaXMucm9kQXR0YWNoKS5tdWx0aXBseVNjYWxhcigwLjUpO1xuICAgIHRoaXMucm9kRGlyLmRpdmlkZVNjYWxhcihsZW5ndGgpO1xuXG4gICAgdGhpcy5yb2RTaGFmdC5wb3NpdGlvbi5jb3B5KHRoaXMucm9kTWlkKTtcbiAgICB0aGlzLnJvZFNoYWZ0LnNjYWxlLnNldCgxLCBsZW5ndGgsIDEpO1xuICAgIHRoaXMucm9kU2hhZnQucXVhdGVybmlvbi5zZXRGcm9tVW5pdFZlY3RvcnMoVVBfQVhJUywgdGhpcy5yb2REaXIpO1xuXG4gICAgdGhpcy5yb2RDb2xsYXIucG9zaXRpb24uY29weSh0aGlzLnJvZEFuY2hvcik7XG4gICAgdGhpcy5yb2RDb2xsYXIucXVhdGVybmlvbi5zZXRGcm9tVW5pdFZlY3RvcnMoVVBfQVhJUywgdGhpcy5yb2REaXIpO1xuICB9XG5cbiAgcHJpdmF0ZSBwb3B1bGF0ZVNjZW5lcnkoKTogdm9pZCB7XG4gICAgY29uc3QgelN0YXJ0ID0gLTY0O1xuICAgIGNvbnN0IHpFbmQgPSA4O1xuICAgIGNvbnN0IHN0ZXAgPSA0LjU7XG4gICAgbGV0IGlkeCA9IDA7XG5cbiAgICBjb25zdCBhZGRQcm9wID0gKG9iajogVEhSRUUuT2JqZWN0M0QsIHg6IG51bWJlciwgejogbnVtYmVyLCBjYXN0U2hhZG93OiBib29sZWFuKSA9PiB7XG4gICAgICBvYmoucG9zaXRpb24uc2V0KHgsIDAsIHopO1xuICAgICAgb2JqLnRyYXZlcnNlKChjKSA9PiB7XG4gICAgICAgIGlmICgoYyBhcyBUSFJFRS5NZXNoKS5pc01lc2gpIHtcbiAgICAgICAgICBjLmNhc3RTaGFkb3cgPSBjYXN0U2hhZG93O1xuICAgICAgICAgIGMucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gICAgICAgIH1cbiAgICAgIH0pO1xuICAgICAgdGhpcy5ncm91cC5hZGQob2JqKTtcbiAgICAgIHRoaXMuc2NlbmVyeS5wdXNoKHsgbWVzaDogb2JqLCB6IH0pO1xuICAgIH07XG5cbiAgICBmb3IgKGxldCB6ID0gelN0YXJ0OyB6IDwgekVuZDsgeiArPSBzdGVwKSB7XG4gICAgICBmb3IgKGNvbnN0IHNpZGUgb2YgWy0xLCAxXSkge1xuICAgICAgICAvLyBJbm5lciByb2Fkc2lkZSByb3cgKGhvdXNlcywgc2hvcHMsIHRyZWVzLCBsYW1wcykgcG9zaXRpb25lZCByZWxhdGl2ZSB0byB3aWRlbmVkIGJlbHQgZWRnZVxuICAgICAgICBjb25zdCBtb2QgPSAoaWR4ICsgKHNpZGUgPiAwID8gMiA6IDApKSAlIDQ7XG4gICAgICAgIGlmIChtb2QgPT09IDApIHtcbiAgICAgICAgICBjb25zdCBvYmogPSB0aGlzLm1vZGVscy50b3duSG91c2UuY2xvbmUoKTtcbiAgICAgICAgICBvYmouc2NhbGUuc2V0U2NhbGFyKGlkeCAlIDMgPT09IDAgPyAwLjk2IDogMC45MCk7XG4gICAgICAgICAgYWRkUHJvcChvYmosIHNpZGUgKiAoUk9BRF9IQUxGX1dJRFRIICsgMi45NSksIHosIHRydWUpO1xuICAgICAgICB9IGVsc2UgaWYgKG1vZCA9PT0gMSkge1xuICAgICAgICAgIGNvbnN0IG9iaiA9IHRoaXMubW9kZWxzLnN0cmVldFRyZWUuY2xvbmUoKTtcbiAgICAgICAgICBvYmouc2NhbGUuc2V0U2NhbGFyKDAuOTUpO1xuICAgICAgICAgIGFkZFByb3Aob2JqLCBzaWRlICogKFJPQURfSEFMRl9XSURUSCArIDIuMzApLCB6LCB0cnVlKTtcbiAgICAgICAgfSBlbHNlIGlmIChtb2QgPT09IDIpIHtcbiAgICAgICAgICBjb25zdCBvYmogPSB0aGlzLm1vZGVscy50b3duU2hvcC5jbG9uZSgpO1xuICAgICAgICAgIG9iai5zY2FsZS5zZXRTY2FsYXIoMC45Mik7XG4gICAgICAgICAgYWRkUHJvcChvYmosIHNpZGUgKiAoUk9BRF9IQUxGX1dJRFRIICsgMi45NSksIHosIHRydWUpO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIGNvbnN0IG9iaiA9IHRoaXMubW9kZWxzLnN0cmVldExhbXAuY2xvbmUoKTtcbiAgICAgICAgICBvYmouc2NhbGUuc2V0U2NhbGFyKDAuOTUpO1xuICAgICAgICAgIGFkZFByb3Aob2JqLCBzaWRlICogKFJPQURfSEFMRl9XSURUSCArIDEuMTUpLCB6LCB0cnVlKTtcbiAgICAgICAgfVxuXG4gICAgICAgIC8vIE91dGVyIEt5b3RvIHRvd25zY2FwZSByb3cgc28gdGhlIG9wZW4gc2lkZXMgZmVlbCBuYXR1cmFsbHkgcG9wdWxhdGVkXG4gICAgICAgIGlmIChpZHggJSAyID09PSAwKSB7XG4gICAgICAgICAgY29uc3Qgb3V0ZXJaID0geiArIHN0ZXAgKiAwLjU7XG4gICAgICAgICAgY29uc3Qgb3V0ZXJNb2QgPSAoaWR4IC8gMiArIChzaWRlID4gMCA/IDEgOiAwKSkgJSAzO1xuICAgICAgICAgIGlmIChvdXRlck1vZCA9PT0gMCkge1xuICAgICAgICAgICAgY29uc3Qgb2JqID0gdGhpcy5tb2RlbHMudG93bkhvdXNlLmNsb25lKCk7XG4gICAgICAgICAgICBvYmouc2NhbGUuc2V0U2NhbGFyKDAuOTQpO1xuICAgICAgICAgICAgYWRkUHJvcChvYmosIHNpZGUgKiAoUk9BRF9IQUxGX1dJRFRIICsgNy45MCksIG91dGVyWiwgZmFsc2UpO1xuICAgICAgICAgIH0gZWxzZSBpZiAob3V0ZXJNb2QgPT09IDEpIHtcbiAgICAgICAgICAgIGNvbnN0IG9iaiA9IHRoaXMubW9kZWxzLnN0cmVldFRyZWUuY2xvbmUoKTtcbiAgICAgICAgICAgIG9iai5zY2FsZS5zZXRTY2FsYXIoMS4wNSk7XG4gICAgICAgICAgICBhZGRQcm9wKG9iaiwgc2lkZSAqIChST0FEX0hBTEZfV0lEVEggKyA3LjIwKSwgb3V0ZXJaLCBmYWxzZSk7XG4gICAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICAgIGNvbnN0IG9iaiA9IHRoaXMubW9kZWxzLnRvd25TaG9wLmNsb25lKCk7XG4gICAgICAgICAgICBvYmouc2NhbGUuc2V0U2NhbGFyKDAuOTIpO1xuICAgICAgICAgICAgYWRkUHJvcChvYmosIHNpZGUgKiAoUk9BRF9IQUxGX1dJRFRIICsgOC4xMCksIG91dGVyWiwgZmFsc2UpO1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgaWR4Kys7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBidWlsZEdvYWxBcmNoKCk6IFRIUkVFLkdyb3VwIHtcbiAgICBjb25zdCBnID0gbmV3IFRIUkVFLkdyb3VwKCk7XG4gICAgY29uc3QgcG9zdE1hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7IGNvbG9yOiAweGU2MzYyMiwgcm91Z2huZXNzOiAwLjM1IH0pO1xuICAgIGNvbnN0IGdvbGRNYXQgPSBuZXcgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwoe1xuICAgICAgY29sb3I6IDB4ZmZkNTRmLFxuICAgICAgZW1pc3NpdmU6IDB4ZmZiMzAwLFxuICAgICAgZW1pc3NpdmVJbnRlbnNpdHk6IDEuMyxcbiAgICAgIHJvdWdobmVzczogMC4yNSxcbiAgICAgIG1ldGFsbmVzczogMC41LFxuICAgIH0pO1xuICAgIGNvbnN0IHdoaXRlTWF0ID0gbmV3IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsKHsgY29sb3I6IDB4ZmZmN2UyLCByb3VnaG5lc3M6IDAuNCB9KTtcbiAgICBjb25zdCBibGFja01hdCA9IG5ldyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbCh7IGNvbG9yOiAweDFlMTgxNCwgcm91Z2huZXNzOiAwLjUgfSk7XG5cbiAgICBjb25zdCBwaWxsYXJYID0gUk9BRF9IQUxGX1dJRFRIICsgMC41O1xuICAgIGZvciAoY29uc3Qgc3ggb2YgWy1waWxsYXJYLCBwaWxsYXJYXSkge1xuICAgICAgY29uc3QgcGlsbGFyID0gbmV3IFRIUkVFLk1lc2gobmV3IFRIUkVFLkN5bGluZGVyR2VvbWV0cnkoMC4yNiwgMC4zLCA0LjYsIDE0KSwgcG9zdE1hdCk7XG4gICAgICBwaWxsYXIucG9zaXRpb24uc2V0KHN4LCAyLjMsIDApO1xuICAgICAgZy5hZGQocGlsbGFyKTtcbiAgICB9XG5cbiAgICBjb25zdCB0aWxlQ291bnQgPSAxMDtcbiAgICBjb25zdCB0aWxlVyA9IChwaWxsYXJYICogMiArIDAuMikgLyB0aWxlQ291bnQ7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCB0aWxlQ291bnQ7IGkrKykge1xuICAgICAgY29uc3QgdGlsZSA9IG5ldyBUSFJFRS5NZXNoKFxuICAgICAgICBuZXcgVEhSRUUuQm94R2VvbWV0cnkodGlsZVcsIDAuNzIsIDAuMzUpLFxuICAgICAgICBpICUgMiA9PT0gMCA/IHdoaXRlTWF0IDogYmxhY2tNYXRcbiAgICAgICk7XG4gICAgICB0aWxlLnBvc2l0aW9uLnNldCgtKCh0aWxlQ291bnQgLSAxKSAqIDAuNSkgKiB0aWxlVyArIGkgKiB0aWxlVywgNC4xNSwgMCk7XG4gICAgICBnLmFkZCh0aWxlKTtcbiAgICB9XG4gICAgY29uc3QgdG9wQ2FwID0gbmV3IFRIUkVFLk1lc2gobmV3IFRIUkVFLkJveEdlb21ldHJ5KHBpbGxhclggKiAyICsgMC44LCAwLjI2LCAwLjUpLCBnb2xkTWF0KTtcbiAgICB0b3BDYXAucG9zaXRpb24uc2V0KDAsIDQuNjIsIDApO1xuICAgIGcuYWRkKHRvcENhcCk7XG5cbiAgICByZXR1cm4gZztcbiAgfVxuXG4gIHB1YmxpYyBzZXRXZWF0aGVyKHdlYXRoZXI6IFdlYXRoZXJUeXBlLCBpbW1lZGlhdGUgPSBmYWxzZSk6IHZvaWQge1xuICAgIHRoaXMuY3VycmVudFdlYXRoZXIgPSB3ZWF0aGVyO1xuICAgIGlmICh3ZWF0aGVyID09PSAnc3VubnknKSB7XG4gICAgICB0aGlzLnRhcmdldEZvZ0NvbG9yLnNldEhleCgweGQ2YzM5Yyk7XG4gICAgICB0aGlzLnRhcmdldEZvZ0RlbnNpdHkgPSAwLjAxODtcbiAgICAgIHRoaXMudGFyZ2V0SGVtaVNreS5zZXRIZXgoMHhmZmYxZDYpO1xuICAgICAgdGhpcy50YXJnZXRIZW1pR3JvdW5kLnNldEhleCgweDVlM2EyMCk7XG4gICAgICB0aGlzLnRhcmdldEhlbWlJbnQgPSAxLjc1O1xuICAgICAgdGhpcy50YXJnZXREaXJDb2xvci5zZXRIZXgoMHhmZmUxYTgpO1xuICAgICAgdGhpcy50YXJnZXREaXJJbnQgPSAyLjY1O1xuICAgICAgdGhpcy50YXJnZXRJbnRlcmlvckNvbG9yLnNldEhleCgweGZmYzk3OCk7XG4gICAgICB0aGlzLnRhcmdldEludGVyaW9ySW50ID0gMTg7XG4gICAgICB0aGlzLnJvYWRNYXQucm91Z2huZXNzID0gMC44ODtcbiAgICB9IGVsc2UgaWYgKHdlYXRoZXIgPT09ICdyYWluJykge1xuICAgICAgdGhpcy50YXJnZXRGb2dDb2xvci5zZXRIZXgoMHg0YTYzNzgpO1xuICAgICAgdGhpcy50YXJnZXRGb2dEZW5zaXR5ID0gMC4wMjU7XG4gICAgICB0aGlzLnRhcmdldEhlbWlTa3kuc2V0SGV4KDB4OWVjNmU2KTtcbiAgICAgIHRoaXMudGFyZ2V0SGVtaUdyb3VuZC5zZXRIZXgoMHgyODM1NDIpO1xuICAgICAgdGhpcy50YXJnZXRIZW1pSW50ID0gMS40O1xuICAgICAgdGhpcy50YXJnZXREaXJDb2xvci5zZXRIZXgoMHhiM2Q3ZjUpO1xuICAgICAgdGhpcy50YXJnZXREaXJJbnQgPSAxLjY1O1xuICAgICAgdGhpcy50YXJnZXRJbnRlcmlvckNvbG9yLnNldEhleCgweDk5Y2FmZik7XG4gICAgICB0aGlzLnRhcmdldEludGVyaW9ySW50ID0gMTQ7XG4gICAgICB0aGlzLnJvYWRNYXQucm91Z2huZXNzID0gMC4zNTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy50YXJnZXRGb2dDb2xvci5zZXRIZXgoMHg4YzRhMzIpO1xuICAgICAgdGhpcy50YXJnZXRGb2dEZW5zaXR5ID0gMC4wMjE7XG4gICAgICB0aGlzLnRhcmdldEhlbWlTa3kuc2V0SGV4KDB4ZmY5ZDVjKTtcbiAgICAgIHRoaXMudGFyZ2V0SGVtaUdyb3VuZC5zZXRIZXgoMHgzYzFjMTgpO1xuICAgICAgdGhpcy50YXJnZXRIZW1pSW50ID0gMS4zNTtcbiAgICAgIHRoaXMudGFyZ2V0RGlyQ29sb3Iuc2V0SGV4KDB4ZmY3ODM4KTtcbiAgICAgIHRoaXMudGFyZ2V0RGlySW50ID0gMi4xO1xuICAgICAgdGhpcy50YXJnZXRJbnRlcmlvckNvbG9yLnNldEhleCgweGZmOWM0YSk7XG4gICAgICB0aGlzLnRhcmdldEludGVyaW9ySW50ID0gMjI7XG4gICAgICB0aGlzLnJvYWRNYXQucm91Z2huZXNzID0gMC43NDtcbiAgICB9XG5cbiAgICBpZiAoaW1tZWRpYXRlKSB7XG4gICAgICBjb25zdCBmb2cgPSB0aGlzLnNjZW5lUmVmLmZvZyBhcyBUSFJFRS5Gb2dFeHAyO1xuICAgICAgZm9nLmNvbG9yLmNvcHkodGhpcy50YXJnZXRGb2dDb2xvcik7XG4gICAgICBmb2cuZGVuc2l0eSA9IHRoaXMudGFyZ2V0Rm9nRGVuc2l0eTtcbiAgICAgIGlmICh0aGlzLnNjZW5lUmVmLmJhY2tncm91bmQgaW5zdGFuY2VvZiBUSFJFRS5Db2xvcikge1xuICAgICAgICB0aGlzLnNjZW5lUmVmLmJhY2tncm91bmQuY29weSh0aGlzLnRhcmdldEZvZ0NvbG9yKTtcbiAgICAgIH1cbiAgICAgIHRoaXMuaGVtaUxpZ2h0LmNvbG9yLmNvcHkodGhpcy50YXJnZXRIZW1pU2t5KTtcbiAgICAgIHRoaXMuaGVtaUxpZ2h0Lmdyb3VuZENvbG9yLmNvcHkodGhpcy50YXJnZXRIZW1pR3JvdW5kKTtcbiAgICAgIHRoaXMuaGVtaUxpZ2h0LmludGVuc2l0eSA9IHRoaXMudGFyZ2V0SGVtaUludDtcbiAgICAgIHRoaXMuZGlyTGlnaHQuY29sb3IuY29weSh0aGlzLnRhcmdldERpckNvbG9yKTtcbiAgICAgIHRoaXMuZGlyTGlnaHQuaW50ZW5zaXR5ID0gdGhpcy50YXJnZXREaXJJbnQ7XG4gICAgICB0aGlzLmludGVyaW9yTGlnaHQuY29sb3IuY29weSh0aGlzLnRhcmdldEludGVyaW9yQ29sb3IpO1xuICAgICAgdGhpcy5pbnRlcmlvckxpZ2h0LmludGVuc2l0eSA9IHRoaXMudGFyZ2V0SW50ZXJpb3JJbnQ7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHJlc2V0KCk6IHZvaWQge1xuICAgIHRoaXMuZ29hbEFyY2gudmlzaWJsZSA9IGZhbHNlO1xuICAgIHRoaXMucGxheWVyR3JvdXAucG9zaXRpb24uc2V0KDAsIDAsIENBUl9aKTtcbiAgICB0aGlzLnBsYXllckdyb3VwLnJvdGF0aW9uLnNldCgwLCAwLCAwKTtcbiAgICB0aGlzLnBsYXllckdyb3VwLnZpc2libGUgPSB0cnVlO1xuICAgIHRoaXMudXBkYXRlTWVjaGFuaWNhbFJvZCgwLCAwKTtcbiAgICB0aGlzLnN5bmNCZWx0T2Zmc2V0KDApO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgdGhpcy5jYXJNYXRlcmlhbHMubGVuZ3RoOyBpKyspIHtcbiAgICAgIHRoaXMuY2FyTWF0ZXJpYWxzW2ldLmVtaXNzaXZlLmNvcHkodGhpcy5jYXJCYXNlRW1pc3NpdmVzW2ldKTtcbiAgICB9XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCB0aGlzLnNwYXJrcy5sZW5ndGg7IGkrKykge1xuICAgICAgdGhpcy5zcGFya3NbaV0ubGlmZSA9IDA7XG4gICAgICB0aGlzLnNwYXJrUG9zaXRpb25zW2kgKiAzICsgMV0gPSAtMTA7XG4gICAgfVxuICAgICh0aGlzLnNwYXJrUG9pbnRzLmdlb21ldHJ5LmF0dHJpYnV0ZXMucG9zaXRpb24gYXMgVEhSRUUuQnVmZmVyQXR0cmlidXRlKS5uZWVkc1VwZGF0ZSA9IHRydWU7XG4gICAgdGhpcy5zZXRXZWF0aGVyKCdzdW5ueScsIHRydWUpO1xuICB9XG5cbiAgcHVibGljIHVwZGF0ZShcbiAgICBkdDogbnVtYmVyLFxuICAgIHdvcmxkU3BlZWQ6IG51bWJlcixcbiAgICBiZWx0RGlzdDogbnVtYmVyLFxuICAgIGRpc3RhbmNlOiBudW1iZXIsXG4gICAgZ29hbERpc3RhbmNlOiBudW1iZXIsXG4gICAgcGxheWVyWDogbnVtYmVyLFxuICAgIHN0ZWVySW5wdXQ6IG51bWJlcixcbiAgICB0dXJib0FjdGl2ZTogYm9vbGVhbixcbiAgICBpc09mZkxhbmU6IGJvb2xlYW4sXG4gICAgZWxhcHNlZFRpbWU6IG51bWJlclxuICApOiB2b2lkIHtcbiAgICBjb25zdCBtb3ZlWiA9IHdvcmxkU3BlZWQgKiBkdDtcblxuICAgIC8vIDEuIFN5bmMgc2Nyb2xsaW5nIDItbGFuZSBiZWx0IFVWIGV4YWN0bHkgdG8gYGJlbHREaXN0YFxuICAgIHRoaXMuc3luY0JlbHRPZmZzZXQoYmVsdERpc3QpO1xuXG4gICAgLy8gMi4gU2Nyb2xsIHJvYWRzaWRlIHRvd25zY2FwZSBzY2VuZXJ5ICh3cmFwIGJlZm9yZSBkYXNoYm9hcmQgbGlwKVxuICAgIGZvciAoY29uc3QgaXRlbSBvZiB0aGlzLnNjZW5lcnkpIHtcbiAgICAgIGl0ZW0ueiArPSBtb3ZlWjtcbiAgICAgIGlmIChpdGVtLnogPiA1LjQpIHtcbiAgICAgICAgaXRlbS56IC09IDcyLjA7XG4gICAgICB9XG4gICAgICBpdGVtLm1lc2gucG9zaXRpb24ueiA9IGl0ZW0uejtcbiAgICB9XG5cbiAgICAvLyAzLiBQb3NpdGlvbiBHb2FsIEFyY2ggd2hlbiB3aXRoaW4gNDJtIG9mIGZpbmlzaFxuICAgIGNvbnN0IGRpc3RUb0dvYWwgPSBnb2FsRGlzdGFuY2UgLSBkaXN0YW5jZTtcbiAgICBpZiAoZGlzdFRvR29hbCA8IDQyKSB7XG4gICAgICB0aGlzLmdvYWxBcmNoLnZpc2libGUgPSB0cnVlO1xuICAgICAgdGhpcy5nb2FsQXJjaC5wb3NpdGlvbi56ID0gQ0FSX1ogLSBkaXN0VG9Hb2FsICogMC44NTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5nb2FsQXJjaC52aXNpYmxlID0gZmFsc2U7XG4gICAgfVxuXG4gICAgLy8gNC4gVXBkYXRlIFBsYXllciBDYXIgcG9zaXRpb24sIHlhdy9yb2xsLCBvZmYtbGFuZSByYXR0bGUgJiBtZWNoYW5pY2FsIHJvZFxuICAgIHRoaXMucGxheWVyR3JvdXAucG9zaXRpb24ueCA9IHBsYXllclg7XG4gICAgY29uc3Qgcm9kWWF3QmlhcyA9IC1wbGF5ZXJYICogMC4wNDU7XG4gICAgdGhpcy5wbGF5ZXJHcm91cC5yb3RhdGlvbi55ID0gVEhSRUUuTWF0aFV0aWxzLmxlcnAoXG4gICAgICB0aGlzLnBsYXllckdyb3VwLnJvdGF0aW9uLnksXG4gICAgICAtc3RlZXJJbnB1dCAqIDAuMjIgKyByb2RZYXdCaWFzLFxuICAgICAgTWF0aC5taW4oMSwgZHQgKiAxMilcbiAgICApO1xuXG4gICAgY29uc3QgcmF0dGxlWiA9IGlzT2ZmTGFuZSA/IE1hdGguc2luKGVsYXBzZWRUaW1lICogNTIpICogMC4wOSA6IDA7XG4gICAgdGhpcy5wbGF5ZXJHcm91cC5yb3RhdGlvbi56ID0gVEhSRUUuTWF0aFV0aWxzLmxlcnAoXG4gICAgICB0aGlzLnBsYXllckdyb3VwLnJvdGF0aW9uLnosXG4gICAgICAtc3RlZXJJbnB1dCAqIDAuMDggKyByYXR0bGVaLFxuICAgICAgTWF0aC5taW4oMSwgZHQgKiAxNClcbiAgICApO1xuXG4gICAgY29uc3QgYmFzZVZpYiA9XG4gICAgICB3b3JsZFNwZWVkID4gMSA/IE1hdGguc2luKGJlbHREaXN0ICogMi4yKSAqICh0dXJib0FjdGl2ZSA/IDAuMDMyIDogMC4wMTUpIDogMDtcbiAgICBjb25zdCBvZmZMYW5lQm91bmNlID0gaXNPZmZMYW5lID8gTWF0aC5hYnMoTWF0aC5zaW4oZWxhcHNlZFRpbWUgKiA0MikpICogMC4wNzUgOiAwO1xuICAgIGNvbnN0IGNhclkgPSBiYXNlVmliICsgb2ZmTGFuZUJvdW5jZTtcbiAgICB0aGlzLnBsYXllckdyb3VwLnBvc2l0aW9uLnkgPSBjYXJZO1xuXG4gICAgLy8gVXBkYXRlIHBoeXNpY2FsIGVsZWN0cm8tbWVjaGFuaWNhbCByb2QgY29ubmVjdGluZyBmcm9udCBob3VzaW5nIHRvIHJlYXIgb2YgY2FyXG4gICAgdGhpcy51cGRhdGVNZWNoYW5pY2FsUm9kKHBsYXllclgsIGNhclkpO1xuXG4gICAgLy8gT2ZmLWxhbmUgcmVkIGVtaXNzaXZlIGRhbWFnZSBmbGFzaCBvbiB0aGUgY2FyIGJvZHlcbiAgICBjb25zdCBmbGFzaEFtb3VudCA9IGlzT2ZmTGFuZSA/IChNYXRoLnNpbihlbGFwc2VkVGltZSAqIDI4KSA+IDAgPyAwLjY1IDogMC4xNSkgOiAwO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgdGhpcy5jYXJNYXRlcmlhbHMubGVuZ3RoOyBpKyspIHtcbiAgICAgIGNvbnN0IGJhc2UgPSB0aGlzLmNhckJhc2VFbWlzc2l2ZXNbaV07XG4gICAgICB0aGlzLmNhck1hdGVyaWFsc1tpXS5lbWlzc2l2ZS5zZXRSR0IoXG4gICAgICAgIE1hdGgubWluKDEsIGJhc2UuciArIGZsYXNoQW1vdW50KSxcbiAgICAgICAgYmFzZS5nICogKDEgLSBmbGFzaEFtb3VudCAqIDAuNSksXG4gICAgICAgIGJhc2UuYiAqICgxIC0gZmxhc2hBbW91bnQgKiAwLjUpXG4gICAgICApO1xuICAgIH1cblxuICAgIC8vIFVwZGF0ZSBvZmYtbGFuZSBzcGFyayBwYXJ0aWNsZXNcbiAgICBsZXQgc3BhcmtzRGlydHkgPSBmYWxzZTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IHRoaXMuc3BhcmtzLmxlbmd0aDsgaSsrKSB7XG4gICAgICBjb25zdCBzcCA9IHRoaXMuc3BhcmtzW2ldO1xuICAgICAgaWYgKHNwLmxpZmUgPiAwKSB7XG4gICAgICAgIHNwLmxpZmUgLT0gZHQ7XG4gICAgICAgIHNwLnggKz0gc3AudnggKiBkdDtcbiAgICAgICAgc3AueSArPSBzcC52eSAqIGR0O1xuICAgICAgICBzcC56ICs9IChzcC52eiArIHdvcmxkU3BlZWQgKiAwLjM1KSAqIGR0O1xuICAgICAgICBzcC52eSAtPSAxMSAqIGR0O1xuICAgICAgICBpZiAoc3AubGlmZSA8PSAwIHx8IHNwLnkgPCAwLjAyKSB7XG4gICAgICAgICAgc3AubGlmZSA9IDA7XG4gICAgICAgICAgdGhpcy5zcGFya1Bvc2l0aW9uc1tpICogMyArIDFdID0gLTEwO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMuc3BhcmtQb3NpdGlvbnNbaSAqIDNdID0gc3AueDtcbiAgICAgICAgICB0aGlzLnNwYXJrUG9zaXRpb25zW2kgKiAzICsgMV0gPSBzcC55O1xuICAgICAgICAgIHRoaXMuc3BhcmtQb3NpdGlvbnNbaSAqIDMgKyAyXSA9IHNwLno7XG4gICAgICAgIH1cbiAgICAgICAgc3BhcmtzRGlydHkgPSB0cnVlO1xuICAgICAgfSBlbHNlIGlmIChpc09mZkxhbmUgJiYgTWF0aC5yYW5kb20oKSA8IGR0ICogMjQpIHtcbiAgICAgICAgc3AubGlmZSA9IDAuMjIgKyBNYXRoLnJhbmRvbSgpICogMC4yNDtcbiAgICAgICAgc3AueCA9IHBsYXllclggKyAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjk7XG4gICAgICAgIHNwLnkgPSAwLjEyICsgTWF0aC5yYW5kb20oKSAqIDAuMTU7XG4gICAgICAgIHNwLnogPSBDQVJfWiArIChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIDEuMTtcbiAgICAgICAgc3AudnggPSAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiA0LjI7XG4gICAgICAgIHNwLnZ5ID0gMi4wICsgTWF0aC5yYW5kb20oKSAqIDIuODtcbiAgICAgICAgc3AudnogPSAxLjIgKyBNYXRoLnJhbmRvbSgpICogMi42O1xuICAgICAgICB0aGlzLnNwYXJrUG9zaXRpb25zW2kgKiAzXSA9IHNwLng7XG4gICAgICAgIHRoaXMuc3BhcmtQb3NpdGlvbnNbaSAqIDMgKyAxXSA9IHNwLnk7XG4gICAgICAgIHRoaXMuc3BhcmtQb3NpdGlvbnNbaSAqIDMgKyAyXSA9IHNwLno7XG4gICAgICAgIHNwYXJrc0RpcnR5ID0gdHJ1ZTtcbiAgICAgIH1cbiAgICB9XG4gICAgaWYgKHNwYXJrc0RpcnR5KSB7XG4gICAgICAodGhpcy5zcGFya1BvaW50cy5nZW9tZXRyeS5hdHRyaWJ1dGVzLnBvc2l0aW9uIGFzIFRIUkVFLkJ1ZmZlckF0dHJpYnV0ZSkubmVlZHNVcGRhdGUgPSB0cnVlO1xuICAgIH1cblxuICAgIC8vIFR1cmJvIGV4aGF1c3QgZmxhbWVzXG4gICAgdGhpcy50dXJib0ZsYW1lTC52aXNpYmxlID0gdHVyYm9BY3RpdmU7XG4gICAgdGhpcy50dXJib0ZsYW1lUi52aXNpYmxlID0gdHVyYm9BY3RpdmU7XG4gICAgaWYgKHR1cmJvQWN0aXZlKSB7XG4gICAgICBjb25zdCBmbGlja2VyID0gMC44ICsgTWF0aC5yYW5kb20oKSAqIDAuNTU7XG4gICAgICB0aGlzLnR1cmJvRmxhbWVMLnNjYWxlLnNldCgxLCAxLCBmbGlja2VyKTtcbiAgICAgIHRoaXMudHVyYm9GbGFtZVIuc2NhbGUuc2V0KDEsIDEsIGZsaWNrZXIpO1xuICAgIH1cblxuICAgIC8vIEhlYWRsaWdodCBicmlnaHRuZXNzIGFkYXB0cyB0byBkdXNrL3JhaW5cbiAgICB0aGlzLmNhckhlYWRsaWdodC5pbnRlbnNpdHkgPVxuICAgICAgdGhpcy5jdXJyZW50V2VhdGhlciA9PT0gJ2R1c2snID8gMjggOiB0aGlzLmN1cnJlbnRXZWF0aGVyID09PSAncmFpbicgPyAyMCA6IDEwO1xuXG4gICAgLy8gNS4gU21vb3RoIFdlYXRoZXIgTGlnaHRpbmcgJiBSYWluIFBhcnRpY2xlc1xuICAgIGNvbnN0IGxlcnBSYXRlID0gTWF0aC5taW4oMSwgZHQgKiAxLjgpO1xuICAgIGNvbnN0IGZvZyA9IHRoaXMuc2NlbmVSZWYuZm9nIGFzIFRIUkVFLkZvZ0V4cDI7XG4gICAgZm9nLmNvbG9yLmxlcnAodGhpcy50YXJnZXRGb2dDb2xvciwgbGVycFJhdGUpO1xuICAgIGZvZy5kZW5zaXR5ID0gVEhSRUUuTWF0aFV0aWxzLmxlcnAoZm9nLmRlbnNpdHksIHRoaXMudGFyZ2V0Rm9nRGVuc2l0eSwgbGVycFJhdGUpO1xuICAgIGlmICh0aGlzLnNjZW5lUmVmLmJhY2tncm91bmQgaW5zdGFuY2VvZiBUSFJFRS5Db2xvcikge1xuICAgICAgdGhpcy5zY2VuZVJlZi5iYWNrZ3JvdW5kLmNvcHkoZm9nLmNvbG9yKTtcbiAgICB9XG4gICAgdGhpcy5oZW1pTGlnaHQuY29sb3IubGVycCh0aGlzLnRhcmdldEhlbWlTa3ksIGxlcnBSYXRlKTtcbiAgICB0aGlzLmhlbWlMaWdodC5ncm91bmRDb2xvci5sZXJwKHRoaXMudGFyZ2V0SGVtaUdyb3VuZCwgbGVycFJhdGUpO1xuICAgIHRoaXMuaGVtaUxpZ2h0LmludGVuc2l0eSA9IFRIUkVFLk1hdGhVdGlscy5sZXJwKHRoaXMuaGVtaUxpZ2h0LmludGVuc2l0eSwgdGhpcy50YXJnZXRIZW1pSW50LCBsZXJwUmF0ZSk7XG4gICAgdGhpcy5kaXJMaWdodC5jb2xvci5sZXJwKHRoaXMudGFyZ2V0RGlyQ29sb3IsIGxlcnBSYXRlKTtcbiAgICB0aGlzLmRpckxpZ2h0LmludGVuc2l0eSA9IFRIUkVFLk1hdGhVdGlscy5sZXJwKHRoaXMuZGlyTGlnaHQuaW50ZW5zaXR5LCB0aGlzLnRhcmdldERpckludCwgbGVycFJhdGUpO1xuICAgIHRoaXMuaW50ZXJpb3JMaWdodC5jb2xvci5sZXJwKHRoaXMudGFyZ2V0SW50ZXJpb3JDb2xvciwgbGVycFJhdGUpO1xuICAgIHRoaXMuaW50ZXJpb3JMaWdodC5pbnRlbnNpdHkgPSBUSFJFRS5NYXRoVXRpbHMubGVycChcbiAgICAgIHRoaXMuaW50ZXJpb3JMaWdodC5pbnRlbnNpdHksXG4gICAgICB0aGlzLnRhcmdldEludGVyaW9ySW50LFxuICAgICAgbGVycFJhdGVcbiAgICApO1xuXG4gICAgY29uc3QgcmFpbk1hdCA9IHRoaXMucmFpblBvaW50cy5tYXRlcmlhbCBhcyBUSFJFRS5Qb2ludHNNYXRlcmlhbDtcbiAgICBjb25zdCB0YXJnZXRSYWluQWxwaGEgPSB0aGlzLmN1cnJlbnRXZWF0aGVyID09PSAncmFpbicgPyAwLjY1IDogMC4wO1xuICAgIHJhaW5NYXQub3BhY2l0eSA9IFRIUkVFLk1hdGhVdGlscy5sZXJwKHJhaW5NYXQub3BhY2l0eSwgdGFyZ2V0UmFpbkFscGhhLCBNYXRoLm1pbigxLCBkdCAqIDMpKTtcbiAgICBpZiAocmFpbk1hdC5vcGFjaXR5ID4gMC4wMikge1xuICAgICAgY29uc3QgcG9zID0gdGhpcy5yYWluUG9zaXRpb25zO1xuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBwb3MubGVuZ3RoOyBpICs9IDMpIHtcbiAgICAgICAgcG9zW2kgKyAxXSAtPSBkdCAqIDE2O1xuICAgICAgICBwb3NbaSArIDJdICs9IG1vdmVaICogMC40NTtcbiAgICAgICAgaWYgKHBvc1tpICsgMV0gPCAwKSB7XG4gICAgICAgICAgcG9zW2kgKyAxXSA9IDguMCArIE1hdGgucmFuZG9tKCkgKiAxLjU7XG4gICAgICAgICAgcG9zW2kgKyAyXSA9IC00OCArIE1hdGgucmFuZG9tKCkgKiA1ODtcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgKHRoaXMucmFpblBvaW50cy5nZW9tZXRyeS5hdHRyaWJ1dGVzLnBvc2l0aW9uIGFzIFRIUkVFLkJ1ZmZlckF0dHJpYnV0ZSkubmVlZHNVcGRhdGUgPSB0cnVlO1xuICAgIH1cbiAgfVxufVxuIiwgImltcG9ydCB0eXBlIHsgR2FtZVN0YXRlU25hcHNob3QsIFdlYXRoZXJUeXBlIH0gZnJvbSAnLi90eXBlcyc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgSHVkQ2FsbGJhY2tzIHtcbiAgb25TdGFydDogKCkgPT4gdm9pZDtcbiAgb25SZXRyeTogKCkgPT4gdm9pZDtcbiAgb25Ub2dnbGVNdXRlOiAoKSA9PiB2b2lkO1xuICBvblRvdWNoU3RlZXI6IChkaXI6IG51bWJlcikgPT4gdm9pZDtcbiAgb25Ub3VjaFR1cmJvOiAoYWN0aXZlOiBib29sZWFuKSA9PiB2b2lkO1xufVxuXG5jb25zdCBXRUFUSEVSX0xBQkVMUzogUmVjb3JkPFdlYXRoZXJUeXBlLCBzdHJpbmc+ID0ge1xuICBzdW5ueTogJ1x1NjY3NFx1MzA4QycsXG4gIHJhaW46ICdcdTk2RTgnLFxuICBkdXNrOiAnXHU1OTE1XHU2NkFFXHUzMDhDJyxcbn07XG5cbmV4cG9ydCBjbGFzcyBSZXRyb0h1ZCB7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxEaXN0cmljdCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdodWQtZGlzdHJpY3QnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxXZWF0aGVyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2h1ZC13ZWF0aGVyJykhO1xuICBwcml2YXRlIHJlYWRvbmx5IGVsV2VhdGhlckRvdCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdodWQtd2VhdGhlci1kb3QnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxQcm9ncmVzc0ZpbGwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLXByb2dyZXNzLWZpbGwnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxEaXN0YW5jZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdodWQtZGlzdGFuY2UnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxOZWVkbGUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLW5lZWRsZScpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFNwZWVkID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2h1ZC1zcGVlZCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFRpbWUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLXRpbWUnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxGdWVsUGN0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2h1ZC1mdWVsLXBjdCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbEZ1ZWxGaWxsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2h1ZC1mdWVsLWZpbGwnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxIZWFsdGhQY3QgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLWhlYWx0aC1wY3QnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxIZWFsdGhGaWxsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2h1ZC1oZWFsdGgtZmlsbCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFdlYXRoZXJCYW5uZXIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnd2VhdGhlci1iYW5uZXInKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxPZmZMYW5lV2FybmluZyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdvZmZsYW5lLXdhcm5pbmcnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxEYW1hZ2VWaWduZXR0ZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdkYW1hZ2UtdmlnbmV0dGUnKSE7XG5cbiAgcHJpdmF0ZSByZWFkb25seSBlbFVpTGF5ZXIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgndWktbGF5ZXInKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxPdmVybGF5VGl0bGUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnb3ZlcmxheS10aXRsZScpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbE92ZXJsYXlSZXN1bHQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnb3ZlcmxheS1yZXN1bHQnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxUaXRsZUJlc3REaXN0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3RpdGxlLWJlc3QtZGlzdCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFJlc3VsdEJhZGdlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Jlc3VsdC1iYWRnZScpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFJlc3VsdFRpdGxlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Jlc3VsdC10aXRsZScpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFJlc3VsdERlc2MgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVzdWx0LWRlc2MnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxSZXNEaXN0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Jlcy1kaXN0JykhO1xuICBwcml2YXRlIHJlYWRvbmx5IGVsUmVzRnVlbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdyZXMtZnVlbCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFJlc1RpbWUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVzLXRpbWUnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxSZXN1bHRCZXN0RGlzdCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdyZXN1bHQtYmVzdC1kaXN0JykhO1xuXG4gIHByaXZhdGUgcmVhZG9ubHkgYnRuU3RhcnQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXN0YXJ0JykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gIHByaXZhdGUgcmVhZG9ubHkgYnRuUmV0cnkgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJldHJ5JykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gIHByaXZhdGUgcmVhZG9ubHkgYnRuTXV0ZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tbXV0ZScpIGFzIEhUTUxCdXR0b25FbGVtZW50O1xuICBwcml2YXRlIHJlYWRvbmx5IGJ0bkxlZnQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWxlZnQnKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcbiAgcHJpdmF0ZSByZWFkb25seSBidG5SaWdodCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcmlnaHQnKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcbiAgcHJpdmF0ZSByZWFkb25seSBidG5UdXJibyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tdHVyYm8nKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcblxuICBwcml2YXRlIHdlYXRoZXJUb2FzdFRpbWVyOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsZWZ0UHJlc3NlZCA9IGZhbHNlO1xuICBwcml2YXRlIHJpZ2h0UHJlc3NlZCA9IGZhbHNlO1xuXG4gIGNvbnN0cnVjdG9yKGNhbGxiYWNrczogSHVkQ2FsbGJhY2tzKSB7XG4gICAgLy8gRGV2aWNlLWF3YXJlIHRvdWNoIGNvcHlcbiAgICBjb25zdCBpc0NvYXJzZSA9IHdpbmRvdy5tYXRjaE1lZGlhPy4oJyhwb2ludGVyOiBjb2Fyc2UpJykubWF0Y2hlcztcbiAgICBpZiAoaXNDb2Fyc2UpIHtcbiAgICAgIGNvbnN0IHN0ZWVySGludCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCd0aXRsZS1zdGVlci1oaW50Jyk7XG4gICAgICBjb25zdCB0dXJib0hpbnQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgndGl0bGUtdHVyYm8taGludCcpO1xuICAgICAgY29uc3QgYnRuVHVyYm9IaW50ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3R1cmJvLWhpbnQnKTtcbiAgICAgIGlmIChzdGVlckhpbnQpIHN0ZWVySGludC50ZXh0Q29udGVudCA9ICdcdTI1QzAgXHUyNUI2IFx1MzBEQ1x1MzBCRlx1MzBGMyAvIFx1MzBDOVx1MzBFOVx1MzBDM1x1MzBCMFx1NjRDRFx1NEY1Qyc7XG4gICAgICBpZiAodHVyYm9IaW50KSB0dXJib0hpbnQudGV4dENvbnRlbnQgPSAnXHUzMEJGXHUzMEZDXHUzMERDXHUzMERDXHUzMEJGXHUzMEYzXHU5NTc3XHU2MkJDXHUzMDU3XHVGRjA4XHU3MUMzXHU2NTk5XHU2RDg4XHU4Q0JCXHVGRjA5JztcbiAgICAgIGlmIChidG5UdXJib0hpbnQpIGJ0blR1cmJvSGludC50ZXh0Q29udGVudCA9ICdcdTk1NzdcdTYyQkNcdTMwNTdcdTMwNjdcdTUyQTBcdTkwMUYnO1xuICAgIH1cblxuICAgIHRoaXMuYnRuU3RhcnQuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiBjYWxsYmFja3Mub25TdGFydCgpKTtcbiAgICB0aGlzLmJ0blJldHJ5LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gY2FsbGJhY2tzLm9uUmV0cnkoKSk7XG4gICAgdGhpcy5idG5NdXRlLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4gY2FsbGJhY2tzLm9uVG9nZ2xlTXV0ZSgpKTtcblxuICAgIGNvbnN0IHN5bmNUb3VjaFN0ZWVyID0gKCkgPT4ge1xuICAgICAgY29uc3QgZGlyID0gKHRoaXMucmlnaHRQcmVzc2VkID8gMSA6IDApIC0gKHRoaXMubGVmdFByZXNzZWQgPyAxIDogMCk7XG4gICAgICB0aGlzLmJ0bkxlZnQuY2xhc3NMaXN0LnRvZ2dsZSgnYWN0aXZlJywgdGhpcy5sZWZ0UHJlc3NlZCk7XG4gICAgICB0aGlzLmJ0blJpZ2h0LmNsYXNzTGlzdC50b2dnbGUoJ2FjdGl2ZScsIHRoaXMucmlnaHRQcmVzc2VkKTtcbiAgICAgIGNhbGxiYWNrcy5vblRvdWNoU3RlZXIoZGlyKTtcbiAgICB9O1xuXG4gICAgY29uc3QgYmluZEhvbGQgPSAoZWw6IEhUTUxFbGVtZW50LCBvbkNoYW5nZTogKGRvd246IGJvb2xlYW4pID0+IHZvaWQpID0+IHtcbiAgICAgIGVsLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgKGUpID0+IHtcbiAgICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgICBlbC5zZXRQb2ludGVyQ2FwdHVyZT8uKGUucG9pbnRlcklkKTtcbiAgICAgICAgb25DaGFuZ2UodHJ1ZSk7XG4gICAgICB9KTtcbiAgICAgIGNvbnN0IHJlbGVhc2UgPSAoZTogUG9pbnRlckV2ZW50KSA9PiB7XG4gICAgICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgICAgICAgb25DaGFuZ2UoZmFsc2UpO1xuICAgICAgfTtcbiAgICAgIGVsLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJ1cCcsIHJlbGVhc2UpO1xuICAgICAgZWwuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmNhbmNlbCcsIHJlbGVhc2UpO1xuICAgICAgZWwuYWRkRXZlbnRMaXN0ZW5lcignbG9zdHBvaW50ZXJjYXB0dXJlJywgKCkgPT4gb25DaGFuZ2UoZmFsc2UpKTtcbiAgICB9O1xuXG4gICAgYmluZEhvbGQodGhpcy5idG5MZWZ0LCAoZG93bikgPT4ge1xuICAgICAgdGhpcy5sZWZ0UHJlc3NlZCA9IGRvd247XG4gICAgICBzeW5jVG91Y2hTdGVlcigpO1xuICAgIH0pO1xuICAgIGJpbmRIb2xkKHRoaXMuYnRuUmlnaHQsIChkb3duKSA9PiB7XG4gICAgICB0aGlzLnJpZ2h0UHJlc3NlZCA9IGRvd247XG4gICAgICBzeW5jVG91Y2hTdGVlcigpO1xuICAgIH0pO1xuICAgIGJpbmRIb2xkKHRoaXMuYnRuVHVyYm8sIChkb3duKSA9PiB7XG4gICAgICBjYWxsYmFja3Mub25Ub3VjaFR1cmJvKGRvd24pO1xuICAgIH0pO1xuICB9XG5cbiAgcHVibGljIHNob3dXZWF0aGVyQmFubmVyKHdlYXRoZXI6IFdlYXRoZXJUeXBlKTogdm9pZCB7XG4gICAgY29uc3QgbGFiZWwgPSBXRUFUSEVSX0xBQkVMU1t3ZWF0aGVyXTtcbiAgICB0aGlzLmVsV2VhdGhlckJhbm5lci50ZXh0Q29udGVudCA9IGBcdTU5MjlcdTUwMTlcdTU5MDlcdTUzMTZcdUZGMUEke2xhYmVsfWA7XG4gICAgdGhpcy5lbFdlYXRoZXJCYW5uZXIuY2xhc3NMaXN0LmFkZCgnc2hvdycpO1xuICAgIGlmICh0aGlzLndlYXRoZXJUb2FzdFRpbWVyICE9PSBudWxsKSB7XG4gICAgICB3aW5kb3cuY2xlYXJUaW1lb3V0KHRoaXMud2VhdGhlclRvYXN0VGltZXIpO1xuICAgIH1cbiAgICB0aGlzLndlYXRoZXJUb2FzdFRpbWVyID0gd2luZG93LnNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgdGhpcy5lbFdlYXRoZXJCYW5uZXIuY2xhc3NMaXN0LnJlbW92ZSgnc2hvdycpO1xuICAgICAgdGhpcy53ZWF0aGVyVG9hc3RUaW1lciA9IG51bGw7XG4gICAgfSwgMjQwMCk7XG4gIH1cblxuICBwdWJsaWMgc3luYyhzdGF0ZTogR2FtZVN0YXRlU25hcHNob3QpOiB2b2lkIHtcbiAgICAvLyBUb3AgYmFyXG4gICAgdGhpcy5lbERpc3RyaWN0LnRleHRDb250ZW50ID0gc3RhdGUuZGlzdHJpY3Q7XG4gICAgdGhpcy5lbFdlYXRoZXIudGV4dENvbnRlbnQgPSBXRUFUSEVSX0xBQkVMU1tzdGF0ZS53ZWF0aGVyXTtcbiAgICB0aGlzLmVsV2VhdGhlckRvdC5jbGFzc05hbWUgPSBgbGFtcC1kb3QgJHtzdGF0ZS53ZWF0aGVyfWA7XG5cbiAgICBjb25zdCBwY3QgPSBNYXRoLm1pbigxMDAsIE1hdGgubWF4KDAsIChzdGF0ZS5kaXN0YW5jZSAvIHN0YXRlLmdvYWxEaXN0YW5jZSkgKiAxMDApKTtcbiAgICB0aGlzLmVsUHJvZ3Jlc3NGaWxsLnN0eWxlLndpZHRoID0gYCR7cGN0LnRvRml4ZWQoMSl9JWA7XG4gICAgdGhpcy5lbERpc3RhbmNlLnRleHRDb250ZW50ID0gYCR7TWF0aC5mbG9vcihzdGF0ZS5kaXN0YW5jZSl9IC8gJHtzdGF0ZS5nb2FsRGlzdGFuY2V9bWA7XG5cbiAgICAvLyBTcGVlZG9tZXRlciBuZWVkbGUgKC03MiBkZWcgYXQgMCBrbS9oIHRvICs3MiBkZWcgYXQgMTIwIGttL2gpXG4gICAgY29uc3Qgc3BlZWRSYXRpbyA9IE1hdGgubWluKDEsIE1hdGgubWF4KDAsIHN0YXRlLnNwZWVkS21oIC8gMTIwKSk7XG4gICAgY29uc3QgZGVnID0gLTcyICsgc3BlZWRSYXRpbyAqIDE0NDtcbiAgICB0aGlzLmVsTmVlZGxlLnN0eWxlLnRyYW5zZm9ybSA9IGB0cmFuc2xhdGVYKC01MCUpIHJvdGF0ZSgke2RlZy50b0ZpeGVkKDEpfWRlZylgO1xuICAgIHRoaXMuZWxTcGVlZC50ZXh0Q29udGVudCA9IGAke01hdGgucm91bmQoc3RhdGUuc3BlZWRLbWgpfWA7XG5cbiAgICAvLyBUaW1lclxuICAgIHRoaXMuZWxUaW1lLnRleHRDb250ZW50ID0gc3RhdGUudGltZVJlbWFpbmluZy50b0ZpeGVkKDEpO1xuICAgIHRoaXMuZWxUaW1lLmNsYXNzTGlzdC50b2dnbGUoJ3dhcm4nLCBzdGF0ZS50aW1lUmVtYWluaW5nIDw9IDEyICYmIHN0YXRlLnNjcmVlbiA9PT0gJ3BsYXlpbmcnKTtcblxuICAgIC8vIEZ1ZWxcbiAgICBjb25zdCBmdWVsQ2xhbXBlZCA9IE1hdGgubWF4KDAsIE1hdGgubWluKDEwMCwgc3RhdGUuZnVlbCkpO1xuICAgIHRoaXMuZWxGdWVsUGN0LnRleHRDb250ZW50ID0gYCR7TWF0aC5jZWlsKGZ1ZWxDbGFtcGVkKX0lYDtcbiAgICB0aGlzLmVsRnVlbEZpbGwuc3R5bGUud2lkdGggPSBgJHtmdWVsQ2xhbXBlZC50b0ZpeGVkKDEpfSVgO1xuICAgIHRoaXMuZWxGdWVsRmlsbC5jbGFzc0xpc3QudG9nZ2xlKCdsb3cnLCBmdWVsQ2xhbXBlZCA8PSAyMik7XG5cbiAgICAvLyBEdXJhYmlsaXR5IC8gSGVhbHRoXG4gICAgY29uc3QgaGVhbHRoQ2xhbXBlZCA9IE1hdGgubWF4KDAsIE1hdGgubWluKHN0YXRlLm1heEhlYWx0aCwgc3RhdGUuaGVhbHRoKSk7XG4gICAgY29uc3QgaGVhbHRoUGN0ID0gKGhlYWx0aENsYW1wZWQgLyBzdGF0ZS5tYXhIZWFsdGgpICogMTAwO1xuICAgIHRoaXMuZWxIZWFsdGhQY3QudGV4dENvbnRlbnQgPSBgJHtNYXRoLmNlaWwoaGVhbHRoUGN0KX0lYDtcbiAgICB0aGlzLmVsSGVhbHRoRmlsbC5zdHlsZS53aWR0aCA9IGAke2hlYWx0aFBjdC50b0ZpeGVkKDEpfSVgO1xuICAgIHRoaXMuZWxIZWFsdGhGaWxsLmNsYXNzTGlzdC50b2dnbGUoJ2xvdycsIGhlYWx0aFBjdCA8PSAzMCB8fCBzdGF0ZS5vZmZMYW5lKTtcblxuICAgIC8vIE9mZi1sYW5lIHdhcm5pbmcgYmFubmVyICYgcmVkIGRhbWFnZSB2aWduZXR0ZVxuICAgIGNvbnN0IHNob3dEYW1hZ2UgPSBzdGF0ZS5vZmZMYW5lICYmIHN0YXRlLnNjcmVlbiA9PT0gJ3BsYXlpbmcnO1xuICAgIHRoaXMuZWxPZmZMYW5lV2FybmluZy5jbGFzc0xpc3QudG9nZ2xlKCdzaG93Jywgc2hvd0RhbWFnZSk7XG4gICAgdGhpcy5lbERhbWFnZVZpZ25ldHRlLmNsYXNzTGlzdC50b2dnbGUoJ2FjdGl2ZScsIHNob3dEYW1hZ2UpO1xuXG4gICAgLy8gVHVyYm8gJiBNdXRlIGluZGljYXRvcnNcbiAgICB0aGlzLmJ0blR1cmJvLmNsYXNzTGlzdC50b2dnbGUoJ2FjdGl2ZScsIHN0YXRlLnR1cmJvQWN0aXZlKTtcbiAgICB0aGlzLmJ0bk11dGUudGV4dENvbnRlbnQgPSBzdGF0ZS5tdXRlZCA/ICdcdTk3RjNPRkYnIDogJ1x1OTdGM09OJztcblxuICAgIC8vIEJlc3QgZGlzdGFuY2UgbGFiZWxzXG4gICAgdGhpcy5lbFRpdGxlQmVzdERpc3QudGV4dENvbnRlbnQgPSBgXHU2NzAwXHU5NTc3XHU4RDcwXHU4ODRDXHU4REREXHU5NkUyXHVGRjFBJHtzdGF0ZS5iZXN0RGlzdGFuY2UudG9Mb2NhbGVTdHJpbmcoKX1tYDtcbiAgICB0aGlzLmVsUmVzdWx0QmVzdERpc3QudGV4dENvbnRlbnQgPSBgXHU2NzAwXHU5NTc3XHU4RDcwXHU4ODRDXHU4REREXHU5NkUyXHVGRjFBJHtzdGF0ZS5iZXN0RGlzdGFuY2UudG9Mb2NhbGVTdHJpbmcoKX1tYDtcblxuICAgIC8vIE92ZXJsYXlzICYgZ2FtZXBsYXkgSFVEIHZpc2liaWxpdHlcbiAgICB0aGlzLmVsVWlMYXllci5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBzdGF0ZS5zY3JlZW4gIT09ICdwbGF5aW5nJyk7XG4gICAgdGhpcy5lbE92ZXJsYXlUaXRsZS5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBzdGF0ZS5zY3JlZW4gIT09ICd0aXRsZScpO1xuICAgIHRoaXMuZWxPdmVybGF5UmVzdWx0LmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIHN0YXRlLnNjcmVlbiAhPT0gJ2dhbWVvdmVyJyk7XG5cbiAgICBpZiAoc3RhdGUuc2NyZWVuID09PSAnZ2FtZW92ZXInKSB7XG4gICAgICBpZiAoc3RhdGUuZW5kUmVhc29uID09PSAnZ29hbCcpIHtcbiAgICAgICAgdGhpcy5lbFJlc3VsdEJhZGdlLnRleHRDb250ZW50ID0gJ1x1MzBDOVx1MzBFOVx1MzBBNFx1MzBENlx1NUI4Q1x1OEQ3MFx1RkYwMSc7XG4gICAgICAgIHRoaXMuZWxSZXN1bHRUaXRsZS50ZXh0Q29udGVudCA9ICdcdTc2RUVcdTc2ODRcdTU3MzBcdTUyMzBcdTc3NDBcdUZGMDEnO1xuICAgICAgICB0aGlzLmVsUmVzdWx0RGVzYy50ZXh0Q29udGVudCA9ICdcdTg5OEJcdTRFOEJcdTMwNkFcdTMwQ0ZcdTMwRjNcdTMwQzlcdTMwRUJcdTMwNTVcdTMwNzBcdTMwNERcdTMwNjdcdTg4NTdcdTMwNkVcdTc2RUVcdTc2ODRcdTU3MzBcdTMwNkJcdTUyMzBcdTc3NDBcdTMwNTdcdTMwN0VcdTMwNTdcdTMwNUZcdUZGMDEnO1xuICAgICAgfSBlbHNlIGlmIChzdGF0ZS5lbmRSZWFzb24gPT09ICdkYW1hZ2UnKSB7XG4gICAgICAgIHRoaXMuZWxSZXN1bHRCYWRnZS50ZXh0Q29udGVudCA9ICdcdTMwQjJcdTMwRkNcdTMwRTBcdTMwQUFcdTMwRkNcdTMwRDBcdTMwRkMnO1xuICAgICAgICB0aGlzLmVsUmVzdWx0VGl0bGUudGV4dENvbnRlbnQgPSAnXHUzMEIzXHUzMEZDXHUzMEI5XHUzMEEyXHUzMEE2XHUzMEM4XHU1OTI3XHU3ODM0XHVGRjAxJztcbiAgICAgICAgdGhpcy5lbFJlc3VsdERlc2MudGV4dENvbnRlbnQgPSAnXHU4RUNBXHU3RERBXHUzMDkyXHUzMDZGXHUzMDdGXHU1MUZBXHUzMDU3XHUzMDU5XHUzMDRFXHUzMDY2XHU4RUNBXHUzMDRDXHU2NTQ1XHU5NjlDXHUzMDU3XHUzMDY2XHUzMDU3XHUzMDdFXHUzMDQ0XHUzMDdFXHUzMDU3XHUzMDVGXHUzMDAyJztcbiAgICAgIH0gZWxzZSBpZiAoc3RhdGUuZW5kUmVhc29uID09PSAnZnVlbCcpIHtcbiAgICAgICAgdGhpcy5lbFJlc3VsdEJhZGdlLnRleHRDb250ZW50ID0gJ1x1MzBCMlx1MzBGQ1x1MzBFMFx1MzBBQVx1MzBGQ1x1MzBEMFx1MzBGQyc7XG4gICAgICAgIHRoaXMuZWxSZXN1bHRUaXRsZS50ZXh0Q29udGVudCA9ICdcdTMwQUNcdTMwQjlcdTZCMjBcdUZGMDEnO1xuICAgICAgICB0aGlzLmVsUmVzdWx0RGVzYy50ZXh0Q29udGVudCA9ICdcdTMwQkZcdTMwRkNcdTMwRENcdTMwOTJcdTRGN0ZcdTMwNDRcdTMwNTlcdTMwNEVcdTMwNjZcdTcxQzNcdTY1OTlcdTMwNENcdTdBN0FcdTMwNkJcdTMwNkFcdTMwNjNcdTMwNjZcdTMwNTdcdTMwN0VcdTMwNDRcdTMwN0VcdTMwNTdcdTMwNUZcdTMwMDInO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5lbFJlc3VsdEJhZGdlLnRleHRDb250ZW50ID0gJ1x1MzBCMlx1MzBGQ1x1MzBFMFx1MzBBQVx1MzBGQ1x1MzBEMFx1MzBGQyc7XG4gICAgICAgIHRoaXMuZWxSZXN1bHRUaXRsZS50ZXh0Q29udGVudCA9ICdcdTMwQkZcdTMwQTRcdTMwRTBcdTMwQTJcdTMwQzNcdTMwRDdcdUZGMDEnO1xuICAgICAgICB0aGlzLmVsUmVzdWx0RGVzYy50ZXh0Q29udGVudCA9ICdcdTUyMzZcdTk2NTBcdTY2NDJcdTk1OTNcdTUxODVcdTMwNkJcdTc2RUVcdTc2ODRcdTU3MzBcdTMwNzhcdTUyMzBcdTc3NDBcdTMwNjdcdTMwNERcdTMwN0VcdTMwNUJcdTMwOTNcdTMwNjdcdTMwNTdcdTMwNUZcdTMwMDInO1xuICAgICAgfVxuICAgICAgdGhpcy5lbFJlc0Rpc3QudGV4dENvbnRlbnQgPSBgJHtNYXRoLmZsb29yKHN0YXRlLmRpc3RhbmNlKS50b0xvY2FsZVN0cmluZygpfW1gO1xuICAgICAgdGhpcy5lbFJlc0Z1ZWwudGV4dENvbnRlbnQgPSBgJHtNYXRoLmNlaWwoZnVlbENsYW1wZWQpfSVgO1xuICAgICAgdGhpcy5lbFJlc1RpbWUudGV4dENvbnRlbnQgPSBgJHtzdGF0ZS50aW1lUmVtYWluaW5nLnRvRml4ZWQoMSl9c2A7XG4gICAgfVxuICB9XG59XG4iXSwKICAibWFwcGluZ3MiOiAiO0FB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
