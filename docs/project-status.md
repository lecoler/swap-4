# W 项目状态总览

更新时间：2026-08-14

本文只描述当前有效状态，不记录逐任务完成流水。历史计划、阶段结果和已删除
人工清单统一从 Git 查询。

## 项目定位

- 对外品牌为 `MuskSwap`，内部代码命名空间和存储 key 保持 `W` / `w`。
- 项目是由 Vite 构建的静态 Web3 前端，支持 EVM 与 Solana Swap、EVM
  Liquidity、交易记录和链上交易反馈。
- 当前生产发布范围包含 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer 和
  Solana；仓库另已完成 Robinhood（4663）接入实现。七条 EVM 链共享按 Chain ID
  参数化且按链动态加载的 EVM runtime；无历史偏好时 BSC 是默认 EVM 链。
- EVM 普通 Swap 使用 RouteFi Onchain V1，生产站点不依赖自建报价或签名
  后端；静态数据通过内容寻址 JSON 发布。
- BSC Cheese 内盘的前端、Handler kind `4`、统一迁移清单和部署前 mock/只读验收已完成；新 Handler
  `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` 已于 2026-08-14 部署并通过链上部署指纹、
  owner、非代理槽、Cheese 六样本和既有池类型回归，随后已固定充值 `0.001 BNB` 并通过真实余额、
  价格和测税验收。仓库 Handler Profile 已原子切换到该地址及 `bsc-handler-v5-cheese` 缓存身份；
  本地 Control Chrome 已使用真实 BSC RPC 完成 Cheesepad 买入、卖出、详情和移动端只读联调。
  正式发布、发布后生产回归和 24 小时稳定观察尚未执行。
- FourMeme / Flap 已实现募集币与 BNB 双向内盘结算：首次识别仍自动切实际募集币，之后允许显式
  选择 BNB，BNB 路径使用官方 Helper/Portal 单交易执行并在提交前重报价；Flap 全路径和 FourMeme
  原生桥接仅支持 Exact Input。实现不需要修改或部署 Handler，也未增加可见说明文案；用户已于
  2026-08-13 确认主网小额真实钱包授权、买入、卖出与 receipt 验收无误。
- 2026-08-14 内盘回归已补齐 Cheese 官方图标、常用币归一化 no-op、募集币动态 pair anchor、0 税自动
  滑点、FourMeme Helper 无 `TO` 的卖出重载，以及 OpenFour wrapped-native 的 BNB 买卖身份门禁。
  OpenFour ERC-20 quoteAsset 仍只允许实际募集币；买入前新增 Vault 主代币只读转账探针，用于提前
  拦截报价成功但实际会在 `SafeERC20` 转出阶段回滚的异常池。
- 2026-08-14 FourMeme 常规模板的直接报价与提交前重报价已补齐协议确认的买入、卖出、转账 0 税，
  与首轮聚合报价保持一致且不调用 New TaxToken 专属税率 ABI。内盘普通交易被钱包取消后会明确结束
  当前提交会话并恢复交易按钮；内盘授权 receipt 后由 standard runtime 强制复查 allowance，并直接以
  当前 executable quote 和最新 revision 重建 FinalQuote，不再因同 key 重报价未收敛而报“交易准备超时”。
  receipt 仍由钱包 Provider 与公共 RPC 并行确认，避免单个公共节点落后时卡在等待授权确认；RouteFi
  保持原有独立 post-approval readiness，不受本次内盘修复影响。钱包扩展弹窗仅造成 visible 页面
  `blur/focus` 时不再误触 allowance 后台恢复刷新；精准授权开关每次实际变化都会清空支付/接收金额并
  失效旧报价，用户重新输入后才按新模式继续交易。真实页面 `hidden -> visible` 与 BFCache 恢复仍保留强制复查。
- 2026-08-14 已用 BSC 主网只读调用确认 Cheese 样本
  `0x6977804F1B60068Fd2F575BfD647a90739c36666` 与
  `0xD012eb2C6bae391DF55cce8Fdd3D642311d66666` 均为 `tokenType == 0` 无税模板。此类模板没有税率
  ABI 属于正常能力边界，前端现统一记录为已知 0 税、隐藏 0 税率行并保持自动滑点生效；仅
  `tokenType == 3` 读取可选的买卖税率。
- 2026-08-04 Honeypot 风险检测已兼容 GetPairs 成功返回空数组或没有当前链
  有效 pair 的代币：保留最高流动性 pair 优先路径，无 pair 时改为携带
  `chainID` 与 `forceSimulateLiquidity=true` 调用 IsHoneypot；pair 发现请求失败
  仍保持失败隔离，不伪装成空结果。
- 2026-08-04 EVM 与 Solana K 线已统一为单代币 USD 图表：优先展示交易中
  唯一的非常用代币，两侧分类相同时展示下方输出代币；图表不再提供上下币
  切换，也不再绑定或展示当前 Swap 交易对。数据层只查询目标代币并选择
  GeckoTerminal 返回的最高成交量合法池。
- 2026-08-05 BSC `evm-v2-child` 路径继续保留中性的 `V2` 协议值、标题和
  无障碍标签，仅在视觉资产映射层复用现有 PancakeSwap V2 图标；该调整不代表
  实际 Router、报价来源或交易逻辑变更。
- Robinhood（4663）接入实现已完成 RPC、Handler V2 部署验收、Registry/Profile、
  Exact Input/Output、V2/V3 Liquidity、静态数据缺失回退、自动化和本地 Chrome
  只读验收。QuoteEngine V4 PoolKey 已注册，真实 V4 Route、Gas、Handler 市价/测税和
  V2 固定 `0.0001 ETH` funded 门禁已通过；前端已切换到科学计数价格 ABI，零精度 Monkey
  极小正价格不再被 X18 截断为零。旧 V1 Handler 主币已于 2026-08-13 完成提取并回读为零，
  历史地址只保留在迁移记录中审计。
  仓库尚未记录用户签名写入和生产发布验收证据，因此当前生产部署范围仍单独标记。

