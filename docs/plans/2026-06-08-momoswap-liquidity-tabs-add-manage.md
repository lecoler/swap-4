# MomoSwap Liquidity Tabs Add/Manage Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将流动性页面重构为 `管理流动性 / 添加流动性` 双 tab 布局，共享同一组 DEX、费率和代币选择状态，让添加流动性无需先查询，管理流动性负责查询仓位、撤出和领取收益。

**Architecture:** 页面保留一个共享的交易对选择区，下面根据当前 tab 渲染不同功能区域。`添加流动性` tab 直接显示添加表单并后台检查池子状态；`管理流动性` tab 需要查询池子和钱包仓位后才展示管理操作。所有输入框继续复用 `AmountBox`，代币选择继续复用 `TokenSelector`，adapter 仍然按 `dexType` 动态加载，避免影响 `/swap` 首屏。

**Tech Stack:** Preact, TypeScript, Vite dynamic import, viem, existing liquidity adapter architecture, existing token registry, existing `AmountBox` / `TokenSelector` / `SelectControl` components.

**Implementation Status (2026-06-08):** 已执行完成。

- 已将流动性页重构为 `管理流动性 / 添加流动性` 双 tab。
- 已实现两个 tab 共享 DEX、费率和代币对选择状态。
- 已实现添加 tab 不点击查询也直接展示添加表单，并后台查询池子状态。
- 已保留管理 tab 的手动查询和仓位管理能力。
- 已删除旧 `actionMode` 跳转卡片逻辑和旧样式。
- 已实现重新选择 DEX / 费率 / 代币时保留当前 tab，并清空旧查询、仓位、金额、tick、bin 与交易状态。
- 已接入 V3 / V4 CL 撤出 100% 后自动尝试清理空仓位；清理失败不会覆盖撤出成功状态。
- 已补充三语国际化与回归测试。
- 执行时验证：`npm run test:unit` 通过 374 条测试，`npm run build` 通过。
- 2026-06-09 复验：`npm run test:unit` 通过 382 条测试，`npm run build` 通过。

---

## Product Rules

- 顶部 tab 固定为 `管理流动性`、`添加流动性`。
- 两个 tab 共享同一组选币状态：`dexType`、`feeTier`、`tokenA`、`tokenB`。
- 切换 tab 不清空选币。
- 重新选择 DEX / 费率 / 代币时：
  - 保留当前 tab。
  - 清空旧池子查询结果。
  - 清空旧仓位结果。
  - 清空添加页金额、初始价格、tick、bin 参数等依赖交易对的数据。
- `添加流动性` tab：
  - 不要求用户先点击查询。
  - 只要 DEX / 费率 / 代币对满足条件，就直接展示添加表单。
  - 后台自动检查池子状态。
  - 池子存在时显示普通添加流动性。
  - 池子不存在时显示添加新流动性所需的初始化参数。
- `管理流动性` tab：
  - 用户点击查询后读取池子和当前钱包仓位。
  - 有仓位时展示仓位管理入口。
  - 无仓位时展示空状态。
  - 池子不存在时展示不可管理状态。
- 不单独展示“销毁空仓位”主入口。
- 当 V3 / V4 CL 撤出比例为 100% 时，系统自动尝试清理空仓位。
- 如果清理空仓位失败但撤出成功，不应把主流程标记为失败；应优先反馈“流动性已撤出”。
- V2 不存在 NFT 仓位，不展示或执行 burn。
- Pancake Infinity Bin 是否支持自动清理需要按 adapter 能力判断，不能盲目执行。
- 全部新增文案必须接入英文、简体中文、繁体中文国际化。
- 代码中新增复杂逻辑需要添加简体中文注释，说明产品意图或协议差异。

---

## Current Context

已有实现重点：

- `src/pages/liquidity/LiquidityPage.tsx`
  - 已有流动性页面主体。
  - 已复用 `TokenSelector` 选择代币。
  - 已复用 `AmountBox` 添加流动性输入框。
  - 已接入 USD 估值。
  - 已支持查询交易对、添加、撤出、领取收益、销毁空仓位的基础能力。
