# MuskSwap 静态 JSON 数据与代币列表后端发布规范

更新时间：2026-07-12

状态：数据契约 v1，等待后端提供测试环境。

## 1. 文档目标

本文档定义静态 JSON 数据的主 Manifest、EVM 与 Solana 代币列表结构、校验规则、S3 配置及脚本化发布流程，供负责数据维护与对象存储发布的后端团队实施。

当前资源范围：

- BNB Smart Chain 代币列表，`chainId=56`；
- Solana 代币列表，项目统一使用保留值 `chainId=-1`；
- 可扩展的主 Manifest，后续可以独立增加 banner 等其他 JSON 资源。

代币列表只包含资产基础信息，不包含价格、行情、市值、风险等级、税率、交易参数、签名、钱包地址或其他用户数据。

## 2. 文件与 Manifest 分层

建议使用以下对象 key：

```text
/manifest.json
/data/token-list/manifest.<sha256>.json
/data/token-list/56.<sha256>.json
/data/token-list/-1.<sha256>.json
```

分为三层：

1. `/manifest.json` 是稳定地址的主配置，只负责索引各类 JSON 资源。
2. `/data/token-list/manifest.<sha256>.json` 是内容寻址的代币列表 Manifest，负责索引各条链的完整列表。
3. `/data/token-list/<chainId>.<sha256>.json` 是内容寻址的链级代币快照。

后续新增 banner 时，在主 Manifest 的 `resources` 中增加独立 entry，并为 banner 定义自己的内容寻址 JSON 文件。不要把 banner 字段直接加入 token-list Manifest，也不要让某一类资源的更新覆盖其他资源 entry。

访问入口由部署环境统一配置，不在本规范中限定域名。所有 `url` 都使用以 `/` 开头的资源路径，由调用方基于配置的访问入口解析。

## 3. 主 Manifest

### 3.1 JSON 示例

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-07-12T00:00:00Z",
  "resources": {
    "tokenList": {
      "version": "2026-07-12.1",
      "hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "url": "/data/token-list/manifest.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json"
    }
  }
}
```

示例 hash 只展示格式，实际值必须由对应资源文件的最终字节计算。

### 3.2 字段规则

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | 主 Manifest v1 固定为整数 `1` |
| `updatedAt` | 是 | string | UTC ISO-8601 时间，例如 `2026-07-12T00:00:00Z` |
| `resources` | 是 | object | 资源索引；没有资源时允许 `{}` |
| `resources.<resourceName>` | 是 | object | 稳定资源名；当前必须包含 `tokenList` |
| `version` | 是 | string | 长度 `1..40`，用于发布记录和问题排查 |
| `hash` | 是 | string | 资源 JSON 最终字节的 SHA-256，小写十六进制，固定 64 个字符 |
| `url` | 是 | string | 内容寻址资源路径，路径中的 hash 必须与 entry 一致 |

`tokenList.url` 必须严格匹配：

```text
/data/token-list/manifest.<hash>.json
```

主 Manifest 后续增加其他资源时，所有 entry 继续复用 `version/hash/url` 结构；每类资源的 JSON schema 单独定义和升级。

### 3.3 响应要求

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=60, must-revalidate
```

- 未压缩文件不得超过 128 KiB。
- 建议提供 `ETag`，并支持通过 `If-None-Match` 返回 `304 Not Modified`。
- `/manifest.json` 是唯一需要原地更新的稳定对象，更新时必须使用条件写入，避免并发发布互相覆盖。

## 4. Token-list Manifest

### 4.1 JSON 示例

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-07-12T00:00:00Z",
  "chains": {
    "56": {
      "version": "2026-07-12.1",
      "hash": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "url": "/data/token-list/56.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.json"
    },
    "-1": {
      "version": "2026-07-12.1",
      "hash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "url": "/data/token-list/-1.cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.json"
    }
  }
}
```

### 4.2 字段规则

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | token-list Manifest v1 固定为整数 `1` |
| `updatedAt` | 是 | string | UTC ISO-8601 时间 |
| `chains` | 是 | object | 链配置映射；没有可用链时允许 `{}` |
| `chains."56"` | 是 | object | BNB Smart Chain 当前生效列表 |
| `chains."-1"` | 是 | object | Solana 当前生效列表；`-1` 是项目约定的保留 chain id |
| `version` | 是 | string | 长度 `1..40`，并与对应 payload 的 `version` 一致 |
| `hash` | 是 | string | 对应 payload 最终字节的 SHA-256 小写十六进制值 |
| `url` | 是 | string | 必须严格匹配 `/data/token-list/<chainId>.<hash>.json` |

token-list Manifest 本身也必须先生成最终文件并计算 SHA-256，再以 `manifest.<hash>.json` 上传，最后由主 Manifest 的 `resources.tokenList` 引用。

### 4.3 响应要求

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=31536000, immutable
X-Content-Type-Options: nosniff
```