## 发布与验收结论

此前文档中保留的 Ethereum、Arbitrum One、PGP、X Layer、BSC V2 子母代币路由、
Robinhood 主网接入、七链 Handler 现价精度迁移、FourMeme / Flap BNB 双向内盘、公告后端和
静态 JSON 文本国际化 v2 前端计划均已实施；
完成计划已从 `plans/` 删除。静态文本国际化后端 v2 数据契约仍单独标记为待后端实现。
用户已于 2026-08-04 确认既有逐链人工验收清单完成且结果无误。
Robinhood 当前人工清单见
[`manual-verification/robinhood-mainnet.md`](manual-verification/robinhood-mainnet.md)，
只追踪尚未写入仓库的真实签名交易与生产发布证据，不再代表代码实现未完成。当前另有
[`EVM Swap 内嵌持仓收益模块计划`](plans/evm-swap-holdings-profit-module-plan.md)和
[`RouteFi 账户动态税与实际到账保护计划`](plans/evm-account-aware-dynamic-output-protection-plan.md)，
前者尚未修改对应业务代码；后者已完成 BSC RouteFi Exact Input 首期前端实现、自动化验证和
本地真实网页只读样本：样本代币卖出到 USDT、输入 `1`/`100` 时均得到 `11.08%` 账户动态扣除
与 `12.08%` 自动滑点，未弹签名、未发送交易；生产发布、授权后重验及真实小额交易验收待执行，
且未修改合约、ABI 或生产地址配置。本次静默刷新回归的当前链上结果为 `12.49%（自动）`，
连续 18 秒采样期间 CTA 与滑点展示稳定，详情诊断项已移除，项目自身 console error 为零。

| 网络 | 生产能力 | Handler | 当前结论 |
| --- | --- | --- | --- |
| BSC（56） | RouteFi、FourMeme/OpenFour/Flap/Cheese、Native Wrap、`evm-v2-child`；PancakeSwap/FST/Uniswap V2/V3 Liquidity；科学计数现价 V2 | 当前仓库 Profile：`0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309`；回滚/待提取旧 Handler：`0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8`；独立 V2 Routing Handler：`0xa270A777C2E834719b3311f929eDA4160F4AA7F8` | FourMeme/Flap BNB 双向结算与主网小额钱包验收完成；Cheese 新 Handler 已部署、充值、切入仓库配置并通过本地真实 RPC 桌面/移动端验收；正式发布和 24 小时观察待执行，旧 Handler 余额未提取 |
| Base（8453） | RouteFi；Uniswap V2/V3 Liquidity；科学计数现价 V2 | `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` | 价格 V2 已部署、固定充值、真实余额门禁与前端切换通过；上一版 Handler 主币已提取并回读为零 |
| Ethereum（1） | RouteFi；Uniswap V2/V3 Liquidity；科学计数现价 V2 | `0xE1710aFa506B405F99A8c6800087a63aab00148D` | 价格 V2 已部署、固定充值、真实余额门禁与前端切换通过；上一版 Handler 主币已提取并回读为零 |
| Arbitrum One（42161） | RouteFi；Uniswap V2/V3 Liquidity；科学计数现价 V2 | `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` | 价格 V2 已部署、固定充值、真实余额门禁与前端切换通过；上一版 Handler 主币已提取并回读为零 |
| PGP（860621） | RouteFi、Type-0 legacy 钱包提交；PGPSwap V2 Liquidity；科学计数现价 V2 | `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` | 价格 V2 已部署、固定充值、三 RPC 真实余额门禁与前端切换通过；上一版 Handler 主币已提取并回读为零 |
| X Layer（196） | RouteFi（含官方 Uniswap V3）；Uniswap V2/V3、PotatoSwap/DYORSwap/XLS/OKIE V2 Liquidity；科学计数现价 V2 | `0xd8E86f547dfD20328536F80db59aAE73D800037E` | 价格 V2 已部署、固定充值、双 RPC 真实余额门禁与前端切换通过；上一版 Handler 主币已提取并回读为零，真实钱包写入待回归 |
| Robinhood（4663） | 已实现：RouteFi V2/V3/V4、Exact Input/Output、Uniswap V2/V3 Liquidity、科学计数现价 V2 | `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1` | V2 部署、固定充值、真实余额门禁与前端切换通过；旧 V1 主币已提取并回读为零，当前生产发布证据单独待记录 |
| Solana | 独立 Swap runtime、钱包连接、Token-2022、风险与交易记录 | 不适用 | 生产启用；既有自动化和真实钱包验收记录通过 |

同一 Handler 地址出现在多条链时仍是不同网络上的独立部署，所有配置、缓存、
RPC、余额、授权、pending action 和交易记录均按 Chain ID 隔离。部署交易、
runtime 指纹和 owner 等事实以 `ca/<chain>/deployments/`、链级 Profile 与安全
记录为准。

人工验收结论只记录“通过”，仓库不保存账户、私钥、助记词、签名、临时交易
载荷或钱包导出数据。后续新增真实写入场景仍需在执行当次重新确认链、完整目标
地址、资产、数量和费用。

## 当前功能

### 应用与钱包

- `/swap`、`/liquidity`、`/transactions` 使用同一应用壳，支持桌面与移动端、
  明暗主题、简体中文/繁体中文/英文、SPA 路由回退和全局交易通知。
- App、EVM、Solana 与 shared runtime 按生态拆分；EVM Registration、Gas、
  Token、RouteFi、Handler 和 Liquidity Profile 按链动态加载，不把其他链配置
  静态带入首屏。
- EVM 支持 EIP-6963/EIP-1193 注入钱包发现、连接恢复、切链与加链。首屏未发现
  provider 时会保留提示页并每 1500ms 继续探测，EIP-6963 公告、钱包初始化、页面
  恢复和手动重试可立即触发；当前进入生态的 provider 探测成功或双生态选择已确认后
  停止轮询，仅有已保存钱包时仍等待真实注入。Chain ID 暂不可读不会
  再把已注入的 EVM 钱包误判为普通浏览器，多 provider 中的未就绪占位也不会遮挡
  后续可用 provider。整个启动探测不请求账户、权限、签名或切链。钱包链与项目链
  不一致时统一提示并阻止交易提交，不会在同一错链上下文反复弹窗。
