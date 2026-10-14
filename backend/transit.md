# Transit 池信息接口

状态：2026-10-10 已部署至 `https://api.muskswap.club/pools/quote`，当前分支的前端 Worker 已接入，生产前端未发布。此接口用于补充池来源，不提供可执行报价。

## 请求

`GET /pools/quote`，六个必填参数：

| 参数 | 含义 |
| --- | --- |
| `chainId` | EVM 链 ID；不写死 Robinhood，实际支持范围由 Transit 决定 |
| `tokenIn` / `tokenOut` | 输入/输出合约地址，原生币使用零地址 |
| `decimalsIn` / `decimalsOut` | 对应代币精度，0–255 |
| `amountIn` | 采样输入数量，最小单位的正整数字符串，不经浮点数转换 |

不接收任意上游地址、用户钱包、执行器、授权地址等参数。服务固定请求官方 `/v3/transit/swap`，使用固定采样账户、`part=5`、`impact=500`、`amountOutMin=0` 和 `ns=ethereum`，仅询价，不签名或交易。

```text
/pools/quote?chainId=4663&tokenIn=0x5fc5360d0400a0fd4f2af552add042d716f1d168&tokenOut=0x0000000000000000000000000000000000000000&decimalsIn=6&decimalsOut=18&amountIn=1000000
```

Transit 根据币对和采样金额选择路线；返回的池不是全市场池清单。Worker 的固定采样精度、数量及缓存策略见[池来源文档](../docs/trading/swap-aggregator/pool-sources.md)，不能把不同采样金额的结果当作全量覆盖。

## 响应

外层：`schemaVersion: 1`、`chainId`、`tokenIn`、`tokenOut`、`status: ready|empty`、`coverage: partial`、`pools`、`skipped`。不返回来源字段；Worker 在来源模块内部标记来源。
`skipped` 为跳过的不支持、无效或冲突记录数；重复的相同池正常合并，不计入跳过。

`pools` 的字段：

| 池类型 | 保留字段 |
| --- | --- |
| V2 | `id`（池地址）、`protocol: 0`、`token0`、`token1`、`factory` |
| V3 | 同上，`protocol: 1`；官方有有效费率时附 `fee`（百万分之一单位） |
| V4 | `id`（PoolId）、`protocol: 2`、`token0`、`token1`、`manager`；完整时附 `key: {currency0,currency1,fee,tickSpacing,hooks}` |

仅取 `data.simulate.data.data` 的 `pool_info_map`、`v3_pool_info_map`、`v4_pool_info_map` 及 routes 中的同类信息。兼容全局 `chainId:factory#id`、路线 `factory#id` 和 V2/V3 路线池地址索引；按链/池身份合并，有冲突的身份剔除。

- V4 使用 PoolKey 的 `fee`，保留动态标记 `8388608`；不使用 `fee_array` 的当前成交费率覆盖它。
- Key 不完整时只返回已有身份线索，不补造零 Hook/默认 fee；其他 V4 变体的非空 `parameters` 不伪装为 Uniswap V4 Key。
- 不返回 calldata、授权目标、用户收款地址、报价数量、市价、`hook_data`、执行图或完整原始响应。不把缺失深度当作 0，也不推导 V2 手续费。
- 地址格式、链/币对和重复冲突在服务端校验。PoolId 重算、Factory/Manager 支持范围及链上状态仍由后续候选消费流程核验；池元数据不直接授权执行。
- 输入金额始终用字符串传递；只转换有严格范围的 chainId、decimals、fee、tickSpacing，响应不携带上游大整数金额。

## 错误与运行边界

| HTTP | `error` 与含义 |
| --- | --- |
| 400 | `INVALID_PARAMS`：字段缺失、重复、额外字段或格式错误 |
| 403 | Nginx `REQUEST_FILTERED`：来源/请求特征被轻量过滤，规则见[后端说明](README.md#请求规则) |
| 429 | `TRANSIT_RATE_LIMITED`，或 Nginx `BUSY`（全站业务并发已满），附 `Retry-After` |
| 502 | `TRANSIT_QUOTE_FAILED` / `TRANSIT_METADATA_UNAVAILABLE` / `TRANSIT_PAIR_MISMATCH`：上游业务失败、缺池结构或币对不符 |
| 502 | `TRANSIT_HTTP_ERROR` / `TRANSIT_INVALID_JSON` / `TRANSIT_RESPONSE_TOO_LARGE` / `TRANSIT_UNAVAILABLE`：上游 HTTP、格式、大小或网络错误 |
| 503 | `BUSY`：本进程已有 32 个进行中的采集，附短期 `Retry-After` |
| 504 | `TRANSIT_TIMEOUT`：上游总耗时达到 10 秒 |

未知结构和上游失败不伪装成空池列表，不泄漏原始错误正文。成功非空池身份按六个请求参数缓存 5 秒，最多 32 条、16 MiB，从成功写入时计龄，命中不续期；跨用户共享，不缓存金额报价、空结果或错误。相同参数的在途请求只采集一次，一个消费者取消不影响其余请求，全部取消才终止采集。单次上游不重试，响应上限 2 MiB。连接复用使用 Node 原生 HTTPS Agent。

实现：[`transit/pools.mjs`](transit/pools.mjs) 负责字段归一化，[`transit/server.mjs`](transit/server.mjs) 负责 HTTP，[`transit/transport.mjs`](transit/transport.mjs) 负责固定上游传输。独立的 TokenPocket dexs 路线接口见 [quote3.md](quote3.md)，不改变此接口的池提取规则。部署及验证入口统一见 [README.md](README.md)。
