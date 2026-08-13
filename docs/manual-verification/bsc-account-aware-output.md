# BSC 账户动态自动滑点剩余人工验收

更新时间：2026-08-14

## 已完成基线

- BSC 本地开发网页、当前连接钱包、样本代币
  `0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a` 卖出到 USDT。
- 输入 `1` 与 `100` 均显示账户动态扣除 `11.08%`、有效自动滑点 `12.08%`，来源为
  “账户模拟”；既有简易自动值为 `7.97%`。
- 只读过程未弹签名、未产生交易 hash、未改变页面余额；项目自身 console error 为零。
- freshness 到期重验期间保持 last-known-good 展示，但提交保持等待，不使用过期快照执行。

## 发布前剩余项目

1. 使用生产构建复核同一账户、金额和 Route 的只读结果。
2. 开启自定义接收地址，确认 recipient 改变后旧快照立即失效并重新模拟。
3. 关闭自动滑点，确认不再发起账户模拟且只使用已保存手动值；重新开启后恢复模拟。
4. 使用 allowance 不足的可控测试金额，确认只出现既有授权动作；授权 receipt 成功后重新读取
   allowance、重新模拟，且不会自动发送 Swap。
5. 分别覆盖 Pancake/FST 等实际启用 Route family，确认 SwapExecutor 返回值确为 recipient
   实际到账语义；不满足的 family 应关闭该能力并回退旧自动逻辑。
6. 任何真实小额 Swap 必须由用户另行明确授权；记录最终 `eth_estimateGas`、钱包确认和 receipt，
   不在仓库保存账户隐私、签名或敏感载荷。

全部完成后把稳定结论合并到 `docs/project-status.md` 和
`docs/routefi-onchain-integration.md`，并删除本清单。
