# W Route Path Protocol Arrows Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将普通兑换详情里的 DEX 类型从独立行迁移到“兑换路径”的箭头段中，让每一跳展示为 `TokenA -> TokenB`，并在对应箭头上方或下方显示 DEX 图标 + `V2/V3/V4` 等短标签；FourMeme / Flap 内盘也按同一方式嵌入箭头。

**Architecture:** `RoutePath` 从“纯 token 文本路径”升级为“token 节点 + hop 箭头 + 协议 badge”的展示组件。RouteFi Onchain 使用 `preview.route.protocols` / `preview.route.legs` 为每跳提供协议，FourMeme / Flap 使用现有 `preview.route.protocols` 的单跳协议；`ProtocolSummary` 的独立 DEX 类型行在 route path 能表达协议时隐藏，避免重复。箭头使用内联 SVG 实现，参考用户给的简洁线性箭头图，不引入新图片资源。

**Tech Stack:** Preact、TypeScript、Vitest、Testing Library、CSS、现有 `RoutePath` / `QuoteDetails` / `ProtocolSummary` / `getPoolAsset` / RouteFi Onchain `protocolType` 映射。

> **后续微调（2026-06-19）：** 实际落地后按用户要求收敛为“兑换路径箭头只显示 DEX 图标”，且 16px 图标无底色并浮在箭头左上方，箭头与币符保持同一水平线。完整协议名仍保留在 `title` / `aria-label` 中，原计划中 `图标 + V2/V3/V4` 或 `图标 + FourMeme` 的可见短标签描述仅作为历史设计过程参考。

---

## 当前上下文

- `docs/routefi-onchain-integration.md` 已记录 `quote.route.legs[].protocolType` 对应 `PancakeSwap V2/V3/V4`、`Custom Router`、`Uniswap V4`。
- `src/quotes/routefi-onchain-quote-source.ts` 已把 RouteFi Onchain 的 `preview.route.protocols` 填成每跳 DEX 名称。
- `src/quotes/internal/fourmeme-quote-source.ts` 和 `src/quotes/internal/flap-quote-source.ts` 已在 `preview.route.protocols` 中放入 `FourMeme` / `Flap`。
- `src/components/ProtocolSummary.tsx` 当前独立渲染“DEX 类型”行，并把 `PancakeSwap` / `Uniswap` 压缩为 `V2/V3/V4`。
- `src/components/RoutePath.tsx` 当前只渲染 token 路径文本，例如 `USDT -> WBNB -> Token`。
- 用户要求：多跳不要显示成 `BNB [图标 V2] USDT [图标 V4] Token`，而是保留 `BNB -> USDT -> Token` 的路径感，把 `图标 + V2` 放在每个箭头段的上方或下方。

---

## 目标交互

### 单跳

```text
BNB  ->  USDT
     [Pancake 图标] V3
```

### 多跳

```text
BNB  ->  USDT  ->  Token
     [Pancake 图标] V2     [Uniswap 图标] V4
```

### 内盘

```text
USDT  ->  Token
      [FourMeme 图标] FourMeme
```

### 移动端

- 短路径保持横向，允许路径容器在必要时换行。
- 3 跳以上或空间不足时，优先保持 token 和对应 arrow-hop 的相邻关系，不让协议 badge 脱离自己的箭头。
- 不把核心路径信息藏到弹层；弹层只作为后续可选增强，用于展示 pool 地址、fee、adapter 等高级信息。

---

## Task 1: 为 RoutePath 增加协议箭头的失败测试

**Files:**
- Modify: `src/tests/route-path.test.tsx`

**Step 1: 写 RouteFi 多跳失败测试**

新增测试，要求 `RoutePath` 接收 `protocols` 后渲染每跳箭头 SVG 和每跳图标：

```tsx
it('renders DEX protocol badges on each route arrow', () => {
  const { container } = render(
    <RoutePath
      path={[usdt.address, wbnb.address, worldCup.address]}
      protocols={['PancakeSwap V2', 'Uniswap V4']}
      tokenIn={usdt}
      tokenOut={worldCup}
      tokens={[wbnb]}
    />,
  );

  expect(container.textContent).toContain('USDT');
  expect(container.textContent).toContain('WBNB');
  expect(container.textContent).toContain('World Cup');
  expect(container.textContent).toContain('V2');
  expect(container.textContent).toContain('V4');
  expect(container.textContent).not.toContain('PancakeSwap');
  expect(container.textContent).not.toContain('Uniswap');
  expect(container.querySelectorAll('.route-hop-arrow-svg')).toHaveLength(2);
  expect(Array.from(container.querySelectorAll('.route-hop-badge img')).map((img) => img.getAttribute('src'))).toEqual([
    '/assets/pools/pancakev2.jpeg',
    '/assets/pools/uniswapv4.jpeg',
  ]);
});
```

