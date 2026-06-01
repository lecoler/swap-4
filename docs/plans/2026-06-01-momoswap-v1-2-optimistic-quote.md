# MomoSwap V1.2 Optimistic Quote Upgrade Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 MomoSwap 的输入报价体验接近 lvswap：输入金额后立即用本地估算显示结果，后台再获取真实报价并替换，避免用户感知到“清空等待”。

**Architecture:** V1.2 在现有 RouteFi 安全报价链路前增加一层“展示用估算报价”。前端维护最近一次确认报价和种子预询价结果，用它们计算本地估算值；真实 `/v1/swap-preview` 仍在后台确认，最终交易仍必须走 RouteFi preview + signed quote，估算值永远不能直接用于交易提交。

**Tech Stack:** Vite, Preact, TypeScript, viem, Vitest, Playwright, plain CSS。

---

## 背景

V1.1 已完成：

- preview debounce 降到 `200ms`。
- 旧 preview 请求支持 `AbortController`。
- preview、USD、风险数据都有内存缓存。
- 缓存/旧报价不能直接交易。

但用户仍然能感知慢，原因是当前输入新金额时偏保守：

- 另一侧金额会被清空。
- 等待后端 preview 回来才显示新结果。
- 后端冷路径可能 `1s+`，热路径也有约 `250ms`。

lvswap 的体感更快，核心是：

- 选择代币后先后台预询价。
- 输入时先用已有报价在本地估算。
- 后台真实报价回来后再替换。
- 加载只出现在输入框局部，不让页面进入“空白等待”。

V1.2 的目标就是实现这套体验，但保持 MomoSwap 的安全交易边界。

## 设计原则

### 必须遵守

- 本地估算值只用于展示。
- 本地估算值不能用于 `amountOutMin`。
- 本地估算值不能用于 final quote。
- 用户点击 Swap 时必须确认当前输入已有最新 RouteFi preview。
- 如果没有最新 preview，则先刷新真实 preview，再继续 signed quote。
- 低流动性、高风险、价格影响过大的场景，要显示“估算中/报价更新中”，不能伪装成确认报价。
- 后台确认报价不能让主按钮进入 loading，也不能把输入框数值变暗。
- 用户输入期间的本地估算应像正常报价一样展示，避免暴露“正在等接口”的体感。
- 只有用户主动点击 Swap 后，按钮才允许进入交易准备 loading。

### 不做

- 不在前端自行构造交易 calldata。
- 不在前端直接查池子储备来替代 RouteFi。
- 不引入新状态管理框架。
- 不改当前静态部署模式。

---

## V1.2 功能清单

| 功能 | 说明 | 必做 |
|---|---|---|
| 种子预询价 | 选择代币后后台请求一个 seed amount | 是 |
| 本地估算 | 用户输入时立即按最近确认 rate 估算另一侧金额 | 是 |
| 局部 loading | 只在金额框显示小 loading，不清空结果 | 是 |
| 后台确认 | debounce 后调用真实 `/v1/swap-preview` | 是 |
| 确认替换 | 真实报价回来后替换估算值 | 是 |
| 估算状态 | 区分 estimated / confirming / confirmed | 是 |
| 交易保护 | estimated 不能直接提交交易 | 是 |
| 静默后台确认 | 后台 preview 不改变主按钮文案/禁用态 | 是 |
| 多档预询价 | 0.1 / 1 / 5 等多档插值 | 建议 V1.2 后半段做 |
| fast quote 接口 | 后端轻量接口 | 后续后端配合 |

## 目标指标

| 指标 | 目标 |
|---|---:|
| 输入后另一侧金额变化 | `<50ms` |
| 用户输入期间主按钮 loading | 不出现 |
| estimated 输入框变暗 | 不允许 |
| 后端确认报价替换 | `300-800ms` |
| 无 seed 时首次确认报价 | 不低于 V1.1 |
| 估算值误差正常交易对 | `<1%` 优先 |
| estimated 报价提交交易 | 禁止 |

---

## Task 1: 定义报价显示状态模型

**Files:**

- Create: `src/swap/quote-display.ts`
- Test: `src/tests/quote-display.test.ts`

**Step 1: 写失败测试**

覆盖：

- `idle`：没有报价。
- `estimated`：本地估算展示。
- `confirming`：已有估算，后台确认中。
- `confirmed`：真实 RouteFi preview 已匹配当前输入。
- `stale`：旧报价，仅展示。
- `error`：真实报价失败。

**Step 2: 实现类型**

`src/swap/quote-display.ts`：

