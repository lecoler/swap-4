# EVM RPC 节点管理

更新时间：2026-09-07

## 配置事实源

- 生产节点：`src/ecosystems/evm/config/rpc-nodes.json`，提交 Git 并进入生产构建。
- 内部开发节点：`src/ecosystems/evm/config/rpc-nodes.internal.local.json`，由 `.gitignore` 排除，仅 `vite dev` 读取。
- 内部配置示例：`src/ecosystems/evm/config/rpc-nodes.internal.example.json`，不包含真实节点。
- 类型与读取接口：`src/ecosystems/evm/config/node.ts`
- endpoint 构造：`src/ecosystems/evm/domains/rpc/rpc-config.ts`
- 启动测速：`src/ecosystems/evm/domains/rpc/rpc-selector.ts`
- 会话健康状态：`src/ecosystems/evm/domains/rpc/rpc-health-store.ts`
- viem public client：`src/ecosystems/evm/domains/rpc/public-read-client.ts`

业务模块不得直接添加 RPC URL，也不得自行测速或持久化节点健康状态。

## 添加节点

运行：

```bash
pnpm rpc:add
```

脚本先选择“生产及用户端”或“仅内部开发”，再输入 Chain ID、选择 HTTP/WSS，并输入完整 RPC URL。公共配置中尚不存在该 Chain ID 时，交互模式会额外要求输入正整数 `probeIntervalMs`，并在首个节点验证通过和用户确认后，一次性创建链配置与节点；验证失败或取消不会留下空链。内部节点仍要求目标链已经存在于公共配置。NodeReal 等带 Key 的供应商 endpoint 也走这条自定义 URL 路径，项目不再拼接供应商 URL。HTTP 默认要求 `https://`、WSS 默认要求 `wss://`，只有 localhost 可使用明文 `http://` / `ws://`。HTTP 节点可额外输入验证 Origin；它只作为本次 `eth_chainId`/Batch 探测的请求头，绝不写入配置文件。

URL 在本地命令行中使用普通明文输入，方便内部维护时粘贴和检查；后续确认摘要仍隐藏 URL，避免重复输出带凭据的 endpoint。新增 endpoint 固定写入 `disabled: false`，如需停用则在配置中改为 `true`。脚本会先校验 `eth_chainId`，HTTP 另外用两个 `eth_blockNumber` 检测 JSON-RPC Batch；WSS 通过单连接发送 `eth_chainId` 校验链。最终确认使用 `(Y/n)`，直接回车即确认写入；确认后原子写入对应配置并递增各自 `revision`。公共与内部配置合并后还会检查 ID、URL、Chain、`disabled`、Batch 字段和采样间隔冲突。

自动化录入可使用：

```powershell
pnpm rpc:add --scope public --chain-id 8453 --transport http --url <完整URL> --origin https://app.muskswap.club --yes
```

首次创建一条公共链时使用：

```powershell
pnpm rpc:add --scope public --chain-id 4663 --probe-interval-ms 100 --transport http --url <完整URL> --origin https://app.muskswap.club --yes
```

非交互模式必须显式提供 `--scope`、`--chain-id`、`--transport`、`--url` 与 `--yes`；`--origin` 可选。仅首次创建公共链时必须额外提供正整数 `--probe-interval-ms`。该参数不能用于内部节点或已存在的公共链，避免添加节点时顺带修改链级采样间隔；既有链如需调整间隔，必须作为独立配置变更审核。Origin 只允许 HTTPS origin（localhost 可用 HTTP），不得包含路径、查询、hash 或凭据。

节点在每链配置中分别写入 `httpNodes` 或 `wssNodes`。RPC 配置 schema 已升级到 v2：不再包含 `nodeReal`，每个 HTTP/WSS endpoint 都必须显式配置 `disabled`。旧的内部本地配置可以暂时缺少 `wssNodes`，读取时按空数组处理；通过新版 `rpc:add` 新增 WSS 后会自动补齐该字段。

当前配置与健康模型严格保持 endpoint 级：每个 URL 使用自己的稳定 ID，测速、排序、业务失败计数、冷却和恢复探测互不共享。配置不保存 `supplier`、provider group 或共享健康度；即使多个 URL 来自同一供应商，也作为独立 endpoint 处理。若希望 quick 首次探测覆盖不同来源，应把不同来源的节点排在配置前两位，不改变 quick 最多探测两个 endpoint 的现有规则。

Base（8453）当前按 PublicNode、Base 官方 RPC、QuickNode 的顺序配置，`probeIntervalMs=2000`；三者 chain ID 均已验证且实测支持 JSON-RPC Batch。运行时仍由 quick/full 健康排序决定 active endpoint，配置顺序只用于初始优先级与同分兜底。

