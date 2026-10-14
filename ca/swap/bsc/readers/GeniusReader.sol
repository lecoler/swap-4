// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../../shared/market-lens/MarketTypes.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";
import {ReaderBase} from "../../shared/market-lens/ReaderBase.sol";
import {IGeniusFactory as G} from "../interfaces/Genius.sol";

contract GeniusReader is ReaderBase {
    function probe(address token,M.Source calldata s) public view override returns(M.Classification memory c) {
        c=blank(token,s); if(c.readStatus==M.ReadStatus.Unsupported)return c;
        (bool ok,bytes memory f)=R.optional(token,abi.encodeWithSignature("launchFactory()"),32);
        if(!ok || R.addr(f,0)!=s.registry)return c;
        G.Launch memory l=G(s.registry).getLaunchedToken(token);
        if(!l.exists)return c;
        if(l.token!=token || l.curve==address(0) || R.addressOf(token,"curve()")!=l.curve
            || R.addressOf(l.curve,"factory()")!=s.registry || R.addressOf(l.curve,"token()")!=token
            || R.addressOf(l.curve,"pairToken()")!=l.pairToken)revert R.InvalidMarket();
        c.platformId=keccak256("genius-fun"); c.quoteToken=l.pairToken; c.rawStatus=l.phase; c.supportsRecipient=true;
        if(l.phase==0) {
            c.launchStage=M.Stage.Raising; c.executionProtocol=M.Protocol.Curve; c.validFields|=M.MARKET;
            if(R.number(l.curve,"graduated()")!=0 || R.number(l.curve,"readyToGraduate()")!=0)c.launchStage=M.Stage.Transition;
            else {c.canBuy=true;c.canSell=true;}
        } else if(l.phase==2) {
            G.Key memory k=G(s.registry).poolKeyFor(token);
            (address manager,address hook)=abi.decode(s.config,(address,address));
            if(k.poolManager!=manager || k.hooks!=hook || k.currency0>=k.currency1
                || !((k.currency0==token && k.currency1==l.pairToken)||(k.currency1==token && k.currency0==l.pairToken))
                || keccak256(abi.encode(k))!=G(s.registry).poolIdFor(token))revert R.InvalidMarket();
            c.launchStage=M.Stage.Graduated; c.executionProtocol=M.Protocol.InfinityCL;
            c.pool.protocol=M.Protocol.InfinityCL;c.pool.manager=manager;c.pool.parameters=k.parameters;
            c.pool.key=M.PoolKey(k.currency0,k.currency1,k.fee,int24(uint24(uint256(k.parameters)>>16)),k.hooks);
            c.canBuy=true;c.canSell=true;c.validFields|=M.MARKET;
        } else c.launchStage=l.phase==1 || l.phase==3?M.Stage.Transition:M.Stage.Unknown;
        return finish(c,l.curve);
    }
    function inspect(address token,address account,M.Source calldata s) external view override returns(M.Info memory info) {
        info.classification=probe(token,s); M.Classification memory c=info.classification;
        if(c.readStatus!=M.ReadStatus.Matched)return info;
        if(c.executionProtocol==M.Protocol.Curve) {
            address curve=c.marketRef.market;
            info.raisedAmount=R.number(curve,"realQuoteReserve()");info.targetRaisedAmount=R.number(curve,"graduationThreshold()");
            info.availableAmount=R.number(curve,"sellableTokens()");info.availableToken=token;
            info.protocolFeeBps=R.number(curve,"feeBps()");info.creatorFeeBps=R.number(curve,"creatorTaxBps()");
            info.sellTaxBps=info.protocolFeeBps+info.creatorFeeBps;
            if(info.sellTaxBps>9900)revert R.InvalidMarket();
            uint256 snipe=R.word(R.read(curve,abi.encodeWithSignature("currentSnipeTaxBps(address)",account),32),0);
            if(snipe>9900-info.sellTaxBps)snipe=9900-info.sellTaxBps;
            info.buyTaxBps=info.sellTaxBps+snipe;
            info.classification.validFields|=M.RAISED|M.TARGET|M.AVAILABLE|M.BUY_TAX|M.SELL_TAX|M.PROTOCOL_FEE|M.CREATOR_FEE;
            if(info.targetRaisedAmount!=0){info.progressBps=bps(info.raisedAmount,info.targetRaisedAmount);info.progressBasis=keccak256("REAL_QUOTE_RESERVE");info.classification.validFields|=M.PROGRESS;}
            info.capabilityRevision=keccak256(abi.encode(c.rawStatus,account,snipe));
        } else if(c.executionProtocol==M.Protocol.InfinityCL) {
            bytes32 id=G(s.registry).poolIdFor(token);
            bytes memory l=R.read(c.pool.key.hooks,abi.encodeWithSignature("launches(bytes32)",id),416);
            if(R.word(l,0)!=1 || R.addr(l,2)!=token || R.addr(l,3)!=c.quoteToken)revert R.InvalidMarket();
            info.protocolFeeBps=R.word(l,10);info.creatorFeeBps=R.word(l,7);
            info.buyTaxBps=info.sellTaxBps=info.protocolFeeBps+info.creatorFeeBps;
            if(info.buyTaxBps>=10000)revert R.InvalidMarket();
            info.classification.validFields|=M.BUY_TAX|M.SELL_TAX|M.PROTOCOL_FEE|M.CREATOR_FEE;
        }
    }
    function price(address token,M.Source calldata s) external view override returns(M.Info memory info) {
        info.classification=probe(token,s);
        if(info.classification.readStatus!=M.ReadStatus.Matched || info.classification.launchStage!=M.Stage.Raising)return info;
        bytes memory r=R.read(info.classification.marketRef.market,abi.encodeWithSignature("getReserves()"),64);
        info.raisedAmount=R.word(r,0);info.availableAmount=R.word(r,1);
        if(info.raisedAmount!=0 && info.availableAmount!=0)info.classification.validFields|=M.RAW_PRICE;
    }
}