```ts
export type QuoteDisplayMode =
  | 'idle'
  | 'estimated'
  | 'confirming'
  | 'confirmed'
  | 'stale'
  | 'error';

export interface QuoteDisplayState {
  mode: QuoteDisplayMode;
  message?: string;
  canSubmit: boolean;
  showInputSpinner: boolean;
}
```

新增辅助函数：

```ts
export function deriveQuoteDisplayState(input: {
  hasActiveAmount: boolean;
  hasPreview: boolean;
  hasEstimate: boolean;
  isPreviewExecutable: boolean;
  isLoading: boolean;
  hasError: boolean;
}): QuoteDisplayState
```

**Step 3: 验证**

Run:

```bash
npm run test:unit -- src/tests/quote-display.test.ts
npm run check
```

**Step 4: Commit**

```bash
git add src/swap/quote-display.ts src/tests/quote-display.test.ts
git commit -m "feat: add quote display state model"
```

---

## Task 2: 增加本地估算模块

**Files:**

- Create: `src/swap/quote-estimate.ts`
- Test: `src/tests/quote-estimate.test.ts`

**Step 1: 写失败测试**

覆盖：

- EXACT_INPUT：用 `amountOut / amountIn` 推算接收值。
- EXACT_OUTPUT：用 `amountIn / amountOut` 推算支付值。
- decimals 不同的 token 能正确换算。
- 没有确认报价时返回 `undefined`。
- 估算值不会带入 `amountOutMin`。

**Step 2: 实现 QuoteRate**

```ts
export interface QuoteRate {
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  amountInUnits: string;
  amountOutUnits: string;
  updatedAt: number;
  source: 'seed' | 'confirmed';
}
```

**Step 3: 实现估算函数**

```ts
export function buildQuoteRate(...)
export function estimateAmountOut(...)
export function estimateAmountIn(...)
export function isQuoteRateUsable(...)
```

TTL 建议：

```ts
const QUOTE_RATE_TTL_MS = 30_000;
```

代码注释要求：

- 说明本地估算只用于 UI 展示。
- 说明最终交易必须依赖 RouteFi confirmed preview。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/quote-estimate.test.ts
npm run check
```

**Step 5: Commit**

```bash
git add src/swap/quote-estimate.ts src/tests/quote-estimate.test.ts
git commit -m "feat: add local quote estimation"
```

---

## Task 3: 增加 seed amount 策略

**Files:**

- Create: `src/swap/seed-amount.ts`
- Test: `src/tests/seed-amount.test.ts`

**Step 1: 写失败测试**

覆盖：

- 原生币 BNB/ETH/OKB 默认 seed 为 `0.1`。
- 稳定币 USDT/USDC 默认 seed 为 `100`。
- 其他 token 默认 seed 为 `1`。
- seed amount 会按 decimals 转成 units。

**Step 2: 实现 seed 规则**

```ts
export function resolveSeedAmount(token: Token): string
export function resolveSeedAmountUnits(token: Token): string
```

初版规则：

| Token 类型 | seed |
|---|---:|
| BNB / ETH / OKB | `0.1` |
| USDT / USDC / DAI | `100` |
| 其他 | `1` |

**Step 3: 验证**

Run:

```bash
npm run test:unit -- src/tests/seed-amount.test.ts
npm run check
```

**Step 4: Commit**

```bash
git add src/swap/seed-amount.ts src/tests/seed-amount.test.ts
git commit -m "feat: add seed quote amount strategy"
```

---

## Task 4: 选择代币后后台预询价

**Files:**

- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/swap/quote-estimate.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 写失败测试**

覆盖：

- tokenIn/tokenOut 选择完成后，如果当前没有输入金额，会后台请求 seed preview。
- seed preview 成功后保存 `QuoteRate`。
- seed preview 不修改输入框金额。
- seed preview 失败不显示错误横幅。
- seed preview 被 token 切换取消。

**Step 2: 接入 seed preview**

在 `SwapPage` 增加状态：

```ts
const [quoteRate, setQuoteRate] = useState<QuoteRate>();
const [seedLoading, setSeedLoading] = useState(false);
```

新增 effect：

- 依赖 `chainId/tokenIn/tokenOut/slippageBps`。
- 没有有效输入金额时才做 seed。
- 使用 `AbortController`。
- 调用现有 `routeFi.previewSwap`。
- 成功后用 `buildQuoteRate` 保存。
- 失败静默处理。

**Step 3: 防止请求风暴**

规则：

- 同一 token pair 30 秒内只 seed 一次。
- seed 请求不能和用户主动 preview 抢状态。
- seed 请求不能设置 `status='error'`。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/swap-page.test.tsx
npm run check
```

