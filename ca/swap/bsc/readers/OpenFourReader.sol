// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../../shared/market-lens/MarketTypes.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";
import {ReaderBase} from "../../shared/market-lens/ReaderBase.sol";
import {IOpenFourTools} from "../interfaces/Launchpads.sol";
import {TokenTaxes} from "./TokenTaxes.sol";

contract OpenFourReader is ReaderBase {
    struct Config { address tools; address wrappedNative; }
    function state(address token,M.Source calldata s) private view returns(bytes memory){return R.read(s.registry,abi.encodeWithSignature("tokens(address)",token),640);}
    function classify(address token,M.Source calldata s,bytes memory v) private view returns(M.Classification memory c){
        c=blank(token,s);if(c.readStatus==M.ReadStatus.Unsupported || R.word(v,17)!=1 || R.addr(v,3)!=token)return c;
        Config memory cfg=abi.decode(s.config,(Config));c.platformId=keccak256("openfour");c.quoteToken=R.addr(v,9);
        if(c.quoteToken==cfg.wrappedNative)c.quoteToken=address(0);
        c.rawStatus=R.number(token,"tokenPhase()");
        if(c.rawStatus<3){c.launchStage=M.Stage.Raising;c.executionProtocol=M.Protocol.Curve;c.canBuy=R.word(v,18)==0;c.canSell=c.canBuy;c.validFields|=M.MARKET;}
        else if(c.rawStatus>=3){c.launchStage=M.Stage.Graduated;c.canBuy=true;c.canSell=true;c.supportsRecipient=true;}
        return finish(c,s.registry);
    }
    function probe(address token,M.Source calldata s) external view override returns(M.Classification memory){return classify(token,s,state(token,s));}
    function inspect(address token,address,M.Source calldata s) external view override returns(M.Info memory info){
        bytes memory v=state(token,s);info.classification=classify(token,s,v);if(info.classification.readStatus!=M.ReadStatus.Matched)return info;
        TokenTaxes.read(info,token,"buyFeeRate()","sellFeeRate()",1);
        Config memory cfg=abi.decode(s.config,(Config));IOpenFourTools.Snapshot memory snapshot=IOpenFourTools(cfg.tools).getCurveLiquiditySnapshot(token);
        info.capabilityRevision=keccak256(abi.encode(info.classification.rawStatus,R.word(v,2),R.word(v,18),R.word(v,19)));
        if(!snapshot.available)return info;
        info.raisedAmount=snapshot.totalRaised;info.targetRaisedAmount=R.word(v,8);info.availableAmount=snapshot.remainingForSale;info.availableToken=token;
        info.classification.validFields|=M.RAISED|M.TARGET|M.AVAILABLE;
        if(info.targetRaisedAmount!=0){info.progressBps=bps(info.raisedAmount,info.targetRaisedAmount);info.progressBasis=keccak256("RAISED_QUOTE");info.classification.validFields|=M.PROGRESS;}
    }
    function price(address token,M.Source calldata s) external view override returns(M.Info memory info){
        info.classification=classify(token,s,state(token,s));if(info.classification.executionProtocol!=M.Protocol.Curve)return info;
        Config memory cfg=abi.decode(s.config,(Config));IOpenFourTools.Snapshot memory snapshot=IOpenFourTools(cfg.tools).getCurveLiquiditySnapshot(token);
        if(snapshot.available && snapshot.lastPrice!=0){info.quotePrice=M.Decimal(snapshot.lastPrice,-18);info.classification.validFields|=M.RAW_PRICE;}
    }
}
