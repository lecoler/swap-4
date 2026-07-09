# Tooltip Logo V3 Position Route Checks Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 修复全局 tooltip 底部遮挡、左上角 logo 裁切、V3 同币对同费率多仓位显示/选择问题，并用只读链上调用核对指定 BSC 代币在当前 RouteFi 交易路径下是否可交易。

**Architecture:** 采用小范围修复：tooltip 抽出可测试的定位计算，Header logo 只改通用 CSS，V3 仓位在 hook 层保留已扫描出的全部 positionId，同时继续用选中 positionId 读取单仓位详情。交易可用性验证不进入首屏代码，使用独立只读脚本调用当前 BSC RouteFi QuoteEngine 和 token metadata。

**Tech Stack:** Preact, TypeScript, Vitest, Vite, viem, Playwright/Chrome, BSC RouteFi QuoteEngine.

---

## 0. 范围与安全边界

**本计划只处理这四类问题：**

1. `Tooltip` 靠近屏幕底部时改为向上显示，避免内容被视口裁切。
2. 左上角品牌 logo 完整显示，不再因 `object-fit: cover` 裁切。
3. V3 流动性同一 pair + fee 下的多个 NFT 仓位全部保留在选择列表中；选中某个仓位时读取该仓位详情，不丢失其它仓位选项。
4. 对用户提供的 5 个 token 地址做 BSC 只读验证：地址格式、bytecode、symbol/decimals、RouteFi 买入/卖出 quote。

**明确不做：**

- 不恢复 Pancake Infinity / UniV4 流动性管理。项目规则当前仍是“流动性管理只支持 V2/V3；V4/Infinity 流动性管理已废弃”。
- 不新增前端路由源，不改 RouteFi 合约地址，不改首屏加载边界。
- 不执行链上交易、不发授权、不替用户提交 swap。
- 不引入新依赖。

**地址安全口径：**

本次交易可用性核对按项目当前主网环境假定为 BSC / chainId 56。用户提供地址原样如下：

| 标签 | 用户提供地址 | 计划中校验项 |
| --- | --- | --- |
| 薄饼V4 | `0x30117e4bc17d7b044194b76a38365c53b72f7d49` | 42 位 hex、EIP-55 checksum、BSC bytecode、ERC20 metadata、RouteFi exact input quote |
| UNIV2 | `0xbe95e30fdcf5229241cf6e1edf1420fd066170cb` | 42 位 hex、EIP-55 checksum、BSC bytecode、ERC20 metadata、RouteFi exact input quote |
| UNIV3 | `0x39b58c3930d4352b2e4d8697ea6188c864455555` | 42 位 hex、EIP-55 checksum、BSC bytecode、ERC20 metadata、RouteFi exact input quote |
| UNIV4 | `0x50cf67a0f0a53a792de1db62cff337e43e3ee5f5` | 42 位 hex、EIP-55 checksum、BSC bytecode、ERC20 metadata、RouteFi exact input quote |
| FST | `0xba7cf4abce45bdb2893a23c6d1906f87026303c5` | 42 位 hex、EIP-55 checksum、BSC bytecode、ERC20 metadata、RouteFi exact input quote |

前置只读抽查结果显示这 5 个地址在 BSC 上均有 bytecode。抽查仅作为计划依据，最终结论以本计划第 4 章脚本输出的 block number、route 状态和失败 reason 为准。

---

## 1. 基线检查

**Files:**

- Read: `docs/project-rules.md`
- Read: `docs/project-status.md`
- Read: `docs/frontend-reuse-guide.md`
- Read: `docs/routefi-onchain-integration.md`
- Read: `src/shared/components/Tooltip.tsx`
- Read: `src/styles/dialog-extras.css`
- Read: `src/styles/components.css`
- Read: `src/ecosystems/evm/features/liquidity/use-liquidity-position-lookup.ts`
- Read: `src/ecosystems/evm/features/liquidity/adapters/v3/v3-adapter-base.ts`
- Read: `src/ecosystems/evm/features/liquidity/page/LiquidityPage.tsx`
- Read: `src/ecosystems/evm/features/liquidity/components/AddLiquidityPanel.tsx`
- Read: `src/ecosystems/evm/features/liquidity/components/RemoveLiquidityCard.tsx`

