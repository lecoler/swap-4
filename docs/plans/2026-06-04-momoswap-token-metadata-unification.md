# MomoSwap Token Metadata Unification Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 统一兑换路径、选择代币弹层、导入代币、K线标题等位置的代币信息解析能力，未知合约地址通过链上查询和缓存解析为真实币符，不再显示“未知代币”。

**Architecture:** 建立统一 `token metadata registry`，按优先级读取：后端 token 列表、内置常用代币、自定义导入代币、内存/localStorage 缓存、链上 multicall 查询。UI 只消费统一 resolver，不再各自直接读链或自行兜底。链上查询优先 multicall 批量读取 `symbol/name/decimals`，失败时降级为单 token 查询。

**Tech Stack:** Preact, TypeScript, Vite, viem `erc20Abi`/`multicall`, localStorage cache, Vitest.

---

## Scope

本计划覆盖以下位置：

- `兑换路径`：后端返回地址时显示币符，未知地址异步解析，失败时显示省略地址，不显示“未知代币”。
- `选择代币弹层`：搜索合约地址、列表渲染、导入预览统一使用 metadata resolver。
- `导入代币`：复用同一套缓存和链上读取，不再独立逐个读 `name/symbol/decimals`。
- `K线标题`：币对标题优先使用统一 metadata，避免池子或地址导致标题不一致。
- 后续可复用：交易记录、风险弹层、路由详情。

## Resolution Priority

统一优先级如下：

1. 后端接口 `/v1/tokens` 返回的 token 列表。
2. 内置常用代币 `src/tokens/common-tokens.ts`。
3. 用户自定义导入代币。
4. 内存缓存。
5. localStorage 缓存。
6. 链上 multicall 查询。
7. 单 token 链上查询兜底。
8. 最终失败兜底为省略地址，例如 `0x1234...abcd`。

---

### Task 1: Create Shared Token Metadata Types And Cache

**Files:**

- Create: `src/tokens/token-metadata-cache.ts`
- Modify: `src/tokens/token-metadata.ts`
- Test: `src/tests/token-metadata-cache.test.ts`

**Step 1: Write failing tests**

覆盖：

- 写入 token metadata 后可按 `chainId + address` 命中。
- localStorage 缓存可恢复。
- 过期缓存会被忽略。
- 地址大小写不影响命中。

**Step 2: Implement cache module**

建议导出：

```ts
export interface CachedTokenMetadata {
  chainId: number;
  address: `0x${string}`;
  symbol: string;
  name?: string;
  decimals?: number;
  updatedAt: number;
}

export const TOKEN_METADATA_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function getCachedTokenMetadata(chainId: number, address: string, now?: number): CachedTokenMetadata | undefined;
export function setCachedTokenMetadata(metadata: CachedTokenMetadata, storage?: Storage): void;
export function clearTokenMetadataCache(storage?: Storage): void;
```

**Step 3: Run tests**

```bash
npm run test -- token-metadata-cache
```

Expected: cache tests pass.

---

### Task 2: Build Known Token Registry From Backend, Common, Custom Tokens

**Files:**

- Create: `src/tokens/token-registry.ts`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/token-registry.test.ts`

**Step 1: Write failing tests**

覆盖：

- 后端 token 优先级高于链上缓存。
- 内置常用代币补全后可被地址解析。
- 自定义导入代币可被地址解析。
- 同地址不同大小写去重。

**Step 2: Implement registry**

建议导出：

```ts
export interface TokenRegistry {
  chainId: number;
  tokens: Token[];
  byAddress: Map<string, Token>;
}

