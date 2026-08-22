# BSC Frontend-Controlled Limits V6 前端与辅助合约全量升级计划

更新时间：2026-08-23

状态：V6 部署、核心执行协议和四内盘 explicit route 已完成本地审查；总体范围和已确认产品规则已经冻结，
剩余辅助合约、税务残差、毕业状态和产品展示问题仍需按第 10 节逐项确认，确认完成前不进入生产实现。

本文以用户当前确认需求和现有项目实现为唯一开发基线。`docs/tmp/` 是合约方提供的非规范性参考资料，只用于
帮助理解 ABI、部署事实、selector、错误和能力；其目录结构、manifest、示例、测试、说明文字和完整性均不是
开发或发布门禁。只有经过当前项目独立验证并由用户审核确认的结论，才能进入本文成为开发要求；参考资料与
用户确认、项目安全规则或现有业务冲突时，以用户当前确认和影响最小的项目方案为准。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../backend/token-list-v2-routing.md`](../backend/token-list-v2-routing.md)
- [`../tmp/START_HERE.md`](../tmp/START_HERE.md)
- [`../tmp/bsc-frontend-limits-v6-handoff-zh-CN.md`](../tmp/bsc-frontend-limits-v6-handoff-zh-CN.md)
- [`../tmp/bsc-frontend-limits-v6-contract-spec-zh-CN.md`](../tmp/bsc-frontend-limits-v6-contract-spec-zh-CN.md)
- [`../tmp/bsc-frontend-limits-v6-frontend-config.json`](../tmp/bsc-frontend-limits-v6-frontend-config.json)
- [`../tmp/bsc-frontend-limits-v6-runtime-profile.json`](../tmp/bsc-frontend-limits-v6-runtime-profile.json)
- [`../tmp/bsc-frontend-limits-v6-internal-explicit-route-zh-CN.md`](../tmp/bsc-frontend-limits-v6-internal-explicit-route-zh-CN.md)
- [`../tmp/bsc-frontend-limits-v6-internal-explicit-route-profile.json`](../tmp/bsc-frontend-limits-v6-internal-explicit-route-profile.json)
- [`../tmp/internalMarketRoute.ts`](../tmp/internalMarketRoute.ts)
- [`../tmp/abis/RouteFiBscUnifiedQuoteFacadeV3.json`](../tmp/abis/RouteFiBscUnifiedQuoteFacadeV3.json)
- [`../tmp/abis/RouteFiBscUnifiedBundleExecutorV3.json`](../tmp/abis/RouteFiBscUnifiedBundleExecutorV3.json)
- [`../tmp/abis/RouteFiBscV6MachineErrorMap.zh-CN.json`](../tmp/abis/RouteFiBscV6MachineErrorMap.zh-CN.json)

## 1. 方案结论

### 1.1 本轮范围

首轮只升级 BSC Mainnet（Chain ID `56`），由 Unified V3 完整接管：

1. 普通 RouteFi；
2. FourMeme、OpenFour、Flap、Cheese 内盘聚合；
3. 当前 `evm-v2-child` 子母币路由。

BSC 验证和稳定运行后，其他 EVM 链分别建立独立升级计划。本轮不修改其他链的 RouteFi ABI、Profile、
缓存、Handler 或交易行为。

BSC 当前单体 Handler 不再原样升级，改为 `PoolClassifier`、价格 Lens 和 `UnifiedV3TaxSimulator` 等职责单一
的辅助合约。辅助合约与前端 V3 作为同一个迁移版本设计和验收，但保持独立地址、独立 ABI 和独立部署门禁。

### 1.2 已冻结的产品与执行规则

| 主题 | 最终规则 |
| --- | --- |
| 未连接钱包 | 不进行 BSC V3 询价，不使用零地址或占位地址，不展示缓存报价；到账区域提示连接钱包 |
| 普通 RouteFi | Exact Input 使用 V2 request/bundle；Exact Output 直接使用 V3 Exact Output |
| `evm-v2-child` | 由 V3 WithChildHints 接管；不再调用旧 V2 Routing Handler 或直接提交 Router calldata |
| 四内盘 | 全部只走 Unified V3 内盘聚合，只允许 Exact Input |
| 内盘到账输入框 | 下方到账数量输入框禁止输入，只展示报价；切入内盘后强制保持 Exact Input |
| Pool 分类降级 | 任一关键检测调用异常或结果冲突时，业务分类直接按 `ROUTEFI`；诊断信息可保留但不得阻断普通 V3 询价 |
| 失败回退 | 普通、child、内盘均不回退旧 V1、旧 Router 或平台官方直连，直接展示解码后的错误 |
| V3 多 plan | Executor 在同一笔 bundle 交易内依次尝试多个 plan 属合约内部执行，不是前端跨系统回退 |
| `expectedUserAmountOut` | 已含 RouteFi 0.8% fee 和配置中的方向性 expected transfer tax，不含用户 slippage；仍不等于账户动态税后的保证到账 |
| Exact Input 最少到账 | 每 plan 为 `floor(expected × (10000-slippageBps)/10000)`；bundle 取所有 plan 的最小值并作为 `userMinOut` |
| 30% 容差 | 合约没有隐藏的固定 30% 容差；只有调用方传入 `slippageBps=3000` 才产生 70% 的 plan 下限，正常 `100` 只扣 1% |
| Exact Output | 直接调用 `quoteBestExactOutputV3` / `swapExactOutputWithBundle`，不转为 Exact Input |
| Exact Output 最多支付 | 使用 `bundle.maximumAmountIn`，同时作为 `userMaxAmountIn`、BNB value 和 ERC-20 allowance 上限 |
| 默认新 spender | 普通、child、OpenFour/Flap/Cheese 内盘及普通买入使用 `0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4`；旧 allowance 不继承 |
| FourMeme 卖出特例 | 受限曲线币卖出由 Helper 解析实际 Manager，仅对该 Manager 精确授权本次数量；交易 target 仍为 V6 Executor，不能无限授权，且该路径要求 EOA |
| 历史 spender | 继续在授权管理中显示，但只用于用户主动撤销，不得用于新授权或新交易 |
| 自动撤销 | 升级不自动迁移或撤销任何 allowance |
| 普通/child 币对测税 | `UnifiedV3TaxSimulator` 只覆盖普通 RouteFi 和 `evm-v2-child` Exact Input，测量其独立最优 bundle 中 V6 expected 未覆盖的 A→B 方向残差，作为币对/方向级自动滑点候选；不绑定用户 route，不重复叠加已配置税，也不宣称是 B 的纯买入税 |
| 内盘税率 | FourMeme/OpenFour/Flap/Cheese 不进入 Simulator；继续沿用项目现有的平台官方税率来源。这里复用的是税率数据，不是平台官方交易执行或失败 fallback |
| 测税路由 | Simulator 不写死路由、QuoteFacade、Executor、venue 或 adapter，也不复用用户 bundle；前端只为 Simulator 身份独立取得普通 best 或 child WithChildHints bundle。route/plan 身份只用于诊断和本次 bundle 安全校验，不参与用户 bundle 匹配、可复用 cache key 或 route 变化失效 |
| payer / recipient | 执行时强制 `request.payer == msg.sender == 当前钱包`；recipient 可不同，Native recipient 必须可接收 BNB |
| Native Exact Output 退款 | 多余 BNB 退回 `msg.sender`/payer；拒收时以 `NativeRefundFailed` 失败 |
| 最终预执行 | 最新钱包身份重报后，对最终完全相同的 `from/to/data/value` 先 `eth_call`，成功后才能 `estimateGas` |
| 回滚 | 只允许完整 BSC Profile 的人工版本级回滚，不允许运行时逐笔回退 |

### 1.3 目标执行流

以下流程是前端实现、联调和验收的唯一主链路；V6 资料已经解决的协议规则直接固化在对应步骤中，不再单列
“已解决问题”。

1. **加载并校验 BSC V6 Profile。** 原子加载 QuoteFacade
   `0x2165A297b7b9b3Be8ACC003A2117FdB3a3D670D1`、Executor/approval spender
   `0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4`、ABI、错误表、runtime codehash、Registry authorization、
   routing version 和 Exact Input/Output config hash。任一身份或运行时门禁不匹配时禁用 BSC V6，不允许
   局部使用新旧配置。开发使用的地址、ABI 和运行时约束必须进入项目自身的版本化 Profile、测试和发布门禁；
   不依赖 `docs/tmp` 的 manifest、示例路径或资料包完整性。
2. **钱包门禁。** 未连接钱包时不询价、不使用零地址或缓存 bundle，到账区域提示连接钱包。连接后使用当前
   钱包作为 `payer`，默认 `recipient=payer`；切账户、网络或 recipient 后立即清空 request、bundle 和
   FinalQuote。执行时必须满足 `request.payer == msg.sender == 当前钱包`。
3. **分类交易模式。** 先读取 Token List 的 child 元数据；否则调用 PoolClassifier 识别已知内盘。检测异常、
   结果冲突或未知类型统一归类 `ROUTEFI`，继续普通 V6 询价；这是分类默认值，不是失败 fallback。
4. **构造请求并选择报价入口。** `slippageBps` 只允许 `0..9999`。普通使用 best quote，child 使用
   WithChildHints。四内盘先从平台 runtime 读取实际募集边界，再用普通 V6 best quote 发现所需普通段，买入
   把唯一 `INTERNAL_MARKET` leg 放在末尾、卖出放在首位，计算规范 `routeHash` 后调用 explicit Exact Input；
   内盘禁止 Exact Output 和下方输入框编辑。child 只传 1～2 个有效 hints，每个 1～8 个 baseTokens，双侧
   笛卡尔积不超过 8；空 hints 改走普通入口。
5. **取得并校验完整 bundle。** `ok=true` 后仍校验 request 身份、bundle/plan/route hash、路由连续性、最多
   3 plans、配置身份、routing version、区块窗、deadline 和保护值。Exact Input 的 `venueConfigHash` 必须
   匹配 `currentExecutionConfigHash()`，Exact Output 必须匹配 `currentExactOutputExecutionConfigHash()`，
   routing version 必须匹配 RoutingGraphRegistry。`behaviorFlags` bit 0/1/2/4 分别表示
   `V2_DIRECT_INPUT`、`V2_REFRESH_RESERVES`、`EMPTY_CODE_OUTPUT_FALLBACK`、`INTERNAL_DIRECT_INPUT`，bit 3
   保留且不得设置；这些位不参与税率、风险或报价计算。Exact Input 保持 expected 降序，Exact Output 保持
   required input 升序，两者需要时都保留 child 最后 fallback；不得重排 plans。explicit route 只是报价输入，
   最终执行必须原样使用 QuoteFacade 返回的 bundle，不能把输入 route 自行拼进交易。
6. **应用时间窗与配置刷新。** block/deadline 都按闭区间处理；标准报价窗为 120 blocks、deadline 为报价
   时间加 180 秒、最大 block span 为 160。剩余不足 3 blocks 或 15 秒立即重报。config hash 不覆盖全部
   TokenSafety、Behavior 和 ExpectedTax 变化，因此即使 hash 未变，提交前也必须重新取得最新报价。
7. **映射展示和保护值。** Exact Input 下方输入框显示首选 plan 的 `expectedUserAmountOut`；该值已包含
   RouteFi 0.8% fee 和配置方向税，不包含用户滑点。最少到账使用 `bundle.minimumUserAmountOut`。Exact Output
   显示 `request.amountOut` 和首选 plan 的 `requiredAmountIn`，最多支付使用 `bundle.maximumAmountIn`。
   前端不得再次扣税、fee、slippage、旧 FST 10% 或 child 100 BPS，也不得手工 tax gross-up。
8. **执行可选税务诊断。** 四内盘不调用 TaxSimulator，直接消费项目现有的平台官方税率数据；这不改变内盘
   只能走 Unified V3、失败不回退官方执行的规则。普通 RouteFi 和 child 仅在 Exact Input 下使用 Simulator：
   前端按相同 token、方向、金额档位和 child hints，为 Simulator payer/recipient 独立取得普通 best 或
   WithChildHints live bundle，再执行整份 bundle 一次，按实际成功 plan 的 expected 与余额增量形成币对/方向级
   通用残差。用户与 Simulator 的 route、plan 或 bundle 不要求相同，热门币最优路径变化不会令已有证据仅因此
   unavailable，也不会触发逐路径重测；`usedPlanIndex` 和 route/bundle hash 只保留为本次诊断信息。形成最终
   有效滑点后重新获取用户 bundle，不能把配置税重复加入滑点。真实账户动态税仍按第 10 节待确认策略执行，
   成功取得真实账户证据时应替代而非叠加 Simulator 结果。
9. **授权门禁。** ERC-20 Exact Input 按 `request.amountIn`、Exact Output 按
   `bundle.maximumAmountIn` 检查 allowance；默认 spender 是 V6 Executor，BNB 不授权。FourMeme 受限曲线币
   卖出例外：通过 Helper 获取实际版本/Manager，只向该 Manager 精确授权本次数量，交易 target 仍是 V6
   Executor。授权 receipt 后旧 bundle 必须废弃并从第 4 步重报。其余历史 spender 只展示和撤销。
10. **构造唯一 FinalQuote。** Exact Input BNB value 为 `request.amountIn`；Exact Output BNB value 必须等于
    `bundle.maximumAmountIn`；ERC-20 输入 value 为 0。Native 输出 recipient 必须可接收 BNB；Exact Output
    多余 BNB 退给 `msg.sender`/payer，拒收以 `NativeRefundFailed` 原子回滚。
11. **最终预执行与 Gas。** 使用最新钱包身份，对最终完全相同的 `from/to/data/value` 先执行 `eth_call`；
    成功后才能 `eth_estimateGas` 并按项目策略上浮 20%。不能仅因 EIP-7702 或智能合约钱包地址有 code 而拒绝。
12. **签名、执行与收尾。** 用户只签名第 11 步通过的交易。Executor 在同一 bundle 内依次尝试 plans 属于合约
    内部执行，不是前端 fallback。receipt 后复查状态、allowance，并按第 10 节最终事件规则回填历史。

任一步失败都停止当前流程。Quote reason、Executor custom error、字符串 revert、RPC、钱包和网络错误分别
解码展示；RPC transport failure 不得映射成“无路由”，普通、child 和内盘均不得切换旧 V1、旧 Router 或
平台官方执行。

## 2. 当前项目与目标架构的差异

| 能力 | 当前 BSC 实现 | Unified V3 目标 |
| --- | --- | --- |
| 普通 RouteFi | V1 best route + 固定 route 高频刷新；旧 Executor | V3 best bundle 生命周期；统一 Executor |
| 普通 Exact Output 税币 | 正税率时转换为税补偿 Exact Input | 直接 V3 Exact Output；配置税、fee、取整和保护由 V6 报价处理，前端不手工 gross-up |
| 账户实际到账 | 旧 route 使用 `userMinOut=1` 做账户只读模拟 | V6 拒绝该做法；TaxSimulator 只保护通用残差，真实账户需宽诊断 bundle 的浏览器模拟或阻断 |
| child 路由 | 独立 V2 Routing Handler 选 path，向 Router 授权和提交 | Token List 投影 child hints，统一 QuoteFacade/Executor |
| 内盘 | 独立聚合器，并保留部分平台官方执行能力 | explicit route + Unified V3；禁止官方 fallback |
| 手续费 | request/cache/details 携带 `feeMode` | V6 expected 已计 RouteFi 0.8% fee；详情字段的 token/decimals 映射仍需确认 |
| Handler | BSC Handler v5 + 独立 V2 Routing Handler | 拆分 PoolClassifier、价格 Lens、UnifiedV3TaxSimulator；前端 Profile 组合能力 |
| executable cache | V1 route、child path、内盘 route 有各自缓存 | 完整 V3 request/bundle 仅保存在页面内存 |
| 授权 | 多个 Executor、Router、平台 spender | 默认授权 V3 Executor；FourMeme 受限卖出精确授权实际 Manager；其余历史 spender 只撤销 |

本轮不合并现有三个 UI SwapMode，不重写 Swap 页面、通知、历史或钱包状态机。模式识别、选币约束、
平台详情和税率来源可复用，但底层报价、bundle、FinalQuote、spender 和提交协议统一到 V3。

## 3. 已核验的 V6 合约与 ABI 基线

### 3.1 地址与运行时

下列地址由合约资料提供，并已于 2026-08-22 使用两个公开 BSC RPC 只读核验：

| 角色 | 地址 | 核验结论 |
| --- | --- | --- |
| V6 QuoteFacade | `0x2165A297b7b9b3Be8ACC003A2117FdB3a3D670D1` | EIP-55 正确；runtime 非空；标准 EIP-1967 implementation/admin/beacon 槽为空 |
| V6 Executor / approval spender | `0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4` | EIP-55 正确；runtime 非空；标准 EIP-1967 槽为空；`paused=false`；Authorization Registry 已允许 |

核验快照：

- QuoteFacade runtime 5,078 bytes，codehash
  `0xb87751b55921a9b3ca6a476bba790ac2835232bf9b722cc7225bad3c23cc3680`；
- Executor runtime 9,327 bytes，codehash
  `0xefe2a04d0edbdcd1b4fcf317139147fcf9ca206e1ca21f3617ba8b026959e9fd`；
- `MIN_ATTEMPT_GAS=350000`、`MAX_ATTEMPT_GAS=8000000`、`RESERVED_FALLBACK_GAS=250000`；
- `routingConfigVersion=1`；Exact Input config hash 为
  `0x96b6ef58de1a464453a122d691080a73685e3d4f0b2c4b13f5acd3beeafd96f5`，Exact Output config hash 为
  `0xec7408a038e5803d69820469ef47ffeddeda1acfd9d519c197894b4da16faa5c`；
- 两个部署 receipt 与资料包 evidence 一致且成功；抽查四笔非 approval canary receipt 均一致且成功。

地址、runtime、codehash 或配置 hash 变化后必须重新完成同等级核验，不得继续沿用本节快照。

### 3.2 ABI 对照结论

已确认 QuoteFacade 五个报价 selector、Executor 两个交易 selector 与 ABI 计算结果一致，Quote 与 Executor
使用的 Exact Input/Exact Output request、bundle tuple 完全一致：

| 模式 | 报价方法 | 交易方法 |
| --- | --- | --- |
| 普通 Exact Input | `quoteBestExactInputV2` | `swapExactInputWithBundle` |
| 普通 Exact Output | `quoteBestExactOutputV3` | `swapExactOutputWithBundle` |
| child Exact Input | `quoteBestExactInputV2WithChildHints` | `swapExactInputWithBundle` |
| child Exact Output | `quoteBestExactOutputV3WithChildHints` | `swapExactOutputWithBundle` |
| 内盘 Exact Input | `quoteExplicitExactInputV2` | `swapExactInputWithBundle` |
| 内盘 Exact Output | 禁止 | 禁止 |

Quote 方法虽为 `nonpayable`，前端必须通过 `eth_call`/viem 只读调用，不能发送报价交易。

`attemptGasLimit=8000000` 是 Executor 内部单 plan 尝试上限，不是钱包交易 `gasLimit`。钱包 gasLimit 仍需
来自最终相同 `from/to/data/value` 的估算和项目统一 20% 上浮策略。

## 4. 前端架构方案

### 4.1 BSC 链级协议隔离

现有其他链继续使用 `routefi-v1`，BSC 新增独立协议版本 `bsc-frontend-limits-v6`。不能全局替换当前七链共用的
V1 类型和 ABI。

BSC V3 Profile 至少包含：

- QuoteFacade、Executor、approval spender；
- quote/executor/error ABI version；
- config/cache schema version；
- `attemptGasLimit`；
- 普通、child hints、explicit internal、Exact Output 能力开关；
- PoolClassifier、价格 Lens、TaxSimulator 地址及各自 ABI/schema version；
- 最终确认的 execution config/routing/venue identity。

V3 模块只进入 BSC 动态业务闭包，不能进入 App、其他链 Profile 或首屏静态依赖。

### 4.2 统一执行提供方

新增稳定执行标识：

```text
routefi-bsc-frontend-limits-v6
```

业务 `sourceId` 仍可保留 `routefi`、`evm-v2-child`、FourMeme/OpenFour/Flap/Cheese，用于模式、详情与统计；
但 raw quote 必须统一保存 V3 request、bundle、quote method、配置身份和 execution provider。所有来源进入
同一个 V3 FinalQuote builder，不再分别生成旧 RouteFi、Router 或内盘 Executor calldata。

### 4.3 建议模块边界

```text
src/ecosystems/evm/domains/routefi/unified-v3/
  abi.ts
  types.ts
  config.ts
  request.ts
  quote-client.ts
  quote-validation.ts
  quote-mapping.ts
  bundle-identity.ts
  final-quote.ts
  contract-error.ts
