import type { AlignmentGeometrySnapshot } from '../types/signalling';

export const MODEL_LENGTH_M = 3000;
export const BLOCK_COUNT = 20;
export const BLOCK_LENGTH_M = MODEL_LENGTH_M / BLOCK_COUNT; // 150 m / đoạn khối
export const TRAIN_LENGTH_M = 78;
export const CROSSOVER_START_M = 330;
export const CROSSOVER_END_M = 450;
export const MAX_SPEED_KMH = 350;

// Tham số tiêu chuẩn EN 13803:2017 (khổ đường 1435 mm)
export const GRAVITY_MS2 = 9.80665;
export const EN13803_CANT_CONSTANT = 11.8; // q_E [mm·m·h²/km²]
export const EN13803_EFFECTIVE_GAUGE_MM = 1500; // Khoảng cách hai tâm tiếp xúc ray s0
export const EN13803_NORMAL_MAX_CANT_MM = 160; // Siêu cao giới hạn thông thường D_lim
export const EN13803_CANT_DEF_LIMIT_LE_300_MM = 153; // Thiếu siêu cao giới hạn I_lim (V <= 300 km/h, Bảng 7)
export const EN13803_CANT_DEF_LIMIT_GT_300_MM = 100; // Thiếu siêu cao giới hạn I_lim (V > 300 km/h, Bảng 7)
export const EN13803_MAX_CANT_GRADIENT_MM_M = 2.25; // Độ dốc siêu cao dD/ds
export const EN13803_MAX_CANT_RATE_MM_S = 50; // Tốc độ biến thiên siêu cao dD/dt
export const EN13803_MAX_CANT_DEF_RATE_MM_S = 55; // Tốc độ biến thiên thiếu siêu cao dI/dt
export const EN13803_COMFORT_DECEL_MS2 = 0.85; // Gia tốc giảm tốc êm dịu vào đường cong EN 13803

export interface TrackCenterlineSample {
  s: number; // Lý trình dọc vòng lặp 0..3000 m
  x: number; // Tọa độ mặt bằng X (m, định hướng sang phải)
  y: number; // Tọa độ mặt bằng Y (m, hướng lên đèo)
  nx: number; // Vector pháp tuyến đơn vị hướng ra ngoài (trái theo chiều chạy -> Ray 01 ngoài / Ray 02 trong)
  ny: number;
  headingRad: number; // Góc tiếp tuyến (rad, trong hệ mặt phẳng toán học Y lên)
  kappa: number; // Độ cong 1/R (1/m)
  radiusM: number | null; // Bán kính đường cong R (m) hoặc null nếu là đoạn thẳng
  appliedCantMm: number; // Siêu cao thực tế D (mm)
  cantGradientMmPerM: number; // dD/ds (mm/m)
  transitionLengthM: number; // Chiều dài đoạn chuyển tiếp Lc (m) nếu đang trong đoạn chuyển tiếp
  elevationM: number; // Cao độ trắc dọc Z (m)
  gradePermille: number; // Độ dốc dọc tuyến i (‰): > 0 là lên đèo, < 0 là xuống dốc
  verticalRadiusM: number | null; // Bán kính đường cong đứng R_v (m)
  en13803MaxSpeedKmh: number; // Giới hạn tốc độ EN 13803:2017 tại lý trình s (km/h)
  segmentName: string;
  zoneLabel: string;
  isCurve: boolean;
  isTransition: boolean;
}

export interface HorizontalCurveSummary {
  id: string;
  name: string;
  startM: number;
  endM: number;
  arcStartM: number;
  arcEndM: number;
  radiusM: number;
  transitionM: number;
  cantMm: number;
  maxSpeedKmh: number;
}

interface SegmentDef {
  name: string;
  zoneLabel: string;
  length: number;
  radiusM: number | null;
  cantMm: number;
  isCurve: boolean;
  isTransition: boolean;
  transitionLengthM: number;
  kappaStart: number;
  kappaEnd: number;
  cantStart: number;
  cantEnd: number;
}

// Tuyến vòng lặp khép kín 3000.000 m thỏa mãn hình học C2 (đoạn thẳng + chuyển tiếp Clothoid + cung tròn)
// Sai số khép vòng < 1e-10 m, đồng thời bảo toàn các giới hạn EN 13803:2017 (R >= 150 m, D <= 160 mm, dD/ds <= 2.25 mm/m)
const BOT_STRAIGHT_LEN = 699.07291667;
const MID1_STRAIGHT_LEN = 246.29698897;
const MID2_STRAIGHT_LEN = 210.81508458;

