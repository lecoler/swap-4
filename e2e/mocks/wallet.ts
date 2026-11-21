import type { Page } from '@playwright/test';
import { getPrimaryRpcHttpUrl, getRpcHttpUrls } from '../../src/ecosystems/evm/config/node';

const MOCK_BALANCE_HEX = '0x3635c9adc5dea00000';
const MOCK_BALANCE_WORD = `0x${MOCK_BALANCE_HEX.slice(2).padStart(64, '0')}`;

interface InstallMockWalletOptions {
  mockRpc?: boolean;
  rejectSendTransaction?: boolean;
  chainId?: number;
  connectChainId?: number;
  rejectSwitchChain?: boolean;
}

export async function installMockWallet(page: Page, options: InstallMockWalletOptions = {}) {
  const chainId = options.chainId ?? 56;
  const chainIdHex = `0x${chainId.toString(16)}`;
  await page.addInitScript(({
    walletChainIdHex,
    useInlineRpcMock,
    rejectSendTransaction,
    rpcUrl,
    connectChainId,
    rejectSwitchChain,
  }: {
    walletChainIdHex: string;
    useInlineRpcMock: boolean;
    rejectSendTransaction: boolean;
    rpcUrl: string;
    connectChainId?: number;
    rejectSwitchChain: boolean;
  }) => {
    let account = '0x1111111111111111111111111111111111111111';
    const accountListeners = new Set<(accounts: string[]) => void>();
    const mockBalanceHex = '0x3635c9adc5dea00000';
    const mockBalanceWord = `0x${mockBalanceHex.slice(2).padStart(64, '0')}`;
    const inlineRpcResult = (method: string) => {
      if (method === 'eth_call') return mockBalanceWord;
      if (method === 'eth_getBalance') return mockBalanceHex;
      if (method === 'eth_chainId') return walletChainIdHex;
      if (method === 'eth_blockNumber') return '0x1';
      if (method === 'eth_gasPrice') return '0x3b9aca00';
      return undefined;
    };
    const forwardRpc = async (method: string, params?: unknown[]) => {
      if (useInlineRpcMock) {
        const result = inlineRpcResult(method);
        if (result !== undefined) return result;
      }
      const response = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params ?? [] }),
      });
      const payload = await response.json() as { result?: unknown; error?: { message?: string } };
      if (payload.error) throw new Error(payload.error.message ?? 'Mock wallet RPC request failed');
      return payload.result;
    };
    const recordedTransactions: Record<string, unknown>[] = [];
    Object.defineProperty(window, '__wMockWalletTransactions', {
      value: recordedTransactions,
      configurable: true,
    });
    const serializeTx = (tx: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(tx).map(([key, value]) => [key, typeof value === 'bigint' ? `0x${value.toString(16)}` : value]),
      );
    const provider = {
      isMetaMask: true,
      selectedAddress: account,
      chainId: walletChainIdHex,
      request: async ({ method, params }: { method: string; params?: unknown[] }) => {
        if (method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
        if (method === 'eth_requestAccounts') {
          if (connectChainId) {
            walletChainIdHex = `0x${connectChainId.toString(16)}`;
            provider.chainId = walletChainIdHex;
          }
          return [account];
        }
        if (method === 'eth_accounts') return [account];
        if (method === 'eth_chainId') return walletChainIdHex;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (
          method === 'eth_call' ||
          method === 'eth_getBalance' ||
          method === 'eth_blockNumber' ||
          method === 'eth_gasPrice'
        ) {
          return forwardRpc(method, params);
        }
        if (method === 'eth_sendTransaction') {
          if (rejectSendTransaction) {
            const rejection = new Error('User rejected the request.') as Error & { code: number };
            rejection.code = 4001;
            throw rejection;
          }
          if (params?.[0] && typeof params[0] === 'object') recordedTransactions.push(serializeTx(params[0] as Record<string, unknown>));
          return '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
        }
        if (method === 'wallet_switchEthereumChain') {
          if (rejectSwitchChain) throw Object.assign(new Error('User rejected network switch'), { code: 4001 });
          walletChainIdHex = (params?.[0] as { chainId: string }).chainId;
          provider.chainId = walletChainIdHex;
          return null;
        }
        if (method === 'wallet_addEthereumChain') return null;
        return null;
      },
      on(event: string, listener: (accounts: string[]) => void) {
        if (event === 'accountsChanged') accountListeners.add(listener);
      },
      removeListener(event: string, listener: (accounts: string[]) => void) {
        if (event === 'accountsChanged') accountListeners.delete(listener);
      },
      selectMockAccount(next: string) {
        account = next;
        provider.selectedAddress = next;
        for (const listener of accountListeners) listener([next]);
      },
    };
    Object.defineProperty(window, 'ethereum', {
      value: provider,
      configurable: true,
    });
  }, {
    walletChainIdHex: chainIdHex,
    useInlineRpcMock: options.mockRpc !== false,
    rejectSendTransaction: options.rejectSendTransaction === true,
    rpcUrl: getPrimaryRpcHttpUrl(chainId),
    connectChainId: options.connectChainId,
    rejectSwitchChain: options.rejectSwitchChain === true,
  });
  if (options.mockRpc === false) return;
  const rpcUrls = getRpcHttpUrls(chainId);
  await page.route((url) => rpcUrls.some((rpcUrl) => url.href === rpcUrl || url.href.startsWith(`${rpcUrl}/`)), async (route) => {
    const request = route.request().postDataJSON() as { id?: number; method?: string };
    const result = request.method === 'eth_call'
      ? MOCK_BALANCE_WORD
      : request.method === 'eth_getBalance'
        ? MOCK_BALANCE_HEX
        : request.method === 'eth_chainId'
          ? chainIdHex
          : '0x1';
    await route.fulfill({
      json: {
        jsonrpc: '2.0',
        id: request.id ?? 1,
        result,
      },
    });
  });
}

export async function getMockWalletTransactions(page: Page): Promise<Record<string, unknown>[]> {
  return page.evaluate(() => ((window as unknown as { __wMockWalletTransactions?: Record<string, unknown>[] }).__wMockWalletTransactions ?? []));
}

export async function connectMockWallet(page: Page) {
  await page.getByRole('button', { name: '连接钱包', exact: true }).click();
  await page
    .getByRole('dialog', { name: '连接钱包' })
    .getByRole('button', { name: /MetaMask/ })
    .click();
}

export async function switchMockWalletAccount(page: Page, account: string) {
  await page.evaluate((next) => {
    const { ethereum } = window as unknown as { ethereum: { selectMockAccount: (address: string) => void } };
    ethereum.selectMockAccount(next);
  }, account);
}

export async function installMultiWallet(page: Page) {
  await page.addInitScript(() => {
    const makeProvider = (flag: string) => ({
      [flag]: true,
      request: async ({ method }: { method: string }) => {
        if (method === 'eth_requestAccounts') return ['0x1111111111111111111111111111111111111111'];
        if (method === 'eth_accounts') return ['0x1111111111111111111111111111111111111111'];
        if (method === 'eth_chainId') return '0x38';
        return null;
      },
      on: () => undefined,
      removeListener: () => undefined,
    });
    Object.defineProperty(window, 'ethereum', {
      value: makeProvider('isMetaMask'),
      configurable: true,
    });
    Object.defineProperty(window, 'okxwallet', {
      value: makeProvider('isOkxWallet'),
      configurable: true,
    });
  });
}
