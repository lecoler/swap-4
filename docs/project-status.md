# MomoSwap 项目状态总览

更新时间：2026-06-04

## 当前定位

MomoSwap 当前是静态构建的 Web3 Swap 前端，核心目标是：

- 首屏打开快。
- 普通兑换走 RouteFi 后端。
- FourMeme / Flap 内盘报价由前端直连合约处理。
- UI 体验参考 LVSwap、TransitSwap、MuskSwap，并保持自有视觉风格。
- 支持简体中文、繁体中文、英文。

## 已实现模块

| 模块 | 当前状态 |
| --- | --- |
| App Shell | 已实现 Header、移动端导航、语言切换、设置弹层、钱包详情弹层 |
| 主题 | 已实现白天/暗夜切换，默认白天，不跟随系统 |
| 钱包连接 | 已实现注入钱包连接、刷新恢复、断开钱包、网络切换 |
| 网络选择 | 已实现选择网络和 `wallet_switchEthereumChain` 调用 |
| 选择代币 | 已实现 Pancake 风格弹层、常用代币、搜索、导入、管理代币 |
| 代币头像 | 已实现统一 `TokenAvatar`，支持默认头像和链徽 |
| 余额读取 | 已实现 native/ERC20 余额读取、Multicall3 批量读取、余额排序 |
| 代币元数据 | 已实现统一 resolver，优先内置/后端/自定义缓存，缺失时上链查询 |
| RouteFi 询价 | 已实现普通兑换 preview quote、final signed quote |
| 本地估算 | 已实现输入时使用已确认报价做 UI-only 估算 |
| 交易明细 | 已实现价格、滑点、DEX 类型、手续费、最小接收/最大支付、兑换路径 |
| 滑点设置 | 已实现滑点上限、自定义输入、持久化和快捷编辑 |
| 风险检测 | 已实现 GoPlus 风险入口、盾牌状态、详情弹层、常用代币过滤 |
| 交易提交 | 已实现 RouteFi 交易提交、交易 hash 展示和区块浏览器跳转 |
| 交易历史 | 已实现本地历史弹层和 hash 跳转 |
| EIP-5792 | 已实现钱包能力判断，支持时批量交易，不支持时拆分授权/交易 |
| K 线 | 已实现 K 线弹层、输入/输出代币切换、坐标和价格展示 |
| 询价架构 | 已实现 `QuoteSource`、registry、RouteFi source、Four/Flap lazy source |
| 轮询 | 已实现询价轮询和 USD 现价轮询，失败静默 |
| 兼容性 | 已实现 BigInt 等运行时能力检测，旧内核显示升级提示 |

## 当前有效计划

| 文件 | 状态 |
| --- | --- |
| `docs/plans/2026-06-04-momoswap-quote-source-four-flap.md` | 进行中 |

## 待完成事项

| 模块 | 待做内容 |
| --- | --- |
| FourMeme / Flap 交易提交 | 当前只完成前端 exactIn 询价接入，完整授权、滑点保护、交易提交、交易历史仍未完成 |
| FourMeme / Flap exactOut | 当前暂未作为可交易方向开放 |
| 内盘池识别 | 当前识别能力偏基础，后续需要更可靠的链上/配置识别 |
| 多源最优报价 | 当前不做多源竞价，后续接更多内盘时再扩展 |
| 生产后端部署 | 生产静态站点如果不同源访问 RouteFi，需要后端 CORS 或同源反向代理 |

## 文档保留规则

| 文档 | 用途 |
| --- | --- |
| `docs/project-status.md` | 当前项目状态总览 |
| `docs/backend-integration-check.md` | 当前后端/第三方接口接入说明 |
| `docs/performance-budget.md` | 当前构建体积和首屏性能预算 |
| `docs/plans/README.md` | 计划文件索引 |
| `docs/plans/2026-06-04-momoswap-quote-source-four-flap.md` | 当前仍在执行的计划 |

过时的一次性验收报告和旧 V1 checklist 不再保留，避免后续开发误用旧要求。
