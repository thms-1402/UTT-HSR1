import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip, theme } from 'antd';
import type { TranslationPack } from '../i18n/translations';
import type { ObstacleItem, ObstacleType } from '../types/signalling';

export interface RadialMenuAnchor {
  seq: number;
  obstacle: ObstacleItem;
  x: number;
  y: number;
}

interface ObstacleRadialMenuProps {
  target: RadialMenuAnchor | null;
  isDark: boolean;
  t: TranslationPack;
  onSelectType: (obstacleId: string, type: ObstacleType) => void;
  onDelete: (obstacleId: string) => void;
  onClosed: () => void;
}

const SIZE = 260;
const CX = SIZE / 2;
const CY = SIZE / 2;
const R_OUT = 102;
const R_IN = 37;
const R_ICON = (R_IN + R_OUT) / 2;
const HALF_GAP_PX = 2.1;
const CLOSE_ANIM_MS = 560;

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function buildSectorPath(startDeg: number, endDeg: number): string {
  const dOut = (Math.asin(HALF_GAP_PX / R_OUT) * 180) / Math.PI;
  const dIn = (Math.asin(HALF_GAP_PX / R_IN) * 180) / Math.PI;

  const p1 = polarToCartesian(CX, CY, R_OUT, startDeg + dOut);
  const p2 = polarToCartesian(CX, CY, R_OUT, endDeg - dOut);
  const p3 = polarToCartesian(CX, CY, R_IN, endDeg - dIn);
  const p4 = polarToCartesian(CX, CY, R_IN, startDeg + dIn);

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${R_OUT} ${R_OUT} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${R_IN} ${R_IN} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

type RadialOptionKey = ObstacleType | 'delete';

interface RadialSectorSpec {
  key: RadialOptionKey;
  startDeg: number;
  endDeg: number;
  midDeg: number;
  tooltipPlacement: 'top' | 'right' | 'bottom' | 'left';
}

const SECTORS: RadialSectorSpec[] = [
  { key: 'tree', startDeg: -45, endDeg: 45, midDeg: 0, tooltipPlacement: 'top' },
  { key: 'rock', startDeg: 45, endDeg: 135, midDeg: 90, tooltipPlacement: 'right' },
  { key: 'delete', startDeg: 135, endDeg: 225, midDeg: 180, tooltipPlacement: 'bottom' },
  { key: 'bus', startDeg: 225, endDeg: 315, midDeg: 270, tooltipPlacement: 'left' },
];

function renderOptionIcon(key: RadialOptionKey, stroke: string) {
  switch (key) {
    case 'tree':
      return (
        <svg width={26} height={26} viewBox="-13 -13 26 26">
          <g fill="none" stroke={stroke} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
            <polygon points="0,-11 -8.5,-1 -4,-1 -9.5,6 9.5,6 4,-1 8.5,-1" />
            <line x1={0} y1={6} x2={0} y2={11} />
            <line x1={-3.5} y1={11} x2={3.5} y2={11} />
          </g>
        </svg>
      );
    case 'rock':
      return (
        <svg width={26} height={26} viewBox="-13 -13 26 26">
          <g fill="none" stroke={stroke} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
            <polygon points="-12,9 -9,-5 -1,-11 9,-4 12,9" />
            <polyline points="-4,-9 0,0 5,9" />
          </g>
        </svg>
      );
    case 'bus':
      return (
        <svg width={26} height={26} viewBox="-13 -13 26 26">
          <g fill="none" stroke={stroke} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
            <rect x={-10.5} y={-7} width={21} height={12.5} rx={2.5} />
            <line x1={-10.5} y1={0} x2={10.5} y2={0} />
            <line x1={-3.5} y1={-7} x2={-3.5} y2={0} />
            <line x1={3.5} y1={-7} x2={3.5} y2={0} />
            <circle cx={-5.5} cy={7.5} r={2} />
            <circle cx={5.5} cy={7.5} r={2} />
          </g>
        </svg>
      );
    case 'delete':
      return (
        <svg width={26} height={26} viewBox="-13 -13 26 26">
          <g fill="none" stroke={stroke} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
            <polyline points="-9,-6 9,-6" />
            <path d="M -4,-6 L -4,-9.5 C -4,-10.3 -3.3,-11 -2.5,-11 L 2.5,-11 C 3.3,-11 4,-10.3 4,-9.5 L 4,-6" />
            <path d="M -7,-6 L -6,9.5 C -6,10.3 -5.3,11 -4.5,11 L 4.5,11 C 5.3,11 6,10.3 6,9.5 L 7,-6" />
            <line x1={-2.5} y1={-2} x2={-2.5} y2={7} />
            <line x1={2.5} y1={-2} x2={2.5} y2={7} />
          </g>
        </svg>
      );
  }
}

export const ObstacleRadialMenu: React.FC<ObstacleRadialMenuProps> = ({
  target,
  isDark,
  t,
  onSelectType,
  onDelete,
  onClosed,
}) => {
  const { token } = theme.useToken();
  const [rendered, setRendered] = useState<RadialMenuAnchor | null>(target);
  const [closing, setClosing] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<RadialOptionKey | null>(null);
  const [centerHovered, setCenterHovered] = useState(false);
  const renderedSeqRef = useRef<number | null>(target?.seq ?? null);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;

  useEffect(() => {
    if (!target) return;
    if (renderedSeqRef.current !== target.seq) {
      renderedSeqRef.current = target.seq;
      setClosing(false);
      setHoveredKey(null);
      setCenterHovered(false);
    }
    setRendered(target);
  }, [target]);

  const startClosing = React.useCallback(() => {
    if (closing || !rendered) return;
    setClosing(true);
    setHoveredKey(null);
    setCenterHovered(false);
  }, [closing, rendered]);

  useEffect(() => {
    if (!target && rendered && !closing) {
      startClosing();
    }
  }, [target, rendered, closing, startClosing]);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => {
      renderedSeqRef.current = null;
      setRendered(null);
      setClosing(false);
      onClosedRef.current();
    }, CLOSE_ANIM_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  useEffect(() => {
    if (!rendered || closing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        startClosing();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rendered, closing, startClosing]);

  if (!rendered || typeof document === 'undefined') return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampedX = Math.max(SIZE / 2 + 8, Math.min(vw - SIZE / 2 - 8, rendered.x));
  const clampedY = Math.max(SIZE / 2 + 8, Math.min(vh - SIZE / 2 - 8, rendered.y));

  const labelMap: Record<RadialOptionKey, string> = {
    tree: t.obstacleTypes.tree,
    bus: t.obstacleTypes.bus,
    rock: t.obstacleTypes.rock,
    delete: t.actions.removeSelectedObstacle,
  };

  const baseGlassBg = isDark ? 'rgba(30, 41, 59, 0.58)' : 'rgba(255, 255, 255, 0.58)';
  const hoverGlassBg = isDark ? 'rgba(51, 65, 85, 0.78)' : 'rgba(241, 245, 249, 0.8)';
  const activeGlassBg = isDark ? 'rgba(246, 147, 34, 0.24)' : 'rgba(235, 234, 248, 0.78)';
  const deleteHoverBg = isDark ? 'rgba(255, 77, 79, 0.28)' : 'rgba(255, 241, 240, 0.82)';
  const sliceBorder = isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.14)';
  const baseIconStroke = isDark ? '#e2e8f0' : '#2c3e50';

  const handleOptionClick = (key: RadialOptionKey) => {
    if (closing) return;
    const obsId = rendered.obstacle.id;
    if (key === 'delete') {
      onDelete(obsId);
    } else {
      setRendered((prev) =>
        prev ? { ...prev, obstacle: { ...prev.obstacle, type: key } } : prev
      );
      onSelectType(obsId, key);
    }
    startClosing();
  };

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1050,
        pointerEvents: closing ? 'none' : 'auto',
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        startClosing();
      }}
    >
      <div
        key={rendered.seq}
        className={closing ? 'hsr-radial-menu--closing' : 'hsr-radial-menu--open'}
        style={{
          position: 'fixed',
          left: clampedX - SIZE / 2,
          top: clampedY - SIZE / 2,
          width: SIZE,
          height: SIZE,
          pointerEvents: 'none',
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {SECTORS.map((sec, idx) => {
          const isDelete = sec.key === 'delete';
          const isActive = !isDelete && rendered.obstacle.type === sec.key;
          const isHovered = hoveredKey === sec.key;

          const bg = isDelete
            ? isHovered
              ? deleteHoverBg
              : baseGlassBg
            : isActive
            ? activeGlassBg
            : isHovered
            ? hoverGlassBg
            : baseGlassBg;

          const borderStroke = isDelete
            ? isHovered
              ? token.colorError
              : sliceBorder
            : isActive
            ? token.colorPrimary
            : sliceBorder;

          const iconStroke = isDelete
            ? token.colorError
            : isActive
            ? token.colorPrimary
            : baseIconStroke;

          const iconPos = polarToCartesian(CX, CY, R_ICON, sec.midDeg);
          const d = buildSectorPath(sec.startDeg, sec.endDeg);

          return (
            <div
              key={sec.key}
              className="hsr-radial-sector"
              style={{ '--sector-idx': idx } as React.CSSProperties}
            >
              <button
                type="button"
                aria-label={labelMap[sec.key]}
                className="hsr-radial-sector-btn"
                style={{
                  clipPath: `path('${d}')`,
                  backgroundColor: bg,
                  pointerEvents: closing ? 'none' : 'auto',
                }}
                onMouseEnter={() => setHoveredKey(sec.key)}
                onMouseLeave={() => setHoveredKey((prev) => (prev === sec.key ? null : prev))}
                onClick={(e) => {
                  e.stopPropagation();
                  handleOptionClick(sec.key);
                }}
              >
                <svg
                  width={SIZE}
                  height={SIZE}
                  viewBox={`0 0 ${SIZE} ${SIZE}`}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    display: 'block',
                  }}
                >
                  <path
                    d={d}
                    fill="none"
                    stroke={borderStroke}
                    strokeWidth={isActive ? 2.8 : 2}
                  />
                </svg>

                <Tooltip
                  title={
                    isActive
                      ? `${labelMap[sec.key]} (${t.controls.autoAtpSelectedText})`
                      : labelMap[sec.key]
                  }
                  placement={sec.tooltipPlacement}
                  open={isHovered && !closing}
                  styles={{ root: { pointerEvents: 'none' } }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      left: iconPos.x - 18,
                      top: iconPos.y - 18,
                      width: 36,
                      height: 36,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {renderOptionIcon(sec.key, iconStroke)}
                  </span>
                </Tooltip>
              </button>
            </div>
          );
        })}

        {/* Nút Hủy (✕) ở tâm: kính mờ đồng bộ bánh xe, không gradient */}
        <div className="hsr-radial-center-wrap">
          <div className="hsr-radial-center-bg">
            <Tooltip
              title={t.controls.radialCancelLabel}
              placement="bottom"
              open={centerHovered && !closing}
              styles={{ root: { pointerEvents: 'none' } }}
            >
              <button
                type="button"
                aria-label={t.controls.radialCancelLabel}
                className="hsr-radial-center-btn"
                style={{
                  backgroundColor: centerHovered ? hoverGlassBg : baseGlassBg,
                  border: `1px solid ${centerHovered ? token.colorPrimary : sliceBorder}`,
                  boxShadow: isDark
                    ? '0 4px 14px rgba(0, 0, 0, 0.35)'
                    : '0 4px 14px rgba(15, 23, 42, 0.14)',
                  pointerEvents: closing ? 'none' : 'auto',
                }}
                onMouseEnter={() => setCenterHovered(true)}
                onMouseLeave={() => setCenterHovered(false)}
                onClick={(e) => {
                  e.stopPropagation();
                  startClosing();
                }}
              >
                <span className="hsr-radial-cancel-icon">
                  <svg width={20} height={20} viewBox="-10 -10 20 20">
                    <line
                      x1={-7.5}
                      y1={-7.5}
                      x2={7.5}
                      y2={7.5}
                      stroke={centerHovered ? token.colorPrimary : baseIconStroke}
                      strokeWidth={2.2}
                      strokeLinecap="round"
                    />
                    <line
                      x1={7.5}
                      y1={-7.5}
                      x2={-7.5}
                      y2={7.5}
                      stroke={centerHovered ? token.colorPrimary : baseIconStroke}
                      strokeWidth={2.2}
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
