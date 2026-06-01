import type { Page } from '@playwright/test';

export async function installMockWallet(page: Page) {
  await page.addInitScript(() => {
    const provider = {
      isMetaMask: true,
      request: async ({ method }: { method: string }) => {
        if (method === 'eth_requestAccounts') return ['0x1111111111111111111111111111111111111111'];
        if (method === 'eth_accounts') return ['0x1111111111111111111111111111111111111111'];
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_sendTransaction') return '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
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