const C1_R = 200;
const C1_LC = 80;
const C1_THETA = (152 * Math.PI) / 180;
const C1_ARC = C1_THETA * C1_R - C1_LC;

const C2_R = 450;
const C2_LC = 110;
const C2_THETA = (48 * Math.PI) / 180;
const C2_ARC = C2_THETA * C2_R - C2_LC;

const C3_R = 235;
const C3_LC = 90;
const C3_THETA = (160 * Math.PI) / 180;
const C3_ARC = C3_THETA * C3_R - C3_LC;

const HORIZONTAL_SEGMENTS: SegmentDef[] = [
  {
    name: 'Đoạn thẳng Ga & Ghi chuyển ray',
    zoneLabel: 'Đồng bằng · Thẳng',
    length: BOT_STRAIGHT_LEN,
    radiusM: null,
    cantMm: 0,
    isCurve: false,
    isTransition: false,
    transitionLengthM: 0,
    kappaStart: 0,
    kappaEnd: 0,
    cantStart: 0,
    cantEnd: 0,
  },
  {
    name: 'Chuyển tiếp Clothoid vào Đèo Đông',
    zoneLabel: 'Đèo Đông (Lên dốc)',
    length: C1_LC,
    radiusM: C1_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: true,
    transitionLengthM: C1_LC,
    kappaStart: 0,
    kappaEnd: 1 / C1_R,
    cantStart: 0,
    cantEnd: EN13803_NORMAL_MAX_CANT_MM,
  },
  {
    name: 'Đường cong Đèo Đông (R = 200 m)',
    zoneLabel: 'Đèo Đông (Lên dốc)',
    length: C1_ARC,
    radiusM: C1_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: false,
    transitionLengthM: 0,
    kappaStart: 1 / C1_R,
    kappaEnd: 1 / C1_R,
    cantStart: EN13803_NORMAL_MAX_CANT_MM,
    cantEnd: EN13803_NORMAL_MAX_CANT_MM,
  },
  {
    name: 'Chuyển tiếp Clothoid ra Đèo Đông',
    zoneLabel: 'Đèo Đông (Lên dốc)',
    length: C1_LC,
    radiusM: C1_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: true,
    transitionLengthM: C1_LC,
    kappaStart: 1 / C1_R,
    kappaEnd: 0,
    cantStart: EN13803_NORMAL_MAX_CANT_MM,
    cantEnd: 0,
  },
  {
    name: 'Đoạn thẳng Sườn Núi Đông',
    zoneLabel: 'Sườn Núi (Lên dốc)',
    length: MID1_STRAIGHT_LEN,
    radiusM: null,
    cantMm: 0,
    isCurve: false,
    isTransition: false,
    transitionLengthM: 0,
    kappaStart: 0,
    kappaEnd: 0,
    cantStart: 0,
    cantEnd: 0,
  },
  {
    name: 'Chuyển tiếp Clothoid vào Đỉnh Đèo',
    zoneLabel: 'Đỉnh đèo (Núi cao)',
    length: C2_LC,
    radiusM: C2_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: true,
    transitionLengthM: C2_LC,
    kappaStart: 0,
    kappaEnd: 1 / C2_R,
    cantStart: 0,
    cantEnd: EN13803_NORMAL_MAX_CANT_MM,
  },
  {
    name: 'Đường cong Đỉnh Đèo (R = 450 m)',
    zoneLabel: 'Đỉnh đèo (Núi cao)',
    length: C2_ARC,
    radiusM: C2_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: false,
    transitionLengthM: 0,
    kappaStart: 1 / C2_R,
    kappaEnd: 1 / C2_R,
    cantStart: EN13803_NORMAL_MAX_CANT_MM,
    cantEnd: EN13803_NORMAL_MAX_CANT_MM,
  },
  {
    name: 'Chuyển tiếp Clothoid ra Đỉnh Đèo',
    zoneLabel: 'Đỉnh đèo (Núi cao)',
    length: C2_LC,
    radiusM: C2_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: true,
    transitionLengthM: C2_LC,
    kappaStart: 1 / C2_R,
    kappaEnd: 0,
    cantStart: EN13803_NORMAL_MAX_CANT_MM,
    cantEnd: 0,
  },
  {
    name: 'Đoạn thẳng Sườn Núi Tây',
    zoneLabel: 'Sườn Núi (Xuống dốc)',
    length: MID2_STRAIGHT_LEN,
    radiusM: null,
    cantMm: 0,
    isCurve: false,
    isTransition: false,
    transitionLengthM: 0,
    kappaStart: 0,
    kappaEnd: 0,
    cantStart: 0,
    cantEnd: 0,
  },
  {
    name: 'Chuyển tiếp Clothoid vào Thung lũng Tây',
    zoneLabel: 'Thung lũng Tây (Xuống dốc)',
    length: C3_LC,
    radiusM: C3_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: true,
    transitionLengthM: C3_LC,
    kappaStart: 0,
    kappaEnd: 1 / C3_R,
    cantStart: 0,
    cantEnd: EN13803_NORMAL_MAX_CANT_MM,
  },
  {
    name: 'Đường cong Thung lũng Tây (R = 235 m)',
    zoneLabel: 'Thung lũng Tây (Xuống dốc)',
    length: C3_ARC,
    radiusM: C3_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: false,
    transitionLengthM: 0,
    kappaStart: 1 / C3_R,
    kappaEnd: 1 / C3_R,
    cantStart: EN13803_NORMAL_MAX_CANT_MM,
    cantEnd: EN13803_NORMAL_MAX_CANT_MM,
  },
  {
    name: 'Chuyển tiếp Clothoid ra Ga',
    zoneLabel: 'Thung lũng Tây (Xuống dốc)',
    length: C3_LC,
    radiusM: C3_R,
    cantMm: EN13803_NORMAL_MAX_CANT_MM,
    isCurve: true,
    isTransition: true,
    transitionLengthM: C3_LC,
    kappaStart: 1 / C3_R,
    kappaEnd: 0,
    cantStart: EN13803_NORMAL_MAX_CANT_MM,
    cantEnd: 0,
  },
];

