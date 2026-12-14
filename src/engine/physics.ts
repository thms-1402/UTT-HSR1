import type {
  AlignmentGeometrySnapshot,
  AutoAtpBrakeMode,
  BrakingMetrics,
  DecelSource,
  ObstacleItem,
  ScenarioId,
  SignalAspect,
  SignallingEvaluation,
  SimulationState,
  TrackId,
  TrackMode,
  TrajectoryPoint,
} from '../types/signalling';
import type { TrackCenterlineSample } from './alignment';
import {
  BLOCK_COUNT,
  BLOCK_LENGTH_M,
  CROSSOVER_END_M,
  CROSSOVER_START_M,
  EN13803_CANT_DEF_LIMIT_GT_300_MM,
  EN13803_CANT_DEF_LIMIT_LE_300_MM,
  EN13803_COMFORT_DECEL_MS2,
  evaluateEn13803At,
  getTrackSampleAt,
  GRAVITY_MS2,
  MAX_SPEED_KMH,
  MODEL_LENGTH_M,
} from './alignment';

export {
  ALIGNMENT_BOUNDS,
  BLOCK_COUNT,
  BLOCK_LENGTH_M,
  CROSSOVER_END_M,
  CROSSOVER_START_M,
  CURVE_SUMMARIES,
  EN13803_COMFORT_DECEL_MS2,
  getAlignmentLutPoints,
  getTrackSampleAt,
  MAX_SPEED_KMH,
  MODEL_LENGTH_M,
  TRAIN_LENGTH_M,
} from './alignment';

export const KINEMATIC_METERS_PER_TRACK_M = 10;

// Tham số động lực học tàu cao tốc (điều chỉnh theo gia tốc trọng trường dốc dọc g·i/1000)
export const SERVICE_DECEL_MS2 = 1.1;
export const EMERGENCY_DECEL_MS2 = 1.48;
export const TRACTION_ACCEL_MS2 = 1.6;
export const DRIVER_REACTION_SEC = 1.2;
export const ATP_REACTION_SEC = 0.55;
export const SAFE_STOP_BUFFER_M = 6; // Khoảng dừng an toàn tối thiểu trước ngưỡng va chạm vật cản (m)
export const MIN_DANGER_THRESHOLD_M = 40; // Ngưỡng đèn đỏ tối thiểu sát vật cản khi chưa hãm (m)
export const MIN_YELLOW_LEAD_M = 120; // Khoảng cảnh báo vàng tối thiểu trước ngưỡng quá dừng thường (m)

// 5 cảm biến và 5 cột đèn tín hiệu dọc theo vòng lặp 3000 m (cách đều 600 m tại Đ3, Đ7, Đ11, Đ15, Đ19)
export const SENSOR_NODES = [
  { id: 'CB1', label: 'Cảm biến 1', positionM: 375, rangeM: 320 },
  { id: 'CB2', label: 'Cảm biến 2', positionM: 975, rangeM: 320 },
  { id: 'CB3', label: 'Cảm biến 3', positionM: 1575, rangeM: 320 },
  { id: 'CB4', label: 'Cảm biến 4', positionM: 2175, rangeM: 320 },
  { id: 'CB5', label: 'Cảm biến 5', positionM: 2775, rangeM: 320 },
] as const;

export const SIGNAL_MASTS = [
  { id: 'S1', blockIndex: 2, positionM: 375 },
  { id: 'S2', blockIndex: 6, positionM: 975 },
  { id: 'S3', blockIndex: 10, positionM: 1575 },
  { id: 'S4', blockIndex: 14, positionM: 2175 },
  { id: 'S5', blockIndex: 18, positionM: 2775 },
] as const;

export function trackToKinematicMeters(trackM: number): number {
  return trackM * KINEMATIC_METERS_PER_TRACK_M;
}

export function kinematicToTrackMeters(kinematicM: number): number {
  return kinematicM / KINEMATIC_METERS_PER_TRACK_M;
}

export function wrapTrackM(m: number): number {
  return ((m % MODEL_LENGTH_M) + MODEL_LENGTH_M) % MODEL_LENGTH_M;
}

export function getBlockIndexForM(m: number): number {
  const wrapped = wrapTrackM(m);
  return Math.min(BLOCK_COUNT - 1, Math.max(0, Math.floor(wrapped / BLOCK_LENGTH_M)));
}

/** Tính gia tốc hãm hiệu dụng có xét độ dốc dọc tuyến i (‰): lên dốc hỗ trợ hãm, xuống dốc giảm lực hãm. */
export function getSlopeCompensatedDecelMs2(
  baseDecelMs2: number,
  gradePermille: number
): number {
  const slopeGravity = GRAVITY_MS2 * (gradePermille / 1000);
  return Math.max(0.35, baseDecelMs2 + slopeGravity);
}

/** Tính khoảng cách phía trước dọc tuyến (hỗ trợ khép vòng khi chạy tuần hoàn). */
export function getForwardDistanceM(
  fromM: number,
  toM: number,
  loopMode: boolean
): number | null {
  const from = wrapTrackM(fromM);
  const to = wrapTrackM(toM);
  if (!loopMode) {
    if (to >= from - 20) return Math.max(0, to - from);
    return null;
  }
  const wrappedDiff = (to - from + MODEL_LENGTH_M) % MODEL_LENGTH_M;
  // Trong phạm vi 25 m ngay phía sau đầu tàu coi là vừa đi qua (không cảnh báo lặp giả)
  if (wrappedDiff > MODEL_LENGTH_M - 25) return null;
  return wrappedDiff;
}

