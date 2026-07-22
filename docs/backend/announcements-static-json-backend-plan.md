# MuskSwap 公告静态 JSON 后端对接计划

更新时间：2026-07-22

状态：已由后端实现并完成线上联调；当前公告 payload 为合法空列表。

本文档只定义公告静态 JSON 的资源入口、字段结构和数据规则。公告由管理员全权维护；其他实现细节沿用现有 Banners 或由后端自行决定，不在本文约束范围内。

## 1. 对接目标

在现有静态 JSON 体系中新增一份全局公告数据：

```text
/manifest.json
/data/announcements/<sha256>.json
```

公告与链、钱包和账户无关，全站共用同一份公告列表。本计划不包含公告图片、附件、多语言、HTML、Markdown、定时上下架、用户阅读记录或其他前端交互能力。

## 2. 当前静态 JSON 状态

| JSON 资源 | 路径 | 状态 |
| --- | --- | --- |
| Manifest | `/manifest.json` | ✅ 已实现并验证 |
| Token List | `/data/token-list/<chainId>.<sha256>.json` | ✅ 已实现并验证 |
| Token Ranking | `/data/token-ranking/<chainId>.<sha256>.json` | ✅ 已实现并验证 |
| Banners | `/data/banners/<sha256>.json` | ✅ 已实现并验证 |
| Announcements | `/data/announcements/<sha256>.json` | ✅ 已实现并验证 |

本轮只新增 `announcements`，不修改现有 Token List、Token Ranking、Banners 及其图片资源。

## 3. Manifest 增量

公告启用后，Manifest 的 `schemaVersion` 升级为数字 `2`，并在 `resources` 中增加 `announcements`：

```json
{
  "version": "2026-07-22.1",
  "hash": "<64 lowercase hex>",
  "url": "/data/announcements/<hash>.json"
}
```

以上只是 `resources.announcements` 的 entry，不是完整 Manifest。

字段规则：

- `version`：公告数据版本，规则可沿用现有 Banners。
- `hash`：公告 JSON 的 SHA-256，小写 64 位十六进制字符串。
- `url`：必须为 `/data/announcements/<hash>.json`，路径中的 hash 与 `hash` 字段一致。
- Manifest 必须继续保留已有的 `tokenLists`、`tokenRankings` 和 `banners`。
- 公告列表为空时仍保留 `resources.announcements`，由其指向包含 `announcements: []` 的 JSON，不通过删除 entry 表达空公告。

### 3.1 完整 Manifest 示例

以下 hash 和版本号仅用于说明结构。示例中的 hash 都是合法的 64 位小写十六进制字符串，URL 中的 hash 与对应 `hash` 字段完全一致。

#### 示例一：公告启用前

公告启用前沿用当前 `schemaVersion=1` 的结构，不包含 `resources.announcements`：

```json
{
  "schemaVersion": 1,
  "revision": "2026-07-21.1",
  "updatedAt": "2026-07-21T08:00:00Z",
  "resources": {
    "tokenLists": {
      "56": {
        "version": "2026-07-21.1",
        "hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "url": "/data/token-list/56.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json"
      },
      "-1": {
        "version": "2026-07-21.1",
        "hash": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "url": "/data/token-list/-1.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.json"
      }
    },
    "tokenRankings": {
      "56": {
        "version": "2026-07-21.1",
        "hash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "url": "/data/token-ranking/56.cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.json"
      },
      "-1": {
        "version": "2026-07-21.1",
        "hash": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        "url": "/data/token-ranking/-1.dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd.json"
      }
    },
    "banners": {
      "version": "2026-07-21.1",
      "hash": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      "url": "/data/banners/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.json"
    }
  }
}
```

#### 示例二：首次启用公告

首次启用时升级为 `schemaVersion=2`，保留原有资源并新增 `resources.announcements`：

```json
{
  "schemaVersion": 2,
  "revision": "2026-07-22.1",
  "updatedAt": "2026-07-22T02:30:00Z",
  "resources": {
    "tokenLists": {
      "56": {
        "version": "2026-07-21.1",
        "hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "url": "/data/token-list/56.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json"
      },
      "-1": {
        "version": "2026-07-21.1",
        "hash": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "url": "/data/token-list/-1.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.json"
      }
    },
    "tokenRankings": {
      "56": {
        "version": "2026-07-21.1",
        "hash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "url": "/data/token-ranking/56.cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.json"
      },
      "-1": {
        "version": "2026-07-21.1",
        "hash": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        "url": "/data/token-ranking/-1.dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd.json"
      }
    },
    "banners": {
      "version": "2026-07-21.1",
      "hash": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      "url": "/data/banners/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.json"
    },
    "announcements": {
      "version": "2026-07-22.1",
      "hash": "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
      "url": "/data/announcements/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff.json"
    }
  }
}
```

#### 示例三：清空公告后

