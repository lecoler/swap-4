# W 功能设计索引

更新时间：2026-07-14

本目录保存已经确认的功能设计与决策背景。当前设计均已实施或被后续设计补充，不代表仍有待执行工作；实际功能状态以 [`../../project-status.md`](../../project-status.md) 为准。

## 设计分组

| 范围 | 设计文件 | 当前状态 |
| --- | --- | --- |
| 静态数据 | `2026-07-12-static-json-data-frontend-integration-design.md` | 前端接入完成；生产发布见后端交付文档 |
| RouteFi 与滑点 | `2026-07-12-auto-slippage-unavailable-suspension-design.md`、`2026-07-12-routefi-common-token-anchor-selection-design.md` | 已实施 |
| 代币榜单 | `2026-07-12-token-ranking-navigation-and-records-design.md`、全部 `2026-07-13-token-ranking-*`、`2026-07-14-token-ranking-*` | 已实施 |
| 交易记录 | `2026-07-13-transaction-records-page-design.md`、`2026-07-14-transaction-record-timestamp-grouping-design.md` | 已实施 |
| App Shell | `2026-07-14-header-fluid-width-and-divider-opacity-design.md`、`2026-07-14-header-theme-toggle-design.md` | 已实施；包含贴底全宽移动导航与 Header 明暗主题快捷切换 |

## 使用规则

- 设计文档解释“为什么这样做”，执行与验收过程放在 `../../plans/archive/completed/`。
- 设计与当前代码冲突时，以 `../../project-rules.md`、`../../project-status.md` 和代码为准。
- 新设计只有在用户确认后才进入本目录；需要分步骤实施时另建当前计划。
- 不在设计索引重复维护测试数量、构建体积或详细功能清单。
