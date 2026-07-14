# Swap / RouteFi 下一阶段开发计划

更新时间：2026-07-15

状态：已确认，待实现。

## 已落地基线

以下事项已经进入代码、测试和当前文档，本计划只把它们作为后续开发前提，不重复开发：

- BSC 常用代币已加入 Binance-Peg ETH `0x2170Ed0880ac9A755fd29B2688956BD959F933F8`，并同步 common/base token、feeMode、图标和选币规则。
- RouteFi 的 0.8% UI-only 预估偏移已经排除 common/common 互兑；至少一侧为非常用代币时继续沿用原规则。
- RouteFi 周期刷新已经将 single-item `aggregate3` 改为 direct `eth_call`，quote/price 仍可在 HTTP transport 层组成 JSON-RPC Batch，多 item plan 继续使用 Multicall3。
- 首屏生态隔离和资源门禁已经落地；后续优化从 EVM 到 Swap 的二段加载和 Swap 页面执行成本，不把 EVM runtime 回流到 App 首屏。

## 目标与边界

1. 为 V2/V3、Infinity/Uniswap V4 建立分级测税策略，让 POWER 等 V4-family 路线能够返回可用测税结果。
2. 新增按测税路径和模拟模式隔离的结果缓存，减少重复测税，同时避免不同路线串用结果。
3. Handler 实测优先；Handler 没有可用方向税率时，允许 GoPlus/Honeypot 第三方税率参与自动滑点。
4. 尽可能复用已经获得的交易/seed quote 和 route，只有复用条件不成立时才发起专用测税询价。
5. 保持交易提交边界不变：用户交易继续使用 fresh quote 的固定 Route；测税 fallback 不得用于重选用户交易路线。
6. 第一阶段只修改前端测税编排，不要求重新部署 Handler；只有未来需要返回 independent-route 的实际 buy/sell routeHash 时才单独规划合约升级和版本迁移。

## 工作包一：V4-family 测税回退

### 路线分类

- 纯 V2/V3、1–4 条连续且每 leg 单池：继续严格反转完整买入 Route，链上 `hashRoute` 后以同一组池执行 `simulateTokenTaxesWithRoutes`。
- 买入 Route 含 `protocolType=2`（Pancake Infinity）或 `protocolType=4`（Uniswap V4）：不在前端反转整条 Route，调用 Handler 原始 `simulateTokenTaxes`，由 Handler 分别执行 buy/sell `quoteBest`。
- V2/V3 的 adapterData、token 连续性、fee、pool 或 route hash 校验失败：保持 `unavailable/failed`，不得借 V4 fallback 掩盖实现错误。
- Custom Router、Native Bridge、未知协议或不受支持的 route shape：保持 `unavailable`，除非后续另行确认能力。

### 结果语义

- 严格反向结果标记为 `paired-route`。
- Infinity/V4 原始执行结果标记为 `independent-route`；买卖可能选择不同池，但仍属于 Handler 链上实测，优先级高于第三方估算。
- 模式只进入内部状态、缓存和调试事件；本阶段不增加 UI 来源提示，也不展示不同数据源差异。
- 测税结果先保存为单 token evidence，再按当前交易方向组合币对税率；不得把已经组合的 pair tax 反向拆分后写入缓存。

## 工作包二：路径级测税缓存

### 缓存键

`paired-route` 成功结果至少按以下字段隔离：

```text
chainId
+ targetToken
+ effectiveAccount
+ simulationMode
+ buyRouteHash
+ sellRouteHash
+ handlerAddress/configVersion/cacheSchemaVersion
+ sampleAmount/transferBps/transferProbe/flags
```

`independent-route` 当前无法从 Handler 返回内部实际 buy/sell routeHash，因此第一阶段只能使用近似的 route context：

```text
chainId + targetToken + effectiveAccount + independent-route + routeContextHash + handlerAddress/configVersion/cacheSchemaVersion
```

`routeContextHash` 来自触发 fallback 的 fresh confirmed/seed/tax buy quote，只用于避免明显跨路线复用，不能宣称是 Handler 内部实际路线。该模式只允许短缓存；若后续需要精确、较长的 V4 缓存，应升级 Handler 的模拟结果，使其返回实际 buy/sell routeHash。

### 生命周期

- `paired-route` 成功：60 秒 fresh，可参与自动滑点；5 分钟 stale，只用于立即恢复展示并后台刷新。
- `independent-route` 成功：30 秒 fresh，可参与自动滑点；2 分钟 stale，只用于展示并后台刷新。
- `failed/unavailable`：负缓存 10–15 秒，避免瞬时重复请求；不作为自动滑点税率。
- 缓存使用有界 LRU，每链建议最多 64 条；Handler 地址、配置版本、样本金额或 flags 变化必须自然生成新 key。
- 新增显式 `HANDLER_TAX_CACHE_SCHEMA_VERSION`；税率算法、evidence 结构或 Handler ABI 语义变化时必须提升版本。每次调用变化的 deadline 不进入 key，避免天然无法命中。
- 缓存只保存在当前页面 runtime 内，不写 localStorage/IndexedDB；切链、Handler/config 变化和测试清理必须能够显式清空。
- stale 结果不参与自动滑点；读取 stale 时立即返回展示值，并以同一 key 合并成最多一个后台刷新请求。刷新完成前使用第三方税率或已保存的手动滑点，刷新失败则保留 stale 到 hard expiry。
- 现有 `inFlightTaxes` 并发去重必须升级为按完整 evidence key 合并；页面内无 TTL 的 `autoSlippageTaxDetails` 不能继续充当第二套结果缓存。

