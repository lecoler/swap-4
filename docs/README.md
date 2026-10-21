# MuskSwap：AI 上下文入口

先读根目录 [AGENTS.md](../AGENTS.md) 与 [项目状态](project-status.md)，再按本次任务选择下面的目录。
不要默认通读所有交易体系，也不要把旧 RouteFi/Unified 的规则套到新聚合 Swap。

| 分类 | 内容与阅读入口 |
| --- | --- |
| 交易体系 | [trading/README.md](trading/README.md)：当前引擎分布、共用边界和体系归属 |
| 新聚合 Swap | [当前架构与接口](trading/swap-aggregator/README.md)、[发行平台](trading/swap-aggregator/launchpads.md)、[独立测税](trading/swap-aggregator/tax-simulator.md)、[前端配置](trading/swap-aggregator/frontend-config.md)、[验证约定](trading/swap-aggregator/validation.md)：Robinhood、[Ethereum](trading/swap-aggregator/ethereum.md)、[Base](trading/swap-aggregator/base.md)、[BSC](trading/swap-aggregator/bsc.md)、[Arbitrum](trading/swap-aggregator/arbitrum.md)、[X Layer](trading/swap-aggregator/xlayer.md) 及 [PGP](trading/swap-aggregator/pgp.md) 均已迁移；本轮旧模式清理尚未发布 |
| Arbitrum 新模式 | [链级接入与部署](trading/swap-aggregator/arbitrum.md)：11 个合约已部署核验，已迁移新模式；V4 子图超时边界见链级文档 |
| PGP 新模式 | [链级接入与部署](trading/swap-aggregator/pgp.md)：九个合约已部署核验、当前分支已启用；仅本链 V2、无 Worker 池来源 API |
| Unified | [trading/unified](trading/unified/README.md)：BSC 旧部署、只读 QuoteFacade 路线发现及回归工具；后端快报复用发现能力，不复用旧交易执行 |
| RouteFi | [trading/routefi](trading/routefi/README.md)：保留历史交易、价格锚与其他兼容消费者，新报价已迁移 |
| Solana | [trading/solana](trading/solana/README.md)：独立报价、钱包与交易流程 |
| 流动性 | [liquidity/README.md](liquidity/README.md)：V2/V3 功能，与 Swap 引擎迁移分开 |
| 架构 | [代码入口](architecture/frontend-map.md)、[依赖与加载边界](architecture/runtime-boundary.md) |
| EVM 模式扩展 | [交易模式与公共 UI 契约](trading/evm-trade-mode-contract.md)：注册、公共流程、税率与加载边界 |
| 市场辅助与发行详情 | [公共数据契约](trading/evm-trade-mode-contract.md#发行详情与税率接口)：多链 Provider、详情缓存与独立税率策略；[辅助合约跨链契约](trading/swap-aggregator/market-lens.md)：Reader 调度、独立识别、普通币/内盘统一市价，Robinhood 已部署和本地接入 |
| 开发维护 | [development/README.md](development/README.md)：性能、兼容、接链、RPC 与交付 |
| 静态数据 | [backend/README.md](backend/README.md)：列表、榜单、公告及发布契约 |
| 后端服务 | [根目录 backend/README.md](../backend/README.md)：Nginx、服务器信息、Graph/DEX/Gecko 反代、Transit 池信息、[Pancake 候选池](../backend/pancake.md)及 [TokenPocket dexs 路线](../backend/quote3.md)；Graph 多 Key 维护与上传工具也在此说明，Worker/K 线公共请求接入见池来源文档 |
| 后端 v3 | [流式报价与候选服务](trading/swap-aggregator/backend-candidate-service-plan.md)：`POST /v3/quote`、批量单腿探测、RPC 均衡及[七天历史路线](trading/swap-aggregator/backend-candidate-service-plan.md#七天历史报价)已部署；前端历史重报已接入、静态站点需独立发布，v2 与健康接口已移除 |
| 独立快速报价 | [FastPathQuoter 与后端快报](trading/swap-aggregator/fast-path-quoter.md)：六链在后端 v3 内并行快报及完整寻优，快报池身份同轮复用；前端不另发快报 RPC |
| 后端首报与入口 | [首报、共享调度与入口规则](trading/swap-aggregator/backend-candidate-service-optimization.md)：`knownPools` 首报、共享发现、流式背压及两个计算线程；[IP 限流与请求来源限制](trading/swap-aggregator/backend-candidate-service-optimization.md#v3-ip-限流与请求来源限制)明确每 IP 10 次/秒、允许域名/本地开发及取消全局 32 并发；后端及 Nginx 已部署核验，前端客户端改动尚未发布 |
| 安全 | [security/contract-boundaries.md](security/contract-boundaries.md)：长期风险边界 |

## 归类原则

- 共用交易规则只放 [trading/common-rules.md](trading/common-rules.md)；每种体系的专属流程、ABI、错误表和协议说明归属其自己的目录。
- “旧体系”不等于“已停用”。是否启用查当前代码与链 Profile，不按文件名称或预期迁移删除实现。
- 交易体系变化时按 [体系维护边界](trading/README.md#体系变化时如何维护) 更新对应链资料，不把 RouteFi 特例不断追加到通用规则。
- 只保留当前事实、关键约束、唯一代码入口、重要故障结论和必要接口契约。旧计划、验收表、小修复与阶段流水通过 Git 查询。
- ABI 文件随体系归类，但仍有测试/脚本使用时必须同步更新引用。不得为整理文档删除有效参考。
- 临时外部交接放项目 `.tmp`，不归入当前体系或当成已完成迁移证据。
