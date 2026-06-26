# W V3 Increase Existing Position Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在当前 V3 添加流动性页面上增加“继续添加到已有 V3 仓位”能力，让用户选择已有 `tokenId` 后通过 `increaseLiquidity` 追加资金，而不是重新 `mint` 一个新仓位。

**Status:** 已执行完成，完成日期 2026-06-27。

**Architecture:** 复用当前 V3 简化添加流动性的金额输入、自动拆分、授权、gas 档位、交易历史和交易提示；新增 `mint / increase` 两种添加模式。`increase` 模式必须绑定已有 `tokenId`，锁定该仓位的 token pair、fee 和 tick 区间，只允许用户输入追加金额，并由 V3 adapter 构造 `NonfungiblePositionManager.increaseLiquidity` calldata。

**Tech Stack:** Preact、TypeScript、Vite、Vitest、viem、Pancake/Uniswap V3 `NonfungiblePositionManager`、现有 `src/liquidity/` adapter 和 `/liquidity` 页面。

---

## Current Docs Context

- `docs/project-status.md` 当前记录：流动性页面已支持 V2/V3 添加与管理基础流程，V4 / Pancake Infinity 流动性管理已废弃；“继续添加到已有 V3 仓位”已由本计划承接为待执行事项。
- `docs/plans/README.md` 当前记录：`V3 高级仓位` 已指向本计划；更高级索引器能力后续再单独规划。
- 本计划只处理“继续添加到已有 V3 仓位”；不恢复 V4 / Pancake Infinity，不引入后端，不实现多源最优报价。

## Execution Notes Added After Review

- 本仓库包管理器已固定为 `pnpm`，执行本计划时统一使用 `pnpm run ...`，不要再引入旧 lockfile；依赖变化只更新 `pnpm-lock.yaml`。
- Task 0 只能先检查工作区；不要直接执行 `git add docs/project-rules.md docs src` 这类宽泛提交。若存在无关改动，必须只提交本计划相关文件，或在用户确认后再处理基线提交。
- 2026-06-27 代码复核：当前 `getAddLiquidityButtonState` 没有 `selectedPositionId` 参数，`selectedPositionId` 只用于 V3 管理/撤出。新增校验时必须限定 `v3AddMode === 'increase'`，不要把“必须选择仓位”套到 V3 `mint` 模式，否则会阻断现有新建仓位流程。
- 2026-06-27 代码复核：当前 `useLiquidityPositionLookup` 在 hook 内硬编码 `activeTab !== 'manage'` 直接退出。Task 2 应新增显式 `enabled` 参数并用它替代 manage-only 判断；`activeTab` 仍可作为依赖/语义字段保留，但不再作为唯一开关。
- 2026-06-27 代码复核：当前 V3 adapter 测试已经使用 `createAdapter(readContract)` + `new V3LiquidityAdapter(...)`，Task 1 的测试示例应按现有 helper 增量添加，不要引入新的 mock 注册方式。
- 2026-06-27 代码复核：当前 `RemoveLiquidityCard` 已有 V3 仓位下拉和领取收益卡片。Task 5 只需要在该卡片内增加“继续添加流动性”入口，不要重写撤出/领取布局。
- Task 2 的失败测试应只断言添加页会触发 V3 `getUserPosition`；“追加已有仓位”按钮属于 Task 3 UI 范围，不应在 Task 2 提前要求。
- 管理页“继续添加流动性”入口属于 Task 5。Task 4 的提交测试应从添加页切换到 `increase` 模式，或把“从管理页跳转到添加页”的测试移动到 Task 5，避免任务顺序互相依赖。
- Task 3 实现只读仓位下拉时需要补充 `SelectControl` import；样式变量应使用当前主题里的 `--line`、`--panel` 等变量，不要使用不存在的 `--border` / `--surface`。
- Task 4 不能只定义 `effectiveV3TickLower/effectiveV3TickUpper`；还必须把它们用于 `canUseV3AutoBudget`、`canUseV3LinkedTokenAmounts`、`applyV3AutoBudget`、`applyV3LinkedTokenAmount` 等所有 V3 自动金额计算入口。
- Task 4 切换 `v3AddMode` 或 `selectedPositionId` 时必须清空 pending approval / pending transaction 状态，避免用户授权后换仓位却继续提交旧交易。
- Task 4 的 `submitAddLiquidity` 在 `increase` 模式下应跳过新池初始化分支，不计算也不传 `initialSqrtPriceX96`，并在缺少 `buildIncreaseLiquidityTx` 或 `selectedPositionId` 时给出禁用/错误状态。
- `追加已有仓位` 的只读信息如果承诺展示当前价格、区间状态、可撤出数量，就需要从 `positionLookup.result` / `selectedPosition` 派生并传入 UI；否则应把 UX 文案降级为只展示已实现字段。
- 最终验证除单测和构建外，还应运行 `pnpm run check:prod-logs`；如果构建 chunk 体积变化明显，同步更新 `docs/performance-budget.md`。

