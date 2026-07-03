# W First Screen Resource Boundary And Ecosystem Loading Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 修复无钱包首屏提前下载 EVM 重包的问题，并把 EVM / Solana 生态包加载时机、体积预算和资源级回归检查长期固化。

**Architecture:** 先把“源码 App chunk 干净”升级为“首屏实际资源请求干净”：扫描 `dist/index.html`、入口 chunk 和 Playwright 首屏资源列表。再调整 Vite/Rollup 手动分块，确保 `viem`、EVM runtime、Solana runtime 只在进入对应生态后加载。最后按预算记录图片、语言包和 Solana 业务壳二级懒加载候选。

**Tech Stack:** Preact、TypeScript、Vite 7、Rollup `manualChunks` / `onlyExplicitManualChunks`、Playwright、Vitest、pnpm。

**Result:** 已执行完成。资源级边界扫描已覆盖 `dist/index.html`、入口 chunk、`App` chunk 和 Playwright 首屏本地请求；无钱包首屏 `forbiddenLocal=0`，EVM/Solana 业务 JS 下载量为 `0KB`。最终关键体积：`EvmShell` 6.72KB gzip、`SwapPage` 16.84KB gzip、`evm-viem` 70.55KB gzip、`evm-crypto` 19.15KB gzip、`SolanaShellEntry` 9.11KB gzip、`SolanaShell` 76.53KB gzip；首屏关键图片 40.20KB encoded。

---

## 当前基线

执行环境：2026-07-03，`pnpm run check` 通过，`pnpm run measure:first-screen` 通过。

当前构建关键体积：

| 产物 | gzip / encoded 体积 | 当前问题 |
| --- | ---: | --- |
| `assets/index-*.js` | 7.75KB | 入口体积正常 |
| `assets/App-*.js` | 4.82KB | App 源码边界正常 |
| `assets/evm-viem-*.js` | 88.01KB | 当前被 `dist/index.html` 通过 `modulepreload` 提前下载 |
| `assets/evm-runtime-*.js` | 4.79KB | 当前被 App 资源图提前拉入 |
| `assets/EvmShell-*.js` | 28.44KB | 进入 EVM 后加载，体积接近建议目标 |
| `assets/SolanaShellEntry-*.js` | 9.02KB | 进入 Solana 后加载，体积达标 |
| `assets/SolanaShell-*.js` | 79.82KB | 进入 Solana 后加载，低于硬上限但高于建议目标 |
| 首屏品牌/链图图片 | 约 66.7KB encoded | `sol.png` 与品牌图偏大 |

首屏测量：

| Profile | Shell visible | FCP | Load | RPC | Overflow |
| --- | ---: | ---: | ---: | ---: | --- |
| desktop | 91ms | 108ms | 92ms | 0 | false |
| mobile | 73ms | 64ms | 73ms | 0 | false |

已确认的资源级问题：

- `dist/index.html` 存在 `evm-viem-*.js` 的 `modulepreload`。
- `dist/assets/index-*.js` 静态 import 了来自 `evm-viem` 的 Vite preload helper。
- `dist/assets/App-*.js` 静态 import 了 `evm-runtime` 中被 Rollup 合并进去的 shared app 代码。
- `scripts/assert-first-screen-runtime-boundary.mjs` 只扫描 `App-*.js` 和源码 import，因此漏掉了资源级首屏预加载问题。

## 预算目标

