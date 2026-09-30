import { decodeErrorResult, encodeAbiParameters, encodeFunctionData, keccak256, type Address, type ContractFunctionArgs, type Hex } from 'viem';
import { createPublicReadClient } from '../rpc/public-read-client';
import { TAX_SIMULATOR_ABI } from './abi/TaxSimulator';
import { stableHash, type AggregatorRpc } from './client';
import type { TaxSimulatorDeployment } from './tax-simulator-config';
import type { ExecutionPlan } from './types';

export type TaxPathRequest = ContractFunctionArgs<typeof TAX_SIMULATOR_ABI, 'nonpayable', 'simulatePathTax'>[0];
export type TaxTransferRequest = ContractFunctionArgs<typeof TAX_SIMULATOR_ABI, 'nonpayable', 'simulateTransferTax'>[0];
export interface TransferTaxSample { acquired: bigint; sent: bigint; received: bigint; taxBps: number; requestHash: Hex }
export const TAX_PROBE_GAS = 20_000_000n;
export const TAX_RPC_GAS = 22_000_000n;

function revertData(error: unknown): Hex | undefined {
  let current = error;
  for (let depth = 0; depth < 8 && current && typeof current === 'object'; depth++) {
    const value = current as { data?: unknown; cause?: unknown };
    if (typeof value.data === 'string' && /^0x[\da-f]+$/i.test(value.data)) return value.data as Hex;
    current = value.cause;
  }
  return undefined;
}
const transferParameter = TAX_SIMULATOR_ABI.find((entry) => entry.type === 'function' && entry.name === 'simulateTransferTax')!.inputs;
const pathParameter = TAX_SIMULATOR_ABI.find((entry) => entry.type === 'function' && entry.name === 'simulatePathTax')!.inputs;
export function transferRequestHash(request: TaxTransferRequest): Hex { return keccak256(encodeAbiParameters(transferParameter, [request])); }
export function pathRequestHash(request: TaxPathRequest): Hex { return keccak256(encodeAbiParameters(pathParameter, [request])); }

export class TaxSimulatorClient {
  private readonly cache = new Map<string, { at: number; value?: TransferTaxSample }>();
  private readonly pending = new Map<string, Promise<TransferTaxSample | undefined>>();
  constructor(readonly config: TaxSimulatorDeployment, private readonly rpc: Pick<AggregatorRpc, 'call'> = createPublicReadClient(config.chainId)) {}

  private async probe(functionName: 'simulateTransferTax' | 'simulatePathTax', request: TaxTransferRequest | TaxPathRequest, account?: Address) {
    try {
      const data = functionName === 'simulateTransferTax'
        ? encodeFunctionData({ abi: TAX_SIMULATOR_ABI, functionName, args: [request as TaxTransferRequest] })
        : encodeFunctionData({ abi: TAX_SIMULATOR_ABI, functionName, args: [request as TaxPathRequest] });
      await this.rpc.call({ to: this.config.address, data, account, gas: TAX_RPC_GAS, blockTag: 'latest', batch: false });
      // A normal return is not this helper's protocol. Never read it as a successful zero-tax result.
    } catch (error) {
      const data = revertData(error);
      if (data) { try { return decodeErrorResult({ abi: TAX_SIMULATOR_ABI, data }); } catch { /* Unknown revert is unavailable. */ } }
    }
    return undefined;
  }

  /** Small independent sample; not used to authorize a user transaction or change its limits. */
  async path(request: TaxPathRequest, account?: Address) {
    const decoded = await this.probe('simulatePathTax', request, account);
    if (decoded?.errorName !== 'PathTaxResult' || decoded.args[0] !== pathRequestHash(request)) return undefined;
    const result = decoded.args[1], actual = result.actual;
    if (result.expectedInput <= 0n || result.expectedOutput <= 0n || actual.amountOutReceived <= 0n
      || actual.inputRefundReceived > actual.inputDebited || actual.amountInSpent !== actual.inputDebited - actual.inputRefundReceived
      || actual.inputDebited > (request.tokenIn === '0x0000000000000000000000000000000000000000' ? request.funding.nativeAmount : (1n << 256n) - 1n)) return undefined;
    if (request.exactOutput && actual.amountOutReceived < request.amountOut) return undefined;
    const difference = request.exactOutput ? actual.amountInSpent - result.expectedInput : result.expectedOutput - actual.amountOutReceived;
    const basis = request.exactOutput ? result.expectedInput : result.expectedOutput;
    const expectedBps = difference <= 0n ? 0n : (difference * 10000n + basis - 1n) / basis;
    if (result.deductionBps !== expectedBps || expectedBps > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
    return { ...result, deductionBps: Number(result.deductionBps), quoteSide: request.exactOutput ? 'exactOut' as const : 'exactIn' as const };
  }

  async transfer(token: Address, recipient: Address, funding: () => Promise<ExecutionPlan>, ttlMs: number): Promise<TransferTaxSample | undefined> {
    const key = stableHash([this.config, token.toLowerCase(), recipient.toLowerCase()]);
    const cached = this.cache.get(key);
    if (cached && Date.now() >= cached.at && Date.now() - cached.at < ttlMs) return cached.value;
    const active = this.pending.get(key);if (active) return active;
    const task = (async () => {
      let value: TransferTaxSample | undefined;
      try {
        const request: TaxTransferRequest = { token, recipient, funding: { nativeAmount: BigInt(this.config.nativeSampleAmount), plan: await funding() }, gasLimit: TAX_PROBE_GAS };
        const requestHash = transferRequestHash(request), decoded = await this.probe('simulateTransferTax', request, recipient);
        if (decoded?.errorName === 'TransferTaxResult' && decoded.args[0] === requestHash) {
          const result = decoded.args[1];
          const expected = result.sent > result.received && result.sent > 0n
            ? ((result.sent - result.received) * 10000n + result.sent - 1n) / result.sent : 0n;
          if (result.sent > 0n && result.sent === result.acquired / 10n && result.taxBps === expected && expected <= 10000n) {
            value = { ...result, taxBps: Number(result.taxBps), requestHash };
          }
        }
      } catch { /* Funding/quote/RPC failure is unknown, never zero tax. */ }
      this.cache.set(key, { at: Date.now(), value });
      while (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!);
      return value;
    })().finally(() => { if (this.pending.get(key) === task) this.pending.delete(key); });
    this.pending.set(key, task);return task;
  }
}
