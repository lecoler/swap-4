# TokenPocket dexs 路线接口

`GET /pools/quote3` 独立请求 `https://aggserver.mytokenpocket.vip/v3/transit/swap`，仅读取 `data.dexs`。它提供上游选择的路线摘要，与 `/pools/quote` 的池身份提取和 `/pools/quote2` 的 Pancake 候选池各自独立。

已部署至 `https://api.muskswap.club/pools/quote3`，复用现有 Node 服务及 Unix socket。

## 请求

沿用 [Transit 六参数契约](transit.md#请求)：`chainId`、`tokenIn`、`tokenOut`、`decimalsIn`、`decimalsOut`、`amountIn`。未知、重复或非法参数返回 400，不接收任意 URL、用户钱包或认证信息。

后端固定 `part=5`、`impact=500`、`amountOutMin=0`、`ns=ethereum`、`channel=web`、`liquiditySources=`，沿用固定采样账户填充 `to/issuer`。仅请求报价数据，不发送交易。链和币对能否提供路线取决于上游；不以单个 BSC 样本推断全链支持。

```text
/pools/quote3?chainId=56&tokenIn=0x55d398326f99059ff775485246999027b3197955&tokenOut=0xc1e1ffea92c932eb0ff6c74fae43db477abc9165&decimalsIn=18&decimalsOut=18&amountIn=1000000000000000000
```

## 响应

外层统一为 `{ chainId, updatedAt, dexs }`；`updatedAt` 是后端完成本次采集的毫秒时间戳，缓存命中时保持不变。`dexs` 每项保留：

| 字段 | 格式与语义 |
| --- | --- |
| `amountIn`、`amountOut` | 上游路线金额，保留整数字符串，不经浮点数转换 |
| `bestPath` | 原顺序的代币地址数组，保留上游地址大小写 |
| `exchange` | 上游来源名称数组 |
| `ratio` | 上游给出的路线分配比例，数值 0–100 |
| `partPrice` | 上游存在时保留原数字字符串；缺失时省略，不补零 |

保留全部有效路线及原顺序、比例，不按大小裁剪或按池去重。缺失 `dexs`、非法路线字段或币对不符返回明确错误；合法 `dexs: []` 正常返回空数组。未知记录格式不伪装成成功空结果。

**不读取、不校验、不返回 `simulate`**；即使其缺失、为空或报告模拟失败，也不影响有效 `dexs` 的提取。不返回原始 calldata、授权目标或上游整个响应。`bestPath` 是代币路径，`exchange` 是来源名称，不能当成池地址、PoolId 或 Factory；这些数据不足以证明具体池身份，也不直接授权交易。

显式对照 Worker 通过独立 `quote3` 来源提取 `bestPath` 的相邻币对，合并去重后以 `pairs` 线索输出；不伪造 `SourcePool`。现有候选流程按本链配置探测 V2/V3 和允许的 V4/Infinity 模板，再由链上状态及本项目报价决定可用路线。没有 Key 的线索不能发现任意自定义 Hook 池；路线金额和拆单比例不直接替代本项目报价。该对照入口仅在 BSC Profile 启用；生产后端 TokenPocket 来源另按 v3 契约处理，见 [Worker 对照契约](../docs/trading/swap-aggregator/pool-sources.md#quote3-币对线索)。

## 缓存和错误

- 成功非空结果缓存 5 秒，自成功写入计龄；按固定上游和全部六参数隔离，跨用户共享且命中不续期。最多 32 项、16 MiB；空数组、错误不缓存，不使用过期数据。
- 相同参数并发共享一次上游请求，一个调用方取消不影响其他调用方，全部取消才中断上游。
- 上游总期限 10 秒、响应上限 2 MiB、固定 IPv4 和 TLS 校验，无自动重试。沿用来源过滤、CORS、全站 32 并发保护及浏览器 `Cache-Control: no-store`。
- 上游 HTTP 4xx/5xx 保留状态码，只返回固定 `{ error }`，429 保留有效重试间隔；不透传上游 `msg`。业务失败、无效 JSON、数据缺失返回 502；超时返回 504。
- 固定错误包括 `TRANSIT_QUOTE_FAILED`、`TRANSIT_PAIR_MISMATCH`、`TRANSIT_DEXS_UNAVAILABLE`、`TRANSIT_DEXS_INVALID`、`TRANSIT_HTTP_ERROR`、`TRANSIT_RATE_LIMITED`、`TRANSIT_INVALID_JSON`、`TRANSIT_RESPONSE_TOO_LARGE`、`TRANSIT_TIMEOUT`、`TRANSIT_UNAVAILABLE`。

实现：[`transit/quote3.mjs`](transit/quote3.mjs)；固定上游传输复用 [`transit/transport.mjs`](transit/transport.mjs)，缓存复用 [`shared/cache.mjs`](shared/cache.mjs)。

## 验证

`pnpm test:backend:quote3` 验证不访问 `simulate`、格式边界、缓存、取消、上游状态及超时。完整后端回归和真实 Nginx 验证入口见 [README](README.md#本地验证)。

复用 `validate-transit.mjs`：追加 `--quote3` 选择本接口，`--query '六参数查询字符串'` 单独验证指定币对；`--base-url https://api.muskswap.club` 验证部署域名，不带此参数则本地临时服务直连上游。报告和响应保存在每次独立的 `.tmp/backend-proxy/transit-*` 目录，包含首次/缓存耗时及路线数量。所有采样仅询价。
