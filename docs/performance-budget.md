# RouteFi Swap V1 Performance Budget

## Current Build

Measured with `npm run build`.

| Asset | Transfer |
|---|---:|
| `dist/index.html` | 0.29KB gzip |
| CSS | 1.63KB gzip |
| Main JS | 96.85KB gzip |
| Async JS | 1.33KB gzip |

## Budget

| Item | Target | Status |
|---|---:|---|
| Initial JS | <= 150KB gzip | Pass |
| Initial CSS | <= 30KB gzip | Pass |
| Chart library | none | Pass |
| Wallet UI kit | none | Pass |
| WalletConnect initial bundle | none | Pass |
| Remote web fonts | none | Pass |

## Notes

- `viem` is the dominant bundle cost but keeps wallet and transaction handling explicit.
- WalletConnect and exchange wallet SDKs are intentionally excluded from the initial bundle.
- GeckoTerminal and GoPlus calls happen after quote/detail activity and do not block the initial shell.