清空公告时，Manifest 保持 `schemaVersion=2` 和 `resources.announcements`。现有资源 entry 原样保留，仅更新 Manifest 的 `revision/updatedAt` 和 `resources.announcements`；本例的 announcements entry 指向一份包含 `announcements: []` 的新公告 JSON：

```json
{
  "schemaVersion": 2,
  "revision": "2026-07-22.2",
  "updatedAt": "2026-07-22T06:00:00Z",
  "resources": {
    "tokenLists": {
      "56": {
        "version": "2026-07-21.1",
        "hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "url": "/data/token-list/56.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json"
      },
      "-1": {
        "version": "2026-07-21.1",
        "hash": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "url": "/data/token-list/-1.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.json"
      }
    },
    "tokenRankings": {
      "56": {
        "version": "2026-07-21.1",
        "hash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "url": "/data/token-ranking/56.cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.json"
      },
      "-1": {
        "version": "2026-07-21.1",
        "hash": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        "url": "/data/token-ranking/-1.dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd.json"
      }
    },
    "banners": {
      "version": "2026-07-21.1",
      "hash": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      "url": "/data/banners/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.json"
    },
    "announcements": {
      "version": "2026-07-22.2",
      "hash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "url": "/data/announcements/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.json"
    }
  }
}
```

三个示例表达的关键点：

- 启用公告前：`schemaVersion=1`，没有 `resources.announcements`。
- 首次启用公告：升级为 `schemaVersion=2` 并新增 `resources.announcements`，不能删除或覆盖其他资源。
- 后续更新公告：继续使用 `schemaVersion=2`，只替换 announcements entry。
- 清空公告：发布包含 `announcements: []` 的新公告 JSON，并继续保留 announcements entry。

## 4. 公告 JSON 结构

```json
{
  "schemaVersion": 1,
  "version": "2026-07-22.1",
  "updatedAt": "2026-07-22T02:30:00Z",
  "announcements": [
    {
      "id": "1784687400000",
      "content": "📢 BSC RouteFi 服务维护\n\n维护期间部分交易可能暂时无法提交，请稍后重试。\n感谢您的理解与支持 🙏",
      "publishedAt": "2026/07/22 10:30"
    }
  ]
}
```

### 4.1 顶层字段

| 字段 | 类型 | 规则 |
| --- | --- | --- |
| `schemaVersion` | number | 当前固定为 `1`；与 Manifest 的 `schemaVersion` 相互独立 |
| `version` | string | 公告数据版本，可沿用现有 Banners 的版本格式 |
| `updatedAt` | string | 本次公告 JSON 更新时间，UTC `YYYY-MM-DDTHH:mm:ssZ` |
| `announcements` | array | 公告列表，允许空数组，最多 30 条 |

### 4.2 公告字段

每条公告只包含以下三个字段：

| 字段 | 类型 | 规则 |
| --- | --- | --- |
| `id` | string | 13 位 Unix 毫秒时间戳，严格匹配 `^\d{13}$`，在公告列表中唯一 |
| `content` | string | UTF-8 纯文本，支持换行、空行和 Emoji，不解析 HTML、Markdown 或自动链接 |
| `publishedAt` | string | 北京时间，格式固定为 `YYYY/MM/DD HH:mm`，并与 `id` 对应的时间一致 |

示例中的 `id=1784687400000` 对应北京时间 `2026/07/22 10:30`。

## 5. 数据维护规则

- `announcements` 按 `id` 从大到小排列，最新公告位于第一条。
- 公告最多保留 30 条；超过后删除列表末尾最旧的数据。
- `announcements: []` 是合法数据。
- 管理员新增公告时生成新的 13 位毫秒时间戳 ID，并据此生成 `publishedAt`。
- 管理员修改公告正文时视为一条新公告，必须生成新 `id` 和新的 `publishedAt`，不能沿用旧 ID。
- 公告内容发生变化后，应生成新的公告 JSON `version`、hash 和 URL，并更新 Manifest 的 `resources.announcements` 及 Manifest 自身的 `revision/updatedAt`。
- JSON 使用 UTF-8、无 BOM；换行统一使用 LF（`\n`）。
- 内容寻址、缓存响应头和发布方式直接沿用现有 Banners 的实现即可。

## 6. 联调验收

- [ ] Manifest `schemaVersion` 为 `2`，并包含 `resources.announcements`。
- [ ] 公告 JSON 顶层字段和公告字段与本文结构一致。
- [ ] `id` 为唯一的 13 位毫秒时间戳字符串。
- [ ] `publishedAt` 格式正确，并与 `id` 对应的北京时间一致。
- [ ] `content` 可正确返回换行、空行和 Emoji，保持纯文本语义。
- [ ] 公告按 ID 倒序，最多 30 条，空数组可以正常返回。
- [ ] 修改公告后，公告 ID、JSON hash、URL 和 Manifest 指向同步更新。