- EVM Swap 与 Liquidity 添加金额框会在 ERC-20 余额左侧显示当前连接钱包的
  真实 Logo；点击前校验链、地址、metadata 与公共 RPC 合约代码，再通过
  `wallet_watchAsset` 请求钱包添加代币。原生币不显示、错链时不自动切链，
  该请求不签名、不消耗 Gas，也不伪造无法可靠读取的“已添加”状态。symbol 已放宽为最多
  64 个 Unicode 字符，长于旧建议的 11 字符仍保持链上原值交由钱包确认。
- 主题、语言、网络、交易设置、榜单和钱包提示统一写入版本化用户偏好；账户、
  pending 交易、历史和 RPC 健康状态使用独立生命周期记录。
- EVM Footer 的右侧节点摘要继续只展示延迟与短 ID；首次打开节点详情时额外从
  `/version.json` 无缓存读取并展示网站“版本”。发布版本由 `pnpm package:zip` 按打包机
  本地日期维护为 `vyyyyMMdd.N`，同日递增、跨日重置，并生成 `视频-<版本>.zip`；普通
  生产构建不会改变版本。ZIP 校验并移动后由本机 Telegram Bot 推送到指定频道，caption
  附带上次成功推送以来的 Git 提交标题；只有 Bot 返回有效 message ID 后才推进本地检查点，
  上传失败保留 ZIP 并允许修复配置后重新发包。
- EVM/Solana 钱包连接成功后先更新界面并关闭选择弹层，再于下一帧保存钱包类型提示；
  本地持久化失败不会把已成功的 provider 连接判成失败。连接按钮在请求期间禁止重复点击，
  provider 失败会保留弹层并显示可重试反馈；Solana 连接也不再等待 RPC Connection 预热。

### EVM Swap

- 六条当前生产 EVM 链以及已完成实现的 Robinhood 普通兑换均由前端直连 RouteFi QuoteEngine
  询价，再按固定 Route 调用 SwapExecutor；支持 Exact Input、Exact Output、固定路径
  刷新、链级 RPC 故障切换和可执行快照。
- RouteFi Exact Output 对 fresh `trusted-exact` 正方向税率采用全 EVM 共享兼容执行：
  当前方向逐项消费 Handler 已完成的 BUY/SELL 证据，不会因无关的后续阶段失败而
  丢弃有效税率；观测税率向上取整到 bps。用户仍输入固定接收量，报价先向上补税并
  仅叠加市场滑点，再把 `maxAmountIn` 冻结为固定 Exact Input，用户原始接收量作为硬
  `amountOutMin`。零税继续使用原生 Exact Output；税率、市场滑点和目标数量全部绑定
  executable key，旧税率快照不可提交。
- EVM 切币会保留用户主动输入，并按新代币精度截断金额；被动估算清空后自动按
  新币对重新询价。金额校验失败会显示明确的不可报价状态，不再停留在寻路状态。
- EVM 节目单快捷购买会把榜单目标放到接收侧，并优先保留当前上方常用代币作为
  支付币；上方不可用时依次采用当前下方常用代币和当前链原生主币。目标代币不会
  被选作自身支付币，切换时清空两侧金额且不会自动提交交易。
- RouteFi 报价与 Handler 当前价是两个独立 direct `eth_call` 调度任务。提交前
  统一校验余额、allowance、Gas、钱包能力、当前链和报价身份；普通授权、需要
  reset 的授权、EIP-5792 原子批量和 receipt 后复查共享同一 readiness 模型。
  RouteFi 独立授权成功后继续回到统一控制器，以最新调度上下文刷新 executable quote，并等待新的
  allowance decision 一并完成。内盘等 standard 来源在 receipt 后不再清空当前 executable quote，
  而是强制复查 allowance、直接按最新 revision 重建共享 FinalQuote 并开放下一步，避免无意义的同 key
  报价等待耗尽 15 秒。receipt 强制复查与周期静默核对并发时，无论静默读取开始于 stale 标记之前还是
  之后，都等待其退出并补做一次真实 allowance 读取；receipt 同时接受公共 RPC 和钱包 Provider 的只读终态。RouteFi、
  standard/内盘以及两类 pending 恢复现已共同复用钱包 Provider 优先、公共 RPC 失败回退的 receipt 后
  allowance 收敛入口，避免精准授权覆盖成功后因公共节点滞后继续读取旧的过量额度；两类来源原有的
  post-approval readiness 与同 quote FinalQuote 重建状态机仍保持隔离。
- RouteFi 精准“更新授权”现与账户实际到账 protection 解耦：`resetApproval/approve` 在授权上下文 ready 后
  直接进入 Gas 预估和钱包请求，不再因 swap-only protection identity 刷新而空转返回；`swap` intent 仍保留
  原 protection 门禁。自动化回归同时覆盖“授权必须发送”和“stale protection 不得放行 Swap”。
- RouteFi 账户实际到账模拟现在按 chain/account scope 单飞，活跃请求结束后只执行最新 queued identity；
  stale quote 刷新完成后，提交控制器会在原 deadline 内等待新身份对应的账户 protection 等已有依赖再重试，
  避免 CTA 卡在准备态。该调整不进入授权 intent。
