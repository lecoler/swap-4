// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "./SwapTypes.sol";
import "./SwapErrors.sol";

/// @dev A cursor contains DFS stack positions, never an ordinal requiring a replay of earlier routes.
library RouteTraversal {
    struct Cursor { uint256[] positions; uint256 depth; bool done; }
    struct Graph {
        T.Candidates candidates;
        T.QuoteEdge[] edges;
        uint256 start;
        uint256[] distance;
        uint256[][] outgoing;
        uint256[] destinations;
        bool eo;
    }
    struct Frame { uint256[] nodes; uint256[] swaps; bool[] largest; bool[] visited; uint256[] path; }

    function next(Graph memory g,Cursor memory c,uint256 reserve) internal view returns(uint256[] memory path) {
        uint256 n=g.distance.length;
        if(c.positions.length==0)c.positions=new uint256[](n);
        if(c.positions.length!=n||c.depth>=n)revert InvalidAdapterData();
        if(c.done)return new uint256[](0);
        if(g.start==0){c.done=true;return new uint256[](0);}
        Frame memory f;f.nodes=new uint256[](n);f.swaps=new uint256[](n);f.largest=new bool[](n);
        f.visited=new bool[](n);f.path=new uint256[](n);f.nodes[0]=g.start;f.largest[0]=true;f.visited[g.start]=true;
        // Restore only the active prefix (bounded by the number of currencies), not completed routes.
        for(uint256 d;d<c.depth;++d){
            uint256 pos=c.positions[d];uint256 here=f.nodes[d];
            if(pos==0||pos>g.outgoing[here].length)revert InvalidAdapterData();
            uint256 edge=g.outgoing[here][pos-1];uint256 to=g.destinations[edge];
            if(to==0||f.visited[to])revert InvalidAdapterData();
            _push(g,f,d,edge,to);
        }
        while(!c.done){
            if(reserve!=0&&gasleft()<reserve)return new uint256[](0);
            uint256 d=c.depth;uint256 here=f.nodes[d];
            if(c.positions[d]>=g.outgoing[here].length){
                c.positions[d]=0;f.visited[here]=false;
                if(d==0){c.done=true;break;}--c.depth;continue;
            }
            uint256 edge=g.outgoing[here][c.positions[d]++];uint256 to=g.destinations[edge];
            if(f.visited[to])continue;
            T.QuoteEdge memory e=g.edges[edge];bool swap=e.adapter!=address(0);uint256 used=f.swaps[d];
            if(swap&&(used>=g.candidates.maxHops||(used>=2&&!f.largest[d])))continue;
            uint256 nextSwaps=used+(swap?1:0);
            if(g.distance[to]>g.candidates.maxHops-nextSwaps)continue;
            T.Boundary memory first=g.eo?g.candidates.last:g.candidates.first;
            if(swap&&used==0&&first.enabled&&!matches(e,first))continue;
            f.path[d]=edge;
            if(to==0){
                T.Boundary memory last=g.eo?g.candidates.first:g.candidates.last;bool matched=!last.enabled;
                if(last.enabled)for(uint256 j=d+1;j!=0;--j)if(g.edges[f.path[j-1]].adapter!=address(0)){
                    matched=matches(g.edges[f.path[j-1]],last);break;
                }
                if(!matched)continue;
                path=new uint256[](d+1);for(uint256 j;j<=d;++j)path[j]=f.path[j];return path;
            }
            if(d+1<n){_push(g,f,d,edge,to);++c.depth;c.positions[c.depth]=0;}
        }
        return new uint256[](0);
    }
    function _push(Graph memory g,Frame memory f,uint256 d,uint256 edge,uint256 to) private pure {
        bool swap=g.edges[edge].adapter!=address(0);f.path[d]=edge;f.nodes[d+1]=to;f.visited[to]=true;
        f.swaps[d+1]=f.swaps[d]+(swap?1:0);f.largest[d+1]=swap?g.edges[edge].largest:f.largest[d];
    }
    function matches(T.QuoteEdge memory e,T.Boundary memory b) internal pure returns(bool){
        return e.tokenIn==b.tokenIn&&e.tokenOut==b.tokenOut&&e.id==boundaryId(b);
    }
    function boundaryId(T.Boundary memory b) internal pure returns(bytes32){
        return b.internalMarket?keccak256(abi.encode(b.adapter,b.tokenIn,b.tokenOut,b.data)):poolId(b.pool);
    }
    function poolId(T.Pool memory p) internal pure returns(bytes32){
        return p.protocol==T.Protocol.V4?keccak256(abi.encode(p.source,p.key)):keccak256(abi.encode(p.pool));
    }
}
