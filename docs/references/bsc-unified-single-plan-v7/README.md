# BSC Unified Single Plan V7 ABI / 当前部署参考

更新时间：2026-09-01

本目录保存 BSC Mainnet（Chain ID `56`）当前部署接入所需、已经从外部临时交接材料中独立复核并纳入版本控制的
技术事实。临时交接目录可随时删除；计划、代码、测试、构建和发布不得引用或导入其中的文件。当前部署为 V26，
公共函数名与 tuple schema 继续使用 V7，因此项目领域目录和 ABI 适配器仍命名为 `single-plan-v7`。

## 合约身份

| 角色 | 当前地址 | 核验状态 |
| --- | --- | --- |
| V26 QuoteFacade | `0x65D38161De6FE7377297EF3A845C0c9Ffa312AB7` | 用户提供；EIP-55、双公共 RPC runtime/codehash、绑定与只读报价已验证 |
| V26 Executor / 默认 approve spender | `0x131d9aBF313Ca1239F37649284a005c37BEd41C5` | 用户提供；EIP-55、双公共 RPC runtime/codehash、绑定与未暂停状态已验证 |
| FourMeme V1 卖出 approve spender | `0xEC4549caDcE5DA21Df6E6422d448034B5233bFbC` | V26 错误表指定；EIP-55、双公共 RPC 代码与 EIP-1967 implementation 已验证 |
| FourMeme V2 卖出 approve spender | `0x5c952063c7fc8610FFDB798152D69F0B9550762b` | V26 错误表指定；EIP-55、双公共 RPC 代码与 EIP-1967 implementation 已验证，BscScan 标记 Four.meme Token Manager |

V24 Executor `0x713034FBfB494Fd0fFd1acf3AD79388431971417` 已降为历史 spender，只供授权管理发现和撤销旧额度，
不得用于新 approve 或交易。外部资料生成时标记为暗部署且不授权前端切换；2026-08-31 用户在当前任务中已明确要求
替换前端配置，因此项目据此执行 Profile 切换。资料仍明确没有执行主网交易 canary，本次只读核验与代码切换也不冒充
真实钱包交易验收。

## 独立链上核验

两个 BNB Chain 公共 RPC 在区块 `119157872` / `119157887` 返回一致结果：

- QuoteFacade runtime 为 904 bytes，codehash 为
  `0x1ea33b4956022c144ab03a1549ee7efe9e641f1252be7f137129b3f6635bcc17`；
- Executor runtime 为 10,287 bytes，codehash 为
  `0xc348d54df96a0a0552a365715589809502f148d23e3c1adb822a09f2a1d99d68`；
- 两个地址的 EIP-1967 implementation、beacon、admin 与 ERC-1822 `PROXIABLE` 槽均为零，当前按非代理合约接入，
  不存在需要额外披露或跟踪的 implementation 地址；
- FourMeme V1/V2 TokenManager 均为 EIP-1967 代理：V1 implementation 为
  `0x7fBC1fF9617d554D1902a3431a9C29dc2EDaf1BE`，V2 implementation 为
  `0x86A0e2142698b2349e6F68740febF067c318558A`；当前前端支持的 FourMeme V2 路线使用 V2 spender；
- QuoteFacade 五个依赖绑定、Executor 三个执行依赖、owner、`paused=false`、`MAX_ATTEMPT_GAS=30_000_000`、
  `MIN_ATTEMPT_GAS=350_000`、`RESERVED_GAS=250_000` 均与交接规格一致；
- 使用 1Piece 卖出样例分别调用 `quoteBestExactInputV7` 与 `quoteBestExactOutputV7`，两个 RPC 均成功解码
  `ok=true`、零 reason 和同一 route hash，证明当前地址、ABI 与公共报价入口匹配。报价数量会随区块状态变化，
  不作为长期固定值记录。

## 已提取文件

| 文件 | SHA-256 | 用途 |
| --- | --- | --- |
| `abis/RouteFiBscSinglePlanQuoteFacadeV7.json` | `caa99169c618c80f19479d005fbce8ccbcc26ca114195f2a45d039e90b24b502` | V26 报价 ABI 原始参考 |
| `abis/RouteFiBscSinglePlanExecutorV7.json` | `4297ee7922de03ea25af3f300be6408f2ef2890904e0e63699f632c656edcf65` | V26 交易 ABI 原始参考；文件名保留公共 V7 接口命名 |
| `bsc-single-plan-v7-errors.zh-CN.json` | `0c942330b73315ef50a422e4617735c1d38466cf45f1940d285d7edfc4764b4a` | V26 reason/custom error 及 FourMeme 授权失败审查参考 |

V26 QuoteFacade ABI 与仓库原 V24 参考逐项完全一致，V26 Executor ABI 也与原参考的 35 项 ABI 完全一致；公开
quote/swap selector、请求 tuple、plan tuple、子母币 hints 和显式内盘 route 都未变化，所以浏览器最小生产 ABI 与
编码逻辑无需修改。Executor ABI 继续包含受 `OnlySelf` 保护的 `executeExactInputPlanFromV24` 内部兼容入口；前端仍不
调用该入口，只调用 `swapExactInputV7` / `swapExactOutputV7`。

## V26 前端兼容结论

- 普通交易、子母币和内盘交易必须原子使用当前 QuoteFacade 与 Executor；默认 ERC-20 spender 为 Executor，仅 FourMeme 受限代币卖出保留路线对应的官方 TokenManager spender。四类内盘的 Exact Output ABI 能力保留，但当前前端接收框全部只读，不进入该模式；
- Profile revision、部署 lane、QuoteFacade 和 Executor 都进入缓存身份，切换后旧 quote/plan/route 不能被新 Profile
  读取；allowance 快照按路线解析后的 spender 重新读取，Executor 与 FourMeme TokenManager 的 allowance 不会交叉复用；
- `PlanExecutionFailed(0x08c379a0, 0x00ef...2aab)` 已按 V26 错误表识别为 FourMeme 卖出授权不足，提示重新授权，不再误导用户调整滑点；
- Exact Input 继续直接展示 `plan.expectedUserAmountOut`，Exact Output 继续直接展示 `plan.requiredAmountIn`，提交时
  完整透传 plan。项目现有实现没有重写路径，也没有在这些金额上再次扣除 RouteFi fee 或合约建模的预期税率；
- V26 新增的自适应工厂 clone 识别、方向税率与输入税 V2 兼容筛选全部位于合约内部。前端不得增加逐币、逐池或中间币
  硬编码，也不得把 1Piece 的 750/250 bps 配置复制为前端结算规则；
- direct QuoteFacade `eth_call` 上限继续为 `55_000_000`，plan 内 `attemptGasLimit` 继续为 `30_000_000`；两者都不是
  钱包最终交易外层 Gas，外层仍按最终 `{ account, to, data, value }` 单次预估。

## 使用边界

- 前端实现时从本目录审查并提取最小生产 ABI 到 `src`；生产代码不得运行时导入 `docs/`；
- Solidity Harness、ABI selector/tuple 测试和错误覆盖测试只能依赖本目录或已提取到正式源码目录的版本化文件；
- 任何地址、ABI 或错误表升级都必须重新核验 EIP-55、runtime/codehash、代理槽、ABI tuple、链上绑定与只读入口，并
  原子更新本目录、当前规则、生产源码和测试；
- 临时交接目录被清空后，本项目的文档链接、测试、构建和开发流程必须继续完整可用。
