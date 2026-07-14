# Header 明暗主题快捷切换设计

日期：2026-07-14
状态：已实施

## 目标

1. 在 EVM 与 Solana Header 中提供始终可见的白天/黑夜快捷切换入口。
2. 保留设置弹层现有“深色模式”滑动开关，并让两个入口复用同一主题状态与切换行为。
3. 不增加第三种“跟随系统”模式，不引入新的全局状态库或图标依赖。
4. 保证 `320px` 起的移动端 Header 不换行、不横向溢出。

## 方案

### 共享控制组件

新增 `src/shared/components/ThemeModeControl.tsx`，通过 `variant` 提供两种展示：

- `header`：`38px` 紧凑图标按钮；浅色主题显示月亮，深色主题显示太阳，图标表达点击后的目标主题。
- `settings`：保留原有双图标滑动开关、`role="switch"` 和 `aria-checked` 语义。

组件只接收 `mode` 与 `onChange`，不自行保存状态。Header 使用动态 `title` / `aria-label` 明确表达“切换到深色模式”或“切换到浅色模式”。

### 状态与持久化

- EVM 与 Solana Shell 继续分别作为各自生态运行时内的唯一主题状态源。
- Header 与设置弹层消费同一组 `themeMode` / `changeTheme`。
- 两个生态统一通过 `storeTheme()` 写入 `w.theme`，通过 `applyTheme()` 更新根节点主题。
- 主题只允许 `light` / `dark`，刷新或切换生态时从同一缓存恢复。

### Header 布局

Header 操作区固定顺序为：

```text
网络 → 语言 → 主题 → 钱包
```

Header 样式位于首屏同步加载的 `src/styles/components.css`，不依赖设置弹层异步加载的 `dialog-extras.css`。按钮复用主题 token，并提供 hover、active、focus-visible 和 reduced-motion 兼容。

移动端在 `max-width: 480px` 时隐藏“网络不一致”的可见文字，只保留警告配色、网络图标、箭头、完整 `aria-label` 与 `title`，为主题按钮和已连接钱包预留稳定空间。

## 无障碍约束

- Header 入口使用原生 `button`，支持键盘 Enter/Space。
- 图标设置为装饰性内容，按钮使用动态可访问名称。
- 设置弹层继续使用 switch 语义并暴露当前选中状态。
- focus-visible 必须使用全局 focus ring，不移除键盘焦点反馈。

## 验收标准

- EVM 与 Solana Header 均显示主题按钮，设置弹层开关继续存在。
- 任一入口切换后，同一 Shell 内另一入口立即反映当前状态。
- 主题选择写入 `w.theme`，刷新与切换生态后保持。
- `320 / 360 / 390px` 下 Header 单行显示且无页面横向溢出。
- PC 下按钮位于语言与钱包之间，Header 原有吸顶和流式宽度不变。
- 控制台无新增错误，完整 `pnpm run check` 通过。
