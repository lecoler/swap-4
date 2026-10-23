# Metric 三链接入

## 范围与状态

在 BSC（56）、Ethereum（1）、Robinhood（4663）使用独立 `MetricAdapter`，将官方池目录与候选路线接入后端 v3 的来源、候选与报价流程。三链适配器已部署核验，后端已发布；前端配置已接入，静态站点版本按实际部署单独核验。三链主入口与授权地址、现有收费币和收费规则不变；公共 UI、PGP 及其他链保持现状。

| 链 | MetricAdapter | 部署记录 |
| --- | --- | --- |
| BSC | `0x4Be709EBe00aBbb08Aab423D6F7d1e20668C6F0b` | [记录](../../../ca/swap/bsc/deployments/bsc-metric-v1.json) |
| Ethereum | `0x394CD0f51F9E4351bADE4fF023E003F930195938` | [记录](../../../ca/swap/ethereum/deployments/ethereum-metric-v1.json) |
| Robinhood | `0x2363f842B7274e8261eaCCB8470C2bAB3dbc88ad` | [记录](../../../ca/swap/robinhood/deployments/robinhood-metric-v1.json) |

运行配置唯一入口是 `deployments/metric-adapters.json`。主入口保持 `0x650942A36cB611a50a8d518af301bb5220fFFAbc`，部署与启用不写入收费配置。

Metric 是独立的 PriceProvider / bins 协议，不属于 Uniswap V2/V3/V4。沿用现有 ABI 中的自定义段 `Protocol.Internal = 3` 调度适配器；这仅是合约段类型，不把普通 Metric 代币标记为内盘。每段一个 Metric 池，由现有 FixedRouteQuoter / LayeredPathQuoter 与其他协议组合，无需为新增枚举值替换现有主入口或报价合约。

## 来源与候选

- `backend/candidate-service/metric.ts` 提供两个独立任务，共用 `metric` 冷却域：池目录 `GET /public/v1/evm/{chainId}/metadata`；候选路线 `POST /public/v1/evm/{chainId}/route`。公开接口无需 Key，支持链统一由 `metric.ts` 的 `METRIC_CHAINS` 配置；缓存键带 chainId，目录数据校验对应 chain 与版本，不跨链混用。
- 目录使用 `contract_version=v1&minTvlFiat=0&count=500`，按 `nextOffset` 完整读取；页缓存与进行中请求由原有 SourceDiscovery 共享。目录没有按 token 过滤参数，不发送无效过滤项。结构规则先筛出能连接端点的池，再批量读链上状态，不对全链目录无差别读深度。
- 路线按实际 EI/EO 数量、`maxRoutes=1` 请求。原生币归一为本链包装币，实际执行保留 wrap 步骤。固定首/末腿使普通段金额未知时，仅跳过该方向的金额路线 API，池目录仍可补池。
- 只提取币对、池地址、已配置工厂与连续路线；API 的数量、calldata、收款地址和授权信息不作为执行依据。池和路线都进入现有链上报价比较，不直接采用 API 数量。
- 沿用来源独立完成、5 秒上限与共享 429 冷却，不等待其他来源。分页部分成功后遇到 429 保留已返回池并进入冷却，不增加自动重试。
- `PoolState` 调用新适配器 `readPools`，批量核验官方工厂 `isPool`、池不可变币对及当前 token 库存。深度复用现有时效与数据库/Redis规则；库存不伪装成 V2 储备、V3 liquidity 或美元价格，不套用 Uniswap 公式，交由实际 Metric swap 计算。单边库存按输出方向判断可用性，不因输入侧库存为零误删可以买入的池。混合现有协议时，Metric 状态批次是独立的一次 RPC，不能声称与现有 CandidatePools 自动合为一次。

## 适配器边界

