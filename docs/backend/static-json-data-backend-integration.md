# MuskSwap 静态 JSON 数据发布与 Manifest 管理规范

更新时间：2026-07-15

状态：数据契约 v1；前端 schema、Manifest client、hash 校验与本地 fixture 已实现。外部测试/生产环境是否已交付由部署方单独确认，本文档不作为进度看板。

交付对象：负责静态数据维护、对象存储配置和发布脚本的后端团队。本目录中的这份文档是当前唯一需要直接提供给后端的正式实施规范。

## 1. 文档目标

本文档定义 MuskSwap 静态 JSON 数据的统一主 Manifest、资源 JSON 结构、S3 配置及脚本化发布流程，供负责数据维护与对象存储发布的后端团队实施。

当前及规划资源包括：

- 多链代币列表 `tokenLists`：当前 BNB Smart Chain 使用 `chainId=56`，Solana 使用项目保留值 `chainId=-1`，结构支持后续新增 5 条链；
- 分链代币榜单 `tokenRankings`：与代币列表一样按 chain id 分别发布；
- 所有链共用的 banner 列表 `banners`；
- 其他未来静态 JSON 资源。

所有资源共用一个稳定地址的 `/manifest.json`。主 Manifest 直接保存各资源当前生效文件的 `version/hash/url`，不再增加 token-list 子 Manifest。

## 2. 文件结构

建议使用以下对象 key：

```text
/manifest.json
/data/token-list/<chainId>.<sha256>.json
/data/token-ranking/<chainId>.<sha256>.json
/data/banners/<sha256>.json
/data/token-icons/<chainId>/<sha256>.<ext>
/data/banner-images/<sha256>.<ext>
```

- `/manifest.json`：唯一稳定地址，统一索引所有资源。
- `/data/**`：本项目受控 Bucket/CDN 中的内容寻址 JSON 和图片；文件名包含最终文件字节的 SHA-256。
- 内容寻址对象一经发布不得原地修改；JSON 或图片内容变化时都必须生成新 hash 和新 key。

增加新链只需在 `resources.tokenLists` 中增加 chain entry。增加新资源类型时，在 `resources` 中增加独立 namespace 和内容寻址 JSON，不需要再增加一层 Manifest。

访问入口由部署环境统一配置，不在本规范中限定域名。所有 `url` 使用以 `/` 开头的资源路径，由调用方基于配置的访问入口解析。

## 3. 统一主 Manifest

### 3.1 JSON 示例

```json
{
  "schemaVersion": 1,
  "revision": "2026-07-12.1",
  "updatedAt": "2026-07-12T00:00:00Z",
  "resources": {
    "tokenLists": {
      "56": {
        "version": "2026-07-12.1",
        "hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "url": "/data/token-list/56.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json"
      },
      "-1": {
        "version": "2026-07-12.1",
        "hash": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "url": "/data/token-list/-1.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.json"
      }
    },
    "tokenRankings": {
      "56": {
        "version": "2026-07-12.1",
        "hash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "url": "/data/token-ranking/56.cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.json"
      },
      "-1": {
        "version": "2026-07-12.1",
        "hash": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        "url": "/data/token-ranking/-1.dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd.json"
      }
    },
    "banners": {
      "version": "2026-07-12.1",
      "hash": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      "url": "/data/banners/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.json"
    }
  }
}
```

示例 hash 只展示格式，实际值必须由对应资源文件的最终字节计算。没有代币、榜单项或 banner 时，应发布对应的合法空数组 JSON，不得使用空 URL 或虚假 hash 占位。

### 3.2 顶层字段

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | 主 Manifest v1 固定为整数 `1` |
| `revision` | 是 | string | 长度 `1..40`，每次成功发布必须生成与当前值不同的唯一发布标识；推荐 UTC 时间加序号或发布流水号 |
| `updatedAt` | 是 | string | UTC RFC 3339 时间，v1 固定使用秒精度 `YYYY-MM-DDTHH:mm:ssZ`，例如 `2026-07-12T00:00:00Z` |
| `resources` | 是 | object | 所有静态 JSON 资源的索引 |
| `resources.tokenLists` | 是 | object | chain id 到代币列表 entry 的映射 |
| `resources.tokenRankings` | 是 | object | chain id 到分链代币榜单 entry 的映射 |
| `resources.banners` | 是 | object | 所有链共用的 banner 列表 entry |

### 3.3 通用资源 Entry

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `version` | 是 | string | 长度 `1..40`，必须与资源 JSON 内的 `version` 一致 |
| `hash` | 是 | string | 资源 JSON 最终字节的 SHA-256，小写十六进制，固定 64 个字符 |
| `url` | 是 | string | 内容寻址资源路径，路径中的 hash 必须与 entry 一致 |

路径规则：

```text
resources.tokenLists.<chainId>.url = /data/token-list/<chainId>.<hash>.json
resources.tokenRankings.<chainId>.url = /data/token-ranking/<chainId>.<hash>.json
resources.banners.url                 = /data/banners/<hash>.json
```

所有 `url` 不得包含协议、域名、query、fragment、反斜杠、`..` 或 URL 编码的路径穿越内容。

### 3.4 多链扩展规则

- BNB Smart Chain 固定使用 manifest key `"56"`，payload 中使用数字 `56`。
- Solana 固定使用 manifest key `"-1"`，payload 中使用数字 `-1`。
- 后续 EVM 链使用对应十进制正整数 chain id 字符串作为 key；payload 中的 number 必须是 `1..9007199254740991` 范围内的安全整数。
- 新链增加 `resources.tokenLists.<chainId>`；需要榜单时再增加同 chain id 的 `resources.tokenRankings.<chainId>`。
- 当前两个链加后续 5 个链最多产生 7 个 token list entry 和 7 个 token ranking entry，主 Manifest 仍应保持在很小的体积内。
- `resources.banners` 始终只有一个全局 entry，不按链拆分。

