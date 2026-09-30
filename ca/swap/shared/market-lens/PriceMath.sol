// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "./MarketTypes.sol";

/// Display-only scientific decimal with 18 significant digits, rounded down.
/// Keeps extreme tick prices nonzero without squaring a uint160 in uint256.
library PriceMath {
    function normalize(uint256 n, int32 exponent) internal pure returns (M.Decimal memory p) {
        require(n != 0, "ZERO_PRICE");
        while (n >= 1e18) { n /= 10; ++exponent; }
        while (n < 1e17) { n *= 10; --exponent; }
        return M.Decimal(n, exponent);
    }
    function multiply(M.Decimal memory a, M.Decimal memory b) internal pure returns (M.Decimal memory) {
        a = normalize(a.mantissa, a.exponent10); b = normalize(b.mantissa, b.exponent10);
        return normalize(a.mantissa * b.mantissa, a.exponent10 + b.exponent10);
    }
    function ratio(uint256 n, uint256 d, int32 exponent) internal pure returns (M.Decimal memory) {
        M.Decimal memory a = normalize(n, exponent); M.Decimal memory b = normalize(d, 0);
        return normalize(a.mantissa * 1e18 / b.mantissa, a.exponent10 - b.exponent10 - 18);
    }
    function inverse(M.Decimal memory p) internal pure returns (M.Decimal memory) {
        p = normalize(p.mantissa, p.exponent10);
        return normalize(1e36 / p.mantissa, -36 - p.exponent10);
    }
    function sqrtPrice(uint160 sqrt, bool token0, uint8 tokenDecimals, uint8 quoteDecimals) internal pure returns (M.Decimal memory p) {
        p = ratio(sqrt, 2 ** 96, 0); p = multiply(p, p);
        if (!token0) p = inverse(p);
        p.exponent10 += int32(uint32(tokenDecimals)) - int32(uint32(quoteDecimals));
    }
}