| 场景 / 产物 | 建议目标 | 硬上限 | 验收 |
| --- | ---: | ---: | --- |
| 无钱包首屏下载的 EVM 业务 JS | `0KB` | `0KB` | `.tmp/first-screen-load-latest.json` 无 `EvmShell` / `evm-viem` / `evm-runtime` |
| 无钱包首屏下载的 Solana 业务 JS | `0KB` | `0KB` | `.tmp/first-screen-load-latest.json` 无 `SolanaShellEntry` / `SolanaShell` |
| `assets/index-*.js` | `<= 8KB gzip` | `<= 10KB gzip` | `pnpm run build` |
| `assets/App-*.js` | `<= 6KB gzip` | `<= 8KB gzip` | `pnpm run build` |
| 初始全局 CSS | `<= 15KB gzip` | `<= 30KB gzip` | `pnpm run build` |
| EVM 入口 `EvmShell-*.js` | `<= 25KB gzip` | `<= 30KB gzip` | 只在进入 EVM 后加载 |
| EVM vendor `evm-viem-*.js` | 只在进入 EVM 后加载 | `<= 90KB gzip` | 首屏禁载 |
| Solana 前置入口 `SolanaShellEntry-*.js` | `<= 10KB gzip` | `<= 12KB gzip` | 只在进入 Solana 后加载 |
| Solana 业务壳 `SolanaShell-*.js` | `<= 75KB gzip` | `<= 85KB gzip` | 只在进入 Solana 后加载 |
| 首屏关键本地图片 | `<= 35KB encoded` | `<= 50KB encoded` | Playwright top assets |

## 非目标

- 不引入新的 UI 框架、钱包 UI Kit 或图表库。
- 不把 `@jup-ag/wallet-adapter`、`@solana/wallet-adapter-wallets` 等 Solana 钱包 adapter 依赖引入首屏。
- 不改变 EVM / Solana 交易语义、RPC 调度、报价策略或钱包连接行为。
- 不为降低体积删除功能。
- 不把 `src/shared/**` 粗暴打成一个大 shared chunk 进入首屏。

---

### Task 1: 补资源级首屏边界扫描

**Files:**
- Modify: `scripts/assert-first-screen-runtime-boundary.mjs`
- Test: `pnpm run build`
- Test: `pnpm run check:first-screen-runtime`

**Step 1: 扩展扫描输入**

在 `scripts/assert-first-screen-runtime-boundary.mjs` 中新增：

```js
const HTML_ENTRY = path.resolve(process.cwd(), 'dist', 'index.html');

const FORBIDDEN_FIRST_SCREEN_RESOURCES = [
  'evm-viem',
  'evm-runtime',
  'SolanaShellEntry',
  'SolanaShell',
  '@solana/web3.js',
  '@solana/spl-token',
  'node.muskcloud.club/sol',
];

async function newestEntryChunk(files) {
  const entryChunks = files
    .filter((file) => /^index-.*\.js$/.test(file.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs);
  return entryChunks[0];
}
```

**Step 2: 扫 `dist/index.html`**

读取 `dist/index.html`，检查 `modulepreload` / `script` / `link` 中是否包含 forbidden resource：

```js
const html = await readFile(HTML_ENTRY, 'utf8').catch(() => '');
const foundForbiddenHtmlResources = FORBIDDEN_FIRST_SCREEN_RESOURCES.filter((symbol) => html.includes(symbol));
```

**Step 3: 扫入口 chunk**

读取最新 `dist/assets/index-*.js`，检查是否静态 import 或 mapDeps 提前引用 forbidden resource：

```js
const entryChunk = await newestEntryChunk(files.filter((file) => file.isFile()));
const entrySource = entryChunk
  ? await readFile(path.join(ASSETS_DIR, entryChunk.name), 'utf8')
  : '';
const foundForbiddenEntryResources = FORBIDDEN_FIRST_SCREEN_RESOURCES.filter((symbol) => entrySource.includes(symbol));
```

**Step 4: 输出但暂不接入严格失败**

先输出：

```js
console.log(`[first-screen-runtime] HTML forbidden resources: ${foundForbiddenHtmlResources.length ? foundForbiddenHtmlResources.join(', ') : 'none'}`);
console.log(`[first-screen-runtime] Entry forbidden resources: ${foundForbiddenEntryResources.length ? foundForbiddenEntryResources.join(', ') : 'none'}`);
```

第一步不要让 `pnpm run check` 失败，避免在修复 chunk 边界前阻塞其它开发。

**Step 5: 验证当前基线会暴露问题**

Run:

```bash
pnpm run build
pnpm run check:first-screen-runtime
```

