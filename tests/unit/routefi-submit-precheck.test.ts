import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  assertRouteFiInputFunding,
  prepareRouteFiTransaction,
} from '../../src/ecosystems/evm/domains/routefi/onchain/submit-precheck';
import type { Token, TxPayload } from '../../src/ecosystems/evm/domains/routefi/types';
import { clearAllowanceReadinessCache } from '../../src/ecosystems/evm/domains/wallet/allowance-readiness';
import { clearBalanceReadinessCache } from '../../src/ecosystems/evm/domains/wallet/balance-readiness';

const account = '0x1111111111111111111111111111111111111111' as const;
const spender = '0x2222222222222222222222222222222222222222' as const;
const tokenAddress = '0x3333333333333333333333333333333333333333' as const;

const token: Token = { chainId: 56, address: tokenAddress, symbol: 'USDT', decimals: 18 };
const native: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const tx: TxPayload = { to: spender, data: '0x1234', value: '10' };

function fakeClient(input: {
  tokenBalance?: bigint;
  allowance?: bigint;
  nativeBalance?: bigint;
  estimatedGas?: bigint;
  gasPrice?: bigint;
  callError?: Error;
  estimateError?: Error;
} = {}) {
  const order: string[] = [];
  const client = {
    readContract: vi.fn(async ({ functionName }: { functionName: string }) => {
      order.push(functionName === 'balanceOf' ? 'balance' : 'allowance');
      return functionName === 'balanceOf' ? (input.tokenBalance ?? 1_000n) : (input.allowance ?? 1_000n);
    }),
    call: vi.fn(async () => {
      order.push('call');
      if (input.callError) throw input.callError;
      return { data: '0x' };
    }),
    estimateGas: vi.fn(async () => {
      order.push('estimateGas');
      if (input.estimateError) throw input.estimateError;
      return input.estimatedGas ?? 100_001n;
    }),
    getBalance: vi.fn(async () => {
      order.push('nativeBalance');
      return input.nativeBalance ?? 10n ** 18n;
    }),
    getGasPrice: vi.fn(async () => input.gasPrice ?? 50_000_000n),
  };
  return { client, order };
}