**Step 1: Confirm branch and dirty state**

Run:

```powershell
git status --short --branch
```

Expected:

- On `feat/routefi-v1-upgrade-plan`.
- If unrelated user changes exist, leave them untouched and only stage files from this plan.

**Step 2: Run targeted existing tests before edits**

Run:

```powershell
pnpm vitest run tests/unit/tooltip.test.tsx tests/unit/theme.test.ts tests/unit/app-header.test.tsx tests/unit/liquidity-v3-adapter.test.ts tests/unit/liquidity-page.test.tsx
```

Expected:

- Existing tests pass before adding new failing tests.
- If any existing test already fails, record it in the implementation notes before editing.

---

## 2. 修复全局 Tooltip 底部遮挡

**Current finding:**

- `src/shared/components/Tooltip.tsx` 的 `updatePosition()` 当前只设置 `top = rect.bottom + 8`，没有测量 popover 高度，也不会在底部空间不足时向上翻转。
- `src/styles/dialog-extras.css` 的 `.tooltip-popover` 是 `position: fixed`，但没有 placement 标记、`max-height` 或视口内垂直 clamp。

**Files:**

- Modify: `src/shared/components/Tooltip.tsx`
- Modify: `src/styles/dialog-extras.css`
- Test: `tests/unit/tooltip.test.tsx`

### Task 2.1: 写定位纯函数的失败测试

**Step 1: Add tests**

在 `tests/unit/tooltip.test.tsx` 增加 `computeTooltipPosition` 的纯函数用例：

```ts
import { computeTooltipPosition } from '../../src/shared/components/Tooltip';

it('places the tooltip above the trigger when bottom placement would overflow', () => {
  const position = computeTooltipPosition({
    triggerRect: { left: 100, top: 740, right: 116, bottom: 756, width: 16, height: 16 },
    viewport: { width: 390, height: 800 },
    popover: { width: 240, height: 120 },
  });

  expect(position.placement).toBe('top');
  expect(position.top).toBe(612);
  expect(position.left).toBe(100);
});

it('keeps an oversized tooltip inside the viewport', () => {
  const position = computeTooltipPosition({
    triggerRect: { left: 8, top: 40, right: 24, bottom: 56, width: 16, height: 16 },
    viewport: { width: 320, height: 220 },
    popover: { width: 360, height: 260 },
  });

  expect(position.left).toBe(24);
  expect(position.top).toBe(24);
  expect(position.maxHeight).toBe(172);
});
```

**Step 2: Verify failing test**

Run:

```powershell
pnpm vitest run tests/unit/tooltip.test.tsx
```

Expected:

- FAIL because `computeTooltipPosition` is not exported yet.

### Task 2.2: 实现视口内定位

**Step 1: Export pure helper**

在 `src/shared/components/Tooltip.tsx` 新增类型和 helper：

```ts
type TooltipPlacement = 'top' | 'bottom';

interface TooltipRectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface TooltipPositionInput {
  triggerRect: TooltipRectLike;
  viewport: { width: number; height: number };
  popover: { width: number; height: number };
  gap?: number;
  viewportGap?: number;
}

export interface TooltipPosition {
  left: number;
  top: number;
  placement: TooltipPlacement;
  maxHeight: number;
}

export function computeTooltipPosition(input: TooltipPositionInput): TooltipPosition {
  const gap = input.gap ?? 8;
  const viewportGap = input.viewportGap ?? 24;
  const popoverWidth = Math.min(input.popover.width, Math.max(160, input.viewport.width - viewportGap * 2));
  const maxLeft = Math.max(viewportGap, input.viewport.width - popoverWidth - viewportGap);
  const left = Math.min(Math.max(viewportGap, input.triggerRect.left), maxLeft);
  const availableHeight = Math.max(80, input.viewport.height - viewportGap * 2);
  const popoverHeight = Math.min(input.popover.height, availableHeight);
  const bottomTop = input.triggerRect.bottom + gap;
  const topTop = input.triggerRect.top - popoverHeight - gap;
  const shouldUseTop = bottomTop + popoverHeight > input.viewport.height - viewportGap && topTop >= viewportGap;
  const unclampedTop = shouldUseTop ? topTop : bottomTop;
  const top = Math.min(Math.max(viewportGap, unclampedTop), input.viewport.height - viewportGap - popoverHeight);

  return {
    left,
    top,
    placement: shouldUseTop ? 'top' : 'bottom',
    maxHeight: availableHeight,
  };
}
```

