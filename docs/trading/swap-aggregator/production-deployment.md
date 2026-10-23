# 新聚合 Swap：正式主入口同地址部署

状态：当前七条 EVM 链均已部署同址主入口、回读核验并切换前端配置；静态站点版本独立核验。各链部署范围与清单见 [Robinhood](README.md)、[Ethereum](ethereum.md)、[Base](base.md)、[Arbitrum](arbitrum.md)、[BSC](bsc.md)、[X Layer](xlayer.md)、[PGP](pgp.md)。

- CA 部署钱包与主入口管理员：`0xdec8f2B562F9c3830cbe1E43c1cbf66029298E1e`。
- 当前同址部署冻结 nonce：`0`；主入口地址：`0x650942A36cB611a50a8d518af301bb5220fFFAbc`；授权检测名称：`MuskSwap交易路由合约 V4`。
- 同址事实源：[router-v4.json](../../../ca/swap/shared/deployments/router-v4.json)；完整回执与角色记录：[Robinhood](../../../ca/swap/robinhood/deployments/robinhood-production-v1.json)、[Ethereum](../../../ca/swap/ethereum/deployments/ethereum-production-v1.json)、[Base](../../../ca/swap/base/deployments/base-production-v1.json)、[BSC](../../../ca/swap/bsc/deployments/bsc-production-v1.json)、[Arbitrum](../../../ca/swap/arbitrum/deployments/arbitrum-production-v1.json)、[X Layer](../../../ca/swap/xlayer/deployments/xlayer-production-v1.json)、[PGP](../../../ca/swap/pgp/deployments/pgp-production-v1.json)。后续新增链沿用已冻结 nonce，不能因已有完成链而改用 nonce 1。

## 范围与钱包

正式交易主入口 `SwapExecutor` 在 BSC（56）、Ethereum（1）、Base（8453）、Arbitrum（42161）、PGP（860621）、X Layer（196）、Robinhood（4663）保持同一地址。用户已确认 BSC 采用补充官方扣款记账的实现变体，独立核验创建/runtime 哈希，不要求不同链字节码相同。其余合约允许各链地址不同；Solana 不在范围内。

| 合约/用途 | 部署密钥 | 跨链同址要求 |
| --- | --- | --- |
| 正式 `SwapExecutor`，即用户授权的交易路由主入口 | `CA_PRIVATE_KEY` | 必须一致，包括重新部署 Robinhood 正式主入口 |
| 所有开发、测试合约，包括测试主入口 | `PRIVATE_KEY` | 不要求 |
| `CandidatePools`、`FixedRouteQuoter`、`PathQuoter`、`LayeredPathQuoter`、`FastPathQuoter` | `PRIVATE_KEY` | 不要求 |
| Uniswap V2/V3/V4、Pons V2、Flap 等交易适配器 | `PRIVATE_KEY` | 不要求；用户无需向适配器授权，适配器绑定本链正式主入口 |
| `MarketLens`、`PoolClassifier`、`TokenPriceLens`、各协议 Reader、`TaxSimulator` | `PRIVATE_KEY` | 不要求；正式启用仍须验证依赖与能力 |

- 普通交易的 `approvalSpender` 指向 `SwapExecutor`，见 [quote-source.ts](../../../src/ecosystems/evm/domains/swap-aggregator/quote-source.ts)、[final-quote.ts](../../../src/ecosystems/evm/domains/swap-aggregator/final-quote.ts)；BSC FourMeme 受限币卖出按官方要求授权 TokenManager，交易 target 仍为主入口。适配器执行受 `AdapterBase.onlyExecutor` 限制。
- `PRIVATE_KEY` 同时用于开发验证和非授权合约的正式部署。`CA_PRIVATE_KEY` 仅用于验证通过后的正式授权主入口部署，不用于试错；缺失时禁止回退使用 `PRIVATE_KEY`。
- 部署程序按合约角色选择密钥，正式清单独立保存；Robinhood 使用 `--production`，Ethereum 使用独立正式部署入口。不能简单规定“production 全部使用 CA_PRIVATE_KEY”。以后新增用户授权入口时，明确纳入同址清单再部署。
- 密钥只由本机程序加载使用，不读取或展示环境文件内容，不把实际值写入日志、命令行、清单、文档或前端。预览仅显示公开地址与必要链上结果；核对两个钱包地址不同。
- 正式主入口管理员默认显式传入 CA 钱包地址；`TaxSimulator` 管理员默认使用其 PRIVATE_KEY 部署钱包，单独记录，不能自动继承主入口管理员。部署人、管理员和绑定的主入口分别验证；收费地址和收费规则不因换钱包而改变。

