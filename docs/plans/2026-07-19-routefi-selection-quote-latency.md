# RouteFi 选币后首个询价竞态与时延优化计划

更新时间：2026-07-19

状态：已确认，等待实施

## 1. 背景与目标

当前 RouteFi 已具备 selection Seed、用户金额 `quoteBest*`、固定 Route 报价、持久化 display Rate 和 latest-wins 协调器，但“选择代币后立即输入金额”的冷路径仍存在两个连续等待点：

1. `runSelectionOrchestratorRuntime()` 在等待池类型/余额 selection 前读取一次 `activeAmountRef.current`，并提前固化 `hasActiveAmount`、`discoveryAmount` 和 Seed context；用户在 selection 尚未结束时输入的新金额不会进入这份快照。
2. 同一 Route context 下若 Seed `quoteBest*` 已经开始，当前 `requestRouteFiBestRefresh()` 只允许一个 active 请求，用户金额只能排到 pending，必须等待 Seed RPC 结束。
3. selection 与 RouteFi 询价 runtime 都在真正需要时才动态 import，选币弹层打开和用户完成选择之间的意图窗口尚未利用。
4. 现有开发日志能看到单次 quote duration，但缺少“选币意图 → runtime ready → selection 完成 → 用户金额请求 → 首个结果”的关联时序，无法稳定比较优化前后收益。

本计划只优化 RouteFi 选币后首个询价和后台路径发现，不改变正式交易提交、fixed Route 安全边界、本地估算展示规则、Handler 测税结果或内盘选择逻辑。

## 2. 当前实现事实与根因

### 2.1 selection 使用旧金额

当前 `selection-orchestrator-runtime.ts` 在 `await runSelectionOrchestrator(...)` 之前计算：

```text
hasActiveAmount
→ discoveryAmount
→ discoveryQuoteSide
→ seedContext / seedCacheContext
```

金额输入不会让 selection effect 重启；`activeAmountRef` 虽然持续更新，但 selection 完成后仍继续使用等待前的布尔值和 context。因此“选币后立即输入”可能仍发送 Seed 金额，用户金额只能由后续刷新任务补发。

### 2.2 Seed 阻塞用户金额

`requestRouteFiBestRefresh()` 当前按 Route context 维护一个 `active` 和一个 `pending`。不同金额到来时只替换 pending，没有请求优先级。若 active 是 Seed，用户金额即使属于交互主路径，也无法在 Seed settle 前开始。

### 2.3 runtime 加载时机偏后

`preloadTokenSelector()` 目前只预加载 TokenSelector 和 token list runtime。selection runtime 在 effect 调度开始后加载；RouteFi 路径发现 runtime 在存在有效 quote key 后才加载。这些动态边界正确，但可以在 token button 的 pointer/focus 意图阶段只预取模块代码，不触发请求。

## 3. 已确认设计决策

1. selection 前只读取与金额无关的上下文；selection 返回且 cancellation 校验通过后，必须重新读取最新有效金额，再构造本次 RouteFi discovery context。
2. `requestRouteFiBestRefresh()` 增加明确的 `priority: 'seed' | 'user'`，所有调用点必须显式标注，禁止依靠金额值猜测来源。
3. 用户金额优先级高于 Seed。用户请求不能因为一个不同金额的 Seed 仍在飞行而延迟启动。
4. 已经发给 RPC 的 Seed 不强行取消；它被逻辑 supersede，结果不得写 Route/Rate 缓存或覆盖 UI。为保证交互延迟，允许短时间最多同时存在一个被淘汰 Seed和一个用户金额请求。
5. 用户金额之间继续保持原有 single-flight/latest-wins：同金额共享 Promise，不同金额 active 时只保留最新 pending，旧金额结果不得提交。
6. 当用户请求 active 或 pending 时，新 Seed 直接返回 `superseded`，不得占用 pending，也不得启动 RPC。
7. 选币意图预加载只执行动态 import，不执行 quote、selection、余额或池类型请求，不把 runtime 改为首屏静态依赖。
8. 开发时序测量只在 `__DEV_EVENT_LOG__` 开启时工作；生产构建不得保留事件标识、计时状态或敏感 endpoint 信息。
9. 不新增依赖，不改变 100ms 用户金额 debounce、30秒路径发现周期和 1500ms 固定 Route 活跃报价周期。

