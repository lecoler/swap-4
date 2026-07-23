# EVM 共用运行时与加载优化开发计划

更新时间：2026-07-23

## 目标

在不改变现有产品范围、交易语义和链上合约的前提下，继续保持 BSC、Base 共用同一套 EVM 页面与业务引擎，并将链差异收敛为：

1. 强类型链配置；
2. 明确的 capability 描述；
3. 只在目标链需要时动态加载的策略模块。

同时优化 Base/BSC 首屏、首屏后后台预热和 viem 运行时的加载时机，使新增 EVM 链不需要复制 Swap、Liquidity、钱包、RPC、RouteFi、交易记录或缓存实现。

## 非目标

- 不新增 Ethereum、XLayer 或其他链。
- 不拆分 `BaseSwapPage`、`BscSwapPage` 等平行页面。
- 不修改 RouteFi 先询价、固定 Route 提交的交易语义。
- 不修改 Handler 合约、已部署地址、ABI 或链上资产。
- 不新增前端框架、状态管理库、钱包 UI Kit 或其他依赖。
- 不为了减少请求数关闭 Vite `modulepreload` 或 `cssCodeSplit`。
- 不在本计划中执行真实授权、签名、广播或链上写入。

## 固定约束

- `src/app/**` 继续只负责轻量壳和生态分发，不得静态导入 EVM/Solana runtime。
- BSC、Base 继续共享 `EvmShell`、Swap、Liquidity、钱包、RPC、RouteFi、交易记录、调度器和缓存实现。
- BSC 仍是无历史偏好时的默认 EVM 链。
- 所有缓存、in-flight、readiness、Route、Quote、Handler 与用户偏好继续按 `chainId` 隔离。
- Base 不恢复 BSC 的 FourMeme、OpenFour、Flap 内盘能力。
- BSC legacy Handler 与 Base route-aware Handler 的真实行为差异通过 capability/策略模块表达，不使用页面分叉。
- Swap 无有效金额时不发送周期 RouteFi quote 或 Handler 当前价请求；现有 Seed Route 发现仍遵循 Seed/用户金额优先级和 latest-wins 规则。
- Swap 核心静态图不得回流 viem、Multicall、钱包交易或链级可选 Adapter。
- 用户主动选币、打开弹层或提交交易等明确意图必须能够提升对应动态模块的加载优先级，不得因后台延迟策略增加交互等待。

## 当前基线

当前构建由 Vite 7.3.6 处理 953 个模块。以下 Bundle 数据统一采用
`scripts/report-bundle-budget.mjs` 生成的原始 gzip bytes，并以 `bytes / 1024`
显示为 KiB；硬门禁最终比较整数 bytes，不使用 Vite 控制台的十进制 kB
作为预算口径。

| 指标 | 当前值 | 当前预算/状态 |
| --- | ---: | --- |
| `SwapPage` gzip | 21,173B / 20.68KiB | 硬上限 21,632B，剩余 459B |
| `LiquidityPage` gzip | 15,293B / 14.93KiB | 已纳入 15KiB 硬门禁 |
| `SolanaShell` gzip | 15,558B / 15.19KiB | 低于 18KiB |
| `SolanaShell` 静态闭包 | 36,743B / 35.88KiB | 低于 36KiB 硬门禁 |
| `evm-viem` gzip | 42,030B / 41.04KiB | 独立 action 后保留统一 chunk |
| `evm-crypto` gzip | 19,154B / 18.71KiB | 被 `evm-viem` 静态依赖 |
| EVM viem+crypto 组合 | 61,184B / 59.75KiB | 完整 viem 静态闭包为 68,919B / 67.30KiB |

以下 Fast 4G + 4× CPU Base/BSC 数据来自最新自动化脚本，每个场景连续运行 3 次并取中位数：

| 场景 | Swap Core Ready | Core JS | Core 脚本请求 |
| --- | ---: | ---: | ---: |
| BSC 未连接 | 1970ms | 88,542B | 25 |
| BSC 已授权 | 1967ms | 88,542B | 25 |
| Base 未连接 | 1990ms | 88,542B | 25 |
| Base 已授权 | 1960ms | 88,542B | 33 |