```

页面和 hooks 只负责选择报价方法、提供 child hints/explicit route 和消费统一状态；不得复制 ABI 编码、
bundle 校验、value、allowance 或错误解码规则。ABI 使用静态 TypeScript 常量或验证过的 JSON 导入，浏览器
运行时禁止 `parseAbi`；完整错误字典继续延迟加载。

## 5. Request、bundle 与缓存生命周期

### 5.1 钱包与 request

Exact Input request：

```text
tokenIn + tokenOut + amountIn + payer + recipient + slippageBps
```

Exact Output request：

```text
tokenIn + tokenOut + amountOut + payer + recipient + slippageBps
```

`slippageBps` 的 V6 合约范围为 `0..9999`；`10000` 等于零保护，会被拒绝。

`payer` 使用当前连接钱包，默认 `recipient=payer`；自定义 recipient 进入报价身份。以下变化全部废弃旧
request + bundle 并重新报价：

- chain、QuoteFacade、Executor、ABI 或 config version；
- token、quote side、用户主动金额、slippage；
- payer/account、recipient；
- token-list revision、child hints、内盘 capability；
- bundle block window、deadline 或配置 identity 失效。

未连接钱包时不调用 V3。双 RPC 验证表明零 payer/recipient 会返回 `ok=false`、`reason=BAD_REQUEST`、
空 plans 和零 bundleHash，因此禁止零地址、固定占位身份或历史 bundle 报价。断开或切账户时立即清空
内存 request、bundle、FinalQuote 和 executable preview。

### 5.2 bundle 本地校验

`ok=true` 不能单独代表可执行。进入 Preview/FinalQuote 前至少校验：

- plans 非空且不超过协议上限；
- request 与当前 UI、payer、recipient、slippage 完全一致；
- bundleHash、planHash、routeHash 为非零 bytes32；
- `validAfterBlock <= validUntilBlock`，跨度不超过协议上限；
- deadline 未过期；
- Exact Input 的 `minimumUserAmountOut > 0`；
- Exact Output 的 `requestedAmountOut` 与 request 一致，`maximumAmountIn > 0`；
- route 连续、端点正确、每个 plan 输入/输出保护合法；
- child/internal 响应与本次 hints/capability identity 一致。

V6 已冻结以下机器不变量：最多 3 个 plans；`plans[0]` 是首选；Exact Input 按 expected 降序，child fallback
需要时保留在最后；Exact Output 按 required input 升序；必须原样保持数组顺序。Exact Input 的 bundle minimum
是所有 plan `userAmountOutMin` 的最小值，Exact Output 的 bundle maximum 是所有 plan `maxAmountIn` 的最大值。

block window 和 deadline 均为闭区间：`validAfterBlock` 为报价块，`validUntilBlock=validAfterBlock+120`，
deadline 通常为报价块时间戳加 180 秒，最大 span 为 160。若当前可靠区块小于 `validAfterBlock`，FinalQuote
保持等待；剩余不足 3 blocks 或 15 秒时提前重报，任一闭区间越界后清除并重报。

### 5.3 executable identity

至少包含：

```text
chainId / executionProvider / quoteFacade / executor
abiVersion / configVersion / quoteMethod
tokenIn / tokenOut / quoteSide / amount
payer / recipient / slippageBps
tokenListVersion / childHintsHash / internalCapabilityRevision
approvalSpender / fourMemeManagerVersion
bundleHash / validAfterBlock / validUntilBlock / deadline
```

晚到结果必须经过 current quote key、请求 revision、executable identity 三重校验，防止 A→B→A、切账户、
切 recipient 或切配置后的旧 bundle 写回。

### 5.4 缓存与刷新

完整 request + bundle 只存当前页面内存。禁止写入 IndexedDB/localStorage：

- plans、planHash、bundleHash；
- minimum/maximum、deadline、block window；
- calldata、Gas、approval decision；
- payer/recipient 相关可执行快照。

现有 `w.swapCache.v2` 的 BSC RouteFi route、child path、内盘 route 不能生成 V3 executable。切换时提升
BSC 缓存 identity；其他链 V1 cache 不变。首版允许不保留 BSC display-only 报价缓存，且未连接钱包时
一律不显示缓存报价。

刷新原则：首次有效输入和身份变化立即请求；上下文不变时按 bundle 生命周期刷新；页面隐藏时停止高频
best quote；transport failure 可保留仍 live 的 last-known-good 展示；确定性 stale/config/bundle 错误立即
清除；同一身份 single-flight，旧请求 latest-wins 丢弃；剩余不足 3 blocks 或 15 秒时强制提前刷新。

## 6. 三类交易接管

### 6.1 普通 RouteFi

V3 没有当前前端使用的 `quoteRouteExactInput/quoteRouteExactOutput`。BSC 普通报价改为完整 best bundle
生命周期，不再使用“低频发现 Route + 1.5 秒固定 Route 刷新”。

Exact Input/Output 均保留现有模式、详情、recipient 和 QuoteRate 投影，但可执行数据只来自 V3 bundle。
新旧报价可在开发期只读对比，生产运行时不得竞价或混用。

### 6.2 `evm-v2-child`

Token List 的 `v2Routing.routerAddress`、`additionalBaseAddresses` 仍是前端配置事实源，并投影为：

```text
childToken / router / baseTokens
```

前端继续执行 checksum、非零、同链、去重、端点/Native sentinel 排除和 token-list revision 绑定；
Router/Factory/WBNB 最终由 V3 白名单复核。旧 V2 Routing Handler、Router spender、path cache 和 Router
calldata 不进入新执行链。

child 保留 Exact Input 与 Exact Output。V6 约束为 1～2 个 hints、每个 `baseTokens` 1～8 个、双侧笛卡尔积
不超过 8、最多 4 个 pool hops、最多 3 个 plans；WBNB 可以保留，仍需去重并排除端点。空 hints 必须改走
非 hints 报价入口。旧额外 100 BPS 已确定删除，前端不得再加；当前项目 child fixture 已在 V6 允许 Router 下
成功返回一个由两段 V2 leg 组成的 plan，证明 RouteFi 接管和 route spot 数据路径可用。

### 6.3 FourMeme/OpenFour/Flap/Cheese 内盘

复用当前平台识别、实际募集币、方向、税率来源、详情和 pair selector。识别成功后构造 V3 explicit route，
调用 `quoteExplicitExactInputV2`。

已冻结：

- 内盘只允许 Exact Input；
- 下方到账输入框只读/禁用；
- 从其他模式切入内盘时清除 Exact Output 状态，由上方支付金额驱动；
- 兑换方向翻转后仍保持 Exact Input；
- 报价、bundle、预执行或交易失败后都不走平台官方直连；
- V3 bundle 内部多 plan 尝试不视为平台 fallback。

explicit route 已冻结为以下结构：

- 四平台 `protocolType=7`、`fee=0`、内盘 leg `poolHops=1`，共同 Adapter 为
  `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323`；`pool` 必须是当前内盘发行币合约，不能填 Pair、Manager、
  Portal、Core、Router 或 fundManager；
- FourMeme、OpenFour、Flap、Cheese 分别使用固定 venueKey
  `0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8`、
  `0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b`、
  `0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a`、
  `0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77`；
- FourMeme、Flap、Cheese 的 `adapterData=0x`；OpenFour 固定用
  `abi.encode(uint256 options, bytes proof)`，无 proof 时规范值为 `abi.encode(0, bytes(""))`，不能与 `0x`
  混用。proof 必须绑定本次 token、trader/Adapter 和 options；
- route 必须有且只有一个内盘 leg、总 pool hops 不超过 4、逐腿连续；买入为“普通段 + 内盘 leg”，卖出为
  “内盘 leg + 普通段”。普通段从当前 V6 best quote 的首选可执行 route 取得，再与内盘 leg 合成并重新计算
  `routeHash`；不得把旧聚合器缓存 route 当成当前强制赢家；
- `routeHash` 使用文档规定的逐腿 `abi.encode` fold，包含 adapterData hash 和所有零字段，禁止 packed encoding、
  JSON hash 或把 venueKey 当 routeHash；
- 外部 request 用零地址表示 BNB，route 内部边界使用 WBNB
  `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`。不增加 `NATIVE_BRIDGE` leg 或 pool hop，wrap/unwrap 由
  Executor 处理；
- QuoteFacade 返回的 bundle 是唯一执行事实，输入 `explicitRoute` 不能直接提交或自行替换 bundle 内 route。

实际募集币及活动状态继续从平台合约动态读取。2026-08-23 在固定区块、两个 BSC RPC 对四个平台各完成
单内盘直达、普通段混合买入、直达卖出和混合卖出四类报价，共 16 个 case/节点；全部 `ok=true`、返回一个
plan，且返回 `mainRoute.routeHash` 与本地规范算法逐值一致。毕业状态切换规则仍见第 10 节。

### 6.4 PoolClassifier 的业务判定

`PoolClassifier` 只负责识别当前已知内盘类型，不负责证明普通 RouteFi 一定存在可执行流动性，也不负责识别
`evm-v2-child`。child 仍由 Token List 的 `v2Routing` 元数据优先判定。单个交易对按以下顺序决策：

1. 任一端具有有效 child 元数据时，进入 child；
2. 否则，交易对恰好满足一个已知内盘的完整币对规则且检测结果一致时，进入该内盘模式；
3. 其余情况全部按 `ROUTEFI`，包括未知类型、关键检测调用异常以及多个检测结果冲突。

Classifier 可以附带 `CALL_FAILED`、`CONFLICT`、命中来源等诊断位供日志和可观测性使用，但业务结果不得返回
会阻断询价的 `UNAVAILABLE/AMBIGUOUS`。这里的“回落到 ROUTEFI”只是分类默认值，不是执行 fallback：后续只
调用普通 Unified V3 报价；若报价失败，直接展示其错误，不再切换旧 V1、平台官方或其他交易系统。

## 7. 展示、保护值与税币

### 7.1 Exact Input

| 用途 | 字段 |
| --- | --- |
| 下方输入框预估到账 | `plans[0].expectedUserAmountOut` |
| 最少到账 | `bundle.minimumUserAmountOut` |
| required input / allowance | `request.amountIn` |
| Executor `userMinOut` | `bundle.minimumUserAmountOut` |

`expectedUserAmountOut` 在 V6 中已包含 RouteFi 0.8% fee 和配置中的方向性 expected transfer tax，但不包含
用户 `slippageBps`。它应作为下方输入框的正常“预估到账”展示值；仍不能宣称覆盖 payer/recipient 相关的
盈利动态税、黑白名单或账户额度，也不是保证到账。

前端不得在最终 bundle 上再叠加旧 FST 1000 BPS、child 100 BPS 或旧内盘公式。需要变化时，必须改变
最终有效 `slippageBps` 并重新取得整份 bundle。

### 7.2 Exact Output

| 用途 | 字段 |
| --- | --- |
| 预计/最少到账 | `request.amountOut` |
| 预估支付 | `plans[0].requiredAmountIn` |
| 最多支付 | `bundle.maximumAmountIn` |
| Executor `userMaxAmountIn` | `bundle.maximumAmountIn` |
| BNB input value | `bundle.maximumAmountIn` |
| ERC-20 required allowance | `bundle.maximumAmountIn` |

正税率场景直接采用 V3 Exact Output，不转换为 Exact Input。V6 QuoteFacade 已负责配置税、RouteFi fee、
取整和 `maximumAmountIn`；前端不得根据税率手工 gross-up，也不得把税率再次加进 `slippageBps`。账户动态税
未必进入配置税，是否需要浏览器真实账户模拟或阻断仍是独立产品问题。

### 7.3 币对方向残差与账户实际到账保护

币对方向残差、账户实际到账保护与最少到账不是同一概念：

- `expectedUserAmountOut`：已扣 V6 配置 fee/方向税、未扣用户 slippage 的预估；
- `minimumUserAmountOut/userAmountOutMin`：由报价和滑点形成的合约执行下限；
- A→B 币对方向残差：Simulator 对其独立最优 Exact Input bundle 中实际成功 plan 的 V6 expected 与余额增量做
  比较，用于普通 RouteFi/child 自动滑点；它不是用户当前 route 的逐路径证明；
- 账户实际到账保护：识别 payer/recipient 动态税、黑白名单和转账限制，再决定有效滑点、重报或阻断。

普通 RouteFi/child 的币对方向测税结果定义为：

```text
residualExecutionShortfallBps =
  ceil(max(0, expectedAmountOutOfUsedPlan - actualRecipientBalanceDelta)
       * 10000 / expectedAmountOutOfUsedPlan)
