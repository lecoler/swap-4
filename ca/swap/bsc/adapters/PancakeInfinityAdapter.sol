// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "../../robinhood/SwapTypes.sol";
import {SwapMath} from "../../robinhood/SwapMath.sol";
import {SwapAssets} from "../../robinhood/SwapAssets.sol";
import {AdapterBase} from "../../robinhood/adapters/AdapterBase.sol";
import "../../robinhood/SwapErrors.sol";

interface IInfinityRouter { function execute(bytes calldata, bytes[] calldata, uint256) external payable; }
interface IInfinityVault { function currencyDelta(address,address) external view returns (int256); }

/// @notice Pancake Infinity CL or Bin segments use the official Router and Vault.
/// Quote rollback happens after the full segment, preserving hook state and Router identity.
contract PancakeInfinityAdapter is AdapterBase {
    error RouterQuoteDeltas(int256[] deltas);
    error RouterQuoteUnexpectedResult();
    address public immutable poolManager;
    address public immutable vault;
    bool public immutable bin;
    address public immutable router;
    address public immutable permit2;
    bool transient private quoting;
    uint256 transient private quoteTokenCount;
    bytes32 private constant QUOTE_TOKEN_SLOT = keccak256("swap.adapter.v4.quote.tokens");

    struct PoolKey { address currency0; address currency1; address hooks; address poolManager; uint24 fee; bytes32 parameters; }
    struct Hop { PoolKey key; bytes hookData; }
    struct PathKey { address intermediateCurrency; uint24 fee; address hooks; address poolManager; bytes hookData; bytes32 parameters; }
    struct ExactInputParams { address currencyIn; PathKey[] path; uint128 amountIn; uint128 amountOutMinimum; }
    struct ExactOutputParams { address currencyOut; PathKey[] path; uint128 amountOut; uint128 amountInMaximum; }

    constructor(address e, address manager, address router_, address permit2_, address vault_, bool bin_) AdapterBase(e) {
        if (manager.code.length == 0) revert InvalidContract(manager);
        if (router_.code.length == 0) revert InvalidContract(router_);
        if (permit2_.code.length == 0) revert InvalidContract(permit2_);
        if (vault_.code.length == 0) revert InvalidContract(vault_);
        poolManager = manager; router = router_; permit2 = permit2_; vault = vault_; bin = bin_;
    }
    function getFundingPlan(T.SegmentParams calldata s, uint256) external view returns (T.FundingPlan memory) {
        _validate(s);
        return s.tokens[0] == address(0) ? T.FundingPlan(T.FundingMode.Native,address(this)) : T.FundingPlan(T.FundingMode.Prepay,router);
    }
    function getQuoteScope(T.SegmentParams calldata s) external view returns (bytes32[] memory ids,address[] memory hooks) {
        _validate(s); ids = new bytes32[](s.hopData.length); hooks = new address[](s.hopData.length);
        for (uint256 i;i<ids.length;++i) {
            PoolKey memory key = abi.decode(s.hopData[i],(Hop)).key;
            ids[i] = keccak256(abi.encode(block.chainid,poolManager,keccak256(abi.encode(key))));
            hooks[i] = key.hooks;
        }
    }
    function quoteExactInput(T.SegmentParams calldata s, uint256 amount) external locked returns (T.SegmentAmounts memory result) {
        _validate(s); T.TransferLoss memory loss = _v4Loss(s);
        uint256 routerAmount = SwapMath.net(amount,loss.fundingBps);
        uint256 netAmount = SwapMath.net(routerAmount,loss.paymentBps[0]);
        int256[] memory delta = _quote(s,netAmount,false);
        uint256 spent = _debt(delta[0]);
        if (spent != netAmount) revert InputLimitExceeded(netAmount,spent);
        uint256 out = _credit(delta[delta.length-1]);
        result = _result(amount,SwapMath.net(out,loss.outputBps[loss.outputBps.length-1]));
        result.refunds = _credits(s,delta);
    }
    function quoteExactOutput(T.SegmentParams calldata s, uint256 amount) external locked returns (T.SegmentAmounts memory result) {
        _validate(s); T.TransferLoss memory loss = _v4Loss(s);
        uint256 grossOut = SwapMath.gross(amount,loss.outputBps[loss.outputBps.length-1]);
        _checkLastOutput(s,grossOut);
        int256[] memory delta = _quote(s,grossOut,true);
        uint256 out = _credit(delta[delta.length-1]);
        if (out < grossOut) revert InsufficientOutput(out,grossOut);
        uint256 spent = SwapMath.gross(SwapMath.gross(_debt(delta[0]),loss.paymentBps[0]),loss.fundingBps);
        result = _result(spent,SwapMath.net(out,loss.outputBps[loss.outputBps.length-1]));
        result.refunds = _credits(s,delta);
    }
    function executeExactInput(T.SegmentParams calldata s, uint256 amount, uint256 minimum, T.FundingReceipt calldata funding)
        external payable onlyExecutor locked returns (T.SegmentAmounts memory)
    {
        if (funding.sourceDebit > amount) revert InputLimitExceeded(funding.sourceDebit,amount);
        return _execute(s,minimum,amount,funding,false);
    }
    function executeExactOutput(T.SegmentParams calldata s, uint256 amount, uint256 maximum, T.FundingReceipt calldata funding)
        external payable onlyExecutor locked returns (T.SegmentAmounts memory)
    {
        if (funding.sourceDebit > maximum) revert InputLimitExceeded(funding.sourceDebit,maximum);
        return _execute(s,amount,maximum,funding,true);
    }
    function _execute(T.SegmentParams calldata s, uint256 target, uint256 maximum, T.FundingReceipt calldata f, bool eo)
        private returns (T.SegmentAmounts memory result)
    {
        _validate(s); T.TransferLoss memory loss = _v4Loss(s);
        uint256 n = s.tokens.length;
        bool nativeInput = s.tokens[0] == address(0);
        if (msg.value != (nativeInput ? f.received : 0)) revert InvalidNativeValue(nativeInput ? f.received : 0,msg.value);
        if (f.received == 0) revert InvalidAmount("fundingAmount",0);
        uint256[] memory routerBefore = new uint256[](n);
        uint256[] memory executorBefore = new uint256[](n);
        for (uint256 i; i<n; ++i) {
            routerBefore[i] = SwapAssets.balance(s.tokens[i],router);
            executorBefore[i] = SwapAssets.balance(s.tokens[i],executor);
        }
        if (!nativeInput) {
            if (routerBefore[0] != f.targetBaseline+f.received) revert InvalidAdapterData();
            routerBefore[0] = f.targetBaseline;
        }
        uint256 nativeBaseline = address(this).balance-msg.value;
        uint256 beforeOut = SwapAssets.balance(s.tokens[n-1],s.recipient);
        uint256 poolAmount = SwapMath.net(f.received,loss.paymentBps[0]);
        uint256 grossTarget = SwapMath.gross(target,loss.outputBps[n-2]);
        bytes[] memory params = new bytes[](n+2);
        bytes memory actions = bytes.concat(_action(eo),hex"0b0e");
        params[0] = _swapPayload(s,eo ? grossTarget : poolAmount,eo ? poolAmount : grossTarget,eo);
        // Taxed settlement must pay the gross transfer; untaxed settlement pays
        // only the actual debt. Any resulting credit is returned to Executor.
        params[1] = abi.encode(s.tokens[0],loss.paymentBps[0] == 0 ? uint256(0) : f.received,false);
        params[2] = abi.encode(s.tokens[n-1],s.recipient,uint256(0));
        for (uint256 i; i<n-1; ++i) {
            actions = bytes.concat(actions,hex"0e");
            params[i+3] = abi.encode(s.tokens[i],executor,uint256(0));
        }
        bytes[] memory inputs = new bytes[](1); inputs[0] = abi.encode(actions,params);
        try IInfinityRouter(router).execute{value:msg.value}(hex"10",inputs,block.timestamp) {}
        catch(bytes memory reason){
            if(s.hopData.length==1)_failLeg(s,0,reason);
            SwapAssets.bubble(reason);
        }
        uint256 received = _increase(s.tokens[n-1],s.recipient,beforeOut);
        if (received < target) revert InsufficientOutput(received,target);
        (T.AssetAmount[] memory refunds,uint256 inputRefund) = _recover(s,routerBefore,executorBefore);
        if (address(this).balance != nativeBaseline) revert AssetBalanceMismatch(address(0),nativeBaseline,address(this).balance);
        if (inputRefund > f.sourceDebit) revert InvalidAdapterData();
        uint256 spent = f.sourceDebit-inputRefund;
        if (spent > maximum) revert InputLimitExceeded(spent,maximum);
        if (!eo && inputRefund != 0) revert InvalidAdapterData();
        return T.SegmentAmounts(spent,received,refunds);
    }
    function _recover(T.SegmentParams calldata s, uint256[] memory routerBefore, uint256[] memory executorBefore)
        private returns (T.AssetAmount[] memory refunds, uint256 inputRefund)
    {
        uint256 n = s.tokens.length;
        refunds = new T.AssetAmount[](n-1);
        uint256 count;
        bytes[] memory inputs = new bytes[](1);
        for (uint256 i; i<n; ++i) {
            uint256 current = SwapAssets.balance(s.tokens[i],router);
            if (current < routerBefore[i]) revert AssetBalanceMismatch(s.tokens[i],routerBefore[i],current);
            uint256 remainder = current-routerBefore[i];
            if (remainder != 0) {
                inputs[0] = abi.encode(s.tokens[i],executor,remainder);
                IInfinityRouter(router).execute(hex"05",inputs,block.timestamp);
            }
            uint256 afterBalance = SwapAssets.balance(s.tokens[i],router);
            if (afterBalance != routerBefore[i]) revert AssetBalanceMismatch(s.tokens[i],routerBefore[i],afterBalance);
            if (i < n-1) {
                uint256 refund = _increase(s.tokens[i],executor,executorBefore[i]);
                if (refund != 0) refunds[count++] = T.AssetAmount(s.tokens[i],refund);
                if (i == 0) inputRefund = refund;
            } else if (remainder != 0) revert InvalidAdapterData();
        }
        assembly ("memory-safe") { mstore(refunds,count) }
    }

    // A hook-free EO path starts with its last pool. Reject a partial last fill
    // before the Router propagates its extreme input debt through earlier pools.
    // The authoritative result is still the full, state-preserving Router quote.
    function _checkLastOutput(T.SegmentParams calldata s,uint256 amount) private {
        uint256 n=s.hopData.length;if(n<2)return;
        for(uint256 i;i<n;++i)if(abi.decode(s.hopData[i],(Hop)).key.hooks!=address(0))return;
        address[] memory tokens=new address[](2);tokens[0]=s.tokens[n-1];tokens[1]=s.tokens[n];
        bytes[] memory data=new bytes[](1);data[0]=s.hopData[n-1];
        int256[] memory delta=_quote(T.SegmentParams(tokens,data,s.recipient,""),amount,true);
        uint256 available=_credit(delta[1]);
        if(available<amount)revert InsufficientOutput(available,amount);
    }
    function _quote(T.SegmentParams memory s, uint256 amount, bool eo) private returns (int256[] memory delta) {
        quoteTokenCount = s.tokens.length; quoting = true;
        for (uint256 i;i<s.tokens.length;++i) _storeQuoteToken(i,s.tokens[i]);
        bytes[] memory params = new bytes[](2);
        params[0] = _swapPayload(s,amount,eo ? type(uint128).max : 0,eo);
        // Vault.sync calls this sentinel's balanceOf after the full path,
        // before any settlement. The Router's original identity is preserved.
        params[1] = abi.encode(address(this),uint256(1),false);
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(bytes.concat(_action(eo),hex"0b"),params);
        bytes memory reason;
        try IInfinityRouter(router).execute(hex"10",inputs,block.timestamp) { revert RouterQuoteUnexpectedResult(); }
        catch (bytes memory data) { reason = data; }
        quoting = false;
        for (uint256 i;i<quoteTokenCount;++i) _storeQuoteToken(i,address(0));
        quoteTokenCount = 0;
        try this.decodeQuote(reason) returns (int256[] memory decoded) { delta = decoded; }
        catch { SwapAssets.bubble(reason); }
        if (delta.length != s.tokens.length) revert RouterQuoteUnexpectedResult();
        for (uint256 i=1;i+1<delta.length;++i) if (delta[i] < 0) revert UnsupportedAsset(s.tokens[i]);
    }
    function balanceOf(address account) external view returns (uint256) {
        if (!quoting || msg.sender != vault || account != vault) revert InvalidCallback(msg.sender);
        int256[] memory delta = new int256[](quoteTokenCount);
        for (uint256 i;i<delta.length;++i) {
            delta[i] = IInfinityVault(vault).currencyDelta(router,_quoteToken(i));
        }
        revert RouterQuoteDeltas(delta);
    }
    function _storeQuoteToken(uint256 i,address token) private {
        bytes32 base = QUOTE_TOKEN_SLOT;
        assembly ("memory-safe") { tstore(add(base,i),token) }
    }
    function _quoteToken(uint256 i) private view returns (address token) {
        bytes32 base = QUOTE_TOKEN_SLOT;
        assembly ("memory-safe") { token := tload(add(base,i)) }
    }
    function decodeQuote(bytes calldata reason) external pure returns (int256[] memory) {
        if (reason.length < 4) revert RouterQuoteUnexpectedResult();
        bytes4 selector = bytes4(reason[:4]);
        if (selector == RouterQuoteDeltas.selector) {
            int256[] memory delta = abi.decode(reason[4:],(int256[]));
            if (keccak256(reason) != keccak256(abi.encodeWithSelector(selector,delta))) revert RouterQuoteUnexpectedResult();
            return delta;
        }
        if (selector != bytes4(keccak256("ExecutionFailed(uint256,bytes)"))) revert RouterQuoteUnexpectedResult();
        (uint256 index,bytes memory inner) = abi.decode(reason[4:],(uint256,bytes));
        if (index != 0 || inner.length < 4 || bytes4(inner) != RouterQuoteDeltas.selector
            || keccak256(reason) != keccak256(abi.encodeWithSelector(selector,index,inner))) revert RouterQuoteUnexpectedResult();
        bytes memory payload = new bytes(inner.length-4);
        assembly ("memory-safe") { mcopy(add(payload,32),add(inner,36),mload(payload)) }
        int256[] memory values = abi.decode(payload,(int256[]));
        if (keccak256(inner) != keccak256(abi.encodeWithSelector(RouterQuoteDeltas.selector,values))) revert RouterQuoteUnexpectedResult();
        return values;
    }
    function _swapPayload(T.SegmentParams memory s, uint256 amount, uint256 limit, bool eo) private pure returns (bytes memory) {
        if (amount == 0 || amount > type(uint128).max || limit > type(uint128).max) revert InvalidAmount(eo ? bytes32("amountOut") : bytes32("amountIn"),amount);
        PathKey[] memory path = new PathKey[](s.hopData.length);
        for (uint256 i;i<path.length;++i) {
            // V4Router iterates exact-output paths backwards itself. Keep the
            // pool order forward; only intermediateCurrency changes to input.
            Hop memory hop = abi.decode(s.hopData[i],(Hop));
            path[i] = PathKey(eo ? s.tokens[i] : s.tokens[i+1],hop.key.fee,hop.key.hooks,hop.key.poolManager,hop.hookData,hop.key.parameters);
        }
        if (eo) return abi.encode(ExactOutputParams(s.tokens[s.tokens.length-1],path,uint128(amount),uint128(limit)));
        return abi.encode(ExactInputParams(s.tokens[0],path,uint128(amount),uint128(limit)));
    }
    function _action(bool eo) private view returns(bytes1) { return bin ? (eo ? bytes1(0x1f) : bytes1(0x1d)) : (eo ? bytes1(0x09) : bytes1(0x07)); }
    function _validate(T.SegmentParams calldata s) private view {
        _shape(s);
        for (uint256 i;i<s.hopData.length;++i) {
            PoolKey memory key = abi.decode(s.hopData[i],(Hop)).key;
            if (key.currency0 >= key.currency1 || key.poolManager != poolManager || (uint256(key.parameters) >> 16 & 0xffffff) == 0
                || (key.fee > 1_000_000 && key.fee != 0x800000)
                || !((s.tokens[i] == key.currency0 && s.tokens[i+1] == key.currency1)
                    || (s.tokens[i] == key.currency1 && s.tokens[i+1] == key.currency0))) revert InvalidAdapterData();
        }
    }
    function _v4Loss(T.SegmentParams calldata s) private pure returns (T.TransferLoss memory loss) {
        loss = _loss(s);
        for (uint256 i;i<loss.outputBps.length;++i) {
            if ((i+1<loss.outputBps.length && loss.outputBps[i] != 0) || (i!=0 && loss.paymentBps[i]!=0)) revert InvalidAdapterData();
        }
        if (s.tokens[0] == address(0) && (loss.fundingBps != 0 || loss.paymentBps[0] != 0)) revert InvalidAdapterData();
        if (s.tokens[s.tokens.length-1] == address(0) && loss.outputBps[loss.outputBps.length-1] != 0) revert InvalidAdapterData();
    }
    function _debt(int256 x) private pure returns (uint256) {
        if (x > 0 || x < -int256(uint256(type(uint128).max))) revert RouterQuoteUnexpectedResult();
        return uint256(-x);
    }
    function _credit(int256 x) private pure returns (uint256) {
        if (x < 0 || uint256(x) > type(uint128).max) revert RouterQuoteUnexpectedResult();
        return uint256(x);
    }
    function _credits(T.SegmentParams calldata s, int256[] memory delta) private pure returns (T.AssetAmount[] memory values) {
        values = new T.AssetAmount[](delta.length-2); uint256 count;
        for (uint256 i=1;i+1<delta.length;++i) if (delta[i]>0) values[count++] = T.AssetAmount(s.tokens[i],uint256(delta[i]));
        assembly ("memory-safe") { mstore(values,count) }
    }
}
