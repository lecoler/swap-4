# MomoSwap Four/Flap 内盘完整交易接入计划

更新时间：2026-06-05

## 目标

在现有 `QuoteSource` 已支持 FourMeme / Flap 前端 exactIn 询价的基础上，继续补齐内盘交易提交能力，让 Four/Flap 命中后不再显示“暂无报价/交易提交待接入”，而是可以完成授权、滑点保护、交易提交和交易记录。

## 当前状态

| 能力 | 当前状态 |
| --- | --- |
| FourMeme exactIn 询价 | 已接入前端合约读取 |
| Flap exactIn 询价 | 已接入前端合约读取 |
| RouteFi 普通兑换交易 | 已完成 |
| Four/Flap 交易提交 | 未完成 |
| Four/Flap 授权判断 | 未完成 |
| Four/Flap 滑点保护 | 未完成 |
| Four/Flap 交易记录 | 未完成 |
| Four/Flap exactOut | 暂不作为第一阶段目标 |

## 设计原则

- Four/Flap 内盘报价和交易都不走 RouteFi 后端。
- 命中内盘后不能回退到 RouteFi final quote。
- 内盘 ABI、提交逻辑、池配置继续懒加载，避免进入首屏主包。
- 交易按钮状态复用现有 submit-state 思路，但必须区分 `routefi`、`fourmeme`、`flap`。
- 第一阶段只支持 exactIn，保证链上交易路径清晰。
- 风险检测仍只展示，不拦截、不二次确认。

## 一、补齐内盘交易类型

新增统一内盘交易描述：

```ts
export interface InternalTradeTxPlan {
  sourceId: 'fourmeme' | 'flap';
  approval?: {
    token: `0x${string}`;
    spender: `0x${string}`;
    amount: bigint;
  };
  swap: {
    to: `0x${string}`;
    data: `0x${string}`;
    value: bigint;
  };
  minOutputAmount: bigint;
  routeLabel: string;
}
```

验收：

- FourMeme 和 Flap 都能输出同一结构。
- 页面层不直接拼 ABI calldata。
- 交易记录可以从该结构拿到 source、route 和 tx hash。

## 二、授权判断

任务：

- 对 ERC20 输入代币读取 allowance。
- 原生币输入不需要授权。
- FourMeme / Flap 分别使用各自 spender。
- 复用现有 viem public client 和 wallet client 能力。

验收：

- allowance 足够时直接交易。
- allowance 不足时显示授权相关按钮。
- EIP-5792 支持的钱包可继续尝试批量授权 + 交易。
- 不支持 EIP-5792 的钱包拆成授权按钮和确认交易按钮。

## 三、FourMeme 交易提交

参考来源：

- `D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useFourV2Trade.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FourMeme.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FourMemeHelper.ts`

任务：

- 根据 FourMeme 报价结果生成买入/卖出 calldata。
- 使用当前滑点上限计算 `minOutputAmount`。
- 处理原生币 value。
- 处理 ERC20 授权 spender。
- 交易提交后写入本地交易历史。

验收：

- FourMeme exactIn 买入可提交。
- FourMeme exactIn 卖出可提交。
- 滑点保护参数正确。
- 交易失败不污染旧报价和历史记录。

## 四、Flap 交易提交

参考来源：

- `D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useFlapTrade.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FlapAbi.ts`

任务：

- 根据 Flap 报价结果生成 exactIn calldata。
- 使用当前滑点上限计算 `minOutputAmount`。
- 处理原生币 value。
- 处理 ERC20 授权 spender。
- 交易提交后写入本地交易历史。

验收：

- Flap exactIn 买入可提交。
- Flap exactIn 卖出可提交。
- Flap 不支持 exactOut 时 UI 明确显示当前方向不可交易。

## 五、提交状态接入

任务：

- `submit-state` 增加内盘 source 的状态判断。
- `SwapPage` 的 `submit` 流程按 `quoteResult.sourceId` 分流。
- RouteFi 仍走 `signed-multihop-quote`。
- Four/Flap 走前端 tx plan。

验收：

- RouteFi 原流程不回退。
- Four/Flap 不再误请求 RouteFi final quote。
- 按钮文案、loading、授权拆分和批量交易逻辑保持一致。

## 六、测试计划

单元测试：

- FourMeme tx plan builder。
- Flap tx plan builder。
- allowance 判断。
- 滑点 minOut 计算。
- source 分流。
- submit-state 对内盘 source 的处理。

页面测试：

- 内盘命中后不请求 `/v1/signed-multihop-quote`。
- allowance 不足显示授权。
- allowance 足够直接提交交易。
- 交易成功写入历史。

验证命令：

```bash
npm run test:unit
npm run build
git diff --check
```

## 七、风险点

- MuskSwap Four/Flap 合约地址、spender、helper 地址需要逐链核对。
- FourMeme / Flap 合约函数参数必须与链上版本完全匹配。
- exactOut 暂不做，避免错误模拟出用户预期之外的最大支付。
- EIP-5792 支持度依赖钱包，必须保留拆分授权/交易的回退路径。
- 内盘交易失败不能回退 RouteFi，否则会产生错误路径。

## 八、实施顺序

1. 抽象 `InternalTradeTxPlan`。
2. 补 allowance / spender 读取。
3. 做 FourMeme tx plan builder。
4. 做 Flap tx plan builder。
5. `SwapPage.submit` 按 source 分流。
6. 接入授权与 EIP-5792 批量交易。
7. 接入交易历史。
8. 完成单元测试、页面测试和构建验证。
