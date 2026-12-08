import {
  getTrackSampleAt,
  getTrainSampleTrackAtM,
  MODEL_LENGTH_M,
} from './physics';
import type { TrackId } from '../types/signalling';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPt {
  sx: number;
  sy: number;
  depth: number;
}

export interface Train3DQuad {
  kind: 'poly';
  pts: ProjectedPt[];
  depth: number;
  fill: string;
  stroke?: string;
  lineWidth?: number;
}

export interface Train3DLine {
  kind: 'line';
  p1: ProjectedPt;
  p2: ProjectedPt;
  depth: number;
  stroke: string;
  lineWidth: number;
}

export type Train3DPrimitive = Train3DQuad | Train3DLine;

interface TrainFrame {
  origin: Vec3;
  right: Vec3;
  up: Vec3;
  fwd: Vec3;
}

// Kích thước chuẩn đẳng hướng (1:1:1) khớp bề rộng hai thanh ray ±3.5 m trên tuyến đường sắt đôi (±9.0 m) và tỷ lệ H/W ~ 1.16
const HALF_W = 0.0074;
const BOGIE_TOP = 0.0020;
const BELT_BOT = 0.0033;
const SILL_TOP = 0.0052;
const WIN_BOT = 0.0068;
const WIN_TOP = 0.0124;
const SHOULDER_Z = 0.0148;
const ROOF_OUTER_Z = 0.0166;
const ROOF_Z = 0.0172;

// 8 điểm tiết diện bo tròn khí động học chuẩn của thân tàu cao tốc (dùng chung cho cả thân toa và chóp mũi để nối liền không gãy khúc)
const COACH_PROFILE: ReadonlyArray<{ s: number; z: number }> = [
  { s: 0.72, z: BOGIE_TOP },
  { s: 0.96, z: BELT_BOT },
  { s: 1.0, z: SILL_TOP },
  { s: 0.99, z: WIN_BOT },
  { s: 0.94, z: WIN_TOP },
  { s: 0.78, z: SHOULDER_Z },
  { s: 0.44, z: ROOF_OUTER_Z },
  { s: 0.0, z: ROOF_Z },
];

const SUN_DIR: Vec3 = { x: 0.48, y: -0.42, z: 0.76 };

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function addScaled3(a: Vec3, b: Vec3, s: number): Vec3 {
  return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s };
}

function mixVec3(a: Vec3, b: Vec3, u: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
  };
}

function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dotVec3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function shadeHex(hex: string, factor: number): string {
  const m = hex.replace('#', '');
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  const f = Math.max(0.58, Math.min(1.18, factor));
  return `rgb(${Math.min(255, Math.round(r * f))}, ${Math.min(
    255,
    Math.round(g * f)
  )}, ${Math.min(255, Math.round(b * f))})`;
}

