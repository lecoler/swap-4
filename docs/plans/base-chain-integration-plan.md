# Base 主网接入开发计划

状态：已审查，待执行（Uniswap 地址的 EIP-55 常量形式已于 2026-07-22 获用户确认；代码、RPC 工具和官方资料已于 2026-07-22 完成复核）

创建日期：2026-07-22

目标：在不影响现有 BSC、Solana 功能的前提下，为 EVM Swap 与 Liquidity 增加 Base Mainnet。

## 一、范围与边界

本计划包含：

- 全局网络选择、钱包切链、链级资产、RPC、常用代币与持久化隔离；
- Base RouteFi Onchain V1 询价、固定 Route 提交和 ERC-20 授权；Swap 不按 DEX 或协议类型过滤，完整接受 QuoteEngine 返回且当前 RouteFi ABI 支持的 Route；
- Base Uniswap V2 / V3 流动性查询、添加、移除、V3 仓位与手续费档位；
- Base 专用 Gas 档位；
- 单元测试、E2E、构建门禁、人工主网验收和当前文档更新。

本计划不包含：

- Base Handler 价格、池类型识别和测税；Handler 地址保持未配置，待部署后单独原子接入；
- Base Liquidity 中的 Pancake、FST、Uniswap V4 或其他 DEX；该限制只适用于流动性管理，不限制 Base Swap 使用这些协议或 venue；
- 新后端、SDK、UI 框架或生产密钥管理改造；
- 本计划阶段的真实资金交易。

## 二、用户输入原样记录与预检结论

以下地址保持用户提供的完整字符串，不截断、不改写：

| 用途 | 用户提供值 | 预检结论 |
| --- | --- | --- |
| QuoteEngine | `0xad063692b5BfcB2482008af0736Fc3479622E5c8` | EIP-55 校验通过；Base 链上有非空 runtime code；常用 QuoteEngine 函数 selector 与当前 ABI 一致；公开浏览器暂无验证源码 |
| SwapExecutor / approve spender | `0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3` | EIP-55 校验通过；Base 链上有非空 runtime code；两个固定 Route 交易函数 selector 与当前 ABI 一致；公开浏览器暂无验证源码 |
| WETH | `0x4200000000000000000000000000000000000006` | EIP-55 形式有效；Base 官方 WETH9；链上 metadata 为 WETH / 18 位 |
| USDC | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | EIP-55 校验通过；Circle 官方 Base USDC；链上 metadata 为 USDC / 6 位；为可升级代理合约 |
| EURC | `0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42` | EIP-55 校验通过；Circle 官方 Base EURC；链上 metadata 为 EURC / 6 位；为可升级代理合约 |
| Uniswap V2 Factory | `0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6` | EIP-55 校验通过；与 Uniswap 官方 Base 部署一致；Base 链上有非空 runtime code |
| Uniswap V2 Router02 / approve spender | `0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24` | 地址字节与 Uniswap 官方 Base 部署一致且链上有代码；用户已确认实施常量使用 EIP-55 `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24` |
| Uniswap V3 Factory | `0x33128a8fC17869897dcE68Ed026d694621f6FDfD` | EIP-55 校验通过；与 Uniswap 官方 Base 部署一致；Base 链上有非空 runtime code |
| Uniswap V3 NonfungiblePositionManager / approve spender | `0x03a520b32c04bf3beef7beb72e919cf822ed34f1` | 地址字节与 Uniswap 官方 Base 部署一致且链上有代码；用户已确认实施常量使用 EIP-55 `0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1` |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | EIP-55 校验通过；复用项目现有 canonical Multicall3 常量；Base 链上有非空 runtime code |

参考事实源：

