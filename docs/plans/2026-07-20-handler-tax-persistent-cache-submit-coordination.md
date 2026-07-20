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

1. 将成功的 Handler 单 token 测税 evidence 持久化到前端 IndexedDB，并在页面刷新或再次访问币对时按精确上下文恢复。
2. 选币完成后统一发起一次后台刷新请求；缓存用于立即展示和在可信期内恢复自动滑点，后台结果负责更新缓存。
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

## 四、缓存模型

### 4.1 缓存单元与键

继续以单 token evidence 为缓存单元，在组合币对方向税率之前读写。沿用当前严格键语义，至少包含：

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

钱包地址、模拟模式或 Route Hash 变化必须形成新键。断开钱包时以零地址形成的 evidence 不得在连接钱包后作为账户级可信结果复用。

### 4.2 持久化字段

每条成功记录保存：

- `key`
- 完整键上下文字段
- `result`
- `measuredAt`
- `trustedUntil`
- `displayUntil`
- `lastUsedAt`
- `schemaVersion`

初始时间策略：

- 交易可信期：成功测税后 6 小时；
- 展示保留期：成功测税后 30 天；
- 超过展示保留期或结构、配置、地址、Route Hash 校验失败时删除；
- 6 小时作为集中常量，实施后根据真实失败率和测税变化情况调整，不散落 magic number。

### 4.3 IndexedDB 结构

将 `w.swapCache.v1` 数据库统一升级到版本 2：

- 保留现有 `routefi` object store 及 `routes` 记录；
- 新增 `handlerTax` object store，以完整 `key` 为主键；
- 为 `chainId`、`lastUsedAt` 或清理所需字段建立最小索引；
- 抽取共享数据库打开逻辑，Route 缓存和测税缓存不得分别用不同版本打开同名数据库；
- 处理 `versionchange` 主动关闭旧连接，`blocked` 或升级失败时回退当前标签页内存缓存；
- 不引入新依赖。

成功 evidence 仍以内存 LRU 为热层，每链最多 64 条。IndexedDB 是跨刷新持久层，不取代内存快速读取。

## 五、缓存状态与使用边界

### 5.1 `trusted`

精确键命中且当前时间小于 `trustedUntil`：

- 立即展示税率；
- 允许参与自动滑点；
- 允许当前上下文继续报价和提交；
- 选币仍向统一协调器请求低优先级后台刷新；
- 后台测税不阻塞按钮，也不能由点击事件重复触发。

### 5.2 `display-only`

精确键命中但超过 `trustedUntil`、尚未超过 `displayUntil`：

- 立即展示历史税率，并保留 loading/刷新状态；
- 不参与自动滑点和 executable 交易上下文；
- 选币立即请求后台刷新；
- 用户点击交易时等待同一个刷新 Promise。

### 5.3 `missing`

缓存缺失、超过 `displayUntil` 或校验失败：

- 税率行保持“买- 卖- 转-”并显示 loading；
- 选币立即请求后台测税；
- 用户快速点击时记录提交意图并等待同一个请求。

### 5.4 刷新结果

- 新结果与当前有效税率相同：只更新缓存时间，不重复刷新报价；
- 新结果改变当前方向税率：更新自动滑点，使旧 executable snapshot 失效，并只请求一次当前金额新报价；
- 后台结果属于旧 selection：允许写入它自己的缓存，但不得更新当前 UI、滑点、报价或提交状态；
- 测税失败：保留历史值仅展示，不允许过期值恢复自动提交；清除排队提交并给出可重试状态，不进入 Gas 估算。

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
- 币对组合层维护与当前 `selectionTaxRoutesKey` 对应的 readiness Promise，提交可以直接等待它；
- 继续复用现有单 token `inFlightTaxes`，组合层不得破坏批量测税；
- 同一批包含的 token 共享一次 Handler batch；
- A → B → A 快速切换时，A 尚未完成则复用 A 的 Promise；
- 同 key 成功完成后设置 30 秒刷新冷却，冷却内再次选择仍经过协调器，但直接消费刚完成结果，不重复上链；
- 冷却只防止 UI/Effect 抖动造成的重复请求，不改变 6 小时交易可信期；
- Promise settle 后按 identity 清理 in-flight，旧 Promise 不得删除新一代请求。

### 6.3 选币刷新语义

每次有效 selection 完成都必须调用“请求刷新”，但调用协调器不等于必然产生新 RPC：

- in-flight 命中时复用；
- 30 秒冷却命中时视为本次刷新已满足；
- 其他情况启动一次后台测税；
- Route/context 真正变化形成新键时允许新请求。

## 七、快速提交协调

### 7.1 提交规则

