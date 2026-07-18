# Swap 首屏与交易就绪体验优化计划

更新时间：2026-07-18

状态：已确认，等待执行

## 目标

本计划只覆盖以下六项已确认工作：

1. 删除尚未上线项目不需要的旧用户偏好迁移。
2. 提前读取 ERC-20 allowance，避免正式报价已经显示后交易按钮才切换为授权状态。
3. 将 RPC 快速测速纳入 EVM 首屏 Loading 边界，确保首轮链上业务读取优先使用已筛选节点。
4. 将 EVM 正式询价的热输入 trailing debounce 从 200ms 缩短为 100ms。
5. 将普通 Swap 的 RouteFi 调用拆成“`quoteBest*` 发现路径、`quoteRoute*` 按固定路径更新数量”，把慢速路径搜索移出高频输入反馈链路。
6. 增加正式报价快照、同 key in-flight 复用和点击提升询价，避免提交时无条件重复 RouteFi quote。

本计划只讨论 Swap 页面及其 RouteFi 用户报价、授权和提交链路，不讨论、不修改 Handler 合约、Handler 当前价或测税流程。V2/V3/V4 不在前端分别实现池子数学；前端把 `quoteBest*` 返回的 Route 作为不透明固定路径交给 `quoteRoute*`，因此同一套流程可以覆盖 QuoteEngine 支持的不同 Route family。

## 固定边界

- 普通 Swap 仍由 RouteFi 发现最优路线、按 fresh 固定 Route 提交；`quoteBestExactInput/quoteBestExactOutput` 只负责路径发现，金额高频更新优先调用与方向对应的 `quoteRouteExactInput/quoteRouteExactOutput`。
- `quoteBest*` 对当前金额返回的数量本身是真实链上结果，可直接写入同上下文正式报价，禁止为了“统一走 quoteRoute”立即重复请求一次；只有后续金额变化或刷新才使用已发现 Route 调用 `quoteRoute*`。
- Route 对交易方向和金额规模敏感。不得把 Exact Input Route 当成 Exact Output Route，不得把反向币对 Route 在前端自行反转，也不得把一个固定样本发现的 Route 永久视为最优；必须通过金额漂移、soft/hard expiry、固定 Route 失败和后台重发现维持最优性。
- display-only estimate、缓存 Rate 和任何提前读取结果不得生成 executable key、最终 calldata 或直接用于广播。
- 成功的 `quoteRoute*` 是指定 Route 上的真实链上报价，不是本地 estimate；上下文、Route hash 和 freshness 门禁通过后，可以生成 executable snapshot 并用于固定 Route 提交。
- 正式提交前继续执行 fresh RouteFi 报价、allowance、余额、模拟和 Gas 检查；提前授权读取只优化按钮就绪时间，不替代提交门禁。
- “提交前必须具备 fresh 真实报价”不等于“每次点击必须重新执行 quoteBest”：只有上下文和 freshness 门禁全部通过的 `quoteBest*`/`quoteRoute*` 正式报价才能短时复用，display Seed Preview、Rate 和本地 estimate 一律不能复用。
- RPC 首屏只等待有严格总时限的快速测速；现有 4 样本完整测速继续保留，但转入页面显示后的后台阶段。
- RouteFi 路径缓存和 executable snapshot 只保存在有界内存中，不进入 localStorage；切链、配置版本变化和 hard expiry 后不得继续用于提交。
- 不引入新依赖，不把 EVM runtime 静态打入 App 首屏入口。

## 阶段一：删除旧用户偏好迁移

### 实现内容

- 从 `src/main.tsx` 删除 `user-preferences-migration` 动态导入及 `migrateLegacyUserPreferences()` 调用。
- 浏览器能力检测通过后只动态加载并挂载 `App`。
- 删除 `src/shared/preferences/user-preferences-migration.ts`。
- 删除 `tests/unit/user-preferences.test.ts` 中只验证旧 key 迁移、旧 key 删除和旧值优先级的测试；保留当前 `w.userPreferences.v2` 读写、校验、默认值及异常恢复测试。
- 搜索并清理文档中把旧偏好迁移描述为当前启动步骤的内容。

### 验收标准

