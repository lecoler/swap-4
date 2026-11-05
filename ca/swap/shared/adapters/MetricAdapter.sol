// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "../../robinhood/SwapTypes.sol";
import {SwapMath} from "../../robinhood/SwapMath.sol";
import {SwapAssets} from "../../robinhood/SwapAssets.sol";
import {AdapterBase} from "../../robinhood/adapters/AdapterBase.sol";
import "../../robinhood/SwapErrors.sol";

interface IMetricFactory { function isPool(address pool) external view returns (bool); }
interface IMetricPool {
    function swap(address recipient, bool zeroForOne, int128 amountSpecified, uint128 priceLimitX64,
        bytes calldata callbackData, bytes calldata extensionData) external returns (int128, int128);
}

/// @notice One Metric pool per segment. Existing custom-protocol segments compose
/// with V2/V3/V4 without changing SwapExecutor or the deployed quoters' ABI.
contract MetricAdapter is AdapterBase {
    address public immutable factory;
    struct Hop { address pool; bytes extensionData; }
    struct PoolState { bool valid; address token0; address token1; uint256 balance0; uint256 balance1; }
    error MetricQuote(uint256 paid, uint256 output);
    address transient private activePool;
    bytes32 transient private activeHash;
    bool transient private quoting;
    bool transient private callbackUsed;
    uint256 transient private spent;

    constructor(address e, address f) AdapterBase(e) {
        if (f.code.length == 0) revert InvalidContract(f);
        factory = f;
    }
    function _identity(address pool) private view returns (address token0, address token1) {
        if (!IMetricFactory(factory).isPool(pool)) revert InvalidAdapterData();
        // Official getImmutables returns a static tuple. Its first three words
        // are factory/token0/token1; none of the trailing bin settings is needed.
        (bool ok, bytes memory data) = pool.staticcall(abi.encodeWithSignature("getImmutables()"));
        if (!ok || data.length < 96) revert InvalidAdapterData();
        address f;
        (f,token0,token1) = abi.decode(data,(address,address,address));
        if (f != factory || token0 == address(0) || token1 == address(0) || token0 == token1) revert InvalidAdapterData();
    }
    function readPool(address pool) external view returns (PoolState memory r) {
        (r.token0,r.token1) = _identity(pool); r.valid = true;
        r.balance0 = SwapAssets.balance(r.token0,pool); r.balance1 = SwapAssets.balance(r.token1,pool);
    }
    /// @notice Inventory only, not AMM reserves or an oracle price. A broken
    /// individual pool does not discard other pool identities in the batch.
    function readPools(address[] calldata pools) external view returns (PoolState[] memory rows) {
        rows = new PoolState[](pools.length);
        for (uint256 i;i<pools.length;++i) {
            try this.readPool(pools[i]) returns (PoolState memory r) { rows[i]=r; } catch {}
        }
    }
    function _validate(T.SegmentParams calldata s) private view returns (Hop memory h,bool zeroForOne) {
        _shape(s);
        if (s.hopData.length != 1) revert InvalidAdapterData();
        h = abi.decode(s.hopData[0],(Hop));
        (address a,address b) = _identity(h.pool);
        if (!((s.tokens[0]==a && s.tokens[1]==b)||(s.tokens[0]==b && s.tokens[1]==a))) revert InvalidAdapterData();
        zeroForOne=s.tokens[0]==a; // Metric preserves pool order; it need not sort addresses.
    }
    function _losses(T.SegmentParams calldata s) private pure returns (T.TransferLoss memory l) {
        l = _loss(s); if (l.fundingBps != 0) revert InvalidAdapterData();
    }
    function getFundingPlan(T.SegmentParams calldata s,uint256) external view returns (T.FundingPlan memory) {
        (Hop memory h,)=_validate(s);return T.FundingPlan(T.FundingMode.Callback,h.pool);
    }
    function getQuoteScope(T.SegmentParams calldata s) external view returns (bytes32[] memory ids,address[] memory hooks) {
        (Hop memory h,)=_validate(s);ids=new bytes32[](1); ids[0]=keccak256(abi.encode(block.chainid,h.pool)); hooks=new address[](0);
    }
    function quoteExactInput(T.SegmentParams calldata s,uint256 amount) external locked returns (T.SegmentAmounts memory) {
        return _quote(s,amount,false);
    }
    function quoteExactOutput(T.SegmentParams calldata s,uint256 amount) external locked returns (T.SegmentAmounts memory) {
        return _quote(s,amount,true);
    }
    function _quote(T.SegmentParams calldata s,uint256 amount,bool eo) private returns (T.SegmentAmounts memory) {
        (Hop memory h,bool zero)=_validate(s); T.TransferLoss memory l=_losses(s);
        uint256 specified=eo?SwapMath.gross(amount,l.outputBps[0]):SwapMath.net(amount,l.paymentBps[0]);
        _amount(specified); quoting=true;
        bytes memory payload=abi.encode(s,eo,specified,amount,zero);
        _arm(h.pool,payload);
        try IMetricPool(h.pool).swap(s.recipient,zero,eo?-int128(int256(specified)):int128(int256(specified)),
            zero?0:type(uint128).max,payload,h.extensionData) returns (int128,int128) {
            revert InvalidAdapterData(); // Quote callbacks must revert, never settle.
        } catch (bytes memory reason) {
            _clear();
            if (reason.length!=68 || bytes4(reason)!=MetricQuote.selector) assembly ("memory-safe") { revert(add(reason,32),mload(reason)) }
            uint256 paid; uint256 output;
            assembly ("memory-safe") { paid:=mload(add(reason,36)) output:=mload(add(reason,68)) }
            return _result(eo?SwapMath.gross(paid,l.paymentBps[0]):amount,SwapMath.net(output,l.outputBps[0]));
        }
    }
    function executeExactInput(T.SegmentParams calldata s,uint256 amount,uint256 minimum,T.FundingReceipt calldata)
        external payable onlyExecutor locked returns (T.SegmentAmounts memory) { return _execute(s,amount,minimum,false); }
    function executeExactOutput(T.SegmentParams calldata s,uint256 amount,uint256 maximum,T.FundingReceipt calldata)
        external payable onlyExecutor locked returns (T.SegmentAmounts memory) { return _execute(s,amount,maximum,true); }
    function _execute(T.SegmentParams calldata s,uint256 amount,uint256 limit,bool eo) private returns (T.SegmentAmounts memory result) {
        if (msg.value!=0) revert InvalidNativeValue(0,msg.value);
        (Hop memory h,bool zero)=_validate(s); T.TransferLoss memory l=_losses(s);
        uint256 specified=eo?SwapMath.gross(amount,l.outputBps[0]):SwapMath.net(amount,l.paymentBps[0]); _amount(specified);
        uint256 beforeOut=SwapAssets.balance(s.tokens[1],s.recipient);
        bytes memory payload=abi.encode(s,eo,specified,eo?limit:amount,zero); _arm(h.pool,payload);
        int128 d0;int128 d1;
        try IMetricPool(h.pool).swap(s.recipient,zero,eo?-int128(int256(specified)):int128(int256(specified)),
            zero?0:type(uint128).max,payload,h.extensionData) returns(int128 a,int128 b){d0=a;d1=b;}
        catch(bytes memory reason){
            if(reason.length>=4&&bytes4(reason)==CallbackPaymentFailed.selector)_unwrapPayment(reason);
            _failLeg(s,0,reason);
        }
        if (!callbackUsed) revert InvalidCallback(h.pool);
        (uint256 paid,uint256 sent)=_deltas(zero,d0,d1); _filled(paid,sent,specified,eo);
        uint256 got=_increase(s.tokens[1],s.recipient,beforeOut);
        _checkReceived(s,1,0,s.tokens[1],sent,got,l.outputBps[0]);
        uint256 minimum=eo?amount:limit; if (got<minimum) revert InsufficientOutput(got,minimum);
        result=_result(spent,got); _clear();
    }
    function metricOmmSwapCallback(int256 d0,int256 d1,bytes calldata data) external {
        if (!entered || msg.sender!=activePool || callbackUsed || keccak256(data)!=activeHash) revert InvalidCallback(msg.sender);
        (T.SegmentParams memory s,bool eo,uint256 specified,uint256 maximum,bool zero)=abi.decode(data,(T.SegmentParams,bool,uint256,uint256,bool));
        (uint256 paid,uint256 output)=_deltas(zero,d0,d1); _filled(paid,output,specified,eo);
        if (quoting) revert MetricQuote(paid,output);
        callbackUsed=true;
        T.TransferLoss memory l;
        uint256 gross=maximum;
        if (s.context.length!=0) l=abi.decode(s.context,(T.TransferLoss));
        uint16 tax=s.context.length==0?0:l.paymentBps[0];
        if (eo) gross=SwapMath.gross(paid,tax);
        if (gross>maximum) revert InputLimitExceeded(gross,maximum);
        T.FundingReceipt memory receipt=_payCallback(gross);
        _checkReceived(s,2,0,s.tokens[0],receipt.sourceDebit,receipt.received,tax);
        if (receipt.received<paid) revert InsufficientOutput(receipt.received,paid);
        if (receipt.sourceDebit>maximum) revert InputLimitExceeded(receipt.sourceDebit,maximum);
        spent=receipt.sourceDebit;
    }
    function _deltas(bool zero,int256 d0,int256 d1) private pure returns (uint256 paid,uint256 output) {
        (int256 a,int256 b)=zero?(d0,d1):(d1,d0);
        if (a<=0 || b>=0 || a>type(int128).max || b<type(int128).min) revert InvalidAdapterData();
        return (uint256(a),uint256(-b));
    }
    function _filled(uint256 paid,uint256 output,uint256 amount,bool eo) private pure {
        if (eo ? output!=amount : paid!=amount) revert InvalidAdapterData();
    }
    function _amount(uint256 amount) private pure { if (amount==0 || amount>uint128(type(int128).max)) revert InvalidAmount("amount",amount); }
    function _arm(address pool,bytes memory data) private { activePool=pool;activeHash=keccak256(data);callbackUsed=false; }
    function _clear() private { delete activePool;delete activeHash;delete quoting;delete callbackUsed;delete spent; }
}
