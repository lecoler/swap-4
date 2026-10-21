// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {IMetricFactory} from "../../shared/adapters/MetricAdapter.sol";
import {SwapAssets} from "../../robinhood/SwapAssets.sol";
interface IMetricCallbackTest { function metricOmmSwapCallback(int256,int256,bytes calldata) external; }
contract MetricTestFactory is IMetricFactory {
    mapping(address=>bool) public isPool;
    function set(address p,bool yes) external { isPool[p]=yes; }
}
contract MetricTestPool {
    address immutable factory; address immutable token0; address immutable token1;
    uint256 public mode;
    constructor(address f,address a,address b) { factory=f;token0=a;token1=b; }
    function getImmutables() external view returns(address,address,address) { return(factory,token0,token1); }
    function setMode(uint256 m) external { mode=m; }
    function swap(address to,bool zero,int128 amount,uint128,bytes calldata data,bytes calldata extension) external returns(int128 d0,int128 d1) {
        require(extension.length==0 || keccak256(extension)==keccak256(hex"1234"),"extension");
        uint256 paid=amount>0?uint128(amount):uint256(uint128(-amount))*2;
        uint256 output=amount>0?paid/2:uint128(-amount);
        if(mode==1){paid/=2;output/=2;}
        (d0,d1)=zero?(int128(int256(paid)),-int128(int256(output))):(-int128(int256(output)),int128(int256(paid)));
        address input=zero?token0:token1;
        uint256 beforeBalance=SwapAssets.balance(input,address(this));
        SwapAssets.send(zero?token1:token0,to,output);
        if(mode!=4) IMetricCallbackTest(msg.sender).metricOmmSwapCallback(d0,d1,mode==2?bytes("wrong"):data);
        if(mode==3) IMetricCallbackTest(msg.sender).metricOmmSwapCallback(d0,d1,data);
        require(SwapAssets.balance(input,address(this))>=beforeBalance+paid,"unpaid");
    }
}
