import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { EndReason, GameStateSnapshot, SaveRecord, ScreenState, WeatherType } from './types';
import { loadRecords, saveRecords } from './platform';
import { RetroAudio } from './audio';
import { buildCabinet, type CabinetRig } from './cabinet';
import { KyotoDioramaWorld, ROAD_HALF_WIDTH, type LoadedModels } from './world';
import { evaluateLaneStatus, sampleTrack } from './track';
import { RetroHud } from './hud';

const GOAL_DISTANCE = 1200;
const TIME_LIMIT = 65.0;
const MAX_HEALTH = 100;
const BASE_SPEED = 20.0; // m/s (~60 km/h display)
const TURBO_SPEED = 35.0; // m/s (~105 km/h display)
const OFF_LANE_DAMAGE_PER_SEC = 26; // HP/sec when outside the 2 lanes
const NORMAL_FUEL_BURN = 0.65; // % per second
const TURBO_FUEL_BURN = 7.8; // % per second

const DISTRICTS: Array<{ from: number; name: string }> = [
  { from: 0, name: '商店街通り' },
  { from: 320, name: '駅前大通り' },
  { from: 660, name: '住宅街コース' },
  { from: 960, name: '中央ゴール前' },
];

const WEATHER_LAMP_COLORS: Record<WeatherType, number> = {
  sunny: 0xffd044,
  rain: 0x4cc3ff,
  dusk: 0xff6e30,
};

