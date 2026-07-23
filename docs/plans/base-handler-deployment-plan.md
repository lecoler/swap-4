# Base Handler 合约开发与部署计划

更新时间：2026-07-23

状态：阶段 D 部署与阶段 E 部署后只读验收已完成，等待阶段 F 的独立充值确认。Base Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 仅支持 V2/V3 现价和可验证的逐腿同池直接反转测税；其他 route family 明确返回不支持。receipt、部署指纹、immutable owner、非代理槽、价格质量、Oracle/Sequencer、测税、提款权限、跨 RPC 与真实 Origin 门禁均已通过。当前链上余额为 0，尚未充值，也未修改前端 Handler 配置。

## 1. 目标与边界

- 在根目录新增 `ca/`，作为后续按链管理 Handler 合约的目录。
- 本轮只建设 `ca/base/`；现有 `contracts/` 保持原样，继续作为当前 BSC Handler 的有效源码、脚本和部署记录。
- 将来确实需要重新部署 BSC Handler 时，再把现有工程整理迁移到 `ca/bsc/`，不在 Base 开发期间顺手搬迁。
- Base Handler 只服务于前端的参考价格和模拟测税读取，不提供池子类型检查，不参与用户 Swap 交易提交，不托管用户资产。
- Base Swap 继续支持 RouteFi 返回的全部协议与 venue；Liquidity 仅支持 Uniswap V2/V3 的限制与 Handler 无关。
- 在 Base Handler 完成部署后验收以前，前端 `getHandlerAddress(8453)` 必须继续返回 `undefined`，现有 GoPlus/Honeypot 候补和 RouteFi 交易不得被阻断。

## 2. 目录方案

当前目录：

```text
ca/
├─ README.md
└─ base/
   ├─ Handler.sol
   ├─ README.md
   ├─ remix.config.json
   ├─ .env.example
   ├─ deployments/
   │  └─ base-mainnet.json
   ├─ prototype/
   │  └─ RouteAwarePriceHandler.sol
   ├─ test/
   │  └─ HandlerValidationHarness.sol
   └─ scripts/
      ├─ handler-deployment-config.mjs
      ├─ validate-route-aware-price.mjs
      ├─ validate-handler-security.mjs
      ├─ withdraw-handler-assets.mjs
      └─ withdraw-handler-assets.test.mjs
```

`prototype/RouteAwarePriceHandler.sol` 仅保留为历史验证基线，不会被部署或由前端导入；部署候选源码是 `ca/base/Handler.sol`。

目录规则：

- `ca/README.md` 解释 `contracts/` 为暂未迁移的 BSC legacy 工程、`ca/base/` 为 Base 工程，以及未来迁移到 `ca/bsc/` 的条件。
- Base 的源码、验证脚本、环境模板和部署记录只放在 `ca/base/`，不得引用 `contracts/.env` 或把 BSC 地址作为默认值。
- `.env`、私钥、编译缓存、依赖缓存、artifact、broadcast 和临时验证输出必须被忽略；只提交 `.env.example` 和可复现脚本。
- `.env` 只允许包含 `BASE_RPC_URL` 和 `PRIVATE_KEY`。Handler 地址写入版本化的 `deployments/base-mainnet.json`，不得从环境变量读取；前端 Handler 配置与该部署记录保持两个独立文件，部署验收后在同一发布改动中分别更新。
- Base Handler 与 BSC 一样使用 Remix 手工编译和部署；仓库不新增会广播部署交易的 viem 脚本。viem 仅用于部署前后只读校验、提款保护脚本和前端接入验证。
- 不在 BaseScan 或其他公共区块浏览器发布 Handler Solidity 源码、Standard JSON Input 或编译元数据。`ca/base/Handler.sol` 只能保存在本地或确认私有的 Git 仓库中；任何远端 push 前必须重新确认仓库可见性，避免通过代码仓库间接开源。前端调用必需的 ABI/selector 会进入公开网页产物，不能被当作秘密；链上 runtime bytecode 也始终公开。
- Base 复用 BSC 的核心 Remix 编译设置，但额外配置 `metadata.appendCBOR=false`，不在 creation/runtime bytecode 末尾附加 CBOR metadata。该项不改变合约运行逻辑；不额外设置 `metadata.bytecodeHash="none"`。
- 根目录命令必须显式带链名，例如 `validate:handler:base:price`、`validate:handler:base:tax`，避免与现有 BSC 命令混淆。
- 暂不抽取 `ca/shared/`。先保证 Base 源码和测试独立、可审计；只有 BSC 迁移时确认两链 ABI 与逻辑稳定一致，才评估共享接口或库。

## 3. 当前 BSC Handler 不可直接部署到 Base 的原因

现有 `contracts/Handler.sol` 固化了以下 BSC 语义：

