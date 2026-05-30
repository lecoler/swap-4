# RouteFi Swap V1 Release Checklist

- Pay amount input triggers EXACT_INPUT preview.
- Receive amount input triggers EXACT_OUTPUT preview.
- EXACT_OUTPUT copy uses desired-output language.
- Token selector supports backend tokens.
- Custom token management entry points are present.
- Wallet selector supports injected MetaMask and multi-wallet selection.
- Binance/TP/OKX/Gate support is implemented through injected EVM provider detection and still requires real-device QA.
- Protocol/DEX type displays from RouteFi route data.
- Route path displays.
- Slippage, min received, max spent, USD valuation, and estimated quote impact display.
- GoPlus risk panel displays third-party status and tax values when available.
- Critical risk requires confirmation before swap.
- Approve/swap submits backend-provided `to`, `data`, and `value` without rewriting calldata.
- Unit tests pass.
- E2E tests pass.
- Static production build is under the V1 gzip budget.
