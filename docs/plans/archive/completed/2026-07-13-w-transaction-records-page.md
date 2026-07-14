# Transaction Records Page Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

实施时同时应用 @test-driven-development；宣称完成前应用 @verification-before-completion；浏览器验收应用 @chrome:control-chrome。

**Goal:** 用旧 MuskSwap 不变的积分与交易记录接口替换当前 `/transactions` 占位页，为 EVM 和 Solana 当前连接钱包提供共享、类型安全、响应式的真实交易记录页面。

**Architecture:** 在 `src/shared/transaction-records` 建立无生态 SDK 依赖的类型、API 客户端、纯模型和 Preact 页面，保留 `src/shared/pages/TransactionRecordsPage.tsx` 作为稳定懒加载入口。EVM/Solana Shell 只传 `chainId`、当前钱包地址和连接回调；统计与列表独立请求，账户、链、分页变化通过 `AbortController` 和 effect 生命周期隔离竞态。

**Tech Stack:** Preact 10、TypeScript 5.9、Vite 7、Vitest 4、Testing Library、原生 Fetch/AbortController、现有 shared Button/CSS primitives/i18n。

---

## 执行约束

- 先阅读并遵守 `docs/superpowers/specs/2026-07-13-transaction-records-page-design.md`，它是本计划的唯一功能设计依据。
- 旧项目仅作为接口和历史行为参考：`D:\items\.tmp\musk-swap3.0\apps\web\src\views\Record\`。
- 接口 host、path、参数名、响应层级、`type=all` 和 `pageSize=10` 不得改变。
- 保留 `/transactions`；不增加 `/record` 别名，不恢复地址搜索、日期筛选、总买入/总卖出、hash 或序号列。
- 不新增依赖，不引入 React Query/styled-components，不修改交易、签名、报价、Handler 或合约。
- shared feature 不得 import EVM/Solana SDK；两个生态只适配钱包上下文。
- `.superpowers/` 和根目录现有中文 SVG 属于未跟踪输入/临时文件，不得删除、移动、暂存或提交。
- 每项功能必须先写失败测试、确认失败原因，再写最小实现、跑目标测试并独立提交。
- 所有 `git add` 使用精确文件列表；禁止 `git add .`。

## 计划总览

1. 创建隔离 worktree 并验证基线。
2. 以 TDD 实现严格类型和不变接口客户端。
3. 以 TDD 实现两行映射、分页和确定性数字格式化。
4. 以 TDD 实现共享页面的连接、加载、成功、空、失败、重试和分页状态。
5. 接入 EVM/Solana 钱包 props，并保持 `/transactions` 懒加载边界。
6. 落地已确认的 PC/移动端样式、主题、i18n 和可访问性。
7. 完成全量自动化、Control Chrome 只读验收、文档维护和收尾提交。

### Task 1: 创建隔离 worktree 并验证基线

**Files:**
- Inspect only: `docs/superpowers/specs/2026-07-13-transaction-records-page-design.md`
- Inspect only: `package.json`
- Inspect only: `.gitignore`

**Step 1: 核对主工作区状态**

Run:

```powershell
git branch --show-current
git status --short
git log -5 --oneline
```

Expected: 当前分支包含设计提交 `8cd368a` 和本计划提交；状态只允许出现用户已有的 `.superpowers/` 与五个中文 SVG 未跟踪项。若出现其他修改，先判定归属，不覆盖、不暂存。

**Step 2: 创建专用 worktree 和功能分支**

Run:

```powershell
git worktree add .worktrees/transaction-records-page -b feat/transaction-records-page
Set-Location .worktrees/transaction-records-page
```

Expected: 新 worktree 位于 `D:\items\swap-4\.worktrees\transaction-records-page`，分支为 `feat/transaction-records-page`，`git status --short` 为空。

**Step 3: 安装锁定依赖并验证基线**

Run:

```powershell
pnpm install --frozen-lockfile
pnpm run check
```

Expected: 依赖锁文件不变，现有单元测试、i18n、构建、生产日志和首屏 runtime 边界全部 PASS。若失败，记录完整命令和首个既有失败，停止实现，不顺手修改无关代码。

### Task 2: 实现严格类型与旧接口客户端

**Files:**
- Create: `src/shared/transaction-records/types.ts`
- Create: `src/shared/transaction-records/client.ts`
- Create: `tests/unit/transaction-records-client.test.ts`

**Step 1: 写接口客户端失败测试**

创建 `tests/unit/transaction-records-client.test.ts`，至少覆盖以下主路径：

```ts
import { describe, expect, it, vi } from 'vitest';
import { createTransactionRecordsClient, TRANSACTION_RECORDS_PAGE_SIZE } from '../../src/shared/transaction-records/client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('transaction records client', () => {
  it('keeps the legacy statistics endpoint and all-history parameters', async () => {
    const fetcher = vi.fn(async () => jsonResponse({
      code: 200,
      data: { ranking: { quantity: '16435.3161', rank: 149723 } },
    })) as unknown as typeof fetch;
    const client = createTransactionRecordsClient({ fetcher });

    await expect(client.getStatistics({
      chainId: 56,
      address: '0x1111111111111111111111111111111111111111',
    })).resolves.toEqual({ quantity: '16435.3161', rank: '149723' });

    const url = new URL(String(vi.mocked(fetcher).mock.calls[0]?.[0]));
    expect(url.origin).toBe('https://swapdata.muskcloud.club');
    expect(url.pathname).toBe('/swap/getAddressStatistics');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      chainId: '56',
      address: '0x1111111111111111111111111111111111111111',
      type: 'all',
    });
  });

  it('keeps the legacy list endpoint and page size', async () => {
    const fetcher = vi.fn(async () => jsonResponse({
      code: 200,
      total: 11,
      rows: [{
        hash: '0xabc',
        time: '2026-07-08 10:54:29',
        outSymbol: 'DOG',
        outQuantity: '154000',
        inSymbol: 'WBNB',
        inQuantity: '0.01',
      }],
    })) as unknown as typeof fetch;
    const client = createTransactionRecordsClient({ fetcher });

    const result = await client.getPage({ chainId: -1, address: 'SolanaAddress', page: 2 });
    expect(result.total).toBe(11);
    expect(result.rows).toHaveLength(1);
    const url = new URL(String(vi.mocked(fetcher).mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/swap/getAddressSwapData');
    expect(url.searchParams.get('type')).toBe('all');
    expect(url.searchParams.get('pageNum')).toBe('2');
    expect(url.searchParams.get('pageSize')).toBe(String(TRANSACTION_RECORDS_PAGE_SIZE));
  });
});
```

再补充测试：

- `AbortSignal` 原样传给 fetch；
- 地址中的特殊字符由 `URLSearchParams` 编码；
- HTTP 非 2xx、非法 JSON、`code !== 200`、缺少 `data.ranking`、非法 `total`、`rows` 非数组、任一 row 缺少字段均 reject；
- quantity/rank/amount 接受远端原结构中的 string 或有限 number，并归一化为 string；
- 不接受 `NaN`、`Infinity`、空 symbol/hash/time。

**Step 2: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-client.test.ts
```

