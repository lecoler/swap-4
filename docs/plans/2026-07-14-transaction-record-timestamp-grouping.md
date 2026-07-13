# Transaction Record Timestamp Grouping Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将当前分页内相同时间戳的交易金额合并为一个表格行，并按接口完整展开序列倒序显示为 `−B、+B、−A、+A`。

**Architecture:** 在 `src/shared/transaction-records/model.ts` 的纯模型边界完成精确时间戳分组、完整倒序和稳定 key 生成，页面只渲染分组后的行与金额列表。金额列表通过 flex wrap 在项间换行，每个 `符号数量 币符` 项保持不可拆分；接口客户端、Shell、分页和异步状态机不变。

**Tech Stack:** Preact 10、TypeScript 5.9、Vitest 4、Testing Library、原生 CSS、现有 transaction-records shared feature。

---

## 执行约束

- 实施前阅读并遵守 `docs/superpowers/specs/2026-07-14-transaction-record-timestamp-grouping-design.md`。
- 应用 @test-driven-development：每项生产代码修改前必须先运行对应失败测试。
- 页面样式应用 @frontend-design，但只能延续现有交易记录页面视觉与主题 token，不新增依赖或私有主题系统。
- 接口 host、path、query、响应结构、`type=all`、`pageSize=10` 不得改变。
- 不跨分页合并，不去重，不改变钱包、请求 abort、stale response、错误重试或分页夹取逻辑。
- 所有 Git 暂存使用精确文件列表，禁止 `git add .`。

### Task 1: 将纯模型改为时间戳分组视图

**Files:**
- Modify: `src/shared/transaction-records/types.ts`
- Modify: `src/shared/transaction-records/model.ts`
- Modify: `tests/unit/transaction-records-model.test.ts`

**Step 1: 写失败的模型测试**

把现有“两行展开”测试改为分组测试，并增加非连续相同时间戳、重复 hash 与完整倒序场景。测试数据应至少为：

```ts
const records = [
  {
    hash: '0xrepeat',
    time: '2026-07-13 12:00:00',
    outSymbol: 'AAA',
    outQuantity: '0.1',
    inSymbol: 'USDT',
    inQuantity: '0.001',
  },
  {
    hash: '0xother',
    time: '2026-07-13 12:01:00',
    outSymbol: 'CCC',
    outQuantity: '3',
    inSymbol: 'BNB',
    inQuantity: '2',
  },
  {
    hash: '0xrepeat',
    time: '2026-07-13 12:00:00',
    outSymbol: 'BBB',
    outQuantity: '0.2',
    inSymbol: 'USDT',
    inQuantity: '0.002',
  },
] satisfies RemoteTransactionRecord[];
```

期望两个分组，第一组 `dateTime` 为 `12:00:00`，金额顺序严格为：

```ts
[
  { symbol: 'USDT', amount: '0.002', direction: 'out' },
  { symbol: 'BBB', amount: '0.2', direction: 'in' },
  { symbol: 'USDT', amount: '0.001', direction: 'out' },
  { symbol: 'AAA', amount: '0.1', direction: 'in' },
]
```

第二组保持首次出现顺序，单笔金额为 `−输入、+输出`。断言所有金额项 `id` 唯一，重复 hash 不丢项。

**Step 2: 运行测试确认 RED**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-model.test.ts
```

Expected: FAIL，旧模型仍返回每个金额一个扁平行，不存在 `amounts` 分组。

**Step 3: 修改视图类型**

在 `types.ts` 中新增金额项类型，并把行视图改为分组结构：

```ts
export interface TransactionRecordAmountView {
  id: string;
  symbol: string;
  amount: string;
  direction: TransactionRecordDirection;
}

export interface TransactionRecordRowView {
  id: string;
  dateTime: string;
  amounts: TransactionRecordAmountView[];
}
```

**Step 4: 实现最小分组算法**

在 `toTransactionRecordRows` 中使用保持插入顺序的 `Map<string, TransactionRecordRowView>`：

```ts
export function toTransactionRecordRows(
  records: readonly RemoteTransactionRecord[],
): TransactionRecordRowView[] {
  const groups = new Map<string, TransactionRecordRowView>();

  records.forEach((record, index) => {
    let group = groups.get(record.time);
    if (!group) {
      group = {
        id: `${index}:${record.time}`,
        dateTime: record.time,
        amounts: [],
      };
      groups.set(record.time, group);
    }

    group.amounts.unshift(
      {
        id: `${record.hash}:out:${index}`,
        symbol: record.inSymbol,
        amount: record.inQuantity,
        direction: 'out',
      },
      {
        id: `${record.hash}:in:${index}`,
        symbol: record.outSymbol,
        amount: record.outQuantity,
        direction: 'in',
      },
    );
  });

  return [...groups.values()];
}
```

`unshift(−输入, +输出)` 保证处理接口记录 `A` 后为 `−A、+A`，继续处理 `B` 后为 `−B、+B、−A、+A`。

**Step 5: 运行模型测试确认 GREEN**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-model.test.ts
```

