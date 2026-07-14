# Token Ranking, Navigation Icons, and Transaction Records Implementation Plan

状态：已完成（2026-07-12）

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

实施过程中同时应用 @test-driven-development；宣称完成前应用 @verification-before-completion。

**Goal:** 在 EVM 与 Solana Swap 中接入分链代币榜单、详情弹窗和主币快捷购买，同时替换指定图标并增加共用交易记录占位路由。

**Architecture:** 榜单数据继续经过 `src/shared/static-data` 的严格校验、内容哈希和 last-known-good 缓存，页面只消费共享展示模型。榜单 UI、弹窗、显示偏好和交易记录占位页放在 shared 层；EVM 与 Solana 页面适配器只负责当前 `chainId`、主币、token registry 和现有币对状态。导航图标由共享 route metadata 驱动，响应式布局只渲染一个榜单实例，通过 CSS grid area 在桌面和移动端改变位置。

**Tech Stack:** Preact 10、TypeScript 5.9、Vite 7、Vitest 4、Testing Library、现有 CSS/i18n/static-data 基础设施。

---

## 执行约束

- 用户明确要求不用 worktree；在当前工作目录新建 Git 分支执行。
- 基线分支为包含设计提交 `27abf2a` 的 `feat/static-banner-test-integration`。
- 不新增 npm 依赖，不修改 RouteFi、Handler、报价、gas、钱包签名或交易提交代码。
- 用户提供的中文 SVG 是输入素材。复制为英文生产路径后只提交英文副本，不提交或删除原始未跟踪文件。
- `.superpowers/` 是本地头脑风暴临时目录，任何提交都不得包含它。
- 测试数据必须保持内容寻址：先确定最终字节，再计算 SHA-256、重命名文件并更新 Manifest，禁止原地覆盖旧 hash 文件。
- 每个任务先写失败测试、确认失败原因，再做最小实现和独立提交。

## 计划总览

1. 新建实施分支并建立干净基线。
2. 补齐 token ranking v1 类型、schema 和选择器。
3. 补齐分链榜单客户端、缓存和运行时加载器。
4. 生成非空 BSC/Solana 测试榜单及内容寻址头像资源。
5. 实现共享榜单显示偏好、卡片、详情弹窗和状态组件。
6. 替换 K 线图标并增加榜单工具开关。
7. 接入 EVM 榜单和“当前链原生币 -> token”快捷购买（BSC 为 `BNB -> token`）。
8. 接入 Solana 榜单和 `SOL -> token` 快捷购买。
9. 增加导航图标、交易记录路由和两生态共用占位页。
10. 完成响应式布局、主题、i18n 和历史实现清理。
11. 执行完整自动化与 Chrome no-tx 验收，维护文档并提交收尾。

### Task 1: 新建实施分支并验证基线

**Files:**
- Inspect only: `package.json`
- Inspect only: `docs/superpowers/specs/2026-07-12-token-ranking-navigation-and-records-design.md`

**Step 1: 检查当前分支和未跟踪素材**

Run:

```powershell
git branch --show-current
git status --short
git log -3 --oneline
```

Expected: 当前分支为 `feat/static-banner-test-integration`，能看到设计提交 `27abf2a`；未跟踪项只包含 `.superpowers/` 和用户提供的五个中文 SVG。

**Step 2: 新建普通 Git 分支**

Run:

```powershell
git switch -c feat/token-ranking-navigation-records
```

Expected: `Switched to a new branch 'feat/token-ranking-navigation-records'`。不得运行 `git worktree add`。

**Step 3: 运行基线检查**

Run:

```powershell
pnpm run check
```

Expected: PASS。若基线失败，只记录与本功能无关的既有失败并停止，不在本分支顺手修复。

### Task 2: 实现 token ranking v1 严格解析与选择器

**Files:**
- Create: `tests/unit/static-token-ranking-data.test.ts`
- Modify: `src/shared/static-data/types.ts`
- Modify: `src/shared/static-data/schema.ts`
- Modify: `src/shared/static-data/selectors.ts`
- Modify: `src/shared/static-data/index.ts`

**Step 1: 写 schema 和选择器失败测试**

测试至少定义以下合法 fixture，并验证未知字段、错误链地址、重复地址、不安全链接、空 description、非法 status、超过 10 条链接会失败：

```ts
const ranking = {
  schemaVersion: 1 as const,
  chainId: 56,
  version: VERSION,
  updatedAt: '2026-07-12T12:00:00Z',
  items: [{
    address: '0x55d398326f99059ff775485246999027b3197955',
    logoUrl: `/data/token-icons/56/${'a'.repeat(64)}.png`,
    symbol: 'USDT',
    status: 'launched',
    description: 'Tether USD test ranking entry.',
    visible: true,
    twitterUrls: ['https://x.com/tether_to'],
    telegramUrls: ['https://t.me/MuskSwapFinance'],
  }],
};

expect(parseTokenRankingPayload(ranking, { chainId: 56, entry })).toEqual(ranking);
expect(selectVisibleTokenRankings(ranking, {
  visibleTokenAddresses: new Set([ranking.items[0].address.toLowerCase()]),
  baseUrl: '/testResources',
  origin: 'https://app.example',
})).toHaveLength(1);
```

选择器测试还要确认：保持 JSON 顺序；隐藏项被过滤；不在可见 token list 的项被过滤；EVM 地址大小写不敏感；Solana mint 大小写敏感；`logoUrl` 解析为静态数据绝对 URL。

