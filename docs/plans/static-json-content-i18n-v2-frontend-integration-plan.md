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
- 按当前界面语言展示 v2 正文，依次执行“当前语言 → `en-US` → 空字符串”回退。
- 把韩语 `ko-KR`、日语 `ja-JP` 加入现有界面语言选项，只补齐现有 locale 模块翻译
  和必要的类型、loader、偏好及检查配置。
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
type StaticLocalizedText = Readonly<Record<string, unknown>>;

type TokenRankingTextV1 = {
  description: string;
  descriptionI18n?: never;
};

type TokenRankingTextV2 = {
  description?: never;
  descriptionI18n?: StaticLocalizedText;
};

type AnnouncementTextV1 = {
  content: string;
  contentI18n?: never;
};

type AnnouncementTextV2 = {
  content?: never;
  contentI18n?: StaticLocalizedText;
};
```

| 资源 | v1 | v2 |
| --- | --- | --- |
| Token Ranking payload | `schemaVersion: 1`，无 `defaultLocale`，item 使用 `description` | `schemaVersion: 2`，`defaultLocale: "en-US"`，item 使用 `descriptionI18n` |
| Announcements payload | `schemaVersion: 1`，无 `defaultLocale`，item 使用 `content` | `schemaVersion: 2`，`defaultLocale: "en-US"`，item 使用 `contentI18n` |

正文读取按 payload 版本分支：

- v1 继续接受当前已经上线的完整结构，不要求国际化字段。
- v2 读取 `descriptionI18n/contentI18n`；即使数据中还存在旧正文字段也只忽略旧字段，
  不因此拒绝整个 payload。
- 后端仍按契约输出 `defaultLocale: "en-US"`，但前端不依赖该字段决定展示语言，也不因
  其缺失或值异常阻断正文展示。
- 前端不维护 locale allowlist，不校验或拦截国际化 object 中的语言 key。后台暂不支持
  的界面语言自然回退到 `en-US`；后续前端新增界面语言时可直接读取同名 key。
- `descriptionI18n/contentI18n` 缺失、不是普通 object，或目标 value 不是非空 string 时，
  只按正文回退规则处理，不把这类正文问题升级为整份 payload 加载失败。
- 正文始终按纯文本处理，保留 LF 换行和 Emoji，不以 HTML 解释。

地址、版本、时间、数组、状态、URL、可见性、去重和大小等非国际化字段继续沿用现有
严格校验。解析和缓存不得主动筛除国际化 object 中的未知 key。

### 2.2 展示语言范围

本次界面语言为：

```ts
type Locale = 'zh-CN' | 'zh-TW' | 'en-US' | 'ko-KR' | 'ja-JP';
```

本次只做以下必要改动：

- 为 `ko-KR`、`ja-JP` 翻译现有 app、EVM、EVM deferred、Solana 与 Liquidity locale
  模块，不新增业务文案或重构现有组件。
- 扩展 `Locale`、`isSupportedLocale()`、语言选择项、动态 loader 和统一用户偏好中的
  locale 类型；继续写入现有 `w.userPreferences.v2`，不新增 storage key 或迁移版本。
- 将韩语、日语模块加入既有 `check:i18n` 完整性检查，确保 key 与英文源文案一致。

除新增“한국어”“日本語”切换选项和对应翻译外，不改变语言控件交互、自动识别规则、
加载时序或其他现有功能。没有完整界面语言包的其他语言不加入语言选择器。

## 3. 正文选择规则

新增一个 shared 纯函数，统一处理榜单描述与公告正文：

```ts
resolveStaticLocalizedText(text: unknown, locale: Locale): string
```

规则如下：

1. 对 v2 object 使用安全的可选字段读取，当前 `locale` 对应 value 是非空 string 时返回
   该值。
2. 当前语言 value 不可用时读取 `text?.['en-US']`；英文是非空 string 时返回英文。
3. 当前语言和英文都不可用时返回空字符串，不抛错、不拒绝整份 payload。
4. 不做语言主标签猜测、简繁互转、机器翻译或相邻语言回退，也不检查未知语言 key。
5. v1 直接返回原 `description/content`，不把旧正文推断为某一种语言。

实现只需进行避免渲染崩溃的最小安全读取：非 object 视为 `undefined`，非 string 或仅空白
value 视为缺失。它不是发布数据校验器，不返回后端错误码，也不阻止其他合法字段展示。

完整国际化 map 保留在解析结果和缓存中；语言选择只在 selector/view-model 或渲染边界
发生。用户切换语言时应立即重算正文，不重新请求 Manifest、Ranking 或 Announcements
内容 JSON。

## 4. 预计修改位置

| 能力 | 预计文件 | 计划改动 |
| --- | --- | --- |
| 数据类型 | `src/shared/static-data/types.ts` | 抽取 Ranking 公共字段，增加 v1/v2 正文联合类型，并重新组合 Active 类型，避免普通 `Omit` 丢失联合分支字段 |
| 榜单解析 | `src/shared/static-data/token-schema.ts` | 按 `schemaVersion` 读取 `description` 或可选 `descriptionI18n`，不校验 locale key |
| 公告解析 | `src/shared/static-data/announcement-schema.ts` | 按 `schemaVersion` 读取 `content` 或可选 `contentI18n`，不校验 locale key |
| 正文选择 | `src/shared/static-data/` 内新增纯函数 | 实现“当前 locale → `en-US` → `''`”统一安全回退 |
| 榜单展示 | `src/shared/token-ranking/TokenRankingPanel.tsx`、`TokenRankingCard.tsx`、`TokenRankingDetailDialog.tsx` | 传入 locale，并在卡片与详情中展示同一解析结果 |
| 公告展示 | `src/shared/announcements/announcement-view-model.ts`、`AnnouncementDialog.tsx`、`use-announcement-controller.ts` | 传入 locale 并展示本地化正文，不改变公告 ID 和已读状态 |
| EVM 入口 | `src/ecosystems/evm/EvmShell.tsx`、`src/ecosystems/evm/features/swap/page/SwapPage.tsx` | 沿现有 props 把 locale 传到公告和榜单后置功能 |
| Solana 入口 | `src/ecosystems/solana/SolanaShell.tsx`、`src/ecosystems/solana/pages/SolanaSwapPage.tsx` | 沿现有 props 把 locale 传到公告和榜单后置功能 |
| 语言支持 | `src/shared/i18n/**`、`src/shared/preferences/user-preferences.ts`、`scripts/assert-i18n-english-keys.mjs` | 扩展必要类型、选项、偏好和 loader，翻译 `ko-KR`、`ja-JP` 现有模块并纳入完整性检查 |
| 测试数据 | `tests/fixtures/static-data/**`、`tests/unit/**` | 先补单元测试；功能完成后先验收未改动的 v1 Fixture，再将当前 Fixture 原地升级为 v2 验收 |
| 文档收尾 | `docs/project-rules.md`、`docs/frontend-reuse-guide.md`、`docs/project-status.md`、`docs/README.md`、`docs/todos.md` | 写入稳定规则和本地 Fixture 验收结果，保留旧格式清理待办并移除已完成计划 |

实现时复用现有 static-data client、hash 校验、resource、last-known-good、动态 feature
loader 和公告阅读状态，不新建第二套请求或缓存流程。

## 5. 缓存与运行时要求

- 缓存保存通过解析的完整 v1 或 v2 payload，不缓存只针对某个界面语言的投影结果。
- 保留现有 Ranking 按链隔离和 Announcements 全局单份的缓存模型。
- 保留现有缓存 key、缓存 wrapper、请求超时、hash 校验、刷新与 last-known-good 行为；
  payload 的 `schemaVersion` 不与缓存 wrapper 版本混用。
- 远端 v2 的非国际化结构、hash 或其他既有核心字段无效时，继续通过现有恢复流程使用
  有效的 v1/v2 last-known-good；仅国际化正文缺失或语言 key 未知时不触发该恢复。
- 切换语言不改变缓存 key、Manifest entry、内容 hash、公告 ID、排序或已读记录。
- 榜单与公告仍由现有后置 feature loader 加载；国际化解析和新增语言模块不能回流到
  不需要它们的首屏静态闭包。

## 6. 实施步骤

### 阶段一：类型、解析器与纯函数

1. 将 Ranking、Announcements payload 改为以 `schemaVersion` 为判别字段的 v1/v2 联合类型。
2. Ranking item 先抽取公共字段，再组合 v1/v2 正文分支；Active 类型同样显式组合，
   不直接对联合类型使用普通 `Omit`。
3. 为两个 parser 增加 v2 分支并保留当前 v1 分支；v2 对国际化正文只做宽容读取，不
   建立 locale allowlist，也不因正文缺失、未知 key 或新旧字段并存拒绝 payload。
4. 增加统一正文选择函数，不在资源请求或写缓存阶段选择语言。
5. 增加 v2、英文回退、空字符串兜底、未知 key 与 v1 回归单元测试；此阶段不修改当前
   本地 Fixture。

### 阶段二：语言状态与展示接入

1. 只扩展 `Locale`、支持判断、语言选项、用户偏好类型及现有动态 loader。
2. 在 `src/shared/i18n/locales` 翻译并新增韩语、日语对应的五类现有模块，同时更新
   `check:i18n` 配置；不新增翻译框架、业务组件、storage key 或自动转换逻辑。
3. 从 EVM/Solana shell 的现有 locale 状态向榜单页面和公告控制器传递 locale。
4. 榜单卡片、榜单详情与公告弹层统一使用正文选择函数。
5. 保持正文为 React 文本节点；需要保留换行的位置沿用安全的 CSS 展示方式。

### 阶段三：兼容与回归验证

1. 验证前端在后端尚未升级时仍可完整读取 v1 数据。
2. 验证各链 Ranking 与全局 Announcements 分别升级 v2 时可独立工作。
3. 验证语言切换只更新展示，不产生新的静态数据网络请求。
4. 验证核心结构无效时仍按现有策略恢复 last-known-good，而缺少国际化正文只显示英文
   或空字符串。
5. 验证后置 feature chunk、首屏加载和现有交易页面无回归。

### 阶段四：本地模拟验收

1. 功能代码完成前不修改当前 Fixture；先用现有 v1 数据启动页面并完成兼容验收。
2. v1 验收记录完成后，再把当前 Fixture Ranking 与 Announcements 升级为 v2 内容对象
   并更新 Manifest，随后重新启动本地页面验收新格式。
3. 使用 Control Chrome 检查五种语言、英文回退、空字符串兜底和语言切换网络行为。
4. v1、v2 两轮本地模拟验收和文档收尾全部完成后，才视为前端开发完成。

### 阶段五：文档收尾

1. 根据最终实现更新长期规则、复用索引和当前项目状态。
2. 把 v1/v2 两轮 Fixture 的版本、hash、桌面/移动端和关键网络结果写入当前状态文档。
3. 保留 `STATIC-I18N-V1-COMPAT` 后续清理待办；完成后删除本计划并更新文档索引。

本计划不包含数据发布或发布顺序的执行工作；“前端先更新”只作为保留 v1 兼容分支的
输入条件。

## 7. 测试矩阵

### 7.1 数据解析

- v1 Ranking `description` 和 v1 Announcement `content` 继续通过。
- v2 当前语言为非空 string 时使用当前语言；缺失、空白或类型错误时回退 `en-US`。
- 当前语言和 `en-US` 都不可用时返回空字符串，不出现 `undefined`、原始 object 或运行时
  异常。
- `descriptionI18n/contentI18n` 缺失或类型异常、`defaultLocale` 缺失或值异常、出现未知
  语言 key，以及 v2 中仍带有旧正文字段时，均不因正文问题拒绝整份 payload。
- 国际化 object 中前端当前未支持的语言项原样保留，不建立 locale allowlist。
- 地址、版本、时间、数组、状态、URL、可见性、重复项、资源大小及 hash 等既有核心校验
  继续生效；核心结构无效时仍走现有失败与恢复流程。
- 换行、Emoji 与非拉丁文字保持原样，HTML 不被解释执行。

### 7.2 组件与状态

- 榜单卡片和详情弹层对同一 item 显示同一语言正文。
- EVM 和 Solana 榜单均使用各自 shell 的当前 locale。
- 公告切换语言后 `id`、`publishedAt`、排序和已读状态不变。
- 切换语言不会重新请求 Manifest、Ranking 或 Announcements JSON。
- v2 核心结构无效的网络响应可恢复有效 v1/v2 last-known-good；仅正文或语言项缺失时
  直接执行英文或空字符串回退。

### 7.3 语言包与构建

- `ko-KR`、`ja-JP` 与英文语言包 key 完全一致。
- 五种语言的选择、持久化、冷启动恢复与动态加载正常。
- `check:i18n` 实际扫描韩语、日语的全部既有 locale 模块，而不是只检查中文模块。
- 榜单、公告及新增语言包未破坏既有延迟加载边界。

必需验证命令：

```bash
pnpm run check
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

### 8.2 第一轮：现有 v1 Fixture 兼容验收

功能代码、类型和测试完成前不修改 `tests/fixtures/static-data`。完成实现后先原样启动当前
Fixture，以它现有的 v1 Ranking、v1 Announcements 和 Manifest 验证旧数据兼容：

1. 使用新的浏览器上下文或清理本地站点存储，避免历史 last-known-good 和公告已读记录
   掩盖结果。
2. 在桌面和移动端验证榜单、榜单详情及公告仍读取 `description/content`。
3. 记录本轮 Manifest revision、资源 version/hash、页面结果和关键网络请求。
4. 第一轮未通过时先修复兼容问题，不得提前改写 Fixture 为 v2。

### 8.3 第二轮：原地升级 Fixture 并验收 v2

第一轮结果记录完成后，才把当前 Fixture 引用的 Ranking、Announcements 内容对象和
Manifest 升级为 v2。无需增加并行场景、第二套服务器或新的 mock client。v2 数据至少
覆盖：

- `en-US`、`zh-CN`、`zh-TW`、`ko-KR`、`ja-JP` 五种正文。
- 至少一个缺少当前非英文语言的 item，用于验证 `en-US` 回退。
- 至少一个当前语言和 `en-US` 都缺失或不是非空 string 的 item，用于验证空字符串兜底。
- 未知语言 key、仍带旧正文字段的 v2 item，用于确认前端不会因国际化正文形态拒绝
  payload。
- 包含 LF 换行、空行、Emoji 和非拉丁文字的纯文本。

每份升级后的内容 JSON 使用 UTF-8、无 BOM 和 LF；按最终响应字节重新计算 SHA-256，
以内容寻址格式命名文件，并同步更新 Fixture `manifest.json` 的 `version/hash/url`。如单元
测试仍需独立 v1 样本，可保留最小测试样本；不要为页面验收维护两套可切换 Manifest。

### 8.4 启动方式

使用 PowerShell 在当前开发进程显式启用 fixture：

```powershell
$env:VITE_STATIC_DATA_BASE_URL = '/testResources'
pnpm run dev
```

浏览器网络面板必须能够看到 `/testResources/manifest.json` 以及
`/testResources/data/**` 请求。Fixture 从 v1 升级为 v2 后重新启动开发服务器，并分别
验证一次全新浏览器上下文的 v2 冷加载，以及一次保留 v1 缓存后读取新 Manifest/hash 的
升级路径。

### 8.5 页面验收矩阵

使用 Control Chrome 在桌面和移动端视口完成以下检查：

1. 第一轮中，现有 v1 Ranking 继续显示 `description`，v1 Announcement 继续显示
   `content`。
2. 第二轮中，v2 EVM、Solana 榜单卡片和详情弹层在五种界面语言下显示对应正文。
3. 第二轮中，v2 公告弹层在五种语言下显示对应正文，换行、空行与 Emoji 保持正确。
4. 当前语言缺失时显示 `en-US`；当前语言和英文都不可用时显示空字符串，不出现
   `undefined`、原始 object 或页面崩溃。
5. 未知语言 key、缺失国际化正文或 v2 新旧正文字段并存时，不影响同一 payload 中其他
   合法数据展示。
6. 已加载 v2 内容后切换语言，正文立即更新；网络面板不新增 Manifest、Ranking 或
   Announcements JSON 请求。
7. 公告切换语言后 ID、排序和已读状态不变；重新打开铃铛仍显示当前语言正文。
8. v2 冷启动、从 v1 缓存读取新 v2 hash、刷新榜单及核心结构错误时的 last-known-good
   恢复继续遵守现有缓存行为。
9. 移动端长文本自然换行且只在既有弹层内容区滚动，不产生横向滚动或遮挡。

v1 与 v2 两轮结果均为本次接入的验收依据。验收记录需包含所用 Fixture 版本/hash、覆盖
语言、桌面/移动端结果及关键网络观察；该记录只证明前端本地读取与展示通过，不包含
任何数据发布操作。

## 9. 文档收尾

实现和两轮 Fixture 验收完成后，只整理与实际结果有关的文档：

- 在项目状态中记录 v1/v2 Fixture 版本/hash、桌面端、移动端和网络请求验收结果。
- 把最终稳定的数据读取、语言回退和 Fixture 使用规则归入长期规则与复用说明。
- 保留旧格式兼容清理待办，更新文档索引，并按项目文档生命周期删除本已完成计划。

## 10. 旧版兼容清理

本次不得删除 v1 `description/content` 类型和解析分支。兼容版本运行 1–2 个后续稳定
版本并确认 v2 数据全面可用后，再处理清理；对应提醒和前置条件记录在
[`STATIC-I18N-V1-COMPAT`](../todos.md#static-i18n-v1-compat)，不在本次接入中执行。第二轮
把本地 Fixture 升级为 v2 也不代表可以提前移除 v1 兼容代码。

## 11. 完成标准

- [ ] Ranking 与 Announcements 均能按自身 `schemaVersion` 读取 v1/v2 数据。
- [ ] v2 正文严格执行“当前 locale → `en-US` → 空字符串”回退，不建立 locale
      allowlist，也不因国际化正文缺失或未知 key 拒绝 payload。
- [ ] 仅在现有 locale 体系中补齐韩语、日语模块及选择项，五种语言均可正常选择、持久化
      和延迟加载，`check:i18n` 覆盖新增语言。
- [ ] EVM/Solana 榜单及全局公告均展示正确的本地化正文。
- [ ] 语言切换不触发静态 JSON 重取，不改变缓存和公告阅读状态。
- [ ] 现有 hash 校验、last-known-good 与后置 feature 边界无回归。
- [ ] 未改动的旧 v1 Fixture 已先完成兼容验收，随后原地升级的 v2 Fixture 也已完成桌面、
      移动端和网络行为验收，两轮结果均已记录。
- [ ] 本次没有加入任何后台管理或数据发布实现。
- [ ] `pnpm run check` 通过。
- [ ] 稳定规则和本地验收结果已归档，旧格式清理待办已保留，文档索引与计划生命周期已
      按实际完成状态整理。
