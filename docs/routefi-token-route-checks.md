# RouteFi Token Route Checks

更新时间：2026-07-12

本文记录对用户指定 BSC token 的 RouteFi 只读报价核对。检查命令：

```powershell
node scripts/verify-routefi-token-routes.mjs
```

本检查只执行 `eth_call` / metadata 读取，不连接钱包、不签名、不授权、不提交交易。

## 模拟测税路由规则

本页下方的买卖 Route 表仍是普通交易的两个方向独立报价快照，不能直接解释为代币固有买税/卖税。当前前端的 Handler 模拟测税使用更严格的同一池序列反向规则：

1. selection init 先调用 `quoteBestExactInput(BNB -> token)` 发现买入 Route。
2. 接受 1–4 条连续 legs；每条 leg 必须是单 pool hop 且协议为 V2-like / V3-like。
3. 卖出 Route 按买入 legs 的逆序构造；每条 V2 leg 反转 `abi.encode(address[] path)`，每条 V3 leg 反转 `abi.encode(bytes packedPath)`，同时保持原 pool、adapter、venue 和 fee。
4. 反向 Route 不复用买入 `routeHash`；必须调用 QuoteEngine `hashRoute` 取得方向正确的新 hash。
5. 使用 `quoteRouteExactInput(token -> BNB, reverseRoute)` 验证同一组池逆序反向的卖出 Route，再把正反 Route 一起传给 Handler。
6. 任一步失败时该 token 本轮税率为 `unavailable`，不得回退独立卖出 `quoteBest`，也不得把失败显示为 0 税。

三个依赖阶段不能放进同一个 Multicall3，因为后续 calldata 依赖前一阶段的返回值。多个 token 在每个阶段内仍统一批量读取；反向 hash 按 `chainId + buyRoute.routeHash` 做页面生命周期内存缓存，路由未变化的周期刷新不重复调用 `hashRoute`。测税管线不得阻塞普通交易 quote、Handler 当前价或页面主体。

2026-07-12 BSC 只读回归：`0xE054017a2F0ECFa294b08a74AF319bce0b985A39` 的买卖测税均使用 V2 pool `0x8562FAEA3faa2fB9fd5a9281d3CB4f27749a73Aa`，Handler 返回 buy `449 bps`、sell `450 bps`（整数向下取整后均约为 4.5%）。`0xBABA357E8629362c22d5dEAeb37e1d9789251C24` 使用 `WBNB → USDT` V3 与 `USDT → token` V2 两腿买入路线，反向卖出按两个池逆序执行，Handler 返回 `statusBits=3`、`failedStage=0`；当次快照为 buy `590 bps`、sell `873 bps`。USDT 回归为 `0/0 bps`。验证仅使用 `eth_call`，未发送交易。

## 检查环境