Expected: FAIL，提示 `src/shared/transaction-records/client` 不存在。

**Step 3: 定义远端与页面边界类型**

创建 `src/shared/transaction-records/types.ts`：

```ts
export interface TransactionRecordStatistics {
  quantity: string;
  rank: string;
}

export interface RemoteTransactionRecord {
  hash: string;
  time: string;
  outSymbol: string;
  outQuantity: string;
  inSymbol: string;
  inQuantity: string;
}

export interface TransactionRecordPageResult {
  total: number;
  rows: RemoteTransactionRecord[];
}

export interface TransactionRecordRequest {
  chainId: number;
  address: string;
  signal?: AbortSignal;
}

export interface TransactionRecordPageRequest extends TransactionRecordRequest {
  page: number;
}

export interface TransactionRecordsClient {
  getStatistics(input: TransactionRecordRequest): Promise<TransactionRecordStatistics>;
  getPage(input: TransactionRecordPageRequest): Promise<TransactionRecordPageResult>;
}

export type TransactionRecordDirection = 'in' | 'out';

export interface TransactionRecordRowView {
  id: string;
  dateTime: string;
  symbol: string;
  amount: string;
  direction: TransactionRecordDirection;
}
```

**Step 4: 实现严格客户端**

创建 `src/shared/transaction-records/client.ts`，实现以下完整边界，不使用 `any`：

```ts
import type {
  RemoteTransactionRecord,
  TransactionRecordPageResult,
  TransactionRecordStatistics,
  TransactionRecordsClient,
} from './types';

const DEFAULT_API_BASE_URL = 'https://swapdata.muskcloud.club';
const RECORD_PERIOD = 'all';
export const TRANSACTION_RECORDS_PAGE_SIZE = 10;

interface ClientOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
}

function objectValue(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value as Record<string, unknown>;
}

function textValue(value: unknown, label: string): string {
  if (typeof value === 'string' && value.trim()) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new Error(`Invalid ${label}`);
}

function nonNegativeNumber(value: unknown, label: string): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`Invalid ${label}`);
  return number;
}

async function readEnvelope(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) throw new Error(`Transaction records request failed: ${response.status}`);
  const body = objectValue(await response.json().catch(() => undefined), 'transaction records response');
  if (body.code !== 200) throw new Error('Transaction records service rejected the request');
  return body;
}

function requestUrl(baseUrl: string, path: string, params: Record<string, string>): URL {
  const url = new URL(path, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  return url;
}

function parseRow(value: unknown, index: number): RemoteTransactionRecord {
  const row = objectValue(value, `transaction row ${index}`);
  return {
    hash: textValue(row.hash, 'transaction hash'),
    time: textValue(row.time, 'transaction time'),
    outSymbol: textValue(row.outSymbol, 'output symbol'),
    outQuantity: textValue(row.outQuantity, 'output quantity'),
    inSymbol: textValue(row.inSymbol, 'input symbol'),
    inQuantity: textValue(row.inQuantity, 'input quantity'),
  };
}

export function createTransactionRecordsClient(options: ClientOptions = {}): TransactionRecordsClient {
  const baseUrl = options.baseUrl ?? DEFAULT_API_BASE_URL;
  const fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));

  return {
    async getStatistics(input): Promise<TransactionRecordStatistics> {
      const url = requestUrl(baseUrl, '/swap/getAddressStatistics', {
        chainId: String(input.chainId), address: input.address, type: RECORD_PERIOD,
      });
      const body = await readEnvelope(await fetcher(url, { method: 'GET', signal: input.signal }));
      const data = objectValue(body.data, 'statistics data');
      const ranking = objectValue(data.ranking, 'statistics ranking');
      return {
        quantity: textValue(ranking.quantity, 'ranking quantity'),
        rank: textValue(ranking.rank, 'ranking rank'),
      };
    },

    async getPage(input): Promise<TransactionRecordPageResult> {
      const url = requestUrl(baseUrl, '/swap/getAddressSwapData', {
        chainId: String(input.chainId),
        address: input.address,
        type: RECORD_PERIOD,
        pageNum: String(input.page),
        pageSize: String(TRANSACTION_RECORDS_PAGE_SIZE),
      });
      const body = await readEnvelope(await fetcher(url, { method: 'GET', signal: input.signal }));
      if (!Array.isArray(body.rows)) throw new Error('Invalid transaction rows');
      return {
        total: nonNegativeNumber(body.total, 'transaction total'),
        rows: body.rows.map(parseRow),
      };
    },
  };
}

let defaultClient: TransactionRecordsClient | undefined;

export function getDefaultTransactionRecordsClient(): TransactionRecordsClient {
  defaultClient ??= createTransactionRecordsClient();
  return defaultClient;
}
```

