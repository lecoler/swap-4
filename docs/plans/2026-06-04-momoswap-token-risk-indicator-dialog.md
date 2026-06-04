# MomoSwap Token Risk Indicator Dialog Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将风险检测从旧的 Swap 卡片占位移到输入框现价同行，并实现类似 TransitSwap 导入代币提示的风险详情弹层，每个检测项带解释说明。

**Architecture:** 前端将 GoPlus 原始数据保存在按代币维度的风险状态中，再通过风险字典统一转成摘要、税率、检测项列表和 tooltip 描述。`AmountBox` 只负责展示轻量风险入口，点击后由 `SwapPage` 打开懒加载的 `TokenRiskDialog`，旧 `RiskStatusCard` 从 Swap 主流程移除。

**Tech Stack:** Preact + TypeScript + Vite 静态构建，现有 `GoPlusClient`、`BaseDialog`、`TokenAvatar`、i18n 字典、Vitest 测试。图标资源使用 `public/assets/icons` 静态路径，避免进入首屏 JS/CSS 包。

---

### Task 1: 风险数据模型升级

**Files:**
- Modify: `src/risk/token-risk.ts`
- Test: `src/tests/token-risk.test.ts`

**Step 1: 写失败测试**

为 `summarizeTokenRisk` 增加原始数据透传和双代币详情能力测试：

```ts
it('keeps normalized risk details for dialog rendering', () => {
  const summary = summarizeTokenRisk({
    buy_tax: '0.03',
    sell_tax: '0.04',
    is_honeypot: '0',
    is_open_source: '1',
    external_call: '1',
  });

  expect(summary.buyTax).toBe('0.03');
  expect(summary.sellTax).toBe('0.04');
  expect(summary.raw?.external_call).toBe('1');
  expect(summary.items.some((item) => item.key === 'external_call')).toBe(true);
});
```

Run: `npm run test -- token-risk`

Expected: FAIL，因为 `raw/items` 还不存在。

**Step 2: 扩展类型**

在 `TokenRiskSummary` 增加：

```ts
export type RiskItemStatus = 'safe' | 'warning' | 'danger' | 'unknown';

export interface TokenRiskItem {
  key: keyof GoPlusSecurityPayload;
  labelKey: string;
  descriptionKey: string;
  value: string;
  status: RiskItemStatus;
}

export interface TokenRiskSummary {
  severity: RiskSeverity;
  flags: string[];
  buyTax?: string;
  sellTax?: string;
  trusted: boolean;
  raw?: GoPlusSecurityPayload | null;
  items: TokenRiskItem[];
}
```

**Step 3: 增加风险字段字典**

在 `token-risk.ts` 增加 `RISK_ITEM_DEFINITIONS`，第一版覆盖：

