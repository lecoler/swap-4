# Robinhood Chain 主网接入计划

更新时间：2026-08-06

状态：待用户审核，尚未实施；已按用户决定采用显式无 Sequencer 检查的 Handler

本文依据用户提供的 Robinhood Chain 参数、当前仓库的 BSC RouteFi 接入、
Base/Ethereum/Arbitrum internal-anchor Handler、标准 V2/V3 Liquidity Adapter 和
静态 JSON 数据契约，给出 chain ID `4663` 的完整接入方案。

本文只授权编写和审核计划，不授权部署合约、充值 Handler、授权代币、发送 Swap/
Liquidity 交易或开放生产网络入口。

## 1. 审核结论

Robinhood Chain 可以复用现有标准 EVM 前端架构，RouteFi、Uniswap V2/V3、
Token List、Token Ranking、风险检测和行情能力均不需要复制业务页面。

当前结论分为三类：

- 已具备：链参数、两个 HTTP RPC、一个 WSS RPC、RouteFi 地址、Approval Spender、
  WETH、USDG、Uniswap V2/V3 完整依赖、Chainlink ETH/USD Feed、Multicall3、
  GeckoTerminal network 和静态图片源。
- 实施时补齐：RouteFi 创建交易/部署者证据、venue metadata、最终 RPC endpoint ID、
  Handler 部署地址/交易、Token List 全量内容和非空榜单运营数据。
- 已确认设计例外：截至 2026-08-06，Chainlink 的 L2 Sequencer Uptime Feed 官方支持
  列表没有 Robinhood Chain 地址。用户已明确决定 Robinhood Handler 不使用
  Sequencer Uptime Feed，直接读取 Chainlink Standard ETH/USD，并接受无法由合约
  识别 Sequencer 停机/恢复宽限期的残余风险。

因此，Sequencer Uptime Feed 不再阻塞 Robinhood Handler 候选和生产接入。实现必须
采用显式、可测试的 `no-sequencer-check` 分支，不写零地址、不接入固定返回正常的
Router，也不把 WSS/RPC/状态页伪装成链上 Uptime Feed。用户部署的 Handler 及其余
门禁通过前，仍不把 `4663` 加入可选择的生产 Registry。

## 2. 已确认参数快照

### 2.1 链身份

| 参数 | 计划值 | 状态 |
| --- | --- | --- |
| Chain ID | `4663`（十六进制 `0x1237`） | 两个 HTTP RPC 和 WSS 已返回一致结果 |
| chain key | `robinhood` | 项目目录、chunk、测试和文档统一使用 |
| UI 名称 | `Robinhood Chain` | 使用官方名称 |
| 原生币 | Ether / `ETH` / 18 decimals | 官方参数 |
| 原生币地址 | 项目 `ZERO_ADDRESS`，即 `0x0000000000000000000000000000000000000000` | 只用于前端外部表示 |
| 区块浏览器 | `https://robinhoodchain.blockscout.com` | 用户提供、官方文档一致 |
| 正式区块时间 | `expectedBlockTimeMs: 100` | 2026-08-06 抽样 1,000/10,000 块为 97/99.6 ms |
| EIP-1559 | 支持 | 最新区块存在 `baseFeePerGas`，两个节点支持 `eth_feeHistory` |
| GeckoTerminal network | `robinhood` | 当前页面/API-ID 已存在 |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | EIP-55、双 RPC runtime 一致 |
| `feeConfigVersion` | 新链首版使用 `"1"` | 后续 Gas 语义变更时递增 |

`100 ms` 是当前链上区间测量值；实施时应在固定区块范围再采样一次并保存脚本结果，
不得仅引用营销材料。

### 2.2 常用代币和默认币对

| 用途 | 地址 | 链上 metadata | 来源与状态 |
| --- | --- | --- | --- |
| ETH | `ZERO_ADDRESS` | Ether / ETH / 18 | 原生币，仅前端表示 |
| WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | WETH / WETH / 18 | Robinhood 官方合约页；双 RPC runtime 一致 |
| USDG | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | Global Dollar / USDG / 6 | Robinhood 官方合约页；双 RPC runtime 一致 |

Token Profile 固定按 `ETH → WETH → USDG` 顺序展示，默认输入币为 ETH，默认输出币为
USDG。`defaultTokenOutAddress` 必须精确等于上表 USDG 地址。

WETH 和 USDG 都不是不可升级的普通 ERC-20：

