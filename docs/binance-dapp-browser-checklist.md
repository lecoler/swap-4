# Binance DApp Browser Checklist

更新时间：2026-07-15

提交 Binance 审核或调整钱包/RPC 边界后，需要用真实 Binance App DApp Browser 验证本清单。

## Environment

- Binance App Web3 / DApp Browser 打开正式部署 URL。
- 当前链为 BSC。
- 页面可以检测到 `window.binancew3w.ethereum`。

## Wallet

- 钱包弹层显示 `Binance Web3 Wallet`。
- 点击连接后能读取账号。
- 切账号后 UI 更新。
- 切链后 UI 更新。
- 断开后 UI 清空 wallet state。

## RPC Boundary

- `rpc-selection` 日志中没有 injected endpoint。
- RouteFi quote 与 Handler 当前价各自以 direct `eth_call`、`batch:false` 走内置 RPC；其他 balance / allowance / 多项 aggregate3 读取也走内置 RPC。
- `eth_gasPrice` 走 Binance provider。

## Swap

- BNB -> ERC20 RouteFi 输入金额后能 quote。
- ERC20 -> BNB RouteFi 输入金额后能 quote。
- approve 使用 Binance provider。
- swap 使用 Binance provider。
- 交易成功后余额刷新。
- 交易失败有明确提示。

## Layout

- 首屏无横向溢出。
- 弹层在 Binance App 内显示正常。
- 键盘弹起后输入区不被遮挡。
