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
    chieu_dai_mo_hinh_cm: 80,
    toc_do_kmh: Number(sim.currentSpeedKmh.toFixed(1)),
    vi_tri_tau_cm: Number(sim.trainPositionCm.toFixed(2)),
    so_vat_can: sim.obstacles.length,
    danh_sach_vat_can: sim.obstacles.map((obs) => ({
      id: obs.id,
      ray: obs.track === 'both' ? 'CA_2_RAY' : obs.track,
      vi_tri_cm: Number(obs.positionCm.toFixed(2)),
      loai: obs.type,
    })),
    khoang_cach_gan_nhat_cm:
      evaluation.distanceToObstacleCm !== null
        ? Number(evaluation.distanceToObstacleCm.toFixed(2))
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
