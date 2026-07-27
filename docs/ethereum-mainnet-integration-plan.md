# Ethereum Mainnet 接入开发计划

更新时间：2026-07-24

状态：Handler 已部署、充值精确 `0.0001 ETH` 并通过 funded 三阶段测税门禁；Ethereum Descriptor、Typed Registry、生产网络选择、Profile、资产与 RPC 已全部激活。自动化、构建、Bundle、首屏、当前生产 Origin RPC CORS 和 Chrome 只读回归已通过；用户已完成一笔 Uniswap V3 mint/add liquidity，剩余 RouteFi Swap、V2 与 V3 管理动作继续按人工清单逐笔验收。

依据：

- [`evm-chain-integration-standard.md`](evm-chain-integration-standard.md)
- [`project-rules.md`](project-rules.md)
- [EIP-2228：Chain ID 1 为 Ethereum Mainnet](https://eips.ethereum.org/EIPS/eip-2228)
- [Uniswap V2 Mainnet 部署](https://developers.uniswap.org/docs/protocols/v2/deployments)
- [Uniswap V3 Ethereum 部署](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-ethereum-deployments)

本文只规划只读核验、代码开发、测试和用户部署后的接入流程，不授权部署 Handler、充值、Approve、Swap 或流动性写入。

## 1. 接入结论

Ethereum Mainnet（Chain ID `1`）满足标准 EVM 链的基础形态，继续复用现有 EVM 页面、Swap 状态机、RouteFi Onchain V1、internal-anchor Handler、钱包与交易记录，以及通用 Uniswap V2/V3 Liquidity Adapter。

硬性约束：Ethereum 接入必须以增量、按链隔离的方式完成，不得改变当前已支持的 BSC、Base、Solana 的既有配置、默认网络、业务行为、交易路径、缓存隔离、首屏加载和 Bundle 边界；任何共享代码改造都必须先通过现有链完整回归，出现功能或性能回退时不得发布 Ethereum。

本次不能完全视为“只增加配置”：selection capability 的共享能力改造已完成；Gas 已确认并实现为复用现有 legacy `gasPrice` 档位模型，不引入 EIP-1559 交易模型改造。

1. 把当前 Base-only selection capability 改为 Base 与 Ethereum 共用的 RouteFi-only capability，禁止复制 Base 实现。
2. 用户提供的 `0.2 / 0.5 / 0.75 gwei` 已确认为设置弹层“中 / 快 / 即时”三个固定档的绝对 `gasPrice`；默认档继续读取钱包/RPC 实时 `eth_gasPrice`。UI 档位、数值和最终交易参数必须保持一致。

Uniswap V3 `SwapRouter02` 不是当前流动性管理 Adapter 所需的 `NonfungiblePositionManager`。它可以保留为用户提供、已验证的协议地址，但不能替代 PositionManager 写入 Liquidity Profile。

## 2. 用户原始参数与初步核验

以下地址均按用户原文保留。2026-07-24 已使用 viem 验证 EIP-55，并通过 PublicNode、dRPC、Alchemy Public 三个 Ethereum RPC 比较 runtime；全部地址均有非空且三节点一致的 bytecode。该结果不替代协议身份、ABI、Proxy 和官方来源验收。

| 用途 | 用户提供值 | 初步状态 |
| --- | --- | --- |
| Chain ID | `1` | 已确认对应 Ethereum Mainnet |
| Native | ETH | 工程值为 `Ether / ETH / 18` |
| WETH | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | checksum、runtime、`Wrapped Ether / WETH / 18` 已确认；Uniswap 官方部署页一致 |
| USDC | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` | checksum、runtime、`USD Coin / USDC / 6` 已确认；正式实现前补 Circle 官方来源 |
| USDT | `0xdAC17F958D2ee523a2206206994597C13D831ec7` | checksum、runtime、`Tether USD / USDT / 6` 已确认；正式实现前补 Tether 官方来源 |
| DAI | `0x6B175474E89094C44Da98b954EedeAC495271d0F` | checksum、runtime、`Dai Stablecoin / DAI / 18` 已确认；正式实现前补 Maker/Sky 官方来源 |
| RouteFi QuoteEngine | `0xdC7c03c7B00441564b47C59e1d2381e7f3E9B417` | 2026-07-24 用户替换；checksum、Ethereum runtime、EIP-1967 非代理槽、internal-anchor 价格与 RouteFi ABI 只读门禁已通过 |
| RouteFi SwapExecutor / ApprovalSpender | `0xA0307F12D66F114465fFAE0De33041E22587812B` | 2026-07-24 用户替换；checksum、Ethereum runtime、EIP-1967 非代理槽、固定 Route 三阶段测税与安全向量已通过 |
| Uniswap V2 Router02 | `0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D` | checksum、runtime 与 Uniswap 官方部署页一致 |
| Uniswap V3 SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | checksum、runtime 与 Uniswap 官方部署页一致；不作为流动性 PositionManager |
| V3 fee 顺序 | `0.3% / 0.05% / 0.01% / 1%` | 映射为 `3000/60`、`500/10`、`100/1`、`10000/200`；默认项已冻结为首项 `0.3%` |
| Gas 设置弹层 | 默认 / 中 `0.2` / 快 `0.5` / 即时 `0.75` gwei | 已确认三个固定档映射为绝对 legacy `gasPrice`；默认档读取实时 `eth_gasPrice` |

RouteFi 两个地址仍标记为“用户提供”，但部署前要求的 bytecode、Exact Input、Exact Output、`hashRoute`、spender ABI 与固定 Route 模拟均已完成；生产开启仍受 Handler 部署验收与 Registry 激活门禁约束。

## 3. 工程补充冻结参数

以下值不是对用户输入的自动改写，而是根据项目要求补出并在部署前阶段冻结的工程参数。地址已通过 EIP-55 和多个独立 RPC 的 runtime 一致性检查；部署后仍需按 Phase 3 验收实际 Handler。

| 字段 | 冻结值 | 来源与说明 |
| --- | --- | --- |
| `chain.key` | `ethereum` | 用于目录、Registry、chunk、测试与文档；Gecko slug 单独使用 `eth` |
| 链名 | `Ethereum` | 钱包和 UI 展示 |
| Native | `Ether / ETH / 18` | Ethereum Mainnet 标准值 |
| Explorer | `https://etherscan.io` | 交易记录与通知跳转 |
| `expectedBlockTimeMs` | `12_000` | 当前 Mainnet slot 为 12 秒；以后协议调整时单独升级配置 |
| 派生活跃刷新周期 | `40_000ms` | 已确认继续使用共享公式 `floor(expectedBlockTimeMs / 0.3)`，用于 RouteFi 固定路线报价、Handler 当前价、通用代币价格、Swap、Liquidity 与成交后刷新；不新增独立硬编码 |
| 派生报价缓存过期时间 | `80_000ms` | 已确认继续使用共享规则 `活跃刷新周期 × 2`；只控制展示报价缓存 freshness，不替代交易 deadline 与提交前可执行性检查 |
| GeckoTerminal network | `eth` | 候选 slug，接入前再次通过正式 API 验证 |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | checksum 与双 RPC runtime 已确认 |
| Uniswap V2 Factory | `0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f` | Uniswap V2 官方 Mainnet 部署 |
| Uniswap V3 Factory | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | Uniswap V3 官方 Ethereum 部署 |
| Uniswap V3 PositionManager | `0xC36442b4a4522E871399CD717aBDD847Ab11FE88` | 当前通用 V3 Adapter 的真实授权与管理目标 |
| Handler ETH/USD Oracle | `0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419` | [Chainlink Ethereum ETH/USD Standard feed](https://data.chain.link/feeds/ethereum/mainnet/eth-usd)，runtime 与 `decimals=8` 已确认 |
| Sequencer Feed | 不启用 | Ethereum 是 L1；Handler 必须实现显式、可测试的 L1 禁用分支 |
| RouteFi 默认滑点 | `100 bps` | 沿用 Base，已写入 Ethereum Profile |
| RouteFi deadline | `1200 秒` | 复用共享 `EVM_SWAP_TRANSACTION_POLICY` |
| 默认输出币 | USDC | 即 `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`，已写入 Ethereum Profile |
| `feeConfigVersion` | `1` | Ethereum 首版 legacy `gasPrice` 配置版本 |
| Handler tax sample | `100_000_000_000_000 wei` | 沿用 Base 的 `0.0001 ETH`；实际预充值由用户在部署验收后另行确认并执行 |

Chainlink Oracle 的 `maxOracleStaleSeconds` 已冻结为 `3600`，并通过边界值与 stale Harness 验证。

## 4. 当前部署门禁

部署前候选已经冻结：

1. 默认输出币为 USDC。
2. RouteFi 默认滑点为 `100 bps`，交易 deadline 复用共享 `EVM_SWAP_TRANSACTION_POLICY`，当前为 `1200 秒`（20 分钟）。
3. RouteFi QuoteEngine、SwapExecutor 的 runtime、Exact Input、Exact Output、固定 Route、`hashRoute` 与 spender ABI 已通过 Ethereum 主网只读调用。
4. V3 默认 fee 按用户给定顺序取第一项 `0.3%`。
5. V2 Factory、V3 Factory、V3 PositionManager、SwapRouter02、Multicall3 与 Chainlink ETH/USD 均使用已校验候选地址。
6. Handler `maxOracleStaleSeconds=3600`，固定税样本为 `100_000_000_000_000 wei`（`0.0001 ETH`）；实际充值必须等部署后由用户确认并执行。

Handler 激活门禁已解除：

1. internal-anchor 新 Handler 已部署到 `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`，部署交易为 `0xb9703769732dc52e36415d812489c029c5c8cdacbfafc3e8c1c3614bf5740c2f`。
2. 用户充值交易 `0x444e76ee5501a660a84883b60e43f666ada3d05ff2dc639aa77341f14522e797` 已成功向新 Handler 转入精确 `0.0001 ETH`。
3. `pnpm run validate:handler:ethereum:funded` 已通过，真实余额三阶段测税前后保持不变，`statusBits=7`、`failedStage=0`，买/卖/转税率样本均成功。
4. 已使用当前生产 Origin `https://app.muskswap.club` 对 QuickNode 与全部生产 RPC 完成 OPTIONS/POST CORS 只读复核；四个节点均返回 Chain ID `1`。若后续增加其他生产域名，必须按新 Origin 重新验收白名单和 CORS。

本地资产已具备并进入 Git：链图与 ETH 复用 `/assets/shared/ethereum.png`，WETH、USDC、USDT、DAI 分别复用 `/assets/shared/weth.png`、`usdc.webp`、`usdt.png`、`dai.webp`。Token 身份继续按 Chain ID 与地址隔离，共享的只有图片文件。`pnpm run check:static-assets` 已通过，并继续禁止远程热链。

## 5. RPC 处理计划

用户已确认 QuickNode endpoint 设置了白名单限制，允许其 URL 随前端生产 RPC 配置公开，不再把 URL 可见性视为接入阻塞，也不要求因此轮换凭据。前端生产配置天然可被浏览器读取，实施时仍需用真实生产 Origin 验证白名单命中，并禁止把该 URL 复制到无关文档、错误提示或运行日志；白名单规则变更后必须重新验收。

计划写入生产候选的公开节点：

- 用户提供、已设置白名单的 QuickNode endpoint
- `https://ethereum-rpc.publicnode.com`
- `https://eth.drpc.org`
- `https://eth-mainnet.g.alchemy.com/public`

2026-07-24 只读检查结果：

- 四个节点均返回 Chain ID `1`；
- 四个节点均支持 JSON-RPC Batch；
- 四个节点均支持 `eth_feeHistory`；
- PublicNode 与 dRPC 对本地 Origin 返回 `Access-Control-Allow-Origin: *`；
- Alchemy Public 对本地 Origin 正常响应；
- 2026-07-24 最终审查中 dRPC 出现过一次瞬时 HTTP 408；多节点 fallback 设计不受影响，但该节点必须在启用前重新通过 `rpc:verify`。
- 当前生产 Origin `https://app.muskswap.club` 下，QuickNode OPTIONS/POST 返回精确 Origin，PublicNode 返回 `*`，dRPC POST 返回 `*`，Alchemy Public OPTIONS/POST 返回精确 Origin；全部 POST 均成功返回 `0x1`。

Handler 验收后的生产接入结果：

1. 已使用 `pnpm rpc:add --scope public` 录入 QuickNode 与三个公开节点，Chain ID 与 HTTP Batch 验证通过，节点 ID 不包含完整 URL 或完整访问凭据。
2. `probeIntervalMs` 已设为 `12_000`，`pnpm run check:rpc-config` 已通过。
3. 已对当前生产 Origin `https://app.muskswap.club` 完成真实 CORS 复核，Origin 未持久化；新增生产域名时需重新执行。
4. quick selection 仍最多探测两个节点；full probe 保持主内容和 Banner 完成后的 delayed idle。
5. 业务模块不直接持有 Ethereum RPC URL。

四个 endpoint 已写入 `rpc-nodes.json`，Ethereum 已进入生产 Descriptor 与 Typed Registry。严格首屏门禁确认这些 URL 未进入 HTML、入口与 App 静态闭包。

## 6. 分阶段开发计划

### Phase 0：参数冻结与安全门禁

状态：部署前项目已完成。

- 输出最终参数 YAML，由用户确认所有候选项和缺失项。
- 为全部地址保存 Chain ID、原始值、checksum、官方来源、runtime 长度/hash 与验证日期。
- 检查 RouteFi、USDC 等合约的 Proxy implementation/admin/beacon，记录升级风险。
- 用至少两个公开 RPC 验证 RouteFi `hashRoute`、Exact Input/Output 和 SwapExecutor 模拟。
- 验证 ApprovalSpender 确实等于 `0xA0307F12D66F114465fFAE0De33041E22587812B`。

门禁：RouteFi ABI、spender 或 Handler Oracle 任一未确认时，不进入链级运行时接入。Gas 已确认采用绝对 legacy `gasPrice`，不再属于待确认门禁。

### Phase 1：共享运行时基础改造

状态：已完成；生产链激活前继续由全量回归保护。

#### RouteFi-only selection capability

- 将 `features/swap/orchestration/chain-capabilities/base-selection-capability.ts` 收敛为语义化的 `routefi-only-selection-capability.ts`。
- Base 与 Ethereum Registration 共用同一个 capability。
- 保持 `items=[]`、默认 pool kind 为 `routefi`、无 BSC pool detection 和内盘依赖。
- 更新静态依赖测试，确保 Base/Ethereum 不加载 BSC Handler detect、FourMeme、OpenFour、Flap。

#### Gas 设置弹层与 legacy `gasPrice`

- 保持现有 `EvmGasProfile`、`gas-speed.ts`、`gas-overrides.ts` 和交易执行模型，不增加 EIP-1559 专属类型或分支。
- 默认档继续读取钱包/RPC 实时 `eth_gasPrice`；固定档依次映射为 `standard=0.2 gwei`、`fast=0.5 gwei`、`instant=0.75 gwei`。
- RouteFi approve/swap、普通发送、Native MAX 预算、EIP-5792 batch 和 Liquidity 全部复用同一 `gasPrice` override，禁止同一交易混入 `maxFeePerGas` 或 `maxPriorityFeePerGas`。
- 固定档低于当前区块 `baseFeePerGas` 或 RPC/钱包最低可接受值时，设置弹层必须显示不可用状态，提交 readiness 必须阻止广播；不得静默抬高用户选择的固定值。
- BSC/Base 的现有档位、执行行为和链级缓存保持不变，缓存继续按 Chain ID 与 `feeConfigVersion` 隔离。

门禁：Ethereum 默认档与三个固定档均按绝对 `gasPrice` 完成设置展示、交易构建和模拟测试；固定档不可用时能在广播前确定性拦截，且 BSC/Base 回归测试通过。

#### Ethereum USDT 安全授权

- Ethereum USDT 使用按链、按完整 token 地址声明的 `reset-to-zero` 授权策略，不按 symbol 猜测，不改变其他链同名代币。
- allowance 为 `0` 且不足时，只生成目标授权；allowance 已足够时不生成授权；allowance 非零但不足时，按顺序生成 `approve(0)` 与 `approve(target)`。
- 将 RouteFi 当前单笔 `approveTx` 流程扩展为有序授权计划，并贯通普通发送、receipt 等待、EIP-5792 batch、readiness key 和 allowance 缓存；只有最终目标授权成功后才能写入 ready 状态。
- Liquidity V2/V3 使用同一 token 授权策略，清零授权与目标授权必须依次确认后才提交 Router 或 PositionManager 交易。
- BSC/Base 继续保持单笔标准授权路径；新增零 allowance、非零不足、已足够、用户拒绝第二笔授权和 batch 不可用回退测试。

门禁：Ethereum USDT 的 RouteFi、V2、V3 三条路径均通过非零旧 allowance 场景，且 BSC/Base 授权交易数量与既有行为一致。

### Phase 2：Ethereum Handler 候选

状态：已完成。候选已冻结、由用户部署并通过部署后只读验收；本节保留部署前产物与指纹作为审计基线。

创建：

```text
ca/ethereum/
  Handler.sol
  README.md
  .env.example
  remix.config.json
  deployments/ethereum-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-internal-anchor-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

基于 Base Handler 修改：

- 构造函数链 ID 门禁改为 `1`；
- WETH 改为 `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`；
- ETH/USD Oracle 候选为 `0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419`；
- Oracle decimals 为 `8`；
- 移除 Base Sequencer 常量，增加显式 L1 禁用分支及测试；
- 使用 internal-anchor WETH 独立寻路、V2/V3 spot 优先/quote-estimate 回退、严格反向 Route 和三阶段测税；
- 编译器、optimizer、viaIR、metadata、空构造参数和 owner 语义与 Base 一致；
- 增加 `validate:handler:ethereum` 与 withdraw test 命令。

`deployments/ethereum-mainnet.json` 已记录完整 EIP-55 Handler 地址与部署交易哈希；前端 Handler Profile 使用同一地址，不接受零地址、临时地址或第二份环境变量覆盖。

部署前执行结果（2026-07-24）：

- `ca/ethereum/Handler.sol`、Remix 配置、空部署记录、验证脚本与提款保护测试已完成。
- Solidity `0.8.34`、optimizer runs `200`、`viaIR=true`、`metadata.appendCBOR=false`。
- 源码 SHA-256：`1d0c29d170d177aaf462d71079dbb6d893f8cb512aa17db8fecc5a1ffa1d42b0`。
- creation：`14,376 bytes`，Keccak-256 `0x95d86281338e20d5db9053d2910a35cd6e1c6d917046fa3030cc625977db059e`。
- 注入预期 owner 后 runtime：`14,298 bytes`，Keccak-256 `0x5dba763597fd634a9a92fa1ddf97d7d5f2c15564a610dd8cfe64a3b439b1cb62`。
- RouteFi Exact Input、Exact Output、`hashRoute` 与 SwapExecutor 两个提交 selector 已通过主网 ABI 门禁；USDC、USDT、DAI 共 15 个 `$1/$10/$100/$1,000/$10,000` 质量样本全部通过，最近一次最大偏差 `119 bps`。
- QuickNode、PublicNode、dRPC、Alchemy Public 四个 endpoint 均通过 Chain ID、依赖 runtime、RouteFi 固定路线与 state override Handler Gas 门禁；当前生产 Origin CORS 也已通过。
- 安全 Harness、owner/提款保护、L1 无 Sequencer 分支、Oracle heartbeat/stale、固定 Route 反转与三阶段测税均通过；验证脚本没有签名、充值或广播交易。

### Phase 3：用户部署与部署后验收

状态：已完成。部署、只读验收、精确 `0.0001 ETH` 充值与 funded 三阶段测税门禁均已通过。

1. 交付 Handler source SHA-256、creation/runtime hash、长度和编译参数。
2. 用户使用与 Base 相同的部署钱包自行部署；本项目不接触私钥、不广播交易。
3. 用户提供完整 Handler 地址和部署交易哈希。
4. 核对 receipt、Chain ID、creation input、runtime、immutable owner 和 EIP-1967 Proxy 槽。
5. 两个独立 RPC 比较 bytecode。
6. 用户另行确认后再预充值 tax sample。
7. 完成 internal-anchor price、Oracle stale、L1 no-sequencer、pool spot/quote estimate、买/卖/转税率与提款权限测试。

门禁：上述验收完成前，不把 Chain ID `1` 加入生产可选择 Registry。

### Phase 4：链级前端接入

状态：已完成。Core/Token/RouteFi/Gas/Liquidity/Handler Profile、链级 Registration、资产映射、生产 RPC、Descriptor 与 Typed Registry 均已激活。

#### 最小链描述与基础配置

- `src/config/evm-chains.ts`：只增加 `1 / ethereum / Ethereum / iconSrc`。
- `src/ecosystems/evm/config/chain-addresses.ts`：增加经确认的 Ethereum token 常量。
- `src/ecosystems/evm/config/chains.ts`：增加 Native、12 秒区块时间、Etherscan、Multicall3、WETH、Gecko slug。
- `src/ecosystems/evm/assets/asset-manifest.ts`：增加链图与五种常用资产图。
- `wallet-network.ts`：只在钱包名称兜底确有需要时增加 Ethereum。

#### Registration 与 Profile

新增：

```text
src/ecosystems/evm/config/registrations/ethereum.ts
src/ecosystems/evm/config/profiles/ethereum/gas.ts
src/ecosystems/evm/config/profiles/ethereum/tokens.ts
src/ecosystems/evm/config/profiles/ethereum/routefi.ts
src/ecosystems/evm/config/profiles/ethereum/handler.ts
src/ecosystems/evm/config/profiles/ethereum/liquidity.ts
```

配置原则：

- Token Profile：ETH 使用项目 `ZERO_ADDRESS`，同时包含 WETH、USDC、USDT、DAI。
- RouteFi Profile：写入用户提供且已验收的 QuoteEngine、SwapExecutor，spender 不维护第二份地址。
- Handler Profile：只写入用户部署并验收通过的真实地址，使用 `internal-anchor`、`poolDetection=false`、`routedTax=true`、`independentTax=false`。
- Liquidity V2：使用官方 Factory、用户提供 Router02 和 WETH。
- Liquidity V3：使用官方 Factory、PositionManager、WETH 和四档 fee；不复制 V3 Adapter。
- `chain-registry.ts` 使用 Chain ID `1` 动态 import，不让 Ethereum Profile 静态进入 App/EvmShell/Base/BSC。

#### RPC

- 仅把验收通过的公共节点写入 `rpc-nodes.json`。
- QuickNode endpoint 已由用户确认白名单限制并进入公共生产 RPC 配置；当前生产 Origin、Chain ID、Batch、fee 能力和 fallback 均已通过只读验收。

### Phase 5：自动化、首屏与 Bundle 门禁

状态：已完成。235 个单测文件/1522 项测试、25 项 Chromium E2E、TypeScript、lint、RPC、i18n、静态资源、生产日志、Vite 构建、Bundle 和严格首屏门禁均通过。首屏脚本已扩展为 18 类场景，覆盖 Ethereum 冷启动、三条 EVM 链往返、Solana 冷启动及 Solana/Ethereum 往返；每类场景 3 次测量均无禁止资源、应用控制台错误、横向溢出或 Core 后大 runtime 并发突发。

加载优化收口：Ethereum 的 Gas/Token/RouteFi/Handler/Liquidity 轻量 Profile 已合并为独立 `evm-profile-ethereum` chunk，Registration 与 selection capability 继续保持独立；Registration 与当前链 Profile chunk 在同一轮并发启动，非英文 runtime 语言包直接动态导入，不再经过二级 loader 请求。严格首屏门禁同时要求 BSC/Base/Ethereum 三个链级 Profile chunk 存在，并禁止 `locale-module-loaders` 碎片回归。最新三轮 Fast 4G + 4× CPU 测量中，BSC/Base/Ethereum Core JS 分别为 `86.79/86.25/86.35KiB`；Ethereum 未授权/已授权 Core Ready 中位数为 `2011/2021ms`，相对上一轮本机观测约改善 `133/116ms`。交易记录不预取 Feature Profile，其他链配置不交叉加载。

本节的“回归矩阵”已由用户确认，指自动化测试、构建/Bundle/首屏性能对比和 Chrome 只读检查，不会自动执行 BSC、Base、Solana 或 Ethereum 的真实交易。

- 扩展 `SelectableEvmChainId`、Registry 穷尽类型和 descriptor/legacy chain 一致性测试。
- 将完整性测试从 `[56, 8453]` 扩展到 `[56, 8453, 1]`。
- 增加 Ethereum Profile 的地址、默认币对、Gas mode、RouteFi、Handler、V2/V3 完整性检查。
- 增加 Ethereum `expectedBlockTimeMs=12_000`、活跃刷新周期 `40_000ms`、报价缓存过期时间 `80_000ms` 的精确断言，并确认 BSC/Base 既有派生值不变。
- 将现有 BSC/Base 二分式静态依赖断言改成三条 EVM 链两两隔离检查，确保每条 Registration/Profile 都不静态加载另外两条链的地址和业务模块。
- 固定 BSC、Base、Solana 当前默认网络、默认币对、Gas 档位、Handler 能力、Liquidity 列表和缓存 key 回归断言。
- 加入 Ethereum 地址、RPC 域名、RouteFi 与 Handler 的首屏 forbidden symbols。
- 更新 Bundle 报告，确认 Ethereum Profile、Handler、Liquidity 与 Gas fee runtime 只在真实路径加载。
- 更新首屏脚本场景：
  - Ethereum 未授权冷启动；
  - Ethereum 已授权冷启动；
  - BSC → Ethereum；
  - Base → Ethereum；
  - Ethereum → BSC；
  - Ethereum → Base。
- 增加 Solana 未授权冷启动、已授权冷启动，以及 Solana → Ethereum、Ethereum → Solana 的生态切换场景，验证共享 AppShell、网络偏好和首屏资源没有回退。
- 每个 Fast 4G 场景至少测量 3 次中位数，禁止其他链专属 runtime 回流。

标准验证：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:rpc-config
pnpm run check:i18n
pnpm run build
pnpm run report:bundle
pnpm run check:full
pnpm run validate:handler:ethereum
pnpm run test:handler:ethereum-withdraw
```

### Phase 6：Chrome 与人工主网验收

状态：自动化、当前生产 Origin RPC CORS 与 Chrome 只读验收已完成；仅真实主网 Swap/Liquidity 写入等待用户按独立清单逐笔授权。

Chrome 只读验收：

- 网络列表、Ethereum 图标、钱包添加/切链和 Etherscan 跳转；
- 默认 ETH → USDC、常用代币 metadata/头像/余额；
- RouteFi Exact Input/Output、路径展示、Handler 候补和错误映射；
- Gas 默认档及三个固定档，并核对交易只使用最终确认的 legacy `gasPrice`；
- Uniswap V2/V3 池、position、四档 fee；
- BSC/Base/Ethereum 往返后的 quote、allowance、Gas、pool、position、缓存和 pending action 隔离；
- Solana 与 Ethereum 往返后，生态偏好、默认币对、钱包状态、静态资源和首屏 Loading 保持隔离；
- 控制台无应用 error/warning，移动端无横向溢出；
- 首屏无 Ethereum 之外的链级 runtime，也不因 Ethereum 增加阻塞品牌 Loading。

真实写入另建 `docs/manual-verification/ethereum-mainnet.md`，由用户逐笔确认并执行：

- 小额 ETH ↔ USDC；
- ERC-20 approve 目标严格等于 `0xA0307F12D66F114465fFAE0De33041E22587812B`；
- Ethereum USDT allowance 为非零但不足时，按顺序完成清零授权与目标授权，再执行 Swap；
- Exact Input/Output；
- 支持钱包的 EIP-5792 batch；
- Uniswap V2 添加/移除流动性；
- Uniswap V3 mint/increase/decrease/collect/burn；
- 用户拒签、Gas 不足、RPC fallback 和确定性 revert。

已完成的真实写入：

- 交易 [`0xbcfd7ffaad23a22d94a538ad8c87cbcd498d2d414b5027ebfe2e58c3b6b1cee1`](https://etherscan.io/tx/0xbcfd7ffaad23a22d94a538ad8c87cbcd498d2d414b5027ebfe2e58c3b6b1cee1) 已成功调用 Ethereum 官方 Uniswap V3 PositionManager `0xC36442b4a4522E871399CD717aBDD847Ab11FE88` 的 `mint`；WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` / USDT `0xdAC17F958D2ee523a2206206994597C13D831ec7`、fee `500` 与当前 Profile 完全一致，铸造 position NFT `1339236`。
- 该交易证明通用 V3 mint/add liquidity 的 Ethereum 配置与链上调用成功；它不是 RouteFi Swap，不能替代 Exact Input/Output、USDT reset approve、V2 或 V3 increase/decrease/collect/burn 的剩余验收。

## 7. 提交拆分

建议保持可回滚的独立提交：

1. `refactor: share RouteFi-only EVM selection capability`
2. `feat: add Ethereum legacy gas price profile`
3. `feat: add Ethereum Handler deployment candidate`
4. `feat: register Ethereum mainnet profiles`（仅在 Handler 验收后）
5. `test: add Ethereum runtime and first-screen gates`
6. `docs: add Ethereum mainnet manual verification`

不得把 Handler 候选、用户部署地址、生产 Registry 和人工真实写入混为一个不可审查的大提交。

## 8. 完成定义

Ethereum Mainnet 接入完成必须同时满足：

- 用户确认全部候选与缺失参数；
- 所有地址具备 checksum、官方来源、双 RPC bytecode、身份和 Proxy 证据；
- RouteFi Onchain V1、spender 与模拟执行通过；
- Gas 设置弹层到绝对 `gasPrice` 的映射全链路完成，默认档实时读取与固定档可执行性门禁通过，BSC/Base legacy 回归通过；
- Ethereum 继续由 `expectedBlockTimeMs=12_000` 派生 `40_000ms` 活跃刷新和 `80_000ms` 报价缓存过期，相关测试通过且未改变 BSC/Base 周期；
- Handler 由用户部署并通过 owner、runtime、Oracle、L1 分支和固定 Route 验收；
- Ethereum 使用共享 RouteFi-only capability 与通用 V2/V3 Adapter，没有复制 Base 业务代码；
- QuickNode endpoint 只在用户确认的白名单保护下进入公共 RPC 配置，生产 Origin 与 fallback 验收通过，且不出现在无关日志或错误提示；
- Ethereum USDT 的清零授权、目标授权、普通发送、EIP-5792 和 Liquidity 流程通过；
- 自动化、Bundle、首屏、Chrome 与只读主网检查通过；
- BSC、Base、Solana 的既有功能、默认值、缓存隔离和首屏性能无回退；
- 用户完成独立人工小额写入清单后，Ethereum 才标记为生产可用。
