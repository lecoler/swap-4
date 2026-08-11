# 后端交付文档

更新时间：2026-08-11

本目录只保留需要后端团队持续遵守的正式接口与发布契约。静态文本 JSON 国际化 v2
当前待后端实现，其余下列契约均已实现并验证。

| 文档 | 交付对象 | 用途 | 状态 |
| --- | --- | --- | --- |
| [`static-json-data-backend-integration.md`](static-json-data-backend-integration.md) | 静态数据、对象存储及发布脚本负责人 | 定义统一 Manifest、代币列表、榜单、Banner、公告、发布校验和回滚流程 | 已实现并验证 |
| [`token-list-v2-routing.md`](token-list-v2-routing.md) | Token List 管理端与发布脚本负责人 | 定义 EVM `v2Routing` Router/母币字段、地址校验、发布和回滚规则 | 已实现并验证 |
| [`static-json-content-i18n-v2.md`](static-json-content-i18n-v2.md) | Token Ranking、Announcements 管理端与静态发布负责人 | 定义国际化管理接口字段、语言映射、v2 JSON、校验和兼容要求 | 待后端实现 |

公告基础发布能力已经并入统一静态 JSON 发布契约；公告正文国际化增量以
`static-json-content-i18n-v2.md` 为准。RouteFi 普通兑换由前端直连链上合约，不属于
本目录的后端交付范围。
