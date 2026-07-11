import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  keccak256,
  parseEther,
  toHex,
} from 'viem';
import { bsc } from 'viem/chains';

const ROOT = process.cwd();
const CONTRACT_FILE = path.join(ROOT, 'contracts', 'Handler.sol');
const BSC_RPC_URL = process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org';
const DEPLOYED_HANDLER = process.env.TAX_HANDLER_ADDRESS;
const EXPECTED_HANDLER_OWNER = process.env.EXPECTED_HANDLER_OWNER;
const DEPLOYED_TEST_TOKEN = process.env.TAX_HANDLER_TOKEN || '0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const QUOTE_ENGINE = '0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0';
const SWAP_EXECUTOR = '0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564';
const TEST_HANDLER = '0xfedcba98765432100123456789abcdef01234567';
const TEST_OWNER = '0x2000000000000000000000000000000000000002';
const TEST_ATTACKER = '0x3000000000000000000000000000000000000003';
const MOCK_TOKEN = '0x4000000000000000000000000000000000000004';
const TEST_REJECTING_OWNER = '0x5000000000000000000000000000000000000005';
const TEST_PROBE = '0x6000000000000000000000000000000000000006';
const TEST_MISMATCH_TOKEN = '0x7000000000000000000000000000000000000007';
const SAMPLE_AMOUNT = parseEther('0.001');
const EXPECTED_BUY_OUT = parseEther('1');
const TAX_BUY = 1;
const TAX_SELL = 2;
const TAX_TRANSFER = 4;
const TAX_FLAGS = TAX_SELL | TAX_TRANSFER;
const STAGE_BUY = 1;
const STAGE_SELL = 2;
const INTERNAL_ROUTE_HASH = keccak256(toHex('INTERNAL_ROUTE'));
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
    name: 'quoteBestExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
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
      'contracts/Handler.sol': { content: source },
      'contracts/HandlerValidationMocks.sol': { content: MOCK_SOURCE },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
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
    handler: result.contracts['contracts/Handler.sol'].Handler,
    mocks: result.contracts['contracts/HandlerValidationMocks.sol'],
  };
}

function findAbiItem(abi, type, name) {
  return abi.find((item) => item.type === type && item.name === name);
}