Base 与 BSC Core 资源集合相同，与当前代码共用 EVM 入口的事实一致。最新
Base/BSC 未连接场景在 Core Ready 到 LCP 之间分别继续下载 6.29KiB /
11.69KiB，且 viem/crypto 为 0；已授权场景该阶段为 78.30KiB。Base
冷启动的 BSC selection、Handler pool detect、内盘 mode 与 raised token
forbidden resource 均为 0。正式测量继续要求相同环境至少 3 次并比较中位数，
不以单次公网 RPC/API 波动作为验收结论。

## 执行进度

- 阶段 0 已于 2026-07-23 完成：Base/BSC 冷启动与双向热切链测量、三阶段资源统计、viem vendor 闭包、入口小 chunk 和链专属模块归属均已自动化。
- `SolanaShell` 静态闭包通过延后交易失败格式化 runtime 恢复到 35.78KiB。
- `LiquidityPage` 通过按管理 Tab 加载仓位面板恢复到 14.93KiB，并新增 15KiB 构建硬门禁。
- BSC 内盘募集币表改为仅在内盘初始化时加载，`SwapPage` 降到 20.49KiB，且 Base/BSC 专属模块均不再被核心入口静态引用。
- 阶段 1 已于 2026-07-23 完成：allowance runtime 在 import 前统一检查钱包、RouteFi、当前链 capability、ERC-20 与 selection readiness；Native 输入直接视为 allowance ready，默认 BSC/Base Native 币对的自动测量把 allowance chunk 列为 forbidden resource。
- ERC-20 readiness 继续按 `chainId + owner + token + spender` 单次读取和缓存，金额变化不重读，账户或链变化不复用旧 key；approve/swap receipt 后的既有 stale 与复查规则未改变。
- Native MAX、expert recipient、Handler tax、钱包 capability 和 token balance prefetch 入口已复核：现有交互/账户/金额/route readiness 守卫均在重型 import 前；selection 内的链 capability 拆分属于阶段 3，不在本阶段提前改写。
- 阶段 2 已于 2026-07-23 完成：App 静态链描述收敛到 `EVM_CHAIN_DESCRIPTORS`，并由字面量 `chainId` 推导 `SelectableEvmChainId`；BSC/Base Registration 通过穷尽 Registry 逐链动态 import。
- Registry 未知链明确抛错且不回退 BSC；首批 Core capability 已描述 RouteFi、Handler mode、pool detection、内盘类型和市场候补策略。
- 新增 Registration 静态依赖图测试，阻止 viem、ABI、client、RPC endpoint、common token 全表、Liquidity 全量配置及 BSC/Base 专属策略交叉回流。
- 阶段 3 已于 2026-07-23 完成：Selection 拆为 Local、Chain Read、RouteFi Seed 与 Handler tax runtime；BSC/Base Registration 分别加载自己的 selection capability，Base 直接标记 RouteFi，不加载 BSC pool detect 或内盘依赖。
- 无金额的 selection 等待 Banner settled 后进入下一层 idle；主动选币保持 0ms 提升优先级并复用预加载 Promise，活动金额只在主动选币时触发 selection-owned Route refresh，避免初始后台任务和金额 quote 重复。
- Base 冷启动 forbidden resource、BSC 内盘/余额/缓存、Native wrap、RouteFi tax/reverse route 等回归全部通过。当前 `pnpm run check` 为 230 个测试文件、1486 项测试全绿；9 类首屏场景各 3 次测量无 forbidden resource、控制台错误或横向溢出。
- 阶段 4 已于 2026-07-23 完成：公共读取和钱包 client 改为 `createClient`
  配合 `viem/actions` 独立 action；endpoint transport、健康统计、限流冷却、
  fallback、`batch:false` direct call 与交易语义均保持不变。
- 可重复构建实验比较统一 vendor、自动分包、codec/client 分组和独立 action。
  独立 action 使 viem+crypto 从 89,690B 降至 61,184B（减少 28,506B /
  31.78%），完整静态闭包从 97,426B 降至 68,919B；自动分包和
  codec/client 分组均增加总字节及请求，且后者把 codec chunk 带入
  Swap 静态图，因此生产继续保留统一 `evm-viem`。