- WBNB、BNB/USD Oracle 和 BSC Uniswap V4 StateView。
- FourMeme、OpenFour、Flap 合约以及 BSC 募集币白名单。
- `BNB -> token -> BNB`、`withdrawAllBNB`、`BNBWithdrawn` 等命名与行为说明。
- 使用合约预充值余额的固定 `0.001 BNB` 测税样本。

Base 版本不能只替换文件目录或直接编译部署，必须先完成链级常量、价格口径、样本金额、验证脚本和管理接口审查。

## 4. Base Handler 设计

### 4.1 Base 专用核心接口

- 保留 `RouteFiContracts { quoteEngine, swapExecutor }` 调用参数，不把 RouteFi 地址固化进 Handler runtime。
- Base 现价主入口改为调用方传入已发现 Route 的批量接口（暂名 `getTokenPricesWithRoutes`）。请求至少携带 token、Quote、Route；返回项必须同时包含明确状态和 USD X18 价格，不能再只用 `0` 混合表达“不支持的 Route”“池读取失败”“Oracle 不可用”和真实零值。
- Base 不把会在 Handler 内部调用 `quoteBestExactInput` 的 `getTokenPrices` 作为前端生产接口。若开发期保留，只能作为诊断方法，不能进入 Base 前端 ABI 或正常请求路径。
- Base 测税只保留 `simulateTokenTaxesWithRoutes`：调用方提供完整买入 Route 及其逐腿逆序、同 adapter/venue/pool/fee/poolHops 的 V2/V3 直接反转卖出 Route；Handler 同时校验规范反向 adapterData 和两条 routeHash。Infinity、Uniswap V4、Custom Router、Native Bridge、未知协议及非单池 leg 一律返回不支持，不提供 independent-route 回退。
- Base Handler 舍弃 `detectTokenPoolTypes`，源码和 Base ABI 均不包含该方法；现有 BSC Handler 与 BSC 池类型读取保持不变。前端接入时必须把 Handler 的价格、测税、池类型检查拆成按链能力开关，Base 只启用价格和测税，不能因为配置了 Base Handler 地址而触发池类型调用。
- 保留 Quote、Route、Leg 与 RouteFi 当前 ABI 一致的结构和 routeHash/首尾 token/连续 leg/pool hop 校验。
- QuoteEngine、SwapExecutor 必须拒绝零地址和无 runtime code 地址。
- 价格和测税入口仍只允许由前端通过 `eth_call` 使用，不发送真实交易。

当前 Base RouteFi 参数已经过 EIP-55、runtime code 和只读调用验证：

- QuoteEngine：`0xad063692b5BfcB2482008af0736Fc3479622E5c8`。
- SwapExecutor/ApprovalSpender：`0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3`。

这些地址是调用参数而不是 Base Handler 构造参数；实施时仍须在部署前使用至少两个 Base RPC 重新核验。

### 4.2 Base 链级逻辑

- Native sentinel 继续使用零地址；wrapped native 使用已验证的 Base WETH `0x4200000000000000000000000000000000000006`。
- 完全移除 FourMeme、OpenFour、Flap 及所有池类型判断、募集币白名单和 BSC 内盘探测逻辑。
- Base Swap 仍支持 RouteFi 返回的全部协议与 venue；仅 Handler 价格和测税能力限制为 V2/V3。Handler 对其他 family 返回不支持并由前端沿用候补，不得阻断 RouteFi 路线、报价或提交。
- ETH/USD 使用已按 Chainlink 官方部署资料和 Base 链上只读调用交叉核验的 feed `0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70`，其 `decimals=8`。实现仍须校验 answer、round 完整性和 heartbeat/staleness，并在部署前从至少两个 Base RPC 重验 runtime code 与最新 round。
- Base 使用 Chainlink 官方列出的 Sequencer Uptime Feed proxy `0xBCF85224fc0756B9Fa45aA7892530B47e10b6433`。该 EIP-55 地址已在 Base 官方 RPC 与 PublicNode 验证非空 runtime、`latestRoundData` 和非空 aggregator runtime；价格读取仅在 `answer=0` 且恢复后已超过 3600 秒宽限期时继续，否则返回 `SEQUENCER_UNAVAILABLE` 和零价格。ETH/USD proxy `0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70` 使用 Chainlink Data Feed Directory 当前列出的 1200 秒 heartbeat，并校验 `startedAt`、`updatedAt`、`answeredInRound` 与正价格。两个 proxy 都可能更新 aggregator，部署前与部署后验收必须重新核对。
- 预充值测税样本固定为 `0.0001 ETH`（`100_000_000_000_000 wei`）。2026-07-23 Base 主网只读实测中，该金额的 WETH -> USDC RouteFi 报价成功并返回约 `0.194916 USDC`；最终仍须用 Base Handler runtime 覆盖真实 token 的分级测税门禁。

