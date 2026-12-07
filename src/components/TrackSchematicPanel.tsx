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
  Flex,
  Modal,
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
} from '../types/signalling';

interface TrackSchematicPanelProps {
  t: TranslationPack;
  isDark: boolean;
  sim: SimulationState;
  evaluation: SignallingEvaluation;
  selectedObstacleId: string | null;
  onSelectObstacle: (id: string) => void;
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
const SVG_W = 1600;
const SVG_H = 704;
const SLIDER_TOOLTIP_DISABLED = {
  open: false,
  formatter: null,
};
const SPEED_MARKS = { 0: '0', 150: '150', 300: '300', 350: '350' };
const TRAIN_POS_MARKS = {
  0: '0',
  390: 'Ghi',
  1700: 'Đỉnh đèo',
  3000: '3000 m',
};

// Khu vực bình đồ vòng lặp 3000 m (tỉ lệ đồng nhất X/Y để giữ đúng bán kính cong EN 13803)
const PLAN_CENTER_X = SVG_W / 2;
const PLAN_TOP = 52;
const PLAN_BOTTOM = 412;
const PLAN_MAX_W = 1120;
const PLAN_MAX_H = PLAN_BOTTOM - PLAN_TOP;
const PLAN_SCALE = Math.min(
  PLAN_MAX_W / Math.max(1, ALIGNMENT_BOUNDS.widthM),
  PLAN_MAX_H / Math.max(1, ALIGNMENT_BOUNDS.heightM)
);
const PLAN_MID_X_M = (ALIGNMENT_BOUNDS.minX + ALIGNMENT_BOUNDS.maxX) / 2;
const PLAN_MID_Y_M = (ALIGNMENT_BOUNDS.minY + ALIGNMENT_BOUNDS.maxY) / 2;
const PLAN_CENTER_Y = (PLAN_TOP + PLAN_BOTTOM) / 2;
const RAIL_HALF_GAP_PX = 14;

// Khu vực trắc dọc đồi núi & thước lý trình (phía dưới bình đồ)
const PROF_LEFT_X = 96;
const PROF_RIGHT_X = 1504;
const PROF_SPAN_PX = PROF_RIGHT_X - PROF_LEFT_X;
const PROF_BASE_Y = 634;
const PROF_TOP_Y = 534;
const PROF_ELEV_MAX_M = Math.max(25, Math.ceil(ALIGNMENT_BOUNDS.maxElevationM + 2));

function trackOffsetPx(track: TrackId): number {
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
  // nx = sin(heading), -ny = cos(heading) hướng ra ngoài vòng lặp trên SVG Y-xuống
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

function clientToLoopCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  preserveBoth = false
): { m: number; track: ObstacleTrack; svgX: number; svgY: number; minDistPx: number } {
  const rect = svg.getBoundingClientRect();
  const svgX = ((clientX - rect.left) / rect.width) * SVG_W;
  const svgY = ((clientY - rect.top) / rect.height) * SVG_H;

  // Nếu người dùng bấm trong vùng bình đồ vòng lặp, tìm điểm đường tim gần nhất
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

  // Tinh chỉnh bước 1 m quanh ứng viên gần nhất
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

  if (preserveBoth) {
    return {
      m: refinedS,
      track: 'both',
      svgX,
      svgY,
      minDistPx: Math.sqrt(refinedDistSq),
    };
  }

  const track: ObstacleTrack =
    Math.abs(signedNormalPx) <= 4.5
      ? 'both'
      : signedNormalPx < 0
      ? 1
      : 2;

  return {
    m: refinedS,
    track,
    svgX,
    svgY,
    minDistPx: Math.sqrt(refinedDistSq),
  };
}

function findHitObstacleOnLoop(
  obstacles: ObstacleItem[],
  svgX: number,
  svgY: number
): ObstacleItem | null {
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const obs = obstacles[i];
    const offset =
      obs.track === 'both' ? 0 : trackOffsetPx(obs.track as TrackId);
    const p = loopPointAt(obs.positionM, offset);
    const dist = Math.hypot(svgX - p.x, svgY - p.y);
    if (dist <= (obs.track === 'both' ? 24 : 20)) {
      return obs;
    }
  }
  return null;
}