## 4. 正确性与安全边界

必须继续满足：

- display Rate、Seed estimate 和本地比例仅用于显示，不能产生 executable snapshot 或交易 calldata。
- Route context 仍按 chain、方向、Exact Input/Output、feeMode、slippage、fee config 和 QuoteEngine identity 隔离。
- 金额、币对、方向或钱包上下文变化后，旧响应不得更新当前 preview、executable key 或当前 UI。
- fixed Route 仍由正式 `quoteRoute*` 校验；`quoteBest*` 只负责路径发现。
- Seed 与用户请求短暂并发只作为“用户抢占不可取消 Seed”的受控例外；每个 Route context 最多一个 Seed lane 和一个 user lane。
- 计时日志不得输出完整 RPC URL、内部 Key、钱包签名数据或完整 calldata。

## 5. 详细实施任务

### 5.1 selection 完成后重建最新金额上下文

涉及文件：

- `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- `src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect.ts`
- 必要时 `src/ecosystems/evm/features/swap/page/SwapPage.tsx`

任务：

1. 把金额相关的 `hasActiveAmount`、`discoveryAmount`、`discoveryQuoteSide`、quote request、quote key 和 read plan 移到 selection resolve 之后创建。
2. selection resolve 后先执行 `isCancelled()`，再读取 `activeAmountRef.current`；对空值、非有限数、0 和负数统一视为无有效金额。
3. 有最新金额时使用当前金额和方向构造用户 discovery；无金额时才构造 Exact Input Seed。
4. display Rate 的持久化恢复仍可与 selection 并行，但只能使用金额无关的 Route cache context；恢复后继续经过 cancellation 和币对上下文校验。
5. selection 返回 RouteFi 后，如果用户金额在等待期间发生变化，不得再调用旧 Seed plan。
6. 若实施中发现 `quoteSide` 也可能在同一等待窗口变化，则把 `{ amount, quoteSide, revision }` 收敛为同一个 latest intent ref，避免分别读取造成撕裂快照。

### 5.2 为 best-refresh 协调器加入请求优先级

涉及文件：

- `src/ecosystems/evm/features/swap/quote/routefi-route-cache.ts`
- `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- `src/ecosystems/evm/features/swap/page/routefi-route-discovery-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- `src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source.ts`

任务：

1. 给 `RouteFiBestRefreshRequest`、active state 和公共入参增加 `priority`。
2. 将状态明确拆成 Seed lane 与 user lane，或使用等价的可证明状态模型；不得通过覆盖单个 `active` 引用导致旧 Promise cleanup 删除新请求。
3. 调度规则固定为：
   - 同 Route context、同金额、同优先级：共享进行中或 pending Promise。
   - Seed active、用户金额到达：用户金额立即启动；Seed 标记 superseded，完成后不 commit。
   - 用户 active、Seed 到达：Seed 立即 superseded，task 不执行。
   - 用户 active、新用户金额到达：只保留最新 pending 用户金额。
   - Seed active、新 Seed 到达且没有用户工作：保留最新 Seed；旧 Seed不得 commit。
   - Seed active、另一个 Seed pending 时用户金额到达：pending Seed 立即 superseded，用户金额立即进入 user lane；不得在旧 Seed settle 后补跑已经过期的 pending Seed。
4. `stillLatest()` 必须同时校验 lane、generation、amountKey 和 pending 状态；异步 `setRouteFiRouteCacheEntry()` 前后都要防止过期请求写入。
5. selection 无金额请求标记 `seed`；selection 最新有效金额、金额刷新、无缓存正式 quote、固定 Route 确定性失效后的重新发现、100bps 档位刷新和30秒路径发现均标记 `user`。
6. clear-for-tests 必须清理两个 lane、generation 和所有 pending resolver，避免跨测试污染。

### 5.3 补充竞态测试

涉及文件：

- `tests/unit/routefi-route-cache.test.ts`
- `tests/unit/swap-page.test.tsx`
- 建议新增或扩展 selection runtime 的定向测试
- `tests/unit/use-routefi-route-discovery-effect.test.tsx`

覆盖场景：

1. selection RPC 未完成时更新 `activeAmountRef.current`，resolve 后发出的 quote 使用新金额，不发送旧 Seed 金额。
2. selection resolve 前金额从有效值变为空值，最终只允许 Seed，不继续使用旧用户金额。
3. Seed active 时用户金额到达，断言用户 task 在 Seed resolve 前已经启动。
4. 被抢占 Seed 晚于用户结果返回，不写缓存、不触发 route-change signal、不覆盖 QuoteRate。
5. 用户 active 时 Seed 请求不调用 task，返回 `superseded`。
6. 连续用户金额 `1 → 2 → 3` 仍只执行 active `1` 和最新 pending `3`；`2` 被 supersede。
7. 同金额重复请求继续共享 Promise，不能因 priority 改造产生重复 RPC。
8. 快速切换币对或 quoteSide 后，旧 context 的 selection/Seed/user 响应均不能写当前页面。
9. 保留现有“有金额切币后本地 Rate 立即显示、最终链上 quote 独立刷新”的断言。
10. 用户输入金额恰好等于 Seed 样本金额时，仍按 `priority` 区分请求；user 请求不得复用已经逻辑淘汰的 Seed Promise。
11. Seed active 且已有 pending Seed 时到达用户金额，pending Seed 必须立即 superseded，旧 Seed settle 后不得启动它。

测试尽量使用 deferred Promise 精确控制 resolve 顺序，不依赖真实计时或真实 RPC。

### 5.4 在选币意图阶段预加载询价 runtime

涉及文件：

- `src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect.ts`
- `src/ecosystems/evm/features/swap/page/use-routefi-route-discovery-effect.ts`
- 必要时 `src/ecosystems/evm/features/swap/page/use-swap-refresh-effect.ts`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- 必要时 `src/shared/components/TokenSelectButtonView.tsx`

任务：

1. 将已有 module-scope dynamic import 封装为可复用、去重、失败后可重试的 preload 函数。
2. `preloadTokenSelector()` 在现有 TokenSelector/token list preload 外，并行预加载 selection runtime 与 RouteFi best-route discovery runtime。
3. 移动端以代币按钮 `pointerdown` 作为最早意图入口；Pointer Event 同时覆盖 touch、pen 和 mouse，不单独增加 `touchstart`，避免一次触摸产生重复触发。
4. 保留 `focus` 作为键盘和无障碍入口、`pointerenter` 作为桌面 hover 入口；打开 TokenSelector 的 click 路径必须再次调用同一 preload 作为旧钱包 WebView、辅助技术和程序化点击兜底。
5. `pointerdown → focus → click` 即使连续触发，也必须复用同一个 module-scope Promise，只执行一次动态 import；click 兜底不得等待 preload resolve 后才打开弹层。
6. 意图 handler 只启动 preload，不调用 `preventDefault()`、不更新 UI、不等待 Promise，不得影响触摸滚动、按钮点击或弹层打开。
7. 若 bundle/时序测量证明首次用户金额仍等待 `swap-refresh-runtime`，再把该 runtime 纳入同一意图预加载；未证明前不扩大首个意图下载范围。
8. preload resolve 不触发 quote、selection、余额或池类型请求；失败静默并清理 Promise，正式路径可重试。
9. 用户触摸后取消点击或改为页面滚动时，允许发生一次受控的模块预加载；该成本必须通过模块范围和全局去重保持有界，禁止因此提前发业务请求。
10. 保持 `SwapPage` 对这些 runtime 的动态边界，运行 `check:first-screen-runtime` 验证首屏 chunk 没有静态回流。

### 5.5 增加开发期端到端时序测量

涉及文件：

- `src/shared/debug/dev-event-log.ts`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- `src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect.ts`
- `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- `src/ecosystems/evm/features/swap/quote/routefi-route-cache.ts`
- 可新增轻量 `swap-quote-timing.ts`
- `tests/unit/dev-event-log.test.ts`

