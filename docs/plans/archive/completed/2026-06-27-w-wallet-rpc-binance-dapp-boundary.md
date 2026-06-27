# Wallet RPC Boundary and Binance DApp Browser Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将项目内置 RPC 读取层与钱包 provider 交易层彻底分离，并将当前项目支持的钱包接入方式全部对齐各自最新官方文档或最终版 EIP 标准；针对 Binance 交易所 App 内 DApp Browser 上架环境规范同一 Binance 钱包的 provider 来源选择，优先使用 `window.binancew3w.ethereum`。

**Architecture:** 普通链上读取只走 `config/node.ts` 管理的内置 RPC，并继续承接 `aggregate3`、quote、余额、授权和 metadata 等高频查询；钱包 provider 只负责连接、账号/链状态、`eth_gasPrice`、切链、签名、发交易和钱包能力。Binance 上架第一阶段不引入 WalletConnect 或 Binance 专有 SDK，除非 Binance 审核 checklist 明确要求。

**Tech Stack:** Preact, TypeScript, Vite, viem, EIP-1193 wallet provider, EIP-6963 provider discovery, Binance Web3 Wallet injected provider.

---

## 执行结果

状态：已执行完成。

- 已提交：`b507fee refactor: separate wallet provider from read rpc`。
- 普通链上读取统一走内置 RPC runtime，不再把钱包 provider 作为普通 read RPC endpoint 参与测速或 fallback。
- 钱包 provider 只负责连接、账号/链状态、`eth_gasPrice`、切链、签名、发交易和钱包能力。
- 内置 RPC client 按 `chainId + endpoint signature` 复用，避免 feature 内重复创建 public client / fallback transport。
- Binance App DApp Browser 使用官方 `window.binancew3w.ethereum`；不保留 `window.BinanceChain` 等未确认旧 namespace。
- 当前支持钱包按官方文档或 EIP-1193/EIP-6963 标准接入，无法确认官方文档的专用 namespace 不作为独立钱包入口。

## 1. 背景和结论

当前项目已经有相对统一的内置 RPC 管理链路：

```txt
src/config/node.ts
  -> src/domains/rpc/rpc-config.ts
  -> src/domains/rpc/rpc-selector.ts
  -> src/domains/rpc/public-read-client.ts
```

但目前仍有几个边界问题：

1. `AppShell` 会把第一个检测到的钱包 provider 传入 `startRpcSelection()`。
2. `rpc-selector` 会把 injected provider 当成普通 RPC endpoint 参与测速。
3. `public-read-client` 支持通过 `custom(wallet.provider)` 做普通 read transport。
4. `eth_gasPrice` 当前更像普通 gas cache，但业务上它属于钱包交易上下文。
5. Binance DApp Browser 场景下，当前 `providers.ts` 仍包含 `window.BinanceChain` 这类 Binance 旧注入入口；Binance 最新文档未要求兼容该入口，本项目尚未上线，不保留这类旧兼容路径。
6. `wallet_getCapabilities` 当前可能在 batch 设置、swap submit、tx batch 中重复查询。
7. 计划需要明确 active wallet 运行时必须全局唯一，避免多个模块各自维护 provider、重复监听钱包事件或重复触发钱包侧 RPC，破坏既有 RPC 调用次数优化。
8. 计划也需要明确内置 RPC runtime 必须全局统一，避免各 feature 自行创建 public client、fallback transport、RPC selection 或轮询入口，导致内置节点 RPC 调用次数和客户端资源占用失控。
9. 当前 `handler-client`、`wallet/balances` 仍存在可传 `rpcUrl` 后自建 `createPublicClient(http(...))` 的逃逸路径，计划必须要求移除。
10. 当前 swap/liquidity 交易回执等待、liquidity approval allowance 检查会通过 `custom(wallet.provider)` 创建 public client 轮询或读取，这会增加钱包 provider RPC 压力；计划必须改为内置 RPC。
11. 当前 `providers.ts` 只靠钱包私有 namespace、非标准 `ethereum.providers[]` 和若干 flag 识别钱包；MetaMask、Binance、TokenPocket 官方文档均已提到 EIP-6963，继续只靠 `ethereum.providers[]` 不符合最新多钱包发现方式。
12. Gate 目前没有找到可引用的官方 EVM injected provider 文档；本项目不能继续把 `window.gatewallet` 当成已确认官方入口。若后续无法补充官方文档，Gate 只能通过 EIP-6963 / 通用 EIP-1193 injected provider 出现，不保留专门 namespace 假设。

本计划的核心结论：

```txt
普通查询：只走项目内置 RPC。
交易相关钱包能力：只走当前 active wallet provider。
钱包发现：只按官方文档入口或最终版 EIP 标准实现，不按历史经验猜 namespace。
Binance DApp Browser：当同一个 Binance 钱包暴露多个 provider 来源时，优先使用 window.binancew3w.ethereum。
```

Binance 最新官方文档决策依据：

1. Binance Web3 Wallet Introduction 明确说明 EVM DApp 可使用 WalletConnect v2 和 EIP-1193 injected provider，基础接入不需要专有 SDK。
2. EVM-Compatible Provider 文档明确说明 Binance App DApp Browser 内会自动注入 `window.binancew3w.ethereum`。
3. 同一页文档将旧的 `@binance/w3w-rainbow-connector-v2` 等专有 connector 标为 deprecated，并建议使用标准 WalletConnect v2 或 injected provider。

因此，本项目 Binance 上架目标路径只以 `window.binancew3w.ethereum` 作为 Binance App DApp Browser 的官方 provider 来源；不保留 `window.BinanceChain` 旧兼容 fallback，除非后续 Binance 最新文档明确要求。

### 1.1 当前支持钱包的官方依据

本表是执行本计划时的钱包接入 source of truth。新增、删除或调整钱包检测入口前，必须先更新本表并附官方文档链接；不能凭历史经验、社区帖子或钱包 flag 名称猜测。

