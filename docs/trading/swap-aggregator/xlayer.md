# X Layer 新交易模式

X Layer（196）已启用新模式。首批 14 个合约见[基础清单](../../../ca/swap/xlayer/deployments/xlayer-production-v1.json)，后续快报及逐腿报价合约以当前部署映射和核验清单为准。前端消费后端 v3 胜出报价，旧 RouteFi 仅保留实际仍在用的兼容消费者；静态站点版本单独核验。

## 协议与前端

- Uniswap V2/V3/V4、PotatoSwap V2、DYORSwap V2、QuickSwap Algebra V1，全部支持 EI/EO；保留四跳、通用子母币、缓存重报价、统一市价与测税。
- 配置入口：`domains/swap-aggregator/config/xlayer.ts`、`features/swap/modes/swap-aggregator/config/xlayer.ts`；沿用 OKB/WOKB/USDT/USDT0 常用币。按真实 Factory/Manager 绑定适配器。
- Potato V2 费率 25 bps，Uni/DYOR V2 为 30 bps。Uni V3 使用 100/500/3000/10000。Algebra 通过独立 PoolDeployer、无 fee 的盐计算池地址，按 `globalState` 读取价格及动态 fee，通过 `poolByPair` 核验池身份，使用 Algebra 回调及官方 Quoter。
- 实时来源为 Uniswap Quote、GeckoTerminal 和已部署的 DexPaprika；认证与启用条件见[服务端来源表](backend-candidate-service-plan.md#其他-evm-链的来源复用边界)。DEX Screener、GoPlus、Transit/TokenPocket 暂不启动，不用浏览器 Worker 的旧配置推断服务端能力。
- 后端 FastPathQuoter 支持本链已配置平台，与完整寻优并行；V4 通用模板只补常用币连接，额外池使用可核验身份。DexPaprika 返回的 V2/V3/Algebra 地址由现有工厂配置校验并批量读深度，不逐池补查详情。当前没有已验证的 X Layer 子图配置。
- 无本链发行平台 Reader，普通分类不增加内盘识别请求。市价使用现有 OKB/USD Chainlink，PriceLens 扩展 Algebra 价格读取。

## 部署约束

| 合约 | 部署与用途 |
| --- | --- |
| SwapExecutor | CA_PRIVATE_KEY，nonce 0，同址 `0x650942A36cB611a50a8d518af301bb5220fFFAbc`，冻结字节码一致 |
| CandidatePools、FixedRouteQuoter、PathQuoter | PRIVATE_KEY，候选身份/深度、固定路线和路径报价 |
| UniswapV2Adapter、UniswapV3Adapter、UniswapV4Adapter | PRIVATE_KEY，绑定本链协议 |
| PotatoV2Adapter、DyorV2Adapter、AlgebraV1Adapter | PRIVATE_KEY，保留原有平台能力 |
| MarketLens、PoolClassifier、TokenPriceLens | PRIVATE_KEY，统一辅助能力 |
| TaxSimulator | PRIVATE_KEY，0.001 OKB 可取回测税储备 |

80 bps、默认收费地址和单次收费/免收规则沿用现有主入口；收费币为 WOKB（含 OKB）和 USDT。授权名称统一为“MuskSwap交易路由合约 V4”。Nonce 不一致时停止，不自动补交易。正式地址由已核验部署清单生成。

协议地址依据 [Uniswap 部署说明](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-xlayer-deployments)、[V4 部署表](https://developers.uniswap.org/docs/protocols/v4/deployments)、[QuickSwap 地址](https://docs.quickswap.exchange/overview/contracts-and-addresses)及现有 X Layer 配置；V2 init hash、Algebra PoolDeployer/hash 已通过真实池 CREATE2 和链上读取核验。

## 验证和维护

- `compile:swap:xlayer`：共享源码与 X Layer 扩展编译；不修改其他链已部署字节码。
- `validate:swap:xlayer:adapters`：本地状态覆盖，核验全部协议 EI/EO、Algebra 多跳/卖出、混合路线、收费、身份深度及市价。
- `validate:swap:xlayer:frontend`、`validate:swap:xlayer:sources`：保留本地候选/Worker、协议及辅助能力对照，不代表生产 v3 来源验收。测试专用 RPC 限频不参与业务报价配置。
- 当前 v3 多链及浏览器验收见[验证约定](validation.md)；DexPaprika 只读来源工具见[后端入口](../../../backend/candidate-service/README.md)，支持单独选择 X Layer/DexPaprika，不加载数据库或调用链上 RPC。
- `test:swap:xlayer:deploy`：同址、ABI、部署钱包角色、nonce 和预算保护。
- `preview:swap:xlayer:deploy` 只读生成费用及地址预览；`deploy:swap:xlayer --preview-hash <hash>` 只读预检，加 `--execute` 才广播。
- `verify:swap:xlayer:deployment` 回读交易回执、运行时代码和绑定；`generate:swap:xlayer:frontend` 仅接受完整已核验清单。已启用 196；`validate:swap:xlayer:frontend:deployed`，不覆盖已部署合约代码或存储；`validate:swap:xlayer:adapters --deployed` 额外验证各平台及 Algebra 混合/多跳段。

部署工具为公共 RPC 限制请求间隔，避免预检集中读取触发 429。联调证据不能代表所有代币均可交易，也不能替代前端实际发布状态。
