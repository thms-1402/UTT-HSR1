import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AimOutlined,
  BranchesOutlined,
  ClearOutlined,
  InfoCircleOutlined,
  SettingOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  Flex,
  Modal,
  Row,
  Segmented,
  Slider,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import { ObstacleRadialMenu, type RadialMenuAnchor } from './ObstacleRadialMenu';
import {
  ALIGNMENT_BOUNDS,
  BLOCK_COUNT,
  BLOCK_LENGTH_M,
  CROSSOVER_END_M,
  CROSSOVER_START_M,
  CURVE_SUMMARIES,
  getAlignmentLutPoints,
  getBlockIndexForM,
  getCrossoverGeometry,
  getProjectedTrackAt,
  getTrackSampleAt,
  isObstacleOnProjectedRoute,
  MODEL_LENGTH_M,
  SENSOR_NODES,
  SIGNAL_MASTS,
} from '../engine/physics';
import type { TranslationPack } from '../i18n/translations';
import type {
  ObstacleItem,
  ObstacleTrack,
  ObstacleType,
  SignalAspect,
  SignallingEvaluation,
  SimulationState,
  TrackId,
  TrackMode,
} from '../types/signalling';

interface TrackSchematicPanelProps {
  t: TranslationPack;
  isDark: boolean;
  sim: SimulationState;
  evaluation: SignallingEvaluation;
  selectedObstacleId: string | null;
  onSelectObstacle: (id: string) => void;
  onTrackModeChange: (mode: TrackMode) => void;
  onTrainTrackChange: (track: TrackId) => void;
  onSpeedChange: (speedKmh: number) => void;
  onTrainPosChange: (m: number) => void;
  onAddObstacle: (track: ObstacleTrack, positionM: number) => void;
  onMoveObstacle: (id: string, track: ObstacleTrack, positionM: number) => void;
  onUpdateObstacle: (id: string, patch: Partial<Omit<ObstacleItem, 'id'>>) => void;
  onRemoveObstacle: (id: string) => void;
  onClearAllObstacles: () => void;
  onToggleCrossover: (closed: boolean) => void;
}

const FONT = "'Be Vietnam Pro', sans-serif";
const STRAIGHT_SVG_W = 1600;
const STRAIGHT_SVG_H = 290;
const LOOP_SVG_W = 860;
const LOOP_SVG_H = 460;
const PROF_SVG_W = 728;
const PROF_SVG_H = 460;

const SLIDER_TOOLTIP_DISABLED = {
  open: false,
  formatter: null,
};
const SPEED_MARKS = { 0: '0', 150: '150', 300: '300', 350: '350' };
const TRAIN_POS_MARKS = {
  0: '0',
  390: 'Ghi',
  1700: '1700 m',
  3000: '3000 m',
};
const STRAIGHT_POS_MARKS = {
  0: '0',
  390: 'Ghi',
  1500: '1500 m',
  3000: '3000 m',
};

// Hằng số cho chế độ Đường thẳng (bản đồ cũ theo thang 3000 m)
const ST_LEFT_X = 64;
const ST_RIGHT_X = 1544;
const ST_SPAN_PX = ST_RIGHT_X - ST_LEFT_X;
const ST_TRACK_1_Y = 116;
const ST_TRACK_2_Y = 168;

// Hằng số cho sơ đồ vòng lặp 3000 m EN 13803 (cột trái)
const PLAN_CENTER_X = LOOP_SVG_W / 2;
const PLAN_TOP = 64;
const PLAN_BOTTOM = 392;
const PLAN_MAX_W = 710;
const PLAN_MAX_H = PLAN_BOTTOM - PLAN_TOP;
const PLAN_SCALE = Math.min(
  PLAN_MAX_W / Math.max(1, ALIGNMENT_BOUNDS.widthM),
  PLAN_MAX_H / Math.max(1, ALIGNMENT_BOUNDS.heightM)
);
const PLAN_MID_X_M = (ALIGNMENT_BOUNDS.minX + ALIGNMENT_BOUNDS.maxX) / 2;
const PLAN_MID_Y_M = (ALIGNMENT_BOUNDS.minY + ALIGNMENT_BOUNDS.maxY) / 2;
const PLAN_CENTER_Y = (PLAN_TOP + PLAN_BOTTOM) / 2;
const RAIL_HALF_GAP_PX = 14;

// Hằng số cho biểu đồ trắc dọc địa hình & vị trí tàu (cột phải)
const PROF_LEFT_X = 64;
const PROF_RIGHT_X = 696;
const PROF_SPAN_PX = PROF_RIGHT_X - PROF_LEFT_X;
const PROF_TOP_Y = 92;
const PROF_BASE_Y = 380;
const PROF_ELEV_MAX_M = Math.max(25, Math.ceil(ALIGNMENT_BOUNDS.maxElevationM + 2));

function straightMToX(m: number): number {
  const clamped = Math.max(0, Math.min(MODEL_LENGTH_M, m));
  return ST_LEFT_X + (clamped / MODEL_LENGTH_M) * ST_SPAN_PX;
}

function straightTrackY(track: TrackId): number {
  return track === 1 ? ST_TRACK_1_Y : ST_TRACK_2_Y;
}

function curveTrackOffsetPx(track: TrackId): number {
  return track === 1 ? -RAIL_HALF_GAP_PX : RAIL_HALF_GAP_PX;
}

function planToSvg(
  xM: number,
  yM: number,
  normalOffsetPx = 0,
  nx = 0,
  ny = 0
): { x: number; y: number } {
  const cx = PLAN_CENTER_X + (xM - PLAN_MID_X_M) * PLAN_SCALE;
  const cy = PLAN_CENTER_Y - (yM - PLAN_MID_Y_M) * PLAN_SCALE;
  return {
    x: cx + nx * normalOffsetPx,
    y: cy + -ny * normalOffsetPx,
  };
}

function loopPointAt(m: number, normalOffsetPx = 0) {
  const sample = getTrackSampleAt(m);
  const pt = planToSvg(sample.x, sample.y, normalOffsetPx, sample.nx, sample.ny);
  return {
    x: pt.x,
    y: pt.y,
    sample,
    headingSvgDeg: (-sample.headingRad * 180) / Math.PI,
  };
}

function buildLoopPolylinePoints(
  startM: number,
  endM: number,
  offsetPx: number,
  stepM = 12
): string {
  const span = Math.max(0.5, endM - startM);
  const steps = Math.max(2, Math.ceil(span / stepM));
  const coords: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const m = startM + (i / steps) * span;
    const p = loopPointAt(m, offsetPx);
    coords.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
  }
  return coords.join(' ');
}

function buildCurvedBandPolygon(
  startM: number,
  durationM: number,
  halfWidthPx: number,
  offsetFn: (mFromStart: number) => number,
  stepM = 14
): string {
  const steps = Math.max(2, Math.ceil(durationM / stepM));
  const outerPts: string[] = [];
  const innerPts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const d = (i / steps) * durationM;
    const m = startM + d;
    const centerOff = offsetFn(d);
    const pOut = loopPointAt(m, centerOff + halfWidthPx);
    const pIn = loopPointAt(m, centerOff - halfWidthPx);
    outerPts.push(`${pOut.x.toFixed(1)},${pOut.y.toFixed(1)}`);
    innerPts.unshift(`${pIn.x.toFixed(1)},${pIn.y.toFixed(1)}`);
  }
  return [...outerPts, ...innerPts].join(' ');
}

function profMToX(m: number): number {
  const clamped = Math.max(0, Math.min(MODEL_LENGTH_M, m));
  return PROF_LEFT_X + (clamped / MODEL_LENGTH_M) * PROF_SPAN_PX;
}

function elevToY(elevM: number): number {
  const ratio = Math.max(0, Math.min(1, elevM / PROF_ELEV_MAX_M));
  return PROF_BASE_Y - ratio * (PROF_BASE_Y - PROF_TOP_Y);
}

const HIT_SEARCH_SAMPLES = getAlignmentLutPoints(6);

function clientToStraightCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  preserveBoth = false,
  clampMarginM = 10
): { m: number; track: ObstacleTrack; trainTrack: TrackId; svgX: number; svgY: number } {
  const rect = svg.getBoundingClientRect();
  const svgX = ((clientX - rect.left) / rect.width) * STRAIGHT_SVG_W;
  const svgY = ((clientY - rect.top) / rect.height) * STRAIGHT_SVG_H;
  const rawM = ((svgX - ST_LEFT_X) / ST_SPAN_PX) * MODEL_LENGTH_M;
  const m = Math.round(Math.max(clampMarginM, Math.min(MODEL_LENGTH_M - clampMarginM, rawM)));
  const trainTrack: TrackId = svgY < (ST_TRACK_1_Y + ST_TRACK_2_Y) / 2 ? 1 : 2;
  if (preserveBoth) {
    return { m, track: 'both', trainTrack, svgX, svgY };
  }
  const track: ObstacleTrack =
    svgY >= ST_TRACK_1_Y + 14 && svgY <= ST_TRACK_2_Y - 14 ? 'both' : trainTrack;
  return { m, track, trainTrack, svgX, svgY };
}

function clientToLoopCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  preserveBoth = false
): {
  m: number;
  track: ObstacleTrack;
  trainTrack: TrackId;
  svgX: number;
  svgY: number;
  minDistPx: number;
} {
  const rect = svg.getBoundingClientRect();
  const svgX = ((clientX - rect.left) / rect.width) * LOOP_SVG_W;
  const svgY = ((clientY - rect.top) / rect.height) * LOOP_SVG_H;

  let bestS = 0;
  let bestDistSq = Infinity;
  for (const sample of HIT_SEARCH_SAMPLES) {
    const c = planToSvg(sample.x, sample.y, 0);
    const dx = svgX - c.x;
    const dy = svgY - c.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestS = sample.s;
    }
  }

  let refinedS = bestS;
  let refinedDistSq = bestDistSq;
  for (let delta = -6; delta <= 6; delta += 1) {
    const candM = ((bestS + delta) % MODEL_LENGTH_M + MODEL_LENGTH_M) % MODEL_LENGTH_M;
    const p = loopPointAt(candM, 0);
    const dx = svgX - p.x;
    const dy = svgY - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < refinedDistSq) {
      refinedDistSq = d2;
      refinedS = Math.round(candM);
    }
  }

  const bestPt = loopPointAt(refinedS, 0);
  const signedNormalPx =
    (svgX - bestPt.x) * bestPt.sample.nx + (svgY - bestPt.y) * -bestPt.sample.ny;

  const trainTrack: TrackId = signedNormalPx < 0 ? 1 : 2;
  if (preserveBoth) {
    return {
      m: refinedS,
      track: 'both',
      trainTrack,
      svgX,
      svgY,
      minDistPx: Math.sqrt(refinedDistSq),
    };
  }

  const track: ObstacleTrack = Math.abs(signedNormalPx) <= 4.5 ? 'both' : trainTrack;
  return {
    m: refinedS,
    track,
    trainTrack,
    svgX,
    svgY,
    minDistPx: Math.sqrt(refinedDistSq),
  };
}