**Step 2: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/static-token-ranking-data.test.ts
```

Expected: FAIL，提示 `parseTokenRankingPayload`/`selectVisibleTokenRankings` 未导出。

**Step 3: 增加完整类型**

在 `types.ts` 增加：

```ts
export type StaticTokenRankingStatus = 'pending_launch' | 'launched' | 'presale';

export interface StaticTokenRankingItem {
  address: string;
  logoUrl: string;
  symbol: string;
  status: StaticTokenRankingStatus;
  description: string;
  visible: boolean;
  isInternal?: boolean;
  twitterUrls?: string[];
  telegramUrls?: string[];
  qqGroups?: string[];
  otherUrls?: string[];
}

export interface TokenRankingPayload {
  schemaVersion: 1;
  chainId: number;
  version: string;
  updatedAt: string;
  items: StaticTokenRankingItem[];
}

export interface ActiveStaticTokenRankingItem extends Omit<StaticTokenRankingItem, 'logoUrl'> {
  logoUrl: string;
}
```

**Step 4: 实现严格解析**

在 `schema.ts` 复用现有 `record/string/timestamp/exactKeys/isBase58PublicKey`，实现：

```ts
export function parseTokenRankingPayload(
  value: unknown,
  expected: { chainId: number; entry: StaticResourceEntry },
): TokenRankingPayload;
```

必须逐项落实后端文档 5.2 节：最多 1000 项、description `1..4000`、链接数组最多 10 项且去重、QQ 只允许十进制字符串、EVM/Solana 地址规则、logo 必须位于当前 chain 的 `/data/token-icons/<chainId>/`、同链地址去重、未知字段拒绝。

**Step 5: 实现纯选择器并导出**

```ts
export function selectVisibleTokenRankings(
  payload: TokenRankingPayload,
  options: { visibleTokenAddresses: ReadonlySet<string>; baseUrl: string; origin?: string },
): ActiveStaticTokenRankingItem[];
```

只过滤和解析图片 URL，不修改 symbol、description、链接或排序。

**Step 6: 运行测试**

Run:

```powershell
pnpm vitest run tests/unit/static-token-ranking-data.test.ts
```

Expected: PASS。

**Step 7: 提交**

```powershell
git add src/shared/static-data/types.ts src/shared/static-data/schema.ts src/shared/static-data/selectors.ts src/shared/static-data/index.ts tests/unit/static-token-ranking-data.test.ts
git commit -m "feat(data): validate token ranking resources"
```

### Task 3: 实现榜单客户端、缓存和运行时加载器

**Files:**
- Modify: `tests/unit/static-token-ranking-data.test.ts`
- Modify: `src/shared/static-data/client.ts`
- Create: `src/shared/static-data/token-ranking-runtime.ts`
- Modify: `src/shared/static-data/index.ts`

**Step 1: 写客户端失败测试**

覆盖：

- `getTokenRanking(56)` 先请求 `/manifest.json`，再请求对应 hash payload；
- hash、version、chainId 全部正确才写缓存；
- 缓存 key 为 `w.staticData.tokenRanking.v1:<baseUrl>:<chainId>`；
- `revalidate:false` 不发请求并返回 `cached`；
- 网络失败返回 `stale` 旧缓存，没有缓存返回当前 chainId 的空 payload；
- Abort 向调用方抛出，不伪装为 stale；
- 不存在该 chain entry 时不误用其他链。

核心断言示例：

```ts
await expect(client.getTokenRanking(56)).resolves.toMatchObject({
  source: 'fresh',
  data: ranking,
  hash,
});
expect(fetcher).toHaveBeenCalledTimes(2);
```

**Step 2: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/static-token-ranking-data.test.ts
```

Expected: FAIL，`getTokenRanking` 不存在。

**Step 3: 最小实现客户端**

在 `StaticDataClient` 增加：

```ts
getTokenRanking(
  chainId: number,
  options?: StaticDataRequestOptions,
): Promise<StaticDataResult<TokenRankingPayload>>;
```

新增 `TOKEN_RANKING_MAX_BYTES = 4 * 1024 * 1024`、分链空 payload、cache envelope、读写函数和请求实现。流程严格复用 token list 的 Manifest、`resolveStaticDataUrl`、`readBytes`、`sha256Hex`、8 秒 Abort 组合和 stale fallback；不要在页面另写 fetch。

**Step 4: 增加运行时加载器**

`token-ranking-runtime.ts` 对页面提供稳定入口：

```ts
export async function loadActiveTokenRankings(input: {
  chainId: number;
  visibleTokenAddresses: ReadonlySet<string>;
  signal?: AbortSignal;
}): Promise<ActiveStaticTokenRankingItem[]> {
  const baseUrl = getStaticDataBaseUrl();
  if (!baseUrl) return [];
  const result = await getDefaultStaticDataClient().getTokenRanking(input.chainId, { signal: input.signal });
  return selectVisibleTokenRankings(result.data, {
    visibleTokenAddresses: input.visibleTokenAddresses,
    baseUrl,
  });
}
```

页面后续动态 import 该 runtime，保持首屏边界。

**Step 5: 运行静态数据测试**

Run:

```powershell
pnpm vitest run tests/unit/static-token-ranking-data.test.ts tests/unit/static-token-data.test.ts tests/unit/static-banner-data.test.ts
```

Expected: PASS，现有 Banner 和 token list 行为不回归。

**Step 6: 提交**

