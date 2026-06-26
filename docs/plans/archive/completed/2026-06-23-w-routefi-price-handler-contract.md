# RouteFi Handler Contract Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Status:** 已执行（2026-06-23），并在 2026-06-24 按部署实测调整为 `contracts/Handler.sol` / `Handler`。合约、README 和本地验证脚本已落到根目录 `contracts/`；实际验收使用验证脚本内置的 solc standard-json + `viaIR: true` 编译，不再使用 solc-js `--bin --abi --overwrite` 命令。

**Verification:** 2026-06-24 版本要求 Solidity `0.8.34`、optimizer runs `200`、`viaIR=true`；RouteFi 展示价保持原计划的 QuoteEngine route + 池子状态 + Chainlink BNB/USD spot 口径。最新校验命令：`node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715`，脚本会用 state override 执行编译后的 Handler runtime，确认 `getTokenPrices` 能在 `eth_call` 中返回非 0 RouteFi 价格。BSC 主网已部署并验证地址 `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`，剥离 solc metadata 后链上 runtime 与本地编译产物一致；方法级样本验证和 `simulateTokenTaxes` 的 `minOut > 0` 约束已记录到 `contracts/README.md`。

**Goal:** 在项目根目录新增一个 BSC-only `Handler` 合约，批量检测代币池子类型、批量返回统一精度的链上参考现价，并提供基于 `staticCall` 的模拟交易测税入口。

**Architecture:** `Handler` 不替代 `QuoteEngine`、`SwapExecutor` 或内盘交易合约，只作为内盘池子类型检测、价格聚合和模拟测税 handler 使用。前端先按需调用 `detectTokenPoolTypes(tokens)` 批量检测代币属于 FourMeme / OpenFour / Flap 还是普通 RouteFi 类型，方法只返回 `int256[]` 池子类型编码；再通过 `eth_call` 调用 `getTokenPrices(requests)` 批量查询代币现价，方法只返回 `int256[]` 价格数组。RouteFi 分支用 BSC 固定锚定币 WBNB 和 Chainlink BNB/USD oracle 生成美元探针，在 `eth_call` 临时执行中普通 `call` QuoteEngine 后读取返回 route 的 V2/V3/V4/Infinity 池子状态并计算 USD X18 spot；内盘分支按传入 `kind` 读取 FourMeme `_tokenInfos.lastPrice`、OpenFour `getCurveLiquiditySnapshot.lastPrice` 或 Flap `getTokenV7.price`，并统一转换成 USD X18 价格；模拟测税分支通过前端 `staticCall/eth_call` 调用可写方法，内部用 RouteFi Fast Swap 参数做买/卖/转账探测，捕获阶段失败后统一用 custom error 返回完整或部分结果。

**Tech Stack:** Solidity `0.8.34`、RouteFi Onchain V1 `QuoteEngine` / `SwapExecutor` ABI、Chainlink `AggregatorV3Interface`、Ownable `owner()`、OpenFour `tokens()` / `tokenPhase()`、Uniswap/Pancake V2/V3/V4 池状态读取接口、FourMeme / OpenFour / Flap 只读接口、ERC20 `balanceOf/transfer/approve`、custom error ABI decode、根目录 `contracts/` 独立合约文件、Node + viem 临时验证脚本。

---

## 背景依据

- 当前普通兑换已经切到 RouteFi Onchain V1，前端通过 `QuoteEngine.quoteBestExactInput.staticCall` 询价，交易通过 `SwapExecutor` 提交，见 `docs/routefi-onchain-integration.md`。
- `QuoteEngine` 返回的 `route.legs[]` 包含 `protocolType`、`venueKey`、`pool`、`fee`、`adapterData` 等字段，见 `docs/routefi-protocol-pool-display.md`。
- V2/V3 的真实池地址在 `leg.pool`；Pancake Infinity / Uniswap V4 的真实 `poolId` 需要从 `leg.adapterData` 解码。
- RouteFi UI 的 0.8% 偏移是 UI-only，不应进入合约现价计算。
- 当前前端内盘检测会读取 FourMeme / Flap token `owner()`，OpenFour `tokens(token)` 和 `tokenPhase()`；这类批量检测适合放入 Handler 统一返回池子类型，减少客户端多次 RPC 和重复 ABI 解码。
- 内盘现价接口来自当前前端内盘 source：FourMeme `_tokenInfos`、OpenFour `getCurveLiquiditySnapshot(token).lastPrice`、Flap `getTokenV7`。
- 本计划实现“展示参考价”的批量查询 handler，并新增仅供 `eth_call/staticCall` 使用的模拟交易测税入口；测税结果只做前端风险提示，不用于清算、抵押、链上风控或交易保护。

## 设计边界

### 合约职责

`Handler` 负责：

1. 只支持 BSC 链合约地址和 BSC 内盘合约。
2. 提供 `detectTokenPoolTypes(tokens)` 批量检测代币池子类型，统一处理 `owner()`、`tokens()`、`tokenPhase()` 并只返回 `int256[]`。
3. 提供 `getTokenPrices(requests)` 批量查询代币现价，只返回 `int256[]` 价格。
4. 单个 token 查询也通过长度为 1 的数组完成，避免维护两套公开入口。
5. RouteFi 分支固定使用 BSC WBNB 作为锚定币。
6. 通过 Chainlink BNB/USD oracle 把美元探针换算成 WBNB 数量。
7. 用低级普通 `call` 调 RouteFi `QuoteEngine.quoteBestExactInput`，获取 `WBNB -> token` route；`getTokenPrices` 因此是供 `eth_call` 使用的 nonpayable 入口，不是 `view`。
8. 根据 `route.legs[]` 读取每段池子的 spot 状态。
9. 多跳连乘得到 `anchor -> token` spot，并结合 BNB/USD oracle 返回 `token/USD` X18 价格。
10. 内盘分支按类型读取 FourMeme / OpenFour / Flap 的只读现价字段。
11. 结合 oracle 返回 `token/USD` 的统一 X18 精度价格。
12. 提供 `simulateTokenTaxes(request)` 模拟买税、卖税和转账税，前端只能通过 `staticCall/eth_call` 调用。
13. 模拟测税内部用 RouteFi Fast Swap 参数执行临时买入、转账和卖出探测，每个阶段要捕获失败，最后统一用 custom error 返回阶段状态和已测得的部分结果。

