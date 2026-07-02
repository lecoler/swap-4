# Network Selection Real Shell Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 修正网络选择首屏体验：当同时检测到 EVM 与 Solana、但用户尚未选择网络时，仍正常加载当前真实 Header 和 Swap 卡片布局；仅将依赖具体网络的区域高斯模糊、占位和禁用，并在这套真实 UI 上方展示网络选择弹层。

**Architecture:** App Shell 保持轻量网络探测与生态分发；网络未选择时进入 `network-pending` UI 状态，渲染与当前 EVM 首屏一致的轻量 Header/Swap 布局骨架，但不静态导入 EVM runtime、RPC、wallet、quote、token、handler 等运行时模块。全局网络选择配置继续使用 `src/config/networks.ts` 作为唯一选择列表数据源；弹层和 EVM 内部 `NetworkDialog` 都消费同一份配置。选择 EVM 项时把该项 `chainId` 传入 `<EvmShell initialChainId={chainId} />`，未来新增 ETH 后点击 ETH 会进入 `chainId=1`，不会回落默认 BSC。Solana 后续接入时复用同一套页面布局语义，而不是进入另一套首屏样式。

**Tech Stack:** Vite、Preact、TypeScript、Vitest、CSS、现有首屏 runtime 边界检查。

---

## Status

待执行。

## Requirement Lock

- 必须显示真实应用结构：Header、导航、语言入口、Swap 卡片主体都要出现。
- 未选网络时，不加载 EVM/Solana runtime；只显示网络相关数据的模糊占位。
- 网络选择弹层覆盖在当前真实 UI 上方，而不是重新渲染一个独立的假 Swap preview。
- 弹层列表直接来自 `src/config/networks.ts`，展示链图片和链名，例如 BSC、Solana。
- EVM 内部网络弹层和首屏网络选择弹层共享同一份全局网络选择配置。
- 后续新增 ETH 时，只需要往全局配置加 `{ networkKind: 'evm', chainId: 1 }`；用户选择 ETH 后进入 EVM 的 `chainId=1`。

## Non-Goals

- 不新增第二份网络选择配置。
- 不把 RPC、wrapped token、RouteFi、Handler、钱包 runtime 放进 `src/config/networks.ts`。
- 不在网络未选择态静态导入 `src/ecosystems/evm/**` runtime-heavy 模块。
- 不把 Solana 做成另一套独立首屏 UI。
- 不继续使用 `SwapLoadingPreview` 作为网络选择态的底部假卡片；它只能保留给真正的探测/动态加载 loading 状态。

## Current State To Correct

- `src/config/networks.ts` 已经是全局网络选择配置，可以继续沿用并保持轻量字段。
- `src/app/layout/NetworkKindDialog.tsx` 当前把弹层包在 `SwapLoadingPreview` 里，这是本计划要修正的核心。
- `src/app/layout/AppShell.tsx` 当前 `mode === 'choose'` 直接返回 `NetworkKindDialog`，导致真实 Header/Swap 卡片没有加载。
- `tests/unit/app-shell.test.tsx` 当前断言“blurred swap preview”，需要改成断言“真实 shell + 网络相关区域 blur + 弹层”。

## Acceptance Criteria

- 同时检测到 EVM 和 Solana 且没有缓存网络偏好时，页面有真实 Header/导航和 Swap 卡片布局。
- Swap 卡片中依赖网络的区域有模糊/锁定状态，例如链按钮、token 输入、余额/quote/提交按钮等；布局占位稳定，不跳动。
- 网络选择弹层位于真实 UI 上方，`role="dialog"`，列表展示 BSC/Solana 图标和名称。
- 点击 BSC 后加载 `EvmShell`，并以 `initialChainId=56` 初始化。
- 测试模拟全局配置新增 ETH 后，点击 ETH 会以 `initialChainId=1` 初始化 EVM，不落回 BSC。
- Solana 仍可被选中并进入当前 Solana unsupported 状态；后续 Solana runtime 接入时可替换该状态，但首屏布局原则不变。
- `pnpm run check:first-screen-runtime` 通过，`App` 首屏 chunk 不含 EVM/Solana runtime forbidden markers。

---

## Task 1: 先写失败测试，锁定真实 Shell 选择态

**Files:**

- Modify: `tests/unit/app-shell.test.tsx`
- Read: `src/app/layout/AppShell.tsx`
- Read: `src/app/layout/NetworkKindDialog.tsx`

**Step 1: 替换旧 preview 断言**

把当前测试名和断言：