### 4.3 RouteFi 现价计算

- 前端先通过现有 `quoteRoute*` 流程取得用于当前交易展示/执行的 Quote 与 Route，再把同一份数据传给 Base Handler；Handler 不得为现价再次调用 `QuoteEngine.quoteBestExactInput`，也不得自行选择另一条 Route。
- Handler 校验 Route 非空、最多四腿、首尾 token、相邻 leg 连续性、pool hop 数量、routeHash 和受支持结构。Native/WETH 的 1:1 特例单独处理；其他 token 没有有效 Route 时返回明确的 unavailable 状态。
- 不直接把询价结果的 `amountOut` 当成现价。沿 Route 的连续 legs 读取经过验证的池状态和现货比例，逐腿组合 `WETH -> token` 的 spot ratio，再使用 ETH/USD 锚点换算为 token USD X18 价格。
- `amountOut` 只用于路由流动性质量门禁，不参与最终现价定价：将它的有效成交比例与逐腿池状态的 spot ratio 比较，偏差过大时返回 quality rejected 状态和零价格。阈值必须通过 Base 主网深流动性、浅流动性和合法高滑点样本确定，不得直接照搬测税或前端滑点阈值。
- 只有单池 V2-like 和 V3-like route family 进入 Handler 现价计算，并分别使用真实 ABI 与池数学；其他 family 返回 `UNSUPPORTED_ROUTE` 和零价格。禁止用储备比例套算不兼容池或输出伪价格。
- 若 RouteFi 无有效路径、Oracle 不可用、池状态不可读、质量门禁未通过，或某个新增/自定义 route family 尚无已验证的 spot 数学，则返回对应状态并由前端沿用候补价格。
- 每次请求和响应必须绑定 `chainId + token + routeHash + Handler schema/version`。Route 已改变或组件已发起更新请求时，旧响应不得覆盖新 Route 的现价。

### 4.4 模拟测税与资产提取

- 模拟测税沿用当前 BSC Handler 已验证的买入后实际余额校准、按调用方卖出 Route 测算和转账税探测，但 Base 只提供 V2/V3 `simulateTokenTaxesWithRoutes`。Handler 验证买卖 Route 为逐腿逆序、同池、同 adapter/venue/fee/poolHops 且 adapterData 为规范反向编码；不包含内部寻路入口。
- Route 连续性、routeHash、首尾 token、最多四腿、买卖方向、approve/transfer 兼容和调用方指定 Route 校验继续保留。Base Swap 支持全协议，但 Handler 只对已验证可执行的 Route 返回有效测税结果，失败不得换 Route 悄悄重试。
- Base Handler 继续使用 `owner = msg.sender` 的 immutable owner 模式，无构造参数。部署交易必须由当前 BSC Handler 的同一项目受控 EOA `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` 直接发送，不使用多签或部署工厂。
- 主币提取保持 BSC 的安全边界：仅 owner 可调用、一次提取合约全部 ETH、固定发送到 immutable owner，不接受任意 recipient；Base 方法使用链无关命名 `withdrawAllNative`，成功事件使用 `NativeWithdrawn`。
- ERC-20 提取使用 `withdrawAllToken(address token)`：仅 owner 可调用，token 必须为非零合约地址，一次提取该 token 的全部余额，收款地址同样固定为 immutable owner，并兼容无返回值或返回 bool 的 ERC-20。
- 提款工具从 `deployments/base-mainnet.json` 读取 Handler 地址；ETH 模式要求 `--confirm-handler`，ERC-20 模式同时要求 `--confirm-handler` 与 `--confirm-token` 完全匹配，链、bytecode、owner、余额与 `simulateContract` 任一门禁失败均不得广播。

## 5. 已确认的部署输入

- 部署方式：Remix 手工部署，不提供 viem 部署广播脚本。
- Owner：与 BSC 相同的项目受控 EOA，不使用多签或部署工厂。
- 测税样本：`0.0001 ETH`；首次充值金额和上限同为 `0.0001 ETH`。由于 `eth_call` 不落盘、不消耗 Handler 余额，不预留第二份样本资金；需要追加充值时必须重新确认。
- 源码公开：不在 BaseScan 或其他公共服务验证/发布源码，只做本地编译产物、链上 runtime 和 immutable owner 的一致性校验；接受链上 bytecode 和前端必要 ABI 对公众可见。
- 提款 ABI：不复用带 `BNB` 的旧方法名；`withdrawAllNative` 与 `withdrawAllToken` 都只允许 owner 调用、全额提取并固定转给 owner。
- Handler 地址：`deployments/base-mainnet.json` 当前记录已通过 EIP-55、chainId、runtime、owner 与本地 bytecode 验收的 `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`；前端地址仍保持未配置。