- 共享实现位于 `ca/swap/shared/adapters/MetricAdapter.sol`。三链官方 v1 工厂均为 `0x2a53833cc95548cf52c7b159110e22D3a9018f32`；各适配器绑定所在链和既有主入口。每次资金回调校验 active pool、调用状态、payload 哈希和单次回调，只有主入口能执行付款。
- Metric 的 token0/token1 不保证按地址排序。执行方向以池 `getImmutables` 的实际顺序判断；库存结果转换为候选键顺序。不得套用 Uniswap 的地址大小方向判断。
- EI/EO 使用官方 `swap(recipient,zeroForOne,int128 amountSpecified,uint128 priceLimitX64,callbackData,extensionData)`。回调按主入口预算付款，输出检查收款人真实余额增量。输入/输出不完整成交即失败，不接受 Metric 的成功部分成交作为完整报价。
- 报价通过真实池 swap + 自定义回滚携带 delta，不在嵌套合约里直接调用官方 Quoter 的受限预言机读取。官方 Quoter 只用于顶层 eth_call 对照。
- 第一版 hop 为 `(address pool,bytes extensionData)`；来源生成公共 `extensionData=0x`。要求专有授权/非空扩展参数的池须通过实际报价及执行模拟，不能伪造参数或保证任意扩展可交易。
- 多个 Metric 池按独立自定义段组合；转账税沿用段 TransferLoss。库存读取失败只影响对应池；公式不以库存比例假定价格。
- 交易模式的路线详情仅适配解码与 `Metric` 标签，继续输出原有公共 UI 接口。池图标为 `public/assets/pools/metric.webp`，按现有资产清单注册。历史路线区分 Metric 普通段与内盘固定段，非空私有 extensionData 不共享为历史路线。

## 市价与模拟辅助合约

三链新版 TokenPriceLens 已部署，字节码、构造绑定和真实部署地址的市价及测税模拟已核验，前端本地配置已启用；公网静态页面仍需发布。Metric 路径解码与 Lens 价格分支均已接入。

| 链 | TokenPriceLens | 部署记录 |
| --- | --- | --- |
| BSC | `0x861453060b8A464b828D5cd58F23a27C2B729680` | [记录](../../../ca/swap/bsc/deployments/bsc-metric-prices-v1.json) |
| Ethereum | `0xfe26faB32A1d0bE58C9fCa59020fF582fC23a711` | [记录](../../../ca/swap/ethereum/deployments/ethereum-metric-prices-v1.json) |
| Robinhood | `0xf49CcF2033dFc69B9f1D1B5a7f5C5d355ab77c79` | [记录](../../../ca/swap/robinhood/deployments/robinhood-metric-prices-v1.json) |

- `quote-price-path.ts` 按本链已登记适配器解码实际 Metric 池；候选价格桥使用市场协议 `Metric = 7`，与交易计划的自定义段 `Protocol.Internal = 3` 区分。价格继续随选中路线更新，不改变公共 UI。
- `MetricPrice.sol` 核验官方工厂登记、池实际币对及价格提供器币对，支持不可变提供器和 slot 3 的可变提供器。读取官方 `getQuote()` 的 referencePrice（整币 token1/token0 的 Q64.64 中间价）；不使用库存比，不再重复乘除 ERC-20 精度，不将买卖价差、交易手续费算进市价。最终美元值仍沿已有价格桥及美元锚换算。
- 官方价格提供器不是通用的 STATICCALL 读取接口。新版 `getTokenPrices` 通过普通 CALL 模拟读取，前端仍仅发送一次 `eth_call`、明确使用零地址作为 from（官方离线预言机读取约定），无需签名或用户资金。提供器失败、异常价或身份错误返回不可用，不能填零或沿用其他池价格；同批其他有效价格继续返回。
- 仅替换三链 TokenPriceLens；MarketLens、PoolClassifier、内盘 Reader、主入口与授权地址保持不变。编译工具按已部署 MarketLens 的 Pool ABI 构建：BSC 保留 Infinity parameters，Ethereum/Robinhood 保持旧 Pool 布局，避免破坏已有内盘详情和市价。
- `deployments/metric-prices.json` 只登记核验完成的价格辅助合约。未登记时不向旧 Lens 传入 Metric 协议值，避免一条不支持的路径影响同批其他代币。
- 现有 TaxSimulator 使用通用 ExecutionPlan，不需要新增 Metric 分支或重新部署。BSC NVDAB/USDT、Ethereum USDC/USDT、Robinhood NET/USDG 已通过原生币准备资金→Metric 双向 EI/EO 路径测税与转账税模拟；这些样本均为零额外扣减，不表示所有 Metric 池或代币永久无税。成功模拟整次回滚，不消耗测税储备。真实账户动态税仍走既有主入口 EI/EO 预检。

## 发布边界

