# MomoSwap Token Selector List Upgrade Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 按新的产品需求升级选择代币弹层和管理代币弹层：常用代币 chip、搜索内导入、余额排序、合约地址复制、管理页批量移除，并继续保持静态构建轻量。

**Architecture:** 在现有 `BaseDialog` / `TokenAvatar` / `TokenSelector` 基础上继续演进。新增余额模型、排序模型、复制按钮和搜索导入预览逻辑；不引入 UI 框架或钱包 UI 套件。所有复杂排序、余额转换、导入预览逻辑放进独立纯函数或 hook，UI 组件只负责渲染。

**Tech Stack:** Vite static build, Preact, TypeScript, viem, plain CSS variables, Vitest, Playwright.

---

## 需求拆解

| 编号 | 需求 | 计划处理 |
|---|---|---|
| 1 | “热门代币”改成“常用代币”，只显示币头像和币符 | `PopularTokens` 改成横向 chip 区，文案改 i18n |
| 2 | “管理代币”做到标题层，关闭按钮隔壁，用齿轮图标 | 扩展 `BaseDialog` 支持 `headerActions`，TokenSelector header 右侧显示管理齿轮 |
| 3 | 去掉“导入代币”按钮，导入功能做进搜索框结果里 | 地址搜索时解析 token metadata，显示导入候选行和“导入”按钮 |
| 4 | 全部代币列表去掉币全名，链名改成合约地址 + 复制按钮，右侧显示余额 | 新增 `TokenAddressLine` / `CopyIconButton`，Token row 右侧显示余额 |
| 5 | 列表排序：余额降序、再自定义代币最新优先、最后接口顺序 | 新增排序模型和余额缓存，按规则稳定排序 |
| 6 | 管理代币页地址省略 + 复制，标题层提供全部移除 | 扩展 custom token storage 支持清空；ManageTokensDialog header 添加全部移除按钮 |

---

## 关键设计决策

### 1. 常用代币 chip

视觉结构：

```text
常用代币
[BNB icon BNB] [WBNB icon WBNB] [USDT icon USDT] [USDC icon USDC]
```

要求：

- 只显示头像和 symbol。
- 不显示 name、address、chain name。
- 横向排列，移动端允许横向滚动但隐藏滚动条。
- 点击 chip 直接选择代币。

### 2. 标题层管理按钮

`BaseDialog` 需要新增：

```ts
headerActions?: ComponentChildren;
```

标题层顺序：

```text
选择代币                         [管理齿轮] [关闭]
```

说明：

- 管理齿轮使用文字图标 `⚙`，不新增图标库。
- 按钮需要 `aria-label="管理代币"`。
- 原 footer 的“导入代币 / 管理代币”全部移除。

### 3. 搜索内导入

当搜索内容满足：

- 以 `0x` 开头；
- 是当前链 token 列表里不存在的地址；
- 不是已导入 token；

则触发导入预览：

```text
[? avatar] CYS
           0x6999...507c [copy]
                                   [导入]
```

实现策略：

- 新增 `src/tokens/token-import-preview.ts` 或在 `TokenSelector` 内使用 hook。
- 使用现有 `resolveTokenMetadata(chainId, address)`。
- 输入地址后 debounce `300ms` 再解析。
- 解析中显示轻量 loading 行。
- 解析成功显示候选 token 和导入按钮。
- 点击“导入”直接调用 `saveCustomToken` 所在流程，不再打开 `ImportTokenDialog`。
- 解析失败显示“未找到可导入代币”，不阻塞正常搜索。

保留建议：

- `ImportTokenDialog` 可以先不删除，但 V1.3.2 后 TokenSelector 不再入口调用它。
- 如果后续确认搜索导入稳定，再单独清理未使用弹层。

### 4. 地址与复制按钮

统一函数：

```ts
compactAddress(address, head = 6, tail = 6)
```

展示：

```text
0x55d3...b3197955 [copy]
```

复制行为：

- 新增 `CopyIconButton` 组件。
- 优先使用 `navigator.clipboard.writeText(address)`。
- 失败时显示短暂失败态或静默降级。
- 成功后按钮短暂显示 `✓`。
- 复制按钮必须阻止 token row 选择事件冒泡。

### 5. 余额读取和排序

当前项目只有 `readTokenBalance(owner, token)`，用于读取单个 token。

本次建议新增：

```ts
interface TokenBalanceInfo {
  tokenKey: string;
  raw: bigint;
  formatted: string;
}
```

新增文件：

- `src/wallet/token-balances.ts`
- `src/tokens/token-sort.ts`

余额读取策略：

- 只有钱包已连接时才读取余额。
- 没连接钱包时所有余额视为 `0`，不显示余额列。
- 打开 TokenSelector 后启动余额读取。
- 并发限制建议 `4`，避免同时打爆 RPC。
- 余额缓存 TTL 建议 `30s`，key 为 `chainId:wallet:tokenAddress`。
- 单个 token 余额失败时记为 0，不影响弹层使用。

