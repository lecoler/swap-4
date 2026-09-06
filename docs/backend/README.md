# 静态数据接口与发布契约

本目录保留持续使用的数据格式与发布约束，不记录后台开发进度或历史验收。
前端当前支持情况以 src/shared/static-data 中的 schema/client 为准；不能从旧文档状态推断后端已发布版本。

| 文档 | 用途 |
| --- | --- |
| [统一静态 JSON](static-json-data-backend-integration.md) | Manifest、列表、榜单、Banner、公告、内容寻址与回滚 |
| [Token List v2Routing](token-list-v2-routing.md) | Router/母币字段、校验、发布与回滚 |
| [文本国际化 v2](static-json-content-i18n-v2.md) | 多语言字段、v2 payload 与兼容语义 |

BSC Unified、其他 EVM RouteFi 和 Solana 的交易路径不由本目录定义；见 [项目状态](../project-status.md)。