- 当前税率为 `trusted`：按缓存税率形成的当前滑点和 executable snapshot 正常提交，后台刷新不阻塞；
- 当前税率为 `display-only`、`missing` 或正在进行必需刷新：点击后不调用第二次测税，也不立即执行 `eth_estimateGas`；
- 记录一次性提交意图，按钮显示“正在确认税率”；
- 等待 selection 已创建的同 context Promise；
- 测税完成后重新计算有效滑点；
- 如果 quote key 变化，失效旧 executable snapshot，只刷新一次当前金额报价；
- 新报价与当前 chain、钱包、币对、金额、方向、fee config、滑点完全匹配后，才执行 Gas 估算并拉起钱包。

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
- 可解析的 `INSUFFICIENT_OUTPUT` 保留专用滑点提示，未知确定性回滚不得误触发重复测税。

## 八、加载与性能约束

本功能不得为了持久化缓存严重拖慢应用加载，实施时必须满足以下边界：

1. 不在 AppShell、EvmShell 或 Swap 首屏挂载阶段全量 hydrate 测税缓存。
2. `handlerTax` IndexedDB runtime 继续位于现有 Handler tax 动态导入边界内；只有 RouteFi 选择出需要测税的非常用代币后才加载。
3. 不把 IndexedDB 模块静态引入通用 Header、Footer、token list、榜单、钱包或 Swap 主卡初始 chunk。
4. 缓存查询只按当前精确 key 执行 point read；禁止选币时扫描全部 object store 或反序列化全库。
5. IndexedDB point read 与路径准备并行，不阻塞代币切换、本地预估、TokenSelector 关闭或主报价启动。
6. 缓存命中后先写入内存/UI，再以低优先级请求后台更新；不得等待数据库写事务后才显示税率或继续提交。
7. 测税完成后先解析并提交内存状态，IndexedDB 写入进入单 writer queue，调用方不 await 持久化事务。
8. LRU/30 天清理放到写后 idle 或低优先级任务中分批进行，不进入首个缓存读取和快速提交关键路径。
9. 数据库不可用、升级被阻塞、事务失败或浏览器不支持时立即回退现有内存 LRU，不重试风暴、不阻塞测税和交易。
10. 不因缓存新增任何独立 RPC 探针；选币最多产生协调器批准的一次测税刷新。
11. 不新增同步 JSON 序列化大对象；单条 evidence point write，限制每链最多 64 条并按 `lastUsedAt` 回收。
12. 新增开发期有界时序：记录 tax runtime load、IDB point read、cache state、refresh start/finish、submit wait 和 wallet request；生产构建继续剔除开发日志。

性能验收：

- 冷启动未进入需要测税的 RouteFi 币对时，不打开 `handlerTax` store、不加载测税持久化 runtime、不新增 RPC；
- 首屏 runtime 边界检查继续通过，Swap 初始 chunk 不回流 Handler tax 持久化实现；
- 缓存读取失败或超时不能阻塞报价，下一阶段直接按 miss 继续；
- 单次选币同 tax key 的 Handler 模拟调用次数最多为 1；
- 快速提交等待复用该调用，总调用次数仍为 1；
- IndexedDB 写入和清理不进入钱包弹窗前的 await 链。

## 九、实施步骤

### 阶段 1：共享 Swap IndexedDB 基础设施

- 抽取 `w.swapCache.v1` 统一打开、版本升级、事务完成和错误回退能力；
- 数据库升级到版本 2，保留 `routefi` store 并新增 `handlerTax` store；
- 迁移 RouteFi route cache 使用共享连接，确保已有 Route 数据不丢失；
- 补充升级、`versionchange`、blocked、BigInt probe 和内存回退测试。

### 阶段 2：持久化测税 evidence

- 扩展现有 `handler-tax-result-cache` 为内存热层 + IndexedDB 持久层；
- 保持现有完整缓存键和每链 64 条 LRU；
- 实现 exact point read、成功结果异步写入、6 小时 trusted、30 天 display-only 和低优先级清理；
- 保证负缓存不持久化；
- IndexedDB 命中结果附带明确 freshness/readiness，而不是只用 `fresh/stale` 二态混用展示与交易权限。

### 阶段 3：统一刷新协调器

- 将 selection、Effect、后台更新和 submit ensure 收敛到单一请求入口；
- 对相同 token evidence 复用现有 `inFlightTaxes`；
- 增加 pair/selection readiness Promise，允许 submit runtime 直接等待；
- 增加 30 秒完成冷却和 generation/identity 防迟到覆盖；
- 确保同一次 batch 不因多个消费者重复启动。

### 阶段 4：选币缓存恢复与后台刷新

