# Base Handler 合约开发与部署计划

更新时间：2026-07-23

状态：待执行。当前只记录方案，不创建合约目录、不修改前端 Handler 配置、不广播部署或充值交易。

## 1. 目标与边界

- 在根目录新增 `ca/`，作为后续按链管理 Handler 合约的目录。
- 本轮只建设 `ca/base/`；现有 `contracts/` 保持原样，继续作为当前 BSC Handler 的有效源码、脚本和部署记录。
- 将来确实需要重新部署 BSC Handler 时，再把现有工程整理迁移到 `ca/bsc/`，不在 Base 开发期间顺手搬迁。
- Base Handler 只服务于前端的参考价格和模拟测税读取，不提供池子类型检查，不参与用户 Swap 交易提交，不托管用户资产。
- Base Swap 继续支持 RouteFi 返回的全部协议与 venue；Liquidity 仅支持 Uniswap V2/V3 的限制与 Handler 无关。
- 在 Base Handler 完成部署后验收以前，前端 `getHandlerAddress(8453)` 必须继续返回 `undefined`，现有 GoPlus/Honeypot 候补和 RouteFi 交易不得被阻断。

## 2. 目录方案

计划创建：

```text
ca/
├─ README.md
└─ base/
   ├─ Handler.sol
   ├─ README.md
   ├─ remix.config.json
   ├─ .env.example
   ├─ .gitignore
   └─ scripts/
      ├─ validate-handler-price.mjs
      ├─ validate-handler-tax.mjs
      ├─ validate-handler-deployment.mjs
      └─ withdraw-handler-native.mjs
```

目录规则：

- `ca/README.md` 解释 `contracts/` 为暂未迁移的 BSC legacy 工程、`ca/base/` 为 Base 工程，以及未来迁移到 `ca/bsc/` 的条件。
- Base 的源码、验证脚本、环境模板和部署记录只放在 `ca/base/`，不得引用 `contracts/.env` 或把 BSC 地址作为默认值。
- `.env`、私钥、编译缓存、依赖缓存、artifact、broadcast 和临时验证输出必须被忽略；只提交 `.env.example` 和可复现脚本。
- Base Handler 与 BSC 一样使用 Remix 手工编译和部署；仓库不新增会广播部署交易的 viem 脚本。viem 仅用于部署前后只读校验、提款保护脚本和前端接入验证。
- 不在 BaseScan 或其他公共区块浏览器发布 Handler Solidity 源码、Standard JSON Input 或编译元数据。`ca/base/Handler.sol` 只能保存在本地或确认私有的 Git 仓库中；任何远端 push 前必须重新确认仓库可见性，避免通过代码仓库间接开源。前端调用必需的 ABI/selector 会进入公开网页产物，不能被当作秘密；链上 runtime bytecode 也始终公开。
- Base 复用 BSC 的核心 Remix 编译设置，但额外配置 `metadata.appendCBOR=false`，不在 creation/runtime bytecode 末尾附加 CBOR metadata。该项不改变合约运行逻辑；不额外设置 `metadata.bytecodeHash="none"`。
- 根目录命令必须显式带链名，例如 `validate:handler:base:price`、`validate:handler:base:tax`，避免与现有 BSC 命令混淆。
- 暂不抽取 `ca/shared/`。先保证 Base 源码和测试独立、可审计；只有 BSC 迁移时确认两链 ABI 与逻辑稳定一致，才评估共享接口或库。

## 3. 当前 BSC Handler 不可直接部署到 Base 的原因

现有 `contracts/Handler.sol` 固化了以下 BSC 语义：

- WBNB、BNB/USD Oracle 和 BSC Uniswap V4 StateView。
- FourMeme、OpenFour、Flap 合约以及 BSC 募集币白名单。
- `BNB -> token -> BNB`、`withdrawAllBNB`、`BNBWithdrawn` 等命名与行为说明。
- 使用合约预充值余额的固定 `0.001 BNB` 测税样本。

Base 版本不能只替换文件目录或直接编译部署，必须先完成链级常量、价格口径、样本金额、验证脚本和管理接口审查。