### 3.5 响应要求

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=60, must-revalidate
```

- 未压缩文件不得超过 128 KiB。
- 建议提供 `ETag`，并支持通过 `If-None-Match` 返回 `304 Not Modified`。
- `/manifest.json` 是唯一需要原地更新的对象，必须使用条件写入避免并发覆盖。
- 任何已发布代币列表、榜单、banner 数据或其引用图片发生变化，都必须在同一次发布流程中更新 `/manifest.json` 的目标 entry、根级 `revision` 和 `updatedAt`。禁止只上传新文件而不维护主 Manifest。

## 4. 多链代币列表 JSON

### 4.1 BNB Smart Chain 示例

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-07-12.1",
  "updatedAt": "2026-07-12T00:00:00Z",
  "tokens": [
    {
      "address": "0x1111111111111111111111111111111111111111",
      "symbol": "ABC",
      "name": "Example Token",
      "decimals": 18,
      "logoUrl": "/data/token-icons/56/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff.png",
      "visible": true
    }
  ]
}
```

### 4.2 Solana 示例

```json
{
  "schemaVersion": 1,
  "chainId": -1,
  "version": "2026-07-12.1",
  "updatedAt": "2026-07-12T00:00:00Z",
  "tokens": [
    {
      "address": "So11111111111111111111111111111111111111112",
      "symbol": "WSOL",
      "name": "Wrapped SOL",
      "decimals": 9,
      "logoUrl": "/data/token-icons/-1/9999999999999999999999999999999999999999999999999999999999999999.png",
      "visible": true
    }
  ]
}
```

Solana 的 `address` 保存 SPL Token mint。示例地址和图片地址只用于说明格式，不代表完整或已审核的生产列表。

### 4.3 顶层字段

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | token list v1 固定为整数 `1` |
| `chainId` | 是 | number | 必须与主 Manifest key 及文件名一致 |
| `version` | 是 | string | 必须与主 Manifest 对应 entry 的 `version` 一致 |
| `updatedAt` | 是 | string | UTC RFC 3339 时间，v1 固定使用秒精度 `YYYY-MM-DDTHH:mm:ssZ` |
| `tokens` | 是 | array | 当前链的完整、有序快照，最多 5000 条 |

`tokens` 不是分页、增量或删除补丁。新增、修改或下架代币时，应重新生成该链完整快照。合法的 `tokens: []` 表示清空该链当前发布列表。

### 4.4 Token 字段

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `address` | 是 | string | EVM 链使用合约地址；Solana 使用 SPL Token mint |
| `symbol` | 是 | string | trim 后长度 `1..24` |
| `name` | 否 | string | 提供时 trim 后长度 `1..80` |
| `decimals` | 是 | number | 整数；EVM 范围 `0..36`，Solana 范围 `0..255` |
| `logoUrl` | 否 | string | 代币头像路径；提供时最终文件名必须是实际图片字节的 `<sha256>.<ext>` |
| `visible` | 是 | boolean | 是否显示；`true` 表示显示，`false` 表示保留记录但不显示 |

EVM 地址必须匹配 `^0x[0-9a-fA-F]{40}$`，并按大小写不敏感规则去重。不得发布零地址或原生币占位地址。

Solana mint 必须是 Base58 字符串，解码后恰好为 32 bytes，并按原始字符串大小写敏感去重。不得发布原生 SOL 的内部占位值；WSOL 等具有真实 mint 的 SPL Token 可以发布。

`visible=false` 不等同于删除。需要暂时隐藏但保留数据的代币应继续存在于完整快照中并设置为 `false`；需要彻底下架时才从下一版完整快照中移除。`visible` 缺失、为 `null` 或非 boolean 时整份 payload 校验失败。

### 4.5 禁止字段

代币列表不得包含：

- token 级别重复的 `chainId`；
- `tags`、`extensions`、`risk`、`price`、`tax`、`marketCap`；
- `imported`、`importedAt` 或其他用户状态；
- 私钥、签名、钱包地址或任何用户数据；
- spender、交易路径或合约调用参数。

## 5. 分链代币榜单 JSON

### 5.1 JSON 示例

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-07-12.1",
  "updatedAt": "2026-07-12T00:00:00Z",
  "items": [
    {
      "address": "0x1111111111111111111111111111111111111111",
      "logoUrl": "/data/token-icons/56/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff.png",
      "symbol": "ABC",
      "status": "presale",
      "description": "示例代币介绍 🚀\n支持多行内容和 Emoji 表情。",
      "visible": true,
      "isInternal": true,
      "twitterUrls": [
        "https://x.com/example",
        "https://twitter.com/example_cn"
      ],
      "telegramUrls": [
        "https://t.me/example",
        "https://t.me/example_cn"
      ],
      "qqGroups": [
        "123456789",
        "987654321"
      ],
      "otherUrls": [
        "https://example.com",
        "https://docs.example.com"
      ]
    }
  ]
}
```

### 5.2 字段规则

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | token ranking v1 固定为整数 `1` |
| `chainId` | 是 | number | 必须与主 Manifest key 及文件名中的 chain id 一致 |
| `version` | 是 | string | 必须与 `resources.tokenRankings.<chainId>.version` 一致 |
| `updatedAt` | 是 | string | UTC RFC 3339 时间，v1 固定使用秒精度 `YYYY-MM-DDTHH:mm:ssZ` |
| `items` | 是 | array | 按榜单顺序排列，最多 1000 条 |
| `items[].address` | 是 | string | 按当前链的地址规则校验，并存在于该链当前代币列表 |
| `items[].logoUrl` | 是 | string | 代币头像路径；最终文件名必须是实际图片字节的 `<sha256>.<ext>` |
| `items[].symbol` | 是 | string | 币符；trim 后长度 `1..24` |
| `items[].status` | 是 | string | 状态枚举：`pending_launch`、`launched`、`presale` |
| `items[].description` | 是 | string | 代币详情；trim 后长度 `1..4000` 个 Unicode 字符，支持换行和 Emoji |
| `items[].visible` | 是 | boolean | 是否显示；`true` 表示显示，`false` 表示保留榜单记录但不显示 |
| `items[].isInternal` | 否 | boolean | 是否为内盘；已知时传 `true` 或 `false`，未知时省略 |
| `items[].twitterUrls` | 否 | string[] | Twitter/X 链接数组，支持多个；每项必须是允许域名下的 HTTPS URL |
| `items[].telegramUrls` | 否 | string[] | Telegram 链接数组，支持多个；每项必须是允许域名下的 HTTPS URL |
| `items[].qqGroups` | 否 | string[] | QQ 群号数组，支持多个；每项必须使用只含十进制数字的 JSON string |
| `items[].otherUrls` | 否 | string[] | 其他链接数组，支持多个；每项只允许 HTTPS URL |

状态枚举映射：

| JSON 值 | 含义 |
| --- | --- |
| `pending_launch` | 待开盘 |
| `launched` | 已开盘 |
| `presale` | 预售中 |

数组顺序就是榜单顺序，不额外维护可能不一致的 `rank` 字段。同一榜单内地址不得重复；EVM 地址按大小写不敏感规则比较，Solana mint 按原始字符串比较。

榜单 `visible=true` 时，对应代币列表中的同地址记录也必须为 `visible=true`。如果代币列表记录已隐藏，榜单记录必须同步设置为 `visible=false` 或从下一版榜单中移除。`visible` 缺失、为 `null` 或非 boolean 时整份榜单校验失败。

合法的 `items: []` 表示该链当前没有榜单项。

`description` 是纯文本，不解析 HTML。JSON 序列化时换行应由标准序列化器编码为 `\n`，读取后恢复为真实换行；文件必须使用 UTF-8，不能删除、替换或错误截断 Emoji 等 Unicode 字符。

链接与数组规则：

- `twitterUrls` 只允许 `https://x.com/`、`https://twitter.com/` 及其 `www` 子域形式。
- `telegramUrls` 只允许 `https://t.me/`、`https://telegram.me/` 及其 `www` 子域形式。
- `otherUrls` 只校验 HTTPS，不限制具体域名，但禁止用户名密码、`javascript:`、`data:` 和协议相对地址。
- 每个可选数组最多 10 项；数组内 trim 后不得有空字符串或重复值。
- QQ 群号必须使用 JSON string，不能使用 JSON number，避免长群号在不同语言中发生精度或格式变化。
- 前端会基于 `qqGroups` 的十进制字符串生成桌面 `tencent://` 或移动 `mqqapi://` 客户端协议；后端不得预编码 Hex，也不需要新增 QQ 跳转 URL 字段。
- 没有对应内容时建议省略可选字段，不要传 `null`。
- `isInternal` 省略表示未提供该属性，不等同于明确的 `false`。

