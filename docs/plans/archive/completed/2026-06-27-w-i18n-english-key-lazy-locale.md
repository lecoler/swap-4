# I18n English Key Lazy Locale Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将国际化从“首屏静态加载全部语言包”改为“英文展示文案即 key，首屏不主动加载任何语言包，空闲后再加载目标语言包”，并保留首次启动无缓存时读取 `navigator.language` 决定目标语言。

**Architecture:** 英文不再作为语言包存在，`t('Connect Wallet')` 在任何语言包未加载时直接返回 key 内容，也就是英文展示文案。首屏初始化只解析目标 locale：先读 `w.locale` 缓存，无缓存再读 `navigator.language`；如果浏览器语言不在项目支持范围内，则进入 key-only 英文显示模式，不加载额外语言包。首屏渲染期间不主动加载 `zh-CN` / `zh-TW`，等首屏稳定/空闲后再 dynamic import 目标语言包并触发 rerender。

**Tech Stack:** Preact, TypeScript, Vite dynamic import, Vitest, existing `src/shared/i18n`, existing idle scheduling utilities where appropriate.

---

## 执行结果

状态：已执行完成。

- 已提交：`0b65d90 perf: lazy load locale messages`。
- `en-US` 语言包已移除，英文展示文案即 key；没有额外英文包需要加载。
- `zh-CN` / `zh-TW` 语言包通过 dynamic import 生成独立 chunk，当前均约 `7.96KB gzip`。
- 首次启动仍先读 `w.locale`，无缓存再读 `navigator.language`；不支持语言进入 key-only 英文显示并不加载额外语言包。
- 浏览器验收：`navigator.language=zh-CN` 时首屏先渲染 key 内容，空闲后加载 `zh-CN` chunk 并切换为中文；`http://192.168.31.200:3000/` 验证无控制台 error/warn。

## 1. Current State

当前实现：

```txt
src/shared/i18n/index.ts
  -> static import ./locales/en-US
  -> static import ./locales/zh-CN
  -> static import ./locales/zh-TW
```

因此只要 `AppShell` / `AppHeader` import `shared/i18n`，三份语言包都会进入首屏依赖图。当前三个语言包源码合计约 `61.5KB`，源码 gzip 粗略约 `16.1KB`；未来随着 Swap、Liquidity、钱包、错误文案继续增加，会持续推高 `App` 首屏 chunk。

目标不是“首屏加载英文包”，因为英文包将不存在。目标是：

```txt
首屏：不加载任何语言包，直接显示英文 key 内容。
空闲：如果目标 locale 是 zh-CN / zh-TW，再加载对应语言包并 rerender。
```

## 2. Target Behavior

1. `en-US` 不再有语言包文件。
   - 后续代码里仍可保留 `en-US` 作为 locale 值和语言选择项，但它只表示 key-only 英文显示模式，不表示存在 `en-US` locale pack。
2. 英文展示文案就是 key，例如：

```ts
t('Connect Wallet')
t('Chain ID {{chainId}}', { chainId })
```

3. 首次启动语言选择规则保持：

```txt
if localStorage['w.locale'] is supported:
  use cached locale
else:
  use navigator.language
  if navigator.language not in ['zh-CN', 'zh-TW', 'en-US']:
    use key-only English display and load no locale pack
```

4. 如果目标语言是 `en-US` 或不支持的浏览器语言：
   - 不加载任何 locale chunk。
   - 所有 `t()` 直接返回英文 key。
5. 如果目标语言是 `zh-CN` / `zh-TW`：
   - 首屏仍不主动加载对应语言包。
   - 首屏同步显示 key 内容，也就是英文展示文案，保证首屏不被语言包阻塞。
   - 首屏稳定/空闲后通过 idle / short timeout dynamic import 对应语言包。
   - 语言包加载完成后触发一次 AppShell rerender，文本切换到目标语言。
6. 切换语言时：
   - 切到 `en-US`：立即更新，不加载语言包。
   - 切到 `zh-CN` / `zh-TW`：立即保存 locale，并尽快加载目标语言包；加载前可短暂显示英文 key。
7. 缺翻译时：
   - 直接回退英文 key。
   - 测试/脚本必须能发现缺失翻译，避免长期漏翻。

