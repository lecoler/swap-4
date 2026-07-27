# Swap allowance 缓存失效与 Gas Saving 状态重置计划

更新时间：2026-07-27

状态：方案已确认，等待执行。

本文记录 Swap allowance snapshot 的事件驱动失效/刷新，以及切换“节省 Gas”时定向重置提交状态的
待实施方案。不改变当前生产行为，不授权发送 Approve、Swap、EIP-5792 批量或其他链上写入。
实施完成后删除本计划，并把最终规则归入 `project-rules.md`、`project-status.md`、
`frontend-reuse-guide.md` 和 `routefi-onchain-integration.md`。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`swap-approval-action-separation-plan.md`](swap-approval-action-separation-plan.md)

## 1. 背景

当前 Swap 使用按 `chainId/account/token/spender` 隔离的 allowance snapshot，并在后台 readiness
阶段读取 allowance。交易点击不应为了重复确认 allowance 再增加 RPC；普通非批量交易随后已有
最终 `eth_estimateGas`，allowance 在 UI 检查后发生变化时会在拉起钱包前被链上模拟拦截。

现有问题不是缺少点击时二次读取，而是已知会改变 allowance 或提交策略的事件没有全部及时失效
旧 snapshot、ApprovalPlan 和 FinalQuote：

- 精准授权 + EIP-5792 批量成功后，Swap 可能已经消耗全部 allowance，但页面仍保留旧“已授权”状态。
- 用户关闭“节省 Gas”时只改变偏好，没有定向废弃上一批量提交生成的授权/交易计划。
- 项目内撤销授权、pending receipt 恢复和页面从后台恢复时，当前交易对可能继续消费旧快照。
- 直接清空交易表单虽然能绕开问题，但会丢失金额和报价，且没有修复缓存生命周期。

## 2. 目标与边界

目标：

1. allowance 在后台 readiness、符合条件的共享周期、明确失效事件和 receipt/页面恢复事件中刷新。
2. 写入按钮只消费 `ready` 且 revision/context 完整匹配的 snapshot；点击路径不新增 allowance RPC。
3. 所有项目内可知的 allowance 变化都必须有明确失效/刷新点。
4. 页面从后台恢复时只刷新当前活跃 ERC-20 allowance context。
5. 切换 Gas Saving 时保留币对、金额、recipient、滑点和展示报价，只重置授权与提交状态。
6. 最终 Gas 预估继续作为 UI snapshot 之后链上状态变化的最后一道无钱包拦截。

不在本计划范围：

- 修改 ERC-20 授权额度算法或 reset-to-zero 策略。
- 拆分重置授权、目标授权与交易按钮；由关联授权计划负责。
- 轮询全部 Token List allowance。
- 监听第三方站点、钱包内部或任意外部 dApp 的授权操作；外部变化统一在页面恢复时处理。
- 修改 Liquidity 授权流程。

## 3. Snapshot 消费规则

按钮派生和提交控制器只能消费满足以下条件的 snapshot：

```text
status === ready
chainId 匹配
account 匹配
token 匹配
spender 匹配
snapshot revision 与 ApprovalPlan 匹配
required amount / approval mode 与当前计划匹配
不存在同 context 的 pending/unknown 写入
```

点击 reset、approve 或 swap 时只做同步 context/revision 校验，不发 allowance RPC：

- 匹配：继续构造当前意图。
- stale/unknown/不匹配：停止执行、保持或进入“检查授权中”，调度后台 allowance refresh。
- Swap 进入既有最终 Gas 预估；预估确定性 allowance revert 时不拉起钱包，并失效当前 snapshot。

不得用时间 TTL 在交易点击上机械追加二次读取，也不得为了避免维护失效点把一致性成本转移到每次
用户提交路径。

## 4. 与 Handler 现价共享周期

allowance 复用 Handler 现价与默认 Gas 的链级调度 tick，不创建第二套 timer 或 scheduler。每次公共
tick 到达时，Handler 现价继续按原规则执行，allowance lane 只判断自身是否到期；未到期直接跳过。

第一版周期定义：

```ts
const allowanceRefreshIntervalMs = Math.max(
  getChainRefreshIntervalMs(chainId),
  15_000,
);
```

