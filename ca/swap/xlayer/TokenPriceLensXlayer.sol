// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {TokenPriceLens} from "../shared/market-lens/TokenPriceLens.sol";
import {MarketTypes as M} from "../shared/market-lens/MarketTypes.sol";
import {MarketRead as R} from "../shared/market-lens/MarketRead.sol";
contract TokenPriceLensXlayer is TokenPriceLens {
    address public immutable algebraFactory;
    constructor(address lens,address classifier_,address factory_) TokenPriceLens(lens,classifier_) { algebraFactory=factory_; }
    function _v3Price(M.Pool memory pool,address token0,address token1) internal view override returns(uint160) {
        if(pool.factory!=algebraFactory)return super._v3Price(pool,token0,token1);
        require(R.addr(R.read(pool.factory,abi.encodeWithSignature("poolByPair(address,address)",token0,token1),32),0)==pool.pool,"POOL_IDENTITY");
        uint256 raw=R.word(R.read(pool.pool,abi.encodeWithSignature("globalState()"),224),0);
        require(raw<=type(uint160).max,"INVALID_PRICE");return uint160(raw);
    }
}