榜单是包含展示信息的完整快照。`address` 必须存在于同链代币列表；榜单中的 `symbol`、头像和详情应在发布前单独审核。后续需要增加榜单指标时，应先明确字段含义、单位和排序规则，再升级榜单 `schemaVersion`。

每个榜单使用与代币列表相同的 chain id 文件命名方式：

```text
/data/token-ranking/56.<hash>.json
/data/token-ranking/-1.<hash>.json
```

## 6. 全局 Banner JSON

### 6.1 JSON 示例

```json
{
  "schemaVersion": 1,
  "version": "2026-07-12.1",
  "updatedAt": "2026-07-12T00:00:00Z",
  "banners": [
    {
      "imageUrl": "/data/banner-images/1111111111111111111111111111111111111111111111111111111111111111.png",
      "visible": true,
      "linkUrl": "https://example.com/campaign-a",
      "expiresAt": "2026-08-01T00:00:00Z"
    },
    {
      "imageUrl": "/data/banner-images/2222222222222222222222222222222222222222222222222222222222222222.webp",
      "visible": false
    }
  ]
}
```

Banner 列表由所有链共用，数组顺序就是展示顺序。合法的 `banners: []` 表示当前没有 banner。

### 6.2 字段规则

| 字段 | 必填 | 类型 | 规则 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | number | banners v1 固定为整数 `1` |
| `version` | 是 | string | 必须与 `resources.banners.version` 一致 |
| `updatedAt` | 是 | string | UTC RFC 3339 时间，v1 固定使用秒精度 `YYYY-MM-DDTHH:mm:ssZ` |
| `banners` | 是 | array | 所有链共用的完整、有序快照，最多 100 条 |
| `banners[].imageUrl` | 是 | string | Banner 图片路径；最终文件名必须是实际图片字节的 `<sha256>.<ext>`，尺寸须符合 6.3 节 |
| `banners[].visible` | 是 | boolean | `true` 表示显示，`false` 表示保留数据但不显示 |
| `banners[].linkUrl` | 否 | string | 点击跳转地址；允许 HTTPS URL 或以 `/` 开头的站内路径 |
| `banners[].expiresAt` | 否 | string | UTC RFC 3339 过期时间，v1 固定使用秒精度 `YYYY-MM-DDTHH:mm:ssZ`，例如 `2026-08-01T00:00:00Z` |

`imageUrl` 必须是第 7.2 节定义的受控根路径。`linkUrl` 不得使用 `http://`、`javascript:`、`data:`、协议相对地址、userinfo 或路径穿越内容。没有跳转行为时应省略 `linkUrl`，不要传空字符串或 `null`。

### 6.3 图片尺寸与比例

当前 Banner 展示位的最大尺寸为 `430 × 120 CSS px`，基础宽高比为：

```text
430:120 = 43:12 ≈ 3.583:1
```

图片发布要求：

- 图片宽高比必须为 `43:12`，允许因整数像素取整产生不超过 `1%` 的误差。
- 推荐提供 `1290 × 360 px` 的 3x 图片；最低建议尺寸为 `860 × 240 px`，不得低于 `430 × 120 px`。
- 同一 banner 列表中的图片应使用一致的宽高比，避免切换时出现高度跳动。
- 展示位在窄屏下宽度会随可用空间缩小，但高度仍为 `120 CSS px`；重要文字、Logo 和操作信息应放在图片中央区域，避免贴近左右边缘。
- 发布脚本应读取图片的实际像素宽高，校验最小尺寸和宽高比后再生成 banner JSON；不能只根据文件名判断尺寸。
- 尺寸或比例不合格的图片不得进入新的 banner 列表。

### 6.4 过期数据清理