任务：

1. 增加独立开发 scope，例如 `swap-quote-timing`，并使用 `performance.now()` 记录单调时钟。
2. 用有界、可清理的 correlation state 记录以下阶段：
   - `token-selector:intent`
   - `quote-runtime:ready`
   - `token:selected`
   - `selection:start/resolved`
   - `amount:intent`
   - `best-refresh:queued/started/completed/superseded`
   - `quote:displayed`
3. 日志至少给出 `contextKey`、priority、amountKey、queue duration、RPC duration 和端到端 duration；contextKey 只包含公开 chain/token/方向摘要。
4. 每次 completed、superseded、取消或超时都清理 correlation entry；设置小型上限，避免开发长会话增长。
5. 生产构建继续通过 `check:prod-logs`，不得在 `dist` 中出现该 scope 或事件名。

## 6. 预期时序

### 6.1 选币后立即输入金额

```text
pointerdown/focus token button（click fallback）
→ 并行 preload selector/list/selection/route-discovery runtime
→ 用户选择代币
→ selection 开始
→ 用户立即输入金额
→ selection resolve 后重新读取最新金额
→ 直接发 user-priority quoteBest
→ 正式 quote / display 更新
```

不再出现“selection resolve 后仍先发旧 Seed，再等待用户金额”的串行链路。