```ts
[
  { key: 'is_honeypot', labelKey: 'risk.items.isHoneypot.label', descriptionKey: 'risk.items.isHoneypot.description', riskWhen: 'yes' },
  { key: 'cannot_buy', labelKey: 'risk.items.cannotBuy.label', descriptionKey: 'risk.items.cannotBuy.description', riskWhen: 'yes' },
  { key: 'cannot_sell_all', labelKey: 'risk.items.cannotSellAll.label', descriptionKey: 'risk.items.cannotSellAll.description', riskWhen: 'yes' },
  { key: 'external_call', labelKey: 'risk.items.externalCall.label', descriptionKey: 'risk.items.externalCall.description', riskWhen: 'yes' },
  { key: 'is_blacklisted', labelKey: 'risk.items.isBlacklisted.label', descriptionKey: 'risk.items.isBlacklisted.description', riskWhen: 'yes' },
  { key: 'is_whitelisted', labelKey: 'risk.items.isWhitelisted.label', descriptionKey: 'risk.items.isWhitelisted.description', riskWhen: 'yes' },
  { key: 'is_anti_whale', labelKey: 'risk.items.isAntiWhale.label', descriptionKey: 'risk.items.isAntiWhale.description', riskWhen: 'yes' },
  { key: 'trading_cooldown', labelKey: 'risk.items.tradingCooldown.label', descriptionKey: 'risk.items.tradingCooldown.description', riskWhen: 'yes' },
  { key: 'transfer_pausable', labelKey: 'risk.items.transferPausable.label', descriptionKey: 'risk.items.transferPausable.description', riskWhen: 'yes' },
  { key: 'is_mintable', labelKey: 'risk.items.isMintable.label', descriptionKey: 'risk.items.isMintable.description', riskWhen: 'yes' },
  { key: 'is_open_source', labelKey: 'risk.items.isOpenSource.label', descriptionKey: 'risk.items.isOpenSource.description', riskWhen: 'no' },
  { key: 'is_proxy', labelKey: 'risk.items.isProxy.label', descriptionKey: 'risk.items.isProxy.description', riskWhen: 'yes' },
  { key: 'hidden_owner', labelKey: 'risk.items.hiddenOwner.label', descriptionKey: 'risk.items.hiddenOwner.description', riskWhen: 'yes' },
  { key: 'can_take_back_ownership', labelKey: 'risk.items.canTakeBackOwnership.label', descriptionKey: 'risk.items.canTakeBackOwnership.description', riskWhen: 'yes' },
  { key: 'owner_change_balance', labelKey: 'risk.items.ownerChangeBalance.label', descriptionKey: 'risk.items.ownerChangeBalance.description', riskWhen: 'yes' },
]
```

字段不存在时状态为 `unknown`，展示值为 `-`。

**Step 4: 运行测试**

Run: `npm run test -- token-risk`

Expected: PASS。

---

### Task 2: GoPlus Payload 类型补全

**Files:**
- Modify: `src/risk/goplus.ts`
- Test: `src/tests/token-risk.test.ts`

**Step 1: 检查现有 payload 类型**

确认 `GoPlusSecurityPayload` 是否缺少下列字段：

```ts
external_call;
cannot_sell_all;
trading_cooldown;
is_whitelisted;
owner_change_balance;
can_take_back_ownership;
is_open_source;
```

**Step 2: 补充可选字段**

所有字段保持 `string | undefined`，不要强依赖第三方返回完整字段：

```ts
external_call?: string;
cannot_sell_all?: string;
trading_cooldown?: string;
is_whitelisted?: string;
owner_change_balance?: string;
can_take_back_ownership?: string;
is_open_source?: string;
```

**Step 3: 运行风险测试**

Run: `npm run test -- token-risk`

Expected: PASS。

---

### Task 3: 上下两个代币风险状态

**Files:**
- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/ui/SwapPanel.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 写失败测试**

新增测试：输入代币和输出代币都应触发风险查询，且可以分别传给两个 `AmountBox`。

Mock `GoPlusClient.prototype.fetchTokenSecurity`，断言 BNB 原生币跳过 ERC20 查询，USDT/自定义 ERC20 会查询。

**Step 2: 新建状态**

在 `SwapPage` 将：

```ts
const [risk, setRisk] = useState<TokenRiskSummary>();
```

改为：

```ts
const [tokenInRisk, setTokenInRisk] = useState<TokenRiskSummary>();
const [tokenOutRisk, setTokenOutRisk] = useState<TokenRiskSummary>();
```

**Step 3: 抽离查询函数**

在 `SwapPage` 内部新增：

```ts
async function loadTokenRisk(token: Token | undefined, setRisk: (risk: TokenRiskSummary) => void, signal: AbortSignal) {
  // 原生币直接返回 low/原生币说明，不请求 GoPlus。
  // ERC20 先查 cache，再请求 GoPlus，再 summarize。
}
```

**Step 4: 分别监听 tokenIn / tokenOut**

建立两个 `useEffect`：

```ts
useEffect(() => loadTokenRisk(tokenIn, setTokenInRisk, controller.signal), [chainId, tokenIn?.address]);
useEffect(() => loadTokenRisk(tokenOut, setTokenOutRisk, controller.signal), [chainId, tokenOut?.address]);
```