- 后端每次新增、修改或重新发布 banner 列表时，必须先删除所有 `expiresAt` 小于或等于本次发布时间的条目。
- 已过期条目无论 `visible` 是 `true` 还是 `false`，都不得写入新的 banner JSON。
- 未过期且 `visible=false` 的条目可以保留，用于临时下线或后续重新启用。
- 发布脚本必须把过期清理作为生成 banner JSON 前的固定步骤，并在校验阶段拒绝仍包含过期项的文件。
- 不得仅依赖数据使用方隐藏过期项；后端发布数据本身必须保持无过期记录。

### 6.5 后续资源

新增任意资源时必须定义：

- 稳定的 `resources.<resourceName>` 名称；
- 内容寻址路径规则；
- 独立 `schemaVersion`；
- JSON 字段、大小、数量和校验限制；
- 发布频率、缓存和回滚要求。

新增资源不得改变 `tokenLists`、`tokenRankings`、`banners` 或其他既有 namespace 的结构。

## 7. 内容寻址与响应要求

### 7.1 JSON 内容寻址

所有 `/data/**` JSON 使用相同生成流程：

1. 完成数据排序、清洗和 schema 校验。
2. 使用 UTF-8 生成最终 JSON 文件。
3. 固定序列化、字段顺序、缩进和换行风格。
4. 对最终文件完整字节计算 SHA-256。
5. 将结果编码为 64 字符小写十六进制字符串。
6. 将 hash 写入文件名及主 Manifest entry。
7. 计算 hash 后不得再次格式化、追加换行或修改任何字节。

内容寻址 JSON 响应要求：

```http
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=31536000, immutable
X-Content-Type-Options: nosniff
```

- 单链 token list 未压缩文件不得超过 2 MiB。
- 单链 token ranking 未压缩文件不得超过 4 MiB。
- banners 未压缩文件不得超过 512 KiB。
- 可以启用 gzip 或 Brotli 传输压缩，hash 仍针对上传前原始 JSON 文件字节计算。
- S3 `ETag` 不等同于本规范的 SHA-256，不能用 `ETag` 替代 `hash`。

### 7.2 图片内容寻址

所有代币头像和 Banner 图片必须使用图片最终原始字节的 SHA-256 命名：

```text
/data/token-icons/<chainId>/<64位小写sha256>.<ext>
/data/banner-images/<64位小写sha256>.<ext>
```

图片规则：

- 文件名主体必须是 64 字符小写十六进制 SHA-256，并与实际图片完整字节重新计算的结果一致。
- 允许的扩展名为 `.png`、`.jpg`、`.jpeg`、`.webp`、`.avif`；扩展名只表示媒体格式，不参与 hash 计算。
- `logoUrl` 和 `imageUrl` 必须使用本项目受控 Bucket/CDN 中以 `/` 开头的资源路径，不接受第三方绝对 URL。调用方按环境访问入口解析该路径。
- 外部来源图片必须先由发布脚本下载到受控环境，校验文件格式、大小和安全性，再按最终字节 hash 重命名并上传到本项目 Bucket；JSON 只能引用重新发布后的受控路径。
- 禁止继续使用 `logo.png`、`campaign-a.png`、合约地址文件名、时间戳文件名或 query 参数作为缓存更新方案。
- 图片任何一个字节发生变化，都必须生成新文件名；禁止覆盖旧 hash 文件。
- 相同图片字节应复用相同 hash 文件，不要重复上传不同文件名。
- 图片响应必须设置正确的图片 `Content-Type`，并使用 `Cache-Control: public, max-age=31536000, immutable`。

图片变化会触发完整引用链更新：

```text
上传新 hash 图片
  -> 更新引用它的 token list / token ranking / banners JSON
  -> 上传新的 hash JSON
  -> 条件更新 /manifest.json 的目标 entry、revision 和 updatedAt
```

只有 `/manifest.json` 成功指向新 JSON 后，本次图片更新才算发布完成。禁止上传新图片后继续让 Manifest 指向引用旧图片路径的 JSON。

## 8. 发布前校验

任一检查失败都必须终止本次发布：

- 主 Manifest schema、revision、时间和所有 entry 合法；
- 所有资源的 version、hash、url 与实际文件一致；
- 所有代币头像和 Banner 图片使用真实字节 SHA-256 文件名，引用路径、扩展名、Content-Type 和实际图片一致；
- 更新目标之外的资源 entry 保持不变；
- EVM 地址与 Solana mint 按链级规则校验和去重；
- 每个榜单的 chain id 与文件名、Manifest key 一致，地址存在于该链代币列表且无重复；头像、币符、状态、详情、显示开关和所有可选字段符合 schema；
- 代币列表和榜单中的 `visible` 均为 boolean，且可见榜单项不会引用已隐藏的代币列表记录；
- banner 的图片路径、`43:12` 宽高比、最小像素尺寸、显示开关、可选跳转链接和可选过期时间合法，且不存在已过期条目；
- token 合约或 mint 确实存在，symbol、name、decimals 来自可信来源；
- 文件数量、记录数量和原始字节大小未超过限制；
- 内容文件的最终 SHA-256 与文件名和主 Manifest 完全一致。

以上校验必须针对“当前 Manifest + 本次目标 entry”合并形成的完整候选 Manifest 执行，不能只校验本次修改的单个源文件。重点检查 token list 与 token ranking 的地址、`visible` 和图片引用关系，以及被多个资源共同引用的图片。条件写入发生冲突并重新合并后，必须重新执行完整候选快照校验。

## 9. S3 Bucket 配置建议

### 9.1 Bucket 与权限

- 建议 Bucket 保持私有，通过 CDN、网关或受控读取策略提供对象。
- 启用 S3 Block Public Access；仅在既有部署方案明确要求直接公开读取时例外。
- 发布账号仅授予目标前缀所需的 `s3:PutObject`、`s3:GetObject` 和 `s3:ListBucket`；`HeadObject` API 使用 `s3:GetObject` 权限。
- 开启默认服务端加密，优先使用 SSE-S3；有统一密钥管理要求时使用 SSE-KMS。
- 启用 Bucket Versioning，记录 `/manifest.json` 的每次更新并支持审计。

### 9.2 Object Metadata