- 阶段 4 浏览器测量无 forbidden resource、控制台错误或横向溢出；空金额
  BSC/Base 在 LCP 前 viem/crypto 请求仍为 0。Core JS 为 88,542B /
  86.47KiB，Core 请求中位数 25–33，尚未达到 85KiB/20 请求的优化目标，
  留待阶段 6 基于新分包重新分析，不为追求请求数提前合并。
- 阶段 5 已于 2026-07-23 完成：Gas、Token、RouteFi、Handler 与
  Liquidity 配置迁移到按当前链/路由动态加载的 Feature Profile；Core
  Profile 统一提供市场候补、区块间隔、wrapped native、explorer 与 RPC
  policy，RPC URL 仍只存在于独立 JSON。
- Feature、hook 和通用 domain 中的 BSC/Base 策略分支已由 Profile/capability
  替代；Liquidity 删除协议空壳 wrapper，通过当前链 Profile 复用通用
  V2/V3 Adapter。未知链不再回退 BSC Gas 或 token 默认值。
- 新增 Profile 完整性和测试专用虚拟链 fixture，确认“仅 RouteFi + 标准
  V2/V3、无 Handler”不需要修改页面或状态机。全量 231 个测试文件、
  1490 项测试、lint、TypeScript、生产构建和严格首屏边界均通过。
- 下一步进入阶段 6：基于阶段 5 的 21 个 Swap 静态 chunk 重新分析请求数
  与后台 idle 调度；用户主动选币的真实网络时延 5% 对比继续使用 quote
  timing 采样，不以本地 mock 时钟代替生产结论。

## 目标架构

### 三层链注册与配置

第一层为 App 和网络选择器可静态使用的最小描述，字段名继续与现有
`SelectableEvmNetwork.chainId` 对齐：

```ts
interface EvmChainDescriptor {
  chainId: number;
  key: string;
  name: string;
  iconSrc: string;
}
```

第二层为确认进入目标 EVM 链后才加载的轻量 Core Profile，只保存 Swap
核心确实需要的数据和 capability：

```ts
interface EvmCoreProfile {
  descriptor: EvmChainDescriptor;
  nativeCurrency: NativeCurrency;
  expectedBlockTimeMs: number;
  feeConfigVersion: string;
  explorer: ExplorerConfig;
  wrappedNative: WrappedNativeConfig;
  capabilities: {
    routeFi: boolean;
    handler: 'none' | 'legacy' | 'route-aware';
    poolDetection: boolean;
    internalPools: readonly InternalPoolKind[];
    marketFallback: 'strict-pair' | 'highest-volume';
  };
}
```

第三层为 feature 级配置和实现 loader。common token、Gas、RouteFi 合约、
Liquidity DEX、Handler ABI 和 BSC 内盘都不得汇总进一个静态大 Profile：

```ts
interface EvmChainFeatureLoaders {
  tokens: () => Promise<TokenProfile>;
  gas: () => Promise<GasProfile>;
  routeFi?: () => Promise<RouteFiProfile>;
  liquidity: () => Promise<LiquidityProfile>;
  internalPools?: () => Promise<InternalPoolStrategy>;
  handler?: () => Promise<HandlerStrategy>;
  marketFallback?: () => Promise<MarketFallbackStrategy>;
}

interface EvmChainRegistration {
  core: EvmCoreProfile;
  loaders: EvmChainFeatureLoaders;
}

type EvmChainRegistry = Readonly<
  Record<SelectableEvmChainId, () => Promise<EvmChainRegistration>>
>;
```

- Registry 使用逐链动态 import，并通过 `satisfies` 对全部 selectable EVM chain
  做编译期穷尽检查。
- Profile 模块求值阶段不得 import viem、ABI、client、RPC endpoint 或其他
  feature runtime；地址 checksum 在测试/构建脚本校验，运行时地址字段使用
  `0x${string}` 模板字面量类型。
- BSC 注册内盘和 legacy Handler 策略。
- Base 注册 route-aware Handler 和 Base 市场回退策略。
- V2/V3、RouteFi、钱包、RPC、交易提交继续由通用引擎处理。
- common token、Liquidity 和其他链级数据只加载当前选中链版本。
- 新链只新增 Registration；只有出现真实行为差异时才新增策略模块。

## 实施阶段

