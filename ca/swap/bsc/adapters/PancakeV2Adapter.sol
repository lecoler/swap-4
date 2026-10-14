// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {UniswapV2Adapter} from "../../robinhood/adapters/UniswapV2Adapter.sol";
import "../../robinhood/SwapErrors.sol";

contract PancakeV2Adapter is UniswapV2Adapter {
    constructor(address executor_, address factory_) UniswapV2Adapter(executor_, factory_) {}
    function _out(uint256 x, uint256 a, uint256 b) internal pure override returns (uint256) {
        if (x > type(uint112).max) revert InvalidAmount("amountIn", x);
        return x * 9975 * b / (a * 10000 + x * 9975);
    }
    function _in(uint256 y, uint256 a, uint256 b) internal pure override returns (uint256) {
        if (y == 0 || y >= b) revert InsufficientOutput(b, y);
        return a * y * 10000 / ((b-y) * 9975) + 1;
    }
}
