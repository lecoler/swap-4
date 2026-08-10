# 后端静态文本 JSON 国际化 v2 迭代契约

更新时间：2026-08-10

状态：待后端实现。本文只定义后台语言目录、榜单与公告国际化数据、发布校验和
静态 JSON v2 输出；未在本文声明的 Manifest、内容寻址、缓存响应头、发布事务和
回滚规则继续遵守
[`static-json-data-backend-integration.md`](static-json-data-backend-integration.md)。

## 1. 目标与范围

本次只国际化后台管理员维护的两类纯文本：

- Token Ranking 每项的 `description`。
- Announcements 每项的 `content`。

本次不处理 Token List 名称、代币符号、榜单状态、时间、URL、Banner 图片内文字或
其他结构化字段。后台不提供机器翻译、语言互相复制或自动补全正文；管理员负责填写
和审核实际发布内容。

公开静态资源路径与 Manifest entry 保持不变：

```text
/data/token-ranking/<chainId>.<sha256>.json
/data/announcements/<sha256>.json
```

## 2. 语言标签与内置目录

语言标签统一采用 IETF BCP 47，并按 IANA Language Subtag Registry 校验，不使用
自定义国家码、下划线或自由文本作为 key。初始目录内置：

| `tag` | 管理端名称 | 原生名称 | 是否必填 |
| --- | --- | --- | --- |
| `en-US` | 英语（美国） | English | 是 |
| `zh-CN` | 简体中文 | 简体中文 | 否 |
| `zh-TW` | 繁体中文 | 繁體中文 | 否 |
| `ko-KR` | 韩语 | 한국어 | 否 |
| `ja-JP` | 日语 | 日本語 | 否 |

`en-US` 是固定默认语言和唯一必填语言，不允许停用。`ko-KR`、`ja-JP` 分别使用
语言码 `ko`、`ja`，不得发布 `kr-KR`、`jp-JP` 或带下划线的形式。

公开 payload 不把语言集合限制为上述五项。后续语言先登记到后台语言目录，完成
BCP 47 校验并启用后，即可作为国际化对象的 key，不需要再次升级榜单或公告 schema。
内容编辑接口只接受已启用的目录项，避免拼写错误形成不可消费的数据。

参考标准：

