// Research validator only. Reads identified pools; never changes frontend discovery or sends a transaction.
import fs from 'node:fs/promises';
import {parseAbi,keccak256,toHex} from 'viem';
import {rpc,contract,parallelMap,ZERO,WETH,USDG,STATEVIEW,stateAbi,poolId,QUOTER,qAbi} from '../../../../../scripts/lib/robinhood-v4-validation.mjs';

const WAD=10n**18n, Q192=1n<<192n;
const ORACLE='0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9';
const V3='0x1f7d7550b1b028f7571e69a784071f0205fd2efa';
const META='0xc0d6457c16cc70d6790dd43521c899c87ce02f35', SPCX='0x4a0e65a3eccec6dbe60ae065f2e7bb85fae35eea';
const lower=a=>a.toLowerCase();
const read=async(a,s,args,b)=>{const abi=parseAbi([s]);return contract(a,abi,abi[0].name,args,b);};
export function fraction(n,d) {if(n<=0n||d<=0n)throw Error('Non-positive price');return {n,d};}
export function spotRatio(sqrtPriceX96,tokenIs0,tokenDecimals,quoteDecimals) {
 const square=BigInt(sqrtPriceX96)**2n;
 return fraction((tokenIs0?square:Q192)*10n**BigInt(tokenDecimals),(tokenIs0?Q192:square)*10n**BigInt(quoteDecimals));
}
export function scientific({n,d}) {
 let e=-17;
 while(n<d){n*=10n;e--;}
 while(n>=10n*d){d*=10n;e++;}
 return {mantissa:n*10n**17n/d,exponent10:e};
}
const approximate=({n,d})=>Number(n)/Number(d); // Presentation only; raw ratio is retained.
const multiply=(a,b)=>fraction(a.n*b.n,a.d*b.d);
export function flapPrice(state) {
 const denominator=1_000_000_000n*WAD+BigInt(state.h)-BigInt(state.circulatingSupply);
 if(denominator<1_000_000_001n)throw Error('Curve price sentinel');
 return BigInt(state.k)*WAD/(denominator*denominator/WAD);
}
const clampBps=(n,d)=>Number(n*10000n/d>10000n?10000n:n*10000n/d);
export async function validateLaunchpadPrices(rows,block) {
 const chainBlock=await rpc('eth_getBlockByNumber',[block,false]);
 const [round,oracleDecimals]=await Promise.all([
  read(ORACLE,'function latestRoundData() view returns(uint80,int256,uint256,uint256,uint80)',[],block),
  read(ORACLE,'function decimals() view returns(uint8)',[],block),
 ]);
 const now=BigInt(chainBlock.timestamp),[roundId,answer,,updatedAt,answeredInRound]=round;
 if(answer<=0n||updatedAt===0n||updatedAt>now||now-updatedAt>86400n||answeredInRound<roundId)throw Error('Invalid or stale ETH/USD oracle');
 const eth=fraction(answer,10n**BigInt(oracleDecimals));
 const priceMap=new Map([[ZERO,eth],[WETH,eth]]), decimals=new Map([[ZERO,18],[WETH,18]]);
 const dec=async(t)=>{t=lower(t);if(!decimals.has(t))decimals.set(t,Number(await read(t,'function decimals() view returns(uint8)',[],block)));return decimals.get(t);};
 const scoped=JSON.parse(await fs.readFile(new URL('../../../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/v4-scoped-templates.json',import.meta.url),'utf8'));
 const anchors=[];
 // Select the greatest active L only within the identical ordered currency pair.
 // The selected pair is recorded; no claim that this is a global fair-value oracle.
 async function anchorPair(token,quote) {
  const [a,b]=[token,quote].sort();const candidates=[];
  for(const fee of [100,500,3000,10000]){
   const pool=await read(V3,'function getPool(address,address,uint24) view returns(address)',[a,b,fee],block);
   if(lower(pool)===ZERO)continue;
   const [slot,L]=await Promise.all([read(pool,'function slot0() view returns(uint160,int24,uint16,uint16,uint16,uint8,bool)',[],block),read(pool,'function liquidity() view returns(uint128)',[],block)]);
   if(slot[0]>0n&&L>0n)candidates.push({protocol:'V3',pool,currency0:a,currency1:b,fee,slot,L});
  }
  const generic=[a,b].some(t=>[ZERO,WETH,USDG].includes(t))?[[100,1],[500,10],[3000,60],[10000,200]].map(([fee,tickSpacing])=>({fee,tickSpacing,hooks:ZERO})):[];
  const templates=[...generic,...(scoped.pairs[a+':'+b]??[]).map(i=>scoped.templates[i])];
  await parallelMap(templates,async template=>{
   const key={currency0:a,currency1:b,...template},id=poolId(key);
   const [slot,L]=await Promise.all([contract(STATEVIEW,stateAbi,'getSlot0',[id],block),contract(STATEVIEW,stateAbi,'getLiquidity',[id],block)]);
   if(slot[0]>0n&&L>0n)candidates.push({protocol:'V4',key,poolId:id,currency0:a,currency1:b,slot,L});
  },3);
  candidates.sort((x,y)=>x.L===y.L?0:x.L>y.L?-1:1);
  if(!candidates.length)throw Error('No active anchor pool '+token+'/'+quote);
  const selected=candidates[0],ratio=spotRatio(selected.slot[0],token===a,await dec(token),await dec(quote));
  const usd=multiply(ratio,priceMap.get(quote));priceMap.set(token,usd);
  anchors.push({token,quote,selected,livePoolCount:candidates.length,quotePerToken:ratio,usd,displayUsd:approximate(usd)});
 }
 await anchorPair(USDG,WETH);
 await anchorPair(META,USDG);
 await anchorPair(SPCX,USDG);
 const results=await parallelMap(rows,async row=>{
  const r={platform:row.platform,token:row.token,symbol:row.reads.symbol.value,declaredStage:row.declaredStage};
  try{
   const token=lower(row.token),td=Number(row.reads.decimals.value);let quote,ratio,source;
   if(row.key){
    quote=lower(row.key.currency0)===token?lower(row.key.currency1):lower(row.key.currency0);
    ratio=spotRatio(row.slot0[0],lower(row.key.currency0)===token,td,await dec(quote));source='V4_SLOT0';r.poolId=row.poolId;r.liquidity=row.liquidity;
   }else if(row.pool){
    const p=row.poolReads,token0=lower(p.token0.value),token1=lower(p.token1.value);quote=token0===token?token1:token0;
    if(p.fee.ok){ratio=spotRatio(p.slot0.value[0],token0===token,td,await dec(quote));source='V3_SLOT0';r.liquidity=p.liquidity.value;}
    else {const [r0,r1]=p.getReserves.value;ratio=fraction((token0===token?r1:r0)*10n**BigInt(td),(token0===token?r0:r1)*10n**BigInt(await dec(quote)));source='V2_RESERVES';}
    r.pool=row.pool;
   }else if(row.platform==='pons-v2'){
    quote=lower(row.reads.pairToken.value);const [qr,tr]=row.reads.getReserves.value;
    ratio=fraction(qr*10n**BigInt(td),tr*10n**BigInt(await dec(quote)));source='PONS_CURVE_RESERVES';
   }else {
    const s=row.reads.stateV8.value;quote=lower(s.quoteTokenAddress);ratio=fraction(s.price,WAD);source='FLAP_OFFICIAL_PRICE';
    r.recomputedPriceX18=flapPrice(s);r.priceFormulaMatches=r.recomputedPriceX18===s.price;
    if(!r.priceFormulaMatches)throw Error('Flap price formula mismatch');
    // Validate quote-unit scaling with a small actual official buy quote (fee-inclusive).
    const amount=quote===ZERO?10n**12n:1000n;
    const out=await read(row.factory,'function quoteExactInput((address inputToken,address outputToken,uint256 inputAmount) params) returns(uint256)',[{inputToken:quote,outputToken:token,inputAmount:amount}],block);
    r.buyProbe={amountIn:amount,amountOut:out,quoteDecimals:await dec(quote),executionPriceQuote:Number(amount)*10**td/(Number(out)*10**await dec(quote)),includesProtocolFeeAndTax:true};
   }
   r.quoteToken=quote;r.quoteDecimals=await dec(quote);r.source=source;r.quotePerToken=ratio;
   const usd=multiply(ratio,priceMap.get(quote));r.usd=usd;r.scientificUsd=scientific(usd);r.displayUsd=approximate(usd);
   r.fdvUsd=r.displayUsd*Number(row.reads.totalSupply.value)/10**td;
   if(row.platform==='pons-v1'){
    const [n,d,graduated]=row.reads.graduation.value;r.stage=graduated?'Graduated':'Raising';r.progress={basis:'PAIRED_PRINCIPAL',numerator:n,denominator:d,bps:clampBps(n,d)};
   }else if(row.platform==='pons-v2'){
    const phase=row.reads.launch.value.phase;r.stage=phase===2?'Graduated':phase===0?'Raising':'Transition';
    r.progress=phase===2?{basis:'GRADUATED',bps:10000}:{basis:'REAL_QUOTE_RESERVE',numerator:row.reads.realQuoteReserve.value,denominator:row.reads.graduationThreshold.value,bps:clampBps(row.reads.realQuoteReserve.value,row.reads.graduationThreshold.value)};
   }else if(row.platform.startsWith('flap')){
    const s=row.reads.stateV8.value;r.stage=s.status===1?'Raising':s.status===4?'Graduated':'Transition';
    r.progress={basis:'OFFICIAL_PROGRESS_X18',raw:s.progress,bps:clampBps(s.progress,WAD)};
   }else if(row.initializer){
    r.rawStatus=row.reads.state.value[4];r.hookFlags=row.reads.hookFlags.value;r.graduationCallbackEnabled=(r.hookFlags&4n)!==0n;
    r.farTick=row.reads.state.value[6];r.currentTick=row.slot0[1];
    if(!r.graduationCallbackEnabled){
     const expected=keccak256(toHex('CannotMigratePoolNoProvidedDopplerHook()')).slice(0,10);
     try{await read(row.initializer,'function graduate(address)',[token],block);r.graduationProbe={ok:false,reason:'Unexpected success'};}
     catch(e){r.graduationProbe={ok:e.data?.slice(0,10)===expected,expectedSelector:expected,actualData:e.data,error:e.message};}
    }
    r.stage=r.rawStatus===2&&!r.graduationCallbackEnabled?'Live':'Unknown';
    r.progress={basis:'NO_ENABLED_PROTOCOL_GRADUATION',bps:null};
   }else{r.stage='Live';r.progress={basis:'INSTANT_LAUNCH_NO_GRADUATION',bps:null};r.brandEvidence='User sample + official Instant Launch detail page; pool shape alone is not proof';}
   if(row.key){
    // Independent official quote evidence. Price below remains spot, not the fee-inclusive execution price.
    try{
     const probeIn=BigInt(Math.max(1,Math.floor(0.0001/approximate(priceMap.get(quote))*10**await dec(quote))));
     const [out,gas]=await contract(QUOTER,qAbi,'quoteExactInputSingle',[{poolKey:row.key,zeroForOne:lower(row.key.currency0)===quote,exactAmount:probeIn,hookData:'0x'}],block,undefined,8_000_000n);
     if(out===0n)throw Error('Zero output at probe amount');
     r.buyProbe={amountIn:probeIn,amountOut:out,gas,executionPriceQuote:Number(probeIn)*10**td/(Number(out)*10**await dec(quote)),includesProtocolFeeAndHook:true};
    }catch(e){r.buyProbe={ok:false,error:e.message};}
   }
   r.ok=true;
  }catch(e){r.ok=false;r.error=e.message;}
  console.log(`price ${r.platform} ${r.symbol}: ${r.ok?r.displayUsd:r.error}`);return r;
 },3);
 return {blockTimestamp:now,oracle:{address:ORACLE,round,decimals:oracleDecimals,maxAgeSeconds:86400,displayEthUsd:approximate(eth)},anchors,results};
}

