import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  decodeAbiParameters,
  decodeErrorResult,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  parseEther,
  toHex,
} from 'viem';
import { bsc } from 'viem/chains';

const ROOT = process.cwd();
const CONTRACT_FILE = path.join(ROOT, 'ca', 'bsc', 'Handler.sol');
const BSC_RPC_URL = process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org';
const DEPLOYED_HANDLER = process.env.TAX_HANDLER_ADDRESS;
const EXPECTED_HANDLER_OWNER = process.env.EXPECTED_HANDLER_OWNER;
const KELL_TOKEN = '0xBABA357E8629362c22d5dEAeb37e1d9789251C24';
const BSC_USDT = '0x55d398326f99059fF775485246999027B3197955';
const DEPLOYED_TEST_TOKEN = process.env.TAX_HANDLER_TOKEN || KELL_TOKEN;

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
// User-confirmed BSC deployments; local EIP-55 validation passed.
const ROUTEFI_CONTRACTS = {
  quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
  swapExecutor: '0xFfb3342C7f9d652ba94dC3828dAe522A36833Be7',
};
const QUOTE_ENGINE = ROUTEFI_CONTRACTS.quoteEngine;
const SWAP_EXECUTOR = ROUTEFI_CONTRACTS.swapExecutor;
const TEST_HANDLER = '0xfedcba98765432100123456789abcdef01234567';
const TEST_OWNER = '0x2000000000000000000000000000000000000002';
const TEST_ATTACKER = '0x3000000000000000000000000000000000000003';
const MOCK_TOKEN = '0x4000000000000000000000000000000000000004';
const TEST_REJECTING_OWNER = '0x5000000000000000000000000000000000000005';
const TEST_PROBE = '0x6000000000000000000000000000000000000006';
const TEST_MISMATCH_TOKEN = '0x7000000000000000000000000000000000000007';
const TEST_SECOND_MID_TOKEN = '0x8000000000000000000000000000000000000008';
const SAMPLE_AMOUNT = parseEther('0.001');
const EXPECTED_BUY_OUT = parseEther('1');
const TAX_BUY = 1;
const TAX_SELL = 2;
const TAX_TRANSFER = 4;
const TAX_FLAGS = TAX_SELL | TAX_TRANSFER;
const STAGE_BUY = 1;
const STAGE_SELL = 2;
const PROVIDED_ROUTE_HASH = keccak256(toHex('PROVIDED_ROUTE'));
const VENUE_KEY = keccak256(toHex('HANDLER_TEST'));

const QUOTE_PARAMS_COMPONENTS = [
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'feeMode', type: 'uint8' },
];