**Step 2: Measure rendered popover**

把 `Tooltip` 内 state 从 `{ left, top }` 改为 `TooltipPosition`，增加 `popoverRef`，并在 open 后使用 popover 的 `getBoundingClientRect()` 重新计算：

```ts
const [position, setPosition] = useState<TooltipPosition>({
  left: 24,
  top: 24,
  placement: 'bottom',
  maxHeight: 240,
});
const popoverRef = useRef<HTMLSpanElement>(null);

const updatePosition = () => {
  const trigger = triggerRef.current;
  if (!trigger || typeof window === 'undefined') return;
  const rect = trigger.getBoundingClientRect();
  const popoverRect = popoverRef.current?.getBoundingClientRect();
  setPosition(
    computeTooltipPosition({
      triggerRect: rect,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      popover: {
        width: popoverRect?.width ?? Math.min(310, Math.max(160, window.innerWidth - 48)),
        height: popoverRect?.height ?? 40,
      },
    }),
  );
};
```

在 portal 节点上挂载：

```tsx
<span
  ref={popoverRef}
  class={`tooltip-popover ${props.popoverClassName ?? ''}`}
  data-placement={position.placement}
  id={tooltipIdRef.current}
  role="tooltip"
  style={{
    left: `${position.left}px`,
    top: `${position.top}px`,
    maxHeight: `${position.maxHeight}px`,
  }}
>
```

**Step 3: Avoid flicker after opening**

在 `open` 后的 effect 中继续调用 `updatePosition()`，保持 resize/scroll 监听不变。不要改动 tooltip 的 hover/focus/touch 行为。

**Step 4: CSS clamp**

在 `src/styles/dialog-extras.css` 的 `.tooltip-popover` 增加：

```css
  overflow-y: auto;
  overscroll-behavior: contain;
```

不新增动画，不修改 z-index。

**Step 5: Run tests**

Run:

```powershell
pnpm vitest run tests/unit/tooltip.test.tsx
```

Expected:

- PASS.

**Step 6: Commit**

```powershell
git add src/shared/components/Tooltip.tsx src/styles/dialog-extras.css tests/unit/tooltip.test.tsx
git commit -m "fix(ui): keep tooltips inside viewport"
```

---

## 3. 修复左上角 Logo 裁切

**Current finding:**

- `src/styles/components.css` 中 `.brand-mark` 当前使用 `object-fit: cover`。如果源 logo 是完整方形 SVG 或带透明边距，`cover` 可能裁掉边缘，导致只显示部分图形。
- 所有 Header 和兼容提示页复用 `.brand-mark`，只改这个 CSS 即可覆盖左上角 logo 和相关场景。

**Files:**

- Modify: `src/styles/components.css`
- Test: `tests/unit/theme.test.ts`
- Test: `tests/unit/app-header.test.tsx`

### Task 3.1: 写 CSS 约束测试

**Step 1: Add test**

在 `tests/unit/theme.test.ts` 增加：

