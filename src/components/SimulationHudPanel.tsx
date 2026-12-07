import React from 'react';
import {
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  StopOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  Flex,
  Row,
  Space,
  Statistic,
  Tag,
  Typography,
  theme,
} from 'antd'
import { MAX_SPEED_KMH } from '../engine/physics';
import type { TranslationPack } from '../i18n/translations';
import type {
  BrakeMode,
  SignalAspect,
  SignallingEvaluation,
  SimulationState,
} from '../types/signalling';

interface SimulationHudPanelProps {
  t: TranslationPack;
  sim: SimulationState;
  evaluation: SignallingEvaluation;
  onSetBrake: (mode: BrakeMode) => void;
}

const FONT = "'Be Vietnam Pro', sans-serif";

function getAspectColors(
  aspect: SignalAspect,
  token: ReturnType<typeof theme.useToken>['token']
) {
  if (aspect === 'safe') {
    return {
      color: token.colorSuccess,
      bg: token.colorSuccessBg,
      border: token.colorSuccessBorder,
      tag: 'success' as const,
      alertType: 'success' as const,
    };
  }
  if (aspect === 'risk') {
    return {
      color: token.colorWarning,
      bg: token.colorWarningBg,
      border: token.colorWarningBorder,
      tag: 'warning' as const,
      alertType: 'warning' as const,
    };
  }
  return {
    color: token.colorError,
    bg: token.colorErrorBg,
    border: token.colorErrorBorder,
    tag: 'error' as const,
    alertType: 'error' as const,
  };
}

function renderAspectIcon(aspect: SignalAspect) {
  if (aspect === 'safe') return <CheckCircleOutlined />;
  if (aspect === 'risk') return <ExclamationCircleOutlined />;
  return <WarningOutlined />;
}