### 阶段 0：恢复绿色门禁并固化 Base 测量

#### 任务

1. 扩展 `scripts/measure-first-screen.mjs`：
   - `installEvmProvider` 接收 `chainId`，不再硬编码 BSC；
   - 正式加入 BSC/Base 未连接、已授权四个 EVM 场景；
   - 保留无钱包和 Solana 场景；
   - 增加 BSC→Base、Base→BSC 的冷/热切链资源记录；
   - 冷启动使用新 Browser Context 并禁用缓存，热切链复用同一 Context
     和已下载资源，结果分组报告且不得混算；
   - 记录 Core Ready 前、Core Ready 至 LCP、LCP 后三个阶段的脚本字节；
   - 单独报告 `evm-viem + evm-crypto` 闭包是否在 LCP 前出现。
2. 扩展 Bundle 报告：
   - 输出 viem+crypto 传递闭包；
   - 所有预算同时输出整数 gzip bytes 和 `bytes / 1024` KiB；
   - 输出各入口静态图的小于 1KiB chunk 数量；
   - 输出 BSC/Base 专属模块被哪个入口静态引用。
3. 先以最小影响方式把 `SolanaShell` 静态闭包恢复到 36KiB 内。
4. 将 `LiquidityPage` 恢复到 15KiB 内，优先移动管理子流程或非首屏配置，不做无关重构。
5. 重新生成唯一有效性能基线并更新 `docs/performance-budget.md`。

#### 验收

- `pnpm run build` 通过。
- `pnpm run report:bundle` 和 `pnpm run measure:first-screen` 通过。
- Base/BSC 四个 EVM 场景没有跨生态 forbidden resource、控制台错误或横向溢出。
- `SolanaShell` 静态闭包 `<= 36KiB gzip`。
- `LiquidityPage <= 15KiB gzip`。

#### 建议提交

1. `test: cover Base first-screen loading`
2. `perf: restore runtime bundle budgets`

### 阶段 1：前移轻量判断，阻止无效重型 import

#### 任务

1. 在 `SwapPage` 调用 `loadAllowancePreloadRuntime()` 之前判断：
   - 是否有钱包账户；
   - 是否为 RouteFi；
   - 输入币是否为 ERC-20；
   - 当前链 RouteFi 是否启用；
   - pool/mode readiness 是否已经匹配。
2. Native 输入直接完成“不需要 allowance”的轻量状态，不加载 allowance runtime。
3. 保持 ERC-20 allowance 的一次读取、上下文缓存和 receipt 后复查规则不变。
4. 检查其他“动态 import 后立即 return”的入口：
   - Native MAX；
   - expert recipient；
   - Handler pool detection；
   - wallet capability；
   - token balance prefetch。
5. 只把无副作用的 predicate 上移，不复制重型实现。

#### 验收

- Base 默认 `ETH → USDC`、BSC 默认 `BNB → USDT` 在空金额和已连接钱包场景中，不因 allowance 预热提前加载 allowance runtime。
- Native 输入不发送 allowance RPC。
- ERC-20 输入仍只读取一次 raw allowance，修改金额不重复读取。
- allowance receipt、swap receipt 后的 stale/复查行为不变。
- 单元测试覆盖 Native、ERC-20、链切换和账户切换。

#### 建议提交

`perf: avoid unnecessary allowance runtime loads`

### 阶段 2：建立最小 Typed Chain Registry

#### 任务

1. 在 `src/config` 保留 App 可静态消费的 `EvmChainDescriptor`，以
   `chainId` 为唯一链标识，不再新增第二套 `id/chainId` 映射。
2. 定义 `SelectableEvmChainId`、`EvmCoreProfile`、
   `EvmChainFeatureLoaders` 和 `EvmChainRegistration`。
3. Registry 对 BSC/Base 使用逐链动态 import，并以
   `satisfies Readonly<Record<SelectableEvmChainId, ...>>` 做编译期穷尽检查。
4. 第一批只迁移拆分 selection 所需的最小 capability：
   - RouteFi 是否启用；
   - Handler mode；
   - pool detection；
   - internal pool kinds；
   - market fallback policy。
5. 增加统一 `loadEvmChainRegistration(chainId)`：
   - selectable chain 返回对应 Registration；
   - 未知/非 selectable chain 明确失败；
   - 不允许回退 BSC。
