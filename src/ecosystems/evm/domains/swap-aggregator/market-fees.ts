import { decodeFunctionResult, encodeFunctionData, keccak256, parseAbi, toHex, type Hex } from 'viem';
import type { ReadMulticallItem, ReadMulticallResult } from '../rpc/read-multicall';
import { computeInfinityPoolId, computeV4PoolId } from './pool-address';
import { hasMarketField, MarketField, type Classification, type MarketInfo, type PricePool } from './market-types';

const PONS_V2 = keccak256(toHex('pons-v2'));
export const PONS_HOOK_FEES_ABI = parseAbi([
  'function launches(bytes32) view returns (bool registered,bool memecoinIsCurrency0,address memecoin,address quoteToken,address creator,address buybackCreatorRecipient,address protocolFeeRecipient,uint16 creatorTaxBps,uint16 protocolFeeShareBps,uint16 buybackBurnBps,uint16 hookFeeBps,uint16 maxInternalPriceImpactBps,bool buybackEnabled)',
]);
export const marketFeeScope = (c:Classification):string => {
  const p = c.pool;
  const id = c.executionProtocol === 5 || c.executionProtocol === 6
    ? computeInfinityPoolId({ currency0: p.key.currency0, currency1: p.key.currency1, hooks: p.key.hooks, poolManager: p.manager, fee: p.key.fee, parameters: (p as PricePool).parameters! })
    : computeV4PoolId(p.key);
  return `${p.manager.toLowerCase()}:${id}`;
};
/** GeniusReader already reads official hook terms in the details call. */
export function projectReaderFees(info: MarketInfo): MarketInfo {
  const c = info.classification;
  if (c.platformId !== keccak256(toHex('genius-fun')) || c.executionProtocol !== 5 || c.launchStage !== 3
    || !hasMarketField(c, MarketField.buyTax | MarketField.sellTax) || !(c.pool as PricePool).parameters) return info;
  return { ...info, feeScope: marketFeeScope(c), feeExactOutBasisBps: Number(info.buyTaxBps * 10000n / (10000n + info.buyTaxBps)),
    feeSellExactOutBasisBps: Number(info.sellTaxBps * 10000n / (10000n + info.sellTaxBps)) };
}

/** Supplement the deployed Reader with the registered pool's fee terms.
 * This is a protocol decoder, never a token list. No global defaults or tax guesses.
 */
export function marketFeeRead(c:Classification):ReadMulticallItem | undefined {
  if (c.readStatus !== 1 || !hasMarketField(c, MarketField.market) || c.platformId !== PONS_V2
    || c.launchStage !== 3 || c.executionProtocol !== 3) return;
  return { target: c.pool.key.hooks, allowFailure: true,
    callData: encodeFunctionData({ abi: PONS_HOOK_FEES_ABI, functionName: 'launches', args: [computeV4PoolId(c.pool.key)] }) };
}
export function applyMarketFees(info:MarketInfo, expected:Classification, result:ReadMulticallResult | undefined):MarketInfo {
  const c = info.classification;
  if (!result?.success || !marketFeeRead(c) || marketFeeScope(c) !== marketFeeScope(expected)) return info;
  try {
    const [registered, zero, token, quote, , , , creator, , , protocol] = decodeFunctionResult({
      abi: PONS_HOOK_FEES_ABI, functionName: 'launches', data: result.returnData as Hex,
    });
    if (!registered || token.toLowerCase() !== c.token.toLowerCase() || quote.toLowerCase() !== c.quoteToken.toLowerCase()
      || zero !== (token.toLowerCase() === c.pool.key.currency0.toLowerCase()) || creator + protocol >= 10_000) return info;
    const bps = BigInt(creator + protocol);
    return { ...info, classification: { ...c, validFields: c.validFields | MarketField.buyTax | MarketField.sellTax | MarketField.protocolFee | MarketField.creatorFee },
      buyTaxBps: bps, sellTaxBps: bps, protocolFeeBps: BigInt(protocol), creatorFeeBps: BigInt(creator),
      feeScope: marketFeeScope(c),
      // Exact output adds these fees on input; express the equivalent value loss for valuation.
      feeExactOutBasisBps: Number(bps * 10_000n / (10_000n + bps)),
    };
  } catch { return info; }
}