/** Tính vận tốc tối đa EN 13803:2017 dựa trên bán kính cong, siêu cao, chuyển tiếp & bán kính đứng. */
export function computeEn13803CurveSpeedLimitKmh(
  radiusM: number | null,
  cantMm: number,
  transitionLengthM: number,
  verticalRadiusM: number | null
): number {
  let limitKmh = MAX_SPEED_KMH;

  if (radiusM !== null && radiusM > 0) {
    // Kiểm tra ngưỡng thiếu siêu cao tiêu chuẩn EN 13803:2017 Bảng 7
    const under300Limit = Math.sqrt(
      ((cantMm + EN13803_CANT_DEF_LIMIT_LE_300_MM) * radiusM) / EN13803_CANT_CONSTANT
    );
    const over300Limit = Math.sqrt(
      ((cantMm + EN13803_CANT_DEF_LIMIT_GT_300_MM) * radiusM) / EN13803_CANT_CONSTANT
    );
    const cantDefSpeed = under300Limit > 300 ? Math.max(300, over300Limit) : under300Limit;
    limitKmh = Math.min(limitKmh, cantDefSpeed);

    // Kiểm tra dD/dt <= 50 mm/s và dI/dt <= 55 mm/s trong đoạn chuyển tiếp Clothoid
    if (transitionLengthM > 0 && cantMm > 0) {
      const rampSpeedCant = (3.6 * EN13803_MAX_CANT_RATE_MM_S * transitionLengthM) / cantMm;
      const rampSpeedDef =
        (3.6 * EN13803_MAX_CANT_DEF_RATE_MM_S * transitionLengthM) /
        EN13803_CANT_DEF_LIMIT_LE_300_MM;
      limitKmh = Math.min(limitKmh, rampSpeedCant, rampSpeedDef);
    }
  }

  // Giới hạn bán kính đứng EN 13803:2017 Mục 6.15 (Bảng 23: Rv >= 0.35 * V²)
  if (verticalRadiusM !== null && verticalRadiusM > 0) {
    const vertSpeed = Math.sqrt(verticalRadiusM / 0.35);
    limitKmh = Math.min(limitKmh, vertSpeed);
  }

  return Math.max(40, Math.min(MAX_SPEED_KMH, limitKmh));
}

