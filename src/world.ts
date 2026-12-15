import * as THREE from 'three';
import type { WeatherType } from './types';
import {
  BELT_CENTER_Z,
  BELT_LOOP_LENGTH,
  BELT_PLANE_LEN,
  BELT_WIDTH,
  createBeltTextures,
} from './track';

export interface LoadedModels {
  car: THREE.Object3D;
  steeringWheel: THREE.Object3D;
  townHouse: THREE.Object3D;
  townShop: THREE.Object3D;
  streetTree: THREE.Object3D;
  streetLamp: THREE.Object3D;
}

interface SceneryItem {
  mesh: THREE.Object3D;
  z: number;
}

interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

export const ROAD_HALF_WIDTH = BELT_WIDTH * 0.5;
export const CAR_Z = -0.2;

const UP_AXIS = new THREE.Vector3(0, 1, 0);

export class KyotoDioramaWorld {
  public readonly group = new THREE.Group();
  public readonly playerGroup = new THREE.Group();

  private readonly beltColorTex: THREE.CanvasTexture;
  private readonly beltRoughTex: THREE.CanvasTexture;
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly models: LoadedModels;

  private readonly scenery: SceneryItem[] = [];
  private readonly goalArch: THREE.Group;

  // Electro-mechanical pivoting steel rod connecting cabinet front housing to the car
  private readonly rodShaft: THREE.Mesh;
  private readonly rodCollar: THREE.Mesh;
  private readonly rodAnchor = new THREE.Vector3();
  private readonly rodAttach = new THREE.Vector3();
  private readonly rodDir = new THREE.Vector3();
  private readonly rodMid = new THREE.Vector3();

  // Car visual feedback references
  private readonly carMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly carBaseEmissives: THREE.Color[] = [];
  private readonly turboFlameL: THREE.Mesh;
  private readonly turboFlameR: THREE.Mesh;
  private readonly carHeadlight: THREE.SpotLight;

  // Off-lane sparks
  private readonly sparks: SparkParticle[] = [];
  private readonly sparkPositions: Float32Array;
  private readonly sparkPoints: THREE.Points;

  // Weather lights & particles
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly interiorLight: THREE.PointLight;
  private readonly rainPoints: THREE.Points;
  private readonly rainPositions: Float32Array;
  private readonly sceneRef: THREE.Scene;

  private currentWeather: WeatherType = 'sunny';
  private targetFogColor = new THREE.Color(0x2a1a10);
  private targetFogDensity = 0.012;
  private targetHemiSky = new THREE.Color(0xfff0d4);
  private targetHemiGround = new THREE.Color(0x5a3720);
  private targetHemiInt = 1.65;
  private targetDirColor = new THREE.Color(0xffe1a8);
  private targetDirInt = 2.6;
  private targetInteriorColor = new THREE.Color(0xffc978);
  private targetInteriorInt = 16;

  constructor(scene: THREE.Scene, models: LoadedModels) {
    this.sceneRef = scene;
    this.models = models;

    // 1. Lighting inside the illuminated electro-mechanical cabinet
    this.hemiLight = new THREE.HemisphereLight(0xfff0d4, 0x5a3720, 1.65);
    scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffe1a8, 2.6);
    this.dirLight.position.set(7, 16, 8);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 48;
    this.dirLight.shadow.camera.left = -16;
    this.dirLight.shadow.camera.right = 16;
    this.dirLight.shadow.camera.top = 26;
    this.dirLight.shadow.camera.bottom = -14;
    this.dirLight.shadow.bias = -0.0005;
    scene.add(this.dirLight);

    // Warm incandescent overhead glow illuminating the road
    this.interiorLight = new THREE.PointLight(0xffc978, 18, 38, 1.4);
    this.interiorLight.position.set(0, 6.2, -2.5);
    scene.add(this.interiorLight);

    scene.fog = new THREE.FogExp2(0xd6c39c, 0.018);

    // 2. Winding 2-Lane Scrolling Electro-Mechanical Belt & Diorama Ground
    const { colorMap, roughnessMap } = createBeltTextures();
    this.beltColorTex = colorMap;
    this.beltRoughTex = roughnessMap;

