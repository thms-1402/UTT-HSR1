import type {
  AutoAtpBrakeMode,
  BrakingMetrics,
  ObstacleItem,
  ScenarioId,
  SignalAspect,
  SignallingEvaluation,
  SimulationState,
  TrackId,
  TrajectoryPoint,
} from '../types/signalling';

export const MODEL_LENGTH_CM = 80;
export const SCALE_METERS_PER_CM = 250; // Mô hình 80 cm tương ứng tuyến dài 20 km (20.000 m)
export const TRAIN_LENGTH_CM = 2.6;
export const CROSSOVER_START_CM = 35;
export const CROSSOVER_END_CM = 43;
export const MAX_SPEED_KMH = 350;

// Tham số động lực học tàu cao tốc
export const SERVICE_DECEL_MS2 = 1.1;
export const EMERGENCY_DECEL_MS2 = 1.48;
export const TRACTION_ACCEL_MS2 = 1.6;
export const DRIVER_REACTION_SEC = 1.2;
export const ATP_REACTION_SEC = 0.55;

export const SENSOR_NODES = [
  { id: 'CB1', label: 'Cảm biến 1', positionCm: 17.5, rangeCm: 12 },
  { id: 'CB2', label: 'Cảm biến 2', positionCm: 32.5, rangeCm: 12 },
  { id: 'CB3', label: 'Cảm biến 3', positionCm: 47.5, rangeCm: 12 },
  { id: 'CB4', label: 'Cảm biến 4', positionCm: 62.5, rangeCm: 12 },
  { id: 'CB5', label: 'Cảm biến 5', positionCm: 77.5, rangeCm: 12 },
] as const;

// 5 cột đèn tín hiệu dọc tuyến: S1 (Đ4), S2 (Đ7), S3 (Đ10), S4 (Đ13), S5 (Đ16)
export const SIGNAL_MASTS = [
  { id: 'S1', blockIndex: 3, positionCm: 17.5 },
  { id: 'S2', blockIndex: 6, positionCm: 32.5 },
  { id: 'S3', blockIndex: 9, positionCm: 47.5 },
  { id: 'S4', blockIndex: 12, positionCm: 62.5 },
  { id: 'S5', blockIndex: 15, positionCm: 77.5 },
] as const;

export function cmToMeters(cm: number): number {
  return cm * SCALE_METERS_PER_CM;
}

export function metersToCm(meters: number): number {
  return meters / SCALE_METERS_PER_CM;
}

export function getBlockIndexForCm(cm: number): number {
  return Math.min(15, Math.max(0, Math.floor(cm / 5)));
}

/**
 * Tính quãng đường hãm tiêu chuẩn và hãm khẩn cấp theo đơn vị m (thực tế) và cm (mô hình 80 cm).
 */
export function computeBrakingMetrics(speedKmh: number): BrakingMetrics {
  const speedMs = Math.max(0, speedKmh) / 3.6;

  const serviceBrakeDistM =
    speedMs > 0.1
      ? speedMs * DRIVER_REACTION_SEC + (speedMs * speedMs) / (2 * SERVICE_DECEL_MS2)
      : 0;
  const emergencyBrakeDistM =
    speedMs > 0.1
      ? speedMs * ATP_REACTION_SEC + (speedMs * speedMs) / (2 * EMERGENCY_DECEL_MS2)
      : 0;

  // Ngưỡng Đèn Vàng/Cam đặt tại Đường hãm thường (hãm thường 1,10 m/s² kịp dừng cách vật cản ~0,76 cm)
  const minSafeServiceStopDistM =
    (speedMs * speedMs) / (2 * SERVICE_DECEL_MS2) + 190;
  const warningHorizonM =
    speedMs > 0.5
      ? Math.max(260, serviceBrakeDistM, minSafeServiceStopDistM)
      : 260;

  // Ngưỡng Đèn Đỏ đặt tại Đường hãm khẩn cấp (hãm khẩn cấp 1,48 m/s² kịp dừng cách vật cản ~0,70 cm)
  const minSafeEmergencyStopDistM =
    (speedMs * speedMs) / (2 * EMERGENCY_DECEL_MS2) + 175;
  const dangerThresholdM =
    speedMs > 0.5
      ? Math.max(150, emergencyBrakeDistM, minSafeEmergencyStopDistM)
      : 150;

  return {
    speedMs,
    serviceBrakeDistM,
    emergencyBrakeDistM,
    serviceBrakeDistCm: metersToCm(serviceBrakeDistM),
    emergencyBrakeDistCm: metersToCm(emergencyBrakeDistM),
    warningHorizonM,
    warningHorizonCm: metersToCm(warningHorizonM),
    dangerThresholdM,
    dangerThresholdCm: metersToCm(dangerThresholdM),
  };
}

