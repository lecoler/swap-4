# MomoSwap Frontend Quote Performance Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 优化 MomoSwap 输入金额后的前端询价体感，让热路径报价接近 lvswap 的快速反馈，同时不牺牲交易安全和最终报价准确性。

**Architecture:** 前端保持静态 SPA 架构，不引入重型 UI 或状态管理框架。优化重点放在报价请求链路：缩短输入等待、真正取消旧请求、增加短 TTL 报价缓存、保留清晰的加载状态，并确保旧报价不能用于提交交易。RouteFi 后端仍是路线、签名报价、calldata 和滑点保护的唯一权威。

**Tech Stack:** Vite, Preact, TypeScript, viem, Vitest, Playwright, plain CSS。

---

## 背景与问题

当前输入金额后的询价链路存在这些前端侧问题：

- `src/ui/SwapPage.tsx` 中使用固定 `450ms` debounce，用户输入后至少等待 450ms 才会请求 `/v1/swap-preview`。
- 输入变化时只通过 `cancelled` 忽略旧响应，没有真正 abort 已发出的 fetch 请求。
- 输入变化会清空 `preview` / `finalQuote`，页面容易表现为“空白等待”，体感比保留上次结果并刷新更慢。
- 相同交易意图重复输入时没有前端短缓存，每次都走后端。
- 缺少前端报价耗时指标，无法区分是 debounce、网络、后端计算还是 UI 渲染导致慢。

实测后端 1 BNB -> USDT：

| 请求 | 后端耗时 |
|---|---:|
| 冷路径 | 约 2181ms |
| 热路径 | 约 250ms |

因此前端优化目标是：热路径体感从约 `450ms + 250ms` 降到 `150-250ms + 250ms`，并让 loading 更早、更稳定。

## V1.1 前端优化范围

### 必做

- 报价请求支持 `AbortController`。
- debounce 从固定 450ms 改为 200ms 左右，并预留配置常量。
- 输入变化时立即显示轻量 loading，不阻塞用户继续输入。
- 旧请求被取消后不显示错误。
- 同一交易意图增加 1-3 秒内存缓存，命中时立即回显，同时后台刷新。
- 保留上一次可用报价用于详情展示，但禁止使用过期/不匹配报价提交交易。
- USD 价格和 GoPlus 风险请求继续独立执行，不阻塞 RouteFi 报价。
- 补充单元测试和 E2E 延迟场景测试。

### 不做

- 不改后端 RouteFi 报价算法。
- 不在前端自行计算池子价格或 calldata。
- 不引入 Redux、React Query、wagmi、WalletConnect 等新依赖。
- 不把预览报价当成最终可提交交易。

## 性能目标

| 指标 | 目标 |
|---|---:|
| 输入后 loading 出现 | `< 100ms` |
| debounce 等待 | `180-220ms` |
| 热路径报价体感 | `< 600ms` |
| 缓存命中报价回显 | `< 100ms` |
| 旧请求取消 | 输入变化后旧请求应 abort |
| Main JS gzip 增量 | `< 3KB` |

---

## Task 1: 增加报价耗时观测

**Files:**

- Create: `src/swap/quote-timing.ts`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/quote-timing.test.ts`

**Step 1: 写失败测试**

创建 `src/tests/quote-timing.test.ts`，覆盖：

- `startQuoteTiming()` 返回开始时间。
- `finishQuoteTiming()` 计算耗时。
- 未开启调试时不输出 console。

**Step 2: 实现计时工具**

创建 `src/swap/quote-timing.ts`：

- 导出 `startQuoteTiming(label: string)`。
- 导出 `finishQuoteTiming(mark, extra?)`。
- 仅在 `import.meta.env.DEV` 或 `VITE_DEBUG_QUOTE_TIMING=true` 时输出 `console.debug`。
- 新增代码注释使用简体中文，说明该工具仅用于开发诊断，不参与交易逻辑。

**Step 3: 接入 SwapPage**

在 `src/ui/SwapPage.tsx` 的 preview 请求前后记录：

- `debounceMs`
- `apiMs`
- `chainId`
- `quoteSide`
- `tokenIn/tokenOut`
- `cacheStatus`，后续 Task 接入

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/quote-timing.test.ts
npm run check
```

