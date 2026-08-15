# BSC Cheese 内盘交易接入计划

状态：P1 前端实现、P1.5 本地迁移工具、P2 本地/主网只读验收、P3 新 Handler 部署、P4 固定充值，
以及 P5 Profile 原子切换、本地真实 RPC 浏览器联调和 24 小时稳定确认均已完成。
新 Handler `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` 已完成链上 runtime、owner、非代理槽、
Cheese 六样本、既有池类型及 funded 测税回归，并已写入当前仓库 Profile。用户于 2026-08-15
确认切换后稳定运行无异常；旧 Handler 的 `0.001 BNB` 已按独立新鲜预览提取并回读为零。
正式发布和发布后生产只读回归仍需以独立外部证据为准。

更新时间：2026-08-15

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
- 部署、充值、前端切换、正式发布和真实 Cheese 买卖必须逐阶段另行明确授权；P3 部署、P4 充值及
  P5 待发布 Profile 切换均已分别取得授权，不代表获得正式发布或真实 Cheese 买卖权限；
- 不在本计划的部署、充值或切换阶段自动提取旧 Handler BNB。该事项已于 2026-08-15 在用户确认
  当次完整新鲜预览后作为独立任务完成，不改变本计划原有授权边界。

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
| 池资料来源 | TokenManager `_tokenInfos(token)` | Portal `getTokenV8Safe(token)` | PoolManager `getBondingCurvePoolByToken(token)` |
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
- 切换前生产 Handler：`0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8`；当前仓库 Profile
  已切换到 `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309`。旧地址的 `0.001 BNB`
  已于 2026-08-15 提取，链上余额为零。
- 当前 Handler 使用 Solidity `0.8.34`、optimizer runs `200`、`viaIR`、无 CBOR metadata；
  runtime 为 `21751` bytes，低于 EIP-170 的 `24576` bytes 上限。
- 当前 Handler 对四个进行中样本返回 kind `4`，对两个已发射样本返回 kind `0`；既有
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
2026-08-13 本次实施复核在 BSC block `115701508` 再次通过：runtime `21751` bytes、六样本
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
| 买卖税 | `tokenType == 3` 使用 `BUY_TAX_BPS` / `SELL_TAX_BPS`；其他模板确认为 0 税；读取失败只隐藏税率 |
| 最小接收 | `floor(officialQuote * (10000 - slippageBps) / 10000)` |

募集数量、募集目标、报价和余额统一使用池指定 `quoteToken` 的 decimals 与 symbol 格式化；不得
按 BNB 的 18 位精度或符号写死。

已验证模板中 `tokenType == 3` 对应税币，amount plan 只为该类型加入可失败税率读取；两个读取都
失败时保持 unavailable 并隐藏税率。`tokenType != 3` 是协议已确认的无税模板，不发起该模板并未
暴露的 `BUY_TAX_BPS` / `SELL_TAX_BPS` 调用；这类方法不存在或直接回滚属于预期能力边界，必须
规范化为买入、卖出、转账税均为“已知 0”，而不是测税失败。详情继续隐藏 0 税率行，但已知 0
必须交给现有自动滑点策略。PoolManager 官方 quote 始终是输出基数，不能手工再扣一次税；实现前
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
8. 切换前保留当前 Handler 地址和前端配置作为回滚点；
9. 本次只复用 BSC 自己已经执行完成的迁移清单，不读取、不修改 Base、Ethereum、Arbitrum 等
   其他链的迁移清单。

### 8.1 BSC 迁移清单只保留一个事实源

现有共享部署、验收和充值工具在 `--chain bsc` 下固定读取
`ca/bsc/migrations/handler-price-v2-mainnet.json`。该 BSC 清单对应的上一轮迁移已经执行完成，用户已
确认其内容可以被本次 Cheese 迁移直接复用；文件名中的 `price-v2` 只作为历史路径保留，不再代表
本次迁移名称。

P1/P2 期间按以下方式收敛：

1. 以 `ca/bsc/migrations/handler-price-v2-mainnet.json` 作为本次唯一活动迁移清单，把内容初始化为
   `migrationId = bsc-handler-cheese-v1`、`chainId = 56`、当前生产 Handler 为 `oldHandler`、
   `newHandler = null`、前端 schema 为 `bsc-handler-v5-cheese`；
