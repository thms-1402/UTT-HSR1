import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CopyOutlined,
  DownloadOutlined,
  EyeOutlined,
  LineChartOutlined,
} from '@ant-design/icons';
import {
  App as AntdApp,
  Button,
  Card,
  Empty,
  Flex,
  Modal,
  Segmented,
  Space,
  Spin,
  Table,
  theme,
  Typography,
} from 'antd';
import ApexCharts from 'apexcharts';
import type { ApexOptions } from 'apexcharts';
import {
  computeBrakingMetrics,
  getCorridorBrakingProfile,
  getEn13803LookaheadCeilingKmh,
  getTrackSampleForMode,
  isObstacleOnProjectedRoute,
  MAX_SPEED_KMH,
  MODEL_LENGTH_M,
} from '../engine/physics';
import type { TranslationPack } from '../i18n/translations';
import type {
  SignallingEvaluation,
  SimulationState,
  TrajectoryPoint,
} from '../types/signalling';

interface BrakingCurveCardProps {
  t: TranslationPack;
  isDark: boolean;
  sim: SimulationState;
  evaluation: SignallingEvaluation;
}

type ExportFormat = 'PNG' | 'SVG' | 'CSV';

interface CsvPreviewRow {
  key: string;
  positionM: number;
  serviceKmh: number | null;
  emergencyKmh: number | null;
  en13803Kmh: number | null;
  trailKmh: number | null;
}

interface ZoomViewWindow {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  zoomed: boolean;
}

interface LiveDotState {
  x: number;
  y: number;
  fillColor: string;
  strokeColor: string;
}

interface ApexRuntimeInternal {
  w?: {
    globals?: {
      minX?: number;
      maxX?: number;
      minY?: number;
      maxY?: number;
      yAxisScale?: Array<{ niceMin?: number; niceMax?: number }>;
    };
    layout?: {
      gridWidth?: number;
      gridHeight?: number;
    };
    interact?: {
      mousedown?: boolean;
      zoomed?: boolean;
    };
  };
  _replaceSeries?: (
    series: unknown,
    animate?: boolean,
    overwriteInitialSeries?: boolean,
    opts?: { keepView?: boolean }
  ) => Promise<unknown>;
}

const FONT = "'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const EXPORT_FILE_BASE = 'duong-cong-giam-sat-ham-tau';
const HATCH_PATTERN_ID = 'hsr-post-obstacle-hatch';
const LIVE_DOT_CLASS = 'hsr-live-train-dot';
const X_TICK_AMOUNT = 6;
const Y_TICK_AMOUNT = 7;

function toRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(100, 116, 139, ${alpha})`;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Định dạng nhãn trục tự động hiện số thập phân đồng nhất khi người dùng zoom cận cảnh. */
function formatZoomAxisNumber(val: number, span: number, tickCount: number): string {
  if (!Number.isFinite(val)) return '';
  const rounded3 = Math.round(val * 1000) / 1000;
  const step = span > 0 ? span / Math.max(1, tickCount) : 0;
  let decimals = 0;
  if (step > 0 && step < 0.08) {
    decimals = 3;
  } else if (step > 0 && step < 8) {
    decimals = 2;
  } else if (step > 0 && step < 40) {
    decimals = 1;
  } else if (Math.abs(rounded3 - Math.round(rounded3)) > 0.01) {
    decimals = 1;
  }
  return rounded3.toFixed(decimals);
}

/** Định dạng số trong tooltip giữ số thập phân sắc nét khi zoom hoặc khi giá trị lẻ. */
function formatZoomTooltipNumber(val: number, span: number, isZoomed = false): string {
  if (!Number.isFinite(val)) return '';
  const rounded2 = Math.round(val * 100) / 100;
  if (span > 0 && span <= 25) {
    return rounded2.toFixed(2);
  }
  if (isZoomed || (span > 0 && span < 220) || Math.abs(rounded2 - Math.round(rounded2)) > 0.05) {
    if (Math.abs(rounded2 * 10 - Math.round(rounded2 * 10)) > 0.02 && span <= 100) {
      return rounded2.toFixed(2);
    }
    return (Math.round(val * 10) / 10).toFixed(1);
  }
  return String(Math.round(val));
}

function syncHatchPattern(
  rootEl: Element | null | undefined,
  bgFill: string,
  stripeStroke: string
): void {
  if (!rootEl || typeof document === 'undefined') return;
  const defs = rootEl.querySelector('svg defs');
  if (!defs) return;

  const svgNs = 'http://www.w3.org/2000/svg';
  let pattern = defs.querySelector(`#${HATCH_PATTERN_ID}`) as SVGPatternElement | null;
  if (!pattern) {
    pattern = document.createElementNS(svgNs, 'pattern');
    pattern.setAttribute('id', HATCH_PATTERN_ID);
    pattern.setAttribute('width', '10');
    pattern.setAttribute('height', '10');
    pattern.setAttribute('patternUnits', 'userSpaceOnUse');
    pattern.setAttribute('patternTransform', 'rotate(45 0 0)');

    const bgRect = document.createElementNS(svgNs, 'rect');
    bgRect.setAttribute('width', '10');
    bgRect.setAttribute('height', '10');
    bgRect.setAttribute('data-hatch-bg', '1');

    const line = document.createElementNS(svgNs, 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('y1', '0');
    line.setAttribute('x2', '0');
    line.setAttribute('y2', '10');
    line.setAttribute('stroke-width', '1.8');
    line.setAttribute('data-hatch-line', '1');

    pattern.appendChild(bgRect);
    pattern.appendChild(line);
    defs.appendChild(pattern);
  }

  const bgRect = pattern.querySelector('[data-hatch-bg="1"]');
  const line = pattern.querySelector('[data-hatch-line="1"]');
  if (bgRect) bgRect.setAttribute('fill', bgFill);
  if (line) line.setAttribute('stroke', stripeStroke);
}