/** Trắc dọc đồi núi khép kín 0..3000 m với đường cong đứng parabol EN 13803:2017 (Z_0 = Z_3000 = 0 m, cực đại +23.70 m). */
function evaluateVerticalProfileAt(sWrapped: number): {
  elevationM: number;
  gradePermille: number;
  verticalRadiusM: number | null;
} {
  const s = ((sWrapped % MODEL_LENGTH_M) + MODEL_LENGTH_M) % MODEL_LENGTH_M;

  // Vùng đồng bằng & Ga xuất phát: 0..699 m (bằng phẳng 0‰)
  if (s <= 699) {
    return { elevationM: 0, gradePermille: 0, verticalRadiusM: null };
  }

  // Lõm chuyển tiếp lên dốc núi (699..879 m, L=180 m, Rv=6000 m, i: 0 -> +30‰)
  if (s <= 879) {
    const u = s - 699;
    const slopeRate = 0.03 / 180;
    const grade = slopeRate * u;
    return {
      elevationM: 0.5 * slopeRate * u * u,
      gradePermille: grade * 1000,
      verticalRadiusM: 6000,
    };
  }

  // Đoạn lên đèo núi liên tục (879..1459 m, L=580 m, i=+30‰, Z: 2.70 -> 20.10 m)
  if (s <= 1459) {
    const u = s - 879;
    return {
      elevationM: 2.7 + 0.03 * u,
      gradePermille: 30,
      verticalRadiusM: null,
    };
  }

  // Đường cong đứng đỉnh đèo (1459..1939 m, L=480 m, Rv=8000 m, i: +30‰ -> -30‰, đỉnh +23.70 m tại 1699 m)
  if (s <= 1939) {
    const u = s - 1459;
    const slopeRate = -0.06 / 480;
    const grade = 0.03 + slopeRate * u;
    return {
      elevationM: 20.1 + 0.03 * u + 0.5 * slopeRate * u * u,
      gradePermille: grade * 1000,
      verticalRadiusM: 8000,
    };
  }

  // Đoạn xuống dốc thung lũng liên tục (1939..2519 m, L=580 m, i=-30‰, Z: 20.10 -> 2.70 m)
  if (s <= 2519) {
    const u = s - 1939;
    return {
      elevationM: 20.1 - 0.03 * u,
      gradePermille: -30,
      verticalRadiusM: null,
    };
  }

  // Lõm chuyển tiếp chân dốc (2519..2699 m, L=180 m, Rv=6000 m, i: -30‰ -> 0‰, Z: 2.70 -> 0 m)
  if (s <= 2699) {
    const u = s - 2519;
    const slopeRate = 0.03 / 180;
    const grade = -0.03 + slopeRate * u;
    return {
      elevationM: 2.7 - 0.03 * u + 0.5 * slopeRate * u * u,
      gradePermille: grade * 1000,
      verticalRadiusM: 6000,
    };
  }

  // Đoạn thẳng về ga (2699..3000 m, Z=0 m, i=0‰)
  return { elevationM: 0, gradePermille: 0, verticalRadiusM: null };
}

const ALIGNMENT_LUT_COUNT = 3000;
const ALIGNMENT_LUT: TrackCenterlineSample[] = [];
export const CURVE_SUMMARIES: HorizontalCurveSummary[] = [];

