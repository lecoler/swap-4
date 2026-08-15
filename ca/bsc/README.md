# BSC Handler Workspace

本目录是 BSC 唯一活跃的 Remix 合约 Workspace：

- `Handler.sol`：价格、池识别与测税合约；当前工作区对应已部署、固定充值并已写入前端配置的
  Cheese Handler。
- `V2RoutingHandler.sol`：独立、无状态、只读的 V2 子币寻路与 reserve spot 合约；已完成主网部署和部署后验收。
- `artifacts/`：Remix 自动生成的平铺产物，不移动、不重命名。
- `deployments/`：两个合约各自独立的部署事实记录。

两个合约使用 Solidity `0.8.34`、optimizer runs `200`、`viaIR=true`，彼此独立部署。

## V2RoutingHandler

| 项目 | 值 |
| --- | --- |
| Solidity 文件 | `ca/bsc/V2RoutingHandler.sol` |
| 合约名 | `V2RoutingHandler` |
| 构造参数 | 无 |
| 部署 value | `0` |
| ABI version | `v2-routing-v1` |
| 外部方法 | `quoteBestV2Route`、`quoteV2Path`、`getV2TokenUsdPrices` |
| 主网地址 | `0xa270A777C2E834719b3311f929eDA4160F4AA7F8` |
| 部署交易 | `0xcbecb2db54e5f477e64f4aead4463534c1ff98849f0b919284caaf4504b96308` |
| 状态 | BSC 主网已部署、已完成部署后只读验收并由前端启用 |

该合约不包含 owner、收款、提款、授权、转币或 swap 能力，只通过 `staticcall` 读取
Router、Factory、Pair 和 BNB/USD Oracle。执行：

```bash
pnpm run validate:handler:bsc:v2-routing
pnpm run validate:handler:bsc:v2-usd-price
```

命令会先完成 ABI、runtime 大小、安全向量和 BSC `eth_call/state override` 验证；发现
部署记录中的地址后，还会校验 creation/runtime、非代理槽，并在主网调用三个只读方法。
当前链上 runtime 为 `10731` bytes，hash 为
`0x1870246f3776ca47835c61c6d2498eda30c0be17be2b6f41a5b403deb0fe1356`，
与当前 artifact 完全一致。部署记录见
`deployments/bsc-v2-routing-handler-mainnet.json`；该地址不复用也不替换现有
`Handler` 地址。

## 现有 Handler

`Handler` 是 BSC-only 的展示辅助合约，用于批量检测代币池子类型、批量读取 RouteFi / FourMeme / OpenFour / Flap / Cheese 的参考现价，并通过 `eth_call/staticCall` 模拟目标 token 的买税、卖税和转账税。当前源码在既有枚举尾部追加的 `CHEESE = 4` 池识别和储备 spot 现价已部署并由前端启用。

## 部署文件

| 项目 | 值 |
| --- | --- |
| Solidity 文件 | `ca/bsc/Handler.sol` |
| 合约名 | `Handler` |
| 构造参数 | 无 |
| Owner | 部署交易的 `msg.sender`，写入 immutable `owner` |
| 部署 value | `0` |
| Solidity 编译器 | `0.8.34` |
| Optimizer | `enabled=true`, `runs=200` |
| viaIR | `true` |

## BSC 主网部署记录

下列 Handler 是当前前端启用的 Cheese / 精度 V2 版本。它保留 FourMeme / OpenFour / Flap 内盘 USD 换算，通过 `RouteFiContracts` 调用参数接收 QuoteEngine 与 SwapExecutor，支持不会在极小价格下过早截断的科学计数现价，并新增 Cheese kind `4` 检测与现价。

| 项目 | 值 |
| --- | --- |
| Handler 地址 | `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` |
| Owner | `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` |
| 部署交易 | `0xab7862bdce66ffc676ce0fde1d10340f9a0954d841a132393c9e421ea15bb4db`，BSC block `115725662` |
| 充值交易 | `0x3164f5a9ec0355b5de80c7f6609fc7f9c5cb1075ce66d408b5ecf781d391f58b`，精确转入 `0.001 BNB` |
| Runtime | `21751` bytes；链上 hash `0x0eac32670997e473c890a9cf2fa51ccadf1b1a699dc38fbc480717ed9bca5411` |
| 验证时间 | `2026-08-14` |
| 验证结果 | EIP-55、非空 runtime、EIP-1967 implementation/admin/beacon 均为空、owner、精确 `0.001 BNB` 余额、Cheese 六样本、既有池检测、RouteFi/内盘科学计数现价、internal/routed 测税和提款 `eth_call` 全部通过 |
| 前端状态 | Handler 地址和 `bsc-handler-v5-cheese` 缓存 schema 已原子切换；用户已确认稳定期无异常，旧 Handler 提取已完成并锁定防重放 |