- BSC FourMeme、Flap 内盘支持实际募集币直连和官方单交易 BNB 双向结算；首次进入仍先归一化为
  实际募集币，用户主动选 BNB 后才启用显式执行快照。FourMeme ERC-20 募集池通过官方 Helper
  完成 BNB 买卖，Flap 通过 Portal 的 `address(0)` 输入/输出完成；Flap 与 FourMeme 原生桥接均
  只支持 Exact Input。OpenFour 仅为 wrapped-native 募集池提供原生结算，报价与提交前重报价都校验
  Core/Tool/账户/路线 execution identity，并在买入路径执行 Vault 转账只读探针。Cheese Exact Input 的 BNB/ERC-20
  募集币、官方报价、详情、授权和交易分支已在代码中完成；当前仓库 Handler Profile 已能返回
  kind `4` 并进入 Cheese，正式发布证据仍待记录。
  各内盘募集币、方向税率和可交易状态以链上合约为事实源。Native 与 wrapped native 使用 WETH9
  直连；Cheese 例外地严格按池 `quoteToken` 匹配，非零 WBNB 仍按 ERC-20 处理。内盘主币与
  实际募集币均非常用币时，提交前重新报价继续使用内盘 fee mode，不再触发 RouteFi 的常用币门禁。
- BSC `evm-v2-child` 已完整启用：Token List `v2Routing` 提供 Router 与母币
  metadata，独立 V2 Routing Handler 负责寻路、固定路径刷新和 Token/USD 展示
  价格，钱包直接向同一 Router 授权与提交。该模式与 RouteFi 分包、缓存、报价、
  allowance 和错误状态相互隔离。路径中的中性 `V2` 协议当前仅在视觉层临时复用
  PancakeSwap V2 图标，协议无障碍标签与实际 Router 语义仍保持中性。
- RouteFi 与 `evm-v2-child` 的 Exact Input 交易详情现统一按报价原始输出和 UI 有效
  滑点在前端向下取整计算最小接收量，不再采用 RouteFi QuoteEngine 返回的保护值。
  普通 RouteFi 上链使用同一结果；FST Route 的额外 1000 BPS、V2 的额外 100 BPS
  只进入各自最终 calldata，互不叠加。RouteFi 非常用代币的 0.8% 仍仅影响输入框展示。
- BSC RouteFi Exact Input 自动模式已接入当前钱包账户的只读实际到账模拟：后台使用同一
  SwapExecutor/Route/金额/recipient 和诊断性 `userMinOut=1` 得到 `A`，以报价 `Q` 与 `A`
  的向上取整差值加 100 bps 生成 effective 自动滑点；seed slippage 继续维持 quote/Route key，
  最小接收与 FST 执行缓冲仍复用原统一公式和 submit policy。模拟只在自动模式、余额和现有
  allowance snapshot 就绪时执行，结果只存内存并绑定完整身份；从未成功模拟时失败回退既有
  自动，再失败回退已保存手动值并由 CTA 明示百分比。授权不足先走现有分步授权和 receipt 后
  复查，不使用当前交易的 approve+swap 原子批次。相同交易上下文 freshness 到期、固定 Route 的
  `Q` 刷新或重验暂时不可用时保留 last-known-good bps，在后台静默重验且允许直接提交；提交按
  当前 quote 重建 FinalQuote，不等待最新模拟快照、不回滚 Handler，也不改变普通交易按钮；
  账户/金额/Route/recipient/allowance revision 变化和新 blocked 结果仍立即
  失效。详情只显示有效滑点和最小接收，不展示模拟来源或账户动态扣除。本地真实 BSC 静默刷新
  回归已记录。本次修正后的 37 秒/74 次网页采样未出现 Handler 回退，CTA 始终 enabled；生产
  发布、授权后重验和真实小额
  交易仍待验收。
- EVM 代币选择支持常用、远程、自定义和榜单来源，地址展示使用 EIP-55；
  历史币对、余额、metadata、风险、K 线和交易缓存均按链及完整上下文隔离。
- X Layer 常用代币固定为 OKB、WOKB、USDT 与 USD₮0，默认币对为
  `OKB -> USDT`；USDC 与 WETH 不再作为该链 common token。
- 自动滑点、手动滑点、交易速度、精准/无限授权、Gas Saving、自定义接收地址、
  网络不一致、余额不足、钱包拒签和确定性 revert 均已接入统一交互与错误处理。钱包广播前取消
  由 RouteFi、V2 子币、Native Wrap 和全部内盘共用的提交入口优先识别；嵌套在通用 JSON-RPC
  错误中的 `4001` 也会释放 `SubmitAttempt` 并恢复可提交按钮，不再停在授权确认状态；
  有效滑点超过 10% 或价格影响达到 10% 时，可执行交易 CTA 复用同一 warning 背景，
  并按单一/组合原因显示“滑点较高，继续交易”“价格影响较高，继续交易”或
  “交易风险较高，继续交易”，仅增强风险提示而不改变报价、授权和提交门禁；余额不足、
  授权检查、准备和提交等高优先级状态仍保持原文案。

### Liquidity

- 只保留 V2/V3 管理，不提供 V4 或 Pancake Infinity 流动性管理。
- BSC 开放 PancakeSwap V2/V3、FSTSwap V2、Uniswap V2/V3。
- Base、Ethereum、Arbitrum One 只开放 Uniswap V2/V3；Robinhood 同样只开放
  Uniswap V2/V3，并使用 `0.01% / 0.05% / 0.3% / 1%` 四档 V3 fee。
- PGP 只开放 PGPSwap V2。
- X Layer 开放 Uniswap V2/V3，以及 PotatoSwap、DYORSwap、XLS、OKIE V2；
  官方 Uniswap V3 使用 `0.01% / 0.05% / 0.3% / 1%` 四档 fee，QuickSwap
  Algebra V3 仍只作为 RouteFi Swap venue。
- 已实现 pair/pool/position 查询、添加、移除、授权、V3 increase/decrease、
  collect、空仓位 burn、Gas 预估和链级 pending 状态隔离。
- 新增或追加流动性的最终交易确认成功后，会自动回到“管理流动性”页签并刷新
  当前币对的池、仓位和余额；授权阶段、待确认或失败交易不会触发切换。

### Solana、静态数据与交易反馈

- Solana 使用独立按需 runtime，支持注入钱包、代币与余额、报价和提交、
  SOL/WSOL、Token-2022、自定义 Mint、风险、K 线和本地历史。
