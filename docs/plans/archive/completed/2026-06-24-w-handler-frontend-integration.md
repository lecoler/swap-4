# W Handler Frontend Integration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将已部署的 BSC `Handler` 合约 `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1` 接入当前 Swap 前端：替换 Swap 交易页现有第三方 USD 现价 API，替换本地 FourMeme / OpenFour / Flap 池子类型判断，新增 tax 检测并展示在交易详情里，同时尽量用批量调用减少 RPC 请求。

**Architecture:** 新增 `src/handler/` 模块作为前端唯一 Handler 适配层：包含合约地址、ABI、BSC public client、池子类型检测、价格查询、测税模拟和缓存。Swap 页面不直接拼 Handler calldata，而是通过 typed service/hook 获取 `poolKind`、`usdPriceX18`、`taxSimulation`。普通兑换交易仍走现有 RouteFi `QuoteSource` 和 `SwapExecutor`，Handler 只作为展示、检测和辅助数据来源。

**Tech Stack:** Preact + TypeScript + viem `publicClient.call` / `publicClient.multicall` + BSC Multicall3 + Vitest。按 Context7 viem 文档口径，独立 `view` 调用优先用 `publicClient.multicall({ allowFailure: true })`；Handler 的 `getTokenPrices` 与 `simulateTokenTaxes` 是供 `eth_call/staticCall` 使用的 nonpayable 入口，不能通过 Multicall3 的 `staticcall` 直接包进去。

**Superseded Note (2026-06-26):** 后续 `docs/plans/archive/completed/2026-06-25-w-swap-refresh-performance.md` 已实测并接入普通 Multicall3 `aggregate3`：Handler `getTokenPrices` 可作为 `eth_call` item 进入 `queueReadMulticall`；`simulateTokenTaxes` 仍走专用 `aggregate3Value` 并从失败 item 的 `returnData` 解码 tax 结果。

---

## 当前 docs 依据

- `docs/project-status.md`：当前项目仍有“USD 现价轮询，失败静默；GeckoTerminal 429 退避”，并记录 Handler 已部署但尚未接入前端。
- `docs/frontend-reuse-guide.md`：现有 `useTokenPricePolling` 使用 GeckoTerminal；FourMeme / OpenFour / Flap 通过本地 `resolveInternalPool`、`resolveInternalPairCorrection` 做内盘识别和募集币校正。
- `contracts/README.md`：`getTokenPrices` 必须用 `eth_call/client.call` 读取，`simulateTokenTaxes` 必须用 `eth_call/staticCall` 模拟，测税样本额固定 `0.001 BNB`，`buyMinOut` / `sellMinOut` 建议传 `1`。
- `docs/plans/archive/completed/2026-06-23-w-routefi-price-handler-contract.md`：Handler 已完成部署与方法级验证，前端应复用该合约作为 BSC-only 辅助数据源。

---

## 关键接入原则

> 2026-06-25 更新：前端 token metadata 不再读取或缓存 `owner()`；FourMeme / Flap 的 owner 类型判断已完全交给 Handler `detectTokenPoolTypes`。Handler 命中后，前端只保留 `_tokenInfos`、OpenFour `tokens()` / `tokenPhase()`、Flap `getTokenV7` 等募集币校正读取。

1. **价格替换范围**
   - Swap 交易详情和 token 当前 USD 价格改为 Handler `getTokenPrices`。
   - GeckoTerminal 不再用于 Swap 当前价格。
   - K 线历史数据如果仍依赖 GeckoTerminal，则暂不在本阶段调整，避免把“当前现价替换”和“K 线数据源替换”混成一个改动。

2. **池子类型判断替换范围**
   - FourMeme / OpenFour / Flap / RouteFi 类型判断统一使用 Handler `detectTokenPoolTypes`。
   - 移除本地 owner / OpenFour `tokens()` / `tokenPhase()` 作为池子类型判断来源；前端不再读取 token `owner()`，OpenFour `tokens()` / `tokenPhase()` 等字段只允许在 Handler 已确认池子类型后，用于募集币校正或交易构造所需的附加数据读取。
   - 同一 token 在同一轮询周期内只检测一次，registry 内多个 source 共享检测缓存，避免 FourMeme、OpenFour、Flap 分别重复查链。

