import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Flex, Typography, theme } from 'antd';
import ApexCharts from 'apexcharts';
import type { ApexOptions } from 'apexcharts';
import {
  CURVE_SUMMARIES,
  getAlignmentLutPoints,
  getTrackSampleAt,
  MODEL_LENGTH_M,
} from '../engine/physics';
import type {
  ObstacleItem,
  SignallingEvaluation,
  SimulationState,
} from '../types/signalling';

interface ElevationProfileChartProps {
  isDark: boolean;
  sim: SimulationState;
  evaluation: SignallingEvaluation;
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
    };
  };
}

interface LiveTrainMarkerState {
  x: number;
  y: number;
  gradePermille: number;
  speedKmh: number;
  accentColor: string;
  bgColor: string;
  borderColor: string;
  bodyFill: string;
}

const FONT = "'Be Vietnam Pro', sans-serif";
const ELEV_MAX_M = 30;
const LIVE_GROUP_CLASS = 'hsr-elev-live-train-group';
const ELEVATION_SERIES_DATA = (() => {
  const pts = getAlignmentLutPoints(12).map((p) => ({
    x: p.s,
    y: Number(p.elevationM.toFixed(2)),
  }));
  pts.push({
    x: MODEL_LENGTH_M,
    y: Number(getTrackSampleAt(0).elevationM.toFixed(2)),
  });
  return pts;
})();

