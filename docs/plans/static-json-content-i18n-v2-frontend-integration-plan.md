# 静态 JSON 文本国际化 v2 前端接入升级计划

更新时间：2026-08-11

状态：待实施。前端将先于后端 v2 数据更新，因此本次必须同时兼容现网 v1 和新 v2
payload。

数据契约：[`../backend/static-json-content-i18n-v2.md`](../backend/static-json-content-i18n-v2.md)

## 1. 目标与边界

本次前端只负责读取并展示两类静态 JSON 中的国际化纯文本：

- Token Ranking item 的 `descriptionI18n`。
- Announcement item 的 `contentI18n`。

需要完成：

- 按 `schemaVersion` 同时解析 v1 旧字段和 v2 国际化字段。
- 按当前界面语言展示 v2 正文，缺失时回退 `en-US`。
- 把韩语 `ko-KR`、日语 `ja-JP` 加入现有界面语言选项并补齐语言包。
- 保持 EVM、Solana 已有榜单入口以及全局公告入口的行为一致。
- 保留旧字段兼容 1–2 个后续稳定版本，清理事项另行登记到待办事务。

本次不包含后台内容编辑、数据生成、审核、dry-run、发布、Manifest 写入、hash 生成、
CDN/对象存储操作或回滚操作。前端继续只通过现有公开静态路径读取数据，不新增写接口，
也不承担任何数据发布职责。

## 2. 前端输入契约

### 2.1 版本分支

Token Ranking 与 Announcements 可以独立处于 v1 或 v2；不同链的 Token Ranking 也可以
处于不同版本。前端必须以每份 payload 自身的 `schemaVersion` 判定格式，不能根据部署
时间、Manifest revision 或其他资源的版本推测。

正文相关类型按以下联合结构接入，其他既有字段和校验保持不变：

```ts
type StaticLocalizedText = Readonly<Record<string, string>>;

type TokenRankingTextV1 = {
  description: string;
  descriptionI18n?: never;
};

type TokenRankingTextV2 = {
  description?: never;
  descriptionI18n: StaticLocalizedText;
};

type AnnouncementTextV1 = {
  content: string;
  contentI18n?: never;
};

type AnnouncementTextV2 = {
  content?: never;
  contentI18n: StaticLocalizedText;
};
```

| 资源 | v1 | v2 |
| --- | --- | --- |
| Token Ranking payload | `schemaVersion: 1`，无 `defaultLocale`，item 使用 `description` | `schemaVersion: 2`，`defaultLocale: "en-US"`，item 使用 `descriptionI18n` |
| Announcements payload | `schemaVersion: 1`，无 `defaultLocale`，item 使用 `content` | `schemaVersion: 2`，`defaultLocale: "en-US"`，item 使用 `contentI18n` |

解析器必须按版本使用严格字段集合：

- v1 继续接受当前已经上线的完整结构，不要求国际化字段。
- v2 只接受新字段；同一 item 同时出现新旧正文字段时判定为无效。
- v2 的 `defaultLocale` 必须严格等于 `en-US`。
- `descriptionI18n/contentI18n` 必须是普通 JSON object，且至少包含有效的 `en-US`。
- 每个 value 必须是 trim 后 1–4000 字符的 string；缺少可选语言合法。
- 语言 key 只接受后端契约列出的 26 个 tag，并保持原始大小写。
- 正文始终按纯文本处理，保留 LF 换行和 Emoji，不以 HTML 解释。

本期数据可携带后端契约中的全部 26 种语言，但前端界面只开放已有三种语言及本次新增
的韩语、日语。解析和缓存不得丢弃其他合法语言项，以便后续扩展界面语言时继续复用
同一 v2 数据。

### 2.2 展示语言范围

本次界面语言为：

```ts
type Locale = 'zh-CN' | 'zh-TW' | 'en-US' | 'ko-KR' | 'ja-JP';
```

为 `ko-KR`、`ja-JP` 补齐现有 app、EVM、EVM deferred、Solana 与 Liquidity 语言模块，
并继续使用既有动态 locale loader。不能因为静态内容支持 26 种语言，就在缺少完整界面
语言包时把其余语言直接加入语言选择器。