未压缩文件不得超过 128 KiB。同一个 hash URL 一经发布不得修改。

## 5. 链级 Token Payload

### 5.1 BNB Smart Chain 示例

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

### 5.2 Solana 示例

```json
{
  "schemaVersion": 1,
  "chainId": -1,
  "version": "2026-07-12.1",
  "tokens": [
    {
      "address": "So11111111111111111111111111111111111111112",
      "symbol": "WSOL",
      "name": "Wrapped SOL",
      "decimals": 9,
      "logoUrl": "https://static.example/token-icons/solana/So11111111111111111111111111111111111111112.png"
    }
  ]
}
```

示例地址和图片地址仅说明字段格式，不代表完整或已审核的生产列表。Solana 的 `address` 字段保存 SPL Token mint；使用统一字段名可以让两类 payload 保持相同结构。

合法空列表表示该链当前没有需要发布的代币：

```json
{
  "schemaVersion": 1,
  "chainId": -1,
  "version": "2026-07-12.1",
  "tokens": []
}
```

### 5.3 顶层字段

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | payload v1 固定为整数 `1` |
| `chainId` | 是 | number | BSC 为 `56`，Solana 为 `-1`；必须与 Manifest key 及文件名一致 |
| `version` | 是 | string | 必须与 token-list Manifest 对应 entry 的 `version` 一致 |
| `tokens` | 是 | array | 当前链的完整、有序快照，最多 5000 条 |

`tokens` 不是分页结果、增量数据或删除补丁。新增、修改或下架代币时，应重新生成该链完整快照并发布新的 hash 文件。

### 5.4 Token 通用字段

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `address` | 是 | string | BSC 使用 EVM 合约地址；Solana 使用 SPL Token mint |
| `symbol` | 是 | string | trim 后长度 `1..24` |
| `name` | 否 | string | 提供时 trim 后长度 `1..80` |
| `decimals` | 是 | number | 整数；BSC 范围 `0..36`，Solana 范围 `0..255` |
| `logoUrl` | 否 | string | HTTPS URL，或以 `/assets/`、`/data/` 开头的资源路径 |

### 5.5 链级地址校验

BNB Smart Chain：

- `address` 必须匹配 `^0x[0-9a-fA-F]{40}$`；
- 同一 payload 内按大小写不敏感规则唯一；
- 可以统一输出 EIP-55 checksum 地址或全小写地址，但去重不能依赖大小写；
- 不得包含零地址或代表原生 BNB 的占位地址。

Solana：

- `address` 必须是 Base58 字符串，解码后必须恰好为 32 bytes；
- 同一 payload 内按原始 mint 字符串精确、大小写敏感去重；
- 必须确认地址对应目标网络上的有效 SPL Token mint；
- 不得使用原生 SOL 的内部占位值；WSOL 等具有真实 mint 的 SPL Token 可以发布。

### 5.6 禁止字段和数据

payload 不得包含：

- token 级别重复的 `chainId`；
- `tags`、`extensions`、`risk`、`price`、`tax`、`marketCap`；
- `imported`、`importedAt` 或其他用户状态；
- 私钥、签名、钱包地址或任何用户数据；
- spender、交易路径或合约调用参数。

v1 不应通过增加未知字段直接扩展。需要新增字段时，应先定义新的 `schemaVersion` 和兼容策略。