(function buildAlignmentLut() {
  const segmentBounds: Array<{ startS: number; endS: number; def: SegmentDef }> = [];
  let cursor = 0;
  for (const def of HORIZONTAL_SEGMENTS) {
    segmentBounds.push({ startS: cursor, endS: cursor + def.length, def });
    cursor += def.length;
  }

  CURVE_SUMMARIES.push(
    {
      id: 'C1',
      name: 'Đèo Đông',
      startM: segmentBounds[1].startS,
      endM: segmentBounds[3].endS,
      arcStartM: segmentBounds[2].startS,
      arcEndM: segmentBounds[2].endS,
      radiusM: C1_R,
      transitionM: C1_LC,
      cantMm: EN13803_NORMAL_MAX_CANT_MM,
      maxSpeedKmh: computeEn13803CurveSpeedLimitKmh(
        C1_R,
        EN13803_NORMAL_MAX_CANT_MM,
        C1_LC,
        6000
      ),
    },
    {
      id: 'C2',
      name: 'Đỉnh Đèo',
      startM: segmentBounds[5].startS,
      endM: segmentBounds[7].endS,
      arcStartM: segmentBounds[6].startS,
      arcEndM: segmentBounds[6].endS,
      radiusM: C2_R,
      transitionM: C2_LC,
      cantMm: EN13803_NORMAL_MAX_CANT_MM,
      maxSpeedKmh: computeEn13803CurveSpeedLimitKmh(
        C2_R,
        EN13803_NORMAL_MAX_CANT_MM,
        C2_LC,
        8000
      ),
    },
    {
      id: 'C3',
      name: 'Thung lũng Tây',
      startM: segmentBounds[9].startS,
      endM: segmentBounds[11].endS,
      arcStartM: segmentBounds[10].startS,
      arcEndM: segmentBounds[10].endS,
      radiusM: C3_R,
      transitionM: C3_LC,
      cantMm: EN13803_NORMAL_MAX_CANT_MM,
      maxSpeedKmh: computeEn13803CurveSpeedLimitKmh(
        C3_R,
        EN13803_NORMAL_MAX_CANT_MM,
        C3_LC,
        6000
      ),
    }
  );

  // Tích phân chính xác tọa độ (x, y, heading) theo bước 0.25 m để khép vòng chuẩn xác
  const subStepsPerM = 4;
  const ds = 1 / subStepsPerM;
  let x = 0;
  let y = 0;
  let heading = 0;

  const findSegment = (s: number) => {
    for (let i = 0; i < segmentBounds.length; i++) {
      const b = segmentBounds[i];
      if (s < b.endS || i === segmentBounds.length - 1) return b;
    }
    return segmentBounds[segmentBounds.length - 1];
  };

  for (let m = 0; m < ALIGNMENT_LUT_COUNT; m++) {
    const segBound = findSegment(m);
    const localU = Math.max(0, Math.min(1, (m - segBound.startS) / Math.max(1e-6, segBound.def.length)));
    const def = segBound.def;
    const kappa = def.kappaStart + localU * (def.kappaEnd - def.kappaStart);
    const appliedCantMm = def.cantStart + localU * (def.cantEnd - def.cantStart);
    const effRadius =
      Math.abs(kappa) > 1e-6 ? Math.abs(1 / kappa) : def.radiusM;
    const cantGradientMmPerM =
      def.isTransition && def.length > 0
        ? Math.abs(def.cantEnd - def.cantStart) / def.length
        : 0;
    const vertical = evaluateVerticalProfileAt(m);
    const enLimitKmh = computeEn13803CurveSpeedLimitKmh(
      effRadius,
      def.isCurve ? appliedCantMm : 0,
      def.isTransition ? def.transitionLengthM : 0,
      vertical.verticalRadiusM
    );

    // Ray 01 ở phía ngoài (nx = sin(heading), ny = -cos(heading)), Ray 02 ở phía trong vòng lặp
    ALIGNMENT_LUT.push({
      s: m,
      x,
      y,
      nx: Math.sin(heading),
      ny: -Math.cos(heading),
      headingRad: heading,
      kappa,
      radiusM: def.isCurve ? effRadius : null,
      appliedCantMm,
      cantGradientMmPerM,
      transitionLengthM: def.transitionLengthM,
      elevationM: vertical.elevationM,
      gradePermille: vertical.gradePermille,
      verticalRadiusM: vertical.verticalRadiusM,
      en13803MaxSpeedKmh: enLimitKmh,
      segmentName: def.name,
      zoneLabel: def.zoneLabel,
      isCurve: def.isCurve,
      isTransition: def.isTransition,
    });

    for (let sub = 0; sub < subStepsPerM; sub++) {
      const sSub = m + (sub + 0.5) * ds;
      const b = findSegment(sSub);
      const u = Math.max(0, Math.min(1, (sSub - b.startS) / Math.max(1e-6, b.def.length)));
      const kSub = b.def.kappaStart + u * (b.def.kappaEnd - b.def.kappaStart);
      const dTheta = kSub * ds;
      const thMid = heading + 0.5 * dTheta;
      x += Math.cos(thMid) * ds;
      y += Math.sin(thMid) * ds;
      heading += dTheta;
    }
  }
})();

export const ALIGNMENT_BOUNDS = (() => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxElevationM = 0;
  for (const pt of ALIGNMENT_LUT) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
    if (pt.elevationM > maxElevationM) maxElevationM = pt.elevationM;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    widthM: maxX - minX,
    heightM: maxY - minY,
    maxElevationM,
  };
})();

