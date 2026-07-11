# MuskSwap Domain-Neutral Homepage SEO Baseline Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Status:** 已于 2026-07-12 完成并验证。

**Goal:** 为 MuskSwap 增加不绑定任何域名、可随同一份静态构建产物部署到多个域名的首页英文 SEO 基础信息。

**Architecture:** 只在静态 `index.html` 和 `public/robots.txt` 中加入域名无关信息，不接入 i18n、运行时 SEO 库或 host 检测。保留品牌 title、英文 description 和允许抓取的 robots；不生成 canonical、sitemap、URL 型 Open Graph/Twitter Card 或带 URL 的 JSON-LD，避免同一构建产物在镜像域名上声明错误或互相冲突的绝对 URL。

**Tech Stack:** Vite、Preact、静态 `index.html`、`public/robots.txt`、Vitest。

---

## 0. 2026-07-12 决策与依据

### 0.1 已确认部署模型

- 同一份 `dist` 会部署到多个 HTTPS 域名。
- 不设固定主域名，不要求每个域名单独重新构建。
- 接受搜索引擎可能把内容相同的多个域名归并，并自行选择其中一个作为 canonical。
- 当前目标是提供安全、不会写错域名的基础 metadata，而不是保证所有镜像域名分别收录或聚合到指定域名。

### 0.2 为什么不使用“当前域名 canonical”

- Google 支持相对 canonical，但明确建议使用绝对 URL；`href="/"` 不是本计划采用的长期方案。
- JavaScript 可以根据 `window.location.origin` 注入 canonical，但 Google 更推荐直接在原始 HTML 中提供清晰 canonical；本项目不为此增加运行时注入逻辑。
- sitemap 中的 URL 必须是完整绝对 URL，同一份静态 `sitemap.xml` 无法同时代表多个未知 host。
- Open Graph 的 `og:url` 是对象永久 URL，`og:image` 也要求有效 HTTP(S) URL；未知部署域名时不生成不完整或错误的社交卡片。

参考：

- Google canonical：<https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls>
- Google sitemap：<https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap>
- Google JavaScript SEO：<https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics>
- Open Graph：<https://ogp.me/>

### 0.3 固定文案

- Title：`MuskSwap`
- Description：`MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps.`

### 0.4 明确不做

- 不等待、读取或硬编码 `SITE_URL`。
- 不添加 `<link rel="canonical">`，包括相对 canonical。
- 不创建 `public/sitemap.xml`，也不在 robots 中声明 Sitemap。
- 不通过 `window.location`、`document.head` 或运行时 hook 注入 SEO URL。
- 不添加依赖绝对 URL 的 `og:url`、`og:image`、Twitter image 或 JSON-LD `url/logo`。
- 不做 SEO 文案国际化、token SEO、交易对 SEO或 `/liquidity` 等 SPA 子路由 SEO。
- 不引入新依赖、SSR、预渲染、后端或边缘函数。

---

### Task 1: Add Domain-Neutral Homepage Metadata

**Files:**

- Modify: `index.html`
- Create: `tests/unit/seo-metadata.test.ts`

**Step 1: Write the failing test**

新增 `tests/unit/seo-metadata.test.ts`，读取根目录 `index.html`，固定品牌 metadata，并把“不写域名”作为回归边界。

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const description =
  'MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps.';

