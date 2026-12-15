import * as THREE from 'three';

export const COURSE_WIDTH_SCALE = 1.2;
export const BELT_WIDTH = 7.4 * COURSE_WIDTH_SCALE;
export const BELT_PLANE_LEN = 84;
export const BELT_CENTER_Z = -30;
export const BELT_LOOP_LENGTH = 120;
export const LANE_HALF_WIDTH = 0.92 * COURSE_WIDTH_SCALE;
export const OFF_LANE_GRACE = 0.08 * COURSE_WIDTH_SCALE;

export interface TrackSample {
  centerX: number;
  sep: number;
  leftCenter: number;
  rightCenter: number;
  isIntersection: boolean;
}

export function wrapTrackS(s: number): number {
  const m = s % BELT_LOOP_LENGTH;
  return m < 0 ? m + BELT_LOOP_LENGTH : m;
}

/**
 * Deterministic periodic 2-lane winding course with smooth merge/cross intersections.
 * At s = 0, centerX = 0 and sep = 0 so the player starts safely on the merged belt.
 */
export function sampleTrack(s: number): TrackSample {
  const wrapped = wrapTrackS(s);
  const t = (wrapped / BELT_LOOP_LENGTH) * Math.PI * 2;

  // Gentle organic S-curves across the belt
  const centerX = (0.66 * Math.sin(t * 2) + 0.30 * Math.sin(t * 3)) * COURSE_WIDTH_SCALE;

  // Two distinct lanes that converge/intersect 4 times per 120m loop (every 30m)
  const splitWave = Math.abs(Math.sin(t * 2));
  const sep = 1.48 * COURSE_WIDTH_SCALE * Math.pow(splitWave, 0.68);

  return {
    centerX,
    sep,
    leftCenter: centerX - sep,
    rightCenter: centerX + sep,
    isIntersection: sep < LANE_HALF_WIDTH * 0.85,
  };
}

/**
 * Returns whether a car at lateral position `x` (world X) is within either valid lane
 * at track distance `s`.
 */
export function evaluateLaneStatus(
  s: number,
  x: number
): { onLane: boolean; nearestLane: 0 | 1; distOutside: number; isIntersection: boolean } {
  const sample = sampleTrack(s);
  const dLeft = Math.abs(x - sample.leftCenter);
  const dRight = Math.abs(x - sample.rightCenter);
  const nearestLane: 0 | 1 = dLeft <= dRight ? 0 : 1;
  const minDist = Math.min(dLeft, dRight);
  const allowedHalf = LANE_HALF_WIDTH + OFF_LANE_GRACE;
  const distOutside = Math.max(0, minDist - allowedHalf);
  return {
    onLane: distOutside <= 0,
    nearestLane,
    distOutside,
    isIntersection: sample.isIntersection,
  };
}

/**
 * Procedurally renders a high-resolution, seamlessly tileable electro-mechanical belt
 * texture matching `sampleTrack(s)` to the exact pixel, styled after the 1958 miniature
 * driving cabinet (dark charcoal-olive cloth belt with two aged cream winding lanes,
 * crossover junctions, tire wear, and metallic contact strips).
 */
