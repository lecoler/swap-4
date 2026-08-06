# Robinhood 主网开发实施方案

更新时间：2026-08-07

状态：待执行；链图和 USDG 图标已完成本地化，业务代码尚未启用 chain ID `4663`

## 1. 目标、范围与执行原则

本方案的目标是：严格按本文顺序完成后，Robinhood Chain 能在 MuskSwap 生产环境中
完成选链、询价、授权、交易、V2/V3 流动性管理、Token List 和代币榜单使用。

最终必须同时具备：

- 钱包可添加、切换并识别 Robinhood Chain，但所有前端 UI 统一显示 `Robinhood`；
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

执行角色固定如下：

1. 本仓库执行者只负责代码、候选构建、只读验证、部署参数和发布包，不持有用户私钥，
   不签名、不广播任何主网写入；
2. Handler 部署、充值，以及 approve、Swap、V2/V3 Liquidity 等真实写入，均由用户
   在完整核对链、目标地址、资产、数量和最大费用后自行签名发送；
3. Token List/Ranking 由拥有生产静态数据发布权限的用户或后端发布者执行发布；
4. 前端 ZIP 由拥有生产站部署权限的用户或运维执行部署，本仓库执行者负责部署后验证。

## 2. 锁定参数

### 2.1 网络与刷新

| 参数 | 实施值 |
| --- | --- |
| chain key | `robinhood` |
| 官方网络名称 | `Robinhood Chain` |
| UI 名称 | `Robinhood` |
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

- 先扩展 `pnpm rpc:add`：新增公共链时必须显式传入
  `--probe-interval-ms <正整数>`，由脚本原子创建空链配置并添加首个 endpoint；
  已存在链禁止通过该参数静默修改 `probeIntervalMs`；
- 使用 `pnpm rpc:add` 生成稳定 endpoint ID，不手写派生 ID；
- `probeIntervalMs: 100`；
- quick selection 最多探测前两个不同来源 HTTP endpoint；
- 官方公共 RPC 有限流，只作为 fallback；
- 用户已确认 QuickNode URL 可进入静态前端，并已配置域名限制；
- WSS 只用于节点订阅，不能冒充链上 Sequencer Uptime Feed。

写入顺序固定为：

```powershell
pnpm rpc:add --scope public --chain-id 4663 --probe-interval-ms 100 --transport http --url https://practical-rough-shard.robinhood-mainnet.quiknode.pro/baacfabd8027f431404096a704f12a780a95913c/ --origin https://app.muskswap.club --yes
pnpm rpc:add --scope public --chain-id 4663 --transport http --url https://rpc.mainnet.chain.robinhood.com --origin https://app.muskswap.club --yes
pnpm rpc:add --scope public --chain-id 4663 --transport wss --url wss://practical-rough-shard.robinhood-mainnet.quiknode.pro/baacfabd8027f431404096a704f12a780a95913c/ --yes
pnpm rpc:verify --write
pnpm run check:rpc-config
```

候选验证脚本还必须使用生产 Origin 独立检查两个 HTTP 的 CORS 和 WSS 握手；命令日志、
endpoint ID、sessionStorage 和报告不得输出完整 QuickNode URL。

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

WETH 和 USDG 均为可升级代理。阶段 1 必须在固定区块重新读取 EIP-1967 槽并固化
implementation runtime/hash；只检查代理壳 runtime 不足以发现升级漂移。当前候选值为：

| 合约 | 代理类型 | implementation | admin |
| --- | --- | --- | --- |
| WETH | TransparentUpgradeableProxy | `0xC6B81b429797E0f555440b70cD99e032D7AE947e` | `0xa3Acd31AFb851B4eB9DAD00F5204c01D924267dF` |
| USDG | ERC1967Proxy | `0x68184C449E1a8f34fA18d289737129FD27B66f8F` | 零地址 |

