import {
  createPublicClient,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  formatUnits,
  getAddress,
  http,
  keccak256,
  parseAbi,
  parseUnits,
  toHex,
} from 'viem';
import { bsc } from 'viem/chains';
import {
  QUOTE_ENGINE_ABI,
  SWAP_EXECUTOR_ABI,
} from '../../src/ecosystems/evm/domains/routefi/onchain/abi.ts';

const client = createPublicClient({
  chain: bsc,
  transport: http(process.env.BSC_RPC_URL ?? 'https://bsc-dataseed.binance.org'),
});
const testBlockNumber = process.env.BSC_TEST_BLOCK
  ? BigInt(process.env.BSC_TEST_BLOCK)
  : await client.getBlockNumber();
const readContract = (parameters) =>
  client.readContract({ ...parameters, blockNumber: testBlockNumber });
const getCode = (parameters) =>
  client.getCode({ ...parameters, blockNumber: testBlockNumber });
const getStorageAt = (parameters) =>
  client.getStorageAt({ ...parameters, blockNumber: testBlockNumber });

const ZERO = '0x0000000000000000000000000000000000000000';
const ACCOUNT = getAddress('0x0000000000000000000000000000000000000001');

// Project-configured BSC common tokens. Explorer:
// https://bscscan.com/address/0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c
const WBNB = getAddress('0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c');
// https://bscscan.com/address/0x2170Ed0880ac9A755fd29B2688956BD959F933F8
const ETH = getAddress('0x2170Ed0880ac9A755fd29B2688956BD959F933F8');
// https://bscscan.com/address/0x55d398326f99059fF775485246999027B3197955
const USDT = getAddress('0x55d398326f99059fF775485246999027B3197955');
// https://bscscan.com/address/0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d
const USDC = getAddress('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d');
// https://bscscan.com/address/0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d
const USD1 = getAddress('0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d');
// https://bscscan.com/address/0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A
const FIST = getAddress('0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A');

// User-provided child/mother pair, normalized to EIP-55 and runtime-checked below.
// https://bscscan.com/address/0x671ECbCb89EE3F85E2199294E723D309d98C4444
const MOTHER = getAddress('0x671ECbCb89EE3F85E2199294E723D309d98C4444');
// https://bscscan.com/address/0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72
const CHILD = getAddress('0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72');

// PancakeSwap V2 contracts and a frozen legacy RouteFi regression fixture.
// https://bscscan.com/address/0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73
const FACTORY = getAddress('0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73');
// https://bscscan.com/address/0x10eD43C718714eb63D5Aa57B78b54704e256024E
const ROUTER = getAddress('0x10eD43C718714eb63D5Aa57B78b54704e256024E');
// This fixture reproduces the former RouteFi NON_BASE_INTERMEDIATE boundary that
// justified the independent evm-v2-child Router path. It is not an active app or
// Handler configuration and must remain pinned to that historical deployment.
// https://bscscan.com/address/0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95
const LEGACY_QUOTE_ENGINE = getAddress('0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95');
// https://bscscan.com/address/0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6
const LEGACY_SWAP_EXECUTOR = getAddress('0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6');
// https://bscscan.com/address/0x206C705dbA91981a577cAC8C1F804ecA3B513F87
const LEGACY_ADAPTER = getAddress('0x206C705dbA91981a577cAC8C1F804ecA3B513F87');
const VENUE_KEY =
  '0xbed4079be2b2085074c8e018c29e583ba528d02bf887af9ab44f3ec550095725';

const tokens = [
  { symbol: 'BNB', address: ZERO, wrapped: WBNB, decimals: 18, sample: '0.001', native: true },
  { symbol: 'WBNB', address: WBNB, wrapped: WBNB, decimals: 18, sample: '0.001' },
  { symbol: 'ETH', address: ETH, wrapped: ETH, decimals: 18, sample: '0.001' },
  { symbol: 'USDT', address: USDT, wrapped: USDT, decimals: 18, sample: '1' },
  { symbol: 'USDC', address: USDC, wrapped: USDC, decimals: 18, sample: '1' },
  { symbol: 'USD1', address: USD1, wrapped: USD1, decimals: 18, sample: '1' },
  { symbol: 'FIST', address: FIST, wrapped: FIST, decimals: 6, sample: '100' },
];
const bridgeTokens = [WBNB, ETH, USDT, USDC, USD1, FIST];

