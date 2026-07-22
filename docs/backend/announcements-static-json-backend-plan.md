# MuskSwap 公告静态 JSON 后端开发对接计划

更新时间：2026-07-22

状态：待后端实现与联调。现有 Manifest、Token List、Token Ranking、Banner、内容寻址、条件发布和回滚能力已经实现并验证通过；本计划只定义公告资源的后端增量，不包含前端组件、缓存或交互实现。

## 1. 目标与范围

在现有静态 JSON 发布体系中新增全局公告资源：

```text
/manifest.json
/data/announcements/<sha256>.json
```

公告与链、钱包、账户无关，全站共用一份完整快照。发布继续遵守 [`static-json-data-backend-integration.md`](static-json-data-backend-integration.md) 已定义的内容寻址、响应头、条件写入、审计、验证和局部回滚规则。

本轮不增加公告图片、附件、多语言、HTML、Markdown、链级拆分、定时上下架或用户阅读状态接口。

## 2. 当前 JSON 资源状态

下表只列当前静态 JSON 资源；token icon、Banner 图片等内容寻址图片继续沿用基础契约，不在本计划重复展开。

| JSON 资源 | 当前路径 | 核心顶层字段 | 范围 | 状态 |
| --- | --- | --- | --- | --- |
| 主 Manifest | `/manifest.json` | `schemaVersion/revision/updatedAt/resources` | 全局 | ✅ 已实现并验证 |
| Token List | `/data/token-list/<chainId>.<sha256>.json` | `schemaVersion/chainId/version/updatedAt/tokens` | BSC `56`、Solana `-1` | ✅ 已实现并验证 |
| Token Ranking | `/data/token-ranking/<chainId>.<sha256>.json` | `schemaVersion/chainId/version/updatedAt/items` | BSC `56`、Solana `-1` | ✅ 已实现并验证 |
| Banners | `/data/banners/<sha256>.json` | `schemaVersion/version/updatedAt/banners` | 全局 | ✅ 已实现并验证 |
| Announcements | `/data/announcements/<sha256>.json` | `schemaVersion/version/updatedAt/announcements` | 全局 | ⏳ 本轮待实现与联调 |

当前已实现 Manifest 的 `resources` 包含 `tokenLists`、`tokenRankings` 和 `banners`；本轮只在这套已验证结构上增加 `announcements`，不得重写或回退现有资源契约。现有四类 JSON 的完整字段规则继续以 [`static-json-data-backend-integration.md`](static-json-data-backend-integration.md) 为准。

## 3. Manifest 扩展

Manifest 的 `schemaVersion` 升级为 `2`，`resources` 新增 `announcements`：

```json
{
  "schemaVersion": 2,
  "revision": "2026-07-22.2",
  "updatedAt": "2026-07-22T02:30:00Z",
  "resources": {
    "tokenLists": {},
    "tokenRankings": {},
    "banners": {
      "version": "2026-07-21.1",
      "hash": "<64 lowercase hex>",
      "url": "/data/banners/<hash>.json"
    },
    "announcements": {
      "version": "2026-07-22.1",
      "hash": "<64 lowercase hex>",
      "url": "/data/announcements/<hash>.json"
    }
  }
}
```

规则：

- `resources.announcements` 只允许 `version`、`hash`、`url`。
- `url` 必须严格匹配 `/data/announcements/<hash>.json`，路径中的 hash 必须等于 `hash` 字段。
- 公告能力正式发布后，生产 Manifest 必须携带 `announcements`；正式发布前可暂不写入该 entry。
- 发布公告只能替换 `announcements` entry，必须保留同时读取到的 token list、ranking 和 banners 当前值。
- `schemaVersion` 是契约元数据；后端不得根据它生成两套公告结构。

## 4. 公告 JSON 契约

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

顶层只允许 `schemaVersion`、`version`、`updatedAt`、`announcements`。每个公告只允许 `id`、`content`、`publishedAt`，不允许携带标题、级别、链接、HTML、样式、可见性或其他临时字段。

### 4.1 `id`

- 必须是 JSON string，严格匹配 `^\d{13}$`。
- 表示 Unix 毫秒时间戳；不得使用 JSON number。
- 同一快照内必须唯一，并按数值语义单调递增。
- 生成新 ID 时使用 `max(Date.now(), 当前历史最大 ID + 1)`，避免同毫秒发布冲突或服务器时钟短暂回退。
- 修改既有公告内容时必须生成新 ID；若属于修订，使用新条目替换旧条目，避免时间线同时出现修订前后的重复内容。

### 4.2 `publishedAt`

- 必须严格使用 `YYYY/MM/DD HH:mm`，年月日时分全部补零。
- 时区固定为 `Asia/Shanghai`。
- 必须是有效日历时间，并与同一条 `id` 对应时间精确到分钟一致。
- 发布工具必须从 `id` 派生该字段，禁止由操作者重复手填两个可能冲突的时间值。

### 4.3 `content`