6. Profile/Registry 模块不得 import viem、ABI、client、RPC endpoint、
   common token 全表或 Liquidity 全量配置。
7. 增加静态依赖图测试，证明加载 Base Registration 不会静态带入 BSC
   Handler detect、内盘、Pancake/FSTSwap 配置，反向亦然。

#### 验收

- BSC/Base Registration 编译期穷尽且运行时可独立加载。
- 未知 Chain ID 明确失败，不回退 BSC Gas、RouteFi、Handler 或默认币对。
- App/entry 静态图不包含 EVM Profile 或 feature runtime。
- Profile 模块求值不加载 viem/crypto。
- 现有页面、路由、交易和缓存行为保持不变。

#### 建议提交

`refactor: introduce lazy typed EVM chain registry`

### 阶段 3：拆分 Selection Orchestrator

#### 任务

1. 将当前 selection runtime 拆为三个明确阶段：

   **A. Local Selection**
   - 恢复 token pair；
   - Native wrap 判断；
   - display-only QuoteRate/estimate 恢复；
   - 本地缓存和 capability 判断；
   - 不静态依赖 viem、Handler ABI 或公共 client。

   **B. Chain Selection Reads**
   - 钱包存在时读取缺失余额；
   - 只读取缺失 metadata；
   - 仅 `poolDetection=true` 的链加载 Handler pool detection；
   - Base 直接进入 RouteFi，不加载 BSC Handler detect ABI 或内盘 raised token 表。

   **C. RouteFi Seed/Tax Preparation**
   - Seed Route、买卖 Route 和 tax reverse Route；
   - 无用户输入时等待 Banner settled/primary content ready 后的下一层 idle；
   - 有有效金额或用户主动选币时立即提升优先级；
   - 保持 Seed/用户金额 latest-wins 与 Exact Input/Output 隔离。

2. 将 `selection-orchestrator-runtime` 中 BSC-only import 移入 BSC capability loader。
3. 将 Base route-aware tax Route 准备移入 Handler/RouteFi capability runtime。
4. 保持 selection 失败时回退 RouteFi 的用户体验和错误文案不变。
5. 保持 cached token list 合并完成前不覆盖历史币对。

#### 验收

- Base 空金额冷启动不下载：
  - FourMeme/OpenFour/Flap mode；
  - BSC internal raised token 表；
  - Handler pool detect ABI/runtime。
- BSC 内盘识别、募集币校正、余额合并和 mode 初始化回归通过。
- Base route-aware Handler tax Route 准备和 routeHash 缓存隔离回归通过。
- 用户主动选币到新报价的响应时间不劣于基线中位数 5%。
- 非交互 Seed runtime 不在 Banner/LCP 关键阶段抢占下载。

#### 建议提交

1. `refactor: split EVM selection runtimes`
2. `perf: load chain selection capabilities on demand`

### 阶段 4：缩减 viem 运行时闭包

#### 任务

1. 建立四组可重复构建实验：
   - 当前统一 `evm-viem` manual chunk；
   - 移除 viem manual chunk，由 Vite/Rollup 自动分割；
   - ABI codec 与 public/wallet client 分组；
   - `createClient` 配合独立 action import，由 action 接收 client，
     与 decorated client/`extend` 方案对比 tree-shaking。
2. 记录每组：
   - Swap Core 静态图；
   - 首次 Seed Quote；
   - 首次余额读取；
   - 首次 ERC-20 allowance；
   - 首次交易提交；
   - 总下载字节、请求数、重复模块和长任务。
3. 优先减少 `createPublicClient` 带入的完整 public actions：
   - 对比 `createClient().extend(...)` 与直接导入 `call`、`getBalance`、
     `estimateGas` 等独立 action，不能预设 `extend` 一定更小；
   - RouteFi direct `eth_call` 评估复用轻量 endpoint fetch transport；
   - 保持 endpoint 健康统计、限流、冷却、failover 和错误分类不变。
4. 将纯 ABI encode/decode 路径与 public/wallet client 路径分离。
5. 仅保留实测总字节和 LCP 更优的 chunk 方案。
6. 不关闭 Vite 自动动态依赖 preload，避免恢复串行瀑布。

