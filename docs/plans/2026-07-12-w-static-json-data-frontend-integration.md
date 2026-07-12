# W Static JSON Data Frontend Integration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 接入统一 `/manifest.json` 索引的多链代币列表、分链代币榜单和全局 Banner JSON；本期只实现严格数据层和代币列表运行时接入，不实现榜单或 Banner UI。

**Architecture:** 在 `src/shared/static-data/**` 建立不依赖生态 SDK 的共享客户端，负责 baseUrl、严格 schema、内容 hash、请求合并和 last-known-good 缓存；EVM 与 Solana 在各自 runtime 内完成业务模型适配。远程数据只在 Token Selector 打开后 revalidate，配置为空或远程失败时继续使用当前内置/缓存/用户导入代币，保持 App 首屏与生态分包边界。

**Tech Stack:** TypeScript 5.9、Preact 10、Vite 7、Vitest 4、浏览器 Fetch API、Web Crypto、TextDecoder、localStorage。

---

## 2026-07-12 执行补充（优先于原计划冲突项）

- 用户确认采用同源根相对方案：`VITE_STATIC_DATA_BASE_URL` 允许配置为 `/` 或 `/testResources`，按当前页面 `location.origin` 解析，不固定部署域名；仍禁止协议相对 URL、路径穿越、反斜杠、query 和 fragment。
- 为验证已存在的 Swap Banner 能力，先交付 banners 垂直切片：严格 Manifest/payload/hash/UTF-8/大小校验、独立 last-known-good 缓存、active selector、Banner UI 和图片失败折叠。
- Banner 展示位为 EVM 与 Solana 共用的 shared Swap 组件，两种生态均从同一个全局 banners entry 动态加载，不复制生态私有 Banner 实现。
- tokenLists 已按计划接入 BSC `56` 与 Solana `-1`：mount 只读取 last-known-good 缓存，首次打开各自 Token Selector 才 revalidate Manifest；common metadata 优先，远端只补充可见合法 token，用户导入 token 最后补充且不覆盖已有记录。
- 开发测试数据放在 `public/testResources/**`，开发环境使用 `VITE_STATIC_DATA_BASE_URL=/testResources`；生产环境保持空值关闭，部署方以后显式设置同源目录或 HTTPS 数据源。
- Banner 数据层由 `SwapPage` 内的动态 `swap-banner-runtime` 加载，禁止静态数据 endpoint、缓存 key、parser 和测试路径进入 `App-*.js` 或首屏入口资源。
- 原计划中“本期不实现 Banner UI”和“rankings/banners 只有数据 API”的约束仅对 Banner 垂直切片失效；token list 运行时接入已经实施，token ranking 仍按后续任务继续实施，本计划暂不归档。

---

## 0. 执行边界

- 规范来源：`docs/backend/static-json-data-backend-integration.md`。
- 设计来源：`docs/superpowers/specs/2026-07-12-static-json-data-frontend-integration-design.md`。
- 执行时使用 `@test-driven-development`，每个任务严格先看到目标测试失败，再写最小实现。
- 完成前使用 `@verification-before-completion`，以新运行的命令输出为准。
- 只新增 `VITE_STATIC_DATA_BASE_URL`，不写默认域名；空值表示功能关闭且零网络请求。
- Token rankings 仍只交付数据查询接口；banners 按上述补充接入现有 Swap Banner 展示位，不新增页面或路由。
- 不添加 schema、请求、缓存或状态管理依赖。
- 不修改 `src/app/**` 的静态 import，不允许静态数据模块进入 `App-*.js` 首屏 chunk。
- 保留当前 `W`/`w` 内部命名空间，不恢复 RouteFi `/v1/tokens` 或旧 `/token-list/manifest.json`。

### 验收数据流

```text
VITE_STATIC_DATA_BASE_URL
  -> /manifest.json (no-cache, <= 128 KiB)
  -> resource entry (version/hash/root-relative url)
  -> immutable JSON bytes (size limit + SHA-256 + fatal UTF-8)
  -> strict payload parser
  -> last-known-good cache
  -> EVM/Solana adapter or ranking/banner query result
```

