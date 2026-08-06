# Robinhood Chain 主网开发实施方案

更新时间：2026-08-07

状态：待执行；链图和 USDG 图标已完成本地化，业务代码尚未启用 chain ID `4663`

## 1. 目标、范围与执行原则

本方案的目标是：严格按本文顺序完成后，Robinhood Chain 能在 MuskSwap 生产环境中
完成选链、询价、授权、交易、V2/V3 流动性管理、Token List 和代币榜单使用。

最终必须同时具备：

- 钱包可添加、切换并识别 Robinhood Chain；
- Swap 默认币对为 `ETH → USDG`，常用代币顺序为 `ETH → WETH → USDG`；
- RouteFi 可解析并提交 V2、V3、V4 固定路线，ERC-20 仅授权 SwapExecutor；
- ETH/USDG 双向 Exact Input 小额主网交易成功；
- Exact Output 有路线时可交易，无路线时明确返回 `NO_ROUTE`，不伪造路线；
- Handler 提供 internal-anchor 价格和 routed tax；Handler 失败不阻断 RouteFi 交易；
- Liquidity 页面可完成 Uniswap V2/V3 仓位生命周期；不接入 V4 流动性管理；
- 远程 Token List 和代币榜单可加载、缓存、刷新和回退；
- 自动化门禁、Chrome 人工验收、生产打包和线上冒烟全部通过。

通用规则直接遵循：