- 启动流程不再扫描或删除旧主题、语言、链、滑点、钱包等 localStorage key。
- 当前用户偏好仍统一保存到 `w.userPreferences.v2`。
- `main.tsx` 仍保持“不支持 BigInt 的浏览器不解析业务模块”的能力检测边界。
- 生产构建中不再出现 `user-preferences-migration` chunk 或函数名。

## 阶段二：提前准备 allowance

### 当前问题

现有 readiness precheck 只有在钱包、代币、fresh quote 和 `previewReady` 都满足后才生成，并与 1500ms `swap-refresh` 周期任务共用调度；任务注册又设置为 `runImmediately: false`。因此正式报价可能先显示，allowance 后返回，按钮随后才从交易切换成授权。

### 实现内容

- 将“读取原始 allowance”从报价后的 final-quote readiness precheck 中拆成独立、可立即执行的低成本任务。
- RouteFi spender 已知时，以 `chainId + account + tokenIn + spender` 作为读取键；钱包、链、输入代币或 spender 改变时立即切换上下文。
- 原生币输入直接标记为无需 allowance，不发送 ERC-20 调用。
- RouteFi 普通兑换在钱包与输入代币确定后立即读取；内盘模式在实际 spender 确定后启动，不猜测 spender。
- 复用现有 allowance readiness/cache 能力，增加同 key in-flight 去重；fresh 建议 15～30 秒，仅供 UI readiness 使用。
- 报价返回 `requiredInput` 后，优先用同上下文 fresh allowance 同步判断按钮状态；没有 fresh allowance 时立即补读，并在等待期间使用明确的检查中状态，避免先显示可交易再跳成授权。
- 金额变化不重复读取原始 allowance，只重新比较 `allowance >= requiredInput`；Exact Output 使用 fresh quote 给出的最大/必需输入量比较。
- 授权交易确认后更新对应 allowance readiness 缓存；账户、链、代币、spender 变化和明确失败时不得复用旧上下文。
- EIP-5792 原子 Approve + Swap 模式保持一次性交易语义，不强制切换成单独授权按钮。
- 点击交易后的 final quote 构造仍重新检查 allowance，防止外部页面授权、撤销或链状态变化。

### 预计落点

- `src/ecosystems/evm/domains/wallet/allowance-readiness.ts`
- `src/ecosystems/evm/domains/wallet/allowance.ts`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- `src/ecosystems/evm/features/swap/page/use-swap-refresh-effect.ts`
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- 必要时新增独立的 allowance readiness effect/runtime，避免继续依附 1500ms quote polling。

### 验收标准

- 钱包已连接且选择 ERC-20 输入代币后，不输入金额也可以提前完成 raw allowance 读取。
- 用户输入金额并获得 fresh quote 时，按钮能在同一渲染阶段判定“授权”或“交易”，正常网络下不再出现明显的延迟跳变。
- 连续修改金额不会为同一个 `chain/account/token/spender` 重复发送 allowance 请求。
- 切换账户、链、输入代币或 spender 后不会使用旧 allowance。
- 提交前 allowance 最终复查仍然存在，提前结果不能直接放行交易。

## 阶段三：RPC 快速测速纳入首屏 Loading

### 当前问题

目前 `AppShell` 加载完 EvmShell 就结束 Loading；RPC selection 在 EvmShell 挂载后通过 idle 任务延迟启动。首轮 Seed、余额、allowance 或正式 RouteFi quote 可能先使用配置顺序节点，再在测速完成后切换排序。

现有完整测速每个 endpoint 连续采样 4 次并使用链级采样间隔，不能整体阻塞首屏：慢节点和较长链级间隔会把 Loading 延长到数秒甚至数十秒。

### 实现内容

- 在 `AppShell` 确认 EVM 模式与初始链后，并行启动：
  - EvmShell 动态模块加载；
  - 当前链 RPC startup quick selection。