这意味着 Arbitrum、BSC、Base 最多约每 15 秒核对一次，Ethereum 随现有约 40 秒公共 tick 核对。
明确失效事件仍调用现有 handle 的 `runNow()`，不等待周期。

### 4.1 动态加入周期

是否参与周期不能只看用户设置，也必须结合当前真实 allowance：

```ts
const effectivelyUnlimited =
  approvalMode === 'unlimited'
  && snapshot.status === 'ready'
  && snapshot.allowance === MAX_UINT256_APPROVAL;

const needsPeriodicAllowanceRefresh =
  approvalMode === 'exact'
  || !effectivelyUnlimited;
```

- 精准授权模式始终参与周期。
- 用户选择无限授权，但链上仍是历史有限额度时继续参与周期。
- 无限授权模式且已确认真实 allowance 等于 `MAX_UINT256_APPROVAL` 时退出常驻周期，只保留事件刷新。
- 不用“超过某个大数”推断无限授权，避免建立第二套额度语义。
- 非标准 ERC-20 可能递减 MAX allowance，因此即使退出周期，Swap/batch receipt 后仍必须刷新；若
  刷新结果不再等于 MAX，则自动重新加入周期。

### 4.2 周期执行条件

allowance lane 只有同时满足以下条件才读取：

```text
页面可见
钱包已连接
存在有效交易金额
输入代币是 ERC-20
当前 spender 已确定
没有同 context 的 allowance refresh in-flight
没有同 context 的 approve/reset/swap/batch 写入或未知 receipt
needsPeriodicAllowanceRefresh === true
当前时间已达到 allowanceRefreshIntervalMs
```

周期任务与 Handler 现价、默认 Gas 使用 `Promise.allSettled` 并行执行，互不等待、互不传播失败。
“共享周期”只表示共用调度 tick，不强行合并为同一个 Multicall；Handler、allowance 和 RPC fallback
继续保持各自客户端与错误边界。现有共享任务的 `enabled/dependencyKey` 必须纳入 allowance work；
即使某个上下文没有 Handler 价格或使用固定 Gas，只要满足 allowance 条件仍复用该任务的链级 tick。

### 4.3 安静核对与明确失效的区别

普通周期核对不得先把 ready snapshot 改成 stale，避免每 15 秒造成按钮闪烁：

- 读取成功且额度未变化：只更新 `observedAt`，不提升 revision，不重建 ApprovalPlan。
- 读取成功且额度变化：原子写入新值并提升 revision，重新派生按钮。
- 周期 RPC 失败：保留最近 ready snapshot，下个周期重试；最终 Gas 预估继续兜底。
- snapshot 本来就是 stale/unknown：走明确失效刷新语义，失败后保持不可提交。

approve、reset、Swap、batch、项目内撤销、Gas Saving 切换和页面恢复仍属于明确失效事件：先废弃旧
结论，再立即刷新，不能因为无限授权退出周期而跳过。

## 5. 事件驱动失效与刷新矩阵

| 事件 | 立即动作 | 后续刷新 | UI |
| --- | --- | --- | --- |
| reset/approve 广播成功 | 对原 context 标记 stale，记录 pending step | receipt 成功后读取真实 allowance；reverted 后也刷新一次 | 对应按钮 pending，其他写入禁用 |
| 普通 Swap 广播成功 | 对实际 token/spender context 标记 stale | receipt 得到终态后刷新；精准授权必须覆盖 | 不保留旧“已授权”结论 |
| EIP-5792 batch 已提交 | 对批次涉及的 allowance context 标记 stale | batch 成功/失败终态后刷新；未知状态保持 stale，由 tracking 恢复 | 禁止回退消费批量前快照 |
| 项目内授权管理撤销成功 | 对相同 chain/account/token/spender 标记 stale | receipt 成功后刷新当前活跃 context | 当前 Swap 自动回到授权步骤 |
| account/chain/token/spender 改变 | 切换到新 context，不复用旧计划 | 后台 readiness 读取新 context | 检查完成前禁用写入 |
| 精准/无限授权模式改变 | 保留同一 allowance 数值，但废弃旧 ApprovalPlan | 用当前 ready snapshot 重新派生；snapshot 非 ready 才刷新 | 不清空金额 |
| Gas Saving 手动切换 | 执行第 6 节定向重置，并标记当前 allowance context stale | 立即调度当前 context refresh | 显示检查态，不清空表单 |
| 钱包原子批量能力被强制关闭 | 与 Gas Saving 关闭相同 | 立即调度当前 context refresh | 恢复普通双/三按钮布局 |
| 页面 hidden → visible | 失效当前活跃 ERC-20 context | 页面可见后刷新一次 | 刷新期间不消费旧 snapshot |
| bfcache `pageshow.persisted` 恢复 | 同页面恢复 | 刷新一次 | 同上 |
| receipt/pending tracking 恢复 | 先按记录定位原 context 并保持 stale | 得到终态后刷新原 context；当前 context 匹配才更新按钮 | 不把旧结果迁移到新币对 |

