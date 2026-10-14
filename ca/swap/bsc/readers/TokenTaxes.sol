// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../../shared/market-lens/MarketTypes.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";

/// Optional token getters describe transfer taxes, not the protocol's curve fee.
library TokenTaxes {
    function zero(M.Info memory info) internal pure {
        info.classification.validFields |= M.BUY_TAX | M.SELL_TAX | M.TRANSFER_TAX;
    }
    function read(M.Info memory info,address token,string memory buy,string memory sell,uint256 multiplier) internal view {
        (bool ok,bytes memory data)=R.optional(token,abi.encodeWithSignature(buy),32);
        if(ok && R.word(data,0)<=10000/multiplier){info.buyTaxBps=R.word(data,0)*multiplier;info.classification.validFields|=M.BUY_TAX;}
        (ok,data)=R.optional(token,abi.encodeWithSignature(sell),32);
        if(ok && R.word(data,0)<=10000/multiplier){info.sellTaxBps=R.word(data,0)*multiplier;info.classification.validFields|=M.SELL_TAX;}
    }
}