**Step 2: 写内盘单跳失败测试**

```tsx
it('renders internal pool protocol badges on the route arrow', () => {
  const { container } = render(
    <RoutePath
      path={[usdt.address, worldCup.address]}
      protocols={['FourMeme']}
      tokenIn={usdt}
      tokenOut={worldCup}
    />,
  );

  expect(container.textContent).toContain('FourMeme');
  expect(container.querySelector('.route-hop-badge img')?.getAttribute('src')).toBe('/assets/pools/fourmemev2.jpeg');
});
```

**Step 3: 跑测试确认失败**

Run:

```bash
pnpm run test:unit -- src/tests/route-path.test.tsx
```

Expected: FAIL，因为 `RoutePath` 还没有 `protocols` prop 和箭头 badge。

**Step 4: Commit**

不要提交红灯测试，进入 Task 2 后与实现一起提交。

---

## Task 2: 实现 RoutePath 协议箭头渲染

**Files:**
- Modify: `src/components/RoutePath.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/route-path.test.tsx`

**Step 1: 扩展 RoutePath props**

在 `RoutePathProps` 中新增：

```ts
protocols?: string[];
```

**Step 2: 添加短标签工具**

在 `RoutePath.tsx` 内新增局部函数，先保持简单，不额外抽文件：

```ts
function compactProtocolDisplayLabel(label: string): string {
  return label.replace(/^PancakeSwap\s+/i, '').replace(/^Uniswap\s+/i, '');
}
```

**Step 3: 添加 SVG 箭头组件**

新增 `RouteHopArrow` 局部组件，使用内联 SVG，不引入图片资源。SVG 参考用户图：一条水平线，右侧箭头头部略带手绘弧度。

```tsx
function RouteHopArrow() {
  return (
    <svg class="route-hop-arrow-svg" viewBox="0 0 64 24" aria-hidden="true" focusable="false">
      <path d="M3 12H50" />
      <path d="M42 4C48 8 53 10 60 12C53 14 48 16 42 20" />
    </svg>
  );
}
```

CSS 后续统一设置：

```css
.route-hop-arrow-svg {
  display: block;
  height: 18px;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 2.2;
  width: 54px;
}
```

**Step 4: 添加 hop badge 渲染**

在 `RoutePath.tsx` 内新增：

```tsx
function RouteHopProtocolBadge({ protocol }: { protocol?: string }) {
  if (!protocol) return null;
  const poolAsset = getPoolAsset(protocol);
  return (
    <span class="route-hop-badge">
      {poolAsset ? <img class="asset-icon dex-type-icon" src={poolAsset.src} alt="" /> : null}
      <span>{compactProtocolDisplayLabel(protocol)}</span>
    </span>
  );
}
```

需要从 `../assets/asset-manifest` 引入 `getPoolAsset`。

**Step 5: 改 RoutePath 主渲染**

当前 `display.map` 里用文本 `' -> '` 拼接。改为：

- 第一个 token 只渲染 token 节点。
- 后续每个 token 前插入一个 `route-hop`。
- `route-hop` 包含 SVG 箭头和协议 badge。
- `protocols[index - 1]` 绑定第 `index - 1` 跳。

伪代码：

```tsx
return (
  <span class="route-path route-path-with-hops">
    {display.map((item, index) => (
      <span class="route-path-segment" key={`${item}-${index}`}>
        {index > 0 ? (
          <span class="route-hop">
            <RouteHopArrow />
            <RouteHopProtocolBadge protocol={protocols?.[index - 1]} />
          </span>
        ) : null}
        <span class="route-token-node">
          <RouteTokenSymbol ... />
        </span>
      </span>
    ))}
  </span>
);
```

保留 `display.length === 0` 返回 `--`。

**Step 6: CSS 布局**

在 `src/styles/index.css` 增加：

