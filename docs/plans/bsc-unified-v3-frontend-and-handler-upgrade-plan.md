# BSC Unified V3 前端与辅助合约升级执行计划

更新时间：2026-08-23

状态：讨论与契约冻结阶段。本文只保留会影响开发、联调、验收和发布的内容；历史论证、探针明细和参考包
说明不作为执行步骤。

规则优先级：用户当前确认 > 当前项目规则与实现 > 本计划 > `docs/tmp/` 参考资料。`docs/tmp/` 只帮助理解
ABI、部署和示例，不是开发要求或发布门禁。

## 1. 目标、范围与非目标

### 1.1 本轮目标

首轮只升级 BSC Mainnet（Chain ID `56`），由同一套 Unified V3 报价与 Executor 接管：

1. 普通币交易；
2. 子母币交易；
3. FourMeme、OpenFour、Flap、Cheese 内盘。

BSC 验证稳定后，其他 EVM 链分别建立升级计划，不在本轮同步修改。

### 1.2 本轮交付

- BSC 专属 Unified V3 Profile、ABI、类型和错误映射；
- 普通币、子母币、四内盘的统一报价、授权、预执行和提交链路；
- 新辅助合约：`PoolClassifierV1`、`TokenPriceLensV1`、`UnifiedV3TaxSimulatorV1`；
- 对应前端适配、单元测试、合约 Harness、双 RPC 验证和发布门禁；
- 历史 spender 的仅撤销展示。

### 1.3 明确不做

- 不修改其他链现有旧交易体系、Handler、ABI 或缓存；
- 不合并或重写现有三个 UI SwapMode；
- 不引入旧 V1、旧子母币 Router 或平台官方交易失败回退；
- 不把 `docs/tmp/` 的目录、manifest、示例或测试直接集成为生产依赖；
- 不在 Simulator 内发现、选择或写死交易路由；
- 不让 Simulator 处理四内盘税率；
- Simulator 的询价放在合约内还是合约外暂不冻结，本轮计划不以任一方案作为开发前提；
- 不在本阶段签名、部署或广播链上交易。

## 2. 已冻结的业务规则

| 主题 | 执行规则 |
| --- | --- |
| 未连接钱包 | 不进行 BSC V3 询价，不使用零地址或占位地址，不展示旧缓存报价；到账区域提示连接钱包 |
| 普通币交易 | Exact Input 使用 V2 request/bundle；Exact Output 直接使用 V3 Exact Output |
| 子母币交易 | 由 WithChildHints 接管；不再调用旧 V2 Routing Handler，不再直接提交 Router calldata |
| 四内盘 | 只走 Unified V3 explicit Exact Input；禁止 Exact Output，下方到账输入框不可编辑 |
| 内盘税率 | 沿用项目现有的平台官方税率数据；不调用 Simulator。复用税率不等于允许官方交易 fallback |
| 失败处理 | 报价、模拟、授权、预执行或交易失败均直接展示错误，不跨系统回退 |
| PoolClassifier | 任一关键检测异常、未知或冲突时，业务分类返回 `STANDARD`（普通币）；诊断信息可保留 |
| `expectedUserAmountOut` | 相对账户实际动态税属于税前预估，但已含 V6 配置方向税和 Unified V3 当前 0.8% fee；不含用户 slippage |
| Exact Input 展示 | 下方预估到账以首选 plan 的 `expectedUserAmountOut` 为原始值并保留当前 UI-only 0.8% 偏移；通常最少到账使用 bundle minimum，FST 隐藏滑点下限按第 5.5 节隔离展示值与执行值 |
| Exact Output | 直接使用 V3 Exact Output；最多支付使用 bundle maximum，不转成 Exact Input |
| 30% 问题 | 合约不存在隐藏 30% 容差；只有传入 `slippageBps=3000` 才会形成 70% 下限 |
| 代币快捷分组 | 选择代币弹层把现有“常用代币”改为快捷区默认 Tab，并在其右侧增加“热门代币”Tab；下方“全部代币/自定义/币对”分区保持原职责 |
| 单侧代币限制 | BSC Unified 用户选择的交易对任意一侧至少命中常用代币、热门代币或子母币配置；按 `chainId + normalized address` 判断，不按用户从哪个 Tab 选择判断 |
| FIST 分类 | BSC Unified 的 FIST 从常用代币移入热门代币；只调整新 BSC Unified token catalog，不修改其他 EVM 链配置 |
| 预估输入框 0.8% | 保留当前非常用币报价的 UI-only 千分之八展示偏移及现有取整方向；不得写入原始报价、bundle 保护值或 calldata |
| 子母币 1% | 删除旧子母币交易额外 100 BPS 执行上浮；不迁移到 Unified V3 |
| FST_SWAP 最小滑点 | 若 V6 bundle 任一可执行 plan route 含 `venueKey == id("FST_SWAP")`，执行询价的 `slippageBps=max(用户界面滑点, 1000)`；这是 10% 下限而非再加 10%，且不反馈到 UI 滑点、预估数量或详情展示 |
| 默认 spender | V6 Executor；旧 allowance 不继承，新旧 spender 不混用 |
| FourMeme 卖出 | 仅向实际 Manager 精确授权本次数量；交易 target 仍为 V6 Executor |
| 历史 spender | 继续展示，只允许用户主动撤销，不用于新授权或新交易 |
| Simulator 范围 | 只处理普通币/子母币 Exact Input 的 A→B 币对方向残差，以及独立的单币转账税 |
| Simulator 路径 | 必须使用 Simulator 身份的独立 live bundle；不复用用户 bundle，不做用户路径指纹匹配；询价位于合约内还是合约外另行讨论 |
| 单币转账税 recipient | 固定使用当前连接钱包，并进入请求与证据 identity；切换钱包立即失效 |
| 最终预执行 | 最新钱包身份重报后，对完全相同的 `from/to/data/value` 先 `eth_call`，成功后再估算 Gas |
| 回滚 | 只允许人工原子回滚整个 BSC Profile，不允许逐笔运行时回退 |

## 3. 已确认的 V6 接口基线

### 3.1 BSC 合约身份

以下地址均为用户提供，并已在本计划前序验证中通过 EIP-55、双 RPC 非空 runtime 和基本配置检查。生产接入
前必须重新核对完整地址、runtime/codehash、代理槽、暂停状态、Registry 授权和配置身份；任何一项变化都要
重新验收。

| 角色 | BSC 地址 |
| --- | --- |
| QuoteFacade | `0x2165A297b7b9b3Be8ACC003A2117FdB3a3D670D1` |
| Executor / approve spender | `0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4` |

### 3.2 部署钱包与密钥边界

