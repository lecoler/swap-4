# W 项目状态总览

更新时间：2026-09-05

本文只描述当前有效状态，不记录逐任务完成流水。历史计划、阶段结果和已删除
人工清单统一从 Git 查询。

## 项目定位

- 对外品牌为 `MuskSwap`，内部代码命名空间和存储 key 保持 `W` / `w`。
- 项目是由 Vite 构建的静态 Web3 前端，支持 EVM 与 Solana Swap、EVM
  Liquidity、交易记录和链上交易反馈。
- 当前生产发布范围包含 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer 和
  Solana；仓库另已完成 Robinhood（4663）接入实现。七条 EVM 链共享按 Chain ID
  参数化且按链动态加载的 EVM runtime；无历史偏好时 BSC 是默认 EVM 链。
- BSC 普通币、子母币与内盘 Swap 已由 Unified Single Plan 接管；V26 部署继续使用 V7 方法名和 tuple schema，
  其他 EVM 链继续使用各自现有 RouteFi 体系；生产站点不依赖自建报价或签名后端，静态数据通过内容寻址 JSON 发布。
  BSC QuoteFacade 当前为 `0x65D38161De6FE7377297EF3A845C0c9Ffa312AB7`，交易 target 与默认授权 Executor 为
  `0x131d9aBF313Ca1239F37649284a005c37BEd41C5`；仅 FourMeme V2 卖出授权官方 TokenManager2
  `0x5c952063c7fc8610FFDB798152D69F0B9550762b`，交易 target 仍为 Executor。V24 及更早 Executor 只进入授权管理供撤销历史额度。
- BSC Unified 周期报价只使用 V7 自身的 cached quote 与 best discovery，不再挂载旧 RouteFi 路径发现。
  Unified Route 缓存严格按链、方向、币对、quote side、Profile、QuoteFacade 与 Executor 隔离，不进行
  A→B 到 B→A 的反推，也不从其他币对借用路线。用户金额稳定 100ms 后立即完整寻路；已有缓存路线时并行按
  当前金额重报价并先作为同 request key 的可执行过渡结果，完整寻路完成即立刻覆盖，不等待下一周期。相同金额
  在 30 秒窗口内只刷新缓存路线，达到重发现周期后仍保留缓存报价直至最新 discovery 接管；不比较两条路线经济性。
  完整寻路失败但缓存路线仍可报价时保留缓存结果，并按金额记录本次尝试，避免每个 BSC 报价周期重复完整寻路。
  同 Route key 已增加 generation、AbortSignal 复核和串行 writer；迟到报价不能删除或覆盖当前 Route。
  `quoteCachedExact*` 返回的有效 plan 经校验后直接更新当前 Route，不因 routeHash 变化追加 best discovery。
  TokenPriceLens 仍可读取交易 Route，
  但只能填充空缓存或更新自身来源，不能覆盖交易来源；交易使用其 Route 前会按当前金额固定路线重询价并提升为交易来源。
  缓存 Route 与最新 Route 的经济性比较及开发环境丢弃路径诊断均已移除。
  周期报价任务只随 chain、交易模式或 quote identity 变化而替换；readiness 使用独立即时任务且明确跳过报价，
  quote 结果、动态滑点和 allowance 状态变化不会重建周期任务。周期报价严格在上一次请求完成后按链间隔继续；
  同一 quote identity 仍有硬有效预览时，后台刷新不显示“报价确认中”，只在首次、身份变化或硬过期时显示加载态。
  V7 测税按币对、账户与 `mainRoute.routeHash` 复用同一进行中请求，周期报价只更新预估数量且 Route 未变时
  不再取消并重启 Simulator；EVM UI 市价缓存直接复用当前链报价硬有效期，BSC 当前为 12 秒，命中新鲜值时不重复调用 PriceLens 或反写 Route 缓存。
  TokenPriceLens 当前地址为 `0xfF276Fb1452197Bc32c5C7bCe62bd5368cD8C67d`；普通币/热门币两侧同时估值时，前端把当前已验证的
  A→B Unified Route 作为只读 pair spot 输入，Lens 选择更可靠的一侧独立 USD 锚点并推导另一侧，保证两侧市值与当前兑换池状态一致；
  原有 WBNB→Token 独立发现路线仍只用于锚点和价格缓存，pair Route 不会写入价格路线缓存，也不参与交易结算。
  页面在当前 Route 首次到达时立即用 `routeHash` 隔离、与当前链报价硬有效期相同的内存 key 刷新 pair 估值，先前独立价格缓存不能压住该首轮请求；同一路线的后续周期仍复用缓存。
  Pancake V3 `slot0` 已按 BSC
  实际 `uint32 feeProtocol` 解码，无法读取池 spot 时才沿已发现路线使用 0.01/0.1/1 美元低冲击样本逐级重报价。
  子母币现价在没有可复用路线时先按 Token List 的 child router/base hints 独立发现 `WBNB -> child` 路线，
  再交给 TokenPriceLens 读取池 spot；该价格路线使用 `parent-child` 缓存身份，与普通路线隔离且不能覆盖交易来源。
  主网样例 `0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72` 已恢复约 `0.000338 USD` 的市价展示。
  混合 V3→V3→V2 样例 `0x8756A7214afe56c796653CBC996572319A7E6aEC` 的验证不再绑定会随市场变化失效的
  固定价格区间；必须在两个 RPC 返回同一路线、偏差不超过 1% 的正值 `POOL_SPOT`、可复用路线及 quote 对比结果，
  避免把不同区块间的正常市价变化误报为辅助合约失败。
  OpenFour Helper 的 8 字段流动性快照已按真实 ABI 顺序解码，避免把 `remainingForSale` 误读为 `lastPrice`；
  回归代币 `0xDAB2eeD4F4fD5EbA93dE7823D00B1369011352dc` 已在两个 RPC 与同区块 Helper/Oracle 原值一致，
  当前验证价格约 `7.0873e-6 USD`。
  PoolClassifier 对仍保留 OpenFour Core 注册信息的已迁移代币可能返回 OpenFour；前端 selection 现对候选代币并行读取
  `tokenPhase()`，阶段 `>= 3` 或无法确认阶段时收敛为普通 Unified。BSC 用户提供并已核验 bytecode 的 LBD
  `0x186c561DB134466a444A6aA75F9Ecb0b3d93FFFf` 当前阶段为 `3`；本地 Chrome 以 `0.001 BNB → LBD`
  回归后使用 Unified / Pancake V2 成功报价，价格影响约 `-1%`，总税率为 `5%`，展开明细显示 LBD 买 `5%`、卖 `5%`、转 `0%`。
  GoPlus 原始 `cannot_buy=0`、`cannot_sell_all=0` 在正向风险标签下均显示 `Yes`，风险状态仍按原始负向字段计算；未点击交易。
  以上抑制只作用于 Unified runtime，其他 EVM 链现有报价与 Handler 市价调度保持不变。
  最终 Gas 预估全 EVM 只执行一次，失败直接解析并提示，不切换节点、不替换 calldata、不触发报价或税率重试。
