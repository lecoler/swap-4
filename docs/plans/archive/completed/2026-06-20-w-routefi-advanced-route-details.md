# RouteFi 高级路线详情 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在普通兑换交易明细中新增 RouteFi 高级路线详情，按每个 `route.legs[]` 展示真实 venue、池地址或 `poolId`、fee、hooks、adapter、route hash 等调试级信息，同时保持主兑换路径轻量。

**Architecture:** 主交易明细继续只展示价格、滑点、最小接收/最大支付和轻量兑换路径；高级路线详情通过按需弹层打开，避免把 `adapterData` decode 和大段详情 UI 放进首屏路径。RouteFi route leg 的展示信息统一由 `src/routefi/onchain/*` 的纯函数生成，UI 只消费格式化后的详情模型。

**Tech Stack:** Preact、TypeScript、Vite、Vitest、Playwright、viem `decodeAbiParameters` / `parseAbiParameters`。

---

## 参考文档

- `docs/routefi-protocol-pool-display.md`：RouteFi `quoteResult.route.legs[]` 字段语义、`venueKey` 映射、Infinity / UniV4 `adapterData` decode 结构。
- `docs/routefi-onchain-integration.md`：当前 RouteFi Onchain CA 询价和交易接入规范。
- `docs/frontend-reuse-guide.md`：`QuoteDetails`、`RoutePath`、`BaseDialog`、`CopyIconButton` 复用规则。
- `docs/performance-budget.md`：新增高级弹层必须按需加载，不能拖慢首屏。

## 设计约束

- 不改变当前 swap 执行路径；本计划只补展示和诊断信息。
- 主兑换路径继续使用 `RoutePath`，箭头内只显示 DEX 图标，不恢复独立“DEX 类型”行。
- 高级详情只在 `quoteResult.sourceId === 'routefi'` 且 `quoteResult.raw.quote.route.legs.length > 0` 时出现入口。
- `protocolType=0` 是 V2-like，必须优先用 `venueKey` 区分 Pancake V2、FSTSwap 等；不能再只凭 `protocolType=0` 显示 PancakeSwap V2。
- Pancake Infinity / Uniswap V4 的 `leg.pool === address(0)` 不是实际池地址；详情中应展示从 `adapterData` 解码出的 `poolId`。
- 新增复杂逻辑的代码注释使用简体中文，解释为什么要按 `venueKey` 或 `adapterData` 处理。
- 每个任务完成后按模块提交 git，避免和当前未提交的其他修复混成一个大提交。

## 验收标准

- 单跳 Pancake V3 展示：`Pancake V3`、tokenIn -> tokenOut、真实 `pool`、fee tier、adapter、pool hops。
- `protocolType=0 + venueKey=FST_SWAP` 展示为 `FSTSwap`，不显示 Pancake V2。
- `protocolType=2` 展示为 `Pancake Infinity CL`，不把 `address(0)` 当池地址，能展示 decoded `poolId`、currency0/currency1、fee、tickSpacing、hooks、quoteEnabled、swapEnabled、zeroForOne。
- `protocolType=4` 展示为 `Uniswap V4`，展示 decoded `poolId` 和 hooks。
- 多跳路线的高级详情按 leg 顺序展示，每跳编号和主路径一致。
- 池地址、`poolId`、adapter、hooks、route hash 可复制，并复用 `CopyIconButton` 的“已复制”轻弹层。
- 高级详情弹层打开前，不加载 adapterData decoder 和详情弹层代码。
- `pnpm run check` 通过；涉及 UI 的 Playwright 回归通过。

## Task 0: 开发前检查与隔离

**Files:**
- Read: `docs/todo.md`
- Read: `docs/project-status.md`
- Read: `docs/routefi-protocol-pool-display.md`
- Check: `git status --short --branch`

**Step 1: 确认工作区状态**

Run:

```bash
git status --short --branch
```

Expected: 明确当前分支和未提交文件。若存在与本计划无关的大量改动，先询问是否提交或新建 worktree。