如果失败测试证明旧接口会返回 `total` 缺失但 `rows=[]`，只能在测试记录真实响应证据后把缺失 total 归一为 0；不要未经证据恢复旧代码的 `total ?? 10`。

**Step 5: 运行目标测试**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-client.test.ts
```

Expected: PASS。

**Step 6: 提交客户端垂直切片**

Run:

```powershell
git add -- src/shared/transaction-records/types.ts src/shared/transaction-records/client.ts tests/unit/transaction-records-client.test.ts
git diff --cached --check
git commit -m "feat(records): add legacy records API client"
```

### Task 3: 实现展示模型、分页与数字格式化

**Files:**
- Create: `src/shared/transaction-records/model.ts`
- Create: `tests/unit/transaction-records-model.test.ts`

**Step 1: 写纯模型失败测试**

创建 `tests/unit/transaction-records-model.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import {
  formatRecordAmount,
  formatRecordPoints,
  formatRecordRank,
  maxTransactionRecordPage,
  toTransactionRecordRows,
} from '../../src/shared/transaction-records/model';

describe('transaction records model', () => {
  it('expands each remote swap into output-plus and input-minus rows', () => {
    expect(toTransactionRecordRows([{
      hash: '0xabc',
      time: '2026-07-08 10:54:29',
      outSymbol: 'DOG',
      outQuantity: '154000',
      inSymbol: 'WBNB',
      inQuantity: '0.01',
    }])).toEqual([
      { id: '0xabc:in:0', dateTime: '2026-07-08 10:54:29', symbol: 'DOG', amount: '154000', direction: 'in' },
      { id: '0xabc:out:0', dateTime: '2026-07-08 10:54:29', symbol: 'WBNB', amount: '0.01', direction: 'out' },
    ]);
  });

  it('formats compact amounts and stable metrics without scientific notation', () => {
    expect(formatRecordAmount('154000')).toBe('154K');
    expect(formatRecordAmount('1500000')).toBe('1.5M');
    expect(formatRecordAmount('1200000000')).toBe('1.2B');
    expect(formatRecordAmount('0.12345678')).toBe('0.123457');
    expect(formatRecordPoints('16435.316100')).toBe('16435.3161');
    expect(formatRecordRank('149723.9')).toBe('149723');
    expect(formatRecordAmount('invalid')).toBe('--');
  });

  it('calculates at least one page from a fixed page size', () => {
    expect(maxTransactionRecordPage(0)).toBe(1);
    expect(maxTransactionRecordPage(10)).toBe(1);
    expect(maxTransactionRecordPage(11)).toBe(2);
  });
});
```

再补充重复 hash 通过索引保持唯一 key、负值取绝对数量、防止双符号、零和极小值不输出科学计数法的测试。

**Step 2: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-model.test.ts
```

Expected: FAIL，提示 model 模块不存在。

**Step 3: 实现纯模型**

创建 `src/shared/transaction-records/model.ts`：

```ts
import { TRANSACTION_RECORDS_PAGE_SIZE } from './client';
import type { RemoteTransactionRecord, TransactionRecordRowView } from './types';

function trimFixed(value: string): string {
  return value.replace(/\.?0+$/, '');
}

function finiteAbsolute(value: string): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) ? Math.abs(number) : undefined;
}

function fixedPlain(value: number, precision = 6): string {
  return trimFixed(value.toFixed(precision)) || '0';
}

export function formatRecordAmount(value: string): string {
  const number = finiteAbsolute(value);
  if (number === undefined) return '--';
  const compact = [
    { threshold: 1_000_000_000, divisor: 1_000_000_000, suffix: 'B' },
    { threshold: 1_000_000, divisor: 1_000_000, suffix: 'M' },
    { threshold: 1_000, divisor: 1_000, suffix: 'K' },
  ].find((item) => number >= item.threshold);
  return compact ? `${fixedPlain(number / compact.divisor)}${compact.suffix}` : fixedPlain(number);
}

export function formatRecordPoints(value: string): string {
  const number = finiteAbsolute(value);
  return number === undefined ? '--' : fixedPlain(number);
}

export function formatRecordRank(value: string): string {
  const number = finiteAbsolute(value);
  return number === undefined ? '--' : String(Math.trunc(number));
}

export function maxTransactionRecordPage(total: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / TRANSACTION_RECORDS_PAGE_SIZE));
}

export function toTransactionRecordRows(records: RemoteTransactionRecord[]): TransactionRecordRowView[] {
  return records.flatMap((record, index) => [
    {
      id: `${record.hash}:in:${index}`,
      dateTime: record.time,
      symbol: record.outSymbol,
      amount: record.outQuantity,
      direction: 'in' as const,
    },
    {
      id: `${record.hash}:out:${index}`,
      dateTime: record.time,
      symbol: record.inSymbol,
      amount: record.inQuantity,
      direction: 'out' as const,
    },
  ]);
}
```