## 3. Non-Goals

1. 不引入 i18next、formatjs 等新依赖。
2. 不做服务端语言包接口。
3. 不做复杂 pluralization 规则；当前项目继续使用 `{{param}}` 插值。
4. 不为了历史兼容保留 `en-US.ts` 静态语言包。
5. 不在首屏阻塞等待非英文语言包。

## 4. Key Design Decisions

### 4.1 English key format

使用最终英文展示文案作为 key：

```ts
t('Swap')
t('Enter amount')
t('Minimum received')
t('Use market price')
```

变量使用现有插值格式：

```ts
t('Chain ID {{chainId}}', { chainId })
t('Approve {{symbol}}', { symbol })
```

避免过短且上下文不清的英文 key。如果同一个英文词在不同上下文可能有不同翻译，不使用 `Open` 这种模糊 key，改为：

```ts
t('Open settings')
t('Open K-line chart')
t('Open wallet details')
```

### 4.2 Locale files become flat maps

当前语言包是嵌套对象：

```ts
export const zhCN = {
  header: {
    connectWallet: '连接钱包',
  },
};
```

目标改为扁平映射：

```ts
import type { LocaleMessages } from '../types';

export const zhCN: LocaleMessages = {
  'Connect Wallet': '连接钱包',
  'Chain ID {{chainId}}': 'Chain ID {{chainId}}',
};
```

### 4.3 Locale selector labels are constants

语言切换器不应为了显示语言名而加载全部语言包。新增或保留常量：

```ts
export const LOCALE_OPTIONS = [
  { value: 'zh-CN', label: '简体中文', shortLabel: '简' },
  { value: 'zh-TW', label: '繁體中文', shortLabel: '繁' },
  { value: 'en-US', label: 'English', shortLabel: 'EN' },
] as const;
```

`AppHeader` 直接使用这些常量，不通过 `t()` 获取语言名。

## 5. Task 1: Add Failing I18n Runtime Tests

**Files:**

- Modify: `tests/unit/i18n.test.ts`

**Step 1: Add tests for English key fallback**

Add tests:

```ts
it('returns the English key before a locale pack is loaded', () => {
  clearLoadedLocaleMessagesForTests();
  setLocale('zh-CN', { setItem: vi.fn() });

  expect(t('Connect Wallet')).toBe('Connect Wallet');
  expect(t('Chain ID {{chainId}}', { chainId: 56 })).toBe('Chain ID 56');
});
```

**Step 2: Add tests for loaded locale messages**

Add tests:

```ts
it('uses loaded locale messages and falls back to English key for missing messages', () => {
  clearLoadedLocaleMessagesForTests();
  setLocaleMessagesForTests('zh-CN', {
    'Connect Wallet': '连接钱包',
  });
  setLocale('zh-CN', { setItem: vi.fn() });

  expect(t('Connect Wallet')).toBe('连接钱包');
  expect(t('Not translated yet')).toBe('Not translated yet');
});
```

**Step 3: Add tests for navigator language**

Keep current behavior:

```ts
it('uses navigator language when locale is not cached', () => {
  const storage = { getItem: vi.fn(() => null) };

  expect(getStoredLocale(storage, 'zh-CN')).toBe('zh-CN');
  expect(getStoredLocale(storage, 'zh-TW')).toBe('zh-TW');
  expect(getStoredLocale(storage, 'en-US')).toBe('en-US');
  // en-US here means key-only English display mode, not an English locale pack.
  expect(getStoredLocale(storage, 'ja-JP')).toBe('en-US');
});
```

**Step 4: Run test to verify it fails**

Run:

```bash
pnpm vitest run tests/unit/i18n.test.ts
```

Expected: FAIL until the i18n runtime supports English-key fallback and loaded message maps.

**Step 5: Commit**

Do not commit failing tests alone unless this task is paired with Task 2 in the same working checkpoint.

## 6. Task 2: Refactor I18n Runtime to English-Key Model

**Files:**

- Modify: `src/shared/i18n/index.ts`
- Create: `src/shared/i18n/types.ts`
- Create: `src/shared/i18n/message-store.ts`
- Test: `tests/unit/i18n.test.ts`

