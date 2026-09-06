# 交易体系与阅读范围

这是交易文档的总入口。先确认当前链、Swap 引擎和具体操作，再读 [共用约束](common-rules.md) 及对应体系。
链名是运行配置，交易体系才是文档的主要归属。

## 当前分布

| 体系 | 当前范围 | 文档地位 |
| --- | --- | --- |
| [Unified](unified/README.md) | BSC；当前使用 V26 部署及 V7 ABI 命名 | 当前接入体系；按版本与链承载各自差异 |
| [RouteFi](routefi/README.md) | Base、Ethereum、Arbitrum、PGP、X Layer、Robinhood 的常规 Swap | 旧体系，仍在使用；未来可按用户确认逐链迁移 |
| [Solana](solana/README.md) | Solana | 独立钱包、SDK、报价和交易体系 |
| [旧 BSC 内盘聚合](legacy-internal/README.md) | 旧聚合实现/ABI 的兼容与回归用途 | 非当前 BSC 默认入口，也不等同于 RouteFi |

核对依据：[chain-engine.ts](../../src/ecosystems/evm/domains/unified/core/chain-engine.ts)、
[默认报价源注册](../../src/ecosystems/evm/domains/quotes/default-quote-source-registry.ts)、
[链 Profile](../../src/ecosystems/evm/config/profiles/)。
代码中的 EVM `legacy` 分类仍包含不同具体模式，不能机械地把所有 legacy 模式解释成同一个 RouteFi 协议。

Native Wrap 是具体操作能力，沿各生态现有专用入口执行，不归属某个聚合引擎；
[流动性](../liquidity/README.md) 是另一项功能，Swap 引擎迁移不自动意味着替换 V2/V3 Liquidity。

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
