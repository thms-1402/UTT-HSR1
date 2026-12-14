import React from 'react';
import { CheckCircleFilled } from '@ant-design/icons';
import {
  Card,
  Divider,
  Flex,
  Progress,
  Spin,
  Typography,
  theme,
} from 'antd';
import logoColourised from '../../logo_utt/colourised.webp';
import logoWhite from '../../logo_utt/White.webp';
import type { TranslationPack } from '../i18n/translations';

const LOADING_FONT_FAMILY =
  "'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

export interface LoadingScreenProps {
  t: TranslationPack;
  isDark: boolean;
  assetsReady: boolean;
  chartReady: boolean;
  isReady: boolean;
  percent: number;
  statusTextOverride?: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  t,
  isDark,
  assetsReady,
  chartReady,
  isReady,
  percent,
  statusTextOverride,
}) => {
  const { token } = theme.useToken();

  const statusText = statusTextOverride
    ? statusTextOverride
    : isReady
      ? t.loading.statusReady
      : !assetsReady
        ? t.loading.statusLoadingAssets
        : !chartReady
          ? t.loading.statusLoadingChart
          : t.loading.statusPreparing;

  const backdropGradient = isDark
    ? 'radial-gradient(circle at 50% 24%, rgba(246, 147, 34, 0.16) 0%, rgba(15, 17, 21, 0.6) 68%)'
    : 'radial-gradient(circle at 50% 24%, rgba(40, 36, 96, 0.08) 0%, rgba(245, 246, 252, 0.44) 68%)';

  const glassCardStyle: React.CSSProperties = {
    position: 'relative',
    zIndex: 1,
    width: '100%',
    maxWidth: 520,
    fontFamily: LOADING_FONT_FAMILY,
    borderRadius: 18,
    background: isDark ? 'rgba(22, 25, 32, 0.56)' : 'rgba(255, 255, 255, 0.44)',
    backdropFilter: 'blur(16px) saturate(165%)',
    WebkitBackdropFilter: 'blur(16px) saturate(165%)',
    border: isDark
      ? '1px solid rgba(255, 255, 255, 0.2)'
      : '1px solid rgba(255, 255, 255, 0.85)',
    boxShadow: isDark
      ? '0 18px 42px -14px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 0 0 1px rgba(0, 0, 0, 0.28)'
      : '0 18px 42px -14px rgba(40, 36, 96, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 0 0 1px rgba(40, 36, 96, 0.06)',
  };

  const glassBarShellStyle: React.CSSProperties = {
    width: '100%',
    padding: 4,
    borderRadius: 999,
    background: isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(255, 255, 255, 0.4)',
    backdropFilter: 'blur(16px) saturate(175%)',
    WebkitBackdropFilter: 'blur(16px) saturate(175%)',
    border: isDark
      ? '1px solid rgba(255, 255, 255, 0.26)'
      : '1px solid rgba(255, 255, 255, 0.92)',
    boxShadow: isDark
      ? 'inset 0 1px 1px rgba(255, 255, 255, 0.2), 0 0 0 1px rgba(255, 255, 255, 0.06), 0 6px 16px -4px rgba(0, 0, 0, 0.45)'
      : 'inset 0 1px 1px rgba(255, 255, 255, 0.98), 0 0 0 1px rgba(40, 36, 96, 0.08), 0 6px 16px -6px rgba(40, 36, 96, 0.16)',
  };

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={!isReady}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        fontFamily: LOADING_FONT_FAMILY,
        backgroundColor: isDark ? '#0f1115' : '#f4f5fa',
        overflowY: 'auto',
      }}
    >
      {/* Architectural UTT campus sketch backdrop */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          backgroundImage: "url('/utt-sketch-bg.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center 42%',
          backgroundRepeat: 'no-repeat',
          filter: isDark ? 'invert(0.92) contrast(1.06)' : 'none',
          opacity: isDark ? 0.34 : 0.94,
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          backgroundImage: backdropGradient,
        }}
      />

      <Card
        style={glassCardStyle}
        styles={{
          body: { padding: '28px 28px 26px' },
        }}
      >
        <Flex vertical gap={18} align="center">
          {/* Unboxed UTT logo */}
          <img
            src={isDark ? logoWhite : logoColourised}
            alt={t.loading.logoAlt}
            style={{
              width: '100%',
              maxWidth: 400,
              height: 64,
              objectFit: 'contain',
              display: 'block',
            }}
          />

          <Typography.Title
            level={5}
            style={{
              margin: 0,
              fontFamily: LOADING_FONT_FAMILY,
              fontWeight: 700,
              textAlign: 'center',
              lineHeight: 1.45,
              color: token.colorTextHeading,
            }}
          >
            {t.appTitle}
          </Typography.Title>

          <Divider
            style={{
              margin: '2px 0',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(40, 36, 96, 0.1)',
            }}
          />

          {/* AntD 4-dot Spin + Glassmorphism Progress bar */}
          <Flex vertical gap={10} style={{ width: '100%' }}>
            <Flex align="center" justify="space-between" gap={12}>
              <Flex align="center" gap={10}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {isReady ? (
                    <CheckCircleFilled
                      style={{ fontSize: 18, color: token.colorSuccess }}
                    />
                  ) : (
                    <Spin size="medium" />
                  )}
                </span>
                <Typography.Text
                  strong
                  style={{ fontFamily: LOADING_FONT_FAMILY, fontSize: 14 }}
                >
                  {statusText}
                </Typography.Text>
              </Flex>
              <Typography.Text
                type="secondary"
                className="hsr-tabular"
                style={{
                  fontFamily: LOADING_FONT_FAMILY,
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {percent}%
              </Typography.Text>
            </Flex>

            <div className="hsr-loading-bar-glass" style={glassBarShellStyle}>
              <Progress
                percent={percent}
                status={isReady ? 'success' : 'active'}
                strokeColor={
                  isReady
                    ? token.colorSuccess
                    : isDark
                      ? { from: '#f69322', to: '#ffb14d' }
                      : { from: '#282460', to: '#4a43a3' }
                }
                railColor={isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(40, 36, 96, 0.09)'}
                size={{ height: 10 }}
                showInfo={false}
              />
            </div>
          </Flex>
        </Flex>
      </Card>
    </div>
  );
};
