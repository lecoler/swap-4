# 当前项目上下文

代码与文档核对日期：2026-10-23。先查当前 Git 分支和未提交变更；本文不是线上实时监控，也不以构建产物代替线上版本核验。

## 项目与引擎

- MuskSwap 是 Preact + TypeScript + Vite 静态 Web3 前端；生产依赖为 Preact、viem、Solana Web3 SDK、Buffer。
- 内部 `W` / `w` 命名和存储键保持兼容，不随对外品牌改名。
- EVM 有 Swap、V2/V3 Liquidity、授权管理及交易反馈；Solana 有独立 Swap、钱包、风险及历史能力。
- 两个生态共享视图与通用交互，不共享链类型、钱包、报价或交易状态机。
- 网络定义：[networks.ts](../src/config/networks.ts)、[evm-chains.ts](../src/config/evm-chains.ts)。仓库注册七条 EVM 链和 Solana，默认 EVM 链为 BSC。

当前按新聚合 Swap、Unified/RouteFi 兼容实现、Solana 独立体系维护；逐链分布、代码核对入口与迁移边界统一见 [交易体系索引](trading/README.md)。
七条 EVM 链均已迁移到新聚合 Swap；当前注册器仅保留新聚合模式和 Native Wrap。旧模式的交易入口与页面后台任务已移除，仍有消费者的历史授权、价格锚、待确认交易、Liquidity 和只读对照工具按实际引用保留。

## 已建立的结构：后续直接复用

- App → 当前生态 → 当前链 Profile → 当前路由的按需加载；重 SDK、ABI、弹窗和非核心内容延迟加载。
- EVM 金额管理、报价会话、刷新协调、readiness、价格刷新各有入口；报价会话通过业务动作更新，公共页面消费模式提供的标准保护视图。
- 提交使用现有 SubmitAttempt、allowance snapshot、FinalQuote 和单一 CTA。
- EVM 发行详情由模式 Provider 供给，公共控制器管理缓存与刷新；详情、两端税率和执行身份分离，BSC 在自己的映射层兼容。模式按钮、准备及最终执行仍通过原有报价注册器接入，见 [模式契约](trading/evm-trade-mode-contract.md)。
- Solana 报价、代币目录和余额生命周期分别由控制器拥有，提交构造延迟加载；shared 异步资源支持有限自动补试、手动恢复和迟到结果隔离。
- 静态列表/榜单/公告只从内存、IndexedDB 与网络读取；已完成的 localStorage 数据搬迁已移除。退休 key 由既有白名单清理，损坏的 IndexedDB 缓存失效后回源。
- 榜单说明与公告正文按有效字段识别：当前语言 → 英文 → 普通文本 → 空值；`schemaVersion` 不再选择文本解析分支。资源 `version/hash` 校验与 IndexedDB 自身格式校验继续保留。
- localStorage 例行维护在首屏渲染后空闲执行；写入配额不足时仍立即按既有策略回收，保护用户设置、自定义代币、历史和待确认交易。
- BSC 普通币、内盘及子母币使用新聚合 Swap；六链前端统一请求 /v3/quote，后端并行启动独立快报与完整寻优，并将快报池身份补入同轮候选。旧执行器仅保留历史授权、待确认交易及回归工具。
- 六链产品入口消费后端 v3 胜出报价并保留前端固定刷新/编码，PGP 本地 V2；来源 Worker 与旧候选客户端只在显式对照工具使用。前端 ABI 保留错误解析，按实际消费者维护。

具体位置见 [复用索引](architecture/frontend-map.md)，不要在此重复记录每次修复。

## 状态与工作范围