- 新增明确的 startup quick probe 配置：所有 endpoint 并行、每个 endpoint 1 个 `eth_blockNumber` 样本、单节点建议 800ms 超时。
- 为整个首屏测速门设置 1200～1500ms 总截止时间。截止前有成功结果则按区块新鲜度、RTT 和配置顺序生成启动排序；全部失败或整体超时则使用现有 session/config 顺序继续进入页面，不允许无限 Loading。
- `AppShell` 只有在 EvmShell 模块已加载，且 quick selection 已完成或达到总截止时间后，才结束 `AppRuntimeLoader`。
- Loading 状态保持现有动画；可以补充无布局抖动的可访问状态文本，例如“正在选择可用节点”，但不新增复杂进度 UI。
- EvmShell 挂载后启动现有 4 样本完整测速，更新内存/session 健康排序；不得与 startup quick probe 重复创建同 endpoint 的并发探测。
- 删除 EvmShell 中现有 1500ms 后才首次启动 RPC selection 的职责，改为只承接后台完整测速或新链重选。
- 钱包恢复后如果实际 chain 与首屏初始 chain 不同，对新链重新执行 quick selection；旧链结果不得覆盖新链业务 client。
- 保持 HTTP/WSS 使用同一套排序、冷却和敏感配置防泄漏规则。

### 预计落点

- `src/app/layout/AppShell.tsx`
- `src/ecosystems/evm/EvmShell.tsx`
- `src/ecosystems/evm/runtime/rpc-selection-runtime.ts`
- `src/ecosystems/evm/domains/rpc/rpc-selector.ts`
- `tests/unit/app-shell.test.tsx`
- `tests/unit/app-shell-future-evm-network.test.tsx`
- `tests/unit/rpc-selector.test.ts`

### 验收标准

- 正常节点下，EVM 首屏结束 Loading 前已经产生当前链的可用 startup RPC 排序。
- quick probe 与 EvmShell chunk 并行加载，不把 EVM runtime 静态引入 App 入口。
- 单个或全部节点超时不会让 Loading 超过约定总截止时间。
- 页面显示后完整 4 样本测速仍会执行，并能更新后续业务请求排序。
- 首轮 RouteFi/余额/allowance 请求使用 quick selection 结果或明确的超时 fallback，不与未完成的完整测速争抢启动顺序。
- WSS quick probe 正确关闭临时 socket，完整测速继续复用单个 probe socket 完成 4 次采样。

## 阶段四：缩短正式询价防抖

### 实现内容

- 将 `QUOTE_DEBOUNCE_MS` 从 200ms 调整为 100ms。
- 保持冷币对一次输入 burst 的首个有效金额 0ms leading quote。
- 保持同一 burst 的后续编辑和已有可用 Rate 的热输入使用 trailing debounce，只缩短等待值，不改请求去重和过期响应隔离。
- 保持 `COLD_QUOTE_BURST_WINDOW_MS = 400`；该值只判断是否属于同一次连续输入，不是实际等待时间。
- debounce 只作用于金额变化触发的 RouteFi 报价；已有可用 Route 时触发 `quoteRoute*`，没有可用 Route 时提升 `quoteBest*` 路径发现。
- 保持 RouteFi 报价使用独立 direct `eth_call`、显式 `batch: false` 和 1500ms 活跃刷新周期。
- 同步更新 `project-rules.md`、`project-status.md`、`routefi-onchain-integration.md`、`completed-work.md` 中的 200ms 当前事实；完成前计划文件是唯一待实现说明，固定规则不得提前写成已完成。

### 验收标准

- 冷币对首个有效金额仍立即请求。
- 连续键入时只在最后一次输入后约 100ms 触发 trailing quote，不为每个字符发起正式询价。
- 旧请求响应不能覆盖更新后的金额和 quote key。
- 1500ms 活跃刷新保留；Route 已就绪时周期请求必须是 `quoteRoute*`，不得每 1500ms 重跑 `quoteBest*`。

## 阶段五：拆分路径发现与固定路径报价

### 当前问题

当前普通 Swap 的 Seed、正式金额刷新和缺少可执行报价时的提交补询价，都会进入 `quoteBestExactInput/quoteBestExactOutput`。`quoteBest*` 需要搜索并比较候选路线，把它放在连续输入和 1500ms 活跃刷新链路中，会反复支付路径发现成本，用户能够感知金额更新延迟。

`quoteRouteExactInput/quoteRouteExactOutput` 已存在于 QuoteEngine ABI，但普通 Swap 尚未使用。它们接收一条已知 Route，只需在固定路径上重新计算当前金额，更适合承担输入后的高频真实报价；其结果仍来自链上 `eth_call`，不是前端按比例推算。

