# 后端反代

本目录独立保存后端配置、上传工具和服务器说明，不进入前端构建。
当前 Graph、Transit 池信息、TokenPocket dexs 路线、Pancake 候选池及 DEX/Gecko 反代已部署至 `api.muskswap.club:HTTPS`，源站仍使用 18064。原 18064 Java 已停止，其他端口服务不变。

后端 v3 [candidate-service](candidate-service/README.md) 已部署至 `api.muskswap.ai`，唯一业务接口 `POST /v3/quote`：池采集、筛选及逐腿报价在后端完成，返回胜出计划和数量。六链前端代码已接入，保留固定刷新和自行编码；静态站点版本单独核验。该服务的旧 v2 与健康接口已移除，拓扑见[服务器说明](candidate-service/server.md)，契约见[接口文档](../docs/trading/swap-aggregator/backend-candidate-service-plan.md)。本文以下描述独立旧反代服务，不是 v3 服务器接口。

## 范围与入口

采用 Ubuntu 原生 Nginx，加一个仅使用 Node 内置模块的池信息及固定市场上游转发服务；Transit 提取和 Graph 查询缓存分别维护，市场缓存由 Nginx 维护，不新增 Java、数据库、Docker 或运行时 npm 依赖。
继续使用 `api.muskswap.club` → `18064`，不另开 18065。服务器事实见 [server.md](server.md)。

| 对外入口 | 上游与用途 |
| --- | --- |
| `GET /health`、`GET /v1/health` | 健康检查，返回 `muskswap-proxy`；保留现有负载均衡器使用的路径，不访问上游 |
| `POST /graph/{chain}/{protocol}` | The Graph 固定别名查询；ethereum、base、arbitrum 使用 v2/v3/v4；BSC 当前启用 pancake-v3、infinity-bin、v4 |
| `GET /pools/quote` | 官方 Transit 报价中提取 V2/V3/V4 池身份，去重后返回；参数与返回格式见 [接口契约](transit.md) |
| `GET /pools/quote2` | Pancake 候选池；只需链与币对，返回四协议的池身份和状态，见 [接口契约](pancake.md) |
| `GET /pools/quote3` | TokenPocket `dexs` 路线摘要；沿用 quote 的六参数，直接提取 dexs、不依赖 simulate，见 [接口契约](quote3.md) |
| `GET /market/dexscreener/token-pairs/v1/{chainId}/{token}` | DEX Screener 公开代币池列表；不设链白名单，由上游判断支持范围 |
| `GET /market/geckoterminal/api/v2/networks/{network}/tokens/{token}/pools` | GeckoTerminal 公开池列表，支持池查询对照工具和 K 线的分页及排序参数 |
| `GET /market/geckoterminal/api/v2/networks/{network}/pools/{pool}/ohlcv/{timeframe}` | GeckoTerminal K 线，覆盖当前 EVM 和 Solana 使用的公开网络 |
| 上述业务入口的 `OPTIONS` | 本地返回 204，用于浏览器预检 |

Graph 使用固定别名表 [subgraphs.conf](proxy/subgraphs.conf)，不接收任意 URL 或任意子图 ID。
Graph 兼容原有查询，并支持下述各协议常用连接池短缓存。Transit 使用官方同链聚合报价接口，只返回池信息；原本尚未上线的 `/transit/quote` 已移除，不开放完整交易响应。
`/pools/quote3` 独立采用 TokenPocket 上游，仅提供 `dexs` 路线摘要和金额，不提取 `simulate`、不返回可执行交易数据；它不替换现有两个池接口。字段、边界和验证见 [quote3.md](quote3.md)。
不实现跨链交易接口。旧 Java 的 V4 目录与限价单等业务接口已停止。六链生产前端使用 v3，不直接启动池来源 Worker；本服务仍提供独立池/Graph 反代、K 线及显式对照能力，不能用其健康检查或限流规则描述 api.muskswap.ai。

## 请求规则