**Step 5: 提交给 SwapPanel**

`SwapPanelProps` 改为：

```ts
tokenInRisk?: TokenRiskSummary;
tokenOutRisk?: TokenRiskSummary;
onOpenRisk: (side: 'in' | 'out') => void;
```

移除旧 `risk?: TokenRiskSummary`。

**Step 6: 运行测试**

Run: `npm run test -- swap-page`

Expected: PASS。

---

### Task 4: 输入框现价同行风险入口

**Files:**
- Modify: `src/ui/AmountBox.tsx`
- Create: `src/ui/RiskIndicator.tsx`
- Modify: `src/ui/SwapPanel.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/amount-box.test.tsx`

**Step 1: 新建 RiskIndicator 组件测试**

测试内容：

```ts
render(<RiskIndicator risk={{ severity: 'medium', ... }} onClick={vi.fn()} />);
expect(screen.getByRole('button', { name: /注意风险/ })).toBeTruthy();
```

**Step 2: 创建 `RiskIndicator.tsx`**

组件职责：
- 接收 `risk?: TokenRiskSummary`
- 接收 `onClick?: () => void`
- 展示图标 + 短文案
- 低风险/注意/高风险/未检测/检测中 用不同 class

文案 key：

```ts
risk.indicator.low = '低风险'
risk.indicator.medium = '注意'
risk.indicator.high = '高风险'
risk.indicator.critical = '高风险'
risk.indicator.unknown = '未检测'
```

**Step 3: AmountBox 增加 props**

```ts
risk?: TokenRiskSummary;
riskLoading?: boolean;
onOpenRisk?: () => void;
```

**Step 4: 底部现价行改造**

将原来的：

```tsx
{usdText ? (
  <div class="amount-meta">
    <span class="muted">{usdText}</span>
  </div>
) : null}
```

改为：

```tsx
{usdText || props.risk || props.riskLoading ? (
  <div class="amount-footer">
    <span class="muted amount-usd">{usdText}</span>
    <RiskIndicator risk={props.risk} loading={props.riskLoading} onClick={props.onOpenRisk} />
  </div>
) : null}
```

**Step 5: 样式要求**

新增 CSS：

```css
.amount-footer {
  align-items: center;
  display: flex;
  justify-content: space-between;
  gap: 8px;
  min-height: 16px;
  margin-top: 4px;
}

.risk-indicator {
  align-items: center;
  background: transparent;
  color: var(--muted);
  display: inline-flex;
  font-size: 12px;
  gap: 4px;
  line-height: 1;
  min-height: 16px;
  padding: 0;
  white-space: nowrap;
}
```

字号必须与现价一致，不能撑高输入框。

**Step 6: SwapPanel 传入对应风险**

上方 `AmountBox` 传 `tokenInRisk`，下方传 `tokenOutRisk`。

**Step 7: 运行测试**

Run: `npm run test -- amount-box swap-page`

Expected: PASS。

---

### Task 5: 移除旧 RiskStatusCard 主流程占位

**Files:**
- Modify: `src/ui/SwapPanel.tsx`
- Delete: `src/ui/RiskStatusCard.tsx`
- Delete or update: `src/tests/risk-status-card.test.tsx`
- Modify: `src/styles/index.css`

**Step 1: 移除渲染**

删除：

```tsx
<RiskStatusCard risk={props.risk} />
```

并删除 `RiskStatusCard` import。

**Step 2: 清理 CSS**

删除或保留待确认的旧样式：

```css
.risk-card
.risk-card-summary
.risk-card-details
.risk-row
.risk-badge
.risk-low
.risk-medium
.risk-high
.risk-critical
.risk-unknown
```

如果 `risk-badge` 仍被交易历史使用，保留通用 badge，删除 card 专属样式。

**Step 3: 运行测试**

Run: `npm run test -- swap-page`

Expected: PASS。

---

### Task 6: 风险详情弹层