## Task 1: 建立 baseUrl、受控路径、字节解码和 hash 基础能力

**Files:**

- Create: `src/shared/static-data/config.ts`
- Create: `src/shared/static-data/url.ts`
- Create: `src/shared/static-data/digest.ts`
- Create: `src/shared/static-data/types.ts`
- Modify: `src/vite-env.d.ts`
- Test: `tests/unit/static-data-primitives.test.ts`

**Step 1: 编写失败测试**

覆盖以下行为：

```ts
expect(normalizeStaticDataBaseUrl(undefined)).toBeUndefined();
expect(normalizeStaticDataBaseUrl('  ')).toBeUndefined();
expect(normalizeStaticDataBaseUrl('https://data.example.com/')).toBe('https://data.example.com');
expect(resolveStaticDataUrl('https://data.example.com/root', '/data/banners/a.json'))
  .toBe('https://data.example.com/root/data/banners/a.json');
expect(() => resolveStaticDataUrl('https://data.example.com', 'https://evil.example/a.json')).toThrow();
expect(() => resolveStaticDataUrl('https://data.example.com', '/data/%2e%2e/a.json')).toThrow();
await expect(sha256Hex(new TextEncoder().encode('abc')))
  .resolves.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
expect(() => decodeUtf8(new Uint8Array([0xff]))).toThrow();
```

同时测试：

- 只允许 HTTPS；本地测试和开发允许 `http://localhost`、`127.0.0.1`、`[::1]`；
- baseUrl 可包含路径前缀，但不得包含 query、fragment 或 userinfo；
- 资源路径必须以 `/` 开头，拒绝 `//`、反斜杠、query、fragment、`..` 和百分号编码；
- `getStaticDataBaseUrl()` 读取 `import.meta.env.VITE_STATIC_DATA_BASE_URL`，空值不提供 fallback。

**Step 2: 运行测试并确认失败**

Run:

```bash
pnpm exec vitest run tests/unit/static-data-primitives.test.ts
```

Expected: FAIL，提示 `src/shared/static-data/*` 模块不存在。

**Step 3: 定义最小公共类型**

在 `types.ts` 中定义：

```ts
export type StaticDataSource = 'disabled' | 'fresh' | 'cached' | 'stale';

export interface StaticDataResult<T> {
  data: T;
  source: StaticDataSource;
  revision?: string;
  version?: string;
  hash?: string;
}

export interface StaticResourceEntry {
  version: string;
  hash: string;
  url: string;
}

export interface StaticDataManifest {
  schemaVersion: 1;
  revision: string;
  updatedAt: string;
  resources: {
    tokenLists: Record<string, StaticResourceEntry>;
    tokenRankings: Record<string, StaticResourceEntry>;
    banners: StaticResourceEntry;
  };
}
```

补齐三种 payload、token、ranking item、banner 和缓存 envelope 类型；远端 JSON 字段不得复用 `any`。

**Step 4: 实现配置、URL、UTF-8 与 SHA-256 helper**

- `normalizeStaticDataBaseUrl(value)` 返回规范化字符串或 `undefined`；
- `resolveStaticDataUrl(baseUrl, rootPath)` 使用字符串拼接保留 baseUrl 路径前缀，再通过 `URL` 解析验证 origin；
- `decodeUtf8(bytes)` 使用 `new TextDecoder('utf-8', { fatal: true })`；
- `sha256Hex(bytes)` 使用 `crypto.subtle.digest('SHA-256', bytes)`；
- `src/vite-env.d.ts` 增加可选 `VITE_STATIC_DATA_BASE_URL?: string`。

**Step 5: 运行测试并确认通过**

Run:

```bash
pnpm exec vitest run tests/unit/static-data-primitives.test.ts
```

Expected: PASS。

**Step 6: 提交**

```bash
git add src/shared/static-data/config.ts src/shared/static-data/url.ts src/shared/static-data/digest.ts src/shared/static-data/types.ts src/vite-env.d.ts tests/unit/static-data-primitives.test.ts
git commit -m "feat(data): add static data primitives"
```