`disabled: true` 的 endpoint 会保留在配置中，但不会进入运行时 endpoint 列表、首屏/后台测速、public client fallback 或主 HTTP URL 选择；`rpc:verify` 会输出 `[skip] ... disabled` 且不联网复核。恢复时改回 `false` 并递增对应配置的 `revision`，使当前标签页的旧健康快照失效。

## 节点 ID

新增节点不再生成随机 UUID，ID 使用 `h|s + chainId + marker` 的短格式：HTTP/HTTPS 使用 `h`，WS/WSS 使用 `s`。例如：

- `h56-fast`
- `h56-bsc-dataseed`
- `s56-1c86`

URL 有路径时，marker 只取最后一个路径片段规范化后的末 4 位；没有路径时取 hostname 首段，因此 `https://fast.bsc-rpc.com` 生成 `h56-fast`，`https://bsc-dataseed.bnbchain.org` 生成 `h56-bsc-dataseed`。如果同一 chain、同一 transport 生成相同 ID，则按配置顺序追加 `-2`、`-3`，避免健康缓存键冲突。ID 不读取查询参数，也不包含完整 URL 或凭据。

本次规则上线时已统一迁移公共配置和当前本机内部配置 ID，并递增各自 `revision`，旧标签页的 RPC 健康快照会自动失效。

内部配置只保证“不进入生产构建”，开发浏览器仍需直接连接这些 endpoint，因此开发者可在 DevTools 中看到请求地址。若 endpoint 对开发浏览器也必须保密，需要另行使用仅开发期代理；静态生产前端不能隐藏其直接调用的客户端凭据。

维护命令：

```bash
pnpm rpc:verify
pnpm rpc:verify --write
pnpm rpc:verify --include-internal
pnpm rpc:verify --include-internal --write
pnpm check:rpc-config
pnpm check:internal-rpc-leak
```

- `rpc:verify` 默认只联网复核未禁用生产节点的 Chain ID、WSS 可达性和 HTTP Batch 能力；传入 `--include-internal` 才包含内部节点，`--write` 才更新对应配置能力与 revision。
- `check:rpc-config` 不联网，校验公共配置及本机存在的内部配置，并检查合并后的 schema、ID、Chain ID、HTTP/WSS URL、`disabled`、Batch 字段和重复项。
- `check:internal-rpc-leak` 在生产构建后读取本机内部配置并扫描 `dist` 的 JS/HTML/CSS/Source Map；命中内部完整 endpoint 时只报告节点 ID 和产物文件，不输出敏感值，并让构建失败。没有本地内部配置时安全跳过。

`pnpm build` 固定执行泄漏扫描。Vite 配置只有在 `command === 'serve'` 时读取内部文件；`command === 'build'` 时不读取文件并把内部配置编译为空对象，因此本机保留内部配置也不会进入生产 bundle。
标准开发入口 `pnpm dev` 会先执行公共/内部配置合并校验，再启动 Vite；不要绕过该入口长期运行未校验的内部配置。

## 用户端测速

