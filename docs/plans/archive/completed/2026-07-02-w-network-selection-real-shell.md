# Network Selection Real Shell Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 修正网络选择首屏体验：当同时检测到 EVM 与 Solana、但用户尚未选择网络时，显示极简真实 Header 和整体高斯模糊的 Swap 卡片；Header 的网络按钮提示“请选择”，点击可打开“选择网络”弹层。

**Architecture:** App Shell 保持轻量网络探测与生态分发；网络未选择时进入 `network-pending` UI 状态，只渲染品牌、网络选择按钮、语言入口和一个整体 blur 的 Swap 卡片预览，但不静态导入 EVM runtime、RPC、wallet、quote、token、handler 等运行时模块。新增 `src/shared/components/NetworkSelectionDialog.tsx` 作为链无关的全局网络选择弹层，App pending、EVM 内部切网和后续 Solana 切网都通过适配层复用它；全局网络选择配置继续使用 `src/config/networks.ts` 作为唯一选择列表数据源。选择 EVM 项时把该项 `chainId` 传入 `<EvmShell initialChainId={chainId} />`，未来新增 ETH 后点击 ETH 会进入 `chainId=1`，不会回落默认 BSC。Solana 后续接入时复用同一套页面布局语义，而不是进入另一套首屏样式。

**Tech Stack:** Vite、Preact、TypeScript、Vitest、CSS、现有首屏 runtime 边界检查。

---

## Status

已执行完成。实现结果：网络未选择态改为极简 Header + Swap 整卡 blur + 可重开的 shared 网络选择弹层；EVM 内部切网复用同一 shared 弹层；首屏 runtime 边界检查通过。

## Review Notes

- 网络未选择态 Header 只保留品牌、网络选择按钮和语言入口；导航、钱包按钮、移动端菜单等其他 Header 控件直接不渲染，降低实现和交互复杂度。
- Swap 卡片改为整卡高斯模糊。只需要复刻当前 Swap 卡片的轻量 DOM/class 轮廓，不再拆分金额、余额、token、route 等局部数据 blur。
- “选择网络”弹层需要有 open/close 状态：默认打开；用户关闭后，点击 Header 网络按钮（文案“请选择”）可以重新打开。
- 抽出链无关 `NetworkSelectionDialog` 到 `src/shared/components/NetworkSelectionDialog.tsx`。首屏 pending 和 EVM 内部 `NetworkDialog` 都复用它；不要把 EVM 的 `NetworkDialog` 原样上移，也不要让 shared 组件依赖 EVM `AppChain` 或 EVM 目录下的 `BaseDialog`。
- 首屏“选择网络”弹层可以复用现有选择网络弹层的视觉语言和列表结构，但不能静态 import `src/ecosystems/evm/components/NetworkDialog.tsx`；必须通过 shared 全局弹层实现，继续读取 `src/config/networks.ts`。
- Future ETH 行为测试必须放到独立测试文件并隔离模块导入。`AppShell` 在模块加载时读取 `src/config/networks.ts`，如果在已有顶层 import 的测试文件内 `vi.doMock`，容易 mock 不生效。
- 首屏 runtime 边界验证必须先 `pnpm run build`，再运行 `pnpm run check:first-screen-runtime`；否则扫描到的可能是旧 `dist`。
- Runtime 边界脚本需要同时扫描 `src/app/**` 对 `src/ecosystems/evm/**` 和 `src/ecosystems/solana/**` 的静态 import/export；只允许 `AppShell` 中的动态 `import(...)` 生态分发。
- 执行文档收口前要先看 `git status --short`。当前 `docs/plans/README.md` 已有未提交改动且包含 Solana 计划草稿；更新索引时必须保留这些内容，不要覆盖。
- Header 网络选择按钮不能用 `aria-label={t('Select network')}` 覆盖可见文案；未选择网络时按钮可见文本和 accessible name 都必须包含 `Please select` / `请选择`，否则计划里的测试会失败，也不符合“网络选择提示请选择”的需求。
- 未选网络态的 Header 网络按钮不要复用现有 `.chain-pill`。现有移动端 CSS 会隐藏 `.chain-pill span:not(.chevron-icon)`，会把“请选择”隐藏掉；改用 `.network-pending-chain-button` 自有样式。
- shared `NetworkSelectionDialog` 必须复用 shared `BaseDialog` 的基础弹层行为，不能只实现关闭按钮。需要保留 Escape 关闭、遮罩点击关闭、点击面板不关闭、焦点恢复等现有 `BaseDialog` 行为，避免 EVM 内部切网弹层回退。
- shared 网络选项行的选中态不能把 `status-pill` 和 chevron 作为两个独立 grid 子项挤进 3 列布局；要么使用右侧 trailing 容器，要么明确 4 列布局。本计划采用 trailing 容器。

## Requirement Lock

