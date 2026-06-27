# W 首屏加载后续优化实施计划

> **For Codex:** 执行本计划时按任务顺序推进；每个任务完成后先跑对应单测，再进入下一任务。不要为了兼容历史实现保留双路径，本项目尚未上线，除非用户明确要求，否则清理旧路径。

## 目标

基于 2026-06-27 首屏检查结果继续优化：

- 首屏本地冷启动当前无阻塞问题，但 `App` 主 chunk 为 `145.55KB gzip`，接近 `docs/performance-budget.md` 的 `150KB gzip` 预算。
- 首屏 3 秒内观察到 3 类 BSC RPC：`rpc-selection`、`idle-gas-preload`、`selection-orchestrator aggregate3`。
- 目标不是继续增加并发，而是把非首屏必需逻辑延后、把非首屏代码拆出主包，并用脚本固化验收数据。

## 验收指标

| 指标 | 当前基线 | 目标 |
| --- | ---: | ---: |
| `App-*.js` gzip | `145.55KB` | 优先降到 `<= 140KB`；如受 Preact/SwapPage 主逻辑限制，至少记录未达标原因 |
| 首屏 500ms 内 BSC RPC 请求 | 约 3 类请求同时靠前触发 | 无已连接钱包冷启动时仅保留必要 `rpc-selection`；`idle-gas-preload` 和 `selection-orchestrator` 延后到首屏稳定后 |
| 桌面首屏 heading visible | `~69ms` | 不回退超过 `+20ms` |
| 移动端首屏 | 无横向溢出 | 继续无横向溢出，CTA 在首屏可见 |
| 交易流程 | 已通过 RouteFi 输入金额场景 | RouteFi/native-wrap/FourMeme/Flap/OpenFour 关键单测继续通过 |

## 范围

本计划只处理首屏加载和主包拆分，不改变交易业务规则。

必须保留：

- `selection-orchestrator` 作为选币后的唯一总事件；
- RouteFi / native-wrap / FourMeme / Flap / OpenFour 现有 mode 判断和初始化语义；
- swap-refresh 的 1500ms aggregate3 刷新规则；
- allowance cache、approve 后乐观缓存、post-tx refresh；
- 现有 dev event 日志能力，新增优化也要补充必要日志。

明确不做：

- 不新增依赖；
- 不恢复 `selection-prewarm` 旧事件；
- 不新增历史兼容分支；
- 不把钱包交易、receipt polling、K 线、GoPlus HTTP 放进 Multicall3；
- 不为了压包体把首屏必需的 Swap 表单拆到用户可见的 loading 状态。

## 任务 1：固化首屏测量脚本

### 修改文件

- 新增：`scripts/measure-first-screen.mjs`
- 修改：`package.json`
- 修改：`docs/performance-budget.md`

### 实现方案

新增一个只依赖现有 Playwright 的脚本，默认访问 `http://127.0.0.1:4173/`，分别跑 desktop 和 mobile：

- 记录 `first-contentful-paint`、`domContentLoaded`、`load`、`heading visible`；
- 统计所有请求，区分 local asset、RPC、HTTP API；
- 记录 RPC 的发起时间、method、是否 Multicall3、是否 `aggregate3`；
- 输出 `.tmp/first-screen-load-latest.json`，并在控制台打印摘要；
- 脚本不自动启动 dev server，避免吞掉构建错误；执行前手动 `pnpm exec vite preview`。

`package.json` 增加：

```json
{
  "scripts": {
    "measure:first-screen": "node scripts/measure-first-screen.mjs"
  }
}
```

`docs/performance-budget.md` 增加“首屏测量方法”小节，明确：

```bash
pnpm run build
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

### 验证

```bash
pnpm run build
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

预期：脚本能输出和当前人工 Playwright 检查一致的首屏数据，后续优化可复测对比。

## 任务 2：为首屏 idle 任务增加最小延迟门槛

### 修改文件

- 修改：`src/shared/scheduler/global-refresh-scheduler.ts`
- 修改：`tests/unit/global-refresh-scheduler.test.ts`
- 修改：`docs/archive/temporary/temp-dev-event-timer-aggregate3.md`

### 实现方案

新增一个包装现有 `requestRefreshIdleCallback()` 的 helper，例如：

```ts
export function requestDelayedRefreshIdleCallback(
  callback: () => void,
  timeoutMs: number,
  fallbackDelayMs: number,
  minDelayMs: number,
  label = 'idle',
): () => void
```

执行规则：

