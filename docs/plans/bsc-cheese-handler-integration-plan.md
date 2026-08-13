# BSC Cheese 内盘交易接入计划

状态：范围已收敛；Handler 候选与 BSC 主网只读验证已通过，前端尚未接入，新 Handler 尚未部署。

更新时间：2026-08-13

## 1. 本期目标

本期只完成 BSC（chainId `56`）Cheese 内盘交易接入：

1. 新 Handler 批量识别仍在 Cheese 曲线中的 token，并提供 USD 展示现价；
2. 前端根据 Handler 返回的池类型进入 Cheese 模式；
3. 支持使用该内盘池指定的募集币精准输入买入 Cheese token；
4. 支持 Cheese token 精准输入卖出为该内盘池指定的募集币；
5. 复用现有内盘的交易详情、授权、Gas、提交、pending 和 receipt 生命周期；
6. Cheese 已发射后自动退出 Cheese 模式，重新走 RouteFi。

本期明确不做：

- 不接入 Robinhood；
- 不支持 Exact Output；
- 不修改 FourMeme、OpenFour、Flap、RouteFi 或 `evm-v2-child` 的既有交易规则；
- 不执行部署、充值、生产切换或真实 Cheese 买卖；这些链上动作均需用户在对应阶段另行明确授权；
- 不提取当前生产 Handler 的 BNB。旧 Handler 提现不属于本计划，已准备的脚本保持不调用，未来只按用户新的明确命令处理。

## 2. Handler 与前端分别负责什么

### 2.1 Handler 负责识别池类型

新 Handler 在现有枚举末尾追加 `CHEESE = 4`，不改变既有 `0/1/2/3`：

- `0`：RouteFi；
- `1`：FourMeme；
- `2`：OpenFour；
- `3`：Flap；
- `4`：Cheese 进行中内盘。

Cheese 识别同时要求：

1. token 的 `configurator()` 等于 BSC Cheese PoolManager；
2. `getBondingCurvePoolByToken(token)` 能返回有效池；
3. 返回的 `pool.token` 与输入 token 相同；
4. `pool.state == 0`。

`pool.state == 1` 表示已经发射，Handler 返回 `0`，前端按现有 RouteFi 处理。识别不依赖
`owner()`，也不由前端猜测 token 是否属于 Cheese。

### 2.2 前端仍需认识 kind `4`

Handler 返回 `4` 只解决“它是什么池”的判断。前端还需要把 `4` 映射成 Cheese 模式，才能选择
Cheese 的报价 ABI、交易 calldata、目标合约和授权 spender。

因此处理链路是：

```text
新 Handler 返回 kind 4
  -> 前端选择 Cheese 模式
  -> 读取 Cheese 池资料
  -> 调 Cheese 官方报价
  -> 构建 Cheese 官方买卖交易
```

如果只更新 Handler、不增加前端 Cheese 分支，页面虽然能检测到 `4`，但不会自动知道应调用哪个
Cheese 方法。所有新增分支必须显式处理 `cheese`，不得借用 FourMeme、OpenFour 或 Flap 的默认
分支。

### 2.3 为什么还需要 `fundManager`

PoolManager 的接口分成两类：

- 用 token 查池：`getBondingCurvePoolByToken(token)`；
- 报价和交易使用池返回的 `fundManager`：
  `quoteBuyBondingCurve(fundManager, ...)`、`quoteSellBondingCurve(fundManager, ...)`、
  `buyBondingCurve*(fundManager, ...)`、`sellBondingCurve(fundManager, ...)`。

所以 `fundManager` 不是另一种池识别方式，也不是取代 Handler。正确流程是：Handler 先判断
token 属于 Cheese，前端随后读取一次池资料并保存其中的 `fundManager`，后续官方报价和交易都用
这个值。

### 2.4 对照 FourMeme / Flap 后的复用结论

本计划以当前已经运行的 FourMeme / Flap 内盘链路为模板，不另建一套 Swap 页面状态机：

