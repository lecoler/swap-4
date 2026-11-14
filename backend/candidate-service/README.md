# v3 流式报价服务

后端 v3 已部署至 `api.muskswap.ai`，支持 BSC、Ethereum、Base、Arbitrum、X Layer、Robinhood。PGP 保持本地 V2。报价入口为 `POST /v3/quote`，页面地址配置为 `GET /quote/config`；v2 及健康检查接口已移除。职责和筛选规则见[开发文档](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md)，不替换当前 backend/transit 服务。静态站点版本与后端发布分别核验。

适配器运行时地址集中于 `adapter-addresses.json`，由 `adapter-config.ts` 校验并供主进程、计算线程和配置接口共用；普通协议、Metric 和内盘固定腿一起映射。接口不读取私密运行配置。兼容范围、前端一次加载与后端先行发布规则见[页面适配器配置](../../docs/trading/swap-aggregator/frontend-config.md#页面适配器配置)。部署包仍为编译产物，地址表随构建打入，不上传业务源码或 `.env`。

[首报与共享调度](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md)的后端及 Nginx 已部署并复验，包括已知池首报、共享发现、两个路线计算线程和一个准备线程、流式背压、[每 IP 10 次/秒与来源限制](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md#v3-ip-限流与请求来源限制)，已取消 v2 全局 32 并发。CDN 真实 IP 的信任范围见[服务器说明](server.md#https-与续签)。前端静态产物单独交付，后端上线不代表站点已更新。

需要 Node.js ≥22、MySQL 8.0.37、Redis。先在专用数据库执行 schema.sql，再通过进程环境注入配置；不要打印配置或连接串。

schema.sql 是首次空库建表脚本：`candidate_pools` 保存长期身份，`candidate_pool_states` 保存最近成功深度及原始观测时间。不会自动迁移此前草稿的单表结构。Redis 存热点副本和短期候选；深度过期时间与 Redis 存留时间分开，完整规则见开发文档“存储与入口”。

应用与 MySQL/Redis 分别位于两台服务器，通过内网连接，均已部署。主机、HTTPS、运行版本与验证范围见[服务器说明](server.md)；不要执行面向旧服务器的部署脚本。子图后台补池不进入本轮 stream 等待；职责与边界统一见开发文档。

| 变量 | 用途 |
| --- | --- |
| CANDIDATE_MYSQL_URL | MySQL 连接串，仅后端使用 |
| CANDIDATE_REDIS_URL | Redis 连接串，仅后端使用 |
| CANDIDATE_MYSQL_CA | MySQL 服务端 CA 文件，部署时自动安装并启用 TLS 校验 |
| GRAPH_API_KEYS | 复用服务端 Graph Key 管理，禁止进入前端或日志 |
| CANDIDATE_RPC_<chainId> | 启用链的 HTTP(S) RPC，多个用英文逗号分隔；支持 1、56、8453、42161、4663、196，不支持 PGP |
| CANDIDATE_UNISWAP_API_KEY | 可选，服务端 Uniswap Quote 认证；未配置不请求此来源，不进入前端、日志或报告 |
| CANDIDATE_DEXPAPRIKA_API_KEY | 可选，DexPaprika X Layer 池来源认证；未配置不请求，只放服务端 |
| CANDIDATE_HOST / CANDIDATE_PORT | 默认本机 127.0.0.1:18066，未对外发布 |

本目录运行 `npm ci`、`npm run check`、`npm test`；测试自动构建主程序、计算线程及只读报价运行时，单独构建使用 `npm run build`。启动用 `npm start`，由进程管理器注入环境。产物 `dist/server.mjs`、`dist/compute-worker.mjs` 与 `dist/quote-probe.json` 必须一同部署；不上传本机环境文件。数据库连接失败仅输出分类。

接口为 `POST /v3/quote`，前端通过 `candidateService.quoteEndpoint` 接入。请求沿用候选请求结构；响应通过 `quote-wire.ts` 编解码，仅返回胜出 plan 和报价。

后端按真实金额选路、执行本轮单腿探测，逐次返回胜出 plan；前端继续固定路线刷新及交易编码。新接口与 Nginx 已部署，未保留公网候选兼容入口。只读探测通过 RPC `stateOverride` 运行，不广播合约部署；节点须支持此能力。字段、未知结果边界及接入方式统一见[流式报价设计](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#后端流式寻优与前端固定路线刷新)。

批次分割、有限故障恢复、分类日志及地址校验已部署；实现边界见[报价分批与故障恢复](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#报价分批与故障恢复)。不修改来源发现、池/路径筛选或统一 5 秒缓存。

报价 memo 的区块标记与 RPC 区块号不能混用：Arbitrum 系链（包括 Robinhood）的 `block.number` 是祖先链高度。`LegProbeQuoter` 同次模拟通过 ArbSys 返回本链高度用于后续 `eth_call`，memo 内仍保留原有 `block.number` 校验；其他 EVM 无 ArbSys 时沿用 `block.number`。这不增加 RPC，也不修改已部署主入口。若把 memo 高度直接当 RPC block tag，跨批报价会回滚 `InvalidRequest`。

[Metric 三链接入](../../docs/trading/swap-aggregator/metric.md)包含独立适配器、官方池目录和路线源。支持该适配器的客户端传 `metric: true`；未传时不启用 Metric，包含已缓存池的过滤，保证前后端可分步发布。

Uniswap 双输出来源和六链服务端来源适配已发布。服务端来源按 `chains.ts` 的实测能力表独立配置；不直接继承浏览器省略的来源。V2/V3 地址与 V4 PoolId 本地核验，完整路线和池图分别进入既有流程；GoPlus 地址提示在同次批量调用读取身份及深度。源失败独立冷却，不追加补查请求。

第三方成功缓存、跨服务实例合并、GoPlus 业务错误、连续 429 退避及 Pancake 前台/后台期限统一见[第三方发现与调度](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md#第三方发现与刷新)。缓存保持 5 秒；晚到结果不续期旧深度，不改变池和候选筛选规则。诊断使用请求键哈希及固定分类，不记录 URL、响应正文或凭据。

RPC 节点隔离、后台恢复与 Redis 状态规则见[RPC 均衡与故障接续](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#rpc-均衡与故障接续)。在服务器应用目录运行 `node dist/verify-service.mjs --rpc-health` 可只读查看已配置节点的持久隔离记录；仅输出链、序号和状态字段，不请求 RPC、不修改隔离状态、不显示节点 URL。记录缺失不等于该节点已通过探测，当前运行状态结合分类日志核对。

DexPaprika 的 X Layer 池来源已部署启用，服务器认证查询和公网 EI/EO 报价已通过核验。接口、身份和分页边界见[来源规则](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#dexpaprika-x-layer-池来源)。只读工具 `test/sources.live.test.ts` 支持 `CANDIDATE_LIVE=1`、`CANDIDATE_CHAIN=196`、`CANDIDATE_SOURCE=dexpaprika` 和 `CANDIDATE_TOKEN`，由进程加载认证项；输出 HTTP 次数、来源耗时及本地身份通过数量，不加载数据库、不调用链上 RPC。`CANDIDATE_REPORT` 可指定 `.tmp` 内尚不存在的报告路径。

`fast-quote.ts` 提供后端独立快报：BSC 复用旧 QuoteFacade 的路线发现并按当前合约重报，其余五链使用 FastPathQuoter。快报和完整寻优并行，返回路线中的池直接补入本轮候选和目录缓存；不等待前端下一次 `knownPools`。去重、固定边界、子母币和深度时效见[快报规则](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#后端独立快报与池来源)。前端仍只有同一条 v3 流，PGP 不变。

有效 v3 请求按进程内 `streamId` 和 `requestId` 关联。首个有效 `quote` 写入服务端响应流后记录 `QUOTE_FIRST_SENT.firstQuoteMs`，从进入报价处理器开始计时。`history` 提示不计首报。每条流只记录一次 `QUOTE_STREAM_FINISHED`，包含结束原因（COMPLETED、CLIENT_CLOSED 或 STREAM_ERROR）、总耗时、首报耗时及 `hasQuote`。未发首报时首报耗时为 null，正常 end 另有来源和评估完成标志。浏览器实际出数用 UI 计时核验。回滚诊断记录四字节选择器及本地 ABI 错误名或固定分类，可识别标准 Panic 码和部分已知原因。请求 ID 除常用哈希和 UUID 外以摘要关联，回滚参数与原始错误文本不写日志。

## 子图后台补池

`subgraph-background.ts` 复用前端的按链查询/解析和 `backend/proxy/subgraphs.conf` 公开 ID 表；`subgraph-config.ts` 复用服务端 Key 切换及冷却。只补本地可核验的池身份，不补查缺失 PoolKey、不读链上深度、不调用 PathQuoter。

实时请求只触发独立任务，不 await、不加入来源完成计数、不推送本轮候选。缓存和数据库收到身份后，后续请求/刷新复用；旧深度的观测时间不变。后台最多 2 个在途任务、256 个待执行任务，单任务 10 秒；相同链/子图/查询范围在途复用，成功刷新间隔沿用统一 5 秒配置，失败至少冷却 30 秒并尊重 Retry-After。队列满只跳过此次后台触发，后续请求仍可再触发。金额、用户和 EI/EO 不参与后台身份；切币不取消共享任务，服务关闭时统一取消并等待。

## 安装与发布

发布动态地址后执行 `node dist/verify-service.mjs --quote-config`；本机或服务器加 `--public` 检查 CDN 入口。该模式只读取公开地址配置和 `no-store` 响应，不访问私密配置、数据库或链上 RPC。

先运行 `node backend/candidate-service/deploy/deploy-service.mjs --package` 本地构建；显式文件白名单打包，不读取 `.env`。

首次安装时，用户在 `backend/.env` 配置以下变量；不复制整个环境文件到服务器。已有服务器只更新代码时用 `--apply-code`，无需在本机重配这些变量：

| 本地变量 | 要求 |
| --- | --- |
| CANDIDATE_MYSQL_PASSWORD | 应用数据库用户密码，20～256 字符，不含控制字符 |
| CANDIDATE_REDIS_PASSWORD | Redis 应用用户密码，20～256 字符，不含控制字符 |
| GRAPH_API_KEYS | 已有配置可复用，多个 Key 用英文逗号分隔 |
| CANDIDATE_RPC_56 | BSC RPC URL 列表，英文逗号分隔，首批服务核验必需 |
| CANDIDATE_RPC_1 / _8453 / _42161 / _4663 / _196 | 按要启用的其他链配置；不支持 PGP |
| CANDIDATE_UNISWAP_API_KEY | Uniswap 来源认证，可选；只传至应用进程配置，不复制整个环境文件 |
| CANDIDATE_DEXPAPRIKA_API_KEY | DexPaprika 来源认证，可选；只用于 X Layer 服务端池查询 |

程序加载变量，`--check-config` 只报告是否通过；`--apply` 经 SSH 标准输入分别传给数据库/应用安装器，值不进入 argv、日志或部署包。业务账号允许应用内网地址及数据库本机访问，连接方式与权限见[服务器说明](server.md#主机与网络)；MySQL 管理员密码由数据库服务器生成并存于 root 私密配置。安装器不读取/上传本机 PEM，只供 SSH 使用。

后续只更新应用用 `--apply-code`，完整保留服务器现有运行配置、数据库账户及 CA，不加载本机环境文件。确需由本机重新生成运行配置时才用 `--apply-app`。只新增 Uniswap 认证项时，在本机配置 `CANDIDATE_UNISWAP_API_KEY` 后运行 `--sync-uniswap-key`；程序只经 SSH 标准输入同步该项、保留其余配置，随后应用启动生效。RPC 主动按最少在途任务均衡，同负载轮询；深度和报价共用节点状态，429 冷却并接续到其他节点。详细截止时间、错误分类与复用边界见开发文档的“RPC 均衡与故障接续”。

只新增 DexPaprika 认证项时使用 `--sync-dexpaprika-key`，同样保留服务器其余配置；该命令与 `--apply-code` 均须在获得部署授权后执行，不随本地验证自动运行。

数据库所有者的全权限管理账号与候选服务 `candidate` 分离；Navicat SSH 隧道、应用内网管理连接和凭据轮换入口见[服务器说明](server.md#数据库管理账号)。换密使用独立维护工具，无需重新构建或发布业务代码；管理账号凭据不写入候选服务运行配置。

`--apply` 固定 MySQL 8.0.37（官方归档及签名核验），Redis 使用官方签名维护包；具体版本与安全维护边界见[服务器说明](server.md#主机与网络)。MySQL 缓冲池 3GB、最多 64 连接；Redis 上限 1536MB，LRU 淘汰、不持久化，池目录由 MySQL 持久保存。专用防火墙规则只保护 3306/6379，仅允许本机及应用服务器，不更改 SSH。MySQL 连接强制 TLS，Redis 使用仅限 `candidate:*` 的 ACL 用户。

Redis 独立维护使用 [prepare-redis.sh](deploy/prepare-redis.sh)，与 [redis-stable.list](deploy/redis-stable.list)、[redis-stable.pref](deploy/redis-stable.pref) 一同置于数据库服务器的维护目录。先 `bash prepare-redis.sh --download` 核验签名来源并下载固定版本，检查隔离实例兼容性和回滚备份后再 `--install`；安装器限制软件包变更为 `redis-server`、`redis-tools`，不升级 MySQL，也不自动重启自定义服务。确认安装成功后单独重启 `muskswap-redis.service`，核对运行二进制及认证/键权限、Lua 原子写、五秒过期和公网 v3；不能仅凭磁盘包版本判定已生效。官方源仅优先选取 8.10 系列，升级目标版本和签名指纹在脚本中明确固定。不要启用默认 `redis-server.service`，也不要执行无关软件包的批量升级或自动清理。

应用使用独立 Node 24、非 root systemd 用户，单实例监听 127.0.0.1:18066。`Restart=on-failure`、`RestartSec=5`，已启用开机自启，不使用 PM2。公开产物按 release 上传；以正常业务入口拒绝无效请求的 400 检查启动，失败恢复上一代码版本，不新增健康接口。数据库 schema 是首次空库初始化；不自动回滚表结构或密码。默认预览和 `--package` 不联网部署；`--apply` 不广播合约、不切前端。

服务内存预算、主线程/计算线程上限及每分钟 `RUNTIME_MEMORY` 观测字段统一见[内存预算与观测](server.md#内存预算与观测)。运行时升级后需复验实际堆上限；增加 Node 全局堆参数可能覆盖计算线程限制。

公网报价验收复用 `dist/verify-service.mjs --public`；`--timeout-ms=90000` 可延长工具等待完整流的时间（默认 40 秒，最多 120 秒），只影响验收客户端，不改变服务端任务预算。首报与末尾 `end` 分别核验，不能把已有报价的长尾寻优当作首报超时。

报价入口规则由 `deploy/deploy-edge.ps1 -Phase tls -Site candidate` 预览，发布时加 `-Apply`，使用 `candidate-request-filter.conf`、`candidate-cors.conf`、`candidate-real-ip.conf` 和报价专属限流区；脚本校验失败恢复原配置。发布需同时确认应用、线程产物和 Nginx 规则，单独 `--apply-code` 不改变 IP 额度。安装器在切换 release 前检查并实际启动独立计算线程；缺失线程产物不得切换。保留 `fafafa` 独立站点与旧代理配置。

部署后服务器执行 `dist/verify-service.mjs` 检查 MySQL 版本/TLS、表、Redis 读写及 BSC EI/EO 报价流。构建后本机运行 `node dist/verify-service.mjs --public` 验证 HTTPS 逐行报价，公网模式不加载环境文件。服务器可运行 `--rpc-check` 检查所有已配置节点的链 ID/代码覆盖；`--rpc-chain=1 --rpc-node=2` 可只复验指定序号，不输出 URL 或 Key。

指定 BSC 币对做首报验收时，增加 `--ei-only --repeat --repeat-at-first --tokens=<逗号分隔代币地址> --amount=<USDT最小单位整数> --fresh-wait-ms=5500 --report=<JSON路径>`，`--origin=http://192.168.31.200:3000` 可复验本机开发来源。USDT 精度固定 18，目标币精度通过 `--decimals` 指定（默认 18）。每对先等待超过缓存期；首条报价到达后立即发起重复请求，不等整流结束。报告记录首字节、完整报价行、结束事件、大小及最后胜出 plan；`--trace-chunks` 可分离建连与完整行交付。公网结果包含网络/CDN开销，服务端目录未清空，不能称为全空库冷启动或将窗口内重复直接当作最终报价缓存命中。

其他链使用同一验收工具，显式传入 `--chain=<chainId> --input-token=<输入地址> --input-decimals=<精度>` 并指定输出币和金额；默认仍是 BSC USDT。只支持当前六链，不向 PGP 发 v3 请求。

## 本地验证

- 公网验收与服务日志关联：`node deploy/inspect-memory.mjs --since=<带时区 ISO 时间> --quote-report=.tmp/<verify-service 报告>.json --output=.tmp/<检查报告>.json`，路径相对仓库根目录。只读输出这些请求的 history、首报、结束及分类诊断，结合内存/线程状态核验；不输出原始日志或私密配置。RPC 次数用 `benchmark-service.mjs --quote-local` 的 `rpcs`（逻辑调用）及各调用 `nodes`（实际节点任务尝试）核对，不能用报价批次数冒充全部 RPC。
- npm test：无外网的来源隔离、状态/缓存、公式、线程一致性/取消、流背压/游标和接口校验。
- `npm run test:edge -- <nginx可执行文件绝对路径>`：隔离运行真实 Nginx，验证实际回环源 IP 限频、跨端口共享额度、可信代理内的不同客户端、转发头伪造、来源/CORS、超过 32 条流，以及后台 100 MiB/报价 256 KiB 请求体边界；不操作线上配置。可信代理只在隔离副本替换为测试回环地址，生产名单不含回环地址。
- `node deploy/verify-edge.mjs --public`：部署验收，向公网发送少量无效候选 POST，核验 TLS、来源、429/CORS、恢复及其他站点，不触发来源/RPC；`--local-tls` 只在应用服务器运行，补验真实不同回环 IP 和 443/9999 共用额度。CDN 拓扑变化时还须核对候选访问日志的客户端与 `peer`，不能仅凭收到 429 判定真实 IP 正确。
- `node deploy/verify-edge.mjs --upload-limits-public`：实际发送 100 MiB 无业务请求体，验证后台入口转发、超限 413 和报价上限；`--upload-limits-local` 在服务器回环 TLS 验证同一边界。此检查消耗约 100 MiB 上传流量，不创建业务文件、不代替登录后的业务上传验收。Nginx 官方稳定版、软件源、systemd 与维护边界见[服务器说明](server.md#https-与续签)。
- CANDIDATE_LIVE=1 时，`node --import tsx --test test/sources.live.test.ts` 少量只读调用真实来源；可设 CANDIDATE_CHAIN 和 CANDIDATE_TOKEN。不需要钱包或数据库，不输出上游完整响应。
- 合约和同块 EI/EO 对照见[验证约定](../../docs/trading/swap-aggregator/validation.md#后端-v3-与逐腿报价验证)。
- 独立快报与完整寻优的同块对照：`benchmark-service.mjs --fast-compare`，参数、来源重放及 RPC 口径见[快报验证工具](../../docs/trading/swap-aggregator/fast-path-quoter.md#验证)。只输出公开池身份和测量结果，不展示运行配置。
- 历史报价对照：同一工具用 `--history-compare --chains=56 --output=../../.tmp/history-quotes/comparison.json`。两组均启用后端快报/完整报价、空候选缓存及同区块来源重放；仅第二组复用第一组的历史赢家。可加 `--history-amount-multiplier=2`，在同一池来源重放下补测金额翻倍的无历史对照及历史命中；金额变更的对照组不提前更新历史缓存。记录 `historyMs`（路径到达）、首个有效数量、`frontendHistory` RPC、完整流程和最终数量。节点耗时仍可能改变来源合批，不能把历史命中试验宣称为全部冷缓存。公网 `dist/verify-service.mjs --public --history --repeat` 可用 `--repeat-amount=<最小单位整数>` 检查第二次改变金额；只验证路线事件和实时报价，不冒充浏览器固定重报计时。
- 新报价路径对照：本目录以程序正常加载后端配置后，运行 `node --import tsx benchmark-service.mjs --quote-local --output=../../.tmp/backend-candidates-validation/stream-quote-five.json`；再用 `--quote-replay --input=<前述报告> --output=<另一个报告>` 比较同候选、同区块的公式报价与执行探测。默认使用五个 BSC 样本、10 USDT EI、两个路线计算线程和一个准备线程及 5 秒缓存；本地空内存目录不代表线上 MySQL/Redis/CDN 性能。无余额或授权的测试账户会产生未知探测结果，实际失败腿过滤由有资金/授权的合约夹具单独验证。
- 存储隔离验证：服务器临时目录使用 `node --experimental-vm-modules benchmark-service.mjs --storage-isolated --quote-server --bundle-dir=<待测 dist> --tokens=<地址列表> --repeats=1 --output=<临时报告>`。独立回环监听、只读 SQL、随机 Redis 测试键且物理 TTL 为 5 秒，禁用后台子图，发现写入仅留私有内存，不切换线上版本。记录客户端首报/全流、存储阶段及任务计数；真实来源和区块会变化，不把不同轮次耗时当作严格同池因果对照。用 `--storage-contract` 替换 `--quote-server` 可在固定 SQL 夹具与真实 Redis 上验证旧写保护、目录代次和到期；不扩大应用账号权限。
- 本地存储受控对照：同一工具 `--storage-synthetic --bundle-dir=<基线或新版 dist> --output=<临时报告>`，仍需 `--experimental-vm-modules`。实际运行所选产物的存储代码，以固定 1,000 池、SQL 10ms/回填 100ms 夹具测试并发和晚到同键、回填失败，输出数量、结果哈希、原始时间及任务清理。此模式不加载私密配置、不连数据库；不能作为真实 Redis RTT 或公网报价成绩。
- history 主线程受控对照：同一工具 `--history-replay --bundle-dir=<基线或新版 dist> --input=<已脱敏的目录/候选夹具报告> --output=<临时报告>`，使用 `--experimental-vm-modules`。真实产物与配置对应的常驻线程处理相同公开池夹具，history I/O 和报价 RPC 用 5ms 桩，测首次、重复和三请求重叠的 history 交付；另验证真实 Worker 输出与同步基准的完整连接池和候选组摘要；可用 `--worker-entry=<线程产物路径>` 指定能够解析项目依赖的旧版线程入口，启动不成功直接失败。报告同时记录进程 RSS 峰值、主线程堆和阶段耗时；未知 Metric 库存使用完整 ABI 的无效结果桩。仅夹具状态改为当前时间，不读取配置、不访问网络，不作为公网或 UI 报价成绩。
- 大目录长尾诊断：`benchmark-service.mjs --quote-tail-server --bundle-dir=<待测 dist> --token=<BSC 地址>` 在服务器隔离进程中只读 SQL 的币对和中间币池身份，状态/来源均真实读取，写入只留私有内存。程序正常使用服务器运行配置，输出 gzip/base64 编码的计数、耗时、分类和不可逆摘要，不导出池目录或凭据。需在已安装依赖的 release 目录通过 Node `--experimental-vm-modules --input-type=module -` 从标准输入运行脚本；测试产物放 `/tmp`，不得切换正式 release。单轮默认 95 秒取消上限，可通过 `--tail-timeout-ms` 显式调整至最多 180 秒；这是诊断边界，不是产品期限。
- 同候选长尾对照在上项追加 `--tail-fixture=/tmp/muskswap-quote-tail-validation/<名称>.json`：首次用 SQL 最近历史深度生成并保存候选夹具，后续版本复用完全相同的图及 RPC 区块，真实执行报价；不将历史深度时间改为当前时间，不把该模式当作实时找池或缓存命中验收。夹具只保留在服务器临时目录，报告仅含数量、摘要及原观测范围。来源失败或候选范围不同的实时前后轮不能据此宣称性能改善；首报、全流结束和 `evaluationComplete` 分开比较。
- 长时间锁定同一区块需要节点持续提供历史状态。若此能力不稳定，可用 `--tail-latest` 保留同一候选图并恢复产品 latest/五秒 memo 规则，测量调度与恢复；报告明确该模式不能证明两个不同时间的最终数量完全相同。
- 大批次故障重放：同一工具使用 `--batch-replay --input=<.tmp 中已脱敏且仅含公开 eth_call 的诊断文件> --output=<.tmp 中的新报告>`，可用 `--call=0` 选择 `rows[].failedCalls[]` 中的样本。仅支持已捕获的 10 USDT EI，保留区块、gas、候选及状态覆盖，比较原整批与 `QuoteQueue` 分批；输出候选/路径数量、完成情况及耗时，不输出调用体。节点必须可读取该历史区块。工具不签名、不发交易、不写数据库或部署；不得将含配置/凭据的文件作为输入。
- 细分 RPC 延迟时加 `--rpc-timing`，只记录 HTTP 发送前等待、响应头/正文时间和状态码，不记录 URL、请求头或配置值。`--quote-local` 同时记录来源、范围筛选/路线计算线程耗时、逐条报价交付时刻与最终覆盖状态；加 `--modes=quote` 只测当前 v3，默认保留候选模式对照。重放可加 `--rounds=6 --batches=first --padded`，轮换执行普通报价、附带等量无关代码覆盖的普通报价和实际探测，避免把单次网络波动当成算法差异。发送前等待不能直接当成应用队列；HTTP 响应等待也不能直接当成 EVM 计算时间。
- 多链内部候选验证：仓库根目录运行 `node --import ./backend/candidate-service/node_modules/tsx/dist/loader.mjs scripts/dev/validate-candidate-chains.mjs --chains 1,8453,42161,196,4663`；`--live` 包含真实来源，`--ordinary` 普通币，`--reverse` 反向，`--reuse-identities` 单独测 EI 后身份复用。默认读已采集池身份、重新读同块状态，不依赖数据库。`--compute-threads 2` 验证已构建线程，`--load 100` 测本地缓存请求；压力选项不向正式接口发压测。`--deployed` 使用已核验查询合约，仅注入 Gas 测量器。此工具的旧公网候选模式已不可用；正式 v3 流用上述 `verify-service` 验证。

按用户要求，不搭建本地数据库；服务器真实存储已有核验。当前六链前端配置的 EI/EO 接入由集成测试覆盖，BSC 公网报价流及本机浏览器客户端已只读联调；其他链和任意代币不能据此视为完成端到端验证。各类交易的验证边界见开发文档；多实例压力和真实旧设备尚未验收。单进程队列不等于分布式锁，不直接多副本上线。正常 SIGINT/SIGTERM 关闭服务会等待候选请求、关闭计算线程并处理待写队列，写失败仅报告分类；强制退出不保证未落库数据保留。v3 流入口关闭缓冲；配置变更与线上实际状态分别核验。
