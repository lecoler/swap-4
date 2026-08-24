import { fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { DevelopmentQuoteDiagnosticBanner } from '../../src/ecosystems/evm/features/swap/components/DevelopmentQuoteDiagnosticBanner';
import { clearUnifiedV7DevelopmentDiagnosticForTests } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/development-diagnostic';

describe('DevelopmentQuoteDiagnosticBanner', () => {
  afterEach(() => clearUnifiedV7DevelopmentDiagnosticForTests());

  it('renders in the swap error position and supports manual dismissal', async () => {
    const rendered = render(
      <DevelopmentQuoteDiagnosticBanner
        message="[Unified 开发诊断] 已丢弃非最优报价"
      />,
    );

    expect((await screen.findByRole('alert')).textContent).toContain('已丢弃非最优报价');
    fireEvent.click(screen.getByRole('button', { name: '关闭开发报价诊断' }));
    expect(screen.queryByRole('alert')).toBeNull();

    rendered.unmount();
  });
});