## Task 2: 实现 Manifest 与三类 payload 的严格 schema parser

**Files:**

- Create: `src/shared/static-data/schema.ts`
- Create: `tests/fixtures/static-data.ts`
- Test: `tests/unit/static-data-schema.test.ts`

**Step 1: 建立测试 fixture builder**

`tests/fixtures/static-data.ts` 只生成测试数据，不保存生产 token 地址。提供：

```ts
export function makeManifest(overrides?: Partial<StaticDataManifest>): unknown;
export function makeTokenList(chainId: number, overrides?: Record<string, unknown>): unknown;
export function makeTokenRanking(chainId: number, overrides?: Record<string, unknown>): unknown;
export function makeBanners(overrides?: Record<string, unknown>): unknown;
```

默认 BSC 地址使用 `0x1111111111111111111111111111111111111111`；Solana 使用测试中现有的合法 32-byte mint 样例。hash 使用 64 位小写占位符，只用于 parser 测试。

**Step 2: 编写失败测试**

分别测试 parser 接受合法数据并拒绝：

- `schemaVersion` 不是 number `1`；
- RFC 3339 秒精度时间不合法；
- entry version/hash/url 缺失或路径与 hash/chain id 不一致；
- token list 的 chainId、数组、数量、地址、symbol、name、decimals、visible、logoUrl 或重复地址错误；
- EVM 零地址和 Solana 原生 SOL 占位值；
- ranking 状态不在 `pending_launch | launched | presale`、description 越界、链接 host/userinfo/协议错误、数组重复、QQ群不是 string；
- banners 数量越界、图片路径错误、linkUrl 不安全、expiresAt 格式错误；
- payload 含后端契约明确禁止的 token 字段。

Parser API 固定为：

```ts
parseStaticDataManifest(value: unknown): StaticDataManifest;
parseTokenListPayload(value: unknown, expected: { chainId: number; entry: StaticResourceEntry }): TokenListPayload;
parseTokenRankingPayload(value: unknown, expected: { chainId: number; entry: StaticResourceEntry }): TokenRankingPayload;
parseBannersPayload(value: unknown, expected: { entry: StaticResourceEntry }): BannersPayload;
```

**Step 3: 运行测试并确认失败**

```bash
pnpm exec vitest run tests/unit/static-data-schema.test.ts
```

Expected: FAIL，parser 尚不存在。

**Step 4: 实现无依赖严格 parser**

使用小型断言函数组合实现，禁止散落 `as SomeType`：

```ts
function expectRecord(value: unknown, label: string): Record<string, unknown>;
function expectString(value: unknown, label: string, min: number, max: number): string;
function expectInteger(value: unknown, label: string, min: number, max: number): number;
function expectBoolean(value: unknown, label: string): boolean;
function expectArray(value: unknown, label: string, max: number): unknown[];
```

地址规则：

- EVM 使用现有正则语义并按小写去重，但 shared parser 不 import EVM runtime；
- Solana shared parser 只检查 Base58 字符集和可接受长度，32-byte 解码的最终验证留给 Solana adapter 复用 `isSolanaPublicKey`；
- 图片只接受 `/data/token-icons/<chainId>/<hash>.<ext>` 或 `/data/banner-images/<hash>.<ext>`。

**Step 5: 运行测试并确认通过**

```bash
pnpm exec vitest run tests/unit/static-data-schema.test.ts
```

Expected: PASS。

**Step 6: 提交**

```bash
git add src/shared/static-data/schema.ts tests/fixtures/static-data.ts tests/unit/static-data-schema.test.ts
git commit -m "feat(data): validate static data schemas"
```

## Task 3: 实现 last-known-good 缓存

**Files:**

- Create: `src/shared/static-data/cache.ts`
- Test: `tests/unit/static-data-cache.test.ts`

**Step 1: 编写失败测试**

覆盖：

