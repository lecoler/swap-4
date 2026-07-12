# MuskSwap JSON Token List Backend Integration Guide

更新时间：2026-07-12

状态：对接契约 v1，等待后端发布测试环境；前端实现计划尚未执行。

## 1. Purpose And Boundary

本文档提供给负责代币目录生成、审核、CDN 或网关发布的后端团队，用于对接 MuskSwap EVM JSON token list。

这个服务只发布代币基础目录，不参与：

- RouteFi 询价或路由选择；
- 交易 calldata 生成或签名；
- 用户 session、钱包鉴权或交易提交；
- 代币价格、风险、税率或 K 线数据；
- 用户自定义代币存储；
- Solana token list。

本前端仓库不负责交付或部署该后端/CDN；本文档只定义外部内容发布方与前端之间的稳定契约。即使 token list 服务暂时不可用，前端仍会使用 common token 和用户自定义 token，不影响链上询价与交易主流程。

旧 RouteFi Java `GET /v1/tokens` 已废弃，禁止复用其响应格式、鉴权、缓存 key 或 API 路径。新 token list 是独立、只读、同源的内容发布契约。

## 2. Deployment Topology

MuskSwap 会把同一份前端构建部署到多个域名，因此前端不配置固定 API 域名。每一个站点域名都必须能访问：

```text
GET /token-list/manifest.json
GET /token-list/<chainId>.<sha256>.json
```

推荐由 CDN、对象存储或反向代理把这些路径挂载到各站点域名。前端只发同源 GET 请求：

- 不需要 CORS；
- 不需要 Cookie、Authorization 或钱包签名；
- 不根据 Host 返回不同 schema；
- 同一发布时间点的多个站点域名应返回同一个 manifest 版本。

如果未来必须使用独立跨域 API，需要另行评审 CORS、可用性、隐私、缓存和域名配置，本 v1 不包含该模式。

## 3. Endpoint 1: Manifest

### Request

```http
GET /token-list/manifest.json
```

### Success Response

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-07-12T00:00:00Z",
  "chains": {
    "56": {
      "version": "2026-07-12.1",
      "hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "url": "/token-list/56.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json"
    }
  }
}
```

示例中的 hash 仅用于展示 64 字符格式，不能直接用于生产。生产 `hash` 必须由对应 payload 的原始响应字节计算得到。

### Field Rules

| Field | Required | Rule |
| --- | --- | --- |
| `schemaVersion` | Yes | JSON number，固定为 `1` |
| `updatedAt` | Yes | UTC ISO-8601，例如 `YYYY-MM-DDTHH:mm:ssZ` |
| `chains` | Yes | JSON object；没有可用链时允许 `{}` |
| `chains.<id>` | Yes | key 是十进制正整数 chain id 字符串；v1 当前要求 `56` |
| `version` | Yes | `1..40` 字符的人类可读发布版本，只用于排查 |
| `hash` | Yes | payload 原始字节 SHA-256，小写 hex，固定 64 字符 |
| `url` | Yes | 必须精确为 `/token-list/<chainId>.<hash>.json` |

`url` 禁止包含：

- 完整域名；
- `http://` 或 `https://`；
- query string 或 fragment；
- `..`、反斜杠或 URL 编码路径穿越；
- 与 entry chain/hash 不一致的文件名。

### Required Headers

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=60, must-revalidate
```

推荐同时提供 `ETag`，并正确处理 `If-None-Match` 返回 `304 Not Modified`。Manifest 未压缩原文必须小于或等于 128 KiB。

## 4. Endpoint 2: Hashed Chain Payload

### Request

```http
GET /token-list/<chainId>.<sha256>.json
```

### Minimal Valid Response

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-07-12.1",
  "tokens": []
}
```

空 `tokens` 是合法发布，表示该链当前没有远端补充 token。它会清除旧的远端补充列表，但不会删除前端 common token 或用户自定义 token。

### Token Record Template

以下是字段模板，不是可直接上线的 JSON：

```jsonc
{
  "address": "<42-character EVM token contract address>",
  "symbol": "<1-24 characters>",
  "name": "<optional, 1-80 characters>",
  "decimals": 18,
  "logoUrl": "<optional HTTPS URL or same-origin /assets/... or /token-list/... path>"
}
```

### Payload Field Rules

| Field | Required | Rule |
| --- | --- | --- |
| `schemaVersion` | Yes | JSON number，固定为 `1` |
| `chainId` | Yes | JSON integer，必须和 manifest chain key、URL chain id 一致 |
| `version` | Yes | 必须和 manifest entry `version` 一致 |
| `tokens` | Yes | JSON array，最多 5000 条 |
| `address` | Yes | 完整 42 字符 EVM token 合约地址；同链大小写不敏感唯一 |
| `symbol` | Yes | trim 后长度 `1..24` |
| `name` | No | 提供时 trim 后长度 `1..80` |
| `decimals` | Yes | JSON integer，范围 `0..36` |
| `logoUrl` | No | 只允许 HTTPS URL、`/assets/...` 或 `/token-list/...` |

