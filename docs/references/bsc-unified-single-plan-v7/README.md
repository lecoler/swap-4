# BSC Unified Single Plan V7 ABI / 当前部署参考

更新时间：2026-08-29

本目录保存 BSC Mainnet（Chain ID `56`）当前部署接入所需、已经从外部临时交接材料中提取并纳入版本控制的
原始技术事实。临时交接目录可随时删除；计划、代码、测试、构建和发布不得引用或导入其中的文件。
当前部署使用本目录归档的 V21 接口事实；合约函数名和 tuple schema 使用 V7 命名，因此项目领域目录和 ABI 适配器仍命名为
`single-plan-v7`，不代表继续使用旧部署。

## 合约身份

| 角色 | 已验证地址 |
| --- | --- |
| V21 QuoteFacade | `0xa0678E48bFB48FDFc69Dd147924356e0B04A13Fd` |
| V21 Executor / approve spender | `0x649924bC268F4fDbc75BAC26E6a5BA3e69c1afCC` |

上述地址由合约方提供，用户已完成链上确认，项目完成 EIP-55 语法校验。项目继续通过只读报价与最终 `eth_estimateGas`
验证接口行为，这不构成部署、授权或链上写入许可。普通交易、子母币与四类内盘的 Exact Input / Exact Output
统一使用上述 V21 QuoteFacade、Executor 与 approve spender，不再切换旧 V9 Exact Output 兼容通道。

## 已提取文件

| 文件 | SHA-256 | 用途 |
| --- | --- | --- |
| `abis/RouteFiBscSinglePlanQuoteFacadeV7.json` | `caa99169c618c80f19479d005fbce8ccbcc26ca114195f2a45d039e90b24b502` | 报价 ABI 原始参考 |
| `abis/RouteFiBscSinglePlanExecutorV7.json` | `0dec4b0c1ce4d3d76bf279b15c63c2d51aecceef69b5a0911e30ea07ed384009` | 交易 ABI 原始参考 |
| `bsc-single-plan-v7-errors.zh-CN.json` | `2c2eedf5b97523577d035ef87057371ed33a9f94f7ec0c048797862dce5b5654` | 当前 reason/custom error 审查参考 |

这些文件只描述合约接口和错误事实，不决定项目产品行为。当前业务规则、缓存、钱包门禁、滑点、回退和辅助
合约边界以当前升级计划及用户审核为准。

当前 QuoteFacade ABI 直接包含 `quoteInternalExactOutputV7(ExactOutputRequestV7, Route)`，selector 为
`0x5eb4eebe`，返回结构与 `quoteBestExactOutputV7` 一致；生产 ABI 不再运行时合成该方法。协议枚举 `0..7`、
四类内盘 venue key、子母币 Router、内盘 Adapter、函数 selector 和 Executor ABI 均已与当前项目核对；项目原先
缺少的具名 `INTERNAL_MARKET = 7` 已补齐。V21 ABI 与项目既有最小生产 ABI 一致，因此本次不增加无调用方的方法；
QuoteFacade/Executor 顶层自定义错误、`PlanExecutionFailed` 子选择器、V21 `bytes32` 业务 reason 以及
`ONCHAIN_*`/`INTERNAL:` 字符串回滚前缀已提取到正式错误解析器。直接 QuoteFacade `eth_call` 的模拟上限统一为
`55_000_000`，Executor plan 内部执行尝试上限统一为 `30_000_000`；二者都不是钱包最终交易的外层 `gasLimit`，
外层 Gas 仍以最终交易参数单次预估为准。FourMeme、OpenFour、Flap、Cheese 四类 fixture 继续用于只读门禁。

错误资料接入只提取面向用户的 `message` 语义，并通过项目 i18n 英文键覆盖简体中文、繁体中文、日文和韩文；
资料中的 `action` 与 `retryableWithoutChange` 不进入运行时错误模型，也不触发前端自动操作或重试。
已知 `Error(string)` / `0xa058e8a5bbffc4f5e3d78094e16fae5f40fddca8aba96c98e508f2049847faee` 与
`InsufficientOutput` / `0x68f23cf9e6c110c7989d7cda25eedf26c6cef5b680d0c2aa18197f7e7b783d0a`
证据组合固定转换为面向用户的执行失败与最低保护值提示，不再向界面暴露内部 selector、failure hash 或协议细节。

## 使用边界

- 前端实现时从本目录审查并提取最小生产 ABI 到 `src` 的 V7 版本目录；生产代码不得运行时导入 `docs/`；
- Solidity Harness、ABI selector/tuple 测试和错误覆盖测试只能依赖本目录或已提取到正式源码目录的版本化文件；
- 任何地址、ABI 或错误表升级都必须重新核验 EIP-55、runtime/codehash、ABI tuple 和链上配置，并原子更新
  本目录、升级计划、生产源码和测试；
- 临时交接目录被清空后，本项目的文档链接、测试、构建和开发流程必须继续完整可用。
