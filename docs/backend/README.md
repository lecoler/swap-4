# 后端交付文档

更新时间：2026-07-22

本目录只放需要直接提供给后端团队实施或联调的正式文档。

| 文档 | 交付对象 | 用途 |
| --- | --- | --- |
| `static-json-data-backend-integration.md` | 静态数据、对象存储及发布脚本负责人 | 定义统一 Manifest、代币列表、代币榜单、Banner、S3 配置、发布校验和回滚流程 |
| `announcements-static-json-backend-plan.md` | 静态数据及发布脚本负责人 | 在已验证基础契约上新增公告 JSON、Manifest entry、校验、发布和回滚能力 |

现有 `static-json-data-backend-integration.md` 已由后端实现并验证通过；当前增量交付为 `announcements-static-json-backend-plan.md`。RouteFi 普通兑换已经使用前端直连链上合约，不属于本目录的后端交付范围。
