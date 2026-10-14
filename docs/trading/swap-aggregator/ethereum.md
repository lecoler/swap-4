# Ethereum 新交易模式

Ethereum 的 11 个合约已部署、回读核验并在当前分支启用新交易模式，覆盖 Uniswap V2/V3/V4、子图来源、EI/EO、统一市价及测税。部署事实源为 [ethereum-production-v1.json](../../../ca/swap/ethereum/deployments/ethereum-production-v1.json)，前端映射由清单生成；静态前端尚未发布。

## 按链配置

- `domains/swap-aggregator/config/profiles.ts` 按 chainId 提供来源、包装币、中间币、跳数、Factory initCodeHash、V2 费率、Hook 数据和固定腿规则。候选绑定、路线缓存、金额预筛与展示共用本链配置。
- Ethereum 参数位于 `config/ethereum.ts`；沿用唯一常用币表的 ETH、WETH、USDC、USDT、DAI，最多四跳。V2/V3 采用 WETH，V4 保留真实原生 ETH currency；只在协议边界需要时转换。
- 模式的 `features/swap/modes/swap-aggregator/config/ethereum.ts` 提供发现策略和 Worker Profile。Factory 与 Manager 按链核验；第三方不得指定适配器、spender 或执行 calldata。
- 部署版本校验使用共用源码摘要，链地址分别保存。未迁移链不启用新模式；新增链配置不参与其他链的来源缓存版本。

## 池来源与流程

使用既有 `/graph/ethereum/v2`、`/v3`、`/v4` 反代，认证留在服务器；Honeypot GetPairs 补充 V2/V3 池线索，与风险检测共享请求。来源规则见[池来源](pool-sources.md)。本地 V2/V3 与来源任务并行，沿用现有候选、完整路线枚举、金额预筛和有界批量报价。

- `light/full` 共用一次采集，三个子图协议各一次 HTTP POST，Honeypot 每个符合范围的端点一次 GET；30 秒池信息缓存命中不重发。可连接池先发布 light，full 最多等待 5 秒；Honeypot 消费者最多等 2 秒，部分来源失败保留其他结果。
- V3 复用本链候选配置的 Factory、initCodeHash 和全部 feeTiers，计算同范围池地址后用 `id_in` 批量查询；普通端点仍在同一请求中补充两侧各 16 个关联池，不限制这些关联池的费率。原币种集合过滤的上游扫描是慢查询瓶颈，不再使用。新增费率须同步本链配置；来源上限、超时和索引滞后不能解释成全量最优。
- 子图深度只作来源元数据。候选合约核验身份、读取当前深度；V4 完整 PoolKey 与 PoolId 必须一致，未知 Hook 默认空数据，不设置 Hook 白名单。
- 路线缓存按链、部署、账户、币对及方向隔离；改金额先固定重报，再按现有调度更新完整路线。金额、市价、动态税和提交继续使用公共契约，公共 UI 无链专属分支。
- 冷选币期间自动滑点/税率可能更新报价身份。输入唤醒绑定新报价 key，在对应刷新任务注册后消费；不得向即将注销的旧 handle 发通知，避免旧请求取消后新报价未启动。

## 合约与辅助能力

复用 `ca/swap/robinhood/` 当前核心源码及 `ca/swap/shared/` 辅助源码，不复制 Solidity。Ethereum 部署参数与本地 VM 夹具位于 `ca/swap/ethereum/scripts/deployment.mjs`。

| 合约 | 部署角色与用途 |
| --- | --- |
| SwapExecutor | `CA_PRIVATE_KEY`；nonce 0，主入口保持 `0x650942A36cB611a50a8d518af301bb5220fFFAbc` |
| CandidatePools、FixedRouteQuoter、PathQuoter | `PRIVATE_KEY`；本链候选、固定预估与路径报价 |
| UniswapV2Adapter、UniswapV3Adapter、UniswapV4Adapter | `PRIVATE_KEY`；绑定本链主入口及官方协议依赖 |
| MarketLens、PoolClassifier、TokenPriceLens | `PRIVATE_KEY`；价格合约的共用依赖；发行平台 sources 为空，不部署 Robinhood Reader |
| TaxSimulator | `PRIVATE_KEY`；固定路线与转账模拟，预览包含可由其管理员取回的 0.001 ETH 储备 |

