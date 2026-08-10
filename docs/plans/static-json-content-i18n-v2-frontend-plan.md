# 静态文本 JSON 国际化 v2 前端接入计划

更新时间：2026-08-10

状态：后端 v2 数据契约已确认，前端尚未修改类型、解析器、语言包、组件或测试。

契约来源：

- [`../backend/static-json-content-i18n-v2.md`](../backend/static-json-content-i18n-v2.md)
- [`../backend/static-json-data-backend-integration.md`](../backend/static-json-data-backend-integration.md)

## 1. 接入目标

前端同时读取旧 v1 和新 v2 Token Ranking、Announcements JSON；v2 使用字段级
国际化对象，只按当前界面语言精确取值，缺失时回退 `en-US`。语言切换不得重新请求
静态 JSON，不改变 Manifest、缓存 key、last-known-good 或公告已读状态。

本计划只覆盖新 JSON 接入、韩语/日语语言选择及旧字段兼容清理，不修改后台管理、
静态数据发布工具或其他业务 JSON。

## 2. 前端消费契约

### 2.1 v1 兼容输入

```ts
interface TokenRankingItemV1 {
  description: string;
}

interface AnnouncementV1 {
  content: string;
}
```

### 2.2 v2 输入

```ts
type StaticLocalizedText = Record<string, string>;

interface TokenRankingPayloadV2 {
  schemaVersion: 2;
  defaultLocale: 'en-US';
  items: Array<{
    descriptionI18n: StaticLocalizedText;
  }>;
}

interface AnnouncementsPayloadV2 {
  schemaVersion: 2;
  defaultLocale: 'en-US';
  announcements: Array<{
    contentI18n: StaticLocalizedText;
  }>;
}
```

v2 不读取也不要求 `description`、`content`。解析器必须按 `schemaVersion` 使用两套
严格字段集合，不能把正文同时存在或任意混合字段的 payload 当作合法 v2。

v2 的每个国际化对象必须包含非空 `en-US`；可选语言不存在合法，已存在的 value 必须
是 trim 后 1–4000 字符的字符串。其他语言 key 作为后续可扩展数据保留，不把静态 JSON
map 类型硬编码成五个 key。

## 3. 语言范围与回退

应用界面语言由现有三项扩展为：

```ts
type Locale = 'zh-CN' | 'zh-TW' | 'en-US' | 'ko-KR' | 'ja-JP';
```

同时补齐韩语、日语的 app、EVM、Solana、Liquidity 以及延迟语言模块，语言选择器增加
“한국어”和“日本語”。五种语言继续走现有动态 locale loader，不把新增语言包带入其他
语言的首屏静态闭包。

正文解析统一通过一个 shared 纯函数：

```ts
resolveStaticLocalizedText(value, locale)
```

规则严格为：

1. 当前 locale 对应 value 是非空字符串时返回该值。
2. 否则返回非空 `en-US`。
3. 连 `en-US` 也无效时返回 `null`，调用方隐藏正文或把整个 payload 视为不可用。

不实现 `zh-TW → zh-CN`、`ja → ja-JP`、按语言主标签猜测或自动翻译。应用只传入五个
明确支持的完整 locale；将来新增界面语言时再扩展 `Locale` 和对应语言包，静态 JSON
解析结构不需要变化。

## 4. 预计修改位置

| 能力 | 预计入口 | 改动 |
| --- | --- | --- |
| 数据类型 | `src/shared/static-data/types.ts` | 增加 v1/v2 联合类型和国际化正文类型 |
| 榜单解析 | `src/shared/static-data/token-schema.ts` | 按 schema 1/2 解析 `description` 或 `descriptionI18n` |
| 公告解析 | `src/shared/static-data/announcement-schema.ts` | 按 schema 1/2 解析 `content` 或 `contentI18n` |
| 正文选择 | `src/shared/static-data/` 内新增纯函数 | 实现当前语言到 `en-US` 的唯一回退规则 |
| 榜单展示 | `src/shared/token-ranking/TokenRankingCard.tsx`、`TokenRankingDetailDialog.tsx` | 渲染解析后的本地化描述 |
| 公告展示 | `src/shared/announcements/AnnouncementDialog.tsx` | 渲染解析后的本地化公告正文 |
| 语言类型与加载 | `src/shared/i18n/**` | 增加 `ko-KR`、`ja-JP` 及完整语言模块 |
| Fixtures/测试 | `tests/fixtures/static-data/**`、`tests/unit/**` | 增加合法/非法 v2、v1 兼容和语言切换覆盖 |

具体实现应复用现有 parser、resource、feature loader 和 i18n 入口，不另建榜单或公告
请求路径。

## 5. 缓存与运行时边界

