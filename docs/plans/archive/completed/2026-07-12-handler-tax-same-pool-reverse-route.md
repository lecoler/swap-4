# Handler Tax Same-Pool Reverse Route Implementation Plan

**执行状态（2026-07-12）：已执行完成。** Task 1–8 全部完成。`pnpm run check` 通过（177 个测试文件、990 个测试）；LUCiC 部署 Handler 同池只读回归为 buy `449 bps`、sell `450 bps`，USDT 为 `0/0 bps`。Control Chrome 隔离端口页面加载和 BSC 首屏检查无 console error；该隔离 origin 的静态代币列表未包含 LUCiC，因此 UI 税率最终值由单元测试与部署 Handler `eth_call` 回归覆盖。未签名、未广播交易。

> **后续范围扩展：** 本计划中的“单 leg、单 pool hop”是当时首期边界，不再代表当前能力。`2026-07-12-handler-tax-multileg-reverse-route.md` 已将当前规则扩展为 1–4 条连续 V2/V3 单池 legs，并按完整池序列逆序反转；后续不得依据本计划恢复单 leg 限制。

> **For Claude:** REQUIRED SUB-SKILL: Use executing-plans to implement this plan task-by-task.

**Goal:** 让 RouteFi 模拟测税的买入和卖出严格使用同一组流动池的正反方向，避免独立选优落到不同池后产生不可比较的买卖税结果。

**Architecture:** 保留现有 `Handler.simulateTokenTaxesWithRoutes`，不修改、不重新部署 Handler。前端先取得买入最优路由，再对受支持的 V2/V3 单池路由反转方向和协议专属 `adapterData`，调用 QuoteEngine `hashRoute` 生成方向正确的哈希，最后用 `quoteRouteExactInput` 验证反向路由并将正反路由一起交给 Handler。由于后一步依赖前一步结果，首次测税路由准备明确拆成“买入 quote → hashRoute → 反向 quote”三个批次；反向 hash 按买入 `routeHash` 做内存缓存，路由未变化的周期刷新跳过 `hashRoute` 批次。每批继续复用现有 RPC batch/Multicall 和 `Promise.allSettled` 降级能力，整个测税管线不得阻塞主交易 quote、Handler 当前价和页面主体渲染。

**Tech Stack:** TypeScript 5、Preact、viem、Vitest、Solidity Handler ABI、RouteFi QuoteEngine、pnpm。

---

## 已完成的链上可行性验证

执行时间：2026-07-12；网络：BSC Mainnet；全部调用均为只读 `eth_call`，未广播交易。

验证对象：

- Token：`0xE054017a2F0ECFa294b08a74AF319bce0b985A39`
- QuoteEngine：`0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0`
- Handler：`0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3`
- WBNB：`0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`

验证结论：

1. 仅交换 V2 leg 的 `tokenIn/tokenOut` 会回退 `V2_PATH_TOKEN`，证明 V2 `adapterData` 中的 `address[] path` 具有方向性，必须同步反转。
2. 反转 V2 path 后继续复用买入 `routeHash` 会回退 `ROUTE_HASH_MISMATCH`，证明 `routeHash` 具有方向性，不能复用或任意生成。
3. QuoteEngine 已部署 `hashRoute(Route)`；对反向 route 调用后得到有效反向哈希，再调用 `quoteRouteExactInput` 成功。
4. V2 同池反向验证成功：
   - pool：`0x8562FAEA3faa2fB9fd5a9281d3CB4f27749a73Aa`
   - buy hash：`0xfae11df690c32020815a6176befebe97fb85d2f2415f75cd464000597d58c4e2`
   - reverse hash：`0xe9f91c6b2333cccf010edc08d72f30f1b70ea990493b62f482c651b30936af13`
   - reverse quote：`ok=true`
5. V3 单池 packed path 反向验证成功：
   - pool：`0x4246137ce942Caf3D1c4913329Dd6521C45585D1`
   - fee：`2500`
   - reverse hash：`0x475356f2818eaf713343306d0616c6e1e7b28a9f9707e791036416e22a197bd2`
   - reverse quote：`ok=true`
6. 将 V2 正反路由传入现有 Handler 后，完整模拟成功：
   - `statusBits=3`
   - `failedStage=0`
   - buy：`expected=6949880750761235332`，`actual=6637136116976979743`
   - sell：`expected=935088109772897`，`actual=893008368847281`
   - 原始整数计算为 buy `449 bps`（池和整数舍入造成向下取整）、sell `450 bps`；产品百分比均应显示为约 `4.5%`

结论：方案可行，不需要修改 Handler；必须实现协议专属 `adapterData` 反转，并通过链上 `hashRoute` 获取新哈希。

