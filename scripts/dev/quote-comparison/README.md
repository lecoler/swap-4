# 四源询价开发测试样例

此目录只用于开发期批量询价验证，不被 `src`、TypeScript build、Vite 或生产运行时引用，也不修改 `package.json` 或安装新依赖。运行产物统一写入已被 gitignore 的 `.tmp/quote-comparison/`。

## 测试目标

对 8 个用户提供的 BSC 代币，使用项目当前 common token 作为基准币，执行 Exact Input 双向询价：

- `buy`：common token 输入，目标代币输出；
- `sell`：目标代币输入，common token 输出。

比较来源固定为：

1. RouteFi：Control Chrome 在本项目 Swap 页面采集；
2. PancakeSwap：Control Chrome 在官网 Swap 页面采集；
3. Uniswap：Control Chrome 在官网 Swap 页面采集；
4. LVSwap：Control Chrome 在官网 Swap 页面采集。

四方预估数量和路径全部来自页面可见结果，以保证相同交互口径。`viem` 只在 RouteFi 页面失败后运行只读诊断，不参与数量比较或最优排名。

最终报告只保留用户关心的结果：RouteFi 是否可报价、RouteFi 失败原因、四方预估输出、兑换路径和最高报价来源。

## 第一步：生成四方 Control Chrome 采集表

默认生成全部 `8 × 7 × 2 = 112` 个 case：

```powershell
pnpm exec node scripts/dev/quote-comparison/quote-comparison.mjs prepare
```

快速验证可只选择 BNB、USDT 和买入方向：

```powershell
pnpm exec node scripts/dev/quote-comparison/quote-comparison.mjs prepare --common "BNB,USDT" --directions buy
```

如需使用内部 RPC，只在当前终端设置 `BSC_RPC_URL`。脚本不会输出或写入该 URL。

生成目录包含：

- `manifest.json`：地址校验区块、checksum、代币元数据和 case 输入；
- `browser-results.json`：RouteFi、PancakeSwap、Uniswap、LVSwap 四方待采集模板。

地址门禁会检查 EIP-55 checksum、非空 runtime、ERC-20 `symbol/decimals`，并读取 EIP-1967 implementation slot。任一目标不满足只读测试门禁时停止生成 case。

## 第二步：使用 Control Chrome 采集四个 Swap

对 `browser-results.json` 中每个 `pending` 项，按 `manifest.json` 的币对和输入量，在同一网络选择相同代币并输入相同 Exact Input 数量。RouteFi 使用本项目本地开发页面，其他三个使用各自官网。只读取页面，不连接钱包、不授权、不签名、不发送交易。

每个 case 按 `RouteFi → PancakeSwap → Uniswap → LVSwap` 连续采集后再进入下一个 case，避免先跑完某一家导致时间偏差。每个页面都要满足以下稳定条件后才记录：

- 网络为 BNB Smart Chain，输入币、输出币、方向和输入数量完全一致；
- 页面已经退出 loading，预估输出连续两次观察不再变化；RouteFi 两次观察至少间隔一个 1500ms 刷新周期；
- 记录页面可见预估输出，不使用最少获得、手工换算值或只读诊断值；
- 打开路线详情并记录实际协议与中转币；页面不提供详情时明确写 `route unavailable`；
- 输入后 30 秒仍无结果则记为失败，并原样保存页面错误提示；
- 每条结果都写入 `capturedAt`，同一 case 四方采集应尽量在 60 秒内完成。

成功结果示例：

```json
{
  "caseId": "t01-bnb-buy",
  "source": "pancakeswap",
  "status": "success",
  "amountOut": "123.456",
  "route": "BNB -> USDT -> TOKEN / PancakeSwap Infinity",
  "capturedAt": "2026-07-17T12:00:00.000Z",
  "note": null
}
```

失败结果使用 `status: "failed"`，在 `note` 中原样记录官网可见错误。`amountOut` 必须是普通十进制字符串，不能包含千分位、单位或科学计数法。

## 第三步：仅诊断 RouteFi 页面失败项

四方页面采集完成后，如果 RouteFi 存在 `status: "failed"` 的 case，运行：

```powershell
pnpm exec node scripts/dev/quote-comparison/quote-comparison.mjs diagnose --run-dir .tmp/quote-comparison/<run-id>
```

该命令只对 RouteFi 页面失败项执行 QuoteEngine `eth_call`，输出 `routefi-diagnostics.json`。诊断用于区分 UI 状态问题、无候选路线、候选全部失败和零输出，不进入四方数量比较。

## 第四步：生成对比报告

```powershell
pnpm exec node scripts/dev/quote-comparison/quote-comparison.mjs report --run-dir .tmp/quote-comparison/<run-id>
```

报告输出：

- `comparison-report.json`：机器可读完整结果；
- `comparison-report.md`：四方数量、路径、最优来源和 RouteFi 失败分析表。

## 对比口径

- 同一个 case 的四方输入币、输出币和输入数量必须完全一致；
- 四方都记录页面采集时间；尽量连续采集同一个 case，报告不声称四方来自同一区块；
- “最优”只按页面或链上返回的预估输出数量比较，不比较 gas、价格影响、滑点下限或税后实收；
- RouteFi 和其他三方都使用页面可见预估值；RouteFi 的 UI-only 展示规则因此属于本次比较口径；
- LVSwap 是报价来源，不一定是底层流动性协议，路径字段应记录其页面展示的实际协议；
- RouteFi 页面失败且其他来源成功时，再结合只读诊断的 `candidateCount`、`failedCandidateCount` 和其他来源路径区分 UI 问题、池注册缺失、V4/Infinity 覆盖缺失与 adapter/quoter 调用失败。
