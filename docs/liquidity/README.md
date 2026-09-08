# EVM 流动性管理

Liquidity 是独立功能，不按 Swap 的 Unified/RouteFi 引擎划分。更换某条链的 Swap 引擎不自动替换其池、仓位或授权流程。

## 当前入口

- [features/liquidity](../../src/ecosystems/evm/features/liquidity/)：页面、查询、提交、V3 数学与 UI。
- [adapter registry](../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter-registry.ts)：按链配置选择 V2/V3 adapter。
- [liquidity-transactions.ts](../../src/ecosystems/evm/features/liquidity/liquidity-transactions.ts)：交易构造和提交准备。
- [链 Profiles](../../src/ecosystems/evm/config/profiles/)：具体 DEX、地址、费用与功能支持。
- `page/use-liquidity-v3-range.ts`：拥有区间草稿和有效 ticks，提供编辑价格、编辑 ticks、切换范围/方向等动作；页面不分别写入草稿与执行范围。
- `components/AddLiquidityPanel.tsx`：添加表单框架与提交反馈；`LiquidityDepositFields.tsx`：金额区；`LiquidityRangeFields.tsx`：集中流动性区间、仓位与预算区。金额区继续复用公共 `TokenAmountField`。

## 关键边界

- 仅开放当前 Profile 明确支持的 V2/V3，不从 Swap V4 能力推导 V4 Liquidity。
- 复用共享钱包、金额、授权模式、Gas 预检、通知和历史基础设施，不复制一个按 Swap 引擎分支的流动性模块。
- 添加/追加前核对真实余额与 allowance；独立授权后用当前金额、滑点和新 deadline 重建 payload，不能使用授权前快照。
- V2 撤出使用同一份新 LP 余额快照构造授权需要量和 Router 数量，授权后复查。
- 只有最终 receipt 成功才切回管理页并刷新；授权完成或 submitted 不等于添加成功。
- V3 范围计算、原生币结算、收益领取/销毁沿既有 adapter/math；当前范围不包含 Solana Liquidity。
- V3 手动价格、手动 ticks 与快捷范围须有明确编辑来源，界面和执行共用有效范围校验。手动输入空白、非法或逆序时禁止沿用旧范围；提交及授权等待后再次核对当前表单，变化后要求用户重新确认交易意图。合法全范围和推荐范围的 0 边界不按无效手动输入处理。

接口和测试按功能维护，链级差异先核对 Profile，历史样例及验收从 Git 查询。
