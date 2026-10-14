# Base 新交易模式

Base（8453）的 11 个合约已部署、回读核验并通过已部署合约的本地只读联调。正式地址来自[部署清单](../../../ca/swap/base/deployments/base-production-v1.json)，`chain-support.ts` 已启用 Base；普通交易使用新聚合模式，Worker、子图、市价、测税和授权识别均已接入。静态前端尚未发布。

## 链级配置

- 领域配置：`domains/swap-aggregator/config/base.ts`；模式发现与 Worker：`features/swap/modes/swap-aggregator/config/base.ts`。复用现有 ETH/WETH/USDC/EURC 常用币表，最多四跳，不另建代币名单。
- Uniswap V3 费率为 `100/200/300/400/500/3000/10000`，均已通过 Base Factory 的 tickSpacing 查询核对。V2 按 0.3% 处理；V4 常用币连接采用无 Hook 通用模板，特殊池由来源完整身份补充。
- Worker 使用三个子图协议及 Honeypot GetPairs。V2/V3 对既定币对计算池地址后使用 `id_in` 批量查询，普通端点关联池仍在同一个协议请求中获取；不减少币对范围。其他链只有显式配置该查询方式才使用。
- `light/full` 共用来源任务；本地候选独立启动，复用当前取消、缓存、失败隔离和固定路线重报机制。公共 UI、金额与税率接口不新增 Base 分支。
- 无本链发行平台 Reader，选币直接进入普通模式，不发内盘分类 RPC。统一市价采用 Base ETH/USD Chainlink 锚点及当前候选池。

**来源限制：**后端 Base V4 已切换至 `Gqm2b5J85n1bhCyDMpGbtbVn4935EvvdyHdHrx3dibyj`，PoolManager、字段及抽样 PoolId 已核对；通用 V4 常用连接池缓存见[后端契约](../../../backend/README.md#graph-常用连接池缓存)。前端已接入，每协议仍一次请求，不减少币对或 Hook 范围。缓存命中能减少上游筛选，但首次冷查询仍可能超过 5 秒来源期限。耗时集中在 Graph 上游，不是链上 Gas 问题。

来源失败不阻塞本地首报，但可能缺少特殊 Hook 池，不能宣称完整池覆盖已通过。等价筛选改写、liquidity 排序和三组并行查询没有稳定收益；`whitelistPools` 会漏池，不用于替代完整发现。链上 V4 报价和执行模拟通过，不等于该外部索引冷查询可用性通过。

## 合约与部署

复用现有 Solidity 和统一 ABI。Ethereum/Base 的预览、部署、生成地址与本地 VM 夹具集中于 `ca/swap/shared/`，Base 仅提供 `ca/swap/base/scripts/deployment.mjs` 的链参数。

| 合约 | 部署角色及用途 |
| --- | --- |
| SwapExecutor | `CA_PRIVATE_KEY`，冻结 nonce 0、地址 `0x650942A36cB611a50a8d518af301bb5220fFFAbc` |
| CandidatePools、FixedRouteQuoter、PathQuoter | `PRIVATE_KEY`，候选、固定数量与路径报价 |
| UniswapV2Adapter、UniswapV3Adapter、UniswapV4Adapter | `PRIVATE_KEY`，绑定 Base 主入口及官方协议 |
| MarketLens、PoolClassifier、TokenPriceLens | `PRIVATE_KEY`，统一辅助依赖，发行来源为空 |
| TaxSimulator | `PRIVATE_KEY`，部署预览包含 0.001 ETH 可回收测税储备 |

V4 Universal Router 使用 **2.1.2** `0xd6145b2d3f379919e8cdeda7b97e37c4b2ca9c40`，匹配现有适配器 ABI。协议地址依据 [V2 部署](https://developers.uniswap.org/docs/protocols/v2/deployments)、[V3 Base 部署](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-base-deployments)、[V4 部署](https://developers.uniswap.org/docs/protocols/v4/deployments) 和 [Universal Router Base 清单](https://github.com/Uniswap/universal-router/blob/main/deploy-addresses/base.json)，并通过链上代码及调用核验。

初始费率 80 bps、收费地址与现有模式一致，收费币为 WETH（含原生 ETH）和 USDC；一次收费、双收费币端点豁免、向下取整和退款沿用共用实现。Base 部署预算包括 L2 执行费及 GasPriceOracle 返回的 L1/Operator 费用，不只计算 `gas × gasPrice`。

## 工具与验证边界

- `validate:swap:base:sources`：真实 Worker 的 light/full、三协议来源、请求数和缓存；协议缺失或超时以非零状态退出，不掩盖部分覆盖。
- `validate:swap:base:frontend`：Base 主网状态下 state override 验证实际模式、候选身份/深度、三协议 EI/EO、授权、退款、市价、动态税、路径税与真实交易 Gas 估算，不签名广播。
- `test:swap:base:deploy`：同址、角色、错链和费用越界拒绝测试；共享部署逻辑同时运行 Ethereum 部署回归。
- `preview:swap:base:deploy`：只读预览，程序使用 `ca/.env`，检查全链 nonce、冻结实现、本链余额、依赖代码与费用，输出 `.tmp/base-swap/deployment-preview.json`。
- `deploy:swap:base --preview-hash <hash>`：只读预检；确认具体费用后增加 `--execute` 才执行。按[同址部署规则](production-deployment.md)中断恢复，不自动补 nonce。
- `verify:swap:base:deployment`：核对部署回执、代码、绑定、收费配置与储备。只有完整清单通过后才能运行 `generate:swap:base:frontend` 生成地址映射。
- `validate:swap:base:frontend:deployed`：使用生成的正式地址，仅覆盖测试账户余额和授权，不覆盖已部署合约代码或配置；核对普通模式、V2/V3/V4 EI/EO、缓存重报、市价、测税、提交数据及 Gas 估算。授权名称为“MuskSwap交易路由合约 V4”。

部署与只读验证使用 Base 官方 RPC；PublicNode 对部分回执查询返回历史查询权限错误，不据此重发已广播交易。部署恢复必须按清单中的交易哈希核验。

本地报告在 `.tmp/base-swap/`，只证明样本及当次链上状态；只读执行模拟不等于真实用户钱包交易已验收。静态前端发布单独执行。
