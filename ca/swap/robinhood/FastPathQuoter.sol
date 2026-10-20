// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapFunding, ISwapAdapter} from "./SwapTypes.sol";
import {LayeredPathQuoter as L} from "./LayeredPathQuoter.sol";
import {FastPathMath as M} from "./FastPathMath.sol";

/// @notice One RPC for bounded discovery, leg selection and an executable route quote.
/// @dev Stateless read-only configuration. It never accepts funds or grants approval.
contract FastPathQuoter {
    error InvalidFastRequest();
    struct V2 { address factory; address adapter; uint24 fee; }
    struct V3 { address factory; address adapter; uint24[] fees; bool algebra; }
    struct V4 { address manager; address reader; address adapter; T.V4Template[] templates; }
    struct Child { address token; address router; address[] parents; }
    struct Config {
        uint256 chainId; address executor; address fixedQuoter; address layeredQuoter;
        address wrapped; address[] common; V2[] v2; V3[] v3; V4[] v4;
    }
    struct Request {
        address tokenIn; address tokenOut; uint256 amount; uint256 maxHops;
        T.QuoteContext context; T.Boundary first; T.Boundary last;
        Child[] children;
    }
    struct Counts { uint256 pairs; uint256 probes; uint256 pools; uint256 readFailures; uint256 legs; uint256 groups; }
    struct Outcome {
        T.QuoteStatus status; T.RouteQuote quote; bool evaluationComplete;
        uint256 probes; uint256 fullChecks; uint256 failures;
    }
    struct Result { Outcome result; Counts counts; }
    struct Edge { uint256 a; uint256 b; T.QuoteLeg leg; uint256 x; uint256 y; uint256 fee; bool model; }
    struct Graph {
        address[] coins; uint256 n; Edge[] edges; uint256 count;
        uint256[][] options; uint256[] refs; L.Group[] groups; uint256 groupCount;
        uint256[] path; Counts counts; bool eo; bool discovering; bool[] wanted;
        address[] factories;
    }

    /// @notice Diagnostic two-call baseline; normal quick quotes call quote only.
    function prepare(Request calldata r,Config calldata c,bool eo)
        external returns(L.Request memory,Counts memory)
    {return _prepare(r,c,eo);}

    function _prepare(Request calldata r, Config calldata c, bool eo)
        private returns (L.Request memory prepared, Counts memory)
    {
        if (c.chainId != block.chainid || c.wrapped == address(0) || r.tokenIn == r.tokenOut ||
            r.amount == 0 || r.maxHops == 0 || r.maxHops > 4 || c.common.length > 16 ||
            ISwapFunding(c.executor).wrappedNative() != c.wrapped) revert InvalidFastRequest();
        if (r.first.enabled && (r.first.tokenIn != r.tokenIn || r.first.tokenIn == r.first.tokenOut) ||
            r.last.enabled && (r.last.tokenOut != r.tokenOut || r.last.tokenIn == r.last.tokenOut)) revert InvalidFastRequest();
        if (r.children.length > 2) revert InvalidFastRequest();
        uint256 capacity=c.common.length+6;
        for(uint256 i;i<r.children.length;++i)capacity+=r.children[i].parents.length;
        Graph memory g; g.eo = eo;
        g.coins = new address[](capacity); g.factories=new address[](capacity);
        _coin(g, r.tokenIn); _coin(g, r.tokenOut);
        _coin(g, address(0)); _coin(g, c.wrapped);
        for (uint256 i; i < c.common.length; ++i) _coin(g, c.common[i]);
        if (r.first.enabled) _coin(g, r.first.tokenOut);
        if (r.last.enabled) _coin(g, r.last.tokenIn);
        _children(g,r,c);
        g.refs=new uint256[](g.n);g.refs[eo?1:0]=r.amount;
        _discoveryPairs(g, r, c);
        uint256 perPair = c.v2.length;
        for (uint256 i; i < c.v3.length; ++i) perPair += c.v3[i].algebra ? 1 : c.v3[i].fees.length;
        for (uint256 i; i < c.v4.length; ++i) perPair += c.v4[i].templates.length;
        g.edges = new Edge[](g.n * (g.n - 1) * perPair + 4);
        for (uint256 a; a < g.n; ++a) for (uint256 b = a + 1; b < g.n; ++b) {
            if (!g.wanted[a*g.n+b] && !g.wanted[b*g.n+a]) continue;
            if (!_pairAllowed(g.coins[a], g.coins[b], r, c)) continue;
            ++g.counts.pairs;
            if (g.coins[a] != address(0) && g.coins[b] != address(0)) {
                for (uint256 s; s < c.v2.length; ++s)
                    if ((g.factories[a]==address(0)||g.factories[a]==c.v2[s].factory) &&
                        (g.factories[b]==address(0)||g.factories[b]==c.v2[s].factory)) _v2(g, a, b, c.v2[s]);
                if(g.factories[a]!=address(0)||g.factories[b]!=address(0))continue;
                for (uint256 s; s < c.v3.length; ++s) {
                    V3 calldata v = c.v3[s];
                    if (v.algebra) _v3(g, a, b, v, 0);
                    else for (uint256 f; f < v.fees.length; ++f) _v3(g, a, b, v, v.fees[f]);
                }
            }
            if (_common(g.coins[a], c) || _common(g.coins[b], c))
                for (uint256 s; s < c.v4.length; ++s)
                    for (uint256 t; t < c.v4[s].templates.length; ++t) _v4(g, a, b, c.v4[s], c.v4[s].templates[t]);
        }
        _wrap(g, c.wrapped);
        if (r.first.enabled) _boundary(g, r.first,eo?0:r.amount,c.executor);
        if (r.last.enabled) _boundary(g, r.last,eo?r.amount:0,r.context.recipient);
        _references(g);
        _options(g, r);
        // At most four swaps plus native conversions. This is a currency graph,
        // never a product of the pool choices on its individual edges.
        g.groups = new L.Group[](g.n * g.n * 4);
        _visit(g, r, c, 1, 0);
        L.Group[] memory groups = g.groups; uint256 n = g.groupCount;
        assembly ("memory-safe") { mstore(groups, n) }
        // Short routes establish EO's upper bound early without changing coverage.
        for (uint256 i = 1; i < n; ++i) {
            L.Group memory value = groups[i]; uint256 j = i;
            while (j > 0 && groups[j - 1].currencies.length > value.currencies.length) { groups[j] = groups[j - 1]; --j; }
            groups[j] = value;
        }
        // Only pass selected, reachable legs to the external quoter.
        uint256[] memory remap = new uint256[](g.count); uint256 used;
        T.QuoteLeg[] memory legs = new T.QuoteLeg[](g.count);
        for (uint256 i; i < n; ++i) for (uint256 j; j < groups[i].nodes.length; ++j) {
            uint256 index = groups[i].nodes[j].leg;
            if (remap[index] == 0) { legs[used++] = g.edges[index].leg; remap[index] = used; }
            groups[i].nodes[j].leg = remap[index] - 1;
        }
        assembly ("memory-safe") { mstore(legs, used) }
        g.counts.legs = used; g.counts.groups = n;
        prepared = L.Request(r.tokenIn, r.tokenOut, r.maxHops, legs, groups, r.amount, r.context);
        return (prepared, g.counts);
    }

    function _coin(Graph memory g, address token) private pure returns (uint256) {
        for (uint256 i; i < g.n; ++i) if (g.coins[i] == token) return i;
        g.coins[g.n] = token; return g.n++;
    }
    function _normal(address token, address wrapped) private pure returns (address) { return token == address(0) ? wrapped : token; }
    function _children(Graph memory g,Request calldata r,Config calldata c) private view {
        for(uint256 i;i<r.children.length;++i){
            Child calldata child=r.children[i];
            if((child.token!=r.tokenIn&&child.token!=r.tokenOut)||child.token==address(0)||
                child.token==c.wrapped||child.parents.length==0||child.parents.length>16)revert InvalidFastRequest();
            uint256 at=_coin(g,child.token);
            if(g.factories[at]!=address(0))revert InvalidFastRequest();
            bytes memory raw=_read(child.router,abi.encodeWithSignature("factory()"),32);
            if(raw.length==0||_word(raw,0)>type(uint160).max)revert InvalidFastRequest();
            address factory=address(uint160(_word(raw,0)));bool supported;
            for(uint256 j;j<c.v2.length;++j)if(c.v2[j].factory==factory&&factory!=address(0))supported=true;
            raw=_read(child.router,abi.encodeWithSignature("WETH()"),32);
            if(!supported||raw.length==0||_word(raw,0)!=uint160(c.wrapped))revert InvalidFastRequest();
            g.factories[at]=factory;
            for(uint256 j;j<child.parents.length;++j){
                address parent=child.parents[j];
                if(parent==address(0)||parent==child.token)revert InvalidFastRequest();
                _coin(g,parent);
            }
            if(r.first.enabled&&child.token==r.tokenIn||r.last.enabled&&child.token==r.tokenOut)revert InvalidFastRequest();
        }
    }
    function _parent(address token,Child calldata child) private pure returns(bool){
        for(uint256 i;i<child.parents.length;++i)if(child.parents[i]==token)return true;
        return false;
    }
    function _endpoint(address token,address endpoint,Request calldata r) private pure returns(bool){
        if(token==endpoint)return true;
        for(uint256 i;i<r.children.length;++i)if(r.children[i].token==endpoint)return _parent(token,r.children[i]);
        return false;
    }
    function _common(address token, Config calldata c) private pure returns (bool) {
        if (token == address(0) || token == c.wrapped) return true;
        for (uint256 i; i < c.common.length; ++i) if (c.common[i] == token) return true;
        return false;
    }
    function _pairAllowed(address a, address b, Request calldata r, Config calldata c) private pure returns (bool) {
        if (_normal(a,c.wrapped) == _normal(b,c.wrapped)) return false;
        if (r.first.enabled && (a == r.tokenIn || b == r.tokenIn) ||
            r.last.enabled && (a == r.tokenOut || b == r.tokenOut)) return false;
        bool childEdge;
        for(uint256 i;i<r.children.length;++i){
            Child calldata child=r.children[i];
            if(a!=child.token&&b!=child.token)continue;
            if(!_parent(a==child.token?b:a,child))return false;
            childEdge=true;
        }
        if(childEdge)return true;
        address start = r.first.enabled ? r.first.tokenOut : r.tokenIn;
        address goal = r.last.enabled ? r.last.tokenIn : r.tokenOut;
        if (_endpoint(a,start,r)&&_endpoint(b,goal,r)||_endpoint(b,start,r)&&_endpoint(a,goal,r)) return true;
        return _common(a,c) || _common(b,c);
    }
    function _discoveryPairs(Graph memory g, Request calldata r, Config calldata c) private pure {
        g.options = new uint256[][](g.n*g.n);
        for (uint256 a; a < g.n; ++a) for (uint256 b; b < g.n; ++b) {
            if (a == b) continue;
            bool wrap = _normal(g.coins[a],c.wrapped)==_normal(g.coins[b],c.wrapped);
            bool fixedLeg = r.first.enabled && g.coins[a]==r.first.tokenIn && g.coins[b]==r.first.tokenOut ||
                r.last.enabled && g.coins[a]==r.last.tokenIn && g.coins[b]==r.last.tokenOut;
            if (wrap || fixedLeg || _pairAllowed(g.coins[a],g.coins[b],r,c))
                g.options[a*g.n+b]=new uint256[](1);
        }
        g.wanted = new bool[](g.n*g.n);
        g.path = new uint256[](7); g.path[0]=0; g.discovering=true;
        _visit(g,r,c,1,0);
        g.discovering=false;
    }
    function _read(address target, bytes memory payload, uint256 size) private view returns (bytes memory data) {
        data = new bytes(size); bool ok; uint256 actual;
        assembly ("memory-safe") {
            ok := staticcall(40000, target, add(payload,32), mload(payload), add(data,32), size)
            actual := returndatasize()
        }
        if (!ok || actual < size) return "";
    }
    function _word(bytes memory data, uint256 index) private pure returns (uint256 value) {
        assembly ("memory-safe") { value := mload(add(add(data,32),mul(index,32))) }
    }
    function _pool(Graph memory g, address factory, bytes memory data) private view returns (address) {
        ++g.counts.probes;
        bytes memory raw = _read(factory, data, 32);
        if (raw.length == 0 || _word(raw,0) > type(uint160).max) { ++g.counts.readFailures; return address(0); }
        return address(uint160(_word(raw,0)));
    }
    function _add(Graph memory g, uint256 a, uint256 b, address adapter, bytes memory data,
        T.Protocol protocol, uint256 x, uint256 y, uint256 fee, bool model) private pure
    {
        bytes32 id = keccak256(data);
        for (uint256 i; i < g.count; ++i)
            if (g.edges[i].a==a && g.edges[i].b==b && g.edges[i].leg.adapter==adapter &&
                keccak256(g.edges[i].leg.data) == id) return;
        g.edges[g.count++] = Edge(a,b,T.QuoteLeg(g.coins[a],g.coins[b],adapter,data,"",protocol),x,y,fee,model);
    }
    function _both(Graph memory g, uint256 a, uint256 b, address adapter, bytes memory data,
        T.Protocol protocol, uint256 x, uint256 y, uint256 fee, uint256 reverseFee, bool model) private pure
    {
        ++g.counts.pools;
        _add(g,a,b,adapter,data,protocol,x,y,fee,model);
        _add(g,b,a,adapter,data,protocol,y,x,reverseFee,model);
    }
    function _v2(Graph memory g, uint256 a, uint256 b, V2 calldata s) private view {
        address pool = _pool(g,s.factory,abi.encodeWithSignature("getPair(address,address)",g.coins[a],g.coins[b]));
        if (pool == address(0)) return;
        bytes memory raw = _read(pool,abi.encodeWithSignature("getReserves()"),96);
        if (raw.length == 0) { ++g.counts.readFailures; return; }
        uint256 x = _word(raw,0); uint256 y = _word(raw,1);
        if (x == 0 || y == 0 || x > type(uint112).max || y > type(uint112).max) return;
        if (g.coins[a] > g.coins[b]) (x,y) = (y,x);
        _both(g,a,b,s.adapter,abi.encode(pool),T.Protocol.V2,x,y,s.fee,s.fee,true);
    }
    function _v3(Graph memory g, uint256 a, uint256 b, V3 calldata s, uint24 fee) private view {
        address pool = _pool(g,s.factory,s.algebra ? abi.encodeWithSignature("poolByPair(address,address)",g.coins[a],g.coins[b]) :
            abi.encodeWithSignature("getPool(address,address,uint24)",g.coins[a],g.coins[b],fee));
        if (pool == address(0)) return;
        bytes memory slot = _read(pool,abi.encodeWithSignature(s.algebra ? "globalState()" : "slot0()"),224);
        bytes memory liq = _read(pool,abi.encodeWithSignature("liquidity()"),32);
        if (slot.length == 0 || liq.length == 0) { ++g.counts.readFailures; return; }
        uint256 price = _word(slot,0); uint256 liquidity = _word(liq,0);
        if (price == 0 || price > type(uint160).max || liquidity == 0 || liquidity > type(uint128).max) return;
        (uint256 x,uint256 y) = M.reserves(liquidity,price);
        if (g.coins[a] > g.coins[b]) (x,y) = (y,x);
        uint256 actualFee = s.algebra ? _word(slot,2) : fee;
        _both(g,a,b,s.adapter,abi.encode(pool,fee),T.Protocol.V3,x,y,actualFee,actualFee,true);
    }
    function _v4(Graph memory g, uint256 a, uint256 b, V4 calldata s, T.V4Template calldata t) private view {
        // The quick lane deliberately has no arbitrary Hook/template expansion.
        if (t.hooks != address(0) || t.fee >= 1_000_000 || t.tickSpacing <= 0) revert InvalidFastRequest();
        T.PoolKey memory key = T.PoolKey(g.coins[a] < g.coins[b] ? g.coins[a] : g.coins[b],
            g.coins[a] < g.coins[b] ? g.coins[b] : g.coins[a],t.fee,t.tickSpacing,t.hooks);
        bytes32 id = keccak256(abi.encode(key)); ++g.counts.probes;
        bytes memory slot = _read(s.reader,abi.encodeWithSignature("getSlot0(bytes32)",id),128);
        if (slot.length == 0) { ++g.counts.readFailures; return; }
        uint256 price = _word(slot,0);
        if (price == 0 || price > type(uint160).max) return;
        bytes memory liq = _read(s.reader,abi.encodeWithSignature("getLiquidity(bytes32)",id),32);
        if (liq.length == 0) { ++g.counts.readFailures; return; }
        uint256 liquidity = _word(liq,0);
        if (liquidity == 0 || liquidity > type(uint128).max) return;
        (uint256 x,uint256 y) = M.reserves(liquidity,price);
        uint256 protocol = _word(slot,2); uint256 lp = _word(slot,3);
        uint256 f = protocol & 0xfff; uint256 back = protocol >> 12;
        bool model = f <= 1000 && back <= 1000 && lp < 1_000_000;
        if (model) { f = lp + f - lp*f/1_000_000; back = lp + back - lp*back/1_000_000; }
        if (g.coins[a] > g.coins[b]) { (x,y) = (y,x); (f,back) = (back,f); }
        _both(g,a,b,s.adapter,abi.encode(T.V4Hop(key,"")),T.Protocol.V4,x,y,f,back,model);
    }
    function _wrap(Graph memory g, address wrapped) private pure {
        uint256 a = _coin(g,address(0)); uint256 b = _coin(g,wrapped);
        // Native conversion is an internal operation, never a V2 pool. The
        // deployed layered EO lower-bound reader decodes V2 data as a pair.
        _add(g,a,b,address(0),"",T.Protocol.Internal,1,1,0,false);
        _add(g,b,a,address(0),"",T.Protocol.Internal,1,1,0,false);
    }
    /// @dev An isolated reference quote always reverts, including every adapter state change.
    function quoteReference(address target,bytes calldata data,bool eo) external {
        if(msg.sender!=address(this))revert InvalidFastRequest();
        (bool ok,bytes memory raw)=target.call(data);
        if(!ok||raw.length<96||_word(raw,0)!=32)revert InvalidFastRequest();
        uint256 value=_word(raw,eo?1:2);
        // A 32-byte packet can only come from this self-only successful decoder;
        // adapter failures above are converted to InvalidFastRequest (4 bytes).
        assembly("memory-safe"){mstore(0,value) revert(0,32)}
    }
    function _boundary(Graph memory g, T.Boundary calldata b,uint256 amount,address recipient) private {
        uint256 a = _coin(g,b.tokenIn); uint256 z = _coin(g,b.tokenOut);
        if (b.adapter == address(0)) revert InvalidFastRequest();
        _add(g,a,z,b.adapter,b.data,b.internalMarket ? T.Protocol.Internal : b.pool.protocol,0,0,0,false);
        // A curve quote supplies only the bridge's nominal screening amount.
        // Revert isolation prevents a stateful adapter changing later quotes.
        // An unsuccessful reference leaves the boundary and its options intact.
        if(amount==0)return;
        address[] memory tokens=new address[](2);tokens[0]=b.tokenIn;tokens[1]=b.tokenOut;
        bool exactOutput=g.eo&&!b.internalMarket;
        // For a curve, reverse EI supplies the nominal fundraising scale only.
        // The actual buy EO and its fees are still verified on the forward route.
        if(g.eo&&!exactOutput)(tokens[0],tokens[1])=(tokens[1],tokens[0]);
        bytes[] memory data=new bytes[](1);data[0]=b.data;
        T.SegmentParams memory segment=T.SegmentParams(tokens,data,recipient,"");
        (,bytes memory raw)=address(this).call{gas:16_000_000}(abi.encodeCall(this.quoteReference,(b.adapter,
            abi.encodeWithSelector(exactOutput?ISwapAdapter.quoteExactOutput.selector:ISwapAdapter.quoteExactInput.selector,segment,amount),exactOutput)));
        if(raw.length==32)g.refs[g.eo?a:z]=_word(raw,0);
    }
    function _references(Graph memory g) private pure {
        // One nominal amount per currency, independent of route/pool combinations.
        // Compare depth only within a directed pair (identical input units).
        uint256[] memory prices = new uint256[](g.n*g.n);
        for (uint256 i; i < g.count; ++i) {
            Edge memory e = g.edges[i];
            if (!e.model && e.leg.adapter != address(0)) continue;
            uint256 pair=e.a*g.n+e.b; uint256 old=prices[pair];
            if (old==0 || e.x>g.edges[old-1].x) prices[pair]=i+1;
        }
        for (uint256 pass; pass < g.n; ++pass) {
            uint256[] memory next = new uint256[](g.n);
            for (uint256 b; b<g.n; ++b) {
                if (g.refs[b]!=0) continue;
                uint256[] memory values=new uint256[](g.n); uint256 count;
                for (uint256 a; a<g.n; ++a) {
                    uint256 index=prices[a*g.n+b];
                    if (g.refs[a]==0 || index==0) continue;
                    Edge memory e=g.edges[index-1];
                    if(e.leg.adapter==address(0)){next[b]=g.refs[a];break;}
                    uint256 value=M.spot(g.refs[a],e.x,e.y);
                    if(value==0)continue;
                    uint256 j=count++;
                    while(j>0&&values[j-1]>value){values[j]=values[j-1];--j;}
                    values[j]=value;
                }
                if(next[b]==0&&count!=0)next[b]=values[count/2];
            }
            bool changed;
            for (uint256 i; i < g.n; ++i) if (next[i] != 0) { g.refs[i]=next[i]; changed=true; }
            if (!changed) break;
        }
    }
    function _options(Graph memory g, Request calldata r) private pure {
        g.options = new uint256[][](g.n*g.n);
        uint256[] memory sizes=new uint256[](g.n*g.n);
        for(uint256 i;i<g.count;++i)++sizes[g.edges[i].a*g.n+g.edges[i].b];
        bool losses = r.context.finalTransferBps != 0 || r.context.feeCollectionBps != 0 || r.context.feePayoutBps != 0;
        for (uint256 a; a < g.n; ++a) for (uint256 b; b < g.n; ++b) {
            if(sizes[a*g.n+b]==0)continue;
            uint256[] memory selected = new uint256[](sizes[a*g.n+b]); uint256 count; uint256 winner=type(uint256).max; uint256 best;
            for (uint256 i; i < g.count; ++i) {
                Edge memory e = g.edges[i]; if (e.a != a || e.b != b) continue;
                uint256 amount=g.refs[g.eo?b:a];
                bool known=!losses&&e.model&&M.canEstimate(amount,e.x,e.y,e.fee);
                uint256 value = known ? M.estimate(amount,e.x,e.y,e.fee,g.eo) : 0;
                // Fast scope uses current reserves/active range capacity.
                // An unsupported model is different from a modeled zero result.
                if (!known) selected[count++]=i;
                else if (value==0) continue;
                else if (winner == type(uint256).max || (g.eo ? value < best : value > best)) { winner=i; best=value; }
            }
            if (winner != type(uint256).max) selected[count++]=winner;
            assembly ("memory-safe") { mstore(selected,count) }
            g.options[a*g.n+b]=selected;
        }
    }
    function _visit(Graph memory g, Request calldata r, Config calldata c, uint256 length, uint256 swaps) private pure {
        uint256 here=g.path[length-1];
        if (here==1) {
            if (g.discovering) {
                for (uint256 i=1;i<length;++i) g.wanted[g.path[i-1]*g.n+g.path[i]]=true;
            } else _group(g,length);
            return;
        }
        if (length==g.path.length) return;
        for (uint256 to; to<g.n; ++to) {
            uint256[] memory options=g.options[here*g.n+to]; if (options.length==0) continue;
            if (here==0 && r.first.enabled && g.coins[to]!=r.first.tokenOut ||
                to==1 && r.last.enabled && g.coins[here]!=r.last.tokenIn) continue;
            bool wrap=_normal(g.coins[here],c.wrapped)==_normal(g.coins[to],c.wrapped);
            uint256 count=swaps+(wrap?0:1); if (count>r.maxHops) continue;
            bool repeat;
            for (uint256 i; i<length; ++i)
                if (g.path[i]==to || i+1<length && _normal(g.coins[g.path[i]],c.wrapped)==_normal(g.coins[to],c.wrapped)) repeat=true;
            if (repeat) continue;
            g.path[length]=to;
            if (_allowed(g,r,c,length+1)) _visit(g,r,c,length+1,count);
        }
    }
    function _allowed(Graph memory g, Request calldata r, Config calldata c, uint256 length) private pure returns (bool) {
        uint256 begin=r.first.enabled?1:0;
        uint256 end=length;
        if (r.last.enabled && g.path[length-1]==1) --end;
        uint256 first=type(uint256).max; uint256 last;
        for (uint256 i=begin; i<end; ++i) if (_common(g.coins[g.path[i]],c)) { if(first==type(uint256).max)first=i; last=i; }
        if (first!=type(uint256).max)
            for (uint256 i=first+1; i<last; ++i) if (_normal(g.coins[g.path[i]],c.wrapped)!=c.wrapped) return false;
        return true;
    }
    function _group(Graph memory g, uint256 length) private pure {
        if (g.groupCount==g.groups.length) revert InvalidFastRequest();
        L.Group memory group; group.currencies=new address[](length); uint256 count;
        for (uint256 i; i<length; ++i) { group.currencies[i]=g.coins[g.path[i]]; if(i+1<length)count+=g.options[g.path[i]*g.n+g.path[i+1]].length; }
        group.nodes=new L.Node[](count); uint256 at;
        for (uint256 step; step+1<length; ++step) {
            uint256 h=g.eo?length-2-step:step;
            uint256[] memory options=g.options[g.path[h]*g.n+g.path[h+1]];
            uint256[] memory next=new uint256[](step+2<length?g.options[g.path[g.eo?h-1:h+1]*g.n+g.path[g.eo?h:h+2]].length:0);
            for(uint256 j;j<next.length;++j)next[j]=at+options.length+j;
            if(step==0){group.roots=new uint256[](options.length);for(uint256 j;j<options.length;++j)group.roots[j]=j;}
            for(uint256 j;j<options.length;++j)group.nodes[at++]=L.Node(options[j],next);
        }
        g.groups[g.groupCount++]=group;
    }
    function quote(Request calldata r, Config calldata c, bool eo) external returns (Result memory out) {
        L.Request memory prepared;
        (prepared, out.counts) = _prepare(r, c, eo);
        L.Result memory quoted = L(c.layeredQuoter).quote(prepared, c.fixedQuoter, c.executor,
            eo&&r.last.enabled?16_000_000:4_000_000, eo, 0, "");
        out.result=Outcome(quoted.status,quoted.quote,quoted.evaluationComplete,
            quoted.probes,quoted.fullChecks,quoted.failures);
    }
}