广播前钱包取消不改变 allowance，不标记 snapshot stale；只结束对应 SubmitAttempt 并恢复原按钮。

## 6. Gas Saving 开关的定向状态重置

Gas Saving 只改变提交编排，不改变用户交易意图。手动开关和能力失效强制关闭时：

保留：

```text
tokenIn / tokenOut
payAmount / receiveAmount
editedSide
recipient
slippage
展示用 quote / rate / route
余额与风险展示
```

立即失效：

```text
FinalQuote
ApprovalPlan / ApprovalDecisionSnapshot
approveTx / approveTxs
batch submission decision
当前 executable submission plan
非 pending 的 SubmitAttempt
readinessPrecheckReadyKey
```

执行顺序：

1. 设置并持久化新的 Gas Saving 偏好；能力失效时强制写入 `false`。
2. 同步提升提交上下文 revision，使旧异步结果无法回填。
3. 清除上述授权/提交派生状态，不清空金额、币对或展示报价。
4. 对当前 ERC-20 token/account/spender snapshot 标记 stale。
5. 调度一次后台 allowance refresh；同 context 的已有 in-flight refresh 必须去重。
6. refresh 返回并确认 context/revision 匹配后，重新派生单按钮或普通双/三按钮布局。
7. 切换期间不得自动发送 approve、swap 或 batch，不得静默延续旧 FinalQuote。

写入请求、钱包确认或 receipt tracking 进行中时继续禁用 Gas Saving 开关；不存在“切换开关取消或
迁移已广播交易”的行为。

## 7. 页面恢复刷新

新增页面恢复协调器，作用域只限当前已连接钱包和当前 Swap 输入 token：

- 主入口使用 `document.visibilitychange`，仅处理 `hidden -> visible`。
- 使用 `pageshow` 且 `event.persisted === true` 覆盖 bfcache 恢复。
- `window.focus` 只作为不可靠 WebView 的兼容兜底，与前两类事件在一个短窗口内合并去重。
- 页面仍 hidden、钱包未连接、输入为原生币或 spender 尚不可确定时不读取。
- 一次恢复最多刷新当前一个 allowance context，不扫描 Token List、历史 spender 或 Liquidity。
- 恢复事件只标记/刷新 allowance 和对应 ApprovalPlan，不清空金额与展示报价。
- 迟到结果必须校验恢复时捕获的 chain/account/token/spender/context revision。

## 8. 预计代码改动

主要入口：

- `src/ecosystems/evm/domains/wallet/swap-allowance-snapshot.ts`
- `src/ecosystems/evm/domains/wallet/use-batch-settings.ts`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- `src/ecosystems/evm/features/swap/page/use-swap-refresh-effect.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-routefi-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-standard-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/routefi-submit-tracking-runtime.ts`
- `src/ecosystems/evm/features/swap/approval-management/approval-revoke-runtime.ts`
- 新增轻量页面恢复 hook/runtime
- 对应单元、组件和 E2E 测试

不得新增依赖。复用现有 snapshot revision、in-flight 去重、全局刷新调度器、post-tx refresh、
pending tracking 和用户偏好存储。

## 9. 实施顺序