### 两级报价职责

#### 路径发现：`quoteBest*`

- Exact Input 使用 `quoteBestExactInput`，Exact Output 使用 `quoteBestExactOutput`；两种方向分别发现和缓存 Route，不互相冒用。
- 没有有效金额时，沿用首屏延迟与 browser idle 的 Seed 机制提前发现默认编辑方向的 Route；Seed 返回的 Preview/Rate 仍只用于展示，但返回的 Route 可以进入路径缓存。
- 用户已有金额但当前上下文没有可用 Route 时，取消剩余 debounce 并立即提升一次与当前方向、当前金额一致的 `quoteBest*`；返回结果同时完成三件事：显示当前真实数量、写入 executable snapshot、写入/更新路径缓存，不再紧接着调用 `quoteRoute*`。
- 有可用 Route 后，`quoteBest*` 退出连续输入和每 1500ms 刷新主链路，只在以下情况重新发现：
  - chain、tokenIn、tokenOut、Exact Input/Output、feeMode、slippage 或 RouteFi config identity 改变；
  - 当前目标金额相对该 Route 的 discovery amount 超出 `1/4～4 倍`区间；
  - Route 达到 soft expiry，需要后台验证是否仍为最优；
  - Route 达到 hard expiry，或者 `quoteRoute*` 返回失败、空 Route、Route hash 不一致或不可用原因；
  - 用户显式重试报价。
- 金额超出 discovery amount 的 `1/4～4 倍`但 Route 尚未 hard stale 时，前台仍先用当前 Route 执行 `quoteRoute*`，后台并行 `quoteBest*`；只有 Route 缺失、hard stale 或 fixed-route 调用失败时，路径发现才进入阻断链路。
- soft expiry 第一版采用 15 秒：继续使用当前 Route 做前台 `quoteRoute*`，同时后台单次 `quoteBest*`，不得阻塞金额显示。
- hard expiry 第一版采用 60 秒：旧 Route 只能保留最后展示值，不得再生成新的 executable snapshot；必须先取得新的 `quoteBest*`。
- 后台 `quoteBest*` 返回相同 Route hash 时只刷新 discovery 时间和基准；返回更优的新 Route 时原子替换路径记录。若返回上下文仍等于当前金额，可直接应用其真实数量；否则只更新 Route，不覆盖用户当前数量，随后由当前 key 的 `quoteRoute*` 接管。

#### 数量更新：`quoteRoute*`

- 已有可用 Route 后，Exact Input 金额变化调用 `quoteRouteExactInput`，Exact Output 金额变化调用 `quoteRouteExactOutput`。
- `quoteRoute*` 参数必须包含当前精确金额、当前 slippage、feeMode 和已发现 Route；结果必须验证 `ok`、Route 非空及 Route hash 与请求 Route 一致。
- 成功结果更新预估支付/收到数量、`amountOutMin`/`maxAmountIn`、Preview 和 executable snapshot；不得退化为只更新 UI 比例。
- 连续输入遵循阶段四的 100ms trailing debounce，冷输入在 Route 已就绪时允许 0ms leading `quoteRoute*`；同 key 请求必须 in-flight 去重，旧 key 响应不得覆盖新金额。
- 页面可见且存在有效金额时，每 1500ms 周期刷新只调用 `quoteRoute*`。路径 soft refresh 由独立低频 `quoteBest*` 任务负责，两者失败隔离，不能让慢速路径发现阻塞固定路径数量刷新。
- `quoteRoute*` 失败时保留最后一次数值作为 stale 展示并清除 executable 标记，立即提升同上下文 `quoteBest*`；不得自动改用 Rate 生成可执行边界。

### 路径缓存模型

- 新增 RouteFi Swap 专用、有界内存 LRU，第一版最多 64 条，不写入 localStorage。
- 路径上下文键至少包含：
  - `chainId`；
  - 标准化后的 `tokenIn/tokenOut` 方向；
  - `quoteSide`；
  - `feeMode`；
  - `slippageBps`；
  - `feeConfigVersion` 与 QuoteEngine/config identity。
