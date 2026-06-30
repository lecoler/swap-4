# W First Screen Final Trim Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将当前首屏 `App` chunk 从约 `116.4KB gzip` 稳定压到 `<=115KB gzip`，同时继续保持首屏 500ms 内 BSC RPC 为 `0`。

**Architecture:** 先建立可复现基线，再只拆非首屏运行路径；不新增运行时依赖，不为了体积做高风险业务重构。每个拆分都必须验证首屏 runtime 边界、构建体积、Swap 基础交互和首屏 RPC 指标。

**Tech Stack:** Preact、TypeScript、Vite 7、Vitest、Playwright、现有 `pnpm run check` / `pnpm run measure:first-screen`。

---

## 当前基线

- `App-*.js`：约 `116.4KB gzip`，已低于 `150KB` 和 `140KB` 预算，距离 `<=115KB` 目标约 `1.4KB`。
- `index-*.css`：约 `10.94KB gzip`，当前不需要额外 CSS 压缩依赖。
- 首屏测量：desktop FCP 约 `76ms`，mobile FCP 约 `80ms`。
- 首屏 RPC：500ms 内 BSC RPC 为 `0`，3s 内 BSC RPC 约 `2`。
- 已完成：Swap submit、Handler tax、selection orchestrator、swap-refresh、QuoteDetails、风险、钱包/RPC runtime、语言包、流动性页、ABI 按调用路径拆分。

## 不做事项

- 不引入新的 JS/CSS 压缩依赖。Vite production build 已压缩 CSS/JS，继续优化应靠拆分和移除首屏静态依赖。
- 不把已懒加载的 runtime 重新静态导入。
- 不为了 `<=115KB` 目标牺牲首屏交互正确性。
- 不新增兼容旧版本逻辑。

---

### Task 1: 建立首屏体积和 RPC 基线

**Files:**
- Read: `docs/performance-budget.md`
- Read: `package.json`
- Generated locally only: `.tmp/first-screen-load-latest.json`
- Modify: none

**Step 1: 确认工作区干净**

Run:

```bash
git status --short
```

Expected: 只允许出现本计划相关未提交文件；若存在用户未提交代码，先记录并避免覆盖。

**Step 2: 执行完整检查**

Run:

```bash
pnpm run check
```

Expected:

- unit tests pass
- `check:i18n` pass
- `vite build` pass
- `check:first-screen-runtime --strict` pass

**Step 3: 执行首屏测量**

Run:

```powershell
pnpm run build
$preview = Start-Process -FilePath "pnpm.cmd" -ArgumentList @("exec", "vite", "preview", "--host", "127.0.0.1", "--port", "4173") -WindowStyle Hidden -PassThru
try {
  Start-Sleep -Seconds 2
  pnpm run measure:first-screen
} finally {
  Stop-Process -Id $preview.Id -ErrorAction SilentlyContinue
}
```

Expected:

- 记录 `App-*.js` gzip 体积。
- 记录 desktop/mobile FCP、load、3s BSC RPC、500ms BSC RPC。
- 500ms BSC RPC 必须为 `0`。

**Step 4: Commit**

本任务不改文件，不提交。

---

### Task 2: 定位 `App` chunk 剩余静态依赖

**Files:**
- Inspect: `src/app/App.tsx`
- Inspect: `src/app/layout/AppShell.tsx`
- Inspect: `src/app/layout/AppHeader.tsx`
- Inspect: `src/pages/swap/SwapPage.tsx`
- Inspect: `src/features/swap/page/SwapPage.tsx`
- Inspect: `src/features/swap/page/*.ts`
- Inspect: `src/components/*.tsx`
- Inspect: `scripts/assert-first-screen-runtime-boundary.mjs`
- Modify: none

**Step 1: 读取当前 `App` 和 Swap 入口静态 import**

Run:

```bash
rg "^import " src/app src/pages/swap src/features/swap/page src/components
```

Expected:

- 列出仍从 `AppShell` / `SwapPage` 静态进入首屏的模块。
- 标记“首屏必须”和“交互后才需要”的模块。

**Step 2: 检查构建产物里是否还有 runtime-only 符号**

Run:

