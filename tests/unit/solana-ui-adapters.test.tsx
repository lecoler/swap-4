import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { toSolanaSwapTokenView } from '../../src/ecosystems/solana/components/solana-ui-adapters';
import { toSolanaSwapTokenView as toSolanaSwapPageTokenView } from '../../src/ecosystems/solana/components/solana-swap-page-adapters';
import type { SolanaToken } from '../../src/ecosystems/solana/domains/types';

const solToken: SolanaToken = {
  id: 'usdt-sol',
  mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkYj1zDPK9wSukw7M',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 6,
};

describe('solana ui adapters', () => {
  it('uses the EVM-sized token avatar in the swap token button', () => {
    const tokenView = toSolanaSwapTokenView(solToken);
    const { container } = render(<div>{tokenView?.avatar}</div>);
    const avatar = container.querySelector('.token-avatar');

    expect(avatar?.classList.contains('sm')).toBe(true);
    expect(container.querySelector('.token-avatar-chain')?.getAttribute('src')).toBe('/assets/chains/sol.svg');
    expect(tokenView?.decimals).toBe(6);
    expect(toSolanaSwapPageTokenView(solToken)?.decimals).toBe(6);
  });
});
