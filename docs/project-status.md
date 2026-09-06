# 当前项目上下文

核对日期：2026-09-06。业务代码基准 `b3b68a37`。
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
- EVM 金额管理、报价请求、刷新协调、readiness、价格刷新已拆开；页面仍做展示编排，不是已彻底重写的状态机。
- 提交使用现有 SubmitAttempt、allowance snapshot、FinalQuote 和单一 CTA。
- Solana 报价生命周期、shared lazy loader、单一弹层状态和通用显示组件已有入口。
- 静态列表/榜单/公告已迁到 IndexedDB；v1 文本与旧 localStorage 只读迁移尚有保留条件。
- BSC 内盘报价与交易全部走 Unified，官方接口只用于详情读取。旧目录混有当前复用的详情/类型与已退出默认报价注册的旧执行实现；清理时先拆开用途，测试引用本身不是永久保留旧引擎的理由。

具体位置见 [复用索引](architecture/frontend-map.md)，不要在此重复记录每次修复。

## 状态与工作范围

| 事项 | 当前状态 |
| --- | --- |
| 生产站点 | 用户确认已上线；先前发布范围为 BSC、Base、Ethereum、Arbitrum、PGP、X Layer、Solana。本次整理未重新核验线上版本 |
| 工作分支 | 从 Git 查询当前分支、变更与合并状态；合并 master 遵循用户明确授权 |
| Robinhood | 仓库引擎映射仍为 RouteFi；项目 `.tmp` 中的外部 V26 交接不能作为已迁移证据 |

新增工作以用户当前需求为准；旧计划、验收和错误记录不构成当前待办。
删除旧文档不等于删除实现或兼容代码，后续改动仍以实际调用和测试确认。

## 事实源

- 命令及质量门禁：[package.json](../package.json)、[scripts](../scripts/)。
- 链能力/地址/RPC：[EVM config](../src/ecosystems/evm/config/)、[Unified](../src/ecosystems/evm/domains/unified/)、[ca](../ca/) 对应链部署记录。
- 当前页面与可复用模块：[复用索引](architecture/frontend-map.md)。
- 静态 JSON：[后端契约](backend/README.md)。
- 发布版本：[public/version.json](../public/version.json)；仓库版本不能单独证明线上版本。
- 历史过程：Git 提交。环境文件不能用于 AI 恢复上下文，遵循 [AGENTS.md](../AGENTS.md)。