- 路径记录至少包含 `route`、`routeHash`、`discoveryAmount`、`discoveredAt`、`lastValidatedAt` 和来源请求 key。
- account 不参与 Route 路径缓存键，但 executable snapshot 仍必须按 account 隔离；RouteFi 将来若增加 account-sensitive 参数，必须升级 cache schema 并把相应身份加入键。
- 不对 V2/V3/V4/Infinity Route 做前端反转、重编码或池子数学推演；只保存并原样传回 QuoteEngine。这样既避免恢复已废弃的 V4 流动性管理，也避免前端错误解释 adapterData。

### 请求协调与竞争处理

- 分别建立 `best-route discovery` 与 `fixed-route quote` 两类 in-flight coordinator，禁止只用币对 key 混在同一个 Promise Map。
- `quoteBest*` key 必须包含完整 discovery context 与 discovery amount；`quoteRoute*` key 还必须包含 Route hash 和当前精确金额。
- 同 key 的页面刷新、点击提交和立即提升复用同一 Promise；请求完成或失败后清理。
- 后台 `quoteBest*` 与前台 `quoteRoute*` 可以并行，但写回必须比较上下文版本：新 Route 不能被旧 Route 的迟到结果覆盖，旧金额结果不能覆盖新金额。
- 输入 effect 的取消只阻止过期 UI 写回，不得中止已经被提交边界接管的共享请求。

### 建议时序

```text
选择币对、没有金额
  → idle quoteBest* 发现 Route
  → 缓存 Route + 30 秒 Rate + 2.5 秒 display Preview

用户输入/修改金额
  → 立即使用 Rate 做无阻塞展示（仅 display）
  → 当前方向有可用 Route？
      → 是：0/100ms 后 quoteRoute*，更新真实数量和 executable snapshot
      → 否：立即 quoteBest*，一次完成路径发现、真实数量和 snapshot
  → Route soft stale 或金额跨度过大？
      → 后台 quoteBest*，不阻塞当前 quoteRoute* 展示

1500ms 活跃刷新
  → quoteRoute* 更新固定 Route 的真实数量
  → quoteBest* 只按 soft expiry/失效条件低频重发现
```

### 预期体验与验证边界

- 新币对首次仍然必须承担一次 `quoteBest*` 路径发现延迟，不能承诺完全消除；首屏 Seed 的目的就是尽量在用户输入前完成这一次慢调用。
- Route 已准备后，用户看到的第一帧数量来自 30 秒 Rate 的本地 display estimate，随后由更快的 `quoteRoute*` 替换成真实链上数量；连续输入不再反复等待全路径搜索。
- 点击交易若已有 1500ms 内的 fixed-route executable snapshot，不再新增报价等待；没有 fresh snapshot 时也优先提升 `quoteRoute*`，因此“输入后立刻点击”的等待通常只剩一次固定路径调用。
- `quoteRoute*` 理论上减少候选路径搜索，但最终收益仍受 RPC RTT、Route leg 数量和 QuoteEngine 实现影响。开发期必须用同一节点、同一币对、同一金额分别记录 `quoteBest*` 与 `quoteRoute*` 的 p50/p95，不能只凭主观体感宣称完成优化。
- 如果实测 `quoteRoute*` 没有稳定降低调用耗时，仍保留职责拆分和正确性回退，但不得为了达成指标省略 fresh 链上报价、Route hash 校验或提交门禁；应继续从 RPC、合约实现和调用调度定位瓶颈。

### 预计落点

- `src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source.ts`：增加固定 Route Exact Input/Output 的强类型调用与结果校验。
- `src/ecosystems/evm/domains/quotes/quote-polling.ts` 或新增 RouteFi Swap request coordinator：拆分 discovery 与 fixed-route in-flight。
- `src/ecosystems/evm/features/swap/quote/routefi-route-cache.ts`：新增有界 Route LRU、soft/hard freshness 和金额漂移判断。
- `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`：Seed 成功后写入 Route 路径缓存。
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`：优先执行 `quoteRoute*`，按条件后台重发现 `quoteBest*`。
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`：维护 route context version、展示态和 executable 状态隔离。

### 验收标准

