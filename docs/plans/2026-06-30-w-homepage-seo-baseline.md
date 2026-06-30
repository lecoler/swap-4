# MuskSwap Homepage SEO Baseline Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在官网域名确定后，为 MuskSwap 添加简易、稳定、只面向首页的英文 SEO 基础信息。

**Architecture:** 只在静态入口和静态公开文件层实现 SEO，不接入 i18n，不为 `/liquidity` 或其他 SPA 子路径单独做 SEO。所有 canonical、Open Graph、Twitter Card、robots 和 sitemap 都指向最终官网根路径，sitemap 只收录 `/`。

**Tech Stack:** Vite、Preact、静态 `index.html`、`public/robots.txt`、`public/sitemap.xml`、Vitest。

---

## 执行前置条件

本计划暂缓执行，直到网站正式域名确定。

执行前需要用户提供：

- `SITE_URL`：正式 HTTPS 根域名，例如 `https://example.com`，末尾是否带 `/` 由实现统一规范为带 `/`。
- `og:image`：默认使用 `SITE_URL/logo.png`；如果后续有专门社交分享图，再替换为对应绝对 URL。

固定 SEO 文案：

- Title：`MuskSwap`
- Description：`MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps.`

明确不做：

- 不做 SEO 文案国际化。
- 不做 `/liquidity`、token 详情页或其他子路径 sitemap 收录。
- 不生成动态 token SEO 页面。
- 不引入新依赖或运行时 SEO 库。

### Task 1: Add Homepage SEO Metadata

**Files:**
- Modify: `index.html`
- Test: `tests/unit/seo-metadata.test.ts`

**Step 1: Write the failing test**

新增 `tests/unit/seo-metadata.test.ts`，读取根目录 `index.html`，断言首页 SEO 标签完整。

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const siteUrl = 'https://<confirmed-domain>/';
const description =
  'MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps.';

