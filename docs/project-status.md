# MomoSwap 项目状态总览

更新时间：2026-06-25

## 当前定位

MomoSwap 当前是静态构建的 Web3 Swap 前端，核心目标是：

- 首屏打开快。
- 普通兑换当前走 RouteFi Onchain V1，由前端直连 `QuoteEngine` 询价、`SwapExecutor` 提交交易；`native <-> wrappedNative` 直连交易由 `native-wrap` 本地报价和 WETH9 wrapper 单笔交易处理；旧 RouteFi Java API 询价/签名/token list 代码已移除。
- FourMeme / OpenFour / Flap 内盘报价由前端直连合约处理。
- BSC-only `Handler` 合约已接入前端，用于批量池子类型检测、USD X18 当前参考价查询和 `eth_call/staticCall` 测税模拟。
- UI 体验参考 LVSwap、TransitSwap、MuskSwap，并保持自有视觉风格。
- 支持简体中文、繁体中文、英文。

## 已实现模块

| 模块 | 当前状态 |
| --- | --- |
| App Shell | 已实现 Header、移动端导航、语言切换、设置弹层、钱包详情弹层 |
| 主题 | 已实现白天/暗夜切换，默认白天，不跟随系统 |
| 钱包连接 | 已实现注入钱包连接、刷新恢复、断开钱包、网络切换；当前仅 BSC 会同步为项目链，钱包在其他已配置链时显示网络不一致 |
| 网络选择 | 当前暂只展示 BSC；其他已配置网络保留在链配置中但不展示选择入口，后续恢复见 `docs/todo.md` |
| 选择代币 | 已实现 Pancake 风格弹层、常用代币、搜索、导入、管理代币 |
| 代币头像 | 已实现统一 `TokenAvatar`，支持默认头像和链徽 |
| 余额读取 | 已实现 native/ERC20 余额读取、Multicall3 批量读取、余额排序 |
| 代币元数据 | 已实现统一 resolver，优先内置/自定义缓存，缺失时上链查询；兑换路径只有遇到未知地址时才懒加载 metadata 解析逻辑 |
| RouteFi 询价 | 已切换为 RouteFi Onchain V1，BSC 普通兑换通过 `QuoteEngine` static call 获取真实 quote；seed 预询价保留用户输入前预热能力，但通过浏览器 idle 调度避免抢首屏；询价预估未返回且另一侧预估为空或 0 时，主交易按钮禁用并显示“正在寻找最优交易路径”，已有非 0 本地估算时保持正常提交流程；询价失败会清空可执行 quote/finalQuote，并把短错误文案显示到禁用的主交易按钮上，下方错误区不再重复展示；详见 `docs/routefi-onchain-integration.md`；route leg 的具体 venue、池地址和 V4 `poolId` 展示规则见 `docs/routefi-protocol-pool-display.md` |
| RouteFi Handler 合约 | 已新增并接入 `contracts/Handler.sol`、`contracts/README.md` 和 `contracts/scripts/validate-routefi-price-handler.mjs`；BSC 主网已部署并验证地址 `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`；前端通过 `src/handler/` 统一调用 `detectTokenPoolTypes`、`getTokenPrices` 和 `simulateTokenTaxes`。Swap 当前 USD 价已改为 Handler 批量 `eth_call`，FourMeme / OpenFour / Flap 池子类型已改为 Handler 唯一判断来源；默认 Handler 当前价读取通过 `queueReadMulticall` 进入普通 Multicall3 `aggregate3` 队列；RouteFi 测税通过 `aggregate3Value` 批量执行，每个唯一非常用 token 显式传入 `0.001 BNB` value 和当前钱包 account，失败 item 的 `returnData` 会解码 `TaxSimulationResult`；常用代币买/卖默认 `1%`、转账默认 `0%`，内盘 source 不调用 Handler 测税。 |
| 本地估算 | 已实现输入时使用已确认报价做 UI-only 估算；RouteFi 界面预估展示值按方向做 0.8% 偏移，下方接收预估上浮、上方支付预估下调，不影响 quote、滑点保护和交易 calldata |
| 交易明细 | 已实现价格、滑点、手续费、最小接收/最大支付、兑换路径；RouteFi 多跳和 FourMeme / OpenFour / Flap 内盘协议已嵌入路径箭头，仅显示 DEX 图标；FSTSwap 和 OpenFour 已接入本地池图标，OpenFour 可按相邻 token 名称命中特定图标，未命中时回退 `fourmemev2.jpeg`；历史记录和链上交易 toast 中的 DEX 类型也复用同一图标展示；RouteFi route 有 `legs[]` 时可通过放大镜入口打开高级路线详情弹层查看 venue、pool/poolId、fee、hooks、adapter 和 route hash；BSC 非 base token 会显示 Handler `eth_call` 测税参考，不参与交易阻断 |
| 交易设置 | 已实现滑点上限、自定义输入、节省 Gas、极速模式、默认交易速度（GWEI）、节点默认 gas 查询、首屏 idle 默认 gas 价预热、持久化和快捷编辑；极速模式只在普通兑换设置中显示，不进入流动性设置 |
| 风险检测 | 已实现 GoPlus 风险入口、盾牌状态、详情弹层、常用代币过滤 |
| 交易提交 | 普通兑换已本地构造 `SwapExecutor` calldata，默认 RouteFi exact input 走 `swapExactInputWithRoute`，开启“极速模式”后 RouteFi exact input 走 `swapBestExactInput` 并由合约交易内重选当前最优路线；exact output 仍走 `swapExactOutputWithRoute`；ERC20 授权 spender 为 `SwapExecutor`，allowance 读取默认进入 Multicall3 队列，按本次所需输入判断是否需要授权，不足时授权 `uint256.max`；approve receipt 确认后会重新构造 final quote 复查 allowance，复查成功时把 no-approval final quote 写回并进入确认交易，写回前会校验最新 quote/token/account 上下文，避免旧授权结果覆盖用户新输入；内盘 ERC20 授权同样按所需输入判断并对内盘合约授权 `uint256.max`；`native <-> wrappedNative` 使用标准 WETH9 `deposit()` / `withdraw(uint256)` 单笔交易且不需要授权，提交按钮固定显示 `Swap`；Swap 提交后会清空输入和旧报价，hash 返回时刷新一次余额，receipt 确认后再刷新一次余额，余额读取优先用 Multicall3 批量读取上下币并在失败时回退单读；全局上链提示从“已提交”更新为“成功/失败”；Swap 主按钮下方不再重复展示局部 hash 提示；继续复用 gas 档位、区块浏览器跳转、全局链上交易提示和 EIP-5792 批量路径 |
| 交易历史 | 已实现本地历史弹层，覆盖 Swap、授权、批量交易、流动性添加/撤出/领取/清理等链上请求和 hash 跳转；可识别的 DEX 类型显示为图标，非 DEX 文案回退文本 |
| EIP-5792 | 已实现钱包能力判断；“节省 Gas”开启且钱包支持时批量交易并应用 gas 档位，不支持或关闭时拆分授权/交易；关闭“节省 Gas”时会在报价确认后预检授权，需授权则主动显示授权按钮 |
| K 线 | 已实现 K 线弹层、输入/输出代币切换、通用 K 线数据 hook、坐标和价格展示 |
| 询价架构 | 已实现 `QuoteSource`、registry、`native-wrap` source、RouteFi Onchain source、Four/OpenFour/Flap lazy source；RouteFi source 使用 `QuoteEngine` static call，按 `protocolType` 输出每跳 DEX 标签，交易明细通过兑换路径箭头仅显示 DEX 图标，final quote 使用本地 `SwapExecutor` 交易构造；极速模式不会跳过询价，只改变 RouteFi exact input 的最终执行函数；FourMeme 支持 exactIn/exactOut，Flap 明确只支持 exactIn，Flap 报价和提交在 UI 选择原生 BNB 时会使用 `getTokenV7.quoteTokenAddress` 作为合约参数，避免把 `ZERO_ADDRESS` 传入 Flap 合约；内盘池子类型判断统一使用 Handler `detectTokenPoolTypes`，前端不再读取或缓存 token `owner()`，内盘 resolver 不保留池子判断 TTL 结果缓存，Handler 命中后才读取 FourMeme `_tokenInfos`、OpenFour `tokens()` / `tokenPhase()` 或 Flap `getTokenV7` 做募集币校正 |
| 轮询 | 已实现全局刷新调度器；SwapPage 高频 quote 与 Handler USD 现价已收敛为一个 `swap-refresh` scheduler 任务，询价/现价间隔均为 1200ms，默认跳过 in-flight；Swap 当前 USD 现价无金额输入时先只读缓存，后续由 `swap-refresh` 按 1200ms 刷新；同一 `swap-refresh` tick 内 RouteFi QuoteEngine quote 与 Handler 当前价读取会进入同一普通 Multicall3 队列；selection 阶段会在同一个 idle 入口内并发预热非常用上下币 Handler pool kind、seed 预询价、缺失 metadata 和测税前置 quote，RouteFi tax 模拟优先消费已预热的 `0.001 BNB -> token` `buyExpectedOut`；Swap 高频当前价在非常用 token pool kind 未预热且 quote source 未确认时会延后刷新，预热成功或 source 确认后继续把已知 Handler pool kind 传给当前价读取，减少高频路径重复池子类型检测；关闭“节省 Gas”时的 RouteFi/内盘主动授权预检、当前选择余额读取已并入 `swap-refresh` dirty 子任务，同一 key 只执行一次，进入 `approveReady` 后会暂停自动 quote 刷新；默认 gas price 已在首屏 idle 通过普通 RPC 预热；交易 hash 返回和 receipt 确认后会通过 `post-tx-refresh` one-shot 刷新上下币余额并异步补刷非公用 token 当前价；成功提交 swap 后清空输入和旧 quote，不再补旧 quote 的 allowance / 内盘税率；K 线历史仍可继续使用 GeckoTerminal/MuskSwap 数据源 |
| 兼容性 | 已实现 BigInt 等运行时能力检测，旧内核显示升级提示 |
| 流动性页面 | 已实现 `/liquidity` 懒加载、管理/添加双 tab、设置弹层入口、共享 DEX/费率/代币选择，以及 V2/V3 添加与管理基础流程；V4 / Pancake Infinity 管理和添加入口已临时隐藏，相关配置、adapter 和自动发现代码保留，等待后续重新启用；添加 tab 的表单和 V3 自动金额/TickMath 计算继续二级按需加载，撤出/领取操作卡在查到可管理仓位后再加载，避免拖慢流动性页首个 chunk；V3 添加流动性已改为简化流程，提供 `10% / 20% / 50% / 全区间 / 自定义(0,100]百分比输入 / 手动设置` 价格范围入口；右侧为 `输入金额` 区，价格可靠时显示带 `$` 前缀的总投入金额自动拆分，无可靠价格时隐藏总投入金额模块并保留双币数量输入；新池顶部展示“该 V3 池还未创建。”短提示，初始价格支持无边框“汇率分母”图标切换显示方向，“使用市价”按钮与 `初始价格` 子标题两端对齐，未输入初始价格时全部范围入口不可点；链上操作成功后会刷新池子、仓位和余额 |
| 流动性 DEX | 当前 UI 仅展示 Pancake/Uniswap V2、V3；V4 / Pancake Infinity 配置已保留但 `enabled=false`，adapter、Pancake Bin explorer API 自动发现和 Pancake/Uniswap V4 CL `nextTokenId + ownerOf` 扫描代码暂不展示给用户 |