- 非授权适配器使用 `PRIVATE_KEY` 部署，不使用 `CA_PRIVATE_KEY`。部署工具核对已确认预览、nonce、链 ID、创建与运行字节码、executor/factory 绑定，以及主入口字节码和收费配置哈希；核验后登记适配器与 revision。
- 已适配的前端在 v3 请求中带 `metric: true`。后端按链及能力复用服务实例，只有配置与能力同时满足才启用来源和适配器；旧页面未传该字段时，不返回 Metric 路线，也不使用数据库中缓存的 Metric 池。该能力标记不增加请求，避免后端先发布时旧页面无法解码新适配器。
- 本地前端配置、构建通过与公网静态站点发布是不同状态。线上启用后验证固定路线刷新；来源或个别池失败不替代实际报价结论，也不阻止其他有效池继续比较。

## 验证入口

- 市价与测税：`npm run validate:swap:metric:helpers -- --deployed`；可追加 `--chains=56` 等链列表。核对实际部署市价字节码，并调用三链真实市价与测税合约；只读、不广播。不带 `--deployed` 时市价使用候选代码覆盖，报告分开保存。复用已编译的 FixedRouteQuoter/SwapExecutor ABI，不能用旧报告替代本次执行。
- 市价部署预览：`npm run deploy:swap:metric:prices`；仅由程序加载既有部署环境，使用 PRIVATE_KEY，不转储环境内容。确认后同入口追加 `-- --execute --preview-hash <已确认摘要>`，核验后写入三链价格部署配置。`-- --verify` 复核记录；不更新适配器、收费币或测税储备。

- 合约单测：`node --test ca/swap/bsc/test/metric.test.mjs`。
- 后端行为：在 `backend/candidate-service` 执行 `node --import tsx --test test/metric.test.ts test/pool-state.test.ts test/uniswap.test.ts test/connection-scope.test.ts test/history.test.ts`。
- API 只读：根目录 `node --import ./backend/candidate-service/node_modules/tsx/dist/loader.mjs backend/candidate-service/validate-metric.ts`。
- 真实池只读：先执行 API 验证，再 `node --import ./backend/candidate-service/node_modules/tsx/dist/loader.mjs ca/swap/shared/validate-metric.mjs`。支持 `--chains=56,1,4663`；单链可用 `--pool=<目录中的池地址>` 选择池并保存独立结果。加 `--deployed` 核验真实部署字节码并使用实际适配器，结果与本地模拟报告分开保存。收费边界读取现有主入口配置，不加载环境变量文件、不使用钱包密钥、不广播交易。
- 公网报价流：在后端目录执行 `node dist/verify-service.mjs --public --metric --chain=<chainId> --input-token=<地址> --tokens=<地址> --input-decimals=<精度> --decimals=<精度> --amount=<最小单位整数> --report=<报告路径>`。两方向使用相同整数，EI 按输入币精度、EO 按输出币精度计量；区分来源完成与候选报价完成，不把部分来源失败写成全部报价通过。
- 部署预览：`node --env-file=ca/.env --import ./backend/candidate-service/node_modules/tsx/dist/loader.mjs ca/swap/shared/deploy-metric.mjs`。确认后使用同入口加 `--execute --preview-hash <已确认摘要>`；`--verify` 可复核已记录部署。环境文件只由程序加载，预览不广播交易。

三链公开 API 已返回可解析的目录与双向 EI/EO 路线。BSC NVDAB/USDT、Robinhood NET/USDG、Ethereum USDC/USDT（`0xaef2ad7abb651945e6d24276715f25bded0ad41e`）的报价与官方 Quoter 同区块数量一致，已通过现有主入口买卖和 LayeredPathQuoter 验证；BSC 另通过 Pancake V2→Metric 混合路线。测试读取并复核现有收费配置，没有修改收费币或收费规则。

Ethereum WETH/USDC 样本出现 `PriceProviderFailed`，官方 Quoter 同时失败，不能凭 API 路线判定可成交。该失败不视为已验证成功，相关池仍须实际链上报价通过才能成为赢家。上游路线若不满足现有中转币规则，不直接采用，但池信息仍进入候选流程。

已部署适配器通过三链双向 EI/EO、现有主入口执行模拟及 BSC 混合路线验证。这些只读结果不代表已广播实盘成交或覆盖任意扩展池。API 与 RPC 耗时受网络影响，测量报告保留在验证脚本输出，不作为固定性能承诺。

官方依据：[直接池交换](https://docs.metric.xyz/reference/smart-contracts/swapping-directly-via-pool)、[池目录](https://docs.metric.xyz/reference/api/metadata)、[候选路线](https://docs.metric.xyz/reference/api/find-best-route)、[部署地址](https://docs.metric.xyz/reference/supported-chains-and-deployments)。
