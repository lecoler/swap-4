import { useState } from 'preact/hooks';
import { BRAND_LOGO_SRC, BRAND_NAME } from '../brand';
import type { BrowserDiagnostics } from './browser-diagnostics';
import type { BrowserSupportReport } from './browser-support';

interface UnsupportedBrowserProps {
  diagnostics: BrowserDiagnostics;
  report: BrowserSupportReport;
  language?: string;
}

type UnsupportedBrowserLocale = keyof typeof messages;

const messages = {
  'zh-CN': {
    title: '浏览器缺少必需能力',
    body: '当前浏览器缺少 Web3 交易必需能力，请升级浏览器，或使用 MetaMask、TokenPocket、OKX、Binance、Gate 等钱包内置浏览器打开。',
    missing: '缺失能力',
    language: '语言',
    diagnostics: '设备诊断信息',
    diagnosticsHint: '以下信息仅在本机生成，识别结果仅供参考。',
    system: '系统',
    browser: '浏览器 / WebView',
    timeZone: '时区',
    screen: '屏幕',
    userAgent: 'User-Agent',
  },
  'zh-TW': {
    title: '瀏覽器缺少必需能力',
    body: '目前瀏覽器缺少 Web3 交易必需能力，請升級瀏覽器，或使用 MetaMask、TokenPocket、OKX、Binance、Gate 等錢包內建瀏覽器開啟。',
    missing: '缺失能力',
    language: '語言',
    diagnostics: '裝置診斷資訊',
    diagnosticsHint: '以下資訊僅在本機產生，識別結果僅供參考。',
    system: '系統',
    browser: '瀏覽器 / WebView',
    timeZone: '時區',
    screen: '螢幕',
    userAgent: 'User-Agent',
  },
  'en-US': {
    title: 'Browser missing required features',
    body: 'This browser is missing required Web3 trading capabilities. Upgrade your browser or open MuskSwap in a wallet browser such as MetaMask, TokenPocket, OKX, Binance, or Gate.',
    missing: 'Missing features',
    language: 'Language',
    diagnostics: 'Device diagnostic information',
    diagnosticsHint: 'This information is generated locally and identification is approximate.',
    system: 'System',
    browser: 'Browser / WebView',
    timeZone: 'Time zone',
    screen: 'Screen',
    userAgent: 'User-Agent',
  },
} as const;

const localeOptions: Array<{ value: UnsupportedBrowserLocale; label: string }> = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'en-US', label: 'English' },
];

function resolveLocale(language?: string): UnsupportedBrowserLocale {
  if (language?.toLowerCase().startsWith('zh-tw') || language?.toLowerCase().startsWith('zh-hk')) return 'zh-TW';
  if (language?.toLowerCase().startsWith('en')) return 'en-US';
  return 'zh-CN';
}

export function UnsupportedBrowser(props: UnsupportedBrowserProps) {
  const [locale, setLocale] = useState<UnsupportedBrowserLocale>(() => resolveLocale(props.language));
  const copy = messages[locale];
  const diagnosticRows = [
    { label: copy.system, value: props.diagnostics.system },
    { label: copy.browser, value: props.diagnostics.browser },
    { label: copy.language, value: props.diagnostics.language },
    { label: copy.timeZone, value: props.diagnostics.timeZone },
    { label: copy.screen, value: props.diagnostics.screen },
    { label: copy.userAgent, value: props.diagnostics.userAgent },
  ];
  return (
    <main class="app-shell unsupported-browser-shell" role="alert">
      <header class="topbar" role="banner">
        <a class="brand" href="/" aria-label={BRAND_NAME}>
          <img class="brand-mark" src={BRAND_LOGO_SRC} alt="" width="36" height="36" decoding="async" fetchPriority="high" />
          <span class="brand-title" aria-hidden="true">{BRAND_NAME}</span>
        </a>
        <div class="top-actions">
          <select
            class="select-control-trigger unsupported-language-select"
            aria-label={copy.language}
            value={locale}
            onChange={(event) => setLocale(event.currentTarget.value as UnsupportedBrowserLocale)}
          >
            {localeOptions.map((option) => (
              <option value={option.value} key={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </header>
      <section class="app-probe-shell">
        <div class="app-network-state">
          <h1>{copy.title}</h1>
          <p>{copy.body}</p>
          {props.report.missing.length ? (
            <div class="unsupported-missing">
              <span>{copy.missing}</span>
              <strong>{props.report.missing.join(', ')}</strong>
            </div>
          ) : null}
          <section class="unsupported-diagnostics" aria-labelledby="unsupported-diagnostics-title">
            <div class="unsupported-diagnostics-heading">
              <strong id="unsupported-diagnostics-title">{copy.diagnostics}</strong>
              <span>{copy.diagnosticsHint}</span>
            </div>
            <dl class="unsupported-diagnostics-list">
              {diagnosticRows.map((row) => (
                <div class="unsupported-diagnostics-row" key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </section>
    </main>
  );
}
