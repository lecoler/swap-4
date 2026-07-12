# MuskSwap EVM 代币列表后端发布规范

更新时间：2026-07-12

状态：数据契约 v1，等待后端提供测试环境。

## 1. 文档目标

本文档定义 EVM 代币列表的 JSON 结构、校验规则、文件生成方式、S3 配置和发布流程，供负责代币数据维护与静态资源发布的后端团队实施。

v1 仅包含代币基础信息，不包含：

- 价格、行情、市值、风险等级或税率；
- 交易路径、合约调用参数或签名数据；
- 钱包地址、用户资料或其他用户数据；
- 分页、增量更新或搜索接口；
- Solana 代币数据。

当前必须支持 BNB Smart Chain，`chainId` 为 `56`。后续新增链时继续使用相同的数据结构，每条链发布独立的 payload 文件。

## 2. 发布文件

每次发布包含两类 JSON 文件：

```text
/token-list/manifest.json
/token-list/<chainId>.<sha256>.json
```

- `manifest.json`：记录每条链当前生效的版本、内容哈希和 payload 路径。
- 链级 payload：保存一条链的完整代币快照，文件名包含该文件最终字节的 SHA-256。

访问入口由部署环境统一配置，不在本规范中限定域名。`manifest` 中的 `url` 使用以 `/` 开头的资源路径，由调用方基于配置的访问入口解析。

## 3. Manifest JSON 结构

### 3.1 完整示例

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

示例 `hash` 仅展示格式，不能直接用于实际发布。

### 3.2 字段说明

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | v1 固定为整数 `1` |
| `updatedAt` | 是 | string | UTC ISO-8601 时间，例如 `2026-07-12T00:00:00Z` |
| `chains` | 是 | object | 链配置映射；没有可用链时允许 `{}` |
| `chains.<chainId>` | 是 | object | key 为十进制正整数 chain id 字符串；当前必须包含 `56` |
| `version` | 是 | string | 长度 `1..40`，用于发布记录和问题排查 |
| `hash` | 是 | string | payload 最终原始字节的 SHA-256，小写十六进制，固定 64 个字符 |
| `url` | 是 | string | 必须严格匹配 `/token-list/<chainId>.<hash>.json` |

`url` 不得包含：

- 协议或域名；
- query string 或 fragment；
- `..`、反斜杠或 URL 编码的路径穿越内容；
- 与当前 entry 的 `chainId` 或 `hash` 不一致的文件名。

### 3.3 响应要求

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=60, must-revalidate
```

- 未压缩文件不得超过 128 KiB。
- 建议提供 `ETag`，并支持通过 `If-None-Match` 返回 `304 Not Modified`。
- 更新 manifest 时应使用原子替换，避免读取到不完整文件。

## 4. 链级 Payload JSON 结构

### 4.1 完整示例

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-07-12.1",
  "tokens": [
    {
      "address": "0x1111111111111111111111111111111111111111",
      "symbol": "ABC",
      "name": "Example Token",
      "decimals": 18,
      "logoUrl": "https://static.example/token-icons/56/0x1111111111111111111111111111111111111111.png"
    }
  ]
}
```

示例地址和图片地址仅用于说明字段格式，不代表真实或已审核资产。

合法的空列表如下，表示该链当前没有需要发布的代币：

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-07-12.1",
  "tokens": []
}
```

### 4.2 顶层字段

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | v1 固定为整数 `1` |
| `chainId` | 是 | number | 正整数，必须与 manifest key 及文件名中的 chain id 一致 |
| `version` | 是 | string | 必须与 manifest entry 的 `version` 完全一致 |
| `tokens` | 是 | array | 当前链的完整、有序快照，最多 5000 条 |

`tokens` 不是分页结果、增量数据或删除补丁。新增、修改或下架代币时，都应重新生成该链的完整快照并发布新的 hash 文件。

### 4.3 Token 字段

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `address` | 是 | string | 42 字符 EVM 合约地址，格式为 `0x` 加 40 个十六进制字符 |
| `symbol` | 是 | string | trim 后长度 `1..24` |
| `name` | 否 | string | 提供时 trim 后长度 `1..80` |
| `decimals` | 是 | number | 整数，范围 `0..36` |
| `logoUrl` | 否 | string | HTTPS URL，或以 `/assets/`、`/token-list/` 开头的资源路径 |

同一 payload 中，`address` 按大小写不敏感规则必须唯一。建议统一输出校验和地址或全小写地址，但去重不能依赖大小写。

### 4.4 禁止字段和数据

payload 不得包含：

- 原生币或零地址；
- token 级别重复的 `chainId`；
- `tags`、`extensions`、`risk`、`price`、`tax`、`marketCap`；
- `imported`、`importedAt` 或其他用户状态；
- 私钥、签名、钱包地址或任何用户数据；
- spender、交易路径或合约调用参数。

v1 不应通过增加未知字段直接扩展。需要新增字段时，应先定义新的 `schemaVersion` 及兼容策略。

### 4.5 响应要求

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=31536000, immutable
X-Content-Type-Options: nosniff
```

