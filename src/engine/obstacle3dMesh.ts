import { getTrackSampleAt, isObstacleOnProjectedRoute, MODEL_LENGTH_M } from './physics';
import type { ProjectedPt, Train3DPrimitive, Vec3 } from './train3dMesh';
import type { ObstacleItem, SimulationState } from '../types/signalling';

interface LocalBasis {
  origin: Vec3;
  right: Vec3;
  up: Vec3;
  fwd: Vec3;
}

const SUN_DIR: Vec3 = { x: 0.48, y: -0.42, z: 0.76 };

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function shadeHex(hex: string, factor: number): string {
  const m = hex.replace('#', '');
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  const f = Math.max(0.55, Math.min(1.18, factor));
  return `rgb(${Math.min(255, Math.round(r * f))}, ${Math.min(
    255,
    Math.round(g * f)
  )}, ${Math.min(255, Math.round(b * f))})`;
}

export function buildObstacle3DPrimitives(params: {
  sim: SimulationState;
  trackCenterOffsetM: number;
  ballastDeckHalfM: number;
  worldZScale: number;
  worldXyScale: number;
  toWorld: (xM: number, yM: number, elevM: number) => Vec3;
  project: (v: Vec3) => ProjectedPt;
  cameraEyePos: Vec3;
}): Train3DPrimitive[] {
  const {
    sim,
    trackCenterOffsetM,
    ballastDeckHalfM,
    worldZScale,
    worldXyScale,
    toWorld,
    project,
    cameraEyePos,
  } = params;

  const out: Train3DPrimitive[] = [];
  const gradeZSlope = worldZScale / worldXyScale;

  const makeBasis = (posM: number, offsetU: number, elevAddM: number): LocalBasis => {
    const wrapped = ((posM % MODEL_LENGTH_M) + MODEL_LENGTH_M) % MODEL_LENGTH_M;
    const s = getTrackSampleAt(wrapped);
    const bankZ = (s.appliedCantMm / 1500) * 5.5 * (offsetU / ballastDeckHalfM);
    const origin = toWorld(
      s.x + s.nx * offsetU,
      s.y + s.ny * offsetU,
      s.elevationM + elevAddM + bankZ
    );
    const fwd = normalize3({
      x: Math.cos(s.headingRad),
      y: Math.sin(s.headingRad),
      z: (s.gradePermille / 1000) * gradeZSlope,
    });
    const bankTan = (s.appliedCantMm / 1500) * 0.22;
    const right = normalize3({
      x: s.nx,
      y: s.ny,
      z: bankTan,
    });
    const up = normalize3(cross3(right, fwd));
    return { origin, right, up, fwd };
  };

  const ptAt = (b: LocalBasis, sideW: number, fwdW: number, upW: number): Vec3 => ({
    x: b.origin.x + b.right.x * sideW + b.fwd.x * fwdW + b.up.x * upW,
    y: b.origin.y + b.right.y * sideW + b.fwd.y * fwdW + b.up.y * upW,
    z: b.origin.z + b.right.z * sideW + b.fwd.z * fwdW + b.up.z * upW,
  });

  const emitPoly = (
    wPts: Vec3[],
    hex: string,
    depthBias = 0,
    stroke?: string,
    lineWidth = 0.5,
    skipCull = false
  ) => {
    if (wPts.length < 3) return;
    const e1 = { x: wPts[1].x - wPts[0].x, y: wPts[1].y - wPts[0].y, z: wPts[1].z - wPts[0].z };
    const e2 = { x: wPts[2].x - wPts[0].x, y: wPts[2].y - wPts[0].y, z: wPts[2].z - wPts[0].z };
    const normal = normalize3(cross3(e1, e2));
    const centroid = wPts.reduce(
      (acc, p) => ({
        x: acc.x + p.x / wPts.length,
        y: acc.y + p.y / wPts.length,
        z: acc.z + p.z / wPts.length,
      }),
      { x: 0, y: 0, z: 0 }
    );
    const toCam = {
      x: cameraEyePos.x - centroid.x,
      y: cameraEyePos.y - centroid.y,
      z: cameraEyePos.z - centroid.z,
    };
    if (!skipCull && dot3(normal, toCam) < 0) return;

    const shade = 0.76 + 0.3 * Math.max(-0.5, dot3(normal, SUN_DIR));
    const pts = wPts.map(project);
    const avgDepth = pts.reduce((sum, p) => sum + p.depth, 0) / pts.length;
    out.push({
      kind: 'poly',
      pts,
      depth: avgDepth + depthBias,
      fill: shadeHex(hex, shade),
      stroke,
      lineWidth,
    });
  };

  const emitBox = (
    b: LocalBasis,
    s0: number,
    s1: number,
    f0: number,
    f1: number,
    z0: number,
    z1: number,
    colors: { top: string; side: string; end: string; stroke?: string },
    depthBias: number
  ) => {
    const lbb = ptAt(b, s0, f0, z0);
    const rbb = ptAt(b, s1, f0, z0);
    const lfb = ptAt(b, s0, f1, z0);
    const rfb = ptAt(b, s1, f1, z0);
    const lbt = ptAt(b, s0, f0, z1);
    const rbt = ptAt(b, s1, f0, z1);
    const lft = ptAt(b, s0, f1, z1);
    const rft = ptAt(b, s1, f1, z1);

    emitPoly([lbt, rbt, rft, lft], colors.top, depthBias, colors.stroke, 0.55);
    emitPoly([rbb, rfb, rft, rbt], colors.side, depthBias, colors.stroke, 0.55);
    emitPoly([lbb, lbt, lft, lfb], colors.side, depthBias, colors.stroke, 0.55);
    emitPoly([lfb, lft, rft, rfb], colors.end, depthBias, colors.stroke, 0.55);
    emitPoly([lbb, rbb, rbt, lbt], colors.end, depthBias, colors.stroke, 0.55);
  };

  /** Kim tự tháp 4 mặt 3D (dùng cho tán cây thông & đỉnh đá góc cạnh). */
  const emitPyramid = (
    b: LocalBasis,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    zBase: number,
    zTip: number,
    fillHex: string,
    strokeHex: string,
    depthBias: number
  ) => {
    const p0 = ptAt(b, cx - rx, cy - ry, zBase);
    const p1 = ptAt(b, cx + rx, cy - ry, zBase);
    const p2 = ptAt(b, cx + rx, cy + ry, zBase);
    const p3 = ptAt(b, cx - rx, cy + ry, zBase);
    const tip = ptAt(b, cx, cy, zTip);

    // Các mặt tam giác hướng pháp tuyến ra ngoài
    emitPoly([p0, p1, tip], fillHex, depthBias, strokeHex, 0.55);
    emitPoly([p1, p2, tip], fillHex, depthBias, strokeHex, 0.55);
    emitPoly([p2, p3, tip], fillHex, depthBias, strokeHex, 0.55);
    emitPoly([p3, p0, tip], fillHex, depthBias, strokeHex, 0.55);
  };

  const emitTree = (obs: ObstacleItem, b: LocalBasis, alertCol: string) => {
    const scale = obs.track === 'both' ? 1.25 : 1.0;
    // Thân cây gỗ 3D
    emitBox(
      b,
      -0.0014 * scale,
      0.0014 * scale,
      -0.0014 * scale,
      0.0014 * scale,
      0,
      0.0075 * scale,
      { top: '#78350f', side: '#78350f', end: '#652b0d', stroke: '#451a03' },
      -0.011
    );
    // 2 tầng tán lá 3D chóp nhọn
    emitPyramid(
      b,
      0,
      0,
      0.0076 * scale,
      0.0076 * scale,
      0.0055 * scale,
      0.0165 * scale,
      '#15803d',
      alertCol,
      -0.0116
    );
    emitPyramid(
      b,
      0,
      0,
      0.0054 * scale,
      0.0054 * scale,
      0.012 * scale,
      0.0235 * scale,
      '#22c55e',
      alertCol,
      -0.0122
    );
  };

  const emitRock = (obs: ObstacleItem, b: LocalBasis, alertCol: string) => {
    const scale = obs.track === 'both' ? 1.35 : 1.0;
    // Khối đá tảng chính vát cạnh 3D
    emitBox(
      b,
      -0.0058 * scale,
      0.0052 * scale,
      -0.0048 * scale,
      0.0046 * scale,
      0,
      0.0062 * scale,
      { top: '#a8a29e', side: '#78716c', end: '#57534e', stroke: alertCol },
      -0.0114
    );
    emitPyramid(
      b,
      -0.0003 * scale,
      -0.0001 * scale,
      0.0055 * scale,
      0.0047 * scale,
      0.0062 * scale,
      0.0118 * scale,
      '#8d8680',
      alertCol,
      -0.0118
    );
    // Tảng đá nhỏ bên cạnh tạo cụm sạt lở tự nhiên
    emitBox(
      b,
      0.0026 * scale,
      0.0072 * scale,
      0.0012 * scale,
      0.0056 * scale,
      0,
      0.0042 * scale,
      { top: '#a8a29e', side: '#78716c', end: '#57534e', stroke: alertCol },
      -0.0115
    );
    emitPyramid(
      b,
      0.0049 * scale,
      0.0034 * scale,
      0.0023 * scale,
      0.0022 * scale,
      0.0042 * scale,
      0.0074 * scale,
      '#78716c',
      alertCol,
      -0.0119
    );
  };

  for (let i = 0; i < sim.obstacles.length; i++) {
    const obs = sim.obstacles[i];
    const offM =
      obs.track === 'both'
        ? 0
        : obs.track === 1
        ? -trackCenterOffsetM
        : trackCenterOffsetM;
    const basis = makeBasis(obs.positionM, offM, 0.72);
    const onRoute = isObstacleOnProjectedRoute(sim, obs);
    const alertCol = onRoute ? '#ef4444' : '#f59e0b';

    if (obs.type === 'tree') {
      emitTree(obs, basis, alertCol);
    } else {
      emitRock(obs, basis, alertCol);
    }
  }

  return out;
}