```powershell
git add src/shared/static-data/client.ts src/shared/static-data/token-ranking-runtime.ts src/shared/static-data/index.ts tests/unit/static-token-ranking-data.test.ts
git commit -m "feat(data): load cached token rankings by chain"
```

### Task 4: 补齐 `/testResources` 非空榜单和头像

**Files:**
- Create: `public/testResources/data/token-icons/56/<sha256>.png`
- Create: `public/testResources/data/token-icons/-1/<sha256>.png`
- Create: `public/testResources/data/token-ranking/56.<sha256>.json`
- Create: `public/testResources/data/token-ranking/-1.<sha256>.json`
- Modify: `public/testResources/manifest.json`
- Modify: `tests/unit/static-token-ranking-data.test.ts`
- Modify: `tests/unit/static-banner-data.test.ts`

**Step 1: 写发布完整性失败测试**

测试从 Manifest 读取 `56` 与 `-1` entry，校验：

```ts
expect(bsc.items.length).toBeGreaterThanOrEqual(3);
expect(solana.items.length).toBeGreaterThanOrEqual(3);
expect(await sha256Hex(rankingBytes)).toBe(entry.hash);
expect(await sha256Hex(readFileSync(logoPath))).toBe(extractHash(item.logoUrl));
expect(tokenListAddresses.has(normalize(item.address))).toBe(true);
```

**Step 2: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/static-token-ranking-data.test.ts
```

Expected: FAIL，因为当前两条链 `items` 都为空。

**Step 3: 复制并内容寻址测试头像**

从以下已有图片各选择三张，复制到临时文件后按最终字节 SHA-256 重命名：

- BSC：`public/assets/tokens/56/wbnb.png`、`usdt.png`、`usd1.jpg`；
- Solana：`public/assets/tokens/solana/wsol.png`、`usdt.png`、`usdc.png`。

Run example:

```powershell
$hash=(Get-FileHash public/assets/tokens/56/usdt.png -Algorithm SHA256).Hash.ToLower()
Copy-Item public/assets/tokens/56/usdt.png "public/testResources/data/token-icons/56/$hash.png"
```

**Step 4: 创建最终榜单 JSON**

BSC 使用当前 token list 的 WBNB、USDT、USD1；Solana 使用 WSOL、USDT、USDC。每项提供非空中文/英文中立描述、`launched` 状态、正确 `logoUrl`、`visible:true`，至少一项包含 Telegram，一项包含 X/Twitter；不要写不存在的真实项目承诺或收益数据。

先创建临时 JSON，计算最终字节 hash，再移动为 `<chainId>.<hash>.json`，然后更新 Manifest 的 version、hash、url、revision 和 updatedAt。旧 hash 榜单文件在确认没有 Manifest 引用后删除。

**Step 5: 运行内容寻址测试**

Run:

```powershell
pnpm vitest run tests/unit/static-token-ranking-data.test.ts tests/unit/static-banner-data.test.ts
```

Expected: PASS；所有 Manifest entry 和榜单头像 hash 与实际字节一致。

**Step 6: 提交**

```powershell
git add public/testResources/manifest.json public/testResources/data/token-icons/56/<logo-hash>.* public/testResources/data/token-icons/-1/<logo-hash>.* public/testResources/data/token-ranking/56.<ranking-hash>.json public/testResources/data/token-ranking/-1.<ranking-hash>.json tests/unit/static-token-ranking-data.test.ts tests/unit/static-banner-data.test.ts
git commit -m "test(data): add multichain token ranking fixtures"
```

### Task 5: 实现共享榜单 UI、详情弹窗和显示偏好

**Files:**
- Create: `src/shared/token-ranking/visibility.ts`
- Create: `src/shared/token-ranking/TokenRankingPanel.tsx`
- Create: `src/shared/token-ranking/TokenRankingCard.tsx`
- Create: `src/shared/token-ranking/TokenRankingDetailDialog.tsx`
- Create: `src/shared/token-ranking/index.ts`
- Create: `tests/unit/token-ranking-visibility.test.ts`
- Create: `tests/unit/token-ranking-panel.test.tsx`

**Step 1: 写显示偏好失败测试**

```ts
expect(readTokenRankingVisibility(storage)).toBe(true);
writeTokenRankingVisibility(false, storage);
expect(readTokenRankingVisibility(storage)).toBe(false);
storage.setItem('w.tokenRanking.visible.v1', 'broken');
expect(readTokenRankingVisibility(storage)).toBe(true);
```

**Step 2: 写组件失败测试**

覆盖：加载骨架、空状态、错误重试、状态标签、两行摘要、无简介 fallback、复制回调、“立即购买”回调、只有摘要按钮打开弹窗、卡片空白不打开、外链安全属性、缺失可选链接不占位、关闭后焦点恢复。

组件公共接口固定为：

```ts
interface TokenRankingPanelProps {
  items: ActiveStaticTokenRankingItem[];
  loading: boolean;
  error?: string;
  onRetry: () => void;
  onBuy: (item: ActiveStaticTokenRankingItem) => void;
}
```

**Step 3: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/token-ranking-visibility.test.ts tests/unit/token-ranking-panel.test.tsx
```

Expected: FAIL，模块不存在。

**Step 4: 实现持久化纯函数**

`visibility.ts` 使用常量 `w.tokenRanking.visible.v1`，只接受字符串 `'true'/'false'`；没有 window/storage 或损坏值都返回 `true`，写入失败静默保留当前内存状态。