## 4. Base Handler 设计

### 4.1 保持兼容的核心接口

- 保留 `RouteFiContracts { quoteEngine, swapExecutor }` 调用参数，不把 RouteFi 地址固化进 Handler runtime。
- 保留 `getTokenPrices`、`simulateTokenTaxes` 和 `simulateTokenTaxesWithRoutes` 的前端业务语义。
- Base Handler 舍弃 `detectTokenPoolTypes`，源码和 Base ABI 均不包含该方法；现有 BSC Handler 与 BSC 池类型读取保持不变。前端接入时必须把 Handler 的价格、测税、池类型检查拆成按链能力开关，Base 只启用价格和测税，不能因为配置了 Base Handler 地址而触发池类型调用。
- 保留 Quote、Route、Leg 与 RouteFi 当前 ABI 一致的结构和 routeHash/首尾 token/连续 leg/pool hop 校验。
- QuoteEngine、SwapExecutor 必须拒绝零地址和无 runtime code 地址。
- `getTokenPrices` 和两个测税入口仍只允许由前端通过 `eth_call` 使用，不发送真实交易。

当前 Base RouteFi 参数已经过 EIP-55、runtime code 和只读调用验证：

- QuoteEngine：`0xad063692b5BfcB2482008af0736Fc3479622E5c8`。
- SwapExecutor/ApprovalSpender：`0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3`。

这些地址是调用参数而不是 Base Handler 构造参数；实施时仍须在部署前使用至少两个 Base RPC 重新核验。

### 4.2 Base 链级逻辑

- Native sentinel 继续使用零地址；wrapped native 使用已验证的 Base WETH `0x4200000000000000000000000000000000000006`。
- 完全移除 FourMeme、OpenFour、Flap 及所有池类型判断、募集币白名单和 BSC 内盘探测逻辑。
- Base Swap 仍支持 RouteFi 返回的全部协议与 venue；Handler 价格和测税不得因为 Base Liquidity 只开放 Uniswap V2/V3 而人为限制 RouteFi 路线。
- Base Uniswap V4 StateView 地址必须从官方部署资料取得，并通过 EIP-55、链上 bytecode 与只读方法验证后才能写入源码；本计划不预填未经核验的地址。
- ETH/USD 价格源必须确认 Base 上的官方 feed、decimals、heartbeat/staleness、round 完整性以及 L2 Sequencer Uptime Feed；Sequencer 离线或恢复宽限期未结束时返回 0。未完成核验前不得猜测或复制 BSC Oracle 地址。
- 预充值测税样本固定为 `0.0001 ETH`（`100_000_000_000_000 wei`）。2026-07-23 Base 主网只读实测中，该金额的 WETH -> USDC RouteFi 报价成功并返回约 `0.194916 USDC`；最终仍须用 Base Handler runtime 覆盖真实 token 的 internal/routed 测税门禁。

### 4.3 RouteFi 现价计算

- 原理与当前 BSC Handler 的 RouteFi 价格一致：先从 Base ETH/USD 预言机得到主币 USD X18 价格，再以约定的 USD 探测金额换算出 WETH 输入量，调用 `QuoteEngine.quoteBestExactInput` 获取 `WETH -> token` 最优 Route。
- 不直接把询价结果的 `amountOut` 当成现价。沿 Route 的连续 legs 读取经过验证的池状态和现货比例，逐腿组合 `WETH -> token` 的 spot ratio，再使用 ETH/USD 锚点换算为 token USD X18 价格。
- `amountOut` 只用于路由流动性质量门禁，不参与最终现价定价：将它的有效成交比例与逐腿池状态的 spot ratio 比较，偏差过大时返回 0。阈值必须通过 Base 主网深流动性、浅流动性和合法高滑点样本确定，不得直接照搬测税或前端滑点阈值。
- 必须校验 Route 非空、腿数上限、首尾 token、相邻 leg 连续性、pool hop 和 routeHash。V2-like、V3-like、Uniswap V4、Native Bridge 及 Base RouteFi 实际返回的其他 family，均按真实 ABI 和池数学分别验证。
- 若 RouteFi 无有效路径、预言机/Sequencer 不可用、池状态不可读，或某个新增/自定义 route family 尚无已验证的 spot 数学，则该 token 返回 0 并由前端沿用候补价格；禁止用储备比例套算不兼容的稳定池或输出伪价格。

