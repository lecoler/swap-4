# W RouteFi Submit Precheck 与 Uniswap Venue 升级执行计划

> **For Claude:** REQUIRED SUB-SKILL: Use `executing-plans` to implement this plan task-by-task. 每个功能步骤先按 `test-driven-development` 写失败测试，全部实现完成后按 `verification-before-completion` 验证；浏览器验收优先使用 Control Chrome 和 `pnpm`。

**Goal:** 仅升级 BSC RouteFi 普通兑换：补齐 `UNISWAP_V2` / `UNISWAP_V3` venue 展示，非批量 RouteFi 交易在发送前强制 fresh quote、真实链上模拟和 gas 预估并使用 120% gasLimit，保留由钱包管理 gas 的 EIP-5792 原子 approve+swap，同时仅对 `FST_SWAP` Exact Input 的最终 `userMinOut` 在用户滑点上额外增加 1000 bps。

**Architecture:** RouteFi 提交策略拆为纯计算层、链上 precheck 层、Swap 提交编排层和持久化终态跟踪层。纯计算层只负责 venue 判断、FST Exact Input 提交边界和 120% gas buffer；链上层复用设置弹层的 gas 档位，使用当前钱包 provider 对最终编码 payload 执行 fresh funding/allowance 检查、`eth_call` 和 `eth_estimateGas`；页面提交层仅在 `sourceId === 'routefi'` 时启用同步防重入和包含极速模式的异步上下文。EIP-5792 allowance 不足分支在 fresh capability 通过后发送 `[approve, swap]` 原子 calls，由钱包管理整批 gas；approve/batch 提交后用 chain + wallet 隔离的 tracker 恢复轮询并回写同 id 通知/历史。

**Tech Stack:** Preact 10、TypeScript 5.9、viem 2.39、Vite 7、Vitest 4、Playwright、pnpm 11、BSC EIP-1193 / EIP-5792。

---

## 一、已确认需求与硬边界

1. 非批量 RouteFi approve 和 swap 都必须使用真实链上 `estimateGas`，最终 `gasLimit = ceil(estimateGas * 120 / 100)`，不得使用固定 gasLimit，也不得在模拟或估算失败后继续发送。
2. 120% 只调整 `gasLimit`，不覆盖用户选择的 gas 价格。非批量 RouteFi 必须复用设置弹层 `selectedGasSpeed/defaultGasPriceWei -> resolveGasSpeedOverrides()` 的结果，并将同一 `gasPrice` 冻结到 estimate、资金检查和 send。
3. 每次实际 RouteFi Swap 提交前必须 fresh quote；`isPreviewFresh` 只能影响 UI/轮询，不能跳过提交时询价。
4. ERC20 allowance 不足、未开启“节省 Gas”或钱包不支持 EIP-5792 时：单独 approve、等待且确认 receipt 成功、废弃旧 quote/final payload、重新 fresh quote，再模拟、估算和发送 swap。receipt reverted 时禁止写 allowance 缓存或进入 `readyToSwap`。
5. 开启“节省 Gas”、钱包支持 atomic EIP-5792 且 allowance 不足时：保留 `[approve, swap]` 原子批量；批量 gas/fee 完全由钱包管理，不套用前端 120% gasLimit，也不将设置弹层 gas 档位注入 RouteFi calls。
6. EIP-5792 只在确有两笔 calls 时使用；allowance 已满足时仍走单笔 swap 的严格 precheck，不为了“一笔 call”调用 `wallet_sendCalls`。
7. `FST_SWAP` 判断只认正式 `venueKey = keccak256("FST_SWAP")`，不按 token symbol 或地址猜测；禁止使用 `UNIV2` / `UNIV3` alias。
8. FST/FIST 额外 1000 bps 只影响 Exact Input 提交时最终 `userMinOut`，不修改 UI 滑点、预览 quote、输入框估算、详情展示或本地设置。
9. FST Exact Input：从 fresh `quote.amountOut` 按 `userSlippageBps + 1000` 重算 `userMinOut`。
10. FST Exact Output 不追加 1000 bps；输入框、最大支付详情、allowance、balance、native value 和 calldata 全部使用 fresh QuoteEngine 的原始 `maxAmountIn`。
11. 只改 RouteFi 普通交易系统及其专用测试/文档。不得改变 native-wrap、FourMeme、OpenFour、Flap、Liquidity、Solana、Handler 运行时行为。
12. `contracts/Handler.sol` 不修改、不重新部署：新 Uniswap V2/V3 venue 继续复用 `protocolType=0/1` 的通用 V2/V3 读取能力。
13. 本次不修改共享设置弹层、gas 档位数值或持久化规则；RouteFi 非批量路径只消费现有选择。现有 BSC 固定档位 `0.05/5/6/7 GWEI` 保持不变，高档位造成的资金不足由新 funding gate 拦截。
14. RouteFi 提交必须有同步 in-flight 锁，不能只依赖 Preact 状态更新后的按钮 disabled；连续点击不得启动两个 fresh quote/precheck/send 流程。
15. 提交前异步上下文除 quote/token/account 外必须包含 `routeFiExecutionMode`；用户在 precheck 期间切换极速模式时，旧 calldata 不得发送。
16. approve receipt 与 EIP-5792 status 的短暂 RPC 错误不等于链上失败；必须保持 submitted/pending 并重试，不得误标 failed、重复通知或自动补发交易。
17. RouteFi pending approve/batch 必须按 chain + wallet 持久化，由独立于当前 quote UI 上下文的 tracker 恢复轮询；切币对、切模式或刷新页面不得丢失原通知/历史状态。
18. RouteFi 真正调用 `wallet_sendCalls` 前必须 fresh 读取 atomic capability；现有无 TTL cache 只用于 UI 可用性，不得作为最终提交决策。

## 二、目标数据流

### 非批量 RouteFi

```text
用户点击 RouteFi 提交
  -> 捕获 token/amount/account/mode 上下文
  -> 强制 fresh quote
  -> 计算 FST Exact Input submit-only minOut；Exact Output 保留 fresh quote.maxAmountIn
  -> 使用钱包 provider fresh 读取 balance + allowance
  -> 根据设置弹层当前 gas 档位冻结“本笔待发送交易”的 gasPrice
  -> allowance 不足？
       -> approve eth_call
       -> approve eth_estimateGas
       -> approve gas = ceil(estimate * 120%)
       -> eth_sendTransaction
       -> 用同一 trackingId 写 notification/history submitted 并持久化 approve hash
       -> 等待 receipt；success/reverted 回写同 id，RPC 错误保持 pending 由 tracker 恢复
       -> 丢弃旧 quote/final payload
       -> 再次 fresh quote
  -> 若前面执行了 approve，用户再次确认 swap 时重新读取当前 gas 档位并为 swap 单独冻结 gasPrice；未执行 approve 则沿用本次冻结值
  -> swap eth_call（同 account/to/data/value，不携带 gas/fee 字段）
  -> swap eth_estimateGas（使用冻结 gasPrice，不预传 gasLimit）
  -> swap gas = ceil(estimate * 120%)
  -> 再次校验异步上下文
  -> eth_sendTransaction
```

### EIP-5792 RouteFi 原子批量

```text
用户点击 RouteFi 提交
  -> 强制 fresh quote
  -> 计算 FST Exact Input submit-only minOut；Exact Output 保留 fresh quote.maxAmountIn
  -> fresh 检查 ERC20 balance + allowance
  -> gas saving 开启 + fresh atomic capability supported/ready + allowance 不足
  -> 冻结 approve call 与 swap call
  -> wallet_sendCalls({ atomicRequired: true, calls: [approve, swap] })
       calls 仅包含标准 to/data/value
       不传 gas/gasPrice/maxFeePerGas/maxPriorityFeePerGas
  -> 用同一 trackingId 写 notification/history submitted 并持久化 batch id
  -> tracker 通过 wallet_getCallsStatus 跟踪 100/200/400/500/600、atomic 与 receipt.status
```

批量场景中 approve 与 swap 连续原子执行，不存在“approve receipt 后再 quote”的可观察中间状态；本分支以 `wallet_sendCalls` 前的 fresh quote 作为最终路线快照。若能力探测阶段已经确认不支持批量，则进入非批量流程；`wallet_sendCalls` 已经发起后出现拒签、未知错误或 batch id 时禁止自动补发普通交易，避免重复提交。返回 batch id 后先复用统一链上通知/历史记录为 `submitted`，只有 `status=200` 且 `atomic=true` 且所有 receipt `status=0x1` 时才回写 `success`。

