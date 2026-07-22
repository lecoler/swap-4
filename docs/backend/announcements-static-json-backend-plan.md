# MuskSwap 公告静态 JSON 后端开发对接计划

更新时间：2026-07-22

状态：待后端实现与联调。现有 Manifest、Token List、Token Ranking、Banner、内容寻址、条件发布和回滚能力已经实现并验证通过；本计划只定义公告资源的后端增量，不包含前端组件、缓存或交互实现。

## 1. 目标与范围

在现有静态 JSON 发布体系中新增全局公告资源：

```text
/manifest.json
/data/announcements/<sha256>.json
```

公告与链、钱包、账户无关，全站共用一份完整快照。本文件是可单独交付和执行的完整公告增量规范，不依赖其他仓库文档；公告涉及的内容寻址、响应头、条件写入、审计、验证和局部回滚要求均在下文定义。

本轮不增加公告图片、附件、多语言、HTML、Markdown、链级拆分、定时上下架或用户阅读状态接口。

所有公告发布必须遵守以下通用规则：

- JSON 使用 UTF-8、无 BOM；内容寻址使用的“最终响应字节”统一指 HTTP `Content-Encoding`（如 gzip/br）压缩前的 JSON 实体字节，也就是对象存储中不可变 JSON 对象的完整字节。
- SHA-256 使用 64 位小写十六进制，并且只对上述最终 JSON 实体字节计算；JSON 解析结果、序列化前对象、源文件或 HTTP 传输压缩后的 wire bytes 都不能替代该实体字节参与 hash。通过真实入口验证时，应对客户端完成 `Content-Encoding` 解码后得到的响应实体字节计算 hash，并确认它与对象存储中的字节一致。
- `/manifest.json` 是唯一允许原路径覆盖的稳定对象；所有 `/data/**/<hash>.json` 内容对象不可原地覆盖。
- 内容对象 URL 使用站点根相对路径，不允许外部域名、query、fragment、反斜杠、用户名/密码或 `..` 路径段。
- Manifest 与各 payload 顶层时间统一使用 UTC `YYYY-MM-DDTHH:mm:ssZ`；公告 item 的 `publishedAt` 是下文单独定义的展示字段。
- 内容对象必须先上传并验证，最后才能通过条件写入切换 Manifest；Manifest 未切换成功时，候选对象不可对外视为正式发布。

## 2. 当前 JSON 资源状态

下表列出当前已实现的静态 JSON 资源和本轮公告增量，便于后端在只有本文件的情况下确认修改边界。

| JSON 资源 | 当前路径 | 核心顶层字段 | 范围 | 状态 |
| --- | --- | --- | --- | --- |
| 主 Manifest | `/manifest.json` | `schemaVersion/revision/updatedAt/resources` | 全局 | ✅ 已实现并验证 |
| Token List | `/data/token-list/<chainId>.<sha256>.json` | `schemaVersion/chainId/version/updatedAt/tokens` | BSC `56`、Solana `-1` | ✅ 已实现并验证 |
| Token Ranking | `/data/token-ranking/<chainId>.<sha256>.json` | `schemaVersion/chainId/version/updatedAt/items` | BSC `56`、Solana `-1` | ✅ 已实现并验证 |
| Banners | `/data/banners/<sha256>.json` | `schemaVersion/version/updatedAt/banners` | 全局 | ✅ 已实现并验证 |
| Announcements | `/data/announcements/<sha256>.json` | `schemaVersion/version/updatedAt/announcements` | 全局 | ⏳ 本轮待实现与联调 |

当前还存在内容寻址图片路径 `/data/token-icons/<chainId>/<sha256>.<ext>` 与 `/data/banner-images/<sha256>.<ext>`，本轮不得修改其生成、引用、缓存或清理逻辑。

当前已实现 Manifest 的 `resources` 包含 `tokenLists`、`tokenRankings` 和 `banners`；本轮只增加 `announcements`，不得修改现有三类 entry 或其 payload。现有 Manifest 约束如下：

