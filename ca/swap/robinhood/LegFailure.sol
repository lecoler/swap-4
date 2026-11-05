// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "./SwapTypes.sol";
import "./SwapErrors.sol";

/// @dev Failure evidence is scoped to the exact adapter, hop bytes and direction.
/// No balance, approval, callback or exhausted-gas error becomes a pool blacklist.
library LegFailure {
    function matches(bytes memory data,T.QuoteLeg memory leg) internal pure returns(bool){
        if(data.length<196)return false;
        bytes4 selector=bytes4(data);
        if(selector!=SwapLegFailed.selector&&selector!=LegExecutionFailed.selector)return false;
        uint256 adapter;bytes32 identity;uint256 tokenIn;uint256 tokenOut;uint256 offset;uint256 length;
        assembly ("memory-safe") {
            adapter:=mload(add(data,36)) identity:=mload(add(data,68))
            tokenIn:=mload(add(data,100)) tokenOut:=mload(add(data,132))
            offset:=mload(add(data,164)) length:=mload(add(data,196))
        }
        if(adapter!=uint160(leg.adapter)||tokenIn!=uint160(leg.tokenIn)||tokenOut!=uint160(leg.tokenOut)
            ||offset!=160||length==0||length>data.length-196)return false;
        if(selector==SwapLegFailed.selector){if(identity!=keccak256(leg.data))return false;}
        else if(leg.protocol!=T.Protocol.V2||leg.data.length!=32||uint256(identity)!=uint160(abi.decode(leg.data,(T.V2Hop)).pair))return false;
        bytes memory reason=new bytes(length);
        for(uint256 i;i<length;++i)reason[i]=data[196+i];
        return meaningful(reason,0);
    }
    function meaningful(bytes memory reason,uint256 depth) internal pure returns(bool){
        if(reason.length<4||depth==8)return false;
        bytes4 s=bytes4(reason);
        if(s==CallbackPaymentFailed.selector||s==InputLimitExceeded.selector||s==TransferAmountMismatch.selector
            ||s==InsufficientOutput.selector||s==InvalidCallback.selector||s==UnauthorizedCaller.selector
            ||s==OnlyExecutor.selector||s==ReentrantCall.selector||s==InvalidAdapterData.selector
            ||s==bytes4(keccak256("ERC20InsufficientBalance(address,uint256,uint256)"))
            ||s==bytes4(keccak256("ERC20InsufficientAllowance(address,uint256,uint256)"))
            ||s==bytes4(keccak256("InsufficientBalance()"))||s==bytes4(keccak256("CurrencyNotSettled()"))
            ||s==bytes4(keccak256("Panic(uint256)")))return false;
        // Universal Router wraps swap/settlement errors. Inspect the inner cause,
        // but preserve the original envelope in the adapter error for diagnostics.
        if(s==bytes4(keccak256("ExecutionFailed(uint256,bytes)"))){
            if(reason.length<100)return false;
            uint256 offset;uint256 size;
            assembly ("memory-safe"){offset:=mload(add(reason,68)) size:=mload(add(reason,100))}
            if(offset!=64||size>reason.length-100)return false;
            bytes memory inner=new bytes(size);for(uint256 i;i<size;++i)inner[i]=reason[100+i];
            return meaningful(inner,depth+1);
        }
        return true;
    }
}
