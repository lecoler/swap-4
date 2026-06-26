# W Quote Error Submit Block Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 当普通兑换询价失败时，用禁用的主交易按钮展示阻断错误文案，并隐藏按钮下方重复错误，避免用户点击无可执行报价的交易。

**Architecture:** 复用现有 `SwapStatus = 'quoteUnavailable'` 和 `resolveSubmitState` 的禁用按钮能力，新增一条“报价阻断文案”数据流。`SwapPage` 在 quote catch 中把询价错误归类为 submit-blocking quote error，清空可执行报价和旧 `finalQuote`；`SwapPanel` 将该文案传给 `resolveSubmitState`，同时不再渲染重复的 `ErrorBanner`。

**Tech Stack:** Preact、TypeScript、Vitest、Testing Library、现有 `SwapPage` / `SwapPanel` / `resolveSubmitState` / RouteFi Onchain 错误映射。

---

## 参考资料

- `docs/routefi-onchain-integration.md`：`NO_ROUTE` 普通交易应提示“暂无可用流动性”，并且不能伪造报价。
- `docs/archive/reference/ca.html`：Quote 错误处理要求，不要对 `NO_ROUTE` 伪造报价。
- `docs/frontend-reuse-guide.md`：`Button`、`ErrorBanner`、`SwapPanel`、`submitApproveTx` / `submitSwapTx` 的现有职责。
- `docs/project-status.md`：当前 RouteFi 询价、交易提交和 EIP-5792 状态。

## 范围确认

- 本计划只处理普通兑换主按钮与询价错误展示，不改报价算法、不改 RouteFi 合约调用、不改内盘合约。
- 询价错误包括但不限于 `NO_ROUTE`、`QUOTE_FAILED`、`TOKEN_TO_TOKEN_NOT_ALLOWED`、source 不支持、RouteFi 未返回 preview。
- 提交后错误不进入按钮文案，仍显示在下方 `ErrorBanner` 或全局交易 toast，例如钱包拒绝、授权失败、链上 revert。
- 连接钱包按钮仍可点击；选择代币、输入金额、余额不足等基础阻断状态优先级高于 quote 错误。
- quote 错误发生后必须清空可执行状态：`quoteResult`、`preview`、`executablePreviewKey`、`finalQuote` 等不能继续驱动提交。

## 推荐交互

### 按钮优先级

```text
选择代币
  -> 输入金额
  -> 金额格式错误
  -> 余额不足
  -> 连接钱包
  -> 询价中
  -> 询价错误禁用按钮
  -> 授权
  -> Swap
```

### 显示规则

- 询价失败时，主按钮禁用，按钮文案显示短错误，例如 `暂无可用流动性。`。
- 这个错误不再在按钮下方重复显示。
- 按钮 `aria-label` 使用同一错误文案。
- 如果错误文案过长，按钮视觉上允许换行或截断，但 `aria-label` 和 `title` 保留完整文案。
- 用户修改 token、金额、滑点或切换方向时，清空 quote blocking message。

---

## Task 1: 扩展 submit-state 支持报价阻断文案

**Files:**
- Modify: `src/swap/submit-state.ts`
- Test: `src/tests/submit-state.test.ts`

**Step 1: Write the failing test**

在 `src/tests/submit-state.test.ts` 新增：

```ts
it('uses quote blocking message as a disabled submit label after form validation', () => {
  expect(
    resolveSubmitState({
      status: 'quoteUnavailable',
      tokenIn: token,
      tokenOut: token,
      payAmount: '1',
      payBalance: '1.5',
      walletConnected: true,
      quoteBlockingMessage: '暂无可用流动性。',
      text,
    }),
  ).toEqual({
    text: '暂无可用流动性。',
    disabled: true,
    reason: 'quoteUnavailable',
  });
});

it('keeps basic validation labels ahead of quote blocking message', () => {
  expect(
    resolveSubmitState({
      status: 'quoteUnavailable',
      tokenIn: token,
      tokenOut: token,
      payAmount: '',
      quoteBlockingMessage: '暂无可用流动性。',
      text,
    }),
  ).toMatchObject({
    text: '输入金额',
    disabled: true,
    reason: 'inputAmount',
  });
});

it('keeps wallet connect clickable ahead of quote blocking message', () => {
  expect(
    resolveSubmitState({
      status: 'quoteUnavailable',
      tokenIn: token,
      tokenOut: token,
      payAmount: '1',
      payBalance: '1.5',
      walletConnected: false,
      quoteBlockingMessage: '暂无可用流动性。',
      text,
    }),
  ).toEqual({
    text: '请先连接钱包',
    disabled: false,
    reason: 'connectWallet',
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- src/tests/submit-state.test.ts
```