3. **tax 检测范围**
   - 在 Swap 交易详情里展示 Handler `simulateTokenTaxes` 结果：买税、卖税、转账税、检测状态。
   - tax 结果仅为参考展示，不参与实际交易 calldata、滑点保护和按钮阻断。
   - `buyMinOut=1`、`sellMinOut=1`，避免 loose 检测时因为 `minOut=0` 命中合约侧保护。

4. **批量与 RPC 策略**
   - Handler 的 `detectTokenPoolTypes(address[])` 自身就是批量入口，一次传入当前涉及 token。
   - Handler 的 `getTokenPrices(PriceRequest[])` 自身就是批量入口，一次传入当前涉及 token。
   - Handler 的 `simulateTokenTaxes` 每个 token 一次 `eth_call`，不可真实发交易。
   - ERC20 metadata、allowance、balance、OpenFour/Four/Flap 附加 view 读取继续使用项目现有 Multicall3 或 viem `multicall`。
   - 对 Handler public client 打开 `batch: { multicall: true }`，让普通独立 view 读尽量自动合并。

---

## Phase 0 - 前置确认与提交边界

**任务**

- 确认当前分支和未提交改动，不混入未授权回滚。
- 建议先把已完成的 `contracts/Handler.sol`、`contracts/README.md` 和合约计划文档独立提交，避免前端接入时 diff 过大。

**命令**

```powershell
git status --short
git diff -- contracts/Handler.sol contracts/README.md docs/plans/archive/completed/2026-06-23-w-routefi-price-handler-contract.md
```

**阶段自查**

- 不改动合约字节码。
- 不删除 GeckoTerminal K 线路径。
- 不把 tax 结果用于交易阻断。

---

## Phase 1 - Handler 前端基础模块

**新增文件**

- `src/handler/handler-config.ts`
- `src/handler/handler-abi.ts`
- `src/handler/handler-client.ts`
- `src/handler/handler-types.ts`
- `src/tests/handler-config.test.ts`

**设计**

- `handler-config.ts` 固定 BSC Handler 地址：

```ts
export const BSC_HANDLER_ADDRESS = '0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1' as const
export const HANDLER_TAX_SAMPLE_WEI = 1_000_000_000_000_000n // 0.001 BNB，用于显式 msg.value 测税路径
export const HANDLER_TAX_MIN_OUT = 1n // 宽松测税，避免 minOut=0 触发保护
```

- `handler-types.ts` 映射合约枚举：

```ts
export type HandlerPriceKind = 0 | 1 | 2 | 3

export const HandlerPriceKind = {
  RouteFi: 0,
  FourMeme: 1,
  OpenFour: 2,
  Flap: 3,
} as const
```

- `handler-client.ts` 创建 BSC `publicClient`，使用现有链配置里的 Multicall3：

```ts
// 中文注释：Handler 只部署在 BSC，本 client 专门服务 Handler 辅助查询。
export function createHandlerPublicClient(rpcUrl: string) {
  return createPublicClient({
    chain: bsc,
    transport: http(rpcUrl),
    batch: { multicall: true },
  })
}
```

**测试**

```powershell
pnpm run test:unit -- src/tests/handler-config.test.ts
```

**阶段自查**

- 地址必须完整保留 42 位并保持 EIP-55：`0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`。
- 新增代码注释使用简体中文。
- 不在 UI 层硬编码 Handler ABI 或地址。

---

## Phase 2 - 池子类型检测服务

**新增文件**

- `src/handler/handler-pool-types.ts`
- `src/tests/handler-pool-types.test.ts`

**修改文件**

- `src/quotes/internal/internal-pool-resolver.ts`
- `src/quotes/default-quote-source-registry.ts`

**设计**

