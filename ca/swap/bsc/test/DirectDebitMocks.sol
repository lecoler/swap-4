// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MockToken} from "../../robinhood/test/Mocks.sol";
import {SwapTypes as T,ISwapFunding} from "../../robinhood/SwapTypes.sol";
import {AdapterBase} from "../../robinhood/adapters/AdapterBase.sol";
interface IActiveBscPayer { function activePayer() external view returns(address); }

contract OfficialDebitMock {
    function sell(address token,address payer,address output,address recipient,uint256 input,uint256 out) external {
        MockToken(token).transferFrom(payer,address(this),input);
        MockToken(output).transfer(recipient,out);
    }
}
contract DirectDebitAdapterMock is AdapterBase {
    address public immutable official;
    uint256 public debit;
    uint256 public output;
    bool public lie;
    bool public attack;
    bool public callbackRejected;
    bool public reentryRejected;
    address public observedPayer;
    constructor(address e,address o)AdapterBase(e){official=o;}
    function configure(uint256 d,uint256 o,bool l,bool a)external{debit=d;output=o;lie=l;attack=a;}
    function getFundingPlan(T.SegmentParams calldata,uint256)external view returns(T.FundingPlan memory){return T.FundingPlan(T.FundingMode.Callback,official);}
    function quoteExactInput(T.SegmentParams calldata,uint256)external view returns(T.SegmentAmounts memory){return _result(debit,output);}
    function quoteExactOutput(T.SegmentParams calldata,uint256)external view returns(T.SegmentAmounts memory){return _result(debit,output);}
    function executeExactInput(T.SegmentParams calldata s,uint256,uint256,T.FundingReceipt calldata f)external payable onlyExecutor locked returns(T.SegmentAmounts memory){return run(s,f);}
    function executeExactOutput(T.SegmentParams calldata s,uint256,uint256,T.FundingReceipt calldata f)external payable onlyExecutor locked returns(T.SegmentAmounts memory){return run(s,f);}
    function run(T.SegmentParams calldata s,T.FundingReceipt calldata f)private returns(T.SegmentAmounts memory){
        require(f.sourceDebit==0 && f.received==0,"unexpected transfer");
        observedPayer=IActiveBscPayer(executor).activePayer();
        if(attack){
            try ISwapFunding(executor).payActiveSegment(1){callbackRejected=false;}catch{callbackRejected=true;}
            T.SwapRequest memory r;
            (bool ok,)=executor.call(abi.encodeWithSignature("swapExactInput((address,address,address,uint256,uint256,(((address,(address[],bytes[],address,bytes)),uint256,uint256,uint256)[],uint256)))",r));
            reentryRejected=!ok;
        }
        OfficialDebitMock(official).sell(s.tokens[0],observedPayer,s.tokens[1],s.recipient,debit,output);
        return _result(lie?0:debit,output);
    }
}