| 钱包 | 当前 UI 支持 | 最新官方依据 | 接入结论 |
| --- | --- | --- | --- |
| MetaMask | `metamask` | MetaMask Ethereum Provider API：provider 遵循 EIP-1193，注入为 `window.ethereum`；官方推荐 EIP-6963 做多 injected provider 发现。<https://docs.metamask.io/metamask-connect/evm/reference/provider-api/> | 优先通过 EIP-6963 获取用户选择的 MetaMask provider；未发现 EIP-6963 时才用 `window.ethereum.isMetaMask` 作为 fallback。`isMetaMask` 是非标准属性，不能覆盖更明确的官方 namespace / EIP-6963 选择。 |
| TokenPocket | `tokenpocket` | TokenPocket Ethereum Provider API：检测 `window.ethereum` 或 `window.tokenpocket.ethereum`，支持 EIP-1193，并说明支持 EIP-6963。<https://help.tokenpocket.pro/developer-en/extension-wallet/api-reference/ethereum-provider-api> | 保留 `window.tokenpocket.ethereum` 官方 namespace；同时接入 EIP-6963。不要只依赖 `window.ethereum.providers[]`。 |
| OKX Wallet | `okx` | OKX Wallet DApp Connect：Extension Wallet 使用 `window.okxwallet`，连接使用 `okxwallet.request({ method: 'eth_requestAccounts' })`；OKX 也提供 App Wallet SDK/UI，但 ProviderAPI 是官方可选接入方式。<https://web3.okx.com/onchainos/dev-docs/wallet/dapp-connect/chains/evm/provider> | 保留 `window.okxwallet` 官方 namespace。App Wallet 外部浏览器深链/SDK 不在本阶段引入；若后续需要 OKX App 外部浏览器唤起，再单独建计划并征求是否加 SDK。 |
| Binance Web3 Wallet | `binance` | Binance EVM-Compatible Provider：Binance App DApp Browser 自动注入 `window.binancew3w.ethereum`；EIP-6963 也支持；旧专有 connector deprecated。<https://developers.binance.com/docs/binance-w3w/evm-compatible-provider> | Binance 身份只来自 `window.binancew3w.ethereum` 或 EIP-6963 明确宣布的 Binance provider；移除 `window.BinanceChain` 和 generic provider flag 分类，不做旧版本兼容。 |
| Gate Wallet | `gate` | 截至 2026-06-27，本次核对未找到 Gate 官方 EVM injected provider / DApp Provider API 文档能证明 `window.gatewallet` 是当前官方入口。 | 不保留 `window.gatewallet` 专用入口假设；Gate 若支持 EIP-6963 或标准 `window.ethereum`，可作为 EIP-6963 / generic injected provider 出现。若要保留独立 Gate 按钮，必须先补 Gate 官方 provider 文档。 |
| Injected Wallet | `injected` | EIP-1193 Final：provider 必须实现 `request()` 和 `accountsChanged` / `chainChanged` 等事件；EIP-6963 Final：推荐用事件发现多个 injected provider。<https://eips.ethereum.org/EIPS/eip-1193> / <https://eips.ethereum.org/EIPS/eip-6963> | 通用 injected 只作为最后 fallback，不再依赖非标准 `ethereum.providers[]` 作为主要多钱包来源。 |

## 2. 非目标

本计划不做以下内容：

1. 不引入 WalletConnect / Reown AppKit。
2. 不引入 Binance 专有 SDK，除非后续 Binance 上架 checklist 明确要求。
3. 不为每个钱包复制一套完整 adapter。
4. 不恢复 injected provider 作为默认 read RPC。
5. 不做无关 UI 重构。
6. 不改 Swap 的 mode 业务规则。
7. 不保留官方文档无法证明的旧 namespace / 旧 SDK / 旧 connector 兼容路径；如确需兼容，必须先询问并得到明确确认。

## 3. 目标调用边界

| 调用 | 通道 | 说明 |
| --- | --- | --- |
| `balanceOf` | 内置 RPC | 可进入 `aggregate3` |
| native balance | 内置 RPC | 可进入 `aggregate3` / multicall read plan |
| `allowance` | 内置 RPC | 仍由 allowance cache / readiness 维护 |
| token `name/symbol/decimals` | 内置 RPC | 缺省 metadata 读取 |
| Handler `detectTokenPoolTypes` | 内置 RPC | selection orchestrator 聚合读取 |
| Handler price / tax / simulate | 内置 RPC | 高频查询不走钱包 |
| RouteFi quote | 内置 RPC | quote / static call 不走钱包 |
| Multicall3 / `aggregate3` | 内置 RPC | RPC 优化主路径 |
| `eth_blockNumber` | 内置 RPC | 测速、调试、缓存新鲜度 |
| `eth_gasPrice` | 钱包 provider | 交易 gas 上下文，按 active wallet 查询 |
| `eth_requestAccounts` | 钱包 provider | 连接钱包 |
| `eth_chainId` for wallet state | 钱包 provider | 读取钱包当前链 |
| `wallet_switchEthereumChain` | 钱包 provider | 切链 |
| `eth_sendTransaction` | 钱包 provider | approve / swap / liquidity tx |
| transaction receipt polling | 内置 RPC | 交易发出后的回执轮询是查询，不占用钱包 provider |
| liquidity approval allowance check | 内置 RPC | allowance 查询不走钱包 provider |
| `wallet_getCapabilities` | 钱包 provider | 钱包批量交易能力 |
| `wallet_sendCalls` | 钱包 provider | EIP-5792 batch tx |

## 4. Active wallet singleton contract

必须严格遵守以下约束：