### 合约不负责

1. `detectTokenPoolTypes` 和 `getTokenPrices` 不做交易，不调用 `SwapExecutor`。
2. `simulateTokenTaxes` 只能用于 `eth_call/staticCall` 模拟，不提供真实上链交易入口；前端不得用 `writeContract` 发送该方法。
3. 不做 UI 0.8% 展示偏移。
4. 不做无限路径搜索，只使用 QuoteEngine 返回的 route。
5. 不支持链上经济安全用途；如果未来要给链上风控使用，需要另做 TWAP、最小流动性和多 oracle 交叉验证。
6. 批量查询只做有限长度循环，超过 `MAX_BATCH_SIZE` 直接返回错误或 revert，避免单次 `eth_call` 过重。
7. 不做多链抽象，所有地址和接口仅面向 BSC。
8. 价格接口不返回 route、fee、偏差、状态枚举或价格精度字段；前端固定按 X18 精度解析，`0` 视为暂无可用现价。
9. 测税接口不保证能还原用户 EOA 视角；如果代币按调用者是否合约、白名单、黑名单、冷却期或反机器人规则区分，结果只能作为参考。

## 目录规划

根目录新增：

```text
contracts/
  Handler.sol
  README.md
  scripts/
    validate-routefi-price-handler.mjs
```

说明：

- `contracts/Handler.sol`：独立 Solidity 合约，无外部 pnpm/forge import。
- `contracts/README.md`：记录部署参数、BSC 地址、X18 价格口径和限制。
- `contracts/scripts/validate-routefi-price-handler.mjs`：本地验证脚本，用 viem 对比合约逻辑与前端临时计算结果；不进入前端 bundle。

## BSC 默认配置

第一版直接面向 BSC：

```text
QuoteEngine: 0x37c056B6AE981294607A275340e5e14ecc3dB319
SwapExecutor: 0xF1a6Ed9199BeD4332ABCe3dF59Bef0e0979B6f12
WBNB:        0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c
BNB/USD:     0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE
UniV4 StateView: 0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4
Default probe: $10
Prefunded tax simulation amount: 0.001 BNB (1_000_000_000_000_000 wei)
Default slippageBps for quote discovery: 100
Max route legs: 4
Max batch size: 20
Max oracle stale seconds: 3600
FourMeme:    0x5c952063c7fc8610ffdb798152d69f0b9550762b
FourMeme Helper: 0xf251f83e40a78868fcfa3fa4599dad6494e46034
OpenFour:    0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3
OpenFour Helper: 0x97da82f56fef1a0b974587a48135fa9da2a4e905
Flap:        0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0
```

注意：Solidity 地址字面量优先使用全小写，避免 checksum 工具差异造成编译或前端校验问题。

## 合约接口草案

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

