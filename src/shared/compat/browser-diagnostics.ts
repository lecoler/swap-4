interface BrowserDiagnosticNavigator {
  language?: string;
  maxTouchPoints?: number;
  platform?: string;
  userAgent?: string;
}

interface BrowserDiagnosticScreen {
  height?: number;
  width?: number;
}

export interface BrowserDiagnosticScope {
  devicePixelRatio?: number;
  navigator?: BrowserDiagnosticNavigator;
  screen?: BrowserDiagnosticScreen;
}

export interface BrowserDiagnostics {
  browser: string;
  language: string;
  screen: string;
  system: string;
  timeZone: string;
  userAgent: string;
}

const UNKNOWN_VALUE = '--';

function matchedVersion(userAgent: string, pattern: RegExp): string | undefined {
  return userAgent.match(pattern)?.[1]?.replace(/_/g, '.');
}

function versionedLabel(label: string, version?: string): string {
  return version ? `${label} ${version}` : label;
}

function resolveSystem(
  userAgent: string,
  platform: string,
  maxTouchPoints: number,
): string {
  const openHarmonyVersion = matchedVersion(userAgent, /OpenHarmony[\s/]([\d._]+)/i);
  if (openHarmonyVersion) return versionedLabel('OpenHarmony', openHarmonyVersion);

  const harmonyVersion = matchedVersion(userAgent, /HarmonyOS[\s/]([\d._]+)/i);
  if (harmonyVersion) return versionedLabel('HarmonyOS', harmonyVersion);

  const androidVersion = matchedVersion(userAgent, /Android[\s/]([\d._]+)/i);
  if (androidVersion) return versionedLabel('Android', androidVersion);

  const iosVersion = matchedVersion(userAgent, /(?:CPU(?: iPhone)? OS|iPhone OS)[\s/]([\d_]+)/i);
  if (iosVersion) {
    return versionedLabel(/iPad/i.test(userAgent) ? 'iPadOS' : 'iOS', iosVersion);
  }
  if (/Macintosh/i.test(userAgent) && platform === 'MacIntel' && maxTouchPoints > 1) {
    return 'iPadOS';
  }

  const windowsVersion = matchedVersion(userAgent, /Windows NT[\s/]([\d.]+)/i);
  if (windowsVersion) {
    const windowsNames: Record<string, string> = {
      '10.0': 'Windows 10/11',
      '6.3': 'Windows 8.1',
      '6.2': 'Windows 8',
      '6.1': 'Windows 7',
    };
    return windowsNames[windowsVersion] ?? versionedLabel('Windows NT', windowsVersion);
  }

  const chromeOsVersion = matchedVersion(userAgent, /CrOS[^;)]*[\s/]([\d.]+)/i);
  if (chromeOsVersion) return versionedLabel('ChromeOS', chromeOsVersion);

  const macOsVersion = matchedVersion(userAgent, /Mac OS X[\s/]([\d_]+)/i);
  if (macOsVersion) return versionedLabel('macOS', macOsVersion);
  if (/Linux/i.test(userAgent) || /Linux/i.test(platform)) return 'Linux';
  return platform || UNKNOWN_VALUE;
}

function resolveAppContainer(userAgent: string): string | undefined {
  const containers: Array<{ label: string; pattern: RegExp }> = [
    { label: 'MetaMask', pattern: /MetaMaskMobile(?:[\s/]([\d.]+))?/i },
    { label: 'TokenPocket', pattern: /(?:TokenPocket|TPWallet)(?:[\s/]([\d.]+))?/i },
    { label: 'OKX', pattern: /(?:OKApp|OKX)(?:[\s/]([\d.]+))?/i },
    { label: 'Binance', pattern: /Binance(?:[\s/]([\d.]+))?/i },
    { label: 'Gate', pattern: /(?:GateAndroid|GateWeb3|GateWallet)(?:[\s/]([\d.]+))?/i },
  ];
  for (const container of containers) {
    const version = matchedVersion(userAgent, container.pattern);
    if (container.pattern.test(userAgent)) return versionedLabel(container.label, version);
  }
  return undefined;
}

