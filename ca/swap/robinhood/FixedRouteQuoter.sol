// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapAdapter, ISwapFunding, ISwapQuoteScope} from "./SwapTypes.sol";
import {SwapMath} from "./SwapMath.sol";
import "./SwapErrors.sol";

/// @notice Refreshes quantities only. Never changes pools, segments or fee anchor.
contract FixedRouteQuoter {
    address public immutable executor;
    address public immutable wrappedNative;
    uint256 private constant NONE = type(uint256).max;
    struct Scope { bytes32[] ids; uint256 count; }

    constructor(address executor_) {
        if (executor_.code.length == 0) revert InvalidContract(executor_);
        executor = executor_; wrappedNative = ISwapFunding(executor_).wrappedNative();
    }
    function requoteFixedExactInput(T.ExecutionPlan calldata plan, uint256 amount, T.QuoteContext calldata context)
        external returns (T.RouteQuote memory) { return _quote(plan,amount,context,false); }
    function requoteFixedExactOutput(T.ExecutionPlan calldata plan, uint256 amount, T.QuoteContext calldata context)
        external returns (T.RouteQuote memory) { return _quote(plan,amount,context,true); }

    /// @notice Preserves the transfer model when composing already selected legs.
    function mergeContext(bytes memory previous,uint256 hops,T.Protocol protocol,bytes memory next,bool eo)
        public pure returns(bool,bytes memory)
    {
        if(protocol==T.Protocol.Internal)return(false,"");
        if(previous.length==0&&next.length==0)return(true,"");
        T.TransferLoss memory a=_loss(previous,hops);T.TransferLoss memory b=_loss(next,1);
        if(b.fundingBps!=0)return(false,"");
        if(protocol==T.Protocol.V3&&eo&&b.paymentBps[0]!=0)return(false,"");
        if((protocol==T.Protocol.V4||protocol==T.Protocol.InfinityCL||protocol==T.Protocol.InfinityBin)&&
            (a.outputBps[a.outputBps.length-1]!=0||b.paymentBps[0]!=0))return(false,"");
        T.TransferLoss memory c;c.fundingBps=a.fundingBps;
        c.outputBps=new uint16[](a.outputBps.length+1);c.paymentBps=new uint16[](a.paymentBps.length+1);
        for(uint256 i;i<a.outputBps.length;++i){c.outputBps[i]=a.outputBps[i];c.paymentBps[i]=a.paymentBps[i];}
        c.outputBps[a.outputBps.length]=b.outputBps[0];c.paymentBps[a.paymentBps.length]=b.paymentBps[0];
        return(true,abi.encode(c));
    }
    function _loss(bytes memory context,uint256 n) private pure returns(T.TransferLoss memory l){
        if(context.length==0){l.outputBps=new uint16[](n);l.paymentBps=new uint16[](n);}
        else l=abi.decode(context,(T.TransferLoss));
        if(l.outputBps.length!=n||l.paymentBps.length!=n)revert InvalidAdapterData();
    }

    function buildPlan(T.QuoteLeg[] calldata path,uint256 feeEdge,bool eo)
        public view returns(T.ExecutionPlan memory plan)
    {
        (plan.segments,plan.feeNode)=_steps(path,feeEdge,eo);
    }
    /// @notice Builds and quotes in one isolated call frame, avoiding retained per-route plans in PathQuoter.
    function quotePath(T.QuoteLeg[] calldata path,uint256 feeEdge,bool eo,uint256 amount,T.QuoteContext calldata context)
        external returns(T.RouteQuote memory)
    { return _quote(buildPlan(path,feeEdge,eo),amount,context,eo); }

    function _steps(T.QuoteLeg[] calldata path,uint256 feeEdge,bool eo) private view returns(T.SegmentPlan[] memory steps,uint256 feeNode){
        steps=new T.SegmentPlan[](path.length);feeNode=NONE;uint256 count;
        for(uint256 i;i<path.length;++i){
            if(i==feeEdge)feeNode=count;
            bool merged;
            if(count!=0&&i!=feeEdge&&path[i].adapter!=address(0)&&steps[count-1].segment.adapter==path[i].adapter){
                T.SegmentParams memory old=steps[count-1].segment.params;
                (bool compatible,bytes memory context)=mergeContext(old.context,old.hopData.length,path[i].protocol,path[i].context,eo);
                if(compatible){
                    address[] memory tokens=new address[](old.tokens.length+1);bytes[] memory data=new bytes[](old.hopData.length+1);
                    for(uint256 j;j<old.tokens.length;++j)tokens[j]=old.tokens[j];tokens[old.tokens.length]=path[i].tokenOut;
                    for(uint256 j;j<old.hopData.length;++j)data[j]=old.hopData[j];data[old.hopData.length]=path[i].data;
                    steps[count-1].segment.params=T.SegmentParams(tokens,data,executor,context);merged=true;
                }
            }
            if(!merged){
                address[] memory tokens=new address[](2);tokens[0]=path[i].tokenIn;tokens[1]=path[i].tokenOut;
                bytes[] memory data=new bytes[](1);data[0]=path[i].data;
                steps[count++].segment=T.RouteSegment(path[i].adapter,T.SegmentParams(tokens,data,executor,path[i].context));
            }
        }
        if(feeEdge==path.length)feeNode=count;
        assembly("memory-safe"){mstore(steps,count)}
    }

    /// @notice Lower bound after pool filtering; wraps cost zero, swaps cost one.
    function minimumHops(address[] calldata from,address[] calldata to,bool[] calldata swaps,address goal,bool eo)
        public pure returns(address[] memory coins,uint256[] memory distance)
    {
        if(from.length!=to.length||from.length!=swaps.length)revert InvalidAdapterData();
        coins=new address[](from.length*2+1);coins[0]=goal;uint256 n=1;
        uint256[] memory a=new uint256[](from.length);uint256[] memory b=new uint256[](from.length);
        for(uint256 i;i<from.length;++i){
            a[i]=_coinIndex(coins,n,eo?to[i]:from[i]);if(a[i]==n)coins[n++]=eo?to[i]:from[i];
            b[i]=_coinIndex(coins,n,eo?from[i]:to[i]);if(b[i]==n)coins[n++]=eo?from[i]:to[i];
        }
        assembly("memory-safe"){mstore(coins,n)}
        distance=new uint256[](n);for(uint256 i=1;i<n;++i)distance[i]=NONE;
        for(uint256 pass;pass<n;++pass){
            bool changed;
            for(uint256 i;i<from.length;++i){
                if(distance[b[i]]==NONE)continue;
                uint256 d=distance[b[i]]+(swaps[i]?1:0);
                if(d<distance[a[i]]){distance[a[i]]=d;changed=true;}
            }
            if(!changed)break;
        }
    }
    function traversal(address[] calldata from,address[] calldata to,bool[] calldata swaps,address start,address goal,bool eo)
        external pure returns(uint256 startIndex,uint256[] memory distance,uint256[][] memory outgoing,uint256[] memory destinations)
    {
        address[] memory coins;(coins,distance)=minimumHops(from,to,swaps,goal,eo);
        outgoing=new uint256[][](coins.length);destinations=new uint256[](from.length);
        for(uint256 node;node<coins.length;++node){
            if(coins[node]==start)startIndex=node;
            uint256 count;for(uint256 i;i<from.length;++i)if((eo?to[i]:from[i])==coins[node])++count;
            outgoing[node]=new uint256[](count);count=0;
            for(uint256 i;i<from.length;++i){
                if((eo?to[i]:from[i])==coins[node])outgoing[node][count++]=i;
                if((eo?from[i]:to[i])==coins[node])destinations[i]=node;
            }
        }
    }
    function _coinIndex(address[] memory coins,uint256 n,address token) private pure returns(uint256){
        for(uint256 i;i<n;++i)if(coins[i]==token)return i;return n;
    }

    function _quote(T.ExecutionPlan memory plan, uint256 amount, T.QuoteContext calldata context, bool eo)
        private returns (T.RouteQuote memory result)
    {
        if (amount == 0) revert InvalidAmount(eo ? bytes32("amountOut") : bytes32("amountIn"),amount);
        if (context.recipient == address(0) || context.recipient == executor) revert InvalidAddress("recipient",context.recipient);
        if (context.finalTransferBps >= 10_000 || context.feeCollectionBps >= 10_000 || context.feePayoutBps >= 10_000) revert InvalidAdapterData();
        T.FeeConfig memory cfg = ISwapFunding(executor).getFeeConfig();
        _validate(plan,cfg);
        _checkScopes(plan);
        bool charge = plan.feeNode != NONE;
        bool finalTransfer = charge && plan.feeNode == plan.segments.length;
        if (!finalTransfer && context.finalTransferBps != 0) revert InvalidAdapterData();
        uint256 current = eo && finalTransfer ? SwapMath.gross(amount,context.finalTransferBps) : amount;
        uint256 feeAmount;
        if (eo) {
            for (uint256 cursor = plan.segments.length; cursor != 0; --cursor) {
                if (charge && plan.feeNode == cursor) {
                    uint256 gross = SwapMath.gross(current,cfg.bps); feeAmount = gross-current; current = gross;
                }
                uint256 i = cursor-1;
                T.SegmentPlan memory step = plan.segments[i];
                step.segment.params.recipient = cursor == plan.segments.length && !finalTransfer ? context.recipient : executor;
                T.SegmentAmounts memory quoted = _segment(step.segment,current,true);
                if (quoted.amountOutReceived < current) revert InsufficientOutput(quoted.amountOutReceived,current);
                step.amountOut = current; step.fundingAmount = quoted.amountInSpent; step.amountInMax = quoted.amountInSpent;
                plan.segments[i] = step; current = quoted.amountInSpent;
            }
            if (charge && plan.feeNode == 0) {
                uint256 gross = SwapMath.gross(current,cfg.bps); feeAmount = gross-current; current = gross;
            }
            result.amountIn = current; result.amountOut = amount;
        } else {
            if (charge && plan.feeNode == 0) { feeAmount = _fee(current,cfg.bps); current -= feeAmount; }
            for (uint256 i;i<plan.segments.length;++i) {
                T.SegmentPlan memory step = plan.segments[i];
                step.segment.params.recipient = i+1 == plan.segments.length && !finalTransfer ? context.recipient : executor;
                T.SegmentAmounts memory quoted = _segment(step.segment,current,false);
                step.fundingAmount = current; step.amountInMax = current; step.amountOut = quoted.amountOutReceived;
                plan.segments[i] = step; current = quoted.amountOutReceived;
                if (charge && plan.feeNode == i+1) { feeAmount = _fee(current,cfg.bps); current -= feeAmount; }
            }
            result.amountIn = amount;
            result.amountOut = finalTransfer ? SwapMath.net(current,context.finalTransferBps) : current;
        }
        if (charge) {
            address coin = _node(plan,plan.feeNode);
            if (plan.feeNode == 0 && coin != address(0)) feeAmount = SwapMath.net(feeAmount,context.feeCollectionBps);
            else if (context.feeCollectionBps != 0) revert InvalidAdapterData();
            result.feeToken = coin == address(0) ? wrappedNative : coin;
            result.feeAmount = SwapMath.net(feeAmount,context.feePayoutBps);
            if (feeAmount != 0 && result.feeAmount == 0) revert InsufficientFeeReceived(result.feeToken,0,1);
        }
        result.plan = plan;
    }
    function _segment(T.RouteSegment memory segment, uint256 amount, bool eo) private returns (T.SegmentAmounts memory) {
        if (segment.adapter == address(0)) {
            if (segment.params.tokens.length != 2 || !_wrap(segment.params.tokens[0],segment.params.tokens[1])) revert InvalidAdapterData();
            return T.SegmentAmounts(amount,amount,new T.AssetAmount[](0));
        }
        return eo ? ISwapAdapter(segment.adapter).quoteExactOutput(segment.params,amount)
            : ISwapAdapter(segment.adapter).quoteExactInput(segment.params,amount);
    }
    function _validate(T.ExecutionPlan memory plan, T.FeeConfig memory cfg) private view {
        if (plan.segments.length == 0) revert EmptyRoute(0);
        _shape(plan.segments,0);
        address start = _node(plan,0);
        address end = _node(plan,plan.segments.length);
        if (cfg.bps == 0 || (_feeToken(start,cfg) && _feeToken(end,cfg))) {
            if (plan.feeNode != NONE) revert InvalidFeePlan("feeNode");
            return;
        }
        uint256 first = NONE;
        for (uint256 i;i<plan.segments.length;++i) {
            address[] memory tokens = plan.segments[i].segment.params.tokens;
            for (uint256 j;j<tokens.length;++j) if (first == NONE && _feeToken(tokens[j],cfg)) {
                if (j != 0 && j != tokens.length-1) revert InvalidFeePlan("feeNode");
                first = j == 0 ? i : i+1;
            }
        }
        if (plan.feeNode != first) revert InvalidFeePlan("feeNode");
        if (first != NONE && cfg.bps >= 10_000) revert FeeExceedsAmount(start,0,cfg.bps);
    }
    function _shape(T.SegmentPlan[] memory steps, uint8 kind) private view {
        for (uint256 i;i<steps.length;++i) {
            T.RouteSegment memory s = steps[i].segment;
            if (s.params.tokens.length < 2) revert EmptySegment(kind,i);
            if (s.params.tokens.length != s.params.hopData.length+1) revert InvalidAdapterData();
            if (i != 0) {
                address expected = steps[i-1].segment.params.tokens[steps[i-1].segment.params.tokens.length-1];
                if (s.params.tokens[0] != expected) revert RouteTokenMismatch(kind,i,expected,s.params.tokens[0]);
            }
            if (s.adapter == address(0)) {
                if (s.params.tokens.length != 2 || !_wrap(s.params.tokens[0],s.params.tokens[1])) revert InvalidAdapterData();
            } else if (s.adapter.code.length == 0) revert InvalidContract(s.adapter);
        }
    }
    function _checkScopes(T.ExecutionPlan memory plan) private view {
        uint256 hops;
        for (uint256 i;i<plan.segments.length;++i) hops += plan.segments[i].segment.params.hopData.length;
        Scope memory scope = Scope(new bytes32[](hops),0);
        _collectScopes(plan.segments,scope);
    }
    function _collectScopes(T.SegmentPlan[] memory steps, Scope memory scope) private view {
        for (uint256 i;i<steps.length;++i) {
                T.RouteSegment memory s = steps[i].segment;
                if (s.adapter == address(0)) continue;
                (bytes32[] memory next,) = ISwapQuoteScope(s.adapter).getQuoteScope(s.params);
                if (next.length != s.params.hopData.length) revert InvalidAdapterData();
                for (uint256 j;j<next.length;++j) {
                    for (uint256 k;k<scope.count;++k) if (scope.ids[k] == next[j]) revert InvalidFeePlan("routePool");
                    scope.ids[scope.count++] = next[j];
                }
        }
    }
    function _node(T.ExecutionPlan memory plan, uint256 i) private pure returns (address) {
        if (i == 0) return plan.segments[0].segment.params.tokens[0];
        address[] memory tokens = plan.segments[i-1].segment.params.tokens;
        return tokens[tokens.length-1];
    }
    function _feeToken(address token, T.FeeConfig memory cfg) private view returns (bool) {
        if (token == address(0)) token = wrappedNative;
        for (uint256 i;i<cfg.tokens.length;++i) if (cfg.tokens[i] == token) return true;
        return false;
    }
    function _wrap(address a, address b) private view returns (bool) {
        return (a == address(0) && b == wrappedNative) || (a == wrappedNative && b == address(0));
    }
    function _fee(uint256 amount, uint256 bps) private pure returns (uint256 f) {
        f = SwapMath.fee(amount,bps);
        if (f >= amount) revert FeeExceedsAmount(address(0),amount,f);
    }
}