```css
.route-path-with-hops {
  align-items: center;
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: flex-end;
}

.route-path-segment {
  align-items: center;
  display: inline-flex;
  gap: 6px;
}

.route-token-node {
  white-space: nowrap;
}

.route-hop {
  align-items: center;
  color: var(--muted);
  display: inline-grid;
  gap: 2px;
  justify-items: center;
  min-width: 54px;
}

.route-hop-badge {
  align-items: center;
  color: var(--text);
  display: inline-flex;
  font-size: 11px;
  font-weight: 760;
  gap: 4px;
  line-height: 1;
  white-space: nowrap;
}
```

**Step 7: 跑测试**

Run:

```bash
pnpm run test:unit -- src/tests/route-path.test.tsx
```

Expected: PASS。

**Step 8: Commit**

```bash
git add src/components/RoutePath.tsx src/styles/index.css src/tests/route-path.test.tsx
git commit -m "feat: render protocol badges in route path"
```

---

## Task 3: QuoteDetails 接入新路径并隐藏重复 DEX 类型行

**Files:**
- Modify: `src/components/QuoteDetails.tsx`
- Modify: `src/components/ProtocolSummary.tsx`
- Modify: `src/tests/quote-details.test.tsx`

**Step 1: 写失败测试：RouteFi 不再展示独立 DEX 类型行**

更新 `src/tests/quote-details.test.tsx`：

```tsx
it('embeds RouteFi DEX protocols into the swap path instead of a separate DEX row', () => {
  const { container } = render(
    <QuoteDetails
      preview={{
        previewQuoteId: 'pq_1',
        quoteSide: 'EXACT_INPUT',
        amountOutMin: '120000000000000000000',
        route: {
          label: 'PancakeSwap V2 -> Uniswap V4',
          protocols: ['PancakeSwap V2', 'Uniswap V4'],
          path: [usdt.address, wbnb.address, worldCup.address],
        },
      }}
      tokenIn={usdt}
      tokenOut={worldCup}
      tokens={[wbnb]}
      slippageBps={500}
    />,
  );

  const text = container.textContent ?? '';
  expect(text).not.toContain('DEX 类型');
  expect(text).toContain('兑换路径');
  expect(text).toContain('V2');
  expect(text).toContain('V4');
  expect(container.querySelectorAll('.route-hop-badge img')).toHaveLength(2);
});
```

**Step 2: 写失败测试：FourMeme / Flap 内盘也进箭头**

```tsx
it('embeds internal pool protocol into the swap path arrow', () => {
  const { container } = render(
    <QuoteDetails
      preview={{
        previewQuoteId: 'pq_1',
        quoteSide: 'EXACT_INPUT',
        route: {
          label: 'FourMeme',
          protocols: ['FourMeme'],
          path: [usdt.address, worldCup.address],
        },
      }}
      tokenIn={usdt}
      tokenOut={worldCup}
      slippageBps={500}
    />,
  );

  expect(container.textContent).not.toContain('DEX 类型');
  expect(container.querySelector('.route-hop-badge img')?.getAttribute('src')).toBe('/assets/pools/fourmemev2.jpeg');
});
```

**Step 3: 跑测试确认失败**

Run:

```bash
pnpm run test:unit -- src/tests/quote-details.test.tsx
```

Expected: FAIL，因为 `QuoteDetails` 仍渲染 `ProtocolSummary`。

**Step 4: 接入 RoutePath protocols**

在 `QuoteDetails.tsx` 的 `RoutePath` 调用中传入：

```tsx
protocols={preview?.route?.protocols}
```

**Step 5: 隐藏重复 DEX 类型行**

新增判断：

```ts
const routePathHasProtocolBadges = Boolean(preview?.route?.protocols?.length && preview?.route?.path?.length);
```

将：

```tsx
{hasExpandedDetails ? <ProtocolSummary preview={preview} quoteResult={props.quoteResult} /> : null}
```

改为：

```tsx
{hasExpandedDetails && !routePathHasProtocolBadges ? (
  <ProtocolSummary preview={preview} quoteResult={props.quoteResult} />
) : null}
```

这样对没有 route protocols 的旧数据仍保留独立 DEX 类型行。

**Step 6: 跑测试**

Run:

```bash
pnpm run test:unit -- src/tests/quote-details.test.tsx src/tests/route-path.test.tsx
```

Expected: PASS。

**Step 7: Commit**

```bash
git add src/components/QuoteDetails.tsx src/components/ProtocolSummary.tsx src/tests/quote-details.test.tsx
git commit -m "refactor: embed dex protocols into swap path"
```

---

## Task 4: 视觉验证与移动端细节

**Files:**
- Modify: `src/styles/index.css`
- Test: `src/tests/theme.test.ts`