    this.roadMat = new THREE.MeshStandardMaterial({
      map: this.beltColorTex,
      roughnessMap: this.beltRoughTex,
      roughness: 0.88,
      metalness: 0.08,
    });
    const roadMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(BELT_WIDTH, BELT_PLANE_LEN),
      this.roadMat
    );
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(0, 0, BELT_CENTER_Z);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    // Expansive town ground plane stretching smoothly to the sides and distant horizon
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x4b5640,
      roughness: 0.90,
      metalness: 0.02,
    });
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(0, -0.04, -40);
    groundMesh.receiveShadow = true;
    this.group.add(groundMesh);

    // Raised concrete town sidewalks/curbs framing the scrolling belt edges
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x9c988e,
      roughness: 0.80,
      metalness: 0.04,
    });
    const curbWidth = 1.1;
    const curbX = ROAD_HALF_WIDTH + curbWidth * 0.5;
    for (const sx of [-curbX, curbX]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(curbWidth, 0.22, BELT_PLANE_LEN), curbMat);
      curb.position.set(sx, 0.11, BELT_CENTER_Z);
      curb.receiveShadow = true;
      this.group.add(curb);
    }

    // 3. Player 1950s Miniature Car + Rear Mechanical Clamp + Headlights
    const carClone = models.car.clone();
    carClone.scale.setScalar(0.95);
    carClone.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        // Clone materials so damage flash only affects the player car
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map((m) => m.clone());
          for (const m of mesh.material) {
            if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
              const sm = m as THREE.MeshStandardMaterial;
              this.carMaterials.push(sm);
              this.carBaseEmissives.push(sm.emissive.clone());
            }
          }
        } else if (mesh.material) {
          mesh.material = mesh.material.clone();
          if ((mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const sm = mesh.material as THREE.MeshStandardMaterial;
            this.carMaterials.push(sm);
            this.carBaseEmissives.push(sm.emissive.clone());
          }
        }
      }
    });
    this.playerGroup.add(carClone);

    // Metallic rear mounting bracket/yoke on the miniature car's rear trunk
    const bracketMat = new THREE.MeshStandardMaterial({
      color: 0x5c636b,
      roughness: 0.34,
      metalness: 0.78,
    });
    const rearBracket = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.32), bracketMat);
    rearBracket.position.set(0, 0.44, 0.88);
    rearBracket.castShadow = true;
    this.playerGroup.add(rearBracket);

    const rivetPin = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.28, 12), bracketMat);
    rivetPin.position.set(0, 0.48, 0.92);
    this.playerGroup.add(rivetPin);

    // Electro-mechanical steel guide rod extending from front cabinet housing to rear of car
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0xb5bec6,
      roughness: 0.28,
      metalness: 0.78,
    });
    this.rodShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 1, 16), rodMat);
    this.rodShaft.castShadow = true;
    this.rodShaft.receiveShadow = true;
    this.group.add(this.rodShaft);

    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x454b52,
      roughness: 0.42,
      metalness: 0.72,
    });
    this.rodCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.36, 16), collarMat);
    this.group.add(this.rodCollar);

    // Turbo exhaust flame cones
    const flameGeo = new THREE.ConeGeometry(0.13, 0.65, 10);
    flameGeo.rotateX(Math.PI / 2);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffa826,
      transparent: true,
      opacity: 0.9,
    });
    this.turboFlameL = new THREE.Mesh(flameGeo, flameMat);
    this.turboFlameL.position.set(-0.32, 0.24, 1.42);
    this.turboFlameL.visible = false;
    this.playerGroup.add(this.turboFlameL);

    this.turboFlameR = new THREE.Mesh(flameGeo, flameMat);
    this.turboFlameR.position.set(0.32, 0.24, 1.42);
    this.turboFlameR.visible = false;
    this.playerGroup.add(this.turboFlameR);

    // Forward headlight beam illuminating the diorama belt ahead
    this.carHeadlight = new THREE.SpotLight(0xfff0c0, 14, 22, Math.PI / 4.2, 0.55, 1.3);
    this.carHeadlight.position.set(0, 0.8, -0.9);
    this.carHeadlight.target.position.set(0, 0, -10);
    this.playerGroup.add(this.carHeadlight);
    this.playerGroup.add(this.carHeadlight.target);

    this.playerGroup.position.set(0, 0, CAR_Z);
    this.group.add(this.playerGroup);
    this.updateMechanicalRod(0, 0);

    // 4. Off-lane Damage Sparks Particle Pool
    const sparkCount = 40;
    this.sparkPositions = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      this.sparks.push({ x: 0, y: -10, z: 0, vx: 0, vy: 0, vz: 0, life: 0 });
      this.sparkPositions[i * 3 + 1] = -10;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xffb833,
      size: 0.28,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    this.group.add(this.sparkPoints);

    // 5. Populate Kyoto Diorama Scenery on both sides of the belt
    this.populateScenery();

    // 6. Goal Arch (hidden until approaching destination)
    this.goalArch = this.buildGoalArch();
    this.goalArch.visible = false;
    this.group.add(this.goalArch);

    // 7. 3D Rain Particle System across the open town view
    const rainCount = 420;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 30;
      this.rainPositions[i * 3 + 1] = Math.random() * 9;
      this.rainPositions[i * 3 + 2] = -48 + Math.random() * 58;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xb9e5ff,
      size: 0.16,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.group.add(this.rainPoints);

    scene.add(this.group);
    this.setWeather('sunny', true);
    this.syncBeltOffset(0);
  }

  private syncBeltOffset(beltDist: number): void {
    const zMax = BELT_CENTER_Z + BELT_PLANE_LEN * 0.5;
    const rawOffset = (beltDist - (zMax - CAR_Z)) / BELT_LOOP_LENGTH;
    const wrapped = ((rawOffset % 1) + 1) % 1;
    this.beltColorTex.offset.y = wrapped;
    this.beltRoughTex.offset.y = wrapped;
  }

  private updateMechanicalRod(playerX: number, carY: number): void {
    // Anchor slides slightly & pivots naturally inside the front housing slot beneath the chrome lip
    this.rodAnchor.set(playerX * 0.24, 0.44, 6.26);
    this.rodAttach.set(playerX, 0.44 + carY, CAR_Z + 0.90);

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

  private populateScenery(): void {
    const zStart = -64;
    const zEnd = 8;
    const step = 4.5;
    let idx = 0;

    const addProp = (obj: THREE.Object3D, x: number, z: number, castShadow: boolean) => {
      obj.position.set(x, 0, z);
      obj.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          c.castShadow = castShadow;
          c.receiveShadow = true;
        }
      });
      this.group.add(obj);
      this.scenery.push({ mesh: obj, z });
    };

    for (let z = zStart; z < zEnd; z += step) {
      for (const side of [-1, 1]) {
        // Inner roadside row (houses, shops, trees, lamps) positioned relative to widened belt edge
        const mod = (idx + (side > 0 ? 2 : 0)) % 4;
        if (mod === 0) {
          const obj = this.models.townHouse.clone();
          obj.scale.setScalar(idx % 3 === 0 ? 0.96 : 0.90);
          addProp(obj, side * (ROAD_HALF_WIDTH + 2.95), z, true);
        } else if (mod === 1) {
          const obj = this.models.streetTree.clone();
          obj.scale.setScalar(0.95);
          addProp(obj, side * (ROAD_HALF_WIDTH + 2.30), z, true);
        } else if (mod === 2) {
          const obj = this.models.townShop.clone();
          obj.scale.setScalar(0.92);
          addProp(obj, side * (ROAD_HALF_WIDTH + 2.95), z, true);
        } else {
          const obj = this.models.streetLamp.clone();
          obj.scale.setScalar(0.95);
          addProp(obj, side * (ROAD_HALF_WIDTH + 1.15), z, true);
        }

        // Outer Kyoto townscape row so the open sides feel naturally populated
        if (idx % 2 === 0) {
          const outerZ = z + step * 0.5;
          const outerMod = (idx / 2 + (side > 0 ? 1 : 0)) % 3;
          if (outerMod === 0) {
            const obj = this.models.townHouse.clone();
            obj.scale.setScalar(0.94);
            addProp(obj, side * (ROAD_HALF_WIDTH + 7.90), outerZ, false);
          } else if (outerMod === 1) {
            const obj = this.models.streetTree.clone();
            obj.scale.setScalar(1.05);
            addProp(obj, side * (ROAD_HALF_WIDTH + 7.20), outerZ, false);
          } else {
            const obj = this.models.townShop.clone();
            obj.scale.setScalar(0.92);
            addProp(obj, side * (ROAD_HALF_WIDTH + 8.10), outerZ, false);
          }
        }
      }
      idx++;
    }
  }

  private buildGoalArch(): THREE.Group {
    const g = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe63622, roughness: 0.35 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffd54f,
      emissive: 0xffb300,
      emissiveIntensity: 1.3,
      roughness: 0.25,
      metalness: 0.5,
    });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xfff7e2, roughness: 0.4 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x1e1814, roughness: 0.5 });

    const pillarX = ROAD_HALF_WIDTH + 0.5;
    for (const sx of [-pillarX, pillarX]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 4.6, 14), postMat);
      pillar.position.set(sx, 2.3, 0);
      g.add(pillar);
    }

    const tileCount = 10;
    const tileW = (pillarX * 2 + 0.2) / tileCount;
    for (let i = 0; i < tileCount; i++) {
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(tileW, 0.72, 0.35),
        i % 2 === 0 ? whiteMat : blackMat
      );
      tile.position.set(-((tileCount - 1) * 0.5) * tileW + i * tileW, 4.15, 0);
      g.add(tile);
    }
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(pillarX * 2 + 0.8, 0.26, 0.5), goldMat);
    topCap.position.set(0, 4.62, 0);
    g.add(topCap);

    return g;
  }

  public setWeather(weather: WeatherType, immediate = false): void {
    this.currentWeather = weather;
    if (weather === 'sunny') {
      this.targetFogColor.setHex(0xd6c39c);
      this.targetFogDensity = 0.018;
      this.targetHemiSky.setHex(0xfff1d6);
      this.targetHemiGround.setHex(0x5e3a20);
      this.targetHemiInt = 1.75;
      this.targetDirColor.setHex(0xffe1a8);
      this.targetDirInt = 2.65;
      this.targetInteriorColor.setHex(0xffc978);
      this.targetInteriorInt = 18;
      this.roadMat.roughness = 0.88;
    } else if (weather === 'rain') {
      this.targetFogColor.setHex(0x4a6378);
      this.targetFogDensity = 0.025;
      this.targetHemiSky.setHex(0x9ec6e6);
      this.targetHemiGround.setHex(0x283542);
      this.targetHemiInt = 1.4;
      this.targetDirColor.setHex(0xb3d7f5);
      this.targetDirInt = 1.65;
      this.targetInteriorColor.setHex(0x99caff);
      this.targetInteriorInt = 14;
      this.roadMat.roughness = 0.35;
    } else {
      this.targetFogColor.setHex(0x8c4a32);
      this.targetFogDensity = 0.021;
      this.targetHemiSky.setHex(0xff9d5c);
      this.targetHemiGround.setHex(0x3c1c18);
      this.targetHemiInt = 1.35;
      this.targetDirColor.setHex(0xff7838);
      this.targetDirInt = 2.1;
      this.targetInteriorColor.setHex(0xff9c4a);
      this.targetInteriorInt = 22;
      this.roadMat.roughness = 0.74;
    }

    if (immediate) {
      const fog = this.sceneRef.fog as THREE.FogExp2;
      fog.color.copy(this.targetFogColor);
      fog.density = this.targetFogDensity;
      if (this.sceneRef.background instanceof THREE.Color) {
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

  public reset(): void {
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
    (this.sparkPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.setWeather('sunny', true);
  }

  public update(
    dt: number,
    worldSpeed: number,
    beltDist: number,
    distance: number,
    goalDistance: number,
    playerX: number,
    steerInput: number,
    turboActive: boolean,
    isOffLane: boolean,
    elapsedTime: number
  ): void {
    const moveZ = worldSpeed * dt;

    // 1. Sync scrolling 2-lane belt UV exactly to `beltDist`
    this.syncBeltOffset(beltDist);

    // 2. Scroll roadside townscape scenery (wrap before dashboard lip)
    for (const item of this.scenery) {
      item.z += moveZ;
      if (item.z > 5.4) {
        item.z -= 72.0;
      }
      item.mesh.position.z = item.z;
    }

    // 3. Position Goal Arch when within 42m of finish
    const distToGoal = goalDistance - distance;
    if (distToGoal < 42) {
      this.goalArch.visible = true;
      this.goalArch.position.z = CAR_Z - distToGoal * 0.85;
    } else {
      this.goalArch.visible = false;
    }

    // 4. Update Player Car position, yaw/roll, off-lane rattle & mechanical rod
    this.playerGroup.position.x = playerX;
    const rodYawBias = -playerX * 0.045;
    this.playerGroup.rotation.y = THREE.MathUtils.lerp(
      this.playerGroup.rotation.y,
      -steerInput * 0.22 + rodYawBias,
      Math.min(1, dt * 12)
    );

    const rattleZ = isOffLane ? Math.sin(elapsedTime * 52) * 0.09 : 0;
    this.playerGroup.rotation.z = THREE.MathUtils.lerp(
      this.playerGroup.rotation.z,
      -steerInput * 0.08 + rattleZ,
      Math.min(1, dt * 14)
    );

    const baseVib =
      worldSpeed > 1 ? Math.sin(beltDist * 2.2) * (turboActive ? 0.032 : 0.015) : 0;
    const offLaneBounce = isOffLane ? Math.abs(Math.sin(elapsedTime * 42)) * 0.075 : 0;
    const carY = baseVib + offLaneBounce;
    this.playerGroup.position.y = carY;

    // Update physical electro-mechanical rod connecting front housing to rear of car
    this.updateMechanicalRod(playerX, carY);

    // Off-lane red emissive damage flash on the car body
    const flashAmount = isOffLane ? (Math.sin(elapsedTime * 28) > 0 ? 0.65 : 0.15) : 0;
    for (let i = 0; i < this.carMaterials.length; i++) {
      const base = this.carBaseEmissives[i];
      this.carMaterials[i].emissive.setRGB(
        Math.min(1, base.r + flashAmount),
        base.g * (1 - flashAmount * 0.5),
        base.b * (1 - flashAmount * 0.5)
      );
    }

    // Update off-lane spark particles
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
        sp.vy = 2.0 + Math.random() * 2.8;
        sp.vz = 1.2 + Math.random() * 2.6;
        this.sparkPositions[i * 3] = sp.x;
        this.sparkPositions[i * 3 + 1] = sp.y;
        this.sparkPositions[i * 3 + 2] = sp.z;
        sparksDirty = true;
      }
    }
    if (sparksDirty) {
      (this.sparkPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Turbo exhaust flames
    this.turboFlameL.visible = turboActive;
    this.turboFlameR.visible = turboActive;
    if (turboActive) {
      const flicker = 0.8 + Math.random() * 0.55;
      this.turboFlameL.scale.set(1, 1, flicker);
      this.turboFlameR.scale.set(1, 1, flicker);
    }

    // Headlight brightness adapts to dusk/rain
    this.carHeadlight.intensity =
      this.currentWeather === 'dusk' ? 28 : this.currentWeather === 'rain' ? 20 : 10;

    // 5. Smooth Weather Lighting & Rain Particles
    const lerpRate = Math.min(1, dt * 1.8);
    const fog = this.sceneRef.fog as THREE.FogExp2;
    fog.color.lerp(this.targetFogColor, lerpRate);
    fog.density = THREE.MathUtils.lerp(fog.density, this.targetFogDensity, lerpRate);
    if (this.sceneRef.background instanceof THREE.Color) {
      this.sceneRef.background.copy(fog.color);
    }
    this.hemiLight.color.lerp(this.targetHemiSky, lerpRate);
    this.hemiLight.groundColor.lerp(this.targetHemiGround, lerpRate);
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.hemiLight.intensity, this.targetHemiInt, lerpRate);
    this.dirLight.color.lerp(this.targetDirColor, lerpRate);
    this.dirLight.intensity = THREE.MathUtils.lerp(this.dirLight.intensity, this.targetDirInt, lerpRate);
    this.interiorLight.color.lerp(this.targetInteriorColor, lerpRate);
    this.interiorLight.intensity = THREE.MathUtils.lerp(
      this.interiorLight.intensity,
      this.targetInteriorInt,
      lerpRate
    );

    const rainMat = this.rainPoints.material as THREE.PointsMaterial;
    const targetRainAlpha = this.currentWeather === 'rain' ? 0.65 : 0.0;
    rainMat.opacity = THREE.MathUtils.lerp(rainMat.opacity, targetRainAlpha, Math.min(1, dt * 3));
    if (rainMat.opacity > 0.02) {
      const pos = this.rainPositions;
      for (let i = 0; i < pos.length; i += 3) {
        pos[i + 1] -= dt * 16;
        pos[i + 2] += moveZ * 0.45;
        if (pos[i + 1] < 0) {
          pos[i + 1] = 8.0 + Math.random() * 1.5;
          pos[i + 2] = -48 + Math.random() * 58;
        }
      }
      (this.rainPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