- 静态数据已接入 Manifest、Token List、Token Ranking、Banner、Announcements、
  SHA-256 校验、last-known-good 缓存、内容寻址发布和回滚。Ranking/Announcements
  前端现已按各自 `schemaVersion` 同时兼容 v1 旧正文和 v2 国际化 map，正文按当前
  界面语言、`en-US`、空字符串依次回退；后端 v2 数据契约仍处于待后端实现状态，
  生产数据尚未据此宣称完成升级。生产客户端以当前部署站点 origin 读取
  `/manifest.json` 与 `/data/**`，同一份构建产物不再固化静态数据域名；远端失败但
  缓存非空时直接展示缓存正文，只有缓存为空时显示加载失败。
- Token List、Token Ranking 与 Announcements 的 last-known-good 已迁入独立
  IndexedDB `w.staticDataCache.v1/resources`，新网络结果不再占用 localStorage；每个
  static-data client 保留内存热层，IndexedDB 不可用时继续以会话内存和网络工作。
  数据库内部 schema 已升级为 2，并使用 `resourceMetadata` 维护近似字节数和 LRU 时间；
  Token List/Ranking 各最多缓存 16 条链；公告使用一个快照记录承载最多 30 项内容，
  三类数据合计采用 32 MiB 软上限。
  超限清理优先移除当前 Manifest 外的数据，再移除最久未使用的非当前链整份快照，
  不截断单份业务列表；当前链两类记录与本次写入 key 始终受保护。
  旧 localStorage 三类 key 只读迁移保留 3 个后续稳定版本，校验和 IDB 事务成功后才删除；
  到期清理由 `STATIC-DATA-IDB-V1-LOCALSTORAGE-MIGRATION` 待办提醒。
- 首屏启动时会与 App 模块并行加载存储维护逻辑，并按集中注册表严格清理 localStorage：
  只保留当前项目精确 key 和通过支持链、地址格式校验的动态 key，其他同源历史 key
  逐项删除且不调用 `clear()`；并行窗口内的用户写入仍由同一套按需恢复逻辑兜底。
  清理后执行最小写入探测；配额仍不足时依次回收迁移静态缓存、Banner、token metadata
  和代币选择，偏好、自定义代币、交易历史及 pending 记录始终受保护。写入配额恢复在
  用户操作时也会复用同一策略；偏好写失败时保留会话最新值，自定义代币导入失败会
  停留在弹层并反馈。
- 界面语言现支持简体中文、繁体中文、English、한국어、日本語；韩语和日语沿现有
  app/EVM/EVM deferred/Solana/Liquidity 动态语言包边界加载，继续复用
  `w.userPreferences.v2`。Ranking 卡片、详情和全局公告会随语言立即重算正文，不改变
  公告 ID、缓存 key 或静态数据请求路径。
- v1 Fixture 兼容验收使用 Manifest revision
  `2026-07-27.token-schema-test.1`：BSC Ranking
  `2026-07-13.internal-test.1` / `6b80c63a8c45ea09bcb0a2f1466635b98038d1c2a98c184b4aeedfa11de020f7`，
  Solana Ranking `2026-07-12.ranking-test.2` /
  `8af39d7a094ab9233aac34e3c1d1a56e0916ccbf6c79eee487f28ac8131ff7c6`，
  Announcements `2026-07-22.announcement-test.3` /
  `f1a7ea174c65bdd43b78612a677a9ac9c10dab8d62e480b88261e686181b5933`。
  Control Chrome 在 1440×900 与 390×844 下确认 EVM/Solana 旧正文、榜单详情、长公告、
  换行和 Emoji 均正常，移动端弹层无横向溢出。
- 当前本地 Fixture 已原地升级到 Manifest revision
  `2026-08-11.static-i18n-v2.1`；三份资源 version 均为
  `2026-08-11.i18n-v2.1`，BSC Ranking hash 为
  `72db267ac970e661745c87cf92a3d0469fe51bec5a2950f7f612cc18d85b991c`，
  Solana Ranking hash 为
  `528dd30e0770f0830ea3474bbbc4240aafce329547313577bf997030e860b8b4`，
  Announcements hash 为
  `30959a35ac273307f115bb0dec1336a15088e3cbc224ec187e831125f6e49c75`。
  Control Chrome 已通过 v2 冷加载、保留 v1 缓存读取新 hash、EVM 现有榜单刷新入口、
  Solana 自动加载、五语言正文、英文/空字符串回退、未知 key、新旧字段并存、长文本
  移动端滚动和无横向溢出；语言切换前后观察到的 `/testResources/**` 资源清单不变，
  两个验收 origin 均无应用来源控制台错误。Fixture hash 与 parser 另由单元测试校验。
- 品牌 Loading 不预取 Banner feature、Manifest 或远端 Banner JSON。EVM Swap
  页面挂载后加载 Banner feature 并恢复 last-known-good 缓存；Solana 还需等待
  Banner 接近视口。远端 Manifest/payload 在主要内容就绪后至少 2000ms 的
  delayed idle 中校验，显式重试可绕过自动门禁。
- EVM 与 Solana 共用全局交易 toast、区块浏览器入口和本地交易历史；每条
  toast 在创建或状态更新后显示 5 秒，悬停/聚焦时暂停，自动关闭只隐藏 UI。
  EVM 隐藏后的 submitted 交易收到 success/failed 更新会重新显示，不影响
  receipt 跟踪或 `/transactions` 按当前钱包和网络加载的真实记录。

## 技术与质量状态

- 技术栈：Preact 10、TypeScript 5、Vite 7、viem 2、Solana Web3.js 1、
  Vitest 4、Playwright 1；包管理器为 `pnpm@11.9.0`。
- 完整代码门禁为 `pnpm run check`，覆盖 ESLint、单元/组件测试、RPC 配置、
  i18n、TypeScript、静态资源、CSS 兼容、生产构建、内部 RPC 泄漏、生产日志和
  首屏 runtime 边界；发布前使用 `pnpm run check:full` 追加 E2E。
