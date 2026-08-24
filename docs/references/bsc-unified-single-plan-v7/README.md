# BSC Unified Single Plan V7 合约参考

更新时间：2026-08-24

本目录保存 BSC Mainnet（Chain ID `56`）V7 接入所需、已经从外部临时交接材料中提取并纳入版本控制的
原始技术事实。临时交接目录可随时删除；计划、代码、测试、构建和发布不得引用或导入其中的文件。

## 合约身份

| 角色 | 已验证地址 |
| --- | --- |
| QuoteFacade | `0x20F72FB36d7259f860452DBCA7d0433c92A4121D` |
| Executor / 默认 approve spender | `0xF8B41A0Bdede24B4F40c91b57D092C9D45F18899` |

上述地址由合约方提供、用户确认并完成 EIP-55 语法校验。项目已使用只读报价与最终 `eth_estimateGas`
验证当前接口行为；这不构成部署、授权或链上写入许可。上一 Executor
`0x19F94f5636e308278fAf9CD4dB92D2030C2C16cf` 只保留在历史授权撤销清单中。

## 已提取文件

| 文件 | SHA-256 | 用途 |
| --- | --- | --- |
| `abis/RouteFiBscSinglePlanQuoteFacadeV7.json` | `e25295ca2a413a1b555e53ceaab83b75cc4e5062043a0d68999d62afac5e565d` | 报价 ABI 原始参考 |
| `abis/RouteFiBscSinglePlanExecutorV7.json` | `0dec4b0c1ce4d3d76bf279b15c63c2d51aecceef69b5a0911e30ea07ed384009` | 交易 ABI 原始参考 |
| `bsc-single-plan-v7-errors.zh-CN.json` | `735aa4f22b857fc0d4466ac4e8192be4ff06b93a5e7fa0cf3fba264a2cf4aa41` | V7 reason/custom error 审查参考 |

这些文件只描述合约接口和错误事实，不决定项目产品行为。当前业务规则、缓存、钱包门禁、滑点、回退和辅助
合约边界以当前升级计划及用户审核为准。

当前 QuoteFacade 在既有 V7 tuple 基础上新增
`quoteInternalExactOutputV7(ExactOutputRequestV7, Route)`，selector 为 `0x5eb4eebe`，返回结构与
`quoteBestExactOutputV7` 一致。生产 ABI 在 `src` 中从已提交的 Exact Output request、显式 Route 和返回 tuple
组合该增量，不依赖临时资料目录；FourMeme、OpenFour、Flap、Cheese 四类 fixture 均已通过报价和最终 Gas 预估。

## 使用边界

- 前端实现时从本目录审查并提取最小生产 ABI 到 `src` 的 V7 版本目录；生产代码不得运行时导入 `docs/`；
- Solidity Harness、ABI selector/tuple 测试和错误覆盖测试只能依赖本目录或已提取到正式源码目录的版本化文件；
- 任何地址、ABI 或错误表升级都必须重新核验 EIP-55、runtime/codehash、ABI tuple 和链上配置，并原子更新
  本目录、升级计划、生产源码和测试；
- 临时交接目录被清空后，本项目的文档链接、测试、构建和开发流程必须继续完整可用。