| 环节 | FourMeme 当前实现 | Flap 当前实现 | Cheese 设计 |
| --- | --- | --- | --- |
| Handler 池类型 | kind `1` | kind `3` | 在末尾追加 kind `4` |
| 池资料来源 | TokenManager `_tokenInfos(token)` | Portal `getTokenV7(token)` | PoolManager `getBondingCurvePoolByToken(token)` |
| 实际募集币 | `_tokenInfos()[1]` | `quoteTokenAddress` | `pool.quoteToken` |
| 报价入口 | Helper `tryBuy` / `trySell` | Portal `quoteExactInput` | PoolManager `quoteBuyBondingCurve` / `quoteSellBondingCurve` |
| 可交易状态 | `status == 0` | `status == 1` | `state == 0` |
| 交易 target / spender | TokenManager / TokenManager | Portal / Portal | PoolManager / PoolManager |
| 页面数据流 | init 聚合 + amount-refresh 聚合 | init 聚合 + amount-refresh 聚合 | 复用相同两阶段结构 |
| 交易详情 | `InternalQuoteDetails` | `InternalQuoteDetails` | 继续复用，不新增面板 |
| Exact Output | 现有实现支持 | 不支持 | 与 Flap 一样明确禁用 |

从两套现有实现借鉴的核心不是复用其 ABI 或 calldata，而是复用以下基础设施：

1. selection 阶段由 Handler 批量确定内盘类型；
2. init 阶段读取平台真实池资料、纠正非内盘侧币种并预热 allowance；
3. amount-refresh 阶段把池状态、官方报价、进度和可选税率合并进一个
   `AggregateReadPlan`；
4. 报价结果继续进入现有 preview、详情、授权、Gas、提交、pending、receipt 和余额刷新链路；
5. 平台 ABI、状态值、募集币匹配规则和最终交易方法必须使用 Cheese 独立分支，不能让最后一个
   `else` 默认落到 Flap 或 OpenFour。

FourMeme / Flap 目前同时存在页面 mode 与 registry quote source 两条适配路径。Cheese 仍需同时
接入这两个入口，但池 tuple 解析、runtime 校验、详情映射和 `raw` quote 构造应放在共享的 Cheese
model 中，避免两条路径各写一份业务规则后发生偏差。

## 3. 募集币规则与当前 BSC 快照

每个 Cheese 内盘实际使用的募集币只能以
`getBondingCurvePoolByToken(mainToken).quoteToken` 为准，前端和 Handler 都不得固定写成 BNB：

- `quoteToken` 为零地址时，募集币是 BSC 原生 BNB；
- `quoteToken` 为非零地址时，募集币是该地址对应的 ERC-20；即使该地址是 WBNB，也按 ERC-20
  处理，不能擅自替换成原生 BNB；
- 买卖币对必须是 `quoteToken -> Cheese token` 或 `Cheese token -> quoteToken`；
- 不在 Cheese 交易前后自动拼接 RouteFi，把用户选择的其他币兑换成募集币。

这里需要与 FourMeme / Flap 的通用 WBNB/BNB 展示等价规则区分开：Cheese 的交易匹配必须使用
kind-aware 规则，零地址才是原生 BNB，任何非零地址都精确匹配 ERC-20。Handler 在把 WBNB
现价换算成 USD 时可以复用 BNB/USD 锚点，但这不改变交易支付资产和 allowance 语义。

当 Handler 已识别出 Cheese、但用户当前选择的另一侧不是 `pool.quoteToken` 时，行为沿用现有
FourMeme / Flap init：解析池指定募集币并自动替换非 Cheese 一侧，然后以新币对重新初始化。
这只是 UI 币对归一化，不是把原币通过 RouteFi 自动换成募集币；旧报价、旧 match 和旧 allowance
结果必须同时失效。

PoolManager ABI 为不同 `quoteToken` 提供独立曲线配置。“平台允许的 ERC-20 币种”不代表当前
已经存在对应的活跃曲线池，但实现不能据此把募集币写死为 BNB。

在 BSC block `115686016` 的只读快照中：

- 原生 BNB 对应的 bonding-curve config 为 `active=true`；
- PoolManager 当前返回的其他允许币种，其 bonding-curve config 均为 `active=false`；
- 当时全部 `352` 个 bonding-curve 池的 `quoteToken` 都是原生币零地址，没有 ERC-20
  募集池。

以上只是当前主网样本状态，不是产品或代码中的固定限制。本期按池指定募集币实现：

```text
pool.quoteToken -> Cheese token
Cheese token -> pool.quoteToken
```

