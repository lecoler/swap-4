# Arbitrum 新交易模式

Arbitrum One（42161）已启用新模式，Uniswap V2/V3/V4 的 EI/EO、市价、测税和交易 Gas 模拟已有验证。首批 11 个合约见[基础清单](../../../ca/swap/arbitrum/deployments/arbitrum-production-v1.json)；FastPathQuoter、LayeredPathQuoter 的后续部署以当前映射及核验清单为准。前端消费 v3 胜出报价，静态站点版本单独核验。

## 范围与入口

- Uniswap V2/V3/V4、完整 EI/EO、最多四跳；沿用通用子母币、预询价、固定路线缓存、市价、账户动态税及路径基础税。
- 领域参数：`src/ecosystems/evm/domains/swap-aggregator/config/arbitrum.ts`；共享发现/对照 Profile：`features/swap/modes/swap-aggregator/config/arbitrum.ts`。复用既有 ETH/WETH/USDC/USD₮0/DAI 常用币配置。
- V3 费率为 100/500/3000/10000；V4 无 Hook 通用模板只用于常用币连接，其余池由来源身份补齐。池身份与深度在一次候选调用中读取。
- 实时来源按[服务端逐链表](backend-candidate-service-plan.md#其他-evm-链的来源复用边界)装配；子图仅后台补池，V2/V3 常用连接的 `id_in` 和普通端点关联范围保留。浏览器不启动 Worker 或子图请求。
- 无本链发行平台 Reader，选币使用普通分类，不额外发送内盘识别 RPC。统一市价沿既有 Arbitrum ETH/USD Chainlink 地址，使用当前候选池估值。

V4 子图可提供完整 PoolKey，但冷查询存在超时；后台任务按既有期限与冷却处理，不阻塞当前报价。FastPathQuoter 与实时完整寻优并行，不能因后台子图完成与否推断当前池覆盖。性能比较保留实际常用币集合，不以缩减范围证明提速。

## 部署

链参数与工具位于 `ca/swap/arbitrum/`，复用 `ca/swap/shared/` 部署和验证实现，无新增专属 Solidity 分支。

| 合约 | 钱包及用途 |
| --- | --- |
| SwapExecutor | CA_PRIVATE_KEY，nonce 0，同址 `0x650942A36cB611a50a8d518af301bb5220fFFAbc` |
| CandidatePools、FixedRouteQuoter、PathQuoter | PRIVATE_KEY，候选/固定路线/路径报价 |
| UniswapV2Adapter、UniswapV3Adapter、UniswapV4Adapter | PRIVATE_KEY，绑定本链主入口和官方协议 |
| MarketLens、PoolClassifier、TokenPriceLens | PRIVATE_KEY，统一辅助能力，发行来源为空 |
| TaxSimulator | PRIVATE_KEY，含 0.001 ETH 可由管理员取回的储备 |

初始 80 bps、收费地址及单次收费/免收规则沿用现有主入口；收费币为 WETH（含 ETH）和 USDC。授权名称为“MuskSwap交易路由合约 V4”。Nonce 不符合冻结记录时停止，不自动补交易。

地址依据 [Uniswap V2](https://developers.uniswap.org/docs/protocols/v2/deployments)、[V3 Arbitrum](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments)、[V4](https://developers.uniswap.org/docs/protocols/v4/deployments) 和 [Universal Router 清单](https://github.com/Uniswap/universal-router/blob/main/deploy-addresses/arbitrum.json)核对。使用 Universal Router 2.1.2；依赖代码、创建数据和冻结主入口哈希由部署预览检查。

Arbitrum `eth_estimateGas` 已包含以 L2 Gas 表示的 L1 数据费用，不叠加 Base 的费用读取。费用与余额以执行前预览为准。

## 验证与维护

- `validate:swap:arbitrum:sources`：真实 Worker 引擎的子图覆盖、耗时和缓存；缺少协议时非零退出。
- `validate:swap:arbitrum:frontend`：本地夹具、链上候选、三协议 EI/EO、冷币报价、缓存重报、市价、测税、授权及交易 Gas；不签名或广播。
- `test:swap:arbitrum:deploy`：统一地址、角色分离、ABI、错链、nonce 和费用越界保护。
- `preview:swap:arbitrum:deploy`：程序加载 `ca/.env`，只读检查全链 nonce、余额、协议依赖和费用。
- `deploy:swap:arbitrum --preview-hash <hash>` 只读预检；确认预览后加 `--execute` 才广播。`verify:swap:arbitrum:deployment` 回读核验，`generate:swap:arbitrum:frontend` 从已核验清单生成地址。
- `chain-support.ts` 已启用 42161，授权检测使用同址主入口和统一名称。`validate:swap:arbitrum:frontend:deployed` 不覆盖已部署合约代码/存储，只模拟测试账户资金及授权。旧 RouteFi 仅保留历史交易、授权与其他既有消费者，新报价不再使用；前端发布单独执行。

部署预览和验证报告位于 `.tmp/arbitrum-swap/`，属于当次证据，不代表所有代币或线上前端已验收。Base/Arbitrum 共用 `ca/swap/shared/test/ordinary-frontend-chain.test.ts`，链级样本和 WETH 存储槽在 `ordinary-fixtures.ts`；每次运行都核对覆盖后的实际余额及授权。
