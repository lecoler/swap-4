// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MonotonicCurveAdapter} from "./MonotonicCurveAdapter.sol";
import {IOpenFourCore,IOpenFourTools} from "../interfaces/Launchpads.sol";
import {SwapTypes as T} from "../../robinhood/SwapTypes.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";
import "../../robinhood/SwapErrors.sol";

contract OpenFourCurveAdapter is MonotonicCurveAdapter {
    address public immutable core;
    address public immutable tools;
    struct Hop { uint8 version; address token; address quoteToken; uint256 options; bytes proof; }
    constructor(address e,address c,address t) MonotonicCurveAdapter(e) {
        if(c.code.length==0) revert InvalidContract(c);
        if(t.code.length==0) revert InvalidContract(t);
        core=c;tools=t;
    }
    function _market(T.SegmentParams calldata s) internal view override returns (Market memory m) {
        _curveShape(s);Hop memory h=abi.decode(s.hopData[0],(Hop));
        if(h.version!=1) revert InvalidAdapterData();
        bytes memory v=R.read(core,abi.encodeWithSignature("tokens(address)",h.token),640);
        if(R.addr(v,3)!=h.token || R.word(v,17)!=1 || R.word(v,18)!=0) revert InvalidAdapterData();
        if(R.number(h.token,"tokenPhase()")>=3) revert InvalidAdapterData();
        address quote=R.addr(v,9);address wrapped=IOpenFourCore(core).wrappedNative();
        if(quote==wrapped) quote=address(0);
        bool sell=s.tokens[0]==h.token;
        if(h.quoteToken!=quote || s.tokens[sell?1:0]!=quote || s.tokens[sell?0:1]!=h.token) revert InvalidAdapterData();
        return Market(core,h.token,quote,sell,true,abi.encode(h.options,h.proof));
    }
    function _input(Market memory m,uint256 amount) internal override returns(uint256) {
        (uint256 options,bytes memory proof)=abi.decode(m.extension,(uint256,bytes));
        if(m.sell) return IOpenFourTools(tools).estimateSell(m.token,address(this),amount,options,proof).userReceives;
        IOpenFourTools.TradeEstimate memory q=IOpenFourTools(tools).estimateBuyByBudget(m.token,address(this),amount,options,proof);
        if(q.userPays>amount) revert InputLimitExceeded(q.userPays,amount);
        return q.tokenAmount;
    }
    function _swap(Market memory m,uint256 amount,uint256 minimum,address) internal override returns(uint256) {
        (uint256 options,bytes memory proof)=abi.decode(m.extension,(uint256,bytes));
        if(m.sell) IOpenFourCore(core).sell(m.token,amount,minimum,options,proof);
        else {
            uint256 tokens=_input(m,amount);if(tokens<minimum) revert InsufficientOutput(tokens,minimum);
            IOpenFourCore(core).buy{value:m.quoteToken==address(0)?amount:0}(m.token,tokens,amount,options,proof);
        }
        return 0;
    }
}