- 顶层只允许 `schemaVersion`、`revision`、`updatedAt`、`resources`。
- 当前 `schemaVersion` 为数字 `1`；首次启用公告时按第3节原子升级为数字 `2`。
- `revision` 与每个 entry 的 `version` 为 1–40 字符非空字符串。
- 每个资源 entry 只允许 `version`、`hash`、`url`，路径中的 chainId/hash 必须和 key 及字段一致。
- `tokenLists`、`tokenRankings`、`banners` 必须始终存在；BSC 使用 chainId `56`，Solana 使用 chainId `-1`。
- Manifest 最终原始响应不得超过 128 KiB。

## 3. Manifest 扩展

公告首次正式发布时，Manifest 的 `schemaVersion` 升级为 `2`，`resources` 新增以下 entry：

```json
{
  "version": "2026-07-22.1",
  "hash": "<64 lowercase hex>",
  "url": "/data/announcements/<hash>.json"
}
```

以上代码块只是 `resources.announcements` 的 entry 结构，不是可直接发布的完整 Manifest。任何候选 Manifest 都必须完整保留当前 `tokenLists`、`tokenRankings` 和 `banners`，禁止用空对象、示例值或旧快照替换现有资源。

规则：

- `resources.announcements` 只允许 `version`、`hash`、`url`。
- `url` 必须严格匹配 `/data/announcements/<hash>.json`，路径中的 hash 必须等于 `hash` 字段。
- 首次启用前，生产 Manifest 保持 `schemaVersion=1` 且不含 announcements；首次启用时，在同一次 `If-Match` 条件写入中原子完成 `schemaVersion=2`、新增 announcements entry、生成新 revision 和 updatedAt，禁止发布 `schemaVersion=2` 但缺少 announcements 或 `schemaVersion=1` 但已经包含 announcements 的中间状态。
- 首次启用后，生产 Manifest 必须保持 `schemaVersion=2` 并携带 announcements；合法空公告通过 entry 指向 `announcements: []` 的内容对象表达，不能通过删除 entry 表达。
- 发布公告只能替换 `announcements` entry，必须保留同时读取到的 token list、ranking 和 banners 当前值。
- Manifest `schemaVersion=2` 与公告 payload `schemaVersion=1` 分别描述两个独立 JSON 结构，不要求相等；后端不得根据 Manifest schemaVersion 生成两套公告 payload。
- Manifest 和公告 payload 顶层 `updatedAt` 使用 `YYYY-MM-DDTHH:mm:ssZ` UTC 格式；只有公告 item 的 `publishedAt` 使用北京时间展示格式。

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

### 4.1 顶层版本与时间

- 当前公告 payload `schemaVersion` 固定为数字 `1`；它与 Manifest schemaVersion 独立。
- `version` 为 1–40 字符非空字符串，推荐使用 `YYYY-MM-DD.<sequence>`；每个正式发布的新公告 payload hash 必须分配一个环境内唯一 version，同一个 version 永远不能映射到两个不同 hash。
- 公告“业务快照”仅由完成规范化、去重、排序和裁剪后的 `announcements` 数组决定，不包含顶层 `version` 和 `updatedAt`。发布前必须先比较业务快照，不能通过包含候选 `version` 或 `updatedAt` 的完整 payload 字节判断内容是否变化。
- 业务快照与当前正式 payload 相同时，幂等重发必须直接复用当前 version/hash/url 和完整 payload，不得重新生成 `version`、`updatedAt` 或 hash；回滚则复用目标历史 payload 的 version/hash/url。
- payload `updatedAt` 表示该内容快照首次生成时间，使用 UTC RFC3339 秒级格式；回滚时历史 payload 不变，只更新 Manifest 的 revision/updatedAt。
- 每次成功改变 Manifest 指向的正式发布或回滚都必须生成环境内唯一的新 Manifest revision；无变化的幂等发布不写 Manifest，也不生成新 revision。

### 4.2 `id`

- 必须是 JSON string，严格匹配 `^\d{13}$`。
- 表示 Unix 毫秒时间戳；不得使用 JSON number。
- ID 的签发序列必须在同一环境内全局单调递增；公告 payload 数组则按 ID 严格递减排列，两者不得混为同一个排序要求。
- 发布系统必须在公告业务源或审计存储中持久化“已签发最大 ID”水位和 `id → 规范化正文摘要` 映射；水位和映射包含已经从 30 条快照移除或因回滚而暂时不可见的历史公告，不能只从当前 Manifest 指向的 JSON 推导。
- 公告源的新增/编辑操作必须先规范化正文：正文实际变化时使用 `max(Date.now(), 已签发最大 ID + 1)` 原子生成并持久化新 ID、publishedAt、正文摘要和水位；规范化正文未变化时保留原 ID。publish、dry-run 和 verify 命令只消费已经带 ID 的公告源，不负责临时生成 ID。
- 修改既有公告内容时必须生成新 ID；若属于修订，使用新条目替换旧条目，避免时间线同时出现修订前后的重复内容。
- 同一个历史 ID 永远不能对应两个不同的规范化正文摘要；相同内容重复发布和 dry-run 都不得修改 ID 水位、摘要映射或公告源。

