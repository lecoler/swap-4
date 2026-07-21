# 已完成工作汇总

更新时间：2026-07-21

本文档合并原逐任务计划与设计草案，只保留已经进入当前代码的结果。具体实现以代码、测试、`project-status.md` 和专项文档为准。

## 交易、流动性与 Handler

- 完成 FourMeme、Flap、OpenFour 内盘识别、报价、买卖与异常边界。
- 完成 EVM 流动性添加/管理双 tab，接入 Pancake/Uniswap/FSTSwap V2 与 V3 adapter。
- 完成 V3 简化添加：价格区间、初始价格、总金额双币联动、已有 NFT position increase、收益领取和空仓位销毁。
- 完成交易速度、节省 Gas、EIP-5792 批量、交易 toast、本地交易历史和 receipt 状态回写。
- 将普通兑换从 RouteFi Java API 迁移到 Onchain QuoteEngine/SwapExecutor，并补齐固定路线、Exact Input/Output、路线箭头和高级路线详情。
- 2026-07-17 将 BSC RouteFi 切换到 QuoteEngine `0x6B95E50F280E60bd7B8547DAc0777C75DcF388E0` 与 SwapExecutor/ApprovalSpender `0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6`；checksum、非空 runtime、Handler 价格/测税回归和 `FIST → USDT → USDC → CYS` 真实三跳页面询价通过，本轮未广播真实兑换交易。
- 2026-07-17 激活参数化 Handler `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48`：QuoteEngine/SwapExecutor 改为每次调用传入并校验非零/有 code；三腿成功与五腿拒绝回归通过。链上 checksum、非代理、owner、`0.002 BNB` 余额、源码 runtime、RouteFi/内盘价格、internal/routed 测税与提款权限均通过只读门禁，前端地址、ABI、调用参数和测税缓存 schema 已原子切换。
- 2026-07-20 完成参数化 Handler 对新 QuoteEngine `0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95` 的主网只读升级验收：新地址 checksum、`13660` bytes runtime 与 ABI 调用通过；当前 Handler `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48` 的价格、内盘 USD 换算、internal/routed 测税、单腿/多腿 paired route、USDT 零税和 owner/提款门禁通过。QuoteEngine 由调用参数注入，现有部署无需更换且本轮未广播交易。
- 2026-07-16 修复 Handler 内盘价格单位：FourMeme、OpenFour、Flap 的募集币 X18 原始价按实际 quote asset 换算为 USD X18；三个主网样本均通过编译后 runtime state override 与链上只读回归，并由随后激活的新 Handler 部署承载。
- 完成 native/wrapped native 的 WETH9 直连，绕过 RouteFi。
- 接入并升级 BSC Handler：池类型、USD 价格、预充值测税、失败状态解析和前端交易详情。
- 完成 quote 错误阻断、自动滑点、选币/刷新性能治理、Multicall3、RPC 节点选择和开发事件日志。
- 2026-07-16 将 Solana SOL、WSOL、USDC 常用代币图按最大 48px 展示收敛到 96×96；默认 SOL/USDT 首屏图片减少 53.4%，四张常用图减少 87.4%，并增加 24KB 回归门禁。
- 完成 src 分层、CSS primitives、国际化按模块加载、首屏 ABI/runtime 拆分、生态分包和资源预算门禁。
- 完成 GeckoTerminal K 线改造与域名无关的首页 SEO 基线。

## 多生态、数据与移动体验