export function buildHsrTrain3DPrimitives(params: {
  trainPositionM: number;
  trainTrack: TrackId;
  crossoverClosed: boolean;
  trackCenterOffsetM: number;
  isBraking: boolean;
  isCurveTrim: boolean;
  darkMode: boolean;
  worldZScale: number;
  worldXyScale: number;
  toWorld: (xM: number, yM: number, elevM: number) => Vec3;
  project: (v: Vec3) => ProjectedPt;
  cameraEyePos: Vec3;
}): Train3DPrimitive[] {
  const {
    trainPositionM,
    trainTrack,
    crossoverClosed,
    trackCenterOffsetM,
    isBraking,
    isCurveTrim,
    darkMode,
    worldZScale,
    worldXyScale,
    toWorld,
    project,
    cameraEyePos,
  } = params;

  const out: Train3DPrimitive[] = [];
  const gradeZSlope = worldZScale / worldXyScale;

  const frameAt = (sM: number): TrainFrame => {
    const wrapped = ((sM % MODEL_LENGTH_M) + MODEL_LENGTH_M) % MODEL_LENGTH_M;
    const s = getTrackSampleAt(wrapped);
    const { trackPos, dTrackPerM } = getTrainSampleTrackAtM(
      wrapped,
      trainPositionM,
      trainTrack,
      crossoverClosed
    );
    const offsetM = (trackPos - 1.5) * 2 * trackCenterOffsetM;
    const dOffsetPerM = dTrackPerM * 2 * trackCenterOffsetM;

    const bankZ = (s.appliedCantMm / 1500) * 5.5 * (offsetM / 15.6);
    const origin = toWorld(
      s.x + s.nx * offsetM,
      s.y + s.ny * offsetM,
      s.elevationM + 0.72 + bankZ
    );
    const cosH = Math.cos(s.headingRad);
    const sinH = Math.sin(s.headingRad);
    const fx = cosH + s.nx * dOffsetPerM;
    const fy = sinH + s.ny * dOffsetPerM;
    const horizLen = Math.hypot(fx, fy) || 1;
    const ux = fx / horizLen;
    const uy = fy / horizLen;

    const fwd = normalizeVec3({
      x: ux,
      y: uy,
      z: (s.gradePermille / 1000) * gradeZSlope,
    });
    const bankTan = (s.appliedCantMm / 1500) * 0.22;
    const right = normalizeVec3({
      x: uy,
      y: -ux,
      z: bankTan,
    });
    const up = normalizeVec3(crossVec3(right, fwd));
    return { origin, right, up, fwd };
  };

  const evalLocal = (fr: TrainFrame, sideFrac: number, heightW: number): Vec3 => {
    const p1 = addScaled3(fr.origin, fr.right, sideFrac * HALF_W);
    return addScaled3(p1, fr.up, heightW);
  };

  const emitFace = (
    wPts: [Vec3, Vec3, Vec3, Vec3],
    baseHex: string,
    depthBias = 0,
    stroke?: string,
    lineWidth = 0.5,
    skipCull = false
  ) => {
    const edge1 = { x: wPts[1].x - wPts[0].x, y: wPts[1].y - wPts[0].y, z: wPts[1].z - wPts[0].z };
    const edge2 = { x: wPts[2].x - wPts[0].x, y: wPts[2].y - wPts[0].y, z: wPts[2].z - wPts[0].z };
    const normal = normalizeVec3(crossVec3(edge1, edge2));
    const centroid = {
      x: (wPts[0].x + wPts[1].x + wPts[2].x + wPts[3].x) * 0.25,
      y: (wPts[0].y + wPts[1].y + wPts[2].y + wPts[3].y) * 0.25,
      z: (wPts[0].z + wPts[1].z + wPts[2].z + wPts[3].z) * 0.25,
    };
    const toCam = {
      x: cameraEyePos.x - centroid.x,
      y: cameraEyePos.y - centroid.y,
      z: cameraEyePos.z - centroid.z,
    };
    if (!skipCull && dotVec3(normal, toCam) < 0) return;

    const shade = 0.78 + 0.28 * Math.max(-0.5, dotVec3(normal, SUN_DIR));
    const p0 = project(wPts[0]);
    const p1 = project(wPts[1]);
    const p2 = project(wPts[2]);
    const p3 = project(wPts[3]);
    out.push({
      kind: 'poly',
      pts: [p0, p1, p2, p3],
      depth: (p0.depth + p1.depth + p2.depth + p3.depth) * 0.25 + depthBias,
      fill: shadeHex(baseHex, shade),
      stroke,
      lineWidth,
    });
  };

  const liveryBlue = '#1652c4';
  const roofBlue = '#2563eb';
  const roofHighlight = '#3b82f6';
  const silverStripe = '#bcc5d1';
  const doorYellow = '#f59e0b';
  const amberSkirt = '#d97706';
  const blackNose = '#111827';
  const darkGlass = '#1e293b';
  const glassTint = '#28364a';
  const wheelSteel = '#475569';

  // 3 toa khớp nối liền mạch theo tỷ lệ thực tế (toa dẫn nối khớp hoàn toàn với mũi 28 m tại s-28)
  const coachSpecs = [
    { backM: 72, frontM: 28, isLeadCar: true, hasPanto: true },
    { backM: 122, frontM: 74, isLeadCar: false, hasPanto: false },
    { backM: 172, frontM: 124, isLeadCar: false, hasPanto: false },
  ];

  for (let ci = 0; ci < coachSpecs.length; ci++) {
    const spec = coachSpecs[ci];
    const subSegs = 4;
    const totalM = spec.backM - spec.frontM;

    for (let si = 0; si < subSegs; si++) {
      const sBack = trainPositionM - (spec.backM - (si / subSegs) * totalM);
      const sFront = trainPositionM - (spec.backM - ((si + 1) / subSegs) * totalM);
      const frB = frameAt(sBack);
      const frF = frameAt(sFront);

      for (const side of [-1, 1] as const) {
        for (let pi = 0; pi < COACH_PROFILE.length - 1; pi++) {
          const pLow = COACH_PROFILE[pi];
          const pHigh = COACH_PROFILE[pi + 1];

          const b0 = evalLocal(frB, side * pLow.s, pLow.z);
          const f0 = evalLocal(frF, side * pLow.s, pLow.z);
          const f1 = evalLocal(frF, side * pHigh.s, pHigh.z);
          const b1 = evalLocal(frB, side * pHigh.s, pHigh.z);

          const quad: [Vec3, Vec3, Vec3, Vec3] =
            side > 0 ? [b0, f0, f1, b1] : [b0, b1, f1, f0];

          let bandHex = liveryBlue;
          if (pi === 0) bandHex = amberSkirt;
          else if (pi === 1) bandHex = silverStripe;
          else if (pi >= 5) bandHex = pi === 6 ? roofHighlight : roofBlue;

          emitFace(quad, bandHex, -0.012);

          // Dải cửa sổ kính nhiều ô chia khung đứng trên vách chính (pi === 3)
          if (pi === 3) {
            const interpFrame = (u: number): TrainFrame => ({
              origin: mixVec3(frB.origin, frF.origin, u),
              right: frB.right,
              up: frB.up,
              fwd: frB.fwd,
            });

            // Ô cửa sổ ở phân đoạn giữa (bỏ chừa khoảng trống cho cửa vàng ở hai đầu toa)
            const hasDoorStart = si === 0;
            const hasDoorEnd = si === subSegs - 1;
            const winRangeStart = hasDoorStart ? 0.34 : 0.06;
            const winRangeEnd = hasDoorEnd ? 0.66 : 0.94;
            const panes = hasDoorStart || hasDoorEnd ? 2 : 3;
            const span = (winRangeEnd - winRangeStart) / panes;

            for (let wi = 0; wi < panes; wi++) {
              const u0 = winRangeStart + wi * span + 0.02;
              const u1 = winRangeStart + (wi + 1) * span - 0.03;
              if (u1 <= u0) continue;
              const wFr0 = interpFrame(u0);
              const wFr1 = interpFrame(u1);
              // Đẩy nhẹ s thêm +0.015 theo phương ngang để kính không bị mặt thân xanh che lấp
              const wb0 = evalLocal(wFr0, side * 1.005, WIN_BOT);
              const wf0 = evalLocal(wFr1, side * 1.005, WIN_BOT);
              const wf1 = evalLocal(wFr1, side * 0.955, WIN_TOP);
              const wb1 = evalLocal(wFr0, side * 0.955, WIN_TOP);
              const wQuad: [Vec3, Vec3, Vec3, Vec3] =
                side > 0 ? [wb0, wf0, wf1, wb1] : [wb0, wb1, wf1, wf0];
              emitFace(wQuad, darkGlass, -0.0145, '#334155', 0.3);
            }

            // Cửa hành khách màu vàng đặc trưng ở hai đầu mỗi toa (theo ảnh mẫu)
            if (hasDoorStart || hasDoorEnd) {
              const du0 = hasDoorStart ? 0.06 : 0.72;
              const du1 = du0 + 0.22;
              const dFr0 = interpFrame(du0);
              const dFr1 = interpFrame(du1);
              const db0 = evalLocal(dFr0, side * 1.01, BELT_BOT + 0.0002);
              const df0 = evalLocal(dFr1, side * 1.01, BELT_BOT + 0.0002);
              const df1 = evalLocal(dFr1, side * 0.95, WIN_TOP + 0.0008);
              const db1 = evalLocal(dFr0, side * 0.95, WIN_TOP + 0.0008);
              const dQuad: [Vec3, Vec3, Vec3, Vec3] =
                side > 0 ? [db0, df0, df1, db1] : [db0, db1, df1, df0];
              emitFace(dQuad, doorYellow, -0.0155, '#b45309', 0.35);

              // Kính đứng nhỏ trên cánh cửa vàng
              const gw0 = interpFrame(du0 + 0.06);
              const gw1 = interpFrame(du1 - 0.06);
              const gQuad: [Vec3, Vec3, Vec3, Vec3] =
                side > 0
                  ? [
                      evalLocal(gw0, side * 1.018, WIN_BOT + 0.0004),
                      evalLocal(gw1, side * 1.018, WIN_BOT + 0.0004),
                      evalLocal(gw1, side * 0.97, WIN_TOP + 0.0002),
                      evalLocal(gw0, side * 0.97, WIN_TOP + 0.0002),
                    ]
                  : [
                      evalLocal(gw0, side * 1.018, WIN_BOT + 0.0004),
                      evalLocal(gw0, side * 0.97, WIN_TOP + 0.0002),
                      evalLocal(gw1, side * 0.97, WIN_TOP + 0.0002),
                      evalLocal(gw1, side * 1.018, WIN_BOT + 0.0004),
                    ];
              emitFace(gQuad, glassTint, -0.0165);
            }
          }
        }
      }

      // Giá chuyển hướng & bánh xe thép gắn thấp gọn dưới gầm ở hai đầu toa
      if (si === 0 || si === subSegs - 1) {
        const bogCenterM = (sBack + sFront) * 0.5;
        const bogB = frameAt(bogCenterM - 4.2);
        const bogF = frameAt(bogCenterM + 4.2);
        for (const side of [-1, 1] as const) {
          const wb0 = evalLocal(bogB, side * 0.72, 0.0001);
          const wf0 = evalLocal(bogF, side * 0.72, 0.0001);
          const wf1 = evalLocal(bogF, side * 0.72, BOGIE_TOP + 0.0004);
          const wb1 = evalLocal(bogB, side * 0.72, BOGIE_TOP + 0.0004);
          const bQuad: [Vec3, Vec3, Vec3, Vec3] =
            side > 0 ? [wb0, wf0, wf1, wb1] : [wb0, wb1, wf1, wf0];
          emitFace(bQuad, wheelSteel, -0.01, '#1e293b', 0.4);
        }
      }
    }

    // Cụm điều hòa 3D thấp mảnh trên nóc toa (bên cạnh hai đầu toa giống ảnh mẫu)
    const acCenter = trainPositionM - (spec.frontM + totalM * 0.28);
    const acB = frameAt(acCenter - 2.8);
    const acF = frameAt(acCenter + 2.8);
    const acTopZ = ROOF_Z + 0.0012;
    const acW = 0.26;
    emitFace(
      [
        evalLocal(acB, -acW, acTopZ),
        evalLocal(acB, acW, acTopZ),
        evalLocal(acF, acW, acTopZ),
        evalLocal(acF, -acW, acTopZ),
      ],
      blackNose,
      -0.018
    );
    for (const side of [-1, 1] as const) {
      const sb0 = evalLocal(acB, side * acW, ROOF_OUTER_Z + 0.0002);
      const sf0 = evalLocal(acF, side * acW, ROOF_OUTER_Z + 0.0002);
      const sf1 = evalLocal(acF, side * acW, acTopZ);
      const sb1 = evalLocal(acB, side * acW, acTopZ);
      emitFace(side > 0 ? [sb0, sf0, sf1, sb1] : [sb0, sb1, sf1, sf0], '#334155', -0.017);
    }

    // Cần tiếp điện hình thoi mảnh gọn nằm ở nửa sau toa dẫn
    if (spec.hasPanto) {
      const pantoFr = frameAt(trainPositionM - (spec.backM - 10));
      const pBase = project(evalLocal(pantoFr, 0, ROOF_Z + 0.0006));
      const pF = project(addScaled3(evalLocal(pantoFr, 0, ROOF_Z + 0.0032), pantoFr.fwd, 0.0085));
      const pB = project(addScaled3(evalLocal(pantoFr, 0, ROOF_Z + 0.0032), pantoFr.fwd, -0.0085));
      const pTop = project(evalLocal(pantoFr, 0, ROOF_Z + 0.0058));
      const bowL = project(evalLocal(pantoFr, -0.52, ROOF_Z + 0.0058));
      const bowR = project(evalLocal(pantoFr, 0.52, ROOF_Z + 0.0058));
      const pDepth = Math.min(pTop.depth, pBase.depth) - 0.024;
      const pCol = darkMode ? '#e2e8f0' : '#475569';
      for (const [pa, pb] of [
        [pBase, pF],
        [pBase, pB],
        [pF, pTop],
        [pB, pTop],
        [bowL, bowR],
      ]) {
        out.push({
          kind: 'line',
          p1: pa,
          p2: pb,
          depth: pDepth,
          stroke: pCol,
          lineWidth: 1.0,
        });
      }
    }

    // Màng cao su nối khớp đen giữa hai toa & nắp đuôi bo gọn cuối đoàn tàu
    if (ci > 0) {
      const gangB = frameAt(trainPositionM - spec.frontM);
      const gangF = frameAt(trainPositionM - coachSpecs[ci - 1].backM);
      for (const side of [-1, 1] as const) {
        const gb0 = evalLocal(gangB, side * 0.88, BELT_BOT);
        const gf0 = evalLocal(gangF, side * 0.88, BELT_BOT);
        const gf1 = evalLocal(gangF, side * 0.72, SHOULDER_Z);
        const gb1 = evalLocal(gangB, side * 0.72, SHOULDER_Z);
        emitFace(side > 0 ? [gb0, gf0, gf1, gb1] : [gb0, gb1, gf1, gf0], blackNose, -0.011);
      }
      emitFace(
        [
          evalLocal(gangB, -0.72, SHOULDER_Z),
          evalLocal(gangB, 0.72, SHOULDER_Z),
          evalLocal(gangF, 0.72, SHOULDER_Z),
          evalLocal(gangF, -0.72, SHOULDER_Z),
        ],
        blackNose,
        -0.011
      );
    }

    if (ci === coachSpecs.length - 1) {
      const tailFr = frameAt(trainPositionM - spec.backM);
      emitFace(
        [
          evalLocal(tailFr, -0.72, BELT_BOT),
          evalLocal(tailFr, 0.72, BELT_BOT),
          evalLocal(tailFr, 0.62, SHOULDER_Z),
          evalLocal(tailFr, -0.62, SHOULDER_Z),
        ],
        '#991b1b',
        -0.014,
        undefined,
        0,
        true
      );
    }
  }

  // Phần mũi tàu cao tốc thuôn mượt 10 lát cắt nối liền thân toa dẫn từ s-28 m -> chóp s=0 m
  const noseLenM = 28;
  const noseSteps = 10;
  const noseSections: Array<{
    t: number;
    fr: TrainFrame;
    wScale: number;
    topZ: number;
    botZ: number;
  }> = [];

  for (let i = 0; i <= noseSteps; i++) {
    const t = i / noseSteps; // 0 = khớp 100% với thân toa dẫn, 1 = chóp mũi tàu
    const fr = frameAt(trainPositionM - noseLenM * (1 - t));
    const wScale = Math.max(0.08, Math.pow(Math.max(0, Math.cos(t * Math.PI * 0.49)), 0.56));
    const botZ = BOGIE_TOP + 0.0003 * (1 - t);
    const topZ =
      botZ + (ROOF_Z - botZ) * Math.pow(Math.max(0, 1 - Math.pow(t, 1.65)), 0.72);
    noseSections.push({ t, fr, wScale, topZ, botZ });
  }

  // Giữ chung 8 mốc tỷ lệ ngang/dọc từ COACH_PROFILE để đường cong mũi mượt hoàn toàn
  const baseSpanZ = ROOF_Z - BOGIE_TOP;
  const noseBandColor = (pi: number, tMid: number): string => {
    // 0: vách skirt vàng hổ phách dưới gầm -> chuyển mượt sang yếm mũi đen
    if (pi === 0) return tMid >= 0.38 ? blackNose : amberSkirt;
    // 1: dải bạc chạy ngang thấp -> gặp phần mũi đen phía trước
    if (pi === 1) return tMid >= 0.48 ? blackNose : silverStripe;
    // 2: vách xanh -> chữ V bạc hất chéo lên sau -> phần má mũi đen
    if (pi === 2) {
      if (tMid >= 0.5) return blackNose;
      if (tMid >= 0.34) return silverStripe;
      return liveryBlue;
    }
    // 3: vùng cửa sổ hông -> dải bạc chéo lên sau -> yếm xanh trước kính -> chóp mũi đen
    if (pi === 3) {
      if (tMid >= 0.72) return blackNose;
      if (tMid >= 0.4) return liveryBlue;
      if (tMid >= 0.24) return silverStripe;
      return liveryBlue;
    }
    // 4: vai kính buồng lái -> dải bạc chéo -> kính đen -> dải xanh môi mũi -> chóp đen
    if (pi === 4) {
      if (tMid >= 0.84) return blackNose;
      if (tMid >= 0.68) return liveryBlue;
      if (tMid >= 0.32) return darkGlass;
      if (tMid >= 0.14) return silverStripe;
      return liveryBlue;
    }
    // 5: mép nóc bo cong -> vệt bạc vòng vai -> kính chắn gió đen -> dải xanh trước -> chóp đen
    if (pi === 5) {
      if (tMid >= 0.86) return blackNose;
      if (tMid >= 0.72) return liveryBlue;
      if (tMid >= 0.32) return darkGlass;
      if (tMid >= 0.06 && tMid < 0.18) return silverStripe;
      return roofBlue;
    }
    // 6: sống đỉnh nóc mũi -> nắp đen đỉnh buồng lái -> kính đen -> xanh trước -> mũi đen
    if (tMid >= 0.86) return blackNose;
    if (tMid >= 0.72) return liveryBlue;
    if (tMid >= 0.24) return darkGlass;
    return blackNose;
  };

  for (let i = 0; i < noseSteps; i++) {
    const a = noseSections[i];
    const b = noseSections[i + 1];
    const tMid = (a.t + b.t) * 0.5;

    const mapProf = (sec: (typeof noseSections)[number]) =>
      COACH_PROFILE.map((p) => {
        const zFrac = (p.z - BOGIE_TOP) / baseSpanZ;
        return {
          s: p.s * sec.wScale,
          z: sec.botZ + zFrac * (sec.topZ - sec.botZ),
        };
      });

    const pA = mapProf(a);
    const pB = mapProf(b);

    for (const side of [-1, 1] as const) {
      for (let pi = 0; pi < pA.length - 1; pi++) {
        const va0 = evalLocal(a.fr, side * pA[pi].s, pA[pi].z);
        const vb0 = evalLocal(b.fr, side * pB[pi].s, pB[pi].z);
        const vb1 = evalLocal(b.fr, side * pB[pi + 1].s, pB[pi + 1].z);
        const va1 = evalLocal(a.fr, side * pA[pi + 1].s, pA[pi + 1].z);

        const quad: [Vec3, Vec3, Vec3, Vec3] =
          side > 0 ? [va0, vb0, vb1, va1] : [va0, va1, vb1, vb0];

        emitFace(quad, noseBandColor(pi, tMid), -0.016);
      }
    }
  }

  // Đèn pha đôi nhỏ tinh gọn nằm chìm hai bên mũi đen (không tạo đốm vàng to)
  const lampRear = noseSections[noseSteps - 2];
  const lampFront = noseSections[noseSteps - 1];
  const lampFill = isBraking ? '#fca5a5' : isCurveTrim ? '#fef08a' : '#fffbeb';
  for (const side of [-1, 1] as const) {
    const sOut = 0.74 * lampRear.wScale;
    const sIn = 0.52 * lampFront.wScale;
    const zBotR = lampRear.botZ + 0.24 * (lampRear.topZ - lampRear.botZ);
    const zTopR = lampRear.botZ + 0.42 * (lampRear.topZ - lampRear.botZ);
    const zBotF = lampFront.botZ + 0.24 * (lampFront.topZ - lampFront.botZ);
    const zTopF = lampFront.botZ + 0.42 * (lampFront.topZ - lampFront.botZ);
    const q0 = evalLocal(lampRear.fr, side * sOut, zBotR);
    const q1 = evalLocal(lampFront.fr, side * sIn, zBotF);
    const q2 = evalLocal(lampFront.fr, side * (sIn * 0.88), zTopF);
    const q3 = evalLocal(lampRear.fr, side * (sOut * 0.9), zTopR);
    emitFace(side > 0 ? [q0, q1, q2, q3] : [q0, q3, q2, q1], lampFill, -0.022);
  }

  return out;
}
