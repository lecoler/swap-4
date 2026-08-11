# 后端静态文本 JSON 国际化 v2 接口与数据契约

更新时间：2026-08-11

状态：待后端实现。本文只定义本次增量涉及的管理接口字段、数据格式、校验规则、
静态 JSON v2 输出和兼容要求；不规定后端内部架构、存储方式、代码组织或实现步骤。

## 1. 目标与范围

本次只国际化后台管理员维护的两类纯文本：

- Token Ranking 每项的 `description`。
- Announcements 每项的 `content`。

本次不处理 Token List 名称、代币符号、榜单状态、时间、URL、Banner 图片内文字或
其他结构化字段。后台不提供机器翻译、语言互相复制或自动补全正文；管理员负责填写
和审核实际发布内容。

## 2. 既有静态发布约束摘要

本次不改变公开路径：

```text
/manifest.json
/data/token-ranking/<chainId>.<sha256>.json
/data/announcements/<sha256>.json
```

- Token Ranking 按 chain ID 发布；Announcements 是与链、钱包、账户无关的全局
  单份快照。
- JSON 使用 UTF-8、无 BOM 和 LF 换行；`updatedAt` 使用 UTC
  `YYYY-MM-DDTHH:mm:ssZ`。
- 内容对象文件名中的小写 SHA-256 必须按最终响应原始字节计算；内容对象不可原地
  覆盖，任一字节变化都发布到新 URL。
- `/manifest.json` 是唯一稳定路径。对应资源 entry 继续只包含 `version/hash/url`；
  Ranking 更新只替换目标链 entry，公告更新只替换 announcements entry。
- 内容 JSON 响应使用 `application/json; charset=utf-8` 和
  `public, max-age=31536000, immutable`；Manifest 使用
  `public, max-age=60, must-revalidate`。Manifest 与内容请求分别在 8 秒内响应。
- payload `version` 必须等于对应 Manifest entry `version`，entry 的 URL、文件名和
  `hash` 必须指向同一份最终响应字节。
- Token Ranking JSON 不超过 4 MiB；Announcements JSON 不超过 512 KiB，最多
  30 条并按 13 位 Unix 毫秒字符串 `id` 从大到小排列。
- 发布或回滚后只能改变目标资源 entry，其他链和其他资源 entry 必须保持不变；每次
  Manifest 变更必须生成新的 `revision/updatedAt`。

## 3. 本地语言对照表

本次不新增语言目录接口。本节内嵌的完整映射是本期支持语言的事实源，管理端的语言
选择项及接口校验均以该映射为准，不请求外部语言服务。

对照表顶层直接使用 `tag: 原生名称`，不增加其他字段。完整内容如下：

```json
{
  "en-US": "English",
  "ar-SA": "العربية",
  "bn-BD": "বাংলা",
  "de-DE": "Deutsch",
  "el-GR": "Ελληνικά",
  "es-ES": "Español",
  "fi-FI": "Suomi",
  "fil-PH": "Filipino",
  "fr-FR": "Français",
  "hi-IN": "हिंदी",
  "hu-HU": "Magyar",
  "id-ID": "Bahasa Indonesia",
  "ja-JP": "日本語",
  "ko-KR": "한국어",
  "nl-NL": "Nederlands",
  "pl-PL": "Polski",
  "pt-BR": "Português (Brasil)",
  "pt-PT": "Português",
  "ro-RO": "Română",
  "ru-RU": "Русский",
  "sv-SE": "Svenska",
  "ta-IN": "தமிழ்",
  "uk-UA": "Українська",
  "vi-VN": "Tiếng Việt",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文"
}
```

- key 是 IETF BCP 47 语言标签，value 是该语言的原生名称。
- 本期固定支持上述 26 个语言标签；实际支持范围以本节映射为准。
- `en-US` 必须存在，是唯一必填正文和默认回退语言；其他语言正文均可选。
- 内容编辑和接口校验只接受对照表中存在的 tag。