**Step 4: 运行目标测试**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-model.test.ts
```

Expected: PASS。

**Step 5: 提交纯模型**

Run:

```powershell
git add -- src/shared/transaction-records/model.ts tests/unit/transaction-records-model.test.ts
git diff --cached --check
git commit -m "feat(records): map and format record data"
```

### Task 4: 实现共享交易记录页面状态机

**Files:**
- Create: `src/shared/transaction-records/TransactionRecordsPage.tsx`
- Modify: `src/shared/pages/TransactionRecordsPage.tsx`
- Create: `tests/unit/transaction-records-page.test.tsx`

**Step 1: 写页面失败测试**

使用注入的 `TransactionRecordsClient`，不要 mock 全局网络。测试基架：

```tsx
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { TransactionRecordsPage } from '../../src/shared/transaction-records/TransactionRecordsPage';
import type { TransactionRecordsClient } from '../../src/shared/transaction-records/types';

function clientFixture(overrides: Partial<TransactionRecordsClient> = {}): TransactionRecordsClient {
  return {
    getStatistics: vi.fn(async () => ({ quantity: '16435.3161', rank: '149723' })),
    getPage: vi.fn(async () => ({
      total: 11,
      rows: [{
        hash: '0xabc', time: '2026-07-08 10:54:29',
        outSymbol: 'DOG', outQuantity: '154000',
        inSymbol: 'WBNB', inQuantity: '0.01',
      }],
    })),
    ...overrides,
  };
}

describe('TransactionRecordsPage', () => {
  it('does not request data until a wallet is connected', () => {
    const client = clientFixture();
    const onConnectWallet = vi.fn();
    render(<TransactionRecordsPage chainId={56} onConnectWallet={onConnectWallet} client={client} />);
    expect(client.getStatistics).not.toHaveBeenCalled();
    expect(client.getPage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Connect Wallet|连接钱包/ }));
    expect(onConnectWallet).toHaveBeenCalledTimes(1);
  });

  it('renders statistics and two display rows per swap', async () => {
    render(<TransactionRecordsPage
      chainId={56}
      walletAddress="0x1111111111111111111111111111111111111111"
      onConnectWallet={vi.fn()}
      client={clientFixture()}
    />);
    expect(await screen.findByText('16435.3161')).toBeTruthy();
    const table = screen.getByRole('table', { name: /Transaction records|交易记录/ });
    expect(within(table).getByText('+ 154K DOG')).toBeTruthy();
    expect(within(table).getByText('− 0.01 WBNB')).toBeTruthy();
  });
});
```

必须再覆盖：

- 概览和列表初始并行请求；
- 统计失败不抹掉列表，列表失败不抹掉统计，各自重试只重发对应请求；
- 空 rows 显示空状态和 `1 / 1`；
- 下一页只调用 `getPage(page=2)`，不重调统计；边界和 loading 禁用按钮；
- rerender 新 `chainId` 或 `walletAddress` 后组件通过 key/内部边界重置到第 1 页；
- 旧 promise 后完成时不覆盖新钱包数据；卸载时 signal 被 abort；
- table、heading/region、loading status、按钮 aria-label 和方向符号存在。

**Step 2: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-page.test.tsx
```

Expected: FAIL，提示 shared feature 页面不存在或 props 不匹配。

**Step 3: 实现页面入口和异步状态**

`src/shared/transaction-records/TransactionRecordsPage.tsx` 使用以下结构；实现时保留完整状态分支，不把请求塞回 Shell：

