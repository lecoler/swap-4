# Handler Tax Multi-Leg Reverse Route Implementation Plan

**执行状态（2026-07-12）：已执行完成。** 多腿混合 V2/V3 反向构造、逐腿配对校验、KELL BSC 只读回归、现行文档修正与历史单池计划范围声明均已完成。`pnpm run check` 通过（177 个测试文件、995 个测试）；KELL 两腿回归返回 `statusBits=3`、`failedStage=0`，当次快照 buy `590 bps`、sell `873 bps`；LUCiC 为 `449/450 bps`，USDT 为 `0/0 bps`。全部链上验证只使用 `eth_call`，未签名、未广播交易，Handler 合约未修改、未部署。

> **For Claude:** REQUIRED SUB-SKILL: Use executing-plans to implement this plan task-by-task.

**Goal:** 让 Handler 测税支持 RouteFi 返回的 1–4 条连续 V2/V3 legs，并严格使用原买入池序列的反向序列完成卖出测税。

**Architecture:** 保留现有“买入 quote → 反向 hashRoute → 指定反向 route quote → Handler”批次结构和缓存。仅扩展反向路由构造与配对校验：买入 `[L1, L2, ...]` 生成卖出 `[reverse(Ln), ..., reverse(L1)]`，每条 leg 继续按 V2/V3 专属格式反转 `adapterData`；Handler 合约已支持最多 4 条 leg，不修改、不部署合约。

**Tech Stack:** TypeScript 5、viem、Vitest、RouteFi QuoteEngine、Solidity Handler ABI、pnpm。

---

## 根因与边界

- 回归代币：`0xBABA357E8629362c22d5dEAeb37e1d9789251C24`（KELL🔥，BSC）。
- 当前买入最优路由为 `WBNB → USDT` V3 加 `USDT → KELL🔥` V2，`legs.length=2`、`poolHopCount=2`。
- 旧实现将“同一组池的正反方向”误收窄为单 leg/单池，返回 `unsupported-route-shape`，导致 prepared route 缺失并按规则显示测税不可用。
- 支持范围为连续的 1–4 legs；每条 leg 必须是 `poolHops=1`，协议仍仅支持 V2-like 与 V3-like；多 token 单 leg adapter path、未知协议、断裂路由继续拒绝。
- 卖出路由必须逐项匹配反序后的 pool、adapter、venueKey、protocolType、fee、token 端点、poolHops 和 adapterData。

### Task 1: 增加多腿反向与配对回归测试

**Files:**
- Modify: `tests/unit/handler-tax-route-pair.test.ts`
- Modify: `tests/unit/handler-tax-quotes.test.ts`

**Step 1: 写失败测试**

- 构造 `WBNB → USDT` V3、`USDT → Token` V2 的两腿买入路由。
- 断言反向结果 legs 顺序为 `Token → USDT` V2、`USDT → WBNB` V3。
- 断言两个 adapterData 均方向正确、`poolHopCount` 保持为 2、routeHash 清零。
- 断言完整买卖 route pair 可通过 `areHandlerTaxRoutesPaired` / `hasCompleteHandlerTaxRoutes`。
- 断言未反转 leg 顺序、任一中间 token 断裂、超过 4 legs、任一 leg `poolHops !== 1` 均拒绝。

**Step 2: 运行测试确认失败**

Run: `pnpm vitest run tests/unit/handler-tax-route-pair.test.ts tests/unit/handler-tax-quotes.test.ts`

Expected: 多腿成功用例因当前 `unsupported-route-shape` 失败。

### Task 2: 最小实现多腿路由反转

**Files:**
- Modify: `src/ecosystems/evm/domains/handler/handler-tax-route-pair.ts`

**Step 1: 扩展结构校验**

- 接受 1–4 条 legs、正数且等于 legs 汇总的 `poolHopCount`。
- 要求每条 leg `poolHops === 1` 且相邻 token 连续。

**Step 2: 逐腿反转并倒序**

- 对原 legs 从末尾到开头处理。
- 每条 leg 复用现有 V2/V3 adapterData 反转函数。
- 保留 pool、adapter、venueKey、protocolType、fee、poolHops；交换 tokenIn/tokenOut。

**Step 3: 扩展 pair validator**

- 使用同一个反向构造函数生成期望 route。
- 校验 leg 数量、poolHopCount 与每条反序 leg 的完整结构，不比较方向必然不同的 routeHash。

**Step 4: 运行专项测试确认通过**

Run: `pnpm vitest run tests/unit/handler-tax-route-pair.test.ts tests/unit/handler-tax-quotes.test.ts tests/unit/handler-tax.test.ts`

Expected: PASS。

### Task 3: 增加 KELL BSC 只读链上回归

**Files:**
- Modify: `contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs`

**Step 1: 扩展脚本反向 helper**

- 与前端规则一致支持 1–4 条连续 V2/V3 legs。
- 对买卖 legs 按反序逐项校验 pool、adapter 和 protocolType。

**Step 2: 加入 KELL 回归**

- 对 `0xBABA357E8629362c22d5dEAeb37e1d9789251C24` 获取买入 quote。
- 断言当前回归覆盖多腿路线，然后生成反向 hash、执行指定路由 quote，并调用编译 Handler runtime。
- 只断言 `statusBits` 买卖成功、`failedStage=0`，税率只记录不固定，以免动态税配置导致误报。
- 全部调用仅允许 `eth_call`，不得签名或广播交易。

**Step 3: 运行链上验证**

Run: `pnpm run validate:handler-tax`

Expected: LUCiC、KELL 和 USDT 回归均成功，KELL 输出多腿正反 routeHash 与当次税率。

### Task 4: 更新并归档文档

**Files:**
- Modify: `docs/project-rules.md`
- Modify: `docs/project-status.md`
- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/routefi-token-route-checks.md`
- Modify: `docs/plans/2026-07-12-handler-tax-same-pool-reverse-route.md`
- Modify: `docs/plans/README.md`
- Move after completion: `docs/plans/2026-07-12-handler-tax-multileg-reverse-route.md` → `docs/plans/archive/completed/2026-07-12-handler-tax-multileg-reverse-route.md`

**Step 1: 修正文档口径**

- 将“同池反向”统一表述为“同一组池按逆序反向”，支持 1–4 条连续 V2/V3 单池 legs。
- 明确不回退独立卖出最优路由，反向准备不阻塞主 quote/现价。
- 标记旧单池范围已经由本计划扩展，避免后续恢复单 leg 限制。

**Step 2: 完成后归档并维护索引**

- 在计划顶部记录执行状态、自动化和链上验证结果。
- 移入 `archive/completed`，在 `docs/plans/README.md` 增加已完成索引。

### Task 5: 全量验证与提交

**Files:**
- Verify all changed files

**Step 1: 运行全量检查**

Run: `pnpm run check`

Expected: unit、i18n、TypeScript、Vite build、生产日志和首屏边界全部通过。

**Step 2: 审查工作区**

Run: `git diff --check && git status --short`

Expected: 无空白错误，仅包含本计划范围文件。

**Step 3: 提交**

```bash
git add src/ecosystems/evm/domains/handler/handler-tax-route-pair.ts tests/unit/handler-tax-route-pair.test.ts tests/unit/handler-tax-quotes.test.ts contracts/scripts/validate-handler-tax-routes-and-withdraw.mjs docs
git commit -m "fix: support multi-leg reverse tax routes"
```
