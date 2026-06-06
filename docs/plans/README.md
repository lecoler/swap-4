# MomoSwap Plans Index

更新时间：2026-06-05

## 当前有效计划

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `2026-06-05-momoswap-four-flap-full-trade.md` | 进行中 | 当前主计划。已完成 BSC Four/Flap owner 检测、募集币自动校正、exactIn 询价、交易明细、交易提交与基础回归；后续继续按实测补边界状态。 |
| `2026-06-05-momoswap-liquidity-pair-management.md` | 进行中 | 流动性页面计划。已完成懒加载页面壳、DEX 配置、adapter registry、复用 swap 代币选择组件，以及 Pancake/Uniswap V2 adapter 基础能力。 |
| `2026-06-05-momoswap-balance-refresh-and-startup-check.md` | 已执行 | 余额刷新与首屏启动检查记录。已确认首页余额不轮询、选择代币余额 30 秒缓存，并修复默认首屏误加载内盘 resolver/createTransport 的问题。 |
| `2026-06-04-momoswap-quote-source-four-flap.md` | 历史参考 | QuoteSource/Four/Flap 询价架构计划，核心内容已并入当前 Four/Flap 主计划，不再作为独立执行入口。 |

## 已实现功能汇总

| 模块 | 已实现内容 |
| --- | --- |
| V1 RouteFi Swap | 基础 swap 表单、RouteFi preview/final quote、授权/交易、交易提交记录。 |
| LVSwap/Transit 体验 | 本地估算、输入后不清空旧值、交易明细、价格影响、滑点设置、移动端适配。 |
| App Shell | Header、移动端导航、语言切换、主题切换、钱包详情弹层。 |
| 选择代币 | Pancake 风格弹层、常用代币、导入代币、管理代币、自定义代币、复制地址、移动端底部弹层。 |
| 代币头像 | 统一 `TokenAvatar`，默认头像、链徽、移动端尺寸适配。 |
| 余额读取 | multicall 批量读取、余额排序、余额 loading。 |
| 代币元数据 | 统一 metadata resolver，优先内置/后端列表，缺失时上链查询并缓存。 |
| 风险检测 | GoPlus 风险检测、输入框内风险入口、风险详情弹层、常用代币过滤。 |
| 交易历史 | 历史记录弹层、交易 hash 跳转区块浏览器、复制功能。 |
| EIP-5792 | 支持钱包能力判断，支持时批量授权交易，不支持时拆分授权/交易按钮。 |
| 浏览器兼容 | BigInt 等 Web3 运行时能力检测，旧内核显示升级提示。 |
| K线弹层 | K线弹层、输入/输出代币切换、基础坐标与价格展示。 |
| 询价架构 | `QuoteSource`、registry、RouteFi source、Four/Flap source、静默询价轮询。 |
| 现价轮询 | USD 现价固定间隔刷新，失败静默，GeckoTerminal 429 退避。 |
| Four/Flap 内盘 | BSC owner 检测、募集币自动校正、Flap 接收框只读、内盘交易明细、DEX 图标、交易提交。 |

## 尚未完成或后续单独计划

| 模块 | 待做内容 |
| --- | --- |
| Four/Flap exactOut | Flap 暂不支持 exactOut；FourMeme exactOut 暂不作为默认交易路径。 |
| 内盘边界状态 | 发射完成、募集结束、不可交易按钮文案等仍需继续按 MuskSwap 实测补齐。 |
| 多源最优报价 | 当前不做多源竞价；后续如要接其他内盘，可在 `QuoteSource` 上扩展。 |

## 已清理的过时计划

以下计划已被实现、拆分或被当前主计划替代，文件已删除：

- `2026-05-30-routefi-swap-v1.md`
- `2026-05-30-routefi-swap-v1-lvswap-style.md`
- `2026-06-01-frontend-quote-performance.md`
- `2026-06-01-momoswap-v1-1-app-shell-ui.md`
- `2026-06-01-momoswap-v1-2-optimistic-quote.md`
- `2026-06-02-momoswap-code-modularization-browser-compat.md`
- `2026-06-02-momoswap-token-balance-multicall-loading.md`
- `2026-06-02-momoswap-token-selector-list-upgrade.md`
- `2026-06-02-momoswap-token-selector-pancake-style.md`
- `2026-06-02-momoswap-token-selector-polish-v1-3-3.md`
- `2026-06-02-momoswap-ui-fix-pass-transit-reference.md`
- `2026-06-02-momoswap-ui-polish-muskswap-inspired.md`
- `2026-06-02-momoswap-v1-5-risk-history-dialog.md`
- `2026-06-03-eip5792-batch-approval-swap.md`
- `2026-06-04-momoswap-quote-price-polling.md`
- `2026-06-04-momoswap-token-metadata-unification.md`
- `2026-06-04-momoswap-token-risk-indicator-dialog.md`
