# BSC Unified Single Plan V7 前端与辅助合约升级执行计划

更新时间：2026-08-23

计划版本：`BSC_SINGLE_PLAN_WALLETLESS_QUOTES_V7`

状态：开发前契约整理阶段。合约方提供的 V7 接口与部署信息已完成 ABI、地址、runtime 和链上启用状态复核；
项目尚未接入或发布 V7，不能把“合约已生产启用”表述为“项目升级完成”。

规则优先级：用户当前确认 > 当前项目规则与实现 > 本计划 > 外部临时交接资料。计划、代码、测试、构建和
发布不得引用临时交接目录；需要保留的 ABI、错误映射和链上事实必须先独立验证并提取到版本化正式目录。

## 1. 目标、范围与非目标

### 1.1 本轮目标

首轮只升级 BSC Mainnet（Chain ID `56`），由 V7 单计划报价与 Executor 接管：

1. 普通币交易；
2. 子母币交易；
3. FourMeme、OpenFour、Flap、Cheese 内盘交易。

BSC 验收稳定后，其他 EVM 链分别在新 Unified 目录内增加链级实现；当前其他链继续使用既有交易体系。

### 1.2 本轮交付

- BSC V7 独立 Profile、ABI、类型、错误映射和缓存身份；
- 普通币、子母币、四内盘的单 plan 报价、展示、授权、预执行和提交链路；
- V7 固定路线缓存报价与本地 display-only 预估缓存；
- 新辅助合约：`PoolClassifierV1`、`TokenPriceLensV1`、`UnifiedTaxSimulatorV1`；
- 代币选择弹层热门代币、交易对单侧门禁和历史 spender 撤销入口；
- 单元测试、合约 Harness、双 RPC、Control Chrome 和小额真实交易验收。

### 1.3 明确不做

- 不修改其他 EVM 链现有交易、Handler、ABI、缓存或 Profile；
- 不删除旧 `routefi`、旧子母币或旧 Handler 目录；
- 不把 V6/V5/旧 V1 的 plan、bundle、allowance、calldata 或缓存与 V7 混用；
- 不在第 9.3 节 Q13/Q14 确认前，把任何新增或删除失败回退的做法写入生产实现；
- 不让 `TokenPriceLensV1` 在链上枚举 Factory 或搜索任意价格路径；
- 不让 Simulator 处理内盘税率，也不在合约中写死内盘路由地址；
- Simulator 在合约内询价还是复用外部 V7 plan 暂不冻结，决定前不实现生产 ABI；
- 不从临时交接目录导入 ABI、配置、示例或测试；删除临时资料不得影响计划、开发、构建和验收；
- 本计划整理不读取任何 `.env`，不签名、不部署、不充值、不广播交易。

## 2. 已冻结的产品与安全规则

| 主题 | 执行规则 |
| --- | --- |
| 未连接钱包 | 仍调用 V7 报价方法并展示报价；报价 request 不含账户或 recipient。未连接时只生成 display/route 状态，不读取 allowance、不构建 FinalQuote 或可提交交易，CTA 提示连接钱包 |
| V7 返回模型 | 每次成功只返回一个 `plan`；不存在 `plans[]`、`plans[0]`、bundle 或执行 fallback plan |
| 普通币交易 | Exact Input 首次寻路调用 `quoteBestExactInputV7`、固定路线刷新调用 `quoteCachedExactInputV7`、交易调用 `swapExactInputV7`；Exact Output 依次使用 `quoteBestExactOutputV7`、`quoteCachedExactOutputV7`、`swapExactOutputV7` |
| 子母币交易 | Exact Input 首次寻路调用 `quoteChildExactInputV7`、固定路线刷新调用 `quoteCachedExactInputV7`、交易调用 `swapExactInputV7`；Exact Output 依次使用 `quoteChildExactOutputV7`、`quoteCachedExactOutputV7`、`swapExactOutputV7`；不再调用旧 V2 Routing Handler 或直接提交 Router calldata |
| 四内盘 | Exact Input 首次 explicit route 报价调用 `quoteInternalExactInputV7`、固定路线刷新调用 `quoteCachedInternalExactInputV7`、交易调用 `swapExactInputV7`；禁止 Exact Output，下方到账输入框不可编辑 |
| 内盘税率 | 沿用项目当前平台官方税率数据，不调用 Simulator；失败时是否允许平台官方交易回退按第 9.3 节 Q14 开发前确认 |
| PoolClassifier | 任一关键检测异常、未知或冲突时返回 `STANDARD`；diagnostics 只用于诊断 |
| `expectedUserAmountOut` | 已含 V7 当前 fee 和 ExpectedTransferTaxRegistry 配置的方向预计税；不含钱包特有动态利润税和用户滑点，不再套旧最大税 30% 折扣 |
| Exact Input 展示 | 原始预估使用 `plan.expectedUserAmountOut`；交易保护通常使用最新 `plan.userAmountOutMin`，并保留第 5.4 节 UI-only 0.8% 偏移 |
| Exact Output 展示 | 目标到账使用 request；预估输入使用 `plan.requiredAmountIn`；授权、原生 value 和保护使用 `plan.maxAmountIn` |
| 代币快捷分组 | 选择代币弹层新增“常用代币/热门代币”快捷 Tab；原“全部代币/自定义/币对”分区职责不变 |
| 单侧代币门禁 | 用户选择的任意一侧至少命中 BSC Unified 常用代币、热门代币或子母币配置 |
| FIST | 只在新 BSC Unified catalog 中从常用移到热门；不改变其他链和旧体系 |
| UI 预估偏移 | 保留当前非常用币被动输入框 UI-only 千分之八偏移；不得进入 plan、保护值、授权或 calldata |
| 子母币额外 1% | 删除旧子母币额外 100 BPS，不迁移到 V7 |
| FST_SWAP | 单 plan 的 `executionPlan.mainRoute` 命中 FST_SWAP 时，执行 `slippageBps=max(用户滑点,1000)`；这是 10% 下限，不回写 UI |
| 默认 spender | V7 Executor；旧 allowance 不继承，新旧 spender 不混用 |
| FourMeme 卖出 | 沿用当前项目规则：FourMeme V2 卖出向官方 TokenManager2 `0x5c952063c7fc8610FFDB798152D69F0B9550762b` 授权；common token 买入及其他当前聚合卖出向 V7 Executor 授权；交易 target 始终为 V7 Executor |
| 历史 spender | 继续展示并允许用户主动撤销；不得用于 V7 新授权或新交易 |
| 最终预执行 | 对最终完全相同的 `from/to/data/value` 先模拟，再估算外层 Gas，成功后才允许签名 |
| 回滚 | 人工回滚必须原子切换完整 BSC Profile；逐笔运行时失败处理与回退边界按第 9.3 节 Q14 开发前确认 |

## 3. V7 已确认合约基线

### 3.1 生产身份

| 角色 | BSC 地址 |
| --- | --- |
| V7 QuoteFacade | `0xA662F14536FAA0Ae87BBAD9e3697c8E74E055825` |
| V7 Executor / 默认 approve spender | `0xf1Ab4B7AD1580e6A4E6ae25d20bBA2b294186755` |
| Exact Input Engine | `0x550e796472EADAE0B6EecF97F7F78f0579D910F2` |
| Cached Input Module | `0x59602879e208808780e8e3A91fe7d6075CF3A5bB` |
| Explicit Internal Module | `0x2fbF9924DC105Af0e98bb73E632673a6cBdeeb14` |
| Exact Output Engine | `0x2B0bD6AC70020f124De862cA8269607BCf57eB5E` |
| ExecutorAuthorizationRegistry | `0x3b3deD0A1e042c2c668eBDeeB6d85721cC8d6D87` |