以上 implementation/admin 是执行前候选事实，不是永久配置；候选固定区块与生产发布前
任一槽值或 implementation runtime/hash 发生变化，必须停止接入并重新审核。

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
| 已知 V4 成功交易 | `0xdb8f2c8c8416928e7677ad93fc6180a5d511ad65daad2f0f015066c791524e72` |

提交规则：

- 先由 QuoteEngine 询价，再按同一固定 Route 交给 SwapExecutor 提交；
- 不向 V2/V3/V4 Router、PoolManager、Quoter 或 Permit2 发起 RouteFi 用户授权；
- V4 按现有 `protocolType = 4`、`UNISWAP_V4` 和 `adapterData` 解码；
- V4 leg 的 `pool` 可为零地址，真实 poolId 可位于 `adapterData`，不得误判为空路线；
- 只为只读证据确认过的 `UNISWAP_V4` venue key 配置名称和图标，其余 venue 使用中性展示；
- Exact Input 是上线必测能力；
- Exact Output 仅在 QuoteEngine 返回有效路线时启用；`NO_ROUTE` 是合法能力结果，
  不阻塞整条链上线。

阶段 1 必须重新核对上述成功交易的 receipt、目标 SwapExecutor、calldata、Route hash、
`protocolType = 4` 和 `adapterData`，并对当前 V4 Exact Input 路线完成 SwapExecutor
只读 simulation。阶段 6 必须取得一笔用户签名的小额 V4 Exact Input 成功 receipt。

Robinhood 的链级验收例外固定为：Exact Input 是强制上线门禁；Exact Output 有有效路线
时必须验证并成交，无路线时 UI 明确显示 `NO_ROUTE` 且不得构造交易。该例外在阶段 7
同步写入 `docs/project-rules.md`，覆盖通用清单中“必须取得 Exact Output receipt”的要求。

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
- 已知残余风险：Handler 无法识别 Robinhood Sequencer 停机以及恢复后的宽限期；
  这是用户批准 `disabled-explicit-l2` 的明确边界，不得以 WSS、RPC 或状态页伪装检查；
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

生产静态数据入口固定为 `https://app.muskswap.club/manifest.json`。进入阶段 3 前，用户
必须提供符合后端发布契约的生产发布工具或由后端发布者接手；发布工具必须真实支持
`validate`、`publish --dry-run`、`publish`、`verify` 和 `rollback`。没有生产发布权限
或工具时，阶段 3 立即停止，不得用本地 fixture、手改 Manifest 或前端内置列表冒充完成。

## 3. 实施顺序

各阶段必须顺序执行；前一阶段的退出条件未满足时，不进入下一阶段。

### 阶段 1：固化候选验证

新增：

- `scripts/validate-robinhood-candidate.mjs`
- `scripts/fixtures/robinhood-mainnet-evidence.json`
- `docs/audits/robinhood-chain-candidate-audit.md`
- `package.json` 中的 `validate:robinhood:candidate`

脚本必须完成：

1. 两个 HTTP RPC 和 WSS 的 chain ID、CORS/握手、Batch、`eth_feeHistory` 检查；
2. 本文全部地址的 EIP-55、非空 runtime、双 RPC runtime 一致性检查；
3. WETH/USDG metadata、EIP-1967 implementation/admin/beacon 槽、
   implementation runtime/hash，以及 V2/V3 Router/Factory/WETH 和 V4 合约关系检查；
4. Chainlink feed decimals、latest round、heartbeat/stale 和正价格检查；
5. 固定区块窗口的区块时间采样；
6. RouteFi ETH↔USDG、WETH↔USDG 双向只读询价、固定路线 hash 和 feeToken 解析；
7. 重新验证 2.4 的 V4 成功交易，并至少固化一条当前 V4 Exact Input 路线、
   SwapExecutor simulation 和一条非 common token 的 Handler 验证候选；
8. GoPlus Token Security 对 chain `4663` 的生产 CORS/响应检查；Honeypot 保持不支持，
   不得发起 Robinhood 请求；
9. Exact Output 有路线则验证，无路线则记录 `NO_ROUTE`，不视为失败。