## 主入口地址方案

采用现有普通 **CREATE**：同一 CA 部署钱包在各链使用相同 nonce 创建 `SwapExecutor`，获得相同地址。各链包装币、收费币等构造参数可以不同。不再引入 CREATE3 部署工厂、盐值体系或业务升级代理。

- 首次正式部署以新钱包 nonce `0` 为预期值，但必须先查链确认；不把“新钱包”当作 nonce 已验证。向该钱包充值不会消耗收款钱包 nonce。
- 正式主入口完成部署前，CA 钱包避免在该链发送无关交易。所有签名分别绑定 chainId，不跨链重放交易。
- 地址一致只解决部署身份，不代表实现兼容或配置正确。逐链核验 EVM 能力、构造参数、管理员、runtime 和收费配置。当前实现使用 transient storage，不能假设全部链都已支持。
- 更换主入口实现需要新一轮共同 nonce 和新统一地址；不原地修改既有不可升级主入口。查询合约、适配器更新不要求更换主入口或用户重新授权。

### nonce 不一致时的强制停止规则

1. 每轮正式预览、恢复部署及实际签名前检查 chainId、CA 钱包地址、latest/pending nonce、已记录交易和目标地址代码。除第 5 项已核验的完成链外，任意与本轮预期不一致、冲突或未知广播结果均停止，不自动补 nonce，不跳到下一 nonce 继续部署。
2. 对尚未部署的全新一轮，先确认各链没有待处理交易；共同目标 `N = max(各链 latest nonce)`。若已冻结的目标更高则保留较高值。逐链所需补交易数为 `N - latestNonce`，报告中必须列出链名、latest、pending、目标 N、补交易笔数及阻断原因。
3. 提示用户由 CA 钱包在对应链操作这些交易；每笔上链发送交易消耗一个 nonce，执行回滚也会消耗。不要把收款充值当作补 nonce，不引导重复发送相同 nonce。用户操作后重新读取链上结果、核验目标地址并生成预览，不能仅凭用户说已完成便广播。
4. `pending != latest` 或某 RPC 的 pending 不可靠时，先提示确认/处理已有交易。此时补交易笔数只能标为待确认，不能将待确认交易再计算成需要新增的交易。
5. 部分链已成功部署时，核验其原定 nonce、部署回执、地址、代码及配置，作为已完成项跳过；该链钱包已增长的 nonce 不参与未完成链的补齐计算。未完成链仍以本轮已冻结 N 为目标。
6. 未完成链若已用掉 N（包括创建交易上链失败），补交易不能恢复旧 nonce 或原地址。立即停止，说明需重新规划共同 N、新地址及已成功链需要重部署的影响；不能只让失败链改用 N+1。由用户处理并确认新一轮方案后再执行。

示例：尚未开始正式部署，三条链 latest/pending 分别为 `0/0、3/3、1/1`，共同目标 N 为 `3`，分别提示补 `3、0、2` 笔。补齐后用于部署交易的 nonce 是 `3`，部署确认后钱包 nonce 才变为 `4`。

## 依赖与部署工具

- Ethereum/Base/BSC/Arbitrum 共用 `ca/swap/shared/{evm-deployment,preview,deploy,generate-frontend}.mjs`，链目录提供参数、额外绑定与命令入口。Base 额外核对 L1/Operator 费用上限；BSC 验证主入口实现变体及扩展协议绑定。共享工具不改变已部署链的代码或地址。

