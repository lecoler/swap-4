import { expect, test } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';
import { mockAggregator } from './mocks/aggregator';
import { installMockSolanaWallets, mockSolanaSwapApis } from './mocks/solana-wallet';

const languages = [
  { label: 'English', heading: 'Swap tokens', selector: 'Select pay token', search: 'Search name or contract address' },
  { label: '繁體中文', heading: '兌換', selector: '選擇支付代幣', search: '搜尋名稱或合約地址' },
  { label: '한국어', heading: '토큰 교환', selector: '지불 토큰 선택', search: '이름 또는 계약 주소 검색' },
  { label: '日本語', heading: 'スワップトークン', selector: '支払いトークンを選択', search: '名前または契約住所を検索' },
  { label: '简体中文', heading: '兑换', selector: '选择支付代币', search: '搜索名称或合约地址' },
];

for (const ecosystem of ['EVM', 'Solana']) {
  test(`${ecosystem} loads all five languages and preserves lazy dialog translations`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    if (ecosystem === 'Solana') {
      await installMockSolanaWallets(page);
      await mockSolanaSwapApis(page);
    } else {
      await installMockWallet(page);
      await mockAggregator(page);
    }
    await page.goto('/');
    for (const language of languages) {
      await page.getByRole('button', { name: /^(语言|語言|Language|언어|言語)$/ }).click();
      await page.getByRole('option', { name: language.label, exact: true }).click();
      await expect(page.getByRole('heading', { name: language.heading, exact: true })).toBeVisible();
      await page.locator('.token-button').first().click();
      const dialog = page.getByRole('dialog', { name: language.selector, exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByPlaceholder(language.search, { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
    }
    await page.reload();
    await expect(page.getByRole('heading', { name: '兑换', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
}