## Product Rules

1. `mint` 模式继续创建新 V3 NFT 仓位。
2. `increase` 模式必须选择已有 `positionId`，并调用 `increaseLiquidity`。
3. `increase` 模式不允许编辑 fee、tickLower、tickUpper；这些值来自选中的仓位。
4. `increase` 模式不显示新池初始化价格，不调用 `createAndInitializePoolIfNecessary`。
5. 同一币对、同一 fee、同一区间如果走 `mint`，仍是新仓位；只有走 `increaseLiquidity(tokenId, ...)` 才算追加到同一个仓位。
6. 当前项目只保留 V2 / V3 流动性管理；不要新增 V4、Infinity、Bin 或 Permit2 相关逻辑。

## UX Shape

### 入口

- 管理 tab 查询到 V3 仓位后，在撤出/领取卡片上增加“继续添加流动性”按钮。
- 点击后：
  - 切换到添加 tab。
  - 设置 V3 添加模式为 `increase`。
  - 保留当前选中的 `selectedPositionId`。

### 添加 tab

- V3 且存在可追加仓位时，在添加面板顶部展示二段式模式切换：
  - `新建仓位`
  - `追加已有仓位`
- `新建仓位`：保持当前 UI 和 `mint` 行为。
- `追加已有仓位`：
  - 展示 `仓位 #tokenId` 下拉。
  - 展示只读仓位信息：fee、tick 区间、当前价格、区间状态、可撤出数量可复用已有数据。
  - 隐藏价格区间编辑器、初始价格输入和“使用市价”初始化按钮。
  - 保留“输入金额”、总投入金额自动拆分、双币金额输入、余额快捷按钮。
  - 主按钮文案为“继续添加流动性”。

## Task 0: Git Checkpoint Before Execution

**Files:**
- No code changes.

**Step 1: Review current worktree**

Run:

```powershell
git status --short
```

Expected: worktree may contain prior docs/V4 cleanup changes.

**Step 2: Commit current unrelated baseline before implementing this plan**

Only run after reviewing scope and confirming the files are unrelated baseline changes that should be committed separately:

```powershell
git add <explicit-related-files>
git commit -m "chore: sync W project boundaries"
```

Expected: scoped baseline commit created before V3 increase work starts, or no commit if the worktree is already clean.

## Task 1: Add V3 increaseLiquidity Adapter Contract

**Files:**
- Modify: `src/liquidity/adapters/v3/v3-abis.ts`
- Modify: `src/liquidity/types.ts`
- Modify: `src/liquidity/adapters/liquidity-adapter.ts`
- Modify: `src/liquidity/adapters/v3/v3-adapter-base.ts`
- Test: `src/tests/liquidity-v3-adapter.test.ts`

**Step 1: Write failing adapter tests**

Add tests in `src/tests/liquidity-v3-adapter.test.ts`:

```ts
it('builds increaseLiquidity calldata for an owned matching V3 position', async () => {
  const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
    if (functionName === 'ownerOf') return account;
    if (functionName === 'positions') {
      return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -600, 600, 1000n, 0n, 0n, 0n, 0n];
    }
    throw new Error(`unexpected read ${functionName}`);
  });
  const adapter = createAdapter(readContract);

  const tx = await adapter.buildIncreaseLiquidityTx!({
    chainId: 56,
    dexType: 'pancake-v3',
    tokenA: bnb,
    tokenB: usdt,
    fee: 2500,
    account,
    positionId: '123',
    amountA: '1',
    amountB: '300',
    slippageBps: 50,
  });
  const decoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: tx.data });
  const params = decoded.args[0] as Record<string, unknown>;

  expect(decoded.functionName).toBe('increaseLiquidity');
  expect(params.tokenId).toBe(123n);
  expect(params.amount0Desired).toBe(300000000000000000000n);
  expect(params.amount1Desired).toBe(1000000000000000000n);
  expect(tx.value).toBe(1000000000000000000n);
});
```

