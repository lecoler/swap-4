// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {SwapTypes as T} from "SwapTypes.sol";

contract FastTestPool {
    address public token0; address public token1; uint112 private x; uint112 private y;
    uint24 public fee; uint160 private price; uint128 public liquidity;
    constructor(address a,address b,uint112 r0,uint112 r1,uint24 f){token0=a;token1=b;x=r0;y=r1;fee=f;price=1<<96;liquidity=r0;}
    function getReserves() external view returns(uint112,uint112,uint32){return(x,y,0);}
    function slot0() external view returns(uint160,int24,uint16,uint16,uint16,uint8,bool){return(price,0,0,0,0,0,true);}
    function globalState() external view returns(uint160,int24,uint16,uint16,uint8,uint8,bool){return(price,0,uint16(fee),0,0,0,true);}
    function quote(address input,uint256 amount,bool eo) external view returns(uint256){
        uint256 a=input==token0?x:y;uint256 b=input==token0?y:x;
        require(a!=0&&b!=0,"EMPTY");
        if(eo){require(amount<b,"CAPACITY");return (a*amount*1_000_000-1)/((b-amount)*(1_000_000-fee))+1;}
        uint256 paid=amount*(1_000_000-fee);return paid*b/(a*1_000_000+paid);
    }
}
contract FastTestMarket {
    address public wrappedNative;
    uint256 public bps=80;
    mapping(bytes32=>address) private pools;
    mapping(bytes32=>address) private v4;
    constructor(address wrapped){wrappedNative=wrapped;}
    function getFeeConfig() external view returns(T.FeeConfig memory f){
        f.recipient=address(999);f.bps=bps;f.tokens=new address[](1);f.tokens[0]=wrappedNative;
    }
    function setPool(address a,address b,uint24 fee,address pool) external{if(a>b)(a,b)=(b,a);pools[keccak256(abi.encode(a,b,fee))]=pool;}
    function getPool(address a,address b,uint24 fee) public view returns(address){if(a>b)(a,b)=(b,a);return pools[keccak256(abi.encode(a,b,fee))];}
    function getPair(address a,address b) external view returns(address){return getPool(a,b,0);}
    function poolByPair(address a,address b) external view returns(address){return getPool(a,b,0);}
    function setV4(T.PoolKey calldata key,address pool) external{v4[keccak256(abi.encode(key))]=pool;}
    function getSlot0(bytes32 id) external view returns(uint160,int24,uint24,uint24){
        if(v4[id]==address(0))return(0,0,0,0);return(uint160(1<<96),0,0,FastTestPool(v4[id]).fee());
    }
    function getLiquidity(bytes32 id) external view returns(uint128){return FastTestPool(v4[id]).liquidity();}
    function _pool(bytes calldata data) private view returns(address){
        if(data.length==32||data.length==64)return abi.decode(data,(address));
        return v4[keccak256(abi.encode(abi.decode(data,(T.V4Hop)).key))];
    }
    function getQuoteScope(T.SegmentParams calldata s) external view returns(bytes32[] memory ids,address[] memory hooks){
        ids=new bytes32[](s.hopData.length);hooks=new address[](ids.length);
        for(uint256 i;i<ids.length;++i)ids[i]=bytes32(uint256(uint160(_pool(s.hopData[i]))));
    }
    function quoteExactInput(T.SegmentParams calldata s,uint256 amount) external view returns(T.SegmentAmounts memory q){
        q.amountInSpent=amount;
        for(uint256 i;i<s.hopData.length;++i)amount=FastTestPool(_pool(s.hopData[i])).quote(s.tokens[i],amount,false);
        q.amountOutReceived=amount;
    }
    function quoteExactOutput(T.SegmentParams calldata s,uint256 amount) external view returns(T.SegmentAmounts memory q){
        q.amountOutReceived=amount;
        for(uint256 i=s.hopData.length;i>0;){--i;amount=FastTestPool(_pool(s.hopData[i])).quote(s.tokens[i],amount,true);}
        q.amountInSpent=amount;
    }
}
contract FastBadFactory {fallback() external {assembly("memory-safe"){for {} 1 {} {}}}}
contract FastTestRouter {
    address public factory; address public WETH;
    constructor(address f,address w){factory=f;WETH=w;}
}
contract FastStatefulCurve {
    uint256 public touched;
    function getQuoteScope(T.SegmentParams calldata) external pure returns(bytes32[] memory ids,address[] memory hooks){
        ids=new bytes32[](1);ids[0]=bytes32(uint256(123));hooks=new address[](1);
    }
    function quoteExactInput(T.SegmentParams calldata,uint256 amount) external returns(T.SegmentAmounts memory q){
        ++touched;q.amountInSpent=amount;q.amountOutReceived=amount*2;
    }
    function quoteExactOutput(T.SegmentParams calldata,uint256 amount) external returns(T.SegmentAmounts memory q){
        ++touched;q.amountInSpent=(amount+1)/2;q.amountOutReceived=amount;
    }
}
