# Handler RouteFi 调用参数化计划

更新时间：2026-07-17

## 目标

将 `Handler` 使用的 RouteFi `QuoteEngine` 与 `SwapExecutor` 从源码固化地址改为每次方法调用显式传入，使后续 RouteFi 地址升级不再要求仅为换地址而重新部署 Handler，同时保留地址安全门禁和现有固定 Route 测税规则。

## 已完成：部署前源码阶段

- `getTokenPrices`、`simulateTokenTaxes`、`simulateTokenTaxesWithRoutes` 统一接收 `RouteFiContracts { quoteEngine, swapExecutor }`。
- Handler 在执行价格或测税逻辑前拒绝零地址和无 runtime code 的 RouteFi 合约地址。
- 所有 QuoteEngine 询价、Route hash/固定 Route 询价、SwapExecutor 固定 Route 执行和授权 spender 均使用同一组调用参数。
- 保留最多 4 legs、逐 leg 连续、pool hop 汇总、首尾 token 和 route hash 校验；新增三腿买卖 Route 成功向量及五腿拒绝向量。
- 验证脚本已切换到当前 RouteFi 地址，并通过编译后 runtime、主网只读 RouteFi、价格与测税回归。

## 待完成：部署与前端原子切换

1. 用户使用 `0.8.34`、optimizer `runs=200`、`viaIR=true` 部署当前 `contracts/Handler.sol`，构造参数为空，部署 value 为 `0`。
   部署前应确认源码 SHA-256 为 `B437EC7F211E8EC69F4F53AC5F2B4E8CB9D7295BFD8E46BAB4D85DAC99085155`。
2. 用户向新 Handler 转入不少于 `0.001 BNB` 的测税样本余额；当前建议沿用 `0.002 BNB`。
3. 用户提供新 Handler 的完整 EIP-55 地址和预期 owner；不在聊天或仓库中提供私钥。
4. 使用 `TAX_HANDLER_ADDRESS`、`EXPECTED_HANDLER_OWNER`、`PRICE_HANDLER_ADDRESS` 对新地址执行 runtime、owner、余额、价格、internal/routed 测税和提款权限只读门禁。
5. 门禁全部通过后，一次提交内原子更新前端 Handler 地址、三组 ABI/调用参数、测税缓存版本与文档；不得只换地址或只换 ABI。
6. 运行 `pnpm run check:full`，再使用浏览器验证 Handler 现价、纯 V2/V3 paired 测税、Infinity/V4 independent 测税及三跳路线展示。

## 当前兼容边界

- 当前前端仍调用旧 ABI Handler `0xd8E86f547dfD20328536F80db59aAE73D800037E`；在新 Handler 地址通过部署后门禁前，不提前修改前端 ABI或调用参数，避免旧地址与新 ABI 不兼容。
- 不增加“Handler 与 RouteFi 配置不一致时停用 Handler 测税”的临时逻辑。
- 三跳是 3 条连续 legs，已包含在现有 `1–4 legs` 能力内；本次不改变 Route 数据结构，也不放宽 Infinity/V4 反向 Route 限制。

## 验收标准

- 新 Handler 可执行 runtime 与当前源码在填入 owner immutable、去除 metadata 后完全一致。
- RouteFi 地址为非零、无 code 时分别返回 `InvalidQuoteEngine` / `InvalidSwapExecutor`。
- 三腿 routed 买入和卖出成功，五腿 routed Route 在 SwapExecutor 调用前被拒绝。
- 当前 RouteFi 的 internal/routed 测税和 RouteFi/内盘 USD 价格只读验证通过。
- 前端切换后不保留旧 ABI 调用，且质量门禁和浏览器业务验证全部通过。