```ts
it('shows the full brand mark without cropping the logo image', () => {
  const css = readFileSync(resolve(projectRoot, 'src/styles/components.css'), 'utf8');
  const brandMarkRule = css.match(/\.brand-mark\s*\{[^}]+\}/)?.[0] ?? '';

  expect(brandMarkRule).toContain('object-fit: contain');
  expect(brandMarkRule).not.toContain('object-fit: cover');
});
```

**Step 2: Verify failing test**

Run:

```powershell
pnpm vitest run tests/unit/theme.test.ts
```

Expected:

- FAIL because CSS still contains `object-fit: cover`.

### Task 3.2: CSS 最小修复

**Step 1: Update `.brand-mark`**

在 `src/styles/components.css` 中将 `.brand-mark` 改为：

```css
.brand-mark {
  border-radius: 10px;
  box-shadow: 0 0 18px rgba(47, 128, 255, 0.18);
  box-shadow: 0 0 18px color-mix(in srgb, var(--tech-blue) 18%, transparent);
  display: block;
  flex: 0 0 auto;
  height: 36px;
  object-fit: contain;
  object-position: center;
  overflow: visible;
  width: 36px;
}
```

移动端已有 `height: 32px; width: 32px;` 保持不变。

**Step 2: Run tests**

Run:

```powershell
pnpm vitest run tests/unit/theme.test.ts tests/unit/app-header.test.tsx
```

Expected:

- PASS.

**Step 3: Commit**

```powershell
git add src/styles/components.css tests/unit/theme.test.ts
git commit -m "fix(ui): show full brand logo"
```

---

## 4. 修复 V3 同币对同费率多仓位只剩一个的问题

**Current finding:**

- `src/ecosystems/evm/features/liquidity/adapters/v3/v3-adapter-base.ts` 的 owner scan 会读取当前钱包最多 50 个 V3 NFT，并按 pair + fee 过滤。adapter 层不是“找到第一个就停止”。
- 真正的风险在 `useLiquidityPositionLookup()`：第一次无 `selectedPositionId` 时返回全部 `positionIds`；页面自动选中第一个 positionId 后，hook 会带 `positionId` 再查单仓位详情。单仓位详情返回的 `positionIds` 只有当前 ID，导致 UI 列表从多个仓位收缩成一个仓位。
- 目标行为：列表一直保留当前 pair + fee 下已发现的全部 `positionIds`；详情、撤出、领取、追加则基于当前选中的 `selectedPositionId`。

**Files:**

- Modify: `src/ecosystems/evm/features/liquidity/use-liquidity-position-lookup.ts`
- Test: `tests/unit/liquidity-v3-adapter.test.ts`
- Test: `tests/unit/liquidity-page.test.tsx`

### Task 4.1: 证明 adapter 会返回多个匹配仓位

**Step 1: Add adapter test**

在 `tests/unit/liquidity-v3-adapter.test.ts` 增加一个同 pair + fee 多仓位用例：

```ts
it('discovers all matching V3 positions for the same pair and fee tier', async () => {
  const client = createV3ReadClientMock({
    ownerTokenIds: [123n, 456n, 789n],
    positions: {
      '123': createV3Position({ token0: TOKEN0, token1: TOKEN1, fee: 2500, liquidity: 10n }),
      '456': createV3Position({ token0: TOKEN0, token1: TOKEN1, fee: 2500, liquidity: 15n }),
      '789': createV3Position({ token0: TOKEN0, token1: TOKEN1, fee: 10000, liquidity: 99n }),
    },
  });
  const adapter = new V3LiquidityAdapter({ config: PANCAKE_V3_TEST_CONFIG, client });

  const position = await adapter.getUserPosition({
    chainId: 56,
    dexType: 'pancake-v3',
    tokenA: TOKEN_A,
    tokenB: TOKEN_B,
    fee: 2500,
    account: USER,
  });

  expect(position.positionIds).toEqual(['123', '456']);
  expect(position.selectedPosition).toBeUndefined();
  expect(position.lpBalance).toBe('25');
});
```

**Step 2: Run adapter test**

Run:

```powershell
pnpm vitest run tests/unit/liquidity-v3-adapter.test.ts
```

