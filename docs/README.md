# MuskSwap：AI 上下文入口

先读根目录 [AGENTS.md](../AGENTS.md) 与 [项目状态](project-status.md)，再按本次任务选择下面的目录。
不要默认通读所有交易体系，也不要把旧 RouteFi/Unified 的规则套到新聚合 Swap。

| 分类 | 内容与阅读入口 |
| --- | --- |
| 交易体系 | [trading/README.md](trading/README.md)：当前引擎分布、共用边界和体系归属 |
| 新聚合 Swap | [当前架构与接口](trading/swap-aggregator/README.md)、[发行平台](trading/swap-aggregator/launchpads.md)、[独立测税](trading/swap-aggregator/tax-simulator.md)、[前端配置](trading/swap-aggregator/frontend-config.md)、[验证约定](trading/swap-aggregator/validation.md)：六链使用后端 v3，PGP 保持前端本地 V2；各链入口见交易体系索引 |
| 适配器动态配置 | [页面适配器配置](trading/swap-aggregator/frontend-config.md#页面适配器配置)：每页一次 GET，沿用适配器白名单，不新增 v3 版本参数；地址升级后提示刷新，主入口与收费配置仍固定 |
| Arbitrum 新模式 | [链级接入与部署](trading/swap-aggregator/arbitrum.md)：首批 11 个基础合约及后续查询升级见链级清单，前端消费 v3；子图仅后台补池 |
| PGP 新模式 | [链级接入与部署](trading/swap-aggregator/pgp.md)：九个合约已部署核验、当前分支已启用；仅本链 V2、无 Worker 池来源 API |
| Unified | [trading/unified](trading/unified/README.md)：BSC 旧部署、只读 QuoteFacade 路线发现及回归工具；后端快报复用发现能力，不复用旧交易执行 |
| RouteFi | [trading/routefi](trading/routefi/README.md)：保留历史交易、价格锚与其他兼容消费者，新报价已迁移 |
| Solana | [trading/solana](trading/solana/README.md)：独立报价、钱包、交易流程及[元数据/风险代理](trading/solana/README.md#元数据与风险代理) |
| 流动性 | [liquidity/README.md](liquidity/README.md)：V2/V3 功能，与 Swap 引擎迁移分开 |
| 架构 | [代码入口](architecture/frontend-map.md)、[依赖与加载边界](architecture/runtime-boundary.md) |
| EVM 模式扩展 | [交易模式与公共 UI 契约](trading/evm-trade-mode-contract.md)：注册、公共流程、税率与加载边界 |
| 市场辅助与发行详情 | [公共数据契约](trading/evm-trade-mode-contract.md#发行详情与税率接口)：多链 Provider、详情缓存与独立税率策略；[辅助合约跨链契约](trading/swap-aggregator/market-lens.md)：Reader 调度、独立识别、普通币/内盘统一市价；按链部署和能力映射 |
| 开发维护 | [development/README.md](development/README.md)：性能、兼容、接链、RPC 与交付 |
| 静态数据 | [backend/README.md](backend/README.md)：列表、榜单、公告及发布契约 |
| 池与市场反代 | [根目录 backend/README.md](../backend/README.md)：`api.muskswap.club` 的 Graph/DEX/Gecko 反代、Transit、[Pancake 候选池](../backend/pancake.md)及 [TokenPocket 路线](../backend/quote3.md)；独立于 v3 报价服务，保留 K 线及显式对照工具使用 |
| 服务端池来源 | [逐链来源与接入契约](trading/swap-aggregator/backend-candidate-service-plan.md#来源与共享任务)：以服务端能力表为准；包含 Metric 三链及 X Layer DexPaprika。候选评估中的 API 不等于已启用来源 |
| 后端 v3 | [流式报价与候选服务](trading/swap-aggregator/backend-candidate-service-plan.md)：`POST /v3/quote`、批量单腿探测、RPC 均衡及[七天历史路线](trading/swap-aggregator/backend-candidate-service-plan.md#七天历史报价)已部署；前端历史重报已接入，静态站点版本独立核验；该服务的 v2 与健康接口已移除 |
| 独立快速报价 | [FastPathQuoter 与后端快报](trading/swap-aggregator/fast-path-quoter.md)：六链在后端 v3 内并行快报及完整寻优，快报池身份同轮复用；前端不另发快报 RPC |
| 后端首报与入口 | [首报、共享调度与入口规则](trading/swap-aggregator/backend-candidate-service-optimization.md)：`knownPools` 首报、共享发现、流式背压、两个路线线程和一个准备线程；[IP 限流与请求来源限制](trading/swap-aggregator/backend-candidate-service-optimization.md#v3-ip-限流与请求来源限制)明确每 IP 10 次/秒及来源规则；后端、Nginx 和静态站点分别发布核验 |
| 安全 | [security/contract-boundaries.md](security/contract-boundaries.md)：长期风险边界 |

## 归类原则

- 共用交易规则只放 [trading/common-rules.md](trading/common-rules.md)；每种体系的专属流程、ABI、错误表和协议说明归属其自己的目录。
- “旧体系”不等于“已停用”。是否启用查当前代码与链 Profile，不按文件名称或预期迁移删除实现。
- 交易体系变化时按 [体系维护边界](trading/README.md#体系变化时如何维护) 更新对应链资料，不把 RouteFi 特例不断追加到通用规则。
- 只保留当前事实、关键约束、唯一代码入口、重要故障结论和必要接口契约。旧计划、验收表、小修复与阶段流水通过 Git 查询。
- ABI 文件随体系归类，但仍有测试/脚本使用时必须同步更新引用。不得为整理文档删除有效参考。
- 临时外部交接放项目 `.tmp`，不归入当前体系或当成已完成迁移证据。