## 工作包三：第三方税率候补

### 归一化与平均值

- GoPlus 的 fraction 格式和 Honeypot 的 percent 格式先统一为 `0–10000` 的整数 bps，并拒绝非有限值、负值、超过 100% 或无法解析的值。
- 同一 token、同一方向两者都有有效税率时取算术平均值并向上取整到整数 bps；只有一个来源有效时直接使用该来源；两个来源都不可用时无第三方候补。
- 0 税必须视为有效值；只有 `undefined/null/空字符串/非法范围` 才表示无结果。Honeypot 明确 `simulationSuccess=false` 时忽略该来源的税率，即使 payload 残留数值。
- 当前交易方向按 `tokenIn.sellTax + tokenOut.buyTax` 组合；反向展示按相反方向组合。common token 继续按 0 税处理。

### 优先级和自动滑点

1. 当前方向 Handler 实测税率非 `null` 时，只使用 Handler，不与第三方比较、平均或验证；`status='failed'` 但该方向已完成的部分结果仍按 Handler 实测处理。
2. Handler 当前方向税率为 `null` 或整体 `unavailable` 时，使用 GoPlus/Honeypot 的方向税率平均值。
3. Handler 和第三方都不可用时，保留自动偏好但临时使用已保存的手动滑点。
4. 第三方平均值允许参与自动滑点，沿用 `税率 + 1%` 和项目统一滑点上限。
5. 不新增“不同路径/数据源税率不一致”提示，不在 Swap UI 列出税率来源。

现有第三方风险缓存 TTL 保持 5 分钟；它与 Handler 路径级测税缓存独立，不能写入同一缓存命名空间。
平均值必须从 `TokenRiskSummary.sources` 的 GoPlus/Honeypot 分项读取，不能使用当前只代表 GoPlus 的顶层 `buyTax/sellTax`。现有风险弹窗保持原样，仅自动滑点内部不增加来源提示。

## 工作包四：复用交易询价结果

按以下顺序减少测税专用调用：

1. 先查路径级 fresh 结果缓存；命中时不重新测税。
2. 检查当前 confirmed transaction quote 或 selection seed quote。对于 V2/V3 paired-route，只有 chain、native/WBNB 标准化后的方向、token、Exact Input、feeMode、配置版本、slippage 和 `0.001 BNB` 测税样本金额完全一致时，才可直接复用整份 quote。
3. V2/V3 金额不一致但方向和 route 兼容时，只复用 route 结构，并用 `quoteRouteExactInput` 按测税样本金额重新计算 expected amount；不得把不同金额的 `amountOut` 直接交给 Handler。
4. 当前交易为 token → base 时，可复用其 sell route 结构；Handler 仍按模拟买入后的实际 token 余额重新询价该固定 route。
5. confirmed/seed quote 已包含 Infinity/V4 时，可直接用于协议分类并跳过前端反向准备，但原始 `simulateTokenTaxes` 不接收外部 route，仍由 Handler 内部 `quoteBest`；不得把该 quote 伪装成 paired-route 输入。
6. 上述条件不成立时，才执行专用 tax buy quote、反向 hash/quote 或 V4-family internal fallback。

不得复用过期 quote、UI-only 0.8% 偏移值、最终交易 calldata、`amountOutMin/maxAmountIn` 或与当前 quote key 不一致的结果。复用只减少 route discovery/quote 调用，不改变 fresh final quote 和提交门禁。
当前 `selectionTaxRoutesKey` 只有 chain/token，实施时必须纳入 evidence/route context，避免路线更新后被旧 run key 阻止重测。seed/confirmed quote、专用 tax quote 和后台刷新必须复用同一 in-flight promise；税路线准备放在主 quote 之后执行，不得阻塞主报价进入可交易状态。
第三方税率或 Handler fresh 结果到达导致有效自动滑点变化时，必须使旧 preview/executable quote 失效并按新 quote key 刷新；从手动 → 第三方 → Handler 的异步升级最多各触发一次，不得形成测税与询价互相重启的循环，也不得用旧滑点 quote 提交。

## 工作包五：首屏与 Swap 页面优化

