# BSC Unified Single Plan V7 ABI / 当前部署参考

更新时间：2026-08-31

本目录保存 BSC Mainnet（Chain ID `56`）当前部署接入所需、已经从外部临时交接材料中提取并纳入版本控制的
原始技术事实。临时交接目录可随时删除；计划、代码、测试、构建和发布不得引用或导入其中的文件。
当前部署使用本目录归档的 V24 接口事实；合约函数名和公共 tuple schema 使用 V7 命名，因此项目领域目录和 ABI 适配器仍命名为
`single-plan-v7`，不代表继续使用旧部署。

## 合约身份

| 角色 | 已验证地址 |
| --- | --- |
| V24 QuoteFacade | `0xf4f3ca8E5CF4Ee3b1AEe8d978674817c46dA8c41` |
| V24 Executor / approve spender | `0x713034FBfB494Fd0fFd1acf3AD79388431971417` |

上述地址由合约方提供，用户已完成链上确认，项目完成 EIP-55 语法校验。项目继续通过只读报价与最终 `eth_estimateGas`
验证接口行为，这不构成部署、授权或链上写入许可。普通交易、子母币与四类内盘的 Exact Input / Exact Output
统一使用上述 V24 QuoteFacade、Executor 与 approve spender，不再切换旧 Profile 或 V9 Exact Output 兼容通道。

## 已提取文件

| 文件 | SHA-256 | 用途 |
| --- | --- | --- |
| `abis/RouteFiBscSinglePlanQuoteFacadeV7.json` | `caa99169c618c80f19479d005fbce8ccbcc26ca114195f2a45d039e90b24b502` | 报价 ABI 原始参考 |
| `abis/RouteFiBscSinglePlanExecutorV7.json` | `4297ee7922de03ea25af3f300be6408f2ef2890904e0e63699f632c656edcf65` | V24 交易 ABI 原始参考；文件名保留公共 V7 接口命名 |
| `bsc-single-plan-v7-errors.zh-CN.json` | `8d5e035bc97bae5ddffd73de0c5019996238857d387152879a05c0f5c970654e` | 当前 reason/custom error 审查参考 |

这些文件只描述合约接口和错误事实，不决定项目产品行为。当前业务规则、缓存、钱包门禁、滑点、回退和辅助
合约边界以当前升级计划及用户审核为准。V24 原始资料中保留的 `DARK_DEPLOYED` / `FRONTEND_SWITCH_NOT_AUTHORIZED`
是资料包生成时的交接状态；本次用户已明确授权切换，因此它不覆盖当前 Profile 配置。
资料包中把旧前端基线写成 V21，与仓库切换前实际 V23 状态不一致；项目只采用经 ABI、地址和只读行为复核的
V24 增量，不使用该过时基线回写或恢复任何旧 Profile。

当前 QuoteFacade ABI 直接包含 `quoteInternalExactOutputV7(ExactOutputRequestV7, Route)`，selector 为
`0x5eb4eebe`，返回结构与 `quoteBestExactOutputV7` 一致；生产 ABI 不再运行时合成该方法。协议枚举 `0..7`、
四类内盘 venue key、子母币 Router、内盘 Adapter、函数 selector 和 Executor ABI 均已与当前项目核对；项目原先
缺少的具名 `INTERNAL_MARKET = 7` 已补齐。V24 Quote ABI 与 V23 逐字节一致；V24 Executor 的
`swapExactInputV7` / `swapExactOutputV7` 签名也逐字节一致，只新增受 `OnlySelf` 保护的内部自调用入口
`executeExactInputPlanFromV24`。浏览器最小生产 ABI 继续只保留两个公开 swap 方法，不允许直接调用该内部入口。
QuoteFacade/Executor 顶层自定义错误、`PlanExecutionFailed` 子选择器、V24 `bytes32` 业务 reason 以及
`ONCHAIN_*`/`INTERNAL:` 字符串回滚前缀已提取到正式错误解析器。直接 QuoteFacade `eth_call` 的模拟上限统一为
`55_000_000`，Executor plan 内部执行尝试上限统一为 `30_000_000`；二者都不是钱包最终交易的外层 `gasLimit`，
外层 Gas 仍以最终交易参数单次预估为准。FourMeme、OpenFour、Flap、Cheese 四类 fixture 继续用于只读门禁。

错误资料接入只提取面向用户的 `message` 语义，并通过项目 i18n 英文键覆盖简体中文、繁体中文、日文和韩文；
资料中的 `action` 与 `retryableWithoutChange` 不进入运行时错误模型，也不触发前端自动操作或重试。
`Error(string)` 与 `InsufficientOutput` 子选择器固定转换为面向用户的执行失败与最低保护值提示，不依赖
特定 failure hash，也不向界面暴露内部 selector、failure hash 或协议细节。

V24 继承 V23 的池并集与按金额候选比较，链上补齐了 FourMeme Exact Input 执行选择器兼容，以及子母币/四类内盘
Exact Output 的 fixed-input requote。项目主网只读门禁已确认子母币 Exact Input / Exact Output 和 FourMeme、
OpenFour、Flap、Cheese Exact Output 的最终 Executor `eth_estimateGas` 全部成功。前端不得插入中间币、硬编码池、
改写合约返回路径或重复扣除计划内已包含的 `80 bps` 费用。协议枚举、behavior flag、公开 swap/quote 选择器和
错误文案均未变化；切换时必须原子更新 QuoteFacade、Executor/approve spender 与 Profile/cache 身份，并把旧
Executor 保留在授权管理中只供撤销历史额度。

## 使用边界

- 前端实现时从本目录审查并提取最小生产 ABI 到 `src` 的 V7 版本目录；生产代码不得运行时导入 `docs/`；
- Solidity Harness、ABI selector/tuple 测试和错误覆盖测试只能依赖本目录或已提取到正式源码目录的版本化文件；
- 任何地址、ABI 或错误表升级都必须重新核验 EIP-55、runtime/codehash、ABI tuple 和链上配置，并原子更新
  本目录、升级计划、生产源码和测试；
- 临时交接目录被清空后，本项目的文档链接、测试、构建和开发流程必须继续完整可用。
