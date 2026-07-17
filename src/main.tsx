import { render } from 'preact';
import { getBrowserSupportReport } from './shared/compat/browser-support';
import { UnsupportedBrowser } from './shared/compat/UnsupportedBrowser';
import './styles/index.css';

const root = document.getElementById('app');

if (!root) {
  throw new Error('Missing #app mount node');
}

const supportReport = getBrowserSupportReport(window);

if (!supportReport.supported) {
  render(<UnsupportedBrowser report={supportReport} language={navigator.language} />, root);
} else {
  // 通过能力检测后再加载业务模块，避免不支持 BigInt 的内核提前解析业务代码导致白屏。
  void Promise.all([
    import('./shared/preferences/user-preferences-migration'),
    import('./app/App'),
  ]).then(([{ migrateLegacyUserPreferences }, { App }]) => {
    migrateLegacyUserPreferences();
    render(<App />, root);
  });
}
