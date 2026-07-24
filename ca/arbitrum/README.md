# Arbitrum One Handler

本目录保存 Arbitrum One（Chain ID `42161`）的 RouteFi internal-anchor Handler、部署记录与只读验证工具。Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 已部署、精确充值 `0.0001 ETH` 并通过 funded 门禁；前端生产 Profile 使用同一已验收地址。

## 行为边界

- `getTokenPrices(address quoteEngine, address[] tokens)`：QuoteEngine 由前端按当前链 RouteFi Profile 显式传入，合约不保存任何 RouteFi 地址。
- ETH/WETH 直接使用 Chainlink ETH/USD；其他 token 以约 10 美元等值 WETH 独立向 QuoteEngine 寻路。
- 完整 Route 的 V2/V3 leg 均可读时返回 `POOL_SPOT`；V4、Infinity、Custom Router、Native Bridge、未知协议或池读取失败但 Quote 合法时返回 `QUOTE_ESTIMATE`。
- 当前价不读取用户交易方向、金额、Route 或 routeHash；单 token 失败不影响同批其他 token。
- `simulateTokenTaxesWithRoutes` 继续使用调用方传入的 QuoteEngine 与 SwapExecutor，并只接受可严格反向的 V2/V3 Route。
- 所有价格仅供前端展示，不得用于成交授权、`minOut`、清算或其他资金安全判断。

## 固定链级依赖

- WETH：`0x82aF49447D8a07e3bd95BD0d56f35241523fBab1`
  - 来源：[Uniswap Arbitrum deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments)
  - 该地址使用 EIP-1967 implementation/admin 槽，属于可升级代理；部署验收必须继续记录 implementation runtime。
- Chainlink ETH/USD：`0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612`
  - 来源：[Chainlink Arbitrum ETH/USD](https://data.chain.link/feeds/arbitrum/mainnet/eth-usd)
- Chainlink Sequencer Uptime Feed：`0xFdB631F5EE196F0ed6FAa767959853A9F217697D`
  - 来源：[Chainlink L2 Sequencer Uptime Feeds](https://docs.chain.link/data-feeds/l2-sequencer-feeds)
  - `answer != 0`、`startedAt == 0` 或恢复宽限期未结束时均返回 `SEQUENCER_UNAVAILABLE`。

RouteFi 合约不固化在 Handler runtime：

- QuoteEngine：`0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c`（用户提供；[Arbiscan](https://arbiscan.io/address/0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c)）
- SwapExecutor：`0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36`

2026-07-24 对新 QuoteEngine 完成 EIP-55、PublicNode/Arbitrum 官方 RPC runtime、EIP-1967 非代理槽、Exact Input/Exact Output/hashRoute、internal-anchor 价格与真实余额 funded 三阶段测税复核。runtime 为 `13,777` bytes，hash 为 `0x6ab8ac66ff030e8252867d79211e5bec5db0b473a4159f026c8155a4597fb41e`；本次配置切换未签名或广播交易。

## 编译与候选门禁

编译参数固定为：

- Solidity `0.8.34`
- optimizer runs `200`
- `viaIR=true`
- `metadata.appendCBOR=false`
- 构造参数为空；`owner` 取部署交易发送者

只读候选验证：

```bash
pnpm run validate:handler:arbitrum:price:candidate
pnpm run validate:handler:arbitrum:security:candidate
pnpm run test:handler:arbitrum-withdraw
```

验证脚本使用 `eth_call`；候选阶段使用 `stateOverride`，funded 阶段直接使用真实预充值余额。脚本不会签名、部署、充值或广播交易。部署交易 `0x6d5802443df992189588b89d58bc5b9d2f6eb7602647badfefefd8208bc32f98` 已通过双 RPC、creation/runtime、owner 与 EIP-1967 非代理槽验收。

## 部署后流程

1. 已把核验后的 EIP-55 Handler 地址、部署交易哈希和充值交易哈希写入 `deployments/arbitrum-one-mainnet.json`。
2. `pnpm run validate:handler:arbitrum:security` 已通过 creation/runtime、owner、EIP-1967 非代理槽和真实部署交易核验。
3. 充值交易 `0x29f2ff0d22a2d098b4da4504de9c39044eaa9e380064674a9704a684e5bf80a3` 已确认成功：发送方为部署钱包，接收方为 Handler，value 精确为 `0.0001 ETH`，calldata 为空。
4. `pnpm run validate:handler:arbitrum:funded` 已通过；真实余额三阶段测税为 `statusBits=7`、`failedStage=0`，调用前后余额保持 `0.0001 ETH`。
5. 真实部署地址的 ETH/WETH 返回 `ORACLE`，USDC、USD₮0、DAI 返回 `POOL_SPOT`；前端已据此启用 Arbitrum One 生产 Profile，真实钱包写入仍需独立人工验收。

提款脚本属于真实链上写入，必须显式选择 `--native` 或 `--token` 并对 Handler/token 地址做独立确认。私钥和 RPC 仅从被 Git 忽略的 `ca/arbitrum/.env` 读取。
