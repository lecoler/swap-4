# RouteFi 路线协议与池展示规范

更新时间：2026-08-07

本文定义 `QuoteEngine.quoteBest...` 返回的 `quoteResult.route.legs[]` 在前端展示时的字段语义。普通兑换的询价和交易主流程以 [`routefi-onchain-integration.md`](routefi-onchain-integration.md) 为准。

## 核心结论

- 前端展示路线时，不要依赖后台池子注册数据库；应直接解析合约 quote 返回的 `quoteResult.route.legs[]`。
- 每个 `leg` 都包含协议、venue、token、池子、fee 和 adapter data，足够支持“走了什么协议、什么池子、什么 fee、几跳”的展示。
- V2/V3 的真实池地址在 `leg.pool`。
- Pancake Infinity / Uniswap V4 的 `leg.pool` 是 `address(0)`，不要当真实池地址展示；真实 `poolId` 需要从 `leg.adapterData` decode。
- `protocolType=0/1` 只是 V2-like/V3-like，不一定是 Pancake；如果要显示具体 venue，必须优先使用 `venueKey`。未知 venue 必须使用中性的 `V2-like` / `V3-like`，不得误标为 Pancake。
- `protocolType=5` 是 `NATIVE_BRIDGE`，表示当前链 `native <-> wrappedNative` 内置桥接，不是 DEX 池子；W 前端 direct pair 仍优先走本地 `native-wrap`。

## Route Leg 字段

| 字段 | 含义 | 前端使用方式 |
| --- | --- | --- |
| `protocolType` | 合约协议枚举 | 基础 DEX 类型判断；需要结合 `venueKey` 才能细分 V2-like |
| `venueKey` | bytes32 venue 标识 | 优先映射展示名，例如 Pancake V2、Pancake V3、Pancake Infinity CL、Uniswap V4、FSTSwap |
| `adapter` | adapter 合约地址 | 通常只用于 debug，不作为用户主界面信息 |
| `tokenIn` / `tokenOut` | 当前 leg 的输入/输出 token | 用前端 token map 转 symbol；缺失时显示短地址 |
| `pool` | 池地址字段 | V2/V3 为真实池地址；Infinity/UniV4 为 `address(0)`；Native Bridge 不展示池地址 |
| `fee` | fee 值 | V2-like 按 bps 显示；V3/Infinity/UniV4 按 fee tier 显示 |
| `adapterData` | adapter 编码数据 | V2/V3 通常不展示；Infinity/UniV4 需要 decode 出 `poolId` 等池配置 |
| `poolHops` | 当前 leg 内部池跳数 | 高级详情可展示；路径主界面仍按 `legs[]` 分段 |

`route.poolHopCount` 表示整条路线总池跳数；`route.routeHash` 可放进高级详情或 debug 信息，便于排查。

## protocolType 与池子展示

| protocolType | 合约枚举 | 推荐展示 | 池子来源 | 注意事项 |
| --- | --- | --- | --- | --- |
| `0` | `V2_LIKE` | 优先用 `venueKey`，未知时显示 V2-like | `leg.pool` | 不要只凭 `protocolType=0` 写死 Pancake V2 |
| `1` | `V3_LIKE` | 优先用 `venueKey`，未知时显示 V3-like | `leg.pool` | `leg.fee` 是 V3 fee tier，例如 `100`、`500`、`2500`、`3000`、`10000` |
| `2` | `INFINITY` | Pancake Infinity CL | `adapterData.pool.poolId` | `leg.pool` 为 `address(0)`，必须 decode `adapterData` |
| `3` | `CUSTOM_ROUTER` | 优先用 `venueKey`，否则显示 Custom Router | 由 route leg 决定 | 前端可正常解析和展示；仅 Handler paired-route 测税不支持该 family |
| `4` | `UNISWAP_V4` | Uniswap V4 | `adapterData.pool.poolId` | `leg.pool` 为 `address(0)`，必须 decode `adapterData` |
| `5` | `NATIVE_BRIDGE` | Native Bridge | 无 | 用于当前链原生币与 wrapped native；不展示 DEX 图标，不 decode `adapterData`，不把 `leg.pool` 当真实池 |

## venueKey 映射

补充文档给出的 venue 标识如下，前端实现具体 venue 展示时应按 `venueKey.toLowerCase()` 映射：

| venueKey 源值 | 展示名 |
| --- | --- |
| `id("PANCAKE_V2")` | `Pancake V2` |
| `id("PANCAKE_V3")` | `Pancake V3` |
| `id("PANCAKE_INFINITY")` | `Pancake Infinity CL` |
| `id("UNISWAP_V2")` | `Uniswap V2` |
| `id("UNISWAP_V3")` | `Uniswap V3` |
| `id("UNISWAP_V4")` | `Uniswap V4` |
| `id("FST_SWAP")` | `FSTSwap` |
| `id("CUSTOM_ROUTER")` | `Custom Router` |
| `id("NATIVE_BRIDGE")` | `Native Bridge` |