- 全站 15 份 CSS 已移除 `color-mix()`、`aspect-ratio`、`inset` 简写、逻辑方向
  属性与 `overflow-wrap: anywhere` 等超出 Chrome/WebView 80、Safari 14 基线的
  写法；浅色/深色混合色集中为静态 `--legacy-mix-*` 令牌，透明色使用传统
  `rgba()`，避免旧 WebView 将未识别颜色回退为黑色或 `currentColor`。
- Header Logo、Header 主题按钮和兑换币种切换按钮继续使用静态主题令牌；
  appearance WebKit 配对、基础键盘焦点、物理方向长属性和响应式 Banner 尺寸已
  纳入统一兼容门禁。
- flex `gap` 使用运行时布局能力检测；不支持的内核添加 `.no-flex-gap` 并按需加载
  公共 fallback 样式恢复行/列间距，不占用现代浏览器首屏 CSS；Chrome/WebView 83
  仍依赖该文件，不能删除。弹层已经使用显式固定 panel 高度和传统 flex，不再需要
  fallback 改写 dialog 的高度或 body 增长语义；该文件只恢复不支持 flex gap 的子项间距。
  所有 flex 间距及媒体查询覆盖必须同步兼容变量，门禁同时
  核对能力检测入口、选择器登记和间距轴。
- 启动能力检测失败页保留升级与缺失能力提示，并本地展示 12px 的系统、
  浏览器/WebView、语言、时区、屏幕和原始 User-Agent 诊断信息；识别结果不上传，
  也不参与支持判断。模块入口之前现另有 ES5 经典启动监控和静态诊断页：不支持
  ES Modules、入口语法/资源失败、App 动态导入失败或 12 秒启动超时均会直接显示
  原有升级提示及本机信息，不再因 `Unexpected token '='` 留下空白 `#app`。此前
  `Application module failed to load` 会吞掉 App 分块的原始异常；现已区分动态导入
  与首次渲染失败并显示异常名称和消息，显示具体原因时会立即取消超时计时器，不会
  稍后改写成 `Application entry timeout`。旧 HTML 引用已删除 hash 分块或临时网络失败
  时，同一标签页会自动刷新一次；成功后清除标记，连续失败则停留在诊断页而不循环。
  正常页面完成渲染后监控即卸载。
- Chrome/WebView 83 访问局域网 Vite 开发地址时的 `Unexpected token '='` 已定位为
  开发服务器默认 `esnext` 原样输出业务模块中的 `??=`；开发源码转换、依赖预构建与
  生产构建现统一使用 ES2020 目标。该调整不改变现有生产目标，也不新增运行时兼容包。
- 旧移动 WebView 的共享弹层现统一在首帧绘制前跟随 `visualViewport` 的宽、高和横纵偏移，
  后续视口事件按动画帧合并并跳过未变化值。变量长内容显式选择 `compact`、`standard`
  或 `tall` 档位，固定内容则按业务区块或数据项数量声明像素高度和可选上限；bottom sheet 使用外层 motion frame 以 200ms linear 将 height 从 0
  展开到目标像素高度，内部 panel 从首帧起即保持相同 height/max-height 并被 frame 裁切。panel 和业务内容
  不执行 transform、margin 或自身 height 动画，也不读取真实内容高度；Base 的面板结构只用
  传统 flex，不使用 CSS Grid。公告显式保持固定高度中央定位并只淡入，设置软键盘适配仅在聚焦输入框实际越界时滚动；
  结构 panel 的程序化焦点统一移除 UA outline，触摸/鼠标控件焦点通过输入方式状态
  移除不跟随圆角的矩形描边，打开时使用 `preventScroll` 避免浏览器滚动尚在裁切中的 panel，
  真实交互控件的键盘焦点提示保持不变。
- EVM 与 Solana 的选择/管理代币流程现共用一个同步 `TokenDialogShell`；该组件是现有
  `BaseDialog` 的生命周期壳，不是另写的弹层基础。首次点击先稳定挂载 header、有限高度的
  可滚动 body 与加载反馈，Selector 和管理内容继续异步加载；宽度和 padding 等首帧几何已从
  `dialog-extras` 提前到基础 CSS，生产异步样式到达时不再二次改写 panel。两种视图以
  单一语义状态原子切换并复用同一个 panel/body DOM，切换时重置 body `scrollTop`，不再卸载
  弹层、维护任何选币专用动画状态、重播入场动画或短暂释放根滚动锁；选币与其他长弹层一样
  只声明 Base 的 `tall` 档位。`BaseDialog` 的滚动锁
  按 owner 计数，其他并存弹层尚未关闭时不会误移除 `dialog-open`。
- 旧设备回归已补齐公告标题固定 8px 物理间距、Header 钱包地址固定展示后三位省略号与
  末四位、榜单详情 portal 降级/延迟成功连续性和 sticky Header。榜单详情一次打开期间
  固定渲染目标，renderer 到达后只供下一次打开直接挂到 `document.body`，不再卸载重建并
  重播动画；首次就地降级继续复用 `BaseDialog`，但已移到 `.token-ranking-panel` 的同级，
  不再受该 panel 的 `z-index: 1` 层叠上下文限制或被移动底部导航覆盖。详情 panel 同时删除了业务 CSS
  重复的 `calc(100vw - 32px)` 宽度限制：桌面继承 `BaseDialog` 的 520px 上限，移动首次就地与后续 portal 均铺满可视视口宽度。榜单移动整卡命中层现使用明确的
  100% 宽高、传统物理定位及触摸行为，避免旧内核把空按钮计算成不可点击区域。详情通过 shared
  `MobileDragExpandableBaseDialog` 继续派生自 `BaseDialog`：移动初始高度按
  `230px + 信息行数 × 48px` 计算并以 600px 封顶，body 使用普通 block 流；信息行使用传统 flex，信息卡按
  `2px + 信息行数 × 48px` 保留最小高度，既不被剩余空间拉伸，也不会在移动端被压缩隐藏。入场结束后仅测量
  一次 body overflow，把 `min(完整内容高度, 600px, visualViewport.height - 8px)` 保存为展开上限而不自动改高；
  用户从 body 顶部向上拖动时才通过动画帧拉开，达到上限后恢复内容滚动，拖动过程不触发 React 重渲染或重复测量。
  Chrome/WebView 80–83 的长 bottom sheet 通过固定 panel 内的 body flex 滚动保持标题固定，
  固定短内容使用按结构收紧的数值目标；品牌 M loader 已成为
  pending shell 同级 fixed 层，并以 `left/top: 50%` 与传统 transform 相对视口定位，
  不再嵌在带 filter 的壳层中，也不依赖旧内核的 fixed stretch + flex 计算。