function validateAbi(compiled) {
  const internalCall = findAbiItem(compiled.handler.abi, 'function', 'simulateTokenTaxes');
  const routedCall = findAbiItem(compiled.handler.abi, 'function', 'simulateTokenTaxesWithRoutes');
  assert(internalCall, 'simulateTokenTaxes ABI missing');
  assert(routedCall, 'simulateTokenTaxesWithRoutes ABI missing');

  const removedField = ['use', 'Fast', 'Swap'].join('');
  const removedSelector = ['swap', 'Best', 'Exact', 'Input'].join('');
  const baseComponents = internalCall.inputs?.[0]?.components || [];
  assert(!baseComponents.some((component) => component.name === removedField), 'removed mode field still present');
  assert(!compiled.source.includes(removedSelector), 'removed swap selector still present');
  assert(!baseComponents.some((component) => component.name === 'buyExpectedOut'), 'internal request must quote buy internally');
  assert(!baseComponents.some((component) => component.name === 'sellExpectedOut'), 'internal request must quote sell internally');

  const routedComponents = routedCall.inputs?.[0]?.components || [];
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

  for (const errorName of ['InvalidTaxRoute', 'Unauthorized', 'NoBNBToWithdraw', 'BNBTransferFailed']) {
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
    args: [createBaseTaxRequest()],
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
    args: [createRoutedTaxRequest()],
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
  ];

  for (const testCase of cases) {
    const data = encodeFunctionData({
      abi: compiled.abi,
      functionName: 'simulateTokenTaxesWithRoutes',
      args: [testCase.request],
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

async function validateCompiledRuntimeWithLiveRouteFi(client, compiled, runtimeCode) {
  const buyParams = {
    tokenIn: ZERO_ADDRESS,
    tokenOut: DEPLOYED_TEST_TOKEN,
    amountIn: SAMPLE_AMOUNT,
    amountOut: 0n,
    feeMode: 0,
  };
  const buyQuote = await readLiveQuote(client, buyParams);
  assert(buyQuote.ok && buyQuote.amountOut > 0n && buyQuote.route.legs.length > 0, 'live buy quote unavailable');
  const sellParams = {
    tokenIn: DEPLOYED_TEST_TOKEN,
    tokenOut: ZERO_ADDRESS,
    amountIn: buyQuote.amountOut,
    amountOut: 0n,
    feeMode: 1,
  };
  const sellQuote = await readLiveQuote(client, sellParams);
  assert(sellQuote.ok && sellQuote.route.legs.length > 0, 'live sell quote unavailable');

  const base = {
    ...createBaseTaxRequest(DEPLOYED_TEST_TOKEN),
    transferBps: 0n,
    flags: TAX_SELL,
  };
  const stateOverride = [{ address: TEST_HANDLER, code: runtimeCode, balance: parseEther('0.01') }];
  const internalData = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxes',
    args: [base],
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
    args: [{ base, buyRoute: buyQuote.route, sellRoute: sellQuote.route, buyExpectedOut: buyQuote.amountOut }],
  });
  const routedResult = await expectCustomError(
    client.call({ account: TEST_OWNER, to: TEST_HANDLER, data: routedData, stateOverride }),
    compiled.abi,
    'TaxSimulationResult',
  );
  const routedBits = Number(routedResult.args[0]);
  console.log(`live compiled routed tax result: ${routedResult.args.map(String).join(',')}`);
  assert((routedBits & TAX_BUY) !== 0 && (routedBits & TAX_SELL) !== 0, 'live routed tax stages failed');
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
  const buyQuote = await readLiveQuote(client, buyParams);
  assert(buyQuote.ok && buyQuote.amountOut > 0n && buyQuote.route.legs.length > 0, 'deployed buy quote unavailable');
  console.log(
    `deployed buy route: poolHops=${buyQuote.route.poolHopCount}, hash=${buyQuote.route.routeHash}, legs=${buyQuote.route.legs
      .map((leg) => `${leg.tokenIn}->${leg.tokenOut}:${leg.poolHops}`)
      .join('|')}`,
  );
  const sellParams = {
    tokenIn: DEPLOYED_TEST_TOKEN,
    tokenOut: ZERO_ADDRESS,
    amountIn: buyQuote.amountOut,
    amountOut: 0n,
    feeMode: 1,
  };
  const sellQuote = await readLiveQuote(client, sellParams);
  assert(sellQuote.ok && sellQuote.route.legs.length > 0, 'deployed sell quote unavailable');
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
    args: [base],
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
    args: [{ base, buyRoute: buyQuote.route, sellRoute: sellQuote.route, buyExpectedOut: buyQuote.amountOut }],
  });
  const routedResult = await expectCustomError(
    client.call({ account: owner, to: DEPLOYED_HANDLER, data: routedData }),
    compiled.abi,
    'TaxSimulationResult',
  );
  const routedBits = Number(routedResult.args[0]);
  console.log(`deployed routed tax result: ${routedResult.args.map(String).join(',')}`);
  assert((routedBits & TAX_BUY) !== 0 && (routedBits & TAX_SELL) !== 0, 'deployed routed tax stages failed');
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
  await validateInternalTaxRuntime(client, compiled.handler, runtimeCode, compiled.mocks);
  await validateProvidedTaxRuntime(client, compiled.handler, runtimeCode, compiled.mocks);
  await validateInvalidRoutes(client, compiled.handler, runtimeCode);
  await validateCompiledRuntimeWithLiveRouteFi(client, compiled.handler, runtimeCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
