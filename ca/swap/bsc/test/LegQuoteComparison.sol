// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapAdapter, ISwapFunding} from "../../robinhood/SwapTypes.sol";
import {SwapMath} from "../../robinhood/SwapMath.sol";

interface IComparisonFixedQuoter {
    function quotePath(T.QuoteLeg[] calldata,uint256,bool,uint256,T.QuoteContext calldata)
        external returns(T.RouteQuote memory);
}

/// @dev Read-only experiment installed with eth_call state overrides. Never deployed.
contract LegQuoteComparison {
    error Isolated(bool success, bytes data);
    struct Group { T.QuoteLeg[][] choices; }
    struct Outcome {
        bool valid; uint256 predicted; T.QuoteLeg[] path; T.RouteQuote quote; bytes error;
    }
    struct Cache { bytes32[] keys; uint256[] values; bool[] valid; uint256 count; uint256 hits; uint256 failures; }
    struct Report { Outcome[] groups; uint256 gasUsed; uint256 probes; uint256 cacheHits; uint256 failures; uint256 fullChecks; }
    uint256 constant NONE = type(uint256).max;

    // The same wrapper meters the deployed PathQuoter baseline, including its CALL and encoding costs.
    function measure(address target,bytes calldata data) external returns(bytes memory result,uint256 gasUsed) {
        uint256 start=gasleft(); bool ok;(ok,result)=target.call(data);
        if(!ok)assembly("memory-safe"){revert(add(result,32),mload(result))}
        gasUsed=start-gasleft();
    }
    function isolate(address target,bytes calldata data) external {
        require(msg.sender==address(this));
        (bool ok,bytes memory result)=target.call(data);revert Isolated(ok,result);
    }
    function _call(address target,bytes memory data,uint256 budget) private returns(bool,bytes memory) {
        (,bytes memory raw)=address(this).call{gas:budget}(abi.encodeCall(this.isolate,(target,data)));
        if(raw.length<4||bytes4(raw)!=Isolated.selector)return(false,raw);
        // Strip only our own isolated-result selector; protocol errors remain intact.
        assembly("memory-safe"){let size:=mload(raw) raw:=add(raw,4) mstore(raw,sub(size,4))}
        return abi.decode(raw,(bool,bytes));
    }
    function _budgetCall(address target,bytes memory data,uint256 budget) private returns(bool ok,bytes memory result){
        (ok,result)=_call(target,data,budget);
        // Match the client's existing policy: only an empty failure receives a 32m retry.
        if(!ok&&result.length==0&&budget<32_000_000)(ok,result)=_call(target,data,32_000_000);
    }
    function run(Group[] calldata groups,address fixedQuoter,address executor,bool eo,uint256 amount,
        T.QuoteContext calldata context,uint256 probeGas) external returns(Report memory report)
    {
        uint256 start=gasleft();T.FeeConfig memory cfg=ISwapFunding(executor).getFeeConfig();
        address wrapped=ISwapFunding(executor).wrappedNative();
        require(context.finalTransferBps==0&&context.feeCollectionBps==0&&context.feePayoutBps==0);
        uint256 capacity;for(uint256 g;g<groups.length;++g)for(uint256 h;h<groups[g].choices.length;++h)capacity+=groups[g].choices[h].length;
        Cache memory cache=Cache(new bytes32[](capacity),new uint256[](capacity),new bool[](capacity),0,0,0);
        report.groups=new Outcome[](groups.length);
        for(uint256 g;g<groups.length;++g){
            Group calldata group=groups[g];Outcome memory out;out.path=new T.QuoteLeg[](group.choices.length);
            for(uint256 h;h<out.path.length;++h)out.path[h]=group.choices[h][0];
            uint256 feeEdge=_feeEdge(out.path,cfg,wrapped);uint256 current=amount;bool valid=true;bool branching;
            for(uint256 h;h<out.path.length;++h)if(group.choices[h].length>1)branching=true;
            if(branching){
                if(!eo&&feeEdge==0)current=SwapMath.net(current,cfg.bps);
                for(uint256 step;step<out.path.length;++step){
                    uint256 h=eo?out.path.length-1-step:step;
                    if(eo&&feeEdge==h+1)current=SwapMath.gross(current,cfg.bps);
                    uint256 best;uint256 winner=NONE;
                    address recipient=h+1==out.path.length&&feeEdge!=out.path.length?context.recipient:executor;
                    for(uint256 j;j<group.choices[h].length;++j){
                        T.QuoteLeg calldata leg=group.choices[h][j];
                        (bool ok,uint256 value)=_probe(leg,current,eo,recipient,probeGas,cache);
                        if(ok&&value>0&&(winner==NONE||(eo?value<best:value>best))){best=value;winner=j;}
                    }
                    if(winner==NONE){valid=false;out.error=bytes("ALL_LEG_QUOTES_FAILED");break;}
                    out.path[h]=group.choices[h][winner];current=best;
                    if(!eo&&feeEdge==h+1)current=SwapMath.net(current,cfg.bps);
                }
                if(eo&&valid&&feeEdge==0)current=SwapMath.gross(current,cfg.bps);
                out.predicted=current;
            }
            if(valid){
                ++report.fullChecks;
                (bool ok,bytes memory data)=_budgetCall(fixedQuoter,abi.encodeCall(IComparisonFixedQuoter.quotePath,
                    (out.path,feeEdge,eo,amount,context)),probeGas);
                if(ok){out.quote=abi.decode(data,(T.RouteQuote));out.valid=true;if(!branching)out.predicted=eo?out.quote.amountIn:out.quote.amountOut;}
                else out.error=data;
            }
            report.groups[g]=out;
        }
        report.probes=cache.count;report.cacheHits=cache.hits;report.failures=cache.failures;report.gasUsed=start-gasleft();
    }
    function _probe(T.QuoteLeg calldata leg,uint256 amount,bool eo,address recipient,uint256 budget,Cache memory c)
        private returns(bool ok,uint256 value)
    {
        if(leg.adapter==address(0))return(true,amount);
        bytes32 key=keccak256(abi.encode(leg,amount,eo,recipient));
        for(uint256 i;i<c.count;++i)if(c.keys[i]==key){++c.hits;return(c.valid[i],c.values[i]);}
        address[] memory tokens=new address[](2);tokens[0]=leg.tokenIn;tokens[1]=leg.tokenOut;
        bytes[] memory hops=new bytes[](1);hops[0]=leg.data;
        T.SegmentParams memory params=T.SegmentParams(tokens,hops,recipient,leg.context);
        bytes memory data;(ok,data)=_budgetCall(leg.adapter,abi.encodeWithSelector(
            eo?ISwapAdapter.quoteExactOutput.selector:ISwapAdapter.quoteExactInput.selector,params,amount),budget);
        if(ok){T.SegmentAmounts memory q=abi.decode(data,(T.SegmentAmounts));ok=!eo||q.amountOutReceived>=amount;value=eo?q.amountInSpent:q.amountOutReceived;}
        c.keys[c.count]=key;c.valid[c.count]=ok;c.values[c.count++]=value;if(!ok)++c.failures;
    }
    function _feeEdge(T.QuoteLeg[] memory path,T.FeeConfig memory cfg,address wrapped) private pure returns(uint256){
        if(cfg.bps==0||(_feeToken(path[0].tokenIn,cfg,wrapped)&&_feeToken(path[path.length-1].tokenOut,cfg,wrapped)))return NONE;
        if(_feeToken(path[0].tokenIn,cfg,wrapped))return 0;
        for(uint256 i;i<path.length;++i)if(_feeToken(path[i].tokenOut,cfg,wrapped))return i+1;return NONE;
    }
    function _feeToken(address token,T.FeeConfig memory cfg,address wrapped) private pure returns(bool){
        for(uint256 i;i<cfg.tokens.length;++i)if(cfg.tokens[i]==(token==address(0)?wrapped:token))return true;return false;
    }
}