- key 包含 resource、chain id 和规范化 baseUrl 的稳定短 hash；
- token list、ranking、banners 互不覆盖；
- 测试、预发和生产 baseUrl 缓存隔离；
- 写入后可读取完整 envelope；
- JSON 损坏、schemaVersion 错误或 payload 重新校验失败时删除该 key 并返回 `undefined`；
- storage quota/write 异常不影响已经校验的数据返回；
- Manifest 不写 localStorage。

**Step 2: 运行测试并确认失败**

```bash
pnpm exec vitest run tests/unit/static-data-cache.test.ts
```

Expected: FAIL，cache 模块不存在。

**Step 3: 实现缓存接口**

```ts
export interface StaticDataCache {
  readTokenList(baseUrl: string, chainId: number): Promise<CachedResource<TokenListPayload> | undefined>;
  writeTokenList(baseUrl: string, chainId: number, value: CachedResource<TokenListPayload>): Promise<void>;
  readTokenRanking(baseUrl: string, chainId: number): Promise<CachedResource<TokenRankingPayload> | undefined>;
  writeTokenRanking(baseUrl: string, chainId: number, value: CachedResource<TokenRankingPayload>): Promise<void>;
  readBanners(baseUrl: string): Promise<CachedResource<BannersPayload> | undefined>;
  writeBanners(baseUrl: string, value: CachedResource<BannersPayload>): Promise<void>;
}
```

构造函数注入 `Storage | undefined`；SSR/测试没有 localStorage 时使用无持久化行为，不抛错。

**Step 4: 运行测试并确认通过**

```bash
pnpm exec vitest run tests/unit/static-data-cache.test.ts
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/shared/static-data/cache.ts tests/unit/static-data-cache.test.ts
git commit -m "feat(data): add last known good cache"
```

## Task 4: 实现 Manifest revalidation 与三资源客户端

**Files:**

- Create: `src/shared/static-data/client.ts`
- Create: `src/shared/static-data/index.ts`
- Test: `tests/unit/static-data-client.test.ts`

**Step 1: 编写失败测试**

使用注入的 `fetcher`、`storage`、`crypto`、`now` 和 fake timers 覆盖：

- baseUrl 为空时三个 API 均返回 `source: 'disabled'` 且 fetch 为 0；
- Manifest 请求使用 `cache: 'no-cache'`；
- Manifest 超过 128 KiB、payload 分别超过 2 MiB/4 MiB/512 KiB 时拒绝；
- 原始字节 hash 与 entry 不一致时不更新缓存；
- hash 相同且缓存合法时只请求 Manifest，不重复下载 payload；
- 同一 Manifest 并发调用只发一次请求，60 秒内复用，超过窗口重新 revalidate；
- 同一 resource hash 并发下载只发一次请求；
- Manifest 和 payload 各自 8 秒超时；调用方 Abort 能取消但不清除旧缓存；
- 网络、HTTP、UTF-8、JSON、schema、hash 失败返回 `source: 'stale'` 的旧缓存；无缓存时返回空 payload；
- 成功响应返回 `source: 'fresh'` 并原子更新缓存。

公共 API：

```ts
interface StaticDataClient {
  getTokenList(chainId: number, options?: { signal?: AbortSignal; revalidate?: boolean }): Promise<StaticDataResult<TokenListPayload>>;
  getTokenRanking(chainId: number, options?: { signal?: AbortSignal; revalidate?: boolean }): Promise<StaticDataResult<TokenRankingPayload>>;
  getBanners(options?: { signal?: AbortSignal; revalidate?: boolean }): Promise<StaticDataResult<BannersPayload>>;
}

createStaticDataClient(options: StaticDataClientOptions): StaticDataClient;
getDefaultStaticDataClient(): StaticDataClient;
```

**Step 2: 运行测试并确认失败**

```bash
pnpm exec vitest run tests/unit/static-data-client.test.ts
```

Expected: FAIL，client 尚不存在。

**Step 3: 实现安全读取流程**

每次响应使用 `arrayBuffer()` 取得原始字节，先检查 byte length，再 SHA-256、fatal UTF-8、`JSON.parse` 和 parser。不要对 `response.json()` 后重新序列化的数据计算 hash。