contract Handler {
    enum PriceKind {
        ROUTEFI,
        FOURMEME,
        OPENFOUR,
        FLAP
    }

    struct PriceRequest {
        PriceKind kind;
        address token;
    }

    struct QuoteParams {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint256 amountOut;
        uint8 feeMode;
    }

    struct TaxSimulationRequest {
        QuoteParams buyParams;
        QuoteParams sellParams;
        uint256 buyExpectedOut;
        uint256 buyMinOut;
        uint256 sellExpectedOut;
        uint256 sellMinOut;
        uint256 transferBps;
        address transferProbe;
        uint8 flags;
        uint256 deadline;
    }

    error TaxSimulationResult(
        uint8 statusBits,
        uint8 failedStage,
        uint256 expectedBuyOut,
        uint256 actualBuyOut,
        uint256 expectedSellOut,
        uint256 actualSellOut,
        uint256 transferSent,
        uint256 transferReceived
    );

    function detectTokenPoolTypes(address[] calldata tokens) external view returns (int256[] memory);

    function getTokenPrices(PriceRequest[] calldata requests) external returns (int256[] memory);

    function simulateTokenTaxes(TaxSimulationRequest calldata request) external payable;
}
```

返回值口径：

- `getTokenPrices` 返回数组顺序和 `requests` 一致。
- 返回值统一为 `int256`，精度固定为 USD X18，前端直接按 `1e18` 解析。
- `price > 0` 表示有效的 `1 token = price / 1e18 USD`。
- `price == 0` 表示该 token 暂无可用现价、查询失败、协议不支持、oracle 异常或内盘现价字段不可用。
- 第一版不使用负数编码错误，避免把状态信息混入“只返回价格”的接口。
- `simulateTokenTaxes` 是可写方法，但设计目的只允许前端 `staticCall/eth_call` 调用；该方法正常路径也会 `revert TaxSimulationResult(...)`，前端通过 ABI 解码 custom error，不做字符串切割。

## 批量检测和批量查询规则

`detectTokenPoolTypes` 用于把当前前端多次读取合并到一次 `eth_call`，只判断单个 token 的池子类型并返回整数编码：

```solidity
function detectTokenPoolTypes(address[] calldata tokens) external view returns (int256[] memory poolTypes)
```

规则：

- `tokens.length == 0` 返回空数组。
- `tokens.length > MAX_BATCH_SIZE` 时 revert，避免调用方误以为返回了完整检测结果。
- 返回值和 `PriceKind` 编码保持一致：`0=ROUTEFI/UNKNOWN`、`1=FOURMEME`、`2=OPENFOUR`、`3=FLAP`。
- FourMeme / Flap 只检测 token 的 `owner()`；owner 命中后返回对应整数编码。
- OpenFour 检测 token 的 `tokens(token)` 和 `tokenPhase()`；`exists == true` 且 `tokenPhase < 3` 时返回 `2`。
- 不命中或检测失败统一返回 `0`，前端按普通 RouteFi token 处理。
- 检测方法只负责判断代币池子类型，不返回 owner、quoteToken、tokenPhase、交易方向，也不负责报价、交易构造或 pair 匹配。

`getTokenPrices` 是现价查询主入口，只做受限批量。该入口在 ABI 上是 `nonpayable`，前端必须用 `eth_call` / `client.call` 调用，不应发送真实交易：

```solidity
function getTokenPrices(PriceRequest[] calldata requests) external returns (int256[] memory prices)
```

规则：

- `requests.length == 0` 返回空数组。
- 单个 token 查询传入 1 个 `PriceRequest`，不新增 `priceOf` 单查方法。
- `requests.length > MAX_BATCH_SIZE` 时 revert `TooManyBatchItems`，避免调用方误以为返回了完整价格。
- 每个 item 独立执行，单个失败不能影响其他 item，失败项返回 `0`。
- Batch 不支持动态多链，不接受链 ID。
- 前端调用时仍应按 10-20 个 token 分批，避免 RPC 节点单次 `eth_call` 超时。

## 模拟交易测税规则

`simulateTokenTaxes` 用于前端通过 `staticCall/eth_call` 模拟 RouteFi Fast Swap 买入、卖出和普通转账，计算税费参考值：

```solidity
function simulateTokenTaxes(TaxSimulationRequest calldata request) external payable
```

调用规则：

- 方法是 `payable` 且非 `view`，因为内部要临时调用 `SwapExecutor.swapBestExactInput`、ERC20 `approve`、ERC20 `transfer` 等会修改状态的函数。
- 前端只能用 `staticCall/eth_call` 调用该方法，不允许真实发送交易；真实链上发送该方法没有业务意义。
- `msg.sender` 是发起 `eth_call` 的用户地址，但 Handler 调用 `SwapExecutor` 时，`SwapExecutor` 看到的调用者是 Handler 合约地址，不是用户 EOA。
- Handler 支持两种 BNB 样本资金来源：前端随 `eth_call` 传入 `msg.value`，或在 `msg.value == 0` 时使用合约自身预充值余额里的固定样本额 `0.001 BNB`。模拟买入获得的 token、授权、转账和卖出都发生在同一次 `eth_call` 临时状态里，最后由 custom error 回滚。
- 前端传入的 `buyExpectedOut` / `sellExpectedOut` 来自调用前的 RouteFi 询价结果，用于和实际模拟结果对比；`buyMinOut` / `sellMinOut` 是传给 `swapBestExactInput` 的保护值，必须大于 `0`，测税模式推荐传 `1`，避免正常交易的 `amountOutMin` 先触发滑点保护而导致测不到税。
- 如果产品想验证“当前滑点保护下是否仍能成交”，可以传 quote 返回的 `amountOutMin`；但这属于成交可用性测试，不适合作为默认测税口径。
- 结果通过 `TaxSimulationResult` custom error 返回，前端用 ABI 解码 error data，不能按字符串切割错误信息。

支持范围：

- 第一版默认用于“目标 token 风险提示”，也就是用 BNB 样本执行 `BNB -> token -> BNB`，再用买入得到的 token 测转账税。
- `buyParams.tokenIn` 第一版必须是原生 BNB sentinel；Handler 优先通过 `msg.value` 获得买入资金，`msg.value == 0` 时改用固定预充值样本额 `0.001 BNB`。
- 第一版不支持任意 ERC20 `tokenA -> tokenB` 作为初始输入。原因是 Handler 在 `eth_call` 中没有用户的 ERC20 余额，也不应该默认要求用户额外授权 Handler。
- 如果后续要测任意 `tokenA -> tokenB` 的综合实际到账损耗，应单独新增“路径综合模拟”能力：由用户地址直接 `staticCall` SwapExecutor，或明确增加 Handler `transferFrom` + 用户授权路径；这不进入当前 `simulateTokenTaxes` 第一版。
- 如果需要分别评估 `tokenA` 和 `tokenB` 的税，前端应分别把二者作为目标 token 做 BNB 样本测税，而不是在一次 `tokenA -> tokenB` 模拟里强行拆分。

阶段 flags：

```solidity
uint8 private constant TAX_BUY = 1;
uint8 private constant TAX_SELL = 2;
uint8 private constant TAX_TRANSFER = 4;
```

阶段状态：

```solidity
uint8 private constant STAGE_NONE = 0;
uint8 private constant STAGE_BUY = 1;
uint8 private constant STAGE_SELL = 2;
uint8 private constant STAGE_TRANSFER = 3;
```

返回字段口径：

- `statusBits`：成功完成的阶段 bitset，例如买入成功为 `1`，买入 + 卖出成功为 `3`，三项都成功为 `7`。
- `failedStage`：第一个失败阶段；全部成功时为 `0`。
- `expectedBuyOut`：前端传入的买入预期输出。
- `actualBuyOut`：Handler 模拟买入后实际收到的 token 数量。
- `expectedSellOut`：卖出预期输出；如果请求里的 `sellExpectedOut == 0`，Handler 应在转账测试后按剩余 token 数量重新调用 QuoteEngine 得到该值。
- `actualSellOut`：Handler 模拟卖出后实际收到的 quote/native 数量。
- `transferSent`：用于转账税测试的 token 数量。
- `transferReceived`：测试接收地址实际增加的 token 数量。

失败捕获要求：

- 每个阶段必须用低级 `call` 或 `try/catch` 捕获失败，不能让 RouteFi / ERC20 的 revert 直接冒泡。
- 买入成功后卖出失败时，必须仍然 `revert TaxSimulationResult(...)`，并返回已测得的买入 expected/actual。
- 买入失败时，不能继续卖出和转账，返回 `failedStage = STAGE_BUY`，其他实际值为 `0`。
- 卖出失败不应覆盖已经得到的买入结果；是否继续转账由执行顺序决定，第一版优先顺序为 `buy -> transfer small part -> sell remainder`。
- 转账失败不应覆盖买入结果；如果已经完成卖出，转账不再执行。
- out-of-gas、节点限制、极端非法 opcode 或 caller 上层自身耗尽 gas 仍可能导致无法返回 custom error；前端需要把这类情况当作“模拟失败”而不是税费为 0。

计算建议：

- 买税 bps：`(expectedBuyOut - actualBuyOut) * 10000 / expectedBuyOut`，仅在 `expectedBuyOut > actualBuyOut` 时有效。
- 卖税 bps：`(expectedSellOut - actualSellOut) * 10000 / expectedSellOut`，仅在 `expectedSellOut > actualSellOut` 时有效。
- 转账税 bps：`(transferSent - transferReceived) * 10000 / transferSent`，仅在 `transferSent > transferReceived` 时有效。
- 如果实际值大于等于 expected，前端展示为 `0%` 或“未检测到税”，不要展示负税。

第一版限制：

- 只做 BSC。
- 只做 RouteFi Fast Swap exact input 方向；exact output 不进入测税。
- 只做目标 token 的 BNB 样本测税，不做任意 ERC20 `tokenA -> tokenB` 综合路径模拟。
- 只作为用户可见的参考提示，不阻断交易；测税值允许包含 RouteFi 合约重选路线、滑点和池状态变化造成的差异，不作为精确税率或交易保护依据。
- 对会区分 EOA / 合约、白名单 / 黑名单、冷却期、最大钱包、最大交易额的 token，测税结果可能和用户真实交易不同，需要在 UI 上标注“模拟结果仅供参考”。

## 内盘现价规则

内盘价格查询使用 `PriceKind` 区分，不在 `getTokenPrices` 中强制自动探测 owner，避免已知类型的现价查询重复读取检测字段。调用方需要自动判断类型时，先调用 `detectTokenPoolTypes`，再把返回的整数编码映射到 `PriceKind` 后传给 `getTokenPrices`。

### FourMeme

条件：`kind == FOURMEME`

读取：

```solidity
FOURMEME._tokenInfos(token)
```

使用字段：

```text
quote
lastPrice
status
```

规则：

- `lastPrice > 0` 时作为当前内盘合约已经给出的 X18 价格口径使用。
- 第一版不额外接入 USDT/USD 或 USDC/USD oracle；如果后续真实样本证明 `lastPrice` 不是 USD X18 口径，应单独补充 quote asset 转换规则后再实现。

### OpenFour

条件：`kind == OPENFOUR`

读取：

```solidity
OPENFOUR_HELPER.getCurveLiquiditySnapshot(token)
```

使用字段：

```text
snapshot.available
snapshot.lastPrice
```

规则：

- `snapshot.available == true` 且 `snapshot.lastPrice > 0` 才返回价格。
- OpenFour 价格分支不再读取 `tokens(token)`，避免为了现价多做一次主合约查询；`detectTokenPoolTypes` 检测分支仍会按需读取 `tokens(token)`。
- `snapshot.lastPrice` 按 OpenFour Helper 已给出的 X18 合约现价口径使用。
- 如果后续真实样本证明 `lastPrice` 不是 USD 口径，而是 quote asset 口径，则不能重新静默读取 `tokens(token)`；应先补充明确的 OpenFour quote asset 规则或新增计划。

### Flap

条件：`kind == FLAP`

读取：

```solidity
FLAP.getTokenV7(token)
```

使用字段：

```text
price
quoteTokenAddress
status
pool
```

规则：

- `price > 0` 时作为当前 Flap 合约已经给出的 X18 价格口径使用。
- 第一版不额外接入 USDT/USD 或 USDC/USD oracle；如果后续真实样本证明 `price` 不是 USD X18 口径，应单独补充 quote asset 转换规则后再实现。

### 内盘价格口径

FourMeme / OpenFour / Flap 第一版均按各自合约已经给出的 X18 现价口径返回，不额外接入 USDT/USD 或 USDC/USD oracle。内盘池子类型检测由 `detectTokenPoolTypes` 单独负责；价格查询不为了 quote asset 再额外读取检测字段。

如果后续真实样本证明某个内盘价格字段不是 USD X18 口径，应先更新本计划并明确 quote asset 转换规则，再实现对应分支。

## RouteFi 参考价处理规则

RouteFi 分支固定以 `WBNB -> token` 询价，但 route 本身可以是多跳。

当前合约处理方式：

1. 读取 Chainlink BNB/USD，得到 `bnbUsdX18`。
2. 用固定 `$10` 探针反推 WBNB 输入数量：

```text
probeAmountIn = DEFAULT_PROBE_USD_X18 * 1e18 / bnbUsdX18
```

3. 调用 `QuoteEngine.quoteBestExactInput(WBNB -> token)`，获取 `route.legs[]`。
4. 每段 route 按协议读取池子状态：
   - V2-like：读取 `token0/token1/getReserves`。
   - V3-like：读取 `token0/token1/slot0/liquidity`。
   - Pancake Infinity：从 `adapterData` 解码 pool，读取 `poolManager.getSlot0/getLiquidity`。
   - Uniswap V4：从 `adapterData` 解码 pool，读取 BSC `StateView.getSlot0/getLiquidity`。
5. 每段计算 `outPerInX18`，多跳连乘得到 `anchorToTokenX18`。
6. 用 BNB/USD 计算 USD X18：

```text
priceUsdX18 = bnbUsdX18 * 1e18 / anchorToTokenX18
```

如果 oracle 异常、QuoteEngine 返回失败、route 为空、route 超过 `MAX_ROUTE_LEGS`、协议不支持、池子状态读取失败、decimals 异常或数学结果为 0：

```text
price = 0
```

这种口径是池子 spot 参考价，只用于前端展示，不用于链上清算、抵押、风控或交易保护。

## 数学规则

当前部署版保留 `_mulDiv`、`_pow10`、CL sqrt price 换算和 decimals 缩放：

```solidity
function _mulDiv(uint256 a, uint256 b, uint256 denominator) internal pure returns (uint256);
function _pow10(uint8 exponent) private pure returns (uint256);
```

实现要求：

- `_mulDiv` 使用 512-bit 中间结果算法，避免 `sqrtPriceX96 * sqrtPriceX96`、多跳连乘和 decimals 缩放时溢出。
- `denominator == 0` 时返回 `0`，不能影响同批其他 token。
- `decimals()` 返回值大于 `36` 时当前 item 返回 `0`。
- V3 / CL / V4 价格方向必须用 `leg.tokenIn`、`token0`、`token1` 校验，无法确认方向时返回 `0`。

## 任务拆分

### Task 1: 创建合约目录与说明

**Files:**

- Create: `contracts/README.md`
- Create: `contracts/Handler.sol`

**Step 1: 新建目录和 README**

写入：

```markdown
# Handler

