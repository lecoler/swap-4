# BSC 内盘聚合合约参考（V1）

更新时间：2026-08-14

用途：保存 BSC 内盘聚合询价与交易合约的稳定交接事实、ABI 结构和前端解释规则，供开发、测试和
排障查询。本页不是功能上线声明；前端实现范围与发布门禁以
[`../../plans/bsc-internal-market-aggregator-integration-plan.md`](../../plans/bsc-internal-market-aggregator-integration-plan.md)
为准。

## 1. 资料解释与优先级

1. 该能力是独立的 **BSC 内盘聚合询价与交易模块**，与项目现有 RouteFi 业务无关。
2. 原始 ABI 的文件名、`internalType`、函数或结构体中仍可能出现 `RouteFiOnchain`、`Route` 等历史命名；
   这些只描述合约 ABI 形状，不代表项目业务归属，也不得让 UI 显示 RouteFi 品牌。
3. 合约由用户自行编写且未开源。按用户确认，源码验证和合约安全审计不作为本次前端接入门禁。
4. 合约返回的 `QuoteResult.amountOutMin` 是合约内部固定 10% 容差，不是用户设置的滑点保护。前端必须
   解码但忽略该字段，预览和提交统一使用项目现有
   `computeExactInputAmountOutMin(amountOut, effectiveSlippageBps)` 计算。
5. 若旧交接描述与以上四点冲突，以上述用户确认和当前开发计划为准。

## 2. 网络与合约

网络：BSC Mainnet，Chain ID `56`。

前端首版直接使用的地址：

| 角色 | 地址 | 用途 |
| --- | --- | --- |
| QuoteEngine | `0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2` | 最优路线发现、固定路线询价、Route hash |
| SwapExecutor | `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F` | 固定路线交易 target；普通 ERC-20 approval spender |
| Internal-market Adapter | `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323` | 四个平台的内盘 leg adapter |

交接清单中的内部组件；首版前端不直接调用或授权：

| 角色 | 地址 |
| --- | --- |
| Internal-market quote module | `0x14A5C0DeD7e6D447C566f87022FA5Ad03643F649` |
| VenueRegistry overlay | `0xaACa86423111351897158C1450BCc28bfe0055c0` |
| Direct-input module | `0xaF6a27040684c28BCDcda6e5116BCeF009030c87` |

2026-08-14 的仓库只读复核确认：三个前端直接使用的地址 checksum 有效；BSC RPC 返回 Chain ID `56`，
且 QuoteEngine、SwapExecutor、Adapter 均有非空 runtime code，分别为 `19,079`、`23,821`、`14,514`
bytes。该复核只证明网络、地址和已部署字节码存在，不等同于前端功能已经接入或完成真实交易验收。

## 3. ABI 文件

| 文件 | 内容 | SHA-256 |
| --- | --- | --- |
| [`quote-engine-v1.abi.json`](quote-engine-v1.abi.json) | QuoteEngine 完整交接 ABI | `ED2757F29D901058552C74FA115784D7DF39064B2D7CE7C848F152F188FA5DBD` |
| [`swap-executor-v1.abi.json`](swap-executor-v1.abi.json) | SwapExecutor 完整交接 ABI | `C555C20461C8CFA6F024C69296BB570A92AB041A02412080A3F135BE9C6CFF8F` |

原始 ABI 只用于查询、生成最小 ABI 和 selector/编码测试。生产代码不得从 `docs/` 运行时导入 JSON；
应在聚合 domain 内提取仅包含首版方法的 `as const` ABI。

### 3.1 完整 ABI 暴露的方法

QuoteEngine：

- `hashRoute`
- `quoteBestExactInput`
- `quoteBestExactOutput`
- `quoteDiagnosticsExactInput`
- `quoteRouteExactInput`
- `quoteRouteExactOutput`

SwapExecutor：

- `feeBps`
- `feeRecipient`
- `swapBestExactInput`
- `swapBestExactOutput`
- `swapExactInputWithRoute`
- `swapExactOutputWithRoute`

ABI 存在 Exact Output selector 只说明合约接口暴露了这些入口，不能证明四个官方内盘都能完成端到端
Exact Output。Flap 和 Cheese 当前官方能力明确不支持 Exact Output；首版聚合接入统一限定 Exact Input，
不得调用 `quoteBestExactOutput`、`quoteRouteExactOutput` 或 `swapExactOutput*`。

### 3.2 首版生产方法

```text
QuoteEngine
├─ hashRoute(route) -> bytes32
├─ quoteBestExactInput(params, slippageBps) -> QuoteResult
└─ quoteRouteExactInput(params, route, slippageBps) -> QuoteResult

SwapExecutor
├─ feeBps() -> uint16                         # 可选只读诊断
├─ feeRecipient() -> address                  # 可选只读诊断
└─ swapExactInputWithRoute(
     params,
     route,
     userMinOut,
     recipient,
     deadline
   ) -> amountOut
```