- WETH 是 `TransparentUpgradeableProxy`，当前 implementation 为
  `0xC6B81b429797E0f555440b70cD99e032D7AE947e`，当前 admin 为
  `0xa3Acd31AFb851B4eB9DAD00F5204c01D924267dF`；已只读确认 WETH9
  `deposit()` / `withdraw(uint256)` 兼容。
- USDG 是 `ERC1967Proxy`，当前 implementation 为
  `0x68184C449E1a8f34fA18d289737129FD27B66f8F`。

实施时需要把 proxy、implementation runtime hash 和 metadata 写入候选验证快照；每次
构建前不必联网，但主网只读验收必须检测 implementation 漂移。Proxy 可升级性是持续
残余风险，不能因为 symbol 相同而忽略。

### 2.3 RouteFi

| 参数 | 地址/值 | 状态 |
| --- | --- | --- |
| QuoteEngineV2 | `0xB36F785dbe03EcfBe9C23f5111C9dBE96930de09` | 用户提供；EIP-55、非空 runtime、双 RPC 一致 |
| SwapExecutor | `0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36` | 用户提供；EIP-55、非空 runtime、双 RPC 一致 |
| ERC-20 Approval Spender | 同 SwapExecutor | 用户明确确认 |
| ABI | 与当前 BSC RouteFi Onchain V1 ABI 相同 | 初步 selector/只读调用兼容，实施时固化回归脚本 |
| 默认滑点 | `100 bps` | 用户未另行指定，沿用项目默认 |
| 交易 deadline | `1200 s` | 复用 `EVM_SWAP_TRANSACTION_POLICY`，不重复定义 |
| 未知 venue | 中性回退文案 | 不按地址或猜测映射 DEX |

当前 Blockscout 未验证 QuoteEngineV2 和 SwapExecutor 源码。初核 runtime 指纹为：

| 合约 | runtime bytes | `keccak256(runtime)` |
| --- | ---: | --- |
| QuoteEngineV2 | 13,777 | `0xd563a69a3c5b59704a0bea751563a6c4f76468002ae29c513a19bda7dbf0bdd0` |
| SwapExecutor | 21,730 | `0xb2cdb54674dfe298b5fc7bfdf285c27b77627301d68184143252b8c47422313f` |

两个合约当前 EIP-1967 implementation/admin/beacon 槽均为空，初步不属于标准 Proxy。
这只能证明当前 runtime 和已知 ABI 行为一致，不能替代源码审计或证明合约业务安全。
正式接入前需由用户接受该闭源残余风险，并补齐创建交易、部署者和代码指纹证据。

### 2.4 Uniswap 流动性管理

用户提供的是 Router；当前前端 Liquidity Profile 还需要 Factory 和 V3
NonfungiblePositionManager。按 Uniswap 官方 Robinhood 部署页补齐如下：

| 版本 | 合约 | 地址 | 前端用途 |
| --- | --- | --- | --- |
| V2 | Factory | `0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f` | Pair 创建/读取 |
| V2 | Router02 | `0x89e5DB8B5aA49aA85AC63f691524311AEB649eba` | 添加/移除流动性与授权目标 |
| V3 | Factory | `0x1f7d7550B1b028f7571E69A784071F0205FD2EfA` | Pool 创建/读取 |
| V3 | NonfungiblePositionManager | `0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3` | Position NFT 与授权目标 |
| V3 | SwapRouter02 | `0xCaf681a66D020601342297493863E78C959E5cb2` | 地址核验/RouteFi 参考，不写入当前 LP Adapter 配置 |

已完成的只读关系初核：

- V2 Router `factory()` 返回上表 V2 Factory，`WETH()` 返回 Robinhood WETH。
- V3 Router `positionManager()` 返回上表 PositionManager，`WETH9()` 返回 Robinhood
  WETH。
- PositionManager `factory()` 返回上表 V3 Factory，`WETH9()` 返回 Robinhood WETH。
- 上述合约在两个 RPC 的 runtime 均非空且一致，Blockscout 源码已验证。

V3 fee 按用户给定顺序进入 UI，第一项即默认项：

| fee | UI | tickSpacing |
| ---: | ---: | ---: |
| `100` | `0.01%` | `1` |
| `500` | `0.05%` | `10` |
| `3000` | `0.3%` | `60` |
| `10000` | `1%` | `200` |

四个 tick spacing 已通过 V3 Factory `feeAmountTickSpacing(uint24)` 只读确认。
`estimateContractGasBeforeSubmit` 计划设为 `true`。

### 2.5 RPC

生产顺序计划如下：

1. 用户提供的 QuickNode HTTPS，作为 primary。
2. `https://rpc.mainnet.chain.robinhood.com`，作为独立来源 fallback。
3. 用户提供的同一 QuickNode WSS，作为启用的 WSS endpoint。

