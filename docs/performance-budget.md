# MomoSwap 性能预算

更新时间：2026-06-05

本文件是长期保留的性能约束文档，用于约束静态构建体积和首屏启动速度。

## 最新构建结果

执行命令：`npm run build`

| 产物 | gzip 体积 | 说明 |
| --- | ---: | --- |
| `dist/index.html` | 0.31KB | 静态入口 HTML |
| `assets/index-*.css` | 8.86KB | 全局样式 |
| `assets/index-*.js` | 6.41KB | 运行时能力检测与应用入口 |
| `assets/App-*.js` | 33.51KB | 主应用逻辑 |
| `assets/createTransport-*.js` | 76.07KB | `viem` 相关 Web3 transport 逻辑 |
| `assets/transactions-*.js` | 5.73KB | 交易相关逻辑 |
| `assets/SwapChartDialog-*.js` | 3.31KB | K 线弹层，按需加载 |
| `assets/TokenSelector-*.js` | 2.25KB | 选择代币弹层，按需加载 |
| `assets/SwapSettingsDialog-*.js` | 2.46KB | 设置弹层，按需加载 |
| `assets/fourmeme-quote-source-*.js` | 1.10KB | FourMeme 内盘询价，按需加载 |
| `assets/flap-quote-source-*.js` | 1.04KB | Flap 内盘询价，按需加载 |

## 预算目标

| 项目 | 目标 | 当前状态 |
| --- | ---: | --- |
| 首屏核心 JS | `<= 150KB gzip` | 通过 |
| 初始 CSS | `<= 30KB gzip` | 通过 |
| 单个异步业务弹层 | `<= 10KB gzip` | 通过 |
| 图表库 | 不引入重型图表库 | 通过 |
| UI 框架 | 不引入完整 UI 框架 | 通过 |
| 钱包 UI Kit | 不进入首屏包 | 通过 |
| 远程 Web Font | 不使用 | 通过 |
| 大图片 Base64 | 不内联进 JS/CSS | 通过 |

## 当前优化策略

- 使用静态 HTML 构建，`vite.config.ts` 的 `base` 保持 `./`，方便静态部署。
- 入口先做浏览器能力检测，不支持 `BigInt` 等 Web3 必需能力时不加载主应用。
- Token selector、设置、钱包详情、交易历史、K 线、风险详情等弹层按需加载。
- FourMeme / Flap 内盘 source 使用动态 import，ABI 和内盘逻辑不进入首屏主包。
- Logo、钱包图标、余额图标、历史图标等资源使用本地小文件，不把大图或 Base64 直接打入首屏 JS。
- GeckoTerminal 现价使用内存缓存和 429 退避；GoPlus 风险使用内存缓存，均不阻塞首屏。
- 现价轮询按场景调整频率：未输入金额时 30 秒刷新一次，输入金额后 15 秒刷新一次，页面隐藏时停止。
- 交易明细的现价刷新进度环使用 SVG + CSS 动画，不使用定时 setState 推动进度。
- 询价轮询只在页面可见、输入有效、状态满足时运行，避免后台浪费请求。

## 维护规则

- 每次新增依赖、图表、钱包 SDK、图片资源或大 ABI 后，都要重新执行 `npm run build`。
- 如果首屏核心 JS 接近 `150KB gzip`，优先做动态 import，而不是继续堆到 `App` 主 chunk。
- 如果 CSS 超过 `30KB gzip`，优先清理重复样式和无用状态类。
- 不把授权来源的大图原图放进生产构建路径，只保留压缩后的展示尺寸资源。
