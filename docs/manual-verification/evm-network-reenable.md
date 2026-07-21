# EVM 多链入口恢复验收

更新时间：2026-07-21

状态：Ethereum、Base、XLayer 的链配置仍保留在 EVM runtime，但全局网络选择只开放 BSC。恢复任何一条链之前，必须先在独立开发分支完成该链能力确认，再逐链开放，不能一次性批量启用。

## 待验收链

| 网络 | Chain ID | 当前主要缺口 | 状态 |
| --- | ---: | --- | --- |
| Ethereum | 1 | 普通兑换 source、余额、WETH wrap、授权和提交 | [ ] 待验收 |
| Base | 8453 | 普通兑换 source、余额、WETH wrap、授权和提交 | [ ] 待验收 |
| XLayer | 196 | 普通兑换 source、余额、原生币处理、授权和提交 | [ ] 待验收 |

## 每条链的验收清单

- [ ] 内置 RPC 可用，quick/full 排名、fallback、区块浏览器链接和链 ID 正确。
- [ ] 注入钱包处于目标链时可以识别；链不一致提示和切换网络流程正确。
- [ ] 原生币与 ERC-20 余额、decimals、symbol 和代币图片正确。
- [ ] 至少一个有真实流动性的普通币对可以完成 Exact Input 和 Exact Output 询价。
- [ ] RouteFi 路径、协议、滑点、价格影响、税率候补和 Gas 预估不会沿用 BSC 配置。
- [ ] ERC-20 授权 spender、allowance 缓存刷新和交易提交目标正确。
- [ ] 原生币 wrap/unwrap 仅在链配置存在 `wrappedNative` 时开放并通过真实小额交易。
- [ ] 交易成功、拒签和链上失败三种状态均能正确退出 loading、刷新余额和记录交易。
- [ ] 桌面和移动视口的网络切换、Header、底部导航及弹层没有布局回归。

## 恢复入口

验收通过后再修改：

- `src/config/networks.ts`
- `src/ecosystems/evm/config/chains.ts`
- `src/ecosystems/evm/EvmShell.tsx`
- `src/shared/components/NetworkSelectionDialog.tsx`

每恢复一条链都要补充配置、单元测试、E2E 和项目状态；未通过的链继续保持不可选。
