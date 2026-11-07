# 新聚合 Swap：前端参数准备

本页记录当前配置及扩展资料。接口见 [架构](README.md)，ABI 从编译产物按实际调用裁剪。六链使用后端 v3 胜出报价流，PGP 保持本地候选；正式部署映射由已核验清单生成。

子图只在后端补池，不是浏览器报价前置请求；来源覆盖与缓存规则见[后端 v3](backend-candidate-service-plan.md)。

## 独立配置与接入边界

配置、ABI 和部署映射位于 `src/ecosystems/evm/domains/swap-aggregator/`。版本校验禁止新旧报价接口混用；代码、合约部署与静态站点版本分别核验：

```text
src/ecosystems/evm/domains/swap-aggregator/
  chain-support.ts  # 仅包含链 ID 与启用开关，避免地址/模板进入首屏
  config/profiles.ts # 按链提供来源、包装币、Hook 数据、费率和固定腿
  config/ethereum.ts # Ethereum Uniswap 来源与模板
  config/robinhood/
    profile.ts       # 启用状态、EI/EO 能力、中间币、跳数等请求默认值
    sources.ts       # Factory/initCodeHash、V3 fee、V4 Manager/StateView/模板
    v4-template-policy.ts # 常用币通用模板与热门币 Hook 的适用范围
    v4-scoped-templates.json # 仅热门币自定义 Hook 的已知币对，不缓存深度
    hooks.ts         # 前端显式 Hook 数据优先，未配置默认 0x；报价与执行一致
    required-pools.ts # 代币协议要求的固定首末池，复用候选约束接口
  abi/               # 当前调用方法与 custom errors，不携带管理/回调/部署方法
  deployments/       # 从新合约部署清单生成的逐链地址与适配器映射
  candidate-request.ts # 整笔端点及固定首末腿的请求构造
  pool-address.ts    # V2/V3 CREATE2 地址、V4 PoolId 本地计算
  pool-catalog.ts    # 验证配置作用域，仅 PGP 运行时动态加载静态池目录
  pool-catalogs/     # 已验证池身份；其他六链文件仅供离线工具使用，不打包
  candidate-discovery.ts # 有界分批读取、去重、双端逐层发现及关联筛选
  route-enumeration.ts # 完整路线枚举、固定首末腿/中间最大池/跳数约束
  client.ts          # latest 候选、寻路、固定重报价和真实 EI/EO 模拟
```