```ts
it('shows the unified network list over the blurred swap preview when EVM and Solana are both detected', async () => {
  // ...
  expect(document.querySelector('.swap-probe-blur')).toBeTruthy();
});
```

改成真实 UI 选择态断言：

```ts
it('shows the network selector over the real shell with network-dependent areas blurred', async () => {
  const request = vi.fn(async ({ method }) => {
    if (method === 'eth_chainId') return '0x38';
    return null;
  }) as Eip1193Provider['request'];
  installEthereumProvider(request, { chainId: '0x38' });
  Object.defineProperty(window, 'solana', {
    configurable: true,
    value: { isPhantom: true },
  });

  render(<AppShell />);

  const dialog = await screen.findByRole('dialog', { name: /Choose network type|选择网络类型/ });

  expect(screen.getByRole('banner')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'MuskSwap' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Swap/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Liquidity|流动性/ })).toBeTruthy();
  expect(document.querySelector('.network-pending-shell')).toBeTruthy();
  expect(document.querySelector('.network-pending-card')).toBeTruthy();
  expect(document.querySelector('.network-pending-blur')).toBeTruthy();
  expect(document.querySelector('.swap-probe-card')).toBeNull();

  const bscButton = within(dialog).getByRole('button', { name: /BSC/ });
  const solanaButton = within(dialog).getByRole('button', { name: /Solana/ });
  expect(bscButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/bnb.png');
  expect(solanaButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/sol.png');

  fireEvent.click(bscButton);

  expect(await screen.findByLabelText('swap-page')).toBeTruthy();
  await waitFor(() => expect(localStorage.getItem('w.selectedChain.v1')).toBe('56'));
});
```

**Step 2: 增加 ETH 选择不会回落 BSC 的测试**

不要直接改生产配置；用 `vi.doMock` 或模块隔离模拟 `src/config/networks.ts` 包含 ETH。测试目标是 AppShell 选择 ETH 后传入 `initialChainId=1`。建议新增独立 `describe`，避免污染当前文件其它测试：

```ts
it('enters EVM with the selected future ETH chain instead of falling back to BSC', async () => {
  vi.resetModules();
  vi.doMock('../../src/config/networks', async () => {
    const actual = await vi.importActual<typeof import('../../src/config/networks')>('../../src/config/networks');
    const networks: import('../../src/config/networks').SelectableNetwork[] = [
      { networkKind: 'evm', key: 'ethereum', name: 'ETH', chainId: 1, iconSrc: '/assets/chains/ethereum.png' },
      { networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56, iconSrc: '/assets/chains/bnb.png' },
      { networkKind: 'solana', key: 'solana', name: 'Solana', iconSrc: '/assets/chains/sol.png' },
    ];
    return {
      ...actual,
      SELECTABLE_NETWORKS: networks,
      getSelectableNetworks: () => [...networks],
      getSelectableEvmNetworks: () => networks.filter((item): item is import('../../src/config/networks').SelectableEvmNetwork => item.networkKind === 'evm'),
      getSelectableEvmChainIds: () => [1, 56],
      isSelectableEvmChainId: (chainId: number) => chainId === 1 || chainId === 56,
    };
  });

  const { AppShell: MockedAppShell } = await import('../../src/app/layout/AppShell');
  render(<MockedAppShell />);

  const dialog = await screen.findByRole('dialog', { name: /Choose network type|选择网络类型/ });
  fireEvent.click(within(dialog).getByRole('button', { name: /ETH/ }));

  expect(await screen.findByLabelText('swap-page')).toBeTruthy();
  await waitFor(() => expect(localStorage.getItem('w.selectedChain.v1')).toBe('1'));
});
```

If module mocking becomes brittle because `AppShell` is already imported at top level, split this case into `tests/unit/app-shell-future-evm-network.test.tsx` with isolated imports.

**Step 3: Run failing test**

Run:

```bash
pnpm run test:unit -- tests/unit/app-shell.test.tsx
```

Expected now:

- Fails because current `mode === 'choose'` renders `SwapLoadingPreview`, not the real pending shell.
- No implementation changes yet.

**Commit:** No commit for failing tests alone unless the repository convention explicitly accepts red commits.

---

## Task 2: 新增未选网络的轻量真实 Shell

**Files:**

- Create: `src/app/layout/NetworkPendingShell.tsx`
- Modify: `src/app/layout/AppShell.tsx`
- Modify: `src/app/layout/NetworkKindDialog.tsx`
- Read: `src/ecosystems/evm/layout/AppHeader.tsx`
- Read: `src/ecosystems/evm/pages/swap/SwapPage.tsx`
- Read: `src/app/routes.ts`