## 3. 正文选择规则

新增一个 shared 纯函数，统一处理榜单描述与公告正文：

```ts
resolveStaticLocalizedText(text, locale)
```

规则如下：

1. v2 当前完整 locale 对应非空正文存在时，返回该正文。
2. 当前 locale 缺失时，返回 `en-US` 正文。
3. 不做语言主标签猜测、简繁互转、机器翻译或相邻语言回退。
4. v1 直接返回原 `description/content`，不把旧正文推断为某一种语言。
5. v2 缺少有效 `en-US` 应在解析阶段拒绝，不进入正常展示流程。

完整国际化 map 保留在解析结果和缓存中；语言选择只在 selector/view-model 或渲染边界
发生。用户切换语言时应立即重算正文，不重新请求 Manifest、Ranking 或 Announcements
内容 JSON。

## 4. 预计修改位置

| 能力 | 预计文件 | 计划改动 |
| --- | --- | --- |
| 数据类型 | `src/shared/static-data/types.ts` | 增加 v1/v2 联合类型与 `StaticLocalizedText` |
| 榜单解析 | `src/shared/static-data/token-schema.ts` | 按 `schemaVersion` 严格解析 `description` 或 `descriptionI18n` |
| 公告解析 | `src/shared/static-data/announcement-schema.ts` | 按 `schemaVersion` 严格解析 `content` 或 `contentI18n` |
| 正文选择 | `src/shared/static-data/` 内新增纯函数 | 实现“当前 locale → `en-US`”统一回退 |
| 榜单展示 | `src/shared/token-ranking/TokenRankingPanel.tsx`、`TokenRankingCard.tsx`、`TokenRankingDetailDialog.tsx` | 传入 locale，并在卡片与详情中展示同一解析结果 |
| 公告展示 | `src/shared/announcements/announcement-view-model.ts`、`AnnouncementDialog.tsx`、`use-announcement-controller.ts` | 传入 locale 并展示本地化正文，不改变公告 ID 和已读状态 |
| EVM 入口 | `src/ecosystems/evm/EvmShell.tsx`、`src/ecosystems/evm/features/swap/page/SwapPage.tsx` | 沿现有 props 把 locale 传到公告和榜单后置功能 |
| Solana 入口 | `src/ecosystems/solana/SolanaShell.tsx`、`src/ecosystems/solana/pages/SolanaSwapPage.tsx` | 沿现有 props 把 locale 传到公告和榜单后置功能 |
| 语言支持 | `src/shared/i18n/**` | 扩展 locale 类型、选项、loader，并补齐 `ko-KR`、`ja-JP` 模块 |
| 测试数据 | `tests/fixtures/static-data/**`、`tests/unit/**` | 增加 v1/v2、语言回退、切换语言与缓存兼容覆盖 |

实现时复用现有 static-data client、hash 校验、resource、last-known-good、动态 feature
loader 和公告阅读状态，不新建第二套请求或缓存流程。

## 5. 缓存与运行时要求

- 缓存保存通过解析的完整 v1 或 v2 payload，不缓存只针对某个界面语言的投影结果。
- 保留现有 Ranking 按链隔离和 Announcements 全局单份的缓存模型。
- 保留现有缓存 key、缓存 wrapper、请求超时、hash 校验、刷新与 last-known-good 行为；
  payload 的 `schemaVersion` 不与缓存 wrapper 版本混用。
- 远端 v2 无效时，继续通过现有恢复流程使用有效的 v1 或 v2 last-known-good；没有
  有效缓存时沿用当前不可用状态。
- 切换语言不改变缓存 key、Manifest entry、内容 hash、公告 ID、排序或已读记录。
- 榜单与公告仍由现有后置 feature loader 加载；国际化解析和新增语言模块不能回流到
  不需要它们的首屏静态闭包。

## 6. 实施步骤

### 阶段一：类型、解析器与纯函数

