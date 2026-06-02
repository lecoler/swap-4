# MomoSwap Token Balance Multicall And Loading Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 使用 Multicall 优化选择代币弹层余额读取速度，并抽离统一 Loading 组件用于余额加载态展示。

**Architecture:** 保留现有 `loadTokenBalances` 对外接口和 30s 缓存策略，将底层读取从“并发逐个读取”升级为“ERC20 multicall + native 单独读取 + 失败回退”。Multicall 地址配置放入链配置层，余额读取层只消费配置。UI 层新增轻量 `LoadingInline` 组件，TokenSelector 只负责根据余额加载状态展示 loading、余额或 0。

**Tech Stack:** Vite static build, Preact, TypeScript, viem `publicClient.multicall`, plain CSS variables, Vitest, Playwright.

---

## Context7 / Viem Documentation Notes

已查询 viem 当前文档，关键点：

- `publicClient.multicall({ contracts })` 可将多笔合约读取聚合成一次 multicall。
- `allowFailure` 默认是 `true`，每条结果独立返回 `{ status: 'success', result }` 或失败项。
- 可通过 `multicallAddress` 显式指定 multicall 合约地址。
- 如果 `allowFailure: false`，任意失败会整体 throw，不适合余额列表。

本项目应使用：

```ts
await client.multicall({
  contracts,
  multicallAddress,
  allowFailure: true,
});
```

---

## Multicall Address Verification

验证方式：使用对应 RPC 调用 `eth_getCode(multicallAddress, latest)`。结果为非 `0x` 表示地址上有合约代码。

| Chain | ChainId | Address | RPC Used | Status |
|---|---:|---|---|---|
| Ethereum | 1 | `0xcA11bde05977b3631167028862bE2a173976CA11` | `https://ethereum.publicnode.com` | verified, code length 7618 |
| Sepolia | 11155111 | `0xBD30Ed8a75f206d6bA14b8600a6ad2C0614b40B6` | `https://ethereum-sepolia.publicnode.com` | verified, code length 6574 |
| BSC | 56 | `0xcA11bde05977b3631167028862bE2a173976CA11` | `https://bsc-dataseed.binance.org` | verified, code length 7618 |
| BSC Testnet | 97 | `0xcA11bde05977b3631167028862bE2a173976CA11` | `https://data-seed-prebsc-1-s1.binance.org:8545` | verified, code length 7618 |
| Base | 8453 | `0xcA11bde05977b3631167028862bE2a173976CA11` | `https://mainnet.base.org` | verified, code length 7618 |
| X Layer | 196 | `0xcA11bde05977b3631167028862bE2a173976CA11` | `https://rpc.xlayer.tech` | verified, code length 7618 |
| PGP | 12343 | `0xe60961306fDcC7Bcb1beEEbfD9c7FC4420Fe37Eb` | `https://api.elastos.io/eco` | verified, code length 6560 |
| PGP_NEW | 860621 | `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` | `https://pgpnode.pgachain.org` | verified, code length 6574 |

当前 `D:\items\swap-4` 只支持：Ethereum、BSC、Base、X Layer。Sepolia、BSC Testnet、PGP、PGP_NEW 只记录地址，暂不接入 UI，除非后续增加这些链。

---

## Requirements

| 编号 | 需求 | 处理方式 |
|---|---|---|
| 1 | 验证 multicall 地址是否可用 | 已用 `eth_getCode` 验证，结果写入本计划 |
| 2 | 用 multicall 批量处理 token 余额 | ERC20 使用 `publicClient.multicall`，native 继续单独 `getBalance` |
| 3 | 保留稳定性 | multicall 整体失败时 fallback 到当前逐个读取逻辑 |
| 4 | 避免列表余额加载时显示假 0 | TokenSelector 增加余额加载状态 |
| 5 | 抽离 loading 组件 | 新增 `LoadingInline`，用于余额加载位 |
| 6 | 控制 RPC 压力 | ERC20 每批最多 40 个 contracts，分 chunk multicall |

---

## Design Decisions

### 1. Native Balance Strategy

Native token 不能直接调用 ERC20 `balanceOf`。本次采用保守方案：

- ERC20 token：multicall `balanceOf(owner)`。
- Native token：继续 `client.getBalance({ address: owner })`。

后续如果需要进一步优化 native，也可以改用 Multicall3 的 `getEthBalance(address)`，但不是本次必需。

