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

## 工作包二：路径级测税缓存

### 缓存键

`paired-route` 成功结果至少按以下字段隔离：

```text
chainId
+ targetToken
+ simulationMode
+ buyRouteHash
+ sellRouteHash
+ handlerAddress/configVersion
+ sampleAmount/flags
```

`independent-route` 当前无法从 Handler 返回内部 sell routeHash，因此第一阶段使用：

```text
chainId + targetToken + independent-route + 当前 buyRouteHash + handlerAddress/configVersion
```

该模式只允许短缓存。若后续需要精确、较长的 V4 缓存，应升级 Handler 的模拟结果，使其返回实际 buy/sell routeHash。

### 生命周期

- `paired-route` 成功：60 秒 fresh，可参与自动滑点；5 分钟 stale，只用于立即恢复展示并后台刷新。
- `independent-route` 成功：30 秒 fresh，可参与自动滑点；2 分钟 stale，只用于展示并后台刷新。
- `failed/unavailable`：负缓存 10–15 秒，避免瞬时重复请求；不作为自动滑点税率。
- 缓存使用有界 LRU，每链建议最多 64 条；Handler 地址、配置版本、样本金额或 flags 变化必须自然生成新 key。
- stale 结果不得降低当前自动滑点；刷新完成前回到第三方税率或已保存的手动滑点。

## 工作包三：第三方税率候补

### 归一化与平均值

- GoPlus 的 fraction 格式和 Honeypot 的 percent 格式先统一为 `0–10000` 的整数 bps，并拒绝非有限值、负值、超过 100% 或无法解析的值。
- 同一 token、同一方向两者都有有效税率时取算术平均值并向上取整到整数 bps；只有一个来源有效时直接使用该来源；两个来源都不可用时无第三方候补。
- 当前交易方向按 `tokenIn.sellTax + tokenOut.buyTax` 组合；反向展示按相反方向组合。common token 继续按 0 税处理。

### 优先级和自动滑点

1. 当前方向 Handler 实测税率非 `null` 时，只使用 Handler，不与第三方比较、平均或验证；`status='failed'` 但该方向已完成的部分结果仍按 Handler 实测处理。
2. Handler 当前方向税率为 `null` 或整体 `unavailable` 时，使用 GoPlus/Honeypot 的方向税率平均值。
3. Handler 和第三方都不可用时，保留自动偏好但临时使用已保存的手动滑点。
4. 第三方平均值允许参与自动滑点，沿用 `税率 + 1%` 和项目统一滑点上限。
5. 不新增“不同路径/数据源税率不一致”提示，不在 Swap UI 列出税率来源。

现有第三方风险缓存 TTL 保持 5 分钟；它与 Handler 路径级测税缓存独立，不能写入同一缓存命名空间。

## 工作包四：复用交易询价结果

按以下顺序减少测税专用调用：

1. 先查路径级 fresh 结果缓存；命中时不重新测税。
2. 检查当前 confirmed transaction quote 或 selection seed quote。对于 V2/V3 paired-route，只有 chain、方向、token、Exact Input、feeMode、配置版本、slippage 和 `0.001 BNB` 测税样本金额完全一致时，才可直接复用整份 quote。
3. V2/V3 金额不一致但方向和 route 兼容时，只复用 route 结构，并用 `quoteRouteExactInput` 按测税样本金额重新计算 expected amount；不得把不同金额的 `amountOut` 直接交给 Handler。
4. 当前交易为 token → base 时，可复用其 sell route 结构；Handler 仍按模拟买入后的实际 token 余额重新询价该固定 route。
5. confirmed/seed quote 已包含 Infinity/V4 时，可直接用于协议分类并跳过前端反向准备，但原始 `simulateTokenTaxes` 不接收外部 route，仍由 Handler 内部 `quoteBest`；不得把该 quote 伪装成 paired-route 输入。
6. 上述条件不成立时，才执行专用 tax buy quote、反向 hash/quote 或 V4-family internal fallback。

不得复用过期 quote、最终交易 calldata、`amountOutMin/maxAmountIn` 或与当前 quote key 不一致的结果。复用只减少 route discovery/quote 调用，不改变 fresh final quote 和提交门禁。

## 工作包五：首屏与 Swap 页面优化

1. P0：在 EVM runtime 确认且 `EvmShell` 加载后立即预取当前 Swap 路由，消除 `EvmShell → SwapPage` 请求瀑布；App 层仍不得静态 import EVM 页面。
2. P1：把榜单、Banner 等静态区域与高频 quote/price 状态拆成稳定子树；榜单数据在 Swap 主卡可交互后按可见性和 idle 条件加载。
3. P1：保持主 quote、USD price、测税准备失败隔离；quote 完成即更新可交易状态，不等待价格或测税。
4. P2：延续有界缓存、`batchSize=2/wait=0` 和真实移动端 DApp Browser 的 p50/p95 指标验收。

## 预计影响文件

- `src/ecosystems/evm/domains/handler/handler-tax.ts`
- `src/ecosystems/evm/domains/handler/handler-tax-rules.ts`
- `src/ecosystems/evm/domains/handler/handler-tax-route-pair.ts`
- `src/ecosystems/evm/domains/handler/handler-tax-route-cache.ts`
- `src/ecosystems/evm/features/swap/page/handler-tax-runtime.ts`
- `src/ecosystems/evm/features/swap/page/use-handler-tax-effect.ts`
- `src/ecosystems/evm/features/swap/page/auto-slippage.ts`
- `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- `src/ecosystems/evm/EvmShell.tsx`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- 对应 unit、SwapPage 集成测试、文档和性能门禁

## 验收标准

- POWER 的 Infinity 路线不进入前端反转，使用 `independent-route` Handler 实测并得到非 unavailable 结果。
- V2/V3 仍只接受严格成对路线；故意破坏 adapterData、routeHash 或池连续性时不会进入 internal fallback。
- 不同 buy/sell routeHash 的税率不会互相命中；fresh、stale、负缓存和 LRU 边界均有单元测试。
- Handler 可用时完全忽略第三方税率；Handler 不可用时正确计算 GoPlus/Honeypot 平均值并参与 `税率 + 1%` 自动滑点；两者都不可用时恢复手动滑点。
- 兼容交易 quote 时复用结果或 route，调用次数测试证明没有重复 tax quote；金额或配置不一致时不会错误复用 expected amount。
- `pnpm run check` 与 `pnpm run check:full` 通过；Control Chrome 验证 Swap、自动滑点、币对切换和缓存恢复无控制台错误。
- 完成实现时同步更新 `project-rules.md`，用本计划已确认的 V4-family fallback 和第三方候补规则替换当前“任何无法反转均 unavailable”的旧边界。