为避免在计划和 Git 历史中重复凭证式路径，本文不再次展开 QuickNode URL 的末段；
实施时使用用户已提供的完整 HTTP/WSS URL，通过 `pnpm rpc:add` 生成稳定 endpoint ID。
该 URL 会进入静态前端并可被浏览器看到。用户已明确接受该事实并使用域名限制；域名限制
只能降低滥用，不能把 URL 变成秘密。

2026-08-06 初核结果：

| 能力 | 官方 HTTP | QuickNode HTTP | QuickNode WSS |
| --- | --- | --- | --- |
| Chain ID `4663` | 通过 | 通过 | 通过 |
| JSON-RPC Batch | 通过 | 通过 | 不适用 |
| 浏览器 CORS | `*` | `https://lvswap.app` | WebSocket 握手通过 |
| `eth_feeHistory` | 通过 | 通过 | 不适用 |
| `eth_subscribe(newHeads)` | 不适用 | 不适用 | 通过 |
| 核心地址 runtime 一致 | 通过 | 通过 | 不作为代码双源 |

RPC JSON 使用 `probeIntervalMs: 100`，并保持 quick selection 最多探测前两个不同来源。
WSS 以 `disabled: false` 录入并复用现有通用读取客户端，不新增 Robinhood 专属订阅；
`wss://feed.mainnet.chain.robinhood.com` 或普通节点 WSS 不能当成合约可读取的
Sequencer Uptime Feed，本方案也不会把它们传入 Handler。

### 2.6 图片

| 资产 | 用户提供源 | 初核 | 本地目标 |
| --- | --- | --- | --- |
| 链图/浏览器图 | `https://lvswap.app/assets/robinhood.c91a0616.png` | 真 PNG，250×250，4,402 bytes，SHA-256 与文件名一致 | `public/assets/chains/robinhood.png` |
| USDG | `https://lvswap.app/assets/usdg.a092a414.png` | 响应名/Content-Type 称 PNG，但真实字节是 WebP lossless，250×250，11,726 bytes，SHA-256 与文件名一致 | `public/assets/tokens/4663/usdg.webp` |

运行时不使用远程热链。实施时下载、按真实格式命名并通过
`pnpm run check:static-assets`。ETH/WETH 继续复用现有
`/assets/shared/ethereum.png` 和 `/assets/shared/weth.png`，链图和 explorer icon
均引用同一份本地 Robinhood 图片。

## 3. 预言机调研与选型

### 3.1 主方案：Chainlink Standard ETH/USD

Robinhood 官方文档指定 Chainlink 作为链上价格源。Chainlink 当前
Robinhood Mainnet Data Feed Directory 给出的 ETH/USD 配置为：

| 参数 | 值 |
| --- | --- |
| Standard Proxy | `0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9` |
| SVR Proxy | `0x5058aDee53b04e374d8bEDbAD634Bc4778F50b22` |
| 当前 Aggregator | `0x6091E64eb7138EEF066a80FD3A0d7427B91f2721` |
| decimals | `8` |
| heartbeat | `86,400 s` |
| deviation threshold | `0.5%` |
| feed category | Low Market Pricing Risk |

计划使用 Standard Proxy，不使用 SVR Proxy：

- 当前 Handler 只需要同步 `latestRoundData()` 和 decimals，不需要 OEV/SVR 流程。
- Standard/SVR 当前指向同一 Aggregator，不构成独立数据源冗余。
- Standard Proxy 已在两个 RPC 返回一致非空 runtime，`description()` 为
  `ETH / USD`、`decimals()` 为 `8`，最新答案为正且时间有效。
- `MAX_ORACLE_STALE_SECONDS` 先严格使用官方 heartbeat `86,400`。如果固定区块回放
  证明更新延迟需要缓冲，必须单独审核阈值，不能静默放宽。

### 3.2 备选方案评估

