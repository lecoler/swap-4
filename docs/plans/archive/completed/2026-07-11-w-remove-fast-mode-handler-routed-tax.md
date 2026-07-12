# RouteFi 极速模式完整移除与 Handler 普通路线测税升级 Implementation Plan

> **部分规则已于 2026-07-12 被替代：** 本历史计划中的“买卖分别预取最优 Route，缺失时回退 Handler internal”不再是当前前端规则。当前测税仅接受单池 V2/V3 正反 Route，使用 `hashRoute + quoteRouteExactInput` 验证；准备失败返回 `unavailable`，不再内部独立选优。当前规则与执行计划见 `docs/plans/2026-07-12-handler-tax-same-pool-reverse-route.md`，历史任务与当时验证记录保留不改写。

**执行状态（2026-07-11）：已执行完成。** Task 1–10 全部完成。首个新 ABI 候选 `0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10` 因 BNB/WBNB Route 边界严格比较问题拒绝激活；修复版 `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` 已通过 EIP-55、owner、runtime、`0.002 BNB`、internal/routed 测税、owner-only 提款 `eth_call` 和价格读取门禁，并已与前端双入口 ABI 原子切换。`pnpm run check`、专项 Playwright、残留扫描和 Control Chrome 钱包 no-tx 验收通过；浏览器验收停在 TokenPocket 钱包确认阶段，未签名、未广播、未产生交易 hash。

> **For Claude:** REQUIRED SUB-SKILL: Use `executing-plans` to implement this plan task-by-task.

**Goal:** 完整移除 RouteFi“极速模式”及其冗余代码，把 Handler 测税收敛为普通固定路线，并支持“前端提供 Route 优先、Handler 内部询价兜底”两种调用方式，同时保留 owner 全额提取 BNB 的能力。

**Architecture:** RouteFi 用户交易只保留固定 Route 提交：前端先通过 QuoteEngine 找到路线，再调用 `SwapExecutor.swapExactInputWithRoute` / `swapExactOutputWithRoute`。Handler 对外提供两个语义明确的测税入口：`simulateTokenTaxesWithRoutes` 使用前端提供的买卖 Route，`simulateTokenTaxes` 在合约内部通过 QuoteEngine 获取 Route；前端在两条 Route 均完整时使用前者，否则使用后者，不增加 UI 开关。新 Handler 部署地址是 ABI 切换的硬门禁，旧地址、旧 tuple ABI 与新前端不得混用。

**Tech Stack:** Solidity 0.8.34、solc standard-json、BSC `eth_call`/state override、Preact 10、TypeScript 5.9、Viem 2、Vite 7、Vitest 4、Playwright、pnpm 11。

---

## 0. 已确认决策与范围

### 0.1 已确认需求

- “极速模式”不是隐藏入口，而是删除 UI、状态、持久化、执行分支、ABI、测试、样式、翻译和活跃文档中的全部实现。
- EIP-5792“节省 Gas”批量提交、Gas 档位、非批量真实 `estimateGas`、120% gas buffer、FST submit-only 额外 1000 bps、Exact Output 原始 `maxAmountIn` 均不属于极速模式，必须保持不变。
- Handler 测税只允许普通固定 Route，不再调用 `SwapExecutor.swapBestExactInput`。
- 前端优先传入买卖 Route；任一 Route 缺失或本地校验失败时，改调 Handler 内部询价入口；该选择不显示在 UI。
- 前端 Route 模式下，卖出数量以 Handler 实际买到的 token 余额为准。Handler 必须对前端提供的卖出 Route 调 `QuoteEngine.quoteRouteExactInput` 重新取得 `expectedSellOut`，禁止按买入预期数量线性缩放。
- `withdrawAllBNB()` 仅 owner 可调用，接收地址固定为 owner，提取 Handler 全部 BNB。

### 0.2 明确不做

- 不新增普通/内部询价模式开关。
- 不修改 FourMeme、OpenFour、Flap、Solana、Liquidity 或 EIP-5792 的业务行为。
- 不增加后端报价服务、新依赖、代理合约、owner 转移、部分提款或自定义提款接收地址。
- 不把测税失败自动重试成另一条执行路线。只有调用前发现 Route 不完整时才选内部询价；已进入模拟后发生买卖阶段失败必须如实展示不可用，避免用另一条路线掩盖税币/黑名单/反机器人行为。
- 不删除历史归档计划和外部参考文档；它们保留历史事实，但不得继续作为当前实现说明。生产源码、测试和活跃文档必须无极速模式实现残留。

## 1. 最终接口设计

### 1.1 Solidity 数据结构

`contracts/Handler.sol` 将使用两个不同请求结构，避免用空 Route、`bool` 或 enum 隐式切换：

```solidity
struct TaxSimulationRequest {
    QuoteParams buyParams;
    QuoteParams sellParams;
    uint256 buyMinOut;
    uint256 sellMinOut;
    uint256 transferBps;
    address transferProbe;
    uint8 flags;
    uint256 deadline;
}

struct RoutedTaxSimulationRequest {
    TaxSimulationRequest base;
    Route buyRoute;
    Route sellRoute;
    uint256 buyExpectedOut;
}
```

外部入口：