1. 将 Ranking、Announcements payload 改为以 `schemaVersion` 为判别字段的 v1/v2 联合类型。
2. 为两个 parser 增加严格的 v2 分支，并保留当前 v1 分支。
3. 增加统一正文选择函数，不在资源请求或写缓存阶段选择语言。
4. 增加合法 v2、非法 v2、新旧混合字段及 v1 回归 fixtures。

### 阶段二：语言状态与展示接入

1. 扩展 `Locale`、语言选项、偏好恢复及动态 loader，补齐韩语、日语模块。
2. 从 EVM/Solana shell 的现有 locale 状态向榜单页面和公告控制器传递 locale。
3. 榜单卡片、榜单详情与公告弹层统一使用正文选择函数。
4. 保持正文为 React 文本节点；需要保留换行的位置沿用安全的 CSS 展示方式。

### 阶段三：兼容与回归验证

1. 验证前端在后端尚未升级时仍可完整读取 v1 数据。
2. 验证各链 Ranking 与全局 Announcements 分别升级 v2 时可独立工作。
3. 验证语言切换只更新展示，不产生新的静态数据网络请求。
4. 验证无效远端数据仍按现有策略恢复 last-known-good。
5. 验证后置 feature chunk、首屏加载和现有交易页面无回归。

### 阶段四：本地模拟验收

1. 复用现有 `/testResources/**` 只读映射准备 v1/v2 本地静态 JSON，不新增 mock 服务。
2. 使用 `VITE_STATIC_DATA_BASE_URL=/testResources` 启动开发服务器，确认页面实际经过
   Manifest、内容 hash、parser、缓存和组件展示完整链路。
3. 使用 Chrome 检查五种语言、英文回退、v1 兼容、资源独立升级和语言切换网络行为。
4. 本地模拟验收全部通过后，才视为前端开发完成。

本计划不包含数据发布或发布顺序的执行工作；“前端先更新”只作为保留 v1 兼容分支的
输入条件。

## 7. 测试矩阵

### 7.1 数据解析

- v1 Ranking `description` 和 v1 Announcement `content` 继续通过。
- v2 仅包含 `en-US` 时通过。
- v2 当前语言存在时使用当前语言，缺失时回退 `en-US`。
- v2 缺少/空白/超长 `en-US`、错误 `defaultLocale` 或非法语言 tag 时拒绝。
- v2 出现旧字段或新旧混合字段时拒绝。
- 合法但当前界面不支持的语言项仍保留在解析结果中。
- 换行、Emoji 与非拉丁文字保持原样，HTML 不被解释执行。

### 7.2 组件与状态

- 榜单卡片和详情弹层对同一 item 显示同一语言正文。
- EVM 和 Solana 榜单均使用各自 shell 的当前 locale。
- 公告切换语言后 `id`、`publishedAt`、排序和已读状态不变。
- 切换语言不会重新请求 Manifest、Ranking 或 Announcements JSON。
- 无效 v2 网络响应可恢复有效 v1/v2 last-known-good。

### 7.3 语言包与构建

- `ko-KR`、`ja-JP` 与英文语言包 key 完全一致。
- 五种语言的选择、持久化、冷启动恢复与动态加载正常。
- 榜单、公告及新增语言包未破坏既有延迟加载边界。

建议验证命令：

```bash
pnpm run lint
pnpm run check:i18n
pnpm run test:unit
pnpm run build
```

## 8. 本地模拟 JSON 验收

前端实现完成后必须复用仓库已有的本地静态数据能力进行页面级验收，不能只以 parser
单元测试或组件测试作为完成依据。

### 8.1 复用现有能力

- Vite 开发服务器已有 `w-static-data-fixtures` 插件，会把
  `tests/fixtures/static-data/**` 只读映射到 `/testResources/**`。
- `VITE_STATIC_DATA_BASE_URL=/testResources` 只在开发服务器生效；生产构建继续忽略该
  变量，并从当前部署站点根路径读取静态数据。
- 不恢复 `public/testResources`，不把测试 Manifest、JSON 或图片加入生产构建，也不为
  本次验收新增第二套静态数据 client 或 mock server。