```

`expectedAmountOutOfUsedPlan` 必须取 Simulator 实际成功 plan 的 `expectedUserAmountOut`，不能固定取
`plans[0]`。该值只反映 V6 expected 未覆盖的残余短缺；不能把 V6 已配置税再次加入滑点，也不得在 UI、
缓存或埋点中命名为“B 买入税”。实际增量不低于 expected 时按 0 处理；取整方向向上，避免低估保护值。

该证据按 `chainId + Simulator schema/address + Executor/config version + tokenIn + tokenOut + direction +
amountBucket/probeAmount + child hints/tokenList revision + 可取得的税务行为配置 revision + freshness` 建立稳定
身份；若链上没有能覆盖税务行为变化的 revision，就不能假设 config hash 可代替，只能使用更短 freshness。
`routeHash`、`bundleHash`、`planHash` 和 `usedPlanIndex` 可用于审计单次探针，但不得进入可复用 cache key，
也不得拿来与用户 bundle 做采用门禁。相同币对/方向/金额档位在新鲜窗口内只需一次独立报价和一次模拟，
并合并并发请求；最优路径或 plan 顺序变化本身既不使证据失效，也不产生 `unavailable`。配置、child 元数据、
金额档位或 schema 变化才强制刷新；刷新暂时失败时，可在冻结的短有效期内继续使用 last-known-good，超过
有效期后才降级为无自动测税证据。

四内盘不使用上述证据，也不建立 Simulator cache；税率直接沿用项目现有的平台官方税率来源。普通/child
单币转账税与 A→B 币对方向残差保持独立 schema，最终自动保护值如何合并、封顶仍按第 10 节冻结，不能直接
相加造成重复保护。

当前 V1 会用固定 route、`userMinOut=1` 对真实账户做只读模拟，但 V6 本地实测把同一 bundle 的外层
`userMinOut` 改成 `1` 会以 `InvalidBundle` 拒绝；只有传入 `bundle.minimumUserAmountOut` 才能执行。因此旧方式
不能直接迁移。浏览器若继续做真实账户动态税诊断，需要先以明确的诊断滑点取得独立 bundle、使用该 bundle
绑定的 minimum 做真实 `from` 的 `eth_call`，再按实际余额增量计算有效滑点并取得最终用户 bundle；诊断滑点
上限、超过上限时阻断和账户证据缓存策略仍需在第 10 节冻结。Simulator 使用自身作为 payer/recipient，
无法覆盖真实钱包相关的盈利动态税、白名单、黑名单或账户额度，只能提供通用币对方向残差证据。不得把 expected
或 Simulator 通用结果宣称为真实账户保证到账。

## 8. 授权、提交与错误

### 8.1 默认 spender、FourMeme 特例与历史撤销

所有 V6 Swap 的交易 target 都是 `0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4`。默认情况下它也是
approval spender：

- ERC-20 Exact Input 按 `request.amountIn` 检查 allowance；
- ERC-20 Exact Output 按 `bundle.maximumAmountIn` 检查 allowance；
- BNB 输入不授权；
- 精准/无限授权、USDT-like reset、allowance snapshot、receipt 后复查和 EIP-5792 能力继续复用；
- 新旧 spender allowance 不可互换。

FourMeme 受限曲线币卖出是唯一当前例外：先经 Helper 确定实际版本和 Manager，再只向该 Manager 精确授权
本次 `request.amountIn`，不得无限授权；交易 target 仍是 V6 Executor，并要求 `tx.origin == payer`，智能账户
不能假定兼容。Manager 地址、版本和 allowance 必须进入 executable identity；授权 receipt 后废弃旧 bundle、
重新读取 Manager 并重新报价。

除上述仍在生产路径中的 FourMeme Manager 外，旧 RouteFi Executor、旧内盘 Executor、child Router 和官方
平台 spender 继续显示在授权管理中，但角色固定为“历史授权 / 仅撤销”。它们不得用于新授权或新交易；撤销
需用户逐笔确认，升级不自动发送交易。

### 8.2 calldata、value 与 Gas

| 场景 | transaction value |
| --- | --- |
| Exact Input + BNB | `request.amountIn` |
| Exact Input + ERC-20 | `0` |
| Exact Output + BNB | `bundle.maximumAmountIn` |
| Exact Output + ERC-20 | `0` |

最终必须使用当前钱包身份的最新报价，并对完全相同的 `from/to/data/value` 先执行 `eth_call`；成功后才能
执行 `eth_estimateGas`，基础设施错误时轮换公共 RPC，并对估算值使用项目统一 20% 上浮策略。授权 receipt
后旧 bundle 一律废弃并重报；EIP-5792 原子 approve+swap 在 allowance 尚未生效时如何满足最终 call 门禁仍待确认。

### 8.3 失败处理：显示错误，不跨系统回退

错误分三层：

1. QuoteFacade `ok=false + reason`；
2. Executor/模块 custom error 或字符串 revert；
3. RPC、钱包和网络基础设施错误。

所有失败都直接展示对应错误，不启动旧 V1、旧 child Router 或平台官方直连。用户选择修复参数、授权、
更换 RPC 或重新报价时，必须使用当前 V3 Profile 构造新请求；这属于用户恢复，不是自动 fallback。

`SEARCH_BUDGET_EXHAUSTED` 不等于无流动性；`AllPlansFailed` 只表示当前签名 bundle 的固定 plans 全部失败。
日志不得包含私钥、RPC 凭据或秘密；诊断只保留必要的 chain、阶段、bundleHash、to、value、selector、
原始错误 data、RPC marker 和时间。

### 8.4 receipt 与历史

Solidity 交易返回值不能从普通 receipt 直接读取。Executor ABI 已提供 `ExecutionPlanSucceeded/Failed`；
是否必须用成功事件的 planIndex、amountIn、amountOut 回填交易历史和执行价，属于待确认项。无论最终
如何处理，receipt 失败不得触发另一条执行路径。

## 9. Handler 拆分后的辅助合约方案

当前 `ca/bsc/Handler.sol` 已自然分为 `detectTokenPoolTypes`、`getTokenPricesV2` 和
`simulateTokenTaxesWithRoutes` 三类外部能力，前端也已有独立的检测、价格和测税 ABI。新版本不再用一个
owner 合约承载全部能力，而由 BSC Profile 将下列只读/模拟能力组合起来。

### 9.1 `PoolClassifierV1`

职责仅为批量识别 FourMeme、OpenFour、Flap、Cheese 等已知内盘及活动状态。普通 RouteFi 不是需要被
合约“检测成功”的池型，而是排除 child 和有效内盘后的默认业务类型。因此输出应同时包含：

- `kind`：可靠命中内盘时返回具体类型，其他一律返回 `ROUTEFI`；
- 可选 `diagnostics`：记录调用失败、结果冲突、未知市场或命中证据，不影响 `kind`；
- `classifierRevision`：进入前端 quote identity，升级识别逻辑后使旧分类缓存失效。

新内盘上线时可以部署 `PoolClassifierV2` 并原子切换 Profile。不得因检测依赖异常返回一个阻断普通询价的
业务类型。分类完成后的普通 V3 报价仍是可执行性的唯一判定依据。

### 9.2 价格 Lens

价格能力与分类、测税分离，继续返回当前前端使用的科学计数 Token/USD 结果和逐项状态；单项失败返回
不可用价格，不阻断 Swap。考虑当前四内盘定价规则基本稳定、后续主要是新增市场，建议采用：

- `RouteFiPriceLensV1`：普通 RouteFi 价格；每次只处理一个目标 token，前端以独立 JSON-RPC Batch
  `eth_call` 并发，不在一个合约调用或 Multicall 中循环多次 Unified V3 best quote；
- `CurrentInternalPriceLensV1`：冻结现有四内盘定价实现；
- 后续每类新内盘增加实现同一结果 schema 的独立 reader；只有不触发 Unified V3 搜索的低成本 reader
  才允许小批量查询；
- 不在链上引入可变模块注册表，也不为新增市场修改已冻结的四内盘 reader。

如果最终部署成本要求合并，允许首版把前两者部署为一个版本化 `TokenPriceLensV1`，但 ABI 中仍应保持价格
请求 `kind` 和逐项 status，未来新增市场时部署 V2 并原子切换，不能使用可变 delegatecall 插件。

本地双 RPC 验证确认，Unified V3 能为普通 RouteFi 单 token 提供完整 `mainRoute`，足以继续读取 V2/V3、
Infinity、Uniswap V4 池状态并计算零冲击 Token/USD spot；但不能把 `expectedUserAmountOut` 直接当现价，
因为其包含报价金额的价格影响、费用及税币行为。Lens 对 QuoteFacade 的入口不得标记 Solidity `view`，应以
普通 `CALL` 调用 nonpayable quote，外层仍由前端使用 `eth_call`。

Unified V3 best quote 不适合作为单次链上批量价格源：同一固定区块实测单 token 内层调用约消耗
9.5M～56.6M gas，四个混合样本累计约 89.3M；不同公共 RPC 的 `eth_call` gas cap 会导致批量调用失败、
后续项返回 `NO_EXECUTABLE_ROUTE`，甚至让同区块候选 plan 集合不同。因此 ABI 应提供单 token 方法，逐项
失败隔离由前端 JSON-RPC Batch 完成，不能保留当前 Handler“合约内循环最多 20 个 RouteFi 报价”的实现。

2026-08-23 进一步用 state override 注入最小辅助合约验证：辅助合约以普通 `CALL` 嵌套调用 QuoteFacade，
在两个 RPC、同一区块均成功返回 3 plans；从返回的单腿 V3 route 读取 pool runtime、非零 liquidity 和 slot0
后可计算 spot，证明单 token `RouteFiPriceLensV1` 的调用方式可行。相反，当前已部署 Handler 仅把其旧
`RouteFiContracts` 参数替换成 V6 地址时，RouteFi USDT 价格返回 `UNAVAILABLE/NONE/0`，说明不能只换地址，
必须实现 V6 request/bundle ABI。报价返回的 `expectedUserAmountOut` 仍不得直接当作 spot。

当前活动 FourMeme/OpenFour/Flap 样本直接调用 `quoteBestExactInputV2` 均返回 `NO_EXECUTABLE_ROUTE`，证明
内盘价格仍必须读取平台状态再用 BNB/USD 或募集币 USD 换算，不能退化为普通 best quote。V6 允许 Router
下，当前项目 child fixture 的 WithChildHints 报价已成功并返回连续的两段 V2 legs，child Token/USD 可复用
普通 RouteFi 的 route spot reader；仍需在最终 PriceLens ABI 冻结后补齐正式合约 gas 门禁。

### 9.3 `UnifiedV3TaxSimulatorV1`

Simulator 是“执行并测量”合约，不是报价器或路由器。它不在内部寻找路径，也不写死 QuoteFacade、Executor、
venue、adapter、router 或 pool 地址。它只服务普通 RouteFi 和 `evm-v2-child` 的 Exact Input 自动滑点；
FourMeme/OpenFour/Flap/Cheese 明确排除，内盘税率继续沿用项目现有的平台官方数据。前端以 Simulator 为
`payer/recipient` 独立取得诊断 request/bundle，等待 bundle 进入有效区块窗后，将以下数据作为外部参数传入：

```text
executor
seedExactOutputRequest + seedExactOutputBundle   // BNB -> 固定 probeAmountA
pairExactInputRequest + pairExactInputBundle     // 固定 probeAmountA：A -> B
attemptGasLimit
```

传入已生效 bundle 可以规避“合约内部现报价、但 `validAfterBlock` 尚未到达，无法在同一调用中执行”的问题。
用户交易 bundle 绑定真实钱包身份，不能直接复用；本地把用户 bundle 经辅助合约转发给 Executor 时稳定以
`InvalidBundle` 失败，必须为 Simulator 身份单独报价。

当前 V6 不支持“指定普通/child 现有 route 并替换 payer”；本方案不再等待或要求新增该能力，也不再设计
“逐 route 强制执行”。Simulator 采用**币对/方向级证据**，不采用用户/Simulator 路径指纹匹配：

1. 普通调用 `quoteBestExactInputV2`；child 使用与当前业务相同且仍有效的 hints 调用 WithChildHints；内盘不
   调用 Simulator，也不构造 Simulator explicit bundle；
2. 前端把 Simulator 的完整 live bundle 交给 Simulator 执行一次。合约记录实际成功 `usedPlanIndex`，并使用
   该 plan 的 `expectedUserAmountOut` 与 Simulator 的实际收币余额增量计算第 7.3 节残差；
3. 证据绑定币对、方向、金额档位、模式、child 元数据和合约/配置 revision，而不绑定用户 `routeHash`、
   `planHash` 或 `bundleHash`。这些 hash 与 `usedPlanIndex` 只用于证明本次传入 bundle 合法和保留诊断轨迹；
4. 热门币的普通最优路径、plan 顺序或 fallback 组合变化，不会使新鲜的币对/方向证据失效，也不会仅因此
   返回 unavailable。相同 cache identity 的并发探针去重，每个新鲜窗口至多进行一次独立报价和一次模拟；
5. 只有独立报价无可执行结果、seed 不支持、模拟执行失败、结果身份/数量不一致、证据过期，或合约配置、
   child 元数据、税务行为 revision 改变时，才没有可采用的新证据。短期刷新失败可按第 7.3 节使用仍在有效期
   内的 last-known-good，但不得无限延长或跨 identity 复用；
6. 真实钱包的宽诊断 bundle `eth_call` 优先级高于 Simulator。真实账户模拟成功时直接使用其实际到账证据，
   不再叠加 Simulator 残差；未取得真实账户证据时，Simulator 结果只作为通用自动滑点候选；
7. 应用候选残差后重新取得用户最终 bundle。最终提交前预执行继续承担真实账户差异及当前 bundle 的最后
   保护；Simulator 不决定交易 route，也不触发旧系统或平台官方执行 fallback。

取消指纹匹配的代价是：该结果不能证明用户最终 route 的每一个 Adapter 都产生相同残差。因此它必须明确
命名为“币对/方向残差估计”，而不是“当前路径实测税率”。这项取舍避免热门币多路径频繁切换导致反复探针或
长期 unavailable；账户/路径特有风险由真实账户诊断与最终同 calldata 预执行承担。Executor 可能在 plan 0
失败后执行 plan 1/2，`usedPlanIndex` 仍必须随单次诊断结果返回，但不得作为可复用证据的身份字段。前端也
不得把一次成功模拟描述为“三条 plan 均已测税”。

对 ERC-20 A，先用 Exact Output seed bundle 获得固定 `probeAmountA`，再只批准并投入该固定数量执行 A→B，
以隔离 BNB→A 种子路径的扣减。A 为 BNB 时跳过 seed。若 A 无法 Exact Output seed，则返回
`SEED_UNSUPPORTED`，不在 Simulator 长期预存任意代币。结果按第 7.3 节定义为整条 A→B 相对 V6 expected
的未覆盖残差，服务于 Exact Input 自动滑点，不重复计算配置税，也不拆解或宣称单独的 B 买入税。

上述“Exact Output seed → 精确授权固定 A → A→B Exact Input → 余额增量测量”执行机制本身已经通过
state override 只读验证：两个 RPC 上均完成 BNB→USDT 固定种子和 USDT→动态税样本的连续 V6 执行，Executor
返回值与 Simulator 实际余额增量一致，调用结束未广播也未保留 allowance/余额。该结果只证明执行与测量
机制可行；普通/child 是否采用结果由上述币对/方向 identity、新鲜度和结果有效性决定，与用户 route 是否
相同无关。

单币转账税使用独立入口：seed 固定 token 数量后，向独立 `TaxProbeReceiver` 转账并比较余额增量。
Probe 地址可由 BSC Profile 作为参数传入，但生产前端必须校验其 runtime/codehash，不能接受页面或用户任意
输入。它衡量的是 Simulator→Probe 的通用转账扣减，不能代表真实用户账户的动态税。币对方向测税与单币转账税
的结果 schema、cache key 和有效期必须分开；内盘不调用这两个 Simulator 入口。

### 9.4 Simulator 安全与调用边界

外部传入依赖不等于允许任意执行。Simulator 至少必须：

- 禁止 `delegatecall`，设置重入/执行阶段保护；
- 校验 executor 有 runtime code，request 的 payer/recipient 为 Simulator，seed/pair 的 token 和数量连续；
- 校验 request/bundle/hash/区块窗/deadline，批准额度只覆盖本次固定 probe 数量；
- 通过自定义 revert 返回结果，使整次模拟的代币、授权和外部状态原子回滚；
- 结果附带 executor、route、bundle 和成功 plan 身份，供前端复核本次调用与保留审计信息；这些字段不得作为
  与用户 bundle 匹配或使可复用币对证据失效的条件；
- 由 Harness 验证无论成功、失败或恶意外部依赖都不会留下余额、allowance 或可重入状态。

因为地址完全由调用参数传入，合约本身无法证明某个 executor 是官方部署。可信身份必须由当前 BSC Profile
在前端校验；生产前还需确认是否额外使用只读 Registry 白名单。如果采用 Registry，它也只能做身份校验，
不得替 Simulator 内部发现路径或替换前端传入 bundle。

所有辅助合约未完成 checksum、runtime/codehash、owner/代理槽、依赖、批量边界、价格、测税、funded、
提款和恶意依赖 Harness 门禁前，不得进入生产 Profile。只读 Lens 原则上不应接收或提款用户资产；只有
必须真实执行后回滚的 Simulator 才保留 funded 样本和受控提款能力。

## 10. 开发前待确认事项

本节只保留尚未解决、会影响实现或验收的事项；已经由 V6 资料冻结的规则均已并入第 1.3 节执行流和对应
专项章节。

1. **辅助合约最终契约：** PoolClassifier、各价格 Lens、TaxSimulator 的 ABI、错误、单项 gas 上限、
   schema/cache identity 和部署地址是什么？TaxSimulator 按现有 V6 能力为普通/child 独立报价，不要求合约方
   新增“指定 route + 新 payer”的入口，也不匹配用户路径指纹；仍需冻结金额档位、freshness、last-known-good
   时长、child/config revision、证据 schema、单次探针诊断字段和多 plan 失败语义。
2. **税务残差与账户风险：** 冻结“V6 未覆盖残差 + 用户市场滑点”的合并/封顶、缓存有效期、重测阈值；
   决定真实账户动态税采用“宽诊断滑点 bundle → 真实身份 `eth_call` → 最终滑点重报”还是直接阻断，并冻结
   诊断滑点上限、失败语义与账户证据有效期。旧 `userMinOut=1` 已确认不可用；不得把已配置 expected tax 或
   0.8% fee 再叠加。
3. **收费详情映射：** `feeAnchor`、`feeSettlement`、`sourceFeeAmount`、`expectedSettledFee`、
   `feeAmountOutMin` 分别使用什么 token/decimals，以及如何映射现有详情、历史和 cache identity。
4. **内盘毕业状态：** explicit route 结构已经冻结并通过本地双 RPC 报价验证；仍需确定平台 runtime 显示
   毕业/迁移后，是立即切 `ROUTEFI` 普通 best quote、显示内盘状态错误，还是等待 Token List revision 后切换。
5. **receipt 回填：** 是否必须解码 `ExecutionPlanSucceeded/Failed`，用 planIndex、amountIn、amountOut 更新
   历史、执行价和 fallback 统计；事件缺失、重复或 planHash 不匹配时如何处理。
6. **授权与 EIP-5792：** 顺序授权 receipt 后已经确定必须废弃 bundle 重报；仍需确认原子 approve+swap 在
   allowance 尚未生效、bundle 窗口有限时如何完成相同 calldata 的最终 `eth_call` 门禁。
## 11. 实施顺序

### 阶段 0：契约冻结与基线

- 解决第 10 节阻塞问题；
- 冻结辅助合约 ABI、税务残差策略、毕业状态和详情映射；
- 将独立核验后的 V6 地址、ABI、runtime 门禁、错误机器表和 config identity 固化到项目自身 Profile 与测试；
- 保存 V1 单元/E2E、RPC 时延、首笔报价、bundle/calldata 体积和构建体积基线。

### 阶段 1：V3 基础设施

- 增加 BSC 协议版本与 V3 Profile；
- 接入静态 ABI、类型、request builder、bundle validator、identity 和错误解码；
- 建立 V3 只读 client、RPC failover 和测试 mock；
- 确认 V3 代码不进入其他链或首屏。

### 阶段 2：普通 RouteFi

- Exact Input/Output Preview 和 FinalQuote；
- payer/recipient、保护值、block window、deadline、value、allowance、Gas；
- polling、latest-wins、last-known-good 和错误展示；
- 只读对比 V1，不开放生产钱包提交。

### 阶段 3：`evm-v2-child`

- Token List 投影 child hints；
- Exact Input/Output；
- 移除新链路对 V2 Routing Handler、Router spender、path cache 和 Router calldata 的依赖；
- 保留现有 mode、pair policy、详情与必要价格语义。

### 阶段 4：四内盘

- 从平台 runtime 读取活动状态/实际募集币，复用 V6 best quote 普通段并构造唯一内盘 leg；
- 接入固定 venue/Adapter/adapterData、最多四 hops、规范 routeHash 和 Native/WBNB 边界；
- Exact Input 买卖、Native/ERC-20 与默认 V6 spender；
- FourMeme 受限卖出按实际 Manager 精确授权，并保持 V6 Executor 为交易 target；
- 保留税率/详情/选币语义；
- 禁止到账输入和全部内盘 Exact Output；
- 删除新链路对平台官方执行/fallback 的依赖。

### 阶段 5：辅助合约与税保护

- 开发 PoolClassifier、价格 Lens、UnifiedV3TaxSimulator、Harness、部署和 funded 门禁；
- 接入默认 ROUTEFI 分类、分 reader 价格和 A→B 未覆盖执行残差；
- 内盘不接入 Simulator，继续消费项目现有的平台官方税率数据；确认该税率来源不形成平台官方交易 fallback；
- 只按普通 best、child hints 为 Simulator 身份生成独立 live bundle；不得复用用户 bundle，也不得在 Simulator
  内发现或写死路由；
- 建立币对/方向/金额档位级证据与请求去重，不匹配用户/Simulator 路径指纹；route/bundle hash 和实际
  `usedPlanIndex` 只保留为单次探针诊断字段；
- 接入 Exact Input 自动滑点，并保留真实账户动态税的独立保护；
- Exact Output 直接消费 V6 报价保护值，不做前端税率 gross-up。

### 阶段 6：原子切换与发布

- 原子切换 QuoteFacade、Executor、spender、ABI、辅助合约集合、错误表和 cache identity；
- 完整自动化、Control Chrome、双 RPC 和真实钱包小额验收；
- 用户确认后发布并单独观察 BSC；
- BSC 稳定后为下一条链单独规划。

## 12. 验收与发布门禁

### 12.1 自动化矩阵

普通 RouteFi：

- BNB/ERC-20 Exact Input 与 Exact Output 买卖；
- token-to-token、Native/WBNB、单/多 hop、三 plan；
- plan 0 失败、plan 1/2 成功，以及全部失败；
- FST、V2、V3、Infinity、Uniswap V4、混合 route；
- V6 expected 展示、最少到账、配置税不二次扣减、账户动态税阻断。

Child：

- child 在输入/输出两侧，Exact Input/Output；
- direct、单 Base、双 Base；
- hint 缺失/超预算、Router 未授权、Pair 不存在、无 child route；
- 已批准 Router fixture、双侧笛卡尔积、最多四 hops、旧 100 BPS 不再叠加；
- token-list revision/Router 改变使旧 bundle 失效。

内盘：

- FourMeme/OpenFour/Flap/Cheese 买卖；
- BNB、WBNB、稳定币和实际募集币；
- 四平台直达/普通段混合买入/直达卖出/混合卖出；唯一内盘 leg、总 hops≤4 和逐腿连续；
- OpenFour canonical 空 proof/真实 proof、完整 routeHash fold、Native 边界不增加 bridge leg；
- FourMeme 实际 Manager 精确授权、EOA 门禁，以及毕业/暂停/税币/受限账户；
- 到账输入始终不可编辑，方向翻转仍为 Exact Input；
- 所有失败均不触发平台官方直连。

辅助合约：

- Classifier 单项/批量调用成功、依赖 revert、空返回、恶意返回和多平台结果冲突；
- 上述异常的业务 `kind` 均为 `ROUTEFI`，且普通 V3 报价可继续；
- RouteFi、现有四内盘与新增 reader 的科学计数价格、逐项失败隔离和 revision 失效；
- A 为 BNB/ERC-20 的 A→B 未覆盖残差、单币转账税和 `SEED_UNSUPPORTED`；
- 内盘永不调用 Simulator，继续使用平台官方税率数据，同时所有内盘交易失败仍不得回退平台官方执行；
- 普通/child 独立诊断报价、币对/方向/金额档位 cache identity、并发去重、freshness 与 last-known-good；
- 用户与 Simulator route 不同、热门币最优 route/plan 顺序频繁变化时，不得仅因此 unavailable 或重复探针；
- plan 0 失败后记录实际 usedPlanIndex，但 route/plan/bundle 诊断字段不得进入可复用证据 key；
- 单次 Simulator 执行不得被标记为所有 fallback plan 均已分别测量；
- 外部 executor/bundle 身份错误、过期、token/amount 不连续、恶意重入和残留 allowance/余额；
- Simulator 独立报价无结果、seed 不支持、结果身份错误、证据过期和配置/child revision 改变时不应用旧证据；
- 真实账户诊断成功时替代而非叠加 Simulator 证据。

身份、授权、提交和错误：

- 未连钱包提示、连接/断开/切账户/切网络；
- 默认/自定义 recipient 和 recipient 改变重报；
- 精准/无限授权、reset、历史 spender 撤销、receipt 复查；
- Exact Output allowance/value 使用 maximum；
- block/deadline 闭区间、3 blocks/15 秒刷新、Native refund/拒收；
- 最终相同参数先 `eth_call` 后 Gas 估算、RPC failover、EIP-5792；
- 所有 reason/custom error/transport error；
- latest-wins、A→B→A、迟到 bundle、拒签不重复广播；
- 普通/child/内盘失败均不调用旧路径。

### 12.2 工程门禁

阶段完成后执行：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check
pnpm run check:full
pnpm run report:bundle
pnpm run check:first-screen-runtime
```