### 2. Fallback Strategy

余额列表不能因为 multicall 不可用而卡死：

1. 优先尝试 multicall。
2. 如果某个 ERC20 单项失败，按 0 处理。
3. 如果 multicall 整体失败，回退现有单 token reader 并发读取。
4. 仍然保留现有 30s cache。

### 3. Loading Strategy

当前 `TokenSelector` 在余额未返回时显示 `0`，这会造成误导。本次改为：

```text
余额加载中: [LoadingInline]
余额已返回: formatted balance
读取失败: 0
未连接钱包: 不显示余额列
```

`LoadingInline` 使用 CSS 小圆点/小 spinner，不引入图标库。

---

## Task 1: Multicall Address Config

**Files:**
- Modify: `src/config/chains.ts`
- Test: `src/tests/chains.test.ts` or create `src/tests/multicall-config.test.ts`

**Steps:**

1. 给 `AppChain` 增加：

```ts
multicall3Address?: `0x${string}`;
```

2. 给当前支持链补地址：

```ts
const MULTICALL3_ADDRESS = '0xcA11bde05977b3631167028862bE2a173976CA11';

Ethereum: MULTICALL3_ADDRESS
BSC: MULTICALL3_ADDRESS
Base: MULTICALL3_ADDRESS
X Layer: MULTICALL3_ADDRESS
```

3. 更新 `toViemChain(chain)`，把 multicall3 写进 viem chain contracts：

```ts
contracts: chain.multicall3Address
  ? {
      multicall3: {
        address: chain.multicall3Address,
      },
    }
  : undefined,
```

4. 单测覆盖：

- 当前支持链都有 `multicall3Address`。
- `toViemChain(getChain(56)).contracts.multicall3.address` 正确。

**Verification:**

```bash
npm run test:unit -- src/tests/multicall-config.test.ts
```

**Commit:**

```bash
git add src/config/chains.ts src/tests/multicall-config.test.ts
git commit -m "feat: add multicall addresses to supported chains"
```

---

## Task 2: Multicall Balance Reader

**Files:**
- Modify: `src/wallet/balances.ts`
- Modify: `src/wallet/token-balances.ts`
- Test: `src/tests/token-balances.test.ts`

**Steps:**

1. 在 `balances.ts` 新增：

```ts
export async function readTokenBalancesInfoMulticall(
  owner: `0x${string}`,
  tokens: Token[],
  rpcUrl?: string,
): Promise<Record<string, { raw: bigint; formatted: string }>>
```

2. 内部分组：

- `nativeTokens = tokens.filter(address === ZERO_ADDRESS)`
- `erc20Tokens = tokens.filter(address !== ZERO_ADDRESS)`

3. Native tokens 用 `client.getBalance` 读取。

4. ERC20 tokens 按 40 个一批：

```ts
const results = await client.multicall({
  contracts: chunk.map((token) => ({
    address: token.address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [owner],
  })),
  multicallAddress: chain.multicall3Address,
  allowFailure: true,
});
```

5. `status === 'success'` 时使用 `result as bigint`。

6. `status !== 'success'` 时该 token 记 0。

7. 添加简体中文注释：

```ts
// ERC20 余额用 multicall 聚合读取，避免选择代币弹层打开时产生大量单独 eth_call。
```

8. `token-balances.ts` 默认 reader 改成 multicall reader：

- 新 reader 接收 token 数组。
- 保留 cache。
- 对 cache miss token 批量调用 multicall reader。
- multicall 整体失败时 fallback 到原有单 token reader。

**Important:**

- 排序仍使用 `raw bigint`，不要用格式化字符串排序。
- 失败 token 仍然缓存为 0，避免同一次打开重复打失败请求。
- cache key 不变：`owner + tokenKey(token)`。

**Verification:**

```bash
npm run test:unit -- src/tests/token-balances.test.ts src/tests/token-sort.test.ts
```

**Commit:**

```bash
git add src/wallet/balances.ts src/wallet/token-balances.ts src/tests/token-balances.test.ts
git commit -m "feat: load token balances with multicall"
```

---

## Task 3: Inline Loading Component

**Files:**
- Create: `src/ui/LoadingInline.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/loading-inline.test.tsx`

**Steps:**

1. 新建组件：

