# Base Handler

本目录包含 Base 主网专用 Handler 候选源码、部署前只读验证、外部部署地址记录和资产提取工具。当前 `handlerAddress` 仍为 `null`，合约尚未部署，也未接入前端运行链路。

## 当前能力

- `Handler.sol`
  - `getTokenPricesWithRoutes`：消费前端已经取得的 WETH 锚定 Route，读取 V2/V3/Pancake Infinity/Uniswap V4 池状态，并结合 Base ETH/USD Oracle 返回 USD X18 参考价格。
  - `simulateTokenTaxesWithRoutes`：使用调用方提供且经过连续性、首尾 token、腿数及 routeHash 校验的买卖 Route 执行 V2/V3 等固定路线测税。
  - `simulateTokenTaxes`：只用于低频测税的独立寻路回退，不进入价格轮询或用户交易提交。
  - `withdrawAllNative` / `withdrawAllToken`：仅 immutable owner 可调用，一次提取全部 ETH 或指定 ERC-20，收款地址固定为 owner。
  - 不包含 `detectTokenPoolTypes`，Base 前端以后也不得发起该读取。
- `deployments/base-mainnet.json`
  - 版本化、外置的 Base Handler 部署记录。
  - Handler 地址不从 `.env` 读取，也不与前端 Handler 配置共用同一个文件。
  - 部署验收完成后，部署记录与前端配置需在同一发布改动中分别更新；两者仍保持独立来源。
- `.env.example`
  - 仅包含 `BASE_RPC_URL` 与 `PRIVATE_KEY`。
  - `.env` 被 Git 忽略，不得放入 Handler、token 或其他业务地址。

## 安全边界

- 验证脚本只使用 `eth_call`、只读合约调用和 `stateOverride`，不会部署、充值、签名或广播交易。
- Base Handler 地址仍未配置；不得用零地址、BSC 地址或测试地址占位。
- Solidity 固定地址均使用已核验的 Base 地址；QuoteEngine 与 SwapExecutor 由调用方传入，并检查非零和 runtime code。
- 提款脚本执行前会校验 chainId、Handler bytecode、on-chain owner、余额，并先执行 `simulateContract`。
- 提款脚本只有在操作者手工提供与外部部署记录完全一致的 `--confirm-handler` 后才可能广播；ERC-20 还必须提供完全一致的 `--confirm-token`。

## 验证命令

```bash
pnpm run validate:handler:base:price
pnpm run validate:handler:base:security
pnpm run test:handler:base-withdraw
```

一次执行全部 Base Handler 门禁：

```bash
pnpm run validate:handler:base
```

价格脚本默认验证 Base 官方 RPC 与 PublicNode。验证带 Origin 白名单的 NodeReal 时：

```powershell
$env:BASE_HANDLER_TEST_ORIGIN='https://实际获准的站点域名'
pnpm run validate:handler:base:price
```

编译配置固定为 `Solidity 0.8.34 + viaIR + optimizer runs=200 + metadata.appendCBOR=false`。临时报告写入 `.tmp/`，不提交 artifact 或 runtime 文件。

## 提款命令

先从 `.env.example` 创建本地 `ca/base/.env`，只填写 RPC 与 owner 私钥。只有部署验收后，才把校验过的 EIP-55 Handler 地址写入 `deployments/base-mainnet.json`。

提取全部 ETH：

```bash
pnpm run withdraw:handler:base -- --native --confirm-handler <已部署的Handler地址>
```

提取指定 ERC-20：

```bash
pnpm run withdraw:handler:base -- --token <代币地址> --confirm-token <同一代币地址> --confirm-handler <已部署的Handler地址>
```

该命令会产生真实链上交易。当前外部部署记录为 `null`，因此现阶段会在创建钱包客户端和广播前直接拒绝执行。

## 当前只读结论

- 完整 Handler 当前 creation/runtime 为 `18,079 / 18,027 bytes`，低于 EIP-170 的 `24,576 bytes` 上限；测试 owner 注入后的 runtime hash 为 `0x281d6b80a41e29fa4ce09bc02ccfb545296950078bde2a8883afd52d1f76e40a`。
- 四个用户提供的 Base token 已通过完整 Handler 的 route-aware V2/V3 价格与跨 RPC Gas 门禁；价格算法使用池现货比例，Quote 输出只作为质量门禁。
- USDC 的 `0.0001 ETH` 向量已通过完整 Handler 的独立寻路与 routed 买入、卖出、转账三阶段 `eth_call/stateOverride` 模拟。
- 安全向量覆盖 owner、非 owner 提款、ETH/ERC-20 全额提取、返回 false 的 token、Route hash 篡改、非法 RouteFi 合约和 runtime 大小。
- 当前结论仅允许继续部署前验收，不等于已部署或已启用。V4/Infinity 仍需使用主网真实 route 样本完成专项门禁。