**Step 2: 新建开发分支**

Run:

```bash
git switch -c feature/routefi-advanced-route-details
```

Expected: 当前分支切换到 `feature/routefi-advanced-route-details`。

**Step 3: 记录实现边界**

确认本次只做 RouteFi 路线详情展示，不改 `SwapExecutor`、授权、交易提交、报价选择优先级。

## Task 1: 补齐 protocolType + venueKey 映射

**Files:**
- Modify: `src/routefi/onchain/protocol-label.ts`
- Test: `src/tests/routefi-protocol-label.test.ts`
- Reference: `docs/routefi-protocol-pool-display.md`

**Step 1: 写失败测试**

新增测试覆盖：

```ts
import { buildRouteFiProtocolLabels, buildRouteFiRouteLabel, routeFiProtocolLabel, routeFiVenueKey } from '../routefi/onchain/protocol-label';

it('uses venueKey to distinguish v2-like venues', () => {
  expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('FST_SWAP') })).toBe('FSTSwap');
  expect(routeFiProtocolLabel({ protocolType: 0, venueKey: routeFiVenueKey('PANCAKE_V2') })).toBe('Pancake V2');
});

it('labels infinity and uniswap v4 by venue/protocol', () => {
  expect(routeFiProtocolLabel({ protocolType: 2, venueKey: routeFiVenueKey('PANCAKE_INFINITY') })).toBe('Pancake Infinity CL');
  expect(routeFiProtocolLabel({ protocolType: 4, venueKey: routeFiVenueKey('UNISWAP_V4') })).toBe('Uniswap V4');
});

it('keeps per-hop protocol labels aligned with route legs', () => {
  const legs = [
    { protocolType: 0, venueKey: routeFiVenueKey('FST_SWAP') },
    { protocolType: 2, venueKey: routeFiVenueKey('PANCAKE_INFINITY') },
  ];
  const labels = buildRouteFiProtocolLabels(legs);
  expect(labels).toEqual(['FSTSwap', 'Pancake Infinity CL']);
  expect(buildRouteFiRouteLabel(legs)).toBe('FSTSwap -> Pancake Infinity CL');
});
```

Run:

```bash
pnpm run test:unit -- src/tests/routefi-protocol-label.test.ts
```

Expected: FAIL，因为现有 `routeFiProtocolLabel` 只接收 number，且没有 `venueKey` 映射。

**Step 2: 实现最小映射**

在 `protocol-label.ts` 中：

- 将 `ProtocolType.PANCAKE_V4` 命名语义调整为 `INFINITY`，保留旧常量 alias 以减少迁移风险。
- 新增 `routeFiVenueKey(name)` 测试辅助/生产工具，使用 viem hash 工具生成 `id("...")` 等价 bytes32；如果实现时发现合约 `id()` 与 viem helper 不一致，改为固化文档确认后的 bytes32 常量。
- 新增 `VENUE_LABELS`，按 `venueKey.toLowerCase()` 映射：
  - `PANCAKE_V2` -> `Pancake V2`
  - `PANCAKE_V3` -> `Pancake V3`
  - `PANCAKE_INFINITY` -> `Pancake Infinity CL`
  - `UNISWAP_V4` -> `Uniswap V4`
  - `FST_SWAP` -> `FSTSwap`
  - `CUSTOM_ROUTER` -> `Custom Router`
- 调整函数签名：