- 设置弹层不再套用 `tall`：EVM 与 Solana 共用 600px 固定移动目标，较矮视口仍由 Base 以 `H - 8px`
  裁切并让 body 滚动。默认交易速度和滑点上限容器的外层阴影均已移除，
  选中项的主题色内描边保持不变。钱包选择按选项数量封顶 560px，钱包详情固定 340px，撤销授权确认固定 460px；
  网络、选币、历史、图表和风险等变量长内容继续使用共享档位。
- 首屏、首次报价、Bundle、RPC、各链 Handler 与静态资源均有独立脚本门禁；
  当前预算和测量方法见 [`performance-budget.md`](performance-budget.md)。
- 生产 `build` 固定先执行完整单元/组件测试；新增功能必须同步增加覆盖主要路径和关键边界的测试，
  缺陷修复必须增加回归用例。浏览器交互、响应式布局和跨页面流程继续由 `check:full` 的 E2E 补充。
- CSS/交互兼容门禁现同时解析经典启动脚本并拒绝箭头函数、现代声明、默认参数、
  可选链、模板字符串、BigInt 字面量等旧 WebView 无法解析的语法，同时固定 Vite
  开发源码、开发依赖预构建和生产构建的 ES2020 目标及静态白屏降级标记。
- `.env` 与所有秘密文件不得被读取或输出；生产构建同时扫描内部 RPC 与调试
  标记。详细安全边界见 [`project-rules.md`](project-rules.md)。

### 2026-08-14 BSC Cheese Handler P3 部署快照