私钥不得写入源码、文档、命令参数、日志或 Git。节点与私钥只放本地 `.env`；业务合约地址不得放 `.env`。部署和充值是两个独立链上写入，必须分别确认。

## 6. 实施阶段

### 阶段 A：工程骨架

- 已创建 Base README、Remix 配置、环境模板、外部部署记录、完整源码、测试 harness、价格/安全验证和提款工具。
- `ca/base/remix.config.json` 复用 `contracts/remix.config.json` 的 optimizer `enabled=true`、`runs=200`、`viaIR=true` 和相同 `outputSelection`，仅额外增加 `settings.metadata.appendCBOR=false`。
- Remix 配置文件不锁定具体 compiler 版本，因此编译和部署前仍须手动选择与 BSC 相同的 Solidity `0.8.34`，并在确认门再次核对。
- 不新增部署广播脚本；只提供能够独立复算完整 creation/runtime hash 的只读验证脚本，并断言 Base 产物没有 CBOR metadata 附录。
- 已建立 Base 专用环境变量名称、忽略规则和根目录 pnpm 命令；未修改现有 BSC 脚本行为。

### 阶段 B：Base 源码适配

- 本阶段主体已完成，当前产物为部署前候选，不代表已经允许广播部署。
- 从当前参数化 Handler 的已验证 ABI 和 RouteFi 防护逻辑建立 Base 版本。
- 移除池类型接口、BSC 内盘、募集币和 BNB 专属价格逻辑。
- 接入核验后的 Base WETH、ETH/USD feed、Sequencer Uptime Feed 与 native 语义。
- 新增调用方传入 Quote/Route 的现价接口和逐项状态结果；实现逐腿池状态 spot ratio 与 ETH/USD 锚点组合的 USD X18 现价，不在 Handler 内部发现最优路径。
- 生产测税只保留 V2/V3 direct-reverse routed 路径；保留 owner 提款、RouteFi code 门禁、route 校验、ERC-20 approve/transfer 兼容逻辑和批量上限。

### 阶段 C：部署前自动化门禁

- V2/V3、价格、提款、Oracle/Sequencer 和结构性安全向量必须全部通过；其他 route family 的负向“不支持”向量取代 V4/Infinity 真实路线专项。
- 使用 mock/state override 覆盖零地址、EOA、Route 不连续、routeHash 错误、超腿数、买入、转账、卖出、余额校准和 owner/非 owner 提款。
- 使用 Base 主网真实 QuoteEngine/SwapExecutor 做只读 V2/V3 direct-reverse routed 测税，并覆盖 V4/Infinity/未知 family、非直接反转和非法 adapterData 的负向向量。
- Handler 价格读取必须使用独立 direct `eth_call` 和 endpoint failover，但生产方案不能依赖 `200_000_000` gas。route-aware 单项和批量调用必须在所有启用的 Base endpoint 上通过，以上述 endpoint 的最低共同 gas 上限为门禁；当前已知 PublicNode 上限为 `50_000_000` gas，目标应显著低于该值，并根据实测限制批量大小。
- RPC transport/revert 与 Handler 返回的逐项业务状态必须分开处理。不得把空 revert、整批异常或所有项目意外失败解释为真实零价；满足 endpoint capability failure 条件时应切换节点。
- 所有测税向量固定使用 `0.0001 ETH`。小额样本因目标 token 最小交易量、整数舍入或自身限制失败时返回 unavailable，不扩大样本、不伪造 0% 税率，也不阻断 RouteFi 正常交易。
- 验证 ETH/WETH native bridge 只对零地址与 Base WETH 返回 1:1。
- 验证价格统一为 USD X18；Oracle 不可用或过期、适用且已核验的 Sequencer feed 不可用或恢复宽限期未结束、route 不支持时，必须返回对应状态和零价格，不输出伪价格。
- 记录源码 SHA-256、creation/runtime bytecode 大小与 hash，并确认 runtime 低于 EIP-170 上限。
- 执行 lint、脚本测试和前端现有完整回归，确保未启用 Handler 时行为不变。

#### 2026-07-23 Base RouteFi 与完整 Handler runtime 可行性预检

本节只记录部署前的结构性结论，代币实时价格、单次路由和池子快照不作为长期配置。