- UTF-8 纯文本，trim 后 1–4000 字符。
- 允许 `\n` 换行、空行和 Emoji；对外序列化前统一把 CRLF/CR 规范化为 LF。
- 不提供 HTML 或 Markdown 语义；`<b>`、URL 等内容只属于普通文本。
- 不得包含非法 Unicode 或未配对 surrogate。
- 只清理首尾空白，内部换行、空行和 Emoji 原样保留。

## 5. 排序、保留和字节预算

- `announcements` 最多 30 条。
- 数组必须按 13 位 `id` 从大到小排列；固定长度字符串排序结果等同时间顺序。
- 发布前先去重和排序，再只保留最新 30 条；超过上限的旧条目从新快照中删除。
- 公告 JSON 原始响应字节不得超过 256 KiB。
- “删除旧条目”只表示不再写入最新快照；对象存储中的历史内容寻址 JSON 至少继续保留当前版和上一版，以支持回滚。

## 6. 内容修改与 Hash 更新

新增或修改任何公告时必须完整执行：

1. 生成新的单调递增 13 位 `id`。
2. 从该 ID 生成北京时间 `publishedAt`。
3. 新增公告，或用新条目替换被修订的旧公告。
4. 规范化换行、排序、截断为最新 30 条并执行完整 schema 校验。
5. 使用固定 UTF-8、无 BOM 的确定性序列化生成最终 JSON 字节。
6. 对最终响应原始字节重新计算小写 SHA-256。
7. 以 `If-None-Match: *` 上传 `/data/announcements/<new-hash>.json`，不得覆盖旧 hash 对象。
8. 重新下载对象，核对字节 hash、大小、Content-Type 与 Cache-Control。
9. 条件合并更新 Manifest 的 announcements entry、revision 和 updatedAt。
10. 从真实访问入口重新验证 Manifest 与公告 JSON。

即使只修改一个标点或 Emoji，也必须生成新 ID、新内容 JSON hash 和新 URL，并更新 Manifest。

## 7. 响应与存储要求

| 对象 | Content-Type | Cache-Control |
| --- | --- | --- |
| `/manifest.json` | `application/json; charset=utf-8` | `public, max-age=60, must-revalidate` |
| `/data/announcements/<hash>.json` | `application/json; charset=utf-8` | `public, max-age=31536000, immutable` |

公告 JSON 继续使用现有 CORS、`X-Content-Type-Options: nosniff`、私有 Bucket、CDN、默认加密、Versioning、最小发布权限和审计日志要求。

## 8. 发布工具增量

现有发布工具新增：

```text
validate announcements
publish announcements --environment <env> --dry-run
publish announcements --environment <env>
verify --environment <env>
rollback announcements --environment <env> --version <version>
```

`validate announcements` 至少检查：

- 顶层和 item 精确字段集合。
- ID 格式、唯一性、单调性与倒序排列。
- `publishedAt` 格式、真实日期、北京时间及其与 ID 的一致性。
- content 字符数、换行规范和合法 Unicode。
- 最多 30 条、整体最多 256 KiB。
- payload version 与 Manifest entry version 一致。
- URL/hash/最终响应字节一致。

发布日志至少记录环境、公告 version/hash、Manifest revision、ETag/VersionId、最新公告 ID、公告数量、操作者和时间，但不得记录完整公告正文。

## 9. 并发发布与回滚

- 上传公告 JSON 后，读取最新 Manifest、ETag 与 VersionId，只合并 announcements entry。
- 使用 `If-Match` 更新；`409/412` 后重新读取、合并并执行完整验证，禁止无条件覆盖。
- 公告 JSON 已上传但 Manifest 更新失败时，本次发布失败；未被 Manifest 引用的对象只是候选对象。
- 回滚只替换 announcements entry，并生成新的 Manifest revision/updatedAt；不得恢复整份旧 Manifest。
- 回滚前验证历史公告 JSON 仍存在、hash 正确、数量与字段符合本契约。

## 10. 后端交付与验收清单

- [ ] Manifest schemaVersion 更新为 2，并可条件合并 announcements entry。
- [ ] 公告 payload 严格只有三个 item 字段。
- [ ] ID 只接受 13 位 Unix 毫秒时间戳字符串且单调唯一。
- [ ] `publishedAt` 由 ID 按北京时间生成并严格一致。
- [ ] content 支持换行、空行和 Emoji，保持纯文本语义。
- [ ] 发布结果严格倒序、最多 30 条、最多 256 KiB。
- [ ] 内容修改会生成新 ID、新 JSON hash、新 URL 和新 Manifest revision。
- [ ] JSON、响应头、CORS、hash 与不可变缓存从真实入口验证通过。
- [ ] 并发冲突不会覆盖其他资源 entry。
- [ ] dry-run、正式发布、verify 和局部回滚均通过测试。
- [ ] 已向联调方提供测试环境 Manifest URL、一个包含换行与 Emoji 的非空样本及一个合法空数组样本。
