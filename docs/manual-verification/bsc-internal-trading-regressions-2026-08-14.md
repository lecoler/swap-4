# BSC 内盘交易回归核验（2026-08-14）

本记录覆盖 Cheese、FourMeme 与 OpenFour 的本轮修复。链上检查只使用 `eth_call`、读取和
`eth_estimateGas` 等只读能力，没有请求钱包签名，也没有广播交易。

## 官方能力边界

- FourMeme 以 2026-07-02 官方 `TokenManagerHelper3.abi` 为准。生产 Helper 对
  `sellForEth(origin, token, from, to, amount, minFunds)` 回滚 `TO`，官方同时提供的
  `sellForEth(origin, token, amount, minFunds)` 在相同账户、代币、金额和授权下只读模拟成功，
  因此前端固定使用后者。
- OpenFour 以官方 `openfour-docs/integration-guide.md` 为准：仅当
  `quoteAsset == wrappedNative` 时可用 `msg.value` 购买，并在卖出时用 `options bit0 = 0`
  接收 BNB。ERC-20 quoteAsset 不存在由 Core 完成 BNB 到募集币转换的官方路径。
- 内盘实际募集币由平台合约运行时读取，并只在当前内盘会话中作为选币合法锚点；不改写全局
  common token 清单。

## 主网样本结论

| 样本 | 只读结果 | 前端处理 |
| --- | --- | --- |
| Cheese `0x6977804F1B60068Fd2F575BfD647a90739c36666` | BSC 主网 PoolManager 返回进行中、`tokenType == 0`、原生 BNB 募集；合约未暴露税率方法 | 识别为协议已确认的 0 税模板；不调用税率 ABI、不展示 0% 税率行，自动滑点继续按 0 税加公共缓冲计算 |
| Cheese `0xD012eb2C6bae391DF55cce8Fdd3D642311d66666` | BSC 主网 PoolManager 返回进行中、`tokenType == 0`、原生 BNB 募集；合约未暴露税率方法 | 与其他 Cheese 无税模板使用同一规范化路径；税率方法不存在不再显示为测税失败 |
| FourMeme `0xaa9a88884b7C743DBe8BD6337d230bd89aCF4444` | 常规曲线代币，方向税为已知 `0` | 聚合报价、直接报价与提交前重报价都保留买入/卖出/转账 0 税，不调用 New TaxToken 税率 ABI；不展示 0% 税率行，自动滑点按 0 税加公共缓冲计算 |
| OpenFour `0xD328bd0d511E711C66D5A4a99C6BaEd350a2fFFf` | Helper 报价成功，但真实 Vault 对主代币的 `transfer` 只读调用回滚，Core 买入随之报 `SafeERC20: low-level call failed` | 初始化买入时用真实 Vault 做最小单位只读转账探针；失败后沿用现有不可交易状态，不进入授权/提交 |
| FourMeme `0x21eE0d0262C1255F23D3138aA7Dec6551948fFFF` | 合约 bytecode 与 checksum 有效，实际募集币为 `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436`；六参数 Helper 卖出重载回滚 `TO`，四参数官方重载只读模拟成功 | 切换为四参数重载，spender 仍是 `trySell` 返回的 TokenManager，交易 target 仍是 Helper；提交前重新报价沿用内盘 `FROM_INPUT`，不再误入 RouteFi 常用币门禁 |

## 回归门禁

- OpenFour 的 `InternalPoolMatch.raisedTokenAddress` 保留链上实际 quoteAsset；WBNB 只在展示和支付侧
  规范化为 BNB。不可交易提示使用当前主代币 symbol，例如 `此OPEN暂不可交易。`，不再暴露
  OpenFour 协议名。
- OpenFour 报价与最终交易绑定 Core、Tool、主代币、实际募集币、方向、执行路线、capability
  revision、spender、target 和账户；点击提交时必须重新报价并复核该身份，身份漂移时 fail closed。
- BNB 已经是当前结算币时，再选择会被归一化为 BNB 的其他常用币属于 no-op，不清空现有报价，
  也不重启内盘初始化或询价。
- 内盘主代币与当前会话实际募集币均可不是全局常用币；页面询价和点击提交后的强制重新报价必须
  使用同一内盘 fee mode，不得重新调用 RouteFi token-to-token 门禁。
- allowance 安静核对与授权 receipt 强制复查并发时，无论安静读取发生在 stale 标记之前还是之后，强制复查
  都必须等待旧读取退出后重新上链读取；不得把静默结果当成 receipt 复查完成，从而让 CTA
  停留在“已提交，等待确认”或“检查授权中”。
- 内盘授权在广播前由钱包取消时必须复用 EVM 共享拒签恢复：即使 `4001` 被包装在通用 JSON-RPC
  错误内，也不得写入 pending，必须释放 `SubmitAttempt` 并保留当前可执行报价、恢复授权按钮。
- 内盘普通交易在广播前由钱包取消时遵守同一恢复约束：`runSwapSubmit()` 返回明确的
  `user-rejected` 结果，控制器结束当前 `SubmitAttempt`；后续同上下文报价收敛后交易按钮必须恢复，
  不得保留“交易提交中”禁用态。
- 开启精准授权并在钱包弹窗拒绝后，关闭精准授权再提交交易时，钱包扩展弹窗造成的 visible 页面
  `blur/focus` 不得触发 allowance lifecycle stale 刷新。开启或关闭精准授权都必须立即清空支付与接收金额，
  CTA 回到“输入金额”；重新输入后按新授权模式重建 FinalQuote，交易可正常进入钱包请求，不能转圈至
  “交易准备超时”。真实切到后台再恢复仍需执行 allowance 强制复查。
- 内盘授权成功 receipt 后由 standard runtime 复用 `refreshPostApprovalAllowance()`，优先通过选中钱包
  Provider 强制复查 allowance（钱包不支持只读 `eth_call` 时回退公共读取通道），并以当前同上下文 executable quote
  和最新 snapshot revision 重建共享 FinalQuote，直接收敛为下一授权步骤或可交易状态；不得清空 quote
  后套用 RouteFi 的 15 秒 post-approval 报价等待，也不得维护第二套按钮状态机。receipt 读取同时监听
  钱包 Provider 和选中公共 RPC 的只读结果，任一先返回可信终态即可解除“已提交，等待确认”。
- FourMeme 授权成功的回归测试必须确认 executable quote 未被清空、FinalQuote 已使用授权后的 allowance
  重建、CTA 回到可交易状态，且没有触发 `requestExecutableQuoteRefresh()` 或“交易准备超时”。
- Cheese 池类型图标使用 `/assets/pools/cheesepad.webp`，尺寸 `64×64`，满足静态图片预算。
- Cheese 仅对 `tokenType == 3` 加入可失败的买卖税率读取；其他 token type 必须直接投影为已知
  0 税。税币两项读取均失败时保持 unavailable 并隐藏税率，不得伪装为已确认 0 税。

官方资料：

- [FourMeme Protocol Integration](https://four-meme.gitbook.io/four.meme/openfour/protocol-integration)
- [OpenFour Integration Guide](https://github.com/four-meme-community/openfour-docs/blob/main/integration-guide.md)
- [Cheesepad Melt Curve](https://www.cheesepad.ai/melt-curve)
