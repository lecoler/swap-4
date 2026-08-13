# 七链 Handler 现价精度升级、部署与迁移计划

更新时间：2026-08-13

状态：七条链的 Handler V2 均已部署、按各自固定样本额充值，并通过真实余额现价、测税与
安全门禁。Robinhood 的前端切换 commit 为
`1c92a751b84766e8414c0a1857f556ccf557a638`；BSC、Base、Ethereum、Arbitrum One、PGP
与 X Layer 的正式 deployment/profile、科学计数 ABI、解码和 schema/cache 也已统一切换，
完整回归通过，切换 commit 为 `7c50f95b86a68d87b38937914e79c296acd6489a`。用户已在
2026-08-13 明确确认七链统一提取，并在首轮安全停止后再次确认剩余四链的新 preview hash。
七条链现已全部成功提取，receipt 均成功且各旧 Handler 主币余额均已链上回读为零；批量
执行源码锁已重新关闭，公开交易信息已写回各链迁移记录。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../legacy-device-compatibility.md`](../legacy-device-compatibility.md)

## 0. 最终结论与固定执行顺序

本次迁移覆盖 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer、Robinhood 七条 EVM
链，目标是升级 Handler 的 Token/USD 现价返回方式，彻底避免极小价格因过早压缩为
`USD X18` 而被截断为 `0`。整个迁移必须严格按以下顺序执行：

1. 固化七条链当前旧 Handler 地址、部署信息和固定预充值样本额。
2. 准备并测试七条链旧 Handler 的主币提取调用，但绝不发送提取交易。
3. 设计、实现并测试新的高精度现价 ABI；保留测税、权限与提取能力。
4. 对七条链逐链编译、审查并部署新 Handler。
5. 先验证新 Handler 的地址、链 ID、owner、字节码、非代理状态和只读现价能力。
6. 按旧 Handler 合约设定的固定样本额，逐链给新 Handler 充值主币。
7. 使用真实预充值余额完成现价、测税、安全与跨 RPC 验收，确认新 Handler 运行正常。
8. 将前端七条链的 Handler 地址、ABI、解码、schema/cache 和验证脚本切换到新 Handler，
   并完成类型、单测、构建、E2E 与真实页面回归。
9. 前端确认已实际使用新 Handler 后立即停止，不提取旧 Handler 主币，等待用户明确命令。
10. 收到用户明确提取命令后，再按链逐笔执行已准备的旧 Handler 主币提取脚本。

第 8 步是不可省略的迁移门槛：不能出现“新合约验证完成，但前端仍使用旧合约，就先把
旧合约余额提走”的状态。

### 0.1 Robinhood 单链试点补充

用户后续明确选择 Robinhood 先执行，因此原计划中的“七链全部部署后再统一切前端”调整
为：Robinhood 独立完成“实现 → 部署 → 充值 → 真实验收 → 前端切换”闭环并停止在旧余额
提取门槛；其余六链不随本次试点修改。前端通过链级 `priceFormat` 区分旧 X18 与新科学
计数 ABI，允许 Robinhood 先用 V2，不能让未迁移链误调用 V2。

Robinhood 回归样本固定为用户提供的
`0x8156EDd920Be55E364B49Cb95d2b3327d16bEF60`。已通过链上字节码和浏览器资料确认其为
`decimals = 0` 的 Monkey ERC-20；旧 Handler 对其返回 unavailable/0，而 Robinhood V2
候选的只读 state override 已返回 `OK` 且非零科学计数价格。价格本身会随池状态变化，
测试只锁定“有效正值不再被截断为 0”，不锁死某个行情数值。

### 0.2 其余六链准备记录（2026-08-12）

以下工作均未读取 `.env`、未签名、未广播交易：

- 已为 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer 分别创建不可被正式 deployment
  manifest 覆盖的 `migrations/handler-price-v2-mainnet.json`，固化旧地址、owner、runtime
  哈希、快照余额与区块。BSC 原 deployment manifest 未保留创建交易和区块，迁移快照明确
  记录为 `null`，没有猜测补写。
- 六份 Handler 均新增 `getTokenPricesV2` 和标准化的 18 位有效数字 + `int32` 十进制指数；
  旧 ABI 继续保留。BSC 保留 `PriceRequest.kind` 和内盘分支，不与另外五链强行共用参数结构。
- BSC 原 FullMath 实现补上必需的 `unchecked` 模 2^256 运算边界；否则极端储备比例会在
  512 位乘除拼接阶段回滚，恰好破坏本次超低价兼容目标。
- 公共候选门禁已覆盖 `decimals = 0`、低于 `1e-18 USD`、批量单项隔离、旧 ABI 降级、
  ABI 形状和 EIP-170。候选 runtime 分别为：BSC 20,793、Base 17,333、Ethereum
  16,941、Arbitrum 17,384、PGP 19,438、X Layer 17,486 bytes。
- 各链既有安全/测税 harness 均已通过。BSC 验证器已适配当前 RouteFi Infinity/Uniswap V4
  反向配对路径；PGP 验证器已同步当前 QuoteEngine/SwapExecutor runtime 指纹；X Layer 在
  不加载私有 RPC 环境变量时使用两个公开 RPC 完成独立验证。
- `ca/shared/handler-migration/` 提供统一且逐链受限的编译、部署预览、精确确认与充值预览；
  `scripts/tmp/withdraw-old-handler-native.mjs` 只允许 frozen old Handler 的主币模式，默认仅
  预览，并在前端切换完成前拒绝执行。
- 前端先加入了 BSC 科学计数 V2 的 ABI/解码预备分支，并在六链均完成部署、充值与真实
  余额验收后，统一切换 BSC 及其余五链的 `priceFormat`、地址和 schema/cache。
- 离线验证结果：lint、TypeScript、1,936 个单测、Handler 价格专项 14 个用例、生产构建、
  完整 E2E 47 个用例、六链 V2 精度 harness 与六链 Handler 安全/测税候选门禁均通过。

### 0.3 BSC V2 部署记录（2026-08-12）

- 用户确认部署预览哈希
  `0xdba5e419a8daa656309c101793200050fcfa6db1e523d5d3b6c1344a2ce19edf` 后，BSC V2
  已部署到 `0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8`；部署交易为
  `0xf832fc517065c3fe9cacc7111d2fec361d0d3a72c89b7f252962f3f8f4a78329`，区块
  `115483748`。
- 已回读确认：chain ID 56、直接创建且 value 为零、部署账户/immutable owner 一致、
  creation/runtime 与本地固定编译产物一致、runtime 20,793 bytes、EIP-1967 implementation/
  admin/beacon 三槽均为零，充值前余额为零；owner 空余额提取和非 owner 提取均按预期回滚。
- 部署后的 RouteFi、FourMeme、OpenFour、Flap 只读现价均正常；`getTokenPricesV2` 返回
  `status = OK` 且 mantissa 非零。
- 用户确认充值预览哈希
  `0x5922fff9f20303af9bbb18e37472cbc585682d459ce9af88e6b9df468aad5528` 后，已通过交易
  `0xc762b5407da2bc09e47e31ce129f171d39015b25caa158d6c9fe90e41d72df23` 在区块
  `115484488` 转入精确 `0.001 BNB`。
- 两个独立公开 RPC 均确认余额为 `1000000000000000 wei`；真实余额下内部/指定路由买卖
  阶段均成功，KELL 样本买卖税均约为 590 bps，全部 `eth_call` 前后合约余额保持不变；
  两个 RPC 的 V2 RouteFi 与三个内盘现价均返回有效非零值。
- 正式 deployment/profile 已切换到 V2；旧 Handler 主币未提取。

### 0.4 Base V2 部署记录（2026-08-12）

- 用户确认部署预览哈希
  `0x3b79847559daeeba3dfcf7f77267663b5ecd5c8a7525b0522f6afaf93e2f7ec2` 后，Base V2
  已部署到 `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`；部署交易为
  `0xe8cdf20533359340da83fd09300c06322daa7fbc9475dfb141f778c7d0d6ca0d`，区块
  `49869793`。
- 广播进程在 receipt 后第一次立即读取 `owner()` 时遇到公共 RPC 的短暂状态滞后并退出；
  未重发交易。随后同一 RPC 回读确认原交易成功，不存在重复 nonce 或第二笔部署。
- 已确认直接创建且 value 为零、部署账户/immutable owner 一致、creation/runtime 与本地固定
  编译产物一致、runtime 17,333 bytes、EIP-1967 三槽均为零、充值前余额为零，owner 空余额
  提取和非 owner 提取均按预期回滚；WETH 的 V2 只读现价返回 `status = OK` 且 mantissa 非零。
- 用户确认充值预览哈希
  `0x81b7986296a92953c4757aeeb0483cf155c9dc136a58b872563fedd9701f7b80` 后，已通过交易
  `0x903e791cff04dc86e2ef945985ce914a97fdce2d3bb5f553992020d986acfcd4` 在区块
  `49870010` 转入精确 `0.0001 ETH`。
- Base PublicNode 的完整部署/充值封装、runtime/owner/非代理、Sequencer、真实余额 routed tax
  与调用前后余额不变门禁，以及 Base 官方 RPC 的 WETH V2 科学计数现价均通过。
- 正式 deployment/profile 已切换到 V2；旧 Handler 主币未提取。

### 0.5 Ethereum V2 部署记录（2026-08-12）

- 用户确认部署预览哈希
  `0x15f8dc8b605c99d1d09fd2acb187af5c47e64e05ccfa56695f8f05a87a800ce6` 后，Ethereum
  V2 已部署到 `0xE1710aFa506B405F99A8c6800087a63aab00148D`；部署交易为
  `0xc45a6025a361c03d4a4cd65d1852faa8b21501822c4b69d5b8096fd33fb1b941`，区块
  `25738266`。
- 已确认 chain ID 1、直接创建且 value 为零、部署账户/immutable owner 一致、creation/
  runtime 与本地固定编译产物一致、runtime 16,941 bytes、EIP-1967 implementation/admin/
  beacon 三槽均为零，充值前余额为零；owner 空余额提取和非 owner 提取均按预期回滚。
- 用户确认充值预览哈希
  `0x4fe62366df7c19208db5952490b8144e0403ecf66465e4f7d7a4ff1eb85a1b0d` 后，已通过交易
  `0x36ad293dbda8dc7803ebdf87985b170e02065dff41402ce470bb7a21c71bdfc0` 在区块
  `25738277` 转入精确 `0.0001 ETH`。
- 真实预充值余额下，WETH 科学计数现价返回 `status = OK` 且 mantissa 非零；RouteFi
  买入、卖出、转账三个测税阶段全部完成（`statusBits = 7`、`failedStage = 0`），全部
  `eth_call` 前后合约余额保持不变。
- 正式 deployment/profile 已切换到 V2；旧 Handler 主币未提取。

### 0.6 Arbitrum One V2 部署记录（2026-08-12）

- 用户确认部署预览哈希
  `0xf55ad76dfa574e8981a2d93fa951042b14b250b98b7442e18075813120cff462` 后，Arbitrum One
  V2 已部署到 `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3`；部署交易为
  `0x5f4d61a4a86a4688927784c622d67a285177cc8bfdde0cd81d00b47c6e28cc2a`，区块
  `493735758`。
- 已确认 chain ID 42161、直接创建且 value 为零、部署账户/immutable owner 一致、
  creation/runtime 与本地固定编译产物一致、runtime 17,384 bytes、EIP-1967 implementation/
  admin/beacon 三槽均为零，充值前余额为零；owner 空余额提取和非 owner 提取均按预期回滚。
- 首次执行充值时，Arbitrum 的动态 Gas 估算由预览时的 `25745` 漂移到 `25829`，精确预览
  哈希门禁在签名和广播前拒绝执行，因此没有发生充值或扣款。充值工具随后改为先校验
  120% 缓冲估算不超过固定 `30000` Gas，再使用该固定上限生成稳定预览和发送交易。
- 用户确认新的稳定充值预览哈希
  `0x4c2eb6ec36dde2b58bf4db439a458ffc8ba5af1a679f60ea27f2aba997235e99` 后，已通过交易
  `0xd4495eae4c4ede3f8ccf241755c702d52560484152d67866499c211bed9858ac` 在区块
  `493736733` 转入精确 `0.0001 ETH`。
- Arbitrum 官方 RPC 已验证部署/充值交易封装与精确余额，独立 PublicNode 已验证 WETH
  科学计数现价有效；RouteFi 买入、卖出、转账三个测税阶段全部完成（`statusBits = 7`、
  `failedStage = 0`），全部 `eth_call` 前后合约余额保持不变。
- 正式 deployment/profile 已切换到 V2；旧 Handler 主币未提取。

### 0.7 PGP V2 部署记录（2026-08-12）

- 用户确认部署预览哈希
  `0xd3c93c4fbbdf7d289fc86121033272650410d54821eb6368963e752024c4d0f8` 后，PGP V2
  已部署到 `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3`；部署交易为
  `0xdd4ff97eec7896b7107c4a22272df301baa3baee86922ee39f26f280ae2c27d9`，区块
  `7946364`。
- 已确认 chain ID 860621、直接创建且 value 为零、部署账户/immutable owner 一致、
  creation/runtime 与本地固定编译产物一致、runtime 19,438 bytes、EIP-1967 implementation/
  admin/beacon 三槽均为零，充值前余额为零；owner 空余额提取和非 owner 提取均按预期回滚。
- 用户确认充值预览哈希
  `0x23215d98aa31aaec76dcec7cc90f7e3c17786db11cd74bfd1a9faec922b0a050` 后，已通过交易
  `0x75573a4f34835a8e02e406e0e27498e7ef5b454760aa5ee8f4cfe56e00e9b52f` 在区块
  `7946410` 转入精确 `10 PGA`。
- `pgpnode.pgachain.org`、`api.elastos.io/pg` 与 `newpgp.battlechicken.cn` 三个独立 RPC
  均通过部署/充值封装、runtime/owner/非代理、科学计数现价与真实余额测税验收；RouteFi
  三阶段结果为 `statusBits = 7`、`failedStage = 0`，全部 `eth_call` 前后余额保持精确
  `10000000000000000000 wei`。
- 正式 deployment/profile 已切换到 V2；旧 Handler 主币未提取。

### 0.8 X Layer V2 部署记录（2026-08-12）

- 用户确认部署预览哈希
  `0x1932505976ce2e365a6c596a942670301b9541c0e36d408d4cecbeaa84da5dd7` 后，X Layer V2
  已部署到 `0xd8E86f547dfD20328536F80db59aAE73D800037E`；部署交易为
  `0x7ecaa2f0bbebd3e0dc0f15c49f61880845d4ea2fc13df3a720115000379e74fc`，区块
  `67762002`。
- 已确认 chain ID 196、直接创建且 value 为零、部署账户/immutable owner 一致、
  creation/runtime 与本地固定编译产物一致、runtime 17,486 bytes、EIP-1967 implementation/
  admin/beacon 三槽均为零，充值前余额为零；owner 空余额提取和非 owner 提取均按预期回滚。
- 用户确认充值预览哈希
  `0x9219c20a234860a3f84a37d76ad294748fa4012fbd49253f539719b3378ea7bc` 后，已通过交易
  `0x20933d53c67bc22e4ff8e00cebcf10da7a3cd3ac652b119c892ea2b6386bd3eb` 在区块
  `67762165` 转入精确 `0.001 OKB`。广播后的原 RPC 在等待回执时出现 `block is out of range`
  错误，未重复发送；随后 X Layer 官方 RPC 与 OKX 公开 RPC 均确认同一笔交易成功、nonce
  为 `15`、空 calldata、目标地址与金额完全一致，合约余额为 `1000000000000000 wei`。
- 两个公开 RPC 的内部锚定现价门禁均通过；真实余额下 RouteFi 买入、卖出、转账三个测税
  阶段全部完成（`statusBits = 7`、`failedStage = 0`），全部 `eth_call` 前后合约余额保持不变。
- 正式 deployment/profile 已切换到 V2；旧 Handler 主币未提取。

### 0.9 六链前端统一切换记录（2026-08-12）

- BSC、Base、Ethereum、Arbitrum One、PGP 与 X Layer 的活动 Handler 地址已由各自旧地址
  切换到本计划 0.3–0.8 节记录的 V2 地址；正式 deployment manifest 与链级 README 同步更新。
- 六链 `priceFormat` 均切换为 `usd-scientific-v2`，前端按链选择对应的科学计数 ABI：BSC
  保留 `RouteFiContracts + PriceRequest[]` 入参，其余链继续使用 internal-anchor 入参。
- 每条链均提升独立 schema/cache 版本，避免旧 USD X18 缓存被 V2 解码路径误用；Handler
  测税 ABI、RouteFi 参数、交易合约与 approve spender 均未改变。
- 配置、价格解码、测税目标地址及链级 profile 回归已同步更新；类型、单测、构建、完整
  E2E 与只读链上复核均通过。切换 commit
  `7c50f95b86a68d87b38937914e79c296acd6489a` 已写入六份迁移快照。
- 六份迁移快照的提款状态均为 `pending-user-command`；本次未预览、签名或广播任何旧
  Handler 提取交易。

### 0.10 七链旧 Handler 提取执行记录（2026-08-13，已完成）

- 用户确认首轮七链完整预览后，总入口按 BSC、Base、Ethereum、Arbitrum、PGP、X Layer、
  Robinhood 顺序串行执行；私钥仅由对应 Node 子进程加载，未读取或输出 `.env` 内容。
- 首轮在 Arbitrum 签名前检测到实时 Gas 估算漂移，preview hash 不匹配后安全停止，未触碰
  后续三链。提取工具随后改为先校验 120% 缓冲估算不超过固定 `40000` Gas，再使用该上限
  生成稳定预览；用户明确确认剩余四链的新 preview hash 后才继续执行。
- 最终公开执行结果如下，所有 receipt 均为成功，且交易确认后对应旧 Handler 余额均回读为
  `0 wei`：

| 链 | 提取数量（wei） | 交易哈希 | 区块 |
| --- | ---: | --- | ---: |
| BSC | `2000000000000000` | `0xf7d3122816073f93a598866ef4cc1144b03167f5213dc0fa47d5d292c8d88076` | `115671612` |
| Base | `100000000000000` | `0x02cbd809e1b2d0a16aa1da17aa881ec88aaaa0e60db02315ab81f9efab0396df` | `49911759` |
| Ethereum | `100000000000000` | `0xcfc90cbe3c12b94f5dd6465cefc22807a61c972e918452615c44232dab0c7f7c` | `25745164` |
| Arbitrum One | `100000000000000` | `0x48410de2ced0897f96ac512809fc0b182e2e65491ea01989d7186394d1d591cc` | `494065999` |
| PGP | `10000000000000000000` | `0x03f55b6e9259abdfc8ea4d1fbc09109501d1570837de6005f99b5da4cab89ab9` | `7973850` |
| X Layer | `1000000000000000` | `0x4c11088ab0d59da91ebafb206bfe8ac013b5756f6d3dccd7ffb7712266ef8454` | `67844350` |
| Robinhood | `300000173103631` | `0x94834b1e88f71fdf5a3fccfa5e3014ad3789743889a32f66d8f6b53488cedb7b` | `35283800` |

- 七份迁移记录均已更新为 `completed`，并保存交易哈希、区块号、提取数量和链上区块时间；
  批量执行源码锁已恢复为关闭状态，已完成任务不会再次创建签名进程。

## 1. 范围与非目标

### 1.1 本次范围

| 链 | Chain ID | 主币 | 当前 Handler 源码 |
| --- | ---: | --- | --- |
| BSC | 56 | BNB | `ca/bsc/Handler.sol` |
| Base | 8453 | ETH | `ca/base/Handler.sol` |
| Ethereum | 1 | ETH | `ca/ethereum/Handler.sol` |
| Arbitrum One | 42161 | ETH | `ca/arbitrum/Handler.sol` |
| PGP | 860621 | PGA | `ca/pgp/Handler.sol` |
| X Layer | 196 | OKB | `ca/xlayer/Handler.sol` |
| Robinhood | 4663 | ETH | `ca/robinhood/Handler.sol` |

### 1.2 明确不做

- 不修改 RouteFi QuoteEngine、交易合约、approve spender 或授权管理配置。
- 不改变交易报价、路由选择、minOut、滑点、授权和交易提交逻辑。
- 不把 Handler 展示价格用于交易执行、安全判断、借贷、清算或授权金额。
- 不更换 `.env`、不迁移私钥、不输出私钥或带密钥的 RPC URL。
- 不在准备阶段调用旧 Handler 的主币或 ERC-20 提取方法。
- 用户本次只要求未来提取旧 Handler 主币；旧 Handler 中可能存在的 ERC-20 不在执行范围，
  如需提取必须另行明确授权。
- 不顺手重构与本次精度迁移无关的前端或合约代码。

## 2. 已锁定的预充值金额

“充值金额同之前 Handler 合约里设定的值”解释为：新 Handler 的充值金额必须等于当前
对应链 `Handler.sol` 中的 `PREFUNDED_TAX_SIMULATION_AMOUNT`，并与前端 Handler profile
的 `taxSampleWei` 完全一致；不是复制旧合约地址在某个时刻可能多于样本额的总余额。

| 链 | 合约固定样本额 | `taxSampleWei` | 新 Handler 充值金额 |
| --- | ---: | ---: | ---: |
| BSC | `0.001 ether` | `1_000_000_000_000_000` | `0.001 BNB` |
| Base | `0.0001 ether` | `100_000_000_000_000` | `0.0001 ETH` |
| Ethereum | `0.0001 ether` | `100_000_000_000_000` | `0.0001 ETH` |
| Arbitrum One | `0.0001 ether` | `100_000_000_000_000` | `0.0001 ETH` |
| PGP | `10 ether` | `10_000_000_000_000_000_000` | `10 PGA` |
| X Layer | `0.001 ether` | `1_000_000_000_000_000` | `0.001 OKB` |
| Robinhood | `0.0001 ether` | `100_000_000_000_000` | `0.0001 ETH` |

执行时必须再次从源码和 profile 交叉读取这两个公开值。两者只要不一致，就停止充值并先
修复配置；不得自行选一个值继续。Gas 由部署钱包另付，不能从上述目标充值金额中扣除。

## 3. 密钥与交易安全边界

### 3.1 `.env` 使用规则

后续执行允许部署/充值进程通过 `node --env-file=ca/<chain>/.env` 在进程内加载私钥和
RPC 配置，但人工与代理均不得读取或展示 `.env` 内容。具体禁止：

- 禁止用 `Get-Content`、`type`、`rg`、编辑器预览或同类命令查看 `.env`。
- 禁止输出 `process.env`、环境变量列表、私钥派生中间值或完整 RPC URL。
- 禁止把私钥放进命令行参数、源文件、JSON、Markdown、日志、测试快照或 Git 提交。
- 禁止把未脱敏的异常对象、签名请求或完整 calldata 直接打印到终端。
- 私钥只在目标 Node 进程内用于签名；进程结束后不得写入临时文件或缓存。

可以输出的审计信息仅限公开数据：链 ID、校验和地址、合约字节码哈希、交易哈希、区块号、
金额、Gas 估算、receipt 状态和不含凭据的浏览器链接。

### 3.2 每笔状态变更的硬门槛

部署、充值和旧余额提取均为独立的链上状态变更。每一笔发送前都必须：

1. 从 RPC 读取并核对实际 chain ID。
2. 对所有地址执行 EIP-55 校验，确认目标地址存在预期字节码。
3. 从链上读取旧/新 Handler 的 `owner()`，确认与本次签名账户一致。
4. 显示目标链、发送方、接收方、方法、精确金额、Gas 估算和余额变化预期。
5. 获得用户对该笔交易的明确确认；不能把一条链的确认复用到下一条链。
6. 等待 receipt 成功并做链上回读后，才进入下一笔。

任何 chain ID、owner、地址、字节码、余额、Gas 或 nonce 异常都必须停止，不能自动换链、
自动重试发送或扩大授权范围。

## 4. 迁移前先准备旧 Handler 主币提取

### 4.1 必须先冻结旧部署身份

现有 Base、Ethereum、Arbitrum、PGP、X Layer、Robinhood 提取脚本会读取各链可变的
`deployments/*-mainnet.json`；前端/部署清单切换到新 Handler 后，该文件会指向新地址。
因此在修改任何当前部署清单前，必须生成一份只包含公开信息的迁移快照，至少记录：

- 链名和 chain ID；
- 旧 Handler 的 EIP-55 地址；
- 旧 Handler 部署交易哈希、runtime 哈希和 owner；
- 当时主币余额和读取区块号；
- 新 Handler 地址，部署完成前保持 `null`；
- 后续前端切换 commit、充值交易哈希和最终提取交易哈希槽位。

迁移快照一经审阅不得被新部署覆盖。提取脚本必须明确读取该快照的“旧 Handler”字段，
不能继续把可变的当前部署地址当作旧地址。

### 4.2 现有脚本需要加固后才算“准备完成”

项目已有七条链的提取脚本与单测，但当前脚本在参数校验通过后会直接广播交易。因此只做
代码审查或运行单元测试，绝不运行 `withdraw:*` 命令。加固目标为：

- 默认只生成公开的预览摘要，不创建 wallet client、不签名、不广播。
- 只有同时提供 `--execute` 和完全匹配的 `--confirm-handler <旧地址>` 才允许发送。
- BSC 从当前 `.env` 中的可变 `HANDLER_ADDRESS/CONFIRM_WITHDRAW` 模式迁移为与其余链一致的
  迁移快照 + 显式参数确认，避免前端切换后地址含义混乱。
- 只允许 `--native`；本计划不调用 `--token`。
- 提取接收地址固定为链上 `owner()`，不允许命令行覆盖。
- 先估算 Gas，确认余额大于零，并在发送前再次读取余额和 nonce。
- 单测必须证明：缺少 `--execute`、确认地址不匹配、owner 不匹配、chain ID 不匹配、余额为
  零、字节码不匹配时均不会调用广播接口。

加固后的待执行命令模板如下；这里只记录，不在准备阶段运行：

```text
pnpm run withdraw:handler-bnb -- --native --confirm-handler <BSC旧Handler> --execute
pnpm run withdraw:handler:base -- --native --confirm-handler <Base旧Handler> --execute
pnpm run withdraw:handler:ethereum -- --native --confirm-handler <Ethereum旧Handler> --execute
pnpm run withdraw:handler:arbitrum -- --native --confirm-handler <Arbitrum旧Handler> --execute
pnpm run withdraw:handler:pgp -- --native --confirm-handler <PGP旧Handler> --execute
pnpm run withdraw:handler:xlayer -- --native --confirm-handler <XLayer旧Handler> --execute
pnpm run withdraw:handler:robinhood -- --native --confirm-handler <Robinhood旧Handler> --execute
```

模板中的地址只能在执行时由已验真的迁移快照填入，不能手输猜测或从聊天记录复制。

## 5. Handler 高精度现价设计

### 5.1 问题边界

现有内部锚定 Handler 在中间计算和 ABI 返回阶段使用 `priceUsdX18`。当真实价格小于
`1e-18 USD` 时，即使池子和报价均有效，也可能在整数除法中变成 `0`。Robinhood 上
上述 `decimals = 0` 的 Monkey 代币是必须覆盖的动态行情回归样本。

把精度从 X18 简单扩大到固定 X36 只能延后边界，不能彻底消除同类问题。因此新版本不得
只用另一个固定小数位整数替换 X18。

### 5.2 新 ABI 的必备性质

建议新增 `getTokenPricesV2`，使用“无符号有效数字 `mantissa` + 有符号十进制指数
`exponent10`”表示 USD 价格：

```text
priceUsd = mantissa × 10 ^ exponent10
```

最终 Solidity tuple/struct 名称可在实现审查时按现有风格确定，但必须满足：

- 任何可由有效池状态计算出的正价格，返回的 `mantissa` 必须大于零。
- 计算过程中先保留比例关系，使用有界的 full-precision `mulDiv`、约分和十进制归一化，
  不得先转成 X18 再生成科学计数法。
- 明确限定并测试 `mantissa` 有效位数、`exponent10` 范围、舍入方向和溢出行为。
- 保留 `status`、`source`、`quoteSpotDeviationBps` 等现有质量信息；无效状态不能伪装成零价。
- 旧 `getTokenPrices` 暂时保留用于回滚和部署对比，但新前端只消费 V2。
- BSC 现有 `priceMode: legacy` 与另外六条链的 `internal-anchor` ABI 不同，必须分别适配，
  不能通过强制共用旧参数结构破坏 BSC 的池类型和 RouteFi 参数校验。
- ABI、返回值大小、每批最多 20 项的限制和 Gas 必须纳入测试。

### 5.3 前端表示与展示规则

- 解码后用 `bigint` 与十进制指数保存，缓存中不得转为 JavaScript `number`。
- 格式化边界才生成普通小数或科学计数法；真实正价格不得显示成误导性的 `$0`。
- 原有状态、来源和质量拒绝逻辑保持不变，只有 `status === OK` 的结果可展示为价格。
- 升级 Handler schemaVersion 和价格缓存 schema；旧 X18 缓存不得命中新 V2 地址。
- 价格继续只用于展示、排行榜、风险信息和未来持仓市值，不进入报价、minOut、授权或提交。

## 6. 实现与离线验收

在读取任何部署私钥之前完成以下工作：

1. 为七份 Handler 实现 V2 价格返回和精度安全计算。
2. 复用现有状态、来源、Oracle、Sequencer、RouteFi、V2/V3/V4 与质量检查逻辑。
3. 更新各链 harness、安全验证脚本、ABI 形状断言和 runtime 大小门禁。
4. 新增至少以下测试向量：
   - `decimals = 0`、真实价格约 `5e-29 USD`，必须返回 `OK` 且 `mantissa > 0`；
   - 6、8、9、18 decimals 的常规稳定币和普通代币；
   - 极大/极小储备比例、反向 token 顺序、V2/V3/V4 路径；
   - Oracle 失效、池读取失败、路由无效、质量偏差过大；
   - 批量中单项失败不污染其他结果；
   - 旧 ABI 回归与测税、owner、提取权限不变。
5. 固定编译器和现有优化参数，保存 creation/runtime 哈希与 ABI diff。
6. 完整运行合约单测、前端单测、TypeScript、lint 和构建；此阶段不加载 `.env`。

只有离线门禁全部通过，才进入链上部署准备。

## 7. 逐链部署与充值

### 7.1 部署前检查

为每条链生成独立的公开部署摘要，包含：

- 目标链与 chain ID；
- 预期部署账户地址及旧 Handler 链上 owner；
- 编译器、optimizer、viaIR、creation/runtime 哈希和合约大小；
- 预计部署 Gas、账户公开余额和 nonce；
- 本链新 Handler 固定预充值样本额；
- 本链 RouteFi QuoteEngine/SwapExecutor 参数只作为调用参数，不写入不可变错误地址。

不得从一条链复制 nonce、Gas 或地址到另一条链。部署前通过只读 RPC 验证网络和余额，
然后按第 3.2 节逐笔请求确认。

### 7.2 新部署首次验收

部署成功后、充值前先验证：

- receipt 成功，`contractAddress` 与预计算/记录地址一致；
- 链上 runtime 与本地编译产物（处理 immutable 后）一致；
- `owner()` 是本次部署账户；
- EIP-1967 等代理槽为空，本次仍为非代理部署；
- 非 owner 无法提取，零余额提取按预期失败；
- Oracle/Sequencer 与至少一个标准代币现价的只读调用正常；
- 新 V2 对极小价格样本不再返回假零。

任一项失败，不充值、不更新部署清单、不切前端。

### 7.3 精确充值

首次验收通过后，按第 2 节表格逐链转入精确金额。每条链单独发送、单独确认、单独等待
receipt，禁止一键跨链批量广播。充值后必须回读新 Handler 主币余额，结果必须等于目标
充值金额；如部署后已有意外余额，停止并解释差异，不能继续补到一个猜测值。

### 7.4 真实余额门禁

充值后使用真实余额而非 state override 完成：

- 标准代币现价；
- Robinhood 指定极小价格回归代币；
- RouteFi routed tax 的买入、卖出、转账三阶段模拟；
- 各链支持范围内的独立测税；
- 多 RPC 一致性、Oracle/Sequencer、owner、提取权限和非代理检查；
- 调用前后新 Handler 链上余额不变，证明 `eth_call` 没有真实消费预充值。

七条链各自通过后，才可把新地址标记为“可接入前端”。

## 8. 前端接入是提取旧余额前的强制步骤

### 8.1 切换内容

默认仍是在待迁移链全部部署、充值并验收通过后统一接入；但第 0.1 节已授权 Robinhood
单链试点先独立完成接入。每次接入均执行以下内容：

1. 将新旧地址和部署交易记录写入各链迁移快照。
2. 更新各链正式 deployment manifest 与 Handler profile 地址。
3. 更新 ABI、V2 解码类型、价格客户端和错误/状态映射。
4. 提升每条链 `schemaVersion` 与相关缓存版本，隔离旧 Handler/X18 缓存。
5. 更新验证脚本中的部署指纹、owner、runtime、充值交易和预期地址。
6. 保留旧 Handler 地址在迁移快照和回滚配置中，不覆盖、不丢失。

除 Robinhood 试点这一已明确批准的例外外，不做某条链先上线、其他链仍使用旧 ABI 的
生产混合状态。

### 8.2 前端验收

至少完成：

- TypeScript、lint、单元测试、生产构建和完整 E2E；
- 七条链均确认网络请求目标为新 Handler；
- 常规价格与升级前结果在允许误差内；
- 极小正价格显示为非零小数或科学计数法；
- 价格 unavailable/error 状态保持原有降级，不影响交易报价和提交；
- 测税、风险检测、节目单、余额、授权、交易按钮状态和缓存切链无回归；
- 生产构建中不再静态引用旧 Handler 作为当前地址。

验收记录必须包含前端切换 commit、构建结果和每条链的新 Handler 地址，但不得包含任何
环境变量或签名材料。

## 9. 强制停点：等待用户提取命令

第 8 节完成后，任务必须停在以下状态：

- 前端已使用并验证新 Handler；
- 新 Handler 已按固定样本额充值；
- 旧 Handler 地址、余额和提取命令已冻结并复核；
- 旧 Handler 主币仍在原合约中；
- 没有发送任何旧 Handler 提取交易。

每条链完成上述停点后，把其旧 Handler 主币任务登记到
`scripts/tmp/withdraw-old-handler-native-batch.mjs`。在七条链全部完成前，批量执行源码锁
必须保持关闭。未收到用户在七链全部完成后的清晰统一执行命令前，即使所有脚本和参数均
已准备好，也不得执行第 10 节。

## 10. 收到命令后的旧 Handler 主币提取

1. 七链全部完成迁移后，重新读取各链迁移快照、chain ID、旧 Handler runtime、owner 和
   当前主币余额，并确认正式构建均指向新 Handler。
2. 通过暂存区总入口串行生成七链新鲜预览，展示每条链完整旧地址、金额、方法、Gas、nonce
   和 preview hash；任何异常都不得解除源码锁。
3. 获得用户针对完整七链预览的明确统一执行命令后，才允许解除批量执行源码锁，并要求
   完整链清单确认和每条链各自的新鲜 preview hash。
4. 总入口逐链串行调用加固后的 native 提取脚本；禁止并行广播。任一链失败立即停止，不
   触碰后续链。
5. 每笔等待 receipt，确认该旧 Handler 余额归零、owner 收到相应主币后，才进入下一链。
6. 把每条链交易哈希、区块号、提取数量和结果分别写回公开迁移记录。

如果任何链的前端仍指向旧 Handler、旧地址字节码不匹配、owner 不一致或余额异常，该链
必须跳过并停止排查，不能继续尝试其他提取方法。

## 11. 回滚方案

- 旧 Handler 在前端切换和新版本验收期间保持原余额，因此可通过恢复旧 profile 地址和
  旧 ABI 快速回滚。
- 新 Handler 不采用代理升级；有问题时不修改链上代码，部署修正版并重新走完整门禁。
- 前端切换失败时只回滚前端地址/schema，不得提取旧余额。
- 一旦某条链旧 Handler 主币已提取，该链的旧 Handler 测税能力可能不再完整；此后若需
  回滚，必须先经过用户确认重新充值，不能自动操作。
- 所有新旧地址、runtime 哈希、部署/充值/提取交易哈希和前端 commit 保留在公开迁移记录，
  便于审计，绝不记录秘密。

## 12. 完成标准

只有同时满足以下条件，整个迁移才算完成：

- 七条链 V2 精度测试和现有 Handler 安全/测税回归全部通过。
- Robinhood 极小价格样本返回有效非零价格，其他链同类小数不再受固定 X18 下限影响。
- 七个新 Handler 均为正确链上的非代理合约，owner、runtime 和部署 receipt 已验证。
- 七个新 Handler 的真实主币余额分别等于第 2 节设定值。
- 前端七链 profile、ABI、schema/cache 均已切到新 Handler，完整检查通过。
- 旧 Handler 主币只在前端切换完成且用户明确下令后才被逐链提取。
- `.env` 内容、私钥、带凭据 RPC URL 从未出现在终端输出、文档、Git diff 或日志中。

## 13. 本计划自身不构成链上授权

本文件只固定未来工作顺序、金额和安全边界。提交本文件不会授权任何部署、充值或提取
交易。所有链上操作仍需在对应执行阶段由用户明确下令，并遵守逐笔确认与验收门槛。