1. P0：在 EVM runtime 确认且 `EvmShell` 加载后立即预取当前 Swap 路由，消除 `EvmShell → SwapPage` 请求瀑布；App 层仍不得静态 import EVM 页面。
2. P1：把榜单、Banner 等静态区域与高频 quote/price 状态拆成稳定子树；榜单数据在 Swap 主卡可交互后按可见性和 idle 条件加载。
3. P1：保持主 quote、USD price、测税准备失败隔离；quote 完成即更新可交易状态，不等待价格或测税。
4. P2：延续有界缓存、`batchSize=2/wait=0` 和真实移动端 DApp Browser 的 p50/p95 指标验收。

## 实施顺序与提交边界

1. 先落地纯函数和数据层：route family 分类、risk tax bps 归一化、单 token evidence 类型、cache key/LRU/fresh-stale 规则及单元测试。
2. 接入 Handler 编排：V2/V3 paired-route、Infinity/V4 independent-route、negative cache 和 in-flight 合并；保持主 quote 不等待测税。
3. 接入第三方候补和自动滑点状态机，验证手动 → 第三方 → Handler 的 quote 失效与刷新次数。
4. 接入 confirmed/seed quote 与 route 复用，使用调用次数测试证明减少专用 tax quote，同时保留所有复用门禁。
5. 测税计划稳定后再独立实施 EVM/Swap 加载优化，分别记录构建、首屏和 quote p50/p95，避免把税逻辑正确性与 chunk 调整混在同一提交中。

每个工作包保持可独立回退；缓存解析、第三方格式或后台刷新异常一律退化为 cache miss/下一级税率来源，不得阻断主 quote 和手动滑点交易。
开发事件日志应记录 tax evidence 模式、cache fresh/stale/miss、in-flight 合并、Handler/第三方/手动优先级分支和专用 tax quote 调用次数；不新增生产 UI 来源展示，生产构建继续通过 dev log 清理门禁。

## 预计影响文件

- `src/ecosystems/evm/domains/handler/handler-tax.ts`
- `src/ecosystems/evm/domains/handler/handler-tax-rules.ts`
- `src/ecosystems/evm/domains/handler/handler-tax-route-pair.ts`
- `src/ecosystems/evm/domains/handler/handler-tax-route-cache.ts`
- `src/ecosystems/evm/domains/handler/handler-tax-result-cache.ts`（新增）
- `src/ecosystems/evm/domains/risk/risk-tax.ts`（新增）
- `src/ecosystems/evm/domains/risk/token-risk.ts`
- `src/ecosystems/evm/features/swap/page/handler-tax-runtime.ts`
- `src/ecosystems/evm/features/swap/page/use-handler-tax-effect.ts`
- `src/ecosystems/evm/features/swap/page/auto-slippage.ts`
- `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- `src/ecosystems/evm/EvmShell.tsx`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- `src/shared/hooks/useLazyComponent.ts`（仅在预加载 promise 需要共享时修改）
- `src/shared/token-ranking/**`、`src/shared/components/swap/SwapBanner.tsx`
- `scripts/measure-first-screen.mjs`
- `docs/project-rules.md`、`docs/project-status.md`、`docs/completed-work.md`、`docs/routefi-onchain-integration.md`、`docs/performance-budget.md`
- 对应 unit、SwapPage 集成测试、文档和性能门禁

## 验收标准

- POWER 的 Infinity 路线不进入前端反转，使用 `independent-route` Handler 实测并得到非 unavailable 结果。
- V2/V3 仍只接受严格成对路线；故意破坏 adapterData、routeHash 或池连续性时不会进入 internal fallback。
- 不同 buy/sell routeHash 的税率不会互相命中；fresh、stale、负缓存和 LRU 边界均有单元测试。
- 缓存测试覆盖 effective account 隔离、0 税、in-flight 合并、stale 后台刷新、刷新失败保留、hard expiry、切链/config 清理和 token 快速切换时的竞态取消。
- Handler 可用时完全忽略第三方税率；Handler 不可用时正确计算 GoPlus/Honeypot 平均值并参与 `税率 + 1%` 自动滑点；测试覆盖 fraction/percent 归一化、向上取整、单来源、0 税、非法范围和 Honeypot 模拟失败；两者都不可用时恢复手动滑点。
- 兼容交易 quote 时复用结果或 route，调用次数测试证明没有重复 tax quote；Exact Output、金额、方向、feeMode、配置、slippage 或 quote key 不一致时不会错误复用 expected amount。
- 页面测试确认第三方候补不会新增税率来源/差异 UI，现有风险弹窗行为不变；主 quote 不等待测税、风险请求或后台缓存刷新。
- 自动滑点异步升级测试确认旧 executable quote 会失效，手动 → 第三方 → Handler 每个有效变化最多触发一次新询价，税缓存命中不会造成 quote 刷新循环。
- `pnpm run check` 与 `pnpm run check:full` 通过；Control Chrome 验证 Swap、自动滑点、币对切换和缓存恢复无控制台错误。
- 完成实现时把 `project-rules.md` 的“已确认但待实现”规则移入固定规则，并同步当前状态、专项文档、完成摘要和计划清理。
