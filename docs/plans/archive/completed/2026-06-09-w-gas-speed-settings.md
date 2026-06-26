# W Gas Speed Settings Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在设置弹层中新增“默认交易速度（GWEI）”，并让用户选择的 gas 档位统一作用于 Swap 和流动性页面的全部链上操作。

**Architecture:** 新增共享 gas 设置模型、持久化、节点默认 gas 查询 hook 和交易参数覆盖 helper。`SwapSettingsDialog` 继续作为完整设置弹层复用，Swap 页面保留原入口，流动性页面在 tab 栏右侧新增设置图标入口。交易层通过统一 helper 注入 `gasPrice`，选择默认且查询失败时不传 gas 参数。

**Tech Stack:** Preact、TypeScript、Viem、Vitest、Testing Library、现有 docs 体系。

---

## 需求确认

- 设置弹层新增“默认交易速度（GWEI）”，放在“滑点上限”上方。
- `默认 (x)` 中的 `x` 来自当前连接钱包节点查询到的 gas price，单位 GWEI。
- gas 查询失败时 UI 只显示 `默认`。
- 选择默认且查询成功时，交易使用查询到的 `gasPrice`；查询失败时不传 gas 参数，让钱包/RPC 自行估算。
- 固定档位先使用当前写死值：`最低 0.05`、`标准 5`、`快速 6`、`即时 7`。
- 固定档位实现成按链配置表，后续补充不同链不同值。
- gas 设置作用于全部链上操作：Swap、授权、EIP-5792 batch、添加/移除/领取/销毁流动性、流动性授权。
- 流动性页面 tab 栏最右侧新增设置图标，打开同一个完整设置弹层。
- 代码新增注释必须使用简体中文；实现后同步 docs。

## 前置检查

**Step 1: 确认工作区干净**

Run:

```bash
git status --short
```

Expected: 没有输出，或只包含本计划相关 docs 改动。

**Step 2: 执行前阅读 docs**

Read:

```bash
Get-Content docs/project-status.md
Get-Content docs/frontend-reuse-guide.md
Get-Content docs/todo.md
```

Expected: 确认 `SwapSettingsDialog`、交易工具、流动性 TODO 的当前记录仍然有效。

---

### Task 1: Gas 设置纯逻辑与持久化

**Files:**
- Create: `src/wallet/gas-speed.ts`
- Test: `src/tests/gas-speed.test.ts`

**Step 1: Write failing tests**

覆盖：

- 默认档位 key 为 `default`。
- `getGasSpeedOptions(chainId, defaultGasPriceWei)` 能返回默认展示文案和固定档位。
- 查询失败时默认文案为 `默认`。
- 固定档位按链配置表读取。
- localStorage 按链保存用户选择。
- 非法缓存值回退到 `default`。

Run:

```bash
pnpm run test:unit -- src/tests/gas-speed.test.ts
```

Expected: FAIL，因为 `src/wallet/gas-speed.ts` 尚未存在。

**Step 2: Implement minimal logic**

建议接口：

```ts
export type GasSpeedKey = 'default' | 'lowest' | 'standard' | 'fast' | 'instant';

export interface GasSpeedPreset {
  key: Exclude<GasSpeedKey, 'default'>;
  labelKey: string;
  gwei: string;
}

export interface GasSpeedOption {
  key: GasSpeedKey;
  label: string;
  gasPriceWei?: string;
}
```

实现重点：

- 使用 `parseGwei` 将固定 GWEI 转成 wei 字符串。
- 默认 gas 使用节点返回的 wei 字符串，不做二次猜测。
- storage key 建议：`w.gasSpeed.v1:${chainId}`。
- 配置表先提供 fallback：

```ts
const fallbackGasSpeedPresets = [
  { key: 'lowest', labelKey: 'settings.gasLowest', gwei: '0.05' },
  { key: 'standard', labelKey: 'settings.gasStandard', gwei: '5' },
  { key: 'fast', labelKey: 'settings.gasFast', gwei: '6' },
  { key: 'instant', labelKey: 'settings.gasInstant', gwei: '7' },
] as const;
```