当前六个样本覆盖原生 BNB 分支；ERC-20 募集币分支必须通过 mock/state override 单测验证
allowance、`value=0`、decimals、余额与 calldata。未来出现真实 ERC-20 募集池时，再补一条主网
只读样本回归，不需要改变交易模型。

若非零 `quoteToken` 不在合并后的正式 token 列表中，复用现有
`resolveInternalListingToken` / `registerInternalListingToken` 流程：只读校验非空 `symbol` 和
`0..255` 的整数 `decimals`，创建仅本会话可见并标记“内盘”的临时代币，不写入用户自定义代币。
正式列表后续出现同地址时必须覆盖临时元数据。由于 quote token 要先从池 tuple 得到，这个额外
metadata 读取只在未知 ERC-20 首次进入时发生，不进入每轮报价轮询。

## 4. 已验证的链上事实

- BSC Cheese PoolManager：`0xD9CcE715619fA9082d21375B6B37A3a0d99138F4`；地址来自
  Cheese 官方前端产物，EIP-55、主网 runtime 和关键 selector facet 已只读验证。
- 当前生产 Handler：`0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8`；在新 Handler
  完成部署验收并由用户批准切换前保持不变。
- 候选 Handler 使用 Solidity `0.8.34`、optimizer runs `200`、`viaIR`、无 CBOR metadata；
  runtime 为 `21751` bytes，低于 EIP-170 的 `24576` bytes 上限。
- 候选对四个进行中样本返回 kind `4`，对两个已发射样本返回 kind `0`；既有
  FourMeme/OpenFour/Flap/RouteFi 回归仍为 `1/2/3/0`。
- 四个进行中样本的 Handler USD spot 与同区块储备价格乘 BNB/USD 一致；实际成交预估仍来自
  PoolManager 官方 quote，Handler spot 不参与 `minOut` 或 calldata。
- Handler 的 Cheese 现价实现读取池返回的真实 `quoteToken`：原生 BNB 使用 BNB/USD，ERC-20
  募集币使用现有 quote-token/USD 换算，不把募集币固定为 BNB。

固定回归样本：

| token 地址 | 状态 | 税率样本 | Handler 预期 |
| --- | --- | --- | ---: |
| `0x6977804F1B60068Fd2F575BfD647a90739c36666` | 进行中 | 无税 | 4 |
| `0xD012eb2C6bae391DF55cce8Fdd3D642311d66666` | 进行中 | 无税 | 4 |
| `0xC1ECb71022d432f2DAdF40851784769491df6666` | 进行中 | 1%/1% | 4 |
| `0xefE808cd97c534aC6925786c0865c76c528C6666` | 进行中 | 2%/2% | 4 |
| `0xC767435d71CffD97201b5993f668ffDFD7E16666` | 已发射 | 2%/2% | 0 |
| `0xdF7F7831650474ACaF3ae8fa36a4348D3Dc46666` | 已发射 | 无税 | 0 |

只读复现命令：

```bash
pnpm run validate:handler:bsc:cheese:candidate
```

该命令只编译候选并执行 `eth_call` / state override，不读取私钥、不签名、不广播交易。
2026-08-13 本次计划复核在 BSC block `115688834` 再次通过：runtime `21751` bytes、六样本
`4/4/4/4/0/0`、既有模式 `1/2/3/0`、20 项批量检测/现价及双向官方 quote 均正常。

## 5. RPC 与数据流设计

### 5.1 选币和展示现价

```text
选币
  -> 现有 selection AggregateReadPlan
     -> 新 Handler.detectTokenPoolTypes(address[])
  -> 现有价格调度器
     -> 新 Handler.getTokenPricesV2(... kind=4 ...)
```

批量识别和批量现价继续使用 Handler，不为每个 token 新建单独 RPC。Handler 调用失败时不猜测
为 Cheese。

### 5.2 首次进入 Cheese 模式

首次命中 kind `4` 后执行一次 Cheese init 聚合读取：

- `getBondingCurvePoolByToken(mainToken)`；
- 输入资产为 ERC-20 时，读取该输入资产对 PoolManager 的 allowance。

处理顺序沿用 FourMeme / Flap，但 Cheese 使用自己的募集币匹配规则：