- selection tax Route 准备完成后并行 point read 当前 evidence；
- trusted 命中立即恢复自动滑点，display-only 命中只恢复展示；
- 每次 selection 调用刷新协调器；
- 新测税与缓存相同不重新报价，税率变化只触发一次 quote context 更新；
- 保持税率行已有 loading 和固定占位布局。

### 阶段 5：快速提交等待

- 为 submit readiness 增加 tax readiness，不把普通 `handlerTaxLoading` 粗暴作为全局按钮禁用条件；
- display-only/missing 状态点击后建立一次性提交意图；
- 复用 selection Promise，禁止提交入口调用第二次模拟测税；
- 测税后按最终滑点取得匹配 executable snapshot，再执行 Gas 估算；
- 补齐上下文变化取消、提交锁和失败恢复。

### 阶段 6：文档、时序与验收

- 更新 `docs/project-rules.md`，将“测税只保存在内存”替换为本计划最终规则；
- 更新 `docs/routefi-onchain-integration.md`、`docs/project-status.md`、`docs/frontend-reuse-guide.md`；
- 完成后把摘要写入 `docs/completed-work.md`，删除本计划并更新 `docs/plans/README.md`；
- 使用 pnpm 执行定向单测、完整检查和构建边界检查；
- 使用当前 Chrome 验证桌面与移动端快速切币/快速点击，全程不确认或广播真实交易。

## 十、测试矩阵

### 缓存与数据库

- 数据库 v1 → v2 升级保留 RouteFi `routes` 数据；
- trusted、display-only、display expired 边界；
- 钱包、Route Hash、模式、配置版本和 schema 隔离；
- 只持久化 success，不持久化 failed/unavailable；
- 每链 64 条 LRU 和 30 天回收；
- IndexedDB 不可用、blocked、事务失败时回退内存；
- exact point read，不允许全库读取进入选币路径。

### 去重与竞态

- selection Effect 重复执行只调用一次测税；
- selection 与 submit 同时请求复用同一 Promise；
- A → B → A 复用 A in-flight；
- 30 秒内重新选择相同 context 不重复测税；
- Route Hash 或钱包变化必须使用新键并允许新请求；
- 旧请求只能写自己的缓存，不能覆盖当前页面；
- batch 中每个 token 只出现一次。

### 提交行为

- trusted 缓存命中时立即形成正确自动滑点并允许提交；
- trusted 命中后的后台刷新不阻塞点击；
- display-only/miss 下快速点击不调用 Gas 估算，按钮显示“正在确认税率”；
- 测税完成后税率未变化时不重复询价；
- 税率变化时只刷新一次报价并只调用一次 Gas 估算；
- 等待期间修改金额、代币、钱包、网络或设置后不拉起钱包；
- 测税失败不使用过期 evidence 继续自动提交；
- 手动滑点模式的既有产品语义不被无关改变。

### 加载性能

- AppShell/普通页面/Swap 常用币对首屏不加载测税持久化 runtime；
- 首屏无 `handlerTax` IndexedDB 打开和无新增 RPC；
- point read 与 Route/quote 并行；
- IDB 慢或失败时预估数量仍可正常出现；
- 持久化写入不延迟 UI 更新、Gas 估算或钱包请求；
- `pnpm run check:first-screen-runtime`、`pnpm run report:bundle` 和生产构建预算通过。

## 十一、预期改动范围

主要涉及：

- `src/ecosystems/evm/features/swap/quote/routefi-route-cache.ts`
- 新增共享 Swap IndexedDB 基础模块
- `src/ecosystems/evm/domains/handler/handler-tax-result-cache.ts`
- `src/ecosystems/evm/domains/handler/handler-tax.ts`
- `src/ecosystems/evm/features/swap/page/handler-tax-runtime.ts`
- `src/ecosystems/evm/features/swap/page/use-handler-tax-effect.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/tx/submit-state.ts`
- 相关单元测试、Swap 页面测试和专项文档

实际实现以现有模块职责为准，不为计划机械新增无必要文件，不引入第三方状态管理或 IndexedDB 依赖。

## 十二、完成标准

- 最近 6 小时内成功测过且精确上下文匹配的代币，可立即恢复税率和自动滑点；
- 每次 selection 都请求后台刷新，但相同 context 的并发、重复 Effect、快速回切和 submit 等待不会产生重复测税；
- 新代币或缓存不可信时，快速点击等待已有测税和必要的新报价，不再直接进入失败的 Gas 估算；
- 测税、报价、Gas 估算和钱包请求严格按当前上下文 latest-wins；
- 无严重首屏、切币或交互加载回退，IndexedDB 慢或不可用时功能可降级；
- 全部定向测试、lint、类型检查、构建、首屏 runtime 边界与生产日志检查通过；
- 文档与最终实现一致，计划完成后按项目规则归档。
