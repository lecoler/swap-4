# BSC Cheese 内盘、新 Handler 与迁移实施计划

状态：方案已冻结；Handler 候选和旧 Handler 提现工具已准备，本地与 BSC 主网只读验证已通过。
尚未接入前端、部署新 Handler、充值、切换生产配置、签名或广播任何交易。

更新时间：2026-08-13

## 1. 决策摘要

本期只支持 BSC（chainId `56`）的 Cheese 进行中内盘，不包含 Robinhood。采用下面的边界：

1. 从当前规范源码 `ca/bsc/Handler.sol` 部署一个新的不可变 Handler 地址；当前生产地址不做
   原地升级，也不覆盖历史部署记录。
2. 新 Handler 统一负责批量池类型识别和 USD 现价；选中币对后的金额报价继续调用 Cheese
   官方 PoolManager，但与池详情、进度和税率合并到一次 `AggregateReadPlan` RPC 中。
3. Cheese 复用 FourMeme/OpenFour/Flap 的通用内盘详情 UI、余额、授权、Gas、提交和 receipt
   生命周期，不复用它们的 ABI、calldata、交易目标或曲线公式。
4. 第一版只支持 Exact Input。进行中池进入 Cheese 模式，已发射池由 Handler 返回 RouteFi，
   自动沿用现有外盘路径。
5. 当前生产 Handler 的 `0.001 BNB` 保持原样。新 Handler 部署、独立充值、前端切换并至少稳定
   观察 24 小时后，仍必须等待用户再次明确命令，才允许提取当前生产 Handler 的 BNB。

“写一个新 Handler 合约”在本项目中指从更新后的规范源码产生一个全新的链上部署。另建一份
`HandlerCheese.sol` 会复制 1500 余行既有逻辑并造成审计漂移，因此不采用；旧链上合约是不可变
部署，不会因源码更新受到影响。

## 2. 当前事实与冻结边界

### 2.1 合约地址

| 角色 | 完整 EIP-55 地址 | 当前用途 |
| --- | --- | --- |
| 当前生产 Handler | `0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8` | 前端当前使用；本次迁移完成后才成为旧 Handler |
| Handler owner | `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` | 新旧 Handler owner、最终 BNB 接收方 |
| Cheese PoolManager | `0xD9CcE715619fA9082d21375B6B37A3a0d99138F4` | 池反查、报价、买卖和卖出授权 spender |
| RouteFi QuoteEngine | 取当前 BSC Profile | Handler 的 RouteFi/quote-token USD 换算参数 |
| RouteFi SwapExecutor | 取当前 BSC Profile | 仅 RouteFi 交易与测税，不用于 Cheese 授权或买卖 |

当前生产 Handler 已在两个独立公共 BSC RPC 的相邻区块交叉读取。冻结记录采用 block
`115679864`：owner 与部署记录一致，runtime `20793` bytes，runtime keccak256 为
`0xa095dbed26f44d11f8e4fe9a91f567018771242e7cf911d7dc8488e68b21cbcf`，余额为
`1000000000000000 wei`（`0.001 BNB`）。记录位于
`ca/bsc/migrations/handler-cheese-mainnet.json`。

此前 `bsc-handler-price-v2` 迁移及其更早旧 Handler 提现是已经完成的独立历史，不得覆盖
`ca/bsc/migrations/handler-price-v2-mainnet.json`。本次迁移 ID 固定为
`bsc-handler-cheese-v1`。

### 2.2 本期明确不做

- 不接入 Robinhood Cheese，不复用 BSC PoolManager 地址到其他链。
- 不提供 Exact Output、跨募集币自动换币或自定义接收地址。
- 不把 Handler spot 当作成交预估或 `minOut`。
- 不在 Handler 中代用户持有或授权 Cheese token，也不让 Handler 执行 Cheese 交易。
- 不在本期提取当前生产 Handler 的 BNB。
- 不引入后端、索引器或新 npm 依赖。

