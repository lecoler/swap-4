# BSC 新模式迁移

状态：基础部署、Genius.fun 扩展、Pancake V2 适配器替换及 LayeredPathQuoter 已部署、回读核验；前端已接入后端 v3 胜出报价流，静态站点版本单独核验。地址、回执与费用事实源为 [基础部署清单](../../../ca/swap/bsc/deployments/bsc-production-v1.json)、[Genius 扩展清单](../../../ca/swap/bsc/deployments/bsc-genius-v1.json)、[Pancake V2 替换清单](../../../ca/swap/bsc/deployments/bsc-pancake-v2-v3.json)和 [逐腿查询合约清单](../../../ca/swap/bsc/deployments/bsc-layered-v3.json)。

## 确定范围

- 全部迁移到新主入口：Uniswap V2/V3/V4、PancakeSwap V2/V3/Infinity CL/Bin、FstSwap V2、[Metric](metric.md)，以及 FourMeme、OpenFour、Flap、Cheese、Genius.fun 内盘；EI/EO、混合路线、费用、退款、详情、市价与测税同步验证。
- 子母币使用公共固定首末腿与协议适配接口，在新模式按链配置接入，不能限定为 BSC 功能，也不能只修改 UI 标签。
- 后端采集、读深度、公式预筛及批量逐腿寻优，经 v3 流接口返回当前胜出 plan 与数量。前端立即显示首报、接收后续改善，继续固定路线刷新和本地交易编码，见[后端 v3 方案](backend-candidate-service-plan.md)。
- 前端不另发快报或旧候选请求；后端 v3 并行使用旧 QuoteFacade 发现路线，并按当前报价/探测规则复核，返回池身份同轮补充。内盘、毕业池及后台子母币的已知身份和约束随首次 v3 请求传入 knownPools、固定边界及 children；不订阅前端 Worker 来源。
- 子图改由后端后台补池，不加入本轮报价等待。实时来源失败或达到期限不阻塞其他已返回结果；来源覆盖未完成与已收到候选的比较完成分别记录。
- 协议能力通过新模式适配层和链配置接入，公共 UI 不承载链或协议分支。七条 EVM 链已迁移；仍被后端快报、历史授权、Liquidity 和验证工具使用的旧模块按消费者保留。
- 按实际 Factory/PoolManager 绑定适配器，禁止将 Pancake 池绑定到 Uniswap 适配器；Pancake V3 CREATE2 使用 PoolDeployer，与 Factory 身份分别维护。
- FstSwap 复用 V2 0.3% 适配器产物、独立绑定 Factory `0x9a272d734c5a0d7d84e0a892e891a553e8066dce`，池地址哈希与费率配置见 BSC Profile。直接与池交互，不依赖官方 Router 的原生币包装设置，也不继承旧项目按币写死的滑点/税率补偿。

## 本地池参数