- 必须显示极简真实 Header：品牌、网络选择按钮、语言入口。
- Header 网络选择按钮文案为“请选择”；未选择网络时不显示 BSC、Solana 或其他具体链名。
- Header 中导航、钱包按钮、移动端菜单和其他操作入口直接隐藏。
- 未选网络时，不加载 EVM/Solana runtime；Swap 卡片主体整体高斯模糊、占位和禁用。
- “选择网络”弹层默认显示；用户关闭后，可以点击 Header 网络选择按钮重新显示。
- 弹层列表直接来自 `src/config/networks.ts`，展示链图片和链名，例如 BSC、Solana。
- EVM 内部网络弹层和首屏网络选择弹层共享同一份全局网络选择配置。
- 后续新增 ETH 时，只需要往全局配置加 `{ networkKind: 'evm', chainId: 1 }`；用户选择 ETH 后进入 EVM 的 `chainId=1`。
- “选择网络”弹层打开时，弹层背后的 Swap 卡片不允许可点击或可聚焦；Header 的网络按钮仅在弹层关闭后用于重新打开弹层。
- Header 网络选择按钮在桌面和移动端都必须可见“请选择”；不要被移动端 `.chain-pill` 规则折叠成只有箭头。
- “选择网络”弹层必须具备现有弹层基础交互：Escape 关闭、点击遮罩关闭、点击面板内容不关闭、关闭后焦点回到触发按钮。

## Network-Pending UI Scope

本计划里的网络未选择态按下面规则执行。核心原则：**Header 极简、Swap 整卡 blur、选择网络弹层可关闭并可从 Header 重新打开**。

| 区域 | 显示方式 | 交互状态 | 原因 |
| --- | --- | --- | --- |
| Brand Logo / MuskSwap 标题 | 清晰显示，不加 blur | 可保留普通品牌链接；如果弹层打开时出现焦点穿透，则临时 `tabIndex={-1}` | 品牌是壳层必需信号 |
| Header 网络按钮 | 清晰显示按钮，文本固定显示“请选择” | 弹层关闭时可点击打开弹层；弹层打开时由弹层遮罩阻止背景点击 | 用户关闭弹层后需要从这里重新打开 |
| Header 语言入口 | 清晰显示，不加 blur | 弹层关闭时可切换语言；弹层打开时由遮罩阻止背景点击。若需要弹层打开时也可切语言，则把语言选择移动进弹层 | 语言不是网络数据，保留当前壳层能力 |
| Header 导航 | 不渲染 | 不可交互 | 未选网络前不暴露 Swap/Liquidity 导航 |
| Header 钱包按钮 | 不渲染 | 不可交互 | 钱包连接依赖所选生态 |
| Header 移动端菜单 | 不渲染 | 不可交互 | Header 已收敛到最小集合，不需要移动菜单 |
| Swap 卡片 | 整个 `.swap-panel` 或 `.network-pending-card` 加高斯 blur，保持当前卡片尺寸 | 禁用内部所有控件，或将整卡包裹层 `pointer-events: none` | 整卡 blur 降低实现复杂度，避免逐项维护数据占位 |
| 选择网络弹层 | 使用 shared `NetworkSelectionDialog`；标题使用 `Select network` / `选择网络`，列表显示 BSC / Solana | 默认打开；可关闭；Header 网络按钮可重新打开 | 取代旧 “Choose network type / 选择网络类型” 弹层，并为 EVM/Solana 后续切网复用 |

Implementation rules:

- Header 不再复刻完整 `AppHeader`，只实现最小三项：品牌、网络选择、语言。
- Swap preview 可以复刻 `swap-layout` + `swap-panel` + AmountBox 轮廓，但整卡使用一个 blur class，不再维护局部 blur 规则。
- 整卡 blur 不能包含选择网络弹层；弹层必须是清晰的独立 overlay。
- `NetworkSelectionDialog` 必须在 `src/shared/components`，只依赖 shared `BaseDialog`、`src/config/networks.ts` 的 `SelectableNetwork` 类型/字段和 `src/shared/i18n`，不得依赖 `src/ecosystems/evm/**`。
- EVM `NetworkDialog` 只作为 wrapper：过滤 `getSelectableEvmNetworks()`，传给 shared 弹层，并把 `SelectableEvmNetwork.chainId` 转回原来的 `onSelect(chainId)`。
- 弹层关闭只隐藏弹层，不改变 `mode`；仍停留在 `network-pending`，直到用户选择 BSC/Solana。
- Header 网络按钮点击只负责 `setNetworkDialogOpen(true)`，不能触发 EVM/Solana runtime 加载；按钮不要设置覆盖可见文本的 `aria-label`。
- 选择 BSC/Solana 后才调用 `onSelectNetwork(network)` 并进入对应生态。
- 把现有 `BaseDialog` 的行为抽到 `src/shared/components/BaseDialog.tsx`，EVM 原路径 `src/ecosystems/evm/components/BaseDialog.tsx` 保留为 re-export，避免一次性改动所有 EVM 弹层调用方。