Add one rejection test:

```ts
it('rejects increaseLiquidity when the selected V3 position is not owned or does not match the pair', async () => {
  const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
    if (functionName === 'ownerOf') return '0x2222222222222222222222222222222222222222';
    if (functionName === 'positions') {
      return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -600, 600, 1000n, 0n, 0n, 0n, 0n];
    }
    throw new Error(`unexpected read ${functionName}`);
  });
  const adapter = createAdapter(readContract);

  await expect(
    adapter.buildIncreaseLiquidityTx!({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
      positionId: '123',
      amountA: '1',
      amountB: '300',
      slippageBps: 50,
    }),
  ).rejects.toThrow('position');
});
```

Run:

```powershell
pnpm run test:unit -- src/tests/liquidity-v3-adapter.test.ts
```

Expected: fail because ABI/interface/method do not exist yet.

**Step 2: Add ABI and types**

In `src/liquidity/adapters/v3/v3-abis.ts`, add `increaseLiquidity` to `v3PositionManagerAbi`:

```ts
{
  inputs: [
    {
      components: [
        { internalType: 'uint256', name: 'tokenId', type: 'uint256' },
        { internalType: 'uint256', name: 'amount0Desired', type: 'uint256' },
        { internalType: 'uint256', name: 'amount1Desired', type: 'uint256' },
        { internalType: 'uint256', name: 'amount0Min', type: 'uint256' },
        { internalType: 'uint256', name: 'amount1Min', type: 'uint256' },
        { internalType: 'uint256', name: 'deadline', type: 'uint256' },
      ],
      internalType: 'struct INonfungiblePositionManager.IncreaseLiquidityParams',
      name: 'params',
      type: 'tuple',
    },
  ],
  name: 'increaseLiquidity',
  outputs: [
    { internalType: 'uint128', name: 'liquidity', type: 'uint128' },
    { internalType: 'uint256', name: 'amount0', type: 'uint256' },
    { internalType: 'uint256', name: 'amount1', type: 'uint256' },
  ],
  stateMutability: 'payable',
  type: 'function',
}
```

In `src/liquidity/types.ts`, add:

```ts
export interface LiquidityV3SelectedPosition {
  positionId: string;
  token0: `0x${string}`;
  token1: `0x${string}`;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidityRaw: string;
}

export interface BuildIncreaseLiquidityInput extends LiquidityPositionInput {
  positionId: string;
  amountA: string;
  amountB: string;
  slippageBps: number;
}
```

Extend `LiquidityUserPositionResult`:

```ts
selectedPosition?: LiquidityV3SelectedPosition;
```

In `src/liquidity/adapters/liquidity-adapter.ts`, add:

```ts
buildIncreaseLiquidityTx?(input: BuildIncreaseLiquidityInput): Promise<LiquidityTxPlan>;
```

**Step 3: Implement adapter method**

In `src/liquidity/adapters/v3/v3-adapter-base.ts`:

- Reuse existing token sorting and slippage logic.
- Validate `positionId` is owned by `input.account`.
- Validate selected position matches token pair and fee.
- Do not use input ticks; the existing position already fixes tickLower/tickUpper.

Implementation shape:

```ts
async buildIncreaseLiquidityTx(input: BuildIncreaseLiquidityInput): Promise<LiquidityTxPlan> {
  const positions = await this.readExplicitPosition(input);
  if (!positions.length) throw new Error(`${this.config.dexType} position is not owned or does not match current pair`);
  const sorted = this.sortAmounts(input);

  return {
    to: this.getPositionManager(),
    value: sorted.nativeValue,
    data: encodeFunctionData({
      abi: v3PositionManagerAbi,
      functionName: 'increaseLiquidity',
      args: [
        {
          tokenId: BigInt(input.positionId),
          amount0Desired: sorted.amount0,
          amount1Desired: sorted.amount1,
          amount0Min: sorted.amount0Min,
          amount1Min: sorted.amount1Min,
          deadline: deadline(this.now),
        },
      ],
    }),
    description: `${this.config.label} increase liquidity`,
  };
}
```