移动端对应时序为：

```text
touch pointerdown token button
→ preload 立即开始
→ click 兜底复用同一 Promise并打开 TokenSelector
→ 用户搜索/浏览/选择代币期间继续完成 runtime 下载
→ selection 启动时直接复用已加载模块
```

移动端不依赖 hover；`pointerenter` 只作为桌面增强，`pointerdown` 和 click fallback 才是触摸设备的主路径与兜底路径。

### 6.2 Seed 已经在飞行时输入金额

```text
Seed quoteBest active
→ 用户金额请求到达
→ Seed 逻辑 superseded
→ user-priority quoteBest 立即启动
→ 用户结果可提交缓存
→ Seed 迟到结果丢弃
```

## 7. 文档同步

实施前需要先更新：

1. `docs/project-rules.md`
   - 为“不同金额最多一个 latest pending”增加受控 Seed 抢占例外。
   - 明确用户金额高于 Seed，迟到 Seed 不得 commit。
2. `docs/routefi-onchain-integration.md`
   - 更新 selection 后读取最新金额、Seed/user 双 lane 和预加载时机。
3. `docs/frontend-reuse-guide.md`
   - 记录 runtime preload 入口与 best-refresh 优先级职责。
4. 功能完成后更新 `docs/project-status.md`、`docs/completed-work.md`，删除本计划并更新计划索引。

## 8. 验收标准

1. 选择代币后在 selection 完成前输入金额，首个 RouteFi discovery 使用最终用户金额而不是 Seed。
2. 不存在有效金额时仍保留原有 Seed 行为和 Seed cache 能力。
3. Seed active 时，用户金额 task 无需等待 Seed settle 即可开始。
4. 任意迟到 Seed/旧金额/旧币对结果都不能覆盖 Route cache、QuoteRate、preview 或 executable snapshot。
5. 用户金额之间继续满足同金额去重、不同金额 latest-wins。
6. token selector 的 touch/pen/mouse `pointerdown`、键盘 `focus` 和 click 兜底能提前完成相关 runtime import，连续事件只加载一次且不触发网络询价。
7. 开发控制台能还原选币到首个用户报价的主要阶段、排队时间和 RPC 时间。
8. 生产 bundle 不包含开发时序日志标识，首屏 runtime 边界和 Swap 核心 chunk 预算不回退。
9. 现有 Seed、本地估算、30秒路径发现、fixed Route、Handler 测税、内盘和提交测试无回归。

## 9. 验证方案

实施阶段至少执行：

