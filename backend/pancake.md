# Pancake 候选池接口

`GET /pools/quote2?chainId=56&addressA=0x...&addressB=0x...` 已部署至 `https://api.muskswap.club`。接口返回候选池状态，供前端自行组合路线和报价；不计算成交数量，不需要金额、钱包或授权。实现为 [pancake/candidates.mjs](pancake/candidates.mjs)，复用现有 Node 进程与私有 Unix socket。该接口发布不自动改变前端来源配置。

## 请求与链范围

- 只接受三个必填且不重复的参数：`chainId`、`addressA`、`addressB`。地址为 20 字节十六进制，零地址代表原生币；两地址不能相同。多余参数、非法地址、未开放链返回 400 `INVALID_PARAMS`。
- 当前开放 BSC `56`、Base `8453`、Robinhood `4663`。使用固定四协议与 `full` 的真实响应已验证；这不代表每条链都有四类池。Ethereum `1`、Arbitrum `42161` 在同一请求契约下返回上游 400，因此不开放；不通过减少协议、追加 `light` 或换地址语义绕过。
- 上游固定为 `https://pancakeswap.finance/api/pools/candidates`，原样使用已校验的链和币对，固定 `protocol=v2,v3,infinityCl,infinityBin&type=full`。仅一次 GET，不重试、不额外请求 `light`、不接收任意 URL、不转发客户端认证/Cookie。
- 沿用 Nginx 来源过滤、CORS 和**全站共享 32 并发保护**，不恢复每 IP 每分钟 60 次规则。允许来源与 CDN 的现存边界见 [README](README.md#请求规则)。

## 成功返回

顶层只有 `chainId`、`updatedAt`、`pools`；`updatedAt` 保留上游 `lastUpdated` 毫秒时间，命中缓存不修改。每个池的 `protocol` 使用字符串，代币统一为 `token0/token1: { address, decimals }`；Infinity 的 `currency0/1` 映射为 `token0/1`。地址与 PoolId 规范为小写，不包含 symbol 或来源字段。

| protocol | 字段 |
| --- | --- |
| `v2` | `address`、`token0`、`token1`、`reserve0`、`reserve1` |
| `v3` | `address`、`token0`、`token1`、`fee`、`liquidity`、`sqrtRatioX96`、`tick`；上游有储备时保留 `reserve0/1` |
| `infinityCl` | `id`、`poolManager`、`token0`、`token1`、`fee`、`dynamic`、`tickSpacing`、`liquidity`、`sqrtRatioX96`、`tick`；可选 `hooks`、`hooksRegistrationBitmap`、`protocolFee`、`reserve0/1` |
| `infinityBin` | `id`、`poolManager`、`token0`、`token1`、`fee`、`dynamic`、`binStep`、`activeId`；可选 `hooks`、`hooksRegistrationBitmap`、`protocolFee`、`reserve0/1`、`reserveOfBin` |

- 储备、liquidity、sqrtRatioX96 都是十进制整数字符串；`reserve0/1` 从上游 `{ currency, value }` 提取 `value`，先校验与对应代币匹配。不会经过浮点数转换。其余有界整数（精度、费率、tick 等）使用 JSON number。
- `dynamic` 与 `fee` 分开保留。动态费池的 `fee: 0` 不能被解读为固定零费。消费端可用明确的动态标志构造 PoolKey 的动态费位，连同 Hook、spacing 和位图在本地重算 PoolId；仅完整哈希与返回 ID 一致时接受该身份，不把当前观测费率冒充固定费。
- `hooksRegistrationBitmap` 保留上游十六进制字符串或有界整数格式。上游缺失的 Hook、储备等可选字段直接省略，不伪造零值。
- `reserveOfBin` 是以 Bin ID 为键的对象，每项为 `{ reserveX: string, reserveY: string }`；保留全部上游返回的 Bin 储备。`activeId` 单独保留，不能把邻近 Bin 储备加总后冒充当前 Bin。删除 V3/CL 的全部 `ticks` 明细。
- 不按流动性、费率或数量删池。按协议＋池地址，或协议＋PoolManager＋PoolId 去重，保留首次有效记录；只排除格式不合法的记录。上游非空但全部记录非法时返回 502，不伪装成空列表。新的未知协议类型返回 502 `PANCAKE_UNSUPPORTED_PROTOCOL`，防止静默丢池。
- 上游 SDK 类型映射为 `0=v2`、`1=v3`、`3=infinityCl`、`4=infinityBin`；`2` 是 Stable，不能视为 Bin。参考 [官方 Smart Router 7.8.0 发布包](https://registry.npmjs.org/@pancakeswap/smart-router/-/smart-router-7.8.0.tgz) 的 `dist/evm/v3-router/types/pool.d.ts` 和 `utils/transformer.d.ts`，并以真实 API 响应核验。

## 缓存、取消与错误

- 成功非空结果在获取完成后缓存 5 秒，跨用户共享且命中不续期；键包含链、两个地址及固定协议集合，地址大小写归一化，正反方向分别缓存。有效空数组不缓存。
- 相同参数的在途请求共享一次回源。取消一个消费者不影响其他消费者；全部取消才中断上游。错误不缓存、不使用过期结果。
- 单次上游总期限 5 秒（连接、排队、下载共同计时），无自动重试，超时返回 504。缓存最多 32 项、16 MiB，上游响应上限 8 MiB；达到响应上限返回错误，不通过截断池列表满足限制。
- 真实上游 HTTP 4xx/5xx 保留状态码，只返回固定 `error` 码，429 保留有效 `Retry-After`。网络失败、无效 JSON 或响应结构返回 502。所有响应 `Cache-Control: no-store`，不让浏览器/CDN 延长后端缓存。

## 验证入口与覆盖边界

```powershell
pnpm test:backend:pancake
pnpm validate:backend:pancake
# 本机无法直连官方时，从实际后端出口测量，不改动线上服务：
pnpm validate:backend:pancake --ssh
# 部署后单独记录公开域名往返耗时：
pnpm validate:backend:pancake --base-url https://api.muskswap.club
# 只复查一组，报告与完整采样分开保存：
pnpm validate:backend:pancake --base-url https://api.muskswap.club --sample bsc-stables
```

验证器记录上游、接口总耗时、缓存命中耗时、各协议池数、裁剪前后字节数、去重数及池身份集合对照，并保存完整实际响应。上游测量和公网测量分别出报告，不能把服务器本机缓存耗时当成用户公网延迟。单元/真实 Nginx 模拟覆盖错误、超时、并发合并、独立取消、缓存边界、来源过滤及全站并发。

Infinity Bin 已取得 **Base 原生 ETH/USDC 的非空真实样本**，核实 PoolId、PoolManager、binStep、activeId、reserveOfBin 及可选 Hook 缺失语义。BSC 采样未返回 Bin，不能据此宣称 BSC Bin 覆盖；Robinhood 样本仅返回 V2/V3。上游候选集合和状态有时效性，也不保证全市场覆盖。真实响应与测量结果保留在验证器的临时报告，不在本契约维护逐次数据流水。
