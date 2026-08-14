# X Layer Handler

本目录保存 X Layer 主网（Chain ID `196`）的 RouteFi internal-anchor
Handler、部署记录与只读验证工具。当前 V2 Handler 已部署至
`0xd8E86f547dfD20328536F80db59aAE73D800037E`，部署交易为
[`0x7ecaa2f0…379e74fc`](https://web3.okx.com/zh-hans/explorer/x-layer/evm/tx/0x7ecaa2f0bbebd3e0dc0f15c49f61880845d4ea2fc13df3a720115000379e74fc)，
区块 `67762002`。双 RPC 已验证 receipt、creation/runtime、immutable owner
与非代理槽。充值交易
[`0x20933d53…386bd3eb`](https://web3.okx.com/zh-hans/explorer/x-layer/evm/tx/0x20933d53c67bc22e4ff8e00cebcf10da7a3cd3ac652b119c892ea2b6386bd3eb)
已验证为 owner 发出的空 calldata 精确 `0.001 OKB` 转账。双 RPC 的科学
计数现价与真实余额三阶段测税均通过，调用前后余额不变。前端生产入口已
切换到 V2；上一版 Handler 主币已于 2026-08-13 提取并回读为零。

## 行为边界

- `getTokenPricesV2(address quoteEngine, address[] tokens)` 返回 18 位有效数字的
  `mantissa + exponent + status` 科学计数现价；QuoteEngine 由前端当前链
  Profile 显式传入，Handler 不保存 RouteFi 地址。旧 `getTokenPrices` 仅为兼容入口。
- OKB/WOKB 直接使用 Chainlink OKB/USD；其他代币以约 10 美元等值 WOKB
  独立询价。
- V2/已支持 spot reader 的完整路径（包括官方 Uniswap V3 单池路径）返回
  `POOL_SPOT`；QuickSwap Algebra V3、未知 venue 或池读取失败但询价有效时
  返回 `QUOTE_ESTIMATE`。
- `simulateTokenTaxesWithRoutes` 只接受可严格反向的 V2、V3 和 X Layer
  Algebra 直连路径。Algebra `adapterData` 固定验证为
  `abi.encode(abi.encodePacked(tokenIn, tokenOut))`。
- 所有价格只供前端展示，不得用于成交授权、`minOut`、清算或其他资金
  安全判断。

## 固定链级依赖

- WOKB：`0xe538905cf8410324e03A5A23C1c177a474D59b2b`
- Chainlink OKB/USD：`0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE`
  - stale 上限：`86,400s`
- Chainlink Sequencer Uptime Feed：
  `0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9`
  - 恢复宽限期：`3,600s`
- Handler 测税样本：`0.001 OKB`

RouteFi 合约不固化在 Handler runtime。当前前端 Profile 使用：

- QuoteEngine：`0x0Cbc299fa9Df8A955119484dDCcDaA8139662A59`
- SwapExecutor：`0xA9924b503955c82e665415c03Fd8BE4D0B4efB37`

以上新地址由用户提供并由用户确认；依照迁移要求，本次未在仓库中重新执行链上验证。
此前 QuoteEngine `0xbbFD4A75e1248618aA80005C901dbA91C02f4354` 的 runtime、非代理槽、
Exact Input、Exact Output 和 route hash 只读验证，以及 Oracle、Sequencer、
五个 V2、官方 Uniswap V3 Factory/Router/Quoter/PositionManager、RouteFi
Adapter 和 Algebra 的历史固定区块证据见
[`../../scripts/fixtures/xlayer-mainnet-evidence.json`](../../scripts/fixtures/xlayer-mainnet-evidence.json)；
其中 QuoteEngine 项是区块 `67430000` 的历史快照，不作为当前 Profile 地址源。

## 编译与验收门禁

编译固定使用 Solidity `0.8.34`、optimizer runs `200`、`viaIR=true`、
`metadata.appendCBOR=false`，构造参数为空且 `owner` 为部署发送者。

```bash
XLAYER_ANKR_RPC_URL=<private-ankr-url> pnpm run validate:handler:xlayer:price:candidate
XLAYER_ANKR_RPC_URL=<private-ankr-url> pnpm run validate:handler:xlayer:security:candidate
pnpm run validate:handler:xlayer:migration
pnpm run validate:handler:xlayer
pnpm run test:handler:xlayer-withdraw
```

验证脚本只使用 `eth_call`、状态覆盖和只读 RPC，不签名、不部署、不充值、
不广播交易。部署地址、部署/充值 hash、owner、creation/runtime、非代理
槽、双 RPC、科学计数现价与真实余额三阶段测税门禁均已通过。当前 V2
源码 SHA-256 为
`b514a07e837981ffb575d4e0d103074ec381b96d0fc8a750d2d39fb30bf9388a`，
creation 为 17,564 bytes（Keccak-256
`0x68e5213e569f078f1a93e730f898f999a15bb7cdb01b48af88f6a6f275f1bbc5`），
runtime 为 17,486 bytes（Keccak-256
`0xa35b3093f40a0895e84247654e61970ad52eb47ae19cf5311717b6484516873e`）。

提款脚本属于真实链上写入，必须显式选择 `--native` 或 `--token`，并独立
确认 Handler/token 地址。私钥和 RPC 只从被 Git 忽略的
`ca/xlayer/.env` 读取。
