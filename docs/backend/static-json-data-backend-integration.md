# MuskSwap 静态 JSON 数据发布契约

更新时间：2026-07-22

状态：基础数据契约 v1 已由后端实现并验证通过，前端 schema、Manifest client、SHA-256 校验和 last-known-good 缓存已实现。公告资源属于待实施增量，单独见 [`announcements-static-json-backend-plan.md`](announcements-static-json-backend-plan.md)。

本文是已实现基础静态数据契约的事实源，只保留前后端必须共同遵守的协议，不内嵌容易漂移的发布脚本；发布工具应在后端仓库实现并测试。公告增量完成并合入本文前，以 [`announcements-static-json-backend-plan.md`](announcements-static-json-backend-plan.md) 为公告部分的补充规范，其他资源仍以本文为准。

## 1. 文件结构

```text
/manifest.json
/data/token-list/<chainId>.<sha256>.json
/data/token-ranking/<chainId>.<sha256>.json
/data/banners/<sha256>.json
/data/token-icons/<chainId>/<sha256>.<ext>
/data/banner-images/<sha256>.<ext>
```

- BSC 使用 `chainId=56`，Solana 使用 `chainId=-1`。
- JSON 与图片都使用最终响应字节的小写 SHA-256 命名。
- 内容对象不可原地覆盖；只有 `/manifest.json` 使用稳定路径。
- JSON 使用 UTF-8、无 BOM，时间使用 `YYYY-MM-DDTHH:mm:ssZ`。
- URL 必须是站点根相对路径，不使用外部图片、query 参数或 `..`。

## 2. 主 Manifest

```json
{
  "schemaVersion": 1,
  "revision": "2026-07-21.1",
  "updatedAt": "2026-07-21T08:00:00Z",
  "resources": {
    "tokenLists": {
      "56": {
        "version": "2026-07-21.1",
        "hash": "<64 lowercase hex>",
        "url": "/data/token-list/56.<hash>.json"
      },
      "-1": {
        "version": "2026-07-21.1",
        "hash": "<64 lowercase hex>",
        "url": "/data/token-list/-1.<hash>.json"
      }
    },
    "tokenRankings": {
      "56": {
        "version": "2026-07-21.1",
        "hash": "<64 lowercase hex>",
        "url": "/data/token-ranking/56.<hash>.json"
      },
      "-1": {
        "version": "2026-07-21.1",
        "hash": "<64 lowercase hex>",
        "url": "/data/token-ranking/-1.<hash>.json"
      }
    },
    "banners": {
      "version": "2026-07-21.1",
      "hash": "<64 lowercase hex>",
      "url": "/data/banners/<hash>.json"
    }
  }
}
```

字段规则：

- 顶层只允许 `schemaVersion`、`revision`、`updatedAt`、`resources`。
- `schemaVersion` 固定为数字 `1`。
- `revision` 与 entry `version` 为 1–40 字符非空字符串。
- entry 只允许 `version`、`hash`、`url`；URL 中的 chain id 与 hash 必须和 key/字段一致。
- `resources.tokenLists`、`resources.tokenRankings`、`resources.banners` 必须同时存在。
- 联调环境至少提供 BSC `56` 和 Solana `-1` 的 token list 与 ranking；后续 EVM 链使用十进制正整数 key 扩展。
- Manifest 原始响应不超过 128 KiB。