退出条件：脚本零退出；机器可读 evidence 固定区块号/hash、地址、代理槽、runtime hash、
Route/V4 样本和来源，单测直接读取该 evidence；审计文档记录验证时间、RPC 来源和只读
调用结果。任何地址、代理实现或 runtime 不一致立即停止接入。

### 阶段 2：创建、部署并验收 Handler

按 `ca/base` 当前生产结构创建：

```text
ca/robinhood/
  Handler.sol
  README.md
  .env.example
  .gitignore
  remix.config.json
  deployments/robinhood-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-internal-anchor-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

只复制当前生产必需源码、脚本和测试；不复制 `.env`、历史部署记录或 prototype。
Remix/验证脚本生成的 `artifacts/` 只允许保留在本地并由 `.gitignore` 忽略。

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
4. 向用户展示 `Robinhood / 4663`、完整部署者地址、creation bytecode、预估 Gas、
   最大费用和 Remix 编译设置，由用户自行部署并返回完整 Handler 地址和交易哈希；
5. 对用户返回的部署进行 receipt、creation/runtime、owner、EIP-170、EIP-1967
   非代理槽和双 RPC 只读核验，通过后再将真实地址、部署交易和代码指纹写入
   `ca/robinhood/deployments/robinhood-mainnet.json`；
6. 向用户展示完整 Handler 地址、精确充值 `0.0001 ETH` 和最大费用，由用户自行充值
   并返回交易哈希；
7. 核对充值交易的 `to`、`value` 和 receipt 后，运行部署后 `security`、`funded`、
   price、V2/V3 routed-tax 验证。

退出条件：Handler checksum、runtime、owner、非代理、Oracle、无 Sequencer 分支、
价格、税检测、提款保护全部通过，且余额精确等于 `0.0001 ETH`。未通过前不得开放链入口。

### 阶段 3：发布 Token List 和代币榜单

本仓库执行者按 2.7 生成 WETH/USDG 内容快照、WebP 图标、SHA-256 和待发布清单；
拥有生产权限的用户或后端发布者先执行 validate 与 production dry-run，再上传内容寻址
文件并原子更新 Manifest。禁止本仓库执行者猜测凭据或绕过后端发布工具。

发布后检查：

- JSON schema、chain ID、EIP-55、decimals、去重和 ranking/list 引用关系；
- URL、文件 hash、`Content-Type`、CORS、ETag 和缓存头；
- 冷缓存加载、相同 hash 不重下内容、手动刷新和 last-known-good 回退；
- 真实生产 CDN 的 `resources.tokenLists["4663"]` 与
  `resources.tokenRankings["4663"]` 均非空。

退出条件：生产 Manifest 和两个资源可由浏览器跨域读取并通过前端 parser；发布记录
包含真实命令、操作者、时间、Manifest revision/ETag、两个 JSON hash、图标 hash 和
可用回滚版本。

### 阶段 4：原子启用前端链配置

只有阶段 2、3 通过后，才在同一个实施提交中完成以下改动：

| 文件 | 实施内容 |
| --- | --- |
| `scripts/add-rpc-node.mjs`、`scripts/lib/rpc-node-config.mjs` | 支持用显式 `--probe-interval-ms` 原子创建新公共链配置 |
| `tests/unit/rpc-node-config-script.test.mjs` | 覆盖新链创建、重复创建、非法间隔和既有链禁止漂移 |
| `src/config/evm-chains.ts` | 新增 Robinhood descriptor，`name: "Robinhood"` 和链图 |
| `src/ecosystems/evm/config/chains.ts` | 新增 `name: "Robinhood"` 的兼容 `AppChain`、explorer、wrapped native 和 `expectedBlockTimeMs: 100` |
| `src/ecosystems/evm/config/chain-addresses.ts` | 新增跨模块共用的 WETH、USDG 地址 |
| `src/ecosystems/evm/config/rpc-nodes.json` | 按 2.2 新增三个 endpoint |
| `src/ecosystems/evm/config/profiles/robinhood/tokens.ts` | ETH/WETH/USDG，默认输出 USDG |
| `src/ecosystems/evm/config/profiles/robinhood/gas.ts` | `presets: []` |
| `src/ecosystems/evm/config/profiles/robinhood/routefi.ts` | QuoteEngine、SwapExecutor、滑点和 deadline |
| `src/ecosystems/evm/config/profiles/robinhood/handler.ts` | 写入已部署 Handler 和 `0.0001 ETH` 样本 |
| `src/ecosystems/evm/config/profiles/robinhood/liquidity.ts` | Uniswap V2/V3、四档 V3 fee、`sourceUrl` 和 `verifiedAt` |
| `src/ecosystems/evm/config/registrations/robinhood.ts` | 注册 core、动态 Profile 和共享能力 loader |
| `src/ecosystems/evm/config/chain-registry.ts` | 动态导入 Robinhood registration |
| `src/ecosystems/evm/domains/wallet/wallet-network.ts` | chain ID `4663` 的 UI 回退名固定为 `Robinhood` |
| `src/ecosystems/evm/assets/asset-manifest.ts` | 登记 Robinhood 链图和 explorer 图 |
| `src/ecosystems/evm/assets/token-asset-manifest.ts` | 显式新增 `nativeAssets[4663] → ethereum.png`、WETH → `weth.png`、USDG → 本地图标 |
| `scripts/assert-static-image-budget.mjs` | 删除两个图片的预接入白名单 |
| `vite.config.ts` | 新增 `/config/profiles/robinhood/ → evm-profile-robinhood` 手工分包 |
| `scripts/assert-first-screen-runtime-boundary.mjs` | 新增 Robinhood 地址禁止标记和 grouped profile chunk |
| `scripts/measure-first-screen.mjs` | 新增 Robinhood 冷启动及与 BSC 往返热切链场景 |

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
- descriptor、钱包回退名和所有网络选择 UI 只显示 `Robinhood`，不显示
  `Robinhood Chain`；
- 唯一 RouteFi spender 等于 SwapExecutor；
- V2/V3/V4 route 解码，尤其 V4 零 `leg.pool` + `adapterData` poolId；
- 已知 V4 receipt、当前 V4 SwapExecutor simulation、Exact Input/Output 与
  `NO_ROUTE` 链级例外；
- WETH/USDG proxy slot、implementation runtime/hash 与 evidence 一致；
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
展示完整目标地址、资产、数量、最大费用；最终交易始终由用户在钱包中自行确认和签名。

验收顺序：

1. 首次进入、添加网络、切链、刷新、错误链提示和 explorer 跳转；网络选择器、Header、
   钱包回退名统一显示 `Robinhood`；
2. 默认 `ETH → USDG`，余额、报价、路由、手续费币和 1 秒刷新；
3. 小额 ETH→USDG Exact Input 成交，确认 ETH 无 approve；
4. 小额 USDG→ETH Exact Input 成交，确认 approve spender 只能是
   `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f`；
5. Exact Output 有路线则双向成交；若 QuoteEngine 返回 `NO_ROUTE`，记录结果和区块号；
6. 使用阶段 1 的非 common token 验证 Handler 展示；完成一笔小额 V4 Exact Input，
   确认 V4 税不可用时交易仍能取得成功 receipt；
7. 支持 EIP-5792 的钱包验证 approve + swap batch；不支持则记录钱包能力；
8. WETH/USDG 完成 V2 add/remove；
9. WETH/USDG、默认 `0.01%` 完成 V3 mint/increase/decrease/collect/burn；
10. 验证用户拒签、RPC fallback、Gas 不足和确定性 revert 的恢复行为；
11. 核对 receipt、余额、交易历史、浏览器链接和实际 spender。

退出条件：ETH↔USDG 两笔必测 Exact Input 和一笔 V4 Exact Input 均成功，
V2/V3 生命周期成功；其他允许的能力差异有明确记录，且不存在错误授权、跨链缓存或
Handler 阻断交易。

### 阶段 7：生产发布

1. 更新 `docs/project-status.md`、`docs/project-rules.md`、
   `docs/frontend-reuse-guide.md`，把 Robinhood 从计划状态改为已上线，并固化
   `disabled-explicit-l2` 残余风险和 Exact Output `NO_ROUTE` 链级例外；
2. 再次执行 `pnpm run check:full`；
3. 执行 `pnpm run package:zip` 生成已验证生产包；
4. 将 ZIP 路径、SHA-256、构建提交和回滚包交给用户或运维，由其部署到
   `https://app.muskswap.club/` 根路径并保持 `/swap`、`/liquidity`、
   `/transactions` SPA fallback；
