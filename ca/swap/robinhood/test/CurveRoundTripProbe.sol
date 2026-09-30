// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {SwapTypes as T} from "../SwapTypes.sol";
import {SwapExecutor} from "../SwapExecutor.sol";
import {FixedRouteQuoter} from "../FixedRouteQuoter.sol";
import {SwapAssets} from "../SwapAssets.sol";

/// @dev Never deployed to the live chain. Runs the production executor twice in one eth_call.
contract CurveRoundTripProbe {
    receive() external payable {}
    struct Hop { uint8 version;address portal;address token;address quoteToken;bytes extensionData; }
    function run(address executor,address quoter,address adapter,address portal,address token,uint256 amount,bool eo)
        external returns(uint256 bought,uint256 spent,uint256 received,uint256 target)
    {
        bytes memory data=abi.encode(Hop(1,portal,token,address(0),""));
        T.QuoteLeg[] memory path=new T.QuoteLeg[](1);
        path[0]=T.QuoteLeg(address(0),token,adapter,data,"",T.Protocol.Internal);
        T.QuoteContext memory ctx=T.QuoteContext(address(this),0,0,0);
        T.RouteQuote memory q=FixedRouteQuoter(quoter).quotePath(path,0,false,amount,ctx);
        T.SwapRequest memory request=T.SwapRequest(address(0),token,address(this),amount,q.amountOut,q.plan);
        T.SwapResult memory result=SwapExecutor(payable(executor)).swapExactInput{value:amount}(request);
        bought=result.amountOutReceived;
        SwapAssets.approve(token,executor,bought);
        path[0]=T.QuoteLeg(token,address(0),adapter,data,"",T.Protocol.Internal);
        q=FixedRouteQuoter(quoter).quotePath(path,1,false,bought/2,ctx);
        target=eo?q.amountOut/2:q.amountOut;
        if(eo)q=FixedRouteQuoter(quoter).quotePath(path,1,true,target,ctx);
        request=T.SwapRequest(token,address(0),address(this),eo?target:bought/2,eo?bought:q.amountOut,q.plan);
        result=eo?SwapExecutor(payable(executor)).swapExactOutput(request):SwapExecutor(payable(executor)).swapExactInput(request);
        spent=result.amountInSpent;received=result.amountOutReceived;
        require(received>=target && spent<=bought,"ROUNDTRIP_BOUNDS");
    }
}
