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
import { getOpenFourContracts, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF } from '../openfour-contracts';
import { openFourInitAbi } from '../openfour-init-abi';
import { openFourQuoteAbi } from '../openfour-quote-abi';
import {
  buildOpenFourCapabilityRevision,
  calculateOpenFourEstimateFeeRate,
  calculateOpenFourProgressRate,
  normalizeOpenFourEstimate,
  normalizeOpenFourRuntime,
  normalizeOpenFourSnapshot,
} from '../openfour-mapper';
import { assertOpenFourBuyTransferable } from '../openfour-transfer-liveness';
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

function progressRate(saleAmount: bigint, availableAmount: bigint): number {
  if (saleAmount <= 0n) return 0;
  return Math.max(0, Math.min(100, Number(((saleAmount - availableAmount) * 10_000n) / saleAmount) / 100));
}

function mainToken(context: QuoteRequestContext, match: InternalPoolMatch): Token {
  return match.isSell ? context.inputToken : context.outputToken;
}

function raisedToken(context: QuoteRequestContext, intent: BscInternalAggregatorIntent): Token | undefined {
  return [context.inputToken, context.outputToken].find((token) => (
    sameInternalAddress(token.address, intent.actualRaisedTokenAddress)
  ));
}

async function fourMemeDetails(input: DetailsInput): Promise<InternalQuoteDetails> {
  const contracts = getFourMemeContracts(56);
  if (!contracts?.contract || !contracts.helper) throw new Error('FOURMEME_CONTRACT_MISSING');
  const client = createInternalPublicClient(56);
  const tokenInfo = await client.readContract({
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
  const tokenInfo = normalizeFlapTokenInfo(await client.readContract({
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
  const [runtimeRaw, snapshotRaw] = await client.multicall({
    allowFailure: false,
    contracts: [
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
    ],
  });
  const runtime = normalizeOpenFourRuntime(runtimeRaw);
  const snapshot = normalizeOpenFourSnapshot(snapshotRaw);
  if (!runtime?.exists || !runtime.quoteAsset || !snapshot || runtime.antiSniperEnabled) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_OPENFOUR_PROOF_REQUIRED');
  }
  const capabilityRevision = buildOpenFourCapabilityRevision({ chainId: 56, match: input.match, runtime });
  if (
    !sameInternalAddress(runtime.quoteAsset, input.intent.actualRaisedTokenAddress)
    || capabilityRevision !== input.intent.capabilityRevision
  ) throw new Error('BSC_INTERNAL_AGGREGATOR_CAPABILITY_CHANGED');
  if (input.intent.direction === 'buy' && input.context.account && runtime.token && runtime.vault) {
    await assertOpenFourBuyTransferable({
      chainId: 56,
      token: runtime.token,
      tokenSymbol: input.context.outputToken.symbol,
      vault: runtime.vault,
      recipient: input.context.account,
    });
  }
  let taxRateText: string | undefined;
  const detailAmount = input.intent.direction === 'sell'
    ? input.internalAmountIn
    : await input.settlementAmountIn;
  if (detailAmount && detailAmount > 0n) {
    const estimate = normalizeOpenFourEstimate(await client.readContract({
      address: contracts.helper,
      abi: openFourQuoteAbi,
      functionName: input.intent.direction === 'sell' ? 'estimateSell' : 'estimateBuyByBudget',
      args: [
        input.match.mainTokenAddress,
        input.context.account ?? '0x0000000000000000000000000000000000000000',
        detailAmount,
        OPEN_FOUR_OPTIONS,
        OPEN_FOUR_PROOF,
      ],
    }).catch(() => undefined));
    taxRateText = calculateOpenFourEstimateFeeRate(estimate);
  }
  return {
    kind: 'openfour',
    status: runtime.paused || !snapshot.available ? 1 : 0,
    taxRateText,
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
  const poolValue = await client.readContract({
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
  context: QuoteRequestContext;
  match: InternalPoolMatch;
  intent: BscInternalAggregatorIntent;
  settlementAmountIn?: Promise<bigint>;
  internalAmountIn?: bigint;
}

export async function loadBscInternalAggregatorDetails(
  input: DetailsInput,
): Promise<InternalQuoteDetails> {
  if (input.intent.kind === 'fourmeme') return fourMemeDetails(input);
  if (input.intent.kind === 'flap') return flapDetails(input);
  if (input.intent.kind === 'openfour') return openFourDetails(input);
  return cheeseDetails(input);
}