后续 `ca/unified-v3/<chain>/` 辅助合约统一使用该目录 `.env` 中的 `PRIVATE_KEY` 对应钱包部署。执行规则固定为：

- 禁止通过编辑器、终端、脚本或日志主动读取、回显、复制、检查或记录 `.env` 内容；只能由经过审查的部署进程
  在内存中使用；
- 部署脚本不得打印私钥、助记词、原始签名材料或包含密钥的异常对象；`.env*` 继续由根 `.gitignore` 排除；
- 统一部署钱包只确定签名身份，不构成自动部署授权。每次部署、充值或其他签名交易仍须先生成不含密钥的预览，
  再取得用户针对当次操作的明确确认；
- 本地只读验证、编译和 state override 不加载该 `.env`；本计划整理过程也不读取其中任何内容。

### 3.3 报价与交易入口

| 模式 | 报价入口 | 交易入口 |
| --- | --- | --- |
| 普通币 Exact Input | `quoteBestExactInputV2` | `swapExactInputWithBundle` |
| 普通币 Exact Output | `quoteBestExactOutputV3` | `swapExactOutputWithBundle` |
| 子母币 Exact Input | `quoteBestExactInputV2WithChildHints` | `swapExactInputWithBundle` |
| 子母币 Exact Output | `quoteBestExactOutputV3WithChildHints` | `swapExactOutputWithBundle` |
| 内盘 Exact Input | `quoteExplicitExactInputV2` | `swapExactInputWithBundle` |
| 内盘 Exact Output | 禁止 | 禁止 |

报价方法虽为 `nonpayable`，前端只通过 `eth_call` 调用，不发送报价交易。

标准 bundle 有效窗为 120 blocks、deadline 通常为报价时间加 180 秒，协议最大 block span 为 160。
`attemptGasLimit=8000000` 是 Executor 对单个 plan 的内部尝试上限，不是钱包交易 `gasLimit`；钱包 Gas 仍由
最终完全相同交易的 `eth_estimateGas` 和项目 20% 上浮规则确定。

## 4. 目标架构与主执行流

### 4.1 Unified V3 独立目录与链级隔离

新体系不能继续放在旧 `routefi` 或旧子母币目录下。首版建立以下独立根目录：

```text
src/ecosystems/evm/domains/unified-v3/
  core/                 # ABI、类型、request/bundle、校验、错误、FinalQuote
  chains/
    bsc/                # BSC Profile、内盘 explicit route、子母币 hints、链级门禁

ca/unified-v3/
  bsc/                  # 三个生产辅助合约及 Harness
```

后续迁移其他 EVM 链时，只在 `chains/<chain>/` 和 `ca/unified-v3/<chain>/` 增加链级实现，公共协议能力进入
`core/`。直到当前全部 EVM 链迁移完成并经过独立发布验收，才另行评估删除旧 `domains/routefi/`、旧
Handler、旧 V2 Routing Handler 和旧缓存；BSC 首次切换不得提前删除或改写这些旧目录。

新执行提供方使用 `evm-unified-v3`，BSC 通过链级 Profile 启用。旧 `routefi`、`evm-v2-child` 等字符串只允许
保留在旧代码、旧缓存迁移和历史记录中；新目录的业务命名统一为：

| 业务中文名 | 新代码标识 | 说明 |
| --- | --- | --- |
| 普通币交易 | `standard` / `STANDARD` | 既不是旧合约名，也不表示已经找到可执行路由 |
| 子母币交易 | `parent-child` / `PARENT_CHILD` | ABI 固有字段 `childHints` 和方法名 WithChildHints 保持原样 |
| 内盘交易 | `internal` / 具体平台 kind | FourMeme/OpenFour/Flap/Cheese |

其他链继续使用当前实现，不能全局替换共用 V1 类型、ABI 或 Profile。新目录可以复用钱包、RPC、Token、
allowance 等协议无关基础设施，但不得从旧交易目录复用可执行 route、ABI、缓存或提交构造器。

BSC Profile 必须原子包含：

- QuoteFacade、Executor、approval spender；
- quote/executor/error ABI 与前端适配器身份；
- routing/config/cache identity 和 `attemptGasLimit`；
- 普通币、子母币、explicit internal、Exact Output 能力开关；
- 三个辅助合约地址、ABI、前端适配器身份和 runtime/codehash；
- 内盘 venue/Adapter 和必要的平台依赖身份；
- BSC Unified 独立的常用代币、热门代币、子母币配置及各自 revision；
- 新交易 spender 与历史仅撤销 spender 列表。

### 4.2 唯一执行流

1. **加载 Profile：** 原子校验地址、runtime、ABI、配置和能力；失败时禁用 BSC V3，不能局部混用新旧配置。
2. **钱包门禁：** 未连接不询价；连接后 `payer=当前钱包`、默认 `recipient=payer`。账户、网络或 recipient
   改变时清空 request、bundle 和 FinalQuote。
3. **确定模式：** 子母币元数据优先；否则调用 PoolClassifier；异常、冲突和未知统一进入 `STANDARD` 普通币。
4. **选择报价入口：** 普通币 best、子母币 WithChildHints、内盘 explicit Exact Input。
5. **校验 bundle：** 校验 request 身份、plans、hash、route 连续性、配置身份、区块窗、deadline 和保护值。
6. **映射展示：** Exact Input 显示 expected/minimum；Exact Output 显示 requested/required/maximum。
7. **可选税务保护：** 内盘直接使用官方税率；普通币/子母币 Exact Input 可使用 Simulator 币对方向证据。
8. **检查授权：** 默认向 V6 Executor；FourMeme 受限卖出按实际 Manager 精确授权。
9. **授权后重报：** 授权 receipt 后废弃旧 bundle，从第 4 步重新报价。
10. **生成 FinalQuote：** 唯一 target、calldata、value、allowance 和 executable identity。
11. **最终预执行：** 完全相同的 `from/to/data/value` 先 `eth_call`，成功后 `eth_estimateGas` 并按项目规则上浮。
12. **用户签名：** 只提交最终校验通过的交易；receipt 后复查状态、allowance 和历史。

任一步失败即停止，并展示 Quote reason、custom error、RPC、钱包或网络错误；不切换旧系统。

## 5. 前端实现规则

### 5.1 Request 与 bundle 生命周期

Request 身份至少包含：

```text
chainId / protocolVersion / quoteFacade / executor / quoteMethod
tokenIn / tokenOut / quoteSide / userAmount
payer / recipient / userSlippageBps / executionSlippageBps
commonTokenRevision / hotTokenRevision / parentChildConfigRevision / parentChildHintsHash
internalCapabilityRevision
configVersion / abiVersion
```