Control Chrome 验证桌面、移动视口、慢 RPC、钱包拒签、账户/recipient 变化、授权后重建和错误展示。
真实 BSC RPC 只读矩阵至少使用两个独立 endpoint 在同区块或相邻区块复核。

真实签名必须由用户逐次明确确认，顺序为“小额 BNB Exact Input → 小额 ERC-20 授权/Exact Input →
Exact Output → child → 四内盘买卖”。每一步 receipt、余额、allowance 和历史均确认后再继续。

## 13. 切换、回滚与观察

生产切换必须原子包含：

- BSC protocol version；
- QuoteFacade、Executor、approval spender；
- quote/executor/error ABI；
- PoolClassifier、价格 Lens、TaxSimulator 的地址、ABI、schema 和 capability mapping；
- bundle/executable/cache identity；
- approval registry 的新交易与历史仅撤销角色；
- 文档与测试期望。

回滚恢复上一版完整 BSC Profile 和 ABI，并清空全部内存 V3 bundle、pending FinalQuote、V3 allowance
decision。不得把 V3 bundle 交给 V1，不得只回滚地址，不得自动迁移/撤销 allowance。

发布后观察：Quote reason、RPC transport failure、预执行/Gas revert、BundleNotLive、plan 使用率、授权失败、
Exact Input/Output 成功率，以及普通/child/四内盘分来源成功率。生产日志继续遵守隐私和 secret 边界。

