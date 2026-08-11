# 后端静态文本 JSON 国际化 v2 迭代契约

更新时间：2026-08-11

状态：待后端实现。本文完整定义本次需要遵守的静态发布约束、本地语言对照表、
榜单与公告国际化数据、发布校验和静态 JSON v2 输出，不依赖其他交付文档。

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
- 发布顺序固定为：校验源数据、序列化并计算 hash、上传不可变内容对象、重新下载
  核对字节/hash/响应头、读取当前 Manifest 与 ETag、只合并目标 entry、使用
  `If-Match` 条件写入、从真实访问入口复核。
- Manifest 条件写入冲突时重新读取、合并和校验，禁止无条件覆盖。回滚也只替换目标
  entry，并生成新的 Manifest revision，不恢复整份旧 Manifest。

## 3. 本地语言对照表

本次不新增语言目录接口。后端将本节对照表作为版本化的本地只读配置，由现有后台
管理和发布工具直接读取；运行时不请求外部语言服务。本节内嵌的完整映射是本期语言
集合的事实源，不依赖其他语言对照表文件。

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
- 内容编辑和发布校验只接受对照表中存在的 tag；语言选择列表按 JSON 中的顺序展示。
- 后端本地配置缺失、顶层不是 object、key/value 不是非空字符串或缺少 `en-US` 时，
  可以保存草稿，但必须阻止预发布校验、dry-run 和正式发布。
- 新增语言时，按 BCP 47 核对 tag 后同时更新本节映射与后端本地配置，不修改接口，
  也不升级 Ranking/Announcements schema。
- 移除语言前必须先清理所有草稿中的对应 key，避免静默丢弃正文。

后台内容表单按需添加语言输入框：

- 新建内容时只显示必填的 `en-US` 英文输入框，不一次性生成全部语言输入框。
- 提供“添加语言”按钮；管理员从语言对照表中选择一个 tag 后，只新增该语言的一个
  内容输入框。
- 语言选择列表排除 `en-US` 和已经添加的 tag，避免重复添加。
- `en-US` 输入框不可删除；可选语言输入框允许删除，删除后保存时不输出对应 key。
- 编辑已有内容时，只显示 `en-US` 和该内容已经保存的语言输入框。其他语言仍由
  “添加语言”按钮按需加入。
- 发布数据只包含已添加且正文非空的语言项，不自动翻译、复制或补全其他语言。

语言标签参考 [RFC 5646](https://www.rfc-editor.org/info/rfc5646/) 和
[IANA Language Subtag Registry](https://www.iana.org/assignments/language-subtags-tags-extensions/language-subtags-tags-extensions.xhtml)。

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
`id/publishedAt`、payload `version/hash/url` 和 Manifest revision。

## 7. 校验与错误

### 7.1 国际化对象

- `schemaVersion` 必须为 `2`，`defaultLocale` 必须严格等于 `en-US`。
- 国际化对象必须是普通 JSON object，至少包含 `en-US`。
- 每个 key 必须存在于本地语言对照表，大小写必须与对照表完全一致。
- 每个 value 必须是 UTF-8 纯文本，trim 后 1–4000 字符；允许 LF 换行与 Emoji，
  不允许 HTML。
- 可选语言缺失合法；如果 key 已存在，则其 value 必须完整通过校验。
- key 不得重复，序列化时按本地对照表顺序稳定输出，确保相同业务数据产生稳定字节。

Token Ranking JSON 继续遵守 4 MiB 上限，Announcements JSON 继续遵守 512 KiB 上限。
语言数量不硬编码，但受本地对照表和最终 payload 字节上限约束。

### 7.2 稳定错误代码

| 错误代码 | 场景 |
| --- | --- |
| `I18N_DEFAULT_LOCALE_MISSING` | 缺少有效 `en-US` |
| `I18N_LOCALE_INVALID` | 标签格式或注册信息无效 |
| `I18N_LOCALE_NOT_LISTED` | 使用了本地对照表中不存在的标签 |
| `I18N_TEXT_EMPTY` | 已提供 key 的正文为空 |
| `I18N_TEXT_TOO_LONG` | 单语言正文超过 4000 字符 |
| `I18N_HTML_NOT_ALLOWED` | 正文包含禁止的 HTML |
| `I18N_PAYLOAD_TOO_LARGE` | 最终 JSON 超过资源字节上限 |

校验错误至少返回 `code`、精确字段 `path` 和可读 `message`。缺少可选语言不是错误。

## 8. 版本、发布和迁移

1. 先把第 3 节语言对照表作为只读配置纳入后端版本控制，并完成本地读取、DTO、校验
   和发布工具的 v2 能力；此时继续提供现有 v1 payload。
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

- [ ] 本地对照表是包含 26 项的 `tag: 原生名称` 映射，且只有 `en-US` 正文必填。
- [ ] 对照表缺失或损坏会阻止发布，不会发起外部语言目录请求。
- [ ] 新建内容默认只显示英文输入框，其他语言通过“添加语言”按钮逐项添加。
- [ ] 编辑内容只显示英文和已有语言，不会一次性生成全部语言输入框。
- [ ] 已添加语言不会重复出现，英文不可删除，可选语言删除后不再输出对应 key。
- [ ] 无效标签、未登记标签、空正文、超长正文和缺失英文均被正确拒绝。
- [ ] 草稿允许不完整，dry-run 和正式发布阻止缺少英文的内容。
- [ ] 后台没有机器翻译、正文复制或自动补全行为。
- [ ] Ranking v2 只输出 `descriptionI18n`，Announcement v2 只输出 `contentI18n`。
- [ ] 仅包含 `en-US` 的 v2 payload 可以正常发布。
- [ ] 新增一个有效对照表语言不需要修改 Ranking/Announcement schema。
- [ ] v2 hash、不可变 URL、Manifest 条件合并、verify 和局部回滚继续通过。
- [ ] 任一公告语言变化都会生成新公告 ID，列表仍按 ID 倒序且不超过 30 条。
- [ ] 内容发布继续使用现有权限校验、Manifest 并发保护和审计记录。