1. 运行时只允许一个 active wallet 实例，即一个 `WalletState | undefined`。
2. 业务模块不得自行调用 `detectWalletProviders()` 获取新 provider；检测钱包只允许发生在 App 启动、打开钱包弹层或用户显式刷新钱包列表。
3. Swap、Liquidity、gas、capabilities、transactions、batch tx 都必须复用同一个 active wallet 对象。
4. 钱包事件监听只能绑定在当前 active wallet provider 上，并且 provider/account/chain 变化时必须清理旧监听。
5. `wallet-gas-price`、`wallet-capabilities-cache` 等缓存必须以 `walletId + account + chainId` 为 key，不能以临时 provider 引用创建多份缓存。
6. 任何普通 read client 不得用 `custom(wallet.provider)` 创建查询 transport。
7. 钱包 provider 不得进入 `rpc-selector`，避免普通查询、测速和 fallback 消耗钱包侧 RPC。
8. 新增钱包相关功能时，只能接收 active wallet 参数或从统一 wallet runtime/hook 获取；不得在 feature 内部重新检测或缓存另一个钱包实例。
9. `custom(wallet.provider)` 只允许用于 `createSelectedWalletClient()` 这类交易发送 client，不允许用于 receipt polling、allowance、balance 或其它 read。

验收时必须检查：

```bash
rg -n "detectWalletProviders\\(" src
rg -n "custom\\(.*wallet\\.provider|kind: 'injected'|source: 'injected'" src
```

预期：

1. `detectWalletProviders()` 只出现在 App 级钱包入口，不出现在 Swap/RouteFi/refresh/gas/capabilities 高频路径。
2. `custom(wallet.provider)` 不出现在普通 read RPC 代码中。
3. `rpc-selector` 不再包含 injected endpoint。

## 5. Built-in RPC runtime singleton contract

必须严格遵守以下约束：

1. 每条 chain 只允许一个统一的内置 RPC runtime 入口。
2. `startRpcSelection(chainId)` 只能由 App 级启动流程触发，并且继续保持每条 chain in-flight 去重和结果缓存；feature 模块不得自行触发 RPC selection。
3. 所有普通 read 必须通过 `src/domains/rpc/public-read-client.ts` 或其上层 `read-multicall` / `aggregate-read-plan` 进入，不允许 feature 内部直接 `createPublicClient(http(...))`。
4. `public-read-client` 应缓存 viem public client，缓存 key 至少包含 `chainId` 和 selected endpoints signature，避免每个调用点重复创建 fallback transport。
5. selected endpoints 变化时允许创建新 client，但不能在同一 selected endpoints 下重复创建多个长期 client。
6. NodeReal/configured endpoints 只能由 `src/config/node.ts` 和 `src/domains/rpc/rpc-config.ts` 管理，feature 模块不得读取节点 URL 自行请求。
7. `rpc-selector` 负责节点测速和排序；`public-read-client` 负责共享 read client；业务模块只消费 read client，不感知具体节点列表。
8. 所有定时/轮询类读取仍由现有 scheduler / swap-refresh 控制，不能因为新增 RPC runtime cache 而新增额外轮询。
9. 不保留 `rpcUrl?: string` 这类绕过共享 RPC runtime 的普通读取参数，除非是测试专用 helper 且不在生产路径导出。

验收时必须检查：

```bash
rg -n "createPublicClient|http\\(|webSocket\\(" src
rg -n "getConfiguredRpcEndpoints|getSelectedRpcEndpoints|startRpcSelection\\(" src
```

预期：

1. `createPublicClient` / `http` / `webSocket` 只出现在 RPC runtime、明确的钱包交易辅助或测试允许范围内；普通 feature 不直接创建 read client。
2. `startRpcSelection()` 只由 App 级入口触发。
3. `getSelectedRpcEndpoints()` 只由 shared public read client 消费。
4. 内置 RPC client 缓存能证明同一 chain + endpoint signature 复用同一个 public client。

## 6. Wallet 适配策略

不要为每个钱包写一套完整 adapter。先采用：

```txt
Base EIP-1193 helpers
  + Wallet profile / provider detection priority
  + 有差异的钱包再补轻量 patch
```

当前阶段的最小结构：

```txt
src/domains/wallet/providers.ts
src/domains/wallet/eip6963.ts
src/domains/wallet/eip1193.ts
src/domains/wallet/wallet-gas-price.ts
src/domains/wallet/wallet-capabilities-cache.ts
```

Provider detection 必须按以下优先级实现：

1. 官方明确 namespace：`window.binancew3w.ethereum`、`window.okxwallet`、`window.tokenpocket.ethereum`。
2. EIP-6963 announced providers：用于 MetaMask、Binance、TokenPocket 和其它支持 EIP-6963 的钱包，保留 provider detail 的 `info.name` / `info.rdns` 仅用于展示和去重，不把 `rdns` 当成不可伪造的安全凭据。
3. `window.ethereum` fallback：只在 EIP-6963 和官方 namespace 都没有提供更明确的 provider 时作为 generic injected 或 MetaMask / TokenPocket fallback 使用。

不再使用：

1. `window.BinanceChain`。
2. 未经官方文档确认的 `window.gatewallet` 专用入口。
3. `window.ethereum.providers[]` 作为多钱包主发现机制；它不是 EIP-6963，也不是各钱包官方最新推荐路径。
4. `isOKExWallet` 这类历史命名 fallback，除非 OKX 最新文档重新要求。

如果后续 Binance 审核明确要求 SDK，再新增：

```txt
src/domains/wallet/binance-wallet-adapter.ts
```

## 6.1 Task 0: Official provider discovery baseline

**Files:**

- Create: `src/domains/wallet/eip6963.ts`
- Modify: `src/domains/wallet/providers.ts`
- Modify: `src/domains/wallet/wallet-types.ts`
- Modify: `src/app/layout/AppShell.tsx`
- Test: `tests/unit/wallet-providers.test.ts`

**Goal:** 将钱包发现从“猜 namespace / 扫 `ethereum.providers[]`”调整为“官方 namespace + EIP-6963 + generic fallback”，并保持 App 级唯一 active wallet 约束。