**Implementation Notes:**

- `NetworkPendingShell` 只能依赖 app/shared 层：`routes`、`i18n`、`theme`、静态品牌图片、全局网络配置类型。
- 不要从 `src/ecosystems/evm/**` 静态 import UI 组件，因为这些组件可能继续拉入 EVM runtime。
- UI 应贴近当前真实 EVM 首屏，而不是假 skeleton：同样的 `main.app-shell`、topbar、导航按钮、语言选择、中心 Swap 卡片、token 输入行、切换按钮、详情行、主按钮。
- 网络相关内容使用真实尺寸占位并加 `.network-pending-blur`，不可点击区域加 `disabled` 或 `aria-disabled="true"`。
- 弹层由 `NetworkKindDialog` 作为 child 覆盖在 `NetworkPendingShell` 上。

Suggested component shape:

```tsx
import { t, type Locale } from '../../shared/i18n';
import { APP_ROUTES } from '../routes';
import { NetworkKindDialog } from './NetworkKindDialog';
import type { SelectableNetwork } from '../../config/networks';

interface NetworkPendingShellProps {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onSelectNetwork: (network: SelectableNetwork) => void;
}

export function NetworkPendingShell(props: NetworkPendingShellProps) {
  return (
    <main class="app-shell network-pending-shell">
      <header class="topbar" role="banner">
        <a class="brand" href="/" aria-label="MuskSwap">
          <img class="brand-mark" src="/assets/brand/musk-logo.png" alt="" />
          <span class="brand-title" aria-hidden="true">
            <img class="brand-title-image brand-title-image-light" src="/assets/brand/nav-title-light.png" alt="" />
            <img class="brand-title-image brand-title-image-dark" src="/assets/brand/nav-title-dark.png" alt="" />
          </span>
        </a>
        <nav class="main-nav" aria-label={t('Main navigation')}>
          {APP_ROUTES.map((route) => (
            <button class={`nav-link${route.id === 'swap' ? ' active' : ''}`} type="button" disabled={route.id !== 'swap'}>
              {t(route.labelKey)}
            </button>
          ))}
        </nav>
        <div class="top-actions">
          <button class="select chain-pill network-pending-blur" type="button" disabled>
            <span class="asset-icon network-pending-icon" aria-hidden="true" />
            <span>{t('Select network')}</span>
          </button>
          <label class="select">
            <span class="sr-only">{t('Language')}</span>
            <select value={props.locale} onChange={(event) => props.onLocaleChange(event.currentTarget.value as Locale)}>
              <option value="en-US">English</option>
              <option value="zh-CN">简体中文</option>
              <option value="zh-TW">繁體中文</option>
            </select>
          </label>
        </div>
      </header>

      <section class="swap-card network-pending-card" aria-label={t('Swap')}>
        <div class="swap-panel-head">
          <button class="swap-tab active" type="button">{t('Swap')}</button>
        </div>
        <div class="amount-box network-pending-blur" aria-hidden="true">{/* fixed placeholder */}</div>
        <button class="swap-direction-button network-pending-blur" type="button" disabled aria-label={t('Switch tokens')} />
        <div class="amount-box network-pending-blur" aria-hidden="true">{/* fixed placeholder */}</div>
        <div class="swap-details network-pending-blur" aria-hidden="true" />
        <button class="button primary app-button app-button-lg app-button-block" type="button" disabled>
          {t('Select network')}
        </button>
      </section>

      <div class="network-pending-dialog-layer">
        <NetworkKindDialog onSelect={props.onSelectNetwork} />
      </div>
    </main>
  );
}
```

Adjust class names to match actual existing CSS names after inspecting the current Swap card markup.

**AppShell change:**

```tsx
if (mode === 'choose') {
  return (
    <NetworkPendingShell
      locale={locale}
      onLocaleChange={changeLocale}
      onSelectNetwork={chooseNetwork}
    />
  );
}
```

**NetworkKindDialog change:**

- Remove `SwapLoadingPreview` import.
- Render only the dialog panel:

```tsx
export function NetworkKindDialog(props: NetworkKindDialogProps) {
  return (
    <div class="network-kind-dialog" role="dialog" aria-modal="true" aria-labelledby="network-kind-title">
      {/* global network list */}
    </div>
  );
}
```

**Run:**

```bash
pnpm run test:unit -- tests/unit/app-shell.test.tsx
```

**Acceptance:**

- New pending-shell tests pass.
- Existing AppShell tests for DApp browser, unsupported EVM, BSC, Solana unsupported still pass.

**Commit:**

