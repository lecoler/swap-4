import { render } from 'preact';
import { getBrowserSupportReport } from './shared/compat/browser-support';
import './styles/index.css';

interface StartupBridge {
  fail: (reason?: string) => void;
  ready: () => void;
}

function formatStartupFailure(label: string, reason: unknown): string {
  if (typeof reason === 'string') return reason ? `${label}: ${reason}` : label;
  if (!reason || typeof reason !== 'object') return label;
  const error = reason as { message?: unknown; name?: unknown };
  const name = typeof error.name === 'string' ? error.name : '';
  const message = typeof error.message === 'string' ? error.message : '';
  const detail = name && message && !message.startsWith(`${name}:`)
    ? `${name}: ${message}`
    : message || name;
  return detail ? `${label}: ${detail.slice(0, 500)}` : label;
}

const startupBridge = (
  window as Window & { __MUSKSWAP_STARTUP__?: StartupBridge }
).__MUSKSWAP_STARTUP__;
const root = document.getElementById('app');

if (import.meta.env.DEV) {
  void import('./ecosystems/evm/features/swap/components/development-quote-diagnostic-ui')
    .then(({ installUnifiedV7DevelopmentDiagnosticUi }) => installUnifiedV7DevelopmentDiagnosticUi())
    .catch(() => undefined);
}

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
  // 与首屏并行恢复配额；即使存储不可用，应用仍使用内存状态继续启动。
  void import('./shared/storage/local-storage-startup')
    .then(({ runLocalStorageStartupMaintenance }) => runLocalStorageStartupMaintenance(window.localStorage))
    .catch(() => undefined);

  // 通过能力检测后再加载业务模块，避免不支持 BigInt 的内核提前解析业务代码导致白屏。
  void import('./app/App').then(
    ({ App }) => {
      const useEnglish = navigator.language.toLowerCase().startsWith('en');
      const renderFailureLabel = useEnglish ? 'Application rendering failed' : '应用首次渲染失败';
      try {
        root.textContent = '';
        render(<App />, root);
        startupBridge?.ready();
      } catch (error) {
        startupBridge?.fail(formatStartupFailure(renderFailureLabel, error));
      }
    },
    (error: unknown) => {
      const useEnglish = navigator.language.toLowerCase().startsWith('en');
      const moduleFailureLabel = useEnglish ? 'Application module load failed' : '应用模块加载失败';
      startupBridge?.fail(formatStartupFailure(moduleFailureLabel, error));
    },
  );
}