| 项 | 值 |
| --- | --- |
| Chain | BSC Mainnet |
| Chain ID | `56` |
| Block Number | `108911867` |
| QuoteEngine | `0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0` |
| WBNB | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` |
| Buy sample | `0.001 BNB` |
| Sell sample | `0.001 token` |
| Slippage | `100` bps |

“当前 RouteFi 无可用报价”表示当前 QuoteEngine 在上述样本金额下返回 `ok=false` 或 `amountOut=0`，前端普通 RouteFi swap 不应提交该 route。它不代表该 token 在所有 DEX、所有金额下永久不可交易。

## 结果汇总

| 标签 | 用户提供地址 | Checksum 地址 | Token | Bytecode | 买入 BNB -> Token | 卖出 Token -> BNB | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 薄饼V4 | `0x30117e4bc17d7b044194b76a38365c53b72f7d49` | `0x30117E4bC17d7B044194b76A38365C53b72F7D49` | `GWEI`, 18 decimals | 有 | `ok=false`, `NO_ROUTE`, candidates `38`, failed `26` | `ok=false`, `NO_ROUTE`, candidates `4`, failed `4` | 当前 RouteFi 无可用报价 |
| UNIV2 | `0xbe95e30fdcf5229241cf6e1edf1420fd066170cb` | `0xbE95e30fDcf5229241CF6e1EdF1420fd066170cB` | `DWA`, 18 decimals | 有 | `ok=false`, `NO_ROUTE`, candidates `13`, failed `1` | `ok=false`, `NO_ROUTE`, candidates `1`, failed `1` | 当前 RouteFi 无可用报价 |
| UNIV3 | `0x39b58c3930d4352b2e4d8697ea6188c864455555` | `0x39B58C3930d4352B2E4d8697EA6188C864455555` | `DAGOU`, 18 decimals | 有 | `ok=true`, `0.015363335423501933`, `Pancake V3 -> Pancake V3` | `ok=true`, `0.000061499594723947 BNB`, `Pancake V3 -> Pancake V3` | 可报价 |
| UNIV4 | `0x50cf67a0f0a53a792de1db62cff337e43e3ee5f5` | `0x50Cf67A0F0a53A792de1DB62cFF337E43E3EE5f5` | `PTC`, 18 decimals | 有 | `ok=true`, `156.399095818460899939`, `Pancake V3 -> Pancake V2` | `ok=true`, `0.000000000472169337 BNB`, `Pancake V2 -> Pancake V3` | 可报价；样本路径不是 UniV4-only |
| FST | `0xba7cf4abce45bdb2893a23c6d1906f87026303c5` | `0xBA7cF4ABce45bDB2893A23c6d1906f87026303C5` | `CFIST`, 9 decimals | 有 | `ok=true`, `0.036480506`, `Pancake V2` | `ok=true`, `0.00002683080175961 BNB`, `Pancake V2` | 可报价 |

## 详细 route 数据

| 标签 | 方向 | Route Hash | amountIn | amountOut | amountOutMin | protocols | reason |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 薄饼V4 | Buy | `0x0000000000000000000000000000000000000000000000000000000000000000` | `1000000000000000` | `0` | `0` | `[]` | `NO_ROUTE` |
| 薄饼V4 | Sell | `0x0000000000000000000000000000000000000000000000000000000000000000` | `1000000000000000` | `0` | `0` | `[]` | `NO_ROUTE` |
| UNIV2 | Buy | `0x0000000000000000000000000000000000000000000000000000000000000000` | `1000000000000000` | `0` | `0` | `[]` | `NO_ROUTE` |
| UNIV2 | Sell | `0x0000000000000000000000000000000000000000000000000000000000000000` | `1000000000000000` | `0` | `0` | `[]` | `NO_ROUTE` |
| UNIV3 | Buy | `0x9d9fde9c0e0511b25f1365e5dc8964f54ec09dba78eaab4613414052d33b9dd9` | `1000000000000000` | `15363335423501933` | `15209702069266913` | `Pancake V3 -> Pancake V3` | `ok` |
| UNIV3 | Sell | `0x000fe377648160aac70179d17dc0b4dce770efc756981d6d8786f13aa34a2b7f` | `1000000000000000` | `61499594723947` | `60884598776707` | `Pancake V3 -> Pancake V3` | `ok` |
| UNIV4 | Buy | `0xcd90b78d5ee7db450e18bec46417c208e2849589c7d6b553eb4749ae29efab77` | `1000000000000000` | `156399095818460899939` | `154835104860276290939` | `Pancake V3 -> Pancake V2` | `ok` |
| UNIV4 | Sell | `0xa23a2c170927c89753a9f0745fb6d9a449e75e01e7a1ba8704a7ca3cf2335dff` | `1000000000000000` | `472169337` | `467447643` | `Pancake V2 -> Pancake V3` | `ok` |
| FST | Buy | `0x15ee9a9401714aad9cfe46fe085fbd54fadb07939decaad09ce2de737de1a82a` | `1000000000000000` | `36480506` | `36115700` | `Pancake V2` | `ok` |
| FST | Sell | `0x847b46aaaeb3380e34ebed4f5f465001400e4a9a83b82d5d493bd4c0806b7f57` | `1000000` | `26830801759610` | `26562493742013` | `Pancake V2` | `ok` |

## 复核说明

- 这份报告是指定 block 附近的只读报价快照。RouteFi registry、池状态或样本金额变化后，结果可能变化。
- `UNIV4` 标签对应 token 当前可报价，但样本最佳路径走 `Pancake V3 -> Pancake V2` / `Pancake V2 -> Pancake V3`，不是 UniV4-only 路径。
- 若用户界面仍显示无法交易，需要继续检查前端 token pair 是否至少一边属于当前 `common-tokens.ts` 集合（当前为 BNB/WBNB/USDT/USDC/USD1/FIST）、quoteSide 是否为 exact input、以及前端是否把 `NO_ROUTE` 正确映射到禁用主按钮文案。
