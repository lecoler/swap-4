# BSC 内盘聚合询价与交易实施计划

更新时间：2026-08-15

状态：阶段一买入已完成；阶段二卖出、Exact Output 能力门禁与选币弹层改造已在分支
`feat/bsc-internal-market-aggregator-phase-2` 完成代码和自动化实现。BSC Profile 已启用，仍未执行
真实钱包 approve、签名、广播、receipt、生产发布或合并 `master`，不得把本分支表述为已经上线。

本计划只保留当前实现、验收和剩余发布事项。阶段一的过程性方案、已被阶段二替代的“只聚合买入”、
“卖出始终官方直连”和旧的内盘多代币优先排序均已清理，历史内容由 Git 保存。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../references/bsc-internal-market-aggregator/README.md`](../references/bsc-internal-market-aggregator/README.md)
- [`../references/bsc-internal-market-aggregator/quote-engine-v1.abi.json`](../references/bsc-internal-market-aggregator/quote-engine-v1.abi.json)
- [`../references/bsc-internal-market-aggregator/swap-executor-v1.abi.json`](../references/bsc-internal-market-aggregator/swap-executor-v1.abi.json)

## 1. 目标与边界

### 1.1 当前目标

1. 在 BSC Mainnet（Chain ID `56`）支持 FourMeme、OpenFour、Flap、Cheese 四种官方内盘。
2. 使用独立聚合执行提供方 `bsc-internal-aggregator-v1` 完成 Exact Input 买入与卖出。
3. 非内盘侧允许当前 BSC common token 或链上动态解析出的实际募集币：
   `BNB / WBNB / ETH / USDT / USDC / USD1 / FIST / actual raised token`。
4. 买入 Route 为“可选普通兑换 legs + 唯一末尾内盘 leg”；卖出 Route 为“唯一首个内盘 leg +
   可选普通兑换 legs”。
5. 直接与实际募集币交易时只构造一个内盘 leg。
6. 固定 Route 询价、缓存、后台静默刷新、本地最小接收、allowance、FinalQuote、Gas、CTA 和 receipt
   复用项目现有基础设施。
7. 内盘选币弹层增加位于“自定义”右侧的“币对”标签，主列表只展示当前内盘主代币和实际募集币，
   同时保留常用代币快捷入口；内盘模式每次打开默认该标签。
8. 不再对 BNB、募集币或内盘币建立内盘专属优先列表；当前已选择代币仍在其所属标签范围内置顶。

### 1.2 明确不做

- 不替换或修改现有 RouteFi QuoteEngine、SwapExecutor、Profile、缓存和提交逻辑。
- 不把聚合器注册为 RouteFi venue，不新增第五个内盘平台或新的顶层 `SwapMode`。
- 不开放任意非常用代币与内盘币之间的聚合路线。
- 不调用 `swapBest*`，不提交未经页面展示和提交前重报价确认的路线。
- 不调用任何含内盘 leg 的聚合 Exact Output，不用 Exact Input 伪装 Exact Output。
- 不改变平台官方合约对代币归属、实际募集币、迁移/暂停、税率、进度和 OpenFour proof 的判断。
- 不在本计划内执行真实钱包写入或发布。

### 1.3 业务归属

本功能是独立的 BSC 内盘聚合模块。原始 ABI 中的 `RouteFiOnchain`、`Route` 或 `protocolType` 仅是
历史结构名，不改变业务归属，UI、日志和文档不得把它显示为 RouteFi。

## 2. 合约与配置事实

| 角色 | 地址 | 用途 |
| --- | --- | --- |
| QuoteEngine | `0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2` | Route hash、普通段发现、完整固定 Route 询价 |
| SwapExecutor / 默认 approval spender | `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F` | 所有固定 Route 交易 target；common token 买入及非 FourMeme 卖出的 ERC-20 授权 |
| FourMeme V2 TokenManager2 | `0x5c952063c7fc8610FFDB798152D69F0B9550762b` | FourMeme V2 聚合卖出直接从用户拉取主代币时的 approval spender |
| Internal-market Adapter | `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323` | `protocolType=7` 内盘 leg 的已验证 Route 依赖 |

前两个地址由用户提供。Adapter 不是用户提供的第三个入口合约；它是从链上完整 Route 验证得到的依赖，
来源和证据必须继续在参考资料中单独说明。QuoteEngine 与 Adapter 不承担用户 ERC-20 allowance，不能加入
授权管理。

Profile 必须保持 BSC-only 动态加载，并绑定：

- `abiVersion = bsc-internal-market-v1`；
- `configVersion`；
- `protocolType = 7`；
- 四个平台各自 `venueKey`；
- OpenFour `adapterData` 的 options/proof 能力；
- 默认 `approvalSpender === swapExecutor`，以及 FourMeme V2 卖出 `sellApprovalSpender === TokenManager2`
  的 route-specific 身份断言。

## 3. Exact Output 能力矩阵

2026-08-15 在 BSC 区块 `115931736` 对五个用户样本执行只读探针，链上写入数为 `0`：

- FourMeme 与 OpenFour 含内盘 leg 的 `quoteRouteExactOutput` 回滚
  `TokenToTokenExactOutputUnsupported()`，selector `0xe4671ede`；
- Flap 与 Cheese 含内盘 leg 的调用回滚 `CustomRouterDisabled()`，selector `0xa2c36645`；
- 区块 `115931877` 的普通 `USDT -> WBNB` `quoteBestExactOutput` 成功，说明限制来自
  `protocolType=7` 内盘 leg，而不是 Exact Output ABI 整体不可用。

因此当前 UI 和执行能力固定为：

| 场景 | Exact Input | Exact Output / 接收端输入 |
| --- | --- | --- |
| FourMeme / OpenFour，实际募集币官方直连 | 官方能力保留 | 保留现有官方能力 |
| Flap / Cheese，实际募集币官方直连 | 官方能力保留 | 禁止输入 |
| FourMeme 原生桥接 | 官方能力保留 | 禁止输入 |
| 任一平台，common token 聚合买入或卖出 | 聚合 Executor | 禁止输入 |
| 任一平台，聚合实际募集币直接买卖 | 聚合 Executor 负责 Exact Input；必要时可受限回退官方 | 不进入聚合；只有 FourMeme/OpenFour 官方直连可编辑 |

禁止事项：

1. 不调用 `quoteBestExactOutput`、`quoteRouteExactOutput`、`swapBestExactOutput` 或
   `swapExactOutputWithRoute` 处理内盘 Route。
2. 不把 `swapExactInputWithRoute` 包装成“最大支付、退回剩余”的伪 Exact Output。
3. 接收端被锁定时不得启动 Exact Output 报价、缓存、allowance 或 FinalQuote。
4. 用户从 common token 选择切回实际募集币时，FourMeme/OpenFour 才可恢复官方 Exact Output 输入能力。

## 4. Intent 与身份模型

`BscInternalAggregatorIntent` 必须包含并校验：

```text
provider / chainId / kind / direction / quoteSide
selectedInputTokenAddress / selectedOutputTokenAddress
nativeIn / nativeOut
quoteParamTokenInAddress / quoteParamTokenOutAddress
routeInputTokenAddress / routeOutputTokenAddress
mainTokenAddress / actualRaisedTokenAddress / settlementRouteTokenAddress
venueKey / adapterAddress / adapterData / adapterDataHash
quoteEngineAddress / swapExecutorAddress / approvalSpenderAddress
capabilityRevision / configVersion
```

生成条件：

```text
chainId == 56
AND Profile enabled
AND mode in [fourmeme, openfour, flap, cheese]
AND quoteSide == exactIn
AND main token 位于方向对应的一侧
AND 非内盘侧是 BSC common token 或实际募集币
AND 平台能力身份完整
AND 内盘未迁移、未暂停
AND OpenFour proof 条件可满足
```

所有地址比较使用规范化地址或大小写无关比较；用户选择边界、QuoteParams 边界和 Route 边界必须分开保存。
原生 BNB 在 QuoteParams 使用零地址，在 Route 使用 canonical WBNB。

## 5. Route 构造

### 5.1 内盘 leg

买入：

```text
settlementRouteToken -> mainToken
```

卖出：

```text
mainToken -> settlementRouteToken
```

共同结构：

```text
protocolType = 7
venueKey = 当前平台 venue
adapter = Profile internalMarketAdapter
pool = mainToken
fee = 0
adapterData = 当前平台能力编码
poolHops = 1
```

展示层必须按完整 Route leg 顺序生成每跳协议标签：普通 leg 使用既有 `protocolType + venueKey` 池类型
映射，内盘 leg 使用当前 FourMeme/OpenFour/Flap/Cheese 平台标签。共享 `RoutePath` 据此把普通池与
内盘池图标放在各自箭头上，买入不得把内盘图标放到首跳，卖出不得放到末跳。

### 5.2 聚合买入

当选择输入等于实际募集币边界：

1. 构造单内盘 leg；
2. `hashRoute()`；
3. `quoteRouteExactInput()` 完整报价。

当选择输入为其他 common token：

1. `quoteBestExactInput(selected input -> settlementRouteToken)` 只发现普通段；
2. 普通段不得包含 `protocolType=7`，边界和逐腿连接必须连续；
3. 在末尾追加唯一内盘 leg；
4. `hashRoute()` 后对完整 Route 调用 `quoteRouteExactInput()`。

### 5.3 聚合卖出

当选择输出等于实际募集币边界：

1. 构造单内盘 leg；
2. `hashRoute()`；
3. 用用户主代币输入量执行 `quoteRouteExactInput()`。

当选择输出为其他 common token：

1. 构造并 hash 单内盘 leg；
2. 固定 Route 询价 `mainToken -> settlementRouteToken`，得到真实中间输出；
3. 用该中间输出调用
   `quoteBestExactInput(settlementRouteToken -> selected output)` 发现普通段；
4. 校验普通段不含内盘 leg，且首尾边界和逐腿连接完整；
5. 组合“内盘 leg + 普通 legs”，重新 `hashRoute()`；
6. 用用户原始主代币输入量对完整 Route 调用 `quoteRouteExactInput()`；
7. 页面和提交只消费最终完整 Route 报价，阶段性报价只用于发现路线。

### 5.4 Route 不变量

- 完整 Route 恰好包含一个内盘 leg。
- 买入的内盘 leg 必须是最后一段；卖出必须是第一段。
- Route 第一/最后 token 与规范化用户选择边界一致。
- `poolHopCount` 等于逐 leg `poolHops` 之和并满足 ABI 范围。
- `routeHash`、平台、adapter、venue、main token、实际募集币、方向和能力 revision 变化后旧 Route 失效。
- OpenFour 需要 proof 而 runtime 无合法 proof 时 fail closed。

## 6. 报价、滑点与详情

1. 聚合 `quote.amountOut` 是当前聚合报价金额事实，官方预估不得覆盖。
2. 合约 raw `amountOutMin` 是固定 10% 容差，只允许解码为诊断数据。
3. UI、滑点变化、FinalQuote 与 calldata 统一调用
   `computeExactInputAmountOutMin(amountOut, effectiveSlippageBps)`，全程使用 `bigint`。
4. `feeAmount/feeToken` 按合约返回值显示为“聚合交易费”；零值隐藏，不套用 RouteFi UI 偏移。
5. 平台进度、募集总额、买卖税和自动滑点继续使用现有官方 runtime。
6. Route 详情按实际方向展示，例如：
   - 买入：`USDT -> WBNB -> Cheese`；
   - 卖出：`Cheese -> WBNB -> USDT`。
7. 报价结果和 executable snapshot 必须绑定账户、方向、选择边界、Route hash、滑点保护身份、
   capability/config revision 和 recipient。

## 7. Route 缓存与静默刷新

聚合使用 `w.swapCache.v2/bsc-internal-aggregator/routes`，与 RouteFi、V2 Child store 隔离。

缓存 key 至少包含：

- chain、平台、买卖方向、quote side；
- 用户输入/输出、原生边界、Route 输入/输出；
- 主代币、实际募集币、结算 Route token；
- venue、adapterData hash、QuoteEngine、Executor；
- capability/config revision。

缓存只保存已校验 Route 与非执行诊断基线，不保存最终报价、`amountOutMin`、allowance、recipient、
deadline 或 calldata。cache hit 仍按当前输入金额固定 Route 重报价。

后台刷新复用现有 Swap refresh lane：

- cache hit 先按当前金额固定 Route 询价，金额稳定 100ms 后立即在独立后台 lane 发现当前金额最优 Route；
- 后台发现成功后必须触发同一当前 quote key 重报价并应用新 Route，不能只写缓存留到下次金额变化；
- 后台 lane 只能在前台金额报价空闲时启动，不能排队后替换正在运行或等待中的前台请求；调度层的
  superseded 结果不得清空当前报价或显示业务错误；
- 同一金额随后最多每 30 秒静默重发现一次；
- user quote 与当前金额的 route discovery 均优先于低优先级 seed；
- 同上下文 latest-wins，只允许最新 generation 写入；
- 迟到结果、旧金额、旧方向结果不得覆盖页面或缓存；
- 失败保留仍有效的当前固定 Route；周期任务统一使用全局 refresh scheduler，不创建 `setInterval`；
- 提交已 claim 的 Route/calldata 不被后台替换。

Route 的 ABI 计数为 `uint8`。前端不设置三跳上限，允许四跳及更多 Route；只校验每 leg
`poolHops` 和总 `poolHopCount` 都在 `1..255` 且与完整连续 Route 一致。实际可用跳数仍以 QuoteEngine
返回的可执行 Route 和链上 Gas 为准。

## 8. 选币弹层与 Exact Output 输入

### 8.1 “币对”标签

- 仅内盘初始化已经确认主代币和实际募集币时显示。
- 标签顺序为“全部代币 / 自定义 / 币对”，“币对”位于“自定义”右侧。
- 每次打开内盘选币弹层默认“币对”；普通模式默认“全部代币”。
- 内容按“当前主代币、实际募集币”排序并按地址去重。
- “币对”未搜索时继续显示当前链常用代币快捷入口；主列表与搜索只覆盖上述两个 token，且不提供导入入口。
- 在“币对”输入任意非空搜索词时立即切换到“全部代币”并执行全列表搜索；清空搜索后保持“全部代币”。
- 切换“全部代币”后才能选择其他受支持 common token。
- 退出内盘模式后不得保留“币对”标签或上次筛选状态。

### 8.2 当前选择置顶

删除 `priorityTokens` 和内盘专属优先列表。“全部代币”与“自定义”先沿用选择器既有排序，“币对”先沿用
主代币/募集币顺序；随后只把当前已选择代币稳定移动到当前标签首位。若当前选择不属于该标签或不匹配
搜索条件，则不得把它强行插入。

### 8.3 输入侧能力

- Flap、Cheese 始终锁定接收端输入。
- FourMeme 原生桥接锁定接收端输入。
- 任何包含普通兑换 leg 的聚合候选锁定接收端输入。
- FourMeme/OpenFour 与实际募集币官方直连保留现有 Exact Output。
- 用户在 Exact Output 状态选择 common token 时，清理两侧金额并切回 Exact Input，不保留旧 executable quote。

## 9. allowance 与提交

### 9.1 买入

- 原生 BNB 输入：不授权，`msg.value = amountIn`。
- ERC-20 输入：只授权聚合 Executor，required amount 为完整输入量。

### 9.2 卖出

- 输入始终是内盘主代币。FourMeme V2 直接授权官方 TokenManager2
  `0x5c952063c7fc8610FFDB798152D69F0B9550762b`；其他当前平台授权聚合 Executor。
- 原生 BNB 输出时 `msg.value` 仍为空，Executor 负责输出原生资产。

### 9.3 FinalQuote

最终只调用：

```text
swapExactInputWithRoute(params, route, userMinOut, recipient, deadline)
```

提交前必须按同一固定 Route 重新报价并验证：

- provider、chain、账户、平台和方向；
- selected/QuoteParams/Route 三层 token 边界；
- Route hash、venue、adapterData、capability/config revision；
- 当前 `amountIn`、最新 `amountOut`、有效滑点和本地 `userMinOut`；
- spender、recipient、deadline、native value；
- allowance snapshot revision 与交易 identity。

任何身份变化都必须 fail closed，不能回退 `swapBest*` 或复用旧 calldata。

Gas 预检若返回 allowance 类错误，不能直接假设是用户授权过期。提交入口必须强制回读当前
`用户输入代币 -> 当前路线 approvalSpender` allowance：真实不足时才让现有授权流程继续；若额度已经覆盖
当前 `amountIn`，则展示安全清洗后的合约原始错误并结束本次提交，不得清空错误后无限重报价，也不得绕过
确定性回滚强行拉起钱包。交易 target 与 approval spender 是两项独立身份，均须进入 executable key。

2026-08-15 对 `0xa342FAEe36756f318EEfAd8Fb52136Ca1f364444 -> USDT` 的定向只读复核纠正了
先前结论：两个独立 BSC RPC 的 `Helper3.trySell(token, 1e18)` 均返回 TokenManager2
`0x5c952063c7fc8610FFDB798152D69F0B9550762b`。FourMeme V2 由该 Manager 直接从用户账户拉取主代币，
所以先前向 Executor 授权正是 `ERC20: insufficient allowance` 的原因，不是聚合合约下游 allowance 缺陷。
修复后 Control Chrome 对同一代币卖出 `1` 到 USDT 成功展示报价和“授权 女大”CTA，全程未点击授权或交易。

## 10. 回退与错误隔离

| 场景 | 行为 |
| --- | --- |
| 实际募集币或既有官方 Native 同币对，明确 no-route/unsupported/临时运输错误 | 可受限回退当前官方直连 |
| common-token 聚合买入/卖出无路线 | 保留币对并显示不可用，不切币、不进 RouteFi |
| Route 身份、边界、hash、配置或确定性合约错误 | fail closed，不回退 |
| allowance 类预检失败且强制复查确认用户到当前路线 spender 的额度已满足 | 展示已安全清洗的合约原始报错并追加切换币对建议后结束提交，不静默重报价或拉起必然失败的钱包请求 |
| OpenFour proof-required 且无合法 proof | fail closed |
| Profile 关闭后新一轮初始化 | 停止聚合，按现有官方能力归一化 |
| 内盘迁移 | 退出内盘 mode，交由现有公开池规则 |

官方回退必须保持同一可见币对。聚合失败不得静默更换资产、平台、方向或执行合约。

## 11. 实现落点

| 模块 | 当前职责 |
| --- | --- |
| `config/profiles/bsc/internal-market-aggregator.ts` | BSC-only Profile、合约和 venue |
| `domains/quotes/internal/aggregator/*-types.ts` | 双向 intent、Route、quote/raw 类型 |
| `*-intent.ts` | 买卖 Exact Input 能力与边界建模 |
| `*-route.ts` | 内盘 leg 首尾组装及完整 Route 不变量 |
| `*-quote.ts` | 买入/卖出发现、固定 Route 报价、cache/seed |
| `*-final-quote.ts` | allowance、value、calldata 与提交身份 |
| `*-details.ts` | 双向平台详情、税率和费用投影 |
| `bsc-internal-aggregator-route-cache.ts` | record schema v3 独立 Route cache，包含 route-specific spender 身份 |
| `use-best-route-discovery-effect.ts` | 共享 100ms 防抖、全局 scheduler 与 current-key 门禁 |
| `use-bsc-internal-aggregator-route-discovery-effect.ts` | 金额变更防抖、30 秒调度与当前 key 应用门禁 |
| `bsc-internal-aggregator-route-discovery-runtime.ts` | 后台最优 Route 发现与动态加载边界 |
| `use-internal-mode-init-effect.ts` / `InternalModeInitEffectHost.tsx` | actual raised、聚合能力、普通 leg 标记及动态路径发现宿主 |
| `internal-token-selection-policy.ts` | common token 保留与 Exact Input 强制切换 |
| `TokenSelector.tsx` | “币对”搜索切回全部、当前选择按标签范围置顶 |
| `SwapPage.tsx` | pairTokens、接收端只读能力接线 |
| `approval-spender-registry.ts` | 独立聚合 Executor 扫描；本阶段无需改地址 |
| `validate-bsc-internal-market-aggregator.mjs` | 双 RPC、同区块、零写入买卖矩阵 |

聚合 Profile、ABI、RPC、cache 和 FinalQuote 必须继续动态加载，不能回流 SwapPage 首屏静态闭包。

## 12. 测试与验收

### 12.1 确定性自动化

必须覆盖：

- 四平台买卖 intent、actual/common/native 边界；
- 买入末尾、卖出首个内盘 leg；
- 实际募集币直接路线和 common token 多段路线；
- 四跳 Route 可通过完整不变量校验，不存在三跳前端上限；
- Route 断链、重复内盘 leg、错误边界、hash/能力变化拒绝；
- cache 方向/spender 隔离、schema v3、latest-wins、前后台优先级、金额变化后台重发现、立即应用与 stale 保护；
- 本地 `amountOutMin` 重投影，不消费 raw 90%；
- FinalQuote 的 ERC-20 allowance、原生输入 value、原生输出无 value 和 calldata；
- 所有聚合 Exact Output 拒绝及 FourMeme/OpenFour 官方直连 Exact Output 保留；
- “币对”仅内盘显示、每次打开默认、顺序/去重、搜索自动切换全部和当前选择范围内置顶；
- 可执行报价就绪时即使 allowance 等后台 readiness 尚未收敛也可接收提交意图，控制器仍必须等待依赖；
- standard/内盘交易在钱包 Gas 预估阶段保持“交易准备中”，5 秒超时回退公共 RPC，只在实际发起钱包发送请求前进入“交易提交中”；
- 聚合 allowance 类预检失败会强制复查用户到当前路线 spender 的额度；额度已满足时显示合约原始报错与切换币对建议，且不请求重报价；
- Cheese/FourMeme/Flap 买卖聚合 mock E2E 以及普通模式选择器回归。

### 12.2 BSC 只读 smoke

命令：

```bash
pnpm run validate:bsc:internal-aggregator
```

最新结果：2026-08-15 在两个兼容 BSC RPC 的共同区块 `115938048`、区块哈希
`0x92706fc6e629fbda4b9ecf88b157ca92763720ff31ada5d72ddbdb90bd08e342` 完成 25 组，全部成功且
写入数为 `0`：

- 阶段一 15 组买入：Cheese 七种 common token、另外三平台 USDT、五样本实际募集币直买；
- 五个样本分别卖出到实际募集币；
- 五个样本分别卖出到 USDT common token；
- 所有买入 Route 的内盘 leg 在末尾，所有卖出 Route 的内盘 leg 在首位；
- 两个节点在同一区块返回一致结构和数值；
- QuoteParams 的 native 零地址与 Route canonical WBNB 边界均通过；
- raw 90% 与本地 1% 得到的 99% 分别验证，生产实现只消费本地结果。

该 smoke 只有 RPC 读取和 `eth_call`，不读取钱包、不签名、不授权、不广播。25 组买卖结果验证的是
QuoteEngine 询价与 Route 结构；Executor 只读执行基线只覆盖既有原生 BNB 买入样本，不能据此推断
ERC-20 卖出可执行。第 9.3 节另以 Helper3 双 RPC 返回值确认 FourMeme V2 卖出必须使用 TokenManager2
作为 route-specific spender。

指定 `0.0065 USDT -> 0x6cB37895FCd588E1a4B812431Cb44435dD637777` 在两个 RPC 上各连续三次固定
Route 询价均成功。页面错误来自快速 `0.0066 -> 0.0065` 时低优先级后台 Route 发现替换前台金额报价；
前后台 single-flight 隔离后，Control Chrome 相同操作保持最新报价与可用 CTA，询价不可用文案未再出现。

### 12.3 本地门禁

收尾必须执行：

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm run test:unit
pnpm run build
pnpm run check:full
```

并检查：

- 首屏 SwapPage/core、静态闭包和请求数预算；
- i18n 五语言 key；
- CSS、storage、静态资产和生产日志门禁；
- Chromium 桌面与移动端；
- Control Chrome 真实浏览器只读交互；需要复现提交前错误时可复用用户已连接的钱包上下文，但不得签名、
  确认钱包交易或广播。

收尾结果：`pnpm run check:full` 已通过，包含 293 个单元/组件测试文件、2138 项测试、56 项
Chromium E2E、lint、TypeScript、生产构建、静态资源、CSS、storage、生产日志和首屏 runtime 门禁；
SwapPage core 为 24,566B gzip，仍位于 24 KiB 硬门禁内。Control Chrome 已验证 FourMeme V2 主代币
卖出到 USDT 会展示正确报价和“授权 女大”CTA，且快速 `0.0066 -> 0.0065 USDT` 买入指定 Flap 代币时
最新报价与交易按钮保持可用，不再出现询价不可用。本轮没有点击授权、签名、广播或链上写入。

## 13. 当前完成清单

- [x] 双向 Exact Input intent 与完整 Route。
- [x] 卖出为实际募集币和 common token。
- [x] Native 输入/输出边界与 allowance/value 语义。
- [x] 所有内盘聚合 Exact Output 禁止；FourMeme/OpenFour 官方直连能力保留。
- [x] 独立 Route cache、金额变化后台静默重发现并应用、30 秒周期刷新、方向和边界隔离。
- [x] 后台 Route 发现不再替换前台金额报价，superseded 调度结果不再清空最新报价。
- [x] 合约 raw 90% 不进入 UI、保护或 calldata。
- [x] route-specific allowance、FinalQuote 与授权管理身份；FourMeme V2 卖出使用 TokenManager2。
- [x] 精准/重置授权直接消费同一 fresh executable 的授权计划；receipt 后复查 allowance 并刷新短有效期
  聚合 Route，不用过期 raw quote 重建 FinalQuote，identity 变化只作为 fail-closed 刷新控制流。
- [x] 可执行报价的按钮可接收提交意图，allowance 等 readiness 继续由提交控制器安全等待。
- [x] standard/内盘钱包 Gas 预估 5 秒超时回退，实际发起钱包请求时才标记“交易提交中”。
- [x] allowance 类预检失败后复查用户到当前路线 spender 的额度，避免把错误 spender 误判为合约下游故障。
- [x] “币对”标签位于“自定义”右侧、内盘默认标签、搜索切回全部、常用代币快捷入口、普通模式隐藏、当前选择范围内置顶。
- [x] 聚合兑换路径按 Route leg 顺序显示普通池与对应内盘平台图标。
- [x] 四平台纯逻辑与三平台浏览器流程测试。
- [x] 25 组双 RPC、同区块、零写入只读 smoke。
- [x] 最终 `pnpm run check:full` 与 Control Chrome 收尾结果写回本文。
- [ ] 用户明确授权后的真实钱包小额交易验收。
- [ ] 用户明确授权后，对 FourMeme V2 TokenManager2 spender 完成小额卖出交易与 receipt 验收。
- [ ] 生产发布、发布后回归与稳定观察。
- [ ] 用户确认后合并 `master`。

## 14. 真实钱包与发布验收

只有用户在执行当次明确授权后，才可进行：

1. 一个 ERC-20 common token 买入：核对 spender、allowance、固定 Route 和 receipt；
2. 一个内盘主代币卖出为 common token：核对内盘 leg 首位、输入授权、输出到账；
3. 一个 Native BNB 买入和一个 Native BNB 输出：核对 `value` 只出现在买入；
4. 一个 FourMeme/OpenFour 实际募集币官方 Exact Output：确认未进入聚合 Executor；
5. 一个 Flap/Cheese 接收端：确认 UI 无法输入 Exact Output；
6. 授权管理中撤销聚合 Executor allowance 并回读为零；
7. 桌面、移动端、错链、拒签、RPC 故障和 receipt 恢复回归。

仓库不得保存私钥、助记词、账户导出、签名载荷或敏感钱包信息。

## 15. 回滚

关闭 BSC 聚合 Profile 即可停止新聚合报价和提交：

- 四个平台 mode、官方报价和官方交易实现保留；
- common-token 聚合买入和卖出停止，下一次初始化按官方能力归一化；
- 旧 intent、Route 和 executable snapshot 因 config revision 变化立即失效；
- 不修改、不暂停链上合约，也不切换 RouteFi 地址；
- 已产生的 Executor 非零 allowance 仍必须由授权管理发现并允许撤销，不能删除 spender 历史扫描项。

## 16. 文档维护

- 当前稳定规则写入 `project-rules.md`，实现状态写入 `project-status.md`，可复用入口写入
  `frontend-reuse-guide.md`。
- 地址、ABI、样本和只读链上事实维护在 `references/bsc-internal-market-aggregator/`。
- 测试、区块或功能状态变化时，同一任务更新本文和文档索引；不保留已被实现替代的负向规则。
- 真实钱包、发布和稳定观察全部完成后删除本计划，由 Git 保存实施历史，并把最终稳定结论归入当前文档。
