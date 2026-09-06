# Solana 独立交易体系

Solana 不属于 RouteFi 或 EVM Unified 的接链分支；共享界面不意味着共享执行模型。

## 代码入口

| 能力 | 入口 |
| --- | --- |
| 页面与生命周期 | [SolanaShell](../../../src/ecosystems/solana/SolanaShell.tsx)、[use-solana-quote](../../../src/ecosystems/solana/pages/use-solana-quote.ts) |
| 报价请求/response | [quote.ts](../../../src/ecosystems/solana/domains/quote.ts) |
| swap 构造、预模拟与有效期 | [swap.ts](../../../src/ecosystems/solana/domains/swap.ts) |
| 钱包发送/确认 | [wallet-transaction.ts](../../../src/ecosystems/solana/domains/wallet-transaction.ts) |
| SDK 初始化 | [sdk-runtime.ts](../../../src/ecosystems/solana/domains/sdk-runtime.ts)，先 Buffer 后 SDK |
| API/RPC/费用配置 | [config.ts](../../../src/ecosystems/solana/domains/config.ts) |

## 专属约束

- Mint、token program、原生 SOL/wrapped 语义及钱包类型使用本生态模型，不复用 EVM address/allowance。
- 金额变化/切币/账户变化后，只有最新 quote identity 可以写回；卸载必须停止对应任务。
- 报价的动态滑点和 Token-2022 费用分支按现有 API 模型处理，不引入 Handler/UnifiedTaxSimulator。
- swap response 必须有有效 lastValidBlockHeight 且服务端 simulationError 为空；钱包签名前用当前 Connection 模拟原始交易，保留源码定义的高度窗口。
- 保持 preflight、confirmed 和 blockheight 确认机制，不盲重发已过期/未知状态交易。
- 本地 wrap/unwrap 属于本生态能力，不转交 EVM 的 Native Wrap 或聚合协议。
- SDK、RPC 与钱包重实现按需加载，轻量选择/显示路径不反向加载它们。

通用交互见 [common-rules](../common-rules.md)，依赖边界见 [architecture](../../architecture/runtime-boundary.md)。
现有回归在 tests/unit 的 solana-quote、solana-quote-controller、solana-swap、钱包和对应浏览器测试中；本文不复制验收历史。