- 接入 Solana 独立 Swap runtime：注入钱包、token/balance、quote/swap、USD 估值、风险、wrap、K 线和交易历史。
- 将网络选择改为真实轻量 Shell，并统一 App/EVM/Solana 的网络选择弹层；完善 Solana 钱包 provider 兼容。
- 2026-07-21 用户确认 Binance App Web3 / DApp Browser 专项清单已完成人工验收；临时 checklist 已删除，当前钱包与 RPC 边界继续以 `project-rules.md`、`project-status.md` 和代码门禁为准。
- 升级 RouteFi V1 Pure Onchain 合约配置、Uniswap V2/V3 venue 映射、提交门禁、gas 策略和状态跟踪。
- 移除 RouteFi Fast Swap；Handler 改为固定 Route 测税，随后支持同池和 1–4 legs 反向 Route 配对。
- 将 common token 收敛为唯一数据源，完成 BSC RouteFi common-anchor 选币规则；修复非法缓存和 render 阶段错误。
- 完成测税 unavailable 时自动滑点暂停/恢复逻辑。
- 完成 Swap 自动滑点首次访问默认开启、手动偏好持久化、超过 10% 时 warning 交易按钮，以及 `INSUFFICIENT_OUTPUT` 滑点不足提示。
- 完成统一静态资源 Manifest、Banner、多链 token list、分链代币榜单、严格 schema/hash 校验、last-known-good 缓存和局域网 HTTP hash fallback。
- 合并 Banner、token list 与榜单的首屏 Manifest 请求：同一 client 共享 in-flight，并按 60 秒后端缓存契约复用已校验内存快照；修复远程/缓存 token list 尚未合并时，默认币对提前覆盖用户历史选币的问题。
- 修复冷启动慢 Manifest 对静态内容的连锁影响：Manifest 与内容 JSON 拆分超时预算，Banner/榜单改为缓存优先后台刷新，静态资源网络失败统一限次重试，并用 `unavailable` 区分冷缓存故障与合法空列表；补齐慢响应、三资源并发 Manifest 去重和失败后重试回归测试。
- 收敛 RouteFi 链上提交错误提示：滑点/价格变化和最新报价更新统一提示重试，余额不足与 Gas 预估失败等提示不再追加“交易未发送”。
- 收敛 localStorage 数据模型：静态数据移除来源 URL 维度并按功能/链保持单记录，token metadata 改为每链最多 256 项的聚合缓存，主题/语言/网络/交易设置/榜单显示/钱包类型提示合并到 `w.userPreferences.v2`；项目上线前已移除不再需要的旧配置迁移入口。
- 完成代币榜单三列布局、内盘/状态角标、摘要展开、详情信息卡、外链/QQ/复制、移动端整卡点击和朴素购买按钮。
- 完成 `/transactions` 真实交易记录页、跨生态钱包接入、分页状态、可访问颜色、时间戳分组和长金额防溢出。
- 完成流式桌面 Header、sticky Header、Header 主题按钮、49px 移动端底部导航、纯色选中态、安全区占位及 dialog/sheet 层级修复。
- Header 主题按钮补齐与设置弹层一致的彩色圆形图标底座，图标表示当前主题、无障碍文案表示点击后的切换动作；代币榜单入口使用中性色/主色区分收起与展开状态。
- 修复钱包插件清空站点授权后的陈旧 `w:last-wallet-id` 状态；EVM 历史会话默认进入 BSC，用户可重新点击连接钱包恢复。
- BSC 常用代币新增已验证的 Binance-Peg ETH；RouteFi common/common 互兑取消 0.8% UI-only 偏移，其他币对保持原展示规则。
- RouteFi 周期刷新移除 single-item aggregate3 包装，并把 quote/Handler 当前价拆为两个 1500ms 独立调度和独立 direct `eth_call`；两条调用显式设置 viem `batch: false`，确保最终 JSON-RPC 目标分别为 QuoteEngine/Handler；金额编辑只触发 quote，不重启现价周期，任一慢请求或失败不再阻塞另一项；多 item 读取继续使用 Multicall3。
- RouteFi direct quote 增加按测速顺序串行 endpoint failover：空 revert、GasCap/out-of-gas 和运输/节点异常可在同一次询价内换节点；一旦后续节点成功，仅将此前失败 endpoint 写入 RouteFi 能力级冷却，继续保留其轻量读取资格。非空合约 revert 与 `quote.ok=false` 不切换，全部节点同类失败不批量冷却；选币 Seed、最佳路径发现、固定路径金额刷新和通用 QuoteSource 均复用同一执行器，节点测速脚本本轮保持不变。
- 彻底修复 Handler RouteFi 现价被节点静默吞成零价的问题：Chrome 与逐公共 endpoint 只读诊断确认，当前全部公共 BSC HTTP 节点都可能让 Handler 的嵌套 QuoteEngine 调用返回零价，但相同节点 direct QuoteEngine 正常，因此旧版“direct 探测成功即接受零价”判断无效。现改为用 Handler 的 BNB Chainlink USD 价锚定约10美元 direct `quoteBestExactInput`，扣除 `FROM_INPUT` 原生币手续费后恢复代币候补价；报价沿用 endpoint failover，成功缓存5秒、确定性无结果缓存15秒并 single-flight，Handler 正常非零价无额外请求，候补耗时不覆盖 Footer。已验证的 BSC ASTER [`0x000Ae314E2A2172a039B26378814C252734f556A`](https://bscscan.com/address/0x000Ae314E2A2172a039B26378814C252734f556A) 使用纯公共节点可恢复约 `$0.6214`，与可执行 Handler 节点约 `$0.6208` 的结果接近。
- RPC 节点改为 `rpc-nodes.json` 结构化事实源和 `rpc:add/rpc:verify/check:rpc-config` 开发流程；所有供应商统一以完整自定义 HTTP/WSS URL 录入，NodeReal Key/URL builder 特例已移除，每个 endpoint 增加默认启用的 `disabled` 开关。Chain ID 与 HTTP Batch 能力不再由用户端探测。启动测速改为每 endpoint 4 次单项 `eth_blockNumber`，WSS 握手不计分并复用 probe socket；每次成功响应记录观测时间，按链级预期出块时间、实际观测时差和 300ms 传播宽限动态计算 1–5 块容差，容差内按 RTT 排名、超出容差才按区块落后降级，修复慢节点因晚完成且多看到新块而反超的问题。结果保存在不含完整 URL/凭据的会话快照，公共只读请求支持 429/超时/网络故障冷却、fallback 与恢复探测。
- 完成 RPC 节点生产/内部用途隔离：`rpc:add` 可选择写入公共配置或 gitignored 内部配置，内部节点只由 Vite dev 注入；生产 build 固定使用空内部配置，并按本机内部 URL、Key 和派生 endpoint 扫描产物，发现泄漏立即失败。
- RPC 节点 ID 从随机 UUID 统一为 chain/transport/provider/endpoint 尾标识/确定性短指纹；安全路径尾可直接识别，疑似凭据仅显示末 4 位并附加不可逆指纹。公共和当前本机内部节点已迁移，新节点由 `rpc:add` 自动遵守同一规则。
- 完成 POWER `0x9dC44ae5BE187ECA9e2A67e33f27A4c91cEA1223` 测税排查：无结果源于 Infinity route 不支持安全反转，不是 Handler 预充值或用户 value。
- 完成 RouteFi 测税 route-family 分级：纯 V2/V3 继续严格反向同池测税，Pancake Infinity/Uniswap V4 恢复 Handler 原始 independent-route 执行；POWER 不再因前端不支持反转而直接 unavailable。
- 完成按 chain、token、effective account、paired/independent 模式、route/context hash、Handler/config 和样本参数隔离的内存 LRU 测税缓存；paired fresh/stale 为 60 秒/5 分钟，independent 为 30 秒/2 分钟，失败负缓存 15 秒，stale 后台刷新不参与自动滑点。
- 完成 Handler 测税持久化与快速提交协调：成功单 token evidence 独立写入 `w.handlerTaxCache.v1` 的 evidence/hints stores，升级为1小时 trusted、6小时 bootstrap、30天 display-only，负结果仍只做15秒内存缓存；exact point read、异步单 writer 与 idle LRU 清理保持动态加载。selection key 不再因 Handler 税率改变的有效滑点循环重建，同 key 测税共享 in-flight 并有30秒刷新冷却；自动滑点快速点击等待既有测税与新 executable quote，trusted 后台刷新导致 Gas 失败时最多恢复一次，不重复测税或无限重试。首屏 Handler 持久化/提交控制器保持独立 chunk，严格边界只增加128字节协调预算。
- 完成 GoPlus fraction 与 Honeypot percent 的 bps 归一化和方向平均候补，优先级固定为 Handler fresh 实测 > 第三方平均 > 手动滑点；同步复用 selection seed route、拆分 seed/tax 依赖，进入 EVM 后立即预取 Swap，并把榜单组件/数据移到可见 idle 加载。
- 完成全项目冗余审查：EVM/Solana Swap 主面板统一复用 shared `SwapPanelView`，基础 UI 直接引用 shared 唯一入口；移除未进入生产依赖图的旧 GeckoTerminal 价格 client、RPC batch orchestration、空 barrel、占位 token list、未引用品牌/代币资源与全局缩放事件拦截，并补齐 Handler 提款环境变量模板。
- 按产品要求改为仅通过 viewport 禁用移动端页面缩放，同时保留桌面端浏览器缩放；新增与现有 WebStorm 格式兼容的 ESLint 10 flat config，并将 lint 纳入完整质量门禁。
- 完成首屏加载专项优化：注入环境与交互意图预加载生态/选币 chunk，统一延后 Banner、榜单、静态 token list 和提交恢复 runtime，拆出 RouteFi 提交跟踪异步边界，压缩品牌 logo，并增加五场景 Fast 4G/CPU 首屏指标与 bundle 模块报告。
- 完成 EVM 首屏第二阶段收敛：内盘 viem/Multicall 改为模式命中后加载，Banner 与非常用代币风险归纳延后，拆分轻量风险模型和价格影响纯函数，移除核心路径 shared barrel 回流，并新增 SwapPage 20KB gzip/静态依赖硬门禁与传递依赖报告。
- 完成 Solana 首屏第三阶段收敛：以纯 Base58 校验替代首屏 SDK 地址校验，移除 token barrel 的 SDK 回流，Connection、余额、价格和交易构造改为钱包/输入/提交时加载；Solana core JS 从 123KB 降至 49KB，并增加 18KB gzip 与静态 SDK 回流门禁。
- 完成 Solana 首屏第四阶段收敛：删除仅用于预装 Buffer 的 `SolanaShellEntry` 和一次串行请求，由共享 SDK runtime loader 在 SDK 求值前按需安装 shim；选币弹层改用 SDK-free 直接 import，Solana core JS 进一步降至 41KB、core ready 降至 1.34s。
- 完成首屏第五阶段收敛：Solana 周期刷新调度器改为输入金额后加载，主题 SVG 路径精简，交易记录样式从全局 CSS 抽为路由级异步资源；Solana 传递静态图降至 34.60KB、core JS 降至 39KB，初始 CSS 降至 10.73KB，并增加静态图与初始 CSS 硬门禁。
- 完成 EVM 代币列表余额预取：钱包连接后在 secondary delayed idle 之后以额外低优先级 idle 动态加载独立 runtime，选币交互可立即触发；按交易对/common/导入/榜单/其余列表优先级和 40 个 ERC-20 批次串行读取。缓存 fresh 调整为 60 秒并增加 5 分钟 stale 展示、in-flight 去重、失败 unknown 状态和账户/链隔离；选币弹层改为订阅内存快照，成交 receipt 成功及流动性操作后的相关余额均强制绕过缓存刷新；Solana 既有预取与强制刷新通过回归验证。
- 完成 EVM 自定义代币导入预探测：有效地址预览以同一 Aggregate3 计划读取缺失 metadata、连接钱包余额和 Handler 池类型，余额写入既有账户缓存并随导入选择直接传给金额框；selection 复用 fresh 余额和 5 秒一次性池类型 warmup，避免刚选中代币先显示 `--` 或立即重复读取。导入行为不新增提前 `quoteBest`，仍由既有选币总事件统一执行路径发现。
- 完成三跳兑换路径紧凑显示：保留四个 token、三段箭头 DEX 图标、协议提示、未知地址解析和高级详情入口；桌面箭头缩短到 40px、移动端缩短到 32px 并压缩间距，路径强制单行，空间不足时仅路径轨道可横向滚动且详情按钮固定。已使用当前 FIST 三跳真实页面完成桌面与 390px/360px 移动视口验收。
- 修复共享 Tooltip 在设置弹层内被 dialog backdrop 遮挡的问题；Tooltip 继续通过 body portal 避免被弹层滚动容器裁剪，并提升到 dialog 层级之上。
- 完成 RouteFi 无感询价第一期：首次 Seed 保持首屏 idle，无有效金额时由选币/方向/榜单/设置/金额意图立即提升，切币后保留有效金额则跳过 Seed 并直接正式询价；同 key Seed in-flight 去重，迟到 Seed 只写缓存不覆盖输入；新增 30 秒、64 项 display-only Rate LRU，冷输入 burst 首次立即询价、热输入保持 200ms trailing debounce，并在运输层短暂失败时保留不可执行的本地估算等待独立刷新重试。
- 完成 RouteFi 无感询价第二期：`quoteBest*` 转为首屏恢复、切币/换向及质量跨档时的低频后台路径发现，`quoteRoute*` 负责金额变化和1500ms固定路径真实报价；Exact Input/Output 隔离，Route/长期 display Rate/质量 baseline 统一保存到 IndexedDB 单记录并限制全局64、单链32、30天未访问回收，BigInt 不可用时回退内存。正式报价缓存窗口调整为3000ms并支持同 key in-flight、提交认领冻结 Route，热输入防抖缩短为100ms，0.8%偏移仍只作用于UI。
- 完成 RouteFi 路径周期刷新：用户有效金额稳定100ms后后台执行 `quoteBest*`，并从本次执行起每30秒刷新一次；页面隐藏或交易构造/发送期间暂停。首屏、切币、金额、周期、质量跨档与确定性失效入口统一进入 latest-wins 协调器，同 context 同金额共享请求、执行中只保留最新金额 pending，旧响应不再覆盖缓存。已有 Route 的1500ms `quoteRoute*` 数量刷新保持独立不阻塞；Route hash 变化时仅触发一次测税路径重新准备。
- 完成 Swap 启动与交易就绪优化：EVM首屏Loading并行等待1样本RPC quick selection（单节点800ms、全局1400ms）后放行，页面后执行4样本完整测速；RouteFi 输入币余额、allowance、钱包能力和设置 Gas Price 前置为按钮 readiness，首次提交要求同上下文 executable quote，但3000ms freshness 到期不禁用按钮，后台刷新期间继续使用最近一次成功 snapshot。普通非批量点击路径收敛为 cache-only final builder、一次携带冻结 gasPrice 的 `eth_estimateGas`、120% gas buffer 和钱包 `eth_sendTransaction`，删除点击时余额/allowance/`eth_gasPrice`/capability 读取、独立 static simulation 与 Gas 资金余额门禁；raw allowance 按 chain/account/token/spender 首次读取并缓存，修改金额不再清空 readiness 或上链复读，approve 确认后主动复查、swap 确认后后台复查，EIP-5792 批量继续由钱包管理 gas。
- 修复历史币对切换后的本地估算恢复：继续严格清空旧 preview/executable/final 状态并保留主动输入；有有效金额时，新币对 display Rate 缓存恢复绕过 selection 调度立即启动，无需等待 pool RPC；自动滑点从第三方候补切换到 Handler 实测造成 slippage 变化时，display-only Rate 可复用同币对、方向、fee/config/QuoteEngine 的最近 baseline；连续切换两个缓存历史币对时按完整 QuoteRate 变化重新计算，避免相同来源标识吞掉第二次恢复；selection 命中内盘时立即清除，Route 执行与正式报价仍严格隔离，后台 `quoteRoute*` 返回后覆盖本地估算。
- 完成 RouteFi 选币后首个询价竞态与时延优化：selection resolve 后按 latest amount ref 重建 discovery，用户金额不再被旧 Seed 快照覆盖；best-refresh 拆分 Seed/user 双 lane，用户请求可立即抢占 Seed，迟到 Seed、旧金额和旧币对结果不能写 Route/Rate 或当前 preview。代币按钮在桌面与移动端 pointer/focus/click 意图阶段去重预加载 selector、selection 和 route-discovery runtime，开发环境增加有界的选币到首个报价关联时序；同地址 token metadata 刷新不再重启 selection。完整单元/E2E、生产日志剔除和首屏预算门禁通过，并使用当前 Chrome 完成桌面与 390px 窄视口验收，未广播真实交易。
- 完成 BNB/WBNB Native Wrap 展示收敛：兑换路径标签、token 轨道及片段内部“箭头 + token”强制单行，详情隐藏不适用的滑点，主按钮保留英文 `Swap` 并在简体/繁体中文环境显示为“兑换/兌換”。
- 完成 RouteFi 交易详情稳定布局：输入有效金额后立即固定展示价格、滑点、税率、Exact Input/Output 对应限额与兑换路径，缺失数据在请求中原位 loading、请求结束不可用显示 `--`，已有展示值不被 loading 覆盖；删除已废弃的独立“DEX 类型”组件、渲染入口、样式、翻译与测试，协议继续由兑换路径箭头 badge 承载。
- 修正 RouteFi 详情空态与备用节点结果消费：兑换路径 loading 统一右对齐，税率尚未返回时固定展示“买-/卖-/转-”并附加查询状态；GasCap 等异常切到备用节点后的当前金额 `quoteBest*` 成功结果不再只写 Route 缓存，而是直接更新 preview、executable snapshot 与被动侧金额。
- 完成全站 Footer：统一提供 Telegram、X、CertiK 小尺寸外链，CertiK 复用原站 CK 图标；主体采用无背景、无分割线的 32px 紧凑布局，与上方内容保留 64px 间距，社区入口和节点状态按完整视口宽度分列左右两端。桌面端展示动态年份的 `© YYYY MuskSwap`，移动端隐藏版权文字；社区入口移除背景和位移动效。EVM 在圆点右侧直接显示同色延迟和短 ID；首次使用启动测速中位数，后续复用 RouteFi 非空 direct quote 响应的真实耗时，按 endpoint 仅在内存滚动保留最近 5 次成功样本并显示中位数，备用 endpoint 成功时 ID 与延迟原子切换，不持久化、不改变排名且不增加 RPC 探测。共享 Tooltip 支持参数化 `top-end` 定位与移动端点击开关，真实尺寸定位完成后才显示，不再通过 blur/focus 重开；节点详情只保留状态、延迟和节点，点击外部关闭。节点 ID 已同步收敛为 `h|s + chainId + marker` 短格式，有路径只暴露末段末 4 位，无路径使用域名前缀，碰撞时追加短序号。
- 完成前端加载优化：移除公开 `testResources` 并把最小测试样本迁入 `tests/fixtures/static-data`，压缩 Footer、链、池、风险和代币自有图片，新增尺寸/字节构建门禁；榜单组件和样式独立异步加载，远程图使用固定币符占位、接近视口触发、异步解码与最多2并发。EVM UI 不再等待 RPC quick selection，quick 只验证健康顺序前2个节点且保留全节点 fallback，完整4样本测速延后到页面挂载3秒后的 idle；Solana Banner/榜单增加接近视口门禁。首屏测量脚本修复钱包场景存储并覆盖五类 profile，最终初始 CSS 降至9.23KB gzip，单元、E2E、生产构建和首屏边界门禁通过。
- 修复榜单样式异步拆分造成的移动端级联顺序回归：将 1280/860/480/640 四组榜单专属响应式规则从全局 `components.css` 迁入 `token-ranking.css` 并置于基础规则之后，恢复三列紧凑卡片、短购买文案、整卡详情热区和移动详情布局；新增样式归属与顺序回归测试，并通过 390×844 Chrome 视口验证。
- 完成构建前加载收口：生态 runtime 下载阶段复用 Swap 主卡骨架并原位覆盖 M loader，避免慢网下主体在骨架、独立加载页和真实页面之间反复切换；生产 `build` 直接执行严格首屏 runtime 边界门禁，防止只打包不跑完整检查时绕过 JS/CSS/SDK 预算。
- 增加 Windows 发布压缩脚本并接入 `pnpm run build` 末尾：生产构建和门禁通过后，将 `dist` 内容压缩为带秒级时间戳的 `musk4-yyyyMMdd-HH-mm-ss.zip`，验证根目录入口后移动到 `D:\LAN Sharing\www\musk-4`；`pnpm run package:zip` 可单独重新压缩当前构建产物。
- 修复 BNB RouteFi 快速提交的授权误报：错误解析不再把 RPC 的 `gas required exceeds allowance`/GasCap 当成 ERC-20 allowance，只有明确的 token allowance revert 才提示重新授权；原生币输入增加上下文保护，不会污染授权缓存。点击阶段 `eth_estimateGas` 保留钱包 Provider 首选，并在 GasCap、网络、超时或限流失败时通过应用公共 RPC fallback，确定性业务 revert 仍直接返回且不切节点。
- 修复自动测税完成后仍误报税率超时、正常交易频繁 Gas 预估失败及点击后一段时间无 loading：提交入口在点击事件中同步切换 `finalLoading`；提交协调器等待既有测税结果实际应用，当前方向已有可用 fresh 实测税率时使用实测值，failed/unavailable 无方向结果及 bootstrap/display-only 沿用第三方或手动候补而不再阻断；随后按当前有效滑点派生 quote key 并保持报价调度运行。旧滑点 executable snapshot 在进入 `eth_estimateGas` 前被二次拦截，被动预估金额更新不再取消快速提交，展示缓存 freshness 到期不再误判为测税未完成，且提交阶段不会重复发起测税。
- 修复 BNB 等原生币点击 MAX 后把全部余额作为交易 value、导致没有余额支付 Gas 的问题：MAX 按当前设置 Gas Price 扣除 RouteFi/内盘/native-wrap 模式安全预算，Gas 档位变化清空旧值，ERC-20 行为不变；成功的最终 Gas 预估按 route hash 在会话内记录 10% headroom，资金不足类 RPC 文案统一识别为“余额不足以支付交易金额和 Gas”。计算 runtime 保持按需加载，最终 `eth_estimateGas` 与既有公共节点 fallback 仍保留。
- 补充高税多跳 RouteFi 的 BNB MAX 预算：`BNB → WBNB → USDT → GTF` 实测需要 `1,393,854 gas`，加提交 buffer 后为 `1,672,625 gas`，因此首次 RouteFi MAX 从普通路径的 800,000 gas 提升为 2,500,000 gas；避免预算本身不足导致 `eth_estimateGas` 在执行合约逻辑前先因 value + Gas 超过余额而失败。

## 已废弃或被替代的方向

| 旧方向 | 当前结论 |
| --- | --- |
| RouteFi Java API 询价、签名和 token list | 已删除；普通兑换使用 RouteFi Onchain V1 |
| RouteFi Fast Swap / 链上重新选路提交 | 已删除；只允许询价后按固定 Route 提交 |
| 前端多源最优报价竞价 | 不属于项目范围 |
| V4 / Pancake Infinity 流动性管理与仓位发现 | 已删除；只保留 V2/V3 |
| 旧 same-origin JSON token list | 已由统一静态 Manifest + hash 资源契约替代 |
| 移动端侧栏主导航 | 已由固定底部导航替代 |
| 自动恢复失败时的“不支持 EVM 网络”阻断页 | 已由 BSC 默认应用网络、链不一致提示和手动连接恢复替代 |
| 已完成计划、设计草案、临时验收 fixture | 不再长期保存；结果归入当前文档，细节可从 Git 历史追溯 |

## 维护方式

- 新计划完成后，把一条稳定结论追加到对应月份；不要复制测试步骤、临时截图或逐 commit 过程。
- 被推翻的方向移入“已废弃或被替代”，同时更新 `project-rules.md`。
- 若需要历史实施细节，使用 Git 历史，不重新建立完成计划归档目录。