const LEG_COMPONENTS = [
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

const ROUTE_COMPONENTS = [
  { name: 'legs', type: 'tuple[]', components: LEG_COMPONENTS },
  { name: 'poolHopCount', type: 'uint8' },
  { name: 'routeHash', type: 'bytes32' },
];

const QUOTE_RESULT_COMPONENTS = [
  { name: 'ok', type: 'bool' },
  { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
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

const QUOTE_ENGINE_ABI = [
  {
    type: 'function',
    name: 'hashRoute',
    stateMutability: 'pure',
    inputs: [{ name: 'route', type: 'tuple', components: ROUTE_COMPONENTS }],
    outputs: [{ name: 'hash', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'quoteBestExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
  {
    type: 'function',
    name: 'quoteRouteExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
];
const INFINITY_ADAPTER_PARAMETERS = [
  {
    name: 'pool',
    type: 'tuple',
    components: [
      { name: 'poolId', type: 'bytes32' },
      { name: 'venueKey', type: 'bytes32' },
      { name: 'poolManager', type: 'address' },
      { name: 'currency0', type: 'address' },
      { name: 'currency1', type: 'address' },
      { name: 'hooks', type: 'address' },
      { name: 'fee', type: 'uint24' },
      { name: 'tickSpacing', type: 'int24' },
      { name: 'parameters', type: 'bytes32' },
      { name: 'hookData', type: 'bytes' },
      { name: 'hookDataHash', type: 'bytes32' },
      { name: 'quoteEnabled', type: 'bool' },
      { name: 'swapEnabled', type: 'bool' },
      { name: 'hookStatus', type: 'uint8' },
      { name: 'extraData', type: 'bytes' },
    ],
  },
  { name: 'zeroForOne', type: 'bool' },
];
const UNISWAP_V4_ADAPTER_PARAMETERS = [
  {
    name: 'pool',
    type: 'tuple',
    components: [
      { name: 'poolId', type: 'bytes32' },
      { name: 'venueKey', type: 'bytes32' },
      { name: 'poolManager', type: 'address' },
      { name: 'currency0', type: 'address' },
      { name: 'currency1', type: 'address' },
      { name: 'fee', type: 'uint24' },
      { name: 'tickSpacing', type: 'int24' },
      { name: 'hooks', type: 'address' },
      { name: 'hookData', type: 'bytes' },
      { name: 'hookDataHash', type: 'bytes32' },
      { name: 'quoteEnabled', type: 'bool' },
      { name: 'swapEnabled', type: 'bool' },
      { name: 'hookStatus', type: 'uint8' },
      { name: 'extraData', type: 'bytes' },
    ],
  },
  { name: 'zeroForOne', type: 'bool' },
];

const MOCK_SOURCE = `
// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct QuoteParams {
    address tokenIn;
    address tokenOut;
    uint256 amountIn;
    uint256 amountOut;
    uint8 feeMode;
}

struct Leg {
    uint8 protocolType;
    bytes32 venueKey;
    address adapter;
    address tokenIn;
    address tokenOut;
    address pool;
    uint24 fee;
    bytes adapterData;
    uint8 poolHops;
}

struct Route {
    Leg[] legs;
    uint8 poolHopCount;
    bytes32 routeHash;
}

struct QuoteResult {
    bool ok;
    Route route;
    uint256 amountIn;
    uint256 amountOut;
    uint256 amountOutMin;
    uint256 requiredAmountIn;
    uint256 maxAmountIn;
    uint256 feeAmount;
    address feeToken;
    uint256 candidateCount;
    uint256 failedCandidateCount;
    bytes32 reason;
}

interface IMockToken {
    function mint(address recipient, uint256 amount) external;
}

contract MockToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address recipient, uint256 amount) external {
        balanceOf[recipient] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address recipient, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "BALANCE");
        balanceOf[msg.sender] -= amount;
        balanceOf[recipient] += amount;
        return true;
    }
}

abstract contract MockQuoteBase {
    error WrongQuotePath();

    address private constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;

    function _quote(QuoteParams calldata params, bytes32 routeHash)
        internal
        pure
        returns (QuoteResult memory result)
    {
        Leg[] memory legs = new Leg[](1);
        legs[0] = Leg({
            protocolType: 0,
            venueKey: keccak256("HANDLER_TEST"),
            adapter: address(1),
            tokenIn: params.tokenIn == address(0) ? WBNB : params.tokenIn,
            tokenOut: params.tokenOut == address(0) ? WBNB : params.tokenOut,
            pool: address(2),
            fee: 0,
            adapterData: "",
            poolHops: 1
        });
        result.ok = true;
        result.route = Route({ legs: legs, poolHopCount: 1, routeHash: routeHash });
        result.amountIn = params.amountIn;
        result.amountOut = params.tokenIn == address(0) ? params.amountIn * 1000 : params.amountIn / 2000;
        result.amountOutMin = 1;
        result.candidateCount = 1;
    }
}

contract MockInternalQuoteEngine is MockQuoteBase {
    function quoteBestExactInput(QuoteParams calldata params, uint16)
        external
        pure
        returns (QuoteResult memory result)
    {
        return _quote(params, keccak256("INTERNAL_ROUTE"));
    }

    function quoteRouteExactInput(QuoteParams calldata, Route calldata, uint16)
        external
        pure
        returns (QuoteResult memory)
    {
        revert WrongQuotePath();
    }
}

contract MockProvidedRouteQuoteEngine is MockQuoteBase {
    function quoteBestExactInput(QuoteParams calldata, uint16)
        external
        pure
        returns (QuoteResult memory)
    {
        revert WrongQuotePath();
    }

    function quoteRouteExactInput(QuoteParams calldata params, Route calldata route, uint16)
        external
        pure
        returns (QuoteResult memory result)
    {
        if (route.routeHash != keccak256("PROVIDED_ROUTE")) revert WrongQuotePath();
        if (params.tokenIn != address(0) && params.amountIn != 0.9 ether) revert WrongQuotePath();
        return _quote(params, route.routeHash);
    }
}

contract MockFixedSwapExecutor {
    error InvalidRoute();
    error InvalidPair();

    receive() external payable {}

    function swapExactInputWithRoute(
        QuoteParams calldata params,
        Route calldata route,
        uint256,
        address recipient,
        uint256
    ) external payable returns (uint256 amountOut) {
        bytes32 internalRouteHash = keccak256("INTERNAL_ROUTE");
        bytes32 providedRouteHash = keccak256("PROVIDED_ROUTE");
        if (route.routeHash != internalRouteHash && route.routeHash != providedRouteHash) revert InvalidRoute();
        if (params.tokenIn == address(0)) {
            amountOut = params.amountIn * 1000;
            IMockToken(params.tokenOut).mint(recipient, amountOut);
            return amountOut;
        }
        if (params.tokenOut == address(0)) {
            amountOut = params.amountIn / 2000;
            (bool ok,) = payable(recipient).call{ value: amountOut }("");
            require(ok, "BNB_SEND");
            return amountOut;
        }
        revert InvalidPair();
    }
}
`;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function compileContract() {
  const source = fs.readFileSync(CONTRACT_FILE, 'utf8');
  const input = {
    language: 'Solidity',
    sources: {
      'ca/bsc/Handler.sol': { content: source },
      'ca/bsc/HandlerValidationMocks.sol': { content: MOCK_SOURCE },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      metadata: { appendCBOR: false },
      outputSelection: {
        '*': {
          '*': [
            'abi',
            'evm.bytecode.object',
            'evm.deployedBytecode.object',
            'evm.deployedBytecode.immutableReferences',
          ],
        },
      },
    },
  };
  const output = execFileSync('cmd.exe', ['/c', 'npx solc@0.8.34 --standard-json'], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const result = JSON.parse(output.slice(output.indexOf('{')));
  for (const entry of result.errors || []) {
    if (entry.severity === 'error') throw new Error(entry.formattedMessage || entry.message);
  }
  return {
    source,
    handler: result.contracts['ca/bsc/Handler.sol'].Handler,
    mocks: result.contracts['ca/bsc/HandlerValidationMocks.sol'],
  };
}

function findAbiItem(abi, type, name) {
  return abi.find((item) => item.type === type && item.name === name);
}

function validateAbi(compiled) {
  assert(
    findAbiItem(compiled.handler.abi, 'function', 'getTokenPricesV2'),
    'getTokenPricesV2 ABI missing',
  );
  const internalCall = findAbiItem(compiled.handler.abi, 'function', 'simulateTokenTaxes');
  const routedCall = findAbiItem(compiled.handler.abi, 'function', 'simulateTokenTaxesWithRoutes');
  assert(internalCall, 'simulateTokenTaxes ABI missing');
  assert(routedCall, 'simulateTokenTaxesWithRoutes ABI missing');

  const removedField = ['use', 'Fast', 'Swap'].join('');
  const removedSelector = ['swap', 'Best', 'Exact', 'Input'].join('');
  assert(internalCall.inputs?.length === 2, 'simulateTokenTaxes must accept RouteFi contracts and request');
  assert(routedCall.inputs?.length === 2, 'simulateTokenTaxesWithRoutes must accept RouteFi contracts and request');
  const routeFiComponents = internalCall.inputs?.[0]?.components || [];
  for (const componentName of ['quoteEngine', 'swapExecutor']) {
    assert(routeFiComponents.some((component) => component.name === componentName), `RouteFi contracts missing ${componentName}`);
  }
  const baseComponents = internalCall.inputs?.[1]?.components || [];
  assert(!baseComponents.some((component) => component.name === removedField), 'removed mode field still present');
  assert(!compiled.source.includes(removedSelector), 'removed swap selector still present');
  assert(!baseComponents.some((component) => component.name === 'buyExpectedOut'), 'internal request must quote buy internally');
  assert(!baseComponents.some((component) => component.name === 'sellExpectedOut'), 'internal request must quote sell internally');

  const routedComponents = routedCall.inputs?.[1]?.components || [];
  for (const componentName of ['base', 'buyRoute', 'sellRoute', 'buyExpectedOut']) {
    assert(routedComponents.some((component) => component.name === componentName), `routed request missing ${componentName}`);
  }

  const owner = findAbiItem(compiled.handler.abi, 'function', 'owner');
  assert(owner?.stateMutability === 'view', 'owner() view ABI missing');
  assert(owner?.outputs?.length === 1 && owner.outputs[0].type === 'address', 'owner() must return address');

  const withdraw = findAbiItem(compiled.handler.abi, 'function', 'withdrawAllBNB');
  assert(withdraw?.stateMutability === 'nonpayable', 'withdrawAllBNB() nonpayable ABI missing');
  assert(withdraw.inputs?.length === 0 && withdraw.outputs?.length === 0, 'withdrawAllBNB() ABI must have no arguments');

  const event = findAbiItem(compiled.handler.abi, 'event', 'BNBWithdrawn');
  assert(event?.inputs?.[0]?.type === 'address' && event.inputs[0].indexed, 'BNBWithdrawn recipient must be indexed');
  assert(event?.inputs?.[1]?.type === 'uint256', 'BNBWithdrawn amount missing');

  for (const errorName of [
    'InvalidQuoteEngine',
    'InvalidSwapExecutor',
    'InvalidTaxRoute',
    'Unauthorized',
    'NoBNBToWithdraw',
    'BNBTransferFailed',
  ]) {
    assert(findAbiItem(compiled.handler.abi, 'error', errorName), `${errorName} custom error missing`);
  }

  const creationBytes = compiled.handler.evm.bytecode.object.length / 2;
  const runtimeBytes = compiled.handler.evm.deployedBytecode.object.length / 2;
  assert(runtimeBytes < 24_576, `Handler runtime exceeds EIP-170: ${runtimeBytes} bytes`);
  console.log(`handler ABI and bytecode: ok (creation=${creationBytes}, runtime=${runtimeBytes})`);
}

function patchImmutableReferences(compiled, addressValue) {
  const bytecode = compiled.evm.deployedBytecode.object;
  const bytes = Buffer.from(bytecode, 'hex');
  const encodedAddress = Buffer.from(addressValue.slice(2).padStart(64, '0'), 'hex');
  const references = Object.values(compiled.evm.deployedBytecode.immutableReferences || {}).flat();
  assert(references.length > 0, 'owner immutable reference missing from runtime');
  for (const reference of references) {
    assert(reference.length === 32, `unexpected immutable reference length ${reference.length}`);
    encodedAddress.copy(bytes, reference.start);
  }
  return `0x${bytes.toString('hex')}`;
}

function findHexData(value, seen = new Set()) {
  if (typeof value === 'string' && /^0x[0-9a-f]+$/i.test(value) && value.length >= 10) return value;
  if (!value || typeof value !== 'object' || seen.has(value)) return undefined;
  seen.add(value);
  for (const key of ['data', 'cause', 'error', 'details']) {
    const found = findHexData(value[key], seen);
    if (found) return found;
  }
  for (const nested of Object.values(value)) {
    const found = findHexData(nested, seen);
    if (found) return found;
  }
  return undefined;
}

async function expectCustomError(promise, abi, errorName) {
  try {
    await promise;
  } catch (error) {
    const data = findHexData(error);
    assert(data, `${errorName} revert data missing`);
    const decoded = decodeErrorResult({ abi, data });
    assert(decoded.errorName === errorName, `expected ${errorName}, received ${decoded.errorName}`);
    return decoded;
  }
  throw new Error(`expected ${errorName} revert`);
}

function createRoute(tokenIn, tokenOut, routeHash = PROVIDED_ROUTE_HASH) {
  return {
    legs: [
      {
        protocolType: 0,
        venueKey: VENUE_KEY,
        adapter: '0x0000000000000000000000000000000000000001',
        tokenIn,
        tokenOut,
        pool: '0x0000000000000000000000000000000000000002',
        fee: 0,
        adapterData: '0x',
        poolHops: 1,
      },
    ],
    poolHopCount: 1,
    routeHash,
  };
}

function createContinuousRoute(tokens, routeHash = PROVIDED_ROUTE_HASH) {
  assert(tokens.length >= 2, 'continuous route requires at least two tokens');
  return {
    legs: tokens.slice(0, -1).map((tokenIn, index) => ({
      protocolType: 0,
      venueKey: VENUE_KEY,
      adapter: `0x${BigInt(index + 1).toString(16).padStart(40, '0')}`,
      tokenIn,
      tokenOut: tokens[index + 1],
      pool: `0x${BigInt(index + 101).toString(16).padStart(40, '0')}`,
      fee: 0,
      adapterData: '0x',
      poolHops: 1,
    })),
    poolHopCount: tokens.length - 1,
    routeHash,
  };
}

function createThreeLegTaxRequest(token = MOCK_TOKEN) {
  return createRoutedTaxRequest(
    token,
    createContinuousRoute([WBNB, TEST_MISMATCH_TOKEN, TEST_SECOND_MID_TOKEN, token]),
    createContinuousRoute([token, TEST_SECOND_MID_TOKEN, TEST_MISMATCH_TOKEN, WBNB]),
  );
}

function createBaseTaxRequest(token = MOCK_TOKEN) {
  return {
    buyParams: {
      tokenIn: ZERO_ADDRESS,
      tokenOut: token,
      amountIn: SAMPLE_AMOUNT,
      amountOut: 0n,
      feeMode: 0,
    },
    sellParams: {
      tokenIn: token,
      tokenOut: ZERO_ADDRESS,
      amountIn: 0n,
      amountOut: 0n,
      feeMode: 1,
    },
    buyMinOut: 1n,
    sellMinOut: 1n,
    transferBps: 1000n,
    transferProbe: TEST_PROBE,
    flags: TAX_FLAGS,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 3600),
  };
}

function createRoutedTaxRequest(token = MOCK_TOKEN, buyRoute = createRoute(WBNB, token), sellRoute = createRoute(token, WBNB)) {
  return {
    base: createBaseTaxRequest(token),
    buyRoute,
    sellRoute,
    buyExpectedOut: EXPECTED_BUY_OUT,
  };
}

function taxStateOverrides(runtimeCode, quoteCode, swapCode, tokenCode) {
  return [
    { address: TEST_HANDLER, code: runtimeCode, balance: parseEther('0.01') },
    { address: QUOTE_ENGINE, code: quoteCode },
    { address: SWAP_EXECUTOR, code: swapCode, balance: parseEther('0.01') },
    { address: MOCK_TOKEN, code: tokenCode },
  ];
}

async function validateWithdrawalRuntime(client, compiled, runtimeCode) {
  const ownerCall = encodeFunctionData({ abi: compiled.abi, functionName: 'owner' });
  const ownerResult = await client.call({
    account: TEST_ATTACKER,
    to: TEST_HANDLER,
    data: ownerCall,
    stateOverride: [{ address: TEST_HANDLER, code: runtimeCode }],
  });
  const owner = decodeFunctionResult({ abi: compiled.abi, functionName: 'owner', data: ownerResult.data });
  assert(owner.toLowerCase() === TEST_OWNER.toLowerCase(), `owner() returned ${owner}`);

  const withdrawCall = encodeFunctionData({ abi: compiled.abi, functionName: 'withdrawAllBNB' });
  const fundedOverride = [{ address: TEST_HANDLER, code: runtimeCode, balance: parseEther('0.01') }];
  await expectCustomError(
    client.call({ account: TEST_ATTACKER, to: TEST_HANDLER, data: withdrawCall, stateOverride: fundedOverride }),
    compiled.abi,
    'Unauthorized',
  );
  await client.call({ account: TEST_OWNER, to: TEST_HANDLER, data: withdrawCall, stateOverride: fundedOverride });
  await expectCustomError(
    client.call({
      account: TEST_OWNER,
      to: TEST_HANDLER,
      data: withdrawCall,
      stateOverride: [{ address: TEST_HANDLER, code: runtimeCode, balance: 0n }],
    }),
    compiled.abi,
    'NoBNBToWithdraw',
  );
  const rejectingOwnerRuntime = patchImmutableReferences(compiled, TEST_REJECTING_OWNER);
  await expectCustomError(
    client.call({
      account: TEST_REJECTING_OWNER,
      to: TEST_HANDLER,
      data: withdrawCall,
      stateOverride: [
        { address: TEST_HANDLER, code: rejectingOwnerRuntime, balance: parseEther('0.01') },
        { address: TEST_REJECTING_OWNER, code: '0x60006000fd' },
      ],
    }),
    compiled.abi,
    'BNBTransferFailed',
  );
  console.log('withdraw owner, success, empty-balance and rejected-transfer vectors: ok');
}

function assertSuccessfulTaxResult(decoded, label) {
  const statusBits = Number(decoded.args[0]);
  assert((statusBits & TAX_BUY) !== 0, `${label} buy stage failed`);
  assert((statusBits & TAX_SELL) !== 0, `${label} sell stage failed`);
  assert((statusBits & TAX_TRANSFER) !== 0, `${label} transfer stage failed`);
}

async function validateInternalTaxRuntime(client, compiled, runtimeCode, mocks) {
  const data = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxes',
    args: [ROUTEFI_CONTRACTS, createBaseTaxRequest()],
  });
  const decoded = await expectCustomError(
    client.call({
      account: TEST_OWNER,
      to: TEST_HANDLER,
      data,
      gas: 30_000_000n,
      stateOverride: taxStateOverrides(
        runtimeCode,
        `0x${mocks.MockInternalQuoteEngine.evm.deployedBytecode.object}`,
        `0x${mocks.MockFixedSwapExecutor.evm.deployedBytecode.object}`,
        `0x${mocks.MockToken.evm.deployedBytecode.object}`,
      ),
    }),
    compiled.abi,
    'TaxSimulationResult',
  );
  assertSuccessfulTaxResult(decoded, 'internal route');
  console.log('internal ordinary route tax runtime: ok');
}

async function validateProvidedTaxRuntime(client, compiled, runtimeCode, mocks) {
  const data = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxesWithRoutes',
    args: [ROUTEFI_CONTRACTS, createRoutedTaxRequest()],
  });
  const decoded = await expectCustomError(
    client.call({
      account: TEST_OWNER,
      to: TEST_HANDLER,
      data,
      gas: 30_000_000n,
      stateOverride: taxStateOverrides(
        runtimeCode,
        `0x${mocks.MockProvidedRouteQuoteEngine.evm.deployedBytecode.object}`,
        `0x${mocks.MockFixedSwapExecutor.evm.deployedBytecode.object}`,
        `0x${mocks.MockToken.evm.deployedBytecode.object}`,
      ),
    }),
    compiled.abi,
    'TaxSimulationResult',
  );
  assertSuccessfulTaxResult(decoded, 'provided route');
  console.log('provided ordinary route tax runtime and post-transfer sell amount: ok');
}

async function validateProvidedThreeLegTaxRuntime(client, compiled, runtimeCode, mocks) {
  const request = createThreeLegTaxRequest();
  assert(request.buyRoute.legs.length === 3, 'three-leg buy fixture is invalid');
  assert(request.sellRoute.legs.length === 3, 'three-leg sell fixture is invalid');
  const data = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxesWithRoutes',
    args: [ROUTEFI_CONTRACTS, request],
  });
  const decoded = await expectCustomError(
    client.call({
      account: TEST_OWNER,
      to: TEST_HANDLER,
      data,
      gas: 30_000_000n,
      stateOverride: taxStateOverrides(
        runtimeCode,
        `0x${mocks.MockProvidedRouteQuoteEngine.evm.deployedBytecode.object}`,
        `0x${mocks.MockFixedSwapExecutor.evm.deployedBytecode.object}`,
        `0x${mocks.MockToken.evm.deployedBytecode.object}`,
      ),
    }),
    compiled.abi,
    'TaxSimulationResult',
  );
  assertSuccessfulTaxResult(decoded, 'provided three-leg route');
  console.log('provided three-leg buy/sell route tax runtime: ok');
}

async function validateRouteFiContractGuards(client, compiled, runtimeCode, mocks) {
  const request = createBaseTaxRequest();
  const quoteCode = `0x${mocks.MockInternalQuoteEngine.evm.deployedBytecode.object}`;
  const invalidCases = [
    {
      label: 'zero quote engine',
      routeFi: { quoteEngine: ZERO_ADDRESS, swapExecutor: SWAP_EXECUTOR },
      errorName: 'InvalidQuoteEngine',
      stateOverride: [{ address: TEST_HANDLER, code: runtimeCode }],
    },
    {
      label: 'quote engine without code',
      routeFi: { quoteEngine: TEST_ATTACKER, swapExecutor: SWAP_EXECUTOR },
      errorName: 'InvalidQuoteEngine',
      stateOverride: [{ address: TEST_HANDLER, code: runtimeCode }, { address: TEST_ATTACKER, code: '0x' }],
    },
    {
      label: 'zero swap executor',
      routeFi: { quoteEngine: QUOTE_ENGINE, swapExecutor: ZERO_ADDRESS },
      errorName: 'InvalidSwapExecutor',
      stateOverride: [
        { address: TEST_HANDLER, code: runtimeCode },
        { address: QUOTE_ENGINE, code: quoteCode },
      ],
    },
    {
      label: 'swap executor without code',
      routeFi: { quoteEngine: QUOTE_ENGINE, swapExecutor: TEST_ATTACKER },
      errorName: 'InvalidSwapExecutor',
      stateOverride: [
        { address: TEST_HANDLER, code: runtimeCode },
        { address: QUOTE_ENGINE, code: quoteCode },
        { address: TEST_ATTACKER, code: '0x' },
      ],
    },
  ];

  for (const testCase of invalidCases) {
    const data = encodeFunctionData({
      abi: compiled.abi,
      functionName: 'simulateTokenTaxes',
      args: [testCase.routeFi, request],
    });
    await expectCustomError(
      client.call({ account: TEST_OWNER, to: TEST_HANDLER, data, stateOverride: testCase.stateOverride }),
      compiled.abi,
      testCase.errorName,
    );
  }
  console.log('RouteFi contract zero-address and no-code guards: ok');
}

async function validateInvalidRoutes(client, compiled, runtimeCode) {
  const cases = [
    {
      label: 'empty buy route',
      stage: STAGE_BUY,
      request: createRoutedTaxRequest(MOCK_TOKEN, { legs: [], poolHopCount: 0, routeHash: PROVIDED_ROUTE_HASH }),
    },
    {
      label: 'empty sell route',
      stage: STAGE_SELL,
      request: createRoutedTaxRequest(MOCK_TOKEN, createRoute(ZERO_ADDRESS, MOCK_TOKEN), { legs: [], poolHopCount: 0, routeHash: PROVIDED_ROUTE_HASH }),
    },
    {
      label: 'mismatched buy token',
      stage: STAGE_BUY,
      request: createRoutedTaxRequest(MOCK_TOKEN, createRoute(ZERO_ADDRESS, TEST_MISMATCH_TOKEN)),
    },
    {
      label: 'discontinuous sell route',
      stage: STAGE_SELL,
      request: createRoutedTaxRequest(MOCK_TOKEN, createRoute(ZERO_ADDRESS, MOCK_TOKEN), {
        legs: [
          ...createRoute(MOCK_TOKEN, TEST_MISMATCH_TOKEN).legs,
          ...createRoute(MOCK_TOKEN, ZERO_ADDRESS).legs,
        ],
        poolHopCount: 2,
        routeHash: PROVIDED_ROUTE_HASH,
      }),
    },
    {
      label: 'five-leg buy route',
      stage: STAGE_BUY,
      request: createRoutedTaxRequest(
        MOCK_TOKEN,
        createContinuousRoute([
          WBNB,
          TEST_MISMATCH_TOKEN,
          TEST_SECOND_MID_TOKEN,
          TEST_PROBE,
          TEST_ATTACKER,
          MOCK_TOKEN,
        ]),
      ),
    },
  ];

  for (const testCase of cases) {
    const data = encodeFunctionData({
      abi: compiled.abi,
      functionName: 'simulateTokenTaxesWithRoutes',
      args: [ROUTEFI_CONTRACTS, testCase.request],
    });
    const decoded = await expectCustomError(
      client.call({
        account: TEST_OWNER,
        to: TEST_HANDLER,
        data,
        gas: 30_000_000n,
        stateOverride: [
          { address: TEST_HANDLER, code: runtimeCode, balance: parseEther('0.01') },
          { address: QUOTE_ENGINE, code: '0x60006000fd' },
          { address: SWAP_EXECUTOR, code: '0x60006000fd' },
        ],
      }),
      compiled.abi,
      'InvalidTaxRoute',
    );
    assert(Number(decoded.args[0]) === testCase.stage, `${testCase.label} returned wrong stage`);
  }
  console.log('provided route validation vectors: ok');
}

async function readLiveQuote(client, params) {
  const result = await client.call({
    account: TEST_OWNER,
    to: QUOTE_ENGINE,
    data: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteBestExactInput',
      args: [params, 100],
    }),
  });
  return decodeFunctionResult({ abi: QUOTE_ENGINE_ABI, functionName: 'quoteBestExactInput', data: result.data });
}

