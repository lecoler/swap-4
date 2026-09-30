// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @dev eth_call state-override fixture only. Not an adapter and never deployed.
contract LaunchpadProbe {
    struct FlapSwap {address inputToken;address outputToken;uint256 inputAmount;uint256 minOutputAmount;bytes permitData;}
    receive() external payable {}
    function flapRoundTrip(address portal,address token,uint256 amount,bool exactOutput) external returns(uint256 bought,uint256 sold,uint256 quoteOut,uint256 targetOut) {
        FlapSwap memory p=FlapSwap(address(0),token,amount,0,"");
        (bool ok,bytes memory ret)=portal.call{value:amount}(abi.encodeWithSignature("swapExactInput((address,address,uint256,uint256,bytes))",p));
        if(!ok)assembly{revert(add(ret,32),mload(ret))}
        bought=balance(token,address(this));sold=bought/2;
        if(exactOutput){
            targetOut=_flapQuote(portal,token,sold)/2;
            require(targetOut>0);uint256 low;uint256 high=sold;
            while(low+1<high){uint256 mid=(low+high)/2;if(_flapQuote(portal,token,mid)>=targetOut)high=mid;else low=mid;}
            sold=high;
        }
        (ok,ret)=token.call(abi.encodeWithSignature("approve(address,uint256)",portal,sold));require(ok);
        uint256 beforeOut=address(this).balance;p=FlapSwap(token,address(0),sold,targetOut,"");
        (ok,ret)=portal.call(abi.encodeWithSignature("swapExactInput((address,address,uint256,uint256,bytes))",p));
        if(!ok)assembly{revert(add(ret,32),mload(ret))}
        quoteOut=address(this).balance-beforeOut;
        require(quoteOut>=targetOut);
    }
    function _flapQuote(address portal,address token,uint256 amount) private returns(uint256) {
        (bool ok,bytes memory ret)=portal.call(abi.encodeWithSignature("quoteExactInput((address,address,uint256))",token,address(0),amount));
        if(!ok)assembly{revert(add(ret,32),mload(ret))}
        return abi.decode(ret,(uint256));
    }
    function balance(address token,address who) public view returns(uint256) {
        if(token==address(0))return who.balance;
        (bool ok,bytes memory data)=token.staticcall(abi.encodeWithSignature("balanceOf(address)",who));
        require(ok);return abi.decode(data,(uint256));
    }
    function run(address target,address input,address output,uint256 amount,bytes calldata data,address recipient,bool forward)
        external payable returns(uint256 inputSpent,uint256 outputReceived,uint256 protocolReceived,bytes memory result)
    {
        if(input!=address(0)) { (bool ok,bytes memory returned)=input.call(abi.encodeWithSignature("approve(address,uint256)",target,amount));require(ok&&(returned.length==0||abi.decode(returned,(bool)))); }
        uint256 beforeIn=balance(input,address(this));uint256 beforeOut=balance(output,recipient);uint256 beforeSelf=balance(output,address(this));
        (bool ok,bytes memory ret)=target.call{value:input==address(0)?amount:0}(data);
        if(!ok)assembly {revert(add(ret,32),mload(ret))}
        result=ret;
        protocolReceived=forward?balance(output,address(this))-beforeSelf:balance(output,recipient)-beforeOut;
        if(forward&&protocolReceived!=0) {
            if(output==address(0)){(ok,)=recipient.call{value:protocolReceived}("");require(ok);}
            else{(ok,ret)=output.call(abi.encodeWithSignature("transfer(address,uint256)",recipient,protocolReceived));require(ok&&(ret.length==0||abi.decode(ret,(bool))));}
        }
        inputSpent=beforeIn-balance(input,address(this));outputReceived=balance(output,recipient)-beforeOut;
    }
}