#### 实测结论

`pnpm run report:evm-runtime-experiments` 使用 Vite programmatic build 在同一
源码状态下重复比较三种分包策略；decorated client 的对照数据固定在
`4e807f4` 的父提交，独立 action 数据固定在 `4e807f4`。下表均为 gzip bytes，
括号内为静态请求数，所有方案重复模块数均为 0：

| 实验 | vendor | Swap Core | Seed Quote | 余额读取 | allowance | 交易提交 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| decorated + 统一 | 89,690 (2) | 59,079 (17) | 174,402 (32) | 126,277 (15) | 132,177 (16) | 188,483 (43) |
| decorated + 自动 | 94,878 (10) | 59,079 (17) | 171,858 (36) | 123,479 (19) | 129,392 (20) | 191,438 (47) |
| decorated + codec/client | 90,337 (3) | 59,079 (17) | 175,651 (34) | 127,343 (17) | 133,247 (18) | 189,890 (45) |
| 独立 action + 统一 | 61,184 (2) | 59,084 (17) | 146,019 (32) | 97,871 (15) | 103,778 (16) | 160,158 (43) |

独立 action 下，自动分包的 vendor 为 67,500B/12 请求，
codec/client 为 62,305B/3 请求，仍分别高于统一方案；后者还使 codec
分组进入 Swap 静态闭包。三种方案分别以 Fast 4G + 4× CPU 运行 3 次：
统一方案四个 EVM 场景 LCP 中位数为 2876/2908/2856/2888ms，
自动方案为 2840/2848/2860/2908ms，codec/client 为
2848/2892/2872/2888ms。后两者没有跨 BSC/Base 的一致 LCP 收益，并增加
总字节或关键请求，因此生产保留统一方案。统一方案 EVM 场景 long task
中位数均为 2 个，总时长 177–184ms。

#### 验收

硬性要求：

- viem/Multicall 不进入 `SwapPage` 静态图。
- 空金额 EVM 场景在 LCP 前不加载 public/wallet client runtime。
- RouteFi direct quote 继续使用独立 direct `eth_call`、`batch:false` 和现有 endpoint failover。
- 钱包交易、Gas 预估、allowance、余额、metadata 与 Handler 行为回归通过。

优化目标：

- viem+crypto 传递闭包从 87.59KiB 收敛到 `<= 75KiB gzip`；未达到时必须提供构建对比并记录保留当前方案的原因。
- Base/BSC Core JS 中位数目标 `<= 85KiB`。
- Core 脚本请求目标 `<= 20`，但不得以增加总字节或串行瀑布为代价。

#### 建议提交

1. `perf: reduce EVM client action surface`
2. `build: refine EVM runtime chunking`

### 阶段 5：迁移剩余 Chain Feature 配置

#### 任务

按低风险顺序迁移，不一次性重写所有配置：

1. `gas presets + market policy`
   - 移除未知链回退 BSC Gas 档位；
   - 把 Base K 线 fallback 改为 Core Profile policy；
   - Feature 中不再直接判断 `8453`。
2. `handler + RouteFi`
   - 合并重复的 chain identity/native currency；
   - Handler capability 继续明确区分 legacy/route-aware；
   - Handler 地址、schema、tax sample 和功能开关进入当前链 Handler Profile；
   - Handler Profile、ABI 和实现继续由当前链 loader 异步加载。
3. `common tokens + default pair`
   - common token 与默认输出币进入当前链 Token Profile；
   - 继续作为 RouteFi fee mode、选币约束和 UI-only 偏移的唯一事实源。
4. `liquidity`
   - 当前链 Liquidity Profile 声明启用的 DEX 配置；
   - 通用 V2/V3 Adapter 继续复用；
   - Base 不静态消费 Pancake/FSTSwap 配置；
   - BSC 不静态消费 Base-only 配置。
5. `RPC`
   - RPC JSON 继续独立维护 revision 和 endpoint 能力；
   - Core Profile 只关联链级 RPC policy，不复制 URL。
6. 增加 Profile 完整性测试：
   - 每个 selectable EVM chain 必须有 Registration 和所需 Feature Profile；
   - capability 与可选 loader 必须一致；
   - chainId、wrapped native、common tokens、RouteFi、Handler、Liquidity 相互一致；
   - 地址、decimals、默认币对和 capability 合法。