---

## Task 0：执行前保护工作区与建立分支

**Files:**
- Preserve: `docs/routefi-v1-frontend-univ2-univ3-and-submit-fix.html`（当前用户未跟踪文件，不覆盖、不删除）
- Read: `docs/project-rules.md`
- Read: `docs/frontend-reuse-guide.md`
- Read: `docs/routefi-onchain-integration.md`

**Step 1: 检查用户改动**

Run:

```powershell
git status --short --branch
```

Expected: 记录现有未跟踪 handoff HTML；后续提交不得意外包含用户未确认的其他文件。

**Step 2: 创建功能分支**

Run:

```powershell
git switch -c feat/routefi-submit-precheck
```

Expected: 当前分支为 `feat/routefi-submit-precheck`。

**Step 3: 建立执行检查表**

确认以下模块不在修改清单：

```text
src/ecosystems/solana/**
src/ecosystems/evm/features/liquidity/**
src/ecosystems/evm/domains/quotes/internal/**
src/ecosystems/evm/domains/quotes/native-wrap/**
contracts/Handler.sol
```

**Step 4: 将已确认计划和索引纳入功能分支**

Run:

```powershell
git add docs/plans/2026-07-10-w-routefi-submit-precheck-uniswap-venues.md docs/plans/README.md
git commit -m "docs(plan): record routefi submit upgrade"
```

Expected: 计划文件与索引已跟踪；用户原始 handoff HTML 仍保持未跟踪，直到 Task 8 按规则归档。

---

## Task 1：先锁定 Uniswap V2/V3 正式 venue 标签

**Files:**
- Modify: `tests/unit/routefi-protocol-label.test.ts`
- Modify: `src/ecosystems/evm/domains/routefi/onchain/protocol-label.ts`

**Step 1: 写失败测试**

在 `tests/unit/routefi-protocol-label.test.ts` 增加：

```ts
it('labels configured Uniswap V2 and V3 venues by their formal venue keys', () => {
  expect(routeFiProtocolLabel({
    protocolType: 0,
    venueKey: routeFiVenueKey('UNISWAP_V2'),
  })).toBe('Uniswap V2');
  expect(routeFiProtocolLabel({
    protocolType: 1,
    venueKey: routeFiVenueKey('UNISWAP_V3'),
  })).toBe('Uniswap V3');
});

it('does not treat UNIV2 or UNIV3 aliases as registered venue labels', () => {
  expect(routeFiProtocolLabel({
    protocolType: 0,
    venueKey: routeFiVenueKey('UNIV2'),
  })).toBe('PancakeSwap V2');
  expect(routeFiProtocolLabel({
    protocolType: 1,
    venueKey: routeFiVenueKey('UNIV3'),
  })).toBe('PancakeSwap V3');
});
```

**Step 2: 验证测试先失败**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-protocol-label.test.ts
```

Expected: 第一条测试 FAIL，实际标签回退为 Pancake；alias 测试 PASS。

**Step 3: 最小实现**

在 `VENUE_LABELS` 增加且只增加正式 key：

```ts
UNISWAP_V2: 'Uniswap V2',
UNISWAP_V3: 'Uniswap V3',
```

不要新增 `ProtocolType.UNISWAP_V2/V3`；`protocolType=0/1` 仍是协议族，具体 DEX 继续由 `venueKey` 决定。

**Step 4: 运行测试**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-protocol-label.test.ts tests/unit/asset-manifest.test.ts tests/unit/routefi-onchain-quote-source.test.ts
```

Expected: 全部 PASS；现有 Uniswap V2/V3 图标映射无需修改。

**Step 5: 提交**

```powershell
git add src/ecosystems/evm/domains/routefi/onchain/protocol-label.ts tests/unit/routefi-protocol-label.test.ts
git commit -m "fix(routefi): label uniswap v2 and v3 venues"
```

---

## Task 2：新增 RouteFi 提交专用纯策略

**Files:**
- Create: `src/ecosystems/evm/domains/routefi/onchain/submit-policy.ts`
- Create: `tests/unit/routefi-submit-policy.test.ts`

**Step 1: 写失败测试**

测试至少覆盖：

```ts
it('adds 1000 bps only when a route contains formal FST_SWAP venue');
it('does not use token symbols or UNIV aliases to trigger submit haircut');
it('recomputes exact-input minOut from amountOut with additive slippage');
it('keeps exact-output maxAmountIn unchanged even when the route contains FST_SWAP');
it('keeps non-FST quote bounds unchanged');
it('buffers estimated gas by 120 percent with ceil rounding');
it('rejects a submit slippage at or above 10000 bps');
```

核心断言：

```ts
expect(resolveRouteFiSubmitSlippageBps(fstRoute, 100)).toBe(1100);
expect(resolveRouteFiSubmitSlippageBps(pancakeRoute, 100)).toBe(100);
expect(computeRouteFiMinOut(1_000n, 1100)).toBe(890n);
expect(bufferRouteFiGasLimit(100_001n)).toBe(120_002n);
```

**Step 2: 验证测试先失败**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-submit-policy.test.ts
```

Expected: FAIL，因为模块尚不存在。

**Step 3: 实现纯函数**

目标 API：

```ts
import type { RouteFiOnchainRoute } from './types';

export const ROUTEFI_GAS_BUFFER_NUMERATOR = 120n;
export const ROUTEFI_GAS_BUFFER_DENOMINATOR = 100n;
export const FST_SWAP_SUBMIT_EXTRA_SLIPPAGE_BPS = 1000;

export function routeHasFstSwapVenue(route: RouteFiOnchainRoute): boolean;

export function resolveRouteFiSubmitSlippageBps(
  route: RouteFiOnchainRoute,
  userSlippageBps: number,
): number;

export function computeRouteFiMinOut(amountOut: bigint, slippageBps: number): bigint;

export function bufferRouteFiGasLimit(estimatedGas: bigint): bigint;

export function resolveRouteFiSubmissionBounds(input: {
  params: QuoteParams;
  quote: RouteFiOnchainQuoteResult;
  baseSlippageBps?: number;
}): {
  amountOutMin: bigint;
  maxAmountIn: bigint;
  requiredInput: bigint;
};
```

实现规则：

```ts
const BPS = 10_000n;

// Exact Input 向下取整。
amountOut * (BPS - BigInt(slippageBps)) / BPS;

// 120% gas，向上取整。
(estimatedGas * 120n + 99n) / 100n;
```

`resolveRouteFiSubmitSlippageBps` 在结果 `>= 10000` 时抛出稳定 code `ROUTEFI_SUBMIT_SLIPPAGE_TOO_HIGH`。当前 UI 最大 8000 bps，FST 追加后最高 9000 bps；该保护只防御未来错误调用。

**Step 4: 运行测试**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-submit-policy.test.ts
```

Expected: PASS。

**Step 5: 提交**

```powershell
git add src/ecosystems/evm/domains/routefi/onchain/submit-policy.ts tests/unit/routefi-submit-policy.test.ts
git commit -m "feat(routefi): add submit bounds and gas policy"
```

---

## Task 3：让 RouteFi final quote 使用提交专用边界

**Files:**
- Modify: `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts`
- Modify: `tests/unit/routefi-onchain-final-quote.test.ts`

**Step 1: 写失败测试**

在现有 final quote 测试样例中加入正式 `FST_SWAP` route，覆盖：

1. Exact Input `amountOut=1000`、用户滑点 `100` 时，最终 `userMinOut=890`，而不是原 quote 的 `amountOutMin`。
2. FST Exact Output 仍使用 fresh quote 的原始 `maxAmountIn`，不因额外 1000 bps 重算。
3. FST Exact Output ERC20 allowance 仅需要覆盖原始 `maxAmountIn`。
4. FST Exact Output native `swapTx.value` 使用原始 `maxAmountIn`。
5. 非 FST route 继续原样使用 `quote.amountOutMin/maxAmountIn`，避免改变 Pancake/Uniswap/其他 RouteFi 路径。
6. FST Exact Input 的 `baseSlippageBps` 未传时不擅自套用 UI 默认值。