Expected before Task 2:

- `Forbidden symbols: none`
- `App static ecosystem imports: none`
- `HTML forbidden resources: evm-viem`
- `Entry forbidden resources: evm-viem, evm-runtime`

**Step 6: Commit**

```bash
git add scripts/assert-first-screen-runtime-boundary.mjs
git commit -m "test: report first screen resource leaks"
```

---

### Task 2: 修复 Vite / Rollup 手动分块边界

**Files:**
- Modify: `vite.config.ts`
- Test: `pnpm run build`
- Test: `pnpm run check:first-screen-runtime`

**Step 1: 添加 `onlyExplicitManualChunks`**

Rollup 函数式 `manualChunks` 默认会把静态依赖并入手动 chunk。先在 `build.rollupOptions.output` 下加：

```ts
onlyExplicitManualChunks: true,
```

目标配置：

```ts
rollupOptions: {
  output: {
    onlyExplicitManualChunks: true,
    manualChunks(id) {
      const normalizedId = id.replace(/\\/g, '/');
      if (normalizedId.includes('/node_modules/viem/')) return 'evm-viem';
      if (normalizedId.includes('/src/ecosystems/evm/runtime/')) return 'evm-runtime';
    },
  },
},
```

**Step 2: 构建并检查 HTML**

Run:

```powershell
pnpm run build
Get-ChildItem dist/assets -Filter "index-*.js" | ForEach-Object { rg -n "EvmShell|evm-viem|evm-runtime|SolanaShell" $_.FullName }
Get-ChildItem dist/assets -Filter "App-*.js" | ForEach-Object { rg -n "EvmShell|evm-viem|evm-runtime|SolanaShell" $_.FullName }
rg -n "EvmShell|evm-viem|evm-runtime|SolanaShell" dist/index.html
```

Expected:

- `dist/index.html` 不再包含 `evm-viem`。
- `dist/index.html` 不再包含 `EvmShell` / `evm-runtime`。
- `dist/assets/index-*.js` 不再静态 import `evm-viem`。
- `dist/assets/App-*.js` 不再静态 import `evm-runtime`。

**Step 3: 如果仍泄漏，移除 EVM runtime 手动 chunk 规则**

若 Step 2 仍失败，先删除这条规则：

```ts
if (normalizedId.includes('/src/ecosystems/evm/runtime/')) return 'evm-runtime';
```

原因：`src/ecosystems/evm/runtime/**` 本身很小，强制手动 chunk 的收益低于它吸收 shared 依赖后的风险。保留动态 import 入口即可让 Vite/Rollup 生成异步 chunk。

**Step 4: 如果 Vite preload helper 仍落到 `evm-viem`，隔离 helper**

若 `dist/assets/index-*.js` 仍从 `evm-viem` import Vite preload helper，先用构建产物确认 helper 标记，然后尝试在 `manualChunks()` 中增加显式小 chunk：

```ts
if (normalizedId.includes('vite/preload-helper')) return 'vite-preload-helper';
```

只在确认 `onlyExplicitManualChunks` 仍不足时添加，不提前增加 chunk 数。

**Step 5: 执行首屏测量**

Run:

```powershell
pnpm run build
$preview = Start-Process -FilePath "pnpm.cmd" -ArgumentList @("exec", "vite", "preview", "--host", "127.0.0.1", "--port", "4173") -WindowStyle Hidden -PassThru
try {
  Start-Sleep -Seconds 2
  pnpm run measure:first-screen
} finally {
  Stop-Process -Id $preview.Id -ErrorAction SilentlyContinue
}
```

Expected:

- desktop/mobile `rpc=0`。
- `.tmp/first-screen-load-latest.json` top assets 不再出现 `evm-viem` / `evm-runtime`。
- `index-*.js` 和 `App-*.js` gzip 不明显增加。

**Step 6: Commit**

```bash
git add vite.config.ts
git commit -m "perf: keep evm chunks out of first screen preload"
```

---

### Task 3: 将资源级扫描改为严格检查