function resolveBrowserEngine(userAgent: string): string {
  const chromeVersion = matchedVersion(userAgent, /(?:Chrome|CriOS)[\s/]([\d.]+)/i);
  const webKitVersion = matchedVersion(userAgent, /AppleWebKit[\s/]([\d.]+)/i);
  const isIos = /iPhone|iPad|iPod/i.test(userAgent);
  const isAndroidWebView = /\bwv\b/i.test(userAgent)
    || /Version\/4\.0[^;)]*(?:Chrome|Chromium)\//i.test(userAgent);
  if (isAndroidWebView) {
    return versionedLabel('Android System WebView / Chromium', chromeVersion);
  }
  if (isIos && webKitVersion && !/Safari\//i.test(userAgent)) {
    return versionedLabel('iOS WKWebView / WebKit', webKitVersion);
  }

  const edgeVersion = matchedVersion(userAgent, /(?:EdgA|EdgiOS|Edg)[\s/]([\d.]+)/i);
  if (edgeVersion) return versionedLabel('Edge', edgeVersion);
  const operaVersion = matchedVersion(userAgent, /OPR[\s/]([\d.]+)/i);
  if (operaVersion) return versionedLabel('Opera', operaVersion);
  const samsungVersion = matchedVersion(userAgent, /SamsungBrowser[\s/]([\d.]+)/i);
  if (samsungVersion) return versionedLabel('Samsung Internet', samsungVersion);
  const firefoxVersion = matchedVersion(userAgent, /(?:Firefox|FxiOS)[\s/]([\d.]+)/i);
  if (firefoxVersion) return versionedLabel('Firefox', firefoxVersion);
  if (/CriOS\//i.test(userAgent)) return versionedLabel('Chrome iOS', chromeVersion);
  if (/Chrome\//i.test(userAgent)) return versionedLabel('Chrome', chromeVersion);
  const safariVersion = matchedVersion(userAgent, /Version[\s/]([\d.]+)/i);
  if (safariVersion && /Safari\//i.test(userAgent)) return versionedLabel('Safari', safariVersion);
  if (webKitVersion) return versionedLabel('WebKit', webKitVersion);
  return UNKNOWN_VALUE;
}

function resolveBrowser(userAgent: string): string {
  const engine = resolveBrowserEngine(userAgent);
  const container = resolveAppContainer(userAgent);
  return container ? `${container} / ${engine}` : engine;
}

function resolveTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || UNKNOWN_VALUE;
  } catch {
    return UNKNOWN_VALUE;
  }
}

function resolveScreen(scope: BrowserDiagnosticScope): string {
  const width = scope.screen?.width;
  const height = scope.screen?.height;
  if (!Number.isFinite(width) || !Number.isFinite(height) || !width || !height) return UNKNOWN_VALUE;
  const pixelRatio = scope.devicePixelRatio;
  const ratio = Number.isFinite(pixelRatio) && pixelRatio && pixelRatio > 0
    ? ` (DPR ${Number(pixelRatio.toFixed(2))})`
    : '';
  return `${Math.round(width)} × ${Math.round(height)}${ratio}`;
}

export function getBrowserDiagnostics(scope: BrowserDiagnosticScope): BrowserDiagnostics {
  const userAgent = scope.navigator?.userAgent?.trim() || UNKNOWN_VALUE;
  const platform = scope.navigator?.platform?.trim() || '';
  return {
    browser: resolveBrowser(userAgent),
    language: scope.navigator?.language?.trim() || UNKNOWN_VALUE,
    screen: resolveScreen(scope),
    system: resolveSystem(userAgent, platform, scope.navigator?.maxTouchPoints ?? 0),
    timeZone: resolveTimeZone(),
    userAgent,
  };
}
