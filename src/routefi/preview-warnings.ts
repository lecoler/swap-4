const TECHNICAL_NOTICE_PREFIXES = [
  'preview quote is not signed',
  'preview quote is bucketed',
  'fast route mode returned early',
  'final signed quote re-quotes',
  'route memory was used',
];

const HIDDEN_ANTI_ABUSE_NOTICES = new Set([
  'antiabuserisklevel=low',
  'antiabusetrustlevel=session_verified',
  'antiabusedegraded=false',
  'antiabusereason=ok',
]);

function isTechnicalPreviewNotice(normalized: string): boolean {
  // RouteFi 的 preview/final/re-quote 说明属于内部报价机制，不作为用户可操作提示展示。
  if (TECHNICAL_NOTICE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  if (normalized.includes('desired-output preview')) return true;
  if (normalized.includes('preview') && normalized.includes('final')) return true;
  if (normalized.includes('re-quote') || normalized.includes('requote')) return true;
  return false;
}

function antiAbuseNotice(warning: string): string | undefined {
  const [rawKey, rawValue = ''] = warning.split('=');
  const key = rawKey.trim();
  const value = rawValue.trim();

  if (key === 'antiAbuseRiskLevel' && value && value !== 'LOW') {
    return '当前交易触发风控复核，提交前会重新校验。';
  }

  if (key === 'antiAbuseDegraded' && value === 'true') {
    return '风控服务暂时降级，提交前会重新校验。';
  }

  if (key === 'antiAbuseReason' && value && value !== 'OK') {
    return `风控提示：${value}`;
  }

  return undefined;
}

export function userFacingPreviewWarnings(warnings: string[] | undefined): string[] {
  const translated = (warnings ?? [])
    .map((warning) => warning.trim())
    .filter(Boolean)
    .map((warning) => {
      const normalized = warning.toLowerCase();
      if (HIDDEN_ANTI_ABUSE_NOTICES.has(normalized)) return undefined;
      if (isTechnicalPreviewNotice(normalized)) return undefined;
      if (warning.startsWith('antiAbuse')) return antiAbuseNotice(warning);
      return warning;
    })
    .filter((warning): warning is string => Boolean(warning));

  return Array.from(new Set(translated));
}
