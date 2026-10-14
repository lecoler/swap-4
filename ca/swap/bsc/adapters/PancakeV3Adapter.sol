// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {UniswapV3Adapter} from "../../robinhood/adapters/UniswapV3Adapter.sol";

contract PancakeV3Adapter is UniswapV3Adapter {
    constructor(address executor_, address factory_, address quoter_) UniswapV3Adapter(executor_, factory_, quoter_) {}
    function pancakeV3SwapCallback(int256 amount0, int256 amount1, bytes calldata data) external {
        uniswapV3SwapCallback(amount0, amount1, data);
    }
}
