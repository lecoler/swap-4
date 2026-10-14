// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {SwapAssets} from "../../robinhood/SwapAssets.sol";

contract AliasTestPair {
    address public token0;address public token1;
    constructor(address a,address b){(token0,token1)=a<b?(a,b):(b,a);}
    function getReserves() external pure returns(uint112,uint112,uint32){return(1000000,2000000,0);}
}
contract AliasTestFactory {
    address public pair;
    function set(address p) external {pair=p;}
    function getPair(address,address) external view returns(address){return pair;}
}
contract AliasTestRouter {
    address public asset;address public representation;address public marketToken;address public factory;
    uint256 public spendBps=10000;
    constructor(address a,address r,address t,address f){asset=a;representation=r;marketToken=t;factory=f;}
    function underlyingRouter() external view returns(address){return address(this);}
    function setAsset(address a) external {asset=a;}
    function setSpend(uint256 value) external {spendBps=value;}
    function getAmountsOut(uint256 amount,address[] calldata path) external view returns(uint256[] memory values){
        values=new uint256[](2);values[0]=amount;values[1]=path[0]==asset?amount*2:amount/2;
    }
    function getAmountsIn(uint256 amount,address[] calldata path) external view returns(uint256[] memory values){
        values=new uint256[](2);values[1]=amount;values[0]=path[0]==asset?(amount+1)/2:amount*2;
    }
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amount,uint256 minimum,address[] calldata path,address recipient,uint256 deadline) external {
        require(deadline>=block.timestamp);uint256 spend=amount*spendBps/10000;
        SwapAssets.pull(path[0],msg.sender,address(this),spend);
        uint256 output=path[0]==asset?spend*2:spend/2;require(output>=minimum);
        SwapAssets.send(path[1],recipient,output);
    }
}
