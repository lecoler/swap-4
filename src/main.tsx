import { render } from 'preact';
import { getBrowserSupportReport } from './shared/compat/browser-support';
import './styles/index.css';

interface StartupBridge {
  fail: (reason?: string) => void;
  ready: () => void;
}

const startupBridge = (
  window as Window & { __MUSKSWAP_STARTUP__?: StartupBridge }
).__MUSKSWAP_STARTUP__;
const root = document.getElementById('app');

if (!root) {
  throw new Error('Missing #app mount node');
}

const supportReport = getBrowserSupportReport(window);

if (!supportReport.supported) {
  const fallback = document.createElement('main');
  fallback.className = 'unsupported-browser';
  fallback.setAttribute('role', 'alert');
  const fallbackTitle = document.createElement('h1');
  const fallbackBody = document.createElement('p');
  const useEnglish = navigator.language.toLowerCase().startsWith('en');
  fallbackTitle.textContent = useEnglish ? 'Browser missing required features' : '浏览器缺少必需能力';
  fallbackBody.textContent = useEnglish
    ? 'Upgrade your browser or open MuskSwap in a supported wallet browser.'
    : '请升级浏览器，或使用受支持的钱包内置浏览器打开 MuskSwap。';
  fallback.append(fallbackTitle, fallbackBody);
  root.textContent = '';
  root.appendChild(fallback);
  startupBridge?.ready();
  // 升级提示先安全呈现；完整诊断与语言切换独立加载，不进入正常交易首屏依赖图。
  void import('./shared/compat/unsupported-browser-runtime')
    .then(({ renderUnsupportedBrowserPage }) => (
      renderUnsupportedBrowserPage(root, supportReport, navigator.language, window)
    ))
    .catch(() => undefined);
} else {
  // 通过能力检测后再加载业务模块，避免不支持 BigInt 的内核提前解析业务代码导致白屏。
  void import('./app/App')
    .then(({ App }) => {
      root.textContent = '';
      render(<App />, root);
      startupBridge?.ready();
    })
    .catch(() => startupBridge?.fail('Application module failed to load'));
}
