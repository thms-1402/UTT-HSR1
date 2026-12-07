import React from 'react';
import { ApiOutlined, UsbOutlined } from '@ant-design/icons';
import { Alert, Button, Descriptions, Drawer, Flex, Space, Tag, Typography, theme } from 'antd';
import { SIGNAL_MASTS } from '../engine/physics';
import type { TranslationPack } from '../i18n/translations';
import type { SignallingEvaluation, SimulationState } from '../types/signalling';

interface HardwareDrawerProps {
  open: boolean;
  onClose: () => void;
  t: TranslationPack;
  sim: SimulationState;
  evaluation: SignallingEvaluation;
  serialSupported: boolean;
  serialConnected: boolean;
  onConnectSerial: () => void;
  onDisconnectSerial: () => void;
}

export const HardwareDrawer: React.FC<HardwareDrawerProps> = ({
  open,
  onClose,
  t,
  sim,
  evaluation,
  serialSupported,
  serialConnected,
  onConnectSerial,
  onDisconnectSerial,
}) => {
  const { token } = theme.useToken();

  const livePayload = {
    che_do_duong: sim.trackMode === 'curve' ? 'DUONG_CONG_EN13803' : 'DUONG_THANG',
    chieu_dai_tuyen_m: 3000,
    tieu_chuan_tuyen: sim.trackMode === 'curve' ? 'EN 13803:2017' : 'DUONG_THANG',
    toc_do_kmh: Number(sim.currentSpeedKmh.toFixed(1)),
    vi_tri_tau_m: Number(sim.trainPositionM.toFixed(2)),
    cao_do_m: Number(evaluation.en13803.elevationM.toFixed(2)),
    do_doc_permille: Number(evaluation.en13803.gradePermille.toFixed(1)),
    ban_kinh_cong_m:
      evaluation.en13803.radiusM !== null
        ? Math.round(evaluation.en13803.radiusM)
        : null,
    sieu_cao_mm: Number(evaluation.en13803.appliedCantMm.toFixed(0)),
    thieu_sieu_cao_mm: Number(evaluation.en13803.cantDeficiencyMm.toFixed(1)),
    gia_toc_ngang_ms2: Number(evaluation.en13803.lateralAccelMs2.toFixed(2)),
    gioi_han_en13803_kmh: Number(evaluation.en13803.en13803LookaheadCeilingKmh.toFixed(1)),
    gia_toc_giam_toc_ms2: Number(sim.decelerationMs2.toFixed(2)),
    so_vat_can: sim.obstacles.length,
    danh_sach_vat_can: sim.obstacles.map((obs) => ({
      id: obs.id,
      ray: obs.track === 'both' ? 'CA_2_RAY' : obs.track,
      vi_tri_m: Number(obs.positionM.toFixed(2)),
      loai: obs.type,
    })),
    khoang_cach_gan_nhat_m:
      evaluation.distanceToObstacleM !== null
        ? Number(evaluation.distanceToObstacleM.toFixed(2))
        : null,
    trang_thai_den: t.aspectNames[evaluation.aspect],
    cot_den: Object.fromEntries(
      SIGNAL_MASTS.map((m, i) => [m.id, t.aspectNames[evaluation.blockSignals[i] ?? 'safe']])
    ),
    lenh_ham:
      sim.brakeMode === 'emergency'
        ? 'HAM_KHAN_CAP'
        : sim.brakeMode === 'service'
          ? 'HAM_THUONG'
          : evaluation.brakeRecommended
            ? 'DE_XUAT_HAM_TAU'
            : 'BINH_THUONG',
    cam_bien: evaluation.sensorZone,
  };

  return (
    <Drawer
      title={
        <Space size={8}>
          <ApiOutlined style={{ color: token.colorPrimary }} />
          <span>{t.hardwareTitle}</span>
        </Space>
      }
      placement="right"
      size="large"
      open={open}
      onClose={onClose}
    >
      <Flex vertical gap={16}>
        <Typography.Text type="secondary">{t.hardware.subtitle}</Typography.Text>

        <Alert
          className="hsr-hud-alert"
          type={serialConnected ? 'success' : 'info'}
          showIcon
          title={
            serialConnected ? t.hardware.serialConnected : t.hardware.serialDisconnected
          }
          description={
            !serialSupported ? t.hardware.serialUnsupported : t.hardware.protocolNote
          }
          action={
            serialSupported ? (
              serialConnected ? (
                <Button size="small" danger onClick={onDisconnectSerial}>
                  {t.hardware.disconnectSerial}
                </Button>
              ) : (
                <Button
                  size="small"
                  type="primary"
                  icon={<UsbOutlined />}
                  onClick={onConnectSerial}
                >
                  {t.hardware.connectSerial}
                </Button>
              )
            ) : undefined
          }
        />

        <div>
          <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
            {t.hardware.gpioTitle}
          </Typography.Text>
          <Descriptions
            bordered
            size="small"
            column={{ xs: 1, sm: 2 }}
            items={[
              {
                key: 'green',
                label: 'Đèn Xanh (An toàn)',
                children: (
                  <Tag color={evaluation.aspect === 'safe' ? 'success' : 'default'}>
                    {evaluation.aspect === 'safe' ? t.hardware.onState : t.hardware.offState}
                  </Tag>
                ),
              },
              {
                key: 'yellow',
                label: 'Đèn Vàng (Nguy cơ)',
                children: (
                  <Tag color={evaluation.aspect === 'risk' ? 'warning' : 'default'}>
                    {evaluation.aspect === 'risk' ? t.hardware.onState : t.hardware.offState}
                  </Tag>
                ),
              },
              {
                key: 'red',
                label: 'Đèn Đỏ (Nguy hiểm)',
                children: (
                  <Tag color={evaluation.aspect === 'danger' ? 'error' : 'default'}>
                    {evaluation.aspect === 'danger' ? t.hardware.onState : t.hardware.offState}
                  </Tag>
                ),
              },
              {
                key: 'motor',
                label: 'Rơ-le hãm động cơ',
                children: (
                  <Tag
                    color={
                      sim.brakeMode !== 'none' || evaluation.brakeRecommended
                        ? 'error'
                        : undefined
                    }
                    style={
                      sim.brakeMode !== 'none' || evaluation.brakeRecommended
                        ? undefined
                        : {
                          color: token.colorPrimary,
                          background: token.colorPrimaryBg,
                          borderColor: token.colorPrimaryBorder,
                        }
                    }
                  >
                    {livePayload.lenh_ham}
                  </Tag>
                ),
              },
            ]}
          />
        </div>

        <div>
          <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
            {t.hardware.payloadTitle}
          </Typography.Text>
          <pre
            className="hsr-tabular"
            style={{
              background: token.colorBgLayout,
              border: `1px solid ${token.colorBorderSecondary}`,
              borderRadius: token.borderRadius,
              padding: 14,
              fontSize: 12,
              overflowX: 'auto',
              margin: 0,
            }}
          >
            {JSON.stringify(livePayload, null, 2)}
          </pre>
        </div>
      </Flex>
    </Drawer>
  );
};
