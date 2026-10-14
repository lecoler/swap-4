// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../../shared/market-lens/MarketTypes.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";
import {ReaderBase} from "../../shared/market-lens/ReaderBase.sol";
import {PriceMath} from "../../shared/market-lens/PriceMath.sol";
import {ICheeseMeltPoolManager as ICheese} from "../interfaces/Launchpads.sol";
import {TokenTaxes} from "./TokenTaxes.sol";

contract CheeseReader is ReaderBase {
    function state(address token,M.Source calldata s) private view returns(ICheese.BondingCurvePool memory p){
        try ICheese(s.registry).getBondingCurvePoolByToken(token) returns(ICheese.BondingCurvePool memory value){return value;}
        catch(bytes memory reason){
            // The official registry reverts for ordinary tokens; preserve other failures.
            if(keccak256(reason)!=keccak256(abi.encodeWithSignature("Error(string)","Pool not found")))revert R.ReadFailed(s.registry,ICheese.getBondingCurvePoolByToken.selector);
        }
    }
    function classify(address token,M.Source calldata s,ICheese.BondingCurvePool memory p) private view returns(M.Classification memory c){
        c=blank(token,s);if(c.readStatus==M.ReadStatus.Unsupported || p.token!=token || p.fundManager==address(0))return c;
        c.platformId=keccak256("cheese");c.rawStatus=p.state;c.quoteToken=p.quoteToken;
        if(p.state==0){c.launchStage=M.Stage.Raising;c.executionProtocol=M.Protocol.Curve;c.canBuy=true;c.canSell=true;c.validFields|=M.MARKET;}
        else{c.launchStage=M.Stage.Graduated;c.canBuy=true;c.canSell=true;c.supportsRecipient=true;}
        return finish(c,p.fundManager);
    }
    function probe(address token,M.Source calldata s) external view override returns(M.Classification memory){return classify(token,s,state(token,s));}
    function inspect(address token,address,M.Source calldata s) external view override returns(M.Info memory info){
        ICheese.BondingCurvePool memory p=state(token,s);info.classification=classify(token,s,p);
        if(info.classification.readStatus!=M.ReadStatus.Matched)return info;
        if(p.tokenType==3 || p.tokenType==4){TokenTaxes.read(info,token,"BUY_TAX_BPS()","SELL_TAX_BPS()",1);info.classification.validFields|=M.TRANSFER_TAX;}
        else TokenTaxes.zero(info);
        uint256 sold=p.initialBase>p.reserveBase?p.initialBase-p.reserveBase:0;
        info.availableToken=token;info.availableAmount=p.totalSellingBase>sold?p.totalSellingBase-sold:0;
        info.raisedAmount=p.reserveQuote>p.initialQuote?p.reserveQuote-p.initialQuote:0;info.classification.validFields|=M.AVAILABLE|M.RAISED;
        if(p.totalSellingBase!=0){info.progressBps=bps(sold,p.totalSellingBase);info.progressBasis=keccak256("SOLD_BASE");info.classification.validFields|=M.PROGRESS;}
        info.capabilityRevision=keccak256(abi.encode(p.state,p.tokenType,p.fundManager));
    }
    function price(address token,M.Source calldata s) external view override returns(M.Info memory info){
        ICheese.BondingCurvePool memory p=state(token,s);info.classification=classify(token,s,p);
        if(info.classification.executionProtocol==M.Protocol.Curve && p.reserveBase!=0 && p.reserveQuote!=0){
            info.quotePrice=PriceMath.ratio(p.reserveQuote,p.reserveBase,int32(uint32(R.decimals(token,18)))-int32(uint32(R.decimals(p.quoteToken,18))));
            info.classification.validFields|=M.RAW_PRICE;
        }
    }
}