- 已对 `USDC / EURC / DAI / USDT / AERO / wstETH` 执行 WETH 价格路由、`0.0001 ETH` native 买入路由和 token 反向卖出路由的只读询价。Base 官方 RPC 在允许足够 `eth_call` gas 时，六个样本的三类询价均成功。
- 预检期间六个样本的最优路由均由 `protocolType=1 / UNISWAP_V3` 的 1–2 条连续 leg 组成；返回池的 `token0/token1/slot0/liquidity` 可读、liquidity 非零，现有 BSC Handler 的 V3 spot 数学可复用。这只证明当前样本，不代表 Base 路由可以被永久限制为 V3。
- EURC 样本证明“Route 存在且池状态可读”不等于“探针规模下流动性足够”：约 10 USD 询价已出现显著价格影响。因此 Base Handler 除了读取 V3 spot，还必须实施上述路由流动性质量门禁，避免浅池被当作稳定价格源。
- 通过 state override 临时注入的最小合约进行了“合约 -> QuoteEngine”嵌套普通 `CALL` 验证；六个样本在 Base 官方 RPC 与 `200_000_000` gas 上限下全部成功，只证明 QuoteEngine ABI 和 Route 结构可被合约调用，不代表该嵌套架构满足生产 RPC gas 门禁。
- `SwapExecutor.swapExactInputWithRoute` 已对 USDC 单腿、AERO 双腿和 wstETH 单腿执行带余额 state override 的 native 买入 `eth_call`，均成功且输出不低于 quote 的 `amountOutMin`；未签名、未授权、未广播交易。
- 使用当前 BSC Handler 源码替换 Base WETH、ETH/USD feed 后编译得到 `17,326 bytes` runtime，并通过 state override 注入 Base 主网执行完整 `getTokenPrices`。Base 官方 RPC 默认 gas 下，区块 `48997658`（北京时间 `2026-07-23 13:31:03`）得到以下一次性快照：

| 验证代币（Base） | Handler USD X18 | 当次 Route |
| --- | ---: | --- |
| WAGMI `0x2Ce1340F1d402aE75aFEb55003d7491645dB1857` | `613735846526120` | WETH → USDC，Uniswap V3 fee 100；USDC → WAGMI，Uniswap V2 fee 30 |
| RUSSELL `0x0C5142BC58f9A61AB8C3D2085DD2F4e550c5cE0B` | `2470919203126960` | WETH → RUSSELL，Uniswap V2 fee 30 |
| GURU `0x41b481c3D2e3960F8f312212AdfeeCF6Ce7C35EF` | `48516121139685861` | WETH → USDC，Uniswap V3 fee 100；USDC → GURU，Uniswap V3 fee 100 |
| BRIUN `0x8c81B4c816d66D36c4bF348BdeC01dBCbC70E987` | `144119208993126` | WETH → BRIUN，Uniswap V3 fee 10000 |

- 同一快照下 WETH 为 `1924227321070000000000` USD X18。四个 token 的 Handler 结果与独立池状态 spot 复算一致；与时点不同的外部行情索引相比偏差约为 WAGMI `+0.20%`、RUSSELL `+0.51%`、GURU `+0.30%`、BRIUN `+1.21%`。这些数值只验证 V2/V3 逐腿 spot 数学，不得写入业务配置或作为未来价格承诺。
- WAGMI 地址在 Base 上是 45-byte EIP-1167 minimal proxy，已解析并确认实现 `0x766E0671bbBF59370C35a8882366a2085B46EB7b` 存在 runtime code；该样本未因代理形态影响 ERC-20/池状态价格读取。
- 完整 runtime 暴露出内部路径发现的生产阻断：`getTokenPrices` 会捕获嵌套 QuoteEngine 失败并返回 `0`，因此 RPC 层看不到 revert，也无法触发 endpoint failover。Base 官方 RPC 的显式 gas 阈值观测如下：

| 代币 | `50M` gas | `75M` gas | `100M` gas | `150M` gas |
| --- | --- | --- | --- | --- |
| WAGMI | 返回 0 | 正常正价 | — | — |
| RUSSELL | 返回 0 | 正常正价 | — | — |
| GURU | 返回 0 | 当次限流，未定界 | 正常正价 | — |
| BRIUN | — | — | 返回 0 | 正常正价 |

- `base-rpc.publicnode.com` 将 `eth_call` 限制在 `50_000_000` gas；四个 token 的单项完整 Handler 调用均返回 0，请求 `100_000_000` gas 的批量调用直接报 `out of gas: gas required exceeds: 50000000`。这证明“统一提高到 200M gas + 节点切换”不能成为生产方案。
- NodeReal endpoint 在本地 CLI 请求中因缺少白名单 Origin 返回 `Unspecified origin not on whitelist`；这不是 QuoteEngine 合约失败。在实施 Handler 以前，必须使用真实线上 Origin 通过 Chrome 重复 route-aware Handler 调用、gas 上限、限流和 failover 验证。
- 结论为“现价数学通过、内部路径发现架构不通过”：QuoteEngine/SwapExecutor 地址、ABI、Route 结构、V2/V3 spot 数学和双向询价足以开始 Base Handler 开发；但必须先完成由前端传入既有 Route 的 route-aware 现价接口，并在 Base 官方 RPC、PublicNode 和真实线上 Origin 的 NodeReal 上满足最低共同 gas 门禁，才可进入 Remix 部署。