需要添加简体中文注释说明：按链配置表后续会由真实链参数补齐。

**Step 3: Run tests**

```bash
pnpm run test:unit -- src/tests/gas-speed.test.ts
```

Expected: PASS。

**Step 4: Commit**

```bash
git add src/wallet/gas-speed.ts src/tests/gas-speed.test.ts
git commit -m "feat: add gas speed settings model"
```

---

### Task 2: 节点默认 gas 查询 hook

**Files:**
- Create: `src/wallet/use-gas-speed-settings.ts`
- Test: `src/tests/use-gas-speed-settings.test.tsx`

**Step 1: Write failing tests**

覆盖：

- 有钱包 provider 时调用当前节点查询 gas price。
- 查询成功后默认选项显示 `默认 (x)`。
- 查询失败后默认选项显示 `默认`，不阻塞弹层渲染。
- chainId 或 wallet provider 变化时重新查询。
- 选择档位后写入 storage。

Run:

```bash
pnpm run test:unit -- src/tests/use-gas-speed-settings.test.tsx
```

Expected: FAIL。

**Step 2: Implement hook**

建议接口：

```ts
export function useGasSpeedSettings(input: {
  chainId: number;
  wallet?: WalletState;
}): {
  selectedGasSpeed: GasSpeedKey;
  defaultGasPriceWei?: string;
  gasOptions: GasSpeedOption[];
  gasLoading: boolean;
  onGasSpeedChange: (key: GasSpeedKey) => void;
  refreshDefaultGasPrice: () => Promise<void>;
}
```

实现重点：

- 使用 `createPublicClient({ chain: toViemChain(getChain(chainId)), transport: custom(wallet.provider) })` 查询 gas。
- 没有钱包时不查询，默认选项显示 `默认`。
- catch 后清空 `defaultGasPriceWei`，让默认逻辑不传 gas 参数。
- 添加简体中文注释说明失败回退策略。

**Step 3: Run tests**

```bash
pnpm run test:unit -- src/tests/use-gas-speed-settings.test.tsx
```

Expected: PASS。

**Step 4: Commit**

```bash
git add src/wallet/use-gas-speed-settings.ts src/tests/use-gas-speed-settings.test.tsx
git commit -m "feat: query default gas speed from wallet node"
```

---

### Task 3: 设置弹层 UI 增加默认交易速度

**Files:**
- Modify: `src/components/SwapSettingsDialog.tsx`
- Modify: `src/styles/index.css`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/swap-settings-dialog.test.tsx`

**Step 1: Write failing tests**

覆盖：

- gas 模块出现在滑点模块上方。
- 默认查询成功时显示 `默认 (0.1)` 一类文案。
- 默认查询失败时显示 `默认`。
- 点击 `快速 (6)` 调用 `onGasSpeedChange('fast')`。
- 当前选中项拥有 active 状态。

Run:

```bash
pnpm run test:unit -- src/tests/swap-settings-dialog.test.tsx
```

Expected: FAIL。

**Step 2: Extend props**

新增 props：

```ts
gasOptions: GasSpeedOption[];
selectedGasSpeed: GasSpeedKey;
gasLoading?: boolean;
onGasSpeedChange: (key: GasSpeedKey) => void;
```

**Step 3: Add UI**

位置：

- `theme-setting` 之后。
- `slippage-setting` 之前。

样式：

- 复用 `slippage-control` 的布局思路。
- 新增 `gas-speed-setting`、`gas-speed-control`、`gas-speed-option`。
- 移动端确保五个按钮不溢出，必要时 `grid-template-columns: repeat(5, minmax(0, 1fr))` 并缩小字号。

**Step 4: Add i18n keys**

建议 key：

- `settings.gasSpeedTitle`
- `settings.gasSpeedHelp`
- `settings.gasDefault`
- `settings.gasLowest`
- `settings.gasStandard`
- `settings.gasFast`
- `settings.gasInstant`

**Step 5: Run tests**

```bash
pnpm run test:unit -- src/tests/swap-settings-dialog.test.tsx
```

Expected: PASS。

**Step 6: Commit**

```bash
git add src/components/SwapSettingsDialog.tsx src/styles/index.css src/i18n/locales/zh-CN.ts src/i18n/locales/zh-TW.ts src/i18n/locales/en-US.ts src/tests/swap-settings-dialog.test.tsx
git commit -m "feat: add gas speed controls to settings dialog"
```

---

### Task 4: Swap 页面接入 gas 设置

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

覆盖：

- 打开 Swap 设置弹层能看到 gas 档位。
- 选择固定档位后重新打开仍保持选中。
- 有节点默认 gas 时显示 `默认 (x)`。

Run:

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: FAIL。

**Step 2: Wire hook**

在 `SwapPage` 中调用：

```ts
const gasSettings = useGasSpeedSettings({ chainId, wallet });
```

传给 `SwapSettingsDialog`：

```tsx
gasOptions={gasSettings.gasOptions}
selectedGasSpeed={gasSettings.selectedGasSpeed}
gasLoading={gasSettings.gasLoading}
onGasSpeedChange={gasSettings.onGasSpeedChange}
```

**Step 3: Run tests**

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: PASS。

**Step 4: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/tests/swap-page.test.tsx
git commit -m "feat: wire gas speed settings into swap page"
```