- 用户确认 fresh preview 后，新 Handler `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309`
  通过交易 `0xab7862bdce66ffc676ce0fde1d10340f9a0954d841a132393c9e421ea15bb4db`
  部署于 BSC block `115725662`，部署 value 为 `0`；owner 仍为
  `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- 独立部署验证确认 creation/runtime 与当前源码一致，runtime 为 `21751` bytes，EIP-1967
  implementation/admin/beacon 三槽为零，部署后余额为零，owner/非 owner 提款门禁符合预期。
- 新地址上的 Cheese 六样本、关键 PoolManager selector、20 项批次和既有
  FourMeme/OpenFour/Flap/RouteFi 池类型回归均通过；专项验证器同时修复了 immutable owner
  runtime 模板比较的假阴性，并改为复用部署编译器。
- `pnpm run validate:handler:bsc` 全量 BSC 组合门禁通过；指定新地址的部署验证、Cheese deployed
  验证和价格验证通过。`pnpm run check` 通过 279 个测试文件、2014 个测试以及 lint、i18n、
  TypeScript、build、生产日志与首屏边界门禁。
- P4 fresh preview 经用户单独确认后，交易
  `0x3164f5a9ec0355b5de80c7f6609fc7f9c5cb1075ce66d408b5ecf781d391f58b` 在 BSC block
  `115728638` 向新 Handler 精确转入 `0.001 BNB`；真实余额、RouteFi/内盘价格、KELL
  internal/routed 测税和提款权限 `eth_call` 均通过，验收前后余额不变。
- P3/P4 阶段只完成部署、充值和只读验收；P5 随后已完成待发布 Profile 切换和本地真实 RPC
  联调，但仍未执行正式发布、旧 Handler 提现或真实 Cheese 买卖。

### 2026-08-13 发布版本验证快照

- `pnpm run check` 通过：279 个测试文件、2014 个单元/组件测试全部通过；lint、RPC 配置、
  i18n、TypeScript、静态资源、CSS 兼容、localStorage key 注册表、生产构建、flex-gap 产物、
  内部 RPC 泄漏、生产日志和首屏 runtime 边界门禁均通过，Vite 7.3.6 转换 1089 个模块。
- `pnpm run test:e2e` 的 53 个 Chromium 用例全部通过，覆盖 Cheese、FourMeme 和 Flap 的
  BSC 内盘 mock 买卖，以及普通兑换、跨链壳层和旧设备兼容回归；`pnpm run validate:handler:bsc`
  的价格、税率、Cheese 候选和 V2 Routing 组合只读门禁全部通过。
- 普通生产构建前后的 `public/version.json` 与 `dist/version.json` 均保持
  `v20260812.3`，确认不会错误递增。发布版本的本地日期递增/跨日重置、版本文件写入、
  Telegram 配置预检先于版本更新、更新先于构建、版本化 ZIP 文件名、ZIP 内版本校验以及
  移动后分发顺序均有自动化测试；PowerShell 发布脚本语法检查通过。
- Telegram 发布模块的 Git 增量范围、非祖先检查点拒绝、caption 截断、50 MB 联网前门禁、
  multipart `sendDocument`、API 错误脱敏和成功检查点持久化均通过 mock 测试。本次验证未执行
  `package:zip`，因此没有消耗正式版本号、写入外部发布目录或向真实 Telegram 频道发消息。
- 当前 Bundle 基线为 SiteFooter JS 1,596B、App 8,769B、App 静态闭包 16,618B、
  SwapPage 21,861B、EvmShell 8,107B、EvmShell 静态闭包 29,276B、SolanaShell 15,382B、
  Solana 静态闭包 38,254B、初始 CSS 11,702B，全部通过既有预算。

### 2026-08-13 存储配额修复验证快照

- `pnpm run check` 通过：271 个测试文件、1951 个单元/组件测试全部通过；lint、RPC 配置、
  i18n、TypeScript、静态资源、CSS 兼容、localStorage key 注册表、生产构建、flex-gap 产物、
  内部 RPC 泄漏、生产日志和首屏 runtime 边界门禁均通过，Vite 7.3.6 转换 1076 个模块。
- 当前生产基线为 App 8,770B、App 静态闭包 16,619B、SwapPage 21,751B、EvmShell 8,105B、
  EvmShell 静态闭包 29,272B、SolanaShell 15,375B、Solana 静态闭包 38,247B、初始 CSS
  11,702B gzip；全部满足现有硬门禁。
- Control Chrome 在用户 Chrome 的本地 3000 端口页面完成重载、钱包选择弹层与代币选择弹层
  冒烟验证；页面可正常恢复到兑换主界面，应用来源控制台无错误。观察到的错误仅来自
  Immersive Translate 扩展自身的版本不匹配，不属于项目代码。

### 2026-08-11 仓库验证快照

- `pnpm run check` 通过：265 个测试文件、1879 个单元/组件测试全部通过；lint、RPC 配置、
  i18n、TypeScript、静态资源、CSS 兼容、生产构建、flex-gap 产物、内部 RPC 泄漏、生产日志和
  首屏 runtime 边界门禁均通过，Vite 7.3.6 转换 1051 个模块。
- `pnpm run test:e2e` 通过：47 个 Chromium 用例全部通过；其中旧设备专项 15 项覆盖
  360×568、360×740、390×568、390×844、768×900 与 1280×900。正常动效用例在 430×932 暂停
  `dialogHeightOpen` 首帧后确认 frame 高度为 0、固定 panel 高度为 792px、panel transform 为
  `none`，结束后 frame 高度仍为 792px 且 panel 精确贴合可视底边。390×844 的 `tall` 目标为
  717px，360×568 的 `.no-flex-gap` 路径目标为 482px；两条路径使用同一 frame/panel/flex 结构，
  不再存在选币专用动画分支；同一 390×844 回归中，EVM 设置弹层取得固定 600px 目标。
- 旧设备专项继续验证长代币/网络列表只在 `.dialog-body` 内滚动、标题与关闭按钮固定，
  Selector 与管理视图切换期间复用同一 backdrop/frame/panel/body 节点、滚动归零且根锁不断开；
  center 弹层不执行 height/transform 位移动画，榜单详情首次降级与后续 body portal 均保持移动端
  全宽并高于底部导航。新增 390×568 用例确认 48 行长详情完成入场和单次测量后仍停在 278px，
  展开上限为 560px；向上拖动后高度到达 560px，panel 底边仍不超过可视视口。所有生产
  `BaseDialog` 调用均已由 TypeScript 强制声明稳定高度档位或业务数值目标。
- 当前生产基线为 App 8,362B、App 静态闭包 16,106B、SwapPage 21,628B、EvmShell 7,811B、
  EvmShell 静态闭包 28,465B、SolanaShell 15,518B、Solana 静态闭包 37,760B、初始 CSS
  11,702B gzip；全部继续满足既有硬门禁。
- 此前在 vivo V2156FA（Android 11、TokenPocket 2.24.0、System WebView 83.0.4103.106）的 ADB
  逐帧证据已确认旧 panel transform 会让复杂子层按错误坐标提前合成。本轮最终结构已完整删除
  panel transform、负 margin、两帧准备状态与 `.no-flex-gap` dialog 特例；但设备在最终录屏前从
  ADB 和 Windows 设备列表中断开，因此本快照不把重构后的真机复测标记为已通过，待设备重新连接后补录。
- 本轮 Control Chrome 使用用户已打开的本地 3000 端口页面复核真实榜单数据：390×568 下
  `Asian games` 详情入场后初始/当前高度均为 326px，测量只写入 560px 展开上限，panel 底边为
  568px；把视口收窄到 390×420 后上限自动重夹到 412px、panel 底边为 420px。页面未出现应用来源
  控制台错误；实际向上拖动到上限的手势路径由生产构建 E2E 覆盖。
- 零输入币余额已加入独立 E2E 回归：余额解析完成为 `0` 时 CTA 必须显示并禁用为
  “余额不足”，同时由提交前门禁保证不进入交易构造或钱包请求；该问题属于全设备业务
  状态缺陷，不再误归类为旧 WebView 样式问题。
- Native Wrap、Native Unwrap、Exact Output 提交和“提交后写入交易历史”
  四个历史失败已修复：BSC E2E RPC 补齐 `eth_estimateGas`，RouteFi 原生币输入
  独立等待后台 Gas Price readiness，钱包连接启用默认 Gas 刷新时立即重启共享
  调度任务。这些用例使用记录交易请求并返回固定哈希的 mock 钱包，不执行真实
  钱包签名或链上广播。

## 当前事实源

| 事实 | 来源 |
| --- | --- |
| 产品、交易与安全边界 | [`project-rules.md`](project-rules.md) |
| EVM 网络与生产入口 | `src/ecosystems/evm/config/chains.ts`、`chain-registry.ts`、`registrations/` |
| 链级地址与能力 | `src/ecosystems/evm/config/profiles/<chain>/` |
| Handler 部署事实 | `ca/<chain>/deployments/` 与对应 `ca/<chain>/README.md` |
| 前端复用与运行时 | [`frontend-reuse-guide.md`](frontend-reuse-guide.md)、[`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md) |
| RouteFi 行为 | [`routefi-onchain-integration.md`](routefi-onchain-integration.md)、[`routefi-protocol-pool-display.md`](routefi-protocol-pool-display.md) |
| 静态数据发布 | [`backend/static-json-data-backend-integration.md`](backend/static-json-data-backend-integration.md)、[`backend/token-list-v2-routing.md`](backend/token-list-v2-routing.md) |
| 人工验收状态 | [`manual-verification/README.md`](manual-verification/README.md) |

新增需求出现时，应直接更新当前状态和对应专项规范；不要恢复已完成计划或把
历史清单重新当作待办。