Expected: 模型测试全部 PASS。此时页面仍读取旧行字段，因此类型迁移尚未形成可独立编译的原子状态。

**Step 6: 保持模型改动未提交并继续原子迁移**

不要在 TypeScript 仍因页面读取旧字段而失败时提交。立即继续 Task 2，在同一个原子提交中完成模型类型和页面消费方迁移。

### Task 2: 渲染不可拆分、可换行的金额列表

**Files:**
- Modify: `src/shared/transaction-records/TransactionRecordsPage.tsx`
- Modify: `src/styles/components.css`
- Modify: `tests/unit/transaction-records-page.test.tsx`
- Modify: `tests/unit/transaction-records-styles.test.ts`

**Step 1: 写失败的页面测试**

把成功态 fixture 扩充为同时间戳的两笔记录，并断言：

```ts
const table = screen.getByRole('table', { name: 'Transaction records' });
expect(within(table).getAllByRole('row')).toHaveLength(2); // 表头 + 一个时间戳组

const amountList = within(table).getByRole('list', { name: 'Amounts' });
expect(within(amountList).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
  '−0.002 USDT',
  '+0.2 BBB',
  '−0.001 USDT',
  '+0.1 AAA',
]);
```

如不新增可见/i18n 文案，列表 `aria-label` 使用已有 `Amount` 翻译，测试相应断言 `Amount`；不要为测试添加生产专用属性。

同步修改现有单笔 fixture 断言：一笔交易只占一个表格行，顺序为 `−0.01 WBNB、+154K DOG`，符号与数量之间无空格。将加载骨架断言从 20 行改为 10 行。

**Step 2: 写失败的样式源测试**

在 `transaction-records-styles.test.ts` 中断言：

```ts
expect(css).toMatch(/\.transaction-records-amount-list\s*\{[^}]*display:\s*flex/i);
expect(css).toMatch(/\.transaction-records-amount-list\s*\{[^}]*flex-wrap:\s*wrap/i);
expect(css).toMatch(/\.transaction-records-amount\s*\{[^}]*white-space:\s*nowrap/i);
expect(css).not.toMatch(/\.transaction-records-amount\s*\{[^}]*text-overflow:\s*ellipsis/i);
```

**Step 3: 运行页面和样式测试确认 RED**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-page.test.tsx tests/unit/transaction-records-styles.test.ts
```

Expected: FAIL，页面仍逐金额渲染 `<tr>`、符号后有空格、金额不可换行且使用省略号。

**Step 4: 实现语义化金额列表**

在 `RecordsPanel` 中把旧的单金额 `<tr>` 改为：

```tsx
{rows.map((row) => (
  <tr key={row.id}>
    <td>{row.dateTime}</td>
    <td>
      <ul class="transaction-records-amount-list" aria-label={t('Amount')}>
        {row.amounts.map((amount) => {
          const sign = amount.direction === 'in' ? '+' : '−';
          return (
            <li class="transaction-records-amount-item" key={amount.id}>
              <span class={`transaction-records-amount transaction-records-amount-${amount.direction}`}>
                {sign}{formatRecordAmount(amount.amount)} {amount.symbol}
              </span>
            </li>
          );
        })}
      </ul>
    </td>
  </tr>
))}
```

把加载骨架数量改为 `TRANSACTION_RECORDS_PAGE_SIZE`，优先从 `client.ts` 导入现有常量，禁止复制魔法数字。

**Step 5: 实现金额项间换行样式**

替换旧 `.transaction-records-amount` 截断规则：

```css
.transaction-records-amount-list {
  align-items: baseline;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  list-style: none;
  margin: 0;
  min-width: 0;
  padding: 0;
}

.transaction-records-amount-item {
  min-width: 0;
}