Uniswap V2/V3 仍分别使用通用 `protocolType=0/1`，具体 DEX 名称由正式 `venueKey` 区分：

| protocolType | venueKey label | UI label |
| --- | --- | --- |
| `0` | `UNISWAP_V2` | `Uniswap V2` |
| `1` | `UNISWAP_V3` | `Uniswap V3` |

Base 实测 ETH→USDC Route 的 `venueKey=id("UNISWAP_V3")`，因此展示为 `Uniswap V3`。Base Swap 不读取 Liquidity 的 DEX 列表来过滤 Route；Infinity、Custom Router、Uniswap V4、Native Bridge 以及未知 venue 仍按 QuoteEngine 返回结果进入现有展示、刷新、固定 Route 校验与提交路径。

`UNIV2` / `UNIV3` 不是 RouteFi venue alias，只可能出现在历史测试 token 标签中；不得加入 venue 映射或用于触发交易策略。

当前 W 兑换路径只显示 DEX 图标，并把完整协议名保留在 `title` / `aria-label` 中；FSTSwap 已接入本地 `fstswap.webp` 图标。OpenFour 内盘如果相邻 token 名称能命中 `Cubepeg`、`Goplus Creator Incentives`、`Goplus SkillRoyalty`、`Likwid Dex`，则显示对应 WebP 图标；未命中时回退默认 `fourmemev2.webp`。

Native Bridge 没有 DEX 图标；路径中只显示 token 箭头，高级详情保留 `Native Bridge` 标签。

## Infinity / UniV4 adapterData

当 `protocolType=2` 或 `protocolType=4` 时，池详情不在 `leg.pool`。前端如果要展示池 ID、hooks、tickSpacing 或是否启用报价/交易，需要 decode `leg.adapterData`。

Pancake Infinity CL 的 adapter data 结构：

```ts
tuple(
  bytes32 poolId,
  bytes32 venueKey,
  address poolManager,
  address currency0,
  address currency1,
  address hooks,
  uint24 fee,
  int24 tickSpacing,
  bytes32 parameters,
  bytes hookData,
  bytes32 hookDataHash,
  bool quoteEnabled,
  bool swapEnabled,
  uint8 hookStatus,
  bytes extraData
)
bool zeroForOne
```

Uniswap V4 的 adapter data 结构：

```ts
tuple(
  bytes32 poolId,
  bytes32 venueKey,
  address poolManager,
  address currency0,
  address currency1,
  uint24 fee,
  int24 tickSpacing,
  address hooks,
  bytes hookData,
  bytes32 hookDataHash,
  bool quoteEnabled,
  bool swapEnabled,
  uint8 hookStatus,
  bytes extraData
)
bool zeroForOne
```

当前高级详情弹层展示字段：

- `poolId`：池 ID，短 bytes32 展示。
- `currency0` / `currency1`：池子两侧 token。
- `fee`：fee tier。
- `tickSpacing`：CL 池 tick 间距。
- `hooks`：hooks 地址，短地址展示。
- `quoteEnabled` / `swapEnabled`：池子是否允许报价和交易。
- `zeroForOne`：当前 leg 方向，仅用于 debug 或高级详情。

## UI 注意事项

- 两跳路线应显示两段 `legs`，不要把多个池子合并成一个。
- 用户交易前，`SwapExecutor` 会重新 quote supplied route；如果前端展示的 route 过期，交易可能因为 `REQUOTE_BELOW_MIN_OUT` 或 `QUOTE_FAILED` 回滚。
- 新开盘池子刚出现时不展示假报价；`NO_ROUTE` 沿用“暂无可用流动性”提示，并由按 `max(1_000, floor(expectedBlockTimeMs / 0.3))`（单位 ms）计算的 quote 调度继续重试（BSC 1500ms、Base 6666ms）。
- 主交易明细保持轻量：当前只在兑换路径箭头显示 DEX 图标，并在 RouteFi route 有 `legs[]` 时显示放大镜详情入口。
- 主交易明细支持三跳及后续更长路线：四个代币节点与三段协议箭头保持单行，桌面箭头收敛为 40px、移动端为 32px，节点间距同步压缩；宽度不足时只允许中间路径轨道横向滚动，左侧标签、右侧详情入口和整页宽度保持固定。超长 token symbol 单项省略并通过 `title` 保留完整值，不得删除中间 token、DEX 图标或协议无障碍信息。
- RouteFi 高级路线详情已实现为按需加载弹层，入口位于交易明细的“兑换路径”行；弹层复用 `CopyIconButton`，池地址、poolId、adapter、hooks 和 route hash 均可复制。