```ts
export type RouteFiProtocolLike = Pick<RouteFiOnchainRouteLeg, 'protocolType' | 'venueKey'>;

export function routeFiProtocolLabel(leg: RouteFiProtocolLike): string {
  // protocolType=0 只是 V2-like，必须优先按 venueKey 细分真实 DEX。
  const venueLabel = VENUE_LABELS[leg.venueKey.toLowerCase()];
  if (venueLabel) return venueLabel;
  return PROTOCOL_LABELS[leg.protocolType] ?? `Protocol #${leg.protocolType}`;
}
```

**Step 3: 更新调用点**

把 `buildRouteFiProtocolLabels` 和 `buildRouteFiRouteLabel` 改为接收 `Pick<RouteFiOnchainRouteLeg, 'protocolType' | 'venueKey'>[]`，保持现有 `RouteFiOnchainQuoteSource` 调用不需要额外映射。

**Step 4: 运行测试**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-protocol-label.test.ts src/tests/routefi-onchain-quote-source.test.ts
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/routefi/onchain/protocol-label.ts src/tests/routefi-protocol-label.test.ts src/tests/routefi-onchain-quote-source.test.ts
git commit -m "fix(routefi): label route legs by venue key"
```

## Task 2: 新增 adapterData 解码工具

**Files:**
- Create: `src/routefi/onchain/adapter-data.ts`
- Test: `src/tests/routefi-adapter-data.test.ts`
- Reference: `docs/routefi-protocol-pool-display.md`

**Step 1: 写失败测试**

测试覆盖三类情况：

- V2/V3 返回 `{ kind: 'none' }`，不尝试 decode。
- Pancake Infinity CL 能 decode `poolId`、currency0、currency1、fee、tickSpacing、hooks、quoteEnabled、swapEnabled、zeroForOne。
- Uniswap V4 能 decode 相同核心字段。
- malformed `adapterData` 不抛出到 UI，返回 `{ kind: 'decode-error', message }`。

关键测试示例：

```ts
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { decodeRouteFiAdapterData } from '../routefi/onchain/adapter-data';
import { routeFiVenueKey } from '../routefi/onchain/protocol-label';

it('decodes pancake infinity adapter data', () => {
  const adapterData = encodeAbiParameters(
    parseAbiParameters('(bytes32 poolId, bytes32 venueKey, address poolManager, address currency0, address currency1, address hooks, uint24 fee, int24 tickSpacing, bytes32 parameters, bytes hookData, bytes32 hookDataHash, bool quoteEnabled, bool swapEnabled, uint8 hookStatus, bytes extraData) pool, bool zeroForOne'),
    [
      {
        poolId: '0x1111111111111111111111111111111111111111111111111111111111111111',
        venueKey: routeFiVenueKey('PANCAKE_INFINITY'),
        poolManager: '0x0000000000000000000000000000000000000001',
        currency0: '0x0000000000000000000000000000000000000002',
        currency1: '0x0000000000000000000000000000000000000003',
        hooks: '0x0000000000000000000000000000000000000004',
        fee: 2500,
        tickSpacing: 50,
        parameters: '0x0000000000000000000000000000000000000000000000000000000000000000',
        hookData: '0x',
        hookDataHash: '0x0000000000000000000000000000000000000000000000000000000000000000',
        quoteEnabled: true,
        swapEnabled: true,
        hookStatus: 0,
        extraData: '0x',
      },
      true,
    ],
  );

  const decoded = decodeRouteFiAdapterData({ protocolType: 2, adapterData });
  expect(decoded.kind).toBe('pancake-infinity');
  expect(decoded.poolId).toBe('0x1111111111111111111111111111111111111111111111111111111111111111');
  expect(decoded.zeroForOne).toBe(true);
});
```

Run:

```bash
pnpm run test:unit -- src/tests/routefi-adapter-data.test.ts
```

Expected: FAIL，因为文件不存在。

**Step 2: 实现 decoder**

在 `adapter-data.ts` 中定义：

```ts
export interface RouteFiDecodedV4Pool {
  kind: 'pancake-infinity' | 'uniswap-v4';
  poolId: `0x${string}`;
  venueKey: `0x${string}`;
  poolManager?: Address;
  currency0: Address;
  currency1: Address;
  hooks: Address;
  fee: number;
  tickSpacing: number;
  quoteEnabled: boolean;
  swapEnabled: boolean;
  hookStatus: number;
  zeroForOne: boolean;
}

export type RouteFiDecodedAdapterData =
  | { kind: 'none' }
  | RouteFiDecodedV4Pool
  | { kind: 'decode-error'; message: string };
```