| 对象 | `Content-Type` | `Cache-Control` |
| --- | --- | --- |
| `/manifest.json` | `application/json; charset=utf-8` | `public, max-age=60, must-revalidate` |
| `/data/**/*.json` | `application/json; charset=utf-8` | `public, max-age=31536000, immutable` |
| 内容寻址图片 | 与扩展名和实际格式一致的 `image/*` | `public, max-age=31536000, immutable` |

上传时通过 Bucket API 显式设置 `ContentType` 和 `CacheControl`，不要依赖扩展名自动推断。`X-Content-Type-Options: nosniff` 可由 CDN 或网关统一添加。

### 9.3 CORS 与生命周期

- 跨域访问时按实际调用来源配置 S3 或 CDN CORS，只开放所需来源及 `GET`、`HEAD`。
- 不要对仍被任何环境 Manifest 引用的内容寻址对象设置自动过期。
- 至少保留当前版本和上一版本；清理前检查所有环境的引用和回滚保留期。
- 只对稳定路径 `/manifest.json` 等待短缓存刷新或执行精确路径失效；内容寻址对象不需要失效。

## 10. Bucket API 发布脚本

后端不应依赖人工上传。建议维护统一发布脚本，通过 S3 Bucket API 管理代币列表、榜单、banner 和后续资源。

Node.js/TypeScript 可以使用 AWS SDK for JavaScript v3 的 `@aws-sdk/client-s3`：

- `PutObjectCommand`：上传 JSON 或图片并设置 `Body`、`ContentType`、`CacheControl`；
- `HeadObjectCommand`：检查 `ContentLength`、`ContentType`、`CacheControl`、`ETag` 和 `VersionId`；
- `GetObjectCommand`：完整消费 `Body`，重新计算 SHA-256 并解析 JSON；
- `IfNoneMatch: "*"`：禁止覆盖已存在的内容寻址对象；
- `IfMatch: <current-etag>`：并发安全地更新 `/manifest.json`；
- `VersionId`：记录主 Manifest 更新历史，辅助审计。

其他语言应使用对应 AWS SDK 实现同等语义。

### 10.1 建议输入目录

```text
registry/
  token-lists/
    56.json
    -1.json
  token-rankings/
    56.json
    -1.json
  banners.json
  images/
    token-icons/
      56/
      -1/
    banner-images/
scripts/
  publish-json-data.*
```

后续链直接增加 `<chainId>.json`。源文件只保存审核后的业务数据，envelope、version、hash、目标 key 和主 Manifest 由脚本统一生成。

### 10.2 发布步骤

1. 获取发布锁，或确保同一环境只有一个发布任务运行。
2. 读取并校验目标源数据；发布 banners 时先校验图片实际尺寸与 `43:12` 比例，并删除所有已过期条目。
3. 对所有新增或修改的代币头像、Banner 图片计算最终字节 SHA-256，生成 `<hash>.<ext>` key。
4. 使用 `IfNoneMatch: "*"` 先上传图片，设置正确 `ContentType` 和 immutable `CacheControl`，再通过 `HeadObject`、`GetObject` 验证实际字节与文件名 hash。
5. 把新图片路径写入目标 token list、token ranking 或 banners 数据，生成最终 UTF-8 JSON。
6. 计算 JSON 的 SHA-256 和内容寻址 key，使用 `IfNoneMatch: "*"` 上传，并重新读取验证。
7. 读取当前 `/manifest.json`、`ETag` 和 `VersionId`。
8. 只替换目标 entry，保留其他链和其他资源，构造完整候选 Manifest；生成与当前值不同的唯一 `revision` 和新的 `updatedAt`。
9. 对完整候选 Manifest 执行第 8 节全部校验。任何跨资源引用、可见性、过期数据或图片校验失败都不得写入。
10. 使用当前 `ETag` 作为 `IfMatch` 条件写入主 Manifest；首次创建时使用 `IfNoneMatch: "*"`。
11. 记录资源版本、图片及 JSON 的 SHA-256、主 Manifest ETag、VersionId、操作者和时间。
12. 通过实际访问链路重新读取主 Manifest、全部受影响 JSON 和引用图片，确认完整引用链、响应 metadata 与 hash 一致。

内容对象因 `IfNoneMatch: "*"` 返回 `412` 时，只有现有字节、SHA-256 和 metadata 均符合预期，才能视为幂等成功。

主 Manifest 条件写入返回 `412 Precondition Failed` 或 `409 ConditionalRequestConflict` 时，必须重新读取最新 Manifest、重新合并目标 entry、重新执行完整候选快照校验后再提交，禁止无条件覆盖。若当前 Manifest 在读取与写入之间被删除或变为不可访问状态，应立即终止并告警，不得自动按首次创建流程覆盖现场。

任何修改如果没有成功更新 `/manifest.json`，都必须视为未发布。脚本不得在“图片或 JSON 已上传、Manifest 未更新”的中间状态报告成功。

### 10.3 建议命令

```text
publish-json-data validate <resource>
publish-json-data publish <resource> --environment <env> --dry-run
publish-json-data publish <resource> --environment <env>
publish-json-data verify --environment <env>
publish-json-data rollback <resource> --environment <env> --version <version>
```

`<resource>` 至少支持 `token-list:<chainId>`、`token-ranking:<chainId>` 和 `banners`。

## 11. 发布与回滚

### 11.1 发布顺序

```text
target content-addressed JSON
  -> conditional merge into /manifest.json
```

必须先上传并验证图片和 JSON 内容对象，再更新主 Manifest。一次发布可以原子更新多条链，但不得重写未包含在本次发布范围内的 entry。每次已发布内容发生变化都必须及时维护 `/manifest.json`，不得依赖旧 Manifest 自动发现新文件。

### 11.2 局部回滚

不能直接把整个 `/manifest.json` 恢复为旧 S3 VersionId，否则可能同时回退其他链、榜单和 banner。

正确流程：

1. 确认历史 JSON 及其全部引用图片仍可访问，实际字节、hash、格式和 metadata 正确。
2. 读取当前主 Manifest 和 ETag。
3. 只把目标 entry 替换为历史 `version/hash/url`，保留其他 entry，构造完整候选 Manifest。
4. 按当前时间重新执行第 8 节全部校验，包括跨资源引用、`visible` 关系以及 banner 过期清理；历史内容不再符合当前契约时禁止回滚。
5. 生成新的唯一 `revision` 和 `updatedAt`。
6. 使用 `IfMatch` 条件写入，产生新的 S3 VersionId；发生并发冲突时重新读取、合并并再次全量校验。
7. 重新验证目标资源、引用图片、响应 metadata 及完整主 Manifest。

