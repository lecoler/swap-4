# FourMeme / Flap 非原生募集币池 BNB 买入人工验收

更新时间：2026-08-03

## 前置条件

- 使用用户自行控制、仅持有小额 BNB 的 BSC 主网钱包；任何签名或广播前均由用户再次确认。
- FourMeme 样本必须仍处于内盘，实际募集币不是 BNB/WBNB，且 Helper3
  `calcTokenOut(募集币, BNB 金额)` 当前返回正数。
- Flap 样本必须仍处于内盘，实际募集币不是 BNB/WBNB，且
  `getTokenV7.nativeToQuoteSwapEnabled=true`。
- 不使用已经迁移到 DEX 的代币充当内盘写入验收样本。

## FourMeme

1. 选择 BNB -> FourMeme 内盘代币，输入不高于测试钱包可承受范围的小额 BNB。
2. 确认页面展示 FourMeme 报价、募集币信息和 Exact Input 保护值，不出现 ERC-20
   授权步骤。
3. 在钱包确认页核对交易目标为已配置 Helper3，方法为 `buyWithEth`，接收人为当前钱包，
   `value` 与页面支付数量一致。
4. 用户确认后广播，等待成功回执；核对 BNB 减少、目标代币增加，历史记录与余额完成刷新。
5. 再用一个 `calcTokenOut` 无路径的样本确认页面明确提示不可用，且不会拉起钱包。

## Flap

1. 选择 BNB -> Flap 内盘代币，输入不高于测试钱包可承受范围的小额 BNB。
2. 确认页面展示 Flap Exact Input 报价且接收输入框只读，不出现 ERC-20 授权步骤。
3. 在钱包确认页核对交易目标为已配置 Portal，方法为 `swapExactInput`，参数
   `inputToken` 为零地址、`outputToken` 为目标代币，`value` 与输入数量一致。
4. 用户确认后广播，等待成功回执；核对 BNB 减少、目标代币增加，历史记录与余额完成刷新。
5. 使用 `nativeToQuoteSwapEnabled=false` 的内盘样本确认页面改选合约实际募集币，不构造
   BNB Portal 交易。

## 结果记录

- 记录样本地址、区块高度、交易哈希、页面语言、钱包类型和最终结果。
- 不记录私钥、助记词、RPC 密钥、完整钱包导出数据或其他秘密。
- 两个协议均完成后，将稳定结论归入 `docs/project-status.md`，并删除本清单。
