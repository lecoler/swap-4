# W 项目状态总览

更新时间：2026-08-03

## 项目定位

- 对外品牌为 `MuskSwap`，内部代码命名空间和 localStorage key 保持 `W` / `w`。
- 项目是 Vite 构建的静态 Web3 前端，生产范围包含前端及六条 EVM 链各自的 Handler 合约，不依赖自建生产报价/签名后端。
- 当前全局网络入口开放 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer 与 Solana；六条 EVM 链共享按 chainId 参数化的 EVM runtime，BSC 仍是无历史偏好时的默认 EVM 链。
- 2026-08-03 EVM 选币与自定义代币管理已统一使用 EIP-55 地址展示和复制：列表仍保留紧凑文本，但完整 checksum 地址进入 `title` 与剪贴板；内部搜索、去重、余额和缓存 identity 继续按小写比较。未知地址导入接受完整全小写形式并在探测前规范化，checksum 错误的混合大小写输入会直接提示且不发起链上读取；Solana mint 与原生币展示不受影响。
- 2026-08-03 BSC `evm-v2-child` 选币规则已增加直接母币锚点：当前链 V2 Routing Handler 已部署、交易对恰好只有一个 V2 子币，且另一侧地址直接存在于该子币 `additionalBaseAddresses` 时，允许非常用母币与子币双向选择并按相同规则恢复历史币对。普通 RouteFi、未配置母币、两个 V2 子币、递归母币、无已部署 Handler 的链及其他模式继续执行原 common token 约束。
- 2026-08-03 FourMeme / Flap 内盘募集币继续由合约驱动：分别以 `_tokenInfos` 和 `getTokenV7` 为唯一地址事实源，不维护静态募集币表；当前合并代币列表同地址项优先，未知募集币严格读取 ERC-20 metadata 后作为页面会话代币加入选择器并显示“内盘”。已移除非原生募集币池的 BNB 一键购买路径、相关外部 Router/Helper ABI、报价与交易构造；用户选择 BNB 或其他错误计价币时，内盘初始化会自动改选合约实际募集币。合约实际募集币为 BNB/WBNB 的原生池仍可用 BNB 直接购买，募集币直买、卖出、OpenFour、普通 RouteFi、Native Wrap 与 V2 子币模式保持不变。最终通过 258 个测试文件/1,728 项单元测试（4 workers）、TypeScript、lint、i18n、生产构建与严格首屏门禁；Control Chrome 已验证 FourMeme `POP` 从 BNB 自动校正为合约募集币 `NVDAB`，Flap `GPU` 当前已毕业且官网“内盘打新”暂无可用样本，因此未进行内盘页面交易验证；全程未签名、未广播交易。
- 2026-08-03 FourMeme / Flap 内盘交易详情已接入合约方向税率：FourMeme New TaxToken 从代币 `feeRateBuy` / `feeRateSell` 读取独立买卖税，普通代币不额外展示；Flap 优先读取 `getPoolStateData` 的当前买卖税，旧实现不支持时回退 `getTokenV7.taxRate` 的对称税率。税率读取作为同批可失败的只读项，不影响主报价；正税率继续复用现有“买/卖/转”详情 pills，并按当前方向供自动滑点使用，平台基础交易费不计入此代币税展示。FourMeme `POP` 与 Flap `GPU` 已完成只读链上取值核验；最终通过 259 个测试文件/1,738 项单元测试（4 workers）、TypeScript、lint、i18n、RPC 配置、生产日志、生产构建与严格首屏门禁。本地页面通过 Control Chrome 启动且无控制台错误，但当时 BSC RPC 健康检查为不可用，因此没有触发钱包签名或广播交易，也未把该环境下的链上详情渲染作为验收依据。
- 2026-08-03 修复内盘币对频繁上下换向时旧方向初始化覆盖新币对的问题：换向事件现在同步清理旧报价、内盘 match 与初始化状态，重新交由 selection 按当前方向识别；初始化 key 同时校验主代币所在侧，过期 FourMeme / Flap / OpenFour match 不再执行募集币自动校正，因此任意连续换向都保持“主代币 + 募集币”两侧唯一。最终通过 259 个测试文件/1,740 项单元测试（4 workers）、TypeScript、lint、i18n、RPC 配置、生产日志、生产构建与严格首屏门禁；Control Chrome 连续 6 次换向均稳定交替且无控制台错误，本地 BSC RPC 健康检查不可用时未把链上内盘样本导入结果作为验收依据，核心内盘竞态由可稳定复现旧缺陷的组件回归测试覆盖；全程未签名、未广播交易。
- 2026-08-03 修复内盘独立授权交易已广播后仍长时间显示“检查授权中”的状态覆盖问题：FourMeme / Flap / OpenFour 与其他 standard allowance 来源在拿到交易 hash、进入 `approvalPending` 后，即使 allowance snapshot 已因等待 receipt 标记 stale，CTA 也优先显示“授权已提交，等待确认”；只有尚未广播交易的后台 allowance 读取继续显示“检查授权中”。组件回归测试以 FourMeme 内盘 quote 和延迟 receipt 稳定复现旧问题，并确认修复没有改变授权 spender、交易构造、receipt 等待或 allowance 复查逻辑。最终通过 259 个测试文件/1,742 项单元测试（4 workers）、TypeScript、lint、i18n、RPC 配置、生产日志、生产构建与严格首屏门禁；Control Chrome 本地页面加载及控制台检查通过，本机 BSC RPC 健康检查不可用，因此链上 pending 显示以不签名、不广播的确定性组件测试作为验收依据。
- 2026-08-03 EVM 选币弹层在原“全部代币”标题位置增加“全部代币 / 自定义”筛选：自定义页仅展示已导入代币，搜索仍覆盖当前链完整代币集合，重新打开弹层恢复全部代币；标签使用标准 tab/tabpanel 语义、方向键切换和 roving focus。选中项保持原 12px 次要标题样式并增加主题色下划线，未选中项为 11px；Solana 选币弹层和内盘识别逻辑均未改动。最终通过 259 个测试文件/1,745 项单元测试（4 workers）、TypeScript、lint、i18n、RPC 配置、CSS 兼容、生产日志、生产构建与严格首屏门禁，选币及旧设备兼容定向 E2E 7/7 通过；Control Chrome 已使用当前真实自定义代币列表验证筛选、样式与全局搜索，控制台无错误。
- 2026-08-03 EVM Swap 设置进一步限制“接收地址”开关：FourMeme / Flap / OpenFour 内盘状态下开关显示为关闭且禁用，不改写已保存偏好；非内盘状态继续可用，并通过共享 Tooltip 说明“允许指定其他接收钱包地址”。选币筛选未选中标签同步由 10px 调整为 11px，选中态仍为 12px 和主题色下划线。最终通过 259 个测试文件/1,748 项单元测试（4 workers）、TypeScript、lint、i18n、RPC 配置、CSS 兼容、生产日志、生产构建与严格首屏门禁，选币及旧设备兼容定向 E2E 7/7 通过；Control Chrome 已验证 RouteFi Tooltip、未选中标签 11px，以及 FourMeme `POP` 模式下“接收地址”开关 `disabled`、`aria-checked=false`，随后恢复原 BNB / 哭哭马币对，控制台无错误且未签名、未广播交易。
- 2026-07-28 首笔可用报价优化前后均已完成生产 preview 基线：刷新任务 in-flight 时收到的显式 `runNow()` 现在合并一次完成后立即补跑，不再丢失并等待链级周期；有效金额至当前报价成功、明确失败或 12 秒上限期间暂停公告自动加载、Footer/deferred locale、榜单后台加载、整表余额预取、完整 RPC 测速和交易详情 runtime，用户主动入口仍可绕过。BSC 未连接 Fast/Slow 4G、BSC 已连接 Slow 4G 与 Base 未连接 Slow 4G 各 3 次最终中位数为 `1659/3276/3538/3294ms`，窗口 JS 分别为 `122.62/119.69/146.52/119.24KiB`，输入→报价 RPC 为 `2/2/3/2`；交易详情延后相对同机上一版慢网基线为 BSC/Base 再降低约 `12.7%`，CLS 中位数从约 `0.064` 降至 `0.039`。四类场景均无禁止资源、应用控制台错误或横向溢出。
- 2026-07-28 完成 EVM 首次询价加载优化：金额框意图阶段新增 swap refresh 与 Handler tax effect 并发预取，模块预取不发送报价或链上请求；Handler tax effect 在有效金额或 selection 测税路线就绪时挂载，保留无金额 RouteFi 初始化测税，RouteFi pending 提交跟踪只在钱包恢复后挂载，开发期询价时序记录不再进入生产静态图。当前 SwapPage 为 21,139B/20.64KiB、静态闭包为 63,080B/61.60KiB，仍通过严格门禁；viem/crypto 与 Solana SDK 边界未改变。
- 普通 BSC/Base/Ethereum/Arbitrum/PGP/X Layer Swap 使用 RouteFi Onchain V1；BSC 的 FourMeme、OpenFour、Flap 内盘由前端直连合约；原生币与 wrapped native 使用 WETH9 直连。
- Solana 已实现独立 Swap runtime；EVM 流动性只支持 V2/V3，其中 Base、Ethereum 与 Arbitrum 只开放 Uniswap V2/V3，PGP 只开放 PGPSwap V2，X Layer 只开放五个已核验 V2。

## Base Mainnet 接入

- Base Mainnet（8453）已接入网络选择、钱包链恢复、BaseScan、Multicall3、ETH/WETH/USDC/EURC 与默认 `ETH -> USDC`；交易通知和历史记录使用 BaseScan favicon；链级缓存和 Gas 偏好与 BSC 隔离。
- Base RouteFi 已启用用户部署的 QuoteEngine `0xad063692b5BfcB2482008af0736Fc3479622E5c8` 与 SwapExecutor/ApprovalSpender `0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3`。Swap 接受当前 RouteFi ABI 支持的全部协议与 venue，不受 Liquidity 仅开放 Uniswap 的限制；未知 venue 使用 V2-like/V3-like 等中性标签。
- Base RPC 按 PublicNode、Base 官方 RPC、QuickNode 配置，三者 Batch=true。Base Gas 仅显示默认、0.01/0.1/0.5 gwei，不显示最低档。
- Base Liquidity 只注册官方 Uniswap V2/V3，V2 Router02 与 V3 PositionManager 同时作为对应授权 spender；V3 默认 0.3%，其余依次为 0.05%/0.01%/1%。
- Base internal-anchor Handler 已部署并以独立前端配置接入 `0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155`，外部部署记录仍独立保存在 `ca/base/deployments/base-mainnet.json`，未进入 `.env`。部署交易 `0xeed7a9742a898bd5890f363ba21d8685a5370d821e4dde05b710a3fd1063b929` 与充值交易 `0xea086c521f127689a5394cdc516816c407e0e745470b6a6787a193cbcc8d48c6` 均已成功，余额精确为 `0.0001 ETH`；creation/runtime、immutable owner、非代理槽及真实余额 direct-reverse 三阶段测税已通过。Base 不调用池类型检测、BSC legacy 价格或 independent-route 测税；Handler 失败沿用候补且不阻断 RouteFi 全协议路线和提交。
- Base 价格方法由调用方仅传入 QuoteEngine 与 token 列表，内部以约 10 美元等值 WETH 独立寻路，优先返回 V2/V3 `POOL_SPOT`，缺少 V4/未知协议 spot reader 或池读取失败时使用 `QUOTE_ESTIMATE`；Quote/spot 偏差仅诊断。生产 Profile 已原子切换到 internal-anchor ABI 与 `base-handler-v2-internal-anchor` schema，价格上下文不再依赖用户交易 Route 或 routeHash。
- Base Handler 的测税 Route 发现、反向 hash 和固定反向报价统一复用 RouteFi direct RPC failover，不再因排序首节点空 revert 而提前结束。`RUSSELL 0x0C5142BC58f9A61AB8C3D2085DD2F4e550c5cE0B` 与 `TRUMP 0x2e1d332893Dc16124194E598a29866D2d5e8786b` 已通过真实 Base `eth_call` 买入 Route、V2/V3 直接反转及已部署 Handler 三阶段测税；TRUMP 首次复核遇到官方 RPC 限流，再次只读复核通过，全程未广播交易。
- 2026-07-22 自动化回归覆盖 225 个单元测试文件、1438 项测试和 25 项 E2E；lint、RPC 配置、i18n、TypeScript、生产构建、静态资源与首屏 runtime 边界均通过。Base QuoteEngine 与 SwapExecutor 已完成跨节点 bytecode 校验及只读报价、执行模拟和 Gas 估算；未广播交易。