Expected: FAIL，因为 `quoteBlockingMessage` 尚未存在。

**Step 3: Add input field**

在 `SubmitStateInput` 新增：

```ts
  quoteBlockingMessage?: string;
```

**Step 4: Apply blocking after wallet validation**

在 `walletConnected === false` 判断后、`status === 'quoteUnavailable'` 判断前新增：

```ts
  if (input.quoteBlockingMessage) {
    // 询价失败时直接把阻断原因放到主按钮，避免用户点击没有可执行 quote 的交易。
    return { text: input.quoteBlockingMessage, disabled: true, reason: 'quoteUnavailable' };
  }
```

**Step 5: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- src/tests/submit-state.test.ts
```

Expected: PASS。

**Step 6: Commit**

```bash
git add src/swap/submit-state.ts src/tests/submit-state.test.ts
git commit -m "feat: block submit with quote error label"
```

---

## Task 2: SwapPanel 用主按钮展示报价错误并隐藏重复 ErrorBanner

**Files:**
- Modify: `src/components/SwapPanel.tsx`
- Create: `src/tests/swap-panel.test.tsx`

**Step 1: Create the failing component test**

新增 `src/tests/swap-panel.test.tsx`：

```tsx
import { render, screen } from '@testing-library/preact';
import { expect, it, vi } from 'vitest';
import { SwapPanel } from '../components/SwapPanel';
import type { Token } from '../routefi/types';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'W',
  decimals: 18,
};

it('shows quote blocking message on the submit button without duplicating the error banner', () => {
  render(
    <SwapPanel
      chainId={56}
      tokenIn={token}
      tokenOut={token}
      payAmount="1"
      receiveAmount=""
      walletConnected
      status="quoteUnavailable"
      quoteBlockingMessage="暂无可用流动性。"
      error="暂无可用流动性。"
      onOpenChart={vi.fn()}
      onPayAmount={vi.fn()}
      onReceiveAmount={vi.fn()}
      onSelectPayToken={vi.fn()}
      onSelectReceiveToken={vi.fn()}
      onSwitchTokens={vi.fn()}
      onSettings={vi.fn()}
      onQuickAmount={vi.fn()}
      onSubmit={vi.fn()}
    />,
  );

  const button = screen.getByRole('button', { name: '暂无可用流动性。' });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByText('暂无可用流动性。', { selector: '.error, .error *' })).toBeNull();
});
```

**Step 2: Run the focused test to verify it fails**

Run:

```bash
pnpm run test:unit -- src/tests/swap-panel.test.tsx
```

Expected: FAIL，因为 `quoteBlockingMessage` prop 尚未接入。

**Step 3: Update SwapPanel props**

在 `SwapPanelProps` 新增：

```ts
  quoteBlockingMessage?: string;
```

调用 `resolveSubmitState` 时传入：

```ts
    quoteBlockingMessage: props.quoteBlockingMessage,
```

隐藏重复错误：

```tsx
      <ErrorBanner message={props.quoteBlockingMessage ? undefined : props.error} />
```

如果按钮文本可能过长，可额外加：

```tsx
        title={submitState.text}
```

如果当前 `Button` 不透传 `title`，本阶段可以只保留 `ariaLabel`，不要扩大按钮组件 API。

**Step 4: Run test to verify it passes**

Run focused test again.

Expected: PASS。

**Step 5: Commit**

```bash
git add src/components/SwapPanel.tsx src/tests/swap-panel.test.tsx src/tests/swap-page.test.tsx
git commit -m "feat: show quote errors on swap button"
```

---

## Task 3: SwapPage 区分询价错误和提交错误

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write the failing tests**

在 `src/tests/swap-page.test.tsx` 覆盖：

1. quote source 抛出 `NO_ROUTE` 时：
   - 主按钮文案为 `暂无可用流动性。`
   - 主按钮 disabled
   - 下方不重复显示错误
   - 点击按钮不会调用提交

2. quote 失败后修改输入金额：
   - 报价阻断文案被清空
   - 按钮回到正常 loading / 输入状态

3. submit 阶段错误仍显示到下方 ErrorBanner：
   - 例如 mock `submitSwapTx` 抛错
   - 按钮不要把提交错误作为禁用文案

测试形态示例：

```tsx
const button = await screen.findByRole('button', { name: '暂无可用流动性。' });
expect((button as HTMLButtonElement).disabled).toBe(true);
expect(screen.queryByText('暂无可用流动性。', { selector: '.error, .error *' })).toBeNull();
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: FAIL，因为页面还只维护统一 `error`。