实现要点：

- 使用 `decodeAbiParameters(parseAbiParameters(...), adapterData)`。
- `protocolType=2` 用 Pancake Infinity tuple 字段顺序。
- `protocolType=4` 用 Uniswap V4 tuple 字段顺序。
- catch decode error，并保留短错误信息，不让 UI 崩溃。
- 注释说明：`leg.pool` 对 V4/Infinity 为 `address(0)`，真实池 ID 来自 `adapterData`。

**Step 3: 运行测试**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-adapter-data.test.ts
```

Expected: PASS。

**Step 4: Commit**

```bash
git add src/routefi/onchain/adapter-data.ts src/tests/routefi-adapter-data.test.ts
git commit -m "feat(routefi): decode v4 route adapter data"
```

## Task 3: 生成高级路线详情模型

**Files:**
- Create: `src/routefi/onchain/route-details.ts`
- Test: `src/tests/routefi-route-details.test.ts`
- Modify: `src/routefi/onchain/types.ts`

**Step 1: 写失败测试**

测试覆盖：

- V2/V3 leg 展示真实 `pool`。
- Infinity/UniV4 leg 隐藏 zero address `pool`，展示 decoded `poolId`。
- decode 失败时仍展示基本 leg 信息，并在详情中标记 decode error。
- `routeHash`、`poolHopCount` 保留在整体详情。

示例断言：

```ts
import { ZERO_ADDRESS } from '../config/chains';
import { buildRouteFiAdvancedRouteDetails } from '../routefi/onchain/route-details';
import { routeFiVenueKey } from '../routefi/onchain/protocol-label';

it('does not treat zero pool as real pool for v4-like legs', () => {
  const details = buildRouteFiAdvancedRouteDetails({
    legs: [{
      protocolType: 4,
      venueKey: routeFiVenueKey('UNISWAP_V4'),
      adapter: '0x0000000000000000000000000000000000000010',
      tokenIn: '0x0000000000000000000000000000000000000002',
      tokenOut: '0x0000000000000000000000000000000000000003',
      pool: ZERO_ADDRESS,
      fee: 3000,
      adapterData: '0x1234',
      poolHops: 1,
    }],
    poolHopCount: 1,
    routeHash: '0x2222222222222222222222222222222222222222222222222222222222222222',
  });

  expect(details.legs[0].poolAddress).toBeUndefined();
  expect(details.legs[0].decodeStatus).toBe('error');
});
```

Run:

```bash
pnpm run test:unit -- src/tests/routefi-route-details.test.ts
```

Expected: FAIL。

**Step 2: 实现详情模型**

新增导出类型：

```ts
export interface RouteFiAdvancedRouteDetails {
  routeHash: `0x${string}`;
  poolHopCount: number;
  legs: RouteFiAdvancedRouteLegDetail[];
}

export interface RouteFiAdvancedRouteLegDetail {
  index: number;
  protocolType: number;
  protocolLabel: string;
  venueKey: `0x${string}`;
  adapter: Address;
  tokenIn: Address;
  tokenOut: Address;
  poolAddress?: Address;
  poolId?: `0x${string}`;
  fee: number;
  poolHops: number;
  decoded?: RouteFiDecodedV4Pool;
  decodeStatus: 'none' | 'ok' | 'error';
  decodeError?: string;
}
```

实现：

- `buildRouteFiAdvancedRouteDetails(route: RouteFiOnchainRoute)`。
- V2/V3 `poolAddress = leg.pool`，但 `ZERO_ADDRESS` 不输出。
- 调用 `routeFiProtocolLabel(leg)` 和 `decodeRouteFiAdapterData(leg)`。
- 保留 `fee` 原值，格式化交给 UI。

**Step 3: 运行测试**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-route-details.test.ts src/tests/routefi-adapter-data.test.ts src/tests/routefi-protocol-label.test.ts
```

Expected: PASS。