### 5.7 响应要求

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=31536000, immutable
X-Content-Type-Options: nosniff
```

- 未压缩文件不得超过 2 MiB。
- 可以启用 gzip 或 Brotli 传输压缩。
- SHA-256 针对上传前最终 JSON 文件的完整字节计算。
- 同一个 hash URL 一经发布不得修改；内容变化必须生成新 hash 和新文件名。

## 6. Hash 与确定性输出

所有内容寻址 JSON 使用相同流程：

1. 完成数据排序、清洗和 schema 校验。
2. 使用 UTF-8 生成最终 JSON 文件。
3. 固定序列化规则、字段顺序、缩进和换行风格。
4. 对最终文件完整字节计算 SHA-256。
5. 将结果编码为 64 字符小写十六进制字符串。
6. 将 hash 写入文件名及上一级 Manifest entry。
7. 计算 hash 后不得再次格式化、追加换行或修改任何字节。

S3 返回的 `ETag` 是对象版本或条件写入使用的标识，不等同于本规范的 SHA-256，不能用 `ETag` 替代 `hash` 字段。

## 7. 发布前校验

后端必须在发布前校验整份数据，任一记录不合法时终止本次发布：

- 三层 JSON 的 `schemaVersion`、`version`、chain id 和路径引用一致；
- 主 Manifest 更新保留所有未修改的 resource entry；
- BSC 地址和 Solana mint 按各自规则校验与去重；
- token 合约或 mint 确实存在，`symbol`、`name`、`decimals` 来自可信来源；
- 不根据展示效果猜测 `decimals`，不因名称或 symbol 相同就认定为同一资产；
- 图片地址符合 `logoUrl` 规则且资源稳定可访问；
- token 数量和原始文件大小未超过限制；
- 每个内容文件的最终 hash、文件名和上级 Manifest entry 完全一致。

## 8. S3 Bucket 配置建议

### 8.1 Bucket 与权限

- 建议 Bucket 保持私有，通过 CDN、网关或受控读取策略提供对象。
- 启用 S3 Block Public Access；仅在既有部署方案明确要求直接公开读取时例外。
- 发布账号遵循最小权限原则，仅授予目标前缀所需的 `s3:PutObject`、`s3:GetObject` 和 `s3:ListBucket`；`HeadObject` API 使用 `s3:GetObject` 权限，不存在独立的 `s3:HeadObject` IAM action。
- 开启默认服务端加密，优先使用 SSE-S3；有统一密钥管理要求时使用 SSE-KMS。
- 启用 Bucket Versioning，用于记录 `/manifest.json` 的每次更新并支持回滚。

### 8.2 Object Metadata

| 对象 | `Content-Type` | `Cache-Control` |
| --- | --- | --- |
| `/manifest.json` | `application/json; charset=utf-8` | `public, max-age=60, must-revalidate` |
| 内容寻址 Manifest | `application/json; charset=utf-8` | `public, max-age=31536000, immutable` |
| 内容寻址 payload | `application/json; charset=utf-8` | `public, max-age=31536000, immutable` |

上传时应通过 Bucket API 显式设置 `ContentType` 和 `CacheControl`，不要依赖文件扩展名自动推断。`X-Content-Type-Options: nosniff` 可由 CDN 或网关统一添加。

### 8.3 CORS 与生命周期

- 跨域访问时按实际调用来源配置 S3 或 CDN CORS，只开放所需来源及 `GET`、`HEAD`，不开放写方法或凭证。
- 不要对仍被任何 Manifest 引用的内容寻址对象设置自动过期。
- 至少保留当前版本和上一版本；清理历史对象前必须检查所有环境的 Manifest 引用。
- manifest 更新后只需对稳定路径 `/manifest.json` 等待短缓存刷新或执行精确路径失效；内容寻址对象不需要失效。

## 9. 使用 Bucket API 的发布脚本

后端不应依赖人工上传。建议维护一个可重复执行的发布脚本，通过 S3 Bucket API 完成生成、校验、上传、切换和回滚。

Node.js/TypeScript 可以使用 AWS SDK for JavaScript v3 的 `@aws-sdk/client-s3`：

- `PutObjectCommand`：上传 JSON，设置 `Body`、`ContentType`、`CacheControl`；
- `HeadObjectCommand`：检查 `ContentLength`、`ContentType`、`CacheControl`、`ETag` 和 `VersionId`；
- `GetObjectCommand`：读取并完整消费 `Body`，重新计算 SHA-256 和解析 JSON；
- `IfNoneMatch: "*"`：上传内容寻址对象时禁止覆盖已存在的同名对象；
- `IfMatch: <current-etag>`：更新 `/manifest.json` 时防止覆盖其他发布任务的并发修改；
- `VersionId`：记录主 Manifest 的每次更新，辅助审计和回滚。

如果后端使用其他语言，应使用对应 AWS SDK 实现同等语义。

### 9.1 建议输入目录

```text
registry/
  token-list/
    56.json
    -1.json