- V3 档位按 Factory 分开：Uniswap `100/500/3000/10000`；Pancake `100/500/2500/10000`，Pancake 地址计算使用独立 PoolDeployer。
- `config/bsc-infinity.ts` 内置[官方三个动态费率 Hook](https://github.com/pancakeswap/infinity-dynamic-fee-hook/blob/master/script/config/bsc-mainnet.json)，对应基础费率 0.05%、0.1%、0.3%。PoolKey 使用动态标记 `0x800000`，权限位 `0xc2`；与 tickSpacing `1/10/50/60/200` 组成 15 个 CL 模板。
- 上述模板保留在本地候选工具及回归配置中；当前后端 v3 只使用来源/缓存已提供的池身份，不额外按模板全量补探。已有本地探测按 PoolManager + PoolId 去重，不存在的池不进入报价。
- 完整 `parameters` 保留到报价和执行，不把基础费率写入动态 PoolKey，也不套用 Uniswap V4 的 Key 格式。模板仅用于本地补探，不限制第三方发现的其他 Hook、费率、间距和 Bin 池。
- 这部分是前端配置和候选生成逻辑，复用已部署 BSC 候选合约及 Infinity 适配器；不需要重部署。只读实测入口：前端链测试的 `Infinity templates` 用例，覆盖无第三方输入时的候选、请求数、Gas、EI/EO 与原生币付款模拟。

## 子图来源

共用配置定义五类子图，当前启用 Pancake V3、Infinity Bin、Uniswap V4；Pancake V2 与 Infinity CL 经用户确认暂不请求。后端 v3 复用该配置后台补充池目录，后续请求从缓存获取；前端不直接等待子图。固定上游别名及交易适配器保持原配置。

| 来源 | 别名 | 当前处理 |
| --- | --- | --- |
| Pancake V2 | `/graph/bsc/pancake-v2` | 暂停。公开 Graph 索引覆盖不足；官方文档指向需独立凭据的 NodeReal |
| Pancake V3 | `/graph/bsc/pancake-v3` | 启用正常同步的替代索引，使用 `messari-v3` 字段映射 |
| Infinity CL | `/graph/bsc/infinity-cl` | 暂停。已核验公开索引均返回索引错误或不可用；现有 CL 模板探测保留 |
| Infinity Bin | `/graph/bsc/infinity-bin` | 启用 `lbpairs`，读取 `tokenX/tokenY` 与对应储备，不伪造 USD TVL |
| Uniswap V4 | `/graph/bsc/v4` | 保持原 PoolManager 与 PoolKey 校验 |

- V3 按 Pancake Factory/PoolDeployer 计算已知池地址；`inputTokens` 映射币对，`FIXED_TRADING_FEE.feePercentage × 10000` 转成费率整数，并重算 CREATE2 地址。不能累加 LP 费与协议费，也不把百分数字段直接当 feeTier。
- 后台子图只保存可核验的池身份；完整 PoolKey 依已有字段本地构造并重算 PoolId。不能构造的身份本轮跳过，不额外 RPC 补齐；当前深度由候选服务按有效期读取，不用 TVL 代替。
- 后台子图的独立期限、分页与冷却见[后端运行说明](../../../backend/candidate-service/README.md#子图后台补池)，不占本轮报价等待时间；暂停来源不发请求。
- 复核入口：`node backend/scripts/profile-graph.mjs --chain bsc --sources --output <报告路径>`；`--direct` 用已授权本机 Key 直查。前端链测试 `subgraph identities` 可通过 `BSC_TEST_SUBGRAPH_REPORT` 读取上述公开池报告，验证身份、EI/EO 和单池失败隔离；`BSC_TEST_REPORT` 指定独立报告名。

## 主入口与资金边界

### V2 有效入金

当前 Pancake V2 使用 `0x72d5FB6A47F31Cf8d08ea46Ffb263314DDB14A2d`，绑定原主入口与 Pancake Factory。每跳按转账结束后的余额减储备核算有效输入，并限制在本次实际付款或上一跳输出内；代币内部换币更新储备产生的余额增量不作为用户输入。EO 在有效入金边界报告真实扣减，最低收款和最大付款规则不变。实际 `Pair.swap` 失败返回池与方向及原始回退，六链 v3 的失败项由后端本轮批量检测处理；前端旧临时排除只留给本地流程，见[失败腿恢复](errors.md#v2-失败腿恢复)。

基础部署清单保留原记录；`node ca/swap/bsc/scripts/generate-frontend.mjs --pancake-v2-update` 核验替换合约回执、代码及绑定，只更新 BSC 两处地址映射和部署修订。`test:swap:bsc` 包含资金回归；前端链验证设置 `BSC_TEST_CHILD_INVARIANT=1` 可复核单腿子母交易、市价倍率及金额边界，不设置 `BSC_TEST_V2_ARTIFACT` 时使用真实部署代码。

单适配器部署入口为 `ca/swap/bsc/scripts/deploy-pancake-v2.mjs --execute|--verify --preview <预览文件> --manifest <部署清单文件名> --preview-hash <已审核摘要>`。复用交易哈希记录与代码回读，广播前核对 nonce、编译产物、绑定及费用上限；`--verify` 不加载密钥或广播。历史部署清单保留，生成前端默认使用当前 v3 清单，可用 `--upgrade-manifest` 明确选择已核验版本。

### 公开资产与池结算币转换

有些协议公开收取的币与 V2 池结算币不同；没有两者的普通池时，不能把转换伪造成一条 V2 路线。`V2AliasRouterAdapter` 调用已配置官方 Router 完成转换及交易，按公开资产计量 EI/EO，固定边界仍通过新主入口执行。资产、结算币和市场币从 Router getter 读取，Factory/池身份核验，预算授权用后清零。

- `96db…86a4` 的 JUSD 池在候选阶段正常保留；USDT 无普通桥，官方转换 Router 可报价。该缺口不能通过放宽候选过滤解决。
- 注册入口为 `deployments/bsc-router-markets.ts` 与模式 `router-markets.ts`，只按已核验协议配置启用，不按代币写分支。当前配置尚未启用，适配器已通过本地 EI/EO 报价及预算回归，部署后才写入地址。
- 使用 `preview-alias-router.mjs` 准备单适配器费用预览，确认后运行 `deploy-alias-router.mjs --execute --preview-hash <hash>` 并回读。仅使用 `PRIVATE_KEY`，保持正式主入口地址；当前官方 Router 配置仅开放买入方向。

### Genius.fun 扩展

当前后端已启用兼容 4.1/4.2/5.2 的新版 `GeniusCurveAdapter` 与 `GeniusReader`，通过 `/quote/config` 下发地址和新版能力；启用前已确认兼容前端发布。地址、回执及费用见[新版扩展清单](../../../ca/swap/bsc/deployments/bsc-genius-v2.json)。真实部署代码已通过新旧版本买卖 EI/EO、识别及市价的只读模拟，毕业池继续使用 Infinity CL。复用现有主入口和市场辅助，不改变其他链、公共 UI、授权地址或收费规则。

- 4.2 Factory 为 `0x37ee8aee29c5efd3c1a7eda6df3f510779928a37`，4.1 为 `0x78eae9537c0ef90dfe9b7ae964682fe8138afe31`。[官方合约清单](https://genius.fun/contracts/manifest.json)的 `prod-configurable-5.2.0-20261105` 新增 Factory `0x52609d5dc0f34b4d077dc6f568b17beb0878ab67`、Hook `0x2c908012aba847735b6f43654265b02e3d37d74a`。通过注册记录、代币与曲线互相核验身份，不按地址后缀识别；新适配器同时允许这三套官方 Factory。
- 每个代币独立曲线，可使用原生币或 ERC20 募集。内盘走固定首末腿，其余币种通过普通池兑换募集币。`buy/sell` 支持指定收款人，输出由官方曲线直接发送；输入按现有主入口预算提供，授权用后清零，毕业截断产生的余款退给付款人。
- EI/EO 读取实际协议费、创作者费和收款人相关的买入 snipe tax。4.x 使用 `creatorTaxBps()` 并逐项取整；5.2 使用 `creatorRate(bool)` 区分买卖和到期状态，平台费、创作者费与 snipe 合并后取整，EO 也按该整数规则反算。该差异已通过官方曲线只读调用确认，不能只把新 Factory 地址加入旧公式。5.2 上限读取 `maxTotalBps()`；EO 继续检查最大输入和真实收款。
- `phase=0` 且未 ready/毕业为内盘；`phase=1/3` 为过渡状态；`phase=2` 使用 Factory 返回的完整 Infinity CL PoolKey，核验 manager、hook、币对与 PoolId。不再依赖第三方重新发现毕业池。
- Reader 提供募集数量/目标、剩余可售代币、进度、买卖费率以及原始储备市价。5.2 来源 config 为 `(manager,hook,uint8(5))`，4.x 保持 `(manager,hook)`；对外共享 MarketLens ABI 不变。毕业后读取旧 Hook 的 `launches` 或新 Hook 的 `registrations`，验证币对、processor 和 PoolKey；`expiresAt=0` 表示永久有效，到期仅停止创作者费，平台费保留。买卖费独立映射，非对称费不伪造单一 creatorFee。毕业后不显示募集卡片，Hook 费仅关联对应池；市价换美元仍复用已有募集币到锚定币路径。
- 模式提供 `Genius.fun` 品牌及 `/assets/pools/geniusfun.webp`，公共 UI 沿用现有详情、税率与路径接口。
- 工具：`node --test ca/swap/bsc/test/genius.test.mjs`；编译当前 BSC 测试产物后，`node ca/swap/bsc/scripts/validate-genius.mjs --samples <JSON地址列表> --report <报告路径>` 在 `eth_call` 中替换两个扩展，验证官方曲线买卖 EI/EO、识别及市价，主入口和官方合约保持原代码。`--amount` 为最小单位金额，`--launch-window` 仅模拟新曲线发射后第 5 秒的时间，用于开盘费取整验证，不代表该历史区块的实际储备。`--deployed --deployment ca/swap/bsc/deployments/bsc-genius-v2.json` 核验并使用新版真实部署代码；省略 `--deployment` 时使用最初 v1 扩展作旧版本对照。浏览器回归为 `e2e/quote-config.spec.ts`、`e2e/bsc-internal-markets.spec.ts`。
- 实盘状态验证边界：卖出需要足够的实际募集储备，不能仅凭虚拟储备判定可卖；5.2 代币还有持仓资格和检查点记账，直接覆盖余额会制造无效状态。执行模拟应使用真实持仓，或先真实调用曲线买入、再在同次 `eth_call` 内卖出；只读模拟不广播交易。
- 分阶段启用：新前端支持 `/quote/config` 的可选 `chains[56].genius={generation:5,reader}`；字段缺省时仍只启用旧 Factory/Reader。部署预览由 `preview-genius.mjs` 生成，部署清单为 `deployments/bsc-genius-v2.json`，保留旧清单。默认部署/`--verify` 不改前端静态配置或后端启用配置；用户确认前端已发布后，执行 `deploy-genius.mjs --verify --sync-config` 才把新适配器和 Reader 写入后端 `adapter-addresses.json`，随后发布后端。部署仅使用 `PRIVATE_KEY`；市场缓存修订包含 Reader 与适配器地址。

### Flap 毕业池识别

- Flap 官方毕业池可能为 Pancake V2 或 V3。Reader 按配置的 Factory、币对和官方返回池地址识别；V3 还核验 `fee()` 与 Factory `getPool`。毕业池进入普通候选流程，不固定为曲线腿，也不显示历史募集进度。
- BSC 来源配置为 `(uint8 getterVersion,address v2Factory,address wrappedNative,address v3Factory)`；V3 Factory 为现有 Pancake V3 配置。其他链仍可使用原三个字段的 V2 配置，不能自动接受任意 Factory。
- 已部署并核验支持 V2/V3 毕业池的 FlapReader `0xbE5CE36Dc53f2EcDFAd11e8842e1253070eEE99d`，事实源为[替换部署清单](../../../ca/swap/bsc/deployments/bsc-flap-reader-v2.json)。前端映射已更新 Reader 地址与市场修订；不能以旧任务的发布描述判断当前站点版本。主入口、授权地址和其他辅助合约不变。旧 Reader 将 V3 毕业池按 V2 核验，会在后端候选请求前触发“预览报价暂不可用”，不能通过放宽分类失败检查规避。
- 验证入口：`node --test --test-name-pattern="Flap" ca/swap/robinhood/test/market-helpers.test.mjs`；前端链测试的 `sample quote and price audit` 可通过 `BSC_TEST_FLAP_READER_ARTIFACT` 加载本地产物，仅在 `eth_call` 中覆盖 Reader 代码，不部署。
- 部署预览：`node --env-file=ca/.env ca/swap/bsc/scripts/preview-flap-reader.mjs`，仅使用 `PRIVATE_KEY` 核对公开部署地址、nonce、当前代码与费用，生成单 Reader 预览；不签名、不广播。批准后部署的运行时代码必须与本地验证产物一致，核验通过才更新市场 Reader 地址及修订。
- Reader 替换工具 `deploy-flap-reader.mjs --execute --preview-hash <已批准摘要>` 使用共用的签名前 nonce/费用检查与广播前日志；`node ca/swap/bsc/scripts/deploy-flap-reader.mjs --verify` 回读原交易及代码，不加载密钥、不重发交易。工具只更新已核验 Reader 的前端地址与市场修订，不重新生成或覆盖整套主入口/适配器配置。

### 现有主入口

用户确认 BSC 可补充官方扣款记账，保持 CA 钱包 nonce 0 的主入口地址 `0x650942A36cB611a50a8d518af301bb5220fFFAbc`。其他链已部署的主入口与冻结源码不变。BSC 版本需独立记录实现哈希，不冒充相同字节码。

- FourMeme 受限币卖出由官方 TokenManager 从付款人扣款，授权对象沿协议要求使用官方 Manager；最终交易 target 仍为新主入口。
- 付款人固定为外层 `msg.sender`；适配器仅在活跃执行段读取该身份。官方依赖仅来自本链部署配置。
- 主入口按该段前后用户真实余额差记录输入，同时检查段预算、整笔最大支付、真实输出、手续费和退款。此模式不得用于中间库存、原生币或输入输出同币段。
- 官方 `tx.origin` 限制、卖出最小单位及地址限制必须通过真实模拟核验，不通过放松金额检查规避。
- 禁止适配器重复拉取已由官方扣除的代币；普通 Callback/Prepay/Approval 的权限和预算保持原规则。

## 开发与验证入口

- 合约与工具：`ca/swap/bsc/`；共用执行段 ABI 保持 `SwapTypes`。
- `pnpm compile:swap:bsc`：复用固定编译配置，生成 BSC 合约与验证产物。
- `node ca/swap/bsc/scripts/validate-protocols.mjs`：公开 RPC 只读检查代码、V3 费率档位、FourMeme 当前状态与部署钱包 nonce/余额；不加载私钥。
- 正式部署前核验全部已配置平台、四类内盘买卖 EI/EO、子母币、混合路线、接收人限制、动态税、市价及授权身份；验证未完成不切换 BSC。
- `pnpm validate:swap:bsc:adapters` 在实时链状态上覆盖 Uniswap、Pancake、FstSwap、Infinity、四类曲线，支持 `--case fst` 单独验证；`pnpm validate:swap:bsc:frontend` 验证模式接口、市价、税率与交易载荷。使用 `eth_call` 状态覆盖，不发送交易。
- `pnpm test:swap:bsc` 验证官方扣款预算、重入/重复付款、EO 曲线反算与部署哈希。市场辅助 Pool 结构含 Infinity parameters，新部署标记扩展 ABI；其他链已部署辅助合约仍用旧 ABI。
- 部署清单由 `ca/swap/bsc/scripts/deployment.mjs` 维护：主入口、候选/固定/路径报价、八个普通协议适配器、四个曲线适配器、四个 Reader、三个市场辅助和测税辅助，共 24 个。`pnpm preview:swap:bsc:deploy` 生成费用与 nonce 预览，任何源码变化需重新编译与预览。
- 主入口继续遵循同址 nonce 停止规则；仅 BSC 主入口使用 `CA_PRIVATE_KEY`，其他合约使用 `PRIVATE_KEY`。部署费用预览和链上回读完成后才生成前端地址。

## 已部署接入与验证

- `chain-support.ts` 启用 BSC；`deployments/bsc.ts` 从已核验清单生成地址、八个普通协议来源映射、曲线适配器和 Reader。授权检测名称沿用 `MuskSwap交易路由合约 V4`；FourMeme 官方扣款的授权例外见上文。
- 已部署合约通过 12 类协议/内盘适配器的实时 EI/EO 只读模拟；前端模式联调覆盖识别、详情、市价、固定路线重报、动态税/路径税、子母币及 ERC20 募集币桥接。模拟验证不代表任意代币或任意金额均可交易。
- 部署后复测：`node ca/swap/bsc/scripts/validate-adapters.mjs --deployed`、`node node_modules/vitest/vitest.mjs run --config ca/swap/bsc/test/vitest.chain.config.ts --mode deployed`；使用真实合约代码与存储，仅在 `eth_call` 中给样本账户模拟资金。
- 旧 Unified QuoteFacade 供后端只读快报发现及显式对照工具使用；旧执行器不参与新交易，历史授权、待确认交易及回归工具继续保留。