```bash
git add src/app/layout/NetworkPendingShell.tsx src/app/layout/AppShell.tsx src/app/layout/NetworkKindDialog.tsx tests/unit/app-shell.test.tsx
git commit -m "fix: render real shell before network selection"
```

---

## Task 3: 补齐网络未选择态 CSS

**Files:**

- Modify: `src/styles/components.css`
- Optional inspect: `src/styles/primitives.css`
- Optional inspect: `src/styles/tokens.css`

**Implementation Notes:**

- Pending shell 必须复用当前应用视觉语言，不做营销页式 hero，不新增装饰性渐变球。
- 模糊层要占位稳定，不能导致 hover、loading 或语言切换后布局跳动。
- 弹层应覆盖在 Swap 卡片上方，背景 UI 保持可识别但不可交互。
- 移动端不能有文本溢出或互相遮挡。

Suggested CSS:

```css
.network-pending-shell {
  position: relative;
}

.network-pending-shell::before {
  background: color-mix(in srgb, var(--bg) 28%, transparent);
  content: '';
  inset: 0;
  pointer-events: none;
  position: fixed;
  z-index: 7;
}

.network-pending-card {
  margin: 0 auto;
  max-width: 480px;
  position: relative;
}

.network-pending-blur {
  filter: blur(7px);
  opacity: 0.74;
  pointer-events: none;
  user-select: none;
}

.network-pending-dialog-layer {
  align-items: center;
  display: flex;
  inset: 0;
  justify-content: center;
  padding: 16px;
  pointer-events: none;
  position: fixed;
  z-index: 8;
}

.network-pending-dialog-layer .network-kind-dialog {
  pointer-events: auto;
}

.network-kind-dialog {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  max-width: min(420px, calc(100vw - 32px));
  padding: 16px;
  width: 100%;
}

.network-kind-list {
  display: grid;
  gap: 8px;
}

.network-kind-item {
  align-items: center;
  background: var(--control-bg);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  color: var(--text);
  display: grid;
  gap: 12px;
  grid-template-columns: 40px 1fr auto;
  min-height: 64px;
  padding: 10px 12px;
  text-align: left;
}
```

Use actual token names available in the repo. Keep border radius at or below existing card radius.

**Run:**

```bash
pnpm run test:unit -- tests/unit/app-shell.test.tsx
pnpm run build
```

**Manual visual check if a browser session is available:**

- Start dev server with `pnpm run dev`.
- Use Chrome/Playwright to inspect desktop and mobile widths.
- Confirm Header and Swap card are visible behind the selector.
- Confirm only network-dependent regions are blurred/disabled.

**Commit:**

```bash
git add src/styles/components.css
git commit -m "style: polish pending network selection shell"
```

---

## Task 4: 保持全局网络配置为唯一选择数据源

**Files:**

- Modify: `src/config/networks.ts` only if type refinements are needed
- Modify: `src/ecosystems/evm/config/chains.ts` only if current filtering is incomplete
- Modify: `src/ecosystems/evm/components/NetworkDialog.tsx`
- Modify: `tests/unit/selectable-networks.test.ts`
- Modify: `tests/unit/network-dialog.test.tsx`

**Implementation Notes:**

- `src/config/networks.ts` 只放 UI 选择必要字段：
  - `networkKind`
  - `key`
  - `name`
  - `iconSrc`
  - EVM-only `chainId`
- EVM runtime 链详情仍留在 `src/ecosystems/evm/config/chains.ts`。
- EVM 内部 `NetworkDialog` 继续使用 `getSelectableEvmNetworks()` 过滤 `SUPPORTED_CHAINS`，不要维护独立白名单。
- Future ETH 测试只用注入配置验证行为，不要求当前生产配置真的开放 ETH。

**Tests to keep or add:**

```ts
expect(getSelectableNetworks()).toEqual([
  expect.objectContaining({ networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56 }),
  expect.objectContaining({ networkKind: 'solana', key: 'solana', name: 'Solana' }),
]);
```

```ts
const networks: SelectableNetwork[] = [
  { networkKind: 'evm', key: 'ethereum', name: 'ETH', chainId: 1, iconSrc: '/assets/chains/ethereum.png' },
  { networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56, iconSrc: '/assets/chains/bnb.png' },
];

expect(getSelectableEvmChainIds(networks)).toEqual([1, 56]);
expect(isSelectableEvmChainId(1, networks)).toBe(true);
```

**Run:**

```bash
pnpm run test:unit -- tests/unit/selectable-networks.test.ts tests/unit/network-dialog.test.tsx
```

**Acceptance:**