- 业务接口使用 [request-filter.conf](proxy/request-filter.conf) 轻量过滤：明确非法的 Origin/Referer、明显工具默认 User-Agent、与 API 调用不符的 Fetch Metadata 返回 403 `REQUEST_FILTERED`，不回源。Origin/Referer 至少提供一个合法来源；缺少 Referer、Fetch Metadata 或浏览器式 UA 本身不构成拒绝条件，旧浏览器跨域 Fetch 仍使用 Origin。来源头可伪造，规则不是身份认证。
- 来源白名单为 `https://app.muskswap.club`、`https://muskswap.club`、`https://www.muskswap.club`；本机开发允许 HTTP(S) 的 `localhost`、`127.0.0.1`、`[::1]` 及端口，并精确允许已确认的局域网开发来源 `http://192.168.31.200:3000`（Origin、Referer 与预检一致）。其他子域、未列出的局域网地址/端口、生产 HTTP/额外端口和 `Origin: null` 不放行。有效 Origin 不豁免明确非法 Referer 或工具标识。
- 已移除每直连 IP 60 次/分钟限制，所有业务入口**全站共享最多 32 个正在处理的请求**；满载返回 429 与 `Retry-After: 1`，Graph/Transit 保留 `BUSY` 正文，市场反代正文为空。固定全站 key 不受 Host、IP、XFF 变化影响。该值是初始容量保护，不是上游每分钟额度或性能承诺；上游自身额度仍适用。
- 健康检查不做来源过滤、不占业务并发；OPTIONS 要求白名单 Origin，本地返回 204，不占业务并发。仍不信任转发头，不把 CDN 回源节点识别为终端用户。
- 源站 CORS 仅向白名单 Origin 返回匹配的 `Access-Control-Allow-Origin`，附 `Vary: Origin`，允许 `Content-Type`，不使用凭据。合法来源的成功、错误和容量拒绝响应均带跨域头；非法或缺失 Origin 不返回允许来源头。
- 当前 CDN 链路对照实测：Origin 规则能作用于公开域名；UA、Referer 和 Fetch Metadata 未按原样到达源站，对应规则仅直连源站可验证，不能宣称域名已按这些特征识别脚本。CDN 还将 `Access-Control-Allow-Origin` 覆盖为 `*`；业务安全边界是源站对非法/缺失来源实际返回 403，而非浏览器 CORS。正常浏览器从三个生产域名和本机开发访问 API 时自动携带 Origin；伪造合法 Origin 仍可绕过。改动 CDN 前按该链路边界维护。
- Graph、Transit、TokenPocket dexs、Pancake、DEX/Gecko 的后端数据缓存统一为 5 秒，按接口与完整请求参数共享，不按 IP、Origin、Cookie 或用户分开；来源过滤仍在缓存之前执行。Node 从成功结果写入时计龄，命中不续期，不使用过期结果；Graph 合并旧片段时沿用更早的失效时间。容量淘汰、服务重启后可能提前回源。健康检查与 OPTIONS 本地响应，不调用第三方。
- Transit 对成功非空池身份按全部六个参数隔离，最多 32 条、16 MiB；Graph 只读查询与常用片段规则见下节。两者复用 `shared/cache.mjs` 合并相同在途请求，一个消费者取消不影响其余请求，全部取消才中断上游。错误不缓存，浏览器响应仍为 `no-store`。Transit 不自动重试；Graph 仅在明确凭据错误时尝试备用 Key。Graph 上游总期限 9.5 秒（包括 Key 切换），Transit 为 10 秒，响应上限均为 2 MiB。
- 请求正文最大 64 KiB；上游 HTTPS 开启证书校验及 SNI。客户端认证头、Cookie 不透传，上游 Cookie 不发回浏览器。
- Graph 使用服务器保存的 API Key；未配置时返回 503。免费额度和上游限速仍适用，反代不取消这些限制。
- 服务器没有 IPv6 出口；Node 的 Graph 和市场请求限定 IPv4。上游域名固定，不接收请求中的任意 URL。
- 访问日志只记录 IP、方法、路径、状态、耗时及过滤分类，不记录查询参数、正文、认证头或原始来源头。日志轮转见 [logrotate.conf](proxy/logrotate.conf)。