1. 为 snapshot 增加可测试的“当前 context 失效 + 后台去重刷新”入口。
2. 在现有 Handler 现价调度 tick 增加 allowance 到期 lane、动态参与条件和安静核对语义。
3. 补齐普通 Swap、精准授权、batch 终态和授权管理撤销的失效/刷新点。
4. 将 Gas Saving setter 包装为 Swap 页面定向重置动作。
5. 增加 visibility/pageshow/focus 合并的当前 context 恢复刷新。
6. 让按钮与提交控制器只消费 ready、revision/context 匹配的 snapshot。
7. 保留最终 Gas 预估 allowance revert 的 snapshot 失效与安全返回。
8. 完成单元、组件、E2E 与 Chrome 只读恢复验收。
9. 更新当前有效文档，删除本计划并提交最终实现。

## 10. 测试矩阵

### 10.1 缓存生命周期

- allowance ready 后按钮启用，点击交易不新增 allowance RPC。
- approve/reset/普通 Swap 广播后立即 stale，receipt 后刷新。
- 精准授权 batch 成功后真实 allowance 为 0，普通布局不得显示已授权。
- batch pending/unknown 时不得消费批量前快照。
- 项目内撤销授权成功后当前 Swap 自动回到授权步骤。
- 不同 account、chain、token、spender 的 snapshot 不互相覆盖。
- 迟到刷新结果不写入新 context。

### 10.2 周期协调

- allowance 与 Handler 现价共用调度 tick，不创建独立 timer。
- 精准授权按独立到期时间参与周期，Arbitrum/BSC 高频 tick 未到期时不读取。
- 无限授权设置下的历史有限额度继续参与周期。
- 无限授权且真实 allowance 为 MAX 时退出周期。
- MAX allowance 在 Swap receipt 后被非标准代币递减时重新加入周期。
- 周期读取额度未变化时不提升 revision、不造成按钮闪烁。
- 周期读取失败保留 ready snapshot；明确失效刷新失败保持 stale/unknown。
- Handler、Gas 或 allowance 任一 lane 失败不阻断其他 lane。

### 10.3 Gas Saving

- 开启和关闭均保留币对、金额、recipient、滑点和展示报价。
- 切换后清除 FinalQuote、ApprovalPlan、approveTxs 和旧提交会话。
- 切换后只刷新当前一个 ERC-20 allowance context。
- 刷新期间按钮保持检查/禁用状态。
- 能力失效强制关闭与手动关闭使用同一重置路径。
- pending 写入期间开关禁用。

### 10.4 页面恢复

- hidden → visible 刷新当前 ERC-20 allowance。
- `pageshow.persisted` 刷新。
- visibility/pageshow/focus 连续触发只产生一次刷新。
- 原生币、未连接钱包、未知 spender 和 hidden 页面不读取。
- 外部撤销授权后恢复页面，交易按钮退回授权步骤。

### 10.5 提交兜底

- UI ready 后 allowance 在链上变化，最终 Gas 预估拦截且不拉起钱包。
- 确定性 allowance revert 标记 snapshot stale 并触发后台刷新。
- 非 allowance 合约 revert 继续走现有错误解析，不误改授权状态。

### 10.6 验证命令

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm run test:unit
pnpm run build
pnpm run check:i18n
pnpm run test:e2e
```

自动化通过后使用 Chrome 验证页面后台恢复、开关切换和按钮状态；不发送真实 Approve、Swap 或
原子批量交易。

## 11. 完成定义

- 用户点击 reset、approve 或 swap 时不新增 allowance RPC。
- allowance 与 Handler 现价共用调度 tick但不共用失败边界，不创建独立 timer。
- 精准授权和真实有限额度按不小于 15 秒的独立到期条件周期核对。
- 已确认 MAX 无限授权退出常驻周期，但所有明确失效事件和 receipt 刷新保持有效。
- 所有项目内已知 allowance 写入都有明确 stale/refresh 点。
- 页面从后台或 bfcache 恢复时只刷新当前活跃 ERC-20 context。
- Gas Saving 切换不清空表单，只重置授权与提交派生状态。
- 精准授权 batch 成功后关闭 Gas Saving 不会错误开放交易按钮。
- 外部 allowance 变化在页面恢复后反映到按钮状态。
- 最终 Gas 预估继续在拉起钱包前拦截 UI 检查之后发生的链上状态变化。
- lint、TypeScript、单元测试、构建、i18n 和 E2E 全部通过。