**Step 1: Create shared i18n types**

Create `src/shared/i18n/types.ts`:

```ts
export type Locale = 'zh-CN' | 'zh-TW' | 'en-US';
export type LocaleMessages = Record<string, string>;
```

Move `Locale` export from `index.ts` to this file and re-export it from `index.ts`.

**Step 2: Remove static locale imports**

Delete these imports from `src/shared/i18n/index.ts`:

```ts
import { enUS } from './locales/en-US';
import { zhCN } from './locales/zh-CN';
import { zhTW } from './locales/zh-TW';
```

Create `src/shared/i18n/message-store.ts` and move runtime message storage into it:

```ts
const loadedMessages: Partial<Record<Locale, LocaleMessages>> = {};
```

`index.ts` should call this message store for lookup and test helpers. Keep storage outside `index.ts` so `locale-loader.ts` does not need to import from `index.ts`, avoiding a circular dependency once dynamic loading is added.

**Step 3: Implement English-key fallback**

Replace `readPath()` behavior with exact-key lookup:

```ts
export function t(key: string, params?: Record<string, string | number>, locale = activeLocale): string {
  const message = loadedMessages[locale]?.[key] ?? key;
  return interpolate(message, params);
}
```

`en-US` never needs loaded messages.

**Step 4: Add test helpers**

Export test helpers from `index.ts`, but implement them through `message-store.ts`:

```ts
export function setLocaleMessagesForTests(locale: Locale, messages: LocaleMessages): void {
  setLocaleMessages(locale, messages);
}

export function clearLoadedLocaleMessagesForTests(): void {
  clearLocaleMessages();
}
```

Do not use these helpers in production code.

**Step 5: Run tests**

Run:

```bash
pnpm vitest run tests/unit/i18n.test.ts
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/shared/i18n/index.ts src/shared/i18n/types.ts tests/unit/i18n.test.ts
git commit -m "refactor: support english i18n keys"
```

## 7. Task 3: Add Dynamic Locale Loading

**Files:**

- Create: `src/shared/i18n/locale-loader.ts`
- Modify: `src/shared/i18n/index.ts`
- Modify: `src/shared/i18n/message-store.ts`
- Test: `tests/unit/i18n.test.ts`

**Step 1: Add failing tests**

Add tests:

```ts
it('does not load a locale pack for en-US', async () => {
  clearLoadedLocaleMessagesForTests();

  await loadLocaleMessages('en-US');

  expect(t('Connect Wallet', undefined, 'en-US')).toBe('Connect Wallet');
});
```

For dynamic import behavior, mock the loader map rather than relying on Vite chunks inside Vitest.

**Step 2: Implement loader map**

Create `src/shared/i18n/locale-loader.ts`:

```ts
import type { Locale, LocaleMessages } from './types';
import { setLocaleMessages } from './message-store';

const loaders: Partial<Record<Locale, () => Promise<{ default?: LocaleMessages; messages?: LocaleMessages }>>> = {
  'zh-CN': () => import('./locales/zh-CN').then((module) => ({ messages: module.zhCN })),
  'zh-TW': () => import('./locales/zh-TW').then((module) => ({ messages: module.zhTW })),
};

const loaded = new Set<Locale>();
const inFlight = new Map<Locale, Promise<void>>();

export function isLocaleMessagesLoaded(locale: Locale): boolean {
  return locale === 'en-US' || loaded.has(locale);
}

export function loadLocaleMessages(locale: Locale): Promise<void> {
  if (locale === 'en-US' || loaded.has(locale)) return Promise.resolve();
  const existing = inFlight.get(locale);
  if (existing) return existing;

  const loader = loaders[locale];
  if (!loader) return Promise.resolve();

  const promise = loader()
    .then((module) => {
      setLocaleMessages(locale, module.messages ?? module.default ?? {});
      loaded.add(locale);
    })
    .finally(() => inFlight.delete(locale));

  inFlight.set(locale, promise);
  return promise;
}
```

`setLocaleMessages()` should live in `message-store.ts`. Do not import `index.ts` from `locale-loader.ts`; otherwise `index.ts -> locale-loader.ts -> index.ts` can become a circular runtime dependency when AppShell imports both.

**Step 3: Run tests**