```bash
pnpm exec vitest run tests/unit/routefi-route-cache.test.ts tests/unit/use-routefi-route-discovery-effect.test.tsx tests/unit/swap-page.test.tsx tests/unit/token-amount-field.test.tsx tests/unit/dev-event-log.test.ts
pnpm run check:full
```

浏览器验收使用 Control Chrome：

1. 清理目标币对 Route/Rate 缓存或选择无缓存币对。
2. 打开 TokenSelector，选币后立即输入不同金额。
3. 检查开发时序日志、Network RPC 顺序和首个显示值。
4. 重复 Seed 已开始、快速连续输入和快速切币场景。
5. 使用移动端窄视口检查代币按钮点击和弹层打开不受 preload 阻塞；touch `pointerType` 与连续 `pointerdown/focus/click` 去重由单元测试验证，不能仅凭桌面 hover 结果代替。
6. 检查仅点击/触摸代币按钮但不完成选择时没有发出 quote、余额或池类型 RPC。
7. 验收结束后刷新页面，不广播真实交易。

## 10. 实施顺序

1. 先更新 RouteFi 协调规则和专项文档。
2. 先写 selection 旧金额与 Seed/user 抢占的失败测试。
3. 修复 selection resolve 后的最新金额重读。
4. 重构 `requestRouteFiBestRefresh()` 优先级状态机，并迁移全部调用点。
5. 补齐迟到结果、同金额去重、用户 latest-wins 和取消测试。
6. 暴露 runtime preload，接入 token selector 意图。
7. 增加开发时序测量及生产剔除测试。
8. 运行定向测试、lint、build、first-screen boundary、完整 check 和 E2E。
9. 使用 Control Chrome 完成冷币对竞态与时延验证并刷新页面。
10. 更新完成文档，删除本计划并提交实现。

## 11. 风险与回退

### 风险

- Seed 被用户请求抢占时会短暂多一个 RPC；必须把并发严格限制为一个过期 Seed加一个 user lane。
- 协调器 cleanup 若仍只比较单个 Promise，旧 Seed settle 可能错误清掉新 user state，必须使用 lane/generation 断言覆盖。
- 过早预加载过多 runtime 可能增加 selector 意图阶段下载量；以 chunk 和实测时序决定是否纳入 `swap-refresh-runtime`。
- 移动端触摸后转为滚动或取消点击时仍可能触发一次预加载；通过仅加载必要模块、全局 Promise 去重和禁止业务请求把额外成本限制为一次受控下载。
- 开发计时状态若未在取消路径清理会增长，必须有上限和终态清理。

### 回退策略

- selection 最新金额重读、优先级状态机、runtime preload 和时序日志分成独立提交，出现回归可单独回退。
- 若特定 RPC 在 Seed/user 短暂并发下表现不稳定，可回退为“Seed 可取消则取消、不可取消则 latest pending”，但必须重新评估交互时延并更新规则，不能静默恢复旧行为。
- preload 回退只移除意图入口，不得改为首屏静态 import。

## 12. 预计影响文件

- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- `src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect.ts`
- `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- `src/ecosystems/evm/features/swap/page/use-routefi-route-discovery-effect.ts`
- `src/ecosystems/evm/features/swap/page/routefi-route-discovery-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- `src/ecosystems/evm/features/swap/quote/routefi-route-cache.ts`
- `src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source.ts`
- 必要时 `src/shared/components/TokenSelectButtonView.tsx`
- `src/shared/debug/dev-event-log.ts`
- 对应测试和当前有效文档

实际实施以引用搜索结果为准，不为满足清单强行修改无关文件。

## 13. Git 提交建议

1. `docs(swap): define RouteFi selection quote priority`
2. `fix(swap): read latest amount after selection`
3. `perf(swap): prioritize user RouteFi discovery`
4. `perf(swap): preload quote runtimes on token intent`
5. `test(swap): cover RouteFi selection races and timing`
6. `docs(swap): record completed selection quote flow`

每次只暂存本计划相关文件，保留工作区中任何与本计划无关的用户改动。
