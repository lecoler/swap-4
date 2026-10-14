// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../../shared/market-lens/MarketTypes.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";
import {ReaderBase} from "../../shared/market-lens/ReaderBase.sol";
import {TokenTaxes} from "./TokenTaxes.sol";

contract FourMemeReader is ReaderBase {
    struct Config { address managerV1; address managerV2; }
    function state(address token,M.Source calldata s) private view returns(bytes memory) {
        bytes memory query=abi.encodeWithSignature("getTokenInfo(address)",token);
        (bool ok,bytes memory result)=s.registry.staticcall{gas:400000}(query);
        if(!ok || result.length!=384)revert R.ReadFailed(s.registry,bytes4(query));
        return result;
    }
    function classify(address token,M.Source calldata s,bytes memory v) private view returns(M.Classification memory c) {
        c=blank(token,s);if(c.readStatus==M.ReadStatus.Unsupported)return c;
        uint256 version=R.word(v,0);if(version==0)return c;
        Config memory cfg=abi.decode(s.config,(Config));address manager=R.addr(v,1);
        if(version>2 || manager!=(version==1?cfg.managerV1:cfg.managerV2))revert R.InvalidMarket();
        c.platformId=keccak256("fourmeme");c.quoteToken=R.addr(v,2);c.rawStatus=R.word(v,11);
        c.supportsRecipient=true;
        if(c.rawStatus==0){c.launchStage=M.Stage.Raising;c.executionProtocol=M.Protocol.Curve;c.canBuy=true;c.canSell=true;c.validFields|=M.MARKET;}
        else if(c.rawStatus==1){c.launchStage=M.Stage.Graduated;c.canBuy=true;c.canSell=true;}
        else revert R.InvalidMarket();
        return finish(c,manager);
    }
    function probe(address token,M.Source calldata s) external view override returns(M.Classification memory){return classify(token,s,state(token,s));}
    function inspect(address token,address,M.Source calldata s) external view override returns(M.Info memory info){
        bytes memory v=state(token,s);info.classification=classify(token,s,v);
        if(info.classification.readStatus!=M.ReadStatus.Matched)return info;
        info.protocolFeeBps=R.word(v,4);if(info.protocolFeeBps>=10000)revert R.InvalidMarket();
        info.classification.validFields|=M.PROTOCOL_FEE;
        (bool known,bytes memory tokenInfo)=R.optional(info.classification.marketRef.market,abi.encodeWithSignature("_tokenInfos(address)",token),96);
        if(known){
            uint256 creator=(R.word(tokenInfo,2)>>10)&0x3f;
            if(creator==8 || creator==9){TokenTaxes.read(info,token,"feeRateBuy()","feeRateSell()",100);info.classification.validFields|=M.TRANSFER_TAX;}
            else TokenTaxes.zero(info);
        }
        info.raisedAmount=R.word(v,9);info.targetRaisedAmount=R.word(v,10);info.availableAmount=R.word(v,7);info.availableToken=token;
        info.classification.validFields|=M.RAISED|M.TARGET|M.AVAILABLE;
        if(info.targetRaisedAmount!=0){info.progressBps=bps(info.raisedAmount,info.targetRaisedAmount);info.progressBasis=keccak256("RAISED_QUOTE");info.classification.validFields|=M.PROGRESS;}
        info.capabilityRevision=keccak256(abi.encode(R.word(v,0),R.word(v,6),info.classification.rawStatus));
    }
    function price(address token,M.Source calldata s) external view override returns(M.Info memory info){
        bytes memory v=state(token,s);info.classification=classify(token,s,v);
        if(info.classification.executionProtocol==M.Protocol.Curve && R.word(v,3)!=0){info.quotePrice=M.Decimal(R.word(v,3),-18);info.classification.validFields|=M.RAW_PRICE;}
    }
}