| 方案 | Robinhood 当前状态 | 与现有 Handler 的兼容性 | 本计划结论 |
| --- | --- | --- | --- |
| API3 | API3 Market 已提供 Robinhood/ETH feeds | ReaderProxy 可实现 Chainlink `AggregatorV2V3Interface` 的最新值/时间读取，但需选择 communal 或 dApp-specific/OEV proxy，并重新验证 heartbeat、round 语义和地址 | 可作为后续价格备援研究；本次不采用 |
| Pyth Core | 官方 EVM Core 部署列表当前没有 Robinhood | Pull Oracle 需要更新 payload/fee，不能直接用于当前只读 Handler | 不采用 |
| Pyth Pro | Robinhood 有官方 EVM verifier proxy `0xACeA761c27A909d4D3895128EBe6370FDE2dF481`，双 RPC runtime 一致；当前 implementation 为 `0xD8f4A467AbeC64Bc944eee1325B9007879B6555b` | 需要订阅 WebSocket、把签名价格随交易传入并支付验证费；会改变 Handler ABI 和无后端边界 | 不作为本次替代 |
| Chainlink Data Streams | Robinhood 官方支持 | Pull report + Verifier 模式，需要 offchain report；不是当前同步 view feed | 不作为本次 Handler Oracle |
| RedStone | 未找到官方 Robinhood ETH/USD Push Feed 地址 | 无可固定、可双 RPC 验证的 Aggregator 地址 | 不采用、不猜地址 |

综合可靠性、官方支持和改动面，价格源选择 Chainlink Standard ETH/USD；API3 保留为
未来独立方案，不把两个接口未经审计地混合成“自动切换 Oracle”。

### 3.3 显式无 Sequencer 检查模式

截至本文日期：

- Robinhood 官方 Oracle 页面建议使用 Chainlink 并进行 sequencer 检查；
- Chainlink 当前 L2 Sequencer Uptime Feed 支持列表没有 Robinhood Chain；
- Chainlink Robinhood price feed directory 也没有可作为 uptime proxy 的条目；
- 普通 RPC WSS 或 Arbitrum sequencer transaction feed 只能供链下客户端接收消息，
  不能由 Handler 合约读取 `answer/startedAt`。

用户已明确决定不等待该 Feed，Robinhood Handler 按以下方式实现：

1. 直接使用 3.1 节已验证的 Chainlink Standard ETH/USD Proxy。
2. `_isSequencerReady()` 使用与 Ethereum Handler 对称的显式 `pure true` 分支，并在
   源码、README 和测试中标明这是用户批准的 Robinhood L2 例外；不得定义或调用
   Robinhood Sequencer Feed 占位地址。
3. `SEQUENCER_UNAVAILABLE` 枚举只为保持共享 ABI 兼容，在 Robinhood 分支中不可达；
   不改变既有前端解码 schema。
4. Oracle 仍必须拒绝非正答案、零 round、未来时间、未完成 round、decimals 不为 `8`
   及 `updatedAt` 超过 `86,400 s` 的结果。
5. `POOL_SPOT` 与 `QUOTE_ESTIMATE` 继续只用于前端展示；禁止参与用户交易的 `minOut`、
   授权、calldata、借贷、清算或其他安全关键结算。
6. 不接受零地址、EOA、自建/第三方固定返回正常的 Router、其他链 Uptime Feed、
   普通 WSS URL 或状态页作为替代。

已知残余风险是：当 Robinhood Sequencer 停机或刚恢复时，只要最后一轮 ETH/USD 尚未
超过 86,400 秒，Handler 无法单独识别该状态，可能继续返回一份仍在 heartbeat 内但不
代表当前可执行市场的展示价格。RouteFi 的固定路线报价、`minOut`、最终
`eth_estimateGas` 和交易提交保持独立；Handler 失败或价格不可用不得阻断它们。

## 4. 前端接入方案

### 4.1 最小描述与原子启用

最终启用提交才同时完成：

- `src/config/evm-chains.ts`：加入 `4663/robinhood/Robinhood Chain` 和本地链图。
- `src/ecosystems/evm/config/chains.ts`：加入原生币、100 ms、explorer、WETH、
  Multicall3 和 Gecko network。
- `src/ecosystems/evm/config/registrations/robinhood.ts`：新增 Typed Registration。
- `src/ecosystems/evm/config/chain-registry.ts`：按 `4663` 动态 import。
- `src/ecosystems/evm/config/rpc-nodes.json`：加入同一链的生产 RPC。

上述文件必须原子加入。因为 descriptor 会直接生成可选择网络，不创建禁用
Registration、隐藏链开关或“已接入但不可选”的临时状态。

Registration 计划能力：

```text
routeFi: true
handler: internal-anchor
poolDetection: false
internalPools: []
marketFallback: highest-volume
riskDetection: true
kline: true
currentPrice: true
```

selection loader 复用现有语义化
`ROUTEFI_ONLY_SELECTION_CAPABILITY`；不复制 BSC 的
`BSC_SELECTION_CAPABILITY`、内盘探测或 strict-pair 逻辑。

### 4.2 Profile

新增以下链级文件：

```text
src/ecosystems/evm/config/profiles/robinhood/
  gas.ts
  handler.ts
  liquidity.ts
  routefi.ts
  tokens.ts
```