**Step 2: 验证测试先失败**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-onchain-final-quote.test.ts
```

Expected: FST 新断言 FAIL。

**Step 3: 最小实现**

给 builder 增加显式可选参数。这里的 `baseSlippageBps` 是 UI 当前生效的手动/自动滑点，尚未包含 FST 额外 1000 bps：

```ts
interface BuildRouteFiOnchainFinalQuoteOptions {
  // existing fields...
  baseSlippageBps?: number;
}
```

在 `buildRouteFiOnchainFinalQuote` 内生成同一个提交金额快照：

```ts
interface RouteFiSubmissionBounds {
  amountOutMin: bigint;
  maxAmountIn: bigint;
  requiredInput: bigint;
}
```

规则：

- 非 FST：原样返回 `raw.quote.amountOutMin` / `raw.quote.maxAmountIn`。
- FST Exact Input 且未传 `baseSlippageBps`：抛出稳定错误，避免静默漏掉额外保护。
- FST Exact Input：重算 `amountOutMin`，`requiredInput = raw.params.amountIn`。
- FST Exact Output：保留 `raw.quote.maxAmountIn`，`requiredInput = raw.quote.maxAmountIn`。
- `buildSwapTx`、allowance 判断、native value 全部接收同一 `RouteFiSubmissionBounds`，不得各自重复计算。

`baseSlippageBps` 必须从 `SwapPage.effectiveSlippageBps` 穿透到所有 RouteFi final builder 调用，包括 `swap-refresh-runtime.ts` 的主动授权预检、`swap-submit-runtime.ts` 的 fresh submit builder 和 approve 后 allowance 复查。其他 source 忽略该字段。

**Step 4: 运行测试**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-onchain-final-quote.test.ts tests/unit/routefi-submit-policy.test.ts
```

Expected: PASS。

**Step 5: 提交**

```powershell
git add src/ecosystems/evm/domains/routefi/onchain/final-quote.ts tests/unit/routefi-onchain-final-quote.test.ts
git commit -m "feat(routefi): apply fst submit-only bounds"
```

---

## Task 4：建立当前钱包 provider 的 RouteFi precheck client

**Files:**
- Modify: `src/ecosystems/evm/domains/wallet/wallet-client.ts`
- Create: `src/ecosystems/evm/domains/routefi/onchain/submit-precheck.ts`
- Create: `tests/unit/routefi-submit-precheck.test.ts`
- Read/reuse: `src/ecosystems/evm/domains/wallet/gas-speed.ts`
- Read/reuse: `src/ecosystems/evm/domains/wallet/gas-overrides.ts`
- Read/reuse: `src/ecosystems/evm/domains/wallet/use-gas-speed-settings.ts`

**Step 1: 写失败测试**

通过注入 fake client 测试，不访问真实网络：

```ts
it('reads fresh ERC20 balance and allowance before swap simulation');
it('can check input funding without requiring allowance for an atomic approve+swap batch');
it('rejects insufficient ERC20 balance before call or estimateGas');
it('rejects changed allowance before call or estimateGas');
it('calls and estimates the same account/to/data/value execution payload in order');
it('omits gas and fee fields from eth_call to avoid provider default-gas funding false negatives');
it('uses the selected fixed gas speed for estimate, funding, and send payload');
it('uses the queried node gas price when the Default speed is selected');
it('returns gas=ceil(estimate*120%) without changing the selected gasPrice');
it('checks native value plus buffered gas cost');
it('checks native gas funding for an ERC20 swap');
it('does not estimate or send after static call failure');
it('does not return a sendable payload after estimateGas failure');
it('prepares approve payloads through the same call/estimate/buffer path');
```

调用顺序断言：

```ts
expect(order).toEqual([
  'balance',
  'allowance',
  'call',
  'estimateGas',
  'nativeBalance',
]);
```

并断言 `call` 与 `estimateGas` 的 `account/to/data/value` 完全相同：`call` 不携带 `gas/gasPrice/maxFeePerGas/maxPriorityFeePerGas`，避免 BSC RPC 在未指定 gas 时用过大默认 gas 与 `gasPrice` 产生虚假 insufficient-funds；`estimateGas` 使用冻结的用户 gas 价格但不预传 gasLimit，返回 payload 才增加 120% `gas`。

**Step 2: 验证测试先失败**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-submit-precheck.test.ts
```

Expected: FAIL，因为模块尚不存在。

**Step 3: 添加 wallet provider public client factory**

在 `wallet-client.ts` 复用现有 chain/custom transport 配置，新增只供提交 precheck 使用的 factory：

```ts
export function createSelectedWalletPublicClient(state: WalletState) {
  return createPublicClient({
    chain: toViemChain(getChain(state.chainId)),
    transport: custom(state.provider),
  });
}
```

不得改动现有 `createSelectedWalletClient` 行为；普通读取仍走 `createPublicReadClient()`，只有 RouteFi 最终提交门禁使用当前钱包 provider。

**Step 4: 实现 precheck API**

建议导出：

```ts
export interface PrepareRouteFiTransactionInput {
  client: RouteFiSubmitPublicClient;
  account: `0x${string}`;
  tx: TxPayload;
  gasOverrides?: GasSpeedOverrides;
  funding?: {
    token: Token;
    requiredInput: bigint;
    spender: `0x${string}`;
    requireAllowance: boolean;
  };
}

export interface AssertRouteFiInputFundingInput {
  client: RouteFiSubmitPublicClient;
  account: `0x${string}`;
  token: Token;
  requiredInput: bigint;
  spender: `0x${string}`;
  requireAllowance: boolean;
}

export async function assertRouteFiInputFunding(
  input: AssertRouteFiInputFundingInput,
): Promise<void>;

export async function prepareRouteFiTransaction(
  input: PrepareRouteFiTransactionInput,
): Promise<TxPayload>;
```

实现要点：

1. 页面提交时先调用现有 `resolveGasSpeedOverrides({ chainId, selectedGasSpeed, defaultGasPriceWei })`；固定档位使用现有 `0.05/5/6/7 GWEI`，`Default` 使用 active wallet provider 查询到的默认 gas 价格。
2. `gasOverrides.gasPrice` 有值时冻结该值；`Default` 档位暂时没有可用查询值时，由 precheck 通过当前钱包 provider 调用 `getGasPrice()` 补齐。严格 RouteFi precheck 无法取得 gas 价格时禁止 send。
3. `assertRouteFiInputFunding` 对 ERC20 使用 fresh `balanceOf`；`requireAllowance=true` 时再 fresh 读取 `allowance(account, spender)`。原子 `[approve, swap]` 分支使用 `requireAllowance=false`，因为 allowance 正是由第一笔 call 建立。
4. Native token 先检查 `balance >= value`。
5. 对冻结的 `account/to/data/value` 先 `client.call()`；该调用不传 gas/fee 字段。成功后对同一执行 payload 加入冻结 `gasPrice` 调用 `client.estimateGas()`。
6. 使用 `bufferRouteFiGasLimit()` 生成 `gas`。
7. 再检查 native balance 是否覆盖 `value + gas * gasPrice`；ERC20 输入也需要覆盖 `gas * gasPrice`。用户选择更高 GWEI 导致资金不足时，必须在发送前拦截。
8. 返回带 `gas=ceil(estimate*120%)` 和冻结 `gasPrice` 的新 `TxPayload`，不原地修改输入。提交层不得在 precheck 之后再次调用 `applyGasOverridesToTx`，避免 estimate 与 send 的 gas 价格不一致。

定义稳定错误类型：

```ts
type RouteFiSubmitPrecheckStage =
  | 'gas-price'
  | 'balance'
  | 'allowance'
  | 'static-call'
  | 'estimate-gas'
  | 'gas-funding';

export class RouteFiSubmitPrecheckError extends Error {
  constructor(
    readonly stage: RouteFiSubmitPrecheckStage,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
  }
}
```

**Step 5: 运行测试**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-submit-precheck.test.ts tests/unit/transactions.test.ts
```

Expected: PASS；现有通用交易发送测试不变。

**Step 6: 提交**

```powershell
git add src/ecosystems/evm/domains/wallet/wallet-client.ts src/ecosystems/evm/domains/routefi/onchain/submit-precheck.ts tests/unit/routefi-submit-precheck.test.ts
git commit -m "feat(routefi): add wallet-backed submit precheck"
```

---

## Task 5：新增 RouteFi 专用 EIP-5792 原子批量提交