2. 将当前 `ca/bsc/migrations/handler-cheese-mainnet.json` 中已经整理好的 Cheese 初始状态合并到
   上述默认 BSC 清单，确认所有读取方切换完成后移除该重复文件，避免部署和提现分别更新两个清单；
3. 将共享 `chains.mjs` 的 BSC `migrationId` 更新为 `bsc-handler-cheese-v1`，否则通用解析器仍会按
   已完成的 `bsc-handler-price-v2` 拒绝新清单；`cheese-handler-migration-config.mjs` 只额外保留
   24 小时稳定观察门禁，不再覆盖 `migrationFile`；
4. 增加只读/fixture 测试，断言 deploy、verify、fund 和未来的 Cheese 旧 Handler 提现工具读取的是
   同一个 `bsc-handler-cheese-v1` 清单，并且 preview 中的迁移标识不会继续误报成上一轮 Price V2；
5. 上一轮 BSC 迁移记录由 Git 历史保留，不另行复制到 Base 或其他链文件，也不在本任务清理其他链
   的已完成清单。

清单复用只是本地部署工具准备，不代表获得部署、充值、切换或提现权限。任何带 `--execute` 的命令
仍然只能在对应阶段收到用户明确命令后运行。

## 9. 开发、验证与上线阶段

### P0：已完成的只读验证

- [x] 确认 BSC PoolManager、官方 ABI、六个样本和池状态；
- [x] Handler 追加 kind `4`、Cheese 检测和 USD spot；
- [x] 六样本、20 项批次及既有四类池 state override 回归通过；
- [x] 确认募集币由池的 `quoteToken` 指定；当前主网曲线快照只启用原生 BNB，但实现不写死；
- [x] 对照 FourMeme / Flap 的 selection、init、aggregate quote、详情、allowance 和 final trade
  接入点，确定复用边界。

### P1：前端实现，保持生产配置不变

- [x] 完成类型、BSC capability、resolver、共享 Cheese model、init runtime、quote source 和 lazy
  mode；
- [x] 完成池指定募集币的自动归一化、未知 ERC-20 session metadata 和方向竞态保护；
- [x] 完成通用详情字段映射；
- [x] 完成原生/ERC-20 募集币买入、token 卖出、按输入资产 allowance 和 final trade；
- [x] 完成严格的 `AutoFinalizeAborted` 模拟回退和 Cheese 原生 MAX Gas profile；
- [x] 补齐所有显式分发点及穷尽检查；
- [x] 扩展 BSC Playwright RPC mock，使其能够返回 Handler kind `4`、Cheese pool/runtime、官方报价、
  allowance、税率和 Gas 结果，供部署前 UI 全链路测试；
- [x] 未修改当前生产 Handler 地址。

### P1.5：BSC 迁移工具准备，只修改本地文件

- [x] 按 8.1 复用默认 BSC 迁移清单并初始化为 `bsc-handler-cheese-v1`；
- [x] 更新共享配置中的 BSC migration id，合并并移除重复的 Cheese 迁移清单，统一
  deploy/verify/fund/withdraw 的读取路径；
- [x] 为清单、迁移 id、旧 Handler、稳定观察门禁和各工具读取路径增加测试；
- [x] 未运行部署、充值或提现 execute，未修改其他链清单。

### P2：本地与主网只读验收

- [x] 单元测试、lint、i18n、build 全部通过；
- [x] 六个固定样本完成选币、价格、详情和双向官方报价；
- [x] 完成买入两种方法的模拟分支、原生/ERC-20 募集币分支、卖出 allowance 与 Gas 估算；当前
  没有真实 ERC-20 募集池的分支使用 mock/state override，不伪造主网已验证结论；
- [x] 对 1%/2% 样本用 `eth_call` / state override 确认官方 quote 与税率，并用共享 model 单测确认
  官方 quote 作为唯一输出基数、不在前端重复扣税；
- [x] 对 `tokenType == 0` 的 `0x6977804F1B60068Fd2F575BfD647a90739c36666` 与
  `0xD012eb2C6bae391DF55cce8Fdd3D642311d66666` 完成 BSC 主网只读复核，确认税率方法不存在是无税
  模板的预期行为；共享 model、自动滑点和 Playwright 均按已知 0 税回归；
