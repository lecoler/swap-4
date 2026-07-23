# Chain-specific Handler workspace

`ca/` 用于按链隔离 Handler 合约源码、只读验证与部署后运维工具。

- `contracts/`：当前仍在生产使用的 BSC legacy Handler 工程。
- `ca/base/`：已部署的 Base Handler 源码、部署前后验证、外部部署记录和提款工具。
- `ca/ethereum/`：Ethereum Mainnet Handler 部署候选、部署前只读验证、空部署记录和提款工具；当前等待用户部署。
- Base Handler 的外部部署记录与前端 Handler 配置必须保持两个独立、版本化的事实源，不得运行时互相读取。

Base Handler 已部署到 `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`、充值固定 `0.0001 ETH` 测税样本并接入前端。`ca/base/deployments/base-mainnet.json` 独立记录已验收的部署地址，`.env` 只允许保存 RPC 与私钥；提款脚本可能广播真实交易，必须按 `ca/base/README.md` 的确认参数人工执行。