---

### Task 5: 流动性页面复用设置弹层入口

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: Write failing tests**

覆盖：

- 流动性 tab 栏最右侧存在设置按钮。
- 点击设置按钮后打开完整设置弹层。
- 弹层包含主题、默认交易速度、滑点上限。

Run:

```bash
pnpm run test:unit -- src/tests/liquidity-page.test.tsx
```

Expected: FAIL。

**Step 2: Add lazy settings dialog**

在 `LiquidityPage` 中增加：

```ts
const loadSwapSettingsDialog = () => import('../../components/SwapSettingsDialog').then((module) => module.SwapSettingsDialog);
```

新增状态：

```ts
const [settingsOpen, setSettingsOpen] = useState(false);
const [slippageBps, setSlippageBps] = useState(() => getStoredSlippageBps());
```

说明：

- 当前流动性代码里添加/移除仍有硬编码 `slippageBps: 50`，本任务应顺手改为设置值。
- 主题切换若 `LiquidityPageProps` 暂无 theme props，需要从 `AppShell` 传入，或将设置弹层的主题 props 维持 AppShell 统一入口。

**Step 3: Add settings button**

在 `.liquidity-tabs` 最右侧加按钮：

```tsx
<button class="icon-button liquidity-settings-button" type="button" aria-label={t('swap.settings')} onClick={() => setSettingsOpen(true)}>
  <SettingsIcon />
</button>
```

**Step 4: Run tests**

```bash
pnpm run test:unit -- src/tests/liquidity-page.test.tsx
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/pages/liquidity/LiquidityPage.tsx src/styles/index.css src/tests/liquidity-page.test.tsx
git commit -m "feat: reuse settings dialog on liquidity page"
```

---

### Task 6: 统一交易 gas 参数覆盖 helper

**Files:**
- Create: `src/wallet/gas-overrides.ts`
- Modify: `src/routefi/types.ts`
- Modify: `src/liquidity/types.ts`
- Test: `src/tests/gas-overrides.test.ts`

**Step 1: Write failing tests**

覆盖：

- 选择固定档位返回 `gasPrice` wei 字符串。
- 选择默认且有查询值时返回查询值。
- 选择默认且无查询值时返回空对象。
- 覆盖已有 `gasPrice/maxFeePerGas/maxPriorityFeePerGas`，避免 fee 字段混用。
- 能应用到 `TxPayload` 和 `LiquidityTxPlan`。

Run:

```bash
pnpm run test:unit -- src/tests/gas-overrides.test.ts
```

Expected: FAIL。

**Step 2: Implement helper**

建议接口：

