# Arbitrum One Handler 部署前审查

更新时间：2026-08-04

结论：Arbitrum One Handler 已完成候选、部署、funded 三阶段门禁、生产启用和
人工验收。源码编译、双 RPC internal-anchor、链级依赖、RouteFi Exact
Input/Exact Output、WETH9、Multicall3、安全 Harness、真实余额三阶段测税与
提款工具门禁均通过。本文保留部署安全记录，不作为新的链上写入授权。

## 1. 候选产物

- Chain ID：`42161`
- Solidity：`0.8.34`
- optimizer runs：`200`
- `viaIR=true`
- `metadata.appendCBOR=false`
- 构造参数：空
- 预期 owner/部署钱包：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`
- source SHA-256：`ee7c7d256293107ed7f6e0c9f3dbc9f8918243bc940b9b42e7f152fad5738d7f`
- creation bytecode：15,298 bytes
- creation hash：`0x41d12c2d969548a6c451ededd7c654efd669af8b452f8885a964f1a0a69b465a`
- 注入预期 owner 后 runtime：15,219 bytes
- runtime hash：`0xa451250b21ab88d1e0fa2e6547bc6301e740896d14495a2f0217cf8bfe660ff6`
- EIP-170：通过

部署时源码与编译参数任一变化都会改变上述哈希，必须重新执行全部候选门禁。

## 2. 链级地址核验

以下地址均通过 EIP-55 校验，并由 Arbitrum PublicNode 与 Arbitrum 官方 RPC 返回一致的非空 runtime：

| 用途 | 地址 | 来源/身份 |
| --- | --- | --- |
| WETH | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | Uniswap 官方 Arbitrum deployments；链上 metadata 为 Wrapped Ether/WETH/18 |
| USDC | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` | Circle native USDC；链上 metadata 为 USD Coin/USDC/6 |
| USD₮0 | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` | 链上 metadata 为 USD₮0/USD₮0/6，不保留 USDT 别名 |
| DAI | `0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1` | 链上 metadata 为 Dai Stablecoin/DAI/18 |
| QuoteEngine | `0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c` | 用户提供；双 RPC runtime 为 13,777 bytes、hash `0x6ab8ac66ff030e8252867d79211e5bec5db0b473a4159f026c8155a4597fb41e`，Exact Input/Exact Output/hashRoute 通过 |
| SwapExecutor | `0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36` | 用户提供；双 RPC runtime 一致，固定 Route 三阶段测税通过 |
| ETH/USD | `0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612` | Chainlink Arbitrum ETH/USD，decimals=8 |
| Sequencer Feed | `0xFdB631F5EE196F0ed6FAa767959853A9F217697D` | Chainlink Arbitrum Sequencer Uptime Feed |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | aggregate3 只读调用通过 |

DEX 地址对照 Uniswap 官方部署资料并核对非空 runtime：

- V2 Factory：`0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9`
- V2 Router02：`0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24`
- V3 Factory：`0x1F98431c8aD98523631AE4a59f267346ea31F984`
- V3 NonfungiblePositionManager：`0xC36442b4a4522E871399CD717aBDD847Ab11FE88`
- V3 SwapRouter02 参考地址：`0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45`

官方来源：

- [Uniswap V2 deployments](https://developers.uniswap.org/docs/protocols/v2/deployments)
- [Uniswap V3 Arbitrum deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments)
- [Chainlink Arbitrum ETH/USD](https://data.chain.link/feeds/arbitrum/mainnet/eth-usd)
- [Chainlink L2 Sequencer Uptime Feeds](https://docs.chain.link/data-feeds/l2-sequencer-feeds)

## 3. Proxy 风险

WETH 与 USD₮0 当前存在非零 EIP-1967 implementation/admin 槽，属于可升级依赖。新 QuoteEngine 的 implementation/admin/beacon 槽均为零，当前未发现 EIP-1967 代理。候选验收只证明 2026-07-24 的当前 runtime；后续升级可能改变代币行为，生产监控与复核不能只检查 proxy 地址。

| Proxy | Implementation | Admin |
| --- | --- | --- |
| `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | `0x8b194bEae1d3e0788A1a35173978001ACDFba668` | `0xd570aCE65C43af47101fC6250FD6fC63D1c22a86` |
| `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` | `0x3263CD783823d04a6B9819517E0E6840d37cA3F4` | `0x553ec478A66BE27Ba25A6bc5dB20AEc2eD6A1B4A` |

上述 implementation/admin 均在 PublicNode 与官方 RPC 返回一致的非空 runtime。

## 4. Handler 专项门禁

PublicNode 与官方 RPC 均通过：

- ETH/WETH 返回 `status=OK/source=ORACLE`。
- USDC、USD₮0、DAI 返回 `status=OK/source=POOL_SPOT`。
- 未支持的 spot reader 使用合法 Quote 返回 `status=OK/source=QUOTE_ESTIMATE`。
- QuoteEngine 由调用方传入；零地址和无 runtime 地址被拒绝。
- 当前价不依赖用户交易 Route、方向或金额。
- Quote `amountIn` 不匹配、无 runtime token、Oracle stale、Sequencer down、Sequencer `startedAt=0` 和超过 20 项批次均按预期隔离或拒绝。
- internal-anchor、常用 token 与 quote fallback 在 `25,000,000` GasCap 内通过；未触发 50M/100M/200M 升级。
- RouteFi Exact Output 的 `requiredAmountIn/maxAmountIn` 与 routeHash 通过。
- WETH `deposit()` 与 `withdraw(0)` 只读模拟通过。
- 安全 Harness 覆盖 owner、非 owner 提款、token 提款、调用方 RouteFi 地址、严格 Route 反转、错误 Route、虚假卖出与 transfer probe。
- 真实 QuoteEngine + SwapExecutor 的 `0.0001 ETH -> USDC -> ETH` state override 三阶段测税返回 `statusBits=7`、`failedStage=0`；没有签名或广播交易。

## 5. 真实部署验收进度

已核验：

1. Handler：`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`。
2. 部署交易：`0x6d5802443df992189588b89d58bc5b9d2f6eb7602647badfefefd8208bc32f98`，区块 `487200166`，receipt 成功且为直接合约创建。
3. 部署者与 immutable owner 均为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
4. creation input 与本地候选一致；三个 EIP-1967 槽均为零。
5. PublicNode 与 Arbitrum 官方 RPC 返回相同的 15,219-byte runtime，hash 为 `0xa451250b21ab88d1e0fa2e6547bc6301e740896d14495a2f0217cf8bfe660ff6`。
6. 充值交易 `0x29f2ff0d22a2d098b4da4504de9c39044eaa9e380064674a9704a684e5bf80a3` 位于区块 `487201845`，receipt 成功；发送方为同一部署钱包、接收方为 Handler、value 为 `100000000000000 wei`（`0.0001 ETH`）、calldata 为 `0x`。
7. PublicNode 与 Arbitrum 官方 RPC 均确认 Handler 当前余额精确为 `0.0001 ETH`。
8. 真实部署地址直接调用结果一致：ETH/WETH 为 `status=OK/source=ORACLE`；USDC、USD₮0、DAI 为 `status=OK/source=POOL_SPOT`。
9. `pnpm run validate:handler:arbitrum:funded` 使用真实余额完成 RouteFi 三阶段测税，返回 `statusBits=7`、`failedStage=0`，调用前后 Handler 余额不变。
10. 已满足生产 Handler Profile 与 Chain Registry 的启用前置条件；后续真实
    钱包写入清单也已由用户确认完成。