**Files:**
- Modify: `scripts/assert-first-screen-runtime-boundary.mjs`
- Inspect: `package.json`
- Test: `pnpm run check:first-screen-runtime`
- Test: `pnpm run check`

**Step 1: 严格失败条件**

在 Task 2 修复后，将 HTML / entry forbidden resource 接入 strict：

```js
if (STRICT && foundForbiddenHtmlResources.length) {
  console.error('[first-screen-runtime] Runtime chunks leaked into index.html preload.');
  process.exit(1);
}

if (STRICT && foundForbiddenEntryResources.length) {
  console.error('[first-screen-runtime] Runtime chunks leaked into entry chunk preload graph.');
  process.exit(1);
}
```

**Step 2: 保持 `package.json` 检查顺序**

确认 `check` 仍保持：

```json
"check": "pnpm run test:unit && pnpm run check:i18n && pnpm run build && pnpm run check:first-screen-runtime"
```

不需要新增依赖。

**Step 3: 验证**

Run:

```bash
pnpm run check:first-screen-runtime
pnpm run check
```

Expected:

- forbidden symbols: none
- HTML forbidden resources: none
- Entry forbidden resources: none
- unit / i18n / build 全部通过

**Step 4: Commit**

```bash
git add scripts/assert-first-screen-runtime-boundary.mjs
git commit -m "test: enforce first screen resource boundary"
```

---

### Task 4: 扩展首屏测量输出

**Files:**
- Modify: `scripts/measure-first-screen.mjs`
- Test: `pnpm run measure:first-screen`

**Step 1: 保留所有本地资源明细**

在 `runProfile()` 返回值里增加 `localDetails`，记录本地请求的 `atMs`、`url`、`resourceType` 和资源大小。当前脚本只保存 top assets，不方便做回归对比。

```js
const localResourceByUrl = new Map(
  performanceData.resources
    .filter((item) => item.name.startsWith(`${targetOrigin}/`) || item.name === targetOrigin)
    .map((item) => [item.name, item]),
);

const localDetails = localRequests.map((request) => {
  const resource = localResourceByUrl.get(request.url);
  return {
    atMs: request.atMs,
    url: request.url,
    method: request.method,
    resourceType: request.resourceType,
    transferSize: resource?.transferSize ?? null,
    encodedBodySize: resource?.encodedBodySize ?? null,
    decodedBodySize: resource?.decodedBodySize ?? null,
  };
});
```

**Step 2: 增加 forbidden resource 统计**

新增：

```js
const forbiddenResourcePatterns = [
  /EvmShell/i,
  /evm-viem/i,
  /evm-runtime/i,
  /SolanaShellEntry/i,
  /SolanaShell/i,
];

const forbiddenLocalResources = localDetails.filter((request) =>
  forbiddenResourcePatterns.some((pattern) => pattern.test(request.url)),
);
```

返回：

```js
forbiddenLocalResources,
```

**Step 3: 控制台输出**

更新 summary：

```js
`forbiddenLocal=${result.requests.forbiddenLocalResources.length}`
```

**Step 4: 验证**

Run:

```powershell
pnpm run build
$preview = Start-Process -FilePath "pnpm.cmd" -ArgumentList @("exec", "vite", "preview", "--host", "127.0.0.1", "--port", "4173") -WindowStyle Hidden -PassThru
try {
  Start-Sleep -Seconds 2
  pnpm run measure:first-screen
} finally {
  Stop-Process -Id $preview.Id -ErrorAction SilentlyContinue
}
```

Expected:

- 输出包含 `forbiddenLocal=0`。
- `.tmp/first-screen-load-latest.json` 可用于核对 EVM / Solana runtime 是否被请求。

**Step 5: Commit**

```bash
git add scripts/measure-first-screen.mjs
git commit -m "test: report first screen local resources"
```

---

### Task 5: 首屏图片资源压缩

