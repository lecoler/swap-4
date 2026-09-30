# RouteFi 旧交易体系（仍在使用）

核对日期：2026-09-06。RouteFi 是仍有链使用的旧交易体系，当前归属见 [交易体系索引](../README.md)。BSC 当前生产 Swap 见 [Unified](../unified/bsc.md)。
本目录集中维护 RouteFi 专属执行约束、路线展示和错误表；未来可能由 Unified 替代，只有实际切换并核对使用方后才移除，见 [体系变化时如何维护](../README.md#体系变化时如何维护)。这不是当前迁移计划。
历史 BSC RouteFi 不能恢复为默认引擎。旧 BSC 内盘聚合报价与执行已退役，官方详情读取归当前 Unified 使用。

## 事实源

- 链级地址、Gas、RPC、Handler、Liquidity：[config/profiles](../../../src/ecosystems/evm/config/profiles/)。
- 询价与固定 Route：[routefi/onchain](../../../src/ecosystems/evm/domains/routefi/onchain/)。
- source 注册：[modes](../../../src/ecosystems/evm/features/swap/modes/)，领域契约位于 [domains/quotes](../../../src/ecosystems/evm/domains/quotes/)。
- 页面/提交/刷新入口：[前端复用索引](../../architecture/frontend-map.md)。
- 显示字段与协议解释：[路线展示](route-display.md)。
- 跨体系约束：[交易共用规则](../common-rules.md)；本文只补充 RouteFi 特有行为。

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
- Ethereum、Base、Arbitrum、PGP、X Layer 的 RouteFi Profile 启用 `exact-input-net-output` 账户模拟能力。只在 Exact Input、同链钱包、有效当前报价、足额余额与授权条件下发起；手动模式也可只读更新展示，不改变手动滑点。Robinhood 当前分支普通 Swap 已使用 [新聚合动态税](../swap-aggregator/README.md#动态税升级与旧合约兼容)，其旧 Profile 仅随剩余兼容消费者保留。
- 模拟使用固定 Route 的 Executor 返回到账额；部署或 ABI 变化时必须重新核对其与接收余额增量的语义。Exact Output 继续既有 Handler 补偿，不直接套用 Exact Input 账户模拟。
- BSC Unified 的 Simulator 调用与请求身份独立；公共生命周期和滑点策略见 [模式契约](../evm-trade-mode-contract.md)。

## 接入共用提交流程

- 复用 [EVM 共用执行层](../common-rules.md#evm-共用执行层) 中的 SubmitAttempt、allowance snapshot、Gas 预检和交易反馈。
- 独立授权后的额度复查由共用流程负责；RouteFi 再重建本来源需要的 quote/final decision，继续使用已选固定 Route，不借机切换路线或自动发送 Swap。
- PGP 的交易类型属于 [链级约束](../../development/evm-chain-integration.md)，不定义为 RouteFi 的通用交易格式。

## Handler 与展示

- Handler 的 QuoteEngine/Executor 由调用参数传入，不能在新合约中固化跨链地址。切换部署需原子更新 Profile、ABI/schema 与缓存身份。
- Handler 只读价格为 indicative display，不是可信 Oracle；不能用于清算、借贷或替代交易 minOut。
- 各链 direct-reverse / independent-route 能力由 Profile/Handler 决定；independent-route 测税不能成为用户交易重新寻路入口。
- rebasing/reflection、不可信 returndata 和第三方来源失败等残余风险见 [长期安全边界](../../security/contract-boundaries.md)。
- RouteFi 合约错误通过 [contract-errors.json](references/contract-errors.json) 对照，具体原因沿共用 ErrorBanner 展示。错误表被测试引用，不能随文档清理删除。

回归入口为 routefi-errors、quote/refresh、exact-output-compat、allowance、submit 相关测试和对应链 E2E。
链上脚本结果是日期/区块快照，不能当成永久事实。