**Step 5: Commit**

```bash
git add src/ui/SwapPage.tsx src/swap/quote-estimate.ts src/tests/swap-page.test.tsx
git commit -m "feat: prefetch seed quotes after token selection"
```

---

## Task 5: 输入时立即本地估算

**Files:**

- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/ui/SwapPanel.tsx`
- Modify: `src/ui/AmountBox.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 写失败测试**

覆盖：

- 已有 `QuoteRate` 时，用户输入支付金额，接收框 `<50ms` 内出现估算值。
- 已有 `QuoteRate` 时，用户输入接收金额，支付框 `<50ms` 内出现估算值。
- 本地估算不会调用 RouteFi。
- debounce 到期后才调用真实 preview。
- 真实 preview 回来后替换估算值。

**Step 2: 修改输入逻辑**

当前逻辑会清空另一侧金额。V1.2 改为：

- 如果有可用 `quoteRate`：立即估算另一侧金额。
- 如果没有可用 `quoteRate`：保留现有 loading 行为。
- 当前值标记为 `estimated`。

**Step 3: 接入静默后台确认**

`AmountBox` 增加 props：

```ts
backgroundConfirming?: boolean;
```

UI：

- 本地估算值正常显示，不变灰、不降透明度。
- 后台确认不改变主按钮文案，不禁用主按钮。
- 如需提示，只允许在非主路径区域显示极轻量状态，例如交易明细中的“报价确认中”。
- 用户主动点击 Swap 后，才可以显示按钮 loading。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/swap-page.test.tsx
npm run check
```

**Step 5: Commit**

```bash
git add src/ui/SwapPage.tsx src/ui/SwapPanel.tsx src/ui/AmountBox.tsx src/tests/swap-page.test.tsx
git commit -m "feat: show instant local quote estimates"
```

---

## Task 6: 后台真实报价确认与替换

**Files:**

- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/ui/QuoteDetails.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 写失败测试**

覆盖：

- estimated 状态点击 Swap 不直接提交交易。
- estimated 状态点击 Swap 会先刷新真实 preview。
- confirming 状态不能直接使用旧 final quote。
- confirmed preview 返回后，`QuoteRate` 更新为 confirmed。
- confirmed preview 匹配当前 input key 后，才允许提交。
- 后端失败时保留估算值并显示轻量错误，不清空 UI。

**Step 2: 更新 quote key 逻辑**

保留 V1.1 的安全边界：

- `currentQuoteKey`
- `previewKey`
- `executablePreviewKey`

新增：

- `estimatedQuoteKey`
- `quoteDisplayState`

规则：

- `estimatedQuoteKey === currentQuoteKey` 只能展示。
- `executablePreviewKey === currentQuoteKey` 才能交易。
- 任何 input/token/slippage 变化都清空 `finalQuote`。
- 主按钮不再依赖后台 `previewLoading` 禁用。
- submit 逻辑如果发现当前 preview 未确认，应先同步刷新最新 preview，再继续 signed quote。

**Step 3: QuoteDetails 展示**

增加状态文案：

| 状态 | 文案 |
|---|---|
| estimated | 可选，不建议在主输入区展示 |
| confirming | 可选，只放交易明细，不影响主按钮 |
| confirmed | 不显示额外提示 |
| stale | `报价刷新中，等待最新报价后才可交易` |

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/swap-page.test.tsx
npm run check
```

**Step 5: Commit**

```bash
git add src/ui/SwapPage.tsx src/ui/QuoteDetails.tsx src/tests/swap-page.test.tsx
git commit -m "feat: confirm optimistic quotes safely"
```

---

## Task 7: 增加多档 seed quote

**Files:**

- Modify: `src/swap/seed-amount.ts`
- Modify: `src/swap/quote-estimate.ts`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/seed-amount.test.ts`
- Test: `src/tests/quote-estimate.test.ts`

**Step 1: 写失败测试**

覆盖：

- 原生币返回 `[0.1, 1, 5]` 档位。
- 稳定币返回 `[100, 1000, 5000]` 档位。
- 输入金额选择最近档位的 QuoteRate。
- 超大金额不盲目使用小额档位，显示“等待确认报价”。

**Step 2: 实现多档策略**

```ts
export function resolveSeedAmounts(token: Token): string[]
export function pickNearestQuoteRate(amountUnits: string, rates: QuoteRate[]): QuoteRate | undefined
```

**Step 3: 限制请求量**

V1.2 初版建议：

- 默认只请求第一档。
- 用户首次输入后，再后台补第二档。
- 不一次性并发打三档，避免后端 429。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/seed-amount.test.ts src/tests/quote-estimate.test.ts
npm run check
```