**Step 4: Commit**

```bash
git add src/routefi/onchain/route-details.ts src/routefi/onchain/types.ts src/tests/routefi-route-details.test.ts
git commit -m "feat(routefi): build advanced route detail model"
```

## Task 4: RouteFi quote source 对齐 venueKey 标签

**Files:**
- Modify: `src/quotes/routefi-onchain-quote-source.ts`
- Test: `src/tests/routefi-onchain-quote-source.test.ts`
- Test mocks: `e2e/mocks/routefi.ts`

**Step 1: 写失败测试**

在现有 RouteFi quote source 测试中加入：

- route leg `protocolType=0 + venueKey=FST_SWAP` 时，`routeLabel` 和 `preview.route.protocols[0]` 为 `FSTSwap`。
- route leg `protocolType=2 + venueKey=PANCAKE_INFINITY` 时，`preview.route.protocols[0]` 为 `Pancake Infinity CL`。
- `preview.route.legs` 保留原始 leg，供高级弹层按需构建详情。

Run:

```bash
pnpm run test:unit -- src/tests/routefi-onchain-quote-source.test.ts
```

Expected: 当前实现会把 `protocolType=0` 显示成 PancakeSwap V2，测试失败。

**Step 2: 更新 quote source**

- 确认 `buildRouteFiProtocolLabels(quote.route.legs)` 已接收完整 leg。
- 保持 `buildPreviewRoute(...).legs = route.legs` 不变。
- 不在 quote source 中提前 decode `adapterData`，避免每次询价都做高级详情工作。

**Step 3: 更新 e2e mock**

在 `e2e/mocks/routefi.ts` 加入至少一个包含 `venueKey` 和 `adapterData` 的多跳样例，后续 UI E2E 复用。

**Step 4: 运行测试**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-onchain-quote-source.test.ts
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/quotes/routefi-onchain-quote-source.ts src/tests/routefi-onchain-quote-source.test.ts e2e/mocks/routefi.ts
git commit -m "fix(routefi): keep venue-aware protocol labels in quotes"
```

## Task 5: 新增 RouteFi 高级详情弹层

**Files:**
- Create: `src/components/RouteFiAdvancedRouteDialog.tsx`
- Modify: `src/styles/index.css`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/routefi-advanced-route-dialog.test.tsx`

**Step 1: 写失败测试**

测试内容：

- 弹层标题为“高级路线详情”。
- 展示整体 `routeHash` 和总池跳数。
- 每个 leg 展示 `#1`、协议名、`tokenIn -> tokenOut`、fee、pool/poolId、adapter。
- V4-like leg 展示 poolId，不展示 zero pool。
- poolId、adapter、hooks、routeHash 旁存在复制按钮。

Run:

```bash
pnpm run test:unit -- src/tests/routefi-advanced-route-dialog.test.tsx
```

Expected: FAIL。

**Step 2: 实现弹层组件**

组件 props：

```ts
interface RouteFiAdvancedRouteDialogProps {
  open: boolean;
  route: RouteFiOnchainRoute;
  tokens?: Token[];
  tokenIn?: Token;
  tokenOut?: Token;
  onClose: () => void;
}
```

实现要求：

- 使用 `BaseDialog`。
- 组件内部调用 `buildRouteFiAdvancedRouteDetails(route)`。
- token 地址优先通过 `tokenIn`、`tokenOut`、`tokens` 映射 symbol；缺失时显示短地址。
- 复制入口复用 `CopyIconButton`，复制 label 使用 i18n。
- 详情布局使用紧凑列表，不使用嵌套卡片堆卡片。
- 对 decode error 显示“池详情解码失败”，并保留原始 protocol/fee/adapter 信息。
- 代码注释用简体中文说明 V4-like 的池信息来源。

**Step 3: 样式**

在 `src/styles/index.css` 添加：

- `.routefi-advanced-route-dialog`
- `.routefi-route-summary`
- `.routefi-route-leg-list`
- `.routefi-route-leg`
- `.routefi-route-field`
- `.routefi-route-copy-value`