```solidity
function simulateTokenTaxes(TaxSimulationRequest calldata request) external payable;

function simulateTokenTaxesWithRoutes(RoutedTaxSimulationRequest calldata request) external payable;
```

两者最终仍通过现有 `TaxSimulationResult` custom error 返回临时执行结果，保持 `eth_call`/`aggregate3Value` 解码模型，不发送真实测税交易。

### 1.2 两条测税路径

内部询价路径：

1. 用实际样本 BNB 数量更新 `buyParams.amountIn`。
2. `quoteBestExactInput(buyParams, 100 bps)` 获取买入 Route 和 `expectedBuyOut`。
3. `swapExactInputWithRoute` 完成模拟买入。
4. 读取 Handler 实际收到的 token 数量。
5. 更新 `sellParams.amountIn`，再执行 `quoteBestExactInput` 获取卖出 Route 和 `expectedSellOut`。
6. `swapExactInputWithRoute` 完成模拟卖出。

前端 Route 路径：

1. 校验 `buyExpectedOut > 0`，且买卖 Route 非空、腿数不超过 `MAX_ROUTE_LEGS`、首尾 token 与 params 一致、相邻 leg 连续。
2. 使用 `buyExpectedOut` 作为买税基准，按 `buyRoute` 模拟买入。
3. 读取实际收到的 token 数量。
4. 用实际数量和 `sellRoute` 调 `quoteRouteExactInput`，取得准确 `expectedSellOut`。
5. 按同一 `sellRoute` 模拟卖出。

固定路线 feeMode：

```text
base -> token: FROM_INPUT = 0
token -> base: FROM_OUTPUT = 1
```

Handler 不静默改写 feeMode；前端构造器统一通过 `inferOnchainFeeMode(chainId, tokenIn, tokenOut)` 生成。

### 1.3 前端自动选择

为每个待测 token 保存：

```ts
interface HandlerPreparedTaxRoutes {
  buyQuote: RouteFiOnchainQuoteResult;
  sellQuote?: RouteFiOnchainQuoteResult;
}
```

- `buyQuote.ok && buyQuote.amountOut > 0 && sellQuote.ok`、两条 Route 均通过本地结构校验：编码 `simulateTokenTaxesWithRoutes`。
- 其他情况：编码 `simulateTokenTaxes`，由 Handler 内部询价。
- 同一次 `valueMulticall` 中，不同 token 可以分别选择不同入口。
- routed 调用已经开始后若返回阶段失败，不再二次调用 internal；只按 `statusBits/failedStage` 展示。

## 2. 预计开发周期与门禁

| 周期 | 工作内容 | 预计投入 | 完成门禁 |
| --- | --- | ---: | --- |
| 第 1 天 | 合约 ABI 失败测试、双普通路线 mock、提款回归 | 1 天 | 新测试先失败且原因与旧 `useFastSwap` 结构一致 |
| 第 2 天 | Handler 双入口实现、Route 校验、solc/state override 验证 | 1 天 | 编译、内部询价、前端 Route、提款向量全部通过；runtime < 24,576 bytes |
| 第 3 天 | 极速模式 UI/状态/ABI/执行上下文完整删除 | 1 天 | `src/tests/e2e/contracts` 无极速模式提交实现残留，固定路线回归通过 |
| 第 4 天 | Handler 前端双 ABI、买卖 Route 预取、自动选择与测税测试 | 1 天 | mock 下 routed/internal 混合批次、feeMode 和失败阶段语义通过 |
| 部署门禁 | 由用户部署并提供地址、交易 hash、owner | 外部等待 | 地址有 code，owner 正确，余额不少于 0.001 BNB，部署版只读验证通过 |
| 第 5 天 | 地址原子切换、BSC/Chrome no-tx 验收、全量检查和文档 | 0.5–1 天 | `pnpm run check`、专项 E2E、合约验证、残留扫描全部通过 |

预计净开发量为 **4.5–5 个工程日**，不包含等待部署、RPC 限流或钱包人工确认时间。部署门禁前可以完成代码和 mock 验证，但不能宣称前端 Handler 新 ABI已上线可用。

### 执行前置

1. 从当前已验证基线新建 `feat/remove-routefi-fast-mode-handler-routed-tax` 分支。
2. 运行 `$env:PLAN_BASELINE_COMMIT = git rev-parse HEAD` 记录执行前 commit hash，供最终范围检查使用。
3. 确认工作区除用户提供的 `docs/routefi_v1_modeb_integration_guide.html` 外干净；该未跟踪参考文件不得被顺手加入任何实现提交。
4. Task 4–7 的中间提交不可单独发布或合并到生产分支；只有新 Handler 部署门禁通过并完成 Task 9 地址原子切换后，整条分支才具备发布资格。

---

### Task 1: 锁定 Handler 双普通路线 ABI 的失败测试

**Files:**

- Rename: `contracts/scripts/validate-handler-tax-modes-and-withdraw.mjs` → `contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs`
- Modify: `package.json`
- Modify: `docs/project-rules.md`
- Test: `contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs`

**Step 1: 先固定项目长期边界**

在 `docs/project-rules.md` 写明：RouteFi 用户交易只允许 fixed-route submit；`quoteBest*` 只承担路线发现，不得重新作为 `swapBest*` 提交入口。该规则必须先于合约和前端实现修改落盘。

**Step 2: 修改 ABI 断言**