1. 校验 `pool.token == mainToken`、`pool.state == 0`、`fundManager != 0`；
2. 从 `pool.quoteToken` 解析真实募集币；
3. 若当前非 Cheese 一侧不匹配，先清空 quote、executable、match 和 init state，再自动替换该侧
   token 并直接结束本轮 init；新 token 触发的新 init 才能写入 runtime 和 allowance cache；
4. 若募集币未知，只在这里补一次严格 metadata 读取并注册 session-only 内盘 token；
5. 当前币对已精确匹配后，才接受本轮 allowance 结果和 Cheese runtime。

最终 init 必须确认：

- `pool.token == mainToken`；
- `pool.state == 0`；
- `pool.quoteToken` 与归一化后的募集币一致；零地址只匹配原生 BNB，非零地址精确匹配对应
  ERC-20，不套用 WBNB/BNB 等价判断；
- `fundManager` 非零。

通过后把 `pool.index`、`fundManager`、`token`、`quoteToken`、`state`、`tokenType`、
`listedAt` 及详情计算所需的池字段保存为窄 `CheeseRuntime`。`InternalModeInitState` 增加可选
`cheeseRuntime`，不把 Cheese 数据塞进 `openFourRuntime`。

`internalModeInitKey` 必须继续包含 chain、mode、主 token、募集币、方向、tokenIn、tokenOut 和
owner，并校验 `isSell` 对应的页面主 token 一侧。切币、换向或切链时先立即清空旧 match/init，
迟到的 init 结果只能在 key、方向和主 token 仍一致时落盘，避免旧方向把同一 token 写到两侧。

### 5.3 金额报价刷新

有了 init 保存的 `fundManager` 后，每次金额刷新用一个 `AggregateReadPlan` 合并：

- 重新读取 `getBondingCurvePoolByToken(mainToken)`；
- 当前方向的 `quoteBuyBondingCurve(fundManager, amountIn)` 或
  `quoteSellBondingCurve(fundManager, amountIn)`；
- `bondingCurveProgressBps(fundManager)`；
- `bondingCurveGraduationQuote(fundManager)`；
- 当 init 池类型表明需要时，读取 token 可选税率。

首次进入时必须先取得 `fundManager`，所以 init 与第一次金额报价是前后两个步骤；之后每次金额
刷新只需一次顶层聚合 RPC。若重读结果中的 `fundManager`、quote token 或 state 与 init 快照
不一致，立即丢弃本轮报价并重新执行 Handler 检测和 Cheese init。

池资料、官方 quote、进度和募集目标属于核心结果，`allowFailure=false`；税率属于增强详情，
`allowFailure=true`。构建报价前再次校验 `pool.index/token/quoteToken/fundManager/state`，任一漂移
都不接受同批次的官方 quote。刷新继续使用现有 request key / latest-wins 机制，切币、换向、滑点
或金额变化后的迟到结果不能覆盖当前页面。

余额和 Gas Price 继续复用现有独立 readiness，不增加 Cheese 专属轮询。

### 5.4 RPC 数量边界

- token 列表池识别：复用一次 Handler 批量 `detectTokenPoolTypes`；
- token 列表展示现价：复用一次 Handler 批量 `getTokenPricesV2`；
- 首次进入：一次 Cheese init 聚合；仅未知 ERC-20 募集币额外读取一次 metadata；
- 稳态金额刷新：一次顶层 Cheese amount-refresh 聚合；
- 显式提交前的新鲜报价：沿用 registry submit re-quote，仅在用户提交时发生，不加入轮询。

Handler 负责批量识别和展示 spot，不替代 PoolManager 的成交 quote。这样既减少列表阶段 RPC，
也不会错误地用储备 spot 构造 `minOut`。

## 6. 前端实施范围

### 6.1 类型和 BSC 注册

- `InternalPoolKind`、`HandlerPoolKind`、`HandlerPriceKind`、`SwapMode` 和 `QuoteSourceId` 追加
  `cheese` / kind `4`；
- 只在 BSC registration 的 `internalPools` 中启用 Cheese；
- `handler-pool-types.ts` 和 `handler-prices.ts` 都显式把 Cheese 映射到价格 kind `4`；
- 本地选择优先级保持“现有内盘 -> `evm-v2-child` -> RouteFi”，只增加 Cheese 这一种内盘。

