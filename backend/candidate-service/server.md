# 候选服务服务器

应用核验日期：2026-10-20。Nginx/HTTPS、候选应用、独立子图后台补池、MySQL 8.0.37 与 Redis 6.0.16 已部署。六链 EI/EO 候选流与实际 LayeredPathQuoter 已验证，当前分支已启用前端接入，静态站点尚未发布。Uniswap 来源认证已启用；PGP 不接入。数据库及主机配置沿用现有值。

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
- `api.muskswap.ai` 直接解析至应用公网 IP。Nginx 监听 80、443、9999；80 保留 ACME 验证，其余请求重定向 HTTPS。443 和 9999 都提供 TLS。
- 公网 443 已验证；9999 的本机/内网 TLS 可用，公网 TCP 超时，需在云网络配置核对 TCP 9999 入站规则。普通 HTTPS 域名使用 443，不依赖 9999。
- MySQL 与 Redis 均监听 `127.0.0.1` 和 `192.168.0.234`，端口分别为 3306、6379；防火墙仅允许本机和应用 `192.168.0.104` 访问两个端口。应用监听 `127.0.0.1:18066`，由 Nginx 转发。
- 数据库服务器本机使用 `candidate` 账号及现有密码连接上述地址；MySQL 使用 TCP、TLS 和 `/var/lib/muskswap-mysql/ca.pem` 校验 CA，权限仍仅为 `muskswap_candidates.*` 的 SELECT/INSERT/UPDATE。Redis 使用 ACL 用户 `candidate`，仍只允许既有命令与 `candidate:*` 键。本机两地址及应用内网连接均已验证；未新增公网访问或免密权限。
- MySQL 应用连接已核验 TLS，Redis 已核验认证和读写；两个数据库服务、应用和防火墙均已启用开机启动。应用使用独立 Node 24.22.0，非 root 用户运行。

## Navicat 管理账号

数据库所有者使用独立账号 `muskswap_admin`，仅配置 `127.0.0.1` 和 `localhost` 两个 Host，要求 TLS。按所有者要求授予 `ALL PRIVILEGES ON *.* WITH GRANT OPTION`，包含业务库、系统库、账号管理和授权权限。不要将此账号配置给应用；后端继续使用 `candidate` 及原有受限权限。

Navicat 的 SSH 页填写数据库服务器 `119.8.61.95:22`、用户 `root`、原 PEM 密钥；MySQL 常规页填写 `127.0.0.1:3306`、用户 `muskswap_admin`，启用 SSL。需要验证 CA 时，将数据库服务器的 `/var/lib/muskswap-mysql/ca.pem` 下载到运行 Navicat 的电脑，再选择该本地证书文件，不能直接填写服务器的 Linux 路径。账号只要求 SSL，不要求客户端证书或客户端私钥。

密码由程序保存在当前工作电脑的 `backend/.env` 的 `CANDIDATE_MYSQL_ADMIN_PASSWORD`，账号名保存在 `CANDIDATE_MYSQL_ADMIN_USER`，由所有者自行在本机编辑器查看。只复制密码值，不包含变量名、等号或两端的双引号；不能使用 `CANDIDATE_MYSQL_PASSWORD`（它属于应用账号）。其他电脑的环境文件不会自动同步。SSH 隧道、MySQL 账号认证和 TLS 是三层不同设置。

管理员报 1045 时，先运行只读验证 `node backend/candidate-service/deploy/manage-credentials.mjs --check-admin`。程序使用当前本机管理密码检查服务端 TLS 登录，输出成功状态及 MySQL 错误码，不输出密码，不换密或重启服务。账号要求 SSL，因此密码正确但不使用 TLS 时也可能报 1045；TLS 登录通过后，应核对 Navicat 的 SSH 目标、密码来源和保存的 SSL 设置，而不是扩大数据库公网访问或重新授权。

换密工具 [manage-credentials.mjs](deploy/manage-credentials.mjs) 默认只预览；仓库根目录运行：

```powershell
node backend/candidate-service/deploy/manage-credentials.mjs --apply
```