验证脚本必须断言：

```js
assert(findAbiItem(abi, 'function', 'simulateTokenTaxes'));
assert(findAbiItem(abi, 'function', 'simulateTokenTaxesWithRoutes'));
const removedField = ['use', 'Fast', 'Swap'].join('');
assert(!simulateInternal.inputs[0].components.some((item) => item.name === removedField));
const removedSelector = ['swap', 'Best', 'Exact', 'Input'].join('');
assert(!source.includes(removedSelector));
```

同时校验 routed request 包含 `base / buyRoute / sellRoute / buyExpectedOut`，base request 不含 `buyExpectedOut / sellExpectedOut / useFastSwap`。

**Step 3: 将互斥 mock 改成普通路线 mock**

- `MockInternalQuoteEngine`：只允许 `quoteBestExactInput`，拒绝 `quoteRouteExactInput`。
- `MockProvidedRouteQuoteEngine`：只允许 `quoteRouteExactInput`，拒绝 `quoteBestExactInput`。
- `MockFixedSwapExecutor`：只实现并接受 `swapExactInputWithRoute`；不提供 `swapBestExactInput`。
- supplied route 使用独立 route hash，确保测试不是误用了 internal quote 返回路线。

**Step 4: 增加运行向量**

- internal：买卖两阶段成功，`statusBits` 含 BUY/SELL。
- routed：买入不调 best quote；卖出必须用实际 token 余额调用 `quoteRouteExactInput`。
- routed 启用 transfer stage 后，mock 必须断言卖出 quote 的 `amountIn` 等于转账探针扣除后的真实 Handler token 余额，而不是前端 buy quote 的预期数量。
- routed 缺失买 Route、缺失卖 Route、token 首尾不符、leg 不连续：命中 `InvalidTaxRoute(uint8 stage)`，并证明未调用 SwapExecutor。
- buy/transfer/sell 某阶段失败：仍由 `TaxSimulationResult` 返回，不被自动改走 internal。
- owner 提款成功、非 owner、零余额、owner 拒收全部保留。

**Step 5: 添加标准命令**

`package.json` 新增：

```json
"validate:handler-tax": "node contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs"
```

脚本同时支持可选环境变量 `TAX_HANDLER_ADDRESS` 和 `EXPECTED_HANDLER_OWNER`：未设置时执行本地编译 + state override；设置时对已部署地址执行不广播的 BSC `eth_call` 验证，为 Task 8 提供同一套可重复门禁。

**Step 6: 运行失败测试**

Run: `pnpm run validate:handler-tax`

Expected: FAIL，明确指出 `simulateTokenTaxesWithRoutes` 缺失或旧 `useFastSwap/swapBestExactInput` 仍存在；不能因 RPC 不可用而误报通过。

**Step 7: Commit**

```powershell
git add package.json docs/project-rules.md contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs contracts/scripts/validate-handler-tax-modes-and-withdraw.mjs
git commit -m "test(handler): define ordinary routed tax simulation"
```

### Task 2: 实现 Handler 两种普通固定路线测税

**Files:**

- Modify: `contracts/Handler.sol`
- Test: `contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs`

**Step 1: 删除极速模式合约成员**

删除：

```solidity
bool useFastSwap;
SWAP_BEST_EXACT_INPUT_SELECTOR;
_callSwapBestExactInput(...);
_callSwapExactInput(bool useFastSwap, ...);
```

保留 QuoteEngine 的 `quoteBestExactInput`，因为它用于普通路线发现，不属于极速提交。

**Step 2: 增加双请求结构与 selector**

新增 `TaxSimulationRequest`、`RoutedTaxSimulationRequest` 以及：

```solidity
bytes4 private constant QUOTE_ROUTE_EXACT_INPUT_SELECTOR = bytes4(
    keccak256(
        "quoteRouteExactInput((address,address,uint256,uint256,uint8),((uint8,bytes32,address,address,address,address,uint24,bytes,uint8)[],uint8,bytes32),uint16)"
    )
);
```

**Step 3: 抽取共享模拟核心**

共享核心只负责样本资金、买/转/卖阶段和最终 `TaxSimulationResult`；Route 的取得由 internal/routed strategy 提供。不得复制两套税率状态机。

建议内部形态：

```solidity
struct TaxExecutionPlan {
    bool routed;
    Route buyRoute;
    Route sellRoute;
    uint256 buyExpectedOut;
}
```

该结构只存在合约内部，不进入外部 ABI。

**Step 4: 实现 internal quote**

- 买入前 `quoteBestExactInput`，使用返回的 `route` 和 `amountOut`。
- 卖出前用实际余额更新 `sellParams.amountIn` 后再次 `quoteBestExactInput`。
- quote `ok=false`、空 Route、Route 超限均按对应 BUY/SELL stage 失败。

**Step 5: 实现 provided Route**

- 买入使用前端 `buyExpectedOut` 和 `buyRoute`。
- 卖出使用实际余额，通过 `quoteRouteExactInput` 校准该 Route 的预期输出。
- `quoteRouteExactInput` 返回 Route 只用于校验/预期值；最终 swap 必须仍使用调用方提供的 `sellRoute`，避免询价结果偷偷替换路线。

**Step 6: 实现 Route 校验**

至少检查：

