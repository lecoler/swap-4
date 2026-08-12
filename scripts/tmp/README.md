# Handler 旧主币提取暂存区

本目录暂存七链 Handler 现价精度迁移完成后才允许执行的旧 Handler 主币提取队列。当前只
登记已完成闭环的 Robinhood，其他六链没有完成部署、充值、真实余额门禁和前端切换前，
不得添加为 ready，也不得广播任何提取交易。

入口：`withdraw-old-handler-native-batch.mjs`

- 默认仅输出队列状态；
- `--preview-ready` 只逐链调用既有安全脚本的预览模式，不签名、不广播；
- `BATCH_EXECUTION_ENABLED` 当前固定为 `false`，即使传入执行参数也会在创建子进程前拒绝；
- 不保存私钥、RPC URL、临时 calldata 或可能失效的 preview hash；各链 `.env` 只由对应
  Node 子进程通过 `--env-file` 在运行时加载；
- Robinhood 旧 Handler 固定为已验证的完整 EIP-55 地址
  `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`，真实来源仍是不可覆盖的链级迁移快照；
- 最终“统一执行”表示由一个经用户明确授权的总入口按链串行执行，绝不并行广播；任一链
  校验或交易失败都立即停止，不触碰后续链。

只读查看状态：

```powershell
node scripts/tmp/withdraw-old-handler-native-batch.mjs --status
```

在其余六链全部完成并写入各自冻结迁移记录后，先补齐队列和测试，再取得用户明确执行
命令，最后才允许解除源码锁、生成七链新鲜预览并执行。当前文件本身不构成提取授权。