Executable identity 在此基础上增加：

```text
approvalSpender / fourMemeManagerVersion
bundleHash / validAfterBlock / validUntilBlock / deadline
```

以下变化必须废弃旧 bundle：链、账户、recipient、token、方向、主动输入金额、UI 滑点、执行滑点、Profile、
ABI、config、常用/热门/子母币配置 revision、子母币 hints、内盘能力、spender/Manager、区块窗或 deadline。

完整 request、bundle、calldata、Gas 和授权决策只保存在页面内存，不写入 localStorage/IndexedDB。旧 BSC
旧 RouteFi route、旧子母币 path 和旧内盘 route 缓存不能生成 V3 executable。

### 5.2 Bundle 校验

`ok=true` 后仍必须校验：

- request 与当前 payer、recipient、`executionSlippageBps` 完全一致；当前 UI 滑点与
  `userSlippageBps` 一致，且二者符合第 5.5 节 FST 滑点决策；
- plans 非空且不超过 3 个，不改变合约返回顺序；
- bundle/plan/route hash 非零且结构合法；
- route 端点、逐腿连续性和 hop 上限合法；
- `validAfterBlock <= currentBlock <= validUntilBlock` 且 deadline 未过期；
- Exact Input minimum 非零；Exact Output requested amount 和 maximum 合法；
- 子母币 hints 或内盘 capability 与本次 identity 一致；
- Exact Input/Output config hash 与 routing version 匹配当前 Profile。

剩余不足 3 blocks 或 15 秒时提前重报。晚到响应执行 latest-wins 校验，不得覆盖新状态。

### 5.3 代币选择、热门代币与交易对门禁

#### 选择代币弹层

- 将当前弹层顶部直接铺开的“常用代币”快捷列表改为 Tab 区，默认选中“常用代币”，其右侧新增“热门代币”；
- 两个快捷 Tab 复用现有“全部代币/自定义”Tab 的交互、ARIA 语义、键盘焦点、激活态和测试模式，但它们与
  下方“全部代币/自定义/币对”列表筛选是两个独立 Tab 组，不能把原有分区删掉或混为同一状态；
- “常用代币”只展示 BSC Unified common catalog，“热门代币”只展示下表 hot catalog；切换只改变顶部快捷
  token 列表，不改变搜索词、当前输入/输出侧或下方列表的筛选状态；
- 热门代币在 BSC Unified 选择弹层中（含热门快捷项和下方列表）首版强制显示现有默认头像 fallback，不解析
  地址/symbol 命中的专属资产；BSC FIST 虽已有旧资产 manifest，在该弹层内也必须显示默认头像，且不得为了本次
  需求删除其旧资产影响其他界面。实现时传入明确的 default-avatar 策略，后续收到图片后再更新热门币资产配置，
  不改变地址、分类或交易规则；
- 地址匹配统一使用 `chainId=56 + normalized address`；展示 symbol 不能作为身份、去重或门禁依据。

#### BSC Unified 热门代币清单

下表地址和名称由用户提供；2026-08-23 已对全部地址完成 EIP-55 校验，并通过两个独立 BSC RPC 核对
`chainId=56`、非空 runtime、ERC-20 `symbol/decimals` 和相同 runtime hash。它们仍属于 BSC Profile 配置，
上线前按第 3.1 节重新核验。`XAUt`、`UUSD` 为 implementation-slot 代理，`SPCXB`、`SPYB`、`SKHYB`、
`QQQB`、`NVDAB`、`AAPLB`、`TSLAB`、`MSFTB`、`HOODB`、`BABAB`、`GMEB` 为 beacon 代理；部署实现或
beacon 变化必须提升 `hotTokenRevision`、清缓存并重新验收。

| 顺序 | Symbol | BSC 地址 | Decimals | 首版头像 |
| ---: | --- | --- | ---: | --- |
| 1 | 1Piece | `0xF263cC32caED261A819713f3Dcc494A96c3e5111` | 18 | 默认头像 |
| 2 | FIST | `0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A` | 6 | 默认头像 |
| 3 | SPCXB | `0xbe9D156892E55e7154BcD3cB0FEA677F9D3103E1` | 18 | 默认头像 |
| 4 | SPYB | `0x7138b48df7D98D7e3cc221BfE7192D0a178182D8` | 18 | 默认头像 |
| 5 | SKHYB | `0xCA750eF65f295BBECd685Abf54e82CAf297BDB61` | 18 | 默认头像 |
| 6 | XAUt | `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` | 6 | 默认头像 |
| 7 | QQQB | `0x205812CdBed920aFf76C6580abD681a46D11efc7` | 18 | 默认头像 |
| 8 | NVDAB | `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436` | 18 | 默认头像 |
| 9 | AAPLB | `0x431a3BEE82E2ca41e49895CbECE5bB0F76A89b7A` | 18 | 默认头像 |
| 10 | TSLAB | `0x5b1910eAaD6450E50f816082Aa078C41F10C292f` | 18 | 默认头像 |
| 11 | UUSD | `0x61a10E8556BEd032eA176330e7F17D6a12a10000` | 18 | 默认头像 |
| 12 | MSFTB | `0x80106cb3EAD06659A5ad19DF39D9b4733863B9b0` | 18 | 默认头像 |
| 13 | HOODB | `0xA394dCEa3fd3847fD793afBFd163E2e3858B7c65` | 18 | 默认头像 |
| 14 | BABAB | `0x4eF9d3062c7F6ebA4AAE4990c5036598C6eff4ec` | 18 | 默认头像 |
| 15 | GMEB | `0x46cEeFDa28Dd7207059ed19B0acdc026955bb15C` | 18 | 默认头像 |
| 16 | BTCB | `0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c` | 18 | 默认头像 |

FIST 必须从 BSC Unified common catalog 删除，并只保留在 hot catalog，禁止同地址同时命中两个分组。旧 BSC
体系及其他 EVM 链继续使用各自现有 token 配置，迁移切换前不得直接修改共享 common token 数据导致旁路行为变化。

#### 交易对单侧门禁

BSC Unified 用户选择的交易对必须满足：

```text
isAllowedPair(tokenIn, tokenOut) =
  isAllowedAnchor(tokenIn) || isAllowedAnchor(tokenOut)

isAllowedAnchor(token) =
  isBscUnifiedCommon(token)
  || isBscUnifiedHot(token)
  || hasBscParentChildConfig(token)
```