const SpeedometerGauge: React.FC<{
  speedKmh: number;
  atpCeilingKmh: number;
  aspect: SignalAspect;
  speedLabel: string;
}> = ({ speedKmh, atpCeilingKmh, aspect, speedLabel }) => {
  const { token } = theme.useToken();
  const aspectColor = getAspectColors(aspect, token).color;

  const cx = 110;
  const cy = 104;
  const r = 78;
  const startAngle = -210;
  const sweepAngle = 240;

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const arcPoint = (deg: number, radius = r) => ({
    x: cx + radius * Math.cos(toRad(deg)),
    y: cy + radius * Math.sin(toRad(deg)),
  });

  const describeArc = (startDeg: number, endDeg: number, radius = r) => {
    const start = arcPoint(startDeg, radius);
    const end = arcPoint(endDeg, radius);
    const largeArc = endDeg - startDeg > 180 ? 1 : 0;
    return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y}`;
  };

  const clampedSpeed = Math.max(0, Math.min(MAX_SPEED_KMH, speedKmh));
  const speedEndDeg = startAngle + (clampedSpeed / MAX_SPEED_KMH) * sweepAngle;
  const ceilingDeg =
    startAngle + (Math.min(MAX_SPEED_KMH, atpCeilingKmh) / MAX_SPEED_KMH) * sweepAngle;
  const needleTip = arcPoint(speedEndDeg, r - 30);

  return (
    <svg
      viewBox="0 0 220 160"
      style={{ width: '100%', maxWidth: 220, display: 'block', margin: '0 auto' }}
    >
      <path
        d={describeArc(startAngle, startAngle + sweepAngle)}
        fill="none"
        stroke={token.colorFillSecondary}
        strokeWidth={11}
        strokeLinecap="round"
      />

      <path
        d={describeArc(startAngle, ceilingDeg, r + 9)}
        fill="none"
        stroke={token.colorPrimaryBorder}
        strokeWidth={3}
        strokeLinecap="round"
      />

      {clampedSpeed > 1 && (
        <path
          d={describeArc(startAngle, speedEndDeg)}
          fill="none"
          stroke={aspect === 'safe' ? token.colorPrimary : aspectColor}
          strokeWidth={11}
          strokeLinecap="round"
        />
      )}

      {[0, 50, 100, 150, 200, 250, 300, 350].map((tick) => {
        const deg = startAngle + (tick / MAX_SPEED_KMH) * sweepAngle;
        const p1 = arcPoint(deg, r - 12);
        const p2 = arcPoint(deg, r - 6);
        const pt = arcPoint(deg, r - 21);
        return (
          <g key={tick}>
            <line
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke={token.colorTextQuaternary}
              strokeWidth={1.5}
            />
            <text
              x={pt.x}
              y={pt.y + 3}
              textAnchor="middle"
              fill={token.colorTextTertiary}
              fontSize={9}
              fontFamily={FONT}
            >
              {tick}
            </text>
          </g>
        );
      })}

      <line
        x1={cx}
        y1={cy}
        x2={needleTip.x}
        y2={needleTip.y}
        stroke={token.colorText}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      <circle cx={cx} cy={cy} r={4.5} fill={token.colorPrimary} />

      <text
        x={cx}
        y={cy + 30}
        textAnchor="middle"
        fill={token.colorText}
        fontSize={28}
        fontFamily={FONT}
        fontWeight={700}
      >
        {Math.round(speedKmh)}
      </text>
      <text
        x={cx}
        y={cy + 46}
        textAnchor="middle"
        fill={token.colorTextSecondary}
        fontSize={10.5}
        fontFamily={FONT}
        fontWeight={500}
      >
        {`km/h. ${speedLabel}`}
      </text>
    </svg>
  );
};

export const SimulationHudPanel: React.FC<SimulationHudPanelProps> = ({
  t,
  sim,
  evaluation,
  onSetBrake,
}) => {
  const { token } = theme.useToken();
  const aspect = evaluation.aspect;
  const cfg = getAspectColors(aspect, token);

  const hasObstacles = sim.obstacles.length > 0;
  const hasBlockingOnRoute = evaluation.onActiveRoute;

  const signalOrder: SignalAspect[] = ['danger', 'risk', 'safe'];
  const legendOrder: SignalAspect[] = ['safe', 'risk', 'danger'];

  return (
    <Card className={aspect === 'danger' ? 'hsr-danger-pulse' : undefined}>
      {/* Thanh cảnh báo tổng hợp trên cùng */}
      <Alert
        className="hsr-hud-alert"
        type={cfg.alertType}
        showIcon
        icon={renderAspectIcon(aspect)}
        style={{ marginBottom: 16 }}
        title={
          <Space size={8} wrap>
            <Typography.Text strong style={{ fontSize: 15 }}>
              {t.bannerTitles[aspect]}
            </Typography.Text>
            {sim.brakeMode !== 'none' && (
              <Tag
                color={sim.brakeMode === 'emergency' ? 'error' : 'warning'}
                style={{ margin: 0 }}
              >
                {sim.brakeMode === 'emergency'
                  ? t.actions.applyEmergencyBrake
                  : t.actions.applyServiceBrake}
              </Tag>
            )}
            {sim.decelSource === 'en13803_curve' && (
              <Tag color="processing" style={{ margin: 0 }}>
                {`${t.metrics.en13803CurveDecelTag}: ${Math.round(evaluation.en13803.en13803LookaheadCeilingKmh)} km/h`}
              </Tag>
            )}
            <Tag
              style={
                sim.autoAtp
                  ? {
                    margin: 0,
                    color: token.colorPrimary,
                    background: token.colorPrimaryBg,
                    borderColor: token.colorPrimaryBorder,
                  }
                  : { margin: 0 }
              }
            >
              {`${t.controls.autoAtp}: ${sim.autoAtp
                ? sim.autoAtpBrakeMode === 'service'
                  ? t.actions.applyServiceBrake
                  : t.actions.applyEmergencyBrake
                : t.controls.autoAtpOffTag
                }`}
            </Tag>
          </Space>
        }
        description={
          aspect === 'safe' && hasObstacles && !evaluation.hasAnyBlockingObstacle
            ? t.otherTrackSafeSubtitle
            : t.bannerSubtitles[aspect]
        }
        action={
          <Space wrap size={8}>
            {sim.brakeMode !== 'none' ? (
              <Button type="primary" ghost onClick={() => onSetBrake('none')}>
                {t.actions.releaseBrake}
              </Button>
            ) : (
              <>
                <Button icon={<StopOutlined />} onClick={() => onSetBrake('service')}>
                  {t.actions.applyServiceBrake}
                </Button>
                <Button
                  danger
                  type="primary"
                  icon={<ThunderboltOutlined />}
                  onClick={() => onSetBrake('emergency')}
                >
                  {t.actions.applyEmergencyBrake}
                </Button>
              </>
            )}
          </Space>
        }
      />

      {/* Hàng thông số: Đồng hồ tốc độ + Chỉ số + Bảng cảnh báo */}
      <Row gutter={[16, 16]} align="stretch">
        <Col xs={24} md={8} xl={5}>
          <Card
            size="small"
            style={{
              height: '100%',
              background: token.colorBgLayout,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            styles={{ body: { width: '100%', padding: '10px 8px' } }}
          >
            <SpeedometerGauge
              speedKmh={sim.currentSpeedKmh}
              atpCeilingKmh={evaluation.atpCeilingKmh}
              aspect={aspect}
              speedLabel={t.speedLabel}
            />
          </Card>
        </Col>

        <Col xs={24} md={16} xl={10}>
          <Row gutter={[12, 12]}>
            <Col xs={24} sm={12}>
              <Card size="small">
                <Statistic
                  title={t.speedLabel}
                  value={Math.round(sim.currentSpeedKmh)}
                  suffix="km/h"
                  className="hsr-tabular"
                />
              </Card>
            </Col>

            <Col xs={24} sm={12}>
              <Card
                size="small"
                style={{
                  borderColor: hasBlockingOnRoute ? token.colorErrorBorder : undefined,
                  background: hasBlockingOnRoute ? token.colorErrorBg : undefined,
                }}
              >
                <Statistic
                  title={t.hazardLabel}
                  value={
                    hasObstacles
                      ? hasBlockingOnRoute
                        ? sim.obstacles.length > 1
                          ? `${t.obstacleHazard} (${sim.obstacles.length})`
                          : t.obstacleHazard
                        : t.otherTrackHazard
                      : t.noHazard
                  }
                  styles={{
                    content: {
                      color: hasBlockingOnRoute ? token.colorError : token.colorSuccess,
                      fontSize: 20,
                    },
                  }}
                />
              </Card>
            </Col>

            <Col xs={24} sm={12}>
              <Card size="small">
                <Statistic
                  title={t.metrics.distanceToObstacle}
                  value={
                    evaluation.distanceToObstacleM !== null
                      ? Math.round(evaluation.distanceToObstacleM)
                      : '-'
                  }
                  suffix={evaluation.distanceToObstacleM !== null ? 'm' : undefined}
                  className="hsr-tabular"
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {evaluation.distanceToObstacleM !== null
                    ? `${evaluation.distanceToObstacleM.toFixed(1)} m`
                    : t.metrics.clearAhead}
                </Typography.Text>
              </Card>
            </Col>

            <Col xs={24} sm={12}>
              <Card size="small">
                <Statistic
                  title={t.metrics.serviceBrakeDist}
                  value={Math.round(evaluation.braking.serviceBrakeDistM)}
                  suffix="m"
                  className="hsr-tabular"
                />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {`${t.metrics.emergencyBrakeDist}: ${Math.round(evaluation.braking.emergencyBrakeDistM)} m`}
                </Typography.Text>
              </Card>
            </Col>

            <Col xs={24} sm={12}>
              <Card size="small">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t.metrics.timeToImpact}
                </Typography.Text>
                <div className="hsr-tabular" style={{ fontSize: 16, fontWeight: 600 }}>
                  {evaluation.timeToImpactSec !== null
                    ? `${evaluation.timeToImpactSec.toFixed(1)} giây`
                    : '-'}
                </div>
              </Card>
            </Col>

            <Col xs={24} sm={12}>
              <Card size="small">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t.metrics.sensorActive}
                </Typography.Text>
                <div style={{ fontSize: 15, fontWeight: 600 }}>
                  {evaluation.sensorZone}
                </div>
              </Card>
            </Col>

            <Col xs={24} sm={12}>
              <Card size="small">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t.metrics.en13803SpeedLimit}
                </Typography.Text>
                <div className="hsr-tabular" style={{ fontSize: 16, fontWeight: 600 }}>
                  {`${Math.round(evaluation.en13803.en13803LookaheadCeilingKmh)} km/h`}
                </div>
                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                  {evaluation.en13803.radiusM !== null
                    ? `R=${Math.round(evaluation.en13803.radiusM)} m · a_q=${evaluation.en13803.lateralAccelMs2.toFixed(2)} m/s²`
                    : `${evaluation.en13803.zoneLabel} · I=${evaluation.en13803.cantDeficiencyMm.toFixed(0)} mm`}
                </Typography.Text>
              </Card>
            </Col>

            <Col xs={24} sm={12}>
              <Card size="small">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t.metrics.gradeAndDecel}
                </Typography.Text>
                <div className="hsr-tabular" style={{ fontSize: 16, fontWeight: 600 }}>
                  {`${evaluation.en13803.gradePermille >= 0 ? '+' : ''}${evaluation.en13803.gradePermille.toFixed(1)}‰ · ${sim.decelerationMs2 > 0.05 ? `-${sim.decelerationMs2.toFixed(2)} m/s²` : '0.00 m/s²'}`}
                </div>
                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                  {`Hãm có ích: ${evaluation.braking.effectiveServiceDecelMs2.toFixed(2)} / ${evaluation.braking.effectiveEmergencyDecelMs2.toFixed(2)} m/s²`}
                </Typography.Text>
              </Card>
            </Col>
          </Row>
        </Col>

        {/* Bảng cảnh báo */}
        <Col xs={24} xl={9}>
          <Card
            size="small"
            title={t.warningLegendTitle}
            style={{ height: '100%' }}
            styles={{ body: { padding: 14 } }}
          >
            <Flex align="center" gap={16}>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    width: 58,
                    padding: '10px 8px',
                    borderRadius: 14,
                    background: '#1f2937',
                    border: '2px solid #374151',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    alignItems: 'center',
                  }}
                >
                  {signalOrder.map((sig) => {
                    const isLit = aspect === sig;
                    const hex = getAspectColors(sig, token).color;
                    return (
                      <div
                        key={sig}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: '50%',
                          background: isLit ? hex : '#374151',
                          border: `2px solid ${isLit ? hex : '#4b5563'}`,
                          boxShadow: isLit ? `0 0 14px ${hex}` : 'none',
                          transition: 'all 0.2s ease',
                        }}
                      />
                    );
                  })}
                </div>
                <div style={{ width: 8, height: 18, background: '#4b5563' }} />
                <div style={{ width: 28, height: 5, borderRadius: 3, background: '#4b5563' }} />
              </div>

              <Flex vertical gap={8} style={{ flex: 1, minWidth: 0 }}>
                {legendOrder.map((itemAspect) => {
                  const active = aspect === itemAspect;
                  const itemCfg = getAspectColors(itemAspect, token);
                  return (
                    <div
                      key={itemAspect}
                      style={{
                        padding: '8px 11px',
                        borderRadius: token.borderRadius,
                        background: active ? itemCfg.bg : token.colorBgLayout,
                        border: `1px solid ${active ? itemCfg.border : token.colorBorderSecondary}`,
                        transition: 'all 0.2s ease',
                      }}
                    >
                      <Flex align="center" justify="space-between">
                        <Space size={8}>
                          <span
                            style={{
                              width: 11,
                              height: 11,
                              borderRadius: '50%',
                              background: itemCfg.color,
                              display: 'inline-block',
                            }}
                          />
                          <Typography.Text strong style={{ fontSize: 13.5 }}>
                            {t.aspectNames[itemAspect]}
                          </Typography.Text>
                        </Space>
                        {active && (
                          <Tag color={itemCfg.tag} style={{ margin: 0 }}>
                            {t.activeSignalLabel}
                          </Tag>
                        )}
                      </Flex>
                      <Typography.Text
                        type="secondary"
                        style={{ display: 'block', fontSize: 11.5, marginTop: 2 }}
                      >
                        {t.aspectSubtitles[itemAspect]}
                      </Typography.Text>
                    </div>
                  );
                })}
              </Flex>
            </Flex>
          </Card>
        </Col>
      </Row>
    </Card>
  );
};
