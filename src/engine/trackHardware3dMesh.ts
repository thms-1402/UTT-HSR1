import {
  CROSSOVER_END_M,
  CROSSOVER_START_M,
  getTrackSampleAt,
  MODEL_LENGTH_M,
  SENSOR_NODES,
  SIGNAL_MASTS,
} from './physics';
import type { ProjectedPt, Train3DPrimitive, Vec3 } from './train3dMesh';
import type {
  ObstacleItem,
  SignalAspect,
  TrackId,
} from '../types/signalling';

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
  const f = Math.max(0.58, Math.min(1.18, factor));
  return `rgb(${Math.min(255, Math.round(r * f))}, ${Math.min(
    255,
    Math.round(g * f)
  )}, ${Math.min(255, Math.round(b * f))})`;
}

export function buildTrackHardware3DPrimitives(params: {
  blockSignals: SignalAspect[];
  triggeredSensors: string[];
  obstacles: ObstacleItem[];
  trainTrack: TrackId;
  trackCenterOffsetM: number;
  ballastDeckHalfM: number;
  darkMode: boolean;
  worldZScale: number;
  worldXyScale: number;
  toWorld: (xM: number, yM: number, elevM: number) => Vec3;
  project: (v: Vec3) => ProjectedPt;
  cameraEyePos: Vec3;
}): Train3DPrimitive[] {
  const {
    blockSignals,
    triggeredSensors,
    obstacles,
    trackCenterOffsetM,
    ballastDeckHalfM,
    darkMode,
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
    lineWidth = 0.4,
    unlit = false,
    skipCull = false
  ) => {
    if (wPts.length < 3) return;
    const e1 = { x: wPts[1].x - wPts[0].x, y: wPts[1].y - wPts[0].y, z: wPts[1].z - wPts[0].z };
    const e2 = { x: wPts[2].x - wPts[0].x, y: wPts[2].y - wPts[0].y, z: wPts[2].z - wPts[0].z };
    const normal = normalize3(cross3(e1, e2));
    const centroid = wPts.reduce(
      (acc, p) => ({ x: acc.x + p.x / wPts.length, y: acc.y + p.y / wPts.length, z: acc.z + p.z / wPts.length }),
      { x: 0, y: 0, z: 0 }
    );
    const toCam = {
      x: cameraEyePos.x - centroid.x,
      y: cameraEyePos.y - centroid.y,
      z: cameraEyePos.z - centroid.z,
    };
    if (!skipCull && dot3(normal, toCam) < 0) return;

    const shade = unlit ? 1.0 : 0.78 + 0.28 * Math.max(-0.5, dot3(normal, SUN_DIR));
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

  // Dựng hộp kín theo thứ tự đỉnh pháp tuyến hướng ra ngoài (basis right × fwd = up)
  const emitPrism = (
    b: LocalBasis,
    s0: number,
    s1: number,
    f0: number,
    f1: number,
    zBackBot: number,
    zFrontBot: number,
    zBackTop: number,
    zFrontTop: number,
    colors: {
      top: string;
      side: string;
      front: string;
      back: string;
      stroke?: string;
    },
    depthBias: number
  ) => {
    const p = {
      lbb: ptAt(b, s0, f0, zBackBot),
      rbb: ptAt(b, s1, f0, zBackBot),
      lfb: ptAt(b, s0, f1, zFrontBot),
      rfb: ptAt(b, s1, f1, zFrontBot),
      lbt: ptAt(b, s0, f0, zBackTop),
      rbt: ptAt(b, s1, f0, zBackTop),
      lft: ptAt(b, s0, f1, zFrontTop),
      rft: ptAt(b, s1, f1, zFrontTop),
    };
    // Mặt trên (+up): right × fwd = +up -> [lbt, rbt, rft, lft]
    emitPoly([p.lbt, p.rbt, p.rft, p.lft], colors.top, depthBias, colors.stroke, 0.35);
    // Mặt phải (+right): fwd × up = +right -> [rbb, rfb, rft, rbt]
    emitPoly([p.rbb, p.rfb, p.rft, p.rbt], colors.side, depthBias, colors.stroke, 0.35);
    // Mặt trái (-right): up × fwd = -right -> [lbb, lbt, lft, lfb]
    emitPoly([p.lbb, p.lbt, p.lft, p.lfb], colors.side, depthBias, colors.stroke, 0.35);
    // Mặt trước (+fwd): up × right = -fwd? Kiểm tra: right=(0,-1,0), up=(0,0,1) => right × up = (-1,0,0)=-fwd; up × right = +fwd
    emitPoly([p.lfb, p.lft, p.rft, p.rfb], colors.front, depthBias, colors.stroke, 0.35);
    // Mặt sau (-fwd): right × up = -fwd -> [lbb, rbb, rbt, lbt]
    emitPoly([p.lbb, p.rbb, p.rbt, p.lbt], colors.back, depthBias, colors.stroke, 0.35);
  };

  // =========================================================================
  // 1. CẢM BIẾN ĐƯỜNG RAY (ảnh 2: khối vàng + dốc tôn mạ kẽm + khung thép mở)
  // Đặt ở giữa 2 thanh ray của MỖI tuyến (Ray 01 tại -9 m và Ray 02 tại +9 m)
  // =========================================================================
  for (let si = 0; si < SENSOR_NODES.length; si++) {
    const sensor = SENSOR_NODES[si];
    const isSensorTriggered = triggeredSensors.includes(sensor.id);

    for (const trackId of [1, 2] as TrackId[]) {
      const offsetU = trackId === 1 ? -trackCenterOffsetM : trackCenterOffsetM;
      const basis = makeBasis(sensor.positionM, offsetU, 0.62);

      const hasObsOnThisTrack =
        isSensorTriggered &&
        obstacles.some(
          (obs) =>
            (obs.track === 'both' || obs.track === trackId) &&
            Math.abs(obs.positionM - sensor.positionM) <= sensor.rangeM
        );

      const boxYelTop = '#eab308';
      const boxYelSide = '#ca8a04';
      const boxYelWeathered = '#d97706';
      const rampSilverTop = '#d8dee6';
      const rampSilverSide = '#94a3b8';
      const baseSteel = darkMode ? '#475569' : '#64748b';
      const rampStroke = '#475569';

      // Tấm đế bắt vít lên tà vẹt bên dưới cụm cảm biến
      emitPrism(
        basis,
        -0.0023,
        0.0023,
        -0.0085,
        0.0018,
        0,
        0,
        0.0004,
        0.0004,
        { top: baseSteel, side: baseSteel, front: baseSteel, back: baseSteel },
        -0.0091
      );

      // Khối hộp đuôi vàng nhạt bậc thấp (-0.0080 .. -0.0052)
      emitPrism(
        basis,
        -0.0019,
        0.0019,
        -0.008,
        -0.0052,
        0.0004,
        0.0004,
        0.0022,
        0.0022,
        { top: boxYelTop, side: boxYelSide, front: boxYelSide, back: boxYelSide, stroke: '#92400e' },
        -0.0092
      );

      // Vành gờ trung tâm hơi nhô (-0.0052 .. -0.0038)
      emitPrism(
        basis,
        -0.00202,
        0.00202,
        -0.0052,
        -0.0038,
        0.0004,
        0.0004,
        0.00255,
        0.00255,
        { top: boxYelWeathered, side: boxYelSide, front: boxYelSide, back: boxYelSide, stroke: '#92400e' },
        -0.0093
      );

      // Khối dốc đứng vàng chính (-0.0038 .. +0.0014)
      emitPrism(
        basis,
        -0.00205,
        0.00205,
        -0.0038,
        0.0014,
        0.0004,
        0.0004,
        0.0024,
        0.00285,
        { top: boxYelTop, side: boxYelSide, front: boxYelSide, back: boxYelSide, stroke: '#92400e' },
        -0.0094
      );

      // Nắp dốc tôn thép mạ kẽm nhám phía trước (+0.0014 .. +0.0062)
      emitPrism(
        basis,
        -0.00198,
        0.00198,
        0.0014,
        0.0062,
        0.0004,
        0.0004,
        0.00278,
        0.00075,
        { top: rampSilverTop, side: rampSilverSide, front: rampSilverSide, back: rampSilverSide, stroke: rampStroke },
        -0.0095
      );

      // Hai thanh khung bảo vệ thép chạy dọc tiến ra tà vẹt phía trước (+0.0060 .. +0.0102) + thanh ngang đầu
      const frameColor = darkMode ? '#cbd5e1' : '#94a3b8';
      const frameStroke = '#475569';
      for (const railSide of [-0.00192, 0.00192] as const) {
        const pA = project(ptAt(basis, railSide, 0.006, 0.0007));
        const pB = project(ptAt(basis, railSide, 0.0102, 0.00045));
        out.push({
          kind: 'line',
          p1: pA,
          p2: pB,
          depth: (pA.depth + pB.depth) * 0.5 - 0.0096,
          stroke: frameColor,
          lineWidth: 1.6,
        });
      }
      const crossL = project(ptAt(basis, -0.00196, 0.0102, 0.0005));
      const crossR = project(ptAt(basis, 0.00196, 0.0102, 0.0005));
      out.push({
        kind: 'line',
        p1: crossL,
        p2: crossR,
        depth: (crossL.depth + crossR.depth) * 0.5 - 0.0096,
        stroke: frameStroke,
        lineWidth: 1.7,
      });

      // Dây cáp tín hiệu uốn cong phía đuôi cụm cảm biến nối vào ray gần nhất
      const c0 = project(ptAt(basis, -0.0019, -0.0068, 0.001));
      const c1 = project(ptAt(basis, -0.0031, -0.0086, 0.00045));
      const c2 = project(ptAt(basis, -0.0049, -0.0076, 0.00035));
      for (const [p1, p2] of [
        [c0, c1],
        [c1, c2],
      ]) {
        out.push({
          kind: 'line',
          p1,
          p2,
          depth: (p1.depth + p2.depth) * 0.5 - 0.0091,
          stroke: '#1e293b',
          lineWidth: 1.0,
        });
      }

      // Đèn báo trạng thái nhỏ trên cảm biến khi phát hiện vật cản trên ray này
      if (hasObsOnThisTrack) {
        emitPoly(
          [
            ptAt(basis, -0.0006, -0.0014, 0.0024),
            ptAt(basis, 0.0006, -0.0014, 0.0024),
            ptAt(basis, 0.0006, -0.0002, 0.00248),
            ptAt(basis, -0.0006, -0.0002, 0.00248),
          ],
          '#ef4444',
          -0.0098,
          '#fca5a5',
          0.6,
          true,
          true
        );
      }
    }
  }

  // =========================================================================
  // 2. CỘT ĐÈN TÍN HIỆU 3 MÀU (ảnh 1: viền trắng, hộp đen 3 đèn có mũ che nắng)
  // Đặt ở dải phân cách chính giữa hai tuyến đường ray (offsetU = 0)
  // =========================================================================
  for (let mi = 0; mi < SIGNAL_MASTS.length; mi++) {
    const mast = SIGNAL_MASTS[mi];
    const aspect: SignalAspect = blockSignals[mi] ?? 'safe';
    const isOnSwitch =
      mast.positionM >= CROSSOVER_START_M && mast.positionM <= CROSSOVER_END_M;
    // The shared alignment is centered between the two tracks. Keep a switch-area
    // signal just outside the outer rail so it clears the turnout without leaving
    // the ballast deck.
    const sideOffsetU = isOnSwitch ? trackCenterOffsetM + 3 : 0;
    const b = makeBasis(mast.positionM, sideOffsetU, 0.52);

    const postGrey = darkMode ? '#94a3b8' : '#717882';
    const postShade = darkMode ? '#64748b' : '#525861';
    const backplateWhite = '#f1f5f9';
    const housingBlack = '#111827';
    const visorBlack = '#1f2937';

    // Bệ móng trụ ở chính giữa 2 tuyến ray
    emitPrism(
      b,
      -0.0017,
      0.0017,
      -0.0017,
      0.0017,
      0,
      0,
      0.0018,
      0.0018,
      { top: postGrey, side: postShade, front: postShade, back: postShade },
      -0.0095
    );

    // Trụ cột thép nâng hộp đèn lên cao hơn nóc tàu
    emitPrism(
      b,
      -0.00105,
      0.00105,
      -0.0006,
      0.0013,
      0.0018,
      0.0018,
      0.031,
      0.031,
      { top: postGrey, side: postShade, front: postGrey, back: postShade },
      -0.01
    );

    // Tấm viền phản quang trắng/xám sáng bao quanh hộp đèn tín hiệu (mặt -fwd hướng về phía tàu đang tiến tới)
    emitPrism(
      b,
      -0.0045,
      0.0045,
      -0.0017,
      -0.0005,
      0.0205,
      0.0205,
      0.0435,
      0.0435,
      { top: backplateWhite, side: '#cbd5e1', front: '#e2e8f0', back: backplateWhite, stroke: '#64748b' },
      -0.0105
    );

    // Thân hộp đèn màu đen nhô về phía trước (-fwd)
    emitPrism(
      b,
      -0.0032,
      0.0032,
      -0.0031,
      -0.0017,
      0.0218,
      0.0218,
      0.0422,
      0.0422,
      { top: housingBlack, side: visorBlack, front: visorBlack, back: housingBlack },
      -0.011
    );

    // 3 ô đèn xếp dọc từ trên xuống: Đỏ (trên) -> Vàng (giữa) -> Xanh (dưới) kèm mũ che nắng nhô ra -fwd
    const aspectSlots: Array<{
      slot: SignalAspect;
      zCenter: number;
      litFill: string;
      litCore: string;
      unlitFill: string;
    }> = [
      { slot: 'danger', zCenter: 0.0384, litFill: '#ef4444', litCore: '#fca5a5', unlitFill: '#2b1215' },
      { slot: 'risk', zCenter: 0.032, litFill: '#f59e0b', litCore: '#fde047', unlitFill: '#261d0d' },
      { slot: 'safe', zCenter: 0.0256, litFill: '#22c55e', litCore: '#86efac', unlitFill: '#0f2918' },
    ];

    const octAngles = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k / 8) * Math.PI * 2);
    const lensR = 0.00185;

    for (let ai = 0; ai < aspectSlots.length; ai++) {
      const aSpec = aspectSlots[ai];
      const isLit = aspect === aSpec.slot;

      // Bát giác thấu kính đèn mặt -fwd (đẩy ưu tiên depth nổi lên trên mũ che khi nhìn chéo từ trên xuống)
      const discPts = octAngles.map((ang) =>
        ptAt(b, Math.cos(ang) * lensR, -0.0033, aSpec.zCenter + Math.sin(ang) * lensR)
      );
      emitPoly(
        discPts,
        isLit ? aSpec.litFill : aSpec.unlitFill,
        -0.0119,
        '#090d16',
        0.35,
        isLit
      );

      if (isLit) {
        const coreR = lensR * 0.58;
        const corePts = octAngles.map((ang) =>
          ptAt(b, Math.cos(ang) * coreR, -0.0034, aSpec.zCenter + Math.sin(ang) * coreR)
        );
        emitPoly(corePts, aSpec.litCore, -0.0122, undefined, 0, true);
      }

      // Mũ che nắng hình vòm nhô gọn phía trên thấu kính (-fwd), không che khuất mặt đèn phát sáng
      const visorBackFwd = -0.003;
      const visorTipFwd = -0.005;
      const vW = 0.00205;
      const zTopBack = aSpec.zCenter + lensR + 0.00085;
      const zTopTip = aSpec.zCenter + lensR + 0.00045;
      const zSideBotBack = aSpec.zCenter + 0.00035;
      const zSideBotTip = aSpec.zCenter + 0.0001;

      // Mái vòm che trên (-fwd nghiêng nhẹ)
      emitPoly(
        [
          ptAt(b, -vW, visorBackFwd, zTopBack),
          ptAt(b, vW, visorBackFwd, zTopBack),
          ptAt(b, vW, visorTipFwd, zTopTip),
          ptAt(b, -vW, visorTipFwd, zTopTip),
        ],
        visorBlack,
        -0.0116,
        '#090d16',
        0.3,
        false,
        true
      );
      // Cánh mũ che hai bên trái / phải
      emitPoly(
        [
          ptAt(b, vW, visorBackFwd, zSideBotBack),
          ptAt(b, vW, visorBackFwd, zTopBack),
          ptAt(b, vW, visorTipFwd, zTopTip),
          ptAt(b, vW, visorTipFwd, zSideBotTip),
        ],
        '#0f172a',
        -0.0115,
        undefined,
        0,
        false,
        true
      );
      emitPoly(
        [
          ptAt(b, -vW, visorBackFwd, zTopBack),
          ptAt(b, -vW, visorBackFwd, zSideBotBack),
          ptAt(b, -vW, visorTipFwd, zSideBotTip),
          ptAt(b, -vW, visorTipFwd, zTopTip),
        ],
        '#0f172a',
        -0.0115,
        undefined,
        0,
        false,
        true
      );
    }

    // Chấm đèn báo phụ trên mặt sau (+fwd) của tấm phản quang để nhìn rõ trạng thái từ phía sau (chỉ hiện khi xoay nhìn mặt sau)
    const activeColorHex =
      aspect === 'danger' ? '#ef4444' : aspect === 'risk' ? '#f59e0b' : '#22c55e';
    const backDotPts = octAngles.map((ang) =>
      ptAt(b, Math.cos(-ang) * 0.0014, -0.0004, 0.0385 + Math.sin(-ang) * 0.0014)
    );
    emitPoly(backDotPts, activeColorHex, -0.0112, '#334155', 0.3, true, false);
  }

  return out;
}