### 6.2 Cheese 独立模块

在现有内盘目录新增 Cheese 专属配置、ABI、model、quote source 和 mode：

- PoolManager 地址只登记 BSC 已验证地址；
- model 负责严格解析 17 字段 pool tuple，并生成包含 `fundManager` 的窄 runtime；
- resolver 使用池返回的真实 `quoteToken` 匹配募集币，不维护 BNB 或 ERC-20 募集币白名单，
  也不复用其他平台的 native/wrapped 等价规则；
- amount refresh 使用官方 Exact Input quote；
- final trade 使用 Cheese 自己的 calldata；
- lazy loader 保证 Cheese 代码不会进入其他链的首屏路径。

建议模块边界：

| 模块 | 职责 |
| --- | --- |
| `cheese-contracts.ts` | BSC PoolManager 地址及 chain capability 获取 |
| `cheese-init-abi.ts` | pool、progress、graduation 等只读 ABI |
| `cheese-quote-abi.ts` | `quoteBuyBondingCurve` / `quoteSellBondingCurve` |
| `cheese-trade-abi.ts` | 两个 buy 方法、`sellBondingCurve` 及 `AutoFinalizeAborted` error |
| `cheese-token-tax.ts` | 可选的 `BUY_TAX_BPS` / `SELL_TAX_BPS` 解析 |
| `cheese-quote-model.ts` | pool/runtime 规范化、详情公式、漂移校验和统一 raw quote 类型 |
| `cheese-quote-source.ts` | registry 检测与显式提交前重报价适配 |
| `features/swap/modes/cheese/cheese-mode.ts` | init/amount 聚合计划与页面报价适配 |

`cheese-mode.ts` 和 `cheese-quote-source.ts` 必须调用同一组 model/mapper，不分别复制状态判断、
募集币规则或详情公式。页面稳定轮询走 mode 聚合路径；quote source 保留给现有 registry 选择和提交
前重报价，不另起定时器。

以下公共分发点必须增加显式 Cheese 分支：

- Handler 池类型与价格 kind 映射；
- quote source registry 与内部模式 loader；
- init 与 amount-refresh 调度；
- allowance spender；
- final trade calldata；
- 内盘状态判断、Exact Input 限制和原生币 MAX Gas 预算。

分发逻辑使用穷尽检查；新增类型后不得通过最后一个 `else` 默认落到 OpenFour 或 Flap。

对应现有文件的最小改动面：

| 现有位置 | 只增加的 Cheese 接入点 |
| --- | --- |
| `config/chain-registration.ts`、`config/registrations/bsc.ts` | 类型及 BSC-only capability |
| `domains/handler/handler-types.ts`、`handler-pool-types.ts`、`handler-prices.ts` | kind `4` 检测/价格映射 |
| `internal-pool-contracts.ts`、`internal-pool-resolver.ts` | PoolManager 配置和严格 quote token 解析 |
| `orchestration/local-selection.ts` | `cheese` mode/match，不改变既有优先级 |
| `page/internal-mode-loaders.ts` | Cheese lazy module |
| `page/use-internal-mode-init-effect.ts`、`swap-page-types.ts` | init 分支、币对归一化和 runtime |
| `page/swap-refresh-runtime.ts` | Cheese amount-refresh 分支 |
| `internal-trade-plan.ts`、`swap-internal-allowance.ts` | calldata、target、spender、allowance |
| `approval-spender-registry.ts` | 展示/管理 PoolManager 授权 |
| `swap-quote-status-helpers.ts`、`native-max-amount.ts` | `state == 0` 与原生买入 Gas 预算 |
| `quote-source.ts`、详情组件/asset manifest | `cheese` 详情类型、route label；有正式素材才登记图标 |

不修改 FourMeme / Flap ABI、报价模型和交易方法。若为穷尽分发新增公共 helper，只做类型安全的
机械扩展，不趁本次接入重构其他模式。

### 6.3 通用交易详情复用

继续使用现有 `QuoteDetails` / `InternalQuoteDetails`，不创建 Cheese 专属详情面板：