- 非授权合约继续由 `PRIVATE_KEY` 按本链实际 nonce 普通部署，不补齐跨链 nonce。对应地址记录到各链正式清单，前端按链读取。
- 无正式主入口绑定的现有候选/市场读取合约，经源码、代码与配置核验后可以复用。`FixedRouteQuoter`、`PathQuoter`、交易适配器和 `TaxSimulator` 的不可变引用必须绑定正式主入口及对应正式报价器，不能将绑定旧测试入口的实例直接混入正式清单。
- 部署顺序：正式主入口 → 固定报价 → 路径报价；适配器在主入口和协议依赖就绪后部署；测税合约在主入口、固定报价就绪后部署。候选与独立 Reader 可先行；MarketLens → PoolClassifier → TokenPriceLens 保留现有依赖顺序。
- `ca/swap/robinhood/scripts/deploy.mjs --production` 使用共享的 `ca/swap/shared/production-router.mjs` 做钱包角色及全链 nonce 检查；正式部署实现位于 `scripts/lib/deploy-production.mjs`。预览摘要绑定地址、构造参数、nonce、runtime、Gas 上限及测税储备；签名哈希先落盘再广播，未知回执不重复签名。
- `deployer`、`owner`、`executor` 分别记录与验证；Robinhood 新主入口使用 CA 钱包，其他八个新实例使用 PRIVATE_KEY 钱包。复用候选及七个市场 Reader/Lens，重新部署两个报价器、五个适配器及 TaxSimulator；新测税储备为 0.001 ETH，旧合约的 0.001 ETH 已退回原充值钱包，回执见 `robinhood-tax-simulator-v1.json` 的 `reserveWithdrawal`。
- Robinhood 清单入口集中于 `scripts/lib/deployment-files.mjs`：核心 v10、市场 v3、测税 v2。只有整套回读核验成功才生成这些清单；前端据此同步生成地址、ABI 和 revision。
- Ethereum 入口为 `ca/swap/ethereum/scripts/deploy.mjs`；部署角色、运行时、协议绑定、费用及储备均核验通过后才由 `generate-frontend.mjs` 生成映射。命令及合约范围见 [Ethereum 接入](ethereum.md)。

在仓库根目录执行，程序正常加载配置但不显示密钥：

```powershell
node --env-file=ca/.env ca/swap/robinhood/scripts/deploy.mjs --production --rpc https://robinhood-rpc.publicnode.com
node --env-file=ca/.env ca/swap/robinhood/scripts/deploy.mjs --production --execute --preview-hash <已确认摘要> --rpc https://robinhood-rpc.publicnode.com
node ca/swap/robinhood/scripts/deploy.mjs --production --verify --rpc https://robinhood-rpc.publicnode.com
```

## 执行与验收

1. 先用 `PRIVATE_KEY` 完成合约和部署工具测试：密钥角色选择、nonce 不一致停止、补齐笔数、pending 隔离、失败消耗 nonce、超时查回执、部分链恢复和新旧入口绑定。
2. 核验全部目标链的操作码、代码大小、协议依赖和链级参数，完成 EI/EO、收费退款、适配器、查询及辅助接口验证；不支持的链先完成兼容实现，不仅检查地址可预测。
3. 正式预览列出每个角色的部署人、管理员、地址、nonce、构造参数、预期 runtime、费用和测税储备；按已授权范围部署。未知交易状态先核实，不能重复签名冒充重试。
4. 各链正式 `SwapExecutor` 地址逐项一致；其余角色按各链清单核验地址和绑定，不做跨链地址相等断言。只有核验完成的角色可启用，不能因为使用 PRIVATE_KEY 部署而跳过正式验收。

## 前端边界

- 钱包变量仅属于本机部署工具，前端、Worker 和公共 UI 不接触两套密钥。钱包分工调整本身不改变前端业务流程。
- 正式启用时由已核验清单生成本链主入口、查询合约和适配器地址及部署 revision，处理旧缓存/迟到结果；原 ABI 不变时不改调用格式。历史授权、交易记录和待确认交易继续按原地址归属处理。
- 授权检测从 `swap-aggregator/deployments/index.ts` 读取当前链的主入口，与交易配置共用地址，不导入协议配置或 ABI。用户须授权新主入口，旧地址的 allowance 不会转移；不改公共 UI 或其他链授权名称。
- 当前分支七条 EVM 链均已启用新模式；PGP 使用 Shanghai 兼容实现与纯本地 V2 候选。后续新增链仍需链级来源/协议配置和引擎接入验证，不能仅凭主入口同址推断兼容。
