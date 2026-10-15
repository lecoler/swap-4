# 后端池管理与候选路线服务开发方案

状态：**开发设计，尚未实现、部署或切换前端**。依据 2026-10-15 当前分支代码及用户确认编写。本文是本次新增开发的方案入口；完成开发后将已落实的契约移入对应架构文档，删除过时计划，不长期维护双份规则。

## 1. 目标与约束

将前端找池、池身份核验、链上状态读取、粗筛、按金额进一步筛选及候选路线组合迁到后端。前端继续负责实际金额下的 PathQuoter 报价、账户/收款人上下文、测税、授权及交易提交。

- 保留现有 `/graph/*`、`/pools/quote`、`/pools/quote2`、`/pools/quote3`、`/market/*`、`/health`、`/v1/health` 的路径、参数、响应、来源过滤、缓存及错误契约；旧前端继续使用。
- 新接口使用 `/v2/*`，新接口成功业务结果缓存最多 **5 秒**，相同条件跨用户共享，命中不续期，相同在途任务合并。数据库持久身份与认证有效期不是业务响应缓存。
- 继续保留全站 32 个业务请求并发保护，不恢复每 IP 每分钟 60 次限制，不另加第三方 API 的固定每分钟发送额度。
- 用户已选择**免钱包短期会话及防滥用保护**；不要求钱包登录、签名、额外页面或 Cloudflare Turnstile。
- **用户不能修改 CDN 配置**。新功能不得以修改 CDN、透传 Cookie、新增认证头或可信客户端 IP 为成立前提。
- 不新增全节点、全链事件索引器、Redis 集群或消息队列。首期使用现有服务器、现成 RPC 节点、独立 Node 服务及本机数据库。
- 筛选只影响本次候选集合，不删除已验证池档案，不改变旧接口返回的有效池数量。候选范围内最佳与全链全局最优分别表述。
- 当前任务仅产出设计与文档；服务安装、真实配置同步、压测和部署需进入后续实施阶段。

## 2. 已核对的现状与复用入口

| 能力 | 当前入口 | 迁移方式 |
| --- | --- | --- |
| 多来源采集、light/full、共享与取消 | `src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine.ts`、`providers.ts` | 提取可运行在 Node 的采集核心，替换浏览器传输和主线程桥接 |
| 来源解析、身份合并、查询范围、粗筛 | 同目录 `identity.ts`、`scope.ts`、`selection.ts`、各 provider | 复用字段校验与规则，不重新解释 fee、PoolId 或美元深度 |
| 本地模板、静态池目录、身份缓存 | `src/ecosystems/evm/domains/swap-aggregator/candidate-discovery.ts`、`pool-catalog.ts`、`pool-identity-cache.ts` | 共享纯身份与探测逻辑，以数据库替换 IndexedDB 存储适配层 |
| 身份补齐、链上状态共享 | `src/ecosystems/evm/features/swap/modes/swap-aggregator/source-discovery.ts`、`identity-snapshots.ts` | 分离 UI 生命周期与读链编排，复用 CandidatePools 的批量分页入口 |
| 深度及金额筛选 | 同目录 `candidate-selection.ts`、`amount-route-selection.ts` | 在固定输入快照下迁移并做一致性比较 |
| 路径枚举与约束 | `src/ecosystems/evm/domains/swap-aggregator/route-enumeration.ts`、`route-policy.ts` | 后端和前端共用纯规则、版本与序列化契约 |
| 实际报价 | 同目录 `client.ts` 的 `search/searchBatch` | 留在前端，新增消费后端路径的入口，保留 Gas 续报与真实完成状态 |
| 节点选择与健康信息 | `src/ecosystems/evm/domains/rpc/rpc-selector.ts`、`rpc-health-store.ts` | 复用判定概念，移除浏览器配置、UI 状态及定时器耦合，在服务器重新测量 |
| 后端数据缓存与在途合并 | `backend/shared/cache.mjs` | 复用过期、不续期、取消引用计数等语义，补充池级批处理合并 |

当前来源包含 DEX Screener、GeckoTerminal、Graph、Transit、Pancake、quote3 币对线索、Robinhood Pools、GoPlus、Honeypot；**逐链启用范围以现有 Profile 为准**。PGP 只有本链 V2 探测，无 Worker HTTP 池来源。quote3 只提供币种连接线索，不能作为已验证池身份；Transit 采样路线也不是完整池目录。详见 [池来源](pool-sources.md)。

当前粗筛有每币对 8 池、端点缺身份线索 8 个、币序列 8 条等预算；完整金额筛选基础 8 条路线，未知/特殊端点最多增加 8 条，全局最多扩展 20000 条边。`largestPoolIds` 流程和金额筛选流程不同，不能把旧的“最大池”说明当作当前唯一行为。

当前后端以 Nginx + Node 固定上游反代为主，没有上述共享池数据库和候选路线服务。服务器历史资源快照为 4 vCPU、约 7.55 GiB 内存、可用内存约 2.66 GiB，磁盘可用约 9.46 GiB；**这些不是当前容量保证**，实施前重新核验，见 [服务器信息](../../../backend/server.md)。

## 3. 架构与进程边界

```mermaid
flowchart LR
    UI[前端选币与金额] --> AUTH[无感计算挑战与短期会话]
    AUTH --> API[新 v2 接口]
    API --> ROUTES[候选路线服务]
    ROUTES --> PM[池管理模块]
    PM --> DISC[找池服务]
    DISC --> HTTP[现有第三方来源]
    PM --> RPC[RPC 查询调度]
    RPC --> READ[现有身份与快照合约]
    PM <--> DB[(SQLite 已验证池档案)]
    PM <--> CACHE[状态缓存与在途合并]
    ROUTES --> RESULT[池表与候选路径]
    RESULT --> PQ[前端批量 PathQuoter]
    PQ --> BEST[当前金额下已评估候选的最佳结果]
```