function getTrainRenderPose(sim: SimulationState): {
  x: number;
  y: number;
  headingDeg: number;
} {
  const crossover = getCrossoverGeometry(
    sim.trainTrack,
    sim.trainPositionM,
    sim.crossoverClosed
  );

  if (sim.trackMode === 'straight') {
    const noseX = straightMToX(sim.trainPositionM);
    const yFrom = straightTrackY(crossover.fromTrack);
    const yTo = straightTrackY(crossover.toTrack);
    const y = yFrom + crossover.progress * (yTo - yFrom);
    const switchDx = straightMToX(CROSSOVER_END_M) - straightMToX(CROSSOVER_START_M);
    const angleDeg = crossover.inSwitch
      ? (Math.atan2(yTo - yFrom, switchDx) * 180) / Math.PI
      : 0;
    return { x: noseX, y, headingDeg: angleDeg };
  }

  const offFrom = curveTrackOffsetPx(crossover.fromTrack);
  const offTo = curveTrackOffsetPx(crossover.toTrack);
  const currentOff = offFrom + crossover.progress * (offTo - offFrom);
  const pt = loopPointAt(sim.trainPositionM, currentOff);
  const switchPxDx = (CROSSOVER_END_M - CROSSOVER_START_M) * PLAN_SCALE;
  const switchAdjust = crossover.inSwitch
    ? (Math.atan2(offTo - offFrom, switchPxDx) * 180) / Math.PI
    : 0;
  return {
    x: pt.x,
    y: pt.y,
    headingDeg: pt.headingSvgDeg + switchAdjust,
  };
}

function isPointOnTrain(
  svgX: number,
  svgY: number,
  pose: { x: number; y: number; headingDeg: number }
): boolean {
  const rad = (-pose.headingDeg * Math.PI) / 180;
  const dx = svgX - pose.x;
  const dy = svgY - pose.y;
  // Chiếu về hệ tọa độ cục bộ của đoàn tàu (mũi tàu tại localX = 0, thân kéo về -46 px)
  const localX = dx * Math.cos(rad) - dy * Math.sin(rad);
  const localY = dx * Math.sin(rad) + dy * Math.cos(rad);
  return localX >= -50 && localX <= 12 && Math.abs(localY) <= 16;
}

function findHitObstacle(
  obstacles: ObstacleItem[],
  svgX: number,
  svgY: number,
  trackMode: TrackMode
): ObstacleItem | null {
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const obs = obstacles[i];
    let ox: number;
    let oy: number;
    if (trackMode === 'straight') {
      ox = straightMToX(obs.positionM);
      oy =
        obs.track === 'both'
          ? (ST_TRACK_1_Y + ST_TRACK_2_Y) / 2
          : straightTrackY(obs.track as TrackId);
    } else {
      const p = loopPointAt(
        obs.positionM,
        obs.track === 'both' ? 0 : curveTrackOffsetPx(obs.track as TrackId)
      );
      ox = p.x;
      oy = p.y;
    }
    const dist = Math.hypot(svgX - ox, svgY - oy);
    if (dist <= (obs.track === 'both' ? 24 : 20)) {
      return obs;
    }
  }
  return null;
}

type DragTargetState =
  | {
      kind: 'train';
      startX: number;
      startY: number;
      hasDragged: boolean;
    }
  | {
      kind: 'obstacle';
      id: string;
      preserveBoth: boolean;
      startX: number;
      startY: number;
      hasDragged: boolean;
    };