- 未压缩文件不得超过 2 MiB。
- 可以启用 gzip 或 Brotli 传输压缩。
- SHA-256 必须针对上传前的最终 JSON 文件字节计算，即调用方解压后获得的原始内容。
- 同一个 hash 文件一经发布不得修改；内容变化必须生成新 hash 和新文件名。

## 5. Hash 与确定性输出

按以下顺序生成 payload：

1. 对数据完成排序、清洗和校验。
2. 使用 UTF-8 生成最终 JSON 文件。
3. 固定序列化规则、字段顺序、缩进和换行风格。
4. 对最终文件的完整字节计算 SHA-256。
5. 将结果编码为 64 字符小写十六进制字符串。
6. 将文件命名为 `<chainId>.<hash>.json`。
7. 将相同的 `version`、`hash` 和文件路径写入 manifest。
8. 计算 hash 后不得再次格式化文件、追加换行或修改任何字节。

确定性序列化不是数据解析的必要条件，但可以保证相同输入得到相同 hash，便于排查重复发布和构建差异。

## 6. 发布前数据校验

后端必须在发布前校验整份数据，任一记录不合法时终止本次发布：

- 顶层 `schemaVersion`、`chainId` 和 `version` 正确；
- token 地址格式正确，目标链上确实存在对应合约；
- 地址按大小写不敏感规则无重复；
- `symbol`、`name` 和 `decimals` 来自可信数据源；
- 不根据展示效果猜测 `decimals`；
- 不因名称或 symbol 相同就认定为同一资产；
- 图片地址符合 `logoUrl` 规则且资源稳定可访问；
- token 数量和原始文件大小未超过限制；
- 最终文件 hash、文件名和 manifest entry 完全一致。

建议将 schema 校验、地址去重、文件大小检查和 hash 一致性检查放入发布流水线，任何检查失败都不得更新 manifest。

## 7. S3 Bucket 配置建议

### 7.1 Bucket 与对象权限

- 建议 Bucket 保持私有，通过 CDN、网关或受控读取策略对外提供对象。
- 启用 S3 Block Public Access；仅在现有部署方案明确要求直接公开读取时例外。
- 发布账号遵循最小权限原则，仅授予目标前缀所需的 `PutObject`、`GetObject`、`ListBucket` 和必要的删除权限。
- 开启默认服务端加密，优先使用 SSE-S3；有统一密钥管理要求时使用 SSE-KMS。
- 建议启用 Bucket Versioning，便于审计和恢复误覆盖的 manifest。

### 7.2 Object Metadata

上传对象时显式设置：

| 对象 | `Content-Type` | `Cache-Control` |
| --- | --- | --- |
| `manifest.json` | `application/json; charset=utf-8` | `public, max-age=60, must-revalidate` |
| `<chainId>.<hash>.json` | `application/json; charset=utf-8` | `public, max-age=31536000, immutable` |

还应设置或透传 `X-Content-Type-Options: nosniff`。不要依赖 S3 根据文件扩展名自动推断 metadata。

### 7.3 CORS

如果资源访问链路涉及跨域调用，应按实际调用来源配置 S3 或 CDN 的 CORS。建议只允许需要的来源和 `GET`、`HEAD` 方法，不开放写方法，不允许携带凭证。若 CORS 由上层 CDN 或网关统一处理，S3 不需要重复配置。

### 7.4 生命周期与日志

- 不要对仍可能被 manifest 引用的 hashed payload 设置自动过期。
- 至少保留当前版本和上一版本的 payload，确保可以快速回滚。
- 如需清理历史文件，应先确认它们已不被任何环境的 manifest 引用，并满足约定的回滚保留期。
- 建议开启访问日志或等价的请求监控，关注 `404`、`5xx` 和异常流量。
- 如使用 CDN，manifest 更新后按缓存策略等待刷新或执行精确路径失效；hashed payload 不需要失效。

## 8. 发布与回滚流程

### 8.1 发布

