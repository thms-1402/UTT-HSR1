export type SignalAspect = 'safe' | 'risk' | 'danger';

export type TrackId = 1 | 2;

export type ObstacleTrack = TrackId | 'both';

export type ObstacleType = 'tree' | 'bus' | 'rock';

export type BrakeMode = 'none' | 'service' | 'emergency';

export type AutoAtpBrakeMode = 'service' | 'emergency';

export type ScenarioId =
  | 'brief_danger'
  | 'nominal_300'
  | 'dual_track_block';

export interface ObstacleItem {
  id: string;
  track: ObstacleTrack;
  positionCm: number;
  type: ObstacleType;
}

export interface TrajectoryPoint {
  x: number; // Vị trí đầu tàu (cm)
  y: number; // Tốc độ tàu (km/h)
}

export interface SimulationState {
  running: boolean;
  loopMode: boolean;
  autoAtp: boolean;
  autoAtpBrakeMode: AutoAtpBrakeMode;
  audioEnabled: boolean;
  targetSpeedKmh: number;
  currentSpeedKmh: number;
  trainTrack: TrackId;
  trainPositionCm: number; // Vị trí đầu tàu trên đoạn ray 0..80 cm
  brakeMode: BrakeMode;
  decelerationMs2: number;
  obstacles: ObstacleItem[];
  crossoverClosed: boolean;
  elapsedSec: number;
  collisionOccurred: boolean;
  riskActive: boolean;
  dangerActive: boolean;
  trailPoints: TrajectoryPoint[];
}

export interface BrakingMetrics {
  speedMs: number;
  serviceBrakeDistM: number;
  emergencyBrakeDistM: number;
  serviceBrakeDistCm: number;
  emergencyBrakeDistCm: number;
  warningHorizonM: number;
  warningHorizonCm: number;
  dangerThresholdM: number;
  dangerThresholdCm: number;
}

export interface SignallingEvaluation {
  aspect: SignalAspect;
  atpCeilingKmh: number;
  nearestObstacle: ObstacleItem | null;
  distanceToObstacleM: number | null;
  distanceToObstacleCm: number | null;
  timeToImpactSec: number | null;
  onActiveRoute: boolean;
  hasAnyBlockingObstacle: boolean;
  sensorZone: string;
  triggeredSensors: string[];
  braking: BrakingMetrics;
  activeBlockIndex: number;
  obstacleBlockIndices: number[];
  activeRouteObstacleBlockIndices: number[];
  blockSignals: SignalAspect[]; // 5 cột đèn tín hiệu S1..S5 tại Đ4, Đ7, Đ10, Đ13, Đ16
  brakeRecommended: boolean;
}

export interface EventLogEntry {
  id: string;
  timestamp: string;
  aspect: SignalAspect;
  code: string;
  message: string;
  speedKmh: number;
  distanceCm: number | null;
}