## 14. 本地只读验证摘要

所有验证均未签名、未广播、未改变主网状态。2026-08-22～2026-08-23 依据参考资料提供的部署事实，对用户
确认地址和当前 BSC 状态完成两个公开 RPC 的独立只读交叉复核；`docs/tmp` 自身的打包完整性不属于开发门禁：

- QuoteFacade `0x2165A297b7b9b3Be8ACC003A2117FdB3a3D670D1` 与 Executor/spender
  `0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4` 均通过 EIP-55、双 RPC runtime/codehash 和标准代理槽核验；
- runtime profile 中列出的依赖在同一固定区块、两个 RPC 均有代码；Executor `paused=false` 且 Registry
  authorization 为 true，配置 hash 与 routing version 均与 V6 包一致；
- BNB→USDT Exact Input/Output 均返回 3 plans；Exact Input expected 降序、Exact Output required input
  升序、逐 plan 保护公式、bundle min/max 聚合、120-block 闭区间和 config identity 全部符合 V6 文档；
- 当前项目 child fixture 使用 V6 允许 Router 后成功返回一个 plan，route 是连续的两段 V2 leg，证明
  WithChildHints 和 child TokenPriceLens route spot 数据源可用；
- 动态税样本的 BNB→token Exact Input 报价及最终 Executor `eth_call` 在两个 RPC 均成功。首选 plan
  `expectedUserAmountOut=10551640078656342806293`，实际输出 `10555157292015894920563`，实际约高于 expected
  0.0333%；这与“expected 已包含配置方向税和 0.8% fee”一致，前端不得再额外扣所述约 7% 税率；