**Step 5: 实现卡片与弹窗**

- 卡片用语义化 `article`；复制、摘要、购买是三个独立 button，不把整卡包在 button/a 中。
- 地址展示使用共享紧凑格式工具或新增链无关 `compactIdentity`，保留完整地址到 `title`/复制值。
- 摘要按钮展示两行纯文本；description 虽然 schema 必填，组件仍保留“查看代币详情”防御性 fallback。
- 详情使用 `src/shared/components/BaseDialog.tsx`，description 通过 `white-space: pre-wrap` 展示；地址复制复用 `src/shared/components/CopyIconButton.tsx` 的统一可访问反馈。
- 外链组件根据数据类型显示 X/Twitter、Telegram 和其他链接；HTTPS 链接统一 `target="_blank" rel="noopener noreferrer"`。QQ群号不是 URL，使用复制按钮展示，禁止拼接未经契约定义的跳转地址。
- token 图片 `onError` 后切换 `/assets/fallback/token.svg`，避免无限错误循环。

**Step 6: 运行组件测试**

Run:

```powershell
pnpm vitest run tests/unit/token-ranking-visibility.test.ts tests/unit/token-ranking-panel.test.tsx
```

Expected: PASS。

**Step 7: 提交**

```powershell
git add src/shared/token-ranking/visibility.ts src/shared/token-ranking/TokenRankingPanel.tsx src/shared/token-ranking/TokenRankingCard.tsx src/shared/token-ranking/TokenRankingDetailDialog.tsx src/shared/token-ranking/index.ts tests/unit/token-ranking-visibility.test.ts tests/unit/token-ranking-panel.test.tsx
git commit -m "feat(ui): add token ranking cards and details"
```

### Task 6: 替换 K 线图标并增加榜单工具开关

**Files:**
- Create: `public/assets/icons/chart.svg`
- Create: `public/assets/icons/token-ranking.svg`
- Modify: `src/shared/components/swap/SwapActionIcons.tsx`
- Modify: `src/shared/components/swap/types.ts`
- Modify: `src/shared/components/swap/SwapPanelView.tsx`
- Modify: `src/ecosystems/evm/features/swap/components/SwapPanel.tsx`
- Modify: `tests/unit/swap-panel.test.tsx`
- Create or modify: `tests/unit/shared-shell-ui.test.tsx`

**Step 1: 复制素材到英文路径**

```powershell
Copy-Item -LiteralPath 'public/K线.svg' -Destination 'public/assets/icons/chart.svg'
Copy-Item -LiteralPath 'public/榜单.svg' -Destination 'public/assets/icons/token-ranking.svg'
```

只 stage 目标文件，不 stage 中文源文件。

**Step 2: 写工具栏失败测试**

渲染 `SwapPanelView`，断言：

- K 线按钮仍为 `Open K-line chart`，内部使用 `.swap-tool-icon-chart`；
- 存在 `Show token rankings` 或 `Hide token rankings` 按钮；
- `aria-pressed` 与 `rankingVisible` 一致；
- 点击只调用 `onToggleRanking`，不会调用 K 线、历史或设置回调。