2026-08-23 本地复核结果：

- Quote/Executor ABI 和错误映射已按原始 SHA-256 提取到
  `docs/references/bsc-unified-single-plan-v7/`，本计划不依赖临时交接文件；
- 两个独立公共 BSC RPC 均返回 `chainId=56`；
- 上述六个 V7 核心合约均为有效 EIP-55 地址、runtime 非空，runtime bytes/codehash 与主网证据一致；
- QuoteFacade 四个 component getter 与表中模块一致；
- V7 Executor `paused=false`，Registry `isExecutorAllowed(V7 Executor)=true`；
- 合约方提供了 Exact Input、Exact Output 成功 Canary；项目发布前仍须独立重做运行时和小额交易门禁。

这些地址不是可热更新的散项。Profile 必须同时绑定地址、ABI、runtime codehash、错误适配器和缓存命名空间。

### 3.2 部署密钥边界

后续 `ca/unified/bsc/` 辅助合约统一使用该目录 `.env` 中 `PRIVATE_KEY` 对应钱包部署，但：

- 禁止通过编辑器、终端、脚本、日志或模型上下文读取、搜索、回显、复制或记录 `.env` 内容；
- 只允许经审查的部署进程在内存中加载，且不得打印密钥、签名材料或包含秘密的异常对象；
- 统一钱包只确定签名身份，不构成部署授权；每次部署、充值或写交易都必须先输出无秘密预览，再取得用户明确确认；
- 编译、单测、RPC 只读验证和 state override 不加载 `.env`。

### 3.3 报价与交易入口

所有报价方法只通过 `eth_call`/`simulateContract` 调用，统一返回：

```text
(bool ok, plan, bytes32 reason)
```

| 模式 | 完整报价 | 固定路线刷新 | 交易 |
| --- | --- | --- | --- |
| 普通 Exact Input | `quoteBestExactInputV7` | `quoteCachedExactInputV7` | `swapExactInputV7` |
| 普通 Exact Output | `quoteBestExactOutputV7` | `quoteCachedExactOutputV7` | `swapExactOutputV7` |
| 子母币 Exact Input | `quoteChildExactInputV7` | `quoteCachedExactInputV7` | `swapExactInputV7` |
| 子母币 Exact Output | `quoteChildExactOutputV7` | `quoteCachedExactOutputV7` | `swapExactOutputV7` |
| 内盘 Exact Input | `quoteInternalExactInputV7` | `quoteCachedInternalExactInputV7` | `swapExactInputV7` |
| 内盘 Exact Output | 禁止 | 禁止 | 禁止 |

Exact Input request 只有 `tokenIn/tokenOut/amountIn/slippageBps`；Exact Output request 只有
`tokenIn/tokenOut/amountOut/slippageBps`。报价不包含 payer、recipient、deadline、区块有效窗或配置 hash。

V7 只返回一个 Exact Input `ExecutionPlanV2` 或一个 Exact Output `ExactOutputPlanV3`。必须完整保存和原样编码
返回 plan；不得只更新数量字段，也不得修改 route、fee、flags 或 hash。

前端 V7 adapter 必须统一暴露 `executionPlan`：Exact Input 取返回 plan 本身，Exact Output 取
`plan.executionPlan`。主路线、fee 字段、behaviorFlags 和 FST_SWAP 检查均从该 `executionPlan` 读取；
`requiredAmountIn/maxAmountIn` 仍从 Exact Output 外层 plan 读取，禁止误用 `plan.mainRoute`。

### 3.4 V7 route 能力边界

| `protocolType` | 类型 | BSC V7 当前能力 |
| ---: | --- | --- |
| 0 | V2_LIKE | 支持固定路线重报价和执行 |
| 1 | V3_LIKE | 支持固定路线重报价和执行 |
| 2 | INFINITY | 支持固定路线重报价和执行 |
| 3 | CUSTOM_ROUTER | 不支持 |
| 4 | UNISWAP_V4 | 支持固定路线重报价和执行 |
| 5 | NATIVE_BRIDGE | 不进入 V7 route；原生边界由 Executor 处理 |
| 6 | ALGEBRA_V3 | 当前 BSC V7 不支持 |
| 7 | INTERNAL_MARKET | 仅 explicit internal Exact Input |

枚举存在不代表前端可以构造普通交易 route。普通币和子母币执行必须原样使用报价 plan；只有内盘入口允许
前端按受控 Profile 构造 explicit route。

## 4. 目标目录与唯一执行流

### 4.1 新 Unified 目录

V7 不进入旧 `routefi` 或旧子母币目录。目标结构为：

```text
src/ecosystems/evm/domains/unified/
  core/                    # 中性业务模型、FinalQuote、缓存和错误边界
  versions/single-plan-v7/ # V7 ABI、tuple、quote/swap adapter
  chains/bsc/              # BSC Profile、子母币 hints、内盘 route、代币 catalog

ca/unified/
  bsc/                     # 三个生产辅助合约、Harness、部署与只读验收
```

后续其他 EVM 链只增加对应 version/chain 实现。全部 EVM 迁移并单独验收前，不删除旧目录，不做全局字符串替换。
新代码业务命名固定为：

| 业务 | 标识 |
| --- | --- |
| 普通币交易 | `standard` / `STANDARD` |
| 子母币交易 | `parent-child` / `PARENT_CHILD` |
| 内盘交易 | `internal` / 具体平台 kind |

### 4.2 BSC Profile 原子内容

- V7 QuoteFacade、Executor、default spender、核心组件地址和 runtime codehash；
- Quote/Executor ABI、V7 tuple adapter、reason/custom error 映射；
- 普通、子母币、内盘、Exact Output 和 cached quote 能力开关；
- `attemptGasLimit` 范围与推荐值；
- 内盘 venue、Adapter、平台依赖和 FourMeme V2 固定卖出 spender；
- 三个辅助合约地址、ABI、runtime codehash 和前端适配器身份；
- BSC Unified common/hot/parent-child catalog 及 revision；
- V7 spender 与历史仅撤销 spender 列表；
- 独立 plan cache、display cache 和证据 cache schema。

### 4.3 唯一执行流

1. 加载并原子校验 BSC V7 Profile；失败时整个 V7 功能不可用。
2. 未连接钱包也按当前模式发起 V7 best/cached 报价并展示结果，但只生成 display/route 状态；连接后才以
   `recipient=当前钱包` 重建 allowance、FinalQuote、Gas 和可提交状态。
3. 子母币配置优先；否则由 PoolClassifier 判断内盘，异常/冲突归 `STANDARD`。
4. 根据模式和输入侧选择 best/child/internal Exact Input 或 best/child Exact Output。
5. 若有同模式可用固定路线，先 cached quote；cached 失败后的保留、清除与重找策略按第 9.3 节 Q13 开发前确认。
6. 校验 `ok/plan/reason`、request、route 连续性、hash、hop、保护值和当前 Profile 身份。
7. 映射 raw 展示值；只在 UI 层应用 0.8% 偏移。
8. 命中 FST_SWAP 且用户滑点低于 10% 时，用 1000 BPS 对同一路线重新报价并替换完整 plan。
9. 内盘读取官方税率；普通币/子母币 Exact Input 可读取 Simulator 证据。
10. 计算 spender、allowance、recipient、value 和最终 V7 calldata。
11. 授权 receipt 后废弃交易资格，并用固定路线重新报价生成最新 plan。
12. 对完全相同的 `from/to/data/value` 模拟、估算外层 Gas 并按项目规则上浮。
13. 用户确认后签名；receipt 后刷新余额、allowance、历史和错误状态。

