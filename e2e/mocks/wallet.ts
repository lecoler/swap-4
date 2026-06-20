import type { Page } from '@playwright/test';

const MOCK_BALANCE_HEX = '0x3635c9adc5dea00000';
const MOCK_BALANCE_WORD = `0x${MOCK_BALANCE_HEX.slice(2).padStart(64, '0')}`;

export async function installMockWallet(page: Page) {
  await page.addInitScript(() => {
    const account = '0x1111111111111111111111111111111111111111';
    const recordedTransactions: Record<string, unknown>[] = [];
    Object.defineProperty(window, '__momoswapMockWalletTransactions', {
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
      chainId: '0x38',
      request: async ({ method, params }: { method: string; params?: Record<string, unknown>[] }) => {
        if (method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
        if (method === 'eth_requestAccounts') return [account];
        if (method === 'eth_accounts') return [account];
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_sendTransaction') {
          if (params?.[0]) recordedTransactions.push(serializeTx(params[0]));
          return '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
        }
        if (method === 'wallet_switchEthereumChain') return null;
        if (method === 'wallet_addEthereumChain') return null;
        return null;
      },
      on: () => undefined,
      removeListener: () => undefined,
    };
    Object.defineProperty(window, 'ethereum', {
      value: provider,
      configurable: true,
    });
  });
  await page.route('https://bsc-dataseed.binance.org/**', async (route) => {
    const request = route.request().postDataJSON() as { id?: number; method?: string };
    const result = request.method === 'eth_call' ? MOCK_BALANCE_WORD : request.method === 'eth_getBalance' ? MOCK_BALANCE_HEX : '0x1';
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
  return page.evaluate(() => ((window as unknown as { __momoswapMockWalletTransactions?: Record<string, unknown>[] }).__momoswapMockWalletTransactions ?? []));
}

export async function connectMockWallet(page: Page) {
  await page.getByRole('button', { name: '连接钱包', exact: true }).click();
  await page
    .getByRole('dialog', { name: '连接钱包' })
    .getByRole('button', { name: /MetaMask/ })
    .click();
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
      value: {
        request: async () => '0x38',
        providers: [makeProvider('isMetaMask'), makeProvider('isOkxWallet')],
      },
      configurable: true,
    });
  });
}
