import { decodeAbiParameters, encodeAbiParameters, keccak256, parseAbi, parseAbiParameters, toHex, type Address, type Hex } from 'viem';
import { getSwapRefreshIntervalMs } from '../../config/quote-lifetime';
import { createContractErrorDecoder } from '../trading/contract-error';
import type { AggregatorDeployment, ExecutionPlan } from './types';

export const TRANSFER_OBSERVATION_ABI = parseAbi(['error TransferAmountMismatch(address adapter, bytes32 segmentId, uint8 boundary, uint256 hop, address token, uint256 sent, uint256 received)']);
const LOSS = parseAbiParameters('(uint16 fundingBps,uint16[] outputBps,uint16[] paymentBps)');
const SEGMENT = parseAbiParameters('address[],bytes[]');
export interface ObservationScope { deployment: AggregatorDeployment; account?: Address; recipient: Address; amount: bigint }
const observations = new Map<string, { expiresAt: number; contexts: Map<string, Hex> }>();
const hash = (value: unknown) => keccak256(toHex(JSON.stringify(value, (_k, v) => typeof v === 'bigint' ? v.toString() : v)));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const curve = (adapter:Address, scope:ObservationScope) => [scope.deployment.contracts.PonsV2CurveAdapter, scope.deployment.contracts.FlapCurveAdapter,
  scope.deployment.contracts.FourMemeCurveAdapter, scope.deployment.contracts.OpenFourCurveAdapter, scope.deployment.contracts.CheeseCurveAdapter].some((a) => a && same(a, adapter));
const supported = (adapter: Address, scope: ObservationScope) => curve(adapter, scope) || [scope.deployment.contracts.UniswapV2Adapter, scope.deployment.contracts.UniswapV3Adapter,
  scope.deployment.contracts.PancakeV2Adapter, scope.deployment.contracts.PancakeV3Adapter, scope.deployment.contracts.FstSwapV2Adapter].some((a) => a && same(a, adapter));
const segmentId = (s: ExecutionPlan['segments'][number]) => keccak256(encodeAbiParameters(SEGMENT, [s.segment.params.tokens, s.segment.params.hopData]));
const stepKey = (s: ExecutionPlan['segments'][number]) => hash([s.segment.adapter.toLowerCase(), segmentId(s), s.segment.params.recipient.toLowerCase()]);
function identity(plan: ExecutionPlan, scope: ObservationScope) {
  const shape = (items: ExecutionPlan['segments']) => items.map(({ segment }) => ({ ...segment, params: { ...segment.params,
    context: supported(segment.adapter, scope) ? '0x' : segment.params.context } }));
  return hash([scope.deployment, scope.account?.toLowerCase(), scope.recipient.toLowerCase(), scope.amount, plan.feeNode, shape(plan.segments)]);
}

/** Short-lived, amount/account/recipient/route-specific hints; never persisted as token tax rates. */
export function applyTransferObservations(plan: ExecutionPlan, scope: ObservationScope): ExecutionPlan {
  const key = identity(plan, scope), entry = observations.get(key);
  if (!entry || entry.expiresAt <= Date.now()) { observations.delete(key); return plan; }
  let changed = false;
  const update = (items: ExecutionPlan['segments']) => items.map((step) => {
    const context = entry.contexts.get(stepKey(step));
    if (!context || context === step.segment.params.context) return step;
    changed = true;
    return { ...step, segment: { ...step.segment, params: { ...step.segment.params, context } } };
  });
  const segments = update(plan.segments);
  return changed ? { ...plan, segments } : plan;
}

/** A revert observation only prepares the next quote. A successful complete EO simulation remains mandatory. */
export function observeTransferMismatch(error: unknown, plan: ExecutionPlan, scope: ObservationScope): ExecutionPlan | undefined {
  let observation: readonly unknown[] | undefined;
  createContractErrorDecoder({ abi: TRANSFER_OBSERVATION_ABI, messages: {}, codes: {}, resolveDecoded: (name, args) => {
    if (name !== 'TransferAmountMismatch' || !args) return;
    observation = args;
    return { code: name, message: name };
  } }).resolve(error);
  if (!observation || !scope.account) return;
  const [adapter, id, boundary, hopValue, token, sent, received] = observation as readonly [Address, Hex, number, bigint, Address, bigint, bigint];
  if (!supported(adapter, scope) || sent <= 0n || received <= 0n || received >= sent || hopValue > BigInt(Number.MAX_SAFE_INTEGER)) return;
  const hop = Number(hopValue);
  const step = plan.segments.find((s) => same(s.segment.adapter, adapter) && segmentId(s) === id);
  if (!step || hop >= step.segment.params.hopData.length) return;
  const v2 = [scope.deployment.contracts.UniswapV2Adapter, scope.deployment.contracts.PancakeV2Adapter, scope.deployment.contracts.FstSwapV2Adapter].some((a) => a && same(adapter, a));
  if (!(boundary === 1 || ((v2 || curve(adapter, scope)) && boundary === 0 && hop === 0) || (!v2 && !curve(adapter, scope) && boundary === 2 && hop === 0))) return;
  if (!same(token, step.segment.params.tokens[boundary === 1 ? hop + 1 : hop])) return;
  const count = step.segment.params.hopData.length;
  const loss = step.segment.params.context === '0x' ? { fundingBps: 0, outputBps: Array<number>(count).fill(0), paymentBps: Array<number>(count).fill(0) }
    : decodeAbiParameters(LOSS, step.segment.params.context)[0];
  const bps = Number(((sent - received) * 10000n + sent - 1n) / sent);
  const previous = boundary === 0 ? loss.fundingBps : boundary === 1 ? loss.outputBps[hop] : loss.paymentBps[hop];
  if (bps >= 10000 || bps <= previous || loss.outputBps.length !== count || loss.paymentBps.length !== count) return;
  const next = { ...loss, outputBps: [...loss.outputBps], paymentBps: [...loss.paymentBps] };
  if (boundary === 0) next.fundingBps = bps;
  else if (boundary === 1) next.outputBps[hop] = bps;
  else next.paymentBps[hop] = bps;
  const key = identity(plan, scope);
  const existing = observations.get(key);
  const contexts = existing && existing.expiresAt > Date.now() ? new Map(existing.contexts) : new Map<string, Hex>();
  contexts.set(stepKey(step), encodeAbiParameters(LOSS, [next]));
  observations.delete(key);
  observations.set(key, { contexts, expiresAt: Date.now() + getSwapRefreshIntervalMs(scope.deployment.chainId, 'dynamicTax') });
  while (observations.size > 48) observations.delete(observations.keys().next().value!);
  return applyTransferObservations(plan, scope);
}

export function clearTransferObservationsForTests() { observations.clear(); }
