# Handler 测税持久化缓存与快速提交协调计划

更新时间：2026-07-20

状态：待执行

## 一、背景与问题

RouteFi 切换代币时会保留用户主动输入金额，并尽快恢复 display estimate 或正式报价。Handler 模拟测税与报价相互独立，因此可能出现以下时序：

1. 新币对的预估数量已经出现；
2. Handler 测税仍在 loading；
3. 自动滑点暂时回退到第三方税率或用户保存的手动滑点；
4. 用户立即点击交易；
5. 交易按临时滑点构造 `amountOutMin`，在 `eth_estimateGas` 阶段因实际税率或输出不足回滚；
6. RPC 未返回可解析的确定性原因时，页面只能显示“Gas 预估失败，请重试”。

当前项目已经具备按单 token evidence 隔离的内存 LRU、fresh/stale/hard-expiry、负缓存和 in-flight 去重，但页面刷新后缓存丢失，且提交逻辑无法等待选币流程已经启动的同一笔测税请求。

本计划基于以下产品判断：

- 代币税率通常不会频繁变化；
- 每次有效选币完成后仍应请求后台更新测税缓存；
- 新代币、缓存缺失或缓存超过交易可信期时，快速点击应等待测税和匹配的新报价后继续，而不是产生 Gas 预估错误；
- 选币、后台刷新和快速提交不得分别触发重复测税；
- 该能力只使用浏览器 IndexedDB，不增加生产后端依赖。

## 二、目标

1. 将成功的 Handler 单 token 测税 evidence 持久化到独立的前端 IndexedDB，并通过轻量 hint 与精确 evidence 两级记录跨刷新恢复。
2. 选币完成后统一发起一次后台刷新请求；hint 用于提前展示和稳定本次 tax preparation 滑点，只有精确 evidence 才能决定交易 readiness。
3. 新代币或不可信缓存下的快速提交等待选币已经启动的同一请求，测税完成后只刷新一次必要报价，再执行 Gas 估算和钱包交易。
4. 通过单飞协调器、短冷却和 latest-context 校验避免重复测税与迟到结果污染。
5. IndexedDB 读取、写入、清理和新增 runtime 不得阻塞 AppShell、Swap 主卡或首屏关键资源，不得增加首屏 RPC 请求。

## 三、非目标

- 不增加服务端数据库、缓存接口或签名服务。
- 不改变 Handler 合约、测税 ABI、固定样本、transfer probe 或 flags。
- 不把测税、RouteFi quote 与其他读取重新合并进 Multicall3 或 JSON-RPC Batch。
- 不用历史税率直接生成 executable snapshot、final calldata 或绕过正式 RouteFi 报价。
- 不持久化 `failed`、`unavailable` 等负结果；现有 15 秒内存负缓存继续保留。
- 不延长 RouteFi executable snapshot 的上下文边界，不允许旧钱包、旧金额或旧 Route 的提交继续执行。
- 不升级、迁移或重构现有 `w.swapCache.v1` RouteFi 路径缓存数据库，避免扩大首屏与路径恢复回归面。

## 四、缓存模型

### 4.1 两级缓存单元与键

继续以单 token evidence 为缓存单元，在组合币对方向税率之前读写。持久层分为轻量 hint 与精确 evidence 两级。

`taxHintKey` 用于选币确认后的提前读取，至少包含：

- `schemaVersion`
- `chainId`
- `targetToken`
- `effectiveAccount`
- `handlerAddress`
- Handler / QuoteEngine / fee config 版本

hint 保存最近一次成功税率摘要及其 `latestEvidenceKey`，只能用于立即展示、选择本次稳定的 tax preparation 滑点和定位精确记录；hint 自身不能把提交状态标记为 trusted。

`exactEvidenceKey` 沿用当前严格键语义，至少包含：

- `schemaVersion`
- `chainId`
- `targetToken`
- `effectiveAccount`
- `simulationMode`
- `routeContextHash`
- `buyRouteHash` / `sellRouteHash`
- `handlerAddress`
- Handler / QuoteEngine / fee config 版本
- 固定 `sampleAmount`
- `transferBps`
- `transferProbe`
- `flags`

