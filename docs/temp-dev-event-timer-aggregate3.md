# 临时数据：Dev Event Timer 与 Aggregate3 清单

更新时间：2026-06-26

> 临时数据：本文基于 2026-06-26 当前源码整理，用于排查 `timer`、`aggregate3`、`aggregate3Value` 相关开发日志。后续如果 `src/scheduler/global-refresh-scheduler.ts`、`src/rpc/read-multicall.ts` 或 `src/rpc/value-multicall.ts` 发生变化，应重新核对本文。

开发环境 dev event 默认输出全部 scope，不支持运行时按 scope 过滤。排查特定事件时，请在浏览器控制台按 `[w-debug:<scope>]` 或 action 文本筛选。

## 计时器事件

| Scope | Action | 什么时候触发 | 作用 | 关键字段 |
| --- | --- | --- | --- | --- |
| `timer` | `visibility:change` | 页面可见性变化时 | 让 `visibleOnly` 任务在页面重新可见时尽快重排 | `visible`, `taskCount` |
| `timer` | `task:register` | 业务注册 scheduler task 时 | 记录任务进入全局调度器 | `id`, `intervalMs`, `runImmediately`, `visibleOnly`, `skipIfInFlight`, `dependencyKey`, `nextRunInMs` |
| `timer` | `tasks:clear` | 测试或全局重置清空任务时 | 确认 scheduler 任务被清空 | `taskCount` |
| `timer` | `task:update` | 任务配置或依赖更新时 | 观察 token、account、side 等依赖变化是否触发重排 | `id`, `dependencyChanged`, `dependencyKey`, `nextRunInMs` |
| `timer` | `task:unregister` | 页面卸载或任务取消注册时 | 确认任务从 scheduler 移除 | `id`, `existed`, `taskCount` |
| `timer` | `task:runNow` | 代码显式调用 `runNow()` 时 | 交易提交、receipt 到达等事件触发立即刷新 | `id` |
| `timer` | `schedule:idle` | 当前没有可运行任务时 | 表示 scheduler 没有设置下一个 timer | `taskCount` |
| `timer` | `schedule:next` | scheduler 计算出最近任务并设置 `setTimeout` 时 | 观察下次 tick 还有多久 | `delayMs`, `taskCount` |
| `timer` | `tick` | 全局 timer 到点执行时 | 找出本轮到期任务 | `dueTaskIds`, `taskCount` |
| `timer` | `task:skip` | 任务到点但不能执行时 | 解释为什么跳过本轮 | `id`, `reason`, `nextRunInMs` |
| `timer` | `task:run:start` | 某个任务开始执行前 | 标记任务实际开始 | `id`, `intervalMs`, `dependencyKey` |
| `timer` | `task:run:end` | 任务同步或异步结束、reject、throw 时 | 记录执行结果、耗时和下次间隔 | `id`, `status`, `durationMs`, `nextRunInMs`, `error` |
| `timer` | `idle:scheduled` | 调用 `requestRefreshIdleCallback()` 后 | 记录 idle 预热任务已排期 | `label`, `mode`, `timeoutMs`, `fallbackDelayMs` |
| `timer` | `idle:run` | idle callback 或 fallback timeout 真正执行时 | 确认首屏或选币预热开始跑 | `label`, `mode` |
| `timer` | `idle:cancel` | idle 预热被取消时 | 避免旧 token 或旧页面上下文继续执行 | `label`, `mode` |

`task:skip.reason` 当前有三类：`disabled`、`hidden`、`in-flight`。其中 `in-flight` 用于防止慢 RPC 未完成时同一任务堆积多次链上请求。

## Aggregate3 事件

| Scope | Action | 什么时候触发 | 作用 | 关键字段 |
| --- | --- | --- | --- | --- |
| `multicall` | `aggregate3:queue:item` | 每次调用 `queueReadMulticall()` 入队时 | 观察一个普通读或模拟读是否进入合批队列 | `chainId`, `target`, `allowFailure`, `callDataBytes`, `queuedCount` |
| `multicall` | `aggregate3:start` | 16ms 合批窗口结束，准备 flush 队列时 | 记录本次 Multicall3 `aggregate3` 批次内容 | `chainId`, `multicall3`, `itemCount`, `items`, `queueDelayMs` |
| `multicall` | `aggregate3:end` | `aggregate3` 返回并分发结果后 | 统计成功/失败 item 数和耗时 | `chainId`, `multicall3`, `itemCount`, `successCount`, `failureCount`, `durationMs` |
| `multicall` | `aggregate3:error` | 整个 `aggregate3` 调用失败时 | 定位整批失败的链、Multicall3 地址和错误 | `chainId`, `multicall3`, `itemCount`, `durationMs`, `error` |
| `value-multicall` | `aggregate3Value:start` | 调用 `valueMulticall()` 前 | 记录带 value 的批量 `eth_call` 内容 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `items` |
| `value-multicall` | `aggregate3Value:end` | `aggregate3Value` 返回后 | 统计带 value 批次成功/失败数量 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `successCount`, `failureCount`, `durationMs` |
| `value-multicall` | `aggregate3Value:error` | 整个 `aggregate3Value` 调用失败时 | 定位带 value 批次失败原因 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `durationMs`, `error` |

## 进入 Aggregate3 的业务路径

| 业务路径 | 使用方式 | 什么时候触发 | 作用 |
| --- | --- | --- | --- |
| RouteFi quote | `queueReadMulticall()` -> `aggregate3` | Swap 输入金额后，`swap-refresh` tick 执行正式 quote | 把 QuoteEngine quote 纳入普通 Multicall3 读队列 |
| Handler 当前价 | `queueReadMulticall()` -> `aggregate3` | Swap 当前 USD 价刷新时 | 与 quote 尽量合并为同一次 `aggregate3` |
| ERC20 allowance | `queueReadMulticall()` -> `aggregate3` | 构造 final quote 或主动授权预检时 | 批量读 `allowance(owner, spender)` |
| 余额 dirty 读取 | `queueReadMulticall()` -> `aggregate3` | 当前选择余额刷新、交易后刷新时 | ERC20 `balanceOf` 和 native `getEthBalance` 合批读取 |
| Handler 测税 | `valueMulticall()` -> `aggregate3Value` | selection/tax 前置 quote 成功后 | 每个非常用 token 用 `0.001 BNB` value 模拟测税，并解码失败 item 的 `TaxSimulationResult` |
