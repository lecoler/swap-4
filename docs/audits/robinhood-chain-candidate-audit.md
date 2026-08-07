# Robinhood Chain 候选审计

更新时间：2026-08-07

状态：`passed`

本记录对应 chain ID `4663` 的只读接入候选。验证过程没有签名、广播、授权、部署、
充值或发送资产。完整、可复现的当次机器报告位于本地忽略目录
`.tmp/robinhood-candidate-validation-latest.json`。

## 执行入口

```powershell
pnpm run validate:robinhood:candidate
```

本次严格复核执行时间为 `2026-08-07T09:37:37.029Z`，未使用 V4 pending 豁免。两个 HTTP endpoint
`h4663-913c`、`h4663-rpc` 与 WSS endpoint `s4663-913c` 均返回 chain ID
`4663`；HTTP CORS、JSON-RPC Batch、`eth_feeHistory` 和 EIP-1559 base fee 通过，
WSS 握手与 `eth_chainId` 通过。报告和本文不记录完整 QuickNode URL。

## 地址、runtime 与代币

以下 runtime 在两个 HTTP endpoint 上一致。Robinhood 的用户批准边界是不读取
EIP-1967 implementation/admin/beacon 槽。

| 合约 | 地址 | runtime bytes | keccak256 |
| --- | --- | ---: | --- |
| WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | 2,202 | `0x5706be52f64875fee65a2cec0d80e47a23d8793cbe85d214b48445e2d05f5353` |
| USDG | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | 170 | `0x864cc9ad53b338b82da1f7cab85ab0b3d5c8861acb422b6fec63cf36234f36a6` |
| QuoteEngine | `0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433` | 13,777 | `0x10fdede1558774ee6142bf0cddc5fa18a61b41206d03671683eee4a32e00d853` |
| SwapExecutor | `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f` | 21,730 | `0xd244208d3f74899fd75e195734dfa92cdb476e95418a529b1e41e8f91c56d704` |
| V2 Factory | `0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f` | 13,859 | `0xbab145d02e7005f0d84c6c1639d39b799b0ea16df99ebbdaf5a14d9da820b4e0` |
| V2 Router02 | `0x89e5DB8B5aA49aA85AC63f691524311AEB649eba` | 21,902 | `0xbd55ea26b2f8d42a8ff151511cef92a326a9817686899fe96a8a8f81ee7fc55e` |
| V3 Factory | `0x1f7d7550B1b028f7571E69A784071F0205FD2EfA` | 24,535 | `0xec72b1abd1f2faee020cfea9c646bd8994f9fb389054f6e574f103a895091739` |
| V3 PositionManager | `0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3` | 24,384 | `0x0a493d1af3d0f25fed8efa205244ebee14114267a08647fc38c515c7cd6ead4f` |
| V3 SwapRouter02 | `0xCaf681a66D020601342297493863E78C959E5cb2` | 24,497 | `0x6f36c378e272c6324c48f045182bcb54bd8ad654cf9ebd42e8893d52c4cb25dc` |
| V4 PoolManager | `0x8366a39CC670B4001A1121B8F6A443A643e40951` | 24,009 | `0xbd3881180b547f5fe817545743cfb4343e96b1bc6640dcd70c106b0066e95626` |
| V4 Universal Router | `0x8876789976dEcBfCbBbe364623C63652db8C0904` | 24,546 | `0x2ce6aaaf9f4151f5e1cbf774668772f17f532ae11b15e9284fd0a072a8b0fbde` |
| V4 Quoter | `0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94` | 6,118 | `0xd707b1da8cb165e5ea35a3b4450d971eb562ec171e23492aa117036b78a868f6` |
| V4 StateView | `0xF3334192D15450CdD385c8B70e03f9A6bD9E673b` | 3,531 | `0x7d9c591e0956fd89d98feb4ffcfe8bf1f7a62bd485edd979fa21d104b49878a6` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | 9,152 | `0x5208783f52488f7d3493e5e38311ab707c1d75457fe472a19b0b4d57d66a7fca` |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | 3,808 | `0xd5c15df687b16f2ff992fc8d767b4216323184a2bbc6ee2f9c398c318e770891` |
| ETH/USD Oracle | `0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9` | 9,571 | `0xbd6f524cdc4268b6bd1bb6f77a8821faeea9c52ee9e0afa0b6d948ce82c966c2` |

