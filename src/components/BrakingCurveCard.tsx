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
import type ApexCharts from 'apexcharts';
import type { ApexOptions } from 'apexcharts';
import ReactApexChart from 'react-apexcharts';
import {
  computeBrakingMetrics,
  getCorridorBrakingProfile,
  isObstacleOnProjectedRoute,
  MAX_SPEED_KMH,
  MODEL_LENGTH_CM,
  SCALE_METERS_PER_CM,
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
  positionCm: number;
  meters: number;
  serviceKmh: number | null;
  emergencyKmh: number | null;
  trailKmh: number | null;
}

const FONT = "'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const EXPORT_FILE_BASE = 'duong-cong-giam-sat-ham-tau';
const HATCH_PATTERN_ID = 'hsr-post-obstacle-hatch';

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

  const meters = Math.round(hoveredX * SCALE_METERS_PER_CM);
  const titleHtml = `<div class="apexcharts-tooltip-title" style="font-family:${FONT};font-size:11.5px;padding:4px 8px;margin:0;">${hoveredX.toFixed(1)} cm (${meters.toLocaleString('vi-VN')} m)</div>`;

  const hidden = new Set(w.globals.collapsedSeriesIndices ?? []);
  const rowsHtml: string[] = [];

  (w.config.series ?? []).forEach((s, idx) => {
    if (hidden.has(idx) || !Array.isArray(s.data) || s.data.length === 0) return;
    // Tìm điểm gần nhất trên từng chuỗi; chuỗi quỹ đạo chỉ hiện khi con trỏ ở vùng tương ứng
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
    const maxSnapDist = idx === 2 ? 1.5 : 2.5;
    if (minDiff > maxSnapDist) return;

    const color = w.globals.colors?.[idx] ?? '#282460';
    const name = escapeHtml(s.name ?? '');
    rowsHtml.push(
      `<div class="apexcharts-tooltip-series-group apexcharts-active" style="display:flex;align-items:center;order:${idx + 1};font-family:${FONT};font-size:11.5px;padding:2px 8px;line-height:1.35;">` +
        `<span class="apexcharts-tooltip-marker" style="background-color:${color};width:9px;height:9px;margin-right:6px;"></span>` +
        `<div class="apexcharts-tooltip-text" style="line-height:1.35;">` +
          `<div class="apexcharts-tooltip-y-group" style="padding:0;">` +
            `<span class="apexcharts-tooltip-text-y-label">${name}: </span>` +
            `<span class="apexcharts-tooltip-text-y-value" style="margin-left:2px;">${Math.round(nearest.y)} km/h</span>` +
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
  minLabelSpanCm: number;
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
  const showLabel = Boolean(cfg.labelText) && cfg.x2 - cfg.x >= cfg.minLabelSpanCm;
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
  const chartWrapRef = useRef<HTMLDivElement | null>(null);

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
  const nearestCm = nearestBlocking?.positionCm ?? MODEL_LENGTH_CM;

  const secondaryObstaclesAhead = useMemo(
    () =>
      sim.obstacles.filter(
        (obs) =>
          obs.id !== nearestBlocking?.id &&
          isObstacleOnProjectedRoute(sim, obs) &&
          obs.positionCm >= sim.trainPositionCm - 2
      ),
    [sim, nearestBlocking?.id]
  );

  const points = useMemo(
    () => getCorridorBrakingProfile(hasBlockingAhead, nearestCm),
    [hasBlockingAhead, nearestCm]
  );

  const serviceSeriesData = useMemo<TrajectoryPoint[]>(
    () =>
      points.map((p) => ({
        x: Number(p.cm.toFixed(2)),
        y: Number(p.serviceSpeedKmh.toFixed(1)),
      })),
    [points]
  );

  const emergencySeriesData = useMemo<TrajectoryPoint[]>(
    () =>
      points.map((p) => ({
        x: Number(p.cm.toFixed(2)),
        y: Number(p.emergencySpeedKmh.toFixed(1)),
      })),
    [points]
  );

  // Quỹ đạo bao gồm lịch sử đường chạy và vị trí tàu hiện tại (1 điểm khi chưa di chuyển/sau reset)
  const trailSeriesData = useMemo<TrajectoryPoint[]>(() => {
    const base = Array.isArray(sim.trailPoints) ? sim.trailPoints : [];
    const livePt: TrajectoryPoint = {
      x: Number(sim.trainPositionCm.toFixed(2)),
      y: Number(sim.currentSpeedKmh.toFixed(1)),
    };
    if (base.length === 0) return [livePt];
    const last = base[base.length - 1];
    if (Math.abs(last.x - livePt.x) < 0.02 && Math.abs(last.y - livePt.y) < 0.2) {
      return base;
    }
    return [...base, livePt];
  }, [sim.trailPoints, sim.trainPositionCm, sim.currentSpeedKmh]);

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
        name: t.curve.trainTrail,
        type: 'line' as const,
        data: trailSeriesData,
      },
    ],
    [
      t.curve.serviceCurve,
      t.curve.emergencyCurve,
      t.curve.trainTrail,
      serviceSeriesData,
      emergencySeriesData,
      trailSeriesData,
    ]
  );

  const warningHex = toHexColor(token.colorWarning, '#faad14');
  const errorHex = toHexColor(token.colorError, '#ff4d4f');
  const successHex = toHexColor(token.colorSuccess, '#52c41a');
  // Màu chấm đầu tàu ưu tiên phản ánh đúng chế độ hãm đang dùng: hãm thường -> cam, hãm khẩn cấp -> đỏ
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

  const handleChartRender = useCallback(() => {
    syncHatchPattern(
      chartWrapRef.current,
      hatchColorsRef.current.bg,
      hatchColorsRef.current.stripe
    );
  }, []);

  useEffect(() => {
    syncHatchPattern(chartWrapRef.current, hatchBgRgba, hatchStripeRgba);
  }, [hatchBgRgba, hatchStripeRgba, hasBlockingAhead, nearestCm]);

  const zoneRefSpeedKmh = Math.max(sim.currentSpeedKmh, sim.targetSpeedKmh);
  const zoneMetrics = useMemo(
    () => computeBrakingMetrics(zoneRefSpeedKmh),
    [zoneRefSpeedKmh]
  );

  const options = useMemo<ApexOptions>(() => {
    const xaxisAnnotations: NonNullable<ApexOptions['annotations']>['xaxis'] = [];

    if (hasBlockingAhead && nearestBlocking) {
      const warningStartCm = Math.max(
        0,
        Math.min(nearestCm, nearestCm - zoneMetrics.warningHorizonCm)
      );
      const dangerStartCm = Math.max(
        warningStartCm,
        Math.min(nearestCm, nearestCm - zoneMetrics.dangerThresholdCm)
      );

      // 1) Khung vùng Đèn cam (Hãm thường)
      if (dangerStartCm - warningStartCm > 0.3) {
        xaxisAnnotations.push(
          buildZoneAnnotation({
            x: warningStartCm,
            x2: dangerStartCm,
            fillColor: toRgba(warningHex, isDark ? 0.14 : 0.09),
            borderColor: toRgba(warningHex, isDark ? 0.65 : 0.55),
            strokeDashArray: 4,
            labelText: t.curve.cautionZoneLabel,
            minLabelSpanCm: 2.5,
            labelColor: isDark ? '#fff7e6' : '#ad4e00',
            labelBg: isDark ? 'rgba(250, 173, 20, 0.25)' : 'rgba(255, 251, 230, 0.92)',
            labelBorder: toRgba(warningHex, isDark ? 0.75 : 0.65),
            offsetX: 4,
            offsetY: -38,
          })
        );
      }

      // 2) Khung vùng Đèn đỏ (Bắt buộc Hãm khẩn cấp)
      if (nearestCm - dangerStartCm > 0.3) {
        xaxisAnnotations.push(
          buildZoneAnnotation({
            x: dangerStartCm,
            x2: nearestCm,
            fillColor: toRgba(errorHex, isDark ? 0.14 : 0.09),
            borderColor: toRgba(errorHex, isDark ? 0.65 : 0.55),
            strokeDashArray: 4,
            labelText: t.curve.dangerZoneLabel,
            minLabelSpanCm: 4.5,
            labelColor: isDark ? '#fff1f0' : '#a8071a',
            labelBg: isDark ? 'rgba(255, 77, 79, 0.25)' : 'rgba(255, 241, 240, 0.92)',
            labelBorder: toRgba(errorHex, isDark ? 0.75 : 0.65),
          })
        );
      }

      // 3) Khu sau khi qua vật cản (kẻ sọc chéo - chưa tính tới)
      if (nearestCm < MODEL_LENGTH_CM) {
        xaxisAnnotations.push(
          buildZoneAnnotation({
            x: nearestCm,
            x2: MODEL_LENGTH_CM,
            fillColor: `url(#${HATCH_PATTERN_ID})`,
            borderColor: toRgba(textTertiaryHex, isDark ? 0.45 : 0.35),
            strokeDashArray: 3,
            labelText: t.curve.postObstacleZoneLabel,
            minLabelSpanCm: 18,
            labelColor: textSecondaryHex,
            labelBg: isDark ? 'rgba(30, 41, 59, 0.88)' : 'rgba(255, 255, 255, 0.92)',
            labelBorder: toRgba(textTertiaryHex, isDark ? 0.55 : 0.45),
            labelWeight: 500,
            offsetX: 8,
          })
        );
      }

      xaxisAnnotations.push({
        x: nearestCm,
        borderColor: errorHex,
        borderWidth: 2,
        strokeDashArray: 4,
        label: {
          text: `${t.obstacleCaption} ${nearestBlocking.positionCm.toFixed(0)} cm`,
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

    secondaryObstaclesAhead.forEach((obs) => {
      xaxisAnnotations.push({
        x: obs.positionCm,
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
          mounted: handleChartRender,
          updated: handleChartRender,
        },
        zoom: {
          enabled: true,
          type: 'x',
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
      colors: [warningHex, errorHex, successHex],
      stroke: {
        curve: 'straight',
        width: [2, 2.2, 2.8],
        dashArray: ['6 4', 0, 0],
      },
      markers: {
        // Giữ size = 0 cho mọi chuỗi line để ApexCharts luôn cập nhật moveDynamicPointOnHover & vị trí tooltip đúng theo con trỏ;
        // chấm vị trí đầu tàu trên quỹ đạo vẽ riêng qua annotations.points.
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
        max: MODEL_LENGTH_CM,
        tickAmount: 4,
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
          formatter: (val) => `${Math.round(Number(val))} cm`,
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
        tickAmount: 7,
        labels: {
          style: {
            colors: textTertiaryHex,
            fontFamily: FONT,
            fontSize: '11px',
          },
          formatter: (val) => `${Math.round(val)}`,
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
        points: [
          {
            x: Number(sim.trainPositionCm.toFixed(2)),
            y: Number(sim.currentSpeedKmh.toFixed(1)),
            marker: {
              size: 6,
              fillColor: dotColorHex,
              strokeColor: bgContainerHex,
              strokeWidth: 2,
              shape: 'circle',
            },
          },
        ],
      },
    };
  }, [
    isDark,
    warningHex,
    errorHex,
    successHex,
    dotColorHex,
    bgContainerHex,
    textSecondaryHex,
    textTertiaryHex,
    borderHex,
    hasBlockingAhead,
    nearestBlocking,
    nearestCm,
    zoneMetrics.warningHorizonCm,
    zoneMetrics.dangerThresholdCm,
    handleChartRender,
    secondaryObstaclesAhead,
    sim.trainPositionCm,
    sim.currentSpeedKmh,
    t.obstacleCaption,
    t.curve.xAxis,
    t.curve.yAxis,
    t.curve.csvPosCol,
    t.curve.cautionZoneLabel,
    t.curve.dangerZoneLabel,
    t.curve.postObstacleZoneLabel,
  ]);

  // Tổng hợp bảng & nội dung CSV khớp hoàn chỉnh cả đường cong hãm và quỹ đạo tàu chạy
  const csvBundle = useMemo(() => {
    const byX = new Map<number, CsvPreviewRow>();
    const getOrCreate = (x: number) => {
      const rx = Number(x.toFixed(2));
      let row = byX.get(rx);
      if (!row) {
        row = {
          key: String(rx),
          positionCm: rx,
          meters: Math.round(rx * SCALE_METERS_PER_CM),
          serviceKmh: null,
          emergencyKmh: null,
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
    trailSeriesData.forEach((p) => {
      getOrCreate(p.x).trailKmh = p.y;
    });

    const sortedRows = Array.from(byX.values()).sort((a, b) => a.positionCm - b.positionCm);
    const headers = [
      t.curve.csvPosCol,
      t.curve.csvActualMetersCol,
      `${t.curve.serviceCurve} (km/h)`,
      `${t.curve.emergencyCurve} (km/h)`,
      `${t.curve.trainTrail} (km/h)`,
    ];
    const csvLines = [
      headers.join(','),
      ...sortedRows.map((r) =>
        [
          r.positionCm,
          r.meters,
          r.serviceKmh ?? '',
          r.emergencyKmh ?? '',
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
  }, [detailModalOpen, detailFormat, isDark, options, series, sim.running, capturePreview]);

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
        style={
          {
            background: token.colorBgLayout,
            border: `1px solid ${token.colorBorderSecondary}`,
            borderRadius: token.borderRadius,
            padding: '8px 8px 4px',
            minHeight: 282,
            '--apx-accent': token.colorPrimary,
            '--hsr-accent': token.colorPrimary,
            '--hsr-accent-bg': token.colorPrimaryBg,
          } as React.CSSProperties
        }
      >
        <ReactApexChart
          type="line"
          options={options}
          series={series}
          height={270}
          width="100%"
          chartRef={chartRef}
        />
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
              {`${t.curve.currentState}: ${sim.trainPositionCm.toFixed(1)} cm (${Math.round(sim.currentSpeedKmh)} km/h)`}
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
                scroll={{ x: 640 }}
                dataSource={csvBundle.rows}
                columns={[
                  {
                    title: t.curve.csvPosCol,
                    dataIndex: 'positionCm',
                    key: 'positionCm',
                    width: 90,
                    render: (v: number) => (
                      <span className="hsr-tabular">{v.toFixed(1)}</span>
                    ),
                  },
                  {
                    title: t.curve.csvActualMetersCol,
                    dataIndex: 'meters',
                    key: 'meters',
                    width: 115,
                    render: (v: number) => (
                      <span className="hsr-tabular">{v.toLocaleString('vi-VN')}</span>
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