## 当前有效计划

| 文件 | 状态 |
| --- | --- |
| `docs/plans/2026-06-24-momoswap-handler-frontend-integration.md` | 已执行，已将 BSC `Handler` 合约接入 Swap 前端：Swap 当前现价改为 Handler、内盘池子类型判断改为 Handler 唯一来源、交易详情新增 `eth_call/staticCall` tax 参考检测；K 线历史数据源不在本阶段替换 |
| `docs/plans/2026-06-23-momoswap-routefi-price-handler-contract.md` | 已执行，根目录 `contracts/` 已新增 BSC-only `Handler` 合约、README 和验证脚本，支持批量池子类型检测、USD X18 参考价查询和 `eth_call/staticCall` 测税模拟；`getTokenPrices` 是供 `eth_call` 使用的 nonpayable 入口，不是 `view` |
| `docs/plans/2026-06-19-momoswap-routefi-onchain-ca-migration.md` | 已执行，普通兑换已全面替换旧 RouteFi Java API，改为 QuoteEngine static call 和 SwapExecutor 钱包交易 |
| `docs/plans/2026-06-19-momoswap-route-path-protocol-arrows.md` | 已执行，RouteFi / FourMeme / Flap 的协议信息已整合到兑换路径 SVG 箭头段 |
| `docs/plans/2026-06-20-momoswap-native-wrap-unwrap.md` | 已执行，原生主币与 wrapped native 直接互转已绕过 RouteFi，按链级 `wrappedNative` 配置走标准 WETH9 wrap/unwrap 单笔交易 |
| `docs/plans/2026-06-20-momoswap-routefi-advanced-route-details.md` | 已执行，RouteFi route 有 `legs[]` 时可通过交易明细“详情”打开高级路线详情弹层 |
| `docs/plans/2026-06-22-momoswap-quote-error-submit-block.md` | 已执行，询价错误会阻断主交易按钮、清空可执行报价并避免错误文案重复展示 |
| `docs/plans/2026-06-22-momoswap-routefi-fast-swap-mode.md` | 已执行，设置弹层已接入“极速模式”，RouteFi exact input 可选 `swapBestExactInput`，exact output 仍固定路线 |
| `docs/plans/2026-06-17-momoswap-simple-v3-liquidity-add.md` | 已执行 |
| `docs/plans/2026-06-18-momoswap-v4-position-auto-discovery.md` | 已执行，Pancake Bin 用 Pancake explorer API，V4 CL 用 `nextTokenId + ownerOf` 扫描器并继续链上校验 |
| `docs/plans/2026-06-16-momoswap-openfour-internal-swap.md` | 已执行，OpenFour 已作为第三个内盘 lazy source 接入，支持买入 exactIn/exactOut、卖出 exactIn、quoteAsset 自动校正、交易构造和明细展示 |
| `docs/plans/2026-06-10-momoswap-v3-liquidity-auto-amounts.md` | 已执行 |
| `docs/plans/2026-06-10-momoswap-v3-liquidity-price-range-ui.md` | 已执行 |
| `docs/plans/2026-06-10-momoswap-chain-tx-feedback-and-history.md` | 已执行 |
| `docs/plans/2026-06-10-momoswap-gas-saving-batch-setting.md` | 已执行 |
| `docs/plans/2026-06-25-momoswap-swap-refresh-performance.md` | 已执行完成，已落地全局调度器、普通 `aggregate3` 读队列、SwapPage `swap-refresh` quote/price 单任务、关闭“节省 Gas”时的 RouteFi/内盘主动授权预检 dirty 子任务、当前选择余额 dirty 子任务、Handler `aggregate3Value` 批量测税、tax UI、多 RPC 启动测速、public read client、gas/fee idle 预热、selection 非常用 token pool kind、seed 预询价、缺失 metadata 与测税前置 quote 同 idle 入口预热、Swap 高频当前价 pool kind ready gating、Swap 余额批量刷新、approve 后 allowance 复查、交易后 `post-tx-refresh` one-shot 和授权读取 Multicall3 队列；swap 后旧 quote allowance / 内盘税率补刷已按过时项清理 |
| `docs/plans/2026-06-05-momoswap-four-flap-full-trade.md` | 进行中，核心交易路径已接入，早期前端 owner 检测已被 Handler `detectTokenPoolTypes` 取代，后续按实测补边界状态 |
| `docs/plans/2026-06-05-momoswap-liquidity-pair-management.md` | 进行中，主流程已完成到 Batch 41，后续维护协议边界 |
| `docs/plans/2026-06-09-momoswap-gas-speed-settings.md` | 已执行 |
| `docs/plans/2026-06-08-momoswap-liquidity-tabs-add-manage.md` | 已执行 |