```tsx
import { useEffect, useState } from 'preact/hooks';
import { Button } from '../components/Button';
import { t } from '../i18n';
import { getDefaultTransactionRecordsClient } from './client';
import { formatRecordAmount, formatRecordPoints, formatRecordRank, maxTransactionRecordPage, toTransactionRecordRows } from './model';
import type { TransactionRecordPageResult, TransactionRecordStatistics, TransactionRecordsClient } from './types';

type LoadStatus = 'loading' | 'success' | 'error';
interface LoadState<T> { status: LoadStatus; data?: T }

export interface TransactionRecordsPageProps {
  chainId: number;
  walletAddress?: string;
  onConnectWallet: () => void;
  client?: TransactionRecordsClient;
}

function ConnectedTransactionRecords(props: Required<Pick<TransactionRecordsPageProps, 'chainId' | 'walletAddress'>> & {
  client: TransactionRecordsClient;
}) {
  const [page, setPage] = useState(1);
  const [statisticsRetry, setStatisticsRetry] = useState(0);
  const [listRetry, setListRetry] = useState(0);
  const [statistics, setStatistics] = useState<LoadState<TransactionRecordStatistics>>({ status: 'loading' });
  const [list, setList] = useState<LoadState<TransactionRecordPageResult>>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setStatistics({ status: 'loading' });
    void props.client.getStatistics({ chainId: props.chainId, address: props.walletAddress, signal: controller.signal })
      .then((data) => { if (active) setStatistics({ status: 'success', data }); })
      .catch(() => { if (active && !controller.signal.aborted) setStatistics({ status: 'error' }); });
    return () => { active = false; controller.abort(); };
  }, [props.chainId, props.walletAddress, props.client, statisticsRetry]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setList({ status: 'loading' });
    void props.client.getPage({ chainId: props.chainId, address: props.walletAddress, page, signal: controller.signal })
      .then((data) => { if (active) setList({ status: 'success', data }); })
      .catch(() => { if (active && !controller.signal.aborted) setList({ status: 'error' }); });
    return () => { active = false; controller.abort(); };
  }, [props.chainId, props.walletAddress, props.client, page, listRetry]);

  const maxPage = list.data ? maxTransactionRecordPage(list.data.total) : 1;
  const rows = list.data ? toTransactionRecordRows(list.data.rows) : [];

  return (
    <>
      <div class="transaction-records-overview w-panel">
        <div class="transaction-records-metric">
          <span>{t('Accumulated points')}</span>
          {statistics.status === 'loading' ? <span class="transaction-records-metric-skeleton" aria-label={t('Loading statistics')} /> : null}
          {statistics.status === 'success' ? <strong>{formatRecordPoints(statistics.data!.quantity)}</strong> : null}
          {statistics.status === 'error' ? <Button size="sm" onClick={() => setStatisticsRetry((value) => value + 1)}>{t('Retry')}</Button> : null}
        </div>
        <div class="transaction-records-metric">
          <span>{t('Current ranking')}</span>
          {statistics.status === 'loading' ? <span class="transaction-records-metric-skeleton" aria-hidden="true" /> : null}
          {statistics.status === 'success' ? <strong>{formatRecordRank(statistics.data!.rank)}</strong> : null}
          {statistics.status === 'error' ? <span class="w-muted">--</span> : null}
        </div>
      </div>

      <p class="transaction-records-tip">{t("The system updates the previous day's points data at 1:30 AM Beijing Time.")}</p>

      <div class="transaction-records-table-panel w-panel">
        <table class="transaction-records-table" aria-label={t('Transaction records')}>
          <thead><tr><th>{t('Date Time')}</th><th>{t('Amount')}</th></tr></thead>
          <tbody>
            {list.status === 'loading' ? Array.from({ length: 6 }, (_, index) => (
              <tr class="transaction-records-skeleton-row" key={index} aria-hidden="true"><td><span /></td><td><span /></td></tr>
            )) : null}
            {list.status === 'error' ? <tr><td colSpan={2}><div class="transaction-records-state" role="status"><p>{t('Failed to load transaction records.')}</p><Button size="sm" onClick={() => setListRetry((value) => value + 1)}>{t('Retry')}</Button></div></td></tr> : null}
            {list.status === 'success' && rows.length === 0 ? <tr><td colSpan={2}><div class="transaction-records-state">{t('No transaction records')}</div></td></tr> : null}
            {list.status === 'success' ? rows.map((row) => (
              <tr key={row.id}>
                <td>{row.dateTime}</td>
                <td class={row.direction === 'in' ? 'transaction-records-amount-in' : 'transaction-records-amount-out'}>
                  {row.direction === 'in' ? '+' : '−'} {formatRecordAmount(row.amount)} {row.symbol}
                </td>
              </tr>
            )) : null}
          </tbody>
        </table>
        <nav class="transaction-records-pagination" aria-label={t('Transaction record pagination')}>
          <Button size="sm" variant="ghost" ariaLabel={t('Previous page')} disabled={page <= 1 || list.status === 'loading'} onClick={() => setPage((value) => Math.max(1, value - 1))}>‹</Button>
          <span>{t('Page {{page}} of {{maxPage}}', { page, maxPage })}</span>
          <Button size="sm" variant="ghost" ariaLabel={t('Next page')} disabled={page >= maxPage || list.status !== 'success'} onClick={() => setPage((value) => Math.min(maxPage, value + 1))}>›</Button>
        </nav>
      </div>
    </>
  );
}

export function TransactionRecordsPage(props: TransactionRecordsPageProps) {
  const client = props.client ?? getDefaultTransactionRecordsClient();
  return (
    <section class="transaction-records-page" role="region" aria-label={t('Transaction records')} data-chain-id={props.chainId}>
      <h1 class="sr-only">{t('Transaction records')}</h1>
      {!props.walletAddress ? (
        <div class="transaction-records-connect-state w-panel">
          <p>{t('Connect your wallet to view points and transaction records.')}</p>
          <Button variant="primary" onClick={props.onConnectWallet}>{t('Connect Wallet')}</Button>
        </div>
      ) : (
        <ConnectedTransactionRecords
          key={`${props.chainId}:${props.walletAddress}`}
          chainId={props.chainId}
          walletAddress={props.walletAddress}
          client={client}
        />
      )}
    </section>
  );
}
```

实施时若 TypeScript 对 `Required<Pick<...>>` 推断不理想，定义显式内部 props；不要使用非空断言扩散到请求边界。列表成功后若 `page > maxPage`，立即 `setPage(maxPage)` 并避免渲染越界页码。

把现有稳定入口改为薄导出：

```ts
export { TransactionRecordsPage } from '../transaction-records/TransactionRecordsPage';
export type { TransactionRecordsPageProps } from '../transaction-records/TransactionRecordsPage';
```