Add a short Simplified Chinese comment near the validation:

```ts
// 追加已有 V3 仓位必须绑定用户持有且匹配当前币对/费率的 tokenId，避免误把输入金额加到错误 NFT。
```

**Step 4: Return selected position metadata**

In `getUserPosition`, set:

```ts
selectedPosition: positions.length === 1 ? {
  positionId: positions[0].positionId,
  token0: positions[0].token0,
  token1: positions[0].token1,
  fee: positions[0].fee,
  tickLower: positions[0].tickLower,
  tickUpper: positions[0].tickUpper,
  liquidityRaw: positions[0].liquidity.toString(),
} : undefined,
```

**Step 5: Run tests**

Run:

```powershell
pnpm run test:unit -- src/tests/liquidity-v3-adapter.test.ts
```

Expected: pass.

**Step 6: Commit**

```powershell
git add src/liquidity src/tests/liquidity-v3-adapter.test.ts
git commit -m "feat: add V3 increase liquidity adapter"
```

## Task 2: Enable Position Lookup For V3 Add Mode

**Files:**
- Modify: `src/liquidity/use-liquidity-position-lookup.ts`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: Write failing page test**

Add a test that opens add tab for an existing V3 pool and connected wallet, then expects V3 positions to be read:

```ts
it('reads V3 positions on the add tab so users can append liquidity to an existing position', async () => {
  const getUserPosition = vi.fn(async () => ({
    hasPosition: true,
    positionIds: ['123'],
    lpBalance: '1000',
    selectedPosition: {
      positionId: '123',
      token0: USDT_ADDRESS,
      token1: WBNB_ADDRESS,
      fee: 2500,
      tickLower: -600,
      tickUpper: 600,
      liquidityRaw: '1000',
    },
  }));
  registerLiquidityAdapter('pancake-v3', async () => ({
    dexType: 'pancake-v3',
    getPool: vi.fn(async () => ({
      status: 'exists' as const,
      poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
      token0: USDT_ADDRESS as `0x${string}`,
      token1: WBNB_ADDRESS as `0x${string}`,
      currentTick: 0,
    })),
    getUserPosition,
    buildAddLiquidityTx: vi.fn(),
    buildRemoveLiquidityTx: vi.fn(),
  }));

  render(<LiquidityPage chainId={56} wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 56 } as never} />);
  fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
  fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
  await selectBnbUsdtPair();
  await openAddLiquidityTab();

  await waitFor(() => expect(getUserPosition).toHaveBeenCalled());
});
```

Run:

```powershell
pnpm run test:unit -- src/tests/liquidity-page.test.tsx
```

Expected: fail because add tab does not load positions.

**Step 2: Add explicit lookup enable option**

In `src/liquidity/use-liquidity-position-lookup.ts`, replace `activeTab`-only gating with `enabled`:

```ts
interface UseLiquidityPositionLookupOptions {
  enabled?: boolean;
  activeTab: 'manage' | 'add';
  // ...
}
```

Use:

```ts
const lookupEnabled = options.enabled ?? options.activeTab === 'manage';
if (!lookupEnabled || !options.queryKey || options.queryKey !== options.currentQueryKey || ...)
```

Add a Simplified Chinese comment:

```ts
// V3 添加页也需要读取 positionId，供“追加已有仓位”模式选择；V2 仍只在管理页读取。
```

**Step 3: Pass enabled from LiquidityPage**

In `src/pages/liquidity/LiquidityPage.tsx`, derive:

```ts
const shouldLookupV3PositionsOnAdd =
  activeTab === 'add' &&
  canBuildV3Action &&
  poolLookup.result?.status === 'exists' &&
  Boolean(props.wallet);
```

Pass:

```ts
enabled: activeTab === 'manage' || shouldLookupV3PositionsOnAdd,
```

**Step 4: Run test**

Run:

```powershell
pnpm run test:unit -- src/tests/liquidity-page.test.tsx
```