### Cheese 当前 Handler 验收记录

当前 `Handler.sol` 的 `CHEESE = 4` 实现使用 token `configurator()` 加 PoolManager 池反查
识别进行中池；已发射池回到 `ROUTEFI = 0`。候选 runtime 为 `21751` bytes。六个用户样本
已在 BSC block `115701508` 通过地址、bytecode、池状态、税率、现价、买卖报价和编译后
runtime state override 验证；四个进行中样本的 Handler USD 价格与同区块直接计算值偏差
均为 `0 bps`，两个已发射样本均可取得 RouteFi 现价。

2026-08-14，新 Handler 已由 owner `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` 直接部署到
`0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309`；部署交易为
`0xab7862bdce66ffc676ce0fde1d10340f9a0954d841a132393c9e421ea15bb4db`，BSC block
`115725662`。creation/runtime、immutable owner、EIP-1967 三槽、零余额、提款权限、Cheese 六样本、
20 项批次和既有 FourMeme/OpenFour/Flap/RouteFi 池类型回归均通过。

随后按独立授权通过交易
`0x3164f5a9ec0355b5de80c7f6609fc7f9c5cb1075ce66d408b5ecf781d391f58b` 在 BSC block
`115728638` 精确充值 `0.001 BNB`。充值后真实余额、RouteFi/内盘价格、Cheese 六样本和
internal/routed 测税均通过，验证用 `eth_call` 未改变余额。

前端 Cheese Exact Input、池指定 BNB/ERC-20 募集币、官方报价、详情、授权、交易与严格
`AutoFinalizeAborted` 预广播回退已完成，并保持按 mode 懒加载。默认 BSC 迁移清单
`bsc-handler-cheese-v1` 已记录上述部署与充值事实；当前前端 Profile 已切换到新地址和
`bsc-handler-v5-cheese`。用户于 2026-08-15 确认稳定期无异常后，旧 Handler 的 `0.001 BNB`
已通过交易 `0x24650d74a85390e524e34566e9f402c157da247d35db8833ccae83c53fcf1536`
在 BSC block `116066327` 提取至 owner，双 RPC 回读余额为零。当前边界与结果见
[`../../docs/project-status.md`](../../docs/project-status.md) 和
[`../../docs/routefi-onchain-integration.md`](../../docs/routefi-onchain-integration.md)。

### 上一个科学计数精度 V2 生产部署

| 项目 | 值 |
| --- | --- |
| Handler 地址 | `0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8` |
| 部署交易 | `0xf832fc517065c3fe9cacc7111d2fec361d0d3a72c89b7f252962f3f8f4a78329`，BSC block `115483748` |
| 充值交易 | `0xc762b5407da2bc09e47e31ce129f171d39015b25caa158d6c9fe90e41d72df23`，精确转入 `0.001 BNB` |
| 提取交易 | `0x24650d74a85390e524e34566e9f402c157da247d35db8833ccae83c53fcf1536`，BSC block `116066327`，提取 `0.001 BNB` 后余额为零 |
| Runtime | `20793` bytes；链上 hash `0xa095dbed26f44d11f8e4fe9a91f567018771242e7cf911d7dc8488e68b21cbcf` |
| 历史状态 | 已由 Cheese Handler 替换；主币提取完成，迁移记录为 `completed`，不得再次广播 |

### 上一个 USD X18 生产部署

| 项目 | 值 |
| --- | --- |
| Handler 地址 | `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48` |
| Runtime | `17417` bytes；链上 hash `0xb6190e89654c504f21dd2b020a152812d22ca7f6061ce12a5014eb60b3143ea8` |
| 历史状态 | 已停用；`0.002 BNB` 已于 2026-08-13 通过交易 `0xf7d3122816073f93a598866ef4cc1144b03167f5213dc0fa47d5d292c8d88076` 提取，链上余额已回读为零 |

### 上一个固化 RouteFi 地址的部署

| 项目 | 值 |
| --- | --- |
| Handler 地址 | `0xd8E86f547dfD20328536F80db59aAE73D800037E` |
| Owner | `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` |
| Runtime | `17108` bytes；链上 hash `0xec10e273ceda8a7690e2ab7c4e23f37c475696d8d1ffd8e7655bb866a9db822b` |
| 验证时间 | `2026-07-16` |
| 历史状态 | 已停用；旧 ABI，把部署时 RouteFi 地址固化在 runtime 内 |

