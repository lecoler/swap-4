# 候选服务服务器

应用核验日期：2026-10-21。Nginx/HTTPS、v3 报价、RPC 均衡、独立子图后台补池、MySQL 8.0.37 与 Redis 6.0.16 已部署。公开业务仅 `/v3/quote`，v2 和健康接口已移除；BSC EI/EO 及五币 10 USDT EI 流已验收。Uniswap 来源认证已启用，PGP 不接入；本次不发布静态站点。数据库及主机配置沿用现有值。

七天历史路线缓存已随后端部署，复用现有 Redis 6.0 的 `SET PX` 与 Lua 原子旧写保护，不新增表或修改凭据。新客户端以 `history:true` 在同一 v3 流订阅路线；前端代码和构建已接入，静态站点仍需单独发布。缓存、连续子路径和重报语义见[历史报价](../../docs/trading/swap-aggregator/backend-candidate-service-plan.md#七天历史报价)。

[首报、共享调度与入口规则](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md)的后端及 Nginx 已发布核验：已知池首报、共享发现、两个常驻计算线程和流式背压生效；v2 取消全局 32 并发，启用真实客户端 IP 限流及候选专属来源规则。BSC Pancake V2 地址及部署修订已同步[当前链级部署配置](../../docs/trading/swap-aggregator/bsc.md#v2-有效入金)，其余线上程序保持原版本；MySQL TLS、Redis 和 EI/EO 流已通过部署检查。前端客户端改动仍需静态站点发布；公网冷首批仍受来源、深度读取及网络影响，不保证一秒完成。

线上已使用身份哈希复用、按目录批次独立启动深度及按实际使用状态判定计算过期；连接范围已移入两个常驻 `WorkerThread`，重复池处理合并、首批 I/O 让出及统一 5 秒缓存已发布，服务与线程产物哈希已核对。五个 BSC 币对的 10 USDT EI 公网流已验证首批及后续候选，首次查询仍可能超过一秒；本机开发 Origin 已通过。排查速度时分别测主线程整理、深度等待、线程计算与公网交付，不能仅凭线程数量或健康检查认定性能正常。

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
- MySQL 应用连接已核验 TLS，Redis 已核验认证和读写；两个数据库服务、应用和防火墙均已启用开机启动。应用使用独立 Node 24.22.0，非 root 用户运行。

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

采用 Ubuntu Nginx 和 Certbot webroot。`api.muskswap.ai` 与 `fafafa.muskswap.ai` 使用独立证书，当前到期日分别为 2027-01-15、2027-01-18；证书、ACME 账户及私钥仅保留在服务器 `/etc/letsencrypt`，不下载或提交。

`certbot.timer` 已启用并随开机启动，定期检查是否需要续签；成功续签后执行 `/etc/letsencrypt/renewal-hooks/deploy/muskswap-nginx`，先验证 Nginx 配置，再重载证书。测试续签已成功，重载脚本已单独验证。续签依赖域名仍指向本机及公网 80 可达；不得缓存或封禁 `/.well-known/acme-challenge/`。

| 入口 | 当前含义 |
| --- | --- |
| `POST /v3/quote` | 流式反代至 18066，返回胜出 plan 和数量；关闭缓冲/缓存，应用不可用时返回 503 |
| `OPTIONS /v3/quote` | 复用生产/本地 Origin 规则，合法预检返回 204 |
| v2、`/health`、`/v3/health` | 已移除，返回 404；存活由服务器进程状态及实际业务验证 |

使用候选专属 [来源过滤](deploy/candidate-request-filter.conf)、[CORS](deploy/candidate-cors.conf) 与 `10r/s burst=10 nodelay`，仅候选 POST 消耗额度，443/9999 共享。超限返回 429、`Retry-After: 1` 及合法来源 CORS；已移除全局 32 并发。来源名单及拒绝语义统一见[入口规则](../../docs/trading/swap-aggregator/backend-candidate-service-optimization.md#v3-ip-限流与请求来源限制)，来源头不是身份认证。访问日志不记录查询参数、请求体或凭据。旧 `api.muskswap.club` 服务保留运行。

`api.muskswap.ai` 经过 `asiagoogleantiddoscdn.com`，当前实测回源地址为 `182.16.12.162`、`182.16.28.82`、`182.16.51.34`。本机与服务器两个出口的正常/伪造头对照确认：这些节点把客户端出口 IP 追加到 `X-Forwarded-For` 最后一项。[candidate-real-ip.conf](deploy/candidate-real-ip.conf) 仅在候选 location 信任上述精确地址，使用 `real_ip_recursive off` 读取最后一项；不采用调用方伪造的前缀或其他 IP 头。访问日志记录恢复后的客户端及原始连接 `peer`，公网已核验 400/429 使用同一客户端额度。

该名单来自实际观察，不是 CDN 官方完整地址范围。CDN 增加或更换回源地址时，未知地址仍按连接 IP 计数，可能使该出口用户共用额度；须重新做正常/伪造头对照，核验后更新精确名单。不得直接信任整网段、任意转发头或自动把新出现的地址加入信任。用户经 VPN 或共享公网出口访问时，本来就共享该出口的 IP 额度。健康检查及其他站点不启用此真实 IP 配置。

### 7878 应用域名

`https://fafafa.muskswap.ai` 通过独立站点 `/etc/nginx/sites-available/muskswap-fafafa` 转发到 `http://127.0.0.1:7878`，保留请求路径、参数、Cookie 和 Authorization。HTTP 除 ACME 验证外返回 308 跳转 HTTPS。配置见 [fafafa-https.conf](deploy/fafafa-https.conf)，支持 WebSocket 升级头；不套用候选接口的来源过滤、CORS、IP 限流或真实 IP 配置。

该域名当前直接连接 Nginx，转发的客户端 IP 由 `$remote_addr` 设置，HTTPS 协议及域名由 Nginx 填写；访问日志不记录查询参数、请求体或认证头。7878 应用自行负责登录和业务权限。根路径 `/` 目前由 Java 应用返回 404，已验证 HTTPS 状态与响应体和直连 7878 一致；实际页面/API 路径由该应用提供。

该证书复用 `certbot.timer` 和上述续签重载钩子，续签保留 HTTP webroot 路径；模拟续签和钩子重载均已验证通过。只复验此证书可运行 `certbot renew --dry-run --cert-name fafafa.muskswap.ai`；当前 Certbot 1.21 的模拟续签不执行部署钩子，钩子另行执行验证。

## 进程保活

继续使用 `muskswap-candidate.service`：非 root 用户 `muskcandidate`、`Restart=on-failure`、`RestartSec=5`，开机自启；没有切换 PM2。Node 保持单实例和两个计算线程。已受控终止主进程验证自动恢复，状态通过 `systemctl status muskswap-candidate` 查看；部署使用无效业务请求的预期 400 及真实报价流验收，不提供健康接口。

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

脚本只上传列明的公开 Nginx 配置和脚本，不上传环境文件或密钥，不安装数据库、不启用候选应用、不广播链上交易。证书存在时不强制重签。禁止使用固定指向旧服务器的 `backend/deploy.ps1` 部署此服务。

运维检查：`nginx -t`、`systemctl status certbot.timer`、`certbot renew --dry-run --cert-name api.muskswap.ai`；不输出完整 Nginx 配置或私密环境文件。

数据库及应用安装使用 [deploy-service.mjs](deploy/deploy-service.mjs)；具体参数见[运行说明](README.md#安装与发布)。应用目录 `/opt/muskswap-candidate/current`，数据库数据目录 `/var/lib/muskswap-mysql`；运行配置仅在服务器私密目录中由程序读取。`--apply-code` 仅发布构建产物并保留现有配置；需要重新生成应用配置时才用 `--apply-app`，均不重配数据库。

各链 RPC 变量支持英文逗号分隔；按最少在途任务选择节点，同负载轮询，正常调用不额外探测，故障节点独立冷却并接续。已配置 1、56、8453、42161、4663、196。前端产品六链统一接入 v3，固定路线仍由前端刷新；接入测试、各链只读验证和静态站点发布分别核对，不能据此承诺任意代币可成交。