钱包地址、模拟模式或 Route Hash 变化必须形成新精确键。断开钱包时以零地址形成的 hint/evidence 不得在连接钱包后作为账户级可信结果复用。只有 hint 指向的 `latestEvidenceKey` 与当前准备完成后的精确键一致，并且精确记录处于交易可信期，才能升级为 trusted。

### 4.2 持久化字段

每条成功 evidence 保存：

- `key`
- 完整键上下文字段
- `result`
- `measuredAt`
- `trustedUntil`
- `displayUntil`
- `lastUsedAt`
- `schemaVersion`

每条 hint 只保存提前展示和定位精确 evidence 所需的最小字段、最近税率摘要、`latestEvidenceKey`、`measuredAt` 与 `lastUsedAt`，不得复制完整 Route 或报价结果。

初始时间策略：

- 精确交易可信期：成功测税后 1 小时；
- 启动参考期：成功测税后 6 小时；
- 展示保留期：成功测税后 30 天；
- 超过展示保留期或结构、配置、地址、Route Hash 校验失败时删除；
- 1 小时、6 小时和 30 天均作为集中常量，并校验时间戳有限、非未来异常值且顺序合法，实施后根据真实失败率和税率变化情况调整，不散落 magic number。

### 4.3 IndexedDB 结构

使用独立数据库 `w.handlerTaxCache.v1`，不触碰现有 `w.swapCache.v1`：

- `evidence` object store 以完整 `key` 为主键；
- `hints` object store 以 `taxHintKey` 为主键；
- 只为 `chainId`、`lastUsedAt` 或低优先级清理所需字段建立最小索引；
- 处理 `versionchange` 主动关闭连接；`blocked`、打开超时或事务失败时必须 settle 并回退当前标签页内存缓存；
- 不引入新依赖。

成功 evidence 仍以内存 LRU 为热层，每链最多 64 条、全局最多 128 条。IndexedDB 是跨刷新持久层，不取代内存快速读取。`lastUsedAt` 持久化必须限频，缓存命中不能每次产生写事务。

## 五、缓存状态与使用边界

### 5.1 `trusted-exact`

hint 指向当前完整精确键、精确 evidence 命中，且测税完成不超过 1 小时：

- 立即展示税率；
- 允许参与自动滑点；
- 允许当前上下文继续报价和提交；
- 选币仍向统一协调器请求低优先级后台刷新；
- 后台测税不阻塞按钮，也不能由点击事件重复触发。

### 5.2 `bootstrap`

无法提升为当前 `trusted-exact`、但测税完成不超过 6 小时的 hint，或完成超过 1 小时但不超过 6 小时的精确 evidence：

- 立即展示历史税率，并保留 loading/刷新状态；
- 允许在 tax preparation 子流程开始时作为一次性 bootstrap 滑点参考，避免税率到达后反复改变 `selectionTaxRoutesKey`；
- 不能把当前提交标记为 trusted，也不能单独授权 executable snapshot 进入 Gas 估算；
- 选币立即请求后台刷新；
- 自动滑点模式下用户点击交易时等待同一个刷新 Promise；手动滑点不新增门禁。

### 5.3 `display-only`

测税完成超过 6 小时但尚未超过 30 天：

- 仅立即展示历史税率及刷新状态；
- 不参与自动滑点、tax preparation 滑点或 executable 交易上下文；
- 选币立即请求后台刷新；
- 自动滑点模式下用户点击交易时等待同一个刷新 Promise。

### 5.4 `missing`

缓存缺失、超过 `displayUntil` 或校验失败：

- 税率行保持“买- 卖- 转-”并显示 loading；
- 选币立即请求后台测税；
- 自动滑点模式下用户快速点击时记录提交意图并等待同一个请求；手动滑点不新增门禁。

### 5.5 刷新结果

- 新结果与当前有效税率相同：只更新缓存时间，不重复刷新报价；
- 新结果改变当前方向税率：更新自动滑点，使旧 executable snapshot 失效，并只请求一次当前金额新报价；
- 后台结果属于旧 selection：允许写入它自己的缓存，但不得更新当前 UI、滑点、报价或提交状态；
- 测税失败：保留历史值仅展示，不允许过期值恢复自动提交；清除排队提交并给出可重试状态，不进入 Gas 估算。

### 5.6 滑点循环依赖约束

