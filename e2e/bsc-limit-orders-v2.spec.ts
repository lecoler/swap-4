import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { hashTypedData, parseUnits } from 'viem';
import type { Prepared, PrepareRequest } from '../src/ecosystems/evm/domains/limit-orders/client';
import { mockAggregator } from './mocks/aggregator';
import { mockGoPlus } from './mocks/goplus';
import { installMockWallet, connectMockWallet, switchMockWalletAccount } from './mocks/wallet';
import { bscLimitTargetPriceKey } from '../src/shared/storage/local-storage-evm-keys';

const signingVector = JSON.parse(readFileSync(new URL('../tests/fixtures/limit-orders-v2/signing-vector.json', import.meta.url), 'utf8')) as Pick<Prepared, 'typedData'>;

test('quick-wraps exactly the BNB pay amount and carries the order draft to WBNB after confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMockWallet(page, { mockRpc: false });
  let confirmed = false;
  await mockAggregator(page, { receiptStatus: () => confirmed ? '0x1' : undefined });
  await mockGoPlus(page);
  const orderCalls: string[] = [];
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    orderCalls.push(path);
    return route.fulfill({ json: path.endsWith('/config') ? { chainId: 56, contract: '0x439a77db47f97de596d5bbc3bc6495dbc957e825' }
      : path.endsWith('/status') ? { chainId: 56, apiReady: true } : { tasks: [] } });
  });
  await page.goto('/bsc?i=0x0000000000000000000000000000000000000000&o=0x55d398326f99059ff775485246999027b3197955');
  await connectMockWallet(page);
  await page.getByRole('tab', { name: '限价', exact: true }).click();
  const form = page.locator('.limit-panel');
  const pay = form.getByLabel('支付', { exact: true });
  const target = form.locator('#limit-target-price');
  const wrap = form.getByRole('button', { name: '封装为 WBNB' });
  await expect(wrap).toBeDisabled();
  await pay.fill('0.02050');
  await target.fill('543.250');
  await form.getByRole('button', { name: '有效期' }).click();
  await page.getByRole('option', { name: '7 天' }).click();
  await wrap.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __wMockWalletTransactions: unknown[] }).__wMockWalletTransactions.length)).toBe(1);
  const tx = await page.evaluate(() => (window as unknown as { __wMockWalletTransactions: { to: string; data: string; value: string }[] }).__wMockWalletTransactions[0]);
  expect(tx.to.toLowerCase()).toBe('0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c');
  expect(tx.data).toBe('0xd0e30db0');
  expect(BigInt(tx.value)).toBe(parseUnits('0.02050', 18));
  await expect(form.getByRole('heading', { name: '卖出 BNB，买入 USDT' })).toBeVisible();
  confirmed = true;
  await expect(form.getByRole('heading', { name: '卖出 WBNB，买入 USDT' })).toBeVisible();
  await expect(pay).toHaveValue('0.02050');
  await expect(target).toHaveValue('543.250');
  await expect(form.getByRole('button', { name: '有效期' })).toContainText('7 天');
  await expect(wrap).toHaveCount(0);
  expect(orderCalls.filter((path) => /\/(?:orders|auth)(?:\/|$)/.test(path))).toEqual([]);
});

