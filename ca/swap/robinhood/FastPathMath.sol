// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @dev Bounded indicative arithmetic. Unsupported extremes remain real-quote candidates.
library FastPathMath {
    uint256 internal constant Q96 = 1 << 96;
    uint256 internal constant PIPS = 1_000_000;

    function reserves(uint256 liquidity, uint256 sqrtPrice) internal pure returns (uint256 x, uint256 y) {
        // The pool readers validate nonzero uint160 price and uint128 liquidity.
        x = (liquidity << 96) / sqrtPrice;
        // Avoid the overflowing intermediate L * sqrtPrice at extreme ticks.
        uint256 hi = sqrtPrice >> 96;
        y = liquidity * hi + (liquidity * (sqrtPrice & (Q96 - 1)) >> 96);
    }

    function spot(uint256 amount, uint256 x, uint256 y) internal pure returns (uint256) {
        if (x == 0 || y == 0 || amount > type(uint128).max || y > type(uint128).max) return 0;
        return amount * y / x;
    }

    function estimate(uint256 amount, uint256 x, uint256 y, uint256 fee, bool eo)
        internal pure returns (uint256)
    {
        // Bounds cover ordinary uint112 reserves and realistic virtual reserves,
        // while avoiding overflow and a separate arbitrary-precision dependency.
        // The sole caller already requires canEstimate before entering here.
        uint256 kept = PIPS - fee;
        if (eo) {
            if (amount >= y) return 0;
            uint256 n = x * amount * PIPS;
            uint256 d = (y - amount) * kept;
            return (n - 1) / d + 1;
        }
        uint256 paid = amount * kept;
        return paid * y / (x * PIPS + paid);
    }

    function canEstimate(uint256 amount,uint256 x,uint256 y,uint256 fee) internal pure returns(bool) {
        return amount!=0&&amount<=type(uint112).max&&x!=0&&y!=0&&
            x<=type(uint112).max&&y<=type(uint112).max&&fee<PIPS;
    }
}
