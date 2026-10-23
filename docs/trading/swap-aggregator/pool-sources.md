# 池来源、静态目录与本地对照模块

六链生产报价以[后端 v3](backend-candidate-service-plan.md)为事实源：后端采集、读深度、筛选和逐腿寻优，通过同一报价流返回胜出计划及数量。浏览器只消费结果、固定刷新及编码交易，不创建来源 Worker；子图只在后端补池。PGP 保持本地 PGPSwap V2，不请求第三方池来源。

本页说明仍被使用的共享解析器、静态池目录及显式本地/Worker 对照入口。对照工具中的 light/full、五秒来源期限和筛选预算，不是六链生产接口的时序或覆盖规则，也不是产品失败后的自动回退。

## 职责与入口

模式目录为 `src/ecosystems/evm/features/swap/modes/swap-aggregator/`，领域目录为 `src/ecosystems/evm/domains/swap-aggregator/`。

| 入口 | 当前使用范围 |
| --- | --- |
| 模式 `quote-source.ts`、`backend-quotes.ts` | 六链 v3 报价流、请求接续与结果校验；PGP 注入本地报价源 |
| 后端 `backend/candidate-service/sources.ts`、`chains.ts` | 生产来源调度与逐链能力；不要用浏览器 SourceProfile 推断启用范围 |
| 模式 `pool-sources/` 中的解析器、类型及链配置 | 后端与对照工具按实际导入复用；共享代码不代表共享运行时或缓存 |
| 模式 `pool-sources/service.ts`、`engine.ts` | 显式对照工具的 Worker 订阅、多源采集及主线程降级 |
| `ca/swap/shared/worker-comparison-source.ts` | 本地 Worker/旧候选对照入口，不注册到产品报价流程 |
| `ca/swap/shared/quote-comparison/bsc-fast-routes/` | BSC 只读 QuoteFacade 路线转换；后端生产快报与对照工具都使用 |
| 领域 `pool-catalog.ts`、`pool-catalogs/` | 前端仅按需加载 PGP 目录；其余六链文件用于离线验证 |
| 领域 `candidate-discovery.ts`、`pool-identity-cache.ts` | PGP/显式本地工具的候选读取和身份复用 |

