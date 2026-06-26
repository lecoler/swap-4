# W Liquidity Pair Management Implementation Plan

**Status:** 已完成。当前项目只保留 V2/V3 流动性管理；本计划中 V4 / Pancake Infinity 相关任务和历史执行记录已标记为废弃，相关代码、配置、测试和 UI 已移除。

> **Deprecated Boundary:** V4 / Pancake Infinity 流动性管理不再是当前项目范围。本文后续涉及 `pancake-v4`、`uniswap-v4`、Pancake Infinity、Bin、Permit2、PoolKey 或 V4 自动发现的段落仅作为历史记录保留，不再作为待执行计划或恢复依据。

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 构建流动性管理入口，让用户主动选择 DEX 类型与代币 A/B 后，查询官方交易对是否存在，并提供添加、管理、撤出个人流动性的能力。

**Architecture:** 流动性功能采用 `dexType` 驱动的 adapter 架构，当前只保留 `pancake-v2`、`pancake-v3`、`uniswap-v2`、`uniswap-v3`。页面不自动扫描钱包下所有池子，只在用户选定 DEX 类型与代币对后按需查询对应官方 factory / router / position manager。UI 优先复用当前已有的弹层、按钮、代币头像、选择器、金额输入、loading、复制等组件，只在确有差异时新增轻量组件。流动性页面和各 DEX adapter 必须动态加载，避免影响 `/swap` 首屏。

**Tech Stack:** Preact, TypeScript, Vite dynamic import, viem, existing wallet/token components, official PancakeSwap/Uniswap contracts.

---

## Product Rules

- 不做全自动搜索钱包所有池子。
- 用户必须先选择 `dexType`、代币 A、代币 B。
- V3 需要继续选择费率档位；V4 / Pancake Infinity 流动性管理已废弃，不再预留 hook / pool key 配置。
- 如果交易对存在，显示交易对信息和用户当前仓位，提供管理操作。
- 如果交易对不存在，显示“该交易对暂未创建”，并提供添加新交易对/初始化池子的流程。
- “撤出交易对”在 UI 文案中应表达为“撤出流动性”，因为用户不能删除官方池子，只能撤出自己的 LP / position。
- 所有 factory/router/position manager/pool manager/state view 地址必须来自项目配置，不允许写在组件里。
- 能复用当前已有 UI 组件就复用，尤其是 `BaseDialog`、`TokenSelector`、`TokenAvatar`、`AmountBox`、`LoadingInline`、`SelectControl`、`CopyIconButton`、`ExplorerIcon` 等，避免重复造组件导致 CSS/JS 体积上涨。
- 流动性页面选择代币必须复用 swap 现有的 `TokenSelector` 与同一套 token registry / token metadata / custom token 逻辑，不能维护第二份代币列表。
- 新增组件必须优先放在 `/liquidity` 动态 chunk 内，不能因为流动性页面增加而拖慢 `/swap` 首屏。

---

### Task 1: 路由懒加载与页面壳

**Files:**
- Modify: `src/layout/AppShell.tsx`
- Create: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/app-shell-liquidity-lazy.test.tsx`

**Step 1: 写路由懒加载测试**

验证 `/swap` 初始渲染时不会加载 `LiquidityPage`。

**Step 2: 改造 AppShell**

将当前 liquidity 占位页替换为动态导入：

```ts
const loadLiquidityPage = () =>
  import('../pages/liquidity/LiquidityPage').then((module) => module.LiquidityPage);
```

并只在 `activeRoute.id === 'liquidity'` 时渲染。

**Step 3: 新建页面壳**

`LiquidityPage` 第一版只包含布局容器、标题、DEX 选择区、代币对选择区和结果区占位。

**Step 4: 验证**

Run:

```bash
pnpm run test:unit -- app-shell-liquidity-lazy
pnpm run build
```

Expected:
- 测试通过。
- `/swap` 首屏构建 chunk 不包含 liquidity adapter。

---

### Task 2: DEX 类型配置规范

**Files:**
- Create: `src/liquidity/types.ts`
- Create: `src/liquidity/config/dex-config.ts`
- Create: `src/liquidity/config/pancake.ts`
- Create: `src/liquidity/config/uniswap.ts`
- Test: `src/tests/liquidity-config.test.ts`

**Step 1: 定义 dexType**

```ts
export type LiquidityDexType =
  | 'pancake-v2'
  | 'pancake-v3'
  | 'pancake-v4'
  | 'uniswap-v2'
  | 'uniswap-v3'
  | 'uniswap-v4';
