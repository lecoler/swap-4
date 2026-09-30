import type { InternalQuoteDetails, QuoteRequestContext } from '../../quote-source';
import type { InternalPoolMatch } from '../internal-pool-types';
import { createInternalPublicClient } from '../internal-public-client';
import { getFourMemeContracts } from '../fourmeme-contracts';
import { fourMemeInitAbi } from '../fourmeme-init-abi';
import {
  buildFlapTaxDetails,
  buildInternalTaxDetails,
  fourMemeTokenTaxAbi,
  isFourMemeNewTaxToken,
  resolveFlapTokenTaxRates,
  resolveFourMemeTokenTaxRates,
} from '../internal-token-tax';
import { buildInternalCapabilityRevision, sameInternalAddress } from '../internal-execution';
import { getFlapContracts } from '../flap-contracts';
import { flapInitAbi } from '../flap-init-abi';
import {
  buildFlapProgressRate,
  buildFlapSaleRaisedAmount,
  normalizeFlapTokenInfo,
} from '../flap-quote-model';
import { getOpenFourContracts } from '../openfour-contracts';
import { openFourInitAbi } from '../openfour-init-abi';
import { openFourTokenTaxAbi, resolveOpenFourTokenTaxRates } from '../openfour-token-tax';
import {
  buildOpenFourCapabilityRevision,
  calculateOpenFourProgressRate,
  normalizeOpenFourRuntime,
  normalizeOpenFourSnapshot,
} from '../openfour-mapper';
import { getCheeseContracts } from '../cheese-contracts';
import { cheeseInitAbi } from '../cheese-init-abi';
import {
  buildCheeseInternalDetails,
  requireTradeableCheeseRuntime,
  type CheeseRuntime,
} from '../cheese-quote-model';
import { cheeseTokenTaxAbi, isCheeseTaxTokenType } from '../cheese-token-tax';
import type { Token } from '../../../trading/types';
import type { BscInternalAggregatorIntent } from './bsc-internal-aggregator-types';
import type { FourMemeTokenInfo } from '../fourmeme-token-info';

function progressRate(saleAmount: bigint, availableAmount: bigint): number {
  if (saleAmount <= 0n) return 0;
  return Math.max(0, Math.min(100, Number(((saleAmount - availableAmount) * 10_000n) / saleAmount) / 100));
}

function mainToken(context: Pick<QuoteRequestContext, 'chainId' | 'inputToken' | 'outputToken'>, match: InternalPoolMatch): Token {
  return match.isSell ? context.inputToken : context.outputToken;
}

function raisedToken(context: Pick<QuoteRequestContext, 'chainId' | 'inputToken' | 'outputToken'>, intent: BscInternalAggregatorIntent): Token | undefined {
  return [context.inputToken, context.outputToken].find((token) => (
    sameInternalAddress(token.address, intent.actualRaisedTokenAddress)
  ));
}

