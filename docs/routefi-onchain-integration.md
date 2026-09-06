# RouteFi 当前接入约束

核对日期：2026-09-06。适用于仍使用 RouteFi 的 EVM 链；BSC 当前生产 Swap 见 [Unified](bsc-unified-integration.md)。
历史 BSC RouteFi 及内盘聚合只保留兼容/回归用途，不能按本文恢复为 BSC 默认引擎。

## 事实源

- 链级地址、Gas、RPC、Handler、Liquidity：[config/profiles](../src/ecosystems/evm/config/profiles/)。
- 询价与固定 Route：[routefi/onchain](../src/ecosystems/evm/domains/routefi/onchain/)。
- source 注册：[domains/quotes](../src/ecosystems/evm/domains/quotes/)。
- 页面/提交/刷新入口：[前端复用索引](frontend-reuse-guide.md)。
- 显示字段与协议解释：[protocol-pool-display](routefi-protocol-pool-display.md)。

## 路线与金额

- quoteBest 只作路径发现；用户提交必须使用当前有效固定 Route，不在 Executor 重新竞价/选路。
- Route/quote 身份包含链、方向、token pair、quote side、金额及相关 Profile、费用、税率/账户保护身份。不能消费跨上下文旧值。
- quote 和 Handler 展示现价独立调度、独立 direct eth_call；不要恢复 Multicall 或 JSON-RPC batch 来捆绑它们。
- common token 清单复用唯一领域模块；原生币/wrapped、fee mode、value 和 allowance 必须按 intent 区分。
- quote timing 使用链级 policy，软刷新不取消有效 executable，确定性失败或超过硬有效期撤销执行状态。
- 非常用币既有 0.8% UI-only 偏移仅用于显示估算；common/common 不偏移。显示估算不能进入 calldata。
- Exact Input 最小接收按原始 quoted output 与有效滑点使用 BigInt 向下取整；不能在保护值上再次扣除展示偏移。

## 税币 Exact Output 与账户保护

- 只有当前方向完整、fresh、trusted-exact 的税率 evidence 才能进入既有 Exact Output 兼容分支。
- gross-up 与市场滑点分开；兼容分支按固定 Exact Input 执行时，硬 minOut 仍为用户原始接收量，固定支付额不能再次展示偏移。
- 同一个 Handler 结果部分阶段失败，不抹除已完成的当前方向证据；缺失值不伪造为零。纯 common/common 直接使用既有零税结果，不新增测税。
- 手动滑点不额外引入无关测税门禁；Exact Output 兼容需要已有 selection 测税结果时，等待同一进行中任务以确定语义，不另起一轮。
- account-aware protection 只约束 swap intent，不把独立 reset/approve 当成需要账户输出模拟的交易。
- BSC Unified 的 Simulator/动态税状态与本路径完全分离。

## 授权与提交

- 点击同步建立 SubmitAttempt，等待现有依赖时显示 loading 并保持报价调度。旧 SwapStatus/通用 loading 不能决定 CTA。
- allowance snapshot 必须匹配账户、链、token、spender、required、mode 和 revision；stale/unknown 不直接消费。依赖失败要退出 loading 并可恢复。
- 精准/有限授权周期安静核对，无限授权跳过无意义轮询；receipt 后强制刷新不能被并发旧读覆盖。
- 独立授权成功统一调用 swap-post-approval-allowance，再由本来源重建必要 quote/final decision；不自动发送 Swap。
- 最终 calldata、value、account 确定后单次 Gas 预估，失败展示合约/钱包错误，不换节点或重新报价重试最终预估。行情只读 RPC 的故障策略与最终交易预检不是同一机制。
- 用户拒签先于 RPC 错误分类，结束会话并保留可恢复的有效报价；不自动重试钱包请求。
- PGP 必须 legacy Type-0；已广播交易继续既有 receipt、通知、历史与刷新流程。

## Handler 与展示

- Handler 的 QuoteEngine/Executor 由调用参数传入，不能在新合约中固化跨链地址。切换部署需原子更新 Profile、ABI/schema 与缓存身份。
- Handler 只读价格为 indicative display，不是可信 Oracle；不能用于清算、借贷或替代交易 minOut。
- 各链 direct-reverse / independent-route 能力由 Profile/Handler 决定；independent-route 测税不能成为用户交易重新寻路入口。
- rebasing/reflection、不可信 returndata 和第三方来源失败等残余风险见 [长期安全边界](contract-security-boundaries.md)。
- CTA 保持简短；具体 revert、transport 和保护原因展示在 ErrorBanner。错误表 [RouteFiContractErrors.json](RouteFiContractErrors.json) 被测试引用，不能随文档清理删除。

回归入口为 routefi-errors、quote/refresh、exact-output-compat、allowance、submit 相关测试和对应链 E2E。
链上脚本结果是日期/区块快照，不能当成永久事实。
