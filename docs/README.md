# MuskSwap：AI 上下文入口

核对日期：2026-09-06。本目录用于恢复当前上下文，不记录逐任务流水。

## 最小阅读顺序

1. 根目录 [AGENTS.md](../AGENTS.md)：AI 执行规则。
2. [当前项目状态](project-status.md)：引擎、实现/发布边界及代码事实源。
3. 只读下表中与任务相关的专项文档。业务修改再读 [产品约束](project-rules.md)，不要通读整个 docs。

开始前检查 Git 分支和工作区。当前代码、历史验证和线上发布是不同事实；不能用旧文档日期推断当前部署、地址或测试结果。

## 按任务定位

| 任务 | 入口 |
| --- | --- |
| 找模块、组件与现成能力 | [前端复用索引](frontend-reuse-guide.md) |
| 首屏、拆包、跨生态依赖 | [运行时边界](ecosystem-runtime-boundary.md)、[性能预算](performance-budget.md) |
| BSC 报价、税率、授权、提交 | [Unified 接入](bsc-unified-integration.md) |
| 其他 EVM 报价与提交 | [RouteFi 接入](routefi-onchain-integration.md)；UI 另见 [协议与池展示](routefi-protocol-pool-display.md) |
| 新增 EVM 链、RPC | [接链规范](evm-chain-integration-standard.md)、[RPC 管理](rpc-node-management.md) |
| 弹窗、移动端、旧浏览器 | [兼容规范与关键故障](legacy-device-compatibility.md) |
| 静态列表、榜单、公告与后端对接 | [后端契约入口](backend/README.md) |
| 合约或交易安全审查 | [长期安全边界](contract-security-boundaries.md) |

## 按需参考，不默认读取

- `references/`：ABI 与错误表。旧内盘聚合 ABI 仍被兼容测试和只读脚本引用，文件年代不等于无用。
- 原 docs/tmp 外部交接材料已移至项目的 `.tmp/robinhood-v26-handoff-20260906/`，不在 docs 内自动发现，也不纳入 Git。仅在用户要求处理对应交接时核对，不作为当前状态或生产依赖。

## 什么应留在 docs

只保留长期架构/业务边界、唯一代码入口、重要故障结论和必要契约。
历史验收表与开发计划通过 Git 追溯，不从旧未勾选项自动派生待办。
小修复、实现过程、旧测试数量、过往包体积、已完成清单通过 Git 查，不重复写入多个文档。

状态统一区分“已实现、已验证、待验收、未实施”。功能变化时更新对应事实源；
仅在用户确认有新计划时建立计划；完成或废弃后提炼有效结论并删除，失效资料从索引移除，不另建归档目录。
新地址、版本、金额与阈值优先链接代码事实源，避免在多篇文档手动维护。