代币只读结果一致：WETH 为 `WETH / WETH / 18`，USDG 为
`Global Dollar / USDG / 6`。WETH `deposit()` 与 `withdraw(0)` 的只读兼容检查通过。

V2 Router 的 Factory/WETH、V3 Router 与 PositionManager 的 Factory/WETH9 均与锁定
地址一致；V3 fee/tickSpacing 为 `100/1`、`500/10`、`3000/60`、`10000/200`。

## Oracle 与 RouteFi

Oracle 返回 `ETH / USD`、8 decimals；latest round
`18446744073709553047` 与前一历史 round 的 answer、时间和
`answeredInRound >= roundId` 校验通过，latest round 未超过 `86,400` 秒 stale 上限。
Handler 仍需在候选测试中覆盖 stale、未来时间、零 answer 和非法 round 的负向分支。

ETH↔USDG、WETH↔USDG 四个方向的 Exact Input、Exact Output、固定 Route 刷新、
Route hash、fee token 白名单和最终 SwapExecutor calldata 编码均在两个 RPC 上通过。
本次最优路线为 V3，产品级 Exact Output 不要求强制出现 V4 leg。

动态回归池在本次区块窗口中至少锁定：

- V2：`0xF8BC08092C06dB6148114DCf82AF881F1085f92b`，实际 `protocolType = 0`；
- V3：`0xc6911796042b15d7Fa4F6CDe69e245DdCd3d9c31`，实际 `protocolType = 1`。
- V4：LEVCAT `0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc`，实际混合 Route
  `protocolType = [1, 4]`。

协议归属以每次执行返回的 Route 为准，不把上述地址长期绑定到某个协议。

## V4 严格门禁

用户已确认 QuoteEngine 完成 LEVCAT PoolKey 注册。严格门禁从当前 QuoteEngine 取得
`0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc` 的有效 V3+V4 混合 Exact Input Route，
Route hash 为
`0x1a39e0179e92b25f58ac298e6f866d00876eb219fd6886550714b89d79982adc`。
adapterData、route hash、SwapExecutor `eth_call` 与 `eth_estimateGas` 均通过；两个 HTTP
endpoint 的 Gas 估算分别为 `1,301,482` 与 `1,301,419`。因此 V4 PoolKey、Route 消费、
simulation 与 Gas 门禁已通过。

LEVCAT 地址 checksum、metadata 与非空 runtime 已核对；其 runtime 是标准 45-byte EIP-1167
minimal proxy，指向已验证实现
`0xb7d4470443689995E286bEaAf456d24762703F05`。该信息只记录验收样本身份，不把代币代理
实现作为项目核心地址门禁。

其余候选当前返回 V3 fallback，不影响上述已锁定 V4 样本的严格结论。WOOF、MOW 和
DEALSEAL 均未进入门禁输入。Route、Gas 和池流动性具有时效性，发布前仍须重跑严格命令，
但 PoolKey 注册不再是当前阻塞项。

## 来源

- [Robinhood Chain 网络与 RPC](https://docs.robinhood.com/chain/connecting/)
- [Robinhood Chain 合约](https://docs.robinhood.com/chain/contracts/)
- [Uniswap V2 Deployments](https://developers.uniswap.org/docs/protocols/v2/deployments)
- [Uniswap V3 Robinhood Deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments)
- [Uniswap V4 Deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)
- [Chainlink Robinhood Feed Directory](https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json)