约束：

- `gas.ts` 首版使用 `presets: []`，只显示钱包/RPC 实时默认 Gas，不复制其他链固定
  gwei 档位。
- `tokens.ts` 只包含 ETH、WETH、USDG，默认输出 USDG。
- `routefi.ts` 只保存本链 QuoteEngine、SwapExecutor、默认滑点、默认 deadline 和经
  实测确认的 venue metadata；ABI 继续复用共享实现。
- `handler.ts` 只有用户部署并通过验收后才创建生产 Profile；不得写零地址或临时地址。
- `liquidity.ts` 使用两个共享 Adapter，V2 写 Factory/Router，V3 写
  Factory/PositionManager/fee tiers。

### 4.3 风险与行情

- GoPlus `supported_chains` 当前包含 `Robinhood / 4663`，因此保留
  `riskDetection: true`。
- Honeypot.is 当前项目只支持 `1/56/8453`；Robinhood 风险弹窗应自然显示 GoPlus
  结果，不伪造 Honeypot 支持。
- GeckoTerminal network 使用 `robinhood`，沿用当前 K 线、当前价和
  `highest-volume` 市场候补。
- Token Ranking 数据用于展示和导航，不作为 RouteFi、风险或价格安全事实源。

## 5. RouteFi 闭源接入方案

“同 BSC ABI”只表示复用当前共享 RouteFi ABI 和只读验证思路，不表示复制 BSC
legacy Handler、pool detection、independent tax 或链级 Profile。

计划增加 Robinhood 候选验证脚本，至少固定：

1. 两个独立 RPC 的 chain ID、runtime bytes/hash 和非代理槽。
2. Blockscout 创建交易、直接部署地址和部署者；若浏览器无法提供完整证据，记录为
   用户身份担保的残余风险。
3. 当前共享 ABI 所有必需 selector，禁止为 Robinhood 复制一份 ABI。
4. `hashRoute`、Best/Fixed Route 的 Exact Input 和 Exact Output 解码一致性。
5. route hash、tokens、legs、venue/pool/poolId 的结构约束。
6. SwapExecutor 小额 calldata 的 `eth_call`/`eth_estimateGas`；必要时使用固定区块
   state override，只读、不签名、不广播。
7. ERC-20 allowance/readiness/batch/submit 的 spender 始终为本链 SwapExecutor。
8. 运行时 hash 与本文初核指纹漂移时 fail closed。

venue metadata 只能从 Robinhood QuoteEngine 的真实路线样本和可核验协议来源建立。
即使 Uniswap 已进入 Liquidity Profile，也不得据此裁剪 RouteFi 返回的其他 venue；
未知 key 保持中性展示。

## 6. Handler 候选与税检测

### 6.1 复用边界

计划审核通过后新增 `ca/robinhood/`，以 Ethereum 的显式无 Sequencer 分支和
Base/Arbitrum 的 L2 internal-anchor 验证覆盖为基线，不得以
`ca/bsc/Handler.sol` 为模板，也不得先写零地址占位。Robinhood 必改项包括：

- 构造时 chain ID 门禁改为 `4663`；
- WETH 改为 Robinhood WETH；
- Native/USD 改为 Chainlink Standard ETH/USD；
- Oracle decimals 为 `8`，stale 为 `86,400 s`；
- Sequencer 检查采用显式、可测试的 `pure true` 分支，不定义 Feed 地址和 grace
  period，不执行 Uptime Feed 外部调用；
- 验证脚本 RPC、固定区块、地址指纹和错误名全部使用 Robinhood；
- 价格继续使用调用方传入的当前链 QuoteEngine；
- `poolDetection=false`、`routedTax=true`、`independentTax=false`；
- V2/V3 同池严格反向测税和 `POOL_SPOT → QUOTE_ESTIMATE` 回退保持不变。

### 6.2 税样本

用户已确认：

```text
taxSampleWei = 100_000_000_000_000
预充值 = 0.0001 ETH
```

部署前用 state override 验证买入、严格反向卖出、转账三阶段；部署后由用户先部署，
再在明确确认后自行充值精确 `0.0001 ETH`。脚本只读验证余额和模拟，不自动部署、
充值、提款、签名或广播。

### 6.3 部署和启用

候选 deployment 文件初始允许：

```json
{
  "schemaVersion": 1,
  "chainId": 4663,
  "handlerAddress": null
}
```

用户部署后必须提供完整 Handler 地址和交易哈希，再核对：

