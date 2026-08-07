# Robinhood RouteFi Handler

本目录包含 Robinhood（Chain ID `4663`）专用的 RouteFi Handler、候选验证、部署记录和资产提取工具。当前状态为 **候选已完成，等待用户部署**；`deployments/robinhood-mainnet.json` 中的 Handler 地址与交易哈希必须在部署后验收通过才能填写。

## 固定依赖

- 原生币：ETH；外部 RouteFi 参数使用零地址。
- WETH：`0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73`（[Robinhood 文档](https://docs.robinhood.com/chain/contracts/)）。
- Chainlink ETH/USD：`0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9`，8 decimals，最大陈旧时间 `86400` 秒（[Feed Directory](https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json)）。
- Uniswap V4 PoolManager：`0x8366a39CC670B4001A1121B8F6A443A643e40951`。
- Uniswap V4 StateView：`0xF3334192D15450CdD385c8B70e03f9A6bD9E673b`（[Uniswap V4 deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)）。
- RouteFi QuoteEngine：`0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433`。
- RouteFi SwapExecutor：`0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f`。

Handler 不存储 RouteFi 合约地址，每次调用由前端传入，并要求 QuoteEngine 与 SwapExecutor 均存在 runtime code。Robinhood 当前未接入 Sequencer Uptime Feed；价格结果只用于展示，Oracle 不可用时返回结构化不可用状态，不影响 RouteFi 报价或交易。

## 功能边界

- `getTokenPrices`：用 ETH/USD Oracle 建立美元锚点，优先从 V2/V3/V4 池状态计算 `POOL_SPOT`；池读取失败时降级为 `QUOTE_ESTIMATE`。
- `simulateTokenTaxesWithRoutes`：用于可严格反转的 V2/V3 路线；校验结构、Route hash、canonical adapterData 和正反路线一致性。
- `simulateTokenTaxes`：用于 Robinhood V4 路线，买入和卖出分别向 QuoteEngine 发现当前最优路线；前端只允许链 Profile 白名单中的 `protocolType = 4` 使用该入口。
- 测税输入固定为 `0.0001 ETH`。返回通过 `TaxSimulationResult` revert 携带，整个买入、转账和卖出过程在 `eth_call` 中回滚。
- `withdrawAllNative` / `withdrawAllToken`：仅 immutable owner 可调用，收款地址固定为 owner。

价格仅供 UI 展示，不得用于 `minOut`、授权、清算或其他资金安全决策。

## 候选验证

```powershell
pnpm run validate:robinhood:candidate -- --allow-pending-v4-registration
pnpm run validate:handler:robinhood:price:candidate
pnpm run validate:handler:robinhood:security:candidate
pnpm run test:handler:robinhood-withdraw
```

候选验证仅执行编译、链上只读、`eth_call` 和 `stateOverride`，不会部署、签名、充值或广播交易。当前门禁已覆盖：

- Oracle 正常、陈旧与非法 round；无 Sequencer 外部调用；
- V2/V3 `POOL_SPOT`、`QUOTE_ESTIMATE` 回退、批量隔离和 Route hash；
- V2/V3 paired-route 与买入、转账、卖出三阶段测税；
- V4 adapterData 解码、官方 PoolManager、官方 StateView、WETH/native 规范化、`POOL_SPOT` 和 independent-route；
- owner、提款、恶意执行器、错误 sample、错误 Route 和余额回滚；
- 双 RPC runtime、WETH/USDG 元数据、RouteFi V2/V3、EIP-1559、Batch、CORS 与 WSS。

V4 价格 fixture 使用真实 Robinhood 池：token `0xe934e36A439C94017B64a3FecE66AF12099aBF50`、pool ID `0xd33c8fd38b06e989cdbd4dffdefab71c4bdd415b24964c8d69e38ff35b068f92`、native/token、fee `10000`、tick spacing `200`。该池的 [Initialize 交易](https://robinhoodchain.blockscout.com/tx/0xd5c74c05e885ec3feed94ccbbc465ab91d687d7660692297011e49676f50e719) 与 StateView 当前非零 `sqrtPriceX96/liquidity` 已被候选门禁验证。由于项目 QuoteEngine 尚未注册 V4 PoolKey，这只证明 Handler 的 V4 实现可用，不等于真实 RouteFi V4 联调已通过。

## 编译与候选指纹

- Solidity：`0.8.34`。
- Optimizer：开启，runs `200`。
- `viaIR: true`。
- `metadata.appendCBOR: false`。
- 预期部署账户与 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- 源码 SHA-256：`08cce38a36947842ec06d30fe7c63c201547f7e8fd4636e9efa9ea67e732b5f5`。
- Creation bytecode：`18,819 bytes`，Keccak-256 `0x893d328b2009323ac93598620e4c957733623119c03904fc5264ae047ad24c78`。
- Runtime：`18,740 bytes`；注入预期 owner 后 Keccak-256 `0x59b63d4a8ca8a4c98b04e3e58e13f37b688d07a5a137f6748c52954aa5ecf653`。
- 未注入 immutable owner 的编译器 runtime 模板 Keccak-256：`0xe6953e4f71f3bf6670c60571154797b7c13a24535fcb8aef8f70a398bcb7d69f`。

最近一次只读估算为 `4,184,879 gas`；候选脚本按 20% 余量给出 `5,021,855 gas`。当次建议最大费用为 `0.0378816 gwei`、理论最大成本约 `0.000190235902368 ETH`。Gas 和费率会随链状态变化，部署前必须重新运行 security candidate，并以钱包当时的预估和用户确认值为准。

## 用户部署交接

1. 重新运行三个 candidate 命令和提款测试，确认源码指纹未变化。
2. 在 Robinhood / `4663` 上以 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` 直接部署 `Handler.sol` 的 `Handler`，无构造参数；使用上述编译设置。
3. 返回完整 EIP-55 Handler 地址和部署交易哈希。不要在部署步骤同时充值。
4. 验收脚本将通过两个独立 RPC 核对 receipt、creation input、runtime、owner、Oracle 和只读功能；按项目要求不读取 EIP-1967 槽。
5. QuoteEngine 注册 V4 PoolKey 且严格候选门禁通过后，再由用户确认并向 Handler 单独充值精确 `0.0001 ETH`。

部署后填写：

```json
{
  "schemaVersion": 1,
  "chainId": 4663,
  "handlerAddress": "<checksummed-handler-address>",
  "deploymentTxHash": "<deployment-transaction-hash>",
  "fundingTxHash": null
}
```

部署和充值后依次运行：

```powershell
pnpm run validate:handler:robinhood:security
pnpm run validate:handler:robinhood:price
pnpm run validate:robinhood:candidate
pnpm run validate:handler:robinhood:funded
pnpm run validate:handler:robinhood
```

## Owner 资产提取

先从 `.env.example` 创建本地 `.env`，只填写 RPC 和 owner 私钥。以下命令可能广播真实交易，只有在参数完整、chain ID、runtime、owner、余额和模拟全部通过后才会提交：

```powershell
pnpm run withdraw:handler:robinhood -- --native --confirm-handler <Handler地址>

pnpm run withdraw:handler:robinhood -- --token <Token地址> --confirm-token <Token地址> --confirm-handler <Handler地址>
```
