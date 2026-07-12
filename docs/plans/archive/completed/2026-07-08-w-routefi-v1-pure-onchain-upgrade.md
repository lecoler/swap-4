# W RouteFi V1 Pure Onchain Upgrade Plan

**状态：已执行完成**

> 2026-07-12 口径更新：本文记录的 `BNB / WBNB / USDT / USDC` 四币 base 限制和 `CAKE -> FIST`、`USD1 -> CAKE` 历史样本已被新合约能力取代。当前 RouteFi common/base token 以 `common-tokens.ts` 为唯一来源，现为 `BNB / WBNB / USDT / USDC / USD1 / FIST`；不要依据本文旧样本恢复四币硬编码。

**目标：** 按 `docs/archive/reference/routefi-v1-pure-onchain-frontend-handoff-static.html` 将当前 BSC 普通兑换从旧 RouteFi Onchain 合约地址升级到 RouteFi V1 Pure Onchain 新合约，同时同步升级 `contracts/Handler.sol` 中依赖的 RouteFi 地址与协议枚举支持。改动只覆盖 EVM 普通 Swap、RouteFi route 展示、Handler 展示辅助合约和对应文档/测试，不触碰 Solana、流动性 V2/V3、内盘 FourMeme/OpenFour/Flap 交易逻辑。

---

## 当前分支

- 已从 `master` 新建分支：`feat/routefi-v1-upgrade-plan`
- 已完成接入方案；前端 RouteFi 地址、Native Bridge 兼容、Handler 源码升级、新 Handler 部署地址同步、文档和自动验证均已完成。

## 执行完成记录

- 新 `QuoteEngine`：`0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0`
- 新 `SwapExecutor` / approval spender：`0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564`
- 新 Handler：`0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`
- `protocolType=5=NATIVE_BRIDGE` 已在 route label、路径详情、Handler spot 和验证脚本中兼容。
- `BNB <-> WBNB` direct pair 继续走 `native-wrap`，不切到 RouteFi `SwapExecutor`。
- 新 Handler BSC runtime 非空，`getTokenPrices([{ kind: RouteFi, token: 默认样本 }])` 返回非 0。
- 自动验证通过：`validate:handler-price`、Handler 单测、全量单测、生产构建、生产日志扫描、首屏 runtime 边界扫描和 i18n key 检查。
- Chrome + `pnpm dev --host 127.0.0.1` 验证过 BSC Swap 页面可加载；`BNB -> USDT` 能返回 RouteFi quote / Handler 税率展示，`BNB -> WBNB` 继续显示 native-wrap 直连路径并保持 `Swap` 按钮。
- 2026-07-08 后续调整：Handler 已预充值 `0.002 BNB`，前端测税改为 `msg.value=0`，使用合约预充值余额中的固定 `0.001 BNB` 样本，避免低余额用户因 RPC `eth_call` value 校验导致测税失败。

## 参考依据

- 新合约 handoff：`docs/archive/reference/routefi-v1-pure-onchain-frontend-handoff-static.html`
- 当前有效 RouteFi 文档：`docs/routefi-onchain-integration.md`
- 当前 RouteFi 路线展示文档：`docs/routefi-protocol-pool-display.md`
- 当前 Handler 文档：`contracts/README.md`
- 项目边界：`docs/project-rules.md`
- 复用与性能边界：`docs/frontend-reuse-guide.md`、`docs/performance-budget.md`

## 关键差异

| 项目 | 当前代码/文档 | 新 handoff | 升级影响 |
| --- | --- | --- | --- |
| `QuoteEngine` | `0x37c056B6AE981294607A275340e5e14ecc3dB319` | `0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0` | 前端配置、Handler 常量、验证脚本都要替换 |
| `SwapExecutor` / approval spender | `0xF1a6Ed9199BeD4332ABCe3dF59Bef0e0979B6f12` | `0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564` | RouteFi final quote、allowance readiness、approve spender、Handler 测税都要替换 |
| `ProtocolType` | `0..4` | 新增 `5=NATIVE_BRIDGE` | route label、路径图标/详情、Handler spot 计算脚本需识别 |
| BNB/WBNB | 当前前端 `native-wrap` 本地直连，不进 RouteFi | 新合约内置 `NATIVE_BRIDGE`，支持 exact input/output | 已确认继续沿用 `native-wrap`；RouteFi/Handler 只补 `protocolType=5` 兼容 |
| Exact output | 当前依赖旧文档，V4/Infinity 报错再提示 | handoff 明确 `PANCAKE_INFINITY_CL` / `UNISWAP_V4` 不支持 exact output | 前端可保留 exact-output 入口，但遇到对应错误必须阻断并提示 |
| FeeMode | 当前 token->base 用 `FROM_OUTPUT`，非 base token->token 前端提前阻断 | handoff 示例默认 `feeMode=0`，但实测仍会对非 base token->token revert `TOKEN_TO_TOKEN_NOT_ALLOWED` | 保留非 base token->token 阻断；feeMode 是否统一 0 需用回归测试确认 |