当前 `selectionTaxRoutesKey` 包含 `effectiveSlippageBps`，而有效滑点又可能来自 Handler 税率。实施时必须把 tax preparation 使用的滑点从响应式有效滑点中解耦：

- 每个 selection generation 只捕获一次 `taxPreparationSlippageBps`；
- tax preparation 子流程可以等待 hint point read 最多 100ms，命中 6 小时启动参考期内的 hint 时据此捕获，否则使用当时的第三方/手动回退滑点；
- 主 RouteFi quote、本地预估、TokenSelector 关闭和页面交互不得等待这 100ms；
- 捕获后，同 generation 内 hint 或测税结果到达不得仅因有效滑点变化重启 tax preparation；
- 用户正式 quote 仍始终使用最新 `effectiveSlippageBps`，只有 tax preparation lane 使用冻结值；
- Route Hash 真正变化、钱包/代币/链/配置变化或进入新 selection generation 时，才允许准备新的精确 evidence 上下文。

## 六、统一测税协调器与去重

### 6.1 单一入口

选币 Effect、后台更新、缓存恢复和提交等待统一调用同一个协调器，不允许 UI 或 submit runtime 直接另起测税：

```text
selection refresh ─┐
background refresh ├─> requestHandlerTaxRefresh(contextKey)
submit ensure ─────┘                │
                                    └─> shared in-flight Promise
```

### 6.2 单飞规则

- 相同完整 tax key 同时只能有一个 in-flight Promise；
- 币对组合层维护与当前 selection generation、冻结 tax preparation context 对应的 readiness Promise，提交可以直接等待它；
- 继续复用现有单 token `inFlightTaxes`，组合层不得破坏批量测税；
- 同一批包含的 token 共享一次 Handler batch；
- A → B → A 快速切换时，A 尚未完成则复用 A 的 Promise；
- 同 key 成功完成后设置 30 秒刷新冷却，冷却内再次选择仍经过协调器，但直接消费刚完成结果，不重复上链；
- 冷却只防止 UI/Effect 抖动造成的重复请求，不改变 1 小时精确交易可信期；
- Promise settle 后按 identity 清理 in-flight，旧 Promise 不得删除新一代请求。

### 6.3 选币刷新语义

每次有效 selection 完成都必须调用“请求刷新”，但调用协调器不等于必然产生新 RPC：

- in-flight 命中时复用；
- 30 秒冷却命中时视为本次刷新已满足；
- 其他情况启动一次后台测税；
- Route/context 真正变化形成新键时允许新请求；仅响应式 `effectiveSlippageBps` 更新不得让同一 generation 重复测税。

## 七、快速提交协调

### 7.1 提交规则

- 自动滑点开启且当前税率为 `trusted-exact`：按缓存税率形成的当前滑点和 executable snapshot 正常提交，后台刷新不阻塞；
- 自动滑点开启且当前税率为 `bootstrap`、`display-only`、`missing` 或正在进行必需刷新：点击后不调用第二次测税，也不立即执行 `eth_estimateGas`；
- 记录一次性提交意图，按钮显示“正在确认税率”；
- 等待 selection 已创建的同 context Promise；
- 测税完成后重新计算有效滑点；
- 如果 quote key 变化，失效旧 executable snapshot，只刷新一次当前金额报价；
- 新报价与当前 chain、钱包、币对、金额、方向、fee config、滑点完全匹配后，才执行 Gas 估算并拉起钱包。
- 手动滑点模式不增加测税提交门禁；测税继续后台刷新，交易按用户明确设置的滑点和既有 Gas 估算规则执行，不得暗中覆盖手动设置。
- 排队提交最多等待 15 秒；超时后清除提交意图并提示重试，共享测税请求可以继续后台完成并写缓存，后续点击仍优先复用未结束的同 key Promise。

### 7.2 取消与 latest-wins

等待期间发生以下任一变化必须取消提交意图：

- chain、钱包账户变化；
- 输入或输出代币变化；
- 主动金额或 quoteSide 变化；
- 滑点、feeMode、fee config 或 RouteFi contract identity 变化；
- selection generation 或 Route context 变化；
- 用户再次提交由现有提交锁去重，不建立第二个排队意图。