#### 2026-07-23 route-aware 现价原型结果

本节结果来自 `ca/base/prototype/RouteAwarePriceHandler.sol` 和 `pnpm run validate:handler:base:price-prototype`。原型只实现价格接口，不是可部署的完整 Base Handler；实时价格仍只作为当次快照。

- 使用 `Solidity 0.8.34 + viaIR + optimizer runs=200 + metadata.appendCBOR=false` 编译通过；runtime 为 `7,379 bytes`、hash 为 `0x34a50739331d2b051b22a8be57872dc7993588070be0f3e734a2a5d631867b39`，低于 EIP-170。
- 原型接收调用方现有 Quote/Route，通过 QuoteEngine 的纯 `hashRoute` 校验 routeHash，然后只读取沿途 V2/V3 池状态和 Base ETH/USD Oracle；没有调用 `quoteBestExactInput`，逐项返回 `status + priceUsdX18 + quoteSpotDeviationBps`。
- Base 区块 `48998836` 的一次性快照中，WAGMI、RUSSELL、GURU、BRIUN 的独立池状态复算与原型结果一致；Quote 有效成交比例相对 spot 的偏差分别为 `113 / 110 / 86 / 184 bps`，均通过原型阶段 `3,000 bps` 防御性质量门禁。该阈值仍须用更多深/浅池样本收敛后才能成为生产参数。
- PublicNode 的最小候选门禁为：WAGMI/GURU 单项 `150,000 gas`，RUSSELL/BRIUN 单项 `100,000 gas`，四项批量 `300,000 gas`。Base 官方 RPC 与 NodeReal 的四个单项和四项批量均在统一 `500,000 gas` 下返回 `OK` 和正价格，远低于 PublicNode `50,000,000 gas` 上限。
- 从 `https://app.muskswap.club` 真实浏览器 Origin 对 NodeReal 执行同一 `500,000 gas` 四项批量 `eth_call/stateOverride`，HTTP 200，四项状态均为 `OK` 且价格均为正。
- 篡改 routeHash 与伪造受哈希保护的 Custom Router 负向向量分别返回 `INVALID_ROUTE`、`UNSUPPORTED_ROUTE` 和零价格；RPC transport 错误与业务状态不再混合为无说明的零价。
- 本轮没有部署、充值、签名或广播交易，没有修改 `src/`、Base Handler 地址或页面运行链路，因此不增加当前页面加载、首屏 bundle 或周期 RPC 请求。
- 阶段结论当时为“route-aware V2/V3 现价原型与 RPC Gas 门禁通过，完整 Handler 仍不可部署”。后续决策已明确 Base Handler 只支持 V2/V3，其他 route family 返回不支持，因此不再补充 V4/Infinity 价格数学或测税回退。

#### 2026-07-23 完整 Handler 候选结果

本节结果来自 `ca/base/Handler.sol`、`pnpm run validate:handler:base:price`、`pnpm run validate:handler:base:security` 与 `pnpm run test:handler:base-withdraw`。所有链上操作均为只读调用或 `stateOverride`。