## 3. 已验证的 Handler 候选

### 3.1 池识别

候选在现有枚举尾部追加 `CHEESE = 4`，保持 RouteFi/FourMeme/OpenFour/Flap 的
`0/1/2/3` 不变。识别不依赖可伪装的 `owner()`，而是同时满足：

1. token 的 `configurator()` 等于固定 Cheese PoolManager；
2. `getBondingCurvePoolByToken(token)` 调用成功；
3. 返回池的 `pool.token` 等于请求 token；
4. `pool.state == 0` 才返回 `CHEESE = 4`；
5. `pool.state == 1` 的已发射池返回 `ROUTEFI = 0`。

PoolManager tuple 尾部包含动态字符串。Handler 只检查 ABI 边界并读取 token、quote token、
储备和 state，避免完整动态解码扩大 runtime。

### 3.2 现价

进行中池按 `reserveQuote / reserveBase` 计算每 token 的 quote spot，结合两侧 decimals
归一化后换算为 USD 科学计数结果：BNB/WBNB 复用当前 Chainlink BNB/USD，未来若出现
ERC-20 quote token，则复用现有 RouteFi quote-token/USD 分支。已发射池不走 Cheese
价格，继续读取 RouteFi 价格。

Handler 现价只用于列表和界面展示。实际方向报价必须来自同一区块语义下的官方
`quoteBuyBondingCurve` / `quoteSellBondingCurve`，交易最小接收量只由官方报价和用户滑点
计算。

### 3.3 编译与样本结论

Solidity `0.8.34`、optimizer runs `200`、`viaIR`、无 CBOR metadata 的 runtime 为
`21751` bytes，低于项目 `23500` bytes 警戒线和 EIP-170 的 `24576` bytes 上限。
剩余空间有限，本期不再把金额报价包装进 Handler。

验证快照为 BSC block `115678818`：

| 完整 token 地址 | 预期 | Handler 检测 | 进度 bps | 买/卖税 bps | 官方买卖报价 |
| --- | --- | ---: | ---: | ---: | --- |
| `0x6977804F1B60068Fd2F575BfD647a90739c36666` | 进行中/无税 | 4 | 3118 | 0/0 | 均为正数 |
| `0xD012eb2C6bae391DF55cce8Fdd3D642311d66666` | 进行中/无税 | 4 | 3092 | 0/0 | 均为正数 |
| `0xC1ECb71022d432f2DAdF40851784769491df6666` | 进行中/1% | 4 | 1176 | 100/100 | 均为正数 |
| `0xefE808cd97c534aC6925786c0865c76c528C6666` | 进行中/2% | 4 | 1115 | 200/200 | 均为正数 |
| `0xC767435d71CffD97201b5993f668ffDFD7E16666` | 已发射/2% | 0 | 10000 | 200/200 | Cheese 报价按预期回滚 |
| `0xdF7F7831650474ACaF3ae8fa36a4348D3Dc46666` | 已发射/无税 | 0 | 10000 | 0/0 | Cheese 报价按预期回滚 |

四个进行中样本的 Handler USD 结果与相同区块的储备 spot × BNB/USD 完全一致，偏差
均为 `0 bps`。六币批量识别为 `4,4,4,4,0,0`，20 项上限批次也通过。既有
FourMeme/OpenFour/Flap/RouteFi 回归为 `1/2/3/0`。

只读复现命令：

```bash
pnpm run validate:handler:bsc:cheese:candidate
```

该脚本只编译候选，并通过 `eth_call` 与 state override 验证，不读取私钥、不部署、不签名、
不广播交易。

## 4. 目标数据流与 RPC 预算

### 4.1 选币与周期现价