/**
 * Tính quãng đường hãm thường, hãm khẩn cấp và vùng cảnh báo tại độ dốc hiện tại trên tuyến 3000 m.
 */
export function computeBrakingMetrics(
  speedKmh: number,
  gradePermille = 0
): BrakingMetrics {
  const speedMs = Math.max(0, speedKmh) / 3.6;
  const effService = getSlopeCompensatedDecelMs2(SERVICE_DECEL_MS2, gradePermille);
  const effEmergency = getSlopeCompensatedDecelMs2(EMERGENCY_DECEL_MS2, gradePermille);

  const rawPureServiceStopDistM =
    speedMs > 0.1 ? (speedMs * speedMs) / (2 * effService) : 0;
  const rawServiceBrakeDistM =
    speedMs > 0.1
      ? speedMs * DRIVER_REACTION_SEC + rawPureServiceStopDistM
      : 0;
  const rawEmergencyBrakeDistM =
    speedMs > 0.1
      ? speedMs * ATP_REACTION_SEC + (speedMs * speedMs) / (2 * effEmergency)
      : 0;

  // Đèn đỏ chỉ bắt đầu khi quá ngưỡng có thể dừng bằng phanh thường an toàn không chạm vật cản
  const serviceActiveDangerM =
    speedMs > 0.5
      ? kinematicToTrackMeters(rawPureServiceStopDistM) + SAFE_STOP_BUFFER_M
      : SAFE_STOP_BUFFER_M;

  const rawDangerThresholdM =
    speedMs > 0.5
      ? Math.max(
          MIN_DANGER_THRESHOLD_M,
          kinematicToTrackMeters(rawServiceBrakeDistM) + SAFE_STOP_BUFFER_M
        )
      : MIN_DANGER_THRESHOLD_M;

  // Tín hiệu Vàng/Cam bắt đầu sớm hơn ngưỡng Đỏ để người lái / tự động hãm có thể phanh thường sớm
  const yellowLeadTrackM = Math.max(
    MIN_YELLOW_LEAD_M,
    kinematicToTrackMeters(speedMs * 24)
  );
  const warningHorizonM = rawDangerThresholdM + yellowLeadTrackM;

  return {
    speedMs,
    serviceBrakeDistM: kinematicToTrackMeters(rawServiceBrakeDistM),
    serviceActiveDangerM,
    emergencyBrakeDistM: kinematicToTrackMeters(rawEmergencyBrakeDistM),
    warningHorizonM,
    dangerThresholdM: rawDangerThresholdM,
    effectiveServiceDecelMs2: effService,
    effectiveEmergencyDecelMs2: effEmergency,
  };
}

export function getTrackSampleForMode(
  positionM: number,
  trackMode: TrackMode
): TrackCenterlineSample {
  if (trackMode === 'curve') {
    return getTrackSampleAt(positionM);
  }
  const s = Math.max(0, Math.min(MODEL_LENGTH_M, positionM));
  return {
    s,
    x: s,
    y: 0,
    nx: 0,
    ny: -1,
    headingRad: 0,
    kappa: 0,
    radiusM: null,
    appliedCantMm: 0,
    cantGradientMmPerM: 0,
    transitionLengthM: 0,
    elevationM: 0,
    gradePermille: 0,
    verticalRadiusM: null,
    en13803MaxSpeedKmh: MAX_SPEED_KMH,
    segmentName: 'Đoạn đường thẳng (0 – 3000 m)',
    zoneLabel: 'Đường thẳng - Bằng phẳng',
    isCurve: false,
    isTransition: false,
  };
}

/**
 * Tính giới hạn tốc độ EN 13803:2017 nhìn trước trên tuyến (tích hợp giảm tốc êm dịu & ảnh hưởng độ dốc).
 */
export function getEn13803LookaheadCeilingKmh(
  positionM: number,
  loopMode: boolean,
  trackMode: TrackMode = 'curve'
): number {
  if (trackMode === 'straight') {
    return MAX_SPEED_KMH;
  }
  const pos = wrapTrackM(positionM);
  const currSample = getTrackSampleAt(pos);
  let minAllowableKmh = currSample.isCurve
    ? Math.max(40, currSample.en13803MaxSpeedKmh - 2.5)
    : currSample.en13803MaxSpeedKmh;

  const lookaheadM = 580;
  const stepM = 2;
  let cumulativeStopSq = 0;

  // Tích phân động năng bước nhỏ 2 m sao cho tàu luôn hãm kịp dưới V_EN trước khi vào từng đường cong & clothoid
  for (let d = stepM; d <= lookaheadM; d += stepM) {
    if (!loopMode && pos + d > MODEL_LENGTH_M) break;
    const aheadSample = getTrackSampleAt(pos + d);
    const localComfortDecel = getSlopeCompensatedDecelMs2(
      EN13803_COMFORT_DECEL_MS2,
      aheadSample.gradePermille
    );
    cumulativeStopSq += 2 * localComfortDecel * trackToKinematicMeters(stepM);
    const limitMs = Math.max(0, (aheadSample.en13803MaxSpeedKmh - 2.5) / 3.6);
    const allowedAtPosMs = Math.sqrt(limitMs * limitMs + cumulativeStopSq);
    minAllowableKmh = Math.min(minAllowableKmh, allowedAtPosMs * 3.6);
  }

  return Math.max(40, Math.min(MAX_SPEED_KMH, minAllowableKmh));
}

