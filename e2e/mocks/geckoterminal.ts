import type { Page } from '@playwright/test';

export async function mockGeckoTerminal(page: Page) {
  await page.route('**/simple/networks/**/token_price/**', async (route) => {
    await route.fulfill({
      json: {
        data: {
          id: 'bsc',
          type: 'simple_token_price',
          attributes: {
            token_prices: {
              '0x0000000000000000000000000000000000000000': '600',
              '0x55d398326f99059ff775485246999027b3197955': '1',
            },
          },
        },
      },
    });
  });
}
