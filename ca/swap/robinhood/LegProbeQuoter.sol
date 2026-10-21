// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapAdapter} from "./SwapTypes.sol";
import {SwapAssets, IWrappedSwap, IERC20Swap} from "./SwapAssets.sol";
import {LayeredPathQuoter} from "./LayeredPathQuoter.sol";
import {LegExecutionFailed} from "./SwapErrors.sol";

/// @notice Read-only executor overlay for eth_call, NOT an execution entry point.
/// @dev Installed at the existing Executor address only through stateOverride.
/// This preserves adapters' immutable executor/callback address. Every funded
/// item reverts in isolation. No user balance/allowance or token storage is edited.
contract LegProbeQuoter {
    error Unauthorized();
    error Unknown();
    error Outcome(uint8 state); // 0 unknown, 1 executed, 2 definite leg failure
    struct Funding { address token; T.QuoteLeg[] path; }
    address transient private wrapped;
    address transient private layered;
    address transient private activeAdapter;
    address transient private activeToken;
    address transient private activeTarget;
    address transient private activeSource;
    address transient private payer;
    address transient private initialToken;
    uint256 transient private remaining;
    bool transient private paying;
    bool transient private callback;

    // SwapExecutor has owner in slot 0, pendingOwner in slot 1 and config in
    // slot 2. Compilation verifies this layout before producing the overlay.
    function getFeeConfig() external view returns(T.FeeConfig memory) {
        T.FeeConfig storage config;
        assembly ("memory-safe") { config.slot := 2 }
        return config;
    }
    function wrappedNative() external view returns(address) { return wrapped; }
    receive() external payable {}

    function quote(LayeredPathQuoter.Request calldata r,address fixedQuoter,address layeredQuoter,address wrapped_,
        uint256 probeGas,bool eo,uint256 startGroup,bytes calldata memo,bytes calldata funding)
        external returns(LayeredPathQuoter.Result memory result)
    {
        if(layered!=address(0)||wrapped_==address(0)||layeredQuoter==address(this))revert Unauthorized();
        wrapped=wrapped_;layered=layeredQuoter;payer=msg.sender;initialToken=r.tokenIn;
        result=LayeredPathQuoter(layeredQuoter).quoteChecked(r,fixedQuoter,address(this),probeGas,eo,startGroup,memo,funding);
        // Nitro's NUMBER is the parent-chain height, not the RPC block tag.
        // Keep that height inside the memo; expose the native height for the
        // next eth_call so it evaluates the same state without an extra RPC.
        (bool nativeNumber,bytes memory number)=address(100).staticcall(abi.encodeWithSignature("arbBlockNumber()"));
        if(nativeNumber&&number.length==32)result.blockNumber=abi.decode(number,(uint256));
        delete wrapped;delete layered;delete payer;delete initialToken;
    }

    function probeLeg(T.QuoteLeg calldata leg,uint256 amount,bool eo,uint256 quoted,address recipient,bytes calldata funding)
        external returns(uint8)
    {
        if(msg.sender!=layered||layered==address(0))revert Unauthorized();
        // A depleted RPC gas budget is unknown, never a pool failure.
        try this.run{gas:gasleft()>100_000?gasleft()-100_000:0}(leg,amount,eo,quoted,recipient,funding) { return 0; }
        catch(bytes memory data) {
            if(data.length==36&&bytes4(data)==Outcome.selector) {
                uint256 state;assembly ("memory-safe") { state:=mload(add(data,36)) }
                return state<=2?uint8(state):0;
            }
            return 0;
        }
    }

    function run(T.QuoteLeg calldata leg,uint256 amount,bool eo,uint256 quoted,address recipient,bytes calldata encoded) external {
        if(msg.sender!=address(this))revert Unauthorized();
        if(leg.adapter==address(0)||amount==0||quoted==0)revert Unknown();
        uint256 input=eo?quoted:amount;
        bool fromPayer=leg.tokenIn==initialToken&&leg.tokenIn!=address(0);
        if(fromPayer){
            // Preserve the real first-leg payment role. Do not replace an
            // unfunded/unapproved wallet with synthetic token storage.
            if(SwapAssets.balance(leg.tokenIn,payer)<input||IERC20Swap(leg.tokenIn).allowance(payer,address(this))<input)revert Unknown();
        }
        Funding[] memory funding=abi.decode(encoded,(Funding[]));
        bool funded=fromPayer||leg.tokenIn==address(0)&&address(this).balance>=input;
        if(!funded&&leg.tokenIn==wrapped) { IWrappedSwap(wrapped).deposit{value:input}();funded=true; }
        for(uint256 i;!funded&&i<funding.length;++i)if(funding[i].token==leg.tokenIn){
            T.QuoteLeg[] memory path=funding[i].path;
            // Funding must not modify the pool/manager used by the tested leg.
            // Manager protocols share state; conservatively treat them as overlapping.
            for(uint256 j;j<path.length;++j)if(path[j].adapter==leg.adapter&&
                (uint8(leg.protocol)>=2||keccak256(path[j].data)==keccak256(leg.data)))revert Unknown();
            _fund(path,input,leg.tokenIn);funded=true;
        }
        if(!funded||!fromPayer&&SwapAssets.balance(leg.tokenIn,address(this))<input)revert Unknown();
        // Input preparation/transfer/approval failure is not evidence against a pool.
        T.SegmentParams memory params=_params(leg,recipient);
        T.FundingPlan memory fp=ISwapAdapter(leg.adapter).getFundingPlan(params,input);
        T.FundingReceipt memory receipt=_prepare(leg.adapter,leg.tokenIn,fp,input,fromPayer);
        uint256 beforeOut=SwapAssets.balance(leg.tokenOut,recipient);
        uint256 value=fp.mode==T.FundingMode.Native?input:0;
        (bool ok,bytes memory data)=leg.adapter.call{value:value}(abi.encodeWithSelector(
            eo?ISwapAdapter.executeExactOutput.selector:ISwapAdapter.executeExactInput.selector,
            params,eo?amount:input,eo?input:0,receipt));
        if(!ok){
            // Only the adapter's localized, matching swap failure excludes a leg.
            // Empty reverts, allowance/balance errors and unknown protocol errors do not.
            if(data.length>=196&&bytes4(data)==LegExecutionFailed.selector){
                address adapter;address pool;address tokenIn;address tokenOut;
                uint256 offset;uint256 length;
                assembly ("memory-safe") {
                    adapter:=mload(add(data,36)) pool:=mload(add(data,68))
                    tokenIn:=mload(add(data,100)) tokenOut:=mload(add(data,132))
                    offset:=mload(add(data,164)) length:=mload(add(data,196))
                }
                if(offset==160&&length>0&&length<=data.length-196&&leg.protocol==T.Protocol.V2&&adapter==leg.adapter&&tokenIn==leg.tokenIn&&tokenOut==leg.tokenOut
                    &&pool==abi.decode(leg.data,(T.V2Hop)).pair)revert Outcome(2);
            }
            revert Unknown();
        }
        uint256 afterOut=SwapAssets.balance(leg.tokenOut,recipient);
        if(afterOut<=beforeOut||eo&&afterOut-beforeOut<amount)revert Unknown();
        revert Outcome(1);
    }

    function _fund(T.QuoteLeg[] memory path,uint256 target,address token) private {
        if(path.length==0||path[0].tokenIn!=address(0)||path[path.length-1].tokenOut!=token)revert Unknown();
        uint256[] memory amounts=new uint256[](path.length+1);amounts[path.length]=target;
        for(uint256 i=path.length;i>0;){--i;
            if(i+1<path.length&&path[i].tokenOut!=path[i+1].tokenIn)revert Unknown();
            if(path[i].adapter==address(0)) {
                if(path[i].tokenIn!=address(0)||path[i].tokenOut!=wrapped)revert Unknown();
                amounts[i]=amounts[i+1];
            }else{
                T.SegmentAmounts memory q=ISwapAdapter(path[i].adapter).quoteExactOutput(_params(path[i],address(this)),amounts[i+1]);
                if(q.amountOutReceived<amounts[i+1])revert Unknown();amounts[i]=q.amountInSpent;
            }
        }
        if(amounts[0]>address(this).balance)revert Unknown();
        for(uint256 i;i<path.length;++i){
            T.QuoteLeg memory l=path[i];
            if(l.adapter==address(0)){IWrappedSwap(wrapped).deposit{value:amounts[i]}();continue;}
            T.SegmentParams memory params=_params(l,address(this));
            T.FundingPlan memory fp=ISwapAdapter(l.adapter).getFundingPlan(params,amounts[i]);
            T.FundingReceipt memory receipt=_prepare(l.adapter,l.tokenIn,fp,amounts[i],false);
            ISwapAdapter(l.adapter).executeExactOutput{value:fp.mode==T.FundingMode.Native?amounts[i]:0}
                (params,amounts[i+1],amounts[i],receipt);
            if(fp.mode==T.FundingMode.Approval)SwapAssets.approve(l.tokenIn,fp.target,0);
            delete activeAdapter;delete remaining;
        }
    }
    function _params(T.QuoteLeg memory l,address recipient) private pure returns(T.SegmentParams memory p){
        p.tokens=new address[](2);p.tokens[0]=l.tokenIn;p.tokens[1]=l.tokenOut;
        p.hopData=new bytes[](1);p.hopData[0]=l.data;p.context=l.context;p.recipient=recipient;
    }
    function _prepare(address adapter,address token,T.FundingPlan memory fp,uint256 amount,bool fromPayer) private returns(T.FundingReceipt memory receipt){
        if(fp.target==address(0)||fp.target==address(this)||fp.target.code.length==0)revert Unknown();
        activeAdapter=adapter;activeToken=token;activeTarget=fp.target;remaining=amount;
        activeSource=fromPayer?payer:address(this);
        callback=fp.mode==T.FundingMode.Callback;
        if(fp.mode==T.FundingMode.Prepay)receipt=_pay(amount);
        else if(fp.mode==T.FundingMode.Approval){
            if(fromPayer)revert Unknown();SwapAssets.approve(token,fp.target,amount);
        }
        else if(fp.mode==T.FundingMode.Native){
            if(token!=address(0)||fp.target!=adapter)revert Unknown();
            receipt=T.FundingReceipt(amount,amount,fp.target.balance);remaining=0;
        }
    }
    function payActiveSegment(uint256 amount) external returns(T.FundingReceipt memory){
        if(msg.sender!=activeAdapter||paying||!callback)revert Unauthorized();return _pay(amount);
    }
    function _pay(uint256 amount) private returns(T.FundingReceipt memory receipt){
        if(amount>remaining)revert Unknown();paying=true;remaining-=amount;
        uint256 beforeBalance=SwapAssets.balance(activeToken,activeTarget);
        if(activeSource==address(this))SwapAssets.send(activeToken,activeTarget,amount);
        else SwapAssets.pull(activeToken,activeSource,activeTarget,amount);
        uint256 afterBalance=SwapAssets.balance(activeToken,activeTarget);
        if(afterBalance<beforeBalance)revert Unknown();paying=false;
        return T.FundingReceipt(amount,afterBalance-beforeBalance,beforeBalance);
    }
}