排序规则：

1. 有余额 token：`raw > 0`，按 raw 从大到小排序。
2. 自定义 token：排除已经在有余额组里的，按导入时间最新在前。
3. 后端 token：排除已经在有余额组和自定义组里的，完全保持接口返回顺序。

自定义 token 时间：

- 当前 `custom-tokens.ts` 没有 `importedAt`。
- 新增可选字段 `importedAt?: number`。
- 新导入 token 写入 `Date.now()`。
- 老数据没有 `importedAt` 时，用 localStorage 数组顺序推断，越靠后越新。

### 6. 管理代币页

管理页列表行：

```text
[avatar] MOMO
         0x1111...111111 [copy]
                            [移除]
```

标题层：

```text
管理代币                       [全部移除] [关闭]
```

要求：

- `全部移除` 只在有自定义代币时显示。
- 点击后建议弹 `confirm('确认移除全部自定义代币吗？')`。
- 新增 `clearCustomTokens(chainId)`。
- 单个移除和全部移除都需要更新 UI。

---

## Task 1: Dialog Header Actions

**Files:**
- Modify: `src/ui/BaseDialog.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/base-dialog.test.tsx`

**Steps:**

1. 给 `BaseDialogProps` 新增 `headerActions?: ComponentChildren`。
2. header 右侧布局改为 action group：`headerActions` + close button。
3. CSS 新增 `.dialog-header-actions`。
4. 单测覆盖 header action 能渲染、点击 action 不触发关闭。

**Verification:**

```bash
npm run test:unit -- src/tests/base-dialog.test.tsx
```

**Commit:**

```bash
git add src/ui/BaseDialog.tsx src/styles/index.css src/tests/base-dialog.test.tsx
git commit -m "feat: add dialog header actions"
```

---

## Task 2: Address And Copy Utilities

**Files:**
- Create: `src/ui/CopyIconButton.tsx`
- Create: `src/tokens/address-format.ts`
- Test: `src/tests/address-format.test.ts`
- Test: `src/tests/copy-icon-button.test.tsx`

**Steps:**

1. 新增 `compactAddress(address, head = 6, tail = 6)`。
2. 新增 `CopyIconButton`，支持 `value`、`ariaLabel`。
3. 复制按钮成功后短暂显示 `✓`。
4. 点击复制按钮必须 `stopPropagation()`，避免选择 token row。
5. 添加简体中文注释说明为什么复制按钮要阻止冒泡。

**Verification:**

```bash
npm run test:unit -- src/tests/address-format.test.ts src/tests/copy-icon-button.test.tsx
```

**Commit:**

```bash
git add src/ui/CopyIconButton.tsx src/tokens/address-format.ts src/tests/address-format.test.ts src/tests/copy-icon-button.test.tsx
git commit -m "feat: add token address copy controls"
```

---

## Task 3: Custom Token Storage Ordering

**Files:**
- Modify: `src/tokens/custom-tokens.ts`
- Test: `src/tests/custom-tokens.test.ts`

**Steps:**

1. 给保存的自定义 token 增加 `importedAt`。
2. 新增 `clearCustomTokens(chainId)`。
3. 新增 `getCustomTokenOrder(chainId)` 或在排序模型里直接读取 importedAt。
4. 老 token 没有 `importedAt` 时按数组顺序推断，越靠后越新。
5. 测试保存、去重、移除、全部移除、最新优先。

**Verification:**

```bash
npm run test:unit -- src/tests/custom-tokens.test.ts
```

**Commit:**

```bash
git add src/tokens/custom-tokens.ts src/tests/custom-tokens.test.ts
git commit -m "feat: track custom token import order"
```

---

## Task 4: Balance Model And Token Sorting

**Files:**
- Create: `src/wallet/token-balances.ts`
- Create: `src/tokens/token-sort.ts`
- Modify: `src/wallet/balances.ts`
- Test: `src/tests/token-sort.test.ts`
- Test: `src/tests/token-balances.test.ts`

**Steps:**

1. 新增余额缓存，TTL `30s`。
2. 新增并发读取 token balances 的方法，限制并发 `4`。
3. 排序模型实现三段规则：余额降序、自定义最新、接口原顺序。
4. 没钱包时余额统一当 0，排序跳过余额组。
5. 余额读取失败时单 token 降级为 0。

**Important:**

- 排序必须用 `bigint raw`，不要用格式化字符串比较。
- 后端 token 原顺序必须通过 index 保留。
- 对排序分组逻辑加简体中文注释。

**Verification:**

```bash
npm run test:unit -- src/tests/token-sort.test.ts src/tests/token-balances.test.ts
```