**Files:**
- Inspect: `public/assets/brand/musk-logo.png`
- Inspect: `public/assets/brand/nav-title-light.png`
- Inspect: `public/assets/brand/nav-title-dark.png`
- Inspect: `public/assets/chains/sol.png`
- Modify only if optimized replacements are available: `public/assets/**`
- Test: `pnpm run measure:first-screen`

**Step 1: 记录当前图片体积**

Run:

```powershell
Get-ChildItem public/assets/brand,public/assets/chains -File | Select-Object Name,Length
```

Expected current notable sizes:

- `musk-logo.png` 约 25.83KB
- `nav-title-light.png` 约 6.18KB
- `nav-title-dark.png` 约 6.29KB
- `sol.png` 约 28.42KB

**Step 2: 优先替换 Solana 链图标**

目标：

- `public/assets/chains/sol.png` 或等价 SVG/WebP 控制到 `<= 8KB`。
- 保持透明背景、显示尺寸、暗色/亮色主题可读性。
- 若改扩展名，必须同步 `src/config/networks.ts` 和所有引用。

**Step 3: 优先替换品牌 logo**

目标：

- `public/assets/brand/musk-logo.png` 控制到 `<= 12KB`。
- 两张 title 图合计控制到 `<= 8KB`，或改用一张可主题复用资源。

**Step 4: 不新增图片压缩依赖**

如果本地没有可靠压缩工具，不在本计划中新增依赖；先把图片作为设计资产重新导出后替换。

**Step 5: 验证**

Run:

```powershell
pnpm run build
$preview = Start-Process -FilePath "pnpm.cmd" -ArgumentList @("exec", "vite", "preview", "--host", "127.0.0.1", "--port", "4173") -WindowStyle Hidden -PassThru
try {
  Start-Sleep -Seconds 2
  pnpm run measure:first-screen
} finally {
  Stop-Process -Id $preview.Id -ErrorAction SilentlyContinue
}
```

Expected:

- 首屏关键本地图片 `encodedBodySize` 合计 `<= 50KB`，建议 `<= 35KB`。
- 无横向溢出。
- Header 与网络选择弹层视觉无明显劣化。

**Step 6: Commit**

```bash
git add public/assets src/config/networks.ts
git commit -m "perf: compress first screen image assets"
```

如果没有替换图片，仅记录审计结果，不提交。

---

### Task 6: EVM 入口体积复核

**Files:**
- Inspect: `src/ecosystems/evm/EvmShell.tsx`
- Inspect: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Inspect: `src/ecosystems/evm/features/swap/page/*runtime.ts`
- Modify only if budget exceeded
- Test: `pnpm run build`

**Step 1: 确认 EVM 只在进入 EVM 后加载**

Run:

```powershell
pnpm run build
Get-ChildItem dist/assets -Filter "index-*.js" | ForEach-Object { rg -n "EvmShell|evm-viem|evm-runtime" $_.FullName }
Get-ChildItem dist/assets -Filter "App-*.js" | ForEach-Object { rg -n "EvmShell|evm-viem|evm-runtime" $_.FullName }
rg -n "EvmShell|evm-viem|evm-runtime" dist/index.html
```

Expected:

- `dist/index.html` 无 `EvmShell` / `evm-viem` / `evm-runtime`。
- `dist/assets/index-*.js` 无 `evm-viem` 静态 import。
- `dist/assets/App-*.js` 可包含动态 import 文件名，但不应静态 import EVM runtime chunk。

**Step 2: 保持 EVM 入口预算**

预算：

- `EvmShell-*.js` 建议 `<= 25KB gzip`，硬上限 `<= 30KB gzip`。
- `evm-viem-*.js` 硬上限 `<= 90KB gzip`，只能在进入 EVM 后下载。

**Step 3: 如果 EVM Shell 超过 30KB**

优先拆：

- Header 钱包弹层和网络弹层继续保持 `useLazyComponent()`。
- `SwapPage` 内只服务弹层、风险、K 线、详情、提交的依赖继续放在 runtime。
- 不把 `viem`、ABI、RPC client、QuoteSource registry 重新静态导入 `EvmShell` 或 `SwapPage`。

