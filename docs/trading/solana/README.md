# Solana 独立交易体系

Solana 不属于 RouteFi 或 EVM Unified 的接链分支；共享界面不意味着共享执行模型。

## 代码入口

| 能力 | 入口 |
| --- | --- |
| 页面与生命周期 | [SolanaShell](../../../src/ecosystems/solana/SolanaShell.tsx)、[use-solana-quote](../../../src/ecosystems/solana/pages/use-solana-quote.ts) |
| 代币目录与币对 | [use-solana-tokens.ts](../../../src/ecosystems/solana/pages/use-solana-tokens.ts)，拥有自定义/静态代币、program 元数据及选择动作；`mint-program-observer.ts` 延迟探测并暂停后台重试 |
| 余额生命周期 | [use-solana-balances.ts](../../../src/ecosystems/solana/pages/use-solana-balances.ts)，按账户隔离展示、发布部分结果及刷新；`balance-reader.ts` 延迟加载并去重读取 |
| 报价请求/response | [quote.ts](../../../src/ecosystems/solana/domains/quote.ts) |
| Mint program 与余额 | [mint-program.ts](../../../src/ecosystems/solana/domains/mint-program.ts)、[token-list.ts](../../../src/ecosystems/solana/domains/token-list.ts)、[balances.ts](../../../src/ecosystems/solana/domains/balances.ts) |
| swap 构造、预模拟与有效期 | [swap.ts](../../../src/ecosystems/solana/domains/swap.ts) |
| 提交意图 | [solana-trade-execution.ts](../../../src/ecosystems/solana/pages/solana-trade-execution.ts)，统一 swap/wrap/unwrap 的延迟构造与钱包调用前校验 |
| 钱包发送/确认 | [wallet-transaction.ts](../../../src/ecosystems/solana/domains/wallet-transaction.ts) |
| SDK 初始化 | [sdk-runtime.ts](../../../src/ecosystems/solana/domains/sdk-runtime.ts)，先 Buffer 后 SDK |
| API/RPC/费用配置 | [config.ts](../../../src/ecosystems/solana/domains/config.ts) |

## 专属约束

- Mint、token program、原生 SOL/wrapped 语义及钱包类型使用本生态模型，不复用 EVM address/allowance。
- 已确认的 mint program 按 mint 合并到统一代币列表，供选择器、交易币对和余额读取共用；列表名称优先级不覆盖 program 元数据。未知 program 需完成两个 token program 的账户扫描才能认定余额为 0；识别失败保留未知并退避重试，补全元数据后重读余额。
- 金额变化/切币/账户变化后，只有最新 quote identity 可以写回；卸载必须停止对应任务。
- 提交固定账户、provider、币对、主动输入和交易设置；异步构造后及调用钱包前必须确认意图仍有效。离开页面或修改意图后不继续打开旧交易的钱包确认；已经提交的交易仍保留对应反馈。
- 节目单只避让当前报价的首次关键窗口（最长 12 秒）与提交操作；常规后台报价刷新不阻塞节目单，也不取消其在途刷新。超时只放行次要内容，不改变交易有效报价要求。
- 报价的动态滑点和 Token-2022 费用分支按现有 API 模型处理，不引入 Handler/UnifiedTaxSimulator。
- swap response 必须有有效 lastValidBlockHeight 且服务端 simulationError 为空；钱包签名前用当前 Connection 模拟原始交易，保留源码定义的高度窗口。
- 保持 preflight、confirmed 和 blockheight 确认机制，不盲重发已过期/未知状态交易。
- 本地 wrap/unwrap 属于本生态能力，不转交 EVM 的 Native Wrap 或聚合协议。
- SDK、RPC 与钱包重实现按需加载，轻量选择/显示路径不反向加载它们。

通用交互见 [common-rules](../common-rules.md)，依赖边界见 [architecture](../../architecture/runtime-boundary.md)。
现有回归在 tests/unit 的 solana-quote、solana-quote-controller、solana-swap、钱包和对应浏览器测试中；本文不复制验收历史。