Expected:

- 新测试通过。
- 构建通过。
- 生产构建不会输出调试日志。

**Step 5: Commit**

```bash
git add src/swap/quote-timing.ts src/tests/quote-timing.test.ts src/ui/SwapPage.tsx
git commit -m "chore: add quote timing diagnostics"
```

---

## Task 2: RouteFiClient 支持 AbortController

**Files:**

- Modify: `src/routefi/client.ts`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/routefi-client.test.ts`

**Step 1: 写失败测试**

在 `src/tests/routefi-client.test.ts` 增加：

- `previewSwap(request, { signal })` 会把 `signal` 传给 fetch。
- abort 后抛出的 `AbortError` 不会被转换成普通 RouteFi 后端错误。

**Step 2: 修改类型与客户端**

在 `src/routefi/client.ts` 增加轻量请求选项：

```ts
interface RouteFiRequestOptions {
  signal?: AbortSignal;
}
```

改造：

- `previewSwap(request, options?)`
- `getSignedMultihopQuote(request, options?)`
- `post(path, body, options?)`
- `request(path, init)` 保持集中处理。

**Step 3: SwapPage 真正取消旧请求**

在 `src/ui/SwapPage.tsx` 的 preview effect 中：

- 每次新输入创建新的 `AbortController`。
- cleanup 时调用 `controller.abort()`。
- catch 中识别 `AbortError`，直接 return，不显示错误。
- 保留“旧响应不覆盖 UI”的防线。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/routefi-client.test.ts
npm run check
```

Expected:

- routefi client 测试通过。
- 快速输入时旧请求被 abort。
- abort 不显示错误横幅。

**Step 5: Commit**

```bash
git add src/routefi/client.ts src/ui/SwapPage.tsx src/tests/routefi-client.test.ts
git commit -m "feat: support abortable quote requests"
```

---

## Task 3: 缩短 debounce 并做输入状态保护

**Files:**

- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/ui/SwapPanel.tsx`
- Modify: `src/ui/AmountBox.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 写失败测试**

创建或扩展 `src/tests/swap-page.test.tsx`：

- 使用 fake timers 验证输入后约 200ms 才请求 preview。
- 输入未完成或金额非法时不请求后端。
- 用户编辑支付框时，只更新接收框报价。
- 用户编辑接收框时，只更新支付框报价。

**Step 2: 提取常量**

在 `src/ui/SwapPage.tsx` 顶部增加：

```ts
const QUOTE_DEBOUNCE_MS = 200;
```

如需更稳妥，可根据输入长度自适应：

- 首字符：`250ms`
- 后续输入：`180ms`
- 粘贴完整金额：`120ms`

V1.1 建议先用固定 `200ms`，减少复杂度。

**Step 3: loading 更早出现**

输入变化时立即设置一个轻量状态：

- 保留 `previewLoading` 作为“正在获取新报价”。
- 不等待 debounce 结束才显示 loading。
- 禁止在 loading 期间提交旧 final quote。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/swap-page.test.tsx
npm run check
```

Expected:

- debounce 相关测试通过。
- UI 不再固定等待 450ms。

**Step 5: Commit**

```bash
git add src/ui/SwapPage.tsx src/ui/SwapPanel.tsx src/ui/AmountBox.tsx src/tests/swap-page.test.tsx
git commit -m "feat: reduce quote debounce latency"
```

---

## Task 4: 增加短 TTL 报价缓存

**Files:**

- Create: `src/swap/quote-cache.ts`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/quote-cache.test.ts`

**Step 1: 写失败测试**

创建 `src/tests/quote-cache.test.ts`：

- 相同 key 在 TTL 内命中。
- 不同金额、不同行情方向、不同滑点、不同 token 不命中。
- TTL 超时后不命中。
- cache 不存储 final quote 和 calldata。

**Step 2: 实现 quote-cache**

`src/swap/quote-cache.ts` 负责：