export function getSensorForPosition(positionM: number): string {
  let closestLabel = 'Cảm biến đầu tàu';
  let minDist = Infinity;
  const pos = wrapTrackM(positionM);
  for (const sensor of SENSOR_NODES) {
    const rawDiff = Math.abs(sensor.positionM - pos);
    const d = Math.min(rawDiff, MODEL_LENGTH_M - rawDiff);
    if (d <= sensor.rangeM && d < minDist) {
      minDist = d;
      closestLabel = sensor.label;
    }
  }
  return closestLabel;
}

export function getOtherTrack(track: TrackId): TrackId {
  return track === 1 ? 2 : 1;
}

/**
 * Xác định tuyến ray dự kiến mà tàu sẽ đi qua tại tọa độ targetM trên vòng lặp 3000 m.
 */
export function getProjectedTrackAt(
  trainTrack: TrackId,
  trainPositionM: number,
  crossoverClosed: boolean,
  targetM: number,
  trackMode: TrackMode = 'curve'
): TrackId {
  if (!crossoverClosed) return trainTrack;
  const pos = wrapTrackM(trainPositionM);
  const tgt = wrapTrackM(targetM);
  if (pos >= CROSSOVER_END_M) {
    if (trackMode === 'curve' && tgt < pos && tgt >= CROSSOVER_START_M) {
      return getOtherTrack(trainTrack);
    }
    return trainTrack;
  }
  if (tgt < CROSSOVER_START_M) return trainTrack;
  return getOtherTrack(trainTrack);
}

/** Hàm nội suy hình chữ S tiếp tuyến mượt (0 -> 1) qua vùng ghi chuyển ray. */
export function crossoverEaseS(u: number): number {
  const clamped = Math.max(0, Math.min(1, u));
  return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
}

/** Đạo hàm của crossoverEaseS theo tham số u thuộc [0, 1]. */
export function crossoverEaseSDeriv(u: number): number {
  const clamped = Math.max(0, Math.min(1, u));
  return 0.5 * Math.PI * Math.sin(Math.PI * clamped);
}

/**
 * Thông số chuyển ray mượt tại khu vực ghi chuyển ray (330 - 450 m).
 */
export function getCrossoverGeometry(
  trainTrack: TrackId,
  trainPositionM: number,
  crossoverClosed: boolean
): {
  progress: number;
  linearU: number;
  fromTrack: TrackId;
  toTrack: TrackId;
  inSwitch: boolean;
} {
  if (!crossoverClosed) {
    return {
      progress: 0,
      linearU: 0,
      fromTrack: trainTrack,
      toTrack: trainTrack,
      inSwitch: false,
    };
  }

  if (trainPositionM >= CROSSOVER_END_M) {
    return {
      progress: 1,
      linearU: 1,
      fromTrack: getOtherTrack(trainTrack),
      toTrack: trainTrack,
      inSwitch: false,
    };
  }

  const toTrack = getOtherTrack(trainTrack);
  if (trainPositionM <= CROSSOVER_START_M) {
    return {
      progress: 0,
      linearU: 0,
      fromTrack: trainTrack,
      toTrack,
      inSwitch: false,
    };
  }

  const linearU =
    (trainPositionM - CROSSOVER_START_M) /
    (CROSSOVER_END_M - CROSSOVER_START_M);
  return {
    progress: crossoverEaseS(linearU),
    linearU,
    fromTrack: trainTrack,
    toTrack,
    inSwitch: true,
  };
}

/**
 * Trả về vị trí làn (1..2) và độ dốc ngang dTrack/dm tại từng lát cắt sM dọc thân tàu dài 172 m,
 * giúp từng toa uốn chữ S mượt đúng trên hai thanh ray ghi khi đi qua giao cắt 330-450 m.
 */
export function getTrainSampleTrackAtM(
  sampleM: number,
  trainPositionM: number,
  trainTrack: TrackId,
  crossoverClosed: boolean
): { trackPos: number; dTrackPerM: number } {
  if (!crossoverClosed) {
    return { trackPos: trainTrack, dTrackPerM: 0 };
  }

  const wrappedSample = wrapTrackM(sampleM);
  const headPos = wrapTrackM(trainPositionM);
  const switchSpan = CROSSOVER_END_M - CROSSOVER_START_M;

  // Khi đầu tàu đang trước/trong ghi (< 450 m): từ <=330 là fromTrack=trainTrack, 330..450 bẻ sang other
  // Khi đầu tàu vừa qua ghi (>= 450 m) nhưng đuôi vẫn còn nằm trước/trong 450 m: trainTrack đã đảo sang toTrack
  let preSwitchTrack: TrackId = trainTrack;
  let postSwitchTrack: TrackId = trainTrack;
  if (headPos < CROSSOVER_END_M) {
    preSwitchTrack = trainTrack;
    postSwitchTrack = getOtherTrack(trainTrack);
  } else {
    preSwitchTrack = getOtherTrack(trainTrack);
    postSwitchTrack = trainTrack;
  }

  // Nếu đầu tàu đã chạy xa hẳn khỏi vùng ghi (> CROSSOVER_END_M + 210 m) thì toàn thân đang trên làn postSwitchTrack
  const headClearedCompletely = headPos >= CROSSOVER_END_M + 210 || headPos < CROSSOVER_START_M;
  if (headClearedCompletely) {
    return { trackPos: trainTrack, dTrackPerM: 0 };
  }

  if (wrappedSample <= CROSSOVER_START_M) {
    return { trackPos: preSwitchTrack, dTrackPerM: 0 };
  }
  if (wrappedSample >= CROSSOVER_END_M) {
    return { trackPos: postSwitchTrack, dTrackPerM: 0 };
  }

  const u = (wrappedSample - CROSSOVER_START_M) / switchSpan;
  const eased = crossoverEaseS(u);
  const delta = postSwitchTrack - preSwitchTrack;
  return {
    trackPos: preSwitchTrack + delta * eased,
    dTrackPerM: (delta * crossoverEaseSDeriv(u)) / switchSpan,
  };
}

