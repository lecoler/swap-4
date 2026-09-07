import type { Page } from '@playwright/test';
import { PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';

export const MOCK_SOLANA_ADDRESS = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgZGH';
export const MOCK_SOLANA_SIGNATURE =
  '5Y5y8YWrSg86sQx9J2WkYL2b8oKBxpQJoFdnQbTFmT7xCFh1jYcL78JX9x84yYfK3X2pHPeNqUrVgMGqS1nLDXPr';
export const SOLANA_RPC_URL = 'https://node.muskcloud.club/sol';
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
export const WSOL_FEE_ACCOUNT = '3SSMePURbA8cHp88kSz73JwzmuDKJd7aZGHSVtrGzJPy';

function buildMockSwapTransaction(): string {
  const user = new PublicKey(MOCK_SOLANA_ADDRESS);
  const feeAccount = new PublicKey(WSOL_FEE_ACCOUNT);
  const instruction = SystemProgram.transfer({
    fromPubkey: user,
    toPubkey: feeAccount,
    lamports: 1,
  });
  const message = new TransactionMessage({
    payerKey: user,
    recentBlockhash: '11111111111111111111111111111111',
    instructions: [instruction],
  }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(message).serialize()).toString('base64');
}

export async function installMockSolanaWallet(page: Page) {
  await page.addInitScript(
    ({ address, signature }) => {
      const publicKey = {
        toBase58: () => address,
        toString: () => address,
      };
      const sentTransactions: string[] = [];
      Object.defineProperty(window, '__wMockSolanaTransactions', {
        value: sentTransactions,
        configurable: true,
      });
      const provider = {
        isPhantom: true,
        publicKey,
        connect: async () => ({ publicKey }),
        disconnect: async () => undefined,
        signAndSendTransaction: async () => {
          throw new Error('Transaction recentBlockhash required');
        },
        signTransaction: async (transaction: unknown) => {
          sentTransactions.push(signature);
          return transaction;
        },
      };
      Object.defineProperty(window, 'solana', {
        value: provider,
        configurable: true,
      });
      Object.defineProperty(window, 'phantom', {
        value: { solana: provider },
        configurable: true,
      });
    },
    { address: MOCK_SOLANA_ADDRESS, signature: MOCK_SOLANA_SIGNATURE },
  );
}

export async function installMockSolanaWallets(page: Page) {
  await installMockSolanaWallet(page);
  await page.addInitScript(({ address }) => {
    const publicKey = {
      toBase58: () => address,
      toString: () => address,
      toBytes: () => new Uint8Array(32),
    };
    Object.defineProperty(window, 'trustwallet', {
      value: { solana: { isTrust: true, publicKey, connect: async () => ({ publicKey }) } },
      configurable: true,
    });
    Object.defineProperty(window, 'coinbaseSolana', {
      value: { publicKey, connect: async () => ({ publicKey }) },
      configurable: true,
    });
    Object.defineProperty(window, 'bitkeep', {
      value: { solana: { isBitKeep: true, publicKey, connect: async () => ({ publicKey }) } },
      configurable: true,
    });
  }, { address: MOCK_SOLANA_ADDRESS });
}

function rpcResponse(id: number | string | undefined, result: unknown) {
  return {
    jsonrpc: '2.0',
    id: id ?? 1,
    result,
  };
}

function parsedTokenAccount(mint: string, amount: string, decimals: number) {
  return {
    pubkey: '3PYTdQ9e5Xj7qZyG8coWT4rueVbGcxeh7HP9cGV26xRX',
    account: {
      data: {
        program: 'spl-token',
        space: 165,
        parsed: {
          type: 'account',
          info: {
            mint,
            owner: MOCK_SOLANA_ADDRESS,
            tokenAmount: {
              amount,
              decimals,
              uiAmount: Number(amount) / 10 ** decimals,
              uiAmountString: String(Number(amount) / 10 ** decimals),
            },
          },
        },
      },
      executable: false,
      lamports: 2_039_280,
      owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      rentEpoch: 0,
    },
  };
}

async function handleSolanaRpc(request: { id?: number | string; method?: string; params?: unknown[] }) {
  if (request.method === 'getBalance') {
    return rpcResponse(request.id, { context: { slot: 1 }, value: 5_000_000_000 });
  }
  if (request.method === 'getTokenAccountsByOwner') {
    return rpcResponse(request.id, {
      context: { slot: 1 },
      value: [
        parsedTokenAccount(USDT_MINT, '250000000', 6),
        parsedTokenAccount(WSOL_MINT, '1000000000', 9),
      ],
    });
  }
  if (request.method === 'getSignatureStatuses') {
    return rpcResponse(request.id, {
      context: { slot: 1 },
      value: [
        {
          slot: 1,
          confirmations: 1,
          err: null,
          confirmationStatus: 'confirmed',
          status: { Ok: null },
        },
      ],
    });
  }
  if (request.method === 'getLatestBlockhash') {
    return rpcResponse(request.id, {
      context: { slot: 1 },
      value: {
        blockhash: '11111111111111111111111111111111',
        lastValidBlockHeight: 100,
      },
    });
  }
  if (request.method === 'getBlockHeight') {
    return rpcResponse(request.id, 100);
  }
  if (request.method === 'simulateTransaction') {
    return rpcResponse(request.id, {
      context: { slot: 1 },
      value: {
        err: null,
        logs: [],
        unitsConsumed: 100_000,
        accounts: null,
        returnData: null,
      },
    });
  }
  if (request.method === 'sendTransaction') {
    return rpcResponse(request.id, MOCK_SOLANA_SIGNATURE);
  }
  return rpcResponse(request.id, null);
}

export async function mockSolanaSwapApis(page: Page) {
  const swapTransaction = buildMockSwapTransaction();

  await page.route('https://lite-api.jup.ag/price/v3**', async (route) => {
    await route.fulfill({
      json: {
        [WSOL_MINT]: { usdPrice: 140 },
        [USDT_MINT]: { usdPrice: 1 },
      },
    });
  });

  await page.route(SOLANA_RPC_URL, async (route) => {
    const payload = route.request().postDataJSON() as { id?: number | string; method?: string; params?: unknown[] } | Array<{ id?: number | string; method?: string; params?: unknown[] }>;
    const requests = Array.isArray(payload) ? payload : [payload];
    const responses = [];
    for (const request of requests) responses.push(await handleSolanaRpc(request));
    await route.fulfill({ json: Array.isArray(payload) ? responses : responses[0] });
  });

  await page.route('https://node.muskcloud.club/solQuote**', async (route) => {
    const url = new URL(route.request().url());
    const amount = url.searchParams.get('amount') ?? '0';
    await route.fulfill({
      json: {
        inputMint: WSOL_MINT,
        outputMint: USDT_MINT,
        inAmount: amount,
        outAmount: '140000000',
        otherAmountThreshold: '139300000',
        swapMode: 'ExactIn',
        slippageBps: 50,
        platformFee: { amount: '1400000', feeBps: 100 },
        priceImpactPct: '0.08',
        swapUsdValue: '140',
        routePlan: [
          {
            percent: 100,
            swapInfo: {
              label: 'Jupiter',
              inputMint: WSOL_MINT,
              outputMint: USDT_MINT,
              inAmount: amount,
              outAmount: '140000000',
            },
          },
        ],
      },
    });
  });

  await page.route('https://node.muskcloud.club/solSwap**', async (route) => {
    await route.fulfill({
      json: {
        swapTransaction,
        lastValidBlockHeight: 200,
      },
    });
  });

  await page.route('https://api.rugcheck.xyz/v1/tokens/**/report', async (route) => {
    await route.fulfill({
      json: {
        risks: [],
        totalHolders: 123456,
      },
    });
  });

  await page.route('https://api.gopluslabs.io/api/v1/solana/token_security**', async (route) => {
    await route.fulfill({
      json: {
        code: 1,
        message: 'ok',
        result: {
          [USDT_MINT]: {
            holder_count: 123456,
            mintable: { status: '0' },
            freezable: { status: '0' },
            metadata_mutable: { status: '0' },
            balance_mutable_authority: { status: '0' },
            closable: { status: '0' },
          },
        },
      },
    });
  });

  await page.route('https://app.muskcloud.club/swap/tokenSolanaSecurity2**', async (route) => {
    await route.fulfill({
      json: {
        data: {
          [USDT_MINT]: {
            risks: [],
            holders: 123456,
            transfer_fee: {
              current: 0,
              next: 0,
              nextBlock: 0,
            },
          },
        },
      },
    });
  });

  await page.route('https://app.muskcloud.club/api/getSolanaToken**', async (route) => {
    const url = new URL(route.request().url());
    const address = url.searchParams.get('address') ?? USDT_MINT;
    await route.fulfill({
      json: {
        data: {
          address,
          symbol: 'MOCK',
          name: 'Mock Token',
          decimals: 6,
        },
      },
    });
  });

  await page.route('**/networks/solana/tokens/**/pools**', async (route) => {
    await route.fulfill({
      json: {
        data: [
          {
            id: 'solana_mock_pool',
            type: 'pool',
            attributes: {
              address: '9WzDXwBbmkg8uKx2mYVEedNncFqzC6q8ZmqH6FyWnWTZ',
              name: 'SOL / USDT',
              base_token_price_usd: '140',
              reserve_in_usd: '1000000',
            },
            relationships: {
              base_token: { data: { id: `solana_${WSOL_MINT}` } },
              quote_token: { data: { id: `solana_${USDT_MINT}` } },
            },
          },
        ],
      },
    });
  });

  await page.route('**/networks/solana/pools/**/ohlcv/**', async (route) => {
    await route.fulfill({
      json: {
        data: {
          attributes: {
            ohlcv_list: [
              [1782990000, 140, 143, 139, 142, 1000],
              [1782990060, 142, 144, 141, 143, 1200],
              [1782990120, 143, 145, 142, 144, 1100],
            ],
          },
        },
      },
    });
  });
}

export async function getMockSolanaTransactions(page: Page): Promise<string[]> {
  return page.evaluate(() => ((window as unknown as { __wMockSolanaTransactions?: string[] }).__wMockSolanaTransactions ?? []));
}