function toHexColor(color: string, fallback: string): string {
  const v = color.trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return v;
  const rgbMatch = v.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgbMatch) {
    const [, r, g, b] = rgbMatch;
    return `#${[r, g, b].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  }
  return fallback;
}

function getOrCreateSvgEl<K extends keyof SVGElementTagNameMap>(
  parent: Element,
  selector: string,
  tag: K
): SVGElementTagNameMap[K] {
  const existing = parent.querySelector(selector) as SVGElementTagNameMap[K] | null;
  if (existing) return existing;
  const created = document.createElementNS('http://www.w3.org/2000/svg', tag);
  parent.appendChild(created);
  return created;
}

function syncLiveElevationOverlay(
  rootEl: Element | null | undefined,
  chart: ApexCharts | null | undefined,
  state: LiveTrainMarkerState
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
  const xMax =
    typeof gl?.maxX === 'number' && Number.isFinite(gl.maxX) ? gl.maxX : MODEL_LENGTH_M;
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
      : ELEV_MAX_M;

  let group = container.querySelector(`.${LIVE_GROUP_CLASS}`) as SVGGElement | null;
  if (!group) {
    group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('class', LIVE_GROUP_CLASS);
    group.style.pointerEvents = 'none';
    container.appendChild(group);
  }

  const inView =
    state.x >= xMin - 0.01 &&
    state.x <= xMax + 0.01 &&
    state.y >= yMin - 0.01 &&
    state.y <= yMax + 0.01 &&
    xMax > xMin &&
    yMax > yMin;

  if (!inView) {
    group.setAttribute('display', 'none');
    return;
  }

  const cx = ((state.x - xMin) / (xMax - xMin)) * gw;
  const cy = gh - ((state.y - yMin) / (yMax - yMin)) * gh;
  const baselineY = Math.min(gh, Math.max(0, gh - ((0 - yMin) / (yMax - yMin)) * gh));

  group.removeAttribute('display');

  const dropLine = getOrCreateSvgEl(group, '[data-role="drop-line"]', 'line');
  dropLine.setAttribute('data-role', 'drop-line');
  dropLine.setAttribute('x1', cx.toFixed(1));
  dropLine.setAttribute('y1', cy.toFixed(1));
  dropLine.setAttribute('x2', cx.toFixed(1));
  dropLine.setAttribute('y2', baselineY.toFixed(1));
  dropLine.setAttribute('stroke', state.accentColor);
  dropLine.setAttribute('stroke-dasharray', '3 3');
  dropLine.setAttribute('stroke-width', '1.3');

  const baseDot = getOrCreateSvgEl(group, '[data-role="base-dot"]', 'circle');
  baseDot.setAttribute('data-role', 'base-dot');
  baseDot.setAttribute('cx', cx.toFixed(1));
  baseDot.setAttribute('cy', baselineY.toFixed(1));
  baseDot.setAttribute('r', '2.8');
  baseDot.setAttribute('fill', state.accentColor);

  const pxPerM = gw / (xMax - xMin);
  const pyPerM = gh / (yMax - yMin);
  const slopeDeg =
    (Math.atan2(-(state.gradePermille / 1000) * pyPerM, pxPerM) * 180) / Math.PI;

  const trainG = getOrCreateSvgEl(group, '[data-role="train-body"]', 'g');
  trainG.setAttribute('data-role', 'train-body');
  trainG.setAttribute(
    'transform',
    `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${slopeDeg.toFixed(1)})`
  );

  const shell = getOrCreateSvgEl(trainG, '[data-role="shell"]', 'path');
  shell.setAttribute('data-role', 'shell');
  shell.setAttribute(
    'd',
    'M -15,-4 L -3,-4 Q 4,-3.5 8,0 Q 4,3.5 -3,4 L -15,4 Q -17,4 -17,0 Q -17,-4 -15,-4 Z'
  );
  shell.setAttribute('fill', state.bodyFill);
  shell.setAttribute('stroke', state.accentColor);
  shell.setAttribute('stroke-width', '1.5');

  const stripe = getOrCreateSvgEl(trainG, '[data-role="stripe"]', 'rect');
  stripe.setAttribute('data-role', 'stripe');
  stripe.setAttribute('x', '-13.5');
  stripe.setAttribute('y', '-1');
  stripe.setAttribute('width', '11');
  stripe.setAttribute('height', '2');
  stripe.setAttribute('rx', '0.8');
  stripe.setAttribute('fill', state.accentColor);

  const badgeW = 96;
  const badgeH = 19;
  const badgeX = Math.max(4, Math.min(gw - badgeW - 4, cx - badgeW / 2));
  const badgeY = Math.max(2, cy - 28);

  const badgeG = getOrCreateSvgEl(group, '[data-role="badge"]', 'g');
  badgeG.setAttribute('data-role', 'badge');
  badgeG.setAttribute('transform', `translate(${badgeX.toFixed(1)}, ${badgeY.toFixed(1)})`);

  const badgeRect = getOrCreateSvgEl(badgeG, 'rect', 'rect');
  badgeRect.setAttribute('width', String(badgeW));
  badgeRect.setAttribute('height', String(badgeH));
  badgeRect.setAttribute('rx', '4');
  badgeRect.setAttribute('fill', state.bgColor);
  badgeRect.setAttribute('stroke', state.borderColor);
  badgeRect.setAttribute('stroke-width', '1');

  const badgeText = getOrCreateSvgEl(badgeG, 'text', 'text');
  badgeText.setAttribute('x', String(badgeW / 2));
  badgeText.setAttribute('y', '13');
  badgeText.setAttribute('text-anchor', 'middle');
  badgeText.setAttribute('fill', state.accentColor);
  badgeText.setAttribute('font-size', '10');
  badgeText.setAttribute('font-family', FONT);
  badgeText.setAttribute('font-weight', '600');
  badgeText.textContent = `${Math.round(state.speedKmh)} km/h - ${Math.round(state.x)} m`;
}

export const ElevationProfileChart: React.FC<ElevationProfileChartProps> = ({
  isDark,
  sim,
  evaluation,
}) => {
  const { token } = theme.useToken();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ApexCharts | null>(null);
  const zoomRef = useRef<{ xMin: number; xMax: number; yMin: number; yMax: number; zoomed: boolean }>({
    xMin: 0,
    xMax: MODEL_LENGTH_M,
    yMin: 0,
    yMax: ELEV_MAX_M,
    zoomed: false,
  });

  const hillHex = isDark ? '#38bdf8' : '#2563eb';
  const primaryHex = hillHex;
  const warningHex = toHexColor(token.colorWarning, '#faad14');
  const errorHex = toHexColor(token.colorError, '#ff4d4f');
  const textSecondaryHex = toHexColor(token.colorTextSecondary, isDark ? '#a1a1aa' : '#64748b');
  const borderHex = toHexColor(token.colorBorderSecondary, isDark ? '#303030' : '#e2e8f0');
  const canvasBg = isDark ? '#0f172a' : '#fafafa';

  const accentColor =
    sim.brakeMode !== 'none'
      ? errorHex
      : sim.decelSource === 'en13803_curve'
      ? warningHex
      : primaryHex;
  const accentBg =
    sim.brakeMode !== 'none'
      ? toHexColor(token.colorErrorBg, isDark ? '#2a1215' : '#fff2f0')
      : sim.decelSource === 'en13803_curve'
      ? toHexColor(token.colorWarningBg, isDark ? '#2b2111' : '#fffbe6')
      : toHexColor(token.colorPrimaryBg, isDark ? '#111d2c' : '#e6f4ff');
  const accentBorder =
    sim.brakeMode !== 'none'
      ? toHexColor(token.colorErrorBorder, errorHex)
      : sim.decelSource === 'en13803_curve'
      ? toHexColor(token.colorWarningBorder, warningHex)
      : toHexColor(token.colorPrimaryBorder, primaryHex);
  const bodyFill = isDark ? '#1e293b' : '#ffffff';

  const liveMarkerState: LiveTrainMarkerState = {
    x: Number(sim.trainPositionM.toFixed(2)),
    y: Number(evaluation.en13803.elevationM.toFixed(2)),
    gradePermille: evaluation.en13803.gradePermille,
    speedKmh: sim.currentSpeedKmh,
    accentColor,
    bgColor: accentBg,
    borderColor: accentBorder,
    bodyFill,
  };
  const liveMarkerRef = useRef<LiveTrainMarkerState>(liveMarkerState);
  liveMarkerRef.current = liveMarkerState;

  const obsKey = sim.obstacles
    .map((o: ObstacleItem) => `${o.id}:${o.positionM.toFixed(1)}`)
    .join('|');
  const obstaclePositions = useMemo(
    () => sim.obstacles.map((o) => Number(o.positionM.toFixed(1))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [obsKey]
  );

  const syncOverlay = useCallback(() => {
    syncLiveElevationOverlay(wrapRef.current, chartRef.current, liveMarkerRef.current);
  }, []);

  const chartOptions = useMemo<ApexOptions>(() => {
    const xaxisAnnotations: NonNullable<ApexOptions['annotations']>['xaxis'] = CURVE_SUMMARIES.map(
      (c) => ({
        x: Math.round(c.startM),
        x2: Math.round(c.endM),
        fillColor: isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(22, 119, 255, 0.06)',
        borderColor: isDark ? 'rgba(56, 189, 248, 0.25)' : 'rgba(22, 119, 255, 0.22)',
        strokeDashArray: 3,
        label: {
          text: c.name,
          orientation: 'horizontal',
          position: 'top',
          offsetY: -2,
          style: {
            color: primaryHex,
            background: isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)',
            borderColor: isDark ? 'rgba(56, 189, 248, 0.3)' : 'rgba(22, 119, 255, 0.28)',
            fontFamily: FONT,
            fontSize: '10px',
            fontWeight: 600,
          },
        },
      })
    );

    obstaclePositions.forEach((posM) => {
      xaxisAnnotations.push({
        x: posM,
        borderColor: errorHex,
        borderWidth: 1.5,
        strokeDashArray: 3,
      });
    });

    const pointAnnotations: NonNullable<ApexOptions['annotations']>['points'] = [
      {
        x: 1010,
        y: 16.5,
        marker: { size: 0 },
        label: {
          text: '+30‰ - Rv 6000 m',
          borderColor: 'transparent',
          offsetY: 0,
          style: {
            color: warningHex,
            background: 'transparent',
            fontFamily: FONT,
            fontSize: '10px',
            fontWeight: 600,
          },
        },
      },
      {
        x: 1700,
        y: 23.7,
        marker: { size: 3.5, fillColor: hillHex, strokeColor: bodyFill, strokeWidth: 1.2 },
        label: {
          text: '+23.7 m - Rv 8000 m',
          borderColor: 'transparent',
          offsetY: 32,
          style: {
            color: hillHex,
            background: 'transparent',
            fontFamily: FONT,
            fontSize: '10.5px',
            fontWeight: 700,
          },
        },
      },
      {
        x: 2290,
        y: 15.8,
        marker: { size: 0 },
        label: {
          text: '-30‰',
          borderColor: 'transparent',
          offsetY: 0,
          style: {
            color: errorHex,
            background: 'transparent',
            fontFamily: FONT,
            fontSize: '10px',
            fontWeight: 600,
          },
        },
      },
      ...obstaclePositions.map((posM) => ({
        x: posM,
        y: Number(getTrackSampleAt(posM).elevationM.toFixed(2)),
        marker: {
          size: 4.5,
          fillColor: errorHex,
          strokeColor: bodyFill,
          strokeWidth: 1.5,
        },
      })),
    ];

    return {
      chart: {
        id: 'hsr-elevation-profile-chart',
        type: 'area',
        height: 224,
        background: 'transparent',
        fontFamily: FONT,
        foreColor: textSecondaryHex,
        animations: { enabled: false },
        events: {
          mounted: syncOverlay,
          updated: syncOverlay,
          zoomed: (_c, opts) => {
            const xMin =
              typeof opts?.xaxis?.min === 'number' ? opts.xaxis.min : zoomRef.current.xMin;
            const xMax =
              typeof opts?.xaxis?.max === 'number' ? opts.xaxis.max : zoomRef.current.xMax;
            const y0 = opts?.yaxis?.[0];
            const yMin = typeof y0?.min === 'number' ? y0.min : zoomRef.current.yMin;
            const yMax = typeof y0?.max === 'number' ? y0.max : zoomRef.current.yMax;
            zoomRef.current = {
              xMin,
              xMax,
              yMin,
              yMax,
              zoomed: xMax - xMin < MODEL_LENGTH_M - 0.5 || yMax - yMin < ELEV_MAX_M - 0.5,
            };
            syncOverlay();
          },
          scrolled: (_c, opts) => {
            if (opts?.xaxis) {
              zoomRef.current.xMin = opts.xaxis.min;
              zoomRef.current.xMax = opts.xaxis.max;
            }
            syncOverlay();
          },
          beforeResetZoom: () => {
            zoomRef.current = {
              xMin: 0,
              xMax: MODEL_LENGTH_M,
              yMin: 0,
              yMax: ELEV_MAX_M,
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
            selection: false,
            zoom: true,
            zoomin: true,
            zoomout: true,
            pan: true,
            reset: true,
          },
        },
      },
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: [hillHex],
      stroke: {
        curve: 'smooth',
        width: 2.6,
      },
      fill: {
        type: 'gradient',
        gradient: {
          shade: isDark ? 'dark' : 'light',
          type: 'vertical',
          shadeIntensity: 0.4,
          opacityFrom: isDark ? 0.36 : 0.28,
          opacityTo: 0.04,
          stops: [0, 88, 100],
        },
      },
      dataLabels: { enabled: false },
      grid: {
        borderColor: borderHex,
        strokeDashArray: 4,
        padding: { top: 8, right: 10, bottom: 2, left: 6 },
      },
      xaxis: {
        type: 'numeric',
        min: 0,
        max: MODEL_LENGTH_M,
        tickAmount: 6,
        labels: {
          formatter: (val) => `${Math.round(Number(val))} m`,
          style: { fontSize: '10.5px', fontFamily: FONT },
        },
        tooltip: { enabled: false },
      },
      yaxis: {
        min: 0,
        max: ELEV_MAX_M,
        tickAmount: 3,
        labels: {
          formatter: (val) => {
            const n = Math.round(Number(val));
            return n === 0 ? '0 m' : `+${n} m`;
          },
          style: { fontSize: '10.5px', fontFamily: FONT },
        },
      },
      tooltip: {
        enabled: true,
        theme: isDark ? 'dark' : 'light',
        x: {
          formatter: (v) => `Lý trình: ${Number(v).toFixed(1)} m`,
        },
        y: {
          formatter: (v) => `Cao độ: +${Number(v).toFixed(2)} m`,
        },
      },
      annotations: {
        xaxis: xaxisAnnotations,
        points: pointAnnotations,
      },
      series: [
        {
          name: 'Cao độ tuyến (m)',
          data: ELEVATION_SERIES_DATA,
        },
      ],
    };
  }, [isDark, hillHex, primaryHex, warningHex, errorHex, textSecondaryHex, borderHex, bodyFill, obstaclePositions, syncOverlay]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;

    const chart = new ApexCharts(el, chartOptions);
    chartRef.current = chart;
    void chart.render().then(() => syncOverlay());

    const observer = new ResizeObserver(() => {
      syncOverlay();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chartRef.current = null;
      chart.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const z = zoomRef.current;
    const nextOpts: ApexOptions = z.zoomed
      ? {
          ...chartOptions,
          xaxis: { ...(chartOptions.xaxis as Record<string, unknown>), min: z.xMin, max: z.xMax },
          yaxis: { ...(chartOptions.yaxis as Record<string, unknown>), min: z.yMin, max: z.yMax },
        }
      : chartOptions;
    void chart.updateOptions(nextOpts, false, false).then(() => syncOverlay());
  }, [chartOptions, syncOverlay]);

  useEffect(() => {
    syncOverlay();
  }, [
    sim.trainPositionM,
    sim.currentSpeedKmh,
    sim.brakeMode,
    sim.decelSource,
    evaluation.en13803.elevationM,
    evaluation.en13803.gradePermille,
    isDark,
    syncOverlay,
  ]);

  const gradeText = `${evaluation.en13803.gradePermille >= 0 ? '+' : ''}${evaluation.en13803.gradePermille.toFixed(1)}‰`;

  return (
    <div
      data-testid="elevation-apexchart-panel"
      style={{
        borderRadius: token.borderRadius,
        border: `1px solid ${token.colorBorderSecondary}`,
        background: canvasBg,
        padding: '10px 12px 4px',
      }}
    >
      <Flex justify="space-between" align="center" wrap="wrap" gap={6} style={{ marginBottom: 2 }}>
        <Typography.Text strong style={{ fontSize: 12.5 }}>
          Biểu đồ cao độ tàu & Trắc dọc tuyến
        </Typography.Text>
        <Typography.Text type="secondary" className="hsr-tabular" style={{ fontSize: 11.5, fontWeight: 600 }}>
          {`Cao độ: ${evaluation.en13803.elevationM.toFixed(1)} m - Dốc: ${gradeText}`}
        </Typography.Text>
      </Flex>
      <div ref={wrapRef} style={{ width: '100%', minHeight: 224 }} />
    </div>
  );
};
