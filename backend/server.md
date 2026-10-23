# 服务器信息

资源快照为 `2026-10-10T08:29:13Z`；后端多 Key 部署、过滤、配置一致性及端口已于 2026-10-13 重新核对。这里不是实时监控，后续部署前仍需核对端口和进程。

| 项目 | 信息 |
| --- | --- |
| 主机 | `43.199.41.100` |
| SSH | 用户 `ubuntu`，端口 `22`，PEM 登录 |
| 本机 PEM 路径 | `C:\Users\WINDOWS\Downloads\mi\BTAWS (2).pem`；仅供 SSH 使用，禁止读取或输出内容 |
| SSH 主机指纹 | ED25519：`SHA256:bA7i+bXq1ajBfG6Vk7IbA2OECu0nqw0lyJdVZ66Nlrg` |
| 系统 | Ubuntu 22.04.4，x86_64 |
| CPU / 内存 | 4 vCPU，约 7.55 GiB 内存；快照可用约 2.66 GiB，无 Swap |
| 磁盘 | 设备 30 GiB；根文件系统约 28.9 GiB，已用 19.4 GiB，可用 9.46 GiB |
| 已有工具 | Node 16.20.2、Python 3、Git、npm、curl |
| 新后端环境 | 已安装 Ubuntu Nginx 1.18.0 和独立 Node 24.21.0（`/opt/muskswap-runtime/node`）；全局 Node 16 保留。发行版默认 `nginx.service` 被屏蔽，使用项目独立服务 |

## 现有服务与域名

| 端口 / 域名 | 核对结果 |
| --- | --- |
| `18064` | 已由 `muskswap-proxy` Nginx 接管；Transit 服务 `muskswap-transit` 只监听本机 Unix socket |
| `9999` | Java `bt-pocket-musk-1.0.2.jar`，目录 `/home/ubuntu/musk-pocket`，不在本轮替换范围 |
| `7878` | Java `routefi-admin.jar`，目录 `/home/ubuntu/musk-admin2`，不在本轮替换范围 |
| `api.muskswap.club` | Graph/Transit、Pancake 候选池与 DEX/Gecko 反代服务域名，HTTPS 经 CDN/负载均衡回源至 18064 |
| `app.muskswap.club` | 核对 `/v1/health` 返回 MuskSwap 前端 HTML，不能作为已映射此 Java 服务的证据 |

还存在 Node/PM2 进程，不在本轮操作范围。部署时按当前端口查找目标 PID，不复用旧 PID。

原 18064 Java 为 `/home/ubuntu/musk-new-ht/RouteFi-0.0.1-SNAPSHOT.jar`，已发送 SIGTERM 并确认进程退出。JAR 保留；启动参数、工作目录、UID 和输出位置仅保存在服务器 `/opt/muskswap-backend/rollback/java-18064.json`（root 0600），不对外展示。
旧链配置、代币列表、客户端会话、限价单和 `/v1/chains/{chainId}/v4/candidates` 均不由新服务提供；仅保留 `/v1/health` 兼容负载均衡健康检查。

Graph、Transit 与 DEX/Gecko 已完成域名实测；市场公共请求模块已通过浏览器直连、模拟直连失败后反代、Worker/主线程及 K 线检查，静态站点版本需独立核验。服务器无 IPv6 出口，固定上游限定 IPv4 DNS 解析。
域名链路包含前置 CDN、CloudFront 及内网转发。用户已明确选择暂不配置可信转发节点：不信任 `X-Forwarded-For` 等头。已移除原直连 IP 60 次/分钟规则，采用全站业务并发保护；来源白名单、过滤边界和验证命令统一见 [README.md](README.md#请求规则)。域名链路仅 Origin 过滤已实测有效，UA/Referer/Fetch Metadata 与源站直连表现不同，CORS 被前置代理覆盖为 `*`；不能把源站测试当成 CDN 已完整透传的证据。

## 已确定的部署约定

- `muskswap-proxy` 与 `muskswap-transit` 已启动并启用开机启动；不额外开放端口。
- 配置从本仓库 [proxy/](proxy/) 上传，部署入口为 [scripts/deploy.ps1](scripts/deploy.ps1)；服务器密钥及可信代理配置独立保存。
- 不删除原 JAR，不操作其他端口服务。原服务停止/恢复需核实真实启动方式，不能假定由 systemd 管理。
- Graph 已启用服务端多 Key，由专用工具将本机 `backend/.env` 的列表同步至服务器私密配置，维护规则见 [README.md](README.md#graph-多-key-与配置维护)。当前分支 Worker 已接入 Graph 与池信息接口，生产前端未发布。
- Pancake `/pools/quote2` 已部署，复用现有 Node 进程，无新增端口或凭据；字段与链支持范围见 [接口契约](pancake.md)。前端来源接入与后端接口发布分别维护。
- TokenPocket `/pools/quote3` 已部署，独立提取 `dexs` 路线，不依赖 `simulate`；参数、缓存及返回字段见 [接口契约](quote3.md)。

接口与部署步骤统一见 [README.md](README.md)。
