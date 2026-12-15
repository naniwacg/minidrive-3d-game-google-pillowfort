import * as THREE from 'three';
import { BELT_WIDTH } from './track';

export interface CabinetRig {
  group: THREE.Group;
  steeringPivot: THREE.Group;
  turboLampMat: THREE.MeshStandardMaterial;
  fuelLampMat: THREE.MeshStandardMaterial;
  weatherLampMat: THREE.MeshStandardMaterial;
  setSteering(angleRad: number): void;
  setTurboLamp(active: boolean): void;
  setFuelWarning(low: boolean, timeSec: number): void;
  setWeatherLamp(colorHex: number): void;
}

export function buildCabinet(
  enamelTex: THREE.Texture,
  steeringWheelScene: THREE.Object3D
): CabinetRig {
  const group = new THREE.Group();
  group.name = 'RetroCabinet';

  enamelTex.wrapS = THREE.RepeatWrapping;
  enamelTex.wrapT = THREE.RepeatWrapping;
  enamelTex.repeat.set(2, 2);

  // Warm 1958 bright tangerine-orange enameled steel
  const orangeEnamelMat = new THREE.MeshStandardMaterial({
    color: 0xff8c2b,
    roughness: 0.24,
    metalness: 0.18,
    bumpMap: enamelTex,
    bumpScale: 0.03,
  });

  // Warm custard yellow cabinet trim & dashboard plate
  const yellowEnamelMat = new THREE.MeshStandardMaterial({
    color: 0xffd754,
    roughness: 0.22,
    metalness: 0.12,
    bumpMap: enamelTex,
    bumpScale: 0.02,
  });

  // Polished chrome rails & bezels
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe8edf2,
    roughness: 0.12,
    metalness: 0.92,
  });

  // Dark interior diorama casing
  const darkCasingMat = new THREE.MeshStandardMaterial({
    color: 0x26150b,
    roughness: 0.72,
    metalness: 0.15,
  });

  // Lower physical cabinet dashboard console (foreground handle panel only)
  const dashDeck = new THREE.Mesh(new THREE.BoxGeometry(26.0, 2.2, 7.6), orangeEnamelMat);
  dashDeck.position.set(0, 1.65, 10.1);
  dashDeck.rotation.x = 0.22;
  dashDeck.receiveShadow = true;
  group.add(dashDeck);

  // Yellow glossy inset faceplate on the dashboard
  const dashPlate = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.24, 5.4), yellowEnamelMat);
  dashPlate.position.set(0, 2.84, 9.75);
  dashPlate.rotation.x = 0.22;
  group.add(dashPlate);

  // Chrome lip separating the road view from the dashboard deck
  const dashChromeLip = new THREE.Mesh(new THREE.BoxGeometry(26.0, 0.28, 0.42), chromeMat);
  dashChromeLip.position.set(0, 2.25, 6.55);
  group.add(dashChromeLip);

  // Dark inner front housing & mechanical rod slot beneath the dashboard lip
  const frontHousing = new THREE.Mesh(new THREE.BoxGeometry(26.0, 2.1, 0.55), darkCasingMat);
  frontHousing.position.set(0, 1.05, 6.52);
  group.add(frontHousing);

  const rodSlotFrame = new THREE.Mesh(new THREE.BoxGeometry(BELT_WIDTH + 0.2, 0.34, 0.24), chromeMat);
  rodSlotFrame.position.set(0, 0.46, 6.24);
  group.add(rodSlotFrame);

  const rodSlotRecess = new THREE.Mesh(new THREE.BoxGeometry(BELT_WIDTH - 0.2, 0.20, 0.28), darkCasingMat);
  rodSlotRecess.position.set(0, 0.46, 6.21);
  group.add(rodSlotRecess);

  // Dark recessed speaker vents on left and right of dashboard (sitting cleanly atop dashPlate)
  for (const sx of [-6.0, 6.0]) {
    for (let i = 0; i < 4; i++) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 0.16), darkCasingMat);
      slot.position.set(sx, 2.78 + i * 0.11, 8.2 + i * 0.48);
      slot.rotation.x = 0.22;
      group.add(slot);
    }
  }

  // Physical indicator lamps mounted on the 3D dashboard
  const turboLampMat = new THREE.MeshStandardMaterial({
    color: 0xff6a1a,
    emissive: 0xff5a00,
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });
  const fuelLampMat = new THREE.MeshStandardMaterial({
    color: 0xff2b1a,
    emissive: 0xff1e00,
    emissiveIntensity: 0.15,
    roughness: 0.2,
  });
  const weatherLampMat = new THREE.MeshStandardMaterial({
    color: 0xffd044,
    emissive: 0xffc022,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const makeLamp = (x: number, z: number, mat: THREE.MeshStandardMaterial) => {
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.20, 16), chromeMat);
    bezel.position.set(x, 2.95, z);
    bezel.rotation.x = 0.22;
    group.add(bezel);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), mat);
    bulb.position.set(x, 3.06, z - 0.02);
    group.add(bulb);
  };

  makeLamp(-3.4, 8.25, weatherLampMat);
  makeLamp(3.4, 8.25, turboLampMat);
  makeLamp(4.5, 8.45, fuelLampMat);

  // Mechanical steering column & rotating 3D steering wheel clearly visible on the dashboard!
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 1.4, 16), chromeMat);
  column.position.set(0, 2.95, 8.65);
  column.rotation.x = 0.65;
  group.add(column);

  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(0, 3.35, 9.15);
  steeringPivot.rotation.x = 0.65;
  group.add(steeringPivot);

  const wheel = steeringWheelScene.clone();
  wheel.scale.setScalar(1.26);
  wheel.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  steeringPivot.add(wheel);

  // Subtle chrome rivets along the dashboard bezel
  const rivetGeo = new THREE.SphereGeometry(0.09, 8, 6);
  for (const rx of [-7.6, -5.0, 5.0, 7.6]) {
    const rivet = new THREE.Mesh(rivetGeo, chromeMat);
    rivet.position.set(rx, 2.40, 6.62);
    group.add(rivet);
  }

  return {
    group,
    steeringPivot,
    turboLampMat,
    fuelLampMat,
    weatherLampMat,
    setSteering(angleRad: number) {
      // steering_wheel.glb lies in local XZ, so rotating wheel around local Y spins the wheel!
      wheel.rotation.y = -angleRad;
    },
    setTurboLamp(active: boolean) {
      turboLampMat.emissiveIntensity = active ? 3.2 : 0.25;
    },
    setFuelWarning(low: boolean, timeSec: number) {
      if (!low) {
        fuelLampMat.emissiveIntensity = 0.15;
      } else {
        fuelLampMat.emissiveIntensity = Math.sin(timeSec * 14) > 0 ? 3.5 : 0.3;
      }
    },
    setWeatherLamp(colorHex: number) {
      weatherLampMat.color.setHex(colorHex);
      weatherLampMat.emissive.setHex(colorHex);
      weatherLampMat.emissiveIntensity = 1.6;
    },
  };
}
