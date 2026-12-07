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

export const MODEL_LENGTH_M = 800;
export const KINEMATIC_METERS_PER_TRACK_M = 25;
export const TRAIN_LENGTH_M = 26;
export const CROSSOVER_START_M = 350;
export const CROSSOVER_END_M = 430;
export const MAX_SPEED_KMH = 350;

// Tham số động lực học tàu cao tốc
export const SERVICE_DECEL_MS2 = 1.1;
export const EMERGENCY_DECEL_MS2 = 1.48;
export const TRACTION_ACCEL_MS2 = 1.6;
export const DRIVER_REACTION_SEC = 1.2;
export const ATP_REACTION_SEC = 0.55;

export const SENSOR_NODES = [
  { id: 'CB1', label: 'Cảm biến 1', positionM: 175, rangeM: 120 },
  { id: 'CB2', label: 'Cảm biến 2', positionM: 325, rangeM: 120 },
  { id: 'CB3', label: 'Cảm biến 3', positionM: 475, rangeM: 120 },
  { id: 'CB4', label: 'Cảm biến 4', positionM: 625, rangeM: 120 },
  { id: 'CB5', label: 'Cảm biến 5', positionM: 775, rangeM: 120 },
] as const;

// 5 cột đèn tín hiệu dọc tuyến: S1 (Đ4), S2 (Đ7), S3 (Đ10), S4 (Đ13), S5 (Đ16)
export const SIGNAL_MASTS = [
  { id: 'S1', blockIndex: 3, positionM: 175 },
  { id: 'S2', blockIndex: 6, positionM: 325 },
  { id: 'S3', blockIndex: 9, positionM: 475 },
  { id: 'S4', blockIndex: 12, positionM: 625 },
  { id: 'S5', blockIndex: 15, positionM: 775 },
] as const;

export function trackToKinematicMeters(trackM: number): number {
  return trackM * KINEMATIC_METERS_PER_TRACK_M;
}

export function kinematicToTrackMeters(kinematicM: number): number {
  return kinematicM / KINEMATIC_METERS_PER_TRACK_M;
}

export function getBlockIndexForM(m: number): number {
  return Math.min(15, Math.max(0, Math.floor(m / 50)));
}

/**
 * Tính quãng đường hãm thường, hãm khẩn cấp và vùng cảnh báo thống nhất trên tuyến 800 m.
 */
export function computeBrakingMetrics(speedKmh: number): BrakingMetrics {
  const speedMs = Math.max(0, speedKmh) / 3.6;

  const rawServiceBrakeDistM =
    speedMs > 0.1
      ? speedMs * DRIVER_REACTION_SEC + (speedMs * speedMs) / (2 * SERVICE_DECEL_MS2)
      : 0;
  const rawEmergencyBrakeDistM =
    speedMs > 0.1
      ? speedMs * ATP_REACTION_SEC + (speedMs * speedMs) / (2 * EMERGENCY_DECEL_MS2)
      : 0;

  // Ngưỡng Đèn Vàng/Cam đặt tại Đường hãm thường (hãm thường 1,10 m/s² kịp dừng cách vật cản ~7,6 m)
  const minSafeServiceStopDistM =
    (speedMs * speedMs) / (2 * SERVICE_DECEL_MS2) + 190;
  const rawWarningHorizonM =
    speedMs > 0.5
      ? Math.max(260, rawServiceBrakeDistM, minSafeServiceStopDistM)
      : 260;

  // Ngưỡng Đèn Đỏ đặt tại Đường hãm khẩn cấp (hãm khẩn cấp 1,48 m/s² kịp dừng cách vật cản ~7,0 m)
  const minSafeEmergencyStopDistM =
    (speedMs * speedMs) / (2 * EMERGENCY_DECEL_MS2) + 175;
  const rawDangerThresholdM =
    speedMs > 0.5
      ? Math.max(150, rawEmergencyBrakeDistM, minSafeEmergencyStopDistM)
      : 150;

  return {
    speedMs,
    serviceBrakeDistM: kinematicToTrackMeters(rawServiceBrakeDistM),
    emergencyBrakeDistM: kinematicToTrackMeters(rawEmergencyBrakeDistM),
    warningHorizonM: kinematicToTrackMeters(rawWarningHorizonM),
    dangerThresholdM: kinematicToTrackMeters(rawDangerThresholdM),
  };
}