```text
legs.length > 0
legs.length <= MAX_ROUTE_LEGS
first.tokenIn == params.tokenIn
last.tokenOut == params.tokenOut
legs[i].tokenOut == legs[i + 1].tokenIn
poolHopCount > 0
```

校验失败必须有可测试的 stage/error，不能触发任意外部 swap。

统一使用：

```solidity
error InvalidTaxRoute(uint8 stage);
```

该错误表示调用参数无效，不是 token 税率结果；前端正常路径应在调用前完成同口径校验并选择 internal。若链上仍返回该错误，本次显示测税不可用，不在模拟结束后自动换路线重试。

**Step 7: 运行合约验证**

Run: `pnpm run validate:handler-tax`

Expected: PASS，输出 internal route、provided route、route validation 和 withdrawal 各向量成功。

Run: `pnpm run validate:handler-price`

Expected: PASS；若外部 BSC RPC 暂时不可用，记录为外部阻塞，不得用源码扫描替代链上兼容验证。

**Step 8: 检查字节码限制**

验证脚本输出 creation/runtime bytecode；runtime 必须 `< 24_576 bytes`。若超限，只做共享函数/错误路径收敛，不删除安全校验。

**Step 9: Commit**

```powershell
git add contracts/Handler.sol contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs
git commit -m "feat(handler): support ordinary routed tax simulation"
```

### Task 3: 更新合约部署文档并建立部署门禁

> 归档补记（2026-07-12）：本任务执行时曾更新 `docs/plans/2026-07-10-handler-tax-mode-and-bnb-withdraw-design.md` 以标记旧方案失效；主计划完成后，该临时设计稿已删除。下方路径与命令仅保留为当时的执行记录。

**Files:**

- Modify: `contracts/README.md`
- Modify: `docs/plans/2026-07-10-handler-tax-mode-and-bnb-withdraw-design.md`

**Step 1: 将旧设计标记为已被本计划取代**

旧设计不得继续指导部署。保留历史内容，但在文件顶部写明由本计划替代，`useFastSwap` 版本不得部署。

**Step 2: 记录新部署要求**

- Solidity `0.8.34`、optimizer runs 200、viaIR。
- constructor 无参数，owner 是部署交易 `msg.sender`。
- 推荐受控 EOA/可接收 BNB 的多签直接部署；若经工厂部署，必须确认工厂能调用提款。
- 部署后预充值不少于 `0.001 BNB`，建议 `0.002 BNB` 保留运维余量。
- 部署前后不得把旧地址与新 tuple ABI 混用。

**Step 3: Commit**

```powershell
git add contracts/README.md docs/plans/2026-07-10-handler-tax-mode-and-bnb-withdraw-design.md
git commit -m "docs(handler): define routed tax deployment gate"
```

### Task 4: 先删除极速模式共享 UI 表面

**Files:**

- Modify: `src/ecosystems/evm/components/SwapSettingsDialog.tsx`
- Modify: `src/shared/components/swap/SwapSettingsDialogView.tsx`
- Modify: `src/styles/dialog-extras.css`
- Modify: `src/shared/i18n/locales/zh-CN-app.ts`
- Modify: `src/shared/i18n/locales/zh-TW-app.ts`
- Modify: `tests/unit/shared-settings-ui.test.tsx`
- Modify: `tests/unit/swap-settings-dialog.test.tsx`
- Modify: `tests/unit/swap-page.test.tsx`
- Modify: `e2e/solana-swap.spec.ts`

**Step 1: 先改测试表达最终 UI**

- Settings 只断言滑点、主题、Gas 档位和节省 Gas。
- 删除“极速模式存在于 EVM / 不存在于 Solana”的测试；功能被全局删除后，这类负向文案断言本身也是残留。
- SwapPage 设置交互不再切换执行模式或触发报价重建。

**Step 2: 运行 UI 专项测试确认失败**

Run:

```powershell
pnpm exec vitest run tests/unit/shared-settings-ui.test.tsx tests/unit/swap-settings-dialog.test.tsx tests/unit/swap-page.test.tsx
```

Expected: FAIL，原因是组件仍暴露 `fastModeSetting/fastSwapEnabled/onFastSwapChange`。

**Step 3: 删除 UI 实现**

- 删除共享 view 的 `fastModeSetting` prop、checked state 和整块 JSX。
- 删除 EVM wrapper 的 `fastSwapEnabled/onFastSwapChange` props。
- 从 SwapPage 删除向弹层传递的 fast props 和 `updateFastSwapEnabled`；此任务暂时保留内部 execution state，等 Task 5 与提交分支一起原子删除，避免中间 commit 出现悬空 import。
- 删除 `.fast-swap-setting/.fast-swap-title/.fast-swap-help` CSS。
- 删除中简/中繁的三项 Fast mode 翻译。

**Step 4: 运行专项测试**

Run: 同 Step 2。

Expected: PASS。

**Step 5: Commit**

```powershell
git add src tests/unit e2e/solana-swap.spec.ts
git commit -m "refactor(settings): remove RouteFi fast mode"
```

### Task 5: 将 RouteFi 报价与提交管线收敛为固定路线并删除持久化

**Files:**