- `buildQuoteCacheKey(input)`
- `getCachedPreview(key)`
- `setCachedPreview(key, preview)`
- `clearQuoteCache()`

建议 TTL：

```ts
const QUOTE_CACHE_TTL_MS = 2500;
```

缓存 key 必须包含：

- `chainId`
- `tokenIn`
- `tokenOut`
- `quoteSide`
- `amountIn` 或 `amountOut`
- `slippageBps`
- `feeMode`
- `feeConfigVersion`

**Step 3: SwapPage 接入缓存**

流程：

1. 构造 preview request。
2. 查 cache。
3. 命中时立即 `setPreview(cached.preview)` 并回填对应金额。
4. 同时继续后台请求 RouteFi 获取最新 preview。
5. 新 preview 成功后更新 cache。
6. 新 preview 失败时，如果已有缓存，则保留缓存展示并显示轻量错误，不允许提交旧 final quote。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/quote-cache.test.ts
npm run check
```

Expected:

- 缓存命中时 UI 几乎立即回显。
- 缓存不会跨 token、金额、滑点误用。

**Step 5: Commit**

```bash
git add src/swap/quote-cache.ts src/ui/SwapPage.tsx src/tests/quote-cache.test.ts
git commit -m "feat: add short lived preview quote cache"
```

---

## Task 5: 区分“可展示报价”和“可提交报价”

**Files:**

- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/ui/QuoteDetails.tsx`
- Modify: `src/ui/SwapPanel.tsx`
- Test: `src/tests/swap-page.test.tsx`
- Test: `e2e/swap-exact-input.spec.ts`

**Step 1: 写失败测试**

覆盖：

- 新输入产生后，旧 final quote 被清空。
- 旧 preview 可以短暂展示，但 submit 按钮不能使用旧 final quote。
- 新 preview 成功后才允许继续获取 final quote。

**Step 2: 增加 quote freshness 状态**

在 `SwapPage` 中增加：

- `quoteIntentKey`
- `activePreviewKey`
- `isPreviewStale`

规则：

- `activePreviewKey === quoteIntentKey` 才是当前可用 preview。
- `finalQuote` 必须绑定当前 `quoteIntentKey`。
- stale preview 只能展示，不能提交。

**Step 3: UI 呈现**

在 `QuoteDetails` 中：

- 当前报价：正常显示。
- 旧报价刷新中：显示“报价刷新中”小状态。
- 不展示后端内部 warnings。

在 `SwapPanel` 中：

- `previewLoading` 时按钮显示“获取报价中”。
- stale preview 存在时仍禁用提交。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/swap-page.test.tsx
npm run test:e2e -- e2e/swap-exact-input.spec.ts
npm run check
```

Expected:

- 旧报价不会被误提交。
- 用户看到持续反馈，不是空白等待。

**Step 5: Commit**

```bash
git add src/ui/SwapPage.tsx src/ui/QuoteDetails.tsx src/ui/SwapPanel.tsx src/tests/swap-page.test.tsx e2e/swap-exact-input.spec.ts
git commit -m "feat: separate displayed and executable quotes"
```

---

## Task 6: USD 和风险请求缓存

**Files:**

- Create: `src/market/price-cache.ts`
- Create: `src/risk/risk-cache.ts`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/market-prices.test.ts`
- Test: `src/tests/token-risk.test.ts`

**Step 1: 写失败测试**

覆盖：

- GeckoTerminal 相同 token 价格 60 秒内复用。
- GoPlus 相同 token 风险 5 分钟内复用。
- 第三方失败不阻塞 RouteFi preview。

**Step 2: 实现缓存**

建议 TTL：

- USD 价格：`60s`
- GoPlus 风险：`300s`

缓存仅存内存，不写 localStorage。

**Step 3: 接入 SwapPage**

保持现有原则：