报价、模拟、授权、预执行或交易失败后的重试与回退边界统一按第 9.3 节 Q13/Q14 开发前确认；确认前不得把某一种
失败策略固化到实现或验收。

## 5. 前端实现规则

### 5.1 Plan 生命周期与固定路线缓存

V7 plan cache key 至少包含：

```text
chainId / protocolVersion / quoteFacade / executor
tokenIn / tokenOut / exactInput|exactOutput
standard|parent-child|internal
parentChildHintsRevision|internalRouteRevision
abiAdapterRevision
```

V7 报价不绑定钱包或 recipient，因此未连接钱包时仍可生成并展示 best/cached 报价，账户/recipient 变化也不需要
销毁固定路线缓存；但未连接状态不得生成可执行交易，账户变化后必须重新 cached quote、重建
allowance/value/FinalQuote，禁止直接提交旧交易状态。

- 第一次进入币对、切换币对或固定路线失效时调用完整寻路；
- 金额、滑点变化时调用 cached quote，不使用旧数量；
- 每次 cached 成功必须以返回的新 plan 原子替换旧 plan；
- `PLAN_STALE`、`FIXED_LEG_FAILED`、`INPUT_REQUOTE_FAILED`、`INSUFFICIENT_OUTPUT`、`BAD_REQUEST`
  对路线缓存的影响与是否同模式完整重找，按第 9.3 节 Q13 冻结后的映射执行；
- 普通 cached 方法不能接收含内盘 leg 的 plan；内盘必须使用 cached internal 方法；
- V7 没有 3 秒过期、deadline 或 block window，不保留 V6 的提前 3 blocks/15 秒重报逻辑；
- Executor 提交时只对同一路线实时重报价，不全局换池；实时失败则交易原子失败。

可以保留 display-only rate cache，为快速输入提供本地预估，但它不得生成 plan、min/max、allowance、calldata
或“可提交”状态。旧 V1/V6 route、bundle、子母币 path 和内盘 route cache 不得进入 V7 store。

### 5.2 三类交易

#### 普通币交易

- Exact Input/Output 均支持首次完整寻路和固定路线刷新；
- V2/V3/Infinity/Uniswap V4 可以在同一连续 route 中混合；
- V7 单次成功结果内部不存在 plan 0/1/2 fallback；
- 开发期允许只读对比旧系统；生产失败是否跨系统或回到旧/官方链路，按第 9.3 节 Q14 开发前确认。

#### 子母币交易

- 由 BSC Token List 的完整子母币配置判定，不由 PoolClassifier 猜测；
- 前端投影 1～2 个 hints，每个最多 8 个 baseTokens，双侧组合最多 8；
- child router 固定为 `0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4`，pair 由其 Factory
  `0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73.getPair(child,base)` 解析；
- Exact Input/Output 均只返回一个最优 plan；固定路线刷新复用通用 cached 方法；
- 删除旧 V2 Routing Handler、Router spender、path cache、Router calldata 和额外 100 BPS。

#### FourMeme/OpenFour/Flap/Cheese

- 只允许 Exact Input；到账输入框不可编辑，翻转后仍保持 Exact Input；
- 普通完整寻路不会自动识别内盘，前端分类后直接调用 internal 入口；
- explicit route 必须从规范化 tokenIn 连续到 tokenOut，最多 4 hops，且恰好一个内盘 leg；
- 若用户端点不是内盘底池币，前端必须补齐内盘 leg 前后的标准 DEX legs；不能只提交孤立内盘 leg；
- 外部 BNB 使用零地址，route 内使用 WBNB，不增加 Native bridge leg；
- 报价成功后只使用返回的新 plan，原始 explicit route 不能直接交给 Executor；
- internal cached 失败后的路线处理按第 9.3 节 Q13 确认；平台官方交易回退边界按 Q14 确认。

共同内盘 leg：`protocolType=7`、`fee=0`、`poolHops=1`、`pool=内盘 token 合约`，Adapter 为
`0x720C2f2bB38844081B08DCFBCE70DBB3DC777323`，route 内 WBNB 为
`0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`。

| 平台 | venueKey | `adapterData` |
| --- | --- | --- |
| FourMeme | `0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8` | `0x` |
| OpenFour | `0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b` | `abi.encode(uint256 options,bytes proof)` |
| Flap | `0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a` | `0x` |
| Cheese | `0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77` | `0x` |

`routeHash` 必须按 ABI `abi.encode` 逐腿折叠并对 `adapterData` 取 hash，禁止 packed/JSON hash。

### 5.3 代币选择、热门代币与单侧门禁

- 把顶部常用快捷列表改为默认选中的“常用代币”Tab，在右侧增加“热门代币”Tab；
- 两个快捷 Tab 复用现有“全部代币/自定义”Tab 的交互、ARIA、键盘焦点和激活态，但不删除下方原有分区；
- 切换快捷 Tab 不改变搜索词、输入/输出侧或下方筛选状态；
- 热门币首版全部强制使用默认头像，包括 FIST；地址和 symbol 不命中旧专属头像；
- 身份和去重只按 `chainId=56 + normalized address`，不按 symbol 或用户从哪个 Tab 选择。

| 顺序 | Symbol | BSC 地址 | Decimals |
| ---: | --- | --- | ---: |
| 1 | 1Piece | `0xF263cC32caED261A819713f3Dcc494A96c3e5111` | 18 |
| 2 | FIST | `0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A` | 6 |
| 3 | SPCXB | `0xbe9D156892E55e7154BcD3cB0FEA677F9D3103E1` | 18 |
| 4 | SPYB | `0x7138b48df7D98D7e3cc221BfE7192D0a178182D8` | 18 |
| 5 | SKHYB | `0xCA750eF65f295BBECd685Abf54e82CAf297BDB61` | 18 |
| 6 | XAUt | `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` | 6 |
| 7 | QQQB | `0x205812CdBed920aFf76C6580abD681a46D11efc7` | 18 |
| 8 | NVDAB | `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436` | 18 |
| 9 | AAPLB | `0x431a3BEE82E2ca41e49895CbECE5bB0F76A89b7A` | 18 |
| 10 | TSLAB | `0x5b1910eAaD6450E50f816082Aa078C41F10C292f` | 18 |
| 11 | UUSD | `0x61a10E8556BEd032eA176330e7F17D6a12a10000` | 18 |
| 12 | MSFTB | `0x80106cb3EAD06659A5ad19DF39D9b4733863B9b0` | 18 |
| 13 | HOODB | `0xA394dCEa3fd3847fD793afBFd163E2e3858B7c65` | 18 |
| 14 | BABAB | `0x4eF9d3062c7F6ebA4AAE4990c5036598C6eff4ec` | 18 |
| 15 | GMEB | `0x46cEeFDa28Dd7207059ed19B0acdc026955bb15C` | 18 |
| 16 | BTCB | `0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c` | 18 |

FIST 必须从 BSC Unified common catalog 删除，只保留在 hot catalog。交易对统一执行：

```text
isAllowedPair(tokenIn,tokenOut) =
  isAllowedAnchor(tokenIn) || isAllowedAnchor(tokenOut)

isAllowedAnchor(token) =
  isBscUnifiedCommon(token)
  || isBscUnifiedHot(token)
  || hasValidBscParentChildConfig(token)
```

选币、翻转、URL/历史恢复和提交前执行同一门禁。自定义/全部代币来源不能绕过；内盘中间 token 不计入用户
端点门禁。catalog revision 变化后立即重验，并使 display cache、quote request 和 FinalQuote 失效。

### 5.4 展示、滑点与费用

