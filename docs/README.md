# W 文档入口

更新时间：2026-07-12

本目录保留当前开发规范、状态说明、执行计划和历史参考。新增或修改功能前，优先阅读“当前有效文档”，不要从归档材料直接恢复旧方案。

## 当前有效文档

| 文档 | 用途 |
| --- | --- |
| `project-rules.md` | 项目长期边界：内部命名空间、前端+Handler 范围、报价职责、流动性 V4 废弃规则 |
| `project-status.md` | 当前功能状态、待执行计划和文档保留清单 |
| `frontend-reuse-guide.md` | 前端组件、hooks、工具方法和交易流程复用索引 |
| `performance-budget.md` | 首屏资源、chunk 边界和性能预算 |
| `todo.md` | 暂缓但需要保留上下文的 TODO |
| `routefi-onchain-integration.md` | 当前 RouteFi Onchain 普通兑换接入规范 |
| `routefi-protocol-pool-display.md` | RouteFi route leg、venue、pool/poolId 和路径展示规则 |
| `routefi-token-route-checks.md` | 指定 BSC token 的 RouteFi 只读报价核对报告和当前可交易性快照 |
| `backend-integration-check.md` | 旧后端接口弃用与前端直连链上边界 |
| `token-list-backend-integration.md` | 主 Manifest、EVM/Solana JSON token list、S3 API 脚本发布、回滚和验收规范 |
| `solana-wallet-provider-compatibility.md` | Solana 钱包 provider 兼容依据 |
| `binance-dapp-browser-checklist.md` | Binance DApp Browser 钱包/RPC 验收要点 |

## 计划与归档

| 目录 | 用途 |
| --- | --- |
| `plans/README.md` | 当前待执行计划和已完成计划索引 |
| `plans/archive/completed/` | 已完成计划，仅作实现追溯 |
| `plans/archive/deprecated/` | 已废弃计划，不作为当前开发依据 |
| `archive/reference/` | 外部原始参考资料；其中 RouteFi 静态 handoff HTML 只作归档，不覆盖当前代码配置 |

本次 RouteFi Uniswap venue 与提交门禁原始 handoff 已归档为 `archive/reference/routefi-v1-frontend-univ2-univ3-and-submit-fix.html`；当前有效行为以 `routefi-onchain-integration.md` 和 `routefi-protocol-pool-display.md` 为准。
| `archive/temporary/` | 一次性排查数据或临时验收记录 |

## 维护规则

- 当前功能状态变更时，同步更新 `project-status.md` 和相关专项文档。
- 新增可复用组件、hooks、交易流程或工具方法时，同步更新 `frontend-reuse-guide.md`。
- 旧计划完成、废弃或被替代后，更新 `plans/README.md`，必要时移动到对应 archive。
- 原始外部材料放入 `archive/reference/`，不要放在 docs 根目录混作当前规范。