- receipt、直接创建交易、creation input 和本地 source/bytecode 指纹；
- immutable owner、runtime、EIP-170、非代理槽；
- 双 RPC 一致性、Oracle stale/round/decimals、显式无 Sequencer 分支、RouteFi
  调用方门禁；
- funded 样本、三阶段真实余额只读模拟和提款权限。

通过后才把同一地址独立写入前端 Handler Profile。

## 7. Token List 与代币榜单

前端现有静态数据客户端已按 chain ID 通用加载，不新增 Robinhood 专属请求层。后端按
[`../backend/static-json-data-backend-integration.md`](../backend/static-json-data-backend-integration.md)
扩展 Manifest：

```text
resources.tokenLists["4663"]
resources.tokenRankings["4663"]
```

内容路径固定为：

```text
/data/token-list/4663.<sha256>.json
/data/token-ranking/4663.<sha256>.json
/data/token-icons/4663/<sha256>.<ext>
```

首版交付规则：

- Token List 只记录非零 ERC-20，不能把 ETH 零地址写入远程列表。
- 至少包含经链上 metadata 和 EIP-55 校验的 WETH、USDG；完整列表由后端/运营提供，
  最多 5,000 项。
- 常用代币仍保留在轻量 Token Profile；远程列表不得替代 ETH/WETH/USDG 的首屏默认
  能力。
- Ranking 最多 1,000 项，顺序就是榜单顺序；每个地址必须存在于同链 Token List，
  可见 ranking 不得引用隐藏 token。
- 目前未收到榜单条目、顺序、描述和社交链接。不得从 Gecko 热榜自动发布未经审核的
  代币；生产完成定义要求后端提供一份经用户/运营批准的非空榜单。
- 图片先验证真实格式，再上传本项目受控、内容寻址的 CDN；不使用外链。
- 发布只合并 `4663` 两个 entry，保留其他链和其他资源，并使用 ETag `If-Match`
  条件写入。
- `v2Routing` 不是“链上有 Uniswap V2”开关；只有运营为具体子币提供独立 Router/
  母币关系且通过专项契约时才发布，Robinhood 首版不自动生成该字段。

前后端发布应作为同一上线窗口的两个可独立回滚交付：前端启用前先验证真实 CDN
Manifest、JSON、图片、hash、Content-Type、缓存和 CORS。

## 8. 测试、性能和人工验收

### 8.1 自动化和只读主网

新增或扩展测试覆盖：

- descriptor、legacy `AppChain`、Registration、Profile、RPC 和 chain ID 一致；
- 所有地址 EIP-55、非零、双 RPC runtime 一致，Proxy implementation 漂移可检测；
- WETH9、USDG decimals、Multicall3、Chainlink round/stale 和显式无 Sequencer
  分支；
- RouteFi Best/Fixed Route Exact Input/Output、route hash、SwapExecutor simulation；
- V2 Factory/Router/WETH、V3 Factory/PositionManager/fee/tickSpacing；
- 默认币对 ETH/USDG、common tokens 和远程 Token List 不串链；
- GoPlus 支持、Honeypot 不支持、Gecko `robinhood`；
- Token List/Ranking Manifest、EIP-55、可见性和内容 hash；
- BSC legacy/internal pool 代码不进入 Robinhood chunk；
- 首屏禁止提前出现 Robinhood RPC、WETH/USDG、RouteFi、Handler 和 DEX 地址。

候选和最终门禁命令计划包括：

```bash
pnpm run validate:handler:robinhood:price:candidate
pnpm run validate:handler:robinhood:security:candidate
pnpm run validate:handler:robinhood:security
pnpm run validate:handler:robinhood:funded
pnpm run validate:handler:robinhood
pnpm run test:handler:robinhood-withdraw
pnpm run check:rpc-config
pnpm run lint
pnpm run test:unit
pnpm run check:i18n
pnpm run build
pnpm run report:bundle
pnpm run check:full
```

### 8.2 Chrome 验收

使用真实站点 Origin 和钱包完成：

- 网络图标、名称、`wallet_addEthereumChain`、切链和 explorer 跳转；
- ETH/USDG 默认币对、WETH/ETH wrap、余额和图标；
- Token List、搜索、榜单、详情、风险和 K 线；
- Exact Input/Output 报价、venue/pool 展示、授权目标和拒签；
- V2 添加/移除、V3 mint/increase/decrease/collect/burn；
- QuickNode primary、官方 RPC fallback、WSS 状态；
- BSC/Base/Robinhood 往返后的 quote、allowance、Gas、position、缓存和 pending action
  隔离；
- 控制台无应用 error/warning，移动端无横向溢出。