```bash
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- forbidden/runtime-only/diagnostic symbols 均为 `none`。
- 若发现重回首屏，先修复回流，不继续做新拆分。

**Step 3: 初步候选排序**

优先级按低风险到高风险：

1. `AppShell` 里的交易历史读写 runtime：`readTradeHistory` / `saveTradeRecord` / `clearTradeHistory`。
2. Swap 页面里只服务弹层或提交后的轻逻辑。
3. Swap 页面里只服务“有金额后详情展示”的 view-model。
4. Header 移动抽屉逻辑，只有在确认收益足够时才考虑。

Expected:

- 只选收益明确、拆分边界干净的 1-2 个候选，不做大面积重构。

**Step 4: Commit**

本任务不改文件，不提交。

---

### Task 3: 拆分交易历史读写 runtime

**Rationale:** `AppShell` 当前静态依赖交易历史读写逻辑，但历史弹层、清空历史和读取历史都不是首屏必须。交易提交后的 `saveTradeRecord` 也只发生在用户链上操作后，可以通过轻量 async wrapper 延迟加载。

**Files:**
- Create: `src/app/runtime/trade-history-runtime.ts`
- Modify: `src/app/layout/AppShell.tsx`
- Test: existing unit tests

**Step 1: 新增 runtime 包装模块**

Create `src/app/runtime/trade-history-runtime.ts`:

```ts
export {
  clearTradeHistory,
  readTradeHistory,
  saveTradeRecord,
  type TradeRecord,
} from '../../domains/history/trade-history';
```

**Step 2: 修改 `AppShell` 的静态 import**

Modify `src/app/layout/AppShell.tsx`:

- 删除从 `../../domains/history/trade-history` 静态导入的 `clearTradeHistory`、`readTradeHistory`、`saveTradeRecord`。
- 保留 `type TradeRecord` 类型导入，必须使用 `import type`，避免运行时代码进 `App`。
- 新增：

```ts
const loadTradeHistoryRuntime = () => import('../runtime/trade-history-runtime');
```

**Step 3: 异步读取钱包历史**

将当前 wallet/chain effect 中的同步读取改成只清空断开钱包状态，不在钱包恢复或切链时主动加载历史 chunk：

```ts
useEffect(() => {
  if (!wallet) setTradeRecords([]);
}, [wallet]);
```

Rationale: 历史记录只在用户打开历史弹层或产生新交易记录后需要；钱包恢复阶段主动读取历史会额外加载 async chunk，反而扩大保存钱包场景的首屏资源请求。

**Step 4: 异步打开历史弹层读取**

将 `openHistory` 改成：

```ts
const openHistory = () => {
  setHistoryOpen(true);
  if (!wallet) return;
  void loadTradeHistoryRuntime().then((runtime) => {
    setTradeRecords(runtime.readTradeHistory(chainId, wallet.account));
  });
};
```

**Step 5: 异步保存交易记录**

将 `recordTrade` 改成：

```ts
const recordTrade = (record: TradeRecord) => {
  void loadTradeHistoryRuntime().then((runtime) => {
    setTradeRecords(runtime.saveTradeRecord(record));
  });
};
```

如果后续发现短时间内同一交易连续写入 `submitted -> success/failed` 存在顺序问题，则在 `AppShell` 内复用一个 `tradeHistoryRuntimePromiseRef` 或串行 `historyWriteQueueRef`，但第一版不提前增加队列复杂度。

**Step 6: 异步清空当前历史**

将 `clearCurrentHistory` 改成：

```ts
const clearCurrentHistory = () => {
  if (!wallet) {
    setTradeRecords([]);
    return;
  }
  void loadTradeHistoryRuntime().then((runtime) => {
    runtime.clearTradeHistory(chainId, wallet.account);
    setTradeRecords([]);
  });
};
```

**Step 7: 验证**

Run:

```bash
pnpm run check
```

Expected: 全部通过。

**Step 8: 检查体积收益**

Run:

```bash
pnpm run build
```

Expected:

- 新增 `trade-history-runtime-*.js` 小 chunk。
- `App-*.js` gzip 体积下降或不变。
- 若 `App` 体积增加，回滚本任务。

**Step 9: Commit**

Run:

```bash
git add src/app/runtime/trade-history-runtime.ts src/app/layout/AppShell.tsx
git commit -m "perf: lazy load trade history runtime"
```

---

### Task 4: 继续拆分 Swap 非首屏详情 view-model

**Rationale:** `QuoteDetails` 已懒加载，但 SwapPage 中仍可能保留只服务交易详情或有金额后展示的计算逻辑。目标是只把无金额首屏所需状态留在 `SwapPage`，详情派生逻辑尽量跟随 `QuoteDetails` 或专用 runtime。

**Files:**
- Inspect: `src/features/swap/page/SwapPage.tsx`
- Inspect: `src/components/QuoteDetails.tsx`
- Candidate create: `src/features/swap/page/swap-details-runtime.ts`
- Test: existing unit tests

**Step 1: 找出只服务 `QuoteDetails` 的派生数据**

检查 `SwapPage` 中这些变量是否仅传给 `QuoteDetails` 或详情弹层：

- `displayPreview`
- `displayQuoteResult`
- `routeDetailsRoute`
- `pricePollIntervalMs`
- `handlerTaxDetails` 展示态
- `autoSlippageTaxDetails` 展示态

Expected:

- 如果变量同时影响主按钮、报价执行、自动滑点或输入框，不拆。
- 如果只影响详情展示，可以移动到懒加载组件或 runtime。

**Step 2: 优先下沉纯展示派生函数**

若确认可拆，优先把调用点下沉到已经懒加载的 `QuoteDetails` / `RouteFiAdvancedRouteDialog`，让 `SwapPage` 不再为了详情入口静态计算纯展示数据。

允许的方向：

- `QuoteDetails` 内部判断是否显示详情按钮。
- `RouteFiAdvancedRouteDialog` 接收 `quoteResult` 后自行解析 route。
- `SwapPage` 只保留会影响主交易按钮、报价执行、自动滑点、输入框状态的派生数据。

不推荐为了一个很小的纯函数新建 `swap-details-runtime.ts`。只有当构建分析证明该 helper 静态牵入了明显更大的依赖，并且收益 `>=0.2KB gzip` 时才创建 runtime。

**Step 3: 保持 `QuoteDetails` 懒加载条件不变**

`QuoteDetails` 仍只在：

```ts
const showSwapDetails = hasActiveAmount || Boolean(seedQuoteResult?.internalDetails);
```

为 true 时加载。

**Step 4: 验证**

Run:

```bash
pnpm run check
```

Expected: 全部通过。

**Step 5: 体积判断**

Run:

```bash
pnpm run build
```

Expected:

- `App` chunk 至少不增加。
- 如果收益小于 `0.2KB gzip` 且代码复杂度明显增加，回滚本任务。

**Step 6: Commit**

若保留改动：

```bash
git add src/features/swap/page src/components/QuoteDetails.tsx
git commit -m "perf: move swap details helpers behind lazy boundary"
```

---

### Task 5: 检查并守住首屏 RPC 边界

**Files:**
- Inspect: `src/app/layout/AppShell.tsx`
- Inspect: `src/features/swap/page/use-selection-orchestrator-effect.ts`
- Inspect: `src/features/swap/page/use-swap-refresh-effect.ts`
- Inspect: `src/features/swap/page/use-handler-tax-effect.ts`
- Inspect: `src/domains/risk/*`
- Modify only if needed

**Step 1: 搜索首屏直接请求入口**

Run:

```bash
rg "fetch\\(|request\\(|eth_blockNumber|eth_call|aggregate3|simulateTokenTaxes|checkTokenRisk|loadCachedRisk|startAppRpcSelection" src
```

Expected:

- `startAppRpcSelection` 仍通过 delayed idle 或 saved wallet 恢复路径触发。
- `selection-orchestrator` 仍在首屏稳定后触发。
- `simulateTokenTaxes` 不依赖输入金额反复触发。
- GoPlus 风险请求仍按 cache + in-flight 去重。

**Step 2: 首屏测量**

Run:

```powershell
pnpm run build
$preview = Start-Process -FilePath "pnpm.cmd" -ArgumentList @("exec", "vite", "preview", "--host", "127.0.0.1", "--port", "4173") -WindowStyle Hidden -PassThru
try {
  Start-Sleep -Seconds 2
  pnpm run measure:first-screen
} finally {
  Stop-Process -Id $preview.Id -ErrorAction SilentlyContinue
}
```

Expected:

- desktop/mobile 500ms BSC RPC = `0`。
- 3s BSC RPC 不明显增加。
- 页面无横向溢出。

**Step 3: Commit**

若无改动，不提交。若修复了误触发：

```bash
git add <changed-files>
git commit -m "perf: preserve first screen rpc boundary"
```

---

### Task 6: 更新首屏 runtime 边界扫描

**Files:**
- Modify: `scripts/assert-first-screen-runtime-boundary.mjs`
- Test: `pnpm run check:first-screen-runtime`

**Step 1: 审查新增/拆分后的 chunk 名称**

Run:

```bash
pnpm run build
Get-ChildItem dist/assets | Sort-Object Name
```

Expected:

- 新 runtime chunk 不应被 `App` 静态吸收。

**Step 2: 增补禁止回流符号**

如果新增了明确只应存在于 async chunk 的实现细节符号，再加入扫描。注意不要加入动态 import 文件名或调用方必须引用的 export 名，否则会误报。

推荐扫描实现细节，例如：

- `w:tx-history`
- `tradeHistoryKey`
- `MAX_HISTORY_RECORDS`

不推荐扫描这些名称：

- `trade-history-runtime`：动态 import 路径本身可能正常出现在 `App` chunk。
- `readTradeHistory` / `clearTradeHistory` / `saveTradeRecord`：调用方通过 `runtime.readTradeHistory()` 访问 export 时，属性名可能正常出现在 `App` chunk。

**Step 3: 验证**

Run:

```bash
pnpm run check:first-screen-runtime
pnpm run check
```

Expected: 全部通过。

**Step 4: Commit**

```bash
git add scripts/assert-first-screen-runtime-boundary.mjs
git commit -m "test: guard first screen runtime boundaries"
```

---

### Task 7: 更新性能文档和计划索引

**Files:**
- Modify: `docs/performance-budget.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Move after completion: `docs/plans/2026-06-30-w-first-screen-final-trim.md` -> `docs/plans/archive/completed/2026-06-30-w-first-screen-final-trim.md`

**Step 1: 更新构建结果**

在 `docs/performance-budget.md` 中更新：

- `App-*.js` gzip/minified 体积。
- 新增 runtime chunk。
- 最新首屏测量结果。
- 是否达成 `<=115KB gzip`。

**Step 2: 更新项目状态**

在 `docs/project-status.md` 中更新：

- “首屏性能”行。
- “当前待执行计划”。
- 文档保留规则中的完成计划归档。

**Step 3: 更新计划索引**

在 `docs/plans/README.md` 中更新：

- 执行中时列入当前待执行计划。
- 完成后移入 `archive/completed`。

**Step 4: 验证文档引用**

Run:

```bash
rg "2026-06-30-w-first-screen-final-trim|App-\\*.js|首屏性能" docs
```

Expected: 引用状态一致，无“当前待执行计划”与归档状态矛盾。

**Step 5: Commit**

```bash
git add -A docs/performance-budget.md docs/project-status.md docs/plans/README.md docs/plans/2026-06-30-w-first-screen-final-trim.md docs/plans/archive/completed/2026-06-30-w-first-screen-final-trim.md
git commit -m "docs: record first screen final trim results"
```

---

### Task 8: 浏览器验收

**Files:**
- Modify: none

**Step 1: 使用用户已打开的项目标签页**

要求：

- 连接用户当前已打开的 `http://192.168.31.200:3000/` 项目标签页。
- 不自行打开新窗口或新标签页，避免缺少钱包环境。

**Step 2: 验证首屏**

检查：

- 页面刷新后 Swap 首屏正常显示。
- 控制台无新增错误。
- 钱包环境未丢失。
- 首屏无明显闪烁、无横向滚动。

**Step 3: 验证核心交互**

检查：

- 打开设置弹层。
- 打开钱包弹层/钱包详情。
- 打开历史记录。
- 输入 Swap 金额，确认 QuoteDetails 懒加载后正常显示。
- 自动滑点、测税展示和风险入口不报错。

**Step 4: Commit**

本任务不改文件，不提交。

---

## 成功标准

- `pnpm run check` 通过。
- `pnpm run measure:first-screen` 通过，500ms BSC RPC 仍为 `0`。
- `App-*.js` 目标：优先达成 `<=115KB gzip`；若分析后收益不足，至少不能高于基线，并在文档说明原因。
- `LiquidityPage-*.js` 继续低于 `15KB gzip`。
- `index-*.css` 继续低于 `30KB gzip`。
- 首屏 runtime strict scan 通过。
- 用户当前浏览器项目标签页验收无控制台异常。