export const TrackSchematicPanel: React.FC<TrackSchematicPanelProps> = ({
  t,
  isDark,
  sim,
  evaluation,
  selectedObstacleId,
  onSelectObstacle,
  onTrackModeChange,
  onTrainTrackChange,
  onSpeedChange,
  onTrainPosChange,
  onAddObstacle,
  onMoveObstacle,
  onUpdateObstacle,
  onRemoveObstacle,
  onClearAllObstacles,
  onToggleCrossover,
}) => {
  const { token } = theme.useToken();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragState, setDragState] = useState<DragTargetState | null>(null);
  const [obstaclesModalOpen, setObstaclesModalOpen] = useState(false);
  const [trainConfigModalOpen, setTrainConfigModalOpen] = useState(false);
  const [radialState, setRadialState] = useState<{
    seq: number;
    obstacleId: string;
    x: number;
    y: number;
  } | null>(null);
  const radialSeqRef = useRef(0);

  const activeRadialTarget = useMemo<RadialMenuAnchor | null>(() => {
    if (!radialState) return null;
    const obs = sim.obstacles.find((o) => o.id === radialState.obstacleId);
    if (!obs) return null;
    return {
      seq: radialState.seq,
      obstacle: obs,
      x: radialState.x,
      y: radialState.y,
    };
  }, [radialState, sim.obstacles]);

  useEffect(() => {
    if (!radialState) return;
    const dismiss = () => setRadialState(null);
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [radialState]);

  const aspectColorMap: Record<SignalAspect, string> = {
    safe: token.colorSuccess,
    risk: token.colorWarning,
    danger: token.colorError,
  };

  const palette = {
    canvasBg: isDark ? '#0f172a' : '#fafafa',
    gridLine: isDark ? '#1e293b' : '#e2e8f0',
    sleeper: isDark ? '#334155' : '#cbd5e1',
    railIdle: isDark ? '#475569' : '#94a3b8',
    railCleared: isDark ? '#cbd5e1' : '#334155',
    blockBoxBg: isDark ? '#1e293b' : '#ffffff',
    calloutBg: isDark ? '#111827' : '#ffffff',
    signalBody: '#1f2937',
    signalBorder: '#4b5563',
    trainBody: '#ffffff',
    trainStroke: isDark ? token.colorPrimary : '#1e293b',
    obstacleTagBg: isDark ? '#2a1215' : '#fff2f0',
    hillFill: isDark ? 'rgba(56, 189, 248, 0.12)' : 'rgba(22, 119, 255, 0.08)',
    hillStroke: isDark ? '#38bdf8' : '#2563eb',
    mountainOutline: isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(100, 116, 139, 0.2)',
  };

  // Dữ liệu hình học tĩnh của chế độ Đường cong (vòng lặp 3000 m + trắc dọc)
  const curveStaticGeometry = useMemo(() => {
    const sleepers = getAlignmentLutPoints(30).map((sample, idx) => {
      const outer = planToSvg(sample.x, sample.y, RAIL_HALF_GAP_PX + 5, sample.nx, sample.ny);
      const inner = planToSvg(sample.x, sample.y, -RAIL_HALF_GAP_PX - 5, sample.nx, sample.ny);
      return {
        key: idx,
        x1: inner.x,
        y1: inner.y,
        x2: outer.x,
        y2: outer.y,
        major: idx % 5 === 0,
      };
    });

    const blocks = Array.from({ length: BLOCK_COUNT }).map((_, idx) => {
      const startM = idx * BLOCK_LENGTH_M;
      const endM = (idx + 1) * BLOCK_LENGTH_M;
      const midM = (startM + endM) / 2;
      const boundaryInner = loopPointAt(startM, -RAIL_HALF_GAP_PX - 12);
      const boundaryOuter = loopPointAt(startM, RAIL_HALF_GAP_PX + 12);
      const labelPos = loopPointAt(midM, RAIL_HALF_GAP_PX + 30);
      return {
        idx,
        startM,
        endM,
        midM,
        r1Points: buildLoopPolylinePoints(startM, endM, curveTrackOffsetPx(1), 15),
        r2Points: buildLoopPolylinePoints(startM, endM, curveTrackOffsetPx(2), 15),
        bx1: boundaryInner.x,
        by1: boundaryInner.y,
        bx2: boundaryOuter.x,
        by2: boundaryOuter.y,
        lx: labelPos.x,
        ly: labelPos.y,
      };
    });

    const profPts = getAlignmentLutPoints(10);
    const elevationPath = [
      `M ${profMToX(0).toFixed(1)},${PROF_BASE_Y}`,
      ...profPts.map(
        (p) => `L ${profMToX(p.s).toFixed(1)},${elevToY(p.elevationM).toFixed(1)}`
      ),
      `L ${profMToX(MODEL_LENGTH_M).toFixed(1)},${elevToY(getTrackSampleAt(0).elevationM).toFixed(1)}`,
      `L ${profMToX(MODEL_LENGTH_M).toFixed(1)},${PROF_BASE_Y}`,
      'Z',
    ].join(' ');

    const elevationLine = [
      ...profPts.map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${profMToX(p.s).toFixed(1)},${elevToY(p.elevationM).toFixed(1)}`
      ),
      `L ${profMToX(MODEL_LENGTH_M).toFixed(1)},${elevToY(getTrackSampleAt(0).elevationM).toFixed(1)}`,
    ].join(' ');

    const curveMarkers = CURVE_SUMMARIES.map((c) => {
      const midM = (c.startM + c.endM) / 2;
      return {
        ...c,
        midM,
        arcPoints: buildLoopPolylinePoints(c.startM, c.endM, 0, 12),
      };
    });

    const swStart1 = loopPointAt(CROSSOVER_START_M, curveTrackOffsetPx(1));
    const swEnd1 = loopPointAt(CROSSOVER_END_M, curveTrackOffsetPx(1));
    const swStart2 = loopPointAt(CROSSOVER_START_M, curveTrackOffsetPx(2));
    const swEnd2 = loopPointAt(CROSSOVER_END_M, curveTrackOffsetPx(2));
    const swBadge = loopPointAt(
      (CROSSOVER_START_M + CROSSOVER_END_M) / 2,
      RAIL_HALF_GAP_PX + 24
    );

    return {
      sleepers,
      blocks,
      elevationPath,
      elevationLine,
      curveMarkers,
      swStart1,
      swEnd1,
      swStart2,
      swEnd2,
      swBadge,
    };
  }, []);

  const trainPose = getTrainRenderPose(sim);
  const svgW = sim.trackMode === 'straight' ? STRAIGHT_SVG_W : LOOP_SVG_W;
  const svgH = sim.trackMode === 'straight' ? STRAIGHT_SVG_H : LOOP_SVG_H;
  const crossover = getCrossoverGeometry(
    sim.trainTrack,
    sim.trainPositionM,
    sim.crossoverClosed
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const rect = svgRef.current.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * svgW;
    const svgY = ((e.clientY - rect.top) / rect.height) * svgH;

    // 1) Ưu tiên nhận diện kéo thả trực tiếp đoàn tàu (đổi vị trí & đổi Ray 01/02)
    if (isPointOnTrain(svgX, svgY, trainPose)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (radialState) setRadialState(null);
      setDragState({
        kind: 'train',
        startX: e.clientX,
        startY: e.clientY,
        hasDragged: false,
      });
      return;
    }

    // 2) Nhận diện vật cản
    const hitObs = findHitObstacle(sim.obstacles, svgX, svgY, sim.trackMode);
    if (hitObs) {
      e.currentTarget.setPointerCapture(e.pointerId);
      onSelectObstacle(hitObs.id);
      setDragState({
        kind: 'obstacle',
        id: hitObs.id,
        preserveBoth: hitObs.track === 'both',
        startX: e.clientX,
        startY: e.clientY,
        hasDragged: false,
      });
      return;
    }

    if (radialState) {
      setRadialState(null);
      return;
    }

    // 3) Nhấp vào đường ray trống để thêm vật cản mới
    if (sim.trackMode === 'straight') {
      const coords = clientToStraightCoords(svgRef.current, e.clientX, e.clientY, false, 20);
      if (coords.svgY <= ST_TRACK_2_Y + 46) {
        onAddObstacle(coords.track, coords.m);
      }
    } else {
      const coords = clientToLoopCoords(svgRef.current, e.clientX, e.clientY, false);
      if (coords.minDistPx <= 42) {
        onAddObstacle(coords.track, coords.m);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState || !svgRef.current) return;
    if (!dragState.hasDragged) {
      const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      if (dist <= 3) return;
      if (radialState) setRadialState(null);
      setDragState((prev) => (prev ? { ...prev, hasDragged: true } : prev));
    }

    if (dragState.kind === 'train') {
      if (sim.trackMode === 'straight') {
        const coords = clientToStraightCoords(svgRef.current, e.clientX, e.clientY, false, 0);
        if (coords.trainTrack !== sim.trainTrack) {
          onTrainTrackChange(coords.trainTrack);
        }
        onTrainPosChange(coords.m);
      } else {
        const coords = clientToLoopCoords(svgRef.current, e.clientX, e.clientY, false);
        if (coords.trainTrack !== sim.trainTrack) {
          onTrainTrackChange(coords.trainTrack);
        }
        onTrainPosChange(coords.m);
      }
      return;
    }

    if (sim.trackMode === 'straight') {
      const coords = clientToStraightCoords(
        svgRef.current,
        e.clientX,
        e.clientY,
        dragState.preserveBoth,
        20
      );
      onMoveObstacle(dragState.id, coords.track, coords.m);
    } else {
      const coords = clientToLoopCoords(
        svgRef.current,
        e.clientX,
        e.clientY,
        dragState.preserveBoth
      );
      onMoveObstacle(dragState.id, coords.track, coords.m);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    if (
      dragState.kind === 'obstacle' &&
      !dragState.hasDragged &&
      svgRef.current
    ) {
      const obs = sim.obstacles.find((o) => o.id === dragState.id);
      if (obs) {
        const rect = svgRef.current.getBoundingClientRect();
        let ox: number;
        let oy: number;
        if (sim.trackMode === 'straight') {
          ox = straightMToX(obs.positionM);
          oy =
            obs.track === 'both'
              ? (ST_TRACK_1_Y + ST_TRACK_2_Y) / 2
              : straightTrackY(obs.track as TrackId);
        } else {
          const pt = loopPointAt(
            obs.positionM,
            obs.track === 'both' ? 0 : curveTrackOffsetPx(obs.track as TrackId)
          );
          ox = pt.x;
          oy = pt.y;
        }
        radialSeqRef.current += 1;
        setRadialState({
          seq: radialSeqRef.current,
          obstacleId: obs.id,
          x: rect.left + (ox / svgW) * rect.width,
          y: rect.top + (oy / svgH) * rect.height,
        });
      }
    }
    setDragState(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragState) {
      setDragState(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  /** Vẽ đoàn tàu tối giản nhìn từ trên xuống, đối xứng trục dọc nên không bị lật ngược ở mọi khúc cua. */
  const renderSimplifiedTrain = () => (
    <g
      data-testid="draggable-train"
      transform={`translate(${trainPose.x}, ${trainPose.y}) rotate(${trainPose.headingDeg})`}
      style={{ cursor: dragState?.kind === 'train' ? 'grabbing' : 'grab' }}
    >
      {/* Vùng chạm vô hình rộng giúp kéo thả tàu dễ dàng */}
      <rect x={-50} y={-15} width={60} height={30} rx={8} fill="transparent" />

      {/* Thân tàu khí động học đối xứng trục tâm y=0, mũi đặt đúng tại x=0 */}
      <path
        d="M -42,-4.5 L -13,-4.5 Q -3,-4.2 1,0 Q -3,4.2 -13,4.5 L -42,4.5 Q -45,4.5 -45,0 Q -45,-4.5 -42,-4.5 Z"
        fill={palette.trainBody}
        stroke={
          sim.brakeMode !== 'none'
            ? token.colorError
            : sim.decelSource === 'en13803_curve'
            ? token.colorWarning
            : palette.trainStroke
        }
        strokeWidth={1.4}
      />
      {/* Đường nhấn dọc thân tàu */}
      <rect
        x={-41}
        y={-1.3}
        width={28}
        height={2.6}
        rx={1}
        fill={sim.brakeMode !== 'none' ? token.colorError : token.colorPrimary}
      />
      {/* Kính buồng lái đối xứng ở đầu tàu */}
      <path
        d="M -11.5,-2.8 L -5,-2 Q -2.2,0 -5,2 L -11.5,2.8 Z"
        fill="#334155"
      />
      {/* Đèn định vị mũi tàu & đuôi tàu */}
      <circle cx={-1.6} cy={0} r={1.2} fill="#fef08a" />
      <circle
        cx={-43.2}
        cy={0}
        r={1.3}
        fill={sim.brakeMode !== 'none' ? token.colorError : '#faad14'}
      />
    </g>
  );

  /** Nhãn tốc độ luôn giữ nằm ngang phía trên tàu */
  const renderSpeedPill = () => (
    <g
      style={{ pointerEvents: 'none' }}
      transform={`translate(${Math.max(8, Math.min(svgW - 84, trainPose.x - 36))}, ${Math.max(8, trainPose.y - 29)})`}
    >
      <rect
        x={0}
        y={0}
        width={72}
        height={18}
        rx={token.borderRadiusSM}
        fill={
          sim.brakeMode !== 'none'
            ? token.colorErrorBg
            : sim.decelSource === 'en13803_curve'
            ? token.colorWarningBg
            : token.colorPrimaryBg
        }
        stroke={
          sim.brakeMode !== 'none'
            ? token.colorErrorBorder
            : sim.decelSource === 'en13803_curve'
            ? token.colorWarningBorder
            : token.colorPrimaryBorder
        }
        strokeWidth={1}
      />
      <text
        x={36}
        y={12.5}
        textAnchor="middle"
        fill={
          sim.brakeMode !== 'none'
            ? token.colorError
            : sim.decelSource === 'en13803_curve'
            ? token.colorWarning
            : token.colorPrimary
        }
        fontSize={10}
        fontFamily={FONT}
        fontWeight={600}
        className="hsr-tabular"
      >
        {`${Math.round(sim.currentSpeedKmh)} km/h`}
      </text>
    </g>
  );

  /** Vẽ cột đèn tín hiệu 3 màu thống nhất cho cả 2 chế độ bản đồ */
  const renderSignalLamp = (
    key: string,
    x: number,
    y: number,
    id: string,
    sigAspect: SignalAspect
  ) => (
    <g key={key} transform={`translate(${x}, ${y})`}>
      <rect
        x={-6}
        y={0}
        width={12}
        height={27}
        rx={3.5}
        fill={palette.signalBody}
        stroke={palette.signalBorder}
        strokeWidth={1}
      />
      <circle cx={0} cy={5} r={2.5} fill={sigAspect === 'danger' ? token.colorError : '#4b5563'} />
      <circle cx={0} cy={13.5} r={2.5} fill={sigAspect === 'risk' ? token.colorWarning : '#4b5563'} />
      <circle cx={0} cy={22} r={2.5} fill={sigAspect === 'safe' ? token.colorSuccess : '#4b5563'} />
      <text
        x={9.5}
        y={16.5}
        fill={aspectColorMap[sigAspect]}
        fontSize={9.5}
        fontFamily={FONT}
        fontWeight={700}
      >
        {id}
      </text>
    </g>
  );

  /** Vẽ từng vật cản trên ray (hỗ trợ xoay tiếp tuyến ở chế độ Đường cong) */
  const renderObstacle = (
    obs: ObstacleItem,
    idx: number,
    ox: number,
    oy: number,
    headingDeg: number
  ) => {
    const isDual = obs.track === 'both';
    const onRoute = isObstacleOnProjectedRoute(sim, obs);
    const isSelected = obs.id === selectedObstacleId;
    const ringColor = isSelected
      ? token.colorPrimary
      : onRoute
      ? token.colorError
      : token.colorWarning;
    const gapHalf = sim.trackMode === 'straight' ? (ST_TRACK_2_Y - ST_TRACK_1_Y) / 2 : RAIL_HALF_GAP_PX;

    return (
      <g
        key={obs.id}
        transform={`translate(${ox}, ${oy})`}
        style={{ cursor: dragState?.hasDragged ? 'grabbing' : 'pointer' }}
      >
        {isDual ? (
          <>
            <rect
              x={-14}
              y={-gapHalf - 10}
              width={28}
              height={gapHalf * 2 + 20}
              rx={7}
              fill={token.colorError}
              fillOpacity={0.16}
              stroke={ringColor}
              strokeWidth={isSelected ? 2 : 1.4}
              strokeDasharray={isSelected ? undefined : '4 2'}
              transform={`rotate(${headingDeg})`}
            />
            {obs.type === 'tree' && (
              <g transform={`rotate(${headingDeg})`}>
                <rect x={-4} y={-22} width={8} height={44} rx={3} fill="#854d0e" stroke="#422006" strokeWidth={1.2} />
                <circle cx={-6} cy={-14} r={6.5} fill="#22c55e" stroke="#15803d" strokeWidth={1} />
                <circle cx={6} cy={-10} r={6} fill="#16a34a" stroke="#15803d" strokeWidth={1} />
                <circle cx={0} cy={14} r={6} fill="#16a34a" stroke="#15803d" strokeWidth={1} />
              </g>
            )}
            {obs.type === 'rock' && (
              <polygon
                points="-10,20 -8,-10 -2,-22 8,-18 11,4 9,21"
                fill="#78716c"
                stroke="#57534e"
                strokeWidth={1.4}
                transform={`rotate(${headingDeg})`}
              />
            )}
            {obs.type === 'bus' && (
              <g transform={`rotate(${headingDeg})`}>
                <rect x={-9} y={-22} width={18} height={44} rx={4} fill="#f59e0b" stroke="#b45309" strokeWidth={1.3} />
                <rect x={-6.5} y={-19} width={13} height={7} rx={1.5} fill="#e0f2fe" />
                <rect x={-6.5} y={12} width={13} height={6} rx={1.5} fill="#e0f2fe" />
              </g>
            )}
            <g transform="translate(-52, 22)">
              <rect
                width={104}
                height={15}
                rx={3.5}
                fill={palette.obstacleTagBg}
                stroke={ringColor}
                strokeWidth={1}
              />
              <text
                x={52}
                y={11}
                textAnchor="middle"
                fill={token.colorError}
                fontSize={9}
                fontFamily={FONT}
                fontWeight={600}
              >
                {`#${idx + 1} (2 ray) · ${obs.positionM.toFixed(0)} m`}
              </text>
            </g>
          </>
        ) : (
          <>
            <circle
              cx={0}
              cy={0}
              r={12}
              fill={token.colorError}
              fillOpacity={0.14}
              stroke={ringColor}
              strokeWidth={isSelected ? 2 : 1.2}
              strokeDasharray={isSelected ? undefined : '3 2'}
            />
            {obs.type === 'tree' && (
              <g>
                <rect x={-1.8} y={3.5} width={3.6} height={5} rx={1} fill="#854d0e" stroke="#422006" strokeWidth={0.8} />
                <polygon points="0,-10 -8,-1 -3.5,-1 -9,4.5 9,4.5 3.5,-1 8,-1" fill="#22c55e" stroke="#15803d" strokeWidth={1.1} strokeLinejoin="round" />
              </g>
            )}
            {obs.type === 'rock' && (
              <polygon
                points="-8,6 -5,-5 1,-8 8,-2 7,6"
                fill="#78716c"
                stroke="#57534e"
                strokeWidth={1.2}
              />
            )}
            {obs.type === 'bus' && (
              <g>
                <rect x={-9} y={-5.5} width={18} height={10} rx={2} fill="#f59e0b" stroke="#b45309" strokeWidth={1.1} />
                <rect x={-7} y={-3.5} width={4} height={3.5} rx={0.5} fill="#e0f2fe" />
                <rect x={-1.5} y={-3.5} width={4} height={3.5} rx={0.5} fill="#e0f2fe" />
                <rect x={4} y={-3.5} width={3.5} height={3.5} rx={0.5} fill="#e0f2fe" />
                <circle cx={-5} cy={5.5} r={1.8} fill="#1f2937" stroke="#e2e8f0" strokeWidth={0.7} />
                <circle cx={5} cy={5.5} r={1.8} fill="#1f2937" stroke="#e2e8f0" strokeWidth={0.7} />
              </g>
            )}
            <g transform="translate(-40, 14)">
              <rect
                width={80}
                height={15}
                rx={3.5}
                fill={palette.obstacleTagBg}
                stroke={ringColor}
                strokeWidth={1}
              />
              <text
                x={40}
                y={10.5}
                textAnchor="middle"
                fill={onRoute ? token.colorError : token.colorWarning}
                fontSize={8.8}
                fontFamily={FONT}
                fontWeight={600}
              >
                {`#${idx + 1}. ${obs.positionM.toFixed(0)} m`}
              </text>
            </g>
          </>
        )}
      </g>
    );
  };

  /** Vẽ vùng giám sát khoảng cách hãm cho chế độ Đường thẳng */
  const renderStraightEnvelope = (
    startM: number,
    endM: number,
    halfHeight: number,
    fill: string,
    fillOpacity: number,
    dashedStroke?: string
  ) => {
    if (endM <= startM) return null;
    const segments: React.ReactNode[] = [];
    if (!sim.crossoverClosed || sim.trainPositionM >= CROSSOVER_END_M) {
      const y = straightTrackY(sim.trainTrack);
      segments.push(
        <rect
          key={`st-env-${halfHeight}`}
          x={straightMToX(startM)}
          y={y - halfHeight}
          width={straightMToX(endM) - straightMToX(startM)}
          height={halfHeight * 2}
          rx={2}
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={dashedStroke}
          strokeOpacity={dashedStroke ? 0.6 : undefined}
          strokeWidth={dashedStroke ? 1 : undefined}
          strokeDasharray={dashedStroke ? '4 3' : undefined}
        />
      );
      return segments;
    }

    const fromY = straightTrackY(crossover.fromTrack);
    const toY = straightTrackY(crossover.toTrack);
    const preEnd = Math.min(endM, CROSSOVER_START_M);
    if (preEnd > startM) {
      segments.push(
        <rect
          key={`st-env-${halfHeight}-pre`}
          x={straightMToX(startM)}
          y={fromY - halfHeight}
          width={straightMToX(preEnd) - straightMToX(startM)}
          height={halfHeight * 2}
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={dashedStroke}
          strokeOpacity={dashedStroke ? 0.6 : undefined}
          strokeWidth={dashedStroke ? 1 : undefined}
          strokeDasharray={dashedStroke ? '4 3' : undefined}
        />
      );
    }

    const swStart = Math.max(startM, CROSSOVER_START_M);
    const swEnd = Math.min(endM, CROSSOVER_END_M);
    if (swEnd > swStart) {
      const t1 = (swStart - CROSSOVER_START_M) / (CROSSOVER_END_M - CROSSOVER_START_M);
      const t2 = (swEnd - CROSSOVER_START_M) / (CROSSOVER_END_M - CROSSOVER_START_M);
      const y1 = fromY + t1 * (toY - fromY);
      const y2 = fromY + t2 * (toY - fromY);
      const x1 = straightMToX(swStart);
      const x2 = straightMToX(swEnd);
      segments.push(
        <polygon
          key={`st-env-${halfHeight}-sw`}
          points={`${x1},${y1 - halfHeight} ${x2},${y2 - halfHeight} ${x2},${y2 + halfHeight} ${x1},${y1 + halfHeight}`}
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={dashedStroke}
          strokeOpacity={dashedStroke ? 0.6 : undefined}
          strokeWidth={dashedStroke ? 1 : undefined}
          strokeDasharray={dashedStroke ? '4 3' : undefined}
        />
      );
    }

    const postStart = Math.max(startM, CROSSOVER_END_M);
    if (endM > postStart) {
      segments.push(
        <rect
          key={`st-env-${halfHeight}-post`}
          x={straightMToX(postStart)}
          y={toY - halfHeight}
          width={straightMToX(endM) - straightMToX(postStart)}
          height={halfHeight * 2}
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={dashedStroke}
          strokeOpacity={dashedStroke ? 0.6 : undefined}
          strokeWidth={dashedStroke ? 1 : undefined}
          strokeDasharray={dashedStroke ? '4 3' : undefined}
        />
      );
    }
    return segments;
  };

  /** Render nội dung bản đồ Đường thẳng (bản đồ cũ theo thang 3000 m) */
  const renderStraightTrackSvgContent = () => {
    const warningEndM = Math.min(
      MODEL_LENGTH_M,
      sim.trainPositionM + evaluation.braking.warningHorizonM
    );
    const dangerEndM = Math.min(
      MODEL_LENGTH_M,
      sim.trainPositionM + evaluation.braking.dangerThresholdM
    );
    const nearestObsBlock = evaluation.nearestObstacle
      ? getBlockIndexForM(evaluation.nearestObstacle.positionM)
      : 99;
    const trainNoseX = straightMToX(sim.trainPositionM);

    return (
      <>
        {/* 20 phân đoạn Đ1..Đ20 (3000 m) */}
        {Array.from({ length: BLOCK_COUNT }).map((_, idx) => {
          const x1 = straightMToX(idx * BLOCK_LENGTH_M);
          const x2 = straightMToX((idx + 1) * BLOCK_LENGTH_M);
          const midX = (x1 + x2) / 2;
          const isTrainBlock = evaluation.activeBlockIndex === idx;
          const isActiveRouteObsBlock =
            evaluation.activeRouteObstacleBlockIndices.includes(idx);

          let borderCol = token.colorBorder;
          let textCol = token.colorTextSecondary;
          let boxFill = palette.blockBoxBg;
          if (isActiveRouteObsBlock) {
            borderCol = token.colorErrorBorder;
            textCol = token.colorError;
            boxFill = token.colorErrorBg;
          } else if (isTrainBlock) {
            borderCol = token.colorPrimaryBorder;
            textCol = token.colorPrimary;
            boxFill = token.colorPrimaryBg;
          }

          return (
            <g key={`st-bk-${idx}`}>
              <line
                x1={x1}
                y1={26}
                x2={x1}
                y2={182}
                stroke={palette.gridLine}
                strokeDasharray="3 5"
                strokeWidth={1}
              />
              <rect
                x={x1 + 3}
                y={7}
                width={x2 - x1 - 6}
                height={19}
                rx={token.borderRadiusSM}
                fill={boxFill}
                stroke={borderCol}
                strokeWidth={1}
              />
              <text
                x={midX}
                y={20}
                textAnchor="middle"
                fill={textCol}
                fontSize={10.5}
                fontFamily={FONT}
                fontWeight={500}
                className="hsr-tabular"
              >
                Đ{idx + 1}
              </text>
            </g>
          );
        })}
        <line
          x1={ST_RIGHT_X}
          y1={26}
          x2={ST_RIGHT_X}
          y2={182}
          stroke={palette.gridLine}
          strokeDasharray="3 5"
          strokeWidth={1}
        />

        {/* Tà vẹt */}
        {Array.from({ length: 151 }).map((_, step) => {
          const x = straightMToX(step * 20);
          return (
            <g key={`st-sl-${step}`}>
              <line x1={x} y1={ST_TRACK_1_Y - 5} x2={x} y2={ST_TRACK_1_Y + 5} stroke={palette.sleeper} strokeWidth={step % 5 === 0 ? 1.8 : 1} />
              <line x1={x} y1={ST_TRACK_2_Y - 5} x2={x} y2={ST_TRACK_2_Y + 5} stroke={palette.sleeper} strokeWidth={step % 5 === 0 ? 1.8 : 1} />
            </g>
          );
        })}

        {/* Ray 01 và Ray 02 */}
        {([1, 2] as TrackId[]).map((trackId) =>
          Array.from({ length: BLOCK_COUNT }).map((_, idx) => {
            const segStartM = idx * BLOCK_LENGTH_M;
            const segEndM = (idx + 1) * BLOCK_LENGTH_M;
            const segMidM = (segStartM + segEndM) / 2;
            const x1 = straightMToX(segStartM);
            const x2 = straightMToX(segEndM);
            const y = straightTrackY(trackId);

            const projectedOnThisTrack =
              getProjectedTrackAt(
                sim.trainTrack,
                sim.trainPositionM,
                sim.crossoverClosed,
                segMidM,
                'straight'
              ) === trackId;

            const isTrainBlock =
              evaluation.activeBlockIndex === idx &&
              (crossover.inSwitch
                ? trackId === crossover.fromTrack || trackId === crossover.toTrack
                : sim.trainTrack === trackId);

            const obsInSeg = sim.obstacles.filter(
              (obs) =>
                (obs.track === 'both' || obs.track === trackId) &&
                getBlockIndexForM(obs.positionM) === idx
            );
            const hasActiveObsInSeg = obsInSeg.some((obs) =>
              isObstacleOnProjectedRoute(sim, obs)
            );
            const isAheadCleared =
              projectedOnThisTrack &&
              idx > evaluation.activeBlockIndex &&
              idx < nearestObsBlock;

            let stroke = palette.railIdle;
            let width = 3.5;
            if (obsInSeg.length > 0) {
              stroke = hasActiveObsInSeg ? token.colorError : token.colorWarning;
              width = 5;
            } else if (isTrainBlock) {
              stroke = token.colorPrimary;
              width = 5;
            } else if (isAheadCleared) {
              stroke = evaluation.aspect === 'risk' ? token.colorWarning : palette.railCleared;
              width = 4;
            }

            return (
              <line
                key={`st-t${trackId}-seg-${idx}`}
                x1={x1}
                y1={y}
                x2={x2}
                y2={y}
                stroke={stroke}
                strokeWidth={width}
              />
            );
          })
        )}

        {/* Ghi chuyển ray 330 – 450 m */}
        <g
          style={{ cursor: 'pointer' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onToggleCrossover(!sim.crossoverClosed);
          }}
        >
          <rect
            x={straightMToX(CROSSOVER_START_M) - 10}
            y={ST_TRACK_1_Y - 8}
            width={straightMToX(CROSSOVER_END_M) - straightMToX(CROSSOVER_START_M) + 20}
            height={ST_TRACK_2_Y - ST_TRACK_1_Y + 16}
            fill="transparent"
          />
          <line
            x1={straightMToX(CROSSOVER_START_M)}
            y1={ST_TRACK_1_Y}
            x2={straightMToX(CROSSOVER_END_M)}
            y2={ST_TRACK_2_Y}
            stroke={sim.crossoverClosed && crossover.fromTrack === 1 ? token.colorPrimary : palette.railIdle}
            strokeWidth={sim.crossoverClosed && crossover.fromTrack === 1 ? 4.5 : 2}
            strokeDasharray={sim.crossoverClosed && crossover.fromTrack === 1 ? undefined : '5 4'}
          />
          <line
            x1={straightMToX(CROSSOVER_START_M)}
            y1={ST_TRACK_2_Y}
            x2={straightMToX(CROSSOVER_END_M)}
            y2={ST_TRACK_1_Y}
            stroke={sim.crossoverClosed && crossover.fromTrack === 2 ? token.colorPrimary : palette.railIdle}
            strokeWidth={sim.crossoverClosed && crossover.fromTrack === 2 ? 4.5 : 2}
            strokeDasharray={sim.crossoverClosed && crossover.fromTrack === 2 ? undefined : '5 4'}
          />
          <g
            transform={`translate(${(straightMToX(CROSSOVER_START_M) + straightMToX(CROSSOVER_END_M)) / 2 - 44}, ${ST_TRACK_2_Y + 8})`}
          >
            <rect
              width={88}
              height={17}
              rx={4}
              fill={sim.crossoverClosed ? token.colorPrimaryBg : palette.blockBoxBg}
              stroke={sim.crossoverClosed ? token.colorPrimary : token.colorBorder}
              strokeWidth={1}
            />
            <text
              x={44}
              y={12.5}
              textAnchor="middle"
              fill={sim.crossoverClosed ? token.colorPrimary : token.colorTextSecondary}
              fontSize={9.5}
              fontFamily={FONT}
              fontWeight={600}
            >
              {sim.crossoverClosed ? t.controls.crossoverActive : t.controls.crossoverStraight}
            </text>
          </g>
        </g>

        {/* Vùng giám sát hãm */}
        {sim.currentSpeedKmh > 2 &&
          renderStraightEnvelope(sim.trainPositionM, warningEndM, 8, token.colorWarning, 0.18)}
        {sim.currentSpeedKmh > 2 &&
          renderStraightEnvelope(
            sim.trainPositionM,
            dangerEndM,
            5.5,
            token.colorError,
            0.26,
            token.colorError
          )}

        {/* 5 điểm cảm biến */}
        {SENSOR_NODES.map((sensor) => {
          const sx = straightMToX(sensor.positionM);
          const triggered = evaluation.triggeredSensors.includes(sensor.label);
          return (
            <g key={`st-${sensor.id}`}>
              <circle
                cx={sx}
                cy={ST_TRACK_2_Y + 32}
                r={triggered ? 8.5 : 5}
                fill={triggered ? token.colorErrorBg : token.colorPrimaryBg}
                stroke={triggered ? token.colorError : token.colorPrimary}
                strokeWidth={1.2}
              />
              <circle cx={sx} cy={ST_TRACK_2_Y + 32} r={2.5} fill={triggered ? token.colorError : token.colorPrimary} />
              <text
                x={sx}
                y={ST_TRACK_2_Y + 47}
                textAnchor="middle"
                fill={triggered ? token.colorError : token.colorTextSecondary}
                fontSize={10}
                fontFamily={FONT}
                fontWeight={600}
              >
                {sensor.label}
              </text>
            </g>
          );
        })}

        {/* 5 cột đèn tín hiệu S1..S5 */}
        {SIGNAL_MASTS.map((mast, i) =>
          renderSignalLamp(
            `st-sig-${mast.id}`,
            straightMToX(mast.positionM),
            ST_TRACK_1_Y - 62,
            mast.id,
            evaluation.blockSignals[i] ?? 'safe'
          )
        )}

        {/* Thước đo khoảng cách vật cản gần nhất */}
        {evaluation.nearestObstacle &&
          evaluation.distanceToObstacleM !== null &&
          straightMToX(evaluation.nearestObstacle.positionM) > trainNoseX + 12 && (
            <g>
              <line
                x1={trainNoseX}
                y1={46}
                x2={straightMToX(evaluation.nearestObstacle.positionM)}
                y2={46}
                stroke={aspectColorMap[evaluation.aspect]}
                strokeWidth={1.4}
                strokeDasharray="4 3"
              />
              <line x1={trainNoseX} y1={41} x2={trainNoseX} y2={51} stroke={aspectColorMap[evaluation.aspect]} strokeWidth={1.4} />
              <line
                x1={straightMToX(evaluation.nearestObstacle.positionM)}
                y1={41}
                x2={straightMToX(evaluation.nearestObstacle.positionM)}
                y2={51}
                stroke={aspectColorMap[evaluation.aspect]}
                strokeWidth={1.4}
              />
              <rect
                x={(trainNoseX + straightMToX(evaluation.nearestObstacle.positionM)) / 2 - 44}
                y={29}
                width={88}
                height={18}
                rx={4}
                fill={palette.calloutBg}
                stroke={aspectColorMap[evaluation.aspect]}
                strokeWidth={1}
              />
              <text
                x={(trainNoseX + straightMToX(evaluation.nearestObstacle.positionM)) / 2}
                y={41.5}
                textAnchor="middle"
                fill={token.colorText}
                fontSize={10}
                fontFamily={FONT}
                fontWeight={600}
              >
                {`${Math.round(evaluation.distanceToObstacleM)} m`}
              </text>
            </g>
          )}

        {renderSimplifiedTrain()}
        {renderSpeedPill()}

        {sim.obstacles.map((obs, idx) =>
          renderObstacle(
            obs,
            idx,
            straightMToX(obs.positionM),
            obs.track === 'both'
              ? (ST_TRACK_1_Y + ST_TRACK_2_Y) / 2
              : straightTrackY(obs.track as TrackId),
            0
          )
        )}

        {/* Thước đo lý trình 0 – 3000 m */}
        <g transform="translate(0, 232)">
          <line x1={ST_LEFT_X} y1={12} x2={ST_RIGHT_X} y2={12} stroke={token.colorBorder} strokeWidth={1.4} />
          <line x1={ST_LEFT_X} y1={7} x2={ST_LEFT_X} y2={17} stroke={token.colorTextSecondary} strokeWidth={1.8} />
          <line x1={ST_RIGHT_X} y1={7} x2={ST_RIGHT_X} y2={17} stroke={token.colorTextSecondary} strokeWidth={1.8} />
          {Array.from({ length: 13 }).map((_, i) => {
            const m = i * 250;
            const x = straightMToX(m);
            const major = m % 500 === 0;
            return (
              <g key={`st-m-${m}`}>
                <line
                  x1={x}
                  y1={major ? 6 : 9}
                  x2={x}
                  y2={15}
                  stroke={major ? token.colorTextSecondary : token.colorBorder}
                  strokeWidth={1.2}
                />
                {major && (
                  <text x={x} y={27} textAnchor="middle" fill={token.colorTextSecondary} fontSize={10} fontFamily={FONT}>
                    {m} m
                  </text>
                )}
              </g>
            );
          })}
          <polygon points={`${trainNoseX},10 ${trainNoseX - 4.5},2 ${trainNoseX + 4.5},2`} fill={token.colorPrimary} />
          {sim.obstacles.map((obs) => {
            const ox = straightMToX(obs.positionM);
            return <polygon key={`st-pin-${obs.id}`} points={`${ox},10 ${ox - 4.5},2 ${ox + 4.5},2`} fill={token.colorError} />;
          })}
          <text x={STRAIGHT_SVG_W / 2} y={44} textAnchor="middle" fill={token.colorText} fontSize={11.5} fontFamily={FONT} fontWeight={600}>
            {`${t.modelAndTrackStraightCaption}. ${t.recommendedScaleStraightNote}`}
          </text>
        </g>
      </>
    );
  };

  /** Render nội dung bản đồ Đường cong (vòng lặp 3000 m EN 13803 + trắc dọc đồi núi) */
  const renderCurvedLoopSvgContent = () => {
    const warningDurationM = Math.min(
      sim.loopMode ? MODEL_LENGTH_M - 30 : MODEL_LENGTH_M - sim.trainPositionM,
      evaluation.braking.warningHorizonM
    );
    const dangerDurationM = Math.min(
      sim.loopMode ? MODEL_LENGTH_M - 30 : MODEL_LENGTH_M - sim.trainPositionM,
      evaluation.braking.dangerThresholdM
    );

    const envelopeOffsetAtDelta = (deltaM: number): number => {
      const absM = sim.trainPositionM + deltaM;
      const expected = getProjectedTrackAt(
        sim.trainTrack,
        sim.trainPositionM,
        sim.crossoverClosed,
        absM,
        'curve'
      );
      if (
        sim.crossoverClosed &&
        sim.trainPositionM < CROSSOVER_END_M &&
        absM >= CROSSOVER_START_M &&
        absM <= CROSSOVER_END_M
      ) {
        const prog = (absM - CROSSOVER_START_M) / (CROSSOVER_END_M - CROSSOVER_START_M);
        const fromOff = curveTrackOffsetPx(crossover.fromTrack);
        const toOff = curveTrackOffsetPx(crossover.toTrack);
        return fromOff + prog * (toOff - fromOff);
      }
      return curveTrackOffsetPx(expected);
    };

    const warningPolygon =
      sim.currentSpeedKmh > 2 && warningDurationM > 2
        ? buildCurvedBandPolygon(sim.trainPositionM, warningDurationM, 6.5, envelopeOffsetAtDelta)
        : null;

    const dangerPolygon =
      sim.currentSpeedKmh > 2 && dangerDurationM > 2
        ? buildCurvedBandPolygon(sim.trainPositionM, dangerDurationM, 4.5, envelopeOffsetAtDelta)
        : null;

    const nearestDistBlocksAhead =
      evaluation.nearestObstacle && evaluation.distanceToObstacleM !== null
        ? Math.ceil(evaluation.distanceToObstacleM / BLOCK_LENGTH_M)
        : 99;

    const startPt = loopPointAt(18, -RAIL_HALF_GAP_PX - 22);

    return (
      <>
        {/* Vùng đường cong EN 13803 */}
        {curveStaticGeometry.curveMarkers.map((curve) => (
          <polyline
            key={curve.id}
            points={curve.arcPoints}
            fill="none"
            stroke={token.colorPrimary}
            strokeOpacity={0.14}
            strokeWidth={34}
            strokeLinecap="round"
          />
        ))}

        {/* 20 đoạn khối Đ1..Đ20 */}
        {curveStaticGeometry.blocks.map((blk) => {
          const isTrainBlock = evaluation.activeBlockIndex === blk.idx;
          const isActiveRouteObsBlock =
            evaluation.activeRouteObstacleBlockIndices.includes(blk.idx);

          let borderCol = token.colorBorder;
          let textCol = token.colorTextSecondary;
          let boxFill = palette.blockBoxBg;
          if (isActiveRouteObsBlock) {
            borderCol = token.colorErrorBorder;
            textCol = token.colorError;
            boxFill = token.colorErrorBg;
          } else if (isTrainBlock) {
            borderCol = token.colorPrimaryBorder;
            textCol = token.colorPrimary;
            boxFill = token.colorPrimaryBg;
          }

          return (
            <g key={`blk-${blk.idx}`}>
              <line
                x1={blk.bx1}
                y1={blk.by1}
                x2={blk.bx2}
                y2={blk.by2}
                stroke={palette.gridLine}
                strokeDasharray="3 4"
                strokeWidth={1}
              />
              <g transform={`translate(${blk.lx - 17}, ${blk.ly - 9})`}>
                <rect width={34} height={17} rx={token.borderRadiusSM} fill={boxFill} stroke={borderCol} strokeWidth={1} />
                <text
                  x={17}
                  y={12}
                  textAnchor="middle"
                  fill={textCol}
                  fontSize={9.5}
                  fontFamily={FONT}
                  fontWeight={600}
                  className="hsr-tabular"
                >
                  Đ{blk.idx + 1}
                </text>
              </g>
            </g>
          );
        })}

        {/* Tà vẹt */}
        {curveStaticGeometry.sleepers.map((sl) => (
          <line
            key={`sl-${sl.key}`}
            x1={sl.x1}
            y1={sl.y1}
            x2={sl.x2}
            y2={sl.y2}
            stroke={palette.sleeper}
            strokeWidth={sl.major ? 1.8 : 1}
          />
        ))}

        {/* Ray 01 và Ray 02 */}
        {([1, 2] as TrackId[]).map((trackId) =>
          curveStaticGeometry.blocks.map((blk) => {
            const points = trackId === 1 ? blk.r1Points : blk.r2Points;
            const projectedOnThisTrack =
              getProjectedTrackAt(
                sim.trainTrack,
                sim.trainPositionM,
                sim.crossoverClosed,
                blk.midM,
                'curve'
              ) === trackId;

            const isTrainBlock =
              evaluation.activeBlockIndex === blk.idx &&
              (crossover.inSwitch
                ? trackId === crossover.fromTrack || trackId === crossover.toTrack
                : sim.trainTrack === trackId);

            const obsInSeg = sim.obstacles.filter(
              (obs) =>
                (obs.track === 'both' || obs.track === trackId) &&
                getBlockIndexForM(obs.positionM) === blk.idx
            );
            const hasActiveObsInSeg = obsInSeg.some((obs) =>
              isObstacleOnProjectedRoute(sim, obs)
            );
            const forwardBlockSteps =
              ((blk.idx - evaluation.activeBlockIndex) % BLOCK_COUNT + BLOCK_COUNT) %
              BLOCK_COUNT;
            const isAheadCleared =
              projectedOnThisTrack &&
              forwardBlockSteps > 0 &&
              forwardBlockSteps <= (sim.loopMode ? 5 : 19) &&
              forwardBlockSteps < nearestDistBlocksAhead;

            let stroke = palette.railIdle;
            let width = 3.2;
            if (obsInSeg.length > 0) {
              stroke = hasActiveObsInSeg ? token.colorError : token.colorWarning;
              width = 4.6;
            } else if (isTrainBlock) {
              stroke = token.colorPrimary;
              width = 4.6;
            } else if (isAheadCleared) {
              stroke = evaluation.aspect === 'risk' ? token.colorWarning : palette.railCleared;
              width = 3.6;
            }

            return (
              <polyline
                key={`t${trackId}-blk-${blk.idx}`}
                points={points}
                fill="none"
                stroke={stroke}
                strokeWidth={width}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })
        )}

        {warningPolygon && <polygon points={warningPolygon} fill={token.colorWarning} fillOpacity={0.2} />}
        {dangerPolygon && (
          <polygon
            points={dangerPolygon}
            fill={token.colorError}
            fillOpacity={0.28}
            stroke={token.colorError}
            strokeOpacity={0.6}
            strokeWidth={1}
            strokeDasharray="4 3"
          />
        )}

        {/* Ghi chuyển ray 330 – 450 m */}
        <g
          style={{ cursor: 'pointer' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onToggleCrossover(!sim.crossoverClosed);
          }}
        >
          <rect
            x={curveStaticGeometry.swStart1.x - 10}
            y={curveStaticGeometry.swStart1.y - 8}
            width={curveStaticGeometry.swEnd1.x - curveStaticGeometry.swStart1.x + 20}
            height={RAIL_HALF_GAP_PX * 2 + 16}
            fill="transparent"
          />
          <line
            x1={curveStaticGeometry.swStart1.x}
            y1={curveStaticGeometry.swStart1.y}
            x2={curveStaticGeometry.swEnd2.x}
            y2={curveStaticGeometry.swEnd2.y}
            stroke={sim.crossoverClosed && crossover.fromTrack === 1 ? token.colorPrimary : palette.railIdle}
            strokeWidth={sim.crossoverClosed && crossover.fromTrack === 1 ? 4.2 : 1.8}
            strokeDasharray={sim.crossoverClosed && crossover.fromTrack === 1 ? undefined : '5 4'}
          />
          <line
            x1={curveStaticGeometry.swStart2.x}
            y1={curveStaticGeometry.swStart2.y}
            x2={curveStaticGeometry.swEnd1.x}
            y2={curveStaticGeometry.swEnd1.y}
            stroke={sim.crossoverClosed && crossover.fromTrack === 2 ? token.colorPrimary : palette.railIdle}
            strokeWidth={sim.crossoverClosed && crossover.fromTrack === 2 ? 4.2 : 1.8}
            strokeDasharray={sim.crossoverClosed && crossover.fromTrack === 2 ? undefined : '5 4'}
          />
          <g transform={`translate(${curveStaticGeometry.swBadge.x - 42}, ${curveStaticGeometry.swBadge.y})`}>
            <rect
              width={84}
              height={16}
              rx={4}
              fill={sim.crossoverClosed ? token.colorPrimaryBg : palette.blockBoxBg}
              stroke={sim.crossoverClosed ? token.colorPrimary : token.colorBorder}
              strokeWidth={1}
            />
            <text
              x={42}
              y={11.5}
              textAnchor="middle"
              fill={sim.crossoverClosed ? token.colorPrimary : token.colorTextSecondary}
              fontSize={9}
              fontFamily={FONT}
              fontWeight={600}
            >
              {sim.crossoverClosed ? t.controls.crossoverActive : t.controls.crossoverStraight}
            </text>
          </g>
        </g>

        {/* Điểm xuất phát 0 ≡ 3000 m */}
        <g transform={`translate(${startPt.x}, ${startPt.y - 8})`}>
          <rect
            x={-36}
            y={0}
            width={72}
            height={16}
            rx={4}
            fill={token.colorPrimaryBg}
            stroke={token.colorPrimaryBorder}
            strokeWidth={1}
          />
          <text x={0} y={11.5} textAnchor="middle" fill={token.colorPrimary} fontSize={9} fontFamily={FONT} fontWeight={700}>
            0 ≡ 3000 m
          </text>
        </g>

        {/* 5 cảm biến */}
        {SENSOR_NODES.map((sensor) => {
          const sp = loopPointAt(sensor.positionM, -RAIL_HALF_GAP_PX - 20);
          const triggered = evaluation.triggeredSensors.includes(sensor.label);
          return (
            <g key={sensor.id} transform={`translate(${sp.x}, ${sp.y})`}>
              <circle
                cx={0}
                cy={0}
                r={triggered ? 7.5 : 4.5}
                fill={triggered ? token.colorErrorBg : token.colorPrimaryBg}
                stroke={triggered ? token.colorError : token.colorPrimary}
                strokeWidth={1.2}
              />
              <circle cx={0} cy={0} r={2.2} fill={triggered ? token.colorError : token.colorPrimary} />
              <text x={0} y={12} textAnchor="middle" fill={triggered ? token.colorError : token.colorTextSecondary} fontSize={8.5} fontFamily={FONT} fontWeight={600}>
                {sensor.id}
              </text>
            </g>
          );
        })}

        {/* 5 cột đèn tín hiệu S1..S5 */}
        {SIGNAL_MASTS.map((mast, i) => {
          const mp = loopPointAt(mast.positionM, -RAIL_HALF_GAP_PX - 58);
          return renderSignalLamp(
            mast.id,
            mp.x,
            mp.y - 14,
            mast.id,
            evaluation.blockSignals[i] ?? 'safe'
          );
        })}

        {renderSimplifiedTrain()}
        {renderSpeedPill()}

        {sim.obstacles.map((obs, idx) => {
          const pt = loopPointAt(
            obs.positionM,
            obs.track === 'both' ? 0 : curveTrackOffsetPx(obs.track as TrackId)
          );
          return renderObstacle(obs, idx, pt.x, pt.y, pt.headingSvgDeg);
        })}
      </>
    );
  };

  /** Render biểu đồ cao độ đồi núi và vị trí tàu bên phải (chế độ Đường cong) */
  const renderMountainProfileSvgContent = () => {
    const profTrainX = profMToX(sim.trainPositionM);
    const profTrainY = elevToY(evaluation.en13803.elevationM);
    const dxPerMeter = PROF_SPAN_PX / MODEL_LENGTH_M;
    const dyPerMeter =
      -(evaluation.en13803.gradePermille / 1000) *
      ((PROF_BASE_Y - PROF_TOP_Y) / PROF_ELEV_MAX_M);
    const slopeAngleDeg = (Math.atan2(dyPerMeter, dxPerMeter) * 180) / Math.PI;
    const trainBadgeX = Math.max(
      PROF_LEFT_X + 54,
      Math.min(PROF_RIGHT_X - 54, profTrainX)
    );
    const trainBadgeY = Math.max(PROF_TOP_Y - 6, profTrainY - 30);
    const accentColor =
      sim.brakeMode !== 'none'
        ? token.colorError
        : sim.decelSource === 'en13803_curve'
        ? token.colorWarning
        : token.colorPrimary;
    const accentBg =
      sim.brakeMode !== 'none'
        ? token.colorErrorBg
        : sim.decelSource === 'en13803_curve'
        ? token.colorWarningBg
        : token.colorPrimaryBg;
    const accentBorder =
      sim.brakeMode !== 'none'
        ? token.colorErrorBorder
        : sim.decelSource === 'en13803_curve'
        ? token.colorWarningBorder
        : token.colorPrimaryBorder;

    return (
      <>
        <text
          x={24}
          y={32}
          fill={token.colorText}
          fontSize={12}
          fontFamily={FONT}
          fontWeight={700}
        >
          Biểu đồ cao độ tàu & Trắc dọc tuyến (EN 13803:2017)
        </text>
        <text
          x={PROF_RIGHT_X}
          y={32}
          textAnchor="end"
          fill={token.colorTextSecondary}
          fontSize={11}
          fontFamily={FONT}
          fontWeight={600}
          className="hsr-tabular"
        >
          {`Cao độ: ${evaluation.en13803.elevationM.toFixed(1)} m · Dốc: ${
            evaluation.en13803.gradePermille >= 0 ? '+' : ''
          }${evaluation.en13803.gradePermille.toFixed(1)}‰`}
        </text>

        {/* Lưới độ cao tham chiếu (0 m, +10 m, +20 m) */}
        {[0, 10, 20].map((elev) => {
          const gy = elevToY(elev);
          return (
            <g key={`elev-grid-${elev}`}>
              {elev > 0 && (
                <line
                  x1={PROF_LEFT_X}
                  y1={gy}
                  x2={PROF_RIGHT_X}
                  y2={gy}
                  stroke={palette.gridLine}
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
              )}
              <text
                x={PROF_LEFT_X - 8}
                y={gy + 3.5}
                textAnchor="end"
                fill={token.colorTextTertiary}
                fontSize={10}
                fontFamily={FONT}
                className="hsr-tabular"
              >
                {elev === 0 ? '0 m' : `+${elev} m`}
              </text>
            </g>
          );
        })}

        {/* Vùng các đoạn cong EN 13803 (chỉ giữ thông số kỹ thuật R) */}
        {CURVE_SUMMARIES.map((c) => (
          <g key={`prof-c-${c.id}`}>
            <rect
              x={profMToX(c.startM)}
              y={PROF_TOP_Y - 14}
              width={profMToX(c.endM) - profMToX(c.startM)}
              height={PROF_BASE_Y - PROF_TOP_Y + 14}
              fill={token.colorPrimary}
              fillOpacity={0.05}
              stroke={token.colorPrimary}
              strokeOpacity={0.2}
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <text
              x={(profMToX(c.startM) + profMToX(c.endM)) / 2}
              y={PROF_TOP_Y - 22}
              textAnchor="middle"
              fill={token.colorPrimary}
              fontSize={10}
              fontFamily={FONT}
              fontWeight={600}
              className="hsr-tabular"
            >
              {c.name}
            </text>
          </g>
        ))}

        {/* Đường biên dạng đồi núi */}
        <path d={curveStaticGeometry.elevationPath} fill={palette.hillFill} />
        <path
          d={curveStaticGeometry.elevationLine}
          fill="none"
          stroke={palette.hillStroke}
          strokeWidth={2.5}
        />

        {/* Thông số độ dốc & đường cong đứng */}
        <text
          x={profMToX(300)}
          y={PROF_BASE_Y - 10}
          textAnchor="middle"
          fill={token.colorTextSecondary}
          fontSize={10.5}
          fontFamily={FONT}
          className="hsr-tabular"
        >
          0‰
        </text>
        <text
          x={profMToX(1010)}
          y={elevToY(15.2)}
          textAnchor="middle"
          fill={token.colorWarning}
          fontSize={10.5}
          fontFamily={FONT}
          fontWeight={600}
          className="hsr-tabular"
        >
          +30‰ · Rv 6000 m
        </text>
        <text
          x={profMToX(1700)}
          y={elevToY(23.7) + 36}
          textAnchor="middle"
          fill={token.colorPrimary}
          fontSize={10.5}
          fontFamily={FONT}
          fontWeight={700}
          className="hsr-tabular"
        >
          +23.7 m · Rv 8000 m
        </text>
        <text
          x={profMToX(2290)}
          y={elevToY(15.0)}
          textAnchor="middle"
          fill={token.colorError}
          fontSize={10.5}
          fontFamily={FONT}
          fontWeight={600}
          className="hsr-tabular"
        >
          -30‰
        </text>

        {/* Trục lý trình 0 – 3000 m */}
        <line
          x1={PROF_LEFT_X}
          y1={PROF_BASE_Y}
          x2={PROF_RIGHT_X}
          y2={PROF_BASE_Y}
          stroke={token.colorBorder}
          strokeWidth={1.5}
        />
        {Array.from({ length: 13 }).map((_, i) => {
          const m = i * 250;
          const x = profMToX(m);
          const major = m % 500 === 0;
          return (
            <g key={`pm-${m}`}>
              <line
                x1={x}
                y1={major ? PROF_BASE_Y - 5 : PROF_BASE_Y - 2}
                x2={x}
                y2={PROF_BASE_Y + 5}
                stroke={major ? token.colorTextSecondary : token.colorBorder}
                strokeWidth={1.2}
              />
              {major && (
                <text
                  x={x}
                  y={PROF_BASE_Y + 20}
                  textAnchor="middle"
                  fill={token.colorTextSecondary}
                  fontSize={10.5}
                  fontFamily={FONT}
                  className="hsr-tabular"
                >
                  {m} m
                </text>
              )}
            </g>
          );
        })}

        {/* Vật cản trên mặt cắt dọc */}
        {sim.obstacles.map((obs) => {
          const ox = profMToX(obs.positionM);
          const oy = elevToY(getTrackSampleAt(obs.positionM).elevationM);
          return (
            <g key={`prof-obs-${obs.id}`}>
              <line
                x1={ox}
                y1={oy}
                x2={ox}
                y2={PROF_BASE_Y}
                stroke={token.colorError}
                strokeDasharray="3 2"
                strokeWidth={1.2}
              />
              <circle
                cx={ox}
                cy={oy}
                r={4.5}
                fill={token.colorError}
                stroke={palette.calloutBg}
                strokeWidth={1.2}
              />
            </g>
          );
        })}

        {/* Vị trí đoàn tàu chạy trên sườn núi */}
        <line
          x1={profTrainX}
          y1={profTrainY}
          x2={profTrainX}
          y2={PROF_BASE_Y}
          stroke={accentColor}
          strokeDasharray="3 3"
          strokeWidth={1.3}
        />
        <circle cx={profTrainX} cy={PROF_BASE_Y} r={3} fill={accentColor} />

        <g transform={`translate(${profTrainX}, ${profTrainY}) rotate(${slopeAngleDeg})`}>
          <path
            d="M -18,-4.5 L -4,-4.5 Q 4,-4 9,0 Q 4,4 -4,4.5 L -18,4.5 Q -20,4.5 -20,0 Q -20,-4.5 -18,-4.5 Z"
            fill={palette.trainBody}
            stroke={accentColor}
            strokeWidth={1.5}
          />
          <rect x={-16.5} y={-1.2} width={14} height={2.4} rx={1} fill={accentColor} />
          <circle cx={6} cy={0} r={1.2} fill="#fef08a" />
        </g>

        <g transform={`translate(${trainBadgeX - 50}, ${trainBadgeY - 12})`}>
          <rect
            width={100}
            height={20}
            rx={token.borderRadiusSM}
            fill={accentBg}
            stroke={accentBorder}
            strokeWidth={1}
          />
          <text
            x={50}
            y={13.5}
            textAnchor="middle"
            fill={accentColor}
            fontSize={10}
            fontFamily={FONT}
            fontWeight={600}
            className="hsr-tabular"
          >
            {`${Math.round(sim.currentSpeedKmh)} km/h · ${Math.round(sim.trainPositionM)} m`}
          </text>
        </g>

        <text
          x={PROF_SVG_W / 2}
          y={PROF_BASE_Y + 46}
          textAnchor="middle"
          fill={token.colorText}
          fontSize={11.5}
          fontFamily={FONT}
          fontWeight={600}
        >
          {t.recommendedScaleNote}
        </text>
      </>
    );
  };

  return (
    <Card
      className="hsr-card-wrap-head"
      title={
        <Space size={10} wrap>
          <Space size={8}>
            <AimOutlined style={{ color: token.colorPrimary }} />
            <span>{t.trackSchematicTitle}</span>
          </Space>
          <Tooltip title={t.controls.trackModeLabel}>
            <Segmented<TrackMode>
              size="small"
              aria-label={t.controls.trackModeLabel}
              value={sim.trackMode}
              onChange={onTrackModeChange}
              options={[
                { label: t.controls.trackModeStraight, value: 'straight' },
                { label: t.controls.trackModeCurve, value: 'curve' },
              ]}
              style={{ fontWeight: 500 }}
            />
          </Tooltip>
        </Space>
      }
      extra={
        <Flex align="center" gap={12} wrap="wrap">
          <Space size={6}>
            <BranchesOutlined
              style={{
                color: sim.crossoverClosed ? token.colorPrimary : token.colorTextSecondary,
              }}
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t.controls.crossoverLabel}
            </Typography.Text>
            <Switch size="small" checked={sim.crossoverClosed} onChange={onToggleCrossover} />
          </Space>

          <Space size={6} wrap>
            <Tooltip title={t.controls.trainConfigTitle}>
              <Button
                size="small"
                icon={<SettingOutlined />}
                onClick={() => {
                  setRadialState(null);
                  setTrainConfigModalOpen(true);
                }}
              >
                {t.actions.trainConfigBtn}
              </Button>
            </Tooltip>
            <Button
              size="small"
              type="primary"
              icon={<UnorderedListOutlined />}
              onClick={() => {
                setRadialState(null);
                setObstaclesModalOpen(true);
              }}
            >
              {t.actions.obstaclesBtn}
            </Button>
            {sim.obstacles.length > 0 && (
              <Button size="small" danger icon={<ClearOutlined />} onClick={onClearAllObstacles}>
                {t.actions.clearObstacle}
              </Button>
            )}
          </Space>
        </Flex>
      }
    >
      {sim.trackMode === 'straight' ? (
        <div
          style={{
            borderRadius: token.borderRadius,
            border: `1px solid ${token.colorBorderSecondary}`,
            background: palette.canvasBg,
            overflowX: 'auto',
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${STRAIGHT_SVG_W} ${STRAIGHT_SVG_H}`}
            style={{
              width: '100%',
              minWidth: 960,
              height: 'auto',
              display: 'block',
              cursor: dragState?.hasDragged ? 'grabbing' : 'crosshair',
              userSelect: 'none',
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
          >
            {renderStraightTrackSvgContent()}
          </svg>
        </div>
      ) : (
        <Row gutter={[12, 12]} align="stretch">
          <Col xs={24} lg={13}>
            <div
              style={{
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                borderRadius: token.borderRadius,
                border: `1px solid ${token.colorBorderSecondary}`,
                background: palette.canvasBg,
                overflow: 'hidden',
              }}
            >
              <svg
                ref={svgRef}
                viewBox={`0 0 ${LOOP_SVG_W} ${LOOP_SVG_H}`}
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  cursor: dragState?.hasDragged ? 'grabbing' : 'crosshair',
                  userSelect: 'none',
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
              >
                {renderCurvedLoopSvgContent()}
              </svg>
            </div>
          </Col>

          <Col xs={24} lg={11}>
            <div
              style={{
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                borderRadius: token.borderRadius,
                border: `1px solid ${token.colorBorderSecondary}`,
                background: palette.canvasBg,
                overflow: 'hidden',
              }}
            >
              <svg
                viewBox={`0 0 ${PROF_SVG_W} ${PROF_SVG_H}`}
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  userSelect: 'none',
                }}
              >
                {renderMountainProfileSvgContent()}
              </svg>
            </div>
          </Col>
        </Row>
      )}

      <Flex justify="space-between" align="center" wrap="wrap" gap={10} style={{ marginTop: 10 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          <InfoCircleOutlined style={{ color: token.colorPrimary, marginRight: 6 }} />
          {t.controls.clickTrackHint}
        </Typography.Text>

        <Space size={[14, 6]} wrap>
          <Tag style={{ margin: 0 }}>
            {sim.trainTrack === 1 ? t.controls.track1Name : t.controls.track2Name}
          </Tag>

          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t.metrics.trainPosM}:{' '}
            <Typography.Text strong className="hsr-tabular">
              {sim.trainPositionM.toFixed(1)} m
            </Typography.Text>
          </Typography.Text>

          {sim.trackMode === 'curve' && (
            <>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                Cao độ / Dốc:{' '}
                <Typography.Text strong className="hsr-tabular">
                  {`${evaluation.en13803.elevationM.toFixed(1)} m (${evaluation.en13803.gradePermille >= 0 ? '+' : ''}${evaluation.en13803.gradePermille.toFixed(1)}‰)`}
                </Typography.Text>
              </Typography.Text>

              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                EN 13803:{' '}
                <Typography.Text strong className="hsr-tabular">
                  {evaluation.en13803.radiusM !== null
                    ? `R ${Math.round(evaluation.en13803.radiusM)} m · D ${Math.round(evaluation.en13803.appliedCantMm)} mm · I ${evaluation.en13803.cantDeficiencyMm.toFixed(0)}/${evaluation.en13803.cantDeficiencyLimitMm} mm`
                    : 'Đoạn thẳng · V ≤ 350 km/h'}
                </Typography.Text>
              </Typography.Text>
            </>
          )}

          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t.metrics.obstaclePosM}:{' '}
            <Typography.Text strong className="hsr-tabular">
              {evaluation.nearestObstacle
                ? `${evaluation.nearestObstacle.positionM.toFixed(1)} m`
                : sim.obstacles.length > 0
                ? `${sim.obstacles.length} vật cản`
                : '-'}
            </Typography.Text>
          </Typography.Text>
        </Space>
      </Flex>

      <Modal
        centered
        width={480}
        destroyOnHidden
        open={obstaclesModalOpen}
        onCancel={() => setObstaclesModalOpen(false)}
        title={
          <Space size={8}>
            <span>{t.controls.obstacleSwitch}</span>
            <Tag className="hsr-tabular" style={{ margin: 0 }}>
              {sim.obstacles.length}
            </Tag>
          </Space>
        }
        styles={{
          container: {
            boxShadow: 'none',
            border: `1px solid ${token.colorBorder}`,
          },
        }}
        footer={[
          <Button key="close" type="primary" onClick={() => setObstaclesModalOpen(false)}>
            {t.curve.closeBtn}
          </Button>,
        ]}
      >
        <Flex vertical gap={12} style={{ paddingTop: 4 }}>
          <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t.controls.clickTrackHint}
            </Typography.Text>
            {sim.obstacles.length > 0 && (
              <Button size="small" danger icon={<ClearOutlined />} onClick={onClearAllObstacles}>
                {t.actions.clearObstacle}
              </Button>
            )}
          </Flex>

          {sim.obstacles.length === 0 ? (
            <Card size="small" style={{ background: token.colorBgLayout, boxShadow: 'none' }}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t.controls.noObstaclesHint}
              </Typography.Text>
            </Card>
          ) : (
            <Flex gap={8} wrap="wrap">
              {sim.obstacles.map((obs, idx) => {
                const isSelected = selectedObstacleId === obs.id;
                const trackLabel =
                  obs.track === 'both'
                    ? t.controls.trackBothName
                    : obs.track === 1
                    ? t.controls.track1Name
                    : t.controls.track2Name;
                return (
                  <Tag
                    key={obs.id}
                    onClick={() => onSelectObstacle(obs.id)}
                    color={isSelected ? undefined : 'default'}
                    style={{
                      cursor: 'pointer',
                      padding: '4px 10px',
                      margin: 0,
                      fontSize: 12.5,
                      ...(isSelected
                        ? {
                            color: token.colorPrimary,
                            background: token.colorPrimaryBg,
                            borderColor: token.colorPrimaryBorder,
                          }
                        : {}),
                    }}
                  >
                    {`#${idx + 1}. ${trackLabel}. ${obs.positionM.toFixed(1)} m · ${t.obstacleTypes[obs.type]}`}
                  </Tag>
                );
              })}
            </Flex>
          )}
        </Flex>
      </Modal>

      <Modal
        centered
        width={460}
        destroyOnHidden
        open={trainConfigModalOpen}
        onCancel={() => setTrainConfigModalOpen(false)}
        title={t.controls.trainConfigTitle}
        styles={{
          container: {
            boxShadow: 'none',
            border: `1px solid ${token.colorBorder}`,
          },
        }}
        footer={[
          <Button key="close" type="primary" onClick={() => setTrainConfigModalOpen(false)}>
            {t.curve.closeBtn}
          </Button>,
        ]}
      >
        <Flex vertical gap={16} style={{ paddingTop: 6 }}>
          <div>
            <Flex justify="space-between" align="center" wrap="wrap" gap={6} style={{ marginBottom: 4 }}>
              <Typography.Text>{t.controls.trainSpeedTarget}</Typography.Text>
              <Space size={4}>
                {[160, 250, 300, 350].map((preset) => (
                  <Button
                    key={preset}
                    size="small"
                    type={sim.targetSpeedKmh === preset ? 'primary' : 'default'}
                    onClick={() => onSpeedChange(preset)}
                    className="hsr-tabular"
                  >
                    {preset}
                  </Button>
                ))}
              </Space>
            </Flex>
            <Slider
              min={0}
              max={350}
              step={5}
              value={sim.targetSpeedKmh}
              onChange={onSpeedChange}
              marks={SPEED_MARKS}
              tooltip={SLIDER_TOOLTIP_DISABLED}
            />
          </div>

          <div>
            <Flex justify="space-between" align="center" style={{ marginBottom: 4 }}>
              <Typography.Text>{t.controls.trainPosManual}</Typography.Text>
              <Typography.Text strong className="hsr-tabular" style={{ color: token.colorPrimary }}>
                {sim.trainPositionM.toFixed(1)} / {MODEL_LENGTH_M} m
              </Typography.Text>
            </Flex>
            <Slider
              min={0}
              max={MODEL_LENGTH_M}
              step={5}
              value={sim.trainPositionM}
              onChange={onTrainPosChange}
              marks={sim.trackMode === 'straight' ? STRAIGHT_POS_MARKS : TRAIN_POS_MARKS}
              tooltip={SLIDER_TOOLTIP_DISABLED}
            />
          </div>
        </Flex>
      </Modal>

      <ObstacleRadialMenu
        target={activeRadialTarget}
        isDark={isDark}
        t={t}
        onSelectType={(obstacleId: string, type: ObstacleType) =>
          onUpdateObstacle(obstacleId, { type })
        }
        onDelete={onRemoveObstacle}
        onClosed={() => setRadialState(null)}
      />
    </Card>
  );
};