取消后后台测税可以继续完成并写缓存，但不得继续 Gas 估算或拉起钱包。

### 7.3 后台结果与正在提交

- 后台刷新在 Gas 估算前返回且税率变化：重建一次报价上下文后继续；
- `eth_estimateGas` 已开始后冻结本次认领的完整提交上下文，异步结果只更新后续交易缓存；
- 仍由 `eth_estimateGas` 做最终链上可执行性校验，不新增最终 `eth_call`；
- 使用 `trusted-exact` 快速提交时，如果 Gas 估算出现 `INSUFFICIENT_OUTPUT`，或 RPC 只返回无法分类的确定性估算回滚，并且同 context 后台测税仍在执行，则等待该现有 Promise；只有税率/有效滑点或 quote key 确实变化时，重新询价并重试一次 Gas 估算；
- 上述恢复不得启动第二次测税，不得对相同 quote key 循环重试；后台税率未变化或单次重试仍失败时保留对应错误；
- 可解析的 `INSUFFICIENT_OUTPUT` 保留专用滑点提示，未知 GasCap/运输层错误继续走既有节点 fallback，不得误触发测税恢复。

## 八、加载与性能约束

本功能不得为了持久化缓存严重拖慢应用加载，实施时必须满足以下边界：

1. 不在 AppShell、EvmShell 或 Swap 首屏挂载阶段全量 hydrate 测税缓存。
2. `w.handlerTaxCache.v1` 读取 runtime 保持为独立小型动态边界；只有 RouteFi 确认选择出需要测税的非常用代币后才加载，Handler 链上模拟 runtime 继续保持后置动态导入。
3. 不把 IndexedDB 模块静态引入通用 Header、Footer、token list、榜单、钱包或 Swap 主卡初始 chunk。
4. 缓存查询先按当前 `taxHintKey` point read，精确 Route context 就绪后再按 `latestEvidenceKey`/当前 exact key point read；禁止选币时扫描全部 object store 或反序列化全库。
5. hint point read 只允许 tax preparation 子流程等待最多 100ms；主路径、本地预估、TokenSelector 关闭和主报价立即并行继续。100ms 后按 miss 捕获本 generation 的 fallback tax preparation 滑点，迟到 hint 不得重启同 generation 的 tax preparation。
6. 缓存命中后先写入内存/UI，再以低优先级请求后台更新；不得等待数据库写事务后才显示税率或继续提交。
7. 测税完成后先解析并提交内存状态，IndexedDB 写入进入单 writer queue，调用方不 await 持久化事务。
8. LRU/30 天清理放到写后 idle 或低优先级任务中分批进行，不进入首个缓存读取和快速提交关键路径；`lastUsedAt` 最多每条每 60 秒持久化一次。
9. 数据库不可用、打开/blocked 超时、事务失败或浏览器不支持时立即回退现有内存 LRU，不重试风暴、不阻塞测税和交易；所有 open/read/write Promise 必须有最终 settle 路径。
10. 不因缓存新增任何独立 RPC 探针；选币最多产生协调器批准的一次测税刷新。
11. 不新增同步 JSON 序列化大对象；单条 evidence point write，限制每链最多 64 条、全局最多 128 条并按 `lastUsedAt` 回收。
12. 新增开发期有界时序：记录 tax runtime load、IDB point read、cache state、refresh start/finish、submit wait 和 wallet request；生产构建继续剔除开发日志。

性能验收：

- 冷启动未进入需要测税的 RouteFi 币对时，不打开 `w.handlerTaxCache.v1`、不加载测税持久化 runtime、不新增 RPC；
- 首屏 runtime 边界检查继续通过，Swap 初始 chunk 不回流 Handler tax 持久化实现；
- hint 读取超过 100ms、精确 evidence 读取失败或数据库打开失败均不能阻塞报价，下一阶段直接按 miss/非 trusted 继续；迟到结果只有在上下文仍匹配且没有更新 evidence 时才允许更新展示或内存缓存；
- 单次选币同 tax key 的 Handler 模拟调用次数最多为 1；
- 快速提交等待复用该调用，总调用次数仍为 1；
- IndexedDB 写入和清理不进入钱包弹窗前的 await 链。
- 排队提交在 15 秒内必须完成继续或退出，不得无限 loading。