- `src/liquidity/adapters/**`
  - V2 使用 router `addLiquidity / removeLiquidity`。
  - V3 当前添加走 `mint`，撤出走 `decreaseLiquidity`。
  - V4 CL 当前添加走 mint 风格的 `modifyLiquidities`，撤出走 decrease 风格 payload。
  - Pancake Infinity Bin 有单独 Bin add/remove 路径。
- `src/tests/liquidity-page.test.tsx`
  - 已覆盖代币选择、查询、添加、V3/V4 参数、仓位管理等基础行为。

---

### Task 1: 抽离流动性页面视图状态模型

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 写失败测试**

新增测试：切换 `管理流动性 / 添加流动性` tab 时，共享选中的 DEX、费率和代币对。

测试要点：

```ts
render(<LiquidityPage chainId={56} />);
await selectBnbUsdtPair();
fireEvent.click(screen.getByRole('tab', { name: '添加流动性' }));
expect(screen.getByRole('button', { name: 'BNB' })).toBeTruthy();
expect(screen.getByRole('button', { name: 'USDT' })).toBeTruthy();
fireEvent.click(screen.getByRole('tab', { name: '管理流动性' }));
expect(screen.getByRole('button', { name: 'BNB' })).toBeTruthy();
expect(screen.getByRole('button', { name: 'USDT' })).toBeTruthy();
```

**Step 2: 运行测试确认失败**

Run:

```bash
npm run test:unit -- liquidity-page -t "shares pair selection between liquidity tabs" --reporter verbose
```

Expected:
- 因 tab 尚未实现而失败。

**Step 3: 添加状态类型**

在 `LiquidityPage.tsx` 添加：

```ts
type LiquidityTab = 'manage' | 'add';
const [activeTab, setActiveTab] = useState<LiquidityTab>('manage');
```

保留已有 `tokenA`、`tokenB`、`dexType`、`feeTier` 为共享状态。

**Step 4: 验证测试通过**

Run:

```bash
npm run test:unit -- liquidity-page -t "shares pair selection between liquidity tabs" --reporter verbose
```

Expected:
- 测试通过。

---

### Task 2: 重构顶部布局为共享选择区 + tab

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/styles/index.css`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 写失败测试**

新增测试：页面存在两个 tab，并且选择交易对区域只渲染一份。

断言：

```ts
expect(screen.getByRole('tab', { name: '管理流动性' })).toBeTruthy();
expect(screen.getByRole('tab', { name: '添加流动性' })).toBeTruthy();
expect(screen.getAllByText('代币对')).toHaveLength(1);
```

**Step 2: 添加国际化文案**

新增 keys：

```ts
liquidity: {
  manageTab: '管理流动性',
  addTab: '添加流动性',
}
```

英文：

```ts
manageTab: 'Manage liquidity',
addTab: 'Add liquidity',
```

繁中：

```ts
manageTab: '管理流動性',
addTab: '添加流動性',
```

**Step 3: 实现 tab UI**

在选择区上方渲染：

```tsx
<div class="liquidity-tabs" role="tablist">
  <button role="tab" aria-selected={activeTab === 'manage'}>{t('liquidity.manageTab')}</button>
  <button role="tab" aria-selected={activeTab === 'add'}>{t('liquidity.addTab')}</button>
</div>
```

**Step 4: CSS**

要求：

- 桌面端 tab 放在卡片顶部。
- 移动端横向充满，不产生左右滚动。
- 选中态简洁，不使用过重阴影。

**Step 5: 验证**

Run:

```bash
npm run test:unit -- liquidity-page --reporter verbose
```

Expected:
- 流动性页面测试通过。

---

### Task 3: 添加流动性 tab 直接展示添加表单

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 写失败测试**

测试：在 `添加流动性` tab 中，选好 BNB/USDT 后，不点击查询也能看到添加流动性输入框。

断言：

```ts
fireEvent.click(screen.getByRole('tab', { name: '添加流动性' }));
await selectBnbUsdtPair();
expect(document.querySelectorAll('.amount-input')).toHaveLength(2);
expect(screen.getByRole('button', { name: /添加流动性|添加新流动性|请先连接钱包/ })).toBeTruthy();
```

**Step 2: 修改渲染条件**

将当前 `actionMode === 'add'` 的子页面内容，改为 `activeTab === 'add'` 时直接渲染。

保留：

- `AmountBox` 两个输入框。
- USD 估值。
- 快捷比例按钮。
- V3/V4 初始化参数。
- Bin 参数。

**Step 3: 后台检查池子状态**

当 `activeTab === 'add' && dexType && tokenA && tokenB` 时自动触发 `getPool`。

规则：

- 池子存在：显示普通添加流动性。
- 池子不存在：显示初始化参数。
- 查询失败：添加表单仍显示，但相关初始化/状态区域展示弱提示。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- liquidity-page -t "add tab shows add form without manual query" --reporter verbose
```

