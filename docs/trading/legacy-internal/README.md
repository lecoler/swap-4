# 旧 BSC 内盘聚合 ABI：兼容参考

这是旧内盘聚合 V1 的结构参考，是独立于 RouteFi 的兼容资料，不是 BSC 当前生产交易入口，也不属于通用交易规则。
当前 BSC 已使用 [Unified](../unified/bsc.md)，不能根据本目录恢复旧入口。

## 为什么仍保留

| 文件 | 当前用途 |
| --- | --- |
| [quote-engine-v1.abi.json](abis/quote-engine-v1.abi.json) | ABI 一致性测试；旧聚合只读验证脚本 |
| [swap-executor-v1.abi.json](abis/swap-executor-v1.abi.json) | ABI 一致性测试 |

使用方：
[bsc-internal-aggregator-abi.test.ts](../../../tests/unit/bsc-internal-aggregator-abi.test.ts)、
[validate-bsc-internal-market-aggregator.mjs](../../../scripts/dev/validate-bsc-internal-market-aggregator.mjs)。
生产最小 ABI 和兼容实现位于
[domains/quotes/internal/aggregator](../../../src/ecosystems/evm/domains/quotes/internal/aggregator/)。

旧地址、主网样例、历史手续费与交易验证过程从 Git 查询。ABI 被测试使用不代表旧部署仍被生产启用。
只有移除全部对应兼容实现/测试/脚本引用后才能一并删除这些文件。
