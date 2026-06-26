# W V3 Liquidity Price Range UI Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 V3 添加流动性的价格区间设置做得更通俗易懂，主流程只展示当前价格、快捷比例、最低价和最高价，Tick 作为高级参数折叠展示。

**Architecture:** 保留现有 `priceToUsableTick` 和 adapter 校验作为协议安全边界。页面使用池子 `currentTick` 通过 `tickToHumanPrice` 换算当前价格，快捷比例以当前价为中心生成最低价/最高价，再复用现有价格到 Tick 的同步逻辑。K 线图不进入主流程，避免 UI 过重和价格方向误导；通用 `useKlineData` 仅保留给 Swap K 线弹层复用。

**Tech Stack:** Preact、TypeScript、Vite、Vitest、现有 V3 tick math、现有流动性 adapter。

---

## 执行结果

状态：已执行。

- 已新增 `src/market/use-kline-data.ts`，作为 Swap K 线弹层的数据读取 hook，保留 MuskSwap K 线接口和 GeckoTerminal 兜底能力。
- 已改造 `src/components/SwapChartDialog.tsx` 复用 `useKlineData`，不再在弹层内重复维护请求流程。
- 已新增 `tickToHumanPrice`，从 V3 池子 `currentTick` 换算 `1 token0 = ? token1` 的人类可读价格。
- 已改造 V3 添加流动性主流程：主界面显示“设置持仓区间”、当前价格、快捷比例、最低价/最高价卡片。
- Tick 已移入“协议价格刻度”高级区域。
- 已明确不在 V3 添加流动性主流程展示 K 线图。

## 背景

V3 添加流动性的核心难点是价格区间，而不是 K 线分析。普通用户需要理解：

- 当前价格是多少。
- 自己的资金在哪个价格范围内参与交易。
- 价格离开区间后仓位会暂停赚取手续费。

因此第一阶段采用轻量方案：

| 模块 | 处理 |
| --- | --- |
| 当前价格 | 由池子 `currentTick` 换算 |
| 快捷比例 | `10% / 20% / 50% / 全区间 / 自定义(0,100]百分比输入 / 手动设置` |
| 价格输入 | 用户输入最低价/最高价 |
| Tick | 高级设置折叠展示 |
| K 线图 | 不放入主流程 |

## 已完成任务

### Task 1: 抽取通用 K 线数据 hook

**Files:**

- Create: `src/market/use-kline-data.ts`
- Modify: `src/components/SwapChartDialog.tsx`
- Test: `src/tests/use-kline-data.test.tsx`

结果：

- `SwapChartDialog` 已复用 `useKlineData`。
- hook 支持显式池地址、自有 K 线接口、GeckoTerminal 兜底、禁用态和 abort。

### Task 2: V3 Tick 当前价换算

**Files:**

- Modify: `src/liquidity/math/ticks.ts`
- Test: `src/tests/liquidity-ticks.test.ts`

结果：

- 新增 `tickToHumanPrice`。
- 测试覆盖 `tick=0` 和价格到 Tick 再回到价格的近似关系。

### Task 3: V3 添加流动性价格区间 UI

**Files:**

- Modify: `src/liquidity/components/AddLiquidityPanel.tsx`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Modify: `src/styles/index.css`
- Test: `src/tests/add-liquidity-panel.test.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

结果：

- 主界面展示“设置持仓区间”。
- 显示当前价格。
- 提供快捷比例按钮。
- 价格输入保留为最低价/最高价。
- Tick 移入“协议价格刻度”高级区域。

### Task 4: 文档同步

**Files:**

- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/todo.md`

结果：

- 复用指南记录 `useKlineData`、`tickToHumanPrice` 和 V3 价格区间编辑器。
- 项目状态已调整为“价格区间编辑器”。
- TODO 已移除 V4/Bin 相关事项；当前项目只保留 V2/V3 流动性管理。

## 验收清单

- V3 添加流动性主流程不显示 K 线图。
- V3 添加流动性显示当前价格。
- 快捷比例可基于当前价生成最低价/最高价。
- Tick 不在主流程直接暴露。
- Swap K 线弹层仍可使用通用 K 线 hook。
- V4/Bin UI 大改不再保留为 TODO；V4 / Pancake Infinity 流动性管理已废弃。
