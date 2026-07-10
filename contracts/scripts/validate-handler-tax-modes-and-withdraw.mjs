import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  createPublicClient,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  parseEther,
} from 'viem';
import { bsc } from 'viem/chains';

const ROOT = process.cwd();
const CONTRACT_FILE = path.join(ROOT, 'contracts', 'Handler.sol');
const BSC_RPC_URL = process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const QUOTE_ENGINE = '0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0';
const SWAP_EXECUTOR = '0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564';
const TEST_HANDLER = '0xfedcba98765432100123456789abcdef01234567';
const TEST_OWNER = '0x2000000000000000000000000000000000000002';
const TEST_ATTACKER = '0x3000000000000000000000000000000000000003';
const MOCK_TOKEN = '0x4000000000000000000000000000000000000004';
const TEST_REJECTING_OWNER = '0x5000000000000000000000000000000000000005';
const TAX_BUY = 1;
const TAX_SELL = 2;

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
}

contract MockQuoteEngine {
    function quoteBestExactInput(QuoteParams calldata params, uint16) external pure returns (QuoteResult memory result) {
        Leg[] memory legs = new Leg[](1);
        legs[0] = Leg({
            protocolType: 0,
            venueKey: keccak256("HANDLER_TEST"),
            adapter: address(1),
            tokenIn: params.tokenIn,
            tokenOut: params.tokenOut,
            pool: address(2),
            fee: 0,
            adapterData: "",
            poolHops: 1
        });
        result.ok = true;
        result.route = Route({ legs: legs, poolHopCount: 1, routeHash: keccak256("HANDLER_TEST_ROUTE") });
        result.amountIn = params.amountIn;
        result.amountOut = params.amountIn * 1000;
        result.amountOutMin = 1;
        result.candidateCount = 1;
    }
}

abstract contract MockSwapBase {
    error DisabledMode();

    receive() external payable {}

    function _swap(QuoteParams calldata params, address recipient) internal returns (uint256 amountOut) {
        if (params.tokenIn == address(0)) {
            amountOut = params.amountIn * 1000;
            IMockToken(params.tokenOut).mint(recipient, amountOut);
            return amountOut;
        }
        if (params.tokenOut == address(0)) {
            amountOut = params.amountIn / 2000;
            (bool ok,) = payable(recipient).call{ value: amountOut }("");
            require(ok);
            return amountOut;
        }
        revert DisabledMode();
    }
}

contract MockFastSwapExecutor is MockSwapBase {
    function swapBestExactInput(QuoteParams calldata params, uint256, address recipient, uint256)
        external
        payable
        returns (uint256)
    {
        return _swap(params, recipient);
    }

    function swapExactInputWithRoute(QuoteParams calldata, Route calldata, uint256, address, uint256)
        external
        payable
        returns (uint256)
    {
        revert DisabledMode();
    }
}