## Non-Goals

- 不新增第二份网络选择配置。
- 不把 RPC、wrapped token、RouteFi、Handler、钱包 runtime 放进 `src/config/networks.ts`。
- 不在网络未选择态静态导入 `src/ecosystems/evm/**` runtime-heavy 模块。
- 不在网络未选择态静态导入 `src/ecosystems/solana/**` 模块；Solana 当前暂不支持状态继续由 `AppShell` 动态加载。
- 不把 Solana 做成另一套独立首屏 UI。
- 不在未选网络态保留完整 Header 导航、钱包入口或移动菜单。
- 不再做局部数据字段级 blur。
- 不继续使用 `SwapLoadingPreview` 作为网络选择态的底部假卡片；它只能保留给真正的探测/动态加载 loading 状态。

## Current State To Correct

- `src/config/networks.ts` 已经是全局网络选择配置，可以继续沿用并保持轻量字段。
- `src/app/layout/NetworkKindDialog.tsx` 当前把“选择网络类型”弹层包在 `SwapLoadingPreview` 里，这是本计划要修正的核心。
- `src/app/layout/AppShell.tsx` 当前 `mode === 'choose'` 直接返回 `NetworkKindDialog`，导致 Header 网络按钮不存在，也无法关闭弹层后重新打开。
- `tests/unit/app-shell.test.tsx` 当前断言“blurred swap preview”，需要改成断言“极简 Header + 整卡 blur + 可关闭/重开的选择网络弹层”。

## Acceptance Criteria

- 同时检测到 EVM 和 Solana 且没有缓存网络偏好时，页面有极简 Header：品牌、网络选择按钮、语言入口。
- Header 不显示 Swap/Liquidity 导航、钱包按钮、移动菜单和其他操作入口。
- Header 网络选择按钮显示“请选择”，点击后显示“选择网络”弹层。
- “选择网络”弹层默认打开，可关闭；关闭后再次点击 Header 网络选择按钮可以重新打开。
- Swap 卡片整体高斯模糊且禁用内部交互；不再逐项维护局部 blur。
- 网络选择弹层位于 Swap blur 卡片上方，`role="dialog"`，标题为 `Select network` / `选择网络`，列表展示 BSC/Solana 图标和名称。
- App pending 和 EVM 内部 `NetworkDialog` 复用同一个 shared `NetworkSelectionDialog` 展示组件；EVM wrapper 只负责传入 EVM 网络列表和 `chainId` 回调。
- 点击 BSC 后加载 `EvmShell`，并以 `initialChainId=56` 初始化。
- 测试模拟全局配置新增 ETH 后，点击 ETH 会以 `initialChainId=1` 初始化 EVM，不落回 BSC。
- Solana 仍可被选中并进入当前 Solana unsupported 状态；后续 Solana runtime 接入时可替换该状态，但首屏布局原则不变。
- `pnpm run build` 后 `pnpm run check:first-screen-runtime` 通过，`App` 首屏 chunk 不含 EVM/Solana runtime forbidden markers，且 `src/app/**` 无静态 ecosystem import。

---

## Task 1: 先写失败测试，锁定真实 Shell 选择态

**Files:**