## Ethereum Mainnet 接入

- Ethereum Mainnet（Chain ID `1`）internal-anchor Handler 已部署至 `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`。部署交易 `0xb9703769732dc52e36415d812489c029c5c8cdacbfafc3e8c1c3614bf5740c2f` 与充值交易 `0x444e76ee5501a660a84883b60e43f666ada3d05ff2dc639aa77341f14522e797` 均已成功，余额精确为 `0.0001 ETH`；creation/runtime、owner、非代理槽、Oracle、内部 WETH 锚定价格与真实余额三阶段测税均已通过。生产 Profile 已切换到 `ethereum-handler-v2-internal-anchor`，Descriptor、Typed Registry、资产映射与四个生产 RPC 保持激活。
- Ethereum internal-anchor Handler 与 Base 使用同一价格 ABI 和来源语义，已通过真实 USDC/USDT/DAI `POOL_SPOT`、模拟 V4 `QUOTE_ESTIMATE`、调用方 QuoteEngine、Oracle stale、L1 Sequencer 显式旁路和安全向量门禁；生产地址、ABI 与 v2 schema 已同步切换。
- Ethereum RouteFi 当前使用 QuoteEngine `0xdC7c03c7B00441564b47C59e1d2381e7f3E9B417` 与 SwapExecutor/ApprovalSpender `0xA0307F12D66F114465fFAE0De33041E22587812B`；地址已按 checksum、主网 runtime 与 EIP-1967 非代理槽核验，前端 Profile、Handler 只读验证脚本、授权 spender、缓存身份、测试与接入文档同步切换。
- 已完成 RouteFi-only selection 共享能力、Ethereum Core/Token/RouteFi/Gas/Liquidity/Handler Profile、按 Chain ID 与完整地址限定的 USDT `approve(0) -> approve(target)` 授权策略，以及绝对 legacy `gasPrice` 固定档低于当前 `baseFeePerGas` 时的展示禁用和提交拦截。Ethereum 以 `expectedBlockTimeMs=12_000` 继续由共享公式派生 `40_000ms` 活跃刷新周期与 `80_000ms` 报价 freshness；BSC/Base 的既有派生值不变。
- Ethereum 默认币对为 ETH → USDC，常用币为 ETH/WETH/USDC/USDT/DAI；Liquidity 复用通用 Uniswap V2/V3 Adapter，V3 fee 顺序为 0.3%/0.05%/0.01%/1%。用户提供的真实交易 `0xbcfd7ffaad23a22d94a538ad8c87cbcd498d2d414b5027ebfe2e58c3b6b1cee1` 已通过 Etherscan 与独立 Ethereum RPC 复核：官方 PositionManager `mint` 成功、WETH/USDT fee 500、position NFT `1339236`，实际加入 `0.000012158117461996 ETH/WETH + 0.036327 USDT`。该交易验证 V3 mint/add liquidity，不代表 RouteFi Swap 或其他仓位管理动作已验收。
- 最终回归已通过 235 个单测文件/1522 项单元测试与 25 项 Chromium E2E，TypeScript、lint、RPC、i18n、静态资源、生产日志、Vite 生产构建、Bundle 和严格首屏门禁均通过。当前 SwapPage 为 21,126B/20.63KiB、LiquidityPage 为 14,384B/14.05KiB；18 类首屏场景及 Chrome 只读验收确认 Ethereum、BSC、Base、Solana 的加载与状态隔离，无禁止资源、应用控制台错误或横向溢出。当前生产 Origin `https://app.muskswap.club` 已对四个 Ethereum RPC 完成 OPTIONS/POST CORS 复核。
- Ethereum Gas/Token/RouteFi/Handler/Liquidity Profile 保持独立 `evm-profile-ethereum` chunk，Registration 与 selection capability 保持独立；Registration 与同链 Profile chunk 已改为并发起步，非英文 runtime 语言包移除二级 loader 瀑布。三轮 Fast 4G + 4× CPU 复测中，BSC/Base/Ethereum 冷启动 Core JS 分别为 86.79/86.25/86.35KiB；Ethereum 未授权/已授权 Core Ready 中位数为 2011/2021ms，相对上一轮本机观测约改善 133/116ms，既有链 forbidden resource 与加载隔离门禁均未回退。

## Arbitrum One 接入

- Arbitrum One（Chain ID `42161`）已进入生产网络列表。Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 的部署交易 `0x6d5802443df992189588b89d58bc5b9d2f6eb7602647badfefefd8208bc32f98` 与充值交易 `0x29f2ff0d22a2d098b4da4504de9c39044eaa9e380064674a9704a684e5bf80a3` 均成功；部署钱包、immutable owner、充值发送方均为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，余额精确为 `0.0001 ETH`。
- 链级配置使用 WETH `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1`、Chainlink ETH/USD `0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612` 和 Sequencer Feed `0xFdB631F5EE196F0ed6FAa767959853A9F217697D`。用户提供的 QuoteEngine `0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c` 与 SwapExecutor `0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36` 由前端当前链 RouteFi Profile 传入，不固化在 Handler runtime。新 QuoteEngine 已通过 EIP-55、双 RPC `13,777`-byte runtime/hash `0x6ab8ac66ff030e8252867d79211e5bec5db0b473a4159f026c8155a4597fb41e`、EIP-1967 非代理槽、internal-anchor 价格、Exact Input/Exact Output/hashRoute 与真实余额 funded 三阶段测税复核。
- PublicNode 与 Arbitrum 官方 RPC 均通过真实部署地址的 ETH/WETH `ORACLE`、USDC/USD₮0/DAI `POOL_SPOT`，以及候选阶段的未知协议 `QUOTE_ESTIMATE`、Oracle stale、Sequencer down/`startedAt=0`、25M GasCap 和单 token 隔离。funded 三阶段测税返回 `statusBits=7`、`failedStage=0` 且余额不变；安全 Harness、RouteFi Exact Input/Exact Output、WETH9、Multicall3、双 RPC runtime 与提款工具测试通过。
- 前端已启用独立 Descriptor、Registration、Token/Gas/RouteFi/Handler/Liquidity Profile、资产映射和五个生产 RPC；常用币为 ETH/WETH/USDC/USD₮0/DAI，默认币对为 ETH → USDC。Gas 固定档为 0.03/0.1/0.5 gwei，默认档读取 `eth_gasPrice` 后按 Wei 向上取整增加 3% 再缓存；`expectedBlockTimeMs=250` 派生 `833ms` 活跃刷新与 `1,666ms` freshness。
- Arbitrum 高频出块下，流动性授权/管理不再复用页面初始化时的默认 Gas 快照：授权、添加、移除、收益领取、空仓位销毁等每笔钱包写请求前均即时刷新 `eth_gasPrice` 并使用已上浮 3% 的完整 Wei；EIP-5792 原子批次在钱包请求前刷新一次并给批次内每个 call 使用同一值。若新区块 baseFee 抢先，仅在明确 fee-cap 拒绝且首笔未广播时刷新重试一次。刷新失败交由钱包补全费用，固定档仍保持用户原值；低 fee 错误统一显示本地化提示且不暴露钱包地址和原始费用。
- `eth_estimateGas` 与 Arbitrum NodeInterface `gasEstimateComponents` 对照确认总估算已包含 L1 calldata gas component，共享 Swap、Native MAX 与 Liquidity 预算无需新增 Arbitrum 专属交易模型。链切换仍先 quick probe，完整测速延后到空闲阶段；Arbitrum Profile 保持独立 `evm-profile-arbitrum` chunk，不进入其他链首屏闭包。
- Arbitrum、Base、Ethereum 的 selection 已切换为独立 RouteFi-only 余额/metadata runtime，不再加载 BSC pool capability；BSC 内盘初始化 effect 也只在确认内盘模式后动态挂载。成功 Seed Quote 使用轻量失败 reason 解码，完整 Solidity/custom-error 字典只在失败或提交路径加载。最新三轮 Fast 4G + 4× CPU 定向复测中，Arbitrum 未授权/已授权 Core Ready 中位数为 `2025/2045ms`，Base→Arbitrum 热切换为 `2038ms`；三类场景的禁止资源、控制台错误、横向溢出、LCP 前 viem/crypto 与大 runtime burst 均为零。
- 本次优化相关的 8 个单测文件/91 项单元测试与 31 项 Chromium E2E 全部通过；lint、TypeScript、i18n、静态资源、CSS 兼容、生产日志、Vite 构建、Bundle 与严格首屏边界均通过。Arbitrum 当前生产 RPC 固定为 NodeReal HTTP、Arbitrum 官方 HTTP 与 dRPC WSS；PublicNode HTTP/WSS 已从运行时清单移除，RPC 配置与 EIP-1193 加链断言已同步。全量单测当前为 240 个文件/1,561 项通过；Bundle 报告确认六个 Arbitrum Profile 模块的静态引用数为零。
- 当前 source SHA-256 为 `ee7c7d256293107ed7f6e0c9f3dbc9f8918243bc940b9b42e7f152fad5738d7f`，creation 为 15,298 bytes、hash `0x41d12c2d969548a6c451ededd7c654efd669af8b452f8885a964f1a0a69b465a`；已部署 runtime 为 15,219 bytes、hash `0xa451250b21ab88d1e0fa2e6547bc6301e740896d14495a2f0217cf8bfe660ff6`。
- 当前事实、部署参数、剩余门禁与验收顺序统一以 [`plans/arbitrum-one-mainnet-integration-plan.md`](plans/arbitrum-one-mainnet-integration-plan.md) 和 [`audits/arbitrum-handler-predeploy-audit.md`](audits/arbitrum-handler-predeploy-audit.md) 为准。

## 已实现功能

### 应用壳与通用体验