contract MockFixedSwapExecutor is MockSwapBase {
    function swapBestExactInput(QuoteParams calldata, uint256, address, uint256)
        external
        payable
        returns (uint256)
    {
        revert DisabledMode();
    }

    function swapExactInputWithRoute(
        QuoteParams calldata params,
        Route calldata,
        uint256,
        address recipient,
        uint256
    ) external payable returns (uint256) {
        return _swap(params, recipient);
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
          '*': ['abi', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences'],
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
    handler: result.contracts['contracts/Handler.sol'].Handler,
    mocks: result.contracts['contracts/HandlerValidationMocks.sol'],
  };
}

function findAbiItem(abi, type, name) {
  return abi.find((item) => item.type === type && item.name === name);
}

function validateAbi(compiled) {
  const simulate = findAbiItem(compiled.abi, 'function', 'simulateTokenTaxes');
  assert(simulate, 'simulateTokenTaxes ABI missing');
  const requestComponents = simulate.inputs?.[0]?.components || [];
  const useFastSwap = requestComponents.find((component) => component.name === 'useFastSwap');
  assert(useFastSwap?.type === 'bool', 'TaxSimulationRequest.useFastSwap bool ABI missing');

  const owner = findAbiItem(compiled.abi, 'function', 'owner');
  assert(owner?.stateMutability === 'view', 'owner() view ABI missing');
  assert(owner?.outputs?.length === 1 && owner.outputs[0].type === 'address', 'owner() must return address');

  const withdraw = findAbiItem(compiled.abi, 'function', 'withdrawAllBNB');
  assert(withdraw?.stateMutability === 'nonpayable', 'withdrawAllBNB() nonpayable ABI missing');
  assert(withdraw.inputs?.length === 0 && withdraw.outputs?.length === 0, 'withdrawAllBNB() ABI must have no arguments');

  const event = findAbiItem(compiled.abi, 'event', 'BNBWithdrawn');
  assert(event?.inputs?.[0]?.type === 'address' && event.inputs[0].indexed, 'BNBWithdrawn recipient must be indexed');
  assert(event?.inputs?.[1]?.type === 'uint256', 'BNBWithdrawn amount missing');

  for (const errorName of ['Unauthorized', 'NoBNBToWithdraw', 'BNBTransferFailed']) {
    assert(findAbiItem(compiled.abi, 'error', errorName), `${errorName} custom error missing`);
  }

  console.log('handler ABI: ok');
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

function createTaxRequest(useFastSwap) {
  return {
    buyParams: {
      tokenIn: ZERO_ADDRESS,
      tokenOut: MOCK_TOKEN,
      amountIn: parseEther('0.001'),
      amountOut: 0n,
      feeMode: useFastSwap ? 1 : 0,
    },
    sellParams: {
      tokenIn: MOCK_TOKEN,
      tokenOut: ZERO_ADDRESS,
      amountIn: 0n,
      amountOut: 0n,
      feeMode: 1,
    },
    buyExpectedOut: 0n,
    buyMinOut: 1n,
    sellExpectedOut: 0n,
    sellMinOut: 1n,
    transferBps: 0n,
    transferProbe: ZERO_ADDRESS,
    flags: TAX_SELL,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 3600),
    useFastSwap,
  };
}

async function validateTaxModeRuntime(client, compiled, runtimeCode, mocks, useFastSwap) {
  const data = encodeFunctionData({
    abi: compiled.abi,
    functionName: 'simulateTokenTaxes',
    args: [createTaxRequest(useFastSwap)],
  });
  const decoded = await expectCustomError(
    client.call({
      account: TEST_OWNER,
      to: TEST_HANDLER,
      data,
      gas: 30_000_000n,
      stateOverride: [
        { address: TEST_HANDLER, code: runtimeCode, balance: parseEther('0.01') },
        { address: QUOTE_ENGINE, code: `0x${mocks.MockQuoteEngine.evm.deployedBytecode.object}` },
        {
          address: SWAP_EXECUTOR,
          code: `0x${
            useFastSwap
              ? mocks.MockFastSwapExecutor.evm.deployedBytecode.object
              : mocks.MockFixedSwapExecutor.evm.deployedBytecode.object
          }`,
          balance: parseEther('0.01'),
        },
        { address: MOCK_TOKEN, code: `0x${mocks.MockToken.evm.deployedBytecode.object}` },
      ],
    }),
    compiled.abi,
    'TaxSimulationResult',
  );
  const statusBits = Number(decoded.args[0]);
  assert((statusBits & TAX_BUY) !== 0, `${useFastSwap ? 'fast' : 'normal'} tax buy stage failed`);
  assert((statusBits & TAX_SELL) !== 0, `${useFastSwap ? 'fast' : 'normal'} tax sell stage failed`);
  console.log(`${useFastSwap ? 'fast' : 'normal'} tax mode runtime: ok`);
}

async function main() {
  const compiled = compileContract();
  validateAbi(compiled.handler);
  const runtimeCode = patchImmutableReferences(compiled.handler, TEST_OWNER);
  const client = createPublicClient({ chain: bsc, transport: http(BSC_RPC_URL) });
  await validateWithdrawalRuntime(client, compiled.handler, runtimeCode);
  await validateTaxModeRuntime(client, compiled.handler, runtimeCode, compiled.mocks, true);
  await validateTaxModeRuntime(client, compiled.handler, runtimeCode, compiled.mocks, false);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
