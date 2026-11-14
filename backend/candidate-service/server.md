# 候选服务服务器

应用核验日期：2026-11-14。Nginx/HTTPS、v3 报价、RPC 均衡、独立子图后台补池、MySQL 8.0.37 与 Redis 8.10.2 已部署。公开业务仅 `/v3/quote`，v2 和健康接口已移除；BSC EI/EO 及五币 10 USDT EI 流已验收。报价批次分割、有限故障恢复、分类诊断及地址校验已发布，规则见[报价分批与故障恢复](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#报价分批与故障恢复)。第三方跨实例共享、GoPlus 业务状态校验、连续 429 退避和 Pancake 有界后台完成已发布，边界见[第三方发现与调度](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md#第三方发现与刷新)。Uniswap 来源认证及 [X Layer DexPaprika 池来源](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#dexpaprika-x-layer-池来源)已启用，PGP 不接入；静态站点版本独立核验。数据库网络、认证与容量配置沿用现有值。

七天历史路线缓存已随后端部署，使用 Redis 的 `SET PX` 与 Lua 原子旧写保护，不新增表或修改凭据。新客户端以 `history:true` 在同一 v3 流订阅路线；前端代码和构建已接入，静态站点仍需单独发布。缓存、连续子路径和重报语义见[历史报价](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#七天历史报价)。

历史晚到交付与 `HISTORY_READ` 分支诊断已部署，线上已验证超过 150ms 的历史仍能在实时首报前交付；实时首报或流结束后不再补发。存储读取失败仍独立降级，不阻塞实时报价。该修复不改变七天路线保存、五秒状态/报价有效期及前端固定重报契约。

Redis 的 `bulk-read`、`bulk-write`、`history` 三连接隔离、SQL 结果不等待回填、目录完整在途合并及按耗时让出 I/O 已部署。身份校验、目录整理与候选规范哈希已移入 Worker，当前为两个路线线程和一个准备线程；纯计算模块不加载数据库客户端。主线程保留共享 I/O 与缓存记账，应用与线程产物哈希一致。同输入六币的连接池和候选组摘要保持一致，BTCB 和五个样本币的 10 USDT EI 公网首次及重复请求均返回 history、有效报价和结束事件，ai/club 来源通过。实现契约见[存储与入口](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#存储与入口)。

此次验收窗口未出现 Redis 超时重连、history 读取失败或计算线程异常退出；Nginx 和后台管理进程未重启。BTCB 的 OOG 拆批恢复后完成评估，全流仍有链上报价长尾；部分来源未完成时正常声明 `sourcesComplete:false`，不伪装为全部来源成功。业务缓存保持五秒、history 七天，不增加请求排队，不改变有效池和候选路线范围；短时验收不代表长期负载下不会再次出现超时。

固定内盘直连及普通段目录状态范围筛选已部署，处理边界见[当前代码流程](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md#当前代码流程)。公网已核验新旧 Genius 双向 EI/EO 和 USDT 中转请求完整结束；本次仅更新候选应用构建，合约、前端配置和共享池身份目录保持原有契约。首报与整流耗时分别记录，不能推广为所有普通币的来源都能在相同时间内完成。

[首报、共享调度与入口规则](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md)的后端及 Nginx 已发布核验：已知池首报、共享发现、两个路线线程和一个准备线程和流式背压生效；v2 取消全局 32 并发，启用真实客户端 IP 限流及候选专属来源规则。BSC Pancake V2 地址及部署修订已同步[当前链级部署配置](../../docs/trading/swap-aggregator/bsc.md#v2-有效入金)，其余线上程序保持原版本；MySQL TLS、Redis 和 EI/EO 流已通过部署检查。前端客户端改动仍需静态站点发布；公网冷首批仍受来源、深度读取及网络影响，不保证一秒完成。

线上已使用身份哈希复用、按目录批次独立启动深度及按实际使用状态判定计算过期；连接范围与目录准备在常驻 `WorkerThread` 中执行，重复池处理合并、首批 I/O 让出及统一 5 秒缓存已发布，服务与线程产物哈希已核对。五个 BSC 币对的 10 USDT EI 公网流已验证首批及后续候选，首次查询仍可能超过一秒；本机开发 Origin 已通过。排查速度时分别测主线程整理、深度等待、线程计算与公网交付，不能仅凭线程数量或健康检查认定性能正常。

## 主机与网络

| 用途 | 公网 SSH 地址 | 实测内网地址 | 配置 |
| --- | --- | --- | --- |
| 应用与 Nginx | 119.8.120.179 | 192.168.0.104 | Ubuntu 22.04.5，4 核，约 8GB RAM，197GB 磁盘 |
| MySQL/Redis | 119.8.61.95 | 192.168.0.234 | Ubuntu 22.04.5，4 核，约 8GB RAM，197GB 磁盘 |

两台内网地址与最初提供的对应关系相反，以实测结果为准。安装前各空余约 185GB 磁盘，内网 ping 平均约 0.6ms；这不代表报价或数据库压力测试结果。

- SSH：root，22；本机密钥路径 `C:\Users\WINDOWS\Downloads\mi\muskKey.pem`。仅供 SSH 使用，不读取、复制或上传私钥。已收紧该文件权限，使 OpenSSH 可使用。
- 主机公钥固定于 [known_hosts](deploy/known_hosts)，使用 StrictHostKeyChecking；变化时停止核对。
- 应用 ED25519 指纹：`SHA256:iFOYAC+7KcjkjRjMWnKTFlHa+qmh+dElY92QCxnzY1g`。
- 数据库 ED25519 指纹：`SHA256:27nqVd7tqRTm//smySPtWockpJ8alRHyqp8KHazO/Pg`。
- Nginx 为 `api.muskswap.ai` 提供 80、443、9999 入口；80 保留 ACME 验证，其余请求重定向 HTTPS。443 和 9999 都提供 TLS。`fafafa.muskswap.ai` 解析至应用公网 `119.8.120.179`，使用独立的 80/443 站点代理本机 7878。
- 公网 443 已验证；9999 的本机/内网 TLS 可用，公网 TCP 超时，需在云网络配置核对 TCP 9999 入站规则。普通 HTTPS 域名使用 443，不依赖 9999。
- MySQL 与 Redis 均监听 `127.0.0.1` 和 `192.168.0.234`，端口分别为 3306、6379；防火墙仅允许本机和应用 `192.168.0.104` 访问两个端口。应用监听 `127.0.0.1:18066`，由 Nginx 转发。
- 数据库服务器本机使用 `candidate` 账号及现有密码连接上述地址；MySQL 使用 TCP、TLS 和 `/var/lib/muskswap-mysql/ca.pem` 校验 CA，权限仍仅为 `muskswap_candidates.*` 的 SELECT/INSERT/UPDATE。Redis 使用 ACL 用户 `candidate`，仍只允许既有命令与 `candidate:*` 键。本机两地址及应用内网连接均已验证；未新增公网访问或免密权限。
- MySQL 应用连接已核验 TLS，Redis 已核验认证和读写；两个数据库服务、应用和防火墙均已启用开机启动。应用使用独立 Node 24.22.1，非 root 用户运行。

Redis 使用官方签名 APT 包 `6:8.10.2-1rl1~jammy1`，由 `muskswap-redis.service` 运行 `/usr/bin/redis-server`；发行版默认 `redis-server.service` 保持 masked。运行进程不再动态加载旧的系统 Lua/bitop/cjson，修复此前 Redis 主包有补丁、动态 Lua 依赖却未修复的缺口。保留原 ACL、1536MB/LRU、不持久化及五秒业务缓存规则；重启会丢失 Redis 内存数据（含七天历史路线），池目录仍在 MySQL。独立 Redis 安装/升级入口见[安装与发布](README.md#安装与发布)，不能用完整数据库重配来代替 Redis 升级。

MySQL 8.0.37 按用户决定暂缓升级，不表示没有已知漏洞；其独立安装目录自带 OpenSSL 3.0.13，系统 OpenSSL 升级不会修复该副本。后续升级需单独安排，并覆盖 `muskswap_candidates`、`routefi`、`routefi_admin` 的备份与兼容性验证。

运行时安全核验：2026-10-23 已校验官方安装包并将实际服务进程升级至 `/opt/muskswap-runtime/node-v24.22.1-linux-x64/bin/node`，包含官方 [2026-10-21 安全更新](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)。仅切换 `/opt/muskswap-runtime/node` 并重启 `muskswap-candidate`；计算线程、数据库连接及 EI/EO 报价已核验，Nginx 与 Java 进程未重启。24.22.0 目录仅作为回滚点保留，代码发布不自动升级 Node。应用服务器未发现 PHP 安装包、常见路径下的 PHP 可执行文件或 PHP 运行进程；此检查不代表全主机无漏洞。

## 数据库管理账号

数据库所有者使用独立账号 `muskswap_admin`，配置 `127.0.0.1`、`localhost` 和应用服务器内网 `192.168.0.104` 三个 Host，均要求 TLS，使用同一管理密码。按所有者要求授予 `ALL PRIVILEGES ON *.* WITH GRANT OPTION`，包含业务库、系统库、账号管理和授权权限。候选服务继续使用 `candidate` 及原有受限权限，不使用管理账号。

Navicat 的 SSH 页填写数据库服务器 `119.8.61.95:22`、用户 `root`、原 PEM 密钥；MySQL 常规页填写 `127.0.0.1:3306`、用户 `muskswap_admin`，启用 SSL。需要验证 CA 时，将数据库服务器的 `/var/lib/muskswap-mysql/ca.pem` 下载到运行 Navicat 的电脑，再选择该本地证书文件，不能直接填写服务器的 Linux 路径。账号只要求 SSL，不要求客户端证书或客户端私钥。

密码由程序保存在当前工作电脑的 `backend/.env` 的 `CANDIDATE_MYSQL_ADMIN_PASSWORD`，账号名保存在 `CANDIDATE_MYSQL_ADMIN_USER`，由所有者自行在本机编辑器查看。只复制密码值，不包含变量名、等号或两端的双引号；不能使用 `CANDIDATE_MYSQL_PASSWORD`（它属于应用账号）。其他电脑的环境文件不会自动同步。SSH 隧道、MySQL 账号认证和 TLS 是三层不同设置。

管理员报 1045 时，先运行只读验证 `node backend/candidate-service/deploy/manage-credentials.mjs --check-admin`。程序使用当前本机管理密码检查服务端 TLS 登录，输出成功状态及 MySQL 错误码，不输出密码，不换密或重启服务。账号要求 SSL，因此密码正确但不使用 TLS 时也可能报 1045；TLS 登录通过后，应核对 Navicat 的 SSH 目标、密码来源和保存的 SSL 设置，而不是扩大数据库公网访问或重新授权。

应用服务器上的 Java 管理程序可直连 `192.168.0.234:3306/routefi_admin`，使用 `muskswap_admin`、原管理密码及 `sslMode=REQUIRED`；MySQL 匹配的是 `muskswap_admin@192.168.0.104`。该来源的完整管理授权、TLS 登录及临时库建库建表/增删改查已实测通过，未使用 TLS 和错误密码的连接被拒绝。来源授权不扩展到其他 IP 或 `%`，无需改变现有数据库防火墙。

`node backend/candidate-service/deploy/manage-credentials.mjs --grant-admin-app` 为固定的应用内网来源补充管理授权并验证，不轮换密码、不修改本机配置或重启服务。`--check-admin-app` 仅复验应用服务器实际内网连接、`routefi_admin` 访问、管理权限和认证拒绝；会创建独立随机命名的临时测试库并清理，不改业务表。两个入口复用现有 SSH 和凭据传输工具，仅输出状态，管理密码不落盘到应用服务器。

换密工具 [manage-credentials.mjs](deploy/manage-credentials.mjs) 默认只预览；仓库根目录运行：

```powershell
node backend/candidate-service/deploy/manage-credentials.mjs --apply
```

`--apply` 生成三份独立随机密码，轮换 MySQL/Redis 的 `candidate`，并为上述三个 Host 创建或换密 `muskswap_admin`。工具仅上传明确列出的维护脚本，凭据通过 SSH 标准输入传输；更新服务器私密配置和本机 `backend/.env`，保留其他变量。Windows 下本机文件仅当前用户、Administrators 和 SYSTEM 可读写；管理凭据不进入候选应用配置或部署包。其他 Java 程序的管理密码配置需随管理密码轮换同步更新，不由此工具自动修改。

维护期间短暂停止并启动候选服务、重启 Redis，关闭旧认证连接；Redis 缓存会重新预热，MySQL 持久数据保留。不发布业务代码、不重启 MySQL、不修改 SSH 或防火墙。验收包括旧密码拒绝、新密码连接、管理员建库建表及增删改查、应用账号仍不能建库、Redis 键范围，以及现有服务端存储和候选流检查。

中途中断时，`backend/.env.credentials-rotation` 保存受限权限的恢复状态，由程序使用，不打印或人工复制；`--resume` 继续同步同一组密码，`--verify` 仅复验已切换状态。全部验收通过后删除恢复文件。不要在切换未完成时删除该文件，也不要在同时运行其他部署的情况下换密。

## HTTPS 与续签

采用 nginx.org 官方稳定版 **Nginx 1.30.6**（Ubuntu 22.04 软件包 `1.30.6-1~jammy`）和 Certbot webroot。`api.muskswap.ai` 与 `fafafa.muskswap.ai` 使用独立证书，当前到期日分别为 2027-01-15、2027-01-18；证书、ACME 账户及私钥仅保留在服务器 `/etc/letsencrypt`，不下载或提交。

Nginx 运行时由官方签名 APT 源维护：[nginx-stable.list](deploy/nginx-stable.list) 对应 `/etc/apt/sources.list.d/muskswap-nginx.list`，[nginx-stable.pref](deploy/nginx-stable.pref) 对应 `/etc/apt/preferences.d/muskswap-nginx`，仅优先选择 nginx.org 的 Nginx 包。公钥位于 `/usr/share/keyrings/muskswap-nginx-archive-keyring.gpg`，按[官方安装说明](https://nginx.org/en/linux_packages.html#Ubuntu)核验签名指纹；软件源不等于自动执行升级。1.30.6 包含[官方安全公告](https://nginx.org/en/security_advisories.html)列出的对应修复，后续升级仍需实际版本与业务验收。

保留 `/etc/nginx/nginx.conf`、`conf.d`、`sites-enabled` 结构及 `www-data` 工作用户，报价、后台代理、限流、来源、缓存和证书参数继续使用原配置；API 站点额外补齐下述 HTTPS ACME 验证路径。原 Ubuntu 的 GeoIP2、图像过滤、XSLT、mail、stream 动态模块没有被当前站点使用，已移除对应旧包和加载链接；不得把旧版 `.so` 直接加载到新版。官方包自带的示例 `conf.d/default.conf` 不启用，避免覆盖现有站点行为。

仍由 `nginx.service` 管理，覆盖配置 [nginx-systemd.conf](deploy/nginx-systemd.conf) 部署到 `/etc/systemd/system/nginx.service.d/muskswap.conf`：启动和重载前检查配置，停止使用 QUIT，最多等待 75 秒让现有流结束。二进制升级采用已验证的 USR2/WINCH/QUIT 交接，并检查 systemd 跟踪的新主进程及实际 `/proc/<PID>/exe`；`nginx -v` 或仅 reload 不能单独证明运行进程已升级。受限恢复包及升级前配置保存在服务器 `/root/muskswap-nginx-1.30.6/`，不含应用环境文件；恢复时需同时匹配软件包、动态模块和配置，不能只切换一个二进制。Node.js 与 Java 服务独立管理。

`certbot.timer` 已启用并随开机启动，定期检查是否需要续签；成功续签后执行 `/etc/letsencrypt/renewal-hooks/deploy/muskswap-nginx`，先验证 Nginx 配置，再重载证书。测试续签已成功，重载脚本已单独验证。续签依赖域名仍指向本机及公网 80 可达；不得缓存或封禁 `/.well-known/acme-challenge/`。

API 的 HTTP 与 HTTPS 站点均从 `/var/lib/letsencrypt` 提供 `/.well-known/acme-challenge/`。CDN 可将公网 HTTP 验证请求转至 HTTPS 源站；只在 80 端口开放该路径会导致 CA 收到 404。该目录不套用报价来源限制，不修改 `/v3/quote` 路由，缺失文件仍返回 404。修正后公网 HTTP/HTTPS 文件读取、两个域名的模拟续签及重载钩子均已核验。手动执行 Certbot 1.21 模拟续签时可加 `--no-random-sleep-on-renew`，避免误将默认随机等待判为验证超时；定时续签保持原调度。

| 入口 | 当前含义 |
| --- | --- |
| `POST /v3/quote` | 流式反代至 18066，返回胜出 plan 和数量；关闭缓冲/缓存，应用不可用时返回 503 |
| `OPTIONS /v3/quote` | 复用生产/本地 Origin 规则，合法预检返回 204 |
| `GET /solana/token`、`GET /solana/security` | 已部署的固定上游 Solana 元数据/风险代理；参数、缓存及发布边界见 [Solana 文档](../../docs/trading/solana/README.md#元数据与风险代理) |
| v2、`/health`、`/v3/health` | 已移除，返回 404；存活由服务器进程状态及实际业务验证 |

使用候选专属 [来源过滤](deploy/candidate-request-filter.conf)、[CORS](deploy/candidate-cors.conf) 与 `10r/s burst=10 nodelay`，报价 POST、页面配置及 Solana 代理 GET 共用额度，443/9999 共享。超限返回 429、`Retry-After: 1` 及合法来源 CORS；已移除全局 32 并发。来源名单及拒绝语义统一见[入口规则](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md#v3-ip-限流与请求来源限制)，来源头不是身份认证。访问日志不记录查询参数、请求体或凭据。旧 `api.muskswap.club` 服务保留运行。

`api.muskswap.ai` 经过 `asiagoogleantiddoscdn.com`，当前实测回源地址为 `182.16.12.162`、`182.16.28.82`、`182.16.51.34`。本机与服务器两个出口的正常/伪造头对照确认：这些节点把客户端出口 IP 追加到 `X-Forwarded-For` 最后一项。[candidate-real-ip.conf](deploy/candidate-real-ip.conf) 仅在候选 location 信任上述精确地址，使用 `real_ip_recursive off` 读取最后一项；不采用调用方伪造的前缀或其他 IP 头。访问日志记录恢复后的客户端及原始连接 `peer`，公网已核验 400/429 使用同一客户端额度。

该名单来自实际观察，不是 CDN 官方完整地址范围。CDN 增加或更换回源地址时，未知地址仍按连接 IP 计数，可能使该出口用户共用额度；须重新做正常/伪造头对照，核验后更新精确名单。不得直接信任整网段、任意转发头或自动把新出现的地址加入信任。用户经 VPN 或共享公网出口访问时，本来就共享该出口的 IP 额度。健康检查及其他站点不启用此真实 IP 配置。

### 7878 应用域名

`https://fafafa.muskswap.ai` 通过独立站点 `/etc/nginx/sites-available/muskswap-fafafa` 转发到 `http://127.0.0.1:7878`，保留请求路径、参数、Cookie 和 Authorization。HTTP 除 ACME 验证外返回 308 跳转 HTTPS。配置见 [fafafa-https.conf](deploy/fafafa-https.conf)，支持 WebSocket 升级头；不套用候选接口的来源过滤、CORS、IP 限流或真实 IP 配置。

该域名的 HTTPS 站点单独设置 `client_max_body_size 100m`，请求体上限为 100 MiB（104,857,600 字节），包含文件和 multipart 表单开销，超出时 Nginx 返回 413。此设置不影响其他域名，报价接口仍保留 256 KiB 上限；7878 应用自身的文件大小、类型及业务权限限制由该应用管理。

入口上传验收使用 `node deploy/verify-edge.mjs --upload-limits-public`；服务器可用 `--upload-limits-local` 绕过公网网络并保留证书校验。工具向不存在的业务路径发送 100 MiB 请求体，验证可进入上游、超过上限 1 字节被拒绝，并复验报价请求体上限；不会创建业务文件，不代表登录后的业务上传、文件类型或存储权限已验收。

该域名当前直接连接 Nginx，转发的客户端 IP 由 `$remote_addr` 设置，HTTPS 协议及域名由 Nginx 填写；访问日志不记录查询参数、请求体或认证头。7878 应用自行负责登录和业务权限。根路径 `/` 目前由 Java 应用返回 404，已验证 HTTPS 状态与响应体和直连 7878 一致；实际页面/API 路径由该应用提供。

该证书复用 `certbot.timer` 和上述续签重载钩子，续签保留 HTTP webroot 路径；模拟续签和钩子重载均已验证通过。只复验此证书可运行 `certbot renew --dry-run --cert-name fafafa.muskswap.ai`；当前 Certbot 1.21 的模拟续签不执行部署钩子，钩子另行执行验证。

## 进程保活

RPC 持续故障隔离、后台恢复检查和 Redis 重启恢复已发布，规则与日志分类见[RPC 均衡与故障接续](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#rpc-均衡与故障接续)。已在真实暂停的 BSC 节点上验证隔离及服务重启后保留状态，公网 EI/EO 继续返回；节点恢复后的自动回归通过受控测试验证，不代表该暂停节点已恢复。运维记录不改变五秒业务缓存，不新增公开健康接口。

继续使用 `muskswap-candidate.service`：非 root 用户 `muskcandidate`、`Restart=on-failure`、`RestartSec=5`，开机自启；没有切换 PM2。Node 保持单实例、两个路线线程和一个准备线程。已受控终止主进程验证自动恢复，状态通过 `systemctl status muskswap-candidate` 查看；部署使用无效业务请求的预期 400 及真实报价流验收，不提供健康接口。

### 内存预算与观测

应用的 `MemoryMax=4G` 限制包含主线程、三个 Worker、Buffer 和其他进程内存；不预先占满 4 GiB。应用主机实际内存约 7.38 GiB，Java 后台常驻约 1 GiB，数据库在独立主机；按 4 GiB 应用预算仍为其他进程和系统留约 3.38 GiB，后续增加服务时需重新核算。

启动命令保持不设置全局 `--max-old-space-size`。同一 Node 24.22.1 在 4 GiB cgroup 下实测主线程 `heap_size_limit` 为 2,240 MiB；两个路线线程使用 `maxOldGenerationSizeMb:256`，各自总堆上限实测 448 MiB；准备线程使用老生代 128 MiB、年轻代 16 MiB 限制，总堆实测 152 MiB。四个堆合计 3,288 MiB，服务总额度内余约 808 MiB 供其他内存使用；这些是上限预算，不能相加当前使用量和上限。Node 版本或 cgroup 改动后须复验。

全局 `--max-old-space-size=2048` 会覆盖工作线程的独立老生代限制，即使 `execArgv:[]` 也不能保留原限制；已用同版本隔离探针验证。修改启动参数前必须同时核对工作线程实际堆上限，不能只检查主线程。

曾发生 V8 堆耗尽并以 `6/ABRT` 退出，systemd 随后自动恢复。原 2 GiB cgroup 下默认主线程总堆约 1,120 MiB；主机仍有可用内存不代表 V8 可越过自己的上限。扩大预算不能证明不存在对象积累，需结合自然流量观察 GC 后占用是否稳定。

`memory-monitor.ts` 启动时、每 60 秒及正常关闭时记录 `RUNTIME_MEMORY`：整个进程 RSS、主线程堆/external/ArrayBuffer、活动报价及计算数量；`workerMemory` 分别记录三个 Worker 的堆、major GC 和采样时间，不能再次累加进程 RSS。`lastMajorGcHeapUsedBytes` 是最近一次 major GC 观察回调取样，回调可能晚于实际 GC 结束；需结合 `lastMajorGcSampleAt` 判断新旧，不当作精确 GC 结束值。

计算线程退出记录 `COMPUTE_WORKER_EXIT`：`reason` 区分 `CANCELLED`、`TIMEOUT`、`SHUTDOWN`、`OUT_OF_MEMORY`、`BOOT_FAILED`、`UNCAUGHT_EXCEPTION` 和 `UNEXPECTED_EXIT`；同时记录白名单 `errorCode/errorName`、`exitCode`、线程及槽位编号、连续失败次数和恢复动作。任务存在时记录类型、链、池数、等待/执行/取消耗时；有内存采样时附最近堆用量、上限及 `memorySampleAgeMs`，该值不是退出瞬间峰值。新线程初始化后记录 `COMPUTE_WORKER_READY`。不输出任务正文、上游错误原文、地址、URL 或凭据。

旧实现把主动回收和异常退出累计到同一个进程计数，达到四次会重启整个服务；这不能据此判定为 OOM。当前恢复按[计算线程规则](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md#调度与计算线程)隔离，只有所有槽位持续不可用才记录 `COMPUTE_POOL_FAILED` / `ALL_WORKERS_UNRECOVERABLE`。判断是否为内存不足，优先看 `ERR_WORKER_OUT_OF_MEMORY` 或系统/cgroup OOM 证据，不仅凭退出码 1；服务和线程内存预算未因本次恢复修复扩大。

`resources` 只记录计数与任务年龄：来源结果/分页/币对缓存、共享任务及 RPC 队列、各链候选/连接范围缓存、池深度任务、待写库与历史写入、SQL/Redis 操作及超时次数。`mysqlWaiting` 包含超时后尚未取得连接的原驱动排队项；迟到连接立即归还，不再执行旧查询。日志不含请求参数、凭据或池对象，不强制 GC、不生成堆快照。

线上记录事件循环 P95/最大延迟和利用率，以及 `redisChannels`、`sharedReads`、`processing`、`cpuStages` 数值统计。Redis 失败日志区分操作自身 `TIMEOUT`、同连接重置 `REDIS_CONNECTION_RESET` 和离线 `REDIS_RECONNECTING`，带连接类别、操作阶段、键数量、在途数与耗时。`dispatchWaitMs` 仅衡量包装层到驱动调用的等待，不代表命令已经写入网络；结合事件循环延迟、阶段 CPU 耗时与 Redis 服务端延迟判断。`cacheFills` 记录在途/完成/失败/最大耗时，同时记录目录 SQL 共享计数及处理阶段 `maxItemMs`/`elapsedMaxMs`；`REDIS_CACHE_FILL_FAILED` 区分不阻止 SQL 数据交付的副本写入失败。`deploy/inspect-memory.mjs` 同时识别新旧连接类别，使用 `journalctl --all` 提取白名单字段，不输出键内容或原始错误正文。

只读汇总工具：`node backend/candidate-service/deploy/inspect-memory.mjs --since=<带时区的 ISO 时间> --output=.tmp/backend-candidates-validation/memory-audit.json`。报告包含 `workerLifecycle` 初始化、退出分类与池失效记录；旧版无分类的池失效标为 `LEGACY_UNCLASSIFIED`。复用固定 SSH 主机读取应用数值日志及数据库预编译语句统计，不访问环境文件内容、不输出 SQL 正文；数据库认证文件仅由 MySQL 客户端正常使用。

短期候选、连接范围、来源结果及分页/币对提示由 `cache-maintenance.ts` 每秒清理已过期引用，并在不同缓存所有者之间让出 I/O；5 秒有效期、原观测时间、池身份与数据库记录均不改变。写库确认去重表每批成功后保持最多 20,000 项，不等整轮写入空闲。

MySQL 维持 8 条连接和既有 128 项等待上限，预编译语句缓存明确为每连接 128 条（合计最多 1,024 条）；淘汰只关闭 SQL 语句，不删业务记录。`storage-io.ts` 对取连接及单次 SQL/事务批次分别设置 3 秒期限，SQL 超时销毁该连接与底层 socket，不复用未确定状态的事务。Redis 每次操作/批次同样为 3 秒；`redis-io.ts` 分别管理 `bulk-read`、`bulk-write`、`history` 三条连接，超时只销毁所属连接并结束其待响应操作，随后重连，不自动重放执行结果不确定的命令。离线仍快速失败，不新增业务等待队列；既有幂等持久化后续重试机制保持不变。五秒业务缓存、原始深度观测时间及七天历史期限均不改变。

v3 报价与 RPC 均衡于 2026-10-21 发布，旧 v2 已移除。服务器各链共 26 个配置节点中，25 个通过链 ID 与代码覆盖验证；Ethereum 第 2 个节点当次返回 HTTP 403，运行时隔离并接续其他节点，不据此修改用户凭据。该结果是发布时观测，不是永久可用性保证。

## 部署入口

在仓库根目录运行；默认只预览，`-Apply` 才执行已授权操作：

```powershell
./backend/candidate-service/deploy/deploy-edge.ps1 -Phase bootstrap -Apply
./backend/candidate-service/deploy/deploy-edge.ps1 -Phase certificate -Apply
./backend/candidate-service/deploy/deploy-edge.ps1 -Phase tls -Apply
```

部署 7878 应用的独立域名使用同一工具：

```powershell
./backend/candidate-service/deploy/deploy-edge.ps1 -Site fafafa -Phase bootstrap -Apply
./backend/candidate-service/deploy/deploy-edge.ps1 -Site fafafa -Phase certificate -Apply
./backend/candidate-service/deploy/deploy-edge.ps1 -Site fafafa -Phase tls -Apply
```

`-Site fafafa` 不重写候选 API 站点；首次先开放 ACME 验证，证书签发后启用 HTTPS。证书存在时 bootstrap 不覆盖已启用站点，配置更新直接运行 tls 阶段。新站点切换先执行 `nginx -t`，失败恢复该站点的先前配置，再平滑重载；不重启 7878 应用。

站点 bootstrap 在已有 Nginx 时复用当前运行时，不重新安装 `nginx-core`，避免把官方稳定版替换回 Ubuntu 包。无 Nginx 的旧式首次引导仍安装 Ubuntu 基础包；正式启用前须按本节的官方稳定版运行时要求迁移并验收。站点发布和应用代码发布均不自动执行运行时版本迁移。

脚本只上传列明的公开 Nginx 配置和脚本，不上传环境文件或密钥，不安装数据库、不启用候选应用、不广播链上交易。证书存在时不强制重签。禁止使用固定指向旧服务器的 `backend/deploy.ps1` 部署此服务。

运维检查：`nginx -t`、`systemctl status certbot.timer`、`certbot renew --dry-run --cert-name api.muskswap.ai`；不输出完整 Nginx 配置或私密环境文件。

数据库及应用安装使用 [deploy-service.mjs](deploy/deploy-service.mjs)；具体参数见[运行说明](README.md#安装与发布)。应用目录 `/opt/muskswap-candidate/current`，数据库数据目录 `/var/lib/muskswap-mysql`；运行配置仅在服务器私密目录中由程序读取。`--apply-code` 仅发布构建产物并保留现有配置；需要重新生成应用配置时才用 `--apply-app`，均不重配数据库。

各链 RPC 变量支持英文逗号分隔；按最少在途任务选择节点，同负载轮询，正常调用不额外探测，故障节点独立冷却并接续。已配置 1、56、8453、42161、4663、196。前端产品六链统一接入 v3，固定路线仍由前端刷新；接入测试、各链只读验证和静态站点发布分别核对，不能据此承诺任意代币可成交。
