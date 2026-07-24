# X Layer Handler 候选

本目录保存 X Layer 主网（Chain ID `196`）的 RouteFi internal-anchor
Handler 候选、部署记录与只读验证工具。Handler 已由用户部署至
`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`，部署交易为
[`0xd5e850da…e1d3e40`](https://web3.okx.com/zh-hans/explorer/x-layer/evm/tx/0xd5e850da1a909197a577f2fac528f73fcb5cfddb5f6f54077e87fa0e8e1d3e40)。
双 RPC 已验证 receipt、creation/runtime、immutable owner 与非代理槽。
当前余额仍为 `0 OKB`，尚未充值，也未加入前端生产网络入口。

## 行为边界

- `getTokenPrices(address quoteEngine, address[] tokens)`：QuoteEngine 由前端
  当前链 Profile 显式传入，Handler 不保存 RouteFi 地址。
- OKB/WOKB 直接使用 Chainlink OKB/USD；其他代币以约 10 美元等值 WOKB
  独立询价。
- V2/已支持 spot reader 的完整路径返回 `POOL_SPOT`；QuickSwap Algebra
  V3、未知 venue 或池读取失败但询价有效时返回 `QUOTE_ESTIMATE`。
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

RouteFi 合约不固化在 Handler runtime。当前候选验证使用：

- QuoteEngine：`0x63b97Dd0166818ca02105D61700D006d6dA64279`
- SwapExecutor：`0xADf8b491D43E0Fce4596927427c51d263D4B61cb`

地址、runtime、固定区块、Oracle、Sequencer、V2 和 Algebra 证据见
[`../../scripts/fixtures/xlayer-mainnet-evidence.json`](../../scripts/fixtures/xlayer-mainnet-evidence.json)。

## 候选门禁

编译固定使用 Solidity `0.8.34`、optimizer runs `200`、`viaIR=true`、
`metadata.appendCBOR=false`，构造参数为空且 `owner` 为部署发送者。

```bash
XLAYER_ANKR_RPC_URL=<private-ankr-url> pnpm run validate:handler:xlayer:price:candidate
XLAYER_ANKR_RPC_URL=<private-ankr-url> pnpm run validate:handler:xlayer:security:candidate
pnpm run test:handler:xlayer-withdraw
```

验证脚本只使用 `eth_call`、状态覆盖和只读 RPC，不签名、不部署、不充值、
不广播交易。当前部署地址、部署 hash、owner、creation/runtime、非代理槽
和双 RPC 门禁已通过；只有用户精确充值 `0.001 OKB` 后，充值 hash、真实
余额三阶段测税也全部通过，才可创建生产 Handler Profile。

提款脚本属于真实链上写入，必须显式选择 `--native` 或 `--token`，并独立
确认 Handler/token 地址。私钥和 RPC 只从被 Git 忽略的
`ca/xlayer/.env` 读取。
