import React, { useEffect, useState } from 'react';
import { ControlOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  Divider,
  Flex,
  Modal,
  Radio,
  Row,
  Space,
  Switch,
  Tag,
  Typography,
  theme,
} from 'antd';
import type { TranslationPack } from '../i18n/translations';
import type {
  AutoAtpBrakeMode,
  ScenarioId,
  SimulationState,
} from '../types/signalling';

interface ControlDeckPanelProps {
  t: TranslationPack;
  sim: SimulationState;
  activeScenario: ScenarioId | null;
  onSelectScenario: (id: ScenarioId) => void;
  onDeselectScenario: () => void;
  onAutoAtpConfigChange: (enabled: boolean, mode: AutoAtpBrakeMode) => void;
  onLoopModeChange: (enabled: boolean) => void;
}

const SCENARIO_LIST: Array<{
  id: ScenarioId;
  badgeColor: 'error' | 'success';
}> = [
    { id: 'brief_danger', badgeColor: 'error' },
    { id: 'nominal_300', badgeColor: 'success' },
    { id: 'dual_track_block', badgeColor: 'error' },
  ];

export const ControlDeckPanel: React.FC<ControlDeckPanelProps> = React.memo(({
  t,
  sim,
  activeScenario,
  onSelectScenario,
  onDeselectScenario,
  onAutoAtpConfigChange,
  onLoopModeChange,
}) => {
  const { token } = theme.useToken();

  const [atpModalOpen, setAtpModalOpen] = useState(false);
  const [draftEnabled, setDraftEnabled] = useState(sim.autoAtp);
  const [draftMode, setDraftMode] = useState<AutoAtpBrakeMode>(sim.autoAtpBrakeMode);

  useEffect(() => {
    if (atpModalOpen) {
      setDraftEnabled(sim.autoAtp);
      setDraftMode(sim.autoAtpBrakeMode);
    }
  }, [atpModalOpen, sim.autoAtp, sim.autoAtpBrakeMode]);

  const openAtpModal = () => {
    setDraftEnabled(sim.autoAtp);
    setDraftMode(sim.autoAtpBrakeMode);
    setAtpModalOpen(true);
  };

  const handleSaveAtpModal = () => {
    onAutoAtpConfigChange(draftEnabled, draftMode);
    setAtpModalOpen(false);
  };

  const currentModeLabel =
    sim.autoAtpBrakeMode === 'service'
      ? t.actions.applyServiceBrake
      : t.actions.applyEmergencyBrake;

  return (
    <Card
      style={{ height: '100%' }}
      title={
        <Space size={8}>
          <ControlOutlined style={{ color: token.colorPrimary }} />
          <span>{t.controlDeckTitle}</span>
        </Space>
      }
    >
      <Flex align="center" justify="space-between" gap={8} style={{ marginBottom: 10 }}>
        <Typography.Text strong>{t.controls.scenarios}</Typography.Text>
        {activeScenario !== null && (
          <Button size="small" onClick={onDeselectScenario}>
            {t.controls.deselectScenario}
          </Button>
        )}
      </Flex>

      <Row gutter={[12, 12]}>
        {SCENARIO_LIST.map((sc, idx) => {
          const isSelected = activeScenario === sc.id;
          const info = t.scenarios[sc.id];
          const isLastOdd =
            SCENARIO_LIST.length % 2 === 1 && idx === SCENARIO_LIST.length - 1;
          return (
            <Col xs={24} sm={isLastOdd ? 24 : 12} key={sc.id}>
              <Card
                size="small"
                hoverable
                aria-pressed={isSelected}
                onClick={() => onSelectScenario(sc.id)}
                style={{
                  height: '100%',
                  borderColor: isSelected ? token.colorPrimary : undefined,
                  background: isSelected ? token.colorPrimaryBg : undefined,
                }}
              >
                <Flex justify="space-between" align="center" gap={6}>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    {info.title}
                  </Typography.Text>
                  <Tag color={sc.badgeColor} style={{ margin: 0 }}>
                    {info.badge}
                  </Tag>
                </Flex>
                <Typography.Text
                  type="secondary"
                  style={{ display: 'block', fontSize: 12, marginTop: 4 }}
                >
                  {info.desc}
                </Typography.Text>
              </Card>
            </Col>
          );
        })}
      </Row>

      <Divider style={{ margin: '14px 0' }} />

      {/* Tự động hãm (mở popup cấu hình tối giản kiểu Apple dùng tone accent & Radio) & Chạy tuần hoàn */}
      <Row gutter={[12, 12]}>
        <Col xs={24} sm={12}>
          <Card
            size="small"
            onClick={openAtpModal}
            style={{
              background: sim.autoAtp ? token.colorPrimaryBg : token.colorBgLayout,
              borderColor: sim.autoAtp ? token.colorPrimaryBorder : token.colorBorderSecondary,
              boxShadow: 'none',
              cursor: 'pointer',
              height: '100%',
            }}
          >
            <Flex justify="space-between" align="center" gap={10}>
              <div>
                <Typography.Text strong style={{ color: sim.autoAtp ? token.colorPrimary : undefined }}>
                  {t.controls.autoAtp}
                </Typography.Text>
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 2 }}>
                  {sim.autoAtp
                    ? `${t.controls.autoAtpActivePrefix} ${currentModeLabel}`
                    : t.controls.autoAtpOffState}
                </Typography.Text>
              </div>
              <Tag
                style={
                  sim.autoAtp
                    ? {
                      margin: 0,
                      color: token.colorPrimary,
                      background: token.colorBgContainer,
                      borderColor: token.colorPrimaryBorder,
                    }
                    : { margin: 0 }
                }
              >
                {sim.autoAtp ? currentModeLabel : t.controls.autoAtpOffTag}
              </Tag>
            </Flex>
          </Card>
        </Col>

        <Col xs={24} sm={12}>
          <Card
            size="small"
            style={{
              background: token.colorBgLayout,
              boxShadow: 'none',
              height: '100%',
            }}
          >
            <Flex justify="space-between" align="center" gap={8}>
              <div>
                <Typography.Text strong>{t.controls.loopMode}</Typography.Text>
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 2 }}>
                  {sim.trackMode === 'straight'
                    ? t.controls.loopModeStraightDesc
                    : t.controls.loopModeDesc}
                </Typography.Text>
              </div>
              <Switch checked={sim.loopMode} onChange={onLoopModeChange} />
            </Flex>
          </Card>
        </Col>
      </Row>

      {/* Popup cấu hình Tự động hãm tối giản kiểu Apple: không shadow, không icon, tone accent & Radio */}
      <Modal
        centered
        width={430}
        destroyOnHidden
        open={atpModalOpen}
        onCancel={() => setAtpModalOpen(false)}
        title={t.controls.autoAtpModalTitle}
        styles={{
          container: {
            boxShadow: 'none',
            border: `1px solid ${token.colorBorder}`,
          },
        }}
        footer={[
          <Button key="cancel" onClick={() => setAtpModalOpen(false)}>
            {t.controls.autoAtpCancel}
          </Button>,
          <Button key="ok" type="primary" onClick={handleSaveAtpModal}>
            {t.controls.autoAtpConfirm}
          </Button>,
        ]}
      >
        <Flex vertical gap={14} style={{ paddingTop: 4 }}>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            {t.controls.autoAtpModalSubtitle}
          </Typography.Text>

          <Card
            size="small"
            style={{
              background: draftEnabled ? token.colorPrimaryBg : token.colorBgLayout,
              borderColor: draftEnabled ? token.colorPrimaryBorder : token.colorBorderSecondary,
              boxShadow: 'none',
              borderRadius: 10,
            }}
          >
            <Flex justify="space-between" align="center">
              <Typography.Text strong style={{ color: draftEnabled ? token.colorPrimary : undefined }}>
                {t.controls.autoAtpEnableSwitch}
              </Typography.Text>
              <Switch checked={draftEnabled} onChange={setDraftEnabled} />
            </Flex>
          </Card>

          <Flex vertical gap={10}>
            {(
              [
                {
                  mode: 'service' as AutoAtpBrakeMode,
                  title: t.actions.applyServiceBrake,
                  rate: '1,10 m/s²',
                  desc: t.controls.autoAtpServiceDesc,
                },
                {
                  mode: 'emergency' as AutoAtpBrakeMode,
                  title: t.actions.applyEmergencyBrake,
                  rate: '1,48 m/s²',
                  desc: t.controls.autoAtpEmergencyDesc,
                },
              ] as const
            ).map((opt) => {
              const selected = draftMode === opt.mode && draftEnabled;
              return (
                <Card
                  key={opt.mode}
                  size="small"
                  onClick={() => {
                    setDraftMode(opt.mode);
                    setDraftEnabled(true);
                  }}
                  style={{
                    borderRadius: 10,
                    cursor: 'pointer',
                    boxShadow: 'none',
                    borderColor: selected ? token.colorPrimary : token.colorBorderSecondary,
                    borderWidth: selected ? 1.5 : 1,
                    background: selected ? token.colorPrimaryBg : token.colorBgContainer,
                    opacity: draftEnabled ? 1 : 0.72,
                  }}
                >
                  <Flex justify="space-between" align="center" gap={12}>
                    <div style={{ flex: 1 }}>
                      <Space size={8} align="baseline">
                        <Typography.Text
                          strong
                          style={{
                            fontSize: 14,
                            color: selected ? token.colorPrimary : undefined,
                          }}
                        >
                          {opt.title}
                        </Typography.Text>
                        <Typography.Text
                          type="secondary"
                          className="hsr-tabular"
                          style={{ fontSize: 12 }}
                        >
                          {opt.rate}
                        </Typography.Text>
                      </Space>
                      <Typography.Text
                        type="secondary"
                        style={{ display: 'block', fontSize: 12.5, marginTop: 4 }}
                      >
                        {opt.desc}
                      </Typography.Text>
                    </div>
                    <Radio
                      checked={selected}
                      onChange={() => {
                        setDraftMode(opt.mode);
                        setDraftEnabled(true);
                      }}
                      style={{ marginInlineEnd: 0 }}
                    />
                  </Flex>
                </Card>
              );
            })}
          </Flex>
        </Flex>
      </Modal>
    </Card>
  );
});
