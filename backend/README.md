# 后端反代

本目录独立保存后端配置、上传工具和服务器说明，不进入前端构建。
2026-10-10 已部署至 `api.muskswap.club:HTTPS`，源站仍使用 18064。原 18064 Java 已停止，其他端口服务不变。

## 范围与入口

采用 Ubuntu 原生 Nginx，加一个仅使用 Node 内置模块的 Transit 池子提取服务；不新增 Java、数据库、Docker 或运行时 npm 依赖。
继续使用 `api.muskswap.club` → `18064`，不另开 18065。服务器事实见 [server.md](server.md)。

| 对外入口 | 上游与用途 |
| --- | --- |
| `GET /health`、`GET /v1/health` | 健康检查，返回 `muskswap-proxy`；保留现有负载均衡器使用的路径，不访问上游 |
| `POST /graph/{chain}/{protocol}` | The Graph 查询；`chain` 为 ethereum、bsc、base、arbitrum，`protocol` 为 v2、v3、v4 |
| `GET /pools/quote` | 官方 Transit 报价中提取 V2/V3/V4 池身份，去重后返回；参数与返回格式见 [接口契约](transit.md) |
| 上述业务入口的 `OPTIONS` | 本地返回 204，用于浏览器预检 |

Graph 使用固定别名表 [subgraphs.conf](proxy/subgraphs.conf)，不接收任意 URL 或任意子图 ID。
Graph 的正文与响应原样转发。Transit 使用官方同链聚合报价接口，只返回池信息；原本尚未上线的 `/transit/quote` 已移除，不开放完整交易响应。
不实现跨链交易接口。旧 Java 的 V4 目录与限价单等业务接口已停止；当前分支的 [Worker](../docs/trading/swap-aggregator/pool-sources.md) 已改用 Graph/Transit，生产前端未发布。

## 请求规则

- 两个上游共用每个**直连来源 IP 平均 60 次/分钟**的额度，允许瞬时积压 5 次并立即处理；超限返回 429 与 `Retry-After: 1`。不是每个自然分钟重新计数。预检和健康检查不计入额度。
- 用户已选择暂不信任转发头。经过 CDN/负载均衡器的用户会按源站看到的转发节点 IP 共享额度，当前不能称为按每个终端用户 IP 限流。
- CORS 允许无凭据跨域请求，允许 `Content-Type`；成功、错误和限流响应均带跨域头。
- Graph 不缓存；Transit 对成功非空的归一化池身份缓存 15 秒，按全部六个参数隔离，最多 32 条，命中不续期。不缓存金额报价、空结果或错误；浏览器响应仍为 `no-store`。两者均不自动重试。Graph 连接超时 3 秒，读写间隔超时 10 秒；Transit 上游总期限 10 秒、响应上限 2 MiB，调用方取消时中断上游。
- 请求正文最大 64 KiB；上游 HTTPS 开启证书校验及 SNI。客户端认证头、Cookie 不透传，上游 Cookie 不发回浏览器。
- Graph 使用服务器保存的 API Key；未配置时返回 503。免费额度和上游限速仍适用，反代不取消这些限制。
- 服务器没有 IPv6 出口；Graph 使用本机 `127.0.0.53` DNS、仅解析 IPv4，避免间歇性 502。上游域名固定，不接收请求中的任意 URL。
- 访问日志只记录 IP、方法、路径、状态及耗时，不记录查询参数、正文或认证头。日志轮转见 [logrotate.conf](proxy/logrotate.conf)。

## 本地验证

需要 Node、Nginx 和 OpenSSL。使用本地 HTTPS 模拟上游及临时测试证书，不读取用户 PEM、API Key 或环境文件，不联系真实服务器或真实上游。

```powershell
node backend/scripts/test-proxy.mjs <nginx可执行文件路径> <openssl可执行文件路径>
node --test backend/scripts/test-transit.mjs
powershell -NoProfile -File backend/scripts/deploy.ps1
```

前两条验证真实 Nginx→本地解析服务→模拟 HTTPS 上游，以及协议提取、去重与错误边界；临时证据存入 `.tmp/backend-proxy/`，结束后关闭测试服务。
部署命令默认仅显示上传清单，不联网。Windows 本地验证不能替代 Ubuntu systemd、Unix socket 及真实 CDN 验收。
真实官方 API 只读采样：`node backend/scripts/validate-transit.mjs --live`；按顺序请求四个 Robinhood/BSC 样本，记录裁剪前后大小并重算 V4 PoolId。依赖仓库已有的 viem，仅用于本地验证，不上传到服务器。
线上同组采样：追加 `--base-url https://api.muskswap.club`，不会读取或输出服务端 Graph 凭据。