## 12. 只读基础验证脚本

将 `$baseUrl` 设置为测试环境访问入口。脚本只读取数据，不修改远端对象，用于快速检查 Manifest 引用链、JSON hash、受控图片路径和部分字段规则。

该脚本是 smoke test，不是完整数据契约实现。生产发布脚本仍必须按第 8 节完成地址真实性、Solana Base58 解码、禁止字段、图片真实格式、Banner 像素尺寸与比例、所有响应 metadata 及完整候选 Manifest 校验；不能仅凭本节脚本通过就批准发布。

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
  try { $hashBytes = $sha256.ComputeHash($bytes) } finally { $sha256.Dispose() }
  $actualHash = ([BitConverter]::ToString($hashBytes)).Replace('-', '').ToLowerInvariant()
  if ($actualHash -ne $expectedHash) { throw "$path hash mismatch: $actualHash" }
  $strictUtf8 = [System.Text.UTF8Encoding]::new($false, $true)
  return $strictUtf8.GetString($bytes) | ConvertFrom-Json
}

function Assert-Rfc3339Seconds([object]$value, [string]$label) {
  if ($value -isnot [string] -or $value -notmatch '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$') {
    throw "$label must use YYYY-MM-DDTHH:mm:ssZ"
  }
  $parsed = [DateTimeOffset]::MinValue
  if (-not [DateTimeOffset]::TryParseExact($value, 'yyyy-MM-ddTHH:mm:ssZ', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal, [ref]$parsed)) {
    throw "invalid $label"
  }
}

function Assert-Entry([object]$entry, [string]$expectedPath) {
  if (-not $entry) { throw "missing entry: $expectedPath" }
  if ($entry.version -isnot [string] -or $entry.version.Trim().Length -lt 1 -or $entry.version.Length -gt 40) {
    throw "invalid version: $expectedPath"
  }
  if ($entry.hash -notmatch '^[0-9a-f]{64}$') { throw "invalid hash: $expectedPath" }
  if ($entry.url -ne $expectedPath) { throw "invalid URL: $expectedPath" }
}

function Assert-LinkArray([object]$item, [string]$propertyName, [string[]]$allowedHosts = @()) {
  $property = $item.PSObject.Properties[$propertyName]
  if (-not $property) { return }
  if ($property.Value -isnot [System.Array]) { throw "$propertyName must be an array" }
  if ($property.Value.Count -gt 10) { throw "$propertyName has too many items" }

  $seen = @{}
  foreach ($rawValue in $property.Value) {
    $value = ([string]$rawValue).Trim()
    if (-not $value) { throw "$propertyName contains an empty value" }
    if ($seen.ContainsKey($value)) { throw "$propertyName contains a duplicate value" }
    $seen[$value] = $true

    $uri = $null
    if (-not [Uri]::TryCreate($value, [UriKind]::Absolute, [ref]$uri)) { throw "invalid URL in $propertyName" }
    if ($uri.Scheme -ne 'https' -or $uri.UserInfo) { throw "unsafe URL in $propertyName" }
    if ($allowedHosts.Count -gt 0 -and $allowedHosts -notcontains $uri.Host.ToLowerInvariant()) {
      throw "invalid host in $propertyName"
    }
  }
}

function Assert-HashedImagePath([string]$value, [string]$label) {
  $imageUrl = $value.Trim()
  if (-not $imageUrl) { throw "$label is required" }
  if (-not $imageUrl.StartsWith('/') -or $imageUrl.StartsWith('//')) { throw "$label must be a controlled root-relative path" }
  if ($imageUrl -match '[\\?#%]' -or $imageUrl.Contains('..')) { throw "invalid $label path" }
  if ($imageUrl -notmatch '^/data/(token-icons/(-1|[1-9][0-9]*)|banner-images)/[0-9a-f]{64}\.(png|jpg|jpeg|webp|avif)$') {
    throw "$label must use a lowercase SHA-256 filename"
  }
}

$mainBytes = Get-JsonBytes '/manifest.json' 128KB
$strictUtf8 = [System.Text.UTF8Encoding]::new($false, $true)
$main = $strictUtf8.GetString($mainBytes) | ConvertFrom-Json
if (($main.schemaVersion -isnot [int] -and $main.schemaVersion -isnot [long]) -or $main.schemaVersion -ne 1) { throw 'invalid main manifest schemaVersion' }
if ($main.revision -isnot [string] -or $main.revision.Trim().Length -lt 1 -or $main.revision.Length -gt 40) { throw 'invalid main manifest revision' }
Assert-Rfc3339Seconds $main.updatedAt 'main manifest updatedAt'
if (-not $main.resources.tokenLists) { throw 'missing resources.tokenLists' }

$chainIds = @($main.resources.tokenLists.PSObject.Properties.Name)
if ($chainIds -notcontains '56') { throw 'missing BSC token list: 56' }
if ($chainIds -notcontains '-1') { throw 'missing Solana token list: -1' }

