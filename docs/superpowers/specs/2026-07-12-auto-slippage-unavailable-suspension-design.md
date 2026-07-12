# Auto Slippage Unavailable Suspension Design

## 目标

当 EVM Swap 的当前方向税率明确为 `unavailable` 时，临时暂停自动滑点并使用用户已保存的手动滑点；税率重新可用后自动恢复自动滑点，不要求用户再次开启，也不改写任何滑点偏好缓存。

## 状态语义

自动滑点拆分为两个状态：

- `autoSlippageEnabled`：用户偏好。由 `w:swap-auto-slippage:v1` 持久化，只能由用户点击自动或手动选项改变。
- `autoSlippageActive`：当前运行时是否实际使用自动滑点。仅当用户偏好开启且当前存在可用税率来源时为 `true`。

`unavailable` 只是运行时暂停条件，不得把 `autoSlippageEnabled` 写成 `false`。页面刷新、切换币对或税率恢复后仍按用户原偏好决定是否恢复自动滑点。

## 可用性规则

RouteFi / Handler 模式：

- 当前 `HandlerTaxResult.status === 'unavailable'` 时，自动滑点立即暂停，即使页面还保留上一轮可用税率缓存。
- `buyTaxBps !== null` 时，当前方向税率可用于自动滑点；后续卖出或转账阶段失败不影响已成功取得的买入方向税率。
- 税率轮询短暂 loading 时可继续复用当前币对最近一次有效税率，避免每次刷新闪回手动滑点。
- 切链或切换币对时继续清空上一币对的税率缓存，不能跨币对复用。

内盘模式：

- `internalDetails.taxRateText` 可解析时，继续使用内盘税率加 1%。
- 内盘没有可解析税率时，按同一规则临时使用手动滑点。

## 计算与数据流

自动滑点 helper 返回统一运行时结果：

```ts
interface AutoSlippageState {
  slippageBps: number;
  available: boolean;
}
```

计算规则：

1. 当前 Handler 明确 `unavailable` 时返回 `{ slippageBps: manualSlippageBps, available: false }`。
2. 有 Handler 当前方向 `buyTaxBps` 时返回 `税率 + 100 bps`，并经过现有最大滑点上限裁剪。
3. 否则尝试内盘 `taxRateText + 100 bps`。
4. 都不可用时返回手动滑点和 `available: false`。

页面派生：

```ts
const autoSlippageActive = autoSlippageEnabled && autoSlippageState.available;
const effectiveSlippageBps = autoSlippageActive
  ? autoSlippageState.slippageBps
  : manualSlippageBps;
```

报价、quote key、final quote、提交、交易详情均继续只消费 `effectiveSlippageBps`。

## UI 行为

交易详情：

- `autoSlippageActive=true` 时显示“（自动）”。
- 临时暂停时显示手动滑点值，不显示“（自动）”。

设置弹窗：

- 自动选项仍保持选中，表示用户偏好没有被清除。
- 当 `autoSlippageEnabled=true` 且 `autoSlippageActive=false` 时显示提示：`Tax unavailable. Using manual slippage temporarily.`
- 手动预设和自定义输入仍可点击；用户主动选择后才关闭并持久化关闭自动偏好。
- 税率恢复后提示消失，自动选项继续选中并重新生效。

提示文案按项目 key-only 英文规则使用英文 key，并补齐简体、繁体翻译。

## 错误与边界

- `status='failed'` 但 `buyTaxBps` 可用时不暂停，保留现有“成功阶段仍可使用”的规则。
- `status='unavailable'` 优先级最高，不得使用旧缓存税率。
- 自动暂停不能阻断交易，只改变实际滑点来源。
- 自动暂停不能写入 `w:slippage-bps:v1`，也不能改写 `w:swap-auto-slippage:v1`。
- Solana 的服务端动态滑点不在本次范围内。

## 测试

- helper：Handler `unavailable` 返回手动滑点和 `available=false`。
- helper：`failed` 但有当前方向税率时仍为 `available=true`。
- SwapPage：自动偏好开启且税率 unavailable 时，报价使用手动滑点、详情无“（自动）”、自动偏好缓存仍为 `1`。
- SwapPage：同一币对税率从 unavailable 恢复后，自动恢复税率加 1%。
- 设置弹窗：暂停时自动选项保持选中并显示临时手动提示。
- 回归：用户主动选择手动预设仍持久化关闭自动模式。

## 文档维护

实现完成后同步更新：

- `docs/project-rules.md`
- `docs/project-status.md`
- `docs/routefi-onchain-integration.md`
- `docs/plans/README.md`
- 新实施计划完成后移入 `docs/plans/archive/completed/`

