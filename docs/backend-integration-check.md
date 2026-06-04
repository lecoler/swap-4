# MomoSwap 后端接入检查

更新时间：2026-06-04

## 当前配置

| 环境 | RouteFi Base URL | 说明 |
| --- | --- | --- |
| 开发环境 | `/api` | 由 Vite 代理到 `http://192.168.31.119:8080` |
| 生产环境 | `http://192.168.31.119:8080` | 静态站点直接请求后端，后端需要支持 CORS |

Vite 开发代理：

| 前端路径 | 代理目标 | 用途 |
| --- | --- | --- |
| `/api/*` | `http://192.168.31.119:8080/*` | RouteFi 后端接口 |
| `/musk-api/*` | `https://app.muskcloud.club/*` | 开发环境 K 线接口临时代理 |

第三方接口：

| 服务 | Base URL | 用途 |
| --- | --- | --- |
| GoPlus | `https://api.gopluslabs.io/api/v1` | 代币风险检测 |
| GeckoTerminal | `https://api.geckoterminal.com/api/v2` | USD 现价与 K 线备用数据 |
| MuskSwap / HelloDex | `https://app.muskcloud.club` | K 线数据 |

## RouteFi 已接入接口

| 接口 | 状态 | 前端用途 |
| --- | --- | --- |
| `POST /v1/client-session` | 已接入 | 创建客户端会话 |
| `GET /v1/tokens?chainId=...` | 已接入 | 获取后端代币列表 |
| `POST /v1/swap-preview` | 已接入 | RouteFi 询价 |
| `POST /v1/signed-multihop-quote` | 已接入 | 获取可提交交易 calldata |

## 前端处理规则

- 开发环境通过 `/api` 规避浏览器跨域问题。
- 生产环境如果静态站点与后端不同源，后端必须允许 CORS，或者部署同源反向代理。
- RouteFi 只负责普通兑换报价与最终交易 calldata。
- FourMeme / Flap 内盘报价不走 RouteFi 后端，由前端 `QuoteSource` 直连合约读取。
- GoPlus、GeckoTerminal、K 线接口与 RouteFi 询价解耦，失败时不阻塞普通询价流程。
- 后端返回的底层 quote warning 不直接展示给用户，只展示明确业务错误。

## 已知边界

- `NO_RPC_PROVIDER_AVAILABLE` 属于后端 RPC / fee quote provider 问题。前端只能清晰显示错误，无法在后端 RPC 不可用时完成 RouteFi 询价或最终签名报价。
- 生产环境直连 `http://192.168.31.119:8080` 时，静态页面来源如果不是同源，仍需要后端 CORS 支持。
