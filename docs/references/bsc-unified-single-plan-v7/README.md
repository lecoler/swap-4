# BSC Unified Single Plan V7 合约参考

更新时间：2026-08-23

本目录保存 BSC Mainnet（Chain ID `56`）V7 接入所需、已经从外部临时交接材料中提取并纳入版本控制的
原始技术事实。临时交接目录可随时删除；计划、代码、测试、构建和发布不得引用或导入其中的文件。

## 合约身份

| 角色 | 已验证地址 |
| --- | --- |
| QuoteFacade | `0xA662F14536FAA0Ae87BBAD9e3697c8E74E055825` |
| Executor / 默认 approve spender | `0xf1Ab4B7AD1580e6A4E6ae25d20bBA2b294186755` |

上述地址已通过 EIP-55、BSC 双公共 RPC 非空 runtime、runtime codehash、组件绑定、Executor 暂停状态和
Registry 授权复核。它们是合约方提供并由本项目独立只读验证的地址，不构成部署、授权或链上写入许可。

## 已提取文件

| 文件 | SHA-256 | 用途 |
| --- | --- | --- |
| `abis/RouteFiBscSinglePlanQuoteFacadeV7.json` | `e25295ca2a413a1b555e53ceaab83b75cc4e5062043a0d68999d62afac5e565d` | 报价 ABI 原始参考 |
| `abis/RouteFiBscSinglePlanExecutorV7.json` | `0dec4b0c1ce4d3d76bf279b15c63c2d51aecceef69b5a0911e30ea07ed384009` | 交易 ABI 原始参考 |
| `bsc-single-plan-v7-errors.zh-CN.json` | `dcfbb9c4b2604921debde034971c4eeba831b123650d3ce80973299a67f64550` | V7 reason/custom error 审查参考 |

这些文件只描述合约接口和错误事实，不决定项目产品行为。当前业务规则、缓存、钱包门禁、滑点、回退和辅助
合约边界以当前升级计划及用户审核为准。

## 使用边界

- 前端实现时从本目录审查并提取最小生产 ABI 到 `src` 的 V7 版本目录；生产代码不得运行时导入 `docs/`；
- Solidity Harness、ABI selector/tuple 测试和错误覆盖测试只能依赖本目录或已提取到正式源码目录的版本化文件；
- 任何地址、ABI 或错误表升级都必须重新核验 EIP-55、runtime/codehash、ABI tuple 和链上配置，并原子更新
  本目录、升级计划、生产源码和测试；
- 临时交接目录被清空后，本项目的文档链接、测试、构建和开发流程必须继续完整可用。