$tokenVisibilityByChain = @{}
foreach ($property in $main.resources.tokenLists.PSObject.Properties) {
  $chainId = $property.Name
  $entry = $property.Value
  if ($chainId -ne '-1' -and $chainId -notmatch '^[1-9][0-9]*$') { throw "invalid chain id: $chainId" }
  $expectedPath = "/data/token-list/$chainId.$($entry.hash).json"
  Assert-Entry $entry $expectedPath
  $payload = Get-HashedJson $entry.url $entry.hash 2MB
  if (($payload.schemaVersion -isnot [int] -and $payload.schemaVersion -isnot [long]) -or $payload.schemaVersion -ne 1) { throw "invalid token list schemaVersion: $chainId" }
  if (($payload.chainId -isnot [int] -and $payload.chainId -isnot [long]) -or [string]$payload.chainId -ne $chainId) { throw "payload chainId mismatch: $chainId" }
  if ($payload.version -ne $entry.version) { throw "payload version mismatch: $chainId" }
  Assert-Rfc3339Seconds $payload.updatedAt "token list updatedAt: $chainId"
  if ($payload.tokens -isnot [System.Array]) { throw "tokens must be an array: $chainId" }
  if ($payload.tokens.Count -gt 5000) { throw "too many tokens: $chainId" }

  $addressComparer = if ($chainId -eq '-1') { [StringComparer]::Ordinal } else { [StringComparer]::OrdinalIgnoreCase }
  $visibilityByAddress = [System.Collections.Generic.Dictionary[string, bool]]::new($addressComparer)
  foreach ($token in $payload.tokens) {
    $tokenAddress = ([string]$token.address).Trim()
    if (-not $tokenAddress) { throw "token address is required: $chainId" }
    $logoProperty = $token.PSObject.Properties['logoUrl']
    if ($logoProperty) { Assert-HashedImagePath ([string]$logoProperty.Value) 'token logoUrl' }
    if ($token.visible -isnot [bool]) { throw "token visible must be boolean: $chainId" }
    if ($visibilityByAddress.ContainsKey($tokenAddress)) { throw "duplicate token address: $chainId" }
    $visibilityByAddress[$tokenAddress] = $token.visible
  }
  $tokenVisibilityByChain[$chainId] = $visibilityByAddress
}

if (-not $main.resources.tokenRankings) { throw 'missing resources.tokenRankings' }

$rankingChainIds = @($main.resources.tokenRankings.PSObject.Properties.Name)
if ($rankingChainIds -notcontains '56') { throw 'missing BSC token ranking: 56' }
if ($rankingChainIds -notcontains '-1') { throw 'missing Solana token ranking: -1' }

foreach ($property in $main.resources.tokenRankings.PSObject.Properties) {
  $chainId = $property.Name
  $entry = $property.Value
  if ($chainIds -notcontains $chainId) { throw "ranking has no token list: $chainId" }
  $expectedPath = "/data/token-ranking/$chainId.$($entry.hash).json"
  Assert-Entry $entry $expectedPath
  $ranking = Get-HashedJson $entry.url $entry.hash 4MB
  if (($ranking.schemaVersion -isnot [int] -and $ranking.schemaVersion -isnot [long]) -or $ranking.schemaVersion -ne 1) { throw "invalid token ranking schemaVersion: $chainId" }
  if (($ranking.chainId -isnot [int] -and $ranking.chainId -isnot [long]) -or [string]$ranking.chainId -ne $chainId) { throw "ranking chainId mismatch: $chainId" }
  if ($ranking.version -ne $entry.version) { throw "token ranking version mismatch: $chainId" }
  Assert-Rfc3339Seconds $ranking.updatedAt "token ranking updatedAt: $chainId"
  if ($ranking.items -isnot [System.Array]) { throw "ranking items must be an array: $chainId" }
  if ($ranking.items.Count -gt 1000) { throw "too many token ranking items: $chainId" }

  $rankingAddresses = [System.Collections.Generic.HashSet[string]]::new($(if ($chainId -eq '-1') { [StringComparer]::Ordinal } else { [StringComparer]::OrdinalIgnoreCase }))
  foreach ($item in $ranking.items) {
    $itemAddress = ([string]$item.address).Trim()
    if (-not $itemAddress) { throw 'ranking address is required' }
    $logoUrl = ([string]$item.logoUrl).Trim()
    Assert-HashedImagePath $logoUrl 'ranking logoUrl'
    $symbol = ([string]$item.symbol).Trim()
    if ($symbol.Length -lt 1 -or $symbol.Length -gt 24) { throw 'invalid ranking symbol' }
    if (@('pending_launch', 'launched', 'presale') -notcontains [string]$item.status) { throw 'invalid ranking status' }
    $description = ([string]$item.description).Trim()
    $descriptionLength = [System.Globalization.StringInfo]::ParseCombiningCharacters($description).Count
    if ($descriptionLength -lt 1 -or $descriptionLength -gt 4000) { throw 'invalid ranking description' }
    if ($item.visible -isnot [bool]) { throw 'ranking visible must be boolean' }
    if (-not $rankingAddresses.Add($itemAddress)) { throw 'duplicate ranking address' }

    $tokenVisibility = $tokenVisibilityByChain[$chainId]
    if (-not $tokenVisibility.ContainsKey($itemAddress)) { throw 'ranking token is missing from token list' }
    if ($item.visible -and -not $tokenVisibility[$itemAddress]) { throw 'visible ranking token is hidden in token list' }

    $hasIsInternal = $item.PSObject.Properties.Name -contains 'isInternal'
    if ($hasIsInternal -and $item.isInternal -isnot [bool]) { throw 'ranking isInternal must be boolean' }

    Assert-LinkArray $item 'twitterUrls' @('x.com', 'www.x.com', 'twitter.com', 'www.twitter.com')
    Assert-LinkArray $item 'telegramUrls' @('t.me', 'www.t.me', 'telegram.me', 'www.telegram.me')
    Assert-LinkArray $item 'otherUrls'

    $qqProperty = $item.PSObject.Properties['qqGroups']
    if ($qqProperty) {
      if ($qqProperty.Value -isnot [System.Array]) { throw 'qqGroups must be an array' }
      if ($qqProperty.Value.Count -gt 10) { throw 'qqGroups has too many items' }
      $seenQqGroups = @{}
      foreach ($qqGroup in $qqProperty.Value) {
        if ($qqGroup -isnot [string]) { throw 'QQ group number must be a JSON string' }
        $qqGroupValue = ([string]$qqGroup).Trim()
        if ($qqGroupValue -notmatch '^[0-9]+$') { throw 'invalid QQ group number' }
        if ($seenQqGroups.ContainsKey($qqGroupValue)) { throw 'duplicate QQ group number' }
        $seenQqGroups[$qqGroupValue] = $true
      }
    }
  }
}

if (-not $main.resources.banners) { throw 'missing resources.banners' }

