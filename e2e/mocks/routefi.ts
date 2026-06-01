import type { Page } from '@playwright/test';

const tokens = [
  {
    chainId: 56,
    address: '0x0000000000000000000000000000000000000000',
    symbol: 'BNB',
    name: 'BNB',
    decimals: 18,
  },
  {
    chainId: 56,
    address: '0x55d398326f99059ff775485246999027b3197955',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 18,
  },
];

interface MockRouteFiOptions {
  previewDelayMs?: number;
  finalDelayMs?: number;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function scaleAmount(amount: string | undefined, numerator: bigint, denominator: bigint): string | undefined {
  if (!amount) return undefined;
  return ((BigInt(amount) * numerator) / denominator).toString();
}

export async function mockRouteFi(page: Page, options: MockRouteFiOptions = {}) {
  await page.route('**/v1/client-session', async (route) => {
    await route.fulfill({ json: { sessionToken: 'session_1' } });
  });

  await page.route('**/v1/tokens**', async (route) => {
    await route.fulfill({ json: { tokens } });
  });

  await page.route('**/v1/swap-preview', async (route) => {
    const body = route.request().postDataJSON() as { quoteSide: string; amountIn?: string; amountOut?: string };
    const exactInput = body.quoteSide === 'EXACT_INPUT';
    if (options.previewDelayMs) await delay(options.previewDelayMs);
    await route.fulfill({
      json: {
        previewQuoteId: 'pq_1',
        routeSnapshotKey: 'rs_1',
        quoteSide: body.quoteSide,
        expectedAmountOut: exactInput ? scaleAmount(body.amountIn, 99n, 100n) : undefined,
        amountOutMin: exactInput ? scaleAmount(body.amountIn, 985n, 1000n) : undefined,
        requestedAmountOut: exactInput ? undefined : body.amountOut,
        requiredAmountIn: exactInput ? undefined : '101000000000000000000',
        maxAmountIn: exactInput ? undefined : '102000000000000000000',
        source: 'routefi',
        cacheStatus: 'fresh',
        warnings: [
          'Preview quote is not signed and does not include calldata.',
          'Preview quote is bucketed; final quote will use exact amountIn.',
          'Fast route mode returned early; background exploration may update future quotes.',
          'Final signed quote re-quotes the selected route before signing.',
          'Route memory was used; final quote will re-quote exact route.',
          'Desired-output preview uses exact-input execution; final output may be greater than requested amountOut.',
          'antiAbuseRiskLevel=LOW',
          'antiAbuseTrustLevel=SESSION_VERIFIED',
          'antiAbuseDegraded=false',
          'antiAbuseReason=OK',
        ],
        route: {
          label: 'V2 + V3',
          protocols: ['PancakeSwap'],
          path: ['BNB', 'USDT'],
          riskLevel: 'low',
        },
      },
    });
  });

  await page.route('**/v1/signed-multihop-quote', async (route) => {
    if (options.finalDelayMs) await delay(options.finalDelayMs);
    const body = route.request().postDataJSON() as {
      user?: string;
      recipient?: string;
      amountIn?: string;
      amountOut?: string;
      amountOutMin?: string;
      deadline?: string;
      feeConfigVersion?: string;
      nonce?: string;
    };
    if (
      !body.user ||
      !body.recipient ||
      !body.amountIn ||
      body.amountOut ||
      !body.amountOutMin ||
      !body.deadline ||
      !body.feeConfigVersion ||
      !body.nonce
    ) {
      await route.fulfill({ status: 400, json: { message: 'Invalid final quote body' } });
      return;
    }
    await route.fulfill({
      json: {
        finalQuoteId: 'fq_1',
        needApprove: false,
        swapTx: {
          to: '0x2222222222222222222222222222222222222222',
          data: '0x1234',
          value: '1000000000000000000',
        },
      },
    });
  });
}