**Commit:**

```bash
git add src/wallet/token-balances.ts src/tokens/token-sort.ts src/wallet/balances.ts src/tests/token-sort.test.ts src/tests/token-balances.test.ts
git commit -m "feat: sort token selector by balances"
```

---

## Task 5: TokenSelector UI Upgrade

**Files:**
- Modify: `src/ui/TokenSelector.tsx`
- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/tokens/token-selector-model.ts`
- Modify: `src/styles/index.css`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/token-selector.test.tsx`
- Test: `src/tests/i18n.test.ts`

**Steps:**

1. 将 `热门代币` 文案改成 `常用代币`。
2. 常用代币改成 chip，只显示 `TokenAvatar + symbol`。
3. 删除 footer 的“导入代币 / 管理代币”。
4. 在 `BaseDialog.headerActions` 放管理齿轮按钮。
5. 全部代币行改成：
   - 左侧 `TokenAvatar`
   - 第一行 symbol
   - 第二行 compact address + copy button
   - 右侧 connected wallet balance
6. 没连接钱包时不显示余额。
7. TokenSelector 接收 wallet/account 信息，并在打开后读取余额。
8. 搜索地址未命中时显示导入候选行。
9. 导入成功后直接加入自定义 token 并刷新列表。

**Verification:**

```bash
npm run test:unit -- src/tests/token-selector.test.tsx src/tests/i18n.test.ts
```

**Commit:**

```bash
git add src/ui/TokenSelector.tsx src/ui/SwapPage.tsx src/tokens/token-selector-model.ts src/styles/index.css src/i18n src/tests/token-selector.test.tsx src/tests/i18n.test.ts
git commit -m "feat: upgrade token selector list experience"
```

---

## Task 6: ManageTokensDialog Upgrade

**Files:**
- Modify: `src/ui/ManageTokensDialog.tsx`
- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/custom-tokens.test.ts`
- Test: `src/tests/token-selector.test.tsx`

**Steps:**

1. 管理列表地址改成 compact address。
2. 地址右侧增加 copy button。
3. 标题层增加“全部移除”按钮。
4. `SwapPage` 增加 `clearCustomTokens(chainId)` 调用。
5. 单个移除和全部移除后刷新 tokens。

**Verification:**

```bash
npm run test:unit -- src/tests/custom-tokens.test.ts src/tests/token-selector.test.tsx
```

**Commit:**

```bash
git add src/ui/ManageTokensDialog.tsx src/ui/SwapPage.tsx src/styles/index.css src/tests/custom-tokens.test.ts src/tests/token-selector.test.tsx
git commit -m "feat: improve custom token management dialog"
```

---

## Task 7: E2E And Final Validation

**Files:**
- Modify: `e2e/token-selector.spec.ts`
- Modify: `e2e/custom-token.spec.ts`
- Modify: `docs/performance-budget.md`
- Modify: `docs/v1-validation-report.md`

**E2E Coverage:**

- 常用代币显示为 chip，只有头像和 symbol。
- 标题层管理齿轮可打开管理页。
- 搜索未知地址显示导入候选行和导入按钮。
- 全部代币行显示 compact address 和复制按钮。
- 连接钱包 mock 下余额显示，并按余额排序。
- 未连接钱包时不显示余额列。
- 管理页可复制地址。
- 管理页可全部移除。

**Verification:**

```bash
npm run check
npm run test:e2e
```

**Commit:**

```bash
git add e2e docs
git commit -m "test: cover token selector list upgrade"
```

---

## 验收标准

- “热门代币”已改为“常用代币”。
- 常用代币只显示头像和 symbol。
- 选择代币标题层有管理齿轮按钮。
- 底部不再有“导入代币 / 管理代币”按钮。
- 搜索地址时可以在搜索结果内直接导入 token。
- 全部代币行不显示币全名。
- 全部代币行显示 compact address + copy button。
- 连接钱包时显示余额，未连接钱包时不显示余额。
- 排序严格符合：余额降序 -> 自定义最新优先 -> 后端接口原顺序。
- 管理代币页地址省略并可复制。
- 管理代币页标题层有全部移除功能。
- `npm run check` 和 `npm run test:e2e` 通过。

---

## 风险和处理

| 风险 | 处理 |
|---|---|
| 大量 token 余额读取慢 | 只在打开弹层且钱包连接时读取；并发限制 4；缓存 30s |
| RPC 失败导致列表卡住 | 单 token 失败记 0，列表仍可用 |
| 地址复制在非安全上下文失败 | 捕获错误并显示短暂失败态，不阻塞选择 |
| 搜索地址解析慢 | debounce 300ms，显示 loading 候选行 |
| 老自定义 token 没有导入时间 | 用 localStorage 数组顺序推断，越靠后越新 |