### 4.3 `publishedAt`

- 必须严格使用 `YYYY/MM/DD HH:mm`，年月日时分全部补零。
- 时区固定为 `Asia/Shanghai`。
- 必须是有效日历时间，并与同一条 `id` 对应时间精确到分钟一致。
- 发布工具必须从 `id` 派生该字段，禁止由操作者重复手填两个可能冲突的时间值；这是顶层 UTC 时间规则的唯一公告 item 特例。

### 4.4 `content`

- UTF-8 纯文本；完成换行规范化与首尾空白清理后，按 Unicode code point 计数为 1–4000 个，不按 UTF-8 字节、UTF-16 code unit 或用户感知 grapheme 计数。
- 允许 `\n` 换行、空行和 Emoji；对外序列化前统一把 CRLF/CR 规范化为 LF。
- 不提供 HTML 或 Markdown 语义；`<b>`、URL 等内容只属于普通文本。
- 不得包含非法 Unicode 或未配对 surrogate。
- 首尾空白清理必须与 ECMAScript `String.prototype.trim()` 定义的 WhiteSpace + LineTerminator 集合一致并有跨语言测试覆盖；内部换行、空行和 Emoji 原样保留。

## 5. 排序、保留和字节预算

- `announcements` 最多 30 条。
- 数组必须按 13 位 `id` 从大到小排列；固定长度字符串排序结果等同时间顺序。
- `announcements: []` 是合法快照，仍必须生成正常的 version/hash/url 并通过 Manifest entry 发布；它与 Manifest 缺少 announcements 表示不同状态。
- 发布前先去重和排序，再取最新最多 30 条；若序列化后的完整 payload 仍超过 256 KiB，继续从数组末尾逐条删除最旧公告并重新序列化，直到同时满足数量和字节上限，不得截断单条 content。
- 公告 JSON 原始响应字节不得超过 256 KiB。
- “删除旧条目”只表示不再写入最新快照；对象存储中的历史内容寻址 JSON 至少继续保留当前版和上一版，以支持回滚。

## 6. 内容修改与 Hash 更新

新增、修改或重复发布公告时必须完整执行：

1. 读取已经由公告源新增/编辑操作分配好 ID 和 publishedAt 的业务源，以及环境内已签发 ID 水位与正文摘要映射；publish 和 dry-run 不生成或修改 ID。
2. 规范化换行和首尾空白，校验 Unicode、时间、精确字段集合、ID 水位及 `id → 规范化正文摘要` 不可变关系；正文变化但仍沿用旧 ID 时拒绝发布。
3. 按 ID 严格倒序并去重，先取最新最多 30 条，得到待裁剪数组。
4. 从最新环境状态推导一个候选 `version` 和秒级 UTC `updatedAt`，但 dry-run 不持久化或占用 version；用候选顶层字段和待裁剪数组构造完整 payload，复用后端当前已实现静态 JSON serializer 的固定字段顺序、缩进/分隔符、换行和尾换行策略，以 UTF-8、无 BOM 生成确定性字节。若超过 256 KiB，则从数组末尾逐条删除最旧项并重新构造、序列化，直到满足限制。
5. 将完成裁剪后的 `announcements` 数组作为业务快照，与当前 Manifest 指向的正式 payload 中的业务快照比较。已有 announcements entry 时必须先下载并验证当前 payload，再进行比较；两者相同时直接复用当前完整 payload 及 version/hash/url，结束为幂等成功，不得因为候选 `version` 或 `updatedAt` 不同而制造新版本。首次启用时不存在可复用的正式 payload，业务快照（包括空数组）一律按新快照继续发布。
6. 业务快照不同时，正式发布必须基于最新环境状态原子取得环境内唯一的新 version 并冻结本次 `updatedAt`；若并发导致第 4 步候选 version 失效或最终 version 长度变化，必须使用最终 version 重新执行完整 payload 构造、256 KiB 裁剪与序列化。随后对最终 JSON 实体字节计算小写 SHA-256，并生成新 URL。version 是 payload 的组成部分，因此禁止先计算最终 hash、再把 version 写入 payload。
7. 以 `If-None-Match: *` 上传新 `/data/announcements/<hash>.json`，不得覆盖旧 hash 对象；对象已存在或条件写入返回 `412` 时，必须重新下载并确认 JSON 实体字节、hash、Content-Type 与 Cache-Control 全部一致后才可作为幂等成功，否则发布失败。
8. 重新下载对象，对客户端完成 `Content-Encoding` 解码后的 JSON 实体字节核对 hash 和大小，并核对 Content-Type 与 Cache-Control。
9. 读取最新 Manifest、ETag 与 VersionId，生成完整候选 Manifest；首次启用时原子升级 schemaVersion 并增加 entry，后续只替换 announcements entry，同时保留所有其他当前资源。
10. 候选 entry 已与当前 Manifest 完全相同时直接作为幂等成功，不写 Manifest、不生成新 revision；否则生成新 revision/updatedAt 并以 `If-Match` 条件写入。
11. 从真实访问入口重新验证 Manifest 与公告 JSON；只有验证通过才完成本次发布记录。

