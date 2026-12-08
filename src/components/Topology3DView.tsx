import React, { useEffect, useRef, useState } from 'react';
import {
  AimOutlined,
  EyeOutlined,
  ReloadOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import { Button, Flex, Modal, Space, Tooltip, Typography, theme } from 'antd';
import {
  ALIGNMENT_BOUNDS,
  BLOCK_COUNT,
  BLOCK_LENGTH_M,
  CROSSOVER_END_M,
  CROSSOVER_START_M,
  crossoverEaseS,
  getAlignmentLutPoints,
  getCrossoverGeometry,
  getTrackSampleAt,
  isObstacleOnProjectedRoute,
  MODEL_LENGTH_M,
} from '../engine/physics';
import { buildTrackHardware3DPrimitives } from '../engine/trackHardware3dMesh';
import { buildHsrTrain3DPrimitives } from '../engine/train3dMesh';
import type { SignallingEvaluation, SimulationState, TrackId } from '../types/signalling';

interface Topology3DViewProps {
  isDark: boolean;
  sim: SimulationState;
  evaluation: SignallingEvaluation;
}

interface Topology3DSceneProps extends Topology3DViewProps {
  mode: 'preview' | 'detail';
  isActive: boolean;
  onOpenDetails?: () => void;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface ProjectedPt {
  sx: number;
  sy: number;
  depth: number;
}

interface RenderQuad {
  kind: 'poly';
  pts: ProjectedPt[];
  depth: number;
  fill: string;
  stroke?: string;
  lineWidth?: number;
}

interface RenderLine {
  kind: 'line';
  p1: ProjectedPt;
  p2: ProjectedPt;
  depth: number;
  stroke: string;
  lineWidth: number;
}

type RenderPrimitive = RenderQuad | RenderLine;

const MID_X_M = (ALIGNMENT_BOUNDS.minX + ALIGNMENT_BOUNDS.maxX) / 2;
const MID_Y_M = (ALIGNMENT_BOUNDS.minY + ALIGNMENT_BOUNDS.maxY) / 2;
const WORLD_XY_SCALE = 1.6 / Math.max(1, ALIGNMENT_BOUNDS.widthM, ALIGNMENT_BOUNDS.heightM);
const WORLD_Z_SCALE = 0.36 / Math.max(24, ALIGNMENT_BOUNDS.maxElevationM);
const BASE_DATUM_M = -3.2;

// Góc nhìn thẳng theo đoạn ray trước, để đường ray nằm ngang như ảnh tham chiếu.
const DEFAULT_YAW = 0;
const DEFAULT_PITCH = 0.56;
const DEFAULT_ZOOM = 1.0;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 8.0;
const FOLLOW_TRAIN_DIST = 1.35;
const FOLLOW_TRAIN_YAW = 0.36;
const FOLLOW_TRAIN_PITCH = 0.48;
const DEFAULT_CAMERA_DISTANCE = 2.95;
const FOCAL_LENGTH_FACTOR = 1.505;
const NEAR_PLANE = 0.08;
const MAX_DEVICE_PIXEL_RATIO = 1.5;
const DEFAULT_CAMERA_POSITION: Vec3 = {
  x: Math.sin(DEFAULT_YAW) * Math.cos(DEFAULT_PITCH) * DEFAULT_CAMERA_DISTANCE,
  y: -Math.cos(DEFAULT_YAW) * Math.cos(DEFAULT_PITCH) * DEFAULT_CAMERA_DISTANCE,
  z: Math.sin(DEFAULT_PITCH) * DEFAULT_CAMERA_DISTANCE,
};
const FULL_TURN = Math.PI * 2;

function wrapCameraAngle(angle: number): number {
  return ((angle + Math.PI) % FULL_TURN + FULL_TURN) % FULL_TURN - Math.PI;
}

const CONTOUR_LEVELS = [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5];
const TERRAIN_SAMPLES = getAlignmentLutPoints(50);

const TRACK_SEGMENTS = (() => {
  const stepM = 10;
  const count = Math.round(MODEL_LENGTH_M / stepM);
  return Array.from({ length: count }).map((_, i) => {
    const s0 = i * stepM;
    const s1 = ((i + 1) * stepM) % MODEL_LENGTH_M;
    const a = getTrackSampleAt(s0);
    const b = getTrackSampleAt(s1);
    return {
      s0,
      blockIdx: Math.min(BLOCK_COUNT - 1, Math.floor((s0 + stepM * 0.5) / BLOCK_LENGTH_M)),
      a,
      b,
    };
  });
})();

const SLEEPER_SAMPLES = getAlignmentLutPoints(6)
  .filter((sample) => sample.s < CROSSOVER_START_M - 2 || sample.s > CROSSOVER_END_M + 2)
  .map((sample) => ({
    sample,
    blockIdx: Math.min(BLOCK_COUNT - 1, Math.floor(sample.s / BLOCK_LENGTH_M)),
  }));

const SWITCH_STEP_COUNT = 24;
const SWITCH_SEGMENTS = Array.from({ length: SWITCH_STEP_COUNT }).map((_, i) => {
  const u0 = i / SWITCH_STEP_COUNT;
  const u1 = (i + 1) / SWITCH_STEP_COUNT;
  const s0 = CROSSOVER_START_M + u0 * (CROSSOVER_END_M - CROSSOVER_START_M);
  const s1 = CROSSOVER_START_M + u1 * (CROSSOVER_END_M - CROSSOVER_START_M);
  return {
    u0,
    u1,
    s0,
    s1,
    a: getTrackSampleAt(s0),
    b: getTrackSampleAt(s1),
  };
});

const SWITCH_SLEEPER_COUNT = 35;
const SWITCH_SLEEPERS = Array.from({ length: SWITCH_SLEEPER_COUNT }).map((_, i) => {
  const u = i / (SWITCH_SLEEPER_COUNT - 1);
  const sM = CROSSOVER_START_M + u * (CROSSOVER_END_M - CROSSOVER_START_M);
  return { u, sample: getTrackSampleAt(sM) };
});

const TRACK_CENTER_OFFSET_M = 9.0;
const RAIL_HALF_GAUGE_M = 3.5;
const SLEEPER_HALF_LEN_M = 5.1;
const BALLAST_DECK_HALF_M = 15.6;
const BALLAST_SLOPE_HALF_M = 17.8;

/** Chuyển tọa độ mặt bằng thực tế (Đông +X, Bắc +Y, Cao độ +Z) sang không gian 3D chuẩn thuận tay phải. */
function toWorld(xM: number, yM: number, elevM: number): Vec3 {
  return {
    x: (xM - MID_X_M) * WORLD_XY_SCALE,
    y: (yM - MID_Y_M) * WORLD_XY_SCALE,
    z: elevM * WORLD_Z_SCALE - 0.08,
  };
}

function trackOffsetMeters(track: TrackId): number {
  return track === 1 ? -TRACK_CENTER_OFFSET_M : TRACK_CENTER_OFFSET_M;
}

function evalTerrainElevationM(xM: number, yM: number): number {
  let weightedSum = 0;
  let weightTotal = 0;
  let minDistSq = Infinity;
  const twoSigmaSq = 2 * 105 * 105;
  for (let i = 0; i < TERRAIN_SAMPLES.length; i++) {
    const st = TERRAIN_SAMPLES[i];
    const dx = xM - st.x;
    const dy = yM - st.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < minDistSq) minDistSq = d2;
    const w = Math.exp(-d2 / twoSigmaSq);
    weightedSum += w * st.elevationM;
    weightTotal += w;
  }
  const ridgeM = weightedSum / (weightTotal + 0.22);
  const offTrackMask = 1 - Math.exp(-minDistSq / (2 * 26 * 26));
  const naturalHummock =
    Math.max(
      0,
      0.85 * Math.sin(xM * 0.0145) * Math.cos(yM * 0.0165) +
        0.55 * Math.cos((xM - yM) * 0.021) +
        0.7
    ) *
    offTrackMask *
    (0.35 + 0.65 * Math.min(1, ridgeM / 8));
  return ridgeM + naturalHummock;
}

const TRACK_GROUND_SAMPLES = TRACK_SEGMENTS.map(({ a, b }, i) => ({
  centerM: i % 7 === 0 ? evalTerrainElevationM(a.x, a.y) : 0,
  leftAM: evalTerrainElevationM(a.x - a.nx * BALLAST_SLOPE_HALF_M, a.y - a.ny * BALLAST_SLOPE_HALF_M),
  rightAM: evalTerrainElevationM(a.x + a.nx * BALLAST_SLOPE_HALF_M, a.y + a.ny * BALLAST_SLOPE_HALF_M),
  leftBM: evalTerrainElevationM(b.x - b.nx * BALLAST_SLOPE_HALF_M, b.y - b.ny * BALLAST_SLOPE_HALF_M),
  rightBM: evalTerrainElevationM(b.x + b.nx * BALLAST_SLOPE_HALF_M, b.y + b.ny * BALLAST_SLOPE_HALF_M),
}));

const TERRAIN_GRID = (() => {
  const nx = 32;
  const ny = 22;
  const minX = ALIGNMENT_BOUNDS.minX - 130;
  const maxX = ALIGNMENT_BOUNDS.maxX + 130;
  const minY = ALIGNMENT_BOUNDS.minY - 120;
  const maxY = ALIGNMENT_BOUNDS.maxY + 120;

  const verts: Array<{ xM: number; yM: number; world: Vec3; baseWorld: Vec3; elevM: number }> = [];
  for (let r = 0; r <= ny; r++) {
    const ty = r / ny;
    const yM = minY + ty * (maxY - minY);
    for (let c = 0; c <= nx; c++) {
      const tx = c / nx;
      const xM = minX + tx * (maxX - minX);
      const elevM = evalTerrainElevationM(xM, yM);
      verts.push({
        xM,
        yM,
        world: toWorld(xM, yM, elevM),
        baseWorld: toWorld(xM, yM, BASE_DATUM_M),
        elevM,
      });
    }
  }
  return { nx, ny, verts };
})();

function lerpColorRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function getEarthyTerrainColor(elevM: number, shade: number, isDark: boolean): string {
  const stopsLight: Array<[number, [number, number, number]]> = [
    [0, [141, 151, 112]],
    [6, [169, 165, 123]],
    [13, [202, 191, 148]],
    [22, [233, 221, 183]],
  ];
  const stopsDark: Array<[number, [number, number, number]]> = [
    [0, [52, 62, 44]],
    [6, [74, 78, 54]],
    [13, [106, 97, 68]],
    [22, [142, 129, 95]],
  ];
  const stops = isDark ? stopsDark : stopsLight;

  const stepped = Math.floor(elevM / 2.2) * 2.2;
  const bandElev = 0.55 * elevM + 0.45 * stepped;

  let rgb: [number, number, number] = stops[stops.length - 1][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [e0, c0] = stops[i];
    const [e1, c1] = stops[i + 1];
    if (bandElev <= e1 || i === stops.length - 2) {
      const t = (bandElev - e0) / Math.max(0.01, e1 - e0);
      rgb = lerpColorRgb(c0, c1, t);
      break;
    }
  }

  const mult = 0.74 + 0.34 * Math.max(0, Math.min(1, shade));
  return `rgb(${Math.min(255, Math.round(rgb[0] * mult))}, ${Math.min(
    255,
    Math.round(rgb[1] * mult)
  )}, ${Math.min(255, Math.round(rgb[2] * mult))})`;
}

const Topology3DScene: React.FC<Topology3DSceneProps> = ({
  isDark,
  sim,
  evaluation,
  mode,
  isActive,
  onOpenDetails,
}) => {
  const { token } = theme.useToken();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [focusMode, setFocusMode] = useState<'none' | 'train'>('none');
  const focusModeRef = useRef<'none' | 'train'>('none');
  focusModeRef.current = focusMode;

  const cameraRef = useRef({
    ...DEFAULT_CAMERA_POSITION,
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
    zoom: DEFAULT_ZOOM,
  });
  const movementKeysRef = useRef(new Set<string>());
  const movementFastRef = useRef(false);
  const scheduleDrawRef = useRef<(() => void) | null>(null);
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const liveDataRef = useRef({ isDark, sim, evaluation });
  liveDataRef.current = { isDark, sim, evaluation };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (mode !== 'detail' || !isActive || !canvas) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (focusModeRef.current === 'train') return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]')) {
        return;
      }
      const key = event.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'e', 'q'].includes(key)) {
        event.preventDefault();
        movementKeysRef.current.add(key);
        scheduleDrawRef.current?.();
      }
      movementFastRef.current = event.shiftKey;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      movementKeysRef.current.delete(event.key.toLowerCase());
      movementFastRef.current = event.shiftKey;
      scheduleDrawRef.current?.();
    };
    const onWindowBlur = () => {
      movementKeysRef.current.clear();
      movementFastRef.current = false;
      scheduleDrawRef.current?.();
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (Math.abs(event.deltaY) < 0.01) return;
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      cameraRef.current.zoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, cameraRef.current.zoom * factor)
      );
      scheduleDrawRef.current?.();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      canvas.removeEventListener('wheel', onWheel);
      movementKeysRef.current.clear();
      movementFastRef.current = false;
    };
  }, [isActive, mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const box = containerRef.current;
    if (!canvas || !box || !isActive) return;

    let rafId = 0;
    let lastDrawAt = 0;
    let lastNow = performance.now();
    let scheduleDraw = () => {};
    const syncCanvasSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO);
      const w = Math.max(260, Math.round(box.clientWidth));
      const h = mode === 'detail' ? Math.max(340, box.clientHeight) : 262;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
    };

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      if (mode === 'detail' && focusModeRef.current !== 'train') {
        const keys = movementKeysRef.current;
        const side = Number(keys.has('d')) - Number(keys.has('a'));
        const forward = Number(keys.has('w')) - Number(keys.has('s'));
        const vertical = Number(keys.has('e')) - Number(keys.has('q'));
        const length = Math.hypot(side, forward, vertical);
        if (length > 0) {
          const speed = movementFastRef.current ? 1.35 : 0.6;
          const { yaw, pitch } = cameraRef.current;
          const cosYaw = Math.cos(yaw);
          const sinYaw = Math.sin(yaw);
          const cosPitch = Math.cos(pitch);
          const sinPitch = Math.sin(pitch);
          const moveX = side * cosYaw - forward * sinYaw * cosPitch;
          const moveY = side * sinYaw + forward * cosYaw * cosPitch;
          const moveZ = forward * -sinPitch + vertical;
          cameraRef.current.x += (moveX / length) * speed * dt;
          cameraRef.current.y += (moveY / length) * speed * dt;
          cameraRef.current.z += (moveZ / length) * speed * dt;
        }
      }
      syncCanvasSize();
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO);
      const cssW = canvas.width / dpr;
      const cssH = canvas.height / dpr;

      const { isDark: darkMode, sim: curSim, evaluation: curEval } = liveDataRef.current;
      const crossover = getCrossoverGeometry(
        curSim.trainTrack,
        curSim.trainPositionM,
        curSim.crossoverClosed
      );
      const activeOffM =
        trackOffsetMeters(crossover.fromTrack) +
        crossover.progress *
          (trackOffsetMeters(crossover.toTrack) - trackOffsetMeters(crossover.fromTrack));

      if (focusModeRef.current === 'train') {
        const wrappedFocusM =
          (((curSim.trainPositionM - 56) % MODEL_LENGTH_M) + MODEL_LENGTH_M) % MODEL_LENGTH_M;
        const fs = getTrackSampleAt(wrappedFocusM);
        const bankZ = (fs.appliedCantMm / 1500) * 5.5 * (activeOffM / BALLAST_DECK_HALF_M);
        const trainMid = toWorld(
          fs.x + fs.nx * activeOffM,
          fs.y + fs.ny * activeOffM,
          fs.elevationM + 1.1 + bankZ
        );
        cameraRef.current.yaw = FOLLOW_TRAIN_YAW;
        cameraRef.current.pitch = FOLLOW_TRAIN_PITCH;
        cameraRef.current.x =
          trainMid.x + FOLLOW_TRAIN_DIST * Math.cos(FOLLOW_TRAIN_PITCH) * Math.sin(FOLLOW_TRAIN_YAW);
        cameraRef.current.y =
          trainMid.y - FOLLOW_TRAIN_DIST * Math.cos(FOLLOW_TRAIN_PITCH) * Math.cos(FOLLOW_TRAIN_YAW);
        cameraRef.current.z = trainMid.z + FOLLOW_TRAIN_DIST * Math.sin(FOLLOW_TRAIN_PITCH);
      }

      const { yaw, pitch, zoom } = cameraRef.current;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      const focal = Math.min(cssW, cssH) * FOCAL_LENGTH_FACTOR * zoom;

      const project = (v: Vec3): ProjectedPt => {
        const vx = v.x - cameraRef.current.x;
        const vy = v.y - cameraRef.current.y;
        const vz = v.z - cameraRef.current.z;
        const rx = vx * cosY + vy * sinY;
        const ry = -vx * sinY + vy * cosY;
        const yUp = vz * cosP + ry * sinP;
        const zDepth = ry * cosP - vz * sinP;
        const depth = zDepth;
        const k = focal / Math.max(NEAR_PLANE, depth);
        return {
          sx: cssW * 0.5 + rx * k,
          sy: cssH * 0.56 - yUp * k,
          depth,
        };
      };

      const interpProjected = (
        pA: ProjectedPt,
        eA: number,
        pB: ProjectedPt,
        eB: number,
        level: number
      ): ProjectedPt => {
        const t = (level - eA) / (eB - eA);
        return {
          sx: pA.sx + t * (pB.sx - pA.sx),
          sy: pA.sy + t * (pB.sy - pA.sy),
          depth: pA.depth + t * (pB.depth - pA.depth),
        };
      };

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cssW, cssH);

      const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
      if (darkMode) {
        bgGrad.addColorStop(0, '#0b1220');
        bgGrad.addColorStop(1, '#111827');
      } else {
        bgGrad.addColorStop(0, '#ffffff');
        bgGrad.addColorStop(1, '#f4f4f1');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      const primitives: RenderPrimitive[] = [];

      // 1. Lưới địa hình bề mặt 3D + đường đồng mức + thành lát cắt 4 cạnh
      const { nx, ny, verts } = TERRAIN_GRID;
      const projectedTop = verts.map((v) => project(v.world));
      const projectedBase = verts.map((v) => project(v.baseWorld));

      const shadowPts = [
        projectedBase[0],
        projectedBase[nx],
        projectedBase[ny * (nx + 1) + nx],
        projectedBase[ny * (nx + 1)],
      ].map((p) => ({ sx: p.sx + 5, sy: p.sy + 8, depth: p.depth + 0.35 }));
      primitives.push({
        kind: 'poly',
        pts: shadowPts,
        depth: Math.max(...shadowPts.map((p) => p.depth)),
        fill: darkMode ? 'rgba(0, 0, 0, 0.35)' : 'rgba(60, 62, 46, 0.14)',
      });

      const contourMinor = darkMode ? 'rgba(20, 24, 15, 0.45)' : 'rgba(78, 80, 54, 0.34)';
      const contourMajor = darkMode ? 'rgba(220, 206, 165, 0.25)' : 'rgba(62, 64, 42, 0.56)';
      const facetBorder = darkMode ? 'rgba(255, 255, 255, 0.03)' : 'rgba(92, 94, 68, 0.08)';

      for (let r = 0; r < ny; r++) {
        for (let c = 0; c < nx; c++) {
          const i0 = r * (nx + 1) + c;
          const i1 = i0 + 1;
          const i2 = i0 + (nx + 1) + 1;
          const i3 = i0 + (nx + 1);

          const v0 = verts[i0];
          const v1 = verts[i1];
          const v2 = verts[i2];
          const v3 = verts[i3];

          const ux = v1.world.x - v0.world.x;
          const uy = v1.world.y - v0.world.y;
          const uz = v1.world.z - v0.world.z;
          const vx = v3.world.x - v0.world.x;
          const vy = v3.world.y - v0.world.y;
          const vz = v3.world.z - v0.world.z;
          const normX = uy * vz - uz * vy;
          const normY = uz * vx - ux * vz;
          const normZ = ux * vy - uy * vx;
          const normLen = Math.hypot(normX, normY, normZ) || 1;
          const shade = (normX * 0.48 + normY * -0.42 + normZ * 0.76) / normLen;

          const avgElev = (v0.elevM + v1.elevM + v2.elevM + v3.elevM) * 0.25;
          const p0 = projectedTop[i0];
          const p1 = projectedTop[i1];
          const p2 = projectedTop[i2];
          const p3 = projectedTop[i3];
          const qDepth = (p0.depth + p1.depth + p2.depth + p3.depth) * 0.25 + 0.08;

          primitives.push({
            kind: 'poly',
            pts: [p0, p1, p2, p3],
            depth: qDepth,
            fill: getEarthyTerrainColor(avgElev, shade, darkMode),
            stroke: facetBorder,
            lineWidth: 0.45,
          });

          const qMin = Math.min(v0.elevM, v1.elevM, v2.elevM, v3.elevM);
          const qMax = Math.max(v0.elevM, v1.elevM, v2.elevM, v3.elevM);
          for (let li = 0; li < CONTOUR_LEVELS.length; li++) {
            const lvl = CONTOUR_LEVELS[li];
            if (lvl <= qMin || lvl >= qMax) continue;
            const hits: ProjectedPt[] = [];
            const edges: Array<[number, number]> = [
              [i0, i1],
              [i1, i2],
              [i2, i3],
              [i3, i0],
            ];
            for (let ei = 0; ei < 4; ei++) {
              const [ia, ib] = edges[ei];
              const ea = verts[ia].elevM;
              const eb = verts[ib].elevM;
              if ((ea < lvl && eb >= lvl) || (eb < lvl && ea >= lvl)) {
                hits.push(interpProjected(projectedTop[ia], ea, projectedTop[ib], eb, lvl));
              }
            }
            if (hits.length >= 2) {
              const isMajor = lvl % 5 === 0;
              primitives.push({
                kind: 'line',
                p1: hits[0],
                p2: hits[1],
                depth: qDepth - 0.004,
                stroke: isMajor ? contourMajor : contourMinor,
                lineWidth: isMajor ? 1.1 : 0.75,
              });
            }
          }
        }
      }

      const wallSun = darkMode ? '#434632' : '#858866';
      const wallShadow = darkMode ? '#2f3222' : '#65694b';
      const wallBorder = darkMode ? 'rgba(15, 20, 12, 0.5)' : 'rgba(65, 68, 46, 0.35)';

      const pushSkirt = (ia: number, ib: number, wallFill: string) => {
        const tA = projectedTop[ia];
        const tB = projectedTop[ib];
        const bB = projectedBase[ib];
        const bA = projectedBase[ia];
        primitives.push({
          kind: 'poly',
          pts: [tA, tB, bB, bA],
          depth: (tA.depth + tB.depth + bA.depth + bB.depth) * 0.25 + 0.06,
          fill: wallFill,
          stroke: wallBorder,
          lineWidth: 0.4,
        });
      };
      for (let c = 0; c < nx; c++) {
        pushSkirt(c, c + 1, wallSun);
        pushSkirt(ny * (nx + 1) + c + 1, ny * (nx + 1) + c, wallShadow);
      }
      for (let r = 0; r < ny; r++) {
        pushSkirt((r + 1) * (nx + 1), r * (nx + 1), wallShadow);
        pushSkirt(r * (nx + 1) + nx, (r + 1) * (nx + 1) + nx, wallSun);
      }

      // 2. Đường ray đôi 3D thực tế: nền đá ba-lát vát taluy, tà vẹt riêng từng tuyến & 4 thanh ray thép (2 thanh/làn)
      const railBaseIdle = darkMode ? '#475569' : '#634935';
      const railHeadIdle = darkMode ? '#e2e8f0' : '#dde3ea';
      const railColorActive = darkMode ? '#38bdf8' : '#2563eb';
      const railColorDanger = '#ef4444';
      const ballastTopEven = darkMode ? '#3f3b35' : '#a79c8a';
      const ballastTopOdd = darkMode ? '#38342f' : '#9c907e';
      const ballastSlopeFill = darkMode ? '#292622' : '#857a69';
      const ballastBorder = darkMode ? '#4b463e' : '#7a7060';
      const sleeperStroke = darkMode ? '#241e19' : '#4a392d';
      const pierStroke = darkMode ? 'rgba(203, 213, 225, 0.55)' : 'rgba(71, 85, 105, 0.65)';

      const railHeadW = 1.9;
      const railWebW = 3.2;
      const activeRailW = 3.2;
      const sleeperW = 1.1;

      for (let i = 0; i < TRACK_SEGMENTS.length; i++) {
        const seg = TRACK_SEGMENTS[i];
        const { a, b, blockIdx } = seg;
        const ground = TRACK_GROUND_SAMPLES[i];

        if (i % 7 === 0) {
          const groundM = ground.centerM;
          if (a.elevationM - groundM > 0.8 || a.elevationM > 4) {
            const pTop = project(toWorld(a.x, a.y, a.elevationM));
            const pBot = project(toWorld(a.x, a.y, Math.min(groundM, a.elevationM - 1.5)));
            primitives.push({
              kind: 'line',
              p1: pTop,
              p2: pBot,
              depth: (pTop.depth + pBot.depth) * 0.5 + 0.015,
              stroke: pierStroke,
              lineWidth: 1.9,
            });
          }
        }

        // Siêu cao nâng cạnh ngoài (+normal) cao hơn cạnh trong (-normal) để nghiêng vào tâm cua
        const bankA = (a.appliedCantMm / 1500) * 5.5;
        const bankB = (b.appliedCantMm / 1500) * 5.5;
        const slopeElevA = (uM: number) => a.elevationM + 0.48 + (uM / BALLAST_DECK_HALF_M) * bankA;
        const slopeElevB = (uM: number) => b.elevationM + 0.48 + (uM / BALLAST_DECK_HALF_M) * bankB;

        const dA1 = project(
          toWorld(a.x - a.nx * BALLAST_DECK_HALF_M, a.y - a.ny * BALLAST_DECK_HALF_M, slopeElevA(-BALLAST_DECK_HALF_M))
        );
        const dA2 = project(
          toWorld(a.x + a.nx * BALLAST_DECK_HALF_M, a.y + a.ny * BALLAST_DECK_HALF_M, slopeElevA(BALLAST_DECK_HALF_M))
        );
        const dB1 = project(
          toWorld(b.x - b.nx * BALLAST_DECK_HALF_M, b.y - b.ny * BALLAST_DECK_HALF_M, slopeElevB(-BALLAST_DECK_HALF_M))
        );
        const dB2 = project(
          toWorld(b.x + b.nx * BALLAST_DECK_HALF_M, b.y + b.ny * BALLAST_DECK_HALF_M, slopeElevB(BALLAST_DECK_HALF_M))
        );

        const { leftAM: groundLA, rightAM: groundRA, leftBM: groundLB, rightBM: groundRB } = ground;
        const isElevated = a.elevationM - (groundLA + groundRA) * 0.5 > 0.9 || b.elevationM - (groundLB + groundRB) * 0.5 > 0.9;
        const skirtOutHalfM = isElevated ? BALLAST_DECK_HALF_M + 0.25 : BALLAST_SLOPE_HALF_M;
        const skirtBaseLA = isElevated ? a.elevationM - 0.26 : Math.max(a.elevationM - 0.26, Math.min(a.elevationM + 0.05, groundLA + 0.04));
        const skirtBaseRA = isElevated ? a.elevationM - 0.26 : Math.max(a.elevationM - 0.26, Math.min(a.elevationM + 0.05, groundRA + 0.04));
        const skirtBaseLB = isElevated ? b.elevationM - 0.26 : Math.max(b.elevationM - 0.26, Math.min(b.elevationM + 0.05, groundLB + 0.04));
        const skirtBaseRB = isElevated ? b.elevationM - 0.26 : Math.max(b.elevationM - 0.26, Math.min(b.elevationM + 0.05, groundRB + 0.04));
        const skirtColor = isElevated ? (darkMode ? '#334155' : '#7c766d') : ballastSlopeFill;

        const sLA = project(toWorld(a.x - a.nx * skirtOutHalfM, a.y - a.ny * skirtOutHalfM, skirtBaseLA));
        const sLB = project(toWorld(b.x - b.nx * skirtOutHalfM, b.y - b.ny * skirtOutHalfM, skirtBaseLB));
        const sRA = project(toWorld(a.x + a.nx * skirtOutHalfM, a.y + a.ny * skirtOutHalfM, skirtBaseRA));
        const sRB = project(toWorld(b.x + b.nx * skirtOutHalfM, b.y + b.ny * skirtOutHalfM, skirtBaseRB));

        primitives.push({
          kind: 'poly',
          pts: [sLA, dA1, dB1, sLB],
          depth: (sLA.depth + dA1.depth + dB1.depth + sLB.depth) * 0.25 + 0.002,
          fill: skirtColor,
        });
        primitives.push({
          kind: 'poly',
          pts: [dA2, sRA, sRB, dB2],
          depth: (dA2.depth + sRA.depth + sRB.depth + dB2.depth) * 0.25 + 0.002,
          fill: skirtColor,
        });

        primitives.push({
          kind: 'poly',
          pts: [dA1, dA2, dB2, dB1],
          depth: (dA1.depth + dA2.depth + dB1.depth + dB2.depth) * 0.25,
          fill: i % 2 === 0 ? ballastTopEven : ballastTopOdd,
          stroke: ballastBorder,
          lineWidth: 0.45,
        });

        const hasObs = curEval.obstacleBlockIndices.includes(blockIdx);
        const isTrainBlk = curEval.activeBlockIndex === blockIdx;

        const isInSwitchMain = seg.s0 >= CROSSOVER_START_M && seg.s0 < CROSSOVER_END_M;
        const r1Status =
          hasObs &&
          curSim.obstacles.some(
            (o) => (o.track === 'both' || o.track === 1) && Math.floor(o.positionM / BLOCK_LENGTH_M) === blockIdx
          )
            ? 'danger'
            : isTrainBlk &&
              curSim.trainTrack === 1 &&
              !(isInSwitchMain && curSim.crossoverClosed)
            ? 'active'
            : 'idle';

        const r2Status =
          hasObs &&
          curSim.obstacles.some(
            (o) => (o.track === 'both' || o.track === 2) && Math.floor(o.positionM / BLOCK_LENGTH_M) === blockIdx
          )
            ? 'danger'
            : isTrainBlk &&
              curSim.trainTrack === 2 &&
              !(isInSwitchMain && curSim.crossoverClosed)
            ? 'active'
            : 'idle';

        // Vẽ đủ 2 thanh ray song song cho MỖI tuyến (Ray 01 trái/phải và Ray 02 trái/phải = 4 thanh ray)
        const trackSpecs: Array<{ centerU: number; status: 'idle' | 'active' | 'danger' }> = [
          { centerU: -TRACK_CENTER_OFFSET_M, status: r1Status },
          { centerU: TRACK_CENTER_OFFSET_M, status: r2Status },
        ];

        for (let ti = 0; ti < trackSpecs.length; ti++) {
          const { centerU, status } = trackSpecs[ti];
          const railUs = [centerU - RAIL_HALF_GAUGE_M, centerU + RAIL_HALF_GAUGE_M];
          for (let ri = 0; ri < railUs.length; ri++) {
            const u = railUs[ri];
            const zA = a.elevationM + 0.72 + (u / BALLAST_DECK_HALF_M) * bankA;
            const zB = b.elevationM + 0.72 + (u / BALLAST_DECK_HALF_M) * bankB;
            const p1 = project(toWorld(a.x + a.nx * u, a.y + a.ny * u, zA));
            const p2 = project(toWorld(b.x + b.nx * u, b.y + b.ny * u, zB));
            const railDepth = (p1.depth + p2.depth) * 0.5;

            if (status === 'idle') {
              primitives.push({
                kind: 'line',
                p1,
                p2,
                depth: railDepth - 0.0072,
                stroke: railBaseIdle,
                lineWidth: railWebW,
              });
              primitives.push({
                kind: 'line',
                p1,
                p2,
                depth: railDepth - 0.0085,
                stroke: railHeadIdle,
                lineWidth: railHeadW,
              });
            } else {
              const col = status === 'danger' ? railColorDanger : railColorActive;
              primitives.push({
                kind: 'line',
                p1,
                p2,
                depth: railDepth - 0.0075,
                stroke: railBaseIdle,
                lineWidth: activeRailW + 0.45,
              });
              primitives.push({
                kind: 'line',
                p1,
                p2,
                depth: railDepth - 0.0086,
                stroke: col,
                lineWidth: activeRailW,
              });
            }
          }
        }
      }

      // 2b. Tà vẹt gỗ/bê tông nằm ngang độc lập dưới từng tuyến (chừa vùng ghi 330-450 m cho tà vẹt ghi chuyên dụng)
      for (let si = 0; si < SLEEPER_SAMPLES.length; si++) {
        const { sample: s } = SLEEPER_SAMPLES[si];
        const bank = (s.appliedCantMm / 1500) * 5.5;
        for (const centerU of [-TRACK_CENTER_OFFSET_M, TRACK_CENTER_OFFSET_M] as const) {
          const uL = centerU - SLEEPER_HALF_LEN_M;
          const uR = centerU + SLEEPER_HALF_LEN_M;
          const tL = project(
            toWorld(s.x + s.nx * uL, s.y + s.ny * uL, s.elevationM + 0.57 + (uL / BALLAST_DECK_HALF_M) * bank)
          );
          const tR = project(
            toWorld(s.x + s.nx * uR, s.y + s.ny * uR, s.elevationM + 0.57 + (uR / BALLAST_DECK_HALF_M) * bank)
          );
          primitives.push({
            kind: 'line',
            p1: tL,
            p2: tR,
            depth: (tL.depth + tR.depth) * 0.5 - 0.004,
            stroke: sleeperStroke,
            lineWidth: sleeperW,
          });
        }
      }

      // 2c. Ghi chuyển ray chữ X (Scissors Crossover 330 - 450 m): tà vẹt dài xuyên ngang, 4 ray cong chữ S, tim ghi & lưỡi ghi động
      const swCenterSample = getTrackSampleAt((CROSSOVER_START_M + CROSSOVER_END_M) * 0.5);
      for (let si = 0; si < SWITCH_SLEEPERS.length; si++) {
        const { u, sample: s } = SWITCH_SLEEPERS[si];
        const uSym = Math.min(u, 1 - u);
        const bank = (s.appliedCantMm / 1500) * 5.5;
        const outerBound = TRACK_CENTER_OFFSET_M + SLEEPER_HALF_LEN_M;
        if (uSym >= 0.24) {
          // Vùng giao cắt chữ X ở tâm: thanh tà vẹt dài nối liền ngang qua cả 2 tuyến
          const tL = project(
            toWorld(s.x - s.nx * outerBound, s.y - s.ny * outerBound, s.elevationM + 0.57 - (outerBound / BALLAST_DECK_HALF_M) * bank)
          );
          const tR = project(
            toWorld(s.x + s.nx * outerBound, s.y + s.ny * outerBound, s.elevationM + 0.57 + (outerBound / BALLAST_DECK_HALF_M) * bank)
          );
          primitives.push({
            kind: 'line',
            p1: tL,
            p2: tR,
            depth: (tL.depth + tR.depth) * 0.5 - 0.0042,
            stroke: sleeperStroke,
            lineWidth: sleeperW * 1.12,
          });
        } else {
          // Đoạn mở rộng lưỡi ghi: tà vẹt dài dần vào giữa theo nhánh rẽ (chừa khe ba-lát chữ V như thực tế)
          const reachIn = Math.min(-0.85, -3.9 + 15.0 * crossoverEaseS(uSym));
          for (const [uL, uR] of [
            [-outerBound, reachIn],
            [-reachIn, outerBound],
          ] as const) {
            const tL = project(
              toWorld(s.x + s.nx * uL, s.y + s.ny * uL, s.elevationM + 0.57 + (uL / BALLAST_DECK_HALF_M) * bank)
            );
            const tR = project(
              toWorld(s.x + s.nx * uR, s.y + s.ny * uR, s.elevationM + 0.57 + (uR / BALLAST_DECK_HALF_M) * bank)
            );
            primitives.push({
              kind: 'line',
              p1: tL,
              p2: tR,
              depth: (tL.depth + tR.depth) * 0.5 - 0.0042,
              stroke: sleeperStroke,
              lineWidth: sleeperW * 1.08,
            });
          }
        }
      }

      const swHasObs = curSim.obstacles.some(
        (o) => o.positionM >= CROSSOVER_START_M - 15 && o.positionM <= CROSSOVER_END_M + 15
      );
      const bladeThrowGapM = 1.25;
      const switchBranchCenter = (leg: 1 | 2, u: number): number => {
        const sVal = crossoverEaseS(u);
        const base =
          leg === 1
            ? -TRACK_CENTER_OFFSET_M + 2 * TRACK_CENTER_OFFSET_M * sVal
            : TRACK_CENTER_OFFSET_M - 2 * TRACK_CENTER_OFFSET_M * sVal;
        const isClosedForLeg = curSim.crossoverClosed && crossover.fromTrack === leg;
        if (isClosedForLeg) return base;
        // Khi lưỡi ghi mở (chế độ Đi thẳng hoặc chiều ngược): đầu lưỡi ghi tại u=0 và u=1 tách hở khỏi ray chính
        const entryOpen = u < 0.14 ? 1 - u / 0.14 : 0;
        const exitOpen = u > 0.86 ? (u - 0.86) / 0.14 : 0;
        const gapMag = Math.max(entryOpen, exitOpen) * bladeThrowGapM;
        const dirSign = u < 0.5 ? (leg === 1 ? 1 : -1) : leg === 1 ? -1 : 1;
        return base + dirSign * gapMag;
      };

      for (let i = 0; i < SWITCH_SEGMENTS.length; i++) {
        const seg = SWITCH_SEGMENTS[i];
        const { u0, u1, a, b } = seg;
        const bankA = (a.appliedCantMm / 1500) * 5.5;
        const bankB = (b.appliedCantMm / 1500) * 5.5;

        for (const leg of [1, 2] as const) {
          const isLegActive = curSim.crossoverClosed && crossover.fromTrack === leg;
          const c0 = switchBranchCenter(leg, u0);
          const c1 = switchBranchCenter(leg, u1);
          const status: 'idle' | 'active' | 'danger' = isLegActive
            ? swHasObs
              ? 'danger'
              : 'active'
            : 'idle';

          for (const sideGauge of [-RAIL_HALF_GAUGE_M, RAIL_HALF_GAUGE_M] as const) {
            const off0 = c0 + sideGauge;
            const off1 = c1 + sideGauge;
            const zA = a.elevationM + 0.74 + (off0 / BALLAST_DECK_HALF_M) * bankA;
            const zB = b.elevationM + 0.74 + (off1 / BALLAST_DECK_HALF_M) * bankB;
            const p1 = project(toWorld(a.x + a.nx * off0, a.y + a.ny * off0, zA));
            const p2 = project(toWorld(b.x + b.nx * off1, b.y + b.ny * off1, zB));
            const railDepth = (p1.depth + p2.depth) * 0.5;

            if (status === 'idle') {
              primitives.push({
                kind: 'line',
                p1,
                p2,
                depth: railDepth - 0.0074,
                stroke: railBaseIdle,
                lineWidth: railWebW * 0.96,
              });
              primitives.push({
                kind: 'line',
                p1,
                p2,
                depth: railDepth - 0.0087,
                stroke: railHeadIdle,
                lineWidth: railHeadW * 0.96,
              });
            } else {
              const col = status === 'danger' ? railColorDanger : railColorActive;
              primitives.push({
                kind: 'line',
                p1,
                p2,
                depth: railDepth - 0.0078,
                stroke: railBaseIdle,
                lineWidth: activeRailW + 0.45,
              });
              primitives.push({
                kind: 'line',
                p1,
                p2,
                depth: railDepth - 0.009,
                stroke: col,
                lineWidth: activeRailW,
              });
            }

            // Ray hộ bánh (check rail) tại khu vực giao cắt tim ghi chữ X ở giữa (u = 0.42..0.58)
            const uMid = (u0 + u1) * 0.5;
            if (uMid >= 0.42 && uMid <= 0.58) {
              const guardDir = sideGauge > 0 ? -0.68 : 0.68;
              const g1 = project(toWorld(a.x + a.nx * (off0 + guardDir), a.y + a.ny * (off0 + guardDir), zA));
              const g2 = project(toWorld(b.x + b.nx * (off1 + guardDir), b.y + b.ny * (off1 + guardDir), zB));
              primitives.push({
                kind: 'line',
                p1: g1,
                p2: g2,
                depth: (g1.depth + g2.depth) * 0.5 - 0.0082,
                stroke: railBaseIdle,
                lineWidth: railHeadW * 0.72,
              });
            }
          }
        }
      }

      // Đế tim ghi thép ở tâm chữ X & thanh kéo giằng lưỡi ghi ở hai đầu ghi 330 m / 450 m + hộp động cơ bẻ ghi
      for (const frogCenterU of [0, -RAIL_HALF_GAUGE_M, RAIL_HALF_GAUGE_M] as const) {
        const fA = project(
          toWorld(
            swCenterSample.x + swCenterSample.nx * (frogCenterU - 0.8),
            swCenterSample.y + swCenterSample.ny * (frogCenterU - 0.8),
            swCenterSample.elevationM + 0.67
          )
        );
        const fB = project(
          toWorld(
            swCenterSample.x + swCenterSample.nx * (frogCenterU + 0.8),
            swCenterSample.y + swCenterSample.ny * (frogCenterU + 0.8),
            swCenterSample.elevationM + 0.67
          )
        );
        primitives.push({
          kind: 'line',
          p1: fA,
          p2: fB,
          depth: (fA.depth + fB.depth) * 0.5 - 0.006,
          stroke: '#1e293b',
          lineWidth: Math.max(1.8, sleeperW * 1.4),
        });
      }

      for (const rodS of [CROSSOVER_START_M + 4, CROSSOVER_START_M + 9, CROSSOVER_END_M - 9, CROSSOVER_END_M - 4]) {
        const rs = getTrackSampleAt(rodS);
        const bank = (rs.appliedCantMm / 1500) * 5.5;
        for (const trCenter of [-TRACK_CENTER_OFFSET_M, TRACK_CENTER_OFFSET_M] as const) {
          const rL = project(
            toWorld(
              rs.x + rs.nx * (trCenter - RAIL_HALF_GAUGE_M),
              rs.y + rs.ny * (trCenter - RAIL_HALF_GAUGE_M),
              rs.elevationM + 0.68 + ((trCenter - RAIL_HALF_GAUGE_M) / BALLAST_DECK_HALF_M) * bank
            )
          );
          const rR = project(
            toWorld(
              rs.x + rs.nx * (trCenter + RAIL_HALF_GAUGE_M),
              rs.y + rs.ny * (trCenter + RAIL_HALF_GAUGE_M),
              rs.elevationM + 0.68 + ((trCenter + RAIL_HALF_GAUGE_M) / BALLAST_DECK_HALF_M) * bank
            )
          );
          primitives.push({
            kind: 'line',
            p1: rL,
            p2: rR,
            depth: (rL.depth + rR.depth) * 0.5 - 0.0068,
            stroke: darkMode ? '#94a3b8' : '#475569',
            lineWidth: Math.max(1.1, railHeadW * 1.05),
          });
        }
      }

      // Đèn bẻ ghi lùn mặt đất & mô-tơ chuyển ghi ở mép ngoài tại 330 m
      const motorSample = getTrackSampleAt(CROSSOVER_START_M + 2);
      const motorU = -BALLAST_DECK_HALF_M - 1.2;
      const motorBot = project(toWorld(motorSample.x + motorSample.nx * motorU, motorSample.y + motorSample.ny * motorU, motorSample.elevationM + 0.3));
      const motorTop = project(toWorld(motorSample.x + motorSample.nx * motorU, motorSample.y + motorSample.ny * motorU, motorSample.elevationM + 0.92));
      const motorLampCol = curSim.crossoverClosed ? (swHasObs ? '#ef4444' : '#38bdf8') : '#f59e0b';
      primitives.push({
        kind: 'line',
        p1: motorBot,
        p2: motorTop,
        depth: motorTop.depth - 0.014,
        stroke: '#334155',
        lineWidth: 1.8,
      });
      primitives.push({
        kind: 'line',
        p1: motorTop,
        p2: { sx: motorTop.sx, sy: motorTop.sy - 1.4, depth: motorTop.depth },
        depth: motorTop.depth - 0.015,
        stroke: motorLampCol,
        lineWidth: 2.6,
      });

      // 3. Vật cản 3D trên đường ray
      curSim.obstacles.forEach((obs) => {
        const s = getTrackSampleAt(obs.positionM);
        const offM = obs.track === 'both' ? 0 : trackOffsetMeters(obs.track as TrackId);
        const ox = s.x + s.nx * offM;
        const oy = s.y + s.ny * offM;
        const oz = s.elevationM + 0.78;
        const onRoute = isObstacleOnProjectedRoute(curSim, obs);
        const alertCol = onRoute ? '#ef4444' : '#f59e0b';

        if (obs.type === 'tree') {
          const pBase = project(toWorld(ox, oy, oz));
          const pTip = project(toWorld(ox, oy, oz + 8.5));
          const pL = project(toWorld(ox - s.nx * 10, oy - s.ny * 10, oz + 1.4));
          const pR = project(toWorld(ox + s.nx * 10, oy + s.ny * 10, oz + 1.4));
          primitives.push({
            kind: 'poly',
            pts: [pTip, pL, pR],
            depth: Math.min(pTip.depth, pBase.depth) - 0.03,
            fill: '#15803d',
            stroke: alertCol,
            lineWidth: 1.2,
          });
        } else {
          const half = obs.track === 'both' ? 12 : 7;
          const hTop = obs.type === 'bus' ? 5.6 : 4.5;
          const b1 = project(toWorld(ox - s.nx * half, oy - s.ny * half, oz + hTop));
          const b2 = project(toWorld(ox + s.nx * half, oy + s.ny * half, oz + hTop));
          const tx = Math.cos(s.headingRad) * 9;
          const ty = Math.sin(s.headingRad) * 9;
          const b3 = project(toWorld(ox + tx + s.nx * half, oy + ty + s.ny * half, oz + hTop));
          const b4 = project(toWorld(ox + tx - s.nx * half, oy + ty - s.ny * half, oz + hTop));
          primitives.push({
            kind: 'poly',
            pts: [b1, b2, b3, b4],
            depth: (b1.depth + b2.depth + b3.depth + b4.depth) * 0.25 - 0.03,
            fill: obs.type === 'bus' ? '#f59e0b' : '#78716c',
            stroke: alertCol,
            lineWidth: 1.3,
          });
        }
      });

      // 4. Đoàn tàu cao tốc 3D khớp nối nhiều toa đúng tỷ lệ kích thước và độ cong mũi khí động học
      const cameraEyePos: Vec3 = {
        x: cameraRef.current.x,
        y: cameraRef.current.y,
        z: cameraRef.current.z,
      };
      const hardwarePrimitives = buildTrackHardware3DPrimitives({
        blockSignals: curEval.blockSignals,
        triggeredSensors: curEval.triggeredSensors,
        obstacles: curSim.obstacles,
        trainTrack: curSim.trainTrack,
        trackCenterOffsetM: TRACK_CENTER_OFFSET_M,
        ballastDeckHalfM: BALLAST_DECK_HALF_M,
        darkMode,
        worldZScale: WORLD_Z_SCALE,
        worldXyScale: WORLD_XY_SCALE,
        toWorld,
        project,
        cameraEyePos,
      });
      primitives.push(...hardwarePrimitives);

      const trainPrimitives = buildHsrTrain3DPrimitives({
        trainPositionM: curSim.trainPositionM,
        trainTrack: curSim.trainTrack,
        crossoverClosed: curSim.crossoverClosed,
        trackCenterOffsetM: TRACK_CENTER_OFFSET_M,
        isBraking: curSim.brakeMode !== 'none',
        isCurveTrim: curSim.decelSource === 'en13803_curve',
        darkMode,
        worldZScale: WORLD_Z_SCALE,
        worldXyScale: WORLD_XY_SCALE,
        toWorld,
        project,
        cameraEyePos,
      });
      primitives.push(...trainPrimitives);

      primitives.sort((u, v) => v.depth - u.depth);

      for (let i = 0; i < primitives.length; i++) {
        const item = primitives[i];
        if (item.kind === 'poly') {
          if (item.pts.length < 3 || item.pts.some((point) => point.depth <= NEAR_PLANE)) continue;
          ctx.beginPath();
          ctx.moveTo(item.pts[0].sx, item.pts[0].sy);
          for (let j = 1; j < item.pts.length; j++) {
            ctx.lineTo(item.pts[j].sx, item.pts[j].sy);
          }
          ctx.closePath();
          ctx.fillStyle = item.fill;
          ctx.fill();
          if (item.stroke) {
            ctx.strokeStyle = item.stroke;
            ctx.lineWidth = item.lineWidth ?? 1;
            ctx.stroke();
          }
        } else {
          if (item.p1.depth <= NEAR_PLANE || item.p2.depth <= NEAR_PLANE) continue;
          ctx.beginPath();
          ctx.moveTo(item.p1.sx, item.p1.sy);
          ctx.lineTo(item.p2.sx, item.p2.sy);
          ctx.strokeStyle = item.stroke;
          ctx.lineWidth = item.lineWidth;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
      }

      ctx.restore();
      if (mode === 'detail' && movementKeysRef.current.size > 0) scheduleDraw();
    };

    scheduleDraw = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame((now) => {
        rafId = 0;
        if (now - lastDrawAt < 1000 / 30) {
          scheduleDraw();
          return;
        }
        lastDrawAt = now;
        drawFrame(now);
      });
    };
    scheduleDrawRef.current = scheduleDraw;
    syncCanvasSize();
    const resizeObs = new ResizeObserver(() => {
      syncCanvasSize();
      scheduleDraw();
    });
    resizeObs.observe(box);
    scheduleDraw();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      if (scheduleDrawRef.current === scheduleDraw) scheduleDrawRef.current = null;
    };
  }, [isActive, mode]);

  useEffect(() => {
    scheduleDrawRef.current?.();
  }, [evaluation, focusMode, isDark, sim]);

  return (
    <div
      data-testid="topology-3d-panel"
      style={{
        borderRadius: token.borderRadius,
        border: `1px solid ${token.colorBorderSecondary}`,
        background: isDark ? '#0f172a' : '#fafafa',
        padding: '10px 12px 8px',
      }}
    >
      <Flex justify="space-between" align="center" wrap="wrap" gap={6} style={{ marginBottom: 6 }}>
        <Typography.Text strong style={{ fontSize: 12.5 }}>
          Mô hình Địa hình & Đường ray 3D
        </Typography.Text>
        {mode === 'preview' ? (
          <Button size="small" type="primary" ghost icon={<EyeOutlined />} onClick={onOpenDetails}>
            Xem chi tiết
          </Button>
        ) : (
          <Space size={4} wrap>
            <Tooltip title="Phóng to góc nhìn 3D">
              <Button
                size="small"
                aria-label="Phóng to góc nhìn 3D"
                icon={<ZoomInOutlined />}
                onClick={() => {
                  cameraRef.current.zoom = Math.min(MAX_ZOOM, cameraRef.current.zoom * 1.25);
                  scheduleDrawRef.current?.();
                }}
              />
            </Tooltip>
            <Tooltip title="Thu nhỏ góc nhìn 3D">
              <Button
                size="small"
                aria-label="Thu nhỏ góc nhìn 3D"
                icon={<ZoomOutOutlined />}
                onClick={() => {
                  cameraRef.current.zoom = Math.max(MIN_ZOOM, cameraRef.current.zoom / 1.25);
                  scheduleDrawRef.current?.();
                }}
              />
            </Tooltip>
            <Tooltip title={focusMode === 'train' ? 'Nhấp để mở khóa và thoát Theo tàu' : 'Khóa góc nhìn bám sát theo tàu (chỉ cho phép phóng to / thu nhỏ)'}>
              <Button
                size="small"
                icon={<AimOutlined />}
                type={focusMode === 'train' ? 'primary' : 'default'}
                ghost={focusMode === 'train'}
                onClick={() => {
                  setFocusMode((prev) => {
                    const next = prev === 'train' ? 'none' : 'train';
                    movementKeysRef.current.clear();
                    movementFastRef.current = false;
                    dragRef.current.active = false;
                    if (next === 'train') {
                      cameraRef.current.zoom = Math.max(1.4, cameraRef.current.zoom);
                    }
                    return next;
                  });
                  scheduleDrawRef.current?.();
                }}
              >
                Theo tàu
              </Button>
            </Tooltip>
            <Tooltip title={focusMode === 'train' ? 'Tắt Theo tàu để đặt lại góc nhìn 3D' : 'Đặt lại góc nhìn 3D'}>
              <Button
                size="small"
                aria-label="Đặt lại góc nhìn 3D"
                icon={<ReloadOutlined />}
                disabled={focusMode === 'train'}
                onClick={() => {
                  setFocusMode('none');
                  movementKeysRef.current.clear();
                  movementFastRef.current = false;
                  cameraRef.current = {
                    ...DEFAULT_CAMERA_POSITION,
                    yaw: DEFAULT_YAW,
                    pitch: DEFAULT_PITCH,
                    zoom: DEFAULT_ZOOM,
                  };
                  scheduleDrawRef.current?.();
                }}
              />
            </Tooltip>
          </Space>
        )}
      </Flex>

      <div
        ref={containerRef}
        style={{
          position: 'relative',
          width: '100%',
          height: mode === 'detail' ? 'min(62vh, 680px)' : 262,
          minHeight: mode === 'detail' ? 340 : undefined,
          borderRadius: token.borderRadiusSM,
          border: `1px solid ${token.colorBorderSecondary}`,
          overflow: 'hidden',
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid="topology-3d-canvas"
          style={{
            display: 'block',
            cursor: mode === 'detail' ? (focusMode === 'train' ? 'ns-resize' : 'grab') : 'default',
            touchAction: mode === 'detail' ? 'none' : 'auto',
            pointerEvents: mode === 'detail' ? 'auto' : 'none',
          }}
          onPointerDown={mode === 'detail' ? (e) => {
            if (focusModeRef.current === 'train') return;
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = {
              active: true,
              lastX: e.clientX,
              lastY: e.clientY,
            };
          } : undefined}
          onPointerMove={mode === 'detail' ? (e) => {
            if (focusModeRef.current === 'train' || !dragRef.current.active) return;
            const dx = e.clientX - dragRef.current.lastX;
            const dy = e.clientY - dragRef.current.lastY;
            dragRef.current.lastX = e.clientX;
            dragRef.current.lastY = e.clientY;
            cameraRef.current.yaw = wrapCameraAngle(cameraRef.current.yaw + dx * 0.01);
            cameraRef.current.pitch = wrapCameraAngle(cameraRef.current.pitch + dy * 0.01);
            scheduleDrawRef.current?.();
          } : undefined}
          onPointerUp={mode === 'detail' ? (e) => {
            dragRef.current.active = false;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
            scheduleDrawRef.current?.();
          } : undefined}
          onPointerCancel={mode === 'detail' ? () => {
            dragRef.current.active = false;
          } : undefined}
        />
        {mode === 'detail' && <div
          style={{
            position: 'absolute',
            left: 8,
            bottom: 8,
            padding: '2px 8px',
            borderRadius: 4,
            fontSize: 10.5,
            background: isDark ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.86)',
            color: token.colorTextSecondary,
            border: `1px solid ${token.colorBorderSecondary}`,
            pointerEvents: 'none',
          }}
        >
          {focusMode === 'train'
            ? 'Đang khóa theo tàu · Cuộn chuột để phóng to / thu nhỏ'
            : 'Kéo để đổi hướng nhìn · Cuộn chuột để thu phóng · WASD để di chuyển · E/Q lên/xuống · Shift để đi nhanh'}
        </div>}
      </div>
    </div>
  );
};

export const Topology3DView: React.FC<Topology3DViewProps> = (props) => {
  const { token } = theme.useToken();
  const [detailOpen, setDetailOpen] = useState(false);

  return (
    <>
      <Topology3DScene
        {...props}
        isActive={!detailOpen}
        mode="preview"
        onOpenDetails={() => setDetailOpen(true)}
      />
      <Modal
        centered
        width="min(1120px, calc(100vw - 32px))"
        destroyOnHidden
        open={detailOpen}
        onCancel={() => setDetailOpen(false)}
        title="Chi tiết mô hình Địa hình & Đường ray 3D"
        styles={{
          container: {
            boxShadow: 'none',
            border: `1px solid ${token.colorBorder}`,
          },
        }}
        footer={[
          <Button key="close" onClick={() => setDetailOpen(false)}>
            Đóng
          </Button>,
        ]}
      >
        {detailOpen && <Topology3DScene {...props} isActive mode="detail" />}
      </Modal>
    </>
  );
};