- 新币对或新报价方向首次只需一次 `quoteBest*`；同一结果直接显示当前金额并写入 Route，不紧接一次重复 `quoteRoute*`。
- Route 就绪后连续修改金额和 1500ms 活跃刷新只调用对应的 `quoteRoute*`，不会为每个金额重新执行 `quoteBest*`。
- Exact Output 确实调用 `quoteRouteExactOutput`，不得复用 Exact Input 的 Route 或误调 `quoteRouteExactInput`。
- soft refresh 不阻塞当前数量，hard stale Route 不能生成 executable snapshot。
- 金额超出 discovery amount 的 `1/4～4 倍`范围会触发后台或阻断式重发现；新 Route 只在上下文匹配时覆盖当前数量。
- V2、V3、V4/Infinity 等 Route 均以不透明数据原样复用；固定 Route 不可用时能够自动回退一次 `quoteBest*`，不出现无限互相重试。
- 开发日志分别记录 `quote-best` 与 `quote-route` 的 duration、routeHash、触发原因和复用类型，可以比较 p50/p95；生产构建不输出调试日志。

## 阶段六：正式报价共享与快速提交

### 当前问题

RouteFi 点击提交流程仍可能进入 `refreshExecutablePreview()` 重新询价，即使页面已经持有与当前金额匹配的真实 RouteFi 报价。阶段五虽然把高频更新切换为 `quoteRoute*`，但如果提交边界不识别 fixed-route snapshot，用户点击后仍会退回慢速 `quoteBest*`，无法获得完整的体验收益。

当前 `isPreviewFresh` 只校验 preview/executable key 和 Loading 状态，没有记录正式报价的返回时间、请求账户和提交复用期限；2.5 秒 preview cache 也只保存展示数据，不能作为可执行报价复用。

### 正式报价快照

- 正式 RouteFi quote 成功后生成独立的 executable quote snapshot，至少记录：
  - `requestKey`；
  - `chainId`；
  - `account`；
  - `sourceId`；
  - 完整 `quoteResult`；
  - `routeHash`；
  - `receivedAt`；
  - `feeConfigVersion`。
- snapshot 接受与当前精确金额匹配的真实 RouteFi `quoteBest*` 或 `quoteRoute*` 成功结果；不接受 display Seed Preview、Rate、本地 estimate 或运输失败后保留值。
- snapshot 额外记录 `quoteKind: 'best' | 'route'`、Route path context version 和 Route discovery hard expiry，用于阻止旧路径结果提交。
- snapshot 只保存在当前页面/运行时内存，不进入 localStorage；切链、切账户、切代币、切方向、修改金额/滑点/feeMode/config 后立即失效。
- 第一版提交复用窗口采用 1500ms，与当前主动 quote 刷新周期一致；时间从真实响应成功写入 snapshot 时计算，不从请求开始时间计算。

### 提交复用门禁

点击交易时，只有同时满足以下条件才允许跳过新的 RouteFi quote：

- 当前 source 为 RouteFi；
- chain、account、tokenIn、tokenOut 完全一致；
- Exact Input/Output 方向与编辑侧一致；
- 输入或目标输出金额一致；
- slippage、feeMode、feeConfigVersion 一致；
- snapshot requestKey 与当前 quote key 一致；
- RouteFi raw result 为 `ok`，route 非空，routeHash 与当前路径记录及 snapshot 一致；
- 当前路径未达到 hard expiry；
- snapshot 年龄不超过 1500ms；
- 当前不是 estimate-only、previewLoading 或上下文切换状态。

任一条件不满足时只发起一次新的真实 RouteFi quote。现有提交上下文校验继续保留，异步期间用户修改金额、代币或钱包时，旧结果不得继续构造或发送交易。

### 同 key in-flight 请求协调器