describe('RouteFi submit precheck', () => {
  afterEach(() => {
    clearAllowanceReadinessCache();
    clearBalanceReadinessCache();
    vi.restoreAllMocks();
  });

  it('reads fresh ERC20 balance and allowance before swap simulation', async () => {
    const { client, order } = fakeClient();
    await prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasOverrides: { gasPrice: '50000000' },
      funding: { token, requiredInput: 100n, spender, requireAllowance: true },
    });
    expect(order).toEqual(['balance', 'allowance', 'call', 'estimateGas', 'nativeBalance']);
  });

  it('can check input funding without requiring allowance for an atomic approve+swap batch', async () => {
    const { client, order } = fakeClient({ allowance: 0n });
    await assertRouteFiInputFunding({ client, account, token, requiredInput: 100n, spender, requireAllowance: false });
    expect(order).toEqual(['balance']);
  });

  it('rejects insufficient ERC20 balance before call or estimateGas', async () => {
    const { client } = fakeClient({ tokenBalance: 99n });
    await expect(prepareRouteFiTransaction({
      client,
      account,
      tx,
      funding: { token, requiredInput: 100n, spender, requireAllowance: true },
    })).rejects.toMatchObject({ stage: 'balance' });
    expect(client.call).not.toHaveBeenCalled();
    expect(client.estimateGas).not.toHaveBeenCalled();
  });

  it('rejects changed allowance before call or estimateGas', async () => {
    const { client } = fakeClient({ allowance: 99n });
    await expect(prepareRouteFiTransaction({
      client,
      account,
      tx,
      funding: { token, requiredInput: 100n, spender, requireAllowance: true },
    })).rejects.toMatchObject({ stage: 'allowance' });
    expect(client.call).not.toHaveBeenCalled();
  });

  it('omits gas and fee fields from eth_call while freezing gasPrice for estimate and send', async () => {
    const { client } = fakeClient();
    const prepared = await prepareRouteFiTransaction({
      client,
      account,
      tx: { ...tx, gas: '21000', gasPrice: '1', maxFeePerGas: '2', maxPriorityFeePerGas: '3' },
      gasOverrides: { gasPrice: '50000000' },
    });
    expect(client.call).toHaveBeenCalledWith({ account, to: tx.to, data: tx.data, value: 10n });
    expect(client.estimateGas).toHaveBeenCalledWith({ account, to: tx.to, data: tx.data, value: 10n, gasPrice: 50_000_000n });
    expect(prepared).toMatchObject({ gas: '120002', gasPrice: '50000000' });
    expect(prepared).not.toHaveProperty('maxFeePerGas');
    expect(prepared).not.toHaveProperty('maxPriorityFeePerGas');
  });

  it('uses the queried node gas price when Default has no resolved override', async () => {
    const { client } = fakeClient({ gasPrice: 60_000_000n });
    const prepared = await prepareRouteFiTransaction({ client, account, tx });
    expect(client.getGasPrice).toHaveBeenCalledOnce();
    expect(prepared.gasPrice).toBe('60000000');
  });

  it('does not bypass gas estimation after funding and static call checks', async () => {
    const { client, order } = fakeClient({ estimateError: new Error('wallet RPC cannot estimate swap') });
    await expect(prepareRouteFiTransaction({
      client,
      account,
      tx: { ...tx, gas: '21000', gasLimit: '22000', gasPrice: '1' },
      gasOverrides: { gasPrice: '50000000' },
      funding: { token, requiredInput: 100n, spender, requireAllowance: true },
    })).rejects.toMatchObject({ stage: 'estimate-gas' });

    expect(order).toEqual(['balance', 'allowance', 'call', 'estimateGas']);
    expect(client.estimateGas).toHaveBeenCalledOnce();
    expect(client.getBalance).not.toHaveBeenCalled();
    expect(client.getGasPrice).not.toHaveBeenCalled();
  });

  it('checks native value plus buffered gas cost using the selected gas price', async () => {
    const required = 10n + 120_002n * 50_000_000n;
    const { client } = fakeClient({ nativeBalance: required - 1n });
    await expect(prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasOverrides: { gasPrice: '50000000' },
      funding: { token: native, requiredInput: 10n, spender, requireAllowance: false },
    })).rejects.toMatchObject({ stage: 'gas-funding' });
  });

  it('checks native gas funding for an ERC20 swap', async () => {
    const { client } = fakeClient({ nativeBalance: 120_002n * 50_000_000n - 1n });
    await expect(prepareRouteFiTransaction({
      client,
      account,
      tx: { ...tx, value: undefined },
      gasOverrides: { gasPrice: '50000000' },
      funding: { token, requiredInput: 100n, spender, requireAllowance: true },
    })).rejects.toMatchObject({ stage: 'gas-funding' });
  });

  it('does not estimate after static call failure', async () => {
    const { client } = fakeClient({ callError: new Error('reverted') });
    await expect(prepareRouteFiTransaction({ client, account, tx })).rejects.toMatchObject({ stage: 'static-call' });
    expect(client.estimateGas).not.toHaveBeenCalled();
  });

  it('does not return a sendable payload after estimateGas failure', async () => {
    const { client } = fakeClient({ estimateError: new Error('cannot estimate') });
    await expect(prepareRouteFiTransaction({ client, account, tx })).rejects.toMatchObject({ stage: 'estimate-gas' });
  });

  it('logs structured estimateGas failure details without raw RPC data', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rpcCause = Object.assign(new Error('intrinsic gas too low: gas 21000, minimum needed 22772'), {
      name: 'RpcRequestError',
      code: -32000,
      details: 'execution reverted: intrinsic gas too low',
      data: '0xdeadbeef',
    });
    const estimateError = Object.assign(new Error('Gas estimation failed'), {
      name: 'EstimateGasExecutionError',
      shortMessage: 'Gas estimation failed.',
      details: 'intrinsic gas too low: gas 21000, minimum needed 22772',
      cause: rpcCause,
      data: '0xfeedface',
    });
    const { client } = fakeClient({ estimateError });

    await expect(prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasOverrides: { gasPrice: '50000000' },
    })).rejects.toMatchObject({ stage: 'estimate-gas' });

    expect(errorLog).toHaveBeenCalledWith(
      '[w-debug:routefi-submit]',
      'estimate-gas:error',
      {
        method: 'eth_estimateGas',
        account,
        to: tx.to,
        selector: tx.data,
        valueWei: '10',
        gasPriceWei: '50000000',
        error: {
          name: 'EstimateGasExecutionError',
          message: 'Gas estimation failed',
          shortMessage: 'Gas estimation failed.',
          details: 'intrinsic gas too low: gas 21000, minimum needed 22772',
          cause: {
            name: 'RpcRequestError',
            message: 'intrinsic gas too low: gas 21000, minimum needed 22772',
            details: 'execution reverted: intrinsic gas too low',
            code: -32000,
          },
        },
      },
    );
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('0xdeadbeef');
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('0xfeedface');
  });
});