### 8.3 性能

- 增加未授权/已授权 Robinhood 冷启动，以及 BSC→Robinhood、Robinhood→BSC 热切链。
- 保存改动前后 Bundle 报告和每场景至少 3 次 Fast 4G 中位数。
- 链级 Profile、RouteFi ABI/submit、Handler、Liquidity Adapter、Token Ranking 保持
  现有延迟加载边界。
- 100 ms 出块不能直接变成 100 ms UI 高频轮询；报价、余额和页面节流继续使用现有
  业务策略，只有 RPC 新鲜度使用链级区块时间。

### 8.4 真实写入

最终代码完成后另建
`docs/manual-verification/robinhood-mainnet.md`，覆盖小额双向 Swap、授权 spender、
V2/V3 完整生命周期、交易历史、浏览器链接、失败路径和 RPC fallback。

每次授权、Swap、Liquidity、Handler 部署/充值/提款前仍需展示完整链、目标地址、
资产、数量和最大费用，并取得用户当次明确确认。

## 9. 分阶段实施与提交

### 阶段 A：候选前证据

- 固化地址、runtime、Proxy、RPC、Uniswap 和 RouteFi 只读验证脚本。
- 完成 Token List/Ranking 联调 payload 与图片候选。
- 固化 Chainlink ETH/USD round、decimals、heartbeat 和双 RPC 回放证据。
- 记录用户批准的显式无 Sequencer 检查决定；不创建 Uptime Feed 占位地址，不修改
  生产 descriptor/Registry。

### 阶段 B：Handler

- 计划审核通过后创建 `ca/robinhood` 候选、常量、验证脚本和未部署 deployment
  记录。
- 完成 candidate price/security/state-override 门禁和安全审查。
- 用户自行部署并提供地址/交易；完成部署后只读验收。
- 用户明确确认后自行充值 `0.0001 ETH`；完成 funded 验收。

### 阶段 C：原子前端启用

- 同一提交加入 descriptor、Registry、Profile、RPC、本地图片、测试和首屏门禁。
- 后端先发布并验证 `4663` Token List/Ranking，前端再执行真实 CDN 联调。
- 运行完整自动化、Bundle 和 Chrome 验收。

### 阶段 D：人工小额验收

- 建立独立人工清单。
- 用户完成真实钱包小额 Swap 和 Liquidity。
- 验收通过后更新 `project-status.md`，删除本计划并把稳定事实归入长期文档。

建议按以下边界提交，避免候选、部署事实和生产启用混在一起：

1. `feat(handler): add Robinhood candidate and read-only gates`
2. `test(handler): record verified Robinhood deployment`
3. `feat(evm): enable Robinhood Chain profiles and rpc`
4. `docs: add Robinhood mainnet manual verification`
5. `docs: record Robinhood production acceptance`

## 10. 预计文件范围

候选前证据：

```text
scripts/**robinhood**
tests/**robinhood**
docs/audits/robinhood-handler-predeploy-audit.md
```

Handler 候选阶段：

```text
ca/robinhood/**
package.json
```

最终启用阶段：

```text
public/assets/chains/robinhood.png
public/assets/tokens/4663/usdg.webp
src/config/evm-chains.ts
src/ecosystems/evm/assets/asset-manifest.ts
src/ecosystems/evm/config/chain-addresses.ts
src/ecosystems/evm/config/chains.ts
src/ecosystems/evm/config/chain-registry.ts
src/ecosystems/evm/config/registrations/robinhood.ts
src/ecosystems/evm/config/profiles/robinhood/**
src/ecosystems/evm/config/rpc-nodes.json
scripts/assert-first-screen-runtime-boundary.mjs
scripts/measure-first-screen.mjs
tests/unit/**
tests/e2e/**
docs/project-status.md
docs/manual-verification/robinhood-mainnet.md
```

不计划新增框架、状态库、请求库、RouteFi ABI 副本、单链页面或 V2/V3 Adapter 副本。

## 11. 审核时需要确认的事项

用户审核本计划时，建议逐项确认：

- [ ] 接受链 key 使用 `robinhood`、UI 名称使用 `Robinhood Chain`。
- [ ] 接受 Chainlink Standard ETH/USD 作为主价格源，不使用 SVR。
- [x] 接受 Robinhood Handler 显式不使用 Sequencer Uptime Feed，直接读取
  Chainlink Standard ETH/USD，并接受 Sequencer 停机/恢复状态无法由 Handler 单独
  判断的残余风险。
