# W 文档入口

更新时间：2026-07-25

本目录只保留当前有效的规则、实现状态、开发索引、专项接入说明、人工验收入口，以及用户明确要求保留的待执行开发计划。不保留逐任务完成流水、已完成设计草案、临时排查记录和已被当前规范吸收的原始 handoff；历史过程统一从 Git 查询。

## 推荐阅读顺序

1. [`project-rules.md`](project-rules.md)：不可突破的产品与架构边界。
2. [`project-status.md`](project-status.md)：当前功能、技术栈和验证状态。
3. [`frontend-reuse-guide.md`](frontend-reuse-guide.md) 与 [`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md)：前端目录、共享能力和运行时边界。
4. 对应业务的专项文档；需要真实钱包、真实 App 或真实交易时查看 [`manual-verification/README.md`](manual-verification/README.md)。

## 当前文档

| 分类 | 文档 | 用途 |
| --- | --- | --- |
| 项目治理 | [`project-rules.md`](project-rules.md) | 长期边界与禁止恢复的方向 |
| 项目治理 | [`project-status.md`](project-status.md) | 当前已实现功能与验证结论 |
| 前端开发 | [`frontend-reuse-guide.md`](frontend-reuse-guide.md) | 目录边界、共享组件、hooks、工具与交易流程索引 |
| 前端开发 | [`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md) | App、EVM、Solana、shared 的加载边界 |
| 前端开发 | [`performance-budget.md`](performance-budget.md) | 当前构建基线、性能预算和测量方法 |
| 前端开发 | [`legacy-device-compatibility.md`](legacy-device-compatibility.md) | 旧移动浏览器支持基线、CSS/语义门禁与视觉回归矩阵 |
| 前端开发 | [`evm-chain-integration-standard.md`](evm-chain-integration-standard.md) | 以 Base 为基准的其他 EVM 主网参数、Handler、Profile、加载与验收准则 |
| 前端开发 | [`ethereum-mainnet-integration-plan.md`](ethereum-mainnet-integration-plan.md) | Ethereum Mainnet 参数核验、共享运行时改造、Handler、EIP-1559、加载与发布计划 |
| 前端开发 | [`plans/arbitrum-one-mainnet-integration-plan.md`](plans/arbitrum-one-mainnet-integration-plan.md) | Arbitrum One 参数冻结、Handler、Profile、RPC、加载隔离与发布验收记录 |
| 前端开发 | [`plans/x-layer-mainnet-integration-plan.md`](plans/x-layer-mainnet-integration-plan.md) | X Layer 参数核验、五个 V2 流动性、QuickSwap Algebra Swap 路径、Handler、endpoint 级 RPC、加载隔离与发布计划 |
| 前端开发 | [`plans/pgp-chain-integration-plan.md`](plans/pgp-chain-integration-plan.md) | PGP Chain 参数核验、Multicall/Handler 门禁、RouteFi、PGPSwap V2 与发布验收计划 |
| 前端开发 | [`plans/bsc-v2-child-token-routing-plan.md`](plans/bsc-v2-child-token-routing-plan.md) | EVM 链级新 Handler、子母代币 V2 独立报价源与按需分包待执行计划；首个 BSC Handler 待开发 |
| 前端开发 | [`plans/swap-approval-action-separation-plan.md`](plans/swap-approval-action-separation-plan.md) | Swap 重置授权、目标授权与交易按钮拆分待执行计划 |
| 前端开发 | [`plans/swap-allowance-cache-invalidation-plan.md`](plans/swap-allowance-cache-invalidation-plan.md) | Swap allowance 与 Handler 现价共享周期、动态轮询、事件驱动失效、页面恢复刷新及 Gas Saving 定向状态重置计划 |
| 前端开发 | [`rpc-node-management.md`](rpc-node-management.md) | EVM RPC 节点录入、能力校验、运行时测速和故障切换 |
| RouteFi | [`routefi-onchain-integration.md`](routefi-onchain-integration.md) | Onchain V1 询价、固定路线提交与 Handler 规则 |
| RouteFi | [`routefi-protocol-pool-display.md`](routefi-protocol-pool-display.md) | route leg、venue、pool/poolId 展示规则 |
| 人工验收 | [`manual-verification/README.md`](manual-verification/README.md) | 真实钱包、真实 App、真实交易和链级样本验收入口 |
| 人工验收 | [`manual-verification/base-mainnet.md`](manual-verification/base-mainnet.md) | Base Mainnet 的生产 Origin、钱包、Gas、Swap 与 Liquidity 验收清单 |
| 人工验收 | [`manual-verification/arbitrum-one-mainnet.md`](manual-verification/arbitrum-one-mainnet.md) | Arbitrum One 的真实钱包 Swap、Gas 与 Liquidity 写入验收清单 |
| 人工验收 | [`manual-verification/pgp-chain-mainnet.md`](manual-verification/pgp-chain-mainnet.md) | PGP 的 TokenPocket 连接态复核、真实钱包 Swap、wrap/unwrap、Approve 与 PGPSwap V2 写入验收清单 |
| 人工验收 | [`manual-verification/x-layer-mainnet.md`](manual-verification/x-layer-mainnet.md) | X Layer 的真实钱包 Swap、wrap/unwrap、Approve 与五个 V2 写入验收清单 |
| 安全审查 | [`audits/base-handler-predeploy-audit.md`](audits/base-handler-predeploy-audit.md) | Base Handler 部署前发现、修复和生产启用安全边界 |
| 安全审查 | [`audits/arbitrum-handler-predeploy-audit.md`](audits/arbitrum-handler-predeploy-audit.md) | Arbitrum One Handler 候选、部署、充值、双 RPC 与 funded 门禁 |
| 后端交付 | [`backend/README.md`](backend/README.md) | 后端交付入口 |
| 后端交付 | [`backend/static-json-data-backend-integration.md`](backend/static-json-data-backend-integration.md) | 当前静态 JSON 数据发布契约 |
| 后端交付 | [`backend/token-list-v2-routing-upgrade.md`](backend/token-list-v2-routing-upgrade.md) | BSC Token List v2 Router 与多母币字段、后台校验、发布和回滚交付契约 |
| 后端交付 | [`backend/announcements-static-json-backend-plan.md`](backend/announcements-static-json-backend-plan.md) | 公告静态 JSON 的后端增量开发与对接计划 |