**Step 3: Add quote blocking state**

在 `SwapPage` 增加：

```ts
  const [quoteBlockingMessage, setQuoteBlockingMessage] = useState('');
```

新增辅助函数：

```ts
  function clearQuoteBlockingMessage(): void {
    setQuoteBlockingMessage('');
  }
```

**Step 4: Clear blocking state on new quote / edit / success**

在以下位置调用 `clearQuoteBlockingMessage()`：

- quote effect 开始前或 `setStatus('previewLoading')` 附近。
- quote 成功后。
- `resetQuoteAfterTokenChange()`。
- 用户输入 pay/receive、切换 token、切换方向、修改滑点时。

不要在提交错误 catch 中清空 quote blocking message，提交阶段应由 `error` 负责。

**Step 5: Handle quote catch as quoteUnavailable**

在 quote catch 中替换当前逻辑：

```ts
        setStatus('error');
        setError(friendlyError(quoteError));
```

改为：

```ts
        const message = friendlyError(quoteError);
        setStatus('quoteUnavailable');
        setQuoteBlockingMessage(message);
        setError('');
        setPreview(undefined);
        setQuoteResult(undefined);
        setLastInternalQuoteResult(undefined);
        setInternalModeKind(undefined);
        setPreviewKey('');
        setExecutablePreviewKey('');
        setFinalQuote(undefined);
        setQuoteRate(undefined);
        setEstimatedQuoteActive(false);
        // 询价失败时不能保留派生数量，避免用户把旧报价误认为当前可执行报价。
        if (quoteSide === 'EXACT_INPUT') setReceiveAmount('');
        else setPayAmount('');
```

保留 `currentQuoteKey` 可以用于调试；如果现有缓存逻辑会误判 freshness，则同时清空 `setCurrentQuoteKey('')`。

**Step 6: Pass blocking message to SwapPanel**

```tsx
          quoteBlockingMessage={quoteBlockingMessage}
          error={quoteBlockingMessage ? '' : error}
```

如果 Task 2 已在 `SwapPanel` 内隐藏重复 `ErrorBanner`，这里仍可传原始 `error`，但推荐传空字符串保持职责清晰。

**Step 7: Guard submit**

在 `submit` 函数开始、连接钱包之后或 active amount 校验后增加：

```ts
      if (quoteBlockingMessage) {
        return;
      }
```

这不是主要防线，主要防线是按钮 disabled；该 guard 用于防止键盘或测试直接触发 `onSubmit`。

**Step 8: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx
```

Expected: PASS。

**Step 9: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/tests/swap-page.test.tsx
git commit -m "fix: block swap after quote errors"
```

---

## Task 4: 文案和样式回归

**Files:**
- Modify: `src/i18n/locales/zh-CN.ts` if needed
- Modify: `src/i18n/locales/zh-TW.ts` if needed
- Modify: `src/i18n/locales/en-US.ts` if needed
- Modify: `src/styles/index.css` if needed
- Test: `src/tests/theme.test.ts` or focused UI tests if existing snapshots assert styles

**Step 1: Check current i18n coverage**

Run:

```bash
rg -n "routefiNoRoute|submitQuoteUnavailable|QUOTE_FAILED|TOKEN_TO_TOKEN_NOT_ALLOWED" src/i18n src/routefi
```

Expected: `NO_ROUTE` 已映射到 `暂无可用流动性。`，缺失的短文案再补。

**Step 2: Keep button text short**

如果 `friendlyError` 可能返回较长技术错误，在 `SwapPage` 增加格式化 helper：

```ts
function quoteBlockingText(error: unknown): string {
  const message = friendlyError(error);
  // 报价阻断按钮只承载用户可理解的短错误；技术细节继续留给控制台或后续调试入口。
  return message.length > 24 ? t('swap.submitQuoteUnavailable') : message;
}
```

