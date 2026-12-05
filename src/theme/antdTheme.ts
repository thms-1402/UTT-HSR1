import { theme, type ThemeConfig } from 'antd';

const FONT_FAMILY = "'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

export function getAntdTheme(isDark: boolean): ThemeConfig {
  const accentColor = isDark ? '#F69322' : '#282460';

  return {
    algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      fontFamily: FONT_FAMILY,
      fontFamilyCode: FONT_FAMILY,
      colorPrimary: accentColor,
      colorInfo: accentColor,
      colorLink: accentColor,
      ...(isDark
        ? {}
        : {
            // Màu gốc #282460 khá đậm nên tinh chỉnh dải nền/viền sáng để giữ tương phản sạch trong Light mode
            colorPrimaryBg: '#f1f0f8',
            colorPrimaryBgHover: '#e5e3f3',
            colorPrimaryBorder: '#c0bddc',
            colorPrimaryBorderHover: '#8d89b8',
            colorPrimaryHover: '#37327e',
            colorPrimaryActive: '#1d1a48',
            colorInfoBg: '#f1f0f8',
            colorInfoBorder: '#c0bddc',
          }),
    },
  };
}