## 九、实施步骤

### 阶段 1：独立 Handler Tax IndexedDB 基础设施

- 新增按需打开的 `w.handlerTaxCache.v1`，包含 `hints` 与 `evidence` stores；
- 不修改 `w.swapCache.v1`、RouteFi route cache 或其 BigInt probe；
- 实现 point read、异步单条写入、限频 touch、低优先级清理和错误回退；
- 补充首次创建、`versionchange`、blocked/open settle、事务失败和内存回退测试。

### 阶段 2：持久化测税 evidence

- 扩展现有 `handler-tax-result-cache` 为内存热层 + IndexedDB 持久层；
- 保持现有完整缓存键和每链 64 条 LRU；
- 实现 hint/exact point read、成功结果异步写入、1 小时 trusted-exact、6 小时 bootstrap、30 天 display-only 和低优先级清理；
- 保证负缓存不持久化；
- IndexedDB 命中结果附带明确 freshness/readiness，而不是只用 `fresh/stale` 二态混用展示与交易权限。

### 阶段 3：稳定 tax preparation 上下文

- 从响应式 `effectiveSlippageBps` 中拆出每个 selection generation 只捕获一次的 `taxPreparationSlippageBps`；
- tax preparation lane 最多等待 hint 100ms，主 selection/quote lane 不等待；
- hint 迟到或 Handler 税率变化不得让同 generation 仅因滑点变化重复准备 Tax Route；
- 精确 Route/context 真正变化仍按新 exact key 触发一次必要测税。

### 阶段 4：统一刷新协调器

- 将 selection、Effect、后台更新和 submit ensure 收敛到单一请求入口；
- 对相同 token evidence 复用现有 `inFlightTaxes`；
- 增加 pair/selection readiness Promise，允许 submit runtime 直接等待；
- 增加 30 秒完成冷却和 generation/identity 防迟到覆盖；
- 确保同一次 batch 不因多个消费者重复启动。

### 阶段 5：选币缓存恢复与后台刷新

- 选币确认后立即按需加载小型缓存 reader 并读取 hint，Tax Route 准备完成后再 point read 当前 exact evidence；
- trusted-exact 命中立即恢复自动滑点，bootstrap 只稳定 tax preparation 并等待精确确认，display-only 只恢复展示；
- 每次 selection 调用刷新协调器；
- 新测税与缓存相同不重新报价，税率变化只触发一次 quote context 更新；
- 保持税率行已有 loading 和固定占位布局。

### 阶段 6：快速提交等待

- 为 submit readiness 增加 tax readiness，不把普通 `handlerTaxLoading` 粗暴作为全局按钮禁用条件；
- 自动滑点下 bootstrap/display-only/missing 状态点击后建立一次性提交意图，手动滑点不新增门禁；
- 复用 selection Promise，禁止提交入口调用第二次模拟测税；
- 测税后按最终滑点取得匹配 executable snapshot，再执行 Gas 估算；
- 补齐 15 秒等待上限、上下文变化取消、提交锁，以及 trusted 后台刷新进行中 Gas 失败时的单次恢复。

### 阶段 7：文档、时序与验收

- 更新 `docs/project-rules.md`，将“测税只保存在内存”替换为本计划最终规则；
- 更新 `docs/routefi-onchain-integration.md`、`docs/project-status.md`、`docs/frontend-reuse-guide.md`；
- 完成后把摘要写入 `docs/completed-work.md`，删除本计划并更新 `docs/plans/README.md`；
- 使用 pnpm 执行定向单测、完整检查和构建边界检查；
- 使用当前 Chrome 验证桌面与移动端快速切币/快速点击，全程不确认或广播真实交易。

## 十、测试矩阵

### 缓存与数据库

- 独立 `w.handlerTaxCache.v1` 首次创建不读取或修改现有 RouteFi `routes` 数据；
- trusted-exact、bootstrap、display-only、display expired 边界；
- hint 不能在 exact key 不匹配时升级为 trusted；
- 钱包、Route Hash、模式、配置版本和 schema 隔离；
- 只持久化 success，不持久化 failed/unavailable；
- 每链 64、全局 128 条 LRU、30 天回收和 `lastUsedAt` 写限频；
- IndexedDB 不可用、open/blocked 不 settle、事务失败时均有界回退内存；
- hint/exact point read，不允许全库读取进入选币路径；
- 时间戳异常、未来时间和不合法 freshness 顺序按失效处理。

