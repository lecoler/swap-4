// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MonotonicCurveAdapter} from "./MonotonicCurveAdapter.sol";
import {IFourMemeHelper3 as IHelper,IFourMemeTokenManager as IManager,IFourMemeTradingAdapter as ISeller} from "../interfaces/Launchpads.sol";
import {SwapTypes as T,ISwapFunding} from "../../robinhood/SwapTypes.sol";
import {SwapAssets} from "../../robinhood/SwapAssets.sol";
import {SwapMath} from "../../robinhood/SwapMath.sol";
import "../../robinhood/SwapErrors.sol";
interface IActivePayer { function activePayer() external view returns(address); }
interface IFourWrapped { function withdraw(uint256)external; }

contract FourMemeCurveAdapter is MonotonicCurveAdapter {
    address public immutable helper;
    address public immutable managerV1;
    address public immutable managerV2;
    address public immutable seller;
    address public immutable wrappedNative;
    struct Hop { uint8 version; address token; address quoteToken; }
    constructor(address e,address h,address v1,address v2,address seller_) MonotonicCurveAdapter(e) {
        if(h.code.length==0 || v1.code.length==0 || v2.code.length==0 || seller_.code.length==0) revert InvalidAdapterData();
        helper=h;managerV1=v1;managerV2=v2;seller=seller_;wrappedNative=ISwapFunding(e).wrappedNative();
        if(ISeller(seller_).FOUR_MEME_TOKEN_MANAGER()!=v2 || ISeller(seller_).NATIVE_TOKEN_ADDRESS()!=address(0)) revert InvalidAdapterData();
    }
    function _market(T.SegmentParams calldata s) internal view override returns(Market memory) {
        _curveShape(s);Hop memory h=abi.decode(s.hopData[0],(Hop));
        (uint256 version,address manager,address quote,,,,,,,,,bool migrated)=IHelper(helper).getTokenInfo(h.token);
        bool sell=s.tokens[0]==h.token;
        if(h.version!=1 || version<1 || version>2 || manager!=(version==1?managerV1:managerV2) || migrated
            || quote!=h.quoteToken || s.tokens[sell?1:0]!=quote || s.tokens[sell?0:1]!=h.token) revert InvalidAdapterData();
        return Market(manager,h.token,quote,sell,false,abi.encode(version));
    }
    function _input(Market memory m,uint256 amount) internal view override returns(uint256 output) {
        address manager;address quote;
        if(m.sell) {
            amount=amount/1e9*1e9;
            (manager,quote,output,)=IHelper(helper).trySell(m.token,amount);
        } else {
            (manager,quote,output,,,,,)=IHelper(helper).tryBuy(m.token,0,amount);
        }
        if(manager!=m.protocol || quote!=m.quoteToken) revert InvalidAdapterData();
    }
    function _output(Market memory m,uint256 target) internal override returns(uint256 input,uint256 output) {
        (input,output)=super._output(m,target);
        if(m.sell) { input=(input+1e9-1)/1e9*1e9;output=_input(m,input); }
        if(output<target) revert InsufficientOutput(output,target);
    }
    function getFundingPlan(T.SegmentParams calldata s,uint256 budget) public view override returns(T.FundingPlan memory) {
        Market memory m=_market(s);
        return m.sell ? T.FundingPlan(T.FundingMode.Callback,m.protocol) : super.getFundingPlan(s,budget);
    }
    function executeExactInput(T.SegmentParams calldata s,uint256 amount,uint256 minimum,T.FundingReceipt calldata f)
        public payable override onlyExecutor locked returns(T.SegmentAmounts memory)
    {
        Market memory m=_market(s);
        return m.sell ? _sell(s,m,amount,minimum,f,false) : _execute(s,amount,minimum,f,false);
    }
    function executeExactOutput(T.SegmentParams calldata s,uint256 amount,uint256 maximum,T.FundingReceipt calldata f)
        public payable override onlyExecutor locked returns(T.SegmentAmounts memory)
    {
        Market memory m=_market(s);
        return m.sell ? _sell(s,m,maximum,amount,f,true) : _execute(s,maximum,amount,f,true);
    }
    function _sell(T.SegmentParams calldata s,Market memory m,uint256 maximum,uint256 minimum,T.FundingReceipt calldata f,bool eo)
        private returns(T.SegmentAmounts memory)
    {
        if(msg.value!=0 || f.sourceDebit!=0 || f.received!=0 || f.targetBaseline!=0) revert InvalidAdapterData();
        T.TransferLoss memory loss=_loss(s);
        if(loss.fundingBps!=0 || loss.paymentBps[0]!=0) revert InvalidAdapterData();
        address payer=IActivePayer(executor).activePayer();
        if(payer!=tx.origin) revert InvalidAddress("payer",payer);
        uint256 amount=maximum/1e9*1e9;
        if(eo) (amount,)=_output(m,SwapMath.gross(minimum,loss.outputBps[0]));
        if(amount==0 || amount>maximum) revert InputLimitExceeded(amount,maximum);
        uint256 beforeInput=SwapAssets.balance(m.token,payer);
        uint256 beforeOutput=SwapAssets.balance(m.quoteToken,s.recipient);
        if(abi.decode(m.extension,(uint256))==1) {
            try IHelper(helper).sellForEth(0,m.token,payer,s.recipient,amount,0) {}
            catch(bytes memory reason){_failLeg(s,0,reason);}
        }
        else if(m.quoteToken==address(0)) {
            // The official V2 seller pays wrapped native even though Helper's
            // quote currency is address(0). Convert only this execution's receipt.
            uint256 wrappedBefore=SwapAssets.balance(wrappedNative,address(this));
            uint256 nativeBefore=address(this).balance;
            try ISeller(seller).sellBase(address(this),m.token,abi.encode(amount)) {}
            catch(bytes memory reason){_failLeg(s,0,reason);}
            uint256 wrappedReceived=_increase(wrappedNative,address(this),wrappedBefore);
            if(wrappedReceived!=0)IFourWrapped(wrappedNative).withdraw(wrappedReceived);
            SwapAssets.send(address(0),s.recipient,_increase(address(0),address(this),nativeBefore));
        } else {
            try ISeller(seller).sellBase(s.recipient,m.token,abi.encode(amount)) {}
            catch(bytes memory reason){_failLeg(s,0,reason);}
        }
        uint256 afterInput=SwapAssets.balance(m.token,payer);
        if(afterInput>beforeInput) revert InvalidBalanceDelta(m.token,beforeInput,afterInput);
        uint256 spent=beforeInput-afterInput;uint256 got=_increase(m.quoteToken,s.recipient,beforeOutput);
        if(spent>maximum) revert InputLimitExceeded(spent,maximum);
        if(got<minimum) revert InsufficientOutput(got,minimum);
        return _result(spent,got);
    }
    function _swap(Market memory m,uint256 amount,uint256 minimum,address recipient) internal override returns(uint256) {
        if(m.sell) revert InvalidAdapterData();
        if(abi.decode(m.extension,(uint256))==1) IManager(m.protocol).purchaseTokenAMAP{value:m.quoteToken==address(0)?amount:0}(0,m.token,recipient,amount,minimum);
        else IManager(m.protocol).buyTokenAMAP{value:m.quoteToken==address(0)?amount:0}(m.token,recipient,amount,minimum);
        return 0;
    }
}