Expected:

- PASS or fail only because fixture helper names differ. If fixture helper names differ, adapt to existing helper functions in the file, not production code.

### Task 4.2: 写页面/hook 回归测试，复现列表收缩

**Step 1: Add page test**

在 `tests/unit/liquidity-page.test.tsx` 增加用例：

```ts
it('keeps all discovered V3 position ids after loading the selected position details', async () => {
  getUserPositionMock.mockImplementation(async (input) => {
    if (!input.positionId) {
      return {
        hasPosition: true,
        positionIds: ['123', '456'],
        lpBalance: '30',
        token0: TOKEN_A.address,
        token1: TOKEN_B.address,
        reserve0: '0',
        reserve1: '0',
      };
    }
    return {
      hasPosition: true,
      positionIds: [input.positionId],
      selectedPosition: {
        positionId: input.positionId,
        token0: TOKEN_A.address,
        token1: TOKEN_B.address,
        fee: 2500,
        tickLower: -887220,
        tickUpper: 887220,
        liquidityRaw: input.positionId === '123' ? '10' : '20',
      },
      lpBalance: input.positionId === '123' ? '10' : '20',
      token0: TOKEN_A.address,
      token1: TOKEN_B.address,
      reserve0: '0',
      reserve1: '0',
    };
  });

  renderLiquidityPageWithWallet();

  await screen.findByText('#123');
  expect(screen.getByRole('option', { name: /#123/ })).toBeTruthy();
  expect(screen.getByRole('option', { name: /#456/ })).toBeTruthy();
});
```

**Step 2: Verify failing test**

Run:

```powershell
pnpm vitest run tests/unit/liquidity-page.test.tsx
```

Expected:

- FAIL on current code because after explicit selected-position refresh, `positionIds` collapses to `[selectedPositionId]`.

### Task 4.3: 在 hook 层保留已发现仓位列表

**Step 1: Add merge helper**

在 `src/ecosystems/evm/features/liquidity/use-liquidity-position-lookup.ts` 增加：

```ts
function preserveKnownV3PositionIds(
  result: LiquidityUserPositionResult,
  knownPositionIds: readonly string[] | undefined,
  selectedPositionId: string,
): LiquidityUserPositionResult {
  if (!selectedPositionId || !knownPositionIds?.includes(selectedPositionId)) return result;
  const mergedPositionIds = [...knownPositionIds];
  for (const id of result.positionIds ?? []) {
    if (!mergedPositionIds.includes(id)) mergedPositionIds.push(id);
  }
  return { ...result, positionIds: mergedPositionIds };
}
```

**Step 2: Use functional state update after lookup**

把当前：

```ts
.then((result) => {
  if (!ignore) setPositionLookup({ loading: false, result });
})
```

改为：

```ts
.then((result) => {
  if (ignore) return;
  const selectedPositionId = options.selectedPositionId.trim();
  setPositionLookup((current) => ({
    loading: false,
    result: selectedPositionId
      ? preserveKnownV3PositionIds(result, current.result?.positionIds, selectedPositionId)
      : result,
  }));
})
```

**Step 3: Keep reset behavior unchanged**

保留无钱包、无 pair、pool missing、query key 不匹配时的 `setPositionLookup({ loading: false })`，避免换币对后沿用旧仓位列表。

**Step 4: Run tests**

Run:

```powershell
pnpm vitest run tests/unit/liquidity-v3-adapter.test.ts tests/unit/liquidity-page.test.tsx
```

Expected:

- PASS.

**Step 5: Commit**

```powershell
git add src/ecosystems/evm/features/liquidity/use-liquidity-position-lookup.ts tests/unit/liquidity-v3-adapter.test.ts tests/unit/liquidity-page.test.tsx
git commit -m "fix(liquidity): preserve v3 position choices"
```

---

## 5. 核对指定代币是否无法交易

**Current finding from read-only spot check:**