- “子母币配置”指当前 BSC Token List 中可通过完整 schema 校验的配置，不要求用户恰好从“币对”Tab 选择；
- 自定义导入或“全部代币”中选中的 token 不能仅凭来源绕过门禁；如果另一侧命中允许集合，则仍允许组成交易对；
- 门禁在选币、翻转、URL/历史恢复和提交前统一执行；配置 revision 变化后立即重验，并使旧 bundle 失效；
- 内盘 explicit route 内部经过的中间 token 不属于用户选择的交易对单侧；但 UI 中最终确定的 tokenIn/tokenOut
  仍必须通过同一门禁，不设内盘绕过项；
- 热门不等于常用。现有 0.8% UI-only 偏移仍按“是否常用”的原口径判断，因此 FIST 及其他热门币不会因为进入
  hot catalog 自动获得 common 豁免。

### 5.4 三类交易

#### 普通币交易

- Exact Input、Exact Output 均使用完整 best bundle 生命周期；
- 删除 BSC 的“低频发现 route + 高频固定 route”执行方式；
- 开发期可以只读对比 V1，生产不得竞价或混用。

#### 子母币交易

- 子母币仍由 Token List `v2Routing` 元数据判定，不由 PoolClassifier 识别；
- 前端将 router/baseTokens 投影为 1～2 个 hints；每个 1～8 个 baseTokens，双侧组合不超过 8；
- 空 hints 改走普通入口；最多 4 pool hops、3 plans；
- 删除旧 V2 Routing Handler、Router spender、path cache、Router calldata 和额外 100 BPS。

#### FourMeme/OpenFour/Flap/Cheese

- 只允许 Exact Input，到账输入框不可编辑，翻转方向后仍保持 Exact Input；
- 活动状态、实际募集币、税率和平台详情继续来自现有平台逻辑；
- route 必须只有一个内盘 leg，买入放末尾、卖出放首位，总 pool hops 不超过 4；
- 普通段从当前 V6 best quote 的首选 route 取得，再与内盘 leg 合成并计算规范 `routeHash`；
- `routeHash` 按逐腿 `abi.encode` 规范折叠，包含 adapterData hash 和全部零字段，禁止 packed/JSON hash；
- 外部 request 用零地址表示 BNB，route 边界使用 WBNB；不增加 Native bridge leg；
- QuoteFacade 返回的 bundle 是唯一执行事实，不能直接提交输入的 explicit route；
- 内盘失败不调用平台官方交易。

内盘固定数据：

| 平台 | venueKey | adapterData |
| --- | --- | --- |
| FourMeme | `0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8` | `0x` |
| OpenFour | `0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b` | `abi.encode(options, proof)`；空 proof 也必须规范编码 |
| Flap | `0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a` | `0x` |
| Cheese | `0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77` | `0x` |

四类内盘共同 `protocolType=7`、`fee=0`、`poolHops=1`，Adapter 为
`0x720C2f2bB38844081B08DCFBCE70DBB3DC777323`，`pool` 必须是发行币合约。BSC WBNB 为
`0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`。这些地址在生产 Profile 固化前仍须按第 3.1 节重新验证。

### 5.5 展示、授权与提交

| 场景 | 展示/保护 | allowance | transaction value |
| --- | --- | --- | --- |
| Exact Input | `plans[0].expectedUserAmountOut` / `bundle.minimumUserAmountOut` | ERC-20：`request.amountIn` | BNB：`request.amountIn`；ERC-20：0 |
| Exact Output | `request.amountOut` / `plans[0].requiredAmountIn` / `bundle.maximumAmountIn` | ERC-20：`bundle.maximumAmountIn` | BNB：`bundle.maximumAmountIn`；ERC-20：0 |

#### 预估数量输入框的 0.8% UI-only 偏移

沿用当前 `ROUTEFI_DISPLAY_OFFSET_BPS=80` 的产品行为，但在新目录改用中性命名，不能继续以旧合约名表达业务：

- 仅作用于被动侧预估输入框和当前既有适用范围；Exact Input 接收侧为
  `ceil(rawExpected × 10080 / 10000)`，Exact Output 支付侧为
  `floor(rawRequired × 9920 / 10000)`，保留项目当前 compensated Exact Output 的跳过条件；
- `rawExpected/rawRequired`、交易详情、minimum/maximum、allowance、bundle 校验和 calldata 一律使用未偏移整数；
- 该 0.8% 不是 slippage、税或手续费，不得写入 QuoteFacade 请求，也不得与 Simulator 结果相加；
- FIST 移出 common 后按热门币处理；热门身份本身不豁免现有“非常用币”0.8% 展示偏移。

#### 子母币与 FST_SWAP 执行滑点

- 删除旧子母币 `displayedSlippageBps + 100`；Unified V3 子母币在无 FST route 时
  `executionSlippageBps=userSlippageBps`；
- 若报价 bundle 的任一可执行 plan `mainRoute` 含 `venueKey == id("FST_SWAP")`，则
  `executionSlippageBps=max(userSlippageBps, 1000)`。例如 UI 为 1% 时执行使用 10%，UI 为 12% 时仍使用 12%；
  禁止实现成 `userSlippageBps + 1000`；
- V6 request 将 `slippageBps` 纳入 bundle 身份，不能在本地改写 minimum 或直接复用旧 bundle。若 UI 滑点低于
  10%，先按 UI 值报价识别全部 plans；命中 FST 后废弃其执行资格，并以 1000 BPS 重新报价、重新校验，最终只
  提交第二个 bundle；
- V6 一个 request 只有一个 `slippageBps`，所以任一 plan 命中 FST 时，10% 下限会作用于该次重报的整个 bundle，
  不能只修改某一个 plan。该 ABI 边界必须进入多 plan 验收；
- FST 下限不得回写滑点设置、被动输入框或交易详情。用户可见的“预估接收”仍基于 raw expected 并仅叠加上面的
  UI-only 0.8%；用户可见的“最少接收”使用最终 bundle 各 plan 的最小 raw expected，按
  `floor(minExpected × (10000 - userSlippageBps) / 10000)` 计算并明确是界面值，实际 calldata 使用重报 bundle
  的 `minimumUserAmountOut`。两者在 FST 且 UI 滑点低于 10% 时有意不同；
- `FinalQuote` 必须同时保存 `userSlippageBps`、`executionSlippageBps`、`hasFstSwapVenue` 和最终 bundle hash，
  但 UI/日志不得把隐藏执行下限伪装成用户设置。

除上述已确认的 FST 执行下限外，前端不得重复扣 Unified V3 fee、配置税、子母币额外 BPS 或手工 tax gross-up。

FourMeme 受限卖出要求 EOA 兼容路径；Manager 地址和版本必须进入 executable identity。Native 输出 recipient
必须能接收 BNB；Exact Output 多余 BNB 由 Executor 退回 payer，拒收时整笔失败，不改走其他系统。