**Files:**
- Create: `src/ecosystems/evm/domains/routefi/onchain/batch-submit.ts`
- Create: `src/ecosystems/evm/domains/routefi/onchain/submit-tracking.ts`
- Create: `tests/unit/routefi-batch-submit.test.ts`
- Create: `tests/unit/routefi-submit-tracking.test.ts`
- Modify additively: `src/ecosystems/evm/domains/wallet/eip5792.ts`
- Modify additively: `src/ecosystems/evm/domains/wallet/wallet-capabilities-cache.ts`
- Modify additively: `src/ecosystems/evm/domains/history/trade-history.ts`
- Modify: `tests/unit/eip5792.test.ts`
- Modify: `tests/unit/wallet-capabilities-cache.test.ts`
- Modify: `tests/unit/trade-history.test.ts`

**Step 1: 写失败测试**

覆盖：

```ts
it('sends approve then swap atomically with wallet-managed gas');
it('strips gas and all fee fields from RouteFi wallet_sendCalls entries');
it('does not inject the settings-dialog gas speed into RouteFi wallet_sendCalls entries');
it('preserves swap value while stripping gas fields');
it('rejects a final quote without an approval call');
it('does not fall back to sequential sends after wallet_sendCalls throws');
it('keeps status 100 pending without reporting success');
it('reports success only for status 200 with atomic true and successful receipts');
it('rejects status 200 when atomic is false or any receipt status is 0x0');
it.each([400, 500, 600])('reports EIP-5792 terminal failure for status %s');
it('keeps a timed-out batch submitted and resumable by batch id');
it('treats wallet_getCallsStatus transport errors as pending rather than failed');
it('forces a fresh atomic capability read before RouteFi wallet_sendCalls');
it('persists pending approvals and batches by chain and wallet');
it('stores batchId as a structured history field and preserves the submitted trade snapshot');
it('prunes terminal or expired tracking entries without marking an unknown transaction failed');
it('ignores malformed persisted tracking data and never crosses wallet or chain boundaries');
```

关键 payload 断言：

```ts
expect(walletSendCallsParams).toMatchObject({
  atomicRequired: true,
  calls: [
    { to: token, data: approveData },
    { to: swapExecutor, data: swapData, value: expectedValue },
  ],
});

for (const call of walletSendCallsParams.calls) {
  expect(call).not.toHaveProperty('gas');
  expect(call).not.toHaveProperty('gasPrice');
  expect(call).not.toHaveProperty('maxFeePerGas');
  expect(call).not.toHaveProperty('maxPriorityFeePerGas');
}
```

**Step 2: 验证测试先失败**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-batch-submit.test.ts
```

Expected: FAIL，因为专用模块尚不存在。

**Step 3: 最小实现**

目标 API：

```ts
export async function submitRouteFiAtomicBatch(
  wallet: WalletState,
  finalQuote: FinalQuote,
): Promise<{ batchId: string }>;

export async function waitForRouteFiAtomicBatchStatus(
  wallet: WalletState,
  batchId: string,
  options?: BatchStatusOptions,
): Promise<
  | { state: 'pending'; batchId: string }
  | { state: 'success'; batchId: string; txHash: `0x${string}` }
  | { state: 'failed'; batchId: string; txHash?: `0x${string}`; status: 400 | 500 | 600 | 'invalid-atomicity' | 'reverted-receipt' }
>;

export type PendingRouteFiSubmission =
  | {
      kind: 'approval';
      id: string;
      chainId: number;
      wallet: `0x${string}`;
      txHash: `0x${string}`;
      approveTx: TxPayload;
      context: {
        quoteKey: string;
        tokenInAddress: `0x${string}`;
        tokenOutAddress: `0x${string}`;
        routeFiExecutionMode: RouteFiExecutionMode;
      };
      record: TradeRecord;
      createdAt: number;
    }
  | {
      kind: 'batch';
      id: string;
      chainId: number;
      wallet: `0x${string}`;
      batchId: string;
      record: TradeRecord;
      createdAt: number;
    };

export function readPendingRouteFiSubmissions(chainId: number, wallet: string): PendingRouteFiSubmission[];
export function savePendingRouteFiSubmission(entry: PendingRouteFiSubmission): void;
export function removePendingRouteFiSubmission(chainId: number, wallet: string, id: string): void;
```

实现要求：

- `finalQuote.needApprove` 和 `approveTx` 必须同时存在。
- 复制 `approveTx/swapTx` 时只保留 `to/data/value`。
- 将 `eip5792.ts` 现有发送与等待拆成可复用的 `requestAtomicBatch()` / `getAtomicBatchStatus()`；现有 `sendAtomicBatch()` 继续组合这两者，保持原有内盘/流动性调用行为不变。
- `wallet-capabilities-cache.ts` 增加 `refreshAtomicBatchSupport(wallet)` 或等价 `forceRefresh` 选项；RouteFi 提交使用 fresh API，现有 `useBatchSettings` 继续使用 cache，不改其他页面行为。
- 不接收 `GasSpeedOverrides`；RouteFi batch 明确由钱包管理 gas。
- `wallet_sendCalls` 抛错时向上传递，调用方本次不得自动发送普通 approve/swap。
- `wallet_sendCalls` 返回 batch id 后生成一个稳定 `trackingId`，同时作为 notification id 和 history record id；立即记录 `submitted`，不等待 tx hash 才建立状态。
- batch history record 保留 `batchId`、token symbol、amount、route、risk 等 submission snapshot，不再只写 title/description。`TradeRecord.batchId?: string` 为只有 RouteFi batch 使用的向后兼容可选字段。
- `wallet_getCallsStatus` 处理规则：`100` 保持 pending；`200 + atomic=true + receipts 非空 + 全部 status=0x1` 才是 success；`400/500/600`、`atomic=false`、任一 receipt `status=0x0` 都是 failed。
- 拿到 receipt hash 不得提前当作批量成功；成功时将最后一笔 receipt hash 回写到同一通知/历史 record id。
- 短轮询超时或 provider 短暂错误都返回 `pending`，保留 batch id 供持久 tracker 后续轮询，禁止标记 success/failed 或补发普通交易。只有明确终态才返回 `success/failed`。
- `submit-tracking.ts` 使用 `w.routefiSubmission.v1:${chainId}:${wallet.toLowerCase()}` 键，只保存非敏感交易元数据，按 chain + wallet 隔离，最多保留 20 条；缓存结构损坏时返回空列表。24 小时后停止自动轮询并删除 tracking entry，但未知终态的 history 仍保持 `submitted`，不伪造 failed。
- pending tracker 独立于当前 quote/token/mode 上下文；UI 上下文只决定是否继续 approve 后的当前表单状态，不得阻止已提交通知/历史的终态更新。

**Step 4: 运行测试**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-batch-submit.test.ts tests/unit/routefi-submit-tracking.test.ts tests/unit/eip5792.test.ts tests/unit/wallet-capabilities-cache.test.ts tests/unit/trade-history.test.ts tests/unit/transactions.test.ts
```

Expected: PASS；既有内盘/流动性通用 batch 行为不变。

**Step 5: 提交**

```powershell
git add src/ecosystems/evm/domains/routefi/onchain/batch-submit.ts src/ecosystems/evm/domains/routefi/onchain/submit-tracking.ts src/ecosystems/evm/domains/wallet/eip5792.ts src/ecosystems/evm/domains/wallet/wallet-capabilities-cache.ts src/ecosystems/evm/domains/history/trade-history.ts tests/unit/routefi-batch-submit.test.ts tests/unit/routefi-submit-tracking.test.ts tests/unit/eip5792.test.ts tests/unit/wallet-capabilities-cache.test.ts tests/unit/trade-history.test.ts
git commit -m "feat(routefi): preserve wallet-managed atomic batch"
```

---

## Task 6：把双轨门禁接入 RouteFi Swap 提交编排

**Files:**
- Create: `src/ecosystems/evm/features/swap/page/use-routefi-submit-tracking.ts`
- Create: `tests/unit/use-routefi-submit-tracking.test.tsx`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Modify: `src/ecosystems/evm/features/swap/page/use-swap-submit.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-final-quote-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-async-context.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-page-types.ts`
- Modify: `src/ecosystems/evm/features/swap/tx/swap-machine.ts`
- Modify: `src/ecosystems/evm/features/swap/tx/submit-state.ts`
- Modify: `src/ecosystems/evm/features/swap/components/SwapPanel.tsx`
- Modify: `tests/unit/swap-submit-runtime.test.ts`
- Modify: `tests/unit/swap-page.test.tsx`
- Modify: `tests/unit/swap-machine.test.ts`
- Modify: `tests/unit/submit-state.test.ts`
- Modify: `tests/unit/tx-notifications.test.ts`
- Modify: `tests/unit/post-tx-refresh.test.ts`

