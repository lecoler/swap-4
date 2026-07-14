# W 文档入口

更新时间：2026-07-14

本目录按交付对象和用途区分后端交付、项目治理、架构规范、前端开发、专项接入、执行计划和历史参考。新增或修改功能前优先阅读当前有效文档，不要从归档材料直接恢复旧方案。

## 推荐阅读顺序

1. 先读 `project-rules.md`，确认不可突破的产品与架构边界。
2. 再读 `project-status.md`，了解当前功能、最新验证结果和剩余事项。
3. 前端实现前查 `frontend-reuse-guide.md` 与 `ecosystem-runtime-boundary.md`。
4. 仅在对应业务范围内读取 RouteFi、钱包、后端交付等专项文档。
5. 最后查 `plans/README.md`；归档计划和历史设计只用于追溯，不作为当前需求。

## 后端交付

| 文档 | 用途 | 是否直接提供给后端 |
| --- | --- | --- |
| `backend/static-json-data-backend-integration.md` | 统一主 Manifest、多链代币列表、分链代币榜单、全局 Banner、S3 API 发布与回滚规范 | 是，当前唯一正式后端交付文档 |
| `backend/README.md` | 后端交付目录说明和文档清单 | 否，仅作入口 |

`backend-integration-check.md` 虽然名称中包含 backend，但它记录的是前端内部的旧接口弃用和职责边界，不应作为后端实施文档发送。

## 项目治理

| 文档 | 用途 |
| --- | --- |
| `project-rules.md` | 项目长期边界：内部命名空间、前端+Handler 范围、报价职责、流动性 V4 废弃规则 |
| `project-status.md` | 当前功能状态、待执行计划和文档保留清单 |
| `todo.md` | 暂缓但需要保留上下文的 TODO |

## 架构与前端开发

| 文档 | 用途 |
| --- | --- |
| `ecosystem-runtime-boundary.md` | App、EVM、Solana 与 shared 的运行时、目录和首屏分包边界 |
| `frontend-reuse-guide.md` | 前端组件、hooks、工具方法和交易流程复用索引 |
| `performance-budget.md` | 首屏资源、chunk 边界和性能预算 |

## 专项接入与验收

| 文档 | 用途 | 主要读者 |
| --- | --- | --- |
| `routefi-onchain-integration.md` | 当前 RouteFi Onchain 普通兑换接入规范 | 前端与合约联调人员 |
| `routefi-protocol-pool-display.md` | RouteFi route leg、venue、pool/poolId 和路径展示规则 | 前端开发 |
| `routefi-token-route-checks.md` | 指定 BSC token 的 RouteFi 只读报价核对报告和当前可交易性快照 | 前端与测试 |
| `solana-wallet-provider-compatibility.md` | Solana 钱包 provider 兼容依据 | 前端与测试 |
| `binance-dapp-browser-checklist.md` | Binance DApp Browser 钱包/RPC 验收要点 | 前端与测试 |
| `backend-integration-check.md` | 旧后端接口弃用与前端直连链上边界 | 前端、架构与联调人员 |

以上专项文档默认面向前端和测试；只有 `backend/` 目录明确标记的文档属于后端正式交付物。

## 计划与归档

| 目录 | 用途 |
| --- | --- |
| `plans/README.md` | 当前执行计划与计划归档入口；目前没有进行中的前端计划 |
| `plans/archive/completed/` | 已完成计划，仅作实现追溯 |
| `plans/archive/deprecated/` | 已废弃计划，不作为当前开发依据 |
| `superpowers/specs/README.md` | 功能设计索引；当前文件均为已实施设计或历史决策，不等同于可执行计划 |
| `archive/reference/` | 外部原始参考资料；其中 RouteFi 静态 handoff HTML 只作归档，不覆盖当前代码配置 |
| `archive/temporary/` | 一次性排查数据或临时验收记录 |

本次 RouteFi Uniswap venue 与提交门禁原始 handoff 已归档为 `archive/reference/routefi-v1-frontend-univ2-univ3-and-submit-fix.html`；当前有效行为以 `routefi-onchain-integration.md` 和 `routefi-protocol-pool-display.md` 为准。

## 维护规则

- 当前功能状态变更时，同步更新 `project-status.md` 和相关专项文档。
- 新增可复用组件、hooks、交易流程或工具方法时，同步更新 `frontend-reuse-guide.md`。
- 需要直接交付给后端的新规范放入 `backend/`，并同步更新 `backend/README.md`；内部边界检查不要放入该目录。
- 旧计划完成、废弃或被替代后，更新 `plans/README.md`，必要时移动到对应 archive。
- 原始外部材料放入 `archive/reference/`，不要放在 docs 根目录混作当前规范。