**Step 3: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/swap-panel.test.tsx tests/unit/shared-shell-ui.test.tsx
```

Expected: FAIL，榜单工具 props/icon 不存在。

**Step 4: 扩展共享 props**

```ts
onToggleRanking?: () => void;
rankingVisible?: boolean;
```

`ToolButton` 支持可选 `pressed` 并输出 `aria-pressed`。`ChartIcon` 删除旧 inline SVG，改为主题 mask span；新增 `RankingIcon`。EVM `SwapPanel` 只透传 props，不保存榜单状态。

**Step 5: 运行测试并搜索旧图标**

Run:

```powershell
pnpm vitest run tests/unit/swap-panel.test.tsx tests/unit/shared-shell-ui.test.tsx
rg -n "M4 19h16v2|function ChartIcon" src/shared/components/swap
```

Expected: tests PASS；旧 K 线路径数据搜索结果为零。

**Step 6: 提交**

```powershell
git add public/assets/icons/chart.svg public/assets/icons/token-ranking.svg src/shared/components/swap/SwapActionIcons.tsx src/shared/components/swap/types.ts src/shared/components/swap/SwapPanelView.tsx src/ecosystems/evm/features/swap/components/SwapPanel.tsx tests/unit/swap-panel.test.tsx tests/unit/shared-shell-ui.test.tsx
git commit -m "feat(swap): add themed ranking tool icon"
```

### Task 7: 接入 EVM 榜单与主币快捷购买

**Files:**
- Create: `src/ecosystems/evm/features/swap/core/ranking-purchase.ts`
- Create: `tests/unit/evm-ranking-purchase.test.ts`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Modify: `tests/unit/swap-page.test.tsx`

**Step 1: 写购买解析失败测试**

```ts
expect(resolveEvmRankingPurchasePair({ chainId: 56, address: USD1, tokens })).toMatchObject({
  tokenIn: { address: ZERO_ADDRESS },
  tokenOut: { address: USD1 },
});
expect(resolveEvmRankingPurchasePair({ chainId: 56, address: UNKNOWN, tokens })).toBeUndefined();
```

同时验证大小写地址、榜单目标是主币时拒绝同币对、其他链 token 不可用。

**Step 2: 实现纯函数**

从当前 registry 找到 `ZERO_ADDRESS` 原生 BNB 和榜单目标，通过 `applySwapTokenPairSelection`/现有 pair policy 生成合法结果；不在 helper 中写死 BNB 地址或重新实现常用币规则。

**Step 3: 写页面集成失败测试**

验证 EVM 页面：加载时以 `chainId=56` 请求榜单；工具开关默认显示并持久化；点击购买清空两侧金额及旧 quote 状态，设置 BNB/目标 token；用户随后输入金额时才由现有流程询价；错误目标保持原状态并显示统一提示；不触发钱包方法。

**Step 4: 接入页面**

- 以当前 `tokens` 生成可见地址 Set，动态 import `token-ranking-runtime`；tokens/chain 变化时 Abort 旧请求。
- 增加 `rankingItems/rankingLoading/rankingError/rankingVisible` 状态和 retry revision。
- DOM 保持 `SwapBanner -> SwapPanel wrapper -> TokenRankingPanel`，由 CSS 后续重排。
- `SwapPanel` 接收榜单开关 props。
- 购买使用纯函数，调用 `resetQuoteAfterTokenChange()`，设置 token、清空 pay/receive、`setEditedSide('pay')`，然后 `requestAnimationFrame` 对 Swap anchor 执行 `scrollIntoView({ behavior:'smooth', block:'start' })`。金额为空时不得发空询价；用户下一次输入金额后再沿用现有 effect 询价。
- 失败使用现有全局提示/错误管理，不新增 `alert()`。

**Step 5: 运行 EVM 相关测试**

Run:

```powershell
pnpm vitest run tests/unit/evm-ranking-purchase.test.ts tests/unit/swap-panel.test.tsx tests/unit/swap-page.test.tsx
```

Expected: PASS。

**Step 6: 提交**

```powershell
git add src/ecosystems/evm/features/swap/core/ranking-purchase.ts src/ecosystems/evm/features/swap/page/SwapPage.tsx tests/unit/evm-ranking-purchase.test.ts tests/unit/swap-page.test.tsx
git commit -m "feat(evm): integrate token rankings into swap"
```

### Task 8: 接入 Solana 榜单与主币快捷购买

**Files:**
- Create: `src/ecosystems/solana/domains/ranking-purchase.ts`
- Create: `tests/unit/solana-ranking-purchase.test.ts`
- Modify: `src/ecosystems/solana/pages/SolanaSwapPage.tsx`
- Modify: `tests/unit/solana-swap-page.test.tsx`（若不存在则创建；复用现有 Solana 页面 mock 模式）

**Step 1: 写购买解析失败测试**

```ts
expect(resolveSolanaRankingPurchasePair({ address: USDT_MINT, tokens })).toMatchObject({
  payToken: { mint: SOL_NATIVE_TOKEN_ID },
  receiveToken: { mint: USDT_MINT },
});
```

覆盖未知 mint、大小写不匹配、目标为原生 SOL、目标不在当前 registry。

**Step 2: 实现纯函数**

原生币通过 `token.isNative || token.mint === SOL_NATIVE_TOKEN_ID` 查找，目标通过现有 `tokenKey/getSolanaTokenIdentityKey` 匹配，再调用 `applySolanaTokenPairSelection`；不把 WSOL 当成原生 SOL。

**Step 3: 写页面集成失败测试**

验证请求 `chainId=-1`、榜单显示开关、点击购买设置 `SOL -> target`、清空 quote/receiveAmount、持久化币对、滚动 Swap；无效目标不改状态且不调用 provider。

**Step 4: 接入 Solana 页面**

复用 Task 7 的 shared panel/runtime/visibility；只实现 Solana token Set 和购买适配。`SwapPanelView` 传入相同开关 props，DOM 顺序与 EVM 一致。

**Step 5: 运行 Solana 测试**

Run:

```powershell
pnpm vitest run tests/unit/solana-ranking-purchase.test.ts tests/unit/solana-swap-page.test.tsx tests/unit/solana-shell.test.tsx
```

Expected: PASS。

**Step 6: 提交**

```powershell
git add src/ecosystems/solana/domains/ranking-purchase.ts src/ecosystems/solana/pages/SolanaSwapPage.tsx tests/unit/solana-ranking-purchase.test.ts tests/unit/solana-swap-page.test.tsx
git commit -m "feat(solana): integrate token rankings into swap"
```

### Task 9: 增加导航图标与共用交易记录占位路由

**Files:**
- Create: `public/assets/icons/nav-swap.svg`
- Create: `public/assets/icons/nav-liquidity.svg`
- Create: `public/assets/icons/nav-transactions.svg`
- Modify: `src/app/routes.ts`
- Modify: `src/app/router.ts`
- Create: `src/shared/components/RouteNavContent.tsx`
- Create: `src/shared/pages/TransactionRecordsPage.tsx`
- Modify: `src/shared/components/AppHeaderView.tsx`
- Modify: `src/ecosystems/evm/layout/AppHeader.tsx`
- Modify: `src/ecosystems/evm/EvmShell.tsx`
- Modify: `src/ecosystems/solana/SolanaShell.tsx`
- Modify: `tests/unit/router.test.ts`
- Modify: `tests/unit/app-header.test.tsx`
- Modify: `tests/unit/app-header-view.test.tsx`
- Modify: `tests/unit/app-shell.test.tsx`
- Modify: `tests/unit/solana-shell.test.tsx`

**Step 1: 复制导航素材**

```powershell
Copy-Item -LiteralPath 'public/交织圆环箭头图标.svg' -Destination 'public/assets/icons/nav-swap.svg'
Copy-Item -LiteralPath 'public/紫色钱袋图标.svg' -Destination 'public/assets/icons/nav-liquidity.svg'
Copy-Item -LiteralPath 'public/放大镜地球图标.svg' -Destination 'public/assets/icons/nav-transactions.svg'
```

**Step 2: 写路由和 Header 失败测试**

- `/transactions` 解析为 `transactions`；未知地址仍回退 swap。
- 每个 desktop/mobile nav link 都包含与 route metadata 对应的主题 icon span。
- EVM 导航顺序：swap、liquidity、transactions。
- Solana 导航顺序：swap、transactions，不出现 liquidity。
- 点击交易记录更新 URL 并显示共用占位页；刷新/`popstate` 可恢复。

**Step 3: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/router.test.ts tests/unit/app-header.test.tsx tests/unit/app-header-view.test.tsx tests/unit/app-shell.test.tsx tests/unit/solana-shell.test.tsx
```