## 只读实测记录

2026-07-08 使用 BSC public RPC 对新 `QuoteEngine` 做了 `eth_call` 验证，未发交易：

| 用例 | 结果 |
| --- | --- |
| `BNB -> USDT` exact input，`feeMode=0` | `ok=true`，route `[1]` |
| `USDT -> BNB` exact input，`feeMode=0/1` | 均 `ok=true`，route `[1]` |
| `BNB -> WBNB` exact input/output | `ok=true`，route `[5]`，`poolHopCount=0` |
| `WBNB -> BNB` exact input/output | `ok=true`，route `[5]`，`poolHopCount=0` |
| `USDT -> USDC` exact input | `ok=true`，route `[0]` |
| `CAKE -> USDT` exact input/output，`feeMode=0/1` | 均 `ok=true`，route `[1,1]` |
| `CAKE -> FIST`、`USD1 -> CAKE` | revert `TOKEN_TO_TOKEN_NOT_ALLOWED` |
| 新 `QuoteEngine` 通过 Multicall3 `aggregate3` 包装 quote | `success=true`，`ok=true` |

结论：新地址可用，`NATIVE_BRIDGE` 已返回；旧的“两个非 base token 不允许”规则仍存在，前端不应贸然放开 token->token。

---

## 接入原则

- 不恢复旧 RouteFi Java API，不新增后端配置接口。
- 前端地址和 ABI 仍走静态配置，不暴露 Registry、Adapter、keeper 或私钥。
- 普通 Swap 继续由 RouteFi / Handler 负责报价和展示辅助；前端不做多源最优报价竞价。
- FourMeme / OpenFour / Flap 内盘 source、交易构造和授权 spender 不变。
- 首屏边界不变：RouteFi ABI、Handler ABI、quote registry、final quote builder 仍保持 runtime / 按需加载，必须继续通过 `pnpm run check:first-screen-runtime`。
- `Handler.sol` 改动需要重新部署新 Handler 地址；本次已同步部署并更新前端 Handler 地址，避免前端新 `QuoteEngine/SwapExecutor` 与旧 Handler 混用。

## 已确认策略

### BNB/WBNB direct pair

当前前端对 `BNB <-> WBNB` 使用本地 `native-wrap` source 调 WETH9 `deposit()` / `withdraw(uint256)`，不会经过 RouteFi。新 handoff 明确 `NATIVE_BRIDGE` 支持该路径。

本次升级已确认采用以下策略：

- `BNB <-> WBNB` 直接兑换继续走现有 `native-wrap` 流程，不切到 RouteFi `SwapExecutor`。
- 保留 `native-wrap` source 当前优先级和 `swap-mode-orchestrator` 中的 native-wrap 短路逻辑。
- BNB -> WBNB 继续调用 WBNB `deposit()`，WBNB -> BNB 继续调用 WBNB `withdraw(uint256)`，不新增对 `SwapExecutor` 的授权要求。
- RouteFi 前端模块仍需识别 `protocolType=5=NATIVE_BRIDGE`，用于只读报价展示、未来兼容和异常兜底。
- `Handler.sol` 和验证脚本仍需支持 `protocolType=5` 的 1:1 spot 计算，但必须只接受 `ZERO_ADDRESS <-> WBNB`；其他 token 对如果伪装成 native bridge 必须返回 0，避免错误价格。

不采用的方案：本次不把 direct pair 强制迁移到 RouteFi。该方案会让 WBNB -> BNB 从无需 approve 变成需要 approve 新 `SwapExecutor`，对用户体验有可见影响，且不符合“尽量不要动其他功能”的升级目标。

### FeeMode

新 handoff 示例默认 `feeMode=0`，但实测 token->base 使用 `0/1` 均可报价，两个非 base token 仍 revert。为了最小化风险：