- `detectHandlerPoolTypes(tokens)`：
  - 去重、过滤 native / zero address。
  - 一次调用 `detectTokenPoolTypes(tokens)`。
  - 结果缓存短 TTL，例如 30 秒；同一轮 in-flight promise 复用。
  - 返回 `{ token, kind }`，kind 映射为 `fourmeme/openfour/flap/routefi/unknown`。

- `resolveInternalPool(context)` 改为：
  - 只读取 Handler kind。
  - kind 为 FourMeme/OpenFour/Flap 时直接返回对应 internal candidate。
  - kind 为 unknown 时直接返回无内盘，由 RouteFi 普通 source 处理。
  - OpenFour 募集币校正仍可在 Handler 确认为 OpenFour 后读取 OpenFour 合约字段，但该读取应与其他 view 读合并到 multicall。

- `default-quote-source-registry.ts` 改为：
  - 对 tokenIn/tokenOut 先共享一次 Handler 检测结果。
  - FourMeme / OpenFour / Flap source 的 `supportsInternalPool` 复用同一个检测结果，不再各自触发 owner/openfour 检测。

**测试**

```powershell
pnpm run test:unit -- src/tests/internal-pool-resolver.test.ts src/tests/default-quote-source-registry.test.ts
```

**阶段自查**

- 普通 token kind=unknown 时必须还能走 RouteFi 普通报价。
- FourMeme/OpenFour/Flap 的交易构造不改，只改检测入口。
- 删除本地池子类型兜底；Handler 检测失败时本轮视为无法确认内盘，不再调用旧 owner/openfour 本地检测。

---

## Phase 3 - 替换 Swap 当前价格 API

**新增文件**

- `src/handler/handler-prices.ts`
- `src/handler/handler-token-price-client.ts`
- `src/tests/handler-prices.test.ts`

**修改文件**

- `src/hooks/useTokenPricePolling.ts`
- `src/pages/swap/SwapPage.tsx`
- `src/tests/use-token-price-polling.test.tsx`
- `src/tests/swap-page.test.tsx`

**设计**

- 将 `useTokenPricePolling` 的 client 类型从 `GeckoTerminalClient` 抽象为：

```ts
export interface TokenPriceClient {
  getTokenPrices(chainId: number, tokens: readonly TokenInfo[]): Promise<Record<string, string>>
}
```

- `HandlerTokenPriceClient`：
  - 先调用或复用 `detectHandlerPoolTypes`。
  - 构造 `PriceRequest[]`：
    - FourMeme -> `PriceKind.FOURMEME`
    - OpenFour -> `PriceKind.OPENFOUR`
    - Flap -> `PriceKind.FLAP`
    - unknown/routefi -> `PriceKind.ROUTEFI`
  - 一次 `client.call` 调 `getTokenPrices(requests)`。
  - 解码 USD X18，转成现有 UI 使用的 decimal string。
  - 失败时返回旧缓存，不弹错误。

- `SwapPage.tsx`：
  - 删除 Swap 当前价格路径里的 `new GeckoTerminalClient(...)`。
  - 创建 Handler price client。
  - `useTokenPricePolling` 输入从 `network` 改成 `chainId` / `tokens`。
  - `prices` state 保持原 shape，减少 UI 改动。

**注意**

- Handler `getTokenPrices` 是 nonpayable 入口，但必须用 `eth_call/client.call`，不是钱包交易。
- 不通过 Multicall3 包 `getTokenPrices`；合约本身一次入参就是批量。

**测试**

```powershell
pnpm run test:unit -- src/tests/handler-prices.test.ts src/tests/use-token-price-polling.test.tsx src/tests/swap-page.test.tsx
```

**阶段自查**

- GeckoTerminal 只从 Swap 当前价路径移除；K 线历史数据源本阶段暂不调整。
- 价格失败不能阻断 quote 和交易按钮。
- RouteFi 现价必须继续由 Handler 合约里的 RouteFi route + 池子状态 + Chainlink BNB/USD 输出，不在前端用 amountOut 反推。

---

## Phase 4 - tax 检测服务

**新增文件**

- `src/handler/handler-tax.ts`
- `src/tests/handler-tax.test.ts`

**修改文件**

- `src/pages/swap/SwapPage.tsx`
- `src/quotes/types.ts`