### 上一组 RouteFi 部署

| 项目 | 值 |
| --- | --- |
| Handler 地址 | `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` |
| Owner | `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` |
| 部署交易 | `0x12a28829c4238d2b7bb6c176aa99ba7d65d39e70461021ee2541d3bea8a8ae7a`，BSC block `109387009`，receipt success |
| 充值交易 | `0x0502a788899b7549d04d1b5ea55992a4f7c6bef97da2106e8abaeaa6e7031654`，BSC block `109388541`，成功转入 `0.002 BNB` |
| Runtime | `17031` bytes；链上 hash `0xd7c4d80c5472f657b08f7f0efb5e513833fe6029e197492f7cbdb4b950830da9` |
| 验证时间 | `2026-07-11` |
| 历史状态 | 已停用；固化上一组 RouteFi 地址和旧内盘价格逻辑 |

### 历史旧 ABI 部署

| 项目 | 值 |
| --- | --- |
| Handler 地址 | `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` |
| 验证时间 | `2026-07-08` |
| 历史状态 | 旧 ABI，已由修复版 Handler 替换 |

### 2026-07-11 未激活候选部署

| 项目 | 值 |
| --- | --- |
| Handler 地址 | `0x1D3c328689298bdbFF6EA8DC6c9759b3906f6e10` |
| Owner | `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` |
| 充值交易 | `0x29ff3feedf0b43a2449a8b62b2d80b11fb933d85837c4d2fac4a0a95874a2648`，成功转入 `0.002 BNB` |
| Runtime | `16949` bytes；除 Remix IPFS metadata 外，可执行 runtime 与当时源码一致 |
| 拒绝原因 | QuoteEngine 对 `BNB -> token` 返回以 WBNB 开始的 Route、对 `token -> BNB` 返回以 WBNB 结束的 Route；候选合约严格比较 `ZERO_ADDRESS`，internal/routed 测税均无法通过部署门禁 |
| 前端状态 | 未激活，`BSC_HANDLER_ADDRESS` 未修改 |

## 当前源码 RouteFi 输入与部署常量