| 通用字段 | Cheese 数据源 |
| --- | --- |
| 状态/发射时间 | `pool.state` / `pool.listedAt` |
| 进度 | `bondingCurveProgressBps(fundManager) / 100` |
| 可售数量 | `max(reserveBase - max(initialBase - totalSellingBase, 0), 0)` |
| 已募集数量 | `max(reserveQuote - initialQuote, 0)` |
| 募集目标 | `bondingCurveGraduationQuote(fundManager)` |
| 买卖税 | 已验证税币的 `BUY_TAX_BPS` / `SELL_TAX_BPS`；读取失败只隐藏税率 |
| 最小接收 | `floor(officialQuote * (10000 - slippageBps) / 10000)` |

募集数量、募集目标、报价和余额统一使用池指定 `quoteToken` 的 decimals 与 symbol 格式化；不得
按 BNB 的 18 位精度或符号写死。

当前样本中 `tokenType == 3` 对应税币，amount plan 只为该类型加入可失败税率读取；无税类型不为
每轮报价增加两次无意义调用。详情只展示正税率，买入显示 buy tax、卖出显示 sell tax，并把方向
税率交给现有自动滑点策略。PoolManager 官方 quote 始终是输出基数，不能手工再扣一次税；实现前
需要用 1%/2% 固定样本的 `eth_call` 模拟确认官方 quote 与最终到账口径，若发现税已完全计入，
只保留展示而不重复扩大扣减。

## 7. Exact Input 交易设计

### 7.1 使用池指定募集币买入

- target：Cheese PoolManager；
- 参数中的池标识：init 保存的 `fundManager`；
- `amountIn` 使用用户输入的募集币数量；
- `minTokensOut` 由官方 quote 和用户滑点计算；
- 按 Cheese 官方前端语义优先构建 `buyBondingCurveAndGraduate`；若提交前模拟明确返回
  `AutoFinalizeAborted`，才在未广播任何交易的前提下改用 `buyBondingCurve`，重新执行模拟和 Gas
  估算；其他 revert 不允许宽泛回退；
- 当 `quoteToken` 为零地址时，输入资产必须是 BNB，交易 `value=amountIn`，不需要募集币
  allowance；
- 当 `quoteToken` 为非零地址时，输入资产必须是该 ERC-20，approve spender 为 PoolManager，
  交易 `value=0`，复用现有精准/无限授权及 reset 流程。

### 7.2 token 卖出为池指定募集币

- approve spender 与交易 target 都是 Cheese PoolManager；
- Cheese token allowance 不足时复用现有精准/无限授权及 reset 流程；
- 调用 `sellBondingCurve(fundManager, baseIn, minQuoteOut)`；
- `value=0`；PoolManager 按池的 `quoteToken` 返回原生 BNB 或对应 ERC-20。

### 7.3 共同限制

- Cheese 模式只接受 Exact Input，接收金额输入框设为只读；
- 自定义接收地址禁用；
- 首次不匹配时由 init 自动把非 Cheese 一侧切为池指定募集币；最终 quote/submit 阶段必须精确
  一致，不接受任意币种代付，也不自动执行换币；
- quote、交易计划和 executable identity 必须包含 chain、main token、fund manager、方向、
  quote token、input amount、official quote、slippage 和池状态快照；
- 点击提交前继续使用现有 Gas 估算和余额门禁；旧 quote 或已发射状态不得提交。

### 7.4 报价身份与提交前重验

`CheeseRawQuote` 至少携带：

- `kind: 'cheese'`、match、PoolManager；
- `poolIndex`、main token、精确 `quoteToken`、`fundManager`、`state`；
- input/output/minOutput、方向、quote side；
- 最终选择的 buy method 或 sell method。

提交前 registry 重报价和 final quote 必须继续验证当前 token pair、方向、账户、金额、滑点、init
key 和 runtime 快照。`internal-trade-plan.ts` 增加显式 `raw.kind === 'cheese'` 分支；不得依靠当前
“其余都按 Flap”的末尾返回。spender 与交易 target 都从 Cheese contracts 配置取得，不接受 raw
中任意外部地址覆盖。

买入方法回退只发生在交易尚未广播时。最终方法确定后写入 executable identity；钱包弹窗出现后
不再静默更换 calldata，避免页面展示和实际签名不一致。

### 7.5 原生 BNB 的 MAX 与 Gas

