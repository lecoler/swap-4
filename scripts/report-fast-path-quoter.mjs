import fs from 'node:fs/promises';
import path from 'node:path';

// Merge final chain runs of the same bytecode into a reviewable local report.
const args = process.argv.slice(2);
const outputIndex = args.indexOf('--output');
const requestedOutput = outputIndex < 0 ? '.tmp/fast-path-quoter/validation.md' : args.splice(outputIndex, 2)[1];
const output = path.resolve(requestedOutput);
if (!output.startsWith(path.resolve('.tmp') + path.sep) || !output.endsWith('.md')) throw Error('Expected .tmp Markdown output');
const files = args;
if (!files.length) throw Error('Pass FastPathQuoter JSON reports under .tmp');
const chains = new Map();
let hash, size, deployed;
for (const file of files) {
  const absolute = path.resolve(file);
  if (!absolute.startsWith(path.resolve('.tmp') + path.sep) || !absolute.endsWith('.json')) throw Error('Expected .tmp JSON report');
  const report = JSON.parse(await fs.readFile(absolute, 'utf8'));
  if (hash && hash !== report.sourceHash) throw Error('Reports use different compiler inputs');
  const usesDeployed = report.note.includes('with deployed FastPathQuoter');
  if (deployed !== undefined && deployed !== usesDeployed) throw Error('Do not mix deployed and code-override runs');
  deployed = usesDeployed;
  hash = report.sourceHash; size = report.runtimeBytes;
  for (const chain of report.chains) chains.set(chain.chainId, { ...chain, file: absolute });
}
const names = { 56: 'BSC', 1: 'Ethereum', 8453: 'Base', 42161: 'Arbitrum', 196: 'X Layer', 4663: 'Robinhood' };
const short = address => `${address.slice(0, 8)}…${address.slice(-6)}`;
const range = values => `${Math.min(...values)}–${Math.max(...values)}`;
const lines = [
  `# FastPathQuoter ${deployed ? '部署后六链只读' : '本地六链'}验证`,
  '',
  `编译输入 Hash：\`${hash}\`；运行时代码：${size} 字节。`,
  '',
  `${deployed ? '使用实际部署的 FastPathQuoter，仅 Gas 计量器使用本地代码覆盖' : '使用真实链状态与本地代码覆盖'}，验证期间不广播交易。每个样本固定同一区块，对比 FastPathQuoter.quote（一次 RPC）和 prepare + 已部署 LayeredPathQuoter（两次 RPC）。基线使用相同快报搜索与筛选规则，验证的是组合调用等价性，不代表全市场最优或覆盖所有特殊币。`,
  '',
  'Gas 为测量包装器记录的调用执行 Gas，不含交易固有 Gas；请求上限为 5000 万。耗时为实际 RPC 往返，不含链 ID/区块准备，也不是页面首屏总耗时。快报先测、两步基线后测，节点缓存及网络抖动可能影响耗时，不能把所有时间差都归因于合约。',
  '',
  '| 链 | 成功 EI/EO | Gas 范围 | 一次 RPC 耗时（ms） | 两步基线耗时（ms） | 数量及执行计划一致 |',
  '| --- | --- | --- | --- | --- | --- |',
];
for (const [id, c] of chains) {
  const done = c.cases.filter(x => !x.error && x.fast?.result.evaluationComplete && x.equal);
  lines.push(`| ${names[id]} | ${done.length}/${c.cases.length} | ${range(done.map(x => Number(x.fast.gas)))} | ${range(done.map(x => x.fast.ms))} | ${range(done.map(x => x.baseline.ms))} | ${done.length === c.cases.length && !c.error ? '是' : '存在未通过项'} |`);
}
for (const [id, c] of chains) {
  lines.push('', `## ${names[id]}`, '', `区块：${BigInt(c.block).toString()}。准备 RPC：${c.setupRpc}。[原始报告](${c.file.replaceAll('\\', '/')})。`, '');
  const addresses = [...new Set(c.cases.flatMap(x => [x.tokenIn, x.tokenOut]))];
  for (const token of addresses) lines.push(`- ${short(token)}：\`${token}\``);
  lines.push('', '金额均以各币最小单位列出；EO 的目标输出取对应 EI 结果，反向卖出使用买入所得数量。', '',
    '| 样本 | 模式 | 输入币 → 输出币 | 实际输入 | 实际输出 | Gas | ms | RPC | 币序数 | 结果 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const x of c.cases) {
    const q = x.fast?.result.quote;
    lines.push(`| ${x.sample} | ${x.mode} | ${short(x.tokenIn)} → ${short(x.tokenOut)} | ${q?.amountIn ?? '-'} | ${q?.amountOut ?? '-'} | ${x.fast?.gas ?? '-'} | ${x.fast?.ms ?? '-'} | ${x.fast?.rpc ?? '-'} | ${x.fast?.counts.groups ?? '-'} | ${x.error ? '失败，见原始报告' : '一致且完成'} |`);
  }
  lines.push('', '最终路线（原生币用零地址，包装转换单独列出）：', '');
  for (const x of c.cases) {
    const segments = x.fast?.result.quote?.plan.segments ?? [];
    const route = segments.map(s => s.segment.params.tokens.map(short).join(' → ')).join('；');
    lines.push(`- ${x.sample} ${x.mode}：${route || '无可用结果'}`);
  }
  const compared = c.cases.filter(x => x.unseeded);
  if (compared.length) {
    lines.push('', '固定腿参考金额对照（同区块，仅关闭内部参考模拟，其余逻辑相同；这些独立验证请求不计入一次业务报价）：', '',
      '| 样本 | 模式 | 无参考 Gas / 腿数 / 完成 | 有参考 Gas / 腿数 / 完成 | 数量与计划一致 | 报价不劣于基线 |',
      '| --- | --- | --- | --- | --- | --- |');
    for (const x of compared) lines.push(`| ${x.sample} | ${x.mode} | ${x.unseeded.gas} / ${x.unseeded.counts.legs} / ${x.unseeded.result.evaluationComplete} | ${x.fast.gas} / ${x.fast.counts.legs} / ${x.fast.result.evaluationComplete} | ${x.equalUnseeded ? '是' : '否'} | ${x.noWorseUnseeded ? '是' : '否'} |`);
  }
}
await fs.writeFile(output, lines.join('\n') + '\n');
console.log(output);