- V6 PriceLens state-override 复测仍显示单项约 9.45M～55.96M gas，4 个混合查询约 88.23M；一处 RPC
  对混合调用直接拒绝，20 项重复查询不能稳定完成。因此 V6 解决了 child route 可用性，但没有解决链上
  RouteFi 批量搜索的 gas 可移植性，单 token Lens + JSON-RPC Batch 方案保持不变；
- 两个部署 receipt 和四笔非 approval canary receipt 与 evidence 一致且成功；全程没有签名或广播交易。
- 固定区块 `117453443` 上，VenueRegistry、内盘 QuoteModule、共同 Adapter、WBNB 与四平台 runtime 在两个
  RPC 的 bytecode/codehash 一致；QuoteModule 为 8,204 bytes、Adapter 为 14,514 bytes，hash 与补充 profile 一致；
- FourMeme、OpenFour、Flap、Cheese 分别完成单内盘直达买入、普通段混合买入、直达卖出和混合卖出，共
  16 个 explicit quote case/节点；全部 `ok=true`、返回一个 plan，本地规范 `routeHash` 与返回
  `mainRoute.routeHash` 逐值一致，普通段与内盘 leg 首尾连续且总 hops 为 1～3；
- 参考示例 `internalMarketRoute.ts` 已通过独立 TypeScript `--noEmit` 类型检查；项目实现仍按自身类型、地址校验
  和测试规范重写，不直接复制参考示例；