只有 `quoteToken == ZERO_ADDRESS` 的买入使用原生 MAX。不能直接沿用 FourMeme / Flap 当前
`600_000` 的预算：Cheese 官方 `buyBondingCurveAndGraduate` 使用更高 Gas 上限。P1 先以
`800_000` 为已知下限，叠加现有安全余量后将 Cheese 默认预算取整为 `900_000`；成功估算后继续
使用现有 session observed-gas 机制记录更贴近实际的预算；Cheese profile 取
`max(900_000, observedWithHeadroom)`，不能因一次较低估算跌破安全下限。

MAX 金额计算必须先预留 Gas 再作为 `value`，并分别覆盖普通 buy、可能触发 graduate 的 buy 及
`AutoFinalizeAborted` 回退。ERC-20 募集币买入和 Cheese token 卖出不走原生 MAX 分支。

## 8. 对现有功能的隔离措施

1. 前端开发期间 `BSC_HANDLER_PROFILE.address` 保持当前生产 Handler，不提前启用 kind `4`；
2. Cheese 只追加到 BSC capability，其他链配置不变；
3. FourMeme/OpenFour/Flap/RouteFi/V2 子币的 ABI、target、spender 和交易代码不改；
4. Cheese init 或 quote 读取失败时显示不可报价并允许重试，不静默改走其他内盘交易；
5. Cheese quote token 匹配采用独立的精确策略，不改变 FourMeme / Flap 当前 WBNB/BNB 展示和
   支付行为；
6. 只有 Handler 重新检测为 kind `0` 时，已发射 Cheese 才进入 RouteFi；池重读先发现 state 漂移
   时只使当前 quote 失效并触发重新 selection，不在报价函数内直接猜测 RouteFi；
7. 新 Handler 地址、kind `4` 映射和缓存 schema 必须在同一生产提交原子切换；schema 使用
   `bsc-handler-v5-cheese`，不复用已被 RouteFi SwapExecutor 迁移占用的 `v4`；
8. 切换前保留当前 Handler 地址和前端配置作为回滚点。

## 9. 开发、验证与上线阶段

### P0：已完成的只读验证

- [x] 确认 BSC PoolManager、官方 ABI、六个样本和池状态；
- [x] Handler 追加 kind `4`、Cheese 检测和 USD spot；
- [x] 六样本、20 项批次及既有四类池 state override 回归通过；
- [x] 确认募集币由池的 `quoteToken` 指定；当前主网曲线快照只启用原生 BNB，但实现不写死；
- [x] 对照 FourMeme / Flap 的 selection、init、aggregate quote、详情、allowance 和 final trade
  接入点，确定复用边界。

### P1：前端实现，保持生产配置不变

- [ ] 完成类型、BSC capability、resolver、共享 Cheese model、init runtime、quote source 和 lazy
  mode；
- [ ] 完成池指定募集币的自动归一化、未知 ERC-20 session metadata 和方向竞态保护；
- [ ] 完成通用详情字段映射；
- [ ] 完成原生/ERC-20 募集币买入、token 卖出、按输入资产 allowance 和 final trade；
- [ ] 完成严格的 `AutoFinalizeAborted` 模拟回退和 Cheese 原生 MAX Gas profile；
- [ ] 补齐所有显式分发点及穷尽检查；
- [ ] 不修改当前生产 Handler 地址。

### P2：本地与主网只读验收

- [ ] 单元测试、lint、i18n、build 全部通过；
- [ ] 六个固定样本完成选币、价格、详情和双向官方报价；
- [ ] 完成买入两种方法的模拟分支、原生/ERC-20 募集币分支、卖出 allowance 与 Gas 估算；当前
  没有真实 ERC-20 募集池的分支使用 mock/state override，不伪造主网已验证结论；
- [ ] 对 1%/2% 样本用 `eth_call` / state override 确认官方 quote、模拟到账与税率展示口径，
  排除重复扣税；
- [ ] 回归 FourMeme、OpenFour、Flap、RouteFi 和 V2 子币；
- [ ] 使用本地 `pnpm dev` 和 Control Chrome 验证桌面、移动端；
- [ ] 不签名、不广播真实买卖。

### P3：新 Handler 部署，等待用户命令

- [ ] P1/P2 完成后汇报代码和只读验收结果；
- [ ] 只生成部署 preview，不自动部署；
- [ ] 用户明确确认后才部署新 Handler；
- [ ] 部署后验证 chainId、地址、owner、runtime、关键 selector、六样本和既有模式回归。