export function getSensorForPosition(positionCm: number): string {
  let closestLabel = 'Cảm biến đầu tàu';
  let minDist = Infinity;
  for (const sensor of SENSOR_NODES) {
    const d = Math.abs(sensor.positionCm - positionCm);
    if (d <= sensor.rangeCm && d < minDist) {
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
 * Xác định tuyến ray dự kiến mà tàu sẽ đi qua tại tọa độ targetCm.
 */
export function getProjectedTrackAt(
  trainTrack: TrackId,
  trainPositionCm: number,
  crossoverClosed: boolean,
  targetCm: number
): TrackId {
  if (!crossoverClosed) return trainTrack;
  if (trainPositionCm >= CROSSOVER_END_CM) return trainTrack;
  if (targetCm < CROSSOVER_START_CM) return trainTrack;
  return getOtherTrack(trainTrack);
}

/**
 * Thông số chuyển ray mượt tại khu vực ghi chuyển ray (35 - 43 cm).
 */
export function getCrossoverGeometry(
  trainTrack: TrackId,
  trainPositionCm: number,
  crossoverClosed: boolean
): {
  progress: number;
  fromTrack: TrackId;
  toTrack: TrackId;
  inSwitch: boolean;
} {
  if (!crossoverClosed) {
    return {
      progress: 0,
      fromTrack: trainTrack,
      toTrack: trainTrack,
      inSwitch: false,
    };
  }

  if (trainPositionCm >= CROSSOVER_END_CM) {
    return {
      progress: 1,
      fromTrack: getOtherTrack(trainTrack),
      toTrack: trainTrack,
      inSwitch: false,
    };
  }

  const toTrack = getOtherTrack(trainTrack);
  if (trainPositionCm <= CROSSOVER_START_CM) {
    return {
      progress: 0,
      fromTrack: trainTrack,
      toTrack,
      inSwitch: false,
    };
  }

  const progress =
    (trainPositionCm - CROSSOVER_START_CM) /
    (CROSSOVER_END_CM - CROSSOVER_START_CM);
  return {
    progress,
    fromTrack: trainTrack,
    toTrack,
    inSwitch: true,
  };
}

export function isObstacleOnProjectedRoute(
  state: Pick<SimulationState, 'trainTrack' | 'trainPositionCm' | 'crossoverClosed'>,
  obs: ObstacleItem
): boolean {
  if (obs.track === 'both') return true;
  const obsCm = obs.positionCm;

  if (
    state.crossoverClosed &&
    state.trainPositionCm < CROSSOVER_END_CM &&
    obsCm >= CROSSOVER_START_CM - 1 &&
    obsCm <= CROSSOVER_END_CM + 1
  ) {
    return true;
  }

  const expectedTrack = getProjectedTrackAt(
    state.trainTrack,
    state.trainPositionCm,
    state.crossoverClosed,
    obsCm
  );
  return obs.track === expectedTrack;
}

export function getSpeedLimitsForDistanceM(distM: number): {
  serviceSpeedKmh: number;
  emergencySpeedKmh: number;
} {
  const safeDist = Math.max(0, distM);
  const vs =
    -SERVICE_DECEL_MS2 * DRIVER_REACTION_SEC +
    Math.sqrt(
      Math.pow(SERVICE_DECEL_MS2 * DRIVER_REACTION_SEC, 2) +
        2 * SERVICE_DECEL_MS2 * safeDist
    );
  const ve =
    -EMERGENCY_DECEL_MS2 * ATP_REACTION_SEC +
    Math.sqrt(
      Math.pow(EMERGENCY_DECEL_MS2 * ATP_REACTION_SEC, 2) +
        2 * EMERGENCY_DECEL_MS2 * safeDist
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
  const braking = computeBrakingMetrics(state.currentSpeedKmh);
  const activeBlockIndex = getBlockIndexForCm(state.trainPositionCm);

  const obstacleBlockIndices = Array.from(
    new Set(obstacles.map((obs) => getBlockIndexForCm(obs.positionCm)))
  );

  const activeRouteObstacles = obstacles.filter((obs) =>
    isObstacleOnProjectedRoute(state, obs)
  );
  const hasAnyBlockingObstacle = activeRouteObstacles.length > 0;

  const activeRouteObstacleBlockIndices = Array.from(
    new Set(activeRouteObstacles.map((obs) => getBlockIndexForCm(obs.positionCm)))
  );

  // Vật cản gần nhất nằm trên tuyến chạy phía trước đầu tàu
  const blockingAhead = activeRouteObstacles
    .filter((obs) => obs.positionCm >= state.trainPositionCm - 2)
    .sort((a, b) => a.positionCm - b.positionCm);

  const nearestObstacle = blockingAhead[0] ?? null;
  const onActiveRoute = nearestObstacle !== null;

  let distanceToObstacleCm: number | null = null;
  let distanceToObstacleM: number | null = null;
  let timeToImpactSec: number | null = null;

  if (nearestObstacle) {
    distanceToObstacleCm = Math.max(0, nearestObstacle.positionCm - state.trainPositionCm);
    distanceToObstacleM = cmToMeters(distanceToObstacleCm);
    if (braking.speedMs > 0.5) {
      timeToImpactSec = distanceToObstacleM / braking.speedMs;
    }
  }

  const refMaxSpeedKmh = Math.max(state.currentSpeedKmh, state.targetSpeedKmh);
  const refBraking =
    (state.dangerActive && state.brakeMode === 'emergency') ||
    (state.riskActive && state.brakeMode === 'service')
      ? computeBrakingMetrics(refMaxSpeedKmh)
      : null;

  const effectiveDangerThresholdM =
    state.dangerActive && state.brakeMode === 'emergency' && refBraking
      ? Math.max(braking.dangerThresholdM, refBraking.dangerThresholdM)
      : braking.dangerThresholdM;

  const effectiveWarningHorizonM =
    state.riskActive && state.brakeMode === 'service' && refBraking
      ? Math.max(braking.warningHorizonM, refBraking.warningHorizonM)
      : braking.warningHorizonM;

  let aspect: SignalAspect = 'safe';
  let atpCeilingKmh = MAX_SPEED_KMH;

  if (state.collisionOccurred) {
    aspect = 'danger';
    atpCeilingKmh = 0;
  } else if (nearestObstacle && distanceToObstacleM !== null) {
    const limits = getSpeedLimitsForDistanceM(distanceToObstacleM);
    const curveLimit = Math.round(
      useEmergencyLimit ? limits.emergencySpeedKmh : limits.serviceSpeedKmh
    );
    if (
      (state.dangerActive && state.brakeMode === 'emergency') ||
      distanceToObstacleM <= effectiveDangerThresholdM
    ) {
      aspect = 'danger';
      atpCeilingKmh = 0;
    } else if (
      (state.riskActive && state.brakeMode === 'service') ||
      distanceToObstacleM <= effectiveWarningHorizonM
    ) {
      aspect = 'risk';
      atpCeilingKmh = curveLimit;
    } else {
      atpCeilingKmh = curveLimit;
    }
  }

  // Luật đèn tín hiệu lân cận cho S1..S5:
  // 1) Cột đèn S(k) ở đoạn Đ(m) hiện ĐỎ nếu có vật cản trên tuyến chạy nằm trong đoạn lân cận [m-1 .. m+1]
  //    (VD: S3 ở Đ10 sẽ hiện Đỏ nếu từ Đ9 tới Đ11 có vật cản)
  const blockSignals: SignalAspect[] = SIGNAL_MASTS.map((mast) => {
    const hasNeighborObstacle = activeRouteObstacles.some((obs) => {
      const obsBlockIdx = getBlockIndexForCm(obs.positionCm);
      return Math.abs(obsBlockIdx - mast.blockIndex) <= 1;
    });
    return hasNeighborObstacle ? 'danger' : 'safe';
  });

  // 2) Cột đèn liền trước cột đèn Đỏ mặc định phải chuyển VÀNG (nếu chưa Đỏ)
  //    (VD: S3 Đỏ -> S2 trước S3 chuyển Vàng)
  for (let i = 0; i < blockSignals.length - 1; i++) {
    if (blockSignals[i + 1] === 'danger' && blockSignals[i] !== 'danger') {
      blockSignals[i] = 'risk';
    }
  }

  const triggeredSensors = Array.from(
    new Set(
      obstacles.map((obs) => getSensorForPosition(obs.positionCm))
    )
  );

  const sensorZone =
    triggeredSensors.length > 0 ? triggeredSensors.join(', ') : 'Thông thoáng';

  return {
    aspect,
    atpCeilingKmh,
    nearestObstacle,
    distanceToObstacleM,
    distanceToObstacleCm,
    timeToImpactSec,
    onActiveRoute,
    hasAnyBlockingObstacle,
    sensorZone,
    triggeredSensors,
    braking,
    activeBlockIndex,
    obstacleBlockIndices,
    activeRouteObstacleBlockIndices,
    blockSignals,
    brakeRecommended: aspect === 'danger' && state.currentSpeedKmh > 1,
  };
}

/**
 * Cập nhật chuyển động tàu theo bước thời gian dtSec.
 */
export function stepSimulation(prev: SimulationState, dtSec: number): SimulationState {
  if (!prev.running) return prev;

  const evaluation = evaluateSignalling(prev);

  let effectiveBrakeMode = prev.brakeMode;
  if (prev.autoAtp && prev.currentSpeedKmh > 0) {
    if (evaluation.aspect === 'danger') {
      // Quá tín hiệu vàng sang Đèn Đỏ -> bắt buộc hãm khẩn cấp
      effectiveBrakeMode = 'emergency';
    } else if (
      evaluation.aspect === 'risk' &&
      prev.autoAtpBrakeMode === 'service' &&
      prev.brakeMode === 'none'
    ) {
      // Nhận tín hiệu Đèn Vàng -> bắt đầu hãm thường
      effectiveBrakeMode = 'service';
    }
  }

  let speedMs = prev.currentSpeedKmh / 3.6;
  const targetMs = prev.targetSpeedKmh / 3.6;
  let decel = 0;

  const simTimeScale = 18;

  if (prev.collisionOccurred) {
    speedMs = 0;
  } else if (effectiveBrakeMode === 'emergency') {
    decel = EMERGENCY_DECEL_MS2;
    speedMs = Math.max(0, speedMs - decel * dtSec * simTimeScale);
  } else if (effectiveBrakeMode === 'service') {
    decel = SERVICE_DECEL_MS2;
    speedMs = Math.max(0, speedMs - decel * dtSec * simTimeScale);
  } else {
    if (speedMs < targetMs) {
      speedMs = Math.min(targetMs, speedMs + TRACTION_ACCEL_MS2 * dtSec * simTimeScale);
    } else if (speedMs > targetMs) {
      decel = SERVICE_DECEL_MS2 * 0.7;
      speedMs = Math.max(targetMs, speedMs - decel * dtSec * simTimeScale);
    }
  }

  const nextSpeedKmh = speedMs * 3.6;
  const deltaMeters = speedMs * dtSec * simTimeScale;
  const deltaCm = metersToCm(deltaMeters);
  let nextPosCm = prev.trainPositionCm + deltaCm;
  let nextTrack: TrackId = prev.trainTrack;
  let collisionOccurred = prev.collisionOccurred;
  let nextRunning: boolean = prev.running;

  // Kiểm tra va chạm với tất cả vật cản trên tuyến tàu đang chạy
  const obstacles = Array.isArray(prev.obstacles) ? prev.obstacles : [];
  const hitCandidates = obstacles
    .filter(
      (obs) =>
        isObstacleOnProjectedRoute(prev, obs) &&
        prev.trainPositionCm <= obs.positionCm &&
        nextPosCm >= obs.positionCm - 0.5
    )
    .sort((a, b) => a.positionCm - b.positionCm);

  if (hitCandidates.length > 0) {
    nextPosCm = Math.max(prev.trainPositionCm, hitCandidates[0].positionCm - 0.5);
    collisionOccurred = true;
    nextRunning = false;
  }

  // Khi đầu tàu đi qua hết ghi chuyển ray (43 cm), tàu chính thức sang ray mới
  if (
    prev.crossoverClosed &&
    !collisionOccurred &&
    prev.trainPositionCm < CROSSOVER_END_CM &&
    nextPosCm >= CROSSOVER_END_CM
  ) {
    nextTrack = getOtherTrack(prev.trainTrack);
  }

  // Lặp lại chu trình trên đoạn ray 80 cm (về lại Đ1) hoặc kết thúc lượt chạy
  let wrappedLoop = false;
  let completed80CmJourney = false;
  if (nextPosCm >= MODEL_LENGTH_CM) {
    if (prev.loopMode) {
      nextPosCm = 0;
      collisionOccurred = false;
      effectiveBrakeMode = 'none';
      decel = 0;
      wrappedLoop = true;
      completed80CmJourney = true;
    } else {
      nextPosCm = MODEL_LENGTH_CM;
      nextRunning = false;
      completed80CmJourney = true;
    }
  }

  // Khi quay vòng chạy tuần hoàn, bắt đầu lại từ 0 km/h để tăng tốc dần như lúc xuất phát
  const finalSpeedKmh = collisionOccurred || wrappedLoop ? 0 : nextSpeedKmh;

  // Nếu hãm tàu dừng hẳn về 0 km/h thì dừng tàu nhưng vẫn giữ nguyên quỹ đạo xanh
  if (
    !completed80CmJourney &&
    effectiveBrakeMode !== 'none' &&
    prev.currentSpeedKmh > 0.1 &&
    finalSpeedKmh <= 0.05
  ) {
    nextRunning = false;
  }

  // Cập nhật quỹ đạo bám theo chấm "Vị trí tàu hiện tại"; chỉ xóa khi tàu chạy hết 80 cm hoặc người dùng đặt lại
  let nextTrail: TrajectoryPoint[];
  if (completed80CmJourney || wrappedLoop) {
    nextTrail = [];
  } else {
    const prevTrail = Array.isArray(prev.trailPoints) ? prev.trailPoints : [];
    const startPt: TrajectoryPoint = {
      x: Number(prev.trainPositionCm.toFixed(2)),
      y: Number(prev.currentSpeedKmh.toFixed(1)),
    };
    const currPt: TrajectoryPoint = {
      x: Number(nextPosCm.toFixed(2)),
      y: Number((finalSpeedKmh <= 0.05 ? 0 : finalSpeedKmh).toFixed(1)),
    };

    if (prevTrail.length === 0) {
      nextTrail =
        currPt.x > startPt.x + 0.01 || Math.abs(currPt.y - startPt.y) > 0.2
          ? [startPt, currPt]
          : [startPt];
    } else {
      const last = prevTrail[prevTrail.length - 1];
      const haltedAtStop =
        !nextRunning &&
        (Math.abs(currPt.x - last.x) > 0.01 || Math.abs(currPt.y - last.y) > 0.05);
      if (
        Math.abs(currPt.x - last.x) >= 0.35 ||
        Math.abs(currPt.y - last.y) >= 2.5 ||
        haltedAtStop
      ) {
        nextTrail = [...prevTrail, currPt];
      } else {
        nextTrail = prevTrail;
      }
    }
  }

  const nextDangerActive =
    !wrappedLoop && !completed80CmJourney && (collisionOccurred || evaluation.aspect === 'danger');
  const nextRiskActive =
    !wrappedLoop && !completed80CmJourney && !collisionOccurred && evaluation.aspect === 'risk';

  return {
    ...prev,
    running: nextRunning,
    currentSpeedKmh: finalSpeedKmh <= 0.05 ? 0 : finalSpeedKmh,
    trainTrack: nextTrack,
    trainPositionCm: nextPosCm,
    brakeMode: effectiveBrakeMode,
    decelerationMs2: decel,
    elapsedSec: prev.elapsedSec + dtSec,
    collisionOccurred,
    riskActive: nextRiskActive,
    dangerActive: nextDangerActive,
    trailPoints: nextTrail,
  };
}

export interface AutoAtpConfig {
  autoAtp?: boolean;
  autoAtpBrakeMode?: AutoAtpBrakeMode;
}

export function createIdleInitialState(
  prevAudio = false,
  atpConfig?: AutoAtpConfig
): SimulationState {
  return {
    running: false,
    loopMode: true,
    autoAtp: atpConfig?.autoAtp ?? true,
    autoAtpBrakeMode: atpConfig?.autoAtpBrakeMode ?? 'service',
    audioEnabled: prevAudio,
    targetSpeedKmh: 300,
    currentSpeedKmh: 0,
    trainTrack: 1,
    trainPositionCm: 0,
    brakeMode: 'none',
    decelerationMs2: 0,
    obstacles: [],
    crossoverClosed: false,
    elapsedSec: 0,
    collisionOccurred: false,
    riskActive: false,
    dangerActive: false,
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
            positionCm: 42,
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
            positionCm: 48,
            type: 'rock',
          },
        ],
      };
  }
}

export interface CorridorCurvePoint {
  cm: number;
  serviceSpeedKmh: number;
  emergencySpeedKmh: number;
}

/**
 * Tính đường cong giám sát hãm theo tọa độ thực 0..80 cm gắn liền với vật cản gần nhất trên tuyến chạy.
 */
export function getCorridorBrakingProfile(
  hasBlockingAhead: boolean,
  nearestBlockingCm: number
): CorridorCurvePoint[] {
  const sampleCms: number[] = [];
  for (let cm = 0; cm <= MODEL_LENGTH_CM; cm += 0.5) {
    sampleCms.push(cm);
  }

  if (hasBlockingAhead) {
    const clampedObs = Math.max(0, Math.min(MODEL_LENGTH_CM, nearestBlockingCm));
    sampleCms.push(Math.max(0, clampedObs - 0.01));
    sampleCms.push(clampedObs);
    sampleCms.push(Math.min(MODEL_LENGTH_CM, clampedObs + 0.01));
  }
  sampleCms.sort((a, b) => a - b);

  return sampleCms.map((cm) => {
    if (!hasBlockingAhead) {
      return {
        cm,
        serviceSpeedKmh: 0,
        emergencySpeedKmh: 0,
      };
    }

    if (cm >= nearestBlockingCm) {
      return {
        cm,
        serviceSpeedKmh: 0,
        emergencySpeedKmh: 0,
      };
    }
    const distM = cmToMeters(nearestBlockingCm - cm);
    const limits = getSpeedLimitsForDistanceM(distM);
    return {
      cm,
      serviceSpeedKmh: limits.serviceSpeedKmh,
      emergencySpeedKmh: limits.emergencySpeedKmh,
    };
  });
}
