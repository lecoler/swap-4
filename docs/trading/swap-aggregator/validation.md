# 新聚合 Swap：验证约定

本页保存工具、必要验收和关键故障结论；功能见 [方案](README.md)，错误签名见 [错误规范](errors.md)。逐次结果放 `.tmp`，历史样本不代替本次验证或新合约部署验收。

## 当前验证边界

- 新候选 `readPoolPage` 与 `readSnapshotPage` 用不同 Gas 额度核对相同输入的完整输出、重复/空项、跨协议游标、异常池隔离与无进展退出；旧发现仅由 `legacyCandidate`/测试夹具参与对照，不存在于新候选 ABI；深度接口继续保留。只读实链测量复用 `diagnose-quotes.mjs`，输入 `mode:"snapshot-pages"`、`jobs:[{protocol,source,ids}]`、`gasLimits`，输出写 `.tmp`；只覆盖无状态候选代码，不改池状态、不签名。部署回读与实际地址的前端流程验证另行执行，不能由代码覆盖测试代替。

- 候选 Snapshot 接口与金额预筛选已启用。合约测试核对储备、带符号 tick、V4 两方向费用和畸形读取隔离；前端测试覆盖 EI/EO 金额传递、固定池、未知 Hook、原路线保留名额和金额缓存。V2/V3/V4 Hook 与 TSM 大小额真实链同快照对照通过；已部署地址的 TSM 首报、EI/EO 动态税、固定重报和最终估算通过。样本中首报仍为候选/路径各一次 RPC；不能据此承诺任意大目录或复杂 Hook 同样耗时。