Expected: pass after later UI task if the button exists; at this task, keep assertion focused on `getUserPosition` if UI is not implemented yet.

**Step 5: Commit**

```powershell
git add src/liquidity/use-liquidity-position-lookup.ts src/pages/liquidity/LiquidityPage.tsx src/tests/liquidity-page.test.tsx
git commit -m "feat: read V3 positions on add tab"
```

## Task 3: Add V3 Add Mode UI

**Files:**
- Modify: `src/liquidity/components/AddLiquidityPanel.tsx`
- Modify: `src/styles/index.css`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/add-liquidity-panel.test.tsx`

**Step 1: Write failing component tests**

Add tests:

```ts
it('renders a V3 add mode switch when existing positions are available', () => {
  const onMode = vi.fn();
  render(
    <AddLiquidityPanel
      {...defaultProps()}
      tokenA={bnb}
      tokenB={usdt}
      dexType="pancake-v3"
      canBuildClRangeAction
      canBuildV3Action
      v3AddMode="mint"
      v3PositionIds={['123']}
      selectedPositionId="123"
      onV3AddMode={onMode}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: '追加已有仓位' }));
  expect(onMode).toHaveBeenCalledWith('increase');
});

it('locks the V3 range editor in increase mode and keeps amount inputs visible', () => {
  render(
    <AddLiquidityPanel
      {...defaultProps()}
      tokenA={bnb}
      tokenB={usdt}
      dexType="pancake-v3"
      canBuildClRangeAction
      canBuildV3Action
      v3AddMode="increase"
      v3PositionIds={['123']}
      selectedPositionId="123"
      v3IncreasePositionSummary={{ feeLabel: '0.25%', tickLower: -600, tickUpper: 600 }}
    />,
  );

  expect(screen.getByText('仓位 #123')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '20%' })).toBeNull();
  expect(screen.getAllByLabelText('BNB').some((element) => element.tagName === 'INPUT')).toBe(true);
  expect(screen.getAllByLabelText('USDT').some((element) => element.tagName === 'INPUT')).toBe(true);
});
```

Expected: fail because props/UI do not exist.

**Step 2: Add UI props**

In `AddLiquidityPanelProps`, add:

```ts
type V3AddMode = 'mint' | 'increase';

interface V3IncreasePositionSummary {
  feeLabel?: string;
  tickLower?: number;
  tickUpper?: number;
  priceLowerText?: string;
  priceUpperText?: string;
}
```

Add props:

```ts
v3AddMode?: V3AddMode;
v3PositionIds?: string[];
selectedPositionId?: string;
v3IncreasePositionSummary?: V3IncreasePositionSummary;
onV3AddMode?: (mode: V3AddMode) => void;
onSelectedPositionId?: (value: string) => void;
```

**Step 3: Render mode switch and read-only position card**

Ensure `SelectControl` is imported from the local shared component before adding the dropdown.

In V3 section before `V3SimpleRangeSelector`, render:

```tsx
{props.canBuildV3Action && props.v3PositionIds?.length ? (
  <div class="v3-add-mode-switch" role="group" aria-label={t('liquidity.v3AddMode')}>
    <button type="button" class={props.v3AddMode !== 'increase' ? 'active' : ''} onClick={() => props.onV3AddMode?.('mint')}>
      {t('liquidity.v3MintNewPosition')}
    </button>
    <button type="button" class={props.v3AddMode === 'increase' ? 'active' : ''} onClick={() => props.onV3AddMode?.('increase')}>
      {t('liquidity.v3IncreaseExistingPosition')}
    </button>
  </div>
) : null}
```

When `v3AddMode === 'increase'`, render read-only card instead of `V3SimpleRangeSelector`:

```tsx
<section class="v3-increase-position-card">
  <div class="v3-simple-section-heading">
    <div class="v3-simple-section-title">
      <span>{t('liquidity.v3IncreasePositionTitle')}</span>
      <strong>{props.selectedPositionId ? `#${props.selectedPositionId}` : '--'}</strong>
    </div>
  </div>
  {props.v3PositionIds?.length ? (
    <SelectControl
      ariaLabel={t('liquidity.position')}
      value={props.selectedPositionId ?? ''}
      onChange={(value) => props.onSelectedPositionId?.(value)}
      options={props.v3PositionIds.map((id) => ({ value: id, label: `#${id}` }))}
    />
  ) : null}
  <div class="v3-increase-position-grid">
    <span>{t('liquidity.feeTier')}</span>
    <strong>{props.v3IncreasePositionSummary?.feeLabel ?? '--'}</strong>
    <span>{t('liquidity.protocolTickLower')}</span>
    <strong>{props.v3IncreasePositionSummary?.tickLower ?? '--'}</strong>
    <span>{t('liquidity.protocolTickUpper')}</span>
    <strong>{props.v3IncreasePositionSummary?.tickUpper ?? '--'}</strong>
  </div>
