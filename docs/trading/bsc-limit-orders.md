# BSC 限价挂单

BSC 兑换卡片的「限价」标签使用 MuskLimitOrder V2，链 ID 为 56。其他链沿用现有兑换卡片。页面入口在 [LimitPanel](../../src/ecosystems/evm/features/limit-orders/LimitPanel.tsx)，协议实现见 [client](../../src/ecosystems/evm/domains/limit-orders/client.ts)，合约地址见 [contract](../../src/ecosystems/evm/domains/limit-orders/contract.ts)。

## 服务与签名

前端向同源 `/api/v1` 发送请求。开发服务通过 Vite 代理到交付包指定的局域网后端 `http://192.168.31.63:8080`。静态站点部署时需为该路径配置对应的 HTTPS 反向代理。六链 Swap 的 `/v3/quote` 继续由原服务提供。

- 初始化核对 config 的链和合约。自动执行提示取 status 的 ready、executionReady 和 broadcastEnabled。
- 用户签署一次性登录挑战后取得钱包会话。Bearer 仅保存在内存中。切换账户、链或离开面板时丢弃会话。
- 目标美元价和涨跌幅在浏览器换算成代币最小单位。签名固定整单支付量和最低净到账量，收款人为 maker。两种编辑方向都生成同一套订单字段。最低估值为 20 美元，新单有效期为 1、3、7 或 30 天，原生 BNB 需先通过现有包装入口换成 WBNB。
- prepare 重试复用原请求的幂等键。额度不足时由用户确认对限价合约的授权。成功回执后重查额度，再次点击才请求 EIP-712 订单签名。签名前核对 maker、币对、数量、期限、授权目标、签名域、字段顺序和订单哈希。
- 提交只发送 prepareId 和原签名。结果暂时未知时在当前页面会话中保留该次尝试，通过 orderHash 查询，查无记录后使用原签名重提。刷新页面后可重新登录并查看「我的挂单」。

## 撤单与状态

单撤由当前钱包调用 `cancelOrder(order)`，全撤调用 `cancelAllOrders()`。单撤使用详情中的完整订单，并验证本地计算的哈希。钱包返回交易哈希后上报 cancellation-reports；上报失败可重报同一哈希。

列表和详情按钱包会话查询，区分 WAITING、EXECUTING、FILLED、CANCEL_PENDING、CANCELLED、EXPIRED、AUTO_PAUSED。撤单和成交竞争时采用后端最终核验结果。FILLED 的实际支付和实际净到账取 settlement 的 inputDebited 和 outputReceived。页面可见时刷新列表和展开的详情。

## 匿名扫描

BSC Swap 空闲后加载扫描模块，用户可在限价面板关闭，偏好存入现有用户设置。支持 Web Locks 等所需能力的可见页面从公开任务接口领取任务，通过公共 BSC RPC 和 MuskSwap 报价服务只读检查路线，并报告观察结果。后台负责独立复核和执行。当前联调配置使用 `bsc-dataseed.bnbchain.org`；更换公共扫描端点时同步核对允许的目标。