### 4.4 模拟测税与主币提取

- 模拟测税原理和接口与当前 BSC Handler 一致：保留 Handler 内部询价的 `simulateTokenTaxes`，以及调用方传入买卖 Route 的 `simulateTokenTaxesWithRoutes`；继续使用同组 QuoteEngine/SwapExecutor、买入后实际余额校准、卖出前重新询价和转账税探测。
- Route 连续性、routeHash、首尾 token、最多四腿、买卖方向、approve/transfer 兼容和调用方指定 Route 校验继续保留。Base Swap 支持全协议，但 Handler 只对已验证可执行的 Route 返回有效测税结果，失败不得换 Route 悄悄重试。
- Base Handler 继续使用 `owner = msg.sender` 的 immutable owner 模式，无构造参数。部署交易必须由当前 BSC Handler 的同一项目受控 EOA `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1` 直接发送，不使用多签或部署工厂。
- 主币提取保持 BSC 的安全边界：仅 owner 可调用、一次提取合约全部 ETH、固定发送到 immutable owner，不接受任意 recipient；Base 方法使用链无关命名 `withdrawAllNative`，成功事件使用 `NativeWithdrawn`。

## 5. 已确认的部署输入

- 部署方式：Remix 手工部署，不提供 viem 部署广播脚本。
- Owner：与 BSC 相同的项目受控 EOA，不使用多签或部署工厂。
- 测税样本：`0.0001 ETH`；首次充值金额和上限同为 `0.0001 ETH`。由于 `eth_call` 不落盘、不消耗 Handler 余额，不预留第二份样本资金；需要追加充值时必须重新确认。
- 源码公开：不在 BaseScan 或其他公共服务验证/发布源码，只做本地编译产物、链上 runtime 和 immutable owner 的一致性校验；接受链上 bytecode 和前端必要 ABI 对公众可见。
- 提款 ABI：不复用带 `BNB` 的旧方法名，但行为必须与 BSC 一致并直接转给 owner。

私钥不得写入源码、文档、命令参数、日志或 Git。部署和充值是两个独立链上写入，必须分别确认。

## 6. 实施阶段

### 阶段 A：工程骨架

- 创建 `ca/README.md` 和 `ca/base/` 独立工程。
- `ca/base/remix.config.json` 复用 `contracts/remix.config.json` 的 optimizer `enabled=true`、`runs=200`、`viaIR=true` 和相同 `outputSelection`，仅额外增加 `settings.metadata.appendCBOR=false`。
- Remix 配置文件不锁定具体 compiler 版本，因此编译和部署前仍须手动选择与 BSC 相同的 Solidity `0.8.34`，并在确认门再次核对。
- 不新增部署广播脚本；只提供能够独立复算完整 creation/runtime hash 的只读验证脚本，并断言 Base 产物没有 CBOR metadata 附录。
- 建立 Base 专用环境变量名称、忽略规则和根目录 pnpm 命令；不修改现有 BSC 脚本行为。

### 阶段 B：Base 源码适配

- 从当前参数化 Handler 的已验证 ABI 和 RouteFi 防护逻辑建立 Base 版本。
- 移除池类型接口、BSC 内盘、募集币和 BNB 专属价格逻辑。
- 接入核验后的 Base WETH、ETH/USD feed、V4 StateView 与 native 语义。
- 按 BSC 原理实现 RouteFi 最优路径、逐腿池状态 spot ratio 与 ETH/USD 锚点组合的 USD X18 现价。
- 按 BSC 原理保留 internal/routed 测税、owner 提款、RouteFi code 门禁、route 校验、ERC-20 approve/transfer 兼容逻辑和批量上限。

### 阶段 C：部署前自动化门禁

