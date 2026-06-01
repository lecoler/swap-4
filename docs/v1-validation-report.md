# MomoSwap V1 Validation Report

Date: 2026-06-01

## Automated Verification

- `npm run test:unit`: passed, 9 files / 32 tests.
- `npm run test:e2e`: passed, 5 tests.
- `npm run build`: passed.
- Real GoPlus risk check in dev browser: passed. The risk panel displays `low` instead of `unknown` when GoPlus returns token security data.

## Real Backend Check

Backend base URL in dev: `/api` proxied to `http://192.168.31.119:8080`.

Verified:

- `POST /v1/client-session`: available.
- `GET /v1/tokens?chainId=56`: available.

Current backend issue:

- `POST /v1/swap-preview` fails for BNB -> USDT.
- `POST /v1/swap-preview` fails for USDT -> BNB.
- `POST /v1/swap-preview` fails for WBNB -> USDT.

Observed backend response:

```json
{
  "error": {
    "message": "feeBps quote failed: NO_RPC_PROVIDER_AVAILABLE",
    "code": "QUOTE_CALL_FAILED"
  }
}
```

## Frontend Fix

The frontend previously displayed nested backend errors as `[object Object]`.

Fixed behavior:

- Extracts nested `error.message`.
- Extracts nested `error.code`.
- UI now displays `feeBps quote failed: NO_RPC_PROVIDER_AVAILABLE`.

Risk panel fix:

- Uses the official GoPlus endpoint shape: `/api/v1/token_security/{chain_id}?contract_addresses=...`.
- Development and production env files set `VITE_RISK_API_BASE_URL=https://api.gopluslabs.io/api/v1`.

## Boundary

`NO_RPC_PROVIDER_AVAILABLE` is a backend RPC/fee quote provider issue. The frontend can display it clearly and avoid broken UI state, but cannot complete preview/final quote until the backend RPC provider is available.