scripts/
  publish-json-data.*
```

源文件只保存审核后的 token 数据；`schemaVersion`、`version`、hash、文件名和 Manifest 由脚本统一生成，避免人工填写不一致。

### 9.2 脚本必须完成的步骤

1. 获取发布锁，或保证同一环境只有一个发布任务运行。
2. 读取并校验 `56.json` 与 `-1.json`，生成两个完整 payload。
3. 计算 payload hash，使用 `IfNoneMatch: "*"` 上传两个内容寻址对象。
4. 使用 `HeadObject` 检查 metadata，再使用 `GetObject` 读取实际对象字节并复算 SHA-256。
5. 生成包含 `56` 和 `-1` 的 token-list Manifest。
6. 计算该 Manifest 的 hash，以 `IfNoneMatch: "*"` 上传并重新读取验证。
7. 读取当前 `/manifest.json`，只合并更新 `resources.tokenList`，保留 banner 等其他 resource entry。
8. 使用读取到的当前 `ETag` 作为 `IfMatch` 条件写入新的 `/manifest.json`；首次创建时使用 `IfNoneMatch: "*"`。
9. 记录发布版本、所有 SHA-256、主 Manifest `ETag`、`VersionId`、操作者和时间。
10. 通过实际访问链路重新读取三层 JSON，确认所有引用和 hash 一致。

任一步失败都不得更新主 Manifest。收到 `412 Precondition Failed` 等条件写入冲突时，脚本必须重新读取主 Manifest、重新合并资源 entry 后再提交，不能无条件覆盖。

内容寻址对象因 `IfNoneMatch: "*"` 返回 `412` 时，脚本可以读取已存在对象；仅当现有字节、SHA-256 和 metadata 全部符合预期时，才将其视为幂等发布成功。

### 9.3 建议命令能力

```text
publish-json-data validate token-list
publish-json-data publish token-list --environment <env> --dry-run
publish-json-data publish token-list --environment <env>
publish-json-data verify --environment <env>
publish-json-data rollback token-list --environment <env> --version <version>
```

- `validate`：仅校验源数据和生成结果。
- `--dry-run`：生成 hash、目标 key 和差异报告，不写 Bucket。
- `publish`：按 payload → token-list Manifest → 主 Manifest 顺序发布。
- `verify`：从远端读取并验证完整引用链。
- `rollback`：只切换主 Manifest 的 `resources.tokenList`，不得覆盖其他资源 entry。

## 10. 发布与回滚

### 10.1 发布顺序

```text
chain payloads
  -> token-list manifest
  -> /manifest.json
```

必须先上传并验证所有下层内容，再条件更新上层引用。禁止先更新主 Manifest，否则发布窗口内可能出现 `404` 或 hash 不一致。

清空某条链时，发布 `tokens: []` 的合法新 payload 并更新引用；不要通过删除 chain entry 表达清空操作。

### 10.2 回滚

1. 确认目标历史 token-list Manifest 及其链级 payload 仍可访问且 hash 正确。
2. 读取当前 `/manifest.json` 及 `ETag`。
3. 只把 `resources.tokenList` 改回目标历史 entry，保留其他 resources。
4. 使用 `IfMatch` 条件写入主 Manifest，形成一个新的 S3 VersionId。
5. 重新验证完整引用链。

不要修改或覆盖任何已经发布的内容寻址对象。

## 11. 只读验证脚本

将 `$baseUrl` 设置为测试环境提供的访问入口。脚本只读取数据，不修改远端对象。

```powershell
$ErrorActionPreference = 'Stop'
$baseUrl = 'https://<json-data-base-url>'

function Get-JsonBytes([string]$path, [int64]$maxBytes) {
  $tempFile = [System.IO.Path]::GetTempFileName()
  try {
    Invoke-WebRequest -Uri ($baseUrl.TrimEnd('/') + $path) -OutFile $tempFile
    $bytes = [System.IO.File]::ReadAllBytes($tempFile)
    if ($bytes.Length -gt $maxBytes) { throw "$path exceeds byte limit" }
    return ,$bytes
  } finally {
    Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
  }
}