**Step 4: 验证**

Run:

```bash
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- EVM chunk 预算达标。
- 首屏资源级禁载达标。

**Step 5: Commit**

如果有代码改动：

```bash
git add src/ecosystems/evm
git commit -m "perf: keep evm shell within loading budget"
```

---

### Task 7: Solana 入口体积复核和二级懒加载候选

**Files:**
- Inspect: `src/ecosystems/solana/SolanaShell.tsx`
- Inspect: `src/ecosystems/solana/pages/SolanaSwapPage.tsx`
- Inspect: `src/ecosystems/solana/domains/wallet.ts`
- Inspect: `src/ecosystems/solana/domains/balances.ts`
- Inspect: `src/ecosystems/solana/domains/wrap.ts`
- Modify only if Solana shell exceeds hard budget
- Test: `pnpm run build`
- Test: `pnpm vitest run tests/unit/solana-wallet.test.ts tests/unit/solana-shell.test.tsx`

**Step 1: 确认 Solana 不进入 App 首屏**

Run:

```powershell
pnpm run build
Get-ChildItem dist/assets -Filter "index-*.js" | ForEach-Object { rg -n "SolanaShellEntry|SolanaShell|@solana|node.muskcloud.club/sol|solQuote|solSwap" $_.FullName }
Get-ChildItem dist/assets -Filter "App-*.js" | ForEach-Object { rg -n "SolanaShellEntry|SolanaShell|@solana|node.muskcloud.club/sol|solQuote|solSwap" $_.FullName }
rg -n "SolanaShellEntry|SolanaShell|@solana|node.muskcloud.club/sol|solQuote|solSwap" dist/index.html
```

Expected:

- `dist/index.html` 无 Solana runtime。
- `dist/assets/index-*.js` 无 Solana SDK / endpoint。
- `dist/assets/App-*.js` 只允许出现动态 import 入口文件名，不允许出现 SDK / endpoint / Token2022 program id。

**Step 2: 记录 Solana 体积预算**

预算：

- `SolanaShellEntry-*.js` 建议 `<= 10KB gzip`，硬上限 `<= 12KB gzip`。
- `SolanaShell-*.js` 建议 `<= 75KB gzip`，硬上限 `<= 85KB gzip`。

**Step 3: 如果 SolanaShell 超过 85KB，先拆钱包连接 runtime**

目标方向：

- 新建轻量检测模块，例如 `src/ecosystems/solana/domains/wallet-detection.ts`，只放 provider 发现、label、图标 id、source、priority，不 import `@solana/web3.js`。
- `SolanaShell.tsx` 顶层只 import detection。
- `connectSolanaWallet()`、`restoreSolanaWallet()`、`sendSolanaTransaction()` 保留在 `wallet.ts` 或新增 `wallet-runtime.ts`，在用户连接、恢复 trusted wallet 或提交交易时动态 import。

验收：

- 钱包弹层仍能列出 Phantom / Backpack / Solflare / TokenPocket / Trust Wallet / Coinbase Wallet / Bitget / injected。
- 未连接钱包进入 Solana 时，不因钱包连接函数提前加载额外提交逻辑。

**Step 4: 如果仍超过 85KB，再拆交易和余额 runtime**

候选拆分：

- `executeSolanaSwap()` 移入 submit runtime，用户点击 Swap 后加载。
- `createWrapSolTransaction()` / `createUnwrapSolTransaction()` 移入 wrap runtime，只有 SOL/WSOL 互转时加载。
- `@solana/spl-token` 相关余额读取保留按需；默认只扫标准 Token Program，存在 Token2022 token 时再加载 Token2022 读取。

验收：

- 输入金额后 quote 正常。
- 连接钱包后余额读取正常。
- VersionedTransaction 仍优先 `signTransaction` + `sendRawTransaction`。
- wrap / unwrap 行为不变。

**Step 5: 验证**

Run:

```bash
pnpm run build
pnpm vitest run tests/unit/solana-wallet.test.ts tests/unit/solana-shell.test.tsx
pnpm run check:first-screen-runtime
```

Expected:

- Solana 首屏禁载仍通过。
- Solana runtime 预算达标或文档记录未达成原因。

**Step 6: Commit**

如果有代码改动：

```bash
git add src/ecosystems/solana tests/unit
git commit -m "perf: split solana runtime loading path"
```

---

### Task 8: 更新性能文档和计划状态

**Files:**
- Modify: `docs/performance-budget.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Move after completion: `docs/plans/2026-07-03-w-first-screen-resource-boundary-and-ecosystem-loading.md` -> `docs/plans/archive/completed/2026-07-03-w-first-screen-resource-boundary-and-ecosystem-loading.md`