export function priceReportMarkdown(report) {
 const p=report.priceValidation;
 const lines=['# Robinhood 发行平台阶段与市价验证','',`区块：${BigInt(report.block)}；读取时间：${report.at}。只读 RPC，无签名、广播或部署。`,'',
  '市价为池子/曲线边际价格，未扣协议费、Hook 费、代币税和聚合费；不是用户金额对应的成交报价。所有金额及原始比值见同名 JSON。',
  '',`ETH/USD：${p.oracle.displayEthUsd}；其余募集币通过本次记录的锚定池换算，不固定 USDG=$1。`,'',
  '| 募集币 | 美元参考价 | 锚定币 | 实际池 |','| --- | ---: | --- | --- |',
  ...p.anchors.map(a=>`| ${a.token} | ${a.displayUsd.toPrecision(10)} | ${a.quote} | ${a.selected.pool??a.selected.poolId} |`),'',
  '| 平台 | 代币 | 地址 | 用户分组 | 链上阶段 | 协议进度 | 美元市价 | 读取来源 |',
  '| --- | --- | --- | --- | --- | --- | ---: | --- |',
  ...p.results.map(r=>`| ${r.platform} | ${r.symbol.slice(0,20)} | ${r.token} | ${r.declaredStage} | ${r.stage??'读取失败'} | ${r.progress?.bps!=null?(r.progress.bps/100).toFixed(2)+'%':'不适用/未确认'} | ${r.ok?r.displayUsd.toPrecision(10):r.error} | ${r.source??''} |`),'',
  'Long/Bankr 的 Live 表示当前 Locked 且未启用毕业回调，不把第三方进度当作协议毕业。Pools Instant 的发行类型依据用户样本及官方页面；纯池形状不能独立证明品牌。',
  '',`市价读取：${p.results.filter(r=>r.ok).length}/${p.results.length}；Flap 曲线价格公式一致：${p.results.filter(r=>r.priceFormulaMatches).length}；官方微额买入报价有效：${p.results.filter(r=>r.buyProbe?.amountOut&&BigInt(r.buyProbe.amountOut)>0n).length}。`,
  `Doppler graduate() 只读回滚符合未启用毕业错误：${p.results.filter(r=>r.graduationProbe?.ok).length}/${p.results.filter(r=>r.graduationProbe).length}。`,
  '', '微额报价仅核对价格数量级和费前/费后差异。V2/V3 及 Pons 曲线的交易执行证据沿用独立交易验证报告；本报告不冒充新适配器验收。',''];
 return lines.join('\n');
}
