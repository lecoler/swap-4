# W 执行计划索引

更新时间：2026-07-14

本目录只存放仍可执行的计划。已完成与已废弃计划必须进入归档，避免历史步骤被误当成当前需求。

## 当前计划

当前没有进行中的前端执行计划。

后续候选事项统一记录在 [`../todo.md`](../todo.md)；开始开发后再在本目录创建带日期的独立计划。静态 JSON 的前端接入已经完成，生产资源发布属于部署方与后端交付事项，见 [`../backend/static-json-data-backend-integration.md`](../backend/static-json-data-backend-integration.md)。

## 归档入口

| 目录 | 用途 | 是否可直接执行 |
| --- | --- | --- |
| [`archive/completed/`](archive/completed/) | 已实施计划、验收过程和历史决策 | 否，仅供追溯 |
| [`archive/deprecated/`](archive/deprecated/) | 已废弃或被替代的方案 | 否，不得恢复 |

2026-07-12 至 2026-07-14 的静态数据、代币榜单、交易记录、Header、主题切换与移动导航相关计划均已完成，并于 2026-07-14 移入 `archive/completed/`。

当前功能结论以 [`../project-status.md`](../project-status.md) 为准，长期边界以 [`../project-rules.md`](../project-rules.md) 为准，组件和流程复用入口以 [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md) 为准。

## 维护规则

- 新计划只描述尚未完成的工作，文件名使用 `YYYY-MM-DD-主题.md`。
- 完成后立即移动到 `archive/completed/`，并把最终能力同步到 `project-status.md` 或对应专项文档。
- 被替代或明确放弃的计划移动到 `archive/deprecated/`，并在文件顶部注明替代方案。
- 归档计划中的旧路径、命令和阶段性数据属于历史记录，不覆盖当前代码与有效文档。
- 不在本索引重复维护完整功能清单或构建数据，避免与项目状态和性能文档产生双重事实源。
