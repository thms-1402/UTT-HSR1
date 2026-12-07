export type SignalAspect = 'safe' | 'risk' | 'danger';

export type TrackId = 1 | 2;

export type ObstacleTrack = TrackId | 'both';

export type ObstacleType = 'tree' | 'bus' | 'rock';

export type BrakeMode = 'none' | 'service' | 'emergency';

export type AutoAtpBrakeMode = 'service' | 'emergency';

export type TrackMode = 'straight' | 'curve';

export type DecelSource =
  | 'none'
  | 'en13803_curve'
  | 'service'
  | 'emergency'
  | 'target_trim';

export type ScenarioId =
  | 'brief_danger'
  | 'nominal_300'
  | 'dual_track_block';

export interface ObstacleItem {
  id: string;
  track: ObstacleTrack;
  positionM: number;
  type: ObstacleType;
}

export interface TrajectoryPoint {
  x: number; // Vị trí đầu tàu (m)
  y: number; // Tốc độ tàu (km/h)
}

export interface AlignmentGeometrySnapshot {
  segmentName: string;
  zoneLabel: string;
  isCurve: boolean;
  isTransition: boolean;
  radiusM: number | null;
  appliedCantMm: number;
  cantDeficiencyMm: number;
  cantDeficiencyLimitMm: number;
  lateralAccelMs2: number;
  cantRateMmPerS: number;
  cantDefRateMmPerS: number;
  cantGradientMmPerM: number;
  elevationM: number;
  gradePermille: number;
  verticalRadiusM: number | null;
  en13803SegmentCeilingKmh: number;
  en13803LookaheadCeilingKmh: number;
  slopeGravityMs2: number;
}

export interface SimulationState {
  running: boolean;
  trackMode: TrackMode;
  loopMode: boolean;
  autoAtp: boolean;
  autoAtpBrakeMode: AutoAtpBrakeMode;
  audioEnabled: boolean;
  targetSpeedKmh: number;
  currentSpeedKmh: number;
  trainTrack: TrackId;
  trainPositionM: number; // Vị trí đầu tàu trên tuyến vòng lặp 0..3000 m
  brakeMode: BrakeMode;
  decelSource: DecelSource;
  decelerationMs2: number;
  obstacles: ObstacleItem[];
  crossoverClosed: boolean;
  elapsedSec: number;
  collisionOccurred: boolean;
  riskActive: boolean;
  dangerActive: boolean;
  autoServiceDelayProgress: number | null;
  trailPoints: TrajectoryPoint[];
}

export interface BrakingMetrics {
  speedMs: number;
  serviceBrakeDistM: number;
  serviceActiveDangerM: number;
  emergencyBrakeDistM: number;
  warningHorizonM: number;
  dangerThresholdM: number;
  effectiveServiceDecelMs2: number;
  effectiveEmergencyDecelMs2: number;
}

export interface SignallingEvaluation {
  aspect: SignalAspect;
  atpCeilingKmh: number;
  nearestObstacle: ObstacleItem | null;
  distanceToObstacleM: number | null;
  timeToImpactSec: number | null;
  onActiveRoute: boolean;
  hasAnyBlockingObstacle: boolean;
  sensorZone: string;
  triggeredSensors: string[];
  braking: BrakingMetrics;
  en13803: AlignmentGeometrySnapshot;
  activeBlockIndex: number;
  obstacleBlockIndices: number[];
  activeRouteObstacleBlockIndices: number[];
  blockSignals: SignalAspect[]; // 5 cột đèn tín hiệu S1..S5 tại Đ3, Đ7, Đ11, Đ15, Đ19
  brakeRecommended: boolean;
}

export interface EventLogEntry {
  id: string;
  timestamp: string;
  aspect: SignalAspect;
  code: string;
  message: string;
  speedKmh: number;
  distanceM: number | null;
}