`quoteDiagnosticsExactInput` 只允许进入显式开发诊断脚本；正常报价失败时不得自动额外调用。
`swapBestExactInput` 不进入生产路径，交易必须复用前端已经展示并在提交前重报价确认的固定 Route。

## 4. 关键 ABI 结构

```text
QuoteParams
├─ tokenIn: address
├─ tokenOut: address
├─ amountIn: uint256
├─ amountOut: uint256
└─ feeMode: uint8

Leg
├─ protocolType: uint8
├─ venueKey: bytes32
├─ adapter: address
├─ tokenIn: address
├─ tokenOut: address
├─ pool: address
├─ fee: uint24
├─ adapterData: bytes
└─ poolHops: uint8

Route
├─ legs: Leg[]
├─ poolHopCount: uint8
└─ routeHash: bytes32

QuoteResult
├─ ok: bool
├─ route: Route
├─ amountIn: uint256
├─ amountOut: uint256
├─ amountOutMin: uint256
├─ requiredAmountIn: uint256
├─ maxAmountIn: uint256
├─ feeAmount: uint256
├─ feeToken: address
├─ candidateCount: uint256
├─ failedCandidateCount: uint256
└─ reason: bytes32
```

Exact Input 的 `QuoteParams.amountOut` 固定为 `0`。`feeMode` 使用聚合合约自己的枚举值，不能导入或
复用项目 RouteFi 的业务枚举。

## 5. 平台映射

四个平台共用 `protocolType = 7` 和 Internal-market Adapter：

| 平台 | `venueKey` | `adapterData` |
| --- | --- | --- |
| FourMeme | `0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8` | `0x` |
| OpenFour | `0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b` | `abi.encode(uint256 options, bytes proof)` |
| Flap | `0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a` | `0x` |
| Cheese | `0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77` | `0x` |

内盘 leg 固定为：

```ts
{
  protocolType: 7,
  venueKey,
  adapter: INTERNAL_MARKET_ADAPTER,
  tokenIn: normalizedSettlementToken,
  tokenOut: mainToken,
  pool: mainToken,
  fee: 0,
  adapterData,
  poolHops: 1,
}
```

`pool` 是内盘主代币地址，不是 DEX pair。OpenFour 只有在现有 runtime 明确不需要 anti-sniper proof
时才可编码空 proof；需要 proof 但拿不到合法值时必须 fail closed。

交接资料记录的官方端点如下，仅用于交叉查询；项目实现仍以当前官方内盘 Profile/runtime 为事实源，
不得因本表复制第二套平台配置：

| 平台 | 交接端点 |
| --- | --- |
| FourMeme | Helper `0xF251F83e40a78868FcfA3FA4599Dad6494E46034`；V1 Manager `0xEC4549caDcE5DA21Df6E6422d448034B5233bFbC`；V2 Manager `0x5c952063c7fc8610FFDB798152D69F0B9550762b` |
| OpenFour | Core `0xebe7b6C1089D9F72aD07f34E36d898e44E5e27f3`；Tools `0x97DA82f56FEF1A0B974587a48135fa9dA2A4E905` |
| Flap | Portal `0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0` |
| Cheese | PoolManager `0xD9CcE715619fA9082d21375B6B37A3a0d99138F4` |

原交接资料使用的外部参考入口：