拟新增 `muskswap-candidates` 服务，仅监听 `/run/muskswap-candidates/api.sock`，由现有 Nginx 转发 `/v2/*`。旧 `muskswap-transit`、Graph 和市场转发进程路径不变；不新开公网端口。新旧接口仍属于同一个全站 32 并发保护域。

新服务由 HTTP/异步 I/O 主线程、一个数据库工作线程、一个金额筛选工作线程组成；线程数和内存预算可配置。只读筛选不得同步占住接入线程。首期单实例，进程内缓存与 single-flight 全局共享；以后增加实例前必须重新设计跨实例合并和会话状态，不能直接启动多个副本并声称全站只回源一次。

建议代码边界：

```text
backend/candidates/       新服务入口、认证、接口、请求编排
backend/candidates/pools/ 池管理、数据库、状态缓存
backend/candidates/rpc/   服务端节点选择、批量读取和调度
backend/candidates/jobs/  来源采集、活跃池刷新、有界任务队列
src/shared/pool-routing/  拟提取的纯身份、范围、筛选、路径及 DTO 核心
```

以上为拟新增目录。共用核心不能导入 UI、钱包、浏览器存储或前端私有配置；链 Profile 和部署配置从现有事实源生成可用于 Node 的公开配置，不手抄两套合约地址。后端独立构建可复用仓库现有 TypeScript/viem 工具链；新增运行依赖与部署包清单显式核验，不影响旧服务现有仅使用 Node 内置模块的部署方式。

## 4. 找池与池管理

### 4.1 找池服务

1. 先查询已验证数据库、静态目录及已有币对连接，再合并当前 Profile 允许的来源和本地探测。
2. 保留当前普通币/常用币/热门币、固定首尾腿、来源适用链和协议范围，不扩大为任意地址全链扫描。
3. 多来源可以并发，同源分页顺序执行；使用共享任务和总期限。一个来源失败不丢弃其他来源，但必须记录部分覆盖。
4. Graph、Transit、Pancake、quote3 优先调用后端内部读取/解析模块；不通过公开域名绕 CDN 调用自己，不绕过原来的 Key 管理、单次超时和缓存契约。
5. DEX/Gecko 沿现有 Worker 失败恢复语义执行，最多一次 429 恢复且必须落在任务剩余期限内，不新增固定 300/30 次每分钟限频。旧市场反代仍原样透传错误，不在旧接口引入重试。
6. 每次发现结果缓存最多 5 秒；长期身份不代表已经完成本轮发现。数据库命中不能永久压制新 fee、新池或模板补探。

### 4.2 身份与状态分开

| 数据 | 存储与身份键 | 更新方式 |
| --- | --- | --- |
| 池档案 | SQLite；链 + 协议 + Factory/Manager + 池地址/PoolId | 首次核验、身份补齐、配置变化时增量更新 |
| 代币元数据 | SQLite；链 + 地址，记录精度依据与验证时间 | 缺失时读取；来源给出的精度仅作线索，冲突重新核验 |
| 来源线索/观察 | 有界内存暂存；入库只保留与已验证池关联的必要最新记录 | 记录来源、指标单位、原始观测时间，不保存逐笔行情 |
| 储备、活跃 L、价格、tick、当前费率、活跃 Bin | 内存；池身份 + 配置版本 + 快照标识 | 按需批量更新，不每 5 秒向数据库写入一份深度 |
| 币对连接 | 从已验证池建立链/币对索引 | 新身份入库后更新；连接证据与当前流动性分别处理 |
| 候选路线 | 内存；完整请求语义 + 规则/部署/图/状态版本 | 不同用户相同输入复用；不同金额复用池状态后重新筛选 |

建议表：`schema_migrations`、`pools`、`tokens`、`pool_observations`。`pools` 保存完整且已核验的协议身份、`verifiedConfigRevision`、发现/验证时间和来源关联；币对建立无方向索引，路线请求保留交易方向。V4/Infinity 必须保存可重算身份的完整 Key，动态标记与当前费率分列，未知字段使用空值，不伪造为 0。链上大整数使用十进制字符串，精确运算使用 BigInt。

身份状态使用 `pending/verified/conflict/unsupported`；动态读取状态使用 `fresh/stale/read_failed`，可用深度由协议规则解释。来源没有返回某池不表示池已撤销，RPC 超时不表示零流动性，集中流动性池当前活跃 L 为零也不能一概解释为池已永久删除。按既有协议逻辑判断本轮可用性，保留之后重新读取的机会。

### 4.3 存储与维护