const factoryAbi = parseAbi([
  'function getPair(address,address) view returns (address)',
]);
const pairAbi = parseAbi([
  'function factory() view returns (address)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
]);
const routerAbi = parseAbi([
  'function getAmountsOut(uint256,address[]) view returns (uint256[])',
]);
const erc20Abi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
]);

const addressEq = (left, right) => left.toLowerCase() === right.toLowerCase();
const storageKey = (owner, slot) =>
  keccak256(
    encodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }],
      [owner, BigInt(slot)],
    ),
  );
const allowanceKey = (owner, spender, slot) =>
  keccak256(
    encodeAbiParameters(
      [{ type: 'address' }, { type: 'bytes32' }],
      [spender, storageKey(owner, slot)],
    ),
  );

async function assertRuntimeCode(address, label) {
  const code = await getCode({ address });
  if (!code || code === '0x') throw new Error(`${label}:NO_RUNTIME_CODE`);
}

async function assertTokenMetadata(address, expectedSymbol, expectedDecimals, label) {
  await assertRuntimeCode(address, label);
  const [symbol, decimals] = await Promise.all([
    readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
    readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  if (symbol !== expectedSymbol || decimals !== expectedDecimals) {
    throw new Error(`${label}:METADATA_MISMATCH:${symbol}/${decimals}`);
  }
}

async function getPair(tokenA, tokenB) {
  return readContract({
    address: FACTORY,
    abi: factoryAbi,
    functionName: 'getPair',
    args: [tokenA, tokenB],
  });
}

async function findStorageLayout(token) {
  const referencePair = addressEq(token, WBNB)
    ? await getPair(WBNB, USDT)
    : await getPair(token, WBNB);
  if (addressEq(referencePair, ZERO)) throw new Error('NO_REFERENCE_PAIR');
  const referenceBalance = await readContract({
    address: token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [referencePair],
  });
  if (referenceBalance === 0n) throw new Error('ZERO_REFERENCE_BALANCE');

  let balanceSlot;
  for (let start = 0; start <= 500 && balanceSlot === undefined; start += 50) {
    const slots = Array.from({ length: 50 }, (_, index) => start + index);
    const values = await Promise.all(
      slots.map((slot) =>
        getStorageAt({ address: token, slot: storageKey(referencePair, slot) }),
      ),
    );
    const matchIndex = values.findIndex(
      (value) => BigInt(value ?? '0x0') === referenceBalance,
    );
    if (matchIndex >= 0) balanceSlot = slots[matchIndex];
  }
  if (balanceSlot === undefined) throw new Error('BALANCE_SLOT_NOT_FOUND');

  const candidateSlots = [
    balanceSlot + 1,
    balanceSlot - 1,
    ...Array.from({ length: 101 }, (_, index) => index),
  ].filter((slot, index, all) => slot >= 0 && all.indexOf(slot) === index);
  const maxWord = toHex(2n ** 256n - 1n, { size: 32 });
  let allowanceSlot;
  for (const slot of candidateSlots) {
    const stateOverride = [
      {
        address: token,
        stateDiff: [
          {
            slot: allowanceKey(ACCOUNT, LEGACY_SWAP_EXECUTOR, slot),
            value: maxWord,
          },
        ],
      },
    ];
    const allowance = await readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [ACCOUNT, LEGACY_SWAP_EXECUTOR],
      stateOverride,
    });
    if (allowance === 2n ** 256n - 1n) {
      allowanceSlot = slot;
      break;
    }
  }
  if (allowanceSlot === undefined) throw new Error('ALLOWANCE_SLOT_NOT_FOUND');
  return { balanceSlot, allowanceSlot };
}

