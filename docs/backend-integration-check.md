# MomoSwap Backend Integration Check

Backend checked: `http://192.168.31.119:8080`

Configured production frontend base URL: `http://192.168.31.119:8080`

Configured development frontend base URL: `/api`

Development proxy: `/api/*` -> `http://192.168.31.119:8080/*`

Risk API: `https://api.gopluslabs.io/api/v1/token_security/{chain_id}?contract_addresses=...`

## Verified

- `POST /v1/client-session` works when `chainId` is provided.
- `GET /v1/tokens?chainId=56` returns `{ tokens: [...] }`.
- `POST /v1/swap-preview` returns `previewQuoteId`, `routeSnapshotKey`, `amountOutMin`, route data, and warnings.
- `POST /v1/signed-multihop-quote` returns `swapTx` when final request includes:
  - `user`
  - `recipient`
  - `amountIn`
  - `amountOutMin`
  - `deadline`
  - `nonce` as decimal integer string
  - `feeMode`
  - `feeConfigVersion: "7"` for BNB Chain

## Browser Deployment Note

Direct browser calls from a static site still require backend CORS.

Observed during local check:

- `GET /v1/tokens` with `Origin` returns no `Access-Control-Allow-Origin`.
- `OPTIONS /v1/tokens` returns `403`.

Until CORS is enabled, deploy the static frontend behind the same origin as the backend, or add a same-origin reverse proxy for `/v1/*`.

## 2026-06-01 Update

The frontend is configured to use `http://192.168.31.119:8080` in both development and production env files.

Current endpoint check result:

- `http://192.168.31.119:8080/v1/tokens?chainId=56` returns `200`.
- `http://192.168.31.119:18080/v1/tokens?chainId=56` returned `404` during the mistaken-port check.
