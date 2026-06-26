# RouteFi Fast Swap Mode Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在设置弹层新增“极速模式”开关，开启后 RouteFi exact input 交易使用 Mode B：`swapBestExactInput`，由合约在交易内重新寻找当前最优路线。

**Architecture:** 询价链路保持不变，仍由 `RouteFiOnchainQuoteSource` 调 `QuoteEngine.quoteBestExactInput.staticCall` 生成预估数量、路径展示和 `amountOutMin`。设置开关只影响最终 `SwapExecutor` calldata：默认 Mode A 继续传 `route`，极速模式下 exact input 改为不传 `route` 的 `swapBestExactInput`；exact output 第一阶段继续保持 Mode A。

**Tech Stack:** Preact、TypeScript、Vitest、Vite、viem、localStorage、现有 `QuoteSource` / `FinalQuote` / `SwapSettingsDialog` / EIP-5792 交易工具。

---

## 参考资料

- `docs/routefi-onchain-integration.md`：Mode A/Mode B 交易规则；Mode B 明确要求 UI 仍先做 indicative quote，`userMinOut` 不能传 `0`。
- `docs/archive/reference/ca.html`：原始 CA 文档里的 `swapBestExactInput` 示例。
- `docs/frontend-reuse-guide.md`：设置弹层、交易工具和 RouteFi final quote 的复用入口。
- `docs/project-status.md`：当前交易设置、RouteFi Onchain 和授权/提交状态。

## 范围确认

- 本计划只接 RouteFi Onchain 普通兑换，不影响 `native-wrap`、FourMeme、OpenFour、Flap 和流动性页面。
- `SwapSettingsDialog` 当前也被流动性页复用；“极速模式”必须只在 `SwapPage` 显式传入控制 props 时渲染，不能无条件出现在流动性设置里。
- 第一阶段只支持 RouteFi exact input 使用 Mode B。
- exact output 仍走 `swapExactOutputWithRoute`，避免 V4/Infinity exact output 支持不一致带来的失败边界。
- 开启极速模式后，UI 仍展示预估数量和预估路径；实际成交路径可能在交易内重算后变化。
- `amountOutMin` 必须使用 `QuoteEngine` 返回的原始 `quote.amountOutMin`，不能使用 UI-only 0.8% 偏移后的展示值。
- ERC20 授权 spender 仍是 `SwapExecutor`，授权额度仍为 `uint256.max`；BNB exact input 的 `value` 仍是 `params.amountIn`。

## 设计结论

### 用户体验

- 设置弹层新增开关：`极速模式`。
- 帮助文案说明：
  - 开启后，RouteFi 按输入数量交易时由合约在交易内重新选择当前最优路线。
  - 页面仍会先询价并显示预估数量和预估路径。
  - 实际成交路径可能和提交前展示路径不同，gas 可能略高。
  - 按接收数量交易暂不使用极速模式。
- 主按钮仍显示 `Swap`，不新增“Fast Swap”按钮，避免增加主流程复杂度。
- 兑换路径主展示不变；后续如果用户需要，可以在高级路线详情里加“预估路径”提示，本阶段不额外扩大 UI 范围。

### 数据流

```text
useFastSwapSettings
  -> SwapPage
    -> buildFinalQuoteForSource({ routeFiExecutionMode })
      -> buildRouteFiOnchainFinalQuote({ executionMode })
        -> Mode A: swapExactInputWithRoute(params, route, amountOutMin, recipient, deadline)
        -> Mode B: swapBestExactInput(params, amountOutMin, recipient, deadline)
```

### 兼容性

- “节省 Gas”开启时，approve + swap 的 EIP-5792 批量流程继续复用 `FinalQuote`，只是 `swapTx.data` 变成 `swapBestExactInput`。
- “节省 Gas”关闭时，提前授权检测仍调用同一个 final quote builder，按钮状态和真实提交函数保持一致。
- 切换“极速模式”后必须清空旧 `finalQuote`，如果当前处于 `approveReady` / `readyToSwap`，应回到 `previewReady` 重新构造 final quote，避免使用旧模式 calldata。

---

## Task 1: 极速模式偏好持久化

