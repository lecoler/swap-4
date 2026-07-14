# Header Theme Toggle Implementation Plan

**Goal:** 在 EVM/Solana Header 增加紧凑明暗主题切换入口，同时保留设置弹层开关，并统一主题状态与持久化。

**Architecture:** 新增 shared `ThemeModeControl`，Header 使用 `header` 变体、设置弹层使用 `settings` 变体；组件不拥有状态，EVM/Solana Shell 继续持有 `themeMode`，统一写入 `w.theme`。

**Tech Stack:** Preact、TypeScript、CSS、Vitest、Vite、Control Chrome

## 已执行任务

### 1. 锁定交互契约

- 新增 `ThemeModeControl` 组件测试，覆盖浅色到深色、深色到浅色和设置 switch 语义。
- 扩展 EVM/shared Header 测试，锁定“网络 → 语言 → 主题 → 钱包”顺序。
- 扩展 EVM/Solana Shell 测试，锁定 `w.theme` 持久化与根节点主题更新。

### 2. 实现共享控件与 Header 接入

- 新增 `src/shared/components/ThemeModeControl.tsx`。
- 设置弹层复用 `settings` 变体，保留原视觉和语义。
- EVM `AppHeader` 与 shared `AppHeaderView` 接入 `header` 变体。
- 新增简体、繁体主题切换文案。

### 3. 统一状态与响应式样式

- EVM/Solana Shell 将同一主题 handler 同时传给 Header 与页面设置入口。
- Solana `changeTheme()` 补齐 `storeTheme()`。
- Header 按钮样式放入 `components.css`，不依赖异步弹层 CSS。
- `max-width: 480px` 时隐藏网络不一致可见文字，避免窄屏溢出。

### 4. 验证与验收

- TDD RED：新增测试首次运行出现 `5` 个失败文件，分别命中组件缺失、Header 入口缺失、Shell 入口缺失和 CSS 契约缺失。
- 定向 GREEN：相关 `8` 个测试文件、`65` 个测试全部通过。
- 完整校验：`pnpm run check` 通过，包含 `193` 个测试文件、`1178` 个测试、`482` 个 i18n key、TypeScript、Vite 构建、生产日志扫描和首屏运行时边界检查。
- Control Chrome：在用户现有页面确认 Header 按钮已渲染于语言与钱包之间；`320 / 360 / 390px` 下按钮均为 `38×38px`、Header 无横向溢出，`1440px` 下 Header 继续保持左右 `24px` 边距；移动端截图视觉正常，控制台错误数为 `0`。
- 当前 Chrome 页面可完成结构、计算样式、响应式和日志读取，但自动输入通道未响应，因此浏览器内实际点击由 EVM/Solana Shell 交互测试与共享组件点击测试覆盖。

## 提交范围

只提交主题组件、Header/Shell 接入、样式、i18n、测试和本文档；不提交工作区原有 `.superpowers/` 与 `public` 根目录未跟踪 SVG。