- [x] FourMeme、OpenFour、Flap、RouteFi 和 V2 子币的全量单元测试及全量 E2E 回归通过；
- [x] 使用扩展后的 BSC RPC mock/Playwright 验证 Cheese 完整 UI 的桌面、
  移动端交互；Control Chrome 留到新 Handler 部署后的 P5 实链联调，此阶段不声称生产 Handler
  已能返回 kind `4`；
- [x] 未签名、未广播真实买卖；
- [x] `pnpm run validate:handler:bsc` 组合门禁恢复全绿：V2 主网路由验证样本已同步为当前生产
  Token List 的三个 `v2Routing` 条目，地址 checksum、runtime、Router/Factory、Exact Input、
  Exact Output、USD 价格和既有 Cheese/价格/测税/V2 安全 Harness 均通过；未削弱断言或改动
  V2 业务规则。

P2 的主网事实与 UI 验收分开取证：六个真实样本、真实 PoolManager 状态和官方 quote 由
`eth_call/state override` 脚本验证；尚未部署的 Handler 和前端交易生命周期由确定性的 RPC mock
验证。当前没有活跃 ERC-20 募集池不是发布阻塞，只要 ERC-20 分支的 allowance、`value=0`、
decimals、余额、calldata 和详情格式化 mock/state override 测试全部通过；未来出现真实池时补充
主网样本。相反，税率发生重复扣减、非 `AutoFinalizeAborted` 也触发买入回退、既有模式回归失败，
均属于 P2 阻塞，修复前不能进入 P3。

### P3：新 Handler 部署，已完成（2026-08-14）

- [x] P1/P2 完成后汇报代码和只读验收结果；
- [x] 先确认默认 BSC 清单为 `bsc-handler-cheese-v1`、`oldHandler` 是当前生产地址且
  `newHandler == null`，再运行现有 BSC 部署 preview；
- [x] preview 只读取 BSC 网络、owner、nonce、钱包余额、Gas 和预测地址，不签名、不广播；
- [x] preview 必须确认 owner 钱包能够覆盖最大部署 Gas 与后续固定充值预留；余额不足时停止；
- [x] 用户在看到新鲜 preview 后明确下达部署命令，才允许使用同一次 preview 生成的 chain、from、
  predicted contract、creation hash 和 preview hash 确认项执行部署；
- [x] 部署后把结果写入同一个 BSC 清单，并验证 chainId、地址、owner、creation/runtime、关键
  selector、六样本和既有模式回归；
- [x] 此阶段前端生产配置仍指向旧 Handler。

P3 部署事实：

- preview 使用 BSC `56`、owner `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`、nonce `32`，
  预测地址为 `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309`；最大部署 Gas 成本
  `0.0005752692 BNB`，同时保留 P4 固定充值所需 `0.001 BNB`；
- 部署交易 `0xab7862bdce66ffc676ce0fde1d10340f9a0954d841a132393c9e421ea15bb4db`
  已在 block `115725662` 成功确认，部署 value 为 `0`；
- creation hash 为 `0x424ce3ed3fc75133e3a0ebe71b954b9936f72b49cf41c0a2ce2002550b9e77b5`，
  runtime 为 `21751` bytes，hash 为
  `0x0eac32670997e473c890a9cf2fa51ccadf1b1a699dc38fbc480717ed9bca5411`；
- 部署后验证确认 immutable owner、EIP-1967 implementation/admin/beacon 三槽、零余额和提款权限
  门禁均符合预期；Cheese 六样本返回 `4/4/4/4/0/0`，FourMeme/OpenFour/Flap/RouteFi 回归返回
  `1/2/3/0`，20 项批次与关键 PoolManager selector facet 全部通过；
- 部署后专项验证器原先会把未注入 immutable owner 的 runtime 模板与链上 runtime 直接比较，产生
  假阴性；现已统一复用部署编译器并注入冻结 owner，修正后链上验证通过。该问题未影响已部署
  bytecode，部署脚本和独立部署验证器从一开始即使用正确的 owner-patched runtime。

### P4：新 Handler 充值，已完成（2026-08-14）

- [x] 部署验收通过且同一 BSC 清单已有新 Handler 后，只生成固定 BNB 充值 preview；
- [x] 部署许可不等于充值许可；
- [x] 用户再次明确确认后才充值并验证余额。