| 能力 | 当前状态 |
| --- | --- |
| Header | 品牌、网络、语言、主题和钱包入口已完成；品牌 Loading 阶段的 Header 同样复用正式 Header 的语言与主题控件，主题切换即时生效并持久化；桌面宽度随视口伸缩，PC/移动端滚动时吸附顶部；主题入口图标复用设置弹层的彩色圆形底座视觉并表示当前主题；移动端底部导航主体压缩为 49px 并保留安全区；移动端页面缩放已按产品要求关闭，桌面端未增加全局缩放拦截 |
| Footer | 内容区底部使用无背景、无分割线的 32px 紧凑布局，并与上方内容保留 64px 间距；社区入口和节点状态按完整视口宽度分列左右两端，桌面端在社区图标左侧展示动态年份的 `© YYYY MuskSwap`，移动端隐藏版权文字。Telegram、X、CertiK 保持小尺寸外链并移除背景、位移等点击视觉效果，CertiK 复用原站 CK 图标资源。EVM 主内容 ready 后 1600ms delayed idle 才加载 Footer 与节点状态订阅，壳层预留 80/84px 高度避免布局跳动；节点圆点右侧直接展示同色的延迟和短 ID。桌面 hover/focus、移动端点击仍可查看状态详情；Tooltip 组件及 portal renderer 分两级在首次用户意图后加载，使用 `top-end` 定位并统一处理外部点击关闭。移动端 Footer 位于固定底部导航上方，不显示额外的“RouteFi/询价节点”层级 |
| 主题 | 白天/暗夜两态，默认白天；Header 紧凑按钮与设置弹层复用同一状态，和语言、网络、交易设置等统一持久化到 `w.userPreferences.v2` |
| 移动导航 | EVM 为交易/流动性/交易记录，Solana 为交易/交易记录；固定底部、等分布局、包含安全区和内容占位；选中项仅以文字和图标主色区分，不显示背景框；所有 dialog/sheet 位于导航之上；客户端路由会移除非根路径末尾的一个或多个 `/`，因此 `/swap/`、`/liquidity/`、`/transactions/` 与无尾斜杠地址进入同一页面 |
| 网络选择 | App pending、EVM、Solana 共用 `NetworkSelectionDialog`；EVM 弹层会重新读取已连接或注入钱包的真实当前 Chain ID，受支持链置顶并标记“当前网络”，不受支持链以三角感叹号、钱包可读链名或常用 Chain ID 本地映射名（均不可读时 `???`）、Chain ID 禁用项置顶，“暂不支持”显示在“当前网络”下方；有 EVM 历史偏好或缓存时默认进入 BSC，不再因自动恢复失败展示不可恢复的“不支持 EVM 网络”阻断页；同步注入提示与用户 hover/focus 可提前下载目标生态入口，但不提前请求 provider 或切换状态；当前项使用基础主题 token 绘制背景与边框，不依赖 `color-mix()` 才能显示 |
| 钱包 | EIP-6963/EIP-1193 注入钱包发现、连接、断开、刷新恢复和链不一致提示；链不一致时 Header 使用三角感叹号替代项目链图标并主动打开网络选择，用户关闭后同一错链上下文不反复弹出；钱包选择标题栏的“重新选择网络”为主题色镂空按钮，点击后关闭当前弹层并直接打开网络选择。应用网络选择或外部钱包 `chainChanged` 切换到受支持 EVM 链时会清除该链旧测速 Promise，并重新执行 quick/full RPC 测速；同一次切链的重复事件复用同一刷新任务。失效的钱包类型提示会从统一用户偏好中清理；Binance DApp Browser 使用官方 namespace，原专项清单已于 2026-07-21 由用户确认完成人工验收 |
| 国际化 | 英文文案即 key；简中、繁中按 app/evm/solana/liquidity 模块动态加载。EVM 核心交易文案参与品牌 Loading，风险解释、详细路线和完整链上错误字典在主内容 ready 后 delayed idle 安装 |
| SEO | 已提供静态、域名无关的 MuskSwap title/description 与 robots。由于同一产物会部署到多个且不固定的域名，当前不写死 canonical、sitemap 或包含站点 URL 的 JSON-LD，避免副本域名互相声明为主版本或输出错误网址 |

### Swap 与市场展示

| 能力 | 当前状态 |
| --- | --- |
| BSC 普通兑换 | RouteFi `QuoteEngine` static call 询价，按返回的固定 Route 通过 `SwapExecutor` 提交；支持 Exact Input/Output、固定路径刷新、readiness 前置、非批量 `eth_estimateGas → eth_sendTransaction` 快路径和 EIP-5792 原子批量。当前合约地址与详细边界以 [`routefi-onchain-integration.md`](routefi-onchain-integration.md) 为准；代码与自动化验证已完成，真实钱包和小额资产的授权、签名、广播、receipt、余额及记录回写闭环也已于 2026-07-22 由用户确认完成人工验收 |
| 内盘兑换 | FourMeme、OpenFour、Flap 独立模式；FourMeme / Flap 募集币从合约解析，未知币自动加入当前会话并标记“内盘”；非原生募集币池不提供 BNB 一键购买，选择的计价币不匹配时自动切换为合约实际募集币；实际 BNB/WBNB 募集池仍支持 BNB 直接买入 |
| Native wrap | 按链级 `wrappedNative` 配置识别，使用标准 `deposit()` / `withdraw(uint256)`，不进入 RouteFi |
| 交易详情 | EVM RouteFi 输入有效金额后先把带宽留给当前报价，报价成功、明确失败或达到 12 秒保护上限后一次性加载并展示价格、滑点、税率、方向限额与兑换路径；已挂载后的刷新继续使用原位 loading，请求结束不可用显示 `--`。税率空态固定为“买-/卖-/转-”，兑换路径 loading 与其他值统一右对齐；独立“DEX 类型”行已移除，协议由兑换路径箭头 badge 与无障碍提示承载。EVM/Solana 兑换路径均使用逐跳 token、长箭头、每跳协议 badge 和单行横向轨道，极窄宽度只在路径内部横向滚动；Solana API 的 WSOL 规范化不会覆盖用户实际选择的 SOL 首端。EVM Native Wrap 与 Solana SOL↔WSOL 均展示 1:1 价格和直接路径，不展示不适用的滑点 |
| 选币 | 常用代币、全量/自定义筛选、全局搜索、导入、管理、自定义缓存和余额排序；自定义筛选只包含 `imported` 代币，搜索时临时隐藏筛选标签并覆盖当前链完整列表，弹层重开恢复全部代币；所有设备打开时都聚焦弹层面板，不主动聚焦搜索框，避免无意拉起软键盘或改变桌面键盘焦点；有效自定义地址的导入预览通过一个 Aggregate3 计划读取缺失 metadata、已连接钱包余额和 Handler 池类型，余额进入既有 60 秒账户缓存并由下一次 selection 复用，池类型只保留 5 秒一次性内存 warmup；EVM 钱包余额在首屏 secondary delayed idle 后以额外低优先级 idle 按当前交易对/common/导入/榜单/其余列表顺序预取，5 分钟 stale、40 个 ERC-20 一批并进行中去重，选择器交互可提前触发但不重复整表读取；失败余额保持 unknown，成交确认后强制刷新交易对；历史币对会等待 cached token list 合并后恢复，不会被首批默认币对提前覆盖；BSC RouteFi 强制至少一侧为 common token，当前唯一集合为 BNB/WBNB/ETH/USDT/USDC/USD1/FIST；已部署 V2 模式额外允许单个 V2 子币与其直接 `additionalBaseAddresses` 母币双向选择，不放宽其他币对 |
| 询价与刷新 | RouteFi `quoteRoute*` 承担金额变化与按 `floor(expectedBlockTimeMs / 0.3)` 计算的固定路径报价（BSC 1500ms、Base 6666ms、Ethereum 40000ms）；Handler 当前价、通用代币价格和交易后刷新复用同一链级周期。默认 Gas 且存在有效金额时，钱包 `eth_gasPrice` 在 Handler 当前价同一 tick 并行强制刷新，绕过普通15秒缓存；固定档不查询，失败保留最近成功值。设置弹层仅把默认 Gas 展示值四舍五入到最多3位小数，交易仍使用完整 Wei。展示报价 freshness 取该链级周期的 2 倍（BSC 3000ms、Base 13332ms、Ethereum 80000ms）。`quoteBest*` 在首屏恢复/切币后后台执行，金额稳定100ms后再执行并以此为锚点每30秒刷新 Route。selection 完成后重新读取最新有效金额：有金额直接发 user discovery，无金额才发 Seed；best-refresh 按 Seed/user 双 lane 协调，用户请求可立即抢占不可取消的 Seed，迟到 Seed 和旧金额均不得落缓存。同优先级继续同金额共享、不同金额只保留最新 pending，Exact Input/Output 完全隔离。代币按钮的 pointerdown/focus/pointerenter/click 意图会去重预加载 selector、selection 与 route-discovery runtime，不提前发业务请求；仅刷新同地址 token metadata 不再重启 selection。Route、长期 display Rate 和质量 baseline 统一写入 IndexedDB 单记录，内存上限全局64/单链32、30天未访问回收；切币保留主动输入并清空旧交易上下文，新币对 display Rate 在有效金额下绕过 selection 调度立即恢复，连续历史币对切换按完整 QuoteRate 变化重新计算，自动滑点过渡期可跨 slippage 复用最近 baseline，若 selection 命中内盘则立即清除；执行 Route 和正式报价仍严格按有效滑点隔离；保留0.8% UI-only偏移，正式报价形成同上下文 executable snapshot，freshness 只驱动后台刷新。运输层失败保留 current key 和最后一次展示报价，清除可执行快照后自动请求新报价；备用节点成功 payload 会清除错误并更新 preview/executable，无需用户修改金额。确定性非空 revert data 仍按业务失败处理，错误 UI 不显示完整 RPC URL、请求体、calldata 或 viem 版本元数据 |
| 交易就绪 | RouteFi 首次提交必须使用同上下文 executable quote；其链级 freshness 到期不再使按钮失效。CTA 已拆为唯一条件渲染的语义按钮，仅消费 `QuoteActionSnapshot + SubmitAttempt`：旧 `resolveSubmitState`、`finalLoading` 和 shared 通用 CTA 回退均已删除。点击事件同步创建带 sessionId/用户意图 key 的 `SubmitAttempt` 并进入 `waitingDependencies`，因此动态 chunk、测税或 readiness 尚未完成时也会立即 loading；Quote 迟到写回不能覆盖该 loading。导入/切换代币已有当前展示估算时，首次点击会在同一会话等待 executable quote、Handler 测税和已经启动的余额、allowance、钱包能力、Gas Price readiness，15 秒统一超时，等待期间保持 Quote 调度，不再要求第二次点击；真正认领执行输入后进入 `buildingTransaction` 才暂停 Quote。主动金额、币对、方向、钱包或链变化会使旧会话失效，被动预估金额和自动滑点测税结果变化不误取消。授权成功后保留会话身份、重新等待最新 executable quote，并显示可操作的确认 Swap 按钮。所有 RouteFi 提交在 Gas 估算前再次校验 current/executable/result 均匹配当前有效滑点的期望 key；点击不新增余额、allowance、`eth_gasPrice`、capability 或第二次测税请求。普通非批量仍先通过钱包 Provider 执行冻结 gasPrice 的 `eth_estimateGas`，仅 GasCap/网络/限流类失败使用公共 RPC fallback，确定性 revert 不换节点；Quote reason、Gas 预估和提交 revert 已统一通过 `resolveRouteFiContractError()` 解析合约文档中的 ASCII/keccak bytes32、adapter 前缀、Solidity `Error(string)`/`Panic(uint256)`、RouteFi/代币 custom error、ERC-6093 与 SafeERC20，输出国际化消息和恢复动作。错误采集同时递归钱包常见的 `cause.data.originalError`、`rpcError` 与 `innerError` 包装；Pancake V2 吞掉底层 custom error 时会把 `Pancake: TRANSFER_FAILED` 统一映射为代币可能异常、可尝试调整滑点或兑换数量的国际化提示，未知 ABI 至少展示 selector，空 revert 以及 GasCap、out-of-gas、Gas Price、限流、超时、网络、节点状态和非法参数分别提示，不再回退到笼统的 Gas 预估失败文案；成功后加 120% buffer 并请求钱包 `eth_sendTransaction`。钱包拒签现在作为可恢复取消处理：保留 executable quote，错误区显示“用户已取消”，结束当前 `SubmitAttempt` 并立即恢复可再次点击的交易按钮。入口、RouteFi、standard 和语义 CTA runtime 均保持独立按需 chunk |
| EVM RPC | 固定节点通过 `pnpm rpc:add` 录入完整自定义 HTTP/WSS URL，NodeReal 不再使用 Key/URL builder 特例；每个 endpoint 有默认 `false` 的 `disabled` 开关，禁用节点不进入运行时选点或开发期复核；节点 ID 使用 `h|s + chainId + 域名前缀/路径末4位` 的短格式，碰撞时追加短序号且不泄漏完整凭据，公共/内部配置隔离并受生产扫描保护。EvmShell chunk 与1样本 quick selection 并行启动，品牌 M Loading 同时等待两者；quick 只探测健康顺序前2个 endpoint（单节点800ms、promise 全局1400ms），到期释放 Loading，全部 endpoint 仍保留为公共读取 fallback。Swap 路由等活动 Banner 图片加载/失败或确认不存在后进入后台 idle 执行全节点4样本完整测速，异常8秒兜底；非 Swap 路由等内容就绪后启动。区块新鲜度按链级预期出块时间、实际观测时差和300ms传播宽限动态放宽1–5块，容差内改按RTT排名，避免慢节点因晚看到新块反超；排名保存在脱敏会话快照，429/超时/网络错误支持冷却、fallback和恢复探测。RouteFi direct quote 额外按 endpoint 串行切换：空 revert/GasCap/运输异常可换节点，后续成功时只写 RouteFi 能力级冷却、不影响普通读取，并把当前金额成功结果继续应用到 preview 与 executable snapshot。Handler RouteFi 零价不再把 direct QuoteEngine 成功误判为合法零价，而是使用 BNB USD 锚点和扣除输入手续费的小额 direct quote 恢复候补价；成功缓存5秒、无结果缓存15秒且 single-flight。确定性合约 revert 与已解码业务失败不切换，全部节点失败时不批量冷却。非空交易 direct quote 响应会记录对应 endpoint 最近5次实际成功调用耗时，并以中位数驱动 Footer；Handler 与现价候补调用不覆盖该指标，该内存指标与 active endpoint 同步发布，不写会话快照、不参与排名且不额外发独立周期探测 |
| Handler | BSC 地址为 `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48`，保留 legacy 价格、池类型与 routed/independent 分级测税；Base 地址为 `0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155`，Ethereum 地址为 `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`，后两者只开放 internal-anchor 价格和 routed tax，样本均为 `0.0001 ETH`，不调用池检测或 independent ABI。价格由调用方传入 QuoteEngine 与 token 列表，缓存按链级 v2 Handler schema 隔离；成功测税按含链级 Handler schema、route/context、账户和样本金额的完整 evidence key 写入独立 `w.handlerTaxCache.v1` |
| 自动滑点 | 首次访问默认开启；当前方向 Handler fresh 实测优先，不可用时使用 GoPlus/Honeypot 有效方向税率的 bps 平均值；两者都不可用时保留自动偏好并临时使用手动滑点；有效滑点超过 10% 时允许继续交易并把交易按钮显示为 warning |
| 风险/K 线 | EVM 默认使用 GoPlus + Honeypot，其中 Honeypot 先通过 GetPairs 选择当前链流动性最高的 pair，再携带 pair 执行 IsHoneypot；Arbitrum One 仅使用 GoPlus，不请求或展示 Honeypot。Solana 使用 RugCheck/GoPlus/JupShield。风险详情代币框右侧的已检测等级统一显示“注意风险”，但保留真实 severity 的颜色。K 线按需通过 GeckoTerminal 加载；Base 优先使用所选交易对的直接池，没有直接池时回退到图表代币成交量最高的池，并按实际池子对手币更新图表单位与标题 |
| 静态数据 | Manifest、全局 Banner、BSC/Solana token list 与榜单、全局公告、SHA-256 和 last-known-good 缓存已接入；缓存 key 不含来源 URL，Banner/公告全局各一条，token list/榜单每链每功能一条；Manifest 由首屏完成后的首个静态数据模块加载，在同一 client 内进行 in-flight 合并并复用 60 秒已校验内存快照，Manifest/内容请求各有独立 8 秒预算。页面先显示缓存；Banner 与 token list revalidate 时先比较持久化 entry hash，相同即复用缓存，只有无缓存或 hash 变化才请求、校验并覆盖内容 JSON，避免重复请求。榜单手动刷新仍显式重取当前 token-ranking JSON。Banner 全部有效项按源顺序每 5 秒轮播；榜单详情在首次打开时按需加载 portal renderer 并挂到 `document.body`，移动端不再受榜单面板 stacking context 限制而被顶部栏或底部导航遮挡。静态 client 通过无 receiver 包装函数把浏览器 `fetch` 传给后置 token resource；Token List `schemaVersion` 已改为可选元数据，不做版本准入，EVM `v2Routing` 按实际字段严格解析且不再绑定 BSC。失败按 1/3/10 秒限次重试，冷缓存失败以 `unavailable` 区分于合法空内容；开发与生产应用均读取对应环境配置的线上数据源，只读 `/testResources/**` 仅保留给测试和显式本地联调，生产构建不携带测试数据；HTTP 局域网无 SubtleCrypto 时使用等价 hash fallback |
| 公告 | EVM/Solana Header 共用铃铛入口和未读圆点；铃铛的零请求内嵌 SVG mask 同时声明标准 `mask` 与旧 WebKit 所需的 `-webkit-mask`，不增加首屏组件节点。首屏主要内容完成后再经过第二级 idle 才动态下载 `announcement-feature` 并读取公告，Header 点击可主动提前加载。未读最新公告以“MuskSwap 动态”中央弹层自动展示，最大高度限制为 `60vh/60dvh`，移动端不切换为 bottom sheet，外部遮罩点击不会关闭；标题主题色竖线与时间线节点中心对齐，内容区内边距为 `6px 0`，时间线使用低对比度连续轨道、16×16px 空心节点、12px 字号与 `3px 6px` 内边距且无最小高度的日期胶囊。最新节点、最新日期及最新节点到第二节点的首段轨道使用主题强调色，其他节点、日期与轨道使用低对比度边线/面板色；单条公告不绘制额外首段，正文保持无卡片边框。桌面/移动端正文到时间线中心的实测间隔分别为 28px/16px，条目间距为 16px，正文使用常规主题文本色、1.1 行高并保持纯文本换行和 Emoji。长内容在弹层 body 内滚动并保持标题固定；弹出后焦点仍进入容器，但不显示浏览器默认黑色 outline，关闭按钮等交互控件继续保留共享键盘焦点提示。最新已读 ID 保存在 `w.userPreferences.v2`，同设备刷新不重复自动弹出。所有共享弹层打开期间统一锁定页面背景滚动 |
| Solana 代币图片 | SOL/WSOL、USDT、USDC 复用三份共享图片，实际文件合计 14.0KB，并受 24KB 构建门禁保护 |
| 代币榜单 | EVM/Solana 共用“Musk节目单”三列紧凑榜单和详情弹层；标题栏右侧支持手动刷新，点击后立即复用当前 Manifest entry 请求对应链的 token-ranking JSON，加载期按钮禁用并旋转；组件、基础样式和响应式覆盖保持在同一独立异步 chunk，避免异步基础规则覆盖移动端规则；图片先显示固定尺寸的币符占位，接近真实视口后才赋值 `src`，异步解码且全局最多并发2张。移动端整卡打开详情，购买/复制保持独立；购买按钮为主色文字的朴素样式；入口图标以中性色/主色区分收起与展开状态 |