前置抽查使用 BSC RPC + 当前 RouteFi QuoteEngine 只读 quote，结果如下。该结果只用于指导脚本和后续复核，不作为最终结论：

| 标签 | 用户提供地址 | Checksum 地址 | 初步 token metadata | 初步 quote 结果 |
| --- | --- | --- | --- | --- |
| 薄饼V4 | `0x30117e4bc17d7b044194b76a38365c53b72f7d49` | `0x30117E4bC17d7B044194b76A38365C53b72F7D49` | `GWEI`, 18 decimals | BNB -> token 与 token -> BNB 均无可用 RouteFi quote |
| UNIV2 | `0xbe95e30fdcf5229241cf6e1edf1420fd066170cb` | `0xbE95e30fDcf5229241CF6e1EdF1420fd066170cB` | `DWA`, 18 decimals | BNB -> token 与 token -> BNB 均无可用 RouteFi quote |
| UNIV3 | `0x39b58c3930d4352b2e4d8697ea6188c864455555` | `0x39B58C3930d4352B2E4d8697EA6188C864455555` | `DAGOU`, 18 decimals | 买卖方向均有 RouteFi quote |
| UNIV4 | `0x50cf67a0f0a53a792de1db62cff337e43e3ee5f5` | `0x50Cf67A0F0a53A792de1DB62cFF337E43E3EE5f5` | `PTC`, 18 decimals | 买卖方向均有 RouteFi quote，但抽样路径不是 UniV4-only |
| FST | `0xba7cf4abce45bdb2893a23c6d1906f87026303c5` | `0xBA7cF4ABce45bDB2893A23c6d1906f87026303C5` | `CFIST`, 9 decimals | 买卖方向均有 RouteFi quote |

**Files:**

- Create: `scripts/verify-routefi-token-routes.mjs`
- Create or Modify: `docs/routefi-token-route-checks.md`
- Test/Run: read-only node script

### Task 5.1: 编写只读验证脚本

**Step 1: Create script**

创建 `scripts/verify-routefi-token-routes.mjs`，只使用项目已有 `viem` 依赖：