`--apply` 生成三份独立随机密码，轮换 MySQL/Redis 的 `candidate`，并创建或换密 `muskswap_admin`。工具仅上传明确列出的维护脚本，凭据通过 SSH 标准输入传输；更新服务器私密配置和本机 `backend/.env`，保留其他变量。Windows 下本机文件仅当前用户、Administrators 和 SYSTEM 可读写；管理凭据不进入应用配置或部署包。

维护期间短暂停止并启动候选服务、重启 Redis，关闭旧认证连接；Redis 缓存会重新预热，MySQL 持久数据保留。不发布业务代码、不重启 MySQL、不修改 SSH 或防火墙。验收包括旧密码拒绝、新密码连接、管理员建库建表及增删改查、应用账号仍不能建库、Redis 键范围，以及现有服务端存储和候选流检查。

中途中断时，`backend/.env.credentials-rotation` 保存受限权限的恢复状态，由程序使用，不打印或人工复制；`--resume` 继续同步同一组密码，`--verify` 仅复验已切换状态。全部验收通过后删除恢复文件。不要在切换未完成时删除该文件，也不要在同时运行其他部署的情况下换密。

## HTTPS 与续签

采用 Ubuntu Nginx 和 Certbot webroot。当前证书到期：2027-01-15；证书、ACME 账户及私钥仅保留在服务器 `/etc/letsencrypt`，不下载或提交。

`certbot.timer` 已启用并随开机启动，定期检查是否需要续签；成功续签后执行 `/etc/letsencrypt/renewal-hooks/deploy/muskswap-nginx`，先验证 Nginx 配置，再重载证书。测试续签已成功，重载脚本已单独验证。续签依赖域名仍指向本机及公网 80 可达；不得缓存或封禁 `/.well-known/acme-challenge/`。

| 入口 | 当前含义 |
| --- | --- |
| `GET /health` | Nginx 返回 `edge-ready`，仅代表 HTTPS 入口可用，不代表候选服务就绪 |
| `GET /v2/health` | 应用健康入口，已验证返回 ready；不代表所有上游或链都正常 |
| `POST /v2/candidates` | 流式反代至 18066，关闭缓冲/缓存；已验证逐行候选先于 end 到达，应用不可用时返回 503 |
| `OPTIONS /v2/candidates` | 复用当前生产/本地 Origin 规则，合法预检返回 204 |

复用 [来源过滤](../proxy/request-filter.conf)、[CORS](../proxy/cors.conf) 和 32 个业务请求并发容量；来源头不是身份认证。访问日志不记录查询参数、请求体或凭据。旧 `api.muskswap.club` 服务保留运行。

## 部署入口

在仓库根目录运行；默认只预览，`-Apply` 才执行已授权操作：

```powershell
./backend/candidate-service/deploy/deploy-edge.ps1 -Phase bootstrap -Apply
./backend/candidate-service/deploy/deploy-edge.ps1 -Phase certificate -Apply
./backend/candidate-service/deploy/deploy-edge.ps1 -Phase tls -Apply
```

脚本只上传列明的公开 Nginx 配置和脚本，不上传环境文件或密钥，不安装数据库、不启用候选应用、不广播链上交易。证书存在时不强制重签。禁止使用固定指向旧服务器的 `backend/deploy.ps1` 部署此服务。

运维检查：`nginx -t`、`systemctl status certbot.timer`、`certbot renew --dry-run --cert-name api.muskswap.ai`；不输出完整 Nginx 配置或私密环境文件。

数据库及应用安装使用 [deploy-service.mjs](deploy/deploy-service.mjs)；具体参数见[运行说明](README.md#安装与发布)。应用目录 `/opt/muskswap-candidate/current`，数据库数据目录 `/var/lib/muskswap-mysql`；运行配置仅在服务器私密目录中由程序读取。`--apply-code` 仅发布构建产物并保留现有配置；需要重新生成应用配置时才用 `--apply-app`，均不重配数据库。

各链 RPC 变量支持英文逗号分隔，按顺序使用，正常调用不额外探测；故障节点独立冷却并切换。已配置 1、56、8453、42161、4663、196；上述六链正式候选流与前端报价客户端已完成只读联调，不能等同于静态站点已发布或任意代币已验证成交。
