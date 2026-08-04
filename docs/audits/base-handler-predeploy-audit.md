# Base Handler 部署前安全审查

日期：2026-07-24

当前状态：本文是部署前安全记录；Base Handler 后续已完成部署、充值、funded
门禁、生产启用和人工验收，当前生产结论见
[`../project-status.md`](../project-status.md)。

范围：`ca/base/Handler.sol`、部署前验证脚本与 `HandlerValidationHarness.sol`

目标链：Base Mainnet（chainId 8453）

本记录是项目内防御性代码审查，不等同于独立第三方审计。审查覆盖通用 EVM、精度数学、ERC-20、AMM、Oracle、assembly、L2/chain-specific、DoS 与权限控制清单。全程未部署、签名、充值或广播交易。

## 结论

- 未发现未处理的 Critical 或 High。
- 审查发现的两个测税结果完整性问题、一个 512-bit 数学实现问题、Oracle round 边界缺口和 transfer probe 假成功问题均已修复并加入回归向量。
- 仍保留一个明确的产品边界：`getTokenPrices(address quoteEngine, address[] tokens)` 返回池 spot 或小额 Quote 估值，不是抗操纵 Oracle。QuoteEngine 由调用方传入且不保存到 runtime。部署本身可以继续；前端生产启用必须保证结果只用于展示，并满足下文的启用条件。
- 保留的 Low/Info 风险不会造成 Handler 或用户资金损失，但可能让恶意/异常 token、pool 或调用参数触发单次读取失败。前端必须沿用 transport failover 与第三方风险/价格候补。

## 已修复发现

### [M-01] 预存 ERC-20 余额污染转账和卖出样本

**位置**：`_simulateTokenTaxes()`、`_simulateTransfer()`、`_simulateSell()`

**问题**：旧实现按 Handler 全部 token 余额计算 transfer/sell，直接捐赠的 token 会污染本次买入样本。

**修复**：买入前记录基线；transfer 只以本次 `actualBuyOut` 为基数；sell 只使用当前余额相对基线的增量。Harness 预先向 Handler 注入 `5 token`，仍要求 `1 token` 买入样本只转移 `0.1 token`，并确认旧余额未改变。

### [M-02] 卖出未实际收到 ETH 时相信 executor 返回值

**位置**：`_simulateSell()`

**问题**：旧实现可在 native 余额没有增加时回退采用 `reportedOut`，错误标记卖出成功。

**修复**：只承认 Handler 实际 native 余额差；phantom executor 返回非零但不转 ETH 的向量必须得到 `actualSellOut=0`、无 `TAX_SELL` bit、`failedStage=SELL`。

### [M-03] transfer probe 可控或 token 空操作造成假成功

**位置**：`_simulateTransfer()`、`_tryBalanceOf()`、`_callOptionalBool()`

**问题**：self-transfer、合约 probe、返回 true/empty 但不扣发送方余额的 token 可能被误判为成功。

**修复**：

- probe 不得是 Handler、token 或带 runtime code 的地址；
- transfer 前后必须成功读取发送方与接收方余额；
- 发送方实际扣减不得小于请求 amount；
- optional bool 只接受空返回或严格的 32-byte `1`；
- self-probe 回归向量必须无 `TAX_TRANSFER` bit，并报告 `failedStage=TRANSFER`。

### [L-01] `_mulDiv` 缺少 FullMath 所需的 wrapping 语义

**位置**：`_mulDiv()`

**问题**：512-bit 高位拼接和 Newton-Raphson 逆元依赖模 `2^256` 运算；Solidity checked arithmetic 会让合法输入意外 revert。

**修复**：仅把标准 FullMath 算法的模运算区放入经审查的 `unchecked`，同时保留 denominator/overflow 的 fail-closed 零返回。独立边界与随机大整数差分验证共 100,729 组一致。

### [L-02] Chainlink round 完整性和 heartbeat 边界不足

**位置**：`_readEthUsdX18()`、价格验证脚本

**修复**：