## 服务器配置与首次切换

运行目录 `/opt/muskswap-backend`；systemd 服务为 `muskswap-proxy` 和 `muskswap-transit`，均使用 `www-data`。
Nginx 仍只公开 18064；解析服务只监听 `/run/muskswap-transit/api.sock`，不增加公开端口。
上传只覆盖公开配置；下列服务器文件不上传、不覆盖、不提交 Git：

| 服务器文件 | 作用 |
| --- | --- |
| `/etc/muskswap-proxy/graph-auth.conf` | `map $host $graph_authorization` 设置默认认证头 `Bearer <API Key>`；空字符串表示暂不启用 Graph |
| `/etc/muskswap-proxy/trusted-proxies.conf` | 当前仅保留注释，不设置可信代理或转发头；按直连来源 IP 限流 |

这两个文件由管理员在服务器本机配置，目录/文件分别建议 `root:www-data 0750/0640`。不要将实际值粘贴到对话或日志，也不要运行 `nginx -T` 输出完整配置。
将来如启用真实客户端 IP，需另行核验可信转发链。不能使用 `0.0.0.0/0`，也不能把域名解析出的边缘节点 IP 直接当作可信回源 CIDR。
Graph 初次配置工具：`node --env-file=<本机凭据文件> backend/scripts/configure-graph.mjs --apply`，变量名为 `SUBGRAPH_TEST_API_KEY`；只通过 SSH 标准输入安装，不回显。更新后校验并重载代理才生效。

首次部署顺序：

1. 域名 HTTPS 回源至 18064；CDN 透传 `OPTIONS`、`Content-Type` 和反代返回的 CORS 头，不缓存 `/graph/*`、`/pools/quote`。配置上述服务器文件。
2. 新服务器使用 [bootstrap.sh](scripts/bootstrap.sh) 安装 Nginx 和独立 Node 24（校验官方 SHA256）。在服务器通过 `sudo bash` 执行，不启动发行版默认 Nginx，不覆盖全局 Node；当前服务器已完成，无需重复安装。
3. 不把新服务当作旧 Java 目录使用；前端 Worker 的 Graph/Transit 来源配置及验证见池来源文档。
4. 仅首次替换 Java 时记录并停止准确目标进程，保留 JAR，不影响 9999/7878。当前已完成；恢复参数仅存服务器 `/opt/muskswap-backend/rollback/java-18064.json`（root 0600），不下载、不提交或展示其内容。
5. 执行上传部署：

```powershell
powershell -NoProfile -File backend/scripts/deploy.ps1 -Apply
```

脚本只将指定公开文件上传到独立临时目录，通过 SSH 使用已有 PEM（仅传文件路径）。主机公钥锁定在 [known_hosts](proxy/known_hosts)，不自动接受变更。
服务器脚本先校验 Nginx 和 Node 语法，再切换 `current`，启动解析服务并检查 Unix socket 健康，再重载或启动 Nginx；失败时尝试恢复此前两个服务的配置与启停状态。**首次替换 Java 时，Java 的恢复仍需按第 4 步记录人工处理**。
若 18064 仍被其他进程占用，脚本直接退出，不会自行停止原服务。上传目录仅在成功后清理；配置版本留在服务器 `releases/`，验收后保留当前及上一版本即可。

域名验收：两个健康路径返回代理标识；Graph `_meta` 查询正常、Transit 样本只返回池信息；浏览器 POST 预检通过；同一直连来源触发 429，不受伪造转发头影响；确认其他端口服务仍正常。

## 数据使用边界

- 当前子图表只覆盖四条链的 Uniswap V2/V3/V4，不代表所有 DEX，也不包含 Robinhood。
- 子图可能有索引延迟。此前核对发现 BSC V4 的 `feeTier` 不能直接视作初始化时的 PoolKey 费率；接入 Worker 时仍需按各子图字段核验，反代不修正字段语义。
- Transit 只提供此次金额下的路线池线索，非全量目录；字段语义、缺失处理与后续链上核验见 [transit.md](transit.md)。裁剪减少下行数据量，不缩短上游寻路耗时，也不是前端报价速度承诺。

参考：[Nginx HTTP 反代](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)、[限流](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html)、[真实 IP](https://nginx.org/en/docs/http/ngx_http_realip_module.html)、[Transit 聚合报价](https://docs.transit.finance/reference/api-reference/transit-swap-aggregation)。