**Step 5: Commit**

```bash
git add src/swap/seed-amount.ts src/swap/quote-estimate.ts src/ui/SwapPage.tsx src/tests/seed-amount.test.ts src/tests/quote-estimate.test.ts
git commit -m "feat: support bucketed seed quote estimates"
```

---

## Task 8: E2E 覆盖 lvswap 风格体验

**Files:**

- Modify: `e2e/mocks/routefi.ts`
- Create: `e2e/optimistic-quote.spec.ts`
- Modify: `docs/performance-budget.md`
- Modify: `docs/v1-validation-report.md`

**Step 1: 增加 mock 能力**

`mockRouteFi` 支持：

- seed quote 返回。
- preview 延迟。
- 不同 amount 返回不同 output。

**Step 2: 新增 E2E**

覆盖：

- 页面加载并选择代币后，后台触发 seed quote。
- 用户输入金额后，接收框立即出现估算值。
- preview 延迟 `800ms` 时，估算值不被清空。
- preview 延迟 `800ms` 时，主按钮仍显示 `Swap`，不能显示 `获取报价中`。
- estimated 输入框不能变暗。
- preview 返回后，真实值替换估算值。
- estimated 状态下点击 Swap，会先自动刷新真实 preview，再继续 signed quote，不直接提交 estimated quote。

**Step 3: 验证**

Run:

```bash
npm run check
npm run test:e2e
```

**Step 4: Commit**

```bash
git add e2e/mocks/routefi.ts e2e/optimistic-quote.spec.ts docs/performance-budget.md docs/v1-validation-report.md
git commit -m "test: cover optimistic quote experience"
```

---

## Task 9: 最终审查与验收

**Files:**

- Review only.

**Step 1: 静态审查**

检查：

- 本地估算值没有进入 `buildFinalQuoteRequest`。
- estimated / confirming 状态不能直接提交 final quote。
- 后台 preview loading 没有改变主按钮文案。
- estimated 输入框没有变暗样式。
- seed 请求失败不会展示严重错误。
- 输入变化不会复用旧 final quote。
- 没有重新展示后端内部 warnings。
- 新增复杂逻辑有简体中文注释。

**Step 2: 全量验证**

Run:

```bash
npm run check
npm run test:e2e
git status --short
```

Expected:

- Unit 全部通过。
- Build 通过。
- E2E 全部通过。
- Git 工作区干净。

**Step 3: Commit 或报告**

如果还有审查修正，单独提交：

```bash
git commit -m "fix: harden optimistic quote edge cases"
```

---

## 验收标准

| 场景 | 期望 |
|---|---|
| 选择 BNB/USDT 后不输入 | 后台自动 seed quote |
| 已有 seed quote 后输入 `1` | 接收框 `<50ms` 出现估算值 |
| 后端 preview 延迟 `800ms` | 估算值不清空，只显示局部 loading |
| 后端 preview 延迟 `800ms` | 主按钮仍显示 `Swap` |
| 本地估算显示 | 输入框字体颜色保持正常 |
| 后端 preview 返回 | 接收框替换为真实值 |
| estimated 状态点击 Swap | 先自动确认真实 preview，再继续交易 |
| confirmed 状态点击 Swap | 正常走 signed quote |
| 切换 token | 旧估算失效 |
| 清空输入 | 金额和报价状态清空 |
| 后端 preview 失败 | 保留估算值，但提示等待确认报价 |

## 风险与处理

| 风险 | 处理 |
|---|---|
| 本地估算和真实报价差距大 | 显示“报价已更新”，以真实 preview 为准 |
| 大额交易滑点非线性 | 使用多档 seed quote，超范围时不估算 |
| 后端 429 | seed 请求限频；用户输入只保留最后一次确认 |
| 高风险 token | 估算仍可展示，但交易前必须风险确认 |
| fee-on-transfer token | 降级为等待真实报价，不做强估算 |

## 推荐执行顺序

1. Task 1-2：先建立状态和估算数学模型。
2. Task 3-4：接入 seed quote。
3. Task 5-6：实现 lvswap 风格即时估算和后台确认。
4. Task 7：补多档估算，提升大额准确性。
5. Task 8-9：E2E、文档、审查。

V1.2 最小可发布范围是 Task 1-6 + Task 8-9。Task 7 可以根据后端限流情况决定是否同版本发布。