## 3. Token List

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-07-21.1",
  "updatedAt": "2026-07-21T08:00:00Z",
  "tokens": [
    {
      "address": "0x55d398326f99059fF775485246999027B3197955",
      "symbol": "USDT",
      "name": "Tether USD",
      "decimals": 18,
      "logoUrl": "/data/token-icons/56/<hash>.webp",
      "visible": true
    }
  ]
}
```

| 字段 | 规则 |
| --- | --- |
| `chainId` | 必须等于 Manifest key 与文件名 chain id |
| `version` | 必须等于对应 Manifest entry version |
| `tokens` | 数组，最多 5000 项；顺序不表示榜单顺序 |
| `address` | EVM 为非零 20-byte 地址，大小写不敏感去重；Solana 为可解码的 32-byte Base58 mint，区分大小写 |
| `symbol` | trim 后 1–24 字符 |
| `name` | 可选，trim 后 1–80 字符 |
| `decimals` | EVM 0–36；Solana 0–255 |
| `logoUrl` | 可选，必须是同链 `/data/token-icons/<chainId>/<hash>.<ext>` |
| `visible` | 必填 boolean；临时隐藏用 `false`，彻底下架才从完整快照移除 |

不允许价格、余额、路由、风险、内盘类型、排序权重或业务临时字段。原生币不以零地址 token 记录写入列表；前端从链配置提供原生币。

前端 parser 为已有数据兼容允许 token icon 的 SVG 后缀，但新发布素材仍只允许 `png/jpg/jpeg/webp/avif` 栅格图片；不要新增 SVG 发布依赖。

## 4. Token Ranking

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-07-21.1",
  "updatedAt": "2026-07-21T08:00:00Z",
  "items": [
    {
      "address": "0x55d398326f99059fF775485246999027B3197955",
      "logoUrl": "/data/token-icons/56/<hash>.webp",
      "symbol": "USDT",
      "status": "launched",
      "description": "UTF-8 plain text",
      "visible": true,
      "isInternal": false,
      "twitterUrls": ["https://x.com/example"],
      "telegramUrls": ["https://t.me/example"],
      "qqGroups": ["123456789"],
      "otherUrls": ["https://example.com"]
    }
  ]
}
```

| 字段 | 规则 |
| --- | --- |
| `items` | 数组，最多 1000 项；数组顺序就是展示顺序；地址不得重复 |
| `address` | 使用与同链 token list 相同的地址规则 |
| `logoUrl` | 必填，使用同链内容寻址 token icon |
| `symbol` | trim 后 1–24 字符 |
| `status` | `pending_launch`、`launched` 或 `presale` |
| `description` | UTF-8 纯文本，trim 后 1–4000 字符；允许换行与 Emoji，不允许 HTML |
| `visible` | 必填 boolean |
| `isInternal` | 可选 boolean |
| `twitterUrls` | 可选，最多 10 个不重复 HTTPS 链接；host 仅 x.com/twitter.com 及其 www 形式 |
| `telegramUrls` | 可选，最多 10 个不重复 HTTPS 链接；host 仅 t.me/telegram.me 及其 www 形式 |
| `qqGroups` | 可选，最多 10 个不重复十进制字符串，不得以 JSON number 传输 |
| `otherUrls` | 可选，最多 10 个不重复 HTTPS 链接，不允许 URL 用户名/密码 |

后端发布校验还必须确保 ranking 地址存在于同链 token list；`visible=true` 的 ranking 不得引用 `visible=false` 的 token。前端 parser 会独立校验单个 payload，但不会替代发布端跨资源一致性校验。

## 5. Banners

```json
{
  "schemaVersion": 1,
  "version": "2026-07-21.1",
  "updatedAt": "2026-07-21T08:00:00Z",
  "banners": [
    {
      "imageUrl": "/data/banner-images/<hash>.webp",
      "visible": true,
      "linkUrl": "/swap",
      "expiresAt": "2026-08-01T00:00:00Z"
    }
  ]
}
```

- `banners` 最多 100 项，数组顺序就是轮播顺序。
- `imageUrl` 必须是内容寻址的 `png/jpg/jpeg/webp/avif` 图片。
- `visible` 必填 boolean。
- `linkUrl` 可省略；允许安全站内根路径或不含用户名/密码的 HTTPS URL。
- `expiresAt` 可省略；存在时发布前必须删除已经到期的条目，不能只依赖前端隐藏。
- 图片宽高比固定 `43:12`，不得低于 `430 × 120 px`，推荐 `1290 × 360 px`。

## 6. 内容寻址与响应头

SHA-256 以对象实际响应的原始字节计算，不以解析后 JSON、压缩前文件或源图片计算。任一字节变化都生成新 key；相同字节复用相同对象。

| 对象 | Content-Type | Cache-Control |
| --- | --- | --- |
| `/manifest.json` | `application/json; charset=utf-8` | `public, max-age=60, must-revalidate` |
| `/data/**/*.json` | `application/json; charset=utf-8` | `public, max-age=31536000, immutable` |
| 内容寻址图片 | 与真实格式一致的 `image/*` | `public, max-age=31536000, immutable` |

额外要求：

- Manifest 与内容请求各自应在 8 秒内响应；前端会在失败时使用 last-known-good 并限次重试。
- 跨域读取只开放实际站点来源及 `GET/HEAD`。
- 图片 URL 必须位于本项目受控 Bucket/CDN。外部图片先下载、验证真实媒体格式/大小，再按最终字节重新发布。
- CDN/网关建议增加 `X-Content-Type-Options: nosniff`。