```ts
export interface GasSpeedSelection {
  selectedGasSpeed: GasSpeedKey;
  defaultGasPriceWei?: string;
  chainId: number;
}

export function resolveGasSpeedOverrides(selection: GasSpeedSelection): {
  gasPrice?: string;
}

export function applyGasOverridesToTx<T extends {
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
}>(tx: T, overrides: { gasPrice?: string }): T
```

实现重点：

- 返回 `gasPrice` 字符串，单位 wei。
- 如果有 `gasPrice`，清理 EIP-1559 fee 字段，避免同一笔交易同时带 legacy 和 EIP-1559 fee。
- 添加简体中文注释说明选择默认失败时不传 gas 参数。

**Step 3: Extend liquidity type**

`LiquidityTxPlan` 增加可选字段：

```ts
gas?: string;
gasLimit?: string;
gasPrice?: string;
maxFeePerGas?: string;
maxPriorityFeePerGas?: string;
```

**Step 4: Run tests**

```bash
pnpm run test:unit -- src/tests/gas-overrides.test.ts
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/wallet/gas-overrides.ts src/routefi/types.ts src/liquidity/types.ts src/tests/gas-overrides.test.ts
git commit -m "feat: add shared gas override helper"
```

---

### Task 7: Swap 与 EIP-5792 batch 交易接入 gas

**Files:**
- Modify: `src/wallet/transactions.ts`
- Modify: `src/wallet/tx-batch.ts`
- Test: `src/tests/transactions.test.ts`
- Test: `src/tests/eip5792.test.ts`
- Test: `src/tests/tx-batch.test.ts`

**Step 1: Write failing tests**

覆盖：

- `submitApproveTx` 使用选择的 gas 档位。
- `submitSwapTx` 使用选择的 gas 档位。
- EIP-5792 `wallet_sendCalls` calls 带 `gasPrice`。
- 默认查询失败时交易不包含 `gasPrice`。

Run:

```bash
pnpm run test:unit -- src/tests/transactions.test.ts src/tests/eip5792.test.ts src/tests/tx-batch.test.ts
```

Expected: FAIL。

**Step 2: Extend submit options**

建议在 `submitApproveTx`、`submitSwapTx`、`submitBatchedFinalQuote` 增加 options：

```ts
interface SubmitTxOptions {
  gasOverrides?: { gasPrice?: string };
}
```

由页面层传入 `resolveGasSpeedOverrides(...)` 的结果。

**Step 3: Apply overrides before send**

在 `sendTxPayload` 里应用 helper，确保 RouteFi payload 原 fee 被用户选择覆盖。

**Step 4: Run tests**

```bash
pnpm run test:unit -- src/tests/transactions.test.ts src/tests/eip5792.test.ts src/tests/tx-batch.test.ts
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/wallet/transactions.ts src/wallet/tx-batch.ts src/tests/transactions.test.ts src/tests/eip5792.test.ts src/tests/tx-batch.test.ts
git commit -m "feat: apply gas speed to swap transactions"
```

---

### Task 8: 流动性交易接入 gas

**Files:**
- Modify: `src/liquidity/liquidity-transactions.ts`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`
- Test: `src/tests/use-liquidity-submit.test.tsx`

**Step 1: Write failing tests**

覆盖：

- 初始化池、添加流动性、授权、移除、领取手续费、销毁仓位都能收到 gas overrides。
- 流动性 batch 交易也带 gas。
- 默认查询失败时不带 gas。
- 流动性 add/remove 使用设置弹层里的滑点值，不再固定 `50`。

Run:

```bash
pnpm run test:unit -- src/tests/liquidity-page.test.tsx src/tests/use-liquidity-submit.test.tsx
```

Expected: FAIL。

**Step 2: Extend liquidity transaction functions**

建议为以下函数增加 options：

- `submitLiquidityTx`
- `submitLiquidityTxAndWait`
- `submitLiquidityApprovalTxs`
- `submitLiquidityTxWithApprovals`
- `submitLiquidityTxWithApprovalsAndWait`

options:

```ts
interface SubmitLiquidityTxOptions {
  gasOverrides?: { gasPrice?: string };
}
```

**Step 3: Apply options at all call sites**

在 `LiquidityPage` 中统一计算：

```ts
const gasOverrides = resolveGasSpeedOverrides({
  chainId,
  selectedGasSpeed: gasSettings.selectedGasSpeed,
  defaultGasPriceWei: gasSettings.defaultGasPriceWei,
});
```

所有链上提交函数都传入该对象。

**Step 4: Run tests**

```bash
pnpm run test:unit -- src/tests/liquidity-page.test.tsx src/tests/use-liquidity-submit.test.tsx
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/liquidity/liquidity-transactions.ts src/pages/liquidity/LiquidityPage.tsx src/tests/liquidity-page.test.tsx src/tests/use-liquidity-submit.test.tsx
git commit -m "feat: apply gas speed to liquidity transactions"
```

---

### Task 9: Docs 同步与 TODO 清理

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/todo.md`
- Modify: `docs/plans/README.md`