`tokens` 必须是该 chain 当前完整、有序快照：

- 不是分页响应；
- 不是增量或 delta；
- 不是只包含新增/删除项的补丁；
- 数组顺序会被前端保留为 common token 之后的基础列表顺序；
- 要下架某个远端 token，应在新 snapshot 中移除它并发布新 hash。

### Forbidden Data

生产 payload 不得包含：

- 原生币或零地址；
- `chainId` token-level 重复字段；
- `tags`、`extensions`；
- `risk`、`price`、`tax`、`marketCap`；
- `imported`、`importedAt`；
- 私钥、签名、钱包地址或任何用户数据；
- 交易路由、spender、合约调用参数。

当前 BSC common token 由前端源码 `src/ecosystems/evm/domains/tokens/common-tokens.ts` 维护，当前集合为 `BNB / WBNB / USDT / USDC / USD1 / FIST`。该集合同时是 RouteFi base token 的唯一来源，后续前端更新 common token 时 RouteFi 选币约束和 feeMode 必须自动同步。后端可以省略这些固定 token；即使重复提供，前端也会以 common token 为准。原生 BNB 必须省略。

### Required Headers

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=31536000, immutable
```

Payload 未压缩原始字节必须小于或等于 2 MiB。允许 CDN 使用 gzip 或 Brotli，但 SHA-256 必须基于客户端解压后获得的实际 JSON 响应字节，也就是后端生成并上传的原始 payload 文件字节。

建议同时返回 `X-Content-Type-Options: nosniff`。`logoUrl` 优先使用所有站点域名都可访问的同源/CDN HTTPS 资源；如果使用 `/assets/...` 或 `/token-list/...`，必须确保该路径也在每个部署域名存在。

## 5. Hash And Deterministic Output

`hash` 不是任意版本号，必须按以下步骤生成：

1. 生成最终 UTF-8 JSON 文件。
2. 不要在计算 hash 后再次格式化、追加换行或改变字段顺序。
3. 对最终文件的完整原始字节计算 SHA-256。
4. 转为 64 字符小写十六进制字符串。
5. 文件名使用 `<chainId>.<hash>.json`。
6. Manifest entry 使用同一个 hash 和 URL。

建议生成器使用稳定序列化规则和固定换行风格，以便同一输入得到同一 hash。前端会用 Web Crypto 对下载到的 payload 原始字节重新计算 SHA-256；不匹配时拒绝新 payload 并保留旧缓存。

## 6. Validation And Data Quality

后端发布前必须整份校验：

- 顶层 schema、chain id 和 version 一致；
- token 地址格式正确且属于目标链；
- 地址按大小写不敏感去重；
- token 合约确实存在，symbol/name/decimals 来自可信来源；
- 不把同名假币当成官方资产；
- decimals 不允许根据 UI 猜测；
- logo 使用稳定 HTTPS/CDN 地址，不使用 `data:`、`javascript:` 或 HTTP；
- token 数和原始文件大小未超限；
- 最终文件 hash 与文件名、manifest 完全一致。

前端采用 fail-closed 更新：任一已知字段无效、重复地址、hash 不匹配、响应超限或 envelope 错误，都会拒绝整份新 payload，不会部分上线。

## 7. Publication And Rollback Procedure

### Publish

1. 从审核通过的数据生成最终 payload 文件。
2. 校验 schema、地址、重复项、数量和文件大小。
3. 对最终字节计算 SHA-256 并生成 hashed filename。
4. 上传 hashed payload，设置一年 immutable cache。
5. 从至少一个站点域名 GET payload，确认状态码、header、字节和 SHA-256。
6. 生成包含新 entry 的 manifest。
7. 原子替换 manifest，设置 60 秒 revalidation cache。
8. 从所有生产域名验证 manifest 和 payload。
9. 保留上一版 hashed payload，不要立即删除，以支持快速回滚和客户端旧缓存。

如果要清空某条链的远端补充列表，必须先发布一个合法的空 `tokens` payload 并让 manifest 指向它；不要直接删除 manifest chain entry，因为前端把“entry 缺失”视为发布暂不可用并保留旧缓存。

绝对禁止先发布 manifest、后上传 payload。否则前端可能读到新 hash 但 payload `404`；前端虽会保留旧缓存，但发布仍被视为失败。

### Rollback

1. 把 manifest entry 指回上一版已存在的 version/hash/url。
2. 原子发布 manifest。
3. 验证所有域名返回旧 entry。
4. 不修改任何已发布的 hashed payload 字节。

## 8. Frontend Consumption And Failure Semantics

前端合并顺序：

```text
commonTokens
+ backend JSON tokens
+ user customTokens
```

- common token 最高优先级；后端不能覆盖。
- custom token 只补充尚不存在的地址。
- 首屏不请求 manifest。
- Swap 打开代币选择器后刷新。
- Liquidity 路由加载后刷新。
- 同 chain 并发请求会去重。
- 同 chain 成功/未变化后最多每 60 秒重新验证一次 manifest；失败时 10 秒内不重复请求。
- 新版本失败时继续使用旧缓存；没有旧缓存时继续使用 common + custom。
- Token list 不决定代币是否一定可交易；RouteFi/内盘仍需独立真实询价。

HTTP failure behavior：

| Condition | Frontend behavior |
| --- | --- |
| Manifest `404/5xx` or timeout | Keep old cache |
| Chain entry absent | Keep old cache |
| Payload `404/5xx` or timeout | Keep old cache |
| Invalid JSON/schema/token | Reject whole new payload; keep old cache |
| SHA-256 mismatch | Reject whole new payload; keep old cache |
| Valid empty `tokens` | Activate empty remote list; keep common/custom |
| localStorage unavailable/quota exceeded | Use fetched list for current session when possible; do not break selector |

## 9. Read-Only Staging Verification

把 `$origin` 设置为任一已经挂载 token list 的站点测试域名。命令只执行 GET/HEAD，不连接钱包、不发交易。

```powershell
$ErrorActionPreference = 'Stop'
$origin = 'https://<staging-site-domain>'

