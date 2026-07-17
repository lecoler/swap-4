# W 文档入口

更新时间：2026-07-17

本目录只保留当前有效的规则、实现状态、开发索引、专项接入说明和待办。已完成计划已汇总，不再保留逐任务计划、设计草案、临时排查记录和已被当前规范吸收的原始 handoff。

## 推荐阅读顺序

1. [`project-rules.md`](project-rules.md)：不可突破的产品与架构边界。
2. [`project-status.md`](project-status.md)：当前功能、技术栈和验证状态。
3. [`frontend-reuse-guide.md`](frontend-reuse-guide.md) 与 [`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md)：前端目录、共享能力和运行时边界。
4. 对应业务的专项文档；只有开始执行新任务时才查看 [`plans/README.md`](plans/README.md)。

## 当前文档

| 分类 | 文档 | 用途 |
| --- | --- | --- |
| 项目治理 | [`project-rules.md`](project-rules.md) | 长期边界与禁止恢复的方向 |
| 项目治理 | [`project-status.md`](project-status.md) | 当前已实现功能与验证结论 |
| 项目治理 | [`completed-work.md`](completed-work.md) | 已完成计划的合并摘要与被替代方案 |
| 项目治理 | [`todo.md`](todo.md) | 尚未执行或明确暂缓的事项 |
| 前端开发 | [`frontend-reuse-guide.md`](frontend-reuse-guide.md) | 目录边界、共享组件、hooks、工具与交易流程索引 |
| 前端开发 | [`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md) | App、EVM、Solana、shared 的加载边界 |
| 前端开发 | [`performance-budget.md`](performance-budget.md) | 当前构建基线、性能预算和测量方法 |
| 前端开发 | [`rpc-node-management.md`](rpc-node-management.md) | EVM RPC 节点录入、能力校验、运行时测速和故障切换 |
| RouteFi | [`routefi-onchain-integration.md`](routefi-onchain-integration.md) | Onchain V1 询价、固定路线提交与 Handler 规则 |
| RouteFi | [`routefi-protocol-pool-display.md`](routefi-protocol-pool-display.md) | route leg、venue、pool/poolId 展示规则 |
| 钱包 | [`solana-wallet-provider-compatibility.md`](solana-wallet-provider-compatibility.md) | Solana 注入钱包兼容边界 |
| 钱包 | [`binance-dapp-browser-checklist.md`](binance-dapp-browser-checklist.md) | Binance DApp Browser 验收清单 |
| 集成边界 | [`backend-integration-check.md`](backend-integration-check.md) | 前端直连链上、第三方接口和旧后端弃用边界 |
| 后端交付 | [`backend/README.md`](backend/README.md) | 后端交付入口 |
| 后端交付 | [`backend/static-json-data-backend-integration.md`](backend/static-json-data-backend-integration.md) | 当前静态 JSON 数据发布契约 |
| 执行计划 | [`plans/README.md`](plans/README.md) | 已确认且尚未完成的计划入口；当前无进行中计划 |

## 已清理内容

- 逐任务的已完成/已废弃计划：结论已并入 `completed-work.md`、`project-status.md` 和专项文档。
- 已实施的设计草案：最终行为以当前代码、测试和有效文档为准。
- 临时 timer/aggregate3 排查记录、过期 RouteFi token 可交易性快照：这类结果具有时效性，应通过现有脚本重新生成。
- RouteFi 原始 HTML handoff：有效规则已归纳进两份 RouteFi 当前文档，避免原始材料与实现产生双重事实源。

## 维护规则

- 当前行为的事实优先级固定为：代码与配置、自动化测试、`project-rules.md`、`project-status.md`、专项文档、`completed-work.md`。历史汇总不得覆盖当前实现。
- 功能状态变化时更新 `project-status.md`；完成一个独立计划时同步更新 `completed-work.md`。
- 新增共享组件、hook、工具或流程入口时更新 `frontend-reuse-guide.md`。
- 性能数据只保留最近一次可复现构建结果；历史逐次数据从 `performance-budget.md` 删除。
- 新计划只记录未完成工作。完成后删除计划文件并将结论汇总，不再建立长期 archive。
- 直接交付后端的规范只放在 `backend/`；内部边界检查不要混入后端交付目录。