- [`docs/evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)
- [`docs/project-rules.md`](../project-rules.md)
- [`docs/backend/static-json-data-backend-integration.md`](../backend/static-json-data-backend-integration.md)

本文只保留 Robinhood 的确定参数、文件落点、实施顺序和验收门禁。运行时代码哈希、
部署交易、调用结果等证据在执行时写入
`docs/audits/robinhood-chain-candidate-audit.md`，不再堆入本方案。

两个操作必须由用户逐次明确确认，不能由执行者自行发送：

1. Handler 部署及充值；
2. 主网 approve、Swap、V2/V3 Liquidity 等真实写入交易。

## 2. 锁定参数

### 2.1 网络与刷新

| 参数 | 实施值 |
| --- | --- |
| chain key | `robinhood` |
| UI 名称 | `Robinhood Chain` |
| Chain ID | `4663`，十六进制 `0x1237` |
| 原生币 | Ether / `ETH` / 18 |
| 原生币外部表示 | `0x0000000000000000000000000000000000000000` |
| 区块浏览器 | `https://robinhoodchain.blockscout.com` |
| `expectedBlockTimeMs` | `100` |
| 业务刷新周期 | `max(1_000, floor(expectedBlockTimeMs / 0.3)) = 1_000 ms` |
| 报价展示 freshness | `2_000 ms` |
| GeckoTerminal network | `robinhood` |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` |
| Gas | EIP-1559；首版 `presets: []`，使用钱包/RPC 实时值 |
| `feeConfigVersion` | `"1"` |

`expectedBlockTimeMs` 仍使用真实区块时间参与 RPC 新鲜度和区块容差；只有业务刷新使用
1 秒下限。该下限已由 `deriveChainRefreshIntervalMs()` 和
`tests/unit/chain-refresh-interval.test.ts` 落地，新链接入不得再定义私有轮询公式。

### 2.2 RPC

按以下顺序写入 `src/ecosystems/evm/config/rpc-nodes.json`：

| 顺序 | 类型 | URL | 用途 |
| ---: | --- | --- | --- |
| 1 | HTTPS | `https://practical-rough-shard.robinhood-mainnet.quiknode.pro/baacfabd8027f431404096a704f12a780a95913c/` | 生产 primary |
| 2 | HTTPS | `https://rpc.mainnet.chain.robinhood.com` | 独立来源 fallback |
| 3 | WSS | `wss://practical-rough-shard.robinhood-mainnet.quiknode.pro/baacfabd8027f431404096a704f12a780a95913c/` | 通用 WSS endpoint |

配置约束：

- 使用 `pnpm rpc:add` 生成稳定 endpoint ID，不手写派生 ID；
- `probeIntervalMs: 100`；
- quick selection 最多探测前两个不同来源 HTTP endpoint；
- 官方公共 RPC 有限流，只作为 fallback；
- 用户已确认 QuickNode URL 可进入静态前端，并已配置域名限制；
- WSS 只用于节点订阅，不能冒充链上 Sequencer Uptime Feed。

### 2.3 常用代币与默认币对

| 顺序 | 代币 | 地址 | decimals | 图标 |
| ---: | --- | --- | ---: | --- |
| 1 | ETH | `0x0000000000000000000000000000000000000000` | 18 | `/assets/shared/ethereum.png` |
| 2 | WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | 18 | `/assets/shared/weth.png` |
| 3 | USDG | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | 6 | `/assets/tokens/4663/usdg.webp` |

实施规则：

- 默认输入为 ETH，`defaultTokenOutAddress` 固定为 USDG；
- ETH、WETH、USDG 同时作为 common token 和可能收到的 RouteFi 手续费币；
- `feeToken` 必须按报价真实返回值解析：零地址按 ETH，WETH 18 位，USDG 6 位；
- 远程 Token List 不写入零地址 ETH，原生币由链级 Token Profile 提供。

### 2.4 RouteFi Swap

| 参数 | 实施值 |
| --- | --- |
| QuoteEngineV2 | `0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433` |
| SwapExecutor | `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f` |
| RouteFi ERC-20 spender | 同一个 SwapExecutor |
| 支持协议 | V2 / V3 / Uniswap V4 |
| ABI | 复用当前 BSC RouteFi ABI，不复制 ABI |
| 默认滑点 | `100 bps` |
| deadline | 复用 `EVM_SWAP_TRANSACTION_POLICY`，当前为 `1200 s` |

提交规则：

- 先由 QuoteEngine 询价，再按同一固定 Route 交给 SwapExecutor 提交；
- 不向 V2/V3/V4 Router、PoolManager、Quoter 或 Permit2 发起 RouteFi 用户授权；
- V4 按现有 `protocolType = 4`、`UNISWAP_V4` 和 `adapterData` 解码；
- V4 leg 的 `pool` 可为零地址，真实 poolId 可位于 `adapterData`，不得误判为空路线；
- 只为只读证据确认过的 `UNISWAP_V4` venue key 配置名称和图标，其余 venue 使用中性展示；
- Exact Input 是上线必测能力；
- Exact Output 仅在 QuoteEngine 返回有效路线时启用；`NO_ROUTE` 是合法能力结果，
  不阻塞整条链上线。

### 2.5 Uniswap 依赖与流动性范围

| 范围 | 合约 | 地址 | 前端用途 |
| --- | --- | --- | --- |
| V2 Liquidity | Factory | `0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f` | Pair 创建和读取 |
| V2 Liquidity | Router02 | `0x89e5DB8B5aA49aA85AC63f691524311AEB649eba` | 添加/移除和 LP 授权 |
| V3 Liquidity | Factory | `0x1f7d7550B1b028f7571E69A784071F0205FD2EfA` | Pool 创建和读取 |
| V3 Liquidity | PositionManager | `0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3` | 仓位 NFT 生命周期和授权 |
| RouteFi 依赖 | V3 SwapRouter02 | `0xCaf681a66D020601342297493863E78C959E5cb2` | 只读核验 |
| RouteFi V4 依赖 | PoolManager | `0x8366a39CC670B4001A1121B8F6A443A643e40951` | 只读核验 |
| RouteFi V4 依赖 | Universal Router | `0x8876789976dEcBfCbBbe364623C63652db8C0904` | 只读核验 |
| RouteFi V4 依赖 | Quoter | `0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94` | 只读核验 |
| RouteFi V4 依赖 | Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | 只读核验 |

V3 fee tier 顺序和默认值固定为：

| fee | 展示 | tick spacing | 默认 |
| ---: | ---: | ---: | --- |
| `100` | `0.01%` | `1` | 是 |
| `500` | `0.05%` | `10` | 否 |
| `3000` | `0.3%` | `60` | 否 |
| `10000` | `1%` | `200` | 否 |

Liquidity Profile 设置 `estimateContractGasBeforeSubmit: true`。V4 仅属于 RouteFi Swap
依赖，不新增 V4 Liquidity Adapter、页面、仓位管理或授权。
V2 Router 和 V3 PositionManager 只接收各自 Liquidity 操作所需授权，不改变 RouteFi
Swap 仅授权 SwapExecutor 的规则。

### 2.6 Handler 与预言机

| 参数 | 实施值 |
| --- | --- |
| Handler 架构 | 复用 Base/Ethereum `internal-anchor` |
| 前端 schema | `robinhood-handler-v1-internal-anchor` |
| ETH/USD Oracle | `0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9` |
| Oracle decimals | `8` |
| `maxOracleStaleSeconds` | `86_400` |
| Sequencer 检查 | `disabled-explicit-l2` |
| `sequencerFeed` | `null` |
| `sequencerGracePeriodSeconds` | `null` |
| 测税样本 | `100_000_000_000_000 wei`，即 `0.0001 ETH` |
| 能力 | `priceMode: internal-anchor`、`routedTax: true` |
| 禁用 | `poolDetection: false`、`independentTax: false` |

实现边界：

- Handler 直接读取 Chainlink Standard ETH/USD，不定义或调用 Sequencer Feed；
- 保留正答案、round、`answeredInRound`、时间、decimals 和 stale 校验；
- Handler runtime 不固化 RouteFi 地址；前端按当前 Profile 传入 QuoteEngine/SwapExecutor，
  合约拒绝零地址和无 runtime 的依赖；
- Handler 价格和测税只服务 UI，不参与 `minOut`、授权或交易构造；
- V4 当前价复用现有 quote-estimate 回退；回退失败仍不影响交易；
- routed tax 只接受可安全反转的 V2/V3 单池逐腿路线；
- V4、Custom Router、Native Bridge 和未知路线的税检测返回
  `unavailable/failed`，不得构造反向路线；
- Handler 或税检测失败不能阻断 RouteFi 报价和提交；
- 前端 Handler 地址只能写入用户实际部署并验收通过的地址，禁止零地址或占位地址。

### 2.7 本地图片与远程静态数据

已完成的本地资源：

| 用途 | 本地文件 | 规格 |
| --- | --- | --- |
| 链图和浏览器图 | `public/assets/chains/robinhood.webp` | WebP，72×72，1,256 bytes |
| USDG | `public/assets/tokens/4663/usdg.webp` | WebP，96×96，4,480 bytes |

首版远程数据固定采用最小可交易集合，不等待额外运营数据：

- Token List：WETH、USDG；两项 `visible: true`，地址使用完整 EIP-55；
- Token Ranking：USDG 第一、WETH 第二；`status: launched`、`visible: true`、
  `isInternal: false`，不填写未经提供的社交链接；
- Token List/Ranking 名称与首版榜单描述分别使用 `Global Dollar`、`Wrapped Ether`，
  不增加营销文案；
- 榜单地址必须同时存在于 Token List；
- WETH 和 USDG 图标按静态数据契约发布为
  `/data/token-icons/4663/<sha256>.webp`；
- Manifest 同时新增 `resources.tokenLists["4663"]` 和
  `resources.tokenRankings["4663"]`，内容、hash、version、revision 原子发布。

后续增加其他代币属于运营更新，不阻塞首版上线。

## 3. 实施顺序

各阶段必须顺序执行；前一阶段的退出条件未满足时，不进入下一阶段。

### 阶段 1：固化候选验证

新增：

- `scripts/validate-robinhood-candidate.mjs`
- `docs/audits/robinhood-chain-candidate-audit.md`
- `package.json` 中的 `validate:robinhood:candidate`

脚本必须完成：

1. 两个 HTTP RPC 和 WSS 的 chain ID、CORS/握手、Batch、`eth_feeHistory` 检查；
2. 本文全部地址的 EIP-55、非空 runtime、双 RPC runtime 一致性检查；
3. WETH/USDG metadata，V2/V3 Router/Factory/WETH 关系，V4 合约关系检查；
4. Chainlink feed decimals、latest round、heartbeat/stale 和正价格检查；
5. 固定区块窗口的区块时间采样；
6. RouteFi ETH↔USDG、WETH↔USDG 双向只读询价、固定路线 hash 和 feeToken 解析；
7. 至少固化一条 V4 Exact Input 路线和一条非 common token 的 Handler 验证候选；
8. Exact Output 有路线则验证，无路线则记录 `NO_ROUTE`，不视为失败。

退出条件：脚本零退出，审计文档记录验证时间、区块号、RPC 来源、runtime hash 和
只读调用结果；任何地址或 runtime 不一致立即停止接入。

### 阶段 2：创建、部署并验收 Handler

按 `ca/base` 当前生产结构创建：

```text
ca/robinhood/
  Handler.sol
  README.md
  .env.example
  .gitignore
  remix.config.json
  artifacts/
  deployments/robinhood-mainnet.json
  scripts/
  test/
```

只复制当前生产必需源码、脚本和测试；不复制 `.env`、历史部署记录或 prototype。

同时在 `package.json` 增加：

- `validate:handler:robinhood:price:candidate`
- `validate:handler:robinhood:security:candidate`
- `validate:handler:robinhood:security`
- `validate:handler:robinhood:funded`
- `validate:handler:robinhood`
- `test:handler:robinhood-withdraw`
- `withdraw:handler:robinhood`

执行步骤：

1. 写入 2.6 的 Oracle、stale、样本和显式无 Sequencer 分支；
2. 保持 Base/Ethereum 的 owner、非代理、提款和 fail-closed 安全边界；
3. 运行编译、价格、测税、权限、提款和候选验证；
4. 向用户展示链、完整部署者地址、预估 Gas 和最大费用，获得确认后部署；
5. 将真实地址、部署交易和代码指纹写入
   `ca/robinhood/deployments/robinhood-mainnet.json`；
6. 向用户展示 Handler 地址、充值 `0.0001 ETH` 和最大费用，获得确认后充值；
7. 运行部署后 `security`、`funded`、price、V2/V3 routed-tax 验证。

退出条件：Handler checksum、runtime、owner、非代理、Oracle、无 Sequencer 分支、
价格、税检测、提款保护全部通过，且余额不低于测税样本。未通过前不得开放链入口。

### 阶段 3：发布 Token List 和代币榜单

按 2.7 创建 WETH/USDG 内容快照和图标，先上传内容寻址文件，再原子更新 Manifest。

发布后检查：

- JSON schema、chain ID、EIP-55、decimals、去重和 ranking/list 引用关系；
- URL、文件 hash、`Content-Type`、CORS、ETag 和缓存头；
- 冷缓存加载、相同 hash 不重下内容、手动刷新和 last-known-good 回退；
- 真实生产 CDN 的 `resources.tokenLists["4663"]` 与
  `resources.tokenRankings["4663"]` 均非空。

退出条件：生产 Manifest 和两个资源可由浏览器跨域读取并通过前端 parser。

### 阶段 4：原子启用前端链配置

只有阶段 2、3 通过后，才在同一个实施提交中完成以下改动：

| 文件 | 实施内容 |
| --- | --- |
| `src/config/evm-chains.ts` | 新增 Robinhood descriptor、名称和链图 |
| `src/ecosystems/evm/config/chains.ts` | 新增兼容 `AppChain`、explorer、wrapped native 和 `expectedBlockTimeMs: 100` |
| `src/ecosystems/evm/config/chain-addresses.ts` | 新增跨模块共用的 WETH、USDG 地址 |
| `src/ecosystems/evm/config/rpc-nodes.json` | 按 2.2 新增三个 endpoint |
| `src/ecosystems/evm/config/profiles/robinhood/tokens.ts` | ETH/WETH/USDG，默认输出 USDG |
| `src/ecosystems/evm/config/profiles/robinhood/gas.ts` | `presets: []` |
| `src/ecosystems/evm/config/profiles/robinhood/routefi.ts` | QuoteEngine、SwapExecutor、滑点和 deadline |
| `src/ecosystems/evm/config/profiles/robinhood/handler.ts` | 写入已部署 Handler 和 `0.0001 ETH` 样本 |
| `src/ecosystems/evm/config/profiles/robinhood/liquidity.ts` | Uniswap V2/V3 和四档 V3 fee |
| `src/ecosystems/evm/config/registrations/robinhood.ts` | 注册 core、动态 Profile 和共享能力 loader |
| `src/ecosystems/evm/config/chain-registry.ts` | 动态导入 Robinhood registration |
| `src/ecosystems/evm/domains/wallet/wallet-network.ts` | 为无法提供名称的钱包补充 chain ID `4663` 回退名 |
| `src/ecosystems/evm/assets/asset-manifest.ts` | 登记 Robinhood 链图和 explorer 图 |
| `src/ecosystems/evm/assets/token-asset-manifest.ts` | 登记 USDG，ETH/WETH 继续复用 shared 图标 |
| `scripts/assert-static-image-budget.mjs` | 删除两个图片的预接入白名单 |
| 首屏边界脚本和测试 | 登记 Robinhood profile chunk，不扩大公共首屏闭包 |

Registration 固定使用：

```ts
capabilities: {
  routeFi: true,
  handler: 'internal-anchor',
  poolDetection: false,
  internalPools: [],
  marketFallback: 'highest-volume',
  riskDetection: true,
  kline: true,
  currentPrice: true,
}
```

并复用 `ROUTEFI_ONLY_SELECTION_CAPABILITY`、共享 RouteFi ABI/V4 decoder、共享
V2/V3 Liquidity Adapter 和现有页面。不得新增 Robinhood 专属页面、状态机、ABI 副本、
Router 授权路径或隐藏链开关。`src/config/networks.ts` 由 descriptor 自动派生，正常情况
不直接修改。

退出条件：descriptor、RPC、Registration、Registry、全部 Profile 和资源引用一次性齐全，
代码中没有 Handler 占位地址，Robinhood 可正常出现在网络选择器。

### 阶段 5：自动化与只读验收

新增或更新：

- `tests/unit/robinhood-candidate-evidence.test.ts`
- `tests/unit/robinhood-profiles.test.ts`
- Registry、feature profile、RPC、asset manifest、RouteFi、Liquidity 相关单测
- `e2e/robinhood-chain.spec.ts`
- `scripts/measure-first-screen.mjs` 的 Robinhood 冷/热链场景

必须覆盖：

- 地址 checksum、chain ID 隔离、默认币对、common token 和 feeToken decimals；
- 唯一 RouteFi spender 等于 SwapExecutor；
- V2/V3/V4 route 解码，尤其 V4 零 `leg.pool` + `adapterData` poolId；
- Exact Input/Output 与 `NO_ROUTE` 策略；
- Handler 无 Sequencer 分支、V4 税不可用但 Swap 不受阻；
- V2/V3 合约地址、fee 顺序、默认 0.01% 和 Gas 预估；
- 100 ms 区块时间对应 1,000 ms 业务刷新；
- Token List、榜单、图片、本地缓存和失败回退；
- 跨链切换后 quote、allowance、Gas、缓存和交易记录不串链。

按顺序执行：

```bash
pnpm run validate:robinhood:candidate
pnpm run validate:handler:robinhood
pnpm run test:handler:robinhood-withdraw
pnpm run check
pnpm run report:bundle
pnpm run check:full
```

退出条件：全部命令零退出，首屏和 bundle 预算无回归，E2E 无跳过的 Robinhood 核心用例。

### 阶段 6：Chrome 与主网小额写入验收

使用 `pnpm dev` 和 Control Chrome 先完成只读验收，再创建
`docs/manual-verification/robinhood-mainnet.md` 记录真实写入。每次写入前都必须向用户
展示完整目标地址、资产、数量、最大费用并获得确认。

验收顺序：

1. 首次进入、添加网络、切链、刷新、错误链提示和 explorer 跳转；
2. 默认 `ETH → USDG`，余额、报价、路由、手续费币和 1 秒刷新；
3. 小额 ETH→USDG Exact Input 成交，确认 ETH 无 approve；
4. 小额 USDG→ETH Exact Input 成交，确认 approve spender 只能是
   `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f`；
5. Exact Output 有路线则双向成交；若 QuoteEngine 返回 `NO_ROUTE`，记录结果和区块号；
6. 使用阶段 1 的非 common token 验证 Handler 展示；V4 税不可用时交易仍可提交；
7. 支持 EIP-5792 的钱包验证 approve + swap batch；不支持则记录钱包能力；
8. WETH/USDG 完成 V2 add/remove；
9. WETH/USDG、默认 `0.01%` 完成 V3 mint/increase/decrease/collect/burn；
10. 验证用户拒签、RPC fallback、Gas 不足和确定性 revert 的恢复行为；
11. 核对 receipt、余额、交易历史、浏览器链接和实际 spender。

退出条件：两笔必测 Exact Input Swap 成功，V2/V3 生命周期成功，其他允许的能力差异有
明确记录，且不存在错误授权、跨链缓存或 Handler 阻断交易。

### 阶段 7：生产发布

1. 更新 `docs/project-status.md`、`docs/project-rules.md`、
   `docs/frontend-reuse-guide.md`，把 Robinhood 从计划状态改为已上线；
2. 再次执行 `pnpm run check:full`；
3. 执行 `pnpm run package:zip` 生成已验证生产包；
4. 部署到域名根路径 `/`，保持 `/swap`、`/liquidity`、`/transactions` SPA fallback；
5. 使用无缓存/无历史偏好的 Chrome 访问生产站，复核选链、默认币对、真实报价、
   Token List、榜单、图标、RPC fallback 和 explorer；
6. 保存发布版本、Manifest revision 和回滚点。

退出条件：生产站可完成 Robinhood 询价和交易准备，主网人工验收记录完整，监控中没有
持续 RPC、静态数据、报价或资源加载错误。

## 4. 完成门禁

以下项目全部勾选后，Robinhood Chain 才能标记为“生产可交易”：

- [ ] 两个 HTTP RPC、WSS、chain ID、Batch、EIP-1559 和 CORS/握手通过；
- [ ] 本文全部地址 checksum 正确、双 RPC runtime 非空且一致；
- [ ] RouteFi V2/V3/V4 Exact Input 只读验证通过，唯一 spender 正确；
- [ ] Handler 已真实部署、充值并通过全部部署后验证；
- [ ] 代码未使用 Sequencer Feed、零地址 Feed 或模拟正常 Router；
- [ ] Token List、Ranking、Manifest 和内容寻址图标已在生产 CDN 发布；
- [ ] descriptor、Registry、Registration、Profile、RPC 和图片已原子启用；
- [ ] `pnpm run check`、`report:bundle`、`check:full` 全部通过；
- [ ] Chrome 只读验收和主网小额写入验收完成；
- [ ] ETH→USDG、USDG→ETH Exact Input 均有成功 receipt；
- [ ] V2/V3 Liquidity 生命周期验证完成；
- [ ] 生产包部署和线上无缓存冒烟通过；
- [ ] 状态文档、人工验收记录和 Git 提交已同步。

## 5. 提交与回滚

实施时按可回滚边界提交：

1. `feat(handler): add Robinhood Handler candidate`
2. `feat(evm): add Robinhood Chain profiles and registration`
3. `test(evm): cover Robinhood Chain integration`
4. `docs(evm): publish Robinhood verification and launch status`

若上线后发现阻断问题：

- 回滚包含 Robinhood descriptor/Registry/Profile/RPC 的原子前端提交，使网络不再可选；
- 静态数据回滚到上一份 Manifest revision；
- 不改动其他已上线链，不删除用户资产或交易历史；
- Handler 资金提款属于独立主网写入，必须再次获得用户明确确认。

## 6. 参数来源

- [Robinhood Chain 网络与 RPC](https://docs.robinhood.com/chain/connecting/)
- [Robinhood Chain WETH 与 USDG](https://docs.robinhood.com/chain/contracts/)
- [Uniswap V2 Deployments](https://developers.uniswap.org/docs/protocols/v2/deployments)
- [Uniswap V3 Robinhood Deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments)
- [Uniswap V4 Deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)
- [Chainlink Robinhood Feed Directory](https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json)
- [Robinhood Chain Blockscout](https://robinhoodchain.blockscout.com)

用户提供的 RouteFi QuoteEngineV2 与 SwapExecutor 为闭源业务合约；实施时按阶段 1 固化
双 RPC runtime、创建关系和 ABI 行为证据，任何漂移均 fail closed。