### Solana、流动性与交易记录

| 能力 | 当前状态 |
| --- | --- |
| Solana Swap | 独立动态 runtime、注入钱包、token/balance、muskcloud quote/swap/token、Jupiter Price v3 估值、风险、wrap、K 线和本地历史已接入；初始最优路径搜索期间 CTA 明确禁用，已有可用报价的后台刷新不阻断提交；Token-2022 交易详情不展示“转账费”提示项；Solana 钱包发现、连接、账号切换、签名/拒签及小额交易已由用户确认完成人工验证 |
| EVM 流动性 | BSC V2/V3 添加、查询、移除、V3 收益领取/空仓位销毁、已有 V3 NFT increase；Pancake/Uniswap/FSTSwap adapter 已接入。Base 合约调用在未提供安全 gasLimit 时先通过钱包 `eth_estimateGas` 并加 20% buffer，避免 V3 添加流动性被钱包按过低 intrinsic gas 提交。页签、V3 模式/区间及移除比例的关键选中态均有不依赖 `color-mix()` 的主题 token 基础样式。统一错误框限制在容器宽度内并支持任意长词换行；隐藏 calldata/URL/版本元数据的同时保留安全的 `Details`，待处理请求使用国际化短文案。交易提交结果及 hash 只通过全局链上通知展示，不在添加/移除面板内重复显示 |
| 交易设置 | 手动/自动滑点、默认自动偏好、超过 10% 的 warning 交易按钮、交易速度、节省 Gas、钱包能力检测和持久化已完成；已连接钱包与当前项目链不一致时，EVM Swap 主交易按钮在连接钱包前置层直接禁用并显示“网络不一致”，不会进入提交会话或拉起钱包请求；EVM Swap 设置提供“接收地址”开关及“允许指定其他接收钱包地址”说明，RouteFi 可填写经 checksum 校验且非零的输出接收地址并支持一键使用当前钱包，FourMeme / Flap / OpenFour 内盘模式则将该开关显示为关闭且禁用而不清除用户偏好；移动端设置弹层会随 `visualViewport` 在软键盘弹起时收缩，并将自定义滑点输入框保持在可视区域内；档位由 `aria-pressed`、开关由 `aria-checked` 驱动基础 token 样式，滑块使用实体白色与边框，在旧 WebView 不解析或错误渲染 `color-mix()` 时仍能明确显示选择；Liquidity 不使用自动滑点 |
| 交易反馈 | 全局交易 toast、区块浏览器跳转和本地交易历史；toast 统一移除 description 小标题，Native/Wrapped Native 包装与解包通知的主标题统一显示“交易”；交易 hash/receipt 会回写同一记录状态，自定义接收地址 RouteFi swap/batch 的 toast 与本地记录以统一规则省略实际接收地址，保留完整悬停信息和复制值，复制按钮紧跟地址右侧 6px 并水平对齐 |
| 交易记录页 | `/transactions` 共用真实接口页面，按当前钱包和链分页读取；相同完整时间戳合并为一行，金额保持接口序列倒序；支持断开、加载、空、失败重试和浅色主题可访问颜色 |

## 技术与质量状态