1. 从审核通过的数据生成最终 payload。
2. 校验 schema、地址、重复项、数量和文件大小。
3. 计算最终字节的 SHA-256 并生成 hashed filename。
4. 上传 hashed payload，并设置长期 immutable 缓存 metadata。
5. 通过实际访问链路读取 payload，验证状态码、响应头、文件字节和 SHA-256。
6. 生成引用新 payload 的 manifest。
7. 原子替换 manifest，并设置短缓存及 revalidation metadata。
8. 再次读取 manifest 和 payload，确认版本、路径及 hash 一致。
9. 保留上一版 hashed payload。

必须先发布并验证 payload，再更新 manifest。禁止先更新 manifest、后上传 payload，否则新版本在发布窗口内可能返回 `404`。

如果需要清空某条链，发布 `tokens: []` 的合法新 payload，并让 manifest 指向该文件。不要通过删除链 entry 表达清空操作。

### 8.2 回滚

1. 确认上一版 hashed payload 仍可访问且 hash 正确。
2. 将 manifest 对应 entry 改回上一版 `version`、`hash` 和 `url`。
3. 原子替换 manifest。
4. 验证 manifest 已引用上一版 payload。
5. 不修改任何已发布 hashed payload 的内容。

## 9. 只读验证脚本

将 `$baseUrl` 设置为测试环境提供的访问入口。脚本只读取文件，不修改远端数据。

```powershell
$ErrorActionPreference = 'Stop'
$baseUrl = 'https://<token-list-base-url>'

$manifestResponse = Invoke-WebRequest -Uri "$baseUrl/token-list/manifest.json"
if ($manifestResponse.StatusCode -ne 200) { throw 'manifest status is not 200' }
if ($manifestResponse.Headers['Content-Type'] -notmatch '^application/json') { throw 'invalid manifest Content-Type' }

$manifestBytes = [System.Text.Encoding]::UTF8.GetByteCount($manifestResponse.Content)
if ($manifestBytes -gt 128KB) { throw 'manifest exceeds 128 KiB' }

$manifest = $manifestResponse.Content | ConvertFrom-Json
if ($manifest.schemaVersion -ne 1) { throw 'invalid manifest schemaVersion' }

$entry = $manifest.chains.'56'
if (-not $entry) { throw 'missing BSC chain entry' }
if ($entry.version.Length -lt 1 -or $entry.version.Length -gt 40) { throw 'invalid version' }
if ($entry.hash -notmatch '^[0-9a-f]{64}$') { throw 'invalid SHA-256 hash format' }

$expectedPath = "/token-list/56.$($entry.hash).json"
if ($entry.url -ne $expectedPath) { throw 'payload URL does not match chain/hash' }

$tempFile = [System.IO.Path]::GetTempFileName()
try {
  $payloadResponse = Invoke-WebRequest -Uri ($baseUrl.TrimEnd('/') + $entry.url) -OutFile $tempFile -PassThru
  if ($payloadResponse.StatusCode -ne 200) { throw 'payload status is not 200' }

  $payloadSize = (Get-Item -LiteralPath $tempFile).Length
  if ($payloadSize -gt 2MB) { throw 'payload exceeds 2 MiB' }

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

脚本通过后，还需人工确认：

- Manifest 响应包含 `max-age=60` 和 revalidation 语义；
- Payload 响应包含 `max-age=31536000, immutable`；
- S3 对象 metadata 与实际响应头一致；
- 发布流水线按“payload 先于 manifest”的顺序执行；
- 上一版本 payload 仍可读取并可用于回滚。

## 10. 后端交付清单

- [ ] 已生成合法的 manifest 和 BSC `chainId=56` payload。
- [ ] Manifest 与 payload 的 `schemaVersion` 均为数字 `1`。
- [ ] Payload 是完整快照，单链不超过 5000 条且原始文件不超过 2 MiB。
- [ ] Token 地址、symbol、name、decimals 和 logoUrl 已通过发布前校验。
- [ ] 地址已按大小写不敏感规则去重，且不包含原生币或零地址。
- [ ] Payload 不包含行情、风险、交易或用户数据字段。
- [ ] Hash 是 payload 最终文件字节的 SHA-256 小写十六进制值。
- [ ] 文件名、manifest 的 chain id、version、hash 和 url 完全一致。
- [ ] Hashed payload 先于 manifest 上传并验证。
- [ ] Hashed payload 设置一年 immutable 缓存且永不原地修改。
- [ ] Manifest 设置 60 秒缓存和 revalidation，并通过原子替换发布。
- [ ] S3 Bucket 权限、加密、版本控制和对象 metadata 已按部署要求配置。
- [ ] 上一版 payload 仍保留，回滚流程已验证。
- [ ] 测试环境只读验证脚本执行通过。
