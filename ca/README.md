# Chain-specific Handler workspace

`ca/` 用于按链隔离 Handler 合约源码、只读验证与部署后运维工具。

- `contracts/`：当前仍在生产使用的 BSC legacy Handler 工程。
- `ca/base/`：已部署的 Base Handler 源码、部署前后验证、外部部署记录和提款工具。
- 在 Base Handler 完成全部门禁并原子接入前，前端不得配置 Base Handler 地址。

Base Handler 已部署到 `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 并通过部署后只读验收；当前链上余额为 0，尚未充值，也尚未接入前端。`ca/base/deployments/base-mainnet.json` 独立记录已验收的部署地址，`.env` 只允许保存 RPC 与私钥；提款脚本可能广播真实交易，必须按 `ca/base/README.md` 的确认参数人工执行。