function calculateTaxBps(expected, actual) {
  if (expected <= 0n || actual >= expected) return 0;
  return Number(((expected - actual) * 10_000n) / expected);
}

function logPairedTaxResult(label, buyQuote, sellQuote, decoded) {
  const buyTaxBps = calculateTaxBps(decoded.args[2], decoded.args[3]);
  const sellTaxBps = calculateTaxBps(decoded.args[4], decoded.args[5]);
  console.log(
    `${label} paired route: pools=${buyQuote.route.legs.map((leg) => leg.pool).join('>')}, legs=${buyQuote.route.legs.length}, buyHash=${buyQuote.route.routeHash}, sellHash=${sellQuote.route.routeHash}, buyTaxBps=${buyTaxBps}, sellTaxBps=${sellTaxBps}`,
  );
  const pairedToken = buyQuote.route.legs.at(-1)?.tokenOut;
  if (pairedToken?.toLowerCase() === KELL_TOKEN.toLowerCase()) {
    // Live route selection plus integer rounding can move the observed 590 bps tax by up to 2 bps.
    assert(buyTaxBps >= 589 && buyTaxBps <= 592, `KELL buy tax mismatch: ${buyTaxBps}`);
    assert(sellTaxBps >= 589 && sellTaxBps <= 592, `KELL sell tax mismatch: ${sellTaxBps}`);
  }
}

