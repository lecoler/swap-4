// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {CurveAdapterBase} from "../../robinhood/adapters/CurveAdapterBase.sol";
import {SwapTypes as T} from "../../robinhood/SwapTypes.sol";
import {SwapAssets} from "../../robinhood/SwapAssets.sol";
import {SwapMath} from "../../robinhood/SwapMath.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";
import {IGeniusFactory as G} from "../interfaces/Genius.sol";
import "../../robinhood/SwapErrors.sol";

contract GeniusCurveAdapter is CurveAdapterBase {
    address public immutable factory;
    address public immutable legacyFactory;
    struct Hop { uint8 version; address factory; address curve; address token; address quoteToken; }
    struct State { uint256 quote; uint256 tokens; uint256 real; uint256 sellable; uint256 fee; uint256 creator; uint256 snipe; }
    constructor(address e,address current,address legacy) CurveAdapterBase(e) {
        if(current.code.length==0) revert InvalidContract(current);
        if(legacy.code.length==0) revert InvalidContract(legacy);
        factory=current; legacyFactory=legacy;
    }
    function _market(T.SegmentParams calldata s) internal view override returns(Market memory m) {
        _curveShape(s); Hop memory h=abi.decode(s.hopData[0],(Hop));
        if(h.version!=1 || (h.factory!=factory && h.factory!=legacyFactory) || h.token==address(0)) revert InvalidAdapterData();
        G.Launch memory l=G(h.factory).getLaunchedToken(h.token);
        if(!l.exists || l.token!=h.token || l.curve!=h.curve || l.pairToken!=h.quoteToken || l.phase!=0
            || R.addressOf(h.token,"launchFactory()")!=h.factory || R.addressOf(h.token,"curve()")!=h.curve
            || R.addressOf(h.curve,"factory()")!=h.factory || R.addressOf(h.curve,"token()")!=h.token
            || R.addressOf(h.curve,"pairToken()")!=h.quoteToken) revert InvalidAdapterData();
        bool sell=s.tokens[0]==h.token;
        if(s.tokens[sell?1:0]!=h.quoteToken || s.tokens[sell?0:1]!=h.token) revert InvalidAdapterData();
        return Market(h.curve,h.token,h.quoteToken,sell,false,abi.encode(s.recipient));
    }
    function _state(Market memory m) private view returns(State memory st) {
        if(R.number(m.protocol,"graduated()")!=0 || R.number(m.protocol,"readyToGraduate()")!=0)
            revert QuoteUnavailable(m.sell?m.token:m.quoteToken,m.sell?m.quoteToken:m.token,0);
        bytes memory r=R.read(m.protocol,abi.encodeWithSignature("getReserves()"),64);
        st.quote=R.word(r,0); st.tokens=R.word(r,1); st.real=R.number(m.protocol,"realQuoteReserve()");
        st.sellable=R.number(m.protocol,"sellableTokens()"); st.fee=R.number(m.protocol,"feeBps()"); st.creator=R.number(m.protocol,"creatorTaxBps()");
        if(st.quote==0 || st.tokens==0 || st.sellable>st.tokens || st.fee+st.creator>9900) revert InvalidAdapterData();
        if(!m.sell) {
            st.snipe=R.word(R.read(m.protocol,abi.encodeWithSignature("currentSnipeTaxBps(address)",abi.decode(m.extension,(address))),32),0);
            uint256 cap=9900-st.fee-st.creator;
            if(st.snipe>cap) st.snipe=cap;
        }
    }
    function _net(uint256 a,State memory s) private pure returns(uint256) {
        return a-SwapMath.portion(a,s.fee)-SwapMath.portion(a,s.creator)-SwapMath.portion(a,s.snipe);
    }
    function _gross(uint256 target,State memory s) private pure returns(uint256) {
        if(target==0)return 0;
        uint256 d=10000-s.fee-s.creator-s.snipe;
        uint256 high=(target*10000+d-1)/d;
        uint256 low=target>3?(target-3)*10000/d:0;
        // Separate fee floors can make net input non-monotonic by one unit.
        // The 1% minimum net bounds this exact correction to at most 301 units.
        for(uint256 x=low;x<=high;++x) if(_net(x,s)>=target)return x;
        revert InvalidAdapterData();
    }
    function _ei(Market memory m,State memory s,uint256 amount) private pure returns(uint256 out) {
        if(amount==0)return 0;
        if(m.sell) {
            uint256 gross=amount*s.quote/(s.tokens+amount);
            if(gross>s.real)revert InsufficientOutput(s.real,gross);
            return _net(gross,s);
        }
        uint256 net=_net(amount,s); out=net*s.tokens/(s.quote+net);
        if(out>s.sellable)out=s.sellable;
    }
    function _input(Market memory m,uint256 amount) internal view override returns(uint256) {return _ei(m,_state(m),amount);}
    function _output(Market memory m,uint256 amount) internal view override returns(uint256 input,uint256 out) {
        if(amount==0)revert InvalidAmount("amountOut",0);
        State memory s=_state(m);
        if(m.sell) {
            uint256 gross=_gross(amount,s);
            if(gross>=s.quote || gross>s.real)revert InsufficientOutput(s.real,gross);
            input=(gross*s.tokens+s.quote-gross-1)/(s.quote-gross);
        } else {
            if(amount>s.sellable || amount>=s.tokens)revert InsufficientOutput(s.sellable,amount);
            input=_gross((amount*s.quote+s.tokens-amount-1)/(s.tokens-amount),s);
        }
        out=_ei(m,s,input); if(out<amount)revert InsufficientOutput(out,amount);
    }
    function _swap(Market memory m,uint256 amount,uint256 minimum,address recipient) internal override returns(uint256) {
        (bool ok,bytes memory data)=m.protocol.call{value:!m.sell && m.quoteToken==address(0)?amount:0}(
            abi.encodeWithSignature(m.sell?"sell(uint256,uint256,address)":"buy(uint256,uint256,address)",amount,minimum,recipient));
        if(!ok)SwapAssets.bubble(data);
        if(data.length!=32)revert InvalidReturnData(m.protocol,bytes4(0));
        return abi.decode(data,(uint256));
    }
}
