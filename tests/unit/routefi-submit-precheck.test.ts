import { describe, expect, it, vi } from 'vitest';
import { prepareRouteFiTransaction } from '../../src/ecosystems/evm/domains/routefi/onchain/submit-precheck';
import type { TxPayload } from '../../src/ecosystems/evm/domains/routefi/types';

const account = '0x1111111111111111111111111111111111111111' as const;
const target = '0x2222222222222222222222222222222222222222' as const;
const tx: TxPayload = { to: target, data: '0x1234', value: '10' };

function fakeClient(estimateError?: Error) {
  return {
    estimateGas: vi.fn(async () => {
      if (estimateError) throw estimateError;
      return 100_001n;
    }),
  };
}

describe('RouteFi submit precheck', () => {
  it('only estimates gas and freezes the configured gas price into the send payload', async () => {
    const client = fakeClient();
    const prepared = await prepareRouteFiTransaction({
      client,
      account,
      tx: { ...tx, gas: '21000', gasLimit: '22000', gasPrice: '1', maxFeePerGas: '2', maxPriorityFeePerGas: '3' },
      gasPriceWei: '50000000',
    });

    expect(client.estimateGas).toHaveBeenCalledOnce();
    expect(client.estimateGas).toHaveBeenCalledWith({
      account,
      to: tx.to,
      data: tx.data,
      value: 10n,
      gasPrice: 50_000_000n,
    });
    expect(prepared).toEqual({ ...tx, gas: '120002', gasPrice: '50000000' });
    expect(prepared).not.toHaveProperty('gasLimit');
    expect(prepared).not.toHaveProperty('maxFeePerGas');
    expect(prepared).not.toHaveProperty('maxPriorityFeePerGas');
  });

  it('rejects a missing or invalid configured gas price before estimation', async () => {
    const client = fakeClient();
    await expect(prepareRouteFiTransaction({ client, account, tx, gasPriceWei: '' }))
      .rejects.toMatchObject({ stage: 'gas-price', message: 'ROUTEFI_GAS_PRICE_UNAVAILABLE' });
    expect(client.estimateGas).not.toHaveBeenCalled();
  });

  it('does not return a sendable payload after estimateGas failure', async () => {
    const client = fakeClient(new Error('cannot estimate'));
    await expect(prepareRouteFiTransaction({ client, account, tx, gasPriceWei: '50000000' }))
      .rejects.toMatchObject({ stage: 'estimate-gas', message: 'ROUTEFI_ESTIMATE_GAS_FAILED' });
  });

  it('retries gas-cap failures through the supplied public RPC fallback', async () => {
    const client = fakeClient(new Error('gas required exceeds allowance (30000000)'));
    const fallbackEstimateGas = vi.fn(async () => 100_001n);

    const prepared = await prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasPriceWei: '50000000',
      fallbackEstimateGas,
    });

    expect(client.estimateGas).toHaveBeenCalledOnce();
    expect(fallbackEstimateGas).toHaveBeenCalledOnce();
    expect(prepared).toEqual({ ...tx, gas: '120002', gasPrice: '50000000' });
  });

  it('retries wallet RLP transaction parsing failures through the public RPC fallback', async () => {
    const client = fakeClient(new Error('rlp: expected input list for types.txdata'));
    const fallbackEstimateGas = vi.fn(async () => 413_361n);

    const prepared = await prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasPriceWei: '25000000000',
      fallbackEstimateGas,
    });

    expect(client.estimateGas).toHaveBeenCalledOnce();
    expect(fallbackEstimateGas).toHaveBeenCalledOnce();
    expect(prepared).toEqual({
      ...tx,
      gas: '496034',
      gasPrice: '25000000000',
    });
  });

  it('does not retry deterministic execution reverts on another RPC', async () => {
    const client = fakeClient(new Error('execution reverted: INSUFFICIENT_OUTPUT'));
    const fallbackEstimateGas = vi.fn(async () => 100_001n);

    await expect(prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasPriceWei: '50000000',
      fallbackEstimateGas,
    })).rejects.toMatchObject({ stage: 'estimate-gas', message: 'ROUTEFI_ESTIMATE_GAS_FAILED' });

    expect(fallbackEstimateGas).not.toHaveBeenCalled();
  });

  it('rechecks a reasonless wallet revert through the public RPC fallback', async () => {
    const client = fakeClient(Object.assign(new Error('execution reverted'), { data: '0x' }));
    const fallbackEstimateGas = vi.fn(async () => 100_001n);

    const prepared = await prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasPriceWei: '50000000',
      fallbackEstimateGas,
    });

    expect(fallbackEstimateGas).toHaveBeenCalledOnce();
    expect(prepared).toEqual({ ...tx, gas: '120002', gasPrice: '50000000' });
  });

  it.each([
    'execution reverted: execution reverted',
    'execution reverted: revert',
    'VM execution error: revert',
  ])('rechecks a generic wallet revert wrapper through the public RPC fallback: %s', async (message) => {
    const client = fakeClient(Object.assign(new Error(message), { data: '0x' }));
    const fallbackEstimateGas = vi.fn(async () => 100_001n);

    const prepared = await prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasPriceWei: '50000000',
      fallbackEstimateGas,
    });

    expect(fallbackEstimateGas).toHaveBeenCalledOnce();
    expect(prepared).toEqual({ ...tx, gas: '120002', gasPrice: '50000000' });
  });

  it('surfaces a specific public RPC revert after a reasonless wallet revert', async () => {
    const client = fakeClient(Object.assign(new Error('execution reverted'), { data: '0x' }));
    const fallbackError = new Error('execution reverted: INSUFFICIENT_OUTPUT');
    const fallbackEstimateGas = vi.fn(async () => { throw fallbackError; });

    await expect(prepareRouteFiTransaction({
      client,
      account,
      tx,
      gasPriceWei: '50000000',
      fallbackEstimateGas,
    })).rejects.toMatchObject({
      stage: 'estimate-gas',
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: fallbackError,
    });
  });

  it('logs structured estimateGas failure details without raw RPC data', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rpcCause = Object.assign(new Error('intrinsic gas too low'), {
      name: 'RpcRequestError',
      code: -32000,
      details: 'execution reverted: intrinsic gas too low',
      data: '0xdeadbeef',
    });
    const estimateError = Object.assign(new Error('Gas estimation failed'), {
      name: 'EstimateGasExecutionError',
      shortMessage: 'Gas estimation failed.',
      cause: rpcCause,
      data: '0xfeedface',
    });
    const client = fakeClient(estimateError);

    await expect(prepareRouteFiTransaction({ client, account, tx, gasPriceWei: '50000000' }))
      .rejects.toMatchObject({ stage: 'estimate-gas' });

    expect(errorLog).toHaveBeenCalledWith(
      '[w-debug:routefi-submit]',
      'estimate-gas:error',
      expect.objectContaining({
        method: 'eth_estimateGas',
        account,
        to: tx.to,
        selector: tx.data,
        valueWei: '10',
        gasPriceWei: '50000000',
      }),
    );
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('0xdeadbeef');
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('0xfeedface');
    errorLog.mockRestore();
  });
});