5. 用户或运维返回实际发布版本后，使用无缓存/无历史偏好的 Chrome 访问生产站，
   复核 `Robinhood` UI 名称、选链、默认币对、真实报价、
   Token List、榜单、图标、RPC fallback 和 explorer；
6. 保存发布版本、Manifest revision 和回滚点。

退出条件：生产站可完成 Robinhood 询价和交易准备，主网人工验收记录完整，监控中没有
持续 RPC、静态数据、报价或资源加载错误。

## 4. 完成门禁

以下项目全部勾选后，Robinhood 才能标记为“生产可交易”：

- [ ] descriptor、钱包回退和全部可见网络名称统一为 `Robinhood`；
- [ ] `rpc:add` 可原子创建 chain `4663`，三个 endpoint 均由脚本写入并通过复核；
- [ ] 两个 HTTP RPC、WSS、chain ID、Batch、EIP-1559 和 CORS/握手通过；
- [ ] 本文全部地址 checksum 正确、双 RPC runtime 非空且一致；
- [ ] WETH/USDG proxy slot、implementation runtime/hash 与固定 evidence 一致；
- [ ] RouteFi V2/V3/V4 Exact Input、V4 SwapExecutor simulation 通过，唯一 spender 正确；
- [ ] Handler 已由用户真实部署、精确充值 `0.0001 ETH` 并通过全部部署后验证；
- [ ] 代码未使用 Sequencer Feed、零地址 Feed 或模拟正常 Router；
- [ ] 文档明确记录无法识别 Sequencer 停机/恢复宽限期的残余风险；
- [ ] Token List、Ranking、Manifest 和内容寻址图标已在生产 CDN 发布；
- [ ] descriptor、Registry、Registration、Profile、RPC 和图片已原子启用；
- [ ] `pnpm run check`、`report:bundle`、`check:full` 全部通过；
- [ ] Chrome 只读验收和主网小额写入验收完成；
- [ ] ETH→USDG、USDG→ETH Exact Input 均有成功 receipt；
- [ ] 至少一笔 V4 Exact Input 有成功 receipt；
- [ ] Exact Output 有路线时成功；无路线时 `NO_ROUTE` 例外已记录且未构造交易；
- [ ] V2/V3 Liquidity 生命周期验证完成；
- [ ] 生产包部署和线上无缓存冒烟通过；
- [ ] 状态文档、人工验收记录和 Git 提交已同步。

## 5. 提交与回滚

实施时按可回滚边界提交：

1. `fix(rpc): allow verified bootstrap for a new EVM chain`
2. `feat(handler): add Robinhood Handler candidate`
3. `feat(evm): add Robinhood profiles and registration`
4. `test(evm): cover Robinhood integration`
5. `docs(evm): publish Robinhood verification and launch status`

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
- [RouteFi V4 Exact Input 成功交易](https://robinhoodchain.blockscout.com/tx/0xdb8f2c8c8416928e7677ad93fc6180a5d511ad65daad2f0f015066c791524e72)
- [GoPlus Token Security 支持链](https://api.gopluslabs.io/api/v1/supported_chains?name=token_security)

用户提供的 RouteFi QuoteEngineV2 与 SwapExecutor 为闭源业务合约；实施时按阶段 1 固化
双 RPC runtime、创建关系和 ABI 行为证据，任何漂移均 fail closed。