优先使用现有 `friendlyError` 的业务映射，只有明显过长时降级为 `暂无报价`。

**Step 3: CSS check**

检查 `.swap-cta` 长文案表现。如果按钮高度固定导致溢出，增加：

```css
.swap-cta {
  white-space: normal;
  line-height: 1.25;
}
```

不要为了错误状态新增大段装饰样式，保持按钮 disabled 态一致。

**Step 4: Run focused tests**

Run:

```bash
pnpm run test:unit -- src/tests/submit-state.test.ts src/tests/swap-page.test.tsx
```

Expected: PASS。

**Step 5: Commit if files changed**

```bash
git add src/i18n/locales src/styles/index.css src/tests/theme.test.ts src/tests/swap-page.test.tsx
git commit -m "style: keep quote error button readable"
```

---

## Task 5: 文档同步

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/plans/README.md`

**Step 1: Update RouteFi docs**

在 `docs/routefi-onchain-integration.md` 错误处理附近补充：

```md
当询价错误会阻断交易时，主交易按钮应进入禁用态并显示短错误文案，例如“暂无可用流动性。”。该错误不再在按钮下方重复展示；按钮下方错误区域保留给提交后错误。
```

**Step 2: Update reuse guide**

更新 `SwapPanel` 和 `resolveSubmitState` 说明：

- `SwapPanel` 支持 `quoteBlockingMessage`。
- `resolveSubmitState` 支持 quote blocking label。

**Step 3: Update project status**

在交易提交或 RouteFi 询价状态中记录：询价阻断错误已进入主按钮 disabled 文案。

**Step 4: Update plans README**

把本计划标记为已执行。

**Step 5: Run docs grep**

Run:

```bash
rg -n "询价错误|暂无可用流动性|quoteBlockingMessage|quoteUnavailable" docs src
```

Expected: docs 与代码命名一致，没有过时描述。

**Step 6: Commit**

```bash
git add docs/frontend-reuse-guide.md docs/project-status.md docs/routefi-onchain-integration.md docs/plans/README.md
git commit -m "docs: update quote error submit block records"
```

---

## Task 6: 回归验收

**Files:**
- No source changes expected.

**Step 1: Run focused tests**

Run:

```bash
pnpm run test:unit -- src/tests/submit-state.test.ts src/tests/swap-page.test.tsx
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

- 输入一个无可用流动性的 RouteFi 交易对。
- 等待询价失败。
- 主按钮显示 `暂无可用流动性。` 并禁用。
- 按钮下方不再重复显示同一错误。
- 修改金额或代币后，按钮错误文案清空并重新进入询价流程。
- 模拟提交阶段错误时，错误仍显示在按钮下方或 toast，不进入禁用按钮文案。

**Step 4: Final commit if needed**

如果验收中只做小修：

```bash
git add <changed-files>
git commit -m "test: verify quote error submit block"
```

---

## 风险与处理

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| 把提交错误误认为询价错误 | 用户看不到真实提交失败原因 | 只在 quote catch 中设置 `quoteBlockingMessage`；submit catch 继续用 `error` |
| 旧 quote 仍可执行 | 用户可能提交过期交易 | quote error 时清空 `quoteResult`、`preview`、`executablePreviewKey`、`finalQuote` |
| 错误文案太长撑开按钮 | UI 不稳定 | 按钮用短文案，必要时 CSS 允许换行或降级为 `暂无报价` |
| 未连接钱包时看不到连接入口 | 用户无法继续 | `walletConnected === false` 优先于 quote blocking message |
| 新盘短暂 `NO_ROUTE` | 用户以为永久不可交易 | 后续可结合轮询文案做“正在发现/验证池子”，本计划先解决不能点击和重复错误 |

## 建议提交顺序

1. `feat: block submit with quote error label`
2. `feat: show quote errors on swap button`
3. `fix: block swap after quote errors`
4. `style: keep quote error button readable`
5. `docs: update quote error submit block records`

## 验收标准

- `NO_ROUTE` 等询价错误时主按钮禁用并显示业务错误文案。
- 询价错误不再在按钮下方重复显示。
- 修改输入后询价错误按钮文案会清空。
- quote error 后没有可执行 `quoteResult` / `finalQuote`。
- 钱包连接、余额不足、金额错误、授权、swap 提交等状态不回归。
- 提交阶段错误仍使用下方错误或 toast，不进入按钮阻断文案。
