// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {TokenPriceLens} from "../shared/market-lens/TokenPriceLens.sol";
import {MarketTypes as M} from "../shared/market-lens/MarketTypes.sol";

/// @notice Retains PGP's existing, checked BTCD/USD trust anchor; this is not an independent oracle.
contract TokenPriceLensPgp is TokenPriceLens {
    address public immutable anchorHandler;
    address public immutable anchorQuoteEngine;
    address public immutable anchorToken;
    struct LegacyPrice { uint8 status; uint8 source; uint256 mantissa; int32 exponent10; uint256 deviation; }
    constructor(address lens,address classifier_,address handler,address quoteEngine,address token)
        TokenPriceLens(lens,classifier_) {
        require(handler.code.length!=0&&quoteEngine.code.length!=0&&token.code.length!=0,"INVALID_ANCHOR");
        anchorHandler=handler;anchorQuoteEngine=quoteEngine;anchorToken=token;
    }
    function readOracle(M.Anchor calldata a) external view override returns(M.Decimal memory) {
        require(a.token==anchorToken&&a.oracle==anchorHandler,"INVALID_ANCHOR");
        address[] memory tokens=new address[](1);tokens[0]=anchorToken;
        (bool ok,bytes memory result)=anchorHandler.staticcall(abi.encodeWithSignature("getTokenPricesV2(address,address[])",anchorQuoteEngine,tokens));
        require(ok,"ANCHOR_UNAVAILABLE");
        LegacyPrice[] memory values=abi.decode(result,(LegacyPrice[]));
        require(values.length==1&&values[0].status==1&&values[0].mantissa!=0,"ANCHOR_UNAVAILABLE");
        return M.Decimal(values[0].mantissa,values[0].exponent10);
    }
}