Expected: FAIL，`transactions` route 不存在。

**Step 4: 扩展 route metadata**

```ts
export type AppRouteIcon = 'swap' | 'liquidity' | 'transactions';
export type AppRouteId = 'swap' | 'liquidity' | 'transactions';

{ id: 'transactions', path: '/transactions', labelKey: 'Transaction records', icon: 'transactions' }
```

`RouteNavContent` 统一渲染隐藏装饰 icon 和 `t(route.labelKey)`；两个 Header 的桌面/移动导航都复用它，禁止按 route id 重复 JSX 条件。

**Step 5: 新增共享占位页面**

```ts
export function TransactionRecordsPage(props: { chainId: number }) {
  return (
    <section class="transaction-records-placeholder" data-chain-id={props.chainId}>
      <h1>{t('Transaction records')}</h1>
      <p>{t('Transaction records are coming soon.')}</p>
    </section>
  );
}
```

组件不 fetch、不展示伪数据；`chainId` 只作为未来数据适配边界和测试标识。

**Step 6: 接入 Shell 并保留懒加载边界**

- EVM `useLazyComponent(activeRoute.id === 'transactions', loadTransactionRecordsPage)`；传当前 EVM `chainId`。
- Solana `SOLANA_NAV_ROUTES` 从 route metadata 过滤 `swap/transactions`；初始路由、pushState、popstate 逻辑与 EVM 对齐，但 `/liquidity` 在 Solana 下回退 swap；占位页传 `-1`。
- 非交易记录路由不加载占位 chunk。

**Step 7: 运行路由测试和首屏边界测试**

Run:

```powershell
pnpm vitest run tests/unit/router.test.ts tests/unit/app-header.test.tsx tests/unit/app-header-view.test.tsx tests/unit/app-shell.test.tsx tests/unit/solana-shell.test.tsx
pnpm run check:first-screen-runtime
```

Expected: PASS。

**Step 8: 提交**

```powershell
git add public/assets/icons/nav-swap.svg public/assets/icons/nav-liquidity.svg public/assets/icons/nav-transactions.svg src/app/routes.ts src/app/router.ts src/shared/components/RouteNavContent.tsx src/shared/components/AppHeaderView.tsx src/shared/pages/TransactionRecordsPage.tsx src/ecosystems/evm/layout/AppHeader.tsx src/ecosystems/evm/EvmShell.tsx src/ecosystems/solana/SolanaShell.tsx tests/unit/router.test.ts tests/unit/app-header.test.tsx tests/unit/app-header-view.test.tsx tests/unit/app-shell.test.tsx tests/unit/solana-shell.test.tsx
git commit -m "feat(nav): add themed transaction records route"
```

### Task 10: 完成主题、响应式布局、i18n 与冗余清理

**Files:**
- Modify: `src/styles/components.css`
- Modify: `src/ecosystems/solana/solana.css`
- Modify: `src/shared/i18n/locales/zh-CN-app.ts`
- Modify: `src/shared/i18n/locales/zh-TW-app.ts`
- Modify: `tests/unit/token-ranking-panel.test.tsx`
- Modify: `tests/unit/seo-static-assets.test.ts`
- Modify: `docs/superpowers/specs/2026-07-12-token-ranking-navigation-and-records-design.md`
- Modify: `docs/superpowers/specs/2026-07-12-static-json-data-frontend-integration-design.md`

**Step 1: 写 CSS/资源/i18n 约束失败测试**

测试/静态断言至少确认：五个英文 SVG 存在；组件代码不引用中文源路径；route label 和榜单文案在 zh-CN/zh-TW 均存在；详情不使用 `dangerouslySetInnerHTML`；旧 K 线 path 和旧榜单弹层名不存在。

**Step 2: 实现桌面 grid area**

基础 DOM 顺序为 `banner / swap / ranking`。有榜单时桌面使用：

```css
.swap-layout.has-token-ranking {
  grid-template-areas:
    "ranking banner"
    "ranking swap";
  grid-template-columns: minmax(420px, 640px) minmax(0, 430px);
  max-width: 1086px;
}
```

榜单项使用 `repeat(auto-fit, minmax(210px, 1fr))`。隐藏榜单时恢复原 `430px` 单列居中。断点以下改为：

```css
grid-template-areas: "banner" "swap" "ranking";
grid-template-columns: minmax(0, 1fr);
```

不要为 PC/移动端各渲染一个组件；测试通过 DOM 中单个 `TokenRankingPanel` 保证。