即使只修改一个标点或 Emoji，也必须生成新 ID、新 payload version、新内容 JSON hash 和新 URL，并更新 Manifest；没有任何规范化内容变化的重复发布不得制造新 ID、version、hash 或未读公告。

## 7. 响应与存储要求

| 对象 | Content-Type | Cache-Control |
| --- | --- | --- |
| `/manifest.json` | `application/json; charset=utf-8` | `public, max-age=60, must-revalidate` |
| `/data/announcements/<hash>.json` | `application/json; charset=utf-8` | `public, max-age=31536000, immutable` |

额外要求：

- Manifest 与公告 JSON 必须分别在 8 秒内响应，不能让 Manifest 请求耗时占用公告内容的响应预算。
- CORS 只开放实际部署站点来源和 `GET/HEAD`，不使用无约束的通配写权限。
- CDN/网关必须返回 `X-Content-Type-Options: nosniff`。
- CDN/网关可以使用 gzip/br 做 HTTP 传输压缩，但不得改变解码后的 JSON 实体字节；hash、URL 和 256 KiB 上限始终基于 `Content-Encoding` 压缩前的 JSON 实体字节。
- Bucket 保持私有，通过 CDN、网关或受控读取策略对外服务，并启用 Block Public Access、默认服务端加密和 Bucket Versioning。
- 发布身份只授予读取当前 Manifest、条件写入 Manifest、读取/写入 `/data/announcements/` 及必要 List 操作的最小权限，不授予删除其他资源的权限。
- 不自动过期任何仍被测试或生产 Manifest 引用的公告对象；至少保留当前版本和上一版本。
- 只对稳定路径 `/manifest.json` 做短缓存刷新或精确失效；内容寻址公告 JSON 不执行 CDN 失效。
- 审计日志保存环境、version/hash、Manifest revision、ETag/VersionId、操作者、数量和时间，不保存完整公告正文。

## 8. 发布工具增量

现有发布工具新增：

```text
validate announcements --environment <env>
publish announcements --environment <env> --dry-run
publish announcements --environment <env>
verify --environment <env>
rollback announcements --environment <env> --version <version>
```

`validate announcements` 至少检查：

- 顶层和 item 精确字段集合。
- ID 格式、唯一性、已签发水位、`id → 规范化正文摘要` 不可变关系与 payload 严格倒序排列。
- `publishedAt` 格式、真实日期、北京时间及其与 ID 的一致性。
- content 的规范化形式、Unicode code point 数、换行规范和合法 Unicode。
- 对候选 payload 检查最多 30 条、整体最多 256 KiB；原始业务源允许超过 30 条，不能在排序和裁剪前仅因原始条目数或原始总体积超限而失败。
- schemaVersion、version 格式与 version/hash 历史唯一映射。

命令职责必须分离：

