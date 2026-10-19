import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

// From backend/candidate-service: node --import tsx ../../ca/swap/bsc/scripts/summarize-leg-comparison.mjs <new-output.md> <report.json>...
// Inputs are public, local validation reports, never environment configuration.
const [outputPath, ...inputs] = process.argv.slice(2);
assert.ok(outputPath && inputs.length, 'Provide an output Markdown path and validation reports');
const output = path.resolve(outputPath);
assert.ok(output.includes(`${path.sep}.tmp${path.sep}`), 'Keep measurement reports in .tmp');
await assert.rejects(fs.access(output), { code: 'ENOENT' });
const rows = [];
const replays = [];
const serviceRows=[];
const comparisons=[];
const filterRows=[];
const streamRows=[];
const median=xs=>xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];
for (const input of inputs) {
  const report = JSON.parse(await fs.readFile(input, 'utf8'));
  assert.equal(report.completed, true, `Diagnostic run unfinished: ${input}`);
  if(report.streamReplay){
    for(const c of report.cases){
      assert.ok(c.sameQuote&&c.sameCoverage,'Stream winner or coverage changed');
      const summarize=xs=>{
        assert.ok(xs.every(x=>x.covered&&x.stages.filter(s=>s.kind==='layered').every(s=>s.result.evaluationComplete)));
        return {ms:median(xs.map(x=>x.ms)),firstMs:median(xs.map(x=>x.firstMs)),rpc:xs.map(x=>x.rpc),layeredRpc:xs.map(x=>x.layeredRpc),
          gas:xs.map(x=>x.layeredGas),groups:xs.map(x=>x.groups),uniquePaths:xs[0].uniquePaths.length,pools:xs[0].pools.length,
          maxGas:Math.max(...xs.map(x=>Number(x.maxCallGas))),quote:xs[0].quote,
          quoteMs:median(xs.map(x=>x.stages.filter(s=>s.kind==='layered').reduce((n,s)=>n+s.ms,0))),
          stages:xs[0].stages.filter(s=>s.kind==='layered').map(s=>({at:s.startedMs,ms:s.ms,groups:s.selection.groups.length,
            currencies:s.selection.groups.map(g=>g.group.currencies),calls:s.calls.map(q=>({ms:q.ms,gas:q.gas,checks:q.fullChecks,probes:q.probes,hits:q.cacheHits,complete:q.evaluationComplete,next:q.nextGroup}))}))};
      };
      streamRows.push({source:input,fixture:report.streamReplay,sample:c.sample,eo:c.eo,block:c.block,arrivals:c.arrivalMs,
        before:summarize(c.before),after:summarize(c.after),rounds:c.before.length});
    }continue;
  }
  if(report.cases.every(c=>c.filterCounts)){
    assert.equal(report.filterPolicy,'pair-winner','Use current pair-winner reports for this comparison');
    for(const c of report.cases){
      const after=c.greedy;
      assert.ok([...c.before,...after].every(q=>q.evaluationComplete&&q.status===0),'Incomplete filter comparison');
      const stats=xs=>({gas:xs[0].gasUsed,ms:median(xs.map(q=>q.ms)),rpc:xs[0].rpc,amount:c.eo?xs[0].quote.amountIn:xs[0].quote.amountOut});
      const depth={rpc:c.depthSetup.length,gas:c.depthSetup.reduce((n,q)=>n+BigInt(q.gas??0),0n).toString(),ms:c.depthSetup.reduce((n,q)=>n+q.ms,0)};
      const beforeDepth=c.beforeDepthSetup&&{rpc:c.beforeDepthSetup.length,gas:c.beforeDepthSetup.reduce((n,q)=>n+BigInt(q.gas??0),0n).toString(),ms:c.beforeDepthSetup.reduce((n,q)=>n+q.ms,0)};
      const currencies=q=>q.plan.segments.flatMap((s,i)=>s.segment.params.tokens.slice(i?1:0));
      let previousWinnerAllowed=c.summary?.previousWinnerAllowed;
      if(report.routePolicy==='native-common-bridge'&&previousWinnerAllowed===undefined){
        const {allowedSequence}=await import('../../../../backend/candidate-service/routes.ts');
        const {candidateChain}=await import('../../../../backend/candidate-service/chains.ts');
        previousWinnerAllowed=allowedSequence(currencies(c.before[0].quote),{...c.prepared,commonTokens:candidateChain(c.prepared.chainId).source.common},true);
      }
      filterRows.push({sample:c.sample,eo:c.eo,block:c.block,...c.filterCounts,depth,beforeQuote:stats(c.before),afterQuote:stats(after),
        routePolicy:report.routePolicy,beforeDepth,beforeSourceHints:c.beforeSourceHints,sourceHints:c.sourceHints,
        beforeRoute:currencies(c.before[0].quote),afterRoute:currencies(after[0].quote),previousWinnerAllowed,
        sameQuote:after.every(q=>JSON.stringify(q.quote)===JSON.stringify(c.before[0].quote)),originalWinnerPresent:c.servicePolicy.originalWinnerPresent,
        previousWinnerPresent:c.summary?.previousWinnerPresent,worsePrevious:c.summary?.worsePrevious,
        sourceReport:report.sourceReport,sourceCollection:report.sourceCollection});
    }continue;
  }
  if(report.cases.every(c=>c.prepared&&c.before?.length)){
    for(const c of report.cases){
      const after=c.after??c.greedy;
      const summarize=xs=>({gas:xs[0].gasUsed,ms:median(xs.map(x=>x.ms)),rpc:xs[0].rpc,
        amount:c.eo?xs[0].quote.amountIn:xs[0].quote.amountOut,rounds:xs.length});
      for(const q of [...c.before,...after])assert.ok(q.evaluationComplete&&q.status===0,'Incomplete comparison');
      const sameQuote=after.every(q=>JSON.stringify(q.quote)===JSON.stringify(c.before[0].quote));
      const count=(g,options)=>options.reduce((n,i)=>n+(g.nodes[Number(i)].next.length?count(g,g.nodes[Number(i)].next):1),0);
      let duplicatePaths=0,invalidPaths=0;const seen=new Set();
      for(const item of c.prepared.groups){
        const g=item.group,visit=(options,prefix)=>{for(const i of options){
          const node=g.nodes[Number(i)],p=[...prefix,item.legs[Number(node.leg)]];
          if(node.next.length){visit(node.next,p);continue;}
          const route=c.eo?p.reverse():p,tokens=[route[0].tokenIn,...route.map(l=>l.tokenOut)].map(t=>t.toLowerCase());
          if(new Set(tokens).size!==tokens.length||route.some((l,j)=>j&&l.tokenIn.toLowerCase()!==route[j-1].tokenOut.toLowerCase()))++invalidPaths;
          const key=JSON.stringify(route).toLowerCase();if(seen.has(key))++duplicatePaths;seen.add(key);
        }};visit(g.roots,[]);
      }
      comparisons.push({source:input,block:c.block,sample:c.sample,eo:c.eo,
        groups:c.prepared.groups.length,paths:c.prepared.groups.reduce((n,g)=>n+count(g.group,g.group.roots),0),
        before:summarize(c.before),after:summarize(after),sameQuote,duplicatePaths,invalidPaths});
    }continue;
  }
  if(report.cases.some(c=>c.servicePolicy)){
    for(const c of report.cases){
      assert.ok(c.greedy.every(q=>q.evaluationComplete&&q.status===0),'Incomplete service comparison');
      serviceRows.push({source:input,block:c.block,sample:c.sample,eo:c.eo,baselinePaths:c.routes.length,rounds:c.greedy.length,
        ...c.summary,checks:c.greedy[0].calls.reduce((n,q)=>n+Number(q.checks),0),probes:c.greedy[0].calls.reduce((n,q)=>n+Number(q.probes),0)});
    }continue;
  }
  if (report.replay) {
    for (const c of report.cases) for (const v of c.variants) {
      const summarize = measurements => measurements.length ? {
        gas: measurements[0].gas, ms: measurements.map(x => x.ms).sort((a,b)=>a-b)[Math.floor(measurements.length/2)],
        rpc: 1, rounds: measurements.length, complete: measurements.every(x=>x.evaluationComplete && x.status===0),
        sameQuote: measurements.every(x=>x.sameQuote), boundedSkips: measurements[0].boundedSkips ?? '0',
        probes: measurements[0].probes, fullChecks: measurements[0].fullChecks } : undefined;
      for (const x of [...v.before, ...v.rounds]) assert.equal(x.rpc, 1);
      replays.push({source:input,block:c.block,sample:c.sample,eo:c.eo,amount:c.amount,keep:v.keep,
        paths:v.paths,gasLimit:report.layeredGas,beforeGasLimit:report.compareGas??report.layeredGas,
        before:summarize(v.before),after:summarize(v.rounds),
        beforeError:v.beforeError,error:v.error});
    }
    continue;
  }
  for (const c of report.cases) for (const f of c.formulas) {
    const measured = f.greedy[0];
    if (measured) {
      assert.equal(measured.rpc, 1, 'Layered mode must use exactly one quote RPC');
      assert.equal(measured.newCombination, false);
      if (!f.greedyError) assert.equal(measured.evaluationComplete, true);
    }
    rows.push({ source: input, block: c.block, scope: report.scope, sample: c.sample, eo: c.eo,
      amount: c.amount, keep: f.keep, gasLimit: report.layeredGas, baseline: c.summary.baseline,
      whole: f.summary.whole, layered: f.summary.greedy, error: f.greedyError,
      pools: [f.poolIdsBefore.length, f.poolIdsAfter.length], routes: [c.routes.length, f.routes.length],
      groups: measured?.groups.length, probes: measured?.probes, cacheHits: measured?.cacheHits,
      fullChecks: measured?.fullChecks, compositionMismatches: measured?.compositionMismatches,
      originalWinnerPresent: f.originalWinnerPresent,
      exactQuote: measured ? JSON.stringify(measured.quote) === JSON.stringify(c.baseline[0].quote) : null,
      rounds: f.greedy.length, requestBytes: measured?.requestBytes, trieNodes: measured?.trieNodes });
  }
}
if(streamRows.length){
  assert.equal(rows.length+replays.length+serviceRows.length+comparisons.length+filterRows.length,0,'Do not mix comparison formats');
  const label=t=>({'0xe15b133698a9e847d58036336179fc2045a47777':'太空狗','0x82741f086b0d87b1430400ea259d703c5dc37777':'妖蝶',
    '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c':'WBNB','0x55d398326f99059ff775485246999027b3197955':'USDT','0x0000000000000000000000000000000000000000':'BNB'}[t.toLowerCase()]??t);
  const range=xs=>[...new Set(xs.map(String))].join(' / '),seconds=n=>(n/1000).toFixed(3),gas=q=>range(q.gas.map(n=>(Number(n)/1e6).toFixed(3)));
  const lines=['# 分批候选失败腿复用与同路径去重：本地对照','',
    '逐样本锁定一个新鲜 BSC 区块，按此前真实后端 NDJSON 到达时间重放；前端读取器持续接收，真实 RPC 进行中到达的候选进入队列，再按正式游标逻辑报价。前后交替多轮。没有等待收齐后统一报价。',
    '来源与深度等待使用记录时序，并非重新测量后端冷缓存；链上数量、Gas 和网络耗时是本轮实际 eth_call。BSC 快报使用记录的快报路线，在同块重新报价；不把历史报价金额当基准。',
    '前后唯一允许路径和池集合逐项一致、最终报价对象（含计划）完全一致。Gas 为执行计量，不含交易固有/calldata Gas；未签名、未部署、未切换地址。','',
    '| 买入样本 | 方向/金额 | 区块 | 唯一路径/池 | Layered RPC 前→后 | 累计 Layered MGas 前→后 | 分批流程秒 前→后 | Layered 调用耗时秒 前→后 |',
    '|---|---|---:|---|---|---|---|---|'];
  for(const r of streamRows)lines.push(`| ${label(r.sample.token)} | ${r.eo?'EO 目标':'EI 输入'} ${r.sample.amount} ${r.eo?label(r.sample.token):'USDT'} | ${BigInt(r.block)} | ${r.before.uniquePaths}/${r.before.pools} | ${range(r.before.layeredRpc)}→${range(r.after.layeredRpc)} | ${gas(r.before)}→${gas(r.after)} | ${seconds(r.before.ms)}→${seconds(r.after.ms)} | ${seconds(r.before.quoteMs)}→${seconds(r.after.quoteMs)} |`);
  lines.push('','分批流程时间含记录的来源/深度等待、快报报价和 Layered 报价，取各自中位数；调用耗时列仅加总 Layered 阶段。普通网络波动不算代码收益。不同来源批次仍可产生多次调用。','',
    '| 样本/方向 | 首报秒 前→后 | 总报价 RPC 前→后（含快报） | 单次最大 MGas 后 | 最终结果（最小单位，前后相同） |','|---|---|---|---:|---|');
  for(const r of streamRows)lines.push(`| ${label(r.sample.token)} ${r.eo?'EO':'EI'} | ${seconds(r.before.firstMs)}→${seconds(r.after.firstMs)} | ${range(r.before.rpc)}→${range(r.after.rpc)} | ${(r.after.maxGas/1e6).toFixed(3)} | ${r.eo?r.after.quote.amountIn+' USDT 输入':r.after.quote.amountOut+' 输出'} |`);
  for(const r of streamRows){lines.push('',`## ${label(r.sample.token)} ${r.eo?'EO':'EI'}`,'',`候选事件到达毫秒：${r.arrivals.map(Math.round).join('、')}；每版本 ${r.rounds} 轮。`,'',
    '| 版本/批次 | 开始毫秒 | 组数 | 调用 Gas | 完整复核数 | 探测数/命中数 |','|---|---:|---:|---|---|---|');
    for(const version of ['before','after'])r[version].stages.forEach((s,i)=>{
      lines.push(`| ${version}/${i+1} | ${Math.round(s.at)} | ${s.groups} | ${s.calls.map(c=>c.gas).join('、')} | ${s.calls.map(c=>c.checks).join('、')} | ${s.calls.map(c=>`${c.probes}/${c.hits}`).join('、')} |`);
    });
    for(const version of ['before','after'])r[version].stages.forEach((s,i)=>lines.push('',`${version} 第 ${i+1} 批币序：${s.currencies.map(c=>c.map(label).join(' → ')).join('；')}。`));
    const tokens=r.after.quote.plan.segments.flatMap((s,i)=>s.segment.params.tokens.slice(i?1:0));
    lines.push('',`最终路径：${tokens.map(label).join(' → ')}。`);
  }
  lines.push('','原始报告保留每个事件批次、腿 ABI 参数、全部组及逐次 RPC 返回值，便于核验重复与续报。','',...inputs.map(p=>`- [${path.basename(p)}](./${path.basename(p)})`),'');
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,lines.join('\n'),{flag:'wx'});
  await fs.writeFile(output.replace(/\.md$/,'.json'),JSON.stringify({rows:streamRows},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({scenarios:streamRows.length,sameQuote:true,sameCoverage:true}));process.exit(0);
}
if(filterRows.length){
  assert.equal(rows.length+replays.length+serviceRows.length+comparisons.length,0,'Do not mix comparison formats');
  if(filterRows.every(r=>r.routePolicy==='native-common-bridge')){
    const summary={scenarios:filterRows.length,twoRpc:filterRows.filter(r=>r.depth.rpc+r.afterQuote.rpc===2).length,
      excludedPreviousWinners:filterRows.filter(r=>r.previousWinnerAllowed===false).length,
      regressionsWithinPolicy:filterRows.filter(r=>r.previousWinnerAllowed!==false&&r.worsePrevious).length,
      originalWinnerPresent:filterRows.filter(r=>r.originalWinnerPresent).length};
    const fmt=q=>`${(Number(q.gas)/1e6).toFixed(3)} / ${(q.ms/1000).toFixed(3)} / ${q.rpc}`;
    const label=a=>({'0x55d398326f99059ff775485246999027b3197955':'USDT','0x0000000000000000000000000000000000000000':'BNB',
      '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c':'WBNB','0x2170ed0880ac9a755fd29b2688956bd959f933f8':'ETH（BSC 代币）',
      '0x87033d521f1a5db206860f2688ca161719f85187':'A'}[a.toLowerCase()]??a);
    const lines=['# 常用币仅经主币中转与 Infinity 身份修复：本地对照','',
      '- 本轮重新采集真实来源；前后共用同一份来源池清单，各方向使用同一区块。没有混入历史池身份或旧测试的常用币集合，也没有额外常用币互探。',
      '- 改前为旧连接规则，改后为常用币之间只允许主币/W主币作为中间币。前后均使用跨协议单腿公式赢家和同一 LayeredPathQuoter；没有恢复逐条完整路径模拟。',
      '- PoolKey 修复同时应用于前后两列，避免将身份恢复收益误算成连接规则收益。身份由来源字段本地构造并核对 PoolId。',
      '- EI 为 1 USDT 买入 A；EO 以对应 EI 基准输出为目标。仅此样本，不是买卖双向或全市场证明。',
      '- 报价三轮取中位数；深度各一次。Gas 为测量包装内执行量，不含固有/calldata Gas。每次 eth_call 上限 5000 万。',
      `- ${summary.scenarios} 个场景完成；深度＋报价均两次 RPC：${summary.twoRpc}。旧赢家因新连接规则被排除：${summary.excludedPreviousWinners}；仍符合规则的旧赢家变差：${summary.regressionsWithinPolicy}。`,'',
      '| 区块/方向 | 来源提示前→后 | 有效池前→后 | 币序前→后 | 筛后唯一池前→后 | 唯一腿前→后 |','|---|---:|---:|---:|---:|---:|'];
    for(const r of filterRows)lines.push(`| ${r.block}/${r.eo?'EO':'EI'} | ${r.beforeSourceHints}→${r.sourceHints} | ${r.beforeInputPools}→${r.inputPools} | ${r.before.groups}→${r.after.groups} | ${r.before.pools}→${r.after.pools} | ${r.before.legs}→${r.after.legs} |`);
    lines.push('','| 区块/方向 | 改前深度 MGas/秒/RPC | 改后深度 MGas/秒/RPC | 改前报价 MGas/秒/RPC | 改后报价 MGas/秒/RPC | 新流程深度＋报价秒 |','|---|---|---|---|---|---:|');
    for(const r of filterRows)lines.push(`| ${r.block}/${r.eo?'EO':'EI'} | ${fmt(r.beforeDepth)} | ${fmt(r.depth)} | ${fmt(r.beforeQuote)} | ${fmt(r.afterQuote)} | ${((r.depth.ms+r.afterQuote.ms)/1000).toFixed(3)} |`);
    lines.push('','## 报价与路径变化','','| 方向 | 改前最小单位数量 | 改后最小单位数量 | 差异 |','|---|---:|---:|---|');
    for(const r of filterRows){const a=BigInt(r.afterQuote.amount),b=BigInt(r.beforeQuote.amount),diff=Number(a-b)/Number(b)*100;
      lines.push(`| ${r.block}/${r.eo?'EO 输入':'EI 输出'} | ${b} | ${a} | ${diff>=0?'+':''}${diff.toFixed(5)}% |`);}
    for(const r of filterRows)lines.push('',`- ${r.block}/${r.eo?'EO':'EI'} 改前：${r.beforeRoute.map(label).join(' → ')}；符合新规则：${r.previousWinnerAllowed?'是':'否'}。`,
      `- ${r.eo?'EO':'EI'} 改后：${r.afterRoute.map(label).join(' → ')}。`);
    lines.push('',summary.excludedPreviousWinners?
      '部分区块的旧赢家经过另一常用币 ETH，被新规则明确排除；其他区块的赢家未变。数量差异如实保留，不能表述为全范围最优不变。':
      '本轮区块前后赢家一致；规则仍可能排除经过其他常用币的更优路线，不能表述为全范围最优保证。',
      '','## 实际传入的新币序','');
    for(const s of filterRows[0].after.sequences)lines.push(`- ${s.currencies.map(label).join(' → ')}`);
    lines.push('','仍有不能公式建模的 Hook 等选项留在单腿内。业务传唯一腿及后续关系，不展开各腿池选项相乘；原始报告的 paths 仅为诊断展开计数。');
    const live=[...new Map(filterRows.map(r=>[r.sourceReport,r.sourceCollection])).entries()];
    for(const [file,collection] of live){lines.push('','## 来源采集','',`文件：${file}；采集时间：${new Date(collection.collectedAt).toISOString()}。`,'',
      '| 来源 | 毫秒 | 池 | 有序路线 | 状态 |','|---|---:|---:|---:|---|');
      for(const r of collection.rows)lines.push(`| ${r.source} | ${r.ms} | ${r.pools??0} | ${r.routes??0} | ${r.error??(r.complete?'完成':'部分')} |`);}
    lines.push('','为固定对照输入，采集报告等待本轮来源结束；生产服务按来源增量交付。上述深度＋报价时间不含来源等待，不是浏览器端到端首报时间。',
      '诊断查块、基准报价和重复对照不计入新业务每批两次 RPC。没有部署、签名或广播。','',...inputs.map(p=>`- [${path.basename(p)}](./${path.basename(p)})`),'');
    await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,lines.join('\n'),{flag:'wx'});
    await fs.writeFile(output.replace(/\.md$/,'.json'),JSON.stringify({summary,rows:filterRows},null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify(summary));process.exit(0);
  }
  const summary={scenarios:filterRows.length,originalWinnerPresent:filterRows.filter(r=>r.originalWinnerPresent).length,
    previousWinnerPresent:filterRows.filter(r=>r.previousWinnerPresent).length,worsePrevious:filterRows.filter(r=>r.worsePrevious).length,
    sameQuote:filterRows.filter(r=>r.sameQuote).length,twoRpc:filterRows.filter(r=>r.depth.rpc+r.afterQuote.rpc===2).length};
  const fmt=q=>`${(Number(q.gas)/1e6).toFixed(3)} / ${(q.ms/1000).toFixed(3)} / ${q.rpc}`;
  const pairStats=x=>x.pairs?`${x.pairs.length} / ${x.pairs.reduce((n,p)=>n+p.modelled,0)} / ${x.pairs.reduce((n,p)=>n+p.unmodelled,0)}`:'—';
  const lines=['# 同币对跨协议单赢家：本地同块对照','',
    '- 每组 EI/EO 使用相同新鲜链状态、金额和上下文；前后均为当前 LayeredPathQuoter，不恢复完整路径逐条模拟。报价三轮取中位数。',
    '- 改前按协议/fee 分别保留公式赢家；改后每方向币对的可估算池跨协议/fee 统一选一个，整数并列稳定取一个。前后统一参考金额、输入池清单与合法币序相同。',
    '- 全部场景以 USDT 买入目标币，EI 固定 USDT 输入，EO 目标为对应 EI 基准输出；没有反向卖出或内盘/子母币真实链测试。',
    '- 固定清单来自历史 58 USDT 来源采集，本轮重新读深度并按 1/100 USDT 报价；标注 sourceReport 的场景改用本轮实时来源身份，未混入历史连接池。两个来源范围不可互作赢家保留或提速证明，均非浏览器端到端。',
    '- 深度走真实后端 PoolState 模块。新版不读取主入口收费配置；旧公式所需配置仅为对照准备。Gas 为包装内执行量，不含固有/calldata Gas；报价 Gas 为全部 5000 万预算续报累计。',
    '- 参考金额只按已读池内价换算，不沿候选路径传递公式成交量。币序不是协议/fee 组合；业务只传唯一腿和连接关系。特殊池只增加其所属腿的真实报价选项。',
    `- ${summary.scenarios} 场景完成；原产品赢家保留 ${summary.originalWinnerPresent}，改前筛选赢家保留 ${summary.previousWinnerPresent}，最终报价变差 ${summary.worsePrevious}；前后最终数量/计划完全一致 ${summary.sameQuote}，达到总计两次 RPC ${summary.twoRpc}。`,'',
    '| 样本 | 方向 | 输入池 | 币序前→后 | 唯一池前→后 | 唯一腿前→后 | 深度 MGas/秒/RPC | 改前报价 MGas/秒/RPC | 改后报价 MGas/秒/RPC | 总 RPC | 改前赢家/最终计划 |',
    '|---|---|---:|---|---|---|---|---|---|---:|---|'];
  for(const r of filterRows)lines.push(`| ${r.sample}${r.sourceReport?'（实时来源）':''} | ${r.eo?'EO':'EI'} | ${r.inputPools} | ${r.before.groups}→${r.after.groups} | ${r.before.pools}→${r.after.pools} | ${r.before.legs}→${r.after.legs} | ${fmt(r.depth)} | ${fmt(r.beforeQuote)} | ${fmt(r.afterQuote)} | ${r.depth.rpc+r.afterQuote.rpc} | ${r.previousWinnerPresent?'保留':'缺失'}/${r.sameQuote?'一致':'不同'} |`);
  lines.push('','## 单腿筛选与特殊选项','','方向币对数 / 可估算选项数 / 不能可靠估算选项数；包含同一池的不同方向，不等于唯一物理池数。','','| 样本 | 方向 | 改前 | 改后 | 展开组合（仅诊断） |','|---|---|---|---|---|');
  for(const r of filterRows)lines.push(`| ${r.sample}${r.sourceReport?'（实时来源）':''} | ${r.eo?'EO':'EI'} | ${pairStats(r.before)} | ${pairStats(r.after)} | ${r.before.paths}→${r.after.paths} |`);
  const live=[...new Map(filterRows.filter(r=>r.sourceReport).map(r=>[r.sourceReport,r.sourceCollection])).entries()];
  for(const [file,collection] of live){lines.push('','## 本轮来源采集','',`身份文件：${file}；采集时间：${new Date(collection.collectedAt).toISOString()}。`,'','| 来源 | 毫秒 | 池 | 有序路线 | 状态 |','|---|---:|---:|---:|---|');
    for(const r of collection.rows)lines.push(`| ${r.source} | ${r.ms} | ${r.pools??0} | ${r.routes??0} | ${r.error??(r.complete?'完成':'部分')} |`);
    lines.push('','来源返回池提示不等于具有完整可报价身份。身份不足的提示按当前约定跳过、不补查；本报告的赢家保留只相对于这次输入清单，不能代表保留了历史清单或全市场赢家。');}
  lines.push('','## 最终数量（最小单位）','','| 样本 | 方向 | 改前 | 改后 |','|---|---|---:|---:|');
  for(const r of filterRows)lines.push(`| ${r.sample} | ${r.eo?'EO 所需输入':'EI 输出'} | ${r.beforeQuote.amount} | ${r.afterQuote.amount} |`);
  lines.push('','## 边界','',
    '- 测量总计只包括同一批候选的深度与报价；诊断性查区块/旧公式收费配置、原产品基准报价、重复对照不算新版每轮业务请求。来源增量批次仍需另行统计。',
    '- 动态费、自定义结算和无法模型化的池仍真实报价，不能靠删除它们声称已达到一次 PathQuoter。',
    '- 池选项变少不保证全部样本 Gas 或网络耗时都下降；应逐行核对，不能用平均值掩盖反例。',
    '- 固定费 Hook 的可建模边界另有 EI/EO 回归；本批真实 BSC 重样本中可建模非零 Hook 不多，不能把其结果当作任意固定费 Hook 的验证。',
    '- 不部署，不签名；保留样本与计划，不承诺全市场全局最优。','',...inputs.map(p=>`- [${path.basename(p)}](./${path.basename(p)})`),'');
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,lines.join('\n'),{flag:'wx'});
  await fs.writeFile(output.replace(/\.md$/,'.json'),JSON.stringify({summary,rows:filterRows},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(summary));process.exit(0);
}
if(comparisons.length){
  assert.equal(rows.length+replays.length+serviceRows.length,0,'Do not mix comparison formats');
  const summary={scenarios:comparisons.length,sameQuote:comparisons.filter(r=>r.sameQuote).length,
    duplicatePaths:comparisons.reduce((n,r)=>n+r.duplicatePaths,0),invalidPaths:comparisons.reduce((n,r)=>n+r.invalidPaths,0)};
  const fmt=q=>`${(Number(q.gas)/1e6).toFixed(3)} / ${(q.ms/1000).toFixed(3)} / ${q.rpc}`;
  const name=r=>r.sample.startsWith('0x8703')?'A / 1 USDT':r.sample.startsWith('0xb305')?
    `B / ${r.sample.includes('100USDT')?'100':'1'} USDT`:r.sample.startsWith('0xb2d9')?'C / 1 USDT':r.sample;
  const lines=['# EO 续报重复计算优化：同覆盖对照','',
    '- A：0x87033d521f1a5db206860f2688ca161719f85187；B：0xb305e6954e4e0cd021c06ec355681abc8a00dbd7；C：0xb2d97c4ed2d0ef452654f5cab3da3735b5e6f3ab。',
    `- 区块：${[...new Set(comparisons.map(r=>r.block))].join('、')}；改前/改后使用完全相同的金额、上下文、池、方向树和区块。没有缩减候选覆盖。`,
    '- 每次外层最多 5000 万 Gas，表内 Gas 为全部续报累计执行量，不含固有/calldata Gas。耗时为报价阶段多轮中位数，不含来源及深度准备。',
    '- 合约通过本地 runtime 的只读 eth_call 覆盖验证；没有部署。与原产品较窄候选集的对照另存于原始 SERVICE 报告，不混算为本次提速。',
    `- ${summary.scenarios} 个场景全部完成，其中 ${summary.sameQuote} 个场景最终报价对象及执行计划完全一致。`,
    `- 枚举诊断：重复完整路径 ${summary.duplicatePaths}，断腿或重复币循环 ${summary.invalidPaths}；枚举只用于本地验证，业务仍逐腿报价。`,'',
    '| 样本 | 方向 | 币序组 / 允许组合 | 改前 MGas / 秒 / RPC | 改后 MGas / 秒 / RPC | 报价/计划一致 | 轮次（前/后） |',
    '|---|---|---:|---|---|---|---|'];
  for(const r of comparisons)lines.push(`| ${name(r)} | ${r.eo?'EO':'EI'} | ${r.groups} / ${r.paths} | ${fmt(r.before)} | ${fmt(r.after)} | ${r.sameQuote?'是':'否'} | ${r.before.rounds}/${r.after.rounds} |`);
  lines.push('','## 最终数量（代币最小单位）','','| 样本 | 方向 | 改前 | 改后 |','|---|---|---:|---:|');
  for(const r of comparisons)lines.push(`| ${name(r)} | ${r.eo?'EO 输入':'EI 输出'} | ${r.before.amount} | ${r.after.amount} |`);
  lines.push('','## 结论与边界','',
    '- 续报复用同块的已完成单腿结果，未完成探测不保存为池失败。哈希索引降低重复缓存检索成本；保留最终整路复核。',
    '- 候选池及允许组合不变。没有恢复全量路径逐条模拟，也没有靠提高单次 5000 万上限完成。',
    '- 先前一次 RPC 的原型使用较窄清单，不能推定当前完整候选也一次完成。独立高成本 EO 仍占预算；样本通过不代表任意 Hook 的全市场最优证明。',
    '- 公共节点网络耗时有抖动，不能把 Gas 降幅等同浏览器端到端提速。部分小场景 Gas 可能轻微增加，应保留原始结果。','',
    ...inputs.map(p=>`- [${path.basename(p)}](./${path.basename(p)})`),'');
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,lines.join('\n'),{flag:'wx'});
  await fs.writeFile(output.replace(/\.md$/,'.json'),JSON.stringify({summary,rows:comparisons},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(summary));process.exit(0);
}
if(serviceRows.length){
  assert.equal(rows.length+replays.length,0,'Do not mix comparison formats');
  const summary={scenarios:serviceRows.length,worse:serviceRows.filter(r=>r.layered.worse).length,
    winnerRetained:serviceRows.filter(r=>r.originalWinnerPresent).length,samePlan:serviceRows.filter(r=>r.layered.samePlan).length};
  const fmt=q=>`${(Number(q.gas)/1e6).toFixed(3)} / ${(q.ms/1000).toFixed(3)} / ${q.rpc}`;
  const lines=['# 新候选规则与前端逐腿报价接入实测','',
    '- BSC 同块只读 eth_call；每次外层最多 5000 万 Gas。没有部署或发送交易。',
    '- 基线是当前产品过滤后的整路报价；新规则覆盖更多允许组合，两列候选范围不同，不作为纯算法同覆盖提速证明。新逻辑只传逐腿方向树，表中组合数由验证程序展开计数。',
    '- 基线每场景一次，新流程三次取中位数。延迟仅含前端报价，Gas 为多次续报累计，均不含来源与深度准备。',
    '- 续报重新核验一条 EO 已有赢家以提供可行上界，不重跑已完成组；不恢复全量路径逐条模拟。',
    `- ${summary.scenarios} 场景完成，原赢家保留 ${summary.winnerRetained}，最终报价变差 ${summary.worse}，最终计划相同 ${summary.samePlan}。`,'',
    '| 样本 | 方向 | 原路径→新允许组合 | 新币序组/唯一腿 | 基线 MGas / 秒 / RPC | 新 MGas / 秒 / RPC | 最终数量差（最小单位） | 整路复核次数 |',
    '|---|---|---:|---|---|---|---:|---:|'];
  for(const r of serviceRows)lines.push(`| ${r.sample} | ${r.eo?'EO':'EI'} | ${r.baselinePaths}→${r.paths} | ${r.groups}/${r.legs} | ${fmt(r.baseline)} | ${fmt(r.layered)} | ${r.layered.amountDelta} | ${r.checks} |`);
  lines.push('','EI 数量增加、EO 输入减少表示报价改善。完整候选仍可能需要多个 RPC；本次未缩减未知 Hook 或不同 fee 的覆盖。',
    '','报告不代替 MySQL/Redis 实例、多用户压力、CDN 流式传输和浏览器端到端测量。','',...inputs.map(p=>`- [${path.basename(p)}](./${path.basename(p)})`),'');
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,lines.join('\n'),{flag:'wx'});
  await fs.writeFile(output.replace(/\.md$/,'.json'),JSON.stringify({summary,rows:serviceRows},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(summary));process.exit(0);
}
if (replays.length) {
  assert.equal(rows.length,0,'Do not mix fresh baseline and prototype replay report formats');
  const fmt = x => x ? `${(Number(x.gas)/1e6).toFixed(3)} / ${(x.ms/1000).toFixed(3)} / ${x.rpc}` : '未测';
  const summary={variants:replays.length,completed:replays.filter(r=>!r.error&&r.after?.complete).length,
    sameQuote:replays.filter(r=>!r.error&&r.after?.complete&&r.after.sameQuote).length,
    budget50M:{tested:replays.filter(r=>r.gasLimit==='50000000').length,
      completed:replays.filter(r=>r.gasLimit==='50000000'&&!r.error&&r.after?.complete).length}};
  const lines=['# 新 PathQuoter EI/EO 优化对照','',
    `- 区块 ${[...new Set(replays.map(r=>r.block))].join('、')}，各场景使用同一公式预筛清单；没有添加或删除输入池及候选路径。`,
    '- 新旧原型分别多轮取中位数；每次报价恰好一次 eth_call。耗时不含来源/深度准备。',
    '- Gas 为包装内执行计量，不含固有/calldata Gas。50M 是真实外层调用限制；200M 仅作诊断。',
    `- 50M 实测 ${summary.budget50M.tested} 组，${summary.budget50M.completed} 组完整返回；其余失败不可计为成功。`,
    '- “原型前”是本轮改动前 LayeredPathQuoter；“一致”比较完整报价对象及执行计划与既有整路基线。',
    '- 公开 RPC 存在耗时抖动；Gas 改善不能等同端到端延迟保证。失败返回不能当作提速。','',
    '| 样本 | EI/EO | 档位 | 路径数 | 前/后外层 MGas | 原型前 MGas / 秒 / RPC | 原型后 MGas / 秒 / RPC | 数量/计划一致 | 下界跳过 |',
    '|---|---|---:|---:|---:|---|---|---|---:|'];
  for(const r of replays)lines.push(`| ${r.sample} | ${r.eo?'EO':'EI'} | ${r.keep} | ${r.paths} | ${Number(r.beforeGasLimit)/1e6} / ${Number(r.gasLimit)/1e6} | ${r.beforeError?'未完成':fmt(r.before)} | ${r.error?'未完成':fmt(r.after)} | ${r.error?'未完成':r.after?.complete&&r.after?.sameQuote?'是':'否'} | ${r.after?.boundedSkips??'—'} |`);
  lines.push('','## 验证边界','',
    '- 输入来自已保存的同块对照清单，不能代表全市场或任意新状态。每个场景分别核对完成状态、数量与执行计划。',
    '- 公式预筛与逐腿贪心的原有边界不变。分项诊断用于定位 Gas，不替代关闭分析开关后的真实预算对照。','',
    ...inputs.map(p=>`- [${path.basename(p)}](./${path.basename(p)})`),'');
  await fs.mkdir(path.dirname(output),{recursive:true});
  await fs.writeFile(output,lines.join('\n'),{flag:'wx'});
  const jsonPath=output.replace(/\.md$/,'.json');assert.notEqual(jsonPath,output);
  await fs.writeFile(jsonPath,JSON.stringify({summary,rows:replays},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(summary));process.exit(0);
}
const successful = rows.filter(r => !r.error && r.layered);
const summary = { variants: rows.length, successful: successful.length, failed: rows.length - successful.length,
  originalWinnerPresent: rows.filter(r => r.originalWinnerPresent).length,
  exactQuote: successful.filter(r => r.exactQuote).length,
  samePlan: successful.filter(r => r.layered.samePlan).length,
  worse: successful.filter(r => r.layered.worse).length,
  compositionMismatches: successful.reduce((n, r) => n + r.compositionMismatches, 0) };
const fmt = q => q ? `${(Number(q.gas) / 1e6).toFixed(3)} / ${(q.ms / 1000).toFixed(3)} / ${q.rpc}` : '—';
const name = r => r.sample.startsWith('0x8703') ? 'A / 1 USDT' : r.sample.startsWith('0xb305') ?
  `B / ${r.sample.includes('100USDT') ? '100' : '1'} USDT` : r.sample.startsWith('0xb2d9') ? 'C / 1 USDT' : r.sample === 'USDT-BNB' ? 'USDT→BNB' : r.sample;
const lines = ['# 单次调用 PathQuoter 本地对照', '',
  `共 ${summary.variants} 组档位对照，${summary.successful} 组完成、${summary.failed} 组未完成；完成组中 ${summary.exactQuote} 组报价对象完全相同、${summary.samePlan} 组执行计划相同、${summary.worse} 组报价变差。`, '',
  '- A：0x87033d521f1a5db206860f2688ca161719f85187；B：0xb305e6954e4e0cd021c06ec355681abc8a00dbd7；C：0xb2d97c4ed2d0ef452654f5cab3da3735b5e6f3ab。',
  `- 区块：${[...new Set(rows.map(r => r.block))].join('、')}。A 为单轮扩大对照；B/C/原生币常规测试为三轮；B 高预算补测为单轮。`,
  '- 合约仅使用 eth_call 代码覆盖；没有部署、签名、改动生产配置。',
  '- 公式保留 1/3 个可建模池仅为实验档位，等值及未知保留。币种顺序和身份范围沿既有夹具，非全市场最优证明。',
  '- 每个场景按同一区块比较。共同准备另含收费配置与批量深度读取，不计入下表；EO 目标取对应 EI 基线输出。',
  '- Gas 为计量包装内执行消耗（百万），含合约内报价、重试和返回编码，不含交易固有/calldata Gas。整路累计 Gas 可跨多次 RPC。',
  '- 秒数为报价阶段实测；含请求构造及校验，不含来源等待/前端端到端。多轮取中位数；一次采样仅作单次记录。',
  '- 新原型在一次 RPC 内完成逐腿、整路复核和最终比较；失败不拆批、不把部分结果记为成功。指定较高外层 Gas 只作诊断，不代表现有产品 RPC 能承载。', '',
  '| 样本 | 方向 | 保留档位 | 外层预算 | 池数前→后 | 路线前→后 | 原整路 MGas / 秒 / RPC | 筛后整路 MGas / 秒 / RPC | 新单次调用 MGas / 秒 / RPC | 原赢家/最终计划 |',
  '|---|---|---:|---:|---|---|---|---|---|---|'];
for (const r of rows) lines.push(`| ${name(r)} | ${r.eo ? 'EO' : 'EI'} | ${r.keep} | ${Number(r.gasLimit) / 1e6}M | ${r.pools.join('→')} | ${r.routes.join('→')} | ${fmt(r.baseline)} | ${fmt(r.whole)} | ${r.error ? '未完成：' + r.error.message : fmt(r.layered)} | ${r.originalWinnerPresent ? '保留' : '丢失'} / ${r.error ? '无法确认' : r.layered.samePlan ? '一致' : '不同'} |`);
lines.push('', '## 诊断与证据', '', '| 样本 | 方向/档位/预算 | 组数 | 单腿探测 | 缓存命中 | 整路复核 | 单腿合成差异 | 完成轮次 |', '|---|---|---:|---:|---:|---:|---:|---:|');
for (const r of rows) lines.push(`| ${name(r)} | ${r.eo ? 'EO' : 'EI'} / ${r.keep} / ${Number(r.gasLimit) / 1e6}M | ${r.groups ?? '—'} | ${r.probes ?? '—'} | ${r.cacheHits ?? '—'} | ${r.fullChecks ?? '—'} | ${r.compositionMismatches ?? '—'} | ${r.rounds} |`);
lines.push('', ...inputs.map(p => `- [${path.basename(p)}](./${path.basename(p)})`), '');
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, lines.join('\n'));
const jsonPath = output.replace(/\.md$/, '.json');
assert.notEqual(jsonPath, output);
await fs.writeFile(jsonPath, JSON.stringify({ summary, rows }, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(summary));
