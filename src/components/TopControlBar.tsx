import React from 'react';
import {
  ApiOutlined,
  CaretRightOutlined,
  ClockCircleOutlined,
  EditOutlined,
  LogoutOutlined,
  MailOutlined,
  MoonOutlined,
  MutedOutlined,
  PauseOutlined,
  ReloadOutlined,
  SoundOutlined,
  SunOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import {
  Avatar,
  Button,
  Divider,
  Dropdown,
  Space,
  Tooltip,
  Typography,
  type MenuProps,
  theme,
} from 'antd';
import logoColourised from '../../logo_utt/colourised.webp';
import logoWhite from '../../logo_utt/White.webp';
import type { TranslationPack } from '../i18n/translations';
import type { AuthenticatedUserProfile } from '../lib/supabase';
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
  onOpenTickets: () => void;
  onOpenAccounts?: (tab?: 'accounts' | 'temp') => void;
  onOpenEditProfile: () => void;
  currentUser: AuthenticatedUserProfile | null;
  signingOut: boolean;
  onSignOut: () => void;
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
  onOpenTickets,
  onOpenAccounts,
  onOpenEditProfile,
  currentUser,
  signingOut,
  onSignOut,
}) => {
  const { token } = theme.useToken();

  const displayName = currentUser?.fullName || currentUser?.username || 'Người dùng';
  const avatarInitial = displayName.trim().charAt(0).toUpperCase() || 'U';

  const accountMenuItems: MenuProps['items'] = [
    {
      key: 'identity',
      icon: <UserOutlined />,
      label: <span style={{ fontWeight: 500, color: token.colorText }}>{displayName}</span>,
      disabled: true,
      style: { cursor: 'default', opacity: 1 },
    },
    {
      type: 'divider',
    },
    {
      key: 'tickets',
      icon: <MailOutlined />,
      label: 'Hòm thư hỗ trợ',
      onClick: onOpenTickets,
    },
    ...(currentUser?.role === 'admin' && onOpenAccounts
      ? [
          {
            key: 'accounts',
            icon: <TeamOutlined />,
            label: 'Quản lý tài khoản',
            onClick: () => onOpenAccounts('accounts'),
          },
          {
            key: 'accounts-temp',
            icon: <ClockCircleOutlined />,
            label: 'Tài khoản tạm thời',
            onClick: () => onOpenAccounts('temp'),
          },
        ]
      : []),
    {
      key: 'profile',
      icon: <EditOutlined />,
      label: 'Chỉnh sửa hồ sơ',
      onClick: onOpenEditProfile,
    },
    {
      key: 'theme',
      icon: isDark ? <SunOutlined /> : <MoonOutlined />,
      label: isDark ? 'Chế độ sáng/ tối (Tối)' : 'Chế độ sáng/ tối (Sáng)',
      onClick: () => onThemeChange(!isDark),
    },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: signingOut ? 'Đang đăng xuất...' : t.auth.signOut,
      danger: true,
      disabled: signingOut,
      onClick: onSignOut,
    },
  ];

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

            <Tooltip title={t.actions.mailbox}>
              <Button
                icon={<MailOutlined />}
                aria-label={t.actions.mailbox}
                onClick={onOpenTickets}
              />
            </Tooltip>
          </Space>

          {currentUser && (
            <Dropdown
              menu={{ items: accountMenuItems }}
              trigger={['click']}
              placement="bottomRight"
            >
              <button
                type="button"
                aria-label="Mở menu tài khoản"
                style={{
                  appearance: 'none',
                  background: 'transparent',
                  border: 0,
                  padding: '4px 6px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  color: token.colorText,
                }}
              >
                <Avatar
                  size={28}
                  src={currentUser.avatarUrl || undefined}
                  style={{
                    flexShrink: 0,
                    backgroundColor: '#7a7a7a',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  {!currentUser.avatarUrl ? avatarInitial : null}
                </Avatar>
                <span
                  style={{
                    fontSize: 13.5,
                    fontWeight: 500,
                    color: token.colorText,
                    whiteSpace: 'nowrap',
                    maxWidth: 140,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {displayName}
                </span>
              </button>
            </Dropdown>
          )}
        </div>
      </div>
    </header>
  );
});