/** Truy vấn O(1) thông số hình học đường ray tại bất kỳ lý trình s (0..3000 m). */
export function getTrackSampleAt(sRaw: number): TrackCenterlineSample {
  const s = ((sRaw % MODEL_LENGTH_M) + MODEL_LENGTH_M) % MODEL_LENGTH_M;
  const idx0 = Math.floor(s) % ALIGNMENT_LUT_COUNT;
  const idx1 = (idx0 + 1) % ALIGNMENT_LUT_COUNT;
  const frac = s - Math.floor(s);
  const a = ALIGNMENT_LUT[idx0];
  const b = ALIGNMENT_LUT[idx1];

  let dHeading = b.headingRad - a.headingRad;
  if (dHeading > Math.PI) dHeading -= 2 * Math.PI;
  if (dHeading < -Math.PI) dHeading += 2 * Math.PI;
  const headingRad = a.headingRad + dHeading * frac;

  const interpKappa = a.kappa + (b.kappa - a.kappa) * frac;
  const interpRadiusM =
    Math.abs(interpKappa) > 1e-5
      ? Math.abs(1 / interpKappa)
      : a.isCurve
      ? a.radiusM
      : null;

  return {
    ...a,
    s,
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac,
    nx: Math.sin(headingRad),
    ny: -Math.cos(headingRad),
    headingRad,
    kappa: interpKappa,
    radiusM: interpRadiusM,
    appliedCantMm: a.appliedCantMm + (b.appliedCantMm - a.appliedCantMm) * frac,
    elevationM: a.elevationM + (b.elevationM - a.elevationM) * frac,
    gradePermille: a.gradePermille + (b.gradePermille - a.gradePermille) * frac,
    en13803MaxSpeedKmh:
      a.en13803MaxSpeedKmh + (b.en13803MaxSpeedKmh - a.en13803MaxSpeedKmh) * frac,
  };
}

/** Lấy danh sách điểm lấy mẫu quanh vòng lặp (step m) để vẽ đường ray, tà vẹt và phân đoạn. */
export function getAlignmentLutPoints(stepM = 5): TrackCenterlineSample[] {
  const pts: TrackCenterlineSample[] = [];
  for (let m = 0; m < ALIGNMENT_LUT_COUNT; m += stepM) {
    pts.push(ALIGNMENT_LUT[m]);
  }
  return pts;
}

/** Tính đầy đủ các thông số động học & giới hạn theo tiêu chuẩn EN 13803:2017 tại (s, speedKmh). */
export function evaluateEn13803At(
  positionM: number,
  speedKmh: number,
  en13803LookaheadCeilingKmh: number
): AlignmentGeometrySnapshot {
  const sample = getTrackSampleAt(positionM);
  const absR = sample.radiusM;
  const cantDefLimitMm =
    speedKmh > 300 ? EN13803_CANT_DEF_LIMIT_GT_300_MM : EN13803_CANT_DEF_LIMIT_LE_300_MM;

  let cantDeficiencyMm = 0;
  if (absR !== null && absR > 0 && speedKmh > 0.5) {
    const eqCant = (EN13803_CANT_CONSTANT * speedKmh * speedKmh) / absR;
    cantDeficiencyMm = Math.max(0, eqCant - sample.appliedCantMm);
  }

  const lateralAccelMs2 =
    (GRAVITY_MS2 * cantDeficiencyMm) / EN13803_EFFECTIVE_GAUGE_MM;

  let cantRateMmPerS = 0;
  let cantDefRateMmPerS = 0;
  if (sample.isTransition && sample.transitionLengthM > 0 && speedKmh > 0.5) {
    const speedMs = speedKmh / 3.6;
    cantRateMmPerS = (EN13803_NORMAL_MAX_CANT_MM * speedMs) / sample.transitionLengthM;
    cantDefRateMmPerS = (cantDeficiencyMm * speedMs) / sample.transitionLengthM;
  }

  return {
    segmentName: sample.segmentName,
    zoneLabel: sample.zoneLabel,
    isCurve: sample.isCurve,
    isTransition: sample.isTransition,
    radiusM: absR,
    appliedCantMm: sample.appliedCantMm,
    cantDeficiencyMm,
    cantDeficiencyLimitMm: cantDefLimitMm,
    lateralAccelMs2,
    cantRateMmPerS,
    cantDefRateMmPerS,
    cantGradientMmPerM: sample.cantGradientMmPerM,
    elevationM: sample.elevationM,
    gradePermille: sample.gradePermille,
    verticalRadiusM: sample.verticalRadiusM,
    en13803SegmentCeilingKmh: sample.en13803MaxSpeedKmh,
    en13803LookaheadCeilingKmh,
    slopeGravityMs2: GRAVITY_MS2 * (sample.gradePermille / 1000),
  };
}