首期建议 SQLite WAL，适合当前单机池身份目录；写入串行、短事务、参数化 SQL、按身份 UPSERT，不在事务中等待 HTTP/RPC。WAL 支持读写并行，但同一时刻仍只有一个写入者，不能把它当作无限写入能力，见 [SQLite WAL](https://www.sqlite.org/wal.html)。

优先验证当前 Node 24 的 `node:sqlite`；`DatabaseSync` 是同步 API，应放在数据库工作线程中。实施时核对服务器确切 Node 小版本及 API 状态，不因“Node 24”就假定所有接口已稳定；备份使用该版本支持的在线备份能力或停写后完整复制，不能只拷贝正在使用的主数据库文件而遗漏 WAL。参考 [Node SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)。

数据库拟置于 `/var/lib/muskswap-candidates/pools.sqlite`，与代码 releases 分离，目录 0750、文件 0640，仅服务用户可访问。发布不覆盖数据库；结构迁移编号、上线前备份、恢复演练必须覆盖 WAL 一致性。优先使用可向后兼容的增量迁移，回滚代码不得要求先破坏性降级数据。

默认只在用户请求时刷新；对刚被使用且仍有需求的池，可在独立低优先级预算内合并预热。无人订阅、没有受控预热租约时停止后续任务；不进行全库定时扫描。冷池保留身份但不消耗持续 RPC，数据库维护按磁盘阈值与明确保留策略执行，不静默删池来维持报价速度。

## 5. RPC 查询模块

- 每链维护服务端节点列表，依据服务器实际延迟、错误、链 ID、区块滞后及批量 `eth_call` 能力选择。复用现有公开配置中的链定义，私密 RPC URL/Key 由部署程序加载，不进入前端包、日志或 API 返回。
- 只开放服务内部已配置合约的读取能力；客户端不能提交 RPC URL、任意调用地址/方法或 calldata。不对外新增通用 RPC 反代。
- 优先复用当前 `readPoolPage/readSnapshotPage/readInfinityPage` 与 Multicall3 编排，遵守部署能力标志和既有 Gas 游标，不改为逐池一个 RPC。
- 池级调度器先复用 fresh 状态、认领未在途的池，再把新任务合并为批次；两个不同币对请求重叠的桥池也只能有一个状态读取 owner。取消单个请求只释放该消费者，不能取消其他用户仍需要的批次。
- 故障切换只用于网络故障、超时、节点容量或明确不兼容；确定性合约回退不通过不断换节点重试掩盖。单批至多一次备用节点尝试，必须落在业务总期限内；上游 429 保留来源状态和等待信息。
- full 模式为一次状态刷新批次选择明确区块，相关分页及备用节点尽量使用同一块；节点无法读取该块时终止该批或重新生成一份新快照，不能把混合结果标成同块。
- 跨请求可复用仍有效但区块不同的池快照，结果必须携带区块范围及 `mixedBlocks=true`。只有实际同块时才报告单一快照区块。前端最终 PathQuoter 仍按现有最新状态报价，不宣称与候选快照或各续报批次同块。

## 6. 筛选与缓存语义

### 6.1 先迁移行为，再调整策略

第一版先保持来源粗筛、身份校验、深度解释、金额估算、特殊候选保留、路径预算与当前前端一致。EI 使用输入币最小单位金额，EO 使用输出币最小单位金额；输出路径两者都按 tokenIn → tokenOut 正向排列。

保留最大 4 个交换跳数、固定首尾腿计入交换跳数、原生币包装不计交换跳数、不重复币和池、常用币/非常用端点规则。不能把前端“known 快速路径最多 8 条”的入口直接套在后端 full 列表上，导致结果被再次截断。

“相同 fee 选择代表池”可作为之后的独立策略版本验证，不能在迁移时无测量地叠加：同币对、可比较协议与费率模式分组，Hook/动态费/特殊内盘保留独立候选，不跨不同单位直接比较储备或 L。较大池不保证对所有金额更优；策略必须对固定快照和实际金额区间比较入选集合与 PathQuoter 结果。数据库仍保留所有通过验证的身份。

当前估算对 Hook、Infinity、未知费用/税上下文不假装具备精确模型；保留既有特殊路径名额。后端不接收任意 HookData。账户或收款人影响只在最终报价使用；需要这些信息才能保证筛选正确的协议，使用保守候选规则或暂不在 capability 中启用，不能忽略上下文后宣称完全等价。

### 6.2 固定腿与内部市场

客户端只提交固定腿的**语义线索**：方向、输入输出币、池/市场身份。后端通过本链部署、来源配置及已有分类器/Reader 核验并生成固定腿；不接受客户端指定 Adapter、Spender、Router、执行 calldata 或权限。

先核对现有 `prepare` 流程中哪些内部腿需要金额转换或 `FixedRouteQuoter` 读取。后端能够用已配置只读能力复现时再开放该能力；无法复现的链/市场返回明确不支持，不把普通段金额当完整交易金额。首期 BSC 普通池可先灰度，固定腿/内盘/子母币验收通过后逐项开放；旧前端路径在此期间继续服务。

### 6.3 五秒共享缓存

| 层 | 键的必要部分 | 有效期与共享 |
| --- | --- | --- |
| 来源 HTTP 数据 | 提供者 + 完整路径/参数/请求体语义 | 新服务最多 5 秒；旧接口保留各自原键语义 |
| 找池任务 | 链 + 有序币对 + 普通部分端点/固定腿范围 + 来源配置版本 | 与金额、EI/EO、会话无关；返回身份/覆盖的结果最多 5 秒 |
| 状态快照 | 链 + 完整池身份 + 部署/读取版本 + 实际区块信息 | 最多 5 秒，并受已有链状态有效期约束 |
| 路线结果 | 链、币对方向、金额、EI/EO、固定腿、阶段、影响筛选的上下文、规则/配置/图/状态版本 | 相同语义跨用户共享，最多 5 秒且不超过依赖状态有效期 |

鉴权必须先于缓存命中判断；会话 token 不进入公共数据缓存键，也不随缓存值保存。Origin 只用于访问控制，公开候选数据不按 Origin 分区；以后若加入个性化筛选，所有影响结果的参数必须进入键，不能继续盲目跨用户共享。

`expiresAt = min(结果生成时间 + 5000ms, 所有参与筛选状态的有效期)`；读取发起时间、上游观测时间与结果生成时间分别记录。命中不刷新 `dataAsOf`，从上游缓存获得数据也不当作刚读取。前端当前部分链的状态软有效期短于 5 秒，迁移不得暗中延长；5 秒是上限而非保证每次复用满 5 秒。

成功且非空的 partial 结果可以在原依赖有效期内缓存，但必须保留 partial/来源失败/筛选标记；刷新获得新身份或状态后使旧图版本失效。错误、不可用结果和空候选不做成功缓存，不把来源失败、超时或队列溢出包装成空池。容量淘汰/重启可以提前失效，不使用过期状态提供 full 筛选。

## 7. 新接口契约

### 7.1 路径与认证封装

接口基础地址继续是 `https://api.muskswap.club`。所有新业务 POST 使用 JSON，客户端设置 `credentials: 'omit'`；会话凭据通过正文中的 `auth.sessionToken` 携带。此字段只存在于 HTTPS 请求，不放 URL，不写日志、数据库、错误、缓存或埋点。选择正文封装是为了兼容当前无法修改的 CDN，不是 OAuth 协议实现。

| 接口 | 用途 | 会话 |
| --- | --- | --- |
| `GET /v2/capabilities` | 当前已验收启用的链、协议、固定腿能力、规则/部署版本及请求格式版本 | 不需要；纯本地元数据 |
| `POST /v2/auth/challenge` | 获取一次性计算挑战 | 不需要；受容量保护 |
| `POST /v2/auth/session` | 提交计算证明，换取短期会话 | 不需要；必须通过一次性挑战 |
| `POST /v2/auth/revoke` | 撤销本会话 | 需要 |
| `POST /v2/pools/discover` | 选币后的可选预热，返回已核验身份及发现覆盖 | 需要 |
| `POST /v2/routes/candidates` | 按实际金额返回筛选后的具体候选路线 | 需要 |
| 相应 `OPTIONS` | 来源/方法/Content-Type 预检，本地 204 | 不需要，不做找池/RPC |

不提供全库导出、任意池批量读、任意 RPC、数据库管理或主动刷新接口。`discover` 不是 `candidates` 的强制前置调用；后者可一次完成全流程，避免额外串行 HTTP。

`capabilities` 返回 `{schemaVersion, chains:[{chainId, configRevision, policyRevision, protocols, boundaryKinds, maxHops, enabled}], auth:{mode:"anonymous-pow-session", transport:"json-body"}, limits:{requestBytes,responseBytes,cacheMaxAgeMs}}`。仅列出已验收能力，不暴露 RPC、Key、内部地址或未启用部署。读取该端点不会创建会话或触发上游。

### 7.2 请求

以下为新契约示例，不是线上请求结果；`<短期会话>` 是说明占位符，不能写入前端固定配置。

```json
{
  "auth": { "sessionToken": "<短期会话>" },
  "request": {
    "schemaVersion": 1,
    "configRevision": "<capabilities 中的链配置版本>",
    "chainId": 56,
    "tokenIn": "0x55d398326f99059ff775485246999027b3197955",
    "tokenOut": "0xc1e1ffea92c932eb0ff6c74fae43db477abc9165",
    "tradeType": "EXACT_INPUT",
    "amount": "1000000000000000000",
    "stage": "full",
    "boundaries": { "first": null, "last": null }
  }
}
```

- `amount` 为正十进制 uint256 字符串，EO 表示希望收到的输出币数量，不按显示小数解析；拒绝指数、负数、溢出及不规范表示。
- 原生币用零地址；身份排序与 native/wrapped 的语义转换分开处理，不能把同币显示别名当成相同池身份。
- `stage` 为 `fast/full`。fast 优先给已核验身份可形成的少量路径，不承诺完成深度筛选；full 使用有效状态做完整金额预筛。金额变化且数据新鲜时可以直接 full，不重复预热。
- `boundaries` 每端最多一条；结构为 `{kind: "pool" | "market", tokenIn, tokenOut, reference}`。reference 是本链池/市场身份线索，不是可执行数据；完整身份不足由后端按预算补齐。首尾连接、协议、市场归属和方向全部核验。
- `configRevision` 必须与服务端当前启用版本一致，不允许客户端自定跳数、fee 白名单、来源预算或禁用安全校验。
- `discover` 使用相同封装及链/币对/固定腿/版本字段，不接收金额和 EI/EO；池状态读取由后续候选需求驱动，避免为了预热提前读取全图深度。
- 请求正文上限初始 8 KiB，拒绝未知字段、过多固定腿、非法地址和不支持组合。token 精度由服务器可信元数据/必要的 RPC 解析，不接受任意精度覆盖。

### 7.3 响应

`candidates` 返回以下字段；大整数/区块号为字符串，时间为 UTC 毫秒整数。完整 JSON Schema 和前后端类型作为第一阶段代码交付，以下字段语义固定：

| 字段 | 语义 |
| --- | --- |
| `schemaVersion`、`configRevision`、`policyRevision` | 序列化、链部署/协议配置及筛选版本 |
| `requestHash` | 不含认证的规范化请求摘要，前端校验迟到结果 |
| `collectionId`、`graphRevision`、`snapshotRevision` | 来源采集、候选图及依赖快照的版本；是公共结果标识，不是凭据 |
| `chainId`、`tokenIn`、`tokenOut`、`tradeType`、`amount`、`stage` | 回显已验证的业务语义，不回显整个原始请求 |
| `status` | `ready`、`partial` 或 `no_route_in_scope` |
| `generatedAt`、`dataAsOf`、`expiresAt` | 生成时间、实际参与筛选数据的保守时间、可复用截止 |
| `stateRange` | `minBlock/maxBlock/mixedBlocks`；fast 没有快照时为 null |
| `pools` | 去重后的已验证身份表，只有入选路径引用的池；不包含来源原始响应 |
| `routes` | `{id, legs}`，每腿含 `kind: pool/wrap/market`、表索引或经验证的市场引用、tokenIn/tokenOut |
| `coverage` | `collectionSettled`、`discoveryComplete`、`stateComplete`；均针对当前配置范围，不表示全链所有池 |
| `selection` | `pruned`、`depthFiltered`、`amountFiltered`、筛选前后池/路径数量及固定原因码 |
| `warnings` | 有界的服务自身分类码，例如来源部分失败；不含上游 msg、URL、Key、堆栈 |

池表统一使用 `v2/v3/v4/algebraV1/infinityCl/infinityBin` 协议名。通用字段为链、协议、`sourceId`、池地址/PoolId、币对与精度；`sourceId` 指项目配置的 Factory/Manager 来源，不是 HTTP 数据提供商。协议字段保存完整 PoolKey/InfinityKey，包括 Manager、Hook、tickSpacing/binStep、注册位图及静态/动态费模式，当前费用与身份中的 fee 分列。缺失未知状态不填零；不返回 ticks 明细、Adapter、Spender、执行器或交易 calldata。

快照状态由后端用于筛选，默认不在响应重复返回整图储备。前端根据池身份和本地可信链配置重新绑定 Adapter、HookData、固定腿及账户上下文后调用 PathQuoter，不直接执行后端给出的任意地址/字节串。

路径腿的基础 DTO 如下，具体协议池表由现有身份类型的 JSON 表示生成，不新增含糊的数字协议枚举：

```typescript
type RouteLegDTO =
  | { kind: 'pool'; poolIndex: number; tokenIn: string; tokenOut: string }
  | { kind: 'wrap'; action: 'wrap' | 'unwrap'; tokenIn: string; tokenOut: string }
  | { kind: 'market'; marketIndex: number; tokenIn: string; tokenOut: string };
type RouteDTO = { id: string; legs: RouteLegDTO[] };
```

`poolIndex` 引用 `pools`，`marketIndex` 引用可选 `markets` 已核验市场表；`markets` 每项包含本链配置的 `platformId`、市场地址、币对及固定腿位置，不包含 Adapter/Router/calldata。没有市场腿时该表为空。索引必须有效，所有腿连续且端点与请求一致；`id` 由完整池/市场身份、方向、顺序和规则版本确定，不能以数组索引作为长期身份。

`selection` 的数量字段明确为 `discoveredPoolCount/verifiedPoolCount/selectedPoolCount/expandedStateCount/selectedRouteCount`，并带 `reasons` 枚举。现有 beam 搜索没有穷举所有路线，因此不伪造“全量路线总数”；评估策略变化时记录可重现搜索输入及上述计数。

`discover` 返回同类版本/时间/coverage 与有界池身份表，没有 `routes`、数量估算或成交报价。尚未核验的线索只计数，不伪装成可执行池。

### 7.4 首报、完整结果和失效

第一版使用普通 JSON 响应，不依赖 CDN 流式透传、WebSocket 或 SSE。前端需要首报时可先 fast，随后至多一次 full；两者在后端共享同一币对采集与读池任务。fast 结束后只允许在原采集期限和受控预热预算内继续，不能因为返回响应就建立永久后台任务。

后端根据请求语义自动关联任务，不要求前端轮询 collectionId。正常刷新直接使用当前 full；切币/换链/改金额后，前端按 requestHash 隔离迟到结果。旧身份图不能让 full 跳过金额筛选。full 超时可以返回已经具有有效路径的 partial，不能声称已完成所有来源/状态读取。

`no_route_in_scope` 只用于本次配置范围已结束且必要读取可判断、没有入选路径的情况；所有来源失败、关键状态未知、预算未完成且没有路径时返回错误，不返回成功空列表。full 的 `stateComplete=true` 也不等于前端已经完成 PathQuoter；后者继续由真实报价结果维护。

### 7.5 错误与重试

| HTTP | 新接口自身错误码与行为 |
| --- | --- |
| 400 | `INVALID_REQUEST`，不得请求上游 |
| 401 | `SESSION_REQUIRED/SESSION_EXPIRED`，前端合并一次重新建会话，原业务请求最多重放一次 |
| 403 | `ORIGIN_DENIED/SESSION_REVOKED/CHALLENGE_INVALID`，不自动绕过认证或转到旧接口 |
| 409 | `CONFIG_MISMATCH/CHALLENGE_USED`；配置不匹配刷新能力信息，不能反复以旧参数重试 |
| 413 | `REQUEST_TOO_LARGE` |
| 422 | `CHAIN_UNSUPPORTED/BOUNDARY_UNSUPPORTED/PROTOCOL_UNSUPPORTED`，不猜测可用能力 |
| 429 | `BUSY/SESSION_BUSY/AUTH_BUSY/UPSTREAM_RATE_LIMITED`，返回适当 `Retry-After`；未给出上游等待值时不伪造它 |
| 502 | `UPSTREAM_FAILED`，必要上游异常且无法形成结果 |
| 503 | `DEPENDENCY_UNAVAILABLE`，数据库、节点或必要配置不可用 |
| 504 | `CANDIDATE_TIMEOUT` |

正文统一 `{error:{code}, requestId}`，仅服务端固定枚举，不透出 msg/details 或第三方原文。新聚合接口涉及多个来源，不机械地用某一个来源 429 覆盖已有有效候选；有效 partial 可以返回 200 并携带分类码。旧单来源反代仍按旧契约透传 429/500 等状态，市场错误正文为空。

新接口成功/失败均 `Cache-Control: no-store`，浏览器/CDN 不缓存；5 秒公共数据缓存仅位于服务内部。服务自行产生的容量拒绝可给 `Retry-After: 1`，总期限内不无限重试。

## 8. 认证与防滥用

### 8.1 参考依据与能力边界

用户提供的 [Uniswap 页面](https://app.uniswap.org/swap?chain=bnb&inputCurrency=BNB&outputCurrency=0x8d4a7d874cf7d1ec3f209364b7ed073fe889c931)已打开核对。公开 UI 不能证明服务器如何判定合法客户端；本次未抓取登录凭据、会话 token，也未确认该页面本次实际触发哪种挑战。

进一步核对 Uniswap 官方公开仓库，固定参考版本 `6f54d9a474a6036e7043ed52f2a9359003c96c9c`：

- [SessionService](https://github.com/Uniswap/interface/blob/6f54d9a474a6036e7043ed52f2a9359003c96c9c/packages/sessions/src/session-service/createSessionService.ts) 包含初始化、获取挑战、校验会话流程。
- [Hashcash solver](https://github.com/Uniswap/interface/blob/6f54d9a474a6036e7043ed52f2a9359003c96c9c/packages/sessions/src/challenge-solvers/createHashcashSolver.ts) 支持 SHA-256 计算挑战及 Worker 计算。另有 Turnstile 实现，不代表本项目必须采用。
- [Web session provider](https://github.com/Uniswap/interface/blob/6f54d9a474a6036e7043ed52f2a9359003c96c9c/packages/api/src/provideSessionService.web.ts) 使用浏览器凭据；这依赖它自己的 CORS/网关条件，不能直接复制到当前 MuskSwap CDN。
- 官方面向开发者的 [Trading API Key](https://developers.uniswap.org/docs/trading/swapping-api/faqs) 与浏览器会话是不同机制；不能把打进前端包的固定 Key 当作秘密。

本项目借鉴“计算挑战 + 短期会话 + 服务端资源控制”的思路，不照搬其协议或默认难度。**这是匿名客户端的访问准入及成本控制，不是钱包身份、人类证明或官方网页不可伪造证明。** 脚本可以完成计算、伪造 Origin；token 被复制后也可能在到期前复用。目标是阻止裸 URL/无凭据调用、提高批量申请成本、隔离和撤销滥用会话，并为最坏负载设置边界。

旧接口因兼容要求仍不强制新认证，调用者仍可能使用旧数据接口自行组合路线。新方案保护新增候选计算服务，不承诺旧接口同步获得强认证；旧接口下线/改认证属于以后单独迁移。

### 8.2 无需 Cookie 或 CDN 改动的流程

1. 前端在首次需要新候选服务时，合并发起一次 `POST /v2/auth/challenge`，正文 `{schemaVersion:1}`。后端先核验真实 HTTP Origin、正文大小与认证容量，再生成随机 challengeId/nonce，并保存难度、过期时间、用途和 Origin。
2. 返回 `{challengeId, algorithm:"sha256", nonce, difficultyBits, expiresAt}`，有效期初始 60 秒。随机值由服务器密码学随机数生成，客户端不能指定/降低难度。
3. 前端专用 Worker 搜索计数器，使下式 SHA-256 摘要的前 `difficultyBits` 位为 0：`UTF8("muskswap-pow-v1\n" + challengeId + "\n" + nonce + "\n" + counterDecimal)`。字段格式固定，nonce 使用无填充 base64url，计数器是规范十进制 uint64；提供跨端测试向量。
4. `POST /v2/auth/session` 提交 `{challengeId, counter}`。后端使用保存的参数验证，不接受客户端提供的难度/过期时间/Origin；校验成功后原子消费 challenge，签发 32 字节随机不透明 token。
5. 返回 `{sessionToken, expiresAt, scope:["pools:discover","routes:candidates"]}`。会话初始绝对寿命 10 分钟，服务器只保存 token 摘要、Origin、scope、失效时间与资源计数；浏览器仅在内存中保存明文 token。
6. 后续请求使用正文 `auth.sessionToken`，服务端每次先核验会话再访问公共缓存；无自动 Cookie，不用 localStorage/URL/固定前端 Key。401 时多个请求共用一次重建会话流程，原请求最多重放一次。
7. `POST /v2/auth/revoke` 撤销当前 token；服务重启会使内存会话失效，客户端正常重建。续期重新完成挑战，不提供无限续期凭据，也不能清空仍在运行的并发计数来重置预算。

`revoke` 请求为 `{auth:{sessionToken}}`，成功返回 204；其他受保护 POST 均使用 `{auth,request}`。会话/挑战标识统一为 base64url，输入严格限制长度和字符集。验证证明前检查剩余会话容量，在同一原子状态转换内完成消费与签发，避免容量不足时误消费合法挑战。

建议初始难度测试范围为 16～20 bit，上限先锁 20 bit；这些是压测起点，不是已测耗时。目标是正常设备后台短时完成，低端手机需要单独测量。一次求解最长 3 秒，到期可取消，显示轻量重试状态；不无限占用 CPU、不自动开多个计算 Worker、不因低性能静默免验。Hashcash 是成本而不是安全强度，难度调整必须同时看移动端体验与脚本吞吐。

局域网 HTTP 开发页不能假定有 `crypto.subtle`。实现应复用/选择经过向量验证、可在普通 Worker 执行的 SHA-256 实现（核对现有 viem 哈希能力），并同时验证 localhost 与 `http://192.168.31.200:3000`；不为局域网新增生产免认证开关，不编写未经验证的密码算法。

挑战成功只消费一次，两个并发验证最多签发一份会话；重放返回 409。无效证明不会触发 RPC/来源调用，不反射提交值。认证存储满时拒绝新分配，不能清空重放记录或提前释放在途容量；过期记录分批回收。

### 8.3 CDN、CORS、日志与安全边界

当前事实见 [后端请求规则](../../../backend/README.md#请求规则)：Origin 可到源站；Referer/UA/Fetch Metadata 未完整透传，CORS 被覆盖为 `*`，不能信任 XFF。设计不要求改变这些条件。

- v2 默认 `credentials: 'omit'`、仅 `Content-Type: application/json`；令牌放 POST 正文，避免新增 Authorization 头的预检/透传依赖。所有 v2 变更使用 POST，不依赖 DELETE 方法放行。
- 源站继续精确核验三个生产 Origin 及现有 localhost/回环/局域网开发来源；会话绑定签发时 Origin，错误/缺失/null Origin 拒绝。来源头不是不可伪造的认证依据，只作为附加边界。
- 源站输出精确 CORS 和 `Vary: Origin`，但不能宣称 CDN 已保留它。无需凭据的请求可兼容目前 `*`；Cookie 凭据请求在该条件下不能成立，见 [MDN 凭据与通配符限制](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS/Errors/CORSNotSupportingCredentials)。
- v2 Nginx 禁止代理缓存，认证和业务全部 no-store；必须用真实域名验证不同挑战/不同会话不会得到缓存的 token 或业务授权结果。源站测试不能代替这项验收。
- 不记录正文、Cookie、认证头、token、挑战解或完整节点 URL；只记请求 ID、接口、阶段耗时、缓存类别、固定错误码及短期不可逆会话统计标识。错误响应不回显鉴权数据。
- 不对 IP 做硬绑定，避免移动网络换网与 NAT 误伤；不把 CDN 回源地址当用户。CSRF 防护依靠不使用自动凭据、JSON 正文、Origin 校验及不可预知会话凭据；XSS 仍可能读取内存 token，需要前端输入与脚本来源边界保持有效，参见 [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) 与 [CSRF 防护](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)。
- 新 scope 仅授权公共候选数据，不授权签名、资金、管理操作。自有域名的脚本也不能传任意上游 URL、RPC 地址、数据库表达式或执行 calldata。

**上线门槛：**现有 CDN 必须能在无需配置变更的前提下透传 v2 路径、JSON POST、Origin、完整正文与错误状态，且不缓存响应。若实测不满足，暂停 v2 发布并明确报告链路限制；不通过 URL token、公开静态 Key、关闭认证或信任请求体自报 Origin 绕过。旧接口继续工作。

## 9. 并发、刷新与成本控制

下表为首期可配置的保守起点，尚未经压测；实际部署前按服务器可用资源验证。并发保护与上游每分钟额度不是同一概念。

| 资源 | 起始预算 | 满载处理 |
| --- | --- | --- |
| 全站业务入口 | 沿用 32 | 原有 429 行为保持 |
| v2 正在处理的 HTTP 请求 | 全部 v2 合计 8，包含 auth/业务 | 429；仍计入全站预算，不另建无限通道 |
| 候选冷构建任务 | 全局 4、每链 2、每会话同时发起 2 | 合并已有任务优先，否则有界等待/429 |
| 候选待执行队列 | 16 项，排队最多 500ms | 超限 429，不无限积压 |
| 第三方 HTTP | 全局 4、单提供商 2 | 等待计入任务总期限，不增加每分钟限频 |
| RPC 批次 | 全局 4、每链 2 | 合并池读取，排队和切换均计入期限 |
| 金额计算 | 1 个工作线程，沿用 20000 次扩展上限 | 有界队列、可取消，不阻塞接入线程 |
| 背景预热 | 全局 1，复用上述预算，前台优先 | 主动让路；无活跃需求停止 |
| 挑战签发/验证 | 共享独立全局 20 次/秒、突发 20 的初始预算 | 429；仅保护认证成本，不恢复 IP 限频 |
| 未过期挑战/会话 | 4096 / 8192，限制总占用 | 拒绝新建，不丢失重放/在途状态 |

每会话冷构建计数按真实任务生命周期释放，断开连接不能提前释放仍执行任务的容量。更换匿名会话仍可能绕过单会话额度，所以全局/每链/每来源/CPU 预算是最终上限，PoW 只增加换号成本。必要的长期费用上限优先依靠供应商账户预算和监控，不承诺会话即可防住分布式攻击。

来源采集初始总期限 5 秒，与当前 Worker 保持；候选 full 总期限初始 8 秒，身份/状态读取尽可能和采集重叠，排队/分页/备用节点均计入。fast 使用已验证连接立即返回，等待窗口沿既有首报策略实测后确定，不声称冷请求必定毫秒完成。超时不缓存错误；只有可解释的有效 partial 可以返回。

新服务内存数据缓存初始总预算 128 MiB，响应上限 1 MiB；只返回入选路径引用的池。超限不得静默丢路线后标记完整，返回明确容量错误或已定义的筛选标记。进程总内存限制拟从 768 MiB 起验证；数据库及 WAL 达到 1 GiB 告警并限制新采集，磁盘不足进入有界降级，不自动删除已验证身份或其他服务文件。

## 10. 前端接入与旧接口并存

- 按链与能力开关启用 `backend-candidates-v2`，默认关闭。首先影子对比同一输入与快照，再灰度 BSC 普通池，之后扩展已验证协议、固定腿和其他链。
- 共用模块提取时旧前端仍走原路径，先做行为一致性测试。不能因后端上线直接删除 Worker、浏览器身份缓存或现有 provider。
- 新路径启用时前端不再并行重复完整找池/读深度；仍保留必要市场识别、可信配置绑定及 PathQuoter 实际报价。影子阶段的双读仅用于受控样本，不全量长期运行。
- 前端消费 v2 路线时检查请求/配置版本、身份、连通、固定腿和上限，不把后台结果直接塞进当前会截断为 8 条的 known 路径入口，也不重复执行完整金额预筛改变已返回列表。
- 明确支持新列表的 `search` 入口：继续按实际 `evaluated` 推进游标，保留单路线失败隔离、Gas 续报、受限路线独立重试及未完成标记，不修改现有合约协议。
- 401 只重建一次会话；403/429 不自动退回旧接口绕过保护。未启用的链/固定腿按前端 capability 直接选择旧流程；服务故障时是否降级由显式灰度开关决定，最多切换一次，不双路竞赛。
- 金额、账户、链变化仍隔离迟到报价；后端路线可以跨用户共享，最终报价/交易计划仍按原账户上下文隔离。
- 旧接口的 CDN、CORS、缓存与错误行为全部回归；新服务故障或回滚时只移除 v2 转发/开关，不改旧反代及其他 Java 服务。

## 11. 开发阶段与交付门槛

| 阶段 | 工作 | 验收与退出条件 |
| --- | --- | --- |
| P0 契约与基线 | 固化 DTO/JSON Schema、chain capability、快照/身份模型；记录当前候选行为及服务器资源 | 同一快照、输入和版本有可重现基线；确认固定腿/上下文依赖，不能只比较接口耗时 |
| P1 无感认证与最小 v2 接入 | 实现挑战、Worker 求解、会话、Origin、容量、body 凭据及 Nginx 独立路径 | 真域名及本地开发通过；无 CDN 改动；缓存命中前仍鉴权；旧接口回归通过 |
| P2 池管理与 RPC | SQLite/迁移/备份、身份索引、池级缓存、批量读链、节点调度 | 重叠币对共享桥池读取；新增/撤资/恢复/超时不混淆；备份可恢复 |
| P3 找池与候选服务 | 提取 provider/范围/筛选、绑定部署版本、fast/full 与阶段期限 | 固定快照与当前前端候选结果一致，任何有意策略差异单独列出；未支持固定腿明确拒绝 |
| P4 前端灰度 | BSC 普通池先接入，保留旧实现与能力分流 | 冷/热首报、完整报价、报价质量、RPC 次数和失败率达到基线门槛；无需新合约部署 |
| P5 扩展与发布 | 固定腿、内部市场及其他链逐项验证，执行部署/回滚演练 | 每项能力有真实读取及前端 PathQuoter 样本，通过后才能加入 capabilities；部署另行授权 |

不在 P1 前提设定“必须修改 CDN”。若 P1 真域名链路不满足，保留设计及本地成果，旧接口继续运行，不把未经验证的认证包装成已上线能力。

## 12. 验证清单与性能证据

优先复用 `package.json` 的 `test:backend:cache`、`test:backend:graph`、`validate:swap:pool-catalog` 和逐链来源验证，完善 `backend/scripts/test-proxy.mjs` 的新接口用例；必要的新测试跟随新模块，不再复制一套旧代理测量工具。当前文档任务不执行部署或生产压测。

| 类别 | 必须验证的场景 |
| --- | --- |
| 兼容 | 旧 Graph/quote/quote2/quote3/DEX/Gecko/K 线及两个健康路径保持原契约；旧前端无会话照常工作 |
| 认证 | 无 token、随机/过期/撤销 token、缺失/非法 Origin、跨 Origin 使用、已用/过期挑战、并发重复提交、修改难度、畸形大正文均按契约拒绝且不回源 |
| 匿名滥用 | 自动求解并申请多个会话的模拟客户端不能突破全局任务/RPC/CPU 上限；不以“curl 403”作为无法盗用的证据 |
| CDN/开发 | 三个生产来源、localhost、已确认局域网地址；不带 Cookie 和新认证头；OPTIONS/POST/error 正文透传；不同会话不被 CDN 缓存串用 |
| 缓存 | 用户 A/B 相同语义共享；不同金额只复用池状态；反向、EO、固定腿/配置变化隔离；到期并发只刷新一次；取消一个消费者不取消其他消费者 |
| 状态变化 | 新池、撤资、恢复、零活跃 L、读失败、旧区块节点、配置撤销、混合区块、已过期状态均有明确行为 |
| 路线与报价 | 固定快照比较池身份/入选集合、不同金额的 EI/EO、低费小池/大池、Hook/动态费/Infinity、四跳/固定腿/原生包装；用同一批 PathQuoter 比较输出与完成标记 |
| 压力 | 热门同币对、多个币对共享桥池、不同冷门币对、频繁改金额、上游慢/429、RPC 断开、SQLite 写锁；观察旧接口是否受影响 |
| 运维 | 服务重启、会话失效恢复、数据库迁移/备份/恢复、独立回滚、日志不含 token/正文/Key、磁盘与内存容量拒绝 |

记录每阶段耗时 p50/p95/p99：认证、找池、身份读取、状态读取、排队、金额筛选、序列化、前端首次报价和完整报价；同时记录缓存命中/在途合并、第三方请求数、RPC 批次数、池级实际读取数、候选前后数量、PathQuoter 调用次数、进程内存/CPU/事件循环延迟及数据库/WAL 增量。

首期验收目标：相同有效快照与请求下筛选结果一致；相同并发工作只执行一次；热请求不产生额外找池/RPC；真实域名认证可用且无 CDN 配置变化；旧接口错误率与延迟不明显退化。冷启动/首报和完整报价时延采用实测基线对比，不提前承诺固定毫秒数或并发用户规模。

## 13. 配置与后续维护

公开配置：逐链已验证能力、部署/规则版本、TTL 上限、任务及内存预算、协议和来源范围。私密配置：RPC 服务凭据及现有 Graph Key，继续由本机 `backend/.env` 的配置程序加载使用、校验并安全同步，**不读取或输出真实值**；拟新增的配置变量名在实施阶段集中定义并提供仅报告“已设置/通过”的校验命令，不将含 Key 的 RPC URL放进前端。

认证使用服务器随机不透明会话，首期不需要共享 JWT 签名密钥；会话重启失效是明确契约。配置、代码、数据库和线上启用状态分别核验；文档完成不代表新接口已经存在。

后续需要另行确认的容量参数包括 PoW 难度、会话寿命、活跃池预热是否启用、具体 RPC 节点与供应商预算、逐链启用顺序。这些参数应根据 P0/P1/P3 证据调整，不影响本文已确定的旧接口兼容、免钱包认证和不修改 CDN 的边界。
