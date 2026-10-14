# Unified 交易体系

Unified 是 BSC 的旧 quote/plan/execution 体系，不从旧 RouteFi 的 Route/Handler 规则推导行为。当前分支 BSC 已切换[新聚合 Swap](../swap-aggregator/bsc.md)，本目录保留旧实现的接口、历史交易兼容与回归工具；静态前端发布状态单独核对。

| 内容 | 入口 |
| --- | --- |
| BSC 产品能力、plan、spender、税率与缓存 | [bsc.md](bsc.md) |
| BSC V7 tuple / 当前 V26 兼容 ABI 与错误表 | [版本化参考](references/bsc-single-plan-v7/README.md) |
| 共用金额和 EVM 执行层 | [common-rules](../common-rules.md) |

新链使用 Unified 时，其协议共性留在此目录，链级配置/例外单独描述；版本改变但 ABI 命名未变时，以 Profile 和实际绑定为准。
只有用户确认且代码实际接入后，才把该链加入 [体系分布](../README.md)；不把“未来可能替换 RouteFi”写成已完成迁移。

与旧 RouteFi 分别维护完整 ABI、错误表、模拟身份和缓存语义。共享钱包、CTA、Gas 预检及基础视图继续复用。
