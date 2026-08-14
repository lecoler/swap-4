# Handler 旧主币提取暂存区

本目录保存 Handler 迁移后的旧主币提取门禁与审计入口。2026-08-13 的七链科学计数现价迁移
旧 Handler 提取已经按授权串行完成，公开交易信息已写回当时的迁移记录。2026-08-14 BSC
切换到 Cheese Handler 后，上一版 `0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8` 成为新的待提取
旧 Handler；当前 BSC 迁移记录为 `not-ready`，其主币尚未提取。Base、Ethereum、Arbitrum、PGP、
X Layer 和 Robinhood 的现价精度迁移提取仍保持 `completed`。

入口：`withdraw-old-handler-native-batch.mjs`

- 默认仅输出队列状态；
- `--preview-ready` 只逐链调用既有安全脚本的预览模式，不签名、不广播；
- `BATCH_EXECUTION_ENABLED` 当前固定为 `false`，即使传入执行参数也会在创建子进程前拒绝；
- 不保存私钥、RPC URL、临时 calldata 或可能失效的 preview hash；各链 `.env` 只由对应
  Node 子进程通过 `--env-file` 在运行时加载；
- 每条任务同时核对不可覆盖的迁移快照、当前 deployment manifest 和前端 Handler Profile
  证据；旧地址、当前 V2 地址、chain ID 或提款状态任一不一致都会在子进程启动前停止；
- 主币提取统一先验证 120% 缓冲估算不超过 `40,000` Gas，再使用固定 `40,000` Gas 上限
  生成稳定 preview；已完成任务由迁移记录识别并跳过，不会再次创建子进程；
- 最终“统一执行”表示由一个经用户明确授权的总入口按链串行执行，绝不并行广播；任一链
  校验或交易失败都立即停止，不触碰后续链。

只读查看状态：

```powershell
node scripts/tmp/withdraw-old-handler-native-batch.mjs --status
```

当前源码锁必须继续保持关闭。六条已完成记录不得再次广播；BSC 待提取项只有在用户看到当次完整
新鲜预览并明确下达执行命令后才能单独放行，不能沿用上一轮七链提取授权或历史 preview。