- 第一版保留 `TOKEN_TO_TOKEN_NOT_ALLOWED` 前端阻断。
- `inferOnchainFeeMode()` 先不贸然删除旧 token->base `FROM_OUTPUT` 逻辑；实现时用单测覆盖新地址下 `feeMode=0/1` 的本地构造，并在只读 smoke 中对关键方向复验。
- 如果后续 RouteFi 明确要求所有路径 `feeMode=0`，再单独改 `fee-mode.ts` 和相关测试。

---

## Phase 1 - 前端 RouteFi 配置升级

**修改文件**

- `src/ecosystems/evm/domains/routefi/onchain/config.ts`
- `tests/unit/routefi-onchain-config.test.ts`
- `docs/routefi-onchain-integration.md`
- `docs/backend-integration-check.md`

**任务**

- 将 BSC `quoteEngine` 改为 `0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0`。
- 将 BSC `swapExecutor` 和 approval spender 改为 `0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564`。
- 保持 BNB sentinel、WBNB、USDT、USDC 不变。
- 更新配置测试中的地址断言。
- 文档中明确旧地址已替换，旧 handoff archive 已升级为当前本次实现依据。

**验证**

```powershell
pnpm run test:unit -- tests/unit/routefi-onchain-config.test.ts
```

## Phase 2 - RouteFi ABI / 类型 / route 展示适配

**修改文件**

- `src/ecosystems/evm/domains/routefi/onchain/abi.ts`
- `src/ecosystems/evm/domains/routefi/onchain/types.ts`
- `src/ecosystems/evm/domains/routefi/onchain/protocol-label.ts`
- `src/ecosystems/evm/domains/routefi/onchain/route-details.ts`
- `src/ecosystems/evm/components/DexProtocolIcon.tsx`
- `src/ecosystems/evm/components/RoutePath.tsx`
- `tests/unit/routefi-protocol-label.test.ts`
- `tests/unit/routefi-route-details.test.ts`
- `tests/unit/route-path.test.tsx`

**任务**

- 确认现有 `QuoteParams`、`Leg`、`Route`、`QuoteResult` ABI 字段与 handoff 一致；当前字段结构已经匹配，原则上不做宽 ABI 引入。
- 可选补充 `hashRoute` / `quoteDiagnosticsExactInput` 到独立 diagnostics ABI，不能进入普通 quote 首屏路径。
- 增加 `ProtocolType.NATIVE_BRIDGE = 5`。
- `routeFiProtocolLabel()` 对 `5` 返回 `Native Bridge` 或项目最终确认的短标签。
- `buildRouteFiAdvancedRouteDetails()` 对 native bridge 不显示池地址，即使 `leg.pool` 非零也不当作真实池展示；不尝试 decode `adapterData`。
- `RoutePath` 对 native bridge 可以显示箭头但不显示 DEX 图标；完整 label 保留在 title/高级详情中。

**验证**

```powershell
pnpm run test:unit -- tests/unit/routefi-protocol-label.test.ts tests/unit/routefi-route-details.test.ts tests/unit/route-path.test.tsx
```

## Phase 3 - QuoteSource 与 final quote 回归

**修改文件**

- `src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source.ts`
- `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts`
- `src/ecosystems/evm/domains/routefi/onchain/errors.ts`
- `src/ecosystems/evm/features/swap/modes/routefi/routefi-mode-init.ts`
- `src/ecosystems/evm/features/swap/modes/routefi/routefi-amount-refresh.ts`
- `tests/unit/routefi-onchain-quote-source.test.ts`
- `tests/unit/routefi-onchain-final-quote.test.ts`
- `tests/unit/routefi-errors.test.ts`
- `tests/unit/routefi-mode-init.test.ts`
- `tests/unit/routefi-amount-refresh.test.ts`

**任务**

- 确保 `queueReadMulticall` / direct aggregate3 继续能对新 `QuoteEngine` quote。
- `quote.ok=false` 仍不伪造报价，继续解码 bytes32 reason。
- 新增或确认错误：`TOKEN_TO_TOKEN_NOT_ALLOWED`、`UNSUPPORTED_EXACT_OUTPUT_PROTOCOL`、`REQUOTE_BELOW_MIN_OUT`。
- RouteFi final quote spender 使用新 `SwapExecutor`。
- Mode A exact input/output calldata 不变，只替换地址。
- Mode B exact input `swapBestExactInput` 不变，仍不能跳过前置 quote。
- exact output 继续固定 route；遇到 Infinity / UniV4 不支持时提示用户切回按支付金额输入。

**验证**

```powershell
pnpm run test:unit -- tests/unit/routefi-onchain-quote-source.test.ts tests/unit/routefi-onchain-final-quote.test.ts tests/unit/routefi-errors.test.ts tests/unit/routefi-mode-init.test.ts tests/unit/routefi-amount-refresh.test.ts
```