请求 timeout helper 必须：

- 合并调用方 signal 和内部 timeout；
- `finally` 清除 timer；
- AbortError 不写错误日志；
- promise settle 后删除 in-flight key。

空数据返回合法 envelope：token list/ranking 使用请求 chainId 和空数组，banners 使用空数组；不得伪造 hash/version。

**Step 4: 运行测试并确认通过**

```bash
pnpm exec vitest run tests/unit/static-data-client.test.ts
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/shared/static-data/client.ts src/shared/static-data/index.ts tests/unit/static-data-client.test.ts
git commit -m "feat(data): add verified static data client"
```

## Task 5: 提供榜单与 Banner 的纯数据选择器

**Files:**

- Create: `src/shared/static-data/selectors.ts`
- Modify: `src/shared/static-data/index.ts`
- Test: `tests/unit/static-data-selectors.test.ts`

**Step 1: 编写失败测试**

榜单选择器：

```ts
selectVisibleTokenRankings(rankingPayload, tokenListPayload)
```

必须保持原数组顺序，只返回 `visible=true`、地址存在于同链可见 token list 的条目；EVM 地址大小写不敏感，Solana mint 大小写敏感。不得修改 description、emoji、换行或链接数组。

Banner 选择器：

```ts
selectActiveBanners(bannersPayload, { now, baseUrl })
```

只返回 `visible=true` 且未过期记录；缺少 expiresAt 视为长期有效。只把 imageUrl 解析到静态数据 baseUrl；HTTPS linkUrl 保持原值，站内根路径保持根路径。

**Step 2: 运行测试并确认失败**

```bash
pnpm exec vitest run tests/unit/static-data-selectors.test.ts
```

Expected: FAIL，selector 尚不存在。

**Step 3: 实现纯函数并导出**

禁止读取 `window`、环境变量或 localStorage；`now` 和 `baseUrl` 必须显式传入，保证未来 UI 可测试。

**Step 4: 运行测试并确认通过**

```bash
pnpm exec vitest run tests/unit/static-data-selectors.test.ts
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/shared/static-data/selectors.ts src/shared/static-data/index.ts tests/unit/static-data-selectors.test.ts
git commit -m "feat(data): expose ranking and banner selectors"
```

## Task 6: 接入 EVM token registry，保持 Token Selector 懒刷新

**Files:**

