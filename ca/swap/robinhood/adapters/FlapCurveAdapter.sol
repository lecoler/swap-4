// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {CurveAdapterBase} from "./CurveAdapterBase.sol";
import {SwapTypes as T} from "../SwapTypes.sol";
import {SwapAssets} from "../SwapAssets.sol";
import {SwapMath} from "../SwapMath.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";
import "../SwapErrors.sol";

contract FlapCurveAdapter is CurveAdapterBase {
    address public immutable portal;
    uint8 public immutable getterVersion;
    struct Hop { uint8 version; address portal; address token; address quoteToken; bytes extensionData; }
    struct State { uint256 supply; uint256 limit; uint256 r; uint256 h; uint256 k; uint256 scale; uint256 reserve; uint256 fee; uint256 protocolFee; uint256 tax; }
    struct Input { address inputToken; address outputToken; uint256 inputAmount; }
    struct Swap { address inputToken; address outputToken; uint256 inputAmount; uint256 minOutputAmount; bytes permitData; }
    struct SwapV3 { address inputToken; address outputToken; uint256 inputAmount; uint256 minOutputAmount; bytes permitData; bytes extensionData; }
    constructor(address e,address portal_,uint8 getterVersion_) CurveAdapterBase(e) {
        if (portal_.code.length == 0) revert InvalidContract(portal_);
        if (getterVersion_ != 7 && getterVersion_ != 8) revert InvalidAdapterData();
        portal = portal_; getterVersion = getterVersion_;
    }
    function _raw(address token) private view returns (bytes memory) {
        return R.read(portal,abi.encodeWithSignature(getterVersion == 8 ? "getTokenV8Safe(address)" : "getTokenV7(address)",token),getterVersion == 8 ? 576 : 544);
    }
    function _market(T.SegmentParams calldata s) internal view override returns (Market memory m) {
        _curveShape(s); Hop memory h = abi.decode(s.hopData[0],(Hop));
        if (h.version != 1 || h.portal != portal || h.token == address(0)) revert InvalidAdapterData();
        bytes memory raw = _raw(h.token); bool sell = s.tokens[0] == h.token;
        if (R.addr(raw,9) != h.quoteToken || s.tokens[sell ? 1 : 0] != h.quoteToken || s.tokens[sell ? 0 : 1] != h.token) revert InvalidAdapterData();
        uint256 status = R.word(raw,0);
        if (status != 1 && !(status == 2 && !sell)) revert QuoteUnavailable(s.tokens[0],s.tokens[1],0);
        // Extension payload is opaque to the adapter; only the official Portal selector is callable.
        bytes memory extension = abi.encode(R.word(raw,11) != 0,h.extensionData);
        return Market(portal,h.token,h.quoteToken,sell,true,extension);
    }
    function _state(Market memory m) private view returns (State memory st) {
        bytes memory v = _raw(m.token);
        st.supply = R.word(v,2); st.limit = R.word(v,8); st.r = R.word(v,5); st.h = R.word(v,6); st.k = R.word(v,7);
        uint8 d = R.decimals(m.quoteToken,18); if (d > 18 || st.limit > 1e27 || st.supply > st.limit) revert InvalidAdapterData();
        st.scale = 10 ** (18-d);
        bytes memory fees = R.read(portal,abi.encodeWithSignature("getFeeRate()"),64);
        st.protocolFee = R.word(fees,m.sell ? 1 : 0);
        if (R.number(portal,"enableTaxOnBondingCurve()") != 0) st.tax = R.word(v,m.sell && getterVersion == 8 ? 13 : 12);
        st.fee = st.protocolFee + st.tax;
        if (st.fee >= 10000 || st.k == 0) revert InvalidAdapterData();
        st.reserve = _reserve(st,st.supply);
    }
    function _ceil(uint256 a,uint256 b) private pure returns (uint256) { return a/b + (a%b == 0 ? 0 : 1); }
    function _reserve(State memory s,uint256 supply) private pure returns (uint256) {
        uint256 value = _ceil(s.k*1e18,1e27+s.h-supply);
        return value <= s.r ? 0 : _ceil(value-s.r,s.scale);
    }
    function _ei(Market memory m, State memory s,uint256 amount) private pure returns (uint256) {
        if (amount == 0) return 0;
        if (m.sell) {
            if (amount > s.supply) revert InsufficientOutput(s.supply,amount);
            return _sellNet(s,s.reserve-_reserve(s,s.supply-amount));
        }
        uint256 reserve = s.reserve+SwapMath.net(amount,s.fee);
        uint256 cap = _reserve(s,s.limit); if (reserve > cap) reserve = cap;
        uint256 supply = 1e27+s.h-_ceil(s.k*1e18,s.r+reserve*s.scale);
        if (supply > s.limit) supply = s.limit;
        return supply-s.supply;
    }
    function _sellNet(State memory s,uint256 amount) private pure returns(uint256) {
        // The deployed Portal combines buy fees but rounds protocol fee and tax separately on sells.
        return amount-SwapMath.portion(amount,s.protocolFee)-SwapMath.portion(amount,s.tax);
    }
    function _sellGross(State memory s,uint256 target) private pure returns(uint256) {
        if(target==0)return 0;
        uint256 high=SwapMath.gross(target,s.fee);
        // Separate floors differ from a combined floor by at most one unit.
        // At fee < 10000 the interval contains at most 10001 integers; no external calls.
        for(uint256 x=SwapMath.gross(target-1,s.fee);x<=high;++x)if(_sellNet(s,x)>=target)return x;
        revert InvalidAdapterData();
    }
    function _input(Market memory m,uint256 amount) internal override returns (uint256) {
        (bool ok,bytes memory data) = portal.call(abi.encodeWithSignature("quoteExactInput((address,address,uint256))",
            Input(m.sell ? m.token : m.quoteToken,m.sell ? m.quoteToken : m.token,amount)));
        if (!ok) SwapAssets.bubble(data);
        if (data.length != 32) revert InvalidReturnData(portal,bytes4(0));return abi.decode(data,(uint256));
    }
    function _output(Market memory m,uint256 amount) internal override returns (uint256 input,uint256 output) {
        if (amount == 0) revert InvalidAmount("amountOut",0);
        State memory s = _state(m);
        if (m.sell) {
            uint256 gross = _sellGross(s,amount);
            if (gross > s.reserve) revert InsufficientOutput(s.reserve,gross);
            uint256 requiredDenominator = _ceil(s.k*1e18,s.r+(s.reserve-gross)*s.scale);
            uint256 currentDenominator = 1e27+s.h-s.supply;
            input = requiredDenominator > currentDenominator ? requiredDenominator-currentDenominator : 0;
        } else {
            if (amount > s.limit-s.supply) revert InsufficientOutput(s.limit-s.supply,amount);
            uint256 reserve = _reserve(s,s.supply+amount);
            input = SwapMath.gross(reserve > s.reserve ? reserve-s.reserve : 0,s.fee);
        }
        // Bounded integer correction only; never loop over external quotes or trial swaps.
        for (uint256 i; i < 3 && _ei(m,s,input) < amount; ++i) ++input;
        if (_ei(m,s,input) < amount || (input != 0 && _ei(m,s,input-1) >= amount)) revert QuoteUnavailable(m.token,m.quoteToken,1);
        output = _input(m,input);
        if (output < amount) revert InsufficientOutput(output,amount);
    }
    function _swap(Market memory m,uint256 amount,uint256 minimum,address) internal override returns (uint256) {
        (bool extension,bytes memory payload) = abi.decode(m.extension,(bool,bytes));
        address input = m.sell ? m.token : m.quoteToken; address output = m.sell ? m.quoteToken : m.token;
        bytes memory data = extension || payload.length != 0 ? abi.encodeWithSignature("swapExactInputV3((address,address,uint256,uint256,bytes,bytes))",SwapV3(input,output,amount,minimum,"",payload))
            : abi.encodeWithSignature("swapExactInput((address,address,uint256,uint256,bytes))",Swap(input,output,amount,minimum,""));
        (bool ok,bytes memory result) = portal.call{value: input == address(0) ? amount : 0}(data);
        if (!ok) SwapAssets.bubble(result);
        if (result.length != 32) revert InvalidReturnData(portal,bytes4(data));return abi.decode(result,(uint256));
    }
}
