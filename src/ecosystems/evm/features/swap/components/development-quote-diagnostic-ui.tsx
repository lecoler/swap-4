import { render } from 'preact';
import {
  getRetainedUnifiedV7DevelopmentDiagnostic,
  UNIFIED_V7_DEVELOPMENT_DIAGNOSTIC_EVENT,
} from '../../../domains/unified/versions/single-plan-v7/development-diagnostic';
import { DevelopmentQuoteDiagnosticBanner } from './DevelopmentQuoteDiagnosticBanner';

let installed = false;
let mountElement: HTMLDivElement | undefined;
let observedPanel: HTMLElement | undefined;
let panelObserver: MutationObserver | undefined;

function updateActionErrorVisibility(): void {
  if (!mountElement || !observedPanel) return;
  const hasActionError = Array.from(observedPanel.children).some((child) => (
    child !== mountElement && child.classList.contains('swap-submit-error')
  ));
  mountElement.hidden = hasActionError;
  mountElement.setAttribute('aria-hidden', hasActionError ? 'true' : 'false');
}

function removeDiagnostic(): void {
  panelObserver?.disconnect();
  panelObserver = undefined;
  observedPanel = undefined;
  if (!mountElement) return;
  render(null, mountElement);
  mountElement.remove();
  mountElement = undefined;
}

function showDiagnostic(message: string | undefined): void {
  if (!message) {
    removeDiagnostic();
    return;
  }
  const panel = document.querySelector<HTMLElement>('.swap-card-slot .swap-panel');
  if (!panel) return;
  if (observedPanel !== panel) removeDiagnostic();
  if (!mountElement) {
    mountElement = document.createElement('div');
    mountElement.dataset.unifiedDevelopmentDiagnosticHost = 'true';
    panel.append(mountElement);
  }
  observedPanel = panel;
  render(<DevelopmentQuoteDiagnosticBanner message={message} />, mountElement);
  panelObserver?.disconnect();
  panelObserver = new MutationObserver(updateActionErrorVisibility);
  panelObserver.observe(panel, { childList: true });
  updateActionErrorVisibility();
}

function handleDiagnostic(event: Event): void {
  showDiagnostic((event as CustomEvent<string | undefined>).detail);
}

export function installUnifiedV7DevelopmentDiagnosticUi(): void {
  if (installed) return;
  installed = true;
  window.addEventListener(UNIFIED_V7_DEVELOPMENT_DIAGNOSTIC_EVENT, handleDiagnostic);
  showDiagnostic(getRetainedUnifiedV7DevelopmentDiagnostic());
}

export function uninstallUnifiedV7DevelopmentDiagnosticUiForTests(): void {
  if (installed) {
    window.removeEventListener(UNIFIED_V7_DEVELOPMENT_DIAGNOSTIC_EVENT, handleDiagnostic);
    installed = false;
  }
  removeDiagnostic();
}