- Modify: `tests/unit/app-shell.test.tsx`
- Create: `tests/unit/app-shell-future-evm-network.test.tsx`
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
it('shows a minimal header, blurred swap card, and reopenable network selector', async () => {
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

  const dialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });

  expect(screen.getByRole('banner')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'MuskSwap' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /请选择|Please select/ })).toBeTruthy();
  expect(screen.getByLabelText(/Language|语言/)).toBeTruthy();
  expect(screen.queryByRole('navigation', { name: /Main navigation|主导航/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Connect Wallet|连接钱包/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Open navigation menu|打开导航菜单/ })).toBeNull();
  expect(document.querySelector('.network-pending-shell')).toBeTruthy();
  expect(document.querySelector('.swap-layout.network-pending-layout')).toBeTruthy();
  expect(document.querySelector('.swap-panel.network-pending-card.network-pending-blur')).toBeTruthy();
  expect(document.querySelector('.swap-probe-card')).toBeNull();

  fireEvent.click(within(dialog).getByRole('button', { name: /Close|关闭/ }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /Select network|选择网络/ })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /请选择|Please select/ }));
  const reopenedDialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });

  const bscButton = within(reopenedDialog).getByRole('button', { name: /BSC/ });
  const solanaButton = within(reopenedDialog).getByRole('button', { name: /Solana/ });
  expect(bscButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/bnb.png');
  expect(solanaButton.querySelector('img')?.getAttribute('src')).toBe('/assets/chains/sol.png');

  fireEvent.click(bscButton);

  expect(await screen.findByLabelText('swap-page')).toBeTruthy();
  await waitFor(() => expect(localStorage.getItem('w.selectedChain.v1')).toBe('56'));
});
```

**Step 2: 增加 ETH 选择不会回落 BSC 的测试**

不要直接改生产配置；新增 `tests/unit/app-shell-future-evm-network.test.tsx`，用模块隔离模拟 `src/config/networks.ts` 包含 ETH。测试目标是 AppShell 选择 ETH 后传入 `initialChainId=1`。不要把该用例写进已有顶层 import 了 `AppShell` 的 `app-shell.test.tsx`，否则 mock 容易不生效。

```ts
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Eip1193Request = (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;

function installEthereumProvider(request: Eip1193Request, exposed: Record<string, unknown> = {}) {
  Object.defineProperty(window, 'ethereum', {
    configurable: true,
    value: {
      isMetaMask: true,
      on: vi.fn(),
      removeListener: vi.fn(),
      request,
      ...exposed,
    },
  });
}

describe('AppShell future EVM network selection', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    window.history.replaceState(null, '', '/swap');
    Object.defineProperty(window, 'solana', {
      configurable: true,
      value: { isPhantom: true },
    });
  });

  afterEach(() => {
    vi.doUnmock('../../src/config/networks');
    vi.doUnmock('../../src/ecosystems/evm/pages/swap/SwapPage');
    vi.doUnmock('../../src/ecosystems/evm/runtime/rpc-selection-runtime');
    Object.defineProperty(window, 'ethereum', { configurable: true, value: undefined });
    Object.defineProperty(window, 'solana', { configurable: true, value: undefined });
  });