```text
选中的 token 列表
  -> 现有 selection AggregateReadPlan
     -> 新 Handler.detectTokenPoolTypes(address[])
        -> 4: Cheese 进行中
        -> 0: RouteFi（包括 Cheese 已发射）
  -> 现有价格 scheduler
     -> 新 Handler.getTokenPricesV2(...)
```

池识别继续以 Handler 为唯一事实源；Handler 调用失败时本轮不得猜测为 Cheese。批量检测和
批量现价沿用现有上限与调度，不为每个 token 单独创建 RPC。

### 4.2 选中 Cheese 后的金额刷新

新增 Cheese amount-refresh plan，把同一报价周期需要的只读项放入一个
`AggregateReadPlan`：

- `getBondingCurvePoolByToken(mainToken)`；
- 当前方向的 `quoteBuyBondingCurve` 或 `quoteSellBondingCurve`；
- 进度/毕业目标所需的 fund manager 读取；
- token 可选的 `BUY_TAX_BPS()` / `SELL_TAX_BPS()`。

余额、allowance 和默认 Gas Price 继续遵守项目现有的独立 readiness lane，与上述 plan 并行，
点击提交时只消费已准备的快照，不新增报价、余额或 allowance RPC。把金额相关报价再包进
Handler 不会比 Multicall 少一次顶层 RPC，反而会突破当前 runtime 预算并把 PoolManager
升级风险固化进 Handler，所以本期不采用。

## 5. 前端实施设计

### 5.1 类型、注册与按需加载

需要原子补齐以下注册点：

- `chain-registration.ts`：`InternalPoolKind` 增加 `cheese`，BSC 的 `internalPools` 能力增加
  Cheese；其他链不启用。
- `handler-types.ts`：`HandlerPriceKind` 增加 `4`，`HandlerPoolKind` 增加 `cheese`。
- `handler-pool-types.ts`：值 `4` 映射为 `cheese`，价格 kind 映射为 `4`。
- `local-selection.ts`：`SwapMode` 和内盘判断增加 `cheese`，优先级仍位于
  `evm-v2-child` 与 RouteFi 之前。
- `default-quote-source-registry.ts` 与 `internal-mode-loaders.ts`：按需加载 Cheese 模块，
  不把 Cheese ABI 和交易代码带入非 BSC 首屏。

### 5.2 合约配置与 ABI

在 `domains/quotes/internal/` 新增 Cheese 专属文件，保持现有内盘模式的目录粒度：

- `cheese-contracts.ts`：只登记 BSC PoolManager 的校验和地址；
- `cheese-init-abi.ts`：池反查、fund manager、进度和税率读取；
- `cheese-quote-abi.ts`：买卖 Exact Input 官方报价；
- `cheese-trade-abi.ts`：买入、必要时买入并毕业、卖出；
- `cheese-mapper.ts`：把链上 tuple 转为窄类型运行时模型；
- `cheese-quote-source.ts`：支持判断、聚合读取、报价快照和通用详情；
- `features/swap/modes/cheese/cheese-mode.ts`：初始化与 amount refresh 协调。

所有地址进入配置前执行 EIP-55 校验；启用前再次验证 PoolManager 与关键 selector
implementation 均有非空 runtime。禁止把 FourMeme Helper/Portal 或 RouteFi Executor 当作
Cheese target/spender。

### 5.3 池匹配与募集币

`internal-pool-resolver.ts` 增加 Cheese 分支：从 PoolManager 返回真实 `quoteToken`，再与用户
选择的另一侧比较。BNB 与 WBNB 只按现有 native/wrapped 等价规则匹配；其他 ERC-20 quote
token 只允许直接币对，不在一笔 Cheese 交易前后自动拼 RouteFi 路由。

当池在刷新期间由 `state=0` 变为 `state=1`：

1. 立即使 Cheese match、quote、allowance decision 和 executable key 失效；
2. 重新触发 Handler 池识别；
3. 返回 RouteFi 后重新初始化外盘报价；
4. 旧 Cheese calldata 不得提交。

