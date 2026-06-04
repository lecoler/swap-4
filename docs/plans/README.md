# MomoSwap Plans Index

更新时间：2026-06-05

## 当前有效计划

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `2026-06-04-momoswap-quote-source-four-flap.md` | 进行中 | 当前主计划。已完成统一 QuoteSource、RouteFi source、Four/Flap 前端 exactIn 询价、询价轮询和现价轮询；后续继续补 Four/Flap 交易提交。 |
| `2026-06-05-momoswap-four-flap-full-trade.md` | 待执行 | Four/Flap 内盘完整交易提交计划，覆盖授权、滑点保护、交易提交和交易记录。 |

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

## 尚未完成或后续单独计划

| 模块 | 待做内容 |
| --- | --- |
| Four/Flap 交易提交 | 当前只接入前端 exactIn 询价；完整交易提交、授权、滑点保护、交易记录仍需迁移 MuskSwap 对应逻辑。 |
| Four/Flap exactOut | Flap 暂不支持 exactOut；FourMeme exactOut 也未开放为可交易路径。 |
| 内盘池识别增强 | 当前只在 token 带内盘标识或 owner 命中时拦截，后续可接入更可靠的池类型查询。 |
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