function reverseLiveAdapterData(leg) {
  if (Number(leg.protocolType) === 0) {
    const [path] = decodeAbiParameters([{ name: 'path', type: 'address[]' }], leg.adapterData);
    assert(path.length === 2, `unsupported V2 tax path length: ${path.length}`);
    assert(path[0].toLowerCase() === leg.tokenIn.toLowerCase(), 'V2 tax path input mismatch');
    assert(path[1].toLowerCase() === leg.tokenOut.toLowerCase(), 'V2 tax path output mismatch');
    return encodeAbiParameters([{ name: 'path', type: 'address[]' }], [[path[1], path[0]]]);
  }
  if (Number(leg.protocolType) === 1) {
    const [path] = decodeAbiParameters([{ name: 'path', type: 'bytes' }], leg.adapterData);
    const raw = path.slice(2);
    assert(raw.length === 86, `unsupported V3 tax path bytes: ${raw.length / 2}`);
    assert(`0x${raw.slice(0, 40)}`.toLowerCase() === leg.tokenIn.toLowerCase(), 'V3 tax path input mismatch');
    assert(`0x${raw.slice(46)}`.toLowerCase() === leg.tokenOut.toLowerCase(), 'V3 tax path output mismatch');
    assert(Number.parseInt(raw.slice(40, 46), 16) === Number(leg.fee), 'V3 tax path fee mismatch');
    return encodeAbiParameters(
      [{ name: 'path', type: 'bytes' }],
      [`0x${raw.slice(46)}${raw.slice(40, 46)}${raw.slice(0, 40)}`],
    );
  }
  if (Number(leg.protocolType) === 2) {
    const [pool, zeroForOne] = decodeAbiParameters(
      INFINITY_ADAPTER_PARAMETERS,
      leg.adapterData,
    );
    return encodeAbiParameters(
      INFINITY_ADAPTER_PARAMETERS,
      [pool, !zeroForOne],
    );
  }
  if (Number(leg.protocolType) === 4) {
    const [pool, zeroForOne] = decodeAbiParameters(
      UNISWAP_V4_ADAPTER_PARAMETERS,
      leg.adapterData,
    );
    return encodeAbiParameters(
      UNISWAP_V4_ADAPTER_PARAMETERS,
      [pool, !zeroForOne],
    );
  }
  if (Number(leg.protocolType) === 5) {
    return leg.adapterData;
  }
  throw new Error(`unsupported paired tax protocol: ${leg.protocolType}`);
}