- [ ] 接受闭源 RouteFi 以用户身份担保 + 创建交易 + 双 RPC runtime/codehash +
  ABI/只读行为门禁接入，并知悉无法替代源码审计。
- [ ] 接受 WETH/USDG 为可升级 Proxy，并启用 implementation 漂移门禁。
- [ ] 接受 Gas 首版只显示钱包/RPC 默认值，不复制其他链固定档。
- [ ] 接受 V3 fee 顺序 `0.01% / 0.05% / 0.3% / 1%`，默认 `0.01%`。
- [ ] 接受 QuickNode URL 会出现在静态前端，域名限制不是秘密存储。
- [ ] 提供或确认生产 Token List 的完整代币集合。
- [ ] 提供或确认生产榜单的非空条目、顺序、文案和社交链接。

Sequencer Uptime Feed 已按用户决定从阻塞项移除。当前进入生产启用前仍需完成
Handler 候选审查、用户部署、部署后验收、Token List 全量内容和非空榜单内容；这些
属于后续实施/运营交付，不应在本计划阶段编造。

## 12. 完成定义与回滚

接入完成必须同时满足：

- 所有核心地址有 EIP-55、来源、双 RPC runtime 和 Proxy/非 Proxy 证据；
- RouteFi 闭源残余风险已被用户接受，ABI、Exact Input/Output 和 Swap 模拟通过；
- Chainlink ETH/USD 通过固定区块回放，显式无 Sequencer 分支通过源码、bytecode 和
  行为测试，且不存在 Uptime Feed 占位地址或外部调用；
- Handler 已由用户部署、充值精确 `0.0001 ETH` 并通过 funded 门禁；
- Uniswap V2/V3 读取、估算和真实小额生命周期通过；
- `4663` Token List 与非空 Ranking 已由真实 CDN 原子发布；
- 前端 Registry 原子启用，无隐藏链、零地址 Handler 或远程热链；
- 自动化、性能、Chrome、真实钱包人工验收及文档全部完成。

回滚优先顺序：

1. 前端回退包含 `4663` descriptor/Registry/Profile/RPC 的原子启用提交；
2. 后端只把 Manifest 的 `tokenLists["4663"]`/`tokenRankings["4663"]` 指向已验证
   历史对象或移出可达 Manifest，不覆盖其他链；
3. 不销毁、不升级、不提款用户已部署 Handler；其资产处理只能由 owner 在单独确认后
   使用受保护提款脚本；
4. 保留候选、部署、runtime 指纹和审计证据用于追溯。

## 13. 主要来源

- [Robinhood Chain：Connecting](https://docs.robinhood.com/chain/connecting/)
- [Robinhood Chain：Contract Addresses](https://docs.robinhood.com/chain/contracts/)
- [Robinhood Chain：Oracles and Price Feeds](https://docs.robinhood.com/chain/oracles-and-price-feeds/)
- [Robinhood Blockscout：QuoteEngineV2](https://robinhoodchain.blockscout.com/address/0xB36F785dbe03EcfBe9C23f5111C9dBE96930de09)
- [Robinhood Blockscout：SwapExecutor](https://robinhoodchain.blockscout.com/address/0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36)
- [Robinhood Blockscout：WETH](https://robinhoodchain.blockscout.com/address/0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73)
- [Robinhood Blockscout：USDG](https://robinhoodchain.blockscout.com/address/0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168)
- [Chainlink：Robinhood Price Feed Addresses](https://docs.chain.link/data-feeds/price-feeds/addresses?network=robinhood)
- [Chainlink：Robinhood Mainnet Feed Directory JSON](https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json)
- [Chainlink：L2 Sequencer Uptime Feeds](https://docs.chain.link/data-feeds/l2-sequencer-feeds)
- [Uniswap V2 Deployments](https://developers.uniswap.org/docs/protocols/v2/deployments)
- [Uniswap V3 Robinhood Chain Deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments)
- [API3：Contract Integration](https://docs.api3.org/dapps/integration/contract-integration.html)
- [API3 Market：Robinhood](https://market.api3.org/robinhood)
- [Pyth Core：EVM Contract Addresses](https://docs.pyth.network/price-feeds/core/contract-addresses/evm)
- [Pyth Pro：Contract Addresses](https://docs.pyth.network/price-feeds/pro/contract-addresses)
- [Pyth Pro：EVM Consumer Integration](https://docs.pyth.network/price-feeds/pro/integrate-as-consumer/evm)
- [GoPlus：Supported Chains API](https://api.gopluslabs.io/api/v1/supported_chains)
- [GeckoTerminal：Robinhood Pools](https://www.geckoterminal.com/robinhood/pools)