function Get-HashedJson([string]$path, [string]$expectedHash, [int64]$maxBytes) {
  $bytes = Get-JsonBytes $path $maxBytes
  $sha256 = [System.Security.Cryptography.SHA256]::Create()
  try {
    $hashBytes = $sha256.ComputeHash($bytes)
  } finally {
    $sha256.Dispose()
  }
  $actualHash = ([BitConverter]::ToString($hashBytes)).Replace('-', '').ToLowerInvariant()
  if ($actualHash -ne $expectedHash) { throw "$path hash mismatch: $actualHash" }
  return [System.Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
}

$mainBytes = Get-JsonBytes '/manifest.json' 128KB
$main = [System.Text.Encoding]::UTF8.GetString($mainBytes) | ConvertFrom-Json
if ($main.schemaVersion -ne 1) { throw 'invalid main manifest schemaVersion' }

$tokenListEntry = $main.resources.tokenList
if (-not $tokenListEntry) { throw 'missing resources.tokenList' }
if ($tokenListEntry.hash -notmatch '^[0-9a-f]{64}$') { throw 'invalid token-list manifest hash' }
$expectedTokenListPath = "/data/token-list/manifest.$($tokenListEntry.hash).json"
if ($tokenListEntry.url -ne $expectedTokenListPath) { throw 'invalid token-list manifest URL' }

$tokenList = Get-HashedJson $tokenListEntry.url $tokenListEntry.hash 128KB
if ($tokenList.schemaVersion -ne 1) { throw 'invalid token-list schemaVersion' }

foreach ($chainId in @('56', '-1')) {
  $entry = $tokenList.chains.$chainId
  if (-not $entry) { throw "missing chain entry: $chainId" }
  if ($entry.hash -notmatch '^[0-9a-f]{64}$') { throw "invalid hash: $chainId" }
  $expectedPath = "/data/token-list/$chainId.$($entry.hash).json"
  if ($entry.url -ne $expectedPath) { throw "invalid payload URL: $chainId" }

  $payload = Get-HashedJson $entry.url $entry.hash 2MB
  if ($payload.schemaVersion -ne 1) { throw "invalid payload schemaVersion: $chainId" }
  if ([string]$payload.chainId -ne $chainId) { throw "payload chainId mismatch: $chainId" }
  if ($payload.version -ne $entry.version) { throw "payload version mismatch: $chainId" }
  if ($payload.tokens.Count -gt 5000) { throw "too many tokens: $chainId" }
}

Write-Output "json data contract passed: tokenList=$($tokenListEntry.version)"
```

脚本通过后，还需人工确认响应头、S3 Object Metadata、条件写入日志、Bucket Versioning 和上一版本回滚路径。

## 12. 后端交付清单

- [ ] `/manifest.json` 只负责索引资源，`resources.tokenList` 已独立引用 token-list Manifest。
- [ ] 主 Manifest 更新会保留 banner 等其他 resource entry。
- [ ] token-list Manifest 同时包含 BSC `56` 和 Solana `-1`。
- [ ] BSC 合约地址与 Solana mint 已按链级规则校验和去重。
- [ ] Payload 是完整快照，单链不超过 5000 条且原始文件不超过 2 MiB。
- [ ] Payload 不包含行情、风险、交易或用户数据字段。
- [ ] 所有内容寻址文件的 SHA-256、文件名和上级 entry 完全一致。
- [ ] 内容寻址对象使用 `IfNoneMatch: "*"` 上传，且永不原地修改。
- [ ] 主 Manifest 使用 `IfMatch` 条件写入，不会覆盖并发发布或其他资源配置。
- [ ] 上传脚本按 payload → token-list Manifest → 主 Manifest 顺序执行。
- [ ] 上传后通过 `HeadObject` 与 `GetObject` 校验 metadata、字节和 hash。
- [ ] S3 Bucket 权限、加密、版本控制和对象 metadata 已配置。
- [ ] 发布日志已记录 ETag、VersionId、hash、版本、时间和操作者。
- [ ] 测试环境只读验证和 token-list 回滚均已通过。