describe('domain-neutral homepage SEO metadata', () => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
  const parsed = new DOMParser().parseFromString(html, 'text/html');

  it('uses the MuskSwap brand title and English description', () => {
    expect(parsed.title).toBe('MuskSwap');
    expect(parsed.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(description);
  });

  it('does not bind the shared build to a deployment host', () => {
    expect(parsed.querySelector('link[rel="canonical"]')).toBeNull();
    expect(parsed.querySelector('meta[property="og:url"]')).toBeNull();
    expect(parsed.querySelector('meta[property="og:image"]')).toBeNull();
    expect(parsed.querySelector('meta[name="twitter:image"]')).toBeNull();
    expect(parsed.querySelector('script[type="application/ld+json"]')).toBeNull();
  });
});
```

**Step 2: Run the test and verify the expected failure**

Run:

```powershell
pnpm exec vitest run tests/unit/seo-metadata.test.ts
```

Expected: FAIL because `meta[name="description"]` is missing; the domain-neutral absence assertions already pass.

**Step 3: Add the minimal metadata**

在 `index.html` 的 `<head>` 中保留现有 viewport、theme color、favicon 和 title，只新增 description：

```html
<meta
  name="description"
  content="MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps."
/>
```

不要顺便添加 canonical、Open Graph、Twitter Card、JSON-LD、域名常量或运行时脚本。

**Step 4: Run the focused test**

Run:

```powershell
pnpm exec vitest run tests/unit/seo-metadata.test.ts
```

Expected: PASS。

**Step 5: Commit**

```powershell
git add index.html tests/unit/seo-metadata.test.ts
git commit -m "feat(seo): add domain-neutral homepage metadata"
```

### Task 2: Add Domain-Neutral Robots Policy

**Files:**

- Create: `public/robots.txt`
- Create: `tests/unit/seo-static-assets.test.ts`
- Must not create: `public/sitemap.xml`

**Step 1: Write the failing test**

```ts
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('domain-neutral SEO static assets', () => {
  it('allows crawling without declaring a host-bound sitemap', () => {
    const robotsPath = resolve(process.cwd(), 'public/robots.txt');
    expect(existsSync(robotsPath)).toBe(true);

    const robots = readFileSync(robotsPath, 'utf8');

    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).not.toMatch(/^\s*Sitemap:/im);
  });

  it('does not ship a sitemap with an unknown canonical host', () => {
    expect(existsSync(resolve(process.cwd(), 'public/sitemap.xml'))).toBe(false);
  });
});
```

**Step 2: Run the test and verify the expected failure**

Run:

```powershell
pnpm exec vitest run tests/unit/seo-static-assets.test.ts
```

Expected: FAIL because `public/robots.txt` does not exist。

**Step 3: Create the minimal robots file**

创建 `public/robots.txt`：

```txt
User-agent: *
Allow: /
```

不要添加 `Sitemap:` 行，不要创建空 sitemap、相对 URL sitemap 或示例域名 sitemap。

**Step 4: Run the focused test**

Run:

```powershell
pnpm exec vitest run tests/unit/seo-static-assets.test.ts
```

Expected: PASS。

**Step 5: Commit**

```powershell
git add public/robots.txt tests/unit/seo-static-assets.test.ts
git commit -m "feat(seo): add domain-neutral robots policy"
```

### Task 3: Verify the Shared-Build Boundary and Close Documentation

**Files:**

- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/todo.md`
- Move after verification: `docs/plans/2026-06-30-w-homepage-seo-baseline.md` → `docs/plans/archive/completed/2026-06-30-w-homepage-seo-baseline.md`
- Test: `tests/unit/seo-metadata.test.ts`
- Test: `tests/unit/seo-static-assets.test.ts`

**Step 1: Run focused SEO tests together**

Run:

```powershell
pnpm exec vitest run tests/unit/seo-metadata.test.ts tests/unit/seo-static-assets.test.ts
```

Expected: PASS。

**Step 2: Build and inspect production output**

Run:

```powershell
pnpm run build
if (-not (Test-Path dist/robots.txt)) { throw 'dist/robots.txt is missing' }
if (Test-Path dist/sitemap.xml) { throw 'dist/sitemap.xml must not exist' }
$seoUrlMatches = rg -n "canonical|og:url|og:image|twitter:image|application/ld\+json|https?://" dist/index.html dist/robots.txt
if ($LASTEXITCODE -eq 0) { $seoUrlMatches; throw 'production SEO output contains a host-bound marker' }
if ($LASTEXITCODE -gt 1) { exit $LASTEXITCODE }
```

