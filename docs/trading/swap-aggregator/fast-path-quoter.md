# 独立快速报价

状态：六链 FastPathQuoter 已部署。当前后端在一次 v3 请求内并行执行独立快报与完整寻优：BSC 用旧 QuoteFacade 找路线并按当前合约重报，其余五链使用 FastPathQuoter。快报返回的池身份作为本轮池来源，前端不新增独立请求。集成与去重边界见[后端快报规则](backend-candidate-service-plan.md#后端独立快报与池来源)，静态前端发布状态单独核对。

## 目标与范围

新增按链配置的 `FastPathQuoter`，一次 `eth_call` 返回路径、执行计划及当前 EI/EO 数量。调用内部完成定向找池、状态读取、单腿公式筛选、逐腿报价和整路复核；不得先由前端读深度或读收费配置，再把后续报价宣称为一次 RPC。

- 六链：BSC、Ethereum、Base、Arbitrum、Robinhood、X Layer。PGP 保持原有本地 V2，不切换。
- V2/V3 使用当前链工厂、适配器和 fee 配置；Algebra 单独处理工厂查询及状态格式。
- V4 仅查常用币相关的少量标准零 Hook 模板；已知固定腿可直接传入。完整来源继续负责快报范围外的池。
- 普通连接使用端点和常用币，从端点向常用币找池，不加入全部热门币或第三方关联币。常用币之间仅允许主币/W主币作为内部节点；最多四次交换，包装转换单列且不计交换跳数，禁止重复币回环。
- 内盘沿用已完成识别的固定首／末腿，保留方向和跳数；普通部分从募集币开始，支持买入、卖出及两端内盘。曲线或已知池型内盘均复用现有适配器，不因普通池的零活跃流动性规则过滤固定腿。毕业池属于候选而非强制固定腿。
- 后台配置的子母币沿用 `Token.v2Routing` 的 router 和母币列表。合约在同一次调用内读取 router 的 factory/WETH，核对当前链配置，仅探测指定 V2 工厂的子币—母币池；不探测子币的其他 V2 工厂、V3/V4 或任意常用币。多母币保留全部配置选择，两端子币同时约束，母币间再找普通连接；不是把多母币强制变成一个固定池。
- 先按上述币序规则计算可能用到的币对，再读工厂和池状态。不会查询规则已排除的常用币互连；实际池不存在时不额外扩大中转币集合。

## 实现边界

复用 `LayeredPathQuoter` 的逐腿结果缓存及 `FixedRouteQuoter` 的当前收费、分段和整路核验，不复制旧 BSC 执行器、税策略或收费支路。旧 BSC 参考的是有界端点发现方式，不复用其部署地址和执行计划。

配置及请求均是只读报价输入，不构成资产授权。接口不接收资金、不签名、不写永久状态；本次后端接入复用已部署地址，不广播新合约。

单腿预筛以同一币对的统一参考金额比较协议/fee。参考金额使用已读池内价格：只在相同有向币对内比较深度，跨币种换算结果取中位数；不直接比较不同币种的原始储备。每币对保留公式赢家，无法可靠建模的选项交实际报价，不展开所有池组合。只有完整合法币序进入逐腿报价，未使用的腿不会传给报价器。真实数量必须来自整路复核，不能将公式估计直接作为可执行报价。

EI 有固定首腿、EO 有固定末腿时，在同一次调用内模拟这一腿，将募集币数量用于普通连接段的公式筛选。内盘买入 EO 使用反向 EI 将目标代币数量换算为募集币参考规模，避免为筛选重复执行昂贵的 EO 反算；这个数不是实际买入支付额，真实正向 EO、手续费和税仍由整路核验决定。其他固定池型使用对应方向的 EI/EO。参考失败时不丢弃固定腿或伪造数量，仍交逐腿与整路报价处理，并以最终完成状态为准。

参考模拟通过只允许自身调用的 `quoteReference` 返回回滚结果，撤销全部临时状态，兼容 OpenFour 等需要可写模拟的官方估算接口；预算 1600 万 Gas。普通路线不执行该模拟；不新增前端 RPC。反向不允许交易的内盘不会被据此判为正向不可交易。

固定末腿 EO 向 LayeredPathQuoter 提供 1600 万 Gas 首次模拟预算，避免曲线反算在 400 万预算下先失败再重复执行；其他报价仍使用 400 万。预算是调用上限，实际未消耗的 Gas 不计费，不代表固定分配后必然耗尽。

快报的容量范围是 V2 当前储备、V3/V4 当前活跃区间：零储备/零活跃流动性不进入普通快报；公式可计算但结果为零（包括 EO 目标达到/超过当前输出虚拟储备）也不作为未知候选保留。这是快速筛选范围，不代表该 CL 池跨区间后必然不可成交；完整后端报价仍负责更广的覆盖。真正缺少参考金额、特殊税上下文或不适用公式的固定腿保持真实报价。

包装转换使用零适配器和内部操作类型，不伪装为 V2 池，避免已部署逐腿报价器在 EO 上界比较时解码空池数据。所有链的主币和 W主币都来自链配置。

## 代码与接口

- 合约：`ca/swap/robinhood/FastPathQuoter.sol`、`FastPathMath.sol`（目录沿用现有共用报价合约位置）。
- 链配置：`src/ecosystems/evm/domains/swap-aggregator/fast-path-config.ts`。`fastPathConfig` 复用各链 Profile、适配器映射、已部署 FixedRouteQuoter / LayeredPathQuoter；`fastPathRequest` 复用已识别的 Boundary，按现有池绑定方法编码池型固定腿，并从后台 Token 元数据提取和去重母币列表。两者均不发 RPC。
- `quote(request, config, exactOutput)`：请求包含输入/输出币、金额、最大跳数、税率上下文、已编码固定腿及 `children[{token,router,parents}]`；一次调用返回 `result.quote` 的数量/收费/执行计划、状态、完成标记和必要计数。不返回逐组结果、内部 trace 或续查 memo；详细比较数据从本地两步基线读取，Gas 由测试包装器测量。
- `prepare(...)`：仅用于检查候选及两步对照。因固定腿可能需要可写模拟，使用 `eth_call` 调用非 view 方法；正常快报只调用 quote，不先调用 prepare。
- 先沿用现有代币选择流程完成内盘识别，再传已有结果。一次报价的口径不包含首次代币识别，也不将这一步隐藏为合约已自动识别所有发行平台。
- 后端只接受 `status=OK` 且 `evaluationComplete=true` 的快报结果；探测读取失败另有 `readFailures`。快报比较完成不等于全来源覆盖完成，公共报价诊断保持未完成，直到后端完整候选完成比较。

## 部署与对照工具

地址事实源为 `deployments/fast-quoters.json`，公开部署回执为各链 `ca/swap/<chain>/deployments/<chain>-fast-v1.json`。部署使用 `PRIVATE_KEY`；每链一个无构造参数、无资金储备的查询合约。

| 链 | FastPathQuoter |
| --- | --- |
| BSC | `0x2e75F48aF751aE8A12F50c0ACFc1E4f9cC3f7897` |
| Ethereum | `0xdbe99826FC0b46594Bc6BeBbe1f3A5E0E764CcF2` |
| Base | `0xfEf3B9ACA586b783E0E0aD547f52d0a4D7071739` |
| Arbitrum | `0xfe26faB32A1d0bE58C9fCa59020fF582fC23a711` |
| X Layer | `0xc360a5F6b8dd21325Bf026d1E70e38B89273Ef20` |
| Robinhood | `0x1d43DFf3F809FD93C1b4061dd3A23EF42c508dE8` |

- `ca/swap/shared/quote-comparison/fast-quote.ts` 在一个 RPC 中返回数量和执行计划；ABI 只保留 `quote`。
- 同目录的 backend-candidates.ts 保留供显式对照调用；bsc-fast-routes/ 同时由后端快报复用，包含只读发现、身份转换及固定腿参考，不包含旧交易执行。前端 quote-source.ts 不导入，也不作为 v3 失败回退。
- 产品预询价与实际金额均消费 v3，固定路线仍由前端刷新。当前职责与缓存规则见[前端参数](frontend-config.md#池来源与统一候选发现)及[缓存路径与固定重报价](README.md#缓存路径与固定重报价)。
- BSC 后端实际使用旧 QuoteFacade `0x65D38161De6FE7377297EF3A845C0c9Ffa312AB7`，不是表中的 BSC FastPathQuoter；其余五链使用表中地址。主入口和授权地址保持不变。

## 验证

按链固定同一区块，比较独立快报与“相同搜索范围的候选准备 + 现有逐腿报价”，分别记录 EI/EO：

- 总执行 Gas、RPC 往返耗时、业务 RPC 次数及状态；
- 读取池数、合法币序数、筛选腿数、实际逐腿探测及整路核验次数；
- 输出/输入数量、费用和执行计划，断言一次调用直接返回这些结果；
- 普通币、常用币、原生币、内盘买卖、两端固定腿、单／多母币、两端子币、错误工厂及模拟状态隔离。

链 ID、固定区块、代码覆盖准备和独立结果核验单列为测试准备，不冒充业务报价调用。使用 `eth_call` 代码覆盖测试本地字节码，不广播交易。网络错误、RPC 不支持代码覆盖或 Gas 超限必须如实记录，不视为成功；同范围一致不代表全市场最优。不同搜索范围的 BSC 旧快报只作辅助比较。

工具：

- 后端并行快报对照：在 `backend/candidate-service` 运行 `node --env-file=../.env --import tsx benchmark-service.mjs --fast-compare --chains=56 --output=../../.tmp/backend-fast-quote/comparison.json`；`--tokens` 指定输出币，`--sides=ei,eo` 选择方向。各链默认使用 10 个稳定币 EI，EO 目标取对应基线 EI 输出。来源只采集一次并按原相对时间重放，每个方案使用独立空内存目录和相同区块；记录首报、最后改善、流结束、实际业务 RPC、快报池数及最终数量。来源采集/测试区块准备单列，不包括线上 MySQL/Redis/CDN；逻辑 RPC 次数不包含底层节点故障切换次数。
- `pnpm compile:swap:fast`：仅生成 `.tmp/fast-path-quoter` 下的本地合约产物，不覆盖生产 ABI。
- `pnpm test:swap:fast`：本地 EVM 回归，覆盖 EI/EO、收费、V2/V3/V4 比较、Algebra、固定腿、主币转换、容量筛选和失败工厂隔离。
- `pnpm deploy:swap:fast`：生成六链费用/nonce/地址预览。`--execute --preview-hash <已确认摘要>` 按费用上限广播，写入交易日志后核验；`--verify` 只核验已记录部署。`--chains` 可选择链，PGP 不允许加入。部署脚本生成最小 ABI 和核验后的地址配置，不更新主入口。
- `pnpm validate:swap:fast`：先设置 `FAST_PATH_REPORT` 为 `.tmp` 下的新 JSON 路径；可用 `FAST_PATH_CHAINS` 选择链，用 `FAST_PATH_EXTENDED=1` 测常用币、主币、普通币买入和反向卖出。`FAST_PATH_MARKETS=1` 增加 BSC/Robinhood 当前内盘及后台子母币配置样本；分类结果、测试准备 RPC 单独记录。默认使用公开节点，可用进程变量 `FAST_PATH_RPC_<chainId>` 指定测试节点；不读取环境文件。
- `FAST_PATH_COMPARE` 可指定同目录旧报告，在相同区块核对修正前后的执行计划和数量；节点必须仍提供该区块状态。
- `FAST_PATH_DEPLOYED=1` 改为读取实际部署的 FastPathQuoter，仅测试 Gas 计量器使用代码覆盖，报价合约本身不覆盖。
- `FAST_PATH_BOUNDARY_BASELINE=1` 在同一区块对照关闭固定腿参考模拟的版本，记录完成状态、数量、计划、Gas、候选腿数；`FAST_PATH_SAMPLE` 可缩小诊断样本，不改变产品搜索范围。
- `node scripts/report-fast-path-quoter.mjs --output .tmp/fast-path-quoter/<报告名>.md <报告.json> ...`：只合并相同编译输入的报告，生成逐链 Gas、耗时、次数、数量与路径表；使用新文件保留前后证据供验收。

固定腿少不代表曲线 EO 反算便宜。OpenFour 等样本显示，固定腿参考模拟、连接池预筛及首次探测预算会影响完成情况；验收需保留参考开关和同范围两步基线对照。历史单次 RPC、Gas 和耗时记录通过 Git/测试报告追溯，不作为当前网络速度或任意金额的保证。