V4 绑定官方 Universal Router **2.1.2** `0x23617e59a5925b2a4bf75d73ff6711cd0b29de85`，匹配现有 `minHopPriceX36[]` ABI。不得只按 Router 名称替换版本；依赖需核验代码与模拟结果。

主入口初始费率 80 bps，收费地址沿用 `0x8f12d7c9f691b242a00d47ea4d9cdef4b83d2f88`，本链收费币为 WETH（含原生 ETH）和 USDC。沿用主路线一次收费、双收费币端点豁免、无收费币路线免收、向下取整及余款原币退款。前端不维护或额外请求收费配置。

Ethereum 暂无注册内盘来源，选币直接进入普通新模式，不调用内盘分类 RPC。统一市价仍由 TokenPriceLens 计算，使用 ETH/USD Chainlink 锚点和已发现池；空来源的普通分类与 MarketLens 的 NotMatched 结果一致。以后新增本链内盘只扩充配置和 Reader，不改公共 UI。

## 验证与部署工具

- `validate:swap:ethereum:sources`：实际 Worker 引擎、三协议来源、light/full、缓存与请求次数。协议超时保留报告并以非零状态退出。
- `node ca/swap/ethereum/scripts/validate.mjs --compare-v3`：对比当前 V3 地址查询与旧币种集合查询的耗时和池身份集合，核对索引是否出现未配置费率；仅验证工具追加这项检查，报价不增加请求。
- `validate:swap:ethereum:contracts`：主网状态下 state override 验证 V2/V3/V4、EI/EO、混合路线、中途收费、退款及 Gas 估算。传入 `--deployed` 时调用清单内真实合约，仅模拟测试账户资金和授权，不覆盖合约代码或配置。
- `validate:swap:ethereum:frontend`：真实模式工厂与 Worker 引擎，经候选、路径、固定重报、市价、动态税、路径基础税到提交载荷；`validate:swap:ethereum:frontend:deployed` 使用已部署合约与实际前端映射。
- `preview:swap:ethereum:deploy`：程序内部加载 `ca/.env`，不展示配置值、不签名、不广播。读取七链 nonce、余额、依赖代码，核对冻结主入口 initcode 与地址，逐合约估算 Gas，写入 `.tmp/ethereum-subgraph/deployment-preview.json`。Gas 上限按估算的 120%，价格上限按本次 gasPrice 的两倍；预览不授权转账。
- `deploy:swap:ethereum --preview-hash <hash>` 只读预检；增加 `--execute` 才按已确认预览签名部署。每次签名前核验各链 nonce、目标与费用；交易哈希先写清单再广播，中断后只核验原哈希，不自动替换或补 nonce。
- `verify:swap:ethereum:deployment` 无需密钥，核验清单内交易、代码、绑定、费用配置及测税储备。`generate:swap:ethereum:frontend` 仅从完整已核验清单生成三类部署映射。
- `test:swap:ethereum:deploy` 覆盖预览绑定、签名角色、错链/nonce/费用拒绝和未知回执停止。

验证报告位于 `.tmp/ethereum-subgraph/`，只代表本次样本与链上状态；浏览器网络、子图慢查询、任意 Hook/税币仍须按实际场景检查。子图 full 可以超过首报时间，不能承诺完整报价在一秒内返回。

后续部署仍按[同址规则](production-deployment.md)：任一未部署链 nonce/pending/目标地址不符立即停止，不自动补 nonce。Ethereum、Robinhood 与 Base 的主入口均为冻结地址，其他链尚未迁移；已完成链核验回执后从待部署 nonce 比较中排除。授权管理通过现有地址注册识别为“MuskSwap交易路由合约 V4”，未迁移链配置保持原值。