**Files:**
- Create: `src/ui/TokenRiskDialog.tsx`
- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/ui/useLazyComponent.ts` if needed
- Modify: `src/styles/index.css`
- Test: `src/tests/token-risk-dialog.test.tsx`

**Step 1: 写失败测试**

测试内容：
- 打开弹层显示代币符号、合约地址、GoPlus
- 显示买入税/卖出税
- 显示检测项
- hover/click 检测项可看到说明
- 原生币显示“原生币，无 ERC20 合约风险”

**Step 2: 创建 `TokenRiskDialog`**

Props：

```ts
interface TokenRiskDialogProps {
  open: boolean;
  token?: Token;
  risk?: TokenRiskSummary;
  loading?: boolean;
  onClose: () => void;
  onRefresh?: () => void;
}
```

**Step 3: 弹层结构**

使用 `BaseDialog`：

```tsx
<BaseDialog title={t('risk.dialogTitle')} ...>
  <div class="risk-dialog-warning">{t('risk.referenceNotice')}</div>
  <div class="risk-token-head">...</div>
  <section class="risk-tax-section">...</section>
  <section class="risk-item-section">...</section>
</BaseDialog>
```

**Step 4: 税率表**

第一版只展示 GoPlus：

```text
检测方      买入税      卖出税
GoPlus      3%          3%
```

Certik 不要硬展示，除非后续真实接入。

**Step 5: 检测项列表**

列表布局：

```text
图标 检测项名称                 结果
```

结果使用本地化：

```ts
risk.value.yes
risk.value.no
risk.value.unknown
```

**Step 6: 运行测试**

Run: `npm run test -- token-risk-dialog`

Expected: PASS。

---

### Task 7: 检测项解释 Tooltip / 移动端点击说明

**Files:**
- Modify: `src/ui/TokenRiskDialog.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/token-risk-dialog.test.tsx`

**Step 1: 桌面端 hover tooltip**

每个检测项 label 使用按钮：

```tsx
<button class="risk-item-label" type="button" aria-describedby={tooltipId}>
  {t(item.labelKey)}
</button>
```

CSS：

```css
.risk-item-label {
  border-bottom: 1px dashed currentColor;
}

.risk-tooltip {
  background: #050505;
  border-radius: 6px;
  color: white;
  max-width: 260px;
  padding: 8px 10px;
}
```

**Step 2: 移动端点击说明**

使用组件状态：

```ts
const [activeTip, setActiveTip] = useState<string>();
```

点击检测项后，在该项下方展开说明，避免移动端 hover 不可用。

**Step 3: 可访问性**

按钮需有 `aria-expanded`，说明区域需有关联 id。

**Step 4: 测试**

Run: `npm run test -- token-risk-dialog`

Expected: PASS。

---

### Task 8: 图标资源与首屏策略

**Files:**
- Create: `public/assets/icons/risk-safe.svg`
- Create: `public/assets/icons/risk-warning.svg`
- Create: `public/assets/icons/risk-danger.svg`
- Create: `public/assets/icons/risk-unknown.svg`
- Modify: `src/ui/RiskIndicator.tsx`
- Modify: `src/ui/TokenRiskDialog.tsx`
- Test: `src/tests/risk-indicator.test.tsx`

**Step 1: 获取图标**

可从已授权的 TransitSwap 页面或其静态资源中下载安全/警告类图标。要求：
- 放入 `public/assets/icons`
- 不导入到 TS/TSX
- 不使用 base64
- 文件名语义化

**Step 2: 如果无法稳定获取 Transit 图标**

使用项目内统一 SVG mask 自制：
- `risk-safe.svg`：盾牌 + 对勾
- `risk-warning.svg`：三角警告
- `risk-danger.svg`：盾牌 + 感叹号
- `risk-unknown.svg`：盾牌 + 问号

**Step 3: 引用方式**

CSS 或组件使用静态路径：

```tsx
<img src={`/assets/icons/risk-${variant}.svg`} alt="" />
```

不要：

```ts
import icon from '../assets/...'
```

**Step 4: 构建后验证**

Run:

```powershell
npm run build
Get-ChildItem -Recurse -File dist\assets\icons
rg -n "data:image|risk-safe|risk-warning|risk-danger" dist\assets\*.js dist\assets\*.css
```

Expected:
- 图标在 `dist/assets/icons`
- JS/CSS 中只出现静态路径，不出现 `data:image`

---

### Task 9: 三语言国际化

**Files:**
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/i18n.test.ts`

