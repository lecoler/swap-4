# Solana 钱包 Provider 兼容记录

更新时间：2026-07-03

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

- Phantom 官方文档说明 Solana provider 位于 `window.phantom.solana`，`window.solana` 仅用于 legacy 集成，检测应看 `isPhantom`：<https://docs.phantom.com/solana/detecting-the-provider>
- TokenPocket 官方 `tp-js-sdk` 说明 Solana/SVM 推荐 Wallet Standard，名称为 `TokenPocket`，也可直接使用 `window.solana.connect()`、`signTransaction()`、`signMessage()`：<https://github.com/TP-Lab/tp-js-sdk#13solanasvm>
- Bitget Wallet 官方 Solana 文档说明全局对象为 `window.bitkeep.solana`，并列出 Wallet Standard `connect`、`signTransaction`、`signAndSendTransaction` 的数组返回形态：<https://web3.bitget.com/en/docs/connect/mainnet/solana>
- Solflare 官方文档建议通过 Solana Wallet Adapter 或 Solflare Wallet SDK 集成；本项目不引入新 UI adapter，保留 injected/Wallet Standard 发现：<https://docs.solflare.com/solflare/technical/integrate-solflare>
- Coinbase 官方 Wallet Standard 文档说明 Solana Wallet Standard 可发现钱包 `name` / `icon`，并覆盖 connect、sign message、sign transaction、sign and send：<https://docs.cdp.coinbase.com/wallets/ecosystem-compatibility/wallet-standard>
- Trust Wallet 官方 TrustConnect 文档说明其 SDK 覆盖 EVM、Solana、Bitcoin，Solana 包提供连接、签名和交易 hooks；本项目保留 injected/Wallet Standard 兼容，不引入 TrustConnect 依赖：<https://developer.trustwallet.com/developer/trustconnect/solana>
- Wallet Standard 参考文档说明钱包 `name` 是展示给 dApp 的唯一名称，`icon` 是 data URI，并建议通过 Wallet Standard 注册以避免多个钱包争用 `window.solana` namespace：<https://github.com/anza-xyz/wallet-standard/blob/master/WALLET.md>
- Backpack 官方支持页确认 Backpack 是支持 Solana 的自托管多链钱包；未找到公开的专用 injected provider 最新文档，因此实现按 Wallet Standard `name: "Backpack"` 加旧 `window.backpack` 兼容：<https://support.backpack.exchange/wallet/what-is-backpack-wallet>

## 实现原则

1. `window.solana.name` / Wallet Standard 名称优先于兼容标记。TokenPocket 的 provider 可能同时带 Phantom-compatible 行为，必须先按 `name: "TokenPocket"` 识别，避免误展示为 Phantom。
2. 官方 namespace 优先于 generic fallback。Phantom 使用 `window.phantom.solana`，Bitget 使用 `window.bitkeep.solana`，其余保留既有 3.0/adapter 兼容入口。
3. 连接结果同时支持传统 `publicKey` 和 Wallet Standard `accounts[]`。交易签名同时支持交易对象、`Uint8Array`、`{ signature: Uint8Array }`、`[{ signedTransaction }]`、`[{ signature }]`。
4. Logo 作为静态资源放在 `public/assets/wallets/solana/`，连接弹窗、已连接钱包按钮和钱包详情只读取本地文件，不依赖远端图片。