### 5.6 旧 Route 缓存、预询价与本地性能验证

#### 现有缓存能力的迁移结论

当前项目普通币缓存的核心是“缓存旧 `Route`，金额变化后调用旧 `quoteRouteExactInput/Output` 做固定路线重报价”，
并用最近一次确认的 `amountIn/amountOut` 比例提供仅展示用的本地即时估算。新 QuoteFacade 没有普通币或子母币的
`quoteRoute*` 等价入口，`quoteExplicitExactInputV2` 又只接受符合四内盘规范的 explicit route。因此：

- 现有“缓存 route 后固定路线链上重报价”的执行优化在 Unified V3 中失效，不能原样迁移；
- 旧普通币 route、旧子母币 path 和旧内盘 route 都不能构造新 bundle；旧缓存 key 已包含旧 QuoteEngine 地址，
  新目录还必须使用独立 store/schema，确保不会误读；
- 可以保留“最近确认比例立即填充输入框”的交互，但必须建立新的 display-only rate cache。其基线来自新报价首选
  plan 的确认值，只显示 `estimated` 状态，不生成 minimum、maximum、bundle、calldata 或可提交状态；
- 真正可执行状态仍必须等待当前钱包、recipient、金额和 slippage 的 fresh Unified V3 bundle；
- 四内盘 explicit route 的构造素材可在新目录独立缓存，但每次仍须重新调用 `quoteExplicitExactInputV2`，返回
  bundle 才是执行事实。

#### 2026-08-23 本地速度对比

使用两个项目既有公共 BSC RPC，在固定区块 `117487644`、`117487656` 对 `0.01 BNB → USDT`、`100 BPS`
进行预热后各顺序采样 5 次；全部为本地 `eth_call`，未签名、未广播：

| 调用 | RPC A 中位数 / P95 | RPC B 中位数 / P95 | 返回数据 |
| --- | ---: | ---: | ---: |
| 旧 best quote | 207.2 / 211.2 ms | 175.4 / 217.6 ms | 1,024 bytes |
| 旧 cached fixed-route quote | 174.9 / 178.5 ms | 176.1 / 176.8 ms | 1,024 bytes |
| 新 `quoteBestExactInputV2` | 215.0 / 253.2 ms | 211.5 / 233.7 ms | 5,152 bytes |

该样例中新 best 相对旧 best 的中位数慢约 4%～21%，相对旧 fixed-route 慢约 20%～23%；主要可见差异是新
bundle 返回 3 个 plans，响应体约为旧版 5 倍。`100 BPS` 下 `minimumUserAmountOut` 也精确等于最小 plan
预计值的 99%，未出现 30% 隐藏容差。该数据只反映本机到公共 RPC 的小样本，不是生产 SLA；开发验收还要覆盖
子母币、税币、内盘 explicit、多 plan 失败和慢 RPC。

#### 预询价身份复用结论

当前项目的 `routefi.seedQuote`/selection preparation 是无活动金额时的低优先级预询价，并从结果提取 display
rate；旧 ABI 不绑定 payer/recipient。新 ABI 明确把二者写入 request 和 `bundleHash`。在上述两个固定区块，
将同一 BNB→USDT 请求分别使用当前钱包身份和已部署合约地址作为 payer/recipient 时，route 顺序、
`expectedUserAmountOut` 与 minimum 均一致，但三种 request 的 `bundleHash` 全部不同。这说明：

- 对无账户税的 BNB/USDT，替换身份没有改变该次市场结果；但它仍产生完全不同的可执行 bundle；
- 预询价若替换为 Simulator payer/recipient，只能供同一 Simulator 身份的后续流程使用，不能作为用户交易
  bundle，也不能在提交前把 payer 改回用户；
- 税币、黑白名单、recipient 余额差异或账户行为可能使 route/expected 也变化，不能用 BNB/USDT 的一致结果
  推导所有代币都一致；
- RPC 去重只允许合并“完整 request 身份完全相同”的调用。当前钱包交易与 Simulator 模拟必须保留两份独立
  报价；不能靠替换现有预询价身份把两者压成一次 RPC；
- 新版预询价仍可为当前钱包生成 display-only rate，但必须在已连接钱包后执行，并把 payer、recipient 和新
  QuoteFacade 身份纳入 single-flight/cache key。Simulator 的询价位于合约内还是合约外继续留待专项讨论。

## 6. 辅助合约功能与逻辑核对清单

本节是辅助合约的唯一功能清单。函数名和 tuple 字段属于建议契约，用户确认后才能进入 Solidity 实现。

### 6.1 总体拆分

| 合约 | 生产职责 | 是否持有资产 | 是否参与交易路由选择 |
| --- | --- | --- | --- |
| `PoolClassifierV1` | 判断当前四类内盘；其余返回 `STANDARD` 普通币 | 否 | 否 |
| `TokenPriceLensV1` | 计算普通币、子母币、当前四内盘 Token/USD 展示价格 | 否 | 只读取得价格所需 route，不决定用户交易 route |
| `UnifiedV3TaxSimulatorV1` | 普通币/子母币 Exact Input 币对方向残差和单币转账税模拟 | 只在 `eth_call` 临时接收 `msg.value`，结果整体回滚 | 否 |

### 6.2 `PoolClassifierV1`

#### 建议外部能力

| 编号 | 建议函数 | 功能 |
| --- | --- | --- |
| PC-01 | `classifyTokens(address[] tokens)` | 批量返回每个 token 的 `kind/quoteToken/state/diagnostics` |

建议 `Classification` 至少包含：

```text
kind: STANDARD | FOURMEME | OPENFOUR | FLAP | CHEESE
quoteToken
marketState
diagnostics
```

#### 分类逻辑

1. Native、WBNB 和已知募集/报价币直接返回 `STANDARD`。
2. FourMeme：读取 token owner/平台状态，完整匹配且仍处于内盘活动期才返回 `FOURMEME`。
3. Flap：读取 token owner/平台状态，完整匹配且活动才返回 `FLAP`。
4. Cheese：校验 configurator/PoolManager、token 对应 pool、pool token 和活动状态，完整一致才返回 `CHEESE`。
5. OpenFour：校验平台 token 记录、quote asset、exists 和 phase，仍在内盘阶段才返回 `OPENFOUR`。
6. 恰好一个平台可靠命中时返回该内盘类型；零命中、多个命中、调用 revert、短返回、异常字段或结果冲突
   全部返回 `STANDARD`。
7. `diagnostics` 可标记 `CALL_FAILED`、`MALFORMED_RETURN`、`CONFLICT`、`INACTIVE` 和命中来源，但不能改变
   第 6 条业务结果。