- Modify: `src/ecosystems/evm/domains/routefi/onchain/abi.ts`
- Modify: `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts`
- Delete: `src/ecosystems/evm/domains/wallet/fast-swap-settings.ts`
- Delete: `src/ecosystems/evm/domains/wallet/use-fast-swap-settings.ts`
- Modify: `src/ecosystems/evm/features/swap/core/quote-mode.ts`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Modify: `src/ecosystems/evm/features/swap/page/swap-final-quote-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/use-swap-refresh-effect.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-page-types.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-async-context.ts`
- Modify: `src/ecosystems/evm/domains/routefi/onchain/submit-tracking.ts`
- Test: `tests/unit/routefi-onchain-final-quote.test.ts`
- Test: `tests/unit/swap-submit-runtime.test.ts`
- Test: `tests/unit/swap-machine.test.ts`
- Test: `tests/unit/routefi-submit-tracking.test.ts`
- Test: `tests/unit/use-routefi-submit-tracking.test.tsx`
- Test: `tests/unit/routefi-mode-init.test.ts`
- Delete: `tests/unit/fast-swap-settings.test.ts`
- Delete: `tests/unit/use-fast-swap-settings.test.tsx`
- Test: `e2e/swap-exact-input.spec.ts`

**Step 1: 先改 final quote 测试**

- Exact Input 永远解码为 `swapExactInputWithRoute` 并包含 fresh quote Route。
- Exact Output 保持 `swapExactOutputWithRoute`。
- 删除所有 `executionMode: fast-swap` 样例。
- 保留 FST haircut、Exact Output `maxAmountIn`、allowance 和 native value 断言。

**Step 2: 运行失败测试**

Run:

```powershell
pnpm exec vitest run tests/unit/routefi-onchain-final-quote.test.ts tests/unit/swap-submit-runtime.test.ts tests/unit/routefi-submit-tracking.test.ts tests/unit/swap-machine.test.ts
```

Expected: FAIL，因为 `RouteFiExecutionMode` 和 fast branch 尚存在。

**Step 3: 删除 SwapExecutor Mode B ABI**

从 `SWAP_EXECUTOR_ABI` 删除 `swapBestExactInput` 和未使用的 `swapBestExactOutput`；保留两种 `*WithRoute` 方法。

**Step 4: 简化 final quote**

- 删除 `RouteFiExecutionMode` 类型和 `executionMode` option。
- Exact Input 无条件编码 `swapExactInputWithRoute`。
- `finalQuoteId` 保持稳定前缀 `onchain-fixed-route-`，避免无意义改变 pending/trade record 关联。

**Step 5: 删除全链路 mode threading**

从 SwapPage、selection、refresh、submit、final quote runtime、async context、pending submission context 和 hook dependency 中删除 `routeFiExecutionMode`。

同时删除 fast settings storage/hook 及其专属测试。不增加旧 localStorage key 清理器；`w.routefiFastSwap.v1` 旧值保持无引用、自然失效，避免为已删除功能留下迁移代码。

旧 pending JSON 即便多出该字段也可被结构化读取，但新类型、新写入和运行逻辑不再引用它；不要写专门兼容分支。

**Step 6: 恢复方向性 feeMode**

- 删除 `resolveRouteFiQuoteFeeMode(executionMode, quoteSide)`。
- 所有 RouteFi seed、轮询和提交前 fresh quote 均调用：

```ts
inferOnchainFeeMode(chainId, tokenIn.address, tokenOut.address)
```

- quote side 只决定 Exact Input/Output，不再决定极速覆盖。

**Step 7: 保持 Gas 行为**

- 非批量 swap/approve：钱包 provider `eth_call` → `estimateGas` → `ceil(estimate * 120 / 100)`，并冻结设置档位 gasPrice。
- EIP-5792 原子批量：不注入单 call gas/gasLimit/gasPrice，由钱包管理整批 gas。
- 测试必须继续覆盖两条路径，不能因删除 fast case 而删掉 gas 门禁。

**Step 8: 更新 E2E**

`e2e/swap-exact-input.spec.ts` 删除开关操作，断言最终函数为 `swapExactInputWithRoute`、Route 非空、feeMode 符合方向、非批量 gas 为真实估算的 120%。

**Step 9: 运行测试**

Run: 同 Step 2，再运行 `pnpm exec playwright test e2e/swap-exact-input.spec.ts --project=chromium`。

Expected: PASS。

**Step 10: Commit**

```powershell
git add src/ecosystems/evm tests/unit e2e/swap-exact-input.spec.ts
git commit -m "refactor(routefi): keep fixed-route execution only"
```

### Task 6: 准备 Handler 买卖 Route，保留内部询价兜底

**Files:**

