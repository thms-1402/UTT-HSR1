import React from 'react';
import {
  ApiOutlined,
  CaretRightOutlined,
  MoonOutlined,
  MutedOutlined,
  PauseOutlined,
  ReloadOutlined,
  SoundOutlined,
  SunOutlined,
} from '@ant-design/icons';
import {
  Button,
  Divider,
  Segmented,
  Space,
  Tooltip,
  Typography,
  theme,
} from 'antd';
import logoColourised from '../../logo_utt/colourised.webp';
import logoWhite from '../../logo_utt/White.webp';
import type { TranslationPack } from '../i18n/translations';
import type { SimulationState } from '../types/signalling';

interface TopControlBarProps {
  t: TranslationPack;
  isDark: boolean;
  onThemeChange: (dark: boolean) => void;
  sim: SimulationState;
  serialConnected: boolean;
  onToggleRun: () => void;
  onReset: () => void;
  onToggleAudio: () => void;
  onOpenHardware: () => void;
}

export const TopControlBar: React.FC<TopControlBarProps> = React.memo(({
  t,
  isDark,
  onThemeChange,
  sim,
  serialConnected,
  onToggleRun,
  onReset,
  onToggleAudio,
  onOpenHardware,
}) => {
  const { token } = theme.useToken();

  return (
    <header
      className="hsr-topbar"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        background: token.colorBgContainer,
        borderBottom: `1px solid ${token.colorBorderSecondary}`,
      }}
    >
      <div className="hsr-topbar-inner">
        <div className="hsr-topbar-brand">
          <img
            src={isDark ? logoWhite : logoColourised}
            alt="Logo"
            className="hsr-topbar-logo"
          />
          <Divider orientation="vertical" className="hsr-topbar-divider" />
          <Typography.Text strong className="hsr-topbar-title">
            {t.appTitle}
          </Typography.Text>
        </div>

        <div className="hsr-topbar-actions">
          <Space size={8}>
            <Tooltip title={sim.running ? t.actions.pause : t.actions.play}>
              <Button
                type={sim.running ? 'default' : 'primary'}
                icon={sim.running ? <PauseOutlined /> : <CaretRightOutlined />}
                aria-label={sim.running ? t.actions.pause : t.actions.play}
                onClick={onToggleRun}
              />
            </Tooltip>

            <Tooltip title={t.actions.reset}>
              <Button
                icon={<ReloadOutlined />}
                aria-label={t.actions.reset}
                onClick={onReset}
              />
            </Tooltip>

            <Tooltip title={sim.audioEnabled ? t.audioOnTooltip : t.audioOffTooltip}>
              <Button
                icon={sim.audioEnabled ? <SoundOutlined /> : <MutedOutlined />}
                type={sim.audioEnabled ? 'primary' : 'default'}
                aria-label={sim.audioEnabled ? t.audioOnTooltip : t.audioOffTooltip}
                onClick={onToggleAudio}
              />
            </Tooltip>

            <Tooltip title={t.actions.hardwareLink}>
              <Button
                icon={<ApiOutlined />}
                type={serialConnected ? 'primary' : 'default'}
                aria-label={t.actions.hardwareLink}
                onClick={onOpenHardware}
              />
            </Tooltip>
          </Space>

          <Segmented
            value={isDark ? 'dark' : 'light'}
            onChange={(val) => onThemeChange(val === 'dark')}
            options={[
              {
                icon: <SunOutlined aria-label={t.themeLight} />,
                value: 'light',
                tooltip: t.themeLight,
              },
              {
                icon: <MoonOutlined aria-label={t.themeDark} />,
                value: 'dark',
                tooltip: t.themeDark,
              },
            ]}
          />
        </div>
      </div>
    </header>
  );
});