Expected:
- 测试通过。

---

### Task 4: 管理流动性 tab 负责查询和仓位管理

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 写失败测试**

测试：`管理流动性` tab 内需要点击查询后才读取池子和用户仓位。

断言：

```ts
expect(getPool).not.toHaveBeenCalled();
fireEvent.click(screen.getByRole('button', { name: '查询' }));
await waitFor(() => expect(getPool).toHaveBeenCalledTimes(1));
```

**Step 2: 保留查询按钮**

`管理流动性` tab 内保留查询按钮。

查询结果区域只展示：

- 池子状态。
- 当前钱包是否有仓位。
- LP / position 简要信息。
- 管理操作入口。

**Step 3: 管理操作内部合并**

将当前 `actionMode === 'remove'` 的内容改为管理 tab 内的管理区域或二级视图。

管理区域包含：

- 仓位选择。
- 撤出比例。
- 撤出按钮。
- 领取收益按钮。

不再展示独立“销毁空仓位”主按钮。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- liquidity-page --reporter verbose
```

Expected:
- 管理相关测试通过。

---

### Task 5: 重新选币后的状态重置规则

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 写失败测试**

测试：在 `添加流动性` tab 重新选币后，仍停留在添加 tab，并清空旧金额。

测试：在 `管理流动性` tab 重新选币后，仍停留在管理 tab，并清空旧查询结果。

**Step 2: 实现 reset 方法**

新增本地方法：

```ts
function resetLiquidityContextAfterPairChange(): void {
  setPoolLookup({ loading: false });
  setPositionLookup({ loading: false });
  setQueryKey('');
  setAmountA('');
  setAmountB('');
  setInitialPriceInput('');
  setTickLowerInput('');
  setTickUpperInput('');
  setPriceLowerInput('');
  setPriceUpperInput('');
  setActionStatus('');
  setActionError('');
  setActionHash('');
}
```

注意：

- 不调用 `setActiveTab('manage')`。
- 不清空用户刚选的新 token。

**Step 3: 接入选择代币、切换 DEX、切换费率**

在这些行为后调用 reset。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- liquidity-page -t "keeps active tab when pair changes" --reporter verbose
```

Expected:
- 测试通过。

---

### Task 6: 100% 撤出时自动清理空仓位