本目录存放 RouteFi 价格聚合 handler 合约。合约只用于前端展示参考价，不用于链上清算、抵押或交易保护。
```

**Step 2: 新建 Solidity 骨架**

先写空合约、BSC 地址常量、`PriceKind`、`PriceRequest`、`TaxSimulationRequest`、`TaxSimulationResult` custom error、`detectTokenPoolTypes`、`getTokenPrices` 和 `simulateTokenTaxes` 占位。

同时预留：

- `uint256 private constant PREFUNDED_TAX_SIMULATION_AMOUNT = 0.001 ether;`
- `receive() external payable {}`，用于部署后手动预充值少量 BNB，给 `msg.value == 0` 的测税模拟使用。

**Step 3: 提交**

```bash
git add contracts/README.md contracts/Handler.sol
git commit -m "docs: scaffold RouteFi Price Handler contract"
```

### Task 2: 补 QuoteEngine call 和 oracle 读取

**Files:**

- Modify: `contracts/Handler.sol`

**Step 1: 定义 RouteFi structs**

按 `src/routefi/onchain/abi.ts` 中 `QuoteParams`、`Leg`、`Route`、`QuoteResult` 对齐 Solidity struct。

**Step 2: 实现 QuoteEngine call**

使用：

```solidity
(bool success, bytes memory data) = QUOTE_ENGINE.call(
    abi.encodeWithSelector(QUOTE_BEST_EXACT_INPUT_SELECTOR, params, DEFAULT_SLIPPAGE_BPS)
);
```

失败时让当前 item 返回 `0`：

```text
price = 0
```

**Step 3: 实现 Chainlink oracle 读取**

读取：

```solidity
decimals()
latestRoundData()
```

校验：

```text
answer > 0
updatedAt > 0
block.timestamp - updatedAt <= MAX_ORACLE_STALE_SECONDS
answeredInRound >= roundId
```

**Step 4: 本地编译**

```bash
node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715
```

Expected: 验证脚本内置的 via-IR standard-json 编译通过。

**Step 5: 提交**

```bash
git add contracts/Handler.sol
git commit -m "feat: add routefi quote and oracle reads to Price Handler"
```

### Task 3: 保持 RouteFi route + 池子 spot 展示价

**Files:**

- Modify: `contracts/Handler.sol`
- Modify: `contracts/scripts/validate-routefi-price-handler.mjs`

**Step 1: 保留 route 解码路径**

0.8.34 部署版继续在 Handler 内解码 `route.legs[]`，并读取 V2/V3/V4/Infinity 池状态计算 spot。

**Step 2: 读取 QuoteEngine 返回 route**

低级 `call` 后只解析：

```text
ok
route.legs[]
```

如果 route 为空或超过 `MAX_ROUTE_LEGS`，当前 token 价格返回 `0`。

**Step 3: 读取池子状态并计算 USD X18**

```text
anchorToTokenX18 = leg1Spot * leg2Spot * ... / 1e18
priceUsdX18 = bnbUsdX18 * 1e18 / anchorToTokenX18
```

**Step 4: 本地验证**

```bash
node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715
```

Expected: Solidity `0.8.34` + optimizer runs `200` + `viaIR=true` 编译通过，ARX 样本能输出 RouteFi spot USD X18 参考价。

### Task 4: 保留内盘和测税功能

**Files:**

- Modify: `contracts/Handler.sol`

保持 FourMeme / OpenFour / Flap 价格读取、池子类型检测、`simulateTokenTaxes` 逻辑不变；这次只调整 RouteFi 价格分支和部署命名。

### Task 5: 同步部署命名

**Files:**

- Final: `contracts/Handler.sol`
- Modify: `contracts/README.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`

部署和验证时选择合约名 `Handler`，不再保留旧文件名或旧合约名。

### Task 6: 增加代币池子类型批量检测方法

**Files:**

- Modify: `contracts/Handler.sol`

**Step 1: 定义池子类型整数编码**

新增：

```solidity
int256 private constant POOL_ROUTEFI = 0;
int256 private constant POOL_FOURMEME = 1;
int256 private constant POOL_OPENFOUR = 2;
int256 private constant POOL_FLAP = 3;
```

**Step 2: 实现 FourMeme / Flap 检测**

对每个 token 判断：

1. 跳过 `ZERO_ADDRESS`、WBNB 和已知募集币地址。
2. 对 token 调 `owner()`。
3. owner 命中 FourMeme / Flap 后，直接返回对应整数编码。
4. owner 读取失败或未命中时继续 OpenFour 检测。

**Step 3: 实现 OpenFour 检测**

对每个非原生币、非 WBNB、非已知募集币 token：

1. 调 `OPENFOUR.tokens(token)`。
2. 调 `token.tokenPhase()`。
3. `exists == true`、`tokenPhase < 3` 时返回 `POOL_OPENFOUR`。
4. 未命中或读取失败时返回 `POOL_ROUTEFI`。

**Step 4: 实现 `detectTokenPoolTypes`**

```solidity
function detectTokenPoolTypes(address[] calldata tokens) external view returns (int256[] memory poolTypes)
```

要求：

- `tokens.length == 0` 返回空数组。
- 超过 `MAX_BATCH_SIZE` 按 README 固定策略处理。
- 单个 token 检测失败返回 `0`，不能影响其他 token。

**Step 5: 编译**

```bash
node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715
```

Expected: 验证脚本内置的 via-IR standard-json 编译通过。

**Step 6: 提交**

```bash
git add contracts/Handler.sol
git commit -m "feat: add token pool type detection to price handler"
```

### Task 7: 增加内盘现价分支

**Files:**

- Modify: `contracts/Handler.sol`

**Step 1: 扩展内部 `PriceKind` 分发**

`getTokenPrices(requests)` 内部按每个 request 的 `kind` 分发：

```text
ROUTEFI -> _priceRouteFi(token)
FOURMEME -> _priceFourMeme(token)
OPENFOUR -> _priceOpenFour(token)
FLAP -> _priceFlap(token)
```

**Step 2: 实现 FourMeme 现价读取**

读取：

```solidity
FOURMEME._tokenInfos(token)
```

用 `lastPrice` 作为 FourMeme 合约给出的 X18 现价口径；`lastPrice == 0` 时返回 `0`。第一版不额外接入 quote asset oracle。

**Step 3: 实现 OpenFour 现价读取**

读取：

```solidity
OPENFOUR_HELPER.getCurveLiquiditySnapshot(token)
```

只用 `snapshot.lastPrice` 作为 OpenFour Helper 给出的合约现价。`snapshot.available == false` 或 `snapshot.lastPrice == 0` 时返回 `0`。

**Step 4: 实现 Flap 现价读取**

读取：

```solidity
FLAP.getTokenV7(token)
```

用 `price` 作为 Flap 合约已经给出的 X18 现价口径；第一版不再用 `quoteTokenAddress` 做额外 USD 转换。

**Step 5: 编译**

```bash
node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715
```

Expected: 验证脚本内置的 via-IR standard-json 编译通过。

**Step 6: 提交**

```bash
git add contracts/Handler.sol
git commit -m "feat: add internal pool price branches"
```

### Task 8: 增加批量查询主入口

**Files:**

- Modify: `contracts/Handler.sol`

**Step 1: 实现 `getTokenPrices`**

```solidity
function getTokenPrices(PriceRequest[] calldata requests) external returns (int256[] memory prices)
```

**Step 2: 加最大长度限制**

```text
MAX_BATCH_SIZE = 20
```

超过时优先选择 revert，避免返回超大数组导致调用方误判。

**Step 3: 单项失败隔离**

每个 item 内部使用 `_safePriceOf` 风格捕获状态，单个 token 失败时返回 `0`，不影响同批其他 token。

**Step 4: 编译**

```bash
node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715
```

Expected: 验证脚本内置的 via-IR standard-json 编译通过。

**Step 5: 提交**

```bash
git add contracts/Handler.sol
git commit -m "feat: add batched Price Handler queries"
```

### Task 9: 增加模拟交易测税入口

**Files:**

- Modify: `contracts/Handler.sol`
- Modify: `contracts/README.md`

**Step 1: 定义测税常量和错误结构**

新增：

```solidity
uint8 private constant TAX_BUY = 1;
uint8 private constant TAX_SELL = 2;
uint8 private constant TAX_TRANSFER = 4;