Run:

```bash
pnpm vitest run tests/unit/i18n.test.ts
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/shared/i18n/index.ts src/shared/i18n/locale-loader.ts tests/unit/i18n.test.ts
git commit -m "feat: load non-english locales lazily"
```

## 8. Task 4: Convert Locale Packages to English-Key Flat Maps

**Files:**

- Modify: `src/shared/i18n/locales/zh-CN.ts`
- Modify: `src/shared/i18n/locales/zh-TW.ts`
- Delete: `src/shared/i18n/locales/en-US.ts`
- Test: `tests/unit/i18n.test.ts`

**Step 1: Convert `zh-CN.ts`**

Example target:

```ts
import type { LocaleMessages } from '../types';

export const zhCN: LocaleMessages = {
  'Connect Wallet': '连接钱包',
  'Settings': '设置',
  'Swap': '交易',
};
```

**Step 2: Convert `zh-TW.ts`**

Example target:

```ts
import type { LocaleMessages } from '../types';

export const zhTW: LocaleMessages = {
  'Connect Wallet': '連接錢包',
  'Settings': '設定',
  'Swap': '交易',
};
```

**Step 3: Delete `en-US.ts`**

Run:

```bash
git rm src/shared/i18n/locales/en-US.ts
```

**Step 4: Update i18n tests**

Replace semantic-key assertions:

```ts
expect(t('header.connectWallet', undefined, 'en-US')).toBe('Connect Wallet');
```

with:

```ts
expect(t('Connect Wallet', undefined, 'en-US')).toBe('Connect Wallet');
```

**Step 5: Run tests**

Run:

```bash
pnpm vitest run tests/unit/i18n.test.ts
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/shared/i18n/locales tests/unit/i18n.test.ts
git commit -m "refactor: convert locale packs to english keys"
```

## 9. Task 5: Migrate Call Sites from Semantic Keys to English Keys

**Files:**

- Modify: all `src/**/*.ts` / `src/**/*.tsx` files that call `t(...)`
- Test: existing unit tests

**Step 1: Find all call sites**

Run:

```bash
rg -n "t\\(" src --glob "*.ts" --glob "*.tsx"
```

**Step 2: Replace direct keys**

Examples:

```ts
t('header.connectWallet')
```

becomes:

```ts
t('Connect Wallet')
```

```ts
t('swap.submitApprove', { symbol })
```

becomes:

```ts
t('Approve {{symbol}}', { symbol })
```

**Step 3: Replace explicit locale usage**

Current language selector usage like:

```ts
t('header.localeShort', undefined, 'zh-CN')
```

must not load locale packs. Replace with locale option constants from Task 6.

**Step 4: Replace dynamic key families**

Do not keep dynamic semantic keys:

```ts
t(`risk.indicator.${severity}`)
```

Replace with explicit English maps:

```ts
const RISK_INDICATOR_TEXT = {
  unknown: 'Unknown risk',
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
} as const;

t(RISK_INDICATOR_TEXT[severity ?? 'unknown'])
```

**Step 5: Migrate by area, not as one large edit**

执行时按以下顺序分批迁移并分别跑相关测试，避免一次性修改所有 call site 后难以定位问题：

1. `src/app` / `src/components` / `src/shared`：Header、弹层、通用组件。
2. `src/features/swap`：Swap 表单、交易详情、错误提示、内盘/RouteFi 文案。
3. `src/features/liquidity`：添加/管理流动性、V2/V3 文案。
4. `src/domains` 中仍直接暴露给 UI 的错误文案或 helper map。

每批迁移后都运行对应 focused tests，再继续下一批。

**Step 6: Run focused tests**

Run:

```bash
pnpm vitest run tests/unit/i18n.test.ts tests/unit/app-header.test.tsx tests/unit/swap-page.test.tsx tests/unit/liquidity-page.test.tsx
```

Expected: PASS after all affected expectations are updated.

**Step 7: Commit**

```bash
git add src tests/unit
git commit -m "refactor: migrate i18n calls to english keys"
```

## 10. Task 6: Add Locale Options Without Loading Locale Packs

**Files:**