**Step 1: 扩充 runtime 失败测试**

至少覆盖以下行为：

1. 当前 preview 即使 fresh，RouteFi 首次点击仍调用 `requestQuoteFromRegistry` 获取 fresh quote。
2. `readyToSwap` RouteFi 点击“确认交易”不能直接使用 state 中的 finalQuote；必须再次 fresh quote、重建 payload、precheck 后发送。
3. RouteFi precheck 的 static call 失败时 `submitSwapTx` 未调用。
4. RouteFi estimateGas 失败时 `submitSwapTx` 未调用。
5. 非批量 RouteFi swap 发送的 payload 带真实估算后的 `gas`，发送时不再二次应用不同 gas override。
6. `lowest/standard/fast/instant` 非批量 RouteFi 使用设置弹层对应 gasPrice；`default` 使用 active wallet provider gasPrice；120% 只改 gasLimit。
7. 非批量 RouteFi approve 先 precheck、估算 120%、发送并等待 receipt。receipt reverted 时统一通知/历史记录为 failed，不写 allowance 缓存、不进入 `readyToSwap`。
8. approve receipt success 后旧 quote/finalQuote 被废弃，立即 fresh quote 并恢复“确认交易”；确认时再次 fresh quote。
9. approve 后 fresh quote 或 fresh allowance 复查失败时，不得回退旧 swapTx。
10. gas saving 开启且 atomic capability 支持时，allowance 不足先做不要求 allowance 的 fresh input funding 检查，再调用 `submitRouteFiAtomicBatch`，不调用普通 approve/swap。
11. RouteFi batch 不传递设置弹层 gas 档位，并按 batch id 把同一统一通知/历史记录从 submitted 更新为 success/failed。
12. gas saving 开启但 capability 不支持时进入非批量 approve 流程。
13. batch `wallet_sendCalls` 抛错时本次不回退普通发送。
14. native-wrap、FourMeme/OpenFour/Flap 继续使用原提交路径，调用次数和 payload 不变。
15. FST Exact Input RouteFi final builder 收到 UI 当前生效的 `slippageBps` 作为 `baseSlippageBps`，额外 1000 只在 builder 内处理；Exact Output 保留原始 `maxAmountIn`；页面状态和展示值不写回。
16. `swap-refresh-runtime.ts` 主动授权预检也收到 `baseSlippageBps`，FST builder 不再因缺参导致预检被 catch 静默跳过。
17. 每个 fresh quote、approve wait、precheck 之后都检查 `sameSwapAsyncContext`，过期上下文不发送、不覆盖新状态。
18. RouteFi 主按钮在状态更新前连续点击两次时，只启动一次 `runSwapSubmit`；in-flight 锁必须在 `finally` 释放，拒签/错误后可正常重试。
19. precheck 期间切换 `fixed-route <-> fast-swap` 使 `sameSwapAsyncContext` 失配，旧 calldata 不发送；滑点/币对/账户的旧有失配保护保留。
20. approve hash 返回后立即用同一 id 创建 notification/history `submitted` 并持久化 pending approval；receipt success/reverted 更新同一 id，provider 短暂错误保持 pending，不产生第二条失败通知。
21. 已有同 token/approve calldata 的 pending RouteFi approval 时，新提交仅触发状态复查，不得再发一笔 approve。
22. batch/approve tracker 终态更新不受当前 quote context 失配阻断；context 只阻止过期流程发送新交易或覆盖新表单状态。

**Step 2: 运行测试确认失败**

Run:

```powershell
pnpm run test:unit -- tests/unit/swap-submit-runtime.test.ts tests/unit/swap-page.test.tsx
```

Expected: 新测试 FAIL；现有测试保持可解释的基线。

**Step 3: 让 final quote runtime 透传提交滑点与 fresh client**

扩展 `BuildFinalQuoteForSourceInput`：

```ts
baseSlippageBps?: number;
routeFiPublicClient?: AllowanceReadClient;
```

只在 `sourceId === 'routefi'` 时传给 `buildRouteFiOnchainFinalQuote`；内盘和 native-wrap 忽略这些字段。

`SwapPage` 把 `effectiveSlippageBps` 同时传入 `useSwapRefreshEffect` 与 `useSwapSubmit`；`swap-refresh-runtime.ts` 的 readiness builder、`swap-submit-runtime.ts` 的初始/fresh/approve 后 builder 都显式传 `baseSlippageBps`。

**Step 3a: 增加 RouteFi 同步防重入和执行模式上下文**

- `use-swap-submit.ts` 只对 `quoteResult.sourceId === 'routefi'` 使用 `submitInFlightRef`；非 RouteFi source 行为不变。
- 在调用动态 runtime 前同步置锁，`finally` 释放；动态 import 失败也必须释放。
- `SwapAsyncContext` 增加可选 `routeFiExecutionMode`，`SwapPage.latestSwapAsyncContextRef`、approve context 与正式 submit context 都传入同一值。
- 新增测试覆盖连续点击、import 失败后重试、precheck 期间切换极速模式。

**Step 4: 收敛 RouteFi fresh quote helper**

保留现有 `refreshExecutablePreview()` 作为唯一 fresh quote 写回入口，但 RouteFi 提交分支必须无条件调用；不得出现：

```ts
input.isPreviewFresh ? existingQuote : refreshExecutablePreview(...)
```

RouteFi 分支应始终：

```ts
const refreshed = await refreshExecutablePreview(activeWallet.account);
if (refreshed.quoteResult.sourceId !== 'routefi') {
  throw new Error('ROUTEFI_SOURCE_CHANGED');
}
```

其他 source 保留现有复用策略。

**Step 5: 接入非批量路径**

- RouteFi 每次 fresh quote 后都使用当前钱包 public client fresh 读取 allowance 并重建 final quote。
- 先使用 `resolveGasSpeedOverrides()` 解析设置弹层选择，将结果交给 `prepareRouteFiTransaction`。
- `needApprove=false`：调用 `prepareRouteFiTransaction` 完成 funding/static/estimate/120% gas，再把 prepared final quote 交给 `submitSwapTx`；RouteFi 发送时不再传第二份 `gasOverrides`。
- `approveReady`：先检查 `submit-tracking.ts` 是否已存在同 chain/wallet/token/calldata 的 pending approval；存在时进入 `approvalPending` 并由 tracker 复查，不发新 approve。
- 无 pending approval 时先 prepare approve，调用 `submitApproveTx` 时不再传第二份 gas override，并传入 RouteFi 专用 `waitForReceipt(hash)` callback。callback 收到 hash 后立即用稳定 id 创建 `notifyTxSubmitted()`/历史 record 并持久化 approval tracking entry，再调用现有 `waitForSubmittedTxReceipt()`。
- receipt success：回写同一 notification/history 为 success，写 allowance cache，删除 tracking entry，再按 context 决定是否继续 fresh quote。receipt reverted：回写同一 id 为 failed、删除 tracking entry，不写 allowance cache。
- receipt provider/transport 错误：不标 failed，保留 tracking entry 与 `submitted`，当前同上下文进入 `approvalPending`；后台 tracker 恢复轮询。
- 为已更新原 notification/history 的错误使用稳定 handled marker；`runSwapSubmit` 外层 catch 遇到 marker 时只更新表单状态/文案，不再创建第二条 `On-chain Request Failed`。
- approve 后可以 fresh quote 并写入 `readyToSwap` 维持现有“确认交易”UX，但下一次确认仍必须再次 fresh quote。

**Step 6: 接入 EIP-5792 路径**

判断顺序：

```text
needApprove
  -> batchGasSavingEnabled?
  -> refreshAtomicBatchSupport(activeWallet)?
  -> yes: assertRouteFiInputFunding(requireAllowance=false)
          -> submitRouteFiAtomicBatch
  -> no: approveReady
```

只对 `quoteResult.sourceId === 'routefi'` 使用专用 batch helper；内盘继续走原 `submitBatchedFinalQuote`。

RouteFi batch helper 不接收 `currentGasOverrides()`，避免设置弹层 gas 档位进入 EIP-5792 calls；这是“RouteFi batch 由钱包管理 gas”的显式例外，不影响非批量 RouteFi 或其他系统现有 gas 设置。

**Step 6a: 接入 RouteFi 持久化提交 tracker**

