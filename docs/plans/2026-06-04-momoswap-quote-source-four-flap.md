# MomoSwap Four/Flap 内盘询价接入开发计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> 2026-06-19 维护备注：本文档保留为历史参考。旧 RouteFi Java API 询价方案已弃用，普通兑换当前最新标准见 `docs/routefi-onchain-integration.md`。

**Goal:** 在不引入 Worker、且后端不支持 FourMeme / Flap 内盘询价的前提下，重构询价架构；该历史计划里的普通兑换 RouteFi source 已在后续 RouteFi Onchain CA 迁移中替换为链上询价，Four/Flap 内盘完全走前端直连合约询价。

**Architecture:** 采用 `QuoteSource` 插件式架构：页面只发起统一询价请求，由 registry 根据链、代币、金额和池类型选择 RouteFi、FourMeme 或 Flap。Four/Flap 命中后不请求旧 RouteFi Java API，也不使用普通兑换 RouteFi source 兜底；Four/Flap 逻辑按需懒加载，首屏不加载内盘合约 ABI 与报价实现。

**Tech Stack:** React、TypeScript、Vite、viem/EIP-1193、现有 multicall、历史 RouteFi API、现有 token registry、Vitest。

---

## 当前执行状态

更新时间：2026-06-19

已完成：

- `QuoteSource` 统一类型。
- `RouteFiQuoteSource`。
- `QuoteSourceRegistry`。
- FourMeme / Flap lazy source 入口。
- FourMeme / Flap 内盘检测器。
- FourMeme exactIn 前端合约询价。
- Flap exactIn 前端合约询价。
- `useQuotePolling` 静默询价轮询。
- `useTokenPricePolling` USD 现价轮询。
- 非 RouteFi source 交易按钮保护：显示“暂无报价”，避免误走后端 final quote。
- 相关单元测试和生产构建验证。

未完成：

- FourMeme / Flap 完整交易提交。
- FourMeme / Flap 授权和滑点保护交易参数。
- FourMeme / Flap 交易记录接入。
- Flap exactOut。
- 更可靠的池类型链上识别。

---

## 一、设计结论

本计划不使用 Worker。

原因：

- MuskSwap 的 Four/Flap 报价主要是 API + 合约 read/simulate，不是大量本地路径搜索。
- Worker 对 RPC/API 等待型任务帮助很小，反而会增加首屏包体、通信成本和调试复杂度。
- 真正适合 Worker 的是 AMM 智能路由、多池路径搜索、拆单计算、候选池排序这类 CPU 密集任务；当前阶段不做。

Four/Flap 接入重点：

- 统一询价源抽象。
- 内盘独立识别，命中后只走前端合约询价。
- 合约读写逻辑独立模块化。
- 询价轮询可复用。
- 交易提交仍走现有钱包交易能力。
- 内盘模块懒加载，避免影响首屏启动。
- 明确旧 RouteFi Java API 不参与 Four/Flap 内盘报价。

---

## 二、目标范围

### V1 接入目标

- 新增统一询价源架构。
- 将当时的 RouteFi 询价封装成 `RouteFiQuoteSource`。
- 新增 FourMeme 内盘询价源设计。
- 新增 Flap 内盘询价源设计。
- 询价轮询支持多 source。
- source 选择规则支持“内盘命中只走内盘；普通兑换只走 RouteFi source”，其中普通兑换 RouteFi source 已在后续计划中迁移为 Onchain CA 标准。
- 内盘 ABI、合约读取和报价逻辑延迟加载。
- 为后续迁移 MuskSwap Four/Flap 交易按钮、交易详情和提交逻辑预留数据结构。

### 暂不做

- 不引入 Worker。
- 不做多源并发竞价。
- 不做 AMM 本地路由。
- 不做完整 Four/Flap 交易提交 UI。
- 不改当时现有 RouteFi 交易主流程；旧 Java API 主流程后续已标记弃用。

---

## 三、目录结构规划

```text
src/quotes/
  quote-source.ts
  quote-source-registry.ts
  routefi-quote-source.ts
  quote-polling.ts

src/quotes/internal/
  internal-pool-types.ts
  internal-pool-detector.ts
  fourmeme-quote-source.ts
  flap-quote-source.ts
  fourmeme-contracts.ts
  flap-contracts.ts
  fourmeme-mapper.ts
  flap-mapper.ts

src/hooks/
  useQuotePolling.ts
  useTokenPricePolling.ts
  usePageVisibility.ts

src/tests/
  quote-source-registry.test.ts
  quote-polling.test.ts
  internal-pool-detector.test.ts
  fourmeme-quote-source.test.ts
  flap-quote-source.test.ts
```