Expected:

- Build exit 0。
- `dist/robots.txt` exists。
- `dist/sitemap.xml` does not exist。
- 扫描不出现 canonical、URL 型社交标签、JSON-LD 或硬编码 HTTP(S) 域名。

**Step 3: Run the full project gate**

Run:

```powershell
pnpm run check
```

Expected: 单元测试、i18n、TypeScript、Vite build、production log 和 first-screen runtime 全部通过。

**Step 4: Update active documentation**

- `docs/project-status.md`：记录首页已具备域名无关 title、description 和 robots；明确没有 canonical/sitemap/URL 型社交卡片或 JSON-LD。
- `docs/plans/README.md`：将本计划移入已完成区，并说明同一静态产物可部署多个域名。
- `docs/todo.md`：删除“等待正式域名”的旧 TODO；如果未来决定统一主域名或每域名单独构建，再新建独立 SEO 增强计划。
- 将本计划移动到 `docs/plans/archive/completed/`。

**Step 5: Check scope and documentation links**

Run:

```powershell
git diff --check
$legacyDomainMatches = rg -n "待域名确认后|待网站正式域名|待正式 HTTPS 域名|confirmed-domain" docs/plans/README.md docs/project-status.md docs/todo.md
if ($LASTEXITCODE -eq 0) { $legacyDomainMatches; throw 'active docs still contain the old domain prerequisite' }
if ($LASTEXITCODE -gt 1) { exit $LASTEXITCODE }
```

Expected: 活跃文档不再把域名确认当作执行前置；归档历史若出现相关内容，必须明确是历史方案。

**Step 6: Commit**

```powershell
git add index.html public/robots.txt tests/unit/seo-metadata.test.ts tests/unit/seo-static-assets.test.ts docs/project-status.md docs/plans/README.md docs/plans/2026-06-30-w-homepage-seo-baseline.md docs/plans/archive/completed/2026-06-30-w-homepage-seo-baseline.md docs/todo.md
git commit -m "docs(seo): record domain-neutral homepage baseline"
```

---

## Final Acceptance Checklist

- [x] `index.html` 中 `<title>` 固定为 `MuskSwap`。
- [x] description 使用英文单版本，不接入 i18n。
- [x] 同一份构建产物不包含任何部署域名或 `SITE_URL`。
- [x] 不包含 canonical，包括相对 canonical 和 JavaScript 注入 canonical。
- [x] `robots.txt` 允许抓取，但不声明 Sitemap。
- [x] 不存在 `public/sitemap.xml` 或 `dist/sitemap.xml`。
- [x] 不包含需要绝对 URL 的 `og:url`、`og:image`、Twitter image 或 URL 型 JSON-LD。
- [x] 不新增 SSR、边缘函数、运行时 SEO 库或其他依赖。
- [x] `pnpm run check` 通过，首屏懒加载边界不变。

## Known Limitation

多个域名提供完全相同内容时，搜索引擎仍可能自行选择一个 canonical，并降低其他镜像的抓取或展示频率。本计划不承诺所有域名分别收录，也不聚合权重到指定域名。未来若确定主域名，优先使用服务端 301 和绝对 canonical；若每个域名需要独立完整 SEO，则应由部署流程为每个 host 生成绝对 canonical、sitemap、Open Graph 和 JSON-LD。

## Completion Record

- `index.html` 已加入固定英文 description，保留 `MuskSwap` title。
- `public/robots.txt` 已允许全站抓取，未声明 Sitemap。
- 已新增 metadata 和静态 SEO 资产回归测试，并验证测试先失败、实现后通过。
- 生产构建确认 `dist/robots.txt` 存在、`dist/sitemap.xml` 不存在，且入口 SEO 输出不包含域名绑定标记。
- `pnpm run check` 已通过：172 个测试文件、947 个测试、i18n、TypeScript、Vite build、production log 和 first-screen runtime 全部通过。