</section>
```

Add Simplified Chinese JSX comment:

```tsx
{/* 追加已有 V3 仓位时，价格区间由 NFT 固定，前端只展示不允许编辑。 */}
```

**Step 4: Add i18n**

Add keys to all locales:

```ts
v3AddMode: 'V3 添加方式',
v3MintNewPosition: '新建仓位',
v3IncreaseExistingPosition: '追加已有仓位',
v3IncreasePositionTitle: '追加到仓位',
v3IncreaseLiquidity: '继续添加流动性',
v3NoPositionToIncrease: '当前钱包暂无可追加的 V3 仓位。',
```

English equivalents:

```ts
v3AddMode: 'V3 add mode',
v3MintNewPosition: 'New position',
v3IncreaseExistingPosition: 'Add to existing',
v3IncreasePositionTitle: 'Add to position',
v3IncreaseLiquidity: 'Add more liquidity',
v3NoPositionToIncrease: 'No existing V3 position is available for this wallet.',
```

**Step 5: Add styles**

In `src/styles/index.css`, add theme-aware styles near existing V3 simple range styles:

```css
.v3-add-mode-switch {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.v3-add-mode-switch button,
.v3-increase-position-card {
  border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
  background: color-mix(in srgb, var(--panel) 92%, transparent);
}

.v3-add-mode-switch button.active {
  border-color: color-mix(in srgb, var(--accent) 70%, var(--line));
  background: color-mix(in srgb, var(--accent) 12%, var(--panel));
}

.v3-increase-position-card {
  display: grid;
  gap: 12px;
  border-radius: 8px;
  padding: 14px;
}

.v3-increase-position-grid {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px 12px;
}
```

**Step 6: Run tests**

Run:

```powershell
pnpm run test:unit -- src/tests/add-liquidity-panel.test.tsx
```

Expected: pass.

**Step 7: Commit**

```powershell
git add src/liquidity/components/AddLiquidityPanel.tsx src/styles/index.css src/i18n/locales src/tests/add-liquidity-panel.test.tsx
git commit -m "feat: add V3 existing position add mode UI"
```

## Task 4: Wire V3 Increase Mode In LiquidityPage

**Files:**
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/liquidity/liquidity-page-helpers.ts`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: Write failing page tests**

Add test for submission:

```ts
it('submits increaseLiquidity instead of mint when V3 add mode is increase', async () => {
  const buildIncreaseLiquidityTx = vi.fn(async () => ({
    to: '0x2222222222222222222222222222222222222222' as const,
    data: '0x1234' as const,
    description: 'increase liquidity',
  }));
  const buildAddLiquidityTx = vi.fn();

  // Render connected wallet, select V3 BNB/USDT, open add tab, switch to increase mode,
  // input amounts, click "继续添加流动性".
  await waitFor(() => expect(buildIncreaseLiquidityTx).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
  expect(buildAddLiquidityTx).not.toHaveBeenCalled();
});
```

Expected: fail because page has no mode and submit always uses `buildAddLiquidityTx`.

**Step 2: Add page state**

In `LiquidityPage.tsx`:

```ts
type V3AddMode = 'mint' | 'increase';
const [v3AddMode, setV3AddMode] = useState<V3AddMode>('mint');
```

Reset on pair/dex/fee/chain change:

```ts
setV3AddMode('mint');
```

Also reset pending approvals / pending transaction state when `v3AddMode` or `selectedPositionId` changes, because the prepared spender, calldata and target NFT can become stale after a mode or position switch.

Auto fallback:

```ts
useEffect(() => {
  if (v3AddMode !== 'increase') return;
  if (!positionLookup.result?.positionIds?.length) setV3AddMode('mint');
}, [positionLookup.result?.positionIds, v3AddMode]);
```

**Step 3: Derive selected position range**

Add:

```ts
const selectedV3Position = positionLookup.result?.selectedPosition;
const effectiveV3TickLower = v3AddMode === 'increase' ? selectedV3Position?.tickLower : parsedV3TickLower;
const effectiveV3TickUpper = v3AddMode === 'increase' ? selectedV3Position?.tickUpper : parsedV3TickUpper;
```

Use `effectiveV3TickLower/effectiveV3TickUpper` for every V3 auto amount path in increase mode, including `canUseV3AutoBudget`, `canUseV3LinkedTokenAmounts`, `applyV3AutoBudget`, and `applyV3LinkedTokenAmount`.

Add Simplified Chinese comment:

```ts
// 追加模式的 tick 来自已选仓位 NFT，不能继续使用用户可编辑的价格区间输入。
```

**Step 4: Add helper button state option**

In `getAddLiquidityButtonState`, add optional:

```ts
v3AddMode?: 'mint' | 'increase';
selectedPositionId?: string;
positionRequiredLabel?: string;
```

Before `return false`:

```ts
if (options.v3AddMode === 'increase' && !options.selectedPositionId) {
  return { disabled: true, label: options.positionRequiredLabel ?? options.labels.unavailable };
}
```

**Step 5: Wire AddLiquidityPanel props**

Pass:

```tsx
v3AddMode={v3AddMode}
v3PositionIds={positionLookup.result?.positionIds}
selectedPositionId={selectedPositionId}
v3IncreasePositionSummary={{
  feeLabel: selectedFeeTier?.label,
  tickLower: selectedV3Position?.tickLower,
  tickUpper: selectedV3Position?.tickUpper,
}}
onV3AddMode={setV3AddMode}
onSelectedPositionId={setSelectedPositionId}
```

Button labels:

```ts
addLiquidity: v3AddMode === 'increase' ? t('liquidity.v3IncreaseLiquidity') : t('liquidity.addLiquidity')
```

**Step 6: Submit increase mode**

In `submitAddLiquidity`, branch before `buildAddLiquidityTx`:

```ts
const tx = v3AddMode === 'increase' && canBuildV3Action
  ? await adapter.buildIncreaseLiquidityTx?.({
      chainId,
      dexType,
      tokenA,
      tokenB,
      fee: selectedFeeTier?.fee,
      account: wallet.account,
      positionId: selectedPositionId,
      amountA,
      amountB,
      slippageBps,
    })
  : await adapter.buildAddLiquidityTx({ ... });
if (!tx) throw new Error(t('liquidity.adapterUnavailable'));
```

Do not pass `initialSqrtPriceX96` in increase mode, and skip the new-pool initialization calculation before this branch.

**Step 7: Run tests**

Run:

```powershell
pnpm run test:unit -- src/tests/liquidity-page.test.tsx src/tests/liquidity-page-helpers.test.ts
```

Expected: pass.

**Step 8: Commit**

```powershell
git add src/pages/liquidity/LiquidityPage.tsx src/liquidity/liquidity-page-helpers.ts src/tests/liquidity-page.test.tsx src/tests/liquidity-page-helpers.test.ts
git commit -m "feat: wire V3 increase position flow"
```

## Task 5: Add Manage Tab Shortcut

**Files:**
- Modify: `src/liquidity/components/RemoveLiquidityCard.tsx`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: Write failing test**

Add test:

```ts
it('shows a continue-add button for V3 positions on the manage tab', async () => {
  // Query V3 position.
  expect(await screen.findByRole('button', { name: '继续添加流动性' })).toBeTruthy();
});

it('opens the add tab in V3 increase mode from an existing position', async () => {
  // Arrange V3 adapter with positionIds ['123'] and selectedPosition metadata.
  // Query pair on manage tab.
  // Click "继续添加流动性".
  // Expect add tab selected and "追加到仓位 #123" visible.
});
```

**Step 2: Add callback prop**

In `RemoveLiquidityCardProps`:

```ts
onIncreaseLiquidity?: () => void;
increaseLiquidityLabel?: string;
```

Render near collect/remove controls:

```tsx
{props.canBuildV3Action && props.positionIds?.length ? (
  <Button variant="secondary" disabled={props.liquiditySubmitting} onClick={props.onIncreaseLiquidity}>
    {props.increaseLiquidityLabel}
  </Button>
) : null}
```

**Step 3: Wire callback**

In `LiquidityPage.tsx`:

```ts
const openIncreaseLiquidityForSelectedPosition = () => {
  if (!selectedPositionId && positionLookup.result?.positionIds?.[0]) {
    setSelectedPositionId(positionLookup.result.positionIds[0]);
  }
  setV3AddMode('increase');
  setActiveTab('add');
};
```

Pass to `RemoveLiquidityCard`.

**Step 4: Run tests**

```powershell
pnpm run test:unit -- src/tests/liquidity-page.test.tsx
```

Expected: pass.

**Step 5: Commit**

```powershell
git add src/liquidity/components/RemoveLiquidityCard.tsx src/pages/liquidity/LiquidityPage.tsx src/i18n/locales src/tests/liquidity-page.test.tsx
git commit -m "feat: add V3 increase shortcut from manage tab"
```

## Task 6: Verification And Docs

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/archive/completed/2026-06-26-w-v3-increase-existing-position.md`

**Step 1: Run focused tests**

```powershell
pnpm run test:unit -- src/tests/liquidity-v3-adapter.test.ts src/tests/add-liquidity-panel.test.tsx src/tests/liquidity-page.test.tsx src/tests/liquidity-page-helpers.test.ts
```

Expected: pass.

**Step 2: Run full unit tests**

```powershell
pnpm run test:unit
```

Expected: pass.

**Step 3: Build**

```powershell
pnpm run build
```

Expected: pass; note existing chunk warnings if unchanged.

**Step 4: Production log scan**

```powershell
pnpm run check:prod-logs
```

Expected: pass.

**Step 5: Optional UI acceptance**

If browser validation is needed, prefer Control Chrome:

1. Open `/liquidity`.
2. Connect wallet with a known V3 position.
3. Select matching DEX, pair and fee.
4. Query/manage position.
5. Click “继续添加流动性”.
6. Confirm add tab opens in `追加已有仓位` mode.
7. Confirm range fields are read-only and submit uses `increaseLiquidity`.

**Step 6: Update docs**

- In `docs/project-status.md`, move `流动性追加仓位` from pending to implemented after verification.
- In `docs/plans/README.md`, mark this plan as `已执行`.
- In `docs/frontend-reuse-guide.md`, document:
  - `AddLiquidityPanel` supports V3 `mint / increase` modes.
  - V3 increase flow reuses amount inputs and auto amount calculations.
  - V3 increase flow must call adapter `buildIncreaseLiquidityTx`.

**Step 7: Commit**

```powershell
git add docs src
git commit -m "docs: mark V3 increase position flow complete"
```

## Acceptance Criteria

- 2026-06-27 执行结果：以下验收项已通过 focused unit tests；最终 full unit/build/prod-log scan 结果以本次执行总结为准。
- 用户在 V3 管理 tab 查到已有仓位后，可以点击“继续添加流动性”进入添加 tab。
- 添加 tab 可在“新建仓位 / 追加已有仓位”之间切换。
- 追加已有仓位时必须选择 `positionId`。
- 追加已有仓位时 fee 和 tick 区间只读，不允许编辑。
- 追加已有仓位时金额输入、余额快捷按钮、USD 总投入自动拆分继续可用。
- 追加已有仓位提交时调用 `increaseLiquidity`，不调用 `mint`。
- 新建仓位原有 `mint`、新池初始化、自动金额拆分、授权和交易历史行为不回归。
- V4 / Pancake Infinity 流动性相关代码不被恢复。
- 测试和 build 通过。

## Known Non-Goals

- 不做全局 NFT 资产页。
- 不扫描超过当前 V3 adapter 限制外的海量 NFT；继续沿用当前 `MAX_V3_POSITION_SCAN = 50`。
- 不新增后端索引器。
- 不恢复 V4 / Pancake Infinity。
- 不实现“合并多个相同区间 NFT”的协议外抽象；相同区间但不同 tokenId 仍是独立仓位。
