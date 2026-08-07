# Robinhood Handler 部署前审查

更新时间：2026-08-07

结论：Robinhood Handler 候选实现、部署前门禁、部署后双 RPC 指纹验收和真实 RouteFi V4
只读联调均已通过。用户已完成部署、V4 PoolKey 注册和 `0.0003 ETH` Handler 充值；本仓库
的验收过程没有签名或广播交易。funded 门禁已通过，当前尚未完成的是用户签名 Swap/
Liquidity 和生产发布门禁。

## 1. 候选产物

- Chain ID：`4663`
- Solidity：`0.8.34`
- optimizer runs：`200`
- `viaIR=true`
- `metadata.appendCBOR=false`
- 构造参数：空
- 预期 owner/部署钱包：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`
- source SHA-256：`08cce38a36947842ec06d30fe7c63c201547f7e8fd4636e9efa9ea67e732b5f5`
- creation bytecode：18,819 bytes
- creation hash：`0x893d328b2009323ac93598620e4c957733623119c03904fc5264ae047ad24c78`
- 注入预期 owner 后 runtime：18,740 bytes
- runtime hash：`0x59b63d4a8ca8a4c98b04e3e58e13f37b688d07a5a137f6748c52954aa5ecf653`
- EIP-170：通过

最近一次 `eth_estimateGas` 为 `4,184,879`；20% 余量为 `5,021,855`。当次 `maxFeePerGas` 为 `0.0378816 gwei`、理论最大成本约 `0.000190235902368 ETH`。部署前需重新估算，本文不构成交易授权。

## 2. 链级依赖

以下地址通过 EIP-55、非空 runtime 和只读能力验证：

| 用途 | 地址 |
| --- | --- |
| WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` |
| ETH/USD Oracle | `0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9` |
| QuoteEngine | `0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433` |
| SwapExecutor | `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f` |
| V4 PoolManager | `0x8366a39CC670B4001A1121B8F6A443A643e40951` |
| V4 StateView | `0xF3334192D15450CdD385c8B70e03f9A6bD9E673b` |

Robinhood 的验收边界按用户要求不读取 EIP-1967 implementation/admin/beacon 槽。

## 3. Handler 门禁

以下命令通过：

```powershell
pnpm run validate:handler:robinhood:price:candidate
pnpm run validate:handler:robinhood:security:candidate
pnpm run test:handler:robinhood-withdraw
```

覆盖结果：

- ETH/WETH 使用 Oracle；V2/V3 路线优先使用池现价；池读取失败可回退 Quote 估值。
- Oracle stale、非法 round、错误 Quote amount、无 runtime token 和批量隔离均按预期处理。
- Robinhood 不调用 Sequencer Uptime Feed；Oracle 失败只让展示价不可用，不阻断 RouteFi。
- V2/V3 paired-route 校验 canonical adapterData、Route hash 和直接反转路线。
- 真实 RouteFi V2 回归样本以 `0.0001 ETH` 通过买入、转账、卖出三阶段 state override 测税，返回 `statusBits=7`、`failedStage=0`。
- V4 independent-route 先使用 mock QuoteEngine/SwapExecutor 完成同样三阶段与回滚验证，
  PoolKey 注册后又使用真实 RouteFi Route 完成部署后复核。
- V4 价格使用真实 PoolManager/StateView fixture，验证 adapterData decoder、官方 PoolManager 门禁、WETH/native 规范化和 `POOL_SPOT`。
- owner、非 owner 提款、ERC-20 提款、错误 sample、错误 Route、恶意虚假卖出和余额不变测试通过。

V4 fixture：

- token：`0xe934e36A439C94017B64a3FecE66AF12099aBF50`
- pool ID：`0xd33c8fd38b06e989cdbd4dffdefab71c4bdd415b24964c8d69e38ff35b068f92`
- currency0/currency1：native zero / token
- fee / tick spacing：`10000 / 200`
- Initialize 交易：[`0xd5c74c…e719`](https://robinhoodchain.blockscout.com/tx/0xd5c74c05e885ec3feed94ccbbc465ab91d687d7660692297011e49676f50e719)
- 验证时 StateView 返回非零 `sqrtPriceX96=23480074856701356256683127755060`、`liquidity=311827232202679661716878`

该 fixture 不经过项目 QuoteEngine，因此只承担稳定回归；PoolKey 注册后的真实
`protocolType = 4` Route、SwapExecutor simulation、Gas 和 Handler V4 联调已另外通过。

真实 V4 样本为 LEVCAT `0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc`。QuoteEngine
返回 `[1, 4]` V3+V4 Route；Handler 价格结果为 `POOL_SPOT` 正数，固定 `0.0001 ETH`
state override 测税返回 `statusBits=7`、`failedStage=0`。

## 4. 部署验收结果

- Handler：`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`
- 部署交易：[`0x6b8c2d26…27a5`](https://robinhoodchain.blockscout.com/tx/0x6b8c2d26afaca0aaae1eb8d7beacebd15a465c2c60fd5c0756739bebdcbc27a5)
- 区块：`30028438`
- 部署者：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`
- receipt：`success`
- transaction：直接 contract creation，value 为 `0 ETH`
- Gas used：`4,105,481`
- creation hash：`0x893d328b2009323ac93598620e4c957733623119c03904fc5264ae047ad24c78`
- runtime hash：`0x59b63d4a8ca8a4c98b04e3e58e13f37b688d07a5a137f6748c52954aa5ecf653`
- immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`
- 当前余额：`0.000300000173103631 ETH`

两个独立 HTTP RPC 对 chain ID、部署交易、receipt、creation input、runtime、owner 和余额
返回一致。部署后的 `price` 与 `security` 验证均通过；V2/V3 routed-tax 和真实 V4
independent-tax 只读验证通过 `stateOverride` 注入固定样本，均返回 `statusBits=7`、
`failedStage=0`，未改变链上余额。

用户已确认交易
[`0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d`](https://robinhoodchain.blockscout.com/tx/0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d)
为正式 `0.0003 ETH` 充值。验证证据为：

- initiator：`0x489988D19a52A5a2f450F057F4ADEc9028a70edA`；
- 外层 target：SwapExecutor `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f`；
- 方法：`swapExactOutputWithRoute`，native requested output：`300000000000000 wei`；
- recipient：Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`；
- callTracer：唯一成功 SwapExecutor→Handler CALL，空 calldata，到账
  `300000173103631 wei`；
- 当前余额：`0.000300000173103631 ETH`。

deployment JSON 已记录 `fundingTxHash`、kind、initiator 和 requested/received wei。双 RPC
交易/receipt、外层 calldata、内部转账、余额均通过；funded 门禁直接使用真实余额完成
V2/V3 paired-route 与 V4 independent-route 三阶段测税，均返回 `statusBits=7`、
`failedStage=0`，调用前后余额不变。

## 5. 后续门禁

1. 用户完成 ETH/USDG 双向 Exact Input/Output 与 WETH/USDG V2/V3 Liquidity 签名验收。
2. 完成异常路径、生产包、线上无缓存验收和回滚点记录。
3. 只有上述写入与发布验收全部完成后，Robinhood 才能进入生产发布。