### 5.4 报价、税与详情面板

`QuoteDetails` 已消费通用 `InternalQuoteDetails`，无需复制 UI。字段映射为：

| 通用字段 | Cheese 数据源 |
| --- | --- |
| `status` / `launchTime` | `pool.state` / `pool.listedAt` |
| `progressRate` | `bondingCurveProgressBps(fundManager) / 100` |
| `availableAmount` | `max(reserveBase - (initialBase - totalSellingBase), 0)` |
| `raisedAmount` | `max(reserveQuote - initialQuote, 0)` |
| `saleRaisedAmount` | `bondingCurveGraduationQuote(fundManager)` |
| `buyTaxBps` / `sellTaxBps` | token 的可选税率方法；失败不阻断报价 |
| 最小接收 | `floor(officialQuote * (10000 - slippageBps) / 10000)` |

实现前增加一个税语义门禁：分别对 0%、1%、2% 样本用同一区块 `eth_call` 模拟买卖，比较
PoolManager 官方 quote 与收款方余额差，确认 quote 是税前还是税后。若官方 quote 已是净额，
不得再次扣税；若内盘阶段配置税尚未生效，详情必须区分“当前成交税”和“发射后配置税”，自动
滑点只能消费当前交易方向实际生效的税率。

### 5.5 Exact Input 交易与授权

- 买入：交易 target 为 PoolManager，原生 BNB 作为 `value`；普通池调用
  `buyBondingCurve`，接近毕业边界时必须先用固定样本和官方调用语义验证
  `buyBondingCurveAndGraduate` 的切换条件。
- 卖出：交易 target 与 ERC-20 approve spender 都是 PoolManager，调用
  `sellBondingCurve`，`value` 为空。
- 第一版遇到 Exact Output 直接返回现有“仅支持精准输入”动作，不做伪近似。
- 最终提交继续复用 `internal-trade-plan.ts` 的精准/无限授权、USDT 式 reset、EIP-5792、
  Gas 估算、余额门禁、pending 恢复和 receipt 后 allowance 复查。
- `approval-spender-registry.ts` 登记 Cheese PoolManager 为 `internal-swap`，用于发现和撤销
  历史授权；启用扫描前仍需 checksum 和 runtime bytecode 门禁。
- 自定义接收地址在 Cheese 模式下与现有内盘一样禁用，避免 calldata 收款语义不一致。

## 6. 新 Handler 部署与生产切换

### 阶段 A：代码实现，不启用生产地址

1. 完成上述前端模块和单元测试。
2. 保持 `BSC_HANDLER_PROFILE.address` 指向当前生产 Handler；旧 Handler 不会返回 kind `4`，
   因此前端代码即使先合入也不会选择 Cheese。
3. 运行 lint、unit、Handler 全回归、build 和本地 Chrome 只读验收。
4. 冻结待部署源码 SHA-256、creation/runtime hash、runtime bytes、compiler 配置和 owner。

### 阶段 B：部署新 Handler，强制停点

1. 为 `bsc-handler-cheese-v1` 使用独立部署入口，不能复用仍绑定历史
   `handler-price-v2-mainnet.json` 的旧命令。
2. 先生成只读 preview，展示 chainId、完整 owner、预测合约地址、creation/runtime hash、nonce、
   Gas 上限和最大费用。
3. 把 preview 交给用户；只有用户明确确认部署，才允许携带完整确认值执行。
4. 部署成功后立即记录 tx hash、block、新地址、owner、runtime hash/bytes、源码 hash；在记录完成
   前不得进行充值或前端切换。

本阶段不授权自动部署。本计划本身以及“开始开发”均不等于部署许可。

### 阶段 C：部署验收与独立充值，第二个强制停点

对新地址验证：