**设计**

- `simulateHandlerTokenTax(params)`：
  - 仅 BSC 启用。
  - token 为 native/common stable 时跳过。
  - 使用当前 quote/token 方向构造买卖参数。
  - `buyMinOut=1`、`sellMinOut=1`。
  - 当前前端显式传 `value = 0.001 BNB`，并保证 `msg.value == buyParams.amountIn`，暂不走合约预充值路径。
  - 测税结果按 token/account 缓存 1 分钟，同一轮 in-flight promise 复用。
  - 用 `publicClient.call({ to: handler, data, value: HANDLER_TAX_SAMPLE_WEI, account })`，只做 eth_call，不走钱包交易。
  - 解析成功结果和 custom error 里的模拟结果，统一成：

```ts
export interface HandlerTaxResult {
  status: 'success' | 'unavailable' | 'failed'
  buyTaxBps: number | null
  sellTaxBps: number | null
  transferTaxBps: number | null
  failedStage: number
  statusBits: number
}
```

- 请求节流：
  - token/方向/chain/amount 组成 cache key。
  - 输入金额变化时 debounce，避免每个键盘输入都测税。
  - 当前 quote 未稳定时不测税。

**测试**

```powershell
pnpm run test:unit -- src/tests/handler-tax.test.ts
```

**阶段自查**

- tax 只展示参考，不影响主交易。
- 所有测税调用都必须是 `eth_call/staticCall`。
- 不能把 `simulateTokenTaxes` 放入 Multicall3。

---

## Phase 5 - 交易详情 UI 接入 tax

**修改文件**

- `src/components/QuoteDetails.tsx`
- `src/pages/swap/SwapPage.tsx`
- `src/i18n/locales/zh-CN.ts`
- `src/i18n/locales/zh-TW.ts`
- `src/i18n/locales/en.ts`
- `src/tests/swap-page.test.tsx`

**设计**

- `QuoteDetails` 增加可选 props：

```ts
taxDetails?: HandlerTaxResult | null
taxLoading?: boolean
```

- 展示规则：
  - loading：显示“测税中”。
  - success：显示“买入税 / 卖出税 / 转账税”，单位 `%`，由 bps 格式化。
  - unavailable/failed：显示“测税不可用”或简短失败阶段，不阻断交易。
  - 内盘已有 `internalDetails.taxRateText` 时仍保留；Handler tax 作为独立“税费检测”行展示，避免覆盖内盘合约原生字段。

**测试**

```powershell
pnpm run test:unit -- src/tests/swap-page.test.tsx
```

**阶段自查**

- 交易详情移动端不能撑破布局。
- tax 文案必须明确“参考”属性。
- 不在按钮区域重复显示 tax 错误。

---

## Phase 6 - RPC 请求优化与缓存收口

**修改文件**

- `src/handler/handler-pool-types.ts`
- `src/handler/handler-prices.ts`
- `src/handler/handler-tax.ts`
- `src/hooks/useTokenPricePolling.ts`
- `src/quotes/internal/internal-pool-resolver.ts`

**设计**

- 每个 block 或短 TTL 共享：
  - pool type cache
  - price cache
  - tax cache
- 页面同一轮需要：
  - 1 次 `detectTokenPoolTypes([tokenIn, tokenOut])`
  - 1 次 `getTokenPrices([...])`
  - 最多 1 次 `simulateTokenTaxes(token)`，并且 debounce
  - 其他 ERC20 / metadata / OpenFour 附加 view 读使用 multicall

**检查项**

```powershell
rg -n "GeckoTerminalClient|getTokenPrices\\(|detectInternalPool|resolveInternalPool|simulateTokenTaxes|multicall" src docs
```

**阶段自查**

- 不出现同一个 token 在 source registry 中重复调用 Handler 检测。
- 不因 tax 检测失败触发无限重试。
- `allowFailure: true` 的 multicall 结果必须逐项判断 `status`，不能直接读 `result`。

---

## Phase 7 - 文档同步

**修改文件**

