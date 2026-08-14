# BSC 内盘聚合真实钱包验收

更新时间：2026-08-15

状态：真实钱包步骤未执行。代码、mock E2E 与双 RPC 只读 smoke 已通过；下列步骤包含真实授权和交易，
必须由用户针对本轮测试钱包、金额和时间窗口另行明确批准后才能执行。

## 已完成的只读页面复核

- Control Chrome 在 1440×900 与 390×844 视口下打开本地生产构建，切换 BSC 并选择
  USDT → Cheesepad（`0xC1ECb71022d432f2DAdF40851784769491df6666`）。
- 输入 `0.001` 后支付币保持 USDT，没有静默改为 BNB 或募集币；移动端主交易区、支付/
  接收区和 CTA 可见，页面无横向溢出。
- 当次 Chrome 会话的 BSC 公共节点报不可用，因此没有把该次页面会话记为实时询价通过。
  合约可行性由 `pnpm run validate:bsc:internal-aggregator` 的双 RPC、15 组只读矩阵独立验证。
- 本次没有连接钱包、签名、授权或广播交易。

## 前置条件

- 使用专门的小额 BSC 测试钱包，不在文档、终端或截图中保存私钥、助记词、签名载荷或 RPC 密钥。
- 页面构建必须与待验收 Commit 一致，网络为 BSC Mainnet（Chain ID `56`）。
- 设置中的授权管理能识别“内盘聚合交易”spender
  `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F`，不得把 QuoteEngine 或 Adapter 显示为 spender。
- 每笔交易前记录当时输入币、目标平台、主代币、金额、Route path、最小接收、Gas 预估和钱包账户；
  不复用旧页面或过期 executable quote。

## 最小验收矩阵

1. 原生 BNB 直买或聚合买入一个可交易样本：确认无 approve，交易 target 为 Executor，`msg.value` 等于
   输入数量，receipt 成功且到账不少于页面本地最小接收。
2. USDT 通过普通段买入 Cheese 样本：确认用户选择保持 USDT，approve spender 只为 Executor；授权
   receipt 后 allowance 真实复查完成，再由用户主动点击交易，不能自动提交。
3. FourMeme、OpenFour、Flap 各选择一个已通过只读 smoke 的样本，至少完成连接钱包前的页面报价、
   Route 详情、平台进度/税率和 Gas 可执行性复核；如用户批准扩大真实写入范围，再逐笔发送最小金额。
4. 卖出与 Exact Output 回归：确认不进入聚合 Executor；Flap/Cheese 继续显示不支持 Exact Output，
   FourMeme/OpenFour 保持各自现有官方行为。
5. 在授权管理撤销本轮非零 ERC-20 allowance，receipt 后复查为 0；若用户选择保留授权，必须明确记录。

## 通过标准与记录

- 页面、钱包确认页和链上交易的 token、amount、target、spender、value、recipient、Route 与当前报价一致。
- 每个已发送 hash 的 receipt 成功；拒签、RPC 暂时失败和页面恢复不会产生重复交易或错误 allowance 状态。
- 只在 `project-status.md` 记录日期、Commit、公开交易 hash 和结论；不保存账户秘密、签名或完整 calldata。
- 全部完成后删除本清单并把稳定结论迁入长期规则/状态；未执行项保持明确，不得写成已上线。