**Step 1: Update docs**

需要记录：

- `SwapSettingsDialog` 现在用于 Swap 和流动性页面，包含主题、默认交易速度、滑点。
- 新增 `src/wallet/gas-speed.ts`、`src/wallet/use-gas-speed-settings.ts`、`src/wallet/gas-overrides.ts` 作为共享交易设置能力。
- `docs/todo.md` 保留“后续补不同链 gas 固定档位配置表”。
- `docs/project-status.md` 的“滑点设置”更新为“交易设置”。

**Step 2: Verify docs no stale plan**

Run:

```bash
rg -n "滑点设置|SwapSettingsDialog|gas|默认交易速度|TODO" docs
```

Expected: 文档描述与当前实现一致，没有把已完成事项留在待办中。

**Step 3: Commit**

```bash
git add docs/project-status.md docs/frontend-reuse-guide.md docs/todo.md docs/plans/README.md docs/plans/archive/completed/2026-06-09-w-gas-speed-settings.md
git commit -m "docs: document gas speed settings plan"
```

---

### Task 10: Final verification

**Files:**
- No code changes expected.

**Step 1: Full unit tests**

```bash
pnpm run test:unit
```

Expected: PASS。

**Step 2: Production build**

```bash
pnpm run build
```

Expected: PASS。

**Step 3: Manual checks**

启动：

```bash
pnpm run dev
```

检查：

- Swap 设置弹层显示“默认交易速度（GWEI）”。
- 流动性 tab 栏最右侧设置按钮可打开同一弹层。
- 钱包已连接时默认 gas 查询成功显示 `默认 (x)`。
- gas 查询失败模拟时显示 `默认`。
- 固定档位切换后刷新页面仍保持选中。
- 提交交易前钱包弹出的 gas 参数与选择档位一致。

**Step 4: Final status**

Run:

```bash
git status --short
```

Expected: 没有未提交改动。

---

## 提交建议

按以上 Task 分批提交，避免一次性堆积大量未提交改动。推荐提交顺序：

1. `feat: add gas speed settings model`
2. `feat: query default gas speed from wallet node`
3. `feat: add gas speed controls to settings dialog`
4. `feat: wire gas speed settings into swap page`
5. `feat: reuse settings dialog on liquidity page`
6. `feat: add shared gas override helper`
7. `feat: apply gas speed to swap transactions`
8. `feat: apply gas speed to liquidity transactions`
9. `docs: document gas speed settings`

## 风险点

- RouteFi 返回的交易 payload 可能自带 fee 字段；用户选择档位后必须明确覆盖，避免同时携带 `gasPrice` 和 EIP-1559 字段。
- EIP-5792 batch calls 需要确认钱包是否接受 `gasPrice`，现有 `eip5792.ts` 已支持 `gasPrice` 转 hex。
- 流动性页面当前存在硬编码 `slippageBps: 50`，接入完整设置弹层时应同步改为用户设置值。
- 没有钱包连接时无法查询默认 gas，UI 应稳定显示 `默认`。
- 默认 gas 查询不应阻塞设置弹层打开。