## 范围与非目标

本次实现支持：

- `route.legs.length === 1`
- `poolHopCount === 1`
- RouteFi `protocolType=0` 的 V2-like 单池路由
- RouteFi `protocolType=1` 的 V3-like 单池路由
- V2 `abi.encode(address[] path)` 的双 token path
- V3 `abi.encode(bytes path)` 的单 hop packed path（20-byte token + 3-byte fee + 20-byte token）

本次不支持：

- 多 leg 或多 pool hop 路由
- Pancake Infinity、Uniswap V4、Custom Router、Native Bridge
- 在前端自行复刻 `hashRoute` 算法
- 反向构造失败后退回独立 `quoteBestExactInput(Token → WBNB)`
- 修改交易提交路由；该策略只影响模拟测税
- 修改或重新部署 `contracts/Handler.sol`

不支持或验证失败时将该 token 的本轮 Handler 税率标记为 `unavailable`，不得混用不同池结果，也不得把失败解释为 0 税。

性能边界：

- 主交易 quote、Handler 当前价和页面主体不得等待测税路由准备完成。
- 反向 routeHash 仅由路由结构决定，按 `chainId + buyRoute.routeHash` 缓存在当前页面生命周期内。
- 缓存命中时跳过 `hashRoute` RPC；买入 routeHash 改变、切链或页面重建时自然失效。
- 缓存只保存经过 `hashRoute` 返回且非零的反向路由，不缓存失败结果。

### Task 1: 补齐 QuoteEngine `hashRoute` ABI

**Files:**
- Modify: `src/ecosystems/evm/domains/routefi/onchain/abi.ts`
- Test: `tests/unit/handler-tax-quotes.test.ts`

**Step 1: 写失败测试**

在测试中断言 `QUOTE_ENGINE_ABI` 可以编码：

```ts
encodeFunctionData({
  abi: QUOTE_ENGINE_ABI,
  functionName: 'hashRoute',
  args: [route],
});
```

**Step 2: 运行测试确认失败**

Run:

```bash
pnpm vitest run tests/unit/handler-tax-quotes.test.ts
```

Expected: TypeScript/Vitest 因 ABI 中不存在 `hashRoute` 失败。

**Step 3: 增加最小 ABI**

在 `QUOTE_ENGINE_ABI` 中增加：

```ts
{
  type: 'function',
  name: 'hashRoute',
  stateMutability: 'pure',
  inputs: [{ name: 'route', type: 'tuple', components: ROUTE_COMPONENTS }],
  outputs: [{ name: 'hash', type: 'bytes32' }],
}
```

不把 diagnostics 的其他宽 ABI 加入普通首屏路径。

**Step 4: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/handler-tax-quotes.test.ts`

Expected: PASS。

**Step 5: 提交**

```bash
git add src/ecosystems/evm/domains/routefi/onchain/abi.ts tests/unit/handler-tax-quotes.test.ts
git commit -m "feat: expose route hash for tax route pairing"
```

### Task 2: 实现 V2/V3 单池反向路由构造

**Files:**
- Create: `src/ecosystems/evm/domains/handler/handler-tax-route-pair.ts`
- Create: `tests/unit/handler-tax-route-pair.test.ts`
- Reuse types: `src/ecosystems/evm/domains/routefi/onchain/types.ts`

**Step 1: 写失败测试**

覆盖：

- V2：交换 leg 端点、反转 `address[] path`、保留 pool/adapter/venue/fee。
- V3：交换 leg 端点、反转 packed path、保留同一 fee tier。
- 拒绝零 leg、多 leg、`poolHopCount !== 1`、V2 非双 token path、V3 非 43 bytes path、未知协议。
- 返回 route template 时不得伪造新 hash；先将 `routeHash` 置零，等待 Task 3 链上计算。

核心接口：

```ts
export type HandlerTaxReverseRouteResult =
  | { ok: true; route: RouteFiOnchainRoute }
  | { ok: false; reason: HandlerTaxReverseRouteFailure };

export function reverseHandlerTaxRoute(
  buyRoute: RouteFiOnchainRoute,
): HandlerTaxReverseRouteResult;
```

**Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/handler-tax-route-pair.test.ts`

Expected: FAIL，模块尚不存在。

**Step 3: 实现 V2 反转**

使用 viem `decodeAbiParameters` / `encodeAbiParameters`：

```ts
const [path] = decodeAbiParameters(
  [{ name: 'path', type: 'address[]' }],
  leg.adapterData,
);
```

校验 path 首尾与 leg 一致，长度必须为 2，然后反转 path。

