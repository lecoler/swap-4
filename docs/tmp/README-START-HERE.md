# BSC 前端从旧 V1 直接迁移到 Unified V3

本文就是本次前端发布需要使用的迁移说明。前端当前线上交易合约是：

```text
旧 V1 Executor / approve spender
0x5676367988904FDc749ADC994686Bbb1DB2e2184
```

前端可以跳过所有中间部署版本，直接迁移到最终 Unified V3。旧合约继续运行，不会暂停；但前端切换后，新报价、新授权和新交易必须全部使用最终 V3，禁止把新旧版本的数据混在同一笔交易里。

## 1. 最终生产地址

```text
chainId = 56

QuoteFacade
0xEf35E793eb70Fa95BB0e88712f0D39f450e18452

Executor
0xabCE82130773bA7D0329C8c59ed36C92c390577E

approve spender
0xabCE82130773bA7D0329C8c59ed36C92c390577E

原生 BNB 外部表示
0x0000000000000000000000000000000000000000
```

最终 Executor 已在 BSC 主网正式开放：`paused=false`、`authorized=true`。开放交易：

```text
0x1b84bf994ed7fb9e3f5d508f9a96d6b7cbf9343153596a6847dd6a3165ef6386
```

## 2. 必须替换的文件

前端不要继续使用旧 V1 Quote/Executor ABI。改用：

```text
报价 ABI
abis/RouteFiBscUnifiedQuoteFacadeV3.json

交易 ABI
abis/RouteFiBscUnifiedBundleExecutorV3.json

错误说明
bsc-unified-exact-output-v3-errors-zh-CN.md
```

机器可读配置：

```text
bsc-unified-exact-output-v3-frontend-config.json
```

## 3. 不能只替换地址

当前线上 `0x567636...` 使用的是旧 V1 `route` 结构，新 V3 使用绑定请求、固定执行方案和有效期的 `request + bundle`。以下旧方法不得继续编码到新 Executor：

```text
quoteBestExactInput
quoteBestExactOutput
quoteRouteExactInput
quoteRouteExactOutput
swapBestExactInput
swapBestExactOutput
swapExactInputWithRoute
swapExactOutputWithRoute
```

新版本改用：

| 模式 | 报价 | 交易 |
|---|---|---|
| Exact Input | `quoteBestExactInputV2` | `swapExactInputWithBundle` |
| Exact Input + 子母币配置 | `quoteBestExactInputV2WithChildHints` | `swapExactInputWithBundle` |
| 已识别内盘 Exact Input | `quoteExplicitExactInputV2` | `swapExactInputWithBundle` |
| Exact Output | `quoteBestExactOutputV3` | `swapExactOutputWithBundle` |
| Exact Output + 子母币配置 | `quoteBestExactOutputV3WithChildHints` | `swapExactOutputWithBundle` |

Four.meme、OpenFour、Flap、Cheese 内盘仍只支持 Exact Input，不要给内盘调用 Exact Output。

## 4. Exact Input 接法

请求：

```text
QuoteRequestV2 {
  tokenIn       address
  tokenOut      address
  amountIn      uint256
  payer         address
  recipient     address
  slippageBps   uint16
}
```

报价必须使用只读调用：

```text
quoteBestExactInputV2(request)
  -> (ok, bundle, reason)
```

`ok=false` 时不得提交交易。成功后必须原样保存本次返回的完整 `request + bundle`，然后调用：

```text
swapExactInputWithBundle(
  request,
  bundle,
  bundle.minimumUserAmountOut,
  8000000
)
```

交易 `value`：

```text
tokenIn 是 BNB：value = request.amountIn
tokenIn 是 ERC-20：value = 0
```

页面显示：

```text
预估到账 = bundle.plans[0].expectedUserAmountOut
最少到账 = bundle.minimumUserAmountOut
```

## 5. Exact Output 接法

请求：

```text
ExactOutputRequestV3 {
  tokenIn       address
  tokenOut      address
  amountOut     uint256
  payer         address
  recipient     address
  slippageBps   uint16
}
```

报价必须使用只读调用：

```text
quoteBestExactOutputV3(request)
  -> (ok, bundle, reason)
```

成功后调用：

```text
swapExactOutputWithBundle(
  request,
  bundle,
  bundle.maximumAmountIn,
  8000000
)
```

交易 `value`：

```text
tokenIn 是 BNB：value = bundle.maximumAmountIn
tokenIn 是 ERC-20：value = 0
```

页面显示：

```text
预估支付 = bundle.plans[0].requiredAmountIn
最多支付 = bundle.maximumAmountIn
预计到账 = request.amountOut
最少到账 = request.amountOut
```

## 6. ERC-20 授权必须更新

用户以前给旧 spender `0x567636...` 的 allowance 不会转移到新合约。

ERC-20 输入时检查：

```text
allowance(user, 0xabCE82130773bA7D0329C8c59ed36C92c390577E)
```

不足时授权：

```text
token.approve(
  0xabCE82130773bA7D0329C8c59ed36C92c390577E,
  requiredAllowance
)
```

建议只按本次需要的输入上限授权；是否保留旧合约 allowance 由用户决定，迁移本身不要求撤销旧授权。

## 7. 必须重新报价的情况

出现以下任一变化时，丢弃整个旧 `request + bundle` 并重新报价：

- 输入或输出代币改变；
- 输入金额、目标输出金额或滑点改变；
- 钱包账户、payer 或 recipient 改变；
- token-list、子母币配置或内盘配置更新；
- bundle 过期或返回 `BundleNotLive()`；
- `eth_estimateGas` 或链上预执行失败；
- 钱包停留时间较长后才点击确认。

不得只缓存 route 后重新拼交易，也不得把旧 V1 route、新 V3 request 和另一次报价的 bundle 混用。

## 8. Gas 与错误处理

`8000000` 是 Executor 内部单方案尝试上限，不是前端硬编码的交易 `gasLimit`。前端仍要使用最终完全相同的：

```text
from + to + data + value
```

调用 `eth_estimateGas`，钱包交易使用估算后的 gasLimit。RPC timeout/429 和合约明确 revert 必须分开显示；RPC 失败不能显示成“没有流动性”。

合约错误使用 `RouteFiBscUnifiedBundleExecutorV3.json` 解码。已识别错误也可以上报，至少保留：`chainId、account、to、value、calldata、错误原始数据、错误文案、发生阶段、时间`。

## 9. 前端发布检查表

- [ ] BSC chainId 固定为 `56`。
- [ ] Quote 地址改为 `0xEf35E793eb70Fa95BB0e88712f0D39f450e18452`。
- [ ] Executor 和 approve spender 同时改为 `0xabCE82130773bA7D0329C8c59ed36C92c390577E`。
- [ ] 移除对旧 V1 route 方法的调用。
- [ ] Exact Input 使用 V2 request/bundle。
- [ ] Exact Output 使用 V3 request/bundle。
- [ ] 报价函数通过 `eth_call`/`simulateContract` 调用，不发送报价交易。
- [ ] ERC-20 allowance 检查对象是新 Executor。
- [ ] BNB 输入使用零地址，交易携带正确 `value`。
- [ ] 修改金额、代币、账户或配置后整份重新报价。
- [ ] 使用最终 `from/to/data/value` 估算 Gas。
- [ ] 内盘保持 Exact Input。
- [ ] 已加载最终错误 ABI 和错误说明。
- [ ] 测试 BNB/ERC-20 的 Exact Input 与 Exact Output 买入和卖出。

旧 V1 合约保持运行只是用于平滑迁移和旧交易兼容，不代表前端可以继续生成旧 V1 报价后提交给新 Executor。