- Rename: `src/ecosystems/evm/domains/handler/handler-tax-expected-out.ts` → `src/ecosystems/evm/domains/handler/handler-tax-quotes.ts`
- Modify: `src/ecosystems/evm/domains/handler/handler-types.ts`
- Modify: `src/ecosystems/evm/domains/handler/handler-tax.ts`
- Modify: `src/ecosystems/evm/features/swap/modes/routefi/routefi-mode-init.ts`
- Modify: `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Modify: `src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect.ts`
- Modify: `src/ecosystems/evm/features/swap/page/use-handler-tax-effect.ts`
- Modify: `src/ecosystems/evm/features/swap/page/handler-tax-runtime.ts`
- Test: `tests/unit/routefi-mode-init.test.ts`
- Test: `tests/unit/use-handler-tax-effect.test.tsx`
- Test: `tests/unit/handler-tax.test.ts`
- Test: `tests/unit/swap-page.test.tsx`

**Step 1: 定义前端 prepared routes 类型**

```ts
export interface HandlerPreparedTaxRoutes {
  buyQuote: RouteFiOnchainQuoteResult;
  sellQuote?: RouteFiOnchainQuoteResult;
}
```

状态从 `selectionTaxExpectedOutByToken` 改为 `selectionTaxRoutesByToken`；ready key 只有在 follow-up sell route 预取结束后才写入。

**Step 2: 先写失败测试**

- buy quote 使用 `feeMode=FROM_INPUT(0)`。
- sell quote 使用 `feeMode=FROM_OUTPUT(1)`，amountIn 等于 buy quote 的 `amountOut`。
- 两条 quote 成功时保存完整 Route，而不只是 bigint expectedOut。
- sell quote 缺失时仍将 token 标为 ready，使后续选择 internal，不得永久 loading。
- token selection 变化时旧 prepared routes 不得写回新状态。

**Step 3: 扩展 init 后续读取**

第一轮 `routefi:init` 继续聚合 seed quote、Handler pool 信息和各 token 买入 quote。取得 buy quote 后，为所有成功 token 构造一次 follow-up aggregate3，批量读取卖出 quote。

性能边界：follow-up 只在 selection/idle 初始化发生一次，不加入 1500ms `swap-refresh`，不为用户输入金额重复执行。

为保证本任务 commit 可独立通过类型检查，`simulateHandlerTokenTaxes` 先从 prepared buy quote 读取 `amountOut` 并继续编码当前旧 Handler 请求；prepared sell Route 在 Task 7 切换双入口 ABI 时才参与 calldata。该中间提交仍属于不可发布分支，不允许部署。

**Step 4: 实现本地 Route 完整性判断**

前端判断与 Handler 保持同口径：非空、腿数上限、首尾 token、相邻 leg 连续。该判断只选择 ABI 入口，不替代合约验证。

**Step 5: 运行专项测试**

Run:

```powershell
pnpm exec vitest run tests/unit/routefi-mode-init.test.ts tests/unit/use-handler-tax-effect.test.tsx tests/unit/handler-tax.test.ts tests/unit/swap-page.test.tsx
```

Expected: PASS，并证明新增 sell quote 不进入高频刷新。

**Step 6: Commit**

```powershell
git add src/ecosystems/evm tests/unit
git commit -m "feat(handler): prepare buy and sell tax routes"
```

### Task 7: 接入 Handler 双入口 ABI 和自动选择

**Files:**

- Modify: `src/ecosystems/evm/domains/handler/handler-tax-abi.ts`
- Modify: `src/ecosystems/evm/domains/handler/handler-types.ts`
- Modify: `src/ecosystems/evm/domains/handler/handler-tax.ts`
- Modify: `src/ecosystems/evm/features/swap/page/handler-tax-runtime.ts`
- Test: `tests/unit/handler-tax.test.ts`
- Test: `tests/unit/use-handler-tax-effect.test.tsx`

**Step 1: 先写 ABI/策略失败测试**

覆盖：

- 两条有效 Route → `simulateTokenTaxesWithRoutes`。
- buy 或 sell Route 缺失/无效 → `simulateTokenTaxes`。
- buy quote `amountOut == 0` → `simulateTokenTaxes`。
- 同一 batch 中一个 token routed、另一个 token internal。
- routed request 的 `buyExpectedOut` 使用 buy quote `amountOut`，不是 `amountOutMin`。
- buy params feeMode 0、sell params feeMode 1。
- provided 调用阶段失败不触发第二次 internal call。
- 两个函数返回的 `TaxSimulationResult` 共用相同解码与 statusBits 过滤。

**Step 2: 运行失败测试**

Run: `pnpm exec vitest run tests/unit/handler-tax.test.ts tests/unit/use-handler-tax-effect.test.tsx`

Expected: FAIL，原因是 ABI 仍只有旧请求结构。

**Step 3: 更新 ABI 与类型**

- 增加 Route/Leg components。
- `simulateTokenTaxes` 使用 base request。
- 新增 `simulateTokenTaxesWithRoutes` 使用 routed request。
- 删除 `sellExpectedOut` 和任何 `useFastSwap` 类型。

**Step 4: 编码混合 batch**

`simulateHandlerTokenTaxes` 不再因缺少 buy expectedOut 跳过 token；它为每个 token独立构造 routed 或 internal calldata，再统一交给 `valueMulticall`。

开发日志增加非敏感汇总：

```text
routedCount
internalCount
fallbackReasonCounts
```

不得打印完整 adapterData、raw calldata 或 RPC error data。

**Step 5: 运行测试**

Run: 同 Step 2。

Expected: PASS。

**Step 6: Commit**

```powershell
git add src/ecosystems/evm/domains/handler src/ecosystems/evm/features/swap/page tests/unit
git commit -m "feat(handler): select routed or internal tax simulation"
```

### Task 8: 新 Handler 部署硬门禁

**Files:**

- No frontend source modification before the gate passes.
- Verify: `contracts/Handler.sol`
- Verify: `contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs`
- Verify: `contracts/scripts/validate-routefi-price-handler.mjs`

**Step 1: 用户提供部署信息**

必须取得：

```text
new Handler address
deployment transaction hash
expected owner address
funding transaction / current BNB balance
```

缺少任一关键项时停止地址切换，不猜测地址。

**Step 2: 校验地址与 runtime**

- 地址通过 EIP-55/getAddress。
- BSC `eth_getCode` 非空。
- `owner()` 等于 expected owner。
- 余额 `>= 0.001 BNB`。
- ABI 中存在双测税入口和 `withdrawAllBNB()`。

**Step 3: 验证真实部署合约**

Run:

```powershell
$env:TAX_HANDLER_ADDRESS=$env:NEW_HANDLER_ADDRESS
$env:EXPECTED_HANDLER_OWNER=$env:NEW_HANDLER_OWNER
pnpm run validate:handler-tax
$env:PRICE_HANDLER_ADDRESS=$env:NEW_HANDLER_ADDRESS
pnpm run validate:handler-price
```

Expected: deployed Handler internal/routed tax、owner/withdraw eth_call 与 price check 全部 PASS。

补充只读 `eth_call`：

- internal tax 对选定样本能解出 `TaxSimulationResult`。
- routed tax 对选定样本能解出 `TaxSimulationResult`。
- 非 owner 调 `withdrawAllBNB` 返回 `Unauthorized`。
- owner 使用 `eth_call` 模拟提款成功但不广播交易，确认余额未改变。

**Step 4: 门禁结论**

只有上述全部通过，才允许 Task 9 修改 `BSC_HANDLER_ADDRESS`。任何失败都保留旧地址和旧前端发布版本，不做半切换。

### Task 9: 原子切换 Handler 地址并做前端链上验收

**Files:**

- Modify: `src/ecosystems/evm/domains/handler/handler-config.ts`
- Modify: `contracts/README.md`
- Modify: `docs/project-status.md`
- Test: `tests/unit/handler-tax.test.ts`
- Test: `e2e/swap-exact-input.spec.ts`

**Step 1: 更新唯一地址来源**

只在 `handler-config.ts` 更新经 Task 8 验证的 checksum 地址；同步 contracts README 的部署记录、owner、交易 hash、runtime bytes 和充值余额。

**Step 2: 运行完整单元/构建门禁**

Run: `pnpm run check`

Expected:

- Vitest 全部通过。
- i18n key check 通过。
- TypeScript/Vite production build 通过。
- dev event log 不进入 production。
- first-screen runtime strict 通过。

**Step 3: Control Chrome no-tx 验收**

使用用户已连接钱包标签页：

- 设置弹层中不存在极速模式；节省 Gas 和 Gas 档位仍存在。
- 普通 RouteFi quote、详情和测税显示正常。
- routed quote 完整时 dev log 汇总显示 routed；人为制造/使用 mock 缺 Route 时显示 internal。
- 点击提交只观察 fresh quote、gas 预估和一次钱包确认；不签名、不广播、不产生 hash。
- EIP-5792 钱包支持路径仍不注入 per-call gas。

**Step 4: Commit**

```powershell
git add src/ecosystems/evm/domains/handler/handler-config.ts contracts/README.md docs/project-status.md
git commit -m "feat(handler): activate routed tax simulation contract"
```

### Task 10: 活跃文档、残留扫描与最终回归

**Files:**

- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/plans/2026-07-11-w-remove-fast-mode-handler-routed-tax.md`