$entry = $main.resources.banners
$expectedPath = "/data/banners/$($entry.hash).json"
Assert-Entry $entry $expectedPath
$bannerPayload = Get-HashedJson $entry.url $entry.hash 512KB
if (($bannerPayload.schemaVersion -isnot [int] -and $bannerPayload.schemaVersion -isnot [long]) -or $bannerPayload.schemaVersion -ne 1) { throw 'invalid banners schemaVersion' }
if ($bannerPayload.version -ne $entry.version) { throw 'banners version mismatch' }
Assert-Rfc3339Seconds $bannerPayload.updatedAt 'banners updatedAt'
if ($bannerPayload.banners -isnot [System.Array]) { throw 'banners must be an array' }
if ($bannerPayload.banners.Count -gt 100) { throw 'too many banners' }

foreach ($banner in $bannerPayload.banners) {
  $imageUrl = [string]$banner.imageUrl
  Assert-HashedImagePath $imageUrl 'banner imageUrl'
  if ($banner.visible -isnot [bool]) { throw 'banner visible must be boolean' }
  $linkProperty = $banner.PSObject.Properties['linkUrl']
  if ($linkProperty) {
    if ($linkProperty.Value -isnot [string] -or -not $linkProperty.Value.Trim()) { throw 'invalid banner linkUrl' }
    $linkUrl = $linkProperty.Value.Trim()
    if ($linkUrl.StartsWith('/')) {
      if ($linkUrl.StartsWith('//') -or $linkUrl -match '[\\%]' -or $linkUrl.Contains('..')) { throw 'unsafe banner linkUrl' }
    } else {
      $linkUri = $null
      if (-not [Uri]::TryCreate($linkUrl, [UriKind]::Absolute, [ref]$linkUri) -or $linkUri.Scheme -ne 'https' -or $linkUri.UserInfo) { throw 'unsafe banner linkUrl' }
    }
  }
  $expiresProperty = $banner.PSObject.Properties['expiresAt']
  if ($expiresProperty) {
    Assert-Rfc3339Seconds $expiresProperty.Value 'banner expiresAt'
    $expiresAt = [DateTimeOffset]::ParseExact($expiresProperty.Value, 'yyyy-MM-ddTHH:mm:ssZ', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal)
    if ($expiresAt -le [DateTimeOffset]::UtcNow) { throw 'expired banner must be removed' }
  }
}

Write-Output "basic static JSON smoke test passed: revision=$($main.revision); run the complete publisher verifier before release"
```

基础脚本要求 `tokenLists`、`tokenRankings` 和 `banners` 都存在；提供联调测试环境时，前两者必须包含 `56` 和 `-1`，banner 列表允许为空。新增链和资源后，应同步扩展 schema 校验，而不是只验证文件可下载。

完整的 `publish-json-data verify` 还必须：下载每张受控图片并对实际字节重新计算 SHA-256；检查扩展名、真实媒体格式、`Content-Type`、`Cache-Control` 和大小；读取 Banner 实际像素宽高并校验 `43:12`；检查 JSON 与 Manifest 的响应头、ETag 和条件请求；按第 8 节验证完整候选 Manifest。只有完整 verifier 通过后才能输出“数据契约通过”。

## 13. 后端交付清单

- [ ] 所有资源共用一个 `/manifest.json`，不存在 token-list 子 Manifest。
- [ ] `resources.tokenLists` 至少包含 BSC `56` 和 Solana `-1`，并支持后续新增 5 条链。
- [ ] `resources.tokenRankings` 按 chain id 分别引用 `<chainId>.<hash>.json`。
- [ ] `resources.banners` 引用所有链共用的一个 banner 列表 JSON。
- [ ] 所有代币头像和 Banner 图片均以实际字节的 64 位小写 SHA-256 命名，扩展名和 Content-Type 正确。
- [ ] JSON 中的图片地址均为本项目受控 Bucket/CDN 根路径；外部图片已校验并重新发布到受控存储。
- [ ] 图片内容变化时已上传新 hash 文件，旧 hash 图片没有被覆盖。
- [ ] BSC/EVM 地址与 Solana mint 已按链级规则校验和去重。
- [ ] 每条代币列表记录都包含 boolean `visible`；暂时隐藏使用 `false`，彻底下架才从完整快照移除。
- [ ] 每条链的榜单条目都存在于对应代币列表，并按数组顺序排序、地址无重复。
- [ ] 榜单条目的 address、logoUrl、symbol、status、description、visible 均已提供并通过校验。
- [ ] `visible=true` 的榜单项只引用同链代币列表中 `visible=true` 的记录。
- [ ] 榜单 description 使用 UTF-8 纯文本，换行与 Emoji 已通过生成、上传和重新读取验证。
- [ ] 可选 isInternal 为 boolean；Twitter、Telegram、QQ群和其他链接均为合法、无重复的数组。
- [ ] 每个 banner 都包含合法 `imageUrl` 和 boolean `visible`，可选 `linkUrl`、`expiresAt` 合法。
- [ ] Banner 图片实际尺寸不低于 `430 × 120 px`，宽高比符合 `43:12`，推荐使用 `1290 × 360 px`。
- [ ] 每次更新 banner 列表时均已清除过期项，发布脚本会拒绝包含过期项的数据。
- [ ] 所有内容对象的 SHA-256、文件名和主 Manifest entry 完全一致。
- [ ] 内容对象使用 `IfNoneMatch: "*"` 上传，且永不原地修改。
- [ ] 主 Manifest 使用 `IfMatch` 条件写入，只修改目标 entry。
- [ ] 写入或回滚前已对合并后的完整候选 Manifest 执行跨资源校验；发生并发冲突并重新合并后已再次校验。
- [ ] 每次代币数据、榜单数据、banner 数据或引用图片变化后，都已同步更新主 Manifest 的目标 entry、revision 和 updatedAt。
- [ ] 发布脚本支持 validate、dry-run、publish、verify 和局部 rollback。
- [ ] 上传后通过 `HeadObject` 与 `GetObject` 校验 metadata、字节和 hash。
- [ ] S3 Bucket 权限、加密、版本控制和 Object Metadata 已配置。
- [ ] 发布日志记录资源版本、hash、ETag、VersionId、时间和操作者。
- [ ] 测试环境只读验证和各资源局部回滚均已通过。
