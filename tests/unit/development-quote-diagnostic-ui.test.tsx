import { fireEvent, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearUnifiedV7DevelopmentDiagnosticForTests,
  retainUnifiedV7DevelopmentDiagnostic,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/development-diagnostic';
import {
  installUnifiedV7DevelopmentDiagnosticUi,
  uninstallUnifiedV7DevelopmentDiagnosticUiForTests,
} from '../../src/ecosystems/evm/features/swap/components/development-quote-diagnostic-ui';

describe('Unified V7 development diagnostic UI', () => {
  afterEach(() => {
    uninstallUnifiedV7DevelopmentDiagnosticUiForTests();
    clearUnifiedV7DevelopmentDiagnosticForTests();
    document.body.textContent = '';
  });

  it('mounts under the swap panel, yields to action errors, and can be dismissed', async () => {
    document.body.innerHTML = '<div class="swap-card-slot"><section class="swap-panel"></section></div>';
    installUnifiedV7DevelopmentDiagnosticUi();
    retainUnifiedV7DevelopmentDiagnostic('route-a', '[Unified 开发诊断] route details');

    const alert = await screen.findByRole('alert');
    expect(alert.closest('.swap-panel')).not.toBeNull();

    const actionError = document.createElement('div');
    actionError.className = 'error swap-submit-error';
    document.querySelector('.swap-panel')?.append(actionError);
    await Promise.resolve();
    expect((alert.parentElement as HTMLElement).hidden).toBe(true);

    actionError.remove();
    await Promise.resolve();
    expect((alert.parentElement as HTMLElement).hidden).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: '关闭开发报价诊断' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