- 完整候选包含 V2/V3 route-aware 价格、V2/V3 direct-reverse routed 测税、immutable owner、ETH/ERC-20 全额提取、Base WETH、ETH/USD Oracle 和 Base Sequencer Uptime Feed 门禁；ABI 不包含 `simulateTokenTaxes`、`detectTokenPoolTypes`、Infinity 或 Uniswap V4 状态读取。
- `Solidity 0.8.34 + viaIR + optimizer runs=200 + metadata.appendCBOR=false` 最终候选的 creation/runtime 分别为 `14,645 / 14,566 bytes`，低于 EIP-170 上限。源码 SHA-256 为 `fe722ad6cd77b1bbb250be622ea238f43d93ac34a4e8df81f4a0c1d6eafa96ec`；creation hash 为 `0xf557af10b4ce67a6d2b905e9e2cbd52dac6023e6b33df43d7245b468a5fe640d`；注入预期 owner `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` 后的 runtime hash 为 `0xbf7d6270c4c863b355f71099bc970d3d01e320d2a7bd4a922ad0b0900622206b`。
- 四个用户样本已改用完整 Handler runtime 重跑 route-aware V2/V3 价格、Route hash 篡改、unsupported family 和三类 RPC Gas 门禁；NodeReal 继续使用真实线上 Origin 验证。
- Base 主网 USDC 的固定 `0.0001 ETH` V2/V3 direct-reverse routed 向量已完成买入、卖出和转账三阶段，`statusBits=7`、`failedStage=0`；所有状态变化随 `eth_call` 回滚，没有真实资产转移。独立寻路模式已从 Base ABI 移除。
- 实现期间发现 routeHash 校验对 memory Route 清零后未恢复会污染后续 SwapExecutor 参数并触发 `ROUTE_HASH_MISMATCH`；候选实现已在校验返回前恢复原始 hash，并由独立/固定路线买卖向量覆盖。
- 本地安全 harness 覆盖 owner、非 owner ETH/ERC-20 提款、全额余额、返回 false 的 token、Route 篡改、V4 不支持、非直接反转、非法 RouteFi 合约、完整三阶段测税和 runtime 大小。
- 构造函数新增 `block.chainid == 8453` 门禁，Remix 选错网络会直接部署失败，不会生成可被误接入的其他链 Handler。
- 价格质量阈值从原型的 `3000 bps` 收敛为 `1000 bps`。四个用户 token 的 `$1 / $10 / $100 / $1,000 / $10,000` 共 20 个真实 RouteFi 样本中，17 个通过；WAGMI、GURU、BRIUN 的 `$10,000` 样本分别以 `2346 / 3140 / 3678 bps` 返回 `QUALITY_REJECTED`，最大通过偏差为 `673 bps`。此外，确定性篡改 Quote 向量必须返回 `QUALITY_REJECTED` 和零价格。
- 部署前安全审查发现并修复了预存 token 污染测税、phantom executor 伪造卖出成功、transfer self/phantom 假成功、FullMath checked-overflow 和 Oracle round 完整性问题；修复与接受的展示价/异常 token 边界记录在 `docs/audits/base-handler-predeploy-audit.md`。
- 部署前 `deployments/base-mainnet.json` 明确记录 `handlerAddress: null`。提款脚本从该文件读取地址，`.env.example` 只包含 RPC 与私钥；部署后只读验收通过后才允许写入实际地址。
- 收敛后候选已通过三类 Base RPC、真实线上 Origin、价格质量矩阵、Sequencer-down/恢复宽限、V4 不支持、direct-reverse routed 测税、本地安全和部署指纹门禁。阶段 C 已完成，可以进入阶段 D 的人工部署确认；V4/Infinity 不是阻塞项。

### 阶段 D：部署确认门

部署通过 Remix 钱包 Provider 手工完成。连接钱包后必须先核对网络、账户、编译设置和待部署合约，不能仅依赖 Remix 当前选中状态。

广播前向用户完整展示并逐项确认：

- 网络 `Base Mainnet / chainId 8453`。
- 部署钱包与最终 immutable owner 均为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，并再次确认交易确实由该 EOA 直接发起。
- 无构造参数，或所有构造参数的完整值。
- 源码 hash、编译器设置、creation bytecode hash。
- nonce、`maxFeePerGas`、`maxPriorityFeePerGas`、L2 execution gas、L1 data fee、预计总 ETH 成本、最大 ETH 成本以及钱包余额。
- 本次操作仅部署，不自动充值、不自动修改前端配置。

未经用户明确确认，不在 Remix 钱包中确认部署交易。

### 阶段 E：部署后只读验收

- 核对 receipt success、合约完整 EIP-55 地址、非空 runtime、runtime hash 和 owner。
- 检查 EIP-1967 implementation/admin/beacon 槽，确认不是意外代理。
- 使用调用方提供的 Quote/Route 执行 V2/V3 价格、V2/V3 direct-reverse routed 测税以及 owner/非 owner 提款 `eth_call`；其他 route family 必须返回不支持。部署尚未充值时，测税通过附带 `msg.value` 的 `eth_call` 或 state override 验证，提款通过 state override 验证权限和固定 recipient，不依赖真实余额。
- 不向 BaseScan 上传源码或编译输入；断言链上 runtime 没有 CBOR metadata 附录，并核对完整 runtime 与本地 Solidity `0.8.34 + viaIR + runs=200 + metadata.appendCBOR=false` 编译并填入 immutable owner 后的结果和 hash 一致，同时校验 owner 和预期 ABI selector。验证结果只保存在私有工程文档中。
- 验收失败时保持前端 Base Handler 未配置，不用占位地址临时启用。

#### 2026-07-23 部署与部署后验收结果