- 同时等待“浏览器空闲”和“最小延迟”两个条件；
- 两个条件都满足后只执行一次 callback；
- cancel 时同时取消 idle callback 和 timer；
- dev event 记录：
  - `idle:delayed-scheduled`
  - `idle:delayed-ready`
  - `idle:delayed-run`
  - `idle:delayed-cancel`

保留 `requestRefreshIdleCallback()` 原语义，避免影响已经依赖它的非首屏任务。

### 单测补充

在 `tests/unit/global-refresh-scheduler.test.ts` 增加：

- `requestIdleCallback` 先触发但未到 `minDelayMs` 时不运行；
- `minDelayMs` 先到但 idle 未触发时不运行；
- 两者都满足后只运行一次；
- cancel 后不会运行；
- fallback timer 环境也能遵守 `minDelayMs`。

## 任务 3：延后首屏非必要 RPC

### 修改文件

- 修改：`src/features/swap/page/swap-page-constants.ts`
- 修改：`src/features/swap/page/swap-page-helpers.ts`
- 修改：`src/app/layout/AppShell.tsx`
- 修改：`tests/unit/swap-page-helpers.test.ts`
- 修改：`tests/unit/app-shell.test.tsx`

### 实现方案

新增常量：

```ts
export const FIRST_SCREEN_IDLE_MIN_DELAY_MS = 800;
```

调整 `scheduleSelectionOrchestratorIdle()`：

- 从直接调用 `requestRefreshIdleCallback()` 改为 `requestDelayedRefreshIdleCallback()`；
- 保持 `SEED_QUOTE_IDLE_TIMEOUT_MS = 1500`、`SEED_QUOTE_FALLBACK_DELAY_MS = 1000`；
- 增加最小延迟，避免首屏刚完成渲染时立即打 `selection-orchestrator aggregate3`。

调整 `AppShell` 的 `idle-gas-preload`：

- 同样改为 `requestDelayedRefreshIdleCallback()`；
- gas 价不是首屏渲染必要数据，延后不会影响 Swap 表单展示；
- 交易提交仍会在需要时读取 gas override，不依赖这个预热必须先完成。

### 关于 `startRpcSelection()`

`startRpcSelection()` 当前在 `AppShell` 首次 effect 中立即执行，用于选择 public read client endpoint。这里分两步处理：

1. 第一阶段不延后它，只先延后 gas preload 和 selection-orchestrator，减少风险；
2. 如果测量结果显示首屏仍被 RPC selection 影响，再追加第二阶段：
   - 无已保存钱包时延后 `startRpcSelection()` 到同一个 delayed idle；
   - 有已保存钱包或需要恢复钱包连接时保持立即执行，避免钱包状态恢复被推迟；
   - 该阶段执行前需要重新确认是否影响 `createPublicReadClient()` 默认 endpoint。

### 验证

```bash
pnpm test -- tests/unit/global-refresh-scheduler.test.ts tests/unit/swap-page-helpers.test.ts tests/unit/app-shell.test.tsx
pnpm run build
pnpm run measure:first-screen
```

预期：

- 无已连接钱包冷启动时，前 500ms 内不再出现 `idle-gas-preload` 和 `selection-orchestrator aggregate3`；
- 首屏 heading visible 不回退超过 20ms；
- 进入空闲后仍能触发选币总事件和 RouteFi 初始化 aggregate3。

## 任务 4：把 SwapPage 静态内盘 mode builder 改为按模式加载

### 修改文件

- 新增：`src/features/swap/page/internal-mode-loaders.ts`
- 修改：`src/features/swap/page/SwapPage.tsx`
- 修改：`tests/unit/swap-page.test.tsx`
- 修改：`tests/unit/fourmeme-mode.test.ts`
- 修改：`tests/unit/flap-mode.test.ts`
- 修改：`tests/unit/openfour-mode.test.ts`

### 当前问题

`createDefaultQuoteSourceRegistry()` 的 FourMeme / Flap / OpenFour quote source 已经是 lazy，但 `SwapPage.tsx` 仍静态 import：

- `buildFourMemeAmountRefreshPlan`
- `buildFourMemeInitPlan`
- `buildFourMemeQuoteResultFromAggregate`
- `buildFlapAmountRefreshPlan`
- `buildFlapInitPlan`
- `buildFlapQuoteResultFromAggregate`
- `getFlapQuoteTokenAddressFromValue`
- `buildOpenFourAmountRefreshPlan`
- `buildOpenFourInitContextFromAggregate`
- `buildOpenFourInitPlan`
- `buildOpenFourQuoteResultFromAggregate`

