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
  CROSSOVER_END_CM,
  CROSSOVER_START_CM,
  getBlockIndexForCm,
  getCrossoverGeometry,
  getProjectedTrackAt,
  isObstacleOnProjectedRoute,
  MODEL_LENGTH_CM,
  SENSOR_NODES,
  SIGNAL_MASTS,
  TRAIN_LENGTH_CM,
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
  onTrainPosChange: (cm: number) => void;
  onAddObstacle: (track: ObstacleTrack, positionCm: number) => void;
  onMoveObstacle: (id: string, track: ObstacleTrack, positionCm: number) => void;
  onUpdateObstacle: (id: string, patch: Partial<Omit<ObstacleItem, 'id'>>) => void;
  onRemoveObstacle: (id: string) => void;
  onClearAllObstacles: () => void;
  onToggleCrossover: (closed: boolean) => void;
}

const FONT = "'Be Vietnam Pro', sans-serif";
const SVG_W = 1600;
const SVG_H = 276;
const SLIDER_TOOLTIP_DISABLED = {
  open: false,
  formatter: null,
};
const SPEED_MARKS = { 0: '0', 150: '150', 300: '300', 350: '350' };
const TRAIN_POS_MARKS = { 0: '0', 39: 'Ghi', 80: '80 cm' };
const TRACK_LEFT_X = 64;
const TRACK_RIGHT_X = 1544;
const TRACK_SPAN_PX = TRACK_RIGHT_X - TRACK_LEFT_X;
const TRACK_1_Y = 116;
const TRACK_2_Y = 168;

function cmToX(cm: number): number {
  const clamped = Math.max(0, Math.min(MODEL_LENGTH_CM, cm));
  return TRACK_LEFT_X + (clamped / MODEL_LENGTH_CM) * TRACK_SPAN_PX;
}

function trackToY(track: TrackId): number {
  return track === 1 ? TRACK_1_Y : TRACK_2_Y;
}

function clientToTrackCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  preserveBoth = false
): { cm: number; track: ObstacleTrack; svgY: number } {
  const rect = svg.getBoundingClientRect();
  const svgX = ((clientX - rect.left) / rect.width) * SVG_W;
  const svgY = ((clientY - rect.top) / rect.height) * SVG_H;
  const rawCm = ((svgX - TRACK_LEFT_X) / TRACK_SPAN_PX) * MODEL_LENGTH_CM;
  const cm = Math.round(Math.max(2, Math.min(MODEL_LENGTH_CM - 1, rawCm)) * 10) / 10;
  if (preserveBoth) {
    return { cm, track: 'both', svgY };
  }
  const track: ObstacleTrack =
    svgY >= TRACK_1_Y + 14 && svgY <= TRACK_2_Y - 14
      ? 'both'
      : svgY < (TRACK_1_Y + TRACK_2_Y) / 2
      ? 1
      : 2;
  return { cm, track, svgY };
}