- RouteFi preview 是主链路。
- GeckoTerminal / GoPlus 是详情能力。
- 第三方失败只展示 `--` 或“风险不可用”，不影响报价。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/market-prices.test.ts src/tests/token-risk.test.ts
npm run check
```

Expected:

- 第三方请求减少。
- 主报价链路不被第三方拖慢。

**Step 5: Commit**

```bash
git add src/market/price-cache.ts src/risk/risk-cache.ts src/ui/SwapPage.tsx src/tests/market-prices.test.ts src/tests/token-risk.test.ts
git commit -m "feat: cache market and risk lookups"
```

---

## Task 7: E2E 延迟场景和性能预算

**Files:**

- Modify: `e2e/mocks/routefi.ts`
- Create: `e2e/quote-performance.spec.ts`
- Modify: `docs/performance-budget.md`
- Modify: `docs/v1-validation-report.md`

**Step 1: 增加 mock 延迟能力**

在 `e2e/mocks/routefi.ts` 增加参数：

- `previewDelayMs`
- `finalDelayMs`

默认保持现有行为。

**Step 2: 新增 E2E**

`e2e/quote-performance.spec.ts` 覆盖：

- preview 延迟 800ms 时，输入后页面 100ms 内出现 loading。
- 快速连续输入时，最终只展示最后一次输入的报价。
- 后端返回旧请求结果时不会覆盖最新 UI。
- 旧内部 warning 不展示。

**Step 3: 更新性能预算文档**

`docs/performance-budget.md` 增加：

- `QUOTE_DEBOUNCE_MS = 200`
- 缓存 TTL
- Main JS gzip 增量限制
- E2E 延迟场景说明

**Step 4: 全量验证**

Run:

```bash
npm run check
npm run test:e2e
```

Expected:

- Unit 全部通过。
- E2E 全部通过。
- build 成功。
- Main JS gzip 增量 `< 3KB`。

**Step 5: Commit**

```bash
git add e2e/mocks/routefi.ts e2e/quote-performance.spec.ts docs/performance-budget.md docs/v1-validation-report.md
git commit -m "test: cover quote performance behavior"
```

---

## 审查清单

架构师检查：

- 静态部署模式不变。
- RouteFi 后端仍是报价和交易参数权威。
- preview/final quote 生命周期清晰。

工程师检查：

- 快速输入不会产生 UI 乱序。
- abort 后不显示错误。
- 缓存 key 不会跨金额、代币、链、滑点误用。
- final quote 不会复用旧 preview。

审查者检查：

- 没有把后端内部 warnings 暴露给用户。
- 没有把 preview quote 当成可提交交易。
- 没有新增 localStorage 存储敏感数据。
- 新增代码中复杂逻辑有简体中文注释。

优化器检查：

- debounce 降至 200ms 左右。
- 重复询价命中短缓存。
- 第三方价格/风险请求不阻塞主报价。
- Main JS gzip 增量小于 3KB。

## 验收标准

- 用户输入 1 BNB -> USDT 后，100ms 内看到报价加载状态。
- 后端热路径约 250ms 时，整体体感应接近 450-600ms。
- 连续快速输入时，最终 UI 只展示最后一次输入对应的报价。
- 重复同一交易意图时，缓存报价可立即回显。
- 旧 final quote 永远不能用于新输入提交。
- `npm run check` 通过。
- `npm run test:e2e` 通过。

## 需要后端配合的后续优化

这些不是本计划的前端必做项，但会进一步接近 lvswap：

- 后端预热热门交易对：BNB/USDT、ETH/USDT、主推代币/USDT。
- 后端返回 `serverTiming` 或 `debugTiming`，区分 RPC、路由探索、feeBps、缓存命中耗时。
- 增加 fast quote 模式：先返回最快安全路线，后台探索更优路线。
- 后端对 `swap-preview` 做短缓存和请求合并。
- 生产环境同源反代 `/api`，减少 CORS/预检影响。

## 推荐执行顺序

1. Task 1：先加耗时观测。
2. Task 2：支持 abort，降低后端无效压力。
3. Task 3：缩短 debounce，最快改善体感。
4. Task 4：增加短缓存，优化重复输入和切换。
5. Task 5：严格区分展示报价和可提交报价。
6. Task 6：缓存第三方 USD/风险请求。
7. Task 7：补齐 E2E 和性能预算。

每个 Task 单独提交，方便回滚和定位性能变化。