**Files:**
- Create: `src/wallet/fast-swap-settings.ts`
- Test: `src/tests/fast-swap-settings.test.ts`

**Step 1: Write the failing test**

新增测试覆盖默认关闭、存储开启、存储关闭：

```ts
import { describe, expect, it } from 'vitest';
import { getStoredFastSwapEnabled, storeFastSwapEnabled } from '../wallet/fast-swap-settings';

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
}

describe('fast-swap-settings', () => {
  it('defaults to disabled', () => {
    expect(getStoredFastSwapEnabled(storage())).toBe(false);
  });

  it('stores the global fast swap preference', () => {
    const target = storage();
    storeFastSwapEnabled(true, target);
    expect(getStoredFastSwapEnabled(target)).toBe(true);

    storeFastSwapEnabled(false, target);
    expect(getStoredFastSwapEnabled(target)).toBe(false);
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- src/tests/fast-swap-settings.test.ts
```

Expected: FAIL，因为 `src/wallet/fast-swap-settings.ts` 尚未存在。

**Step 3: Write minimal implementation**

```ts
type FastSwapSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

const FAST_SWAP_STORAGE_KEY = 'w.routefiFastSwap.v1';

function resolveStorage(storage?: FastSwapSettingsStorage): FastSwapSettingsStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function getStoredFastSwapEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  return targetStorage?.getItem(FAST_SWAP_STORAGE_KEY) === 'true';
}

export function storeFastSwapEnabled(enabled: boolean, storage?: FastSwapSettingsStorage): void {
  // 极速模式是普通兑换的全局执行偏好，不按链拆分；具体是否生效由 RouteFi final quote 决定。
  resolveStorage(storage)?.setItem(FAST_SWAP_STORAGE_KEY, enabled ? 'true' : 'false');
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- src/tests/fast-swap-settings.test.ts
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/wallet/fast-swap-settings.ts src/tests/fast-swap-settings.test.ts
git commit -m "feat: add fast swap preference storage"
```

---

## Task 2: 极速模式 hook

**Files:**
- Create: `src/wallet/use-fast-swap-settings.ts`
- Test: `src/tests/use-fast-swap-settings.test.tsx`

**Step 1: Write the failing test**

测试 hook 初始化和切换会同步 storage：

```tsx
import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { useFastSwapSettings } from '../wallet/use-fast-swap-settings';

function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
}

function Host({ targetStorage }: { targetStorage: Pick<Storage, 'getItem' | 'setItem'> }) {
  const settings = useFastSwapSettings({ storage: targetStorage });
  return (
    <button
      type="button"
      aria-pressed={settings.fastSwapEnabled}
      onClick={() => settings.onFastSwapChange(!settings.fastSwapEnabled)}
    >
      极速模式
    </button>
  );
}

describe('useFastSwapSettings', () => {
  it('toggles the stored fast swap preference', () => {
    const targetStorage = storage();
    render(<Host targetStorage={targetStorage} />);

    const button = screen.getByRole('button', { name: '极速模式' });
    expect(button.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- src/tests/use-fast-swap-settings.test.tsx
```

Expected: FAIL，因为 hook 尚未存在。

**Step 3: Write minimal implementation**

```ts
import { useCallback, useState } from 'preact/hooks';
import { getStoredFastSwapEnabled, storeFastSwapEnabled } from './fast-swap-settings';

type FastSwapSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface UseFastSwapSettingsInput {
  storage?: FastSwapSettingsStorage;
}

export function useFastSwapSettings(input: UseFastSwapSettingsInput = {}) {
  const [fastSwapEnabled, setFastSwapEnabled] = useState(() =>
    getStoredFastSwapEnabled(input.storage),
  );

  const onFastSwapChange = useCallback((enabled: boolean) => {
    setFastSwapEnabled(enabled);
    storeFastSwapEnabled(enabled, input.storage);
  }, [input.storage]);

  return {
    fastSwapEnabled,
    onFastSwapChange,
  };
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- src/tests/use-fast-swap-settings.test.tsx
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/wallet/use-fast-swap-settings.ts src/tests/use-fast-swap-settings.test.tsx
git commit -m "feat: add fast swap settings hook"
```