**Step 1: 更新构建结果**

在 `docs/performance-budget.md` 更新：

- `index-*.js`
- `App-*.js`
- `index-*.css`
- `EvmShell-*.js`
- `evm-viem-*.js`
- `SolanaShellEntry-*.js`
- `SolanaShell-*.js`
- 首屏 top assets

**Step 2: 更新首屏测量结果**

记录：

- desktop/mobile Shell visible、FCP、Load。
- 3 秒内 RPC、500ms 内 RPC。
- forbidden local resource 数量。
- 首屏关键图片合计。

**Step 3: 更新项目状态**

在 `docs/project-status.md` 的“首屏性能”行中写明：

- EVM / Solana runtime 是否仍被无钱包首屏请求。
- EVM / Solana 体积预算是否达标。
- 是否还有待拆分候选。

**Step 4: 更新计划索引**

完成后把本计划从当前待执行计划移到归档列表。

**Step 5: Commit**

```powershell
git add docs/performance-budget.md docs/project-status.md docs/plans/README.md
git add -A docs/plans
git commit -m "docs: record first screen resource boundary results"
```

---

### Task 9: 完整验证和浏览器验收

**Files:**
- No direct edits expected

**Step 1: 完整自动化验证**

Run:

```powershell
pnpm run check
$preview = Start-Process -FilePath "pnpm.cmd" -ArgumentList @("exec", "vite", "preview", "--host", "127.0.0.1", "--port", "4173") -WindowStyle Hidden -PassThru
try {
  Start-Sleep -Seconds 2
  pnpm run measure:first-screen
} finally {
  Stop-Process -Id $preview.Id -ErrorAction SilentlyContinue
}
git diff --check
```

Expected:

- unit / i18n / TypeScript / build / runtime boundary 全部通过。
- desktop/mobile 500ms RPC 为 0。
- forbidden local resources 为 0。
- 无横向溢出。

**Step 2: Chrome 验收**

使用用户当前项目标签页或本地 preview，检查：

- 无钱包首屏显示 DApp 浏览器提示或网络选择探测态。
- 控制台无 error。
- Network 面板首屏无 `EvmShell` / `evm-viem` / `evm-runtime` / `SolanaShell` 请求。
- 手动进入 BSC/EVM 后 EVM 页面正常加载。
- 手动进入 Solana 后 Solana 页面正常加载。

**Step 3: 处理验收问题**

如果验收发现问题，回到对应 Task 修复，并使用该 Task 的具体 commit 命令提交；本 Task 不保留泛化占位命令，避免误提交无关文件。

## 成功标准

- `pnpm run check` 通过。
- `pnpm run measure:first-screen` 输出 desktop/mobile `rpc=0`、`forbiddenLocal=0`。
- `dist/index.html` 不包含 `EvmShell`、`evm-viem`、`evm-runtime`、`SolanaShellEntry`、`SolanaShell`。
- `dist/assets/index-*.js` 不静态 import `evm-viem`。
- 无钱包首屏 EVM / Solana 业务 JS 下载量为 `0KB`。
- `EvmShell-*.js <= 30KB gzip`，`SolanaShellEntry-*.js <= 12KB gzip`，`SolanaShell-*.js <= 85KB gzip`。
- 首屏关键图片合计低于 `50KB encoded`，若未达成必须在文档记录原因和下一步资产处理方式。