export function buildTokenRegistry(chainId: number, backendTokens: Token[], customTokens: Token[]): TokenRegistry;
export function findTokenInRegistry(registry: TokenRegistry, address: string): Token | undefined;
```

实现要求：

- 内部调用 `mergeCommonTokens(chainId, backendTokens)`。
- 再合并 `customTokens`。
- `byAddress` 使用小写地址。

**Step 3: Wire in SwapPage**

`SwapPage` 当前已经有：

```ts
const merged = mergeTokens(mergeCommonTokens(chainId, backendTokens), getCustomTokens(chainId));
```

实施时改成：

```ts
const registry = buildTokenRegistry(chainId, backendTokens, getCustomTokens(chainId));
setTokens(registry.tokens);
```

先保持 `tokens` state，后续 UI 仍可消费数组；registry 可按需 `useMemo` 得出。

---

### Task 3: Add Multicall Token Metadata Reader

**Files:**

- Create: `src/wallet/token-metadata-reader.ts`
- Modify: `src/tokens/token-metadata.ts`
- Test: `src/tests/token-metadata-reader.test.ts`

**Step 1: Write failing tests**

覆盖：

- 批量读取多个 ERC20 的 `symbol/name/decimals`。
- 部分 token 失败时不影响其它 token。
- multicall 失败时 fallback 到单 token 查询。
- 原生币 `ZERO_ADDRESS` 不走 ERC20 读取。

**Step 2: Implement reader**

建议导出：

```ts
export interface TokenMetadataInfo {
  chainId: number;
  address: `0x${string}`;
  symbol: string;
  name?: string;
  decimals?: number;
}

export async function readTokenMetadataInfo(chainId: number, address: `0x${string}`): Promise<TokenMetadataInfo>;
export async function readTokenMetadataInfoMulticall(chainId: number, addresses: `0x${string}`[]): Promise<Record<string, TokenMetadataInfo>>;
```

实现要求：

- 使用 `createPublicClient` + `toViemChain(getChain(chainId))`。
- multicall contracts 每个地址读取 `symbol/name/decimals`。
- `allowFailure: true`，单个字段失败时仍尽量返回可用字段。
- `symbol` 必须存在；没有 symbol 的 token 视为失败。
- 按 chain 的 `multicall3Address` 显式传入 `multicallAddress`。

---

### Task 4: Unify resolveTokenMetadata

**Files:**

- Modify: `src/tokens/token-metadata.ts`
- Test: `src/tests/token-metadata.test.ts`

**Step 1: Write failing tests**

覆盖：

- 已知 registry 命中时不读链。
- localStorage 缓存命中时不读链。
- 未知 token 会读链并写缓存。
- 读取失败抛出可显示错误，导入弹层仍能展示失败态。

**Step 2: Refactor API**

保留现有 `resolveTokenMetadata(chainId, address)`，向后兼容 `TokenSelector`。

新增更完整 API：

```ts
export interface ResolveTokenMetadataOptions {
  knownTokens?: Token[];
  reader?: typeof readTokenMetadataInfo;
  batchReader?: typeof readTokenMetadataInfoMulticall;
  storage?: Storage;
  now?: number;
}

export async function resolveTokenMetadata(
  chainId: number,
  address: string,
  options?: ResolveTokenMetadataOptions,
): Promise<Token>;

export async function resolveTokenMetadataBatch(
  chainId: number,
  addresses: string[],
  options?: ResolveTokenMetadataOptions,
): Promise<Record<string, Token>>;
```

**Step 3: Implementation rules**

- 先查 `knownTokens`。
- 再查内存/localStorage。
- 再使用 batchReader/reader。
- 结果统一写入 cache。
- 返回 `Token` 结构，`imported` 不应由 resolver 强制设置；导入动作处再标记 imported。

---

### Task 5: Refactor RoutePath To Async Metadata Components

**Files:**

- Create: `src/ui/RouteTokenSymbol.tsx`
- Modify: `src/ui/RoutePath.tsx`
- Modify: `src/ui/QuoteDetails.tsx`
- Test: `src/tests/route-token-symbol.test.tsx`
- Test: `src/tests/route-path.test.tsx`

**Step 1: Write failing tests**

覆盖：

- 已知地址立即显示币符。
- 未知地址先显示 loading 占位。
- 查询成功后显示链上 symbol。
- 查询失败后显示省略地址。
- 不再显示“未知代币”。

**Step 2: Implement RouteTokenSymbol**

建议 props：

```ts
interface RouteTokenSymbolProps {
  chainId: number;
  value: string;
  knownTokens: Token[];
  resolveToken?: typeof resolveTokenMetadata;
}
```

展示规则：

- 非地址字符串：原样显示。
- 已知地址：显示 symbol。
- 未知地址：异步查询。
- 查询中：显示 `...`。
- 失败：显示 `compactAddress(address)`。

**Step 3: Modify RoutePath**

`RoutePath` 不再把 path 映射成字符串数组，而是渲染多个 `RouteTokenSymbol`。

---

### Task 6: Update TokenSelector And Import Token Flow

**Files:**

- Modify: `src/ui/TokenSelector.tsx`
- Modify: `src/tokens/token-metadata.ts`
- Test: `src/tests/token-selector.test.tsx`

**Step 1: Write failing tests**

覆盖：

- 搜索合约地址时，若后端/常用/自定义 token 已存在，直接显示已有 token。
- 搜索未知地址时，使用统一 resolver。
- resolver 缓存命中时不重复请求。
- 导入后 token 写入自定义 token 列表，并可被兑换路径复用。

**Step 2: Implement**

`TokenSelector` 当前有：

```ts
const resolveImportToken = props.resolveImportToken ?? resolveTokenMetadata;
```

改造为传入 `knownTokens: props.tokens`：

```ts
const token = await resolveImportToken(props.chainId, normalizedQuery, {
  knownTokens: props.tokens,
});
```

如果为了兼容测试，可先调整类型为 wrapper。

---

### Task 7: Update SwapChartDialog Title Token Resolution

**Files:**

- Modify: `src/ui/SwapChartDialog.tsx`
- Test: `src/tests/kline.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: Write failing tests**