## Graph 常用连接池缓存

- `graph/query.mjs` 是独立实现，复用现有 Node 进程及 Unix socket。Nginx 按固定别名覆盖子图 ID，关闭客户端头转发；由 Node Key 池添加认证。客户端不能指定 ID、上游 URL 或认证信息。实际 ID 由 `subgraphs.conf` 维护；BSC 启用范围及上游限制见 [BSC 子图来源](../docs/trading/swap-aggregator/bsc.md#子图来源)。BSC 旧 v2/v3 别名兼容原客户端，现有对照 Profile 不请求；暂停的 pancake-v2/infinity-cl 别名返回 404，不回源。
- 所有协议的成功只读查询先匹配完整响应缓存，按固定子图 ID、常用片段模式和请求正文原文字节的 SHA-256 隔离，包含 query、variables、operationName 与 extensions；不解析重写数值作为缓存键。完整命中零回源，相同在途请求合并。写操作与无法明确识别为只读的正文不缓存、不合并。
- 使用此反代的 Graph 客户端按协议发一个 POST；这不代表生产浏览器会请求子图。完整 `query` 中先列常用币之间的 `commonN` 查询，再列端点查询；`extensions.commonPools` 仅给出常用查询片段的字符长度，不重复发送查询文本。元信息前缀及片段拼接由两端校验。支持 V2/V3/V4、Messari V3 和 Infinity；无扩展的旧查询使用完整响应缓存。
- 完整响应未命中时，可按子图 ID 和完整常用查询片段复用缓存：没有片段缓存时查询全部片段，有片段缓存时仅查询端点再合并。全部都是常用币时直接返回。沿用原币对、排序、数量、Hook 和字段，不新增预热或后台轮询。凭据切换不改变缓存键与查询内容。
- 待回源的标准查询超过 16 个根字段时，原样拆成两组并行；较小查询及未识别的语法仍一次回源。两组共用 9.5 秒期限，任一失败即取消另一组，不返回部分池、不重试或写入部分缓存，合并响应仍受 2 MiB 上限约束。拆分不改变每个根的过滤、排序、数量和字段。实时两组可能读取相邻索引块，元信息采用较早时间；精确结果对照时用固定区块参数。
- 完整结果与常用片段共用最多 128 项、16 MiB，每份新上游结果成功写入后有效 5 秒，命中不续期。合并响应有效期不超过所复用片段的到期时间，不叠加两个五秒；返回元信息采用较早的索引时间。索引错误、GraphQL 错误、缺字段、取消不写缓存；有效空池数组可缓存。实际深度、数量仍由候选和报价合约读取计算。
- 旧查询正文和 `variables` 原样回源；返回成功数据，错误只返回固定错误码，429 保留重试间隔。源站与 CDN 仍为 `no-store`。上游冷查询仍可能超时，调用方需区分失败与完整覆盖；六链 v3 子图补池在独立后台任务中，不阻塞当轮报价。

常用片段复用适用于所有固定 Graph 别名；客户端仍发送完整查询，不缩减范围。`profile-graph.mjs --sources --baseline <报告> --local-cache` 用本机缓存模型对照公开反代，记录构造、响应头等待、正文下载及解析耗时；本地模型不是线上已启用的证据。

## Graph 多 Key 与配置维护

**线上状态：服务端多 Key 配置与轮换机制已部署。日常维护在本机 `backend/.env` 更新 `GRAPH_API_KEYS`，校验后使用专用工具同步；前端无需持有 Graph Key。**

- [key-pool.mjs](graph/key-pool.mjs) 在现有 Node 进程内按列表顺序选择 Key，成功后持续使用当前 Key。首次使用或冷却后恢复只允许一个实际请求探测，其余请求等待结果后各自查询；正常 Key 不串行化、不新增主动频率限制。跨 Key 尝试共用 9.5 秒期限，每个请求对同一 Key 最多尝试一次，调用方取消时停止。
- [errors.mjs](graph/errors.mjs) 只识别官方 Gateway 的明确认证文本：`spend limit exceeded for this API key`、`payment required for subsequent requests for this API key` 作为额度/计费不可用；`API key not found`、`malformed API key` 作为无效凭据。兼容 `auth error: ` 前缀与 HTTP 200 GraphQL 错误；部分数据、多个错误、权限限制、未知响应与 5xx 不按额度耗尽处理。依据为 [Gateway 认证源码](https://github.com/graphprotocol/gateway-x/blob/main/src/auth.rs) 及[错误封装](https://github.com/graphprotocol/gateway-x/blob/main/src/errors.rs)，不是对所有未来响应格式的假定。
- 明确额度或无效凭据错误才立即尝试下一 Key。额度耗尽的 Key 按上游 `Retry-After` 暂停，无该头时默认一小时后可再次作为候选。恢复只依赖后续真实请求，当前 Key 正常时不主动探测旧 Key。无效 Key 停用至配置重新同步或服务重启。普通 429 只冷却当前 Key 并返回，不在同一请求中换 Key 重试；后续请求可选其他可用 Key。429 无有效重试时间时冷却 15 秒。上述状态为进程内状态，重启后重新确认；新配置会重置状态和使用顺序。
- 所有 Key 不可用时返回 503 `SUBGRAPH_KEYS_UNAVAILABLE`；有明确的有限冷却时间时附 `Retry-After`。上游原始错误文本与 Key 不返回客户端、不记录日志；现有 Graph 错误契约仍为固定 GraphQL 错误码，不改变 DEX/Gecko 的空错误正文。
- [key-config.mjs](graph/key-config.mjs) 从服务器私密 JSON 文件读取。真实回源请求触发检查，最多每秒检查一次文件；原子替换后热加载完整新列表，不重启 Nginx/Transit。文件缺失、格式错误或不可读时保留内存中的上一份有效配置；启动时没有有效配置则 Graph 返回 503，Transit 继续工作。配置最多 32 个 Key、16 KiB，不读取前端认证头或从前端取凭据。

本地维护文件为 `backend/.env`，已被 Git 忽略；不用 `VITE_` 前缀。只需填写一行（下列内容为占位说明）：

```dotenv
GRAPH_API_KEYS=账号A的32位Key,账号B的32位Key,账号C的32位Key
```

支持 1～32 个不同的 32 位十六进制 Key，英文逗号分隔；顺序决定优先级。各 Key 需有目标子图的访问权限；域名/子图权限错误不会被当作额度用尽。新增、移除、换序或替换均修改这一项。程序只加载此项，不把 `.env` 的其他字段上传。AI 不读取、展示真实配置；程序加载遵循仓库凭据保护规则。

```powershell
pnpm backend:graph:check
# 以下命令会修改服务器，用户明确授权部署后才运行：
pnpm backend:graph:sync
powershell -NoProfile -File backend/scripts/deploy.ps1 -Apply
```

`check` 完全离线，只报告数量与是否通过。`sync` 复用 [configure-graph.mjs](scripts/configure-graph.mjs)，通过 SSH stdin 发送经过校验的列表，服务器再次校验并原子替换 `/etc/muskswap-proxy/graph-keys.json`（`root:www-data 0640`）。错误配置在替换前拒绝；凭据不出现在命令参数、标准输出或代码发布包中。首次启用先同步、再部署新代码；新版本部署后日常只需修改 `.env` 并同步，无须重复部署。再次同步同一列表也会生成新修订，可用于充值或额度恢复后立即解除旧状态。旧 `graph-auth.conf` 保留供旧版本回滚，不再由新代码读取。

## DEX / Gecko 反代契约

- Nginx 校验请求并管理缓存，未命中时通过本机 Unix socket 交给 [market/relay.mjs](market/relay.mjs)。转发器对两个固定上游复用 HTTPS 连接，新连接正常解析 DNS；连接期限 3 秒、总期限 10 秒，最多 32 个上游连接，不主动限频、冷却、重试或展开分页。前端优先直连，网络失败或直连超时才尝试代理；详细客户端规则见[池来源](../docs/trading/swap-aggregator/pool-sources.md#缓存失败与兼容)。
- 成功 HTTP 200 原样返回，按**上游域名＋完整接口路径＋完整查询字符串**缓存 5 秒，命中不续期，不同代币、页码、K 线粒度分别缓存。查询字符串顺序不同视为不同键。相同请求通过缓存锁合并回源；等待锁超过 10 秒可另行回源，不无限等待。
- 上游缓存头不会将后端缓存延长；不使用过期缓存，不缓存错误。缓存位于 `temp/market`，索引 2 MiB、文件总量由 Nginx 缓存管理器按 64 MiB 上限清理，空闲一分钟淘汰；无需数据库。对浏览器/CDN 仍发送 `Cache-Control: no-store`。
- HTTP 4xx/5xx 保留响应码并清空正文；429 的 `Retry-After` 原样保留，无该头时不补造上游等待时间。Nginx 自身容量拒绝返回 429/1 秒，连接错误返回 502、期限耗尽返回 504；已经开始返回的正文若中途失败则断开连接，不把截断正文当作完整成功结果。成功响应不包裹额外 JSON 字段。
- [market-maps.conf](proxy/market-maps.conf) 固定接口路径和查询参数范围；[market-locations.conf](proxy/market-locations.conf) 管理转发、缓存及空错误正文。DEX 与 Gecko 均不设链白名单，网络名允许字母、数字、下划线和连字符，币/池标识作为安全单一路径段透传（字母、数字及 `._~:-`），不限定 EVM 地址或长度；实际链与标识是否有效由上游判断。前端 `market-source-options.ts` 使用相同路径规则，未来增加网络无需修改反代白名单。仍仅开放 DEX 代币池、Gecko 代币池与 OHLCV；池列表支持 page 1～10，以及现有 K 线的 include、order/sort；OHLCV 仅开放当前使用的 token、aggregate、limit=100、currency=usd 参数。不接收任意上游 URL。
- 客户端 Cookie、Authorization、查询外的额外请求头不转发；上游 Cookie 不返回，TLS 证书和 SNI 验证保留。来源过滤在缓存命中前执行。

## Pancake 候选池

`/pools/quote2` 复用现有 Node 服务，固定一次官方 `full` 请求，成功非空结果缓存 5 秒，相同请求合并回源，上游总超时 5 秒且不重试。当前开放 BSC、Base、Robinhood；字段、链支持与 Infinity Bin 的真实验证边界统一见 [pancake.md](pancake.md)。沿用全站并发和 CORS，不需要新增 Key。

## 本地验证

需要 Node、Nginx 和 OpenSSL。使用本地 HTTPS 模拟上游及临时测试证书，不读取用户 PEM、API Key 或环境文件，不联系真实服务器或真实上游。

```powershell
node backend/scripts/test-proxy.mjs <nginx可执行文件路径> <openssl可执行文件路径>
pnpm test:backend:cache
powershell -NoProfile -File backend/scripts/deploy.ps1
node backend/scripts/test-proxy.mjs --live --browser --edge-origin-only
node backend/scripts/test-proxy.mjs --live --browser --market --edge-origin-only
```

前两条验证真实 Nginx→本地解析服务→模拟 HTTPS 上游，以及来源拒绝、旧设备缺头兼容、全站并发、协议提取和错误边界；临时证据存入 `.tmp/backend-proxy/`，结束后关闭测试服务。
部署命令默认仅显示上传清单，不联网。Windows 本地验证不能替代 Ubuntu systemd、Unix socket 及真实 CDN 验收。
`test-proxy.mjs --live` 显式执行公开域名的低频过滤/CORS 检查，使用缺参数请求避免触发 Transit；`--browser` 额外以 Chromium Worker 验证三个生产域名、localhost 和已确认局域网来源的真实浏览器请求、POST 预检与 Graph `_meta`。当前 CDN 必须显式加 `--edge-origin-only`，报告会记录 Origin 实际拦截、其他特征仅源站生效及 CORS 被覆盖的限制；不加该参数时严格要求所有头与源站行为一致。可用 `--base-url` 指定受控验收目标；不对线上做并发压测，不代表真实旧版手机验收。
真实官方 API 只读采样：`node backend/scripts/validate-transit.mjs --live`；按顺序请求四个 Robinhood/BSC 样本，记录裁剪前后大小并重算 V4 PoolId。依赖仓库已有的 viem，仅用于本地验证，不上传到服务器。
线上同组采样：追加 `--base-url https://api.muskswap.club`，不会读取或输出服务端 Graph 凭据。
子图缓存对照：`node backend/scripts/profile-graph.mjs --chain base --output .tmp/base-swap/common-query-comparison.json`，支持 `ethereum/bsc/base/arbitrum`，对比当前完整查询与缓存查询的耗时、池集合；不改变生产期限。`--direct` 只供已授权的官方 Gateway 诊断，程序使用 `SUBGRAPH_TEST_API_KEY`，不输出其值；默认使用公开反代，无需本机 Key。历史 Worker 对照期限可用各链 `validate:swap:*:sources` 验证，不能代替生产 v3 时序验收。
同一工具 `--sources` 使用该链当前 Profile 的全部启用子图查询，报告池数、索引时间和 HTTP 耗时；`--inspect --id <公开子图ID>` 只读检查索引与字段，可用 `--query-file <公开GraphQL文件>` 验证覆盖，需已授权本机 Key。不可仅凭 `_meta` 同步正常认定池覆盖充分。
大型查询对照使用 `--sources --protocol 2 --split --candidate`：所有池查询固定到同一索引区块，对比普通完整请求与服务端优化请求的池身份及全部池字段哈希。加 `--local-cache` 测本机实现，不加则测目标后端；`--base-url` 可指定源站，`--split-first` 交换对照顺序。不使用候选参数时 `--split` 仅做两组并行实验。固定区块正文可能触发现有 CDN 拒绝，此时使用源站完成对照，并另用正常查询验收域名。`--sources --fresh --repeat` 仅改变一个响应别名、隔离既有缓存后重复同一查询，测量冷请求与命中，不改变所查询的池。
`--market` 额外验证市场入口错误为空；配合 `--browser` 构建实际公共请求模块，核验浏览器 Worker 直连、模拟直连失败后回退、主线程回退及 K 线实际调用。已完成 HTTP 检查后，可加 `--browser-only` 单独执行浏览器阶段。构建检查夹具关闭环境文件加载，测试数据使用公开代币，不包含钱包或签名。

## 服务器配置与首次切换

运行目录 `/opt/muskswap-backend`；systemd 服务为 `muskswap-proxy` 和 `muskswap-transit`，均使用 `www-data`。
Nginx 仍只公开 18064；解析服务只监听 `/run/muskswap-transit/api.sock`，不增加公开端口。
上传只覆盖公开配置；下列服务器文件不上传、不覆盖、不提交 Git：

| 服务器文件 | 作用 |
| --- | --- |
| `/etc/muskswap-proxy/graph-keys.json` | 当前 Node Key 列表与修订号，由专用同步工具安装；不随代码上传 |
| `/etc/muskswap-proxy/graph-auth.conf` | 旧版本 Nginx 单 Key 配置，新代码不读取；保留供回滚 |
| `/etc/muskswap-proxy/trusted-proxies.conf` | 当前仅保留注释，不设置可信代理或转发头 |

这些文件保存在服务器私密目录，目录/文件分别使用 `root:www-data 0750/0640`。不要将实际值粘贴到对话或日志，也不要运行 `nginx -T` 输出完整配置。
将来如启用真实客户端 IP，需另行核验可信转发链。不能使用 `0.0.0.0/0`，也不能把域名解析出的边缘节点 IP 直接当作可信回源 CIDR。
Graph 配置与首次启用顺序见上方“Graph 多 Key 与配置维护”；旧的 `SUBGRAPH_TEST_API_KEY` 仅供显式官方 Gateway 诊断，不再作为部署工具的隐式回退。

首次部署顺序：

1. 域名 HTTPS 回源至 18064；CDN 必须透传 `OPTIONS`、`Content-Type` 和 Origin，不缓存 `/graph/*`、`/pools/quote`。要让其他特征过滤和精确 CORS 同样作用于域名链路，还需由 CDN 管理方透传 Referer、User-Agent、Fetch Metadata 并停止覆盖 CORS；当前限制见请求规则。来源过滤须通过真实域名检查确认，不能仅凭源站配置推断。配置上述服务器文件。
2. 新服务器使用 [bootstrap.sh](scripts/bootstrap.sh) 安装 Nginx 和独立 Node 24（校验官方 SHA256）。在服务器通过 `sudo bash` 执行，不启动发行版默认 Nginx，不覆盖全局 Node；当前服务器已完成，无需重复安装。
3. 不把本反代当作旧 Java 目录或 v3 报价服务；当前来源、显式对照与生产流程的区别见[池来源文档](../docs/trading/swap-aggregator/pool-sources.md)。
4. 仅首次替换 Java 时记录并停止准确目标进程，保留 JAR，不影响 9999/7878。当前已完成；恢复参数仅存服务器 `/opt/muskswap-backend/rollback/java-18064.json`（root 0600），不下载、不提交或展示其内容。
5. 执行上传部署：

```powershell
powershell -NoProfile -File backend/scripts/deploy.ps1 -Apply
```

脚本只将指定公开文件上传到独立临时目录，通过 SSH 使用已有 PEM（仅传文件路径）。主机公钥锁定在 [known_hosts](proxy/known_hosts)，不自动接受变更。
服务器脚本先校验 Nginx 和 Node 语法，再切换 `current`，启动解析服务并检查 Unix socket 健康，再重载或启动 Nginx；失败时尝试恢复此前两个服务的配置与启停状态。**首次替换 Java 时，Java 的恢复仍需按第 4 步记录人工处理**。
若 18064 仍被其他进程占用，脚本直接退出，不会自行停止原服务。上传目录仅在成功后清理；配置版本留在服务器 `releases/`，验收后保留当前及上一版本即可。

域名验收：两个健康路径返回代理标识；Graph `_meta` 查询正常、Transit 样本只返回池信息；白名单来源及浏览器 POST 预检通过，非法/缺失来源被拒绝；明确区分 CDN 域名与直连源站的特征过滤结果。全站并发满载和旧 IP 额度移除使用本地模拟测试验证；确认其他端口服务仍正常。

## 数据使用边界

- 当前子图表覆盖 Ethereum/Base/Arbitrum 的 Uniswap V2/V3/V4，以及 BSC 已启用的 Pancake V3/Infinity Bin/Uni V4；不代表所有 DEX，也不包含 Robinhood。
- 子图可能有索引延迟。此前核对发现 BSC V4 的 `feeTier` 不能直接视作初始化时的 PoolKey 费率；接入 Worker 时仍需按各子图字段核验，反代不修正字段语义。
- Transit 只提供此次金额下的路线池线索，非全量目录；字段语义、缺失处理与后续链上核验见 [transit.md](transit.md)。裁剪减少下行数据量，不缩短上游寻路耗时，也不是前端报价速度承诺。

参考：[Nginx HTTP 反代](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)、[并发限制](https://nginx.org/en/docs/http/ngx_http_limit_conn_module.html)、[真实 IP](https://nginx.org/en/docs/http/ngx_http_realip_module.html)、[Transit 聚合报价](https://docs.transit.finance/reference/api-reference/transit-swap-aggregation)。