async function fourMemeDetails(input: DetailsInput): Promise<InternalQuoteDetails> {
  const contracts = getFourMemeContracts(56);
  if (!contracts?.contract || !contracts.helper) throw new Error('FOURMEME_CONTRACT_MISSING');
  const client = createInternalPublicClient(56);
  const tokenInfo = input.initialReads?.['fourmeme.tokenInfo'] as FourMemeTokenInfo | undefined ?? await client.readContract({
    address: contracts.contract,
    abi: fourMemeInitAbi,
    functionName: '_tokenInfos',
    args: [input.match.mainTokenAddress],
  });
  const capabilityRevision = buildInternalCapabilityRevision({
    kind: 'fourmeme',
    contract: contracts.contract,
    helper: contracts.helper,
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: tokenInfo[1],
    status: tokenInfo[12],
    templateOrVersion: tokenInfo[2],
  });
  if (
    tokenInfo[2] === 65536n
    || !sameInternalAddress(tokenInfo[1], input.intent.actualRaisedTokenAddress)
    || capabilityRevision !== input.intent.capabilityRevision
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_CAPABILITY_CHANGED');
  let buyRate: unknown;
  let sellRate: unknown;
  if (isFourMemeNewTaxToken(tokenInfo[2])) {
    [buyRate, sellRate] = await Promise.all([
      client.readContract({
        address: input.match.mainTokenAddress,
        abi: fourMemeTokenTaxAbi,
        functionName: 'feeRateBuy',
      }).catch(() => undefined),
      client.readContract({
        address: input.match.mainTokenAddress,
        abi: fourMemeTokenTaxAbi,
        functionName: 'feeRateSell',
      }).catch(() => undefined),
    ]);
  }
  const taxDetails = buildInternalTaxDetails(resolveFourMemeTokenTaxRates({
    template: tokenInfo[2],
    buyRate,
    sellRate,
  }), input.match.isSell);
  return {
    kind: 'fourmeme',
    status: Number(tokenInfo[12]),
    launchTime: Number(tokenInfo[6]),
    ...taxDetails,
    progressRate: progressRate(tokenInfo[4], tokenInfo[7]),
    availableAmount: tokenInfo[7].toString(),
    availableSymbol: mainToken(input.context, input.match).symbol,
    availableTokenAddress: input.match.mainTokenAddress,
    raisedAmount: tokenInfo[8].toString(),
    saleRaisedAmount: tokenInfo[5].toString(),
    raisedSymbol: raisedToken(input.context, input.intent)?.symbol,
    raisedTokenAddress: tokenInfo[1],
  };
}

async function flapDetails(input: DetailsInput): Promise<InternalQuoteDetails> {
  const contracts = getFlapContracts(56);
  if (!contracts?.contract) throw new Error('FLAP_CONTRACT_MISSING');
  const client = createInternalPublicClient(56);
  const tokenInfo = normalizeFlapTokenInfo(input.initialReads?.['flap.getTokenV8Safe'] ?? await client.readContract({
    address: contracts.contract,
    abi: flapInitAbi,
    functionName: 'getTokenV8Safe',
    args: [input.match.mainTokenAddress],
  }));
  const capabilityRevision = buildInternalCapabilityRevision({
    kind: 'flap',
    contract: contracts.contract,
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: tokenInfo.quoteTokenAddress,
    status: tokenInfo.status,
    templateOrVersion: tokenInfo.tokenVersion,
    nativeToQuoteSwapEnabled: tokenInfo.nativeToQuoteSwapEnabled,
    buyTaxRate: tokenInfo.buyTaxRate,
    sellTaxRate: tokenInfo.sellTaxRate,
  });
  if (
    tokenInfo.status !== 1
    || !sameInternalAddress(tokenInfo.quoteTokenAddress, input.intent.actualRaisedTokenAddress)
    || capabilityRevision !== input.intent.capabilityRevision
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_CAPABILITY_CHANGED');
  const taxDetails = buildFlapTaxDetails(resolveFlapTokenTaxRates({
    buyTaxRate: tokenInfo.buyTaxRate,
    sellTaxRate: tokenInfo.sellTaxRate,
  }), input.match.isSell);
  return {
    kind: 'flap',
    status: Number(tokenInfo.status),
    ...taxDetails,
    progressRate: buildFlapProgressRate(tokenInfo.progress),
    availableAmount: tokenInfo.circulatingSupply.toString(),
    availableSymbol: mainToken(input.context, input.match).symbol,
    availableTokenAddress: input.match.mainTokenAddress,
    raisedAmount: tokenInfo.reserve.toString(),
    saleRaisedAmount: buildFlapSaleRaisedAmount(tokenInfo.reserve, tokenInfo.progress),
    raisedSymbol: raisedToken(input.context, input.intent)?.symbol,
    raisedTokenAddress: tokenInfo.quoteTokenAddress,
  };
}

async function openFourDetails(input: DetailsInput): Promise<InternalQuoteDetails> {
  const contracts = getOpenFourContracts(56);
  if (!contracts?.contract || !contracts.helper) throw new Error('OPENFOUR_CONTRACT_MISSING');
  const client = createInternalPublicClient(56);
  const contractsToRead = [
      {
        address: contracts.contract,
        abi: openFourInitAbi,
        functionName: 'tokens',
        args: [input.match.mainTokenAddress],
      },
      {
        address: contracts.helper,
        abi: openFourInitAbi,
        functionName: 'getCurveLiquiditySnapshot',
        args: [input.match.mainTokenAddress],
      },
      { address: input.match.mainTokenAddress, abi: openFourTokenTaxAbi, functionName: 'buyFeeRate' },
      { address: input.match.mainTokenAddress, abi: openFourTokenTaxAbi, functionName: 'sellFeeRate' },
    ] as const;
  const seeds = [input.initialReads?.['openfour.tokens'], input.initialReads?.['openfour.snapshot'], undefined, undefined];
  const reads = await client.multicall({ allowFailure: true,
    contracts: contractsToRead.filter((_, index) => seeds[index] === undefined) });
  let readIndex = 0;
  const [runtimeResult, snapshotResult, buyTaxResult, sellTaxResult] = contractsToRead.map((_, index) =>
    seeds[index] !== undefined ? { status: 'success' as const, result: seeds[index] } : reads[readIndex++]!);
  const runtime = normalizeOpenFourRuntime(runtimeResult.status === 'success' ? runtimeResult.result : undefined);
  const snapshot = normalizeOpenFourSnapshot(snapshotResult.status === 'success' ? snapshotResult.result : undefined);
  if (!runtime?.exists || !runtime.quoteAsset || !snapshot || runtime.antiSniperEnabled) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_OPENFOUR_PROOF_REQUIRED');
  }
  const capabilityRevision = buildOpenFourCapabilityRevision({ chainId: 56, match: input.match, runtime });
  if (
    !sameInternalAddress(runtime.quoteAsset, input.intent.actualRaisedTokenAddress)
    || capabilityRevision !== input.intent.capabilityRevision
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_CAPABILITY_CHANGED');
  const tokenTax = buildInternalTaxDetails(resolveOpenFourTokenTaxRates(
    buyTaxResult.status === 'success' ? buyTaxResult.result : undefined,
    sellTaxResult.status === 'success' ? sellTaxResult.result : undefined,
  ), input.intent.direction === 'sell');
  return {
    kind: 'openfour',
    status: runtime.paused || !snapshot.available ? 1 : 0,
    ...tokenTax,
    progressRate: calculateOpenFourProgressRate(snapshot),
    availableAmount: snapshot.remainingForSale.toString(),
    availableSymbol: mainToken(input.context, input.match).symbol,
    availableTokenAddress: input.match.mainTokenAddress,
    raisedAmount: snapshot.totalRaised.toString(),
    saleRaisedAmount: runtime.raiseAmount?.toString(),
    raisedSymbol: raisedToken(input.context, input.intent)?.symbol,
    raisedTokenAddress: runtime.quoteAsset,
  };
}

export function buildBscInternalAggregatorCheeseCapabilityRevision(input: {
  match: InternalPoolMatch;
  runtime: CheeseRuntime;
}): string {
  const contract = getCheeseContracts(56)?.contract;
  if (!contract) throw new Error('CHEESE_CONTRACT_MISSING');
  return [
    'cheese',
    contract.toLowerCase(),
    input.match.mainTokenAddress.toLowerCase(),
    input.runtime.quoteToken.toLowerCase(),
    input.runtime.fundManager.toLowerCase(),
    input.runtime.index.toString(),
    input.runtime.state,
    input.runtime.tokenType,
  ].join(':');
}

async function cheeseDetails(input: DetailsInput): Promise<InternalQuoteDetails> {
  const contracts = getCheeseContracts(56);
  if (!contracts?.contract) throw new Error('CHEESE_CONTRACT_MISSING');
  const client = createInternalPublicClient(56);
  const poolValue = input.initialReads?.['cheese.pool'] ?? await client.readContract({
    address: contracts.contract,
    abi: cheeseInitAbi,
    functionName: 'getBondingCurvePoolByToken',
    args: [input.match.mainTokenAddress],
  });
  const runtime = requireTradeableCheeseRuntime(poolValue, input.match.mainTokenAddress);
  if (
    !sameInternalAddress(runtime.quoteToken, input.intent.actualRaisedTokenAddress)
    || buildBscInternalAggregatorCheeseCapabilityRevision({ match: input.match, runtime }) !== input.intent.capabilityRevision
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_CAPABILITY_CHANGED');
  const taxReads = isCheeseTaxTokenType(runtime.tokenType)
    ? Promise.all([
        client.readContract({
          address: runtime.token,
          abi: cheeseTokenTaxAbi,
          functionName: 'BUY_TAX_BPS',
        }).catch(() => undefined),
        client.readContract({
          address: runtime.token,
          abi: cheeseTokenTaxAbi,
          functionName: 'SELL_TAX_BPS',
        }).catch(() => undefined),
      ])
    : Promise.resolve([undefined, undefined] as const);
  const [progressBps, graduationQuote, [buyTaxBps, sellTaxBps]] = await Promise.all([
    client.readContract({
      address: contracts.contract,
      abi: cheeseInitAbi,
      functionName: 'bondingCurveProgressBps',
      args: [runtime.fundManager],
    }),
    client.readContract({
      address: contracts.contract,
      abi: cheeseInitAbi,
      functionName: 'bondingCurveGraduationQuote',
      args: [runtime.fundManager],
    }),
    taxReads,
  ]);
  return buildCheeseInternalDetails({
    match: input.match,
    mainToken: mainToken(input.context, input.match),
    raisedToken: raisedToken(input.context, input.intent),
    runtime,
    poolValue,
    progressBps,
    graduationQuote,
    buyTaxBps,
    sellTaxBps,
  });
}

interface DetailsInput {
  /** 仅首读复用初始化已取得的公开协议字段，不包含账户额度。 */
  initialReads?: Readonly<Record<string, unknown>>;
  context: Pick<QuoteRequestContext, 'chainId' | 'inputToken' | 'outputToken'>;
  match: InternalPoolMatch;
  intent: BscInternalAggregatorIntent;
}

export async function loadBscInternalAggregatorDetails(
  input: DetailsInput,
): Promise<InternalQuoteDetails> {
  if (input.intent.kind === 'fourmeme') return fourMemeDetails(input);
  if (input.intent.kind === 'flap') return flapDetails(input);
  if (input.intent.kind === 'openfour') return openFourDetails(input);
  return cheeseDetails(input);
}