uint8 private constant STAGE_NONE = 0;
uint8 private constant STAGE_BUY = 1;
uint8 private constant STAGE_SELL = 2;
uint8 private constant STAGE_TRANSFER = 3;
```

并保留接口草案中的：

```solidity
error TaxSimulationResult(
    uint8 statusBits,
    uint8 failedStage,
    uint256 expectedBuyOut,
    uint256 actualBuyOut,
    uint256 expectedSellOut,
    uint256 actualSellOut,
    uint256 transferSent,
    uint256 transferReceived
);
```

**Step 2: 实现 RouteFi Fast Swap 低级调用封装**

封装：

```solidity
function _callSwapBestExactInput(
    QuoteParams memory params,
    uint256 userMinOut,
    address recipient,
    uint256 deadline,
    uint256 value
) internal returns (bool ok, uint256 amountOut)
```

要求：

- 使用低级 `call` 调 `SwapExecutor.swapBestExactInput`，失败时返回 `(false, 0)`，不能让 revert 直接冒泡。
- `BNB -> token` 买入时 `value = params.amountIn`。
- `ERC20 -> BNB/token` 卖出时 `value = 0`，卖出前由 Handler 对 `SwapExecutor` 做 `approve`。
- 解码失败时返回 `(false, 0)`。

**Step 3: 实现买入阶段**

规则：

1. 校验 `request.buyParams.tokenIn` 是 BNB sentinel；不满足时按买入失败处理。
2. 计算买入样本额：
   - `msg.value > 0` 时，要求 `msg.value == request.buyParams.amountIn`，并使用 `msg.value`。
   - `msg.value == 0` 时，使用写死的 `PREFUNDED_TAX_SIMULATION_AMOUNT = 0.001 ether`，不额外查询余额；如果合约预充值余额不足，后续低级 call 自然失败并返回买入失败。
3. 构造 `buyParams` 的 memory 副本，把 `amountIn` 覆盖为最终买入样本额。
4. 调 `_callSwapBestExactInput(buyParams, request.buyMinOut, address(this), request.deadline, sampleAmountIn)`。
5. 买入前后读取目标 token 的 `balanceOf(address(this))`。
6. `actualBuyOut = balanceAfter - balanceBefore`，优先以余额差为准，避免 fee-on-transfer token 的返回值误导。
7. 如果买入失败或 `actualBuyOut == 0`，立即 `revert TaxSimulationResult(0, STAGE_BUY, request.buyExpectedOut, 0, 0, 0, 0, 0)`。

**Step 4: 实现转账阶段**

第一版执行顺序为 `buy -> transfer small part -> sell remainder`。

规则：

1. 如果 `request.flags & TAX_TRANSFER == 0`，跳过。
2. `transferProbe == address(0)` 时使用一个固定不可燃地址，例如 `0x000000000000000000000000000000000000dEaD`，并在 README 说明。
3. `transferBps == 0` 时默认用 `1000` bps，也就是买入数量的 10%；超过 `10000` 时按 `10000`。
4. 读取 `transferProbe` 转账前后余额。
5. 使用低级 `call` 调 ERC20 `transfer(transferProbe, transferSent)`。
6. 转账失败时记录 `failedStage = STAGE_TRANSFER`，保留买入结果，不覆盖买税。
7. 转账成功时设置 `statusBits |= TAX_TRANSFER`，记录 `transferReceived = probeAfter - probeBefore`。

**Step 5: 实现卖出阶段**

规则：

1. 如果 `request.flags & TAX_SELL == 0`，跳过。
2. 卖出数量使用 Handler 当前剩余 token 余额。
3. 构造 `sellParams` 的 memory 副本，把 `amountIn` 覆盖为当前剩余 token 余额，避免前端传入的卖出数量和转账后的余额不一致。
4. 如果 `request.sellExpectedOut == 0`，先用覆盖后的 `sellParams` 调 `QuoteEngine.quoteBestExactInput.staticCall` 得到 `expectedSellOut`；失败时 `expectedSellOut = 0`，但仍继续尝试实际卖出。
5. 如果 `request.sellExpectedOut > 0`，直接使用请求值作为 `expectedSellOut`；调用方必须保证它对应的是当前剩余 token 的 quote。
6. 卖出前先低级调用 ERC20 `approve(SwapExecutor, sellAmount)`；如果直接 approve 失败，可以尝试 `approve(0)` 后再次 approve；仍失败时记录 `failedStage = STAGE_SELL`。
7. 调 `_callSwapBestExactInput(sellParams, request.sellMinOut, address(this), request.deadline, 0)`。
8. 用 quote/native 余额差计算 `actualSellOut`。
9. 卖出失败时保留已测得的买入和转账结果，最后仍通过 `TaxSimulationResult` 返回部分结果。

**Step 6: 最终统一 custom error 返回**

不论全部成功还是部分失败，最终都执行：

```solidity
revert TaxSimulationResult(
    statusBits,
    failedStage,
    request.buyExpectedOut,
    actualBuyOut,
    expectedSellOut,
    actualSellOut,
    transferSent,
    transferReceived
);
```

前端通过 ABI 解码 custom error，不解析字符串。

**Step 7: 编译**

```bash
node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715
```

Expected: 验证脚本内置的 via-IR standard-json 编译通过。

**Step 8: 更新 README**

记录：

- `simulateTokenTaxes` 只能用 `staticCall/eth_call`。
- Handler 视角模拟和用户 EOA 真实交易可能不同。
- 测税 BNB 样本资金来源：前端传 `msg.value` 时使用 `msg.value`；`msg.value == 0` 时使用合约预充值余额中的固定 `0.001 BNB` 样本额。
- 买入成功但卖出/转账失败时仍会返回买入部分结果。
- 前端必须从 custom error data 解码结果。

**Step 9: 提交**

```bash
git add contracts/Handler.sol contracts/README.md
git commit -m "feat: add simulated tax checks to price handler"
```

### Task 10: 增加本地验证脚本

**Files:**

- Create: `contracts/scripts/validate-routefi-price-handler.mjs`
- Modify: `contracts/README.md`

**Step 1: 写验证脚本**

脚本功能：

1. 用 viem 调用或复刻 `Handler` 的 RouteFi 分支读取 ARX。
2. 读取 GeckoTerminal simple price。
3. 输出：
   - Handler 返回的 USD X18 价格
   - 本地复刻 route + pool spot 的 USD X18 价格
   - GeckoTerminal price
   - spot 与 GeckoTerminal 的 deviation bps
4. 预留内盘 token 参数，后续用真实 FourMeme / OpenFour / Flap 样本验证。
5. 预留 tax simulation 参数，后续用真实 fee-on-transfer token 验证 custom error 解码。
6. 增加纯数学测试向量，覆盖 `mulDiv`、decimals 缩放和 V3/CL `sqrtPriceX96` 方向换算：
   - decimals 相同。
   - token0 decimals > token1 decimals。
   - token0 decimals < token1 decimals。
   - 正向和反向价格。
   - denominator 为 0 或 decimals 异常时返回 `0`。

**Step 2: 运行验证脚本**

```bash
node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715
```

Expected:

```text
spot price 与 GeckoTerminal 偏差处于展示参考价可接受范围；实际 bps 会随行情、RPC 区块和 GeckoTerminal 更新延迟变化。
```

**Step 3: 提交**

```bash
git add contracts/README.md contracts/scripts/validate-routefi-price-handler.mjs
git commit -m "test: add RouteFi Price Handler validation script"
```

### Task 11: 文档同步和最终审查

**Files:**

- Modify: `docs/plans/README.md`
- Modify: `docs/project-status.md`
- Modify: `docs/todo.md` if needed

**Step 1: 更新计划状态**

计划执行完成后，把本计划状态从 `待审核/待执行` 改为 `已执行`。

**Step 2: 更新项目状态**

记录：

```text
RouteFi Handler 合约已新增到根目录 contracts/，可通过 QuoteEngine route + 池子状态 + Chainlink BNB/USD 返回链上参考现价。
同一合约通过 `detectTokenPoolTypes` 批量检测代币池子类型并返回 `int256[]`，通过 `getTokenPrices` 批量查询代币现价并返回 USD X18 `int256[]`，调用参数通过 `PriceKind` 区分 RouteFi / FourMeme / OpenFour / Flap 现价来源；`simulateTokenTaxes` 只供前端 `staticCall/eth_call` 模拟买税、卖税和转账税，并通过 custom error 返回完整或部分结果。
```

**Step 3: 清理过时内容**

旧的“内盘通过各自合约现价”前端计划已由本合约计划统一承接，不再保留独立计划文件；执行完成后只需要确认计划索引和项目状态仍指向 PriceHandler 合约计划。

**Step 4: 最终验证**

```bash
node contracts/scripts/validate-routefi-price-handler.mjs 0xd5f6ef5deabe61e6d5cdb49bfb6f156f2c1ca715
git diff --check
```

Expected:

```text
编译通过，验证脚本输出价格，diff 无空白错误。
```

**Step 5: 提交**

```bash
git add docs/plans/README.md docs/project-status.md docs/todo.md
git commit -m "docs: record RouteFi Price Handler contract status"
```

## 验收标准

1. `contracts/Handler.sol` 可独立编译。
2. `detectTokenPoolTypes` 能批量检测 FourMeme / Flap owner、OpenFour `tokens()` + `tokenPhase()`，并返回每个 token 的 `int256` 池子类型编码。
3. `getTokenPrices([{ kind: ROUTEFI, token }])` 能在 BSC `eth_call` 返回结果，不需要钱包签名。
4. `getTokenPrices` 能批量返回多个 USD X18 `int256` 价格，并限制最大批量长度。
5. `getTokenPrices` 对 `FOURMEME`、`OPENFOUR`、`FLAP` 具备合约分支；内盘价格按各自合约已给出的 X18 现价口径返回，不额外接入 USDT/USD 或 USDC/USD oracle，OpenFour 价格分支只读 helper `lastPrice`。
6. ARX 实测 RouteFi spot 价和 GeckoTerminal 偏差保持在展示参考价可接受范围。
7. `simulateTokenTaxes` 只能通过 `staticCall/eth_call` 使用，真实发送交易不是支持路径。
8. `simulateTokenTaxes` 全部成功时通过 `TaxSimulationResult` custom error 返回买入、卖出、转账三段 expected/actual 值。
9. 买入成功但卖出或转账失败时，`simulateTokenTaxes` 仍通过 `TaxSimulationResult` 返回已测得的买入结果和失败阶段。
10. 买入失败时，`simulateTokenTaxes` 返回 `failedStage = STAGE_BUY`，不继续卖出和转账。
11. `simulateTokenTaxes` 第一版只接受 BNB sentinel 作为买入输入；传入任意 ERC20 `tokenA` 作为初始输入时，必须返回买入失败而不是假装能读取用户余额。
12. 开启转账税测试后，卖出阶段的 `expectedSellOut` 必须和转账后剩余 token 数量匹配；如果请求未传 `sellExpectedOut`，合约应在卖出前重新 quote。
13. 前端验证脚本能 decode `TaxSimulationResult`，不使用字符串切割。
14. 合约公开价格返回值只保留价格数组，不返回 RouteFi raw quote、fee-adjusted quote 或 route 详情。
15. 0.8% UI 偏移不进入合约。
16. QuoteEngine 返回失败、route 为空、协议不支持、oracle 过期或异常、token decimals 异常、池子状态无效时返回 `0`，不伪造价格。
17. 合约和 README 明确声明第一版只支持 BSC。
18. `simulateTokenTaxes` 同时覆盖 `msg.value > 0` 和 `msg.value == 0` 两种路径；`msg.value == 0` 时使用固定 `0.001 BNB` 预充值样本额。
19. `mulDiv`、decimals 缩放和 V3/CL `sqrtPriceX96` 方向换算有验证脚本测试向量覆盖，不能只依赖编译通过。

## 风险和后续

- Spot price 容易被短时交易操纵，当前只用于前端展示参考价。
- 模拟测税是 Handler 合约视角，不等于用户 EOA 视角；结果只作为用户参考展示，允许存在 RouteFi 重选路线、滑点和池状态变化带来的差异。
- `msg.value == 0` 的预充值模式使用固定 `0.001 BNB` 样本额；部署后只需要手动预充值少量 BNB，`eth_call` 不会消耗该余额，余额不足时模拟买入失败并展示“模拟失败”。
- 不建议把固定样本额降到 `0.00001 BNB` 这类 dust 级别；买入输出、默认 10% 转账税样本和卖出剩余数量都可能因 token decimals、池子最小输出或舍入变成 `0`，导致测税频繁失败或参考价值下降。
- 模拟测税必须通过 custom error ABI 解码返回值；普通 revert、out-of-gas 或 RPC 节点限制应展示为“模拟失败”，不能当作税费为 0。
- 任意 ERC20 `tokenA -> tokenB` 的综合路径实际到账损耗不在第一版 Handler 测税范围内；如果后续要做，应单独规划路径综合模拟，避免和目标 token 买/卖/转账税混在一个接口里。
- 如果未来要给链上交易保护或风控使用，需要新增 TWAP 版本。
- 批量 token 价格查询必须限制长度；前端仍应分批调用，不能一次塞入过多 token。
- 如果 QuoteEngine ABI 或返回 tuple 布局变化，Handler 需要同步更新低级解码逻辑。
- FourMeme / OpenFour / Flap 第一版按各自合约已给出的 X18 现价口径返回，不额外接入 USDT/USD 或 USDC/USD oracle；如果后续真实样本证明不是 USD X18 口径，应先补充 quote asset 转换规则。
- 如果未来恢复多链，需要新增独立合约或把 BSC 常量改为构造参数和链级部署配置。