/** Cập nhật chấm "Vị trí tàu hiện tại" trực tiếp trên SVG để không kích hoạt updateOptions làm mất zoom. */
function syncLiveTrainDot(
  rootEl: Element | null | undefined,
  chart: ApexCharts | null | undefined,
  dot: LiveDotState
): void {
  if (!rootEl || !chart || typeof document === 'undefined') return;
  const container = rootEl.querySelector('.apexcharts-point-annotations');
  if (!container) return;

  const internal = chart as unknown as ApexRuntimeInternal;
  const gl = internal.w?.globals;
  const gw = internal.w?.layout?.gridWidth;
  const gh = internal.w?.layout?.gridHeight;
  if (!gw || !gh) return;

  const xMin = typeof gl?.minX === 'number' && Number.isFinite(gl.minX) ? gl.minX : 0;
  const xMax = typeof gl?.maxX === 'number' && Number.isFinite(gl.maxX) ? gl.maxX : MODEL_LENGTH_M;
  const yScale = gl?.yAxisScale?.[0];
  const yMin =
    typeof yScale?.niceMin === 'number' && Number.isFinite(yScale.niceMin)
      ? yScale.niceMin
      : typeof gl?.minY === 'number' && Number.isFinite(gl.minY)
      ? gl.minY
      : 0;
  const yMax =
    typeof yScale?.niceMax === 'number' && Number.isFinite(yScale.niceMax)
      ? yScale.niceMax
      : typeof gl?.maxY === 'number' && Number.isFinite(gl.maxY)
      ? gl.maxY
      : MAX_SPEED_KMH;

  let circle = container.querySelector(`.${LIVE_DOT_CLASS}`) as SVGCircleElement | null;
  if (!circle) {
    circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('class', LIVE_DOT_CLASS);
    circle.setAttribute('r', '6');
    circle.setAttribute('stroke-width', '2');
    circle.style.pointerEvents = 'none';
    container.appendChild(circle);
  }

  const inView =
    dot.x >= xMin - 0.001 &&
    dot.x <= xMax + 0.001 &&
    dot.y >= yMin - 0.001 &&
    dot.y <= yMax + 0.001;

  if (!inView || xMax <= xMin || yMax <= yMin) {
    circle.setAttribute('display', 'none');
    return;
  }

  const cx = ((dot.x - xMin) / (xMax - xMin)) * gw;
  const cy = gh - ((dot.y - yMin) / (yMax - yMin)) * gh;
  circle.removeAttribute('display');
  circle.setAttribute('cx', cx.toFixed(2));
  circle.setAttribute('cy', cy.toFixed(2));
  circle.setAttribute('fill', dot.fillColor);
  circle.setAttribute('stroke', dot.strokeColor);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderBrakingTooltip({
  seriesIndex,
  dataPointIndex,
  w,
}: {
  seriesIndex: number;
  dataPointIndex: number;
  w: {
    seriesData?: {
      seriesX?: number[][];
    };
    globals: {
      seriesX?: number[][];
      minX?: number;
      maxX?: number;
      minY?: number;
      maxY?: number;
      yAxisScale?: Array<{ niceMin?: number; niceMax?: number }>;
      colors: string[];
      collapsedSeriesIndices: number[];
    };
    config: {
      series: Array<{ name?: string; data?: TrajectoryPoint[] }>;
    };
  };
}): string {
  const sx = w.seriesData?.seriesX ?? w.globals?.seriesX;
  const rawHoverX = sx?.[seriesIndex]?.[dataPointIndex];
  const fallbackPt = w.config.series?.[seriesIndex]?.data?.[dataPointIndex];
  const hoveredX = typeof rawHoverX === 'number' ? rawHoverX : fallbackPt?.x;
  if (typeof hoveredX !== 'number' || !Number.isFinite(hoveredX)) return '';

  const xMin = w.globals?.minX ?? 0;
  const xMax = w.globals?.maxX ?? MODEL_LENGTH_M;
  const xSpan = Math.max(0.01, Math.abs(xMax - xMin));
  const yScale = w.globals?.yAxisScale?.[0];
  const yMin = yScale?.niceMin ?? w.globals?.minY ?? 0;
  const yMax = yScale?.niceMax ?? w.globals?.maxY ?? MAX_SPEED_KMH;
  const ySpan = Math.max(0.01, Math.abs(yMax - yMin));
  const isZoomed = xSpan < MODEL_LENGTH_M - 0.5 || ySpan < MAX_SPEED_KMH - 0.5;

  const titleHtml = `<div class="apexcharts-tooltip-title" style="font-family:${FONT};font-size:11.5px;padding:4px 8px;margin:0;">${formatZoomTooltipNumber(hoveredX, xSpan, isZoomed)} m</div>`;

  const hidden = new Set(w.globals.collapsedSeriesIndices ?? []);
  const rowsHtml: string[] = [];

  (w.config.series ?? []).forEach((s, idx) => {
    if (hidden.has(idx) || !Array.isArray(s.data) || s.data.length === 0) return;
    let nearest: TrajectoryPoint | null = null;
    let minDiff = Infinity;
    for (const pt of s.data) {
      if (!pt || typeof pt.x !== 'number' || typeof pt.y !== 'number') continue;
      const diff = Math.abs(pt.x - hoveredX);
      if (diff < minDiff) {
        minDiff = diff;
        nearest = pt;
      }
    }
    if (!nearest) return;
    const maxSnapDist = idx === 3 ? Math.max(2.5, xSpan * 0.025) : Math.max(11, xSpan * 0.035);
    if (minDiff > maxSnapDist) return;

    const color = w.globals.colors?.[idx] ?? '#282460';
    const name = escapeHtml(s.name ?? '');
    rowsHtml.push(
      `<div class="apexcharts-tooltip-series-group apexcharts-active" style="display:flex;align-items:center;order:${idx + 1};font-family:${FONT};font-size:11.5px;padding:2px 8px;line-height:1.35;">` +
        `<span class="apexcharts-tooltip-marker" style="background-color:${color};width:9px;height:9px;margin-right:6px;"></span>` +
        `<div class="apexcharts-tooltip-text" style="line-height:1.35;">` +
          `<div class="apexcharts-tooltip-y-group" style="padding:0;">` +
            `<span class="apexcharts-tooltip-text-y-label">${name}: </span>` +
            `<span class="apexcharts-tooltip-text-y-value" style="margin-left:2px;">${formatZoomTooltipNumber(nearest.y, ySpan, isZoomed)} km/h</span>` +
          `</div>` +
        `</div>` +
      `</div>`
    );
  });

  return `${titleHtml}<div style="padding:3px 0;">${rowsHtml.join('')}</div>`;
}

function toHexColor(color: string, fallback: string): string {
  if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
  const rgbMatch = color.match(/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i);
  if (!rgbMatch) return fallback;
  const toHex = (n: string) => Math.min(255, Math.max(0, Number(n))).toString(16).padStart(2, '0');
  return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
}

interface ZoneAnnotationConfig {
  x: number;
  x2: number;
  fillColor: string;
  borderColor: string;
  strokeDashArray: number;
  labelText?: string;
  minLabelSpanM: number;
  labelColor: string;
  labelBg: string;
  labelBorder: string;
  labelWeight?: number;
  offsetX?: number;
  offsetY?: number;
}

type XAxisAnnotationItem = NonNullable<NonNullable<ApexOptions['annotations']>['xaxis']>[number];

/** Tạo khung vùng cảnh báo/nguy hiểm hoặc vùng kẻ sọc sau vật cản trên trục X. */
function buildZoneAnnotation(cfg: ZoneAnnotationConfig): XAxisAnnotationItem {
  const showLabel = Boolean(cfg.labelText) && cfg.x2 - cfg.x >= cfg.minLabelSpanM;
  return {
    x: cfg.x,
    x2: cfg.x2,
    fillColor: cfg.fillColor,
    opacity: 1,
    borderColor: cfg.borderColor,
    strokeDashArray: cfg.strokeDashArray,
    ...(showLabel
      ? {
          label: {
            text: cfg.labelText,
            borderColor: cfg.labelBorder,
            borderRadius: 4,
            orientation: 'horizontal',
            position: 'bottom',
            textAnchor: 'start',
            offsetX: cfg.offsetX ?? 6,
            offsetY: cfg.offsetY ?? -14,
            style: {
              color: cfg.labelColor,
              background: cfg.labelBg,
              fontFamily: FONT,
              fontSize: '10.5px',
              fontWeight: cfg.labelWeight ?? 600,
              padding: { left: 5, right: 5, top: 2, bottom: 2 },
            },
          },
        }
      : {}),
  };
}

export const BrakingCurveCard: React.FC<BrakingCurveCardProps> = ({
  t,
  isDark,
  sim,
  evaluation,
}) => {
  const { message } = AntdApp.useApp();
  const { token } = theme.useToken();
  const chartRef = useRef<ApexCharts | null>(null);
  const chartMountRef = useRef<HTMLDivElement | null>(null);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);

  const zoomViewRef = useRef<ZoomViewWindow>({
    xMin: 0,
    xMax: MODEL_LENGTH_M,
    yMin: 0,
    yMax: MAX_SPEED_KMH,
    zoomed: false,
  });
  const pendingLiveSyncRef = useRef(false);
  const pendingOptionsSyncRef = useRef(false);
  const pointerActiveRef = useRef(false);
  const lastSeriesSyncAtRef = useRef(0);
  const throttledSyncTimerRef = useRef<number | null>(null);
  const lastSeriesRef = useRef<ApexOptions['series'] | null>(null);
  const mountedOptionsRef = useRef<ApexOptions | null>(null);

  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailFormat, setDetailFormat] = useState<ExportFormat>('PNG');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [pngUri, setPngUri] = useState<string>('');
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const captureInFlightRef = useRef(false);
  const pendingCaptureRef = useRef(false);
  const lastCaptureAtRef = useRef(0);
  const detailModalOpenRef = useRef(detailModalOpen);
  detailModalOpenRef.current = detailModalOpen;
  const detailFormatRef = useRef(detailFormat);
  detailFormatRef.current = detailFormat;
  const hasPngRef = useRef(false);
  const hasSvgRef = useRef(false);

  const nearestBlocking = evaluation.nearestObstacle;
  const hasBlockingAhead = nearestBlocking !== null;
  const nearestM = nearestBlocking?.positionM ?? MODEL_LENGTH_M;

  const secondaryObsPositionsKey = useMemo(
    () =>
      sim.obstacles
        .filter(
          (obs) =>
            obs.id !== nearestBlocking?.id &&
            isObstacleOnProjectedRoute(sim, obs) &&
            obs.positionM >= sim.trainPositionM - 20
        )
        .map((o) => o.positionM.toFixed(2))
        .join(','),
    [sim.obstacles, sim.trainTrack, sim.trainPositionM, sim.crossoverClosed, nearestBlocking?.id]
  );

  const secondaryObsPositions = useMemo(
    () => (secondaryObsPositionsKey ? secondaryObsPositionsKey.split(',').map(Number) : []),
    [secondaryObsPositionsKey]
  );

  const points = useMemo(
    () => getCorridorBrakingProfile(hasBlockingAhead, nearestM, sim.trackMode),
    [hasBlockingAhead, nearestM, sim.trackMode]
  );

  const serviceSeriesData = useMemo<TrajectoryPoint[]>(
    () =>
      points.map((p) => ({
        x: Number(p.m.toFixed(2)),
        y: Number(p.serviceSpeedKmh.toFixed(2)),
      })),
    [points]
  );

  const emergencySeriesData = useMemo<TrajectoryPoint[]>(
    () =>
      points.map((p) => ({
        x: Number(p.m.toFixed(2)),
        y: Number(p.emergencySpeedKmh.toFixed(2)),
      })),
    [points]
  );

  const en13803SeriesData = useMemo<TrajectoryPoint[]>(
    () =>
      points.map((p) => ({
        x: Number(p.m.toFixed(2)),
        y: Number(p.en13803LimitKmh.toFixed(2)),
      })),
    [points]
  );

  // Quỹ đạo bao gồm lịch sử đường chạy và vị trí tàu hiện tại (1 điểm khi chưa di chuyển/sau reset)
  const trailSeriesData = useMemo<TrajectoryPoint[]>(() => {
    const base = Array.isArray(sim.trailPoints) ? sim.trailPoints : [];
    const livePt: TrajectoryPoint = {
      x: Number(sim.trainPositionM.toFixed(2)),
      y: Number(sim.currentSpeedKmh.toFixed(2)),
    };
    if (base.length === 0) return [livePt];
    const last = base[base.length - 1];
    if (Math.abs(last.x - livePt.x) < 0.2 && Math.abs(last.y - livePt.y) < 0.2) {
      return base;
    }
    return [...base, livePt];
  }, [sim.trailPoints, sim.trainPositionM, sim.currentSpeedKmh]);

  const series = useMemo(
    () => [
      {
        name: t.curve.serviceCurve,
        type: 'line' as const,
        data: serviceSeriesData,
      },
      {
        name: t.curve.emergencyCurve,
        type: 'line' as const,
        data: emergencySeriesData,
      },
      {
        name: t.curve.en13803Curve,
        type: 'line' as const,
        data: en13803SeriesData,
      },
      {
        name: t.curve.trainTrail,
        type: 'line' as const,
        data: trailSeriesData,
      },
    ],
    [
      t.curve.serviceCurve,
      t.curve.emergencyCurve,
      t.curve.en13803Curve,
      t.curve.trainTrail,
      serviceSeriesData,
      emergencySeriesData,
      en13803SeriesData,
      trailSeriesData,
    ]
  );

  const warningHex = toHexColor(token.colorWarning, '#faad14');
  const errorHex = toHexColor(token.colorError, '#ff4d4f');
  const successHex = toHexColor(token.colorSuccess, '#52c41a');
  const primaryHex = toHexColor(token.colorPrimary, '#1677ff');
  const dotColorHex =
    sim.brakeMode === 'emergency' || sim.collisionOccurred
      ? errorHex
      : sim.brakeMode === 'service'
      ? warningHex
      : evaluation.aspect === 'danger'
      ? errorHex
      : evaluation.aspect === 'risk'
      ? warningHex
      : successHex;
  const bgContainerHex = toHexColor(token.colorBgContainer, isDark ? '#141414' : '#ffffff');
  const textSecondaryHex = toHexColor(token.colorTextSecondary, isDark ? '#a1a1aa' : '#64748b');
  const textTertiaryHex = toHexColor(token.colorTextTertiary, isDark ? '#71717a' : '#94a3b8');
  const borderHex = toHexColor(token.colorBorderSecondary, isDark ? '#303030' : '#e2e8f0');

  const hatchBgRgba = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(100, 116, 139, 0.06)';
  const hatchStripeRgba = isDark ? 'rgba(148, 163, 184, 0.34)' : 'rgba(100, 116, 139, 0.32)';
  const hatchColorsRef = useRef({ bg: hatchBgRgba, stripe: hatchStripeRgba });
  hatchColorsRef.current = { bg: hatchBgRgba, stripe: hatchStripeRgba };

  const dotStateRef = useRef<LiveDotState>({
    x: Number(sim.trainPositionM.toFixed(2)),
    y: Number(sim.currentSpeedKmh.toFixed(2)),
    fillColor: dotColorHex,
    strokeColor: bgContainerHex,
  });
  dotStateRef.current = {
    x: Number(sim.trainPositionM.toFixed(2)),
    y: Number(sim.currentSpeedKmh.toFixed(2)),
    fillColor: dotColorHex,
    strokeColor: bgContainerHex,
  };

  const seriesRef = useRef(series);
  seriesRef.current = series;
  const staticOptionsRef = useRef<ApexOptions | null>(null);

  const syncVisualOverlays = useCallback(() => {
    syncHatchPattern(
      chartWrapRef.current,
      hatchColorsRef.current.bg,
      hatchColorsRef.current.stripe
    );
    syncLiveTrainDot(chartWrapRef.current, chartRef.current, dotStateRef.current);
  }, []);

  const flushDeferredLiveUpdate = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const internal = chart as unknown as ApexRuntimeInternal;
    if (pointerActiveRef.current || internal.w?.interact?.mousedown) return;

    if (throttledSyncTimerRef.current !== null) {
      window.clearTimeout(throttledSyncTimerRef.current);
      throttledSyncTimerRef.current = null;
    }

    if (pendingOptionsSyncRef.current && staticOptionsRef.current) {
      pendingOptionsSyncRef.current = false;
      const optsToApply = staticOptionsRef.current;
      mountedOptionsRef.current = optsToApply;
      const z = zoomViewRef.current;
      const nextOpts: ApexOptions = z.zoomed
        ? {
            ...optsToApply,
            series: seriesRef.current,
            xaxis: { ...(optsToApply.xaxis as Record<string, unknown>), min: z.xMin, max: z.xMax },
            yaxis: { ...(optsToApply.yaxis as Record<string, unknown>), min: z.yMin, max: z.yMax },
          }
        : {
            ...optsToApply,
            series: seriesRef.current,
          };
      lastSeriesRef.current = seriesRef.current;
      lastSeriesSyncAtRef.current = performance.now();
      pendingLiveSyncRef.current = false;
      void chart.updateOptions(nextOpts, false, false).then(() => syncVisualOverlays());
      return;
    }

    pendingLiveSyncRef.current = false;
    const nextSeries = seriesRef.current;
    if (nextSeries !== lastSeriesRef.current) {
      lastSeriesRef.current = nextSeries;
      lastSeriesSyncAtRef.current = performance.now();
      if (typeof internal._replaceSeries === 'function') {
        void internal
          ._replaceSeries(nextSeries, false, false, { keepView: true })
          .then(() => syncVisualOverlays())
          .catch(() => undefined);
      } else {
        void chart.updateSeries(nextSeries, false).then(() => syncVisualOverlays());
      }
    }
    syncVisualOverlays();
  }, [syncVisualOverlays]);

  useEffect(() => {
    syncHatchPattern(chartWrapRef.current, hatchBgRgba, hatchStripeRgba);
  }, [hatchBgRgba, hatchStripeRgba, hasBlockingAhead, nearestM]);

  const approachLimitKmh =
    hasBlockingAhead && nearestBlocking
      ? getEn13803LookaheadCeilingKmh(
          Math.max(0, nearestBlocking.positionM - 150),
          sim.loopMode,
          sim.trackMode
        )
      : MAX_SPEED_KMH;
  const zoneRefSpeedKmh = Math.min(sim.targetSpeedKmh, approachLimitKmh);
  const obstacleGradePermille = nearestBlocking
    ? getTrackSampleForMode(nearestBlocking.positionM, sim.trackMode).gradePermille
    : 0;
  const zoneMetrics = useMemo(
    () => computeBrakingMetrics(zoneRefSpeedKmh, obstacleGradePermille),
    [zoneRefSpeedKmh, obstacleGradePermille]
  );

  // Cấu hình tĩnh của biểu đồ không chứa vị trí/vận tốc tức thời để tránh reset zoom khi đang chạy
  const staticOptions = useMemo<ApexOptions>(() => {
    const xaxisAnnotations: NonNullable<ApexOptions['annotations']>['xaxis'] = [];

    if (hasBlockingAhead && nearestBlocking) {
      const warningStartM = Math.max(
        0,
        Math.min(nearestM, nearestM - zoneMetrics.warningHorizonM)
      );
      const dangerStartM = Math.max(
        warningStartM,
        Math.min(nearestM, nearestM - zoneMetrics.dangerThresholdM)
      );

      // 1) Khung vùng Đèn cam (Hãm thường)
      if (dangerStartM - warningStartM > 3) {
        xaxisAnnotations.push(
          buildZoneAnnotation({
            x: warningStartM,
            x2: dangerStartM,
            fillColor: toRgba(warningHex, isDark ? 0.14 : 0.09),
            borderColor: toRgba(warningHex, isDark ? 0.65 : 0.55),
            strokeDashArray: 4,
            labelText: t.curve.cautionZoneLabel,
            minLabelSpanM: 25,
            labelColor: isDark ? '#fff7e6' : '#ad4e00',
            labelBg: isDark ? 'rgba(250, 173, 20, 0.25)' : 'rgba(255, 251, 230, 0.92)',
            labelBorder: toRgba(warningHex, isDark ? 0.75 : 0.65),
            offsetX: 4,
            offsetY: -38,
          })
        );
      }

      // 2) Khung vùng Đèn đỏ (Bắt buộc Hãm khẩn cấp)
      if (nearestM - dangerStartM > 3) {
        xaxisAnnotations.push(
          buildZoneAnnotation({
            x: dangerStartM,
            x2: nearestM,
            fillColor: toRgba(errorHex, isDark ? 0.14 : 0.09),
            borderColor: toRgba(errorHex, isDark ? 0.65 : 0.55),
            strokeDashArray: 4,
            labelText: t.curve.dangerZoneLabel,
            minLabelSpanM: 45,
            labelColor: isDark ? '#fff1f0' : '#a8071a',
            labelBg: isDark ? 'rgba(255, 77, 79, 0.25)' : 'rgba(255, 241, 240, 0.92)',
            labelBorder: toRgba(errorHex, isDark ? 0.75 : 0.65),
          })
        );
      }

      // 3) Khu sau khi qua vật cản (kẻ sọc chéo - chưa tính tới)
      if (nearestM < MODEL_LENGTH_M) {
        xaxisAnnotations.push(
          buildZoneAnnotation({
            x: nearestM,
            x2: MODEL_LENGTH_M,
            fillColor: `url(#${HATCH_PATTERN_ID})`,
            borderColor: toRgba(textTertiaryHex, isDark ? 0.45 : 0.35),
            strokeDashArray: 3,
            labelText: t.curve.postObstacleZoneLabel,
            minLabelSpanM: 180,
            labelColor: textSecondaryHex,
            labelBg: isDark ? 'rgba(30, 41, 59, 0.88)' : 'rgba(255, 255, 255, 0.92)',
            labelBorder: toRgba(textTertiaryHex, isDark ? 0.55 : 0.45),
            labelWeight: 500,
            offsetX: 8,
          })
        );
      }

      xaxisAnnotations.push({
        x: nearestM,
        borderColor: errorHex,
        borderWidth: 2,
        strokeDashArray: 4,
        label: {
          text: `${t.obstacleCaption} ${Math.round(nearestBlocking.positionM)} m`,
          borderColor: errorHex,
          orientation: 'horizontal',
          position: 'top',
          offsetY: 6,
          style: {
            color: '#ffffff',
            background: errorHex,
            fontFamily: FONT,
            fontSize: '11px',
            fontWeight: 600,
          },
        },
      });
    }

    secondaryObsPositions.forEach((obsPosM) => {
      xaxisAnnotations.push({
        x: obsPosM,
        borderColor: errorHex,
        opacity: 0.4,
        borderWidth: 1.5,
        strokeDashArray: 3,
      });
    });

    return {
      chart: {
        id: 'hsr-braking-curve-chart',
        type: 'line',
        height: 270,
        background: 'transparent',
        fontFamily: FONT,
        foreColor: textSecondaryHex,
        animations: {
          enabled: false,
        },
        events: {
          mounted: syncVisualOverlays,
          updated: syncVisualOverlays,
          zoomed: (_chart, opts) => {
            const xMin =
              typeof opts?.xaxis?.min === 'number' && Number.isFinite(opts.xaxis.min)
                ? opts.xaxis.min
                : zoomViewRef.current.xMin;
            const xMax =
              typeof opts?.xaxis?.max === 'number' && Number.isFinite(opts.xaxis.max)
                ? opts.xaxis.max
                : zoomViewRef.current.xMax;
            const yOpt = opts?.yaxis?.[0];
            const yMin =
              typeof yOpt?.min === 'number' && Number.isFinite(yOpt.min)
                ? yOpt.min
                : zoomViewRef.current.yMin;
            const yMax =
              typeof yOpt?.max === 'number' && Number.isFinite(yOpt.max)
                ? yOpt.max
                : zoomViewRef.current.yMax;
            const isNarrowed =
              xMax - xMin < MODEL_LENGTH_M - 0.01 || yMax - yMin < MAX_SPEED_KMH - 0.01;
            zoomViewRef.current = { xMin, xMax, yMin, yMax, zoomed: isNarrowed };
            syncVisualOverlays();
            if (pendingLiveSyncRef.current || pendingOptionsSyncRef.current) {
              window.requestAnimationFrame(flushDeferredLiveUpdate);
            }
          },
          scrolled: (_chart, opts) => {
            if (opts?.xaxis) {
              zoomViewRef.current.xMin = opts.xaxis.min;
              zoomViewRef.current.xMax = opts.xaxis.max;
            }
            syncVisualOverlays();
          },
          beforeResetZoom: () => {
            zoomViewRef.current = {
              xMin: 0,
              xMax: MODEL_LENGTH_M,
              yMin: 0,
              yMax: MAX_SPEED_KMH,
              zoomed: false,
            };
          },
        },
        zoom: {
          enabled: true,
          type: 'xy',
          allowMouseWheelZoom: 'auto',
        },
        toolbar: {
          show: true,
          tools: {
            download: false,
            selection: true,
            zoom: true,
            zoomin: true,
            zoomout: true,
            pan: true,
            reset: true,
          },
          export: {
            csv: {
              filename: EXPORT_FILE_BASE,
              headerCategory: t.curve.csvPosCol,
            },
            svg: {
              filename: EXPORT_FILE_BASE,
            },
            png: {
              filename: EXPORT_FILE_BASE,
            },
          },
        },
        defaultLocale: 'vi',
        locales: [
          {
            name: 'vi',
            options: {
              toolbar: {
                download: 'Xuất biểu đồ',
                selection: 'Chọn vùng',
                selectionZoom: 'Phóng to vùng chọn',
                zoomIn: 'Phóng to',
                zoomOut: 'Thu nhỏ',
                pan: 'Kéo xem',
                reset: 'Khôi phục góc nhìn',
                exportToSVG: 'Tải xuống SVG',
                exportToPNG: 'Tải xuống PNG',
                exportToCSV: 'Tải xuống CSV',
                wheelZoomHint: 'Giữ {key} + cuộn để thu phóng',
              },
            },
          },
        ],
      },
      theme: {
        mode: isDark ? 'dark' : 'light',
      },
      colors: [warningHex, errorHex, primaryHex, successHex],
      stroke: {
        curve: 'straight',
        width: [2, 2.2, 1.8, 2.8],
        dashArray: ['6 4', 0, '4 3', 0],
      },
      markers: {
        size: 0,
        strokeWidth: 2,
        strokeColors: bgContainerHex,
        hover: {
          size: 5,
        },
      },
      dataLabels: {
        enabled: false,
      },
      grid: {
        borderColor: borderHex,
        strokeDashArray: 4,
        xaxis: {
          lines: { show: true },
        },
        yaxis: {
          lines: { show: true },
        },
        padding: {
          top: 8,
          right: 12,
          bottom: 4,
          left: 8,
        },
      },
      xaxis: {
        type: 'numeric',
        min: 0,
        max: MODEL_LENGTH_M,
        tickAmount: X_TICK_AMOUNT,
        crosshairs: {
          show: true,
          stroke: {
            color: borderHex,
            width: 1,
            dashArray: 3,
          },
        },
        labels: {
          style: {
            colors: textTertiaryHex,
            fontFamily: FONT,
            fontSize: '11px',
          },
          formatter: (val) => {
            const gl = (chartRef.current as unknown as ApexRuntimeInternal | null)?.w?.globals;
            const xMin =
              typeof gl?.minX === 'number' && Number.isFinite(gl.minX)
                ? gl.minX
                : zoomViewRef.current.xMin;
            const xMax =
              typeof gl?.maxX === 'number' && Number.isFinite(gl.maxX)
                ? gl.maxX
                : zoomViewRef.current.xMax;
            const xSpan = Math.abs(xMax - xMin);
            return `${formatZoomAxisNumber(Number(val), xSpan, X_TICK_AMOUNT)} m`;
          },
        },
        axisBorder: {
          color: borderHex,
        },
        axisTicks: {
          color: borderHex,
        },
        title: {
          text: t.curve.xAxis,
          style: {
            color: textSecondaryHex,
            fontFamily: FONT,
            fontSize: '11px',
            fontWeight: 500,
          },
        },
      },
      yaxis: {
        min: 0,
        max: MAX_SPEED_KMH,
        tickAmount: Y_TICK_AMOUNT,
        forceNiceScale: false,
        labels: {
          style: {
            colors: textTertiaryHex,
            fontFamily: FONT,
            fontSize: '11px',
          },
          formatter: (val) => {
            const gl = (chartRef.current as unknown as ApexRuntimeInternal | null)?.w?.globals;
            const yScale = gl?.yAxisScale?.[0];
            const yMin =
              typeof yScale?.niceMin === 'number' && Number.isFinite(yScale.niceMin)
                ? yScale.niceMin
                : typeof gl?.minY === 'number' && Number.isFinite(gl.minY)
                ? gl.minY
                : zoomViewRef.current.yMin;
            const yMax =
              typeof yScale?.niceMax === 'number' && Number.isFinite(yScale.niceMax)
                ? yScale.niceMax
                : typeof gl?.maxY === 'number' && Number.isFinite(gl.maxY)
                ? gl.maxY
                : zoomViewRef.current.yMax;
            const ySpan = Math.abs(yMax - yMin);
            return formatZoomAxisNumber(Number(val), ySpan, Y_TICK_AMOUNT);
          },
        },
        title: {
          text: t.curve.yAxis,
          style: {
            color: textSecondaryHex,
            fontFamily: FONT,
            fontSize: '11px',
            fontWeight: 500,
          },
        },
      },
      legend: {
        show: true,
        position: 'bottom',
        horizontalAlign: 'left',
        fontFamily: FONT,
        fontSize: '12px',
        labels: {
          colors: textSecondaryHex,
        },
        markers: {
          size: 5,
        },
      },
      tooltip: {
        shared: true,
        intersect: false,
        followCursor: false,
        theme: isDark ? 'dark' : 'light',
        style: {
          fontFamily: FONT,
          fontSize: '12px',
        },
        custom: renderBrakingTooltip as NonNullable<ApexOptions['tooltip']>['custom'],
      },
      annotations: {
        xaxis: xaxisAnnotations,
        points: [],
      },
    };
  }, [
    isDark,
    warningHex,
    errorHex,
    successHex,
    primaryHex,
    bgContainerHex,
    textSecondaryHex,
    textTertiaryHex,
    borderHex,
    hasBlockingAhead,
    nearestBlocking?.id,
    nearestBlocking?.positionM,
    nearestM,
    zoneMetrics.warningHorizonM,
    zoneMetrics.dangerThresholdM,
    syncVisualOverlays,
    flushDeferredLiveUpdate,
    secondaryObsPositions,
    t.obstacleCaption,
    t.curve.xAxis,
    t.curve.yAxis,
    t.curve.csvPosCol,
    t.curve.cautionZoneLabel,
    t.curve.dangerZoneLabel,
    t.curve.postObstacleZoneLabel,
  ]);

  staticOptionsRef.current = staticOptions;

  // Khởi tạo ApexCharts một lần và hủy gọn khi unmount
  useEffect(() => {
    const mountEl = chartMountRef.current;
    if (!mountEl) return;

    const initialOpts: ApexOptions = {
      ...(staticOptionsRef.current as ApexOptions),
      series: seriesRef.current,
    };
    const chart = new ApexCharts(mountEl, initialOpts);
    chartRef.current = chart;
    lastSeriesRef.current = seriesRef.current;
    mountedOptionsRef.current = staticOptionsRef.current;
    void chart.render();

    const handleGlobalRelease = () => {
      pointerActiveRef.current = false;
      if (pendingLiveSyncRef.current || pendingOptionsSyncRef.current) {
        window.requestAnimationFrame(flushDeferredLiveUpdate);
      }
    };
    window.addEventListener('pointerup', handleGlobalRelease);
    window.addEventListener('pointercancel', handleGlobalRelease);
    window.addEventListener('blur', handleGlobalRelease);

    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
      window.removeEventListener('blur', handleGlobalRelease);
      if (throttledSyncTimerRef.current !== null) {
        window.clearTimeout(throttledSyncTimerRef.current);
        throttledSyncTimerRef.current = null;
      }
      chartRef.current = null;
      mountedOptionsRef.current = null;
      try {
        chart.destroy();
      } catch {
        // Bỏ qua lỗi khi cleanup DOM đã gỡ
      }
    };
  }, [flushDeferredLiveUpdate]);

  // Cập nhật các tùy chọn cấu trúc (theme, vật cản, vùng cảnh báo) và bảo toàn khung zoom hiện tại
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || mountedOptionsRef.current === staticOptions) return;
    const internal = chart as unknown as ApexRuntimeInternal;
    if (pointerActiveRef.current || internal.w?.interact?.mousedown) {
      pendingOptionsSyncRef.current = true;
      return;
    }

    pendingOptionsSyncRef.current = false;
    mountedOptionsRef.current = staticOptions;

    const z = zoomViewRef.current;
    const nextOpts: ApexOptions = z.zoomed
      ? {
          ...staticOptions,
          xaxis: { ...(staticOptions.xaxis as Record<string, unknown>), min: z.xMin, max: z.xMax },
          yaxis: { ...(staticOptions.yaxis as Record<string, unknown>), min: z.yMin, max: z.yMax },
        }
      : staticOptions;

    void chart.updateOptions(nextOpts, false, false).then(() => syncVisualOverlays());
  }, [staticOptions, syncVisualOverlays]);

  // Cập nhật chấm tàu ở 60fps và đồng bộ quỹ đạo mượt mà mà không làm gián đoạn thao tác kéo zoom
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const internal = chart as unknown as ApexRuntimeInternal;
    syncVisualOverlays();

    if (pointerActiveRef.current || internal.w?.interact?.mousedown) {
      pendingLiveSyncRef.current = true;
      return;
    }

    if (!sim.running) {
      flushDeferredLiveUpdate();
      return;
    }

    const throttleMs = zoomViewRef.current.zoomed ? 160 : 100;
    const elapsed = performance.now() - lastSeriesSyncAtRef.current;
    if (elapsed >= throttleMs) {
      flushDeferredLiveUpdate();
      return;
    }

    pendingLiveSyncRef.current = true;
    if (throttledSyncTimerRef.current === null) {
      throttledSyncTimerRef.current = window.setTimeout(() => {
        throttledSyncTimerRef.current = null;
        flushDeferredLiveUpdate();
      }, throttleMs - elapsed);
    }
  }, [series, sim.running, sim.trainPositionM, sim.currentSpeedKmh, dotColorHex, bgContainerHex, syncVisualOverlays, flushDeferredLiveUpdate]);

  // Tổng hợp bảng & nội dung CSV thống nhất đơn vị mét (0..3000 m)
  const csvBundle = useMemo(() => {
    const byX = new Map<number, CsvPreviewRow>();
    const getOrCreate = (x: number) => {
      const rx = Number(x.toFixed(2));
      let row = byX.get(rx);
      if (!row) {
        row = {
          key: String(rx),
          positionM: rx,
          serviceKmh: null,
          emergencyKmh: null,
          en13803Kmh: null,
          trailKmh: null,
        };
        byX.set(rx, row);
      }
      return row;
    };

    serviceSeriesData.forEach((p) => {
      getOrCreate(p.x).serviceKmh = p.y;
    });
    emergencySeriesData.forEach((p) => {
      getOrCreate(p.x).emergencyKmh = p.y;
    });
    en13803SeriesData.forEach((p) => {
      getOrCreate(p.x).en13803Kmh = p.y;
    });
    trailSeriesData.forEach((p) => {
      getOrCreate(p.x).trailKmh = p.y;
    });

    const sortedRows = Array.from(byX.values()).sort((a, b) => a.positionM - b.positionM);
    const headers = [
      t.curve.csvPosCol,
      `${t.curve.serviceCurve} (km/h)`,
      `${t.curve.emergencyCurve} (km/h)`,
      `${t.curve.en13803Curve} (km/h)`,
      `${t.curve.trainTrail} (km/h)`,
    ];
    const csvLines = [
      headers.join(','),
      ...sortedRows.map((r) =>
        [
          r.positionM,
          r.serviceKmh ?? '',
          r.emergencyKmh ?? '',
          r.en13803Kmh ?? '',
          r.trailKmh ?? '',
        ].join(',')
      ),
    ];

    return {
      rows: sortedRows,
      csvText: csvLines.join('\n'),
    };
  }, [
    serviceSeriesData,
    emergencySeriesData,
    en13803SeriesData,
    trailSeriesData,
    t.curve,
  ]);

  const svgPreviewUri = useMemo(() => {
    if (!svgMarkup) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  }, [svgMarkup]);

  const capturePreview = useCallback(async (showSpinner = false) => {
    const chart = chartRef.current;
    const fmt = detailFormatRef.current;
    if (!chart || !detailModalOpenRef.current || fmt === 'CSV') return;
    if (captureInFlightRef.current) {
      pendingCaptureRef.current = true;
      return;
    }

    captureInFlightRef.current = true;
    pendingCaptureRef.current = false;
    if (showSpinner) setPreviewLoading(true);

    try {
      if (fmt === 'PNG') {
        const uriRes = await chart.dataURI({ scale: 2 });
        if (!detailModalOpenRef.current) return;
        if ('imgURI' in uriRes && uriRes.imgURI) {
          hasPngRef.current = true;
          setPngUri(uriRes.imgURI);
        }
      } else {
        const rawSvg = await chart.getSvgString();
        if (!detailModalOpenRef.current) return;
        hasSvgRef.current = Boolean(rawSvg);
        setSvgMarkup(rawSvg ?? '');
      }
      lastCaptureAtRef.current = performance.now();
    } catch {
      // Giữ nguyên ảnh xem trước gần nhất nếu lần chụp bị gián đoạn
    } finally {
      captureInFlightRef.current = false;
      if (showSpinner) setPreviewLoading(false);
      if (pendingCaptureRef.current && detailModalOpenRef.current) {
        pendingCaptureRef.current = false;
        window.requestAnimationFrame(() => {
          void capturePreview(false);
        });
      }
    }
  }, []);

  useEffect(() => {
    lastCaptureAtRef.current = 0;
  }, [detailFormat, isDark]);

  useEffect(() => {
    if (!detailModalOpen) {
      pendingCaptureRef.current = false;
      hasPngRef.current = false;
      hasSvgRef.current = false;
      setPreviewLoading(false);
      setPngUri('');
      setSvgMarkup('');
    }
  }, [detailModalOpen]);

  useEffect(() => {
    if (!detailModalOpen || detailFormat === 'CSV') return;
    const needsInitial =
      (detailFormat === 'PNG' && !hasPngRef.current) ||
      (detailFormat === 'SVG' && !hasSvgRef.current);

    let innerRaf = 0;
    const scheduleRun = () => {
      innerRaf = window.requestAnimationFrame(() => {
        void capturePreview(needsInitial);
      });
    };

    const elapsed = performance.now() - lastCaptureAtRef.current;
    if (needsInitial || !sim.running || elapsed >= 120) {
      scheduleRun();
      return () => {
        if (innerRaf) window.cancelAnimationFrame(innerRaf);
      };
    }

    const timerId = window.setTimeout(scheduleRun, 120 - elapsed);
    return () => {
      window.clearTimeout(timerId);
      if (innerRaf) window.cancelAnimationFrame(innerRaf);
    };
  }, [
    detailModalOpen,
    detailFormat,
    isDark,
    staticOptions,
    series,
    sim.running,
    sim.trainPositionM,
    sim.currentSpeedKmh,
    capturePreview,
  ]);

  const handleOpenDetails = (initialFormat: ExportFormat = 'PNG') => {
    setDetailFormat(initialFormat);
    setDetailModalOpen(true);
  };

  const triggerDownload = (href: string, filename: string) => {
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleExportPng = async () => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      const res = await chart.dataURI({ scale: 2 });
      if ('imgURI' in res && res.imgURI) {
        triggerDownload(res.imgURI, `${EXPORT_FILE_BASE}.png`);
        return;
      }
      chart.exports.exportToPng();
    } catch {
      chart.exports.exportToPng();
    }
  };

  const handleExportSvg = () => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.exports.exportToSVG();
  };

  const handleExportCsv = () => {
    const chart = chartRef.current;
    if (chart) {
      chart.exportToCSV({ fileName: EXPORT_FILE_BASE });
      return;
    }
    const blob = new Blob([`\uFEFF${csvBundle.csvText}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `${EXPORT_FILE_BASE}.csv`);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyText = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      message.success(t.curve.copiedSuccess);
    } catch {
      message.info(t.curve.copiedSuccess);
    }
  };

  return (
    <Card
      className="hsr-card-wrap-head"
      style={{ height: '100%' }}
      title={
        <Space size={8}>
          <LineChartOutlined style={{ color: token.colorPrimary }} />
          <span>{t.brakingCurveTitle}</span>
        </Space>
      }
      extra={
        <Button
          size="small"
          type="primary"
          ghost
          icon={<EyeOutlined />}
          onClick={() => handleOpenDetails('PNG')}
        >
          {t.curve.viewDetailsBtn}
        </Button>
      }
    >
      <div
        ref={chartWrapRef}
        className="hsr-apex-wrap"
        onPointerDownCapture={() => {
          pointerActiveRef.current = true;
        }}
        style={
          {
            minHeight: 270,
            '--apx-accent': token.colorPrimary,
            '--hsr-accent': token.colorPrimary,
            '--hsr-accent-bg': token.colorPrimaryBg,
          } as React.CSSProperties
        }
      >
        <div ref={chartMountRef} style={{ width: '100%', minHeight: 270 }} />
      </div>

      <Modal
        centered
        width={760}
        destroyOnHidden
        open={detailModalOpen}
        onCancel={() => setDetailModalOpen(false)}
        title={t.curve.detailModalTitle}
        styles={{
          container: {
            boxShadow: 'none',
            border: `1px solid ${token.colorBorder}`,
          },
        }}
        footer={[
          <Button key="close" onClick={() => setDetailModalOpen(false)}>
            {t.curve.closeBtn}
          </Button>,
          detailFormat === 'SVG' && (
            <Button
              key="copy-svg"
              icon={<CopyOutlined />}
              disabled={!svgMarkup}
              onClick={() => void handleCopyText(svgMarkup)}
            >
              {t.curve.copySvgBtn}
            </Button>
          ),
          detailFormat === 'CSV' && (
            <Button
              key="copy-csv"
              icon={<CopyOutlined />}
              onClick={() => void handleCopyText(csvBundle.csvText)}
            >
              {t.curve.copyCsvBtn}
            </Button>
          ),
          <Button
            key="download"
            type="primary"
            icon={<DownloadOutlined />}
            onClick={() => {
              if (detailFormat === 'PNG') void handleExportPng();
              else if (detailFormat === 'SVG') handleExportSvg();
              else handleExportCsv();
            }}
          >
            {`${t.curve.downloadFileBtn} ${detailFormat}`}
          </Button>,
        ]}
      >
        <Flex vertical gap={12} style={{ paddingTop: 4 }}>
          <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
            <Typography.Text type="secondary" className="hsr-tabular" style={{ fontSize: 13 }}>
              {`${t.curve.currentState}: ${sim.trainPositionM.toFixed(1)} m (${Math.round(sim.currentSpeedKmh)} km/h)`}
            </Typography.Text>
            <Segmented<ExportFormat>
              value={detailFormat}
              onChange={setDetailFormat}
              options={['PNG', 'SVG', 'CSV']}
            />
          </Flex>

          {detailFormat === 'PNG' && (
            <div
              style={{
                background: token.colorBgLayout,
                border: `1px solid ${token.colorBorderSecondary}`,
                borderRadius: token.borderRadius,
                padding: 12,
                minHeight: 280,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {previewLoading && !pngUri ? (
                <Spin />
              ) : pngUri ? (
                <img
                  src={pngUri}
                  alt={t.brakingCurveTitle}
                  style={{ maxWidth: '100%', height: 'auto', display: 'block', borderRadius: 6 }}
                />
              ) : (
                <Empty description="Không thể tạo ảnh xem trước PNG" />
              )}
            </div>
          )}

          {detailFormat === 'SVG' && (
            <Flex vertical gap={10}>
              <div
                style={{
                  background: token.colorBgLayout,
                  border: `1px solid ${token.colorBorderSecondary}`,
                  borderRadius: token.borderRadius,
                  padding: 12,
                  minHeight: 220,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {previewLoading && !svgPreviewUri ? (
                  <Spin />
                ) : svgPreviewUri ? (
                  <img
                    src={svgPreviewUri}
                    alt={`${t.brakingCurveTitle} SVG`}
                    style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
                  />
                ) : (
                  <Empty description="Chưa có dữ liệu SVG" />
                )}
              </div>
              <pre
                className="hsr-tabular"
                style={{
                  background: token.colorBgLayout,
                  border: `1px solid ${token.colorBorderSecondary}`,
                  borderRadius: token.borderRadius,
                  padding: 10,
                  fontSize: 11.5,
                  maxHeight: 160,
                  overflow: 'auto',
                  margin: 0,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-all',
                }}
              >
                {svgMarkup}
              </pre>
            </Flex>
          )}

          {detailFormat === 'CSV' && (
            <Flex vertical gap={10}>
              <Table<CsvPreviewRow>
                size="small"
                pagination={{ pageSize: 6, showSizeChanger: false }}
                scroll={{ x: 560 }}
                dataSource={csvBundle.rows}
                columns={[
                  {
                    title: t.curve.csvPosCol,
                    dataIndex: 'positionM',
                    key: 'positionM',
                    width: 110,
                    render: (v: number) => (
                      <span className="hsr-tabular">{v.toFixed(2).replace(/\.00$/, '.0')}</span>
                    ),
                  },
                  {
                    title: `${t.curve.serviceCurve}`,
                    dataIndex: 'serviceKmh',
                    key: 'serviceKmh',
                    render: (v: number | null) =>
                      v == null ? '-' : <span className="hsr-tabular">{v.toFixed(1)}</span>,
                  },
                  {
                    title: `${t.curve.emergencyCurve}`,
                    dataIndex: 'emergencyKmh',
                    key: 'emergencyKmh',
                    render: (v: number | null) =>
                      v == null ? '-' : <span className="hsr-tabular">{v.toFixed(1)}</span>,
                  },
                  {
                    title: `${t.curve.en13803Curve}`,
                    dataIndex: 'en13803Kmh',
                    key: 'en13803Kmh',
                    render: (v: number | null) =>
                      v == null ? '-' : <span className="hsr-tabular">{v.toFixed(1)}</span>,
                  },
                  {
                    title: `${t.curve.trainTrail}`,
                    dataIndex: 'trailKmh',
                    key: 'trailKmh',
                    render: (v: number | null) =>
                      v == null ? '-' : <span className="hsr-tabular">{v.toFixed(1)}</span>,
                  },
                ]}
              />
              <pre
                className="hsr-tabular"
                style={{
                  background: token.colorBgLayout,
                  border: `1px solid ${token.colorBorderSecondary}`,
                  borderRadius: token.borderRadius,
                  padding: 10,
                  fontSize: 11.5,
                  maxHeight: 120,
                  overflow: 'auto',
                  margin: 0,
                }}
              >
                {csvBundle.csvText}
              </pre>
            </Flex>
          )}
        </Flex>
      </Modal>
    </Card>
  );
};
