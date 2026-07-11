# Handler 测税模式与 BNB 提取设计

日期：2026-07-10  
状态：已被 `2026-07-11-w-remove-fast-mode-handler-routed-tax.md` 取代，禁止部署本文描述的 `useFastSwap` 版本

> 本文仅保留历史设计记录。当前有效方案已完整移除极速提交，Handler 只保留普通固定路线，并使用“调用方提供 Route / Handler 内部询价”两个明确入口。

## 目标

- 让 `Handler.simulateTokenTaxes` 根据调用方参数选择 RouteFi 普通路径或极速路径。
- 新增仅部署者可调用的全额 BNB 提取入口。
- 本阶段只修改 Handler 合约、合约验证脚本和合约文档，不修改前端源码。

## 测税执行模式

`TaxSimulationRequest` 新增 `bool useFastSwap`：

- `true`：买入和卖出阶段调用 `SwapExecutor.swapBestExactInput`。
- `false`：每个买入/卖出阶段先调用 `QuoteEngine.quoteBestExactInput` 获取当时的 route，再调用 `SwapExecutor.swapExactInputWithRoute`。

两种模式都继续使用调用方传入的 `buyParams.feeMode` 和 `sellParams.feeMode`，Handler 不写死 fee mode。普通模式由 Handler 即时取得 route，避免调用方传入体积大、可能过期的 route。

普通模式的 quote 仍使用 Handler 当前 `DEFAULT_SLIPPAGE_BPS=100` 获取 route；实际 swap 的保护边界继续使用请求中的 `buyMinOut` / `sellMinOut`。quote 失败、route 为空或 swap 失败时，沿用现有 `TaxSimulationResult` 阶段失败语义。

## BNB 提取与权限

- 部署时将 `msg.sender` 保存为 `address public immutable owner`，构造函数不接收参数。
- 新增 `withdrawAllBNB()`，仅 `owner` 可调用。
- 接收方固定为 `owner`，不允许调用时指定任意地址。
- 提取 `address(this).balance` 的全部余额。
- 零余额、非 owner 调用以及 BNB 转账失败均使用明确的 custom error 回滚。
- 成功时触发包含接收方和金额的事件。

`simulateTokenTaxes` 的正常使用方式仍是 `eth_call/staticCall`，其最终通过 `TaxSimulationResult` 回滚，因此不会永久消耗 Handler 的 BNB 或 token。`withdrawAllBNB()` 则是需要 owner 发送的真实链上交易。

## ABI 与部署影响

- `TaxSimulationRequest` tuple 结构变化，旧前端 ABI 不能直接调用新部署的 Handler。
- 新合约部署后，前端需在后续单独任务中更新 Handler 地址、ABI，并把设置页的极速模式映射到 `useFastSwap`。
- 新增 owner getter 和 `withdrawAllBNB()`，部署者地址必须是能够接收 BNB 且由项目方安全控制的地址。

## 验证范围

- Solidity `0.8.34`、optimizer `runs=200`、`viaIR=true` 编译。
- 编译 ABI 校验：`useFastSwap`、`owner()`、`withdrawAllBNB()` 及提款事件/错误存在。
- BSC `eth_call` / state override 注入互斥的 fast-only / fixed-only SwapExecutor 边界，验证普通固定 route 与极速路径分别调用正确入口且均能完成买卖测税；同时验证 owner 权限、全额提款和零余额回滚。真实 QuoteEngine 与池状态兼容性继续由 `validate-routefi-price-handler.mjs` 验证；外部 RPC 不可用时必须明确报告，不能以源码检查代替 EVM 执行结论。
- 检查本轮没有前端源码改动。
