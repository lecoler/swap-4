# Swap 首屏与交易就绪体验优化计划

更新时间：2026-07-18

状态：已确认，等待执行

## 目标

本计划只覆盖以下四项已确认工作：

1. 删除尚未上线项目不需要的旧用户偏好迁移。
2. 提前读取 ERC-20 allowance，避免正式报价已经显示后交易按钮才切换为授权状态。
3. 将 RPC 快速测速纳入 EVM 首屏 Loading 边界，确保首轮链上业务读取优先使用已筛选节点。
4. 将 EVM 正式询价的热输入 trailing debounce 从 200ms 缩短为 100ms。

V2/V3/V4 本地预估模型、池子发现和 RouteFi 路线复用仍在讨论，不纳入本计划，避免未定方案混入本轮执行。

## 固定边界

- 不改变普通 Swap 由 RouteFi 发现最优路线、按 fresh 固定 Route 提交的职责边界。
- display-only estimate、缓存 Rate 和任何提前读取结果不得生成 executable key、最终 calldata 或直接用于广播。
- 正式提交前继续执行 fresh quote、allowance、余额、模拟和 Gas 检查；提前授权读取只优化按钮就绪时间，不替代提交门禁。
- RPC 首屏只等待有严格总时限的快速测速；现有 4 样本完整测速继续保留，但转入页面显示后的后台阶段。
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

目前 `AppShell` 加载完 EvmShell 就结束 Loading；RPC selection 在 EvmShell 挂载后通过 idle 任务延迟启动。首轮 Seed、余额、Handler 或正式 quote 可能先使用配置顺序节点，再在测速完成后切换排序。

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
- 首轮 RouteFi/Handler/余额/allowance 请求使用 quick selection 结果或明确的超时 fallback，不与未完成的完整测速争抢启动顺序。
- WSS quick probe 正确关闭临时 socket，完整测速继续复用单个 probe socket 完成 4 次采样。

## 阶段四：缩短正式询价防抖

### 实现内容

- 将 `QUOTE_DEBOUNCE_MS` 从 200ms 调整为 100ms。
- 保持冷币对一次输入 burst 的首个有效金额 0ms leading quote。
- 保持同一 burst 的后续编辑和已有可用 Rate 的热输入使用 trailing debounce，只缩短等待值，不改请求去重和过期响应隔离。
- 保持 `COLD_QUOTE_BURST_WINDOW_MS = 400`；该值只判断是否属于同一次连续输入，不是实际等待时间。
- 保持 RouteFi quote 与 Handler 当前价两个独立 direct `eth_call` 和 1500ms 周期刷新，不因金额 debounce 重启 Handler 当前价任务。
- 同步更新 `project-rules.md`、`project-status.md`、`routefi-onchain-integration.md`、`completed-work.md` 中的 200ms 当前事实；完成前计划文件是唯一待实现说明，固定规则不得提前写成已完成。

### 验收标准

- 冷币对首个有效金额仍立即请求。
- 连续键入时只在最后一次输入后约 100ms 触发 trailing quote，不为每个字符发起正式询价。
- 旧请求响应不能覆盖更新后的金额和 quote key。
- 1500ms 周期刷新和 Handler 当前价调度行为不变。

## 测试与质量门禁

### 单元测试重点

- 偏好：当前 v2 偏好读写正常，旧迁移入口完全移除。
- allowance：提前读取、in-flight 去重、上下文隔离、原生币跳过、金额变化只比较不重读、提交前复查。
- AppShell：模块与 quick probe 并行、成功后放行、超时放行、失败 fallback、切链重新选择、卸载后不写回。
- RPC selector：1 样本 quick 模式与 4 样本完整模式互不破坏，HTTP/WSS 超时资源清理正确。
- quote policy：冷输入 0ms、热输入 100ms、400ms burst 判定及旧 timer 取消。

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
5. 运行完整门禁并用 Chrome 做真实时序验收。
6. 仅提交本计划范围内的代码、测试和文档，不混入工作区其他改动。

完成后删除本计划文件，并把最终结果同步到 `project-status.md`、`completed-work.md`、`frontend-reuse-guide.md`、`rpc-node-management.md` 和 `routefi-onchain-integration.md`。