**Step 1: 补 CSS 测试**

在 `src/tests/theme.test.ts` 中补充：

```ts
it('defines route hop arrow and badge styles', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
  expect(css).toContain('.route-hop-arrow-svg');
  expect(css).toContain('.route-hop-badge');
  expect(css).toContain('stroke-linecap: round');
});
```

**Step 2: 根据截图要求微调 SVG**

如果箭头太机械，调整 `RouteHopArrow` 的第二段 path，使箭头头部更接近参考图：

```tsx
<path d="M42 4C48 8 53 10 60 12C53 14 48 16 42 20" />
```

**Step 3: 移动端检查**

优先使用 Control Chrome。如果需要手动浏览器验证：

1. 启动本地服务：

```bash
pnpm run dev -- --host 127.0.0.1
```

2. 用 Control Chrome 打开 `/swap`。
3. 构造或 mock 一个多跳 quote 页面状态。
4. 检查桌面宽度和移动宽度：
   - token 节点不互相覆盖。
   - arrow badge 和对应箭头不分离。
   - DEX 类型独立行不再出现。

如果无法复现真实多跳 quote，可先用组件测试覆盖，浏览器验证留到真实样本可用时。

**Step 4: 跑测试**

Run:

```bash
pnpm run test:unit -- src/tests/theme.test.ts src/tests/quote-details.test.tsx src/tests/route-path.test.tsx
```

Expected: PASS。

**Step 5: Commit**

```bash
git add src/styles/index.css src/tests/theme.test.ts
git commit -m "style: tune route protocol arrow display"
```

---

## Task 5: docs 同步

**Files:**
- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/todo.md`
- Modify if build sizes changed: `docs/performance-budget.md`

**Step 1: 更新 RouteFi Onchain 接入说明**

把当前“DEX 类型展示”说明改为“兑换路径箭头协议 badge”：

```md
`quote.route.legs[].protocolType` 用于在兑换路径的每个箭头段上显示协议 badge。
例如底层 route label 为 `PancakeSwap V2 -> Uniswap V4`，UI 展示为：
`BNB --[图标 V2]--> USDT --[图标 V4]--> Token`。
```

**Step 2: 更新 frontend reuse guide**

把 `RoutePath` 说明改为“兑换路径展示，支持每跳协议 badge 和 SVG 箭头”。

**Step 3: 更新 project status**

把“DEX 类型行”相关表述改为“交易明细支持路径内嵌 DEX 协议 badge”。

**Step 4: 更新 plans README / todo**

实现完成后：

- `docs/plans/README.md` 将本计划标记为“已执行”。
- `docs/todo.md` 删除“兑换路径协议箭头整合”待开发项。

**Step 5: 更新 performance budget**

Run:

```bash
pnpm run build
```

如果 `assets/index-*.css` 或 `assets/App-*.js` gzip 变化，更新 `docs/performance-budget.md`。

**Step 6: Commit**

```bash
git add docs/routefi-onchain-integration.md docs/frontend-reuse-guide.md docs/project-status.md docs/plans/README.md docs/todo.md docs/performance-budget.md
git commit -m "docs: plan route protocol arrow display"
```

---

## Final Verification

Run:

```bash
pnpm run test:unit
pnpm run build
git diff --check
```

Expected:

- 所有 Vitest 用例通过。
- `tsc --noEmit && vite build` 通过。
- 允许保留当前已知 Vite 350KB chunk warning，但如果 App gzip 明显上涨，需要重新评估是否把 RoutePath 协议工具拆分或简化。
- `git status --short` 为空。

---

## Acceptance Criteria

- RouteFi Onchain 多跳在“兑换路径”中按每个箭头段展示 DEX 图标 + `V2/V3/V4`。
- FourMeme / Flap 内盘也在“兑换路径”箭头段展示对应图标和名称。
- 独立“DEX 类型”行在 route path 已显示协议 badge 时不再出现。
- 箭头使用内联 SVG，不新增图片资源。
- 代币路径仍优先显示 token symbol，未知地址仍走现有 metadata 解析和省略地址 fallback。
- 移动端路径不发生明显重叠；长路径允许换行或后续再做详情弹层增强。

---

## Commit Strategy

按模块提交，避免积累大 diff：

1. `feat: render protocol badges in route path`
2. `refactor: embed dex protocols into swap path`
3. `style: tune route protocol arrow display`
4. `docs: document route protocol arrow display`
