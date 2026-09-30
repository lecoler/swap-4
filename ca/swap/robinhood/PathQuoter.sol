// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapAdapter, ISwapFunding} from "./SwapTypes.sol";
import {RouteTraversal as R} from "./RouteTraversal.sol";
import {FixedRouteQuoter} from "./FixedRouteQuoter.sol";
import "./SwapErrors.sol";

/// @notice Compares selected endpoint pools; interior swaps consume the supplied largest-pool markers.
contract PathQuoter {
    error IsolatedResult(bool success, bytes result);
    error SearchSessionChanged();
    uint256 private constant RETURN_RESERVE = 2_000_000;
    uint256 private constant NONE = type(uint256).max;
    address public immutable executor;
    FixedRouteQuoter public immutable quantityQuoter;
    address private immutable wrappedNative;
    bool transient private entered;

    struct SearchRequest {
        T.Candidates candidates;
        T.Binding[] bindings;
        uint256 amount;
        bytes32[] largestPoolIds;
        bool depthFiltered;
        T.QuoteContext context;
    }
    struct Failure { bytes32 routeId; bytes reason; }
    struct SearchResult { T.QuoteStatus status; T.RouteQuote quote; bool prunedByK; bool liquidityFiltered; bool depthFiltered; bool evaluationComplete; Failure[] failures; }
    struct PoolSelection { bytes32[] largest; bool[] eligible; }
    struct Cursor {
        bytes32 identity;
        R.Cursor main;
        uint256[] path;
        bool seen;
        bool incomplete;
        bool liquidityFiltered;
        bool depthFiltered;
    }
    struct BatchResult { SearchResult result; bytes cursor; bool done; bool retryRequired; uint256 evaluated; uint256 gasUsed; }
    struct Budget { uint256 maximum; uint256 routeGas; uint256 evaluated; bool retry; uint256 initialGas; }
    struct Evaluation { T.RouteQuote best; bool found; bool incomplete; bool liquidityFiltered; bool depthFiltered; Failure[] failures; }
    struct RoutesRequest {
        address tokenIn; address tokenOut; uint256 maxHops;
        T.QuoteLeg[][] routes; uint256 amount; T.QuoteContext context;
    }
    struct RoutesResult { SearchResult result; uint256 evaluated; bool done; bool retryRequired; uint256 gasUsed; bytes32 feeConfigHash; }

    constructor(address executor_, address quoter_) {
        if (executor_.code.length == 0) revert InvalidContract(executor_);
        if (quoter_.code.length == 0) revert InvalidContract(quoter_);
        if (FixedRouteQuoter(quoter_).executor() != executor_) revert InvalidAdapterData();
        executor = executor_; quantityQuoter = FixedRouteQuoter(quoter_);
        wrappedNative = FixedRouteQuoter(quoter_).wrappedNative();
    }
    modifier locked() { if (entered) revert ReentrantCall(); entered = true; _; entered = false; }
    /// @notice Prices complete routes enumerated by the caller. No pool graph or DFS is built here.
    function quoteRoutesExactInput(RoutesRequest calldata r,bytes32 feeConfigHash,uint256 routeGas)
        external locked returns(RoutesResult memory) { return _routes(r,false,feeConfigHash,routeGas); }
    function quoteRoutesExactOutput(RoutesRequest calldata r,bytes32 feeConfigHash,uint256 routeGas)
        external locked returns(RoutesResult memory) { return _routes(r,true,feeConfigHash,routeGas); }
    function _routes(RoutesRequest calldata r,bool eo,bytes32 expectedFeeHash,uint256 routeGas) private returns(RoutesResult memory batch){
        if(r.amount==0||routeGas==0||r.maxHops==0)revert InvalidAmount("routeBudget",0);
        if(r.tokenIn==r.tokenOut)revert InvalidAdapterData();
        Budget memory budget=Budget(r.routes.length,routeGas,0,false,gasleft());
        T.FeeConfig memory cfg=ISwapFunding(executor).getFeeConfig();
        batch.feeConfigHash=keccak256(abi.encode(cfg));
        if(expectedFeeHash!=bytes32(0)&&expectedFeeHash!=batch.feeConfigHash)revert SearchSessionChanged();
        Evaluation memory ev;ev.failures=new Failure[](0);
        while(_room(budget)){
            T.QuoteLeg[] memory legs=r.routes[budget.evaluated];
            _validateLegs(legs,r.tokenIn,r.tokenOut,r.maxHops);
            if(!_evaluateLegs(legs,_firstFee(legs,cfg),eo,r.amount,r.context,ev,budget))break;
        }
        batch.evaluated=budget.evaluated;batch.done=budget.evaluated==r.routes.length;batch.retryRequired=budget.retry;
        batch.result.status=ev.found?T.QuoteStatus.SUCCESS:!batch.done?T.QuoteStatus.INCOMPLETE:
            r.routes.length==0?T.QuoteStatus.NO_ROUTE:T.QuoteStatus.ALL_QUOTES_FAILED;
        batch.result.quote=ev.best;batch.result.failures=ev.failures;batch.result.evaluationComplete=batch.done;
        batch.gasUsed=budget.initialGas-gasleft();
    }
    function _validateLegs(T.QuoteLeg[] memory legs,address tokenIn,address tokenOut,uint256 maxHops) private view {
        if(legs.length==0||legs[0].tokenIn!=tokenIn||legs[legs.length-1].tokenOut!=tokenOut)revert InvalidAdapterData();
        uint256 swaps;
        for(uint256 i;i<legs.length;++i){
            T.QuoteLeg memory leg=legs[i];
            if(leg.tokenIn==leg.tokenOut||(i!=0&&legs[i-1].tokenOut!=leg.tokenIn))revert InvalidAdapterData();
            if(leg.adapter==address(0)){
                if(!((leg.tokenIn==address(0)&&leg.tokenOut==wrappedNative)||(leg.tokenIn==wrappedNative&&leg.tokenOut==address(0)))||leg.data.length!=0||leg.context.length!=0)revert InvalidAdapterData();
            }else {if(leg.adapter.code.length==0)revert InvalidContract(leg.adapter);++swaps;}
            for(uint256 j;j<=i;++j)if(legs[j].tokenIn==leg.tokenOut)revert InvalidAdapterData();
        }
        if(swaps>maxHops)revert InvalidAdapterData();
    }
    function quoteBestExactInput(SearchRequest calldata r) external locked returns (SearchResult memory) { return _best(r,false,false); }
    function quoteBestExactOutput(SearchRequest calldata r) external locked returns (SearchResult memory) { return _best(r,true,false); }
    function quoteBestExactInputWithInternal(SearchRequest calldata r) external locked returns (SearchResult memory) { return _best(r,false,true); }
    function quoteBestExactOutputWithInternal(SearchRequest calldata r) external locked returns (SearchResult memory) { return _best(r,true,true); }

    /// @notice Starts with an empty cursor. A returned cursor belongs to this exact request and fee configuration.
    function quoteBestExactInputBatch(SearchRequest calldata r,bytes calldata cursor,uint256 maxQuotes,uint256 routeGas)
        external locked returns(BatchResult memory) { return _batch(r,false,cursor,maxQuotes,routeGas); }
    function quoteBestExactOutputBatch(SearchRequest calldata r,bytes calldata cursor,uint256 maxQuotes,uint256 routeGas)
        external locked returns(BatchResult memory) { return _batch(r,true,cursor,maxQuotes,routeGas); }
    function _batch(SearchRequest calldata r,bool eo,bytes calldata cursor,uint256 maxQuotes,uint256 routeGas) private returns(BatchResult memory){
        if(maxQuotes==0||routeGas==0)revert InvalidAmount("batchBudget",0);
        return _search(r,eo,cursor,Budget(maxQuotes,routeGas,0,false,0));
    }
    function _best(SearchRequest calldata r,bool eo,bool internalEntry) private returns(SearchResult memory){
        bool hasInternal=(r.candidates.first.enabled&&r.candidates.first.internalMarket)||(r.candidates.last.enabled&&r.candidates.last.internalMarket);
        if(hasInternal!=internalEntry)revert InvalidAdapterData();
        return _search(r,eo,"",Budget(NONE,0,0,false,0)).result;
    }
    function _search(SearchRequest calldata r,bool eo,bytes memory cursor,Budget memory budget) private returns(BatchResult memory batch){
        budget.initialGas=gasleft();
        if(r.amount==0)revert InvalidAmount(eo?bytes32("amountOut"):bytes32("amountIn"),0);
        if(r.candidates.maxHops==0)revert InvalidAmount("maxHops",0);
        T.FeeConfig memory cfg=ISwapFunding(executor).getFeeConfig();
        Cursor memory state;
        bytes32 identity=keccak256(abi.encode(r,eo,cfg));
        if(cursor.length!=0){state=abi.decode(cursor,(Cursor));if(state.identity!=identity)revert SearchSessionChanged();}
        state.identity=identity;
        Evaluation memory ev;ev.failures=new Failure[](0);ev.incomplete=state.incomplete;
        ev.liquidityFiltered=r.candidates.liquidityFiltered||state.liquidityFiltered;ev.depthFiltered=r.depthFiltered||state.depthFiltered;
        PoolSelection memory selected;selected.largest=r.largestPoolIds;selected.eligible=new bool[](r.candidates.pools.length);
        for(uint256 i;i<selected.eligible.length;++i)selected.eligible[i]=true;
        for(uint256 i;i<selected.largest.length;++i){
            bool found;for(uint256 j;j<r.candidates.pools.length;++j)if(_poolId(r.candidates.pools[j])==selected.largest[i])found=true;
            if(!found)revert InvalidAdapterData();
        }
        R.Graph memory graph=_graph(r.candidates,_edges(r.candidates,r.bindings,selected),eo);
        while(_room(budget)){
            if(state.path.length==0){
                state.path=R.next(graph,state.main,_reserve(budget));
                if(state.path.length==0)break;
                state.seen=true;
            }
            T.QuoteEdge[] memory path=_materialize(graph,state.path,eo);
            T.QuoteLeg[] memory legs=_legs(path);
            if(!_evaluateLegs(legs,_firstFee(legs,cfg),eo,r.amount,r.context,ev,budget))break;
            state.path=new uint256[](0);
        }
        state.incomplete=ev.incomplete;
        state.liquidityFiltered=ev.liquidityFiltered;state.depthFiltered=ev.depthFiltered;
        batch.done=state.main.done&&state.path.length==0;
        batch.retryRequired=budget.retry;batch.evaluated=budget.evaluated;
        SearchResult memory result;
        result.status=ev.found?T.QuoteStatus.SUCCESS:(!batch.done||ev.incomplete)?T.QuoteStatus.INCOMPLETE:
            state.seen?T.QuoteStatus.ALL_QUOTES_FAILED:T.QuoteStatus.NO_ROUTE;
        result.quote=ev.best;result.liquidityFiltered=ev.liquidityFiltered;result.depthFiltered=ev.depthFiltered;
        result.evaluationComplete=batch.done&&!ev.incomplete&&r.candidates.discoveryComplete;result.failures=ev.failures;
        batch.result=result;batch.cursor=abi.encode(state);batch.gasUsed=budget.initialGas-gasleft();
    }
    function _room(Budget memory b) private view returns(bool){
        return b.evaluated<b.maximum&&(b.routeGas==0||gasleft()>_reserve(b));
    }
    function _reserve(Budget memory b) private pure returns(uint256){
        return b.routeGas==0?0:RETURN_RESERVE+b.routeGas+b.routeGas/63;
    }
    function _evaluateLegs(T.QuoteLeg[] memory path,uint256 feeEdge,bool eo,uint256 amount,T.QuoteContext calldata context,Evaluation memory ev,Budget memory budget) private returns(bool) {
        uint256 frame;
        assembly("memory-safe"){frame:=mload(0x40)}
        bytes memory callData=abi.encodeCall(quantityQuoter.quotePath,(path,feeEdge,eo,amount,context));
        (bool ok,bytes memory data)=_isolated(address(quantityQuoter),callData,budget.routeGas);
        // Empty failures include subcall OOG. Keep the exact pending route for a higher-budget retry.
        if(!ok&&budget.routeGas!=0&&data.length==0){budget.retry=true;return false;}
        ++budget.evaluated;
        if(!ok){_failed(ev,keccak256(abi.encode(path,feeEdge)),data);return true;}
        T.RouteQuote memory q=abi.decode(data,(T.RouteQuote));
        if(!ev.found||_better(q,ev.best,eo)){ev.best=q;ev.found=true;}
        else {
            // Nothing from this successful losing branch escapes. Retain existing best/failures,
            // allocated before frame, while reclaiming only temporary calldata/result memory.
            assembly("memory-safe"){mstore(0x40,frame)}
        }
        return true;
    }
    function _failed(Evaluation memory ev,bytes32 id,bytes memory data) private pure {
        Failure[] memory next=new Failure[](ev.failures.length+1);
        for(uint256 i;i<ev.failures.length;++i)next[i]=ev.failures[i];
        next[ev.failures.length]=Failure(id,data);ev.failures=next;
    }
    function _better(T.RouteQuote memory a,T.RouteQuote memory b,bool eo) private pure returns(bool){
        uint256 x=eo?a.amountIn:a.amountOut;uint256 y=eo?b.amountIn:b.amountOut;
        if(x!=y)return eo?x<y:x>y;
        return keccak256(abi.encode(a.plan))<keccak256(abi.encode(b.plan));
    }

    function _graph(T.Candidates memory c,T.QuoteEdge[] memory edges,bool eo) private view returns(R.Graph memory w){
        w.candidates=c;w.edges=edges;w.eo=eo;
        address[] memory from=new address[](edges.length);address[] memory to=new address[](edges.length);bool[] memory swaps=new bool[](edges.length);
        for(uint256 i;i<edges.length;++i){from[i]=edges[i].tokenIn;to[i]=edges[i].tokenOut;swaps[i]=edges[i].adapter!=address(0);}
        (w.start,w.distance,w.outgoing,w.destinations)=quantityQuoter.traversal(from,to,swaps,eo?c.tokenOut:c.tokenIn,eo?c.tokenIn:c.tokenOut,eo);
    }
    function _materialize(R.Graph memory w,uint256[] memory indices,bool reverse) private pure returns(T.QuoteEdge[] memory path){
        path=new T.QuoteEdge[](indices.length);
        for(uint256 i;i<indices.length;++i)path[i]=w.edges[indices[reverse?indices.length-1-i:i]];
    }
    function _boundaryId(T.Boundary memory b) private pure returns(bytes32){return R.boundaryId(b);}
    function _edges(T.Candidates memory c,T.Binding[] memory bindings,PoolSelection memory selection) private view returns(T.QuoteEdge[] memory list){
        if(c.pools.length!=bindings.length||c.pools.length!=selection.eligible.length)revert InvalidAdapterData();
        list=new T.QuoteEdge[](c.pools.length*2+4);uint256 count;
        for(uint256 i;i<c.pools.length;++i)for(uint256 d;d<2;++d){
            T.Pool memory p=c.pools[i];bytes32 id=_poolId(p);
            if(!selection.eligible[i]&&!(c.first.enabled&&id==_boundaryId(c.first))&&!(c.last.enabled&&id==_boundaryId(c.last)))continue;
            T.Binding memory b=bindings[i];
            if(b.adapter.code.length==0)revert InvalidContract(b.adapter);
            T.QuoteEdge memory e;e.tokenIn=d==0?p.key.currency0:p.key.currency1;e.tokenOut=d==0?p.key.currency1:p.key.currency0;
            e.adapter=b.adapter;e.protocol=p.protocol;e.id=id;e.context=d==0?b.forwardContext:b.reverseContext;
            for(uint256 j;j<selection.largest.length;++j)if(selection.largest[j]==e.id)e.largest=true;
            if(p.protocol==T.Protocol.V2)e.data=abi.encode(T.V2Hop(p.pool));
            else if(p.protocol==T.Protocol.V3)e.data=abi.encode(T.V3Hop(p.pool,p.key.fee));
            else if(p.protocol==T.Protocol.V4)e.data=abi.encode(T.V4Hop(p.key,d==0?b.forwardHookData:b.reverseHookData));
            else revert InvalidAdapterData();
            list[count++]=e;
        }
        for(uint256 i;i<2;++i){T.Boundary memory b=i==0?c.first:c.last;if(b.enabled&&b.internalMarket){
            if(b.adapter.code.length==0)revert InvalidContract(b.adapter);
            list[count++]=T.QuoteEdge(b.tokenIn,b.tokenOut,b.adapter,b.data,"",T.Protocol.Internal,_boundaryId(b),true);
        }}
        if(c.wrappedNative!=address(0)){
            list[count++]=T.QuoteEdge(address(0),c.wrappedNative,address(0),"","",T.Protocol.V2,bytes32(0),true);
            list[count++]=T.QuoteEdge(c.wrappedNative,address(0),address(0),"","",T.Protocol.V2,bytes32(0),true);
        }
        assembly("memory-safe"){mstore(list,count)}
    }
    function _poolId(T.Pool memory p) private pure returns(bytes32){
        return p.protocol==T.Protocol.V4?keccak256(abi.encode(p.source,p.key)):keccak256(abi.encode(p.pool));
    }
    function _legs(T.QuoteEdge[] memory path) private pure returns(T.QuoteLeg[] memory legs){
        legs=new T.QuoteLeg[](path.length);
        for(uint256 i;i<path.length;++i){
            T.QuoteEdge memory e=path[i];legs[i]=T.QuoteLeg(e.tokenIn,e.tokenOut,e.adapter,e.data,e.context,e.protocol);
        }
    }
    function _firstFee(T.QuoteLeg[] memory path,T.FeeConfig memory cfg) private view returns(uint256){
        if(cfg.bps==0||(_feeToken(path[0].tokenIn,cfg)&&_feeToken(path[path.length-1].tokenOut,cfg)))return NONE;
        if(_feeToken(path[0].tokenIn,cfg))return 0;
        for(uint256 i;i<path.length;++i)if(_feeToken(path[i].tokenOut,cfg))return i+1;
        return NONE;
    }
    function _feeToken(address token,T.FeeConfig memory cfg) private view returns(bool){
        if(token==address(0))token=wrappedNative;
        for(uint256 i;i<cfg.tokens.length;++i)if(cfg.tokens[i]==token)return true;return false;
    }
    function isolate(address target,bytes calldata payload) external {
        if(msg.sender!=address(this)||!entered)revert UnauthorizedCaller(msg.sender);
        (bool ok,bytes memory result)=target.call(payload);
        revert IsolatedResult(ok,result);
    }
    function _isolated(address target,bytes memory payload,uint256 budget) private returns(bool,bytes memory){
        bytes memory input=abi.encodeCall(this.isolate,(target,payload));bool success;bytes memory envelope;
        if(budget==0)(success,envelope)=address(this).call(input);
        else {
            // A revert/return-data bomb must not consume the reserved gas while copying the subcall's result.
            // Oversized responses remain pending like other incomplete simulations; nothing is silently accepted.
            assembly("memory-safe"){
                success:=call(budget,address(),0,add(input,32),mload(input),0,0)
                let size:=returndatasize()
                if gt(size,131072){size:=0}
                envelope:=mload(0x40)
                mstore(envelope,size)
                returndatacopy(add(envelope,32),0,size)
                mstore(0x40,and(add(add(envelope,63),size),not(31)))
            }
        }
        if(success||envelope.length<4||bytes4(envelope)!=IsolatedResult.selector) return(false,envelope);
        bytes memory body=new bytes(envelope.length-4);
        assembly("memory-safe"){mcopy(add(body,32),add(envelope,36),mload(body))}
        return abi.decode(body,(bool,bytes));
    }
}
