import type { Page } from '@playwright/test';

export async function mockGoPlus(page: Page) {
  await page.route('**/token_security/**', async (route) => {
    await route.fulfill({
      json: {
        code: 1,
        result: {
          '0x55d398326f99059ff775485246999027b3197955': {
            buy_tax: '0',
            sell_tax: '0',
            is_honeypot: '0',
            is_blacklisted: '0',
            is_proxy: '0',
            is_mintable: '0',
            trust_list: '1',
          },
        },
      },
    });
  });
}