**Step 4: 运行页面与客户端/模型测试**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-client.test.ts tests/unit/transaction-records-model.test.ts tests/unit/transaction-records-page.test.tsx
```

Expected: PASS，且测试输出无未处理 promise、act 或 abort 警告。

**Step 5: 提交页面状态机**

Run:

```powershell
git add -- src/shared/transaction-records/TransactionRecordsPage.tsx src/shared/pages/TransactionRecordsPage.tsx tests/unit/transaction-records-page.test.tsx
git diff --cached --check
git commit -m "feat(records): build shared records page"
```

### Task 5: 接入 EVM 与 Solana 钱包上下文

**Files:**
- Modify: `src/ecosystems/evm/EvmShell.tsx:342-347`
- Modify: `src/ecosystems/solana/SolanaShell.tsx:405-407`
- Modify: `tests/unit/app-shell.test.tsx:73-83`
- Modify: `tests/unit/solana-shell.test.tsx:39-49`

**Step 1: 先把 Shell 测试改为验证完整 props**

在两个 Shell 测试文件顶部 mock shared 懒加载页面，使测试不访问真实网络，并把 props 输出到 DOM：

```tsx
vi.mock('../../src/shared/pages/TransactionRecordsPage', () => ({
  TransactionRecordsPage: (props: { chainId: number; walletAddress?: string; onConnectWallet: () => void }) => (
    <section
      role="region"
      aria-label="records-props"
      data-chain-id={props.chainId}
      data-wallet-address={props.walletAddress ?? ''}
    >
      <button type="button" onClick={props.onConnectWallet}>open-record-wallet</button>
    </section>
  ),
}));
```

EVM 测试必须建立已恢复钱包 `0x1111...1111`，进入 `/transactions` 后断言 chain `56`、完整地址，并点击 `open-record-wallet` 验证钱包弹层打开。Solana 测试先导航到 `/transactions` 验证断开地址为空，再连接 Phantom、重新进入/保持页面，断言完整 Solana address；点击 mock 按钮验证对应钱包弹层。

**Step 2: 运行 Shell 测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/app-shell.test.tsx tests/unit/solana-shell.test.tsx
```

Expected: FAIL，`data-wallet-address` 为空，或 `onConnectWallet` prop 缺失导致按钮调用失败。

**Step 3: 传递 EVM props**

在 `EvmShell.renderRoute()` 的 transactions 分支改为：

```tsx
<TransactionRecordsPage
  chainId={chainId}
  walletAddress={wallet?.account}
  onConnectWallet={openWalletDialog}
/>
```

不得把 provider、WalletState 或钱包 SDK 类型传入 shared 页面。

**Step 4: 传递 Solana props**

在 `SolanaShell` transactions 分支改为：

```tsx
<TransactionRecordsPage
  chainId={SOLANA_CHAIN_ID}
  walletAddress={wallet?.address}
  onConnectWallet={openWallet}
/>
```

保持 `SOLANA_NAV_ROUTES`、`/transactions` 和现有懒加载函数不变。

**Step 5: 运行 Shell 与路由测试**

Run:

```powershell
pnpm vitest run tests/unit/app-shell.test.tsx tests/unit/solana-shell.test.tsx tests/unit/router.test.ts tests/unit/app-header.test.tsx tests/unit/app-header-view.test.tsx
```

Expected: PASS。

**Step 6: 提交生态适配**

Run:

```powershell
git add -- src/ecosystems/evm/EvmShell.tsx src/ecosystems/solana/SolanaShell.tsx tests/unit/app-shell.test.tsx tests/unit/solana-shell.test.tsx
git diff --cached --check
git commit -m "feat(records): connect ecosystem wallets"
```

### Task 6: 落地响应式样式、主题、i18n 与可访问性

**Files:**
- Modify: `src/styles/components.css:1633-1659`
- Modify: `src/styles/components.css:1945-1954`
- Modify: `src/styles/components.css` inside `@media (max-width: 860px)`
- Modify: `src/styles/components.css` inside `@media (max-width: 480px)`
- Modify: `src/shared/i18n/locales/zh-CN-app.ts`
- Modify: `src/shared/i18n/locales/zh-TW-app.ts`
- Modify: `tests/unit/transaction-records-page.test.tsx`
- Modify: `tests/unit/i18n.test.ts`
- Create: `tests/unit/transaction-records-styles.test.ts`

**Step 1: 写 i18n 与响应式样式失败测试**

在 `tests/unit/i18n.test.ts` 增加简中/繁中 key 检查，至少覆盖：

```ts
for (const locale of ['zh-CN', 'zh-TW'] as const) {
  expect(t('Accumulated points', undefined, locale)).not.toBe('Accumulated points');
  expect(t('Current ranking', undefined, locale)).not.toBe('Current ranking');
  expect(t('Connect your wallet to view points and transaction records.', undefined, locale))
    .not.toBe('Connect your wallet to view points and transaction records.');
  expect(t('Failed to load transaction records.', undefined, locale)).not.toBe('Failed to load transaction records.');
  expect(t('Page {{page}} of {{maxPage}}', { page: 1, maxPage: 2 }, locale)).toContain('1');
}
```

创建 `tests/unit/transaction-records-styles.test.ts`，读取 `src/styles/components.css` 并断言：

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');

