# Token Ranking Detail Icon And QQ Link Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 统一详情信息卡五类图标的有效内容尺寸，并按桌面端/移动端 QQ 协议为 QQ 群行补充可点击跳转。

**Architecture:** 保持现有 `DetailInfoRow` 结构和 48×48 PNG 文件不变，只裁去 X、Telegram、其他链接图标的多余透明边距并回填到统一画布。新增无依赖的 QQ 群链接构造模块，组件根据浏览器 user agent 选择 `tencent://` 或 `mqqapi://`；QQ 自定义协议在当前页唤起客户端，HTTPS 外链继续安全新窗口打开。

**Tech Stack:** Preact、TypeScript、Vitest、Testing Library、Vite、PNG alpha 资源

---

### Task 1: 锁定图标与 QQ 链接行为

**Files:**
- Create: `src/shared/token-ranking/qq-group-link.ts`
- Create: `tests/unit/qq-group-link.test.ts`
- Modify: `tests/unit/seo-static-assets.test.ts`
- Modify: `tests/unit/token-ranking-panel.test.tsx`

1. 先为移动端链接、桌面端纯十六进制链接和 user agent 分流写失败测试。
2. 为五张详情图标写 alpha 有效内容边界测试，要求 48×48 RGBA 且可见内容直径至少 45px。
3. 把 QQ 信息行测试改为可点击链接，并断言自定义协议不使用 `_blank`。
4. 分别运行相关 Vitest 文件，确认失败原因正是链接模块缺失、QQ 尚不可点击和图标透明边距过大。

### Task 2: 实现最小改动

**Files:**
- Create: `src/shared/token-ranking/qq-group-link.ts`
- Modify: `src/shared/token-ranking/TokenRankingDetailDialog.tsx`
- Modify: `public/assets/icons/token-ranking-detail/x.png`
- Modify: `public/assets/icons/token-ranking-detail/telegram.png`
- Modify: `public/assets/icons/token-ranking-detail/other-link.png`

1. 用 `buildQQGroupLink(group, userAgent)` 生成协议链接：移动端使用 `mqqapi://...&uin=<群号>`，桌面端把 `{"groupUin":<群号>,"timeStamp":15064033744}\n` 按字节转为大写 Hex 后拼入 `tencent://groupwpa/`。
2. 为 `DetailInfoRow` 增加是否新窗口打开的显式选项；X、Telegram、其他链接保持 `_blank`，QQ 不设 `target`。
3. 对 X、Telegram、其他链接 PNG 做透明边界裁切与高质量重采样，使有效圆形内容与 QQ、合约图标接近，同时保留 48×48 RGBA 和透明四角。
4. 运行定向测试并确认全部通过。

### Task 3: 验证、文档和提交

**Files:**
- Modify: `docs/superpowers/specs/2026-07-13-token-ranking-detail-dialog-information-cards-design.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/plans/2026-07-13-w-token-ranking-detail-information-cards.md`

1. 使用 `pnpm exec vitest run` 运行定向测试，再执行 `pnpm run check`。
2. 在已打开的 Chrome 页面验证五类图标视觉大小、桌面 QQ 协议 href、复制按钮和 HTTPS 外链行为。
3. 更新现有详情弹层设计、复用约束、项目状态和已完成计划，移除“QQ 只能复制”的过期描述。
4. 检查 `git diff`，只暂存本次相关文件并提交。
