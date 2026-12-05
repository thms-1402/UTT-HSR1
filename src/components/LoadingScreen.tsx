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
import logoColourised from '../../logo_utt/colourised.png';
import logoWhite from '../../logo_utt/White.png';
import type { TranslationPack } from '../i18n/translations';

const LOADING_FONT_FAMILY =
  "'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

export interface LoadingScreenProps {
  t: TranslationPack;
  isDark: boolean;
  assetsReady: boolean;
  chartReady: boolean;
  isReady: boolean;
  fadingOut: boolean;
  percent: number;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  t,
  isDark,
  assetsReady,
  chartReady,
  isReady,
  fadingOut,
  percent,
}) => {
  const { token } = theme.useToken();

  const statusText = isReady
    ? t.loading.statusReady
    : !assetsReady
      ? t.loading.statusLoadingAssets
      : !chartReady
        ? t.loading.statusLoadingChart
        : t.loading.statusPreparing;

  const backdropGradient = isDark
    ? 'radial-gradient(circle at 50% 18%, rgba(246, 147, 34, 0.14) 0%, rgba(15, 17, 21, 0) 58%)'
    : `radial-gradient(circle at 50% 18%, ${token.colorPrimaryBg} 0%, rgba(245, 245, 245, 0) 60%)`;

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
        backgroundColor: token.colorBgLayout,
        backgroundImage: backdropGradient,
        opacity: fadingOut ? 0 : 1,
        pointerEvents: fadingOut ? 'none' : 'auto',
        transition: 'opacity 320ms cubic-bezier(0.215, 0.61, 0.355, 1)',
        overflowY: 'auto',
      }}
    >
      <Card
        style={{
          width: '100%',
          maxWidth: 520,
          fontFamily: LOADING_FONT_FAMILY,
          borderRadius: token.borderRadiusLG,
          boxShadow: token.boxShadowSecondary,
          borderColor: token.colorBorderSecondary,
          background: token.colorBgContainer,
        }}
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

          <Divider style={{ margin: '2px 0' }} />

          {/* AntD 4-dot Spin + Progress bar */}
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
                    <Spin size="default" />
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

            <Progress
              percent={percent}
              status={isReady ? 'success' : 'active'}
              strokeColor={isReady ? token.colorSuccess : token.colorPrimary}
              railColor={token.colorFillSecondary}
              showInfo={false}
            />
          </Flex>
        </Flex>
      </Card>
    </div>
  );
};