- Base Mainnet：Chain ID `8453`、原生币 ETH、标准 RPC 和网络信息以 [Base 官方连接文档](https://docs.base.org/base-chain/quickstart/connecting-to-base) 为准；
- WETH9 以 [Base 官方合约地址](https://docs.base.org/base-chain/network-information/base-contracts) 为准；
- USDC / EURC 以 Circle 官方 [USDC](https://developers.circle.com/stablecoins/usdc-contract-addresses) 与 [EURC](https://developers.circle.com/stablecoins/eurc-contract-addresses) 地址表为准；
- Uniswap V2 / V3 的 Factory、Router02、NonfungiblePositionManager 与 WETH 映射以官方 [V2 部署](https://developers.uniswap.org/docs/protocols/v2/deployments) 和 [V3 Base 部署](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments) 为准。

安全门禁：QuoteEngine 与 SwapExecutor 虽有 runtime code 且 selector 匹配，但暂无公开验证源码，因此在进入真实钱包验收前必须完成只读报价样本、返回结构解码、固定 Route hash 校验、Gas 估算和小额交易前的显式地址复核。USDC 与 EURC 是可升级代理，后续人工验收需再次核对代理及实现状态。

## 三、项目现状与关键约束

- `docs/project-rules.md` 当前明确限制为 BSC + Solana，并禁止恢复 Base；本次用户请求构成新的明确产品计划。实施首步要把规则改为 BSC + Base + Solana，避免代码和文档双重事实源冲突。
- 项目为 Preact + TypeScript + Vite + viem，继续复用现有链级配置、RouteFi、RPC、Gas、token registry、Liquidity adapter 和钱包切链能力，不引入依赖。
- BSC 继续作为无历史偏好时的默认 EVM 链；新增 Base 不迁移、不覆盖 BSC 的链级 localStorage / IndexedDB / sessionStorage 数据。
- RouteFi 的 common token 继续只来自 `common-tokens.ts`，Base 不建立第二份 base-token 列表。
- Handler 保持链级可选能力。Base 未部署 Handler 时不得持续显示 loading、发 Handler RPC、运行测税或阻断 RouteFi 提交。
- Base 标准完整 L2 block 约 2 秒；RPC 健康排序使用 `expectedBlockTimeMs = 2000`，不把约 200ms 的 Flashblock 预确认当作普通 `latest` block 间隔。
- Base 官方公共 RPC 有限流说明，只作为 fallback；生产优先使用用户提供且已配置白名单的 NodeReal。

## 四、明确的产品与实现决策

### 1. 链与默认币对

- 新增 Base Mainnet：`chainId = 8453`、key `base`、原生币 ETH、wrapped native 为用户提供的 WETH，并复用已验证存在代码的 canonical Multicall3。
- GeckoTerminal network 使用 `base`；交易浏览器使用 Base 官方网络文档给出的 Blockscout。
- Base common token 固定为 ETH、WETH、USDC、EURC；默认币对为 ETH -> USDC。
- 复用仓库已经跟踪的 Base、ETH、WETH、USDC、EURC 图片；实施时仍需运行静态图片预算检查，不重新引入重复资源。

### 2. RouteFi Swap

- 在 `getRouteFiOnchainConfig(8453)` 启用用户提供的 QuoteEngine 与 SwapExecutor。
- SwapExecutor 同时作为 ERC-20 allowance spender；继续复用当前 `final-quote`、approve、EIP-5792 batch、提交跟踪和 RPC failover，不建立 Base 专用交易分支。
- Base Swap 不维护 Uniswap V2/V3 白名单，也不因 Liquidity 的 DEX 范围裁剪交易 Route。V2-like、V3-like、Infinity、Custom Router、Uniswap V4、Native Bridge 及由 `venueKey` 区分的具体 DEX，均按 QuoteEngine 返回的固定 Route 进入现有展示、刷新、校验和提交流程。
- 复核 Base QuoteEngine 实际返回的 `venueKey` 并补齐已知 venue 映射；未知 `venueKey` 必须保留原始 route leg 并使用中性的 V2-like / V3-like / Custom Router 等协议族标签，不能回退成错误的 Pancake 名称，也不能因此过滤或拒绝 Route。
- 未部署 Base Handler 期间，完整 Route 由前端直接交给 QuoteEngine / SwapExecutor；后续接入 Base Handler 时也必须保留当前 RouteFi 支持的全部协议族价格解析与测税能力，不能因为 Liquidity 只做 V2/V3 而删除 Infinity、V4 或其他交易分支。
- 沿用当前默认滑点 1% 与 deadline 300 秒，除非实施前产品另行指定。
- Base common token 参与既有 feeMode、至少一侧 common token、UI-only 估值偏移豁免和默认币对恢复逻辑。
- `feeConfigVersion` 为 Base 单独从 `1` 开始，后续合约或费用规则变化时递增，确保 Route / QuoteRate 缓存自动隔离。

### 3. RPC

- 按用户给出的顺序录入三个 HTTP endpoint：NodeReal、PublicNode、Base 官方 RPC；由现有运行时测速和失败切换决定实际 active endpoint。
- 先为 `8453` 增加 `probeIntervalMs = 2000` 的空链配置，再通过 `pnpm rpc:add` / `pnpm rpc:verify` 生成合法短 ID、校验 `8453`、写入 batch 能力并递增 revision；现有 `rpc:add` 在链配置不存在时会直接拒绝录入，因此不能跳过该 bootstrap。
- 当前无 Origin 的 CLI 预检会被 NodeReal 白名单拒绝；NodeReal 需在 Control Chrome 中从实际白名单域名验证。若本地开发域名未入白名单，应允许该节点失败后自动回退，不得影响页面可用性。
- 为保证 NodeReal 仍由统一 RPC 工具录入，给 `rpc:add` / 底层 probe 增加仅用于验证请求、不会写入 JSON 的可选 Origin；该值必须通过明确输入提供，输出继续隐藏完整 RPC URL，并补单元测试。Control Chrome 再从真实白名单页面复核 CORS 与实际读取。
- NodeReal 的 JSON-RPC Batch 暂按不支持处理，只有从白名单 Origin 复测通过后才能标记 `batchSupported: true`；PublicNode 与 Base 官方 RPC 的 batch 能力仍以 `rpc:verify` 实测结果为准。

### 4. Gas 档位

- Base 只展示四项：默认、标准、快速、即时；不展示“最低”。
- 默认值继续从当前钱包 provider 的 `eth_gasPrice` 获取；失败时不主动传 fee 字段，交给钱包估算。
- 固定档位为：标准 `0.01 gwei`、快速 `0.1 gwei`、即时 `0.5 gwei`。
- `getStoredGasSpeedKey()` 增加“当前链是否提供该档位”的校验，避免历史 Base 缓存中的 `lowest` 变成不可见但仍被选中的状态。
- 保持现有 legacy `gasPrice` 覆盖方式；在 Base 钱包人工验收中专门验证 estimate、签名、广播与实际 L2/L1 总费用展示，不在本次接入中扩张为新的 EIP-1559 费用系统。
- Base 的 base fee 会动态变化；固定档低于当前 base fee 时不得静默改成其他档位或伪装提交成功，应沿用现有 Gas Price 过低错误映射提示用户改用默认或更高档位。阶段 2 与人工验收都要覆盖该失败路径。

### 5. Liquidity

- Base 只注册并展示 Uniswap V2、Uniswap V3；BSC 现有 DEX 列表保持不变。
- 该 V2/V3 限制仅约束 Liquidity 页面中的池查询、添加、移除和仓位管理；Swap 的 RouteFi 路线不受此配置影响。
- V2 使用官方 Base Factory 和用户提供的 Router02；Router02 同时是 ERC-20 approve spender。
- V3 使用官方 Base Factory 和用户提供的 NonfungiblePositionManager；PositionManager 同时是 ERC-20 approve spender。
- V3 费率按用户顺序配置并默认选中 0.3%：`0.3% / 0.05% / 0.01% / 1%`；tick spacing 分别使用 Uniswap 标准值 `60 / 10 / 1 / 200`。
- 继续复用链参数化的 Uniswap adapter；补测 Base 原生 ETH 与 WETH 的 normalize、V2 pair lookup、V3 pool lookup、mint / increase / decrease / collect / burn calldata 和 allowance target。

### 6. Handler 留空

- 不为 Base 写零地址、占位地址或复用 BSC Handler。
- `isHandlerSupportedChain(8453)` 保持 false，`getHandlerAddress(8453)` 返回 undefined。
- Base Swap 应自动跳过 Handler pool detect、Handler price、Handler tax 与对应持久化缓存，同时 RouteFi quote、GoPlus/Honeypot 风险信息、自动滑点候补与提交流程保持可用。
- Handler 部署后另开任务，将地址、ABI、RouteFi 参数、缓存版本、验证脚本和文档原子接入。

## 五、实施阶段

### 阶段 0：地址与 ABI 门禁

1. 再次用 viem `getAddress()` 校验所有常量；两个 Uniswap 常量使用用户已确认的 EIP-55 形式。
2. 通过至少两个独立 Base RPC 比对 runtime code、code hash 和链 ID。
3. 对 QuoteEngine 执行只读 exact-in / exact-out 样本，验证 ABI 返回结构、route legs、routeHash 和可重复性。
4. 对 SwapExecutor 只做 calldata 构建与 `eth_estimateGas` / `eth_call` 模拟，不发送交易。

### 阶段 1：网络、链、资产和持久化

1. 在全局网络列表与 `SUPPORTED_CHAINS` 增加 Base。
2. 配置链图标、原生币图标、WETH / USDC / EURC 图标和 block explorer。
3. 保持 BSC 默认链；验证钱包已在 Base 时可自动采用 Base，手动切链时可走 `wallet_switchEthereumChain` / `wallet_addEthereumChain`。
4. 补充链选择、持久化、Multicall3、viem chain 映射和首屏 runtime 边界测试。

### 阶段 2：RPC 与 Gas

1. 先 bootstrap Base 空链配置，再用 pnpm RPC 工具录入三个 Base 节点并记录 batch 能力；补齐 NodeReal 验证专用 Origin 支持且不得持久化该 Origin。
2. 补 RPC config、health、quick/full selection、fallback 和 Footer 状态测试。
3. 增加 Base Gas presets、隐藏最低档并处理旧缓存回退。
4. 验证固定档位换算为 wei、默认链上值刷新、交易 fee 覆盖及固定值低于当前 base fee 时的可操作错误提示。

### 阶段 3：常用代币与 RouteFi

1. 增加 Base common tokens 和 ETH -> USDC 默认币对。
2. 增加 Base RouteFi config，确保 spender 始终取当前链 SwapExecutor。
3. 扩展 feeMode、common-token pair、缓存隔离、route discovery、amount refresh、approve、batch/non-batch submit 与错误处理测试；覆盖 V2-like、V3-like、Infinity、Custom Router、Uniswap V4、Native Bridge、已知与未知 `venueKey`，确保 Base Swap 不被 Liquidity DEX 列表过滤，未知 venue 也不会被误标成 Pancake。
4. 断言 Base Handler 未配置时没有 Handler read item、定时任务或 submit readiness 阻塞。

### 阶段 4：Uniswap V2 / V3 Liquidity

1. 增加 Base Uniswap 配置并仅暴露 V2/V3。
2. 验证 adapter 按传入 chainId 加载，移除默认参数对 Base 的潜在误用。
3. 补充 Base pool / position read plan、native wrap、approve spender、calldata 和 fee tier 测试。
4. 在 Liquidity 页面验证切链后 DEX、fee、token、pool 和 position 状态全部重置到 Base 上下文。

### 阶段 5：文档、自动化与人工验收

1. 更新 `project-rules.md`、`project-status.md`、`frontend-reuse-guide.md`、`ecosystem-runtime-boundary.md`、`rpc-node-management.md`、`routefi-onchain-integration.md` 和人工验收入口。
2. 更新首屏 runtime 检查，阻止 Base RPC、合约和常用代币进入 App 初始 chunk。
3. 运行 `pnpm run lint`、`pnpm run test:unit`、`pnpm run check:rpc-config`、`pnpm run check:i18n`、`pnpm run build`；发布前运行 `pnpm run check:full`。
4. 在 `docs/manual-verification/` 建立 Base 临时验收清单，使用 Control Chrome 完成 Base 网络选择、NodeReal Origin/CORS、节点 fallback、Swap、授权、Liquidity 和移动端回归；真实交易必须在用户再次确认完整目标地址和小额金额后单独执行。
5. 功能验收后删除本计划文件，把最终事实归入当前规则和状态文档。

## 六、预计改动区域

| 领域 | 主要文件 |
| --- | --- |
| 网络/链 | `src/config/networks.ts`、`src/ecosystems/evm/config/chains.ts`、`src/ecosystems/evm/chain-persistence.ts` |
| RPC | `src/ecosystems/evm/config/rpc-nodes.json`、`scripts/add-rpc-node.mjs`、`scripts/lib/rpc-node-config.mjs` 及 RPC tests（bootstrap Base 链配置并支持不持久化的验证专用 Origin） |
| 资产/代币 | `src/ecosystems/evm/assets/asset-manifest.ts`、`src/ecosystems/evm/domains/tokens/common-tokens.ts`、`public/assets/tokens/8453/**` |
| RouteFi | `src/ecosystems/evm/domains/routefi/onchain/config.ts`、`protocol-label.ts`、相关 config / quote / submit tests |
| Handler 空状态 | `src/ecosystems/evm/domains/handler/handler-config.ts` 及 handler / selection / refresh tests |
| Gas | `src/ecosystems/evm/domains/wallet/gas-speed.ts`、`gas-overrides.ts` 及 tests |
| Liquidity | `src/ecosystems/evm/features/liquidity/config/uniswap.ts`、adapter registry、Liquidity tests |
| 性能/E2E | `scripts/assert-first-screen-runtime-boundary.mjs`、`e2e/mocks/**`、Base 新增 E2E |
| 文档 | 上述当前规则、状态、专项说明与人工验收清单 |

## 七、验收标准

- 网络列表显示 BSC、Base、Solana；BSC 默认行为不变，Base 选择与钱包切链可恢复。
- Base 三个 RPC 均有明确 chain ID、batch 与 disabled 状态；首选失败时可切到备用节点，Footer 不泄漏完整带凭据 URL。
- Base 首屏默认 ETH -> USDC，常用币完整且 decimals 正确，ETH <-> WETH 走 WETH9 wrap/unwrap。
- RouteFi exact-in / exact-out 按 QuoteEngine 对当前方向的实际支持能力报价；ERC-20 allowance spender 和交易 `to` 均为用户提供的 SwapExecutor；固定 Route hash 校验不被绕过；QuoteEngine 返回的全部已支持协议类型和 venue 都能展示、刷新和提交，不受 Liquidity 仅启用 Uniswap V2/V3 的影响。未知 `venueKey` 使用中性协议族名称，不错误显示为 Pancake；QuoteEngine 明确返回不支持的方向不得伪造结果。
- Base Handler 未部署时页面无永久 loading、无 Handler 请求、无测税阻断。
- Gas 设置只出现默认 / 标准 0.01 / 快速 0.1 / 即时 0.5，切链持久化互不污染。
- Liquidity 只显示 Uniswap V2 / V3，V3 默认 0.3%，V2/V3 授权目标和交易目标分别正确。
- 单元测试、lint、i18n、RPC 配置、构建、首屏 runtime 边界和 E2E 全部通过；真实主网写入在单独确认后完成。

## 八、已确认的地址决策

用户已于 2026-07-22 明确确认，实施时采用以下 EIP-55 checksum 常量：

- 用户原始 V2 地址 `0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24` 对应 `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24`；
- 用户原始 V3 地址 `0x03a520b32c04bf3beef7beb72e919cf822ed34f1` 对应 `0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1`。

两项均已通过 viem `getAddress()` 复核，并确认 Base Mainnet 上存在非空 runtime code。计划实施不再受地址拼写确认阻塞；任何真实交易、授权或合约交互仍须在执行前再次向用户展示完整目标地址并取得明确确认。