### P4：新 Handler 充值，单独等待用户命令

- [ ] 部署验收通过后只生成固定 BNB 充值 preview；
- [ ] 部署许可不等于充值许可；
- [ ] 用户再次明确确认后才充值并验证余额。

充值仅用于保持新 Handler 现有 RouteFi 测税能力，与 Cheese 用户交易资金无关。

### P5：原子切换和稳定观察

- [ ] 新 Handler 已部署、验收和充值后，再切换 Handler address、kind `4` 前端能力及
  `bsc-handler-v5-cheese` schema；
- [ ] 构建和发布后执行生产只读回归；
- [ ] 至少观察 24 小时；出现识别、价格、报价或既有功能回归时立即恢复旧 Handler profile；
- [ ] 观察期间当前生产 Handler 的 BNB 保持不动。

本计划到稳定观察结束即完成。旧 Handler 提现必须作为未来独立任务，等待用户新的明确命令，
不得由本计划中的任何阶段自动触发。

## 10. 测试清单

自动化命令：

```bash
pnpm run validate:handler:bsc:cheese:candidate
pnpm run validate:handler:bsc
pnpm run lint
pnpm run test:unit
pnpm run check:i18n
pnpm run build
```

新增单测至少覆盖：

- kind `4` 检测映射、价格 kind `4`、BSC-only 注册；
- Handler 返回 `4` 后才进入 Cheese，返回 `0` 进入 RouteFi；
- selection 命中 Cheese 后，错误的非内盘侧自动切为 `pool.quoteToken`，不直接降级 RouteFi；
- 未知 ERC-20 募集币严格读取 metadata、仅 session 注册，正式 token 列表覆盖临时项；
- `quoteToken == 0` 精确映射 BNB；非零 WBNB 仍走 ERC-20，不被通用 native/wrapped 等价逻辑
  改写；
- init 读取并缓存 `fundManager`，amount refresh 使用同一值；错误币对导致的第一轮 allowance 不
  写缓存，新币对重跑 init 后才写；
- 快速换向、切币、切链时旧 match/init/quote 立即失效，迟到结果不能覆盖新方向；
- fund manager、quote token 或 state 漂移时旧 quote 失效；
- pool/quote/progress/target 任一核心调用失败则报价失败，税率可选调用失败只隐藏税率；
- mode aggregate 与 registry quote source 使用同一 pool normalizer、详情公式和 raw quote identity；
- 原生募集币买入的 calldata、`value=amountIn` 和免授权路径；
- ERC-20 募集币买入的 calldata、`value=0`、PoolManager spender 和 allowance 路径；
- token 卖出为原生/ERC-20 募集币时的 calldata、target、spender 和 `minOut`；
- `buyBondingCurveAndGraduate` 仅在解码为 `AutoFinalizeAborted` 时模拟回退，任意其他 revert 不
  回退，且回退前不广播；
- Cheese 原生 MAX 预算、observed gas 更新和 Gas 预留后 `value`；
- Exact Output、自定义接收地址与陈旧报价禁止提交；
- 详情进度、可售量、已募集量、目标及 quote token decimals/symbol 的格式化；
- 0%/1%/2% 买卖方向税率、可选读取失败和不重复扣减官方 quote；
- `resolveQuoteReadyStatus` 仅接受 Cheese `state == 0`；
- quote source、mode loader 和 approval spender registry 均显式注册 Cheese；
- FourMeme/OpenFour/Flap/RouteFi/V2 子币行为保持不变。

建议优先复用并扩展现有测试形态：

- `handler-pool-types.test.ts` / `handler-prices.test.ts`；
- `internal-pool-resolver.test.ts` / `internal-listing-token.test.ts`；
- `fourmeme-mode.test.ts` / `flap-mode.test.ts` 对应新增 `cheese-mode.test.ts`；
- `internal-mode-loaders.test.ts` / `internal-trade-plan.test.ts`；
- `quote-details.test.tsx` / `native-max-amount.test.ts` / `approval-spender-registry.test.ts`；
- selection、swap direction 和 submit quote key 的现有竞态测试。

真实部署、充值和买卖均不属于自动化测试，必须在执行当次获得用户明确授权。
