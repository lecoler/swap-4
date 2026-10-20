// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapAdapter, ISwapFunding} from "./SwapTypes.sol";
import {SwapMath} from "./SwapMath.sol";

interface ILayeredFixedQuoter {
    function quotePath(T.QuoteLeg[] calldata,uint256,bool,uint256,T.QuoteContext calldata)
        external returns(T.RouteQuote memory);
}
interface ILayeredExecutionProbe {
    function probeLeg(T.QuoteLeg calldata,uint256,bool,uint256,address,bytes calldata) external returns(uint8);
}

/// @notice Grouped quotes with shared single-leg probes and complete-route verification.
/// @dev A directional trie preserves the caller's allowed combinations. Greedy selection
/// is not an optimality proof for state-dependent pools or amount-dependent feasibility.
contract LayeredPathQuoter {
    error InvalidRequest();
    error Isolated(bool success, bytes data);
    uint256 private constant NONE = type(uint256).max;
    bool private constant PROFILE = false; // Enabled only by the diagnostic compiler.
    uint256 private constant EO_GAS = 32_000_000;
    uint256 private constant RETURN_GAS = 450_000;
    // BSC CLDynamicFeeHook runtime, shared by the official 500/3000 base-fee
    // deployments. Its beforeSwap only performs a reverted simulation and
    // returns a nonnegative fee; it never changes the core price/liquidity.
    // Unknown code still gets a real quote. This is not a pool allowlist.
    // Source: pancakeswap/infinity-dynamic-fee-hook, CLDynamicFeeHook.sol.
    bytes32 private constant INFINITY_FEE_HOOK_CODEHASH =
        0x7ad5bab4ed73daed3afc50aa82551508a9084a5e17078c609beac62111945be3;
    struct Trace { address target; bytes input; uint256 firstGas; uint256 retryGas; bool ok; bytes error; }
    struct InfinityKey { address currency0; address currency1; address hooks; address poolManager; uint24 fee; bytes32 parameters; }
    struct InfinityHop { InfinityKey key; bytes hookData; }

    struct Node { uint256 leg; uint256[] next; }
    struct Group { address[] currencies; Node[] nodes; uint256[] roots; }
    struct Request {
        address tokenIn; address tokenOut; uint256 maxHops;
        T.QuoteLeg[] legs; Group[] groups; uint256 amount; T.QuoteContext context;
    }
    struct GroupResult {
        bool valid; uint256 predicted; uint256 amountIn; uint256 amountOut;
        uint256[] path; bytes error;
    }
    struct Result {
        T.QuoteStatus status; T.RouteQuote quote; uint256 winningGroup;
        GroupResult[] groups; uint256 probes; uint256 cacheHits; uint256 failures;
        uint256 fullChecks; bool evaluationComplete; Trace[] traces; uint256 boundedSkips;
        uint256 nextGroup;
        uint256 blockNumber; bytes memo;
    }
    struct Cache { bytes32[] keys; uint256[] values; bool[] valid; uint256 count; uint256 hits; uint256 failures; bool exhausted; Trace[] traces; uint256 traceCount; uint256 boundedSkips; uint256 fullChecks; uint256[] slots; }
    struct Session { address fixedQuoter; address executor; address wrapped; bool eo; uint256 probeGas; T.FeeConfig fees; bool checked; bytes funding; }
    struct Walk { uint256 step; uint256 amount; uint256 feeEdge; uint256 limit; bool independent; }
    struct Choice { GroupResult result; T.RouteQuote quote; }
    struct Tree { uint256[] path; bytes32[] tails; Session session; Cache cache; bytes32[] rejected; }
    struct ProbeFrame { uint256 h; uint256 amount; uint256 bound; address recipient; }

    function quote(Request calldata r,address fixedQuoter,address executor,uint256 probeGas,bool eo,uint256 startGroup,bytes calldata memo)
        external returns(Result memory result)
    { return _quote(r,fixedQuoter,executor,probeGas,eo,startGroup,memo,false,""); }

    function quoteChecked(Request calldata r,address fixedQuoter,address executor,uint256 probeGas,bool eo,uint256 startGroup,bytes calldata memo,bytes calldata funding)
        external returns(Result memory result)
    { return _quote(r,fixedQuoter,executor,probeGas,eo,startGroup,memo,true,funding); }

    function _quote(Request calldata r,address fixedQuoter,address executor,uint256 probeGas,bool eo,uint256 startGroup,bytes calldata memo,bool checked,bytes memory funding)
        private returns(Result memory result)
    {
        if(r.amount==0||r.tokenIn==r.tokenOut||r.maxHops==0||probeGas==0||
            r.context.finalTransferBps>=10_000||r.context.feeCollectionBps>=10_000||r.context.feePayoutBps>=10_000||startGroup>r.groups.length)
            revert InvalidRequest();
        Session memory s=Session(fixedQuoter,executor,ISwapFunding(executor).wrappedNative(),eo,probeGas,
            ISwapFunding(executor).getFeeConfig(),checked,funding);
        uint256 capacity;
        for(uint256 g;g<r.groups.length;++g)capacity+=r.groups[g].nodes.length;
        Cache memory cache=Cache(new bytes32[](capacity),new uint256[](capacity),new bool[](capacity),0,0,0,false,
            new Trace[](PROFILE?(capacity+r.groups.length)*4:0),0,0,0,new uint256[](0));
        // Caller-owned quote memo, not a signed oracle result. The browser only
        // returns this RPC's bytes at the same block within one search. Winners
        // are always rechecked by FixedRouteQuoter; memo never authorizes funds.
        uint256 reused;
        if(memo.length!=0){
            uint256 at;
            (at,cache.keys,cache.values,cache.valid)=abi.decode(memo,(uint256,bytes32[],uint256[],bool[]));
            if(at!=block.number||cache.keys.length!=cache.values.length||cache.keys.length!=cache.valid.length)revert InvalidRequest();
            reused=cache.keys.length;cache.count=reused;
        }
        _indexCache(cache,capacity+reused);
        result.groups=new GroupResult[](r.groups.length);result.winningGroup=NONE;
        result.nextGroup=startGroup;
        for(uint256 g=startGroup;g<r.groups.length;++g){
            if(gasleft()<RETURN_GAS*2){cache.exhausted=true;break;}
            Group calldata group=r.groups[g];
            _validateGroup(group,r,s.wrapped);
            uint256 feeEdge=_feeEdge(group.currencies,s.fees,s.wrapped);
            Choice memory chosen=_select(r,group,Walk(0,r.amount,feeEdge,result.winningGroup==NONE?NONE:result.quote.amountIn,true),s,cache);
            if(chosen.result.valid&&(result.winningGroup==NONE||_better(chosen.quote,result.quote,eo))){
                result.winningGroup=g;result.quote=chosen.quote;
            }
            result.groups[g]=chosen.result;
            if(cache.exhausted)break;
            result.nextGroup=g+1;
        }
        result.probes=cache.count-reused;result.cacheHits=cache.hits;result.failures=cache.failures;
        result.evaluationComplete=!cache.exhausted;
        result.boundedSkips=cache.boundedSkips;
        result.fullChecks=cache.fullChecks;
        if(PROFILE){Trace[] memory traces=cache.traces;uint256 n=cache.traceCount;assembly("memory-safe"){mstore(traces,n)}result.traces=traces;}
        result.status=result.winningGroup!=NONE?T.QuoteStatus.SUCCESS:cache.exhausted?T.QuoteStatus.INCOMPLETE:
            r.groups.length==0?T.QuoteStatus.NO_ROUTE:T.QuoteStatus.ALL_QUOTES_FAILED;
        result.blockNumber=block.number;
        if(cache.exhausted||checked){
            bytes32[] memory keys=cache.keys;uint256[] memory values=cache.values;bool[] memory valid=cache.valid;uint256 count=cache.count;
            assembly("memory-safe"){mstore(keys,count) mstore(values,count) mstore(valid,count)}
            result.memo=abi.encode(block.number,keys,values,valid);
        }
    }

    function _select(Request calldata r,Group calldata group,Walk memory w,Session memory s,Cache memory cache)
        private returns(Choice memory)
    {
        uint256 hops=group.currencies.length-1;
        uint256[] memory path=new uint256[](hops);
        if(group.nodes.length==hops&&!s.checked){
            uint256 n=group.roots[0];
            for(uint256 step;step<hops;++step){
                uint256 h=s.eo?hops-1-step:step;
                Node calldata node=group.nodes[n];
                _position(r,group,node,h);
                path[h]=node.leg;
                if(step+1<hops){if(node.next.length!=1)revert InvalidRequest();n=node.next[0];}
                else if(node.next.length!=0)revert InvalidRequest();
            }
            // A shared manager EO suffix uses the same probe cache across both
            // singleton and multi-choice groups. Its failure must not be
            // repeated inside each whole-route shortcut.
            // Ordinary singleton routes still go directly to full verification.
            if(s.eo&&r.groups.length>1&&_sharedEO(r,path)){
                uint256 amount=w.amount;
                if(w.feeEdge==hops){
                    amount=SwapMath.gross(amount,r.context.finalTransferBps);
                    amount=SwapMath.gross(amount,s.fees.bps);
                }
                (bool ok,)=_probe(r.legs[path[hops-1]],amount,s,
                    w.feeEdge==hops?s.executor:r.context.recipient,cache);
                if(!ok){Choice memory failed;failed.result.error=bytes("ALL_LEG_QUOTES_FAILED");return failed;}
            }
            return _verify(r,path,w.feeEdge,0,s,cache);
        }
        // Equivalent continuations share the same key even when supplied as a trie.
        // Different continuations remain distinct; never expand the Cartesian product.
        if(s.eo&&w.feeEdge==hops)w.amount=SwapMath.gross(w.amount,r.context.finalTransferBps);
        if(!s.eo&&w.feeEdge==0)w.amount=SwapMath.net(w.amount,s.fees.bps);
        Tree memory tree=Tree(path,_tails(group),s,cache,new bytes32[](0));
        while(true){
            Choice memory picked=_walk(r,group,group.roots,tree,w);
            if(!picked.result.valid||cache.exhausted)return picked;
            Choice memory checked=_verify(r,picked.result.path,w.feeEdge,picked.result.predicted,s,cache);
            if(checked.result.valid||cache.exhausted)return checked;
            bytes32[] memory rejected=new bytes32[](tree.rejected.length+1);
            for(uint256 i;i<tree.rejected.length;++i)rejected[i]=tree.rejected[i];
            rejected[tree.rejected.length]=keccak256(abi.encode(picked.result.path));tree.rejected=rejected;
        }
    }

    function _sharedEO(Request calldata r,uint256[] memory path) private view returns(bool){
        uint256 legIndex=path[path.length-1];
        T.QuoteLeg calldata leg=r.legs[legIndex];
        if(leg.protocol!=T.Protocol.V4&&leg.protocol!=T.Protocol.InfinityCL&&leg.protocol!=T.Protocol.InfinityBin)return false;
        // Unknown hooks may depend on other legs' state. Keep their original
        // whole-route shortcut; never infer its failure from an isolated probe.
        for(uint256 i;i<path.length;++i)if(!_independent(r.legs[path[i]]))return false;
        uint256 occurrences;
        for(uint256 g;g<r.groups.length;++g){
            Group calldata group=r.groups[g];
            for(uint256 j;j<group.roots.length;++j)if(group.nodes[group.roots[j]].leg==legIndex){
                // One occurrence is this group itself. Count groups, not
                // duplicate roots, and keep unshared singletons on the shortcut.
                if(++occurrences>1)return true;
                break;
            }
        }
        return false;
    }

    function _tails(Group calldata group) private pure returns(bytes32[] memory tails){
        tails=new bytes32[](group.nodes.length);
        bytes32[] memory signatures=new bytes32[](group.nodes.length);
        for(uint256 i=group.nodes.length;i>0;){--i;
            uint256[] calldata children=group.nodes[i].next;
            bytes32 hash=keccak256(abi.encode(children.length));
            for(uint256 j;j<children.length;++j)hash=keccak256(abi.encode(hash,signatures[children[j]]));
            tails[i]=hash;
            signatures[i]=keccak256(abi.encode(group.nodes[i].leg,tails[i]));
        }
    }

    function _position(Request calldata r,Group calldata g,Node calldata n,uint256 h) private pure {
        T.QuoteLeg calldata leg=r.legs[n.leg];
        if(leg.tokenIn!=g.currencies[h]||leg.tokenOut!=g.currencies[h+1])revert InvalidRequest();
    }

    function _values(Request calldata r,Group calldata g,uint256[] calldata options,Walk memory w,Tree memory tree)
        private returns(uint256[] memory values)
    {
        uint256 hops=g.currencies.length-1;
        ProbeFrame memory f;
        f.h=tree.session.eo?hops-1-w.step:w.step;
        f.amount=w.amount;
        if(tree.session.eo&&w.feeEdge==f.h+1)f.amount=SwapMath.gross(f.amount,tree.session.fees.bps);
        values=new uint256[](options.length);
        f.bound=w.limit;
        if(w.feeEdge==0&&f.bound!=NONE)f.bound=SwapMath.net(f.bound,tree.session.fees.bps);
        f.recipient=f.h+1==hops&&w.feeEdge!=hops?r.context.recipient:tree.session.executor;
        for(uint256 j;j<options.length;++j){
            Node calldata node=g.nodes[options[j]];_position(r,g,node,f.h);
            if((w.step+1==hops)!=(node.next.length==0))revert InvalidRequest();
            T.QuoteLeg calldata leg=r.legs[node.leg];
            if(tree.session.eo&&f.h==0&&w.independent&&f.bound!=NONE&&_optimisticInput(leg,f.amount)>f.bound){++tree.cache.boundedSkips;continue;}
            (bool ok,uint256 value)=_probe(leg,f.amount,tree.session,f.recipient,tree.cache);
            if(tree.cache.exhausted)return values;
            if(ok){values[j]=value;if(tree.session.eo&&f.h==0&&tree.rejected.length==0&&value<f.bound)f.bound=value;}
        }
    }
    function _walk(Request calldata r,Group calldata g,uint256[] calldata options,Tree memory tree,
        Walk memory w) private returns(Choice memory bestChoice)
    {
        uint256[] memory values=_values(r,g,options,w,tree);
        if(tree.cache.exhausted)return bestChoice;
        uint256 hops=tree.path.length;
        uint256 h=tree.session.eo?hops-1-w.step:w.step;
        bool[] memory tried=new bool[](options.length);
        for(uint256 j;j<options.length;++j){
            if(tried[j])continue;
            bytes32 tail=tree.tails[options[j]];
            while(true){
                uint256 winner=NONE;
                for(uint256 k=j;k<options.length;++k)if(!tried[k]&&tree.tails[options[k]]==tail&&values[k]!=0&&
                    (winner==NONE||(tree.session.eo?values[k]<values[winner]:values[k]>values[winner])))winner=k;
                if(winner==NONE)break;
                tried[winner]=true;
                Node calldata node=g.nodes[options[winner]];tree.path[h]=node.leg;
                uint256 nextAmount=values[winner];
                if(!tree.session.eo&&w.feeEdge==h+1)nextAmount=SwapMath.net(nextAmount,tree.session.fees.bps);
                Choice memory chosen;
                if(w.step+1==hops){
                    if(tree.session.eo&&w.feeEdge==0)nextAmount=SwapMath.gross(nextAmount,tree.session.fees.bps);
                    if(!tree.session.eo&&w.feeEdge==hops)nextAmount=SwapMath.net(nextAmount,r.context.finalTransferBps);
                    chosen=_candidate(tree,nextAmount,r.amount);
                }else chosen=_walk(r,g,node.next,tree,Walk(w.step+1,nextAmount,w.feeEdge,w.limit,
                    w.independent&&_independent(r.legs[node.leg])));
                if(chosen.result.valid){
                    if(!bestChoice.result.valid||_better(chosen.quote,bestChoice.quote,tree.session.eo))bestChoice=chosen;
                    break;
                }
                if(!bestChoice.result.valid)bestChoice.result.error=chosen.result.error;
                if(tree.cache.exhausted)return bestChoice;
            }
            for(uint256 k=j;k<options.length;++k)if(tree.tails[options[k]]==tail)tried[k]=true;
        }
        if(!bestChoice.result.valid&&bestChoice.result.error.length==0)bestChoice.result.error=bytes("ALL_LEG_QUOTES_FAILED");
    }

    function _candidate(Tree memory tree,uint256 predicted,uint256 amount) private pure returns(Choice memory chosen){
        bytes32 hash=keccak256(abi.encode(tree.path));
        for(uint256 i;i<tree.rejected.length;++i)if(tree.rejected[i]==hash)return chosen;
        chosen.result.valid=true;chosen.result.predicted=predicted;
        chosen.result.path=new uint256[](tree.path.length);
        for(uint256 i;i<tree.path.length;++i)chosen.result.path[i]=tree.path[i];
        chosen.quote.amountIn=tree.session.eo?predicted:amount;
        chosen.quote.amountOut=tree.session.eo?amount:predicted;
    }
    function _verify(Request calldata r,uint256[] memory indices,uint256 feeEdge,uint256 predicted,Session memory s,Cache memory cache)
        private returns(Choice memory chosen)
    {
        T.QuoteLeg[] memory path=new T.QuoteLeg[](indices.length);
        // Both callers own an immutable path copy; do not allocate/copy it again.
        chosen.result.path=indices;
        for(uint256 h;h<indices.length;++h)path[h]=r.legs[indices[h]];
        // Bounded by the in-memory route walk and available call gas.
        unchecked { ++cache.fullChecks; }
        (bool ok,bytes memory data)=_budgetCall(s.fixedQuoter,abi.encodeCall(ILayeredFixedQuoter.quotePath,
            (path,feeEdge,s.eo,r.amount,r.context)),s.probeGas,cache);
        if(!ok){chosen.result.error=data.length==0?bytes("EMPTY_FULL_QUOTE_FAILURE"):data;return chosen;}
        chosen.quote=abi.decode(data,(T.RouteQuote));chosen.result.valid=true;
        chosen.result.amountIn=chosen.quote.amountIn;chosen.result.amountOut=chosen.quote.amountOut;
        chosen.result.predicted=predicted==0?(s.eo?chosen.quote.amountIn:chosen.quote.amountOut):predicted;
    }

    function _independent(T.QuoteLeg calldata leg) private view returns(bool){
        if(leg.context.length!=0)return false;
        if(leg.adapter==address(0)||leg.protocol==T.Protocol.V2||leg.protocol==T.Protocol.V3)return true;
        if(leg.protocol==T.Protocol.V4){T.V4Hop memory h=abi.decode(leg.data,(T.V4Hop));return h.key.hooks==address(0)&&h.hookData.length==0;}
        if(leg.protocol==T.Protocol.InfinityCL||leg.protocol==T.Protocol.InfinityBin){
            InfinityHop memory h=abi.decode(leg.data,(InfinityHop));
            // The recognized CL hook keeps fee history per PoolId and its trial
            // swap reverts. A different pool in this acyclic suffix cannot
            // change the preceding pool's price or liquidity.
            return h.hookData.length==0&&(h.key.hooks==address(0)||
                (leg.protocol==T.Protocol.InfinityCL&&_feeOnlyHook(h.key.hooks)));
        }
        return false;
    }
    function _feeOnlyHook(address hook) internal view virtual returns(bool){
        return hook.codehash==INFINITY_FEE_HOOK_CODEHASH;
    }
    /// @dev A lower bound, NOT a virtual-reserve quote: a standard CL swap moves
    /// price against the trader. Ignore protocol fees and round every step down.
    /// Unknown hooks, contexts, layouts and arithmetic overflow return zero (no pruning).
    function _optimisticInput(T.QuoteLeg calldata leg,uint256 amount) internal view returns(uint256){
        if(leg.context.length!=0)return 0;
        if(leg.protocol==T.Protocol.V2){
            T.V2Hop memory h=abi.decode(leg.data,(T.V2Hop));
            (bool ok,bytes memory data)=h.pair.staticcall{gas:30_000}(abi.encodeWithSignature("getReserves()"));
            if(!ok||data.length!=96)return 0;
            (uint256 a,uint256 b,)=abi.decode(data,(uint256,uint256,uint256));
            if(a>type(uint112).max||b>type(uint112).max)return 0;
            (uint256 n,uint256 d)=leg.tokenIn<leg.tokenOut?(a,b):(b,a);
            return d==0||n==0||amount>type(uint256).max/n?0:amount*n/d;
        }
        uint256 sqrt;uint256 fee;
        if(leg.protocol==T.Protocol.V3){
            T.V3Hop memory h=abi.decode(leg.data,(T.V3Hop));
            sqrt=_word(h.pool,abi.encodeWithSignature("slot0()"));fee=h.fee;
        }else if(leg.protocol==T.Protocol.V4){
            T.V4Hop memory h=abi.decode(leg.data,(T.V4Hop));
            if(h.key.hooks!=address(0)||h.hookData.length!=0)return 0;
            fee=h.key.fee;
            address manager=address(uint160(_word(leg.adapter,abi.encodeWithSignature("poolManager()"))));
            sqrt=uint160(_word(manager,abi.encodeWithSignature("extsload(bytes32)",keccak256(abi.encode(keccak256(abi.encode(h.key)),uint256(6))))));
        }else if(leg.protocol==T.Protocol.InfinityCL){
            InfinityHop memory h=abi.decode(leg.data,(InfinityHop));
            if(h.hookData.length!=0)return 0;
            if(h.key.hooks!=address(0)){
                if(!_feeOnlyHook(h.key.hooks))return 0;
                // Do not infer a dynamic fee from PoolKey.fee (0x800000).
                // Zero is a conservative lower bound even if the owner changes
                // fee configuration or disables the dynamic-fee calculation.
                fee=0;
            }else fee=h.key.fee;
            sqrt=_word(h.key.poolManager,abi.encodeWithSignature("getSlot0(bytes32)",keccak256(abi.encode(h.key))));
        }else return 0;
        if(sqrt==0||sqrt>type(uint160).max||fee>=1_000_000)return 0;
        uint256 n=leg.tokenIn<leg.tokenOut?uint256(1)<<96:sqrt;
        uint256 d=leg.tokenIn<leg.tokenOut?sqrt:uint256(1)<<96;
        if(amount>type(uint256).max/n)return 0;
        uint256 lower=amount*n/d;
        if(lower>type(uint256).max/n)return 0;
        lower=lower*n/d;
        if(lower>type(uint256).max/1_000_000)return 0;
        return lower*1_000_000/(1_000_000-fee);
    }
    function _word(address target,bytes memory data) private view returns(uint256 word){
        assembly("memory-safe"){
            let out:=mload(0x40)
            let ok:=staticcall(30000,target,add(data,32),mload(data),out,32)
            if and(ok,iszero(lt(returndatasize(),32))){word:=mload(out)}
        }
    }

    function _validateGroup(Group calldata g,Request calldata r,address wrapped) private pure {
        uint256 n=g.currencies.length;
        if(n<2||g.currencies[0]!=r.tokenIn||g.currencies[n-1]!=r.tokenOut||g.roots.length==0)revert InvalidRequest();
        uint256 swaps;
        for(uint256 h;h+1<n;++h){
            address a=g.currencies[h];address b=g.currencies[h+1];
            for(uint256 i;i<=h;++i)if(g.currencies[i]==b)revert InvalidRequest();
            if(!((a==address(0)&&b==wrapped)||(a==wrapped&&b==address(0))))++swaps;
        }
        if(swaps>r.maxHops)revert InvalidRequest();
        // Node indices are local to a group; the forward index rule makes the trie acyclic.
        for(uint256 i;i<g.nodes.length;++i){
            Node calldata node=g.nodes[i];if(node.leg>=r.legs.length)revert InvalidRequest();
            T.QuoteLeg calldata leg=r.legs[node.leg];
            if(leg.adapter==address(0)&&(!(leg.tokenIn==address(0)&&leg.tokenOut==wrapped)&&
                !(leg.tokenIn==wrapped&&leg.tokenOut==address(0))||leg.data.length!=0||leg.context.length!=0))revert InvalidRequest();
            for(uint256 j;j<node.next.length;++j)if(node.next[j]<=i||node.next[j]>=g.nodes.length)revert InvalidRequest();
        }
    }

    function isolate(address target,bytes calldata data) external {
        if(msg.sender!=address(this))revert InvalidRequest();
        (bool ok,bytes memory result)=target.call(data);revert Isolated(ok,result);
    }
    function _call(address target,bytes memory data,uint256 budget) private returns(bool,bytes memory) {
        (,bytes memory raw)=address(this).call{gas:budget}(abi.encodeCall(this.isolate,(target,data)));
        if(raw.length<4||bytes4(raw)!=Isolated.selector)return(false,raw);
        assembly("memory-safe"){let size:=mload(raw) raw:=add(raw,4) mstore(raw,sub(size,4))}
        return abi.decode(raw,(bool,bytes));
    }
    function _budgetCall(address target,bytes memory data,uint256 budget,Cache memory cache)
        private returns(bool ok,bytes memory result)
    {
        if(gasleft()<=RETURN_GAS){cache.exhausted=true;return(false,bytes(""));}
        uint256 beforeGas=gasleft();
        uint256 available=beforeGas-RETURN_GAS;
        bool fullMaximum=budget>=EO_GAS&&available>=budget;
        (ok,result)=_call(target,data,budget<available?budget:available);
        uint256 firstGas=beforeGas-gasleft();uint256 retryGas;
        if(!ok&&result.length==0&&budget<EO_GAS&&gasleft()>RETURN_GAS+budget){
            beforeGas=gasleft();available=beforeGas-RETURN_GAS;
            fullMaximum=available>=EO_GAS;
            (ok,result)=_call(target,data,EO_GAS<available?EO_GAS:available);retryGas=beforeGas-gasleft();
        }
        // A failed call that received the configured maximum is a failed
        // candidate, not an unfinished group. Only an outer-budget shortfall
        // requires continuation; otherwise the cursor would stop forever.
        if(!ok&&result.length==0){
            if(fullMaximum)result=bytes("MAX_QUOTE_GAS_FAILED");
            else cache.exhausted=true;
        }
        if(PROFILE)cache.traces[cache.traceCount++]=Trace(target,data,firstGas,retryGas,ok,ok?bytes(""):result);
    }
    function _probe(T.QuoteLeg calldata leg,uint256 amount,Session memory s,address recipient,Cache memory c)
        private returns(bool ok,uint256 value)
    {
        if(leg.adapter==address(0))return(true,amount);
        bytes32 key=keccak256(abi.encode(leg,amount,s.eo,recipient,s.checked,keccak256(s.funding)));
        uint256 slot=_cacheSlot(c,key);uint256 found=c.slots[slot];
        if(found!=0){++c.hits;return(c.valid[found-1],c.values[found-1]);}
        address[] memory tokens=new address[](2);tokens[0]=leg.tokenIn;tokens[1]=leg.tokenOut;
        bytes[] memory hops=new bytes[](1);hops[0]=leg.data;
        T.SegmentParams memory params=T.SegmentParams(tokens,hops,recipient,leg.context);
        // Only manager-pool EO probes receive the large budget upfront. Keep
        // V3 and complete-route budgets unchanged: their quoters may return a
        // non-empty protocol failure after consuming the supplied allowance.
        bool managerEO=s.eo&&(leg.protocol==T.Protocol.V4||leg.protocol==T.Protocol.InfinityCL||leg.protocol==T.Protocol.InfinityBin);
        bytes memory data;(ok,data)=_budgetCall(leg.adapter,abi.encodeWithSelector(
            s.eo?ISwapAdapter.quoteExactOutput.selector:ISwapAdapter.quoteExactInput.selector,params,amount),
            managerEO&&s.probeGas<EO_GAS?EO_GAS:s.probeGas,c);
        if(c.exhausted)return(false,0); // Partial attempts are never cached as pool failures.
        if(ok){T.SegmentAmounts memory q=abi.decode(data,(T.SegmentAmounts));ok=!s.eo||q.amountOutReceived>=amount;value=s.eo?q.amountInSpent:q.amountOutReceived;}
        if(ok&&value!=0&&s.checked){
            // Each probe rolls back independently. Unknown preparation/RPC/gas
            // outcomes leave the quoted alternative available to this request.
            uint256 available=gasleft()>RETURN_GAS?gasleft()-RETURN_GAS:0;
            (bool executed,bytes memory outcome)=_call(s.executor,abi.encodeCall(ILayeredExecutionProbe.probeLeg,
                (leg,amount,s.eo,value,recipient,s.funding)),available<s.probeGas?available:s.probeGas);
            if(executed&&outcome.length==32&&abi.decode(outcome,(uint256))==2)ok=false;
        }
        if(c.count==c.keys.length){
            uint256 capacity=c.count==0?8:c.count*2;
            bytes32[] memory keys=new bytes32[](capacity);uint256[] memory values=new uint256[](capacity);bool[] memory valid=new bool[](capacity);
            for(uint256 i;i<c.count;++i){keys[i]=c.keys[i];values[i]=c.values[i];valid[i]=c.valid[i];}
            c.keys=keys;c.values=values;c.valid=valid;
        }
        if((c.count+1)*2>c.slots.length){_indexCache(c,c.count*2);slot=_cacheSlot(c,key);}
        c.keys[c.count]=key;c.valid[c.count]=ok;c.values[c.count++]=value;c.slots[slot]=c.count;if(!ok)++c.failures;
    }
    function _cacheSlot(Cache memory c,bytes32 key) private pure returns(uint256 slot){
        uint256 mask=c.slots.length-1;slot=uint256(key)&mask;
        while(c.slots[slot]!=0&&c.keys[c.slots[slot]-1]!=key)slot=(slot+1)&mask;
    }
    function _indexCache(Cache memory c,uint256 capacity) private pure {
        uint256 size=8;while(size<capacity*2)size*=2;c.slots=new uint256[](size);
        for(uint256 i;i<c.count;++i)c.slots[_cacheSlot(c,c.keys[i])]=i+1;
    }
    function _feeEdge(address[] calldata currencies,T.FeeConfig memory cfg,address wrapped) private pure returns(uint256){
        if(cfg.bps==0||(_feeToken(currencies[0],cfg,wrapped)&&_feeToken(currencies[currencies.length-1],cfg,wrapped)))return NONE;
        for(uint256 i;i<currencies.length;++i)if(_feeToken(currencies[i],cfg,wrapped))return i;return NONE;
    }
    function _feeToken(address token,T.FeeConfig memory cfg,address wrapped) private pure returns(bool){
        for(uint256 i;i<cfg.tokens.length;++i)if(cfg.tokens[i]==(token==address(0)?wrapped:token))return true;return false;
    }
    function _better(T.RouteQuote memory a,T.RouteQuote memory b,bool eo) private pure returns(bool){
        uint256 x=eo?a.amountIn:a.amountOut;uint256 y=eo?b.amountIn:b.amountOut;
        return x==y?keccak256(abi.encode(a.plan))<keccak256(abi.encode(b.plan)):eo?x<y:x>y;
    }
}
