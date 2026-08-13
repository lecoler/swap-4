# Handler 旧主币提取暂存区

本目录暂存七链 Handler 现价精度迁移完成后才允许执行的旧 Handler 主币提取队列。七条链
均已完成部署、充值、真实余额门禁和前端切换。2026-08-13 经用户确认后已按队列串行完成
七条链的旧 Handler 主币提取；所有 receipt 均成功，七个旧 Handler 的主币余额均回读为
零。公开交易信息已写回各链迁移记录，执行源码锁已重新关闭。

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

当前队列已完成，仅保留为审计记录；源码锁必须继续保持关闭，已完成任务不得再次广播。
