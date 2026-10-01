# 旧设备兼容与关键故障

核对日期：2026-09-06。保留支持边界与已知故障模式，细节值以共享组件、样式和门禁为准。

## 支持基线

- 项目目标：Android Chrome/System WebView 80+、iOS Safari/WKWebView 14+，以及当前主流浏览器。
- 业务模块、开发源码转换、依赖预构建、生产构建保持 ES2020/BigInt；低于基线只保证安全失败，不承诺交易。
- 模块入口前的经典启动脚本须 ES5 可解析。不能把运行时能力检测当作语法解析保护。
- 以实际能力判断支持，不用 UA 分支复制业务组件；UA 只用于本地诊断，不上传。
- 这些是支持目标和实现策略，不是已完成每台旧设备实测的声明。
- 聚合 Swap 池来源 Worker 同样按此基线构建；创建失败、启动握手超时或运行错误时，服务自动切到主线程同一引擎，不要求 UI 管理、不按 UA 分支。使用基础 `AbortController/signal.aborted`，不依赖新版 `AbortSignal.throwIfAborted/timeout/any`；说明见 [池来源 Worker](../trading/swap-aggregator/pool-sources.md)。

## 必须保留的公共行为

- 启动失败保留可读诊断；慢加载是可恢复状态，不误报失败。动态资源加载失败的自动刷新有次数限制，语法/渲染错误不循环刷新。
- BaseDialog 统一管理 visualViewport 的尺寸和偏移、目标高度、滚动锁、焦点和入场；业务组件不能另做定位、滚动锁或动画旁路。
- 长弹层使用传统纵向 flex；header/footer 固定，body 可收缩且单独滚动。目标高度由调用方声明，不持续测量内容高度驱动布局。
- 选币/manage 共用 TokenDialogShell，切换内容不重建外层和滚动锁。多个弹层按 owner 计数管理锁，最后一个关闭才恢复页面。
- 关键选中态同时提供 ARIA 与基础 CSS 主题色，键盘焦点可见；触摸/鼠标焦点不依赖旧 WebView 不可靠的 outline 效果。
- 保留 reduce-motion、safe-area、缺少 requestIdleCallback/IntersectionObserver/ResizeObserver 等能力时的降级。
- 主题、mask、布局和尺寸语法按现有 CSS 门禁使用兼容实现；不能只在桌面浏览器验证。

## 不要重复踩的坑

| 故障 | 原因与正确入口 |
| --- | --- |
| 旧 WebView 开发页直接白屏 | 开发转换/prebundle 使用过新语法；同时核对 Vite 各 target 与 ES5 启动脚本 |
| JS 无法解析时没有升级/失败提示 | 提示本身也依赖模块脚本；保留 index.html 的静态诊断和经典启动监听 |
| 更新版本后 chunk 404 不断刷新 | 旧 HTML 与 hash 资源不一致；预加载错误只允许受控重试，二次失败保留原始原因 |
| bottom sheet 被键盘遮挡、长列表无法滚动 | 固定 layout viewport 或 panel 不可收缩；复用 BaseDialog 的 visualViewport 和 flex body |
| 一个弹层关闭导致其他弹层背景可滚动 | 独立布尔锁互相覆盖；共用 owner 引用计数 |
| sticky Header 或 fixed 定位异常 | body/#app 横向 overflow 创建额外滚动容器；沿用现有根裁切策略 |
| 旧内核 gap、颜色、mask 或控件高亮丢失 | 使用了不支持的 CSS 或只有现代伪类；保留 flex-gap fallback、静态主题、WebKit mask 与 ARIA 状态 |
| spinner 只剩一个点、图标不居中 | 空伪元素拉伸/字体基线不可靠；使用固定尺寸真实元素及传统 transform |
| 改动分包后移动榜单样式失效 | media query 加载顺序改变；基础与响应式规则同属既有延迟样式边界 |

## 修改与检查入口

- 共享实现：[components](../../src/shared/components/)、[styles](../../src/styles/)、[index.html](../../index.html)。
- 语法/样式检查：[assert-css-compat.mjs](../../scripts/assert-css-compat.mjs)。
- 构建后的 fallback 检查：[assert-flex-gap-fallback-build.mjs](../../scripts/assert-flex-gap-fallback-build.mjs)。
- 预算和静态依赖：[性能预算](performance.md)。
- 交互回归：[e2e](../../e2e/) 中的移动视口、缺失能力和弹层场景。

对影响布局/输入/钱包交互的改动检查短屏、长列表、浅深主题、语言、焦点与关闭恢复。
模拟降级不能替代真实旧内核；没有实际设备证据时如实说明，不复制旧验收表为新结论。
