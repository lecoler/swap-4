import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  parseAbi,
  parseUnits,
} from 'viem';
import { bsc } from 'viem/chains';

import { compileAndValidateV2RoutingHandler } from './compile-v2-routing-handler.mjs';

const ROOT = process.cwd();
const RPC_CONFIG = JSON.parse(
  fs.readFileSync(
    path.join(ROOT, 'src/ecosystems/evm/config/rpc-nodes.json'),
    'utf8',
  ),
);
const STATIC_DATA_BASE_URL =
  process.env.STATIC_DATA_BASE_URL ?? 'https://app.muskswap.club';
const TEST_HANDLER = getAddress(
  '0x5600000000000000000000000000000000000001',
);
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

// User-provided BSC token addresses. Preserve these originals verbatim.
const USER_PROVIDED_TOKEN_ADDRESSES = [
  '0x64e4fea6e4f3637025c7bcd878e2b238b01f7d4e',
  '0xf2b50d02bb8ea760d5d5f4b3300f7b6f79988888',
  '0xabe8f9d58a1a84a11b7e8b2c61f08458586b3a72',
];

// Project BSC common-token configuration. Explorer references:
// https://bscscan.com/address/0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c
// https://bscscan.com/address/0x2170Ed0880ac9A755fd29B2688956BD959F933F8
// https://bscscan.com/address/0x55d398326f99059fF775485246999027B3197955
// https://bscscan.com/address/0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d
// https://bscscan.com/address/0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d
// https://bscscan.com/address/0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A
const COMMON_BASE_TOKENS = [
  {
    token: getAddress('0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c'),
    decimals: 18,
  },
  {
    token: getAddress('0x2170Ed0880ac9A755fd29B2688956BD959F933F8'),
    decimals: 18,
  },
  {
    token: getAddress('0x55d398326f99059fF775485246999027B3197955'),
    decimals: 18,
  },
  {
    token: getAddress('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d'),
    decimals: 18,
  },
  {
    token: getAddress('0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d'),
    decimals: 18,
  },
  {
    token: getAddress('0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A'),
    decimals: 6,
  },
];
const WBNB = COMMON_BASE_TOKENS[0].token;
const BNB_USD_FEED = getAddress(
  '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE',
);
const erc20Abi = parseAbi([
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);
const routerAbi = parseAbi([
  'function WETH() view returns (address)',
  'function factory() view returns (address)',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sameAddress(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

function dedupePriceTokens(tokens, excluded) {
  const excludedKeys = new Set(excluded.map((value) => value.toLowerCase()));
  const unique = new Map();
  for (const token of tokens) {
    const key = token.token.toLowerCase();
    if (
      token.token === ZERO_ADDRESS
      || excludedKeys.has(key)
      || unique.has(key)
    ) {
      continue;
    }
    unique.set(key, token);
  }
  return [...unique.values()];
}

async function fetchJsonWithBytes(url) {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  return { bytes, value: JSON.parse(text) };
}

async function loadTokenList() {
  const baseUrl = STATIC_DATA_BASE_URL.replace(/\/+$/, '');
  const { value: manifest } = await fetchJsonWithBytes(
    `${baseUrl}/manifest.json`,
  );
  const entry = manifest.resources?.tokenLists?.[String(bsc.id)];
  assert(entry?.url && entry?.hash, 'BSC token-list manifest entry is missing');
  const { bytes, value: tokenList } = await fetchJsonWithBytes(
    new URL(entry.url, `${baseUrl}/`).href,
  );
  const rawHash = createHash('sha256').update(bytes).digest('hex');
  const withoutBomHash = createHash('sha256')
    .update(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    .digest('hex');
  assert(
    entry.hash === rawHash || entry.hash === withoutBomHash,
    `BSC token-list hash mismatch: expected ${entry.hash}`,
  );
  assert(tokenList.chainId === bsc.id, 'BSC token-list chainId mismatch');
  return { manifest, entry, tokenList };
}

function selectUserTokens(tokenList) {
  const tokens = [];
  for (const original of USER_PROVIDED_TOKEN_ADDRESSES) {
    assert(
      isAddress(original, { strict: false }),
      `invalid user-provided token address: ${original}`,
    );
    const checksumAddress = getAddress(original);
    const token = tokenList.tokens.find((item) =>
      sameAddress(item.address, original),
    );
    assert(token, `user-provided token is absent from Token List: ${original}`);
    assert(
      token.address === getAddress(token.address),
      `Token List address is not EIP-55 checksummed: ${token.address}`,
    );
    assert(
      token.address === checksumAddress,
      `Token List checksum does not match the user-provided address: ${original}`,
    );
    assert(token.v2Routing, `Token List v2Routing is missing: ${token.address}`);
    assert(
      token.v2Routing.routerAddress
        === getAddress(token.v2Routing.routerAddress),
      `routerAddress is not EIP-55 checksummed: ${token.address}`,
    );
    assert(
      Array.isArray(token.v2Routing.additionalBaseAddresses)
        && token.v2Routing.additionalBaseAddresses.length > 0,
      `additionalBaseAddresses is missing: ${token.address}`,
    );
    for (const base of token.v2Routing.additionalBaseAddresses) {
      assert(
        base === getAddress(base),
        `additional Base is not EIP-55 checksummed: ${base}`,
      );
    }
    tokens.push({ original, checksumAddress, token });
  }
  return tokens;
}

function rpcUrls() {
  const configured =
    RPC_CONFIG.chains?.[String(bsc.id)]?.httpNodes
    ?? RPC_CONFIG[String(bsc.id)]?.httpNodes
    ?? [];
  const environmentUrl = process.env.BSC_RPC_URL;
  return [
    ...(environmentUrl ? [environmentUrl] : []),
    ...configured
      .filter((node) => !node.disabled)
      .map((node) => node.url),
  ].filter((url, index, all) => all.indexOf(url) === index);
}

function createClient(url) {
  return createPublicClient({
    chain: bsc,
    transport: http(url, {
      batch: false,
      retryCount: 0,
      timeout: 20_000,
    }),
  });
}

async function assertRuntime(client, address, label, blockNumber) {
  const code = await client.getCode({ address, blockNumber });
  assert(code && code !== '0x', `${label} has no BSC runtime: ${address}`);
  return (code.length - 2) / 2;
}

async function validateLiveTokenMetadata(client, item, blockNumber) {
  const [runtimeBytes, decimals, symbol] = await Promise.all([
    assertRuntime(
      client,
      item.checksumAddress,
      `token ${item.token.symbol}`,
      blockNumber,
    ),
    client.readContract({
      address: item.checksumAddress,
      abi: erc20Abi,
      functionName: 'decimals',
      blockNumber,
    }),
    client.readContract({
      address: item.checksumAddress,
      abi: erc20Abi,
      functionName: 'symbol',
      blockNumber,
    }),
  ]);
  assert(
    decimals === item.token.decimals,
    `${item.checksumAddress} decimals mismatch: list=${item.token.decimals}, chain=${decimals}`,
  );
  return { runtimeBytes, decimals, symbol };
}

async function callCandidate(
  client,
  artifact,
  functionName,
  args,
  blockNumber,
) {
  const data = encodeFunctionData({
    abi: artifact.abi,
    functionName,
    args,
  });
  const response = await client.call({
    to: TEST_HANDLER,
    data,
    blockNumber,
    stateOverride: [
      {
        address: TEST_HANDLER,
        code: artifact.deployedBytecode,
      },
    ],
  });
  return decodeFunctionResult({
    abi: artifact.abi,
    functionName,
    data: response.data,
  });
}

async function validateWithEndpoint(url, artifact, selectedTokens, manifest) {
  const client = createClient(url);
  assert(await client.getChainId() === bsc.id, `wrong chain for ${url}`);
  const blockNumber = await client.getBlockNumber();
  await Promise.all([
    assertRuntime(client, WBNB, 'WBNB', blockNumber),
    assertRuntime(client, BNB_USD_FEED, 'BNB/USD feed', blockNumber),
  ]);

  const routerAddresses = [
    ...new Set(
      selectedTokens.map(
        (item) => item.token.v2Routing.routerAddress,
      ),
    ),
  ];
  const routerEvidence = {};
  for (const router of routerAddresses) {
    const runtimeBytes = await assertRuntime(
      client,
      router,
      'Token List router',
      blockNumber,
    );
    const [wrappedNative, factory] = await Promise.all([
      client.readContract({
        address: router,
        abi: routerAbi,
        functionName: 'WETH',
        blockNumber,
      }),
      client.readContract({
        address: router,
        abi: routerAbi,
        functionName: 'factory',
        blockNumber,
      }),
    ]);
    assert(
      sameAddress(wrappedNative, WBNB),
      `router.WETH mismatch: ${router}`,
    );
    const factoryRuntimeBytes = await assertRuntime(
      client,
      factory,
      'Token List router factory',
      blockNumber,
    );
    routerEvidence[router] = {
      runtimeBytes,
      wrappedNative,
      factory,
      factoryRuntimeBytes,
    };
  }

  const results = [];
  for (const item of selectedTokens) {
    const metadata = await validateLiveTokenMetadata(
      client,
      item,
      blockNumber,
    );
    const additionalBases = [];
    for (const address of item.token.v2Routing.additionalBaseAddresses) {
      const token = manifest.tokens.find((candidate) =>
        sameAddress(candidate.address, address),
      );
      assert(token, `additional Base is absent from Token List: ${address}`);
      assert(
        token.address === getAddress(token.address),
        `additional Base is not checksummed in Token List: ${address}`,
      );
      const [baseRuntimeBytes, baseDecimals] = await Promise.all([
        assertRuntime(client, token.address, 'additional Base', blockNumber),
        client.readContract({
          address: token.address,
          abi: erc20Abi,
          functionName: 'decimals',
          blockNumber,
        }),
      ]);
      assert(
        baseDecimals === token.decimals,
        `additional Base decimals mismatch: ${token.address}`,
      );
      assert(baseRuntimeBytes > 0, `additional Base runtime is empty: ${token.address}`);
      additionalBases.push({
        token: token.address,
        decimals: token.decimals,
      });
    }
    const bases = dedupePriceTokens(
      [...COMMON_BASE_TOKENS, ...additionalBases],
      [WBNB, item.checksumAddress],
    );
    const baseAddresses = bases.map((base) => base.token);
    const amountSpecified = parseUnits('0.001', 18);
    const searchRequest = {
      quoteKind: 0,
      router: item.token.v2Routing.routerAddress,
      wrappedNative: WBNB,
      tokenIn: WBNB,
      tokenOut: item.checksumAddress,
      amountSpecified,
      executionSlippageBps: 200,
      nativeIn: true,
      nativeOut: false,
      baseTokens: baseAddresses,
    };
    const route = await callCandidate(
      client,
      artifact,
      'quoteBestV2Route',
      [searchRequest],
      blockNumber,
    );
    assert(Number(route.status) === 1, `route status is ${route.status}`);
    assert(route.swap.path.length >= 2 && route.swap.path.length <= 4, 'invalid route path');
    assert(
      sameAddress(route.swap.router, item.token.v2Routing.routerAddress),
      'returned router mismatch',
    );
    assert(route.swap.method === 1, 'Native exact-input method mismatch');
    assert(route.swap.value === amountSpecified, 'Native exact-input value mismatch');
    assert(route.swap.amountOutMin > 0n, 'amountOutMin is zero');

    const refreshed = await callCandidate(
      client,
      artifact,
      'quoteV2Path',
      [
        {
          quoteKind: 0,
          router: item.token.v2Routing.routerAddress,
          amountSpecified,
          executionSlippageBps: 200,
          path: route.swap.path,
        },
      ],
      blockNumber,
    );
    assert(Number(refreshed.status) === 1, `path refresh status is ${refreshed.status}`);
    assert(
      refreshed.quotedAmountOut === route.swap.quotedAmountOut,
      'fixed-block path refresh changed quoted output',
    );

    const exactOutputAmount = parseUnits('1', item.token.decimals);
    const exactOutputRoute = await callCandidate(
      client,
      artifact,
      'quoteBestV2Route',
      [
        {
          ...searchRequest,
          quoteKind: 1,
          amountSpecified: exactOutputAmount,
        },
      ],
      blockNumber,
    );
    assert(
      Number(exactOutputRoute.status) === 1,
      `Exact Output route status is ${exactOutputRoute.status}`,
    );
    assert(
      Number(exactOutputRoute.swap.method) === 4,
      'Exact Output Native-in method mismatch',
    );
    assert(
      exactOutputRoute.swap.value === exactOutputRoute.swap.amountInMax
        && exactOutputRoute.swap.amountInMax > 0n,
      'Exact Output Native-in value mismatch',
    );
    const exactOutputRefreshed = await callCandidate(
      client,
      artifact,
      'quoteV2Path',
      [
        {
          quoteKind: 1,
          router: item.token.v2Routing.routerAddress,
          amountSpecified: exactOutputAmount,
          executionSlippageBps: 200,
          path: exactOutputRoute.swap.path,
        },
      ],
      blockNumber,
    );
    assert(
      Number(exactOutputRefreshed.status) === 1
        && exactOutputRefreshed.amountInMax
          === exactOutputRoute.swap.amountInMax,
      'Exact Output fixed-path refresh mismatch',
    );

    const priceBatch = await callCandidate(
      client,
      artifact,
      'getV2TokenUsdPrices',
      [
        [
          {
            router: item.token.v2Routing.routerAddress,
            targetToken: {
              token: item.checksumAddress,
              decimals: item.token.decimals,
            },
            baseTokens: bases,
          },
        ],
      ],
      blockNumber,
    );
    const price = priceBatch[0];
    assert(Number(price.status) === 1, `USD price status is ${price.status}`);
    assert(price.priceUsdX18 > 0n, 'USD price is zero');
    assert(price.path.length >= 2 && price.path.length <= 4, 'invalid USD path');

    results.push({
      originalAddress: item.original,
      checksummedAddress: item.checksumAddress,
      symbol: metadata.symbol,
      decimals: metadata.decimals,
      runtimeBytes: metadata.runtimeBytes,
      router: item.token.v2Routing.routerAddress,
      additionalBaseAddresses:
        item.token.v2Routing.additionalBaseAddresses,
      route: {
        path: route.swap.path,
        quotedAmountIn: route.swap.quotedAmountIn.toString(),
        quotedAmountOut: route.swap.quotedAmountOut.toString(),
        amountOutMin: route.swap.amountOutMin.toString(),
        candidateCount: route.candidateCount.toString(),
        failedCandidateCount: route.failedCandidateCount.toString(),
      },
      exactOutputRoute: {
        path: exactOutputRoute.swap.path,
        quotedAmountIn: exactOutputRoute.swap.quotedAmountIn.toString(),
        quotedAmountOut: exactOutputRoute.swap.quotedAmountOut.toString(),
        amountInMax: exactOutputRoute.swap.amountInMax.toString(),
      },
      price: {
        priceUsdX18: price.priceUsdX18.toString(),
        path: price.path,
      },
    });
  }

  return {
    rpcUrl: url,
    blockNumber: blockNumber.toString(),
    routerEvidence,
    results,
  };
}

const artifact = compileAndValidateV2RoutingHandler();
const { manifest, entry, tokenList } = await loadTokenList();
const selectedTokens = selectUserTokens(tokenList);

let evidence;
let lastError;
for (const url of rpcUrls()) {
  try {
    evidence = await validateWithEndpoint(
      url,
      artifact,
      selectedTokens,
      tokenList,
    );
    break;
  } catch (error) {
    lastError = error;
  }
}
if (!evidence) {
  throw new Error(
    `no BSC RPC passed candidate state-override validation: ${lastError?.message}`,
  );
}

console.log(
  JSON.stringify(
    {
      chainId: bsc.id,
      tokenList: {
        manifestRevision: manifest.revision,
        version: entry.version,
        hash: entry.hash,
        url: entry.url,
      },
      candidate: {
        testAddress: TEST_HANDLER,
        runtimeBytes: artifact.runtimeBytes,
        methodIdentifiers: artifact.methodIdentifiers,
      },
      ...evidence,
    },
    null,
    2,
  ),
);
