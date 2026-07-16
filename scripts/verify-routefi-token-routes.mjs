import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  formatUnits,
  getAddress,
  http,
  isAddress,
  keccak256,
  parseEther,
  parseUnits,
  toBytes,
} from 'viem';
import { bsc } from 'viem/chains';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
// User-provided BSC deployment; verified against bytecode and read-only RouteFi calls.
const QUOTE_ENGINE = '0x06185E1089f84a3cB274D7813aCaf80f3907E601';
const SLIPPAGE_BPS = 100;
const BUY_AMOUNT_BNB = '0.001';
const SELL_AMOUNT_TOKEN = '0.001';

const TOKENS = [
  { label: '薄饼V4', address: '0x30117e4bc17d7b044194b76a38365c53b72f7d49' },
  { label: 'UNIV2', address: '0xbe95e30fdcf5229241cf6e1edf1420fd066170cb' },
  { label: 'UNIV3', address: '0x39b58c3930d4352b2e4d8697ea6188c864455555' },
  { label: 'UNIV4', address: '0x50cf67a0f0a53a792de1db62cff337e43e3ee5f5' },
  { label: 'FST', address: '0xba7cf4abce45bdb2893a23c6d1906f87026303c5' },
];

const quoteParamsComponents = [
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'feeMode', type: 'uint8' },
];

const legComponents = [
  { name: 'protocolType', type: 'uint8' },
  { name: 'venueKey', type: 'bytes32' },
  { name: 'adapter', type: 'address' },
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'pool', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'adapterData', type: 'bytes' },
  { name: 'poolHops', type: 'uint8' },
];

const routeComponents = [
  { name: 'legs', type: 'tuple[]', components: legComponents },
  { name: 'poolHopCount', type: 'uint8' },
  { name: 'routeHash', type: 'bytes32' },
];

const quoteResultComponents = [
  { name: 'ok', type: 'bool' },
  { name: 'route', type: 'tuple', components: routeComponents },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'amountOutMin', type: 'uint256' },
  { name: 'requiredAmountIn', type: 'uint256' },
  { name: 'maxAmountIn', type: 'uint256' },
  { name: 'feeAmount', type: 'uint256' },
  { name: 'feeToken', type: 'address' },
  { name: 'candidateCount', type: 'uint256' },
  { name: 'failedCandidateCount', type: 'uint256' },
  { name: 'reason', type: 'bytes32' },
];

const quoteEngineAbi = [
  {
    type: 'function',
    name: 'quoteBestExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: quoteParamsComponents },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: quoteResultComponents }],
  },
];

const erc20Abi = [
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
];

const protocolLabels = new Map([
  [0, 'V2_LIKE'],
  [1, 'V3_LIKE'],
  [2, 'PANCAKE_INFINITY_CL'],
  [3, 'CUSTOM_ROUTER'],
  [4, 'UNISWAP_V4'],
  [5, 'NATIVE_BRIDGE'],
]);

const venueLabels = new Map([
  [routeFiVenueKey('PANCAKE_V2'), 'Pancake V2'],
  [routeFiVenueKey('PANCAKE_V3'), 'Pancake V3'],
  [routeFiVenueKey('PANCAKE_INFINITY'), 'Pancake Infinity CL'],
  [routeFiVenueKey('UNISWAP_V4'), 'Uniswap V4'],
  [routeFiVenueKey('FST_SWAP'), 'FSTSwap'],
  [routeFiVenueKey('CUSTOM_ROUTER'), 'Custom Router'],
  [routeFiVenueKey('NATIVE_BRIDGE'), 'Native Bridge'],
]);