说明：

- `src/quotes` 放通用询价能力。
- `src/quotes/internal` 放内盘相关能力。
- Four/Flap 代码不要直接写进 `SwapPage`。
- ABI 只在内盘 source 被加载时引用，避免首屏主包膨胀。

---

## 四、统一 QuoteSource 接口

### Task 1: 新增询价源类型

**Files:**

- Create: `src/quotes/quote-source.ts`
- Test: `src/tests/quote-source-registry.test.ts`

**接口设计：**

```ts
export type QuoteSourceId = 'routefi' | 'fourmeme' | 'flap';

export interface QuoteRequestContext {
  chainId: number;
  account?: string;
  inputToken: TokenInfo;
  outputToken: TokenInfo;
  amount: string;
  quoteSide: 'exactIn' | 'exactOut';
  slippageBps: number;
}

export interface QuoteRequestOptions {
  signal?: AbortSignal;
  requestKey: string;
}

export interface QuoteResult {
  sourceId: QuoteSourceId;
  requestKey: string;
  inputAmount: string;
  outputAmount: string;
  routeLabel: string;
  routeTokens: string[];
  dexType?: string;
  priceImpactPct?: number;
  minReceiveAmount?: string;
  maxPayAmount?: string;
  raw: unknown;
}

export interface QuoteSource {
  id: QuoteSourceId;
  name: string;
  priority: number;
  supports(context: QuoteRequestContext): boolean | Promise<boolean>;
  quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult>;
}
```

**验收：**

- 类型不依赖 React。
- 类型不依赖页面状态。
- RouteFi/Four/Flap 都能用同一接口返回结果。

---

## 五、RouteFi 封装

### Task 2: 封装当前 RouteFi 询价

**Files:**

- Create: `src/quotes/routefi-quote-source.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/routefi-client.test.ts`
- Test: `src/tests/quote-mapping.test.ts`

**实现要求：**

- 历史实现曾将旧 API `/v1/swap-preview` 调用包装进 `RouteFiQuoteSource`；新代码应按 Onchain CA 方案改为 `QuoteEngine` static call。
- 保留现有 quote mapping、错误处理、隐藏冗余提示逻辑。
- 返回统一 `QuoteResult`。
- 不改变当前交易提交逻辑。

**验收：**

- RouteFi 原有询价行为不变。
- 现有测试通过。
- `SwapPage` 不再直接关心 RouteFi 的响应细节。

---

## 六、内盘识别

### Task 3: 新增内盘检测器

**Files:**

- Create: `src/quotes/internal/internal-pool-types.ts`
- Create: `src/quotes/internal/internal-pool-detector.ts`
- Test: `src/tests/internal-pool-detector.test.ts`

**设计：**

```ts
export type InternalPoolKind = 'fourmeme' | 'flap';

export interface InternalPoolMatch {
  kind: InternalPoolKind;
  mainTokenAddress: string;
  raisedTokenAddress: string;
  isSell: boolean;
}
```

检测顺序：

1. 优先使用前端已获取的 token/pool 基础标识；这里不表示后端支持 Four/Flap 报价。
2. 其次使用内置常用代币和 token registry。
3. 最后使用 MuskSwap 迁移过来的 Four/Flap raised token 配置。

**验收：**

- 能判断当前交易对是否为 FourMeme。
- 能判断当前交易对是否为 Flap。
- 无法判断为内盘时返回 `undefined`，按普通兑换走 RouteFi source。

---

## 七、FourMeme QuoteSource

### Task 4: 接入 FourMeme 内盘询价

**Files:**

- Create: `src/quotes/internal/fourmeme-contracts.ts`
- Create: `src/quotes/internal/fourmeme-mapper.ts`
- Create: `src/quotes/internal/fourmeme-quote-source.ts`
- Test: `src/tests/fourmeme-quote-source.test.ts`

**参考 MuskSwap：**

- [useFourV2Trade.ts](D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useFourV2Trade.ts)
- [FourMeme.ts](D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FourMeme.ts)
- [FourMemeHelper.ts](D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FourMemeHelper.ts)

**核心逻辑：**