## 7. 发布事务

每次发布遵循同一顺序：

1. 读取并校验业务源数据；清理过期 banner。
2. 计算图片最终字节 hash，以 `If-None-Match: *` 上传，不覆盖旧对象。
3. 写入最终图片路径，序列化 UTF-8 JSON，计算 hash 并以相同条件上传内容 JSON。
4. 重新下载图片/JSON，核对字节 hash、大小、Content-Type 与 Cache-Control。
5. 读取当前 `/manifest.json`、ETag 与 VersionId。
6. 只替换本次目标 entry，保留其他资源；生成新的唯一 revision/updatedAt。
7. 对合并后的完整候选 Manifest 执行 schema、跨资源可见性和引用链校验。
8. 用当前 ETag 执行 `If-Match` 条件写入；首次创建才使用 `If-None-Match: *`。
9. 从真实访问入口重新读取 Manifest、受影响 JSON 和所有引用图片并复核。

内容对象已存在时，只有其字节、hash 和 metadata 全部相同才视为幂等成功。Manifest 条件写入返回 `409/412` 时，必须重新读取、合并、全量校验后重试，不得无条件覆盖。

图片或 JSON 已上传但 Manifest 未更新，只是不可达的候选对象，本次发布仍算失败。

## 8. 回滚

禁止直接把完整 `/manifest.json` 恢复为旧 VersionId，否则会意外回退其他链或资源。

正确回滚：

1. 验证目标历史 JSON 与全部引用图片仍存在且符合当前契约。
2. 读取当前 Manifest/ETag，只把目标 entry 替换为历史 version/hash/url。
3. 生成新的 revision/updatedAt，对完整候选快照重新校验。
4. 使用 `If-Match` 条件写入并验证真实访问链路。

历史内容若已包含过期 banner、隐藏关系冲突或不符合当前 schema，禁止回滚。

## 9. Bucket 与权限

- Bucket 建议保持私有，通过 CDN、网关或受控读取策略提供对象。
- 开启 Block Public Access、默认服务端加密和 Bucket Versioning。
- 发布身份只授予目标前缀所需的 `GetObject/PutObject/ListBucket`。
- 不自动过期任何仍被测试或生产 Manifest 引用的内容对象；至少保留当前版本和上一版本。
- 只对稳定路径 `/manifest.json` 做短缓存刷新或精确失效；内容寻址对象无需失效。

## 10. 发布工具最低能力

后端仓库中的发布工具至少支持：

```text
validate <resource>
publish <resource> --environment <env> --dry-run
publish <resource> --environment <env>
verify --environment <env>
rollback <resource> --environment <env> --version <version>
```

`<resource>` 至少覆盖 `token-list:<chainId>`、`token-ranking:<chainId>` 与 `banners`。工具需要记录资源版本/hash、Manifest ETag/VersionId、操作者和时间，并在 verify 中下载每张图片检查实际 hash、媒体格式、尺寸和响应头。

前端契约事实源：

- `src/shared/static-data/types.ts`
- `src/shared/static-data/schema.ts`
- `src/shared/static-data/client.ts`
- `tests/fixtures/static-data/`

后端实现不得复制一份与这些文件长期脱离的 schema。协议字段发生变化时，必须先升级 `schemaVersion` 或维持向后兼容，再同步两端测试与本文。

## 11. 交付检查表

- [ ] `/manifest.json` 同时提供 tokenLists、tokenRankings 与 banners。
- [ ] 联调环境包含 `56` 和 `-1` 的 token list/ranking。
- [ ] JSON 字段、数量、地址、URL、时间和额外字段限制全部通过。
- [ ] ranking 与 token list 的地址、visible 关系一致。
- [ ] banner 已清理过期项，图片比例与最小尺寸正确。
- [ ] 所有图片/JSON 使用真实字节 SHA-256，旧 hash 对象未被覆盖。
- [ ] 响应 Content-Type、Cache-Control、CORS 和字节上限正确。
- [ ] 发布使用内容对象先行、Manifest 条件合并的事务顺序。
- [ ] 并发冲突后重新读取并全量校验，没有无条件覆盖。
- [ ] verify 从真实访问入口复核完整引用链和图片实际字节。
- [ ] 局部回滚、Bucket Versioning、审计日志和最小权限配置已验证。