#### 明确不负责

- 不识别子母币；子母币由前端 Token List 优先判断；
- 不证明普通币有流动性；Unified V3 普通币报价才是最终判断；
- 不报价、不算价格、不测税、不生成 route、不持有或授权代币；
- 不返回会阻断普通询价的 `UNAVAILABLE/AMBIGUOUS` 业务类型。

#### 先行本地验证结果

项目已有可复用内盘样例，无需用户补充：FourMeme、OpenFour、Flap 各 1 个回归样例，Cheese 4 个活动样例、
2 个已发射样例，以及 USDT 普通币对照样例。2026-08-23 使用现有 candidate runtime、state override 和两个
BSC RPC 分别在区块 `117481818`、`117481865` 完成只读验证：

- FourMeme/OpenFour/Flap 分别返回旧枚举 1/2/3；新契约对应映射为具体内盘 kind；
- 4 个活动 Cheese 均返回旧枚举 4；2 个已发射 Cheese 均回到旧枚举 0，新契约对应 `STANDARD`；
- USDT 对照返回旧枚举 0，新契约对应 `STANDARD`；
- 20 项 Cheese 批量检测通过；全部调用未签名、未广播。

该结果已经验证真实样例的正向识别、毕业后普通币归类和批量边界。`CALL_FAILED`、短返回、恶意返回及多平台
冲突尚不能由现有生产样例自然制造，必须在 `PoolClassifierV1` ABI 冻结后用 mock/Harness 补齐，不能把本次
样例通过解释为异常分支也已完成验证。

### 6.3 `TokenPriceLensV1`

#### 建议外部能力

| 编号 | 建议函数 | 功能 |
| --- | --- | --- |
| TP-01 | `getTokenPriceV2(PriceRequest request)` | 单 token 返回科学计数 Token/USD 价格和逐项状态 |

建议 `PriceRequest` 至少包含：

```text
kind / token / quoteFacade / childHints(仅子母币使用，字段名服从已部署 ABI)
```

建议结果字段保持现有前端语义：

```text
status / source / priceUsdMantissa / priceUsdExponent10 / quoteSpotDeviationBps / diagnostics
priceUsd = priceUsdMantissa × 10 ^ priceUsdExponent10
```

#### 普通币价格逻辑

1. 前端传入当前 Profile 的 QuoteFacade；Lens 校验非零地址和非空 runtime。
2. Lens 使用自身地址作为非零 payer/recipient，对单个 token 调用 V6 best Exact Input 报价。
3. 从首选可执行 plan 的 `mainRoute` 读取 V2/V3/Infinity/Uniswap V4 池状态并计算零冲击 spot。
4. 多腿 route 按方向和 decimals 连乘 spot，再与 BNB/USD 或募集币/USD 锚点组合为 Token/USD。
5. `expectedUserAmountOut` 只用于报价完整性诊断，不能直接当市价，因为它包含金额冲击、fee 和配置税。
6. QuoteFacade 为 `nonpayable`，Lens 内部使用普通 `CALL`；前端对 Lens 仍只使用 `eth_call`。

#### 子母币价格逻辑

1. 子母币由前端传入已校验 hints；Lens 不读取 Token List，也不自行发现子母币。
2. 使用 WithChildHints 取得单 token route，随后复用普通 route spot reader。
3. hints 无效、Router 未授权或无 route 时返回逐项不可用状态，不影响 Swap 主报价。

#### 四内盘价格逻辑

1. FourMeme：读取平台 token info 的实际 quote token 和 last price。
2. OpenFour：读取 token 记录和 curve liquidity snapshot 的 quote token/last price。
3. Flap：读取平台 token state 的 quote token/price。
4. Cheese：读取活动 pool 的 base/quote reserves 和 decimals，计算 token/quote spot。
5. 将 token/quote 与 quote token/USD 组合为 Token/USD：quote token 为 BNB/WBNB 时使用 BNB/USD 锚点，其他
   募集币复用合约内普通币 price reader；内盘 token 本身不得退化为普通 best quote。
6. 任一外部调用失败、状态不活动、储备为零、decimals 非法或价格为零，只返回该项不可用。
7. 内盘价格逻辑与内盘税率来源分离；本合约不提供交易税率。

#### 性能与升级边界

- ABI 首版只提供单 token 查询；前端使用 JSON-RPC Batch 并发并逐项隔离失败；
- 不在一个合约调用或 Multicall 内循环多次 V6 best quote；
- 不持有资金，不提供提款，不使用 delegatecall 或可变 reader 注册表；
- 新增内盘时发布 `TokenPriceLensV2` 或独立新 reader，并随 BSC Profile 原子切换；不得修改已部署 V1 行为；
- 价格只用于 UI、详情和排序，不进入 `minOut`、授权、calldata 或链上清算逻辑。

`priceSchemaVersion()` 不属于必要链上能力，本计划删除该函数，用户端也不增加每次查询前的版本 RPC。非代理
合约的地址、与该地址一同发布的静态 ABI/解码器以及部署验收的 runtime codehash 已足以确定兼容性；算法升级
直接部署新地址并随 BSC Profile 更新前端适配器。独立的 `priceSchema` 字段也不作为运行时门禁或请求参数，
只有 display cache 自身的数据结构变更时才提升前端本地 cache schema 并清理旧数据。

### 6.4 `UnifiedV3TaxSimulatorV1`

#### 建议外部能力

| 编号 | 建议函数 | 功能 |
| --- | --- | --- |
| TS-01 | `simulatePairResidual(PairSimulationRequest)` | 模拟普通币/子母币 A→B Exact Input，返回币对方向未覆盖残差 |
| TS-02 | `simulateTransferTax(TransferSimulationRequest)` | 对单个 token 做 Simulator→指定 recipient 转账，返回转账扣减 |

询价放在 Simulator 内还是外尚未冻结，因此 `PairSimulationRequest` 和 `TransferSimulationRequest` 的 bundle
字段暂不进入 ABI 冻结清单。本节只冻结与两种实现都无关的业务输入：executor、attemptGasLimit、token/pair、
probeAmount、当前钱包 recipient，以及子母币所需 hints/能力身份。最终 request 是否携带 seed/pair bundle，等
专项讨论后再确定。

#### TS-01：币对方向残差

1. 只允许普通币和子母币 Exact Input；四内盘、Exact Output 用户交易不进入本函数。
2. 必须为 Simulator 身份独立生成 live bundle：普通币使用 best，子母币使用当前有效 hints 的 WithChildHints；
   生成动作位于合约内还是合约外暂不规定。