**Files:**
- Modify: `src/liquidity/liquidity-transactions.ts`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/liquidity/adapters/liquidity-adapter.ts`
- Modify: `src/liquidity/adapters/v3/v3-adapter-base.ts`
- Modify: `src/liquidity/adapters/v4/uniswap-v4-adapter.ts`
- Modify: `src/liquidity/adapters/v4/pancake-infinity-adapter.ts`
- Test: `src/tests/liquidity-page.test.tsx`
- Test: adapter-specific tests under `src/tests/liquidity-*.test.ts`

**Step 1: 写失败测试**

测试：V3 撤出比例为 `100` 时，提交顺序包含：

1. `decreaseLiquidity`
2. `collect`
3. `burn`

如果项目已有 adapter 单测，优先在 adapter 层测试 calldata 组合。

**Step 2: 扩展 adapter 能力**

在 adapter 接口中增加可选能力：

```ts
buildBurnEmptyPositionTx?(input: BuildBurnPositionInput): Promise<LiquidityTxPlan | undefined>;
```

或复用现有 `buildBurnPositionTx`，但由页面统一决定是否在 100% 撤出后调用。

**Step 3: 页面提交流程**

在 `submitRemoveLiquidity` 中：

```ts
const isFullRemove = toPercentBps(removePercent) >= 10000;
```

流程：

- 先提交 remove。
- 如果是 V3/V4 CL 且 `isFullRemove`：
  - 尝试 collect。
  - 尝试 burn。
- collect/burn 失败不能覆盖 remove 成功状态。

**Step 4: 用户反馈**

文案规则：

- 非 100%：`流动性已撤出`
- 100% 且清理成功：`流动性已全部撤出`
- 100% 但清理失败：`流动性已撤出，空仓位可稍后清理`

新增国际化 keys：

```ts
removeSubmitted: '流动性已撤出',
fullRemoveSubmitted: '流动性已全部撤出',
emptyPositionCleanupSkipped: '流动性已撤出，空仓位可稍后清理',
```

**Step 5: 协议限制**

- V2：不执行 burn。
- V3：可执行 burn。
- Uniswap V4 CL：按当前 adapter 能力执行。
- Pancake Infinity CL：按当前 adapter 能力执行。
- Pancake Infinity Bin：暂不自动 burn，除非 adapter 明确支持。

**Step 6: 验证**

Run:

```bash
npm run test:unit -- liquidity-page liquidity-v3-adapter liquidity-v4-adapter liquidity-uniswap-v4-adapter --reporter verbose
npm run build
```

Expected:
- 全部相关测试通过。
- 构建通过。

---

### Task 7: 清理旧 actionMode 卡片跳转逻辑

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 删除旧 actionMode 入口**

移除旧的：

- `actionMode === 'add'`
- `actionMode === 'remove'`
- 旧的添加/管理操作卡片跳转逻辑

如果需要管理内部二级视图，改为更明确的：

```ts
type LiquidityManageView = 'summary' | 'remove';
```

不要继续使用含糊的 `actionMode`。

**Step 2: 清理 CSS**

删除不再使用的旧类名，保留可复用的：

- `.liquidity-panel`
- `.liquidity-form-grid`
- `.liquidity-amount-stack`
- `.liquidity-action-card`

新增必要的：

- `.liquidity-tabs`
- `.liquidity-tab`
- `.liquidity-tab-active`

**Step 3: 验证**

Run:

```bash
rg -n "actionMode|liquidity-operation-card" src
npm run test:unit -- liquidity-page --reporter verbose
npm run build
```

Expected:
- `actionMode` 不再存在，除非有明确新命名。
- 旧操作卡片类名已删除或确认仍被使用。

---

### Task 8: 最终回归与首屏检查

**Files:**
- No required code files.

**Step 1: 全量测试**

Run:

```bash
npm run test:unit
```

Expected:
- 全部通过。

**Step 2: 构建**

Run:

```bash
npm run build
```

Expected:
- 构建通过。
- `LiquidityPage` 仍独立 chunk。
- `/swap` 主 chunk 不明显增加。

**Step 3: 空白检查**

Run:

```bash
git diff --check
```

Expected:
- 无空白错误。
- 如果仅有 LF/CRLF warning，可记录但不作为失败。

**Step 4: 手动检查**

使用 `npm run dev` 后检查：

- 管理 tab 可查询池子。
- 管理 tab 有仓位时可进入撤出/领取收益。
- 添加 tab 不查询也能显示输入框。
- 添加 tab 换币不会跳回管理 tab。
- 管理 tab 换币会清空旧查询结果但不切 tab。
- 移动端 tab 不横向溢出。

---

## Open Questions

- V3 / V4 “继续添加到已有仓位”是否本轮实现？
  - 本计划默认不实现，只保留后续扩展空间。
  - 如果要实现，需要在添加 tab 增加 `新建仓位 / 追加到已有仓位` 选择。
- Pancake Infinity Bin 是否支持安全自动清理空仓位？
  - 本计划默认不自动 burn Bin，除非 adapter 明确支持。
- 100% 撤出后的 collect/burn 是否需要用户二次确认？
  - 按当前产品方向，不做二次确认，直接拉起钱包。