- Create: `src/shared/i18n/locale-options.ts`
- Modify: `src/app/layout/AppHeader.tsx`
- Modify: `src/app/layout/AppShell.tsx`
- Test: `tests/unit/app-header.test.tsx`

**Step 1: Create locale options**

Create:

```ts
import type { Locale } from './types';

export const LOCALE_OPTIONS: ReadonlyArray<{ value: Locale; label: string; shortLabel: string }> = [
  { value: 'zh-CN', label: '简体中文', shortLabel: '简' },
  { value: 'zh-TW', label: '繁體中文', shortLabel: '繁' },
  { value: 'en-US', label: 'English', shortLabel: 'EN' },
];
```

**Step 2: Update AppHeader**

Replace locale option labels from `t(...)` with `LOCALE_OPTIONS`.

**Step 3: Run tests**

Run:

```bash
pnpm vitest run tests/unit/app-header.test.tsx
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/shared/i18n/locale-options.ts src/app/layout/AppHeader.tsx tests/unit/app-header.test.tsx
git commit -m "refactor: decouple locale labels from i18n packs"
```

## 11. Task 7: Load Target Locale Only After First Screen Idle

**Files:**

- Modify: `src/app/layout/AppShell.tsx`
- Modify: `src/shared/i18n/locale-loader.ts`
- Test: `tests/unit/app-shell.test.tsx`

**Step 1: Add locale revision state**

In `AppShell`, add:

```ts
const [localeRevision, setLocaleRevision] = useState(0);
void localeRevision;
```

This state exists to rerender the tree after async locale messages load.

Cross-plan note: `AppShell` is also modified by the wallet/RPC boundary plan for provider discovery, RPC selection, and gas preload removal. Keep the locale idle-load effect independent from wallet/RPC effects, and do not remove or merge wallet cleanup logic when adding the locale revision effect.

**Step 2: Resolve initial locale without loading any locale pack**

During AppShell initialization:

1. Use stored `w.locale` if valid.
2. If no stored locale exists, read `navigator.language`.
3. If `navigator.language` is unsupported, use key-only English display and do not load any locale pack.
4. Do not call `loadLocaleMessages()` during this initial render path.

**Step 3: Schedule target locale after first screen idle**

After `initLocale()` / `getStoredLocale()` resolves the target locale, schedule:

```ts
if (locale !== 'en-US') {
  requestIdleCallbackOrTimeout(() => {
    void loadLocaleMessages(locale).then(() => setLocaleRevision((value) => value + 1));
  });
}
```

Use the project’s existing idle helper if it fits without coupling i18n to RPC refresh. If not, add a small local helper in `locale-loader.ts`:

```ts
export function requestLocaleLoadIdleCallback(task: () => void): () => void {
  if (typeof window === 'undefined') {
    task();
    return () => undefined;
  }
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(task, { timeout: 1000 });
    return () => window.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(task, 0);
  return () => window.clearTimeout(id);
}
```

**Step 4: Load immediately on manual language switch**

When user chooses `zh-CN` or `zh-TW`, call `loadLocaleMessages(nextLocale)` immediately after `setLocale(nextLocale)` and bump revision after it resolves.

For `en-US`, no import is needed; just bump revision after updating locale.

**Step 5: Add tests**

Test expectations:

1. Initial locale still comes from stored value before `navigator.language`.
2. With no cache, `navigator.language = 'zh-CN'` sets active locale to `zh-CN`.
3. Before idle locale load runs, text falls back to key content.
4. After loader resolves, AppShell rerenders.

**Step 6: Run tests**

Run:

```bash
pnpm vitest run tests/unit/app-shell.test.tsx tests/unit/i18n.test.ts
```

Expected: PASS.

**Step 7: Commit**

```bash
git add src/app/layout/AppShell.tsx src/shared/i18n tests/unit/app-shell.test.tsx tests/unit/i18n.test.ts
git commit -m "feat: load selected locale after first paint"
```

## 12. Task 8: Keep Existing Tests Stable

**Files:**

- Modify: `tests/setup.ts`
- Test: all unit tests

**Step 1: Preload zh-CN messages in tests**

Existing UI tests assume Chinese by default. Keep that stable without affecting production:

```ts
import { setLocale, setLocaleMessagesForTests } from '../src/shared/i18n';
import { zhCN } from '../src/shared/i18n/locales/zh-CN';

setLocaleMessagesForTests('zh-CN', zhCN);
setLocale('zh-CN', { setItem: () => undefined });
```

**Step 2: Run full unit tests**

Run:

```bash
pnpm run test:unit
```

Expected: PASS.

**Step 3: Commit**

```bash
git add tests/setup.ts
git commit -m "test: preload default locale messages"
```

## 13. Task 9: Add Translation Coverage Checks

**Files:**

- Create: `scripts/assert-i18n-english-keys.mjs`
- Modify: `package.json`
- Test: script run

**Step 1: Add script**

The script should:

1. Scan `src/**/*.{ts,tsx}` for literal `t('...')` / `t("...")` keys.
2. Ignore dynamic `t(...)` calls but report them for manual review unless whitelisted.
3. Load `zh-CN` and `zh-TW` locale modules through a simple text parser or Node dynamic import compatible with TS output strategy.
4. Report:
   - missing translation keys;
   - stale locale keys not found in source;
   - duplicate empty translations.

If direct TS import is inconvenient without new dependencies, implement a conservative text parser for locale files in this first pass.

**Step 2: Add package script**

Add:

```json
"check:i18n": "node scripts/assert-i18n-english-keys.mjs"
```

Extend `check`:

```json
"check": "pnpm run test:unit && pnpm run check:i18n && pnpm run build"
```

**Step 3: Run script**

Run:

```bash
pnpm run check:i18n
```

Expected: PASS.

**Step 4: Commit**

```bash
git add scripts/assert-i18n-english-keys.mjs package.json
git commit -m "test: enforce english i18n key coverage"
```

## 14. Task 10: Verify Locale Chunks Are Lazy

**Files:**

- Modify: `docs/performance-budget.md`
- Modify: `docs/frontend-reuse-guide.md`
- Test: production build

**Step 1: Build**

Run:

```bash
pnpm run build
```

Expected:

1. PASS.
2. No `en-US` locale chunk.
3. `zh-CN` and `zh-TW` appear as separate dynamic chunks.
4. Main `App-*.js` should not contain large Chinese locale payloads.

Manual checks:

```bash
rg -n "连接钱包|連接錢包" dist/assets/App-*.js
```

Expected: no output.

Check locale chunks:

```bash
rg -n "连接钱包" dist/assets
rg -n "連接錢包" dist/assets
```

Expected: matches only lazy locale chunks.

**Step 2: Update docs**

Update `docs/frontend-reuse-guide.md` i18n row:

```txt
英文展示文案即 key；en-US 不维护语言包；zh-CN / zh-TW 通过 dynamic import 延后加载；首次语言仍由 w.locale / navigator.language 决定。
```

Update `docs/performance-budget.md` with new locale chunk behavior and measured main chunk size.

**Step 3: Run full check**

Run:

```bash
pnpm run check
```

Expected: PASS.

**Step 4: Commit**

```bash
git add docs/frontend-reuse-guide.md docs/performance-budget.md
git commit -m "docs: document lazy i18n locale strategy"
```

## 15. Final Verification

Run:

```bash
pnpm run check
pnpm run build
rg -n "from './locales/en-US'|en-US.ts|resources: Record<Locale" src tests
rg -n "header\\.|swap\\.|liquidity\\.|wallet\\.|settings\\." src --glob "*.ts" --glob "*.tsx"
```

Expected:

1. `pnpm run check` passes.
2. `pnpm run build` passes.
3. No static `en-US` locale import remains.
4. No old semantic i18n keys remain in code call sites, except documentation/archive files.
5. `navigator.language` is still used for first launch when no cached locale exists.
6. Unsupported browser language stays in key-only English display mode and loads no locale chunk.
7. Chinese and Traditional Chinese locale payloads are not embedded in `App-*.js`.

## 16. Rollback Plan

If migration creates unacceptable churn or test instability:

1. Keep Task 2 runtime support for English key fallback.
2. Stop before deleting `en-US.ts`.
3. Revert call-site migration commits only.
4. Keep current static package behavior until a narrower namespace-by-namespace migration plan is written.

Do not leave mixed semantic keys and English keys without a coverage script.