- chainId `56`、部署交易 `to=null`、receipt success、地址与预测一致；
- runtime hash/bytes 与本地候选完全一致，EIP-1967 implementation/admin/beacon slots 为零；
- `owner()` 为冻结 owner；非 owner 提现和零余额 owner 提现均按预期回滚；
- 六个 Cheese 样本、四类既有池、20 项批次、USD 现价和官方报价全部通过；
- FourMeme/OpenFour/Flap/RouteFi 测税与价格回归通过。

验收通过后才生成 `0.001 BNB` 新 Handler 充值 preview，并再次等待用户明确确认。部署许可不
包含充值许可。充值成功后验证余额恰好为固定值并记录 funding tx；当前生产 Handler 仍保留
原有 `0.001 BNB`。

### 阶段 D：原子切换前端

同一个提交中完成：

1. `BSC_HANDLER_PROFILE.address` 切到新地址；
2. `schemaVersion` 升级为 `bsc-handler-v4-cheese`；
3. kind `4` 的 ABI/类型/模式/quote source/交易计划全部启用；
4. Handler 池类型、价格和税率缓存身份随地址/schema 失效；
5. 更新部署 manifest、项目状态、合约说明和人工验收清单。

禁止出现“新 ABI + 旧地址”或“新地址 + 旧 kind 映射”的混合版本。发布包完成构建和静态
检查后，再进行本地 Chrome 和生产站点只读回归。

### 阶段 E：稳定观察与回滚

生产切换完成时间写入迁移记录，同时把 `stabilityWindow` 从 `not-started` 改为
`observing`。默认最短观察期为 24 小时；观察开始和结束各至少执行一次固定样本回归，并覆盖：

- 六个 Cheese 样本的池状态、现价、详情和双向报价；
- 至少一次 0% 与一次有税 token 的钱包前模拟、Gas 估算与用户取消路径；
- 既有 FourMeme/OpenFour/Flap、RouteFi 和 V2 子母代币选择回归；
- 多 RPC 节点一致性、Handler fallback、浏览器错误日志和移动端详情展示。

若出现识别误判、价格口径错误、报价/交易 selector 漂移、Gas 确定性回滚或既有模式回归，立即
把前端 Profile 和 schema 回滚到当前 Handler，并保留两份 Handler 的余额以便切换。问题修复、
重新发布和重新观察满 24 小时后才可继续。

稳定验收通过时记录开始/结束时间及证据 commit；只把 `stabilityWindow` 标记为 `completed`，
仍不自动把提现状态改为可执行。

## 7. 旧 Handler BNB 提取准备与强制门禁

已准备专用入口：

- 冻结事实：`ca/bsc/migrations/handler-cheese-mainnet.json`；
- 迁移配置：`ca/bsc/scripts/cheese-handler-migration-config.mjs`；
- 提现入口：`ca/bsc/scripts/withdraw-cheese-old-handler-bnb.mjs`；
- 共享安全实现：`scripts/tmp/withdraw-old-handler-native.mjs`；
- package 命令：`withdraw:handler:bsc:cheese-old`。

当前记录为：`newHandler = null`、`frontendSwitch.status = not-started`、
`stabilityWindow.status = not-started`、`withdrawal.status = not-ready`。因此即使误加
`--execute`，脚本也会在创建钱包客户端和广播前拒绝执行。

未来只读 preview 的格式为：

```bash
pnpm run withdraw:handler:bsc:cheese-old -- \
  --native \
  --confirm-handler 0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8
```

preview 会重新核对 chainId、冻结 runtime hash、owner、实时余额、owner nonce、调用可执行性、
Gas 估算和固定费用上限，并输出一次性的 preview hash；默认不签名、不广播。脚本不接受自定义
recipient，`withdrawAllBNB()` 只能把余额转给合约 owner。

最终执行必须同时满足：

