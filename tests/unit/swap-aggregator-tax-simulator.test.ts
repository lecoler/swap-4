import { describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeErrorResult, type Address, type Hex } from 'viem';
import { TaxSimulatorClient, TAX_RPC_GAS, pathRequestHash, transferRequestHash, type TaxPathRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-client';
import { TAX_SIMULATOR_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/TaxSimulator';
import type { TaxSimulatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-config';
import type { ExecutionPlan } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const config: TaxSimulatorDeployment = { chainId: 4663, revision: 'tax-test', address: addr(1), executor: addr(2), quoter: addr(3), nativeSampleAmount: '1000' };
const plan: ExecutionPlan = { feeNode: 0n, segments: [{ fundingAmount: 0n, amountInMax: 0n, amountOut: 0n,
  segment: { adapter: addr(4), params: { tokens: [addr(0), addr(5)], recipient: config.address, hopData: ['0x'], context: '0x' } } }] };

function fixture() {
  const call = vi.fn(async (input): Promise<{ data: Hex | undefined }> => {
    const decoded = decodeFunctionData({ abi: TAX_SIMULATOR_ABI, data: input.data });
    if (decoded.functionName !== 'simulateTransferTax') throw new Error('unexpected method');
    throw { cause: { data: encodeErrorResult({ abi: TAX_SIMULATOR_ABI, errorName: 'TransferTaxResult', args: [transferRequestHash(decoded.args[0]),
      { acquired: 1000n, sent: 100n, received: 97n, taxBps: 300n }] }) } };
  });
  return { call, client: new TaxSimulatorClient(config, { call }), funding: vi.fn(async () => plan) };
}
describe('independent aggregator tax helper', () => {
  it('batches concurrent interest through one funding preparation and one bounded eth_call, retaining zero/positive samples', async () => {
    const { client, call, funding } = fixture();
    const results = await Promise.all([client.transfer(addr(5), addr(6), funding, 15000), client.transfer(addr(5), addr(6), funding, 15000)]);
    expect(results[0]).toMatchObject({ taxBps: 300, sent: 100n, received: 97n });
    expect(results[0]).toEqual(results[1]);
    await client.transfer(addr(5), addr(6), funding, 15000);
    expect(call).toHaveBeenCalledOnce();expect(funding).toHaveBeenCalledOnce();
    expect(call.mock.calls[0][0]).toMatchObject({ to: config.address, gas: TAX_RPC_GAS, batch: false, account: addr(6) });
  });
  it('isolates recipients and retries only after expiry, including unavailable funding', async () => {
    const { client, call, funding } = fixture();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100000);
    try {
      await client.transfer(addr(5), addr(6), funding, 15000);
      await client.transfer(addr(5), addr(7), funding, 15000);
      expect(call).toHaveBeenCalledTimes(2);
      clock.mockReturnValue(115001);
      await client.transfer(addr(5), addr(6), funding, 15000);
      expect(call).toHaveBeenCalledTimes(3);
      funding.mockRejectedValueOnce(new Error('no funding path'));
      expect(await client.transfer(addr(8), addr(6), funding, 15000)).toBeUndefined();
      expect(await client.transfer(addr(8), addr(6), funding, 15000)).toBeUndefined();
      expect(funding).toHaveBeenCalledTimes(4);
      expect(call).toHaveBeenCalledTimes(3);
    } finally { clock.mockRestore(); }
  });
  it.each(['return', 'oog', 'wrong-request', 'wrong-tax'])('does not turn %s into valid tax evidence', async (kind) => {
    const { client, call, funding } = fixture();
    call.mockImplementationOnce(async (input) => {
      if (kind === 'return') return { data: '0x' };
      if (kind === 'oog') throw new Error('out of gas');
      const decoded = decodeFunctionData({ abi: TAX_SIMULATOR_ABI, data: input.data });
      if (decoded.functionName !== 'simulateTransferTax') throw new Error('unexpected method');
      throw { data: encodeErrorResult({ abi: TAX_SIMULATOR_ABI, errorName: 'TransferTaxResult', args: [kind === 'wrong-request'
        ? `0x${'00'.repeat(32)}` : transferRequestHash(decoded.args[0]), { acquired: 1000n, sent: 100n, received: 97n, taxBps: kind === 'wrong-tax' ? 0n : 300n }] }) };
    });
    expect(await client.transfer(addr(5), addr(6), funding, 15000)).toBeUndefined();
  });
  it('distinguishes valid zero transfer tax from an unavailable measurement', async () => {
    const { client, call, funding } = fixture();
    call.mockImplementationOnce(async (input) => {
      const decoded = decodeFunctionData({ abi: TAX_SIMULATOR_ABI, data: input.data });
      if (decoded.functionName !== 'simulateTransferTax') throw new Error('unexpected method');
      throw { data: encodeErrorResult({ abi: TAX_SIMULATOR_ABI, errorName: 'TransferTaxResult', args: [transferRequestHash(decoded.args[0]),
        { acquired: 1000n, sent: 100n, received: 100n, taxBps: 0n }] }) };
    });
    expect((await client.transfer(addr(5), addr(6), funding, 15000))?.taxBps).toBe(0);
  });
  it.each([false, true])('keeps independent path direction %s and actual refund accounting', async (exactOutput) => {
    const { client, call } = fixture();
    const request: TaxPathRequest = { tokenIn: addr(0), tokenOut: addr(5), funding: { nativeAmount: 1000n, plan: { segments: [], feeNode: 0n } },
      plan, exactOutput, amountOut: exactOutput ? 900n : 0n, gasLimit: 20000000n };
    const actual = { inputDebited: 1000n, inputRefundReceived: exactOutput ? 50n : 0n, amountInSpent: exactOutput ? 950n : 1000n,
      amountOutReceived: 900n, feeToken: addr(0), feeReceived: 8n, refunds: exactOutput ? [{ token: addr(0), amount: 50n }] : [] };
    call.mockImplementationOnce(async () => {
 throw { data: encodeErrorResult({ abi: TAX_SIMULATOR_ABI, errorName: 'PathTaxResult',
      args: [pathRequestHash(request), { expectedInput: exactOutput ? 900n : 1000n, expectedOutput: exactOutput ? 900n : 1000n,
        deductionBps: exactOutput ? 556n : 1000n, actual }] }) };
});
    const measured = await client.path(request);
    expect(measured?.quoteSide).toBe(exactOutput ? 'exactOut' : 'exactIn');
    expect(measured?.deductionBps).toBe(exactOutput ? 556 : 1000);
    expect(measured?.actual.inputRefundReceived).toBe(exactOutput ? 50n : 0n);
  });
});