```tsx
interface LoadingInlineProps {
  label?: string;
}

export function LoadingInline(props: LoadingInlineProps) {
  return <span class="loading-inline" role="status" aria-label={props.label ?? '加载中'} />;
}
```

2. CSS：

```css
.loading-inline {
  display: inline-flex;
  width: 14px;
  height: 14px;
  border: 2px solid var(--line);
  border-top-color: var(--accent);
  border-radius: 999px;
  animation: spin 800ms linear infinite;
}
```

3. 如果现有 CSS 没有公共 `@keyframes spin`，新增。

4. 单测确认：

- 有 `role="status"`。
- 默认 `aria-label="加载中"`。

**Verification:**

```bash
npm run test:unit -- src/tests/loading-inline.test.tsx
```

**Commit:**

```bash
git add src/ui/LoadingInline.tsx src/styles/index.css src/tests/loading-inline.test.tsx
git commit -m "feat: add inline loading component"
```

---

## Task 4: Token Selector Balance Loading State

**Files:**
- Modify: `src/ui/TokenSelector.tsx`
- Test: `src/tests/token-selector.test.tsx`
- Test: `e2e/token-selector.spec.ts`

**Steps:**

1. `TokenSelector` 新增：

```ts
const [balancesLoading, setBalancesLoading] = useState(false);
```

2. 当 `open && walletAccount` 时：

- `setBalancesLoading(true)`
- `loadTokenBalances(...).finally(() => setBalancesLoading(false))`

3. 当关闭或未连接钱包时：

- `setBalances({})`
- `setBalancesLoading(false)`

4. 余额展示逻辑：

```tsx
{props.walletAccount ? (
  <span class="token-balance">
    {balancesLoading && !balance ? (
      <LoadingInline label={t('tokenSelector.balanceLoading')} />
    ) : (
      balanceText
    )}
  </span>
) : null}
```

5. i18n 增加：

- zh-CN: `balanceLoading: '余额加载中'`
- en-US: `balanceLoading: 'Loading balance'`

6. 单测覆盖：

- 钱包连接且余额 pending 时显示 loading。
- 余额返回后显示格式化余额。

7. E2E 可保留现有余额出现断言；如需要，新增 slow RPC mock 时显示 loading。

**Verification:**

```bash
npm run test:unit -- src/tests/token-selector.test.tsx src/tests/i18n.test.ts
npm run test:e2e -- e2e/token-selector.spec.ts
```

**Commit:**

```bash
git add src/ui/TokenSelector.tsx src/i18n src/tests/token-selector.test.tsx src/tests/i18n.test.ts e2e/token-selector.spec.ts
git commit -m "feat: show token balance loading state"
```

---

## Task 5: Final Validation And Docs

**Files:**
- Modify: `docs/performance-budget.md`
- Modify: `docs/v1-validation-report.md`

**Steps:**

1. 运行完整检查：

```bash
npm run check
```

2. 运行完整 E2E：

```bash
npm run test:e2e
```

3. 更新性能预算：

- CSS gzip
- Main JS gzip

4. 更新验证报告：

- 单测数量
- E2E 数量
- V1.3.5 multicall balance upgrade 说明

**Commit:**

```bash
git add docs/performance-budget.md docs/v1-validation-report.md
git commit -m "docs: record multicall balance validation"
```

---

## Acceptance Criteria

- 当前支持链配置了 verified multicall3 address。
- 打开选择代币弹层时，ERC20 余额使用 multicall 聚合读取。
- Native token 余额仍能正常读取。
- Multicall 单项失败不会影响其他 token。
- Multicall 整体失败会 fallback 到现有逐个读取逻辑。
- 余额读取期间显示统一 `LoadingInline`。
- 钱包未连接时不显示余额列。
- 余额读取完成后显示格式化余额，不显示 loading。
- `npm run check` 通过。
- `npm run test:e2e` 通过。

---

## Risks And Mitigation

| Risk | Mitigation |
|---|---|
| 某条链 RPC 不支持 multicall 或拒绝大 calldata | 分 chunk，每批 40；整体失败 fallback |
| 单个 token 合约 `balanceOf` revert | `allowFailure: true`，单项失败记 0 |
| Native balance 无法走 ERC20 multicall | Native 单独 `getBalance` |
| 加载态一直显示 | effect cleanup 设置 ignore，finally 后仅当前请求可更新 loading |
| 大量 token 导致 UI 重排 | loading 使用固定小尺寸 inline spinner |