- 固定区块 `117471817` 上再次用两个 RPC 复核 BNB→USDT：`slippageBps=0/100/3000` 的三组报价具有相同
  route 和相同 `expectedUserAmountOut`，每个 plan 的 min 均严格满足公式；只有传入 `3000` 时才得到 70%
  下限，合约不存在隐藏 30% 容差。零 payer 调用返回 `ok=false/BAD_REQUEST`；同一非零 payer 请求从 EOA 与
  已部署合约地址调用的完整返回逐字节一致，说明报价调用者不必等于 payer；
- state override 辅助合约可以嵌套取得以自身为 payer 的 V6 best quote，并成功执行自身 bundle；把真实用户
  bundle 经辅助合约提交则以 `InvalidBundle` 失败。普通和 child 的现成 `mainRoute` 换 Simulator payer 调用
  `quoteExplicitExactInputV2` 均返回 `NO_EXECUTABLE_ROUTE`；当前方案因此改为按正常入口为 Simulator 独立报价，
  将结果定义为币对/方向级证据，不要求合约新增指定 route 入口，也不再匹配用户路径指纹；
- 真实 payer 的 V6 Executor 只读模拟中，外层 `userMinOut=1` 返回 `InvalidBundle`，改用同一 bundle 绑定的
  `minimumUserAmountOut` 后成功并返回实际 amountOut。旧 V1 动态滑点模拟不能原样复用，但以宽诊断 bundle
  先模拟、再按实际结果取得最终 bundle 的机制可行；