## 待完成事项

| 模块 | 待做内容 |
| --- | --- |
| 内盘边界状态 | 已由 Handler 接管 owner / OpenFour `tokens()` / `tokenPhase()` 类型检测，前端保留募集币校正和核心交易提交；发射完成、募集结束、不可交易等状态仍需继续按真实样本补齐 |
| Swap 刷新完全收敛 | 当前已使用全局调度器和 Multicall3 队列，quote/price、当前选择余额和关闭“节省 Gas”时授权预检已收敛到 `swap-refresh`；selection 的池子类型、缺失 metadata、seed 和测税前置 quote 已收敛到 idle 预热；交易后余额和非公用 token 当前价已收敛到 `post-tx-refresh` one-shot |
| 多源最优报价 | 当前不做多源竞价，后续接更多内盘时再扩展 |
| 多链网络选择恢复 | 当前网络选择暂只保留 BSC，后续恢复 Ethereum/Base/XLayer 等入口前需确认 RouteFi 或对应 source 可用性 |
| 流动性追加仓位 | 当前添加流动性以新建/基础添加路径为主，继续添加到已有 V3/V4 仓位可单独规划 |
| 流动性 V4 入口恢复 | V4 / Pancake Infinity 管理和添加入口已临时隐藏，后续恢复前需要重新验收 V4/Bin UI、仓位发现、添加和撤出链上流程 |
| 流动性 V3/V4 UI | V3 添加流动性简化流程已落地；V4/Bin 和剩余管理 UI 大改仍暂缓，详见 `docs/todo.md` |
| 默认交易速度链级配置 | 当前已落统一 fallback 档位，后续补不同链最低/标准/快速/即时建议值，详见 `docs/todo.md` |
| 生产后端部署 | 普通兑换已不依赖旧 RouteFi Java API CORS；后台服务仅保留扫块、测试池子、自动注册合格 V4 池等职责 |