- `useFourV2InfoFromApi` 对应 Four token 基础信息。
- `fourMeme.read._tokenInfos` 对应内盘状态读取。
- `fourMemeHelper.read.trySell` 对应卖出报价。
- `fourMemeHelper.read.tryBuy` 对应买入报价。

**实现要求：**

- 不写 React hook，做成普通 async 函数。
- 使用当前钱包 provider 或项目已有 public client。
- 支持 `AbortSignal` 的请求过期保护。
- 返回统一 `QuoteResult`。
- routeLabel 显示为 `FourMeme`。
- dexType 显示为 `Internal` 或 `FourMeme`。

**验收：**

- exactIn 买入可返回 outputAmount。
- exactIn 卖出可返回 outputAmount。
- 请求失败时抛标准错误，由轮询层静默保留旧报价。
- 不影响首屏主包，需动态加载。

---

## 八、Flap QuoteSource

### Task 5: 接入 Flap 内盘询价

**Files:**

- Create: `src/quotes/internal/flap-contracts.ts`
- Create: `src/quotes/internal/flap-mapper.ts`
- Create: `src/quotes/internal/flap-quote-source.ts`
- Test: `src/tests/flap-quote-source.test.ts`

**参考 MuskSwap：**

- [useFlapTrade.ts](D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useFlapTrade.ts)
- [FlapAbi.ts](D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FlapAbi.ts)

**核心逻辑：**

- `flap.read.getTokenV7` 读取 token 内盘信息。
- `flap.simulate.quoteExactInput` 获取报价。

**实现要求：**

- 不写 React hook，做成普通 async 函数。
- 支持 exactIn。
- exactOut 如合约不支持，明确返回 unsupported；registry 不切 RouteFi，页面显示当前方向暂不可报价。
- 返回统一 `QuoteResult`。
- routeLabel 显示为 `Flap`。
- dexType 显示为 `Internal` 或 `Flap`。

**验收：**

- Flap exactIn 买入/卖出可返回 outputAmount。
- 合约返回异常时不污染旧报价。
- 不影响 RouteFi 原流程。

---

## 九、QuoteSource Registry

### Task 6: 新增 source 注册与选择

**Files:**

- Create: `src/quotes/quote-source-registry.ts`
- Test: `src/tests/quote-source-registry.test.ts`

**选择规则：**

```text
FourMemeQuoteSource priority: 100
FlapQuoteSource priority: 90
RouteFiQuoteSource priority: 10
```

规则：

1. 当前交易对命中 FourMeme，则优先 FourMeme。
2. 当前交易对命中 Flap，则优先 Flap。
3. FourMeme / Flap 命中后，不请求旧 RouteFi Java API，不使用普通兑换 RouteFi source 兜底。
4. FourMeme / Flap 不支持当前方向或报价失败时，保留旧报价；没有旧报价则显示当前组合暂不可报价。
5. 没命中内盘时，默认普通兑换 RouteFi source。

**验收：**

- registry 只负责选择，不负责 UI。
- 新增 source 不需要改 `SwapPage`。
- source 支持动态 import。
- 内盘交易对不会触发旧 API `/v1/swap-preview`。

---

## 十、询价轮询改造

### Task 7: 轮询支持多 source

**Files:**

- Create: `src/quotes/quote-polling.ts`
- Create: `src/hooks/useQuotePolling.ts`
- Create: `src/hooks/usePageVisibility.ts`
- Test: `src/tests/quote-polling.test.ts`

**规则：**

- 页面可见才轮询。
- 用户输入有效金额才轮询。
- 用户输入 debounce 期间不轮询。
- 本地估算期间不显示按钮 loading。
- 重新选择代币时清空旧预估值。
- 请求失败静默保留旧报价。
- 不展示“报价可能过期”等提示。
- 内盘 source 失败时不切到普通兑换 RouteFi source。

**轮询间隔：**

```ts
QUOTE_POLL_INTERVAL_MS = 12000;
QUOTE_INPUT_IDLE_MS = 1500;
```

**验收：**

- RouteFi 询价可以轮询。
- Four/Flap 询价可以共用轮询。
- 切换代币/链后旧请求不会覆盖新状态。
- 页面隐藏时停止轮询。
- 内盘轮询不会调用后端询价接口。

---

## 十一、现价轮询保持独立

### Task 8: USD 现价轮询与报价解耦

**Files:**