- `use-routefi-submit-tracking.ts` 在 active wallet + chain 下读取 pending entries，通过现有 `globalRefreshScheduler` 按可见页周期轮询，挂载/页面重新可见时立即执行一次。
- 恢复 entry 时用 `trackingId` 重建同 id `submitted` notification，并保持原 history record id，避免刷新后出现重复记录。
- approval success 更新同 id、写 allowance cache、删除 entry；reverted 更新 failed 并删除；RPC 错误保持 pending。
- batch success 更新同 id 的 txHash/status，删除 entry，并调用 `triggerPostTxRefresh(wallet, txHash)`；failed 更新同 id 且不自动 fallback；RPC 错误保持 pending。
- tracker 更新 notification/history 时不检查当前 quote context；只有要恢复 `readyToSwap/previewReady`等表单状态时才检查币对/account/mode context。
- `SwapStatus` 增加 RouteFi-only `approvalPending`，`submit-state.ts` 与 `SwapPanel.tsx` 显示“授权已提交，等待确认”并禁用重复提交；切换到不相关币对时不阻断新的非冲突交易。

**Step 7: 删除 RouteFi 旧回退**

删除或限定当前以下行为，使其只可能服务未迁移的非 RouteFi source：

```ts
catch {
  // 沿用去掉 approve 的旧 swapTx
}
```

RouteFi allowance/fresh quote 复查失败必须进入 error 状态并保持未发送。

**Step 8: 运行专项测试**

Run:

```powershell
pnpm run test:unit -- tests/unit/swap-submit-runtime.test.ts tests/unit/swap-page.test.tsx tests/unit/use-routefi-submit-tracking.test.tsx tests/unit/swap-machine.test.ts tests/unit/submit-state.test.ts tests/unit/tx-notifications.test.ts tests/unit/post-tx-refresh.test.ts tests/unit/routefi-onchain-final-quote.test.ts tests/unit/routefi-submit-precheck.test.ts tests/unit/routefi-batch-submit.test.ts tests/unit/routefi-submit-tracking.test.ts tests/unit/wallet-capabilities-cache.test.ts
```

Expected: PASS。

**Step 9: 提交**

```powershell
git add src/ecosystems/evm/features/swap/page/use-routefi-submit-tracking.ts src/ecosystems/evm/features/swap/page/SwapPage.tsx src/ecosystems/evm/features/swap/page/use-swap-submit.ts src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts src/ecosystems/evm/features/swap/page/swap-final-quote-runtime.ts src/ecosystems/evm/features/swap/page/swap-async-context.ts src/ecosystems/evm/features/swap/page/swap-page-types.ts src/ecosystems/evm/features/swap/tx/swap-machine.ts src/ecosystems/evm/features/swap/tx/submit-state.ts src/ecosystems/evm/features/swap/components/SwapPanel.tsx tests/unit/swap-submit-runtime.test.ts tests/unit/swap-page.test.tsx tests/unit/use-routefi-submit-tracking.test.tsx tests/unit/swap-machine.test.ts tests/unit/submit-state.test.ts tests/unit/tx-notifications.test.ts tests/unit/post-tx-refresh.test.ts
git commit -m "fix(routefi): enforce fresh submit gates"
```

---

## Task 7：补充 RouteFi 专用错误文案与国际化

**Files:**
- Modify: `src/ecosystems/evm/domains/routefi/onchain/errors.ts`
- Modify: `src/shared/i18n/locales/zh-CN-evm.ts`
- Modify: `src/shared/i18n/locales/zh-TW-evm.ts`
- Modify: `tests/unit/routefi-errors.test.ts`

**Step 1: 写失败测试**

覆盖 precheck 稳定错误：

```text
ROUTEFI_INSUFFICIENT_TOKEN_BALANCE
ROUTEFI_INSUFFICIENT_GAS_BALANCE
ROUTEFI_ALLOWANCE_CHANGED
ROUTEFI_STATIC_CALL_FAILED
ROUTEFI_ESTIMATE_GAS_FAILED
ROUTEFI_GAS_PRICE_UNAVAILABLE
ROUTEFI_APPROVE_REVERTED
ROUTEFI_APPROVE_STATUS_UNKNOWN
ROUTEFI_ATOMIC_BATCH_FAILED
ROUTEFI_SUBMIT_SLIPPAGE_TOO_HIGH
```

要求用户拒签仍由现有 `isUserRejectedError` 映射为 `User cancelled`，不能被包装成 gas/模拟失败。

**Step 2: 验证测试先失败**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-errors.test.ts
```

Expected: 新错误 code 尚未格式化而 FAIL。

**Step 3: 最小实现与语言包**

英文 key 采用短句，例如：

```text
Transaction simulation failed. No transaction was sent.
Gas estimation failed. No transaction was sent.
Allowance changed. Approve the token again.
The approval transaction reverted.
The approval was submitted, but its status is still pending.
The wallet could not submit the atomic batch.
```

同步简体/繁体 EVM 增量语言包；不得新增 `en-US` 包。同时增加 `approvalPending` 主按钮文案“授权已提交，等待确认”。

**Step 4: 运行测试和 i18n 检查**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-errors.test.ts
pnpm run check:i18n
```

Expected: PASS。

**Step 5: 提交**

```powershell
git add src/ecosystems/evm/domains/routefi/onchain/errors.ts src/shared/i18n/locales/zh-CN-evm.ts src/shared/i18n/locales/zh-TW-evm.ts tests/unit/routefi-errors.test.ts
git commit -m "fix(routefi): explain submit gate failures"
```

---

## Task 8：更新当前有效 RouteFi 文档并归档 handoff

**Files:**
- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/routefi-protocol-pool-display.md`
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/README.md`
- Move after explicit execution approval: `docs/routefi-v1-frontend-univ2-univ3-and-submit-fix.html` -> `docs/archive/reference/routefi-v1-frontend-univ2-univ3-and-submit-fix.html`

**Step 1: 更新 RouteFi 当前规范**

必须写清：

- `UNISWAP_V2/UNISWAP_V3` 已配置且只能从正式 venueKey 展示。
- 每次非批量提交 fresh quote。
- 最终 payload 的 balance/allowance/staticCall/estimateGas 门禁。
- 非批量 gasLimit 为真实估算的 120%。
- 设置弹层 gas 档位仅决定非批量 RouteFi 的 gasPrice；120% 只调整 gasLimit，estimate、funding 和 send 必须使用同一 gasPrice。
- EIP-5792 原子 approve+swap 由钱包管理整批 gas，是 120% 和设置弹层 gas 档位的明确例外。
- FST submit-only additive 1000 bps 仅应用于 Exact Input `userMinOut`，UI 不展示；Exact Output 保留 fresh QuoteEngine 原始 `maxAmountIn`。
- approve receipt success 后旧 quote/payload 失效；reverted 不得写 allowance 缓存或继续 swap。
- approve 与 EIP-5792 都复用统一链上通知/历史 record id 跟踪 submitted -> success/failed。
- receipt/status RPC 错误保持 pending，RouteFi pending approve/batch 按 chain + wallet 持久化并在页面恢复后继续轮询；24 小时未知终态不伪造 failed。
- RouteFi 提交使用同步 in-flight 锁，并把极速模式加入异步上下文；实际 `wallet_sendCalls` 前 fresh 读 atomic capability。
- 任一门禁失败禁止 send。

**Step 2: 更新 venue 展示文档**

加入映射表：

| protocolType | venueKey label | UI label |
| --- | --- | --- |
| 0 | `UNISWAP_V2` | `Uniswap V2` |
| 1 | `UNISWAP_V3` | `Uniswap V3` |

明确 `UNIV2/UNIV3` 不是 venue alias，仅可能是历史测试 token 标签，不进入 venue 映射。

**Step 3: 更新复用和状态文档**

- `frontend-reuse-guide.md` 增加 `submit-policy.ts`、`submit-precheck.ts`、`batch-submit.ts`、`submit-tracking.ts`、`use-routefi-submit-tracking.ts` 职责与红线。
- `frontend-reuse-guide.md` 明确现有 `useGasSpeedSettings` / `resolveGasSpeedOverrides` 是非批量 RouteFi gasPrice 的唯一来源，不在新 precheck 内重复定义档位。
- `project-status.md` 更新 RouteFi 提交现状、pending 跟踪与 fresh capability；不要声称 EIP-5792 使用前端 120% gas 或用户 gas 档位。
- `docs/README.md` 把新 handoff 列入 archive/reference，并以整合后的当前文档为有效规范。

**Step 4: 归档原始 HTML**

