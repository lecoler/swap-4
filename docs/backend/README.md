# 后端交付文档

更新时间：2026-08-04

本目录只保留需要后端团队持续遵守的正式发布契约。当前没有待实施的后端
增量计划。

| 文档 | 交付对象 | 用途 | 状态 |
| --- | --- | --- | --- |
| [`static-json-data-backend-integration.md`](static-json-data-backend-integration.md) | 静态数据、对象存储及发布脚本负责人 | 定义统一 Manifest、代币列表、榜单、Banner、公告、发布校验和回滚流程 | 已实现并验证 |
| [`token-list-v2-routing.md`](token-list-v2-routing.md) | Token List 管理端与发布脚本负责人 | 定义 EVM `v2Routing` Router/母币字段、地址校验、发布和回滚规则 | 已实现并验证 |

公告增量已经并入统一静态 JSON 发布契约；原公告实施计划不再保留。RouteFi
普通兑换由前端直连链上合约，不属于本目录的后端交付范围。
