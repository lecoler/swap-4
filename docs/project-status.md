# 当前项目上下文

现有运行架构核对日期：2026-09-08；Robinhood 聚合 Swap 迭代核对日期：2026-09-30。
这是仓库状态，不是线上实时监控。后续先以实际 Git 状态核对。

## 项目与引擎

- MuskSwap 是 Preact + TypeScript + Vite 静态 Web3 前端；生产依赖为 Preact、viem、Solana Web3 SDK、Buffer。
- 内部 `W` / `w` 命名和存储键保持兼容，不随对外品牌改名。
- EVM 有 Swap、V2/V3 Liquidity、授权管理及交易反馈；Solana 有独立 Swap、钱包、风险及历史能力。
- 两个生态共享视图与通用交互，不共享链类型、钱包、报价或交易状态机。
- 网络定义：[networks.ts](../src/config/networks.ts)、[evm-chains.ts](../src/config/evm-chains.ts)。仓库注册七条 EVM 链和 Solana，默认 EVM 链为 BSC。

当前按 Unified、仍在使用的旧 RouteFi、Solana 独立体系维护；逐链分布、代码核对入口与迁移边界统一见 [交易体系索引](trading/README.md)。
引擎专属产品能力、部署版本及参考契约留在各自目录，不在总览复制；未来可能替换 RouteFi 不代表已完成迁移。

## 已建立的结构：后续直接复用

- App → 当前生态 → 当前链 Profile → 当前路由的按需加载；重 SDK、ABI、弹窗和非核心内容延迟加载。
- EVM 金额管理、报价会话、刷新协调、readiness、价格刷新各有入口；报价会话通过业务动作更新，公共页面消费模式提供的标准保护视图。
- 提交使用现有 SubmitAttempt、allowance snapshot、FinalQuote 和单一 CTA。
- EVM 发行详情由模式 Provider 供给，公共控制器管理缓存与刷新；详情、两端税率和执行身份分离，BSC 在自己的映射层兼容。模式按钮、准备及最终执行仍通过原有报价注册器接入，见 [模式契约](trading/evm-trade-mode-contract.md)。
- Solana 报价、代币目录和余额生命周期分别由控制器拥有，提交构造延迟加载；shared 异步资源支持有限自动补试、手动恢复和迟到结果隔离。
- 静态列表/榜单/公告只从内存、IndexedDB 与网络读取；已完成的 localStorage 数据搬迁已移除。退休 key 由既有白名单清理，损坏的 IndexedDB 缓存失效后回源。
- 榜单说明与公告正文按有效字段识别：当前语言 → 英文 → 普通文本 → 空值；`schemaVersion` 不再选择文本解析分支。资源 `version/hash` 校验与 IndexedDB 自身格式校验继续保留。
- localStorage 例行维护在首屏渲染后空闲执行；写入配额不足时仍立即按既有策略回收，保护用户设置、自定义代币、历史和待确认交易。
- BSC 内盘报价与交易全部走 Unified，官方接口只用于详情读取。旧官方报价/执行适配器及旧内盘聚合报价、提交、路由缓存已退役；内盘目录仍有当前 Unified 使用的详情、意图、标签和类型。

具体位置见 [复用索引](architecture/frontend-map.md)，不要在此重复记录每次修复。

## 状态与工作范围

| 事项 | 当前状态 |
| --- | --- |
| 生产站点 | 用户确认已上线；先前发布范围为 BSC、Base、Ethereum、Arbitrum、PGP、X Layer、Solana。本次整理未重新核验线上版本 |
| 工作分支 | 从 Git 查询当前分支、变更与合并状态；合并 master 遵循用户明确授权 |
| Robinhood | 当前分支普通 Swap 注册已切到新聚合来源，生产前端尚未发布。旧 RouteFi 配置保留历史授权/待确认交易及其他功能的兼容消费者，不作为新 Swap 失败回退 |
| 新聚合 Swap | [架构与接口](trading/swap-aggregator/README.md)：四个核心合约与 Uniswap V2/V3/V4 三适配器已部署，公开清单位于 `ca/swap/robinhood/deployments/`。实际地址的 EI/EO、税币、Hook、多跳/混合收费与前端只读联调通过；新 ABI、缓存及真实 EO 动态税已接入本地代码。[内盘与统一市价计划](trading/swap-aggregator/launchpad-plan.md)的曲线适配器、MarketLens/Reader、PoolClassifier、TokenPriceLens 及前端接入尚未实现；独立测税合约及其他链迁移延后。验证边界见 [验证约定](trading/swap-aggregator/validation.md) |

Robinhood 当前公开清单为 `ca/swap/robinhood/deployments/robinhood-mainnet-v7.json`，候选价格快照合约已部署并启用，前端地址/ABI 已同步。新模式通过 schema 4 的 `tokens` 数组查询非常用币（含热门币）的后端 V4 目录，仅常用币跳过目录；三协议统一前端准备身份、批量读取深度/价格，规则见 [前端配置](trading/swap-aggregator/frontend-config.md#后端目录与统一候选发现)。前端保持四跳，按金额预筛选并保留原路线名额，再批量精确报价；固定重报优先发布，金额变化及路径周期到期时后台刷新正常路径报价，已删除持续批量寻优功能；44 热门币不自动整表作为中间币。生产前端未发布，当前联调范围与目录分页限制见 [验证约定](trading/swap-aggregator/validation.md)。

新增工作以用户当前需求为准；旧计划、验收和错误记录不构成当前待办。
删除旧文档不等于删除实现或兼容代码，后续改动仍以实际调用和测试确认。

## 事实源

- 命令及质量门禁：[package.json](../package.json)、[scripts](../scripts/)。
- 链能力/地址/RPC：[EVM config](../src/ecosystems/evm/config/)、[Unified](../src/ecosystems/evm/domains/unified/)、[ca](../ca/) 对应链部署记录。
- 当前页面与可复用模块：[复用索引](architecture/frontend-map.md)。
- 静态 JSON：[后端契约](backend/README.md)。
- 发布版本：[public/version.json](../public/version.json)；仓库版本不能单独证明线上版本。
- 历史过程：Git 提交。环境文件不能用于 AI 恢复上下文，遵循 [AGENTS.md](../AGENTS.md)。