async function quoteCandidates(token, netAmountIn) {
  const candidates = [
    [token.wrapped, CHILD],
    [token.wrapped, MOTHER, CHILD],
    ...bridgeTokens.map((bridge) => [token.wrapped, bridge, MOTHER, CHILD]),
  ].filter(
    (path) =>
      new Set(path.map((address) => address.toLowerCase())).size === path.length,
  );
  const unique = [
    ...new Map(
      candidates.map((path) => [path.map((item) => item.toLowerCase()).join(':'), path]),
    ).values(),
  ];
  const results = [];
  for (const path of unique) {
    try {
      const amounts = await readContract({
        address: ROUTER,
        abi: routerAbi,
        functionName: 'getAmountsOut',
        args: [netAmountIn, path],
      });
      if (amounts.length === path.length && amounts.every((amount) => amount > 0n)) {
        results.push({ path, amounts });
      }
    } catch {
      // A reverted candidate has no usable Pancake V2 liquidity.
    }
  }
  results.sort((left, right) => {
    const leftOut = left.amounts.at(-1);
    const rightOut = right.amounts.at(-1);
    if (leftOut === rightOut) return left.path.length - right.path.length;
    return leftOut > rightOut ? -1 : 1;
  });
  return { candidates: unique.length, successes: results.length, best: results[0] };
}

async function buildRoute(best) {
  const pools = [];
  for (let index = 0; index < best.path.length - 1; index += 1) {
    const tokenIn = best.path[index];
    const tokenOut = best.path[index + 1];
    const pool = await getPair(tokenIn, tokenOut);
    if (addressEq(pool, ZERO)) throw new Error('ZERO_PAIR');
    const [pairFactory, token0, token1] = await Promise.all([
      readContract({ address: pool, abi: pairAbi, functionName: 'factory' }),
      readContract({ address: pool, abi: pairAbi, functionName: 'token0' }),
      readContract({ address: pool, abi: pairAbi, functionName: 'token1' }),
    ]);
    if (!addressEq(pairFactory, FACTORY)) throw new Error('PAIR_FACTORY_MISMATCH');
    if (
      !(
        (addressEq(token0, tokenIn) && addressEq(token1, tokenOut)) ||
        (addressEq(token0, tokenOut) && addressEq(token1, tokenIn))
      )
    ) {
      throw new Error('PAIR_TOKEN_MISMATCH');
    }
    pools.push(pool);
  }
  const emptyRoute = {
    legs: pools.map((pool, index) => ({
      protocolType: 0,
      venueKey: VENUE_KEY,
      adapter: LEGACY_ADAPTER,
      tokenIn: best.path[index],
      tokenOut: best.path[index + 1],
      pool,
      fee: 25,
      adapterData: encodeAbiParameters(
        [{ type: 'address[]' }],
        [[best.path[index], best.path[index + 1]]],
      ),
      poolHops: 1,
    })),
    poolHopCount: pools.length,
    routeHash: toHex(0n, { size: 32 }),
  };
  const routeHash = await readContract({
    address: LEGACY_QUOTE_ENGINE,
    abi: QUOTE_ENGINE_ABI,
    functionName: 'hashRoute',
    args: [emptyRoute],
  });
  return { route: { ...emptyRoute, routeHash }, pools };
}