**Step 1: 增加风险弹层文案**

新增 key：

```ts
risk.dialogTitle
risk.referenceNotice
risk.taxTitle
risk.provider
risk.buyTax
risk.sellTax
risk.itemsTitle
risk.refresh
risk.nativeToken
risk.value.yes
risk.value.no
risk.value.unknown
risk.indicator.low
risk.indicator.medium
risk.indicator.high
risk.indicator.critical
risk.indicator.unknown
risk.indicator.loading
```

**Step 2: 增加检测项 label/description**

按 Task 1 风险字典补齐三语言。中文必须为简体；繁体不要混简体；英文保持短句。

**Step 3: 测试**

Run: `npm run test -- i18n`

Expected: PASS。

---

### Task 10: 集成与回归

**Files:**
- Modify as needed: `src/ui/SwapPage.tsx`
- Modify as needed: `src/ui/SwapPanel.tsx`
- Modify as needed: `src/styles/index.css`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 点击风险入口打开弹层**

在 `SwapPage` 增加：

```ts
const [riskDialogSide, setRiskDialogSide] = useState<'in' | 'out'>();
```

点击上方风险入口：

```ts
setRiskDialogSide('in')
```

点击下方风险入口：

```ts
setRiskDialogSide('out')
```

**Step 2: 懒加载弹层**

类似 Chart/History：

```ts
const loadTokenRiskDialog = () => import('./TokenRiskDialog').then((module) => module.TokenRiskDialog);
```

风险弹层不进首屏主包。

**Step 3: 交易记录风险字段**

现有 `riskSeverity` 用输出代币风险：

```ts
riskSeverity: tokenOutRisk?.severity
```

**Step 4: 回归测试**

Run:

```powershell
npm run test -- token-risk amount-box token-risk-dialog swap-page i18n
npm run build
```

Expected: PASS。

---

### Task 11: 手工验收清单

**Files:**
- No code changes.

**Step 1: 桌面端 Swap 输入框**

检查：
- 现价左侧字号不变
- 风险入口右侧字号与现价一致
- 风险入口不会撑高输入框
- 未输入金额但已选择代币时，风险入口仍可显示

**Step 2: 移动端 Swap 输入框**

检查：
- USD 与风险入口不换行
- 风险文案过长时不撑破输入框
- 点击风险入口容易命中

**Step 3: 风险详情弹层**

检查：
- 税率区域完整
- 检测项列表完整
- 每一项解释可查看
- 移动端无横向滚动
- 遮罩点击关闭
- 关闭按钮是图标

**Step 4: 首屏资源**

检查：
- 新风险图标不进首屏 JS
- `dist/assets/icons` 有静态图标
- 构建输出没有新增大图进入 JS/CSS

---

### Task 12: 可选后续增强

**Files:**
- Future only.

**Notes:**
- 后续接入 Certik 或其它检测源后，税率表可增加第二行。
- 选择代币弹层也可复用 `RiskIndicator`，但第一版先只放 Swap 输入框内，避免接口请求过密。
- 风险数据缓存可按稳定币/常用币延长 TTL，自定义币保持较短 TTL。
- 若 GoPlus 频率限制明显，应增加队列和去重请求。

---

## Execution Notes

- 计划执行时必须先写测试再实现。
- 所有新增代码注释使用简体中文，只在解释复杂逻辑处添加。
- 不拦截交易，不做二次确认。
- 不要使用 `unknown` 作为用户可见文案。
- 不要把图标 base64 嵌进 TS/CSS。
- 不要把 TransitSwap 图标放入 `src/assets`，必须放入 `public/assets/icons`。

