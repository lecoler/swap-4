# 生态运行时边界

## 启动顺序

1. `src/main.tsx` 只做浏览器能力检测和样式加载。`getBrowserSupportReport()` 不通过时仅渲染 `UnsupportedBrowser`，不会加载 App、探测模块或生态运行时。
2. 能力检测通过后动态加载 `src/app/App.tsx`。
3. `src/app/layout/AppShell.tsx` 只负责语言、主题、轻量注入网络探测、首屏 loading/提示态和生态分发。
4. 只有确认可进入 EVM 时，才动态 `import('../../ecosystems/evm/EvmShell')`。

## 目录归属

- `src/app/**`：品牌壳、主题/语言、网络探测、生态选择、首屏提示态；不得静态 import `src/ecosystems/evm/**` 或 `src/ecosystems/solana/**`。
- `src/config/networks.ts`：全局网络选择配置，包含网络类型、展示名、图标和 EVM `chainId`；首屏网络选择弹层与 EVM 内部网络弹层都直接使用这一份配置。
- `src/ecosystems/evm/**`：当前已实现的 EVM 业务，包括 Swap、Liquidity、钱包、RPC、token、quote、RouteFi、Handler、risk、tx、history 和 EVM-only 组件。
- `src/ecosystems/solana/**`：Solana 生态目录。当前版本只做注入识别和暂不支持提示；`docs/plans/2026-07-01-w-solana-swap-integration.md` 执行后才允许放入 Solana 钱包、RPC、quote/swap、风险和 SOL/wSOL 包装运行时。
- `src/shared/**`：真正链无关的基础设施，例如 i18n、theme、format、scheduler、browser compat，以及 shared `BaseDialog` / `NetworkSelectionDialog`。

## 首屏保护

- 探测期间渲染 `SwapLoadingPreview`，使用轻量 CSS 生成高斯模糊 Swap 占位卡片。
- 同时检测到 EVM 与 Solana 且没有缓存网络偏好时，渲染 `NetworkPendingShell`：Header 只保留品牌、“请选择”网络按钮和复用 shared `SelectControl` 的语言入口，Swap 卡片整卡低强度高斯模糊且禁用，“选择网络”弹层默认打开并可从 Header 重新打开。
- 无已保存 EVM 钱包且无可读注入网络时，渲染“请用 DApp 浏览器访问”。
- Solana 注入只检测 `window.solana`、`window.phantom?.solana`、`window.backpack`、`window.solflare` 等对象，不连接、不请求账户。
- EVM 注入只读取公开 `chainId` 或无授权 `eth_chainId`，不请求账户。
- 当前全局网络选择配置只开放 BSC EVM 和 Solana 类型入口；Solana 仍进入暂不支持提示，且 EVM 内部网络弹层也展示 Solana 入口并交回 App 层切换。Solana Swap 计划执行后，App 层只能动态加载 `SolanaShell`，不得静态导入 `@solana/web3.js`、`@solana/spl-token`、muskcloud Solana endpoint 或 Buffer/polyfill。探测到未在全局配置开放的 EVM 链时，App 层直接显示不支持提示，不加载 EVM runtime，也不启动 BSC RPC。

## 防回流检查

- `pnpm run check:first-screen-runtime` 会扫描生产构建中的 `App-*.js`，禁止 BSC RPC、RouteFi/Handler、常用 EVM token 地址、viem client 创建和交易历史等运行时标记进入首屏 chunk。
- 同一脚本还会扫描 `src/app/**`，禁止静态导入 `src/ecosystems/evm/**` 或 `src/ecosystems/solana/**`；仅允许动态加载生态入口。
- `scripts/measure-first-screen.mjs` 在无钱包环境下接受 loading preview、DApp 浏览器提示、Solana 不支持或真实 Swap 作为首屏可见状态。