export function isObstacleOnProjectedRoute(
  state: Pick<SimulationState, 'trainTrack' | 'trainPositionM' | 'crossoverClosed'> & {
    trackMode?: TrackMode;
  },
  obs: ObstacleItem
): boolean {
  if (obs.track === 'both') return true;
  const obsM = obs.positionM;

  if (
    state.crossoverClosed &&
    state.trainPositionM < CROSSOVER_END_M &&
    obsM >= CROSSOVER_START_M - 15 &&
    obsM <= CROSSOVER_END_M + 15
  ) {
    return true;
  }

  const expectedTrack = getProjectedTrackAt(
    state.trainTrack,
    state.trainPositionM,
    state.crossoverClosed,
    obsM,
    state.trackMode ?? 'curve'
  );
  return obs.track === expectedTrack;
}

export function getSpeedLimitsForDistanceM(
  trackDistM: number,
  serviceDecelMs2 = SERVICE_DECEL_MS2,
  emergencyDecelMs2 = EMERGENCY_DECEL_MS2
): {
  serviceSpeedKmh: number;
  emergencySpeedKmh: number;
} {
  const safeKinematicDist = Math.max(0, trackToKinematicMeters(trackDistM));
  const vs =
    -serviceDecelMs2 * DRIVER_REACTION_SEC +
    Math.sqrt(
      Math.pow(serviceDecelMs2 * DRIVER_REACTION_SEC, 2) +
        2 * serviceDecelMs2 * safeKinematicDist
    );
  const ve =
    -emergencyDecelMs2 * ATP_REACTION_SEC +
    Math.sqrt(
      Math.pow(emergencyDecelMs2 * ATP_REACTION_SEC, 2) +
        2 * emergencyDecelMs2 * safeKinematicDist
    );

  return {
    serviceSpeedKmh: Math.min(MAX_SPEED_KMH, Math.max(0, vs * 3.6)),
    emergencySpeedKmh: Math.min(MAX_SPEED_KMH, Math.max(0, ve * 3.6)),
  };
}