要求：

- 移动端宽度跟随现有 dialog。
- 长地址和 bytes32 使用 `word-break: break-all` 或短地址展示，不撑破弹层。
- 字体大小匹配交易明细，不使用 hero 级字号。

**Step 4: i18n**

新增 key 建议：

- `swap.routeDetails`
- `swap.advancedRouteDetails`
- `swap.routeHash`
- `swap.poolHopCount`
- `swap.routeLeg`
- `swap.poolAddress`
- `swap.poolId`
- `swap.adapter`
- `swap.hooks`
- `swap.tickSpacing`
- `swap.quoteEnabled`
- `swap.swapEnabled`
- `swap.zeroForOne`
- `swap.decodeFailed`

**Step 5: 运行测试**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-advanced-route-dialog.test.tsx src/tests/i18n.test.ts
```

Expected: PASS。

**Step 6: Commit**

```bash
git add src/components/RouteFiAdvancedRouteDialog.tsx src/styles/index.css src/i18n/locales/zh-CN.ts src/i18n/locales/zh-TW.ts src/i18n/locales/en-US.ts src/tests/routefi-advanced-route-dialog.test.tsx
git commit -m "feat(routefi): add advanced route details dialog"
```

## Task 6: 接入 QuoteDetails 与 SwapPage 按需加载

**Files:**
- Modify: `src/components/QuoteDetails.tsx`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/quote-details.test.tsx` 或新增 `src/tests/routefi-quote-details.test.tsx`
- Test: `src/tests/swap-page-route-details.test.tsx` 如已有 SwapPage 测试模式可复用

**Step 1: 写失败测试**

覆盖：

- RouteFi quote 有 legs 时，交易明细“兑换路径”行右侧显示“详情”按钮。
- FourMeme / Flap 内盘不显示 RouteFi 高级详情按钮。
- 点击按钮调用 `onOpenRouteDetails`。

示例接口调整：

```ts
interface QuoteDetailsProps {
  ...
  onOpenRouteDetails?: () => void;
}
```

Run:

```bash
pnpm run test:unit -- src/tests/routefi-quote-details.test.tsx
```

Expected: FAIL。

**Step 2: QuoteDetails 添加入口**

- 新增纯函数 `hasRouteFiRouteDetails(quoteResult, preview)` 或在组件内计算。
- 在 `swap.swapPath` 行中，`RoutePath` 后方加入小型图标/文本按钮。
- 按钮文案使用 `swap.routeDetails`。
- 不在 `QuoteDetails` 中 import decoder 或弹层组件。

**Step 3: SwapPage 按需加载弹层**

复用现有 `useLazyComponent` 模式：

```ts
const loadRouteFiAdvancedRouteDialog = () =>
  import('../../components/RouteFiAdvancedRouteDialog').then((module) => module.RouteFiAdvancedRouteDialog);

const [routeDetailsOpen, setRouteDetailsOpen] = useState(false);
const RouteFiAdvancedRouteDialog = useLazyComponent(routeDetailsOpen, loadRouteFiAdvancedRouteDialog);
```

从 `displayQuoteResult.raw` 中用 type guard 取 RouteFi route：

```ts
function getRouteFiRouteFromQuoteResult(result?: QuoteResult): RouteFiOnchainRoute | undefined {
  if (result?.sourceId !== 'routefi') return undefined;
  const raw = result.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  return raw?.quote?.route?.legs?.length ? raw.quote.route : undefined;
}
```

注释说明：高级详情只在用户打开时加载，避免影响首屏和常规询价路径。