export function getSensorForPosition(positionM: number): string {
  let closestLabel = 'Cảm biến đầu tàu';
  let minDist = Infinity;
  for (const sensor of SENSOR_NODES) {
    const d = Math.abs(sensor.positionM - positionM);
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
 * Xác định tuyến ray dự kiến mà tàu sẽ đi qua tại tọa độ targetM.
 */
export function getProjectedTrackAt(
  trainTrack: TrackId,
  trainPositionM: number,
  crossoverClosed: boolean,
  targetM: number
): TrackId {
  if (!crossoverClosed) return trainTrack;
  if (trainPositionM >= CROSSOVER_END_M) return trainTrack;
  if (targetM < CROSSOVER_START_M) return trainTrack;
  return getOtherTrack(trainTrack);
}

/**
 * Thông số chuyển ray mượt tại khu vực ghi chuyển ray (350 - 430 m).
 */
export function getCrossoverGeometry(
  trainTrack: TrackId,
  trainPositionM: number,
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

  if (trainPositionM >= CROSSOVER_END_M) {
    return {
      progress: 1,
      fromTrack: getOtherTrack(trainTrack),
      toTrack: trainTrack,
      inSwitch: false,
    };
  }

  const toTrack = getOtherTrack(trainTrack);
  if (trainPositionM <= CROSSOVER_START_M) {
    return {
      progress: 0,
      fromTrack: trainTrack,
      toTrack,
      inSwitch: false,
    };
  }

  const progress =
    (trainPositionM - CROSSOVER_START_M) /
    (CROSSOVER_END_M - CROSSOVER_START_M);
  return {
    progress,
    fromTrack: trainTrack,
    toTrack,
    inSwitch: true,
  };
}

export function isObstacleOnProjectedRoute(
  state: Pick<SimulationState, 'trainTrack' | 'trainPositionM' | 'crossoverClosed'>,
  obs: ObstacleItem
): boolean {
  if (obs.track === 'both') return true;
  const obsM = obs.positionM;

  if (
    state.crossoverClosed &&
    state.trainPositionM < CROSSOVER_END_M &&
    obsM >= CROSSOVER_START_M - 10 &&
    obsM <= CROSSOVER_END_M + 10
  ) {
    return true;
  }

  const expectedTrack = getProjectedTrackAt(
    state.trainTrack,
    state.trainPositionM,
    state.crossoverClosed,
    obsM
  );
  return obs.track === expectedTrack;
}

export function getSpeedLimitsForDistanceM(trackDistM: number): {
  serviceSpeedKmh: number;
  emergencySpeedKmh: number;
} {
  const safeKinematicDist = Math.max(0, trackToKinematicMeters(trackDistM));
  const vs =
    -SERVICE_DECEL_MS2 * DRIVER_REACTION_SEC +
    Math.sqrt(
      Math.pow(SERVICE_DECEL_MS2 * DRIVER_REACTION_SEC, 2) +
        2 * SERVICE_DECEL_MS2 * safeKinematicDist
    );
  const ve =
    -EMERGENCY_DECEL_MS2 * ATP_REACTION_SEC +
    Math.sqrt(
      Math.pow(EMERGENCY_DECEL_MS2 * ATP_REACTION_SEC, 2) +
        2 * EMERGENCY_DECEL_MS2 * safeKinematicDist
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

  // Vật cản gần nhất nằm trên tuyến chạy phía trước đầu tàu
  const blockingAhead = activeRouteObstacles
    .filter((obs) => obs.positionM >= state.trainPositionM - 20)
    .sort((a, b) => a.positionM - b.positionM);

  const nearestObstacle = blockingAhead[0] ?? null;
  const onActiveRoute = nearestObstacle !== null;

  let distanceToObstacleM: number | null = null;
  let timeToImpactSec: number | null = null;

  if (nearestObstacle) {
    distanceToObstacleM = Math.max(0, nearestObstacle.positionM - state.trainPositionM);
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
  const blockSignals: SignalAspect[] = SIGNAL_MASTS.map((mast) => {
    const hasNeighborObstacle = activeRouteObstacles.some((obs) => {
      const obsBlockIdx = getBlockIndexForM(obs.positionM);
      return Math.abs(obsBlockIdx - mast.blockIndex) <= 1;
    });
    return hasNeighborObstacle ? 'danger' : 'safe';
  });

  // 2) Cột đèn liền trước cột đèn Đỏ mặc định phải chuyển VÀNG (nếu chưa Đỏ)
  for (let i = 0; i < blockSignals.length - 1; i++) {
    if (blockSignals[i + 1] === 'danger' && blockSignals[i] !== 'danger') {
      blockSignals[i] = 'risk';
    }
  }

  const triggeredSensors = Array.from(
    new Set(
      obstacles.map((obs) => getSensorForPosition(obs.positionM))
    )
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
  const deltaKinematicMeters = speedMs * dtSec * simTimeScale;
  const deltaTrackM = kinematicToTrackMeters(deltaKinematicMeters);
  let nextPosM = prev.trainPositionM + deltaTrackM;
  let nextTrack: TrackId = prev.trainTrack;
  let collisionOccurred = prev.collisionOccurred;
  let nextRunning: boolean = prev.running;

  // Kiểm tra va chạm với tất cả vật cản trên tuyến tàu đang chạy
  const obstacles = Array.isArray(prev.obstacles) ? prev.obstacles : [];
  const hitCandidates = obstacles
    .filter(
      (obs) =>
        isObstacleOnProjectedRoute(prev, obs) &&
        prev.trainPositionM <= obs.positionM &&
        nextPosM >= obs.positionM - 5
    )
    .sort((a, b) => a.positionM - b.positionM);

  if (hitCandidates.length > 0) {
    nextPosM = Math.max(prev.trainPositionM, hitCandidates[0].positionM - 5);
    collisionOccurred = true;
    nextRunning = false;
  }

  // Khi đầu tàu đi qua hết ghi chuyển ray (430 m), tàu chính thức sang ray mới
  if (
    prev.crossoverClosed &&
    !collisionOccurred &&
    prev.trainPositionM < CROSSOVER_END_M &&
    nextPosM >= CROSSOVER_END_M
  ) {
    nextTrack = getOtherTrack(prev.trainTrack);
  }

  // Lặp lại chu trình trên đoạn ray 800 m (về lại Đ1) hoặc kết thúc lượt chạy
  let wrappedLoop = false;
  let completed800MJourney = false;
  if (nextPosM >= MODEL_LENGTH_M) {
    if (prev.loopMode) {
      nextPosM = 0;
      collisionOccurred = false;
      effectiveBrakeMode = 'none';
      decel = 0;
      wrappedLoop = true;
      completed800MJourney = true;
    } else {
      nextPosM = MODEL_LENGTH_M;
      nextRunning = false;
      completed800MJourney = true;
    }
  }

  // Khi quay vòng chạy tuần hoàn, bắt đầu lại từ 0 km/h để tăng tốc dần như lúc xuất phát
  const finalSpeedKmh = collisionOccurred || wrappedLoop ? 0 : nextSpeedKmh;

  // Nếu hãm tàu dừng hẳn về 0 km/h thì dừng tàu nhưng vẫn giữ nguyên quỹ đạo xanh
  if (
    !completed800MJourney &&
    effectiveBrakeMode !== 'none' &&
    prev.currentSpeedKmh > 0.1 &&
    finalSpeedKmh <= 0.05
  ) {
    nextRunning = false;
  }

  // Cập nhật quỹ đạo bám theo chấm "Vị trí tàu hiện tại"; chỉ xóa khi tàu chạy hết 800 m hoặc người dùng đặt lại
  let nextTrail: TrajectoryPoint[];
  if (completed800MJourney || wrappedLoop) {
    nextTrail = [];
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
        currPt.x > startPt.x + 0.1 || Math.abs(currPt.y - startPt.y) > 0.2
          ? [startPt, currPt]
          : [startPt];
    } else {
      const last = prevTrail[prevTrail.length - 1];
      const haltedAtStop =
        !nextRunning &&
        (Math.abs(currPt.x - last.x) > 0.1 || Math.abs(currPt.y - last.y) > 0.05);
      if (
        Math.abs(currPt.x - last.x) >= 3.5 ||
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
    !wrappedLoop && !completed800MJourney && (collisionOccurred || evaluation.aspect === 'danger');
  const nextRiskActive =
    !wrappedLoop && !completed800MJourney && !collisionOccurred && evaluation.aspect === 'risk';

  return {
    ...prev,
    running: nextRunning,
    currentSpeedKmh: finalSpeedKmh <= 0.05 ? 0 : finalSpeedKmh,
    trainTrack: nextTrack,
    trainPositionM: nextPosM,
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
    trainPositionM: 0,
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
            positionM: 420,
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
            positionM: 480,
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
}

/**
 * Tính đường cong giám sát hãm theo tọa độ 0..800 m gắn liền với vật cản gần nhất trên tuyến chạy.
 */
export function getCorridorBrakingProfile(
  hasBlockingAhead: boolean,
  nearestBlockingM: number
): CorridorCurvePoint[] {
  const sampleMs: number[] = [];
  for (let m = 0; m <= MODEL_LENGTH_M; m += 2.5) {
    sampleMs.push(m);
  }

  if (hasBlockingAhead) {
    const clampedObs = Math.max(0, Math.min(MODEL_LENGTH_M, nearestBlockingM));
    sampleMs.push(Math.max(0, Number((clampedObs - 0.1).toFixed(2))));
    sampleMs.push(clampedObs);
    sampleMs.push(Math.min(MODEL_LENGTH_M, Number((clampedObs + 0.1).toFixed(2))));
  }
  sampleMs.sort((a, b) => a - b);

  return sampleMs.map((m) => {
    if (!hasBlockingAhead) {
      return {
        m,
        serviceSpeedKmh: 0,
        emergencySpeedKmh: 0,
      };
    }

    if (m >= nearestBlockingM) {
      return {
        m,
        serviceSpeedKmh: 0,
        emergencySpeedKmh: 0,
      };
    }
    const limits = getSpeedLimitsForDistanceM(nearestBlockingM - m);
    return {
      m,
      serviceSpeedKmh: limits.serviceSpeedKmh,
      emergencySpeedKmh: limits.emergencySpeedKmh,
    };
  });
}