- 最小 TaxSimulator Harness 在两个 RPC 均完成 BNB→动态税样本、转账余额差，以及“BNB→固定 USDT Exact
  Output seed → 精确授权 → USDT→样本 Exact Input”的连续测量；Executor 返回 amountOut 与余额增量一致。
  当前样本的 V6 expected 已覆盖执行结果，残差和单币转账税均为 0，这不是对其他账户/路径零税的推断；
- 最小 PriceLens Harness 嵌套 quote 成功，并从返回 V3 pool 的 runtime、非零 liquidity 和 slot0 算出 spot；
  当前旧 Handler 仅替换为 V6 QuoteFacade/Executor 后，价格返回 `UNAVAILABLE/0`，测税在 BUY 阶段返回空结果，
  证明辅助合约能力可重建，但不能复用旧 Handler ABI 或只更换地址。

上一部署的零地址、动态税和 Exact Output 探针仅保留在 Git 历史中，不再混入当前 V6 计划或作为字段语义
依据。

## 15. 文档维护

讨论阶段只维护本计划和 `docs/README.md` 入口，不把未实现能力写入当前生产状态。

实施完成并通过验收后：

- 更新 `project-rules.md`，以 V3 request/bundle 替代 BSC V1/独立内盘/child 执行规则；
- 更新 `project-status.md` 的 BSC 能力、辅助合约和生产验收；
- 更新 `routefi-onchain-integration.md`、`frontend-reuse-guide.md` 和运行时边界；
- 将仍有查询价值的 V1/独立聚合资料收敛到 references；
- 删除本计划，由 Git 历史保留过程，稳定结论进入当前规则和专项规范。