项目规则要求原始外部材料进入 `docs/archive/reference/`。移动前再次确认该文件仍是本次开始时的用户版本，不得用生成内容覆盖。

**Step 5: 文档自检**

Run:

```powershell
rg -n "UNIV2|UNIV3|hardcoded gas|120%|gasPrice|EIP-5792|FST_SWAP|1000 bps|maxAmountIn" docs contracts/README.md
```

Expected:

- 当前有效 RouteFi 文档不把 `UNIV2/UNIV3` 写成 venue。
- 120% 与 wallet-managed batch 边界无矛盾。
- 非批量 gasPrice 复用设置弹层，Exact Output 文档不得说明额外扩大 `maxAmountIn`。
- Handler 文档不要求重新部署。

**Step 6: 提交**

```powershell
git add docs/README.md docs/project-status.md docs/frontend-reuse-guide.md docs/routefi-onchain-integration.md docs/routefi-protocol-pool-display.md docs/archive/reference/routefi-v1-frontend-univ2-univ3-and-submit-fix.html
git commit -m "docs(routefi): document submit precheck and venues"
```

执行时通过 `apply_patch` 在 archive 路径新增相同内容并删除 docs 根目录源文件；补丁前后校验目标均位于 `D:\items\swap-4\docs`，不得覆盖其他用户文件。

---

## Task 9：自动验证

**Files:**
- No production changes unless a test exposes a RouteFi-scoped defect.

**Step 1: RouteFi 专项测试**

Run:

```powershell
pnpm run test:unit -- tests/unit/routefi-protocol-label.test.ts tests/unit/routefi-submit-policy.test.ts tests/unit/routefi-onchain-final-quote.test.ts tests/unit/routefi-submit-precheck.test.ts tests/unit/routefi-batch-submit.test.ts tests/unit/routefi-submit-tracking.test.ts tests/unit/routefi-onchain-quote-source.test.ts tests/unit/routefi-errors.test.ts tests/unit/swap-submit-runtime.test.ts tests/unit/swap-page.test.tsx tests/unit/use-routefi-submit-tracking.test.tsx tests/unit/swap-machine.test.ts tests/unit/submit-state.test.ts tests/unit/transactions.test.ts tests/unit/eip5792.test.ts tests/unit/wallet-capabilities-cache.test.ts tests/unit/tx-notifications.test.ts tests/unit/trade-history.test.ts tests/unit/post-tx-refresh.test.ts tests/unit/gas-overrides.test.ts tests/unit/gas-speed.test.ts
```

Expected: PASS。

**Step 2: 全量单测**

Run:

```powershell
pnpm run test:unit
```

Expected: 全部 PASS。

**Step 3: 项目完整检查（含 Playwright）**

Run:

```powershell
pnpm run check:full
```

Expected:

- TypeScript `tsc --noEmit` PASS。
- Vitest PASS。
- i18n 英文 key 检查 PASS。
- Vite production build PASS。
- production log 扫描 PASS。
- first-screen runtime boundary strict PASS。
- Playwright E2E PASS。

**Step 4: 资源和作用域检查**

Run:

```powershell
git diff --name-only master...HEAD
```

Expected: 只有 RouteFi、RouteFi 提交编排/状态机、必要的 wallet factory/EIP-5792/capability cache、`TradeRecord` 可选 batchId、EVM 语言包、测试和 RouteFi 文档；没有 Solana、Liquidity、内盘、native-wrap 或 `contracts/Handler.sol` 行为修改。

**Step 5: 处理验证失败（仅在确有失败时）**

回到引入失败的对应 Task，先补充或收紧失败测试，再修复该 Task 列出的具体文件，并用该 Task 的提交信息追加一个修复提交。禁止为了让测试通过而放宽“失败不发送”断言；没有失败时跳过本步骤。

---

## Task 10：Control Chrome 与 BSC no-tx 验收

**Prerequisite:** 使用用户已提供并通过 EIP-55 校验的 BSC EOA `0x489988D19a52A5a2f450F057F4ADEc9028a70edA`，由用户提前在 Chrome 中打开项目并连接钱包。本阶段默认坚持 no-tx：可观察钱包确认请求，但不代替用户签名，不发送真实交易。

**Files:**
- No code changes expected.

**Step 1: 启动开发服务**

Run:

```powershell
pnpm dev --host 127.0.0.1
```

Expected: Vite 服务启动，无新增 console error。

**Step 2: 使用 Control Chrome 验收非批量 RouteFi**

覆盖：

1. BNB -> USDT：点击提交后出现 fresh quote；发送前有 `eth_call` 和 `eth_estimateGas`。
2. 检查钱包交易请求的 `gas` 等于对应 estimate 的向上取整 120%。
3. 分别选择设置弹层 `Default` 与一个固定档位：`gasPrice` 必须来自对应选项，120% 只改 `gas`。
4. `eth_call` 与 `eth_estimateGas` 的 `from/to/data/value` 相同；`eth_call` 不携带 gas/fee 字段，`eth_estimateGas` 带冻结 gasPrice 且不带预设 gasLimit。
5. ERC20 allowance 不足：可真实执行 approve static call/estimateGas 并检查钱包确认请求；no-tx 时在签名前取消。approve receipt success/reverted 后的分支由专项自动化测试验收。
6. 快速连续点击 RouteFi 主按钮只能出现一次 fresh quote/precheck/钱包确认请求。
7. static call/estimateGas 失败的负向门禁不在真实钱包环境临时注入伪错误；由 `routefi-submit-precheck.test.ts` 和 `swap-submit-runtime.test.ts` 的 fake provider 确认没有 `eth_sendTransaction/wallet_sendCalls`。Control Chrome 只验证真实成功 precheck 与签名前取消。

**Step 3: 使用 Control Chrome 验收 EIP-5792**

在支持 atomic capability 的钱包环境验证：

- capability 为 `supported` 或 `ready`。
- 点击实际 RouteFi batch 提交时再出现一次 fresh `wallet_getCapabilities`，不只使用打开设置页时的 cache。
- allowance 不足时只出现一次 `wallet_sendCalls`。
- calls 顺序为 approve、swap。
- `atomicRequired=true`。
- RouteFi calls 不含 gas 或 fee 字段，即使设置弹层选择了固定 gas 档位也不得注入。
- 关闭“节省 Gas”后回到拆分流程。
- no-tx 环境在钱包签名前取消，因此真实 batch id、`wallet_getCallsStatus` 与 receipt 终态由 mock provider 专项测试验收，不得在文档中写成真链端到端已验证。

**Step 4: 验收 FST submit-only 行为**

使用 mock 或能返回 `FST_SWAP` 的真实 route：

- UI 滑点和 preview 不变化。
- Exact Input calldata 的 `userMinOut` 使用额外 1000 bps。
- Exact Output 输入框、详情、calldata/value/allowance 均使用 fresh QuoteEngine 原始 `maxAmountIn`，不额外扩大。

**Step 5: 验收 Uniswap venue**

使用稳定 mock route 或当前能返回对应 venue 的 pair：

- `UNISWAP_V2` 展示 Uniswap V2 图标/标题。
- `UNISWAP_V3` 展示 Uniswap V3 图标/标题。
- 高级 route details 保留真实 venueKey、pool、fee。

**Step 6: 记录验收结果**

把日期、钱包类型、capability、测试交易方向、选择的 gas 档位、冻结 gasPrice、estimateGas、最终 gasLimit、是否发交易写入本计划的“执行完成记录”或 `docs/project-status.md`。no-tx 验收不得发送真实交易；receipt/batch 终态必须标注为 mock 验收。

**Step 7: 提交验收记录**

Run:

```powershell
git add docs/plans/2026-07-10-w-routefi-submit-precheck-uniswap-venues.md docs/project-status.md
git commit -m "docs(routefi): record submit verification"
```

Expected: 只提交实际有变化的验收记录文件；不把 no-tx/mock 结果写成真实交易成功。

---

## Task 11：最终审查与交付提交

**Step 1: 归档已执行计划并更新索引**

- 将 `docs/plans/2026-07-10-w-routefi-submit-precheck-uniswap-venues.md` 移动到 `docs/plans/archive/completed/2026-07-10-w-routefi-submit-precheck-uniswap-venues.md`。
- 将 `docs/plans/README.md` 对应项从“当前待执行计划”移到“已完成 / 废弃归档计划”，状态改为“已执行完成”并摘要真实验证结果。
- 通过 `apply_patch` 新增 archive 文件并删除待执行路径，不使用破坏性 Git 命令。