- BSC/Solana 来自一份全局配置。
- EVM 内部网络弹层只显示全局配置里允许选择的 EVM 链。
- Future ETH test 保证不会默认落回 BSC。

**Commit:**

```bash
git add src/config/networks.ts src/ecosystems/evm/config/chains.ts src/ecosystems/evm/components/NetworkDialog.tsx tests/unit/selectable-networks.test.ts tests/unit/network-dialog.test.tsx
git commit -m "test: lock selectable network config source"
```

Only stage files that actually changed.

---

## Task 5: 首屏 Runtime 边界与 loading 语义回归

**Files:**

- Modify: `src/app/layout/SwapLoadingPreview.tsx` only if needed
- Modify: `scripts/assert-first-screen-runtime-boundary.mjs` only if new markers are needed
- Modify: `docs/performance-budget.md`
- Modify: `docs/ecosystem-runtime-boundary.md`

**Implementation Notes:**

- `SwapLoadingPreview` 不再包网络选择弹层。
- `SwapLoadingPreview` 可以保留给：
  - `mode === 'probing'`
  - `mode === 'evm'` 但 `EvmShell` async chunk 尚未加载
  - `mode === 'solana'` 但 Solana state async chunk 尚未加载
- 如果 pending shell 新增文字或 class 误触首屏 forbidden marker，优先改命名，不放宽检查。

**Run:**

```bash
pnpm run check:first-screen-runtime
pnpm run build
```

**Acceptance:**

- `check:first-screen-runtime` passes.
- `App` chunk 不出现 `src/ecosystems/evm` runtime-only 标识、Solana SDK 标识、RPC/handler/quote 标识。
- Loading 与选择态语义分清：loading 是正在探测/加载；choose 是真实 shell + 网络选择弹层。

**Commit:**

```bash
git add src/app/layout/SwapLoadingPreview.tsx scripts/assert-first-screen-runtime-boundary.mjs docs/performance-budget.md docs/ecosystem-runtime-boundary.md
git commit -m "docs: clarify pending network runtime boundary"
```

Only stage files that actually changed.

---

## Task 6: 更新项目文档与计划索引

**Files:**

- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/todo.md`
- Modify: `docs/plans/README.md`

**Documentation Updates:**

- `docs/frontend-reuse-guide.md`：记录网络未选择态应复用真实 Header/Swap 布局语义，只 blur 网络依赖区域。
- `docs/project-status.md`：把当前网络选择状态改为“真实 shell 上方弹层选择网络”。
- `docs/todo.md`：记录 Solana 接入后继续沿用相同 Swap UI 布局。
- `docs/plans/README.md`：新增本计划到当前待执行计划列表；执行完成后再移入 archive/completed。

**Important:**

- 执行时先检查 `git status --short`。如果这些文档已有用户未提交改动，只在确认不覆盖用户内容的前提下追加最小增量。

**Run:**

```bash
git diff --check
```

**Commit:**

```bash
git add docs/frontend-reuse-guide.md docs/project-status.md docs/todo.md docs/plans/README.md
git commit -m "docs: document real shell network selection"
```

Only stage files that actually changed.

---

## Task 7: 最终验证与收口

**Run:**

```bash
pnpm run test:unit -- tests/unit/app-shell.test.tsx tests/unit/network-dialog.test.tsx tests/unit/selectable-networks.test.ts
pnpm run check:i18n
pnpm run check:first-screen-runtime
pnpm run build
git diff --check
```

If the repo has a broader check command and time allows:

```bash
pnpm run check
```

**Manual QA Checklist:**

- Desktop: Header 和 Swap 卡片显示在弹层后方；没有假 preview 卡片。
- Mobile: 弹层居中或底部适配良好，文本不溢出；Header/Swap 占位不互相遮挡。
- Click BSC: 进入 EVM Swap 页，`w.selectedChain.v1` 为 `56`。
- Simulated ETH: 进入 EVM Swap 页，`w.selectedChain.v1` 为 `1`。
- Click Solana: 进入当前 Solana unsupported 状态，且不启动 EVM RPC selection。
- Unsupported EVM chain direct launch: 仍显示 unsupported state，不误进 pending shell。
- No wallet/no readable network: 仍显示 DApp browser required state。

**Final Commit:**

If previous task commits were not made individually, create one final scoped commit:

```bash
git add <changed files>
git commit -m "fix: use real shell for network selection"
```

**Final Response Should Include:**

- 修改摘要。
- 主要文件列表。
- 关键行为说明：真实 shell、blur 范围、统一网络配置、ETH future behavior。
- 验证命令和结果。
- 未能验证的事项。