export function evaluateSignalling(state: SimulationState): SignallingEvaluation {
  const obstacles = Array.isArray(state.obstacles) ? state.obstacles : [];
  const useEmergencyLimit =
    state.brakeMode === 'emergency' ||
    (state.autoAtp && state.autoAtpBrakeMode === 'emergency');

  const isClosedLoop = state.trackMode === 'curve' && state.loopMode;
  const currSample = getTrackSampleForMode(state.trainPositionM, state.trackMode);
  const enLookaheadKmh = getEn13803LookaheadCeilingKmh(
    state.trainPositionM,
    state.loopMode,
    state.trackMode
  );
  const en13803: AlignmentGeometrySnapshot =
    state.trackMode === 'curve'
      ? evaluateEn13803At(state.trainPositionM, state.currentSpeedKmh, enLookaheadKmh)
      : {
          segmentName: currSample.segmentName,
          zoneLabel: currSample.zoneLabel,
          isCurve: false,
          isTransition: false,
          radiusM: null,
          appliedCantMm: 0,
          cantDeficiencyMm: 0,
          cantDeficiencyLimitMm:
            state.currentSpeedKmh > 300
              ? EN13803_CANT_DEF_LIMIT_GT_300_MM
              : EN13803_CANT_DEF_LIMIT_LE_300_MM,
          lateralAccelMs2: 0,
          cantRateMmPerS: 0,
          cantDefRateMmPerS: 0,
          cantGradientMmPerM: 0,
          elevationM: 0,
          gradePermille: 0,
          verticalRadiusM: null,
          en13803SegmentCeilingKmh: MAX_SPEED_KMH,
          en13803LookaheadCeilingKmh: MAX_SPEED_KMH,
          slopeGravityMs2: 0,
        };
  const braking = computeBrakingMetrics(state.currentSpeedKmh, currSample.gradePermille);
  const activeBlockIndex = getBlockIndexForM(state.trainPositionM);

  const obstacleBlockIndices = Array.from(
    new Set(obstacles.map((obs) => getBlockIndexForM(obs.positionM)))
  );

  const activeRouteObstacles = obstacles.filter((obs) =>
    isObstacleOnProjectedRoute(state, obs)
  );
  const hasAnyBlockingObstacle = activeRouteObstacles.length > 0;

  const activeRouteObstacleBlockIndices = Array.from(
    new Set(activeRouteObstacles.map((obs) => getBlockIndexForM(obs.positionM)))
  );

  // Vật cản gần nhất nằm trên tuyến chạy phía trước đầu tàu (hỗ trợ quấn vòng 3000 -> 0 m ở chế độ Đường cong)
  const blockingWithDist = activeRouteObstacles
    .map((obs) => ({
      obs,
      dist: getForwardDistanceM(state.trainPositionM, obs.positionM, isClosedLoop),
    }))
    .filter((item): item is { obs: ObstacleItem; dist: number } => item.dist !== null)
    .sort((a, b) => a.dist - b.dist);

  const nearestEntry = blockingWithDist[0] ?? null;
  const nearestObstacle = nearestEntry?.obs ?? null;
  const onActiveRoute = nearestObstacle !== null;

  const distanceToObstacleM = nearestEntry ? nearestEntry.dist : null;
  const timeToImpactSec =
    distanceToObstacleM !== null && braking.speedMs > 0.5
      ? distanceToObstacleM / braking.speedMs
      : null;

  const activeDangerBaseM =
    state.brakeMode === 'service'
      ? braking.serviceActiveDangerM
      : braking.dangerThresholdM;

  const refMaxSpeedKmh = Math.max(state.currentSpeedKmh, state.targetSpeedKmh);
  const refBraking =
    (state.dangerActive && state.brakeMode === 'emergency') ||
    (state.riskActive && state.brakeMode === 'service')
      ? computeBrakingMetrics(refMaxSpeedKmh, currSample.gradePermille)
      : null;

  const effectiveDangerThresholdM =
    state.dangerActive && state.brakeMode === 'emergency' && refBraking
      ? Math.max(activeDangerBaseM, refBraking.dangerThresholdM)
      : activeDangerBaseM;

  const effectiveWarningHorizonM =
    state.riskActive && state.brakeMode === 'service' && refBraking
      ? Math.max(braking.warningHorizonM, refBraking.warningHorizonM)
      : braking.warningHorizonM;

  let aspect: SignalAspect = 'safe';
  let obstacleCeilingKmh = MAX_SPEED_KMH;

  if (state.collisionOccurred) {
    aspect = 'danger';
    obstacleCeilingKmh = 0;
  } else if (nearestObstacle && distanceToObstacleM !== null) {
    const limits = getSpeedLimitsForDistanceM(
      distanceToObstacleM,
      braking.effectiveServiceDecelMs2,
      braking.effectiveEmergencyDecelMs2
    );
    const curveLimit = Math.round(
      useEmergencyLimit ? limits.emergencySpeedKmh : limits.serviceSpeedKmh
    );
    if (
      (state.dangerActive && state.brakeMode === 'emergency') ||
      distanceToObstacleM <= effectiveDangerThresholdM
    ) {
      aspect = 'danger';
      obstacleCeilingKmh = 0;
    } else if (
      (state.riskActive && state.brakeMode === 'service') ||
      distanceToObstacleM <= effectiveWarningHorizonM
    ) {
      aspect = 'risk';
      obstacleCeilingKmh = curveLimit;
    } else {
      obstacleCeilingKmh = curveLimit;
    }
  }

  const atpCeilingKmh = Math.round(Math.min(obstacleCeilingKmh, enLookaheadKmh));

  // Luật đèn tín hiệu cho S1..S5 tại Đ3, Đ7, Đ11, Đ15, Đ19:
  const blockSignals: SignalAspect[] = SIGNAL_MASTS.map((mast) => {
    const hasNeighborObstacle = activeRouteObstacles.some((obs) => {
      const obsBlockIdx = getBlockIndexForM(obs.positionM);
      const rawDiff = Math.abs(obsBlockIdx - mast.blockIndex);
      const diff =
        state.trackMode === 'curve'
          ? Math.min(rawDiff, BLOCK_COUNT - rawDiff)
          : rawDiff;
      return diff <= 1;
    });
    return hasNeighborObstacle ? 'danger' : 'safe';
  });

  if (state.trackMode === 'curve') {
    for (let i = 0; i < blockSignals.length; i++) {
      const nextIdx = (i + 1) % blockSignals.length;
      if (blockSignals[nextIdx] === 'danger' && blockSignals[i] !== 'danger') {
        blockSignals[i] = 'risk';
      }
    }
  } else {
    for (let i = 0; i < blockSignals.length - 1; i++) {
      if (blockSignals[i + 1] === 'danger' && blockSignals[i] !== 'danger') {
        blockSignals[i] = 'risk';
      }
    }
  }

  const triggeredSensors = Array.from(
    new Set(obstacles.map((obs) => getSensorForPosition(obs.positionM)))
  );

  const sensorZone =
    triggeredSensors.length > 0 ? triggeredSensors.join(', ') : 'Thông thoáng';

  return {
    aspect,
    atpCeilingKmh,
    nearestObstacle,
    distanceToObstacleM,
    timeToImpactSec,
    onActiveRoute,
    hasAnyBlockingObstacle,
    sensorZone,
    triggeredSensors,
    braking,
    en13803,
    activeBlockIndex,
    obstacleBlockIndices,
    activeRouteObstacleBlockIndices,
    blockSignals,
    brakeRecommended: aspect === 'danger' && state.currentSpeedKmh > 1,
  };
}

export const SIM_TIME_SCALE = 54;

/**
 * Thực hiện một bước nhỏ mô phỏng ở tỉ lệ thời gian nhanh để giữ độ chính xác vật lý khi tăng tốc độ phát.
 */