function reverseLiveRoute(route) {
  assert(route.legs.length > 0 && route.legs.length <= 4, 'paired tax validation requires 1-4 legs');
  const poolHopCount = route.legs.reduce((total, leg) => total + Number(leg.poolHops), 0);
  assert(poolHopCount === Number(route.poolHopCount), 'paired tax pool hop count mismatch');
  route.legs.forEach((leg, index) => {
    assert(Number(leg.poolHops) === 1, 'paired tax validation requires one pool per leg');
    if (index + 1 < route.legs.length) {
      assert(leg.tokenOut.toLowerCase() === route.legs[index + 1].tokenIn.toLowerCase(), 'paired tax route is discontinuous');
    }
  });
  return {
    legs: [...route.legs].reverse().map((leg) => ({
      ...leg,
      tokenIn: leg.tokenOut,
      tokenOut: leg.tokenIn,
      adapterData: reverseLiveAdapterData(leg),
    })),
    poolHopCount: route.poolHopCount,
    routeHash: `0x${'0'.repeat(64)}`,
  };
}

async function readLiveRouteHash(client, route) {
  const result = await client.call({
    account: TEST_OWNER,
    to: QUOTE_ENGINE,
    data: encodeFunctionData({ abi: QUOTE_ENGINE_ABI, functionName: 'hashRoute', args: [route] }),
  });
  return decodeFunctionResult({ abi: QUOTE_ENGINE_ABI, functionName: 'hashRoute', data: result.data });
}