**Step 1: 更新活跃文档**

- 删除 Mode B、极速设置、极速 feeMode 和 fast gas 描述。
- 明确 RouteFi submit 永远固定 Route。
- 记录 Handler routed/internal 自动选择、卖出 route 按实际余额重新 quote、提款方式和部署地址。
- 历史归档保留，但 plans index 将旧极速计划标注为“历史功能，已由本计划完整移除”。

**Step 2: 执行生产源码残留扫描**

Run:

```powershell
rg -n "fast-swap|fastSwap|useFastSwap|RouteFiExecutionMode|swapBestExactInput|swapBestExactOutput|w\.routefiFastSwap|Fast mode|极速模式" src tests e2e contracts/Handler.sol contracts/scripts
```

Expected: 无匹配。若合约测试说明确需描述被禁止 selector，改用 selector hash/分段字符串生成，避免把已删除能力重新带入维护代码。

活跃文档扫描：

```powershell
rg -n "极速模式|Mode B|swapBestExact" docs/project-rules.md docs/project-status.md docs/frontend-reuse-guide.md docs/routefi-onchain-integration.md contracts/README.md
```

Expected: 只允许明确写着“已移除/禁止恢复”的边界说明，不得描述为当前可用功能。

**Step 3: 最终验证**

Run:

```powershell
pnpm run validate:handler-tax
pnpm run validate:handler-price
pnpm run check
pnpm exec playwright test e2e/swap-exact-input.spec.ts --project=chromium
git diff --check
```

Expected: 全部 exit 0。外部 RPC 失败必须单列，不得把其余测试通过表述为链上验证通过。

**Step 4: 检查范围**

Run: `git diff --name-only "$env:PLAN_BASELINE_COMMIT..HEAD"`