- `docs/project-status.md`
- `docs/frontend-reuse-guide.md`
- `docs/backend-integration-check.md`
- `docs/performance-budget.md`
- `docs/plans/README.md`

**需要同步的内容**

- Swap 当前价来源：GeckoTerminal -> Handler。
- 内盘池子类型来源：本地检测 -> Handler 唯一判断来源。
- tax：交易详情新增 Handler `eth_call/staticCall` 参考测税。
- RPC 策略：Handler 批量入口 + viem multicall view 读取。
- 明确 GeckoTerminal 若仍用于 K 线历史，不能写成“完全移除第三方价格接口”。

**文档自查**

```powershell
rg -n "GeckoTerminal|现价|Handler|simulateTokenTaxes|detectTokenPoolTypes|Multicall" docs
```

---

## Phase 8 - 全量验证

**命令**

```powershell
pnpm run test:unit
pnpm run build
```

**浏览器验证**

- 优先使用 Control Chrome。
- BSC Swap 页打开后，检查：
  - 普通 token 当前价来自 Handler。
  - FourMeme / OpenFour / Flap 能被 Handler 识别并进入对应内盘 source。
  - 交易详情展示 tax 参考值。
  - 网络面板中同一轮交互没有重复触发多个同类 RPC。

**链上只读验证样本**

- Handler：`0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`
- FourMeme：`0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444`
- OpenFour：`0x49aee89d1d44538f595369041cd23b6a5ac99a4d`
- Flap：`0xa0c9769fcaaf40338514ec6401def4d8bbd07777`
- 普通 token：`0x000ae314e2a2172a039b26378814c252734f556a`
- 2% 买卖税 token：`0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d`
- 5%/特殊税样本：`0x7f9bd73e51e66e0b2c7a87db0ca530a11eb7a7e9`

---

## 建议提交拆分

1. `docs: plan handler frontend integration`
2. `feat(handler): add frontend handler client and abi`
3. `feat(swap): replace price polling with handler prices`
4. `feat(quotes): use handler for internal pool detection`
5. `feat(swap): show handler tax simulation in quote details`
6. `docs: sync handler frontend integration status`

每完成一个模块建议提交一次，避免合约、价格、内盘、tax 和 UI 混在同一个大提交里。

---

## 风险与回滚点

- **Handler RPC 失败**：价格保持旧缓存；内盘检测本轮视为无法确认，不再调用旧本地检测；tax 显示不可用。
- **某 token 测税失败**：只影响交易详情参考展示，不影响真实 swap。
- **K 线仍用 GeckoTerminal**：本阶段不处理历史 K 线数据源，防止范围扩大。
- **Multicall 误用风险**：Handler nonpayable 入口不得发送真实交易；后续已验证 `getTokenPrices` 可作为普通 Multicall3 `aggregate3` item 进入 `queueReadMulticall`，`simulateTokenTaxes` 必须走带 value 的 `aggregate3Value` 并解码失败 item 的 `returnData`。

---

## 执行结果（2026-06-24）

- 已新增 `src/handler/` 前端适配层，固定 BSC Handler 地址 `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`。
- Swap 当前 USD 现价已改用 Handler `getTokenPrices(PriceRequest[])` 批量 `eth_call`，不再使用 GeckoTerminal 当前价；K 线历史数据源未在本阶段替换。
- FourMeme / OpenFour / Flap 池子类型判断已改为 Handler `detectTokenPoolTypes` 唯一入口；前端 token metadata 不再读取或缓存 `owner()`，OpenFour `tokens()` / `tokenPhase()` 等字段只保留为 Handler 命中后的募集币校正读取。
- 交易详情已新增 Handler `simulateTokenTaxes` 测税参考展示，包含买入税、卖出税、转账税；前端当前通过 `eth_call` 显式传入 `0.001 BNB` value，暂不走合约预充值路径；失败只显示不可用或阶段失败，不影响交易按钮、滑点保护和 calldata。
- 已同步相关单测，`pnpm run test:unit` 通过 `120` 个测试文件、`614` 个测试；`pnpm run build` 通过，仅保留 Vite 既有大 chunk 提示。