**Implementation requirements:**

1. 新增 EIP-6963 类型和发现函数，监听 `eip6963:announceProvider`，再 dispatch `eip6963:requestProvider`。
2. 发现函数必须有短超时预算，不能阻塞首屏；建议只在 AppShell mount 后 idle / 打开钱包弹层时刷新钱包列表。
3. `WalletTarget` 增加可选 `source` / `rdns` / `eip6963Name` 字段，方便开发日志和人工验收确认 provider 来源。
4. `detectWalletProviders()` 保留同步官方 namespace fallback，但增加一个参数接收已收集的 EIP-6963 providers。
5. 去重优先级：同一 provider 引用只显示一次；同一 wallet id 的官方 namespace 优先于 generic fallback；EIP-6963 provider 应保留用户可选项，不被 `window.ethereum` 覆盖。
6. 钱包弹层仍由用户选择目标钱包；“优先级”只用于同一个钱包暴露多个入口时选 canonical provider，不替用户决定连接哪个钱包。
7. AppShell 不得在 Swap/Liquidity 内部重新检测钱包；钱包列表刷新仍只在 App 级入口执行。

**Tests to add/update:**

1. EIP-6963 announced MetaMask appears as `metamask` with `source: 'eip6963'`.
2. EIP-6963 announced Binance appears as `binance` only when announcement/name/known source matches Binance profile; generic `isBinanceWallet` flag alone 不再分类为 Binance。
3. `window.binancew3w.ethereum` wins over `window.ethereum` Binance-like flag.
4. `window.BinanceChain` no longer registers Binance.
5. `window.gatewallet` no longer creates a dedicated `gate` wallet without official source; if Gate is discovered via EIP-6963, it may render from announced metadata or generic injected profile.
6. `window.ethereum.providers[]` is ignored or only used as a last-resort legacy generic list after explicit user approval；本计划默认移除。

## 7. Task 1: Binance DApp Browser provider source priority

**Files:**

- Modify: `src/domains/wallet/providers.ts`
- Test: `tests/unit/wallet-providers.test.ts`

**Goal:** 按 Binance 最新 EVM-Compatible Provider 文档，Binance App 内 DApp Browser 的目标 provider 是 `window.binancew3w.ethereum`。项目内部应将它作为 Binance 钱包的 canonical provider；不为 Binance 旧注入入口做兼容 fallback。这不改变用户在钱包连接弹窗里选择 MetaMask、OKX、TokenPocket、Binance 或其它钱包的权利。

**Step 1: Add failing tests**

在 `tests/unit/wallet-providers.test.ts` 增加用例：

```ts
it('uses binancew3w.ethereum as the Binance DApp browser provider', () => {
  const binancew3wProvider = provider({ isBinanceWallet: true });

  const [wallet] = detectWalletProviders({
    binancew3w: { ethereum: binancew3wProvider },
  });

  expect(wallet.id).toBe('binance');
  expect(wallet.label).toBe('Binance Web3 Wallet');
  expect(wallet.provider).toBe(binancew3wProvider);
});

it('does not register legacy BinanceChain without the documented binancew3w provider', () => {
  const binanceChain = provider({ isBinance: true });
  const wallets = detectWalletProviders({ BinanceChain: binanceChain });

  expect(wallets.some((wallet) => wallet.id === 'binance')).toBe(false);
});

it('does not classify generic ethereum providers as Binance without binancew3w', () => {
  const binanceLikeProvider = provider({ isBinanceWallet: true });
  const wallets = detectWalletProviders({
    ethereum: { providers: [binanceLikeProvider] } as never,
  });

  expect(wallets.some((wallet) => wallet.id === 'binance')).toBe(false);
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm vitest run tests/unit/wallet-providers.test.ts
```

Expected: new tests fail until legacy `BinanceChain` detection is removed and Binance detection follows the official `binancew3w.ethereum` path.

**Step 3: Implement provider source priority**

按 Binance 最新文档调整 `src/domains/wallet/providers.ts` 的 Binance 检测逻辑：

```ts
add(unwrapProvider(win.binancew3w), 'binance');
```

