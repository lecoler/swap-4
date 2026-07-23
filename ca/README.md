# Chain-specific Handler workspace

`ca/` 用于按链隔离 Handler 合约源码和只读验证工具。

- `contracts/`：当前仍在生产使用的 BSC legacy Handler 工程。
- `ca/base/`：Base Handler 的开发、原型和部署前验证工程。
- 在 Base Handler 完成全部门禁并原子接入前，前端不得配置 Base Handler 地址。

当前仓库中的 Base route-aware 价格合约是测试原型，不是已部署版本，不包含广播脚本。