function stepSimulationSubstep(prev: SimulationState, dtSec: number): SimulationState {
  if (!prev.running) return prev;

  const evaluation = evaluateSignalling(prev);

  let nextAutoDelay = prev.autoServiceDelayProgress ?? null;
  if (evaluation.aspect === 'safe' || prev.brakeMode !== 'none') {
    nextAutoDelay = null;
  }

  let effectiveBrakeMode = prev.brakeMode;
  if (prev.autoAtp && prev.currentSpeedKmh > 0) {
    if (evaluation.aspect === 'danger') {
      effectiveBrakeMode = 'emergency';
      nextAutoDelay = null;
    } else if (
      evaluation.aspect === 'risk' &&
      prev.autoAtpBrakeMode === 'service' &&
      prev.brakeMode === 'none'
    ) {
      if (nextAutoDelay === null) {
        // Chọn ngẫu nhiên thời điểm bấm phanh thường trong đoạn Vàng (8% -> 88% trước ngưỡng Đỏ) cho chân thực
        nextAutoDelay = 0.08 + Math.random() * 0.8;
      }
      const dist = evaluation.distanceToObstacleM;
      const span = Math.max(
        10,
        evaluation.braking.warningHorizonM - evaluation.braking.dangerThresholdM
      );
      const progressInYellow =
        dist !== null ? (evaluation.braking.warningHorizonM - dist) / span : 1;
      if (progressInYellow >= nextAutoDelay) {
        effectiveBrakeMode = 'service';
        nextAutoDelay = null;
      }
    }
  }

  const gradePermille = evaluation.en13803.gradePermille;
  const slopeGravityMs2 = GRAVITY_MS2 * (gradePermille / 1000);
  const enCurveCeilingMs = evaluation.en13803.en13803LookaheadCeilingKmh / 3.6;

  let speedMs = prev.currentSpeedKmh / 3.6;
  const desiredTargetMs = prev.targetSpeedKmh / 3.6;
  const effectiveCruiseTargetMs = Math.min(desiredTargetMs, enCurveCeilingMs);
  let decel = 0;
  let decelSource: DecelSource = 'none';

  const dtScaled = dtSec * SIM_TIME_SCALE;

  if (prev.collisionOccurred) {
    speedMs = 0;
    decelSource = 'none';
  } else if (effectiveBrakeMode === 'emergency') {
    decel = getSlopeCompensatedDecelMs2(EMERGENCY_DECEL_MS2, gradePermille);
    decelSource = 'emergency';
    speedMs = Math.max(0, speedMs - decel * dtScaled);
  } else if (effectiveBrakeMode === 'service') {
    decel = getSlopeCompensatedDecelMs2(SERVICE_DECEL_MS2, gradePermille);
    decelSource = 'service';
    speedMs = Math.max(0, speedMs - decel * dtScaled);
  } else if (speedMs > effectiveCruiseTargetMs + 0.05) {
    // Giảm tốc tự động theo tiêu chuẩn EN 13803:2017 (độ cong / thiếu siêu cao / độ dốc đồi núi) hoặc hạ tốc độ đặt
    const isEnCurveLimiting = enCurveCeilingMs < desiredTargetMs - 0.1;
    const baseDecel = isEnCurveLimiting
      ? EN13803_COMFORT_DECEL_MS2
      : SERVICE_DECEL_MS2 * 0.7;
    decel = getSlopeCompensatedDecelMs2(baseDecel, gradePermille);
    decelSource = isEnCurveLimiting ? 'en13803_curve' : 'target_trim';
    speedMs = Math.max(effectiveCruiseTargetMs, speedMs - decel * dtScaled);
  } else if (speedMs < effectiveCruiseTargetMs) {
    // Tăng tốc có xét lực cản trọng lực khi leo dốc đồi núi (+g·i/1000)
    const netAccel = Math.max(0.45, TRACTION_ACCEL_MS2 - slopeGravityMs2);
    speedMs = Math.min(effectiveCruiseTargetMs, speedMs + netAccel * dtScaled);
  }

  const nextSpeedKmh = speedMs * 3.6;
  const deltaKinematicMeters = speedMs * dtScaled;
  const deltaTrackM = kinematicToTrackMeters(deltaKinematicMeters);
  let nextPosM = prev.trainPositionM + deltaTrackM;
  let nextTrack: TrackId = prev.trainTrack;
  let collisionOccurred = prev.collisionOccurred;
  let nextRunning: boolean = prev.running;

  const isClosedLoop = prev.trackMode === 'curve' && prev.loopMode;

  // Kiểm tra va chạm vật cản trên tuyến chạy (hỗ trợ vòng qua 3000 -> 0 m ở chế độ Đường cong)
  const obstacles = Array.isArray(prev.obstacles) ? prev.obstacles : [];
  const hitCandidates = obstacles
    .filter((obs) => {
      if (!isObstacleOnProjectedRoute(prev, obs)) return false;
      const forward = getForwardDistanceM(prev.trainPositionM, obs.positionM, isClosedLoop);
      return forward !== null && forward <= deltaTrackM + 5;
    })
    .map((obs) => ({
      obs,
      forward: getForwardDistanceM(prev.trainPositionM, obs.positionM, isClosedLoop) ?? 0,
    }))
    .sort((a, b) => a.forward - b.forward);

  if (hitCandidates.length > 0) {
    const first = hitCandidates[0];
    nextPosM = wrapTrackM(Math.max(0, first.obs.positionM - 5));
    collisionOccurred = true;
    nextRunning = false;
  }

  // Khi đầu tàu đi qua hết ghi chuyển ray (450 m), tàu chính thức sang ray mới
  if (
    prev.crossoverClosed &&
    !collisionOccurred &&
    prev.trainPositionM < CROSSOVER_END_M &&
    nextPosM >= CROSSOVER_END_M
  ) {
    nextTrack = getOtherTrack(prev.trainTrack);
  }

  // Hoàn tất hành trình 3000 m: Đường cong khép vòng chạy tiếp liên tục; Đường thẳng lặp lại từ 0 m / 0 km/h
  let wrappedLoop = false;
  let wrappedResetSpeed = false;
  let completedJourney = false;
  if (!collisionOccurred && nextPosM >= MODEL_LENGTH_M) {
    if (prev.loopMode) {
      if (prev.trackMode === 'curve') {
        nextPosM = nextPosM % MODEL_LENGTH_M;
      } else {
        nextPosM = 0;
        effectiveBrakeMode = 'none';
        decel = 0;
        decelSource = 'none';
        wrappedResetSpeed = true;
      }
      collisionOccurred = false;
      wrappedLoop = true;
      completedJourney = true;
    } else {
      nextPosM = MODEL_LENGTH_M;
      nextRunning = false;
      completedJourney = true;
    }
  }

  const finalSpeedKmh = collisionOccurred || wrappedResetSpeed ? 0 : nextSpeedKmh;

  // Nếu hãm tàu dừng hẳn về 0 km/h thì dừng mô phỏng nhưng giữ nguyên đường quỹ đạo xanh
  if (
    !completedJourney &&
    effectiveBrakeMode !== 'none' &&
    prev.currentSpeedKmh > 0.1 &&
    finalSpeedKmh <= 0.05
  ) {
    nextRunning = false;
  }

  // Cập nhật đường quỹ đạo xanh; chỉ xóa khi kết thúc 3000 m hoặc người dùng đặt lại
  let nextTrail: TrajectoryPoint[];
  if (completedJourney || wrappedLoop) {
    nextTrail =
      prev.trackMode === 'curve' && wrappedLoop
        ? [
            {
              x: Number(nextPosM.toFixed(2)),
              y: Number(finalSpeedKmh.toFixed(1)),
            },
          ]
        : [];
  } else {
    const prevTrail = Array.isArray(prev.trailPoints) ? prev.trailPoints : [];
    const startPt: TrajectoryPoint = {
      x: Number(prev.trainPositionM.toFixed(2)),
      y: Number(prev.currentSpeedKmh.toFixed(1)),
    };
    const currPt: TrajectoryPoint = {
      x: Number(nextPosM.toFixed(2)),
      y: Number((finalSpeedKmh <= 0.05 ? 0 : finalSpeedKmh).toFixed(1)),
    };

    if (prevTrail.length === 0) {
      nextTrail =
        currPt.x > startPt.x + 0.2 || Math.abs(currPt.y - startPt.y) > 0.2
          ? [startPt, currPt]
          : [startPt];
    } else {
      const last = prevTrail[prevTrail.length - 1];
      const haltedAtStop =
        !nextRunning &&
        (Math.abs(currPt.x - last.x) > 0.1 || Math.abs(currPt.y - last.y) > 0.05);
      if (
        Math.abs(currPt.x - last.x) >= 8 ||
        Math.abs(currPt.y - last.y) >= 2.2 ||
        haltedAtStop
      ) {
        nextTrail = [...prevTrail, currPt];
      } else {
        nextTrail = prevTrail;
      }
    }
  }

  const nextDangerActive =
    !completedJourney && (collisionOccurred || evaluation.aspect === 'danger');
  const nextRiskActive =
    !completedJourney && !collisionOccurred && evaluation.aspect === 'risk';

  return {
    ...prev,
    running: nextRunning,
    currentSpeedKmh: finalSpeedKmh <= 0.05 ? 0 : finalSpeedKmh,
    trainTrack: nextTrack,
    trainPositionM: nextPosM,
    brakeMode: effectiveBrakeMode,
    decelSource,
    decelerationMs2: decel,
    elapsedSec: prev.elapsedSec + dtSec,
    collisionOccurred,
    riskActive: nextRiskActive,
    dangerActive: nextDangerActive,
    autoServiceDelayProgress: nextAutoDelay,
    trailPoints: nextTrail,
  };
}