**Step 4: 实现 V3 反转**

先 decode `abi.encode(bytes path)`，要求 packed path 为 43 bytes。拆分 tokenIn、3-byte fee、tokenOut，重新编码为 tokenOut + fee + tokenIn。必须同时验证 packed token 和 leg 字段一致。

**Step 5: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/handler-tax-route-pair.test.ts`

Expected: PASS。

**Step 6: 提交**

```bash
git add src/ecosystems/evm/domains/handler/handler-tax-route-pair.ts tests/unit/handler-tax-route-pair.test.ts
git commit -m "feat: reverse single-pool tax routes"
```

### Task 3: 增加反向 route hash 与指定路由 quote 计划项

**Files:**
- Modify: `src/ecosystems/evm/domains/handler/handler-tax-quotes.ts`
- Modify: `src/ecosystems/evm/domains/handler/handler-types.ts`
- Test: `tests/unit/handler-tax-quotes.test.ts`

**Step 1: 写失败测试**

增加以下行为测试：

- `buildHandlerTaxReverseHashItem` 调用 `hashRoute`，返回 token、buyQuote、reverse template 和 hash。
- `buildHandlerTaxReverseQuoteItem` 调用 `quoteRouteExactInput`，而不是 `quoteBestExactInput`。
- quote 参数使用目标 token → zero address，`amountIn=buyQuote.amountOut`，`feeMode=FROM_OUTPUT`。
- hash 为零、反向构造失败、buy amount 为零时不生成计划项。

**Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/handler-tax-quotes.test.ts`

Expected: FAIL，新 builder 尚不存在。

**Step 3: 增加中间类型**

```ts
export interface HandlerTaxReverseRouteHashEntry {
  token: Token;
  buyQuote: RouteFiOnchainQuoteResult;
  reverseRoute: RouteFiOnchainRoute;
  routeHash: `0x${string}`;
}
```

将链上返回的 hash 写入 reverse template 后才能用于 `quoteRouteExactInput`。

**Step 4: 实现两个 AggregateReadItem builder**

保持 `allowFailure: true`，复用 `AggregateReadItem` 和现有 decode 模式。删除/停止使用当前独立卖出 `buildHandlerTaxSellQuoteItem`；不要保留静默 fallback。

**Step 5: 运行测试确认通过**

Run: `pnpm vitest run tests/unit/handler-tax-quotes.test.ts`

Expected: PASS，并断言编码出的函数 selector 分别属于 `hashRoute` 和 `quoteRouteExactInput`。

**Step 6: 提交**

```bash
git add src/ecosystems/evm/domains/handler/handler-tax-quotes.ts src/ecosystems/evm/domains/handler/handler-types.ts tests/unit/handler-tax-quotes.test.ts
git commit -m "feat: quote hashed reverse tax routes"
```

### Task 4: 将选择期测税路由准备改为三个依赖批次

**Files:**
- Modify: `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts:138`
- Modify: `src/ecosystems/evm/features/swap/modes/routefi/routefi-mode-init.ts:54`
- Test: `tests/unit/routefi-mode-init.test.ts`
- Test: `tests/unit/swap-page.test.tsx`

**Step 1: 写失败测试**

验证调用顺序和失败隔离：

```text
Batch A: quoteBestExactInput(WBNB → Token)
Batch B: hashRoute(reverse template)
Batch C: quoteRouteExactInput(Token → WBNB, hashed reverse route)
```

同时覆盖：

- 多 token 时每个批次仍批量执行。
- A 中单 token 失败不阻塞其他 token。
- B/C 中单 token 失败只让该 token 的路由不完整。
- 不再发送独立卖出 `quoteBestExactInput`。
- 过期 selection run 的结果不能覆盖新状态。
- 主交易 quote 与 Handler 当前价的刷新状态不等待 Batch B/C。
- 同一个 `chainId + buyRoute.routeHash` 第二次出现时复用反向 hash，不再生成 Batch B item。
- routeHash 改变或 chainId 改变时缓存不命中并重新执行 Batch B。

**Step 2: 运行测试确认失败**

Run:

```bash
pnpm vitest run tests/unit/routefi-mode-init.test.ts tests/unit/swap-page.test.tsx
```

Expected: FAIL，当前仍是独立买卖 quoteBest。

**Step 3: 修改 orchestration**

复用 `executeAggregateReadPlan`：

1. 消费已有 buy quote 结果。
2. 先查找页面生命周期内的反向 hash 缓存；仅为未命中的可反转 route 创建 hash items，执行 Batch B。
3. 为成功 hash 创建 reverse quote items，执行 Batch C。
4. 只有 buy quote 与 reverse quote 均成功时才写入 `selectionTaxRoutesByToken`。

