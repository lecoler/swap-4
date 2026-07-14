# MuskSwap 静态 JSON 数据前端接入设计

更新时间：2026-07-14

状态：已完成前端实施；实施计划已归档至 `docs/plans/archive/completed/2026-07-12-w-static-json-data-frontend-integration.md`。其中“代币榜单不创建 UI”的阶段性限制已被后续设计 `docs/superpowers/specs/2026-07-12-token-ranking-navigation-and-records-design.md` 解除，静态数据基础设施结论保持有效。

## 1. 目标与范围

前端按照 `docs/backend/static-json-data-backend-integration.md` 接入统一 `/manifest.json` 及其索引的三类资源：

- 分链代币列表 `tokenLists`；
- 分链代币榜单 `tokenRankings`；
- 全局 Banner 列表 `banners`。

本期只实现数据获取、运行时校验、SHA-256 校验、last-known-good 缓存和领域查询接口。代币列表接入现有 EVM 与 Solana 选币数据源；代币榜单和 Banner 不新增入口、组件、样式、路由或交互，展示功能后续单独规划。

## 2. 配置边界

只新增一个可选配置：

```text
VITE_STATIC_DATA_BASE_URL=
```

- 配置值只表示静态数据访问入口，不包含 `/manifest.json`。
- 运行时移除末尾 `/`，通过 `${baseUrl}/manifest.json` 请求主 Manifest。
- 不提供默认域名，不假设与站点同源。
- 配置为空时禁用远程静态数据：EVM 与 Solana 继续使用当前内置常用代币和用户导入代币；榜单与 Banner 查询返回空快照，不产生网络请求。
- Manifest、资源 JSON 和图片根路径都基于该 `baseUrl` 解析；Banner 的站内 `linkUrl` 属于应用导航地址，不基于静态数据 `baseUrl` 解析。

## 3. 目录和职责

新增链无关数据模块 `src/shared/static-data/**`，不得依赖 EVM、Solana SDK、ABI、钱包或页面组件：

- `types.ts`：Manifest、资源 entry、token list、token ranking、banners 及缓存 envelope 类型；
- `schema.ts`：对 `unknown` 执行严格运行时校验，拒绝错误类型、未知 schemaVersion、非法路径、重复地址、越界数量和不安全链接；
- `digest.ts`：优先使用浏览器 Web Crypto 对资源原始字节计算 SHA-256；HTTP 局域网等非安全上下文没有 `SubtleCrypto` 时，使用同结果的本地 SHA-256 fallback，不能因此跳过内容 hash 校验；
- `url.ts`：规范化 `baseUrl`，安全拼接受控根路径并拒绝跨 origin、query、fragment、编码穿越和反斜杠；
- `cache.ts`：按资源、chain id 和 hash 保存 last-known-good 数据；解析失败时删除损坏缓存，不缓存 Manifest；
- `client.ts`：负责 Manifest revalidation、请求合并、超时、大小限制、资源 hash/version/path 校验及失败回退；
- `index.ts`：只导出稳定的数据客户端和类型入口。

生态适配器分别放在现有运行时内部：

- EVM：`src/ecosystems/evm/domains/tokens/static-token-list.ts`，把 `chainId > 0` 的可见远程 token 转成现有 `Token`；
- Solana：`src/ecosystems/solana/domains/static-data.ts`，把 `chainId=-1` 的可见远程 token 转成现有 `SolanaToken`；
- 两端都通过依赖注入消费共享客户端，禁止彼此 import。

## 4. 数据获取与缓存

1. 读取配置；配置为空时直接返回本地 fallback。
2. 请求 `${baseUrl}/manifest.json`，使用 `cache: 'no-cache'` 触发 HTTP revalidation。
3. 校验 Manifest 未压缩字节不超过 128 KiB，并严格解析 schema、revision、updatedAt 和资源 entry。
4. 根据资源类型和 chain id 选择 entry；同一个 Manifest 请求在进程内合并，60 秒内复用已验证结果。
5. 如果 entry hash 与当前 last-known-good cache 相同，直接返回缓存，不重复下载 immutable payload。
6. 否则请求内容寻址 JSON，分别执行 2 MiB、4 MiB、512 KiB 大小上限，使用 fatal UTF-8 解码并计算原始字节 SHA-256。
7. 校验 payload schemaVersion、version、chainId、字段和跨资源基础约束后，才原子替换该资源缓存。
8. 网络错误、超时、非 2xx、schema 错误或 hash 不一致时保留并返回旧缓存；没有旧缓存时返回空快照或现有本地代币 fallback。

Manifest 和资源请求各自使用 8 秒超时并支持调用方 `AbortSignal`。同一 `baseUrl + resource + chainId + hash` 的并发请求复用同一个 Promise，结束后清理 in-flight 记录。

缓存 key 使用项目内部 `w` namespace：

```text
w.staticData.tokenList.v1:<baseUrl-key>:<chainId>
w.staticData.tokenRanking.v1:<baseUrl-key>:<chainId>
w.staticData.banners.v1:<baseUrl-key>
```

缓存记录保存 `schemaVersion`、`version`、`hash`、`updatedAt`、`cachedAt` 和已校验 payload。`baseUrl-key` 使用规范化 baseUrl 的 SHA-256 短标识，避免测试、预发和生产环境互相复用缓存。

## 5. 资源行为

### 5.1 代币列表