1. 新 Handler 部署、验证和固定充值均已有链上记录；
2. 前端切换记录为 `completed`；
3. 24 小时稳定窗口记录为 `completed` 且有证据 commit；
4. 用户在稳定期结束后再次明确命令提取；
5. 才将 `withdrawal.status` 从 `not-ready` 改为 `pending-user-command`；
6. 重新生成 fresh preview，人工核对完整旧地址、owner、金额、nonce、Gas 和 preview hash；
7. 执行时显式提供 `--execute` 与该 fresh preview hash；任一状态或链上事实漂移即停止。

本计划不记录最终执行命令，避免把未来的用户命令预授权。提现确认后需验证旧 Handler 余额为
零，并把 tx hash、block、amount 和时间写回迁移记录。该操作不可用前端回滚恢复旧 Handler 的
测税资金，因此只能放在所有稳定门禁之后。

## 8. 测试与验收矩阵

### 8.1 自动化

```bash
pnpm run validate:handler:bsc:cheese:candidate
pnpm run validate:handler:bsc
pnpm run test:handler:migration
pnpm run test:handler:bsc-withdraw
pnpm run test:handler-withdraw-native-v2
pnpm run lint
pnpm run test:unit
pnpm run build
```

新增单测至少覆盖：

- kind `4` 映射、BSC-only 能力注册、按需加载和 RouteFi fallback；
- 真实 quote token 匹配、BNB/WBNB 等价、错误币对拒绝；
- 买/卖 Exact Input 数学、bigint 向下取整、零报价和状态切换失效；
- 0%/1%/2% 税展示与自动滑点语义；
- PoolManager spender、approve reset、普通提交和 EIP-5792 调用顺序；
- 当前生产 Handler 的地址/runtime/余额冻结记录；
- 提现默认 preview 不广播、地址/owner/runtime/余额漂移拒绝、未完成前端或稳定窗口时
  `--execute` 强制拒绝。

### 8.2 Chrome 人工验收

按用户要求优先使用 Control Chrome，在本地 `pnpm dev` 上验证桌面与移动视口：

- 六个固定地址的选币、模式名称、现价和已发射 fallback；
- BNB 买入与 token 卖出、金额切换、MAX、换向和快速连续输入；
- 通用详情面板的进度、募集量、可售量、税率、最小接收；
- 未连接、错链、余额不足、allowance 未就绪、用户取消、报价过期、毕业状态变化；
- Cheese 模块不会进入非 BSC bundle，其他内盘和 RouteFi UI 无回归。

真实买卖属于链上写入，必须在执行当次由用户明确授权；本计划和只读验收不包含真实买卖许可。

## 9. 分阶段交付清单

- [x] P0：定位 BSC Cheese PoolManager、ABI、六个样本和池状态。
- [x] P1：完成 Handler kind `4`、进行中识别和 USD spot 候选。
- [x] P2：完成候选编译、六样本、20 项批次和既有四类池只读回归。
- [x] P3：冻结当前生产 Handler 地址/runtime/owner/余额，准备专用提现脚本并保持锁定。
- [ ] P4：实现 Cheese 前端类型、resolver、quote source、详情、交易和授权注册。
- [ ] P5：完成税语义、毕业边界、单测、lint、build 和本地 Chrome 验收。
- [ ] P6：生成部署 preview，停下并向用户请求新 Handler 部署许可。
- [ ] P7：部署后写入记录并完成链上验收；生成充值 preview，再次请求充值许可。
- [ ] P8：原子切换 Handler Profile 和 Cheese 前端，发布并开始稳定窗口。
- [ ] P9：稳定观察至少 24 小时；失败则回滚并重新计时。
- [ ] P10：稳定后保持旧 Handler 余额不动，等待用户明确提现命令。
- [ ] P11：收到命令后生成 fresh preview、再次确认、执行提现并归档 receipt。

进入任何带签名阶段前都必须重新展示 BSC chainId、完整地址、方法、金额和费用；前一阶段的确认
不能授权后一阶段。完成 P5 后应先向用户汇报代码和只读验收结果，而不是自动进入 P6。
