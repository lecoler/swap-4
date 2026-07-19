# W 执行计划入口

更新时间：2026-07-19

本目录只存放尚未完成、已经获得执行确认的计划。

## 当前计划

- [`2026-07-19-routefi-selection-quote-latency.md`](./2026-07-19-routefi-selection-quote-latency.md)：修复 selection 旧金额快照，为 Seed/用户金额 best-refresh 增加优先级，补齐竞态测试、选币意图 runtime 预加载和开发时序测量。

## 使用规则

- 新计划文件名使用 `YYYY-MM-DD-主题.md`，只描述未完成工作、验收标准和影响范围。
- 计划完成后删除计划文件，将最终能力同步到 [`../project-status.md`](../project-status.md)、[`../completed-work.md`](../completed-work.md) 和对应专项文档。
- 明确废弃的方案直接从计划目录删除，并在 [`../project-rules.md`](../project-rules.md) 或 `completed-work.md` 记录当前禁止恢复的结论。
- 不在本目录保存设计草案、临时调试日志、浏览器 fixture、构建输出或外部原始 handoff。
- 未排期候选统一记录在 [`../todo.md`](../todo.md)。

已完成计划的合并摘要见 [`../completed-work.md`](../completed-work.md)；更细的历史过程通过 Git 提交记录追溯。