$manifestResponse = Invoke-WebRequest -Uri "$origin/token-list/manifest.json"
if ($manifestResponse.StatusCode -ne 200) { throw 'manifest status is not 200' }
if ($manifestResponse.Headers['Content-Type'] -notmatch '^application/json') { throw 'invalid manifest Content-Type' }

$manifest = $manifestResponse.Content | ConvertFrom-Json
if ($manifest.schemaVersion -ne 1) { throw 'invalid manifest schemaVersion' }

$entry = $manifest.chains.'56'
if (-not $entry) { throw 'missing BSC chain entry' }
if ($entry.hash -notmatch '^[0-9a-f]{64}$') { throw 'invalid SHA-256 hash format' }

$expectedPath = "/token-list/56.$($entry.hash).json"
if ($entry.url -ne $expectedPath) { throw 'payload URL does not match chain/hash' }

$tempFile = [System.IO.Path]::GetTempFileName()
try {
  Invoke-WebRequest -Uri ($origin + $entry.url) -OutFile $tempFile

  $actualHash = (Get-FileHash -LiteralPath $tempFile -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actualHash -ne $entry.hash) { throw "payload hash mismatch: $actualHash" }

  $payload = Get-Content -LiteralPath $tempFile -Raw | ConvertFrom-Json
  if ($payload.schemaVersion -ne 1) { throw 'invalid payload schemaVersion' }
  if ($payload.chainId -ne 56) { throw 'invalid payload chainId' }
  if ($payload.version -ne $entry.version) { throw 'manifest/payload version mismatch' }
  if ($payload.tokens.Count -gt 5000) { throw 'too many tokens' }
} finally {
  Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
}

Write-Output "token-list contract passed: version=$($entry.version) hash=$($entry.hash)"
```

还需要人工确认 response headers：

- Manifest 含 `max-age=60` 和 revalidation 语义；
- Payload 含 `max-age=31536000, immutable`；
- 所有生产域名返回相同 manifest entry；
- Payload 原始文件不超过 2 MiB。

## 10. Backend Delivery Checklist

- [ ] 所有站点域名均同源暴露 `/token-list/*`。
- [ ] 无鉴权、Cookie、钱包签名或用户数据依赖。
- [ ] Manifest schemaVersion、updatedAt、chain entry 合法。
- [ ] BSC entry 使用 chain id `56`。
- [ ] Hash 是 payload 最终字节的 SHA-256 小写 hex。
- [ ] URL 与 chain id/hash 精确一致且没有 query/fragment。
- [ ] Payload 先于 manifest 发布。
- [ ] Hashed payload 永不原地修改。
- [ ] Token 地址、symbol、name、decimals、logoUrl 均通过发布前校验。
- [ ] 没有原生币、风险、价格、税率、imported 或用户数据字段。
- [ ] 单链 token 不超过 5000，payload 不超过 2 MiB。
- [ ] Manifest 与 payload 缓存 header 正确。
- [ ] PowerShell 只读 staging 验证通过。
- [ ] 回滚流程已演练，上一版 hashed payload 仍可访问。

后端提供测试环境 origin 后，前端再按 `docs/plans/2026-06-30-w-json-token-list.md` 执行代码接入和浏览器验收。