- 使用 mock/state override 覆盖零地址、EOA、Route 不连续、routeHash 错误、超腿数、买入、转账、卖出、余额校准和 owner/非 owner 提款。
- 使用 Base 主网真实 QuoteEngine/SwapExecutor 做只读 internal/routed 测税，并覆盖实际出现的 V2/V3/V4/其他 route family。
- Handler 价格读取必须使用独立 direct `eth_call`、明确的高 gas 上限与 endpoint failover；不得把单一 RPC 的空 revert 解释为代币零价。预设验证上限为 `200_000_000` gas，最终值根据 Base Handler runtime 实测收敛；若 endpoint 拒绝该 gas 或仍空 revert，必须换节点。
- 所有测税向量固定使用 `0.0001 ETH`。小额样本因目标 token 最小交易量、整数舍入或自身限制失败时返回 unavailable，不扩大样本、不伪造 0% 税率，也不阻断 RouteFi 正常交易。
- 验证 ETH/WETH native bridge 只对零地址与 Base WETH 返回 1:1。
- 验证价格统一为 USD X18；Oracle 不可用、过期、Sequencer 不可用、恢复宽限期未结束或 route 不支持时返回 0，不输出伪价格。
- 记录源码 SHA-256、creation/runtime bytecode 大小与 hash，并确认 runtime 低于 EIP-170 上限。
- 执行 lint、脚本测试和前端现有完整回归，确保未启用 Handler 时行为不变。

#### 2026-07-23 Base RouteFi 可行性预检

本节只记录部署前的结构性结论，代币实时价格、单次路由和池子快照不作为长期配置。

- 已对 `USDC / EURC / DAI / USDT / AERO / wstETH` 执行 WETH 价格路由、`0.0001 ETH` native 买入路由和 token 反向卖出路由的只读询价。Base 官方 RPC 在允许足够 `eth_call` gas 时，六个样本的三类询价均成功。
- 预检期间六个样本的最优路由均由 `protocolType=1 / UNISWAP_V3` 的 1–2 条连续 leg 组成；返回池的 `token0/token1/slot0/liquidity` 可读、liquidity 非零，现有 BSC Handler 的 V3 spot 数学可复用。这只证明当前样本，不代表 Base 路由可以被永久限制为 V3。
- EURC 样本证明“Route 存在且池状态可读”不等于“探针规模下流动性足够”：约 10 USD 询价已出现显著价格影响。因此 Base Handler 除了读取 V3 spot，还必须实施上述路由流动性质量门禁，避免浅池被当作稳定价格源。
- 通过 state override 临时注入的最小合约进行了“合约 -> QuoteEngine”嵌套普通 `CALL` 验证；六个样本在 Base 官方 RPC 与 `200_000_000` gas 上限下全部成功，确认 QuoteEngine 的 ABI 和返回 Route 能够支撑 Handler 合约内部调用。
- `SwapExecutor.swapExactInputWithRoute` 已对 USDC 单腿、AERO 双腿和 wstETH 单腿执行带余额 state override 的 native 买入 `eth_call`，均成功且输出不低于 quote 的 `amountOutMin`；未签名、未授权、未广播交易。
- RPC 能力存在明显差异：`base-rpc.publicnode.com` 对约 10 USD 探针只能稳定完成 USDC/EURC，其他样本出现无 revert data 的失败；Base 官方 RPC 可成功，但根据 candidate 数量不同，直接 QuoteEngine 调用观测到约 `60_000_000`–`150_000_000` gas 才能通过，且公共 endpoint 存在限流。因此不能只凭常规 RPC 延迟排名选择 Handler 节点。
- NodeReal endpoint 在本地 CLI 请求中因缺少白名单 Origin 返回 `Unspecified origin not on whitelist`；这不是 QuoteEngine 合约失败。在实施 Handler 以前，必须使用真实线上 Origin 通过 Chrome 重复高 gas 嵌套调用、限流和 failover 验证。
- 结论为“条件通过”：QuoteEngine/SwapExecutor 的地址、ABI、Route 结构、V3 池状态和双向询价足以开始 Base Handler 开发；但不足以直接进入 Remix 部署。部署前仍须用完整 Base Handler runtime 验证六个样本、真实 Origin 的 NodeReal 和至少一个高 gas 备用 endpoint。