- chainId、RPC、包装币及现有基础币信息复用项目唯一配置，不复制第二份基础币表。费用配置仅由报价/执行合约读取新主入口，前端不发起收费配置请求；适配器对应的协议依赖以实际构造参数核对。
- Robinhood 热门代币统一维护在 `config/profiles/robinhood/tokens.ts` 的 `ROBINHOOD_HOT_TOKENS`，当前为用户指定的 44 个，头像使用本地资源。本地 V2/V3 与 Worker 共用该配置、用途不同，具体配对范围见[池来源](pool-sources.md)。显式基础中间币 ETH/USDG，包装币自动加入，最大四跳。
- 候选编排根据本链 `wrappedNative` 处理主币与包装主币（例如 ETH/WETH、BNB/WBNB）；配置主币不会排除包装币。仅当相邻协议使用的实际币种不同，或输入/输出需要转换时，执行计划才加入包装/解包；V4 原生币 PoolKey 不改写为包装币。
- 当前核心部署及绑定以[正式部署事实源](production-deployment.md)为准，前端 deployments/ 保留已核验的主入口、查询合约及协议角色。适配器运行时地址以以下后端配置为准。snapshotPages 标记有界续查，identitySnapshots 标记缺失身份与深度合并读取，poolSnapshots 标记候选状态字段；六链生产由后端消费候选能力，本地工具按显式配置使用。产物不包含凭据。
- 通过现有报价源注册器和独立 `features/swap/modes/swap-aggregator/` 接入。七条 EVM 链使用 `swap-aggregator` 页面模式；选币、刷新和授权预读均归新引擎，不进入 RouteFi 直接报价、旧缓存展示或旧 Handler 测税分支。新报价失败不自动换旧引擎，Native Wrap 沿原专用模式。
- 前端不提供后台批量寻优开关或跨轮次续跑状态。金额变化先固定重报，再执行正常路径刷新；周期和失败保留规则见 [缓存路径与固定重报价](README.md#缓存路径与固定重报价)。六链候选筛选与寻优规则以[后端 v3](backend-candidate-service-plan.md)为准，PGP 本地注册时注入领域报价源；公共页面不承担筛选，领域层不反向依赖 features。
- 本地候选工具及 PGP 的候选价格快照由已核验部署清单的 poolSnapshots 标记启用，不通过失败 RPC 探测能力。六链生产由后端使用候选能力，浏览器不消费候选状态表或逐批调用寻优合约；本地工具的筛选预算不能当作后端生产规则。
- 六链模式消费 v3 报价流，后端完成候选预筛和逐腿寻优，前端保留固定重报；PGP 继续本地候选与报价。失效请求停止消费，失败不当作无池；成功数量先发布，路线缓存异步落盘。
- 概览隐藏独立 ETH/WETH 转换，中间节点显示 WETH；高级详情显示逐跳池地址/PoolId、协议 fee、Hook 和 tickSpacing，不展示平台手续费金额；实际收费、报价及执行数据不改写。
- 路线结构持久缓存后按当前金额重报价，当前会话继续复用公共展示汇率缓存；不读取旧引擎的种子汇率。公共 `QuoteResult` 金额使用最小单位字符串；EO 以最大支付为展示基础，额外输入成本用于自动保护，沿用既有滑点和金额限制行。显示策略与公共 UI 边界统一遵循 [模式契约](../evm-trade-mode-contract.md#公共展示与状态)。
- 实际接收地址从页面贯穿预询价、正式报价、缓存身份、账户模拟及最终载荷；接收地址改变后旧报价不得提交。EO 在提交构建阶段固定重报整份计划，同步刷新段预算和中间目标，保留原总支付上限，不在新输入上再次叠加滑点；readiness/单独授权不新增此 RPC。当前不可变主入口仍按显式段数量执行，签名后价格变化可能在总上限内回滚；这项提交前缓解不等于执行期完整滑点能力，不得把 V2 最大限额直接预付到池。
- 历史授权撤销、待确认交易和验证工具按实际消费者保留；不为这些能力恢复旧 Swap 注册或提交入口。
- 内盘部署独立映射在 `deployments/robinhood-markets.ts`，两曲线适配器合入当前部署能力；来源/锚点在 `config/robinhood/markets.ts`。后续链新增同级配置，不改其他链引擎。

## 内盘选币能力

按 [选币与模式切换](launchpads.md#选币与模式切换)接入。已核验市场部署存在时，Robinhood 开启 poolDetection 并加载新模式 selection，failurePolicy=block；选币完成即批量分类，结果驱动 `swap-aggregator` / `swap-aggregator-internal`、executionReady 与 recipientPolicy。报价源、缓存、EI/EO、接收能力消费同一上下文，公共 UI 不解析平台。tokenPrices loader 独立注册，缺市场部署时不启用新辅助能力。

三辅助入口共用分类结果/来源配置：MarketLens 读取详情，TokenPriceLens 统一价格；金额变化不重复分类，不新增金额前置请求。其他链保持各自 selection 与初始化流程。

## 页面适配器配置

- `GET https://api.muskswap.ai/quote/config` 返回 `{ version: 1, chains: { [chainId]: { executor, adapters: { [role]: address } } } }`，一次包含七条已启用 EVM 链。`executor` 仅校验与本地主入口一致，不允许远端改写主入口、授权对象、收费币、收费规则、ABI、Factory 或 Manager。
- 地址事实源为 `backend/candidate-service/adapter-addresses.json`。服务启动时校验并装入 HTTP/计算线程共用映射，接口只读内存，不查库、Redis、RPC 或第三方。后续兼容 ABI 的适配器升级，只需修改此文件、核验绑定并发布后端；新增协议/角色或改变编码仍需更新前端。链级部署清单继续记录真实部署。
- 新交易模式注册时发起一次 GET；预询价、正式报价、内盘固定腿和市价/详情读取共用该 Promise。切链、换币和修改金额不重取，选币取消不取消配置请求。页面内保留快照，刷新页面才重新获取；接口与浏览器均 `no-store`，CDN 不得另设强制缓存。超时/失败不回退打包的旧地址，提示刷新后重试。
- 地址按现有角色映射到普通协议、Factory 绑定、协议展示、Metric 和曲线固定腿；修改后的地址参与本链缓存身份。PGP 仍本地 V2 报价，只共享此地址配置，不请求 v3。
- Genius 5.2 分阶段升级在 BSC 条目增加可选 `genius: { generation: 5, reader }`，复用同一次 GET。仅接受 BSC、固定 generation 和非零 Reader 地址；Factory、Hook、Manager 与 ABI 仍由前端固定。缺省时完整保留 4.1/4.2 行为；存在时用新版 Reader 同时识别三代 Factory，并将 Reader 纳入市场缓存修订。此能力需先发布兼容前端，等用户确认后才在后端启用新 Reader 和适配器，详见 [Genius 扩展](bsc.md#geniusfun-扩展)。其他辅助合约不开放远端改写。
- v3 **不传、不校验配置版本参数**。已加载旧快照的页面，收到不在当前白名单内的报价/历史路线适配器，或后端拒绝旧内盘固定腿（HTTP 400、`QUOTE_ADAPTER_CONFIG_CHANGED`）时，提示“报价功能已更新，麻烦进行页面刷新，再重新报价。”普通 400、网络失败、无流动性不能误报为配置更新。
- 不匹配后阻止该链继续报价/构造交易，清除已显示和可执行的旧报价，保留用户输入与选币；不得因缓存回退而吞掉提示。页面刷新获取新地址后恢复。未再次收到后端响应的本地固定重报、PGP 不主动发现远端更新，此接口不承担实时推送或强制撤销旧合约。
- 发布顺序：后端与 Nginx 先增加 GET，保留旧 v3 契约和现有适配器地址；核验旧格式 EI/EO 后再分发前端。静态站点由用户部署。首次接入不能同时替换适配器，否则仍使用旧前端的页面没有本次刷新提示。后续地址升级前确认新地址、主入口绑定、协议角色及 ABI；配置 API 可信域名是适配器地址的信任边界，HTTPS/后端配置访问权限不得弱化。

入口：`adapter-config.ts`（校验、映射及失效状态）、`quote-config-schema.ts`（固定角色/主入口）、`page-quote-config.ts`（单次获取）。`swap-refresh-runtime.ts` 只消费通用终止性报价错误，不新增适配器 UI 分支。限流与来源限制见[入口规则](backend-candidate-service-optimization.md#v3-ip-限流与请求来源限制)。

## 池来源与统一候选发现

生产入口为 features/swap/modes/swap-aggregator/quote-source.ts：

- 六链配置统一使用 deployments/candidate-services.ts 的 QuoteServiceConfig：必填 quoteEndpoint=https://api.muskswap.ai/v3/quote、已核验 quoter 和 revision。CandidateServiceConfig.endpoint 只留给显式候选对照工具，不能激活产品流程。
- 内盘、毕业池和子母币仍由既有选币/身份准备提供；固定边界、children 及去重 knownPools 随首次请求发出，不等第三方来源。
- backend-quotes.ts 逐行校验请求 ID、序号、时效、整数、适配器、路线与 EI/EO 金额；第一条有效 quote 即交付，更优结果继续交付。end 表示本轮覆盖状态，断流不能当作完整。
- 预询价与正式报价共用进行中的 v3 请求：同链、账户、实际接收人、币对、方向、金额和路由配置一致时接管原流，首报不等待 end。仅滑点变化不重发；金额或报价身份变化则取消旧流并重报。短暂的控制器替换沿用既有输入防抖窗口，不把预询价估值直接视为可执行报价。
- 前端不加载独立快报、旧 backend-candidates 或来源 Worker；独立快报在后端 v3 内执行并补池，见[后端快报规则](backend-candidate-service-plan.md#后端独立快报与池来源)。前端失败不自动回退，PGP 保持本地 V2，不请求 v3。
- 前端继续固定路线刷新、账户/接收人/金额校验、税与滑点处理、授权、Gas 预检和本地交易编码。serverQuote 标记贯穿刷新，跳过旧失败腿排除和自动恢复寻优；普通错误处理仍保留。
- 发现配置修订使用 backend-quotes-v3 前缀，隔离旧 v2/快报路线缓存。旧 v2 客户端及对照快报入口位于 `ca/swap/shared/quote-comparison/`；其中 BSC 只读路线模块也由后端复用，不可当作无用历史文件删除。
- 逐腿部署生成器也输出 quoteEndpoint，历史部署清单中的旧 endpoint 只是当时记录，不再回写产品配置或改写原清单摘要。

## ABI 生成边界

`ca/swap/shared/frontend-abi.mjs` 维护新聚合 ABI 方法清单，核心、市场、测税与逐腿报价生成器共用。仅保留实际调用的方法及全部 custom errors（包括回滚返回的模拟结果），删除构造器、事件、管理方法和内部回调。保留方法的参数及返回 tuple 不改写。前端本地枚举类型不再依赖旧 PathQuoter 搜索方法。

完整合约 ABI 留在 `ca/` 编译产物中，供部署和合约验证使用。历史查询工具仍使用的 ABI 以及流动性功能的接口不得按“旧交易模式”一并删除。

候选身份、深度与游标方法统一消费 `abi/CandidatePools.ts`，不另生成重复子集文件。Robinhood 的 `generate-frontend.mjs --candidates-only` 只更新该 ABI，不改部署映射；验证工具按方法选择需要的类型。

## 提前准备的资料

| 类别 | 内容 | 用途与边界 |
| --- | --- | --- |
| 链与基础币 | chainId、现有 RPC/Profile、wrappedNative、代币地址与 decimals | 主币用零地址，包装主币保留真实地址；沿已有链配置，不另建重复币表 |
| 平台来源 | 稳定来源标识、协议类型/版本、部署地址、官方 ABI/源码或文档 | 一个 Swap 可对应多个协议来源；显示名称不能代替 Factory/PoolManager 身份 |
| V2 来源 | 每个 Factory、对应池 initCodeHash | 本地 CREATE2 计算 Pair；未知 hash 明确拒绝，不套用其他 Factory 的值；Router/池费归适配器资料 |
| V3 来源 | 每个 Factory、池 initCodeHash 及 `feeTiers[]` | 本地按 fee 计算地址；本链 hash 已与 Factory getter 抽样核对，不假定所有分叉相同 |
| V4 来源 | 每个 PoolManager、配套 StateView、`templates[]`、存储布局 | 每条模板绑定 `(fee,tickSpacing,hooks)`；完整 PoolKey 本地算 PoolId，按 Manager 分批。当前批量接口要求标准 Uniswap V4 布局 |
| 路径范围 | 本链常用币、`maxHops`、固定首末腿、子母币约束；费用锚点由合约决定 | 六链按后端连接与单腿公式规则筛选，PGP 按本地范围探测；加入中间币不赋予收费资格，不按测试样本临时扩大生产范围 |
| Hook 数据规则 | `hooks.ts` 的 `ROBINHOOD_HOOK_DATA` 用小写 Hook 地址配置显式 bytes；未配置默认 `0x` | 显式数据不被默认值覆盖；不以 Hook 名单阻止候选入场，报价、动态税和执行保持一致 |
| 固定交易入口（按需） | 整笔 `request.tokenIn/tokenOut`；固定腿独立的 `tokenIn/tokenOut` 与首/末位置；V2/V3 池地址或 V4 PoolManager 与完整 PoolKey | 整笔 `USDT→A`、固定末腿 `B→A` 同时传入；B 自动参与连接，不覆盖 USDT。普通模板探测不要求全量池名单，PoolId 单独不能恢复 PoolKey |

平台执行依赖如 V2 Router、V3 SwapRouter/Quoter、V4 Universal Router/Permit2 一并作为开发资料收集；适配器按实际部署绑定和验证，候选请求不重复携带无关的执行地址。

内盘协议/版本、市场或管理合约、募集币读取与买卖数据见 [发行平台契约](launchpads.md)。前端识别后生成首/末内盘描述，不要求独立池地址，不把迁移状态写成永久配置。

## V4 模板与 hookData

按 PoolManager 分组保存模板，每条保留准确组合。例如以下条目来自项目现有种子文件：

```json
{
  "fee": 8388608,
  "tickSpacing": 60,
  "hooks": "0x594e8e6281edf2d363a0293a50004cf868e7a080"
}
```

- 普通 fee 使用协议原始整数，例如 `3000` 表示 `0.3%`；V4 动态 fee 的 PoolKey 值为 `0x800000`（十进制 `8388608`），不是当前交易费率，也不能替换成当前费率。
- PoolKey 还包含排序后的 `currency0/currency1`；普通探测由输入币、中间币和模板组合得到，固定 V4 池则直接提供完整 PoolKey。无 Hook 用零地址。定义依据：[PoolKey](https://github.com/Uniswap/v4-core/blob/main/src/types/PoolKey.sol)、[LPFeeLibrary](https://github.com/Uniswap/v4-core/blob/main/src/libraries/LPFeeLibrary.sol)。
- 当前 `hooks.ts` 对内置及目录返回的 Hook 读取前端显式配置，缺省返回 `0x`。尚未提供所需非空数据的池可能实际报价失败，按现有分支错误处理；不提前按 Hook 地址排除，也不把一次失败作为永久禁用依据。
- 附带可复查的示例 PoolKey、代币和买卖 EI/EO 样例，便于抽样验证与定位错误；无需维护 Hook 核验名单或补全所有 Hook 后才部署。
- 模板覆盖不足会漏掉池；数量再多也不代表覆盖全部 V4。按实际平台维护模板即可，无需注册全量池。某次报价失败不等于永久删除模板。
- 通用模板为无 Hook `(100,1)/(500,10)/(3000,60)/(10000,200)`，只用于至少一侧属于当前 Profile 常用币的币对，是项目默认值而非官方完整枚举。`v4-scoped-templates.json` 仅保存热门币的非零 Hook 模板，绑定 Manager 和准确币对；运行时也核对热门身份，不扩展到无关配对。
- 其他特殊费率、tickSpacing 和 Hook 从来源完整 PoolKey 获取，不再维护静态特殊池表。新模式链配置可提供 `v4PositionManagers`（PoolManager → 官方 PositionManager），用于 full 批量补齐已有 PoolId 的缺失参数，规则见[池来源](pool-sources.md)。`v4-templates.json` 仅为历史诊断种子，不进入产品探测表；[覆盖诊断工具](validation.md#工具入口)报告差异，不自动生成特殊模板配置，模板与来源均不是全量覆盖承诺。
- 主交易筛选已移至新交易模式模块；主路线无收费币时免收，不提供费用支路参数。`depthFiltered/liquidityFiltered/prunedByK/evaluationComplete` 诊断必须随新分工保留，不声称全量最优。
- 目录可返回高费率池，例如 ATC 的 USDG 池 `fee=400000、tickSpacing=4000、hooks=0`；fee 为 40%，不按“高费率无效”删除，但不再将其维护为静态模板。
- STANDARD（`0x88ad8ddf1e3898412146a534538d418c6f8a9062`）在开启的 venue gate 下只允许专用 TaxHook 授权的 PoolManager 转账。`required-pools.ts` 将买入末池/卖出首池绑定为 ETH/STANDARD，`fee=10000、tickSpacing=200、hooks=0xf1ee073811b14359d850825e48d200483200edcd`，`hookData=0x`；原始输入/输出币及其余路线继续正常寻路。约束纳入路线缓存身份，避免复用旧无 Hook 计划。该配置依据其已验证源码和 Initialize 事件维护，不是所有币的默认固定池政策；协议规则变化后重新验证配置。

## 项目已有资料

以下是协议配置和历史种子入口；新合约地址以部署清单为准，种子不代表所有金额或身份均能成交。

| 资料 | 入口 |
| --- | --- |
| Robinhood chainId、V2 Factory/Router、V3 Factory/Router | [链地址](../../../src/ecosystems/evm/config/profiles/robinhood/addresses.ts)；其中旧 RouteFi Executor/QuoteEngine 不能用作新聚合合约地址 |
| WETH、USDG 地址 | [共用链地址](../../../src/ecosystems/evm/config/chain-addresses.ts) |
| V4 PoolManager、StateView、Quoter、Universal Router | [V4 验证工具常量](../../../scripts/lib/robinhood-v4-validation.mjs)；Quoter 是验证对照来源，不代替新报价链路 |
| V4 模板及非零 Hook 种子 | [模板文件](../../../scripts/fixtures/robinhood-v4-templates.json)；保留原组合，逐次重新探测，历史种子不保证当前成交或任意 hookData 兼容 |
| 已提供样本与回归要求 | [验证约定](validation.md) |

扩展时复用这些已有配置；实际启用前重新核验本链部署、接口与 hookData。

## 开发部署后提供的配置

- 新主入口、候选池、路径、数量预估和各适配器地址，以及来源到适配器的映射；由实际部署产物生成。
- ABI、错误表、协议数据编码、部署/配置 revision，以及动态税 EI/EO 能力和缓存证据版本；逐链一起切换。
- 费用地址、费率、收费币列表及费用结算币以主入口 `getFeeConfig()` 为事实源；前端不发起该查询，也不维护可与链上分叉的收费表。
- 七条 EVM 链已使用新交易模式；旧 ABI、历史授权、PGP 价格锚及对照工具按实际消费者保留，不能据文件名批量删除。

用户无需准备每笔最终路线、段预算、实际付款凭证或实际退款；路线和预计资金由报价产生，执行实测由主入口与适配器产生。无须为路径排名准备美元市价或 TVL。
