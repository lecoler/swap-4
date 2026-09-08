# 合约与交易长期安全边界

本页提炼仍适用的风险边界；具体历史审查、部署与验收证据从 Git 查询，不作为当前安全认证。
本页涉及 EVM 合约与前端执行；Handler、TokenPriceLens 等名称指各体系实际使用的组件，不要求每个引擎拥有相同组件。具体职责和契约归属查 [交易体系索引](../trading/README.md)。

## 不把只读结果升级为安全证明

- Handler/TokenPriceLens 的 POOL_SPOT、QUOTE_ESTIMATE 只用于展示。未经独立设计和验证，不能用作清算、借贷、抵押估值或结算保护。
- 合约地址存在 bytecode、Route hash/tuple 合法，只证明部分结构条件，不证明 factory/adapter/池的可信身份。
- 调用方提供的 token、pool、QuoteEngine、Executor 都是外部输入；可能返回畸形或超大 returndata、revert 或耗尽 gas。业务失败不能显示伪零价/伪零税。
- rebasing/reflection 可能在模拟中改变既有余额，余额差不能保证唯一归属于本次买卖；不能承诺这类 token 的税率精确。
- 税率 evidence 必须按方向与完成位消费；旧 evidence/缺失结果不能冒充 fresh、完整保护。

## 外部依赖与权限

- Chainlink feed、sequencer、外部协议升级或迁移后需按当前网络重新核验；旧审计通过不是永久授权。
- 新部署核对链、实际代码/代理结构、owner/权限、ABI 和外部绑定；地址/ABI/schema/cache 身份原子更新。
- Handler 既有设计不托管用户资金；提款和对非标准 ERC-20 的处理能力不能由正常 token 样例推断。
- 用户允许只读检查不等于允许签名、部署、充值、转账或提取余额；环境变量正常加载不扩大这些动作的授权范围。

## 前端边界

- 固定 Route/plan、账户、金额、spender、slippage 与最终 calldata 同上下文验证。
- target 和 spender 不混用；旧授权目标只用于管理与撤销。
- 交易预检失败不隐藏错误、不改路由、不自动重复请求钱包；只读行情故障与最终交易失败分别处理。
- 私钥、助记词、RPC/服务凭据不进入模型上下文、日志、截图或提交，遵循 [AGENTS.md](../../AGENTS.md)。

对应实现见 [RouteFi](../trading/routefi/README.md)、[Unified](../trading/unified/bsc.md) 及 [ca](../../ca/)。
