# 候选服务

独立后端 v2，已部署至 `api.muskswap.ai`，当前分支已启用 BSC、Ethereum、Base、Arbitrum、X Layer、Robinhood 前端接入，静态站点尚未发布。PGP 保持本地 V2。职责和筛选规则见[开发文档](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md)，不替换当前 backend/transit 服务。

[首报与共享调度](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md)的后端及 Nginx 已部署并复验，包括已知池首报、共享发现、两个计算线程、流式背压、[每 IP 10 次/秒与来源限制](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md#v2-ip-限流与请求来源限制)，已取消 v2 全局 32 并发。CDN 真实 IP 的信任范围见[服务器说明](server.md#https-与续签)。本轮前端客户端改动仍需随静态站点单独发布。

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
| CANDIDATE_HOST / CANDIDATE_PORT | 默认本机 127.0.0.1:18066，未对外发布 |

本目录运行 `npm ci`、`npm run check`、`npm test`；测试自动构建主程序、计算线程及只读报价运行时，单独构建使用 `npm run build`。启动用 `npm start`，由进程管理器注入环境。产物 `dist/server.mjs`、`dist/compute-worker.mjs` 与 `dist/quote-probe.json` 必须一同部署；不上传本机环境文件。数据库连接失败仅输出分类。

接口为 POST /v2/candidates，只采集池和组装候选。前端启用需要同链已核验的新 LayeredPathQuoter 地址；上述六链均已部署核验并配置。

当前开发分支新增 `POST /v2/quote`：后端按真实金额选路、执行本轮单腿探测，逐次返回胜出 plan；前端继续固定路线刷新及交易编码。新接口及 Nginx 路径尚未部署，生产配置未启用 `quoteEndpoint`，旧候选接口继续使用。只读探测通过 RPC `stateOverride` 运行，不广播合约部署；节点须支持此能力。字段、未知结果边界及切换方式统一见[流式报价设计](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#下一版后端流式寻优与前端固定路线刷新)。

Uniswap 双输出来源和六链 v2 适配已发布。服务端来源按 `chains.ts` 的实测能力表独立配置；不直接继承浏览器省略的来源。V2/V3 地址与 V4 PoolId 本地核验，完整路线和池图分别进入既有流程；GoPlus 地址提示在同次批量调用读取身份及深度。源失败独立冷却，不追加补查请求。

## 子图后台补池

`subgraph-background.ts` 复用前端的按链查询/解析和 `backend/proxy/subgraphs.conf` 公开 ID 表；`subgraph-config.ts` 复用服务端 Key 切换及冷却。只补本地可核验的池身份，不补查缺失 PoolKey、不读链上深度、不调用 PathQuoter。

实时请求只触发独立任务，不 await、不加入来源完成计数、不推送本轮候选。缓存和数据库收到身份后，后续请求/刷新复用；旧深度的观测时间不变。后台最多 2 个在途任务、256 个待执行任务，单任务 10 秒；相同链/子图/查询范围在途复用，成功刷新间隔沿用统一 5 秒配置，失败至少冷却 30 秒并尊重 Retry-After。队列满只跳过此次后台触发，后续请求仍可再触发。金额、用户和 EI/EO 不参与后台身份；切币不取消共享任务，服务关闭时统一取消并等待。

## 安装与发布

先运行 `node backend/candidate-service/deploy/deploy-service.mjs --package` 本地构建；显式文件白名单打包，不读取 `.env`。

首次安装时，用户在 `backend/.env` 配置以下变量；不复制整个环境文件到服务器。已有服务器只更新代码时用 `--apply-code`，无需在本机重配这些变量：

| 本地变量 | 要求 |
| --- | --- |
| CANDIDATE_MYSQL_PASSWORD | 应用数据库用户密码，20～256 字符，不含控制字符 |
| CANDIDATE_REDIS_PASSWORD | Redis 应用用户密码，20～256 字符，不含控制字符 |
| GRAPH_API_KEYS | 已有配置可复用，多个 Key 用英文逗号分隔 |
| CANDIDATE_RPC_56 | BSC RPC URL 列表，英文逗号分隔，首批服务核验必需 |
| CANDIDATE_RPC_1 / _8453 / _42161 / _4663 / _196 | 按本次要启用的其他链选填；不支持 PGP |
| CANDIDATE_UNISWAP_API_KEY | Uniswap 来源认证，可选；只传至应用进程配置，不复制整个环境文件 |

程序加载变量，`--check-config` 只报告是否通过；`--apply` 经 SSH 标准输入分别传给数据库/应用安装器，值不进入 argv、日志或部署包。业务账号允许应用内网地址及数据库本机访问，连接方式与权限见[服务器说明](server.md#主机与网络)；MySQL 管理员密码由数据库服务器生成并存于 root 私密配置。安装器不读取/上传本机 PEM，只供 SSH 使用。

后续只更新应用用 `--apply-code`，完整保留服务器现有运行配置、数据库账户及 CA，不加载本机环境文件。确需由本机重新生成运行配置时才用 `--apply-app`。只新增 Uniswap 认证项时，在本机配置 `CANDIDATE_UNISWAP_API_KEY` 后运行 `--sync-uniswap-key`；程序只经 SSH 标准输入同步该项、保留其余配置，随后应用启动生效。各链共用 RPC 列表解析，去重后按配置顺序调用；正常只访问一个节点，不启动排名/测速。失败时顺序切换，429 冷却只作用于该节点，不重复整轮重试。

数据库所有者的全权限管理账号与候选服务 `candidate` 分离；Navicat SSH 隧道、应用内网管理连接和凭据轮换入口见[服务器说明](server.md#数据库管理账号)。换密使用独立维护工具，无需重新构建或发布业务代码；管理账号凭据不写入候选服务运行配置。

`--apply` 固定 MySQL 8.0.37（官方归档及签名核验），Redis 采用 Ubuntu 22.04 提供的维护包。MySQL 缓冲池 3GB、最多 64 连接；Redis 上限 1536MB，LRU 淘汰、不持久化，池目录由 MySQL 持久保存。专用防火墙规则只保护 3306/6379，仅允许本机及应用服务器，不更改 SSH。MySQL 连接强制 TLS，Redis 使用仅限 `candidate:*` 的 ACL 用户。

应用使用独立 Node 24、非 root systemd 用户，单实例监听 127.0.0.1:18066；公开产物按 release 上传，健康检查失败恢复上一代码版本。数据库 schema 是首次空库初始化；不自动回滚表结构或密码。默认预览和 `--package` 不联网部署；`--apply` 不广播合约、不切前端。

候选入口规则由 `deploy/deploy-edge.ps1 -Phase tls -Site candidate` 预览，发布时加 `-Apply`，使用 `candidate-request-filter.conf`、`candidate-cors.conf`、`candidate-real-ip.conf` 和 v2 专属限流区；脚本校验失败恢复原候选配置。发布需同时确认应用、线程产物和 Nginx 规则，单独 `--apply-code` 不改变 IP 额度。安装器在切换 release 前检查并实际启动独立计算线程；缺失线程产物不得切换。保留 `fafafa` 独立站点与旧代理配置。

部署后服务器执行 `dist/verify-service.mjs` 检查 MySQL 版本/TLS、表、Redis 读写及 BSC EI/EO 候选流。构建后本机运行 `node dist/verify-service.mjs --public` 验证 HTTPS 逐行流，公网模式不加载环境文件。上述检查、池身份/深度落库、子图实际后台补池已通过；这不等于前端最终报价已上线。前端 `endpoint/quoter/revision` 切换预览见开发文档。

指定 BSC 币对做首报验收时，沿用 `verify-service`，增加 `--compact --ei-only --repeat --tokens=<逗号分隔代币地址> --amount=<USDT最小单位整数> --fresh-wait-ms=5500 --report=<JSON路径>`，`--origin=http://192.168.31.200:3000` 可复验本机开发来源。USDT 精度固定 18，目标币精度需预先核验，通过 `--decimals` 指定（默认 18）。每对先等待超过缓存期，完成首次流后立即重复；报告包含响应头、首字节、首条完整候选、结束事件、协议池数及两次共享的原始深度观测时间。公网结果包含网络/CDN开销；服务端缓存未清空，不能称为全空库冷启动，也不能把异步来源结束时间当成首次候选时间。

## 本地验证

- npm test：无外网的来源隔离、状态/缓存、公式、线程一致性/取消、流背压/游标和接口校验。
- `npm run test:edge -- <nginx可执行文件绝对路径>`：隔离运行真实 Nginx，验证实际回环源 IP 限频、跨端口共享额度、可信代理内的不同客户端、转发头伪造、来源/CORS、超过 32 条流及其他站点隔离；不操作线上配置。可信代理只在隔离副本替换为测试回环地址，生产名单不含回环地址。
- `node deploy/verify-edge.mjs --public`：部署验收，向公网发送少量无效候选 POST，核验 TLS、来源、429/CORS、恢复及其他站点，不触发来源/RPC；`--local-tls` 只在应用服务器运行，补验真实不同回环 IP 和 443/9999 共用额度。CDN 拓扑变化时还须核对候选访问日志的客户端与 `peer`，不能仅凭收到 429 判定真实 IP 正确。
- CANDIDATE_LIVE=1 时，`node --import tsx --test test/sources.live.test.ts` 少量只读调用真实来源；可设 CANDIDATE_CHAIN 和 CANDIDATE_TOKEN。不需要钱包或数据库，不输出上游完整响应。
- 合约和同块 EI/EO 对照见[验证约定](../../docs/trading/swap-aggregator/validation.md#后端-v2-pathquoter-本地验证)。
- 新报价路径对照：本目录以程序正常加载后端配置后，运行 `node --import tsx benchmark-service.mjs --quote-local --output=../../.tmp/backend-candidates-validation/stream-quote-five.json`；再用 `--quote-replay --input=<前述报告> --output=<另一个报告>` 比较同候选、同区块的公式报价与执行探测。默认使用五个 BSC 样本、10 USDT EI、两个计算线程及 5 秒缓存；本地空内存目录不代表线上 MySQL/Redis/CDN 性能。无余额或授权的测试账户会产生未知探测结果，实际失败腿过滤由有资金/授权的合约夹具单独验证。
- 多链整流验证：仓库根目录运行 `node --import ./backend/candidate-service/node_modules/tsx/dist/loader.mjs scripts/dev/validate-candidate-chains.mjs --chains 1,8453,42161,196,4663`；`--live` 包含真实来源，`--ordinary` 普通币，`--reverse` 反向，`--reuse-identities` 单独测 EI 后身份复用。默认读已采集池身份、重新读同块状态，不依赖数据库。`--compute-threads 2` 验证已构建线程，`--load 100` 测同参数本地缓存请求，记录首批 P50/P95、CPU、事件循环和 RPC；压力选项不向正式候选接口发压测。`--deployed` 使用已核验的真实查询合约，仅注入 Gas 测量器；再加 `--endpoint https://api.muskswap.ai/v2/candidates` 验证正式候选流及前端报价客户端。只读代码覆盖与正式部署验证分别记录。

按用户要求，不搭建本地数据库；已在服务器核验真实存储，六链正式候选流通过前端报价客户端只读联调。各类交易的验证边界见开发文档；多实例压力和真实旧设备尚未验收。单进程队列不等于分布式锁，不直接多副本上线。正常 SIGINT/SIGTERM 关闭服务会等待候选请求、关闭计算线程并处理待写队列，写失败仅报告分类；强制退出不保证未落库数据保留。候选入口单独关闭缓冲；本次新配置与线上现状分开核验。