- 用户端不请求 `eth_chainId`，也不主动探测 Batch。
- EvmShell chunk 与 startup quick selection 并行启动，品牌 M Loading 同时等待两者完成后退出。quick 只按 session/config 健康顺序探测最多 2 个 endpoint，各读取1次 `eth_blockNumber`，单节点800ms超时、quick promise 全局1400ms截止；截止后必须释放启动 Loading，未参与 quick 的 endpoint 仍保留在公共读取 fallback 池中。
- Swap 路由在首张活动 Banner 图片加载/失败或确认无 Banner 后进入后台 idle，再对全部 endpoint 执行完整测速；Banner feature、数据或图片异常时最多等待8秒兜底，非 Swap 路由在路由内容就绪后进入后台 idle。每个 endpoint 使用链级 `probeIntervalMs` 连续执行4次单项 `eth_blockNumber`；钱包恢复或切换到新链时同样先 quick 后 full。
- 同 endpoint 不重叠，不同 endpoint 并行；每个样本默认 1200ms 超时。
- HTTP 统计完整请求 RTT；WSS 建连仅作为可达性门禁，4 次消息复用同一 probe socket，握手耗时不排名。
- 每次成功的区块响应同时记录观测完成时间。链的预期出块时间由 `AppChain.expectedBlockTimeMs` 配置，当前 BSC 为 450ms、Base 为 2000ms，不复用 `probeIntervalMs`。
- 预期值维护参考 [BSC Fermi 450ms](https://github.com/bnb-chain/bsc/releases/tag/v1.6.4) 与 Base 标准完整 L2 block 约 2 秒；不把约 200ms Flashblock 预确认当作普通 `latest` block 间隔。链升级改变正式区块间隔时必须同步更新该字段和排名测试。
- 本轮动态区块容差为 `ceil((最晚观测时间 - 最早观测时间 + 300ms) / expectedBlockTimeMs)`，并限制在 1–5 个区块。这样晚返回节点恰好多看到新块时，不会仅凭采样时间差压过更快节点。
- 排序依次考虑成功次数、同步/落后分组、落后组内相对区块差、RTT 中位数、抖动和配置顺序；`headLag` 不超过本轮动态容差的节点统一视为同步。部分 endpoint 完成后即可更新临时顺序，不因其他 endpoint 慢或失败丢弃结果。
- 某个 endpoint 的 4 次完整测速全部失败时，本轮记录 `successCount=0`，不生成 RTT 中位数或区块高度，并排在任何至少成功 1 次的节点之后；它仍保留在 fallback 列表中。完整测速失败本身目前不会累计运行期 `consecutiveFailures`、进入冷却或安排恢复探测；只有后续真实业务请求报告 timeout/network/429/unavailable 时才应用下节的冷却与恢复规则。

结果保存在内存和 `w.rpc-health.v1.<chainId>` sessionStorage 快照中。快照只存 endpoint ID、动态容差与健康指标，通过独立健康快照 schema 和节点配置 revision 失效；本次排序语义调整会自动清理旧排名。ID 最多包含疑似凭据的末 4 位脱敏标识，不存完整 URL 或 Key。

RouteFi direct quote 每次取得非空响应时复用该次真实请求耗时，按 endpoint 在内存滚动保留最近 5 个成功样本；Footer 优先显示其中位数，并在备用 endpoint 成功时将节点 ID 与延迟一次发布。该展示指标不写入 sessionStorage、不参与节点排序，也不新增 RPC 请求；当前还没有实际询价样本时继续显示启动测速的 RTT 中位数。

## 运行期故障切换

- 应用网络选择和钱包外部 `chainChanged` 都会对目标链强制重新执行 quick/full 测速；并发的同链切换事件复用同一刷新 Promise，完成后才允许下一次切链重新探测。
- viem fallback 在每次请求开始时按当前健康顺序逐个尝试可用 endpoint，长期缓存的 client 同样更新顺序；每个 transport 不做内部重复重试。公共读取、Unified/RouteFi direct call 以及已缓存的 endpoint/Batch client 均在请求前排除冷却节点；全部不可用时本地返回可重试错误，不重新启用整个节点池或绕回主节点。
- HTTP 429 立即进入冷却，优先遵守 `Retry-After`，否则按 15/30/60 秒递增。
- timeout/network 连续两次后冷却 15 秒；当前失败请求仍可 fallback。
- HTTP/WSS 统一在 transport 请求结算时更新健康状态，同一 HTTP Batch 的共享失败只计一次；成功 RPC 和收到的 JSON-RPC 业务响应会清除连续网络失败。业务 revert（包括 viem 的多层 cause 包装）与用户主动取消不计为节点故障；HTTP/JSON-RPC 429 单独识别限流，并保留 HTTP Retry-After。
- Footer 跟随实际成功请求更新活跃节点；旧活跃节点进入冷却且存在可用备用节点时，显示备用节点状态，不继续锁定旧节点的“不可用”提示。
- 冷却结束后每个 endpoint 只做一次 `eth_blockNumber` 恢复探测，探测期间继续暂停该节点的业务请求；失败后再冷却 15 秒，HTTP 429 仍遵守 Retry-After 或既有限流退避。恢复探测成功后自动重新参与原有业务刷新，Footer 在收到成功响应前保持不可用状态。
- 恢复定时器与进行中的探测按 endpoint 去重，迟到的普通网络失败不增加冷却中的失败计数，也不推迟恢复截止时间；服务端明确返回更长的 Retry-After 时仍延长等待。收到成功业务响应后取消多余探测，迟到的探测失败不覆盖已恢复状态。sessionStorage 中恢复的冷却同样重新挂接一次恢复探测。
- Batch 实际调用失败可在当前会话把对应 HTTP endpoint 标记为不支持 Batch，再以非 Batch 路径重试；不得恢复运行时能力探测。

RouteFi quote、Base Handler 测税 Route 准备与 Handler 当前价仍是该通用 public client 的明确例外：它们各自 direct `eth_call`、`batch:false`、按 `max(1_000, floor(expectedBlockTimeMs / 0.3))`（单位 ms）计算刷新周期（BSC 1500ms、Base 6666ms）、in-flight 防重入；RouteFi 周期刷新在已有 Route 时使用 `quoteRoute*`。`RpcRequestError`、`HttpRequestError` 与通用 `RPC Request failed` 在没有非空 revert data 时按可恢复的节点异常处理；UI 只显示本地化重试提示，不得暴露完整 RPC URL、请求体、calldata 或 `Version: viem@...`。