#### 允许保留裸 Chain ID 的位置

- Profile/registry 声明；
- 合约地址和链上部署记录；
- 测试样例；
- RPC JSON；
- 明确描述链历史快照的文档。

Feature、hook、通用 domain 和共享 Adapter 中原则上不再使用 `chainId === 56/8453` 决定行为。

#### 验收

- 使用只存在于单元测试的“仅 RouteFi + 标准 V2/V3”虚拟
  Registration fixture 时，不需要修改 Swap、Liquidity、钱包或交易状态机；
  fixture 不得进入生产 Registry、`SELECTABLE_NETWORKS`、RPC JSON 或构建产物。
- Base/BSC 页面和业务组件没有复制实现。
- 未选择链的可选策略模块不进入当前链加载图。
- `pnpm run check:first-screen-runtime` 继续通过全部生态边界。

#### 建议提交

1. `refactor: migrate EVM chain feature profiles`
2. `refactor: load EVM chain strategies by capability`
3. `refactor: remove feature-level chain branches`

#### 实际结果（2026-07-23）

- 三项建议提交合并为单个原子提交，避免 Profile 类型、逐链 loader 和消费端
  在中间提交不一致。
- `EvmShell` 在品牌 Loading 阶段按路由预取当前链 Profile：Swap 加载
  Token/Gas/RouteFi/Handler，Liquidity 加载 Token/Gas/Liquidity，交易记录
  不加载 Feature Profile。
- BSC/Base 继续共用 Swap、Liquidity、钱包和交易状态机；测试专用虚拟链
  未进入生产 Registry、网络列表、RPC JSON 或构建产物。
- 最新严格口径为 SwapPage 21,144B/20.65KiB、LiquidityPage
  14,364B/14.03KiB、viem+crypto 61,185B/59.75KiB；当前链 Profile 保持
  独立小配置 chunk，另一条链的策略模块不进入当前链静态依赖图。

### 阶段 6：请求数量与后台任务调度微调

#### 任务

1. 基于阶段 0–5 的新构建重新分析小 chunk，不提前手工合并。
2. 只对真正被 EVM/Solana 同时使用且总是成组请求的轻量模块实验共享 chunk，例如：
   - Button；
   - ErrorBanner；
   - RiskIndicatorView；
   - SwapBannerPlaceholder；
   - 通用 number/visibility。
3. 比较合并前后请求数、总字节、缓存复用和长任务；没有可测收益则保持自动分割。
4. 避免以下任务在同一 idle 窗口同时启动：
   - token ranking；
   - token list revalidate；
   - RouteFi Seed；
   - allowance/balance prefetch；
   - 全节点 full RPC probe；
   - announcement feature。
5. 保持用户意图高于所有后台任务。
6. 如调整 full RPC probe 时机，仍需满足 Banner settled 后启动的既有规则；若行为语义变化，先同步 `project-rules.md`。

#### 验收

- Fast 4G 场景没有新增串行 dynamic import waterfall。
- Core Ready、LCP 中位数均不劣于阶段 0 基线 5%。
- Core 后同一 100ms 窗口内不同时启动多个大于 20KiB 的后台 runtime。
- Footer、RPC 健康排序、Banner、榜单和公告行为不变。

#### 建议提交

`perf: stagger post-core EVM background work`

## 测试矩阵

### 自动化场景

| 维度 | 覆盖 |
| --- | --- |
| 链 | BSC、Base |
| 钱包 | 无钱包、未授权、已授权、账户变化、钱包链不一致 |
| 钱包能力 | EIP-5792 支持、不支持、能力读取失败、批量发送用户拒绝 |
| 输入资产 | Native、ERC-20 |
| 金额 | 空金额、有效金额、连续编辑、MAX |
| 路由 | Swap、Liquidity、Transactions |
| 币对 | 默认币对、历史币对、自定义币、common/non-common |
| Quote | Exact Input、Exact Output、Seed、固定 Route 刷新 |
| Handler | BSC legacy/pool detect、Base route-aware |
| RPC 错误 | 首节点可恢复失败后切换、确定性 revert 不切换、全部节点失败 |
| Liquidity | BSC Pancake/FSTSwap/Uniswap、Base Uniswap |
| Registry | BSC/Base 穷尽、未知链失败、测试专用虚拟 Registration |
| 语言 | en-US、zh-CN、zh-TW |
| 设备 | Desktop、390×844、Fast 4G + 4× CPU |
| 切链 | 新 Context 冷启动、同 Context 热切链、BSC→Base、Base→BSC、钱包外部 chainChanged |