- 复用阶段五的两类协调器；提交优先接管当前 key 的 `quoteRoute*` Promise，只有没有可用 Route 时才接管或新建 `quoteBest*` Promise。
- coordinator key 至少包含 `chainId + normalized account + requestKey + source/config identity`；fixed-route key 还必须包含 Route hash/path version。
- 同 key 已有请求时，页面刷新、点击提交和立即提升逻辑复用同一个 Promise，不再调用第二次 QuoteEngine。
- 请求成功或失败后从 in-flight Map 清理；不同 key、不同账户或不同 RouteFi 配置绝不复用。
- UI 输入 effect 的取消只负责阻止过期结果写回当前页面，不能无条件中止已被提交边界接管的同 key 请求；协调器需要区分“调用者取消写回”和“底层请求可中止”，避免提交等待的共享请求被旧 effect abort。
- 旧 key 请求允许自然结束，但只能进入其自身缓存/观测，不得覆盖新上下文。

### 点击提升询价

- 用户在 100ms debounce 尚未结束时点击交易，立即取消剩余等待；有 Route 时提升当前 key 的 `quoteRoute*`，无 Route 时提升 `quoteBest*`，不再等待 debounce。
- 当前 key 已经 in-flight 时直接等待对应的共享 Promise。
- 当前 key 有满足复用门禁的 executable snapshot 时直接进入 final quote 构造，不重新询价。
- 只有 estimate 或没有真实报价时，点击触发唯一一次 RouteFi 真实报价，成功后自动继续构造交易，不要求用户再次点击。

### 提前准备提交上下文

- fresh 正式报价返回后，结合阶段二已经准备的 raw allowance，提前判定 approve/swap readiness，并准备与当前 snapshot 绑定的 final-quote 输入上下文。
- 可以提前完成不会产生钱包交互、且不会在每个 1500ms polling 周期重复放大的轻量检查；不得在每次周期 quote 后无条件执行完整 static simulation 和 `estimateGas`。
- 余额、allowance、route 和金额的最终检查仍在点击提交边界执行；Gas price、static simulation、`estimateGas` 和原生币 Gas 资金检查继续保持最终门禁。
- 不需要授权时，fresh snapshot 可直接进入 swap 准备；需要授权时复用提前 allowance 判断进入授权流程。
- 非原子授权确认可能持续数秒，确认后不得复用授权前 snapshot：当前 Route 未 hard stale 时优先重新执行一次 `quoteRoute*`，失败或 hard stale 才执行 `quoteBest*`，然后重建 final quote。
- EIP-5792 原子 Approve + Swap 仍使用同一份 fresh snapshot 构造批量交易，并保留 capability、余额和最终模拟门禁。

### 推荐提交决策顺序

```text
点击交易
  → 校验钱包、链、金额和阻断状态
  → fresh executable snapshot 可用？
      → 是：复用正式报价
      → 否：同 key fixed-route quote 正在进行？
          → 是：等待共享 Promise
          → 否：当前 Route 可用？
              → 是：取消 debounce，立即 quoteRoute*
              → 否：立即 quoteBest* 发现 Route 并取得当前金额报价
  → 构建/复查 final quote 与 allowance
  → 余额、static simulation、estimateGas、Gas 资金门禁
  → 授权、原子批量或 Swap 钱包请求
```

### 预计落点

