// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "../../robinhood/SwapTypes.sol";
import {SwapAssets, IERC20Swap} from "../../robinhood/SwapAssets.sol";
import {SwapMath} from "../../robinhood/SwapMath.sol";
import {AdapterBase} from "../../robinhood/adapters/AdapterBase.sol";
import "../../robinhood/SwapErrors.sol";

interface IAliasV2Router {
    function factory() external view returns(address);
    function getAmountsOut(uint256,address[] calldata) external view returns(uint256[] memory);
    function getAmountsIn(uint256,address[] calldata) external view returns(uint256[] memory);
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256,uint256,address[] calldata,address,uint256) external;
}
interface IAliasV2Factory { function getPair(address,address) external view returns(address); }
interface IAliasV2Pair {
    function token0() external view returns(address);
    function token1() external view returns(address);
    function getReserves() external view returns(uint112,uint112,uint32);
}
interface IAliasTokenMetadata { function decimals() external view returns(uint8); }

/// @notice A configured V2-compatible router owns its asset conversion and pool swap.
/// Assets/pair are read from the protocol, never supplied as a replacement pool.
contract V2AliasRouterAdapter is AdapterBase {
    address public immutable router;
    address public immutable factory;
    bytes4 public immutable assetGetter;
    bytes4 public immutable representationGetter;
    bytes4 public immutable tokenGetter;
    bytes4 public immutable underlyingRouterGetter;
    uint8 public immutable directions;
    struct Market { address asset; address representation; address token; address pool; address underlyingRouter; }
    struct Hop { address router; address pool; address representation; }

    constructor(address executor_,address router_,address factory_,bytes4[4] memory getters,uint8 directions_) AdapterBase(executor_) {
        if(router_.code.length==0) revert InvalidContract(router_);
        if(factory_.code.length==0) revert InvalidContract(factory_);
        if(directions_==0 || directions_>3) revert InvalidAdapterData();
        for(uint256 i;i<4;++i) if(getters[i]==bytes4(0)) revert InvalidAdapterData();
        router=router_;factory=factory_;assetGetter=getters[0];representationGetter=getters[1];
        tokenGetter=getters[2];underlyingRouterGetter=getters[3];directions=directions_;
    }
    function marketInfo() external view returns(Market memory) { return _market(); }
    function getFundingPlan(T.SegmentParams calldata s,uint256) external view returns(T.FundingPlan memory) {
        _validate(s);return T.FundingPlan(T.FundingMode.Prepay,address(this));
    }
    function getQuoteScope(T.SegmentParams calldata s) external view returns(bytes32[] memory ids,address[] memory hooks) {
        Market memory m=_validate(s);ids=new bytes32[](1);hooks=new address[](0);
        // Scope count follows physical pool hops; conversion is not a pool.
        ids[0]=keccak256(abi.encode(block.chainid,m.pool));
    }
    function quoteExactInput(T.SegmentParams calldata s,uint256 amount) external view returns(T.SegmentAmounts memory) {
        _validate(s);if(amount==0) revert InvalidAmount("amountIn",amount);
        T.TransferLoss memory loss=_routerLoss(s);
        uint256 input=SwapMath.net(amount,loss.fundingBps);
        uint256 output=_amounts(false,input,s.tokens);
        return _result(amount,SwapMath.net(output,loss.outputBps[0]));
    }
    function quoteExactOutput(T.SegmentParams calldata s,uint256 amount) external view returns(T.SegmentAmounts memory) {
        _validate(s);if(amount==0) revert InvalidAmount("amountOut",amount);
        T.TransferLoss memory loss=_routerLoss(s);
        uint256 input=_amounts(true,SwapMath.gross(amount,loss.outputBps[0]),s.tokens);
        return _result(SwapMath.gross(input,loss.fundingBps),amount);
    }
    function executeExactInput(T.SegmentParams calldata s,uint256 amount,uint256 minimum,T.FundingReceipt calldata funding)
        external payable onlyExecutor locked returns(T.SegmentAmounts memory)
    {
        if(funding.sourceDebit>amount) revert InputLimitExceeded(funding.sourceDebit,amount);
        return _execute(s,minimum,funding,false);
    }
    function executeExactOutput(T.SegmentParams calldata s,uint256 amount,uint256 maximum,T.FundingReceipt calldata funding)
        external payable onlyExecutor locked returns(T.SegmentAmounts memory)
    {
        if(funding.sourceDebit>maximum) revert InputLimitExceeded(funding.sourceDebit,maximum);
        return _execute(s,amount,funding,true);
    }
    function _execute(T.SegmentParams calldata s,uint256 minimum,T.FundingReceipt calldata funding,bool eo) private returns(T.SegmentAmounts memory) {
        _validate(s);T.TransferLoss memory loss=_routerLoss(s);
        if(msg.value!=0) revert InvalidNativeValue(0,msg.value);
        address input=s.tokens[0];address output=s.tokens[1];
        uint256 beforeInput=SwapAssets.balance(input,address(this));
        if(funding.received==0 || beforeInput<funding.targetBaseline+funding.received) revert InvalidAdapterData();
        if(eo) _checkReceived(s,0,0,input,funding.sourceDebit,funding.received,loss.fundingBps);
        uint256 beforeOutput=SwapAssets.balance(output,s.recipient);
        SwapAssets.approve(input,router,funding.received);
        IAliasV2Router(router).swapExactTokensForTokensSupportingFeeOnTransferTokens(funding.received,minimum,s.tokens,s.recipient,block.timestamp);
        SwapAssets.approve(input,router,0);
        uint256 afterInput=SwapAssets.balance(input,address(this));
        // A fixed-input router must consume only this call's funding. Existing
        // adapter funds cannot subsidise a route, or be swept as a refund.
        if(afterInput>beforeInput || beforeInput-afterInput!=funding.received) revert InvalidAdapterData();
        uint256 received=_increase(output,s.recipient,beforeOutput);
        if(received<minimum) revert InsufficientOutput(received,minimum);
        return _result(funding.sourceDebit,received);
    }
    function _read(bytes4 selector) private view returns(address value) {
        (bool ok,bytes memory data)=router.staticcall(abi.encodeWithSelector(selector));
        if(!ok || data.length!=32) revert InvalidAdapterData();
        value=abi.decode(data,(address));if(value.code.length==0) revert InvalidContract(value);
    }
    function _market() private view returns(Market memory m) {
        m.asset=_read(assetGetter);m.representation=_read(representationGetter);m.token=_read(tokenGetter);
        m.underlyingRouter=_read(underlyingRouterGetter);
        if(m.asset==m.representation || m.asset==m.token || m.representation==m.token
            || IAliasV2Router(m.underlyingRouter).factory()!=factory) revert InvalidAdapterData();
        m.pool=IAliasV2Factory(factory).getPair(m.representation,m.token);
        if(m.pool.code.length==0) revert InvalidContract(m.pool);
        address zero=m.representation<m.token?m.representation:m.token;
        address one=m.representation<m.token?m.token:m.representation;
        if(IAliasV2Pair(m.pool).token0()!=zero || IAliasV2Pair(m.pool).token1()!=one) revert InvalidAdapterData();
    }
    function _validate(T.SegmentParams calldata s) private view returns(Market memory m) {
        _shape(s);if(s.tokens.length!=2) revert InvalidAdapterData();m=_market();
        bool buy=s.tokens[0]==m.asset && s.tokens[1]==m.token;
        bool sell=s.tokens[0]==m.token && s.tokens[1]==m.asset;
        if(!(buy && (directions&1)!=0 || sell && (directions&2)!=0)) revert InvalidAdapterData();
        Hop memory hop=abi.decode(s.hopData[0],(Hop));
        if(hop.router!=router || hop.pool!=m.pool || hop.representation!=m.representation) revert InvalidAdapterData();
    }
    function _routerLoss(T.SegmentParams calldata s) private pure returns(T.TransferLoss memory loss) {
        loss=_loss(s);if(loss.paymentBps[0]!=0) revert InvalidAdapterData();
    }
    function _amounts(bool eo,uint256 amount,address[] calldata tokens) private view returns(uint256) {
        uint256[] memory values=eo?IAliasV2Router(router).getAmountsIn(amount,tokens):IAliasV2Router(router).getAmountsOut(amount,tokens);
        if(values.length!=2 || (eo?values[1]:values[0])!=amount || values[0]==0 || values[1]==0) revert InvalidAdapterData();
        return eo?values[0]:values[1];
    }
}