- [FourMeme](https://four.meme/zh-TW)
- [FourMeme protocol integration](https://four-meme.gitbook.io/four.meme/openfour/protocol-integration.md)
- [Flap deployed contracts](https://docs.flap.sh/flap/developers/deployed-contract-addresses)
- [Cheese Melt Curve](https://cheesepad.ai/melt-curve)

## 6. Native、授权与提交语义

- Native BNB：`QuoteParams.tokenIn` 使用零地址；Route 边界使用当前 BSC canonical WBNB；交易
  `msg.value = amountIn`；不读取或发起 ERC-20 allowance。
- WBNB：QuoteParams 与 Route 都使用 WBNB 地址；`msg.value = 0`；按普通 ERC-20 授权。
- 其他 ERC-20：普通 approval spender 是 SwapExecutor
  `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F`。
- QuoteEngine 和 Adapter 不是用户 ERC-20 spender，不得加入授权管理。
- 首版 recipient 固定为当前连接账户；deadline 复用项目 EVM 全局交易策略。
- 最终只调用 `swapExactInputWithRoute`，其 `params`、Route、`userMinOut` 必须来自同一次提交前固定
  Route 重报价。

原交接资料还记录：FourMeme 曲线代币受限转账的卖出需要按 Helper 返回的官方 Manager 做精确数量授权，
且该路径要求 EOA；这些属于现有官方卖出规则，不属于首版聚合买入的 Executor allowance。

## 7. 金额、滑点与费用

聚合询价成功时：

- `amountOut` 是聚合报价金额事实；
- `amountOutMin` 只作为原始诊断字段保留，不展示、不校验、不缓存、不提交；
- `userMinOut = floor(amountOut × (10000 - effectiveSlippageBps) / 10000)`，必须通过项目共享 helper
  使用 `bigint` 计算；
- 手动/自动滑点只应用一次，不再叠加合约内部固定 10% 容差；
- `feeAmount/feeToken` 按合约实际返回值展示为聚合交易费，不在前端写死费率，也不套用 RouteFi UI
  展示偏移。

原交接快照记录部署时 fee 配置为 `80 bps`，并描述了结算点扣费行为；该值只能作为部署记录查询，
不能替代每次报价返回值或当前合约只读结果。

该快照记录的费用落点为：common/settlement token 从输入进入时先扣一次费用；卖出到达 settlement
token 时扣一次；未注册为 settlement token 的平台特定募集币直买不人为创建收费点；平台曲线自身费用
继续包含在平台报价中。首版前端只消费 `feeAmount/feeToken`，不根据这段历史描述自行推导费用。

## 8. Route 与缓存边界

- 输入已是规范化后的实际募集币边界时，构造单个末尾内盘 leg。
- 其他受支持 common token 先通过 `quoteBestExactInput` 发现普通兑换段，再追加唯一内盘 leg。
- 完整 Route 必须通过 `hashRoute` 取得 hash，再用 `quoteRouteExactInput` 按当前金额确认。
- 缓存只保存已校验的固定 Route 和必要上下文，不保存最终报价、`amountOutMin`、recipient、allowance、
  calldata 或 deadline。
- 缓存命中后仍要按当前金额固定 Route 重报价；后台静默发现只更新下一次可用 Route，不得改变已经
  claim 的提交快照。

## 9. 交接验证记录的解释

原交接材料记录了以下合约侧结果，保留用于后续排障比对，不视为本前端仓库已经完成的验收：

- 内盘 adapter/quote、费用落点、路由边界和回归测试 `33/33` 通过；
- BSC fork 上 FourMeme、OpenFour、Flap、Cheese 的真实询价与买卖 round trip 通过；
- 部署/config receipt `13/13`、主网 canary receipt `21/21` 状态为成功；
- 四个平台分别完成 `0.0001 BNB` 买入与全量卖出 canary；
- Executor、Adapter 和样本资产未留下交接记录所检查的残余余额；
- 原有 Executor 与新 Executor 在交接时都保持 live/authorized；
- 新 Executor 和 Adapter 未保留交接检查所覆盖的 BNB、WBNB 或样本代币余额，临时平台授权已被消耗；
- 八笔费用事件均被记录；
- runtime 大小记录为 Executor `23,821`、Adapter `14,514`、quote module `8,204`、direct-input module
  `3,222`、Registry overlay `7,702` bytes，均低于 EIP-170 限制；
- 部署 dry-run 使用 read-through VenueRegistry overlay 兼容旧 Registry 无法解码新增
  `protocolType = 7` 的限制；旧 Registry、旧 QuoteEngine 和旧 SwapExecutor 未被修改。

前端开始实施后仍必须使用确定性单元/组件/E2E、两个公共 BSC RPC 的只读 smoke、bundle/首屏门禁和
用户明确授权的小额真实交易分别完成自己的验收，不能用上述合约交接记录替代。

## 10. 原合约工程交接材料

以下是原合约工程中的交接路径和部署数据，只用于定位原始材料；它们不一定存在于本前端仓库，也不
构成本前端执行脚本的授权：

- dark deployment：`packages/contracts/script/DeployRouteFiBscInternalMarketsV1.s.sol`
- resumable live canary：`packages/contracts/script/CanaryRouteFiBscInternalMarketsV1.s.sol`
- offline rollback：`packages/contracts/script/RollbackRouteFiBscInternalMarketsV1.s.sol`
- sanitized manifest：
  `packages/contracts/deployments/bsc/routefi-internal-markets-v1-2026-08-14.json`
- 新 Executor 在部署时先保持 paused，完成 readback 和 archive-backed simulation 后才启用；旧生产
  Executor 在部署和 canary 期间保持 unpaused/authorized。
- 交接记录的部署与 canary gas 成本为 `0.0013167482 BNB`；四个平台 canary 的总输入为
  `0.0004 BNB`，随后卖出回款。

原交接还记录了合约侧防护：不提供用户可控 `target.call(data)`；四个平台端点被固定并与 Registry
交叉检查；迁移/暂停/募集币/方向/proof 等平台状态按对应官方合约校验；Adapter 临时授权在调用后归零，
小额舍入退款返回交易 recipient。这些信息保留用于诊断，但按用户确认不作为本前端计划的源码审计门禁。
