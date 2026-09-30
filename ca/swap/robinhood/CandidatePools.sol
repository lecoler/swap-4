// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "./SwapTypes.sol";
import "./SwapErrors.sol";
import {PoolDepthReader} from "./PoolDepthReader.sol";

interface IV2DiscoveryFactory { function getPair(address, address) external view returns (address); }
interface IV3DiscoveryFactory { function getPool(address, address, uint24) external view returns (address); }
interface IPoolIdentity {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function factory() external view returns (address);
}
interface IV4DiscoveryState { function getSlot0(bytes32) external view returns (uint160, int24, uint24, uint24); }
interface IV4DiscoveryStorage { function extsload(bytes32[] calldata) external view returns (bytes32[] memory); }

/// @notice Request-scoped discovery, depth reading and connected candidate filtering.
contract CandidatePools is PoolDepthReader {
    struct V4Prepared {
        uint8[] states; // 0: active, 1: invalid, 2: duplicate
        uint256[] indices;
        uint256[] hits;
        bytes32[] slots;
        bytes request;
        bytes response;
        bool batched;
    }
    struct Work {
        T.Pool[] pools;
        T.DiscoveryFailure[] failures;
        uint256 count;
        uint256 failed;
        uint256[] depths;
        uint8[] depthStates;
        bool liquidityFiltered;
        uint256 fixedCount;
        uint256 pairStart;
        bool[] v2Enabled;
        bool[][] v3Enabled;
        V4Prepared[] v4;
    }
    struct Graph {
        address[] coins;
        bool[] edges;
        bool[] used;
        bool[] included;
        uint256[] path;
        bool[] poolSteps;
        uint256 goal;
        uint256 weth;
        uint256 nativeIndex;
        bool wrap;
        bool found;
    }
    struct Discovery {
        address[] coins;
        uint8[] pairs; // 0: unprobed, 1: absent/filtered, 2: usable
        bool[] blocked;
        uint256[] left;
        uint256[] right;
        uint256 nativeIndex;
        uint256 weth;
        bool wrap;
    }

    function findCandidates(T.DiscoveryRequest calldata r) external view returns (T.Candidates memory) {
        T.Boundary memory empty;
        return _find(r, empty, empty);
    }
    function findCandidatesWithFirstPool(T.DiscoveryRequest calldata r, T.Boundary calldata first)
        external view returns (T.Candidates memory)
    {
        _ordinary(first);
        T.Boundary memory empty;
        return _find(r, first, empty);
    }
    function findCandidatesWithLastPool(T.DiscoveryRequest calldata r, T.Boundary calldata last)
        external view returns (T.Candidates memory)
    {
        _ordinary(last);
        T.Boundary memory empty;
        return _find(r, empty, last);
    }
    function findCandidatesWithBoundaryPools(T.DiscoveryRequest calldata r, T.Boundary calldata first, T.Boundary calldata last)
        external view returns (T.Candidates memory)
    {
        _ordinary(first); _ordinary(last);
        return _find(r, first, last);
    }
    function findCandidatesWithInternal(T.DiscoveryRequest calldata r, T.Boundary calldata first, T.Boundary calldata last)
        external view returns (T.Candidates memory)
    {
        if (!(first.enabled && first.internalMarket) && !(last.enabled && last.internalMarket)) revert InvalidAdapterData();
        return _find(r, first, last);
    }

    function _ordinary(T.Boundary calldata b) private pure {
        if (!b.enabled || b.internalMarket) revert InvalidAdapterData();
    }

    function _find(T.DiscoveryRequest memory r, T.Boundary memory first, T.Boundary memory last)
        private view returns (T.Candidates memory out)
    {
        if (r.maxHops == 0) revert InvalidAmount("maxHops", 0);
        _checkBoundary(r, first, true);
        _checkBoundary(r, last, false);
        address[] memory coins = new address[](r.intermediates.length + 8);
        uint256 n;
        n = _add(coins, n, r.tokenIn); n = _add(coins, n, r.tokenOut);
        for (uint256 i; i < r.intermediates.length; ++i) n = _add(coins, n, r.intermediates[i]);
        if (r.wrappedNative != address(0)) {
            n = _add(coins, n, address(0)); n = _add(coins, n, r.wrappedNative);
        }
        if (first.enabled) { n = _add(coins, n, first.tokenIn); n = _add(coins, n, first.tokenOut); }
        if (last.enabled) { n = _add(coins, n, last.tokenIn); n = _add(coins, n, last.tokenOut); }
        assembly ("memory-safe") { mstore(coins, n) }
        Work memory w;
        bool fixedValid = _fixed(w, first);
        if (!_fixed(w, last)) fixedValid = false;
        w.fixedCount = w.count;
        _prepare(r,w);
        if (fixedValid && r.tokenIn != r.tokenOut) _discover(r, coins, w, first, last);
        bool[] memory included;
        bool connected;
        if (fixedValid && r.tokenIn != r.tokenOut) (connected, included) = _connected(r, coins, w, first, last);
        T.Pool[] memory kept = new T.Pool[](connected ? w.count : 0);
        uint256[] memory depths = new uint256[](kept.length);
        uint8[] memory states = new uint8[](kept.length);
        uint256 count;
        if (connected) for (uint256 i; i < w.count; ++i) {
            bool fixedPool = (first.enabled && !first.internalMarket && _same(w.pools[i], first.pool))
                || (last.enabled && !last.internalMarket && _same(w.pools[i], last.pool));
            uint256 a = _index(coins, w.pools[i].key.currency0);
            uint256 b = _index(coins, w.pools[i].key.currency1);
            if (fixedPool || included[a * n + b] || included[b * n + a]) {
                kept[count] = w.pools[i]; depths[count] = w.depths[i]; states[count++] = w.depthStates[i];
            }
        }
        T.DiscoveryFailure[] memory failures = w.failures;
        uint256 failed = w.failed;
        assembly ("memory-safe") { mstore(kept, count) mstore(depths,count) mstore(states,count) mstore(failures, failed) }
        out = T.Candidates(kept, depths, states, w.liquidityFiltered, r.tokenIn, r.tokenOut, coins, r.maxHops, r.wrappedNative, first, last,
            connected, failed == 0, failures);
    }

    function _readAndInsert(Work memory w,T.Pool memory p,bool fixedPool) private view {
        if (_known(w,p)) return;
        uint256 depth; uint8 state;
        try this.poolDepth(p) returns(uint256 value) { depth=value; state=value==0?2:1; }
        catch(bytes memory reason) { state=3; _failure(w,p.source,p.key.currency0,p.key.currency1,abi.encode(p),reason); }
        _insert(w,p,depth,state,fixedPool);
    }

    // Prepare once, retaining original source indices for frontend bindings.
    function _prepare(T.DiscoveryRequest memory r,Work memory w) private view {
        w.v2Enabled=new bool[](r.v2Sources.length);
        for(uint256 i;i<r.v2Sources.length;++i){
            bool duplicate;
            for(uint256 j;j<i;++j)if(r.v2Sources[i].factory==r.v2Sources[j].factory){duplicate=true;break;}
            w.v2Enabled[i]=!duplicate;
        }
        w.v3Enabled=new bool[][](r.v3Sources.length);
        for(uint256 i;i<r.v3Sources.length;++i){
            T.V3Source memory s=r.v3Sources[i];w.v3Enabled[i]=new bool[](s.feeTiers.length);
            for(uint256 j;j<s.feeTiers.length;++j){
                bool duplicate;
                for(uint256 x;x<=i&&!duplicate;++x)if(s.factory==r.v3Sources[x].factory)
                    for(uint256 y;y<(x==i?j:r.v3Sources[x].feeTiers.length);++y)
                        if(s.feeTiers[j]==r.v3Sources[x].feeTiers[y]){duplicate=true;break;}
                w.v3Enabled[i][j]=!duplicate;
            }
        }
        w.v4=new V4Prepared[](r.v4Sources.length);
        for(uint256 i;i<r.v4Sources.length;++i){
            T.V4Source memory s=r.v4Sources[i];V4Prepared memory p=w.v4[i];
            uint256 n=s.templates.length; p.states=new uint8[](n);p.indices=new uint256[](n);
            bool validManager=s.manager.code.length!=0;uint256 count;
            for(uint256 j;j<n;++j){
                T.V4Template memory t=s.templates[j];
                if(!validManager||t.tickSpacing<=0||t.tickSpacing>32767||(t.fee>1_000_000&&t.fee!=0x800000))p.states[j]=1;
                else if(_duplicateTemplate(r,i,j))p.states[j]=2;
                else p.indices[count++]=j;
            }
            uint256[] memory indices=p.indices;
            assembly("memory-safe"){mstore(indices,count)}
            // Standard Uniswap V4 StateView exposes its associated PoolManager.
            // Other readers retain the existing per-pool getter path.
            (bool ok,bytes memory data)=s.stateView.staticcall(abi.encodeWithSignature("poolManager()"));
            if(ok&&data.length==32){uint256 manager;assembly("memory-safe"){manager:=mload(add(data,32))}p.batched=manager==uint160(s.manager);}
            if(p.batched&&count!=0){
                p.hits=new uint256[](count);p.slots=new bytes32[](count);
                p.request=new bytes(68+32*count);p.response=new bytes(64+32*count);
                bytes memory request=p.request;uint256 selector=uint32(IV4DiscoveryStorage.extsload.selector);
                assembly("memory-safe"){mstore(add(request,32),shl(224,selector))mstore(add(request,36),32)}
            }
        }
    }

    function _duplicateTemplate(T.DiscoveryRequest memory r,uint256 i,uint256 j) private pure returns(bool){
        T.V4Source memory s=r.v4Sources[i];T.V4Template memory t=s.templates[j];
        for(uint256 x;x<=i;++x){
            T.V4Source memory prior=r.v4Sources[x];
            if(prior.manager!=s.manager||prior.stateView!=s.stateView)continue;
            for(uint256 y;y<(x==i?j:prior.templates.length);++y){
                T.V4Template memory other=prior.templates[y];
                if(t.fee==other.fee&&t.tickSpacing==other.tickSpacing&&t.hooks==other.hooks)return true;
            }
        }
        return false;
    }

    // Discover only edges reachable within the two half-hop budgets. For odd
    // budgets the remaining middle edge connects the two boundary frontiers.
    // Reaching the other side does not stop discovery of longer allowed paths.
    function _discover(T.DiscoveryRequest memory r,address[] memory coins,Work memory w,
        T.Boundary memory first,T.Boundary memory last) private view
    {
        if (first.enabled && last.enabled && !first.internalMarket && !last.internalMarket && _same(first.pool,last.pool)
            && first.tokenIn==last.tokenIn && first.tokenOut==last.tokenOut) return;
        uint256 consumed=(first.enabled?1:0)+(last.enabled?1:0);
        if(consumed>r.maxHops)return;
        uint256 n=coins.length;
        Discovery memory d;
        d.coins=coins; d.pairs=new uint8[](n*n); d.blocked=new bool[](n);
        d.left=new uint256[](n); d.right=new uint256[](n);
        uint256 start=_index(coins,first.enabled?first.tokenOut:r.tokenIn);
        uint256 goal=_index(coins,last.enabled?last.tokenIn:r.tokenOut);
        if(first.enabled){d.blocked[_index(coins,first.tokenIn)]=true;d.blocked[_index(coins,r.tokenIn)]=true;}
        if(last.enabled){d.blocked[_index(coins,last.tokenOut)]=true;d.blocked[_index(coins,r.tokenOut)]=true;}
        if(d.blocked[start]||d.blocked[goal]||start==goal)return;
        d.wrap=r.wrappedNative!=address(0);
        if(d.wrap){d.weth=_index(coins,r.wrappedNative);d.nativeIndex=_index(coins,address(0));}
        _reach(d,d.left,start,1); _reach(d,d.right,goal,1);
        uint256 hops=r.maxHops-consumed;
        if(hops>n-1)hops=n-1; // A simple route cannot contain more pool edges.
        for(uint256 level=1;level<=hops/2;++level){
            _expand(r,w,d,first,last,d.left,level);
            _expand(r,w,d,first,last,d.right,level);
        }
        if(hops%2!=0)for(uint256 a;a<n;++a)if(d.left[a]!=0)
            for(uint256 b;b<n;++b)if(d.right[b]!=0&&!d.blocked[b]&&a!=b)
                _pair(r,w,d,first,last,a,b);
    }

    function _expand(T.DiscoveryRequest memory r,Work memory w,Discovery memory d,
        T.Boundary memory first,T.Boundary memory last,uint256[] memory distances,uint256 level) private view
    {
        uint256 n=d.coins.length;
        for(uint256 a;a<n;++a)if(distances[a]==level)
            for(uint256 b;b<n;++b)if(a!=b&&!d.blocked[b]){
                if(_pair(r,w,d,first,last,a,b))_reach(d,distances,b,level+1);
            }
    }

    function _reach(Discovery memory d,uint256[] memory distances,uint256 coin,uint256 distance) private pure {
        if(distances[coin]==0||distances[coin]>distance)distances[coin]=distance;
        if(d.wrap&&(coin==d.weth||coin==d.nativeIndex)){
            uint256 other=coin==d.weth?d.nativeIndex:d.weth;
            if(!d.blocked[other]&&(distances[other]==0||distances[other]>distance))distances[other]=distance;
        }
    }

    function _pair(T.DiscoveryRequest memory r,Work memory w,Discovery memory d,
        T.Boundary memory first,T.Boundary memory last,uint256 a,uint256 b) private view returns(bool)
    {
        uint256 n=d.coins.length;
        if(d.pairs[a*n+b]!=0)return d.pairs[a*n+b]==2;
        (address x,address y)=d.coins[a]<d.coins[b]?(d.coins[a],d.coins[b]):(d.coins[b],d.coins[a]);
        uint256 begin=w.count;
        w.pairStart=begin;
        _probePair(r,w,x,y);
        bool exists=w.count>begin;
        // Explicit boundaries may already have inserted this pair.
        if(!exists)exists=(first.enabled&&!first.internalMarket&&first.pool.key.currency0==x&&first.pool.key.currency1==y)
            ||(last.enabled&&!last.internalMarket&&last.pool.key.currency0==x&&last.pool.key.currency1==y);
        d.pairs[a*n+b]=exists?2:1; d.pairs[b*n+a]=exists?2:1;
        return exists;
    }

    function poolDepth(T.Pool calldata p) external view returns(uint256 depth) {
        address target=p.protocol==T.Protocol.V4?p.reader:p.pool;
        bytes memory payload=p.protocol==T.Protocol.V4
            ?abi.encodeWithSignature("getLiquidity(bytes32)",keccak256(abi.encode(p.key)))
            :p.protocol==T.Protocol.V3?abi.encodeWithSignature("liquidity()")
            :abi.encodeWithSignature("getReserves()");
        (bool ok,bytes memory result)=target.staticcall(payload);
        if(!ok)assembly("memory-safe"){revert(add(result,32),mload(result))}
        if(p.protocol==T.Protocol.V2) {
            (uint112 a,uint112 b,)=abi.decode(result,(uint112,uint112,uint32));
            uint256 x=uint256(a)*b;if(x==0)return 0;
            depth=x;uint256 y=x/2+1;while(y<depth){depth=y;y=(x/y+y)/2;}
        } else depth=abi.decode(result,(uint128));
    }

    function _checkBoundary(T.DiscoveryRequest memory r, T.Boundary memory b, bool first) private pure {
        if (!b.enabled) return;
        if (b.tokenIn == b.tokenOut) revert InvalidAdapterData();
        if (!_compatible(first ? r.tokenIn : b.tokenOut, first ? b.tokenIn : r.tokenOut, r.wrappedNative)) {
            revert InvalidAdapterData();
        }
        if (b.internalMarket) {
            if (b.adapter == address(0) || b.data.length == 0) revert InvalidAdapterData();
        } else if (!((b.tokenIn == b.pool.key.currency0 && b.tokenOut == b.pool.key.currency1)
            || (b.tokenIn == b.pool.key.currency1 && b.tokenOut == b.pool.key.currency0))) revert InvalidAdapterData();
    }

    function _probePair(T.DiscoveryRequest memory r, Work memory w, address a, address b) private view {
        if (a != address(0)) {
            for (uint256 i; i < r.v2Sources.length; ++i) {
                if(!w.v2Enabled[i])continue;
                address f = r.v2Sources[i].factory;
                try this.probeV2(f, a, b) returns (T.Pool memory p, bool exists) {
                    if (exists) { p.sourceIndex = i; _readAndInsert(w, p, false); }
                } catch (bytes memory reason) { _failure(w, f, a, b, "", reason); }
            }
            for (uint256 i; i < r.v3Sources.length; ++i) for (uint256 j; j < r.v3Sources[i].feeTiers.length; ++j) {
                if(!w.v3Enabled[i][j])continue;
                address f = r.v3Sources[i].factory; uint24 fee = r.v3Sources[i].feeTiers[j];
                try this.probeV3(f, a, b, fee) returns (T.Pool memory p, bool exists) {
                    if (exists) { p.sourceIndex = i; _readAndInsert(w, p, false); }
                } catch (bytes memory reason) { _failure(w, f, a, b, abi.encode(fee), reason); }
            }
        }
        for(uint256 i;i<r.v4Sources.length;++i){
            T.V4Source memory s=r.v4Sources[i];V4Prepared memory p=w.v4[i];
            for(uint256 j;j<p.states.length;++j)if(p.states[j]==1)
                _failure(w,s.manager,a,b,abi.encode(s.templates[j]),abi.encodeWithSelector(InvalidAdapterData.selector));
            if(p.indices.length==0)continue;
            if(!p.batched||!_v4Batch(s,p,w,a,b,i))_v4Single(s,p,w,a,b,i);
        }
    }

    function _v4Id(address a,address b,T.V4Template memory t) private pure returns(bytes32 id){
        uint24 fee=t.fee;int24 spacing=t.tickSpacing;address hook=t.hooks;
        assembly("memory-safe"){
            let ptr:=mload(0x40)
            mstore(ptr,a)mstore(add(ptr,32),b)mstore(add(ptr,64),fee)
            mstore(add(ptr,96),signextend(2,spacing))mstore(add(ptr,128),hook)
            id:=keccak256(ptr,160)
        }
    }

    function _v4Single(T.V4Source memory s,V4Prepared memory prepared,Work memory w,address a,address b,uint256 sourceIndex) private view {
        for(uint256 j;j<prepared.indices.length;++j){
            T.V4Template memory t=s.templates[prepared.indices[j]];
            (bool ok,bool exists,bytes memory reason)=_slot0(s.stateView,_v4Id(a,b,t));
            if(!ok)_failure(w,s.manager,a,b,abi.encode(t),reason);
            else if(exists)_readAndInsert(w,_v4Pool(s,t,a,b,sourceIndex),false);
        }
    }

    function _v4Pool(T.V4Source memory s,T.V4Template memory t,address a,address b,uint256 sourceIndex) private pure returns(T.Pool memory){
        return T.Pool(T.Protocol.V4,s.manager,s.stateView,address(0),T.PoolKey(a,b,t.fee,t.tickSpacing,t.hooks),sourceIndex);
    }

    function _v4Batch(T.V4Source memory s,V4Prepared memory p,Work memory w,address a,address b,uint256 sourceIndex) private view returns(bool){
        bytes memory request=p.request;uint256 count=p.indices.length;
        for(uint256 j;j<count;++j){
            bytes32 id=_v4Id(a,b,s.templates[p.indices[j]]);bytes32 slot;
            assembly("memory-safe"){
                let ptr:=mload(0x40)mstore(ptr,id)mstore(add(ptr,32),6)slot:=keccak256(ptr,64)
                mstore(add(add(request,100),mul(j,32)),slot)
            }
            p.slots[j]=slot;
        }
        if(!_batchRead(s.manager,p,count))return false;
        bytes memory response=p.response;uint256 hits;
        for(uint256 j;j<count;++j){
            uint256 price;assembly("memory-safe"){price:=and(mload(add(add(response,96),mul(j,32))),0xffffffffffffffffffffffffffffffffffffffff)}
            if(price!=0){
                p.hits[hits]=j;bytes32 slot;unchecked{slot=bytes32(uint256(p.slots[j])+3);}
                assembly("memory-safe"){mstore(add(add(request,100),mul(hits,32)),slot)}
                ++hits;
            }
        }
        if(hits==0)return true;
        bool depthOK=_batchRead(s.manager,p,hits);
        for(uint256 j;j<hits;++j){
            T.Pool memory pool=_v4Pool(s,s.templates[p.indices[p.hits[j]]],a,b,sourceIndex);
            if(!depthOK)_readAndInsert(w,pool,false);
            else {
                uint256 depth;assembly("memory-safe"){depth:=and(mload(add(add(response,96),mul(j,32))),0xffffffffffffffffffffffffffffffff)}
                _insert(w,pool,depth,depth==0?2:1,false);
            }
        }
        return true;
    }

    function _batchRead(address manager,V4Prepared memory p,uint256 count) private view returns(bool ok){
        // Buffers are allocated once per source and reused across every pair.
        // A malformed/unsupported batch response uses the legacy reader path.
        bytes memory request=p.request;bytes memory response=p.response;
        uint256 selector=uint32(IV4DiscoveryStorage.extsload.selector);
        assembly("memory-safe"){
            mstore(add(request,32),shl(224,selector))mstore(add(request,36),32)mstore(add(request,68),count)
            let size:=add(64,mul(count,32))
            ok:=staticcall(gas(),manager,add(request,32),add(68,mul(count,32)),add(response,32),size)
            ok:=and(ok,and(iszero(lt(returndatasize(),size)),and(eq(mload(add(response,32)),32),eq(mload(add(response,64)),count))))
        }
    }

    function _slot0(address reader,bytes32 id) private view returns(bool ok,bool exists,bytes memory reason) {
        uint256 selector = uint32(IV4DiscoveryState.getSlot0.selector);
        uint256 price;
        uint256 size;
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr,shl(224,selector)) mstore(add(ptr,4),id)
            ok := staticcall(gas(),reader,ptr,36,ptr,128)
            size := returndatasize()
            price := mload(ptr)
        }
        if (!ok) {
            reason = new bytes(size);
            assembly ("memory-safe") { returndatacopy(add(reason,32),0,size) }
        } else if (size < 128 || price > type(uint160).max) {
            ok = false; reason = abi.encodeWithSelector(InvalidReturnData.selector,reader,IV4DiscoveryState.getSlot0.selector);
        } else exists = price != 0;
    }

    function probeV2(address factory, address a, address b) external view returns (T.Pool memory p, bool exists) {
        address pool = IV2DiscoveryFactory(factory).getPair(a, b);
        if (pool == address(0)) return (p, false);
        _poolIdentity(pool, factory, a, b);
        p = T.Pool(T.Protocol.V2, factory, address(0), pool, T.PoolKey(a, b, 0, 0, address(0)), 0);
        return (p, true);
    }
    function probeV3(address factory, address a, address b, uint24 fee) external view returns (T.Pool memory p, bool exists) {
        address pool = IV3DiscoveryFactory(factory).getPool(a, b, fee);
        if (pool == address(0)) return (p, false);
        _poolIdentity(pool, factory, a, b);
        (bool ok, bytes memory data) = pool.staticcall(abi.encodeWithSignature("slot0()"));
        if (!ok) assembly ("memory-safe") { revert(add(data, 32), mload(data)) }
        if (data.length < 32) revert InvalidReturnData(pool, bytes4(keccak256("slot0()")));
        uint256 sqrtPrice; assembly ("memory-safe") { sqrtPrice := mload(add(data, 32)) }
        if (sqrtPrice > type(uint160).max) revert InvalidAdapterData();
        p = T.Pool(T.Protocol.V3, factory, address(0), pool, T.PoolKey(a, b, fee, 0, address(0)), 0);
        return (p, sqrtPrice != 0);
    }
    function probeV4(address manager, address reader, T.PoolKey calldata key) external view returns (T.Pool memory p, bool exists) {
        if (manager.code.length == 0) revert InvalidContract(manager);
        if (key.currency0 >= key.currency1 || key.tickSpacing <= 0 || key.tickSpacing > 32767
            || (key.fee > 1_000_000 && key.fee != 0x800000)) revert InvalidAdapterData();
        (uint160 price,,,) = IV4DiscoveryState(reader).getSlot0(keccak256(abi.encode(key)));
        p = T.Pool(T.Protocol.V4, manager, reader, address(0), key, 0);
        return (p, price != 0);
    }
    function _poolIdentity(address pool, address factory, address a, address b) private view {
        if (IPoolIdentity(pool).token0() != a || IPoolIdentity(pool).token1() != b || IPoolIdentity(pool).factory() != factory) {
            revert InvalidAdapterData();
        }
    }
    function _fixed(Work memory w, T.Boundary memory b) private view returns (bool) {
        if (!b.enabled || b.internalMarket) return true;
        T.Pool memory p = b.pool;
        bytes memory data;
        if (p.protocol == T.Protocol.V2) data = abi.encodeCall(this.probeV2, (p.source, p.key.currency0, p.key.currency1));
        else if (p.protocol == T.Protocol.V3) data = abi.encodeCall(this.probeV3, (p.source, p.key.currency0, p.key.currency1, p.key.fee));
        else if (p.protocol == T.Protocol.V4) data = abi.encodeCall(this.probeV4, (p.source, p.reader, p.key));
        else revert InvalidAdapterData();
        (bool ok, bytes memory result) = address(this).staticcall(data);
        if (!ok) { _failure(w, p.source, p.key.currency0, p.key.currency1, abi.encode(p), result); return false; }
        (T.Pool memory actual, bool exists) = abi.decode(result, (T.Pool, bool));
        if (!exists) return false;
        if (!_same(p, actual)) revert InvalidAdapterData();
        _readAndInsert(w, p, true); return true;
    }

    function _connected(T.DiscoveryRequest memory r, address[] memory coins, Work memory w,
        T.Boundary memory first, T.Boundary memory last) private pure returns (bool, bool[] memory)
    {
        uint256 n = coins.length;
        Graph memory g;
        g.coins = coins; g.edges = new bool[](n*n); g.included = new bool[](n*n);
        g.used = new bool[](n); g.path = new uint256[](n); g.poolSteps = new bool[](n);
        for (uint256 i; i < w.count; ++i) {
            uint256 a = _index(coins, w.pools[i].key.currency0); uint256 b = _index(coins, w.pools[i].key.currency1);
            g.edges[a*n+b] = true; g.edges[b*n+a] = true;
        }
        if (first.enabled && last.enabled && !first.internalMarket && !last.internalMarket && _same(first.pool, last.pool)
            && first.tokenIn == last.tokenIn && first.tokenOut == last.tokenOut) return (true, g.included);
        uint256 consumed = (first.enabled ? 1 : 0) + (last.enabled ? 1 : 0);
        if (consumed > r.maxHops) return (false, g.included);
        address start = first.enabled ? first.tokenOut : r.tokenIn;
        address goal = last.enabled ? last.tokenIn : r.tokenOut;
        if (first.enabled) {
            g.used[_index(coins, first.tokenIn)] = true;
            g.used[_index(coins, r.tokenIn)] = true;
        }
        if (last.enabled) {
            if (g.used[_index(coins, last.tokenOut)] || (last.tokenOut == start)) return (false, g.included);
            g.used[_index(coins, last.tokenOut)] = true;
            g.used[_index(coins, r.tokenOut)] = true;
        }
        if (g.used[_index(coins, start)] || g.used[_index(coins, goal)]) return (false, g.included);
        g.goal = _index(coins, goal);
        g.wrap = r.wrappedNative != address(0);
        if (g.wrap) { g.weth = _index(coins, r.wrappedNative); g.nativeIndex = _index(coins, address(0)); }
        _walk(g, _index(coins, start), 0, r.maxHops - consumed);
        return (g.found, g.included);
    }
    function _walk(Graph memory g, uint256 here, uint256 depth, uint256 remaining) private pure {
        g.path[depth] = here;
        if (here == g.goal) {
            g.found = true;
            for (uint256 i; i < depth; ++i) if (g.poolSteps[i]) g.included[g.path[i]*g.coins.length+g.path[i+1]] = true;
            return;
        }
        g.used[here] = true;
        for (uint256 next; next < g.coins.length; ++next) if (!g.used[next]) {
            if (remaining != 0 && g.edges[here*g.coins.length+next]) {
                g.poolSteps[depth] = true; _walk(g, next, depth+1, remaining-1);
            }
            if (g.wrap && ((here == g.nativeIndex && next == g.weth) || (here == g.weth && next == g.nativeIndex))) {
                g.poolSteps[depth] = false; _walk(g, next, depth+1, remaining);
            }
        }
        g.used[here] = false;
    }
    function _compatible(address a, address b, address weth) private pure returns (bool) {
        return a == b || (weth != address(0) && ((a == address(0) && b == weth) || (b == address(0) && a == weth)));
    }
    function _add(address[] memory list, uint256 n, address coin) private pure returns (uint256) {
        for (uint256 i; i < n; ++i) if (list[i] == coin) return n;
        list[n] = coin; return n+1;
    }
    function _index(address[] memory list, address coin) private pure returns (uint256) {
        for (uint256 i; i < list.length; ++i) if (list[i] == coin) return i;
        revert InvalidAdapterData();
    }
    function _same(T.Pool memory a, T.Pool memory b) private pure returns (bool) {
        if (a.protocol == T.Protocol.V4 && b.protocol == T.Protocol.V4) {
            return a.source == b.source && a.key.currency0 == b.key.currency0 && a.key.currency1 == b.key.currency1
                && a.key.fee == b.key.fee && a.key.tickSpacing == b.key.tickSpacing && a.key.hooks == b.key.hooks;
        }
        return a.protocol != T.Protocol.V4 && b.protocol != T.Protocol.V4 && a.pool == b.pool;
    }
    function _known(Work memory w,T.Pool memory p) private pure returns(bool){
        for(uint256 i;i<w.fixedCount;++i)if(_same(p,w.pools[i]))return true;
        for(uint256 i=w.pairStart;i<w.count;++i)if(_same(p,w.pools[i]))return true;
        return false;
    }
    function _insert(Work memory w,T.Pool memory p,uint256 depth,uint8 state,bool fixedPool) private pure {
        if(_known(w,p))return;
        if(state==2&&!fixedPool&&(p.protocol!=T.Protocol.V4||p.key.hooks==address(0))){w.liquidityFiltered=true;return;}
        if(w.count==w.pools.length){
            uint256 size=w.count==0?8:w.count*2;
            T.Pool[] memory pools=new T.Pool[](size);
            uint256[] memory depths=new uint256[](size);uint8[] memory states=new uint8[](size);
            for(uint256 i;i<w.count;++i){pools[i]=w.pools[i];depths[i]=w.depths[i];states[i]=w.depthStates[i];}
            w.pools=pools;w.depths=depths;w.depthStates=states;
        }
        w.pools[w.count]=p;w.depths[w.count]=depth;w.depthStates[w.count++]=state;
    }
    function _failure(Work memory w, address source, address a, address b, bytes memory params, bytes memory reason) private pure {
        if(w.failed==w.failures.length){
            T.DiscoveryFailure[] memory failures=new T.DiscoveryFailure[](w.failed==0?4:w.failed*2);
            for(uint256 i;i<w.failed;++i)failures[i]=w.failures[i];
            w.failures=failures;
        }
        w.failures[w.failed++] = T.DiscoveryFailure(source, a, b, params, reason);
    }
}
