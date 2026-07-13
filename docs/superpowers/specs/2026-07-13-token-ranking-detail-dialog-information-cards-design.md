# MuskSwap 代币榜单详情弹层信息卡设计

更新时间：2026-07-13

## 1. 背景与目标

当前代币详情弹层最大宽度为 `520px`，顶部包含“币符 + 详情”标题，正文依次散列代币身份、合约地址、外部链接、QQ群和代币介绍。每条信息使用独立底部分隔线，地址与 QQ 支持复制，外部链接只能跳转，整体缺少清晰分组。

本次调整目标是：

- 移除可见弹层标题，只保留右上角关闭按钮和无障碍名称；
- 代币状态作为弹层左上角角标；
- 合约地址、X、Telegram、QQ群和其他链接统一放入一个信息框；
- HTTPS 外部链接同时支持安全新窗口跳转和复制；
- 合约地址支持复制，QQ 群号同时支持复制和按设备唤起 QQ 客户端；
- 代币介绍使用独立背景框；
- 使用用户提供的 48×48 PNG 平台图标，并补齐 QQ 与合约图标；
- 保持详情原始文本、弹层关闭、焦点恢复和移动端底部 Sheet 行为不变。

## 2. 已确认视觉结构

弹层从上到下分为三层：

1. 标题栏：头像、最多两行币符与右侧关闭按钮；
2. 状态：独立固定在弹层左上角；
3. 内容区：统一信息框、代币介绍背景框。

标题栏继续由 shared `BaseDialog` 提供：头像通过 `leadingAction` 渲染，可见 `title` 只显示币符，`ariaLabel` 仍为“{{symbol}} 详情”。

### 2.1 代币身份区

- 头像保持圆形，尺寸为 `44px`；
- 币符使用 `16px` 字号、`20px` 行高，允许长内容换行且最多两行、最大 `40px` 高度；
- 状态位于弹层左上角；“待开盘”使用蓝色、“预售中”使用警告色、“已开盘”使用成功色；
- 状态角标宽度随内容收紧，不占据身份区布局列。

## 3. 统一信息框

信息框使用一个圆角容器承载所有信息行：

- 背景使用轻微的 `panel-2` 混色；
- 边框使用 `var(--line)`；
- 圆角约 `12px`；
- 行高目标约 `48px`；
- 相邻行使用容器内部细分隔线，并在既有 line/text 混色基础上使用 `50%` 透明度；不为每行创建独立卡片；
- 多个同类型链接或群号分别渲染为独立行。

### 3.1 信息行结构

每行使用三列：

1. 左侧类型图标；
2. 中间信息内容；
3. 右侧 actions：可选外跳按钮与复制按钮并列。

图标原始资源为 48×48 PNG，CSS 显示尺寸统一为 `24px`，并放入 `32×32px` 的固定图标位。平台圆形图标不再额外套第二层明显圆形底，避免出现“双圆”；五张图片的高不透明有效内容宽高统一不小于 `45px`，避免源图透明内边距让 X、Telegram、其他链接视觉上偏小。

中间内容使用“小号类型名称 + 单行截断值”两层结构。完整值保存在 `title` 或链接 `href` 中，不因为视觉截断丢失。

### 3.2 跳转与复制规则

- 合约地址：中间为不可跳转文本，右侧复制完整地址；
- QQ 群：中间显示群号，右侧依次提供当前设备的 QQ 客户端协议入口和复制按钮；
- X、Telegram、其他链接：中间显示 URL，右侧依次提供安全新窗口外跳按钮和复制按钮；
- 外跳按钮使用用户提供的 `24×24` SVG path，通过 `currentColor` CSS mask 适配主题，不再使用正文内联 `↗`；
- HTTPS 外部链接继续使用 `target="_blank"` 和 `rel="noopener noreferrer"`；QQ 自定义协议不新开空白标签页；
- 复制继续复用 `CopyIconButton` 和现有反馈浮层；
- 左侧平台图标不新增焦点目标；右侧外跳按钮和复制按钮分别是两个明确焦点目标。

QQ 跳转按用户提供的客户端协议生成：Android/iOS/Mobile user agent 使用 `mqqapi://card/show_pslcard?...&uin=<群号>`；桌面端把 `{"groupUin":<群号>,"timeStamp":15064033744}\n` 转为大写双位 Hex 后拼入 `tencent://groupwpa/?subcmd=all&param=<hex>`。群号继续来自已通过十进制字符串校验的 `qqGroups`，不新增服务端字段。

## 4. 图标资产

目标目录：`public/assets/icons/token-ranking-detail/`。

计划文件：

- `x.png`：用户提供的 X 圆形图标；
- `telegram.png`：用户提供的 Telegram 圆形图标；
- `other-link.png`：用户提供的 WWW 圆形图标；
- `qq.png`：浅蓝色圆形底、白色 QQ 图形；
- `contract.png`：蓝紫渐变圆形底、白色六边形轮廓。
- `open-external.svg`：用户提供的 `24×24` 外跳 path，清理后使用 `fill="currentColor"`，由 CSS mask 在明暗主题中统一着色。

