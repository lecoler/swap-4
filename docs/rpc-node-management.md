# EVM RPC 节点管理

更新时间：2026-07-15

## 配置事实源

- 节点数据：`src/ecosystems/evm/config/rpc-nodes.json`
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

脚本先输入 Chain ID，再选择是否 NodeReal：

- NodeReal：多选 HTTP/WSS，输入 Key；当前 URL builder 只开放 BSC。
- 普通节点：输入 HTTPS HTTP RPC URL；只有 localhost 可使用明文 HTTP。

脚本会逐 transport 校验 `eth_chainId`，HTTP 另外用两个 `eth_blockNumber` 检测 JSON-RPC Batch。通过后显示脱敏摘要，经确认才原子写入配置并递增 `revision`。NodeReal Key 不得出现在脚本结果日志、开发事件日志或 sessionStorage；由于项目是静态前端，实际构建中的客户端凭据仍应在供应商侧限制域名和额度。

维护命令：

```bash
pnpm rpc:verify
pnpm rpc:verify --write
pnpm check:rpc-config
```

- `rpc:verify` 联网复核 Chain ID、WSS 可达性和 HTTP Batch 能力；默认只报告差异，`--write` 才更新能力与 revision。
- `check:rpc-config` 不联网，只校验 schema、ID、Chain ID、URL、transport、Batch 字段和重复项，并纳入 `pnpm check`。

## 用户端测速

- 用户端不请求 `eth_chainId`，也不主动探测 Batch。
- 每个 endpoint 使用链级 `probeIntervalMs` 连续执行 4 次单项 `eth_blockNumber`。
- 同 endpoint 不重叠，不同 endpoint 并行；每个样本默认 1200ms 超时。
- HTTP 统计完整请求 RTT；WSS 建连仅作为可达性门禁，4 次消息复用同一 probe socket，握手耗时不排名。
- 排序依次考虑成功次数、相对区块落后量、RTT 中位数、抖动和配置顺序；部分 endpoint 完成后即可更新临时顺序，不因其他 endpoint 慢或失败丢弃结果。

结果保存在内存和 `w.rpc-health.v1.<chainId>` sessionStorage 快照中。快照只存 endpoint ID 与健康指标，通过 schema/revision 失效，不存 URL 或 Key。

## 运行期故障切换

- viem fallback 按当前健康顺序逐 endpoint 尝试，每个 transport 不做内部重复重试。
- HTTP 429 立即进入冷却，优先遵守 `Retry-After`，否则按 15/30/60 秒递增。
- timeout/network 连续两次后冷却 15 秒；当前失败请求仍可 fallback。
- HTTP 成功响应和 WSS 成功 RPC 会清除连续失败；JSON-RPC 业务 revert 不作为节点网络故障。
- 冷却结束后只做一次 `eth_blockNumber` 恢复探测，失败则继续冷却。
- Batch 实际调用失败可在当前会话把对应 HTTP endpoint 标记为不支持 Batch，再以非 Batch 路径重试；不得恢复运行时能力探测。

RouteFi quote 与 Handler 当前价仍是该通用 public client 的明确例外：两项各自 direct `eth_call`、`batch:false`、1500ms 周期、in-flight 防重入。
