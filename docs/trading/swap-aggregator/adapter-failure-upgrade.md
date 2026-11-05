# 适配器失败腿定位升级

状态：七条链的 36 个适配器已部署并核验，六链后端已发布；前端项目地址、协议映射及缓存修订已同步，静态站点仍需单独打包发布。主入口、授权地址及收费配置未变。

## 修复边界

- V2 的 FstSwap、Uniswap、Potato/DYOR、PGP 部署已升级到支持 `LegExecutionFailed` 的版本；BSC 当前 Pancake V2 与本次编译 runtime 一致，继续复用。
- V3、Pancake V3、Algebra、V4、Infinity CL/Bin、Metric、Pons/Flap/FourMeme/OpenFour/Cheese/Genius 使用统一单腿错误；签名、精确身份及未知错误处理见[错误规范](errors.md#失败腿定位与恢复)。主入口仍透传，结算、收费币、费率及用户授权地址不变。
- 后端继续在现有 Layered 批量调用内执行逐腿探测、排除确定失败腿、比较替代路线。`LegProbeQuoter` 是 `eth_call` 临时代码覆盖，构建时嵌入后端；无需部署它或更换 LayeredPathQuoter。没有足够供款/真实账户授权时仍为未知，不能宣称该腿一定可执行，也不能误删它。
- 六链快报和完整报价均进入后端执行探测流程；探测结果为未知不等于执行已验证成功。BSC 旧合约快报原已这样处理；其他五链 FastPathQuoter 的数学报价现在作为候选，在既有 ProbeClient 中校验后发布，增加一次快报报价/执行校验 RPC。相同路线由完整来源再次到达时去重，不重新校验。PGP 保持原本地模式。
- 不修改公共 UI；前端错误解析增加统一错误的原始原因解码。v3 不恢复客户端自动失败重查；PGP 的 V2 本地临时排除继续生效。

## 按链范围

| 链与核验清单 | 已替换数量 | 范围 |
| --- | ---: | --- |
| [BSC](../../../ca/swap/bsc/deployments/bsc-adapter-failures-v1.json) | 13 | Uni V2/V3/V4、Fst V2、Pancake V3、Infinity CL/Bin、Four/OpenFour/Cheese/Flap/Genius、Metric；复用现有 Pancake V2 |
| [Ethereum](../../../ca/swap/ethereum/deployments/ethereum-adapter-failures-v1.json) | 4 | Uni V2/V3/V4、Metric |
| [Base](../../../ca/swap/base/deployments/base-adapter-failures-v1.json) | 3 | Uni V2/V3/V4 |
| [Arbitrum](../../../ca/swap/arbitrum/deployments/arbitrum-adapter-failures-v1.json) | 3 | Uni V2/V3/V4 |
| [X Layer](../../../ca/swap/xlayer/deployments/xlayer-adapter-failures-v1.json) | 6 | Uni V2/V3/V4、Potato V2、DYOR V2、Algebra |
| [Robinhood](../../../ca/swap/robinhood/deployments/robinhood-adapter-failures-v1.json) | 6 | Uni V2/V3/V4、Pons V2、Flap、Metric |
| [PGP](../../../ca/swap/pgp/deployments/pgp-adapter-failures-v1.json) | 1 | PGPSwap V2，保留 Shanghai 构建及本地报价 |

所有适配器使用 `PRIVATE_KEY` 部署；本轮不使用 `CA_PRIVATE_KEY`，不改同址交易主入口，不转入储备资金。不启用当前未注册的 Alias Router。

## 验证与发布

- `node --test ca/swap/shared/test/adapter-failures.test.mjs`：EI/EO、嵌套 V3、Router/Metric/内盘身份、错误匹配、付款失败、回滚以及后端选择替代池。
- `node --import ./backend/candidate-service/node_modules/tsx/dist/loader.mjs ca/swap/shared/validate-fst-failures.mjs`：用户指定的 FstSwap 失败样本；`--control` 对照正常 FIST 池，同区块比较新旧 EI/EO 数量、BNB/USDT 买卖、Gas 和探测结果。不签名、不广播。
- 上述工具加 `--deployed` 使用本次核验清单中的实际链上适配器，不覆盖适配器代码；失败样本与正常对照分别保存，不覆盖部署前证据。
- `node --import ./backend/candidate-service/node_modules/tsx/dist/loader.mjs ca/swap/shared/preview-adapter-failures.mjs`：读取当前部署映射、构造参数、依赖代码、钱包 nonce/余额，逐链估算费用；`--chains 56` 可限定链。该工具无发送交易能力。
- `ca/swap/shared/deploy-adapter-failures.mjs` 复用逐笔交易日志，广播前记录已签名交易的哈希，超时恢复先核验原交易，不自动补 nonce 或重复发送。使用已确认的[公开预览](../../../ca/swap/shared/deployments/adapter-failures-v1-preview.json)及摘要 `0x4697f84972efb9c3ca188a1813445c5fe267a8227dbcb5ad77f91f1234ec4687`；`--verify --sync --preview <预览文件> --preview-hash <摘要>` 只核验并同步地址，不签名或广播。原预览不可用于新增部署。
- 部署前重新核对预览中的 nonce、费用及构造绑定；部署后核验 receipt、runtime、executor/协议绑定，再同步前后端配置及部署修订。缓存按部署修订隔离旧路线，不能只替换浏览器地址而让后端仍使用旧适配器；池来源数据库无需清除。
- 覆盖实际执行模拟的链上样本是 BSC。七链均核验回执、runtime、协议绑定和主入口收费配置，六链公网普通币报价返回当前适配器；不等同于所有链、所有池的实盘验收。
- 支付币是 ERC20 时，首腿保留真实账户的付款角色：余额或授权不足即为未知，不能据此排除池。用户提供的 FstSwap 样本在有供款的 EI/EO 模拟中被准确排除；无余额/授权账户的 USDT 首腿仍可能返回数学报价，BNB 方向的公网报价已改走其他 Pancake 池。不能把未知报价描述为执行已验证，也不为绕过此边界伪造用户 ERC20 余额或授权。