Run:

```powershell
git add docs/plans/README.md docs/plans/2026-07-10-w-routefi-submit-precheck-uniswap-venues.md docs/plans/archive/completed/2026-07-10-w-routefi-submit-precheck-uniswap-venues.md
git commit -m "docs(plan): archive completed routefi submit upgrade"
```

**Step 2: 检查提交历史**

Run:

```powershell
git log --oneline master..HEAD
```

Expected: 提交按 venue、policy、final quote、precheck、batch、runtime、errors、docs 分组，无无关提交。

**Step 3: 检查工作区**

Run:

```powershell
git status --short --branch
```

Expected: 本次计划内文件均已提交；任何原有用户文件都已按确认方式保留或归档，无意外脏文件。

**Step 4: 最终差异审查**

Run:

```powershell
git diff --stat master...HEAD
git diff --check master...HEAD
```

Expected: 无 whitespace error，文件范围符合 Task 0 红线。

**Step 5: 最终交付内容**

向用户报告：

- 修改摘要。
- 完整文件列表。
- 非批量 120% gas 计算与同 payload 门禁说明。
- 设置弹层 gas 档位与非批量 gasPrice 冻结说明。
- EIP-5792 wallet-managed gas 例外说明。
- FST Exact Input submit-only 额外 1000 bps 与 Exact Output 保留原始 `maxAmountIn` 说明。
- approve receipt 和 EIP-5792 统一通知/历史状态说明。
- pending approve/batch 持久化、页面恢复跟踪、RPC 错误不误报失败和终态后刷新说明。
- RouteFi 同步防重入、极速模式上下文和提交前 fresh capability 说明。
- Handler 无修改、无部署说明。
- 单测、build、runtime boundary、Control Chrome、no-tx 验收结果。
- 分支名和 commit 列表。

---

## 执行完成记录（2026-07-10）

### 实施与自动验证

- 执行分支：`feat/routefi-submit-precheck`。
- RouteFi 专项测试：22 个文件、191 项测试通过。
- 全量 Vitest：171 个文件、934 项测试通过。
- TypeScript、i18n（441 个 required keys）、Vite production build、production log 扫描、首屏 runtime strict boundary 均通过。
- RouteFi 相关 Playwright 用例通过；mock wallet 对 `eth_estimateGas=0x30d40`（200,000）、`gasPrice=0x3b9aca00`（1 GWEI）的交易请求断言最终 `gas=0x3a980`（240,000），即真实估算结果的 120%。
- `pnpm run check:full` 的上述项目均通过；完整 Playwright 中另有一个不在本分支范围内的 Solana 既有易波动断言失败：quote 的 `swapUsdValue` 为 `$140`，但未 mock 的 Jupiter Price v3 实时 USDT 价格先返回，使接收金额框显示 `$139.895554`。单独重跑时仍为同一差异。本次按 RouteFi-only 边界未修改 Solana 生产代码或测试。
- 另一次排除 Solana 用例的全量 E2E 重跑中，18/19 通过；剩余 `wallet-compatibility.spec.ts` 使用非精确“连接钱包”名称，偶发同时命中 Header“连接钱包”和 CTA“请先连接钱包”。该用例在前一次完整运行中通过，属于非 RouteFi 选择器易波动；本次未越界修改。
- 作用域检查确认没有修改 `src/ecosystems/solana/**`、Liquidity、内盘、native-wrap 或 `contracts/Handler.sol`。

### Control Chrome / BSC no-tx 验收

| 项目 | 实际结果 |
| --- | --- |
| 钱包与网络 | BSC 注入式钱包已连接，地址 `0x489988D19a52A5a2f450F057F4ADEc9028a70edA`；页面显示余额且地址与用户提供值一致 |
| 测试方向 | `0.0001 BNB -> USDT` |
| fresh quote | 输入后接收值从 `0.058152643` 刷新为 `0.058136570`；点击提交后再次刷新为 `0.058137183`，证明实际提交未复用旧 UI quote |
| venue | 实时刷新过程中先观察到 `Uniswap V3`，最终提交快照为 `Pancake V3`；`UNISWAP_V2` 与稳定的 V2/V3 映射由专项 mock/unit 覆盖 |
| 设置 | `Default (0.05 GWEI)` 为 active；“节省 Gas”和“极速模式”均关闭 |
| 钱包确认 | 只出现一个“确认交易”扩展确认页，页面同步防重入期间主按钮为“交易提交中”且 disabled |
| 是否发送 | **否**。未签名、未返回交易 hash、未产生 success/failed 终态；确认页保留给用户手动取消 |
| live gas 明细 | Chrome 安全策略禁止自动化读取或操作 `chrome-extension://` 确认页，因此没有把钱包 UI 中的 live `gasPrice/estimateGas/gasLimit` 记为已验证；其精确传参与 120% 关系由 wallet mock E2E 和 precheck 单测验证 |
| EIP-5792 live capability | 本次真实钱包处于“节省 Gas”关闭状态，且前一笔 no-tx 确认尚未由用户取消，未发起真实 `wallet_sendCalls`；fresh capability、calls 顺序、无 gas/fee 字段和严格终态由 mock provider 专项测试验收 |
| FST | 未在真实路线强行寻找 `FST_SWAP`；Exact Input submit-only `+1000 bps`、Exact Output 原始 `maxAmountIn`、UI 不变由 final quote/policy 专项测试验收 |

本记录严格区分了真实 BSC no-tx 观察与 mock 终态验证：没有把未签名的钱包确认写成链上成功，也没有发送任何真实交易。

---

## 三、明确不实施的方案

1. 不给 EIP-5792 calls 传非标准 per-call gas 或 gasPrice 来伪装“120% bundle gas”。
2. 不使用 RPC state override 假装 approve 已生效；其支持度和 batch 外层 gas 都不具备可移植性。
3. 不用 token symbol `FST/FIST` 触发 haircut，避免同名 token 或其他 venue 被误伤。
4. 不在 UI 展示额外 1000 bps，也不写回用户滑点设置。
5. 不对 Exact Output 额外扩大 `maxAmountIn`，避免输入框/详情展示与真实 calldata 不一致。
6. 不在 RouteFi precheck 重新定义 gas 档位，必须复用现有设置弹层和 `resolveGasSpeedOverrides()`。
7. 不让 RouteFi precheck 改变内盘、流动性、native-wrap 或 Solana 的交易发送函数。
8. 不修改或重新部署 `contracts/Handler.sol`。
9. 不把 receipt/status 查询的 provider 错误当作链上 reverted，也不因当前页面已切换币对而丢弃已提交交易的状态更新。
10. 不对已有 pending approve/batch 自动补发或生成第二条失败通知。

## 四、完成标准

- RouteFi 非批量 approve/swap 的 `gas` 均来自真实链上 estimate，且精确使用向上取整 120%。
- RouteFi 非批量 approve/swap 的 gasPrice 来自设置弹层当前选择，与 estimate、funding、send 一致；120% 不改变 gasPrice。
- fresh quote、final payload、balance、allowance、static call、estimateGas 任一失败时没有 `eth_sendTransaction/wallet_sendCalls`。
- RouteFi allowance 不足且 atomic EIP-5792 可用时仍保留一次钱包确认的 approve+swap，gas 由钱包管理。
- FST Exact Input 只在最终提交 payload 对用户滑点额外增加 1000 bps；Exact Output 保留 fresh QuoteEngine 原始 `maxAmountIn`。
- approve reverted 不写 allowance 缓存；EIP-5792 只有 `200 + atomic=true + receipts success` 标记成功，pending 和失败不误报。
- approve/batch 的 provider 短暂错误保持 submitted/pending，同 id notification/history 不重复；刷新页面后能按 chain + wallet 恢复跟踪，24 小时未知终态不伪造 failed。
- batch success 后使用终态 txHash 触发 post-tx refresh；当前 quote context 变化不阻断已提交记录更新。
- RouteFi 连续点击只有一次提交流程；precheck 期间切换极速模式会阻止旧 calldata 发送。
- 实际 `wallet_sendCalls` 前 fresh capability 结果决定批量/拆分路径，不依赖无 TTL UI cache。
- `UNISWAP_V2/UNISWAP_V3` 正确展示，alias 不进入映射。
- `contracts/Handler.sol`、Solana、Liquidity、内盘和 native-wrap 无行为变化。
- `pnpm run check:full` 全部通过；相关浏览器与 no-tx 验收有记录。