async function readLiveRouteQuote(client, params, route) {
  const result = await client.call({
    account: TEST_OWNER,
    to: QUOTE_ENGINE,
    data: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteRouteExactInput',
      args: [params, route, 100],
    }),
  });
  return decodeFunctionResult({ abi: QUOTE_ENGINE_ABI, functionName: 'quoteRouteExactInput', data: result.data });
}

async function readPairedLiveTaxQuotes(client, buyParams) {
  const buyQuote = await readLiveQuote(client, buyParams);
  assert(buyQuote.ok && buyQuote.amountOut > 0n && buyQuote.route.legs.length > 0, 'live buy quote unavailable');
  const reverseTemplate = reverseLiveRoute(buyQuote.route);
  const reverseHash = await readLiveRouteHash(client, reverseTemplate);
  assert(!/^0x0{64}$/i.test(reverseHash), 'live reverse route hash is zero');
  const sellRoute = { ...reverseTemplate, routeHash: reverseHash };
  const sellParams = {
    tokenIn: buyParams.tokenOut,
    tokenOut: buyParams.tokenIn,
    amountIn: buyQuote.amountOut,
    amountOut: 0n,
    feeMode: 1,
  };
  const sellQuote = await readLiveRouteQuote(client, sellParams, sellRoute);
  assert(sellQuote.ok && sellQuote.amountOut > 0n, 'live paired sell quote unavailable');
  assert(buyQuote.route.legs.length === sellQuote.route.legs.length, 'paired tax leg count mismatch');
  buyQuote.route.legs.forEach((buyLeg, index) => {
    const sellLeg = sellQuote.route.legs[sellQuote.route.legs.length - 1 - index];
    assert(buyLeg.pool.toLowerCase() === sellLeg.pool.toLowerCase(), 'paired tax pool mismatch');
    assert(buyLeg.adapter.toLowerCase() === sellLeg.adapter.toLowerCase(), 'paired tax adapter mismatch');
    assert(Number(buyLeg.protocolType) === Number(sellLeg.protocolType), 'paired tax protocol mismatch');
  });
  return { buyQuote, sellQuote, sellParams };
}