### 每阶段最低命令

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:rpc-config
pnpm run check:i18n
pnpm exec tsc --noEmit
pnpm run build
pnpm run report:bundle
pnpm run measure:first-screen
```

最终合并前：

```bash
pnpm run check:full
```

真实钱包、真实余额、授权、签名和广播仍按 `docs/manual-verification/` 执行，不由本计划自动触发。

## 总体验收标准

### 架构

- BSC/Base 继续共用唯一 EVM Shell、Swap、Liquidity 和提交状态机。
- 链差异由 Core Profile/capability/feature loader 表达。
- Registry 对 selectable EVM chain 编译期穷尽，未知链明确失败且不回退 BSC。
- Base 冷启动不下载 BSC 内盘或 pool detection runtime。
- Feature 代码不再依赖裸 `56/8453` 行为分支。

### 加载

- `SwapPage` 保持在硬预算内，并恢复至少 0.5KiB gzip 安全余量。
- `LiquidityPage <= 15KiB gzip`。
- `SolanaShell <= 18KiB gzip` 且静态闭包 `<= 36KiB gzip`。
- App/entry 不包含 EVM/Solana 业务 runtime。
- 无金额 EVM 场景的 LCP 前不加载 public/wallet client runtime。
- viem+crypto 闭包有单独报告和预算。
- 加载当前链 Registration/Feature Profile 不会静态带入另一链的专属配置或策略。

### 功能

- RouteFi、Handler、Swap、Liquidity、余额、allowance、Gas、钱包网络和交易记录回归通过。
- Seed/用户金额 latest-wins、quote freshness、readiness 和提交快照规则不变。
- 链、账户、方向、币对或滑点变化后旧请求不能写回新上下文。
- BSC 内盘和 Base route-aware Handler 能力不互相回流。

### 工程

- lint、TypeScript、unit、build、首屏门禁和 E2E 全部通过。
- 性能报告使用至少 3 次相同环境测量的中位数。
- 没有新增依赖和无关重构。

## 风险与控制

| 风险 | 控制措施 |
| --- | --- |
| 动态模块拆分产生请求瀑布 | 保留 Vite modulepreload；通过浏览器资源时间线验证 |
| 切链时旧 Profile/策略写回 | 所有任务使用 chain/context key、latest-wins 和取消标记 |
| allowance 延迟导致首次提交等待 | 只跳过 Native/无效上下文；ERC-20 用户输入和提交意图可立即提升优先级 |
| Seed 延迟导致首次报价变慢 | 用户金额优先级绕过后台 idle；保留持久化 display rate |
| manualChunks 调整增加重复代码 | 每种方案记录总下载、模块重复和静态闭包后再决定 |
| Profile 变成静态“大配置” | Core Profile 与 feature loader 分层；逐链动态 import；首屏边界测试阻止可选 runtime 回流 |
| Profile 求值带入 viem/ABI | 地址使用类型字面量，checksum 由测试/构建校验；静态依赖图禁止 Profile 引入 viem/crypto |
| Base/BSC 配置迁移产生地址漂移 | Profile 完整性测试、既有地址测试和文档事实源交叉校验 |
| Bundle 尺寸受依赖小版本波动 | 使用字节硬门禁并保留安全余量，不贴线通过 |

## 文档维护

每个阶段完成后按实际行为更新：

- `docs/performance-budget.md`
- `docs/ecosystem-runtime-boundary.md`
- `docs/frontend-reuse-guide.md`
- `docs/project-status.md`
- 涉及固定产品规则时更新 `docs/project-rules.md`

计划全部完成后：

1. 删除本计划文件；
2. 把最终架构和预算归入上述当前事实文档；
3. 不保留逐阶段完成流水，历史过程由 Git 提供。