describe('homepage SEO metadata', () => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

  it('uses the MuskSwap brand title and English description', () => {
    expect(html).toContain('<title>MuskSwap</title>');
    expect(html).toContain(`<meta name="description" content="${description}" />`);
  });

  it('canonicalizes every SPA route to the homepage', () => {
    expect(html).toContain(`<link rel="canonical" href="${siteUrl}" />`);
  });

  it('defines homepage social preview metadata', () => {
    expect(html).toContain('<meta property="og:title" content="MuskSwap" />');
    expect(html).toContain(`<meta property="og:description" content="${description}" />`);
    expect(html).toContain('<meta property="og:type" content="website" />');
    expect(html).toContain(`<meta property="og:url" content="${siteUrl}" />`);
    expect(html).toContain(`<meta property="og:image" content="${siteUrl}logo.png" />`);
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm run test:unit -- tests/unit/seo-metadata.test.ts`

Expected: FAIL because `description`、`canonical`、Open Graph 和 Twitter Card 尚未写入 `index.html`。

**Step 3: Write minimal implementation**

在 `index.html` 的 `<head>` 中保留现有 favicon 和 title，补充以下标签。把 `<confirmed-domain>` 替换为用户确认后的正式域名。

```html
<meta
  name="description"
  content="MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps."
/>
<link rel="canonical" href="https://<confirmed-domain>/" />
<meta property="og:title" content="MuskSwap" />
<meta
  property="og:description"
  content="MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps."
/>
<meta property="og:type" content="website" />
<meta property="og:url" content="https://<confirmed-domain>/" />
<meta property="og:image" content="https://<confirmed-domain>/logo.png" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="MuskSwap" />
<meta
  name="twitter:description"
  content="MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps."
/>
<meta name="twitter:image" content="https://<confirmed-domain>/logo.png" />
```

**Step 4: Run test to verify it passes**

Run: `pnpm run test:unit -- tests/unit/seo-metadata.test.ts`

Expected: PASS。

**Step 5: Commit**

```bash
git add index.html tests/unit/seo-metadata.test.ts
git commit -m "feat: add homepage seo metadata"
```

### Task 2: Add Homepage-Only Robots And Sitemap

**Files:**
- Create: `public/robots.txt`
- Create: `public/sitemap.xml`
- Test: `tests/unit/seo-static-assets.test.ts`

**Step 1: Write the failing test**

新增 `tests/unit/seo-static-assets.test.ts`，断言 sitemap 只收录首页，robots 指向 sitemap。

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const siteUrl = 'https://<confirmed-domain>/';

describe('homepage SEO static assets', () => {
  it('allows the app and points crawlers at the sitemap', () => {
    const robots = readFileSync(resolve(process.cwd(), 'public/robots.txt'), 'utf8');

    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).toContain(`Sitemap: ${siteUrl}sitemap.xml`);
  });

  it('only lists the homepage in sitemap.xml', () => {
    const sitemap = readFileSync(resolve(process.cwd(), 'public/sitemap.xml'), 'utf8');

    expect(sitemap).toContain(`<loc>${siteUrl}</loc>`);
    expect(sitemap).not.toContain('/liquidity');
    expect(sitemap.match(/<url>/g)).toHaveLength(1);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm run test:unit -- tests/unit/seo-static-assets.test.ts`

Expected: FAIL because `public/robots.txt` 和 `public/sitemap.xml` 尚未创建。

**Step 3: Write minimal implementation**

创建 `public/robots.txt`：

```txt
User-agent: *
Allow: /

Sitemap: https://<confirmed-domain>/sitemap.xml
```

创建 `public/sitemap.xml`：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://<confirmed-domain>/</loc>
  </url>
</urlset>
```

**Step 4: Run test to verify it passes**

Run: `pnpm run test:unit -- tests/unit/seo-static-assets.test.ts`

Expected: PASS。

**Step 5: Commit**

```bash
git add public/robots.txt public/sitemap.xml tests/unit/seo-static-assets.test.ts
git commit -m "feat: add homepage seo crawl files"
```

### Task 3: Add Structured Data And Final Verification

**Files:**
- Modify: `index.html`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/todo.md`
- Test: `tests/unit/seo-metadata.test.ts`

**Step 1: Extend the metadata test**

在 `tests/unit/seo-metadata.test.ts` 增加 JSON-LD 校验，解析 `<script type="application/ld+json">` 内容，确认只描述 MuskSwap 官网本身。

```ts
it('defines brand-level JSON-LD for the website and organization', () => {
  const match = html.match(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/
  );

  expect(match?.[1]).toBeTruthy();

  const data = JSON.parse(match![1].trim());

  expect(data['@context']).toBe('https://schema.org');
  expect(data['@graph']).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        '@type': 'WebSite',
        name: 'MuskSwap',
        url: siteUrl,
      }),
      expect.objectContaining({
        '@type': 'Organization',
        name: 'MuskSwap',
        url: siteUrl,
        logo: `${siteUrl}logo.png`,
      }),
    ])
  );
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm run test:unit -- tests/unit/seo-metadata.test.ts`

Expected: FAIL because JSON-LD 尚未写入。

**Step 3: Write minimal implementation**

在 `index.html` 的 `<head>` 中加入静态 JSON-LD。不要加入 token、交易对或路由级结构化数据。

```html
<script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "name": "MuskSwap",
        "url": "https://<confirmed-domain>/",
        "description": "MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps.",
        "inLanguage": "en"
      },
      {
        "@type": "Organization",
        "name": "MuskSwap",
        "url": "https://<confirmed-domain>/",
        "logo": "https://<confirmed-domain>/logo.png"
      }
    ]
  }
</script>
```

**Step 4: Run full verification**

Run: `pnpm run check`

Expected: PASS。构建产物中应包含 `robots.txt` 和 `sitemap.xml`，首屏 runtime 边界检查仍通过。

**Step 5: Update docs and archive plan after implementation**

实现完成后：

- 将 `docs/plans/README.md` 中本计划状态改为已执行完成，并移动到 `docs/plans/archive/completed/`。
- 从 `docs/todo.md` 删除“首页 SEO 基础接入”提醒。
- 在 `docs/project-status.md` 记录首页 SEO 已完成，说明 SEO 只覆盖官网根路径。

**Step 6: Commit**

```bash
git add index.html public/robots.txt public/sitemap.xml tests/unit/seo-metadata.test.ts tests/unit/seo-static-assets.test.ts docs/project-status.md docs/plans/README.md docs/todo.md
git commit -m "feat: add homepage seo baseline"
```

## Final Acceptance Checklist

- `index.html` 中 `<title>` 固定为 `MuskSwap`。
- `description` 使用英文单版本，不接入 i18n。
- `canonical`、`og:url`、`robots.txt`、`sitemap.xml` 都使用正式 HTTPS 根域名。
- `sitemap.xml` 只包含 `/`，不包含 `/liquidity` 或其他 SPA 路由。
- JSON-LD 只包含 `WebSite` 和 `Organization`。
- 未新增运行时依赖，未影响首屏懒加载边界。
- `pnpm run check` 通过。
