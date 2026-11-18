# 交易体系与阅读范围

这是交易文档的总入口。先确认当前链、Swap 引擎和具体操作，再读 [共用约束](common-rules.md) 及对应体系。
链名是运行配置，交易体系才是文档的主要归属。

## 当前分布

| 体系 | 当前范围 | 文档地位 |
| --- | --- | --- |
| [Unified](unified/README.md) | BSC 旧 V26 部署及 V7 ABI 命名 | 后端 v3 快报复用只读 QuoteFacade 路线发现；旧执行器只保留历史兼容及回归 |
| [RouteFi](routefi/README.md) | 历史交易、PGP 价格锚与其他兼容消费者 | 当前分支新报价均已迁移；删除前仍需核对剩余调用 |
| [新聚合 Swap](swap-aggregator/README.md) | Robinhood：Uniswap V2/V3/V4、Pons/Flap 曲线及发行详情；[Ethereum](swap-aggregator/ethereum.md)、[Base](swap-aggregator/base.md)、[Arbitrum](swap-aggregator/arbitrum.md)：Uniswap V2/V3/V4；[BSC](swap-aggregator/bsc.md)：Uniswap、Pancake/Infinity、FstSwap、内盘（含 Genius.fun）及子母币；[Metric](swap-aggregator/metric.md)：BSC/Ethereum/Robinhood；[X Layer](swap-aggregator/xlayer.md)：Uniswap、PotatoSwap、DYORSwap、QuickSwap Algebra；[PGP](swap-aggregator/pgp.md)：PGPSwap V2 | 六链消费后端 v3 报价流；PGP 本地报价，无第三方池来源请求。验证范围见各链文档，静态站点版本单独核对 |
| [Solana](solana/README.md) | Solana | 独立钱包、SDK、报价和交易体系 |

核对依据：[默认报价源注册](../../src/ecosystems/evm/features/swap/modes/default-quote-source-registry.ts) 与 [链注册](../../src/ecosystems/evm/config/registrations/)。生产 Swap 只注册新聚合模式和 Native Wrap，不再注册旧 Unified、RouteFi、V2 子母币或各内盘独立模式，也不在新模式失败时回退旧引擎。
旧 ABI、查询工具、价格锚、历史授权与待确认交易依赖按实际消费者保留；文件名含旧体系不代表仍有旧交易入口。

Native Wrap 是具体操作能力，沿各生态现有专用入口执行，不归属某个聚合引擎；
[流动性](../liquidity/README.md) 是另一项功能，Swap 引擎迁移不自动意味着替换 V2/V3 Liquidity。

BSC 另有独立的[限价挂单](bsc-limit-orders.md)，使用 MuskLimitOrder V2 签名订单、撤单及私有订单查询。

## 公共发行详情

[公共数据契约](evm-trade-mode-contract.md#发行详情与税率接口) 提供多链 Provider、详情控制器、独立税率策略及 BSC 映射。新聚合 [市场辅助合约契约](swap-aggregator/market-lens.md) 分离 Reader/详情调度、批量识别与普通币/内盘统一市价；Robinhood/BSC 接入各自发行平台，Ethereum/Base 使用普通币市价及空发行来源配置。

## 新聚合 Swap

[架构与接口](swap-aggregator/README.md) 定义主入口、候选读取、路径报价、固定重报及按链配置的适配器。六链由[后端 v3](swap-aggregator/backend-candidate-service-plan.md)采集池并执行 EI/EO 寻优，前端消费结果并固定刷新；PGP 本地报价。[独立测税](swap-aggregator/tax-simulator.md) 接入路径基础税及按需转账测税，当前验证边界见 [验证约定](swap-aggregator/validation.md)。
[发行平台接入](swap-aggregator/launchpads.md) 记录实际市场、两种曲线适配器、选币即识别、接收能力与公共详情/市价接入。
[样本验证约定](swap-aggregator/validation.md) 定义候选、EI/EO 路径选择、固定路线数量预估、辅助合约及交易验证。
[错误规范](swap-aggregator/errors.md) 是新主入口与适配器的错误签名、回退透传及前端分类事实源。
[Uniswap 适配器规范](swap-aggregator/uniswap-adapters.md) 固定 V2/V3/V4 的部署划分、一跳/多跳段报价与执行和税币 EI/EO 实现要求。
[动态税与兼容边界](swap-aggregator/README.md#动态税升级与旧合约兼容)：生产流程使用新模式路径测税和 EI/EO 账户保护；旧模式测税准备、提交协调及后台任务已退出公共页面。
[前端参数准备](swap-aggregator/frontend-config.md) 定义独立配置目录、按链启用边界、协议来源、V3 fee、V4 模板/hookData；地址和 ABI 从已核验部署产物生成，扩展某链不自动改变其他链能力。
旧合约入口集中在方案的“参考代码”，不继承其全部架构；实际地址由部署清单生成，主入口与旧 Executor 地址不同。

## 阅读与内容归属

- 金额、过期上下文、显示与执行隔离，以及 EVM 共用授权/提交约束：读 [common-rules](common-rules.md)。
- RouteFi 的固定 Route、Handler evidence、税币 Exact Output 和 protocolType：只在 RouteFi 目录维护。
- Unified 的 plan、QuoteFacade/Executor、Simulator、部署版本差异：只在 Unified 目录维护。
- Solana 的 API response、blockhash/高度窗口、SDK 与签名发送：只在 Solana 目录维护。
- ABI/错误表跟随其体系。合约文件名含 RouteFi 不代表它属于旧 RouteFi 引擎，例如 Unified V7 完整 ABI 仍保留官方合约名。

## 体系变化时如何维护

以下是未来发生迁移时的维护规则，不是现在的开发计划：

1. 用户确认某条链迁移后，核对实际 registry/Profile、quote/submit、target/spender、缓存和错误语义；不能只改文档中的引擎名称。
2. 将新体系的链级差异写入对应目录。共用规则保持协议无关，不复制旧 Handler 或 Route 特例。
3. 更新本页范围、项目状态、代码入口和引用；生产实现、验证结果与发布分别确认。
4. RouteFi 仍有任何在用链或兼容消费者时保留其资料。全部退出后核对源码、测试、脚本、历史授权撤销、缓存迁移和回滚依赖，再按实际需要删除对应资料。
5. 不把 RouteFi 目录整体改名为 Unified，不因换引擎删除共享钱包/UI/Liquidity，也不把旧验收自动转成新任务。
