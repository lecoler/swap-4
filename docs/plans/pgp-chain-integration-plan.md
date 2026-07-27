# PGP Chain 接入开发计划

更新时间：2026-07-25

状态：Phase 1–7 已完成。Handler 已部署、精确充值 `10 PGA` 并通过三个 RPC 的 funded 三阶段测税；生产 descriptor、Registry、三个 RPC、Handler Profile 和网络入口已在提交 `f278377` 原子启用。自动化、生产构建、Bundle 与 12 类 PGP 首屏/往返切链场景均通过。PGP SVG 仅用于区块浏览器，PGA WebP 用于链、Native PGA 与 WPGA。Phase 8 已完成只读验收、TokenPocket Type-0 兼容修复及 PGA → FIST、FIST Approve、FIST → PGA 三笔真实写入；最终生产可用标记仍等待 [`../manual-verification/pgp-chain-mainnet.md`](../manual-verification/pgp-chain-mainnet.md) 中的 Wrap/Unwrap、流动性与剩余异常场景。

本文依据 [`../evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)、当前 Base/Ethereum/Arbitrum 接入实现和 PGP Chain 的只读链上结果制定。本文只授权开发计划、只读核验、代码、测试和文档工作，不授权部署合约、充值、Approve、Swap、添加/移除流动性、签名或广播交易。

## 1. 接入结论

PGP（RPC 返回 Chain ID `860621`）的 RouteFi 报价/交易合约与当前 Onchain V1 ABI 初步兼容，WPGA 兼容 WETH9，PGP V2 Router/Factory/Pair 的流动性管理接口可复用共享 V2 Adapter。首期功能按以下目标冻结：

- 普通 Swap：复用 RouteFi-only selection、Exact Input/Exact Output、allowance、提交门禁和交易记录；
- Native Wrap：复用 WETH9 `deposit()` / `withdraw(uint256)`；
- Liquidity：只开放 PGPSwap V2，复用 `V2LiquidityAdapter`；
- Gas：使用 Type-0 legacy 交易与 `gasPrice`，默认档实时读取 `eth_gasPrice`；
- Handler：使用用户批准的 `1 BTCD = 1 USD` 稳定币信任锚计算展示现价，同时提供严格固定 Route 的买/卖/转三阶段模拟测税；
- 产品能力：风险来源均不支持时隐藏风险检测，GeckoTerminal 不支持时隐藏 K 线；现价仅在 stable-anchor 全部门禁通过时显示，失败时隐藏整个现价区域；
- 页面、状态机、钱包、缓存、错误解析、RPC 选择和共享 UI 均不复制。

PGP 的两个原始架构门禁已经解除：

1. PGP 使用链上已部署并经三 RPC 验证的 Multicall3 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`，不需要 direct-read fallback。
2. PGP 没有可靠 PGA/USD Oracle，但用户确认 BTCD 固定价值 `1 USD`，并批准把该假设作为只用于前端估值的稳定币信任锚。当前 BTCD/WPGA 与 BTCD/FIST 流动性、RouteFi BTCD→PGA 报价和交叉价格一致性满足创建 stable-anchor Handler 候选的条件。

PGP 不是纯配置接入：stable-anchor Handler 新增了 BTCD Proxy 漂移、最低流动性和交叉偏差门禁，并复用现有 `internal-anchor` ABI/Profile。Handler 的部署、充值与 funded 验收已经完成，生产 Registry 已启用；运行时只使用本地图片。

当前分支执行记录：

- 已实现并回归按链 Multicall3 地址，既有链继续使用 canonical 地址，PGP 使用链专属地址；
- PGP 生产 Registration、Typed Registry、AppChain、Handler 与三个 RPC 已原子启用；链、Native PGA 与 WPGA 均使用 `pga.webp`，Explorer 独立使用 `pgp.svg`；
- 已新增 `pgpswap-v2` 并复用共享 `V2LiquidityAdapter`，Pair 只允许由 Factory `getPair` 查询；
- 已用 `pnpm run validate:pgp:candidate` 对三个 RPC 完成 Origin CORS、Chain ID、Batch、legacy Gas、runtime/codehash、ProxyAdmin、Factory/Pair/流动性和交叉偏差只读门禁；
- 已完成 PGP stable-anchor Handler 候选、价格 state override 矩阵、安全 Harness、提款保护与空部署记录；固定测税样本为精确 `10 PGA`；
- 已通过 1584 项单元测试、PGP Handler 定向验证、lint、TypeScript、i18n、静态资源和生产构建；PGP RPC 与业务地址已加入首屏 forbidden symbols；
- 用户已完成 Handler 部署与精确 `10 PGA` 充值；生产入口已原子启用。本仓库没有代用户签名或广播交易，最终真实 Swap/流动性写入仍待人工清单确认。

## 2. 用户原始参数

以下地址保持用户提供的完整字符串，不做缩写或改写：

| 分类 | 用户提供值 | 初步状态 |
| --- | --- | --- |
| 链名 | `PGP链` | 用户确认 UI/钱包展示名为 `PGP`，工程 key 为 `pgp` |
| Native | `PGA` | 用户确认 `PGA / 18` |
| WPGA | `0x1369a5f999618607bB0bb92892Ef69e2233F88f8` | EIP-55、runtime、metadata、WETH9 ABI 已通过 |
| FIST | `0x800E5c441b84a3E809E2ec922BeEE9f32f954B11` | EIP-55、runtime、metadata 已通过 |
| BTCD / USD 信任锚 | `0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B` | 用户确认固定 `1 USD` 并接受 Proxy 升级、增发和脱锚信任边界；EIP-55、三 RPC runtime、metadata、Proxy 与流动性已通过 |
| 报价合约 | `0x432A4BA28D7330317423A7F6f908557b6cFFDF1b` | 用户自研且确认安全；EIP-55、runtime、Exact Input/Output、`hashRoute` 已通过，源码不公开 |
| 交易合约 / ApprovalSpender | `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e` | 用户确认同时为 SwapExecutor 与 ApprovalSpender；EIP-55、runtime、只读执行模拟与 Gas 估算已通过，源码不公开 |
| Multicall3 | `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` | EIP-55、三 RPC runtime、浏览器验证源码、`aggregate3`、`getChainId`、`getEthBalance` 和失败隔离已通过 |
| PGP V2 Router | `0x3F67bDFB5003723e70bf18C7F6239814a2437bA8` | EIP-55、runtime、浏览器源码和 Router 关系已通过 |
| PGP V2 Factory | `0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681` | EIP-55、runtime、浏览器源码和 `getPair` 已通过 |
| 首期 WPGA/FIST Pair | `0x9e30E95C73df41d26a21609bbfD387A7b84759Cc` | EIP-55、runtime、token0/token1/factory/reserves 已通过 |
| V2 池手续费 | `0.3%` | Router 与 Pair 源码使用 `30 / 10000`；费用归属语义见第 3.4 节 |
| RPC 1 | `https://pgpnode.pgachain.org` | Chain ID、CORS、JSON-RPC Batch、runtime 已通过 |
| RPC 2 | `https://api.elastos.io/pg` | Chain ID、CORS、JSON-RPC Batch、runtime 已通过 |
| RPC 3 | `https://newpgp.battlechicken.cn` | Chain ID、CORS、JSON-RPC Batch、runtime 已通过 |
| 区块浏览器 | `https://pgp.elastos.io/` | 可用；工程配置使用去尾斜杠根地址 |
| 浏览器图标 | `https://pgp.elastos.io/assets/configs/network_icon_dark.svg` | 只作为下载来源；本地 `pgp.svg` 仅用于区块浏览器，不运行时热链 |
| PGPSWAP 图标 | `https://www.iconaves.com/swap/pgpswap.jpeg` | 只作为下载来源；原图超出项目池图预算，必须压缩 |
| FIST 图标 | `https://www.iconaves.com/token_icon/pgpchain/0x800e5c441b84a3e809e2ec922beee9f32f954b11.png` | 只作为下载来源，不运行时热链 |
| BTCD 图标 | `https://www.iconaves.com/token_icon/pgpchain/0xf9bf836fed97a9c9bfe4d4c28316b9400c59cc6b.png` | 只作为下载来源；100×100 PNG、10,434 bytes，不运行时热链 |

用户已确认默认币对为 `PGA -> FIST`，常用代币为 PGA、WPGA、FIST、BTCD；链、Native PGA 与 WPGA 统一使用本地 `pga.webp`，区块浏览器单独使用本地 `pgp.svg`；RouteFi 默认滑点为 `100 bps`，交易 deadline 复用共享 `EVM_SWAP_TRANSACTION_POLICY`，当前为 `1200s`；PGPSwap `0.3%` 只在流动性管理中展示，Swap 主界面不新增池费展示。

## 3. 初步只读核验结果

核验日期为 2026-07-24。所有结果在实施 Phase 0 时必须重新执行，不能把本节作为永久链上状态。

### 3.1 链、RPC 与 Gas

三个 RPC 均返回：

- Chain ID：`860621`（十六进制 `0xd21cd`）；
- legacy 区块：最新区块没有 `baseFeePerGas`；
- `eth_gasPrice` 初次观测为 `25 gwei`，只用于确认 fee 模式，不作为固定 Gas 档；
- 三个 HTTP endpoint 均支持携带生产 Origin `https://app.muskswap.club` 的 OPTIONS/POST CORS；
- 三个 endpoint 均返回合法 JSON-RPC Batch 数组；
- 连续 1/10 个区块样本为约 3 秒节拍，100/1000 个区块窗口平均约 3.27 秒；三 RPC 对同一 5,000 区块窗口复核结果一致，平均为 `3.2922 秒`。

工程冻结使用 `expectedBlockTimeMs=3_000`、`probeIntervalMs=3_000`，由共享公式派生活跃刷新 `10_000ms` 和 freshness `20_000ms`。5,000 区块平均值包含未稳定出块间隔，不替代链的约 3 秒目标节拍。

Gas Profile 首版使用空 `presets`，只显示实时“默认”档。不得把观测到的 `25 gwei` 硬编码为固定档，也不得为没有 EIP-1559 的链生成 `maxFeePerGas` / `maxPriorityFeePerGas`。PGP `AppChain` 必须显式保持 `supportsEip1559=false` 与 `transactionType='legacy'`；普通 Swap、Wrap/Unwrap、Approve 和流动性写入必须先通过公共 RPC 补齐当前 `gasPrice`，预估后按 120% buffer 冻结 `gas`，再直接向钱包 Provider 发送只含 legacy fee shape 的 `eth_sendTransaction`。标准请求显式携带 `chainId=0xd21cd` 与 `type=0x0`；TokenPocket 还需携带其确认页识别的 legacy `gasList` / `selectedGas`，防止确认页用自取费用覆盖请求并重新生成 Type-2。不得携带 EIP-1559 fee 字段或 `accessList`，不得走 Viem `wallet_sendTransaction` fallback，也不得在 PGP 使用 EIP-5792 batch。

### 3.2 地址、runtime 与 Proxy

全部用户提供地址均为合法 EIP-55。三个 RPC 返回相同 runtime：

| 合约 | 地址 | runtime bytes | runtime keccak256 | 浏览器源码 |
| --- | --- | ---: | --- | --- |
| WPGA | `0x1369a5f999618607bB0bb92892Ef69e2233F88f8` | 1,920 | `0x4d9d7b943857ebe84e4314e07d65e515231b67e96bcd8875c2746f4b7a226774` | 已验证 |
| FIST | `0x800E5c441b84a3E809E2ec922BeEE9f32f954B11` | 2,802 | `0xfcb1a15ed8a9e0a5b70b84850f4b8aadbed3305a5b49acc1c5e0ba2568739633` | 已验证 |
| BTCD Proxy | `0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B` | 2,227 | `0x4d9be648c5bf39973670d9f8b481d5d0b971e6a2db2deccc6b98cde21c5dd83e` | Proxy 已验证，implementation 未验证 |
| BTCD implementation | `0x0F0c7369887fB5d87f097803EBd9f73c34239E3a` | 12,193 | `0xf50260f0c525b3576932d0b425010404587127f47f9650284cc282ddefc10612` | 未验证 |
| BTCD ProxyAdmin | `0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1` | 1,690 | `0x4e8a5693ecb0da4b8382ea10c4a2de307f3aefc5e894324ea538d420ee085cbc` | runtime 已核验 |
| QuoteEngine 候选 | `0x432A4BA28D7330317423A7F6f908557b6cFFDF1b` | 14,655 | `0xca25e7615a64fcc402f45f12a3dcaef68835a86746fc6c88c26015297ec6a675` | 未验证 |
| SwapExecutor 候选 | `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e` | 22,092 | `0xad65c88f2f4d3655d38aaa278453c015bba1eb2d8d58bc0af4747a06dce04303` | 未验证 |
| PGP V2 Router | `0x3F67bDFB5003723e70bf18C7F6239814a2437bA8` | 21,373 | `0xded549da87e13245cd050d3ee8038dc27f475b30eff700859787aaaa38897f49` | 已验证 |
| PGP V2 Factory | `0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681` | 10,673 | `0x792d12f6b0dea14e408c4bc3678819d7c1474e41784a2d37cbae0ee9ba1fa258` | 已验证 |
| WPGA/FIST Pair | `0x9e30E95C73df41d26a21609bbfD387A7b84759Cc` | 8,153 | `0x722082bcdf230426595d7ffea31381219fa76648cb61d0e02b8bb9b58bbee6af` | 已验证 |
| Multicall3 | `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` | 3,286 | `0x975dc775c07a089bee6496cfff8e7d49cb43c8c946744354320fc78134e74be6` | 已验证 |

独立复核入口：[WPGA](https://pgp.elastos.io/address/0x1369a5f999618607bB0bb92892Ef69e2233F88f8)、[FIST](https://pgp.elastos.io/address/0x800E5c441b84a3E809E2ec922BeEE9f32f954B11)、[BTCD Proxy](https://pgp.elastos.io/address/0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B)、[BTCD implementation](https://pgp.elastos.io/address/0x0F0c7369887fB5d87f097803EBd9f73c34239E3a)、[BTCD ProxyAdmin](https://pgp.elastos.io/address/0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1)、[QuoteEngine 候选](https://pgp.elastos.io/address/0x432A4BA28D7330317423A7F6f908557b6cFFDF1b)、[SwapExecutor 候选](https://pgp.elastos.io/address/0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e)、[PGP V2 Router](https://pgp.elastos.io/address/0x3F67bDFB5003723e70bf18C7F6239814a2437bA8)、[PGP V2 Factory](https://pgp.elastos.io/address/0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681)、[WPGA/FIST Pair](https://pgp.elastos.io/address/0x9e30E95C73df41d26a21609bbfD387A7b84759Cc)、[Multicall3](https://pgp.elastos.io/address/0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629)。

原七个业务合约的 EIP-1967 implementation/admin/beacon 槽均为零，没有标准 EIP-1967 Proxy 证据。BTCD 是独立的 EIP-1967 TransparentUpgradeableProxy：当前 implementation 与 ProxyAdmin 如表所示，三 RPC 结果一致；implementation 源码未验证。BTCD Proxy 与 ProxyAdmin 当前 owner 相同，owner 具备默认管理员角色并可授予 MINTER_ROLE；mint/burn 当前均未暂停。因此 `1 BTCD = 1 USD` 是用户批准的治理与脱锚信任边界，不是从已验证源码或独立 Oracle 得出的保证。

Multicall3 浏览器源码为 Solidity `0.8.12`、optimizer 200 runs、非 Proxy，三 RPC runtime 一致；`aggregate3` 已读取 FIST symbol/decimals，并通过单项失败隔离。

QuoteEngine 与 SwapExecutor 的源码仍未公开。用户作为合约开发者已明确确认两者安全，并确认 SwapExecutor 同时是 ApprovalSpender；项目把这项确认记录为用户承担的信任边界，不再把“源码未验证”作为接入阻塞，但代码注释仍只能标记为“用户提供并确认”，不得标为浏览器源码已验证。

### 3.3 Token、WPGA 与 RouteFi

- WPGA 链上 metadata 为 `Wrapped PGA / WPGA / 18`，存在 `deposit()`、`withdraw(uint256)`、ERC-20 balance/allowance/transfer 接口；
- FIST 链上 metadata 为 `FIST / FIST / 18`；
- BTCD 链上 metadata 为 `BTC Dollar / BTCD / 18`，用户批准加入 PGP 常用代币并固定按 `1 USD` 作为 Handler 展示价信任锚；
- Factory `getPair(BTCD,WPGA)` 返回 [`0xe636F6646A8754Ba20842b00B2Ee8615e3014102`](https://pgp.elastos.io/address/0xe636F6646A8754Ba20842b00B2Ee8615e3014102)，初测 reserves 约为 `1,159,244 BTCD / 4,102,840 WPGA`；
- Factory `getPair(BTCD,FIST)` 返回 [`0x2Fb335dE451d6C87cE1DA43C101693b744C8b19C`](https://pgp.elastos.io/address/0x2Fb335dE451d6C87cE1DA43C101693b744C8b19C)，初测 reserves 约为 `3,236,205 BTCD / 10,356,500 FIST`；
- `10 BTCD -> PGA` 返回约 `35.005540933369741432 PGA`；BTCD/WPGA spot 推导的 PGA/USD 约为 `0.28254673`，经 BTCD/FIST 与 WPGA/FIST 三池交叉推导约为 `0.27996731`，偏差约 `91 bps`；
- QuoteEngine 当前允许 BTCD↔PGA/WPGA，但 BTCD↔FIST 返回 `TOKEN_TO_TOKEN_NOT_ALLOWED`。BTCD 作为常用代币不等于任意 token-to-token 组合必有 Route，前端必须保留真实“无可用路径”结果；
- 当前 Onchain V1 ABI 对 `PGA -> FIST`、`WPGA -> FIST` 和 `FIST -> PGA` 的 Exact Input 均返回可解码 Route；
- `PGA -> FIST` Exact Output 返回可解码 Route，`hashRoute` 重算值与返回的 routeHash 一致；
- 三个 RPC 对同一小额 Native Exact Input 的 SwapExecutor `eth_call` 与 `eth_estimateGas` 返回一致结果；
- 全程只执行只读 RPC，没有签名或广播交易。

用户已确认 SwapExecutor 就是 ERC-20 ApprovalSpender，并接受自研闭源 QuoteEngine/SwapExecutor 作为项目外部信任边界。实施阶段仍需完成以下兼容性验证，但不再把浏览器源码验证作为接入门禁：

- 使用多个金额档位验证 Exact Input/Output、固定 Route 更新、错误码、feeMode 和确定性 revert；
- 对 ERC-20 输入通过 state override 或无签名 `eth_call` 验证 allowance 目标严格等于 SwapExecutor；
- 固定 ABI、runtime hash 和用户确认记录，防止后续配置误指向其他合约；
- 若地址 runtime 发生变化，立即停止报价/交易并重新走人工确认。

### 3.4 PGP V2 特殊规则

只读结果确认：

- Router `factory()` 返回 `0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681`；
- Router `WETH()` 返回 `0x1369a5f999618607bB0bb92892Ef69e2233F88f8`；
- Factory `getPair(WPGA,FIST)` 返回 `0x9e30E95C73df41d26a21609bbfD387A7b84759Cc`；
- Pair `factory()`、`token0()`、`token1()` 分别返回用户提供的 Factory、WPGA、FIST；
- Router 具备当前共享 Liquidity Adapter 使用的 `addLiquidity`、`addLiquidityETH`、`removeLiquidity`、`removeLiquidityETH`；
- Pair 具备共享 Adapter 读取的 reserves、LP balance/allowance/totalSupply 和 ERC-20 接口。

必须冻结的实现规则：

1. PGP V2 Pair 地址只能调用 Factory `getPair(tokenA, tokenB)` 获取；禁止使用 CREATE2、`pairFor`、init code hash 或本地地址推导。
2. 当前共享 `V2LiquidityAdapter.readPairAddress()` 已使用 Factory `getPair`，因此继续复用该 Adapter；新增回归测试固定该行为，不能为 PGP 复制 Adapter。
3. PGP Pair 源码把输入额的 `30 / 10000` 转给 Factory `feeTo`，而不是像 canonical Uniswap V2 那样把全部交易费留在池中形成 LP fee growth。UI 和文档只能称“池交易费 0.3%”，在链方确认前不得宣称该 0.3% 全部归 LP。
4. Factory 还存在 `createPairWithStartTime`，Pair 也有开始交易时间门禁；添加流动性可复用标准入口，但 Swap/Liquidity 的错误映射要覆盖 `PGA:Notstarted` 等链级错误。

### 3.5 Multicall、行情与风险数据

- PGP Multicall3 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` 已通过浏览器源码、三 RPC runtime/hash、`aggregate3`、`getChainId`、`getEthBalance` 和单项失败隔离验证；
- canonical 地址 `0xcA11bde05977b3631167028862bE2a173976CA11` 在 Chain ID `860621` 返回空 runtime，因此 PGP 必须使用上述链专属地址；
- 当前 `chains.ts`、余额、metadata、`readMulticall`、`valueMulticall` 和测试默认每条生产链都使用同一个全局 Multicall3 地址，实施时要改为按链读取地址，同时保持既有链地址不变；
- GeckoTerminal 当前网络列表未发现 PGP/PGA 对应 network slug，配置为 `geckoNetwork: null`，PGP 不展示 K 线入口、弹窗或空状态，也不发起 GeckoTerminal 请求；
- GoPlus 与 Honeypot 已确认不支持 Chain ID `860621`。PGP 完全隐藏风险检测入口和弹窗，不发起任何风险来源请求，也不加载风险功能 chunk；
- Handler 使用用户批准的 BTCD 稳定币信任锚提供前端展示现价，不得用于 Swap `minOut`、清算、结算或其他资金安全决策；
- stable-anchor 的 Proxy/runtime、最低流动性、Pair 关系或交叉偏差任一门禁失败时，PGP 隐藏整个现价行/区域，不显示 `--`、加载态或“暂无数据”；
- 风险与 K 线隐藏、现价 fail-closed 只针对 PGP 的实际能力，不得借用其他链同地址或同 symbol 的行情/风险结果。

### 3.6 图片资源

远程资源只用于下载源：

| 资源 | 初测 | 本地目标 | 处理要求 |
| --- | --- | --- | --- |
| PGP 浏览器 SVG | 1,949 bytes，源 viewBox `1425×1000` | `public/assets/chains/pgp.svg`；仅用于区块浏览器 | 已保存原始 SVG并通过结构/外链脚本检查 |
| PGA 链/代币图标 | 原始 PNG 904×1016，108,937 bytes | `public/assets/chains/pga.webp`；链、Native PGA 与 WPGA 复用该文件 | 已按透明正方形画布缩放为 128×128 无损 WebP，7.13KiB |
| PGPSWAP | 原始 JPEG 1134×1134，115,952 bytes | `public/assets/pools/pgpswap.webp` | 已缩放为 256×256 WebP Q90，6.46KiB |
| FIST | 原始 PNG 64×64，10,499 bytes | `public/assets/tokens/860621/fist.webp` | 已转为同尺寸无损 WebP，3.98KiB |
| BTCD | 原始 PNG 100×100，10,434 bytes | `public/assets/tokens/860621/btcd.webp` | 已转为同尺寸无损 WebP，5.70KiB |

2026-07-24 下载原件 SHA-256：PGP SVG `0b98a04af935b13b51669a3cf3e5b3e1d291b2476bd6e72fbce70e8a30098178`、PGPSwap JPEG `a23110af05e98f174349009d04ac4769cf7d99ccfce3a35291337ca25423ee67`、FIST PNG `08e496f5577ba64eb9063d4cbfb30ed8c728c0aa0920e161c7dde13ee90908a3`、BTCD PNG `bcea784520bab5d5ed330dba62efbe95491ac11f5e7ef96c9a7659d32977c196`。最终产物 SHA-256：PGA WebP `de25022b6511f747b5cc3e9d48d442d3060f7cf90b727b918f9e2f8109c2b165`、PGPSwap WebP `aa5ab798c82080ee0e5c9f5b68ff07510cd7ab897c718a6e2b6eb32357138a88`、FIST WebP `86d8c880d74616689b5a932f4c0a371b7c5c16d3dd593ca23d3f2773079c1c5a`、BTCD WebP `bbb3351b274ebffa315b6eb669379bf958f37ae43eb99f50db75a0e5ba820eb1`。

所有配置和 asset manifest 只能引用 `/assets/**` 本地路径。下载后必须验证 MIME、图片能否解码、最终尺寸/字节预算和许可证/使用授权，并运行 `pnpm run check:static-assets`。不新增运行时外域图片请求。

## 4. 参数冻结记录

以下 YAML 保留最初的开发候选快照，实际生产值以当前 TypeScript Profile
与部署记录为准。`geckoNetwork` 和 `nativeUsdOracle` 的 `null` 表示经确认
不支持或已由 stable-anchor 替代；快照中的 `handler.address: null` 已在
用户部署与 funded 门禁通过后替换为已验收生产地址，任何场景都不得替换
为零地址：

```yaml
chain:
  chainId: 860621
  key: pgp
  name: PGP
  iconFile: /assets/chains/pga.webp
  nativeCurrency:
    name: PGA
    symbol: PGA
    decimals: 18
  wrappedNative:
    address: 0x1369a5f999618607bB0bb92892Ef69e2233F88f8
    symbol: WPGA
    decimals: 18
    weth9Compatible: true
  explorer:
    url: https://pgp.elastos.io
    iconFile: /assets/chains/pgp.svg
  expectedBlockTimeMs: 3000
  geckoNetwork: null # confirmed unsupported
  multicall3: 0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629
  feeConfigVersion: "1"
  uiCapabilities:
    riskDetection: false
    kline: false
    currentPrice: true

commonTokens:
  defaultTokenOut: 0x800E5c441b84a3E809E2ec922BeEE9f32f954B11
  defaultTokenOutConfirmed: true
  items:
    - address: 0x0000000000000000000000000000000000000000
      symbol: PGA
      name: PGA
      decimals: 18
      iconFile: /assets/chains/pga.webp
    - address: 0x1369a5f999618607bB0bb92892Ef69e2233F88f8
      symbol: WPGA
      name: Wrapped PGA
      decimals: 18
      iconFile: /assets/chains/pga.webp
    - address: 0x800E5c441b84a3E809E2ec922BeEE9f32f954B11
      symbol: FIST
      name: FIST
      decimals: 18
      iconFile: /assets/tokens/860621/fist.webp
    - address: 0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B
      symbol: BTCD
      name: BTC Dollar
      decimals: 18
      iconFile: /assets/tokens/860621/btcd.webp

routeFi:
  quoteEngine: 0x432A4BA28D7330317423A7F6f908557b6cFFDF1b
  swapExecutor: 0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e
  approvalSpenderIsSwapExecutor: true
  defaultSlippageBps: 100
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds

liquidity:
  estimateContractGasBeforeSubmit: true
  dexes:
    - key: pgpswap-v2
      label: PGPSwap V2
      compatibility: v2
      pairLookup: factory-getPair-only
      factory: 0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681
      router: 0x3F67bDFB5003723e70bf18C7F6239814a2437bA8
      wrappedNative: 0x1369a5f999618607bB0bb92892Ef69e2233F88f8
      swapFeeBps: 30
      firstPair: 0x9e30E95C73df41d26a21609bbfD387A7b84759Cc
      sourceUrl: https://pgp.elastos.io

gas:
  mode: legacy-gas-price
  presets: []

rpc:
  probeIntervalMs: 3000
  httpNodes:
    - url: https://pgpnode.pgachain.org
      scope: public
      disabled: false
      batchSupported: true
    - url: https://api.elastos.io/pg
      scope: public
      disabled: false
      batchSupported: true
    - url: https://newpgp.battlechicken.cn
      scope: public
      disabled: false
      batchSupported: true
  wssNodes: []

handler:
  mode: internal-anchor
  address: null # fill only after user deployment and funded verification
  priceMode: internal-anchor
  poolDetection: false
  routedTax: true
  independentTax: false
  nativeUsdOracle: null # replaced by the approved BTCD stable anchor
  stableAnchor:
    token: 0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B
    assumedUsdX18: 1000000000000000000
    proxyRuntimeHash: 0x4d9be648c5bf39973670d9f8b481d5d0b971e6a2db2deccc6b98cde21c5dd83e
    implementation: 0x0F0c7369887fB5d87f097803EBd9f73c34239E3a
    implementationRuntimeHash: 0xf50260f0c525b3576932d0b425010404587127f47f9650284cc282ddefc10612
    proxyAdmin: 0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1
    proxyAdminRuntimeHash: 0x4e8a5693ecb0da4b8382ea10c4a2de307f3aefc5e894324ea538d420ee085cbc
    factory: 0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681
    minimumAnchorReserveWei: 100000000000000000000000
    crossCheckToken: 0x800E5c441b84a3E809E2ec922BeEE9f32f954B11
    maxCrossCheckDeviationBps: 500
  taxSamplePga: "10"
  taxSampleWei: 10000000000000000000
```

## 5. Phase 0：参数确认与生产门禁

已冻结的决策：

1. Chain ID `860621`、展示名 `PGP`、key `pgp`、Native `PGA / 18` 和默认币对 `PGA -> FIST`。
2. PGP 使用链专属 Multicall3 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`。
3. BTCD `0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B` 加入常用代币；用户批准 `1 BTCD = 1 USD` 作为只用于前端估值的稳定币信任锚，并接受其 Proxy 升级、增发与脱锚风险。
4. Handler 使用 stable-anchor internal-anchor 模式，同时提供展示现价和 RouteFi 模拟测税；不把该现价用于任何资金安全决策。
5. SwapExecutor `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e` 同时是 ApprovalSpender。
6. QuoteEngine 与 SwapExecutor 为用户自研闭源合约，按用户确认的信任边界接入。
7. RouteFi 默认滑点 `100 bps`，交易 deadline 复用共享策略，当前为 `1200s`。
8. 链、Native PGA 与 WPGA 复用本地 `pga.webp`；本地 `pgp.svg` 只用于区块浏览器。
9. PGPSwap `0.3%` 只在流动性管理中表述，Swap 主界面不展示。
10. 风险检测与 K 线在 PGP 全部隐藏；现价在 stable-anchor 有效时显示，门禁失败时隐藏整个区域，不显示 `--` 或不可用占位。
11. Handler 固定使用 `10 PGA` 测税，即 `taxSampleWei=10000000000000000000`。

生产接入门禁执行结果：

1. stable-anchor Handler 候选、用户部署、精确 `10 PGA` 充值与 funded 三阶段测税均已完成。
2. PGP/PGPSwap/FIST/BTCD 与 PGA 已完成本地化、WebP 优化和完整静态资源校验。
3. 三个 RPC 的生产 Origin、Chain ID、Batch、`eth_call`、receipt 与跨供应商 failover 已复核，生产配置已录入。
4. RouteFi、ApprovalSpender、feeMode、错误映射、Handler 现价/测税与确定性 revert 已纳入自动化和只读验证。

剩余门禁：用户完成真实钱包的小额 Swap、wrap/unwrap、approve、EIP-5792
及 PGPSwap V2 添加/移除流动性清单前，不把 PGP 标记为最终生产可用。

## 6. Phase 1：Multicall 与基础运行时兼容

### 6.1 已完成的链上验证

- 三个 RPC 均返回 Chain ID `860621`、3,286-byte 非空且一致的 runtime，keccak256 为 `0x975dc775c07a089bee6496cfff8e7d49cb43c8c946744354320fc78134e74be6`；
- 浏览器源码为 canonical Multicall3，Solidity `0.8.12`、optimizer 200 runs、非 Proxy；
- `aggregate3` 已批量读取 FIST `symbol()`/`decimals()`，并验证 `allowFailure=true` 的单项失败隔离；
- `getChainId()` 返回 `860621`，`getEthBalance()` 返回可解码余额；
- canonical Multicall3 地址在 PGP 无 runtime，不能继续使用全局地址假设。

### 6.2 按链配置 Multicall3

- 在 PGP `AppChain` / Registration 写入 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`；
- 将 Core Profile 或链描述中的 Multicall3 从单一全局常量改为按链可配置地址；
- `readMulticall`、`valueMulticall`、余额与 metadata 调用统一读取当前链配置，禁止在业务层散落 PGP 特判；
- 既有生产链继续使用原地址，调用行为与首屏依赖不变；
- 将“每条链都等于全局 `MULTICALL3_ADDRESS`”测试改为校验每条链的配置地址、runtime 能力和跨链缓存隔离；
- 不实现 direct-read fallback，也不代用户或链方部署 Multicall3。

## 7. Phase 2：链级配置与本地资产

### 7.1 候选开发边界

Handler 部署与 funded 验收前，不修改以下生产入口：

- `src/config/evm-chains.ts` descriptor；
- `src/ecosystems/evm/config/chain-registry.ts` Registry；
- `src/ecosystems/evm/config/rpc-nodes.json` 生产 RPC；
- `src/ecosystems/evm/config/registrations/pgp.ts` Registration；
- 网络选择器、默认链和任何隐藏/禁用链开关。

候选 Profile 由定向测试直接导入，不依赖 descriptor、Registration 或生产 Registry。

### 7.2 候选 EVM 配置层

修改：

- `src/ecosystems/evm/config/chain-addresses.ts`：增加 WPGA、FIST、BTCD 及 Handler 锚点门禁使用的 checksum 常量；
- 共享类型与读取层：允许候选 Profile 表达 Native、区块时间、Explorer、Wrapped Native、Gecko `null`、链专属 Multicall3、RouteFi、Gas 与 Liquidity，但不把 PGP 加入生产链穷尽集合；
- `src/ecosystems/evm/assets/asset-manifest.ts`：只补充已提交 PGP 资产的声明和预算；候选代码不得借此创建网络入口。

新增：

```text
src/ecosystems/evm/config/profiles/pgp/addresses.ts
src/ecosystems/evm/config/profiles/pgp/core.ts
src/ecosystems/evm/config/profiles/pgp/gas.ts
src/ecosystems/evm/config/profiles/pgp/tokens.ts
src/ecosystems/evm/config/profiles/pgp/routefi.ts
src/ecosystems/evm/config/profiles/pgp/liquidity.ts
```

最终 Registration 要求在 Phase 6 原子启用时落实：

- 顶层只依赖 descriptor、轻量地址和类型；
- `capabilities.routeFi=true`、`capabilities.handler='internal-anchor'`、`poolDetection=false`、`internalPools=[]`；
- Core capability 明确配置 `riskDetection=false`、`kline=false`、`currentPrice=true`，供首屏同步决定 UI 和异步 runtime 是否启用；
- Handler Profile 使用 `priceMode='internal-anchor'`、`routedTax=true`、`independentTax=false`；部署/funded 验收前不得用零地址假装已启用；
- `geckoNetwork=null` 时不注册 K 线能力，不跨链猜测市场；
- Profile 继续动态加载并形成独立 `evm-profile-pgp` chunk；
- 复用 `routefi-only-selection-capability.ts`，不加载 BSC 内盘、legacy Handler 或其他链 DEX。

### 7.3 资产处理

复用已经下载、压缩并提交的资源：

```text
public/assets/chains/pgp.svg
public/assets/chains/pga.webp
public/assets/tokens/860621/fist.webp
public/assets/tokens/860621/btcd.webp
public/assets/pools/pgpswap.webp
```

链、Native PGA 与 WPGA 的 manifest 均引用 `/assets/chains/pga.webp`，不复制相同文件；Explorer 引用 `/assets/chains/pgp.svg`。FIST 与 BTCD 分别使用链级 token 目录中的无损 WebP。PGPSwap 已从 1134×1134、约 113KiB 处理为 256×256、6.46KiB 的 WebP Q90。所有运行时配置只允许本地 `/assets/**` 路径。

## 8. Phase 3：RouteFi Swap 接入

1. 新增 PGP RouteFi Profile，写入已确认的 QuoteEngine、SwapExecutor、ApprovalSpender 关系、滑点和 deadline。
2. Native PGA 在 RouteFi 参数中使用项目 `ZERO_ADDRESS`；WPGA 继续作为真实 ERC-20。
3. `PGA <-> WPGA` 直接使用 WETH9，不进入 RouteFi。
4. 复用当前 Exact Input/Output、Route 刷新、executable snapshot、allowance、EIP-5792、Gas 预估和错误解析。
5. 将 PGP 的 `PGA:Notstarted`、`PGA: K`、无 Route、feeMode 和合约 custom error 映射成脱敏本地化消息。
6. 使用 PGA/WPGA/FIST/BTCD 覆盖 Exact Input、Exact Output、固定 Route 更新、切向、金额竞态、拒签和 RPC fallback；BTCD↔FIST 的 `TOKEN_TO_TOKEN_NOT_ALLOWED` 保持为真实无 Route，不做前端伪路由。
7. 对 ERC-20 输入使用 state override 或无签名样本验证已确认的 approve 目标严格等于 SwapExecutor；授权地址不允许从 Router 或 Pair 推断。
8. Handler 启用 internal-anchor 当前价和 routed tax；当前价使用独立 direct `eth_call` 调度，不与 RouteFi quote、Multicall3 或 JSON-RPC Batch 合并。
9. 风险、K 线和现价必须由 Core capability 控制，不能在组件内散落 `chainId === 860621` 特判：
   - `useTokenRisk` 增加显式 `enabled` 门禁；禁用时不创建客户端、不加载 runtime、不读写缓存、不发请求；
   - `SwapPanel` 不传 `onOpenRisk`/risk 状态和 `onOpenChart`，从而隐藏风险与 K 线入口；
   - `SwapPage` 不打开或懒加载 `TokenRiskDialog`、`SwapChartDialog`；
   - `QuoteDetails` 在 stable-anchor 返回有效价格时显示现价和刷新进度；门禁失败或无有效价格时完全省略现价行，不以 `--`、loading 或 RouteFi 汇率 fallback 占位；
   - Handler 的测税行独立展示，不受现价 fail-closed 影响。

## 9. Phase 4：PGPSwap V2 流动性

### 9.1 轻量 dexType

在 `LiquidityDexType` 和 adapter registry 中增加 `pgpswap-v2`，把它映射到共享 `V2LiquidityAdapter`。不得复用错误品牌的 `fstswap-v2`，也不得复制 `v2-adapter-base.ts`。

PGP Liquidity Profile：

- 只注册 `PGPSwap V2`；
- Factory、Router、WPGA 使用第 2 节完整地址；
- `estimateContractGasBeforeSubmit=true`；
- `sourceUrl` 指向浏览器已验证 Router/Factory；
- 不伪造 V3、PositionManager 或 fee tier。

### 9.2 getPair-only 门禁

新增精确回归：

- `getPool()`、`getUserPosition()` 和 Remove 前置查询必须调用 Factory `getPair`；
- Native PGA 先规范化为 WPGA，再调用 `getPair(WPGA, token)`；
- 禁止 `CREATE2`、`pairFor`、init code hash 或 salt 推导进入 PGP 路径；
- 首期 WPGA/FIST 返回 `0x9e30E95C73df41d26a21609bbfD387A7b84759Cc`；
- Factory 返回零地址时显示池不存在；
- Pair 存在时读取 token0/token1/reserves/totalSupply/LP balance；
- approve 目标仅为 PGP V2 Router，移除流动性的 LP approve 也仅为 Router。

### 9.3 交易构造

复用并验证：

- `addLiquidityETH` / `removeLiquidityETH`；
- `addLiquidity` / `removeLiquidity`；
- token 顺序、Native/WPGA 规范化、slippage min、deadline；
- Pair 开盘时间、余额不足、allowance、Gas 和确定性 revert；
- 在流动性 DEX 选项或池详情中展示“池交易费 0.3%”，不在流动性仓位中虚构 LP 收益率；
- Swap 主界面、RouteFi 路径和报价明细不新增 PGPSwap `0.3%` 展示。

## 10. Phase 5：BTCD stable-anchor Handler

PGP 缺少可靠的 PGA/USD Oracle。用户批准把 `1 BTCD = 1 USD` 作为只用于前端估值的稳定币信任锚，并接受 BTCD Proxy 升级、增发与脱锚风险。Handler 复用现有 `internal-anchor` ABI/schema，同时实现 stable-anchor 展示价与 RouteFi 模拟测税。创建：

```text
ca/pgp/
  Handler.sol
  README.md
  .env.example
  remix.config.json
  deployments/pgp-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-stable-anchor-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

### 10.1 Stable-anchor 价格模型

Solidity 候选基于 Base/Ethereum internal-anchor Handler 的 ABI、安全骨架和逐项失败隔离改造：

- 固定 Chain ID `860621`、WPGA、BTCD、FIST 和 PGP V2 Factory；QuoteEngine 继续由调用方传入并验证非零与 runtime，不在 Handler 固化 RouteFi 地址；
- BTCD 自身固定返回 `1e18 USD X18`，该结果明确标记为用户批准的 `TRUSTED_STABLE_ANCHOR`，不得表述为 Oracle 价格；
- PGA/WPGA 价格通过 Factory `getPair(BTCD,WPGA)` 取得 Pair 并读取 reserves，按 `BTCD per WPGA` 计算；禁止 CREATE2、`pairFor`、init code hash 或硬编码 Pair 地址；
- 只有 Pair 的 `factory()`、`token0()`、`token1()`、非零 reserves 和 BTCD reserve 全部通过，且 BTCD reserve 不低于 `100,000 BTCD` 时才接受主锚点；
- 使用 Factory `getPair(BTCD,FIST)` 与 `getPair(WPGA,FIST)` 做三池交叉检查；主锚点与交叉 PGA/USD 偏差超过 `500 bps` 时返回锚点不可用，不输出价格；
- 其他 token 使用约 `10 USD` 等值 WPGA 独立执行 `quoteBestExactInput(WPGA -> token)`；完整 Route 的 V2/V3 spot 可读时返回 `POOL_SPOT`，否则在 Quote 合法正输出时返回 `QUOTE_ESTIMATE`；
- 普通 token 的 quote/spot 偏差仍只作为诊断字段，不因固定阈值拒绝已有正价格；`500 bps` 仅用于 BTCD 主锚点的三池一致性门禁；
- 现价只服务前端展示，不进入 Swap `minOut`、清算、结算、allowance、提交 readiness 或任何资金安全决策。

### 10.2 BTCD Proxy 与信任边界门禁

- 固定 BTCD Proxy `0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B`、当前 implementation `0x0F0c7369887fB5d87f097803EBd9f73c34239E3a` 和 ProxyAdmin `0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1`；
- 校验 Proxy、implementation、ProxyAdmin 的 runtime/codehash；通过 ProxyAdmin 只读接口确认当前 implementation 未漂移；
- implementation 或 ProxyAdmin 地址/runtime 任一变化时返回锚点不可用，必须重新核验并部署新版 Handler，不静默接受升级；
- BTCD owner 可授予 MINTER_ROLE，且 mint/burn 当前未暂停。该治理与偿付风险无法由 Handler 在链内证明；用户已批准把它作为展示价信任边界；
- 验证脚本覆盖 implementation/admin 漂移、低流动性、错误 Pair、零 reserves、超过 `500 bps` 交叉偏差、非法 Route、无 runtime token 和逐项失败隔离；
- 前端收到锚点不可用或没有有效正价格时隐藏整个现价区域，不显示 `--`、旧缓存、RouteFi 用户交易汇率或跨链同 symbol 候补。

### 10.3 Routed tax 与资产安全

- 保留 owner、资产提取、RouteFi 合约/runtime 校验、严格 routeHash，以及同一笔模拟内的买入、反向卖出、转账三阶段 routed tax；
- Route 依赖 PGP V2 Pair 时，消费 QuoteEngine 返回 Route 后再用 Factory `getPair` 交叉校验，禁止本地推导 Pair；
- 固定 `PREFUNDED_TAX_SIMULATION_AMOUNT=10 ether`，即 `taxSampleWei=10000000000000000000`；部署配置、前端 Profile、验证脚本和文档必须保持一致；
- funded 验证要求 Handler 余额精确等于 `10 PGA`，拒绝不足或意外超额余额；提款脚本继续保留并覆盖测试，任何脚本不得自动充值。

### 10.4 前端能力与启用顺序

- Registration 与 Handler Profile 复用现有 `handler='internal-anchor'`、`priceMode='internal-anchor'` 和 v2 ABI/schema，不新增 tax-only 前端模式；
- Handler 当前价继续走独立 direct `eth_call`；routed tax 继续通过 `valueMulticall` 调用同一 Handler；
- `poolDetection=false`、`routedTax=true`、`independentTax=false`；
- GoPlus/Honeypot 不支持 PGP 时完全关闭风险能力，不展示“暂无数据”、0 税或“安全”；
- 增加跨链回归，确保 BSC/Base/Ethereum/Arbitrum 的现有 Handler 能力与动态分包不变。

候选只做编译、state override、runtime/hash、稳定锚价格矩阵、安全向量和只读测税；由用户自行部署和充值。Handler 部署地址、部署交易、充值交易、价格矩阵与 funded 三阶段验收完成前，不启用生产 Handler Profile。

2026-07-25 候选执行结果：

- `ca/pgp/Handler.sol` 已实现 Proxy/implementation/ProxyAdmin/Factory runtime
  固定、EIP-1967 implementation/admin 漂移、最低 `100,000 BTCD`、
  Factory `getPair` Pair 关系和 `500 bps` 三池偏差的 fail-closed 门禁；
- internal-anchor ABI 保持不变，`PriceSource.ORACLE` 的 ABI 槽在 PGP 源码中
  明确标记为 `TRUSTED_STABLE_ANCHOR`，不表示独立 Oracle；
- Solidity `0.8.34`、optimizer 200、viaIR、`evmVersion=paris`、
  `metadata.appendCBOR=false` 编译通过，runtime 为 17,211 bytes，低于
  EIP-170 上限；显式使用 Paris 目标以避免 PGP 当前不支持的更新 opcode；
- `pnpm run validate:handler:pgp` 已通过真实依赖与 state override 价格矩阵、
  runtime/Proxy 漂移、低流动性、零 reserves、错误 Pair、交叉偏差、逐项
  失败隔离、严格 Route 测税、owner 提款和恶意 executor 安全向量；
- `deployments/pgp-mainnet.json` 保持 `handlerAddress=null`，没有写入占位
  地址；候选验证未签名或广播交易。

## 11. Phase 6：部署验收与生产入口原子启用

候选 Handler 的编译、state override、安全向量与只读测税通过后，由用户自行部署并精确充值 `10 PGA`。本阶段必须先记录并验证部署地址、部署交易、creation/runtime、owner、非代理槽、依赖 codehash、精确余额和 funded 三阶段测税；本仓库不代用户部署、充值、签名或广播交易。

2026-07-25 部署阶段已验收：

- Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 为合法
  EIP-55，三个 RPC 均返回 17,211-byte 一致非空 runtime；
- 部署交易 `0x204cd8ea6b57814ad904472460856363b3a60bb83bc4f0ef739d3e75ff2aeb18`
  为成功的直接合约创建，input 与本地 17,294-byte creation 完全一致；
- creation hash 为
  `0x70f0004232605fc1658b7241984931f7d57239563ba06e0818cca0a2a85b1889`，
  注入 immutable owner 后的 runtime hash 为
  `0x54d221dbb339819e59156c8f4146696a747c4dda2acaa1c418062e84ac563d42`；
- deployer 与 on-chain owner 均为
  `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，nonce 0 可精确推导
  Handler 地址；implementation/admin/beacon 三个 EIP-1967 槽均为零；
- 部署后 stable-anchor 现价只读矩阵通过。

2026-07-25 funded 阶段已验收：

- 充值交易
  `0x527fb937aa7604e23f1a9b2439ea5af7c1d836cc86354c01f4b53559377decd4`
  在三个 RPC 与 PGP Explorer API 上均为成功交易；
- 发送方为已核验 owner
  `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，收款方为已验收 Handler
  `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`，calldata 为空，金额与
  Handler 当前余额均精确为 `10 PGA`；
- 三个 RPC 均以真实 funded Handler 完成 FIST 买入、原路线反转卖出和
  转账三阶段只读测税，返回 `statusBits=7`、`failedStage=0`，未使用
  state override，调用前后 Handler 链上余额保持不变；
- Handler 的部署与 funded 门禁已经全部通过，允许进入下述生产入口原子
  启用；在原子启用、自动化、Bundle、Chrome 与只读主网验收完成前仍不把
  PGP 标记为最终生产可用。

全部部署门禁通过后，在同一个可审查、可回滚的生产启用提交中原子加入：

- `src/config/evm-chains.ts`：增加 `860621 / pgp / PGP / /assets/chains/pga.webp`；
- `src/config/networks.ts`：继续从 descriptor 派生，不复制网络列表；
- `src/ecosystems/evm/domains/wallet/wallet-network.ts`：仅在现有兜底表不认识 `860621` 时增加名称；
- `src/ecosystems/evm/config/chains.ts`：增加 Native、区块时间、Explorer、Wrapped Native、Gecko `null` 和链专属 Multicall3；
- `src/ecosystems/evm/config/registrations/pgp.ts` 与已验收 Handler Profile；
- `src/ecosystems/evm/config/chain-registry.ts` 的 Chain ID `860621` 动态 import；
- `src/ecosystems/evm/config/rpc-nodes.json` 的三个已复核 HTTP endpoint；
- 网络选择、首屏 forbidden symbols、测量场景与生产穷尽测试。

禁止把 descriptor、Registration、Registry、生产 RPC 分散到部署验收之前的提交，也不增加禁用 Registration、候选 Registry、隐藏链或零地址 Handler。

## 12. Phase 7：自动化、首屏与性能门禁

### 12.1 单元与集成测试

- `SelectableEvmChainId`、descriptor、legacy `AppChain`、Typed Registry 穷尽一致；
- PGP Core/Token/Gas/RouteFi/Liquidity/Handler 决策与 Chain ID 一致；
- 地址 EIP-55、非零、Profile 不跨链；
- 默认币对必须存在于 common tokens；
- 三 RPC 的结构、Chain ID、Batch 和启用状态；
- PGP 专属 Multicall3 地址、`aggregate3`/`valueMulticall` 和既有链地址回归；
- RouteFi Exact Input/Output、hashRoute、固定 Route、Swap 模拟和 ApprovalSpender；
- PGPSwap V2 Factory `getPair`-only、首期 Pair、Native→WPGA 规范化和 LP 读取；
- PGPSwap dexType 映射通用 V2 Adapter，不复制 Adapter；
- PGP 无 V3 时完整性测试按 Profile 实际能力验证；
- PGP 风险/K 线 capability 为 `false` 时无入口、无占位、无请求、无相关懒加载 chunk；
- PGP 现价 capability 为 `true`；stable-anchor 有效时返回价格，门禁失败时整块隐藏且不显示 `--`；
- stable-anchor Handler 可执行当前价和 routed tax，部署并完成 funded 验收前保持禁用；
- BSC/Base/Ethereum/Arbitrum/Solana 的默认值、Gas、Handler、Liquidity 和缓存 key 回归。

### 12.2 首屏与分包

- PGP 只在 App 层增加最小 descriptor 和链图；
- PGP RPC 域名、WPGA、FIST、BTCD、RouteFi、DEX、Handler 与 BTCD Proxy 门禁地址加入首屏 forbidden symbols；
- `evm-profile-pgp` 只在 PGP 真实路径加载；
- PGP 不把 BSC pool detection、内盘、其他链 Profile 或 V3 runtime 带入首屏；
- PGP 不加载 GoPlus、Honeypot 和 K 线 runtime；Handler 价格 runtime 仅在 PGP 现价真实路径按需加载，切回其他链后能力与分包仍保持隔离；
- 增加 PGP 未授权/已授权冷启动，以及 BSC/Base/Ethereum/Arbitrum/Solana 与 PGP 往返热切链场景；
- 每个 Fast 4G + 4× CPU 场景至少三次取中位数，预算以 [`../performance-budget.md`](../performance-budget.md) 最新值为准；
- 检查 Core JS、Core Ready、LCP、横向溢出、控制台错误和 Core 后大 runtime burst。

验证命令：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:rpc-config
pnpm run check:i18n
pnpm run check:static-assets
pnpm run build
pnpm run report:bundle
pnpm run check:full
```

BTCD stable-anchor Handler 另增加：

```bash
pnpm run validate:handler:pgp
pnpm run test:handler:pgp-withdraw
```

2026-07-25 Phase 7 执行结果：

- `pnpm run check` 全部通过：241 个测试文件、1584 项单元/组件测试，
  lint、RPC 配置、i18n、静态资源、CSS 兼容、TypeScript、生产构建、
  内部 RPC 泄漏、首屏边界与生产日志均通过；
- 生产构建转换 986 个模块，独立 `evm-profile-pgp` 为 1.93 KiB /
  gzip 0.93 KiB；SwapPage gzip 19.62 KiB，LiquidityPage gzip
  14.20 KiB，均在预算内；
- PGP 未授权/已授权冷启动及与 BSC、Base、Ethereum、Arbitrum One、
  Solana 的双向热切链共 12 类场景，每类按 Fast 4G + 4× CPU 运行
  3 次；全部为 `forbiddenLocal=0`、`consoleErrors=0`、
  `overflow=false`、`largeRuntimeBursts=0`；
- 热切链的 forbidden 检查按切链时间分段：进入 PGP 后禁止加载
  GoPlus、Honeypot、GeckoTerminal 与 K 线；离开 PGP 后允许目标链按
  自身 capability 加载，避免把正确的跨链恢复误判为 PGP 泄漏。

## 13. Phase 8：Chrome 与人工主网验收

使用 Control Chrome 和 pnpm 本地服务完成只读验收：

- 网络列表、PGP 本地图标、钱包添加/切链参数、Explorer 跳转；
- 默认 PGA → FIST、PGA/WPGA/FIST/BTCD metadata、头像和余额；
- PGA ↔ WPGA wrap/unwrap 交易构造；
- RouteFi Exact Input/Output、路径、fee、错误映射和 RPC fallback；
- PGPSwap V2 池、LP position、Factory `getPair` 查询；
- 流动性管理展示“池交易费 0.3%”，Swap 主界面不显示该费用；
- stable-anchor 有效时 Handler 返回现价并展示 routed tax；风险检测和 K 线入口/区域完全不存在；
- 人为触发 BTCD 代码哈希、implementation、最低流动性或三池交叉偏差门禁失败时，整个现价区域隐藏，不显示 `--`、旧缓存或不可用占位；
- 默认 Gas、Gas 预估、Native MAX 和 legacy 交易字段；
- PGP 与既有五个网络往返后的 quote、allowance、Gas、pool、pending action、交易记录和缓存隔离；
- Network 面板确认不发起 GoPlus、Honeypot 或 GeckoTerminal 请求；现价只出现独立的 Handler 直连调用，不混入 `valueMulticall` 税费批量调用；
- 控制台、网络请求、首屏 forbidden、旧移动设备样式和横向溢出。

2026-07-25 Phase 8 只读执行记录：

- Control Chrome 已确认 PGP 网络入口、默认 PGA → FIST、本地 PGA/FIST
  图标、风险/K 线隐藏、BSC ↔ PGP 往返切链及无浏览器 warning/error；
- 隔离钱包的生产预览已通过公共 RPC 返回 PGA → FIST 实时报价、Handler
  现价与 routed tax；
- 当前 TokenPocket 连接态已在本地生产预览重新通过只读复核：
  `0.1 PGA` 获得 `0.088642485 FIST` 实时报价，余额、默认 Gas 档与节点
  状态正常，交易按钮进入可提交状态，浏览器控制台无 warning/error；
  本次未签名或广播交易；
- 2026-07-25 复核真实钱包 PGA → FIST 提交时，钱包 Provider 在预估和最终
  确认阶段均返回 `rlp: expected input list for types.txdata`。同一固定 Route、
  账户、value、calldata 与 legacy `gasPrice` 在三个生产 RPC 均可成功预估，
  排除了 FIST、池与 SwapExecutor revert。前两次修复虽补齐了标准 Type-0
  字段，但 TokenPocket 自定义链确认页仍会获取自己的 Gas 选项，并按选中项
  是否含 `maxFeePerGas` 决定最终签名类型，因此修复实际已加载却在确认页被
  覆盖。最终兼容层在标准 `chainId=0xd21cd`、`type=0x0`、`gasPrice`、`gas`
  基础上，仅对 TokenPocket 附加其识别的 legacy `gasList` / `selectedGas`，
  同时删除 EIP-1559 字段和 `accessList`，并完全禁用 PGP EIP-5792 batch；
- 当前本地 `3000` 端口已完成真实 TokenPocket 写入复测：
  PGA → FIST `0x564f26d7b6abc58218a641bdf90241d20f6c069cc3d4b768f3e225b98335805c`、
  FIST Approve `0x5dfd982b9f4c8f2c78692d507f3c6348e9a24060feab5f808f88bf63f0bbeb0b`、
  FIST → PGA `0xa2683bc324ea50907f8e8091b60f5fb2ff80dcaed4f67daad042489e1c1df6f8`。
  三笔 receipt 均为成功，RPC 返回均没有 Type-2 与 EIP-1559 fee 字段；
- 真实写入和异常恢复项统一记录在
  [`../manual-verification/pgp-chain-mainnet.md`](../manual-verification/pgp-chain-mainnet.md)。

代码与只读门禁通过后，新建 `docs/manual-verification/pgp-chain-mainnet.md`，由用户逐笔确认真实写入：

- 小额 PGA ↔ FIST Exact Input；
- 小额 PGA ↔ FIST Exact Output；
- 小额 PGA ↔ BTCD Exact Input；
- FIST approve 目标严格等于最终 ApprovalSpender；
- BTCD approve 目标严格等于最终 ApprovalSpender；
- PGA ↔ WPGA wrap/unwrap；
- PGP 禁用 EIP-5792 batch，并验证 Approve 与 Swap 逐笔提交；
- PGPSwap V2 添加/移除流动性；
- LP approve 目标严格等于 `0x3F67bDFB5003723e70bf18C7F6239814a2437bA8`；
- 用户拒签、余额不足、Gas 不足、Pair 未开始交易、RPC 单节点/跨供应商 fallback、全部节点不可用和确定性 revert；
- receipt、余额、交易历史和 `https://pgp.elastos.io` 链接一致。

每次真实写入前必须再次展示 Chain ID、完整目标地址、资产、数量、slippage、Gas 上限并取得用户明确确认。

## 14. 建议提交拆分

保持每个提交可独立审查和回滚：

1. `docs: freeze PGP integration plan`
2. `refactor: support per-chain Multicall3 addresses`
3. `feat: add PGP candidate chain profiles`
4. `feat: add PGPSwap V2 candidate liquidity profile`
5. `test: add PGP candidate runtime and getPair-only gates`
6. `feat: add PGP BTCD stable-anchor Handler candidate`
7. `feat: enable PGP production profiles`（仅在部署与 funded 门禁通过后）
8. `docs: add PGP manual verification`

不得把共享 Multicall 改造、PGP 配置、Handler 候选、用户部署地址和真实钱包写入混成一个提交。

## 15. 工期与依赖

在链方及时补齐参数的前提下：

| 阶段 | 估算 | 外部依赖 |
| --- | ---: | --- |
| Phase 0 剩余复核 | 0.5–1 天 | RPC 运行时与 failover |
| per-chain Multicall3 配置 | 0.5–1 天 | 已验证 PGP Multicall3 |
| 链配置、资产、RouteFi | 1–1.5 天 | 固定 ABI/runtime hash |
| PGPSwap V2 | 1–1.5 天 | 无新增外部参数 |
| BTCD stable-anchor Handler 候选 | 3–5 天 | 用户接受的稳定锚信任边界 |
| 自动化、Bundle、Chrome | 1.5–2 天 | 稳定 RPC |
| 人工主网写入 | 0.5–1 天 | 用户钱包、小额 PGA/FIST/BTCD |

开发、只读验证和自动化预计约 8–12 个开发日，另需等待用户部署并精确充值 `10 PGA` 到 stable-anchor Handler，以及用户逐笔确认小额主网写入。

## 16. 完成定义

PGP 接入完成必须同时满足：

- 用户确认 Chain ID、链名、Native、默认币对、RouteFi 默认值和全部地址；
- 所有生产地址具备 EIP-55 与三 RPC runtime 证据；开源合约记录浏览器源码/Proxy/权限信息，用户自研闭源 RouteFi 合约记录固定 ABI、runtime hash 和用户信任边界；
- PGP Multicall3 精确配置为 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`，per-chain 地址改造及既有链回归通过；
- RouteFi Exact Input/Output、hashRoute、ApprovalSpender、固定 Route、Swap `eth_call`/`eth_estimateGas` 通过；
- PGP V2 始终通过 Factory `getPair` 取 Pair，不存在本地计算路径；
- PGPSwap “池交易费 0.3%”只显示在流动性管理，Swap 主界面不显示；
- stable-anchor Handler 已完成 BTCD Proxy/implementation/ProxyAdmin、runtime/codehash、Factory `getPair`、最低锚定流动性和三池交叉偏差验证，并完成用户部署、精确 `10 PGA` 充值与 funded 三阶段验收；
- PGP 风险检测和 K 线完全隐藏；现价仅在 BTCD stable-anchor 有效时展示，失败时整块隐藏且不显示 `--`；切回支持链后功能不受影响；
- BTCD 已加入常用代币，并使用下载到本地的图标资源；
- 所有远程图标已下载、优化并通过静态资源门禁，生产运行时不访问这些图片 URL；
- PGP Profile 独立动态加载，其他链首屏、功能、缓存和性能无回退；
- 自动化、构建、Bundle、Chrome 与只读主网检查通过；
- 用户完成独立小额真实写入清单后，才把 PGP 标记为生产可用。