- 技术栈：Preact 10、TypeScript 5、Vite 7、viem 2、`@solana/web3.js` 1、Vitest 4、Playwright 1，包管理器为 pnpm。
- 2026-07-28 BSC V2 子币切换报价已修正：RouteFi 存在有效输入金额时切换到带 `v2Routing` 的代币会保留当前编辑侧金额、清空派生侧旧值，并等待当前 V2 模式与池类型识别完成后自动重新报价，不再要求用户修改金额触发。实测补充发现 RouteFi 首次金额刷新可能与 V2 模式识别并发，旧任务在停止后迟到返回 `NO_ROUTE` 会覆盖已经成功的 V2 报价；刷新运行时现已禁止 stopped 任务写入 unavailable/error/金额和报价状态，回归用例固定覆盖“旧 RouteFi 失败晚于 V2 成功”的时序。Token List 变更指纹和 selection identity 同时纳入 Router、附加 Base 与版本信息，历史缓存中同地址代币补充或更新 `v2Routing` 后也会刷新选中 token 并重新识别模式。
- App、EVM、Solana 和 shared runtime 已按生态拆分；无钱包首屏不静态加载 EVM/Solana 业务 runtime。进入 EVM 后由 `EvmShell` 立即预取当前 Swap 路由；Solana 首先渲染无 SDK Swap core，Connection、余额和提交 runtime 按钱包/交互路径加载；EVM/Solana 的 Swap 主面板共用 `SwapPanelView`。
- Solana 自定义 Mint 的 Token Program 由轻量 `getAccountInfo` 在导入和首次报价时核验并按 Mint 缓存；历史自定义代币选中后会自动补全 `isToken2022`。Token-2022 交易从 quote 到 swap 复用同一识别结果，关闭不兼容的 Jupiter platform fee/fee account。NVDAx、CRCLx、QQQx、TSLAx 四个 xStock Mint 已只读确认均属于 Token-2022。
- EVM 列表余额预取保持独立动态 runtime，不进入 `SwapPage` 静态 viem/Multicall 依赖图；选择器通过内存快照订阅渐进展示余额。Solana 继续复用既有页面级列表余额预取、请求去重和交易后强制刷新实现。
- 全局 CSS 按 tokens/base/primitives/components/utilities 分层，榜单、弹层扩展样式和交易记录路由样式异步加载；初始 CSS 受 11.5KB gzip 门禁保护。
- 2026-07-25 Swap 输入币余额门禁已前移：余额已知不足时 CTA 直接禁用并显示“余额不足”；用户在余额读取期间先点击时，同一提交会话只等待既有读取，余额返回后再次按当前支付金额校验，不足即终止，RouteFi、Native Wrap 和内盘均不会进入交易构造、Gas 预估或钱包请求。全量 244 个测试文件/1629 项测试与生产构建通过；Chrome 连接钱包实测超额输入后 CTA 为禁用状态、无 `aria-busy` 且控制台无 warning/error。
- 2026-07-25 Swap 主交易按钮状态已统一：EVM 与 Solana 的 disabled、路径搜索和交易 loading 均使用主题灰阶背景和文字，不再保留可点击的强调色或警告色；真实 loading 继续保留旋转反馈、`aria-busy`、结构禁用和 wait 光标。初始 CSS 为 10,188B/9.95KiB gzip，仍低于 11.5KiB 硬门禁。
- 2026-07-26 品牌 M Loading 已收敛为共享 `BrandLoader`：支持数值尺寸、场景化无障碍标签，小尺寸自动隐藏进度条。授权管理、生态/路由懒加载、公告、K 线、代币导入、风险空态及流动性整块等待区已移除可见加载文案并复用该组件；按钮交易阶段、行内报价/税率/余额、节点检测和骨架屏继续保留原有紧凑反馈。
- 2026-07-25 加载优化复核完成：生产 HTML 按静态数据环境变量提前建立 origin 连接；EVM 金额框在 `pointerdown` 时并发预取交易详情、selection orchestrator 与 RouteFi route discovery，预取不发业务请求且不改变 Seed/Handler 调度。生产构建仍为 1000 个模块，App 静态闭包 15.51KiB、SwapPage 19.73KiB/静态闭包 60.51KiB，viem+crypto 保持 59.75KiB；BSC 未授权/已授权 Fast 4G + 4× CPU 各 3 次复测均无 forbidden resource、console error、LCP 前 viem/crypto、横向溢出或 Core 后大 runtime burst，耗时明细只保存在本地 `.tmp`。
- 生态 runtime 下载期间继续保留与最终 Swap 主卡同尺寸的骨架，M loader 通过 fixed viewport 层相对可视屏幕居中；品牌阶段并行等待生态壳、当前路由组件、当前生态语言包及 quick RPC，Header 仍可切换语言和主题。首次 render 直接使用预加载的路由组件，不再追加只有文本的二次 `Loading`。EVM/Solana 不设置人为最短展示时间；系统启用“减少动态效果”时，品牌跑线、Banner 流光、节目单刷新旋转和数据骨架脉冲等功能性 Loading 仍保留原动画。`pnpm run build` 已直接包含严格首屏 runtime 边界检查，单独构建生产包不会跳过加载预算。
- 2026-07-23 EVM 共用运行时优化阶段 0 完成：正式测量现覆盖 BSC/Base 未授权、已授权及双向热切链，支持多样本中位数、Core→LCP/LCP 后资源与 viem/crypto 时机统计；Bundle 报告新增 vendor 闭包、小 chunk 和链专属模块归属。当前门禁口径为 SwapPage 20,981B/20.49KiB、LiquidityPage 15,284B/14.93KiB、SolanaShell 15,547B/15.18KiB、Solana 静态闭包 36,634B/35.78KiB、初始 CSS 10,015B/9.78KiB。LiquidityPage 新增 15KiB 硬门禁，BSC/Base 专属模块均未被 Swap 核心静态引用；3 次 Fast 4G 中位数下四个 EVM 场景 Core JS 均为 88,233B/86.17KiB、25 请求，证明 Base 与 BSC 继续共享同一 EVM 实现可行。最新口径统一见 [`performance-budget.md`](performance-budget.md)。
- 2026-07-23 EVM 共用运行时优化阶段 1 完成：RouteFi allowance 预载现在先以轻量 predicate 检查钱包账户、RouteFi 模式、当前链启用状态、ERC-20 输入和 selection readiness，再加载 allowance runtime；Native 输入直接视为 allowance ready。首屏自动化已禁止 BSC/Base 默认 Native 币对下载 `allowance-preload-runtime`，ERC-20 仍按链、账户、代币和 spender 单次读取并跨金额复用，链/账户切换及 receipt 后 stale/复查语义不变。74 项 Swap/allowance 定向测试、生产构建、Bundle 报告和 9 类首屏场景通过；当前 SwapPage 为 21,041B/20.55KiB，仍低于硬门禁。
- 2026-07-23 EVM 共用运行时优化阶段 2 完成：BSC/Base 的 App 静态描述成为 `SelectableEvmChainId` 唯一来源；新增最小 Typed Chain Registry，以编译期穷尽的逐链动态 import 加载 Registration，未知/非 selectable Chain ID 明确失败且不回退 BSC。首批 capability 固化 RouteFi、legacy/route-aware Handler、pool detection、BSC 内盘类型与 Base 市场候补差异，feature loader 等后续阶段迁移时再接入，现有页面和交易路径未改。8 项 Registry/网络定向测试、230 个单测文件/1485 项全量测试、TypeScript、lint、RPC、i18n、生产构建、Bundle 报告及 9 类首屏场景各 3 次测量全部通过；静态依赖图确认 Profile 不带入 viem/重型配置，BSC/Base 专属依赖不交叉，当前 SwapPage 为 21,033B/20.54KiB。
- 2026-07-23 EVM 共用运行时优化阶段 3 完成：Selection 已拆为本地判断、当前链 aggregate reads、RouteFi seed 和 Handler tax/reverse route runtime；BSC/Base Registration 各自提供 selection capability，Base 直接进入 RouteFi，不下载 BSC Handler pool detect、内盘 mode 或 raised token。无金额自动任务等待 Banner settled 后的下一层 idle，主动选币仍以 0ms 优先级加载并复用 capability Promise；活动金额的普通 quote 不再因初始 selection 重复发 Route refresh。230 个单测文件/1486 项测试、lint、TypeScript、RPC、i18n、生产构建、Bundle 与生产日志门禁全绿。3 次 Fast 4G 中位数下 Base 未连接 Core→LCP JS 为 11.70KiB、viem/crypto 为 0，Base 冷启动专属 forbidden resource 为 0；当前 SwapPage 为 21,173B/20.68KiB。
- 2026-07-23 EVM 共用运行时优化阶段 4 完成：公共读取和钱包 client
  改为 `createClient` 配合实际使用的 `viem/actions`，不再装饰完整
  public/wallet actions；RPC endpoint 健康统计、冷却、failover、batch、
  RouteFi direct `eth_call` 与交易语义保持不变。viem+crypto 从
  89,690B/87.59KiB 降至 61,184B/59.75KiB，完整 viem 静态闭包降至
  68,919B/67.30KiB。统一、自动和 codec/client 分包均完成 3 次
  Fast 4G + 4× CPU 对比；自动/codec 没有跨 BSC/Base 的一致 LCP 收益且
  增加字节或请求，生产保留统一 vendor。空金额 BSC/Base LCP 前
  viem/crypto 为 0；Core JS 仍为 86.47KiB、25–33 请求，留待后续阶段
  继续优化。
- 2026-07-23 EVM 共用运行时优化阶段 5 完成：BSC/Base 的 Gas、Token、
  RouteFi、Handler、Liquidity 差异收敛到按当前链/路由加载的 Feature
  Profile，Core Profile 统一链身份、原生币、区块间隔、explorer、wrapped
  native、市场候补和 RPC policy；RPC endpoint URL 仍只存在于独立 JSON。
  Swap、Liquidity、钱包和交易状态机继续完全共用，Liquidity 通过 Profile
  创建通用 V2/V3 Adapter，不再维护协议空壳 wrapper。新增完整性测试与
  “仅 RouteFi + 标准 V2/V3、无 Handler”测试专用虚拟链，确认增加标准
  EVM 链主要是补配置和真实差异策略。231 个测试文件/1490 项测试、lint、
  TypeScript、生产构建和严格首屏边界均通过；Control Chrome 实测 Base
  Swap/Liquidity 正常、控制台无 warning/error。当前 SwapPage
  21,144B/20.65KiB、LiquidityPage 14,364B/14.03KiB。
- 2026-07-23 EVM 共用运行时优化阶段 6 完成：BSC/Base 同链轻量
  Feature Profile 合并为单个链级配置 chunk，Registration/selection capability
  继续独立，Base 冷启动不回流 BSC pool detection。通用 UI 与 Handler
  context 的手工分组实验会增加静态请求或总字节，生产保持自动拆分。
  EVM 主内容后按 800/1200/1600/2000/2400/2800ms 分散 token list、
  RouteFi Seed、榜单、公告、余额预取和 full RPC probe，用户意图仍可立即
  提升优先级；测量脚本新增 20KiB runtime/100ms 同窗硬检查。最终 3 次
  Fast 4G + 4× CPU 测量无 forbidden resource、console error、横向溢出或
  大 runtime 同窗启动，LCP 中位数为 2984/2992/2948/3020ms。Control Chrome
  验证 Base Swap/Liquidity 正常且无 warning/error。当前严格 gzip 口径为
  SwapPage 21,159B/20.66KiB、LiquidityPage 14,372B/14.04KiB、
  viem+crypto 61,184B/59.75KiB、Solana 静态闭包 36,782B/35.92KiB；
  `pnpm run check:full` 全量通过（231 个测试文件/1490 项单元测试、
  25 项 Chromium E2E）。
- 2026-07-23 EVM 共用运行时优化阶段 7 完成：Banner 首屏静态数据 client
  只保留 Manifest/Banner schema 与缓存，token list/榜单 parser、hash 和
  resource 后移到共享 `token-resource`，继续复用同一 Manifest in-flight
  与 60 秒快照；`SwapBanner` 去除仅为 `memo` 引入的 compat，Tooltip portal
  renderer 改为首次 hover/focus/touch 意图加载。生产构建转换 960 个模块，
  当前 SwapPage 21,126B/20.63KiB、LiquidityPage 14,281B/13.95KiB、
  Solana 静态闭包 36,760B/35.90KiB；BSC/Base Core JS 分别降至
  88,484B/86.41KiB 与 87,926B/85.87KiB，较阶段 6 各减少约 4.36KiB。
  1490 项单元测试、lint、TypeScript、生产构建、Bundle/首屏硬门禁及 9 类
  首屏复测通过；Control Chrome 实测 Base Swap 无 warning/error、无横向
  溢出，首次 Tooltip 意图前不加载 portal、交互后独立加载并正常显示。