const client = createPublicClient({
  chain: bsc,
  transport: http(process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org'),
});

function routeFiVenueKey(name) {
  return keccak256(toBytes(name)).toLowerCase();
}

function normalizeToken(item) {
  if (!isAddress(item.address)) throw new Error(`Invalid address: ${item.address}`);
  return { ...item, checksum: getAddress(item.address) };
}

function decodeBytes32Text(reason) {
  if (!reason || reason === '0x' || /^0x0+$/i.test(reason)) return undefined;
  const bytes = reason.slice(2).match(/.{1,2}/g) ?? [];
  const chars = [];
  for (const byte of bytes) {
    if (byte === '00') break;
    const code = Number.parseInt(byte, 16);
    if (code < 32 || code > 126) return undefined;
    chars.push(String.fromCharCode(code));
  }
  const text = chars.join('').trim();
  return text || undefined;
}

async function readMetadata(address) {
  const [code, symbol, decimals] = await Promise.all([
    client.getCode({ address }),
    client
      .readContract({ address, abi: erc20Abi, functionName: 'symbol' })
      .catch((error) => `ERROR:${error.shortMessage || error.message}`),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }).catch(() => undefined),
  ]);
  return { hasCode: Boolean(code && code !== '0x'), symbol, decimals };
}

async function quoteExactInput(input) {
  const params = {
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    amountIn: input.amountIn,
    amountOut: 0n,
    feeMode: input.feeMode,
  };
  try {
    const { data } = await client.call({
      to: QUOTE_ENGINE,
      data: encodeFunctionData({
        abi: quoteEngineAbi,
        functionName: 'quoteBestExactInput',
        args: [params, SLIPPAGE_BPS],
      }),
    });
    const result = decodeFunctionResult({
      abi: quoteEngineAbi,
      functionName: 'quoteBestExactInput',
      data,
    });
    return normalizeQuote(result, input.outputDecimals);
  } catch (error) {
    return { ok: false, error: error.shortMessage || error.message };
  }
}

function normalizeQuote(result, outputDecimals) {
  const legs = [...(result.route?.legs ?? [])];
  const protocols = legs.map((leg) => {
    const venueLabel = venueLabels.get(String(leg.venueKey).toLowerCase());
    return venueLabel || protocolLabels.get(Number(leg.protocolType)) || `Protocol #${Number(leg.protocolType)}`;
  });
  return {
    ok: result.ok,
    amountOut: result.amountOut.toString(),
    amountOutFormatted: formatUnits(result.amountOut, outputDecimals),
    amountOutMin: result.amountOutMin.toString(),
    amountIn: result.amountIn.toString(),
    routeHash: result.route?.routeHash,
    reason: result.reason,
    decodedReason: decodeBytes32Text(result.reason),
    candidateCount: result.candidateCount.toString(),
    failedCandidateCount: result.failedCandidateCount.toString(),
    legCount: legs.length,
    protocols,
  };
}

const blockNumber = await client.getBlockNumber();
const normalized = TOKENS.map(normalizeToken);
const rows = [];

for (const token of normalized) {
  const metadata = await readMetadata(token.checksum);
  const decimals = typeof metadata.decimals === 'number' ? metadata.decimals : 18;
  const buy = await quoteExactInput({
    tokenIn: ZERO_ADDRESS,
    tokenOut: token.checksum,
    amountIn: parseEther(BUY_AMOUNT_BNB),
    feeMode: 0,
    outputDecimals: decimals,
  });
  const sell = await quoteExactInput({
    tokenIn: token.checksum,
    tokenOut: ZERO_ADDRESS,
    amountIn: parseUnits(SELL_AMOUNT_TOKEN, decimals),
    feeMode: 1,
    outputDecimals: 18,
  });
  rows.push({
    label: token.label,
    userProvided: token.address,
    checksum: token.checksum,
    hasCode: metadata.hasCode,
    symbol: metadata.symbol,
    decimals: metadata.decimals,
    buy,
    sell,
  });
}

console.log(
  JSON.stringify(
    {
      chainId: 56,
      blockNumber: blockNumber.toString(),
      sampleAmounts: {
        buyAmountBnb: BUY_AMOUNT_BNB,
        sellAmountToken: SELL_AMOUNT_TOKEN,
        slippageBps: SLIPPAGE_BPS,
      },
      routeFi: { quoteEngine: QUOTE_ENGINE, wrappedNative: WBNB },
      rows,
    },
    null,
    2,
  ),
);
