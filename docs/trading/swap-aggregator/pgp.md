# PGP 新交易模式

PGP（860621）仅使用 PGPSwap V2。九个合约已部署并核验，当前分支已启用新交易模式；静态前端尚未发布。公开地址、交易回执与费用见 [部署清单](../../../ca/swap/pgp/deployments/pgp-production-v1.json)。

## 交易与候选

- 保留 EI/EO、最多四跳、子母币限制、缓存固定路线重报、统一市价和测税；公共 UI 不改。
- 配置入口：`domains/swap-aggregator/config/pgp.ts`、`features/swap/modes/swap-aggregator/config/pgp.ts`。PGP 使用 `localOnly`，不订阅 Worker，不请求池来源 API。其他链来源流程不变。
- 中转币沿用 PGA/WPGA、FIST、BTCD；候选范围复用本地端点/常用币配对规则。PGPSwap 手续费为 30 bps。
- Factory 为 `0x0f7a4ebda3e4b70493bc7b10e77299e4a0ef8681`，使用 CREATE 建池，不能使用 Uniswap V2 CREATE2 公式。`readV2Pairs(factory,pairs,cursor)` 在一次链调用内查 `getPair` 并读取储备；返回池地址、快照、下一游标。前端复用连通性、固定腿及零储备过滤，再批量报价完整路线。
- 快照随报价重新读取；不把历史储备当成静态池身份。常用币样本候选一次 RPC、路径报价一次 RPC；缓存路线金额重报一次 RPC。辅助价格/测税依照原公共流程独立触发。

## PGP 兼容边界

- 本次实测 RPC 支持 PUSH0、`eth_call` 状态覆盖，不支持 TSTORE/TLOAD、MCOPY。PGP 编译目标为 Shanghai；主入口、路径报价和适配器锁改用普通存储，正常返回显式清理，回滚恢复交易前状态。转换仅在 PGP 编译入口进行，不更改其他链的 Cancun 源码行为。
- 市价沿用原 Handler 对 BTCD/USD 的结构、流动性与偏差核验，通过 `TokenPriceLensPgp` 接入统一接口。BTCD=1 USD 是原有计价约定，不是新增独立预言机；验证失败不伪造价格。
- 节点 `eth_estimateGas` 只接受交易对象，不能带状态覆盖。部署预览用 `eth_call` 状态覆盖二分寻找可成功 Gas 上界（精度 10,000 Gas），再应用公共预算余量；真实广播前仍以节点实际 `estimateGas` 检查。
- 节点传统交易回执不返回 `effectiveGasPrice`，部署费用使用已核验交易的固定 `gasPrice`；动态费率交易缺少实际 Gas 价格时不做相同推断。

## 部署

| 合约 | 用途与钱包 |
| --- | --- |
| SwapExecutor | CA_PRIVATE_KEY，nonce 0；同址 `0x650942A36cB611a50a8d518af301bb5220fFFAbc`，PGP Shanghai 兼容版本 |
| CandidatePoolsPgp | PRIVATE_KEY，工厂查池与深度读取 |
| FixedRouteQuoter、PathQuoter | PRIVATE_KEY，固定路线与批量数量报价 |
| UniswapV2Adapter | PRIVATE_KEY，绑定 PGPSwap Factory；前端名称 PGPSwap V2 |
| MarketLens、PoolClassifier、TokenPriceLensPgp | PRIVATE_KEY，统一辅助 ABI；本链不注册内盘 Reader |
| TaxSimulator | PRIVATE_KEY，注入 0.001 PGA 可取回测税储备 |

共九个合约，不部署 V3/V4 适配器。收费币为 WPGA（含 PGA）和 BTCD，默认 80 bps，沿用已有单次收费、免收及退款规则。授权名称为“MuskSwap交易路由合约 V4”。Nonce 不符合冻结记录即停止，不自动补交易。

## 验证与启用入口

- `compile:swap:pgp`、`validate:swap:pgp:protocols`：兼容编译、链能力及实际工厂/储备/费率核验。
- `test:swap:pgp`：Shanghai VM 下 EI/EO、失败回滚、回调权限、会话存储清理、候选续查，以及同址和部署角色。
- `validate:swap:pgp:frontend`：只读状态覆盖验证真实 PGP 候选、买卖 EI/EO、缓存重报、市价、动态税与路径税；禁止 Worker 订阅。
- `preview:swap:pgp:deploy` 生成地址与预算预览；`deploy:swap:pgp --preview-hash <hash>` 只读预检，确认后加 `--execute` 广播。
- 完整部署后执行 `verify:swap:pgp:deployment`、`generate:swap:pgp:frontend`，再启用 `chain-support.ts` 中的 860621 并运行 `validate:swap:pgp:frontend:deployed`。生成器拒绝未核验清单。