- Create: `src/ecosystems/evm/domains/tokens/static-token-list.ts`
- Modify: `src/ecosystems/evm/domains/tokens/load-token-list.ts`
- Modify: `src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Test: `tests/unit/load-token-list.test.ts`
- Test: `tests/unit/evm-static-token-list.test.ts`
- Test: `tests/unit/swap-page.test.tsx`

**Step 1: 编写 adapter 失败测试**

覆盖：

- 只转换 `chainId > 0` 且 `visible=true` 的远端 token；
- 远端 logoUrl 转成 baseUrl 绝对地址；
- common token metadata 优先于同地址远端记录；
- 远端补充非常用 token，custom token 只补充尚不存在地址；
- 远端失败/disabled 返回 common + custom；
- 远端 hidden token 不进入 registry；
- 不把原生零地址当作远端 token。

**Step 2: 运行 adapter 测试并确认失败**

```bash
pnpm exec vitest run tests/unit/evm-static-token-list.test.ts tests/unit/load-token-list.test.ts
```

Expected: FAIL，EVM adapter 与新 loader API 不存在。

**Step 3: 实现 adapter 和 loader API**

对外收敛为：

```ts
loadCachedTokenList(chainId: number): Promise<Token[]>;
refreshTokenList(chainId: number, options?: { signal?: AbortSignal }): Promise<Token[]>;
```

使用一个私有 `buildLoadedTokenList(chainId, remoteTokens, customTokens)` 统一 merge，禁止页面重复 merge 规则。现有 `loadTokenList(chainId)` 可以保留为 cached alias，避免无关调用方同时重构。

**Step 4: 运行 adapter 测试并确认通过**

```bash
pnpm exec vitest run tests/unit/evm-static-token-list.test.ts tests/unit/load-token-list.test.ts
```

Expected: PASS。

**Step 5: 编写 SwapPage 懒刷新失败测试**

验证：

- mount/chain change 只加载 cached token list，不请求 Manifest；
- 第一次打开 Token Selector 才调用 `refreshTokenList`；
- 同次打开不重复刷新；关闭再打开时由 client 的 60 秒策略决定是否请求；
- refresh 失败保留当前 tokens、tokenIn、tokenOut；
- 用户在请求期间已选币时，响应不得覆盖选择；
- chain change 或 effect cleanup abort 旧请求。

**Step 6: 运行页面测试并确认失败**

```bash
pnpm exec vitest run tests/unit/swap-page.test.tsx
```

Expected: FAIL，当前页面 mount 时只调用单一 loader，且 selector open 没有 refresh effect。

**Step 7: 实现页面懒刷新**

- 保留现有 chain change cached load effect；
- 新增只依赖 `selectorSide !== null` 与 chainId 的 refresh effect；
- 使用 AbortController 和 ignore guard；
- 只更新 token registry，除非用户尚未触碰选择且现有选择已不存在，否则不得重置币对；
- 不从 `src/app/**` import 静态数据模块。

**Step 8: 运行页面测试并确认通过**

```bash
pnpm exec vitest run tests/unit/swap-page.test.tsx tests/unit/evm-static-token-list.test.ts tests/unit/load-token-list.test.ts
```

Expected: PASS。

**Step 9: 提交**

```bash
git add src/ecosystems/evm/domains/tokens/static-token-list.ts src/ecosystems/evm/domains/tokens/load-token-list.ts src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts src/ecosystems/evm/features/swap/page/SwapPage.tsx tests/unit/evm-static-token-list.test.ts tests/unit/load-token-list.test.ts tests/unit/swap-page.test.tsx
git commit -m "feat(tokens): load verified EVM token list"
```

## Task 7: 接入 Solana token list，保持生态边界与懒刷新

**Files:**

- Create: `src/ecosystems/solana/domains/static-data.ts`
- Modify: `src/ecosystems/solana/domains/token-list.ts`
- Modify: `src/ecosystems/solana/domains/tokens.ts`
- Modify: `src/ecosystems/solana/pages/SolanaSwapPage.tsx`
- Test: `tests/unit/solana-static-data.test.ts`
- Test: `tests/unit/solana-tokens.test.ts`
- Test: `tests/unit/solana-swap-page.test.tsx`

**Step 1: 编写 Solana adapter 失败测试**

覆盖：

- 只接受 `chainId=-1`；
- 每个远端 mint 必须通过现有 `isSolanaPublicKey`；
- 拒绝原生 SOL 内部占位值，允许真实 WSOL mint；
- 只转换 `visible=true`，logoUrl 基于 baseUrl；
- common token 优先，远端其次，用户导入/已解析 metadata 最后补充且不覆盖已有 mint；
- cached/disabled/stale 结果行为与 EVM 一致。

**Step 2: 运行测试并确认失败**

```bash
pnpm exec vitest run tests/unit/solana-static-data.test.ts tests/unit/solana-tokens.test.ts
```

Expected: FAIL，新 adapter 不存在。

**Step 3: 实现 Solana adapter**

提供：

```ts
loadCachedSolanaStaticTokens(): Promise<SolanaToken[]>;
refreshSolanaStaticTokens(options?: { signal?: AbortSignal }): Promise<SolanaToken[]>;
```

调整 `getSolanaTokenList` 参数命名和 merge 顺序，区分远程列表、用户导入和按地址临时解析 metadata；不得改变已有 SOL/WSOL/USDT/USDC 常用 token 定义。

**Step 4: 运行 domain 测试并确认通过**

```bash
pnpm exec vitest run tests/unit/solana-static-data.test.ts tests/unit/solana-tokens.test.ts
```

Expected: PASS。

**Step 5: 编写 SolanaSwapPage 懒刷新失败测试**

验证 mount 只读 cache、首次打开 selector 才 revalidate、失败保留币对、钱包切换不清除远程列表、cleanup abort，以及没有 EVM runtime import。

**Step 6: 运行页面测试并确认失败**

```bash
pnpm exec vitest run tests/unit/solana-swap-page.test.tsx
```

Expected: FAIL，当前页面只有 common/imported token memo。

**Step 7: 实现页面状态和 effect**

- 新增 `listedTokens` state；
- `tokens` 由 common + listed + imported/resolved metadata 派生；
- cached load 在 Solana runtime mount 内执行；
- selector 打开时 refresh，使用 AbortController/ignore guard；
- 不把 shared static-data 引入 `SolanaShellEntry` 之前的 App 层。

**Step 8: 运行页面测试并确认通过**

```bash
pnpm exec vitest run tests/unit/solana-swap-page.test.tsx tests/unit/solana-static-data.test.ts tests/unit/solana-tokens.test.ts
```

Expected: PASS。

**Step 9: 提交**

```bash
git add src/ecosystems/solana/domains/static-data.ts src/ecosystems/solana/domains/token-list.ts src/ecosystems/solana/domains/tokens.ts src/ecosystems/solana/pages/SolanaSwapPage.tsx tests/unit/solana-static-data.test.ts tests/unit/solana-tokens.test.ts tests/unit/solana-swap-page.test.tsx
git commit -m "feat(tokens): load verified Solana token list"
```

## Task 8: 增加数据契约集成测试与首屏/UI 防回流门禁

**Files:**

- Create: `tests/unit/static-data-contract.test.ts`
- Modify: `scripts/assert-first-screen-runtime-boundary.mjs`
- Test: `tests/unit/static-data-contract.test.ts`
- Test: `tests/unit/swap-page.test.tsx`
- Test: `tests/unit/solana-swap-page.test.tsx`

**Step 1: 编写完整引用链测试**

测试运行时动态序列化三类 payload、计算真实 SHA-256、生成匹配 Manifest，再通过 fake fetch 验证：

- BSC `56` 和 Solana `-1` token list；
- 两条链各自 ranking；
- 单一全局 banners；
- Manifest hash、URL、payload version 和 chainId 全链一致；
- 任一字节变化但 Manifest hash 未变时拒绝；
- hidden token 不进入 EVM/Solana registry；
- ranking/banner API 可读，但页面 DOM 中不存在新榜单或 Banner 数据内容。

不要创建 `public/manifest.json` 或任何会被误认为生产数据的静态 fixture。

**Step 2: 运行测试并确认通过或暴露缺口**

```bash
pnpm exec vitest run tests/unit/static-data-contract.test.ts tests/unit/swap-page.test.tsx tests/unit/solana-swap-page.test.tsx
```

Expected: PASS；若 FAIL，只修正共享客户端或生态 adapter，不新增 UI。

**Step 3: 扩展首屏扫描**

在 `assert-first-screen-runtime-boundary.mjs` 增加标记，禁止以下内容进入 `index-*` 或 `App-*`：

```text
VITE_STATIC_DATA_BASE_URL
/manifest.json
w.staticData.
tokenRankings
banner-images
```

允许它们出现在按需 EVM/Solana runtime chunk。

**Step 4: 运行首屏门禁**

```bash
pnpm run build
pnpm run check:first-screen-runtime
```

Expected: build 和 strict boundary PASS，静态数据代码不进入首屏入口图。

**Step 5: 提交**

```bash
git add tests/unit/static-data-contract.test.ts scripts/assert-first-screen-runtime-boundary.mjs tests/unit/swap-page.test.tsx tests/unit/solana-swap-page.test.tsx
git commit -m "test(data): cover static data contract boundaries"
```

## Task 9: 更新有效文档并完成全量验证

**Files:**

- Modify: `docs/superpowers/specs/2026-07-12-static-json-data-frontend-integration-design.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/ecosystem-runtime-boundary.md`
- Modify: `docs/performance-budget.md` only if measured chunk sizes change
- Move after completion: `docs/plans/2026-07-12-w-static-json-data-frontend-integration.md` to `docs/plans/archive/completed/2026-07-12-w-static-json-data-frontend-integration.md`

**Step 1: 更新文档状态**

- 设计文档状态改为“已实现”；
- plans index 将本计划移入 completed；
- project status 记录配置名、三类资源数据接口、EVM/Solana 懒刷新和 UI 非目标；
- reuse guide 记录 shared client、selectors 和两个生态 adapter；
- runtime boundary 明确静态数据不能进入 App 首屏；
- 只有实际 build 体积发生变化时才更新 performance budget 数字。

**Step 2: 运行专项测试**

```bash
pnpm exec vitest run tests/unit/static-data-primitives.test.ts tests/unit/static-data-schema.test.ts tests/unit/static-data-cache.test.ts tests/unit/static-data-client.test.ts tests/unit/static-data-selectors.test.ts tests/unit/static-data-contract.test.ts tests/unit/evm-static-token-list.test.ts tests/unit/load-token-list.test.ts tests/unit/solana-static-data.test.ts tests/unit/solana-tokens.test.ts tests/unit/swap-page.test.tsx tests/unit/solana-swap-page.test.tsx
```

Expected: PASS，0 failed。

**Step 3: 运行项目完整检查**

```bash
pnpm run check
```

Expected: unit、i18n、TypeScript、Vite build、生产日志扫描、首屏 runtime boundary 全部 PASS。

**Step 4: 有测试环境时执行浏览器只读验收**

使用 Control Chrome，配置真实 `VITE_STATIC_DATA_BASE_URL` 后检查：

- 首屏和网络探测阶段不请求 Manifest；
- 打开 BSC Token Selector 后请求一次 Manifest 和必要 token list；
- 60 秒内重复打开不重复下载同 hash payload；
- Solana selector 使用 `-1` entry；
- 图片 URL 基于 baseUrl 且能加载；
- 断网或返回错误 JSON 时继续显示 last-known-good/common/custom tokens；
- 页面没有榜单或 Banner 新 UI；
- 不连接钱包、不签名、不发送交易。

没有测试环境时明确记录为外部阻塞，不伪造浏览器验收结果。

**Step 5: 归档计划并提交**

```bash
git add docs/superpowers/specs/2026-07-12-static-json-data-frontend-integration-design.md docs/plans/README.md docs/project-status.md docs/frontend-reuse-guide.md docs/ecosystem-runtime-boundary.md docs/performance-budget.md docs/plans/2026-07-12-w-static-json-data-frontend-integration.md docs/plans/archive/completed/2026-07-12-w-static-json-data-frontend-integration.md
git commit -m "docs: complete static data frontend integration"
```

## Final Acceptance Checklist

- [ ] `VITE_STATIC_DATA_BASE_URL` 是唯一新增配置，空值零请求且没有默认域名。
- [ ] Manifest 与三类 payload 均按原始字节大小、fatal UTF-8、schema、version、path 和 SHA-256 校验。
- [ ] token list、ranking、banners 使用相互隔离的 last-known-good 缓存。
- [ ] 错误响应永不覆盖合法缓存；无缓存时安全回退。
- [ ] EVM 与 Solana 只展示 `visible=true` 的远程 token，并保留 common/custom token 优先级。
- [ ] EVM 与 Solana 只在 Token Selector 打开后 revalidate。
- [ ] rankings 只有数据 API/selector；banners 使用现有 Swap Banner 展示位，不新增页面或路由。
- [ ] 资源图片路径基于 baseUrl，Banner 站内 linkUrl 不错误解析到数据域名。
- [ ] shared 模块不 import EVM/Solana runtime，两个生态不互相 import。
- [ ] 静态数据配置、endpoint、cache key 和 parser 不进入 App 首屏 chunk。
- [ ] 没有恢复 RouteFi `/v1/tokens`、旧子 Manifest 或生产 fixture。
- [ ] `pnpm run check` 通过。
- [ ] 有测试环境时完成 Chrome 只读验收；无环境时明确记录阻塞。
