# 钱包 Logo 添加代币入口

最终实现使用当前连接钱包的真实 Logo，不再使用通用钱包轮廓、加号角标或新建
图标。Logo 直接复用 `public/assets/wallets` 与
`src/ecosystems/evm/assets/asset-manifest.ts`，并放在既有余额图标左侧，顺序固定为：

`当前钱包 Logo 按钮 → 余额图标 → 余额数值`

按钮为 24×24px 方形，内部 Logo 为 18×18px；常态底色和描边均为透明，不在
钱包 Logo 外增加白边。加载时保留 Logo，并在外围显示旋转反馈。入口覆盖 EVM
Swap 支付/接收金额框和 Liquidity 添加面板的两个金额框；未连接钱包、原生币
不显示，错链或请求处理中禁用。

点击后通过当前钱包的 `wallet_watchAsset` 请求添加 ERC-20。页面只显示瞬时结果，
不保留永久“已添加”标记，因为网页无法可靠判断用户是否已在钱包收藏该代币。

下图为本地 BSC Swap 页面连接 TokenPocket 后的实际实现截图。

![独立钱包按钮预览](wallet-add-token-button-preview.png)