it('enters EVM with the selected future ETH chain instead of falling back to BSC', async () => {
  const request = vi.fn(async ({ method }) => {
    if (method === 'eth_chainId') return '0x38';
    return null;
  }) as Eip1193Request;
  installEthereumProvider(request, { chainId: '0x38' });

  vi.doMock('../../src/ecosystems/evm/pages/swap/SwapPage', () => ({
    SwapPage: () => <section aria-label="swap-page" />,
  }));
  vi.doMock('../../src/ecosystems/evm/runtime/rpc-selection-runtime', () => ({
    startAppRpcSelection: vi.fn(async () => undefined),
  }));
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

  const dialog = await screen.findByRole('dialog', { name: /Select network|选择网络/ });
  fireEvent.click(within(dialog).getByRole('button', { name: /ETH/ }));

  expect(await screen.findByLabelText('swap-page')).toBeTruthy();
  await waitFor(() => expect(localStorage.getItem('w.selectedChain.v1')).toBe('1'));
});
});
```

**Step 3: Run failing test**

Run:

```bash
pnpm run test:unit -- tests/unit/app-shell.test.tsx tests/unit/app-shell-future-evm-network.test.tsx
```

Expected now:

- Fails because current `mode === 'choose'` renders `SwapLoadingPreview`, not the real pending shell.
- No implementation changes yet.

**Commit:** No commit for failing tests alone unless the repository convention explicitly accepts red commits.

---

## Task 2: 新增未选网络的轻量真实 Shell

**Files:**

- Create: `src/shared/components/NetworkSelectionDialog.tsx`
- Create: `src/shared/components/BaseDialog.tsx`
- Create: `src/app/layout/NetworkPendingShell.tsx`
- Modify: `src/app/layout/AppShell.tsx`
- Delete: `src/app/layout/NetworkKindDialog.tsx` after all imports are removed
- Modify: `src/ecosystems/evm/components/BaseDialog.tsx`
- Modify: `src/shared/i18n/locales/zh-CN.ts`
- Modify: `src/shared/i18n/locales/zh-TW.ts`
- Test: `tests/unit/network-selection-dialog.test.tsx`
- Modify: `tests/unit/base-dialog.test.tsx`
- Read: `src/ecosystems/evm/layout/AppHeader.tsx`
- Read: `src/ecosystems/evm/pages/swap/SwapPage.tsx`
- Read: `src/app/routes.ts`

**Implementation Notes:**

- 先抽出 shared `NetworkSelectionDialog`，再让 `NetworkPendingShell` 和 EVM `NetworkDialog` 复用它。
- `NetworkPendingShell` 只能依赖 app/shared 层：`i18n`、`theme`、静态品牌图片、全局网络配置类型、shared 网络选择弹层。
- 不要从 `src/ecosystems/evm/**` 静态 import UI 组件，因为这些组件可能继续拉入 EVM runtime。
- Header 只渲染品牌、网络选择按钮、语言选择；不要渲染完整导航、钱包按钮或移动菜单。
- 网络选择按钮文案使用 `t('Please select')`，`zh-CN` 翻译为“请选择”，`zh-TW` 翻译为“請選擇”。
- Swap preview 复刻当前卡片轮廓即可，整张 `.swap-panel.network-pending-card` 加 `.network-pending-blur`，内部控件统一禁用或由外层 `pointer-events: none` 锁住。
- `NetworkPendingShell` 内部维护 `networkDialogOpen`，默认 `true`；关闭弹层后，点击 Header 网络选择按钮重新打开。
- 弹层由 shared `NetworkSelectionDialog` 覆盖在 `NetworkPendingShell` 上。
- 先把现有 `src/ecosystems/evm/components/BaseDialog.tsx` 的实现移动/复制到 `src/shared/components/BaseDialog.tsx`，再把 EVM 原文件改成 re-export。
- 移动/复制 `BaseDialog` 时同步调整相对 import：shared 版本应从 `../i18n` 引入 `t`，不能保留 EVM 目录里的 `../../../shared/i18n` 路径。

EVM re-export shape:

```ts
export { BaseDialog } from '../../../shared/components/BaseDialog';
```

- `tests/unit/base-dialog.test.tsx` 改为直接 import `../../src/shared/components/BaseDialog`，保留现有 Escape、遮罩点击、点击面板不关闭、关闭按钮本地化等测试；这样 shared 弹层基础行为被锁定。

Shared dialog shape:

```tsx
import { BaseDialog } from './BaseDialog';
import { t } from '../i18n';
import type { SelectableNetwork } from '../../config/networks';

interface NetworkSelectionDialogProps {
  open: boolean;
  title?: string;
  networks: SelectableNetwork[];
  selectedKey?: string;
  selectedLabel?: string;
  closeLabel?: string;
  onClose: () => void;
  onSelect: (network: SelectableNetwork) => void;
}

export function NetworkSelectionDialog(props: NetworkSelectionDialogProps) {
  const title = props.title ?? t('Select network');
  const closeLabel = props.closeLabel ?? t('Close');
  return (
    <BaseDialog
      open={props.open}
      title={title}
      closeLabel={closeLabel}
      panelClassName="network-kind-dialog network-selection-dialog"
      bodyClassName="network-selection-body"
      onClose={props.onClose}
    >
      <div class="network-kind-list network-selection-list" role="list">
        {props.networks.map((network) => {
          const selected = network.key === props.selectedKey;
          return (
            <button
              class={`network-kind-item network-selection-item${selected ? ' selected' : ''}`}
              key={network.key}
              type="button"
              onClick={() => props.onSelect(network)}
            >
              <img class="network-kind-icon" src={network.iconSrc} alt="" />
              <span class="network-kind-copy">
                <strong>{network.name}</strong>
                <span>{network.networkKind === 'evm' ? t('Chain ID {{chainId}}', { chainId: network.chainId }) : 'Solana'}</span>
              </span>
              <span class="network-selection-trailing">
                {selected && props.selectedLabel ? <span class="status-pill">{props.selectedLabel}</span> : null}
                <span class="chevron-icon" aria-hidden="true" />
              </span>
            </button>
          );
        })}
      </div>
    </BaseDialog>
  );
}
```

Add `tests/unit/network-selection-dialog.test.tsx`:

```ts
import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { NetworkSelectionDialog } from '../../src/shared/components/NetworkSelectionDialog';
import type { SelectableNetwork } from '../../src/config/networks';

const networks: SelectableNetwork[] = [
  { networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56, iconSrc: '/assets/chains/bnb.png' },
  { networkKind: 'solana', key: 'solana', name: 'Solana', iconSrc: '/assets/chains/sol.png' },
];

describe('NetworkSelectionDialog', () => {
  it('renders global network options and calls onSelect', () => {
    const onSelect = vi.fn();
    render(<NetworkSelectionDialog open networks={networks} onClose={vi.fn()} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: /BSC/ }));

    expect(screen.getByRole('dialog', { name: /Select network|选择网络/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Solana/ })).toBeTruthy();
    expect(onSelect).toHaveBeenCalledWith(networks[0]);
  });

  it('supports selected state and close action for wrappers', () => {
    const onClose = vi.fn();
    render(
      <NetworkSelectionDialog
        open
        networks={networks}
        selectedKey="bsc"
        selectedLabel="Current network"
        onClose={onClose}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText('Current network')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Close|关闭/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps shared dialog keyboard and backdrop close behavior', () => {
    const onClose = vi.fn();
    render(<NetworkSelectionDialog open networks={networks} onClose={onClose} onSelect={vi.fn()} />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('dialog', { name: /Select network|选择网络/ }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
```

Suggested component shape。注意：这里是复制当前轻量 DOM/class 语义，不从 EVM 目录 import `AppHeader`、`AmountBox`、`Button`、`TokenSelectButton` 或图标组件。

```tsx
import { useState } from 'preact/hooks';
import { getSelectableNetworks } from '../../config/networks';
import { t, type Locale } from '../../shared/i18n';
import { LOCALE_OPTIONS } from '../../shared/i18n/locale-options';
import { NetworkSelectionDialog } from '../../shared/components/NetworkSelectionDialog';
import type { SelectableNetwork } from '../../config/networks';

interface NetworkPendingShellProps {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onSelectNetwork: (network: SelectableNetwork) => void;
}

export function NetworkPendingShell(props: NetworkPendingShellProps) {
  const [networkDialogOpen, setNetworkDialogOpen] = useState(true);
  const selectNetwork = (network: SelectableNetwork) => {
    setNetworkDialogOpen(false);
    props.onSelectNetwork(network);
  };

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
        <div class="top-actions">
          <button
            class="button app-button app-button-sm network-pending-chain-button"
            type="button"
            onClick={() => setNetworkDialogOpen(true)}
          >
            <span class="network-pending-chain-placeholder" aria-hidden="true" />
            <span>{t('Please select')}</span>
            <span class="chevron-icon" aria-hidden="true" />
          </button>
          <label class="select network-pending-locale">
            <span class="sr-only">{t('Language')}</span>
            <select value={props.locale} onChange={(event) => props.onLocaleChange(event.currentTarget.value as Locale)}>
              {LOCALE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <section class="swap-layout network-pending-layout" aria-label={t('Swap')}>
        <div class="swap-panel network-pending-card network-pending-blur" aria-hidden="true">
          <div class="panel-header">
            <div class="panel-title-block">
              <h1>{t('Swap tokens')}</h1>
            </div>
            <div class="panel-actions" aria-label={t('Trade tools')}>
              <button class="icon-button panel-action-button" type="button" disabled aria-label={t('Open K-line chart')} />
              <button class="icon-button panel-action-button" type="button" disabled aria-label={t('History')} />
              <button class="icon-button panel-action-button" type="button" disabled aria-label={t('Settings')} />
            </div>
          </div>
          <div class="amount-box">
            <div class="amount-meta w-row-between">
              <span class="amount-label-line"><span class="amount-label">{t('Pay')}</span></span>
              <span class="muted amount-balance"><span class="balance-icon" /><span>--</span></span>
            </div>
            <div class="amount-row w-row-between">
              <span class="amount-input network-pending-amount-placeholder">0</span>
              <button class="token-button" type="button" disabled><span class="token-button-symbol">{t('Select')}</span></button>
            </div>
          </div>
          <div class="switch-row">
            <button class="icon-button switch-button network-pending-blur" type="button" disabled aria-label={t('Switch tokens')} />
          </div>
          <div class="amount-box">
            <div class="amount-meta w-row-between">
              <span class="amount-label-line"><span class="amount-label">{t('Receive')}</span></span>
              <span class="muted amount-balance"><span class="balance-icon" /><span>--</span></span>
            </div>
            <div class="amount-row w-row-between">
              <span class="amount-input network-pending-amount-placeholder">0</span>
              <button class="token-button" type="button" disabled><span class="token-button-symbol">{t('Select')}</span></button>
            </div>
          </div>
          <div class="swap-details-shell">
            <div class="swap-details-shell-inner" />
          </div>
          <button class="button primary app-button app-button-primary app-button-lg app-button-block swap-cta" type="button" disabled>
            <span class="app-button-content w-truncate">{t('Select network')}</span>
          </button>
        </div>
      </section>

      <NetworkSelectionDialog
        open={networkDialogOpen}
        networks={getSelectableNetworks()}
        onClose={() => setNetworkDialogOpen(false)}
        onSelect={selectNetwork}
      />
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

**NetworkKindDialog cleanup:** remove `src/app/layout/NetworkKindDialog.tsx` after `AppShell` and `NetworkPendingShell` no longer import it. The shared `NetworkSelectionDialog` replaces its UI role.

**Run:**

```bash
pnpm run test:unit -- tests/unit/base-dialog.test.tsx tests/unit/network-selection-dialog.test.tsx tests/unit/app-shell.test.tsx tests/unit/app-shell-future-evm-network.test.tsx
```

**Acceptance:**

- Shared `NetworkSelectionDialog` renders BSC/Solana, selected label, close action and onSelect callback.
- Shared `NetworkSelectionDialog` 继承 shared `BaseDialog` 的 Escape、遮罩点击、焦点恢复行为；EVM 原 `BaseDialog` 路径仍可用。
- New pending-shell tests pass.
- Existing AppShell tests for DApp browser, unsupported EVM, BSC, Solana unsupported still pass.

**Commit:**

```bash
git add src/shared/components/BaseDialog.tsx src/shared/components/NetworkSelectionDialog.tsx src/app/layout/NetworkPendingShell.tsx src/app/layout/AppShell.tsx src/app/layout/NetworkKindDialog.tsx src/ecosystems/evm/components/BaseDialog.tsx src/shared/i18n/locales/zh-CN.ts src/shared/i18n/locales/zh-TW.ts tests/unit/base-dialog.test.tsx tests/unit/network-selection-dialog.test.tsx tests/unit/app-shell.test.tsx tests/unit/app-shell-future-evm-network.test.tsx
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

.network-pending-layout {
  position: relative;
  z-index: 1;
}

.network-pending-card {
  min-height: 430px;
  pointer-events: none;
}

.network-pending-chain-button {
  align-items: center;
  display: inline-flex;
  gap: 8px;
  justify-content: center;
  min-width: 128px;
}

.network-pending-blur {
  filter: blur(8px);
  opacity: 0.74;
  pointer-events: none;
  user-select: none;
}

.network-pending-chain-placeholder {
  background: color-mix(in srgb, var(--muted) 22%, transparent);
  border-radius: 999px;
  display: inline-block;
  height: 22px;
  width: 22px;
}

.network-pending-amount-placeholder {
  color: var(--muted);
  display: inline-flex;
  min-height: 44px;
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

.network-selection-body {
  display: grid;
  gap: 8px;
}

.network-kind-list {
  display: grid;
  gap: 8px;
}

.network-kind-item {
  align-items: center;
  background: var(--control-bg);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--text);
  display: grid;
  gap: 12px;
  grid-template-columns: 40px 1fr auto;
  min-height: 64px;
  padding: 10px 12px;
  text-align: left;
}

.network-selection-trailing {
  align-items: center;
  display: inline-flex;
  gap: 8px;
  justify-self: end;
  min-width: 0;
}

@media (max-width: 860px) {
  .network-pending-chain-button {
    min-width: 112px;
  }
}
```

Use actual token names available in the repo. Keep border radius at or below existing card radius. Do not add a new backdrop class for this dialog; `NetworkSelectionDialog` should compose shared `BaseDialog` and therefore use the existing `.dialog-backdrop` behavior/styles.

**Run:**

```bash
pnpm run test:unit -- tests/unit/app-shell.test.tsx
pnpm run build
```

**Manual visual check if a browser session is available:**

- Start dev server with `pnpm run dev`.
- Use Chrome/Playwright to inspect desktop and mobile widths.
- Confirm Header only shows brand, “请选择” network button, and language selector.
- Confirm mobile Header still visibly shows “请选择”; it must not collapse to only a chevron.
- Confirm the whole Swap card is blurred and disabled behind the selector.
- Close the selector, then click the Header network button and confirm the selector opens again.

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
- EVM 内部 `NetworkDialog` 改为 shared `NetworkSelectionDialog` 的 wrapper：继续使用 `getSelectableEvmNetworks()` 过滤 `SUPPORTED_CHAINS`，不要维护独立白名单。
- Wrapper 只传 EVM 网络给 shared 弹层，不能把 Solana 显示进 EVM 内部切网弹层。
- Wrapper 把 shared `onSelect(network)` 转成原有 `onSelect(network.chainId)`，保持 EVM 调用方 API 不变。
- Future ETH 测试只用注入配置验证行为，不要求当前生产配置真的开放 ETH。

Suggested EVM wrapper shape:

```tsx
import type { AppChain } from '../config/chains';
import { getSelectableEvmNetworks, type SelectableEvmNetwork } from '../../../config/networks';
import { NetworkSelectionDialog } from '../../../shared/components/NetworkSelectionDialog';
import { t } from '../../../shared/i18n';

interface NetworkDialogProps {
  open: boolean;
  chains: AppChain[];
  chainId: number;
  onClose: () => void;
  onSelect: (chainId: number) => void;
}

export function NetworkDialog(props: NetworkDialogProps) {
  const chainsById = new Map(props.chains.map((chain) => [chain.id, chain]));
  const visibleNetworks = getSelectableEvmNetworks().filter((network) => chainsById.has(network.chainId));
  const selected = visibleNetworks.find((network) => network.chainId === props.chainId);

  const selectNetwork = (network: SelectableEvmNetwork) => {
    props.onSelect(network.chainId);
  };

  return (
    <NetworkSelectionDialog
      open={props.open}
      networks={visibleNetworks}
      selectedKey={selected?.key}
      selectedLabel={t('Current network')}
      onClose={props.onClose}
      onSelect={(network) => {
        if (network.networkKind === 'evm') selectNetwork(network);
      }}
    />
  );
}
```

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

Keep/extend `tests/unit/network-dialog.test.tsx`:

```ts
it('uses the shared network selector but only exposes selectable EVM networks', () => {
  const onSelect = vi.fn();
  render(<NetworkDialog open chains={chains} chainId={56} onClose={vi.fn()} onSelect={onSelect} />);

  expect(screen.getByRole('dialog', { name: /Select network|选择网络/ })).toBeTruthy();
  expect(screen.getByText('当前网络')).toBeTruthy();
  expect(screen.getByRole('button', { name: /BSC/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Solana/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /BASE/ })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /BSC/ }));
  expect(onSelect).toHaveBeenCalledWith(56);
});
```

**Run:**

```bash
pnpm run test:unit -- tests/unit/selectable-networks.test.ts tests/unit/network-dialog.test.tsx
```

**Acceptance:**

- BSC/Solana 来自一份全局配置。
- EVM 内部网络弹层复用 shared `NetworkSelectionDialog`，但只显示全局配置里允许选择的 EVM 链。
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
- Modify: `scripts/assert-first-screen-runtime-boundary.mjs`
- Modify: `docs/performance-budget.md`
- Modify: `docs/ecosystem-runtime-boundary.md`

**Implementation Notes:**

- `SwapLoadingPreview` 不再包网络选择弹层。
- `SwapLoadingPreview` 可以保留给：
  - `mode === 'probing'`
  - `mode === 'evm'` 但 `EvmShell` async chunk 尚未加载
  - `mode === 'solana'` 但 Solana state async chunk 尚未加载
- 扩展 `scripts/assert-first-screen-runtime-boundary.mjs` 的 source scan：`src/app/**` 不允许静态 `import` / `export ... from` 指向 `ecosystems/evm` 或 `ecosystems/solana`；当前 `AppShell` 中动态 `import('../../ecosystems/evm/EvmShell')` 和动态 `import('../../ecosystems/solana/SolanaUnsupportedState')` 允许保留。
- 如果 pending shell 新增文字或 class 误触首屏 forbidden marker，优先改命名，不放宽检查。

**Run:**

```bash
pnpm run build
pnpm run check:first-screen-runtime
```

**Acceptance:**

- `check:first-screen-runtime` passes.
- `App` chunk 不出现 `src/ecosystems/evm` runtime-only 标识、Solana SDK 标识、RPC/handler/quote 标识。
- `src/app/**` 静态 ecosystem import 扫描输出为 `none`。
- Loading 与选择态语义分清：loading 是正在探测/加载；choose 是真实 shell + 网络选择弹层。

**Commit:**

```bash
git add src/app/layout/SwapLoadingPreview.tsx scripts/assert-first-screen-runtime-boundary.mjs docs/performance-budget.md docs/ecosystem-runtime-boundary.md
git commit -m "test: guard pending network runtime boundary"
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

- `docs/frontend-reuse-guide.md`：记录 `src/shared/components/BaseDialog.tsx` 是跨生态弹层基础能力，`src/shared/components/NetworkSelectionDialog.tsx` 是全局网络选择弹层，App pending、EVM 内部切网和后续 Solana 切网都应复用；同时记录网络未选择态使用极简 Header、Swap 整卡 blur、Header 网络按钮可重新打开选择网络弹层。
- `docs/project-status.md`：把当前网络选择状态改为“极简 Header + Swap 整卡 blur + 可重开的选择网络弹层”。
- `docs/todo.md`：记录 Solana 接入后继续沿用相同 Swap UI 布局。
- `docs/plans/README.md`：新增本计划到当前待执行计划列表；执行前状态用“待用户审核”，用户确认后改为“待执行”，执行完成后再移入 `archive/completed/`。

**Important:**

- 执行时先检查 `git status --short`。如果这些文档已有用户未提交改动，只在确认不覆盖用户内容的前提下追加最小增量。
- 当前工作区已有 `docs/plans/README.md` 未提交改动和 Solana 计划草稿；更新 README 时保留已有 Solana 行，不要把索引回滚到旧状态。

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
pnpm run test:unit -- tests/unit/base-dialog.test.tsx tests/unit/network-selection-dialog.test.tsx tests/unit/app-shell.test.tsx tests/unit/app-shell-future-evm-network.test.tsx tests/unit/network-dialog.test.tsx tests/unit/selectable-networks.test.ts
pnpm run check:i18n
pnpm run build
pnpm run check:first-screen-runtime
git diff --check
```

If the repo has a broader check command and time allows:

```bash
pnpm run check
```

**Manual QA Checklist:**

- Desktop: Header 只显示品牌、“请选择”网络按钮和语言入口；Swap 卡片整卡 blur；没有假 preview 卡片。
- Mobile: 弹层居中或底部适配良好，文本不溢出；极简 Header 和整卡 blur 不互相遮挡；Header 网络按钮仍清晰显示“请选择”。
- Close selector: 关闭“选择网络”弹层后仍停留在 network-pending；点击 Header “请选择”按钮可重新打开弹层。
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
- 关键行为说明：极简 Header、Swap 整卡 blur、选择网络弹层关闭后可重开、统一网络配置、ETH future behavior。
- 验证命令和结果。
- 未能验证的事项。