| 场景 | UI raw 值 | 交易保护 |
| --- | --- | --- |
| Exact Input | `plan.expectedUserAmountOut` | `userMinOut`，通常为最新 `plan.userAmountOutMin`，且必须大于 0 |
| Exact Output | `request.amountOut`、`plan.requiredAmountIn` | `userMaxAmountIn`，通常为最新 `plan.maxAmountIn` |

`slippageBps` 合法范围 `0..9999`。它控制 min/max，不保证改变 expected/required。V7 不使用旧 TokenSafety 最大税
上限再做 30% 折扣；不得把 `behaviorFlags` 当税率，也不得重复扣 ExpectedTransferTaxRegistry 税或 0.8% fee。

保留当前 UI-only 0.8% 预估偏移：

- Exact Input 被动接收侧：`ceil(rawExpected × 10080 / 10000)`；
- Exact Output 被动支付侧：`floor(rawRequired × 9920 / 10000)`，保留现有 compensated Exact Output 跳过条件；
- 交易详情、plan、min/max、allowance、value、hash 和 calldata 始终使用未偏移整数；
- 热门身份不等于常用豁免，FIST 移到热门后按现有非常用币规则处理。

FST_SWAP 处理改为单 plan 语义：

1. 先按用户滑点取得当前模式单 plan；
2. 检查标准化后的 `executionPlan.mainRoute.legs` 是否包含 FST_SWAP venue；
3. 命中且用户滑点低于 1000 BPS 时，使用 `executionSlippageBps=1000` 对同一路线 cached 重报并完整替换 plan；
4. UI 滑点、预估输入框和详情继续显示用户值；UI“最少接收”按用户滑点展示，实际 calldata 使用最终 plan 保护值；
5. 不命中时 `executionSlippageBps=userSlippageBps`，禁止加法式额外 10%。

费用以 plan 为唯一事实。当前费率为 80 BPS，但两个端点均属于 settlement token 时可免收；UI 不能固定声称
每笔都收 0.8%，也不能自行重复扣费。详情从 `feeAnchor/sourceFeeAmount/feeSettlement/expectedSettledFee/
feeAmountOutMin/feeRoute` 映射。

### 5.5 Allowance、value 与 Gas

| 模式 | ERC-20 allowance | Native `msg.value` |
| --- | --- | --- |
| Exact Input | 向 V7 Executor 至少授权 `request.amountIn` | `request.amountIn` |
| Exact Output | 向 V7 Executor 至少授权 `userMaxAmountIn` | `userMaxAmountIn` |

ERC-20 输入 `msg.value=0`；原生 BNB 不 approve。Exact Output 未用 BNB 退给 `msg.sender`，不是 recipient。

FourMeme 授权沿用当前项目 `BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE` 与
`resolveBscInternalAggregatorApprovalSpender()` 的规则：FourMeme V2 卖出固定向官方 TokenManager2
`0x5c952063c7fc8610FFDB798152D69F0B9550762b` 授权；common token 买入以及 OpenFour、Flap、Cheese 当前聚合
卖出向 V7 Executor 授权。无论 spender 为谁，Swap 交易 target 始终是 V7 Executor。spender 必须绑定 intent、
route cache、allowance snapshot、FinalQuote 和提交 identity；变化时 fail closed。当前项目没有把动态 Helper Manager
allowlist 或 `tx.origin==payer` EOA 限制定为该聚合路径规则，V7 不得自行新增。

`attemptGasLimit` 合法范围 `350000..8000000`，首版传 `8000000`。它是内部尝试上限，不是外层交易 gasLimit；
外层必须对最终 calldata/account/value 重新 `estimateGas`，再按项目既有规则上浮。estimateGas 失败时禁止盲发。

历史 spender（至少包括上一版 Executor `0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4`）继续在授权管理中显示，
但仅允许撤销。旧 allowance 不自动迁移，也不在切换/回滚时替用户自动撤销。

### 5.6 错误、并发与上报

- Quote `ok=false` 时忽略空 plan，去除 `bytes32 reason` 尾部零字节后按 ASCII/UTF-8 映射；
- RPC timeout、429、空响应、provider gas cap 和节点错误属于 `INCONCLUSIVE_RPC`，不得映射成无流动性或 token blocked；
- `SEARCH_BUDGET_EXHAUSTED` 不等于永久无流动性；
- Executor 顶层解码 `InputLimitExceeded/InvalidPlan/PlanRequoteFailed/PlanExecutionFailed/NativeRefundFailed/PAUSED`；
- `PlanExecutionFailed(bytes4,bytes32)` 只显示统一执行失败，并原样上报 selector/hash；不能伪造下游字符串；
- 禁止调用 Executor 的 OnlySelf、pause、rescue、ownership 等非用户入口；
- 同 identity 报价 single-flight，晚到响应必须通过 latest-wins，不能覆盖新 token、金额、模式或 Profile；
- 最小失败样本包含 chainId、quote/executor、functionName、calldata、value、raw error；日志禁止秘密和不必要的钱包数据。

## 6. 辅助合约功能与逻辑

### 6.1 合约拆分

| 合约 | 职责 | 是否持有生产资产 | 是否在链上搜索交易路径 |
| --- | --- | --- | --- |
| `PoolClassifierV1` | 判断四类活动内盘；其余归普通币 | 否 | 否 |
| `TokenPriceLensV1` | 根据外部提供的受控价格路径计算税前零冲击 Token/USD 展示价 | 否 | 否 |
| `UnifiedTaxSimulatorV1` | 普通币/子母币 Exact Input 币对残差和单币转账税 | 仅 `eth_call` 临时状态并整体回滚 | 否 |

不新增 `TaxProbeReceiverV1`。辅助合约均使用非代理部署；算法或 ABI 改变时部署新地址并原子更新 Profile，不提供
`priceSchemaVersion()` 或 `simulatorSchemaVersion()` 运行时 RPC。

### 6.2 `PoolClassifierV1`

建议单一批量能力：

```text
classifyTokens(address[] tokens)
  -> Classification(kind,quoteToken,marketState,diagnostics)[]
```

执行规则：

1. Native、WBNB 和已知募集/计价币直接 `STANDARD`；
2. 分别按平台真实状态校验 FourMeme、OpenFour、Flap、Cheese；
3. 恰好一个活动平台可靠命中才返回对应 kind；
4. 零命中、多命中、revert、短返回、畸形字段或冲突全部返回 `STANDARD`；
5. diagnostics 可以标记失败来源，但不得阻断普通 V7 报价；
6. 不识别子母币、不证明流动性、不报价、不算价格、不测税、不生成 route。

现有测试样例已覆盖 FourMeme/OpenFour/Flap、4 个活动 Cheese、2 个毕业 Cheese 和 USDT 对照；正式开发还必须
使用 mock/Harness 补齐 revert、短返回、恶意返回和多平台冲突。

### 6.3 `TokenPriceLensV1`

#### 职责与输入

Lens 不调用 V7 QuoteFacade，不使用 V7 交易合约寻找路径。前端从以下任一来源获得价格路径：

- 当前 V7 单 plan 的 `mainRoute.legs`；
- 项目独立的链下池索引/route graph；
- 已验证的 canonical price route 配置。

前端传入从目标 `baseToken` 到 `quoteToken` 的协议化连续路径；不要求以 BNB/WBNB 开头。若最终需要 USD，
`quoteToken` 必须是可信稳定币，或再连接到可信 WBNB/USD 锚点。

建议请求语义：

```text
PriceRequest {
  baseToken
  quoteToken
  PriceLeg[] legs
  anchorIdentity
}

PriceLeg {
  protocolType
  venueKey
  tokenIn
  tokenOut
  pool
  fee
  adapterData
}
```