for (const width of [390, 1280]) {
  test(`BSC limit entry, order form and return to market at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await installMockWallet(page, { mockRpc: false });
    const quotedAmounts: string[] = [];
    await mockAggregator(page, { onQuoteRequest: (quote) => { if (!quote.exactOutput) quotedAmounts.push(quote.amount); } });
    await mockGoPlus(page);
    let scanRequests = 0;
    let challenges = 0, logins = 0, revocations = 0;
    const maker = '0x1111111111111111111111111111111111111111' as const;
    let preparedMinimum: string | undefined;
    const hash = '0x' + '11'.repeat(32);
    const txHash = '0x' + '22'.repeat(32);
    const filled = { orderHash: hash, status: 'FILLED', chainStatus: 1, updatedAt: 1800000042000, reason: null,
      order: { maker, tokenIn: '0x55d398326f99059ff775485246999027b3197955', tokenOut: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
        amountIn: '50000000000000000000', minAmountOut: '61500000000000000', createdAt: '1800000000', expiresAt: '1800086400' } };
    const waiting = { ...filled, orderHash: '0x' + '33'.repeat(32), status: 'WAITING', chainStatus: 0, reason: 'INSUFFICIENT_ALLOWANCE' };
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/auth/challenges')) {
        challenges++;
        return route.fulfill({ json: { id: 'test', maker, message: 'Sign in', expiresAt: Date.now() / 1000 + 300 } });
      }
      if (path.endsWith('/auth/sessions')) {
        logins++;
        return route.fulfill({ json: { maker, token: 'test-session', expiresAt: Date.now() / 1000 + 3600 } });
      }
      if (path.endsWith('/auth/session') && route.request().method() === 'DELETE') {
        expect(route.request().headers().authorization).toBe('Bearer test-session');
        revocations++;
        return route.fulfill({ status: 204 });
      }
      if (path.endsWith('/orders')) {
        expect(route.request().headers().authorization).toBe('Bearer test-session');
        const status = new URL(route.request().url()).searchParams.get('status');
        const items = [waiting, filled].filter((order) => order.status === status);
        return route.fulfill({ json: { items, nextCursor: '' } });
      }
      if (path.endsWith('/orders/prepare')) {
        const { lifetimeDays, ...terms } = route.request().postDataJSON() as PrepareRequest;
        const now = Math.floor(Date.now() / 1000);
        const order = { ...terms, maker, createdAt: String(now), expiresAt: String(now + lifetimeDays * 86400), salt: '1', nonce: '0' };
        preparedMinimum = order.minAmountOut;
        const typedData = { ...signingVector.typedData, message: order };
        return route.fulfill({ json: { prepareId: 'p', prepareExpiresAt: String(now + 300), order, orderHash: hashTypedData(typedData),
          approval: { token: order.tokenIn, spender: typedData.domain.verifyingContract, amount: order.amountIn }, typedData } });
      }
      if (path.endsWith('/' + hash)) return route.fulfill({ json: { ...filled, transactions: [{ hash: txHash, state: 'CONFIRMED', blockNumber: '3' }],
        settlement: { inputDebited: filled.order.amountIn, outputReceived: '63000000000000000' } } });
      if (path.endsWith('/' + waiting.orderHash)) return route.fulfill({ json: { ...waiting, transactions: [] } });
      if (path.endsWith('/scan/tasks')) scanRequests++;
      const json = path.endsWith('/config') ? {
        chainId: 56, contract: '0x439a77db47f97de596d5bbc3bc6495dbc957e825',
        browserRpcUrls: ['https://bsc-dataseed.bnbchain.org/'],
        quoteUrl: 'https://api.muskswap.ai/v3/quote', quoteConfigUrl: 'https://api.muskswap.ai/quote/config',
      }
        : path.endsWith('/status') ? { chainId: 56, apiReady: true, ready: true, executionReady: true, broadcastEnabled: true } : { tasks: [] };
      return route.fulfill({ json });
    });
    await page.goto('/bsc?i=' + filled.order.tokenIn + '&o=' + filled.order.tokenOut);
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ tokenSide: 'tokenOut', usd: '812.5000' })),
      bscLimitTargetPriceKey(maker, hash));
    await page.getByRole('tab', { name: '限价', exact: true }).click();
    const form = page.locator('.limit-panel');
    await expect(form.getByRole('heading', { name: '限价挂单', level: 1 })).toBeVisible();
    const protectionCard = form.locator('.quote-details').filter({ has: page.getByText('滑点', { exact: true }) });
    const direction = protectionCard.getByRole('heading', { name: '卖出 USDT，买入 WBNB' });
    await expect(direction).toBeVisible();
    await expect(direction.locator('+ .limit-expiry-row')).toContainText('有效期');
    await expect(protectionCard.getByRole('button', { name: '有效期' })).toBeVisible();
    await expect(form.getByText('总税率', { exact: true })).toBeVisible();
    await form.getByRole('button', { name: '展开税率明细' }).click();
    await expect(form.getByRole('button', { name: '收起税率明细' })).toHaveAttribute('aria-expanded', 'true');
    await form.getByRole('button', { name: '目标价格说明' }).focus();
    await expect(page.getByRole('tooltip')).toContainText('税后目标价格');
    await form.getByRole('button', { name: '编辑滑点上限' }).click();
    const settings = page.getByRole('dialog', { name: '设置' });
    await settings.getByRole('button', { name: '1%', exact: true }).click();
    await settings.getByRole('button', { name: '关闭' }).click();
    await expect(form.locator('.detail-row').filter({ has: page.getByText('滑点', { exact: true }) })).toContainText('1%');
    const orders = page.getByRole('region', { name: '我的挂单' });
    await expect(orders.getByRole('tab', { name: '进行中' })).toHaveAttribute('aria-selected', 'true');
    await expect(orders.getByText('签名登录后查看我的挂单')).toBeVisible();
    for (const name of ['已完成', '已取消']) {
      await orders.getByRole('tab', { name }).click();
      await expect(orders.getByRole('tabpanel', { name })).toBeVisible();
    }
    const listBox = await orders.boundingBox();
    const formBox = await page.locator('.limit-panel').boundingBox();
    expect(listBox && formBox && (width < 960 ? listBox.y >= formBox.y + formBox.height - 1
      : listBox.x + listBox.width <= formBox.x + 1)).toBe(true);
    expect(listBox && listBox.x >= 0 && listBox.x + listBox.width <= width + 1).toBe(true);
    await expect.poll(() => scanRequests).toBeGreaterThan(0);
    await expect(page.getByText('自动成交已启用')).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: '参与匿名报价扫描' })).toHaveCount(0);
    const targetPrice = page.locator('#limit-target-price');
    await expect(targetPrice).toHaveValue('');
    await targetPrice.pressSequentially('0.000123456789012340');
    await expect(targetPrice).toHaveValue('0.000123456789012340');
    await targetPrice.pressSequentially('1');
    await expect(targetPrice).toHaveValue('0.000123456789012340');
    await expect(targetPrice).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('button', { name: '连接钱包', exact: true }).last()).toBeVisible();
    await page.getByRole('button', { name: '有效期' }).click();
    await page.getByRole('option', { name: '7 天' }).click();
    await expect(page.getByRole('button', { name: '有效期' })).toContainText('7 天');
    const panel = await page.locator('.limit-panel').boundingBox();
    expect(panel && panel.x >= 0 && panel.x + panel.width <= width + 1).toBe(true);
    await page.getByRole('tab', { name: '市价', exact: true }).click();
    await connectMockWallet(page);
    await page.getByRole('tab', { name: '限价', exact: true }).click();
    await page.getByRole('button', { name: '签名登录' }).click();
    await expect(page.getByRole('button', { name: '创建限价单' })).toBeVisible();
    const cardBox = await protectionCard.boundingBox();
    const submitBox = await form.getByRole('button', { name: '创建限价单' }).boundingBox();
    expect(cardBox && submitBox && submitBox.y - (cardBox.y + cardBox.height) >= 12).toBe(true);
    await page.reload();
    await page.getByRole('tab', { name: '限价', exact: true }).click();
    await expect(orders.getByRole('button', { name: /^订单详情/ })).toBeVisible();
    await expect(page.getByRole('button', { name: '创建限价单' })).toBeVisible();
    expect(challenges).toBe(1);
    expect(logins).toBe(1);
    await form.getByLabel('支付', { exact: true }).fill('25');
    await targetPrice.fill('2');
    const minimum = form.getByLabel('最小接收数量', { exact: true });
    await expect(minimum).not.toHaveValue('');
    await expect.poll(() => quotedAmounts).toContain(parseUnits('25', 18).toString());
    const net = await minimum.inputValue();
    await expect(form.getByText('当前报价已达到计入滑点后的最低接收数量，挂单可能立即成交。')).toBeVisible();
    await form.getByRole('button', { name: '可能立即成交，继续挂单' }).click();
    const review = page.getByRole('dialog', { name: '确认限价单' });
    await expect(review.getByText(net + ' WBNB', { exact: true })).toBeVisible();
    await expect(review.getByText('1%', { exact: true })).toBeVisible();
    const confirmOrder = review.getByRole('button', { name: '可能立即成交，签名并提交挂单' });
    const editPrice = review.getByRole('button', { name: '返回改价' });
    await expect(confirmOrder).toBeVisible();
    const buttonEdges = (button: HTMLElement) => [button.offsetTop, button.offsetTop + button.offsetHeight];
    expect(await confirmOrder.evaluate(buttonEdges)).toEqual(await editPrice.evaluate(buttonEdges));
    expect(preparedMinimum).toBe(parseUnits(net, 18).toString());
    expect(await review.locator('.limit-review').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await editPrice.click();
    await expect(targetPrice).toBeFocused();
    await expect(targetPrice).toHaveValue('2');
    await expect(page.getByRole('button', { name: '退出登录' })).toHaveCount(0);
    const cancelAll = orders.getByRole('button', { name: '全部撤单' });
    await expect(cancelAll).toBeVisible();
    const actionBox = await cancelAll.boundingBox();
    const columnsBox = await orders.locator('.order-columns').boundingBox();
    expect(actionBox && columnsBox && actionBox.y + actionBox.height <= columnsBox.y).toBe(true);
    const activeRow = orders.getByRole('button', { name: /^订单详情/ });
    await expect(activeRow).toHaveClass(/order-blocked/);
    await expect(activeRow).toHaveAttribute('title', '授权额度不足');
    await activeRow.click();
    const activeDetail = orders.getByRole('region', { name: '订单详情' });
    await expect(activeDetail.getByText('授权额度不足')).toBeVisible();
    await expect(activeDetail.getByText('目标价', { exact: true })).toHaveCount(0);
    await expect(activeDetail.getByText('此浏览器无记录')).toHaveCount(0);
    await expect(activeDetail.getByRole('button', { name: '撤销挂单' })).toBeVisible();
    waiting.reason = 'PRICE_NOT_MET';
    await activeRow.click();
    await expect(activeRow).not.toHaveClass(/order-blocked/);
    await orders.getByRole('tab', { name: '已完成' }).click();
    const orderRow = orders.getByRole('button', { name: /^订单详情/ });
    await expect(orderRow).toContainText('100%');
    const pay = await orderRow.locator('.order-pay').boundingBox();
    const receive = await orderRow.locator('.order-receive').boundingBox();
    expect(pay && receive && (width < 960 ? receive.y >= pay.y + pay.height - 1 : receive.x >= pay.x + pay.width - 1)).toBe(true);
    await orderRow.click();
    const detail = orders.getByRole('region', { name: '订单详情' });
    await expect(detail.getByText('目标价', { exact: true })).toBeVisible();
    await expect(detail.getByText('$812.5000 / WBNB')).toBeVisible();
    await expect(detail.getByText('限价汇率')).toBeVisible();
    await expect(detail.getByText('0.063 WBNB')).toBeVisible();
    await expect(detail.getByRole('button', { name: '复制订单编号' })).toBeVisible();
    await expect(detail.getByRole('link')).toHaveAttribute('href', new RegExp(txHash + '$'));
    expect(await detail.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expect(cancelAll).toHaveCount(0);
    await page.getByRole('tab', { name: '市价', exact: true }).click();
    await expect(page.locator('.limit-panel')).toHaveCount(0);
    await page.getByRole('tab', { name: '限价', exact: true }).click();
    await expect(page.getByRole('button', { name: '创建限价单' })).toBeVisible();
    expect(logins).toBe(1);
    expect(revocations).toBe(0);
    if (width === 390) {
      await page.getByRole('tab', { name: '市价', exact: true }).click();
      await page.getByRole('button', { name: /0x1111/ }).first().click();
      await page.getByRole('button', { name: '断开钱包' }).click();
      await connectMockWallet(page);
      await page.getByRole('tab', { name: '限价', exact: true }).click();
    } else {
      await orders.getByRole('tab', { name: '已完成' }).click();
      await expect(orderRow).toBeVisible();
      await switchMockWalletAccount(page, '0x2222222222222222222222222222222222222222');
      await expect(orderRow).toHaveCount(0);
    }
    await expect.poll(() => revocations).toBe(1);
    await expect(orders.getByText('签名登录后查看我的挂单')).toBeVisible();
    await expect(page.getByRole('button', { name: '签名登录' })).toBeVisible();
    expect(logins).toBe(1);
    await page.goto('/base');
    await expect(page.locator('.swap-panel')).toBeVisible();
    await expect(page.getByRole('tab', { name: '限价', exact: true })).toHaveCount(0);
  });
}
