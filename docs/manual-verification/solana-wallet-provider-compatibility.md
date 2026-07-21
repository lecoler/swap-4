# Solana 钱包 Provider 兼容与人工验收

更新时间：2026-07-21

状态：代码已覆盖下列 Wallet Standard 与 injected provider 形态；真实钱包安装、连接、账号切换和签名仍需逐项人工验收。

## 人工验收矩阵

| 钱包 | 发现与展示 | 连接/断开 | 账号切换 | 签名/拒签 | 小额交易 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| Phantom | [ ] | [ ] | [ ] | [ ] | [ ] | 待验收 |
| Backpack | [ ] | [ ] | [ ] | [ ] | [ ] | 待验收 |
| Solflare | [ ] | [ ] | [ ] | [ ] | [ ] | 待验收 |
| TokenPocket | [ ] | [ ] | [ ] | [ ] | [ ] | 待验收 |
| Trust Wallet | [ ] | [ ] | [ ] | [ ] | [ ] | 待验收 |
| Coinbase Wallet | [ ] | [ ] | [ ] | [ ] | [ ] | 待验收 |
| Bitget Wallet | [ ] | [ ] | [ ] | [ ] | [ ] | 待验收 |

每个钱包还需确认：钱包名称与本地 Logo 正确、不会被误识别成 Phantom、页面刷新恢复符合预期、拒签能退出 loading、移动端键盘与弹层布局正常。使用低余额验收钱包和小额资产，不在仓库中记录密钥或账户导出数据。

## 当前支持清单

| 钱包 | 主要识别方式 | 兼容入口 | 连接/签名返回处理 | Logo 来源 |
| --- | --- | --- | --- | --- |
| Phantom | `window.phantom?.solana?.isPhantom`；Wallet Standard `name: "Phantom"` | `window.solana` legacy fallback | `connect().publicKey`、`signTransaction()` 序列化交易、`signAndSendTransaction()` signature | `@solana/wallet-adapter-phantom@0.9.29` |
| Backpack | Wallet Standard `name: "Backpack"`；`window.backpack?.isBackpack` | `window.backpack`、`window.solana` fallback | 同 Solana wallet adapter / injected provider 形态 | `@solana/wallet-adapter-backpack@0.1.14` |
| Solflare | Wallet Standard `name: "Solflare"`；`window.solflare?.isSolflare` | `window.solflare`、`window.solana` fallback | 同 Solana wallet adapter / injected provider 形态 | `@solana/wallet-adapter-solflare@0.6.33` |
| TokenPocket | Wallet Standard `name: "TokenPocket"` 或 `"TP Wallet"` 优先；旧标记 `isTokenPocket` | `window.solana` | `connect().publicKey`、`signTransaction()` 返回交易对象 | `@solana/wallet-adapter-tokenpocket@0.4.23` |
| Trust Wallet | Wallet Standard `name: "Trust Wallet"` 或 `"Trust"`；旧标记 `isTrust` | `window.trustwallet?.solana`、`window.solana` fallback | `Uint8Array` signature 会转 base58 | Trust Wallet 官方 `https://trustwallet.com/icon.svg?d57da504207bc776` |
| Coinbase Wallet | Wallet Standard `name: "Coinbase Wallet"` 或 `"Coinbase"` | `window.coinbaseSolana`、`window.solana` fallback | 支持 Wallet Standard accounts / signature 数组 | `@solana/wallet-adapter-coinbase@0.1.23` |
| Bitget Wallet | Wallet Standard `name: "Bitget Wallet"` 或旧 `"BitKeep"`；旧标记 `isBitKeep` | `window.bitkeep?.solana`、`window.solana` fallback | `connect().accounts[]`、`signTransaction()[].signedTransaction`、`signAndSendTransaction()[].signature` | `@solana/wallet-adapter-bitkeep@0.3.24` |

## 官方依据

- Phantom：<https://docs.phantom.com/solana/detecting-the-provider>
- TokenPocket：<https://github.com/TP-Lab/tp-js-sdk#13solanasvm>
- Bitget Wallet：<https://web3.bitget.com/en/docs/connect/mainnet/solana>
- Solflare：<https://docs.solflare.com/solflare/technical/integrate-solflare>
- Coinbase Wallet Standard：<https://docs.cdp.coinbase.com/wallets/ecosystem-compatibility/wallet-standard>
- Trust Wallet TrustConnect：<https://developer.trustwallet.com/developer/trustconnect/solana>
- Wallet Standard：<https://github.com/anza-xyz/wallet-standard/blob/master/WALLET.md>
- Backpack：<https://support.backpack.exchange/wallet/what-is-backpack-wallet>

## 实现原则

1. `window.solana.name` / Wallet Standard 名称优先于兼容标记。TokenPocket 的 provider 可能同时带 Phantom-compatible 行为，必须先按 `name: "TokenPocket"` / `"TP Wallet"` 识别。
2. 官方 namespace 优先于 generic fallback。Phantom 使用 `window.phantom.solana`，Bitget 使用 `window.bitkeep.solana`，其余保留既有兼容入口。
3. 连接结果同时支持传统 `publicKey` 和 Wallet Standard `accounts[]`。交易签名同时支持交易对象、`Uint8Array`、`{ signature: Uint8Array }`、`[{ signedTransaction }]`、`[{ signature }]`。
4. Logo 只读取 `public/assets/wallets/solana/` 中的本地文件，不依赖远端图片。

全部验收完成后，把稳定兼容结论并入 `project-status.md` 与 `ecosystem-runtime-boundary.md`，再删除本文件。