后台内容表单按需添加语言输入框：

- 新建内容时只显示必填的 `en-US` 英文输入框，不一次性生成全部语言输入框。
- 提供“添加语言”按钮；管理员从语言对照表中选择一个 tag 后，只新增该语言的一个
  内容输入框。
- 语言选择列表排除 `en-US` 和已经添加的 tag，避免重复添加。
- `en-US` 输入框不可删除；可选语言输入框允许删除，删除后保存时不输出对应 key。
- 编辑已有内容时，只显示 `en-US` 和该内容已经保存的语言输入框。其他语言仍由
  “添加语言”按钮按需加入。
- 接口数据只包含已添加且正文非空的语言项，不自动翻译、复制或补全其他语言。

语言标签参考 [RFC 5646](https://www.rfc-editor.org/info/rfc5646/) 和
[IANA Language Subtag Registry](https://www.iana.org/assignments/language-subtags-tags-extensions/language-subtags-tags-extensions.xhtml)。

## 4. 管理接口字段

既有榜单和公告管理接口的路径、HTTP Method、鉴权方式及外层响应结构保持不变，正文
字段按下表升级：

| 资源 | v1 字段 | v2 字段 | v2 类型 |
| --- | --- | --- | --- |
| Token Ranking item | `description` | `descriptionI18n` | `LocalizedText` |
| Announcement item | `content` | `contentI18n` | `LocalizedText` |

`LocalizedText` 定义如下：

```ts
type LocalizedText = Record<string, string>;

interface TokenRankingItemDraft {
  descriptionI18n: LocalizedText;
}

interface AnnouncementDraft {
  contentI18n: LocalizedText;
}
```

请求示例：

```json
{
  "descriptionI18n": {
    "en-US": "Required English description",
    "zh-CN": "可选的简体中文描述"
  }
}
```

- 保存草稿时 `LocalizedText` 允许是空 object，也允许暂时缺少 `en-US`。
- 未填写的语言不得出现在 object 中；value 不接受 `null`、空字符串或仅含空白的字符串。
- 管理接口响应使用相同字段和数据结构，不返回未填写的语言 key。
- 预发布校验、dry-run 和正式发布必须包含有效 `en-US`，其他语言均可选。
- v2 请求、响应及静态 JSON 不使用旧 `description/content` 字段，也不输出新旧混合结构。
- 旧内容必须由管理员补充 `en-US` 后才能发布为 v2；旧正文不得自动复制为英文。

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

v2 item 不再输出旧 `description`。`items` 最多 1000 项，数组顺序就是展示顺序，
同链地址不得重复；地址必须使用对应链的合法形式，`logoUrl` 必须指向同链内容寻址
图片，`symbol` trim 后为 1–24 字符，`status` 只能是 `pending_launch/launched/presale`，
`visible` 必须是 boolean。榜单地址必须存在于同链 Token List，且可见榜单项不得引用
隐藏 Token；社交与其他 URL 继续只接受其字段约定的 HTTPS 地址。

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
`id` 必须严格匹配 `^\d{13}$` 且列表内唯一；`publishedAt` 使用北京时间
`YYYY/MM/DD HH:mm`，并与 `id` 对应的 Unix 毫秒时间一致。
按现有公告不可变规则，新增、修改或删除任一语言正文都视为新公告，必须生成新的
`id/publishedAt`、payload `version/hash/url` 和 Manifest revision。编辑已有公告时，
当前快照中的新 item 替换旧 item；除非管理员明确执行“新增公告”，否则不同时保留
修改前后的两条公告。

## 7. 校验与错误

### 7.1 静态 payload

- `schemaVersion` 必须为 `2`，`defaultLocale` 必须严格等于 `en-US`。
- Token Ranking JSON 不超过 4 MiB。
- Announcements JSON 不超过 512 KiB，最多 30 条并按 `id` 从大到小排列。

### 7.2 `LocalizedText`

- 必须是 JSON object，不接受 array、string、number、boolean 或 `null`。
- 已发布的静态 JSON 至少包含有效 `en-US`；草稿允许使用空 object 或缺少 `en-US`。
- 每个 key 必须存在于本地语言对照表，大小写必须与对照表完全一致。
- 每个 value 必须是 UTF-8 纯文本，trim 后 1–4000 字符；允许 LF 换行与 Emoji，
  不允许 HTML。
- 可选语言缺失合法；如果 key 已存在，则其 value 必须完整通过校验。
- key 不得重复；不得输出未填写语言的 key。

### 7.3 稳定错误代码

| 错误代码 | 场景 |
| --- | --- |
| `I18N_OBJECT_INVALID` | 国际化字段不是 JSON object |
| `I18N_DEFAULT_LOCALE_MISSING` | 缺少有效 `en-US` |
| `I18N_LOCALE_INVALID` | key 不是有效 BCP 47 标签 |
| `I18N_LOCALE_NOT_LISTED` | key 格式有效，但不在第 3 节语言对照表中 |
| `I18N_TEXT_TYPE_INVALID` | value 不是 string |
| `I18N_TEXT_EMPTY` | 已提供 key 的正文为空 |
| `I18N_TEXT_TOO_LONG` | 单语言正文超过 4000 字符 |
| `I18N_HTML_NOT_ALLOWED` | 正文包含禁止的 HTML |
| `I18N_PAYLOAD_TOO_LARGE` | 最终 JSON 超过资源字节上限 |

HTTP 状态码和外层错误结构沿用既有管理接口规范。国际化校验错误至少包含以下数据：

```json
{
  "code": "I18N_DEFAULT_LOCALE_MISSING",
  "path": "descriptionI18n.en-US",
  "message": "en-US is required before publishing"
}
```

缺少可选语言不是错误。

## 8. 版本与兼容要求

- Token Ranking 各链与 Announcements 可以分别处于 v1 或 v2，以各自 payload 的
  `schemaVersion` 为准。
- 首次发布 v2 前，使用方必须已经支持本契约中的 v2 数据格式。
- v2 JSON 只使用 `descriptionI18n/contentI18n`，不得携带旧字段或新旧混合结构。
- 任一国际化正文变化必须生成新的 payload `version/hash/url` 和 Manifest revision，
  且只能更新对应资源 entry。
- 回滚目标必须是使用方仍支持且通过当前数据校验的完整 v1 或 v2 payload。

## 9. 后端验收清单

- [ ] 第 3 节包含完整的 26 项 `tag: 原生名称` 映射，且只有 `en-US` 正文必填。
- [ ] 既有管理接口路径、Method、鉴权和外层响应结构未改变。
- [ ] Ranking 与 Announcement 管理接口分别使用 `descriptionI18n/contentI18n`。
- [ ] 新建内容默认只显示英文输入框，其他语言通过“添加语言”按钮逐项添加。
- [ ] 编辑内容只显示英文和已有语言，不会一次性生成全部语言输入框。
- [ ] 已添加语言不会重复出现，英文不可删除，可选语言删除后不再输出对应 key。
- [ ] 非 object、无效标签、未登记标签、非字符串、空正文、超长正文和缺失英文均按
      本文错误码返回。
- [ ] 草稿允许不完整，dry-run 和正式发布阻止缺少英文的内容。
- [ ] 后台没有机器翻译、正文复制或自动补全行为。
- [ ] Ranking v2 只输出 `descriptionI18n`，Announcement v2 只输出 `contentI18n`。
- [ ] 仅包含 `en-US` 的 v2 payload 可以正常发布。
- [ ] 任一公告语言变化都会生成新公告 ID 并替换旧 item，列表仍按 ID 倒序且不超过
      30 条。
- [ ] v2 内容对象、响应头、大小、Manifest entry 和局部回滚符合本文要求。
