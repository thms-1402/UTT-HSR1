import React from 'react';
import {
  CheckCircleFilled,
  CheckCircleOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import {
  Card,
  Divider,
  Flex,
  Progress,
  Spin,
  Steps,
  Tag,
  Typography,
  theme,
} from 'antd';
import type { StepsProps } from 'antd';
import logoColourised from '../../logo_utt/colourised.png';
import logoWhite from '../../logo_utt/White.png';
import type { TranslationPack } from '../i18n/translations';

type LoadingStepItem = NonNullable<StepsProps['items']>[number];

export interface LoadingScreenProps {
  t: TranslationPack;
  isDark: boolean;
  assetsReady: boolean;
  chartReady: boolean;
  isReady: boolean;
  fadingOut: boolean;
  percent: number;
}

function getStepStatus(
  done: boolean,
  active: boolean,
): Pick<LoadingStepItem, 'status'> {
  if (done) {
    return { status: 'finish' };
  }
  if (active) {
    return { status: 'process' };
  }
  return { status: 'wait' };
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

  const step1Done = assetsReady;
  const step2Done = assetsReady && chartReady;
  const step3Done = assetsReady && chartReady && isReady;

  const statusText = isReady
    ? t.loading.statusReady
    : !step1Done
      ? t.loading.statusLoadingAssets
      : !step2Done
        ? t.loading.statusLoadingChart
        : t.loading.statusPreparing;

  const currentStep = step3Done ? 2 : step2Done ? 2 : step1Done ? 1 : 0;

  const stepItems: LoadingStepItem[] = [
    {
      title: t.loading.steps.uiTitle,
      content: t.loading.steps.uiDesc,
      ...getStepStatus(step1Done, !step1Done),
    },
    {
      title: t.loading.steps.chartTitle,
      content: t.loading.steps.chartDesc,
      ...getStepStatus(step2Done, step1Done && !step2Done),
    },
    {
      title: t.loading.steps.simTitle,
      content: t.loading.steps.simDesc,
      ...getStepStatus(step3Done, step2Done && !step3Done),
    },
  ];

  const cardBackdropGradient = isDark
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
        backgroundColor: token.colorBgLayout,
        backgroundImage: cardBackdropGradient,
        opacity: fadingOut ? 0 : 1,
        pointerEvents: fadingOut ? 'none' : 'auto',
        transition: 'opacity 280ms cubic-bezier(0.215, 0.61, 0.355, 1)',
        overflowY: 'auto',
      }}
    >
      <Card
        style={{
          width: '100%',
          maxWidth: 580,
          borderRadius: token.borderRadiusLG,
          boxShadow: token.boxShadowSecondary,
          borderColor: token.colorBorderSecondary,
          background: token.colorBgContainer,
        }}
        title={
          <Flex align="center" gap={10}>
            <span
              aria-hidden="true"
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                backgroundColor: isReady ? token.colorSuccess : token.colorPrimary,
                display: 'inline-block',
                flexShrink: 0,
              }}
            />
            <Typography.Text strong style={{ fontSize: 13, letterSpacing: 0.4 }}>
              {t.loading.systemBadge}
            </Typography.Text>
          </Flex>
        }
        extra={
          <Tag
            color={isReady ? 'success' : 'processing'}
            icon={isReady ? <CheckCircleOutlined /> : <SyncOutlined spin />}
            style={{ marginInlineEnd: 0 }}
          >
            {isReady ? t.loading.tagReady : t.loading.tagLoading}
          </Tag>
        }
      >
        <Flex vertical gap={20}>
          {/* Prominent UTT logo banner using AntD primary surface tokens */}
          <div
            style={{
              width: '100%',
              padding: '20px 24px',
              borderRadius: token.borderRadiusLG,
              background: isDark ? 'rgba(255, 255, 255, 0.04)' : token.colorPrimaryBg,
              border: `1px solid ${isDark ? token.colorBorderSecondary : token.colorPrimaryBorder}`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              gap: 12,
            }}
          >
            <img
              src={isDark ? logoWhite : logoColourised}
              alt={t.loading.logoAlt}
              style={{
                width: '100%',
                maxWidth: 420,
                height: 68,
                objectFit: 'contain',
                display: 'block',
              }}
            />
          </div>

          {/* System title and descriptor */}
          <Flex vertical gap={4} align="center" style={{ textAlign: 'center' }}>
            <Typography.Title
              level={5}
              style={{
                margin: 0,
                fontWeight: 700,
                letterSpacing: 0.2,
                color: token.colorTextHeading,
              }}
            >
              {t.appTitle}
            </Typography.Title>
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              {t.loading.subtitle}
            </Typography.Text>
          </Flex>

          <Divider style={{ margin: '2px 0' }} />

          {/* Signature AntD Spin + Progress readout */}
          <Flex vertical gap={12}>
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
                <Typography.Text strong style={{ fontSize: 14 }}>
                  {statusText}
                </Typography.Text>
              </Flex>
              <Typography.Text
                type="secondary"
                className="hsr-tabular"
                style={{ fontSize: 13, fontWeight: 600 }}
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

          {/* Distinctively AntD Steps initialization checklist */}
          <div
            style={{
              padding: '14px 16px',
              borderRadius: token.borderRadius,
              background: token.colorFillAlter,
              border: `1px solid ${token.colorBorderSecondary}`,
            }}
          >
            <Steps
              size="small"
              orientation="vertical"
              current={currentStep}
              items={stepItems}
            />
          </div>

          <Typography.Text
            type="secondary"
            style={{
              fontSize: 12,
              textAlign: 'center',
              display: 'block',
            }}
          >
            {t.loading.footerNote}
          </Typography.Text>
        </Flex>
      </Card>
    </div>
  );
};