## Phase 4 - BNB/WBNB native-wrap 保持与回归

**复核/按需修改文件**

- `src/ecosystems/evm/domains/quotes/default-quote-source-registry.ts`
- `src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator.ts`
- `src/ecosystems/evm/features/swap/page/swap-final-quote-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-native-wrap-helpers.ts`
- `tests/unit/quote-source-registry.test.ts`
- `tests/unit/swap-mode-orchestrator.test.ts`
- `tests/unit/native-wrap-quote-source.test.ts`
- `tests/unit/native-wrap-final-quote.test.ts`

**任务**

- 保留现有 `native-wrap` source 优先级，避免影响用户已有 BNB/WBNB 包装/解包体验。
- 保留 `swap-mode-orchestrator` 中 `getNativeWrapPair()` 命中后返回 `native-wrap` 的逻辑。
- 保留 BNB -> WBNB 使用 WBNB `deposit()`、WBNB -> BNB 使用 WBNB `withdraw(uint256)` 的 final quote 构造。
- 确认 direct pair 不读取 RouteFi quote，不检查 `SwapExecutor` allowance，不生成对新 `SwapExecutor` 的 approve。
- 覆盖 `exactIn` 和 `exactOut` 两种输入模式，direct pair 都应保持 1:1 native-wrap，不因新 RouteFi 支持 exact output 而切路。
- 当 RouteFi 只读 quote 或调试用例返回 `protocolType=5` 时，仍由 Phase 2/5 的兼容逻辑展示和计算，不影响 direct pair 的执行路径。

**验证**

```powershell
pnpm run test:unit -- tests/unit/quote-source-registry.test.ts tests/unit/swap-mode-orchestrator.test.ts tests/unit/native-wrap-quote-source.test.ts tests/unit/native-wrap-final-quote.test.ts
```

## Phase 5 - Handler.sol 升级与重新部署

**修改文件**

- `contracts/Handler.sol`
- `contracts/README.md`
- `contracts/scripts/validate-routefi-price-handler.mjs`
- `src/ecosystems/evm/domains/handler/handler-config.ts`
- `tests/unit/handler-config.test.ts`
- `tests/unit/handler-prices.test.ts`
- `tests/unit/handler-tax.test.ts`

**任务**

- 将 `QUOTE_ENGINE` 常量替换为 `0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0`。
- 将 `SWAP_EXECUTOR` 常量替换为 `0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564`。
- 增加 `PROTOCOL_NATIVE_BRIDGE = 5`。
- `_spotOutPerIn()` 增加 native bridge 分支：只有 `leg.tokenIn/leg.tokenOut` 是 `ZERO_ADDRESS <-> WBNB` 时返回 `ONE_X18`，其他 token 对返回 0。不要按任意 token decimals 泛化成 1:1，避免异常 route 造成错误价格。
- 确认 Pancake Infinity / UniV4 adapterData 结构与 handoff 一致；当前结构一致，不额外改 decode。
- 更新验证脚本里的新 `QUOTE_ENGINE`，并支持 `protocolType=5` 的 spot 计算；脚本需覆盖 `ZERO_ADDRESS <-> WBNB` 返回 `ONE_X18`、非 native bridge token 对返回 0 的本地向量。
- 验证脚本对线上 quote route 打印每个 leg 的 `protocolType` 和 `venueKey`；如果新 `QuoteEngine` 返回 `protocolType=3 CUSTOM_ROUTER`，本次不能按未知协议静默合并，必须先补 Handler spot 策略或明确该 pair 不走 Handler 价格展示。
- 重新编译、部署新 Handler，获得新 Handler 地址后再更新 `handler-config.ts` 和 `contracts/README.md`。
- 新 Handler 当前依赖预充值 fallback，合约已转入 `0.002 BNB`；前端传 `msg.value=0`，不依赖用户钱包余额提供测税样本。

**验证**

```powershell
pnpm run validate:handler-price
pnpm run test:unit -- tests/unit/handler-config.test.ts tests/unit/handler-prices.test.ts tests/unit/handler-tax.test.ts
```

**部署验收**

- Solidity `0.8.34`
- optimizer `enabled=true`
- optimizer runs `200`
- `viaIR=true`
- BSC runtime 非空
- `getTokenPrices([{ kind: RouteFi, token: WBNB }])` 返回非 0
- `getTokenPrices([{ kind: RouteFi, token: 普通 token }])` 返回非 0
- `validate-routefi-price-handler.mjs` 的 native bridge 向量通过，且没有把非 `ZERO_ADDRESS <-> WBNB` 的 `protocolType=5` 当作有效 1:1 价格。
- `simulateTokenTaxes` 使用新 `SwapExecutor` 可通过 `eth_call` 解码 `TaxSimulationResult`