[FastPathQuoter](fast-path-quoter.md)及 BSC 旧 QuoteFacade 在后端与完整来源并行，快报池身份直接补入同轮候选；不由浏览器另发快报。后端职责、金额复核和共享规则见[后端独立快报](backend-candidate-service-plan.md#后端独立快报与池来源)。这些模块不能按“旧代码”删除。

## 生产来源与查询范围

逐链启用表统一维护在[后端来源与共享任务](backend-candidate-service-plan.md#来源与共享任务)。Uniswap、Transit、TokenPocket、Pancake、DEX Screener、GeckoTerminal、GoPlus、Robinhood Pools、Metric、DexPaprika 按有效身份和本链适配器能力启用，不因 HTTP 接受 chainId 就全链开启。

- Metric 在 BSC/Ethereum/Robinhood 提供独立池目录与路线任务；需当前适配器及客户端能力匹配。
- DexPaprika 在后端 X Layer 启用并使用服务器凭据；没有浏览器 Worker 实现不等于后端不支持。
- Honeypot 风险检测与生产池来源分开；当前后端未将它列为实时池源。
- 来源给出的金额、calldata、spender、接收地址不能直接成为本项目交易计划；池身份按配置 Factory/Manager、完整 Key 和哈希核验。
- 子图的超时、分页或限流只影响后台补池；不加入本轮报价完成等待。具体期限、冷却及缓存见[服务运行说明](../../../backend/candidate-service/README.md#子图后台补池)。

## 逐链静态池目录

- `pool-catalogs/{pgp,xlayer,arbitrum,ethereum,base,bsc,robinhood}.json` 保存离线核验的常用币、热门币和包装币池身份，保留已发现的费率及已初始化零流动性池；不保存实时储备、价格、深度或赢家路线，也不声明全市场覆盖。
- 前端只在 PGP 准备候选时动态加载目录。其余六链文件不进入前端发布包，后端也不自动导入；离线工具可以显式读取。PGP 目录加载失败或配置指纹不匹配时沿原本地发现流程。
- PGP 完整目录命中直接批量读储备；未知币对通过真实 Factory `getPair` 合并发现与读取。目录、固定腿和身份缓存中的池按实际身份去重，实时深度及 EI/EO 数量仍由链上读取/报价决定。
- 更新命令为 `pnpm run validate:swap:pool-catalog -- --chain <链名> --write --compare --quotes`；只复核使用 `--compare-only --quotes`。修改 Factory、fee、Hook、initCodeHash 或常用/热门币后重新核验，不将离线全组合范围照搬到在线寻路。
- 工具只读公开 RPC，不签名、不读取环境文件；读取出错不覆盖正式目录。报告记录区块、范围及前后候选/EI/EO 对比，不能以单次样本承诺固定加速比例。

## 显式 Worker 对照流程

Worker 只返回池元数据，不查钱包、不执行链上报价。调用方通过 `poolSources.subscribe({chainId, tokenIn, tokenOut, marketContext, tokenDecimals, type: 'light' | 'full'}, listener)` 订阅，返回幂等取消函数；端点精度来自已有数据，不为来源补查精度。

light/full 共用采集任务，按 `afterVersion` 消费增量；任务身份不含金额。有效池先到可以先发布，full 表示本轮来源已成功、失败、跳过或截止，不代表全市场完整。单源失败不丢其他结果，取消后的结果不能覆盖新请求。对照工具随后读取候选状态并按当前金额报价；这些本地数量调度不是后端 v3 的验收替代品。

本地 V2/V3 范围由 `local-pair-scope.ts` 按端点、常用/热门币和包装币限定，不做全热门两两配对；身份由 `pool-identity.ts` 核验，`identity-snapshots.ts` 合并缺失身份与状态读取。V4/Infinity 必须核对本链 Manager、完整 PoolKey 和 PoolId；旧工具的补身份 RPC 不代表后端允许额外补查。

### Quote3 币对线索

对照 Worker 的 `quote3.ts` 将 `/pools/quote3` 路线摘要转成相邻币对线索，再按本链来源配置探测；不伪造具体池，不消费交易 calldata。当前对照 Profile 仅 BSC 启用。后端生产 TokenPocket 则按[服务端来源契约](backend-candidate-service-plan.md#来源与共享任务)处理完整候选路线，不能混用两套返回语义。反代接口见 [quote3.md](../../../backend/quote3.md)。

## 路线及预筛边界

六链生产规则统一见[连接与池筛选](backend-candidate-service-plan.md#连接与池筛选)和[公式预筛](backend-candidate-service-plan.md#公式预筛)：先限定合法币序，再按单腿比较池选项，不恢复各腿池版本的全量笛卡尔积。常用币连接段只允许本链主币/包装主币中转；固定首末腿、子母币来源/母币限制保持有效。

本地/Worker 对照仍有自己的来源预算和 `amount-route-selection.ts` 完整路线预筛。它们用于对照既有流程，不应复制成 v3 的筛选实现。共同边界是：固定腿计入交换跳数，主币包装不占池跳数；路径不重复币/池；储备、活跃 L 和美元 TVL 不混为同一单位；报价失败与确定零流动性分开；有限候选比较不承诺全市场最优。

## 缓存、失败与兼容

生产 MySQL/Redis、来源冷却、共享请求、五秒状态时效及七天历史路线以[后端存储契约](backend-candidate-service-plan.md#存储与入口)为准。前端进行中的 v3 请求接续与固定路线缓存见[报价生命周期](README.md#缓存路径与固定重报价)。

以下公共 HTTP 与本地缓存仍有独立消费者，清理时按导入核对：

- `shared/http/source-http.ts` 和 `source-transport.ts` 提供在途共享、消费者取消、HTTP 分类及冷却；有效缓存命中不续期。429 尊重 `Retry-After`，取消不记来源失败，不让一个来源冷却同域的其他来源。
- `market-source-options.ts` 为 DEX/Gecko 池列表及 K 线提供直连/反代选择。优先直连，网络/响应传输失败或两秒自身超时才尝试一次反代；HTTP 错误、取消和解析失败不触发代理切换。直连失败且反代成功后按来源记忆五分钟，不主动地区探测。反代契约见[后端说明](../../../backend/README.md#dex--gecko-反代契约)。
- 公共 DEX/Gecko 客户端最多一次 429 恢复请求，等待须在剩余期限内；独立来源/通道冷却，最后消费者离开后取消等待。Worker、K 线和服务端分别有运行时缓存，不能把共享源码当作跨线程/跨进程共享内存。
- GoPlus/Honeypot 的前端风险服务与显式 Worker 通过 bridge 复用各自允许时效内的数据；生产 v3 不靠浏览器风险缓存找池。
- 本地 `pool-identity-cache.ts` 的 IndexedDB store 只保留已核验池身份，不持久化储备、L、价格或赢家；读取时重验配置指纹和池哈希。缓存不能阻止新池正常进入发现范围，也不能代替当前状态读取。
- 对照 Worker 创建失败、握手超时或运行错误时懒加载同一主线程引擎，不循环重建。兼容基线为 Chrome/WebView 80+、Safari/WKWebView 14+，详见[兼容规范](../../development/compatibility.md)；这不是六链生产报价的降级分支。

## 验证与诊断

生产验收使用[验证约定](validation.md#工具入口)中的 v3 HTTP/浏览器流程，分别记录后端 RPC、前端固定刷新与辅助 RPC。不能拿 Worker light/full 对照耗时替代生产首报或完整报价耗时。

`scripts/dev/audit-pool-sources.mjs --worker` 用临时浏览器运行真实对照 Worker；`--fallback` 检查主线程降级，`--quote` 增加本地候选/EI/EO，`--market` 加入识别/固定腿，`--flow` 运行对应模式工厂。使用前核对脚本当前入口和配置，不自动改变生产来源、Gas 或期限。测试结束关闭临时服务，不读取钱包或 RPC 节点配置文件。

来源解析/429、订阅取消、身份哈希、静态目录及实际 v3 请求接续各由对应测试覆盖；旧引擎和对照夹具不能作为当前 v3 端到端验收。来源区域可达性、长期限流与真实旧设备仍需按目标环境验证。