async function main(): Promise<void> {
  const container = document.getElementById('game-container')!;
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

  // Renderer
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd6c39c);

  // Fixed overhead/angled-down cabinet perspective camera
  const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.5, 120);
  const baseCamPos = new THREE.Vector3(0, 12.8, 18.6);
  const baseCamLook = new THREE.Vector3(0, 1.2, -1.6);

  const handleResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.fov = camera.aspect < 1.05 ? 56 : 44;
    camera.updateProjectionMatrix();
  };
  handleResize();
  window.addEventListener('resize', handleResize);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
  });

  // Load cabinet enamel texture and GLB models in parallel (no obstacles)
  const texLoader = new THREE.TextureLoader();
  const gltfLoader = new GLTFLoader();

  const loadTex = (url: string, isColor: boolean): Promise<THREE.Texture> =>
    new Promise((resolve, reject) => {
      texLoader.load(
        url,
        (t) => {
          if (isColor) t.colorSpace = THREE.SRGBColorSpace;
          resolve(t);
        },
        undefined,
        reject
      );
    });

  const loadGlb = (url: string): Promise<THREE.Object3D> =>
    new Promise((resolve, reject) => {
      gltfLoader.load(url, (g) => resolve(g.scene), undefined, reject);
    });

  const [enamelTex, car, steeringWheel, townHouse, townShop, streetTree, streetLamp] = await Promise.all([
    loadTex('assets/textures/cabinet_enamel.png', true),
    loadGlb('assets/models/retro_car.glb'),
    loadGlb('assets/models/steering_wheel.glb'),
    loadGlb('assets/models/town_house.glb'),
    loadGlb('assets/models/town_shop.glb'),
    loadGlb('assets/models/street_tree.glb'),
    loadGlb('assets/models/street_lamp.glb'),
  ]);

  const models: LoadedModels = {
    car,
    steeringWheel,
    townHouse,
    townShop,
    streetTree,
    streetLamp,
  };

  const cabinet: CabinetRig = buildCabinet(enamelTex, models.steeringWheel);
  scene.add(cabinet.group);

  const world = new KyotoDioramaWorld(scene, models);
  const audio = new RetroAudio();

  // Persistent record hydration (non-blocking)
  let records: SaveRecord = { bestDistance: 0, bestTimeSec: null, clears: 0 };
  void loadRecords().then((r) => {
    records = r;
    state.bestDistance = r.bestDistance;
  });

  // Simulation state
  let screen: ScreenState = 'title';
  let paused = false;
  let distance = 0;
  let demoDistance = 12;
  let timeRemaining = TIME_LIMIT;
  let fuel = 100;
  let health = MAX_HEALTH;
  let offLane = false;
  let nearestLane: 0 | 1 = 0;
  let currentSpeed = BASE_SPEED;
  let playerX = 0;
  let steerVisual = 0;
  let weather: WeatherType = 'sunny';
  let nextWeatherIn = 14.5;
  let endReason: EndReason = 'none';
  let shakeTimer = 0;
  let lowFuelBeepTimer = 0;
  let damageSfxTimer = 0;
  let wasTurboActive = false;
  let elapsedSimTime = 0;

  // Input state
  const keys = new Set<string>();
  let touchSteer = 0;
  let touchTurbo = false;
  let pointerDragSteer = 0;
  let draggingCanvas = false;
  let dragStartX = 0;

  const state: GameStateSnapshot = {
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
    player: { x: 0, lane: 0, steer: 0 },
  };

  function getDistrict(dist: number): string {
    let name = DISTRICTS[0].name;
    for (const d of DISTRICTS) {
      if (dist >= d.from) name = d.name;
    }
    return name;
  }

  function applyWeather(next: WeatherType, announce: boolean): void {
    weather = next;
    world.setWeather(next, !announce);
    cabinet.setWeatherLamp(WEATHER_LAMP_COLORS[next]);
    if (announce) {
      audio.playSfx('weather', 0.85);
      hud.showWeatherBanner(next);
    }
  }

  function syncSnapshot(): void {
    state.screen = screen;
    state.score = Math.floor(distance);
    state.lives = endReason === 'none' ? 1 : 0;
    state.health = Math.max(0, Math.round(health * 10) / 10);
    state.maxHealth = MAX_HEALTH;
    state.offLane = offLane && screen === 'playing';
    state.distance = Math.round(distance * 10) / 10;
    state.timeRemaining = Math.max(0, Math.round(timeRemaining * 10) / 10);
    state.fuel = Math.max(0, Math.round(fuel * 10) / 10);
    state.speedKmh = screen === 'playing' ? Math.round(currentSpeed * 3.0) : 0;
    state.turboActive = wasTurboActive && screen === 'playing';
    state.weather = weather;
    state.district = getDistrict(distance);
    state.endReason = endReason;
    state.bestDistance = records.bestDistance;
    state.muted = audio.isMuted();
    state.player.x = Math.round(playerX * 100) / 100;
    state.player.lane = nearestLane;
    state.player.steer = Math.round(steerVisual * 100) / 100;
  }

  function startGame(): void {
    audio.unlock();
    audio.playSfx('click', 0.9);
    audio.setBgmPlaying(true);

    screen = 'playing';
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
    endReason = 'none';
    shakeTimer = 0;
    lowFuelBeepTimer = 0;
    damageSfxTimer = 0;
    wasTurboActive = false;
    nextWeatherIn = 13 + Math.random() * 5;

    world.reset();
    applyWeather('sunny', false);
    syncSnapshot();
    hud.sync(state);
  }

  function finishGame(reason: EndReason): void {
    if (screen === 'gameover') return;
    screen = 'gameover';
    endReason = reason;
    offLane = false;
    wasTurboActive = false;
    audio.setBgmPlaying(false);
    audio.updateEngine(0, false, false);

    if (reason === 'goal') {
      audio.playSfx('goal', 1.0);
      records.clears += 1;
      const runTime = Math.round((TIME_LIMIT - timeRemaining) * 10) / 10;
      if (records.bestTimeSec === null || runTime < records.bestTimeSec) {
        records.bestTimeSec = runTime;
      }
    } else {
      audio.playSfx('gameover', 0.95);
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
    },
  });

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);
    if ((e.code === 'Enter' || e.code === 'Space') && screen === 'title') {
      startGame();
    } else if (e.code === 'KeyR' && screen === 'gameover') {
      startGame();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // Direct canvas pointer-drag steering for intuitive touch/mouse control
  canvas.addEventListener('pointerdown', (e) => {
    if (screen !== 'playing') return;
    draggingCanvas = true;
    dragStartX = e.clientX;
    pointerDragSteer = 0;
  });

  window.addEventListener('pointermove', (e) => {
    if (!draggingCanvas || screen !== 'playing') return;
    const dx = e.clientX - dragStartX;
    pointerDragSteer = THREE.MathUtils.clamp(dx / 55, -1, 1);
  });

  window.addEventListener('pointerup', () => {
    draggingCanvas = false;
    pointerDragSteer = 0;
  });

  // Poll hardware gamepad if connected
  function readGamepad(): { steer: number; turbo: boolean } {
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

  function stepSimulation(dt: number): void {
    elapsedSimTime += dt;

    if (screen !== 'playing') {
      // Attract mode: smoothly follow the winding 2-lane belt, switching lanes at intersections!
      const idleSpeed = 10.5;
      demoDistance += idleSpeed * dt;
      const track = sampleTrack(demoDistance);
      const useRightLane = Math.floor(demoDistance / 30) % 2 === 1;
      const targetX = useRightLane ? track.rightCenter : track.leftCenter;
      const prevX = playerX;
      playerX = THREE.MathUtils.lerp(playerX, targetX, Math.min(1, dt * 6));
      const demoSteer = THREE.MathUtils.clamp((playerX - prevX) / Math.max(dt * 4, 0.01), -0.8, 0.8);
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

    // Gather steering & turbo inputs
    const gp = readGamepad();
    const keySteer =
      (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) -
      (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
    const steerInput = THREE.MathUtils.clamp(
      keySteer !== 0
        ? keySteer
        : touchSteer !== 0
        ? touchSteer
        : Math.abs(pointerDragSteer) > 0.05
        ? pointerDragSteer
        : gp.steer,
      -1,
      1
    );

    const turboPressed =
      keys.has('Space') || keys.has('ArrowUp') || keys.has('KeyW') || touchTurbo || gp.turbo;
    const turboActive = turboPressed && fuel > 0;

    if (turboActive && !wasTurboActive) {
      audio.playSfx('turbo', 0.8);
    }
    wasTurboActive = turboActive;

    // Responsive steering tuned to track the winding 2-lane curves cleanly
    const baseSteerSpeed = weather === 'rain' ? 8.2 : 9.4;
    const steerSpeed = turboActive ? baseSteerSpeed * 1.15 : baseSteerSpeed;
    playerX = THREE.MathUtils.clamp(
      playerX + steerInput * steerSpeed * dt,
      -ROAD_HALF_WIDTH + 0.48,
      ROAD_HALF_WIDTH - 0.48
    );
    steerVisual = THREE.MathUtils.lerp(steerVisual, steerInput, Math.min(1, dt * 12));
    cabinet.setSteering(steerVisual * 1.15);
    cabinet.setTurboLamp(turboActive);

    // Evaluate whether the car is inside either of the 2 valid lanes
    const laneEval = evaluateLaneStatus(distance, playerX);
    offLane = !laneEval.onLane;
    nearestLane = laneEval.nearestLane;

    // Speed & acceleration (off-lane drags speed slightly so going off-track feels tactile)
    const rawTargetSpeed = turboActive ? TURBO_SPEED : BASE_SPEED;
    const targetSpeed = offLane ? rawTargetSpeed * 0.78 : rawTargetSpeed;
    const accelRate = currentSpeed < targetSpeed ? 2.8 : 4.5;
    currentSpeed = THREE.MathUtils.lerp(currentSpeed, targetSpeed, Math.min(1, dt * accelRate));

    // Distance, timer, and fuel consumption
    const deltaDist = currentSpeed * dt;
    distance += deltaDist;
    timeRemaining -= dt;

    const burnRate = turboActive ? TURBO_FUEL_BURN : NORMAL_FUEL_BURN;
    fuel = Math.max(0, fuel - burnRate * dt);

    // Off-lane durability damage & audiovisual warning
    if (offLane) {
      health = Math.max(0, health - OFF_LANE_DAMAGE_PER_SEC * dt);
      shakeTimer = Math.max(shakeTimer, 0.14);
      damageSfxTimer -= dt;
      if (damageSfxTimer <= 0) {
        audio.playSfx('crash', 0.78);
        navigator.vibrate?.(18);
        damageSfxTimer = 0.36;
      }
    } else {
      damageSfxTimer = Math.min(damageSfxTimer, 0.05);
    }

    // Low fuel or critical health warning lamp
    const isLowFuel = fuel <= 22 && fuel > 0;
    cabinet.setFuelWarning(isLowFuel || offLane, elapsedSimTime);
    if (isLowFuel) {
      lowFuelBeepTimer -= dt;
      if (lowFuelBeepTimer <= 0) {
        audio.playSfx('low_fuel', 0.65);
        lowFuelBeepTimer = 1.15;
      }
    }

    // Dynamic random weather cycle
    nextWeatherIn -= dt;
    if (nextWeatherIn <= 0) {
      const options: WeatherType[] = (['sunny', 'rain', 'dusk'] as WeatherType[]).filter(
        (w) => w !== weather
      );
      const next = options[Math.floor(Math.random() * options.length)];
      applyWeather(next, true);
      nextWeatherIn = 14 + Math.random() * 6;
    }

    // Timers
    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);

    // Update diorama world (no obstacles)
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

    // Update engine audio pitch
    const speedRatio = THREE.MathUtils.clamp((currentSpeed - 8) / (TURBO_SPEED - 8), 0, 1);
    audio.updateEngine(speedRatio, turboActive, true);

    // Check win / loss conditions
    if (health <= 0) {
      health = 0;
      finishGame('damage');
      return;
    }
    if (distance >= GOAL_DISTANCE) {
      distance = GOAL_DISTANCE;
      finishGame('goal');
      return;
    }
    if (fuel <= 0) {
      fuel = 0;
      finishGame('fuel');
      return;
    }
    if (timeRemaining <= 0) {
      timeRemaining = 0;
      finishGame('time');
      return;
    }

    syncSnapshot();
    hud.sync(state);
  }

  // Expose deterministic playtest / debug handle on window.game
  window.game = {
    state,
    sim(seconds: number) {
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
    setWeather(w: WeatherType) {
      applyWeather(w, true);
      syncSnapshot();
      hud.sync(state);
    },
    setFuel(f: number) {
      fuel = Math.max(0, Math.min(100, f));
      syncSnapshot();
      hud.sync(state);
    },
    setHealth(h: number) {
      health = Math.max(0, Math.min(MAX_HEALTH, h));
      syncSnapshot();
      hud.sync(state);
    },
    setDistance(d: number) {
      distance = Math.max(0, Math.min(GOAL_DISTANCE, d));
      syncSnapshot();
      hud.sync(state);
    },
    setPlayerX(x: number) {
      playerX = THREE.MathUtils.clamp(x, -ROAD_HALF_WIDTH + 0.48, ROAD_HALF_WIDTH - 0.48);
      syncSnapshot();
      hud.sync(state);
    },
  };

  // Initial HUD sync
  syncSnapshot();
  hud.sync(state);

  // Main animation loop with THREE.Timer
  const timer = new THREE.Timer();
  function animate(time?: number): void {
    requestAnimationFrame(animate);
    timer.update(time);
    const dt = Math.min(timer.getDelta(), 0.05);

    if (!paused) {
      stepSimulation(dt);
    }

    // Camera framing + mechanical cabinet shake on off-lane rumble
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
  console.error('Failed to initialize Retro Mini Drive:', err);
});