这些会把内盘 mode 模块拉入主包。默认首屏 BNB/USDT RouteFi 场景并不需要这些代码。

### 实现方案

新增 loader：

```ts
export type LoadedInternalMode =
  | { kind: 'fourmeme'; module: typeof import('../modes/fourmeme/fourmeme-mode') }
  | { kind: 'flap'; module: typeof import('../modes/flap/flap-mode') }
  | { kind: 'openfour'; module: typeof import('../modes/openfour/openfour-mode') };

export function loadInternalMode(kind: InternalPoolKind): Promise<LoadedInternalMode>;
```

`SwapPage` 调整：

- 内盘 init 时先 `await loadInternalMode(kind)`，再调用对应 `build*InitPlan()`；
- 内盘 amount-refresh tick 时复用已加载 module ref，不要每 tick 重新 import；
- 模块加载失败时显示现有错误提示并回滚到 RouteFi，符合当前 selection orchestrator 的容错语义；
- `getFlapQuoteTokenAddressFromValue()` 只在 flap 路径动态模块中读取。

需要注意：

- `isInternalSwapMode()` 仍可保持静态，因为它是轻量 helper；
- RouteFi 和 native-wrap 是首屏主流程，先不做动态 import；
- mode builder 的单测继续直接 import 原文件，保证 builder 纯逻辑覆盖不变。

### 验证

```bash
pnpm test -- tests/unit/fourmeme-mode.test.ts tests/unit/flap-mode.test.ts tests/unit/openfour-mode.test.ts tests/unit/swap-page.test.tsx
pnpm run build
```

预期：build 输出中 FourMeme / Flap / OpenFour mode 代码从 `App-*.js` 迁出到独立懒加载 chunk 或内部 lazy chunk，`App` gzip 下降。

## 任务 5：把 QuoteDetails 改为报价出现后懒加载

### 修改文件

- 修改：`src/features/swap/page/SwapPage.tsx`
- 修改：`tests/unit/swap-page.test.tsx`
- 保留：`tests/unit/quote-details.test.tsx`

### 当前问题

`QuoteDetails` 只在已有可展示 quote/tax/internal detail 后才有意义，但现在被 `SwapPage` 静态 import。首屏默认没有输入金额，不需要加载交易明细组件。

### 实现方案

在 `SwapPage` 顶部新增 loader：

```ts
const loadQuoteDetails = () => import('../../../components/QuoteDetails').then((module) => module.QuoteDetails);
```

在组件内：

```ts
const shouldLoadQuoteDetails = Boolean(displayQuoteResult || displayQuoteDetailsPlaceholder);
const QuoteDetails = useLazyComponent(shouldLoadQuoteDetails, loadQuoteDetails);
```

渲染规则：

- `QuoteDetails` 未加载且有 quote 时，先不显示详情区域或显示现有轻量 placeholder；
- 不影响主按钮、输入金额、报价状态；
- `quote-details.test.tsx` 继续测组件本身，不因为懒加载改动而移除。

### 验证

```bash
pnpm test -- tests/unit/swap-page.test.tsx tests/unit/quote-details.test.tsx
pnpm run build
```

预期：`QuoteDetails` 进入独立 chunk，首屏主包减少；输入金额拿到 quote 后详情仍正常展示。

## 任务 6：GoPlus 风险客户端延后实例化

### 修改文件

- 修改：`src/features/swap/page/SwapPage.tsx`
- 修改：`src/features/swap/page/use-token-risk.ts`
- 修改：`tests/unit/token-risk.test.ts`
- 修改：`tests/unit/swap-page.test.tsx`

### 当前问题

`SwapPage` 顶层创建：

```ts
const goPlus = new GoPlusClient(env.riskApiBaseUrl);
```

风险检测不阻塞首屏，且常用代币会过滤。客户端可以在首次需要风险检测时再创建。

### 实现方案

把 `useTokenRisk()` 的入参从固定 client 改为 lazy factory：

```ts
getClient: () => Promise<GoPlusClient>
```

或更保守地改为同步 factory：

```ts
getClient: () => GoPlusClient
```

`SwapPage` 内使用 memo/ref：

```ts
const goPlusRef = useRef<GoPlusClient>();
const getGoPlusClient = () => {
  goPlusRef.current ??= new GoPlusClient(env.riskApiBaseUrl);
  return goPlusRef.current;
};
```

如果构建分析显示 `goplus.ts` 仍在主包，可再把 client 构造改为动态 import：

```ts
const getGoPlusClient = async () => {
  const { GoPlusClient } = await import('../../../domains/risk/goplus');
  ...
};
```

