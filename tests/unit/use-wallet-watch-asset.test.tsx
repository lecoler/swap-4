import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenBalanceView } from '../../src/shared/components/swap/TokenBalanceView';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const mocks = vi.hoisted(() => ({
  createPublicReadClient: vi.fn(),
  publicRequest: vi.fn(),
  watchAsset: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: mocks.createPublicReadClient,
}));

vi.mock('viem/actions', () => ({
  watchAsset: mocks.watchAsset,
}));

import { useWalletWatchAsset } from '../../src/ecosystems/evm/domains/wallet/use-wallet-watch-asset';

const wallet: WalletState = {
  walletId: 'tokenpocket',
  account: '0x1111111111111111111111111111111111111111',
  chainId: 56,
  provider: {
    request: vi.fn(),
  },
};

const token: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'USDT',
  decimals: 18,
};

function Harness(props: {
  wallet?: WalletState;
  token: Token;
}) {
  const watchAsset = useWalletWatchAsset({ chainId: 56, wallet: props.wallet });
  return <TokenBalanceView balance="10" action={watchAsset.actionFor(props.token)} />;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createPublicReadClient.mockReturnValue({ request: mocks.publicRequest });
  mocks.publicRequest.mockResolvedValue('0x60016000');
});

describe('useWalletWatchAsset', () => {
  it('uses the connected wallet logo and hides the action for native tokens', () => {
    const { rerender } = render(<Harness wallet={wallet} token={token} />);
    const button = screen.getByRole('button', { name: '将 USDT 添加到 TokenPocket' });
    expect(button.querySelector('img')?.getAttribute('src')).toBe('/assets/wallets/tokenpocket.png');

    rerender(
      <Harness
        wallet={wallet}
        token={{
          chainId: 56,
          address: '0x0000000000000000000000000000000000000000',
          symbol: 'BNB',
          decimals: 18,
        }}
      />,
    );
    expect(screen.queryByRole('button', { name: /TokenPocket/ })).toBeNull();
  });

  it('disables the action without switching the wallet when the network differs', () => {
    render(<Harness wallet={{ ...wallet, chainId: 1 }} token={token} />);

    const button = screen.getByRole('button', { name: '请先将钱包切换到 BSC，再添加此代币。' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(mocks.publicRequest).not.toHaveBeenCalled();
  });

  it('allows a valid symbol longer than 11 characters and rejects only the defensive cap', () => {
    const { rerender } = render(
      <Harness wallet={wallet} token={{ ...token, symbol: 'Matthew Coin' }} />,
    );

    const button = screen.getByRole('button', { name: '将 Matthew Coin 添加到 TokenPocket' });
    expect((button as HTMLButtonElement).disabled).toBe(false);

    rerender(<Harness wallet={wallet} token={{ ...token, symbol: 'A'.repeat(65) }} />);
    const invalidButton = screen.getByRole('button', {
      name: '代币信息无效，无法添加到钱包。',
    });
    expect((invalidButton as HTMLButtonElement).disabled).toBe(true);
  });

  it('allows only one wallet prompt at a time and shows transient success feedback', async () => {
    let resolvePrompt: ((value: boolean) => void) | undefined;
    mocks.watchAsset.mockReturnValue(new Promise<boolean>((resolve) => {
      resolvePrompt = resolve;
    }));
    render(<Harness wallet={wallet} token={token} />);

    const button = screen.getByRole('button', { name: '将 USDT 添加到 TokenPocket' });
    fireEvent.click(button);
    await waitFor(() => expect(mocks.watchAsset).toHaveBeenCalledOnce());
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');

    fireEvent.click(button);
    expect(mocks.watchAsset).toHaveBeenCalledOnce();

    await act(async () => {
      resolvePrompt?.(true);
      await Promise.resolve();
    });
    expect((await screen.findByRole('status')).textContent).toBe('已将 USDT 添加到 TokenPocket。');
  });
});