### 去重与竞态

- selection Effect 重复执行只调用一次测税；
- selection 与 submit 同时请求复用同一 Promise；
- A → B → A 复用 A in-flight；
- 30 秒内重新选择相同 context 不重复测税；
- Route Hash 或钱包变化必须使用新键并允许新请求；
- 缓存税率改变 `effectiveSlippageBps` 时，同 selection generation 不重复准备 Tax Route 或测税；
- hint 超过 100ms 迟到时不重启当前 generation，下一 generation 可以消费；
- 旧请求只能写自己的缓存，不能覆盖当前页面；
- batch 中每个 token 只出现一次。

### 提交行为

- trusted-exact 缓存命中时立即形成正确自动滑点并允许提交；
- trusted-exact 命中后的后台刷新不阻塞点击；
- 自动滑点下 bootstrap/display-only/miss 快速点击不调用 Gas 估算，按钮显示“正在确认税率”；
- 手动滑点下测税 loading 不新增提交等待，也不修改用户滑点；
- 测税完成后税率未变化时不重复询价；
- 税率变化时只刷新一次报价并只调用一次 Gas 估算；
- 等待期间修改金额、代币、钱包、网络或设置后不拉起钱包；
- 测税失败不使用过期 evidence 继续自动提交；
- trusted-exact 快速提交 Gas 失败且后台刷新进行中时复用该 Promise，税率变化后最多重报价和重试 Gas 一次；
- 后台税率未变化、同 quote key 或单次恢复仍失败时不循环重试；
- 排队提交超过 15 秒退出 loading，后台请求继续写缓存且不重复测税。

### 加载性能

- AppShell/普通页面/Swap 常用币对首屏不加载测税持久化 runtime；
- 首屏无 `handlerTax` IndexedDB 打开和无新增 RPC；
- hint point read 只允许 tax preparation lane 等待 100ms，主 Route/quote 始终并行；
- IDB 慢或失败时预估数量仍可正常出现；
- 持久化写入不延迟 UI 更新、Gas 估算或钱包请求；
- 新增独立 DB 后现有 RouteFi 路径恢复行为和时序不变；
- `pnpm run check:first-screen-runtime`、`pnpm run report:bundle` 和生产构建预算通过。

## 十一、预期改动范围

主要涉及：

- 新增独立 Handler tax IndexedDB 缓存模块
- `src/ecosystems/evm/domains/handler/handler-tax-result-cache.ts`
- `src/ecosystems/evm/domains/handler/handler-tax.ts`
- `src/ecosystems/evm/features/swap/page/handler-tax-runtime.ts`
- `src/ecosystems/evm/features/swap/page/use-handler-tax-effect.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/tx/submit-state.ts`
- 相关单元测试、Swap 页面测试和专项文档

实际实现以现有模块职责为准，不为计划机械新增无必要文件，不引入第三方状态管理或 IndexedDB 依赖。

## 十二、完成标准

- 最近 1 小时内成功测过且精确上下文匹配的代币，可立即恢复税率、自动滑点和 trusted 提交；最近 6 小时结果只作为启动参考，30 天内结果只作分级展示；
- hint 与冻结的 tax preparation 滑点打破 Handler 税率和 `selectionTaxRoutesKey` 的循环依赖，同 generation 不因税率到达重复测税；
- 每次 selection 都请求后台刷新，但相同 context 的并发、重复 Effect、快速回切和 submit 等待不会产生重复测税；
- 新代币或缓存不可信时，快速点击等待已有测税和必要的新报价，不再直接进入失败的 Gas 估算；
- trusted 快速提交遇到后台税率变化时只进行一次有条件恢复，不新增测税或 Gas 重试循环；
- 测税、报价、Gas 估算和钱包请求严格按当前上下文 latest-wins；
- 无严重首屏、切币或交互加载回退，IndexedDB 慢或不可用时功能可降级；
- 全部定向测试、lint、类型检查、构建、首屏 runtime 边界与生产日志检查通过；
- 文档与最终实现一致，计划完成后按项目规则归档。