### 8.2 Fixture 准备

在 `tests/fixtures/static-data` 中保留现有 v1 样本，并增加可由 Manifest 指向的 v2
Ranking 与 Announcements 内容对象。v2 样本至少包含：

- `en-US`、`zh-CN`、`zh-TW`、`ko-KR`、`ja-JP` 五种正文。
- 至少一个缺少当前非英文语言的 item，用于验证 `en-US` 回退。
- 包含 LF 换行、空行、Emoji 和非拉丁文字的纯文本。
- BSC v2 Ranking、Solana v1 Ranking 与 v2 Announcements 的混合组合，用于确认各链和
  各资源可以独立升级。

每份内容 JSON 必须使用 UTF-8、无 BOM 和 LF；按最终响应字节重新计算 SHA-256，以
内容寻址格式命名文件，并同步更新 fixture `manifest.json` 的 `version/hash/url`。v1
内容文件继续保留，供兼容测试和切换旧格式场景使用。

### 8.3 启动方式

使用 PowerShell 在当前开发进程显式启用 fixture：

```powershell
$env:VITE_STATIC_DATA_BASE_URL = '/testResources'
pnpm run dev
```

浏览器网络面板必须能够看到 `/testResources/manifest.json` 以及
`/testResources/data/**` 请求。切换 fixture 场景前使用新的浏览器上下文或清理本地站点
存储，避免旧 last-known-good 和公告已读记录掩盖本轮结果。

### 8.4 页面验收矩阵

使用 Control Chrome 在桌面和移动端视口完成以下检查：

1. v1 Ranking 继续显示 `description`，v1 Announcement 继续显示 `content`。
2. v2 BSC 榜单卡片和详情弹层在五种界面语言下显示对应正文。
3. v2 公告弹层在五种语言下显示对应正文，换行、空行与 Emoji 保持正确。
4. 当前语言缺失时，榜单与公告均显示 `en-US`，不出现空白、`undefined` 或原始 object。
5. 同一 Manifest 中 v1/v2 资源混合时，EVM、Solana 榜单与全局公告各自正常显示。
6. 已加载 v2 内容后切换语言，正文立即更新；网络面板不新增 Manifest、Ranking 或
   Announcements JSON 请求。
7. 公告切换语言后 ID、排序和已读状态不变；重新打开铃铛仍显示当前语言正文。
8. 刷新榜单、冷启动和 last-known-good 恢复继续遵守现有缓存行为。
9. 移动端长文本自然换行且只在既有弹层内容区滚动，不产生横向滚动或遮挡。

验收结果需在本次开发交付摘要中记录所用 fixture 版本、覆盖语言、桌面/移动端结果及
关键网络观察；该记录只证明前端本地读取与展示通过，不包含任何数据发布操作。

## 9. 旧版兼容清理

本次不得删除 v1 `description/content` 类型和解析分支。兼容版本运行 1–2 个后续稳定
版本并确认 v2 数据全面可用后，再处理清理；对应提醒和前置条件记录在
[`STATIC-I18N-V1-COMPAT`](../todos.md#static-i18n-v1-compat)，不在本次接入中执行。

## 10. 完成标准

- [ ] Ranking 与 Announcements 均能按自身 `schemaVersion` 读取 v1/v2 数据。
- [ ] v2 正文严格执行“当前 locale → `en-US`”回退。
- [ ] 韩语、日语具有完整界面语言包并可正常选择。
- [ ] EVM/Solana 榜单及全局公告均展示正确的本地化正文。
- [ ] 语言切换不触发静态 JSON 重取，不改变缓存和公告阅读状态。
- [ ] 现有 hash 校验、last-known-good 与后置 feature 边界无回归。
- [ ] 已通过 `/testResources/**` 完成桌面和移动端本地模拟 JSON 验收，并记录验收结果。
- [ ] 本次没有加入任何后台管理或数据发布实现。
- [ ] lint、i18n 检查、单元测试和生产构建通过。