覆盖：

- K线标题优先显示已选 token 符号。
- 如果 pool 或 route 返回地址，使用统一 metadata resolver 解析标题。
- 失败时使用省略地址，不显示未知代币。

**Step 2: Implement**

`SwapChartDialog` 当前通过 `tokenIn/tokenOut` 和 `chartSide` 生成标题。保持当前已选 token 的快速路径；只有遇到额外地址或缺失 symbol 时才调用 resolver。

---

### Task 8: Add Batch Prefetch For Route Path Unknown Addresses

**Files:**

- Modify: `src/ui/RoutePath.tsx`
- Modify: `src/tokens/token-metadata.ts`
- Test: `src/tests/route-path.test.tsx`

**Step 1: Write failing test**

覆盖：

- 一个 path 中有 2 个未知地址时，只调用一次 batch resolver。

**Step 2: Implement**

在 `RoutePath` 内部：

- 计算 `unknownAddresses`。
- 调用 `resolveTokenMetadataBatch`。
- 将结果传给子项。

注意：

- 已知 token 不参与 batch。
- 非地址 path 项不参与 batch。
- 异步结果需要防止组件卸载后 setState。

---

### Task 9: Remove Old Fallback “未知代币” Behavior

**Files:**

- Modify: `src/ui/RoutePath.tsx`
- Test: `src/tests/route-path.test.tsx`
- Search: `rg "未知代币" src`

**Step 1: Remove UI fallback**

删除 route path 中 `未知代币` 文案。

**Step 2: Verify**

```bash
rg "未知代币" src
```

Expected:

- 不应出现在 `RoutePath` 相关 UI。
- 若其它业务确实需要该文案，必须确认不是兑换路径。

---

### Task 10: Full Verification

**Commands:**

```bash
npm run test -- token-metadata token-metadata-cache token-metadata-reader route-token-symbol route-path token-selector kline swap-page
npm run test:unit
npm run build
```

**Expected:**

- 所有测试通过。
- `vite build` 通过。
- 首屏主包不引入重型新增依赖；metadata 查询逻辑仍使用现有 `viem` 分包能力。

---

## Risks And Controls

- **RPC 压力：** 使用 known token 优先 + 内存/localStorage cache + multicall 批量读取。
- **错误 token 合约：** symbol 读取失败时回退省略地址，不阻塞页面。
- **首屏体积：** 不新增第三方库；RoutePath/TokenSelector/Chart 复用现有 viem 能力。
- **链不支持 multicall：** 使用单 token 查询兜底。
- **导入状态不一致：** resolver 不设置 `imported`，由导入动作统一处理。

---

## Completion Criteria

- 兑换路径不显示 `未知代币`。
- 已知地址全部显示币符。
- 未知地址可链上解析并缓存。
- 选择代币弹层、导入代币、K线标题共用同一 metadata resolver。
- 多个未知地址优先 multicall 批量查询。
- 全量测试和生产构建通过。