这只是价格读取结构，不是可执行交易 plan。不得把 Lens path 反向提交给 V7 Executor。

#### 混合路径与 V4

V1 必须支持一条连续价格路径内混合：

```text
V2_LIKE -> V3_LIKE -> INFINITY -> UNISWAP_V4
```

逐跳读取零冲击 spot，按方向和 decimals 连乘。V2 读取 Pair 储备；V3 读取 pool price/liquidity；Infinity 和
Uniswap V4 按 PoolManager/PoolKey/poolId 模型读取，不能假设每个池都有独立合约地址。V4/Infinity 必须解码并
校验 currency、fee、tickSpacing、hooks、PoolManager、poolId 和 Registry 身份。

当前 BSC V7 不支持的 `CUSTOM_ROUTER`、`ALGEBRA_V3` 在 Lens V1 返回 `UNSUPPORTED_PROTOCOL`，不能猜测读取方式。
如果未来纳入，部署新版 Lens。

Lens 验证：

- 第一跳 `tokenIn==baseToken`，末跳 `tokenOut==quoteToken`，相邻 legs 连续；
- route 总 hops 上限、无 token 环、无重复 pool/poolId；
- V2/V3 Factory、V4/Infinity Manager/Registry 和 venue 在 BSC Profile allowlist；
- 每跳 runtime、token0/token1 或 currency、方向、decimals、储备/流动性和价格有效；
- USD 结果最终落到受信任锚点；异常只返回该项 unavailable，不产生伪价格。

顺序混合路径可以直接连乘；若未来出现带权并行分流，必须由输入显式提供 branches/weight，V1 不从 legs 顺序
猜测拆单比例。

#### 内盘与输出

FourMeme/OpenFour/Flap 读取平台 token 状态中的实际 quote token/last price；Cheese 读取活动池储备和 decimals。
再通过外部受控价格路径把实际募集币换算为 USD。内盘状态失败不能退化为普通币价格。

返回建议保留项目科学计数语义：

```text
status / source / priceUsdMantissa / priceUsdExponent10
anchor / quoteSpotDeviationBps / diagnostics
```

价格只用于 UI、详情和排序，不进入 min/max、授权、calldata、自动滑点或清算。首版单 token 调用；前端通过
JSON-RPC Batch 并发，逐项隔离失败，不在一次 Multicall 中循环多个高成本路径。

### 6.4 `UnifiedTaxSimulatorV1`

建议能力：

| 编号 | 函数 | 功能 |
| --- | --- | --- |
| TS-01 | `simulatePairResidual` | 普通币/子母币 A→B Exact Input 相对 V7 expected 的方向残差 |
| TS-02 | `simulateTransferTax` | Simulator 向当前钱包转账单币，计算转账扣减 |

V7 quote 不再绑定 payer/recipient，因此从 ABI 上允许 Simulator 在合约内报价，也允许前端传入与 request 匹配的
最新 V7 单 plan；但两种方案的 gas、信任边界和复用策略仍待专项确认。下列内容仅是待审候选，不是已冻结开发
要求；范围、路径/指纹和单币转账 recipient 必须分别按第 9.3 节 Q15～Q17 开发前重新确认：

1. 只处理普通币和子母币 Exact Input；内盘、用户 Exact Output 不进入 TS-01；
2. A 为 ERC-20 时先用 BNB seed 获得固定 A；A 为 BNB 时跳过 seed；
3. 执行 A→B 时 recipient 为 Simulator，以实际 B 余额增量对比 `plan.expectedUserAmountOut`；
4. 单 plan 没有 `usedPlanIndex` 或 plan fallback；重报价/执行失败不生成证据；
5. `pairResidualBps=ceil(max(0,expected-actualDelta)×10000/expected)`；
6. 结果是整段 A→B 相对 V7 模型的未覆盖残差，不宣称为 B 的纯买入税；
7. 不把 routeHash/planHash 加入可复用证据 key，热门币换最优路径本身不使同方向证据 unavailable；
8. TS-02 从 Simulator 向请求中的当前钱包 recipient 转账，结果只代表该发送方/接收方组合；
9. 两类证据 schema 分离，不能无条件相加；真实账户诊断成功时替代 Simulator 证据；
10. allowance 只覆盖 probe，执行后清零；通过自定义 error 返回结果并回滚全部余额、allowance 和临时 value。

币对证据 identity 至少包含：

```text
chainId / simulatorAddress / executor / V7 profile revision
tokenIn / tokenOut / direction / amountBucket / probeAmount
standard|parent-child / parentChildHintsRevision
taxBehaviorRevision(如有) / freshness
```

金额档位、freshness、last-known-good、证据与用户滑点的合并上限，以及 V7 plan 在合约内外生成方式同样仍须用户
确认。Q15～Q17 未冻结前，不得据此实现生产 ABI、缓存 identity 或前端业务分支。

### 6.5 仅测试合约

- Classifier：revert、短返回、恶意返回、多平台冲突；
- Price Lens：断裂路径、错误 Factory/Registry、V2/V3/V4/Infinity 混合、坏 decimals、零储备和 V4 Hook；
- Simulator：恶意 token、重入、错误 return、单 plan 重报价失败、残留 allowance 和临时 value；
- Refund/recipient：拒收 Native、转账异常和账户差异；
- Harness 只用于编译、单测、state override 和本地验证，不进入生产 Profile。

## 7. 实施顺序

### 阶段 0：冻结契约

- 用户核对第 6 节三个辅助合约职责；
- 解决第 9 节会改变 ABI、缓存、自动滑点或价格定义的事项；
- 独立复核 V7 ABI selector/tuple、地址、runtime/codehash、暂停、授权和组件绑定。

完成条件：V7 Profile 和辅助合约 ABI 不再存在影响实现的未决边界。

### 阶段 1：V7 基础设施

- 新 Unified 目录、BSC Profile、V7 ABI/types、单 plan validator；
- 从版本化 `docs/references/bsc-unified-single-plan-v7/` 审查并提取最小生产 ABI；禁止从临时目录或 `docs/`
  运行时导入；
- quote client、reason/custom error、RPC failover、single-flight/latest-wins；
- fixed-route plan cache、display-only rate cache、FinalQuote、allowance/value/Gas builder；
- common/hot/parent-child catalog、revision 和地址归一化。

完成条件：普通 Exact Input/Output 只读完成 best/cached、展示、预执行和 Gas 估算，尚不发送交易。

### 阶段 2：接管三类交易

- 常用/热门快捷 Tab、默认头像和单侧门禁；
- 普通币 V7 best/cached Exact Input/Output；
- 子母币 V7 child/cached Exact Input/Output；
- 四内盘 explicit/cached Exact Input；
- 保留 UI-only 0.8%，删除子母币 1%，实现 FST 10% 最小执行滑点；
- 新链路不混用旧 plan、旧 Router calldata 或旧 allowance；失败回退边界在 Q14 确认后落地。

完成条件：三类交易只生成 V7 FinalQuote，并通过 Q13/Q14 最终确认的失败处理验收矩阵。

### 阶段 3：辅助合约

- 开发 PoolClassifier 和 Harness；
- 冻结价格 path ABI 后开发支持 V2/V3/Infinity/V4 混合路径的 TokenPriceLens；
- Simulator plan 来源专项确认后开发 UnifiedTaxSimulator；
- 编译、静态检查、恶意依赖测试、state override、双 RPC 候选验证；
- 用户批准后才部署，随后核验 receipt、runtime/codehash、权限、余额和非代理槽。