- BSC Unified 当前 Profile revision 为 `bsc-single-plan-v7-20260831-v26`。普通交易、子母币的 Exact Input / Exact Output
  与四类内盘的 Exact Input 统一绑定 V26 QuoteFacade `0x65D38161De6FE7377297EF3A845C0c9Ffa312AB7`，交易 target 与默认 spender 使用
  Executor `0x131d9aBF313Ca1239F37649284a005c37BEd41C5`；仅 FourMeme 受限代币卖出使用路线配置的官方 TokenManager spender，不改变交易 target，且不再切换旧 V9 Exact Output 兼容通道。
  QuoteFacade 只读 `eth_call` 模拟上限统一为 `55_000_000`，Executor plan 内部 `attemptGasLimit` 统一为
  `30_000_000`；钱包最终交易的外层 Gas 仍按最终 `{ account, to, data, value }` 单次预估。V26 QuoteFacade 与
  Executor ABI 均和仓库原 V24 参考逐项一致，两个公开 swap 方法签名不变；保留的 `executeExactInputPlanFromV24` 是 `OnlySelf`
  内部兼容入口，不进入浏览器最小生产 ABI。协议枚举继续为 `0..7`；V26 `bytes32` 业务 reason、顶层 custom error 与
  `PlanExecutionFailed` 子选择器已经纳入统一错误解析；其中资料包记录的 FourMeme 卖出 `Error(string)` allowance failure hash 精确提示重新授权，其他 `Error(string)` 与 `InsufficientOutput` 仍使用对应的固定用户文案。
  BSC 热门代币清单现为 20 个，NFLXB 使用本地头像 `/assets/tokens/56/nflxb.webp`。
  内盘 V7 报价会附带平台详情，Cheese `tokenType` 3/4 都读取官方买卖税率；样例
  `0x7bc86A5121921390549c72953A3391C0cC5d6666` 已验证为买 1% / 卖 1%。
  Flap 样例 [Cursey `0xD6b2bB33a7A388021877fb6DE594700Feb267777`](https://bscscan.com/address/0xD6b2bB33a7A388021877fb6DE594700Feb267777)
  的 Portal `getTokenV8Safe` 原始方向税为买 0 / 卖 100 bps，而 [Flap 主页面](https://flap.sh/bnb/0xD6b2bB33a7A388021877fb6DE594700Feb267777)
  按总税收显示买 1% / 卖 1%。前端现对 Flap 已知方向按 `max(原始方向税, 100 bps)` 生成详情展示，不做单币地址硬编码；
  自动滑点和价格影响仍使用原始方向税，避免把已含在曲线报价内的基础费重复叠加。该 token 是 45-byte EIP-1167 固定克隆，
  BscScan 和双 RPC 均解析其 implementation 为 [`0x024f18294970B5c76c0691b87f138A0317156422`](https://bscscan.com/address/0x024f18294970B5c76c0691b87f138A0317156422)。
  本地 Chrome 以 `0.001 BNB → Cursey` 回归得到有效内盘报价，详情稳定显示买 1% / 卖 1%，接收框带原生 `readonly`
  且不能进入 Exact Output；未点击交易。`pnpm run lint`、`pnpm exec tsc --noEmit` 与完整 `pnpm run build` 均通过，
  当前为 323 个测试文件、2501 项测试。
  当前 ABI 继续包含 `quoteInternalExactOutputV7`，但产品层 FourMeme、OpenFour、Flap、Cheese 接收框全部只读，
  只允许 Exact Input；子母币 Exact Output 保持开放。四类内盘继续通过同一个 V26 部署通道报价和构造交易。
  V26 在合约内增加自适应工厂 clone 预期税率与输入税 V2 兼容筛选；Exact Input 仍取最大预期输出。该合约内部处理不是
  前端旧 Profile 回退。前端不插入中间币、不硬编码池，也不对计划内已包含的 `80 bps` 费用或预期税率重复扣减。
  QuoteFacade 和 Profile revision
  均进入 route/price/tax 缓存身份，切换后旧 Facade 缓存不能被读取或混入新计划。
  资料包 37 个文件的 manifest hash、17/35 项 ABI、公开 selector、错误映射和关键证据已通过本地一致性核验；
  双公共 RPC 回读 V26 QuoteFacade runtime code hash 均为
  `0x1ea33b4956022c144ab03a1549ee7efe9e641f1252be7f137129b3f6635bcc17`，Executor runtime code hash 均为
  `0xc348d54df96a0a0552a365715589809502f148d23e3c1adb822a09f2a1d99d68`，标准代理槽均为零，依赖绑定与
  `paused=false` 一致。1Piece 卖出 Exact Input / Exact Output 已在两个节点以 V26 ABI 成功只读解码；合约方资料的
  固定 fork 还覆盖普通币、子母币、内盘和自适应 clone，但明确未执行主网交易 canary，因此当前不把配置切换表述为
  真实钱包交易验收。
  兑换路径继续把 `protocolType=7` 逐腿映射为 FourMeme、OpenFour、Flap 或 Cheese，并显示对应池子图标。
  Flap 样例 `0x45e89769655e47ef1b99b8f3390c9e43bd5b7777` 当前分类为未开外盘的 DJTB 募集池；
  BNB/USDT Exact Input 与 BNB Exact Output 页面报价均成功，当前 QuoteFacade 未复现无法报价。
- 普通币与子母币“总税率”使用来源胶囊：真实账户动态模拟为绿色、Simulator 为蓝色、第三方兜底为橙色、
  全部自动来源失败为红色，手动模式为中性灰；关闭自动滑点后仍执行并展示路径基础税、代币交易附加税和总税率，
  手动滑点本身不参与税率计算。来源只控制展示，不反向修改报价、滑点或交易参数。展开后的币符路径行提供
  “此路径的基础交易税，由模拟交易获得、仅作参考”的独立说明；设置弹层的滑点上限也提供高容差可能改善成功率但价格更不利的风险说明。BSC 子母币的 `evm-v2-child` 选择模式已显式进入同一 Unified 税率运行时；
  `1 USDT -> 0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72` 页面回归显示路径基础税 4%、附加税 0%、总税率 4%，手动滑点下仍持续展示。
- BSC Unified 普通币与子母币的真实账户动态税现覆盖上方支付框和下方接收框；Exact Output 使用当前
  `requiredAmountIn` 将同一路线规范化为 Exact Input 诊断后执行。内盘、余额不足及 ERC-20 授权不足仍按既有门禁跳过。
  本地 Chrome 已验证在 BNB → USDT 的下方接收框输入 `1 USDT` 后，Exact Output 报价、总税率、路径基础税与
  代币交易附加税均持续展示，交易按钮保持可用。
- EVM Swap 授权 CTA 已改为提前决策：Unified 固定 spender 在选中 ERC-20 后即预载 allowance，当前金额的
  授权计划未完成前保持单一禁用/loading 的“检查授权中”，完成后在同一个固定高度 CTA 容器内切换为交易或
  分步授权布局，不再等用户点击交易后突变。切换采用 180ms opacity/transform 动画并遵守减少动态效果；原生币、
  其他后台余额/Gas/钱包能力等待及尚未迁移 EVM 链的 mode/pool 预载规则保持原行为。
- 设置中的 EVM 授权管理已拆为独立按需模块；原有内置 Token × spender 扫描在所有链保持运行，Ethereum、
  BSC、Arbitrum One 与 Base 额外合并 GoPlus 授权候选。内置扫描只处理选币余额缓存中 `raw > 0` 的代币并按余额降序排列；零余额或没有可用余额快照的代币不读取 allowance，且不为筛选新增余额查询；
  bytecode 与 allowance RPC 已改为串行节流队列；内置扫描每批发布累计结果，非零授权满 10 项即先展示第一页，剩余数据继续后台读取。第三方数据按链和钱包进入独立 IndexedDB 缓存，列表每页 10 项，
  allowance 只核验当前页；只有本地 spender 注册表明确收录的地址标记为安全，GoPlus 未报告风险的外部地址统一标记未知，第三方结果不能提升为安全。GoPlus 成功时才显示风险筛选和可跳转的数据
  来源页脚；浏览器默认请求已修正原生 `fetch` 接收者丢失导致请求前 `Illegal invocation` 的问题，tab 右侧刷新可强制更新第三方数据，局部失败静默保留现有结果。风险筛选使用子 Tab，GoPlus 来源与分页同排；风险改为卡片左上角徽，代币地址支持复制，风险 spender 支持跳转当前链区块浏览器，并在卡片内展示经长度限制和文本清洗后的 GoPlus 风险原因。移动端将 spender、短地址、完整额度、风险原因和撤销操作分行展示，避免窄屏省略与挤压。
- 2026-08-25 切换当前 r5 QuoteFacade / Executor 后重新运行 BNB→ZUZU 子母币只读样例，
  `quoteChildExactInputV7` 当前直接返回 `CHILD_SPECIAL_OPERATOR_REQUIRED`，因此无法继续构建最终
  Executor `eth_estimateGas`。旧 r3 合约曾出现的 `PlanExecutionFailed`、`NO_CHILD_ROUTE` 仅作为历史
  诊断结论，不再代表当前 Profile 的验收结果。子母币入口继续开放并展示当前真实合约错误，不回退旧交易体系；
  合约方修复后需重新运行子母币 quote + Executor estimate 门禁。
- 2026-08-27 对当前 BSC Profile 复核 SENTIS `0x8Fd0d741e09a98e82256C63F25f90301eA71A83e`
  → FSD `0x2EcaF6fB6a2C1d34602261109F48b38091Bf3E59`：发布 Token List 已把 FSD 配置为 child、
  SENTIS 配置为唯一 base，前端生成的 hint 与发布数据完全一致；同一 child router 的 factory
  `getPair(SENTIS,FSD)` 返回有 runtime code 的 pair `0xb52733D7B3AD1b2fffA465De5d21d66750CD709B`，
  Router `getAmountsOut(1e18,[SENTIS,FSD])` 也返回正数。当前 QuoteFacade 对正确单 hint、反向单 hint和双
  hint 的 `quoteChildExactInputV7` 均返回 `NO_CHILD_ROUTE`，而同请求 `quoteBestExactInputV7` 可成功但属于
  普通受控路线，前端不得用它伪装子母币报价。结论为前端参数和 pair 均已排除，需由合约方继续检查 child
  路线候选/执行探针为何淘汰该真实 pair；入口保持真实错误，不新增不受控回退。
- BSC Cheese 内盘的前端、Handler kind `4`、统一迁移清单和部署前 mock/只读验收已完成；新 Handler
  `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` 已于 2026-08-14 部署并通过链上部署指纹、
  owner、非代理槽、Cheese 六样本和既有池类型回归，随后已固定充值 `0.001 BNB` 并通过真实余额、
  价格和测税验收。仓库 Handler Profile 已原子切换到该地址及 `bsc-handler-v5-cheese` 缓存身份；
  本地 Control Chrome 已使用真实 BSC RPC 完成 Cheesepad 买入、卖出、详情和移动端只读联调。
  用户于 2026-08-15 确认自 `2026-08-14T00:46:57+08:00` 切换后稳定运行无异常；切换前 Handler
  的 `0.001 BNB` 随后按独立新鲜预览提取并由双 RPC 回读为零。同日用户确认 Cheese Handler
  接入计划及生产回归全部完成，计划已收口删除。
- 2026-08-15 针对 FourMeme 内盘代币 `0xa342FAEe36756f318EEfAd8Fb52136Ca1f364444 -> USDT`
  的真实页面故障已重新定位：此前把 Executor `ERC20: insufficient allowance` 误判为合约下游授权阻塞；
  两个独立 BSC RPC 的 `Helper3.trySell(token, 1e18)` 均返回 TokenManager2
  `0x5c952063c7fc8610FFDB798152D69F0B9550762b`，确认 FourMeme V2 要求用户直接授权官方 TokenManager。
  前端现把 route-specific spender 绑定到 intent、cache、allowance、FinalQuote 和授权 calldata，配置及缓存
  schema 已升级。Control Chrome 对同一代币输入 `1` 卖到 USDT 已成功展示完整路线和“授权 女大”CTA；
  该次故障复现本身未点击授权、未签名或广播，后续聚合计划的真实钱包验收已由用户确认完成。
- 2026-08-15 指定 `0.0065 USDT -> 0x6cB37895FCd588E1a4B812431Cb44435dD637777` 的合约
  询价在两个 BSC RPC 上各连续三次成功。页面的间歇性不可用来自快速改额时 100ms 后台 Route 发现与前台
  报价共用 single-flight lane，后台任务替换前台请求后又被错误映射为业务失败。现已隔离前后台优先级并把
  superseded 视为调度控制流；Control Chrome 快速 `0.0066 -> 0.0065` 复测保持最新报价和可用 CTA。
- 2026-08-15 内盘聚合精准“更新授权”已与 Swap Route 重发现解耦：同一 fresh executable 上下文直接
  消费已绑定账户、token、spender、required amount 与授权模式的计划，不再因点击授权时路线变化暴露
  `BSC_INTERNAL_AGGREGATOR_EXECUTION_IDENTITY_CHANGED`。授权 receipt 后仍强制回读 allowance，但会废弃
  已超出短有效期的聚合报价、释放提交会话并静默刷新 Route，不再用过期 raw quote 重建 FinalQuote；不会
  自动继续交易。配置、执行或 protection 身份变化统一 fail closed 后刷新，不显示内部错误码。新增精准授权
  与提交会话回归用例后，`pnpm run lint` 与 `pnpm run build` 均通过，当前为 293 个测试文件、2142 项测试。
- 2026-08-14 内盘回归已补齐 Cheese 官方图标、常用币归一化 no-op、募集币动态 pair anchor、0 税自动
  滑点、FourMeme Helper 无 `TO` 的卖出重载，以及 OpenFour wrapped-native 的 BNB 买卖身份门禁。
  OpenFour ERC-20 quoteAsset 仍只允许实际募集币；买入前新增 Vault 主代币只读转账探针，用于提前
  拦截报价成功但实际会在 `SafeERC20` 转出阶段回滚的异常池。
- BSC 授权管理当前扫描官方内盘实际 ERC-20 spender：FourMeme V1/V2 Manager、OpenFour Core、
  Flap Portal 与 Cheese PoolManager，并以独立角色扫描内盘聚合 Executor
  `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F`；聚合 QuoteEngine 与 Adapter 不承担用户 ERC-20
  spender，不进入列表。零 allowance 不展示，历史非零授权仍可在统一弹层中复查并撤销。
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
Robinhood 主网接入、七链 Handler 现价精度迁移、FourMeme / Flap BNB 双向内盘、BSC Cheese
Handler、BSC 内盘聚合、RouteFi 账户动态税与实际到账保护、公告后端和静态 JSON 文本国际化 v2
前端计划均已实施；
完成计划已从 `plans/` 删除。静态文本国际化后端 v2 数据契约仍单独标记为待后端实现。
用户已于 2026-08-04 确认既有逐链人工验收清单完成且结果无误。
Robinhood 当前人工清单见
[`manual-verification/robinhood-mainnet.md`](manual-verification/robinhood-mainnet.md)，
只追踪尚未写入仓库的真实签名交易与生产发布证据，不再代表代码实现未完成。当前只保留
[`EVM Swap 内嵌持仓收益模块计划`](plans/evm-swap-holdings-profit-module-plan.md)，尚未修改对应业务代码。
RouteFi 账户动态税与实际到账保护已完成 BSC RouteFi Exact Input 前端实现、自动化和真实网页验收：
样本代币卖出到 USDT、输入 `1`/`100` 时均得到 `11.08%` 账户动态扣除与 `12.08%` 自动滑点，未弹签名、
未发送交易；交易详情在成功只读模拟快照存在时会于“税率”下方显示扣除既有模拟税率滑点后的
“代币交易附加税”，不暴露来源、原始 Q/A 或账户动态扣除原值。用户于 2026-08-15 确认生产发布、
授权后重验和真实小额交易验收全部完成；仓库未修改合约、ABI 或生产地址配置，也不保存账户、签名
或临时交易载荷。本次静默刷新回归的当前链上结果为 `12.49%（自动）`，连续 18 秒采样期间 CTA 与
滑点展示稳定，项目自身 console error 为零。

| 网络 | 生产能力 | Handler | 当前结论 |
| --- | --- | --- | --- |
| BSC（56） | RouteFi、FourMeme/OpenFour/Flap/Cheese、内盘聚合、账户实际到账保护、Native Wrap、`evm-v2-child`；PancakeSwap/FST/Uniswap V2/V3 Liquidity；科学计数现价 V2 | 当前仓库 Profile：`0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309`；已提取历史旧 Handler：`0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8`；独立 V2 Routing Handler：`0xa270A777C2E834719b3311f929eDA4160F4AA7F8` | FourMeme/Flap BNB 双向结算、内盘聚合、账户实际到账保护与主网钱包验收完成；Cheese 新 Handler 已部署、充值并切入仓库配置，用户确认稳定期及生产回归无异常；旧 Handler `0.001 BNB` 已提取并回读为零 |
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
- 进入 EVM 时 App 会同时启动 EvmShell、当前路由页面与当前链 Profile；路由完成后先写入壳层缓存再首渲染，消除了先下载 EvmShell、再发现页面/Profile 的串行等待。提示性预加载只热身页面，不猜测未确认链的 Profile。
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
- EVM Footer 在主内容后 1600ms、Solana Footer 在主内容后 2000ms idle 加载，两者都预留固定高度避免布局跳动。EVM Footer 的右侧节点摘要继续只展示延迟与短 ID；首次打开节点详情时额外从
  `/version.json` 无缓存读取并展示网站“版本”。发布版本由 `pnpm package:zip` 按打包机
  本地日期维护为 `vyyyyMMdd.N`，同日递增、跨日重置，并生成 `视频-<版本>.zip`；普通
  生产构建不会改变版本。ZIP 校验并移动后由本机 Telegram Bot 推送到指定频道，caption
  按 Git 日志倒序附带上次成功推送以来的非 `docs` / `doc` / `文档` 类型提交标题，剩余最新提交位于最前；
  文档过滤只影响描述，成功分发仍把检查点推进到完整当前 HEAD。只有 Bot
  返回有效 message ID 后才推进本地检查点，
  上传失败保留 ZIP 并允许修复配置后重新发包。增量与首次基线两条 Git 收集路径均已补充最新优先回归；
  当前 `pnpm run check` 通过，296 个测试文件、2184 项测试通过。
- EVM/Solana 钱包连接成功后先更新界面并关闭选择弹层，再于下一帧保存钱包类型提示；
  本地持久化失败不会把已成功的 provider 连接判成失败。连接按钮在请求期间禁止重复点击，
  provider 失败会保留弹层并显示可重试反馈；Solana 连接也不再等待 RPC Connection 预热。

### EVM Swap

- BSC 内盘聚合是 FourMeme/OpenFour/Flap/Cheese mode 内的独立执行提供方，不是 RouteFi venue 或新的
  顶层 SwapMode。买卖均只处理 Exact Input：买入把唯一 `protocolType=7` 内盘 leg 放在 Route 末尾，
  卖出放在首位；与实际募集币不直接相连时由 QuoteEngine 发现普通兑换段。cache hit 按当前金额固定 Route
  重报价；金额稳定 100ms 后立即后台重发现当前金额最优 Route，成功后对当前 quote key 重报价并应用，
  随后最多每 30 秒静默重发现。前端不设三跳上限，当前按 ABI 接受总 `poolHopCount <= 255` 的四跳及更多
  连续 Route。原生 BNB 的 QuoteParams 使用零地址、Route 使用 WBNB；只有原生
  输入携带交易 `value`；交易统一绑定聚合 Executor，ERC-20 allowance 则绑定路线解析出的 spender，
  FourMeme V2 卖出使用 TokenManager2。合约 raw 90%
  `amountOutMin` 不进入 UI 或 calldata，页面滑点变化和提交前快照统一使用共享本地公式。所有聚合
  Exact Output 禁止；产品层 FourMeme/OpenFour/Flap/Cheese 全部锁定接收端，即使官方直连或 Unified ABI
  保留 Exact Output 合约能力也不从页面触发。合约返回的 `feeAmount/feeToken` 继续参与既有报价与执行数据链路，但交易详情不再展示
  “聚合交易费”。common-token 聚合失败不会进入 RouteFi 或静默改币。
- 六条当前生产 EVM 链以及已完成实现的 Robinhood 普通兑换均由前端直连 RouteFi QuoteEngine
  询价，再按固定 Route 调用 SwapExecutor；支持 Exact Input、Exact Output、固定路径
  刷新、链级 RPC 故障切换和可执行快照。
- RouteFi Exact Output 对 fresh `trusted-exact` 正方向税率采用全 EVM 共享兼容执行：
  当前方向逐项消费 Handler 已完成的 BUY/SELL 证据，不会因无关的后续阶段失败而
  丢弃有效税率；观测税率向上取整到 bps。用户仍输入固定接收量，报价先向上补税并
  仅叠加市场滑点，再把 `maxAmountIn` 冻结为固定 Exact Input，用户原始接收量作为硬
  `amountOutMin`。零税继续使用原生 Exact Output；税率、市场滑点和目标数量全部绑定
  executable key，旧税率快照不可提交。
- EVM/Solana Swap 与 EVM Liquidity 已统一金额输入精度规则：手工小数最多 9 个有效数字且不计算首个
  非零位之前的零，同时不得超过代币 `decimals`；零精度、代币精度超限和 9 位产品上限分别在金额框
  底部估值与风险检测同行中间给出具体提示，CTA 同步禁用。EVM Swap/Liquidity 的 MAX 与 25/50/75%
  快捷金额在代币精度和原生币 Gas 预留之后统一向零截断到同一 9 位小数有效数字上限，前导小数零不计数且极小正数不会归零；
  报价和本地估算继续保留代币完整精度。只读极小值
  继续使用零数量下标压缩显示，不新增 `<0.000000001` 分支。EVM 上下代币方向互换时，原被动报价侧转为
  主动可编辑侧前会按结果代币精度和同一 9 位小数有效数字上限截断，之后再按新币对重新询价；普通选币保留
  手工主动金额时继续按新代币精度处理。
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
- 上述 standard 同 quote 重建只适用于官方直连内盘；BSC 内盘聚合的报价有效期短于常见钱包确认与
  receipt 等待，现作为明确例外在 allowance 收敛后清空旧 executable quote，并由统一调度器刷新 Route。
- 提交模块不再在首笔报价期间抢跑；只有钱包、当前 executable quote 与 freshness 同时就绪后才预取控制器和共享入口，并按当前来源只加载 RouteFi 或 standard 一套执行 runtime。正式点击仍保留动态加载兜底。
- 可执行展示报价已经就绪时，allowance 后台读取不再把交易按钮长期置灰；点击只记录提交意图，统一控制器仍
  必须等待当前 allowance、余额、Gas 和钱包能力后才能构造或发送交易。standard/内盘交易在 Gas 预估和
  其他 preflight 阶段显示“交易准备中”，只在即将调用钱包发送请求时进入“交易提交中”；钱包 Provider 的
  `eth_estimateGas` 超过 5 秒会回退公共 RPC，避免只读预估无期限阻塞钱包确认入口。
- RouteFi 精准“更新授权”现与账户实际到账 protection 解耦：`resetApproval/approve` 在授权上下文 ready 后
  直接进入 Gas 预估和钱包请求，不再因 swap-only protection identity 刷新而空转返回；`swap` intent 仍保留
  原 protection 门禁。自动化回归同时覆盖“授权必须发送”和“stale protection 不得放行 Swap”。
- 钱包 Gas 预估返回无 reason 且无 revert data 的空回滚时，现通过公共 RPC 进行一次只读重验；非空确定性
  回滚仍不切换节点。若重验恢复出 `INSUFFICIENT_OUTPUT`，界面会建议适当提高滑点或重新报价，不会静默
  修改滑点或自动重提交易。
- RouteFi 账户实际到账模拟现在按 chain/account scope 单飞，活跃请求结束后只执行最新 queued identity；
  stale quote 刷新完成后，提交控制器会在原 deadline 内等待新身份对应的账户 protection 等已有依赖再重试，
  避免 CTA 卡在准备态。该调整不进入授权 intent。
- 标准链上 Swap 的 readiness、FinalQuote 构造和发送前复核现在共用同一账户保护 identity 判定。用户取消
  钱包请求后修改接收金额时，子母币交易会先等待新金额对应的保护快照；构造期间 identity 再变化则静默
  刷新一次报价，重复失配只展示“最新报价已更新，请重试”，不再暴露内部协议错误码。
- BSC FourMeme、Flap 内盘支持实际募集币直连和官方单交易 BNB 双向结算；首次进入仍先归一化为
  实际募集币，用户主动选 BNB 后才启用显式执行快照。FourMeme ERC-20 募集池通过官方 Helper
  完成 BNB 买卖，Flap 通过 Portal 的 `address(0)` 输入/输出完成；四类内盘在当前产品层均
  只支持 Exact Input。OpenFour 仅为 wrapped-native 募集池提供原生结算，报价与提交前重报价都校验
  Core/Tool/账户/路线 execution identity，并在买入路径执行 Vault 转账只读探针。Cheese Exact Input 的 BNB/ERC-20
  募集币、官方报价、详情、授权和交易分支已在代码中完成；当前仓库 Handler Profile 已能返回
  kind `4` 并进入 Cheese，用户已确认发布与生产回归完成。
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
  失效。详情不展示模拟来源、原始 Q/A 或账户动态扣除原值；成功快照（含同身份 last-known-good）
  存在时在“税率”下方显示“代币交易附加税”，值为账户模拟自动滑点减既有模拟税率自动滑点，差值不小于 0；
  blocked、从未成功或不适用时隐藏。本地真实 BSC 静默刷新回归已记录。本次修正前的 37 秒/74 次网页
  采样未出现 Handler 回退，CTA 始终 enabled；用户已确认生产发布、授权后重验和真实小额交易验收完成。
- EVM 代币选择支持常用、远程、自定义和榜单来源，地址展示使用 EIP-55；
  历史币对、余额、metadata、风险、K 线和交易缓存均按链及完整上下文隔离。
- X Layer 常用代币固定为 OKB、WOKB、USDT 与 USD₮0，默认币对为
  `OKB -> USDT`；USDC 与 WETH 不再作为该链 common token。
- 自动滑点、手动滑点、交易速度、精准/无限授权、Gas Saving、自定义接收地址、
  网络不一致、余额不足、钱包拒签和确定性 revert 均已接入统一交互与错误处理。
  交易速度按链保存并由 Swap/Liquidity 共用；同一链的钱包连接、账户或 Provider 变化，以及默认
  Gas/baseFee 刷新只更新费用数据，不再把“最低”等用户固定档位恢复成“默认”。
  钱包广播前取消由 RouteFi、V2 子币、Native Wrap 和全部内盘共用的提交入口优先识别；嵌套在通用
  JSON-RPC 错误中的 `4001` 也会释放 `SubmitAttempt` 并恢复可提交按钮，不再停在授权确认状态；
  有效滑点超过 10% 或价格影响达到 10% 时，可执行交易 CTA 使用 warning 背景，并按单一/组合原因
  显示“滑点较高，继续交易”“价格影响较高，继续交易”或“交易风险较高，继续交易”；价格影响达到
  或超过 50% 时进一步升级为高危红色，显示当前最多两位小数的“价格影响高达 XXX%，请谨慎交易。”。
  两级提示均不改变报价、授权和提交门禁；余额不足、授权检查、准备和提交等高优先级状态仍保持原文案
  及 disabled/loading 视觉。现有交易按钮上方同时提供独立只读价格影响风险卡：价格影响严格大于 10%
  且不超过 50% 时显示橙色卡，严格大于 50% 时显示红色高风险卡；标题直接包含当前百分比，正文突出
  输入与输出 USD 估值的预计价值差额，并补充支付价值与预计收到价值。恰好 10% 不显示卡片，恰好
  50% 仍为橙色；卡片不包含操作入口，也不修改现有交易按钮文案、颜色、状态或提交流程。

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
- 2026-08-17 已逐链读取 runtime bytecode，确认七条 EVM 链当前启用的 13 个 V2 Router 均包含
  `removeLiquidityETHSupportingFeeOnTransferTokens` 选择器 `0xaf2979eb`：BSC 的 PancakeSwap、
  FSTSwap、Uniswap，Base/Ethereum/Arbitrum One/Robinhood 的 Uniswap，PGP 的 PGPSwap，以及
  X Layer 的 Uniswap、PotatoSwap、DYORSwap、XLS、OKIE。上述原生币/代币池撤出已统一切换到
  该方法；50% 等部分撤出会按 Router 收到的实际代币余额向用户转出，不再尝试按 pair burn 的
  税前返回值转出并因余额不足失败。ERC-20/ERC-20 池仍调用标准 `removeLiquidity`。
- BSC、Base、Ethereum、Arbitrum One、PGP、X Layer 与 Robinhood 的流动性授权、
  V2/V3 添加或追加、移除、收益领取和空仓位销毁统一经过 Gas 安全提交边界。非原子批量写入
  会先用当前钱包 Provider 预估，基础设施故障按共享 preflight 回退公共 RPC，再把向上增加
  20% 余量后的 GasLimit 显式交给钱包；PGP Type-0 使用同一预估结果组装 legacy 请求。
  带 calldata 的交易不会再按基础转账 `21000` Gas 提交，Profile 类型也不允许单链关闭该策略；
  approve + add 的 EIP-5792 原子批次仍由钱包整批模拟。
- 新增或追加流动性的最终交易确认成功后，会自动回到“管理流动性”页签并刷新
  当前币对的池、仓位和余额；授权阶段、待确认或失败交易不会触发切换。
- 添加或追加流动性不再只依据最多 60 秒的页面余额缓存：每次授权解析及最终提交前都会按最小单位读取当前 ERC-20 余额与 allowance，余额不足会在钱包请求前终止并刷新页面。分步授权完成后的最终 calldata 会按当前滑点和新 deadline 重建；金额、滑点、账户或链变化会清除旧 pending。Pancake V2 的转账失败与池比例超出滑点现已显示不同的可操作提示。
- 添加流动性面板会在主操作按钮前直接展示当前滑点上限；该行本身是可访问按钮，点击后复用统一设置弹层修改，保存后页面数值和最终交易参数同步更新。
- 流动性设置弹层已开放与 Swap 共用的“精准授权”偏好。开启后，添加/追加所需代币及 V2 撤出所需 LP Token 会按实际使用量授权，并在过量 allowance 超出精准复用区间时收敛到需要量；关闭后，额度不足时授权 `uint256.max`。切换模式会废弃旧的分步授权 pending，但不会把无限授权目标误当成钱包余额需求。
- 2026-08-25 已完成七条 EVM 链与全部 V2/V3 流动性写入路径的共性复核：此前 Pancake V2 添加流动性的提交前余额/allowance 重验本身已覆盖全部链的 V2 添加、V3 mint 与 increase。本轮额外修复了全部 13 个 V2 Profile 撤池时页面旧 LP 余额可能导致授权数量与 Router 数量不一致的问题，并在授权确认后再次复查实际 LP 余额与 allowance；全部 7 个 V3 Profile 的原生币 mint/increase 现会退回未使用 value，decrease 会按当前池价应用设置滑点并在同一 multicall collect，原生币收益通过 WETH 解包后结算，remove/collect/burn 提交前会重验 NFT 所有权与币对。流动性原生币 100% 快捷金额也会按 V2/V3 分别预留 Gas，不再把全部主币作为 value。

### Solana、静态数据与交易反馈

- Solana 使用独立按需 runtime，支持注入钱包、代币与余额、报价和提交、
  SOL/WSOL、Token-2022、自定义 Mint、风险、K 线和本地历史。
- Solana 报价模块在金额输入意图时预取，但不会提前发请求；真实报价仍等待有效金额和 350ms debounce。非常用 Mint 的 Token-2022 owner 检测同样只在选中后加载，不再进入 Solana 首屏静态闭包。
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
- EVM Swap 成功历史记录现可在池子类型图标左侧显示可选的“币种 + 买入价/卖出价 + USD
  单价”。方向按 common token、BSC Unified 热门代币与本次内盘实际募集币判定，两侧均为基准币时显示输出币买入价；
  成交价使用历史展示数量和 receipt 确认时查询到的另一侧 Token/USD 价格折算，稳定币也不固定按
  1 USD。价格仅在确认成功后异步写入，缺失或读取失败不影响原交易记录，旧记录保持无价格展示；
  买入价使用主题 success 绿色，卖出价使用主题 danger 红色，不再沿用标题色。
- 本次 V26 Profile 切换已通过 `pnpm run lint`，`pnpm run build` 的 323 个单元/组件测试文件、2487 项测试、
  TypeScript、Vite 生产构建、静态资源、CSS/交互兼容、存储 key、flex-gap、内部 RPC 泄漏与首屏 runtime 门禁均通过；
  Control Chrome 已确认 BSC 页面正常加载且无项目 console warning/error，本次未连接钱包、签名或广播交易。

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
  ES Modules、入口语法/资源失败或 App 动态导入失败会直接显示原有升级提示及本机信息，
  不再因 `Unexpected token '='` 留下空白 `#app`。启动超过 60 秒但没有明确错误时不再
  判定失败，而是继续加载并显示实际仍在等待的入口脚本、样式或模块预加载文件，提示用户
  切换 Wi-Fi/移动网络后刷新重试或继续等待；资源成功到达后自动进入应用。此前
  `Application module failed to load` 会吞掉 App 分块的原始异常；现已区分动态导入
  与首次渲染失败并显示异常名称和消息，显示具体原因时会立即取消慢加载计时器并覆盖等待提示。
  旧 HTML 引用已删除 hash 分块或临时网络失败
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
- P3/P4 阶段完成部署、充值和只读验收；P5 随后完成 Profile 切换和本地真实 RPC 联调。旧 Handler
  提现已于 2026-08-15 作为独立任务执行，用户同日确认完整计划及生产回归已经完成。

### 2026-08-15 BSC Cheese 稳定确认与旧 Handler 提取

- 用户确认从 `2026-08-14T00:46:57+08:00` 开始的稳定期运行无异常，迁移清单据此记录超过
  24 小时的稳定窗口；用户于 2026-08-15 进一步确认发布及生产只读回归完成。
- 旧 Handler `0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8` 经双 RPC 核对 chainId `56`、owner、
  runtime hash、`0.001 BNB` 余额及 EIP-1967 空代理槽，并由 owner 对 `withdrawAllBNB()` 完成
  `eth_call` 模拟。用户确认的新鲜预览哈希为
  `0x34bfbd4b4057bf963c1d889e6ac944ad1d1c7b4257d61089a4f2a9eba6687adc`。
- 提取交易 `0x24650d74a85390e524e34566e9f402c157da247d35db8833ccae83c53fcf1536` 在 BSC block
  `116066327` 成功确认：收款人为不可变 owner `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，
  提取 `0.001 BNB`，使用 `29,632` Gas，手续费 `0.0000029632 BNB`；两个独立 RPC 均回读旧
  Handler 余额为零。迁移状态已锁定为 `completed`，不得再次广播。

### 当前质量与性能基线

- BSC Unified 当前允许任意币兑换任意币；代码开关 `BSC_UNIFIED_TOKEN_PAIR_ANCHOR_RESTRICTION_ENABLED` 位于
  `features/swap/core/swap-token-pair-policy.ts`，当前为 `false`。后续切为 `true` 即恢复“至少一侧为常用代币、热门代币、
  有效子母币配置或当前内盘募集币”的门禁。主动选币、历史恢复和报价费率模式共用该开关；关闭时任意 BSC Unified
  非锚点币对使用 `FROM_OUTPUT_CONVERT`，不会再被报价策略二次判定为 `TOKEN_TO_TOKEN_NOT_ALLOWED`。该开关只影响
  BSC Unified，其他 EVM 链的选币、报价和历史恢复规则保持不变；缺失任意一侧的持久化币对仍视为无效。

- 自动化质量门禁以 `pnpm run check` / `pnpm run check:full` 为唯一当前结果；旧日期的重复测试数量、Bundle 数值和浏览器快照不再保留在本文，历史证据从 Git 查询。
- 2026-08-15 Bundle 基线：App 8,960B、App 静态闭包 16,806B、EvmShell 6,659B、SwapPage 24,566B、SwapPage 静态闭包 67,594B、SolanaShell 14,786B、Solana 静态闭包 38,159B、初始 CSS 11,632B gzip；全部位于现有硬门禁内。BSC 内盘聚合的 Profile、ABI、RPC、Route cache、allowance 与提交实现均未进入 SwapPage 静态闭包；“代币交易附加税”计算保留在按需加载的 `QuoteDetails` chunk。详细分包与复现命令见 [`performance-budget.md`](performance-budget.md)。
- 旧 Handler 提取记录更新后，`pnpm run check` 已通过：293 个单元/组件测试文件、2142 项测试、
  lint、RPC/i18n/静态资源门禁、TypeScript、生产构建、首屏 runtime 与生产日志检查均无异常。
- 本轮 `pnpm run check:full` 已通过：293 个单元/组件测试文件、2138 项测试与 56 项 Chromium E2E 全部通过，lint、TypeScript、生产构建及首屏 runtime 等门禁均通过。Control Chrome 已验证 FourMeme V2 主代币卖出到 USDT 会展示正确报价与“授权 女大”CTA，并验证快速 `0.0066 -> 0.0065 USDT` 买入指定 Flap 代币时最新报价及交易按钮保持可用、询价不可用文案不再出现；全程未点击授权、未签名、未广播、未改变链上状态。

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