- `validate announcements --environment <env>` 校验本地业务源或候选 payload，并读取指定环境的 ID 水位、正文摘要和 version/hash 审计映射；不要求已有远程 Manifest entry，也不执行网络写入。校验业务源时，先检查每条源数据的精确字段、ID、时间、正文和历史映射，再按正式发布相同规则去重、排序、裁剪并构造候选 payload，最后只对候选 payload 执行严格倒序、最多 30 条和 256 KiB 检查；直接校验候选 payload 时则执行全部 payload 约束。
- `publish announcements --dry-run` 生成规范化候选 payload、数量、字节数、候选 version/hash/url 和完整 Manifest diff，但不上传对象、不写 Manifest、不修改 ID 水位、正文摘要映射、version 序列或公告源；若之后发生并发发布，正式发布必须基于最新状态重新计算候选 version 与 Manifest diff。
- `publish announcements` 执行内容对象上传、远端复核和 Manifest 条件合并；内容无变化时报告幂等成功。
- `verify --environment` 从真实入口下载 Manifest 和公告 JSON，校验 payload version 与 entry version、URL/hash/最终响应字节、响应头、数量和排序。

发布日志至少记录环境、公告 version/hash、Manifest revision、ETag/VersionId、最新公告 ID、公告数量、操作者和时间，但不得记录完整公告正文。合法空数组的最新公告 ID 记录为 `null`，不能伪造占位 ID。

## 9. 并发发布与回滚

- 上传公告 JSON 后，读取最新 Manifest、ETag 与 VersionId，只合并 announcements entry。
- 使用 `If-Match` 更新；`409/412` 后重新读取、合并并执行完整验证，禁止无条件覆盖。
- 公告 JSON 已上传但 Manifest 更新失败时，本次发布失败；未被 Manifest 引用的对象只是候选对象。
- 回滚只替换 announcements entry，并生成新的 Manifest revision/updatedAt；不得恢复整份旧 Manifest。
- 回滚前验证历史公告 JSON 仍存在、hash 正确、数量与字段符合本契约。
- 回滚复用目标历史 payload 的原 version/hash/url，但 Manifest revision 必须是新值；`schemaVersion` 保持 `2` 且 announcements entry 不得删除。
- 回滚不得降低或删除环境内“已签发最大 ID”水位；回滚后的下一条新公告 ID 必须仍大于所有曾经签发的历史 ID。
- `rollback announcements --version` 中的 version 必须通过发布审计唯一定位一个历史 hash/url；不存在或映射不唯一时拒绝回滚。

## 10. 后端交付与验收清单

- [ ] Manifest schemaVersion 更新为 2，并可条件合并 announcements entry。
- [ ] 首次启用原子完成 `schemaVersion=2` 与 announcements entry，既有资源完整保留且不存在中间状态。
- [ ] 公告 payload 严格只有三个 item 字段。
- [ ] ID 只接受 13 位 Unix 毫秒时间戳字符串，签发全局递增、payload 严格递减，回滚/裁剪不降低水位。
- [ ] `publishedAt` 由 ID 按北京时间生成并严格一致。
- [ ] content 按统一规范化与 Unicode code point 口径支持换行、空行和 Emoji，保持纯文本语义。
- [ ] 合法空数组、严格倒序、最多 30 条和最多 256 KiB 均有测试覆盖；原始业务源允许超过 30 条，候选 payload 超出数量或字节预算时只从末尾删除最旧项。
- [ ] 内容修改会生成新 ID、version、JSON hash、URL 和 Manifest revision；相同内容重复发布及 dry-run 保持幂等且不修改状态。
- [ ] 业务快照不受候选 `version/updatedAt` 影响，并在正式占用新 version 前完成幂等判断；version 在最终序列化和 hash 前确定，不存在 version/hash 循环依赖。
- [ ] JSON、响应头、CORS、hash 与不可变缓存从真实入口验证通过；启用 gzip/br 时 hash 仍按解码后的 JSON 实体字节校验。
- [ ] 并发冲突不会覆盖其他资源 entry。
- [ ] version 与 hash 一一映射，validate、dry-run、正式发布、verify 和局部回滚职责分离并通过测试。
- [ ] 已向联调方提供测试环境 Manifest URL、一个包含换行与 Emoji 的非空样本及一个合法空数组样本。