## 已清理内容

- 逐任务的已完成/已废弃计划与 `completed-work.md`：当前状态已归入 `project-status.md` 和专项文档，历史过程由 Git 保留。
- 已实施的设计草案：最终行为以当前代码、测试和有效文档为准。
- 临时 timer/aggregate3 排查记录、过期 RouteFi token 可交易性快照：这类结果具有时效性，应通过现有脚本重新生成。
- RouteFi 原始 HTML handoff：有效规则已归纳进两份 RouteFi 当前文档，避免原始材料与实现产生双重事实源。
- 旧 RouteFi Java API 迁移检查：项目已稳定使用合约询价，当前规则归入 `project-rules.md`、`project-status.md` 和 `routefi-onchain-integration.md`，不再保留迁移期检查文档。
- 空的执行计划目录、已完成人工验收的 Binance checklist 和独立 TODO：未完成的人工验收已统一进入 `manual-verification/`，普通开发候选不再用零散文档占位；只有用户明确要求保留的待执行计划可以进入 `plans/`。

## 维护规则

- 当前行为的事实优先级固定为：代码与配置、自动化测试、`project-rules.md`、`project-status.md`、专项文档。Git 历史只用于追溯，不得覆盖当前实现。
- 功能状态变化时更新 `project-status.md`；不要再建立逐任务完成流水文档。
- `plans/` 只保存用户明确要求保留且尚未完成的开发计划；计划实施完成后删除计划文件，并把最终行为归入当前规则、状态和专项文档。
- 新增共享组件、hook、工具或流程入口时更新 `frontend-reuse-guide.md`。
- 性能数据只保留最近一次可复现构建结果；历史逐次数据从 `performance-budget.md` 删除。
- 自动化无法完成的真实钱包、真实 App、链上写入和真实样本验收统一放入 `manual-verification/`；完成后删除清单并汇总结论。
- 直接交付后端的规范只放在 `backend/`；内部边界检查不要混入后端交付目录。