## Phase 6 - 前端集成回归

**重点路径**

- `BNB -> USDT` exact input
- `USDT -> BNB` exact input
- `BNB -> WBNB` exact input/output：继续命中 `native-wrap`，tx target 为 WBNB，calldata 为 `deposit()`，不走 RouteFi
- `WBNB -> BNB` exact input/output：继续命中 `native-wrap`，tx target 为 WBNB，calldata 为 `withdraw(uint256)`，不 approve `SwapExecutor`
- `USDT -> USDC` exact input
- `CAKE -> USDT` exact input/output
- `CAKE -> FIST` 或其他两个非 base token：应继续被阻断或显示 `TOKEN_TO_TOKEN_NOT_ALLOWED`
- FourMeme / OpenFour / Flap：仍走内盘 source，不受 RouteFi 地址替换影响

**自动验证**

```powershell
pnpm run test:unit
pnpm run build
pnpm run check:prod-logs
pnpm run check:first-screen-runtime
```

**浏览器验证**

优先使用 Control Chrome + pnpm dev：

```powershell
pnpm dev --host 127.0.0.1
```

检查项：

- RouteFi mode 输入金额后 `routefi:amount-refresh` 仍是一批 aggregate3，包含 RouteFi quote + Handler price；native-wrap direct pair 不应触发 RouteFi amount-refresh。
- RouteFi quote target 是新 `QuoteEngine`。
- RouteFi final swap tx target 是新 `SwapExecutor`。
- RouteFi ERC20 approve spender 是新 `SwapExecutor`。
- `protocolType=5` 不显示错误 DEX 图标，不打开 V4 adapterData decode。
- `BNB <-> WBNB` direct pair 仍显示/执行 native-wrap，不显示 RouteFi 路径，不请求 `SwapExecutor` 授权。
- 无钱包首屏不下载 EVM runtime / viem / Handler ABI。

## Phase 7 - 文档同步与提交拆分

**修改文件**

- `docs/routefi-onchain-integration.md`
- `docs/routefi-protocol-pool-display.md`
- `contracts/README.md`
- `docs/backend-integration-check.md`
- `docs/frontend-reuse-guide.md`
- `docs/performance-budget.md`
- `docs/project-status.md`
- `docs/plans/README.md`

**提交建议**

1. `docs: plan routefi v1 pure onchain upgrade`
2. `feat(routefi): update pure onchain contract config`
3. `feat(routefi): support native bridge route legs`
4. `feat(handler): upgrade routefi dependencies`
5. `docs: sync routefi v1 pure onchain status`

## 回滚策略

- 前端 RouteFi 地址回滚只需恢复 `config.ts` 和 tests，但必须同步恢复 Handler 地址。
- 如果新 Handler 未部署完成，不能合并前端新 RouteFi 地址，否则价格和测税会继续调用旧 RouteFi 合约，展示数据与真实 swap 路径不一致。
- 如果 `NATIVE_BRIDGE` 展示出问题，可先隐藏 native bridge 图标；`BNB <-> WBNB` direct path 已固定保留本地 `native-wrap`，不影响用户包装/解包。
- 如果新 `QuoteEngine` 对某些 pair 报价不稳定，保留当前 `quote.ok=false` 阻断逻辑，不做本地估算伪报价。

## 最终验收清单

- BSC `QuoteEngine`、`SwapExecutor`、approval spender 均为新 handoff 地址。
- RouteFi mode 的 quote、amount-refresh、final quote、approve 和 swap tx 全部指向新地址；native-wrap 和内盘路径保持各自原有 target。
- `Handler.sol` 已升级并重新部署，前端 Handler 地址同步到新部署地址。
- `protocolType=5` 可正确显示和进入高级详情。
- `BNB <-> WBNB` direct pair 继续走 `native-wrap`，不走 RouteFi，不需要 `SwapExecutor` approve。
- 两个非 base token 仍不会进入可提交状态。
- FourMeme / OpenFour / Flap 内盘路径不回归。
- Solana、流动性 V2/V3、K 线、风险检测不受影响。
- `pnpm run test:unit`、`pnpm run build`、`pnpm run check:prod-logs`、`pnpm run check:first-screen-runtime` 通过。
