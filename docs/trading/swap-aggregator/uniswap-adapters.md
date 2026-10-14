# Uniswap V2/V3/V4 适配器规范

本文描述已部署新版适配器，实际地址见架构中的当前部署清单。实现位于 `ca/swap/robinhood/adapters/`；公共结构与资金边界见 [架构](README.md)，错误见 [错误规范](errors.md)，验证边界见 [验证约定](validation.md)。

锁使用适配器自己的 transient storage。V3 路径/基线通过 memory 与绑定哈希的回调数据传递，活动池/预算/使用标记使用 transient，EO 递归保存恢复回调帧。V4 报价哨兵的标志和币种列表使用 transient 并清理；真实 Router 交易不因此增加中转或重复报价。

## 合约与来源

- 在 `ca/swap/robinhood/` 实现 `UniswapV2Adapter`、`UniswapV3Adapter`、`UniswapV4Adapter`，共用逻辑使用库/基类。一个调用执行一个协议兼容段，段内不切换适配器。
- 构造时绑定链、主入口、包装币及依赖：V2 Factory；V3 Factory/QuoterV2；V4 PoolManager/Universal Router/Permit2。按目标链代码和 ABI 核对，更换依赖部署新适配器。
- `tokens` 为完整正向路径，`hopData[i]` 分别携带 V2 Pair、V3 Pool/fee、V4 PoolKey/hookData。不同费率/Hook 可合段，每跳仍独立编码并核验来源、币对与方向。
- `context` 携带协议身份、支付分支与有效扣减参数；不能覆盖公共预算、路径和接收人。EO 公共数组仍向前，协议反向路径及回调由适配器编码。
- 执行仅接受固定主入口，报价公开。段末使用公共 `recipient`，内部跳按协议流转；本次输入/中间余款回主入口。候选合约仍从前端接收全部来源，不读取适配器配置。
- 输入资金借鉴 BSC 直付模型，支付描述和凭证按 [资金接口](README.md#输入资金与-eo-分工) 与报价计划一起定义。`getFundingPlan` 保持只读；需回调结算时，在验证协议债务后调用主入口受限的 `payActiveSegment`，付款目标与预算已经绑定。四个报价/执行业务方法不混入测税或池发现，不提供任意付款人/目标调用。

## 报价调用与状态

调用链为 `前端 eth_call → 路径/数量预估 → 适配器 quoteExactInput/Output → Quoter/Router`。统一报价入口非 `view`，内部普通 `CALL`；纯配置读取可为 `view`。

- 模拟返回前回滚，候选之间隔离；V4 同段保留实际 Router 多跳状态。跨段按各段报价衔接，再与主入口完整执行对照；共享 Hook 造成的实际偏差按具体调用修复，不按 Hook 地址或协议组合预先禁用路线。
- 报价不拉取用户资金或支付平台费，只解析当前报价机制预期的回退结果；协议失败原样报告，不返回零伪装成功。
- EI 检查指定输入消费，EO 检查足额目标；报价 delta 不证明真实转账、授权或最终到账成功，选中路线仍须完整模拟。
- V4 无 Hook 多跳 EO 先模拟末池能否足额输出；不足则立即返回 `InsufficientOutput`，避免极端输入债务继续向上游传播。预检状态全部回滚，最终仍以完整段报价为准；任何一跳带 Hook 时不使用该预检，保留完整调用的状态与身份。
- 固定路线失败不换池、重分段或静默改 Router/调用身份。V4 官方 Quoter 仅作对照，不能替换已选执行身份。

依据：[Solidity view/STATICCALL](https://docs.soliditylang.org/en/latest/contracts.html#view-functions)、[IQuoterV2](https://github.com/Uniswap/v3-periphery/blob/main/contracts/interfaces/IQuoterV2.sol)。

## 协议执行

| 协议 | 报价与执行要求 |
| --- | --- |
| V2 | 依路径储备/池费计算 EI/EO，纳入实际转移损耗；复用池须考虑前序状态。使用匹配 Router 或经验证的直接 Pair 执行，内部池→池。税币按实际入金交换，EO 反求必要输入并检查净目标，不花满用户上限 |
| V3 | 普通路径使用匹配 QuoterV2/SwapRouter 的一跳或多跳能力，EI 的 Router 中间持币计入真实资金路径。税币采用税感知直接 Pool.swap/callback 方案，绑定活动池、债务、次序及整段预算；需单独证明多跳 EI/EO 可行 |
| V4 | 使用实际 Universal Router 模拟完整段，在结算前捕获 delta 并回滚。执行按真实 unlock 构造交换、settle/take 和余款回收；收费点拆段独立结算，任一跳失败整笔回滚 |

段末支持直付时必须使用协议接收参数。V4 使用目标部署支持的显式接收人提取动作，如 `TAKE`，并保留足额校验；不先把输出交适配器再转发。必要转换或协议限制必须按声明资金路径报价。

依据：[V2 Router02](https://github.com/Uniswap/v2-periphery/blob/master/contracts/UniswapV2Router02.sol)、[V3 SwapRouter](https://github.com/Uniswap/v3-periphery/blob/main/contracts/SwapRouter.sol)、[V4Router](https://github.com/Uniswap/v4-periphery/blob/main/src/V4Router.sol)。

## V4 Hook 与资金结算

- 报价/执行绑定每跳 PoolKey、hookData、顺序、金额、方向、Router/适配器身份及 unlock 边界。Hook 的调用链身份不能由前端传一个用户地址替代；所需签名/状态不满足则失败。
- 原生 ETH 与 WETH 按池 currency 区分，不替换 PoolKey。包装边界与主入口公共接口一起固定。
- 完整段需跟踪全部路径资产的债务/信用及余款，不仅首尾币；未声明 Hook 额外资产行为不算已支持。债务清零、本次信用/未用输入回主入口，禁止 sweep 旧余额。
- 可写授权按本段限额设置并清理；固化无限 ERC20→Permit2 授权的资产（已测 AI）不调用其拒绝的有限值/清零 approve，Permit2→Router 二级授权仍限额清零。
- 旧 `RobinhoodV26V4Adapter._quoteRouter` 通过结算哨兵触发受限读取并回滚，仅提供单池首尾 delta 参考；扩展多跳必须读取所需中间资产状态，严格识别报价回退来源/封装，不把 Hook 伪造错误当报价。

依据：[Hook 身份](https://github.com/Uniswap/docs/blob/main/content/protocols/v4/guides/hooks/accessing-msg.sender.mdx)、[DeltaResolver](https://github.com/Uniswap/v4-periphery/blob/main/src/base/DeltaResolver.sol)。

## 税币支付与能力边界

测税归 [交易模拟辅助合约](README.md#辅助合约)，适配器只消费有效参数并核对实际支付：

1. 逐协议明确资金发送方、接收方及金额边界。仅计真实发生的取款、协议内部转移、段末交付和退款；不重复计入池/Hook 费，不给净结算虚构转账。
2. EI 向前计算；EO 从净目标反求必要毛额和输入，按最小足额整数处理。缺少有效扣减参数或无法反求时明确失败，不重新测税或自动扩大输入上限。
3. V2 每跳以转账结束后的 `balance - reserve` 核算有效输入，上限为本次实际付款或上一跳输出；内部换币更新储备造成的余额增量不计入用户输入，既有池余款不归本次交易。EO 在该有效输入边界报告转移损耗，保留净目标、实际输入限制及退款。
4. V3 税币回调支付和 V4 同 Router 毛额 settle 已实现并抽样验证。仅提高报价上限不等于支付足额；需验证税后入金、债务清零、余款回收及身份一致。目标部署无法表达所需支付时记录该组合限制，不能标记兼容。

标准 V3 路由不直接支持转账税币，因此普通币 Quoter/Router 验证不能代替自定义支付分支验证。[官方资产限制](https://developers.uniswap.org/docs/protocols/v3/concepts/unsupported-tokens)

旧源码参考 `D:\items\UniversalTradingAdapter\packages\contracts\src\robinhood\adapters\RobinhoodV26V2Adapter.sol`、`RobinhoodV26V3Adapter.sol`、`RobinhoodV26V4Adapter.sol`。新调用链按 [验证约定](validation.md) 验收；旧接口、旧报价成功和官方 Router 估算均不作为新适配器部署通过证据。
