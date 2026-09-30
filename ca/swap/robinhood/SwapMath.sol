// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "./SwapErrors.sol";

library SwapMath {
    // Quotient/remainder decomposition avoids x * bps overflow.
    function portion(uint256 x, uint256 bps) internal pure returns (uint256) {
        return (x / 10_000) * bps + ((x % 10_000) * bps) / 10_000;
    }

    function fee(uint256 x, uint256 bps) internal pure returns (uint256 f) {
        if (x == 0 || bps == 0) return 0;
        f = portion(x, bps);
    }

    function net(uint256 x, uint256 bps) internal pure returns (uint256) {
        if (bps >= 10_000) revert InvalidAmount("transferBps", bps);
        return x - portion(x, bps);
    }

    function gross(uint256 target, uint256 bps) internal pure returns (uint256 x) {
        if (target == 0 || bps == 0) return target;
        if (bps >= 10_000) revert FeeExceedsAmount(address(0), target, bps);
        uint256 d = 10_000 - bps;
        // floor((target-1)*10000 / d) + 1 solves x-floor(x*bps/10000)>=target.
        uint256 z = target - 1;
        x = (z / d) * 10_000 + ((z % d) * 10_000) / d + 1;
    }
}