- 仅 `visible=true` 的远程代币进入选币数据源，`visible=false` 保留在已校验 payload 中但不展示。
- 内置常用代币的地址和核心 metadata 保持最高优先级，远程列表不能覆盖它们；远程列表补充其他代币，用户导入代币最后补充且不能覆盖已有地址。
- EVM 地址按小写 key 去重；Solana mint 按原始 Base58 字符串去重。
- 图片路径转换为基于静态数据 `baseUrl` 的绝对 HTTPS URL；没有 `logoUrl` 时保留现有头像 fallback。
- 远程刷新失败不得清空现有 token state，也不得重置用户已经选择的币对。

EVM 保持 Swap 的懒加载边界：页面加载当前本地/缓存列表，只有首次打开 Token Selector 时才 revalidate 远程数据。Liquidity 若复用 token registry，只能在其懒加载路由内部请求。Solana 同样在首次打开 Token Selector 时刷新，不在 App、Shell 或钱包探测阶段请求。

### 5.2 代币榜单

- 共享客户端提供按 chain id 获取完整已校验榜单快照的接口。
- 解析阶段保留 `visible`、状态、详情、内盘标记及所有链接数组，不解析 HTML。
- 额外提供纯函数选择器返回 `visible=true` 且仍存在于当前可见 token list 的条目。
- 本期不在 EVM 或 Solana 页面调用榜单查询，不创建 UI 状态。

### 5.3 Banner

- 共享客户端提供全局 Banner 快照接口。
- 即使后端承诺已清理过期项，前端选择器仍只返回 `visible=true` 且 `expiresAt` 晚于当前时间的记录。
- `imageUrl` 基于静态数据 `baseUrl` 解析；HTTPS 外链 `linkUrl` 保持原值，根路径 `linkUrl` 保持应用站内路径。
- 本期不替换 `SwapBannerPlaceholder`，不在 EVM 或 Solana 页面请求 Banner。

## 6. 校验和安全

- 所有远端 JSON 先作为 `unknown` 处理，禁止直接类型断言为业务模型。
- 资源 entry 的 hash 必须与 URL 文件名及实际响应字节一致。
- SHA-256 校验在安全上下文优先使用 `SubtleCrypto`；非安全 HTTP 局域网开发地址缺少该 API 时使用本地 fallback。fallback 只保证既有内容寻址校验可执行，不会把 HTTP 变为安全传输，生产部署仍必须使用 HTTPS。
- 只接受后端契约定义的根路径和图片扩展名，不允许资源 URL 改写 origin。
- EVM token list 拒绝零地址；原生币继续由内置常用代币提供。
- Solana mint 使用现有 `isSolanaPublicKey` 能力验证，拒绝内部原生 SOL 占位值。
- 排名链接按允许 host、HTTPS、无 userinfo 规则校验；Banner 跳转允许 HTTPS 或安全站内根路径。
- last-known-good cache 只有在完整校验成功后更新，错误响应不得污染当前缓存。

前端只验证下载到的 JSON 原始字节 hash，不重复下载并 hash 图片；图片字节、格式、尺寸和 immutable metadata 属于后端发布契约。浏览器通过内容寻址 URL 获取图片，图片加载失败使用现有视觉 fallback。

## 7. 错误处理与可观测性

- 数据错误对交易流程降级而不是阻断：代币列表回退本地/旧缓存，榜单和 Banner 回退旧缓存或空快照。
- 对外返回可区分 `disabled`、`fresh`、`cached`、`stale` 的结果来源，便于未来 UI 决定是否展示状态。
- Abort 不记录为数据错误；开发环境可通过现有 dev event log 记录资源类型、chain id、revision、hash、来源和失败阶段，不记录完整 payload。
- 不新增用户可见错误文案和 i18n key。

## 8. 测试与验收

单元测试覆盖：

- baseUrl 为空时零请求；尾部斜杠规范化和跨 origin/path 拒绝；
- Manifest 与三类 payload 的合法、非法、超限、错误版本和 hash 不匹配；
- fatal UTF-8、重复地址、`visible`、榜单链接、Banner 过期过滤；
- in-flight 合并、60 秒 revalidation、Abort 和 8 秒超时；
- last-known-good 缓存原子切换、损坏缓存清理和不同 baseUrl 隔离；
- EVM/Solana 转换及“内置常用代币 > 远程可见代币 > 用户导入代币”优先级；
- Swap/Solana 页面只在打开 Token Selector 时触发远程刷新，失败不清空列表或重置已选币对；
- 排名和 Banner 没有进入页面渲染，也没有进入 App 首屏 chunk。

合并前执行：

```text
pnpm run test:unit
pnpm run check:i18n
pnpm run build
pnpm run check:first-screen-runtime
```

最终以 `pnpm run check` 通过为验收门槛；有可访问测试环境后，再使用浏览器验证 Manifest revalidation、内容寻址资源缓存、图片加载和跨域配置。

## 9. 非目标

- 不实现代币榜单或 Banner UI；
- 不新增路由、导航、弹层、卡片、轮播、样式或 i18n 文案；
- 不在前端实现后端发布、回滚、图片尺寸或 S3 metadata 校验；
- 不恢复旧 `/token-list/manifest.json`、RouteFi `/v1/tokens` 或同源代理；
- 不新增状态管理库、schema 校验库或请求库；
- 不预取未来 5 条链的数据。
