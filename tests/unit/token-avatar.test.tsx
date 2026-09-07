import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { getTokenAsset } from '../../src/ecosystems/evm/assets/token-asset-manifest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { TokenAvatar } from '../../src/ecosystems/evm/components/TokenAvatar';
import { DEFAULT_TOKEN_ASSET } from '../../src/shared/assets/asset-manifest';
import { TokenAvatarView } from '../../src/shared/components/TokenAvatarView';

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const unknown: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'W',
  name: 'W Token',
  decimals: 18,
};

describe('TokenAvatar', () => {
  it('renders token image and chain badge by default', () => {
    const { container, getByAltText } = render(<TokenAvatar token={usdt} />);

    expect(getByAltText('USDT')).toBeTruthy();
    expect(container.querySelector('.token-avatar-chain')).toBeTruthy();
  });

  it('uses the shared fallback image for unknown tokens', () => {
    const { getByAltText } = render(<TokenAvatar token={unknown} />);
    const fallback = getTokenAsset(unknown.chainId, unknown.address, unknown.symbol);

    expect((getByAltText('W') as HTMLImageElement).getAttribute('src')).toBe(fallback.src);
    expect(fallback.src).toBe(DEFAULT_TOKEN_ASSET.src);
  });

  it('keeps the default token image in the shared avatar view', () => {
    const { getByAltText } = render(<TokenAvatarView symbol="ABC" showChainBadge={false} />);

    expect((getByAltText('ABC') as HTMLImageElement).getAttribute('src')).toBe(DEFAULT_TOKEN_ASSET.src);
  });

  it('uses token logoUrl when metadata provides a token image', () => {
    const { getByAltText } = render(<TokenAvatar token={{ ...unknown, logoUrl: 'https://assets.example/w.png' }} />);

    expect((getByAltText('W') as HTMLImageElement).getAttribute('src')).toBe('https://assets.example/w.png');
  });

  it('can hide the chain badge and exposes size classes', () => {
    const { container } = render(<TokenAvatar token={usdt} size="lg" showChainBadge={false} />);

    expect(container.querySelector('.token-avatar-chain')).toBeNull();
    expect(container.querySelector('.token-avatar')?.classList.contains('lg')).toBe(true);
  });
});