Expected: 仅本计划列出的 RouteFi、Handler、共享设置、测试和文档文件；Four/OpenFour/Flap/Solana/Liquidity 核心代码无业务改动。

**Step 5: 更新计划状态并提交**

把本文件状态更新为“已执行”，在 `docs/plans/README.md` 移入完成区。

```powershell
git add docs
git commit -m "docs(routefi): record fixed-route Handler upgrade"
```

---

## 3. 计划审查结果与已修复隐患

| 隐患 | 原计划风险 | 本计划修复 |
| --- | --- | --- |
| 卖税基准失真 | 前端按预期买入量预报卖出，但买税和 transfer probe 会改变实际卖出余额 | Handler 按 transfer 后实际余额对 supplied sell Route 调 `quoteRouteExactInput` |
| 自动兜底掩盖税币行为 | provided swap 失败后再 internal，可能换路线后成功 | 仅调用前 Route 不完整时选 internal；模拟阶段失败不重试 |
| 旧地址/新 ABI 混用 | tuple selector 改变会让全部测税失效 | Task 8 设部署硬门禁，地址与 ABI 最后原子切换 |
| “隐藏入口”但代码残留 | UI 消失，storage、mode threading、ABI 仍存在 | 删除文件、类型、CSS、翻译、ABI、Handler selector并做 rg 零匹配扫描 |
| feeMode 延续极速口径 | 当前测税买卖均使用 `feeMode=1` | base→token 固定 0，token→base 固定 1，并复用 `inferOnchainFeeMode` |
| Route 与 params 不一致 | supplied Route 可指向其他 token 或断裂 legs | 前端预校验 + Handler 强校验；失败前不得外调 swap |
| 原生 Route 边界误判 | QuoteEngine 的 BNB Route 使用 WBNB 作为首尾边界，而 params 使用 `ZERO_ADDRESS` | Route 首尾校验将 `ZERO_ADDRESS` 与 WBNB 归一化后比较；相邻 leg 连续性仍保持严格比较 |
| sell quote 偷换路线 | `quoteRouteExactInput` 返回内容被误用于替换 supplied route | 只使用其 expected amount；swap 固定使用原 supplied sell Route |
| 额外 RPC 进入高频轮询 | sell route 预取可能每 1.5 秒执行 | 只在 selection idle/init 后执行一次 follow-up aggregate3 |
| 缺 sell Route 永久 loading | ready key 等待所有 route 成功 | follow-up 完成即 ready；单 token 缺失时选择 internal |
| EIP-5792/Gas 被连带修改 | 删除 fast branch 时误删 gas 预检 | 保留专项测试：非批量 estimate×120%，batch wallet-managed gas |
| 旧 pending context | 删除 mode 字段后旧记录无法恢复 | parser 容忍额外 JSON 字段，新写入不再带 mode，不留兼容分支 |
| 提款 owner 错误 | 工厂部署导致 owner 是工厂且无法收款 | 部署门禁验证 owner 与接收能力；提款 recipient 不可由调用者指定 |
| 合约体积超限 | 双入口和 Route 校验增加 runtime | 验证脚本强制报告并检查 EIP-170 24,576 bytes 上限 |
| 验证脚本 gas 假阴性 | 给复杂 QuoteEngine 调用人为限制 `30,000,000` gas 会在完成 Route 返回前失败 | deployed/live state-override 验证不传固定 gas，交由 RPC 按调用执行；结果仍只通过 `eth_call` 获取 |
| 测税真实发送 | payable 方法可能被误当交易调用 | 前端只使用 `eth_call/aggregate3Value`，合约最终统一 revert result |
| 历史文档误导 | 已完成的极速计划仍显示为当前能力 | 活跃文档清理，plans index 明确标注历史功能已移除 |

## 4. 最终验收清单

- [x] 设置弹层、localStorage、i18n、CSS、源码和 production bundle 中没有极速模式实现。
- [x] RouteFi Exact Input/Output 均使用固定 Route 提交。
- [x] 非批量 RouteFi gas 仍为真实估算 120%，EIP-5792 仍由钱包管理整批 gas。
- [x] Handler 源码不存在 `useFastSwap` 或 `swapBestExactInput`。
- [x] Handler internal 与 supplied Route 两个入口均通过 EVM state override。
- [x] supplied sell Route 的 expected out 基于实际买入余额重新计算。
- [x] Handler 将 Route 边界的原生 `ZERO_ADDRESS` 与 WBNB 视为同一资产，并使用真实 RouteFi state override 回归买卖路径。
- [x] 前端可在同一 batch 中对不同 token 自动选择 routed/internal。
- [x] 买入 feeMode=0，卖出 feeMode=1。
- [x] 失败阶段不会被算成 100% 税，也不会自动换路线掩盖。
- [x] `withdrawAllBNB` owner-only、全额、固定 recipient、零余额和拒收错误均验证。
- [x] 修复版新地址、owner、code、余额、部署交易与充值交易已记录并验证；链上可执行 runtime 与当前源码编译结果一致。
- [x] 部署前 `pnpm run check`、本地/state override 合约验证、专项 Playwright、残留扫描与 `git diff --check` 全部通过。
- [x] 新地址激活后的 deployed contract 验证和 Control Chrome 钱包 no-tx 验收通过；钱包确认未签名或广播。