3. 用户 bundle 绑定真实 payer，不能复用；Simulator 也不能指定用户 route 后替换 payer。
4. A 为 BNB 时跳过 seed；A 为 ERC-20 时，先生成 BNB→固定 `probeAmountA` 的 Exact Output seed bundle。
5. Simulator 执行 seed，获得精确 A；只批准该数量，再执行 A→B Exact Input bundle。
6. Executor 若从 plan 0 回退到 plan 1/2，读取实际 `usedPlanIndex`，并使用该 plan 的
   `expectedUserAmountOut`。
7. 用 B 的实际余额增量计算：

```text
pairResidualBps =
  ceil(max(0, expectedAmountOutOfUsedPlan - actualRecipientBalanceDelta)
       × 10000 / expectedAmountOutOfUsedPlan)
```

8. 该值是整段 A→B 相对 V6 expected 的未覆盖残差。产品上用于自动滑点，但不能宣称是 B 的纯买入税，也
   不能代表真实钱包的盈利动态税、黑白名单或账户额度。
9. route/plan/bundle hash 和 `usedPlanIndex` 只用于本次 bundle 安全校验与诊断，不与用户 bundle 做指纹匹配，
   也不进入可复用证据 key。
10. 热门币最优路径或 plan 顺序变化本身不使同一币对方向证据 unavailable，也不触发逐路径重测。

#### TS-02：单币转账税

1. 先通过 seed 获得固定 token 数量。
2. 从 Simulator 向请求中绑定的非零 `recipient` 转账；前端默认使用当前已连接钱包，并将 recipient 纳入
   证据 identity。
3. 比较发送数量与 recipient 实际余额增量，向上取整得到 transfer BPS。
4. 结果只代表 Simulator→该 recipient 的转账扣减，发送方仍是 Simulator，不能等同于任意账户间转账税。
5. 单币转账税与 A→B 币对方向残差使用不同 schema、cache key 和有效期，不能直接相加造成重复保护。
6. 四内盘不调用本函数；内盘继续使用平台官方税率数据。

#### 证据身份与前端缓存

币对方向证据建议绑定：

```text
chainId / simulatorAddress
executor / executionConfigVersion
tokenIn / tokenOut / direction / amountBucket / probeAmount
mode / parentChildHintsHash / tokenListRevision
taxBehaviorRevision(如可取得) / freshness
```

- 不包含用户 `routeHash`、`planHash`、`bundleHash` 或 `usedPlanIndex`；
- 相同 identity 请求 single-flight；一个新鲜窗口只执行一次独立报价和一次模拟；
- 无税务行为 revision 时只能使用更短 freshness；
- 独立报价失败、`SEED_UNSUPPORTED`、执行失败、身份/数量不一致、证据过期或配置变化时不产生新证据；
- 是否允许短期 last-known-good、具体金额档位和 freshness 仍需用户确认。

#### 安全与回滚

- 校验 executor/runtime、request payer/recipient、token 连续性、数量、bundle/hash、区块窗和 deadline；
- 禁止 delegatecall，增加重入和执行阶段保护；
- allowance 只覆盖本次固定 probe，执行后清零；
- 用自定义 error 携带模拟结果并让整个外层调用回滚，确保 seed、余额和 allowance 不落链；
- 前端必须通过带临时 `value` 的 `eth_call` 调用；`msg.value` 只为本次 seed/BNB 探针提供资金，最终随自定义
  error 一起回滚；不预充值、不保留 owner/提款入口，真实交易调用不属于产品路径；
- 真实账户诊断成功时替代而不是叠加 Simulator 证据；最终同 calldata 预执行继续作为提交门禁。

`simulatorSchemaVersion()` 同样不属于必要链上能力，本计划删除，用户端不做每次模拟前的版本 RPC。非代理
Simulator 地址、静态 ABI/解码器和部署验收的 runtime codehash 确定兼容性；新算法部署新地址并随 Profile
更新前端适配器。证据 cache 以 `simulatorAddress` 隔离即可，只有本地证据结构变化时才提升前端 cache schema。

### 6.5 不进入生产 Profile 的测试合约

- Classifier mock：revert、空返回、短返回、冲突和恶意返回；
- Price Lens mock：无 route、超高 Gas、坏 decimals、零储备、异常 pool state；
- Simulator mock：恶意 token、重入、错误 return、plan 0 失败/plan 1 成功、残留 allowance；
- Refund/recipient mock：拒收 Native、转账异常和账户差异；
- 所有 Harness 只用于编译、单测、state override 和本地验证，不作为生产依赖。

## 7. 实施顺序与完成条件

### 阶段 0：冻结契约

- 用户逐项核对第 6 节；
- 解决第 9 节阻塞项；
- 冻结辅助合约 ABI、错误、schema、Gas 上限和 Profile identity；
- 重新核验第 3 节全部生产地址和 runtime。

完成条件：不存在会改变 ABI、缓存身份、自动滑点或交易行为的未决项。

### 阶段 1：V3 基础设施

- BSC 独立 Profile、静态 ABI、类型、request builder、bundle validator；
- BSC Unified 独立 common/hot/parent-child catalogs、revision 和地址归一化校验；
- quote client、错误解码、RPC failover、latest-wins 和内存缓存；
- FinalQuote builder、allowance/value/Gas 门禁。

完成条件：普通 Exact Input/Output 在只读环境中完成报价、展示、预执行和 Gas 估算，尚不开放提交。

### 阶段 2：接管三类交易

- 选择代币弹层的“常用代币/热门代币”快捷 Tab、默认头像和单侧交易对门禁；
- 普通币交易；
- 子母币交易（WithChildHints）；
- 四内盘 explicit Exact Input；
- 保留 0.8% UI-only 偏移，删除子母币 100 BPS，按第 5.5 节实现 FST 10% 最小执行滑点与重报；
- 删除新链路对旧 V1、V2 Routing Handler、Router calldata 和平台官方执行的依赖。

完成条件：三类模式均只生成 V3 FinalQuote，所有失败都停在当前系统并显示错误。

### 阶段 3：开发辅助合约

- 按第 6 节开发三个生产合约和 Harness；
- `UnifiedV3TaxSimulatorV1` 只在询价位置专项讨论完成、request ABI 经用户确认后开始实现；
- 编译、静态检查、单元测试、恶意依赖测试和 state override；
- 部署候选地址后核验 receipt、runtime/codehash、权限、资产和代理槽。

完成条件：每个功能编号均有测试，候选地址通过双 RPC 门禁。

### 阶段 4：前端接入辅助能力

- PoolClassifier 接入子母币优先、异常归 `STANDARD` 的模式决策；
- TokenPriceLens 接入单 token JSON-RPC Batch 和科学计数解码；
- Simulator 接入普通币/子母币 Exact Input 自动滑点候选和单币转账税；
- 内盘明确跳过 Simulator，继续消费官方税率数据；
- 真实账户诊断与最终预执行按已确认策略接入。