充值仅用于保持新 Handler 现有 RouteFi 测税能力，与 Cheese 用户交易资金无关。

P4 充值事实：

- fresh preview 锁定 BSC `56`、from `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`、目标
  `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309`、nonce `33`、金额
  `1000000000000000 wei`、空 calldata 和 preview hash
  `0x596988c69d8d15095dfab46b831907b8e7ccc925e7b4a61cdabe3a857f4c36ce`；
- 用户看到 preview 后单独确认充值；交易
  `0x3164f5a9ec0355b5de80c7f6609fc7f9c5cb1075ce66d408b5ecf781d391f58b` 已在 block
  `115728638` 成功确认，精确转入 `0.001 BNB`；
- 充值后真实余额为 `1000000000000000 wei`。Cheese deployed 六样本、RouteFi/内盘价格、KELL
  internal/routed 双向测税、runtime/owner 和 owner/非 owner 提款 `eth_call` 均通过，所有只读验收
  前后余额保持不变；
- 本次没有执行 P5 前端切换、生产发布、旧 Handler 提现或真实 Cheese 买卖。

### P5：原子切换和稳定观察

- [x] 新 Handler 已部署、验收和充值后，在待发布代码中原子切换 Handler address、kind `4` 前端
  能力及 `bsc-handler-v5-cheese` schema；
- [x] 发布前先运行本地 `pnpm dev`，使用实际新 Handler 地址完成 Control Chrome 桌面/移动端只读
  联调；若新地址检测、价格或官方报价失败，不发布；
- [x] 完整 `pnpm run check`、生产构建及 Cheese 专项 Playwright 回归通过；
- [ ] 正式发布后执行生产只读回归并记录独立外部证据；
- [x] 从 `2026-08-14T00:46:57+08:00` 起观察至少 24 小时；用户于 2026-08-15 确认稳定运行
  无异常；
- [x] 稳定确认前旧 Handler BNB 保持不动；稳定确认后仅按独立新鲜预览和用户命令完成提取。

P5 当前事实（更新至 2026-08-15）：

- 原子切换提交为 `a0bacc86ba9aeb3f79c4c2a305bddc93da24d4a0`；当前 Profile、正式 deployment
  manifest 和测试断言统一指向 `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309`，缓存身份为
  `bsc-handler-v5-cheese`；
- deployed Cheese 验证在真实 BSC 快照返回四个进行中样本 kind `4`、两个已发射样本 kind `0`，
  FourMeme/OpenFour/Flap/RouteFi 回归为 `1/2/3/0`；六样本价格、官方买卖报价及 20 项批次通过；
- 本地 `pnpm dev` + Control Chrome 使用真实公共 RPC 导入 Cheesepad
  `0xC1ECb71022d432f2DAdF40851784769491df6666`：BNB 买入和 Cheesepad 卖出均进入
  `data-swap-mode="cheese"` 并返回非零官方报价，1%/1% 税率、进度、剩余可售、已募集、最小接收和
  双向路径均正常；接收输入保持只读，符合 Cheese 仅支持 Exact Input 的边界；
- 桌面端与 `390 × 844` 移动端布局均可见且浏览器无 warning/error；未连接钱包、未请求签名、未广播
  买卖或提现交易；
- 迁移清单已记录仓库前端切换和超过 24 小时的稳定窗口完成；用户确认稳定期无异常。正式发布和
  发布后生产只读回归仍需独立外部证据，`BATCH_EXECUTION_ENABLED` 继续保持 `false`。

旧 Handler 提现未由本计划任何阶段自动触发，而是在稳定确认后作为独立任务取得用户新命令并完成。

### 独立收尾：旧 Handler 提取（2026-08-15）

- 唯一目标为旧 Handler `0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8`；新 Handler
  `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` 未被调用；
- 两个独立 RPC 均确认 chainId `56`、owner
  `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`、runtime hash
  `0xa095dbed26f44d11f8e4fe9a91f567018771242e7cf911d7dc8488e68b21cbcf`、EIP-1967 三个空代理槽
  和 `0.001 BNB` 余额；owner 发起的 `withdrawAllBNB()` 只读模拟成功；