### 阶段 D：部署确认门

部署通过 Remix 钱包 Provider 手工完成。连接钱包后必须先核对网络、账户、编译设置和待部署合约，不能仅依赖 Remix 当前选中状态。

广播前向用户完整展示并逐项确认：

- 网络 `Base Mainnet / chainId 8453`。
- 部署钱包与最终 immutable owner 均为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，并再次确认交易确实由该 EOA 直接发起。
- 无构造参数，或所有构造参数的完整值。
- 源码 hash、编译器设置、creation bytecode hash。
- nonce、`maxFeePerGas`、`maxPriorityFeePerGas`、L2 execution gas、L1 data fee、预计总 ETH 成本、最大 ETH 成本以及钱包余额。
- 本次操作仅部署，不自动充值、不自动修改前端配置。

未经用户明确确认，不在 Remix 钱包中确认部署交易。

### 阶段 E：部署后只读验收

- 核对 receipt success、合约完整 EIP-55 地址、非空 runtime、runtime hash 和 owner。
- 检查 EIP-1967 implementation/admin/beacon 槽，确认不是意外代理。
- 执行价格、internal/routed 测税、owner/非 owner 提款 `eth_call`；部署尚未充值时，测税通过附带 `msg.value` 的 `eth_call` 或 state override 验证，提款通过 state override 验证权限和固定 recipient，不依赖真实余额。
- 不向 BaseScan 上传源码或编译输入；断言链上 runtime 没有 CBOR metadata 附录，并核对完整 runtime 与本地 Solidity `0.8.34 + viaIR + runs=200 + metadata.appendCBOR=false` 编译并填入 immutable owner 后的结果和 hash 一致，同时校验 owner 和预期 ABI selector。验证结果只保存在私有工程文档中。
- 验收失败时保持前端 Base Handler 未配置，不用占位地址临时启用。

### 阶段 F：充值确认门

- 展示完整 Handler 地址、固定充值金额 `0.0001 ETH`、预计费用和充值后余额。
- 用户再次明确确认后才发送独立的 `0.0001 ETH` 充值交易；不得自动追加或把上限提高到更大金额。
- 充值后重新执行使用合约预充值余额的 internal/routed 测税和 owner/非 owner 提款 `eth_call`，确认模拟不会消耗链上余额且 recipient 固定为 owner。

### 阶段 G：前端原子接入

- 新增 chainId 8453 的 Handler 地址并复用/更新 ABI。
- 同一次改动更新 Handler config/cache schema、价格、测税、测试和文档；将价格、测税、池类型检查拆为独立的按链能力，Base 不调 `detectTokenPoolTypes`，BSC 行为不变。
- 保持 RouteFi 交易地址、ApprovalSpender、Liquidity spender 与 Handler 地址彼此独立。
- 运行单元测试、E2E、lint、RPC/i18n 检查和生产构建；浏览器验证 Base 页面不再跳过 Handler 且 BSC 行为不变。
- 完成后删除本计划，把最终事实归入项目状态、RouteFi 文档和 `ca/base/README.md`。

## 7. 回滚策略

- Handler 是非代理、不可升级部署；源码或部署验收失败时重新部署新地址，不在旧地址上尝试修补状态。
- 前端只有在全部只读门禁通过后才启用新地址。出现异常时回滚为 Base Handler 未配置，RouteFi Swap 与第三方风险候补继续工作。
- 不删除失败部署记录；在 `ca/base/README.md` 标注地址、交易 hash、失败原因和未启用状态，避免以后误接入。

## 8. 完成标准

- `ca/base/` 工程可从干净环境复现编译和验证结果，且没有秘密或构建垃圾进入 Git。
- Base Handler runtime、owner、本地编译产物一致性、价格和测税全部通过部署后只读门禁，Base ABI 不包含池类型检查，公共区块浏览器不发布源码。
- 真实部署与充值均有独立的用户确认记录。
- 前端、测试和文档原子启用 Base Handler；BSC、Base RouteFi 全协议交易和 Base Uniswap V2/V3 Liquidity 不回归。