完成条件：辅助能力失败不破坏正常 V3 报价；缓存身份、有效期和错误展示符合第 6 节。

### 阶段 5：验收与发布

- 完整自动化、Control Chrome、两个独立 BSC RPC 和用户确认的小额真实钱包验收；
- 原子切换 Profile、ABI、spender、辅助合约和 cache identity；
- 发布后单独观察 BSC；稳定后再为其他链建计划。

完成条件：第 8 节全部通过，用户明确批准生产切换。

## 8. 验收门禁

### 8.1 功能矩阵

代币选择与交易对门禁：

- 顶部“常用代币/热门代币”默认态、切换、键盘/ARIA、移动端和搜索状态保持；
- 16 个热门币顺序、地址、symbol、decimals、默认头像 fallback；FIST 只在热门分组出现；
- 常用+任意、热门+任意、子母币配置+任意均可选；两侧均不在允许集合时阻断；
- 从全部/自定义/币对、URL、历史恢复或翻转进入时均执行相同门禁，不能按 UI 来源绕过；
- hot/common/parent-child revision 变化使旧 display cache、request 和 bundle 失效；
- BSC 切换不改变其他 EVM 链常用代币、选择器和旧交易逻辑。

普通币交易：

- BNB/ERC-20、Exact Input/Output、token-to-token、Native/WBNB、单/多 hop；
- plan 0/1/2 fallback 与全部失败；
- expected/minimum/maximum、fee/配置税不重复扣减；
- 0.8% 只改变被动输入框显示，不改变 raw expected/required、详情、保护值或 calldata；
- FST route 在 UI 滑点 1%/10%/12% 下执行分别使用 10%/10%/12%，且 UI 设置和详情仍显示用户值；
- FST 首报识别、1000 BPS 重报、最终 bundle identity、多 plan 任一命中及全部不命中；
- 所有失败不调用 V1。

子母币交易：

- 子母币位于输入/输出两侧，Exact Input/Output，单/双 base；
- hints 缺失/超预算、Router 未授权、Pair 不存在和无 route；
- token-list revision 变化使旧用户 bundle 失效；
- 不使用旧 Router spender、path cache 或额外 100 BPS。

四内盘：

- 四平台买卖、BNB/WBNB/稳定币/实际募集币；
- 直达与普通段混合、唯一内盘 leg、总 hops≤4、规范 routeHash；
- OpenFour 空/真实 proof；FourMeme 实际 Manager 精确授权；
- 下方输入框不可编辑，翻转仍为 Exact Input；
- 内盘跳过 Simulator，失败不调用官方交易。

辅助合约：

- PC-01：正常、revert、短返回、冲突均得到规定分类和 diagnostics；
- TP-01：普通币、子母币、四内盘科学计数价格，单项失败隔离和 Gas cap；
- TS-01～TS-02：BNB/ERC-20 seed、pair residual、transfer tax、plan fallback、临时 value 和完整回滚；
- 热门币 route/plan 变化不会仅因此使币对证据 unavailable；
- route/bundle/plan 诊断字段不进入可复用证据 key；
- 单币转账税的 recipient 绑定、成功/失败完整回滚和无余额残留；
- 真实账户诊断成功时不叠加 Simulator 结果。

身份、授权与提交：

- 未连接、连接/断开、切账户/网络/recipient；
- 精确/无限授权、USDT-like reset、历史 spender 撤销；
- 授权 receipt 后重报；Exact Output allowance/value 使用 maximum；
- block/deadline、Native refund、最终相同参数预执行和 Gas；
- reason/custom error/transport error、拒签和重复广播保护。

### 8.2 工程门禁

```bash
pnpm run lint
pnpm run test:unit
pnpm run check
pnpm run check:full
pnpm run report:bundle
pnpm run check:first-screen-runtime
```

另外必须完成：

- Solidity 编译、ABI selector/tuple 对照、静态安全检查和 Harness；
- 两个独立 BSC RPC 在同区块或相邻区块只读复核；
- Control Chrome 桌面/移动、慢 RPC、拒签、账户变化、授权重建和错误展示；
- 用户逐笔确认的小额真实签名顺序：普通币 BNB → 普通币 ERC-20 → Exact Output → 子母币 → 四内盘。

## 9. 开发前待用户确认

| 编号 | 待确认事项 | 影响 |
| --- | --- | --- |
| Q1 | 是否确认第 6.1 节三个生产辅助合约的拆分 | 合约数量、ABI、Profile |
| Q2 | 是否确认 `TokenPriceLensV1` 使用单 token ABI，由前端 JSON-RPC Batch 并发 | Gas、前端调用方式 |
| Q3 | Simulator 金额档位、freshness、是否允许短期 last-known-good | 测税成本与动态税风险 |
| Q4 | 币对残差、单币转账税与用户市场滑点的合并方式和上限 | 最终 `slippageBps` |
| Q5 | 真实账户动态税采用宽诊断 bundle 模拟还是直接阻断 | 账户特有税保护 |
| Q6 | 内盘毕业/迁移后立即切 `STANDARD`、报状态错误还是等待 Token List revision | 模式切换 |
| Q7 | fee 详情字段的 token/decimals 映射 | 详情与历史 |
| Q8 | 是否解码 `ExecutionPlanSucceeded/Failed` 回填 plan、amountIn/out | 历史与统计 |
| Q9 | EIP-5792 原子 approve+swap 如何满足最终同 calldata 预执行 | 批量钱包流程 |

Simulator 询价放在合约内还是合约外已按用户要求从当前待确认队列移出，后续单独开启专项讨论，不阻塞
PoolClassifier 和 TokenPriceLens 的设计确认，但在决定前不得冻结 Simulator request ABI 或开始其生产实现。

## 10. 切换与回滚

生产切换必须原子更新整个 BSC Profile：QuoteFacade、Executor、spender、ABI、配置、三个辅助合约、错误表、
common/hot/parent-child catalogs 及 revision、capability 和 cache identity。不能只替换某个地址或先行改共享
常用代币列表。

回滚时恢复上一版完整 BSC Profile，清空全部 V3 bundle、display-only rate cache、pending FinalQuote 和授权
决策；不得把 V3 bundle 交给 V1，也不得自动迁移或撤销用户 allowance。

发布后观察 Quote reason、RPC transport、预执行/Gas revert、bundle live window、plan 使用率、授权失败和
普通币/子母币/四内盘分来源成功率。日志不得记录私钥、RPC 密钥或敏感钱包数据。