async function validateCompiledRuntimeWithLiveRouteFi(client, compiled, runtimeCode) {
  const buyParams = {
    tokenIn: ZERO_ADDRESS,
    tokenOut: KELL_TOKEN,
    amountIn: SAMPLE_AMOUNT,
    amountOut: 0n,
    feeMode: 0,
  };
  const { buyQuote, sellQuote } = await readPairedLiveTaxQuotes(client, buyParams);
  assert(buyQuote.route.legs.length > 1, 'KELL regression no longer covers a multi-leg route');

  const base = {
    ...createBaseTaxRequest(KELL_TOKEN),
    transferBps: 0n,
    flags: TAX_SELL,
  };
  const stateOverride = [{ address: TEST_HANDLER, code: runtimeCode, balance: parseEther('0.01') }];
  const internalData = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxes',
    args: [ROUTEFI_CONTRACTS, base],
  });
  const internalResult = await expectCustomError(
    client.call({ account: TEST_OWNER, to: TEST_HANDLER, data: internalData, stateOverride }),
    compiled.abi,
    'TaxSimulationResult',
  );
  const internalBits = Number(internalResult.args[0]);
  console.log(`live compiled internal tax result: ${internalResult.args.map(String).join(',')}`);
  assert((internalBits & TAX_BUY) !== 0 && (internalBits & TAX_SELL) !== 0, 'live internal tax stages failed');

  const routedData = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxesWithRoutes',
    args: [ROUTEFI_CONTRACTS, { base, buyRoute: buyQuote.route, sellRoute: sellQuote.route, buyExpectedOut: buyQuote.amountOut }],
  });
  const routedResult = await expectCustomError(
    client.call({ account: TEST_OWNER, to: TEST_HANDLER, data: routedData, stateOverride }),
    compiled.abi,
    'TaxSimulationResult',
  );
  const routedBits = Number(routedResult.args[0]);
  console.log(`live compiled routed tax result: ${routedResult.args.map(String).join(',')}`);
  logPairedTaxResult('live compiled KELL multi-leg', buyQuote, sellQuote, routedResult);
  assert((routedBits & TAX_BUY) !== 0 && (routedBits & TAX_SELL) !== 0, 'live routed tax stages failed');

  const noTaxBuyParams = { ...buyParams, tokenOut: BSC_USDT };
  const { buyQuote: noTaxBuyQuote, sellQuote: noTaxSellQuote } = await readPairedLiveTaxQuotes(client, noTaxBuyParams);
  const noTaxBase = { ...createBaseTaxRequest(BSC_USDT), transferBps: 0n, flags: TAX_SELL };
  const noTaxData = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxesWithRoutes',
    args: [ROUTEFI_CONTRACTS, {
      base: noTaxBase,
      buyRoute: noTaxBuyQuote.route,
      sellRoute: noTaxSellQuote.route,
      buyExpectedOut: noTaxBuyQuote.amountOut,
    }],
  });
  const noTaxResult = await expectCustomError(
    client.call({ account: TEST_OWNER, to: TEST_HANDLER, data: noTaxData, stateOverride }),
    compiled.abi,
    'TaxSimulationResult',
  );
  const noTaxBuyBps = calculateTaxBps(noTaxResult.args[2], noTaxResult.args[3]);
  const noTaxSellBps = calculateTaxBps(noTaxResult.args[4], noTaxResult.args[5]);
  // Quote and simulation are separate latest-block calls; a one-bps delta can occur from live pool movement
  // and integer rounding without indicating transfer tax.
  assert(noTaxBuyBps <= 1 && noTaxSellBps <= 1, `USDT paired tax mismatch: ${noTaxBuyBps}/${noTaxSellBps}`);
  console.log(`live compiled USDT paired tax result: buyTaxBps=${noTaxBuyBps}, sellTaxBps=${noTaxSellBps}`);
  console.log('compiled Handler internal/routed tax against live RouteFi: ok');
}