## 文档保留规则

| 文档 | 用途 |
| --- | --- |
| `docs/project-status.md` | 当前项目状态总览 |
| `docs/backend-integration-check.md` | 当前后端/第三方接口接入说明 |
| `docs/routefi-onchain-integration.md` | 当前最新 RouteFi Onchain CA 询价与交易接入规范，整理自 `docs/ca.html` |
| `docs/routefi-protocol-pool-display.md` | RouteFi `route.legs[]` 协议、venue、池地址、V4 `poolId` 与高级展示规则 |
| `docs/ca.html` | RouteFi Onchain CA 原始参考文档 |
| `docs/performance-budget.md` | 当前构建体积和首屏性能预算 |
| `docs/frontend-reuse-guide.md` | 前端共享组件、hooks、工具方法复用索引，新页面/新功能开发前优先查阅 |
| `docs/todo.md` | 暂不适合立即执行但需要保留上下文的 TODO 备忘 |
| `docs/plans/README.md` | 计划文件索引 |
| `docs/plans/2026-06-23-momoswap-routefi-price-handler-contract.md` | RouteFi Handler 合约执行计划和验收记录 |
| `docs/plans/2026-06-25-momoswap-swap-refresh-performance.md` | Swap 刷新性能、Multicall3 与 tax UI 方案 |
| `docs/plans/2026-06-19-momoswap-routefi-onchain-ca-migration.md` | RouteFi Onchain CA 全面替换旧 Java API 的执行计划 |
| `docs/plans/2026-06-19-momoswap-route-path-protocol-arrows.md` | 兑换路径协议箭头展示执行计划 |
| `docs/plans/2026-06-20-momoswap-native-wrap-unwrap.md` | 原生主币与 wrapped native 直接互转绕过 RouteFi 的执行计划 |
| `docs/plans/2026-06-20-momoswap-routefi-advanced-route-details.md` | RouteFi 高级路线详情执行计划 |
| `docs/plans/2026-06-22-momoswap-quote-error-submit-block.md` | 询价错误禁用主交易按钮执行计划 |
| `docs/plans/2026-06-17-momoswap-simple-v3-liquidity-add.md` | V3 添加流动性简化流程执行计划 |
| `docs/plans/2026-06-18-momoswap-v4-position-auto-discovery.md` | V4 仓位自动发现执行记录 |
| `docs/plans/2026-06-16-momoswap-openfour-internal-swap.md` | OpenFour 内盘独立接入执行记录 |
| `docs/plans/2026-06-05-momoswap-four-flap-full-trade.md` | Four/Flap 内盘核心交易与边界状态计划 |
| `docs/plans/2026-06-05-momoswap-liquidity-pair-management.md` | 流动性页面与 adapter 长期计划 |
| `docs/plans/2026-06-09-momoswap-gas-speed-settings.md` | 默认交易速度设置执行记录 |
| `docs/plans/2026-06-08-momoswap-liquidity-tabs-add-manage.md` | 流动性双 tab 重构执行记录 |
| `docs/plans/2026-06-10-momoswap-chain-tx-feedback-and-history.md` | 链上交易反馈、流动性刷新和历史记录升级计划 |
| `docs/plans/2026-06-10-momoswap-gas-saving-batch-setting.md` | 节省 Gas / EIP-5792 批量交易设置执行记录 |
| `docs/plans/2026-06-10-momoswap-v3-liquidity-auto-amounts.md` | V3 添加流动性总金额和双币数量自动联动执行记录 |
| `docs/plans/2026-06-10-momoswap-v3-liquidity-price-range-ui.md` | V3 添加流动性价格区间编辑器计划 |

过时的一次性验收报告和旧 V1 checklist 不再保留，避免后续开发误用旧要求。
