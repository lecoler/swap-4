import { render } from 'preact';
import { getBrowserDiagnostics, type BrowserDiagnosticScope } from './browser-diagnostics';
import type { BrowserSupportReport } from './browser-support';
import { UnsupportedBrowser } from './UnsupportedBrowser';

export function renderUnsupportedBrowserPage(
  root: HTMLElement,
  report: BrowserSupportReport,
  language: string | undefined,
  scope: BrowserDiagnosticScope,
): void {
  root.textContent = '';
  render(
    <UnsupportedBrowser
      diagnostics={getBrowserDiagnostics(scope)}
      report={report}
      language={language}
    />,
    root,
  );
}