第一版优先采用同步 factory，减少 hook 改动；只有在 build 未降包时再做动态 import。

### 验证

```bash
pnpm test -- tests/unit/token-risk.test.ts tests/unit/swap-page.test.tsx
pnpm run build
```

预期：首屏不创建 GoPlus client；风险按钮/弹层逻辑不变。

## 任务 7：按效果决定是否拆分 SwapPage 大文件

### 修改文件

候选拆分：

- 新增：`src/features/swap/page/use-selection-orchestrator-effect.ts`
- 新增：`src/features/swap/page/use-swap-refresh-effect.ts`
- 新增：`src/features/swap/page/use-internal-mode-init-effect.ts`
- 新增：`src/features/swap/page/use-swap-submit.ts`
- 修改：`src/features/swap/page/SwapPage.tsx`

### 判断标准

这一步以可维护性为主，不一定直接减少首屏包体。只有在任务 2-6 完成且测试稳定后执行。

拆分原则：

- 每个 hook 只承接一个 effect 族，不把多个业务阶段塞进一个新文件；
- hook 参数保持显式，不通过全局状态偷传；
- effect 内的 timer / aggregate3 / abort controller 要在测试里覆盖 cancel 语义；
- 拆分后 `SwapPage.tsx` 仍保留页面状态装配和 JSX，不把所有状态迁到一个巨型 hook。

优先拆：

1. `selection-orchestrator` effect：选择代币后的唯一总事件；
2. `swap-refresh` effect：金额变动和 1500ms 刷新；
3. internal mode init effect：FourMeme / Flap / OpenFour 初始化；
4. submit 逻辑：approve / swap / EIP-5792 / post-tx refresh。

暂不拆：

- 轻量 display selector；
- 单行状态；
- 与 JSX 强耦合的 UI 展示条件。

### 验证

```bash
pnpm test -- tests/unit/swap-page.test.tsx tests/unit/swap-page-helpers.test.ts
pnpm run build
pnpm run measure:first-screen
```

预期：行为不变；如果包体没有继续下降，也要保留拆分收益说明，不把它伪装成性能优化。

## 任务 8：更新文档和归档

### 修改文件

- 修改：`docs/performance-budget.md`
- 修改：`docs/frontend-reuse-guide.md`
- 修改：`docs/archive/temporary/temp-dev-event-timer-aggregate3.md`
- 修改：`docs/plans/README.md`
- 最终移动：`docs/plans/2026-06-27-w-first-screen-load-follow-up-optimization.md` 到 `docs/plans/archive/completed/`

### 文档要求

- `performance-budget.md` 更新最新 build chunk 和首屏测量结果；
- `frontend-reuse-guide.md` 补充：
  - 首屏 idle 任务统一用 delayed idle helper；
  - 内盘 mode builder 不允许在 `SwapPage` 静态 import；
  - 非首屏详情组件优先使用 `useLazyComponent()`；
- 临时事件文档同步最新 timer/RPC/aggregate3 触发时机；
- 完成后计划归档到 completed，并更新计划索引。

## 最终验证清单

必须全部执行：

```bash
pnpm test
pnpm run build
pnpm run check
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

浏览器验收：

- 用当前打开的 Chrome 访问 `http://localhost:4173/`；
- 检查首屏无白屏、无控制台错误；
- 默认 BNB/USDT 首屏显示正常；
- 输入金额后 RouteFi quote、Handler price、allowance 状态正常；
- 打开交易详情后 `QuoteDetails` 能按需加载；
- 如有测试 token，切换 FourMeme / Flap / OpenFour 路径确认动态 mode loader 能触发对应 init 和 amount-refresh。

## 预期收益和风险

预期收益：

- 首屏早期 RPC 减少，避免浏览器刚完成 paint 就同时触发 gas 和 selection aggregate3；
- `App` 主 chunk 从接近预算的位置往下压，给后续功能留空间；
- `SwapPage` 的非首屏逻辑边界更清晰，后续继续优化更容易定位。

主要风险：

- delayed idle 过长会让默认 quote seed 稍慢，需要用测量脚本平衡；
- 动态 internal mode loader 如果未缓存模块，会导致每 tick 重复 import，必须用 ref/cache；
- 懒加载 `QuoteDetails` 时不能影响主按钮状态，因为交易可执行性不应依赖详情组件加载完成；
- 如果后续决定延后 `startRpcSelection()`，必须确认 public read client fallback 行为，不在本计划第一阶段贸然修改。
