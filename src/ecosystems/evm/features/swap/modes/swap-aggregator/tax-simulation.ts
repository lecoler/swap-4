import { formatUnits, type Address } from 'viem';
import { getChain, ZERO_ADDRESS } from '../../../../config/chains';
import { getSwapRefreshIntervalMs } from '../../../../config/quote-lifetime';
import { getTaxSimulatorDeployment } from '../../../../domains/swap-aggregator/tax-simulator-config';
import { TaxSimulatorClient, TAX_PROBE_GAS } from '../../../../domains/swap-aggregator/tax-simulator-client';
import { isAggregatorQuote, type AggregatorDeployment, type ExecutionPlan, type RawAggregatorQuote } from '../../../../domains/swap-aggregator/types';
import type { TaxSimulatorDeployment } from '../../../../domains/swap-aggregator/tax-simulator-config';
import { planStructure, stableHash } from '../../../../domains/swap-aggregator/client';
import type { TradeTaxEvidence } from '../../../../domains/trading/tax-evidence';
import type { Token } from '../../../../domains/trading/types';
import { createAggregatorModeQuoteSource } from './quote-source';
import { checkAborted } from '../../../../../../shared/async/abort';

const clients = new Map<string, TaxSimulatorClient>();
const fundingCache = new Map<string, { at: number; plan?: ExecutionPlan }>();
const fundingPending = new Map<string, Promise<ExecutionPlan>>();
const pathCache = new Map<string, { at: number; value?: TradeTaxEvidence }>();
const pathPending = new Map<string, Promise<TradeTaxEvidence | undefined>>();
let fundingSource: ReturnType<typeof createAggregatorModeQuoteSource> | undefined;
const EMPTY_PLAN: ExecutionPlan = { feeNode: (1n << 256n) - 1n, segments: [] };

function clientFor(config: TaxSimulatorDeployment): TaxSimulatorClient {
  const key = stableHash(config);
  let client = clients.get(key);
  if (!client) { client = new TaxSimulatorClient(config);clients.set(key, client); }
  return client;
}

async function prepareFunding(deployment: AggregatorDeployment, config: TaxSimulatorDeployment, token: Token): Promise<ExecutionPlan> {
  if (token.address.toLowerCase() === ZERO_ADDRESS) return EMPTY_PLAN;
  const chain = getChain(config.chainId), wrapped = chain.wrappedNative?.address;
  if (wrapped?.toLowerCase() === token.address.toLowerCase()) {
    return { ...EMPTY_PLAN, segments: [{ fundingAmount: 0n, amountInMax: 0n, amountOut: 0n,
      segment: { adapter: ZERO_ADDRESS, params: { tokens: [ZERO_ADDRESS, wrapped], hopData: ['0x'], recipient: config.address, context: '0x' } } }] };
  }
  const key = stableHash([config, deployment.revision, token.address.toLowerCase()]);
  const cached = fundingCache.get(key), ttl = getSwapRefreshIntervalMs(config.chainId, 'dynamicTax');
  if (cached && Date.now() >= cached.at && Date.now() - cached.at < ttl) {
    if (!cached.plan) throw new Error('TAX_FUNDING_UNAVAILABLE');
    return cached.plan;
  }
  const active = fundingPending.get(key);if (active) return active;
  const task = (async () => {
    let plan: ExecutionPlan | undefined;
    try {
      fundingSource ??= createAggregatorModeQuoteSource();
      const quote = await fundingSource.quote({ chainId: config.chainId, account: config.address,
        inputToken: { chainId: config.chainId, address: ZERO_ADDRESS, ...chain.nativeCurrency }, outputToken: token,
        payAmount: formatUnits(BigInt(config.nativeSampleAmount), chain.nativeCurrency.decimals), receiveAmount: '',
        quoteSide: 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT',
      }, { requestKey: `tax-funding:${key}` });
      if (!isAggregatorQuote(quote.raw) || quote.raw.deployment.revision !== deployment.revision) throw new Error('TAX_FUNDING_DEPLOYMENT_CHANGED');
      plan = quote.raw.quote.plan;
      return plan;
    } finally {
      fundingCache.set(key, { at: Date.now(), plan });
      while (fundingCache.size > 128) fundingCache.delete(fundingCache.keys().next().value!);
    }
  })().finally(() => fundingPending.delete(key));
  fundingPending.set(key, task);return task;
}

/** Path base tax is an output-deduction sample even when the user edits the EO box.
 * It keeps that quote's directed route; actual-account EO cost remains a separate measurement.
 */
export async function probeAggregatorPathTax(raw: RawAggregatorQuote, signal: AbortSignal): Promise<TradeTaxEvidence | undefined> {
  checkAborted(signal);
  const config = getTaxSimulatorDeployment(raw.deployment);
  if (!config || raw.context.inputToken.chainId !== config.chainId || raw.context.outputToken.chainId !== config.chainId) return undefined;
  // Account/amount-specific compensation must not hide the sample's uncompensated deduction.
  const structure = planStructure(raw.quote.plan);
  const plan = { ...structure, segments: structure.segments.map((step) => ({ ...step,
    segment: { ...step.segment, params: { ...step.segment.params, context: '0x' as const } } })) };
  const key = stableHash([config, raw.deployment.revision, raw.context.account?.toLowerCase(), raw.context.quoteSide, plan]);
  const ttl = getSwapRefreshIntervalMs(config.chainId, 'dynamicTax'), cached = pathCache.get(key);
  if (cached && Date.now() >= cached.at && Date.now() - cached.at < ttl) return cached.value;
  let task = pathPending.get(key);
  if (!task) {
    task = (async () => {
      let value: TradeTaxEvidence | undefined;
      try {
        const funding = await prepareFunding(raw.deployment, config, raw.context.inputToken);
        const result = await clientFor(config).path({ tokenIn: raw.request.tokenIn, tokenOut: raw.request.tokenOut,
          funding: { nativeAmount: BigInt(config.nativeSampleAmount), plan: funding }, plan, exactOutput: false, amountOut: 0n, gasLimit: TAX_PROBE_GAS }, raw.context.account);
        if (result?.quoteSide === 'exactIn' && result.deductionBps <= 10000) value = { source: 'path-simulation', bps: result.deductionBps };
      } catch { /* Failed samples remain unknown and do not affect the executable quote. */ }
      pathCache.set(key, { at: Date.now(), value });
      while (pathCache.size > 128) pathCache.delete(pathCache.keys().next().value!);
      return value;
    })().finally(() => pathPending.delete(key));
    pathPending.set(key, task);
  }
  const result = await task;checkAborted(signal);return result;
}

/** Only invoked by the public, expanded tax-details lifecycle. Never waits on the main quote. */
export async function probeAggregatorTransferTax(deployment: AggregatorDeployment, token: Token, account: Address): Promise<number | undefined> {
  const config = getTaxSimulatorDeployment(deployment);
  if (!config || token.chainId !== config.chainId || token.address.toLowerCase() === ZERO_ADDRESS) return undefined;
  // Client single-flight includes funding preparation, so concurrent/repeated expansion cannot repeat discovery.
  const result = await clientFor(config).transfer(token.address, account, () => prepareFunding(deployment, config, token),
    getSwapRefreshIntervalMs(config.chainId, 'dynamicTax'));
  return result?.taxBps;
}
