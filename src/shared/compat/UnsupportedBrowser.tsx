import { useState } from 'preact/hooks';
import { SelectControl } from '../components/SelectControl';
import { LOCALE_OPTIONS } from '../i18n/locale-options';
import type { BrowserSupportReport } from './browser-support';

interface UnsupportedBrowserProps {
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
  },
  'zh-TW': {
    title: '瀏覽器缺少必需能力',
    body: '目前瀏覽器缺少 Web3 交易必需能力，請升級瀏覽器，或使用 MetaMask、TokenPocket、OKX、Binance、Gate 等錢包內建瀏覽器開啟。',
    missing: '缺失能力',
    language: '語言',
  },
  'en-US': {
    title: 'Browser missing required features',
    body: 'This browser is missing required Web3 trading capabilities. Upgrade your browser or open MuskSwap in a wallet browser such as MetaMask, TokenPocket, OKX, Binance, or Gate.',
    missing: 'Missing features',
    language: 'Language',
  },
} as const;

function resolveLocale(language?: string): UnsupportedBrowserLocale {
  if (language?.toLowerCase().startsWith('zh-tw') || language?.toLowerCase().startsWith('zh-hk')) return 'zh-TW';
  if (language?.toLowerCase().startsWith('en')) return 'en-US';
  return 'zh-CN';
}

export function UnsupportedBrowser(props: UnsupportedBrowserProps) {
  const [locale, setLocale] = useState<UnsupportedBrowserLocale>(() => resolveLocale(props.language));
  const copy = messages[locale];
  return (
    <main class="app-shell unsupported-browser-shell" role="alert">
      <header class="topbar" role="banner">
        <a class="brand" href="/" aria-label="MuskSwap">
          <img class="brand-mark" src="/assets/brand/musk-logo.png" alt="" />
          <span class="brand-title" aria-hidden="true">
            <img class="brand-title-image brand-title-image-light" src="/assets/brand/nav-title-light.png" alt="" />
            <img class="brand-title-image brand-title-image-dark" src="/assets/brand/nav-title-dark.png" alt="" />
          </span>
        </a>
        <div class="top-actions">
          <SelectControl
            ariaLabel={copy.language}
            value={locale}
            onChange={setLocale}
            options={LOCALE_OPTIONS}
          />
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
        </div>
      </section>
    </main>
  );
}