完成条件：每个功能编号均有自动化证据，候选地址通过双 RPC 门禁。

### 阶段 4：前端接入与发布

- 接入分类、价格 JSON-RPC Batch、Simulator 证据和最终同 calldata 预执行；
- 完成自动化、Control Chrome、慢 RPC、拒签、账户变化和小额真实钱包验收；
- 用户确认后原子切换整个 BSC V7 Profile，发布后单独观察 BSC；
- BSC 稳定后才为其他 EVM 链建立迁移任务。

## 8. 验收门禁

### 8.1 V7 报价与缓存

- 所有方法都处理单 plan，没有 `plans[0]`、bundle、meta、block window 或 deadline 残留；
- 0/100/3000/9999 BPS 下 expected/required 与 min/max 关系正确，不出现旧 30% 最大税折扣；
- best 与 cached 覆盖 BNB/ERC-20、token-to-token、单/多 hop、V2/V3/Infinity/V4 混合路径；
- cached 新 plan 完整替换；五类 stale reason 的保留/清除/同模式重找及完整失败行为按 Q13 最终结论验收；
- 固定区块对项目税币、代理币、单 hop 和复杂多 hop 样例各预热 1 次、正式至少 5 次，记录数量、gas、中位/P95；
- 与旧普通报价、旧固定路线缓存和 LvSwap 完整/本地缓存报价分别对比，不能把本地估算冒充链上报价；
- RPC gas cap/timeout/429 归类为 RPC 不可用，不显示无流动性。

### 8.2 三类交易与 UI

- 16 个热门币顺序、地址、decimals、默认头像；FIST 只在热门分组；
- 常用/热门/子母币任一侧门禁覆盖选币、翻转、URL/历史恢复和提交；
- 普通与子母币 Exact Input/Output、Native/WBNB、授权后重报和单 plan 执行失败；
- 0.8% 只改变被动输入框；FST 在 UI 1%/10%/12% 时执行 10%/10%/12%，UI 仍显示用户值；
- 四内盘买卖、完整混合 explicit route、唯一内盘 leg、总 hops≤4、规范 routeHash；
- FourMeme V2 卖出固定授权 TokenManager2 `0x5c952063c7fc8610FFDB798152D69F0B9550762b`；common token
  买入及其他当前聚合卖出授权 V7 Executor；所有 Swap 交易 target 均为 V7 Executor；
- 未连接钱包仍能取得并展示 V7 报价，但不能生成 allowance、FinalQuote 或可提交状态；连接/切换账户后 route cache
  可保留，交易状态、allowance 和 FinalQuote 必须重建；
- 历史 spender 只撤销；其他链 UI、配置和交易行为不变。

### 8.3 辅助合约

- PoolClassifier 正常、毕业、revert、短返回、恶意返回和冲突都按规则分类；
- TokenPriceLens 覆盖非 BNB 开头、非常用底池币、V2/V3/Infinity/V4 顺序混合和受信任 USD 锚点；
- V4/Infinity PoolKey/poolId/Manager/Registry 校验，坏路径逐项 unavailable；
- Simulator 覆盖 BNB/ERC-20 seed、普通/子母币残差、转账 recipient、回滚、无余额/allowance 残留；
- route/plan 变化不单独使 Simulator 证据失效，真实账户诊断不重复叠加；
- 单 token Lens 与单次 Simulator 调用分别验证 RPC gas cap，不在合约内批量循环。

### 8.4 工程门禁

```bash
pnpm run lint
pnpm run test:unit
pnpm run check
pnpm run check:full
pnpm run report:bundle
pnpm run check:first-screen-runtime
```

还必须完成 Solidity 编译、ABI selector/tuple 对照、静态安全检查、Harness、两个独立 BSC RPC、Control Chrome
桌面/移动和用户逐笔确认的小额真实签名。推荐真实顺序：普通 BNB → 普通 ERC-20 → Exact Output → 子母币 → 内盘。

## 9. 开发前待用户确认

本节用于恢复审查此前为适配 V3/V6 能力而删除、降级或改写的现有项目功能。用户逐项确认前，以当前生产代码和
`docs/project-rules.md` 为功能基线：V7 迁移只替换 BSC 底层报价、plan、Executor 和必要的辅助合约，不得顺带
删除当前缓存、调度、价格、测税、自动滑点、授权、详情、历史或错误处理能力。若 V7 协议客观无法承载某项能力，
必须明确列为覆盖缺口并取得用户批准，不能用“新版不支持”静默缩减功能。

以下已经由用户明确确认的变化不属于待恢复项：未连接钱包仍支持 V7 报价，但只生成 display/route 状态；内盘只做
Exact Input 且沿用平台官方税率；删除子母币额外 1%；FST_SWAP 改为最低执行滑点 10% 且不反馈 UI；保留
UI-only 0.8% 偏移；历史 spender 只供撤销；FourMeme V2 卖出沿用当前固定 TokenManager2 spender，其他当前聚合
授权使用 V7 Executor，所有 Swap target 均为 V7 Executor。cached 失败、其他失败以及 Simulator 三项边界已经移回
Q13～Q17，开发前必须重新确认。

### 9.1 当前项目能力保留清单

