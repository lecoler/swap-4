# BSC Unified ABI 与错误参考

当前部署值以 [BSC Profile](../../../src/ecosystems/evm/domains/unified/chains/bsc/profile.ts) 为准；
当前接入规则见 [Unified](../../bsc-unified-integration.md)。
目录保留 V7 命名是因为当前 V26 沿用其方法与 tuple schema，不代表仍在旧部署。

## 文件和边界

- [QuoteFacade 完整 ABI](abis/RouteFiBscSinglePlanQuoteFacadeV7.json)。
- [Executor 完整 ABI](abis/RouteFiBscSinglePlanExecutorV7.json)。
- [错误映射](bsc-single-plan-v7-errors.zh-CN.json)：协议参考，生产解析应与之保持对应。

完整 ABI 是 [结构回归测试](../../../tests/unit/unified-v7-production-abi.test.ts) 的基准；
生产只加载 [single-plan-v7](../../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/) 中实际调用的最小 ABI。
保留在 ABI 中的内盘 Exact Output 或 OnlySelf 内部入口，不自动成为产品能力。

变更 QuoteFacade、Executor、辅助合约或 schema 时，需重新核对网络、代码身份、ABI tuple 与实际绑定，
同时更新 Profile、错误解析、缓存 revision 和测试。不能运行时引用临时交接目录。
历史 codehash 核验、样例价格和验收过程通过 Git 查询，不在此维护部署流水。
