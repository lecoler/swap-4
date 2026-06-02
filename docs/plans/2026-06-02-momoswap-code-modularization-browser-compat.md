# MomoSwap 代码模块化与老浏览器兼容方案

日期：2026-06-02

## 目标

- 清理已实现功能中的重复代码，优先抽离稳定的格式化、地址展示和通用 UI 片段。
- 避免为了“重构”打散报价状态机，先保留 `SwapPage` 里报价、缓存、乐观估算、提交刷新之间的完整闭环。
- 在不显著增加首屏体积的前提下，尽可能兼容较老的现代浏览器内核。

## 本轮已执行

- 将 USD 展示格式抽到 `formatUsdAmount`，移除 `AmountBox` 与 `UsdValuation` 的重复格式化逻辑。
- 将钱包地址缩写抽到 `compactWalletAddress`，移除 Header 与钱包详情弹层里的重复 `shortAddress`。
- 新增 `TokenAddressLine` 组件，统一代币合约地址省略与复制按钮。
- 为 `color-mix()` 和 `dvh` 增加 CSS fallback，老内核不支持新 CSS 时仍能显示可用样式。
- 新增运行时能力检测，缺少 `BigInt` 等 Web3 必需能力时先显示升级提示，不加载交易主应用。

## 浏览器兼容边界

当前项目是 Web3 Swap，依赖 `viem`、链上余额读取、报价估算和交易提交，代码里存在 `BigInt` 与 `bigint`。这意味着不能简单把构建目标降到 ES5/ES2017：

- `BigInt` 无法被常规 Babel/esbuild 安全转译成完全等价的老浏览器代码。
- 老版内核即使能加载 JS，也可能无法执行链上金额计算和交易参数处理。
- Vite 官方说明：生产默认面向 Baseline Widely Available；更老浏览器可用 `@vitejs/plugin-legacy` 生成 legacy chunks，但 legacy chunk 不能解决所有 Web3 BigInt 能力缺失。

建议最低运行目标：

- Chromium/Chrome/Edge：支持 `BigInt`、ESM、Fetch、Promise、URL、AbortController 的版本。
- Safari/iOS WebView：建议 Safari 14+ / iOS 14+ 作为交易功能最低线。
- 不支持 `BigInt` 的浏览器：展示“浏览器内核过旧，请升级或使用钱包内置浏览器”的提示，不进入交易主流程。

## 后续兼容实施步骤

1. 新增运行时能力检测（已完成）：
   - 检测 `BigInt`、`fetch`、`Promise`、`URL`、`AbortController`、`crypto.getRandomValues`。
   - 不满足时渲染轻量 Unsupported Browser 页面。
2. CSS 兼容继续补齐：
   - 保留所有 `color-mix()` 前置 fallback。
   - 对 `env(safe-area-inset-bottom)`、高级 backdrop/blur 等能力做非阻塞 fallback。
3. 构建策略：
   - 保持 `build.target: 'es2020'`，因为项目真实需要 `BigInt`。
   - 如果后续确实要兼容更老但仍支持 BigInt 的 WebView，再评估 `@vitejs/plugin-legacy`。
   - legacy 包必须单独评估体积，避免拖慢现代浏览器首屏。
4. 测试策略：
   - 增加能力检测单测（已完成）。
   - Playwright 增加“缺失 BigInt 时显示升级提示”的浏览器环境模拟测试（已完成）。
   - 真机验证：Android 老 WebView、TokenPocket/OKX/Binance/Gate 内置浏览器。

## 暂不执行项

- 暂不把 `SwapPage` 拆成多个 hooks：当前状态耦合强，先补测试和边界文档，再逐步拆报价 hook、余额 hook、风险/价格 hook。
- 暂不引入 `@vitejs/plugin-legacy`：会增加构建复杂度和额外产物，且不能解决 BigInt 缺失。
