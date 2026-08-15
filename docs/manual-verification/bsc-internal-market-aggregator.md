# BSC 内盘聚合真实钱包验收

更新时间：2026-08-15

状态：真实钱包签名与广播步骤未执行。代码、mock E2E 与双 RPC 询价 smoke 已通过。此前把 FourMeme V2
卖出授权给 Executor 导致 `ERC20: insufficient allowance`，现已纠正为直接授权官方 TokenManager2。
下列步骤包含真实授权和交易，必须由用户针对本轮测试钱包、金额和时间窗口另行明确批准才能执行。

## 已完成的只读页面复核

- Control Chrome 在默认桌面视口与 390×844 视口下打开本地生产构建并切换 BSC；普通模式选币
  弹层只显示“全部代币/自定义”，没有错误显示仅属于内盘模式的“币对”。
- 移动端主交易区、支付/接收区和 CTA 可见，页面无横向溢出；当次会话控制台无 error。
- 2026-08-15 使用用户已打开且已连接钱包的本地页面复现
  `0xa342FAEe36756f318EEfAd8Fb52136Ca1f364444 -> USDT`。两个 BSC RPC 的只读
  `Helper3.trySell(token, 1e18)` 均返回 TokenManager2
  `0x5c952063c7fc8610FFDB798152D69F0B9550762b`，确认先前向 Executor 授权是前端 spender 错误；修复后
  页面可生成同币对报价并显示“授权 女大”。本次未点击授权、未签名、未广播，也未改变链上状态。
- 指定 `0.0065 USDT -> 0x6cB37895FCd588E1a4B812431Cb44435dD637777` 在两个 RPC 上连续固定 Route
  询价均成功。页面单次输入成功，但快速 `0.0066 -> 0.0065` 曾触发前台报价被后台 Route 发现替换；调度
  隔离修复后同样操作保持最新报价和可用交易按钮，不再显示询价不可用。

## 前置条件

- 使用专门的小额 BSC 测试钱包，不在文档、终端或截图中保存私钥、助记词、签名载荷或 RPC 密钥。
- 页面构建必须与待验收 Commit 一致，网络为 BSC Mainnet（Chain ID `56`）。
- 设置中的授权管理能识别“内盘聚合交易”spender
  `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F`，不得把 QuoteEngine 或 Adapter 显示为 spender。
- 授权管理同时识别既有 FourMeme V2 Manager
  `0x5c952063c7fc8610FFDB798152D69F0B9550762b`；FourMeme V2 聚合卖出必须使用该地址，不能使用 Executor。
- 每笔交易前记录当时输入币、目标平台、主代币、金额、Route path、最小接收、Gas 预估和钱包账户；
  不复用旧页面或过期 executable quote。
- 每条 ERC-20 路线必须先核对 UI 授权 target 与 executable quote 的 `approvalSpender` 一致；交易 target
  与 spender 可以不同。前端不得为了拉起钱包而跳过确定性失败的 Gas 预检。

## 最小验收矩阵

1. 原生 BNB 直买或聚合买入一个可交易样本：确认无 approve，交易 target 为 Executor，`msg.value` 等于
   输入数量，receipt 成功且到账不少于页面本地最小接收。
2. USDT 通过普通段买入 Cheese 样本：确认用户选择保持 USDT，approve spender 只为 Executor；授权
   receipt 后 allowance 真实复查完成，再由用户主动点击交易，不能自动提交。
3. FourMeme、OpenFour、Flap 各选择一个已通过只读 smoke 的样本，至少完成连接钱包前的页面报价、
   Route 详情、平台进度/税率和 Gas 可执行性复核；如用户批准扩大真实写入范围，再逐笔发送最小金额。
4. 内盘主代币卖出为一个 common token：确认交易进入聚合 Executor、内盘 leg 位于 Route 首位；
   FourMeme V2 的主代币 approve spender 为 TokenManager2，其他当前平台为 Executor；原生 BNB 输出时
   交易不携带 `value`。
5. Exact Output 回归：FourMeme/OpenFour 只在实际募集币官方直连时保留接收端输入且不进入聚合 Executor；
   Flap/Cheese 与所有 common-token 聚合币对继续锁定接收端。
6. 选币回归：内盘模式标签顺序为“全部代币 / 自定义 / 币对”，每次打开默认“币对”；主列表只列主代币
   与实际募集币，但常用代币快捷入口保持可见。普通模式不显示该标签，“全部代币”不再置顶内盘币、
   募集币或 BNB。
7. 路径图标回归：实际募集币直连只显示当前内盘平台图标；common-token 买入按“普通池 → 内盘池”、
   卖出按“内盘池 → 普通池”逐跳显示，图标数量、顺序和每跳 token 边界一致。
8. 开启精准授权并制造当前 allowance 高于 required amount 的“更新授权”场景：按钮必须直接使用当前
   fresh executable quote 已绑定的 token、spender 与 required amount 拉起钱包，不得先重发现 Swap Route，
   也不得显示 `BSC_INTERNAL_AGGREGATOR_EXECUTION_IDENTITY_CHANGED`。receipt 后必须先复查 allowance，再
   静默刷新聚合报价；刷新完成前不自动提交交易。
9. 在授权管理撤销本轮非零 ERC-20 allowance，receipt 后复查为 0；若用户选择保留授权，必须明确记录。

## 通过标准与记录

- 页面、钱包确认页和链上交易的 token、amount、target、spender、value、recipient、Route 与当前报价一致。
- allowance 类 Gas 预检失败时，页面强制复查用户输入代币到当前路线 `approvalSpender` 的真实额度；
  额度已满足才显示已安全清洗的合约原始报错与切换币对建议并退出 loading。FourMeme V2 不得用
  “用户 → Executor”的额度代替“用户 → TokenManager2”的额度。
- 每个已发送 hash 的 receipt 成功；拒签、RPC 暂时失败和页面恢复不会产生重复交易或错误 allowance 状态。
- 只在 `project-status.md` 记录日期、Commit、公开交易 hash 和结论；不保存账户秘密、签名或完整 calldata。
- 全部完成后删除本清单并把稳定结论迁入长期规则/状态；未执行项保持明确，不得写成已上线。
