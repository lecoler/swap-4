# MomoSwap Balance Refresh And Startup Check Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 梳理余额刷新策略，并检查当前首屏启动是否存在明显包体、请求或渲染阻塞问题。

**Architecture:** 当前余额分为首页输入框余额和选择代币弹层余额：首页余额按钱包/代币变化触发读取，选择代币弹层余额按打开弹层触发批量读取并使用 30 秒缓存。首屏检查以静态产物体积、入口依赖、懒加载边界和运行时首屏请求为主，不引入新框架。

**Tech Stack:** Vite, Preact, TypeScript, Vitest, Playwright/CDP, viem.

---

### Task 1: 余额刷新现状确认

**Files:**
- Inspect: `src/pages/swap/SwapPage.tsx`
- Inspect: `src/components/TokenSelector.tsx`
- Inspect: `src/wallet/token-balances.ts`
- Inspect: `src/wallet/balances.ts`

**Step 1: 确认首页余额触发条件**

检查 `SwapPage` 中余额 effect：
- 依赖应为 `wallet/tokenIn/tokenOut`
- 不应存在定时器轮询
- 上下币余额应并行读取

**Step 2: 确认选择代币弹层余额策略**

检查 `TokenSelector` 与 `loadTokenBalances`：
- 弹层打开时读取
- `TOKEN_BALANCE_TTL_MS = 30_000`
- ERC20 优先 multicall，失败降级并发单读

**Step 3: 输出结论**

输出当前刷新频率、优缺点和后续可选优化，不直接改代码。

---

### Task 2: 首屏构建产物检查

**Files:**
- Inspect: `package.json`
- Inspect: `vite.config.ts`
- Inspect: `dist/`

**Step 1: 运行生产构建**

Run:

```bash
npm run build
```

Expected:
- TypeScript pass
- Vite build pass
- 记录入口 chunk、CSS、最大 chunk 的 gzip 体积

**Step 2: 检查入口 chunk 是否异常变大**

重点关注：
- `App-*.js`
- `createTransport-*.js`
- `index-*.css`

若 `createTransport` 仍是最大 chunk，需要确认它是否首屏必需，或是否可继续延迟到钱包/交易动作时加载。

---

### Task 3: 首屏懒加载边界检查

**Files:**
- Inspect: `src/pages/swap/SwapPage.tsx`
- Inspect: `src/components/SwapPanel.tsx`
- Inspect: `src/quotes/default-quote-source-registry.ts`
- Inspect: `src/quotes/internal/*`

**Step 1: 确认弹层类组件懒加载**

检查以下组件是否仍通过 `useLazyComponent` 动态导入：
- `TokenSelector`
- `ManageTokensDialog`
- `SwapSettingsDialog`
- `SwapChartDialog`
- `TokenRiskDialog`

**Step 2: 确认内盘交易模块不进入首屏主包**

检查 Four/Flap 交易提交和合约模块：
- 询价 source 可以按当前路径加载
- 提交交易计划 `internal-trade-plan` 应保持动态导入
- 不应把确认弹层/交易提交相关大模块提前 import 到首屏

---

### Task 4: 运行时首屏请求检查

**Files:**
- Inspect via browser/CDP: `http://192.168.31.200:3000/`

**Step 1: 连接已有 Chrome 9222**

Run a Playwright CDP script to inspect:
- 首屏页面 URL
- 首屏文本是否正常出现
- 首屏 network 请求数量和类型
- 是否自动触发钱包连接请求

**Step 2: 记录风险**

若发现首屏主动请求过多，按类型分类：
- 必需：代币列表、seed 预询价、现价
- 可延迟：K线、风险弹层、选择代币余额、钱包交易模块

---

### Task 5: 回归验证

**Files:**
- Test: `src/tests/*.test.ts`

**Step 1: 运行关键测试**

Run:

```bash
npm run test:unit -- quote-display token-avatar routefi-errors amount-box quote-details
```

Expected: PASS

**Step 2: 格式检查**

Run:

```bash
git diff --check
```

Expected: no whitespace errors; Windows LF/CRLF warnings are acceptable.

---

### 后续可选优化

- 首页余额增加轻量刷新触发：交易提交成功后立即刷新一次。
- 页面可见时低频刷新输入框余额，例如 30-60 秒一次，隐藏页暂停。
- 选择代币弹层继续保留 30 秒缓存，避免大列表频繁 multicall。
- 若 `createTransport` 长期进入首屏关键路径，拆分钱包交易相关 viem 写操作到更晚阶段。

---

## 执行结果（2026-06-05）

- 首页输入框余额：仅在 `wallet / tokenIn / tokenOut` 变化时读取，不做定时轮询，上下币余额并行读取。
- 选择代币弹层余额：弹层打开时批量读取，`TOKEN_BALANCE_TTL_MS = 30_000`，ERC20 优先 multicall，失败降级单读。
- 生产构建通过：入口 `App` 约 111.61 kB（gzip 36.40 kB），CSS 约 48.03 kB（gzip 9.11 kB）。
- 默认首屏生产预览：14 个请求，包含 2 个 JS、1 个 CSS、6 张图片、4 个 fetch。
- 已修复默认首屏误加载内盘链上检测：BNB->USDT 默认进入页面不再加载 `internal-pool-resolver`、`internal-public-client`、`createTransport`、`http` 等内盘/viem 传输 chunk。
- 保留内盘能力：当本地 token metadata 已能识别内盘，或用户手动选择代币后，才按需加载链上 resolver 做 owner/募集币校正。
