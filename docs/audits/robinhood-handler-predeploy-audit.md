# Robinhood Handler 部署前审查

更新时间：2026-08-07

结论：Robinhood Handler 候选实现和部署前门禁已通过，当前停在用户部署签名点。验证过程没有部署、签名、充值或广播交易。QuoteEngine 尚未注册 V4 PoolKey，因此真实 RouteFi V4 联调仍是部署后的生产门禁，不影响先部署 Handler。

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
- V4 independent-route 使用 mock QuoteEngine/SwapExecutor 完成同样三阶段与回滚验证。
- V4 价格使用真实 PoolManager/StateView fixture，验证 adapterData decoder、官方 PoolManager 门禁、WETH/native 规范化和 `POOL_SPOT`。
- owner、非 owner 提款、ERC-20 提款、错误 sample、错误 Route、恶意虚假卖出和余额不变测试通过。

V4 fixture：

- token：`0xe934e36A439C94017B64a3FecE66AF12099aBF50`
- pool ID：`0xd33c8fd38b06e989cdbd4dffdefab71c4bdd415b24964c8d69e38ff35b068f92`
- currency0/currency1：native zero / token
- fee / tick spacing：`10000 / 200`
- Initialize 交易：[`0xd5c74c…e719`](https://robinhoodchain.blockscout.com/tx/0xd5c74c05e885ec3feed94ccbbc465ab91d687d7660692297011e49676f50e719)
- 验证时 StateView 返回非零 `sqrtPriceX96=23480074856701356256683127755060`、`liquidity=311827232202679661716878`

该 fixture 不经过项目 QuoteEngine，因此不能替代 PoolKey 注册后的真实 `protocolType = 4` Route、SwapExecutor simulation 和 Gas 门禁。

## 4. 部署后续

1. 用户以预期 owner 在 Robinhood / `4663` 直接部署，无构造参数。
2. 用户返回完整 EIP-55 Handler 地址与部署交易哈希。
3. 将地址与交易写入 `ca/robinhood/deployments/robinhood-mainnet.json`，使用两个独立 RPC 核对 receipt、creation input、runtime 与 owner。
4. QuoteEngine 注册 V4 PoolKey 后运行无豁免候选验证和真实 V4 Handler 联调。
5. 严格 V4 门禁通过后，用户单独确认并充值精确 `0.0001 ETH`，再运行 funded 门禁。
6. 只有部署、V4、funded 与前端验收全部完成后，Robinhood 才能进入生产 Registry。