- 2026-07-25 PGP 生产入口已原子启用：Chain ID `860621` 的 descriptor、
  AppChain、Typed Registry、三个公共 RPC、RouteFi、PGPSwap V2、
  chain-specific Multicall3 与 funded Handler 已在提交 `f278377` 同步
  接入；链、Native PGA 与 WPGA 使用 `pga.webp`，`pgp.svg` 只用于
  Explorer。PGP 风险与 K 线能力关闭，现价使用 BTCD stable-anchor
  fail-closed。241 个测试文件/1584 项测试、完整 `pnpm run check`、
  生产 Bundle 及 12 类 PGP 冷启动/双向热切链场景各 3 次均通过，
  无 forbidden resource、控制台错误、横向溢出或大 runtime burst。
  Control Chrome 已确认入口、图标、默认币对、能力隐藏和 BSC ↔ PGP
  切链；隔离钱包环境实时报价正常。TokenPocket 连接态随后也以
  `0.1 PGA` 完成只读报价复核，余额、默认 Gas 档、节点状态和交易就绪
  状态正常，浏览器控制台无 warning/error。全部真实钱包写入仍列入
  [`manual-verification/pgp-chain-mainnet.md`](manual-verification/pgp-chain-mainnet.md)，
  完成前不标记最终生产可用。
- 2026-07-25 X Layer 生产入口已原子启用：Chain ID `196` 的 descriptor、
  AppChain、Typed Registry、四个生产 RPC、OKB/WOKB/USDC/WETH、
  RouteFi、funded internal-anchor Handler、Gas、风险/K 线能力、资产映射
  与五个 V2 已同步进入运行时。QuickSwap Algebra V3 只作为 RouteFi venue，
  不进入 Liquidity；未知 venue 使用“交易路径”中性回退，Honeypot 在
  X Layer 保持禁用。
- Handler 地址为 `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`，
  部署交易为
  `0xd5e850da1a909197a577f2fac528f73fcb5cfddb5f6f54077e87fa0e8e1d3e40`，
  充值交易为
  `0xb646bdc216700921d1b49adab133090a96f84cb96b1cfba1da633e541799b05f`。
  owner、15,321-byte runtime、非代理槽、精确 `0.001 OKB` 余额以及双 RPC
  真实余额三阶段测税均已复核，测税返回 `statusBits=7`、
  `failedStage=0` 且余额不变。
- 本次最终回归通过 244 个单元测试文件/1,615 项单元测试与 32 项
  Chromium E2E；lint、TypeScript、RPC、i18n、静态资源、CSS 兼容、
  生产构建、Bundle 和严格首屏边界全部通过。`evm-profile-xlayer`
  为独立动态 chunk，六条生产 EVM 链的专属 Profile 均无 App 静态引用。
  52 类 Fast 4G/热切链场景全部通过，其中 X Layer 未授权/已授权冷启动
  及其与 BSC/Base/Ethereum/Arbitrum/Solana 的 12 类双向场景均无
  forbidden resource、应用控制台错误、横向溢出或大 runtime burst。
  Control Chrome 已确认 X Layer 网络入口、默认 OKB → USDC、本地图标、
  RPC 状态以及五个 V2 入口。
- 2026-07-25 X Layer 接入后的四项加载优化已完成：EVM 资产清单按链/
  钱包、Token、Pool 拆分，EVM 文案拆为核心与 deferred 两层，Liquidity
  写入/V3 初始化/错误字典改为真实提交或失败路径加载，Footer、节点状态和
  Tooltip 改为 delayed idle/用户意图加载。当前 `EvmShell` 入口与静态闭包
  为 `7.45/27.02KiB`，`LiquidityPage` 为 `12.12KiB`，初始 CSS 为
  `9.90KiB`。X Layer 移动端已授权 Fast 4G + 4× CPU 三次复测的 Core JS
  为 `81.69KiB`，较优化前减少 `6.03KiB`，Core Ready/LCP 中位数为
  `1995/2864ms`，三次 CLS 均为 `0.0007`。完整 `pnpm run check` 通过
  244 个文件/1,615 项测试；Control Chrome 已确认 X Layer Swap、
  Liquidity、移动端无横向溢出、延迟 Footer 与首次意图 Tooltip，控制台
  无 error。
- 2026-07-25 继续收敛当前功能的图片传输与发布体积：全部 DEX/Pool 图标
  按实际 16px 展示缩放到最长边 64px，Logo、PGA、Solscan、FIST、USD1、
  USDT 和 DAI 同步按最大展示密度收敛；公开图片由 267.84KiB 降至
  151.58KiB，减少 116.26KiB（43.41%），其中 Pool 图标减少
  86.09KiB（76.40%）。钱包环境探测弹层保留完整网络文字与状态，但使用
  固定尺寸占位，探测完成前不再并发下载七条网络图标；静态资源门禁已同步
  收紧到 Pool 64px、Chain 96px、Token 112px。`pnpm run check` 全链路
  通过（244 个单测文件、1,624 项测试），6 项相关 Chromium E2E 通过。
  Control Chrome 因本机 Chrome 未运行而未接管，本轮视觉与交互回归由
  仓库 Playwright Chromium 完成。
- 2026-07-25 修复 X Layer `USDC -> WOKB -> NIUMA` 兑换路径第二跳缺少
  DEX 图标：用户提供的 NIUMA 合约经两个 X Layer 官方 RPC 验证为
  18 decimals、非代理的非空 ERC-20；固定区块 `66,190,226` 的 RouteFi
  返回 `venueKey=0x4d54bdd82a67337865f543b126a788ce9b0fdfc11131e8a56134692fda52f854`，
  对应 pool 的 Factory 与已冻结 DYORSwap V2 Factory 一致。该 key 已加入
  X Layer 链级 venue metadata，复用 `/assets/pools/dyorswap.webp`，未知
  venue 的中性降级逻辑保持不变。
- 2026-07-25 完成 PGP TokenPocket Type-0 最终兼容修复与真实钱包闭环。
  根因不是合约或代码未热更新，而是 TokenPocket 自定义链确认页会获取自己的
  Gas 选项，并按选中项是否含 `maxFeePerGas` 再决定最终签名类型，从而覆盖
  标准请求中的 legacy 配置。共享 PGP 提交器现显式发送 `chainId=0xd21cd`、
  `type=0x0`、完整 `gasPrice` 与 120% buffer `gas`；仅对 TokenPocket 附加
  其识别的 legacy `gasList` / `selectedGas`，其他钱包仍只接收标准字段。
  本地 `3000` 端口已通过 PGA → FIST
  `0x564f26d7b6abc58218a641bdf90241d20f6c069cc3d4b768f3e225b98335805c`、
  FIST Approve
  `0x5dfd982b9f4c8f2c78692d507f3c6348e9a24060feab5f808f88bf63f0bbeb0b`
  与 FIST → PGA
  `0xa2683bc324ea50907f8e8091b60f5fb2ff80dcaed4f67daad042489e1c1df6f8`
  三笔真实写入；receipt 均为成功，RPC 返回均没有 Type-2 与 EIP-1559 fee
  字段，授权与交易不再出现 `rlp: expected input list for types.txdata`。
- 2026-07-25 第二次修复 PGP 真实钱包 Type-2 误签问题：钱包 Provider 对
  PGA → FIST 的预估与最终确认返回
  `rlp: expected input list for types.txdata`，而相同固定 Route、账户、
  value、calldata 与 `25 gwei` `gasPrice` 在三个生产 RPC 均成功估算为
  `413,361`，确认不是 FIST、池或 SwapExecutor revert。PGP `AppChain`
  现显式设置 `supportsEip1559=false`、`transactionType='legacy'`。首次修复
  虽已在本地 3000 端口实际加载，但仅给 Viem 指定 `type='legacy'`，未保证
  每笔 Approve/Swap/Wrap/Unwrap/流动性交易都在钱包前补齐 `gasPrice` 与
  `gas`，也仍可能触发 Viem 的 `wallet_sendTransaction` fallback，因此未彻底
  解决。现改为共享 PGP legacy 提交器：公共 RPC 补齐 Gas Price、预估并按
  120% buffer 冻结 Gas Limit，随后直接发送 legacy fee shape 的
  `eth_sendTransaction`，并移除 `maxFeePerGas`、`maxPriorityFeePerGas` 和
  `accessList`。该标准层修复后来确认仍会被 TokenPocket 确认页覆盖，已由
  上述钱包兼容层补齐。PGP 同时强制禁用 EIP-5792 batch；确定性合约 revert
  仍不会换节点。
- 用户已明确保留真实钱包写入验收自行后续执行；前端接入与只读生产门禁
  已完成，真实 Swap、Approve、Wrap/Unwrap 和五个 V2 添加/移除仍按
  [`manual-verification/x-layer-mainnet.md`](manual-verification/x-layer-mainnet.md)
  逐笔确认，完成前不把这些写入闭环标记为已验收。
- 2026-07-25 PGP Handler funded 阶段完成：充值交易
  `0x527fb937aa7604e23f1a9b2439ea5af7c1d836cc86354c01f4b53559377decd4`
  已通过 PGP Explorer API 与三个 RPC 复核。发送方为已核验 owner
  `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，收款方为 Handler
  `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`，交易为 calldata 为空的
  精确 `10 PGA` Native 转账，当前余额也精确为 `10 PGA`。三个 RPC 上
  使用真实余额执行 FIST 买入、反向卖出、转账三阶段只读测税均返回
  `statusBits=7`、`failedStage=0`，调用前后余额不变；部署与 funded
  门禁全部通过，随后已完成生产入口原子启用。
- 2026-07-25 PGP Handler 部署阶段完成：用户提供的 checksum 地址
  `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 与部署交易
  `0x204cd8ea6b57814ad904472460856363b3a60bb83bc4f0ef739d3e75ff2aeb18`
  已通过 PGP Explorer API 和三个 RPC 复核。交易为成功的直接创建，
  17,294-byte creation 与本地候选完全一致；注入 immutable owner 后的
  17,211-byte runtime hash 为
  `0x54d221dbb339819e59156c8f4146696a747c4dda2acaa1c418062e84ac563d42`。
  deployer/owner 一致、nonce 地址推导一致、EIP-1967 三槽为零、部署后
  stable-anchor 价格通过；当时余额为 0 PGA，生产入口保持关闭。
- 2026-07-25 PGP Phase 5 stable-anchor Handler 候选完成：固定 PGP Chain
  ID、WPGA、BTCD、FIST、PGPSwap Factory 与 BTCD Proxy 依赖 runtime，
  以用户批准的 `1 BTCD = 1 USD` 作为纯展示信任锚；Proxy/implementation/
  ProxyAdmin 漂移、最低 100,000 BTCD、Factory `getPair` Pair 关系、零
  reserves 和 500 bps 三池偏差均 fail-closed。Solidity 0.8.34、viaIR、
  optimizer 200、Paris EVM 编译产物 runtime 为 17,211 bytes；真实依赖、
  state override 价格矩阵、安全 Harness、固定 10 PGA 三阶段测税和 8 项
  提款保护测试通过。空部署记录保持 `handlerAddress=null`，未部署、充值、
  签名或广播交易；下一步必须由用户部署并精确充值后才能进入生产原子启用。