---

## Task 3: 设置弹层新增“极速模式”

**Files:**
- Modify: `src/components/SwapSettingsDialog.tsx`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Modify: `src/styles/index.css`
- Test: `src/tests/swap-settings-dialog.test.tsx`

**Step 1: Write the failing test**

在 `SwapSettingsDialog` 测试中新增：

```tsx
it('shows fast swap switch and explains it with tooltip', () => {
  const onFastSwapChange = vi.fn();
  render(
    <SwapSettingsDialog
      {...defaultSettingsProps}
      fastSwapEnabled={false}
      onFastSwapChange={onFastSwapChange}
    />,
  );

  const fastSwapSwitch = screen.getByRole('switch', { name: '极速模式' });
  expect(fastSwapSwitch.getAttribute('aria-checked')).toBe('false');

  fireEvent.click(fastSwapSwitch);
  expect(onFastSwapChange).toHaveBeenCalledWith(true);

  const helpButton = screen.getByRole('button', { name: '极速模式说明' });
  fireEvent.mouseEnter(helpButton);

  expect(screen.getByRole('tooltip').textContent).toContain('链上重新选择当前最优路线');
  expect(screen.getByRole('tooltip').textContent).toContain('仍会先显示预估数量');
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- src/tests/swap-settings-dialog.test.tsx
```

Expected: FAIL，因为 props、文案和 UI 尚未接入。

**Step 3: Update component props**

在 `SwapSettingsDialogProps` 新增：

```ts
  fastSwapEnabled?: boolean;
  onFastSwapChange?: (enabled: boolean) => void;
```

组件内部新增：

```ts
  const fastSwapChecked = Boolean(props.fastSwapEnabled);
```

在“节省 Gas”设置项下方新增；必须用 `props.onFastSwapChange` 做条件渲染，避免流动性页复用设置弹层时显示普通兑换专属开关：

```tsx
      {props.onFastSwapChange ? (
      <div class="fast-swap-setting">
        <div class="setting-copy">
          <h3 class="fast-swap-title">
            <span>{t('settings.fastSwapTitle')}</span>
            <Tooltip className="fast-swap-help" label={t('settings.fastSwapHelpLabel')} content={t('settings.fastSwapHelp')}>
              <HelpCircleIcon />
            </Tooltip>
          </h3>
        </div>
        <button
          class={`setting-switch${fastSwapChecked ? ' active' : ''}`}
          type="button"
          role="switch"
          aria-checked={fastSwapChecked}
          aria-label={t('settings.fastSwapTitle')}
          onClick={() => {
            // 极速模式只改变 RouteFi exactIn 的最终执行函数，报价展示和滑点保护仍走现有 quote。
            props.onFastSwapChange?.(!fastSwapChecked);
          }}
        >
          <span class="setting-switch-thumb" aria-hidden="true" />
        </button>
      </div>
      ) : null}
```

测试需补一条：未传 `onFastSwapChange` 时不渲染“极速模式”，防止影响 `LiquidityPage`。

**Step 4: Add i18n keys**

`zh-CN`：

```ts
    fastSwapTitle: '极速模式',
    fastSwapHelpLabel: '极速模式说明',
    fastSwapHelp: '开启后，交易按输入数量提交时会由合约在链上重新选择当前最优路线。页面仍会先显示预估数量和预估路径，但实际成交路径可能不同，gas 也可能略高。按接收数量交易暂不使用极速模式。',
```

`zh-TW` 和 `en-US` 同步补齐。

**Step 5: Update styles**

复用现有设置行样式：

```css
.theme-setting,
.gas-saving-setting,
.fast-swap-setting {
  ...
}
```

如果 `.gas-saving-title` 有专用样式，应将 `.fast-swap-title` 一并纳入，避免标题和问号图标对齐差异。