- Base ETH/USD heartbeat 固定为 Chainlink 目录当前值 `1200` 秒；
- 要求 `roundId != 0`、`answer > 0`、`startedAt > 0`、`updatedAt >= startedAt`、时间不在未来、`answeredInRound >= roundId`；
- 固定当前 feed decimals 为 `8`，身份漂移时 fail closed；
- state override 覆盖 1200 秒边界通过、1201 秒过期拒绝、无效 round/时间/decimals 拒绝。

## 接受的边界与残余风险

### [M-04 / 生产启用条件] 即时池价与 Quote 估值不是抗操纵 Oracle

V2 reserves、V3 `slot0` 与 QuoteEngine 的小额 `amountIn/amountOut` 都不能独立证明价格未被操纵。合约校验内部发现 Route 的连续结构、routeHash、池 token、非零 liquidity、Oracle 和 Sequencer；V2/V3 spot 可读时优先返回 `POOL_SPOT`，否则使用 `QUOTE_ESTIMATE`。Quote/spot 偏差只作为诊断，不再是安全证明或拒绝阈值。

必须永久遵守：

- 前端必须从当前链已验收 RouteFi Profile 传入 QuoteEngine，禁止使用用户任意输入或其他链地址；
- `POOL_SPOT` 与 `QUOTE_ESTIMATE` 都只作 indicative display；
- 不得用于 `minOut`、成交授权、路由选择、交易提交、借贷、清算或任何资产/风控状态；
- Quote、Oracle、Sequencer、token decimals 或 Route 结构失败时使用既有候补，不输出伪零价；缺少某类 spot reader 但 Quote 正常时允许返回显式标记的 `QUOTE_ESTIMATE`。

若未来需要可信价格，必须另行设计可信 factory/adapter 校验、独立 TWAP/Oracle、最小流动性/池龄和 Quote provenance；不能把 `POOL_SPOT` 或 `QUOTE_ESTIMATE` 升级为安全价格。

### [M-05 / 已知不支持] rebasing/reflection token

普通预存余额已隔离，但 rebasing/reflection token 可能在一次模拟中改变旧余额，使余额差无法唯一归因于本次买入。Handler 不承诺对这类 token 输出精确税率；出现异常时必须使用第三方风险候补，不得把结果当作安全证明。

### [Low] 不可信 returndata 与动态 ABI

调用方提供的 token/pool/RouteFi 合约可能制造超大或畸形 returndata，造成单次调用或整个价格批次 OOG/revert。当前候选通过仅 self 可用的解码入口隔离畸形 Quote 返回，并对业务失败逐 token 返回状态；极端 returndata/OOG 仍可能使整次无状态 `eth_call` 失败。前端必须对 transport/revert 做 endpoint failover，并在失败后回退。后续如扩展支持面，应改为固定大小 returndata buffer、限制动态返回长度和 gas。

### [Low] 非标准 ERC-20 提款

`withdrawAllToken` 兼容无返回值和规范 bool ERC-20，不保证兼容“返回 false 但实际成功”、异常 `balanceOf`、暂停/黑名单或 sender-pays-extra-fee token。Handler 不托管用户资金；意外转入此类 token 可能需要重新评估专用救援方案。

### [Info] 外部依赖和权限

- QuoteEngine/SwapExecutor 地址是调用参数，code 存在与 routeHash 只提供结构完整性，不提供身份认证。
- owner 是固定 EOA，只能全额提取 Handler 自有 ETH/token；无升级、参数管理或用户余额。
- Chainlink proxy 可更换 aggregator；必须监控 feed deprecation/aggregator 漂移。发生变化时禁用旧 Handler、重新部署并原子更新前端地址。

## 部署门判断

审查当时的部署前代码门禁允许放行，但不自动授权部署、充值或前端启用。上述
部署后 runtime hash、owner、新价格 ABI、调用方 QuoteEngine、
Oracle/Sequencer、`POOL_SPOT`、`QUOTE_ESTIMATE`、direct-reverse 测税和
提款权限门禁现已全部完成；后续变更仍需重新执行同等级别审查。