- 2026-07-24 PGP Chain 接入已完成 Phase 1–4 候选工作：按链
  Multicall3、未进入生产 Registry 的 Core/Token/Gas/RouteFi Profile、
  PGPSwap V2 共享 Adapter、风险/K 线 capability 门禁和本地资产分工均已
  落实；链、Native PGA 与 WPGA 使用 `pga.webp`，`pgp.svg` 仅用于
  Explorer。三个 RPC 的 CORS、Chain ID、Batch、legacy Gas、runtime、
  ProxyAdmin、Factory/Pair、最低流动性和交叉偏差只读门禁通过；1573 项
  单元测试、lint、TypeScript、i18n、静态资源、生产构建及首屏边界通过。
  生产 descriptor、Registry、RPC 和网络入口保持不变，下一门禁为 BTCD
  stable-anchor Handler 候选；未部署、充值、签名或广播交易。
- 2026-07-24 EVM 共用运行时优化阶段 8 完成：Registration 与目标链
  Profile chunk 同步发起，去掉启动阶段的串行网络往返；非英文 runtime
  语言包直接动态导入目标模块，删除中间 `locale-module-loaders` 请求并
  加入严格构建防回归。首次进入和每次切换 EVM 网络仍立即执行最多2节点、
  1400ms截止的 quick selection；全量4样本测速只在目标链主要内容和
  Banner settled 后至少2800ms进入 idle，交易记录不预取 Profile。
  18类场景各3次 Fast 4G + 4× CPU 复测无 forbidden resource、console
  error、横向溢出或大 runtime 同窗启动；Ethereum Core JS 为86.35KiB，
  未授权/已授权 Core Ready 中位数为2011/2021ms。
- 2026-07-24 旧设备兼容由单点修复升级为主动门禁：共享弹层不再依赖
  `:has()` 锁滚动或移动端居中，根节点状态类会随组件生命周期锁定并恢复
  根节点/body 滚动；公告 mask、动态视口、`overflow: clip` 和
  backdrop blur 均要求兼容回退。网络、代币、图表周期和流动性档位补齐
  ARIA 状态，关键选中态不再依赖 `color-mix()`。新增 CSS/TSX 构建门禁及
  360×740、390×844、768×900、1280×900 视觉回归矩阵，覆盖公共公告入口、
  设置弹层边界、关闭图标居中、选中态和背景滚动锁；兼容约束未引入新的
  依赖或业务 runtime。
- 2026-07-24 默认 Gas 展示与周期刷新完成：节点返回值先按 Wei 向上取整
  增加 3% 并写入共享缓存，设置弹层把该默认 Gas Price 四舍五入展示到
  最多 3 位小数，内部 Wei、原生币预算和交易参数保持同一已上浮完整值；
  用户选择默认档且金额有效时，`eth_gasPrice` 与 Handler 当前价进入同一
  链级 scheduler tick 并行刷新，强制绕过普通 15 秒缓存，固定档不轮询，
  节点失败保留最近成功值且不阻断价格刷新。237 个单测文件/1533 项单元
  测试、30 项 Chromium E2E、lint、TypeScript、生产构建和 Bundle/首屏
  门禁通过；Control Chrome 在 Ethereum 实际钱包上下文确认默认值显示为
  `0.12`，360×740 下设置弹层、Gas 档位和页面均无横向溢出且控制台无错误。
- 2026-07-24 完成公开图标与图片资源优化：SVG 保持不变，适合无损转换的
  PNG 与需缩放的 JPEG 迁移为 WebP，现有 QuickSwap AVIF 继续作为可选增强；
  BNB、ETH、USDT、USDC、WETH、DAI、SOL 等完全重复资源收敛到
  `/assets/shared/` 并由各链复用。公开图片从 98 个、748.79KiB 收敛为
  83 个、267.92KiB，减少 480.88KiB（64.2%）；PGP/PGA/PGPSwap/FIST/BTCD
  与 X Layer 链图、USDC、五个池图候选均已纳入计划和静态资源门禁。
  `check:static-assets` 现同时校验 PNG/JPEG/WebP/AVIF 文件签名、尺寸、
  字节、完全重复内容、运行时引用和未声明闲置资源；62 项资源定向测试、
  TypeScript、生产构建和首屏门禁通过。Control Chrome 确认 Logo、ETH、
  USDC、榜单与 Footer WebP/共享图片正常解码，无控制台警告/错误和横向溢出。
- 2026-07-22 已执行 `pnpm run build`：TypeScript、Vite 构建、静态图片预算与内部 RPC 泄漏检查通过，934 modules transformed；严格首屏 runtime 边界检查报告 Solana 静态闭包36.01KB，较36KB硬门禁高0.01KB，公告仍未回流首屏闭包或初始 CSS。当前关键产物严格门禁口径 gzip：SwapPage 21.11KB、SolanaShell 15.16KB、Solana 静态闭包36.01KB、初始 CSS 9.72KB；Vite 展示 App 7.57KB、EvmShell 6.53KB，公告 JS/CSS 后置 chunk 分别为4.22KB/0.82KB，最新预算口径以 [`performance-budget.md`](performance-budget.md) 为准。
- 2026-07-22 全局公告前端已完成：1419 项单元测试、lint、RPC 配置、i18n、TypeScript、静态资源预算与生产日志通过；本地内容寻址 fixture 保留第 5 条长公告。Control Chrome 覆盖 1310×900 桌面与 390×844 移动端，确认弹层高度均精确为视口 60%、标题竖线与时间线零偏差对齐、正文区水平内边距为 0、日期为 12px 且无最小高度、长内容独立滚动、标题固定、中央定位和背景滚动锁；浅色与深色主题均确认最新节点、日期及其到第二节点的首段轨道使用主题强调色，首段长度会随最新长公告高度动态连接两节点中心，其余轨道、历史节点及历史日期使用低对比度主题色，控制台无错误。此前的遮罩不可关闭、首屏网络弹层阻塞及阅读记录刷新去重验证继续有效。完整 E2E 为23/24通过，剩余 `solana-swap.spec.ts` 的既有“路径摘要不含 Jupiter”断言与当前路径箭头协议文字行为不一致，不属于公告改动；当前全量检查剩余 Solana 静态闭包超预算0.01KB，公告 feature 未进入该闭包。
- 2026-07-22 开发环境静态 JSON 数据源已从强制 `/testResources` 切回 `VITE_STATIC_DATA_BASE_URL` 配置的线上服务，生产配置行为不变；线上 Manifest `schemaVersion=2` 且包含 announcements entry，当前公告 payload 为合法空列表。31 项静态数据/公告定向测试、1419 项全量单元测试、TypeScript、lint、RPC、i18n、静态资源与生产日志检查通过；Control Chrome 确认开发页面 Banner 图片从 `https://app.muskswap.club/data/**` 加载、公告弹层显示“暂无公告”且控制台无警告或错误。完整 `pnpm run check` 仍只剩已记录的 Solana 静态闭包36.01KB超出36KB门禁0.01KB。
- 本地首屏测量固定覆盖 52 类 profile：桌面/移动无钱包、六条 EVM 链未授权与已授权冷启动、EVM 链间热切换、Solana 冷启动及 Solana↔Ethereum/Arbitrum/PGP/X Layer；全部场景无禁止 chunk、应用 console error、横向溢出或 Core 后 20KiB runtime 同窗启动。时序明细只保存在 `.tmp/first-screen-load-latest.json`。
- RouteFi 原生币 MAX 当前按 2,500,000 gas 初始安全预算预留费用；route-specific 成功预估会在当前会话以额外 10% headroom 收敛预算，最终交易仍必须通过实时 `eth_estimateGas`。
- 2026-07-21 合约错误统一解析改动的 86 项定向单元测试、TypeScript、全量 lint 和 i18n 均通过；全量单元测试为 1369/1372 通过，剩余 3 项仍是仓库既有静态数据 fixture 与 manifest SHA-256 不一致（BSC token list、BSC ranking 及 banner 联动校验），与本轮错误解析无关。
- 2026-07-21 移动端设置弹层键盘适配的 25 项定向单元测试、TypeScript、全量 lint、i18n 和生产构建门禁通过；Chrome 以 390×844 → 390×520 模拟软键盘压缩后，设置弹层底部跟随至 520px，自定义滑点输入框位于 375–391px 可见区域。全量单元测试为 1370/1373 通过，剩余仍是上述 3 项既有静态数据 hash 不一致。
- 2026-07-21 “Musk节目单”标题及手动刷新按钮改动的 7 项定向单元测试、TypeScript、全量 lint、i18n 和生产构建门禁通过；Chrome 390×844 移动端验证标题、右侧 36px 图标按钮及刷新交互正常。全量单元测试为 1371/1374 通过，剩余仍是上述 3 项既有静态数据 hash 不一致。
- 2026-07-21 首屏加载优化已完成：品牌 Loading 等待 EvmShell 与 quick RPC 测速（1400ms截止），Banner feature/数据在品牌阶段预取，完整 RPC 测速等待 Banner settle 后后台执行；Banner、榜单和 RPC 启动相关的成对模块分别合并为单个 feature 请求。五类本地 Fast 4G/CPU 限速首屏 profile 均通过，无禁止资源、console error 或横向溢出；定向29项测试、TypeScript、lint、i18n、构建和严格首屏边界门禁通过。全量单元测试为1375/1378通过，剩余3项仍是上述既有静态数据 fixture hash 不一致。
- 2026-07-22 Loading 动画回归继续修正：撤销600ms人为等待，品牌入口仍只等待真实 runtime 与 quick RPC；`prefers-reduced-motion` 下不再把功能性 Loading 降级为透明度呼吸，恢复品牌跑线、Banner 流光、节目单刷新旋转和数据骨架脉冲的完整原动画。Chrome 在系统减少动态开启时实测品牌跑线、节点与进度条分别保持 `mLoaderRace`、`mLoaderDot`、`mLoaderMeter` 1.7秒无限动画，退出后无控制台错误；37项定向测试、TypeScript、lint、i18n、生产构建、严格首屏边界与五类首屏测量通过。全量单元测试为1376/1379通过，剩余3项仍是既有静态数据fixture hash不一致。
- 2026-07-22 RouteFi 专家模式已接入：开关仅位于 EVM Swap 设置，接收地址异步使用 viem checksum 校验并拒绝零地址；recipient 不影响询价，只参与 FinalQuote/readiness/提交 identity，地址变化会废弃旧 calldata，普通、授权后重建和 EIP-5792 路径保持一致。专家成交 toast/本地历史展示实际接收地址；EVM/Solana 风险入口统一为“风险检测”并保留 severity 颜色。119 项相关回归、lint、i18n、生产构建与五类首屏测量通过；全量单测 1385/1388 通过，剩余 3 项仍为既有静态 fixture hash 不一致。
- 2026-07-22 修复钱包拒签与金额输入：专家 RouteFi 及普通发送在用户取消钱包请求后会回到 `previewReady` 并释放提交会话，CTA 可立即再次交易；金额受控输入会把 `00000.1` 等冗余前导零格式规范化为 `0.1`，同时保留 `0.` 和小数末尾零。85 项定向测试、TypeScript、lint、i18n 和生产构建门禁通过；全量单测 1391/1394 通过，剩余 3 项仍为既有静态 fixture hash 不一致。
- 2026-07-22 修复 common 币对测税状态与接收地址展示：USDT→BNB 等 common→common RouteFi 组合同步归零，不再加载 Handler 测税 runtime 或短暂显示“测税中”；成交 toast 与历史记录统一省略接收地址，同时保留完整悬停信息和复制值，地址与复制按钮水平居中对齐。12 项定向测试、TypeScript、lint、i18n、生产日志和构建门禁通过；Chrome 实测 USDT→BNB 从输入到报价全程未出现“测税中”、税率为买/卖/转 0%，历史记录接收地址与复制按钮中心偏差为 0px。全量单测 1393/1396 通过，剩余 3 项仍为既有静态 fixture hash 不一致。
- 2026-07-22 完成交易反馈和旧移动浏览器兼容修复：历史记录与链上 toast 的复制按钮紧跟省略地址右侧 12px；`Pancake: TRANSFER_FAILED` 的字符串与 ABI 编码形式统一输出可调整滑点/数量的国际化说明；设置弹层为 `color-mix()` 不兼容设备补充主题 token 背景、轨道和滑块回退。84 项相关测试、TypeScript、lint、i18n、生产日志与构建门禁通过；Chrome 390×844 实测选中态和三个设置开关均可见，历史接收地址实际间距 12px、垂直中心偏差 0px且无控制台警告。全量单测 1396/1399 通过，剩余 3 项仍为既有静态 fixture hash 不一致。
- 2026-07-22 接收地址复制间距由 12px 收紧为 6px，历史记录与链上 toast 继续共用同一地址行样式，完整地址、悬停信息和复制值不变。28 项定向测试、TypeScript、lint 和生产构建门禁通过；Chrome 实测历史记录地址与复制图标实际间距 6px、垂直中心偏差 0px，且无控制台警告。
- 2026-07-22 品牌启动与合约错误链路继续修正：错误解析器可穿透钱包常见的 `cause.data.originalError`、`rpcError` 和 `innerError` 包装，确保 `Pancake: TRANSFER_FAILED` 命中国际化提示；当前生态语言包、首个路由组件和 quick RPC 均纳入品牌 Loading，路由组件以缓存初始值直接渲染，移除后续文本 `Loading`。品牌动画改为相对可视屏幕居中，加载 Header 复用正式主题控件。97 项定向测试、TypeScript、lint、i18n、生产日志、生产构建和 bundle 报告通过；Chrome 390×844 验证 loader 为 fixed/inset-0 居中规则、正式页面无二次 Loading，且无控制台警告或错误。全量单测 1398/1401 通过，剩余 3 项仍为既有静态数据 fixture 与 manifest SHA-256 不一致。
- 2026-07-22 Solana 交易详情与 CTA 状态完成对齐：兑换路径改用 EVM 同款单行长箭头轨道并在箭头上展示每跳协议，路径首尾固定使用用户实际选择的 token；SOL↔WSOL 展示 1:1 价格、直接路径并隐藏滑点；初始最优路径搜索期间 CTA 保持禁用，已有报价的后台刷新不受影响。37 项定向测试、TypeScript、lint、i18n、生产日志、生产构建和 bundle 门禁通过；Chrome 390×844 实测 SOL→WSOL 显示 `1 WSOL = 1 SOL` 与直接路径，SOL→USDT 搜索期间按钮为 disabled，完成报价后逐跳协议路径正常且无横向溢出。全量单测 1400/1403 通过，剩余 3 项仍为既有静态数据 fixture 与 manifest SHA-256 不一致。
- 2026-07-22 Solscan 区块浏览器图标替换为官方透明背景图，并在保持透明通道的前提下按静态资源门禁缩放至 256×255；2026-07-24 进一步转换为 `/assets/chains/solscan-logo.webp` 并同步交易反馈、历史记录及测试引用。
- ESLint 10 flat config 已接入 JavaScript、TypeScript、TSX 和 Preact Hooks 检查；格式规则与当前 WebStorm 代码格式保持兼容。
- 完整质量门禁为 `pnpm run check`（包含 lint）；发布前使用 `pnpm run check:full`。
- `pnpm run build` 只执行生产构建及相关门禁，产物保留在 `dist`，不会自动生成或移动 ZIP。需要发布压缩包时须显式执行 `pnpm run package:zip`；该命令不重新构建，会把当前 `dist` 压缩为 `musk4-yyyyMMdd-HH-mm-ss.zip`，校验 ZIP 根目录存在 `index.html` 后移动到 `D:\LAN Sharing\www\musk-4`。
- 生产部署基址固定为域名根路径 `/`；构建门禁会拒绝 `index.html` 中的 `./` 相对资源，确保 `/swap/`、`/liquidity/`、`/transactions/` 等尾斜杠地址仍从 `/assets/**` 加载资源；客户端会把这些地址标准化为对应路由。部署服务器仍需提供 SPA fallback。