- [RFC 5646：Tags for Identifying Languages](https://www.rfc-editor.org/info/rfc5646/)
- [IANA Language Subtag Registry](https://www.iana.org/assignments/language-subtags-tags-extensions/language-subtags-tags-extensions.xhtml)

## 3. 语言目录管理接口

以下路径定义接口语义；如现有后台已有统一管理端前缀、鉴权和响应外壳，应沿用现有
规范，不另建平行体系。

### 3.1 查询语言目录

```http
GET /admin/i18n/locales
```

成功响应：

```json
{
  "schemaVersion": 1,
  "revision": 1,
  "defaultLocale": "en-US",
  "items": [
    {
      "tag": "en-US",
      "displayName": "英语（美国）",
      "nativeName": "English",
      "enabled": true,
      "required": true,
      "sortOrder": 10
    },
    {
      "tag": "ja-JP",
      "displayName": "日语",
      "nativeName": "日本語",
      "enabled": true,
      "required": false,
      "sortOrder": 50
    }
  ]
}
```

规则：

- `revision` 为递增正整数，用于语言目录并发更新。
- `defaultLocale` 固定为 `en-US`。
- `items` 按 `sortOrder`、`tag` 稳定排序。
- `required` 由服务端策略决定，管理端不得把其他语言改为发布必填项。

### 3.2 新增、启用或更新语言

```http
PUT /admin/i18n/locales/{languageTag}
Content-Type: application/json
```

请求：

```json
{
  "displayName": "法语（法国）",
  "nativeName": "Français",
  "enabled": true,
  "sortOrder": 60,
  "expectedRevision": 1
}
```

规则：

- `languageTag` 必须可规范化为有效 BCP 47 标签；服务端以规范形式持久化和返回。
- 拒绝私有用途标签、扩展标签、包含下划线的标签以及无法通过注册表验证的标签。
- `displayName`、`nativeName` trim 后分别为 1–80 字符。
- `sortOrder` 为 0–10000 的整数。
- `expectedRevision` 与当前目录 revision 不一致时返回 `409`，不得覆盖新版本。
- `en-US` 不允许停用或删除。
- 停用仍被内容草稿引用的语言时返回 `409`，先处理引用再停用，不静默丢弃翻译。
- 只有语言目录管理权限可以调用写接口，所有变更记录操作者、前后值和时间。

## 4. 后台内容字段

既有榜单和公告草稿、保存、校验及发布接口保持原路径，只替换对应正文 DTO：

```ts
type LocalizedText = Record<string, string>;

interface TokenRankingItemDraft {
  descriptionI18n: LocalizedText;
}

interface AnnouncementDraft {
  contentI18n: LocalizedText;
}
```

草稿保存允许暂时缺少 `en-US`，但必须保留明确的未完成状态。预发布校验、dry-run 和
正式发布必须包含有效 `en-US`。其他语言完全可选；未填写时不输出该 key，不得输出
`null`、空字符串或只包含空白的字符串。

现有旧正文可在后台内部迁移期保留，但不得自动当作英文，也不得由发布器自动翻译或
复制到 `en-US`。管理员完成英文内容后才允许该资源发布 v2。

## 5. Token Ranking v2 输出

```json
{
  "schemaVersion": 2,
  "defaultLocale": "en-US",
  "chainId": 56,
  "version": "2026-08-10.1",
  "updatedAt": "2026-08-10T08:00:00Z",
  "items": [
    {
      "address": "0x55d398326f99059fF775485246999027B3197955",
      "logoUrl": "/data/token-icons/56/<hash>.webp",
      "symbol": "USDT",
      "status": "launched",
      "descriptionI18n": {
        "en-US": "Required English description",
        "zh-CN": "可选的简体中文描述",
        "ko-KR": "선택적 한국어 설명"
      },
      "visible": true,
      "isInternal": false,
      "twitterUrls": [],
      "telegramUrls": [],
      "qqGroups": [],
      "otherUrls": []
    }
  ]
}
```

v2 item 不再输出旧 `description`。除正文变化外，其他字段及跨 Token List 引用校验
继续遵守原 Token Ranking 契约。

## 6. Announcements v2 输出

```json
{
  "schemaVersion": 2,
  "defaultLocale": "en-US",
  "version": "2026-08-10.1",
  "updatedAt": "2026-08-10T08:00:00Z",
  "announcements": [
    {
      "id": "1786348800000",
      "contentI18n": {
        "en-US": "Required English announcement",
        "zh-TW": "可選的繁體中文公告",
        "ja-JP": "任意の日本語のお知らせ"
      },
      "publishedAt": "2026/08/10 16:00"
    }
  ]
}
```

v2 item 不再输出旧 `content`。同一公告的所有语言共用一个 `id` 和 `publishedAt`。
按现有公告不可变规则，新增、修改或删除任一语言正文都视为新公告，必须生成新的
`id/publishedAt`、payload `version/hash/url` 和 Manifest revision。

## 7. 校验与错误

### 7.1 国际化对象

- `schemaVersion` 必须为 `2`，`defaultLocale` 必须严格等于 `en-US`。
- 国际化对象必须是普通 JSON object，至少包含 `en-US`。
- 每个 key 必须是语言目录中已启用的规范 BCP 47 标签，大小写必须与目录一致。
- 每个 value 必须是 UTF-8 纯文本，trim 后 1–4000 字符；允许 LF 换行与 Emoji，
  不允许 HTML。
- 可选语言缺失合法；如果 key 已存在，则其 value 必须完整通过校验。
- key 不得重复，序列化时按语言目录顺序稳定输出，确保相同业务数据产生稳定字节。

Token Ranking JSON 继续遵守 4 MiB 上限，Announcements JSON 继续遵守 512 KiB 上限。
语言数量不硬编码为五项，但受启用目录和最终 payload 字节上限约束。

### 7.2 稳定错误代码

| 错误代码 | 场景 |
| --- | --- |
| `I18N_DEFAULT_LOCALE_MISSING` | 缺少有效 `en-US` |
| `I18N_LOCALE_INVALID` | 标签格式或注册信息无效 |
| `I18N_LOCALE_NOT_ENABLED` | 使用了未启用的目录项 |
| `I18N_TEXT_EMPTY` | 已提供 key 的正文为空 |
| `I18N_TEXT_TOO_LONG` | 单语言正文超过 4000 字符 |
| `I18N_HTML_NOT_ALLOWED` | 正文包含禁止的 HTML |
| `I18N_PAYLOAD_TOO_LARGE` | 最终 JSON 超过资源字节上限 |

校验错误至少返回 `code`、精确字段 `path` 和可读 `message`。缺少可选语言不是错误。

## 8. 版本、发布和迁移

1. 先完成管理端语言目录、DTO、校验和发布工具的 v2 能力，但继续提供现有 v1
   payload。
2. 消费端完成 v1/v2 兼容发布后，管理员人工补齐每条内容的 `en-US`。
3. 逐链对 Token Ranking 执行 v2 dry-run 和发布；各链允许在迁移期间分别处于 v1
   或 v2。
4. Announcements 独立完成 v2 dry-run 和发布。
5. v2 JSON 不携带 `description` 或 `content` 兼容字段。旧消费端解析失败时由其现有
   last-known-good 或非关键功能降级处理，后端不得为此生成混合 schema。
6. 任意语言内容变化继续生成新内容对象并通过条件写入更新对应 Manifest entry；
   不修改其他资源 entry。
7. 回滚只能指向通过当前验证且消费端仍支持的历史 payload。迁移期至少保留一个
   可用 v1 和一个可用 v2 内容对象，全面切换后将可回滚基线更新为 v2。

## 9. 后端验收清单

- [ ] 初始语言目录包含 `en-US/zh-CN/zh-TW/ko-KR/ja-JP`，只有 `en-US` 必填。
- [ ] 无效标签、未启用标签、空正文、超长正文和缺失英文均被正确拒绝。
- [ ] 草稿允许不完整，dry-run 和正式发布阻止缺少英文的内容。
- [ ] 后台没有机器翻译、正文复制或自动补全行为。
- [ ] Ranking v2 只输出 `descriptionI18n`，Announcement v2 只输出 `contentI18n`。
- [ ] 仅包含 `en-US` 的 v2 payload 可以正常发布。
- [ ] 新增一个有效目录语言不需要修改 Ranking/Announcement schema。
- [ ] v2 hash、不可变 URL、Manifest 条件合并、verify 和局部回滚继续通过。
- [ ] 任一公告语言变化都会生成新公告 ID，列表仍按 ID 倒序且不超过 30 条。
- [ ] 语言目录和内容发布操作均有权限校验、并发保护和审计记录。