/**
 * Cập nhật chuyển động tàu theo bước thời gian dtSec (chia bước nhỏ khi cần), tích hợp giảm tốc EN 13803:2017.
 */
export function stepSimulation(prev: SimulationState, dtSec: number): SimulationState {
  if (!prev.running || dtSec <= 0) return prev;
  const substeps = Math.max(1, Math.min(10, Math.ceil((dtSec * SIM_TIME_SCALE) / 0.45)));
  const subDt = dtSec / substeps;
  let state = prev;
  for (let i = 0; i < substeps; i++) {
    if (!state.running) break;
    state = stepSimulationSubstep(state, subDt);
  }
  return state;
}

export interface AutoAtpConfig {
  autoAtp?: boolean;
  autoAtpBrakeMode?: AutoAtpBrakeMode;
  trackMode?: TrackMode;
}

export function createIdleInitialState(
  prevAudio = false,
  atpConfig?: AutoAtpConfig
): SimulationState {
  return {
    running: false,
    trackMode: atpConfig?.trackMode ?? 'curve',
    loopMode: true,
    autoAtp: atpConfig?.autoAtp ?? true,
    autoAtpBrakeMode: atpConfig?.autoAtpBrakeMode ?? 'service',
    audioEnabled: prevAudio,
    targetSpeedKmh: 300,
    currentSpeedKmh: 0,
    trainTrack: 1,
    trainPositionM: 0,
    brakeMode: 'none',
    decelSource: 'none',
    decelerationMs2: 0,
    obstacles: [],
    crossoverClosed: false,
    elapsedSec: 0,
    collisionOccurred: false,
    riskActive: false,
    dangerActive: false,
    autoServiceDelayProgress: null,
    trailPoints: [],
  };
}

