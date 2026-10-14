// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {UniswapV3Adapter} from "../../robinhood/adapters/UniswapV3Adapter.sol";
interface IAlgebraFactoryV1 { function poolByPair(address,address) external view returns(address); }
interface IAlgebraQuoterV1 {
    function quoteExactInput(bytes calldata,uint256) external returns(uint256);
    function quoteExactOutput(bytes calldata,uint256) external returns(uint256);
}
/// @notice Algebra V1 uses pair-only paths and its own callback, retaining bounded direct settlement.
contract AlgebraV1Adapter is UniswapV3Adapter {
    constructor(address e,address f,address q) UniswapV3Adapter(e,f,q) {}
    function algebraSwapCallback(int256 a,int256 b,bytes calldata data) external { uniswapV3SwapCallback(a,b,data); }
    function _pool(address a,address b,uint24) internal view override returns(address) {
        return IAlgebraFactoryV1(factory).poolByPair(a,b);
    }
    function _quote(address a,address b,uint24,uint256 amount,bool eo) internal override returns(uint256) {
        return eo ? IAlgebraQuoterV1(quoter).quoteExactOutput(abi.encodePacked(b,a),amount)
            : IAlgebraQuoterV1(quoter).quoteExactInput(abi.encodePacked(a,b),amount);
    }
}