- `src/ecosystems/evm/domains/quotes/quote-polling.ts` 或阶段五新增的 RouteFi Swap request coordinator。
- `src/ecosystems/evm/domains/quotes/quote-source.ts`：补充不污染通用 source 的正式报价 provenance 类型时使用。
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`：维护 executable snapshot、freshness 与点击提升入口。
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`：正式 quote 成功后写入 snapshot，统一过期结果隔离。
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`：按 snapshot/in-flight/new quote 三段决策，不再无条件 refresh。
- `src/ecosystems/evm/features/swap/page/use-swap-submit.ts`：保持提交防重入并接入当前 quote coordinator。
- 新增 focused unit tests，必要时补充 Playwright 快速输入立即提交场景。

### 验收标准

- 页面已经存在不超过 1500ms、路径未 hard stale 且上下文完全匹配的真实 `quoteBest*`/`quoteRoute*` 时，点击提交不产生第二次 QuoteEngine 请求。
- 页面同 key quote 尚未返回时点击提交，只发生一次底层 QuoteEngine 调用，提交等待并复用该结果。
- 100ms debounce 未到时点击提交会立即发起 quote，不等待剩余 timer。
- 只有 estimate 时点击可以在取得真实 quote 后自动继续，无需第二次点击；真实 quote 失败时绝不构造或发送交易。
- 切账户、切链、切币、换方向、修改金额/滑点/feeMode/config 后，旧 snapshot 和旧 Promise 都不能放行提交。
- snapshot 超过 1500ms 时必须重新真实报价：优先 `quoteRoute*`，只有 Route 缺失、hard stale 或固定 Route 失败时才 `quoteBest*`；授权确认后遵循同一规则。
- 复用正式报价不会跳过 allowance、余额、static simulation、estimateGas、Gas 资金和钱包链检查。
- quote/submit 日志能够区分 `snapshot-reused`、`inflight-reused`、`promoted` 和 `fresh-requested`，生产构建不输出调试日志。

## 测试与质量门禁

### 单元测试重点

- 偏好：当前 v2 偏好读写正常，旧迁移入口完全移除。
- allowance：提前读取、in-flight 去重、上下文隔离、原生币跳过、金额变化只比较不重读、提交前复查。
- AppShell：模块与 quick probe 并行、成功后放行、超时放行、失败 fallback、切链重新选择、卸载后不写回。
- RPC selector：1 样本 quick 模式与 4 样本完整模式互不破坏，HTTP/WSS 超时资源清理正确。
- quote policy：冷输入 0ms、热输入 100ms、400ms burst 判定及旧 timer 取消。
- Route cache：Exact Input/Output 和方向隔离、金额 `1/4～4 倍`边界、15 秒 soft/60 秒 hard expiry、LRU 上限、配置切换失效、V4/Infinity Route 不透明透传。
- RouteFi 调用选择：首次 `quoteBest*` 不重复跟随 `quoteRoute*`、Route 就绪后使用对应 `quoteRouteExactInput/quoteRouteExactOutput`、fixed-route 失败单次回退 `quoteBest*`、新旧 path version 竞态隔离。
- quote coordinator：discovery/fixed-route 两类同 key Promise 复用、不同 Route hash/账户/配置隔离、调用者取消不误伤提交接管、完成后清理。
- submit fast path：fresh `quoteBest*`/`quoteRoute*` snapshot 复用、过期优先 fixed-route 重询价、debounce 点击提升、estimate 点击后自动继续、授权后强制刷新和所有最终门禁保留。
- 性能基线：对相同 RPC、币对、方向、金额与 Route 记录 `quoteBest*`/`quoteRoute*` duration，验证日志分类和统计脚本不进入生产输出。

### 执行命令

```text
pnpm lint
pnpm test:unit
pnpm check:rpc-config
pnpm check:i18n
pnpm build
pnpm check:prod-logs
pnpm check:first-screen-runtime
```

完成后再通过本地 `pnpm dev` 与 Chrome 验证首屏 Loading、RPC 选择、提前授权状态和连续输入询价时序。涉及首屏边界与交易按钮状态，最终建议追加执行相关 Playwright E2E；若全量交付则执行 `pnpm check:full`。

## 执行顺序与提交策略

1. 删除旧偏好迁移并完成对应测试。
2. 实现 RPC startup quick selection 和首屏门禁，先稳定首轮 RPC 来源。
3. 拆分并提前 allowance readiness，确保其使用已选 RPC。
4. 将 debounce 改为 100ms，并更新当前规则文档。
5. 先增加 `quoteBest*`/`quoteRoute*` 调用耗时分类和基线测试，再实现 Route cache、两类 coordinator 与 path version 竞态隔离。
6. 将连续输入和 1500ms 活跃刷新切换为 fixed-route `quoteRoute*`，完成 soft/hard 重发现与失败回退。
7. 建立 executable snapshot，再改造提交快速路径、点击提升和授权后 fixed-route 刷新逻辑。
8. 运行完整门禁并用 Chrome 验证“首次路径发现”“Route 就绪连续输入”“输入后立即点击”“询价中点击”“fresh 报价后点击”“授权后点击”六种真实时序，并汇总同条件 `quoteBest*`/`quoteRoute*` p50/p95。
9. 仅提交本计划范围内的代码、测试和文档，不混入工作区其他改动。

完成后删除本计划文件，并把最终结果同步到 `project-status.md`、`completed-work.md`、`frontend-reuse-guide.md`、`rpc-node-management.md` 和 `routefi-onchain-integration.md`。
