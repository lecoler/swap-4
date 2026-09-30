import fs from 'node:fs/promises';
import { beforeAll,afterAll,expect,test,vi } from 'vitest';
import { formatUnits,toHex,type Address } from 'viem';
import { chainFixture,CHAIN,json } from '../scripts/validate-chain.mjs';
import { rpc } from '../../../../scripts/lib/robinhood-v4-validation.mjs';
import { USER,ZERO } from './vm.mjs';
import { createAggregatorModeQuoteSource } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source';
import { AGGREGATOR_SELECTION_CAPABILITY as selection,selectedMarkets } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/selection';
import { loadAggregatorMarketDetails } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-details-loader';
import { getTokenPrices } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import { loadEvmChainFeatureProfiles } from '../../../../src/ecosystems/evm/config/chain-feature-profiles';
import type { QuoteRequestContext } from '../../../../src/ecosystems/evm/domains/quotes/quote-source';
import type { RawAggregatorQuote } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import { AggregatorClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import { measureAggregatorTax } from '../../../../src/ecosystems/evm/domains/swap-aggregator/dynamic-tax';
const state=vi.hoisted(()=>({call:vi.fn(),request:vi.fn()}));
vi.mock('../../../../src/ecosystems/evm/domains/rpc/public-read-client',()=>({createPublicReadClient:()=>state}));
let f:Awaited<ReturnType<typeof chainFixture>>;
let overrides:Record<string,unknown>={};
const results:unknown[]=[];
beforeAll(async()=>{
  f=await chainFixture({deployed:true,live:true,gasLimit:50_000_000n});
  await loadEvmChainFeatureProfiles(4663,['tokens']);
  state.call.mockImplementation(async(args:{to:Address;data:Address;account?:Address;value?:bigint;gas?:bigint})=>({data:await rpc('eth_call',[{from:args.account??USER,to:args.to,data:args.data,value:toHex(args.value??0n),gas:toHex(args.gas??12000000n)},'latest',overrides])}));
  state.request.mockImplementation(({method,params}:{method:string;params:unknown[]})=>rpc(method,params));
});
afterAll(async()=>{await fs.mkdir('.tmp/launchpad-validation',{recursive:true});await fs.writeFile('.tmp/launchpad-validation/deployed-frontend.json',json(results));});
const pons='0xb59e839c2985ab9020050b53cb1727f7139926c7',flap='0xa59cd236eb9e4152a438fd21b88e9582c0b18888',tax='0x82210973e5f355da8277bfaa6a844520ea867777';
for(const [name,input,output,decimals,amount] of [
  ['Pons',ZERO,pons,18,'0.00001'],['Flap',CHAIN.usdg,flap,6,'0.1'],['FlapTax',ZERO,tax,18,'0.00001'],
  ['USDG-FlapTax',CHAIN.usdg,tax,6,'0.1'],['Pons-Flap',pons,flap,18,'100'],
  ['PonsV1',ZERO,'0xbf2ee40cd7e103437029fc032d9b4485be5bfe3a',18,'0.00001'],
  ['Long',ZERO,'0x6fb6cb6e2e10ffcc9782fe12ed7fa90f115d1e18',18,'0.00001'],
  ['Bankr',ZERO,'0xc2974c1dc1fd083a4dce39e95527dbdbc78f8ba3',18,'0.00001'],
  ['PoolsInstant',ZERO,'0xf9d04d10222aa0e8188f4bd65c219bf7f7da2f17',18,'0.00001'],
] as const)test(`${name}: selected classification, details, uniform price, EI/EO and final execution`,async()=>{
  overrides=await f.funding(input);
  const tokenIn={chainId:4663,address:input as Address,decimals,symbol:name+'In'},tokenOut={chainId:4663,address:output as Address,decimals:18,symbol:name+'Out'};
  const plan=selection.buildPoolSelectionPlan({chainId:4663,tokens:[tokenIn,tokenOut],skipPoolDetection:false});
  const classified=await selection.resolvePoolSelection({chainId:4663,tokens:[tokenIn,tokenOut],plan,result:{items:{},values:{}},execute:vi.fn() as never});
  expect(classified.executionReady).toBe(true);
  expect(classified.mode).toBe(selectedMarkets(4663,tokenIn.address,tokenOut.address)?.internal?'swap-aggregator-internal':'swap-aggregator');
  expect(selectedMarkets(4663,tokenIn.address,tokenOut.address)?.ready).toBe(true);
  const source=createAggregatorModeQuoteSource();
  const context:QuoteRequestContext={chainId:4663,account:USER,inputToken:tokenIn,outputToken:tokenOut,payAmount:amount,receiveAmount:'',quoteSide:'exactIn',slippageBps:1500,feeMode:'FROM_INPUT'};
  const ei=await source.quote(context,{requestKey:name+'EI'}),eiRaw=ei.raw as RawAggregatorQuote;
  expect(BigInt(ei.outputAmount)).toBeGreaterThan(0n);
  const client=new AggregatorClient(eiRaw.deployment,state as never);
  const eiSimulation=await measureAggregatorTax({raw:eiRaw,account:USER,recipient:USER,diagnosticLimit:1n,client});
  expect(eiSimulation.actualOutput).toBeGreaterThan(0n);
  const eo=await source.quote({...context,quoteSide:'exactOut',receiveAmount:formatUnits(eiSimulation.actualOutput/2n,18)},{requestKey:name+'EO'}),eoRaw=eo.raw as RawAggregatorQuote;
  const eoSimulation=await measureAggregatorTax({raw:eoRaw,account:USER,recipient:USER,diagnosticLimit:eoRaw.request.limit,client});
  expect(eoSimulation.actualOutput).toBeGreaterThanOrEqual(eoRaw.request.amount);
  const details=await loadAggregatorMarketDetails({chainId:4663,tokenIn,tokenOut},'live',new AbortController().signal);
  const prices=await getTokenPrices(4663,[tokenIn,tokenOut]);
  if(name!=='PoolsInstant')expect(details.details.length).toBeGreaterThan(0);
  expect(prices[output]).toBeGreaterThan(0);
  results.push({name,mode:classified.mode,recipientPolicy:classified.recipientPolicy,ei:eiRaw.quote,eo:eoRaw.quote,eiSimulation,eoSimulation,prices,details,ok:true});
});