```js
import { createPublicClient, formatUnits, getAddress, http, isAddress, parseEther, parseUnits } from 'viem';
import { bsc } from 'viem/chains';

const ZERO = '0x0000000000000000000000000000000000000000';
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const QUOTE_ENGINE = '0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0';

const TOKENS = [
  { label: '薄饼V4', address: '0x30117e4bc17d7b044194b76a38365c53b72f7d49' },
  { label: 'UNIV2', address: '0xbe95e30fdcf5229241cf6e1edf1420fd066170cb' },
  { label: 'UNIV3', address: '0x39b58c3930d4352b2e4d8697ea6188c864455555' },
  { label: 'UNIV4', address: '0x50cf67a0f0a53a792de1db62cff337e43e3ee5f5' },
  { label: 'FST', address: '0xba7cf4abce45bdb2893a23c6d1906f87026303c5' },
];

const erc20Abi = [
  { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
];

const quoteEngineAbi = [
  {
    type: 'function',
    name: 'quoteBestExactInput',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenIn', type: 'address' },
      { name: 'tokenOut', type: 'address' },
      { name: 'amountIn', type: 'uint256' },
      { name: 'feeMode', type: 'uint8' },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [
      {
        type: 'tuple',
        components: [
          { name: 'ok', type: 'bool' },
          { name: 'amountOut', type: 'uint256' },
          { name: 'amountInUsed', type: 'uint256' },
          { name: 'amountLimit', type: 'uint256' },
          { name: 'estimatedFee', type: 'uint256' },
          { name: 'routeHash', type: 'bytes32' },
          { name: 'reason', type: 'bytes32' },
          { name: 'protocols', type: 'uint8[]' },
          { name: 'path', type: 'bytes' },
        ],
      },
    ],
  },
];

const protocolLabels = new Map([
  [0, 'UNKNOWN'],
  [1, 'V2_LIKE'],
  [2, 'V3_LIKE'],
  [3, 'PANCAKE_INFINITY_CL'],
  [4, 'PANCAKE_INFINITY_BIN'],
  [5, 'NATIVE_BRIDGE'],
  [6, 'UNISWAP_V4'],
]);

const client = createPublicClient({
  chain: bsc,
  transport: http(process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org'),
});

function normalizeToken(item) {
  if (!isAddress(item.address)) throw new Error(`Invalid address: ${item.address}`);
  return { ...item, checksum: getAddress(item.address) };
}

async function readMetadata(address) {
  const [code, symbol, decimals] = await Promise.all([
    client.getCode({ address }),
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }).catch((error) => `ERROR:${error.shortMessage || error.message}`),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }).catch(() => undefined),
  ]);
  return { hasCode: Boolean(code && code !== '0x'), symbol, decimals };
}

async function quoteExactInput(tokenIn, tokenOut, amountIn) {
  try {
    const result = await client.readContract({
      address: QUOTE_ENGINE,
      abi: quoteEngineAbi,
      functionName: 'quoteBestExactInput',
      args: [tokenIn, tokenOut, amountIn, 0, 100],
    });
    return {
      ok: result.ok,
      amountOut: result.amountOut.toString(),
      amountInUsed: result.amountInUsed.toString(),
      routeHash: result.routeHash,
      reason: result.reason,
      protocols: [...result.protocols].map((id) => protocolLabels.get(Number(id)) || String(id)),
    };
  } catch (error) {
    return { ok: false, error: error.shortMessage || error.message };
  }
}

const blockNumber = await client.getBlockNumber();
const normalized = TOKENS.map(normalizeToken);
const rows = [];

for (const token of normalized) {
  const metadata = await readMetadata(token.checksum);
  const decimals = typeof metadata.decimals === 'number' ? metadata.decimals : 18;
  const buy = await quoteExactInput(ZERO, token.checksum, parseEther('0.001'));
  const sell = await quoteExactInput(token.checksum, ZERO, parseUnits('0.001', decimals));
  rows.push({
    label: token.label,
    userProvided: token.address,
    checksum: token.checksum,
    blockNumber: blockNumber.toString(),
    ...metadata,
    buy,
    sell,
  });
}

console.log(JSON.stringify({ chainId: 56, routeFi: { quoteEngine: QUOTE_ENGINE, wrappedNative: WBNB }, rows }, null, 2));
```

**Step 2: Run script**

Run:

```powershell
node scripts/verify-routefi-token-routes.mjs
```

Expected:

- JSON 输出包含 `chainId: 56`、`blockNumber`、5 行 token 结果。
- 不出现钱包连接、签名、授权或交易请求。

### Task 5.2: 形成交易可用性报告

**Step 1: Create doc**

创建 `docs/routefi-token-route-checks.md`，记录：

- 执行时间。
- BSC block number。
- 当前 RouteFi `QuoteEngine` 地址。
- 每个 token 的 user-provided 地址、checksum 地址、symbol、decimals、bytecode 状态。
- BNB -> token 和 token -> BNB 的 `ok`、`protocols`、`routeHash`、`reason`。
- 对“无法交易”的定义：当前 RouteFi quote 在指定样本金额下 `ok=false` 或 `amountOut=0`，这代表当前前端普通 swap 不应提交该 route；不代表该 token 在所有 DEX、所有金额下永久不可交易。

**Step 2: Mark actionable results**

报告中按结果分三类：

- `可报价`: 买卖方向均 `ok=true`。
- `部分可报价`: 只有一个方向 `ok=true`，或 exact input 可用但 exact output 被协议限制。
- `当前 RouteFi 无可用报价`: 两个方向均 `ok=false` 或 `amountOut=0`。

**Step 3: Run script again and paste exact output summary**

Run:

```powershell
node scripts/verify-routefi-token-routes.mjs
```

Expected:

- 输出与报告一致，包含 block number。

**Step 4: Commit**