async function validateDeployedHandler(client, compiled) {
  assert(EXPECTED_HANDLER_OWNER, 'EXPECTED_HANDLER_OWNER is required with TAX_HANDLER_ADDRESS');
  const code = await client.getBytecode({ address: DEPLOYED_HANDLER });
  assert(code && code !== '0x', 'deployed Handler runtime is empty');
  const balance = await client.getBalance({ address: DEPLOYED_HANDLER });
  assert(balance >= SAMPLE_AMOUNT, `deployed Handler balance is below ${SAMPLE_AMOUNT}`);

  const ownerCall = encodeFunctionData({ abi: compiled.abi, functionName: 'owner' });
  const ownerResult = await client.call({ to: DEPLOYED_HANDLER, data: ownerCall });
  const owner = decodeFunctionResult({ abi: compiled.abi, functionName: 'owner', data: ownerResult.data });
  assert(owner.toLowerCase() === EXPECTED_HANDLER_OWNER.toLowerCase(), `deployed owner mismatch: ${owner}`);
  const expectedRuntime = patchImmutableReferences(compiled, owner);
  const deployedRuntime = code;
  assert(deployedRuntime === expectedRuntime, 'deployed Handler executable runtime does not match current source');
  console.log(`deployed Handler executable runtime matches current source (${deployedRuntime.length / 2 - 1} bytes)`);

  const withdrawCall = encodeFunctionData({ abi: compiled.abi, functionName: 'withdrawAllBNB' });
  await expectCustomError(
    client.call({ account: TEST_ATTACKER, to: DEPLOYED_HANDLER, data: withdrawCall }),
    compiled.abi,
    'Unauthorized',
  );
  await client.call({ account: owner, to: DEPLOYED_HANDLER, data: withdrawCall });

  const buyParams = {
    tokenIn: ZERO_ADDRESS,
    tokenOut: DEPLOYED_TEST_TOKEN,
    amountIn: SAMPLE_AMOUNT,
    amountOut: 0n,
    feeMode: 0,
  };
  const { buyQuote, sellQuote } = await readPairedLiveTaxQuotes(client, buyParams);
  console.log(
    `deployed buy route: poolHops=${buyQuote.route.poolHopCount}, hash=${buyQuote.route.routeHash}, legs=${buyQuote.route.legs
      .map((leg) => `${leg.tokenIn}->${leg.tokenOut}:${leg.poolHops}`)
      .join('|')}`,
  );
  console.log(
    `deployed sell route: poolHops=${sellQuote.route.poolHopCount}, hash=${sellQuote.route.routeHash}, legs=${sellQuote.route.legs
      .map((leg) => `${leg.tokenIn}->${leg.tokenOut}:${leg.poolHops}`)
      .join('|')}`,
  );

  const base = {
    ...createBaseTaxRequest(DEPLOYED_TEST_TOKEN),
    transferBps: 0n,
    flags: TAX_SELL,
  };
  const internalData = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxes',
    args: [ROUTEFI_CONTRACTS, base],
  });
  const internalResult = await expectCustomError(
    client.call({ account: owner, to: DEPLOYED_HANDLER, data: internalData }),
    compiled.abi,
    'TaxSimulationResult',
  );
  const internalBits = Number(internalResult.args[0]);
  console.log(`deployed internal tax result: ${internalResult.args.map(String).join(',')}`);
  assert((internalBits & TAX_BUY) !== 0 && (internalBits & TAX_SELL) !== 0, 'deployed internal tax stages failed');

  const routedData = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxesWithRoutes',
    args: [ROUTEFI_CONTRACTS, { base, buyRoute: buyQuote.route, sellRoute: sellQuote.route, buyExpectedOut: buyQuote.amountOut }],
  });
  const routedResult = await expectCustomError(
    client.call({ account: owner, to: DEPLOYED_HANDLER, data: routedData }),
    compiled.abi,
    'TaxSimulationResult',
  );
  const routedBits = Number(routedResult.args[0]);
  console.log(`deployed routed tax result: ${routedResult.args.map(String).join(',')}`);
  logPairedTaxResult('deployed', buyQuote, sellQuote, routedResult);
  assert((routedBits & TAX_BUY) !== 0 && (routedBits & TAX_SELL) !== 0, 'deployed routed tax stages failed');
  const balanceAfterCalls = await client.getBalance({ address: DEPLOYED_HANDLER });
  assert(
    balanceAfterCalls === balance,
    `deployed Handler eth_call validation changed observed balance: ${balance}->${balanceAfterCalls}`,
  );
  console.log(`deployed Handler balance unchanged after eth_call validation: ${balanceAfterCalls}`);
  console.log(`deployed Handler tax, owner and withdrawal eth_call: ok (${DEPLOYED_HANDLER})`);
}

async function main() {
  const compiled = compileContract();
  validateAbi(compiled);
  const client = createPublicClient({ chain: bsc, transport: http(BSC_RPC_URL) });
  if (DEPLOYED_HANDLER) {
    await validateDeployedHandler(client, compiled.handler);
    return;
  }

  const runtimeCode = patchImmutableReferences(compiled.handler, TEST_OWNER);
  await validateWithdrawalRuntime(client, compiled.handler, runtimeCode);
  await validateRouteFiContractGuards(client, compiled.handler, runtimeCode, compiled.mocks);
  await validateInternalTaxRuntime(client, compiled.handler, runtimeCode, compiled.mocks);
  await validateProvidedTaxRuntime(client, compiled.handler, runtimeCode, compiled.mocks);
  await validateProvidedThreeLegTaxRuntime(client, compiled.handler, runtimeCode, compiled.mocks);
  await validateInvalidRoutes(client, compiled.handler, runtimeCode);
  await validateCompiledRuntimeWithLiveRouteFi(client, compiled.handler, runtimeCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
