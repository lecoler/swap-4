// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {SwapTypes as T,ISwapAdapter} from "../../robinhood/SwapTypes.sol";
import {SwapAssets} from "../../robinhood/SwapAssets.sol";
interface IRouterProbe {
    function swapExactInput(T.SwapRequest calldata) external payable returns(T.SwapResult memory);
    function swapExactOutput(T.SwapRequest calldata) external payable returns(T.SwapResult memory);
}
interface IQuoterProbe { function quotePath(T.QuoteLeg[] calldata,uint256,bool,uint256,T.QuoteContext calldata) external returns(T.RouteQuote memory); }

/// Installed only by eth_call state override on the test caller. No live deployment.
contract LiveRoundtrip {
    receive() external payable {}
    function funded(address executor,address quoter,T.QuoteLeg[] memory path,uint256 input,bool eo)
        external returns(T.SwapResult memory buy,T.SwapResult memory sell)
    { return _funded(executor,quoter,path,input,eo,type(uint256).max,type(uint256).max); }
    function fundedFees(address executor,address quoter,T.QuoteLeg[] memory path,uint256 input,bool eo,uint256 buyFee,uint256 sellFee)
        external returns(T.SwapResult memory buy,T.SwapResult memory sell)
    { return _funded(executor,quoter,path,input,eo,buyFee,sellFee); }
    function prepared(address executor,address quoter,T.QuoteLeg[] memory funding,T.QuoteLeg[] memory path,uint256 input,bool eo,uint256 buyFee,uint256 sellFee)
        external returns(T.SwapResult memory buy,T.SwapResult memory sell)
    {
        if(funding.length!=0){
            T.RouteQuote memory q=IQuoterProbe(quoter).quotePath(funding,type(uint256).max,true,input,T.QuoteContext(address(this),0,0,0));
            IRouterProbe(executor).swapExactOutput{value:q.amountIn}(T.SwapRequest(address(0),path[0].tokenIn,address(this),input,q.amountIn,q.plan));
        }
        return _funded(executor,quoter,path,input,eo,buyFee,sellFee);
    }
    function _funded(address executor,address quoter,T.QuoteLeg[] memory path,uint256 input,bool eo,uint256 buyFee,uint256 sellFee)
        private returns(T.SwapResult memory buy,T.SwapResult memory sell)
    {
        address quote=path[0].tokenIn; address token=path[path.length-1].tokenOut;
        T.QuoteContext memory context=T.QuoteContext(address(this),0,0,0);
        T.RouteQuote memory q=IQuoterProbe(quoter).quotePath(path,buyFee,false,input,context);
        uint256 target=q.amountOut/2;
        if(eo) q=IQuoterProbe(quoter).quotePath(path,buyFee,true,target,context);
        if(quote!=address(0))SwapAssets.approve(quote,executor,input);
        T.SwapRequest memory request=T.SwapRequest(quote,token,address(this),eo?target:input,eo?input:q.amountOut,q.plan);
        buy=eo?IRouterProbe(executor).swapExactOutput{value:quote==address(0)?input:0}(request):IRouterProbe(executor).swapExactInput{value:quote==address(0)?input:0}(request);
        uint256 balance=SwapAssets.balance(token,address(this));
        SwapAssets.approve(token,executor,balance);
        T.QuoteLeg[] memory reverse=new T.QuoteLeg[](path.length);
        for(uint256 i;i<path.length;++i){T.QuoteLeg memory l=path[path.length-i-1];reverse[i]=T.QuoteLeg(l.tokenOut,l.tokenIn,l.adapter,l.data,l.context,l.protocol);}
        q=IQuoterProbe(quoter).quotePath(reverse,sellFee,false,balance,context);target=q.amountOut/2;
        if(eo)q=IQuoterProbe(quoter).quotePath(reverse,sellFee,true,target,context);
        request=T.SwapRequest(token,quote,address(this),eo?target:balance,eo?balance:q.amountOut,q.plan);
        sell=eo?IRouterProbe(executor).swapExactOutput(request):IRouterProbe(executor).swapExactInput(request);
        require(buy.amountInSpent>0 && buy.amountOutReceived>0 && sell.amountInSpent>0 && sell.amountOutReceived>0,"empty trade");
        require(SwapAssets.balance(token,address(this))+sell.amountInSpent==balance,"payer debit");
    }
    function route(address executor,address quoter,T.QuoteLeg[] memory path,uint256 nativeIn,bool eo)
        external returns(T.SwapResult memory buy,T.SwapResult memory sell)
    {
        address token=path[path.length-1].tokenOut;
        T.QuoteContext memory context=T.QuoteContext(address(this),0,0,0);
        T.RouteQuote memory q=IQuoterProbe(quoter).quotePath(path,0,false,nativeIn,context);
        buy=IRouterProbe(executor).swapExactInput{value:nativeIn}(T.SwapRequest(address(0),token,address(this),nativeIn,q.amountOut,q.plan));
        uint256 balance=SwapAssets.balance(token,address(this));
        (bool ok,bytes memory data)=token.call(abi.encodeWithSignature("approve(address,uint256)",executor,balance));
        require(ok && (data.length==0 || abi.decode(data,(bool))),"approve");
        T.QuoteLeg[] memory reverse=new T.QuoteLeg[](path.length);
        for(uint256 i;i<path.length;++i){
            T.QuoteLeg memory leg=path[path.length-i-1];
            reverse[i]=T.QuoteLeg(leg.tokenOut,leg.tokenIn,leg.adapter,leg.data,leg.context,leg.protocol);
        }
        // FIST -> USDT -> WBNB -> BNB charges at the first fee currency, USDT.
        q=IQuoterProbe(quoter).quotePath(reverse,1,false,balance,context);
        uint256 target=q.amountOut/2;
        if(eo)q=IQuoterProbe(quoter).quotePath(reverse,1,true,target,context);
        T.SwapRequest memory request=T.SwapRequest(token,address(0),address(this),eo?target:balance,eo?balance:q.amountOut,q.plan);
        sell=eo?IRouterProbe(executor).swapExactOutput(request):IRouterProbe(executor).swapExactInput(request);
        require(sell.amountInSpent>0 && sell.amountOutReceived>0,"empty sell");
        require(SwapAssets.balance(token,address(this))+sell.amountInSpent==balance,"payer debit");
    }
    function run(address executor,address quoter,address adapter,address token,address spender,bytes calldata hop,uint256 nativeIn,bool eo)
        external returns(T.SwapResult memory buy,T.SwapResult memory sell)
    {
        T.SegmentParams memory s;
        s.tokens=new address[](2);s.tokens[1]=token;s.recipient=address(this);
        s.hopData=new bytes[](1);s.hopData[0]=hop;
        T.SegmentPlan[] memory steps=new T.SegmentPlan[](1);
        steps[0]=T.SegmentPlan(T.RouteSegment(adapter,s),nativeIn,nativeIn,0);
        buy=IRouterProbe(executor).swapExactInput{value:nativeIn}(T.SwapRequest(address(0),token,address(this),nativeIn,0,T.ExecutionPlan(steps,0)));
        uint256 balance=SwapAssets.balance(token,address(this));
        (bool approved,bytes memory data)=token.call(abi.encodeWithSignature("approve(address,uint256)",spender,type(uint256).max));
        require(approved && (data.length==0 || abi.decode(data,(bool))),"approve");
        s.tokens[0]=token;s.tokens[1]=address(0);
        T.SegmentAmounts memory quoted=ISwapAdapter(adapter).quoteExactInput(s,balance);
        uint256 amountOut=quoted.amountOutReceived/2;
        T.QuoteLeg[] memory path=new T.QuoteLeg[](1);
        path[0]=T.QuoteLeg(token,address(0),adapter,hop,"",T.Protocol.Internal);
        T.RouteQuote memory route=IQuoterProbe(quoter).quotePath(path,1,eo,eo?amountOut:balance,T.QuoteContext(address(this),0,0,0));
        T.SwapRequest memory request=T.SwapRequest(token,address(0),address(this),eo?amountOut:balance,eo?balance:0,route.plan);
        sell=eo?IRouterProbe(executor).swapExactOutput(request):IRouterProbe(executor).swapExactInput(request);
        require(sell.amountInSpent>0 && sell.amountOutReceived>0,"empty sell");
        require(SwapAssets.balance(token,address(this))+sell.amountInSpent==balance,"payer debit");
    }
}