| 编号 | 当前项目已有能力 | V7 计划当前缺口或冲突 | 默认保留方案（待用户确认） |
| --- | --- | --- | --- |
| R1 | 普通交易低频 best 寻路、高频固定路线重报价，Route/Rate 进入独立 IndexedDB LRU；输入时先用最近确认 rate 做本地即时预估 | V3/V6 曾因没有固定路线入口删除该能力；V7 已重新提供 best/cached，但第 5.1 节只描述了内存 plan/display cache，没有冻结持久化、容量、hydrate 和降级语义 | 恢复当前 route cache、rate cache、LRU、IndexedDB 不可用时会话内存降级和 display-only 本地即时预估；V7 以 `quoteFacade + protocolVersion + mode + direction + routeHash/plan route` 建新 schema，绝不复用旧 route 作为 V7 executable |
| R2 | best 寻路由币对/方向变化、100ms 金额触发和 30 秒后台任务协调；已有固定路线后按链级活跃周期刷新；Seed 与用户金额有优先级、latest-wins 和 pending 合并 | 当前 V7 计划只写“第一次 best、金额/滑点 cached”，会丢失现有调度、Seed 优先级、30 秒重发现和并发收敛规则 | 保留现有调度行为，只把旧 `quoteRoute*` 映射为 V7 cached；30 秒 best 发现新路线后必须原子替换 cache，但不得覆盖更新的用户金额响应 |
| R3 | 无活动金额时的选择准备/预询价为当前币对预热 route 和 display rate，冷币对首个有效金额允许 leading quote | V3 钱包绑定讨论曾弱化预询价；V7 本身不绑定 payer/recipient，且现在明确要求未连接钱包也报价 | 已连接和未连接都保留 Seed 预热与有效金额报价；未连接结果只能生成 route/display cache，不生成 allowance、FinalQuote 或可提交状态 |
| R4 | Swap quote、Handler 当前价和默认 Gas Price 是独立调度任务；quote 与价格使用独立 direct `eth_call`、`batch:false`，失败互不阻断 | 第 6.3、阶段 4 写成 TokenPriceLens 使用 JSON-RPC Batch，与当前规则冲突 | 保留独立任务和 direct `eth_call`；Lens 即使采用单 token ABI，也由前端受控并发逐项调用，不使用 Multicall3、合约内循环或 JSON-RPC Batch。后续若要把 Lens 设为 BSC V7 特例，必须另行确认并更新项目规则 |
| R5 | 当前 Handler 以约 10 美元 BNB 探针独立调用报价发现路线，再读 V2/V3/Infinity/V4 池状态计算税前零冲击 Token/USD；池读取失败但报价成功时返回 `QUOTE_ESTIMATE` | 当前 TokenPriceLens 被改成只能接收外部 path，失去无用户交易 plan 时独立发现池子和候补估值的能力 | 恢复独立价格发现入口：Lens 对单 token 内部调用一次 V7 best，只用 `mainRoute` 发现池子；正常结果继续来自池 spot，`expectedUserAmountOut` 仅作诊断/候补。可另保留“外部受控 path”快速入口，但不能成为获得市价的唯一入口 |
| R6 | 价格返回科学计数 `mantissa × 10^exponent10`、source/status/deviation；普通币、子母币、四内盘逐项失败隔离，价格失败不阻断交易 | V7 计划保留科学计数和逐项状态，但未冻结与现有 source、quote fallback、错误隔离及刷新 UI 的兼容映射 | 保留现有前端价格结果语义和 UI；新 Lens 地址与静态 ABI 决定 schema，不增加每次调用的版本 RPC。单 token 合约 ABI 可替代旧批量 ABI，但前端聚合结果必须保持同等逐项状态和失败隔离 |
| R7 | 当前 `detectTokenPoolTypes(address[])` 可批量分类；异常项不妨碍其他 token，普通币继续报价 | PoolClassifier 已保留批量函数，但计划未明确前端是否维持一次选择集批量检测、结果顺序及单项异常隔离 | 保留批量分类、输入输出顺序和逐项 diagnostics；任一异常/冲突项仍返回 `STANDARD`，不得使整批或普通报价失败 |
| R8 | 当前 BSC Handler 同时提供买入税、卖出税、转账税，详情继续固定展示“买/卖/转”；V2/V3 可验证路线使用 paired-route，Infinity/V4 使用 independent-route | 当前 Simulator 被缩减成 A→B 残差 + 单币转账税，可能丢失独立买/卖方向税率、详情和现有自动滑点基础值 | 保留“买/卖/转”三项产品能力；A→B residual 作为自动滑点新增证据，不能替代方向税详情。普通/子母币需决定由同一 Simulator 增加 directional tax 入口，还是保留一个独立 Tax Lens；内盘仍只用官方税率 |
| R9 | V2/V3 纯单池连续路线优先使用完整买入路线逆序验证同池卖出；Infinity/V4 不伪造反向 adapterData，改用独立买卖报价 | V7 单 plan 与 cached route 可承载同路线刷新，但当前计划没有保留 paired/independent 两级策略 | 保留按协议分级：可安全反转的 V2/V3 使用 paired-route；V4/Infinity、混合或不可逆 adapterData 使用独立 V7 quote。route/plan 变化只作诊断，不单独使币对证据长期 unavailable |
| R10 | BSC Exact Input 自动滑点在后台以真实连接账户、当前 recipient、固定路线和实际 allowance 上下文执行 `eth_call`，测得账户特有动态扣减；不会读取私密信息或弹签名 | 当前计划主要依赖 Simulator 身份，无法覆盖真实钱包利润税、白名单、余额和 recipient 差异 | 恢复真实账户后台诊断并令其优先级高于通用 Simulator；Simulator 只提供无账户证据时的候选值。V7 不能继续使用旧 `userMinOut=1`，必须使用独立宽诊断 slippage 取得合法 plan，模拟后再按实际残差重报最终 cached plan |
| R11 | 自动滑点快照只存内存，绑定账户/route/recipient/allowance 等完整 identity；到期后台静默重验，短期失败保留 last-known-good，不让 CTA/详情因刷新抖动；`A=0` 或自动滑点超过 80% 时阻断 | V7 计划只留下金额档位、freshness、last-known-good 待确认，没有保留现有 readiness、blocked 和迟到结果规则 | 保留当前 last-known-good、后台刷新、不覆盖新上下文、15 秒失败冷却、80% blocked 和授权后再模拟的产品行为；V7 identity 改为 plan/route/Profile 对应字段，不能沿用旧 calldata hash |
| R12 | 成功账户模拟时，交易详情在税率下方显示“代币交易附加税”；真实账户证据替代而非叠加 Handler/通用 Simulator；手动滑点偏好继续持久化 | 当前计划没有明确保留附加税 UI、自动/手动偏好和去重公式 | 保留现有 UI、tooltip、偏好及 `max(0,账户模拟自动滑点 - 基础模拟税率滑点)` 语义；V7 configured tax/fee 不得再次计入附加税 |
| R13 | 当前普通非批量提交点击快路径只执行最终 `eth_estimateGas`，不额外发送一次最终 `eth_call`；Exact Input 的真实账户模拟在 refresh lane 提前完成 | 第 2、4、7、8 节写成最终完全相同 calldata 必须再模拟，与现行项目规则直接冲突 | 默认保留当前点击快路径：消费已就绪的报价/账户模拟，只做钱包 Provider 优先、公共 RPC fallback 的 `estimateGas` 和 20% 上浮。若用户决定增加最终 `eth_call`，必须作为明确产品变更同步更新项目规则和 EIP-5792 流程 |
| R14 | allowance/余额/钱包能力/Gas Price 提前准备；approve receipt 后由钱包 Provider 优先复查 allowance，再按当前上下文重建 FinalQuote；等待期间 quote 和当前价继续刷新 | V7 计划仅写“授权后 cached 重报”，可能弱化当前 readiness、receipt 收敛、余额门禁和刷新不中断行为 | 保留当前提交状态机、余额不足门禁、精准/无限授权、USDT-like reset、receipt 复查、Gas Price 快照和 post-approval readiness；只替换 spender、required amount 与 V7 FinalQuote 构建器 |
| R15 | 交易详情、协议逐跳 badge、价格/滑点/税率/min/max、错误本地化、交易历史和 receipt 回填均为既有 UI 能力 | V7 计划覆盖基础展示，但单 plan 迁移可能遗漏现有详情来源、附加税、错误 action 和历史兼容字段 | 保留当前 UI 和历史结构的用户可见能力；仅将底层来源映射为 V7 plan/receipt。新 V7 reason/custom error 必须进入统一错误解析，不得退化成通用“交易失败” |
| R16 | 当前普通报价类型层能识别 `CUSTOM_ROUTER(3)`、`ALGEBRA_V3(6)`，错误与路径 UI 也已有兼容 | 当前 BSC V7 明确不支持协议 3/6，可能让目前可交易币对在升级后无路线 | 视为硬覆盖缺口而不是前端可删除功能：切换前统计真实 BSC route 命中率并准备回归币对；若存在生产依赖，必须由 V7 合约补齐或由用户明确接受覆盖缩减。不得把失败自动送回旧系统 |

### 9.2 本次本地验证形成的约束

1. `slippageBps=0/100/3000/9999` 时三个复杂样本的 `expectedUserAmountOut` 均保持不变；只有
   `userAmountOutMin` 按滑点变化，不存在隐藏 30% 折扣。显示继续使用 expected，保护继续使用最终 plan min。
2. KELL、Marvin 在 Simulator 合约身份下的实际到账均比 expected 低约 3%；使用 1% plan 会以
   `InsufficientOutput()` 失败，30% 仅作为本次诊断探针才成功。说明未知动态税不能直接使用用户低滑点 plan
   进行测量，必须先有独立且有上限的诊断滑点，再重报最终 plan；诊断值不得反馈 UI 或直接提交。
3. 单次合约内 V7 best 报价约 `9.31M～15.32M gas`，报价加一次实际 swap 的成功样本约
   `12.86M～15.86M gas`，低于 BSC `55M` 区块上限；因此单 token Lens/Simulator 内部报价技术上可行。
