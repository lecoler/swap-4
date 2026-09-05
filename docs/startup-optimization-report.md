# 首屏与模块化优化验收

日期：2026-09-06。基线提交：`f4127585`。开发分支：`codex/swap-startup-modularity`。

## 改动

- Solana 报价防抖、刷新、加载状态与旧上下文失效判断提取到 `pages/use-solana-quote.ts`；异步接入全局调度器的生命周期由 `pages/solana-refresh-task.ts` 复用。Solana 页面从 1227 行降到 1060 行。
- EVM 报价优先窗口提取到 `features/swap/page/use-quote-critical-window.ts`，统一当前报价身份、终止错误、12 秒超时与卸载通知。EVM 页面从 2546 行降到 2498 行。
- 两个 Swap 已共同需要的按钮、余额和代币展示组件归入 `trade-core-views`；BSC Unified 纯配置并入现有 BSC 配置包，避免在链注册后另行下载配置。
- 修正构建配置里迁移前的 quote-timing 路径，并将共享组件包纳入已有首屏门禁。
- 新增报价窗口、Solana 旧请求迟到/卸载、缺少可选浏览器 API 时的输入与短屏弹窗回归。

保持 BSC Unified、其他 EVM RouteFi 和 Solana 独立执行体系；Native Wrap、授权、滑点保护和交易 calldata 规则未改动。

## 包体积

同一工具链的生产构建。gzip 按每个输出文件分别压缩后相加；依赖闭包相互重叠，不能把各入口相加作为整个站点大小。

| 指标 | 优化前 | 优化后 |
| --- | ---: | ---: |
| App 静态闭包 gzip | 16849 B | 15796 B |
| EvmShell 静态闭包 gzip | 31356 B | 30335 B |
| EVM Swap 静态闭包 gzip | 71448 B / 32 chunks | 70198 B / 31 chunks |
| Solana 静态闭包 gzip | 38587 B / 13 chunks | 37285 B / 12 chunks |
| 全部 JS 原始字节 | 2057642 B | 2063072 B |
| 全部 JS gzip 合计 | 740429 B | 742709 B |
| 全部 JS 文件数 | 329 | 327 |

首屏依赖体积下降，全部 JS gzip 合计略增 2280 B（约 0.31%）。本轮主要收益是首屏依赖组织与维护职责明确，没有实现全量 JS 大幅缩减。原有 25 KiB EVM Swap 单文件预算和 38600 B Solana 静态闭包预算均保持不变并通过。

另外生成了可供人工检查的生产 ZIP：1048359 B（约 1.00 MiB）。该 ZIP 来自最终 production 模式的 `dist`，没有递增发布版本，没有调用分发脚本，也没有部署。

## 限速测量

使用现有 `scripts/measure-first-screen.mjs`，本地 production preview、Chromium 移动视口、模拟钱包、新浏览器上下文且禁用缓存，每个场景各测 3 次，下表为中位数。基础数据已脱敏保存于 [测量记录](references/startup-optimization-20260906.json)。

| 场景与指标 | 优化前 | 优化后 |
| --- | ---: | ---: |
| BSC 已授权钱包，Fast 4G，Swap 核心就绪 | 3224 ms | 3126 ms |
| Solana 已授权钱包，Fast 4G，Swap 核心就绪 | 1736 ms | 1667 ms |
| BSC 已授权钱包，Slow 4G，Swap 核心就绪 | 5374 ms | 5268 ms |
| BSC Slow 4G，输入到首次报价展示 | 6029 ms | 6016 ms |
| BSC Slow 4G，输入到交易按钮就绪 | 6089 ms | 6059 ms |

Fast 4G 使用 150 ms 延迟、1.6 Mbps 下载与 4 倍 CPU 限速；Slow 4G 使用 300 ms 延迟、0.8 Mbps 下载与 6 倍 CPU 限速。核心就绪与首个可见内容是不同指标，上述时间不应当作白屏时间。

最终 BSC Fast 4G 核心时间窗内脚本请求中位数为 52（基线 51），Solana 为 18（基线 18），BSC Slow 4G 为 43（基线 44）。因此不能把静态 chunk 数下降描述为所有浏览器场景请求数都下降。所有场景均无禁用资源提前加载、必需资源缺失、控制台错误或横向溢出。

这些测量只支持小幅首屏改善的结论，首次报价变化很小，不能据此宣称弱网报价明显提速，也不能保证所有真实设备都有同等收益。

## 验收与兼容边界

- `pnpm run check:full` 成功退出：330 个单元/组件测试文件、2523 个测试，63 个 Chromium E2E 全部通过。
- lint、TypeScript、生产构建、静态资源、CSS 兼容、存储键、内部 RPC 泄漏、首屏和生产日志门禁全部通过；E2E 之后恢复并再次核验 production 构建。
- EVM 三种分包实验均无重复模块，继续沿用现有 unified 策略。
- 保留 ES2020/BigInt 语法基线、ES5 启动诊断、旧布局降级与现有钱包/交易回归。
- 新增两套生态在缺少 requestIdleCallback、IntersectionObserver、ResizeObserver 时的输入、报价、360×568 弹窗测试。此项是能力降级模拟，不是真实旧内核或低端手机认证；本次未在真实旧 Android/iOS 设备上实测。

后续维护入口见 [前端复用指南](frontend-reuse-guide.md)。