export function createScenarioState(
  scenario: ScenarioId,
  prevAudio: boolean,
  atpConfig?: AutoAtpConfig
): SimulationState {
  const base = createIdleInitialState(prevAudio, atpConfig);

  switch (scenario) {
    case 'brief_danger':
      return {
        ...base,
        running: true,
        loopMode: false,
        currentSpeedKmh: 0,
        targetSpeedKmh: 300,
        obstacles: [
          {
            id: 'obs-1',
            track: 1,
            positionM: 680,
            type: 'tree',
          },
        ],
      };
    case 'nominal_300':
      return {
        ...base,
        running: true,
        loopMode: true,
        currentSpeedKmh: 0,
        targetSpeedKmh: 300,
        obstacles: [],
      };
    case 'dual_track_block':
      return {
        ...base,
        running: true,
        loopMode: false,
        crossoverClosed: true,
        currentSpeedKmh: 0,
        targetSpeedKmh: 300,
        obstacles: [
          {
            id: 'obs-1',
            track: 'both',
            positionM: 960,
            type: 'rock',
          },
        ],
      };
  }
}

export interface CorridorCurvePoint {
  m: number;
  serviceSpeedKmh: number;
  emergencySpeedKmh: number;
  en13803LimitKmh: number;
}

/**
 * Tính đường cong giám sát hãm có xét ảnh hưởng độ dốc dọc tuyến & giới hạn EN 13803:2017 trên vòng lặp 0..3000 m.
 */
export function getCorridorBrakingProfile(
  hasBlockingAhead: boolean,
  nearestBlockingM: number,
  trackMode: TrackMode = 'curve'
): CorridorCurvePoint[] {
  const stepM = 10;
  const sampleMs: number[] = [];
  for (let m = 0; m <= MODEL_LENGTH_M; m += stepM) {
    sampleMs.push(m);
  }

  const clampedObs = hasBlockingAhead
    ? Math.max(0, Math.min(MODEL_LENGTH_M, nearestBlockingM))
    : MODEL_LENGTH_M;

  if (hasBlockingAhead) {
    const candidates = [
      Math.max(0, Number((clampedObs - 0.5).toFixed(2))),
      clampedObs,
      Math.min(MODEL_LENGTH_M, Number((clampedObs + 0.5).toFixed(2))),
    ];
    for (const c of candidates) {
      if (!sampleMs.includes(c)) sampleMs.push(c);
    }
  }
  sampleMs.sort((a, b) => a - b);

  const stopTargetM = hasBlockingAhead
    ? Math.max(0, clampedObs - SAFE_STOP_BUFFER_M)
    : clampedObs;

  // Tích phân ngược đường cong hãm từ điểm dừng an toàn trước vật cản (clampedObs - SAFE_STOP_BUFFER_M)
  const serviceMap = new Map<number, number>();
  const emergencyMap = new Map<number, number>();

  if (hasBlockingAhead) {
    let stopIdx = sampleMs.findIndex((val) => val >= stopTargetM);
    if (stopIdx === -1) stopIdx = sampleMs.length - 1;
    let vsMs = 0;
    let veMs = 0;
    for (let i = stopIdx; i >= 0; i--) {
      const m = sampleMs[i];
      if (i < stopIdx) {
        const nextM = sampleMs[i + 1];
        const dsTrack = Math.max(0, nextM - m);
        const dsKin = trackToKinematicMeters(dsTrack);
        const midSample = getTrackSampleForMode(0.5 * (m + nextM), trackMode);
        const aService = getSlopeCompensatedDecelMs2(
          SERVICE_DECEL_MS2,
          midSample.gradePermille
        );
        const aEmergency = getSlopeCompensatedDecelMs2(
          EMERGENCY_DECEL_MS2,
          midSample.gradePermille
        );

        const vsStop = Math.sqrt(Math.max(0, vsMs * vsMs + 2 * aService * dsKin));
        const veStop = Math.sqrt(Math.max(0, veMs * veMs + 2 * aEmergency * dsKin));
        vsMs = vsStop;
        veMs = veStop;
      }

      const distToStop = Math.max(0, stopTargetM - m);
      const localSample = getTrackSampleForMode(m, trackMode);
      const localServiceEff = getSlopeCompensatedDecelMs2(
        SERVICE_DECEL_MS2,
        localSample.gradePermille
      );
      const localEmergencyEff = getSlopeCompensatedDecelMs2(
        EMERGENCY_DECEL_MS2,
        localSample.gradePermille
      );

      // Tính chiết khấu phản xạ tài xế / ATP lên tốc độ tối đa cho phép
      const reactServiceKmh = getSpeedLimitsForDistanceM(
        distToStop,
        localServiceEff,
        localEmergencyEff
      ).serviceSpeedKmh;
      const reactEmergencyKmh = getSpeedLimitsForDistanceM(
        distToStop,
        localServiceEff,
        localEmergencyEff
      ).emergencySpeedKmh;

      serviceMap.set(m, Math.min(MAX_SPEED_KMH, vsMs * 3.6, reactServiceKmh));
      emergencyMap.set(m, Math.min(MAX_SPEED_KMH, veMs * 3.6, reactEmergencyKmh));
    }
  }

  return sampleMs.map((m) => {
    const enSample = getTrackSampleForMode(m, trackMode);
    const enLimit = enSample.en13803MaxSpeedKmh;
    if (!hasBlockingAhead || m >= stopTargetM) {
      return {
        m,
        serviceSpeedKmh: 0,
        emergencySpeedKmh: 0,
        en13803LimitKmh: enLimit,
      };
    }
    return {
      m,
      serviceSpeedKmh: serviceMap.get(m) ?? 0,
      emergencySpeedKmh: emergencyMap.get(m) ?? 0,
      en13803LimitKmh: enLimit,
    };
  });
}