```powershell
git add scripts/verify-routefi-token-routes.mjs docs/routefi-token-route-checks.md
git commit -m "chore(routefi): add token route verification report"
```

---

## 6. 文档同步

**Files:**

- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`

### Task 6.1: 更新前端复用说明

**Step 1: Update tooltip guidance**

在 `docs/frontend-reuse-guide.md` 中记录：

- 全局 tooltip 使用 `src/shared/components/Tooltip.tsx`。
- Tooltip 定位必须通过 `computeTooltipPosition()`，不能在业务组件里手写 fixed top/left。
- 底部空间不足时应向上显示；超高内容使用 max-height + scroll。

**Step 2: Update logo guidance**

记录 `.brand-mark` 使用 `object-fit: contain`，Header logo 资源不能通过 `cover` 裁切。

**Step 3: Update V3 liquidity guidance**

记录 V3 仓位读取策略：

- 首次按 owner scan 获取当前 pair + fee 的全部 positionIds。
- 选中仓位后可以读取单仓位详情，但 UI 必须保留已发现的全部 positionIds。
- V4/Infinity 流动性管理仍不恢复。

### Task 6.2: 更新项目状态

**Step 1: Update project status**

在 `docs/project-status.md` 中记录：

- Tooltip 视口内显示修复。
- Header logo 完整显示修复。
- V3 多仓位选择修复。
- 指定 token RouteFi quote 核对报告路径。

**Step 2: Update plans index**

本计划执行完成后，将 `docs/plans/2026-07-09-w-tooltip-logo-v3-position-route-checks.md` 移入 `docs/plans/archive/completed/`，并更新 `docs/plans/README.md` 的“已完成 / 废弃归档计划”。

**Step 3: Commit docs**

```powershell
git add docs/frontend-reuse-guide.md docs/project-status.md docs/plans/README.md docs/plans/2026-07-09-w-tooltip-logo-v3-position-route-checks.md
git commit -m "docs: record ui liquidity route fixes"
```

---

## 7. 验证矩阵

### Automated tests

Run:

```powershell
pnpm vitest run tests/unit/tooltip.test.tsx tests/unit/theme.test.ts tests/unit/app-header.test.tsx tests/unit/liquidity-v3-adapter.test.ts tests/unit/liquidity-page.test.tsx
```

Expected:

- PASS.

Run:

```powershell
pnpm run check
```

Expected:

- `test:unit` PASS.
- `check:i18n` PASS.
- `build` PASS.
- `check:prod-logs` PASS.
- `check:first-screen-runtime` PASS.

### Read-only route verification

Run:

```powershell
node scripts/verify-routefi-token-routes.mjs
```

Expected:

- PASS with JSON output.
- No wallet requests.
- No write transaction.

### Browser visual checks

Run dev server:

```powershell
pnpm run dev -- --host 127.0.0.1
```

Use Chrome / Playwright to verify:

1. Desktop viewport `1280x720`:
   - Header logo is complete.
   - Tooltip near normal area still opens below.
2. Mobile viewport `390x844`:
   - Header logo is complete.
   - Tooltip trigger near bottom opens above and content is not clipped.
3. Liquidity page:
   - With a mocked or real wallet holding two V3 positions for same pair + fee, both position IDs appear in manage selector.
   - Selecting #123 and #456 changes selected detail and action target, but the selector does not collapse.

### Final git checks

Run:

```powershell
git status --short
git log --oneline -5
```

Expected:

- Only planned files changed before each commit.
- Final worktree clean unless unrelated user changes existed before starting.

---

## 8. Expected Final Summary

Implementation final response should include:

- Tooltip 修复文件和验证结果。
- Logo 修复文件和验证结果。
- V3 多仓位修复文件、根因说明和验证结果。
- 5 个 token 的 RouteFi quote 报告结论，并明确“当前 RouteFi 无可用报价”不等于所有 DEX 永久不可交易。
- `pnpm run check`、route verification script、浏览器视觉检查是否通过。