所有最终文件统一为 48×48 PNG，圆外透明。生成的 QQ 与合约初稿存在渲染棋盘格，进入实现前必须清理为真实 alpha 并在 48×48 下检查边缘；不能把棋盘格作为图片内容提交。用户源图若自带过宽透明边距，使用确定性裁切与高质量重采样统一有效内容直径，不重新绘制或改变品牌图形。

用户最初附加的 X、Telegram、其他链接 PNG 位于系统临时目录，该目录已在下一轮被清理，因此实现前需要用户重新附加这三张原图。不得用相似网络素材静默替换用户选定资产。

## 5. 组件设计

### 5.1 BaseDialog

为 shared `BaseDialog` 增加默认关闭的可选能力 `hideTitle?: boolean`：

- `false` 或未提供时保持所有现有弹层不变；
- `true` 时不渲染可见标题组，只保留 header actions 和关闭按钮；
- `title` 仍是必填字符串并继续作为默认 `aria-label`；
- 无标题 header 靠右对齐并移除多余底部间距。

不通过空字符串或纯 CSS 隐藏标题，避免空 `<h2>` 和无障碍名称缺失。

### 5.2 TokenRankingDetailDialog

现有 `ExternalLinks` 将重构为共享信息行模型，但保持在当前文件内，不为单一使用场景提前抽成全局组件。

推荐内部结构：

```tsx
<div class="token-ranking-detail-info-card">
  <DetailInfoRow kind="contract" ... />
  <DetailInfoRow kind="x" href={url} ... />
  <DetailInfoRow kind="telegram" href={url} ... />
  <DetailInfoRow kind="qq" href={buildQQGroupLink(group)} openInNewTab={false} ... />
  <DetailInfoRow kind="other" href={url} ... />
</div>
```

`DetailInfoRow` 的中间内容始终使用普通 `<div>`；若存在 `href`，则在右侧 actions 中增加独立 `<a>`。`openInNewTab` 明确区分 HTTPS 新窗口链接与 QQ 当前页自定义协议。右侧始终按数据能力渲染 `CopyIconButton`，不把按钮嵌套在链接内。

若代币没有任何可选社群链接，信息框仍至少显示合约地址。空数组不产生空行或空分组。

## 6. 代币介绍背景框

`.token-ranking-description` 改为独立背景框：

- 使用 accent/panel 轻混色、accent/line 边框、约 `12px` 圆角和 `12px` 内边距，与信息框背景形成可辨识层级；
- 不显示“代币介绍”标题，只保留说明正文；
- 正文继续 `white-space: pre-wrap`，保留数据原始换行；
- 长地址、链接和介绍均允许安全换行，不产生横向滚动。

## 7. 响应式与可访问性

- PC 继续使用最大 `520px` 弹层；
- `640px` 以下继续复用现有底部 Sheet，不新增第二套 DOM；
- 移动端信息行保持三列，必要时缩小图标位和水平 padding；合约值使用 `10px` 字号并保持单行完整显示；
- 对话框保留 Escape、遮罩关闭和关闭后焦点恢复；
- 每个复制按钮使用描述具体值类型的 ARIA label；
- 每个右侧外跳按钮使用具体平台名称的 ARIA label；
- 状态仍以文字表达，不只依赖颜色；
- 不新增钱包、交易或网络请求。

## 8. 测试与验收

### 8.1 自动化测试

- `BaseDialog` 现有 `hideTitle` 能力继续服务其他弹层，详情弹层改用 `leadingAction + title + ariaLabel`；
- 详情组件测试断言头像和币符位于 Header、dialog aria-label 正确、状态使用弹层左上角角标、信息框包含合约/X/Telegram/QQ/其他行；
- HTTPS 外链行断言安全跳转属性并可复制完整 URL；
- QQ 行断言桌面/移动协议构造结果、可点击且不设置 `_blank`，合约行继续保持不可跳转；
- 多链接分别成行，缺失可选数据不产生空行；
- 代币介绍仍展示原始说明；
- 静态资产测试断言 5 个 48×48 PNG 存在、具有真实 alpha，且高不透明有效内容宽高不小于 `45px`；
- 运行定向 Vitest、i18n 检查和完整 `pnpm run check`。

### 8.2 Control Chrome 验收

- 头像、最多两行币符和右上角关闭按钮位于同一 Header；
- 状态固定左上角且不遮挡 Header；
- 所有元信息位于一个统一信息框，行高、图标、分隔线和操作对齐；
- HTTPS 外链通过右侧外跳按钮打开目标，复制按钮不触发跳转；
- 合约可复制但不可跳转；QQ 可复制，并按桌面/移动设备提供对应客户端协议链接；
- 代币介绍位于无标题的独立背景框并保留换行；
- PC 和 `390×844` 移动端无横向溢出，控制台无新增 error；
- 验收不连接钱包、不签名、不广播交易。

## 9. 文档与提交

- 更新 `docs/project-status.md`、`docs/frontend-reuse-guide.md` 和榜单相关计划完成记录；
- 图标资产、测试、实现和文档按可审查的小提交落库；
- 不提交用户已有 `.superpowers/` 和 `public` 根目录未跟踪 SVG 文件。