function findHitObstacle(
  obstacles: ObstacleItem[],
  cm: number,
  svgY: number
): ObstacleItem | null {
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const obs = obstacles[i];
    if (Math.abs(obs.positionCm - cm) > 2.2) continue;
    if (obs.track === 'both') {
      if (svgY >= TRACK_1_Y - 18 && svgY <= TRACK_2_Y + 18) return obs;
    } else {
      const oy = trackToY(obs.track);
      if (Math.abs(svgY - oy) <= 20) return obs;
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
    sleeper: isDark ? '#1e293b' : '#cbd5e1',
    railIdle: isDark ? '#475569' : '#94a3b8',
    railCleared: isDark ? '#cbd5e1' : '#334155',
    blockBoxBg: isDark ? '#1e293b' : '#ffffff',
    calloutBg: isDark ? '#111827' : '#ffffff',
    signalBody: '#1f2937',
    signalBorder: '#4b5563',
    trainBody: '#ffffff',
    trainStroke: isDark ? token.colorPrimary : '#1e293b',
    obstacleTagBg: isDark ? '#2a1215' : '#fff2f0',
  };

  const crossover = getCrossoverGeometry(
    sim.trainTrack,
    sim.trainPositionCm,
    sim.crossoverClosed
  );

  const trainNoseX = cmToX(sim.trainPositionCm);
  const trainTailX = cmToX(Math.max(0, sim.trainPositionCm - TRAIN_LENGTH_CM));
  const trainWidthPx = Math.max(38, trainNoseX - trainTailX);

  const yFrom = trackToY(crossover.fromTrack);
  const yTo = trackToY(crossover.toTrack);
  const trainY = yFrom + crossover.progress * (yTo - yFrom);

  const switchDx = cmToX(CROSSOVER_END_CM) - cmToX(CROSSOVER_START_CM);
  const switchDy = yTo - yFrom;
  const trainAngleDeg = crossover.inSwitch
    ? (Math.atan2(switchDy, switchDx) * 180) / Math.PI
    : 0;

  const warningHorizonCm = Math.min(
    MODEL_LENGTH_CM,
    sim.trainPositionCm + evaluation.braking.warningHorizonCm
  );
  const dangerEnvelopeCm = Math.min(
    MODEL_LENGTH_CM,
    sim.trainPositionCm + evaluation.braking.dangerThresholdCm
  );

  const nearestObstacleBlockIndex = evaluation.nearestObstacle
    ? getBlockIndexForCm(evaluation.nearestObstacle.positionCm)
    : 99;

  const renderEnvelopeForSpan = (
    startCm: number,
    endCm: number,
    halfHeight: number,
    fill: string,
    fillOpacity: number,
    dashedStroke?: string
  ) => {
    if (endCm <= startCm) return null;

    const segments: React.ReactNode[] = [];

    if (!sim.crossoverClosed || sim.trainPositionCm >= CROSSOVER_END_CM) {
      const y = trackToY(sim.trainTrack);
      segments.push(
        <rect
          key={`env-${halfHeight}-straight`}
          x={cmToX(startCm)}
          y={y - halfHeight}
          width={cmToX(endCm) - cmToX(startCm)}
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

    const fromY = trackToY(crossover.fromTrack);
    const toY = trackToY(crossover.toTrack);

    const preEnd = Math.min(endCm, CROSSOVER_START_CM);
    if (preEnd > startCm) {
      segments.push(
        <rect
          key={`env-${halfHeight}-pre`}
          x={cmToX(startCm)}
          y={fromY - halfHeight}
          width={cmToX(preEnd) - cmToX(startCm)}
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

    const swStart = Math.max(startCm, CROSSOVER_START_CM);
    const swEnd = Math.min(endCm, CROSSOVER_END_CM);
    if (swEnd > swStart) {
      const t1 = (swStart - CROSSOVER_START_CM) / (CROSSOVER_END_CM - CROSSOVER_START_CM);
      const t2 = (swEnd - CROSSOVER_START_CM) / (CROSSOVER_END_CM - CROSSOVER_START_CM);
      const y1 = fromY + t1 * (toY - fromY);
      const y2 = fromY + t2 * (toY - fromY);
      const x1 = cmToX(swStart);
      const x2 = cmToX(swEnd);
      segments.push(
        <polygon
          key={`env-${halfHeight}-sw`}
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

    const postStart = Math.max(startCm, CROSSOVER_END_CM);
    if (endCm > postStart) {
      segments.push(
        <rect
          key={`env-${halfHeight}-post`}
          x={cmToX(postStart)}
          y={toY - halfHeight}
          width={cmToX(endCm) - cmToX(postStart)}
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

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const { cm, track, svgY } = clientToTrackCoords(svgRef.current, e.clientX, e.clientY);
    const hit = findHitObstacle(sim.obstacles, cm, svgY);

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
    } else {
      onAddObstacle(track, cm);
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
    const { cm, track } = clientToTrackCoords(
      svgRef.current,
      e.clientX,
      e.clientY,
      dragState.preserveBoth
    );
    onMoveObstacle(dragState.id, track, cm);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    if (!dragState.hasDragged && svgRef.current) {
      const obs = sim.obstacles.find((o) => o.id === dragState.id);
      if (obs) {
        const rect = svgRef.current.getBoundingClientRect();
        const ox = cmToX(obs.positionCm);
        const oy =
          obs.track === 'both'
            ? (TRACK_1_Y + TRACK_2_Y) / 2
            : trackToY(obs.track as TrackId);
        radialSeqRef.current += 1;
        setRadialState({
          seq: radialSeqRef.current,
          obstacleId: obs.id,
          x: rect.left + (ox / SVG_W) * rect.width,
          y: rect.top + (oy / SVG_H) * rect.height,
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
          {/* 16 phân đoạn đường ray */}
          {Array.from({ length: 16 }).map((_, idx) => {
            const x1 = cmToX(idx * 5);
            const x2 = cmToX((idx + 1) * 5);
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
              <g key={`bk-${idx}`}>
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
            x1={TRACK_RIGHT_X}
            y1={26}
            x2={TRACK_RIGHT_X}
            y2={182}
            stroke={palette.gridLine}
            strokeDasharray="3 5"
            strokeWidth={1}
          />

          {/* Tà vẹt */}
          {Array.from({ length: 161 }).map((_, step) => {
            const x = cmToX(step * 0.5);
            return (
              <g key={`sl-${step}`}>
                <line
                  x1={x}
                  y1={TRACK_1_Y - 5}
                  x2={x}
                  y2={TRACK_1_Y + 5}
                  stroke={palette.sleeper}
                  strokeWidth={step % 10 === 0 ? 1.8 : 1}
                />
                <line
                  x1={x}
                  y1={TRACK_2_Y - 5}
                  x2={x}
                  y2={TRACK_2_Y + 5}
                  stroke={palette.sleeper}
                  strokeWidth={step % 10 === 0 ? 1.8 : 1}
                />
              </g>
            );
          })}

          {/* Ray 01 và Ray 02 theo 16 phân đoạn & nhiều vật cản */}
          {([1, 2] as TrackId[]).map((trackId) =>
            Array.from({ length: 16 }).map((_, idx) => {
              const segStartCm = idx * 5;
              const segEndCm = (idx + 1) * 5;
              const segMidCm = (segStartCm + segEndCm) / 2;
              const x1 = cmToX(segStartCm);
              const x2 = cmToX(segEndCm);
              const y = trackToY(trackId);

              const projectedOnThisTrack =
                getProjectedTrackAt(
                  sim.trainTrack,
                  sim.trainPositionCm,
                  sim.crossoverClosed,
                  segMidCm
                ) === trackId;

              const isTrainBlock =
                evaluation.activeBlockIndex === idx &&
                (crossover.inSwitch
                  ? trackId === crossover.fromTrack || trackId === crossover.toTrack
                  : sim.trainTrack === trackId);

              const obsInSeg = sim.obstacles.filter(
                (obs) =>
                  (obs.track === 'both' || obs.track === trackId) &&
                  getBlockIndexForCm(obs.positionCm) === idx
              );
              const hasActiveObsInSeg = obsInSeg.some((obs) =>
                isObstacleOnProjectedRoute(sim, obs)
              );

              const isAheadCleared =
                projectedOnThisTrack &&
                idx > evaluation.activeBlockIndex &&
                idx < nearestObstacleBlockIndex;

              let stroke = palette.railIdle;
              let width = 3.5;

              if (obsInSeg.length > 0) {
                stroke = hasActiveObsInSeg ? token.colorError : token.colorWarning;
                width = 5;
              } else if (isTrainBlock) {
                stroke = token.colorPrimary;
                width = 5;
              } else if (isAheadCleared) {
                stroke =
                  evaluation.aspect === 'risk'
                    ? token.colorWarning
                    : palette.railCleared;
                width = 4;
              }

              return (
                <line
                  key={`t${trackId}-seg-${idx}`}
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

          {/* Ghi chuyển ray tương tác trực tiếp (35 - 43 cm) */}
          <g
            style={{ cursor: 'pointer' }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onToggleCrossover(!sim.crossoverClosed);
            }}
          >
            <rect
              x={cmToX(CROSSOVER_START_CM) - 10}
              y={TRACK_1_Y - 8}
              width={cmToX(CROSSOVER_END_CM) - cmToX(CROSSOVER_START_CM) + 20}
              height={TRACK_2_Y - TRACK_1_Y + 16}
              fill="transparent"
            />
            <line
              x1={cmToX(CROSSOVER_START_CM)}
              y1={TRACK_1_Y}
              x2={cmToX(CROSSOVER_END_CM)}
              y2={TRACK_2_Y}
              stroke={
                sim.crossoverClosed && crossover.fromTrack === 1
                  ? token.colorPrimary
                  : palette.railIdle
              }
              strokeWidth={
                sim.crossoverClosed && crossover.fromTrack === 1 ? 4.5 : 2
              }
              strokeDasharray={
                sim.crossoverClosed && crossover.fromTrack === 1 ? undefined : '5 4'
              }
            />
            <line
              x1={cmToX(CROSSOVER_START_CM)}
              y1={TRACK_2_Y}
              x2={cmToX(CROSSOVER_END_CM)}
              y2={TRACK_1_Y}
              stroke={
                sim.crossoverClosed && crossover.fromTrack === 2
                  ? token.colorPrimary
                  : palette.railIdle
              }
              strokeWidth={
                sim.crossoverClosed && crossover.fromTrack === 2 ? 4.5 : 2
              }
              strokeDasharray={
                sim.crossoverClosed && crossover.fromTrack === 2 ? undefined : '5 4'
              }
            />

            <g
              transform={`translate(${(cmToX(CROSSOVER_START_CM) + cmToX(CROSSOVER_END_CM)) / 2 - 44}, ${TRACK_2_Y + 8})`}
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
                {sim.crossoverClosed
                  ? t.controls.crossoverActive
                  : t.controls.crossoverStraight}
              </text>
            </g>
          </g>

          {/* Vùng giám sát khoảng cách hãm dọc theo tuyến chạy */}
          {sim.currentSpeedKmh > 2 &&
            renderEnvelopeForSpan(
              sim.trainPositionCm,
              warningHorizonCm,
              8,
              token.colorWarning,
              0.18
            )}
          {sim.currentSpeedKmh > 2 &&
            renderEnvelopeForSpan(
              sim.trainPositionCm,
              dangerEnvelopeCm,
              5.5,
              token.colorError,
              0.26,
              token.colorError
            )}

          {/* Các điểm cảm biến dọc ray */}
          {SENSOR_NODES.map((sensor) => {
            const sx = cmToX(sensor.positionCm);
            const triggered = evaluation.triggeredSensors.includes(sensor.label);
            return (
              <g key={sensor.id}>
                <circle
                  cx={sx}
                  cy={TRACK_2_Y + 32}
                  r={triggered ? 8.5 : 5}
                  fill={triggered ? token.colorErrorBg : token.colorPrimaryBg}
                  stroke={triggered ? token.colorError : token.colorPrimary}
                  strokeWidth={1.2}
                />
                <circle
                  cx={sx}
                  cy={TRACK_2_Y + 32}
                  r={2.5}
                  fill={triggered ? token.colorError : token.colorPrimary}
                />
                <text
                  x={sx}
                  y={TRACK_2_Y + 47}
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

          {/* 5 cột đèn tín hiệu S1..S5 tại Đ4, Đ7, Đ10, Đ13, Đ16 */}
          {SIGNAL_MASTS.map((mast, i) => {
            const sx = cmToX(mast.positionCm);
            const sigAspect = evaluation.blockSignals[i] ?? 'safe';
            return (
              <g key={mast.id} transform={`translate(${sx}, ${TRACK_1_Y - 62})`}>
                <rect
                  x={-6.5}
                  y={0}
                  width={13}
                  height={29}
                  rx={4}
                  fill={palette.signalBody}
                  stroke={palette.signalBorder}
                  strokeWidth={1}
                />
                <circle
                  cx={0}
                  cy={5.5}
                  r={2.8}
                  fill={sigAspect === 'danger' ? token.colorError : '#4b5563'}
                />
                <circle
                  cx={0}
                  cy={14.5}
                  r={2.8}
                  fill={sigAspect === 'risk' ? token.colorWarning : '#4b5563'}
                />
                <circle
                  cx={0}
                  cy={23.5}
                  r={2.8}
                  fill={sigAspect === 'safe' ? token.colorSuccess : '#4b5563'}
                />
                <text
                  x={10}
                  y={17.5}
                  fill={aspectColorMap[sigAspect]}
                  fontSize={10}
                  fontFamily={FONT}
                  fontWeight={700}
                >
                  {mast.id}
                </text>
              </g>
            );
          })}

          {/* Khoảng cách từ đầu tàu tới vật cản gần nhất trên tuyến chạy */}
          {evaluation.nearestObstacle &&
            evaluation.distanceToObstacleCm !== null &&
            cmToX(evaluation.nearestObstacle.positionCm) > trainNoseX + 12 && (
              <g>
                <line
                  x1={trainNoseX}
                  y1={46}
                  x2={cmToX(evaluation.nearestObstacle.positionCm)}
                  y2={46}
                  stroke={aspectColorMap[evaluation.aspect]}
                  strokeWidth={1.4}
                  strokeDasharray="4 3"
                />
                <line
                  x1={trainNoseX}
                  y1={41}
                  x2={trainNoseX}
                  y2={51}
                  stroke={aspectColorMap[evaluation.aspect]}
                  strokeWidth={1.4}
                />
                <line
                  x1={cmToX(evaluation.nearestObstacle.positionCm)}
                  y1={41}
                  x2={cmToX(evaluation.nearestObstacle.positionCm)}
                  y2={51}
                  stroke={aspectColorMap[evaluation.aspect]}
                  strokeWidth={1.4}
                />
                <rect
                  x={(trainNoseX + cmToX(evaluation.nearestObstacle.positionCm)) / 2 - 72}
                  y={29}
                  width={144}
                  height={18}
                  rx={4}
                  fill={palette.calloutBg}
                  stroke={aspectColorMap[evaluation.aspect]}
                  strokeWidth={1}
                />
                <text
                  x={(trainNoseX + cmToX(evaluation.nearestObstacle.positionCm)) / 2}
                  y={41.5}
                  textAnchor="middle"
                  fill={token.colorText}
                  fontSize={10}
                  fontFamily={FONT}
                  fontWeight={600}
                >
                  {`${Math.round(evaluation.distanceToObstacleM ?? 0).toLocaleString('vi-VN')} m (${evaluation.distanceToObstacleCm.toFixed(1)} cm)`}
                </text>
              </g>
            )}

          {/* Đoàn tàu tốc độ cao */}
          <g
            transform={`translate(${trainNoseX}, ${trainY}) rotate(${trainAngleDeg}) translate(${-trainWidthPx}, -11)`}
          >
            <path
              d={`M 2,1 L ${trainWidthPx - 12},1 Q ${trainWidthPx - 3},1 ${trainWidthPx},8.5 L ${trainWidthPx},11.5 L 2,11.5 Q 0,11.5 0,9.5 L 0,3 Q 0,1 2,1 Z`}
              fill={palette.trainBody}
              stroke={sim.brakeMode !== 'none' ? token.colorError : palette.trainStroke}
              strokeWidth={1.3}
            />
            <path
              d={`M 1,8.5 L ${trainWidthPx - 2},8.5 L ${trainWidthPx - 0.5},10 L 1,10 Z`}
              fill={token.colorPrimary}
            />
            <path
              d={`M ${trainWidthPx - 11},2.2 L ${trainWidthPx - 6},2.2 L ${trainWidthPx - 2.5},6.8 L ${trainWidthPx - 11},6.8 Z`}
              fill="#334155"
            />
            {[4, 11, 18, 25, 32].map((wx) =>
              wx + 5 < trainWidthPx - 13 ? (
                <rect
                  key={wx}
                  x={wx}
                  y={3}
                  width={5}
                  height={3.2}
                  rx={1}
                  fill="#475569"
                />
              ) : null
            )}
            <circle
              cx={1.5}
              cy={6.5}
              r={1.6}
              fill={sim.brakeMode !== 'none' ? token.colorError : '#faad14'}
            />
          </g>

          {/* Nhãn tốc độ đồng nhất kiểu Tag AntD luôn giữ nằm ngang phía trên tàu */}
          <g
            transform={`translate(${Math.max(6, Math.min(SVG_W - 76, trainNoseX - trainWidthPx / 2 - 35))}, ${trainY - 33})`}
          >
            <rect
              x={0}
              y={0}
              width={70}
              height={19}
              rx={token.borderRadiusSM}
              fill={sim.brakeMode !== 'none' ? token.colorErrorBg : token.colorPrimaryBg}
              stroke={sim.brakeMode !== 'none' ? token.colorErrorBorder : token.colorPrimaryBorder}
              strokeWidth={1}
            />
            <text
              x={35}
              y={13}
              textAnchor="middle"
              fill={sim.brakeMode !== 'none' ? token.colorError : token.colorPrimary}
              fontSize={10.5}
              fontFamily={FONT}
              fontWeight={500}
              className="hsr-tabular"
            >
              {`${Math.round(sim.currentSpeedKmh)} km/h`}
            </text>
          </g>

          {/* Tất cả các vật cản trên đường ray */}
          {sim.obstacles.map((obs, idx) => {
            const isDual = obs.track === 'both';
            const ox = cmToX(obs.positionCm);
            const oy = isDual ? (TRACK_1_Y + TRACK_2_Y) / 2 : trackToY(obs.track as TrackId);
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
                transform={`translate(${ox}, ${oy})`}
                style={{ cursor: dragState?.hasDragged ? 'grabbing' : 'pointer' }}
              >
                {isDual ? (
                  <>
                    <rect
                      x={-17}
                      y={-(TRACK_2_Y - TRACK_1_Y) / 2 - 14}
                      width={34}
                      height={TRACK_2_Y - TRACK_1_Y + 28}
                      rx={8}
                      fill={token.colorError}
                      fillOpacity={0.14}
                      stroke={ringColor}
                      strokeWidth={isSelected ? 2 : 1.4}
                      strokeDasharray={isSelected ? undefined : '4 2'}
                    />
                    {obs.type === 'tree' && (
                      <g>
                        <rect
                          x={-5}
                          y={-34}
                          width={10}
                          height={68}
                          rx={4}
                          fill="#854d0e"
                          stroke="#422006"
                          strokeWidth={1.3}
                        />
                        <circle cx={-8} cy={-22} r={8} fill="#22c55e" stroke="#15803d" strokeWidth={1.2} />
                        <circle cx={8} cy={-16} r={7.5} fill="#16a34a" stroke="#15803d" strokeWidth={1.2} />
                        <circle cx={0} cy={-29} r={8.5} fill="#22c55e" stroke="#15803d" strokeWidth={1.2} />
                        <circle cx={-6} cy={20} r={7} fill="#16a34a" stroke="#15803d" strokeWidth={1.2} />
                      </g>
                    )}
                    {obs.type === 'rock' && (
                      <polygon
                        points="-13,34 -11,-12 -4,-34 8,-31 14,4 11,35"
                        fill="#78716c"
                        stroke="#57534e"
                        strokeWidth={1.5}
                      />
                    )}
                    {obs.type === 'bus' && (
                      <g>
                        <rect
                          x={-11}
                          y={-34}
                          width={22}
                          height={68}
                          rx={4.5}
                          fill="#f59e0b"
                          stroke="#b45309"
                          strokeWidth={1.4}
                        />
                        <rect x={-8.5} y={-30} width={17} height={9} rx={2} fill="#e0f2fe" />
                        <rect x={-8.5} y={21} width={17} height={7} rx={2} fill="#e0f2fe" />
                        <rect
                          x={-6}
                          y={-14}
                          width={12}
                          height={9}
                          rx={1.5}
                          fill="#fde68a"
                          stroke="#d97706"
                          strokeWidth={0.9}
                        />
                        <rect
                          x={-6}
                          y={5}
                          width={12}
                          height={9}
                          rx={1.5}
                          fill="#fde68a"
                          stroke="#d97706"
                          strokeWidth={0.9}
                        />
                      </g>
                    )}
                    <g transform="translate(-56, -8)">
                      <rect
                        width={112}
                        height={17}
                        rx={4}
                        fill={palette.obstacleTagBg}
                        stroke={ringColor}
                        strokeWidth={1.1}
                      />
                      <text
                        x={56}
                        y={12}
                        textAnchor="middle"
                        fill={token.colorError}
                        fontSize={9.5}
                        fontFamily={FONT}
                        fontWeight={600}
                      >
                        {`#${idx + 1} (2 ray). ${obs.positionCm.toFixed(0)} cm`}
                      </text>
                    </g>
                  </>
                ) : (
                  <>
                    <circle
                      cx={0}
                      cy={0}
                      r={14}
                      fill={token.colorError}
                      fillOpacity={0.12}
                      stroke={ringColor}
                      strokeWidth={isSelected ? 2 : 1.2}
                      strokeDasharray={isSelected ? undefined : '3 2'}
                    />
                    {obs.type === 'tree' && (
                      <g>
                        <rect
                          x={-2}
                          y={4}
                          width={4}
                          height={6}
                          rx={1}
                          fill="#854d0e"
                          stroke="#422006"
                          strokeWidth={0.9}
                        />
                        <polygon
                          points="0,-11 -9,-1 -4,-1 -10,5 10,5 4,-1 9,-1"
                          fill="#22c55e"
                          stroke="#15803d"
                          strokeWidth={1.2}
                          strokeLinejoin="round"
                        />
                      </g>
                    )}
                    {obs.type === 'rock' && (
                      <polygon
                        points="-9,7 -6,-6 1,-9 9,-3 8,7"
                        fill="#78716c"
                        stroke="#57534e"
                        strokeWidth={1.3}
                      />
                    )}
                    {obs.type === 'bus' && (
                      <g>
                        <rect
                          x={-10}
                          y={-6}
                          width={20}
                          height={11}
                          rx={2.2}
                          fill="#f59e0b"
                          stroke="#b45309"
                          strokeWidth={1.2}
                        />
                        <rect x={-8} y={-4} width={4.5} height={3.8} rx={0.6} fill="#e0f2fe" />
                        <rect x={-2} y={-4} width={4.5} height={3.8} rx={0.6} fill="#e0f2fe" />
                        <rect x={4} y={-4} width={4} height={3.8} rx={0.6} fill="#e0f2fe" />
                        <circle
                          cx={-5.5}
                          cy={6.2}
                          r={2.1}
                          fill="#1f2937"
                          stroke="#e2e8f0"
                          strokeWidth={0.8}
                        />
                        <circle
                          cx={5.5}
                          cy={6.2}
                          r={2.1}
                          fill="#1f2937"
                          stroke="#e2e8f0"
                          strokeWidth={0.8}
                        />
                      </g>
                    )}

                    <g transform={`translate(-42, ${obs.track === 1 ? 13 : -29})`}>
                      <rect
                        width={84}
                        height={16}
                        rx={3.5}
                        fill={palette.obstacleTagBg}
                        stroke={ringColor}
                        strokeWidth={1}
                      />
                      <text
                        x={42}
                        y={11}
                        textAnchor="middle"
                        fill={onRoute ? token.colorError : token.colorWarning}
                        fontSize={9}
                        fontFamily={FONT}
                        fontWeight={600}
                      >
                        {`#${idx + 1}. ${obs.positionCm.toFixed(0)} cm`}
                      </text>
                    </g>
                  </>
                )}
              </g>
            );
          })}

          {/* Thước đo mô hình 80 cm */}
          <g transform="translate(0, 226)">
            <line
              x1={TRACK_LEFT_X}
              y1={12}
              x2={TRACK_RIGHT_X}
              y2={12}
              stroke={token.colorBorder}
              strokeWidth={1.4}
            />
            <line
              x1={TRACK_LEFT_X}
              y1={7}
              x2={TRACK_LEFT_X}
              y2={17}
              stroke={token.colorTextSecondary}
              strokeWidth={1.8}
            />
            <line
              x1={TRACK_RIGHT_X}
              y1={7}
              x2={TRACK_RIGHT_X}
              y2={17}
              stroke={token.colorTextSecondary}
              strokeWidth={1.8}
            />

            {Array.from({ length: 17 }).map((_, i) => {
              const cm = i * 5;
              const x = cmToX(cm);
              const major = cm % 10 === 0;
              return (
                <g key={`cm-${cm}`}>
                  <line
                    x1={x}
                    y1={major ? 6 : 9}
                    x2={x}
                    y2={15}
                    stroke={major ? token.colorTextSecondary : token.colorBorder}
                    strokeWidth={1.2}
                  />
                  {major && (
                    <text
                      x={x}
                      y={27}
                      textAnchor="middle"
                      fill={token.colorTextSecondary}
                      fontSize={10}
                      fontFamily={FONT}
                    >
                      {cm} cm
                    </text>
                  )}
                </g>
              );
            })}

            <polygon
              points={`${trainNoseX},10 ${trainNoseX - 4.5},2 ${trainNoseX + 4.5},2`}
              fill={token.colorPrimary}
            />
            {sim.obstacles.map((obs) => {
              const ox = cmToX(obs.positionCm);
              return (
                <polygon
                  key={`pin-${obs.id}`}
                  points={`${ox},10 ${ox - 4.5},2 ${ox + 4.5},2`}
                  fill={token.colorError}
                />
              );
            })}

            <text
              x={SVG_W / 2}
              y={42}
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

      <Flex justify="space-between" align="center" wrap="wrap" gap={8} style={{ marginTop: 10 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          <InfoCircleOutlined style={{ color: token.colorPrimary, marginRight: 6 }} />
          {t.controls.clickTrackHint}
        </Typography.Text>

        <Space size={16}>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t.metrics.trainPosCm}:{' '}
            <Typography.Text strong className="hsr-tabular">
              {sim.trainPositionCm.toFixed(1)} cm
            </Typography.Text>
          </Typography.Text>

          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t.metrics.obstaclePosCm}:{' '}
            <Typography.Text strong className="hsr-tabular">
              {evaluation.nearestObstacle
                ? `${evaluation.nearestObstacle.positionCm.toFixed(1)} cm`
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
                    {`#${idx + 1}. ${trackLabel}. ${obs.positionCm.toFixed(1)} cm · ${t.obstacleTypes[obs.type]}`}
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
                {sim.trainPositionCm.toFixed(1)} / {MODEL_LENGTH_CM} cm
              </Typography.Text>
            </Flex>
            <Slider
              min={0}
              max={MODEL_LENGTH_CM}
              step={0.5}
              value={sim.trainPositionCm}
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
