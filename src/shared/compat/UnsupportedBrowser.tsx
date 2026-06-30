import type { BrowserSupportReport } from './browser-support';

// 不支持页面也复用 public 静态 Logo，避免图片被打进 JS 依赖图。
const brandLogo = '/assets/brand/musk-logo.png';

interface UnsupportedBrowserProps {
  report: BrowserSupportReport;
  language?: string;
}

const messages = {
  'zh-CN': {
    title: '浏览器缺少必需能力',
    body: '当前浏览器缺少 Web3 交易必需能力，请升级浏览器，或使用 MetaMask、TokenPocket、OKX、Binance、Gate 等钱包内置浏览器打开。',
    missing: '缺失能力',
  },
  'zh-TW': {
    title: '瀏覽器缺少必需能力',
    body: '目前瀏覽器缺少 Web3 交易必需能力，請升級瀏覽器，或使用 MetaMask、TokenPocket、OKX、Binance、Gate 等錢包內建瀏覽器開啟。',
    missing: '缺失能力',
  },
  'en-US': {
    title: 'Browser missing required features',
    body: 'This browser is missing required Web3 trading capabilities. Upgrade your browser or open MuskSwap in a wallet browser such as MetaMask, TokenPocket, OKX, Binance, or Gate.',
    missing: 'Missing features',
  },
} as const;

function resolveMessage(language?: string) {
  if (language?.toLowerCase().startsWith('zh-tw') || language?.toLowerCase().startsWith('zh-hk')) return messages['zh-TW'];
  if (language?.toLowerCase().startsWith('en')) return messages['en-US'];
  return messages['zh-CN'];
}

export function UnsupportedBrowser(props: UnsupportedBrowserProps) {
  const copy = resolveMessage(props.language);
  return (
    <main class="unsupported-browser" role="alert">
      <img class="unsupported-logo" src={brandLogo} alt="" />
      <h1>{copy.title}</h1>
      <p>{copy.body}</p>
      {props.report.missing.length ? (
        <div class="unsupported-missing">
          <span>{copy.missing}</span>
          <strong>{props.report.missing.join(', ')}</strong>
        </div>
      ) : null}
    </main>
  );
}