- 缓存保存完整原始 v1/v2 payload，不在写缓存时提前选择语言。
- Token Ranking 继续按链使用现有缓存；Announcements 继续使用全局单份缓存。
- 语言切换只触发组件重新解析/渲染正文，不重取 Manifest 或内容 JSON。
- Manifest entry、内容 hash、请求超时、last-known-good 和手动刷新行为保持不变。
- 公告阅读记录继续只保存最新公告 `id`；切换语言不产生新未读状态。
- 榜单与公告的 parser、resource、正文和样式继续分别留在现有后置 feature chunk，
  不进入 App、EvmShell、SwapPage 或 SolanaShell 首屏静态闭包。
- 远端 v2 无效时继续使用有效 last-known-good；没有缓存时按现有不可用状态处理，
  不伪装为空 payload。

## 6. 实施顺序

### 阶段一：类型、解析和正文选择

1. 增加 v1/v2 类型，不修改现有缓存 key。
2. 为榜单和公告实现按 schemaVersion 分支的严格 parser。
3. 增加唯一的 `resolveStaticLocalizedText()`，覆盖精确匹配与英文回退。
4. 用 v1/v2 fixtures 验证 hash 后内容解析及 last-known-good 恢复。

### 阶段二：组件接入

1. 榜单卡片与详情弹层消费本地化描述。
2. 公告时间线消费本地化正文，保持 ID、时间和阅读状态不变。
3. 验证切换语言立即更新现有缓存内容且不会发起网络请求。

### 阶段三：韩语和日语

1. 扩展 `Locale`、偏好解析和语言选择器。
2. 补齐 `ko-KR`、`ja-JP` 所有现有语言模块的 key。
3. 继续使用现有动态加载方式，并复核初始包和首屏请求边界。

### 阶段四：联调和上线

1. 先发布支持 v1/v2 的前端版本。
2. 用仅含 `en-US`、含五种语言、缺少当前语言三类 v2 payload 联调。
3. 后端开始分资源发布 v2 后，确认旧 v1 cache 与新 v2 网络数据均可读取。
4. 连续保留两个稳定前端版本的 v1 解析能力。

## 7. 测试清单

### 7.1 Parser 与纯函数

- v1 榜单 `description` 和公告 `content` 继续通过。
- v2 仅含 `en-US` 时通过并显示英文。
- v2 当前语言存在时优先显示当前语言。
- v2 当前语言缺失或空白时回退 `en-US`。
- v2 缺少、空白或超长 `en-US` 时拒绝 payload。
- v2 出现旧正文、错误 `defaultLocale`、错误 schemaVersion 或额外结构字段时拒绝。
- `ko-KR`、`ja-JP` 正文、换行和 Emoji 正常保留。

### 7.2 组件与缓存

- 榜单卡片和详情使用相同语言正文。
- 公告切换语言后 ID、时间排序和已读状态不变。
- 语言切换不会重新请求 Manifest、Ranking 或 Announcements JSON。
- v2 网络数据无效时恢复有效 v1 或 v2 last-known-good。
- 榜单仍按链隔离，公告仍为全局单份缓存。

### 7.3 语言包与构建

- `ko-KR`、`ja-JP` 与英文 key 完全一致。
- 五种语言选择、持久化、冷启动恢复和动态加载均正常。
- 公告和榜单仍保持单一后置 feature chunk，新增语言包不进入其他 locale 首屏。

验证命令：

```bash
pnpm run check:i18n
pnpm run test:unit
pnpm run build
```

## 8. v1 兼容清理记录

技术债编号：`STATIC-I18N-V1-COMPAT`

需要移除：

- Ranking v1 `description` 类型和解析分支。
- Announcements v1 `content` 类型和解析分支。
- v1 fixtures、兼容测试和只服务于 v1 的转换代码。

最早在 v2 前端上线后的第二个稳定版本处理，并且必须同时满足：

- 生产环境所有 Ranking 和 Announcements Manifest entry 均指向 v2 payload。
- 当前版本及后端允许回滚的内容对象均为 v2。
- 已连续两个稳定前端版本支持 v2。
- 旧 last-known-good 已完成缓存版本迁移，或清理版本显式废弃旧缓存。
- 联调、单元测试、构建和首屏 runtime 边界全部通过。

未满足任一条件时继续保留 v1 parser，不允许只因新 JSON 已发布就提前删除。

## 9. 完成标准

- [ ] 五种界面语言可选择并具有完整语言包。
- [ ] v1/v2 Ranking 与 Announcements 均能按各自 schema 严格解析。
- [ ] v2 当前语言缺失时只回退 `en-US`。
- [ ] v2 不依赖旧 `description/content` 字段。
- [ ] 语言切换不新增静态 JSON 请求，不改变缓存和公告阅读状态。
- [ ] 后置 feature 与首屏分包边界未回归。
- [ ] `STATIC-I18N-V1-COMPAT` 清理条件已登记并由后续版本执行。
- [ ] i18n、单元测试和生产构建全部通过。
