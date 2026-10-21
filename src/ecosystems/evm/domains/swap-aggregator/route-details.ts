import { decodeAbiParameters, encodeAbiParameters, keccak256, parseAbiParameters } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { getChain } from '../../config/chains';
import type { AdvancedRouteDetails, AdvancedRouteLeg } from '../trading/advanced-route-details';
import type { AggregatorDeployment, RouteQuote } from './types';
import { INFINITY_HOP, computeInfinityPoolId } from './pool-address';
import { METRIC_HOP } from './metric';

const V4_KEY = parseAbiParameters('(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)');
const V4_HOP = parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)');

export function aggregatorRoutePresentation(quote: RouteQuote, deployment: AggregatorDeployment, routeHash: `0x${string}`, wrappedNative: `0x${string}`) {
  const chain = getChain(deployment.chainId);
  const nativeWrapLabel = chain.wrappedNative ? `${chain.nativeCurrency.symbol}/${chain.wrappedNative.symbol}` : chain.nativeCurrency.symbol;
  const legs: AdvancedRouteLeg[] = [];
  const allTokens = quote.plan.segments.flatMap((s, i) => i === 0 ? [...s.segment.params.tokens] : s.segment.params.tokens.slice(1));
  const protocols: string[] = [];
  quote.plan.segments.forEach(({ segment }, segmentIndex) => {
    const address = segment.adapter.toLowerCase();
    const metadata = deployment.adapterMetadata?.[address];
    const metric = address === deployment.metric?.adapter.toLowerCase();
    const pc2 = address === deployment.contracts.PancakeV2Adapter?.toLowerCase(), pc3 = address === deployment.contracts.PancakeV3Adapter?.toLowerCase();
    const fst = address === deployment.contracts.FstSwapV2Adapter?.toLowerCase();
    const cl = address === deployment.contracts.InfinityCLAdapter?.toLowerCase(), bin = address === deployment.contracts.InfinityBinAdapter?.toLowerCase();
    const protocol = metadata?.protocolType ?? (cl ? 5 : bin ? 6 : pc2 || fst ? 2 : pc3 ? 3 : address === ZERO_ADDRESS ? 0 : address === deployment.contracts.UniswapV2Adapter.toLowerCase() ? 2
      : address === deployment.contracts.UniswapV3Adapter?.toLowerCase() ? 3 : address === deployment.contracts.UniswapV4Adapter?.toLowerCase() ? 4 : -1);
    const label = metric ? 'Metric' : metadata?.label ?? (cl ? 'PancakeSwap Infinity CL' : bin ? 'PancakeSwap Infinity Bin' : fst ? 'FstSwap V2' : pc2 || pc3 ? `PancakeSwap V${protocol}`
      : protocol === 0 ? nativeWrapLabel : protocol > 0 ? `Uniswap V${protocol}` : 'Swap');
    segment.params.hopData.forEach((data, i) => {
      const leg: AdvancedRouteLeg = { index: legs.length, protocolType: protocol, protocolLabel: label, adapter: segment.adapter,
        tokenIn: segment.params.tokens[i], tokenOut: segment.params.tokens[i + 1], poolHops: protocol === 0 ? 0 : 1, decodeStatus: 'none' };
      try {
        if (metric) { const [hop] = decodeAbiParameters(METRIC_HOP, data);leg.poolAddress = hop.pool;leg.decodeStatus = 'ok'; }
        if (protocol === 2) { [leg.poolAddress] = decodeAbiParameters(parseAbiParameters('address'), data); leg.fee = metadata?.fee ?? (pc2 ? 2500 : 3000); }
        if (protocol === 3) [leg.poolAddress, leg.fee] = decodeAbiParameters(parseAbiParameters('address,uint24'), data);
        if (protocol === 4) {
          const [{ key }] = decodeAbiParameters(V4_HOP, data);
          leg.poolId = keccak256(encodeAbiParameters(V4_KEY, [key]));
          leg.fee = key.fee === 0x800000 ? '0x800000' : key.fee;
          leg.decoded = { ...key, zeroForOne: leg.tokenIn.toLowerCase() === key.currency0.toLowerCase() };
        }
        if (cl || bin) {
          const [{ key }] = decodeAbiParameters(INFINITY_HOP, data);
          leg.poolId = computeInfinityPoolId(key);leg.fee = key.fee === 0x800000 ? '0x800000' : key.fee;
          leg.decoded = { currency0: key.currency0, currency1: key.currency1, hooks: key.hooks,
            tickSpacing: Number(BigInt(key.parameters) >> 16n & 0xffffffn), zeroForOne: leg.tokenIn.toLowerCase() === key.currency0.toLowerCase() };
        }
        if (protocol > 0) leg.decodeStatus = 'ok';
      } catch { leg.decodeStatus = 'error'; }
      const before = quote.plan.feeNode === 0n && segmentIndex === 0 && i === 0;
      const after = quote.plan.feeNode === BigInt(segmentIndex + 1) && i === segment.params.hopData.length - 1;
      if (quote.feeAmount > 0n && (before || after)) leg.serviceFee = { token: quote.feeToken, amount: quote.feeAmount.toString(), before };
      legs.push(leg); if (protocol !== 0) protocols.push(label);
    });
  });
  // Display aliases only: actual plan, pool keys, endpoints and advanced details stay intact.
  const path = allTokens.map((token, i) => i > 0 && i < allTokens.length - 1 && token.toLowerCase() === ZERO_ADDRESS ? wrappedNative : token)
    .filter((token, i, items) => i === 0 || token.toLowerCase() !== items[i - 1].toLowerCase());
  if (path.length > 2 && path[0].toLowerCase() === ZERO_ADDRESS && path[1].toLowerCase() === wrappedNative.toLowerCase()) path.splice(1, 1);
  if (path.length > 2 && path[path.length - 1].toLowerCase() === ZERO_ADDRESS && path[path.length - 2].toLowerCase() === wrappedNative.toLowerCase()) path.splice(-2, 1);
  const details: AdvancedRouteDetails = { routeHash, legs, poolHopCount: legs.reduce((n, leg) => n + leg.poolHops, 0) };
  return { path, protocols, legs, advancedDetails: details };
}