```

**Step 2: 定义配置结构**

```ts
export interface LiquidityDexConfig {
  dexType: LiquidityDexType;
  chainId: number;
  label: string;
  factory?: `0x${string}`;
  router?: `0x${string}`;
  positionManager?: `0x${string}`;
  poolManager?: `0x${string}`;
  stateView?: `0x${string}`;
  quoter?: `0x${string}`;
  permit2?: `0x${string}`;
  feeTiers?: Array<{
    fee: number;
    label: string;
    tickSpacing?: number;
  }>;
  sourceUrl: string;
  verifiedAt: string;
}
```

**Step 3: 添加官方配置入口**

先只填当前项目已支持链上的配置；缺少官方地址的链保持禁用状态，不能猜地址。

**Step 4: 验证**

Run:

```bash
pnpm run test:unit -- liquidity-config
```

Expected:
- 每个 enabled 配置都有 `sourceUrl` 和 `verifiedAt`。
- V2 必须有 `factory/router`。
- V3 必须有 `factory/positionManager/feeTiers`。
- V4 必须有 `poolManager/positionManager/stateView` 或明确 disabled reason。

---

### Task 3: Adapter 注册表

**Files:**
- Create: `src/liquidity/adapters/liquidity-adapter.ts`
- Create: `src/liquidity/adapters/liquidity-adapter-registry.ts`
- Test: `src/tests/liquidity-adapter-registry.test.ts`

**Step 1: 定义统一 adapter 接口**

```ts
export interface LiquidityAdapter {
  dexType: LiquidityDexType;
  getPool(input: LiquidityPairInput): Promise<LiquidityPoolLookupResult>;
  getUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult>;
  buildAddLiquidityTx(input: BuildAddLiquidityInput): Promise<LiquidityTxPlan>;
  buildRemoveLiquidityTx(input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan>;
  buildCollectFeesTx?(input: BuildCollectFeesInput): Promise<LiquidityTxPlan>;
}
```

**Step 2: 动态加载 adapter**

根据 `dexType` 动态 import：

```ts
if (dexType === 'pancake-v2') return import('./v2/pancake-v2-adapter');
```

**Step 3: 验证**

Run:

```bash
pnpm run test:unit -- liquidity-adapter-registry
```

Expected:
- 未选择流动性页面时不加载任何 adapter。
- 选择具体 dexType 时只加载对应 adapter。

---

### Task 4: V2 交易对查询与管理

**Files:**
- Create: `src/liquidity/adapters/v2/v2-abis.ts`
- Create: `src/liquidity/adapters/v2/v2-adapter-base.ts`
- Create: `src/liquidity/adapters/v2/pancake-v2-adapter.ts`
- Create: `src/liquidity/adapters/v2/uniswap-v2-adapter.ts`
- Test: `src/tests/liquidity-v2-adapter.test.ts`

**Step 1: 查询交易对**

使用官方 factory：

```ts
factory.getPair(tokenA, tokenB)
```

返回零地址则表示交易对不存在。

**Step 2: 查询用户仓位**

如果 pair 存在：
- 读取 LP `balanceOf(account)`
- 读取 `totalSupply`
- 读取 `getReserves`
- 计算用户份额和可撤出数量

**Step 3: 添加流动性**

构造官方 router 调用：
- ERC20/ERC20：`addLiquidity`
- 原生币参与：`addLiquidityETH` 或对应链 native wrapper 版本

**Step 4: 撤出流动性**

构造官方 router 调用：
- ERC20/ERC20：`removeLiquidity`
- 原生币参与：`removeLiquidityETH`

**Step 5: 验证**

Run:

```bash
pnpm run test:unit -- liquidity-v2-adapter
```

Expected:
- pair 不存在时返回 `missing`。
- pair 存在时能返回 LP balance 与池子储备。
- 添加/撤出 tx 使用配置里的官方 router。

---

### Task 5: V3 交易对查询与管理

**Files:**
- Create: `src/liquidity/adapters/v3/v3-abis.ts`
- Create: `src/liquidity/adapters/v3/v3-adapter-base.ts`
- Create: `src/liquidity/adapters/v3/pancake-v3-adapter.ts`
- Create: `src/liquidity/adapters/v3/uniswap-v3-adapter.ts`
- Create: `src/liquidity/math/ticks.ts`
- Test: `src/tests/liquidity-v3-adapter.test.ts`

**Step 1: 查询交易对**

使用官方 V3 factory：

```ts
factory.getPool(tokenA, tokenB, fee)
```

**Step 2: 查询用户仓位**

只在用户选定 pair + fee 后读取 position manager 里的用户 NFT，并过滤 token0/token1/fee/tick 区间。第一版允许只显示当前可识别 position；不做全钱包全池扫描 UI。

**Step 3: 添加流动性**

构造 NonfungiblePositionManager mint / create-and-initialize 流程。

**Step 4: 管理流动性**

支持：
- `decreaseLiquidity`
- `collect`
- liquidity 为 0 且 fees 已收完时 `burn`

**Step 5: 验证**

Run:

```bash
pnpm run test:unit -- liquidity-v3-adapter
```

Expected:
- fee tier 必选。
- tick 必须按 tickSpacing 对齐。
- 所有 tx 目标地址来自配置。

---

### Task 6: V4 交易对查询与管理

**Files:**
- Create: `src/liquidity/adapters/v4/v4-abis.ts`
- Create: `src/liquidity/adapters/v4/v4-adapter-base.ts`
- Create: `src/liquidity/adapters/v4/pancake-v4-adapter.ts`
- Create: `src/liquidity/adapters/v4/uniswap-v4-adapter.ts`
- Create: `src/liquidity/math/pool-key.ts`
- Test: `src/tests/liquidity-v4-adapter.test.ts`

> Current boundary: V4 is implemented through separate Pancake Infinity and Uniswap V4 adapters. Pancake Infinity BSC supports
> CL/Bin pool query, initialization, add liquidity and manual position management. Uniswap V4 supports configured official
> Ethereum/BSC deployments with CL pool query, initialization, add liquidity and manual NFT position management.

**Step 1: 定义 PoolKey**

V4 使用完整 PoolKey：

```ts
export interface LiquidityV4PoolKey {
  currency0: `0x${string}`;
  currency1: `0x${string}`;
  fee: number;
  tickSpacing: number;
  hooks: `0x${string}`;
}
```

**Step 2: 查询池子**

用官方 PoolManager / StateView 查询 pool 是否已初始化、当前价格、流动性。

**Step 3: 添加流动性**

通过官方 PositionManager 构造 add/mint calldata。第一版默认 `hooks = ZERO_ADDRESS`，后续按配置扩展。

**Step 4: 撤出/收取**

通过官方 PositionManager 构造 decrease/burn/collect/take 流程。

**Step 5: 验证**

Run:

```bash
pnpm run test:unit -- liquidity-v4-pool-key
```

Expected:
- PoolKey 排序稳定。
- hook 地址参与 poolId 计算。
- Pancake Infinity 的 `poolManager`、`fee`、`parameters` 都参与 poolId 计算。
- tx 目标地址来自配置。该项在 V4 adapter 真正启用时补测。

---

### Task 7: 流动性页面 UI

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Create: `src/components/liquidity/LiquidityDexSelector.tsx`
- Create: `src/components/liquidity/LiquidityPairSelector.tsx`
- Create: `src/components/liquidity/LiquidityPoolStatus.tsx`
- Create: `src/components/liquidity/LiquidityPositionPanel.tsx`
- Create: `src/components/liquidity/LiquidityActionPanel.tsx`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: 页面布局**

UI 顺序：
1. DEX 类型选择
2. 代币 A / 代币 B 选择
3. V3/V4 fee tier / hooks 选项
4. 查询结果
5. 添加或管理操作

实现时优先复用现有组件：

- DEX 类型选择优先复用 `SelectControl`。
- 代币 A/B 选择必须复用 swap 已有 `TokenSelector`、`TokenAvatar` 和当前 token registry，不单独实现流动性专用代币列表。
- 输入数量优先复用 `AmountBox` 的视觉规范；若业务差异较大，再抽出共享金额输入基础组件。
- 弹层优先复用 `BaseDialog`。
- 地址展示优先复用 `TokenAddressLine`、`CopyIconButton`、`ExplorerIcon`。
- loading 优先复用 `LoadingInline`。

**Step 2: 交易对不存在状态**

显示：
- `该交易对暂未创建`
- `添加新交易对`

**Step 3: 交易对存在状态**

显示：
- pool 地址
- 当前价格
- 池子流动性
- 用户份额
- 可撤出数量
- 手续费待领取

**Step 4: 国际化**

新增 `liquidity.*` 文案，不允许组件内直接写展示中文。

**Step 5: 验证**

Run:

```bash
pnpm run test:unit -- liquidity-page
```

Expected:
- 没选 DEX/代币时不查询。
- 选定后才加载 adapter 并查询。
- 中文/繁中/英文都存在对应文案。

---

### Task 8: 首屏和回归验证

**Files:**
- Inspect: `dist/`
- Inspect: `src/layout/AppShell.tsx`
- Test: existing tests

**Step 1: 生产构建**

Run:

```bash
pnpm run build
```

Expected:
- 构建通过。
- `/swap` 首屏不加载 liquidity adapter chunk。
- `/swap` 首屏不因为 liquidity UI 新增额外业务 chunk；如必须新增共享组件，应确认该组件本身足够轻量。

**Step 2: 单元测试**

Run:

```bash
pnpm run test:unit
```

Expected:
- 全部通过。

**Step 3: 差异检查**

Run:

```bash
git diff --check
```

Expected:
- 无空白错误。

**Step 4: 计划维护**

如果实现过程中发现 Pancake V4 官方配置与 Uniswap V4 差异较大，需要在本计划中补充 `pancake-v4` 的具体配置和功能限制。

---

## Historical V4 Decisions

- 以下 V4 / Pancake Infinity 决策已废弃，仅作为历史记录保留，不再进入当前实现或 TODO。
- 当前有效范围只保留 V2/V3 流动性管理。

## Execution Boundary

- V2 已进入可提交交易的基础版本：支持交易对查询、仓位读取、添加/撤出 tx 构造、授权检查与钱包提交。
- V3 已进入第一版可提交交易基础版本：支持交易对查询、缺失池子初始化、默认全区间或原始 tick 区间添加流动性、自动发现当前钱包在已选 pair + fee 下的 position、撤出流动性、领取手续费和销毁空仓位。
- V3 已补充“按价格输入上下界”的友好区间 UI；价格输入会自动换算为按 tickSpacing 对齐的 raw tick，用户仍可手动编辑 raw tick。
- V4 / Pancake Infinity 流动性管理曾在历史批次中实现并隐藏；当前已废弃并移除相关配置、adapter、仓位自动发现、Bin 输入和交易构造代码。

---

## Execution Progress

### 2026-06-06 Batch 1

- Completed Task 1: `/liquidity` route now lazy-loads `LiquidityPage`; `/swap` first screen does not load the liquidity page module.
- Completed Task 2: Added `LiquidityDexType` and official-address config structure. Enabled only confirmed PancakeSwap V2/V3 on BSC and Uniswap V2/V3 on Ethereum; Pancake/Uniswap V4 remain disabled until official per-chain addresses are confirmed.
- Completed Task 3: Added the liquidity adapter interface and registry with lazy loader injection.
- Supplemented the plan and implementation so liquidity token selection reuses the swap `TokenSelector` and the same token registry/custom-token list instead of maintaining a second token list.
- Verification:
  - `pnpm run test:unit -- app-shell-liquidity-lazy liquidity-config liquidity-adapter-registry` passed.
  - `pnpm run build` passed.
  - Build output contains a separate `LiquidityPage` chunk.

### 2026-06-06 Batch 2

- Completed Task 4 foundation: added shared V2 ABI definitions and `V2LiquidityAdapter`.
- V2 adapter supports:
  - official factory `getPair(tokenA, tokenB)` lookup;
  - LP `balanceOf` / `totalSupply` / `getReserves` / `token0` / `token1` reads;
  - user share and withdrawable reserve calculation;
  - official router `addLiquidity` / `addLiquidityETH` tx planning;
  - official router `removeLiquidity` / `removeLiquidityETH` tx planning.
- Added `wrappedNative` to enabled V2 configs so native BNB/ETH selection maps to WBNB/WETH for factory/router operations.
- Added default lazy adapter loaders for `pancake-v2` and `uniswap-v2`; these are only loaded when requested and do not enter `/swap` first-screen bundle.
- Verification:
  - `pnpm run test:unit -- liquidity-page app-shell-liquidity-lazy liquidity-config liquidity-adapter-registry liquidity-v2-adapter swap-page` passed.
  - `pnpm run test:unit` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 3

- Updated liquidity token-pair selection UI to reuse the same `TokenSelectButton` visual used by the swap input token selector.
- The token-pair layout is now `选择代币 + 选择代币`, with a lightweight CSS plus icon between the two shared token buttons.
- Extracted `TokenSelectButton` from `AmountBox` so swap and liquidity share the same token select button component.
- Added `aria-label` to the shared token button to avoid duplicated accessible names from token image alt text.
- Continued Task 7 foundation: once `dexType` + token A + token B are selected, the page lazy-loads the selected DEX adapter and queries whether the pair exists.
- Added lightweight states for:
  - waiting for token pair;
  - checking pair;
  - pair exists;
  - pair missing;
  - adapter not connected yet.
- Verification:
  - `pnpm run test:unit -- liquidity-page app-shell-liquidity-lazy liquidity-config liquidity-adapter-registry liquidity-v2-adapter` passed.
  - `pnpm run test:unit` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 4

- Completed Task 5 foundation: added shared V3 factory/pool ABI definitions and `V3LiquidityAdapter`.
- V3 adapter currently supports pair lookup only:
  - maps native BNB/ETH to WBNB/WETH via config;
  - calls official factory `getPool(tokenA, tokenB, fee)`;
  - reads pool `token0`, `token1`, and current `liquidity` when the pool exists.
- Added default lazy adapter loaders for `pancake-v3` and `uniswap-v3`.
- Added `wrappedNative` to enabled V3 configs.
- Added fee tier selector to the liquidity page. It is shown only when the selected DEX config has fee tiers.
- Deferred V3 add/remove liquidity tx planning until the page has explicit tick range / position id interaction. Current adapter methods intentionally throw for V3 add/remove to avoid constructing unsafe or incomplete transactions.
- Verification:
  - `pnpm run test:unit -- liquidity-v3-adapter --reporter verbose` passed.
  - `pnpm run test:unit` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 5

- Continued Task 7 UI foundation.
- Passed `wallet.account` from `AppShell` into the lazy-loaded `LiquidityPage`.
- Once a selected pair exists and a wallet is connected, the page now reads the user position through the selected adapter.
- Added lightweight position states:
  - connect wallet to view position;
  - reading position;
  - no position;
  - LP balance;
  - pool share.
- V2 positions use the existing adapter `getUserPosition`; V3 currently returns no position until explicit position id / tick range UI is added.
- Verification:
  - `pnpm run test:unit -- liquidity-page app-shell-liquidity-lazy liquidity-config liquidity-adapter-registry liquidity-v2-adapter liquidity-v3-adapter` passed.
  - `pnpm run test:unit` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 6

- Added a lightweight V2 liquidity action panel to `LiquidityPage`.
- V2 action panel supports:
  - entering token A amount and token B amount;
  - building V2 add-liquidity tx plan through the selected adapter;
  - entering remove percentage;
  - building V2 remove-liquidity tx plan through the selected adapter;
  - checking ERC20 token allowance before add liquidity;
  - checking LP token allowance before remove liquidity;
  - submitting approval tx first when allowance is insufficient and waiting for receipt before submitting router tx;
  - lazy-loading `liquidity-transactions` only when the user submits an action;
  - submitting the generated tx through the connected wallet.
- Added `submitLiquidityTx` as a small liquidity-specific transaction helper so liquidity tx submission does not depend on swap `FinalQuote`.
- V3/V4 action panel currently displays the adapter unavailable state, because V3 still needs explicit tick range / position id interaction and V4 remains disabled until official addresses are confirmed.
- Verification:
  - `pnpm run test:unit -- liquidity-page app-shell-liquidity-lazy liquidity-config liquidity-adapter-registry liquidity-v2-adapter liquidity-v3-adapter` passed.
  - `pnpm run test:unit` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 7

- Continued Task 5 and completed the first usable V3 transaction layer by referencing the MuskSwap V3 flow:
  - MuskSwap uses `NonfungiblePositionManager.addCallParameters/removeCallParameters/collectCallParameters`; W keeps the same parameter model but encodes the minimal ABI inside the lazily loaded V3 adapter chunk to avoid adding SDK weight to the swap first screen.
  - V3 pool lookup remains through official factory `getPool(tokenA, tokenB, fee)`.
  - V3 add liquidity now builds `NonfungiblePositionManager.mint` calldata.
  - V3 add liquidity first version defaults to full-range ticks, aligned by the selected fee tier `tickSpacing`.
  - V3 remove liquidity now builds `decreaseLiquidity` calldata by user-provided position id.
  - V3 collect fees now builds `collect` calldata by user-provided position id.
  - V3 position reading supports a user-provided position id and verifies owner/token0/token1/fee before showing it as the active position.
- Updated `LiquidityPage` V3 UI:
  - V3 add liquidity reuses the existing amount inputs and token selector.
  - V3 remove/collect requires position id instead of scanning all NFT positions.
  - V3 approvals use official `positionManager`, while V2 approvals still use official router.
- Added `src/liquidity/math/ticks.ts` for shared full-range tick calculation.
- Verification:
  - `pnpm run test:unit -- liquidity-v3-adapter liquidity-page` passed.
  - `pnpm run build` passed.
  - `pnpm run test:unit` passed.
  - `git diff --check` passed with only existing CRLF conversion warnings.

### 2026-06-06 Batch 8

- Updated the shared token selector behavior used by swap and liquidity:
  - the currently selected token is pinned to the top of the full token list;
  - common tokens are merged into the selector token list as a fallback supplement, even if the caller did not pre-merge them;
  - token list merging still deduplicates by `chainId + address`.
- Updated V3 position handling so users no longer need to manually type `positionId`:
  - V3 adapter now reads `balanceOf(account)` and `tokenOfOwnerByIndex(account, index)` from the official position manager;
  - each discovered NFT calls `positions(tokenId)` and filters by the currently selected token0/token1/fee;
  - the page auto-selects the first matching position, and shows a lightweight position selector only when multiple matching positions exist;
  - remove liquidity and collect fees use the selected discovered position id internally.
- Kept the scan bounded to the first 50 NFTs under the selected position manager to avoid turning the liquidity page into a heavy account-wide scanner.
- Verification:
  - `pnpm run test:unit -- liquidity-v3-adapter liquidity-page token-selector token-selector-model` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 9

- Continued Task 5 and completed the remaining safe V3 management improvements:
  - V3 add liquidity now exposes optional raw tick lower / tick upper inputs in the page.
  - Tick inputs default to the selected fee tier full range and are validated against `tickSpacing` before calldata is built.
  - V3 adapter rejects invalid or misaligned tick ranges instead of sending unsafe `mint` calldata.
  - V3 empty-position cleanup now supports `NonfungiblePositionManager.burn(tokenId)`.
  - The page adds a “销毁空仓位” action that uses the currently auto-discovered/selected V3 position id.
- Kept V3 range UI intentionally raw-tick based for this batch. A later user-facing price-range editor should convert price bounds to ticks and validate pool initialization state.
- Verification:
  - `pnpm run test:unit -- liquidity-v3-adapter liquidity-page token-selector token-selector-model` passed.

### 2026-06-06 Batch 10

- Continued Task 7 page behavior and safety details:
  - Existing pool state now shows pool address, reserves and total liquidity when the adapter returns those fields.
  - Connected wallet position state now additionally shows withdrawable token amounts when available.
  - Missing V2 pair state keeps the add-liquidity action available, because the official V2 router can create the pair during add liquidity.
  - Missing V3 pool state no longer exposes the add-liquidity submit path, because V3 pool initialization still needs explicit initial price / sqrtPriceX96 support.
  - V3 pool lookup loading state no longer flashes the generic adapter-unavailable message.
- Verification:
  - `pnpm run test:unit -- liquidity-page liquidity-v2-adapter liquidity-v3-adapter token-selector` passed.
  - `pnpm run build` passed; `LiquidityPage` remains a separate lazy chunk.

### 2026-06-06 Batch 11

- Referenced MuskSwap / Pancake V3 SDK flow for missing V3 pool initialization:
  - MuskSwap uses `createAndInitializePoolIfNecessary` before `mint`, then wraps multiple calldata entries through `NonfungiblePositionManager.multicall`.
  - W implemented the same minimal calldata model directly in the lazily loaded V3 adapter, without importing the full SDK into the swap first screen.
- Added lightweight V3 price math:
  - sort tokenA/tokenB into V3 token0/token1 using the wrapped native address;
  - encode user-entered initial price direction as `1 token0 = ? token1`;
  - convert the human price to raw-unit ratio and `sqrtPriceX96`.
- Updated V3 missing-pool UI:
  - missing V3 pool now shows an initial price input;
  - submit builds `multicall([createAndInitializePoolIfNecessary, mint])`;
  - existing V3 pools still use the normal single `mint` calldata path.
- Verification:
  - `pnpm run test:unit -- liquidity-v3-adapter liquidity-page liquidity-v2-adapter token-selector` passed.
  - `pnpm run build` passed; V3 initialization code stays in the V3 adapter / liquidity lazy chunks.

### 2026-06-06 Batch 12

- Referenced MuskSwap `packages/v4-sdk` and confirmed Pancake Infinity V4 uses a pool key with:
  - `currency0`
  - `currency1`
  - `hooks`
  - `poolManager`
  - `fee`
  - encoded `parameters`
- Added `src/liquidity/math/pool-key.ts` as a lightweight V4 foundation:
  - stable currency sorting;
  - hook-registration bitset encoding;
  - Pancake Infinity CL `tickSpacing` parameter encoding;
  - Pancake Infinity Bin `binStep` parameter encoding;
  - encoded PoolKey building;
  - Pancake Infinity style pool id calculation.
- Added `src/tests/liquidity-v4-pool-key.test.ts`.
- Kept V4 adapters and all V4 user actions disabled because:
  - Pancake Infinity has separate CL/BIN pool manager semantics and `parameters`;
  - Uniswap V4 uses a different pool key / state view model;
  - official per-chain deployed addresses and position-manager calldata must be confirmed before enabling transactions.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-pool-key --reporter verbose` passed.

### 2026-06-06 Batch 13

- Queried PancakeSwap official sources:
  - Developer docs confirm Infinity has the three-layer architecture: Vault, Pool Managers and Hooks.
  - Developer docs confirm initial AMM pool managers include CLPoolManager and BinPoolManager.
  - Developer docs describe PoolKey fields as `currency0/currency1/hooks/poolManager/fee/parameters` and PoolId as `keccak256(abi.encode(poolKey))`.
  - Official `pancakeswap/infinity-periphery` BSC mainnet config provides the deployed Infinity periphery/core addresses.
- Updated `pancake-v4` config:
  - renamed label to `PancakeSwap Infinity`;
  - added official BSC `vault`, `permit2`, `clPoolManager`, `binPoolManager`, `clPositionManager`, `binPositionManager`, `clQuoter`, `binQuoter`, `mixedQuoter`, `clTickLens`, and `binPositionManagerHelper`;
  - added Pancake Infinity CL fee/tick presets from the authorized MuskSwap source;
  - kept `enabled: false` because adapter transaction flow is not complete.
- Updated config validation:
  - `pancake-v4` validates against the Pancake Infinity CL/BIN address model;
  - `uniswap-v4` still validates against the Uniswap V4 `poolManager/positionManager/stateView` model.
- Added config regression coverage so official Pancake Infinity addresses remain present but disabled until the adapter is ready.

### 2026-06-06 Batch 14

- Added a minimal Pancake Infinity CL read adapter in a V4 lazy chunk:
  - builds Pancake Infinity PoolKey from selected tokens, fee tier and official `clPoolManager`;
  - calculates PoolId with the same `keccak256(abi.encode(poolKey))` model as Pancake Infinity;
  - reads `CLPoolManager.getSlot0(poolId)` and `CLPoolManager.getLiquidity(poolId)`;
  - returns `missing` when the pool is not initialized or the read reverts;
  - returns `poolId`, token0/token1 and total liquidity when the pool exists.
- Added a minimal V4 ABI file with only the read functions required for the current batch.
- Registered `pancake-v4` in the adapter registry as a lazy loader, while keeping the DEX config disabled so users cannot enter incomplete V4 trading flows from the UI yet.
- V4 add/remove transaction methods intentionally throw `not implemented` until Permit2 + PositionManager `modifyLiquidities` action encoding is complete.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-v4-pool-key liquidity-config liquidity-adapter-registry --reporter verbose` passed.

### 2026-06-06 Batch 15

- Completed the first friendly V3 price-range UI:
  - users can enter lower/upper prices in the direction `1 token0 = ? token1`;
  - the page converts price inputs into raw V3 ticks;
  - lower price aligns down to the selected fee tier `tickSpacing`;
  - upper price aligns up to the selected fee tier `tickSpacing`;
  - manual raw tick inputs are still available as an advanced fallback.
- Added shared tick math:
  - `priceToUsableTick`
  - decimals-aware token0/token1 raw price conversion
  - invalid price rejection
- Updated i18n for English, Simplified Chinese and Traditional Chinese.
- Verification:
  - `pnpm run test:unit -- liquidity-ticks liquidity-page liquidity-v3-adapter --reporter verbose` passed.

### 2026-06-06 Batch 16

- Extended Pancake Infinity V4 config and read adapter to cover both CL and Bin pools:
  - added `poolKind` to liquidity fee tiers;
  - added CL presets with `tickSpacing`;
  - added Bin presets with `binStep`;
  - added optional `poolKind` to `LiquidityPairInput` so future UI can explicitly choose CL or Bin even when fee values overlap.
- Added minimal Bin PoolManager ABI:
  - `getSlot0(poolId)`;
  - `getBin(poolId, activeId)`.
- Updated Pancake Infinity adapter:
  - `poolKind: 'CL'` keeps reading `CLPoolManager.getSlot0/getLiquidity`;
  - `poolKind: 'Bin'` reads `BinPoolManager.getSlot0`, then reads active bin reserves through `getBin`;
  - Bin result returns `poolId`, token0/token1 and active bin `reserve0/reserve1`;
  - transaction methods remain disabled.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-v4-pool-key liquidity-config --reporter verbose` passed.

### 2026-06-06 Batch 17

- Updated the liquidity page fee-tier data path for Pancake Infinity readiness:
  - fee tier option values now preserve `poolKind + fee`, for example `CL:335` and `Bin:335`;
  - V2/V3 continue to use the old numeric fee value;
  - all adapter calls now pass both `fee` and `poolKind`;
  - this prevents future V4 UI from accidentally selecting CL when the user selected a Bin tier with the same fee.
- Pancake Infinity remains disabled in UI, so this change only prepares the data channel and does not expose incomplete V4 actions.

### 2026-06-06 Batch 18

- Continued Task 6 using PancakeSwap official Infinity docs and official `Actions.sol` constants.
- Added a lightweight Pancake Infinity PositionManager planner inside the V4 adapter lazy boundary:
  - builds `abi.encode(actions, params)` payloads for `CL_MINT_POSITION`;
  - builds `abi.encode(actions, params)` payloads for `BIN_ADD_LIQUIDITY`;
  - appends `CLOSE_CURRENCY` for both pool currencies;
  - builds final `modifyLiquidities(bytes,uint256)` calldata.
- Corrected Bin action encoding against official source:
  - `CL_MINT_POSITION = 0x02`;
  - `CLOSE_CURRENCY = 0x12`;
  - `BIN_ADD_LIQUIDITY = 0x19`.
- V4 transaction UI remains disabled because Permit2 signing, amount-to-liquidity calculation, native-token sweep handling, increase/decrease/burn flows and exact slippage math are still not complete.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-position-planner liquidity-v4-adapter liquidity-v4-pool-key --reporter verbose` passed.

### 2026-06-06 Batch 19

- Continued Task 6 official Pancake Infinity PositionManager planner.
- Added remove-side payload builders inside the V4 lazy adapter boundary:
  - `CL_DECREASE_LIQUIDITY + TAKE_PAIR`;
  - `CL_BURN_POSITION + TAKE_PAIR`;
  - `BIN_REMOVE_LIQUIDITY + TAKE_PAIR`.
- Added official action constants used by the new builders:
  - `CL_DECREASE_LIQUIDITY = 0x01`;
  - `CL_BURN_POSITION = 0x03`;
  - `TAKE_PAIR = 0x11`;
  - `BIN_REMOVE_LIQUIDITY = 0x1a`.
- Kept V4 UI and adapter transaction methods disabled. The new layer only serializes official payloads; it does not yet solve Permit2, liquidity amount math, user position discovery, native settlement, or slippage calculation.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-position-planner liquidity-v4-adapter liquidity-v4-pool-key --reporter verbose` passed.

### 2026-06-06 Batch 20

- Continued Task 6 using Uniswap official V4 deployment docs.
- Added official Uniswap V4 deployment addresses to the liquidity config while keeping the DEX disabled:
  - Ethereum mainnet `PoolManager`, `PositionManager`, `Quoter`, `StateView`, `Permit2`;
  - BNB Chain `PoolManager`, `PositionManager`, `Quoter`, `StateView`, `Permit2`.
- Kept `uniswap-v4` disabled on both chains because the Uniswap V4 adapter, PoolKey/StateView read path, PositionManager calldata, Permit2 flow and UI gating are not implemented yet.
- Verification:
  - `pnpm run test:unit -- liquidity-config --reporter verbose` passed.

### 2026-06-06 Batch 21

- Continued Pancake Infinity Bin liquidity preparation by referencing the authorized Pancake/MuskSwap V4 SDK logic.
- Added lightweight Bin distribution math in the liquidity module:
  - derives absolute bin ids from `activeId`, left-side Y bin count and right-side X bin count;
  - derives relative `deltaIds`;
  - derives `distributionX` and `distributionY` using `1e18` precision.
- Added a planner convenience helper that builds `BIN_ADD_LIQUIDITY` payloads from `activeId + binCountX + binCountY`, so the future UI does not need to manually assemble `deltaIds/distribution`.
- This remains pure calculation and payload serialization. It does not enable Pancake Infinity UI or submit V4 transactions.
- Verification:
  - `pnpm run test:unit -- liquidity-bin-liquidity liquidity-v4-position-planner --reporter verbose` passed.

### 2026-06-06 Batch 22

- Added a minimal V4 Permit2 helper layer inside the V4 adapter boundary:
  - minimal `allowance(owner, token, spender)` ABI;
  - minimal `approve(token, spender, amount, expiration)` ABI and calldata builder;
  - minimal `permit(owner, PermitSingle, signature)` ABI and calldata builder;
  - `PermitSingle` EIP-712 typed data builder with the `Permit2` domain.
- This prepares the required V4 approval/signature flow without triggering wallet prompts or enabling V4 UI.
- V4 still remains disabled until the UI explicitly orchestrates:
  - ERC20 approve to Permit2 when needed;
  - Permit2 allowance read;
  - Permit2 signature request;
  - PositionManager calldata submission.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-permit2 liquidity-bin-liquidity liquidity-v4-position-planner --reporter verbose` passed.

### 2026-06-06 Batch 23

- Continued V4 CL transaction preparation by adding lightweight concentrated-liquidity math to the shared tick module:
  - `getSqrtRatioAtTick`;
  - exported `Q96`, `MIN_TICK`, `MAX_TICK`;
  - `maxLiquidityForAmounts` using the same branch model as Pancake/Uniswap V3-style CL pools.
- This enables future Pancake Infinity CL mint planning to derive `liquidity` from:
  - current `sqrtPriceX96`;
  - lower/upper ticks;
  - token0/token1 raw amounts.
- The implementation remains pure math and does not enable V4 UI or submit transactions.
- Verification:
  - `pnpm run test:unit -- liquidity-ticks liquidity-v4-position-planner liquidity-v4-adapter --reporter verbose` passed.

### 2026-06-06 Batch 24

- Extended the generic liquidity pool lookup result with optional V4 state fields:
  - `sqrtPriceX96`;
  - `currentTick`;
  - `activeId`.
- Updated the Pancake Infinity read adapter:
  - CL pool reads now return current `sqrtPriceX96` and `currentTick` from `CLPoolManager.getSlot0`;
  - Bin pool reads now return the current `activeId` from `BinPoolManager.getSlot0`.
- This prepares the adapter to build CL liquidity and Bin distribution transactions using current pool state. It is still read-only and does not enable V4 UI.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-page liquidity-ticks --reporter verbose` passed.

### 2026-06-06 Batch 25

- Continued Pancake Infinity V4 CL add-liquidity transaction preparation while keeping V4 disabled in UI.
- The Pancake Infinity adapter can now build a CL add-liquidity tx plan:
  - reads current CL pool `sqrtPriceX96` before building the transaction;
  - uses selected or full-range ticks aligned by the fee tier `tickSpacing`;
  - derives `liquidity` from current price, tick range and token0/token1 raw amounts;
  - applies slippage to the liquidity calculation while keeping original amounts as the max input amounts;
  - builds official `CL_MINT_POSITION + CLOSE_CURRENCY + CLOSE_CURRENCY` planner payload;
  - wraps the payload through official `modifyLiquidities(bytes,uint256)` on `clPositionManager`.
- Bin add-liquidity remains disabled in the adapter because the UI still needs explicit Bin range selection and the final Permit2/settlement flow before it is safe to expose.
- Pancake Infinity remains disabled in config/UI, so this batch only advances the lazy V4 adapter chunk and does not affect `/swap` first-screen behavior.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-v4-position-planner liquidity-ticks --reporter verbose` passed.

### 2026-06-06 Batch 26

- Continued Task 6 by adding a lightweight Uniswap V4 read-only adapter while keeping Uniswap V4 disabled in UI.
- Added Uniswap V4 PoolKey helpers:
  - stable `currency0/currency1` sorting;
  - default zero hook support;
  - `keccak256(abi.encode(PoolKey))` PoolId calculation;
  - Uniswap V4 PoolKey intentionally excludes Pancake Infinity `poolManager` and `parameters`.
- Added minimal Uniswap V4 StateView ABI:
  - `getSlot0(poolId)`;
  - `getLiquidity(poolId)`.
- Added `UniswapV4Adapter`:
  - queries official `StateView` using the computed PoolId;
  - returns current `sqrtPriceX96`, `currentTick` and active liquidity when the pool exists;
  - returns `missing` when the StateView read reverts or the pool is not initialized;
  - keeps add/remove liquidity transaction methods disabled until the Uniswap V4 PositionManager and Permit2 flow are implemented.
- Added Uniswap V4 standard fee tiers to the disabled config so the read adapter can be tested and the future UI has a stable option model.
- Registered `uniswap-v4` as a lazy adapter loader. Since the config remains disabled, this does not expose Uniswap V4 in the page or affect `/swap` first-screen behavior.
- Verification:
  - `pnpm run test:unit -- liquidity-uniswap-v4-adapter liquidity-v4-pool-key liquidity-adapter-registry liquidity-config --reporter verbose` passed.

### 2026-06-06 Batch 27

- Continued Pancake Infinity V4 Bin transaction preparation by referencing the authorized MuskSwap/Pancake v4-sdk `BinFungiblePositionManager.addLiquidity` calldata model.
- Added optional Bin range inputs to `BuildAddLiquidityInput`:
  - `binCountX`;
  - `binCountY`;
  - `idSlippage`.
- Added a minimal `infinityBinPositionManagerAbi` with only `addLiquidity`.
- Updated the Pancake Infinity adapter:
  - `poolKind: 'Bin'` now reads the current `activeId` from `BinPoolManager`;
  - derives default or caller-provided `deltaIds/distributionX/distributionY`;
  - applies slippage to `amount0Min/amount1Min`;
  - builds direct `BinFungiblePositionManager.addLiquidity` calldata;
  - sends native value when one side is native.
- Pancake Infinity V4 remains disabled in config/UI. The adapter-level Bin transaction builder is not exposed until the page has explicit Bin range controls and V4 authorization/settlement handling.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-bin-liquidity liquidity-v4-position-planner --reporter verbose` passed.

### 2026-06-06 Batch 28

- Continued Pancake Infinity V4 Bin management preparation.
- Added optional Bin remove inputs to `BuildRemoveLiquidityInput`:
  - `binIds`;
  - `binAmounts`;
  - `amount0MinRaw`;
  - `amount1MinRaw`.
- Extended the minimal `infinityBinPositionManagerAbi` with `removeLiquidity`.
- Updated the Pancake Infinity adapter:
  - `poolKind: 'Bin'` can now build direct `BinFungiblePositionManager.removeLiquidity` calldata;
  - applies `percentBps` to caller-provided ERC1155 bin amounts;
  - uses explicit `amount0MinRaw/amount1MinRaw` as minimum outputs;
  - keeps CL remove explicitly unimplemented.
- Important boundary:
  - Bin positions are ERC1155 ids. Without an indexer or event-derived id list, the frontend cannot lightly discover all user bin tokenIds from only a wallet address.
  - This adapter method therefore requires explicit `binIds/binAmounts` and remains hidden from UI until a proper position discovery or import flow is designed.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-bin-liquidity liquidity-v4-position-planner --reporter verbose` passed.

### 2026-06-06 Batch 29

- Continued Pancake Infinity V4 CL management preparation.
- Added optional `liquidityRaw` to `BuildRemoveLiquidityInput`.
- Updated the Pancake Infinity adapter:
  - `poolKind: 'CL'` can now build `CL_DECREASE_LIQUIDITY + TAKE_PAIR` planner payloads;
  - wraps the payload with official `modifyLiquidities(bytes,uint256)` on `clPositionManager`;
  - applies `percentBps` to caller-provided `liquidityRaw`;
  - uses explicit `amount0MinRaw/amount1MinRaw` as minimum outputs.
- Important boundary:
  - CL remove requires a position id and current position liquidity.
  - Since V4 CL position discovery is not implemented yet, this remains an adapter-level capability and is not exposed in the liquidity UI.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-v4-position-planner liquidity-ticks --reporter verbose` passed.

### 2026-06-06 Batch 30

- Completed Pancake Infinity V4 minimum usable UI path:
  - enabled BSC `pancake-v4` / `PancakeSwap Infinity` in the liquidity DEX selector;
  - preserved `poolKind` in fee-tier selection so CL and Bin tiers with the same fee do not collide;
  - V4 query now works from the page for both CL and Bin through the existing lazy V4 adapter;
  - existing V4 pools can build and submit add-liquidity transactions;
  - missing V4 pools show a clear unsupported-create state and do not expose an unsafe create-pool action.
- Added V4 authorization orchestration for add liquidity:
  - ERC20 tokens approve Pancake Infinity `Permit2`;
  - `Permit2.approve(token, positionManager, maxAmount, maxExpiration)` is submitted when the PositionManager allowance is missing or near expiry;
  - only after both approval layers confirm does the page submit the V4 add-liquidity transaction.
- Kept unfinished V4 management paths hidden:
  - V4 remove/collect/burn are not shown because CL NFT and Bin ERC1155 position discovery is not implemented;
  - Uniswap V4 remains disabled because its PositionManager and pool initialization flow are separate from Pancake Infinity.
- First-screen impact:
  - V4 adapter, V4 ABI and liquidity transaction helpers remain in lazy chunks;
  - `/swap` continues to load without the liquidity adapter modules.
- Verification:
  - `pnpm run test:unit -- liquidity-config liquidity-page liquidity-v4-adapter liquidity-v4-permit2 --reporter verbose` passed.
  - `pnpm run test:unit` passed: 78 files, 334 tests.
  - `pnpm run build` passed.

### 2026-06-06 Batch 31

- Completed Pancake Infinity V4 missing-pool initialization path:
  - CL 缺失池使用官方 `CLPoolManager.initialize(poolKey, sqrtPriceX96, 0x)` 初始化；
  - Bin 缺失池使用官方 `BinFungiblePositionManager.initialize(poolKey, activeId, 0x)` 初始化；
  - CL 初始化参数复用页面初始价格输入，并按 Pancake Infinity token0/token1 排序后换算 `sqrtPriceX96`；
  - Bin 初始化参数新增 `Initial Active ID` 输入，默认值为 Pancake Infinity Bin 常用中间 active id；
  - 用户点击添加流动性时，如果池子缺失，会先提交初始化交易并等待确认，随后刷新池子状态，再继续走原有 Permit2 授权与添加流动性流程。
- Adapter 层新增通用 `buildInitializePoolTx` 能力，后续其他 DEX 可按同一接口接入初始化池子流程。
- UI 边界保持克制：
  - V4 缺失池只开放初始化 + 添加流动性；
  - V4 仓位发现、撤出、领取、销毁仍不在页面暴露；
  - Uniswap V4 仍保持 disabled。
- First-screen impact:
  - V4 初始化 ABI、adapter 与交易提交工具仍在 liquidity lazy chunks 中；
  - `/swap` 首屏不加载 V4 adapter。
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-page liquidity-config --reporter verbose` passed.
  - `pnpm run test:unit` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 32

- Continued Pancake Infinity V4 CL management path:
  - confirmed from official Pancake Infinity source that CL positions are ERC-721 NFT positions and expose `positions(tokenId)`;
  - confirmed CLPositionManager does not provide lightweight wallet-wide enumeration in this integration path, so the UI uses manual NFT position id input for now;
  - added minimal CLPositionManager read ABI: `ownerOf(tokenId)` and `positions(tokenId)`;
  - `PancakeInfinityAdapter.getUserPosition` now supports CL position lookup by NFT id:
    - verifies the NFT owner matches the connected wallet;
    - verifies the position PoolKey matches the selected token pair, pool manager, fee and CL tick spacing;
    - returns the position liquidity as `lpBalance` so remove-liquidity tx building can use real position liquidity.
- Updated liquidity page:
  - Pancake Infinity CL existing pools now show a position id input before remove-liquidity actions;
  - after the user enters the NFT id, the page reads the position and can pass the real `liquidityRaw` into the CL decrease-liquidity transaction builder;
  - Pancake Infinity Bin management remains hidden because Bin positions are ERC-1155 ids and there is no lightweight wallet-wide id discovery without an indexer or explicit id import flow.
- First-screen impact:
  - new CL position read ABI remains inside the V4 liquidity adapter lazy chunk;
  - `/swap` first screen remains unaffected.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-page liquidity-config --reporter verbose` passed.
  - `pnpm run test:unit -- liquidity-v4-position-planner liquidity-v4-pool-key --reporter verbose` passed.
  - `pnpm run test:unit` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 33

- Continued Pancake Infinity V4 CL fee-collection path:
  - verified official `Actions.sol` constants and CLPositionManager source;
  - added `CL_INCREASE_LIQUIDITY = 0x00` to the lightweight planner constants;
  - added `buildInfinityClCollectFeesPayload`, using zero-liquidity `CL_INCREASE_LIQUIDITY + TAKE_PAIR` to collect earned fees;
  - added `PancakeInfinityAdapter.buildCollectFeesTx` for CL positions;
  - extended the liquidity page so Pancake Infinity CL existing pools can show the collect-fees action after a position id is provided.
- Safety boundary:
  - V4 Bin collect remains unavailable because Bin ERC1155 position ids are not discoverable without an indexer/import flow;
  - V4 CL burn remains hidden because `CL_BURN_POSITION` can automatically remove non-empty liquidity, which is too risky for a “burn empty position” button.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-v4-position-planner liquidity-page --reporter verbose` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 34

- Continued Pancake Infinity V4 CL empty-position burn path:
  - added `PancakeInfinityAdapter.buildBurnPositionTx` for CL positions using official `CL_BURN_POSITION + TAKE_PAIR`;
  - kept the adapter low-level and reusable, while enforcing the safety boundary in UI;
  - liquidity page only shows the burn button for Pancake Infinity CL when the selected NFT position has been read and `liquidity = 0`;
  - if a non-empty CL position attempts to burn, the UI returns an i18n error instead of submitting a dangerous transaction.
- Safety boundary:
  - `CL_BURN_POSITION` can automatically remove non-empty liquidity in the official contract, so the page exposes it only as “burn empty position” after a zero-liquidity check;
  - Bin burn/collect remains hidden because Bin positions still need explicit ERC1155 id discovery/import design.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-page liquidity-v4-position-planner --reporter verbose` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 35

- Continued Pancake Infinity V4 Bin management path:
  - confirmed from authorized Pancake/MuskSwap V4 SDK ABI that `BinFungiblePositionManager` exposes `positions(tokenId)` and `balanceOfBatch(owners, ids)`;
  - added minimal Bin read ABI for `positions` and `balanceOfBatch`;
  - extended `LiquidityPositionInput` / `LiquidityUserPositionResult` with optional `binIds` and `binAmounts`;
  - `PancakeInfinityAdapter.getUserPosition` now supports explicit Bin tokenIds:
    - batch reads balances through `balanceOfBatch`;
    - filters tokenIds by selected token pair and fee;
    - returns matched ids and balances for the remove-liquidity transaction builder.
- Updated liquidity page:
  - Pancake Infinity Bin existing pools now show a manual `Bin Token IDs` input;
  - multiple ids can be entered with English commas;
  - after successful read, the existing Bin remove-liquidity transaction builder receives the real `binIds/binAmounts`.
- First-screen impact:
  - Bin position ABI and parsing remain in the V4 liquidity adapter lazy chunk;
  - `/swap` first screen remains unaffected.
- Verification:
  - `pnpm run test:unit -- liquidity-v4-adapter liquidity-page --reporter verbose` passed.
  - `pnpm run build` passed.

### 2026-06-06 Batch 36

- Continued Uniswap V4 adapter-level transaction preparation while keeping Uniswap V4 disabled in UI.
- Confirmed from official Uniswap V4 periphery sources:
  - `PositionManager.initializePool(PoolKey, sqrtPriceX96)` is the pool initialization entry;
  - `PositionManager.modifyLiquidities(bytes unlockData, uint256 deadline)` is the batched position action entry;
  - Uniswap V4 `PoolKey` tuple order is `currency0/currency1/fee/tickSpacing/hooks`, different from Pancake Infinity.
- Added `src/liquidity/adapters/v4/uniswap-v4-position-planner.ts`:
  - builds `MINT_POSITION + CLOSE_CURRENCY + CLOSE_CURRENCY` payloads;
  - exposes a decoder used by tests so payload action order can be verified;
  - keeps the Uniswap planner separate from Pancake Infinity to avoid tuple-order mistakes.
- Updated `UniswapV4Adapter`:
  - `buildInitializePoolTx` now builds official `initializePool` calldata;
  - `buildAddLiquidityTx` reads current `sqrtPriceX96`, calculates full-range or explicit tick-range liquidity, and builds `modifyLiquidities` calldata;
  - native ETH still uses V4 native currency `0x000...000` and forwards native value when needed.
- Safety boundary:
  - `uniswap-v4` remains `enabled: false`, so the page still does not expose Uniswap V4 until Permit2 approval orchestration and position management are completed;
  - remove/collect/burn and position discovery remain unavailable for Uniswap V4.
- First-screen impact:
  - the new Uniswap V4 planner is imported only by the lazy V4 adapter chunk;
  - `/swap` first screen remains unaffected.
- Verification:
  - `pnpm run test:unit -- liquidity-uniswap-v4-adapter liquidity-v4-pool-key --reporter verbose` passed.
  - `pnpm run test:unit` passed: 78 files, 345 tests.
  - `pnpm run build` passed.

### 2026-06-06 Batch 37

- Enabled Ethereum `uniswap-v4` in the liquidity DEX selector after the adapter-level initialization/add-liquidity path was verified.
- Kept BSC `uniswap-v4` disabled because the current adapter registry is keyed only by `dexType`; enabling both Ethereum and BSC with the same `uniswap-v4` key would risk loading the wrong chain's singleton adapter.
- Updated `LiquidityPage` V4 gating:
  - introduced generic V4 CL capability checks;
  - Uniswap V4 now reuses the V4 CL initial-price, tick-range and add-liquidity form;
  - Pancake Infinity Bin controls remain Pancake-only;
  - Uniswap V4 management actions stay hidden because remove/collect/burn and position discovery are not implemented yet.
- Updated V4 approval routing:
  - generic V4 uses config-level `permit2` + `positionManager`;
  - Pancake Infinity still uses its CL/Bin PositionManager addresses.
- Verification:
  - `pnpm run test:unit -- liquidity-config liquidity-page liquidity-uniswap-v4-adapter --reporter verbose` passed.

### 2026-06-06 Batch 38

- Completed Ethereum Uniswap V4 manual CL position management foundation:
  - added PositionManager read ABI for `ownerOf`, `getPoolAndPositionInfo`, and `getPositionLiquidity`;
  - `UniswapV4Adapter.getUserPosition` now supports explicit NFT position id input and validates owner + PoolKey before returning the position;
  - `buildRemoveLiquidityTx` now builds `DECREASE_LIQUIDITY + TAKE_PAIR`;
  - `buildCollectFeesTx` now builds zero-liquidity `INCREASE_LIQUIDITY + TAKE_PAIR`;
  - `buildBurnPositionTx` now builds `BURN_POSITION + TAKE_PAIR`, but first reads liquidity and rejects non-empty positions.
- Updated page behavior:
  - V4 CL manual position id UI is now shared by Pancake Infinity CL and Uniswap V4;
  - V4 pool existence display supports `poolId` as well as V2/V3 `poolAddress`;
  - Uniswap V4 can show remove, collect-fees, and burn-empty-position actions after a matching NFT position is read;
  - Pancake Infinity Bin remains the only V4 Bin UI path.
- Internationalization:
  - changed the V4 CL position-id hint from Pancake-specific wording to generic V4 wording in Simplified Chinese, Traditional Chinese and English.
- Verification:
  - `pnpm run test:unit -- liquidity-uniswap-v4-adapter liquidity-page liquidity-config --reporter verbose` passed.

### 2026-06-06 Batch 39

- Removed the remaining multi-chain blocker for Uniswap V4:
  - changed the liquidity adapter loader type to accept an optional `chainId`;
  - `loadLiquidityAdapter(dexType, chainId)` now forwards the current page chain to the loader;
  - `uniswap-v4` default loader now creates the adapter with the chain-specific official config instead of always using Ethereum.
- Enabled BSC `uniswap-v4` after adding chain-aware loading, so Ethereum and BSC can both use their configured official V4 addresses safely.
- Updated `LiquidityPage` to pass the active `chainId` for all adapter loads.
- First-screen impact:
  - the registry still uses dynamic imports;
  - Uniswap V4 adapter code remains in its lazy adapter chunk and is not loaded by `/swap` first screen.
- Verification:
  - `pnpm run test:unit -- liquidity-adapter-registry liquidity-config liquidity-page liquidity-uniswap-v4-adapter --reporter verbose` passed.
  - `pnpm run test:unit` passed: 78 files, 351 tests.
  - `pnpm run build` passed.
  - `git diff --check` passed.

### 2026-06-06 Batch 40

- Fixed the BSC DEX selector gap where `Uniswap V2` and `Uniswap V3` were not visible:
  - added official BNB Chain `uniswap-v2` config using the official V2 factory/router and WBNB addresses;
  - added official BNB Chain `uniswap-v3` config using the official V3 factory/NonfungiblePositionManager and WBNB addresses;
  - kept labels unchanged as `Uniswap V2` / `Uniswap V3`, so the existing DEX selector can render them directly.
- Removed the same-chain adapter risk for Uniswap V2/V3:
  - `createUniswapV2Adapter(chainId)` now creates the adapter from the active chain config;
  - `createUniswapV3Adapter(chainId)` now creates the adapter from the active chain config;
  - the default adapter registry loaders now forward `chainId` for Uniswap V2/V3, matching the existing Uniswap V4 chain-aware loader.
- Added regression coverage:
  - config tests assert BSC exposes official enabled Uniswap V2/V3 configs;
  - registry tests assert default Uniswap V2/V3 loaders work with BSC `chainId=56`;
  - liquidity page tests assert the BSC DEX dropdown shows `Uniswap V2` and `Uniswap V3`.

### 2026-06-06 Batch 41

- Completed a post-implementation review of the liquidity page transaction controls.
- Fixed a hidden V4 CL management bug:
  - `Collect Fees` was incorrectly blocked by the empty-position guard that belongs only to `Burn Empty Position`;
  - the collect-fees action now supports non-empty V4 CL positions as expected.
- Added regression coverage:
  - a non-empty Pancake Infinity CL position can trigger `buildCollectFeesTx`;
  - burn-empty-position remains hidden for non-empty V4 CL positions.
- Verification:
  - `pnpm run test:unit -- liquidity-page --reporter verbose` passed.
  - `pnpm run test:unit` passed.
  - `pnpm run build` passed.
  - `git diff --check` passed, with only Git line-ending warnings.
