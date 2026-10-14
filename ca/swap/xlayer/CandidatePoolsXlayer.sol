// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {CandidatePools} from "../robinhood/CandidatePools.sol";
/// @notice Algebra V1 retains the V3 edge ABI; its identity has no fee tier.
contract CandidatePoolsXlayer is CandidatePools {
    function readV3Snapshots(address[] calldata pools) public view override returns(Snapshot[] memory values) {
        values = super.readV3Snapshots(pools);
        for(uint256 i;i<pools.length;++i) if(values[i].state==3) {
            (bool ok,uint256 price,uint256 tick)=_readWords(pools[i],0xe76c01e4,224);
            if(!ok||price>type(uint160).max||int256(tick)!=int256(int24(uint24(tick)))) continue;
            if(price==0){values[i].state=0;continue;}
            (bool valid,uint256 depth,)=_readWords(pools[i],0x1a686502,32);
            if(!valid||depth>type(uint128).max)continue;
            (bool feeOk,uint256 fee)=_algebraFee(pools[i]);
            if(!feeOk)continue;
            values[i]=Snapshot(depth,depth==0?2:1,price|(uint256(uint24(tick))<<160)|(fee<<208));
        }
    }
    function _identityWord(address target,uint32 selector) internal view override returns(bool ok,uint256 value) {
        (ok,value)=super._identityWord(target,selector);
        if(!ok&&selector==0xddca3f43) (ok,value)=_algebraFee(target);
    }
    function _algebraFee(address target) private view returns(bool ok,uint256 fee) {
        uint256[3] memory words; uint256 size;
        assembly("memory-safe") {
            let p:=mload(0x40)
            mstore(p,shl(224,0xe76c01e4))
            ok:=staticcall(40000,target,p,4,words,96)
            size:=returndatasize()
        }
        fee=words[2];ok=ok&&size>=224&&fee<=type(uint16).max;
    }
}