- 用户确认的预览哈希为
  `0x34bfbd4b4057bf963c1d889e6ac944ad1d1c7b4257d61089a4f2a9eba6687adc`，预览锁定 nonce
  `42`、Gas Limit `40,000` 和全部 `0.001 BNB` 转回不可变 owner；
- 交易 `0x24650d74a85390e524e34566e9f402c157da247d35db8833ccae83c53fcf1536` 在 BSC block
  `116066327` 成功确认，实际使用 `29,632` Gas、手续费 `0.0000029632 BNB`；两个独立 RPC
  均回读旧 Handler 余额为零；
- 清单 `withdrawal.status` 已锁定为 `completed`，脚本会在读取 signer 或调用 RPC 前拒绝再次执行。

## 10. 测试清单

自动化命令：

```bash
pnpm run validate:handler:bsc:cheese:candidate
# 新 Handler 部署后使用；当前阶段不执行：
pnpm run validate:handler:bsc:cheese -- --handler <EIP-55 新 Handler 地址>
pnpm run validate:handler:bsc
pnpm run lint
pnpm run test:unit
pnpm run check:i18n
pnpm run build
pnpm exec playwright test e2e/bsc-cheese-internal.spec.ts --project=chromium
```

`e2e/bsc-cheese-internal.spec.ts` 在 P1 新增，使用 RPC mock，不连接钱包签名或广播交易。部署 preview、
部署 execute、充值 preview、充值 execute 和生产发布不属于上述自动化命令；它们必须逐阶段执行，
且 execute/发布只在用户对应阶段明确授权后进行。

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
- pool/quote/progress/target 任一核心调用失败则报价失败；`tokenType == 3` 的税率可选调用失败只
  隐藏税率，其他 token type 不发起税率调用并直接提供已知 0 税；
- mode aggregate 与 registry quote source 使用同一 pool normalizer、详情公式和 raw quote identity；
- 原生募集币买入的 calldata、`value=amountIn` 和免授权路径；
- ERC-20 募集币买入的 calldata、`value=0`、PoolManager spender 和 allowance 路径；
- token 卖出为原生/ERC-20 募集币时的 calldata、target、spender 和 `minOut`；
- `buyBondingCurveAndGraduate` 仅在解码为 `AutoFinalizeAborted` 时模拟回退，任意其他 revert 不
  回退，且回退前不广播；
- Cheese 原生 MAX 预算、observed gas 更新和 Gas 预留后 `value`；
- Exact Output、自定义接收地址与陈旧报价禁止提交；
- 详情进度、可售量、已募集量、目标及 quote token decimals/symbol 的格式化；
- 0%/1%/2% 买卖方向税率、无税模板缺少税率 ABI、税币可选读取失败和不重复扣减官方 quote；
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

## 11. 当前阻塞判断与放行条件

- P1/P1.5：已完成；生产 Handler、其他链清单和所有链上状态均未修改；
- P2：已完成。Cheese 专项、全量单元、build、全量 E2E 与组合 `validate:handler:bsc` 均通过；
  V2 验证器样本已按当前生产 Token List 同步，未削弱断言或改变 V2 业务规则；
- P3：已完成。新 Handler 已部署并通过部署指纹、owner、非代理槽、Cheese 六样本和既有模式只读
  验收；统一清单已记录部署交易；
- P4：已完成。用户在 fresh preview 后单独确认，固定 `0.001 BNB` 充值、真实余额及 funded 测税
  验收均通过；
- P5：地址/schema 原子切换、实际新 Handler 本地浏览器联调、完整自动化、生产构建和用户确认的
  24 小时稳定窗口均已完成；正式发布及发布后生产只读回归仍需独立外部证据；
- 当前缺少真实 ERC-20 募集池仅限制“主网实池证据”，不阻塞按池指定募集币的通用实现与发布；
- 旧 Handler 提现不是本计划自动步骤；现已按独立新鲜预览和用户明确命令完成，完成记录不得重放。

因此，当前实现、迁移、稳定确认和旧 Handler 独立提取均已收尾。FourMeme/Flap BNB 双向支持已用
新 Handler 的既有 kind `1/3` 回归确认；尚缺的是正式发布和发布后生产只读回归的独立外部证据，
真实 Cheese 买卖仍未执行。