**Step 3: 实现主题图标与组件样式**

- `.route-nav-icon`、`.swap-tool-icon-*` 使用 `mask-image` 和 `background: currentColor`。
- active/hover/focus 沿用 `var(--accent)`、`var(--text)`、`var(--control-bg)`；不使用源 SVG 固定紫色作为状态。
- 榜单卡片、status chip、摘要入口、骨架、错误/空状态、详情链接全部使用现有 CSS variables。
- 简介使用 `-webkit-line-clamp: 2`，详情使用 `white-space: pre-wrap`。
- 移动端触控按钮保持现有最小高度，弹窗宽度不超过 viewport。

**Step 4: 补齐 app i18n**

新增稳定英文 key，至少包括：`Token rankings`、`Show token rankings`、`Hide token rankings`、`View token details`、`Buy now`、三种状态、加载/空/失败/重试、`Transaction records`、占位文案、复制和外链标签。英文直接使用 key，不创建独立 en-US 文件。

**Step 5: 清理历史代码并更新设计状态**

Run searches:

```powershell
rg -n "K线\.svg|榜单\.svg|交织圆环|紫色钱袋|放大镜地球" src tests
rg -n "TokenRanking.*Dialog|ranking.*modal" src tests
rg -n "M4 19h16v2" src
```

Expected: 都没有旧生产引用。删除只为旧入口存在的 props、style、test 和 i18n；不删除用户原始未跟踪 SVG。

把新设计状态改为“实施中，计划见本文件”；只有 Task 11 的完整自动化和浏览器验收通过后，才能再改成“实施完成”。旧静态数据设计保留历史说明和指向新设计。

**Step 6: 运行局部验证**

Run:

```powershell
pnpm run check:i18n
pnpm vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/seo-static-assets.test.ts
pnpm run build
```

Expected: PASS。

**Step 7: 提交**

```powershell
git add src/styles/components.css src/ecosystems/solana/solana.css src/shared/i18n/locales/zh-CN-app.ts src/shared/i18n/locales/zh-TW-app.ts tests/unit/token-ranking-panel.test.tsx tests/unit/seo-static-assets.test.ts docs/superpowers/specs/2026-07-12-token-ranking-navigation-and-records-design.md docs/superpowers/specs/2026-07-12-static-json-data-frontend-integration-design.md
git commit -m "feat(ui): finish responsive token ranking experience"
```

### Task 11: 完整验证、Chrome no-tx 验收和文档收尾

**Files:**
- Modify if findings require: only files already listed above
- Modify: `docs/plans/2026-07-12-w-token-ranking-navigation-and-records.md`

**Step 1: 运行完整自动化门槛**

Run:

```powershell
pnpm run check
```

Expected: unit、i18n、TypeScript、Vite build、prod-log、first-screen runtime 全部 PASS。

**Step 2: 启动开发服务**

Run:

```powershell
pnpm dev --host 127.0.0.1
```

Expected: Vite 给出本地 URL；保留服务运行并使用用户已打开的 Chrome 标签页。

**Step 3: 使用 @chrome:control-chrome 验收桌面 BSC**

验证：

- Banner 在右侧 Swap 上方，榜单在左侧且测试项非空；
- 导航和工具新图标清晰，主题切换后仍可见；
- 榜单开关隐藏后 Swap 恢复居中，刷新后隐藏状态保留；再次打开后刷新仍显示；
- 卡片空白不打开，摘要打开详情，复制与外链正常；
- “立即购买”设置 `BNB -> 当前 token` 并滚动到 Swap；金额清空时不询价，重新输入金额后才发普通询价，不弹签名、不广播。

**Step 4: 验收移动端与 Solana**

通过 Chrome 响应式视口检查榜单位于 Swap 下方、无横向溢出、详情弹窗完整可滚动。切换 Solana 后确认请求/数据使用 `chainId=-1`，“立即购买”设置 `SOL -> 当前 token`，导航只有交易与交易记录。

**Step 5: 验收交易记录路由**

EVM 和 Solana 均能进入 `/transactions`，显示同一占位内容但 `data-chain-id` 分别为当前 EVM chainId 与 `-1`；前进、后退和刷新正确；页面不产生交易记录 API 请求。

**Step 6: 检查提交范围**

Run:

```powershell
git status --short
git diff --check
git log --oneline --decorate -12
git ls-files .superpowers 'public/K线.svg' 'public/交织圆环箭头图标.svg' 'public/紫色钱袋图标.svg' 'public/榜单.svg' 'public/放大镜地球图标.svg'
```

Expected: `git diff --check` 无输出；最后一条无输出，证明临时目录和中文源素材未被提交；功能提交按任务分开。

**Step 7: 记录验收结果并提交收尾**

在本计划末尾追加“执行结果”，记录 commit、自动化命令和 Chrome 验收结果；不要写未实际执行的通过项。

```powershell
git add docs/plans/2026-07-12-w-token-ranking-navigation-and-records.md
git commit -m "docs: record token ranking verification"
```

## 完成定义

- 两条链榜单都通过静态 Manifest、SHA-256、schema、chainId 和 token-list 关联校验。
- 榜单只有一个响应式实例，PC 左侧、移动端下方，开关默认显示并可靠持久化。
- 摘要是唯一详情入口，卡片空白无响应，详情弹窗安全且可访问。
- 快捷购买只设置当前链主币到榜单币、清空旧金额与报价；用户重新输入金额后才恢复询价，不触发签名或交易。
- 五个生产图标均使用英文稳定路径和主题着色，旧内联 K 线/临时榜单入口无残留。
- EVM/Solana 共用交易记录占位组件，只以 chainId 区分未来数据请求。
- `pnpm run check` 与 Chrome no-tx 验收全部通过。

