# PC Header 流式宽度与榜单详情分割线设计

日期：2026-07-14
状态：已实施；2026-07-14 追加移动端吸顶与底部主导航

## 目标

1. 将代币榜单详情弹层信息框分割线的可见度从 50% 调整为 20%。
2. 移除 PC 顶部 Header 固定 `1120px` 最大宽度，使其随视口伸缩，同时与屏幕左右各保持 `24px` 边距。
3. 移动端 Header 保持满宽并吸附在屏幕顶部，正文区域宽度不变。
4. 用适合 2～3 个主入口的贴底全宽导航替换移动端侧栏抽屉。

## 现状

- `.topbar` 位于带有 `16px` 内边距的 `.app-shell` 中，当前使用 `max-width: 1120px` 和水平自动外边距。
- `max-width: 860px` 的移动端规则会将 Header 扩展到页面边缘，并已有独立的负外边距和无最大宽度配置。
- 详情信息行分割线当前把既有线色与透明色按 `50%` 混合，最终 alpha 为 `0.5`。

## 方案

### PC Header

仅在 `min-width: 861px` 的 PC 范围内调整 `.topbar`：

```css
@media (min-width: 861px) {
  .topbar {
    max-width: none;
    width: calc(100% - 16px);
  }
}
```

`.app-shell` 已提供左右各 `16px` 的内边距。Header 在其可用宽度基础上再减少 `16px`，通过现有 `margin-left/right: auto` 居中后，Header 相对屏幕左右边距均为 `24px`：

```text
16px 外层内边距 + 8px Header 居中余量 = 24px
```

该方案不修改 `.app-shell`，因此正文、Swap、榜单和其他页面内容的宽度保持不变。移动端媒体查询不需要增加覆盖规则，因为 PC 样式限定在 `min-width: 861px`。

### 移动端吸顶与主导航

- `max-width: 860px` 下 `.topbar` 使用 `position: sticky; top: 0`，层级高于页面内容、低于固定底部导航；
- `html/body/#app` 的横向裁切使用 `overflow-x: clip`，避免 `overflow-x: hidden` 创建滚动容器并使 sticky 失效；
- EVM 与 Solana Header 统一复用 `MobileBottomNav`，由路由数组自然形成三项或两项布局；导航固定贴合屏幕底部并铺满宽度，图标在上、文字在下，当前项使用大面积圆角浅色背景；
- `.app-shell` 为固定导航预留内容底部空间和安全区；共享 `.dialog-backdrop` 的层级高于导航，移动端底部 sheet 打开时完整覆盖导航；
- `MobileBottomNav` 作为 `.topbar` 的同级元素渲染，不嵌套进带 `backdrop-filter` 的 Header，确保 `position: fixed` 始终相对视口定位；
- 底部导航使用固定定位、安全区内边距、主题面板与当前路由高亮；正文底部预留空间，避免最后一行内容被覆盖；
- 删除汉堡按钮、遮罩与侧栏抽屉，不保留两套移动端主导航状态。

### 信息框分割线

保留当前基于主题变量的线色计算，只将最终与透明色的混合比例从 `50%` 改为 `20%`：

```css
border-top: 1px solid color-mix(
  in srgb,
  color-mix(in srgb, var(--line) 72%, var(--text)) 20%,
  transparent
);
```

这样浅色、深色主题继续复用同一主题线色，最终计算 alpha 为 `0.2`。

## 测试与验收

### 自动化测试

- 静态 CSS 契约测试应确认分割线使用 `20%` 与 `transparent` 混合。
- 静态 CSS 契约测试应确认 PC 媒体查询下 `.topbar` 使用 `max-width: none` 和 `width: calc(100% - 16px)`。
- 保持现有移动端 `.topbar` 规则测试与组件行为测试通过。

### 浏览器验收

- 在常用 PC 视口下测量 Header 左右边距均为 `24px`，宽度随视口变化，不再停留在 `1120px`。
- 在 `390×844` 移动端视口下确认 Header 继续贴合页面宽度，滚动后顶部坐标保持 `0`，底部导航固定显示且无页面横向溢出。
- 打开代币详情弹层，确认信息框分割线计算透明度为 `0.2`，内容行仍清晰可辨。
- 检查页面和弹层无横向溢出，浏览器控制台无新增错误。

## 影响范围

- 修改 `src/styles/components.css`。
- 修改对应静态 CSS 单元测试。
- 同步项目状态、前端复用说明、计划索引及本次执行计划。
- 不修改组件结构、数据流、接口、状态管理、国际化文案或依赖。
