// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MonotonicCurveAdapter} from "./MonotonicCurveAdapter.sol";
import {ICheeseMeltPoolManager as ICheese} from "../interfaces/Launchpads.sol";
import {SwapTypes as T} from "../../robinhood/SwapTypes.sol";
import "../../robinhood/SwapErrors.sol";

contract CheeseCurveAdapter is MonotonicCurveAdapter {
    address public immutable manager;
    struct Hop { uint8 version; address token; address quoteToken; address fundManager; }
    constructor(address e,address m) MonotonicCurveAdapter(e) {
        if(m.code.length==0) revert InvalidContract(m);manager=m;
    }
    function _market(T.SegmentParams calldata s) internal view override returns(Market memory) {
        _curveShape(s);Hop memory h=abi.decode(s.hopData[0],(Hop));
        ICheese.BondingCurvePool memory p=ICheese(manager).getBondingCurvePoolByToken(h.token);
        bool sell=s.tokens[0]==h.token;
        if(h.version!=1 || p.token!=h.token || p.state!=0 || p.fundManager==address(0) || p.fundManager!=h.fundManager
            || p.quoteToken!=h.quoteToken || s.tokens[sell?1:0]!=h.quoteToken || s.tokens[sell?0:1]!=h.token) revert InvalidAdapterData();
        return Market(manager,h.token,h.quoteToken,sell,true,abi.encode(h.fundManager));
    }
    function _input(Market memory m,uint256 amount) internal view override returns(uint256) {
        address f=abi.decode(m.extension,(address));
        return m.sell ? ICheese(manager).quoteSellBondingCurve(f,amount) : ICheese(manager).quoteBuyBondingCurve(f,amount);
    }
    function _swap(Market memory m,uint256 amount,uint256 minimum,address) internal override returns(uint256) {
        address f=abi.decode(m.extension,(address));
        if(m.sell) ICheese(manager).sellBondingCurve(f,amount,minimum);
        else ICheese(manager).buyBondingCurve{value:m.quoteToken==address(0)?amount:0}(f,amount,minimum);
        return 0;
    }
}