## 执行结果

### 功能提交

- `67fe12f`：补齐榜单资源类型、schema 与选择器。
- `d257c2f`：实现按链加载、内容哈希校验和 last-known-good 缓存。
- `bfaa7cf`：加入 BSC、Solana 非空测试榜单及内容寻址资源。
- `09f3421`：实现共享榜单卡片、简介详情入口和详情弹层。
- `771b830`：接入主题着色的 K 线与榜单工具图标。
- `ab74ae1`：接入 EVM 榜单和当前链主币快捷购买。
- `c79b130`：接入 Solana 榜单和 SOL 快捷购买。
- `cdb656e`：接入导航图标、交易记录路由和共享占位页。
- `c58a6a5`：完成桌面/移动响应式布局、主题样式、简繁国际化与相关测试。

### 自动化验证

- `pnpm run check`：通过；186 个测试文件、1040 个测试全部通过。
- i18n key check：通过，共检查 464 个必需 key。
- TypeScript `tsc --noEmit`、Vite production build、生产日志扫描和首屏运行时边界检查：全部通过。
- `git diff --check`：通过。

### Chrome no-tx 验收

- BSC 桌面端：榜单宽 640px 位于 Swap 左侧，Banner 位于 Swap 上方；页面无横向溢出和 console error。
- 榜单开关：隐藏后布局恢复为 430px 居中单列，刷新后隐藏状态保留；重新打开后榜单恢复。
- 详情交互：只有简介摘要打开详情；弹层展示完整说明、合约地址与可用外链；未触发钱包签名或交易。
- BSC 快捷购买：实测设置为 `BNB -> USDT`，输入/输出金额均为空，未打开签名弹层。
- 390×844 移动端：DOM 顺序和视觉顺序均为 Banner、Swap、榜单；榜单单列，无横向溢出，详情使用可滚动底部弹层。
- Solana：榜单从 `chainId=-1` 测试资源加载；快捷购买实测设置为 `SOL -> USDC`，金额为空且未打开签名弹层。
- 交易记录：EVM `/transactions` 的 `data-chain-id=56`，Solana 为 `-1`；两者使用同一占位内容，页面无 console error。
- 验收结束后已恢复 Chrome 为默认桌面视口、BSC `/swap` 页面。

### 范围检查

- 未修改 RouteFi、Handler、报价、gas、钱包签名或交易提交逻辑。
- `.superpowers/` 和用户提供的五个中文 SVG 源文件保持未跟踪，未纳入任何提交；生产代码只引用英文稳定路径副本。

## 2026-07-13 后续更新

- 修正榜单工具入口图标：原素材同时包含不透明圆形底和奖杯，作为 CSS mask 时两层都会转成当前文字色，最终只剩实心圆。生产图标移除圆形底，仅保留奖杯轮廓并继续使用主题色。
- 统一 Swap 工具栏视觉尺寸：四个按钮保持 `36px`，内部图标保持 `20px` 容器；对留白较大的 K 线和榜单 SVG 使用 `28px` mask 画布补偿，使其与历史记录、设置图标的可见轮廓接近。
- 新增 `scripts/generate-tudog-test-ranking.mjs`，从 `GET https://app.muskcloud.club/swap/getTuDog?chainId=56&lang=zh-cn` 获取 BSC 榜单参考数据。
- 生成 14 条 BSC 榜单测试记录、14 个内容寻址头像，并将榜单代币追加到 BSC 测试 token list；原有 WBNB、USDT、USDC、USD1 保留。
- Manifest、token-ranking、token-list 和头像继续执行 SHA-256 内容寻址；Solana 与 Banner 测试资源不变。

## 2026-07-13 紧凑三列布局修订

- 新设计 `docs/superpowers/specs/2026-07-13-token-ranking-compact-three-column-layout-design.md` 替代本计划中“PC 640px 两列 / 移动端单列”的旧布局规则，其余数据、详情、快捷购买和交易边界不变。
- EVM 与 Solana 使用相同 `.swap-main-column` 包装 Banner 和 Swap；外层 Grid 只管理左侧榜单和右侧主栏，Banner 与 Swap 的实际间距固定为 `16px`，不再受榜单高度影响。
- PC 榜单目标宽度改为 `780px`，PC 与移动端都保持三列；卡片状态改为右上角角标，详情与购买位于同行，移动端使用“详情 / 购买”短文案。
- 实现提交：`1f17cac` 组合右侧主栏，`8c17e8e` 实现紧凑三列卡片，`7a32e1b` 更新静态布局契约测试；结构测试提交为 `f04bc75` 与 `104f8f9`。
- `pnpm run check` 通过：186 个测试文件、1040 个测试，i18n 检查 465 个必需 key，TypeScript、Vite production build、生产日志扫描和首屏运行时边界检查全部通过。
- Control Chrome 桌面端测得榜单列宽为 `242px × 3`，榜单与主栏 top 均为 `94px`，Banner bottom `214px`、Swap top `230px`，间距 `16px`；390×844 移动端首行 3 张、卡片高度 `85px`、无横向溢出，详情弹窗可正常打开和关闭。验收后已恢复默认桌面视口，全程未触发购买、签名或交易。