- 当前 [v9 清单](../../../ca/swap/robinhood/deployments/robinhood-mainnet-v9.json) 仅替换 CandidatePools，将缺失身份补全与价格/储备快照合并读取，保留 Gas 续查；其余六合约创建字节码、线上 runtime 与回执核验后复用。路径合约继续使用 v6 完整路线 EI/EO 批量入口，负责费用、分段、数量及批内比较。新候选实际地址已通过浏览器首报、完整来源补报、固定刷新和改金额流程验证。
- USDG/TSM 的 V3 0.05% 池曾因深度小于 1% 池，在报价前被最大池规则排除；按金额预筛选修复小额漏选。不能以低费率或直连规则硬指定赢家。V4 Hook 的 EO 对照同时证明近似模型会误排原路线，因此预算内独立保留原路线，与模型候选一起真实报价。
- 当前产品池来源使用 [Worker 两阶段流程](pool-sources.md)。切换来源时同时核对请求、覆盖语义和浏览器 CORS；单元回归覆盖失败隔离、共享取消、429、降级、币序列、候选增量与过期、报价去重。历史 Chromium Worker/主线程降级的真实公开来源及 EI/EO 抽样不证明新域名可用；无真实旧设备、生产 Origin 或所有地区验收声明。
- 产品仅保留常用币单侧的通用模板，以及热门币已配置币对的自定义 Hook；其他特殊池依赖目录。旧宽种子的全池覆盖对照不能作为当前覆盖承诺。性能复测须同时记录候选耗时、请求数与同区块旧路线重报价，不能仅凭候选减少判断收益。
- 常用/热门币无过滤目录曾引入大量无关配对。自建候选接口使用交易端点，内盘固定端点不参与普通配对。响应先在模式中按结构及第三方深度预筛，不将全量记录交链上读取。后台审核、来源筛选可能漏掉可用或更优池，完整阶段不代表全局最优。
- 正常请求计数按 [前端请求次数](README.md#前端请求次数) 验收；动态税不再无条件先重报，滑点单独更新不发 RPC。税币首次 EO 未知转账扣减需要「模拟失败→修正固定重报→EO 复测」三次调用，修正报价被正常刷新接管后恢复单次模拟；保留此执行验证，不用固定四次掩盖额外请求。
- 历史全量 44 热门中间币的候选分批可完成，但 AI 四跳链上枚举仍出现 5000 万 Gas OOG。当前从链上移除主流程枚举并约束报价批次；单条复杂 Hook 报价依然可能用尽预算，必须按未完成状态处理，不能把某组样本通过等同所有配置永不超限。
- 正确性依据：前端与独立穷举图做 1～5 跳/包装转换对照，覆盖跨批拼接、固定首末腿、内盘衔接、失败及取消；V2/V3 CREATE2 与本链 Factory getter 核对；五热门币范围内 META/AI/`0x5125…b590` 的 ETH/USDG 同快照候选身份、深度、状态与原合约一致。合约回归覆盖重复输入顺序、空数组、缺失/零深度、恶意 getter 耗尽预算及畸形返回。
- 旧候选 OOG 原因：全量模板探测、去重和关联工作集中在单次调用；历史移除 V3、跳过深度、跳过最终关联筛选均不能单独解决。当前统一在前端计算/组合，以限定范围的模板及后端准确池控制读取。首轮已覆盖目录的币对跳过模板；关联币直接按允许的连接枚举，不先构造全量组合。不将 V3 报价 tick 扫描误作候选读取的原因。
- 大目录仍有总耗时风险：MU（`0xff080c8ce2e5feadaca0da81314ae59d232d4afd`）曾在大量交叉探测时超时，目录和首批 V4 读取成功，不能将其称为链上 OOG。当前按币对依据跳过普通关联币的盲目交叉探测后，该样本已完成真实候选及 EI/EO 报价；大集合的基础币连接仍可能产生大量读取，不代表任意大集合都能快速完成。配对范围及漏池边界见 [候选发现规则](frontend-config.md#后端目录与统一候选发现)。复现使用下方候选联调入口的 `progress:true` 查看目录、币数和批次进度。
- 普通端点也可能关联数百币。历史 MEME 验证证明分批候选可完成，但不证明任意大目录速度；当前 Worker 阶段与报价分别计时，目录超时不能误记链上 OOG。保留正常失败原因、当前有效报价和已核验固定腿，不自动恢复全量扩展。
- 本地新版七合约已通过体积门禁和 EVM 回归：候选深度/失败状态/固定池、EI/EO、主路线收费/免收、实收、预算回调、原币退款和同笔连续调用；前端类型、单元回归和构建通过。新版已部署并核对回执、runtime、依赖及费用配置，前端本地映射已切换；旧清单只证明旧部署。
- 新版适配器已用真实协议状态覆盖 V2/V3/V4、税币、Hook、NVDA 中转及固定 V2/V3→V4 混合收费，买卖 EI/EO 报价、执行 eth_call 和估算通过。余额/授权只覆盖经验证的模拟付款人槽位，不改池/Hook 逻辑，不代表真实资金成交。
- 单条报价成功不代表全量组合能一次完成。前端批量大小、单路线 Gas 重试、未完成结果和游标规则见 [分批寻路](README.md#分批寻路接口)；产品仍不拆本金或拆段 RPC 报价。公共 RPC 的有效上限为 5000 万，不靠提高请求到 1 亿解决。
- 适配器 1～4 跳 EI/EO 的本地 opcode 测量已确认：会话锁和 V3/V4 会话不再产生适配器自己的 SSTORE。V4 mock 只支持报价，不当作真实 V4 执行性能证据。gross opcode/执行用量不等于回执净 Gas，不能直接宣称同幅度主网节省。
- 原始聚合成交 `0xce222c7c…a8552f` 走 V4→包装→V2，官方 `0x6e44b039…d0b760b` 走 V3→V3；两笔不是同池同路，不能作严格节省比例对照。真实性能比较须控制池、金额、收费和状态。
- 本地保留 V4 无 Hook 多跳 EO 末池足额预检与 STANDARD 专用 TaxHook 固定池配置；ATC 高费率池改由目录提供。非零/共享 Hook、混合协议不新增白名单限制。固定抽样和真实动态税用于发现具体偏差，不要求穷举所有 Hook。
- 报价不含未知转账扣减时，真实执行可因最低到账或 TransferAmountMismatch 拒绝。应使用动态税反馈的方向/边界参数再固定重报，不能把含税代币测试忽略扣减后的失败当作 Gas 修复失败，或直接放宽限额。
- 路径替换不得抢在税率修正报价发布之前；先发布原路线的修正报价，本轮不换路，后续正常刷新再检查路径是否到期。持续批量寻优已删除；正常路径刷新回归须覆盖金额变化先发布固定数量、30 秒周期、后台失败保留、不同路线复报比较和迟到隔离。MEME 与 TSM 的真实链 EI/EO 金额变更联调已覆盖先发布固定数量再完成路径报价，未发送交易。
- latest 跨调用状态变化仍会触发 EO 段预算限制：WOOD 历史样本及本轮 AI 买入曾返回 `InputLimitExceeded`；同一路线固定快照复测、AI 最新状态重新报价后均通过。全局最大支付值不会自动扩大每段预算；此类失败保留原记录，按既有流程刷新报价，不计为 OOG，也不自动放宽限额。
- RPC 历史状态可能很快失效，长矩阵的固定块调用出现 layer stale/missing trie node；它与 OOG 不同。产品按用户约定使用 latest，无同块保证；诊断可以固定快照，但应标明范围，网络失败不计为成功。

实际部署地址的 V2 税币、V3、V4 Hook 买卖 EI/EO 动态税、缓存及最终载荷均已有成功的只读联调结果；latest 失败及固定快照诊断边界如上。生产前端和指定钱包的真实资金交易展示尚未验收；源码、本地状态覆盖、部署与生产发布分别记录。

## 工具入口

BSC 指定金额核查的样本可增加 `direction: "sell"`，此时金额单位为样本代币，输出为 USDT；省略时仍为 USDT 买入。

`BSC_TEST_LEGACY_FAST_ROUTES=1` 在同一工具中启用生产 BSC 快速路线转换，并记录旧查询及当前路径 RPC。性能模式可用 `quoteSide:"exactOut"`，`amount` 为目标输出币数量；不可与交易覆盖选项合用。转换 Router 联调使用 `BSC_TEST_ALIAS_CONFIG` 和显式 `BSC_TEST_ALIAS_ARTIFACT`，只覆盖待部署适配器代码，不能当作已部署验收。

排查“有池但无路径”时，设置 `BSC_TEST_CANDIDATES=1` 同时保留来源图、身份核验后的池、连通性裁剪前的读取结果和最终候选；失败样本也记录这些阶段，不能仅凭最终候选为空判断来源丢池。`BSC_TEST_RPC_INPUTS=1` 可另存公开候选调用参数，用于同批读数/Gas 对照，不记录凭据。真实浏览器 Worker 的 `--configured-profile --diagnose` 另存原始池列表，便于核对 Worker 与候选层的边界。

| 用途 | 入口 |
| --- | --- |
| 常用/热门币静态池目录 | `pnpm run validate:swap:pool-catalog -- --chain <pgp/xlayer/arbitrum/ethereum/base/bsc/robinhood> --write --compare --quotes`；按当前链配置逐批核验全币对，成功后生成该链独立目录。`--compare-only --quotes` 复核已有目录与原探测的候选、实时深度、EI/EO 路径及数量一致性；`--rpc <公开地址>`、`--interval <毫秒>`、`--batch-size <1～128>` 只控制本地验证。报告在 `.tmp/swap-pool-catalog/`，不发送交易；费用和可用数量仍由线上报价合约计算，不能用此目录证明全市场最优 |
| BSC 指定金额与市价核查 | `node node_modules/vitest/vitest.mjs run --config ca/swap/bsc/test/vitest.chain.config.ts --mode deployed -t "sample quote and price audit"`；`BSC_TEST_SAMPLES` 指向最多 16 项 `{token,amount}` JSON，金额单位为 USDT，`BSC_TEST_REPORT` 指定 `.tmp/bsc-swap/` 下的报告名。记录同一区块的产品报价、市价路径、分类、预言机及已发现末池逐个比较；测试完成不等于每项成功，须检查样本错误、来源覆盖及报价结果。`BSC_TEST_PROXY=1` 使用项目公开行情代理；可用 `BSC_TEST_BLOCK` 指定 RPC 支持的十六进制区块。`BSC_TEST_SOURCE_REPORT` 仅在测试中重放既有来源池身份/元数据并标记来源，不能当作当前第三方流动性证据；链上状态仍重新读取。只读，不签名或广播，不证明全市场最优 |
| BSC 逐腿与整路报价对照 | [leg-selection.chain.test.ts](../../../ca/swap/bsc/test/leg-selection.chain.test.ts)，同一 Vitest 配置下 `-t "compare greedy legs"`。当前原型使用 `BSC_LEG_LAYERED=1`，旧逐腿算法仅作对照；参数、重放、Gas 计量及完成状态要求见 [本地验证](#后端-v3-与逐腿报价验证)。 |
| Graph/Transit 来源 | `node scripts/dev/audit-pool-sources.mjs --worker --proxy-chain 1 --report <名称.json>`；链 ID 可选 1/56/8453/42161，真实浏览器 Worker 批量请求三种子图及 Transit，报告协议池/深度、耗时、HTTP 次数、缓存命中与失败隔离。`--source-timeout` 仅用于诊断上游延迟，不修改产品 5 秒窗口；不代表旧链引擎迁移。Robinhood `--worker --quote --fast-routes --token <地址>` 验证精确池图直接 EI/EO 报价，追加 `--market` 核对固定内盘腿；早期缺少池身份单独标记，必须有真实 EI/EO 成功结果 |
| 子图字段精简对比 | `node backend/scripts/profile-graph.mjs --chain <ethereum/bsc/base/arbitrum> --sources --capture-only --output <修改前.json>` 保存原查询；修改后用 `--sources --fields --baseline <修改前.json> --output <对比.json>` 同区块交替对比两轮。诊断默认落后索引顶端 100 块，`--block-lag` 可调整，不改变产品 latest 查询。检查查询范围、排序、数量限制、各别名池顺序及保留数据一致性，记录耗时、返回体和错误；`--protocol` 可单独补测失败协议。延迟受上游缓存与网络影响，不把单轮差值归因于字段精简 |
| 池来源 Worker / 降级 / 真实报价 | [audit-pool-sources.mjs](../../../scripts/dev/audit-pool-sources.mjs)：`--worker --token <地址> --report <名称.json>` 构建真实服务与 Worker 并在临时 Chromium 测试；`--fallback` 禁用 Worker 和新版 AbortSignal，`--quote` 增加候选/路径 EI 与固定路线 EO，`--market` 接入识别和固定腿。`--flow` 使用实际模式工厂，分列选币识别、首报、相同金额即时复用、到期固定刷新、改金额的首次可用耗时及 RPC 数；复用须保留原始报价时间，到期刷新按链配置等待后验证；加 `--warmup` 验证选币预询价、本地估算和实际金额衔接，或加 `--takeover` 验证候选读取途中输入金额不重复种子报价。不含公共余额/市价/税率流程。默认只读官方公共 RPC，`--rpc <公开 HTTPS 地址>` 可显式更换，不加载项目节点文件、钱包或签名器，临时服务自动关闭；latest 样本不作同状态质量对比。其他 `--browser* / --goplus / --faults` 仅来源专项测试 |
| GoPlus V2/V3 身份核对 | [audit-goplus-pools.mjs](../../../scripts/dev/audit-goplus-pools.mjs)：`--api-report <上项GoPlus报告> --out <.tmp/报告.json>`，复用已取得的公开响应，只提取 V2/V3 后批量读取币对、Factory、费率、储备/L，并用 Factory getter 回查。使用已有 Robinhood 官方公共 RPC 工具，不读取风险缓存、RPC 节点配置或发送交易。HTTP 工具的 `--browser-goplus --token <地址>` 可单独验证相应样本的浏览器协议过滤 |
| 发行平台状态、市价与交易核验 | 见下方[发行平台验证](#发行平台验证)：辅助合约、正式曲线适配器、混合路线及前端真实链；报告放 `.tmp/launchpad-validation/`。只读 RPC/eth_call/estimateGas，不签名或广播 |
| 新合约编译与大小检查 | [compile.mjs](../../../ca/swap/robinhood/scripts/compile.mjs)；`node ca/swap/robinhood/scripts/compile.mjs` |
| 新合约本地 EVM 测试 | [contracts.test.mjs](../../../ca/swap/robinhood/test/contracts.test.mjs)；`node --test ca/swap/robinhood/test/contracts.test.mjs` |
| 身份与快照合并对照 | `audit-pool-sources.mjs --worker --flow --token <地址> --block current --source-ref <基线提交> --measure-gas --report <基线.json>`，再用相同区块和 `--candidate-artifact` 测当前编译的无状态候选；不改真实池状态。报告保存候选身份/深度、数量/路线、首报/完整耗时及产品 RPC；Gas 由测试 `ReadGasProbe` 在计时结束后按原预算重放并核对返回值，额外诊断请求不计产品次数。分页成功可能只返回部分结果，不能只用 `estimateGas` 作为整批成本。新部署再移除 `--candidate-artifact` 验证实际地址 |
| 金额筛选性能对照 | 复用 `frontend-chain.test.ts` 的矩阵入口，`mode: "amount-ranking"`、`repeats`、`inputs/tokens/intermediates/maxHops`，可启用 `directory`；默认内存编译并通过 RPC 状态覆盖读取，`SWAP_VALIDATE_DEPLOYED=1` 改用已核验部署地址，两种模式都不签名、不广播。相同快照交替比较旧/新候选、EI/EO、固定重报价，记录计划、耗时、RPC 次数、返回字节、Gas 与数量。合成图 CPU/本地 EVM Gas 不替代真实链验收 |
| 按协议扩展热门币实验 | 同一矩阵入口 `mode:"protocol-hot"`，要求 `directory:true`、已部署地址和快照模式；普通币 `tokens/inputs/maxHops` 复用既有配置。仅为 V2/V3 补入本链热门币，锁定基线 V4 范围且不补查热门币目录，保留原金额筛选和 EI/EO；`addressBatchSize` 只改变实验分批。报告候选身份、读取数、耗时、报价和 Gas，并单次重读全部实际 V2/V3 地址。`auditSingleReadGas:true` 用实际调用缩小成功预算区间；必须区分 `callSuccess` 与 `estimateError`，估算失败不等于 eth_call OOG。工具不修改产品配置 |
| 无第三方 V2/V3 单次批量实验 | 同一矩阵入口 `mode:"v2-v3-single"`，已部署地址、快照模式、不启用 `directory`；读取当前全部常用/热门币，本地算地址，单次 Multicall3 读取两协议快照。`probeScope:"all-pairs"` 全配对，`"common-bridges"` 仅端点连接及常用币桥接。分别实测 3000 万/5000 万 Gas；复用前端金额预筛，每个 EI/EO 仅调用一次路径合约，禁止游标接续。`routeGas` 可调整单路线预算（默认 400 万），记录 OOG、读取失败、`done/retryRequired` 与有效报价，不能把部分成功当成完整单次报价。额外估算属于诊断，不计入产品调用数；不修改业务配置 |
| 多输入报价 Gas 诊断 | [diagnose-quotes.mjs](../../../ca/swap/robinhood/scripts/diagnose-quotes.mjs)；输入 `tokens/inputs/intermediates/maxHops`，可设 `deployed/gasLimit/estimateGas/execute`。`maxHops` 支持整数或数组；`mode: "candidate-depth"` 只测候选读取，`protocolVariants: [{label,v2,v3,v4}]` 在同一快照按协议开关对照，记录实际来源数量及候选调用/估算的失败阶段；`mode: "candidate-phases"` 在内存编译计量/跳过深度/仅发现的对照副本，通过代码覆盖测开销，支持 `intermediateGroups: [{label,tokens}]`，不改正式源码、产物或部署；`candidateBaselineArtifact` 可指定旧候选产物做同状态池身份/深度/Gas 对照，`candidateTimingRepeats: 1..10` 额外交替测量新旧候选及最大池报价，单独记录失败；`topPools: 1` 为旧最大池基线，当前金额筛选使用上方性能对照入口；`mode: "batched"` 对照最大池首次报价与分批 EI/EO，支持 `batchQuotes/routeGas/live`，保留每批输入游标与输出；否则测选定候选完整 EI/EO。报告写入新 `.tmp` 路径，保留原始错误 |
| 适配器存储测量 | [profile-adapter-gas.mjs](../../../ca/swap/robinhood/scripts/profile-adapter-gas.mjs) `<.tmp/新报告.json>`；已有 mock、本地 Cancun VM、每次清理 warm/storage/transient 缓存；输出自身 SSTORE/SLOAD/TSTORE/TLOAD 与退款前整次执行 Gas |
| 组合成本对照 | [profile-routes.mjs](../../../ca/swap/robinhood/scripts/profile-routes.mjs) `<输入.json> <.tmp/新报告.json>` 逐条测选定路线；[profile-route-groups.mjs](../../../ca/swap/robinhood/scripts/profile-route-groups.mjs) 为历史分组成本诊断，产品使用 Batch 游标接口 |
| 新合约对真实协议只读验证 | [validate-chain.mjs](../../../ca/swap/robinhood/scripts/validate-chain.mjs)；样本 `v2 v2-tax v3 v4 v4-hook v4-nvda`，固定混合样本 `v2-v4-hook v3-v4-hook v2-v4-dynamic v3-v4-dynamic`。`--deployed` 使用部署清单且不覆盖合约代码/状态；`--both-directions` 买卖 EI/EO；`--configured-hooks` 使用前端模板；`--out .tmp/<报告名>.json` 保留证据。运行前校验编译输入哈希 |
| 部署与回读 | [deploy.mjs](../../../ca/swap/robinhood/scripts/deploy.mjs)；`--candidate-only` 为 v9 候选升级，`--markets-only` 为市场九合约并复用已核验核心地址。默认公开预览；`--rpc <公开 HTTPS 地址>` 仅切换部署工具节点，链 ID、代码及费用上限核验保留，不修改产品节点配置。`--execute --preview-hash <hash>` 执行已授权部署，`--verify` 配合同一范围只读验证；核对创建代码、runtime、回执及依赖。程序可用 `node --env-file=ca/robinhood/.env` 加载已有 PRIVATE_KEY，禁止展示配置内容。先保存签名交易哈希再广播；未确认交易先查明状态，不盲目重发 |
| 前端真实链联调 | `node node_modules/vitest/vitest.mjs run --config ca/swap/robinhood/test/vitest.chain.config.ts`；设置非敏感开关 `SWAP_VALIDATE_DEPLOYED=1` 使用实际地址，否则使用候选合约覆盖。`SWAP_VALIDATE_MATRIX_INPUT` 可指定上述矩阵的 tokens/inputs，`SWAP_VALIDATE_MATRIX_OUTPUT` 指定报告；运行真实前端配置、报价、缓存、动态税和最终载荷。`amountRefresh:true` 追加 EI/EO 金额变更，核对第一个固定报价发布后再执行正常路径刷新并记录请求顺序。默认每个场景固定快照诊断；`SWAP_VALIDATE_LIVE=1` 按实际 latest 跨调用验证，不签名或广播 |
| 旧目录候选与路线对照 | 复用前端真实链联调入口；矩阵设 `mode: "candidate-batches"`、`tokens/inputs/maxHops/intermediates`。`directory:true` 启用 schema 4 后端与旧目录发现基线；新版产品使用上方 Worker 工具，报告 HTTP、候选方法/各协议读取数量/耗时/Gas 与 EI/EO 批次；可选 `directoryPageSize: 1..1000` 用于验证分页取全，默认沿用产品配置。`compareTemplates:true` 报告宽种子与当前策略的候选差异（`templateOnlyPools`），须使用快照模式，不断言全覆盖；`estimateGas` 测批次 Gas，`quote` 比较完整路线，不创建资金夹具。`cachedRiskReport` 可指定已保存的公开 GoPlus 审查报告（`samples[].token/dex`），只在测试内预填风险缓存，不发起风险请求；报告中的 `identity` 单列批量身份核验子调用，与深度读取区分。`marketSelection:true` 复用市场映射规则加入募集币及固定腿；`inspectPrices:true` 报告候选价格路径和统一市价；`compareQuoteReport` 可指定此前同币对报告，在本次快照重报旧路线作数量对照。快照模式下可附加 `compareIntermediates: address[]`，在同一区块、同金额及收费口径下对照补入指定中转币后的候选与 EI 报价，结果写入 `intermediateComparison`，不改变产品配置。`compareLegacy` 仅用于请求本身模板的旧合约对照，不与动态目录混用 |
| 大目录与已知 V4 池诊断 | 同一前端联调入口，`mode: "directory-audit"`、`directory:true`；读取完整目录并批量读取状态。`quote:true` 默认报价正深度、已配置 Hook 数据的前三个直接池；`auditEachPool:true` 改为最多 32 个直接池逐池 EI/EO 对照，失败状态保留在报告中。`auditHookData` 可显式提供小写 Hook 地址到 bytes 的测试映射，报告区分产品配置与本次测试数据；它只用于只读诊断，不修改产品发现、绑定或链上状态。诊断完成不等于全部池可报价，也不证明完整路线最优 |
| V4 模板覆盖诊断 | 同一前端联调入口，矩阵 `mode:"template-audit"`，`tokens/inputs` 各放一个合法不同端点即可。工具读取当前 Profile 全部常用/热门币及包装币，在历史宽种子范围内有界扫描，输出 `matched` 及当前模板范围之外的 `directoryOnlyPools`；读取失败不生成成功结果。不生成特殊模板配置，也不代表种子外池的穷尽发现。产品仅维护通用模板与热门币准确币对的 Hook，配置变动需更新内容 revision 并复测报价 |
| 前端 ABI 与部署映射生成 | [generate-frontend.mjs](../../../ca/swap/robinhood/scripts/generate-frontend.mjs)；先验证编译哈希。普通模式生成核心 ABI，`--abi-only` 不改地址；`--markets-only` 生成市场 ABI，加 `--enable-markets` 从已核验市场清单启用地址。新增共享源文件不自动更新核心 ABI/revision，复用核心按创建代码与 runtime 核验 |
| 批量验证 CLI | [validate-robinhood-v4.mjs](../../../scripts/validate-robinhood-v4.mjs) |
| Robinhood 地址、ABI、RPC 与模拟 | [robinhood-v4-validation.mjs](../../../scripts/lib/robinhood-v4-validation.mjs) |
| 分层对照算法 | [robinhood-v4-layered-comparison.mjs](../../../scripts/lib/robinhood-v4-layered-comparison.mjs) |
| 已验证种子模板与 Hook | [robinhood-v4-templates.json](../../../scripts/fixtures/robinhood-v4-templates.json) |
| 本地回归 | [validate-robinhood-v4.test.mjs](../../../scripts/validate-robinhood-v4.test.mjs) |

`BSC_TEST_PERFORMANCE=1` 将 BSC 指定金额核查切到耗时模式：记录首个结果与完整搜索的耗时、来源到达时间、候选批次规模、路径 Gas 重试、相同金额复用及修改 1%/2% 金额后的首次/完整耗时。`BSC_TEST_COMPARE_LEGACY=1` 追加仓库保留的 Unified V26 合约同节点同块 EI 调用；旧合约失败不得当作更快的成功报价。此入口使用 Node 降级来源服务，不含真实浏览器 Worker、输入调度、账户保护和 UI 渲染；不能当作两个网站的端到端性能对比。 `BSC_TEST_COMPARE_BUDGETS=1` 在同一测试区块和同一候选/金额上对照初始最大预算、旧逐档递增及当前调度，报告每种策略的数量、覆盖状态与 RPC 明细；仅作只读诊断，不修改产品预算。

### 后端 v3 与逐腿报价验证

当前产品六链使用 /v3/quote。前端集成回归为 tests/unit/swap-aggregator-backend-chains.test.ts、swap-aggregator-backend-quotes.test.ts 及 swap-aggregator-fast-quoter.test.ts 中的 v3 selection 用例：使用真实六链配置验证 EI/EO、knownPools/固定边界、首报不等 end、取消和固定路线刷新，禁止回退旧接口或前端寻优。PGP 单独验证本地流程。

本地服务测量复用 backend/candidate-service/benchmark-service.mjs --quote-local --modes=quote --rpc-timing；公网使用 verify-service.ts --public，--origin 可设置本机开发来源。分别记录首条报价、完整流及缓存命中耗时；只读调用不签名。前端改动需通过 pnpm run build 的现有质量门禁，构建通过不代表静态站点已发布。

以下逐腿合约工具用于算法/固定块对照，不代替 v3 公网或前端端到端验证。方案与当前结论统一见 [开发文档](backend-candidate-service-plan.md)，本节保留验证入口和参数。复用 `ca/swap/bsc/test/vitest.chain.config.ts` 下 `-t "compare greedy legs"`；编译正式源码目录内 LayeredPathQuoter，通过 `eth_call` 代码覆盖运行，不加载密钥、不部署或切换前端。

| 配置 | 用途 |
| --- | --- |
| `BSC_LEG_REPORT`、`BSC_LEG_FIXTURE` | 新的 `.tmp` 报告路径；身份夹具来自启用 `BSC_TEST_CANDIDATES=1` 的对照报告 |
| `BSC_LEG_LAYERED=1` | 使用当前 LayeredPathQuoter，保持 `BSC_LEG_GROUP_BATCH=0`；单批对照断言一次 RPC，SERVICE 模式另统计真实续报 |
| `BSC_LEG_SERVICE=1` | 使用 backend/candidate-service 的正式公式分组和前端 layered-client 游标；每轮断言全部比较完成、最终报价不差于同块产品基线，并记录原赢家是否仍在允许组合中 |
| `BSC_LEG_FILTER_BASELINE` | 指定保存于 `.tmp` 的改前分组模块，用同一 LayeredPathQuoter、同块状态和统一参考金额比较筛选前后。实际运行 PoolState 批量状态读取，单列其 Gas、耗时和 RPC；费用配置读取仅为基准准备。分开记录唯一池/腿、币序、可建模/特殊选项和诊断展开组合；收齐报告后断言原赢家与数量，不把失败隐藏为成功 |
| `BSC_LEG_SOURCE_REPORT` | 配合 SERVICE 与 FILTER_BASELINE，使用本轮实时来源身份替换历史池清单，不混入旧身份；仍批量读取同块新鲜深度。无完整身份的提示沿当前不补查策略跳过，必须单列覆盖差异，不能把小集合提速当成同覆盖收益 |
| `BSC_LEG_SCOPE_BASELINE` | 配合 SOURCE_REPORT，加载改前连通筛选，分别测量同一批真实来源在旧/新规则下的批量深度与报价。币对、常用集合、包装币和固定边取本轮请求/当前链配置；旧夹具只用于选择样本，不带入池、状态或中间币。额外的改前读取仅为对照，不计为新版业务 RPC |
| `BSC_LEG_SCOPE=current/expanded/all` | 当前路线／既有币种顺序内展开／夹具图内合法组合；均非全市场。扩大整路基线每批至多 32 条，比较仍覆盖全部组合并记录额外 RPC |
| `BSC_LEG_FORMULA_KEEP=1,3` | 实验预筛档位，等值和未知池保留；未知金额之后不继续猜测筛池，不是生产参数 |
| `BSC_LEG_SAMPLE`、`BSC_LEG_AMOUNT`、`BSC_LEG_DIRECTION=EI/EO` | 按场景名、金额或方向选择样本；EO 目标使用对应 EI 整路基线输出 |
| `BSC_LEG_RPC`、`BSC_LEG_BLOCK`、`BSC_LEG_REPEATS` | 指定公开节点、可读区块及轮次；不读取项目节点配置。对照必须同块，历史状态过期不计成功 |
| `BSC_LEG_CALL_GAS` | 当前原型外层预算，默认 50000000；提高仅作诊断，不能计为 5000 万通过 |
| `BSC_LEG_REPLAY`、`BSC_LEG_REPLAY_CURRENT=1` | 重放原型报告；CURRENT 模式在新可读同块比较前/后源码，避免把已裁剪的历史状态当成功 |
| `BSC_LEG_CASE_BLOCK=1`、`BSC_LEG_EI_AMOUNT` | 重放 `prepared` 候选流时，每样本固定一个新鲜区块，全部前后轮次使用该块；EI_AMOUNT 将既有 EO 允许路线重建为正向树，金额单位为输入币最小单位，不只翻转方向标记。此模式不重新获取来源或深度；报告记录源码 SHA-256，要求最终报价与执行路径完全一致 |
| `BSC_LEG_COMPARE_SOURCE`、`BSC_LEG_COMPARE_GAS` | 编译改前原型与当前版本交替比较；改前预算默认等于当前预算。配合 SERVICE 使用完全相同的候选和上下文，分别记录旧产品基线与本次改前/改后，避免混淆覆盖差异 |
| `BSC_LEG_STREAM_REPLAY`、`BSC_LEG_STREAM_BASELINE` | 重放前端审计报告中的真实 `serviceEvents` 到达时间，BASELINE 指向保存的改前候选读取器；配合 COMPARE_SOURCE、REPEATS 同块交替比较。使用真实前端读取队列与合约游标，包含快报路线同块复算；分别记录每批组、Gas、RPC、首报/完整耗时，并断言唯一允许路线、池集合、最终报价对象一致。来源/深度延迟为记录重放，不是新的后端冷启动测量 |
| `BSC_LEG_LAYERED_ONLY=1` | 省去“筛后整路”中间对照，仍执行原整路基线；默认比较原整路、筛后整路及新原型 |
| `BSC_LEG_PROFILE=1` | 诊断记录请求、调用目标、calldata 哈希/selector、每次调用/重试 Gas 和错误，按相同调用统计重复；关闭后才进行正式性能对照 |
| `BSC_LEG_COUNT_ONLY=1` | 只检查组合规模，不报价 |
| `BSC_LEG_GROUP_BATCH=1` | 旧 LegQuoteComparison 的分组诊断，组间不共享缓存；不能作为新原型一次 RPC 的验收 |

- 新原型按方向树保留准确输入组合；验证返回路线属于传入的允许组合、原赢家仍保留，并比较完整报价对象/计划。单腿筛选固定每币对参考金额，可建模选项跨协议/fee 只留一个赢家；币序回归验证不产生协议组合乘积，并排除插入其他常用币的连接。旧实验的保留档位和递归路径估值不能替代当前规则。
- Gas 统计包含合约内探测、重试、整路复核及返回编码，不含固有/calldata Gas；报价耗时不含来源和公共深度准备。记录全部 RPC、池/路线数量、失败、`status` 和 `evaluationComplete`；进程退出成功不代表全部比较完成。
- 单腿报价只复用同块、相同腿/金额/方向/上下文结果，保持回滚隔离与整路复核；续报的 memo 仅传递本轮 RPC 返回值。真实链性能样本不覆盖全部内盘和税币；固定边/非零损耗另有本地回归，不代表任意 Hook 的普遍最优性。
- 本地回归：`node --test ca/swap/bsc/test/layered-path-quoter.test.mjs`，覆盖收费/损耗/EO 取整、回滚隔离、不同后续、失败赢家回退、完整单池预算失败与整批续算、memo 同块/金额隔离及缓存碰撞、V2/CL 下界和未知 Hook。
- ABI/体积：`node scripts/generate-layered-quoter.mjs`，只生成 ABI 并检查 24576 字节上限，不部署。
- 后端与流客户端：在 `backend/candidate-service` 执行 `npm test`、`npm run check`、`npm run build`。真实来源 opt-in 验证见该目录 README；可设 `CANDIDATE_REPORT` 为新的 `.tmp` 文件，保存规范化来源身份、耗时和状态，供 SOURCE_REPORT 复测，不保存凭据或原始响应。
- 汇总：在 `backend/candidate-service` 执行 `node --import tsx ../../ca/swap/bsc/scripts/summarize-leg-comparison.mjs <新的.tmp报告.md> <报告.json>...`，同时生成 JSON；重放与完整基线格式分开汇总，未完成调用不得计为提速。连接规则对照保留全部报价差异，区分被规则明确排除的旧赢家与仍允许却丢失的赢家；按区块列出实际币序，不混算覆盖变化与公式优化收益。

### 来源与前端联调

旧候选协议对照仍使用 BSC sample quote and price audit 的 BSC_TEST_CANDIDATE_SERVICE、BSC_TEST_LAYERED_DEPLOYED、BSC_TEST_LEGACY_FAST_ROUTES 等显式选项；必须指向自行启动的隔离候选应用，不把已移除的公网 /v2/candidates 当成有效测试端点。这些结果用于候选算法与旧快报比较，不能代表当前产品 v3。当前公网及产品流程验收使用上节 v3 工具和集成回归。

`BSC_TEST_SOURCE_TIMELINE=1` 额外观察同一采集任务的连续池图，记录来源 HTTP 响应头耗时、状态和相对时间；观察订阅不新增 HTTP 请求。`BSC_TEST_REPLAY_TIMING=1` 可按记录的到达时间回放，配合 `BSC_TEST_SOURCE_REPORT` 和同一可读区块比较调度；`BSC_TEST_SOURCE_BATCH_MS` 仅在回放时合并窗口内的累计池图，不延迟或裁减最终 full。回放必须标明使用既有元数据、重新读取链上状态，不代表实时来源速度；分别核对首报、更优结果出现时间、最终结束时间、数量/路线及 RPC 次数。

`audit-pool-sources.mjs --worker --flow --diagnose` 额外记录来源阶段、逐次报价路线和独立市价缓存/直接读链对照；只调用模式市价接口，不运行公共页面或账户税模拟。可用 `--input-token <地址> --input-decimals <精度>` 更换输入币，默认 1 USDG；`--quote --market --diagnose --compare-pools` 对已保留候选逐个固定末池报价，不能代表筛选前全市场覆盖。加 `--block <十六进制区块号>` 可锁定该次所有链上读取，报告仍使用实时 HTTP 来源；默认 `latest`。诊断报告保存完整路线参数，控制台仅输出概要。

HTTP 记录 DNS、连接/TLS、等待响应及下载耗时；TLS 已包含在连接耗时内。`--browser-channel chrome|chromium` 使用独立临时浏览器，默认仍为 headless shell，比较时须注明浏览器环境。`--pool-api-delay <毫秒>` 仅在审计浏览器延迟池接口请求（0～10000），用于验证单源慢/超时不阻塞首报，链上报价仍为真实 RPC；故障参数写入报告，不修改业务配置。

`--source-ref <提交哈希>` 在审计构建中覆盖与该提交不同的已跟踪 `src` TypeScript 文件，用于本次前后对照；不重置工作区，仅适用于工具与两版接口兼容、依赖和构建配置一致的比较。报告标明代码版本，以 `rpcId` 对应链上操作和浏览器网络耗时。分别比较首报/完整耗时、来源池身份集合、RPC 次数和最终路线；同一区块再核对数量。`--diagnose` 的独立市价请求须单列，不计作路径报价请求；实时 HTTP 和网络波动不能算作代码优化收益。

`--worker --local-candidates --token <地址> --report <文件名.json>` 使用实际本地 V2/V3 候选入口，不请求第三方；分别测冷启动、短期状态命中、清空内存后磁盘身份复用的候选与 EI/EO。真实浏览器验证数据库 v4→v5 保留旧记录、不落盘动态状态；加 `--market` 读取识别并固定内盘腿。报告分开记录候选和报价 RPC、耗时及是否完整比较；内存命中断言要求测试在状态 TTL 内完成，慢节点导致到期重读需与重复请求区分。`--flow --warmup` 验证种子报价及本地显示估算；`--flow --takeover --fallback` 验证无 Worker/新版 AbortSignal 能力时金额接管不重复提交种子报价。

输入为代币地址 JSON 数组，输出目录使用尚不存在的 `.tmp` 子目录：

```powershell
pnpm run validate:robinhood:v4 --tokens-file .tmp/tokens.json --out .tmp/v4-check --compare-layered --keep-branches 1,2,3
node --test scripts/validate-robinhood-v4.test.mjs
```

- 当前工具范围：chainId `4663`、原生 ETH 为端点、显式中间币、V4 至多两跳、`hookData=0x`；默认中间币 USDG、ETH 基准金额 `0.001`。这不是产品能力上限。
- `--intermediates-file` 传入中间币地址数组；不传时仅用 USDG，空数组仅测直连。新增 NVDA `0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec` 后应同时保留 USDG，并单独核验确实经过 NVDA 的路线；中间币不自动成为收费币。
- `--amount-eth`、`--quote-gas`、`--max-routes`、`--templates` 调整验证输入；`--discover-only` 仅发现池；`--discovery` 接收经校验的发现文件。
- 显式提供仅含 PoolKey 的发现文件可验证无需外部索引或市价的路径；每次仍重新读取当前状态与报价，不复用历史金额。
- 分层模式输出 `comparison.md` 及 JSON 证据。K 是实验输入；调用数和成功 Quoter 内部 Gas 之和不能替代新路径或数量预估合约的完整调用 Gas。
- 使用公开 RPC，不加载环境文件或签名器。复用本入口，不与已有 `validate-robinhood-candidate.mjs` 的其他候选流程混用。
- 卖出资金夹具通过 getter 校验余额/授权槽，支持常见顺序布局、升级式布局与 Solady；不识别布局属于模拟准备失败，不是协议不可交易。内置无限 Permit2 授权无需伪造存储槽，Permit2 对 Router 的授权仍单独核对。余额覆盖不证明真实持币/身份条件成立。

## 验收方法

核心合约部署前完成编译、本地测试与资金边界审查；经授权部署目标链后，针对实际地址进行 `eth_call`、`eth_estimateGas`、金额核对及前端本地验收，再开放前端交易。真实资产成交按用户另行授权执行。[发行平台验证](#发行平台验证)独立记录新增辅助合约/曲线适配器，独立测税合约延后；已有部署不自动证明未来改版通过。

本轮真实协议验收仅含 Uniswap V2/V3/V4 及其混合路线，含税币与自定义 Hook。下表内盘项用于测试适配器验证共用接口；真实内盘、其他平台及跨平台组合随后续适配器验收，不要求本轮先实现它们。完整 EI/EO、资金隔离及退款检查不缩减。

| 范围 | 必须验证 |
| --- | --- |
| 构建与部署依赖 | 独立入口可重复编译/测试；编译器、依赖、目标 EVM、代码大小与构造参数可核对。先部署主入口再部署绑定它的适配器，其他合约依构造关系部署；前端生成地址/ABI 与实际代码一致，不复用旧部署地址 |
| 快照与候选 | 同 chainId、代码/ABI、区块、金额及身份；全部来源输入、V3 fee/V4 PoolKey、初始化/真实身份去重/连接。覆盖三跳的中间币→中间币连接、来源重复、不同 Manager 同 PoolId 不合并、部分读取失败；固定池不依赖模板命中 |
| 原生转换 | ETH 输入接 WETH 的 V2/V3 池、V4 原生池接 WETH 池、末端解包、固定腿前后转换及纯转换。保留真实 PoolKey，转换写入计划且不计池交换跳数；未启用包装配置不虚构连接，零跳转换不得形成无限环路 |
| 固定池与关联范围 | 覆盖自由选路、固定首池/末池/两端；V2/V3 地址、V4 PoolKey、来源及方向匹配；固定池不依赖模板命中。按最大跳数排除断连、超限和只能绕圈接入的旁支，同币对不同池不按费用排序删除；固定池计跳、零中间跳及同一直接池同时满足首末约束正确。报价保持约束，EI/EO 均不替换固定池；不另查手续费支路 |
| 内盘固定腿（共用接口） | 本轮用测试适配器验证无独立池地址描述、买入固定末腿/卖出固定首腿、两端内盘募集币衔接及计跳；直接募集币交易允许普通候选为空，不重复检测内盘。市场身份不误去重，固定位置池/内盘不能同时存在；EI/EO 与固定刷新实际调用测试适配器，不能把这些结果当真实内盘上线证据 |
| 分层选路 | 同范围完整报价作基准，比较前三筛选前后金额、失败及完整性；覆盖直连、不足三池、不同中间币、EO 反向和共享状态。对所有保留路线完整计量后再排名，不可借用基准赢家替代算法选路 |
| 单主路线 | 普通与内盘入口均只返回一条主路线，不出现本金拆分比例；多跳/跨平台可用，主路线无收费币免收。内盘专用入口复用分层筛选，结果按含内盘、收费和最终交付的完整金额比较 |
| 固定路线与缓存 | 按 [缓存路径与固定重报价](README.md#缓存路径与固定重报价) 验证固定数量先发布，再执行当前金额或周期触发的正常路径刷新。固定刷新保持池/方向/分段/交付，从本次快照重新计算共享状态；旧金额、Hook 临时状态及失效签名不能作为新报价。仅合约内部计算缓存要求同快照/金额/身份和等价前序状态，不套到前端路线缓存 |
| 缓存恢复与隔离 | 覆盖后台路径报价失败但固定重报成功、临时 RPC 失败保留路线、明确失败/硬过期撤销可执行状态、计划预算/hash 更新不重复触发寻路、Hook 数据刷新、收费结构改变后重规划。固定腿约束不丢失；切链/方向/部署及迟到请求不串写，新旧 schema 隔离 |
| 报价口径与计划复用 | 同快照、金额、计划与上下文下，路径最终报价和固定预估的净额、费用、段资金量及余款一致；路径结果可直接作为固定预估输入。覆盖计费前后排名反转、同额稳定排序、落选分支内存释放后最佳计划仍可复报/执行、失败分支不污染成功分支；金额刷新不改主路线或收费锚点，不擅自放宽用户限额 |
| 四方法与错误 | 普通/内盘、一跳/多跳、双向 EI/EO；空段、数组错配、来源/方向错误、EO 内部反向编码、原始错误透传。新适配器兼容固定主入口 |
| 整路线状态与报价 | 上层普通 CALL，外层 eth_call，候选间回滚隔离；固定池抽样对照同段多跳、混合协议、收费拆段的完整执行，保留实际数量差异用于修复。EI 对照实收，EO 要求净到账至少达标并核对输入/费用；整数取整造成多到账不记失败。真实 Router/Hook 身份不能用 context 地址代替，不以逐个 Hook 核验或组合禁用代替测试 |
| 资金准备接口 | 逐协议验证原付款人→核定目标、主入口余额付款、预付/回调/拉取、实际税后入金、预算先占用及授权清理；`payActiveSegment` 拒绝非活动适配器、错误阶段、累计超额及跨段旧上下文，合法协议回调可结算且不开放交易重入。伪造目标/凭证不得越权动用授权 |
| EO 预算与记账 | 数量预估生成各段目标/资金量/上限，执行层核对实支实退；覆盖未取满额度、税币、同币首尾和输出/退款同币。累计取款不超用户上限，退款不恢复扣款额度；V2 不将整笔上限预付池后期待退款。状态变化后按实际限额成功或原子回滚，主入口不以报价年龄拒绝执行或重复询价 |
| 单次收费与豁免 | 首个收费币节点、主路线无收费币免收、按收费币最小单位向下取整为零免收、EO 按实际花费计费；再次经过收费币不重复收费。`A→USDG→ETH→B` 的 EO 仍在 USDG 收费，不能反向首次遇 ETH 就改收费点。ETH/WETH↔USDG 端点豁免、零费率免收；失败无扣费 |
| 收费拆段与池身份 | 必要收费点结束前段回主入口，EI 净额衔接、EO 最小毛额反推；V4 按真实各段 unlock。路径/数量预估依据候选来源/池身份排除主路线重池，读取主入口完整费用配置；主入口不重复池判重，不把该选路规则当作对任意直接提交计划的链上保证 |
| 段末交付与退款 | 最终段由适配器执行，协议支持时直接交公共 recipient，主入口测量其净到账而不接管转发；费用/转换需回主入口时按同一路径报价。直付不二次付款，退款不冒充输出，拒收退款整笔回滚 |
| 余款与旧余额 | 预置主入口、适配器及 Router 余额，回收全部声明资产的本次输入/中间余款，原币退付款人；首段原生输入退 ETH、中间 WETH 退 WETH。不 sweep 旧余额；漏报、重复、未声明退款不得放行 |
| 权限与开放适配器 | 付款人为入口调用者（含合约钱包），可另设收款人；覆盖越权取款、伪造金额、超预算、活动回调/重复付款及取款/收费/退款重入，不增加名单或第三方价格检查 |
| 税币与转移限制 | 同快照对照协议调用和完整聚合调用，分清平台费；覆盖输入/中间/输出税、税变化、按地址/区块及发起者/全局限制。统计实际转移/交换而非外层调用数，消除聚合层多余中转，不能靠放宽限额通过 |
| 协议专用支付 | V2 实际入金与税币 EO；V3 回调毛额/预算及多跳；V4 同 Router 报价、毛额 settle、全部 delta、Hook 身份/数据、部分成交拒绝及 Permit2。普通币成功不代替税币成功 |
| 配置与失败 | 固定本笔收费快照，验证默认 80 bps、改为 100 bps、降低及置零和管理权限；费用耗尽可用额按金额错误失败，不额外设置业务费率上限。空或畸形返回、Gas 耗尽、转账和退款失败全部原子回滚。不设置暂停、主入口报价过期检查或旧适配器自动失效 |
| 查询状态 | 候选 `hasRoute/discoveryComplete`、固定腿状态及路径 SUCCESS/NO_ROUTE/ALL_QUOTES_FAILED/INCOMPLETE 与实际原因一致；成功结果如实标注深度过滤和未完成评估。普通候选为空的内盘/转换不误报无路线，固定预估失败仍按原始错误回滚 |
| 前端配置隔离 | 按 [独立配置与接入边界](frontend-config.md#独立配置与接入边界) 检查来源、模板、Hook 编码器、ABI 和部署映射；Robinhood 仅启用验收后的新来源，新调用失败不落入旧引擎。其他链注册、报价、target/spender、独立授权和提交行为保持原样；Native Wrap 仍走独立入口 |
| 前端动态税升级 | 按 [动态税升级与旧合约兼容](README.md#动态税升级与旧合约兼容) 验证请求、结果类型、证据、自动保护、展示及缓存升级；本轮 Uniswap EI 调用真实 EI，EO 调用真实 EO，不转换为 EI 诊断，后续内盘遵循同一要求。核对新 ABI 返回值、账户/计划身份和方向缓存；诊断限额不进入最终交易，两方向均经最终真实参数预检。沿既有授权及提交生命周期执行，不新增重复模拟流程 |
| EO 动态税 | 固定路线、净目标及费用口径比较报价需求与实际输入净支出（同块仅用于诊断控制变量）；覆盖输出达标但输入成本增加、零额外成本、已含费用不重计、部分取款/输入退款/中间币退款、同币首尾与原生输入。累计扣款、净支出及逐币退款分别核对；成本差异不能标成固定买卖税或因输出达标而归零。余额/授权不足、预算不足、Hook 回滚保留失败原因，不放宽预算或以 EI 成功代替 |
| 动态税迁移兼容 | 已迁移链验证真实 EO，未迁移 RouteFi 链保持原 EI/EO 保护；旧 BSC Unified 的 EO 转 EI 诊断保留独立回归配置，不进入新 BSC 报价。切链、切部署及方向后不串用证据，迟到结果不回写；新分支失败不进入旧分支。全 EVM 迁移后核对注册/引用再清理旧动态税代码，历史授权与交易跟踪仍可使用 |
| 钱包展示 | Swap 各段/费用/退款共用交易哈希，单独授权另计；按 Robinhood 上实际钱包版本检查交易列表与代币明细、真实收付地址。多条转账明细不计为多笔 Swap，不以隐藏明细为由增加资金中转 |
| 市场辅助合约 | PoolClassifier 与 MarketLens 分离轻量识别/详情；TokenPriceLens 同批覆盖普通 V2/V3/V4、曲线、已毕业及原生/包装币，来源/精度/美元换算正确，已有引用不重复全探测，未知不当有效零 |
| 独立测税合约 | 按 [TaxSimulator](tax-simulator.md) 核对样本自筹资金、固定 EI/EO、转账实收、成功/失败均回滚、伪造结果与 OOG 隔离；模式只在展开后测转账税，不重复账户动态模拟，不把未知记成零 |

本轮验收必须经过候选→路径/固定预估→新主入口→Uniswap 适配器，覆盖直连、多跳、V2/V3/V4 混合、收费/免收路线及不同金额。EI/EO、买/卖分别验证，不因一方向失败跳过其他方向；身份/余额/授权覆盖须说明，不能覆盖池或 Hook 逻辑制造成功。后续平台在同一链路补充真实内盘及跨平台样例。

测试参考根目录 `D:\items\UniversalTradingAdapter\packages\contracts\test\`：

- BSC：`RouteFiBscSinglePlanV7.t.sol`、`RouteFiBscTaxUnboundedV4.t.sol` 的付款人/收款人、EO 限额、税币及授权；`testChildMarkedPlanMustUseTheSameRouterAsTheExecutionSegment` 的输入直付/来源绑定。
- Robinhood：`RobinhoodV26ExecutionMode.t.sol`、`RobinhoodV26MinimumFee.t.sol`、`RobinhoodV26DynamicRouteDiscovery.t.sol` 的实际花费、舍入、退款及费用兑换，按新豁免/分段规则调整。

报告记录快照、实际入口/池/分段、金额/费用/退款、失败及覆盖范围，区分完整枚举和预算截断；失败 Gas 不计零。旧测试和官方 Router 样本均不构成新合约验收证据。

钱包展示参考：[MetaMask 内部交易说明](https://support.metamask.io/more-web3/learn/internal-transactions/)、[TokenPocket 交易记录规范](https://help.tokenpocket.pro/developer-en/network/add-chain/addchain-multifunction)。文档描述不能替代指定钱包版本与链的实际展示验收，当前尚未完成该项。
## 发行平台验证

[markets v2](../../../ca/swap/robinhood/deployments/robinhood-markets-v2.json) 已核对实际回执、runtime、构造依赖及主入口绑定；仅替换 TokenPriceLens，其他八个市场合约及交易主入口保留。已用真实 Pons V1 零活跃流动性募集池验证新版市价读取，不依赖代码覆盖。当前真实协议验证使用正式已部署辅助合约/曲线适配器，不以 LaunchpadProbe 的可行性结果代替生产实现。

- 用户样本由 [launchpad-samples.json](../../../ca/swap/robinhood/test/launchpad-samples.json) 维护；批量分类、详情与价格和独立价格公式对照。Pools Instant 的分类 NotMatched 是无链上登记 getter 的结果，价格仍按普通 V4，品牌另核对官方发行事件/成功回执。
- 正式曲线覆盖 Pons/Flap/Tax 的买卖 EI/EO、6/18 位募集币、官方整数取整、部分成交及退款；真实普通 V3→曲线、曲线→V3、双曲线与税币原生先买后卖均执行模拟。零储备 Tax 的独立卖出不可凭空成功，使用同笔买入后卖出核验。
- 本地 EVM 回归覆盖来源冲突/畸形 getter/耗尽子调用预算、价格精度及极端 tick、仅主入口执行、旧余额隔离、退款税、精确授权清理、重入、EO 最小输入和官方舍入样本。前端覆盖选币分类、固定边、缓存/迟到隔离、接收策略及详情单位。
- 真实前端场景覆盖 Pons V1/V2、Flap/Tax、Long、Bankr、Instant、普通募集币桥接及双曲线：选币→分类→候选/完整路线报价→EI/EO 动态税→发行详情→统一市价。使用部署地址和真实协议状态，仅覆盖模拟付款人的余额/授权；未广播测试 Swap，生产站点与钱包展示另验。
- 关键接口边界：V2/V3 Reader 的市场以地址标识，前端固定 V3 边必须补齐币对与经地址核对的 fee；不能直接拿空 V4 PoolKey 建图。Flap 买入/卖出整数费用顺序不同，EO 必须分别对照官方 EI。

正式工具（固定区块只用于诊断；产品使用 latest）：

```powershell
node --test ca/swap/robinhood/test/market-helpers.test.mjs ca/swap/robinhood/test/curve-adapters.test.mjs
node ca/swap/robinhood/scripts/validate-launchpads.mjs .tmp/launchpad-validation/deployed-helpers.json --prices --helpers --deployed
node ca/swap/robinhood/scripts/validate-launchpad-curves.mjs .tmp/launchpad-validation/deployed-helpers.json .tmp/launchpad-validation/deployed-curves-matrix.json --production --matrix --deployed
node ca/swap/robinhood/scripts/validate-launchpads.mjs .tmp/launchpad-validation/instant-evidence.json --instant-only
node node_modules/vitest/vitest.mjs run --config ca/swap/robinhood/test/vitest.chain.config.ts ca/swap/robinhood/test/launchpad-frontend.test.ts
node ca/swap/robinhood/scripts/deploy.mjs --price-only --verify
```

`validate-launchpads.mjs --samples=<JSON路径>` 可替换样本；`--prices` 为独立市价对照，`--helpers` 验证正式 Helper，`--deployed` 禁止代码覆盖。曲线脚本不加 `--production` 仍为早期可行性夹具，不能当作部署验收。报告记录调用区块、覆盖条件、报价/实收/退款/错误及 Gas；多币批量性能不等于任意规模承诺。

## 结果分类

| 结果 | 记录要求 |
| --- | --- |
| 未发现 | 标明来源、模板与中间币覆盖，不解释为全链无池 |
| 读取/报价失败 | 保留方向、金额、PoolKey、hookData、原始错误；区分 RPC 与协议错误 |
| 模式/数据不支持 | 明确缺少 EO、Hook 数据或调用上下文 |
| 预算耗尽 | 标记未完成范围与受限路线，保留已成功结果 |
| 执行失败 | 有报价但载荷调用或估算失败，不计为成功 |
| 条件模拟成功 | 说明余额/授权覆盖，不解释为真实成交 |

一次失败不永久拉黑池。修正后重测触发样本及受影响的共用逻辑，保留用户待验收证据。

## 关键故障结论

| 已观察情况 | 实现约束 |
| --- | --- |
| PONS、ROBINPEPE 完整组合或小批次报价超预算 | 两跳或固定批量不能保证 Gas 安全；当前使用前端预筛和有界批量，单个复杂 Hook 仍需如实记录失败 |
| 空回退提高预算后变为 `UnexpectedRevertBytes(NotEnoughLiquidity(poolId))` | 空回退不能直接判定 OOG；该错误表示本次数量未足额处理，不是池永久无效 |
| 零活跃流动性的池可能跨空区间成功报价 | 当前性能规则过滤普通零深度池，仅固定边界保留；这是一项明确的覆盖取舍，不代表池永久无效 |
| 买卖赢家及直连/中转选择不同 | 按本次金额、方向和模式选路，不绑定唯一池 |
| 外部索引漏收已有池 | 保留模板探测；维护时可用 Initialize 日志补齐，完整 PoolKey 优先只补其实际币对 |
| Muse402 复用 SCROOGE Hook 成功 | 通用模板与编码可复用；仍需检查调用者和 hookData 条件 |
| 历史状态被 RPC 裁剪 | 换快照后重新报价与估算，不能沿用旧报价 |
| Initialize 历史日志查询超 RPC 范围 | 按单个 PoolId/币种 topic 分段扫描；任一查询失败不能标成完整发现 |
| ATC 未发现可报价池 | 补齐实际 fee/tickSpacing 模板；配置见前端参数文档，不按高费率删除 |
| STANDARD 数量报价成功，但结算报 `UnauthorizedPoolManagerTransfer` | 使用已验证的专用 Hook 固定首末池配置；无 Hook 池的 delta 不包含实际转账可行性，不能报作 Gas 耗尽 |
| Router ABI 不匹配导致回退 | 匹配实际部署；已测 V4 多跳参数含 `minHopPriceX36[]`，保持对应编码回归 |
| V4 多跳 EO 池序列反转后报 `PoolNotInitialized` | 公共路径和 Router PathKey 数组均保持正向，EO 每项中间币填该跳输入币；官方 Router 自行反向遍历。用不同 fee/tickSpacing/Hook 的两池验证，不能照搬 V3 字节路径反转 |
| VOLT 标为普通 V2 样本，但实测买卖分别约 2% 扣减；moon 约 5% | 标签不能替代辅助模拟；按实际支付边界消费结果，税率仅代表该快照/金额/身份 |
| V2 原生 EO 买入调用可成功但税后不足，卖出因 `UniswapV2: K` 回滚 | 税币使用净额反求及支持转账税支付；独立检查净目标、实际花费与剩余额度 |
| TWO 卖出 EO 目标过大时，Router delta 只提供部分输出 | 报价必须校验 EO 足额；EI 同时检查实际消费输入，不能把部分成交当作完成 |
| 同一 AI 代币的不同 Hook 池可用方向与容量不同 | 按 PoolKey、方向、模式和金额验证；普通池通过不代表其所有 Hook 池通过，不能按代币整体宣称四模式可用 |
| AI 的 `approve(Permit2, 0/有限值)` 回滚，而无限值允许 | 按协议规范处理固化 Permit2 授权；不能照搬所有 ERC20 授权均可清零的假设，二级 Router 授权仍限额清理 |

## 代表回归样本

| 代币 | 地址 | 覆盖重点 |
| --- | --- | --- |
| PONS | `0x39dbed3a2bd333467115de45665cc57f813c4571` | 多候选、动态费率、USDG 中转、报价预算 |
| SCROOGE | `0x4da3916d3ae6feece32ec8a2c4856d4abeb41bfd` | 零 fee、非零 Hook、EI/EO |
| ROBINPEPE | `0xa241395adcdf456f6dc04d1bc02b18e6f4c4052c` | 多候选、失败路线与预算 |
| ROO | `0x3458e003f6ed93df0f537b8acac6fbe08e41247f` | 无 Hook V4 |
| AD | `0x63ffd4aa844f4befcee1b4606e467d1d209a926b` | 非常见 fee/tickSpacing |
| Muse402 | `0xe32169e31a8e477dfd384d2ad179a8ab670324b7` | 共享 Hook、通用编码 |
| FLYR | `0x7731fac6424cc91edc72ad52088d5b84ddfd3550` | 索引遗漏时的模板及日志发现 |
| UNIPCS | `0x7df5daaf80e65dfcc7a1435d9b52bcf2b5753fbe` | USDG 中转、方向差异、非标准模板 |