缓存 key 使用 `chainId + buyRoute.routeHash`，value 至少包含协议校验后的 reverse route 与非零 reverse hash。不要使用 token 地址单独做 key，避免同一 token 切换流动池后复用旧 hash。

不要把三个批次强行放入同一 Aggregate3，因为后续 calldata 依赖前一批返回值。

**Step 4: 保留 RPC batch 降级语义**

不新写并发层，继续通过现有 aggregate read/batch 封装使用 RPC batch；节点不支持时沿用其 `Promise.allSettled` 路径。新增测试只验证业务层不会因为单项失败中止整个 token 集合。

**Step 5: 运行测试确认通过**

Run:

```bash
pnpm vitest run tests/unit/routefi-mode-init.test.ts tests/unit/swap-page.test.tsx
```

Expected: PASS。

**Step 6: 提交**

```bash
git add src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts src/ecosystems/evm/features/swap/modes/routefi/routefi-mode-init.ts tests/unit/routefi-mode-init.test.ts tests/unit/swap-page.test.tsx
git commit -m "feat: prepare paired tax routes in dependent batches"
```

### Task 5: 强制校验买卖路由为同池反向

**Files:**
- Modify: `src/ecosystems/evm/domains/handler/handler-tax-quotes.ts:118`
- Modify: `src/ecosystems/evm/domains/handler/handler-tax.ts:123`
- Test: `tests/unit/handler-tax-quotes.test.ts`
- Test: `tests/unit/handler-tax.test.ts`

**Step 1: 写失败测试**

`hasCompleteHandlerTaxRoutes` 除现有端点校验外，还必须拒绝以下不一致：

- pool
- adapter
- venueKey
- protocolType
- fee
- poolHops / poolHopCount
- 正反 token 端点

V2/V3 的 `adapterData` 方向不同，不能用 bytes 完全相等判断；由 Task 2 的协议专属 decoder 验证其互为反向。

**Step 2: 运行测试确认失败**

Run:

```bash
pnpm vitest run tests/unit/handler-tax-quotes.test.ts tests/unit/handler-tax.test.ts
```

Expected: FAIL，当前只检查两条路由各自起止端点。

**Step 3: 实现严格 pair validator**

将 validator 放在 `handler-tax-route-pair.ts`，避免构造和校验规则分叉：

```ts
export function areHandlerTaxRoutesPaired(
  buyRoute: RouteFiOnchainRoute,
  sellRoute: RouteFiOnchainRoute,
): boolean;
```

Handler calldata 构造前再次调用该 validator，形成最后一道边界保护。

**Step 4: 运行测试确认通过**

Run:

```bash
pnpm vitest run tests/unit/handler-tax-route-pair.test.ts tests/unit/handler-tax-quotes.test.ts tests/unit/handler-tax.test.ts
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/ecosystems/evm/domains/handler/handler-tax-route-pair.ts src/ecosystems/evm/domains/handler/handler-tax-quotes.ts src/ecosystems/evm/domains/handler/handler-tax.ts tests/unit/handler-tax-route-pair.test.ts tests/unit/handler-tax-quotes.test.ts tests/unit/handler-tax.test.ts
git commit -m "fix: require paired routes before tax simulation"
```

### Task 6: 增加链上回归验证

**Files:**
- Modify: `contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs`
- Test/Run: `contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs`

**Step 1: 先增加失败断言**

在 live RouteFi 验证分支增加同池反向流程：

1. 获取 buy quote。
2. 反转 V2/V3 adapterData。
3. 调用 `hashRoute`。
4. 调用 `quoteRouteExactInput`。
5. 将正反 route 传给 Handler。
6. 断言 buy/sell status bits 都成功。
7. 输出 pool、两个 routeHash、expected/actual 和计算税率。

脚本不得发送交易，继续只使用 `client.call`。

**Step 2: 使用目标代币执行**

Run（复用本地 `.env`，不要输出环境变量）：

```bash
$env:TAX_HANDLER_TOKEN='0xE054017a2F0ECFa294b08a74AF319bce0b985A39'
pnpm run validate:handler-tax
```

Expected:

- buy/sell pool 均为 `0x8562FAEA3faa2fB9fd5a9281d3CB4f27749a73Aa`
- `statusBits=3`
- `failedStage=0`
- 买卖税均约为 450 bps；允许整数舍入出现 449/450 的相邻结果

**Step 3: 增加一个普通无税 token 回归**

Expected: 同池正反路由成功，买卖税不被误报为目标代币税率。

**Step 4: 提交**