4. 三/四次合约内连续报价虽在显式 `55M eth_call` 下成功（实测调用上界约 `29.58M/38.44M`），公共 RPC
   的 `eth_estimateGas` 却返回空 revert；辅助合约不得循环批量 best quote，前端必须单项隔离。
5. V7 cached 报价约 `0.16M～0.34M gas`，中位延迟与当前旧 fixed-route 基本同档；此前为 V3 删除的固定路线
   高频重报、route cache 和本地 display rate 能力应恢复，而不是继续按 V3 的“每次数量变化完整 best”实现。

### 9.3 需要用户逐项确认的最终选择

| 编号 | 待确认事项 | 默认建议（以当前项目功能不退化为准） | 影响 |
| --- | --- | --- | --- |
| Q1 | 三个生产辅助合约的职责是否仍为 Classifier、PriceLens、TaxSimulator | 保持三个；方向税与 A→B residual 都归 TaxSimulator 的不同入口，不新增 `TaxProbeReceiverV1` | 合约数量、ABI、Profile |
| Q2 | TokenPriceLens 使用内部 V7 寻路、外部 path，还是双入口 | 使用双入口：内部单 token V7 best 恢复 Handler 独立价格；外部受控混合 path 作为复用/快速入口。两者统一池 spot reader 和科学计数结果 | ABI、Gas、无交易 plan 时的价格可用性 |
| Q3 | 市价算法是否增加 TWAP、多池中位数或最低流动性门禁 | 首版保持当前“报价发现 route + 零冲击 pool spot + quote estimate 候补”；不顺带新增 TWAP 或多池算法 | 价格语义与复杂度 |
| Q4 | PriceLens 单 token 结果如何并发获取 | 保留 direct `eth_call`、`batch:false` 和前端受控并发；不使用 JSON-RPC Batch/Multicall/合约内循环 | RPC 数量、错误隔离、项目规则 |
| Q5 | TaxSimulator 的 V7 plan 在合约内生成还是由前端传入 | 默认合约内单次生成：V7 不绑定 payer/recipient，已通过 state override 和 Gas 验证；外部 plan 可作为后续优化，但不得弱化合约内身份、token、数量和 hash 校验 | Simulator ABI、RPC 复用、信任边界 |
| Q6 | 未知动态税的诊断滑点和最终自动滑点如何确定 | 保留当前 `残差 + 100 BPS 市场缓冲`、last-known-good 和 `>80%` 阻断；另冻结一个只用于后台探针的诊断上限。30% 只是已验证样本值，不在确认前写成生产默认 | KELL/Marvin 等高于用户滑点时能否测出税 |
| Q7 | 是否恢复买/卖/转三项税率和 paired/independent route | 默认全部恢复；A→B residual 仅服务当前交易自动滑点，不能替代详情中的方向税 | TaxSimulator ABI、详情、缓存证据 |
| Q8 | 最终提交是否增加同 calldata `eth_call` | 默认不增加，保持当前后台账户诊断 + 点击时 `estimateGas`；若确认增加，再同步修改第 2/4/7/8 节和 `project-rules.md` | 点击延迟、RPC 次数、EIP-5792 |
| Q9 | V7 不支持 `CUSTOM_ROUTER/ALGEBRA_V3` 时是否允许覆盖缩减 | 默认不接受静默缩减；先统计和回归，存在真实依赖则要求合约补齐，或由用户按具体币对批准缺口 | 普通币交易覆盖率、上线门禁 |
| Q10 | 内盘毕业后何时归 `STANDARD` | 默认沿用 PoolClassifier 实时状态：已可靠毕业立即归普通币；调用异常仍归普通币并由 V7 报价兜底，不等待 Token List | 模式切换 |
| Q11 | fee 详情和历史是否记录 settlement-to-settlement 免收费原因 | 默认保留现有详情布局并增加实际 fee 字段映射；免收费原因只在有可靠 plan 证据时记录 | UI 与统计 |
| Q12 | EIP-5792 approve+swap 如何与 V7 报价/账户模拟配合 | 保留用户 Gas Saving 偏好，但 BSC 当前需先完成 allowance 后重报及账户模拟；在能证明同批依赖模拟可靠前不把 V7 approve+swap 强制合并 | 批量钱包流程 |
| Q13 | V7 cached quote 失败时，哪些 reason 保留路线、哪些清路线并完整重找，以及完整重找失败后如何处理 | 以当前项目为基线：transport/RPC 异常保留 Route 并在同次请求内切换 endpoint；只有确认的确定性路线失效才清 Route 并同模式重找。V7 reason 到上述类别的最终映射需开发前逐项确认 | 缓存生命周期、RPC failover、报价调度、错误 UI |
| Q14 | best/child/internal 报价、模拟、授权、预执行或交易失败时，是否以及在哪些边界允许旧系统或平台官方回退 | 逐模式复核当前行为后冻结；当前普通交易不自动切旧执行系统，当前内盘仅“实际募集币/既有官方 Native 同币对”的 no-route、unsupported 或临时 transport 错误允许窄范围官方直连，common-token 内盘失败不回退。是否原样保留必须由用户开发前确认 | 执行流、错误动作、回滚 Profile、内盘覆盖率 |
| Q15 | `UnifiedTaxSimulatorV1` 的生产范围：A→B residual、买/卖方向税、单币转账税分别保留哪些，是否继续排除内盘 | 默认保持当前买/卖/转详情能力，并把 A→B residual 作为自动滑点新增证据；内盘继续只消费平台官方税率。最终函数拆分与启用范围开发前确认 | Simulator ABI、详情、自动滑点、证据 schema |
| Q16 | Simulator 路径来源、paired/independent 策略、是否使用 route/plan 指纹，以及是否在合约内询价 | 默认不以 routeHash/planHash 作为长期证据可用性的硬指纹；V2/V3 可逆路径沿用 paired-route，V4/Infinity/混合路径独立报价。plan 在合约内还是由前端传入继续按 Q5 一并确认 | Gas、缓存命中率、热门币路径变化、信任边界 |
| Q17 | 单币转账税的 recipient 取当前连接钱包还是专用探针地址，切换账户如何使证据失效 | 默认使用当前连接钱包并绑定证据 identity，切换账户立即失效；仅作为候选，开发前重新确认 | Simulator ABI、隐私边界、缓存 identity、账户差异 |

用户确认本节后，必须把结论前移并改写第 2、4～8 节对应执行规则，删除被结论取代的矛盾文字；第 9 节只保留
仍未确认事项，不能让开发者在两套规则中自行选择。

## 10. 切换、观察与回滚

生产切换必须原子更新 BSC Profile：V7 QuoteFacade、Executor、spender、ABI、错误、缓存 schema、catalog revision、
内盘配置和三个辅助合约。不能只换地址，也不能先改共享常用代币影响其他链。

旧 V6 保留为人工回滚的上一完整 Profile 和历史 allowance 撤销目标；是否存在任何逐笔运行时 fallback 以及平台
官方窄回退边界，按 Q14 开发前确认。无论 Q14 结论为何，回滚时都必须恢复上一版完整 Profile，清除全部 V7
plan/display/证据缓存、pending FinalQuote 和授权决策；不得把 V7 plan 交给 V6，也不得自动迁移或撤销用户
allowance。

发布后观察 quote reason、RPC transport、best/cached 比例、cached stale 原因、estimateGas/receipt 失败、单 plan
重报价失败、授权失败，以及普通币/子母币/四内盘分来源成功率。日志不得记录私钥、RPC 密钥或敏感钱包数据。
