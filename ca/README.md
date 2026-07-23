# Chain-specific Handler workspace

`ca/` 用于按链隔离 Handler 合约源码、只读验证与部署后运维工具。

- `contracts/`：当前仍在生产使用的 BSC legacy Handler 工程。
- `ca/base/`：Base Handler 候选源码、部署前验证、外部部署记录和提款工具。
- 在 Base Handler 完成全部门禁并原子接入前，前端不得配置 Base Handler 地址。

当前 Base Handler 已进入部署前候选阶段，但尚未部署。`ca/base/deployments/base-mainnet.json` 独立记录已验收的部署地址，`.env` 只允许保存 RPC 与私钥；提款脚本可能广播真实交易，必须按 `ca/base/README.md` 的确认参数人工执行。
