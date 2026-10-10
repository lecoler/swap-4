# MuskSwap：AI 上下文入口

先读根目录 [AGENTS.md](../AGENTS.md) 与 [项目状态](project-status.md)，再按本次任务选择下面的目录。
不要默认通读所有交易体系，尤其不要把旧 RouteFi 的规则套到 Unified。

| 分类 | 内容与阅读入口 |
| --- | --- |
| 交易体系 | [trading/README.md](trading/README.md)：当前引擎分布、共用边界和体系归属 |
| 新聚合 Swap | [当前架构与接口](trading/swap-aggregator/README.md)、[发行平台](trading/swap-aggregator/launchpads.md)、[独立测税](trading/swap-aggregator/tax-simulator.md)、[前端配置](trading/swap-aggregator/frontend-config.md)、[验证约定](trading/swap-aggregator/validation.md)：Robinhood 核心七合约、市场九合约及测税辅助合约已部署并本地接入，生产前端未发布 |
| Unified | [trading/unified](trading/unified/README.md)：当前 BSC 接入；未来其他链的 Unified 资料也归这里 |
| RouteFi | [trading/routefi](trading/routefi/README.md)：旧交易体系，仍服务尚未迁移的 EVM 链 |
| Solana | [trading/solana](trading/solana/README.md)：独立报价、钱包与交易流程 |
| 流动性 | [liquidity/README.md](liquidity/README.md)：V2/V3 功能，与 Swap 引擎迁移分开 |
| 架构 | [代码入口](architecture/frontend-map.md)、[依赖与加载边界](architecture/runtime-boundary.md) |
| EVM 模式扩展 | [交易模式与公共 UI 契约](trading/evm-trade-mode-contract.md)：注册、公共流程、税率与加载边界 |
| 市场辅助与发行详情 | [公共数据契约](trading/evm-trade-mode-contract.md#发行详情与税率接口)：多链 Provider、详情缓存与独立税率策略；[辅助合约跨链契约](trading/swap-aggregator/market-lens.md)：Reader 调度、独立识别、普通币/内盘统一市价，Robinhood 已部署和本地接入 |
| 开发维护 | [development/README.md](development/README.md)：性能、兼容、接链、RPC 与交付 |
| 静态数据 | [backend/README.md](backend/README.md)：列表、榜单、公告及发布契约 |
| 后端服务 | [根目录 backend/README.md](../backend/README.md)：Nginx、服务器信息、Graph 反代、Transit 池信息提取及上传工具；已部署，前端 Worker 接入见池来源文档 |
| 安全 | [security/contract-boundaries.md](security/contract-boundaries.md)：长期风险边界 |

## 归类原则

- 共用交易规则只放 [trading/common-rules.md](trading/common-rules.md)；每种体系的专属流程、ABI、错误表和协议说明归属其自己的目录。
- “旧体系”不等于“已停用”。是否启用查当前代码与链 Profile，不按文件名称或预期迁移删除实现。
- 若用户后续确认 RouteFi → Unified 迁移，按 [体系维护边界](trading/README.md#体系变化时如何维护) 更新对应链资料，不把 RouteFi 特例不断追加到通用规则。
- 只保留当前事实、关键约束、唯一代码入口、重要故障结论和必要接口契约。旧计划、验收表、小修复与阶段流水通过 Git 查询。
- ABI 文件随体系归类，但仍有测试/脚本使用时必须同步更新引用。不得为整理文档删除有效参考。
- 临时外部交接放项目 `.tmp`，不归入当前体系或当成已完成迁移证据。