| 名称 | BSC 地址 / 数值 |
| --- | --- |
| QuoteEngine 调用参数 | `0x2c4d3753396133b928115d3f77E5E616bCB93eAa`（当前 BSC 前端配置；不固化进 Handler runtime） |
| SwapExecutor 调用参数 | `0x5676367988904FDc749ADC994686Bbb1DB2e2184`（当前 BSC 前端配置及 approve spender；不固化进 Handler runtime） |
| WBNB | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` |
| BNB/USD Chainlink | `0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE` |
| Uniswap V4 StateView | `0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4` |
| FourMeme | `0x5c952063c7fc8610FFDB798152D69F0B9550762b` |
| OpenFour | `0xebe7b6C1089D9F72aD07f34E36d898e44E5e27f3` |
| OpenFour Helper | `0x97DA82f56FEF1A0B974587a48135fa9dA2A4E905` |
| Flap | `0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0` |
| Cheese PoolManager | `0xD9CcE715619fA9082d21375B6B37A3a0d99138F4` |
| 预充值测税样本额 | `0.001 BNB`（当前前端使用合约预充值余额路径） |

当前源码、验证脚本和前端均已使用 `RouteFiContracts { quoteEngine, swapExecutor }` 调用参数；Handler 会在进入价格或测税逻辑前拒绝零地址与无 runtime code 的地址。后续只调整 RouteFi 地址时无需重新部署 Handler，但仍必须同步更新前端 RouteFi 配置并执行价格、internal/routed 测税门禁；如果 Handler ABI 或源码发生变化，则继续按地址、ABI、调用参数和缓存版本原子切换。

## 编译和验证

- 推荐在 Remix 选择 Solidity `0.8.34`，开启 optimizer，`runs=200`，并开启 `viaIR`。
- 本目录验证脚本通过 solc standard-json 编译，配置同样是 `optimizer.enabled=true`、`runs=200`、`viaIR=true`。
- `pnpm run validate:handler-tax` 会编译当前源码，并通过 BSC `eth_call` + state override 注入隔离的 QuoteEngine、fixed-route SwapExecutor 和 ERC20 边界合约，验证 RouteFi 地址门禁、内部询价、调用方提供 Route、三腿买卖 Route、五腿拒绝、卖出实际余额校准、Route 强校验以及 owner 提款权限。设置 `TAX_HANDLER_ADDRESS` 与 `EXPECTED_HANDLER_OWNER` 后，同一脚本会改为验证已部署地址且不广播交易。
- `pnpm run validate:handler-price` 连接 BSC 主网真实 QuoteEngine、oracle 和池状态，除 RouteFi spot 外，还会对 FourMeme、OpenFour、Flap 样本执行编译后 runtime state override，断言内盘原始募集币价格已换算为 USD X18，而不是被直接当作 USD 返回。
- `pnpm run validate:handler:bsc:cheese:candidate` 在固定区块读取六个 Cheese 样本，并用编译后 runtime state override 验证批量池识别、Cheese/RouteFi 现价和官方买卖预估；不部署、不签名、不广播交易。
- 使用 `pnpm run validate:handler:bsc:cheese -- --handler 0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` 对当前真实 runtime 执行同一组只读验收；不签名、不广播交易。
- 普通 solc-js `--bin --abi` 路径可能遇到 stack-too-deep，不作为部署验收方式。
- `ca/bsc/remix.config.json` 只保存 Remix 编译设置，不锁定具体 solc 版本；Remix 里仍要手动确认 compiler 版本是 `0.8.34`。

## 价格口径

- `getTokenPricesV2(RouteFiContracts, PriceRequest[])` 在 ABI 上是 `nonpayable`，不是 `view`；前端和脚本必须用 `eth_call` / `client.call` 读取，不要发送真实交易。原因是 RouteFi `QuoteEngine.quoteBestExactInput` 在 EVM `STATICCALL` 上下文下会失败。
- `getTokenPricesV2` 返回 18 位有效数字的 `mantissa + exponent + status` 科学计数价格；旧 `getTokenPrices` 的 USD X18 返回只作为兼容入口。
- `price > 0` 表示 `1 token = price / 1e18 USD`。
- `price == 0` 表示暂无可用现价、查询失败、协议不支持、oracle 异常或内盘现价字段不可用。
- RouteFi 分支使用 Chainlink BNB/USD 生成约 `$10` 的 WBNB 探针，在 `eth_call` 临时执行中调用 `QuoteEngine.quoteBestExactInput(WBNB -> token)` 获取 route，再读取 route 每段 V2/V3/V4/Infinity 池子状态计算 spot USD X18 参考价。
- `protocolType=5=NATIVE_BRIDGE` 只在 `ZERO_ADDRESS <-> WBNB` 时按 `1e18` 处理；其他 token 对返回 0，避免异常 route 被误当作任意 token 1:1 价格。
- V3-like 池读取 `slot0()` 时按 Pancake V3 兼容口径把 `feeProtocol` 解码为 `uint32`，避免 BSC Pancake V3 池在该字段高位非零时解码失败。
- FourMeme `_tokenInfos.lastPrice`、OpenFour helper `lastPrice` 和 Flap `getTokenV7.price` 都是“每 token 的募集币价格 X18”，不是 USD。Handler 会先读取各池实际 quote asset；原生 BNB / WBNB 通过 Chainlink BNB/USD 换算，其他 quote asset 通过 RouteFi 取得 USD 参考价后再换算。quote asset 价格不可用时返回 0，禁止把原始值误标为 USD。
- Cheese 分支从 PoolManager 的 `reserveQuote / reserveBase` 读取进行中池 spot，并沿用同一 quote asset 到 USD 的换算；官方 `quoteBuyBondingCurve` / `quoteSellBondingCurve` 仍是交易预估来源，Handler spot 不参与 minOut 或 calldata。

## 模拟测税

两个测税入口都只能通过 `staticCall/eth_call` 使用。它们是 `payable` 非 `view` 方法，因为内部需要在临时状态中调用 RouteFi swap、ERC20 `approve` 和 ERC20 `transfer`。

- `simulateTokenTaxes(RouteFiContracts, TaxSimulationRequest)`：买入和卖出各自在执行前调用参数指定的 `QuoteEngine.quoteBestExactInput`，取得预期输出和 Route，再调用同组参数指定的 `SwapExecutor.swapExactInputWithRoute`。
- `simulateTokenTaxesWithRoutes(RouteFiContracts, RoutedTaxSimulationRequest)`：调用方提供买卖 Route 和 `buyExpectedOut`；买入按指定 Route 执行，卖出前使用 Handler 实际余额对指定卖出 Route 调用参数指定的 `QuoteEngine.quoteRouteExactInput`，再由同组 `SwapExecutor` 按同一 Route 执行。

调用方 Route 入口会检查 `buyExpectedOut > 0`、Route 非空且不超过 4 legs、首尾 token、相邻 legs、pool hop 数和 route hash。无效调用通过 `InvalidTaxRoute(stage)` 回滚，且不会触发 SwapExecutor。

三个入口使用相同的 `RouteFiContracts` 结构。`quoteEngine` 或 `swapExecutor` 为零地址、EOA 或其他无 runtime code 地址时分别通过 `InvalidQuoteEngine` / `InvalidSwapExecutor` 回滚。该门禁防止明显的错误配置，但不替代部署方对目标合约 ABI、owner、暂停状态和只读功能的验证。

Handler 不改写 `buyParams.feeMode` 或 `sellParams.feeMode`。固定路线 `BNB/base -> token` 使用 `feeMode=0`，`token -> BNB/base` 使用 `feeMode=1`。前端只有在买卖 Route 均完整时才使用调用方 Route 入口，否则直接选择内部询价入口；模拟阶段已经开始后不得因阶段失败自动换 Route 重试。

BNB 样本资金来源：

- 前端当前传 `msg.value == 0`，使用合约预充值余额里的固定 `0.001 BNB` 样本额。
- 如果外部调用方传 `msg.value > 0`，合约要求 `msg.value == buyParams.amountIn`，并使用该值。

`buyMinOut` 和 `sellMinOut` 不要传 `0`。固定路线 swap 需要有效保护边界；如果只是做宽松测税，可以传最小正数 `1`，避免最小接收限制本身导致买入或卖出阶段失败。

当前主网 Handler 已精确转入 `0.001 BNB` 固定测税样本额；`eth_call` 不会消耗该余额，余额不足时买入阶段会失败并通过 `TaxSimulationResult` 返回“模拟失败”。

## BNB 提取

- `owner` 是部署新 Handler 的地址，部署后不可修改。
- `withdrawAllBNB()` 只能由 `owner` 发送真实交易调用，并把 `address(this).balance` 全部转回 `owner`。
- 接口不接受自定义接收地址；余额为零、调用者不是 owner 或转账失败都会回滚。
- 成功提款触发 `BNBWithdrawn(owner, amount)`。
- 如果通过部署工厂发布，owner 会是部署工厂而不是操作部署的钱包；部署前必须确认该工厂能够调用提款并接收 BNB。推荐直接由项目受控 EOA 或可接收 BNB 的多签部署。

### Owner 提款脚本

仓库提供 `ca/bsc/scripts/withdraw-handler-bnb.mjs`，复用项目已有的 `viem`，不需要安装 `dotenv` 或其他依赖。脚本只适用于 BSC 主网，并会在广播交易前依次检查 chain ID、目标合约 bytecode、链上 `owner`、合约 BNB 余额及 `withdrawAllBNB()` 模拟结果。

1. 复制环境变量模板：`Copy-Item ca/bsc/.env.example ca/bsc/.env`。
2. 在 `ca/bsc/.env` 填入 owner 钱包的 `PRIVATE_KEY`。
3. 独立核对 `HANDLER_ADDRESS`，再把同一校验和地址完整粘贴到 `CONFIRM_WITHDRAW`。
4. 在项目根目录执行：`pnpm run withdraw:handler-bnb`。

`ca/bsc/.env` 已由本目录 `.gitignore` 排除。不要提交、截图或发送私钥；脚本不会打印私钥。提款会把 Handler 的全部 BNB 发送给合约链上 `owner`，不可指定其他接收地址。

测税结果是 Handler 合约视角，不等于用户 EOA 真实交易视角。遇到合约地址限制、白名单、黑名单、冷却期、反机器人、最大钱包或最大交易额规则时，结果只适合作为前端参考展示。

## 方法实测记录

2026-08-13 按用户提供参数更新 BSC RouteFi 活动配置：

- QuoteEngine 保持 `0x2c4d3753396133b928115d3f77E5E616bCB93eAa`；SwapExecutor 与 approve
  spender 切换为 `0x5676367988904FDc749ADC994686Bbb1DB2e2184`。
- 三个地址（QuoteEngine、新旧 SwapExecutor）的 EIP-55 校验均通过；BNB Chain 官方公共 RPC
  与独立 PublicNode 返回的新 SwapExecutor runtime 完全一致，为 `22647` bytes，hash 为
  `0xfbcc4c9b7b9915b2d767f81cb23aa57d5243b20b3f501f3d9971883d6f1b5b47`。固定路线 Exact
  Input/Output selector 均存在，EIP-1967 implementation/admin/beacon 三槽均为空。
- Handler 继续通过 `RouteFiContracts` 接收调用参数，无需重新部署；前端 Profile、Handler
  价格/测税参数、验证脚本与缓存身份已同步切换。旧 SwapExecutor
  `0xFfb3342C7f9d652ba94dC3828dAe522A36833Be7` 与新地址均以“MuskSwap交易路由”进入授权管理，
  旧地址只用于发现并撤销历史 allowance。
- BSC Handler 的现价、测税、固定 Route 与 Cheese 候选验证均通过；新 SwapExecutor 下
  KELL 双向测税结果为买入 `300` bps、卖出 `299` bps（整数舍入），USDT 双向均为 `0`
  bps。全部验证均为只读调用或 state override，未签名、未广播链上交易。

2026-08-11 按当时已由用户确认的 BSC 部署完成活动配置切换：

- 当时 QuoteEngine 为 `0x2c4d3753396133b928115d3f77E5E616bCB93eAa`，当时
  SwapExecutor / approve spender 为 `0xFfb3342C7f9d652ba94dC3828dAe522A36833Be7`；两者本地
  EIP-55 校验通过。按本次要求未重复执行链上 bytecode、询价或交易模拟确认。
- 前端 RouteFi、Handler 价格/测税调用参数、开发验证脚本和回归断言已原子更新；Handler
  runtime 仍保持参数化，不需要因本次地址切换重新部署。
- 授权管理统一显示“MuskSwap交易路由”，活动地址用于新授权；实际发布过的旧
  `0x7DFF5d775C1cAf95797F465fc09E1982F87a59e9`、
  `0x9120704eC1BB8c4A003a6C4ff2F5121A185a62cc` 与
  `0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6` 仅用于发现和撤销历史 allowance。

2026-08-11 对当前参数化 Handler、QuoteEngine
`0x3FE06729DCD5C5511816CeA7D70D9b1158197280` 与 SwapExecutor
`0x9120704eC1BB8c4A003a6C4ff2F5121A185a62cc` 完成 BSC 主网只读兼容验收：

- 两个用户提供地址的 EIP-55 校验通过；QuoteEngine runtime 为 `18266` bytes、hash 为
  `0x1a66a9592e8b8df656d9739fe1b83066cc7c4df115e47a41660566fedca46ae6`，
  SwapExecutor runtime 为 `22224` bytes、hash 为
  `0xd5af2bb16e5a327a3dc7029202bf31de3c94d53a927f57e94af0f1d63df5dcf5`。
  两个公共 RPC 返回一致结果，且两个地址的 EIP-1967 implementation/admin/beacon 槽均为空。
- WBNB/USDT Exact Input、Exact Output、Route hash 与 SwapExecutor 两个固定路线方法 selector
  均通过双 RPC 只读验证；Handler 价格、KELL 两腿买卖测税和 USDT 零税门禁通过，未签名、
  未广播交易。
- 当时的新授权、交易和 Handler 调用参数只使用该次 SwapExecutor；实际发布过的旧
  `0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6` 继续仅在授权管理中用于发现和撤销历史
  allowance。未实际发布的候选 `0xccb3bf1076c8CFe575D94D2AfA923fd0AB862396`
  不进入授权管理扫描范围。

同日对未实际发布的候选参数化 Handler、QuoteEngine
`0x68e4DeA4fEFaed2c55BD0fDb74A03bE1c263ffad` 与 SwapExecutor
`0xccb3bf1076c8CFe575D94D2AfA923fd0AB862396` 完成 BSC 主网只读兼容验收：

- 两个候选地址的 EIP-55 校验通过；QuoteEngine runtime 为 `18266` bytes、hash 为
  `0x02773e31d343e9f59afc9d27909ab8d0847d941180ec113b6f9d9593488515d0`，
  SwapExecutor runtime 为 `22224` bytes、hash 为
  `0x1348497860deb5349f63ad8d3c1a89d82f42a684ccd342bc0eba6553a668464c`。
  两个公共 RPC 返回一致结果，且两个地址的 EIP-1967 implementation/admin/beacon 槽均为空。
- WBNB/USDT Exact Input、Exact Output、Route hash 与 SwapExecutor 两个固定路线方法 selector
  均通过双 RPC 只读验证；Handler 价格、KELL 两腿买卖测税和 USDT 零税门禁通过，未签名、
  未广播交易。
- 旧 LUCiC 样本在新 SwapExecutor 上只完成买入阶段、卖出阶段不可执行，因此当前 live
  Handler 门禁改用双向可执行的 KELL 两腿税币样本；该调整不改变 Handler runtime 或前端
  降级规则，实际提交仍由最终 Gas 预估兜底。
- 该候选组合未实际发布，未形成用户 allowance，现已退出活动配置且不进入授权管理；
  `0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6` 仍只用于发现和撤销更早的历史 allowance。

2026-07-20 对当前参数化 Handler `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48` 与新 QuoteEngine `0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95` 完成 BSC 主网只读兼容验收：

- 新 QuoteEngine 的 EIP-55 校验通过，runtime 为 `13660` bytes，runtime hash 为 `0x4e9f885a0c43065e187cb431f1ff1285d325c6a8faf5f8c2733d8ad502197f2e`。
- 已部署 Handler 的可执行 runtime 继续与当前参数化源码一致；使用新 QuoteEngine 的 RouteFi 价格、FourMeme/OpenFour/Flap USD 换算、internal/routed 测税、单腿与多腿 paired route、USDT 零税、owner 与提款 `eth_call` 门禁全部通过。
- Handler 的 `RouteFiContracts` 在每次调用时接收 QuoteEngine/SwapExecutor，因此本次切换由前端 RouteFi 配置直接生效，不修改 Solidity runtime、不重新部署 Handler，也没有广播部署、充值、提款或测税交易。

2026-07-17 对 RouteFi 调用参数化源码执行部署前只读回归：

- `0.8.34 + viaIR + optimizer runs=200` 编译通过，源码 SHA-256 为 `B437EC7F211E8EC69F4F53AC5F2B4E8CB9D7295BFD8E46BAB4D85DAC99085155`，creation bytecode `17463` bytes、runtime `17417` bytes，低于 EIP-170 上限。
- 零地址/无 code 的 QuoteEngine 与 SwapExecutor 门禁、内部询价、普通 routed Route、三腿买卖 routed Route、五腿拒绝、卖出实际余额、owner/提款边界全部通过；没有广播交易。
- 当前 QuoteEngine/SwapExecutor 的 BSC 主网 internal/routed 买卖阶段通过；KELL 两腿回归与 USDT 零税回归通过。
- RouteFi 价格 runtime 回归通过；本轮样本 Route 为两腿，本地 spot 与 GeckoTerminal 偏差 `5 bps`；FourMeme、OpenFour、Flap 募集币价格到 USD X18 的换算断言通过。
- 三跳浏览器真实页面已观察到 `FIST -> USDT -> USDC -> CYS`、3 条连续 legs 且每 leg 单池；三腿合约向量证明当前 Handler Route 结构无需额外字段或重写，只需沿用 `1–4 legs` 校验。

同日对参数化 Handler `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48` 完成部署后只读验收：

- 链上 runtime 为 `17417` bytes，EIP-1967 implementation/admin/beacon storage 均为空，owner 为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，余额为 `0.002 BNB`；可执行 runtime 与当前源码完全一致。
- RouteFi 价格、FourMeme/OpenFour/Flap USD 换算、internal/routed 测税与 owner/非 owner 提款 `eth_call` 全部通过；没有广播测税或提款交易。

2026-07-16 对修复内盘 USD 换算后的部署前源码执行只读回归：

- `0.8.34 + viaIR + optimizer runs=200` 编译通过，creation bytecode `17154` bytes、runtime `17108` bytes，低于 EIP-170 上限。
- FourMeme `0x36a3c3C4cE585467b267593e12c7cF72b04a4444` 的原始价格 `8708808781` 为 BNB X18；OpenFour `0x902d44f100a3F52C16123125d672E82a0bB89c8f` 的原始价格 `5739798868` 为 WBNB X18；Flap `0xa9450cE7821a26F1Dcc0A8c760BC1b55132B7777` 的原始价格 `5557693847` 为 BNB X18。
- 在同一 BNB/USD oracle 快照下，编译后 Handler runtime 分别返回 `5067043774582`、`3339585568224`、`3233631454845` USD X18，与 `rawQuotePrice * quoteUsd / 1e18` 完全一致；验证通过 state override + `eth_call` 完成，未部署合约、未发送交易。

同日对新部署 Handler `0xd8E86f547dfD20328536F80db59aAE73D800037E` 完成部署后只读验收：

- 链上 runtime、owner immutable、非代理状态和 `0.002 BNB` 预充值余额均通过门禁；可执行 runtime 与当前源码完全一致。
- deployed RouteFi 价格返回 `162340792949978792` USD X18；FourMeme、OpenFour、Flap 分别返回 `5072845999796`、`3343409696937`、`3237334256477` USD X18，与同一 oracle 快照下的募集币换算值完全一致。
- internal/routed 测税买卖阶段均成功，非 owner 提款按预期返回 `Unauthorized`，owner 提款 `eth_call` 成功且链上余额未发生变化；所有验收均未广播交易。

2026-07-11 对当时的待部署源码执行：

- `0.8.34 + viaIR + optimizer runs=200` 编译通过，creation bytecode `17077` bytes、runtime `17031` bytes，低于 EIP-170 上限；源码 SHA-256 为 `631382B3B8A62CA2136EA0144BA7A52C46FDF2B609F456F5F8668B7156041E46`。
- `validate-handler-tax-routes-and-withdraw.mjs` 的 ABI、BNB/WBNB Route 边界、内部询价、调用方 Route、transfer 后实际卖出余额、无效 Route、owner 权限、全额提款、零余额和接收方拒收 EVM 向量全部通过。
- 验证脚本额外通过 BSC state override 直接执行当前编译 runtime，并连接真实 QuoteEngine / SwapExecutor 验证 internal 与 routed 买卖阶段；deployed 验证不再人为设置 `30,000,000` gas 上限，避免复杂 QuoteEngine 路线被验证脚本误判失败。
- `validate-routefi-price-handler.mjs` 使用 BSC 主网真实 QuoteEngine、oracle 和池状态通过，本轮 RouteFi spot 与 GeckoTerminal 样本偏差 `20 bps`；该偏差是运行时市场快照，不作为固定断言。
- 修复版 Handler `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` 曾针对上一组 RouteFi 地址完成 deployed internal/routed 测税、owner/提款 `eth_call`、价格读取与前端 ABI 原子切换；验证期间未广播提款或测税交易。2026-07-16 RouteFi 地址更新后，该记录仅作为历史结果，不能代替新 Handler 的部署验收。

2026-07-08 使用 RouteFi V1 Pure Onchain 新地址对当前源码和 BSC 主网 Handler `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` 做过本地编译、BSC `eth_call` / state override 和已部署地址验证：

- `0.8.34 + viaIR + optimizer runs=200` 编译通过，runtime 非空。
- 验证脚本 native bridge 向量通过：`ZERO_ADDRESS <-> WBNB` 返回 `1e18`，非 native bridge token 对返回 0。
- 默认样本 route 返回两段 `protocolType=1`，未出现 `protocolType=3 CUSTOM_ROUTER`。
- state override 执行 `getTokenPrices([{ RouteFi, WBNB }, { RouteFi, 默认样本 }])` 均返回非 0。
- 已部署 Handler 执行 `getTokenPrices([{ RouteFi, 默认样本 }])` 返回非 0 USD X18 参考价。

2026-06-24 对旧 BSC 主网 Handler `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1` 做过一次方法级 `eth_call` 验证：

- `detectTokenPoolTypes` 对 FourMeme、OpenFour、Flap、普通 RouteFi 和测税样本 token 的返回分别为 `1 / 2 / 3 / 0 / 0`，符合当前枚举约定。
- `getTokenPrices` 对上述 5 个样本均返回非 0 USD X18 参考价。
- `simulateTokenTaxes` 使用合约预充值余额里的 `0.001 BNB` 样本、`buyMinOut=1`、`sellMinOut=1`、`flags=7` 可返回 `statusBits=7`、`failedStage=0`，说明买入、转账和卖出三段流程都能在 `eth_call` 临时状态中执行完成。
- 同一测税样本在本次 Handler + RouteFi `eth_call` 路径下没有测出额外买税、卖税或转账税；这只代表该样本路径的实测结果，不等于断言 token 永久无税。

## 限制

- 第一版只支持 BSC。
- 第一版只做目标 token 的 `BNB -> token -> BNB` 样本测税。
- 不支持任意 ERC20 `tokenA -> tokenB` 综合路径模拟。
- RouteFi spot 参考价只用于前端展示，不用于链上清算、抵押、风控或交易保护。
- 如果 QuoteEngine 或内盘合约 ABI 变更，需要同步扩展 `Handler.sol` 和验证脚本。