- Create/Modify: `src/hooks/useTokenPricePolling.ts`
- Modify: `src/market/price-cache.ts`
- Test: `src/tests/market-prices.test.ts`

**规则：**

- 现价轮询不依赖具体 quote source。
- 默认展示接收代币现价。
- 用户可切换查看支付代币现价。
- GeckoTerminal 429 时退避，不提示用户。
- Four/Flap 内盘不影响 USD 现价获取。

**验收：**

- 当前 RouteFi 场景现价不回退。
- 内盘场景仍能显示 token USD 现价。

---

## 十二、SwapPage 接入

### Task 9: 页面接入统一询价

**Files:**

- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/swap/quote-mapping.ts`
- Modify: `src/swap/quote-display.ts`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/quote-display.test.ts`
- Test: `src/tests/quote-details.test.tsx`

**改造要求：**

- `SwapPage` 不直接调用旧 RouteFi preview。
- `SwapPage` 只构造 `QuoteRequestContext`。
- 报价结果统一通过 `QuoteResult` 写入页面状态。
- `SwapPage` 不负责判断 Four/Flap 是否走后端，判断统一交给 registry。
- 交易明细继续显示：
  - 价格
  - 滑点上限
  - DEX 类型
  - 手续费
  - 最小接收数量 / 最大支付数量
  - 兑换路径
- 兑换路径优先使用 token registry 显示币符。

**验收：**

- 用户体验与当前 RouteFi 版本一致。
- 输入金额后交易明细动画仍正常。
- Four/Flap 命中后可以显示对应 DEX 类型和路径。
- Four/Flap 命中后不会出现旧 RouteFi Java API 报价错误。

---

## 十三、首屏性能要求

### Task 10: 内盘模块懒加载

**Files:**

- Modify: `src/quotes/quote-source-registry.ts`
- Modify: `vite.config.ts` 如需 chunk 命名
- Test: `npm run build`

**要求：**

- Four/Flap ABI 不进入首屏主包。
- Four/Flap QuoteSource 按需动态 import。
- 常规 RouteFi swap 首屏包体不能明显变大。

**验收：**

- `npm run build` 通过。
- build 输出中 Four/Flap 相关逻辑被拆成异步 chunk。
- App 主 chunk gzip 不明显增加。

---

## 十四、测试与验证

### Task 11: 全量验证

**Commands:**

```bash
npm run test:unit
npm run build
git diff --check
```

**验收：**

- 单元测试全部通过。
- 生产构建通过。
- 无空白字符问题。
- RouteFi 原有功能不回退。
- 未命中内盘时仍走 RouteFi。
- 命中 Four/Flap 时优先走内盘 source。
- 内盘失败时不调用 RouteFi，保留旧报价；没有旧报价则显示“暂无报价”。

---

## 十五、实施顺序建议

1. 先抽象 `QuoteSource` 和 registry。
2. 再把 RouteFi 迁入 `RouteFiQuoteSource`，确保无行为变化。
3. 接入 `useQuotePolling`，确认当前 RouteFi 正常。
4. 增加 FourMeme detector 和 source。
5. 增加 Flap detector 和 source。
6. 接入页面展示。
7. 做懒加载和 build 包体检查。
8. 最后再考虑完整 Four/Flap 交易提交。

---

## 十六、风险点

- Four/Flap 合约地址、helper 地址、raised token 配置需要从 MuskSwap 源码迁移并二次核对。
- exactOut 在 Flap 中可能不完整支持，第一版可以只支持 exactIn。
- 内盘报价失败时不能切换到普通兑换 RouteFi source，因为普通兑换路径不会支持 Four/Flap 内盘。
- 内盘没有旧报价时，需要给交易按钮一个明确不可交易状态，比如“暂无报价”。
- 动态 import 后需要避免测试环境 mock 困难。
- 不能把 ABI 和大配置直接打进首屏主 chunk。

---

## 十七、最终验收标准

- 项目中存在统一 quote source 架构。
- RouteFi 询价不再写死在页面层。
- Four/Flap 已被纳入架构设计和代码接入路径。
- 不使用 Worker。
- 询价轮询兼容 RouteFi/Four/Flap。
- Four/Flap 完全由前端直连合约询价，不依赖后端。
- Four/Flap 命中后不会调用旧 RouteFi Java API 询价接口。
- 首屏主包不因 Four/Flap 明显变大。
- 后续正式搬 Four/Flap 交易提交时，不需要再次重写询价架构。