export const TrackSchematicPanel: React.FC<TrackSchematicPanelProps> = ({
  t,
  isDark,
  sim,
  evaluation,
  selectedObstacleId,
  onSelectObstacle,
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
  const [dragState, setDragState] = useState<{
    id: string;
    preserveBoth: boolean;
    startX: number;
    startY: number;
    hasDragged: boolean;
  } | null>(null);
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

  // Dữ liệu hình học tĩnh của toàn tuyến vòng lặp 3000 m (chỉ tính một lần)
  const staticGeometry = useMemo(() => {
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
        r1Points: buildLoopPolylinePoints(startM, endM, trackOffsetPx(1), 15),
        r2Points: buildLoopPolylinePoints(startM, endM, trackOffsetPx(2), 15),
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
      const pOuter = loopPointAt(midM, RAIL_HALF_GAP_PX + 64);
      return {
        ...c,
        midM,
        lx: pOuter.x,
        ly: pOuter.y,
        arcPoints: buildLoopPolylinePoints(c.startM, c.endM, 0, 12),
      };
    });

    const swStart1 = loopPointAt(CROSSOVER_START_M, trackOffsetPx(1));
    const swEnd1 = loopPointAt(CROSSOVER_END_M, trackOffsetPx(1));
    const swStart2 = loopPointAt(CROSSOVER_START_M, trackOffsetPx(2));
    const swEnd2 = loopPointAt(CROSSOVER_END_M, trackOffsetPx(2));
    const swBadge = loopPointAt((CROSSOVER_START_M + CROSSOVER_END_M) / 2, RAIL_HALF_GAP_PX + 24);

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

  const crossover = getCrossoverGeometry(
    sim.trainTrack,
    sim.trainPositionM,
    sim.crossoverClosed
  );

  const offsetFrom = trackOffsetPx(crossover.fromTrack);
  const offsetTo = trackOffsetPx(crossover.toTrack);
  const currentTrainOffset = offsetFrom + crossover.progress * (offsetTo - offsetFrom);

  const trainPt = loopPointAt(sim.trainPositionM, currentTrainOffset);
  const switchAngleAdjustDeg = crossover.inSwitch
    ? (Math.atan2(offsetTo - offsetFrom, CROSSOVER_END_M - CROSSOVER_START_M) * 180) /
      Math.PI
    : 0;
  const trainHeadingSvgDeg = trainPt.headingSvgDeg + switchAngleAdjustDeg;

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
      absM
    );
    if (
      sim.crossoverClosed &&
      sim.trainPositionM < CROSSOVER_END_M &&
      absM >= CROSSOVER_START_M &&
      absM <= CROSSOVER_END_M
    ) {
      const prog = (absM - CROSSOVER_START_M) / (CROSSOVER_END_M - CROSSOVER_START_M);
      const fromOff = trackOffsetPx(crossover.fromTrack);
      const toOff = trackOffsetPx(crossover.toTrack);
      return fromOff + prog * (toOff - fromOff);
    }
    return trackOffsetPx(expected);
  };

  const warningPolygon =
    sim.currentSpeedKmh > 2 && warningDurationM > 2
      ? buildCurvedBandPolygon(
          sim.trainPositionM,
          warningDurationM,
          6.5,
          envelopeOffsetAtDelta
        )
      : null;

  const dangerPolygon =
    sim.currentSpeedKmh > 2 && dangerDurationM > 2
      ? buildCurvedBandPolygon(
          sim.trainPositionM,
          dangerDurationM,
          4.5,
          envelopeOffsetAtDelta
        )
      : null;

  const nearestDistBlocksAhead =
    evaluation.nearestObstacle && evaluation.distanceToObstacleM !== null
      ? Math.ceil(evaluation.distanceToObstacleM / BLOCK_LENGTH_M)
      : 99;

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const coords = clientToLoopCoords(svgRef.current, e.clientX, e.clientY);
    const hit = findHitObstacleOnLoop(sim.obstacles, coords.svgX, coords.svgY);

    if (hit) {
      e.currentTarget.setPointerCapture(e.pointerId);
      onSelectObstacle(hit.id);
      setDragState({
        id: hit.id,
        preserveBoth: hit.track === 'both',
        startX: e.clientX,
        startY: e.clientY,
        hasDragged: false,
      });
    } else if (radialState) {
      setRadialState(null);
    } else if (coords.minDistPx <= 42) {
      onAddObstacle(coords.track, coords.m);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState || !svgRef.current) return;
    if (!dragState.hasDragged) {
      const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      if (dist <= 5) return;
      if (radialState) setRadialState(null);
      setDragState((prev) => (prev ? { ...prev, hasDragged: true } : prev));
    }
    const coords = clientToLoopCoords(
      svgRef.current,
      e.clientX,
      e.clientY,
      dragState.preserveBoth
    );
    onMoveObstacle(dragState.id, coords.track, coords.m);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    if (!dragState.hasDragged && svgRef.current) {
      const obs = sim.obstacles.find((o) => o.id === dragState.id);
      if (obs) {
        const rect = svgRef.current.getBoundingClientRect();
        const offset =
          obs.track === 'both' ? 0 : trackOffsetPx(obs.track as TrackId);
        const pt = loopPointAt(obs.positionM, offset);
        radialSeqRef.current += 1;
        setRadialState({
          seq: radialSeqRef.current,
          obstacleId: obs.id,
          x: rect.left + (pt.x / SVG_W) * rect.width,
          y: rect.top + (pt.y / SVG_H) * rect.height,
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

  const summitPt = loopPointAt(1700, 0);
  const startPt = loopPointAt(18, -RAIL_HALF_GAP_PX - 22);
  const profTrainX = profMToX(sim.trainPositionM);
  const profTrainY = elevToY(evaluation.en13803.elevationM);

  return (
    <Card
      className="hsr-card-wrap-head"
      title={
        <Space size={10} wrap>
          <Space size={8}>
            <AimOutlined style={{ color: token.colorPrimary }} />
            <span>{t.trackSchematicTitle}</span>
          </Space>
          <Tooltip title={t.controls.trainTrackLabel}>
            <Segmented<TrackId>
              size="small"
              aria-label={t.controls.trainTrackLabel}
              value={sim.trainTrack}
              onChange={onTrainTrackChange}
              options={[
                { label: t.controls.track1Name, value: 1 },
                { label: t.controls.track2Name, value: 2 },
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
            <Switch
              size="small"
              checked={sim.crossoverClosed}
              onChange={onToggleCrossover}
            />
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
              <Button
                size="small"
                danger
                icon={<ClearOutlined />}
                onClick={onClearAllObstacles}
              >
                {t.actions.clearObstacle}
              </Button>
            )}
          </Space>
        </Flex>
      }
    >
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
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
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
          {/* Hình bóng địa hình đồi núi phía sau phần dốc & đỉnh đèo trên bình đồ */}
          <g opacity={0.85}>
            <path
              d={`M ${summitPt.x - 245},${summitPt.y + 72} L ${summitPt.x - 140},${summitPt.y - 24} L ${summitPt.x - 45},${summitPt.y + 18} L ${summitPt.x + 25},${summitPt.y - 36} L ${summitPt.x + 165},${summitPt.y + 62}`}
              fill="none"
              stroke={palette.mountainOutline}
              strokeWidth={1.6}
              strokeDasharray="6 4"
            />
            <polygon
              points={`${summitPt.x + 25},${summitPt.y - 36} ${summitPt.x + 12},${summitPt.y - 20} ${summitPt.x + 38},${summitPt.y - 18}`}
              fill={palette.mountainOutline}
            />
          </g>

          {/* Vùng đánh dấu các đường cong theo EN 13803:2017 trên mặt bằng */}
          {staticGeometry.curveMarkers.map((curve) => (
            <g key={curve.id}>
              <polyline
                points={curve.arcPoints}
                fill="none"
                stroke={token.colorPrimary}
                strokeOpacity={0.14}
                strokeWidth={34}
                strokeLinecap="round"
              />
            </g>
          ))}

          {/* Ranh giới 20 phân đoạn khối Đ1..Đ20 và thẻ nhãn vòng ngoài */}
          {staticGeometry.blocks.map((blk) => {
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
                  <rect
                    width={34}
                    height={17}
                    rx={token.borderRadiusSM}
                    fill={boxFill}
                    stroke={borderCol}
                    strokeWidth={1}
                  />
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

          {/* Tà vẹt vuông góc với đường tim trên toàn vòng lặp */}
          {staticGeometry.sleepers.map((sl) => (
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

          {/* Ray 01 (trong) và Ray 02 (ngoài) theo 20 đoạn khối cong mượt khép vòng */}
          {([1, 2] as TrackId[]).map((trackId) =>
            staticGeometry.blocks.map((blk) => {
              const segMidM = blk.midM;
              const points = trackId === 1 ? blk.r1Points : blk.r2Points;

              const projectedOnThisTrack =
                getProjectedTrackAt(
                  sim.trainTrack,
                  sim.trainPositionM,
                  sim.crossoverClosed,
                  segMidM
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
                stroke =
                  evaluation.aspect === 'risk'
                    ? token.colorWarning
                    : palette.railCleared;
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

          {/* Vùng giám sát khoảng cách hãm cong theo tuyến vòng lặp */}
          {warningPolygon && (
            <polygon
              points={warningPolygon}
              fill={token.colorWarning}
              fillOpacity={0.2}
            />
          )}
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

          {/* Ghi chuyển ray tương tác tại đoạn thẳng đồng bằng (330 – 450 m) */}
          <g
            style={{ cursor: 'pointer' }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onToggleCrossover(!sim.crossoverClosed);
            }}
          >
            <rect
              x={staticGeometry.swStart1.x - 10}
              y={staticGeometry.swStart1.y - 8}
              width={staticGeometry.swEnd1.x - staticGeometry.swStart1.x + 20}
              height={RAIL_HALF_GAP_PX * 2 + 16}
              fill="transparent"
            />
            <line
              x1={staticGeometry.swStart1.x}
              y1={staticGeometry.swStart1.y}
              x2={staticGeometry.swEnd2.x}
              y2={staticGeometry.swEnd2.y}
              stroke={
                sim.crossoverClosed && crossover.fromTrack === 1
                  ? token.colorPrimary
                  : palette.railIdle
              }
              strokeWidth={
                sim.crossoverClosed && crossover.fromTrack === 1 ? 4.2 : 1.8
              }
              strokeDasharray={
                sim.crossoverClosed && crossover.fromTrack === 1 ? undefined : '5 4'
              }
            />
            <line
              x1={staticGeometry.swStart2.x}
              y1={staticGeometry.swStart2.y}
              x2={staticGeometry.swEnd1.x}
              y2={staticGeometry.swEnd1.y}
              stroke={
                sim.crossoverClosed && crossover.fromTrack === 2
                  ? token.colorPrimary
                  : palette.railIdle
              }
              strokeWidth={
                sim.crossoverClosed && crossover.fromTrack === 2 ? 4.2 : 1.8
              }
              strokeDasharray={
                sim.crossoverClosed && crossover.fromTrack === 2 ? undefined : '5 4'
              }
            />
            <g transform={`translate(${staticGeometry.swBadge.x - 42}, ${staticGeometry.swBadge.y})`}>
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
                {sim.crossoverClosed
                  ? t.controls.crossoverActive
                  : t.controls.crossoverStraight}
              </text>
            </g>
          </g>

          {/* Cột mô tả thông số 3 đường cong EN 13803:2017 đặt gọn hai bên lề kèm đường dẫn */}
          {staticGeometry.curveMarkers.map((curve, idx) => {
            const bx = idx === 2 ? 56 : 1296;
            const by = idx === 1 ? 76 : idx === 0 ? 252 : 190;
            const bw = 228;
            const anchor = loopPointAt(curve.midM, RAIL_HALF_GAP_PX + 2);
            const lineStartX = idx === 2 ? bx + bw : bx;
            const lineStartY = by + 20;
            return (
              <g key={`card-${curve.id}`}>
                <line
                  x1={lineStartX}
                  y1={lineStartY}
                  x2={anchor.x}
                  y2={anchor.y}
                  stroke={token.colorPrimary}
                  strokeOpacity={0.35}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <circle cx={anchor.x} cy={anchor.y} r={3} fill={token.colorPrimary} fillOpacity={0.55} />
                <g transform={`translate(${bx}, ${by})`}>
                  <rect
                    width={bw}
                    height={40}
                    rx={6}
                    fill={palette.calloutBg}
                    fillOpacity={0.96}
                    stroke={token.colorBorderSecondary}
                    strokeWidth={1}
                  />
                  <text
                    x={10}
                    y={16}
                    fill={token.colorText}
                    fontSize={10.5}
                    fontFamily={FONT}
                    fontWeight={700}
                  >
                    {`${curve.name} · R = ${curve.radiusM} m`}
                  </text>
                  <text
                    x={10}
                    y={31}
                    fill={token.colorPrimary}
                    fontSize={9.5}
                    fontFamily={FONT}
                    fontWeight={600}
                    className="hsr-tabular"
                  >
                    {`EN 13803: D=${curve.cantMm}mm · V≤${Math.round(curve.maxSpeedKmh)} km/h`}
                  </text>
                </g>
              </g>
            );
          })}

          {/* Điểm xuất phát 0 m / 3000 m (gắn liền vòng lặp) */}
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
            <text
              x={0}
              y={11.5}
              textAnchor="middle"
              fill={token.colorPrimary}
              fontSize={9}
              fontFamily={FONT}
              fontWeight={700}
            >
              0 ≡ 3000 m
            </text>
          </g>

          {/* 5 cảm biến dọc vòng lặp */}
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
                <circle
                  cx={0}
                  cy={0}
                  r={2.2}
                  fill={triggered ? token.colorError : token.colorPrimary}
                />
                <text
                  x={0}
                  y={12}
                  textAnchor="middle"
                  fill={triggered ? token.colorError : token.colorTextSecondary}
                  fontSize={8.5}
                  fontFamily={FONT}
                  fontWeight={600}
                >
                  {sensor.id}
                </text>
              </g>
            );
          })}

          {/* 5 cột đèn tín hiệu S1..S5 tại Đ3, Đ7, Đ11, Đ15, Đ19 */}
          {SIGNAL_MASTS.map((mast, i) => {
            const mp = loopPointAt(mast.positionM, -RAIL_HALF_GAP_PX - 58);
            const sigAspect = evaluation.blockSignals[i] ?? 'safe';
            return (
              <g key={mast.id} transform={`translate(${mp.x}, ${mp.y - 14})`}>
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
                <circle
                  cx={0}
                  cy={5}
                  r={2.5}
                  fill={sigAspect === 'danger' ? token.colorError : '#4b5563'}
                />
                <circle
                  cx={0}
                  cy={13.5}
                  r={2.5}
                  fill={sigAspect === 'risk' ? token.colorWarning : '#4b5563'}
                />
                <circle
                  cx={0}
                  cy={22}
                  r={2.5}
                  fill={sigAspect === 'safe' ? token.colorSuccess : '#4b5563'}
                />
                <text
                  x={9}
                  y={16.5}
                  fill={aspectColorMap[sigAspect]}
                  fontSize={9.5}
                  fontFamily={FONT}
                  fontWeight={700}
                >
                  {mast.id}
                </text>
              </g>
            );
          })}

          {/* Đoàn tàu tốc độ cao xoay theo góc tiếp tuyến của vòng lặp */}
          <g
            transform={`translate(${trainPt.x}, ${trainPt.y}) rotate(${trainHeadingSvgDeg}) translate(-44, -6.5)`}
          >
            <path
              d="M 2,1 L 34,1 Q 42,1 45,7.5 L 45,10.5 L 2,10.5 Q 0,10.5 0,8.5 L 0,3 Q 0,1 2,1 Z"
              fill={palette.trainBody}
              stroke={
                sim.brakeMode !== 'none'
                  ? token.colorError
                  : sim.decelSource === 'en13803_curve'
                  ? token.colorWarning
                  : palette.trainStroke
              }
              strokeWidth={1.3}
            />
            <path d="M 1,7.5 L 43,7.5 L 44.5,9.2 L 1,9.2 Z" fill={token.colorPrimary} />
            <path d="M 35,2 L 40,2 L 43,6 L 35,6 Z" fill="#334155" />
            {[5, 12, 19, 26].map((wx) => (
              <rect key={wx} x={wx} y={2.6} width={4.8} height={3} rx={0.8} fill="#475569" />
            ))}
            <circle
              cx={1.8}
              cy={5.5}
              r={1.5}
              fill={sim.brakeMode !== 'none' ? token.colorError : '#faad14'}
            />
          </g>

          {/* Nhãn tốc độ luôn giữ nằm ngang ngay trên đoàn tàu */}
          <g
            transform={`translate(${Math.max(8, Math.min(SVG_W - 84, trainPt.x - 36))}, ${Math.max(8, trainPt.y - 31)})`}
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

          {/* Tất cả vật cản đặt trên vòng lặp */}
          {sim.obstacles.map((obs, idx) => {
            const isDual = obs.track === 'both';
            const offset = isDual ? 0 : trackOffsetPx(obs.track as TrackId);
            const pt = loopPointAt(obs.positionM, offset);
            const onRoute = isObstacleOnProjectedRoute(sim, obs);
            const isSelected = obs.id === selectedObstacleId;
            const ringColor = isSelected
              ? token.colorPrimary
              : onRoute
              ? token.colorError
              : token.colorWarning;

            return (
              <g
                key={obs.id}
                transform={`translate(${pt.x}, ${pt.y})`}
                style={{ cursor: dragState?.hasDragged ? 'grabbing' : 'pointer' }}
              >
                {isDual ? (
                  <>
                    <rect
                      x={-14}
                      y={-RAIL_HALF_GAP_PX - 10}
                      width={28}
                      height={RAIL_HALF_GAP_PX * 2 + 20}
                      rx={7}
                      fill={token.colorError}
                      fillOpacity={0.16}
                      stroke={ringColor}
                      strokeWidth={isSelected ? 2 : 1.4}
                      strokeDasharray={isSelected ? undefined : '4 2'}
                      transform={`rotate(${pt.headingSvgDeg})`}
                    />
                    {obs.type === 'tree' && (
                      <g transform={`rotate(${pt.headingSvgDeg})`}>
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
                        transform={`rotate(${pt.headingSvgDeg})`}
                      />
                    )}
                    {obs.type === 'bus' && (
                      <g transform={`rotate(${pt.headingSvgDeg})`}>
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
          })}

          {/* Trắc dọc Đồi núi & Biểu đồ Độ dốc (0 – 3000 m) */}
          <g transform="translate(0, 0)">
            <line
              x1={PROF_LEFT_X - 20}
              y1={486}
              x2={PROF_RIGHT_X + 20}
              y2={486}
              stroke={token.colorBorderSecondary}
              strokeWidth={1}
            />
            <text
              x={PROF_LEFT_X}
              y={506}
              fill={token.colorTextSecondary}
              fontSize={10.5}
              fontFamily={FONT}
              fontWeight={600}
            >
              Trắc dọc Đồi núi & Độ dốc tuyến (EN 13803:2017 · Mục 6.14–6.16)
            </text>

            {/* Vùng đường cong đánh dấu nền trên trắc dọc */}
            {CURVE_SUMMARIES.map((c) => (
              <g key={`prof-c-${c.id}`}>
                <rect
                  x={profMToX(c.startM)}
                  y={PROF_TOP_Y - 12}
                  width={profMToX(c.endM) - profMToX(c.startM)}
                  height={PROF_BASE_Y - PROF_TOP_Y + 12}
                  fill={token.colorPrimary}
                  fillOpacity={0.05}
                  stroke={token.colorPrimary}
                  strokeOpacity={0.18}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={(profMToX(c.startM) + profMToX(c.endM)) / 2}
                  y={PROF_TOP_Y - 1}
                  textAnchor="middle"
                  fill={token.colorTextTertiary}
                  fontSize={9}
                  fontFamily={FONT}
                  fontWeight={600}
                >
                  {`${c.name} (R${c.radiusM})`}
                </text>
              </g>
            ))}

            {/* Khối địa hình đồi núi */}
            <path d={staticGeometry.elevationPath} fill={palette.hillFill} />
            <path
              d={staticGeometry.elevationLine}
              fill="none"
              stroke={palette.hillStroke}
              strokeWidth={2.2}
            />

            {/* Chú thích độ dốc dọc */}
            <text
              x={profMToX(350)}
              y={PROF_BASE_Y - 7}
              textAnchor="middle"
              fill={token.colorTextSecondary}
              fontSize={9.5}
              fontFamily={FONT}
            >
              Bằng phẳng 0‰
            </text>
            <text
              x={profMToX(1170)}
              y={elevToY(11.4) - 8}
              textAnchor="middle"
              fill={token.colorWarning}
              fontSize={9.5}
              fontFamily={FONT}
              fontWeight={600}
            >
              Lên đồi +30‰ (Rv 6000m)
            </text>
            <text
              x={profMToX(1700)}
              y={elevToY(23.7) + 17}
              textAnchor="middle"
              fill={token.colorPrimary}
              fontSize={9.5}
              fontFamily={FONT}
              fontWeight={700}
            >
              Đỉnh đèo +23.7 m (Rv 8000 m)
            </text>
            <text
              x={profMToX(2230)}
              y={elevToY(11.4) - 8}
              textAnchor="middle"
              fill={token.colorError}
              fontSize={9.5}
              fontFamily={FONT}
              fontWeight={600}
            >
              Xuống dốc -30‰
            </text>

            {/* Thước lý trình 0 – 3000 m */}
            <line
              x1={PROF_LEFT_X}
              y1={PROF_BASE_Y}
              x2={PROF_RIGHT_X}
              y2={PROF_BASE_Y}
              stroke={token.colorBorder}
              strokeWidth={1.4}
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
                    y2={PROF_BASE_Y + 4}
                    stroke={major ? token.colorTextSecondary : token.colorBorder}
                    strokeWidth={1.2}
                  />
                  {major && (
                    <text
                      x={x}
                      y={PROF_BASE_Y + 17}
                      textAnchor="middle"
                      fill={token.colorTextSecondary}
                      fontSize={10}
                      fontFamily={FONT}
                      className="hsr-tabular"
                    >
                      {m} m
                    </text>
                  )}
                </g>
              );
            })}

            {/* Pin vị trí vật cản & vị trí tàu trên trắc dọc */}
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
                    strokeDasharray="2 2"
                    strokeWidth={1}
                  />
                  <circle cx={ox} cy={oy} r={4} fill={token.colorError} />
                </g>
              );
            })}

            <line
              x1={profTrainX}
              y1={profTrainY}
              x2={profTrainX}
              y2={PROF_BASE_Y}
              stroke={token.colorPrimary}
              strokeWidth={1.4}
            />
            <circle
              cx={profTrainX}
              cy={profTrainY}
              r={5.5}
              fill={token.colorPrimary}
              stroke={palette.calloutBg}
              strokeWidth={1.8}
            />

            <text
              x={SVG_W / 2}
              y={PROF_BASE_Y + 38}
              textAnchor="middle"
              fill={token.colorText}
              fontSize={11.5}
              fontFamily={FONT}
              fontWeight={600}
            >
              {`${t.modelAndTrackCaption}. ${t.recommendedScaleNote}`}
            </text>
          </g>
        </svg>
      </div>

      {/* Thanh tóm tắt hình học EN 13803:2017 tức thời & hướng dẫn thao tác */}
      <Flex
        justify="space-between"
        align="center"
        wrap="wrap"
        gap={10}
        style={{ marginTop: 10 }}
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          <InfoCircleOutlined style={{ color: token.colorPrimary, marginRight: 6 }} />
          {t.controls.clickTrackHint}
        </Typography.Text>

        <Space size={[14, 6]} wrap>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t.metrics.trainPosM}:{' '}
            <Typography.Text strong className="hsr-tabular">
              {sim.trainPositionM.toFixed(1)} m
            </Typography.Text>
          </Typography.Text>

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
              <Button
                size="small"
                danger
                icon={<ClearOutlined />}
                onClick={onClearAllObstacles}
              >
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
              marks={TRAIN_POS_MARKS}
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
