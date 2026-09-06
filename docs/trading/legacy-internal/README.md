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
旧聚合最小 ABI 和实现位于
[domains/quotes/internal/aggregator](../../../src/ecosystems/evm/domains/quotes/internal/aggregator/)。

该源码目录还混有当前 Unified 复用的内盘详情、标签与类型。官方详情读取属于当前能力，旧聚合报价/执行属于另一回事；删除旧引擎前应先分离这些当前依赖。

旧地址、主网样例、历史手续费与交易验证过程从 Git 查询。ABI 被测试使用不代表旧部署仍被生产启用。
退役清理时可同步删除旧实现、只服务旧实现的测试/脚本和参考文件；测试引用不是永久保留理由。不能在仅整理文档时留下悬空引用，也不能连带删除当前 Unified 仍使用的详情能力。