**Step 4: 运行测试**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-quote-details.test.tsx
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/components/QuoteDetails.tsx src/pages/swap/SwapPage.tsx src/tests/routefi-quote-details.test.tsx
git commit -m "feat(routefi): lazy load advanced route details"
```

## Task 7: E2E 回归

**Files:**
- Modify: `e2e/swap-exact-input.spec.ts`
- Modify: `e2e/swap-exact-output.spec.ts` if exactOut route mock also supports legs
- Modify: `e2e/mocks/routefi.ts`

**Step 1: 写 E2E 用例**

新增断言：

- 输入金额并获得 RouteFi quote 后，交易明细显示兑换路径。
- 点击“详情”按钮，弹层打开。
- 弹层显示多跳 leg、venue、pool/poolId、fee。
- 点击 poolId 或 adapter 的复制按钮后，出现“已复制”提示。

Run:

```bash
pnpm exec playwright test e2e/swap-exact-input.spec.ts
```

Expected: 首次 FAIL，直到 UI 接入完成。

**Step 2: 修复 mock 与选择器**

- mock route leg 必须包含稳定 `venueKey`、`adapterData`。
- 测试选择器优先使用可访问文本和按钮名，不依赖易变 class。

**Step 3: 运行 E2E**

Run:

```bash
pnpm exec playwright test e2e/swap-exact-input.spec.ts e2e/swap-exact-output.spec.ts
```

Expected: PASS。

**Step 4: Commit**

```bash
git add e2e/swap-exact-input.spec.ts e2e/swap-exact-output.spec.ts e2e/mocks/routefi.ts
git commit -m "test(routefi): cover advanced route details"
```

## Task 8: 文档、性能与最终验证

**Files:**
- Modify: `docs/routefi-protocol-pool-display.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/todo.md`
- Modify: `docs/performance-budget.md` if build output changes materially

**Step 1: 更新文档**

- `docs/routefi-protocol-pool-display.md`：记录高级详情已实现、入口位置、显示字段。
- `docs/frontend-reuse-guide.md`：新增 `RouteFiAdvancedRouteDialog`，更新 `QuoteDetails` 说明。
- `docs/project-status.md`：将 RouteFi 高级路线详情从“待做”改为已实现。
- `docs/plans/README.md`：将本计划标为已执行。
- `docs/todo.md`：移除 RouteFi 高级路线详情待办。

**Step 2: 构建与测试**

Run:

```bash
pnpm run check
pnpm run test:e2e
git diff --check
```

Expected:

- unit tests PASS。
- TypeScript + Vite build PASS。
- Playwright PASS。
- `git diff --check` 无空白错误。

**Step 3: 检查性能**

Run:

```bash
pnpm run build
```

检查输出：

- `RouteFiAdvancedRouteDialog` 和 adapterData decoder 应进入异步 chunk 或至少不显著增加首页主 chunk。
- 如果主 chunk 明显增加，在实现中重新拆分动态 import，再更新 `docs/performance-budget.md`。

**Step 4: 最终 commit**

```bash
git add docs/routefi-protocol-pool-display.md docs/frontend-reuse-guide.md docs/project-status.md docs/plans/README.md docs/todo.md docs/performance-budget.md
git commit -m "docs(routefi): document advanced route details"
```

## 风险与回滚

- 如果 `venueKey` hash 与合约 `id("...")` 生成值不一致，应立即改为使用合约文档或链上样本确认的 bytes32 常量，并补测试锁定。
- 如果某些 RouteFi leg 的 `adapterData` 为空或结构变更，UI 必须降级为基本信息展示，不能阻塞 swap。
- 如果新增弹层显著增大首屏 chunk，必须把 decoder、详情模型和弹层都保持在 lazy chunk。
- FSTSwap 已有本地 `fstswap.jpeg` 图标；高级详情仍必须展示 `FSTSwap` 文本，主路径只展示图标。

## 建议提交顺序

1. `fix(routefi): label route legs by venue key`
2. `feat(routefi): decode v4 route adapter data`
3. `feat(routefi): build advanced route detail model`
4. `fix(routefi): keep venue-aware protocol labels in quotes`
5. `feat(routefi): add advanced route details dialog`
6. `feat(routefi): lazy load advanced route details`
7. `test(routefi): cover advanced route details`
8. `docs(routefi): document advanced route details`