```bash
git add contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs
git commit -m "test: validate paired tax routes on BSC"
```

### Task 7: 更新长期文档，删除误导性描述

**Files:**
- Modify: `docs/routefi-token-route-checks.md`
- Modify: `docs/routefi-onchain-integration.md`
- Review: `docs/plans/archive/completed/2026-07-11-w-remove-fast-mode-handler-routed-tax.md`

**Step 1: 更新当前有效文档**

明确记录：

- 普通交易 quote 与测税 quote 的路由策略不同。
- 测税买卖必须是同一 V2/V3 单池的正反方向。
- V2 adapterData 是 ABI address path；V3 adapterData 是 ABI bytes packed path，二者均有方向性。
- `routeHash` 必须调用 QuoteEngine `hashRoute`，不能复用买入 hash，不能由前端猜测算法。
- 三个依赖批次不能合成同一个 Aggregate3。
- 任一阶段失败即 unavailable，禁止独立卖出 quoteBest fallback。
- 当前支持范围与后续 V4/Infinity 扩展边界。
- 同池只保证测量条件一致，不保证所有 token 的买卖税一定相同。

**Step 2: 处理历史文档**

归档计划只添加醒目的 superseded 注释并链接本计划，不重写已完成历史，避免把过去状态伪装成当前状态。

**Step 3: 文档检查**

Run:

```bash
rg -n "quoteBestExactInput|sellRoute|测税|hashRoute|同池" docs/routefi-token-route-checks.md docs/routefi-onchain-integration.md docs/plans/archive/completed/2026-07-11-w-remove-fast-mode-handler-routed-tax.md
```

Expected: 当前规则一致，历史规则已标注 superseded。

**Step 4: 提交**

```bash
git add docs/routefi-token-route-checks.md docs/routefi-onchain-integration.md docs/plans/archive/completed/2026-07-11-w-remove-fast-mode-handler-routed-tax.md
git commit -m "docs: define same-pool tax route policy"
```

### Task 8: 完整验证与最终提交检查

**Files:**
- Verify only; do not modify unrelated dirty files.

**Step 1: 运行定向测试**

```bash
pnpm vitest run tests/unit/handler-tax-route-pair.test.ts tests/unit/handler-tax-quotes.test.ts tests/unit/handler-tax.test.ts tests/unit/routefi-mode-init.test.ts tests/unit/swap-page.test.tsx
```

Expected: PASS。

**Step 2: 运行链上只读验证**

```bash
$env:TAX_HANDLER_TOKEN='0xE054017a2F0ECFa294b08a74AF319bce0b985A39'
pnpm run validate:handler-tax
```

Expected: V2 同池正反 route 成功，Handler 买卖阶段均成功，税率约 4.5%/4.5%。

**Step 3: 运行项目完整检查**

```bash
pnpm run check
```

Expected: unit、i18n、TypeScript、Vite build、production log、first-screen boundary 全部通过。

**Step 4: 检查工作区边界**

```bash
git status --short
git diff --check
```

Expected: 无空白错误；不得提交实施前已存在的无关 `src/ecosystems/evm/config/node.ts` 修改。

**Step 5: 最终提交**

如前述任务提交已完成，只确认提交范围；若采用单提交工作流，则：

```bash
git add src/ecosystems/evm/domains/routefi/onchain/abi.ts src/ecosystems/evm/domains/handler src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts src/ecosystems/evm/features/swap/modes/routefi/routefi-mode-init.ts tests/unit contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs docs/routefi-token-route-checks.md docs/routefi-onchain-integration.md docs/plans/archive/completed/2026-07-11-w-remove-fast-mode-handler-routed-tax.md
git commit -m "fix: simulate token taxes with paired pool routes"
```

## 验收标准

- 目标代币 `0xE054017a2F0ECFa294b08a74AF319bce0b985A39` 的测税买卖均使用 V2 pool `0x8562FAEA3faa2fB9fd5a9281d3CB4f27749a73Aa`。
- 页面不再出现因 V2 买入、V3 卖出造成的 4.5%/0% 交叉结果。
- Handler 合约不改动、不部署。
- 普通交易的 RouteFi 最优路由选择不受影响。
- 不支持的协议或反向路由失败时显示 unavailable，不显示 0 税，不回退不同池。
- 周期刷新仍持续运行，单 token 失败不阻断其他 token。
- 主交易 quote、Handler 当前价和页面主体不等待测税的 hash/反向 quote 批次。
- 同一路由的周期刷新命中内存缓存，不重复调用 `hashRoute`；路由或链变化后重新计算。
- 所有定向测试、链上只读验证和 `pnpm run check` 通过。