**Step 6: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- src/tests/swap-settings-dialog.test.tsx
```

Expected: PASS。

**Step 7: Commit**

```bash
git add src/components/SwapSettingsDialog.tsx src/i18n/locales src/styles/index.css src/tests/swap-settings-dialog.test.tsx
git commit -m "feat: add fast swap setting control"
```

---

## Task 4: RouteFi final quote 支持 Mode B exact input

**Files:**
- Modify: `src/routefi/onchain/final-quote.ts`
- Test: `src/tests/routefi-onchain-final-quote.test.ts`

**Step 1: Write the failing test**

新增测试：开启极速模式时 exact input 编码 `swapBestExactInput`，不传 route。

```ts
it('builds a fast exact-input swap without passing the route', async () => {
  const raw = rawQuote();

  const finalQuote = await buildRouteFiOnchainFinalQuote({
    chainId: 56,
    quote: quoteResult(raw),
    inputToken: bnb,
    account,
    publicClient: publicClient(0n),
    now: () => nowMs,
    executionMode: 'fast-swap',
  });

  const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
  expect(decoded.functionName).toBe('swapBestExactInput');
  expect(normalizeDecodedAddresses(decoded.args)).toEqual([raw.params, 297n, account, 1_700_000_300n]);
});
```

新增测试：exact output 即使传入 `fast-swap` 也保持 `swapExactOutputWithRoute`。

```ts
it('keeps exact-output swaps on fixed-route mode when fast swap is requested', async () => {
  const raw = rawQuote({
    params: { tokenIn: ZERO_ADDRESS, tokenOut: usdt.address, amountIn: 0n, amountOut: 300n, feeMode: FeeMode.FROM_INPUT },
    quote: { amountIn: 100n, amountOut: 300n, amountOutMin: 0n, maxAmountIn: 120n },
  });

  const finalQuote = await buildRouteFiOnchainFinalQuote({
    chainId: 56,
    quote: quoteResult(raw),
    inputToken: bnb,
    account,
    publicClient: publicClient(0n),
    now: () => nowMs,
    executionMode: 'fast-swap',
  });

  const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
  expect(decoded.functionName).toBe('swapExactOutputWithRoute');
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-onchain-final-quote.test.ts
```

Expected: FAIL，因为 `executionMode` 尚未支持。

**Step 3: Add execution mode type**

```ts
export type RouteFiExecutionMode = 'fixed-route' | 'fast-swap';
```

在 `BuildRouteFiOnchainFinalQuoteOptions` 新增：

```ts
  executionMode?: RouteFiExecutionMode;
```

**Step 4: Update swap calldata builder**

```ts
function buildSwapTx(
  raw: RouteFiOnchainRawQuote,
  inputToken: Token,
  recipient: `0x${string}`,
  deadline: bigint,
  executionMode: RouteFiExecutionMode,
): TxPayload {
  const nativeValue = isNativeToken(inputToken) ? getRequiredInput(raw).toString() : undefined;
  if (isExactOutput(raw.params)) {
    return {
      to: raw.config.contracts.swapExecutor,
      data: encodeFunctionData({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapExactOutputWithRoute',
        args: [raw.params, raw.quote.route, raw.params.amountOut, raw.quote.maxAmountIn, recipient, deadline],
      }),
      value: nativeValue,
    };
  }

  if (executionMode === 'fast-swap') {
    return {
      to: raw.config.contracts.swapExecutor,
      data: encodeFunctionData({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapBestExactInput',
        args: [raw.params, raw.quote.amountOutMin, recipient, deadline],
      }),
      value: nativeValue,
    };
  }

  return {
    to: raw.config.contracts.swapExecutor,
    data: encodeFunctionData({
      abi: SWAP_EXECUTOR_ABI,
      functionName: 'swapExactInputWithRoute',
      args: [raw.params, raw.quote.route, raw.quote.amountOutMin, recipient, deadline],
    }),
    value: nativeValue,
  };
}
```

构建 `FinalQuote` 时：

```ts
  const executionMode = options.executionMode ?? 'fixed-route';
```

并把 `finalQuoteId` 加上模式后缀，便于测试和排查：

```ts
    finalQuoteId: `onchain-${executionMode}-${options.quote.requestKey}`,
```

**Step 5: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-onchain-final-quote.test.ts
```

Expected: PASS。

**Step 6: Commit**

```bash
git add src/routefi/onchain/final-quote.ts src/tests/routefi-onchain-final-quote.test.ts
git commit -m "feat: support routefi fast swap calldata"
```

---

## Task 5: SwapPage 接入极速模式设置

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write the failing tests**

测试重点：

- 设置弹层能切换“极速模式”。
- 开启后，RouteFi exact input 提交构造 `swapBestExactInput`。
- 切换极速模式后会清空旧 final quote，避免沿用旧模式 calldata。

建议在现有 `SwapPage` 测试中 mock `buildRouteFiOnchainFinalQuote`，断言参数：

```ts
expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledWith(expect.objectContaining({
  executionMode: 'fast-swap',
}));
```

关闭时断言：

```ts
expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledWith(expect.objectContaining({
  executionMode: 'fixed-route',
}));
```

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: FAIL，因为页面尚未接入 hook 和参数。

**Step 3: Import hook and mode type**

```ts
import type { RouteFiExecutionMode } from '../../routefi/onchain/final-quote';
import { useFastSwapSettings } from '../../wallet/use-fast-swap-settings';
```

如果直接导入 `RouteFiExecutionMode` 会让 lazy chunk 变大，则将类型移动到轻量文件，例如 `src/routefi/onchain/execution-mode.ts`，`final-quote.ts` 和 `SwapPage.tsx` 都从这里导入。

**Step 4: Add settings state**

```ts
  const fastSwapSettings = useFastSwapSettings();
  const routeFiExecutionMode: RouteFiExecutionMode = fastSwapSettings.fastSwapEnabled ? 'fast-swap' : 'fixed-route';
```

**Step 5: Pass mode to final quote builders**

修改 `buildFinalQuoteForSource` input：

```ts
  routeFiExecutionMode?: RouteFiExecutionMode;
```

RouteFi 分支：

```ts
    return buildRouteFiOnchainFinalQuote({
      chainId: input.chainId,
      quote: input.quote,
      inputToken: input.inputToken,
      account: input.account,
      executionMode: input.routeFiExecutionMode ?? 'fixed-route',
    });
```

提前授权检测：

```ts
        module.buildRouteFiOnchainFinalQuote({
          chainId,
          quote: quoteResult,
          inputToken: tokenIn,
          account: wallet.account,
          executionMode: routeFiExecutionMode,
        }),
```

正式提交：

```ts
        nextFinal = await buildFinalQuoteForSource({
          chainId,
          quote: refreshed.quoteResult as QuoteResult,
          inputToken: tokenIn as Token,
          outputToken: tokenOut as Token,
          account: activeWallet.account,
          routeFiExecutionMode,
        });
```

**Step 6: Clear stale final quote when mode changes**

新增切换处理：

```ts
  function updateFastSwapEnabled(enabled: boolean): void {
    fastSwapSettings.onFastSwapChange(enabled);
    // 切换执行模式后旧 calldata 已不可信，必须重新构造 final quote。
    setFinalQuote(undefined);
    if (quoteResult?.sourceId === 'routefi' && (status === 'approveReady' || status === 'readyToSwap')) {
      setStatus('previewReady');
    }
  }
```

提前授权检测 effect 的依赖补上 `routeFiExecutionMode`。

**Step 7: Pass props into settings dialog**

```tsx
          fastSwapEnabled={fastSwapSettings.fastSwapEnabled}
          onFastSwapChange={updateFastSwapEnabled}
```

**Step 8: Run tests to verify they pass**

Run:

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: PASS。

**Step 9: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/tests/swap-page.test.tsx
git commit -m "feat: wire fast swap mode into swap page"
```

---

## Task 6: 文档同步

**Files:**
- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`

**Step 1: Update RouteFi integration docs**

在 `Mode B：Fast Swap` 下补充当前实现状态：

```md
当前前端通过设置弹层“极速模式”控制 Mode B。开启后仅 RouteFi exact input 使用 `swapBestExactInput`；exact output 仍使用 `swapExactOutputWithRoute`。

极速模式不会跳过询价。前端仍必须先调用 `QuoteEngine.quoteBestExactInput.staticCall` 获取预估数量、预估路径和 `amountOutMin`，并把原始 `quote.amountOutMin` 作为 `userMinOut` 传入交易。
```

**Step 2: Update reuse guide**

更新：

- `SwapSettingsDialog`：增加“极速模式”开关。
- `buildRouteFiOnchainFinalQuote`：增加 `executionMode`，支持 `fixed-route` / `fast-swap`。
- `useFastSwapSettings`：记录持久化开关。

**Step 3: Update project status**

更新交易设置和 RouteFi Onchain Swap 状态，标记 Mode B exact input 已作为可选极速模式接入。

**Step 4: Update plans README**

把本计划从“当前有效计划”标记为已执行。

**Step 5: Run docs grep**

Run:

```bash
rg -n "极速模式|Fast Swap|swapBestExactInput|Mode B" docs
```

Expected: docs 中 Mode B 说明一致，不再出现“尚未接入”类过时描述。

**Step 6: Commit**

```bash
git add docs/routefi-onchain-integration.md docs/frontend-reuse-guide.md docs/project-status.md docs/plans/README.md
git commit -m "docs: update fast swap mode records"
```

---

## Task 7: 回归验收

**Files:**
- No source changes expected.

**Step 1: Run focused tests**

Run:

```bash
pnpm run test:unit -- src/tests/fast-swap-settings.test.ts src/tests/use-fast-swap-settings.test.tsx src/tests/swap-settings-dialog.test.tsx src/tests/routefi-onchain-final-quote.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS。

**Step 2: Run full verification**

Run:

```bash
pnpm run test:unit
pnpm run build
git diff --check
```

Expected:

- unit tests pass。
- build pass。
- `git diff --check` 无空白错误；Windows CRLF 提示可接受。

**Step 3: Manual verification**

优先使用 Control Chrome 验收：

- 打开设置弹层，确认“极速模式”开关默认关闭。
- 开启“极速模式”，输入 RouteFi exact input 交易，确认仍显示预估数量和兑换路径。
- 提交前如 ERC20 allowance 不足，未开启“节省 Gas”时仍主动显示授权按钮。
- exact input 开启极速模式时，交易 calldata 解码为 `swapBestExactInput`。
- exact output 即使开启极速模式，也仍解码为 `swapExactOutputWithRoute`。
- native-wrap、FourMeme、OpenFour、Flap 不受“极速模式”影响。

**Step 4: Final commit if needed**

如果验收中只改了测试或小修：

```bash
git add <changed-files>
git commit -m "test: verify fast swap mode"
```

---

## 风险与处理

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| 实际成交路径和预估路径不同 | 用户可能误以为路径固定 | 设置帮助文案明确“预估路径”；主路径保持轻量 |
| Mode B 交易内重报价失败 | 交易 revert | 复用现有 `REQUOTE_BELOW_MIN_OUT` / `QUOTE_FAILED` 错误提示 |
| gas 变高 | 用户成本上升 | 帮助文案说明；默认关闭 |
| 切换开关后沿用旧 calldata | 可能执行错误模式 | 切换时清空 `finalQuote`，并让授权预检重新构造 |
| exact output 兼容性不稳定 | 可能出现退款/最大输入边界问题 | 第一阶段 exact output 保持 Mode A |

## 建议提交顺序

1. `feat: add fast swap preference storage`
2. `feat: add fast swap settings hook`
3. `feat: add fast swap setting control`
4. `feat: support routefi fast swap calldata`
5. `feat: wire fast swap mode into swap page`
6. `docs: update fast swap mode records`

## 验收标准

- 默认关闭时，RouteFi exact input 仍调用 `swapExactInputWithRoute`。
- 开启极速模式时，RouteFi exact input 调用 `swapBestExactInput`。
- RouteFi exact output 不受极速模式影响，仍调用 `swapExactOutputWithRoute`。
- UI 仍先显示预估数量，不允许无 quote 直接上链。
- `userMinOut` 使用 `quote.amountOutMin` 原始值，不使用 0.8% UI 展示偏移值。
- ERC20 授权、BNB `value`、EIP-5792 批量提交、余额刷新和输入复位流程保持现有行为。