| 事项 | 当前状态 |
| --- | --- |
| 生产站点 | 静态站点由用户部署；代码提交、打包或 TG 分发不等于站点已更新。需要发布结论时单独核对实际站点版本 |
| 工作分支 | 从 Git 查询当前分支、变更与合并状态；合并 master 遵循用户明确授权 |
| Robinhood | Swap 使用新聚合来源。旧 RouteFi 配置保留历史授权/待确认交易及其他功能的兼容消费者，不作为新 Swap 失败回退 |
| Arbitrum 迁移 | [接入说明](trading/swap-aggregator/arbitrum.md)：Uniswap V2/V3/V4 及辅助功能已接入，当前分支使用 v3 胜出报价流；子图只在后端补池 |
| BSC 迁移 | [BSC 新模式](trading/swap-aggregator/bsc.md) 覆盖普通协议、内盘及子母币；前端消费 v3 并保留固定刷新和编码。QuoteFacade 在后端用于并行路线发现，返回路线按当前合约重报 |
| 独立快报 | [后端快报](trading/swap-aggregator/fast-path-quoter.md)：BSC 使用旧 QuoteFacade，其余五链使用已部署 FastPathQuoter；池身份同轮补充且持久复用，PGP 本地流程不变 |
| 后端多链 | [报价服务](trading/swap-aggregator/backend-candidate-service-plan.md) 与 Uniswap 来源已上线；Ethereum、Base、Arbitrum、X Layer、Robinhood 查询合约已部署核验，服务支持六链；主入口/授权地址不变，PGP 保持本地 V2，子图仅后台补池 |
| 后端 v3 首报与入口 | [首报与共享调度](trading/swap-aggregator/backend-candidate-service-optimization.md)规定 5 秒缓存、两个路线线程和一个准备线程及每 IP 10 次/秒和来源规则；报价、页面配置与两个 Solana 代理共用入口额度，其他服务不变；CDN 信任名单边界见服务器说明 |
| 后端 v3 流式报价 | [流程与接入边界](trading/swap-aggregator/backend-candidate-service-plan.md#后端流式寻优与前端固定路线刷新)已部署 `/v3/quote`、批量单腿探测及 RPC 均衡；该服务的 v2 和健康入口已移除。前端继续固定刷新/编码；systemd 非 root 保活 |
| 第三方来源 | [服务端逐链来源表](trading/swap-aggregator/backend-candidate-service-plan.md#其他-evm-链的来源复用边界)为统一入口；Metric 已覆盖 BSC/Ethereum/Robinhood，DexPaprika 已在 X Layer 部署启用。子图仅后台补池；LVSwap 评估结果不构成接入 |
| 新聚合 Swap | [架构与接口](trading/swap-aggregator/README.md)：七条 EVM 链均已迁移，注册器只保留新聚合和 Native Wrap；协议范围与验证边界见各链文档及 [验证约定](trading/swap-aggregator/validation.md) |
| PGP 迁移 | [PGP 新模式](trading/swap-aggregator/pgp.md)：九个合约已部署核验；仅 PGPSwap V2，候选合约一次读取池身份与储备，不请求 Worker 池来源 API |

正式主入口与绑定依赖见[正式部署](trading/swap-aggregator/production-deployment.md)；当前地址以生成后的逐链部署映射及其对应核验清单为准，基础部署清单不包含所有后续适配器和辅助合约替换。六链后端采集、读深度、筛选并报价，前端消费 v3 流并固定刷新；PGP 保持本地候选。前端仅打包 PGP 静态池目录，其他链目录供离线工具使用，后端不自动导入。共享解析器与历史 Worker 对照工具见[池来源](trading/swap-aggregator/pool-sources.md)。

新增工作以用户当前需求为准；旧计划、验收和错误记录不构成当前待办。
Ethereum、Base、BSC、Arbitrum、X Layer、PGP 新交易合约已部署并核验，当前分支已切换新模式，主入口与 Robinhood 同址；部署清单、链级参数和验证入口分别见 [Ethereum](trading/swap-aggregator/ethereum.md)、[Base](trading/swap-aggregator/base.md)、[BSC](trading/swap-aggregator/bsc.md)、[Arbitrum](trading/swap-aggregator/arbitrum.md)、[X Layer](trading/swap-aggregator/xlayer.md)、[PGP](trading/swap-aggregator/pgp.md)。来源与覆盖边界见各链文档。
删除旧文档不等于删除实现或兼容代码，后续改动仍以实际调用和测试确认。

## 缓存与服务边界

- 五秒是当前池状态、短期来源/候选缓存及实时报价有效期，不是池地址的寿命，也不是整轮报价的最大耗时。
- MySQL 长期保存池身份及最近成功状态；过期状态不能直接用于新报价。Redis 保存热点副本和短期候选，并独立保存最长七天的历史路线结构；历史路线须按当前金额重报，不缓存可直接成交的旧数量。完整规则以[存储与入口](trading/swap-aggregator/backend-candidate-service-plan.md#存储与入口)及[七天历史报价](trading/swap-aggregator/backend-candidate-service-plan.md#七天历史报价)为准。
- `api.muskswap.ai` 提供六链 v3 报价、页面配置及 [Solana 元数据/风险代理](trading/solana/README.md#元数据与风险代理)；`api.muskswap.club` 是独立池/Graph/市场反代。两者的接口、缓存、限流和部署脚本不能混用。

## 事实源

- 命令及质量门禁：[package.json](../package.json)、[scripts](../scripts/)。
- 链能力/地址/RPC：[EVM config](../src/ecosystems/evm/config/)、[Unified](../src/ecosystems/evm/domains/unified/)、[ca](../ca/) 对应链部署记录。
- 当前页面与可复用模块：[复用索引](architecture/frontend-map.md)。
- 静态 JSON：[后端契约](backend/README.md)。
- 后端服务：[backend/README.md](../backend/README.md)；池来源反代与 v3 报价服务分别维护，公开服务现为 v3 胜出报价流，旧候选 v2 已移除。子图仅后台补池；DEX/Gecko 与 K 线共用 HTTP 恢复模块，按来源处理 429。接入范围与限制见池来源文档。
- 发布版本：[public/version.json](../public/version.json)；仓库版本不能单独证明线上版本。
- 历史过程：Git 提交。环境文件不能用于 AI 恢复上下文，遵循 [AGENTS.md](../AGENTS.md)。