.transaction-records-amount {
  display: inline-block;
  white-space: nowrap;
}
```

移动端允许缩小横向 gap，但不得改为金额项内部换行，不得恢复 ellipsis。检查 `.transaction-records-table td` 的 `overflow: hidden` 不会裁掉正常金额列表；如实测存在裁切，只移除金额列必要的 overflow，不改全局表格布局。

**Step 6: 运行目标测试确认 GREEN**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-model.test.ts tests/unit/transaction-records-page.test.tsx tests/unit/transaction-records-styles.test.ts
pnpm exec tsc --noEmit
```

Expected: 所有目标测试与 TypeScript PASS，无 act 或未处理 Promise 警告。

**Step 7: 提交页面和样式改动**

```powershell
git add -- src/shared/transaction-records/types.ts src/shared/transaction-records/model.ts src/shared/transaction-records/TransactionRecordsPage.tsx src/styles/components.css tests/unit/transaction-records-model.test.ts tests/unit/transaction-records-page.test.tsx tests/unit/transaction-records-styles.test.ts
git diff --cached --check
git commit -m "feat(records): group amounts by timestamp"
```

### Task 3: 文档、全量验证与 Control Chrome 验收

**Files:**
- Modify: `docs/superpowers/specs/2026-07-14-transaction-record-timestamp-grouping-design.md`
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/README.md`
- Modify if measured output changed: `docs/performance-budget.md`

**Step 1: 运行交易记录专项测试**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-client.test.ts tests/unit/transaction-records-model.test.ts tests/unit/transaction-records-page.test.tsx tests/unit/transaction-records-styles.test.ts tests/unit/app-shell.test.tsx tests/unit/solana-shell.test.tsx tests/unit/router.test.ts
```

Expected: PASS；分组行为、页面状态机和双生态接入无回归。

**Step 2: 运行全量项目门槛**

Run:

```powershell
pnpm run check
```

Expected: 190 个或更多测试文件全部 PASS；i18n、TypeScript、Vite build、生产日志与首屏 runtime 边界 PASS。

记录 fresh build 中 `TransactionRecordsPage-*.js` 的 min/gzip 体积。若与 `docs/performance-budget.md` 当前值不同，同步真实测量结果；不得估算。

**Step 3: 使用 Control Chrome 做只读浏览器验收**

应用 @chrome:control-chrome，启动：

```powershell
pnpm dev --host 0.0.0.0 --port 4173
```

验收真实或可用测试钱包的 `/transactions`：

- 同时间戳只出现一个日期行；
- 接口顺序 `A、B` 显示为 `−B、+B、−A、+A`；
- 文本严格为 `−0.002 USDT`，符号和数量之间无空格；
- 1440×900 与 390×844 均只在金额项之间换行，单项不拆分；
- 金额数量增多时行高自然增长，不出现省略号或横向页面滚动；
- 浅色/深色方向色可读；
- 不签名、不授权、不发送交易。

若真实接口当前数据没有三项以上同时间戳金额，只对真实数据验证现有两项合并；任意数量和换行边界由自动化/样式测试证明，文档中明确区分。

**Step 4: 更新交付文档**

- 将增量设计状态改为“已完成实施与验收”，链接本计划。
- `project-status.md` 记录同时间戳分组、完整倒序与不可拆分换行。
- `frontend-reuse-guide.md` 说明 `toTransactionRecordRows` 输出时间戳分组和有序 `amounts`。
- `plans/README.md` 登记本计划为已执行完成并记录验证命令。
- 仅使用 fresh build 更新 `performance-budget.md` 的 records chunk 当前值。

**Step 5: 文档与最终 diff 自检**

Run:

```powershell
rg -n "T[B]D|T[O]DO|待[定]|填[写]" docs/superpowers/specs/2026-07-14-transaction-record-timestamp-grouping-design.md docs/plans/2026-07-14-transaction-record-timestamp-grouping.md
git diff --check
git status --short
```

Expected: 无占位文本；仅存在本增量需求相关修改。

**Step 6: 提交文档**

```powershell
git add -- docs/superpowers/specs/2026-07-14-transaction-record-timestamp-grouping-design.md docs/project-status.md docs/frontend-reuse-guide.md docs/plans/README.md
if (git diff --name-only | Select-String -SimpleMatch 'docs/performance-budget.md') { git add -- docs/performance-budget.md }
git diff --cached --check
git commit -m "docs: document timestamp-grouped records"
```

**Step 7: 最终验证**

Run:

```powershell
pnpm run check
git status --short
git log --oneline --decorate -8
```

Expected: 全量门槛 PASS；工作树干净；模型、页面和文档提交分层清晰。