- 2026-07-27 Swap 授权动作拆分与 allowance 生命周期已完成：Gas Saving 关闭时，授权操作只在连接、金额、余额、报价和 allowance 门禁通过且确有授权步骤时出现；无需 reset 为授权/交易左右两按钮，当前计划需要 reset 才显示上排重置/授权、下排交易的三按钮，其他拦截与已授权状态保持单一交易 CTA。每次点击由 `resetApproval`、`approve`、`swap` intent 唯一决定，授权确认后只复查并开放下一步，不自动交易。Gas Saving 开启且存在授权步骤时才使用 EIP-5792 原子批量，无授权步骤保持普通单笔 Swap。allowance 按完整上下文与 revision 缓存，精准授权或有限额度随 Handler 当前价共享 tick、按独立周期安静核对，最大无限额度跳过周期读取；未变化的安静核对不再通知 UI 或重启调度，稳定 allowance context 与 latest input 也避免金额/报价写回重复注册 Handler 任务。receipt、撤销授权、Gas Saving 切换和页面恢复触发明确刷新，点击路径不新增 allowance RPC。广播后的独立授权 pending 支持按步骤恢复、24 小时 TTL、20 条上限和损坏数据隔离。
- 2026-07-26 授权 UI 已按产品文案收敛：精准授权说明固定分为开启/关闭两行，并明确关闭后在交易时发起无限授权；RouteFi SwapExecutor 对用户显示为“MuskSwap交易路由”；授权管理作为设置的子页提供返回图标，关闭按钮退出弹层，返回按钮回到设置。授权记录复用代币头像，币符下方展示省略合约地址；授权类型与括号形式的授权方地址右对齐，授权额度位于撤销按钮左侧并按 K/M/B/T/Q 或科学计数法压缩。撤销确认层使用用户动作语义说明钱包请求，授权合约地址缩写且保留完整 title，当前额度与外层统一显示“无限额度”或压缩数值。390×844 实测无横向溢出。
- 2026-07-27 修复静态数据 hash 门禁：Banner 与 token list 仅在 Manifest entry hash 变化时请求并覆盖内容缓存，榜单手动刷新仍显式重取。Token List 已改为按字段能力解析：`schemaVersion` 可省略且不做版本匹配，任意 EVM 链可携带严格校验的 `v2Routing`。BSC 已完成单一 `ca/bsc/` Remix Workspace 迁移和独立 `V2RoutingHandler` 部署前候选：现有 `Handler` 源码与行为不变，新候选仅暴露三个冻结的只读方法，完整 runtime 为 10,731 bytes；隔离安全向量及三个 Token List 试点代币的 Exact Input、Exact Output、固定路径刷新和 Token/USD state-override 验证通过。该日记录的 `planned` 候选随后已完成独立部署、只读验收和前端接入，当前状态以本节 2026-07-28 记录及专项计划为准。新用户精准授权默认关闭，既有 `exact`/`unlimited` 偏好不迁移；250 个单元测试文件/1654 项测试、lint、TypeScript、RPC、i18n、生产构建、首屏与生产日志门禁通过。
- 2026-07-28 `evm-v2-child` 已完整接入统一 CTA allowance readiness：V2 ERC-20 在 Router allowance plan 未解析完成前保持单一禁用交易按钮，解析后复用 direct 两按钮、reset 三按钮、已满足单按钮和 Gas Saving 原子批量布局；Native 输入不增加 allowance 门禁。V2 cache-only 未就绪统一使用 `SWAP_ALLOWANCE_NOT_READY`，提交控制器会标记 snapshot stale、触发后台重建并避免展示通用失败。该接入不在按钮点击路径新增 allowance RPC。设置页授权管理同步纳入 BSC `0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4`，以“MuskSwap V2交易路由”归入 Swap 授权扫描和撤销白名单。

- 2026-07-28 授权 receipt 成功后的 CTA 恢复已加速：当前 allowance context 的链上复查快照进入 ready 后立即恢复 readiness，不再等待下一轮 scheduler 才结束“检查授权中”；stale/unknown 和上下文切换仍保持门禁。检查态按钮同步复用共享 loading 动画、`aria-busy` 和 disabled 语义。
- 2026-07-28 首屏加载优化第二阶段完成：三类 BSC 关键场景各 3 次 Fast 4G + 4× CPU 基线确认请求边界稳定，没有为减少表面请求数合并小 chunk；实测发现空 Banner 缓存确认后槽位被移除、远端 Banner 回填后重新插入，导致冷启动 CLS 约 `0.3565`。EVM/Solana 共享 Banner 现于空状态保留不可见的 `43/12` 固定槽位，未授权/已授权冷启动 CLS 均降至 `0.0007`，Base→BSC 热切换为 `0.0019`，且 forbidden resource、控制台错误、横向溢出和大 runtime burst 均保持为零。
- 2026-07-28 钱包拉起前交易预检已统一：BSC V2 Routing、内盘、native-wrap 和普通授权/Swap 与 RouteFi 共用钱包 Provider 优先的精确 payload Gas 预估及 20% GasLimit 缓冲，只有网络、限流、不支持方法等基础设施失败才回退公共 RPC，确定性 revert 不换节点也不拉起钱包；RouteFi 已准备的 gasLimit 保持单次预估。Solana `/solSwap` 响应现在严格要求 `lastValidBlockHeight`，钱包签名前使用当前 Connection 对原始版本化交易执行本地模拟并预留 10 个 block 的签名窗口；序列化发送显式保留 preflight、`confirmed` commitment 和 3 次重试，确认轮询超过有效区块高度立即停止，并将计算单元不足与交易过期映射为可操作提示。
## 当前未完成事项

- 当前无公告静态 JSON 对接待办；线上 Manifest 已启用该资源，当前 payload 为合法空列表，后续由管理员直接维护发布。
- Ethereum Mainnet 的代码、Handler、充值、生产 Registry、自动化、当前生产 Origin CORS 与 Chrome 只读验收已全部完成；Uniswap V3 mint/add liquidity 已完成一笔真实主网验证。剩余 RouteFi Approve/Swap、V2 add/remove 与 V3 increase/decrease/collect/burn 仍需用户逐笔确认完整目标地址和金额。
- Arbitrum One 的 Handler、充值、生产 Registry、RPC CORS、自动化与构建门禁已完成；真实钱包 RouteFi Swap 与 Uniswap V2/V3 Liquidity 写入仍需用户逐笔确认，详见 [`manual-verification/arbitrum-one-mainnet.md`](manual-verification/arbitrum-one-mainnet.md)。

Base 的生产 Origin/CORS、真实钱包切链以及小额 Swap/Liquidity 写入仍待人工验收，详见 [`manual-verification/base-mainnet.md`](manual-verification/base-mainnet.md)。任何真实主网写入都需要用户再次确认完整目标地址和金额。

## 当前事实源

- 产品与架构边界：[`project-rules.md`](project-rules.md)
- 共享能力和实现入口：[`frontend-reuse-guide.md`](frontend-reuse-guide.md)
- 运行时与分包边界：[`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md)
- RouteFi：[`routefi-onchain-integration.md`](routefi-onchain-integration.md)、[`routefi-protocol-pool-display.md`](routefi-protocol-pool-display.md)
- 静态数据后端契约：[`backend/static-json-data-backend-integration.md`](backend/static-json-data-backend-integration.md)
- 当前公告后端增量：[`backend/announcements-static-json-backend-plan.md`](backend/announcements-static-json-backend-plan.md)