同时移除 `WalletWindow.BinanceChain` 类型和对应检测调用，并且不要再通过 generic `ethereum.providers[]` 中的 `isBinance` / `isBinanceWallet` 标识把 provider 分类成 Binance。Binance 钱包身份只来自官方文档路径 `window.binancew3w.ethereum`。`unwrapProvider()` 仍需支持 `{ ethereum }` 形式，以便读取 `window.binancew3w.ethereum`。

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm vitest run tests/unit/wallet-providers.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/domains/wallet/providers.ts tests/unit/wallet-providers.test.ts
git commit -m "fix: prefer binance dapp browser provider"
```

## 8. Task 2: Remove injected provider from RPC selection

**Files:**

- Modify: `src/app/layout/AppShell.tsx`
- Modify: `src/domains/rpc/rpc-selector.ts`
- Modify: `src/domains/rpc/rpc-config.ts`
- Modify: `src/domains/rpc/public-read-client.ts`
- Test: `tests/unit/rpc-selector.test.ts`
- Test: `tests/unit/rpc-config.test.ts`

**Goal:** 内置 RPC selection 只管理 `config/node.ts` 中的 NodeReal / configured HTTP / WSS endpoints，不再接收或测速 injected wallet provider。

**Step 1: Add failing tests**

更新 `tests/unit/rpc-selector.test.ts`：

1. 删除或改写当前 `startRpcSelection({ chainId: 56, injectedProvider })` 用例。
2. 新增断言：`startRpcSelection({ chainId: 56 })` 不调用任何钱包 provider。
3. 新增断言：selected endpoints 不包含 `kind: 'injected'`。
4. 新增或更新 AppShell 测试：启动 RPC selection 时不向 `startRpcSelection` 传钱包 provider。

示例：

```ts
it('does not probe injected providers during rpc selection', async () => {
  await startRpcSelection({ chainId: 56 });
  const endpoints = getSelectedRpcEndpoints(56);

  expect(endpoints.some((endpoint) => endpoint.kind === 'injected')).toBe(false);
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm vitest run tests/unit/rpc-selector.test.ts tests/unit/rpc-config.test.ts
```

Expected: FAIL until implementation removes injected support.

**Step 3: Update `AppShell`**

Change:

```ts
void startRpcSelection({ chainId, injectedProvider: detected[0]?.provider }).catch(() => undefined);
```

To:

```ts
void startRpcSelection({ chainId }).catch(() => undefined);
```

**Step 4: Remove injected endpoint type from RPC config/selector**

In `src/domains/rpc/rpc-config.ts`:

```ts
export type RpcEndpointKind = 'http' | 'wss';
export type RpcEndpointSource = 'nodereal' | 'configured';
```

In `src/domains/rpc/rpc-selector.ts`, remove:

```ts
interface Eip1193ReadProvider
provider?: Eip1193ReadProvider
probeInjected()
buildCandidates(chainId, injectedProvider)
attachInjectedInvalidation()
invalidationAttachedProviders
```

Keep:

```ts
function buildCandidates(chainId: number): RuntimeRpcEndpoint[] {
  return getConfiguredRpcEndpoints(chainId);
}
```

**Step 5: Remove injected transport from public read client**

In `src/domains/rpc/public-read-client.ts`, remove:

```ts
import { custom } from 'viem';
if (endpoint.kind === 'injected' && endpoint.provider) return custom(endpoint.provider as never, { retryCount: 0 });
```

Only keep `http()` and `webSocket()`.

**Step 6: Run tests**

Run:

```bash
pnpm vitest run tests/unit/rpc-selector.test.ts tests/unit/rpc-config.test.ts
```

Expected: PASS.

**Step 7: Commit**

```bash
git add src/app/layout/AppShell.tsx src/domains/rpc/rpc-selector.ts src/domains/rpc/rpc-config.ts src/domains/rpc/public-read-client.ts tests/unit/rpc-selector.test.ts tests/unit/rpc-config.test.ts
git commit -m "refactor: keep wallet provider out of rpc selection"
```

## 9. Task 3: Shared public read client cache and remove read escape hatches

**Files:**

- Modify: `src/domains/rpc/public-read-client.ts`
- Modify: `src/domains/handler/handler-client.ts`
- Modify: `src/domains/wallet/balances.ts`
- Modify: `src/domains/wallet/transactions.ts`
- Modify: `src/features/liquidity/liquidity-transactions.ts`
- Test: Create `tests/unit/public-read-client.test.ts` if missing, or extend the existing RPC tests.
- Test: `tests/unit/handler-config.test.ts`
- Test: `tests/unit/transactions.test.ts`
- Test: `tests/unit/liquidity-transactions.test.ts`

**Goal:** 内置 RPC read client 必须全局统一复用，避免同一 chain 和同一 selected endpoints 下重复创建 viem public client / fallback transport；同时移除生产读取路径中绕过 shared RPC runtime 的 `rpcUrl` / wallet public client 逃逸路径。

**Step 1: Add failing tests**

Create or update tests to assert:

```ts
it('reuses public read client for the same chain and endpoint signature', () => {
  const first = createPublicReadClient(56);
  const second = createPublicReadClient(56);

  expect(second).toBe(first);
});
```

If existing implementation currently creates a new client each call, this test should fail.

**Step 2: Remove ad-hoc HTTP read clients**

Remove or restrict these production read escape hatches:

1. `src/domains/handler/handler-client.ts`
   - Remove `rpcUrl?: string` from `createHandlerPublicClient()`.
   - Always use `createPublicReadClient(chainId)`.
   - If tests need a custom client, use existing function injection in handler modules instead of passing an RPC URL.

2. `src/domains/wallet/balances.ts`
   - Remove optional `rpcUrl?: string` parameters from balance readers.
   - `createBalanceClient()` must always use `createPublicReadClient(chainId)`.
   - High-frequency swap path should continue to prefer queued multicall.

3. `src/domains/wallet/transactions.ts`
   - `waitForSubmittedTxReceipt()` must use `createPublicReadClient(state.chainId)`, not `createPublicClient({ transport: custom(state.provider) })`.
   - `custom(state.provider)` remains only for sending transactions through `createSelectedWalletClient()`.

4. `src/features/liquidity/liquidity-transactions.ts`
   - Remove `createWalletPublicClient()`.
   - Receipt waits use `createPublicReadClient(state.chainId)`.
   - `resolveLiquidityApprovalTxs()` allowance reads use `createPublicReadClient(state.chainId)` or shared allowance helper, not wallet provider.

**Step 3: Implement endpoint signature cache**

In `src/domains/rpc/public-read-client.ts`:

```ts
const clientCache = new Map<string, ReturnType<typeof createPublicClient>>();

function endpointSignature(endpoints: RuntimeRpcEndpoint[]): string {
  return endpoints
    .map((endpoint) => `${endpoint.id}:${endpoint.kind}:${endpoint.url ?? ''}:${endpoint.disabled ? 'disabled' : 'enabled'}`)
    .join('|');
}

export function createPublicReadClient(chainId: number) {
  const chain = getChain(chainId);
  const endpoints = getSelectedRpcEndpoints(chainId).filter((endpoint) => !endpoint.disabled);
  const signature = endpointSignature(endpoints);
  const cacheKey = `${chainId}:${signature}`;
  const cached = clientCache.get(cacheKey);
  if (cached) return cached;

  // existing transport creation

  clientCache.set(cacheKey, client);
  return client;
}

export function clearPublicReadClientCacheForTests(): void {
  clientCache.clear();
}
```

Implementation notes:

1. Signature must include disabled state so provider invalidation does not reuse stale client.
2. Do not include injected provider because Task 2 removes it.
3. Do not add polling or ranking here; viem fallback remains `rank: false`.

**Step 4: Run tests**

Run:

```bash
pnpm vitest run tests/unit/public-read-client.test.ts tests/unit/rpc-selector.test.ts tests/unit/rpc-config.test.ts tests/unit/handler-config.test.ts tests/unit/transactions.test.ts tests/unit/liquidity-transactions.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/domains/rpc/public-read-client.ts src/domains/handler/handler-client.ts src/domains/wallet/balances.ts src/domains/wallet/transactions.ts src/features/liquidity/liquidity-transactions.ts tests/unit/public-read-client.test.ts tests/unit/handler-config.test.ts tests/unit/transactions.test.ts tests/unit/liquidity-transactions.test.ts
git commit -m "refactor: cache public read clients"
```

## 10. Task 4: Wallet gas price service

**Files:**

- Create: `src/domains/wallet/wallet-gas-price.ts`
- Delete: `src/domains/wallet/gas-price-cache.ts`
- Modify: `src/domains/wallet/use-gas-speed-settings.ts`
- Modify: `src/app/layout/AppShell.tsx`
- Delete: `tests/unit/gas-price-cache.test.ts`
- Create: `tests/unit/wallet-gas-price.test.ts`
- Test: `tests/unit/use-gas-speed-settings.test.tsx`

**Goal:** `eth_gasPrice` 属于钱包交易层，统一从 active wallet provider 查询，并使用 wallet/account/chain 维度缓存；首屏不再 idle 预热 gas price。

**Step 1: Add failing tests**

Create `tests/unit/wallet-gas-price.test.ts`:

```ts
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { clearWalletGasPriceCacheForTests, loadWalletGasPriceWei } from '../../src/domains/wallet/wallet-gas-price';
import type { WalletState } from '../../src/domains/wallet/wallet-types';

function walletWithProvider(request: ReturnType<typeof vi.fn>): WalletState {
  return {
    walletId: 'binance',
    account: '0x1111111111111111111111111111111111111111',
    chainId: 56,
    provider: { request },
  };
}

describe('wallet gas price', () => {
  beforeEach(() => clearWalletGasPriceCacheForTests());

  it('loads gas price from wallet provider', async () => {
    const request = vi.fn().mockResolvedValue('0x165a0bc00');
    await expect(loadWalletGasPriceWei(walletWithProvider(request))).resolves.toBe('6000000000');

    expect(request).toHaveBeenCalledWith({ method: 'eth_gasPrice' });
  });

  it('dedupes repeated loads for the same wallet account and chain', async () => {
    const request = vi.fn().mockResolvedValue('0x165a0bc00');
    const wallet = walletWithProvider(request);

    await Promise.all([loadWalletGasPriceWei(wallet), loadWalletGasPriceWei(wallet)]);

    expect(request).toHaveBeenCalledTimes(1);
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm vitest run tests/unit/wallet-gas-price.test.ts
```

Expected: FAIL because module does not exist.

**Step 3: Implement `wallet-gas-price.ts`**

Implementation requirements:

```ts
import type { WalletState } from './wallet-types';

const DEFAULT_TTL_MS = 15_000;
const cache = new Map<string, { value: string; expiresAt: number }>();
const inFlight = new Map<string, Promise<string>>();

function cacheKey(wallet: WalletState): string {
  return `${wallet.walletId}:${wallet.account.toLowerCase()}:${wallet.chainId}`;
}

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

export function getCachedWalletGasPriceWei(wallet: WalletState): string | undefined {
  const item = cache.get(cacheKey(wallet));
  if (!item || item.expiresAt <= now()) return undefined;
  return item.value;
}

export async function loadWalletGasPriceWei(wallet: WalletState, ttlMs = DEFAULT_TTL_MS): Promise<string> {
  const key = cacheKey(wallet);
  const cached = getCachedWalletGasPriceWei(wallet);
  if (cached) return cached;
  const existing = inFlight.get(key);
  if (existing) return existing;

  const promise = wallet.provider.request<string>({ method: 'eth_gasPrice' })
    .then((hex) => BigInt(hex).toString())
    .then((value) => {
      cache.set(key, { value, expiresAt: now() + ttlMs });
      return value;
    })
    .finally(() => inFlight.delete(key));

  inFlight.set(key, promise);
  return promise;
}

export function clearWalletGasPriceCacheForTests(): void {
  cache.clear();
  inFlight.clear();
}
```

Implementation constraints:

1. `loadWalletGasPriceWei()` 只能接收 active wallet，不允许内部调用 `detectWalletProviders()`。
2. 不允许创建新的 wallet provider 实例。
3. 同一 active wallet/account/chain 的并发请求必须复用 in-flight promise。

**Step 4: Remove AppShell idle gas preload**

In `src/app/layout/AppShell.tsx`, remove:

```ts
import { preloadDefaultGasPriceWei } from '../../domains/wallet/gas-price-cache';
```

Remove effect labeled `idle-gas-preload`.

Delete the old public gas cache files:

```txt
src/domains/wallet/gas-price-cache.ts
tests/unit/gas-price-cache.test.ts
```

Do not keep a second default gas price cache that reads from internal RPC.

**Step 5: Update gas speed hook**

In `src/domains/wallet/use-gas-speed-settings.ts`, switch default gas loading to wallet source:

```ts
if (!input.wallet) {
  setDefaultGasPriceWei(undefined);
  return;
}

setDefaultGasPriceWei(await loadWalletGasPriceWei(input.wallet));
```

Wallet provider failure should leave default gas undefined and surface the existing UI error path if present. Do not fallback to internal RPC.

**Step 6: Run tests**

Run:

```bash
pnpm vitest run tests/unit/wallet-gas-price.test.ts tests/unit/use-gas-speed-settings.test.tsx tests/unit/gas-speed.test.ts tests/unit/gas-overrides.test.ts
```

Expected: PASS.

**Step 7: Commit**

```bash
git add src/domains/wallet/wallet-gas-price.ts src/domains/wallet/use-gas-speed-settings.ts src/app/layout/AppShell.tsx tests/unit/wallet-gas-price.test.ts tests/unit/use-gas-speed-settings.test.tsx tests/unit/gas-speed.test.ts tests/unit/gas-overrides.test.ts
git rm src/domains/wallet/gas-price-cache.ts tests/unit/gas-price-cache.test.ts
git commit -m "feat: load gas price from active wallet"
```

## 11. Task 5: Wallet capabilities cache

**Files:**

- Create: `src/domains/wallet/wallet-capabilities-cache.ts`
- Modify: `src/domains/wallet/use-batch-settings.ts`
- Modify: `src/features/swap/page/use-swap-submit.ts`
- Modify if Swap runtime splitting already ran: `src/features/swap/page/swap-submit-runtime.ts`
- Modify: `src/domains/wallet/tx-batch.ts`
- Test: `tests/unit/eip5792.test.ts`
- Test: `tests/unit/use-batch-settings.test.tsx`
- Test: `tests/unit/tx-batch.test.ts`
- Create: `tests/unit/wallet-capabilities-cache.test.ts`

**Goal:** 同一 `walletId/account/chainId` 的 `wallet_getCapabilities` 只查一次，并在 batch 设置、swap submit、tx batch 中复用。

该 cache 只能基于 active wallet 读取，不允许 feature 模块重新检测 provider 或创建第二个 wallet 实例。

**Step 1: Add failing tests**

Create `tests/unit/wallet-capabilities-cache.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearWalletCapabilitiesCacheForTests, loadAtomicBatchSupport } from '../../src/domains/wallet/wallet-capabilities-cache';
import type { WalletState } from '../../src/domains/wallet/wallet-types';

function walletWithProvider(request: ReturnType<typeof vi.fn>): WalletState {
  return {
    walletId: 'binance',
    account: '0x1111111111111111111111111111111111111111',
    chainId: 56,
    provider: { request },
  };
}

describe('wallet capabilities cache', () => {
  beforeEach(() => clearWalletCapabilitiesCacheForTests());

  it('dedupes atomic batch support reads', async () => {
    const request = vi.fn().mockResolvedValue({
      '0x38': { atomic: { status: 'supported' } },
    });
    const wallet = walletWithProvider(request);

    await Promise.all([loadAtomicBatchSupport(wallet), loadAtomicBatchSupport(wallet)]);

    expect(request).toHaveBeenCalledTimes(1);
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm vitest run tests/unit/wallet-capabilities-cache.test.ts
```

Expected: FAIL because module does not exist.

**Step 3: Implement cache wrapper**

Implementation outline:

```ts
import { supportsAtomicBatch } from './eip5792';
import type { WalletState } from './wallet-types';

const cache = new Map<string, boolean>();
const inFlight = new Map<string, Promise<boolean>>();

function key(wallet: WalletState): string {
  return `${wallet.walletId}:${wallet.account.toLowerCase()}:${wallet.chainId}`;
}

export function getCachedAtomicBatchSupport(wallet: WalletState): boolean | undefined {
  return cache.get(key(wallet));
}

export function loadAtomicBatchSupport(wallet: WalletState): Promise<boolean> {
  const cacheKey = key(wallet);
  if (cache.has(cacheKey)) return Promise.resolve(cache.get(cacheKey) as boolean);
  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const promise = supportsAtomicBatch(wallet)
    .then((supported) => {
      cache.set(cacheKey, supported);
      return supported;
    })
    .finally(() => inFlight.delete(cacheKey));

  inFlight.set(cacheKey, promise);
  return promise;
}

export function clearWalletCapabilitiesCacheForTests(): void {
  cache.clear();
  inFlight.clear();
}
```

**Step 4: Replace direct support reads**

Replace:

```ts
supportsAtomicBatch(wallet)
```

With:

```ts
loadAtomicBatchSupport(wallet)
```

In:

```txt
src/domains/wallet/use-batch-settings.ts
src/features/swap/page/use-swap-submit.ts
src/features/swap/page/swap-submit-runtime.ts, if swap submit runtime splitting has already been executed
src/domains/wallet/tx-batch.ts
```

For `tx-batch.ts`, preserve `skipSupportCheck` semantics.

Cross-plan note: preferred order is to execute this wallet/RPC boundary plan before the Swap runtime code splitting plan. If the runtime code splitting plan is executed first, this task must update `swap-submit-runtime.ts` instead of editing only the light hook shell, otherwise the submit path will keep calling the old capability reader.

**Step 5: Run tests**

Run:

```bash
pnpm vitest run tests/unit/wallet-capabilities-cache.test.ts tests/unit/eip5792.test.ts tests/unit/use-batch-settings.test.tsx tests/unit/tx-batch.test.ts tests/unit/transactions.test.ts
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/domains/wallet/wallet-capabilities-cache.ts src/domains/wallet/use-batch-settings.ts src/features/swap/page/use-swap-submit.ts src/domains/wallet/tx-batch.ts tests/unit/wallet-capabilities-cache.test.ts tests/unit/eip5792.test.ts tests/unit/use-batch-settings.test.tsx tests/unit/tx-batch.test.ts tests/unit/transactions.test.ts
git commit -m "feat: cache wallet batch capabilities"
```

## 12. Task 6: Binance wallet diagnostics

**Files:**

- Modify: `src/domains/wallet/providers.ts`
- Modify: `src/domains/wallet/eip1193.ts`
- Modify: `src/domains/wallet/wallet-gas-price.ts`
- Modify: `src/domains/wallet/wallet-capabilities-cache.ts`
- Test: `tests/unit/dev-event-log.test.ts`

**Goal:** 增加开发环境日志，方便 Binance App DApp Browser 上架自测时确认 provider 选择、gas、capabilities 和交易前状态。

**Step 1: Add log points**

Use existing `logDevEvent` pattern. Only log under `__DEV_EVENT_LOG__`.

Suggested events:

```txt
wallet provider:detected
wallet provider:selected
wallet connect:requested
wallet connect:restored
wallet chain:changed
wallet accounts:changed
wallet gas-price:loaded
wallet capabilities:loaded
```

Do not log private keys. Do not log signatures. Account address is acceptable only if existing dev log policy already allows wallet addresses.

**Step 2: Run tests**

Run:

```bash
pnpm vitest run tests/unit/dev-event-log.test.ts tests/unit/wallet-providers.test.ts tests/unit/wallet-gas-price.test.ts tests/unit/wallet-capabilities-cache.test.ts
```

Expected: PASS.

**Step 3: Commit**

```bash
git add src/domains/wallet/providers.ts src/domains/wallet/eip1193.ts src/domains/wallet/wallet-gas-price.ts src/domains/wallet/wallet-capabilities-cache.ts tests/unit/dev-event-log.test.ts
git commit -m "chore: add wallet diagnostics for binance testing"
```

## 13. Task 7: Binance DApp Browser checklist docs

**Files:**

- Create: `docs/binance-dapp-browser-checklist.md`
- Modify: `docs/plans/README.md`

**Goal:** 给 Binance 上架和人工验收留下明确 checklist。

**Step 1: Create checklist doc**

Create `docs/binance-dapp-browser-checklist.md`:

```md
# Binance DApp Browser Checklist

> 临时上架自测清单；提交 Binance 审核前需要用真实 Binance App DApp Browser 验证。

## Environment

- Binance App Web3 / DApp Browser 打开正式部署 URL
- 当前链为 BSC
- 页面可以检测到 `window.binancew3w.ethereum`

## Wallet

- 钱包弹层显示 `Binance Web3 Wallet`
- 点击连接后能读取账号
- 切账号后 UI 更新
- 切链后 UI 更新
- 断开后 UI 清空 wallet state

## RPC Boundary

- `rpc-selection` 日志中没有 injected endpoint
- 普通 balance / allowance / quote / aggregate3 走内置 RPC
- `eth_gasPrice` 走 Binance provider

## Swap

- BNB -> ERC20 RouteFi 输入金额后能 quote
- ERC20 -> BNB RouteFi 输入金额后能 quote
- approve 使用 Binance provider
- swap 使用 Binance provider
- 交易成功后余额刷新
- 交易失败有明确提示

## Layout

- 首屏无横向溢出
- 弹层在 Binance App 内显示正常
- 键盘弹起后输入区不被遮挡
```

**Step 2: Update plan index**

After implementation is complete, move this plan to `archive/completed` and update `docs/plans/README.md`.

**Step 3: Commit**

```bash
git add docs/binance-dapp-browser-checklist.md docs/plans/README.md
git commit -m "docs: add binance dapp browser checklist"
```

## 14. Final verification

Run:

```bash
pnpm vitest run tests/unit/wallet-providers.test.ts tests/unit/rpc-selector.test.ts tests/unit/rpc-config.test.ts tests/unit/wallet-gas-price.test.ts tests/unit/wallet-capabilities-cache.test.ts tests/unit/use-gas-speed-settings.test.tsx tests/unit/use-batch-settings.test.tsx tests/unit/tx-batch.test.ts tests/unit/transactions.test.ts
pnpm run typecheck
pnpm run build
pnpm run measure:first-screen
rg -n "detectWalletProviders\\(" src
rg -n "custom\\(.*wallet\\.provider|kind: 'injected'|source: 'injected'" src
rg -n "createPublicClient|http\\(|webSocket\\(" src
rg -n "getConfiguredRpcEndpoints|getSelectedRpcEndpoints|startRpcSelection\\(" src
rg -n "rpcUrl\\?:|custom\\(state\\.provider\\)|custom\\(wallet\\.provider" src
```

Expected:

1. Unit tests pass.
2. TypeScript passes.
3. Production build passes.
4. First-screen 500ms BSC RPC remains 0.
5. `App` chunk should not materially increase.
6. No injected endpoint appears in `rpc-selection` logs.
7. Binance provider is only used for wallet state, gas price, capabilities and transactions.
8. Wallet runtime remains a single active wallet object shared by AppShell, Swap, Liquidity, gas, capabilities and tx submit.
9. No feature-level module re-detects wallets or creates a second wallet provider instance.
10. Built-in RPC runtime remains shared: feature modules do not create their own public client, fallback transport, endpoint list or selection flow.
11. Same chain + selected endpoint signature reuses one cached public read client.
12. Handler, token balance, transaction receipt polling and liquidity allowance reads no longer bypass shared internal RPC.
13. `custom(state.provider)` may remain only in the wallet transaction sending client; it must not remain in receipt polling, allowance, balance or ordinary read helpers.

## 15. Manual Binance App acceptance

Use Binance App DApp Browser when available:

1. Open deployed URL.
2. Confirm wallet provider selected is `binancew3w.ethereum`.
3. Connect Binance Web3 Wallet.
4. Confirm BSC chain.
5. Execute BNB -> common ERC20 test flow with a tiny amount.
6. Execute ERC20 approve with a tiny amount flow.
7. Execute ERC20 -> BNB test flow with a tiny amount.
8. Confirm `eth_gasPrice` is requested from Binance provider only when needed.
9. Confirm ordinary swap-refresh / aggregate3 does not use wallet provider.
10. Confirm no console errors in Binance App remote debugging if available.

## 16. Rollback plan

If Binance App rejects `eth_gasPrice` or transaction gas fields:

1. Keep injected provider out of RPC selection.
2. Add a wallet-gas feature flag at code level, not env, defaulting to Binance provider.
3. If Binance checklist explicitly requires SDK, add a dedicated follow-up plan for Binance SDK/Web3 Connect integration.

Do not restore injected provider as a normal read RPC without explicit user approval.
