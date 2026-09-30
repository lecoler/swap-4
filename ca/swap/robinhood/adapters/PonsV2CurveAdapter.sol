// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {CurveAdapterBase} from "./CurveAdapterBase.sol";
import {SwapTypes as T} from "../SwapTypes.sol";
import {SwapAssets} from "../SwapAssets.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";
import "../SwapErrors.sol";

contract PonsV2CurveAdapter is CurveAdapterBase {
    address public immutable factory;
    struct Hop { uint8 version; address factory; address curve; address token; address quoteToken; }
    struct State { uint256 quote; uint256 tokens; uint256 real; uint256 sellable; uint256 fee; uint256 creator; }
    constructor(address e, address factory_) CurveAdapterBase(e) { if (factory_.code.length == 0) revert InvalidContract(factory_); factory = factory_; }
    function _market(T.SegmentParams calldata s) internal view override returns (Market memory m) {
        _curveShape(s); Hop memory h = abi.decode(s.hopData[0], (Hop));
        bytes memory launch = R.read(factory, abi.encodeWithSignature("getLaunchedToken(address)",h.token),480);
        if (h.version != 1 || h.factory != factory || h.token == address(0) || h.curve.code.length == 0
            || R.addr(launch,0) != h.token || R.addr(launch,1) != h.curve || R.addr(launch,4) != h.quoteToken || R.word(launch,14) != 1
            || R.addressOf(h.curve, "factory()") != factory || R.addressOf(h.curve, "token()") != h.token
            || R.addressOf(h.curve, "pairToken()") != h.quoteToken || R.addressOf(h.token, "curve()") != h.curve) revert InvalidAdapterData();
        bool sell = s.tokens[0] == h.token;
        if (s.tokens[sell ? 1 : 0] != h.quoteToken || s.tokens[sell ? 0 : 1] != h.token) revert InvalidAdapterData();
        return Market(h.curve, h.token, h.quoteToken, sell, false, "");
    }
    function _state(Market memory m) private view returns (State memory st) {
        if (R.number(m.protocol,"graduated()") != 0 || R.number(m.protocol,"readyToGraduate()") != 0) revert QuoteUnavailable(m.sell ? m.token : m.quoteToken, m.sell ? m.quoteToken : m.token, 0);
        bytes memory reserves = R.read(m.protocol, abi.encodeWithSignature("getReserves()"),64);
        st.quote = R.word(reserves,0); st.tokens = R.word(reserves,1); st.real = R.number(m.protocol,"realQuoteReserve()");
        st.sellable = R.number(m.protocol,"sellableTokens()"); st.fee = R.number(m.protocol,"feeBps()"); st.creator = R.number(m.protocol,"creatorTaxBps()");
        if (st.quote == 0 || st.tokens == 0 || st.fee + st.creator > 2000) revert InvalidAdapterData();
    }
    function _net(uint256 amount, State memory st) private pure returns (uint256) { return amount - amount*st.fee/10000 - amount*st.creator/10000; }
    function _gross(uint256 target, State memory st) private pure returns (uint256) {
        if (target == 0) return 0;
        uint256 denominator = 10000 - st.fee - st.creator;
        uint256 high = (target*10000+denominator-1)/denominator;
        uint256 low = target > 2 ? (target-2)*10000/denominator : 0;
        // Two separately floored fees create at most a three-unit correction at the official 20% cap.
        for (uint256 x = low; x <= high; ++x) if (_net(x,st) >= target) return x;
        revert InvalidAdapterData();
    }
    function _ei(Market memory m, State memory st, uint256 amount) private pure returns (uint256 out) {
        if (amount == 0) return 0;
        if (m.sell) {
            uint256 gross = amount*st.quote/(st.tokens+amount);
            if (gross > st.real) revert InsufficientOutput(st.real,gross);
            return _net(gross,st);
        }
        uint256 net = _net(amount,st); out = net*st.tokens/(st.quote+net);
        if (out > st.sellable) out = st.sellable;
    }
    function _input(Market memory m, uint256 amount) internal view override returns (uint256) { return _ei(m,_state(m),amount); }
    function _output(Market memory m, uint256 amount) internal view override returns (uint256 input, uint256 out) {
        if (amount == 0) revert InvalidAmount("amountOut",0);
        State memory st = _state(m);
        if (m.sell) {
            uint256 gross = _gross(amount,st);
            if (gross >= st.quote || gross > st.real) revert InsufficientOutput(st.real,gross);
            input = (gross*st.tokens+(st.quote-gross)-1)/(st.quote-gross);
        } else {
            if (amount > st.sellable || amount >= st.tokens) revert InsufficientOutput(st.sellable,amount);
            uint256 net = (amount*st.quote+(st.tokens-amount)-1)/(st.tokens-amount);
            input = _gross(net,st);
        }
        out = _ei(m,st,input); if (out < amount) revert InsufficientOutput(out,amount);
    }
    function _swap(Market memory m,uint256 amount,uint256 minimum,address recipient) internal override returns (uint256) {
        (bool ok,bytes memory data) = m.protocol.call{value: !m.sell && m.quoteToken == address(0) ? amount : 0}(
            abi.encodeWithSignature(m.sell ? "sell(uint256,uint256,address)" : "buy(uint256,uint256,address)",amount,minimum,recipient));
        if (!ok) SwapAssets.bubble(data);
        if (data.length != 32) revert InvalidReturnData(m.protocol,bytes4(0)); return abi.decode(data,(uint256));
    }
}
