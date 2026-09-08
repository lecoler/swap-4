import { expect, test, type Page } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';
import { installMockSolanaWallet, mockSolanaSwapApis } from './mocks/solana-wallet';

type NetworkTestWindow = Window & {
  ethereum: {
    chainId: string;
    request: (input: { method: string; params?: unknown[] }) => Promise<unknown>;
  };
  __networkIntentTest: { reject: boolean; switches: string[]; release?: () => void };
};

async function openSolanaWithRestorableEvmWallet(page: Page, options: { reject?: boolean; defer?: boolean } = {}) {
  await installMockWallet(page, { mockRpc: false });
  await installMockSolanaWallet(page);
  await page.route('https://**', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const payload = route.request().postDataJSON();
    const requests = Array.isArray(payload) ? payload : [payload];
    if (!requests.every((item) => item?.jsonrpc === '2.0')) return route.fallback();
    const responses = requests.map((item) => ({
      jsonrpc: '2.0',
      id: item.id,
      result: item.method === 'eth_call' ? `0x${'0'.repeat(64)}` : '0x1',
    }));
    await route.fulfill({ json: Array.isArray(payload) ? responses : responses[0] });
  });
  await mockSolanaSwapApis(page);
  await page.addInitScript(({ reject, defer }) => {
    localStorage.setItem('w.userPreferences.v2', JSON.stringify({
      schemaVersion: 2,
      appearance: {},
      navigation: { networkKind: 'solana', selectedEvmChainId: 56 },
      swap: {},
      ui: { announcementLatestReadId: '9999999999999' },
      chainSettings: {},
      walletHints: { lastEvmWalletId: 'metamask', lastSolanaWalletId: 'phantom' },
    }));
    const target = window as unknown as NetworkTestWindow;
    target.__networkIntentTest = { reject: Boolean(reject), switches: [] };
    const request = target.ethereum.request.bind(target.ethereum);
    target.ethereum.request = async (input) => {
      if (input.method === 'wallet_switchEthereumChain') {
        const state = target.__networkIntentTest;
        state.switches.push((input.params?.[0] as { chainId: string }).chainId);
        if (state.reject) throw Object.assign(new Error('User rejected network switch'), { code: 4001 });
        if (defer && state.switches.length === 1) {
          await new Promise<void>((resolve) => { state.release = resolve; });
        }
      }
      return request(input);
    };
  }, options);
  await page.goto('/');
  await expect(page.locator('.chain-pill')).toContainText('Solana');
}

async function chooseNetwork(page: Page, name: string) {
  const dialog = page.getByRole('dialog', { name: /Select network|选择网络/ });
  if (!await dialog.isVisible()) await page.locator('.chain-pill').click();
  await dialog.getByRole('button', { name: new RegExp(`^${name}`) }).click();
}

for (const reject of [false, true]) {
  test(`manual Solana-to-Ethereum selection survives EVM restore and another return (rejected: ${reject})`, async ({ page }) => {
    await openSolanaWithRestorableEvmWallet(page, { reject });
    await chooseNetwork(page, 'Ethereum');
    await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('w.userPreferences.v2')!).navigation.selectedEvmChainId)).toBe(1);
    if (reject) {
      await expect(page.locator('.chain-pill.mismatch')).toBeVisible();
      await expect(page.locator('.swap-cta')).toBeDisabled();
    } else {
      await expect(page.locator('.chain-pill')).toContainText('Ethereum');
      expect(await page.evaluate(() => (window as unknown as NetworkTestWindow).ethereum.chainId)).toBe('0x1');
    }
    await chooseNetwork(page, 'Solana');
    await expect(page.locator('.chain-pill')).toContainText('Solana');
    await page.evaluate(() => { (window as unknown as NetworkTestWindow).__networkIntentTest.reject = false; });
    await chooseNetwork(page, 'Base');
    await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
    await expect(page.locator('.chain-pill')).toContainText('Base');
    await expect.poll(() => page.evaluate(() => (window as unknown as NetworkTestWindow).ethereum.chainId)).toBe('0x2105');
    expect(await page.evaluate(() => (window as unknown as { __wMockWalletTransactions: unknown[] }).__wMockWalletTransactions)).toEqual([]);
  });
}

test('later EVM selections supersede a pending wallet restore after leaving Solana', async ({ page }) => {
  await openSolanaWithRestorableEvmWallet(page, { defer: true });
  await chooseNetwork(page, 'Ethereum');
  await expect.poll(() => page.evaluate(() => (window as unknown as NetworkTestWindow).__networkIntentTest.switches)).toEqual(['0x1']);
  await chooseNetwork(page, 'Base');
  await chooseNetwork(page, 'Arbitrum One');
  await page.evaluate(() => (window as unknown as NetworkTestWindow).__networkIntentTest.release?.());
  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
  await expect(page.locator('.chain-pill')).toContainText('Arbitrum');
  await expect.poll(() => page.evaluate(() => (window as unknown as NetworkTestWindow).ethereum.chainId)).toBe('0xa4b1');
  expect(await page.evaluate(() => (window as unknown as NetworkTestWindow).__networkIntentTest.switches)).toEqual(['0x1', '0xa4b1']);
});