export function createBeltTextures(): {
  colorMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const width = 512;
  const height = 2048;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rctx = roughCanvas.getContext('2d')!;

  // 1. Base dark rubber/cloth electro-mechanical belt
  ctx.fillStyle = '#20241e';
  ctx.fillRect(0, 0, width, height);

  rctx.fillStyle = '#d8d8d8'; // matte cloth belt
  rctx.fillRect(0, 0, width, height);

  // Subtle woven conveyor belt grain (tileable vertically)
  ctx.fillStyle = 'rgba(255, 248, 225, 0.032)';
  for (let y = 0; y < height; y += 4) {
    ctx.fillRect(0, y, width, 1);
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  for (let x = 0; x < width; x += 6) {
    ctx.fillRect(x, 0, 2, height);
  }

  // Helper: map world X in [-BELT_WIDTH/2, +BELT_WIDTH/2] to canvas X
  const xToPx = (wx: number) => ((wx / BELT_WIDTH) + 0.5) * width;
  const wToPx = (w: number) => (w / BELT_WIDTH) * width;

  // 2. Draw the two winding cream lanes row-by-row so canvas Y maps 1:1 with sampleTrack(s)
  // Remember: CanvasTexture has flipY = true, so v_tex = 0 is bottom (y = height - 1)
  // and v_tex = 1 is top (y = 0). Thus s = ((height - 1 - py) / height) * BELT_LOOP_LENGTH.
  const laneHalfPx = wToPx(LANE_HALF_WIDTH);
  const borderPadPx = wToPx(0.08 * COURSE_WIDTH_SCALE);

  // Pass A: Soft dark-brown painted border around both lanes for crisp silhouette
  ctx.fillStyle = '#141712';
  for (let py = 0; py < height; py++) {
    const s = ((height - 1 - py) / height) * BELT_LOOP_LENGTH;
    const sample = sampleTrack(s);
    const lx = xToPx(sample.leftCenter);
    const rx = xToPx(sample.rightCenter);
    ctx.fillRect(lx - laneHalfPx - borderPadPx, py, (laneHalfPx + borderPadPx) * 2, 1.5);
    ctx.fillRect(rx - laneHalfPx - borderPadPx, py, (laneHalfPx + borderPadPx) * 2, 1.5);
  }

  // Pass B: Aged warm cream/ivory track surface (like vintage 1958 canvas belt!)
  for (let py = 0; py < height; py++) {
    const s = ((height - 1 - py) / height) * BELT_LOOP_LENGTH;
    const sample = sampleTrack(s);
    const lx = xToPx(sample.leftCenter);
    const rx = xToPx(sample.rightCenter);

    // Subtle periodic canvas cloth tone variation
    const toneShift = Math.sin((py / height) * Math.PI * 32) * 4 + Math.cos((py / height) * Math.PI * 10) * 3;
    const r = Math.round(224 + toneShift);
    const g = Math.round(216 + toneShift);
    const b = Math.round(192 + toneShift * 0.8);
    ctx.fillStyle = `rgb(${r},${g},${b})`;

    ctx.fillRect(lx - laneHalfPx, py, laneHalfPx * 2, 1.5);
    ctx.fillRect(rx - laneHalfPx, py, laneHalfPx * 2, 1.5);

    // Roughness map: slightly smoother painted lane than dark belt
    rctx.fillStyle = '#b4b4b4';
    rctx.fillRect(lx - laneHalfPx, py, laneHalfPx * 2, 1.5);
    rctx.fillRect(rx - laneHalfPx, py, laneHalfPx * 2, 1.5);
  }

  // Pass C: Subtle vintage tire-wear streak down the middle of each lane + warm edge vignette
  for (let py = 0; py < height; py += 2) {
    const s = ((height - 1 - py) / height) * BELT_LOOP_LENGTH;
    const sample = sampleTrack(s);
    const centers = sample.isIntersection ? [sample.centerX] : [sample.leftCenter, sample.rightCenter];
    for (const cx of centers) {
      const px = xToPx(cx);
      // Soft center wear smudge (authentic toy-car rubber trail!)
      ctx.fillStyle = 'rgba(72, 65, 52, 0.14)';
      ctx.fillRect(px - laneHalfPx * 0.42, py, laneHalfPx * 0.84, 2);
      ctx.fillStyle = 'rgba(48, 42, 34, 0.08)';
      ctx.fillRect(px - laneHalfPx * 0.18, py, laneHalfPx * 0.36, 2);
    }
  }

  // Pass D: Subtle intersection/crossover chevron markers where the 2 lanes meet (every 30m)
  const intersectionPositions = [0, 30, 60, 90];
  for (const isecS of intersectionPositions) {
    const py = height - 1 - (isecS / BELT_LOOP_LENGTH) * height;
    const sample = sampleTrack(isecS);
    const cx = xToPx(sample.centerX);

    // Subtle retro vermilion-ochre Kyoto lane-change diamond guide
    ctx.save();
    ctx.translate(cx, py);
    ctx.strokeStyle = 'rgba(182, 74, 38, 0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -28);
    ctx.lineTo(24, 0);
    ctx.lineTo(0, 28);
    ctx.lineTo(-24, 0);
    ctx.closePath();
    ctx.stroke();

    // Small lateral transfer arrows inside the diamond
    ctx.fillStyle = 'rgba(182, 74, 38, 0.48)';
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

  // Pass E: Iconic 1958 metallic sensor contact strips across the lanes (like reference image!)
  const stripStep = 7.5; // 16 strips evenly spaced around the 120m belt
  for (let s = 3.75; s < BELT_LOOP_LENGTH; s += stripStep) {
    const sample = sampleTrack(s);
    const py = height - 1 - (s / BELT_LOOP_LENGTH) * height;
    const stripW = wToPx(0.76 * COURSE_WIDTH_SCALE);
    const stripH = 10;

    const lanesToMark = sample.isIntersection
      ? [sample.centerX]
      : [sample.leftCenter, sample.rightCenter];

    for (const laneX of lanesToMark) {
      const px = xToPx(laneX);
      // Recessed dark outline
      ctx.fillStyle = '#3a3832';
      ctx.fillRect(px - stripW / 2 - 2, py - stripH / 2 - 2, stripW + 4, stripH + 4);
      // Brushed metallic silver-tin bar
      const grad = ctx.createLinearGradient(px - stripW / 2, py, px + stripW / 2, py);
      grad.addColorStop(0, '#9fa6ab');
      grad.addColorStop(0.45, '#e2e6e9');
      grad.addColorStop(1, '#8c9398');
      ctx.fillStyle = grad;
      ctx.fillRect(px - stripW / 2, py - stripH / 2, stripW, stripH);

      // Shiny low roughness on the metal strips
      rctx.fillStyle = '#383838';
      rctx.fillRect(px - stripW / 2, py - stripH / 2, stripW, stripH);
    }
  }

  // Pass F: Fine woven linen noise across entire belt so it feels tactile up close
  ctx.fillStyle = 'rgba(30, 26, 18, 0.05)';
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