describe('transaction records responsive styles', () => {
  it('defines the selected desktop and mobile layouts', () => {
    expect(css).toContain('.transaction-records-page');
    expect(css).toMatch(/\.transaction-records-overview\s*\{[\s\S]*grid-template-columns:\s*repeat\(2,/);
    const mobile = css.slice(css.indexOf('@media (max-width: 860px)'));
    expect(mobile).toMatch(/\.transaction-records-overview\s*\{[\s\S]*grid-template-columns:\s*1fr/);
    expect(css).toContain('.transaction-records-amount-in');
    expect(css).toContain('.transaction-records-amount-out');
  });
});
```

**Step 2: 运行测试确认失败**

Run:

```powershell
pnpm vitest run tests/unit/i18n.test.ts tests/unit/transaction-records-styles.test.ts tests/unit/transaction-records-page.test.tsx
```

Expected: FAIL，缺少翻译和 `.transaction-records-*` 响应式样式。

**Step 3: 补齐 app i18n 文案**

向 `zh-CN-app.ts` / `zh-TW-app.ts` 增加同一组英文 key，不创建英文语言包：

| English key | zh-CN | zh-TW |
| --- | --- | --- |
| `Accumulated points` | `累计积分` | `累計積分` |
| `Current ranking` | `当前排名` | `目前排名` |
| `Loading statistics` | `正在加载统计数据` | `正在載入統計資料` |
| `The system updates the previous day's points data at 1:30 AM Beijing Time.` | `系统将在北京时间凌晨 1:30 更新前一天的积分数据。` | `系統將在北京時間凌晨 1:30 更新前一天的積分資料。` |
| `Date Time` | `日期时间` | `日期時間` |
| `Amount` | `金额` | `金額` |
| `Connect your wallet to view points and transaction records.` | `连接钱包后查看积分与交易记录。` | `連接錢包後查看積分與交易記錄。` |
| `No transaction records` | `暂无交易记录` | `暫無交易記錄` |
| `Failed to load transaction records.` | `交易记录加载失败。` | `交易記錄載入失敗。` |
| `Retry` | `重试` | `重試` |
| `Transaction record pagination` | `交易记录分页` | `交易記錄分頁` |
| `Previous page` | `上一页` | `上一頁` |
| `Next page` | `下一页` | `下一頁` |
| `Page {{page}} of {{maxPage}}` | `第 {{page}} 页，共 {{maxPage}} 页` | `第 {{page}} 頁，共 {{maxPage}} 頁` |

若 `Retry` 已存在，复用现有 key，不重复声明。

**Step 4: 替换占位样式为页面样式**

从 token ranking 共用选择器中移除 `.transaction-records-placeholder`，删除旧占位块，增加以下样式结构；具体数值可在 Chrome 验收中小幅微调，但不得改变已确认布局：

```css
.transaction-records-page {
  margin: 0 auto;
  max-width: 1120px;
  padding: 0 0 32px;
}

.transaction-records-overview {
  --w-pad: 22px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.transaction-records-metric {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.transaction-records-metric + .transaction-records-metric {
  border-left: 1px solid var(--line);
  padding-left: 28px;
}

.transaction-records-metric > span:first-child {
  color: var(--muted);
  font-size: 13px;
  font-weight: 720;
}

.transaction-records-metric strong {
  color: var(--accent-strong);
  font-size: clamp(22px, 3vw, 30px);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.transaction-records-tip {
  color: var(--danger);
  font-size: 11px;
  margin: 10px 8px 14px;
}

.transaction-records-table-panel {
  --w-pad: 0;
  overflow: hidden;
}

.transaction-records-table {
  border-collapse: collapse;
  table-layout: fixed;
  width: 100%;
}

.transaction-records-table th,
.transaction-records-table td {
  padding: 14px 22px;
  text-align: left;
}

.transaction-records-table th {
  color: var(--gold);
  font-size: 12px;
  font-weight: 800;
}

.transaction-records-table tbody tr {
  border-top: 1px solid var(--line);
}

.transaction-records-table td {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.transaction-records-amount-in { color: var(--success); font-weight: 720; }
.transaction-records-amount-out { color: var(--danger); font-weight: 720; }

.transaction-records-pagination,
.transaction-records-state,
.transaction-records-connect-state {
  align-items: center;
  display: flex;
  justify-content: center;
}

.transaction-records-pagination {
  border-top: 1px solid var(--line);
  color: var(--muted);
  gap: 12px;
  padding: 12px;
}

.transaction-records-state {
  flex-direction: column;
  gap: 10px;
  min-height: 120px;
}

.transaction-records-connect-state {
  flex-direction: column;
  gap: 16px;
  min-height: 320px;
  text-align: center;
}

.transaction-records-metric-skeleton,
.transaction-records-skeleton-row span {
  animation: tokenRankingPulse 1.4s ease-in-out infinite;
  background: color-mix(in srgb, var(--panel-2) 84%, transparent);
  border-radius: 6px;
  display: block;
}

.transaction-records-metric-skeleton { height: 30px; max-width: 180px; }
.transaction-records-skeleton-row span { height: 14px; width: 72%; }
```

在现有 `@media (max-width: 860px)` 内增加：

```css
.transaction-records-overview { --w-pad: 16px; grid-template-columns: 1fr; }
.transaction-records-metric + .transaction-records-metric {
  border-left: 0;
  border-top: 1px solid var(--line);
  margin-top: 16px;
  padding-left: 0;
  padding-top: 16px;
}
.transaction-records-table th,
.transaction-records-table td { padding: 12px 14px; }
```

在现有 `@media (max-width: 480px)` 内增加：

```css
.transaction-records-page { padding-bottom: calc(20px + env(safe-area-inset-bottom)); }
.transaction-records-table th,
.transaction-records-table td { font-size: 11px; padding: 11px 12px; }
.transaction-records-pagination { gap: 8px; }
```

**Step 5: 运行目标测试与 i18n 检查**

Run:

```powershell
pnpm vitest run tests/unit/i18n.test.ts tests/unit/transaction-records-styles.test.ts tests/unit/transaction-records-page.test.tsx
pnpm run check:i18n
```

Expected: 全部 PASS；i18n 无缺失或冗余 key。

**Step 6: 提交 UI、主题和 i18n**

Run:

```powershell
git add -- src/styles/components.css src/shared/i18n/locales/zh-CN-app.ts src/shared/i18n/locales/zh-TW-app.ts tests/unit/transaction-records-page.test.tsx tests/unit/transaction-records-styles.test.ts tests/unit/i18n.test.ts
git diff --cached --check
git commit -m "feat(records): style responsive records page"
```

### Task 7: 全量验证、浏览器验收与文档收尾

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/superpowers/specs/2026-07-12-token-ranking-navigation-and-records-design.md`
- Modify: `docs/superpowers/specs/2026-07-13-transaction-records-page-design.md`
- Modify only if required by measured boundary: `docs/performance-budget.md`

**Step 1: 运行交易记录专项测试**

Run:

```powershell
pnpm vitest run tests/unit/transaction-records-client.test.ts tests/unit/transaction-records-model.test.ts tests/unit/transaction-records-page.test.tsx tests/unit/transaction-records-styles.test.ts tests/unit/app-shell.test.tsx tests/unit/solana-shell.test.tsx tests/unit/router.test.ts
```

Expected: PASS，无 act、未处理 promise 或 abort 警告。

**Step 2: 运行全量项目门槛**

Run:

```powershell
pnpm run check
```

Expected: 单元测试、i18n、TypeScript/Vite build、生产日志扫描、首屏 runtime 边界全部 PASS。若 runtime 检查失败，确认 records client/page 仍只在 `/transactions` 动态 chunk 内；不得通过放宽预算掩盖静态 import 回退。

**Step 3: 启动本地开发服务**

Run:

```powershell
pnpm dev --host 0.0.0.0
```

Expected: Vite 在 `http://localhost:3000` 启动。使用隐藏后台进程时保存 PID 和日志，验收完成后停止该进程。

**Step 4: 使用 Control Chrome 完成只读浏览器验收**

应用 @chrome:control-chrome，打开 `http://localhost:3000/transactions`，不得签名或发送交易。至少验证：

1. BSC 未连接：无统计/列表请求，连接引导按钮可打开钱包选择弹层。
2. BSC 已连接：请求 query 为 `chainId=56`、当前地址、`type=all`；概览、两行映射和分页正确。
3. Solana 未连接/已连接：共享页面不变，请求 `chainId=-1` 和当前 Solana address。
4. PC 视口约 `1440×900`：顶部横向双指标、下方全宽表格、分页居中。
5. 移动视口约 `390×844`：指标上下排列，日期/金额保持两列，不出现横向滚动。
6. 浅色/深色、简中/繁中/英文；成功/危险色与 `+ / −` 同时表达方向。
7. mock 或 DevTools 网络阻断下的加载、空、错误和重试；切换页码/钱包后旧响应不回写。
8. 全过程无签名、授权或交易广播请求。

若真实接口因 CORS、服务不可用或测试钱包无数据无法覆盖成功态，用浏览器 route interception/mock 验证 UI，同时把真实只读请求结果记录在实施说明中，不改接口地址。

**Step 5: 维护项目文档**

精确更新：

- `docs/project-status.md`：交易记录由“占位”改为“EVM/Solana 共用真实接口页”，注明当前钱包、`type=all`、积分/排名、双行记录与分页。
- `docs/frontend-reuse-guide.md`：新增 `src/shared/transaction-records/**`，说明 Shell 只传 `chainId/address/onConnectWallet`。
- `docs/plans/README.md`：把本计划状态从“待执行”改为“已执行完成”，写明验证结果。
- `2026-07-12-token-ranking-navigation-and-records-design.md`：追加“交易记录占位已由 2026-07-13 新设计替换”，不改写历史范围。
- `2026-07-13-transaction-records-page-design.md`：状态改为“已完成实施与验收”，链接本计划。
- 仅当构建测量显示新增独立 records chunk 值得记录时更新 `docs/performance-budget.md`；不得估算体积。

**Step 6: 文档自检与最终 diff 检查**

Run:

```powershell
rg -n "Transaction records are coming soon|交易记录功能即将上线" src tests docs
rg -n "T[B]D|T[O]DO|待[定]|填[写]" docs/plans/2026-07-13-w-transaction-records-page.md docs/superpowers/specs/2026-07-13-transaction-records-page-design.md
git diff --check
git status --short
git diff --stat
```

Expected: 生产源码和活动文档中不再把 `/transactions` 描述为占位页；无 placeholder；diff 只包含本计划列出的代码、测试和文档文件。

**Step 7: 提交文档与验收记录**

Run:

```powershell
git add -- docs/project-status.md docs/frontend-reuse-guide.md docs/plans/README.md docs/superpowers/specs/2026-07-12-token-ranking-navigation-and-records-design.md docs/superpowers/specs/2026-07-13-transaction-records-page-design.md
if (git diff --name-only | Select-String -SimpleMatch 'docs/performance-budget.md') { git add -- docs/performance-budget.md }
git diff --cached --check
git commit -m "docs: record transaction records delivery"
```

**Step 8: 最终验证与交付检查**

Run:

```powershell
pnpm run check
git status --short
git log --oneline --decorate -8
```

Expected: `pnpm run check` PASS；worktree 干净；提交历史按 client、model、page、shell、UI、docs 分层。向用户报告目标测试数、全量检查、浏览器视口/主题/链验收结果、真实接口限制（如有）和精确文件清单。