async function validateToken(token) {
  const amountIn = parseUnits(token.sample, token.decimals);
  // Diagnostic reproduction of the currently observed FROM_INPUT fee.
  // This is deliberately not a production fee constant.
  const netAmountIn = (amountIn * 9920n) / 10000n;
  if (!token.native) {
    await assertTokenMetadata(
      token.address,
      token.symbol,
      token.decimals,
      token.symbol,
    );
  }

  const search = await quoteCandidates(token, netAmountIn);
  if (!search.best) {
    return {
      symbol: token.symbol,
      sample: token.sample,
      searchCandidates: search.candidates,
      quotedCandidates: search.successes,
      status: 'NO_LIQUIDITY',
    };
  }
  const { route, pools } = await buildRoute(search.best);
  const stateOverride = [
    { address: ACCOUNT, balance: parseUnits('10', 18) },
  ];
  if (!token.native) {
    const layout = await findStorageLayout(token.address);
    const maxWord = toHex(2n ** 256n - 1n, { size: 32 });
    stateOverride.push({
      address: token.address,
      stateDiff: [
        {
          slot: storageKey(ACCOUNT, layout.balanceSlot),
          value: toHex(amountIn * 1000n, { size: 32 }),
        },
        {
          slot: allowanceKey(ACCOUNT, LEGACY_SWAP_EXECUTOR, layout.allowanceSlot),
          value: maxWord,
        },
      ],
    });
    const [overrideBalance, overrideAllowance] = await Promise.all([
      readContract({
        address: token.address,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [ACCOUNT],
        stateOverride,
      }),
      readContract({
        address: token.address,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [ACCOUNT, LEGACY_SWAP_EXECUTOR],
        stateOverride,
      }),
    ]);
    if (overrideBalance < amountIn || overrideAllowance < amountIn) {
      throw new Error('STATE_OVERRIDE_FAILED');
    }
  }

  const params = {
    tokenIn: token.native ? ZERO : token.address,
    tokenOut: CHILD,
    amountIn,
    amountOut: 0n,
    feeMode: 0,
  };
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
  const encodeSwap = (minOut) =>
    encodeFunctionData({
      abi: SWAP_EXECUTOR_ABI,
      functionName: 'swapExactInputWithRoute',
      args: [params, route, minOut, ACCOUNT, deadline],
    });
  const callArgs = {
    account: ACCOUNT,
    to: LEGACY_SWAP_EXECUTOR,
    data: encodeSwap(1n),
    stateOverride,
    ...(token.native ? { value: amountIn } : {}),
  };
  try {
    const callResult = await client.call({
      ...callArgs,
      blockNumber: testBlockNumber,
    });
    const actualOut = decodeFunctionResult({
      abi: SWAP_EXECUTOR_ABI,
      functionName: 'swapExactInputWithRoute',
      data: callResult.data,
    });
    const minOut = (actualOut * 9900n) / 10000n;
    const gas = await client.estimateGas({
      ...callArgs,
      data: encodeSwap(minOut),
      blockNumber: testBlockNumber,
    });
    return {
      symbol: token.symbol,
      sample: token.sample,
      searchCandidates: search.candidates,
      quotedCandidates: search.successes,
      path: search.best.path,
      pools,
      poolHops: route.poolHopCount,
      routeHash: route.routeHash,
      routerOut: formatUnits(search.best.amounts.at(-1), 18),
      actualOut: formatUnits(actualOut, 18),
      actualVsRouterBps: Number(
        (actualOut * 10000n) / search.best.amounts.at(-1),
      ),
      minOut: formatUnits(minOut, 18),
      gas: gas.toString(),
      status: 'PASS',
    };
  } catch (error) {
    return {
      symbol: token.symbol,
      sample: token.sample,
      searchCandidates: search.candidates,
      quotedCandidates: search.successes,
      path: search.best.path,
      pools,
      poolHops: route.poolHopCount,
      routeHash: route.routeHash,
      routerOut: formatUnits(search.best.amounts.at(-1), 18),
      status: 'FAIL',
      error: error.shortMessage ?? error.message,
    };
  }
}

await Promise.all([
  assertTokenMetadata(MOTHER, '哭哭马', 18, 'MOTHER'),
  assertTokenMetadata(CHILD, '酷马', 18, 'CHILD'),
  assertRuntimeCode(FACTORY, 'PANCAKE_V2_FACTORY'),
  assertRuntimeCode(ROUTER, 'PANCAKE_V2_ROUTER'),
  assertRuntimeCode(LEGACY_QUOTE_ENGINE, 'LEGACY_ROUTEFI_QUOTE_ENGINE'),
  assertRuntimeCode(LEGACY_SWAP_EXECUTOR, 'LEGACY_ROUTEFI_SWAP_EXECUTOR'),
  assertRuntimeCode(LEGACY_ADAPTER, 'LEGACY_ROUTEFI_V2_ADAPTER'),
]);

const results = [];
for (const token of tokens) {
  try {
    results.push(await validateToken(token));
  } catch (error) {
    results.push({
      symbol: token.symbol,
      sample: token.sample,
      status: 'TEST_ERROR',
      error: error.shortMessage ?? error.message,
    });
  }
}

const regressionOk = results.every((result) => {
  if (result.symbol === 'BNB' || result.symbol === 'WBNB') {
    return result.status === 'PASS';
  }
  if (result.symbol === 'FIST') {
    return result.status === 'FAIL' && result.error.includes('TOKEN_TO_TOKEN_NOT_ALLOWED');
  }
  return result.status === 'FAIL' && result.error.includes('NON_BASE_INTERMEDIATE');
});

console.log(
  JSON.stringify(
    {
      chainId: bsc.id,
      blockNumber: testBlockNumber.toString(),
      diagnosticPlatformFeeBps: 80,
      slippageBps: 100,
      regressionOk,
      results,
    },
    null,
    2,
  ),
);

if (!regressionOk) process.exitCode = 1;