- 用户通过 Remix 在 Base Mainnet 成功部署，Handler 地址为 `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`，部署交易为 `0xd5e5b1e29b5128052dacde62b4dba4d7e4e44e7b3fed02201d169abdc4ba3b36`，区块 `49002864`，receipt status 为 success。
- 部署交易为直接合约创建，发送方与链上 immutable owner 均为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`；交易 input 为 `14,645 bytes`，hash 与候选 creation hash `0xf557af10b4ce67a6d2b905e9e2cbd52dac6023e6b33df43d7245b468a5fe640d` 完全一致。
- 链上 runtime 为 `14,566 bytes`，hash 为 `0xbf7d6270c4c863b355f71099bc970d3d01e320d2a7bd4a922ad0b0900622206b`，与本地 Solidity `0.8.34 + viaIR + runs=200 + metadata.appendCBOR=false` 候选及预期 owner 完全一致；EIP-1967 implementation/admin/beacon 槽均为零，确认不是代理。
- 已部署合约在 Base 官方 RPC、PublicNode 和带真实 `https://app.muskswap.club` Origin 的 NodeReal 上通过四个用户 token 的 V2/V3 route-aware 价格。最近一次验收的 20 个质量样本中 17 个接受、3 个拒绝，最大接受偏差 `688 bps`、最小拒绝偏差 `2346 bps`；Route hash 篡改、V4 不支持和 Oracle/Sequencer 负向状态按预期返回。
- 已部署合约的 USDC `0.0001 ETH` direct-reverse 测税返回 `statusBits=7`、`failedStage=0`；买入、卖出和转账三阶段均通过，只使用 `eth_call/stateOverride`，没有改变链上状态。
- 提款门禁确认 owner 在真实零余额下返回 `NoNativeToWithdraw`、非 owner 返回 `Unauthorized`；临时余额覆盖下 owner 调用成功、非 owner 仍返回 `Unauthorized`。验收结束后链上余额仍为 0。
- `deployments/base-mainnet.json` 已独立写入上述已验收地址；前端 Handler 配置保持未修改。未向 BaseScan 上传源码、Standard JSON Input 或编译元数据。

### 阶段 F：充值确认门

- 展示完整 Handler 地址、固定充值金额 `0.0001 ETH`、预计费用和充值后余额。
- 用户再次明确确认后才发送独立的 `0.0001 ETH` 充值交易；不得自动追加或把上限提高到更大金额。
- 充值后重新执行使用合约预充值余额的分级测税和 owner/非 owner 提款 `eth_call`，确认模拟不会消耗链上余额且 recipient 固定为 owner。

### 阶段 G：前端原子接入

- 先把部署后只读验收通过的 EIP-55 地址写入 `ca/base/deployments/base-mainnet.json`，再在同一发布改动中独立更新 chainId 8453 的前端 Handler 地址与 ABI；两份配置不得改成运行时互相读取，也不得迁入 `.env`。
- 同一次改动更新 Handler config/cache schema、价格、测税、测试和文档；将价格、测税、池类型检查拆为独立的按链能力，Base 不调 `detectTokenPoolTypes`，BSC 行为不变。
- Base 价格读取复用最近一次成功的 `quoteRoute*` Quote/Route，不额外触发询价；固定路线询价成功或 routeHash 改变后，用同一 Route 触发 Handler 现价刷新。无有效 Route 时保持价格 unavailable/候补，不让 Handler 自行找路。
- Base Handler 缓存键和异步提交条件至少包含 `chainId + token + routeHash + Handler schema/version`，丢弃已经过期 Route 的在途响应。
- 前端分别处理 RPC transport/revert 与 Handler 逐项状态；整批异常或预期可支持项目全部失败时允许 endpoint failover，单个 unsupported/quality rejected 项目使用既有候补价格。
- 保持 RouteFi 交易地址、ApprovalSpender、Liquidity spender 与 Handler 地址彼此独立。
- 运行单元测试、E2E、lint、RPC/i18n 检查和生产构建；浏览器验证 Base 页面不再跳过 Handler 且 BSC 行为不变。
- 完成后删除本计划，把最终事实归入项目状态、RouteFi 文档和 `ca/base/README.md`。

## 7. 回滚策略

- Handler 是非代理、不可升级部署；源码或部署验收失败时重新部署新地址，不在旧地址上尝试修补状态。
- 前端只有在全部只读门禁通过后才启用新地址。出现异常时回滚为 Base Handler 未配置，RouteFi Swap 与第三方风险候补继续工作。
- 不删除失败部署记录；在 `ca/base/README.md` 标注地址、交易 hash、失败原因和未启用状态，避免以后误接入。

## 8. 完成标准

- `ca/base/` 工程可从干净环境复现编译和验证结果，且没有秘密或构建垃圾进入 Git。
- Base Handler runtime、owner、本地编译产物一致性、V2/V3 route-aware 价格、direct-reverse 测税和 Oracle/Sequencer 门禁全部通过部署后只读门禁；现价调用在全部启用的 Base RPC 上低于最低共同 gas 上限，Base ABI 不包含池类型检查、independent-route 测税和生产用现价内部路径发现方法，公共区块浏览器不发布源码。
- 真实部署与充值均有独立的用户确认记录。
- 前端、测试和文档原子启用 Base Handler；BSC、Base RouteFi 全协议交易和 Base Uniswap V2/V3 Liquidity 不回归。
